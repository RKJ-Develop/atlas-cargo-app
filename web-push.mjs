// Standards-based Web Push: RFC 8291 aes128gcm + RFC 8292 VAPID, no vendor SDK.
import {customerSession} from './accounts.mjs';
const enc=new TextEncoder(),utf=s=>enc.encode(s),bytes=(...a)=>{const out=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let i=0;for(const x of a){out.set(x,i);i+=x.length}return out};
export const b64=x=>btoa(String.fromCharCode(...new Uint8Array(x))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
export const un64=x=>{if(typeof x!=='string'||!/^[A-Za-z0-9_-]+$/.test(x))throw Error('Invalid key');return Uint8Array.from(atob(x.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-x.length%4)%4)),c=>c.charCodeAt(0))};
const zero=new Uint8Array([0]),sha=async s=>b64(await crypto.subtle.digest('SHA-256',utf(s))),hexHash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',utf(s))),x=>x.toString(16).padStart(2,'0')).join('');
const now=()=>new Date().toISOString(),json=x=>Response.json(x,{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}}),fail=(status,message)=>{throw Object.assign(Error(message),{status})};
export function vapid(env){try{const k=JSON.parse(env.ATLAS_PUSH_VAPID||'null');if(k?.kty!=='EC'||k.crv!=='P-256'||un64(k.x).length!==32||un64(k.y).length!==32||un64(k.d).length!==32)return null;return {jwk:k,publicKey:b64(bytes(new Uint8Array([4]),un64(k.x),un64(k.y)))}}catch{return null}}
export function safeEndpoint(value){try{if(typeof value!=='string'||value.length>2048)return null;const u=new URL(value),h=u.hostname;return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&(h==='fcm.googleapis.com'||h==='updates.push.services.mozilla.com'||h==='web.push.apple.com'||h.endsWith('.push.apple.com')||h.endsWith('.notify.windows.com'))?u:null}catch{return null}}
const hmac=async (key,data)=>new Uint8Array(await crypto.subtle.sign('HMAC',await crypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,['sign']),data));
const expand=async (prk,info,len)=>(await hmac(prk,bytes(info,new Uint8Array([1])))).slice(0,len);
export async function encryptPush(receiver,auth,message){
 const ua=un64(receiver),a=un64(auth);if(ua.length!==65||ua[0]!==4||a.length!==16)throw Error('Invalid subscription');
 const recv=await crypto.subtle.importKey('raw',ua,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const eph=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']),pub=new Uint8Array(await crypto.subtle.exportKey('raw',eph.publicKey));
 const shared=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:recv},eph.privateKey,256));
 const ikm=await expand(await hmac(a,shared),bytes(utf('WebPush: info'),zero,ua,pub),32);
 const salt=crypto.getRandomValues(new Uint8Array(16)),prk=await hmac(salt,ikm);
 const cek=await expand(prk,bytes(utf('Content-Encoding: aes128gcm'),zero),16),nonce=await expand(prk,bytes(utf('Content-Encoding: nonce'),zero),12);
 const plain=bytes(utf(message),new Uint8Array([2]));if(plain.length+16>=4096)throw Error('Push payload too long');
 const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['encrypt']),plain));
 const recordSize=new Uint8Array(4);new DataView(recordSize.buffer).setUint32(0,4096);
 return bytes(salt,recordSize,new Uint8Array([pub.length]),pub,ciphertext);
}
export async function vapidAuthorization(keys,url){
 const header=b64(utf(JSON.stringify({typ:'JWT',alg:'ES256'}))),claims=b64(utf(JSON.stringify({aud:url.origin,exp:Math.floor(Date.now()/1000)+3600,sub:'https://app.atlascargo.vip'})));
 const jwk={kty:'EC',crv:'P-256',x:keys.jwk.x,y:keys.jwk.y,d:keys.jwk.d,ext:true,key_ops:['sign']};
 const key=await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']),sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,utf(header+'.'+claims));
 return 'vapid t='+header+'.'+claims+'.'+b64(sig)+', k='+keys.publicKey;
}
function token(req){return (req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-atlas_customer='))?.slice('__Host-atlas_customer='.length)||''}
export async function pushRoute(p,m,req,env,body){
 const prefix='/api/customer/device-push';if(p!==prefix&&!p.startsWith(prefix+'/'))return null;
 const db=env.MARKET_DB,who=await customerSession(req,db);if(!who)fail(401,'Sign in required');
 if(m!=='GET'&&req.headers.get('origin')!==new URL(req.url).origin)fail(403,'Invalid origin');
 const session=await hexHash(token(req)),keys=vapid(env);
 if(p===prefix&&m==='GET'){const row=await db.prepare('SELECT COUNT(*) AS n FROM atlas_push_subscriptions WHERE customer_id=? AND session_hash=?').bind(who.id,session).first();return json({configured:!!keys,public_key:keys?.publicKey||null,enabled:!!keys&&row.n>0})}
 if(p===prefix+'/disable'&&m==='POST'){await db.prepare('DELETE FROM atlas_push_subscriptions WHERE customer_id=? AND session_hash=?').bind(who.id,session).run();return json({enabled:false})}
 if(p!==prefix+'/enable'||m!=='POST')fail(405,'Method not allowed');if(!keys)fail(503,'Device push is not configured');
 const b=await body(req),u=safeEndpoint(b.endpoint);if(!u||b.consent!==true||!['es','en'].includes(b.lang))fail(400,'Invalid device subscription');
 try{const key=un64(b.keys?.p256dh),auth=un64(b.keys?.auth);if(key.length!==65||key[0]!==4||auth.length!==16)throw Error();await crypto.subtle.importKey('raw',key,{name:'ECDH',namedCurve:'P-256'},false,[])}catch{fail(400,'Invalid device subscription keys')}
 const id=await sha(u.href),ts=now();
 // One device registration per authenticated session. A reused endpoint is reassigned, never duplicated.
 await db.batch([db.prepare('DELETE FROM atlas_push_subscriptions WHERE customer_id=? AND session_hash=? AND id<>?').bind(who.id,session,id),db.prepare(`INSERT INTO atlas_push_subscriptions(id,customer_id,session_hash,endpoint,p256dh,auth,lang,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET customer_id=excluded.customer_id,session_hash=excluded.session_hash,endpoint=excluded.endpoint,p256dh=excluded.p256dh,auth=excluded.auth,lang=excluded.lang,updated_at=excluded.updated_at`).bind(id,who.id,session,u.href,b.keys.p256dh,b.keys.auth,b.lang,ts)]);
 return json({enabled:true});
}
const activeAudience=`(a.audience='all' OR (a.audience='plus' AND c.membership_active=1) OR (a.audience='freight' AND EXISTS(SELECT 1 FROM atlas_freight_requests f WHERE f.customer_id=c.id)))`;
export function enqueuePush(db,id,rev,ts){
 return db.prepare(`INSERT OR IGNORE INTO atlas_announcement_push(announcement_id,subscription_id,session_hash,state,updated_at)
 SELECT a.id,s.id,s.session_hash,'pending',? FROM atlas_announcements a JOIN atlas_push_subscriptions s JOIN atlas_customers c ON c.id=s.customer_id JOIN atlas_sessions se ON se.token_hash=s.session_hash AND se.customer_id=c.id
 WHERE a.id=? AND a.revision=? AND a.state='published' AND a.push_requested=1 AND a.expires_at>? AND se.expires_at>? AND ${activeAudience} ORDER BY s.updated_at DESC,s.id LIMIT 1000`).bind(ts,id,rev,ts,Date.now())
}
export async function processPushQueue(env,fetcher=fetch){
 const keys=vapid(env);if(!keys)return;
 const db=env.MARKET_DB,ts=now(),old=new Date(Date.now()-15*60000).toISOString();
 // Uncertain network outcomes are deliberately not resent (avoids duplicate pushes).
 await db.prepare("DELETE FROM atlas_push_subscriptions WHERE id IN (SELECT s.id FROM atlas_push_subscriptions s LEFT JOIN atlas_sessions se ON se.token_hash=s.session_hash AND se.customer_id=s.customer_id WHERE se.token_hash IS NULL OR se.expires_at<=? LIMIT 100)").bind(Date.now()).run();
 await db.prepare("UPDATE atlas_announcement_push SET state='unknown',updated_at=? WHERE state='sending' AND updated_at<?").bind(ts,old).run();
 const {results}=await db.prepare(`SELECT announcement_id,subscription_id,session_hash FROM atlas_announcement_push WHERE state='pending' ORDER BY updated_at LIMIT 5`).all();
 await Promise.allSettled(results.map(async job=>{
  const ids=[job.announcement_id,job.subscription_id];
  const claim=await db.prepare("UPDATE atlas_announcement_push SET state='sending',updated_at=? WHERE announcement_id=? AND subscription_id=? AND state='pending'").bind(now(),...ids).run();if(!claim.meta.changes)return;
  let outcome='skipped';
  try{
   // Revalidate current audience, active session, expiration and withdrawal immediately before send.
   const r=await db.prepare(`SELECT a.id,a.title_es,a.title_en,a.body_es,a.body_en,a.expires_at,s.endpoint,s.p256dh,s.auth,s.lang FROM atlas_announcements a JOIN atlas_push_subscriptions s ON s.id=? JOIN atlas_customers c ON c.id=s.customer_id JOIN atlas_sessions se ON se.token_hash=s.session_hash AND se.customer_id=c.id WHERE a.id=? AND s.session_hash=? AND a.state='published' AND a.expires_at>? AND se.expires_at>? AND ${activeAudience}`).bind(ids[1],ids[0],job.session_hash,now(),Date.now()).first();
   const u=r&&safeEndpoint(r.endpoint);
   if(u){const title=r.lang==='en'?r.title_en:r.title_es,body=r.lang==='en'?r.body_en:r.body_es,
     message=JSON.stringify({kind:'atlas-announcement',id:r.id,title,body:Array.from(body).slice(0,180).join(''),expires_at:r.expires_at});
    const payload=await encryptPush(r.p256dh,r.auth,message),authorization=await vapidAuthorization(keys,u),ttl=Math.max(0,Math.min(3600,Math.floor((Date.parse(r.expires_at)-Date.now())/1000)));
    if(ttl>0){outcome='unknown';const response=await fetcher(u.href,{method:'POST',redirect:'error',headers:{Authorization:authorization,'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:String(ttl),Urgency:'normal'},body:payload,signal:AbortSignal.timeout(12000)});outcome=response.ok?'accepted':'failed';if([404,410].includes(response.status))await db.prepare('DELETE FROM atlas_push_subscriptions WHERE id=?').bind(ids[1]).run();await response.body?.cancel().catch(()=>{})}
   }
  }catch{if(outcome!=='unknown')outcome='failed'}
  await db.prepare("UPDATE atlas_announcement_push SET state=?,updated_at=? WHERE announcement_id=? AND subscription_id=? AND state='sending'").bind(outcome,now(),...ids).run();
 }));
}

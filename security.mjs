const enc=new TextEncoder(),now=()=>new Date().toISOString();
const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
export const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(String(s)))),x=>x.toString(16).padStart(2,'0')).join('');
export const randomKey=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const cookieName='__Host-atlas_owner',age=7200;
const cookie=(key,seconds)=>cookieName+'='+key+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+seconds;
const raw=req=>(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1)||'';
const json=(v,status=200,c)=>Response.json(v,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(c?{'Set-Cookie':c}:{})}});
export function requireOrigin(req){if(req.method!=='GET'&&req.headers.get('origin')!==new URL(req.url).origin)fail(403,'Invalid origin')}
export async function authLimit(db,key,max){
 const bucket=Math.floor(Date.now()/900000);
 const row=await db.prepare('INSERT INTO atlas_auth_limits(key,bucket,attempts) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET bucket=excluded.bucket,attempts=CASE WHEN atlas_auth_limits.bucket=excluded.bucket THEN atlas_auth_limits.attempts+1 ELSE 1 END RETURNING attempts').bind(await digest('034:'+key),bucket).first();
 if(row.attempts>max)fail(429,'Too many attempts. Try again in 15 minutes.');
}
export function securityStatement(db,actor,action,outcome){
 // No submitted bodies, email, access keys, tokens, order details or query strings.
 return db.prepare('INSERT INTO atlas_security_events(id,actor_id,actor_role,action,outcome,occurred_at) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),actor.id,actor.role,action,outcome,now());
}
export async function securityEvent(db,actor,action,outcome){await securityStatement(db,actor,action,outcome).run()}
const owner={id:'owner',name:'Owner',role:'owner'};
function configured(env){if(typeof env.ATLAS_ADMIN_TOKEN!=='string'||env.ATLAS_ADMIN_TOKEN.length<32)fail(503,'Admin not configured')}
export async function ownerSession(req,env){
 configured(env);requireOrigin(req);const value=raw(req);
 if(!/^[a-f0-9]{64}$/.test(value))fail(401,'Owner session expired. Sign in again.');
 const hit=await env.MARKET_DB.prepare('SELECT token_hash FROM atlas_owner_sessions WHERE token_hash=? AND secret_version=? AND expires_at>?').bind(await digest(value),await digest('owner:'+env.ATLAS_ADMIN_TOKEN),Date.now()).first();
 if(!hit)fail(401,'Owner session expired. Sign in again.');
 return owner;
}
export async function ownerAuthRoute(p,m,req,env,body){
 if(!p.startsWith('/api/owner/'))return null;
 const db=env.MARKET_DB;requireOrigin(req);configured(env);
 if(p==='/api/owner/login'&&m==='POST'){
  await authLimit(db,'owner-ip:'+(req.headers.get('cf-connecting-ip')||'unknown'),12);
  const b=await body(req),k=typeof b.token==='string'&&b.token.length<=512?b.token:'';
  if(await digest(k)!==await digest(env.ATLAS_ADMIN_TOKEN)){await securityEvent(db,owner,'owner.login','denied');fail(401,'Invalid administrator key')}
  const token=randomKey(),stamp=await digest('owner:'+env.ATLAS_ADMIN_TOKEN),previous=await digest(raw(req));
  await db.batch([db.prepare('DELETE FROM atlas_owner_sessions WHERE expires_at<=? OR token_hash=? OR secret_version<>?').bind(Date.now(),previous,stamp),db.prepare('INSERT INTO atlas_owner_sessions(token_hash,secret_version,expires_at) VALUES(?,?,?)').bind(await digest(token),stamp,Date.now()+age*1000)]);
  await securityEvent(db,owner,'owner.login','success');return json({role:'owner',expires_in:age},200,cookie(token,age));
 }
 if(p==='/api/owner/logout'&&m==='POST'){
  const t=raw(req);if(/^[a-f0-9]{64}$/.test(t))await db.prepare('DELETE FROM atlas_owner_sessions WHERE token_hash=?').bind(await digest(t)).run();
  await securityEvent(db,owner,'owner.logout','success');return json({ok:true},200,cookie('',0));
 }
 if(p==='/api/owner/me'&&m==='GET'){await ownerSession(req,env);return json({role:'owner'})}
 fail(404,'Not found');
}
// Owner-only high-impact configuration; staff managers retain order, catalog,
// warehouse, and communication workflows. Never trust a client-supplied role.
export function guardAdmin(req,actor,path){
 if(actor.role==='owner')return;
 if(actor.role!=='manager')fail(403,'Management access required');
 if(path==='/api/admin/security/events'||(req.method!=='GET'&&(
  path==='/api/admin/hub'||path==='/api/admin/commerce/policy'||path==='/api/admin/autoverify/settings'||path.startsWith('/api/admin/ops-ai/settings')||path.startsWith('/api/admin/ops-ai/config')
 )))fail(403,'Only the owner may change this security or business configuration');
}
export async function auditAdmin(db,actor,p,req){
 if(req.method==='GET')return;
 // Every authenticated administrative write attempt is recorded before handling.
 const parts=p.slice('/api/admin/'.length).split('/');
 const groups=['staff','logistics','freight','finance','now','announcements','assistant','plus','autoverify','procurement','smart','commerce','hub','catalog','orders','drafts','colombia','ops-ai','push','security'];
 const actions=['create','disable','enable','reset','update','copy','direct-recheck','start','step','resolve','policy','simulate','settings','save','publish','withdraw','import','quote','review','source','match-product','begin','release','uncertain','probe','redeem','offer','freight'];
 const group=groups.includes(parts[0])?parts[0]:'other';
 const action=actions.includes(parts[1])?parts[1]:'write';
 await securityEvent(db,actor,group+'/'+action,'attempted');
}
export function workspaceBoundary(req,env){
 const ops=env.ATLAS_OPS_ORIGIN==='https://admin.atlascargo.vip'?env.ATLAS_OPS_ORIGIN:null;
 if(!ops)return null;
 const u=new URL(req.url),p=u.pathname,isOps=u.origin===ops;
 const privatePath=/^\/(?:market-admin(?:\.html)?|plus-admin(?:\.html)?|staff(?:\.html)?|staff\.js|atlas-guides\.js|command-[^/]+\.(?:js|css)|[^/]*(?:-admin|operations-polish|sourcing-studio-bulk)[^/]*\.(?:js|css))$/.test(p);
 const privateApi=/^\/api\/(?:admin|owner|staff)(?:\/|$)/.test(p);
 if(!isOps&&privateApi)return json({error:'Use the separate Atlas Operations workspace'},403);
 if(!isOps&&privatePath){
  if(req.method==='GET'&&(p.endsWith('.html')||['/market-admin','/plus-admin','/staff'].includes(p)))return Response.redirect(ops+p+u.search,302);
  return new Response('Not found',{status:404,headers:{'Cache-Control':'no-store'}});
 }
 if(isOps&&(p==='/'||p==='/index.html'||p==='/index'))return Response.redirect(ops+'/market-admin.html',302);
 if(isOps&&/^\/api\/customer\//.test(p))return json({error:'Use the Atlas customer app'},403);
 return null;
}

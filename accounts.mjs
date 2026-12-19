import {securityEvent} from './security.mjs';
// Account keys are random 256-bit secrets, not user-selected passwords.
// Only hashes are retained. No payment or supplier calls are made in this module.
const enc=new TextEncoder(), clock=()=>new Date().toISOString();
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const random=(n=32)=>Array.from(crypto.getRandomValues(new Uint8Array(n)),x=>x.toString(16).padStart(2,'0')).join('');
const error=(status,message)=>{throw Object.assign(new Error(message),{status})};
const text=(v,n,required=true)=>{if(typeof v!=='string'||v.length>n||(required&&!v.trim()))error(400,'Invalid field');return v.trim()};
const email=v=>{let x=text(v,254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))error(400,'Invalid email');return x};
const json=(o,status=200,cookie)=>Response.json(o,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(cookie?{'Set-Cookie':cookie}:{})}});
const cookieName='__Host-atlas_customer';
const cookie=(token,age)=>cookieName+'='+token+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+age;
const tokenFrom=req=>(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1)||'';
const memberMonth=(d=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit'}).formatToParts(d).filter(x=>x.type==='year'||x.type==='month').sort((a,b)=>a.type==='year'?-1:1).map(x=>x.value).join('-');
export const membershipPlan={name:'Atlas Plus',intro_cop:9900,renewal_cop:14900,intro_months:12,test_only:true};
export async function customerSession(req,db){
 const raw=tokenFrom(req);if(!/^[0-9a-f]{64}$/.test(raw))return null;
 return await db.prepare('SELECT c.* FROM atlas_sessions s JOIN atlas_customers c ON c.id=s.customer_id WHERE s.token_hash=? AND s.expires_at>?').bind(await hash(raw),Date.now()).first()||null;
}
export async function ownsOrder(req,db,id){if(req.method!=='GET'&&req.headers.get('origin')!==new URL(req.url).origin)return false;const who=await customerSession(req,db);if(!who)return false;return !!await db.prepare('SELECT order_id FROM atlas_account_orders WHERE order_id=? AND customer_id=?').bind(id,who.id).first()}
export async function orderAccount(db,who,addressId,mode){
 if(!who)return null;
 if(mode==='pickup'||!addressId)return null;
 const row=await db.prepare('SELECT label,recipient,phone,address,neighborhood FROM atlas_addresses WHERE id=? AND customer_id=?').bind(text(addressId,50),who.id).first();
 if(!row)error(400,'Saved address unavailable');return JSON.stringify(row);
}
export function linkOrderStatement(db,id,who,snapshot){return db.prepare('INSERT INTO atlas_account_orders(order_id,customer_id,delivery_snapshot,linked_at) VALUES(?,?,?,?)').bind(id,who.id,snapshot,clock())}
async function limit(db,key,max){
 const bucket=Math.floor(Date.now()/900000);
 const r=await db.prepare('INSERT INTO atlas_auth_limits(key,bucket,attempts) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET bucket=excluded.bucket,attempts=CASE WHEN atlas_auth_limits.bucket=excluded.bucket THEN atlas_auth_limits.attempts+1 ELSE 1 END RETURNING attempts').bind(await hash(key),bucket).first();
 if(r.attempts>max)error(429,'Too many attempts. Try again in 15 minutes.');
}
async function startSession(db,who,req,extra={}){
 const prev=tokenFrom(req),raw=random(),age=60*60*24*14;
 const statements=[db.prepare('DELETE FROM atlas_sessions WHERE expires_at<=? OR token_hash=?').bind(Date.now(),await hash(prev)),db.prepare('INSERT INTO atlas_sessions(token_hash,customer_id,expires_at) VALUES(?,?,?)').bind(await hash(raw),who.id,Date.now()+age*1000)];
 await db.batch(statements);return json({id:who.id,email:who.email,...extra},200,cookie(raw,age));
}
// Rotation and recovery are atomic. The conditional guard makes a used recovery
// code non-replayable and stops concurrent requests revoking a newly issued session.
async function rotateAccount(db,who,req,old,recoveryMode){
 const key=random(),recovery=random(),session=random(),age=60*60*24*14;
 const newHash=await hash(key),recoveryHash=await hash(recovery);
 const condition=recoveryMode?'EXISTS(SELECT 1 FROM atlas_customer_recovery WHERE customer_id=? AND recovery_hash=?)':'id=? AND access_hash=?';
 const args=[who.id,old],guard='EXISTS(SELECT 1 FROM atlas_customers WHERE id=? AND access_hash=?)',g=[who.id,newHash];
 const stm=[
  db.prepare(`UPDATE atlas_customers SET access_hash=? WHERE id=? AND ${condition}`).bind(newHash,who.id,...args),
  db.prepare(`DELETE FROM atlas_sessions WHERE customer_id=? AND ${guard}`).bind(who.id,...g),
  db.prepare(`INSERT INTO atlas_customer_recovery(customer_id,recovery_hash,updated_at) SELECT ?,?,? WHERE ${guard} ON CONFLICT(customer_id) DO UPDATE SET recovery_hash=excluded.recovery_hash,updated_at=excluded.updated_at`).bind(who.id,recoveryHash,clock(),...g),
  db.prepare(`INSERT INTO atlas_sessions(token_hash,customer_id,expires_at) SELECT ?,?,? WHERE ${guard}`).bind(await hash(session),who.id,Date.now()+age*1000,...g),
  db.prepare(`INSERT INTO atlas_security_events(id,actor_id,actor_role,action,outcome,occurred_at) SELECT ?,?,'customer',?,'success',? WHERE ${guard}`).bind(crypto.randomUUID(),who.id,recoveryMode?'customer.recover':'customer.key.rotate',clock(),...g)
 ];
 const r=await db.batch(stm);if(r[0].meta.changes!==1)error(409,'Credential changed or recovery already used');
 return json({id:who.id,email:who.email,access_key:key,recovery_key:recovery},200,cookie(session,age));
}
async function memberInfo(db,who){
 const month=memberMonth(),offer=await db.prepare('SELECT * FROM atlas_bulk_offers WHERE month=? AND enabled=1').bind(month).first();
 let code=null;
 if(who.membership_active&&offer){await db.prepare('INSERT OR IGNORE INTO atlas_member_codes(customer_id,month,code) VALUES(?,?,?)').bind(who.id,month,'ATLAS-'+month.replace('-','')+'-'+random(8).toUpperCase()).run();code=await db.prepare('SELECT code,used_at FROM atlas_member_codes WHERE customer_id=? AND month=?').bind(who.id,month).first()}
 return {...membershipPlan,active:who.membership_active===1,member_since:who.member_since,month,offer:who.membership_active&&offer?{description:offer.description,eligible_skus:offer.eligible_skus,discount_percent:offer.discount_percent,max_cop:offer.max_cop,...code}:null};
}
async function profile(db,who){
 let [addresses,orders,favorites,freight,membership]=await Promise.all([db.prepare('SELECT id,label,recipient,phone,address,neighborhood FROM atlas_addresses WHERE customer_id=? ORDER BY created_at DESC LIMIT 10').bind(who.id).all(),db.prepare('SELECT o.id,o.status,o.created_at FROM atlas_account_orders a JOIN market_orders o ON o.id=a.order_id WHERE a.customer_id=? ORDER BY o.created_at DESC LIMIT 200').bind(who.id).all(),db.prepare('SELECT product_id FROM atlas_favorites WHERE customer_id=? ORDER BY product_id LIMIT 100').bind(who.id).all(),db.prepare('SELECT id,details,priority,status,created_at FROM atlas_freight_requests WHERE customer_id=? ORDER BY created_at DESC LIMIT 50').bind(who.id).all(),memberInfo(db,who)]);
 return {id:who.id,email:who.email,addresses:addresses.results,orders:orders.results,favorites:favorites.results.map(x=>x.product_id),freight:freight.results,membership};
}
export async function customerRoute(p,m,req,env,body){
 if(!p.startsWith('/api/customer/'))return null;
 const db=env.MARKET_DB;
 if(m!=='GET'&&req.headers.get('origin')!==new URL(req.url).origin)error(403,'Invalid origin');
 if(p==='/api/customer/plan'&&m==='GET')return json(membershipPlan);
 if(p==='/api/customer/register'&&m==='POST'){
  const b=await body(req),addr=email(b.email);await limit(db,'register:'+ (req.headers.get('cf-connecting-ip')||'unknown'),10);
  if(!env.ATLAS_ALPHA_CODE||await hash(text(b.code,200))!==await hash(env.ATLAS_ALPHA_CODE))error(403,'Invalid alpha access code');
  const id=crypto.randomUUID(),key=random();
  let r=await db.prepare('INSERT OR IGNORE INTO atlas_customers(id,email,access_hash,created_at) VALUES(?,?,?,?)').bind(id,addr,await hash(key),clock()).run();
  if(r.meta.changes!==1)error(409,'Account cannot be created. Sign in if registered.');
  return startSession(db,{id,email:addr},req,{access_key:key});
 }
 if(p==='/api/customer/recover'&&m==='POST'){
  const b=await body(req),addr=email(b.email),key=text(b.recovery_key,64);
  await limit(db,'recovery-ip:'+(req.headers.get('cf-connecting-ip')||'unknown'),15);await limit(db,'recovery-email:'+addr,8);
  const who=await db.prepare('SELECT c.id,c.email,r.recovery_hash FROM atlas_customers c JOIN atlas_customer_recovery r ON r.customer_id=c.id WHERE c.email=?').bind(addr).first();
  const old=await hash(key);
  if(!who||!/^[a-f0-9]{64}$/.test(key)||who.recovery_hash!==old)error(401,'Invalid email or recovery key');
  return rotateAccount(db,who,req,old,true);
 }
 if(p==='/api/customer/login'&&m==='POST'){
  const b=await body(req),addr=email(b.email);await limit(db,'login-ip:'+(req.headers.get('cf-connecting-ip')||'unknown'),30);await limit(db,'login-email:'+addr,10);
  const k=text(b.key,64);let who=await db.prepare('SELECT * FROM atlas_customers WHERE email=?').bind(addr).first();
  if(!/^[0-9a-f]{64}$/.test(k)||!(who&&who.access_hash===await hash(k)))error(401,'Invalid account credentials');
  return startSession(db,who,req);
 }
 const who=await customerSession(req,db);
 if(p==='/api/customer/logout'&&m==='POST'){const raw=tokenFrom(req);if(raw)await db.prepare('DELETE FROM atlas_sessions WHERE token_hash=?').bind(await hash(raw)).run();return json({ok:true},200,cookie('',0))}
 if(!who)error(401,'Sign in required');
 if(p==='/api/customer/security'&&m==='GET'){
  const r=await db.prepare('SELECT updated_at FROM atlas_customer_recovery WHERE customer_id=?').bind(who.id).first();
  const n=await db.prepare('SELECT COUNT(*) n FROM atlas_sessions WHERE customer_id=? AND expires_at>?').bind(who.id,Date.now()).first();
  return json({recovery_configured:!!r,active_sessions:n.n});
 }
 if(p==='/api/customer/security'&&m==='POST'){
  const b=await body(req),key=text(b.key,64);
  await limit(db,'security:'+who.id,8);
  if(!/^[a-f0-9]{64}$/.test(key)||await hash(key)!==who.access_hash)error(401,'Current private access key is incorrect');
  if(b.action==='rotate')return rotateAccount(db,who,req,who.access_hash,false);
  if(b.action==='recovery'){
   const recovery=random();
   const r=await db.batch([db.prepare(`INSERT INTO atlas_customer_recovery(customer_id,recovery_hash,updated_at) SELECT id,?,? FROM atlas_customers WHERE id=? AND access_hash=? ON CONFLICT(customer_id) DO UPDATE SET recovery_hash=excluded.recovery_hash,updated_at=excluded.updated_at`).bind(await hash(recovery),clock(),who.id,who.access_hash),db.prepare(`INSERT INTO atlas_security_events(id,actor_id,actor_role,action,outcome,occurred_at) SELECT ?,?,'customer','customer.recovery.create','success',? WHERE EXISTS(SELECT 1 FROM atlas_customers WHERE id=? AND access_hash=?)`).bind(crypto.randomUUID(),who.id,clock(),who.id,who.access_hash)]);
   if(r[0].meta.changes!==1)error(409,'Account key changed; sign in again');
   return json({recovery_key:recovery});
  }
  if(b.action==='signout_others'){
   const current=await hash(tokenFrom(req));
   await db.prepare('DELETE FROM atlas_sessions WHERE customer_id=? AND token_hash<>?').bind(who.id,current).run();
   await securityEvent(db,{id:who.id,role:'customer'},'customer.sessions.revoke','success');return json({ok:true});
  }
  error(400,'Invalid security action')
 }
 if(p==='/api/customer/me'&&m==='GET')return json(await profile(db,who));
 if(p==='/api/customer/addresses'&&m==='POST'){
  const b=await body(req);
  if(b.remove===true){await db.prepare('DELETE FROM atlas_addresses WHERE id=? AND customer_id=?').bind(text(b.id,50),who.id).run();return json(await profile(db,who))}
  const values=[text(b.label,40),text(b.recipient,100),text(b.phone,30),text(b.address,200),text(b.neighborhood||'',100,false)];
  if(b.id){let r=await db.prepare('UPDATE atlas_addresses SET label=?,recipient=?,phone=?,address=?,neighborhood=? WHERE id=? AND customer_id=?').bind(...values,text(b.id,50),who.id).run();if(!r.meta.changes)error(404,'Address not found')}
  else {let r=await db.prepare('INSERT INTO atlas_addresses(id,customer_id,label,recipient,phone,address,neighborhood,created_at) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM atlas_addresses WHERE customer_id=?)<10').bind(crypto.randomUUID(),who.id,...values,clock(),who.id).run();if(!r.meta.changes)error(409,'Maximum 10 addresses')}
  return json(await profile(db,who));
 }
 if(p==='/api/customer/favorites'&&m==='POST'){
  const b=await body(req);if(!Number.isSafeInteger(b.id)||b.id<=0||typeof b.saved!=='boolean')error(400,'Invalid product');
  if(b.saved)await db.prepare('INSERT OR IGNORE INTO atlas_favorites(customer_id,product_id) SELECT ?,? WHERE (SELECT COUNT(*) FROM atlas_favorites WHERE customer_id=?)<100 AND EXISTS(SELECT 1 FROM market_catalog WHERE id=?)').bind(who.id,b.id,who.id,b.id).run();
  else await db.prepare('DELETE FROM atlas_favorites WHERE customer_id=? AND product_id=?').bind(who.id,b.id).run();return json(await profile(db,who));
 }
 if(p==='/api/customer/link-order'&&m==='POST'){
  const b=await body(req),id=text(b.id,50),key=text(b.token,200),r=await db.prepare('SELECT token_hash FROM market_orders WHERE id=?').bind(id).first();
  if(!r||r.token_hash!==await hash(key))error(404,'Order not found');
  await db.prepare('INSERT OR IGNORE INTO atlas_account_orders(order_id,customer_id,linked_at) VALUES(?,?,?)').bind(id,who.id,clock()).run();
  const owner=await db.prepare('SELECT customer_id FROM atlas_account_orders WHERE order_id=?').bind(id).first();if(owner.customer_id!==who.id)error(409,'Order already linked to another account');return json(await profile(db,who));
 }
 if(p==='/api/customer/membership'&&m==='POST'){
  const b=await body(req);if(typeof b.active!=='boolean'||(b.active&&b.test_ack!==true))error(400,'Confirm test membership');
  await db.prepare('UPDATE atlas_customers SET membership_active=?,member_since=CASE WHEN ?=1 THEN COALESCE(member_since,?) ELSE member_since END WHERE id=?').bind(b.active?1:0,b.active?1:0,clock(),who.id).run();
  if(!b.active)await db.prepare("UPDATE atlas_freight_requests SET priority=0 WHERE customer_id=? AND status IN ('requested','waitlisted')").bind(who.id).run();return json(await profile(db,await db.prepare('SELECT * FROM atlas_customers WHERE id=?').bind(who.id).first()));
 }
 if(p==='/api/customer/freight'&&m==='POST'){
  const b=await body(req),structured=b.cargo!==undefined;
  let details,ref;
  if(structured){
   const x=b.cargo;
   if(!x||typeof x!=='object'||!['freight','special'].includes(x.service)||!['purchased','assistance','undecided'].includes(x.purchase_status)||!(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(b.request_key||'')))error(400,'Invalid freight request');
   const type=text(x.type,140),origin=text(x.origin,120),dimensions=text(x.dimensions||'',100,false),weight=text(x.weight||'',60,false),date=text(x.date||'',10,false),notes=text(x.notes,350);
   if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date))error(400,'Invalid desired date');
   details=text(['Service / Servicio: '+(x.service==='special'?'Special cargo / Carga especial':'Freight / Transporte'),'Type / Tipo: '+type,'Purchase / Compra: '+({purchased:'Purchased / Comprado',assistance:'Assistance / Asistencia',undecided:'Undecided / Por definir'})[x.purchase_status],'Origin / Origen: '+origin,weight?'Weight / Peso: '+weight:'',dimensions?'Dimensions / Medidas: '+dimensions:'',date?'Desired date / Fecha deseada: '+date:'','Details / Detalles: '+notes].filter(Boolean).join('\n'),900);
   ref='FR-'+b.request_key;
  }else{details=text(b.details,900);ref='FR-'+crypto.randomUUID()}
  const prior=await db.prepare('SELECT customer_id,details FROM atlas_freight_requests WHERE id=?').bind(ref).first();
  if(prior&&(prior.customer_id!==who.id||prior.details!==details))error(409,'Request reference already used; review your requests');
  if(!prior){
   const r=await db.prepare("INSERT OR IGNORE INTO atlas_freight_requests(id,customer_id,details,priority,created_at) SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM atlas_freight_requests WHERE customer_id=? AND status IN ('requested','reviewed','waitlisted'))<5").bind(ref,who.id,details,who.membership_active===1?1:0,clock(),who.id).run();
   if(!r.meta.changes){const found=await db.prepare('SELECT customer_id,details FROM atlas_freight_requests WHERE id=?').bind(ref).first();if(!found||found.customer_id!==who.id||found.details!==details)error(409,'Maximum five open freight requests or reference changed')}
  }
  return json({...await profile(db,who),created_ref:ref});
 }
 if(p==='/api/customer/freight-detail'&&m==='GET'){
  const ref=new URL(req.url).searchParams.get('ref')||'';
  const row=await db.prepare('SELECT id,details,priority,status,created_at FROM atlas_freight_requests WHERE id=? AND customer_id=?').bind(ref,who.id).first();
  if(!row)error(404,'Request not found');return json(row)
 }
 error(404,'Not found');
}
export async function memberAdmin(p,m,req,env,body){
 if(!p.startsWith('/api/admin/plus/'))return null;
 const db=env.MARKET_DB,month=memberMonth();
 if(p==='/api/admin/plus/overview'&&m==='GET'){
  const [members,freight,offer,codes,orders]=await Promise.all([
   db.prepare('SELECT id,email,member_since,membership_active FROM atlas_customers ORDER BY created_at DESC LIMIT 200').all(),
   db.prepare("SELECT f.*, c.email FROM atlas_freight_requests f JOIN atlas_customers c ON c.id=f.customer_id ORDER BY CASE WHEN f.status='closed' THEN 1 ELSE 0 END,f.priority DESC,f.created_at LIMIT 200").all(),
   db.prepare('SELECT * FROM atlas_bulk_offers WHERE month=?').bind(month).first(),
   db.prepare('SELECT m.code,m.used_at,m.used_sku,c.email,c.membership_active FROM atlas_member_codes m JOIN atlas_customers c ON c.id=m.customer_id WHERE m.month=? ORDER BY c.email LIMIT 200').bind(month).all(),
   db.prepare('SELECT a.order_id,a.delivery_snapshot,c.email,o.status FROM atlas_account_orders a JOIN atlas_customers c ON c.id=a.customer_id JOIN market_orders o ON o.id=a.order_id ORDER BY a.linked_at DESC LIMIT 100').all()
  ]);return json({month,members:members.results,freight:freight.results,offer,codes:codes.results,orders:orders.results});
 }
 if(p==='/api/admin/plus/offer'&&m==='POST'){
  const b=await body(req),desc=text(b.description,300),skus=text(b.eligible_skus,500);
  const skuList=skus.split(',').map(x=>x.trim().toUpperCase()).filter(Boolean);
  if(!skuList.length||skuList.some(x=>!(/^[A-Z0-9_-]{1,40}$/).test(x))||!Number.isInteger(b.discount_percent)||b.discount_percent<1||b.discount_percent>10||!Number.isInteger(b.max_cop)||b.max_cop<1000||b.max_cop>20000||typeof b.enabled!=='boolean')error(400,'Invalid bulk offer');
  await db.prepare('INSERT INTO atlas_bulk_offers(month,description,eligible_skus,discount_percent,max_cop,enabled) VALUES(?,?,?,?,?,?) ON CONFLICT(month) DO UPDATE SET description=excluded.description,eligible_skus=excluded.eligible_skus,discount_percent=excluded.discount_percent,max_cop=excluded.max_cop,enabled=excluded.enabled').bind(month,desc,skuList.join(','),b.discount_percent,b.max_cop,b.enabled?1:0).run();return json({ok:true});
 }
 if(p==='/api/admin/plus/freight'&&m==='POST'){
  const b=await body(req);if(!['reviewed','waitlisted','closed'].includes(b.status))error(400,'Invalid status');let r=await db.prepare('UPDATE atlas_freight_requests SET status=? WHERE id=? AND status<>\'closed\'').bind(b.status,text(b.id,50)).run();if(!r.meta.changes)error(404,'Open request not found');return json({ok:true});
 }
 if(p==='/api/admin/plus/redeem'&&m==='POST'){
  const b=await body(req),code=text(b.code,80).toUpperCase(),sku=text(b.sku,40).toUpperCase();
  if(b.test_ack!==true)error(400,'Confirm test redemption');
  const offer=await db.prepare('SELECT * FROM atlas_bulk_offers WHERE month=? AND enabled=1').bind(month).first();
  if(!offer||!offer.eligible_skus.split(',').includes(sku))error(409,'SKU not eligible in the current offer');
  let r=await db.prepare('UPDATE atlas_member_codes SET used_at=?,used_sku=? WHERE code=? AND month=? AND used_at IS NULL AND EXISTS(SELECT 1 FROM atlas_customers c WHERE c.id=atlas_member_codes.customer_id AND c.membership_active=1)').bind(clock(),sku,code,month).run();if(r.meta.changes!==1)error(409,'Code invalid, used, or membership inactive');return json({ok:true,test_only:true,discount_percent:offer.discount_percent,max_cop:offer.max_cop});
 }
 error(404,'Not found');
}

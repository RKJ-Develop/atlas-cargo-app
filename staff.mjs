import {authLimit,securityEvent} from './security.mjs';
import {logisticsRoute} from './logistics.mjs';
const enc=new TextEncoder(),now=()=>new Date().toISOString();
const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),v=>v.toString(16).padStart(2,'0')).join('');
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
const name='__Host-atlas_staff',age=8*60*60;
const cookie=(token,max)=>name+'='+token+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+max;
const raw=req=>(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||'';
const json=(data,status=200,c)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(c?{'Set-Cookie':c}:{})}});
const one=(db,q,...args)=>db.prepare(q).bind(...args).first(),all=async(db,q,...args)=>(await db.prepare(q).bind(...args).all()).results;
const roles=['manager','warehouse_origin','warehouse_hub','courier'];
const modules={manager:['security','manager-operations','manager-dispatch','manager-training','manager-finance','manager-now'],warehouse_origin:['security','origin-receiving','exceptions'],warehouse_hub:['security','hub-receiving','exceptions'],courier:['security','courier-delivery','courier-exceptions']};
const pub=r=>({id:r.id,email:r.email,name:r.name,role:r.role,active:r.active});
const field=(v,max)=>{if(typeof v!=='string'||!v.trim()||v.length>max)fail(400,'Check the required fields');return v.trim()};
const email=v=>{const s=field(v,254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))fail(400,'Enter a valid email');return s};
const sameOrigin=req=>{if(req.method!=='GET'&&req.headers.get('origin')!==new URL(req.url).origin)fail(403,'Invalid origin')};
export async function staffSession(req,db){
 const token=raw(req);if(!/^[a-f0-9]{64}$/.test(token))return null;
 return await one(db,'SELECT s.id,s.email,s.name,s.role,s.active FROM atlas_staff_sessions t JOIN atlas_staff s ON s.id=t.staff_id WHERE t.token_hash=? AND t.expires_at>? AND s.active=1 AND s.key_version=t.key_version',await hash(token),Date.now())||null;
}
export async function staffManager(req,db){
 const who=await staffSession(req,db);if(!who)fail(401,'Staff session expired. Sign in again.');
 if(who.role!=='manager')fail(403,'Manager access required');sameOrigin(req);return who;
}
export async function staffRoute(p,m,req,env,body){
 if(!p.startsWith('/api/staff/'))return null;
 sameOrigin(req);const db=env.MARKET_DB,route=p.slice(11);
 if(route==='login'&&m==='POST'){
  const b=await body(req),e=email(b.email),key=field(b.key,100);
  await authLimit(db,'staff-ip:'+(req.headers.get('cf-connecting-ip')||'unknown'),30);await authLimit(db,'staff-email:'+e,12);
  const who=await one(db,'SELECT * FROM atlas_staff WHERE email=? AND active=1',e);
  const digest=await hash(key);if(!who||!/^[a-f0-9]{64}$/.test(key)||digest!==who.key_hash){await securityEvent(db,{id:who?.id||'unknown',role:'staff'},'staff.login','denied');fail(401,'Invalid employee email or access key')}
  const token=random(),expires=Date.now()+age*1000;
  await db.batch([db.prepare('DELETE FROM atlas_staff_sessions WHERE expires_at<=? OR token_hash=?').bind(Date.now(),await hash(raw(req))),db.prepare('INSERT INTO atlas_staff_sessions(token_hash,staff_id,key_version,expires_at) VALUES(?,?,?,?)').bind(await hash(token),who.id,who.key_version,expires)]);
  await securityEvent(db,who,'staff.login','success');return json(pub(who),200,cookie(token,age))
 }
 if(route==='logout'&&m==='POST'){
  const who=await staffSession(req,db);const token=raw(req);if(/^[a-f0-9]{64}$/.test(token))await db.prepare('DELETE FROM atlas_staff_sessions WHERE token_hash=?').bind(await hash(token)).run();
  if(who)await securityEvent(db,who,'staff.logout','success');return json({ok:true},200,cookie('',0))
 }
 const who=await staffSession(req,db);if(!who)fail(401,'Staff sign-in required');
 if(route==='me'&&m==='GET')return json(pub(who));
 if(route==='training'&&m==='GET')return json({required:modules[who.role],completed:await all(db,'SELECT module_id,completed_at FROM atlas_staff_training WHERE staff_id=?',who.id)});
 if(route==='training'&&m==='POST'){
  const b=await body(req);if(!modules[who.role].includes(b.module_id))fail(400,'Unknown training module for your role');
  await db.prepare('INSERT OR IGNORE INTO atlas_staff_training VALUES(?,?,?)').bind(who.id,b.module_id,now()).run();return json({ok:true})
 }
 if(route.startsWith('work/')){
  if(who.role==='manager')fail(403,'Open the Operations Center');
  return logisticsRoute('/api/admin/logistics/'+route.slice(5),m,req,env,body,true,who)
 }
 fail(404,'Not found')
}
export async function staffAdminRoute(p,m,req,env,body,actor){
 if(!p.startsWith('/api/admin/staff/'))return null;
 const db=env.MARKET_DB,route=p.slice(17),owner=actor.role==='owner';
 if(!owner&&actor.role!=='manager')fail(403,'Manager access required');
 if(route==='list'&&m==='GET'){
  const people=await all(db,'SELECT id,email,name,role,active,created_at,updated_at FROM atlas_staff ORDER BY active DESC,name LIMIT 500');
  const progress=await all(db,'SELECT staff_id,module_id,completed_at FROM atlas_staff_training');
  return json({staff:people.map(s=>({...s,training_total:modules[s.role].length,training_completed:progress.filter(x=>x.staff_id===s.id&&modules[s.role].includes(x.module_id)).length})),owner})
 }
 if(m!=='POST')fail(405,'Method not allowed');sameOrigin(req);const b=await body(req);
 if(route==='create'){
  const role=b.role;if(!roles.includes(role)||(!owner&&role==='manager'))fail(403,'Only the owner can create managers');
  const e=email(b.email),n=field(b.name,100),id='ST-'+crypto.randomUUID(),key=random(),ts=now();
  try{await db.prepare('INSERT INTO atlas_staff(id,email,name,role,key_hash,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').bind(id,e,n,role,await hash(key),ts,ts).run()}catch(err){if(String(err.message).includes('UNIQUE'))fail(409,'A staff account already uses this email');throw err}
  return json({id,email:e,key,role},201)
 }
 if(['disable','reset','enable'].includes(route)){
  const id=field(b.id,80),r=await one(db,'SELECT id,email,role,active FROM atlas_staff WHERE id=?',id);if(!r)fail(404,'Staff account not found');if(!owner&&r.role==='manager')fail(403,'Only the owner can manage manager accounts');
  if(route==='enable'&&r.active)fail(409,'Account is already active');
  const key=route==='disable'?null:random(),ts=now();
  const stmt=key?db.prepare('UPDATE atlas_staff SET active=1,key_hash=?,key_version=key_version+1,updated_at=? WHERE id=?').bind(await hash(key),ts,id):db.prepare('UPDATE atlas_staff SET active=0,key_version=key_version+1,updated_at=? WHERE id=?').bind(ts,id);
  await db.batch([stmt,db.prepare('DELETE FROM atlas_staff_sessions WHERE staff_id=?').bind(id)]);
  return json({ok:true,id,email:r.email,...(key?{key}: {})})
 }
 fail(404,'Not found')
}

import {customerSession} from './accounts.mjs';
const json=(x,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const text=(v,max)=>{if(typeof v!=='string'||!v.trim()||v.length>max)fail(400,'Invalid text');return v.trim()};
const topics=new Set('privacy urgent payment schedule hours address membership order availability freight shipping price account restrictions how human greeting browse unknown catalog'.split(' '));
const topic=v=>typeof v==='string'&&(topics.has(v)||/^custom-[a-z0-9-]{1,40}$/.test(v))?v:fail(400,'Invalid topic');
const keyOk=k=>typeof k==='string'&&(['hours','address','schedule'].includes(k)||/^custom-[a-z0-9-]{1,40}$/.test(k));
const iso=()=>new Date().toISOString();
const sensitive=v=>/\b(?:[a-f0-9]{64}|(?:\d[ -]?){13,19}|Bearer\s+\S+)\b/i.test(v);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const requireOrigin=req=>{if(req.headers.get('origin')!==new URL(req.url).origin)fail(403,'Invalid origin')};
const publicFaq=r=>({key:r.key,phrases:JSON.parse(r.phrases),es:r.es,en:r.en,expires_at:r.expires_at??null});
const ticketFields='id,topic,message,reply,status,created_at,updated_at';
export async function assistantRoute(p,m,req,env,body,isAdmin=false){
 const prefix=isAdmin?'/api/admin/assistant/':'/api/assistant/';
 if(!p.startsWith(prefix))return null;
 const route=p.slice(prefix.length),db=env.MARKET_DB;
 if(m!=='GET')requireOrigin(req);
 if(!isAdmin&&route==='knowledge'&&m==='GET'){
  const {results}=await db.prepare('SELECT key,phrases,es,en,expires_at FROM atlas_assistant_faq WHERE enabled=1 AND (expires_at IS NULL OR expires_at>?) ORDER BY key LIMIT 100').bind(iso()).all();
  return json(results.map(publicFaq));
 }
 if(isAdmin){
  if(route==='dashboard'&&m==='GET'){
   const [faq,tickets,feedback]=await Promise.all([
    db.prepare('SELECT * FROM atlas_assistant_faq ORDER BY key LIMIT 100').all(),
    db.prepare("SELECT t.id,t.topic,t.message,t.reply,t.status,t.created_at,t.updated_at,c.email FROM atlas_assistant_tickets t JOIN atlas_customers c ON c.id=t.customer_id ORDER BY CASE WHEN t.status='open' THEN 0 ELSE 1 END,t.updated_at DESC LIMIT 150").all(),
    db.prepare("SELECT topic,SUM(CASE WHEN helpful=1 THEN 1 ELSE 0 END) helpful,SUM(CASE WHEN helpful=0 THEN 1 ELSE 0 END) unhelpful FROM atlas_assistant_feedback WHERE day>=? GROUP BY topic ORDER BY unhelpful DESC,helpful DESC").bind(new Date(Date.now()-29*86400000).toISOString().slice(0,10)).all()
   ]);
   return json({faq:faq.results.map(r=>({...publicFaq(r),enabled:!!r.enabled,expires_at:r.expires_at})),tickets:tickets.results,feedback:feedback.results});
  }
  if(route==='faq'&&m==='POST'){
   const b=await body(req);if(!keyOk(b.key)||typeof b.enabled!=='boolean')fail(400,'Invalid FAQ key');
   const es=text(b.es,1200),en=text(b.en,1200);
   let expires=null;if(b.expires){if(typeof b.expires!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(b.expires))fail(400,'Invalid expiry date');const d=new Date(b.expires+'T23:59:59-05:00');if(!Number.isFinite(d.getTime()))fail(400,'Invalid expiry date');expires=d.toISOString()}
   if(b.key==='schedule'&&b.enabled&&(!expires||expires<=iso()))fail(400,'Set a future sailing answer expiration date (Colombia time)');
   if(sensitive(es)||sensitive(en))fail(400,'Do not publish credentials or payment details');
   if(!Array.isArray(b.phrases)||b.phrases.length>12||b.phrases.some(v=>typeof v!=='string'||!v.trim()||v.length>120||sensitive(v)))fail(400,'Invalid phrases');
   if(b.key.startsWith('custom-')&&!b.phrases.length)fail(400,'Add exact question phrases');
   const old=await db.prepare('SELECT key FROM atlas_assistant_faq WHERE key=?').bind(b.key).first();
   if(!old&&(await db.prepare('SELECT COUNT(*) AS n FROM atlas_assistant_faq').first()).n>=100)fail(409,'FAQ limit reached');
   await db.prepare('INSERT INTO atlas_assistant_faq(key,phrases,es,en,enabled,expires_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET phrases=excluded.phrases,es=excluded.es,en=excluded.en,enabled=excluded.enabled,expires_at=excluded.expires_at,updated_at=excluded.updated_at').bind(b.key,JSON.stringify(b.phrases.map(x=>x.trim())),es,en,b.enabled?1:0,expires,iso()).run();
   return json({ok:true});
  }
  if(route==='reply'&&m==='POST'){
   const b=await body(req),reply=text(b.reply,2000);
   if(!uuid(b.id)||typeof b.updated_at!=='string'||sensitive(reply))fail(400,'Invalid reply or sensitive information');
   const result=await db.prepare("UPDATE atlas_assistant_tickets SET reply=?,status='answered',updated_at=? WHERE id=? AND updated_at=? AND status='open'").bind(reply,iso(),b.id,b.updated_at).run();
   if(result.meta.changes!==1)fail(409,'Ticket changed; reload');
   return json({ok:true});
  }
  return json({error:'Not found'},404);
 }
 const who=await customerSession(req,db);if(!who)fail(401,'Sign in required');
 if(route==='status'&&m==='GET'){
  const [orders,freight]=await Promise.all([
   db.prepare('SELECT o.id,o.status,o.updated_at,o.delivery_mode FROM atlas_account_orders a JOIN market_orders o ON o.id=a.order_id WHERE a.customer_id=? ORDER BY o.updated_at DESC LIMIT 10').bind(who.id).all(),
   db.prepare('SELECT id,status,priority,created_at FROM atlas_freight_requests WHERE customer_id=? ORDER BY created_at DESC LIMIT 10').bind(who.id).all()
  ]);
  return json({orders:orders.results,freight:freight.results});
 }
 if(route==='tickets'&&m==='GET'){
  const {results}=await db.prepare('SELECT '+ticketFields+' FROM atlas_assistant_tickets WHERE customer_id=? ORDER BY created_at DESC LIMIT 30').bind(who.id).all();return json(results);
 }
 if(route==='tickets'&&m==='POST'){
  const b=await body(req),message=text(b.message,900),kind=topic(b.topic);
  if(!uuid(b.id)||sensitive(message)||b.consent!==true)fail(400,'Invalid request; remove sensitive data and confirm');
  const prior=await db.prepare('SELECT '+ticketFields+' FROM atlas_assistant_tickets WHERE id=? AND customer_id=?').bind(b.id,who.id).first();
  if(prior)return json(prior);
  const ts=iso(),since=new Date(Date.now()-86400000).toISOString();
  const r=await db.prepare("INSERT OR IGNORE INTO atlas_assistant_tickets(id,customer_id,topic,message,status,created_at,updated_at) SELECT ?,?,?,?,'open',?,? WHERE (SELECT COUNT(*) FROM atlas_assistant_tickets WHERE customer_id=? AND status='open')<5 AND (SELECT COUNT(*) FROM atlas_assistant_tickets WHERE customer_id=? AND created_at>=?)<10").bind(b.id,who.id,kind,message,ts,ts,who.id,who.id,since).run();
  const ticket=await db.prepare('SELECT '+ticketFields+' FROM atlas_assistant_tickets WHERE id=? AND customer_id=?').bind(b.id,who.id).first();
  if(!ticket)fail(429,'Support request limit reached; review existing requests');
  return json(ticket,r.meta.changes?201:200);
 }
 if(route==='feedback'&&m==='POST'){
  const b=await body(req),kind=topic(b.topic);
  if(typeof b.helpful!=='boolean')fail(400,'Invalid feedback');
  if(kind.startsWith('custom-')&&!await db.prepare('SELECT key FROM atlas_assistant_faq WHERE key=? AND enabled=1').bind(kind).first())fail(400,'Unknown topic');
  const day=iso().slice(0,10);
  // Explicit votes only, one per signed-in customer and topic per day; never save chat text.
  await db.prepare('INSERT INTO atlas_assistant_feedback(customer_id,day,topic,helpful) VALUES(?,?,?,?) ON CONFLICT(customer_id,day,topic) DO UPDATE SET helpful=excluded.helpful').bind(who.id,day,kind,b.helpful?1:0).run();
  return json({ok:true});
 }
 return json({error:'Not found'},404);
}

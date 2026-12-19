import {imageRoute,validPhoto,validPhotoId,checkImageEdit} from './now-images.mjs';
import {customerSession,orderAccount} from './accounts.mjs';
const now=()=>new Date().toISOString(),fail=(status,message)=>{throw Object.assign(Error(message),{status})};
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const all=async(db,q,...v)=>(await db.prepare(q).bind(...v).all()).results,one=(db,q,...v)=>db.prepare(q).bind(...v).first(),run=(db,q,...v)=>db.prepare(q).bind(...v).run();
const text=(v,max,required=true)=>{if(typeof v!=='string'||v.length>max||(required&&!v.trim()))fail(400,'Complete the required fields');return v.trim()};
const integer=(v,min,max)=>{if(!Number.isSafeInteger(v)||v<min||v>max)fail(400,'Invalid whole-number amount');return v};
const categories=['water','pantry','household','personal','other'];
const uuid=()=>crypto.randomUUID(),code=()=> 'AN-'+Array.from(crypto.getRandomValues(new Uint8Array(8)),v=>v.toString(16).padStart(2,'0')).join('').toUpperCase();
const datePattern=/^\d{4}-\d{2}-\d{2}$/;
const today=()=>new Date(Date.now()-5*3600*1000).toISOString().slice(0,10);
const validDate=v=>datePattern.test(v)&&!isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const amount=(p,plus)=>plus?Math.max(1,p.price_cop-Math.floor(p.price_cop*p.plus_percent/100)):p.price_cop;
const aggregate="SELECT p.*,(SELECT credit FROM atlas_now_image_provenance ip WHERE ip.photo_id=p.photo) AS photo_credit,(SELECT source_url FROM atlas_now_image_provenance ip WHERE ip.photo_id=p.photo AND ip.source_url LIKE 'https://images.openfoodfacts.org/%') AS photo_credit_url,COALESCE(SUM(l.on_hand),0) on_hand,COALESCE(SUM(l.held),0) held,COALESCE(SUM(CASE WHEN l.expires_on IS NULL OR l.expires_on>date('now','-5 hours') THEN l.on_hand-l.held ELSE 0 END),0) available,COALESCE(SUM(CASE WHEN l.expires_on<=date('now','-5 hours') THEN l.on_hand ELSE 0 END),0) expired_units FROM atlas_now_products p LEFT JOIN atlas_now_lots l ON l.product_id=p.id ";
const config=async db=>one(db,'SELECT * FROM atlas_now_config WHERE id=1');
const sameOrigin=req=>{if(req.method!=='GET'&&req.headers.get('origin')!==new URL(req.url).origin)fail(403,'Invalid origin')};
async function guard(fn){try{return await fn()}catch(e){const s=String(e.message);if(/now_(stock_changed|price_changed|delivery_changed|incomplete|invalid_transition|expired)|UNIQUE constraint failed/i.test(s))fail(409,'Stock, price or record changed. Refresh and try again.');if(s.includes('now_hold_limit'))fail(409,'Maximum three open local reservations. Release an existing reservation first.');throw e}}
async function sweep(db){const ts=now();await run(db,"UPDATE atlas_now_orders SET state='expired',changed_at=?,changed_by='system',reason='Reservation or lot expired' WHERE state='held' AND (expires_at<=? OR EXISTS(SELECT 1 FROM atlas_now_allocations a JOIN atlas_now_lots l ON l.id=a.lot_id WHERE a.order_id=atlas_now_orders.id AND l.expires_on IS NOT NULL AND l.expires_on<=date('now','-5 hours')))",ts,Date.now())}
export const expireNowHolds=sweep;
function publicProduct(p,plus){return {id:p.id,name_en:p.name_en,name_es:p.name_es,brand:p.brand,pack:p.pack,category:p.category,price_cop:p.price_cop,unit_cop:amount(p,plus),available:p.available,photo:p.photo?'/api/now/photo/'+p.photo:null,photo_credit:p.photo_credit||null,photo_credit_url:p.photo_credit_url||null,plus_percent:plus?p.plus_percent:0}}
const safeOrder=async(db,r,admin=false)=>{const lines=await all(db,'SELECT product_id,name_en,name_es,pack,qty,unit_cop FROM atlas_now_lines WHERE order_id=? ORDER BY product_id',r.id);return {id:r.id,mode:r.mode,state:r.state,delivery_cop:r.delivery_cop,merchandise_cop:r.merchandise_cop,total_cop:r.total_cop,plus_test:!!r.plus_test,created_at:r.created_at,expires_at:r.expires_at,pickup_note:r.pickup_note,pickup_code:!admin&&r.state==='held'?r.pickup_code:undefined,delivery_snapshot:admin&&r.state==='held'&&r.delivery_snapshot?JSON.parse(r.delivery_snapshot):undefined,lines,...(admin?{member_ref:r.customer_id,reason:r.reason}:{}),alpha:true}}
function decodePhoto(v){
 const m=typeof v==='string'&&v.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);if(!m)fail(400,'Use JPEG, PNG or WebP');
 let bytes;try{bytes=Uint8Array.from(atob(m[2]),x=>x.charCodeAt(0))}catch{fail(400,'Invalid photo')}
 if(bytes.length<20||bytes.length>500000)fail(400,'Photo must be under 500 KB');
 const sig=m[1]==='jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:m[1]==='png'?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71:String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';
 if(!sig)fail(400,'Invalid photo signature');return {mime:'image/'+m[1],bytes:bytes.buffer}
}
async function catalog(db,who){await sweep(db);const plus=who?.membership_active===1;
 const rows=await all(db,aggregate+'WHERE p.published=1 AND '+validPhoto('p')+' GROUP BY p.id HAVING available>0 ORDER BY p.category,p.brand,p.name_en LIMIT 500');
 const c=await config(db);return {products:rows.map(p=>publicProduct(p,plus)),delivery_enabled:!!c.delivery_enabled,delivery_cop:c.delivery_cop,plus_test:plus,observed_at:now()}}
export async function nowRoute(p,m,req,env,body,actor=null){
 const admin=p.startsWith('/api/admin/now/'),pub=p.startsWith('/api/now/');
 if(!admin&&!pub)return null;const db=env.MARKET_DB,key=p.slice(admin?15:9);
 sameOrigin(req);
 if(admin&&(!actor||!['owner','manager'].includes(actor.role)))fail(403,'Manager access required');
 if(admin&&key.startsWith('images/'))return imageRoute(key,m,req,env,body,actor);
 if(pub&&key.startsWith('photo/')&&m==='GET'){
  const id=key.slice(6);if(!/^[a-f0-9-]{36}$/.test(id))fail(404,'Photo not found');
  const r=await one(db,'SELECT f.mime,f.bytes FROM atlas_now_photos f WHERE f.id=? AND EXISTS(SELECT 1 FROM atlas_now_products p WHERE p.photo=f.id AND p.published=1) AND '+validPhotoId('f.id'),id);
  if(!r)fail(404,'Photo not found');return new Response(new Uint8Array(r.bytes),{headers:{'Content-Type':r.mime,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
 }
 if(pub&&key==='catalog'&&m==='GET')return json(await catalog(db,await customerSession(req,db)));
 if(pub){
  const who=await customerSession(req,db);if(!who)fail(401,'Sign in to reserve local products');await sweep(db);
  if(key==='orders'&&m==='GET'){
   const ref=new URL(req.url).searchParams.get('ref');
   if(ref){if(!/^NOW-[a-f0-9-]{36}$/.test(ref))fail(404,'Reservation not found');const row=await one(db,"SELECT * FROM atlas_now_orders WHERE id=? AND customer_id=? AND state<>'building'",ref,who.id);if(!row)fail(404,'Reservation not found');return json([await safeOrder(db,row)])}
   const rows=await all(db,"SELECT * FROM atlas_now_orders WHERE customer_id=? AND state<>'building' ORDER BY created_at DESC LIMIT 50",who.id);return json(await Promise.all(rows.map(r=>safeOrder(db,r))))
  }
  if(key==='reserve'&&m==='POST'){
   const b=await body(req),requestKey=text(b.request_key,64);
   if(!/^[a-f0-9-]{36}$/i.test(requestKey))fail(400,'Invalid reservation key');
   const existing=await one(db,'SELECT * FROM atlas_now_orders WHERE customer_id=? AND request_key=?',who.id,requestKey);if(existing)return json(await safeOrder(db,existing));
   if(b.ack!==true||!Array.isArray(b.items)||!b.items.length||b.items.length>12)fail(400,'Confirm Alpha reservation and select up to 12 products');
   const mode=b.mode;if(!['pickup','courier'].includes(mode))fail(400,'Invalid delivery method');
   const c=await config(db),fee=mode==='courier'?c.delivery_cop:0;
   if(mode==='courier'&&(!c.delivery_enabled||!b.address_id))fail(400,'Delivery requires a saved San Andrés address and enabled courier service');
   if(b.delivery_cop!==fee)fail(409,'Delivery fee changed; refresh');
   const address=mode==='courier'?await orderAccount(db,who,b.address_id,'courier'):null;
   const plus=who.membership_active===1,lines=[],seen=new Set();let merchandise=0;
   for(const x of b.items){
    const id=text(x.id,100),qty=integer(x.qty,1,20);if(seen.has(id))fail(400,'Duplicate item');seen.add(id);
    const p=await one(db,'SELECT * FROM atlas_now_products WHERE id=? AND published=1 AND '+validPhoto('atlas_now_products'),id);if(!p||!p.price_cop)fail(409,'Product unavailable');
    const unit=amount(p,plus);if(unit!==x.unit_cop)fail(409,'Price changed; refresh');
    const lots=await all(db,"SELECT id,on_hand-held AS free FROM atlas_now_lots WHERE product_id=? AND on_hand>held AND (expires_on IS NULL OR expires_on>date('now','-5 hours')) ORDER BY expires_on IS NULL,expires_on,received_at,id",id);
    let remaining=qty;const allocation=[];for(const l of lots){const n=Math.min(remaining,l.free);if(n){allocation.push({id:l.id,qty:n});remaining-=n}if(!remaining)break}
    if(remaining)fail(409,'Insufficient current inventory. Refresh and reduce quantity.');
    lines.push({p,qty,unit,allocation});merchandise+=qty*unit;
   }
   integer(merchandise,1,1000000000);if(lines.reduce((n,l)=>n+l.allocation.length,0)>70)fail(409,'Too many individual stock batches; reduce cart quantity or split the reservation');
   const id='NOW-'+uuid(),ts=now(),end=Date.now()+2*3600*1000;
   const stm=[db.prepare('INSERT INTO atlas_now_orders(id,customer_id,request_key,mode,delivery_snapshot,delivery_cop,merchandise_cop,total_cop,plus_test,pickup_code,pickup_note,created_at,expires_at,changed_at,changed_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,who.id,requestKey,mode,address,fee,merchandise,merchandise+fee,plus?1:0,code(),mode==='pickup'?c.pickup_note:'',ts,end,ts,'customer')];
   for(const l of lines){stm.push(db.prepare('INSERT INTO atlas_now_lines(order_id,product_id,name_en,name_es,pack,qty,unit_cop) VALUES(?,?,?,?,?,?,?)').bind(id,l.p.id,l.p.name_en,l.p.name_es,l.p.pack,l.qty,l.unit));for(const a of l.allocation)stm.push(db.prepare('INSERT INTO atlas_now_allocations(order_id,product_id,lot_id,qty) VALUES(?,?,?,?)').bind(id,l.p.id,a.id,a.qty))}
   stm.push(db.prepare("UPDATE atlas_now_orders SET state='held' WHERE id=?").bind(id));
   try{await guard(()=>db.batch(stm))}catch(e){const old=await one(db,'SELECT * FROM atlas_now_orders WHERE customer_id=? AND request_key=?',who.id,requestKey);if(old)return json(await safeOrder(db,old));throw e}
   return json(await safeOrder(db,await one(db,'SELECT * FROM atlas_now_orders WHERE id=?',id)),201)
  }
  if(key==='release'&&m==='POST'){const b=await body(req),id=text(b.id,80);const r=await run(db,"UPDATE atlas_now_orders SET state='released',changed_at=?,changed_by='customer',reason='Customer released reservation' WHERE id=? AND customer_id=? AND state='held'",now(),id,who.id);if(r.meta.changes!==1)fail(409,'Reservation is no longer open');return json({ok:true})}
  return null
 }
 await sweep(db);
 if(key==='dashboard'&&m==='GET'){
  const products=await all(db,aggregate+'GROUP BY p.id ORDER BY p.published DESC,(p.pack<>\'\') DESC,p.category,p.brand,p.name_en LIMIT 500');
  const orders=await all(db,"SELECT * FROM atlas_now_orders WHERE state<>'building' ORDER BY state='held' DESC,created_at DESC LIMIT 100");
  const candidates=await all(db,"SELECT * FROM atlas_now_barcode_candidates");
  return json({products,candidates,orders:await Promise.all(orders.map(r=>safeOrder(db,r,true))),config:await config(db),audit:await all(db,'SELECT entity_id,action,actor,at,note FROM atlas_now_audit ORDER BY id DESC LIMIT 50')})
 }
 if(key==='lots'&&m==='GET'){const id=text(new URL(req.url).searchParams.get('id'),100);return json(await all(db,'SELECT * FROM atlas_now_lots WHERE product_id=? ORDER BY received_at DESC LIMIT 200',id))}
 if(key==='product'&&m==='POST'){
  const b=await body(req,750000),id=b.id?text(b.id,100):'NP-'+uuid(),old=await one(db,'SELECT * FROM atlas_now_products WHERE id=?',id);
  if(!old&&b.id)fail(404,'Product not found');if(old&&old.updated_at!==b.version)fail(409,'Product changed; refresh');
  const brand=text(b.brand||'',100,false),en=text(b.name_en,150),es=text(b.name_es,150),pack=text(b.pack||'',100,false),bar=b.barcode?text(b.barcode,64).toUpperCase():null,cat=b.category;
  if(!categories.includes(cat)||bar&&!/^[A-Z0-9._-]+$/.test(bar))fail(400,'Invalid category or barcode/SKU');
  const cost=b.cost_cop==null?null:integer(b.cost_cop,0,100000000),price=b.price_cop==null?null:integer(b.price_cop,1,100000000),low=integer(b.low,0,100000),discount=integer(b.plus_percent||0,0,50),plan=integer(b.plan_qty??old?.plan_qty??0,0,100000);
  let photo=old?.photo||null,photoData=null;if(b.photo){photoData=decodePhoto(b.photo);if(b.photo_rights!==true)fail(400,'Confirm photo rights');photo=uuid()}
  if(old&&!photoData)await checkImageEdit(db,old,bar,brand,pack);
  const published=b.published===true?1:0;
  if(published&&old&&!photoData&&!await one(db,'SELECT id FROM atlas_now_products WHERE id=? AND '+validPhoto('atlas_now_products'),id))fail(400,'Sourced photo permission has expired; remove or replace it before publishing');
  if(published&&(!pack||cost===null||price===null||!photo||b.verified!==true))fail(400,'Confirm exact pack, landed cost, price, photo rights and goods eligibility before publishing');
  const ts=now()+'-'+uuid(),vals=[en,es,brand,cat,bar,pack,cost,price,discount,low,plan,photo,published,ts];
  const stm=[];if(photoData)stm.push(db.prepare('INSERT INTO atlas_now_photos(id,mime,bytes) VALUES(?,?,?)').bind(photo,photoData.mime,photoData.bytes));
  if(old)stm.push(db.prepare('UPDATE atlas_now_products SET name_en=?,name_es=?,brand=?,category=?,barcode=?,pack=?,cost_cop=?,price_cop=?,plus_percent=?,low=?,plan_qty=?,photo=?,published=?,updated_at=? WHERE id=? AND updated_at=?').bind(...vals,id,old.updated_at));
  else stm.push(db.prepare('INSERT INTO atlas_now_products(name_en,name_es,brand,category,barcode,pack,cost_cop,price_cop,plus_percent,low,plan_qty,photo,published,updated_at,id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(...vals,id));
  stm.push(db.prepare("INSERT INTO atlas_now_audit(entity_id,action,actor,at,note) SELECT id,'product_saved',?,?,? FROM atlas_now_products WHERE id=? AND updated_at=?").bind(actor.id,now(),published?'Published (visible only in stock)':'Draft / hidden',id,ts));
  const result=await guard(()=>db.batch(stm));if(result.at(-2).meta.changes!==1)fail(409,'Product changed; refresh');
  return json(await one(db,'SELECT * FROM atlas_now_products WHERE id=?',id),old?200:201)
 }
 if(key==='receive'&&m==='POST'){
  const b=await body(req),id=text(b.id,100),p=await one(db,'SELECT * FROM atlas_now_products WHERE id=?',id);if(!p||!p.pack||p.cost_cop==null)fail(400,'Save the exact product/pack and cost first');
  const qty=integer(b.qty,1,100000),cost=integer(b.cost_cop,0,100000000),batch=text(b.batch||'',80,false),bin=text(b.bin||'',80,false),ref=text(b.receipt_ref,100),exp=b.expires_on||null;
  if(exp&&(!validDate(exp)||exp<=today()))fail(400,'Expiry must be a future date');
  if(['water','pantry'].includes(p.category)&&!exp&&b.no_expiry!==true)fail(400,'Enter expiry date or explicitly confirm no expiry is printed');
  const existing=await one(db,'SELECT * FROM atlas_now_lots WHERE receipt_ref=?',ref);
  if(existing){if(existing.product_id===id&&existing.received_qty===qty&&existing.cost_cop===cost&&existing.batch===batch&&existing.bin===bin&&existing.expires_on===exp)return json(existing);fail(409,'Receipt reference already used')}
  const lot='NL-'+uuid();await guard(()=>run(db,'INSERT INTO atlas_now_lots(id,product_id,batch,bin,expires_on,cost_cop,received_qty,on_hand,received_at,received_by,receipt_ref) VALUES(?,?,?,?,?,?,?,?,?,?,?)',lot,id,batch,bin,exp,cost,qty,qty,now(),actor.id,ref));
  return json(await one(db,'SELECT * FROM atlas_now_lots WHERE id=?',lot),201)
 }
 if(key==='adjust'&&m==='POST'){
  const b=await body(req),lot=text(b.lot_id,80),qty=integer(b.qty,1,100000),reason=text(b.reason,240),id=text(b.request_key,64);
  const old=await one(db,'SELECT * FROM atlas_now_adjustments WHERE id=?',id);if(old){if(old.lot_id===lot&&old.qty===qty&&old.reason===reason)return json({ok:true});fail(409,'Adjustment reference changed')}
  await guard(()=>run(db,'INSERT INTO atlas_now_adjustments(id,lot_id,qty,reason,actor,at) VALUES(?,?,?,?,?,?)',id,lot,qty,reason,actor.id,now()));return json({ok:true});
 }
 if(key==='config'&&m==='POST'){
  const b=await body(req),note=text(b.pickup_note||'',500,false),fee=integer(b.delivery_cop,0,1000000);if(typeof b.delivery_enabled!=='boolean')fail(400,'Invalid delivery setting');
  if(actor.role!=='owner')fail(403,'Owner must configure local delivery pricing');
  await db.batch([db.prepare('UPDATE atlas_now_config SET delivery_enabled=?,delivery_cop=?,pickup_note=?,updated_at=? WHERE id=1').bind(b.delivery_enabled?1:0,fee,note,now()),db.prepare("INSERT INTO atlas_now_audit(entity_id,action,actor,at,note) VALUES('settings','config',?,?,'Local service settings updated')").bind(actor.id,now())]);return json(await config(db))
 }
 if(key==='order-action'&&m==='POST'){
  const b=await body(req),id=text(b.id,80),r=await one(db,'SELECT * FROM atlas_now_orders WHERE id=?',id);if(!r||r.state!=='held')fail(409,'Reservation no longer open');
  const state=b.action;if(!['fulfilled','released'].includes(state))fail(400,'Invalid action');
  const reason=text(b.reason,240);if(state==='fulfilled'&&(b.ack!==true||text(b.pickup_code,30).toUpperCase()!==r.pickup_code))fail(400,'Verify the customer handoff code and confirm Alpha handoff');
  const result=await guard(()=>run(db,'UPDATE atlas_now_orders SET state=?,changed_at=?,changed_by=?,reason=? WHERE id=? AND state=\'held\'',state,now(),actor.id,reason,id));if(result.meta.changes!==1)fail(409,'Reservation changed');
  return json(await safeOrder(db,await one(db,'SELECT * FROM atlas_now_orders WHERE id=?',id),true))
 }
 return null
}

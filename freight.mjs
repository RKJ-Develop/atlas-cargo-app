import {customerSession} from './accounts.mjs';
import {quoteSelect,withQuote,quoteMutation} from './freight-quote.mjs';
const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
const json=(o,status=200)=>Response.json(o,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const now=()=>new Date().toISOString(), today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const str=(v,n)=>{if(typeof v!=='string'||!v.trim()||v.length>n)fail(400,'Invalid text field');return v.trim()};
const num=(v,min,max)=>{if(!Number.isInteger(v)||v<min||v>max)fail(400,'Invalid capacity or dimension');return v};
const id=(v,p)=>{if(typeof v!=='string'||!new RegExp('^'+p+'-[a-f0-9-]{36}$').test(v))fail(400,'Invalid reference');return v};
const date=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)fail(400,'Invalid date');return v};
const one=(db,q,...args)=>db.prepare(q).bind(...args).first();
const all=async(db,q,...args)=>(await db.prepare(q).bind(...args).all()).results;
const run=(db,q,...args)=>db.prepare(q).bind(...args).run();
async function memberNo(db,cid){await run(db,"INSERT OR IGNORE INTO atlas_container_members(customer_id,member_no) VALUES(?,'AM-'||upper(hex(randomblob(8))))",cid);const r=await one(db,'SELECT member_no FROM atlas_container_members WHERE customer_id=?',cid);if(!r)fail(503,'Member number unavailable');return r.member_no}
async function shipment(db,sid){const s=await one(db,'SELECT * FROM atlas_container_shipments WHERE id=?',id(sid,'CS'));if(!s)fail(404,'Shipment not found');return s}
const bookingsOpen=s=>s.status==='open'&&s.departure>today();
function cleanShipment(s){return {id:s.id,label:s.label,origin:s.origin,destination:s.destination,departure:s.departure,eta:s.eta,container_type:s.container_type,rows:s.rows,cols:s.cols,length_cm:s.length_cm,width_cm:s.width_cm,height_cm:s.height_cm,payload_kg:s.payload_kg,status:s.status,bookings_open:bookingsOpen(s),quote_actions_open:['open','closed'].includes(s.status)&&s.departure>today(),booking_reason:bookingsOpen(s)?null:s.status==='open'?'departure_passed':s.status}}
function selectedCells(s,input,max=24){if(!Array.isArray(input)||input.length<1||input.length>max||input.some(x=>!Number.isInteger(x)||x<0||x>=s.rows*s.cols)||new Set(input).size!==input.length)fail(400,'Choose 1 to 24 valid spaces');return [...input].sort((a,b)=>a-b)}
function bookingData(s,b){const cells=selectedCells(s,b.cells),rs=cells.map(x=>Math.floor(x/s.cols)),cs=cells.map(x=>x%s.cols),h=Math.max(...rs)-Math.min(...rs)+1,w=Math.max(...cs)-Math.min(...cs)+1;if(h*w!==cells.length)fail(400,'Choose one connected rectangular space');const l=num(b.length_cm,1,1500),width=num(b.width_cm,1,1500),height=num(b.height_cm,1,s.height_cm),kg=num(b.weight_kg,1,s.payload_kg),cl=s.length_cm*h/s.rows,cw=s.width_cm*w/s.cols;
 if(!((l<=cl&&width<=cw)||(width<=cl&&l<=cw)))fail(409,'Cargo exceeds selected floor space; choose a larger rectangle');
 return {cells,description:str(b.description,500),length:l,width,height,kg}}
const errors={cargo_manifest_incomplete:"Every confirmed booking needs all registered cargo loaded, within the declared weight and with no exceptions.",cargo_already_received:"Cargo has already been received; resolve it in Warehouse before releasing this reservation.",quote_invalid_schedule:'Quote or payment is outside the permitted sailing dates',quote_invalid_transition:'Quote or payment status changed; refresh',quote_expired:'The quote has expired; ask Atlas for a new quote',quote_immutable:'Quote pricing and terms cannot be changed; issue a new revision',quote_payment_required:'An accepted quote and verified simulated payment are required',booking_closed:'Booking is closed or departure date passed',invalid_cells:'Invalid spaces',existing_booking:'One active reservation per shipment. Release it before selecting again.',space_unavailable:'One or more spaces are no longer available. Refresh the map.',weight_unavailable:'Declared weight exceeds remaining payload; contact Atlas.',invalid_transition:'Invalid shipment or booking state change',invalid_schedule:'Set a future departure and at least one bookable space',pending_bookings:'Review or release every pending booking before departure',active_bookings:'Release all active bookings before canceling the shipment'};
async function guarded(fn){try{return await fn()}catch(e){for(const [key,message] of Object.entries(errors))if(String(e.message).includes(key))fail(409,message);if(String(e.message).includes('UNIQUE constraint failed'))fail(409,'A reservation already exists or changed. Refresh.');throw e}}
async function listShipments(db,who,admin=false){let rows=admin?await all(db,'SELECT * FROM atlas_container_shipments ORDER BY created_at DESC LIMIT 100'):await all(db,`SELECT s.* FROM atlas_container_shipments s WHERE s.status='open' OR EXISTS(SELECT 1 FROM atlas_container_bookings b WHERE b.shipment_id=s.id AND b.customer_id=?) ORDER BY CASE s.status WHEN 'open' THEN 0 ELSE 1 END,s.departure LIMIT 100`,who.id);return rows.map(cleanShipment)}
async function mapData(db,s,who,admin=false,actor=null){
 // Never include another user's account ID, permanent member number, email,
 // booking reference or cargo details in a customer response.
 const slots=await all(db,`SELECT sl.cell,sl.zone,sl.booking_id,b.customer_id,b.status,m.member_no
 FROM atlas_container_slots sl LEFT JOIN atlas_container_bookings b ON sl.booking_id=b.id LEFT JOIN atlas_container_members m ON m.customer_id=b.customer_id WHERE sl.shipment_id=? ORDER BY sl.cell`,s.id);
 const weights=await one(db,"SELECT COALESCE(sum(weight_kg),0) AS kg FROM atlas_container_bookings WHERE shipment_id=? AND status IN ('pending','confirmed')",s.id);
 const result={shipment:cleanShipment(s),remaining_kg:Math.max(0,s.payload_kg-weights.kg),slots:slots.map(x=>({cell:x.cell,zone:x.zone,state:x.booking_id?(admin?'taken':x.customer_id===who.id?'mine':'taken'):x.zone==='blocked'?'blocked':x.zone==='plus'&&!admin&&!who.membership_active?'priority':'available',...(admin&&x.booking_id?{member_no:x.member_no,booking_id:x.booking_id,booking_status:x.status}:{})}))};
 if(admin){result.bookings=await all(db,`SELECT b.id,b.cells,b.description,b.length_cm,b.width_cm,b.height_cm,b.weight_kg,b.status,b.created_at,b.updated_at,b.cell_count,c.email,c.membership_active,m.member_no,${quoteSelect('b')} FROM atlas_container_bookings b JOIN atlas_customers c ON c.id=b.customer_id JOIN atlas_container_members m ON m.customer_id=b.customer_id WHERE b.shipment_id=? ORDER BY CASE WHEN b.status IN ('pending','confirmed') THEN 0 ELSE 1 END,b.created_at DESC LIMIT 500`,s.id);result.bookings=result.bookings.map(r=>{const {email,...rest}=withQuote(r);return actor?.role==='owner'?{...rest,email}:rest});return result}
 result.member_no=await memberNo(db,who.id);result.plus=who.membership_active===1;
 result.my_booking=withQuote(await one(db,`SELECT b.id,b.cells,b.description,b.length_cm,b.width_cm,b.height_cm,b.weight_kg,b.status,b.created_at,b.updated_at,${quoteSelect('b')} FROM atlas_container_bookings b WHERE b.shipment_id=? AND b.customer_id=? ORDER BY CASE WHEN b.status IN ('pending','confirmed') THEN 0 ELSE 1 END,b.created_at DESC LIMIT 1`,s.id,who.id));
 return result
}
async function claim(db,s,who,b){
 if(!bookingsOpen(s))fail(409,'Booking is closed');
 await memberNo(db,who.id);
 const d=bookingData(s,b),bid='CB-'+crypto.randomUUID(),ts=now();
 await guarded(()=>run(db,'INSERT INTO atlas_container_bookings(id,shipment_id,customer_id,cells,cell_count,description,length_cm,width_cm,height_cm,weight_kg,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',bid,s.id,who.id,JSON.stringify(d.cells),d.cells.length,d.description,d.length,d.width,d.height,d.kg,ts,ts));
 return bid
}
export async function freightRoute(p,m,req,env,body,admin=false,actor=null){
 const prefix=admin?'/api/admin/container':'/api/customer/container';
 if(!p.startsWith(prefix+'/'))return null;
 const db=env.MARKET_DB;if(m!=='GET'&&req.headers.get('origin')!==new URL(req.url).origin)fail(403,'Invalid origin');
 const who=admin?null:await customerSession(req,db);if(!admin&&!who)fail(401,'Sign in required');
 const route=p.slice(prefix.length+1),u=new URL(req.url);
 if(route==='shipments'&&m==='GET')return json({shipments:await listShipments(db,who,admin),...(!admin?{member_no:await memberNo(db,who.id),plus:who.membership_active===1}:{})});
 if(!admin&&route==='booking'&&m==='GET'){
  const ref=id(u.searchParams.get('ref'),'CB');
  const r=withQuote(await one(db,`SELECT b.id,b.shipment_id,b.cells,b.description,b.length_cm,b.width_cm,b.height_cm,b.weight_kg,b.status,b.created_at,b.updated_at,${quoteSelect('b')} FROM atlas_container_bookings b WHERE b.id=? AND b.customer_id=?`,ref,who.id));
  if(!r)fail(404,'Reservation not found');
  const s=await shipment(db,r.shipment_id);
  return json({booking:r,shipment:cleanShipment(s)})
 }
 if(route==='map'&&m==='GET'){const s=await shipment(db,u.searchParams.get('id'));if(!admin&&s.status!=='open'&&!await one(db,'SELECT id FROM atlas_container_bookings WHERE shipment_id=? AND customer_id=? LIMIT 1',s.id,who.id))fail(404,'Shipment not found');return json(await mapData(db,s,who,admin,actor))}
 if(m!=='POST')fail(405,'Method not allowed');
 const b=await body(req);
 if(admin&&route==='create'){
  if(b.measure_ack!==true)fail(400,'Confirm actual usable measurements and payload');
  const rows=num(b.rows,1,24),cols=num(b.cols,1,6),departure=date(b.departure),eta=date(b.eta);
  if(departure<=today()||eta<departure)fail(400,'Departure must be in the future and ETA on or after it');
  if(!['20ft','40ft','custom'].includes(b.container_type))fail(400,'Invalid container type');
  const sid='CS-'+crypto.randomUUID(),ts=now();
  await db.batch([db.prepare('INSERT INTO atlas_container_shipments(id,label,origin,destination,departure,eta,container_type,rows,cols,length_cm,width_cm,height_cm,payload_kg,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(sid,str(b.label,80),str(b.origin,80),str(b.destination,80),departure,eta,b.container_type,rows,cols,num(b.length_cm,100,1500),num(b.width_cm,100,300),num(b.height_cm,100,320),num(b.payload_kg,1,40000),ts,ts),db.prepare("WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i+1<?) INSERT INTO atlas_container_slots(shipment_id,cell) SELECT ?,i FROM n").bind(rows*cols,sid),...(b.publish===true?[db.prepare("UPDATE atlas_container_shipments SET status='open',updated_at=? WHERE id=? AND status='draft'").bind(ts,sid)]:[])]);
  return json({id:sid,status:b.publish===true?'open':'draft'},201)
 }
 const s=await shipment(db,b.shipment_id);
 if(await guarded(()=>quoteMutation(db,s,who,b,route,admin)))return json(await mapData(db,await shipment(db,s.id),who,admin,actor));
 if(admin&&route==='zone'){
  if(!['standard','plus','blocked'].includes(b.zone))fail(400,'Invalid zone');
  const cells=selectedCells(s,b.cells,s.rows*s.cols);
  if(!['draft','open','closed'].includes(s.status))fail(409,'Layout is locked');
  // The trigger aborts all changes if even one selected slot was booked meanwhile.
  await guarded(()=>run(db,'UPDATE atlas_container_slots SET zone=? WHERE shipment_id=? AND cell IN (SELECT value FROM json_each(?))',b.zone,s.id,JSON.stringify(cells)));return json(await mapData(db,s,null,true,actor))
 }
 if(admin&&route==='status'){
  if(!['open','closed','departed','arrived','canceled'].includes(b.status))fail(400,'Invalid status');
  const r=await guarded(()=>run(db,'UPDATE atlas_container_shipments SET status=?,updated_at=? WHERE id=? AND status=?',b.status,now(),s.id,s.status));if(!r.meta.changes)fail(409,'Shipment changed; refresh');return json(await mapData(db,await shipment(db,s.id),null,true,actor))
 }
 if(route==='claim'){
  let target=who;if(admin){if(typeof b.member_no!=='string'||!/^AM-[A-F0-9]{16}$/.test(b.member_no.toUpperCase()))fail(400,'Enter a valid member number');target=await one(db,'SELECT c.* FROM atlas_customers c JOIN atlas_container_members m ON m.customer_id=c.id WHERE m.member_no=?',b.member_no.toUpperCase());if(!target)fail(404,'Member not found')}
  await claim(db,s,target,b);return json(await mapData(db,s,who,admin,actor),201)
 }
 if(route==='release'||(admin&&route==='confirm')){
  const bid=id(b.booking_id,'CB'),bk=await one(db,'SELECT * FROM atlas_container_bookings WHERE id=? AND shipment_id=?',bid,s.id);
  if(!bk||(!admin&&bk.customer_id!==who.id))fail(404,'Reservation not found');
  if(!admin&&bk.status!=='pending')fail(409,'Contact Atlas to release a confirmed reservation');
  if(route==='confirm'&&bk.status!=='confirmed')fail(409,'Issue a quote, obtain customer acceptance, and verify simulated payment before confirmation');
  const next=route==='confirm'?'confirmed':'released';
  if(bk.status===next)return json(await mapData(db,s,who,admin,actor));
  const r=await guarded(()=>run(db,'UPDATE atlas_container_bookings SET status=?,updated_at=? WHERE id=? AND status=?',next,now(),bid,bk.status));if(!r.meta.changes)fail(409,'Reservation changed; refresh');
  return json(await mapData(db,s,who,admin,actor))
 }
 fail(404,'Not found')
}
export async function containerNoticeFeed(db,who){
 const rows=await all(db,'SELECT event_id,shipment_id AS entity_id,state,occurred_at,read_at FROM atlas_container_notices WHERE customer_id=? ORDER BY occurred_at DESC LIMIT 60',who.id);return rows.map(r=>({...r,kind:'freight',is_current:true}))
}
export function containerReadStatements(db,who,ids,ts){
 return ids.filter(x=>x.startsWith('container:')).map(x=>db.prepare('UPDATE atlas_container_notices SET read_at=COALESCE(read_at,?) WHERE customer_id=? AND event_id=?').bind(ts,who.id,x))
}

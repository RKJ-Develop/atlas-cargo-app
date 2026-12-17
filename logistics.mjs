import {customerSession} from './accounts.mjs';
const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
const json=(o,status=200)=>Response.json(o,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const now=()=>new Date().toISOString();
const one=(db,q,...a)=>db.prepare(q).bind(...a).first();
const all=async(db,q,...a)=>(await db.prepare(q).bind(...a).all()).results;
const run=(db,q,...a)=>db.prepare(q).bind(...a).run();
const txt=(v,n,min=1)=>{if(typeof v!=='string'||v.trim().length<min||v.length>n)fail(400,'Enter the required information');return v.trim()};
const integer=(v,min,max)=>{if(!Number.isSafeInteger(v)||v<min||v>max)fail(400,'Invalid quantity or weight');return v};
const code=v=>{if(typeof v!=='string'||!/^AC-[A-F0-9]{16}$/.test(v.toUpperCase()))fail(400,'Enter or scan a valid AC cargo code');return v.toUpperCase()};
const newCode=()=> 'AC-'+Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
const errors={cargo_manifest_incomplete:'Every confirmed booking must have registered pieces, loaded and within declared weight, with no open exceptions before departure.',cargo_already_received:'Cargo has been physically received. Resolve it in Warehouse before releasing the reservation.',cargo_source_unavailable:'Source booking/order is not eligible for this operation.',cargo_invalid_transition:'That cargo stage cannot be skipped. Refresh the record.',cargo_on_hold:'Resolve the exception before moving the cargo.',cargo_receipt_required:'Record actual weight and condition before receipt.',cargo_overweight:'Actual registered weight exceeds this freight reservation. Do not load; review the booking with Atlas.',cargo_ship_not_departed:'Record container departure before transit.',cargo_ship_not_arrived:'Record container arrival before scanning individual freight at the hub.',cargo_dispatch_required:'Enter courier reference and private dispatch instructions.',cargo_proof_required:'Enter a proof-of-handoff reference.',cargo_identity_locked:'Cargo identity is locked.'};
export async function logisticsGuard(fn){try{return await fn()}catch(e){for(const [k,v] of Object.entries(errors))if(String(e.message).includes(k))fail(409,v);if(String(e.message).includes('UNIQUE constraint failed'))fail(409,'Cargo registration already changed. Refresh and retry.');throw e}}
const sourceBase=`SELECT u.*,c.email,b.weight_kg AS booked_kg,b.cells,s.label AS shipment_label,s.status AS shipment_status,s.cols AS shipment_cols,s.origin,s.destination,s.departure,s.eta,o.status AS market_status,ao.delivery_snapshot
 FROM atlas_cargo_units u JOIN atlas_customers c ON c.id=u.customer_id
 LEFT JOIN atlas_container_bookings b ON u.source_kind='freight' AND b.id=u.source_id
 LEFT JOIN atlas_container_shipments s ON s.id=u.shipment_id
 LEFT JOIN market_orders o ON u.source_kind='market' AND o.id=u.source_id
 LEFT JOIN atlas_account_orders ao ON ao.order_id=o.id AND ao.customer_id=u.customer_id`;
const marketEligible="'purchased','shipped_direct','in_transit','hub_received','inspected'";
async function sources(db){
 const freight=await all(db,`SELECT b.id AS source_id,'freight' AS source_kind,b.description,b.weight_kg,s.id AS shipment_id,s.label AS shipment_label,s.origin,s.destination,s.departure,m.member_no,c.email,(SELECT count(*) FROM atlas_cargo_units u WHERE u.source_kind='freight' AND u.source_id=b.id AND u.state<>'void') AS registered FROM atlas_container_bookings b JOIN atlas_container_shipments s ON s.id=b.shipment_id JOIN atlas_customers c ON c.id=b.customer_id LEFT JOIN atlas_container_members m ON m.customer_id=b.customer_id WHERE b.status='confirmed' AND s.status IN ('open','closed') ORDER BY s.departure,b.created_at LIMIT 300`);
 const market=await all(db,`SELECT o.id AS source_id,'market' AS source_kind,o.description,o.status,o.delivery_mode,c.email,(SELECT count(*) FROM atlas_cargo_units u WHERE u.source_kind='market' AND u.source_id=o.id AND u.state<>'void') AS registered FROM market_orders o JOIN atlas_account_orders a ON a.order_id=o.id JOIN atlas_customers c ON c.id=a.customer_id WHERE o.fulfillment='san_andres_hub' AND o.status IN (${marketEligible}) ORDER BY o.created_at DESC LIMIT 300`);
 return [...freight,...market]
}
async function detail(db,c){const u=await one(db,sourceBase+' WHERE u.code=?',code(c));if(!u)fail(404,'Cargo code not found');return {...u,events:await all(db,'SELECT state,hold,occurred_at,note,weight_g,condition FROM atlas_cargo_events WHERE unit_id=? ORDER BY rowid DESC LIMIT 100',u.id)}}
async function ownUnits(db,who){
 const units=await all(db,`SELECT u.id,u.code,u.source_kind,u.source_id,u.shipment_id,u.piece_no,u.description,u.delivery_mode,u.state,u.hold,u.weight_g,u.created_at,u.updated_at,s.label AS shipment_label,s.eta,s.status AS shipment_status FROM atlas_cargo_units u LEFT JOIN atlas_container_shipments s ON s.id=u.shipment_id WHERE u.customer_id=? ORDER BY u.updated_at DESC,u.id LIMIT 200`,who.id);
 const events=await all(db,`SELECT e.unit_id,e.state,e.hold,e.occurred_at FROM atlas_cargo_events e WHERE e.customer_id=? ORDER BY e.rowid DESC LIMIT 2000`,who.id);
 const byUnit=new Map();for(const e of events){if(!byUnit.has(e.unit_id))byUnit.set(e.unit_id,[]);if(byUnit.get(e.unit_id).length<50)byUnit.get(e.unit_id).push({state:e.state,hold:e.hold,occurred_at:e.occurred_at})}
 return {units:units.map(u=>({...u,events:byUnit.get(u.id)||[]})),limit:200}
}
// Staff workspaces cannot use administrative reads or cross-station cargo actions.
const isWorker=a=>a&&['warehouse_origin','warehouse_hub','courier'].includes(a.role);
function workScope(a){
 if(a.role==='warehouse_origin')return {where:"u.source_kind='freight' AND u.state IN ('expected','origin_received','loaded')",args:[]};
 if(a.role==='warehouse_hub')return {where:"(u.source_kind='market' OR (u.source_kind='freight' AND s.status='arrived')) AND u.state IN ('expected','in_transit','hub_received','inspected','ready_pickup','courier_assigned','out_for_delivery','delivered')",args:[]};
 return {where:"u.courier_ref=? AND u.state IN ('courier_assigned','out_for_delivery','delivered')",args:[a.id]}
}
function workVisible(u,a){
 if(a.role==='warehouse_origin')return u.source_kind==='freight'&&['expected','origin_received','loaded'].includes(u.state);
 if(a.role==='warehouse_hub')return (u.source_kind==='market'||u.source_kind==='freight'&&u.shipment_status==='arrived')&&['expected','in_transit','hub_received','inspected','ready_pickup','courier_assigned','out_for_delivery','delivered'].includes(u.state);
 return u.courier_ref===a.id&&['courier_assigned','out_for_delivery','delivered'].includes(u.state)
}
function workerUnit(u,a){
 const {id,code,source_kind,source_id,piece_no,description,state,hold,hold_reason,weight_g,condition,delivery_mode,shipment_label,shipment_status,version,updated_at}=u;
 // Couriers get only their active delivery instructions; warehouse workers don't
 // get customer addresses, email, unrelated order records, or other staff notes.
 return {id,code,source_kind,source_id,piece_no,description,state,hold,hold_reason,weight_g,condition,delivery_mode,shipment_label,shipment_status,version,updated_at,...(a.role==='courier'&&state!=='delivered'?{dispatch_note:u.dispatch_note}:{}),...(u.events?{events:u.events.map(e=>({state:e.state,hold:e.hold,occurred_at:e.occurred_at,weight_g:e.weight_g,condition:e.condition}))}:{})}
}
function workerAction(u,a,action){
 if(!workVisible(u,a))fail(404,'Cargo is not assigned to your workspace');
 const allowed=a.role==='courier'?['hold','deliver']:a.role==='warehouse_origin'?['receive','reweigh','load','hold']:['receive','reweigh','inspect','pickup','dispatch','deliver','hold'];
 if(!allowed.includes(action))fail(403,'This action requires a manager');
 if(a.role==='courier'&&action==='deliver'&&u.state!=='out_for_delivery')fail(409,'Warehouse must record courier handoff first');
 if(a.role==='warehouse_hub'&&action==='deliver'&&u.state!=='ready_pickup')fail(403,'Courier deliveries are verified by the assigned courier or manager');
}
const audit=(db,a,id,ver,action,ts,conditional=false)=>db.prepare('INSERT INTO atlas_staff_cargo_audit(id,unit_id,unit_version,actor_id,actor_name,actor_role,action,occurred_at) '+(conditional?'SELECT ?,?,?,?,?,?,?,? FROM atlas_cargo_units WHERE id=? AND version=?':'VALUES(?,?,?,?,?,?,?,?)')).bind(...['AU-'+crypto.randomUUID(),id,ver,a.id,a.name,a.role,action,ts],...(conditional?[id,ver-1]:[]));
export async function logisticsRoute(p,m,req,env,body,admin=false,actor=null){
 const prefix=admin?'/api/admin/logistics':'/api/customer/logistics';if(!p.startsWith(prefix+'/'))return null;
 const db=env.MARKET_DB,route=p.slice(prefix.length+1),url=new URL(req.url);
 if(m!=='GET'&&req.headers.get('origin')!==url.origin)fail(403,'Invalid origin');
 const who=admin?null:await customerSession(req,db);if(!admin&&!who)fail(401,'Sign in required');
 if(!admin){if(route==='list'&&m==='GET')return json(await ownUnits(db,who));fail(404,'Not found')}
 const worker=isWorker(actor);
 if(worker&&route==='manifest')fail(403,'Manifest is manager-only');
 if(m==='GET'){
  if(route==='dashboard'&&worker){
   const scope=workScope(actor),units=await all(db,sourceBase+' WHERE '+scope.where+" ORDER BY CASE WHEN u.state='delivered' THEN 1 ELSE 0 END,u.updated_at DESC LIMIT 500",...scope.args);
   const available=actor.role==='courier'?[]:(await sources(db)).filter(x=>x.source_kind===(actor.role==='warehouse_origin'?'freight':'market')).map(({email,...x})=>x);
   return json({units:units.map(u=>workerUnit(u,actor)),sources:available,limit:500})
  }
  if(route==='dashboard'){
   const [units,available,shipments,counts]=await Promise.all([all(db,sourceBase+" ORDER BY CASE u.state WHEN 'delivered' THEN 1 WHEN 'void' THEN 2 ELSE 0 END,u.updated_at DESC LIMIT 500"),sources(db),all(db,'SELECT id,label,status,origin,destination,departure,eta FROM atlas_container_shipments ORDER BY departure DESC LIMIT 100'),all(db,'SELECT state,hold,count(*) AS n FROM atlas_cargo_units GROUP BY state,hold')]);
   const couriers=actor?await all(db,"SELECT id,name FROM atlas_staff WHERE role='courier' AND active=1 ORDER BY name"):[];return json({units,sources:available,shipments,counts,couriers,limit:500})
  }
  if(route==='lookup'){const u=await detail(db,url.searchParams.get('code'));if(worker){if(!workVisible(u,actor))fail(404,'Cargo is not assigned to your workspace');return json(workerUnit(u,actor))}return json({...u,...(actor?{staff_audit:await all(db,'SELECT actor_name,actor_role,action,occurred_at,unit_version FROM atlas_staff_cargo_audit WHERE unit_id=? ORDER BY unit_version DESC LIMIT 100',u.id)}:{})})}
  if(route==='manifest'){const sid=txt(url.searchParams.get('shipment_id'),80),s=await one(db,'SELECT id,label,status,origin,destination,departure,eta,payload_kg,cols FROM atlas_container_shipments WHERE id=?',sid);if(!s)fail(404,'Container not found');const units=await all(db,`SELECT u.code,u.piece_no,u.source_id,u.description,u.state,u.hold,u.weight_g,u.condition,u.delivery_mode,b.cells,b.weight_kg,m.member_no FROM atlas_cargo_units u JOIN atlas_container_bookings b ON b.id=u.source_id LEFT JOIN atlas_container_members m ON m.customer_id=u.customer_id WHERE u.shipment_id=? AND u.state<>'void' ORDER BY b.id,u.piece_no`,sid);const bookings=await all(db,"SELECT b.id,b.cells,b.weight_kg,m.member_no,(SELECT count(*) FROM atlas_cargo_units u WHERE u.source_kind='freight' AND u.source_id=b.id AND u.state<>'void') AS pieces FROM atlas_container_bookings b LEFT JOIN atlas_container_members m ON m.customer_id=b.customer_id WHERE b.shipment_id=? AND b.status='confirmed' ORDER BY b.created_at",sid);return json({shipment:s,units,bookings})}
  fail(404,'Not found')
 }
 if(m!=='POST')fail(405,'Method not allowed');
 const b=await body(req);
 if(route==='register'){
  if(worker&&(actor.role==='courier'||b.source_kind!==(actor.role==='warehouse_origin'?'freight':'market')))fail(403,'Registration is not permitted in your workspace');
  if(!['freight','market'].includes(b.source_kind))fail(400,'Choose a cargo source');
  const sid=txt(b.source_id,80),count=integer(b.count,1,30),description=txt(b.description,120),kind=b.source_kind;
  const src=kind==='freight'?await one(db,`SELECT b.customer_id,b.shipment_id FROM atlas_container_bookings b JOIN atlas_container_shipments s ON s.id=b.shipment_id WHERE b.id=? AND b.status='confirmed' AND s.status IN ('open','closed')`,sid):await one(db,`SELECT a.customer_id,o.delivery_mode,NULL AS shipment_id FROM market_orders o JOIN atlas_account_orders a ON a.order_id=o.id WHERE o.id=? AND o.fulfillment='san_andres_hub' AND o.status IN (${marketEligible})`,sid);
  if(!src)fail(409,'Choose a confirmed freight reservation or eligible purchased direct-to-hub Market order');
  const mode=kind==='market'?src.delivery_mode:b.delivery_mode;if(!['pickup','courier'].includes(mode))fail(400,'Choose pickup or courier');
  const last=await one(db,'SELECT COALESCE(max(piece_no),0) AS n FROM atlas_cargo_units WHERE source_kind=? AND source_id=?',kind,sid);
  if(last.n+count>100)fail(400,'Maximum 100 registered pieces per source, including void labels');
  const ts=now(),created=Array.from({length:count},(_,i)=>({id:'CU-'+crypto.randomUUID(),code:newCode(),piece:last.n+i+1}));
  await logisticsGuard(()=>db.batch(created.map(u=>db.prepare('INSERT INTO atlas_cargo_units(id,code,source_kind,source_id,shipment_id,customer_id,piece_no,description,delivery_mode,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(u.id,u.code,kind,sid,src.shipment_id,src.customer_id,u.piece,description,mode,ts,ts)).concat(actor?created.map(u=>audit(db,actor,u.id,1,'register',ts)):[])));
  return json({created},201)
 }
 if(route==='move'){
  const u=await detail(db,b.code);if(worker)workerAction(u,actor,b.action);if(b.version!==u.version)fail(409,'Cargo changed. Scan again before submitting.');
  if(['delivered','void'].includes(u.state))fail(409,'Cargo is complete or void');
  const action=b.action,ts=now(),fields={updated_at:ts,version:u.version+1},state=u.state;
  let next;
  if(action==='hold'){if(u.hold)fail(409,'An exception is already open');fields.hold=1;fields.hold_reason=txt(b.note,300);fields.last_note=fields.hold_reason}
  else if(action==='resolve'){if(!u.hold||b.ack!==true)fail(400,'Confirm exception resolution');fields.hold=0;fields.hold_reason=null;fields.last_note=txt(b.note,300)}
  else if(action==='reweigh'){if(!['origin_received','hub_received'].includes(state)||b.ack!==true)fail(400,'Confirm actual reweigh at the warehouse');fields.weight_g=integer(b.weight_g,1,40000000);if(fields.weight_g===u.weight_g)fail(400,'The recorded weight is unchanged');fields.last_note=txt(b.note,300)}
  else if(action==='receive'){if(b.ack!==true)fail(400,'Confirm physical receipt');
   next=state==='expected'&&u.source_kind==='freight'?'origin_received':state==='expected'&&u.source_kind==='market'||state==='in_transit'&&u.source_kind==='freight'?'hub_received':null;
   if(!next)fail(409,'This piece is not awaiting receipt');
   fields.weight_g=integer(b.weight_g,1,40000000);if(!['good','damaged','unknown'].includes(b.condition))fail(400,'Choose package condition');fields.condition=b.condition;
   if(b.condition!=='good'){fields.hold=1;fields.hold_reason=txt(b.note,300);fields.last_note=fields.hold_reason}else fields.last_note=txt(b.note||'',300,0);
  }else if(action==='load'){if(state!=='origin_received'||b.ack!==true)fail(400,'Confirm physical fit, securing and loading first');next='loaded';fields.last_note='Physical loading confirmed'}
  else if(action==='inspect'){if(state!=='hub_received'||b.ack!==true)fail(400,'Confirm hub inspection');next='inspected';fields.last_note='Hub inspection completed'}
  else if(action==='pickup'){if(state!=='inspected'||u.delivery_mode!=='pickup'||b.ack!==true)fail(409,'Not ready for pickup');next='ready_pickup';fields.last_note='Pickup ready'}
  else if(action==='assign'||action==='reassign'){
   if((action==='assign'?state!=='inspected':!['courier_assigned','out_for_delivery'].includes(state)||b.ack!==true)||u.delivery_mode!=='courier')fail(409,'Not ready for courier assignment');
   fields.courier_ref=txt(b.courier_ref,100);if(actor&&!await one(db,"SELECT id FROM atlas_staff WHERE id=? AND role='courier' AND active=1",fields.courier_ref))fail(400,'Select an active courier account');
   fields.dispatch_note=txt(b.dispatch_note,500);fields.last_note=action==='assign'?'Courier assigned':txt(b.note,300);if(action==='assign')next='courier_assigned';
  }
  else if(action==='dispatch'){if(actor&&!await one(db,"SELECT id FROM atlas_staff WHERE id=? AND role='courier' AND active=1",u.courier_ref))fail(409,'Manager must assign an active courier account first');if(state!=='courier_assigned'||b.ack!==true)fail(400,'Confirm handoff to courier');next='out_for_delivery';fields.last_note='Courier handoff confirmed'}
  else if(action==='deliver'){if(!['ready_pickup','out_for_delivery'].includes(state)||b.ack!==true)fail(400,'Confirm actual handoff');next='delivered';fields.proof_ref=txt(b.proof_ref,120);fields.last_note='Delivery or pickup handoff confirmed'}
  else if(action==='void'){if(state!=='expected'||b.ack!==true)fail(400,'Only unused labels may be voided');next='void';fields.hold=0;fields.hold_reason=null;fields.last_note=txt(b.note,300)}
  else fail(400,'Unknown warehouse action');
  if(next){if(u.hold&&next!=='void')fail(409,'Resolve the open exception first');fields.state=next}
  const keys=Object.keys(fields),stmt=db.prepare('UPDATE atlas_cargo_units SET '+keys.map(k=>k+'=?').join(',')+' WHERE id=? AND version=?').bind(...keys.map(k=>fields[k]),u.id,u.version);
  const r=await logisticsGuard(async()=>actor?(await db.batch([audit(db,actor,u.id,u.version+1,action,ts,true),stmt]))[1]:stmt.run());if(!r.meta.changes)fail(409,'Cargo changed; scan again');
  const updated=await detail(db,u.code);return json(worker?workerUnit(updated,actor):{...updated,...(actor?{staff_audit:await all(db,'SELECT actor_name,actor_role,action,occurred_at,unit_version FROM atlas_staff_cargo_audit WHERE unit_id=? ORDER BY unit_version DESC LIMIT 100',u.id)}:{})})
 }
 fail(404,'Not found')
}
export async function cargoNoticeFeed(db,who){return all(db,`SELECT e.id AS event_id,'cargo' AS kind,u.code AS entity_id,CASE WHEN e.hold=1 THEN 'hold' ELSE e.state END AS state,e.occurred_at,e.read_at,CASE WHEN u.state=e.state AND u.hold=e.hold THEN 1 ELSE 0 END AS is_current FROM atlas_cargo_events e JOIN atlas_cargo_units u ON u.id=e.unit_id WHERE e.customer_id=? AND u.customer_id=? ORDER BY e.rowid DESC LIMIT 60`,who.id,who.id)}
export function cargoReadStatements(db,who,ids,ts){return ids.filter(x=>x.startsWith('cargo:')).map(x=>db.prepare('UPDATE atlas_cargo_events SET read_at=COALESCE(read_at,?) WHERE customer_id=? AND id=?').bind(ts,who.id,x))}

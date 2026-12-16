// Assisted procurement is a test-only order handoff. No Amazon or payment API is called.
const now=()=>new Date().toISOString();
const problem=(status,message)=>{throw Object.assign(Error(message),{status})};
const json=x=>Response.json(x,{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const validAsin=x=>typeof x==='string'&&/^[A-Z0-9]{10}$/.test(x);
const amount=x=>Number.isSafeInteger(x)&&x>=0;
const qty=x=>Number.isSafeInteger(x)&&x>=1&&x<=20;
const validId=x=>typeof x==='string'&&/^AT-[a-f0-9-]{36}$/.test(x);
const shaVersion=x=>Number.isSafeInteger(x)&&x>=0;
export function approvedSupplier(r){
 let lines;try{lines=JSON.parse(r.items)}catch{problem(409,'Invalid approved items')}
 if(!Array.isArray(lines)||!lines.length||lines.length>30||lines.some(x=>!validAsin(x.asin)||!qty(x.qty)||!amount(x.cost_cents)||!x.cost_cents||Math.floor((x.cost_cents*130+50)/100)>=20000)||new Set(lines.map(x=>x.asin)).size!==lines.length)problem(409,'Invalid approved ASINs, quantities or costs');
 if(!amount(r.shipping_cents)||!amount(r.other_cents))problem(409,'Invalid approved supplier charges');
 let total=lines.reduce((sum,x)=>sum+x.cost_cents*x.qty,0)+r.shipping_cents+r.other_cents;
 if(!Number.isSafeInteger(total)||total<=0)problem(409,'Invalid approved supplier total');
 return total;
}
function paid(r,hub,version){
 if(!r||r.fulfillment!=='san_andres_hub'||r.status!=='payment_verified'||!r.payment_ref||r.purchase_ref||r.version!==version)problem(409,'Current verified test payment and unchanged order required');
 if(!hub||!r.hub_verified_at||r.hub_address!==hub.address||r.hub_postal!==hub.postal||(r.delivery_mode==='courier'&&r.courier_cents!==hub.courier_cents))problem(409,'Hub or courier settings changed; resolve the order before purchase');
 return approvedSupplier(r);
}
const getOrder=(db,id)=>db.prepare('SELECT * FROM market_orders WHERE id=?').bind(id).first();
const getDesk=(db,id)=>db.prepare('SELECT * FROM market_procurement WHERE order_id=?').bind(id).first();
const getHub=db=>db.prepare('SELECT * FROM market_hub WHERE id=1').first();
const result=(x)=>({ok:true,mode:'test',...x});
export async function procurementRoute(p,m,req,env,body){
 const db=env.MARKET_DB;
 if(p==='/api/admin/procurement'&&m==='GET'){
  const hub=await getHub(db);
  const {results}=await db.prepare(`SELECT o.id,o.status,o.items,o.version,o.payment_ref,o.purchase_ref,o.hub_address,o.hub_postal,o.hub_verified_at,o.delivery_mode,o.courier_cents,o.shipping_cents,o.other_cents,o.merchandise_cents,o.updated_at,p.state AS desk_state,p.attempt,p.test_reference,p.actual_supplier_cents,p.updated_at AS desk_updated_at
   FROM market_orders o LEFT JOIN market_procurement p ON p.order_id=o.id
   WHERE o.fulfillment='san_andres_hub' AND (o.status='payment_verified' OR p.state='completed')
   ORDER BY CASE WHEN o.status='payment_verified' THEN 0 ELSE 1 END,o.updated_at DESC LIMIT 200`).all();
  return json({mode:'test',orders:results.map(r=>{let max=null,block=null;
   if(r.status==='payment_verified'){try{max=paid({...r,fulfillment:'san_andres_hub'},hub,r.version)}catch(e){block=e.message}}
   else{try{max=approvedSupplier(r)}catch{}}
   const {payment_ref, ...safe}=r;return {...safe,approved_supplier_cents:max,blocked:block,test_payment_verified:!!payment_ref};
  })});
 }
 if(!['/api/admin/procurement/begin','/api/admin/procurement/uncertain','/api/admin/procurement/release','/api/admin/procurement/complete'].includes(p)||m!=='POST')return null;
 const b=await body(req);
 if(!validId(b.id)||!shaVersion(b.version))problem(400,'Invalid order or version');
 const r=await getOrder(db,b.id);
 if(!r||r.fulfillment!=='san_andres_hub'||r.status!=='payment_verified'||r.version!==b.version||!r.payment_ref||r.purchase_ref)problem(409,'Order is no longer available for assisted test checkout; refresh');
 const at=now(),desk=await getDesk(db,b.id);
 if(p.endsWith('/begin')){
  paid(r,await getHub(db),b.version);
  if(b.confirmed!==true)problem(400,'Confirm this is a test handoff before preparing a cart');
  if(desk&&desk.state!=='released')problem(409,'A handoff already exists; resume or reconcile it instead');
  const q=await db.prepare(`INSERT INTO market_procurement(order_id,order_version,state,attempt,created_at,updated_at)
   SELECT ?,?,'in_review',1,?,? WHERE EXISTS(SELECT 1 FROM market_orders WHERE id=? AND version=? AND status='payment_verified' AND (purchase_ref IS NULL OR purchase_ref=''))
   ON CONFLICT(order_id) DO UPDATE SET state='in_review',order_version=excluded.order_version,attempt=market_procurement.attempt+1,updated_at=excluded.updated_at WHERE market_procurement.state='released'`)
   .bind(b.id,b.version,at,at,b.id,b.version).run();
  if(q.meta.changes!==1)problem(409,'Another handoff is active or the order changed');
  return json(result({state:'in_review'}));
 }
 if(!desk||desk.order_version!==b.version||!['in_review','uncertain'].includes(desk.state))problem(409,'Start or resume the current handoff first');
 if(p.endsWith('/uncertain')){
  if(desk.state!=='in_review')problem(409,'Handoff already locked for reconciliation');
  const q=await db.prepare("UPDATE market_procurement SET state='uncertain',updated_at=? WHERE order_id=? AND order_version=? AND state='in_review'").bind(at,b.id,b.version).run();
  if(q.meta.changes!==1)problem(409,'Handoff changed; refresh');
  return json(result({state:'uncertain'}));
 }
 if(p.endsWith('/release')){
  if(b.confirmed!==true)problem(400,'Confirm Amazon order history was checked and no order was submitted before releasing');
  const q=await db.prepare("UPDATE market_procurement SET state='released',updated_at=? WHERE order_id=? AND order_version=? AND state=?").bind(at,b.id,b.version,desk.state).run();
  if(q.meta.changes!==1)problem(409,'Handoff changed; refresh');
  return json(result({state:'released'}));
 }
 const max=paid(r,await getHub(db),b.version);
 if(b.checked!==true||b.test_only!==true||desk.state==='uncertain'&&b.reconciled!==true)problem(400,'Verify exact ASINs, quantities, current hub, supplier total and test-only record; reconcile uncertain attempts first');
 const ref=typeof b.reference==='string'?b.reference.trim().toUpperCase():'';
 if(!/^TEST-[A-Z0-9-]{4,65}$/.test(ref))problem(400,'Enter a unique reference beginning TEST- (no real order numbers in alpha)');
 if(!amount(b.supplier_cents)||!b.supplier_cents||b.supplier_cents>max)problem(409,'Supplier total exceeds approved cost or is invalid; do not purchase');
 // D1 batch is transactional. Both state updates are conditional and use the same order/version/ref.
 const statements=[
  db.prepare(`UPDATE market_orders SET status='purchased',purchase_ref=?,version=version+1,updated_at=? WHERE id=? AND version=? AND status='payment_verified' AND (purchase_ref IS NULL OR purchase_ref='')
   AND EXISTS(SELECT 1 FROM market_procurement WHERE order_id=? AND order_version=? AND state=?)
   AND NOT EXISTS(SELECT 1 FROM market_orders WHERE purchase_ref=?)
   AND NOT EXISTS(SELECT 1 FROM market_procurement WHERE test_reference=?)
   AND EXISTS(SELECT 1 FROM market_hub WHERE id=1 AND address=market_orders.hub_address AND postal=market_orders.hub_postal AND (market_orders.delivery_mode!='courier' OR courier_cents=market_orders.courier_cents))`)
    .bind(ref,at,b.id,b.version,b.id,b.version,desk.state,ref,ref),
  db.prepare(`UPDATE market_procurement SET state='completed',test_reference=?,actual_supplier_cents=?,updated_at=? WHERE order_id=? AND order_version=? AND state=?
   AND EXISTS(SELECT 1 FROM market_orders WHERE id=? AND version=? AND status='purchased' AND purchase_ref=?)`)
    .bind(ref,b.supplier_cents,at,b.id,b.version,desk.state,b.id,b.version+1,ref)
 ];
 let changes;try{changes=await db.batch(statements)}catch{problem(409,'Duplicate reference or changed order; refresh, do not repeat the handoff')}
 if(changes.some(x=>x.meta.changes!==1))problem(409,'Order or reference changed; refresh and reconcile before retrying');
 return json(result({state:'completed',reference:ref,placed:false,supplier_cents:b.supplier_cents}));
}

// Read-only counts for the management dashboard. Never calls AI or a supplier.
export const SUMMARY_KEYS=['support','request','accepted','purchase','ship','catalog','now-holds','now-low','freight','cargo-holds','fin-actual','fin-test'];
const queries={
 support:["SELECT COUNT(*) AS n FROM atlas_assistant_tickets WHERE status='open'"],
 request:["SELECT COUNT(*) AS n FROM market_orders WHERE status='requested'"],
 accepted:["SELECT COUNT(*) AS n FROM market_orders WHERE status='accepted'"],
 purchase:["SELECT COUNT(*) AS n FROM market_orders WHERE status='payment_verified'"],
 ship:["SELECT COUNT(*) AS n FROM market_orders WHERE status IN ('purchased','shipped_direct','miami_received','consolidated','in_transit','arrived','hub_received','inspected','ready_pickup','courier_assigned','out_for_delivery')"],
 catalog:["SELECT COUNT(*) AS n FROM market_catalog WHERE active=1"],
 'now-holds':["SELECT COUNT(*) AS n FROM atlas_now_orders WHERE state='held' AND expires_at>?",'now'],
 'now-low':["SELECT COUNT(*) AS n FROM atlas_now_products p WHERE p.pack<>'' AND p.low >= (SELECT COALESCE(SUM(l.on_hand-l.held),0) FROM atlas_now_lots l WHERE l.product_id=p.id AND (l.expires_on IS NULL OR l.expires_on>date('now','-5 hours')))"],
 freight:["SELECT COUNT(*) AS n FROM atlas_container_bookings WHERE status='pending'"],
 'cargo-holds':["SELECT COUNT(*) AS n FROM atlas_cargo_units WHERE hold=1 AND state NOT IN ('void','delivered')"],
 'fin-actual':["SELECT COUNT(*) AS n FROM atlas_finance_entries WHERE mode='actual' AND state='pending'"],
 'fin-test':["SELECT COUNT(*) AS n FROM atlas_finance_entries WHERE mode='test' AND state='pending'"]
};
export async function opsSummary(req,env,actor){
 const json=(x,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 if(!actor||!['owner','manager'].includes(actor.role))return json({error:'Owner or manager required'},403);
 if(req.method!=='GET')return json({error:'Method not allowed'},405);
 const at=new Date(),counts={};
 await Promise.all(SUMMARY_KEYS.map(async k=>{try{
  const [sql,arg]=queries[k];let q=env.MARKET_DB.prepare(sql);if(arg==='now')q=q.bind(at.getTime());const r=await q.first();
  counts[k]=Number.isSafeInteger(r?.n)&&r.n>=0?r.n:null;
 }catch{counts[k]=null}}));
 return json({as_of:at.toISOString(),counts,unavailable:SUMMARY_KEYS.filter(k=>counts[k]===null)});
}

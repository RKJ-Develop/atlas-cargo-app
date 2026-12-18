// Read-only cross-service register. Existing immutable identifiers are the Atlas
// references; never generate duplicate orders or pretend a test event is custody.
import {customerSession} from './accounts.mjs';
const json=(x,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const base=`WITH records AS (
 SELECT o.id,'market' AS kind,o.status,o.created_at,o.updated_at,a.customer_id FROM market_orders o LEFT JOIN atlas_account_orders a ON a.order_id=o.id
 UNION ALL SELECT id,'now',state,created_at,changed_at,customer_id FROM atlas_now_orders WHERE state<>'building'
 UNION ALL SELECT id,'freight',status,created_at,updated_at,customer_id FROM atlas_container_bookings
 UNION ALL SELECT id,'freight_request',status,created_at,created_at,customer_id FROM atlas_freight_requests
), selected AS (
 SELECT * FROM records WHERE (?=1 OR customer_id=?) AND (?='' OR id=?) ORDER BY updated_at DESC,id LIMIT 101
)
SELECT r.id,r.kind,r.status,r.created_at,r.updated_at,
 (SELECT COUNT(*) FROM atlas_cargo_units u WHERE u.source_kind=r.kind AND u.source_id=r.id AND u.customer_id=r.customer_id AND u.state<>'void') AS pieces,
 (SELECT COUNT(*) FROM atlas_cargo_units u WHERE u.source_kind=r.kind AND u.source_id=r.id AND u.customer_id=r.customer_id AND u.state='delivered') AS delivered,
 (SELECT COUNT(*) FROM atlas_cargo_units u WHERE u.source_kind=r.kind AND u.source_id=r.id AND u.customer_id=r.customer_id AND u.state<>'void' AND u.hold=1) AS holds,
 (SELECT COUNT(*) FROM atlas_finance_charges c WHERE c.source_ref=r.id AND c.source_kind=CASE WHEN r.kind='now' THEN 'other' ELSE r.kind END AND c.mode='test' AND c.state='open') AS test_charges,
 (SELECT COUNT(*) FROM atlas_finance_charges c WHERE c.source_ref=r.id AND c.source_kind=CASE WHEN r.kind='now' THEN 'other' ELSE r.kind END AND c.mode='actual' AND c.state='open') AS actual_charges
FROM selected r ORDER BY r.updated_at DESC,r.id`;
export async function unifiedRegister(db,{owner=false,customerId='',ref='' }={}){
 if(!owner&&!customerId)throw Object.assign(Error('Sign in required'),{status:401});
 if(ref&&!/^(?:AT|NOW|CB|FR)-[a-f0-9-]{36}$/.test(ref))throw Object.assign(Error('Enter an exact Atlas reference'),{status:400});
 const rows=(await db.prepare(base).bind(owner?1:0,customerId,ref,ref).all()).results;
 return {records:rows.slice(0,100).map(({test_charges,actual_charges,...r})=>({...r,...(owner?{test_charges,actual_charges}:{}),alpha:true})),more:rows.length>100,as_of:new Date().toISOString()};
}
export async function unifiedRoute(p,m,req,env,actor=null){
 if(!['/api/customer/order-register','/api/admin/order-register'].includes(p))return null;
 if(m!=='GET')return json({error:'Method not allowed'},405);
 const internal=p.startsWith('/api/admin/');
 if(internal&&!['owner','manager'].includes(actor?.role))return json({error:'Forbidden'},403);
 let who=internal?null:await customerSession(req,env.MARKET_DB);
 if(!internal&&!who)return json({error:'Sign in required'},401);
 const ref=new URL(req.url).searchParams.get('ref')||'';
 try{return json(await unifiedRegister(env.MARKET_DB,{owner:internal,customerId:who?.id||'',ref}))}
 catch(e){return json({error:e.status?e.message:'Order register unavailable'},e.status||503)}
}

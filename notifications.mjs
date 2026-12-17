import {cargoNoticeFeed,cargoReadStatements} from './logistics.mjs';
import {containerNoticeFeed,containerReadStatements} from './freight.mjs';
import {announcementFeed,announcementReadStatements} from './announcements.mjs';
import {customerSession} from './accounts.mjs';
const json=x=>Response.json(x,{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
const month=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit'}).formatToParts(new Date()).filter(x=>x.type==='year'||x.type==='month').sort((a,b)=>a.type==='year'?-1:1).map(x=>x.value).join('-');
const MAX=60;
async function offer(db,who){
 if(who.membership_active!==1)return null;
 const m=month(),r=await db.prepare("SELECT o.month,r.read_at FROM atlas_bulk_offers o LEFT JOIN atlas_offer_notice_reads r ON r.month=o.month AND r.customer_id=? WHERE o.month=? AND o.enabled=1 AND NOT EXISTS(SELECT 1 FROM atlas_member_codes c WHERE c.customer_id=? AND c.month=o.month AND c.used_at IS NOT NULL)").bind(who.id,m,who.id).first();
 return r?{event_id:'offer:'+m,kind:'offer',entity_id:m,state:'available',occurred_at:null,read_at:r.read_at,is_current:true}:null;
}
async function feed(db,who){
 const [result,monthly,broadcasts,containerNotices,cargoNotices]=await Promise.all([db.prepare(`SELECT n.event_id,n.kind,n.entity_id,n.state,n.occurred_at,n.read_at,n.source_version,
 CASE n.kind WHEN 'order' THEN o.status WHEN 'freight' THEN f.status WHEN 'support' THEN t.status END AS current_state,
 o.version AS current_version,o.quote_expires_at,o.fulfillment,
 CASE WHEN o.fulfillment='san_andres_hub' AND h.address=o.hub_address AND h.postal=o.hub_postal AND (o.delivery_mode='pickup' OR h.courier_cents=o.courier_cents) THEN 1 ELSE 0 END AS hub_matches
 FROM atlas_customer_notices n
 LEFT JOIN atlas_account_orders a ON n.kind='order' AND a.customer_id=n.customer_id AND a.order_id=n.entity_id
 LEFT JOIN market_orders o ON a.order_id=o.id
 LEFT JOIN market_hub h ON h.id=1 AND n.kind='order'
 LEFT JOIN atlas_freight_requests f ON n.kind='freight' AND n.entity_id=f.id AND f.customer_id=n.customer_id
 LEFT JOIN atlas_assistant_tickets t ON n.kind='support' AND n.entity_id=t.id AND t.customer_id=n.customer_id
 WHERE n.customer_id=? AND ((n.kind='order' AND o.id IS NOT NULL) OR (n.kind='freight' AND f.id IS NOT NULL) OR (n.kind='support' AND t.id IS NOT NULL))
 ORDER BY n.occurred_at DESC,n.event_id DESC LIMIT ?`).bind(who.id,MAX).all(),offer(db,who),announcementFeed(db,who),containerNoticeFeed(db,who),cargoNoticeFeed(db,who)]);
 const items=result.results.map(r=>{
  const current=r.state===r.current_state&&(r.kind!=='order'||r.source_version===r.current_version);
  const quote=r.kind==='order'&&r.state==='quoted';
  return {event_id:r.event_id,kind:r.kind,entity_id:r.entity_id,state:r.state,occurred_at:r.occurred_at||null,read_at:r.read_at,is_current:current,
   ...(quote?{quote_expires_at:current?r.quote_expires_at:null,quote_actionable:current&&r.hub_matches===1&&Date.parse(r.quote_expires_at)>Date.now()}: {})};
 });
 items.push(...broadcasts,...containerNotices,...cargoNotices);
 // A still-valid quote gets priority over routine history and monthly offers.
 items.sort((a,b)=>Number(!!b.quote_actionable)-Number(!!a.quote_actionable)||String(b.occurred_at||'').localeCompare(String(a.occurred_at||'')));
 const visible=items.slice(0,MAX);if(monthly)visible.push(monthly);return {items:visible,unread:visible.filter(x=>!x.read_at).length,limit:MAX};
}
export async function notificationsRoute(p,m,req,env,body){
 if(p!=='/api/customer/notifications'&&p!=='/api/customer/notifications/read')return null;
 if(m!=='GET'&&req.headers.get('origin')!==new URL(req.url).origin)fail(403,'Invalid origin');
 const db=env.MARKET_DB,who=await customerSession(req,db);if(!who)fail(401,'Sign in required');
 if(p.endsWith('/notifications')&&m==='GET')return json(await feed(db,who));
 if(p.endsWith('/read')&&m==='POST'){
  const b=await body(req);
  if(!Array.isArray(b.ids)||b.ids.length>MAX+1||b.ids.some(x=>typeof x!=='string'||!/^[-a-zA-Z0-9:]{1,120}$/.test(x)))fail(400,'Invalid notification selection');
  const ids=[...new Set(b.ids)],ts=new Date().toISOString(),events=ids.filter(x=>!x.startsWith('offer:')&&!x.startsWith('announcement:')&&!x.startsWith('container:')&&!x.startsWith('cargo:')),statements=[...announcementReadStatements(db,who,ids,ts),...containerReadStatements(db,who,ids,ts),...cargoReadStatements(db,who,ids,ts)];
  for(let i=0;i<events.length;i+=40){const chunk=events.slice(i,i+40);statements.push(db.prepare('UPDATE atlas_customer_notices SET read_at=COALESCE(read_at,?) WHERE customer_id=? AND event_id IN ('+chunk.map(()=>'?').join(',')+')').bind(ts,who.id,...chunk))}
  if(ids.some(x=>x.startsWith('offer:'))){const active=await offer(db,who);if(active&&ids.includes(active.event_id))statements.push(db.prepare('INSERT OR IGNORE INTO atlas_offer_notice_reads(customer_id,month,read_at) VALUES(?,?,?)').bind(who.id,active.entity_id,ts))}
  if(statements.length)await db.batch(statements);
  return json(await feed(db,who));
 }
 fail(405,'Method not allowed');
}

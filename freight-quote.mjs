// Freight quotation and simulated-payment workflow. No payment provider is contacted.
const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
const one=(db,q,...a)=>db.prepare(q).bind(...a).first();
const run=(db,q,...a)=>db.prepare(q).bind(...a).run();
const now=()=>new Date().toISOString();
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const reference=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'-[a-f0-9-]{36}$').test(v);
const integer=(v,min,max)=>{if(!Number.isSafeInteger(v)||v<min||v>max)fail(400,'Invalid quote amount');return v};
const text=(v,min,max)=>{if(typeof v!=='string'||v.trim().length<min||v.length>max)fail(400,'Enter valid quote terms or review note');return v.trim()};
const date=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)fail(400,'Invalid quote expiry date');return v};
export const quoteSelect=(bookingAlias='b')=>`(SELECT json_object('id',q.id,'currency',q.currency,'freight_minor',q.freight_minor,'handling_minor',q.handling_minor,'discount_minor',q.discount_minor,'total_minor',q.total_minor,'terms',q.terms,'valid_until',q.valid_until,'issued_at',q.issued_at,'updated_at',q.updated_at,'status',q.status,'accepted_at',q.accepted_at,'test_reference',q.test_reference,'payment_submitted_at',q.payment_submitted_at,'verified_at',q.verified_at,'review_note',q.review_note) FROM atlas_container_quotes q WHERE q.booking_id=${bookingAlias}.id ORDER BY q.rowid DESC LIMIT 1) AS quote_json`;
export function withQuote(row){if(!row)return null;const {quote_json,...rest}=row;const q=quote_json?JSON.parse(quote_json):null;return {...rest,quote:q?{...q,expired:q.status==='offered'&&q.valid_until<today()}:null}}
const routes=new Set(['issue-quote','accept-quote','decline-quote','submit-test-payment','verify-test-payment','reject-test-payment']);
export async function quoteMutation(db,s,who,b,route,admin){
 if(!routes.has(route))return false;
 const manager=['issue-quote','verify-test-payment','reject-test-payment'].includes(route);
 if(manager!==admin)fail(403,'Not authorized for this action');
 if(!reference(b.booking_id,'CB'))fail(400,'Invalid reservation reference');
 const bk=await one(db,'SELECT id,status,customer_id FROM atlas_container_bookings WHERE id=? AND shipment_id=?',b.booking_id,s.id);
 if(!bk||(!admin&&bk.customer_id!==who.id))fail(404,'Reservation not found');
 const old=await one(db,'SELECT * FROM atlas_container_quotes WHERE booking_id=? ORDER BY rowid DESC LIMIT 1',bk.id);
 if(route==='verify-test-payment'&&bk.status==='confirmed'&&old?.id===b.quote_id&&old.status==='verified'&&b.test_ack===true&&b.fit_ack===true)return true;
 if(bk.status!=='pending'||!['open','closed'].includes(s.status)||s.departure<=today())fail(409,'Reservation is no longer available for quotation or payment');
 const ts=now();
 if(route==='issue-quote'){
  if(b.fit_ack!==true||b.price_ack!==true)fail(400,'Review cargo fit and final itemized pricing first');
  if(!['COP','USD'].includes(b.currency))fail(400,'Choose COP or USD');
  const freight=integer(b.freight_minor,1,1000000000),handling=integer(b.handling_minor,0,1000000000),discount=integer(b.discount_minor,0,freight+handling-1),terms=text(b.terms,3,1000),valid=date(b.valid_until);
  if(valid<today()||valid>=s.departure)fail(400,'Validity must end today or later, before the departure date');
  if((old?.id||null)!==(b.previous_quote_id||null))fail(409,'Quote changed. Refresh before issuing a new revision.');
  if(old&&!['offered','declined','superseded','void'].includes(old.status))fail(409,'Accepted or payment-submitted quotes cannot be changed. Release the booking to cancel.');
  const statements=[];
  if(old?.status==='offered')statements.push(db.prepare("UPDATE atlas_container_quotes SET status='superseded',updated_at=? WHERE id=? AND status='offered'").bind(ts,old.id));
  statements.push(db.prepare('INSERT INTO atlas_container_quotes(id,booking_id,currency,freight_minor,handling_minor,discount_minor,total_minor,terms,valid_until,issued_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind('CQ-'+crypto.randomUUID(),bk.id,b.currency,freight,handling,discount,freight+handling-discount,terms,valid,ts,ts));
  await db.batch(statements);return true;
 }
 if(!old||!reference(b.quote_id,'CQ')||b.quote_id!==old.id)fail(409,'Quote changed. Refresh and review the current quote.');
 let r;
 if(route==='accept-quote'){
  if(b.accept_ack!==true)fail(400,'Accept the exact quote and terms first');
  if(old.status==='accepted')return true;
  if(old.status!=='offered'||old.valid_until<today())fail(409,'Quote is expired or no longer offered');
  r=await run(db,"UPDATE atlas_container_quotes SET status='accepted',accepted_at=?,updated_at=? WHERE id=? AND status='offered'",ts,ts,old.id)
 }else if(route==='decline-quote'){
  if(old.status==='declined')return true;
  if(old.status!=='offered')fail(409,'Only an offered quote can be declined');
  r=await run(db,"UPDATE atlas_container_quotes SET status='declined',updated_at=? WHERE id=? AND status='offered'",ts,old.id)
 }else if(route==='submit-test-payment'){
  if(b.test_ack!==true)fail(400,'Confirm this is a simulated payment, not a real transfer');
  if(old.status==='payment_submitted')return true;
  if(old.status!=='accepted')fail(409,'Accept the quote before simulating payment');
  r=await run(db,"UPDATE atlas_container_quotes SET status='payment_submitted',test_reference=?,payment_submitted_at=?,updated_at=?,review_note=NULL WHERE id=? AND status='accepted'",'TEST-'+crypto.randomUUID().toUpperCase(),ts,ts,old.id)
 }else if(route==='verify-test-payment'){
  if(b.test_ack!==true||b.fit_ack!==true)fail(400,'Confirm simulated payment and physical cargo review');
  if(old.status!=='payment_submitted')fail(409,'No simulated payment is awaiting review');
  r=await run(db,"UPDATE atlas_container_quotes SET status='verified',verified_at=?,updated_at=? WHERE id=? AND status='payment_submitted'",ts,ts,old.id)
 }else if(route==='reject-test-payment'){
  const note=text(b.note,3,300);
  if(old.status!=='payment_submitted')fail(409,'No simulated payment is awaiting review');
  r=await run(db,"UPDATE atlas_container_quotes SET status='accepted',review_note=?,test_reference=NULL,payment_submitted_at=NULL,updated_at=? WHERE id=? AND status='payment_submitted'",note,ts,old.id)
 }
 if(!r?.meta.changes)fail(409,'Quote status changed. Refresh and try again.');
 return true;
}

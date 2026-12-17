const now=()=>new Date().toISOString(),today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const one=(db,q,...a)=>db.prepare(q).bind(...a).first(),all=async(db,q,...a)=>(await db.prepare(q).bind(...a).all()).results,run=(db,q,...a)=>db.prepare(q).bind(...a).run();
const text=(v,max,required=true)=>{if(typeof v!=='string'||v.length>max||(required&&!v.trim()))fail(400,'Complete the required reference and notes');return v.trim()};
const norm=(v,max)=>text(v,max).normalize('NFKC').trim().toUpperCase();
const choice=(v,list,msg)=>{if(!list.includes(v))fail(400,msg);return v};
const mode=v=>choice(v,['test','actual'],'Select test or actual records');
const currency=v=>choice(v,['USD','COP'],'Select USD or COP');
const amount=v=>{if(!Number.isSafeInteger(v)||v<1||v>100000000000)fail(400,'Enter a positive exact amount in native currency units');return v};
const date=(v,future=false)=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'2000-01-01'||v>(future?'2100-12-31':today()))fail(400,'Enter a valid date');const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==v)fail(400,'Enter a valid date');return v};
const categories=['supplier','international_freight','local_delivery','customs','storage','bank_fee','overhead','other'];
const channels=['zelle','bank','cash','card','other'];
const streams=['market','freight','plus','other','overhead'],sourceKinds=['market','freight','plus','other'];
const marketStatuses=['accepted','payment_verified','purchased','shipped_direct','miami_received','consolidated','in_transit','arrived','hub_received','inspected','ready_pickup','courier_assigned','out_for_delivery','delivered'];
const marketStatusSQL=marketStatuses.map(s=>"'"+s+"'").join(',');
const actualAck=(b,m)=>{if(m==='actual'&&b.ack!==true)fail(400,'Confirm this is a real external financial record, not an Alpha simulation')};
const ownerCorrection=(a,m)=>{if(m==='actual'&&a.role!=='owner')fail(403,'Actual credits, voids and corrections require the owner')};
const errors={finance_charge_immutable:'Charge cannot be edited; use a documented credit or eligible void.',finance_charge_activity:'Charge has financial activity; reject pending rows or use a documented credit/refund instead.',finance_charge_missing:'The linked charge is unavailable, void, or has the wrong currency/mode.',finance_credit_exceeds_charge:'Total credits cannot exceed the original charge.',finance_pending_required:'New transactions must be pending reconciliation.',finance_expense_missing:'Select a matched expense in this currency and mode.',finance_bad_transition:'Entry already reviewed; refresh before acting.',finance_entry_immutable:'The original transaction cannot be edited.',finance_statement_required:'Enter verified statement evidence.',finance_review_required:'Enter a correction or rejection reason.',finance_refund_exceeds_receipts:'Refund cannot exceed matched customer receipts, or this correction would leave excess refunds.',finance_recovery_exceeds_expense:'Recovery cannot exceed the original matched expense.',finance_expense_has_recoveries:'Reject or correct linked recoveries before reversing the expense.'};
async function guarded(fn){try{return await fn()}catch(e){for(const [k,v] of Object.entries(errors))if(String(e.message).includes(k))fail(409,v);if(String(e.message).includes('UNIQUE constraint failed'))fail(409,'Duplicate reference or an active charge already exists. Review the ledger before retrying.');throw e}}
const marketSelect="SELECT id AS source_ref,description,status,version,merchandise_cents,shipping_cents,other_cents,courier_cents,payment_ref,quote_expires_at FROM market_orders";
const freightSelect="SELECT b.id AS source_ref,b.description,b.shipment_id,s.label AS sailing,q.id AS quote_id,q.currency,q.total_minor,q.status,q.test_reference,q.valid_until FROM atlas_container_bookings b JOIN atlas_container_shipments s ON s.id=b.shipment_id JOIN atlas_container_quotes q ON q.booking_id=b.id";
function marketSource(r){
 if(!r||!marketStatuses.includes(r.status)||[r.merchandise_cents,r.shipping_cents,r.other_cents,r.courier_cents??0].some(x=>!Number.isSafeInteger(x)||x<0))return null;
 const a=r.merchandise_cents+r.shipping_cents+r.other_cents+(r.courier_cents||0);if(a<1||a>100000000000)return null;
 return {source_kind:'market',source_ref:r.source_ref,label:r.description||'Market order '+r.source_ref.slice(0,14),currency:'USD',amount_minor:a,snapshot:'Order version '+r.version,status:r.status,test_payment_recorded:!!r.payment_ref,quote_expires_at:r.quote_expires_at||null}
}
function freightSource(r){if(!r||!['accepted','payment_submitted','verified'].includes(r.status))return null;return {source_kind:'freight',source_ref:r.source_ref,label:(r.sailing||'Freight')+' · '+(r.description||r.source_ref),shipment_id:r.shipment_id,currency:r.currency,amount_minor:r.total_minor,snapshot:r.quote_id,status:r.status,test_payment_recorded:r.status==='verified',quote_expires_at:r.valid_until}}
async function getSource(db,kind,ref){
 if(kind==='market')return marketSource(await one(db,marketSelect+" WHERE id=? AND status IN ("+marketStatusSQL+")",ref));
 if(kind==='freight')return freightSource(await one(db,freightSelect+" WHERE b.id=? AND b.status IN ('pending','confirmed') AND q.status IN ('accepted','payment_submitted','verified')",ref));
 return null
}
async function sources(db){
 const [market,freight,shipments]=await Promise.all([all(db,marketSelect+" WHERE status IN ("+marketStatusSQL+") ORDER BY created_at DESC LIMIT 200"),all(db,freightSelect+" WHERE b.status IN ('pending','confirmed') AND q.status IN ('accepted','payment_submitted','verified') ORDER BY q.updated_at DESC LIMIT 200"),all(db,"SELECT id,label,departure,status FROM atlas_container_shipments ORDER BY departure DESC LIMIT 200")]);
 return {sources:[...market.map(marketSource),...freight.map(freightSource)].filter(Boolean),shipments}
}
// All balances derive from matched, non-reversed cash, not from order status.
const balanceCTE=`WITH cc AS (SELECT charge_id,sum(amount_minor) AS credited FROM atlas_finance_credits GROUP BY charge_id),ee AS (
 SELECT charge_id,sum(CASE WHEN kind='receipt' THEN amount_minor ELSE 0 END) AS received,sum(CASE WHEN kind='refund' THEN amount_minor ELSE 0 END) AS refunded FROM atlas_finance_entries WHERE state='matched' AND kind IN ('receipt','refund') GROUP BY charge_id
), balances AS (SELECT c.*,COALESCE(cc.credited,0) AS credited,COALESCE(ee.received,0) AS received,COALESCE(ee.refunded,0) AS refunded,
 CASE WHEN c.state='void' THEN 0 ELSE c.amount_minor-COALESCE(cc.credited,0)-COALESCE(ee.received,0)+COALESCE(ee.refunded,0) END AS balance
 FROM atlas_finance_charges c LEFT JOIN cc ON cc.charge_id=c.id LEFT JOIN ee ON ee.charge_id=c.id)`;
const cashFields=`sum(CASE WHEN state='matched' AND kind='receipt' THEN amount_minor ELSE 0 END) AS receipts,
 sum(CASE WHEN state='matched' AND kind='refund' THEN amount_minor ELSE 0 END) AS refunds,
 sum(CASE WHEN state='matched' AND kind='expense' THEN amount_minor ELSE 0 END) AS expenses,
 sum(CASE WHEN state='matched' AND kind='recovery' THEN amount_minor ELSE 0 END) AS recoveries,
 sum(CASE WHEN state='pending' THEN 1 ELSE 0 END) AS pending_count`;
function dateRange(u){
 const from=date(u.searchParams.get('from')||today().slice(0,7)+'-01',true),to=date(u.searchParams.get('to')||today(),true);
 if(from>to||new Date(to)-new Date(from)>366*86400000)fail(400,'Choose a report period of at most 366 days');return {from,to}
}
async function overview(db,m,r){
 const [cash,balances,entries,charges,containers,expenseOptions,pending,accounts,costCategories,jobCash]=await Promise.all([
  all(db,`SELECT currency,stream,${cashFields} FROM atlas_finance_entries WHERE mode=? AND occurred_on BETWEEN ? AND ? GROUP BY currency,stream ORDER BY currency,stream`,m,r.from,r.to),
  all(db,balanceCTE+" SELECT currency,sum(CASE WHEN balance>0 THEN balance ELSE 0 END) AS outstanding,sum(CASE WHEN balance<0 THEN -balance ELSE 0 END) AS overpaid,sum(CASE WHEN balance>0 AND due_on<? THEN balance ELSE 0 END) AS overdue,count(*) AS charges FROM balances WHERE mode=? AND state='open' GROUP BY currency",today(),m),
  all(db,"SELECT e.*,c.label AS charge_label,s.label AS sailing FROM atlas_finance_entries e LEFT JOIN atlas_finance_charges c ON c.id=e.charge_id LEFT JOIN atlas_container_shipments s ON s.id=e.shipment_id WHERE e.mode=? AND e.occurred_on BETWEEN ? AND ? ORDER BY CASE WHEN e.state='pending' THEN 0 ELSE 1 END,e.created_at DESC,e.id LIMIT 250",m,r.from,r.to),
  all(db,balanceCTE+" SELECT * FROM balances WHERE mode=? ORDER BY CASE WHEN state='open' AND balance>0 THEN 0 WHEN state='open' THEN 1 ELSE 2 END,due_on DESC,id LIMIT 300",m),
  all(db,`SELECT e.shipment_id,s.label,s.departure,e.currency,${cashFields} FROM atlas_finance_entries e JOIN atlas_container_shipments s ON s.id=e.shipment_id WHERE e.mode=? AND e.occurred_on BETWEEN ? AND ? GROUP BY e.shipment_id,e.currency ORDER BY s.departure DESC,e.currency`,m,r.from,r.to),
  all(db,"SELECT id,currency,amount_minor,category,reference,stream FROM atlas_finance_entries WHERE mode=? AND kind='expense' AND state='matched' ORDER BY created_at DESC LIMIT 300",m),
  one(db,"SELECT count(*) AS n FROM atlas_finance_entries WHERE mode=? AND state='pending'",m),
  all(db,`SELECT currency,channel,account,${cashFields} FROM atlas_finance_entries WHERE mode=? AND occurred_on BETWEEN ? AND ? GROUP BY currency,channel,account ORDER BY currency,account,channel`,m,r.from,r.to),
  all(db,`SELECT currency,category,${cashFields} FROM atlas_finance_entries WHERE mode=? AND kind IN ('expense','recovery') AND occurred_on BETWEEN ? AND ? GROUP BY currency,category ORDER BY currency,category`,m,r.from,r.to),
  all(db,`SELECT c.id AS charge_id,c.label,e.currency,c.source_kind,${cashFields.replace(/\b(state|kind|amount_minor)\b/g,"e.$1")} FROM atlas_finance_entries e JOIN atlas_finance_charges c ON c.id=e.charge_id WHERE e.mode=? AND e.occurred_on BETWEEN ? AND ? AND c.source_kind IN ('market','freight','plus','other') GROUP BY c.id,e.currency ORDER BY c.label,e.currency LIMIT 300`,m,r.from,r.to)
 ]);
 return {mode:m,period:r,cash,balances,entries,charges,containers,accounts,cost_categories:costCategories,job_cash:jobCash,expense_options:expenseOptions,pending_all:pending.n,entry_limit:250,charge_limit:300,today:today()}
}
async function chargeRow(db,id,m){const c=await one(db,balanceCTE+" SELECT * FROM balances WHERE id=? AND mode=?",id,m);if(!c)fail(404,'Charge not found in this mode');return c}
async function entryRow(db,id,m){const e=await one(db,"SELECT * FROM atlas_finance_entries WHERE id=? AND mode=?",id,m);if(!e)fail(404,'Transaction not found in this mode');return e}
const major=(n,c)=>c==='USD'?(n/100).toFixed(2):String(n);
function csvCell(v){let s=String(v??'');if(/^\s*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
function csvResponse(headers,rows,name){return new Response('\uFEFF'+[headers,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n'),{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="'+name+'"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})}
export async function financeRoute(p,m,req,env,body,actor){
 if(!p.startsWith('/api/admin/finance/'))return null;
 if(!actor||!['owner','manager'].includes(actor.role))fail(403,'Finance requires an owner or operations manager');
 if(m!=='GET'&&req.headers.get('origin')!==new URL(req.url).origin)fail(403,'Invalid origin');
 const db=env.MARKET_DB,route=p.slice('/api/admin/finance/'.length),u=new URL(req.url);
 if(m==='GET'){
  const md=mode(u.searchParams.get('mode')||'test');
  if(route==='dashboard')return json({...await overview(db,md,dateRange(u)),owner:actor.role==='owner'});
  if(route==='sources')return json(await sources(db));
  if(route==='source'){const kind=choice(u.searchParams.get('kind'),['market','freight'],'Select a linked source'),s=await getSource(db,kind,text(u.searchParams.get('ref'),100));if(!s)fail(404,'No accepted eligible quote found');return json(s)}
  if(route==='entry'){const e=await entryRow(db,text(u.searchParams.get('id'),100),md);return json({...e,events:await all(db,"SELECT * FROM atlas_finance_events WHERE entity='entry' AND entity_id=? ORDER BY rowid",e.id)})}
  if(route==='charge'){const c=await chargeRow(db,text(u.searchParams.get('id'),100),md);return json({...c,credits:await all(db,'SELECT * FROM atlas_finance_credits WHERE charge_id=? ORDER BY created_at',c.id),events:await all(db,"SELECT * FROM atlas_finance_events WHERE entity='charge' AND entity_id=? ORDER BY rowid",c.id),transactions:await all(db,"SELECT id,kind,currency,amount_minor,state,reference,occurred_on FROM atlas_finance_entries WHERE charge_id=? ORDER BY created_at DESC LIMIT 500",c.id)})}
  if(route==='export'){
   const ds=choice(u.searchParams.get('dataset'),['entries','charges','containers'],'Select export type');
   if(ds==='charges'){
    const rows=await all(db,balanceCTE+" SELECT * FROM balances WHERE mode=? ORDER BY due_on,id LIMIT 5001",md);if(rows.length>5000)fail(400,'Charge export exceeds 5000 rows; contact Atlas for a full database export');
    return csvResponse(['mode','charge_id','source_kind','source_ref','label','currency','original_charge','credits','matched_receipts','matched_refunds','balance','due_on','state','agreement_ref'],rows.map(c=>[c.mode,c.id,c.source_kind,c.source_ref,c.label,c.currency,major(c.amount_minor,c.currency),major(c.credited,c.currency),major(c.received,c.currency),major(c.refunded,c.currency),major(c.balance,c.currency),c.due_on,c.state,c.reference]),'atlas-'+md+'-charges.csv')
   }
   const {from,to}=dateRange(u);
   if(ds==='containers'){
    const rows=await all(db,`SELECT e.shipment_id,s.label,e.currency,${cashFields} FROM atlas_finance_entries e JOIN atlas_container_shipments s ON s.id=e.shipment_id WHERE e.mode=? AND e.occurred_on BETWEEN ? AND ? GROUP BY e.shipment_id,e.currency ORDER BY s.label,e.currency LIMIT 5001`,md,from,to);if(rows.length>5000)fail(400,'Narrow the report dates');
    return csvResponse(['mode','shipment_id','sailing','currency','receipts','refunds','expenses','recoveries','recorded_net_cash','pending_count'],rows.map(e=>[md,e.shipment_id,e.label,e.currency,...[e.receipts,e.refunds,e.expenses,e.recoveries,e.receipts-e.refunds-e.expenses+e.recoveries].map(n=>major(n,e.currency)),e.pending_count]),'atlas-'+md+'-containers-'+from+'-'+to+'.csv')
   }
   const rows=await all(db,"SELECT * FROM atlas_finance_entries WHERE mode=? AND occurred_on BETWEEN ? AND ? ORDER BY occurred_on,id LIMIT 5001",md,from,to);if(rows.length>5000)fail(400,'Narrow the report dates; maximum 5000 rows per export');
   return csvResponse(['mode','entry_id','kind','stream','currency','amount','charge_id','shipment_id','expense_id','category','channel','account_label','reference','occurred_on','state','statement_ref','matched_at','recorded_by','reviewed_by','review_note'],rows.map(e=>[e.mode,e.id,e.kind,e.stream,e.currency,major(e.amount_minor,e.currency),e.charge_id,e.shipment_id,e.expense_id,e.category,e.channel,e.account,e.reference,e.occurred_on,e.state,e.statement_ref,e.matched_at,e.creator_name,e.actor_name,e.review_note]),'atlas-'+md+'-entries-'+from+'-'+to+'.csv')
  }
  fail(404,'Not found')
 }
 if(m!=='POST')fail(405,'Method not allowed');
 const b=await body(req);if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'Invalid request');
 const md=mode(b.mode),ts=now();
 if(route==='create-charge'){
  actualAck(b,md);const kind=choice(b.source_kind,sourceKinds,'Choose the charge type'),ref=['market','freight'].includes(kind)?text(b.source_ref,100):norm(b.source_ref,100);
  const due=date(b.due_on,true),reference=norm(b.reference,120),note=text(b.note||'',400,false);
  let s=null,label,cur,a,ship=null,snap=null;
  if(['market','freight'].includes(kind)){s=await getSource(db,kind,ref);if(!s)fail(409,'Choose an accepted Market or Freight quote');ship=s.shipment_id||null;snap=s.snapshot;label=s.label}
  else label=text(b.label,140);
  if(md==='test'&&s){cur=s.currency;a=s.amount_minor;if(b.source_snapshot!==s.snapshot)fail(409,'Source quote changed; refresh before recording')}
  else {cur=currency(b.currency);a=amount(b.amount_minor);if(md==='actual'&&!note)fail(400,'Document the independent actual customer agreement')}
  const id='FC-'+crypto.randomUUID();await guarded(()=>run(db,"INSERT INTO atlas_finance_charges(id,mode,source_kind,source_ref,source_snapshot,label,shipment_id,currency,amount_minor,due_on,reference,note,created_at,created_by,created_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",id,md,kind,ref,snap,label,ship,cur,a,due,reference,note,ts,actor.id,actor.name));
  return json(await chargeRow(db,id,md),201)
 }
 if(route==='credit'||route==='void-charge'){
  ownerCorrection(actor,md);actualAck(b,md);const c=await chargeRow(db,text(b.id,100),md);if(c.state!=='open')fail(409,'Charge is void');
  const reason=text(b.reason,400);
  if(route==='credit'){const id='CR-'+crypto.randomUUID();await guarded(()=>run(db,'INSERT INTO atlas_finance_credits VALUES(?,?,?,?,?,?,?,?,?,?)',id,c.id,amount(b.amount_minor),norm(b.reference,120),reason,date(b.occurred_on),ts,actor.id,actor.name,actor.role));}
  else {const r=await guarded(()=>run(db,"UPDATE atlas_finance_charges SET state='void',void_at=?,void_by=?,void_name=?,void_reason=? WHERE id=? AND state='open'",ts,actor.id,actor.name,reason,c.id));if(!r.meta.changes)fail(409,'Charge changed; refresh')}
  return json(await chargeRow(db,c.id,md))
 }
 if(route==='create-entry'){
  actualAck(b,md);const kind=choice(b.kind,['receipt','refund','expense','recovery'],'Choose transaction type'),a=amount(b.amount_minor),occurred=date(b.occurred_on),channel=choice(b.channel,channels,'Choose a payment channel'),account=norm(b.account,80),ref=norm(b.reference,120),note=text(b.note||'',400,false);
  let cur=currency(b.currency),stream,charge=null,expense=null,ship=null,category=kind;
  if(['receipt','refund'].includes(kind)){
   const c=await chargeRow(db,text(b.charge_id,100),md);if(c.state!=='open'||c.currency!==cur)fail(409,'Select an active charge in the same currency');charge=c.id;ship=c.shipment_id;stream=c.source_kind;
  }else if(kind==='recovery'){
   const e=await entryRow(db,text(b.expense_id,100),md);if(e.kind!=='expense'||e.state!=='matched'||e.currency!==cur)fail(409,'Select a matched expense in this currency');expense=e.id;charge=e.charge_id;ship=e.shipment_id;stream=e.stream;category=e.category;
  }else {
   category=choice(b.category,categories,'Choose the expense category');
   if(b.charge_id){const c=await chargeRow(db,text(b.charge_id,100),md);if(c.state!=='open')fail(409,'Charge is void');charge=c.id;ship=c.shipment_id;stream=c.source_kind}
   else if(b.shipment_id){const s=await one(db,'SELECT id FROM atlas_container_shipments WHERE id=?',text(b.shipment_id,100));if(!s)fail(404,'Sailing not found');ship=s.id;stream='freight'}
   else stream=choice(b.stream,streams,'Choose a business stream');
  }
  const id='FN-'+crypto.randomUUID();await guarded(()=>run(db,"INSERT INTO atlas_finance_entries(id,mode,kind,stream,charge_id,expense_id,shipment_id,currency,amount_minor,category,channel,account,reference,occurred_on,note,created_at,creator_id,creator_name,creator_role,changed_at,actor_id,actor_name,actor_role) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",id,md,kind,stream,charge,expense,ship,cur,a,category,channel,account,ref,occurred,note,ts,actor.id,actor.name,actor.role,ts,actor.id,actor.name,actor.role));
  return json(await entryRow(db,id,md),201)
 }
 if(route==='review'){
  const e=await entryRow(db,text(b.id,100),md),action=choice(b.action,['match','reject','reverse'],'Choose a review action'),reason=text(b.reason,400);
  if(action==='match'){
   if(e.state!=='pending')fail(409,'Entry already reviewed');
   if(b.ack!==true||b.currency!==e.currency||b.amount_minor!==e.amount_minor)fail(400,'Compare exact amount and currency with independent statement evidence');
   const stmt=norm(b.statement_ref,160);
   const r=await guarded(()=>run(db,"UPDATE atlas_finance_entries SET state='matched',statement_ref=?,matched_at=?,review_note=?,changed_at=?,actor_id=?,actor_name=?,actor_role=? WHERE id=? AND state='pending'",stmt,ts,reason,ts,actor.id,actor.name,actor.role,e.id));if(!r.meta.changes)fail(409,'Entry changed; refresh')
  }else {
   if(action==='reverse'){ownerCorrection(actor,md);actualAck(b,md)}
   const r=await guarded(()=>run(db,"UPDATE atlas_finance_entries SET state=?,review_note=?,changed_at=?,actor_id=?,actor_name=?,actor_role=? WHERE id=? AND state=?",action==='reject'?'rejected':'reversed',reason,ts,actor.id,actor.name,actor.role,e.id,action==='reject'?'pending':'matched'));if(!r.meta.changes)fail(409,'Entry changed; refresh')
  }
  return json(await entryRow(db,e.id,md))
 }
 fail(404,'Not found')
}

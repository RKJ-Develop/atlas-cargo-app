'use strict';
(()=>{
let queue=[],busy=false,epoch=0,loadSeq=0;
const session=()=>({token:secret,g:adminSessionGeneration,e:epoch}),current=x=>!!x.token&&secret===x.token&&adminSessionGeneration===x.g&&epoch===x.e;
const code=/^[A-Z0-9]{10}$/;
function exactItems(r){
 let items=[];try{items=JSON.parse(r.items)}catch{}
 if(r.custom_url&&!items.length){try{let u=new URL(r.custom_url),match=u.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/i);if(u.protocol==='https:'&&['amazon.com','www.amazon.com'].includes(u.hostname)&&!u.username&&!u.password&&!u.port&&match)items=[{asin:match[1].toUpperCase(),qty:r.requested_qty??1,name_en:r.description||'Requested product'}]}catch{}}
 return Array.isArray(items)&&items.length>0&&items.length<=30&&items.every(x=>code.test(x.asin||'')&&Number.isSafeInteger(x.qty)&&x.qty>=1&&x.qty<=20)&&new Set(items.map(x=>x.asin)).size===items.length?items:[];
}
function prefill(items){
 if(!items.length)return null;
 const u=new URL('https://www.amazon.com/gp/aws/cart/add.html');
 items.forEach((x,i)=>{u.searchParams.set('ASIN.'+(i+1),x.asin);u.searchParams.set('Quantity.'+(i+1),String(x.qty))});
 return u.href;
}
function cartLinks(r){
 const items=exactItems(r);
 if(!items.length)return '<p>Exact ASIN or quantity is missing. Use the supplier listing and verify the variant manually.</p>';
 return `<div class="purchase-packet"><div class="purchase-links"><a class="pill" href="${esc(prefill(items))}" target="_blank" rel="noopener noreferrer" onclick="return confirm('This is an experimental Amazon cart prefill. Open only once and inspect the cart for existing items. This does not place an order. Continue?')">Try prefill Amazon cart ↗</a><a class="pill ghost" href="https://www.amazon.com/gp/cart/view.html" target="_blank" rel="noopener noreferrer">Open my Amazon cart ↗</a></div><p class="purchase-help">Opens Amazon in your own signed-in browser. Cart prefill may not work or may add to an existing cart. Always check exact quantities, variant, delivery address and final charges; do not purchase a test order.</p><div class="packet-lines">${items.map(x=>`<div class="packet-line"><div><b>${esc(x.name_en||x.name_es||x.asin)}</b><small>${esc(x.asin)} · Quantity ${x.qty}</small></div><a href="https://www.amazon.com/dp/${esc(x.asin)}" target="_blank" rel="noopener noreferrer">Open item ↗</a></div>`).join('')}</div></div>`;
}
window.quoteCartLinks=cartLinks;
function label(x){if(x.status!=='payment_verified')return 'Recorded · test only';return ({in_review:'Checkout in review',uncertain:'Reconciliation required',released:'Ready again'})[x.desk_state]||'Ready for assisted checkout'}
function card(x,i){
 const completed=x.status!=='payment_verified',canStart=!completed&&!x.blocked&&(!x.desk_state||x.desk_state==='released'),active=!completed&&x.desk_state==='in_review',uncertain=!completed&&x.desk_state==='uncertain';
 return `<article class="purchase-card"><div class="purchase-card-head"><b>${esc(x.id)}</b><span class="purchase-tag ${uncertain||x.blocked?'hold':completed?'done':''}">${esc(label(x))}</span></div><div class="purchase-metrics"><div><small>Approved supplier ceiling</small><strong>${usd(x.approved_supplier_cents)}</strong></div><div><small>Test customer quote</small><strong>${usd((x.merchandise_cents||0)+(x.shipping_cents||0)+(x.other_cents||0)+(x.courier_cents||0))}</strong></div></div><p><b>Ship to Atlas Hub</b> · ${esc(x.hub_postal||'Unconfirmed')}</p><p class="purchase-address">${esc(x.hub_address||'No saved address')}</p>${x.blocked?`<p class="purchase-alert">${esc(x.blocked)}</p>`:''}
 ${completed?`<p class="purchase-help">Test reference: ${esc(x.test_reference||x.purchase_ref||'—')} · Recorded supplier total ${usd(x.actual_supplier_cents)}. No actual purchase was placed by Atlas.</p>`:canStart?`<button class="pill" onclick="beginAssisted(${i})">Prepare test checkout</button>`:''}
 ${active&&!x.blocked?cartLinks(x):''}
 ${uncertain?`<p class="purchase-alert">Do not add items or attempt another checkout. Review Amazon order history and reconcile the original attempt first.</p><a class="pill ghost" target="_blank" rel="noopener noreferrer" href="https://www.amazon.com/gp/your-account/order-history">Review Amazon orders ↗</a>`:''}
 ${(active||uncertain)&&!x.blocked?`<form class="form purchase-record" onsubmit="completeAssisted(event,${i})"><h3>Record simulated purchase</h3><label>Final supplier total (USD)<input name="total" type="number" step=".01" min=".01" max="${x.approved_supplier_cents/100}" required></label><label>Unique test reference<input name="reference" type="text" required maxlength="70" placeholder="TEST-ORDER-1234" pattern="TEST-[A-Za-z0-9-]{4,65}"></label><label class="bulk-confirm"><input type="checkbox" name="checked" required> I checked exact ASINs, quantities, approved supplier total, San Andrés hub and duplicate-order risk.</label><label class="bulk-confirm"><input type="checkbox" name="test_only" required> This is a simulated purchase record, not a real Amazon order or actual customer payment.</label>${uncertain?`<label class="bulk-confirm"><input type="checkbox" name="reconciled" required> I checked the earlier attempt and am recording its outcome, not retrying a purchase.</label>`:''}<button class="pill">Record test purchase</button></form>`:''}
 ${active||uncertain?`<div class="purchase-links">${active?`<button class="pill ghost" onclick="markAssistedUncertain(${i})">Checkout uncertain</button>`:''}<button class="pill ghost" onclick="releaseAssisted(${i})">Release handoff — no order</button></div>`:''}</article>`;
}
function render(){const count=queue.filter(x=>x.status==='payment_verified');$('#purchase-ready').textContent=count.filter(x=>!x.blocked&&(!x.desk_state||x.desk_state==='released')).length;$('#purchase-review').textContent=count.filter(x=>x.blocked||['in_review','uncertain'].includes(x.desk_state)).length;$('#purchase-done').textContent=queue.filter(x=>x.desk_state==='completed').length;$('#purchase-queue').innerHTML=queue.map(card).join('')||'<p>No verified test payments yet. Use the verification queue to issue a test quote, accept it in the customer app, then verify the test payment.</p>'}
window.loadProcurement=async()=>{const c=session(),seq=++loadSeq;try{let r=await api('procurement');if(!current(c)||seq!==loadSeq)return;queue=r.orders;render();}catch(e){if(current(c)&&seq===loadSeq)$('#purchase-desk-status').textContent=e.message}};
window.clearProcurement=()=>{epoch++;loadSeq++;busy=false;queue=[];render();$('#purchase-desk-status').textContent=''};
async function action(path,i,extra={}){if(busy||!queue[i])return;busy=true;const c=session();let x=queue[i],el=$('#purchase-desk-status'),controls=[...$('#purchase-queue').querySelectorAll('button')];controls.forEach(x=>x.disabled=true);try{await api('procurement/'+path,{id:x.id,version:x.version,...extra});if(current(c)){await refresh();if(current(c))el.textContent=path==='complete'?'Saved simulated purchase. Atlas did not place an Amazon order.':'Handoff updated.'}}catch(e){if(current(c)){el.textContent=e.message;await window.loadProcurement()}}finally{if(current(c)){controls.forEach(x=>x.disabled=false);busy=false}}}
window.beginAssisted=i=>{if(confirm('Start a TEST handoff? This does not place an Amazon order. Review your Amazon cart before preparing items.'))action('begin',i,{confirmed:true})};
window.markAssistedUncertain=i=>{if(confirm('Lock this handoff until Amazon order history has been reconciled?'))action('uncertain',i)};
window.releaseAssisted=i=>{if(confirm('Have you checked Amazon order history and verified NO order was submitted? Clean or isolate any prepared cart items before trying again.'))action('release',i,{confirmed:true})};
window.completeAssisted=(e,i)=>{e.preventDefault();const d=new FormData(e.target);action('complete',i,{supplier_cents:cents(d.get('total')),reference:d.get('reference'),checked:d.get('checked')==='on',test_only:d.get('test_only')==='on',reconciled:d.get('reconciled')==='on'})};
$('#purchase-desk-refresh').onclick=()=>window.loadProcurement();
})();

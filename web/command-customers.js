'use strict';
// Existing Atlas Plus API, using the same in-memory admin session as the command center.
(() => {
 let data=null,busy=false,epoch=0;
 const form=$('#cc-plus-offer'),redeem=$('#cc-plus-redeem'),out=$('#cc-plus-status'),refreshBtn=$('#cc-plus-refresh');
 const say=x=>out.textContent=x;
 function valid(e,t,g){return e===epoch&&t===secret&&!!secret&&g===adminSessionGeneration}
 function clear(){epoch++;data=null;busy=false;$('#cc-plus-data').hidden=true;form.reset();redeem.reset();for(const x of ['members','freight','codes','orders'])$('#cc-plus-'+x).replaceChildren();$('#cc-plus-month').textContent='';refreshBtn.disabled=false;say('Load the customer dashboard to continue.')}
 $('#logout').addEventListener('click',clear);$('#login').addEventListener('submit',clear);
 function render(d){
  $('#cc-plus-month').textContent='Offer month: '+d.month+' (Bogotá)';
  if(d.offer){for(const k of ['description','eligible_skus','discount_percent','max_cop'])form.elements[k].value=d.offer[k];form.elements.enabled.checked=!!d.offer.enabled}else form.reset();
  $('#cc-plus-members').innerHTML=d.members.map(x=>`<article><b>${esc(x.email)}</b><p>${x.membership_active?'Atlas Plus · test active':'Standard / inactive'} ${esc(x.member_since||'')}</p></article>`).join('')||'<p>No accounts yet.</p>';
  $('#cc-plus-freight').innerHTML=d.freight.map((x,i)=>`<article><b>${x.priority?'PLUS PRIORITY · ':''}${esc(x.status)} · ${esc(x.email)}</b><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(x.details)}</p><small>${esc(x.id)} · ${esc(x.created_at)}</small>${x.status==='closed'?'':`<div class="purchase-links">${['reviewed','waitlisted','closed'].map(s=>`<button type="button" data-cc-freight-index="${i}" data-cc-freight-state="${s}" class="pill ghost">${({reviewed:'Mark reviewed',waitlisted:'Waitlist',closed:'Close'})[s]}</button>`).join('')}</div>`}</article>`).join('')||'<p>No freight requests.</p>';
  $('#cc-plus-codes').innerHTML=d.codes.map(x=>`<article><b>${esc(x.code)}</b><p>${esc(x.email)} · ${x.used_at?'Used: '+esc(x.used_sku):x.membership_active?'Available (test)':'Inactive'}</p></article>`).join('')||'<p>No codes issued.</p>';
  $('#cc-plus-orders').innerHTML=d.orders.map(x=>{let a=null;try{a=JSON.parse(x.delivery_snapshot)}catch{}return `<article><b>${esc(x.order_id)} · ${esc(x.status)}</b><p>${esc(x.email)}</p><p>${a?esc([a.label,a.recipient,a.phone,a.address,a.neighborhood].join(' · ')):'No saved local address selected.'}</p></article>`}).join('')||'<p>No linked requests.</p>';
  $('#cc-plus-data').hidden=false;
 }
 async function perform(operation){
  if(busy||!secret)return;busy=true;const t=secret,g=adminSessionGeneration,e=epoch;refreshBtn.disabled=true;
  try{
   const notice=operation?await operation():null;
   if(!valid(e,t,g))return;
   const d=await api('plus/overview');if(!valid(e,t,g))return;data=d;render(d);say(notice||'Customer dashboard ready.')
  }catch(err){if(valid(e,t,g))say('Unable to complete: '+err.message)}
  finally{if(valid(e,t,g)){busy=false;refreshBtn.disabled=false}}
 }
 window.loadCommandCustomers=()=>{if(!data&&!busy){say('Loading customers…');return perform()}}
 refreshBtn.addEventListener('click',()=>perform());
 form.addEventListener('submit',e=>{e.preventDefault();const d=new FormData(e.target);perform(async()=>{await api('plus/offer',{description:d.get('description'),eligible_skus:d.get('eligible_skus'),discount_percent:Number(d.get('discount_percent')),max_cop:Number(d.get('max_cop')),enabled:d.has('enabled')});return 'Monthly test offer saved.'})});
 redeem.addEventListener('submit',e=>{e.preventDefault();const d=new FormData(e.target),epochAt=epoch,tokenAt=secret,g=adminSessionGeneration;perform(async()=>{const r=await api('plus/redeem',{code:d.get('code'),sku:d.get('sku'),test_ack:d.has('test_ack')});if(valid(epochAt,tokenAt,g))redeem.reset();return 'Test redemption recorded. '+r.discount_percent+'% up to COP '+r.max_cop+'. No monetary adjustment.'})});
 $('#cc-plus-freight').addEventListener('click',e=>{const b=e.target.closest('[data-cc-freight-index]');if(!b||!data)return;const row=data.freight[Number(b.dataset.ccFreightIndex)],next=b.dataset.ccFreightState;if(!row||!['reviewed','waitlisted','closed'].includes(next))return;perform(async()=>{await api('plus/freight',{id:row.id,status:next});return 'Freight request updated. No space booked.'})});
})();

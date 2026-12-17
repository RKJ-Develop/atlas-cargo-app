'use strict';
(() => {
 const U=window.AtlasContainerUI,E=U.esc, L=(l,es,en)=>U.e(es,en,l);
 const money=(n,c,l='en')=>{const p=c==='USD'?2:0;return new Intl.NumberFormat(l==='es'?'es-CO':'en-US',{style:'currency',currency:c,minimumFractionDigits:p,maximumFractionDigits:p,currencyDisplay:'code'}).format(n/(p?100:1))};
 const toInput=(n,c)=>n==null?'':c==='USD'?(n/100).toFixed(2):String(n);
 function toMinor(value,c){
  const s=String(value??'').trim(),pattern=c==='USD'?/^\d{1,10}(?:\.\d{1,2})?$/:/^\d{1,10}$/;
  if(!pattern.test(s))throw Error('Enter a valid amount in the selected currency (COP whole pesos or USD with up to 2 decimals).');
  const [whole,fraction='']=s.split('.'),n=c==='USD'?Number(whole)*100+Number(fraction.padEnd(2,'0')):Number(whole);
  if(!Number.isSafeInteger(n))throw Error('Invalid amount');return n;
 }
 const dateTime=(v,l='en')=>{const d=new Date(v);return v&&Number.isFinite(d.getTime())?new Intl.DateTimeFormat(l==='es'?'es-CO':'en-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}).format(d):'—'};
 const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 function state(b,l='en'){
  if(b?.status==='released')return L(l,'Espacio liberado','Space released');
  const q=b?.quote;
  if(b?.status==='confirmed')return q?.status==='verified'?L(l,'Reserva confirmada','Reservation confirmed'):L(l,'Confirmación anterior','Legacy confirmation');
  if(!q)return L(l,'En espera de cotización','Needs quote');
  if(q.expired)return L(l,'Cotización vencida','Quote expired');
  return ({offered:L(l,'Cotización disponible','Quote awaiting acceptance'),accepted:L(l,'Aceptada · pago de prueba pendiente','Accepted · awaiting test payment'),declined:L(l,'Cotización rechazada','Quote declined'),payment_submitted:L(l,'Pago de prueba en revisión','Test payment awaiting review'),verified:L(l,'Prueba verificada','Test payment verified'),superseded:L(l,'Reemplazada','Superseded'),void:L(l,'Anulada','Voided')})[q.status]||q.status
 }
 function price(q,l){
  if(!q)return '';
  return `<div class="fq-price"><div class="fq-price-line"><span>${L(l,'Flete','Freight')}</span><b>${E(money(q.freight_minor,q.currency,l))}</b></div><div class="fq-price-line"><span>${L(l,'Manejo / entrega local','Handling / local delivery')}</span><b>${E(money(q.handling_minor,q.currency,l))}</b></div>${q.discount_minor?`<div class="fq-price-line"><span>${L(l,'Descuento','Discount')}</span><b>− ${E(money(q.discount_minor,q.currency,l))}</b></div>`:''}<div class="fq-total"><span>${L(l,'Total cotizado','Quoted total')}</span><strong>${E(money(q.total_minor,q.currency,l))}</strong></div></div><dl class="fq-meta"><dt>${L(l,'Válida hasta (Colombia)','Valid through (Colombia)')}</dt><dd>${E(q.valid_until)}</dd><dt>${L(l,'Emitida','Issued')}</dt><dd>${E(dateTime(q.issued_at,l))}</dd>${q.accepted_at?`<dt>${L(l,'Aceptada','Accepted')}</dt><dd>${E(dateTime(q.accepted_at,l))}</dd>`:''}${q.test_reference?`<dt>${L(l,'Referencia de prueba','Test reference')}</dt><dd>${E(q.test_reference)}</dd>`:''}${q.verified_at?`<dt>${L(l,'Verificada (prueba)','Verified (test)')}</dt><dd>${E(dateTime(q.verified_at,l))}</dd>`:''}</dl><p class="fq-terms"><b>${L(l,'Alcance y condiciones','Scope and terms')}</b><span>${E(q.terms)}</span></p>`
 }
 function managerPanel(b,s,draft={}){
  const q=b.quote,actionOpen=s.quote_actions_open&&b.status==='pending',canIssue=actionOpen&&(!q||['offered','declined','superseded','void'].includes(q.status)),c=draft.currency||q?.currency||'COP',maxDate=new Date(Date.parse(s.departure+'T12:00:00Z')-86400000).toISOString().slice(0,10);
  const val=(key,fallback)=>E(draft[key]??fallback??'');
  return `<section class="fq-card"><div class="fm-heading"><h3>Freight quote</h3><span class="fq-status">${E(state(b))}</span></div>
  ${q?.expired?'<p class="fm-muted">Expired quote. Issue a new quote or release the held space.</p>':''}
  ${q?price(q,'en'):'<p class="fm-muted">Review the declared cargo and enter the complete price. The customer will be notified.</p>'}
  ${canIssue?`<form id="fm-quote-form" class="fm-form" data-booking-id="${E(b.id)}" data-previous="${E(q?.id||'')}"><label>Currency<select name="currency"><option value="COP" ${c==='COP'?'selected':''}>COP · Colombian pesos</option><option value="USD" ${c==='USD'?'selected':''}>USD · US dollars</option></select></label><p class="fm-muted">Enter whole COP pesos or USD amounts with up to two decimal places. Currency changes do not convert prices.</p><div class="fm-fields"><label>Freight<input name="freight" inputmode="decimal" required value="${val('freight',toInput(q?.freight_minor,c))}"></label><label>Handling / local delivery<input name="handling" inputmode="decimal" required value="${val('handling',q?toInput(q.handling_minor,c):'0')}"></label><label>Discount<input name="discount" inputmode="decimal" required value="${val('discount',q?toInput(q.discount_minor,c):'0')}"></label><label>Valid through<input name="valid_until" type="date" min="${E(today())}" max="${E(maxDate)}" required value="${val('valid_until',q&&q.valid_until>=today()?q.valid_until:maxDate)}"></label></div><div class="fq-total"><span>Total</span><strong id="fq-live-total">—</strong></div><label>Scope, service and conditions<textarea name="terms" maxlength="1000" required placeholder="What is included, pickup or delivery, exclusions and restrictions">${val('terms',q?.terms)}</textarea></label><label class="fm-check"><input name="fit_ack" type="checkbox" required ${draft.fit_ack?'checked':''}> I reviewed actual cargo dimensions, payload and permitted cargo.</label><label class="fm-check"><input name="price_ack" type="checkbox" required ${draft.price_ack?'checked':''}> This is the complete quoted amount and explains what is included.</label><button type="submit" class="fm-btn primary">${q?'Issue revised quote':'Send quote to customer'}</button></form>`:''}
  ${actionOpen&&q?.status==='payment_submitted'?`<form class="fm-form fq-verify" id="fm-verify-form" data-booking-id="${E(b.id)}" data-quote-id="${E(q.id)}"><p class="fm-muted">The customer submitted a simulated payment. No funds were transferred.</p><label class="fm-check"><input type="checkbox" name="test_ack" required> I reviewed the simulated reference and quoted amount.</label><label class="fm-check"><input type="checkbox" name="fit_ack" required> Confirm actual cargo fit and handling requirements.</label><button type="submit" class="fm-btn primary">Verify test payment &amp; confirm booking</button></form><form class="fm-form fq-verify" id="fm-reject-form" data-booking-id="${E(b.id)}" data-quote-id="${E(q.id)}"><label>Reason to reject test payment<input name="note" minlength="3" maxlength="300" required placeholder="Explain what needs to be corrected"></label><button class="fm-btn" type="submit">Request another test submission</button></form>`:''}
  ${q?.status==='accepted'&&q.review_note?`<p class="fm-muted">Review note: ${E(q.review_note)}</p>`:''}
  ${q?.status==='verified'?'<p class="fm-muted">Simulated payment verified. Booking confirmed; no funds were collected.</p>':''}
  <p class="fm-status" id="fm-quote-status" role="status"></p></section>`
 }
 function customerPanel(b,s,l){
  const q=b.quote,open=s.quote_actions_open&&b.status==='pending';
  const action=(cmd,es,en,primary=false)=>`<button type="button" class="fm-btn ${primary?'primary':''}" data-fmc="${cmd}" data-quote-id="${E(q?.id||'')}">${L(l,es,en)}</button>`;
  return `<section class="fq-card"><div class="fm-heading"><h3>${L(l,'Cotización y reserva','Quote & booking')}</h3><span class="fq-status">${E(state(b,l))}</span></div>
  <ol class="fq-steps"><li data-done="true">${L(l,'Espacio retenido','Space held')}</li><li data-done="${!!q}">${L(l,'Cotización','Quote')}</li><li data-done="${!!q?.accepted_at}">${L(l,'Aceptación','Accepted')}</li><li data-done="${q?.status==='verified'}">${L(l,'Confirmación','Confirmed')}</li></ol>
  ${q?price(q,l):b.status==='confirmed'?'<p class="fm-muted">'+L(l,'Reserva confirmada antes del nuevo flujo de cotización.','Reservation confirmed before the new quote workflow.')+'</p>':'<p class="fm-muted">'+L(l,'Atlas revisará tu carga y enviará la cotización aquí.','Atlas will review your cargo and send the quote here.')+'</p>'}
  ${q?.expired?`<p class="fm-muted">${L(l,'La cotización venció. Solicita una nueva a Atlas; tu espacio sigue retenido hasta ser liberado.','The quote expired. Ask Atlas for a new quote; your space remains held until released.')}</p>`:''}
  ${open&&q?.status==='offered'&&!q.expired?`<div class="fm-actions">${action('accept-quote','Aceptar cotización','Accept quote',true)}${action('decline-quote','Rechazar','Decline')}</div>`:''}
  ${open&&q?.status==='accepted'?`<p class="fm-muted">${L(l,'Solo prueba: no envíes dinero. Simula un pago para que Atlas lo revise.','Test only: do not send money. Simulate a payment for Atlas to review.')}</p>${q.review_note?`<p class="fm-muted">${E(q.review_note)}</p>`:''}<div class="fm-actions">${action('submit-test-payment','Simular pago','Simulate payment',true)}</div>`:''}
  ${q?.status==='payment_submitted'?`<p class="fm-muted">${L(l,'Atlas debe revisar tu pago simulado antes de confirmar el espacio.','Atlas must review your simulated payment before confirming the space.')}</p>`:''}
  ${q?.status==='verified'?`<p class="fm-muted">${L(l,'Prueba verificada. No se cobraron fondos.','Test verified. No funds were collected.')}</p>`:''}
  <p class="fm-status" id="fm-quote-status" role="status"></p></section>`
 }
 function quotePayload(f){const d=new FormData(f),c=d.get('currency');return {booking_id:f.dataset.bookingId,previous_quote_id:f.dataset.previous||null,currency:c,freight_minor:toMinor(d.get('freight'),c),handling_minor:toMinor(d.get('handling'),c),discount_minor:toMinor(d.get('discount'),c),valid_until:d.get('valid_until'),terms:d.get('terms'),fit_ack:d.has('fit_ack'),price_ack:d.has('price_ack')}}
 function liveTotal(f){if(!f)return;const out=f.querySelector('#fq-live-total');if(!out)return;try{const b=quotePayload(f),n=b.freight_minor+b.handling_minor-b.discount_minor;out.textContent=n>0?money(n,b.currency):'Invalid total'}catch{out.textContent='—'}}
 window.AtlasFreightQuote={state,money,toMinor,price,managerPanel,customerPanel,quotePayload,liveTotal};
})();

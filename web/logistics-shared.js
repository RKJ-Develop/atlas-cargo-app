'use strict';
(() => {
 const E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const labels={expected:['Etiqueta creada','Label created'],origin_received:['Recibido en origen','Origin received'],loaded:['Cargado al contenedor','Loaded'],in_transit:['En tránsito','In transit'],hub_received:['Recibido en San Andrés','Hub received'],inspected:['Inspeccionado','Inspected'],ready_pickup:['Listo para recoger','Ready for pickup'],courier_assigned:['Mensajero asignado','Courier assigned'],out_for_delivery:['En reparto','Out for delivery'],delivered:['Entregado','Delivered'],void:['Etiqueta anulada','Label voided'],hold:['En revisión','Exception hold']};
 const label=(state,l='en')=>labels[state]?.[l==='es'?0:1]||state;
 const date=(v,l='en')=>{const d=new Date(v);return v&&Number.isFinite(d.getTime())?new Intl.DateTimeFormat(l==='es'?'es-CO':'en-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}).format(d):'—'};
 const weight=v=>v==null?'—':(v/1000).toLocaleString('en-US',{maximumFractionDigits:3})+' kg';
 const steps=u=>[... (u.source_kind==='freight'?['expected','origin_received','loaded','in_transit']:['expected']),'hub_received','inspected',...(u.delivery_mode==='pickup'?['ready_pickup']:['courier_assigned','out_for_delivery']),'delivered'];
 const badge=(u,l='en')=>`<span class="lg-badge" data-state="${E(u.hold?'hold':u.state)}">${E(label(u.hold?'hold':u.state,l))}</span>`;
 const actions=u=>{
  if(['delivered','void'].includes(u.state))return [];
  if(u.hold)return ['resolve',...(['origin_received','hub_received'].includes(u.state)?['reweigh']:[]),...(u.state==='expected'?['void']:[])];
  let a=[];
  if(u.state==='expected')a=['receive','void'];
  if(u.state==='origin_received')a=['load','reweigh'];
  if(u.state==='in_transit'&&u.shipment_status==='arrived')a=['receive'];
  if(u.state==='hub_received')a=['inspect','reweigh'];
  if(u.state==='inspected')a=[u.delivery_mode==='pickup'?'pickup':'assign'];
  if(u.state==='courier_assigned')a=['dispatch'];
  if(['out_for_delivery','ready_pickup'].includes(u.state))a=['deliver'];
  return [...a,'hold']
 };
 const progress=(u,l='en')=>{const p=steps(u),i=p.indexOf(u.state);return `<div class="lg-progress" aria-label="${E(l==='es'?'Progreso':'Progress')}">${p.map((s,j)=>`<span data-done="${j<=i}" title="${E(label(s,l))}"></span>`).join('')}</div>`};
 const timeline=(events,l='en',admin=false)=>`<ol class="lg-timeline">${(events||[]).map(e=>`<li><div><b>${E(label(e.hold?'hold':e.state,l))}</b><time>${E(date(e.occurred_at,l))}</time></div>${admin&&e.note?`<p>${E(e.note)}</p>`:''}${admin&&e.weight_g?`<small>${weight(e.weight_g)} · ${E(e.condition||'')}</small>`:''}</li>`).join('')}</ol>`;
 window.AtlasCargoUI={E,label,date,weight,steps,badge,actions,progress,timeline};
})();

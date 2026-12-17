'use strict';
(() => {
 const U=AtlasContainerUI,E=U.esc;
 let list=[],data=null,selectedId='',member='',plus=false,selection=[],anchor=null,draft={},loading=false,error='',epoch=0,owner=null,lastCheck=0;
 const root=()=>document.getElementById('fm-customer-root'),ok=(g,id)=>g===epoch&&customer?.id===id&&page==='freightmap'&&root();
 const L=(es,en)=>U.e(es,en,lang);
 function reset(){epoch++;list=[];data=null;selectedId='';member='';plus=false;selection=[];anchor=null;draft={};loading=false;error='';owner=null;lastCheck=0}
 function view(){return title('Reserva tu espacio','Reserve your space','Elige un contenedor y tu espacio de carga.','Choose a container and your cargo space.')+(!customer?authForm():'<section id="fm-customer-root" class="fm-shell"></section>')}
 function capture(){const f=document.getElementById('fm-customer-form');if(f)draft=Object.fromEntries(new FormData(f))}
 const isActive=d=>['pending','confirmed'].includes(d?.my_booking?.status);
 function render(){
  const el=root();if(!el||!customer)return;
  const d=data,s=d?.shipment;
  const mapPosition=U.captureView(el);
  el.innerHTML=`<section class="fm-panel"><div class="fm-heading"><div><h3>${L('Salidas disponibles','Available sailings')}</h3><p class="fm-muted">${L('Tu número Atlas','Your Atlas number')}: <strong>${E(member||'…')}</strong> · ${plus?'Atlas Plus':L('Estándar','Standard')}</p></div><button type="button" class="fm-btn" data-fmc="refresh">${L('Actualizar','Refresh')}</button></div><div class="fm-select"><select id="fm-customer-shipment" aria-label="${L('Seleccionar salida','Select a sailing')}"><option value="">${L('Seleccionar contenedor','Select a container')}</option>${list.map(x=>`<option value="${E(x.id)}" ${selectedId===x.id?'selected':''}>${E(x.origin)} → ${E(x.destination)} · ${E(x.departure)} · ${E(x.label)}</option>`).join('')}</select></div><p class="fm-status" role="status" id="fm-customer-status">${E(error||(!list.length&&!loading?L('Aún no hay contenedores publicados.','No containers published yet.') :loading?L('Cargando…','Loading…'):''))}</p></section>
  ${!d?'':`<div class="fm-layout"><section class="fm-panel"><div class="fm-heading"><div><h2>${E(s.label)}</h2><p>${E(s.origin)} → ${E(s.destination)}</p><p class="fm-muted">${L('Salida','Departure')}: ${E(s.departure)} · ETA: ${E(s.eta)}</p></div><span class="fm-badge">${E(U.status(s.status,lang))}</span></div><div id="fm-customer-map">${U.map(d,selection,false,lang)}</div><p class="fm-muted">${L('Los espacios ocupados no muestran datos ni números de cuenta de otros clientes.','Taken spaces never show other customers’ identities or member numbers.')}</p></section><section class="fm-panel"><h3>${isActive(d)?L('Mi reserva','My reservation'):L('Selecciona tu espacio','Choose your space')}</h3>${isActive(d)?`<div class="fm-booking"><span class="fm-badge">${E(U.status(d.my_booking.status,lang))}</span><p><strong>${E(member)}</strong></p><p>${E(JSON.parse(d.my_booking.cells).map(c=>U.cell(c,s.cols)).join(', '))}</p><p class="fm-muted">${E(d.my_booking.description)} · ${d.my_booking.weight_kg} kg</p><p class="fm-muted">${L('Reserva de prueba. Atlas revisará el espacio físico, peso, restricciones y cotización. No es un pago ni garantía de salida.','Test reservation. Atlas will review actual fit, weight, restrictions and quote. No payment or guaranteed sailing.')}</p>${d.my_booking.status==='pending'&&['open','closed'].includes(s.status)?`<button class="fm-btn" type="button" data-fmc="release">${L('Liberar mi espacio','Release my space')}</button>`:''}</div>`:s.bookings_open?`<p class="fm-muted">${L('Toca un espacio disponible. Para carga más grande, toca la esquina opuesta para formar un rectángulo.','Tap an available space. For larger freight, tap the opposite corner to select a rectangle.')}</p><strong id="fm-selected-count">${selection.length} ${L('espacios seleccionados','spaces selected')}</strong><div class="fm-actions"><button type="button" class="fm-btn" data-fmc="clear">${L('Limpiar selección','Clear selection')}</button></div><form class="fm-form" id="fm-customer-form">${U.formFields(lang,draft)}<p class="fm-muted">${L('El espacio se retiene al enviar la solicitud; el operador debe confirmar las dimensiones, el peso y la tarifa. Sin pagos en esta alfa.','Your selected space is held when you submit. Atlas must confirm dimensions, weight and pricing. No payments in this alpha.')}</p><button class="fm-btn primary" ${!selection.length||loading?'disabled':''}>${L('Reservar espacio','Hold my space')}</button></form>`:`<p class="fm-muted">${L('La reserva de espacio está cerrada.','Space booking is closed.')}</p>`}${d.my_booking?.status==='released'?'<p class="fm-muted">'+L('Tu reserva anterior fue liberada.','Your previous reservation was released.')+'</p>':''}</section></div>`}
  <div class="fm-panel"><h3>${L('¿Necesitas espacio especial?','Need special cargo space?')}</h3><p class="fm-muted">${L('Envía una solicitud de cotización para carga sobredimensionada o especial.','Request a quote for oversized or special cargo.')}</p><button type="button" class="fm-btn" data-fmc="request">${L('Solicitar cotización','Request a quote')}</button></div>`;
  U.restoreView(el,mapPosition);
  if(loading){const b=el.querySelector('[data-fmc=refresh]');if(b)b.disabled=true}
 }
 function status(text){error=text;const n=document.getElementById('fm-customer-status');if(n)n.textContent=text}
 function updateSelection(){if(!root())return;for(const b of root().querySelectorAll('[data-cell]'))b.setAttribute('aria-pressed',String(selection.includes(Number(b.dataset.cell))));const x=document.getElementById('fm-selected-count');if(x)x.textContent=selection.length+' '+L('espacios seleccionados','spaces selected');const submit=document.querySelector('#fm-customer-form button');if(submit)submit.disabled=!selection.length||loading}
 function wire(){const el=root();if(!el||el.dataset.bound)return;el.dataset.bound='1';
  el.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||loading)return;
   if(b.hasAttribute('data-cell')&&data){const n=Number(b.dataset.cell);let next;if(anchor===null||selection.length>1||selection[0]===n){anchor=n;next=[n]}else{next=U.rectangle(anchor,n,data.shipment.cols);anchor=null}
    if(next.length>24||next.some(c=>!data.slots.some(x=>x.cell===c&&x.state==='available'))){selection=[];anchor=null;updateSelection();status(L('El rectángulo incluye espacios ocupados o restringidos.','The rectangle contains taken or restricted spaces.'));return}
    selection=next;updateSelection();status('');return
   }
   const a=b.dataset.fmc;if(a==='refresh')refresh(true);if(a==='clear'){selection=[];anchor=null;updateSelection();status('')}
   if(a==='release'&&data?.my_booking&&confirm(L('¿Liberar tu espacio?','Release your space?')))mutate('release',{booking_id:data.my_booking.id});
   if(a==='request')go('freightrequest')
  });
  el.addEventListener('change',e=>{if(e.target.id==='fm-customer-shipment'){selectedId=e.target.value;data=null;selection=[];anchor=null;draft={};error='';epoch++;loading=false;render();refresh(true)}});
  el.addEventListener('input',e=>{if(e.target.closest('#fm-customer-form'))capture()});
  el.addEventListener('submit',e=>{if(e.target.id!=='fm-customer-form')return;e.preventDefault();if(!selection.length||loading)return;const f=new FormData(e.target);if(confirm(L('Retener los espacios elegidos para revisión de Atlas. No se realizará ningún cobro. ¿Continuar?','Hold the selected spaces for Atlas review. No charge will be made. Continue?')))mutate('claim',{...U.cargo(f),cells:selection})})
 }
 async function refresh(force=false){
  if(!customer||page!=='freightmap'||!root()||loading||document.hidden||(!force&&Date.now()-lastCheck<12000))return;
  capture();const g=epoch,id=customer.id;loading=true;lastCheck=Date.now();
  if(force)status(L('Actualizando…','Refreshing…'));
  try{const r=await marketAPI('customer/container/shipments');if(!ok(g,id))return;const old=JSON.stringify([list,data,member,plus]);list=r.shipments;member=r.member_no;plus=r.plus;
   if(!selectedId&&list.length===1)selectedId=list[0].id;if(selectedId&&!list.some(x=>x.id===selectedId)){selectedId='';data=null;selection=[];anchor=null}
   if(selectedId){const d=await marketAPI('customer/container/map?id='+encodeURIComponent(selectedId));if(!ok(g,id))return;data=d;const lost=selection.some(c=>!d.slots.some(x=>x.cell===c&&x.state==='available'));if(lost){selection=[];anchor=null;error=L('Un espacio seleccionado cambió. Selecciona nuevamente.','A selected space changed. Please select again.')}else error='';if(isActive(d)){selection=[];anchor=null}}
   loading=false;if(force||old!==JSON.stringify([list,data,member,plus]))render();else if(!error)status('');
  }catch(e){if(ok(g,id)){if(e.status===401){reset();setCustomer(null);window.render?.();return}status(L('No se pudo actualizar. Intenta de nuevo.','Could not refresh. Try again.')+' '+e.message)}}finally{if(g===epoch){loading=false;updateSelection();const b=root()?.querySelector('[data-fmc=refresh]');if(b)b.disabled=false}}
 }
 async function mutate(route,payload){if(loading||!selectedId||!customer)return;capture();const g=epoch,id=customer.id;loading=true;updateSelection();status(L('Confirmando espacio…','Checking space…'));
  try{const d=await marketAPI('customer/container/'+route,{shipment_id:selectedId,...payload});if(!ok(g,id))return;data=d;selection=[];anchor=null;draft={};error=route==='claim'?L('Espacio retenido para revisión de Atlas.','Space held for Atlas review.'):L('Espacio liberado.','Space released.');loading=false;render();loadNotices(true)}
  catch(e){if(ok(g,id)){loading=false;await refresh(true);if(ok(g,id))status((e.status===409?L('El espacio cambió o no está disponible. ','Space changed or unavailable. '):'')+e.message)}}finally{if(g===epoch){loading=false;updateSelection()}}
 }
 function mount(){if(!root()||!customer)return;if(owner!==customer.id){reset();owner=customer.id}wire();render();refresh(!lastCheck)}
 function openShipment(id){if(owner!==customer?.id){reset();owner=customer?.id||null}epoch++;loading=false;selectedId=id;data=null;selection=[];anchor=null;draft={};lastCheck=0}
 window.AtlasFreight={view,mount,reset,openShipment,refresh};
 setInterval(()=>{if(typeof page!=='undefined'&&page==='freightmap')refresh()},12000);
})();

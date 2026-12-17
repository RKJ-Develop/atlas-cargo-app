'use strict';
(() => {
 const U=window.AtlasCargoUI,E=U.E;
 let owner=null,epoch=0,units=[],loaded=false,selected='',error='';
 function reset(){++epoch;owner=null;units=[];loaded=false;selected='';error=''}
 function openCode(code){selected=code}
 function view(){return title('Mi carga','My cargo','Consulta las novedades registradas por Atlas.','Follow updates recorded by Atlas.')+(!customer?authForm():`<section class="lg-shell lg-customer"><div class="lg-links"><button class="lg-btn" onclick="go('orders')">${t('Pedidos Market','Market orders')}</button><button class="lg-btn" onclick="go('freightmap')">${t('Mis reservas Freight','My freight reservations')}</button><button class="lg-btn" onclick="AtlasLogistics.refresh()">${t('Actualizar','Refresh')}</button></div><div id="lg-customer-list" aria-live="polite"></div></section>`)}
 function draw(){
  const root=document.getElementById('lg-customer-list');if(!root||page!=='track'||!customer)return;
  if(error){root.innerHTML=`<p class="lg-alert">${E(t('No se pudo consultar la carga. Intenta actualizar.','Could not load cargo. Try refreshing.'))}</p>`;return}
  if(!loaded){root.innerHTML=`<p class="lg-empty">${t('Consultando tu carga…','Loading your cargo…')}</p>`;return}
  if(!units.length){root.innerHTML=`<div class="lg-panel lg-empty"><h3>${t('Aún no hay etiquetas','No cargo labels yet')}</h3><p>${t('Cuando Atlas registre tus paquetes, podrás verlos aquí.','Once Atlas registers your parcels, you will see them here.')}</p></div>`;return}
  root.innerHTML=`<div class="lg-customer-grid">${units.map(u=>`<article class="lg-panel lg-customer-card" id="cargo-${E(u.code)}"><div class="lg-header"><div><small>${u.source_kind==='freight'?'FREIGHT':'MARKET'} · ${t('Pieza','Piece')} ${u.piece_no}</small><h3>${E(u.description)}</h3></div>${U.badge(u,lang)}</div><p class="lg-code">${E(u.code)}</p>${U.progress(u,lang)}<div class="lg-meta">${u.shipment_label?E(u.shipment_label)+' · ':''}${u.delivery_mode==='pickup'?t('Recogida en el hub','Hub pickup'):t('Mensajería local','Local courier')}</div><p class="lg-muted">${t('Última actualización','Last update')}: ${E(U.date(u.updated_at,lang))}</p><details ${u.code===selected?'open':''}><summary>${t('Historial de carga','Cargo history')}</summary>${U.timeline(u.events,lang)}</details></article>`).join('')}</div><p class="lg-muted">${t('El rastreo refleja registros del personal; no es ubicación GPS en vivo.','Tracking reflects staff-recorded milestones, not live GPS.')}</p>`;
  if(selected){document.getElementById('cargo-'+selected)?.scrollIntoView({block:'nearest'});selected=''}
 }
 async function refresh(){if(!customer||page!=='track')return;const id=customer.id;if(owner!==id){units=[];loaded=false;error='';owner=id}const seq=++epoch;draw();try{const r=await marketAPI('customer/logistics/list');if(seq!==epoch||customer?.id!==id)return;units=r.units||[];loaded=true;error=''}catch(e){if(seq!==epoch||customer?.id!==id)return;error=e.message;units=[];loaded=false}draw()}
 function mount(){if(!customer)return;draw();refresh()}
 window.AtlasLogistics={view,mount,refresh,reset,openCode};
})();

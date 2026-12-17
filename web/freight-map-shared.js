'use strict';
(() => {
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const cell=(i,cols)=>String.fromCharCode(65+i%cols)+String(Math.floor(i/cols)+1).padStart(2,'0');
 const rectangle=(a,b,cols)=>{const r1=Math.floor(a/cols),r2=Math.floor(b/cols),c1=a%cols,c2=b%cols,out=[];for(let r=Math.min(r1,r2);r<=Math.max(r1,r2);r++)for(let c=Math.min(c1,c2);c<=Math.max(c1,c2);c++)out.push(r*cols+c);return out};
 const e=(es,en,l)=>l==='es'?es:en;
 const states={draft:['Borrador','Draft'],open:['Abierto','Open'],closed:['Cerrado','Closed'],departed:['En tránsito','Departed'],arrived:['Llegó','Arrived'],canceled:['Cancelado','Canceled'],pending:['Pendiente','Pending review'],confirmed:['Confirmado','Confirmed'],released:['Liberado','Released']};
 const status=(x,l)=>e(...(states[x]||[x,x]),l);
 const label=(x,l)=>({available:e('Disponible','Available',l),priority:e('Prioridad Plus','Plus priority',l),taken:e('Ocupado','Taken',l),mine:e('Mi reserva','My reservation',l),blocked:e('No disponible','Blocked',l)})[x]||x;
 // Perspective is entirely CSS; the same real buttons remain in both views.
 const views={admin:'3d',customer:'3d'},last={admin:null,customer:null};
 const occupied=x=>x==='taken'||x==='mine';
 function map(d,selected,admin,l){
  const s=d.shipment,editable=admin?['draft','open','closed'].includes(s.status):s.bookings_open&&!d.my_booking?.status?.match(/^(pending|confirmed)$/);
  const scope=admin?'admin':'customer',id=s.id??'',prior=last[scope];
  const updated=prior?.id===id?prior.states:{};
  last[scope]={id,states:Object.fromEntries(d.slots.map(x=>[x.cell,x.state]))};
  const avail=d.slots.filter(x=>x.state==='available').length,taken=d.slots.filter(x=>['taken','mine'].includes(x.state)).length,blocked=d.slots.filter(x=>x.state==='blocked').length;
  const legend=[['selected',e('Seleccionado','Selected',l)],['free',e('Disponible','Available',l)],['plus','Atlas Plus'],['taken',e('Ocupado','Taken',l)],['blocked',e('Bloqueado','Blocked',l)],...(!admin?[['mine',e('Mi espacio','My space',l)]]:[])];
  return `<div class="fm-metrics"><div class="fm-metric"><strong>${avail}</strong><small>${admin?'Free spaces':e('Disponibles para ti','Available to you',l)}</small></div><div class="fm-metric"><strong>${taken}/${d.slots.length-blocked}</strong><small>${e('Ocupados','Occupied',l)}</small></div><div class="fm-metric"><strong>${d.remaining_kg.toLocaleString(l==='es'?'es-CO':'en-US')} kg</strong><small>${e('Carga restante','Payload left',l)}</small></div></div><div class="fm-progress" aria-label="${taken} ${e('ocupados','occupied',l)}"><span style="width:${Math.round(taken/Math.max(1,d.slots.length-blocked)*100)}%"></span></div><div class="fm-legend">${legend.map(([cls,name])=>`<span><i class="${cls}"></i>${name}</span>`).join('')}</div>
  <div class="fm-mapscene" data-fm-scope="${scope}" data-fm-mode="${views[scope]}" data-fm-shipment="${esc(id)}" data-fm-lang="${l==='es'?'es':'en'}" data-fm-rows="${Number(s.rows)}" data-fm-cols="${Number(s.cols)}" data-fm-width="${Number(s.width_cm)}" data-fm-length="${Number(s.length_cm)}" data-fm-height="${Number(s.height_cm)}">
    <div class="fm-mapbar"><div class="fm-mapname"><b>${e('Vista del contenedor','Container view',l)}</b><span>${esc((s.container_type||'').toUpperCase())}${s.container_type?' · ':''}${s.rows} × ${s.cols}</span></div><div class="fm-viewtabs" role="group" aria-label="${e('Perspectiva','View perspective',l)}"><button type="button" data-fm-view="3d" aria-pressed="${views[scope]==='3d'}">3D</button><button type="button" data-fm-view="top" aria-pressed="${views[scope]==='top'}">${e('Plano','Top',l)}</button></div></div>
    <div class="fm-cad-tools"><div class="fm-cad-axis"><span class="fm-axis-mark">✛</span> ${e('Modelo de carga','Load model',l)}</div><div class="fm-cad-controls"><button type="button" data-fm-orbit="-45" aria-label="${e('Girar izquierda','Rotate left',l)}">↶</button><button type="button" data-fm-orbit="45" aria-label="${e('Girar derecha','Rotate right',l)}">↷</button><button type="button" data-fm-zoom="-0.25" aria-label="${e('Alejar','Zoom out',l)}">−</button><button type="button" data-fm-zoom="0.25" aria-label="${e('Acercar','Zoom in',l)}">+</button></div></div>
    <div class="fm-mapviewport" role="region" aria-label="${e('Mapa desplazable del contenedor','Scrollable container map',l)}" tabindex="0">
      <div class="fm-cad-stage"><canvas class="fm-cad-canvas" aria-label="${e('Modelo interactivo; usa Plano para seleccionar con el teclado','Interactive model; switch to Top for keyboard selection',l)}"></canvas></div>
      <div class="fm-stage" style="--fm-cols:${Number(s.cols)}" data-long="${s.rows>12}">
        <div class="fm-container">
          <div class="fm-end fm-front">${e('Frente','Front',l)}</div>
          <div class="fm-hull"><div class="fm-wall fm-wall-left" aria-hidden="true"></div><div class="fm-wall fm-wall-right" aria-hidden="true"></div><div class="fm-wall fm-wall-front" aria-hidden="true"></div>
          <div class="fm-grid" style="grid-template-columns:repeat(${Number(s.cols)},minmax(44px,1fr))">${d.slots.map(x=>{const enabled=admin&&x.state==='taken'||editable&&(admin?x.state!=='taken':x.state==='available');const code=cell(x.cell,s.cols),tag=x.state==='taken'&&admin&&x.member_no?x.member_no.slice(-4):x.state==='taken'?'×':x.state==='mine'?'✓':x.zone==='plus'?'★':x.zone==='blocked'?'—':'+';
          const arrival=updated[x.cell]&&!occupied(updated[x.cell])&&occupied(x.state);
          return `<button type="button" class="fm-slot${arrival?' fm-arrival':''}" data-cell="${x.cell}" data-zone="${esc(x.zone)}" data-state="${esc(x.state)}" aria-pressed="${selected.includes(x.cell)}" aria-label="${esc(code+' · '+label(x.state,l)+(x.zone==='plus'?' · Plus':'')+(admin&&x.member_no?' · '+x.member_no:''))}" ${enabled?'':'disabled'}><span class="fm-cellno">${code}</span><small>${esc(tag)}</small></button>`}).join('')}</div>
          <div class="fm-door" aria-hidden="true"><i></i><i></i></div></div>
          <div class="fm-end fm-back">${e('Puertas','Doors',l)} <span aria-hidden="true">↓</span></div>
        </div>
      </div>
    </div>
  </div><p class="fm-muted fm-viewhint">${e('Gira o acerca el modelo; toca un espacio para seleccionarlo. Usa Plano para seleccionar con precisión.','Rotate or zoom the model; tap a space to select. Switch to Top for precise selection.',l)}</p><p class="fm-muted">${e('Cada espacio:','Each space: ',l)} ${Math.floor(s.length_cm/s.rows)} × ${Math.floor(s.width_cm/s.cols)} cm · ${e('altura','height',l)} ${s.height_cm} cm. ${e('Plano de asignación, no plan de carga certificado.','Allocation map, not a certified load plan.',l)}</p>`
 }
 function captureView(root){
  const scene=root?.querySelector('.fm-mapscene'),viewport=scene?.querySelector('.fm-mapviewport');
  if(!viewport)return null;
  const focus=document.activeElement,within=scene.contains(focus);
  return {id:scene.dataset.fmShipment,top:viewport.scrollTop,left:viewport.scrollLeft,
   cell:within?focus.dataset.cell:undefined,view:within?focus.dataset.fmView:undefined,viewport:focus===viewport};
 }
 function restoreView(root,state){
  window.AtlasCAD?.mount(root);
  if(!state)return;
  const scene=root?.querySelector('.fm-mapscene'),viewport=scene?.querySelector('.fm-mapviewport');
  if(!viewport||scene.dataset.fmShipment!==state.id)return;
  viewport.scrollTop=state.top;viewport.scrollLeft=state.left;
  const target=state.cell!==undefined?Array.from(scene.querySelectorAll('[data-cell]')).find(b=>b.dataset.cell===state.cell&&!b.disabled):state.view?Array.from(scene.querySelectorAll('[data-fm-view]')).find(b=>b.dataset.fmView===state.view):state.viewport?viewport:null;
  if(target)target.focus({preventScroll:true});
 }
 if(typeof document!=='undefined')document.addEventListener('click',event=>{
  const button=event.target.closest?.('[data-fm-view]'),scene=button?.closest('.fm-mapscene');
  if(!scene||!['3d','top'].includes(button.dataset.fmView))return;
  views[scene.dataset.fmScope]=button.dataset.fmView;
  scene.dataset.fmMode=button.dataset.fmView;
  for(const b of scene.querySelectorAll('[data-fm-view]'))b.setAttribute('aria-pressed',String(b===button));
 });
 function formFields(l,values={}){const val=k=>esc(values[k]??'');return `<label>${e('Descripción de la carga','Cargo description',l)}<textarea name="description" maxlength="500" required placeholder="${e('Ej. cajas de ropa','E.g. clothing boxes',l)}">${val('description')}</textarea></label><div class="fm-fields"><label>${e('Largo (cm)','Length (cm)',l)}<input type="number" name="length_cm" min="1" max="1500" required value="${val('length_cm')}"></label><label>${e('Ancho (cm)','Width (cm)',l)}<input type="number" name="width_cm" min="1" max="1500" required value="${val('width_cm')}"></label><label>${e('Altura (cm)','Height (cm)',l)}<input type="number" name="height_cm" min="1" max="320" required value="${val('height_cm')}"></label><label>${e('Peso total (kg)','Total weight (kg)',l)}<input type="number" name="weight_kg" min="1" max="40000" step="1" required value="${val('weight_kg')}"></label></div>`}
 const cargo=f=>({description:f.get('description'),length_cm:Number(f.get('length_cm')),width_cm:Number(f.get('width_cm')),height_cm:Number(f.get('height_cm')),weight_kg:Number(f.get('weight_kg'))});
 window.AtlasContainerUI={esc,cell,rectangle,map,status,e,formFields,cargo,captureView,restoreView};
})();

'use strict';
(() => {
 const U=AtlasContainerUI, E=U.esc, root=()=>document.getElementById('cc-container-root');
 let shipments=[],data=null,selected=[],selectedId='',busy=false,epoch=0,draft={},createDraft=null;
 const valid=(g,token)=>g===epoch&&token===secret&&!!secret&&!$('#ops').hidden;
 const message=(s)=>{const n=document.getElementById('fm-admin-status');if(n)n.textContent=s};
 function render(){
  if(!root())return;
  const d=data,s=d?.shipment,full=!!s;
  const mapPosition=U.captureView(root());
  root().innerHTML=`<div class="fm-panel"><div class="fm-heading"><div><h2>Shipments & containers</h2><p class="fm-muted">Build the allocation map, reserve Plus cells and manage customer claims.</p></div><button type="button" class="fm-btn" data-fma="refresh">${busy?'Loading…':'Refresh'}</button></div><div class="fm-select"><select id="fm-admin-shipment" aria-label="Select shipment"><option value="">Choose a shipment</option>${shipments.map(x=>`<option value="${E(x.id)}" ${selectedId===x.id?'selected':''}>${E(x.label)} · ${E(x.origin)} → ${E(x.destination)} · ${E(x.status)}</option>`).join('')}</select><button type="button" class="fm-btn primary" data-fma="new">+ Create container</button></div><p class="fm-status" id="fm-admin-status" role="status"></p></div>
  ${createDraft?createForm():''}
  ${!full?'<div class="fm-panel fm-empty">Select a shipment or create a container to begin.</div>':`<div class="fm-layout"><section class="fm-panel"><div class="fm-heading"><div><h2>${E(s.label)}</h2><p>${E(s.origin)} → ${E(s.destination)}</p><p class="fm-muted">Departure: ${E(s.departure)} · ETA: ${E(s.eta)}</p></div><span class="fm-badge">${E(s.status)}</span></div>
  <div id="fm-admin-map">${U.map(d,selected,true,'en')}</div><div class="fm-actions"><button type="button" class="fm-btn" data-fma="select-all">Select all free</button><button type="button" class="fm-btn" data-fma="clear">Clear</button></div><p class="fm-muted" id="fm-admin-selection">${selected.length} selected. Pick cells then assign a zone.</p><div class="fm-actions"><button type="button" class="fm-btn" data-zone="standard" ${!selected.length||busy?'disabled':''}>Standard</button><button type="button" class="fm-btn" data-zone="plus" ${!selected.length||busy?'disabled':''}>★ Plus only</button><button type="button" class="fm-btn" data-zone="blocked" ${!selected.length||busy?'disabled':''}>Block space</button></div>
  <p class="fm-muted">Taken cells show the final 4 characters of the member number privately here. Public maps show only occupancy.</p></section>
  <div class="fm-shell"><section class="fm-panel"><h3>Shipment status</h3><p class="fm-muted">Publish only after verifying actual container dimensions and permitted cargo. No real payment.</p><div class="fm-actions">${nextStates(s.status).map(x=>`<button type="button" class="fm-btn ${x==='open'?'primary':''}" data-status="${x}">${({open:'Open reservations',closed:'Close bookings',departed:'Mark departed',arrived:'Mark arrived',canceled:'Cancel shipment'})[x]}</button>`).join('')||'<span class="fm-badge">Completed / locked</span>'}</div></section>
  <section class="fm-panel"><h3>Reserve for a customer</h3><p class="fm-muted">Select one rectangular group of cells. Enter their Atlas member number (from their own booking screen). Plus eligibility still applies.</p><form id="fm-admin-claim" class="fm-form"><label>Member number<input name="member_no" required pattern="AM-[A-Fa-f0-9]{16}" maxlength="19" value="${E(draft.member_no||'')}" placeholder="AM-…"></label>${U.formFields('en',draft)}<button class="fm-btn primary" ${!s.bookings_open||!selected.length||busy?'disabled':''}>Hold selected space</button></form></section>
  <section class="fm-panel"><div class="fm-heading"><h3>Booking roster</h3><button type="button" class="fm-btn" data-fma="manifest">Export manifest CSV</button></div><p class="fm-muted">Only the owner sees the member-number-to-account mapping. Manifest excludes emails.</p><div class="fm-roster">${d.bookings.map(b=>`<article class="fm-booking"><div class="fm-heading"><strong>${E(b.member_no)}</strong><span class="fm-badge">${E(U.status(b.status,'en'))}</span></div><p class="fm-muted">${E(b.email)}</p><p>${E(b.description)}</p><small>${E(JSON.parse(b.cells).map(c=>U.cell(c,s.cols)).join(', '))} · ${b.length_cm} × ${b.width_cm} × ${b.height_cm} cm · ${b.weight_kg} kg</small><div class="fm-actions">${b.status==='pending'&&['open','closed'].includes(s.status)?`<button class="fm-btn primary" type="button" data-confirm="${E(b.id)}">Confirm fit / hold</button>`:''}${['pending','confirmed'].includes(b.status)&&['open','closed'].includes(s.status)?`<button class="fm-btn" type="button" data-release="${E(b.id)}">Release</button>`:''}</div></article>`).join('')||'<p class="fm-muted">No claims yet.</p>'}</div></section></div></div>`}`;
  U.restoreView(root(),mapPosition);
 }
 function nextStates(s){return {draft:['open','canceled'],open:['closed','canceled'],closed:['open','departed','canceled'],departed:['arrived'],arrived:[],canceled:[]}[s]||[]}
 function createForm(){
  const v=(k)=>E(createDraft[k]??'');
  return `<section class="fm-panel"><div class="fm-heading"><h3>New container layout</h3><button type="button" class="fm-btn" data-fma="cancel-new">Cancel</button></div><p class="fm-muted">Choose a size preset, then verify actual usable dimensions and permitted total payload with your carrier. Rows run lengthwise, columns across the width. A draft is invisible to customers.</p><form class="fm-form" id="fm-admin-create"><label>Shipment / container name<input name="label" maxlength="80" required value="${v('label')}" placeholder="San Andrés · Container 01"></label><div class="fm-fields"><label>Origin<input name="origin" value="${v('origin')}" required maxlength="80"></label><label>Destination / hub<input name="destination" value="${v('destination')}" required maxlength="80"></label><label>Departure date<input type="date" name="departure" required value="${v('departure')}"></label><label>Estimated arrival<input type="date" name="eta" required value="${v('eta')}"></label><label>Container type<select name="container_type">${['20ft','40ft','custom'].map(t=>`<option ${createDraft.container_type===t?'selected':''}>${t}</option>`).join('')}</select></label><label>Verified payload limit (kg)<input name="payload_kg" type="number" min="1" max="40000" step="1" required value="${v('payload_kg')}"></label><label>Usable length (cm)<input name="length_cm" type="number" min="100" max="1500" required value="${v('length_cm')}"></label><label>Usable width (cm)<input name="width_cm" type="number" min="100" max="300" required value="${v('width_cm')}"></label><label>Usable height (cm)<input name="height_cm" type="number" min="100" max="320" required value="${v('height_cm')}"></label><label>Rows (lengthwise)<input name="rows" type="number" min="1" max="24" required value="${v('rows')}"></label><label>Columns (widthwise)<input name="cols" type="number" min="1" max="6" required value="${v('cols')}"></label></div><label class="fm-check"><input name="measure_ack" type="checkbox" required ${createDraft.measure_ack?'checked':''}> I verified the actual usable dimensions and total payload. This is a planning map, not a certified stowage plan.</label><button class="fm-btn primary">Create draft container</button></form></section>`;
 }
 function capture(){const f=$('#fm-admin-claim');if(f){const d=new FormData(f);draft=Object.fromEntries(d)}const c=$('#fm-admin-create');if(c){const d=new FormData(c);createDraft={...Object.fromEntries(d),measure_ack:d.has('measure_ack')}}}
 function paintSelection(){if(!data)return;const n=$('#fm-admin-map');if(n){for(const b of n.querySelectorAll('[data-cell]'))b.setAttribute('aria-pressed',String(selected.includes(Number(b.dataset.cell))))}const msg=$('#fm-admin-selection');if(msg)msg.textContent=selected.length+' selected. Pick cells then assign a zone.';for(const b of root().querySelectorAll('[data-zone]'))if(!b.hasAttribute('data-cell'))b.disabled=busy||!selected.length;const submit=$('#fm-admin-claim')?.querySelector('button');if(submit)submit.disabled=busy||!selected.length||!data.shipment.bookings_open}
 async function task(fn,notice='Ready.'){
  if(busy||!secret)return;capture();busy=true;const g=epoch,tok=secret;message('Working…');
  try{await fn(g,tok);if(valid(g,tok)){render();message(notice)}}catch(err){if(valid(g,tok)){message(err.message||'Request failed');try{if(selectedId){const next=await api('container/map?id='+encodeURIComponent(selectedId));if(valid(g,tok)){data=next;selected=[];render();message(err.message)}}}catch{}}}
  finally{if(valid(g,tok)){busy=false;paintSelection();const refresh=root()?.querySelector('[data-fma=refresh]');if(refresh)refresh.textContent='Refresh'}}
 }
 async function refresh(g,tok){const r=await api('container/shipments');if(!valid(g,tok))return;shipments=r.shipments; if(selectedId){const next=await api('container/map?id='+encodeURIComponent(selectedId));if(valid(g,tok)){data=next;selected=selected.filter(x=>next.slots.some(y=>y.cell===x&&y.state!=='taken'))}}}
 window.loadContainerAdmin=()=>{if(root()&&!busy){render();task(refresh)}};
 // Refresh a visible map only; do not overwrite an in-progress cargo form
 // or silently change the user's selected group.
 setInterval(async()=>{
  if(busy||!selectedId||!secret||document.hidden||$('#ops').hidden||$('#cc-page-containers').hidden)return;
  const g=epoch,tok=secret,sid=selectedId;busy=true;
  try{const next=await api('container/map?id='+encodeURIComponent(sid));if(!valid(g,tok)||selectedId!==sid)return;
   if(JSON.stringify(next)!==JSON.stringify(data)){capture();const lost=selected.some(c=>next.slots.some(x=>x.cell===c&&x.state==='taken'));if(lost)selected=[];data=next;render();message(lost?'Space changed; select again.':'Live map updated.')}
  }catch{}finally{if(valid(g,tok)){busy=false;paintSelection()}}
 },12000);
 function reset(){epoch++;busy=false;shipments=[];data=null;selected=[];selectedId='';draft={};createDraft=null;if(root())root().replaceChildren()}
 $('#logout').addEventListener('click',reset);$('#login').addEventListener('submit',reset);
 function post(route,payload,notice){task(async(g,tok)=>{const d=await api('container/'+route,{shipment_id:selectedId,...payload});if(valid(g,tok)){data=d;selected=[];if(route==='claim')draft={};const x=shipments.findIndex(x=>x.id===selectedId);if(x>=0)shipments[x]=d.shipment}},notice)}
 function manifest(){if(!data)return;const rows=[['Shipment','Route','Departure','ETA','Member','Reservation','Status','Cells','Description','Length cm','Width cm','Height cm','Weight kg'],...data.bookings.filter(b=>b.status==='confirmed').map(b=>[data.shipment.label,data.shipment.origin+' → '+data.shipment.destination,data.shipment.departure,data.shipment.eta,b.member_no,b.id,b.status,JSON.parse(b.cells).map(c=>U.cell(c,data.shipment.cols)).join(' '),b.description,b.length_cm,b.width_cm,b.height_cm,b.weight_kg])];const safe=x=>'"'+String(x??'').replace(/^[\s]*[=+@-]/,m=>"'"+m).replaceAll('"','""')+'"';const csv='\uFEFF'+rows.map(r=>r.map(safe).join(',')).join('\r\n'),url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Atlas-Manifest-'+data.shipment.id+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 root().addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||busy)return;
  if(b.hasAttribute('data-cell')){const n=Number(b.dataset.cell);selected=selected.includes(n)?selected.filter(x=>x!==n):[...selected,n];paintSelection();return}
  if(b.dataset.zone){post('zone',{zone:b.dataset.zone,cells:selected},'Layout updated.');return}
  if(b.dataset.status){if(confirm('Change shipment status to '+b.dataset.status+'?'))post('status',{status:b.dataset.status},'Status updated.');return}
  if(b.dataset.confirm){if(confirm('Confirm this reservation only after reviewing actual cargo fit, weight, restrictions and terms. No payment recorded.'))post('confirm',{booking_id:b.dataset.confirm,fit_ack:true},'Reservation confirmed.');return}
  if(b.dataset.release){if(confirm('Release this reservation and return the spaces to availability?'))post('release',{booking_id:b.dataset.release},'Space released.');return}
  const cmd=b.dataset.fma;if(!cmd)return;
  if(cmd==='refresh')task(refresh);
  if(cmd==='new'){capture();createDraft={label:'',origin:'Miami, USA',destination:'San Andrés, Colombia',container_type:'20ft',rows:6,cols:2,length_cm:580,width_cm:230,height_cm:230,payload_kg:'',measure_ack:false};render()}
  if(cmd==='cancel-new'){capture();createDraft=null;render()}
  if(cmd==='select-all'&&data&&['draft','open','closed'].includes(data.shipment.status)){selected=data.slots.filter(x=>x.state!=='taken').map(x=>x.cell);paintSelection()}
  if(cmd==='clear'){selected=[];paintSelection()}
  if(cmd==='manifest')manifest();
 });
 root().addEventListener('change',e=>{
  if(e.target.id==='fm-admin-shipment'){capture();selectedId=e.target.value;data=null;selected=[];draft={};if(!selectedId){render();return}task(refresh);return}
  if(e.target.name==='container_type'&&e.target.closest('#fm-admin-create')){capture();if(createDraft.container_type!=='custom'){Object.assign(createDraft,createDraft.container_type==='40ft'?{length_cm:1200,width_cm:230,height_cm:230,rows:12,cols:2}:{length_cm:580,width_cm:230,height_cm:230,rows:6,cols:2});createDraft.payload_kg='';createDraft.measure_ack=false;render()}}
 });
 root().addEventListener('submit',e=>{e.preventDefault();if(busy)return;const d=new FormData(e.target);
  if(e.target.id==='fm-admin-create'){const b=Object.fromEntries(d);for(const k of ['rows','cols','length_cm','width_cm','height_cm','payload_kg'])b[k]=Number(b[k]);b.measure_ack=d.has('measure_ack');task(async(g,tok)=>{const r=await api('container/create',b);if(!valid(g,tok))return;createDraft=null;selectedId=r.id;await refresh(g,tok)},'Draft created. Select cells to map it.')}
  else if(e.target.id==='fm-admin-claim')post('claim',{...U.cargo(d),member_no:d.get('member_no'),cells:selected},'Reservation held for member.')
 });
})();

'use strict';
// The navigation layer uses the existing operations forms and their API handlers.
// No tab click starts a scraper, purchase or status transition.
(() => {
 const tabs=[...document.querySelectorAll('[data-cc-tab]')], pages=[...document.querySelectorAll('.cc-page')];
 const names=new Set(tabs.map(x=>x.dataset.ccTab));
 const defaults={communication:'inbox','market-orders':'verify',catalog:'published',customers:'members',shipping:'containers',administration:'team'};
 const views={...defaults};
 const shipping=new Set(['purchased','shipped_direct','miami_received','consolidated','in_transit','arrived','hub_received','inspected','ready_pickup','courier_assigned','out_for_delivery']);
 const pre=new Set(['requested','quoted','accepted']);
 const closed=new Set(['delivered','cancelled','canceled']);
 const labels={requested:'Request received',quoted:'Quote issued',accepted:'Quote accepted',payment_verified:'Test payment recorded',purchased:'Test purchase recorded',shipped_direct:'Shipped directly',miami_received:'Received in Miami',consolidated:'Consolidated',in_transit:'In transit',arrived:'Arrived',hub_received:'Hub received',inspected:'Inspected',ready_pickup:'Ready for pickup',courier_assigned:'Courier assigned',out_for_delivery:'Out for delivery',delivered:'Delivered',cancelled:'Canceled',canceled:'Canceled'};
 let generation=0,orders=null,catalog=null,support=null,lastAt=null,refreshing=false,filterByArea={verification:'prepurchase',fulfillment:'shipping'},searchByArea={verification:'',fulfillment:''},queueArea='verification',inboxFilter='open',lastHubPostal=null,summary=null,summarySeq=0;
 const set=(id,text)=>{const n=document.getElementById(id);if(n)n.textContent=String(text)};
 const connected=()=>!!secret&&!$('#ops').hidden;
 const fmt=(a,limit,filter)=>Array.isArray(a)?String(a.filter(filter).length)+(a.length>=limit&&a.filter(filter).length===a.length?'+':''):'—';
 function matches(status,filter){
  if(filter==='all')return true;
  if(filter==='prepurchase')return pre.has(status);
  if(filter==='paid')return status==='payment_verified';
  if(filter==='shipping')return shipping.has(status);
  if(filter==='closed')return closed.has(status);
  return status===filter;
 }
 function applyOrderFilter(){
  const cards=[...$('#order-list').querySelectorAll(':scope > article[data-order-status]')];
  const filter=$('#cc-order-filter').value,q=$('#cc-order-search').value.trim().toLowerCase();
  let n=0;
  for(const card of cards){const visible=matches(card.dataset.orderStatus,filter)&&(!q||card.textContent.toLowerCase().includes(q));card.hidden=!visible;if(visible)n++}
  set('cc-order-count',n+' of '+cards.length+' loaded orders');
  $('#cc-order-empty').hidden=cards.length===0||n!==0;
 }
 function switchQueue(area,filter){
  filterByArea[queueArea]=$('#cc-order-filter').value;
  searchByArea[queueArea]=$('#cc-order-search').value;
  queueArea=area;
  const mount=$('#'+(area==='fulfillment'?'cc-ship-mount':'cc-verify-mount'));
  if($('#verify-queue').parentNode!==mount)mount.appendChild($('#verify-queue'));
  $('#cc-order-filter').value=filter||filterByArea[area];
  $('#cc-order-search').value=searchByArea[area];
  set('cc-order-title',area==='fulfillment'?'Market test order timeline':'Requests & quotes');
  set('cc-order-description',area==='fulfillment'?'These are simulated order-level milestones. Record physical piece custody separately in Warehouse & Courier.':'Verify exact variant, quantity, hub delivery and all charges. Quotes and payments remain test-only.');
  applyOrderFilter();
 }
 function subview(area,key){
  const target=document.querySelector('[data-cc-subpanel="'+area+':'+key+'"]');
  if(!target)return;
  views[area]=key;
  for(const p of document.querySelectorAll('[data-cc-subpanel^="'+area+':"]'))p.hidden=p!==target;
  for(const b of document.querySelectorAll('[data-cc-view^="'+area+':"]'))b.setAttribute('aria-pressed',String(b.dataset.ccView===area+':'+key));
  if(area==='market-orders'&&connected())window.setOpsAIContext?.(key==='purchase'?'purchasing':'verification');
  if(area==='communication'){
   $('#assistant-ops').hidden=key==='announcements';
   if(key==='announcements'&&connected())window.loadAnnouncements?.();
   if(connected())window.setOpsAIContext?.(key==='announcements'?'announcements':'communication');
  }
 }
 function activate(route,{filter,focus=false,scroll=true}={}){
  if(!connected())return false;
  const [raw,keyRaw]=String(route).split(':');
  const area=raw==='announcements'?'communication':['verification','purchasing'].includes(raw)?'market-orders':['containers','logistics','fulfillment'].includes(raw)?'shipping':['team','settings'].includes(raw)?'administration':raw;
  const key=raw==='announcements'?'announcements':raw==='verification'?'verify':raw==='purchasing'?'purchase':area!==raw?raw:keyRaw;
  if(raw==='ops-ai'){window.openOpsAI?.();return true}
  if(!names.has(area))return false;
  for(const b of tabs){const selected=b.dataset.ccTab===area;b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1}
  for(const p of pages)p.hidden=p.id!=='cc-page-'+area;
  if(defaults[area])subview(area,key||views[area]||defaults[area]);
  const work=area==='shipping'||area==='administration'?views[area]:area;
  if(area==='market-orders'){
   if(views[area]==='verify'){switchQueue('verification',filter);if(raw==='verification'&&keyRaw==='automatic')$('#cc-market-autochecks').open=true}
   else if(views[area]==='purchase')window.loadProcurement?.();
  }
  if(work==='fulfillment')switchQueue('fulfillment',filter);
  if(area==='communication')applyInboxFilter();
  if(area==='customers')window.loadCommandCustomers?.();
  if(work==='containers')window.loadContainerAdmin?.();
  if(work==='logistics')window.loadLogisticsAdmin?.();else window.stopLogisticsCamera?.();
  if(work==='team')window.loadStaffAdmin?.();else window.hideStaffAdmin?.();
  if(area==='now')window.loadNowAdmin?.();else window.hideNowAdmin?.();
  window.setOpsAIContext?.(area==='market-orders'?(views[area]==='purchase'?'purchasing':'verification'):area==='communication'&&views.communication==='announcements'?'announcements':work);
  if(area==='finance')window.loadFinanceAdmin?.(keyRaw);else window.hideFinanceAdmin?.();
  if(area==='overview'){refreshSummary();window.loadUnifiedRegister?.()}
  syncPostal();
  if(scroll)window.scrollTo({top:0,behavior:'auto'});
  if(focus)$('#cc-page-'+area).focus({preventScroll:true});
  return true;
 }
 window.atlasCommandNavigate=activate;
 async function openOrder(id,state){
  const area=shipping.has(state)||closed.has(state)?'fulfillment':'verification';
  if(!activate(area==='verification'?'market-orders:verify':'fulfillment',{filter:'all'}))return;
  $('#cc-order-search').value='';applyOrderFilter();
  let card=document.getElementById('order-'+id);
  if(!card){const g=generation,t=secret;try{const next=await api('orders');if(g!==generation||t!==secret||!connected())return;if(window.atlasRenderMarketOrders?.(next)===false){set('cc-order-count','Unsaved form preserved. Use Refresh orders after saving.');return}orders=next;applyOrderFilter();card=document.getElementById('order-'+id)}catch{set('cc-order-count','Could not refresh this order. Retry Refresh orders.');return}}
  if(!card){set('cc-order-count','Order is outside the loaded queue. Refresh the queue or contact the owner to locate this record.');return}
  for(const n of document.querySelectorAll('.cc-target'))n.classList.remove('cc-target');
  card.classList.add('cc-target');
  card.scrollIntoView({block:'start',behavior:'smooth'});
 }
 window.atlasCommandRevealOrder=id=>{activate('market-orders:verify',{filter:'all',scroll:false});$('#cc-order-search').value='';applyOrderFilter()};
 function syncPostal(){
  const p=$('#direct-zip'),hub=window.hubConfig?.postal;
  if(!p)return;
  if(hub&&hub!==lastHubPostal&&[...p.options].some(o=>o.value===hub)){p.value=hub;lastHubPostal=hub}
  for(const n of document.querySelectorAll('[data-cc-postal]'))n.textContent=p.value||'Not selected';
  for(const n of document.querySelectorAll('[data-cc-hub-postal]')){n.textContent=hub?(hub===p.value?' · Matches saved hub':' · Does not match saved hub '+hub):' · Hub not configured';n.dataset.ccMismatch=String(!hub||hub!==p.value)}
 }
 function applyInboxFilter(){
  const cards=[...$('#assistant-admin-tickets').querySelectorAll('[data-ticket-state]')];
  let count=0;for(const c of cards){c.hidden=inboxFilter!=='all'&&c.dataset.ticketState!==inboxFilter;if(!c.hidden)count++}
  set('cc-inbox-count',cards.length?count+' of '+cards.length+' loaded requests':'');
  $('#cc-inbox-empty').hidden=!cards.length||count>0;
 }
 function renderOverview(){
  const keys=['support','request','accepted','purchase','ship','catalog','now-holds','now-low','freight','cargo-holds','fin-actual','fin-test'];
  for(const k of keys)set('cc-count-'+k,summary?.counts?.[k]??'—');
  for(const card of document.querySelectorAll('.cc-metric')){const n=Number(card.querySelector('strong').textContent.replace('+',''));card.dataset.ccAttention=String(Number.isFinite(n)&&n>0&&card.dataset.ccGo!=='catalog:published')}
  const recent=$('#cc-recent-orders');recent.replaceChildren();
  if(!orders||!orders.length){const p=document.createElement('p');p.className='cc-muted';p.textContent=orders?'No order requests yet.':'Order records not loaded.';recent.append(p)}
  else for(const r of orders.slice(0,5)){
   const row=document.createElement('div');row.className='cc-recent-row';
   const left=document.createElement('div'),b=document.createElement('b'),s=document.createElement('small'),btn=document.createElement('button');
   b.textContent=r.id||'Order';s.textContent=labels[r.status]||String(r.status||'Unknown status');left.append(b,s);
   btn.className='cc-secondary';btn.type='button';btn.textContent='Open';btn.addEventListener('click',()=>openOrder(r.id,r.status));row.append(left,btn);recent.append(row)
  }
  set('cc-snapshot',summary?'Snapshot · '+new Date(summary.as_of).toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Bogota'})+' Colombia time'+(summary.unavailable?.length?' · Some counts unavailable':''):'Priority counts not available. Refresh overview.');
 }
 window.atlasCommandData=payload=>{if(!connected())return;if(Array.isArray(payload.orders))orders=payload.orders;if(Array.isArray(payload.catalog))catalog=payload.catalog;lastAt=new Date();renderOverview();applyOrderFilter();syncPostal()};
 window.atlasCommandSupport=s=>{if(!connected())return;support=Array.isArray(s?.tickets)?fmt(s.tickets,150,t=>t.status==='open'):null;renderOverview();applyInboxFilter()};
 async function refreshSummary(){
  if(!connected())return;const g=generation,t=secret,seq=++summarySeq;
  try{const next=await api('ops-summary');if(g===generation&&t===secret&&connected()&&seq===summarySeq){summary=next;renderOverview()}}
  catch{if(g===generation&&t===secret&&connected()&&seq===summarySeq){summary=null;renderOverview()}}
 }
 async function refreshOverview(){
  if(!connected()||refreshing)return;
  refreshing=true;const g=generation,token=secret;$('#cc-refresh').disabled=true;set('cc-snapshot','Refreshing counts and recent orders…');
  const [o]=await Promise.allSettled([api('orders'),refreshSummary()]);
  if(g!==generation||secret!==token||!connected())return;
  refreshing=false;$('#cc-refresh').disabled=false;
  if(o.status==='fulfilled'&&Array.isArray(o.value)){
   if(window.atlasRenderMarketOrders?.(o.value)!==false){orders=o.value;lastAt=new Date();applyOrderFilter()}
   else {renderOverview();set('cc-snapshot','Counts updated; unsaved order form preserved. Use Refresh orders after saving.');return}
  }else {renderOverview();set('cc-snapshot','Could not refresh recent order cards. Existing cards may be stale.');return}
  renderOverview();
 }
 function reset(){
  window.clearUnifiedRegister?.();
  window.hideOpsAI?.();
  window.hideNowAdmin?.();
  generation++;summarySeq++;summary=null;refreshing=false;orders=null;catalog=null;support=null;lastAt=null;
  filterByArea={verification:'prepurchase',fulfillment:'shipping'};searchByArea={verification:'',fulfillment:''};inboxFilter='open';
  Object.assign(views,defaults);for(const [area,key] of Object.entries(defaults))subview(area,key);
  $('#cc-refresh').disabled=false;$('#cc-auth').classList.remove('cc-connected');$('#login').hidden=false;$('#logout').hidden=true;
  set('cc-auth-title','Connect to Atlas');renderOverview();
  // Switch shared queue back to verification without calling any API.
  const q=$('#verify-queue');if(q.parentNode!==$('#cc-verify-mount'))$('#cc-verify-mount').appendChild(q);
  $('#cc-market-autochecks').open=false;queueArea='verification';lastHubPostal=null;$('#cc-order-filter').value='prepurchase';$('#cc-order-search').value='';
  for(const p of pages)p.hidden=p.id!=='cc-page-overview';
  for(const b of tabs){const selected=b.dataset.ccTab==='overview';b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1}
  for(const b of document.querySelectorAll('[data-cc-inbox-filter]'))b.setAttribute('aria-pressed',String(b.dataset.ccInboxFilter==='open'));
 }
 window.atlasCommandReset=reset;
 window.atlasCommandConnected=()=>{
  if(!connected())return;$('#cc-auth').classList.add('cc-connected');$('#login').hidden=true;$('#logout').hidden=false;set('cc-auth-title','Connected to Atlas');activate('overview',{scroll:false});window.loadOpsAI?.();window.loadAssistantDashboard?.();
 };
 $('#cc-refresh').addEventListener('click',refreshOverview);
 $('#cc-order-filter').addEventListener('change',applyOrderFilter);$('#cc-order-search').addEventListener('input',applyOrderFilter);
 $('#direct-zip').addEventListener('change',syncPostal);
 document.addEventListener('click',e=>{
  const tab=e.target.closest('[data-cc-tab]');if(tab){activate(tab.dataset.ccTab,{focus:false});return}
  const go=e.target.closest('[data-cc-go]');if(go){activate(go.dataset.ccGo,{filter:go.dataset.ccFilter,focus:true});return}
  const sub=e.target.closest('[data-cc-view]');if(sub){const [area,key]=sub.dataset.ccView.split(':');if(['market-orders','shipping','administration'].includes(area))activate(area+':'+key,{scroll:false});else subview(area,key);return}
  const f=e.target.closest('[data-cc-inbox-filter]');if(f){inboxFilter=f.dataset.ccInboxFilter;for(const b of document.querySelectorAll('[data-cc-inbox-filter]'))b.setAttribute('aria-pressed',String(b===f));applyInboxFilter();return}
  const a=e.target.closest('a[href^="#"]');if(!a)return;
  const href=a.getAttribute('href');
  if(href==='#verify-queue'||href==='#purchase-desk'){e.preventDefault();activate(href==='#verify-queue'?'market-orders:verify':'market-orders:purchase',{focus:true})}
 });
 document.querySelector('.cc-tablist').addEventListener('keydown',e=>{
  const i=tabs.indexOf(document.activeElement);if(i<0)return;
  let j=i;if(['ArrowRight','ArrowDown'].includes(e.key))j=(i+1)%tabs.length;else if(['ArrowLeft','ArrowUp'].includes(e.key))j=(i+tabs.length-1)%tabs.length;else if(e.key==='Home')j=0;else if(e.key==='End')j=tabs.length-1;else return;
  e.preventDefault();activate(tabs[j].dataset.ccTab,{scroll:false});tabs[j].focus();
 });
 syncPostal();reset();
})();

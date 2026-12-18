'use strict';
(() => {
 let seq=0;
 const kind={market:'Market',now:'Atlas NOW',freight:'Freight booking',freight_request:'Freight request'};
 const routes={market:'market-orders:verify',now:'now',freight:'shipping:containers',freight_request:'customers:freight'};
 const moneyRoute='finance:test';
 const list=document.getElementById('unified-list'),statusNode=document.getElementById('unified-status'),form=document.getElementById('unified-search');
 function cell(parent,tag,value){const n=document.createElement(tag);n.textContent=value;parent.appendChild(n);return n}
 function open(route,label,parent){const n=cell(parent,'button',label);n.type='button';n.className='cc-secondary';n.onclick=()=>window.atlasCommandNavigate?.(route)}
 window.clearUnifiedRegister=()=>{seq++;list.replaceChildren();form.reset();statusNode.textContent='Refresh to load the register.'};
 window.loadUnifiedRegister=async(ref='')=>{
  if(!secret||$('#ops').hidden)return;
  const n=++seq,g=adminSessionGeneration,t=secret,current=()=>n===seq&&g===adminSessionGeneration&&t===secret&&!$('#ops').hidden;
  statusNode.textContent='Loading records…';
  try{const r=await api('order-register'+(ref?'?ref='+encodeURIComponent(ref):''));if(!current())return;list.replaceChildren();
   for(const x of r.records){const a=document.createElement('article');cell(a,'b',kind[x.kind]+' · '+x.id);cell(a,'p','Recorded status: '+String(x.status).replaceAll('_',' ')+' · '+new Date(x.updated_at).toLocaleString('en-US',{timeZone:'America/Bogota'}));cell(a,'p','Physical piece records: '+x.pieces+' · Delivered pieces: '+x.delivered+' · Holds: '+x.holds);cell(a,'p','Open ledger charges — test: '+x.test_charges+' · actual: '+x.actual_charges);open(routes[x.kind],'Open work area',a);if(x.pieces)open('shipping:logistics','Warehouse & Courier',a);if(x.test_charges||x.actual_charges)open(moneyRoute,'Financial Center',a);list.appendChild(a)}
   statusNode.textContent=r.records.length+' records'+(r.more?' (latest 100; use exact reference to locate another)':'')+'. Physical scans and test states are separate.';
  }catch(e){if(current()){list.replaceChildren();statusNode.textContent=e.message}}
 };
 form.addEventListener('submit',e=>{e.preventDefault();window.loadUnifiedRegister(String(new FormData(form).get('ref')||'').trim())});
 document.getElementById('unified-refresh').onclick=()=>{form.reset();window.loadUnifiedRegister()};
})();

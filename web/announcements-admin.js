'use strict';
(()=>{
 const form=$('#ann-form'), out=$('#ann-status'),history=$('#ann-history'),preview=$('#ann-preview');
 let items=[],counts=null,busy=false,epoch=0,editing=null,revision=0,reviewed='',loaded=false,pushConfigured=false;
 const names={sale:'Sale / promotion',discount:'Discount / coupon',freight:'New freight',service:'Service update',general:'General message'};
 const audiences={all:'All signed-in customers',plus:'Active Atlas Plus members',freight:'Customers with freight requests'};
 const destinations={none:'No link',market360:'Market',freight360:'Freight',plus:'Atlas Plus',calendar:'Calendar',help:'Assistant'};
 const say=x=>out.textContent=x;
 const active=()=>!!secret&&!$('#ops').hidden;
 const date=x=>x?new Date(Date.parse(x)-5*3600000).toISOString().slice(0,10):'';
 const defaultExpiry=()=>date(new Date(Date.now()+14*86400000).toISOString());
 function controls(){const confirmed=form.elements.confirm.checked;form.elements.device_push.disabled=busy||!pushConfigured;$('#ann-publish').disabled=busy||!reviewed||!confirmed;$('#ann-preview-btn').disabled=busy;$('#ann-refresh').disabled=busy;$('#ann-new').disabled=busy;for(const b of history.querySelectorAll('button'))b.disabled=busy}
 function invalidate(){reviewed='';preview.hidden=true;preview.textContent='';$('#ann-confirm-wrap').hidden=true;form.elements.confirm.checked=false;controls()}
 function newDraft(){editing=crypto.randomUUID();revision=0;form.reset();form.elements.category.value='sale';form.elements.audience.value='all';form.elements.cta.value='none';form.elements.expires.value=defaultExpiry();form.elements.device_push.checked=false;$('#ann-edit-title').textContent='Create announcement';invalidate()}
 function clear(){epoch++;busy=false;loaded=false;pushConfigured=false;items=[];counts=null;history.textContent='';$('#ann-counts').textContent='';newDraft();say('Select Announcements to load records.')}
 function payload(){const d=new FormData(form);return {id:editing,revision,category:d.get('category'),audience:d.get('audience'),title_es:String(d.get('title_es')||'').trim(),title_en:String(d.get('title_en')||'').trim(),body_es:String(d.get('body_es')||'').trim(),body_en:String(d.get('body_en')||'').trim(),cta:d.get('cta'),expires:d.get('expires'),device_push:form.elements.device_push.checked}}
 function countFor(a){return counts?.[a+'_count']??'—'}
 function renderHistory(){
  $('#ann-counts').innerHTML=Object.entries(audiences).map(([k,v])=>'<div><strong>'+esc(countFor(k))+'</strong><small>'+esc(v)+'</small></div>').join('');
  history.innerHTML=items.map((a,i)=>{const state=a.state==='published'&&Date.parse(a.expires_at)<=Date.now()?'expired':a.state;
   return '<article class="ann-row"><div class="ann-rowtop"><span class="ann-state '+esc(state)+'">'+esc(state.toUpperCase())+'</span><small>'+esc(names[a.category])+'</small></div><h4>'+esc(a.title_es)+'</h4><p>'+esc(a.title_en)+'</p><small>'+esc(audiences[a.audience])+' · Valid through '+esc(date(a.expires_at))+'</small><p class="cc-fine">Marked read by '+Number(a.reads||0)+' account(s)</p>'+ (a.push_requested?'<p class="cc-fine">Device push: '+Number(a.push_accepted||0)+' accepted · '+Number(a.push_pending||0)+' queued · '+Number(a.push_other||0)+' not confirmed / skipped (of '+Number(a.push_total||0)+')</p>':'')+'<div class="ann-actions">'+(a.state==='draft'?'<button class="cc-secondary" data-ann-edit="'+i+'" type="button">Edit draft</button>':state==='published'?'<button class="cc-secondary" data-ann-withdraw="'+i+'" type="button">Withdraw</button>':'')+'<button class="cc-secondary" data-ann-copy="'+i+'" type="button">Duplicate</button></div></article>'
  }).join('')||'<p class="cc-muted">No announcements yet.</p>';controls()
 }
 async function load(force=false){if(!active()||busy||loaded&&!force)return;busy=true;const token=secret,g=epoch;controls();say('Loading announcements…');
  try{const r=await api('announcements');if(g!==epoch||token!==secret)return;items=r.items;counts=r.counts;pushConfigured=r.push_configured===true;if(!pushConfigured)form.elements.device_push.checked=false;$('#ann-push-status').textContent=pushConfigured?'Optional: title and short preview to opted-in devices; up to 1,000 queued per announcement. Delivery is best-effort.':'Device push not configured. In-app messages work now. Run the optional setup script to enable device alerts.';loaded=true;renderHistory();say('Ready. Audience counts reflect current accounts, not guaranteed reads.')}
  catch(e){if(g===epoch&&token===secret)say('Announcements unavailable: '+e.message)}
  finally{if(g===epoch){busy=false;controls()}}
 }
 function confirmPreview(){if(!form.reportValidity())return;const b=payload();if(!b.title_es||!b.title_en||!b.body_es||!b.body_en){say('Enter both titles and both messages.');return}
  reviewed=JSON.stringify(b);form.elements.confirm.checked=false;preview.hidden=false;$('#ann-confirm-wrap').hidden=false;
  preview.innerHTML='<h4>Customer preview</h4><p>'+esc(names[b.category])+' · '+esc(audiences[b.audience])+' · '+esc(countFor(b.audience))+' current eligible accounts · '+(b.device_push?'In-app + device push':'In-app only')+'</p><div class="ann-previews">'+[['ES',b.title_es,b.body_es],['EN',b.title_en,b.body_en]].map(([l,title,body])=>'<article><small>'+l+'</small><h4>'+esc(title)+'</h4><p class="ann-message">'+esc(body)+'</p><small>Valid through '+esc(b.expires)+'</small>'+ (b.cta==='none'?'':'<span class="ann-preview-link">'+esc(destinations[b.cta])+' →</span>')+'</article>').join('')+'</div>';controls()
 }
 function fill(a,copy){editing=copy?crypto.randomUUID():a.id;revision=copy?0:a.revision;for(const k of ['category','audience','title_es','title_en','body_es','body_en','cta'])form.elements[k].value=a[k];form.elements.expires.value=copy?defaultExpiry():date(a.expires_at);form.elements.device_push.checked=!!a.push_requested&&pushConfigured;$('#ann-edit-title').textContent=copy?'Create from previous announcement':'Edit draft';invalidate();form.scrollIntoView({block:'nearest'})}
 async function save(publish){if(busy||!active()||!form.reportValidity())return;const b=payload();if(publish&&(reviewed!==JSON.stringify(b)||!form.elements.confirm.checked)){say('Preview the exact message and confirm before publishing.');return}
  const g=epoch,token=secret;busy=true;controls();say(publish?'Publishing…':'Saving draft…');
  try{const r=await api('announcements/'+(publish?'publish':'save'),{...b,confirm:publish});if(g!==epoch||secret!==token)return;
   if(publish){newDraft();say(b.device_push?'Published; opted-in device pushes queued.':'Published to eligible customers’ notification center.')}else{editing=r.item.id;revision=r.item.revision;$('#ann-edit-title').textContent='Edit draft';invalidate();say('Draft saved. Nothing sent.')}
   loaded=false;busy=false;await load(true);if(g===epoch&&secret===token)say(publish?(b.device_push?'Published. Device pushes queued; refresh for progress.':'Published to the customer notification center.'):'Draft saved. Nothing sent.');
  }catch(e){if(g===epoch&&secret===token)say('Could not confirm action: '+e.message+' — refresh history before repeating.')}
  finally{if(g===epoch){busy=false;controls()}}
 }
 async function withdraw(a){if(busy||!active()||!window.confirm('Withdraw this announcement? It will disappear from the in-app feed.'))return;const g=epoch,token=secret;busy=true;controls();say('Withdrawing…');
  try{await api('announcements/withdraw',{id:a.id,revision:a.revision,confirm:true});if(g!==epoch||secret!==token)return;loaded=false;busy=false;await load(true);if(g===epoch&&secret===token)say('Withdrawn from the in-app feed. Previously delivered device alerts cannot be recalled.')}
  catch(e){if(g===epoch&&secret===token)say('Could not withdraw: '+e.message)}finally{if(g===epoch){busy=false;controls()}}
 }
 window.loadAnnouncements=load;$('#logout').addEventListener('click',clear);$('#login').addEventListener('submit',clear);$('#ann-refresh').addEventListener('click',()=>load(true));$('#ann-new').addEventListener('click',()=>{if(!busy)newDraft()});
 form.addEventListener('input',e=>{if(e.target===form.elements.confirm)controls();else invalidate()});form.addEventListener('change',e=>{if(e.target===form.elements.confirm)controls();else invalidate()});
 $('#ann-preview-btn').addEventListener('click',confirmPreview);
 form.addEventListener('submit',e=>{e.preventDefault();save(e.submitter?.value==='publish')});
 history.addEventListener('click',e=>{if(busy)return;const b=e.target.closest('[data-ann-edit]'),c=e.target.closest('[data-ann-copy]'),w=e.target.closest('[data-ann-withdraw]');if(b&&items[Number(b.dataset.annEdit)])fill(items[Number(b.dataset.annEdit)],false);else if(c&&items[Number(c.dataset.annCopy)])fill(items[Number(c.dataset.annCopy)],true);else if(w&&items[Number(w.dataset.annWithdraw)])withdraw(items[Number(w.dataset.annWithdraw)])});
 clear();
})();

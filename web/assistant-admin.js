'use strict';
(() => {
 const section=$('#assistant-ops'),data=$('#assistant-admin-data'),out=$('#assistant-admin-status'),form=$('#assistant-faq-form');
 let snapshot=null,epoch=0,busy=false;
 const say=s=>out.textContent=s;
 function clear(){epoch++;snapshot=null;busy=false;data.hidden=true;form.reset();$('#assistant-admin-tickets').textContent='';$('#assistant-admin-feedback').textContent='';$('#assistant-faq-list').textContent='';say('');$('#assistant-refresh').disabled=false}
 $('#logout').addEventListener('click',clear);
 // Also clear on an attempted sign-in, preventing private stale content from another session.
 $('#login').addEventListener('submit',clear);
 function display(s){
  $('#assistant-admin-tickets').innerHTML=s.tickets.length?s.tickets.map((x,i)=>`<article data-ticket-state="${esc(x.status)}" style="white-space:normal;overflow-wrap:anywhere"><strong>${esc(x.status==='open'?'OPEN':'ANSWERED')} · ${esc(x.topic)}</strong><p>${esc(x.email)} · ${esc(x.created_at)} · ${esc(x.id)}</p><p style="white-space:pre-wrap">${esc(x.message)}</p>${x.status==='open'?`<form class="form" data-reply="${i}"><label>Reply to the customer (visible in their inbox)<textarea name="reply" required maxlength="2000"></textarea></label><button class="pill" type="submit">Send reply &amp; mark answered</button></form>`:`<p style="white-space:pre-wrap"><b>Atlas reply:</b> ${esc(x.reply)}</p>`}</article>`).join(''):'<p>No support requests.</p>';
  $('#assistant-admin-feedback').innerHTML=s.feedback.length?s.feedback.map(x=>`<article><b>${esc(x.topic)}</b> · Helpful: ${Number(x.helpful)} · Not helpful: ${Number(x.unhelpful)}</article>`).join(''):'<p>No feedback yet.</p>';
  $('#assistant-faq-list').innerHTML=s.faq.map((x,i)=>`<article><b>${esc(x.key)}</b> · ${x.enabled?(x.expires_at&&Date.parse(x.expires_at)<=Date.now()?'Expired':'Published'):'Disabled'}<p>${esc(x.es)}</p><button type="button" class="pill ghost" data-edit="${i}">Edit / disable</button></article>`).join('')||'<p>No custom published answers. Default Atlas knowledge is active.</p>';
  data.hidden=false;window.atlasCommandSupport?.(s);
 }
 async function load(){if(busy||!secret)return;busy=true;const seq=++epoch,start=secret;$('#assistant-refresh').disabled=true;say('Loading…');
  try{const s=await api('assistant/dashboard');if(seq!==epoch||secret!==start)return;snapshot=s;display(s);say('Assistant dashboard ready.')}
  catch(e){if(seq===epoch&&secret===start){snapshot=null;data.hidden=true;window.atlasCommandSupport?.(null);say('Assistant dashboard unavailable: '+e.message)}}
  finally{if(seq===epoch){busy=false;$('#assistant-refresh').disabled=false}}
 }
 async function mutate(path,body){if(busy||!secret)return;busy=true;const seq=epoch,start=secret;try{await api('assistant/'+path,body);if(seq!==epoch||secret!==start)return;say('Saved.');busy=false;await load()}catch(e){if(seq===epoch&&secret===start)say(e.message)}finally{if(seq===epoch)busy=false}}
 window.loadAssistantDashboard=load;$('#assistant-refresh').addEventListener('click',load);
 $('#assistant-faq-list').addEventListener('click',e=>{const btn=e.target.closest('[data-edit]');if(!btn||!snapshot)return;const x=snapshot.faq[Number(btn.dataset.edit)];if(!x)return;form.elements.key.value=x.key.startsWith('custom-')?'custom':x.key;form.elements.custom_key.value=x.key.startsWith('custom-')?x.key.slice(7):'';form.elements.phrases.value=x.phrases.join('\n');form.elements.es.value=x.es;form.elements.en.value=x.en;form.elements.enabled.checked=x.enabled;form.elements.expires.value=x.expires_at?new Date(Date.parse(x.expires_at)-5*3600000).toISOString().slice(0,10):'';form.elements.approved.checked=false;form.scrollIntoView({block:'nearest'})});
 form.addEventListener('submit',e=>{e.preventDefault();const d=new FormData(form);if(d.get('approved')!=='on')return;let key=d.get('key');if(key==='custom')key='custom-'+String(d.get('custom_key')).trim();if(key==='custom-'){say('Enter custom FAQ key.');return}mutate('faq',{key,phrases:String(d.get('phrases')).split('\n').map(x=>x.trim()).filter(Boolean),es:d.get('es'),en:d.get('en'),enabled:d.get('enabled')==='on',expires:d.get('expires')})});
 $('#assistant-admin-tickets').addEventListener('submit',e=>{e.preventDefault();const x=snapshot?.tickets[Number(e.target.dataset.reply)];if(!x)return;const reply=new FormData(e.target).get('reply');mutate('reply',{id:x.id,updated_at:x.updated_at,reply})});
})();

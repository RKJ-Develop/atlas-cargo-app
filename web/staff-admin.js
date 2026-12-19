'use strict';
(() => {
 const E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const root=()=>document.getElementById('cc-team-root');
 let view=null,key=null,busy=false,epoch=0,manager=null,logoutAgain=false;
 const live=()=>!!secret&&!$('#ops').hidden;
 function draw(){if(!root())return;const list=view?.staff||[],owner=view?.owner;
 root().innerHTML=`<div class="st-grid st-team"><section class="st-card"><h3>Create individual access</h3><p class="st-muted">One account per staff member. The key is displayed once.</p><form class="st-form" id="team-create"><label>Name<input name="name" required maxlength="100" autocomplete="off"></label><label>Email<input name="email" type="email" required autocomplete="off"></label><label>Workspace<select name="role">${['warehouse_origin','warehouse_hub','courier',...(owner?['manager']:[])].map(r=>`<option value="${r}">${E(AtlasGuides.roleName(r,'en'))}</option>`).join('')}</select></label><button class="st-btn st-primary" ${!view?'disabled':''}>Create staff account</button></form>${key?`<div class="st-key"><b>Private access key for ${E(key.email)}</b><p>Share privately with this person, then dismiss. Reset generates a new key and revokes previous sessions.</p><input id="team-key" readonly value="${E(key.key)}" aria-label="Private employee access key"><button class="st-btn" data-team="copy">Copy key</button><button class="st-btn" data-team="dismiss">Dismiss</button></div>`:''}<p id="team-status" role="status"></p><a class="st-btn" href="/staff.html">Staff login / role training</a></section>
 <section class="st-card"><div class="lg-header"><h3>Staff directory</h3><button class="st-btn" data-team="refresh">Refresh</button></div>${view?`<div class="st-tablewrap"><table class="st-table"><thead><tr><th>Employee</th><th>Training</th><th>Access</th></tr></thead><tbody>${list.map(x=>`<tr><td><b>${E(x.name)}</b><small>${E(x.email)}</small><small>${E(AtlasGuides.roleName(x.role,'en'))}</small></td><td>${x.training_completed}/${x.training_total}</td><td><small>${x.active?'Active':'Disabled'}</small>${owner||x.role!=='manager'?x.active?`<button class="st-btn" data-team="reset" data-id="${E(x.id)}">Reset key</button> <button class="st-btn" data-team="disable" data-id="${E(x.id)}">Disable</button>`:`<button class="st-btn" data-team="enable" data-id="${E(x.id)}">Enable & new key</button>`:'Owner-managed'}</td></tr>`).join('')}</tbody></table>${list.length?'':'<p>No staff accounts yet.</p>'}</div>`:'<p>Loading staff directory…</p>'}</section></div><section class="st-card" style="margin-top:16px"><h3>Manager training / Capacitación gerencial</h3><p class="st-muted">Managers sign in with their own account to record training completion.</p>${AtlasGuides.markup('manager','en')}<details class="guide-module"><summary>Ver módulos en español</summary>${AtlasGuides.markup('manager','es')}</details></section>${owner?`<section class="st-card" style="margin-top:16px"><h3>Security activity</h3><p class="st-muted">Owner only · Recent sign-ins and administrative write attempts. No keys, request bodies or personal data are displayed.</p><button class="st-btn" data-team="security-events">Load security activity</button><div id="security-events"></div></section>`:''}`;
 }
 const msg=s=>{const el=$('#team-status');if(el)el.textContent=s};
 async function fetchList(g,t){const next=await api('staff/list');if(g!==epoch||t!==secret||!live())return;view=next;draw()}
 async function task(fn){if(busy||!live())return;busy=true;const g=epoch,t=secret;try{await fn(g,t);if(g===epoch&&t===secret&&live())msg('Saved / refreshed.')}catch(e){if(g===epoch&&t===secret)msg(e.message)}finally{if(g===epoch)busy=false}}
 window.loadStaffAdmin=()=>{key=null;view=null;draw();task(fetchList)};
 window.hideStaffAdmin=()=>{key=null;root()?.replaceChildren();view=null;++epoch;busy=false};
 root().addEventListener('submit',e=>{if(e.target.id!=='team-create')return;e.preventDefault();const b=Object.fromEntries(new FormData(e.target));if(!confirm('Create this individual staff account?'))return;task(async(g,t)=>{const r=await api('staff/create',b);if(g!==epoch||t!==secret)return;key=r;const next=await api('staff/list');if(g!==epoch||t!==secret)return;view=next;draw()})});
 root().addEventListener('click',e=>{const b=e.target.closest('[data-team]');if(!b)return;const action=b.dataset.team;if(action==='security-events'){task(async(g,t)=>{const rows=await api('security/events');if(g!==epoch||t!==secret)return;const box=$('#security-events');if(box)box.innerHTML=rows.map(r=>'<p><b>'+E(r.actor_role)+' · '+E(r.actor_id)+' · '+E(r.action)+'</b> — '+E(r.outcome)+' · '+E(r.occurred_at)+'</p>').join('')||'<p>No events yet.</p>'});return}if(action==='copy'){if(key)navigator.clipboard.writeText(key.key).then(()=>msg('Copied. Share privately.')).catch(()=>{document.getElementById('team-key')?.select();msg('Select and copy the key manually.')});return}if(action==='dismiss'){key=null;draw();return}if(action==='refresh'){key=null;task(fetchList);return}if(!confirm(action==='disable'?'Disable account and revoke all sessions?':'Generate a new key and revoke previous sessions?'))return;task(async(g,t)=>{const r=await api('staff/'+action,{id:b.dataset.id});if(g!==epoch||t!==secret)return;key=r.key?r:null;const next=await api('staff/list');if(g!==epoch||t!==secret)return;view=next;draw()})});
 $('#login').addEventListener('submit',window.hideStaffAdmin);
 $('#logout').addEventListener('click',window.hideStaffAdmin);
 // A real individual manager session uses a special bearer marker, never the
 // owner secret. Worker verifies the HttpOnly session and role on every request.
 $('#logout').addEventListener('click',async e=>{
  if(logoutAgain||secret!=='staff-session')return;
  e.preventDefault();e.stopImmediatePropagation();
  try{const r=await fetch('/api/staff/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',cache:'no-store'});if(!r.ok)throw Error('Could not revoke session');logoutAgain=true;$('#logout').click();logoutAgain=false;manager=null;location.assign('/staff.html')}
  catch(e){status('Sign out failed. Retry before leaving this device.')}
 },true);
 (async()=>{
   if(new URLSearchParams(location.search).get('staff')!=='1')return;
   try{
    const before=adminSessionGeneration;const r=await fetch('/api/staff/me',{cache:'no-store'});if(before!==adminSessionGeneration||secret)return;if(!r.ok)throw Error('Sign in to your manager account first.');const who=await r.json();if(who.role!=='manager')throw Error('Manager account required. Open the staff workspace.');
    const g=++adminSessionGeneration;window.atlasCommandReset?.();secret='staff-session';manager=who;
    await refresh();if(g!==adminSessionGeneration||secret!=='staff-session')return;
    status('Connected as '+who.name);window.atlasCommandConnected?.();$('#cc-auth-title').textContent=who.name+' · Operations manager';window.loadDrafts?.();
   }catch(e){secret='';$('#ops').hidden=true;window.atlasCommandReset?.();status(e.message)}
 })();
})();

'use strict';
(()=>{
 const host=()=>document.getElementById('cc-ops-ai-root'),widget=()=>document.getElementById('cc-ops-ai-widget'),panel=()=>document.getElementById('oa-panel'),launcher=()=>document.getElementById('oa-launcher'),E=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const request=(route,data)=>api('ops-ai/'+route,data);
 let generation=0,active=false,busy=false,state=null,lang='en',history=[],scope='current',context='overview',live=false,draft='',statusText='',error=false,opened=false,expanded=false;
 const T=(en,es)=>lang==='es'?es:en;
 const scopeNames=[['current','Current work area','Área de trabajo actual'],['all','All areas','Todas las áreas'],['now','Atlas NOW & Smart Images','Atlas NOW y fotos'],['verification','Market Orders · Verify & Quote','Pedidos Market · Verificar y cotizar'],['purchasing','Market Orders · Purchase','Pedidos Market · Comprar'],['catalog','Market Catalog','Catálogo Market'],['containers','Freight & Delivery · Containers','Flete y entrega · Contenedores'],['logistics','Freight & Delivery · Warehouse','Flete y entrega · Bodega'],['fulfillment','Market Test Timeline','Cronología de prueba Market'],['finance','Financial Center','Centro financiero'],['customers','Atlas Plus & customers','Atlas Plus y clientes'],['communication','Communication · support','Comunicación · soporte'],['announcements','Communication · announcements','Comunicación · anuncios'],['team','Administration · Team & training','Administración · Equipo y formación'],['settings','Administration · Hub & safeguards','Administración · Sede y controles'],['overview','Build & roadmap','Desarrollo y próximos pasos']];
 const suggestions=()=>[
 [T('What should I check before issuing a Market quote?','¿Qué debo verificar antes de emitir una cotización Market?'),'verification'],
 [T('How do I receive local stock and add product photos?','¿Cómo recibo existencias y agrego fotos?'),'now'],
 [T('How do I open a container for bookings?','¿Cómo abro un contenedor para reservas?'),'containers'],
 [T('How should I reconcile actual payments?','¿Cómo concilio pagos reales?'),'finance'],
 [T('What should we build next to prepare for launch?','¿Qué deberíamos desarrollar para preparar el lanzamiento?'),'overview']];
 function contextName(){const n=scopeNames.find(x=>x[0]===context);return n?T(n[1],n[2]):context}
 function syncLauncher(){const b=launcher();if(!b)return;b.setAttribute('aria-expanded',String(opened));b.setAttribute('aria-label',opened?T('Minimize Atlas AI','Minimizar Atlas AI'):T('Open Atlas Operations AI','Abrir Atlas AI'));const marker=document.getElementById('oa-launch-indicator');if(marker)marker.classList.toggle('oa-active',!!valid());}
 function toggle(open,{focus=true}={}){if(!active)return;capture();opened=open;panel().hidden=!open;syncLauncher();if(open){if(focus)host()?.querySelector('[data-oa="minimize"]')?.focus()}else if(focus)launcher()?.focus()}
 function changeContext(area){if(scopeNames.some(x=>x[0]===area))context=area;const el=host()?.querySelector('[data-oa-context]');if(el)el.textContent=scope==='current'?contextName():''}
 function valid(){return state?.enabled&&state?.ready&&state.used<state.limit}
 function capture(){const q=host()?.querySelector('#ops-ai-question');if(q)draft=q.value}
 function showStatus(s,isError=false){statusText=s;error=isError;const n=host()?.querySelector('[data-oa-status]');if(n){n.textContent=s;n.classList.toggle('oa-error',error)}}
 function render(){
  const root=host();if(!root||!active)return;syncLauncher();
  const st=state,available=valid(),stateLabel=!st?T('Checking access…','Verificando acceso…'):!st.ready?T('Provider not configured','Proveedor sin configurar'):!st.enabled?T('Disabled by owner','Desactivado por propietario'):!available?T('Daily limit reached','Límite diario alcanzado'):T('Ready to ask','Listo para consultas');
  root.innerHTML='<header class="oa-head"><div><div class="oa-eyebrow">ATLAS <span>OPERATIONS AI</span></div><h2>'+T('Your operations assistant','Tu asistente de operaciones')+'</h2><p><span class="oa-dot '+(available?'oa-on':'')+'"></span>'+E(stateLabel)+' · '+E(st?st.used+' / '+st.limit:'—')+'</p></div><div class="oa-head-actions"><button type="button" class="oa-light" data-oa="lang">'+(lang==='en'?'ES':'EN')+'</button><button type="button" class="oa-light" data-oa="expand" aria-label="'+T('Resize chat','Cambiar tamaño')+'">'+(expanded?'↙':'↗')+'</button><button type="button" class="oa-light" data-oa="minimize" aria-label="'+T('Minimize chat','Minimizar chat')+'">−</button></div></header>'+
  '<div class="oa-status '+(error?'oa-error':'')+'" data-oa-status role="status" aria-live="polite">'+E(statusText||T('AI can be wrong. Verify operational actions.','La IA puede equivocarse. Verifica las acciones.'))+'</div>'+
  (!available&&st?.role!=='owner'?'<button class="oa-light oa-retry" type="button" data-oa="status">'+T('Check access / refresh','Verificar acceso / actualizar')+'</button>':'')+
  (st?.role==='owner'?'<details class="oa-settings" '+(!st.enabled?'open':'')+'><summary>'+T('Owner controls · provider and budget','Controles del propietario · proveedor y presupuesto')+'</summary><form id="oa-settings"><p>'+T('Cloudflare Workers AI processes questions and optional aggregate counts. Do not include customer or staff identities, contact details, order references, account details or secrets. No chat content is stored by Atlas. The shared daily cap counts attempts, including failures. Cloudflare free allocation is shared with other account usage. On paid plans, overage can be billed.','Cloudflare Workers AI procesa consultas y conteos agregados opcionales. No introduzcas datos personales, referencias, cuentas ni secretos. Atlas no guarda el contenido de chat. El límite compartido incluye intentos fallidos. La cuota gratuita se comparte con otros usos; en planes de pago puede haber cargos.')+'</p><label class="oa-check"><input type="checkbox" name="enabled" '+(st.enabled?'checked':'')+'>'+T('Enable generative assistant for managers and owner','Activar asistente generativo para gerentes y propietario')+'</label><label>'+T('Shared daily question limit (1–30, UTC)','Límite diario compartido (1–30, UTC)')+'<input type="number" name="daily_limit" min="1" max="30" required value="'+st.limit+'"></label><label class="oa-check"><input type="checkbox" name="ack">'+T('I acknowledge provider processing and potential usage charges beyond the allowance.','Acepto el procesamiento y posibles cargos fuera de la cuota.')+'</label><div class="oa-actions"><button type="submit" class="oa-primary" '+(busy?'disabled':'')+'>'+T('Save AI settings','Guardar ajustes')+'</button><button class="oa-light" type="button" data-oa="status">'+T('Check connection (no AI call)','Verificar conexión (sin consulta IA)')+'</button></div></form></details>':'')+
  '<section class="oa-chat" aria-label="'+T('Operations chat','Chat de operaciones')+'"><div class="oa-chat-top"><div><b>'+T('Private conversation','Conversación privada')+'</b><small>'+T('Cleared when signing out or reloading','Se borra al cerrar sesión o recargar')+'</small></div><button type="button" class="oa-light" data-oa="clear" '+(busy?'disabled':'')+'>'+T('New conversation','Nueva conversación')+'</button></div><div class="oa-thread" role="log" aria-live="polite" aria-relevant="additions text" tabindex="0">'+(!history.length?'<div class="oa-welcome"><h3>'+T('What would you like to know?','¿Qué te gustaría saber?')+'</h3><div class="oa-suggestions">'+suggestions().map(([q,k],i)=>'<button type="button" data-oa-suggest="'+i+'" '+(!available||busy?'disabled':'')+'>'+E(q)+'<span aria-hidden="true">↗</span></button>').join('')+'</div></div>':'')+'</div><form id="oa-ask" class="oa-composer"><div class="oa-controls"><label>'+T('Area','Área')+'<select id="oa-scope" '+(busy?'disabled':'')+'>'+scopeNames.map(([key,en,es])=>'<option value="'+key+'" '+(scope===key?'selected':'')+'>'+T(en,es)+'</option>').join('')+'</select><small data-oa-context>'+E(scope==='current'?contextName():'')+'</small></label><label class="oa-check"><input id="oa-live" type="checkbox" '+(live?'checked':'')+' '+(busy?'disabled':'')+'>'+T('Include live counts','Incluir conteos actuales')+'</label></div><label for="ops-ai-question" class="oa-label">'+T('Your question (no private data)','Tu pregunta (sin datos privados)')+'</label><textarea id="ops-ai-question" rows="2" maxlength="800" placeholder="'+T('Ask a question about Atlas…','Haz una pregunta sobre Atlas…')+'" '+(!available||busy?'disabled':'')+'>'+E(draft)+'</textarea><div class="oa-send"><span>'+T('Read-only · no private data.','Solo lectura · sin datos privados.')+'</span><button type="submit" class="oa-primary" '+(!available||busy?'disabled':'')+'>'+(busy?T('Thinking…','Pensando…'):T('Send','Enviar'))+'</button></div></form></section>';
  const thread=root.querySelector('.oa-thread');
  for(const turn of history){
   const card=document.createElement('article');card.className='oa-message '+(turn.type==='user'?'oa-user':'oa-assistant');
   const label=document.createElement('b');label.className='oa-message-name';label.textContent=turn.type==='user'?T('You','Tú'):'Atlas Operations AI';card.append(label);
   const content=document.createElement('div');content.className='oa-message-content';content.textContent=turn.text;card.append(content);
   if(turn.sources?.length){const nav=document.createElement('div');nav.className='oa-sources';const l=document.createElement('small');l.textContent=T('Knowledge references · open area','Referencias · abrir área');nav.append(l);
    const allowed=new Set(scopeNames.map(x=>x[0]));
    for(const src of turn.sources){if(!allowed.has(src.route)||src.route==='all')continue;const b=document.createElement('button');b.className='oa-source';b.type='button';b.dataset.oaRoute=src.route;b.textContent=lang==='es'?src.es:src.title;nav.append(b)}card.append(nav)}
   if(turn.snapshot){const details=document.createElement('details');details.className='oa-evidence';const summary=document.createElement('summary');summary.textContent=T('Read-only data snapshot','Datos de solo lectura')+' · '+new Date(turn.snapshot.as_of).toLocaleString(lang==='es'?'es-CO':'en-US',{timeZone:'America/Bogota'});details.append(summary);const pre=document.createElement('pre');pre.textContent=JSON.stringify({sections:turn.snapshot.sections,unavailable:turn.snapshot.unavailable},null,2);details.append(pre);card.append(details)}
   thread.append(card);
  }
  if(busy&&history.at(-1)?.type==='user'){const n=document.createElement('p');n.className='oa-thinking';n.textContent=T('Generating a grounded answer…','Generando respuesta…');thread.append(n)}
  if(history.length)thread.scrollTop=thread.scrollHeight;
  root.onclick=onClick;root.onsubmit=onSubmit;root.onchange=onChange;root.oninput=e=>{if(e.target.id==='ops-ai-question')draft=e.target.value};
 }
 async function refresh(gen=generation){try{const d=await request('status');if(gen!==generation||!active)return;state=d;showStatus(d.ready?T('Provider binding is configured. No AI call was made.','Proveedor configurado. No se hizo consulta IA.'):T('Provider binding is missing.','Falta la conexión del proveedor.'),!d.ready);render()}catch(e){if(gen===generation&&active){showStatus(e.message,true);render()}}}
 function onChange(e){if(e.target.id==='oa-scope'){scope=e.target.value;changeContext(context)};if(e.target.id==='oa-live')live=e.target.checked}
 function onClick(e){
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.oa==='minimize'){toggle(false);return}
  if(b.dataset.oa==='expand'){expanded=!expanded;panel()?.classList.toggle('oa-expanded',expanded);b.textContent=expanded?'↙':'↗';return}
  if(b.dataset.oa==='lang'){capture();lang=lang==='en'?'es':'en';render();return}
  if(b.dataset.oa==='status'){if(!busy){capture();refresh()}return}
  if(b.dataset.oa==='clear'){if(!busy){history=[];draft='';statusText='';error=false;render()}return}
  if(b.dataset.oaRoute){if(window.atlasCommandNavigate?.(b.dataset.oaRoute)!==false)toggle(false,{focus:false});return}
  if(b.dataset.oaSuggest!==undefined&&!busy&&valid()){const x=suggestions()[Number(b.dataset.oaSuggest)];if(x){draft=x[0];scope=x[1];render();host().querySelector('#ops-ai-question')?.focus()}}
 }
 async function onSubmit(e){
  if(!['oa-settings','oa-ask'].includes(e.target.id))return;e.preventDefault();if(busy)return;const gen=generation;
  if(e.target.id==='oa-settings'){
   const f=new FormData(e.target),enabled=f.has('enabled'),daily_limit=Number(f.get('daily_limit')),ack=f.has('ack');
   if(enabled&&!ack){showStatus(T('Confirm provider processing before enabling.','Confirma el procesamiento antes de activar.'),true);return}
   busy=true;render();
   try{const r=await request('settings',{enabled,daily_limit,ack});if(gen===generation&&active){state=r;showStatus(T('AI settings saved.','Ajustes guardados.'))}}catch(err){if(gen===generation&&active)showStatus(err.message,true)}
   finally{if(gen===generation&&active){busy=false;render()}}
   return;
  }
  capture();const q=draft.trim();if(!q||!valid())return;
  const last=history.filter(t=>t.type==='user').at(-1)?.text||'';
  busy=true;history.push({type:'user',text:q});if(history.length>18)history.splice(0,2);draft='';showStatus(T('Working…','Procesando…'));render();
  try{const r=await request('ask',{question:q,previous:last.slice(0,600),focus:scope==='current'?context:scope,language:lang,live});if(gen!==generation||!active)return;
   state=r.usage;history.push({type:'assistant',text:r.answer,sources:r.sources,snapshot:r.snapshot});showStatus(T('Answer generated. Verify instructions in the referenced area.','Respuesta generada. Verifica las instrucciones en el área referenciada.'))
  }catch(err){if(gen===generation&&active){history.push({type:'assistant',text:T('No answer was generated. ','No se generó respuesta. ')+err.message});showStatus(err.message,true);try{const s=await request('status');if(gen===generation&&active)state=s}catch{}}}
  finally{if(gen===generation&&active){busy=false;render()}}
 }
 function hide(){generation++;active=false;busy=false;state=null;history=[];draft='';statusText='';error=false;scope='current';context='overview';live=false;opened=false;expanded=false;if(widget())widget().hidden=true;if(panel()){panel().hidden=true;panel().classList.toggle('oa-expanded',false)}syncLauncher();const root=host();if(root){root.replaceChildren();root.onclick=null;root.onsubmit=null;root.onchange=null;root.oninput=null}}
 function load(){hide();active=true;widget().hidden=false;render();refresh(generation)}
 launcher()?.addEventListener('click',()=>toggle(!opened));
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&opened&&widget()?.contains(document.activeElement)){e.preventDefault();toggle(false)}});
 window.loadOpsAI=load;window.hideOpsAI=hide;window.openOpsAI=()=>toggle(true);window.setOpsAIContext=changeContext;
 window.addEventListener('pagehide',hide);
 window.addEventListener('pageshow',e=>{if(e.persisted&&typeof secret!=='undefined'&&secret&&!document.getElementById('ops')?.hidden)load()});
})();

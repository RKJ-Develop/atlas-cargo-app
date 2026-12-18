'use strict';
(() => {
 const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 // Each entry contains a concise, bilingual, step-by-step operational tutorial.
 const entries={
 "customer-account": [
  [
   "Tu cuenta y tus direcciones",
   "Your account & addresses"
  ],
  [
   [
    "Abre Mi Atlas y crea tu cuenta con tu correo. Guarda la clave de acceso en un lugar privado; solo se muestra una vez.",
    "Open My Atlas and create an account using your email. Save your access key privately; it is shown only once."
   ],
   [
    "Inicia sesión con el correo y la clave. No los compartas con el mensajero ni con otra persona.",
    "Sign in with your email and key. Never share them with a courier or another person."
   ],
   [
    "En Direcciones, guarda un destinatario y teléfono para entrega local en San Andrés.",
    "In Addresses, save your recipient and phone for local delivery in San Andrés."
   ]
  ]
 ],
 "customer-market": [
  [
   "Comprar en Market",
   "Shop in Market"
  ],
  [
   [
    "En Market, desliza entre productos y toca la tarjeta para ver detalles. Selecciona variante y cantidad cuando estén disponibles.",
    "In Market, swipe between products and tap a card for details. Select variant and quantity when available."
   ],
   [
    "Añade al carrito o solicita un producto por descripción. Envía la solicitud con tu cuenta iniciada.",
    "Add to cart or request a product by description. Submit the request while signed in."
   ],
   [
    "Atlas verifica el producto y la entrega al hub. Revisa la cotización y sus condiciones antes de aceptar. En Alpha los pagos y compras son de prueba.",
    "Atlas checks product and hub delivery. Review the quote and terms before accepting. Alpha payment and purchases are simulated."
   ]
  ]
 ],
 "customer-now": [
  [
   "Comprar en Atlas NOW",
   "Shop Atlas NOW"
  ],
  [
   [
    "Abre Atlas NOW para ver productos físicamente disponibles en San Andrés, no los productos importados de Market.",
    "Open Atlas NOW for physically stocked products in San Andrés, not Market imports."
   ],
   [
    "Elige cantidad, recoge en sede o selecciona domicilio si está habilitado. Inicia sesión y confirma la reserva de dos horas.",
    "Select quantity, pickup or delivery if enabled. Sign in and confirm the two-hour reservation."
   ],
   [
    "Consulta Reservas y muestra tu código privado en la entrega. La reserva no es un pago ni una compra confirmada.",
    "Open Reservations and present your private handoff code. A reservation is not payment or a confirmed purchase."
   ]
  ]
 ],
 "customer-freight": [
  [
   "Reservar espacio de carga",
   "Book freight space"
  ],
  [
   [
    "En Freight abre Reservar espacio, selecciona una salida y examina el modelo del contenedor.",
    "In Freight, open Book space, choose a sailing and inspect the container model."
   ],
   [
    "Selecciona espacios disponibles, indica dimensiones y peso reales, y solicita la reserva. Un espacio retenido no es una confirmación.",
    "Choose available spaces, enter actual dimensions and weight, and request the reservation. A hold is not a confirmation."
   ],
   [
    "Revisa la cotización; acepta las condiciones y registra el pago de prueba. Atlas verifica antes de confirmar.",
    "Review the quote, accept terms and register the simulated payment. Atlas verifies before confirming."
   ],
   [
    "Respeta las instrucciones de entrega de tu carga y no envíes mercancía sin confirmación.",
    "Follow the cargo handoff instructions; never send freight without confirmation."
   ]
  ]
 ],
 "customer-track": [
  [
   "Rastreo, recogida y reparto",
   "Tracking, pickup & delivery"
  ],
  [
   [
    "Abre Rastreo en la aplicación con tu cuenta. Cada pieza puede tener una etiqueta AC distinta.",
    "Open Track while signed in. Each piece may have its own AC label."
   ],
   [
    "Consulta el historial de recepción, inspección y entrega. Son eventos registrados por el personal, no GPS en vivo.",
    "View receipt, inspection and delivery history. These are staff-recorded events, not live GPS."
   ],
   [
    "Espera el aviso de recogida o coordina la entrega local. Si hay una excepción, contacta a Atlas con el código AC.",
    "Wait for pickup notification or coordinate local delivery. If a hold appears, contact Atlas with the AC code."
   ]
  ]
 ],
 "customer-plus": [
  [
   "Atlas Plus y asistencia",
   "Atlas Plus & support"
  ],
  [
   [
    "En Mi Atlas selecciona Atlas Plus y revisa precio, condiciones y beneficios. La membresía es de prueba en Alpha.",
    "Open Atlas Plus in My Atlas and review price, terms and benefits. Membership is simulated in Alpha."
   ],
   [
    "La prioridad de espacio depende de disponibilidad; consulta los beneficios del mes y los avisos en Notificaciones.",
    "Priority space depends on availability; check monthly benefits and announcements in Notifications."
   ],
   [
    "Usa Atlas Assistant para preguntas frecuentes. Si necesitas atención, abre una solicitud de soporte sin compartir claves ni datos de pago.",
    "Use Atlas Assistant for FAQs. If you need help, open a support request without sharing access keys or payment details."
   ]
  ]
 ]
};
 const pick=(p,l)=>p[l==='es'?0:1];
 const roles={customer:["customer-account","customer-market","customer-now","customer-freight","customer-track","customer-plus"]};
 const roleName=(r,l)=>l==='es'?'Cliente':'Customer';
 function markup(role,l,completed=[],interactive=false){
  return '<div class="guide-grid">'+(roles[role]||[]).map(id=>{const [title,steps]=entries[id],done=completed.includes(id);return `<details class="guide-module" ${done?'data-complete="yes"':''}><summary><span><strong>${e(pick(title,l))}</strong><small>${steps.length} ${l==='es'?'pasos':'steps'}${done?' · '+(l==='es'?'Completado':'Completed'):''}</small></span><span aria-hidden="true" class="guide-chevron">+</span></summary><ol>${steps.map(s=>'<li>'+e(pick(s,l))+'</li>').join('')}</ol>${interactive&&!done?`<button class="st-btn st-primary" data-training="${id}">${l==='es'?'He leído este módulo':'I have read this module'}</button>`:''}</details>`}).join('')+'</div>'
 }
 window.AtlasGuides={markup,roles,roleName};
})();

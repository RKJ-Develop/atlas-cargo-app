'use strict';
(() => {
 const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 // Each entry contains a concise, bilingual, step-by-step operational tutorial.
 const entries={
 'customer-account':[
 ['Tu cuenta y tus direcciones','Your account & addresses'],
 [
 ['Abre Mi Atlas y crea tu cuenta con tu correo. Guarda la clave de acceso en un lugar privado; solo se muestra una vez.','Open My Atlas and create an account using your email. Save your access key privately; it is shown only once.'],
 ['Inicia sesión con el correo y la clave. No los compartas con el mensajero ni con otra persona.','Sign in with your email and key. Never share them with a courier or another person.'],
 ['En Direcciones, guarda un destinatario y teléfono para entrega local en San Andrés.','In Addresses, save your recipient and phone for local delivery in San Andrés.']
 ]],
 'customer-market':[
 ['Comprar en Market','Shop in Market'],
 [
 ['En Market, desliza entre productos y toca la tarjeta para ver detalles. Selecciona variante y cantidad cuando estén disponibles.','In Market, swipe between products and tap a card for details. Select variant and quantity when available.'],
 ['Añade al carrito o solicita un producto por descripción. Envía la solicitud con tu cuenta iniciada.','Add to cart or request a product by description. Submit the request while signed in.'],
 ['Atlas verifica el producto y la entrega al hub. Revisa la cotización y sus condiciones antes de aceptar. En Alpha los pagos y compras son de prueba.','Atlas checks product and hub delivery. Review the quote and terms before accepting. Alpha payment and purchases are simulated.']
 ]],
 'customer-freight':[
 ['Reservar espacio de carga','Book freight space'],
 [
 ['En Freight abre Reservar espacio, selecciona una salida y examina el modelo del contenedor.','In Freight, open Book space, choose a sailing and inspect the container model.'],
 ['Selecciona espacios disponibles, indica dimensiones y peso reales, y solicita la reserva. Un espacio retenido no es una confirmación.','Choose available spaces, enter actual dimensions and weight, and request the reservation. A hold is not a confirmation.'],
 ['Revisa la cotización; acepta las condiciones y registra el pago de prueba. Atlas verifica antes de confirmar.','Review the quote, accept terms and register the simulated payment. Atlas verifies before confirming.'],
 ['Respeta las instrucciones de entrega de tu carga y no envíes mercancía sin confirmación.','Follow the cargo handoff instructions; never send freight without confirmation.']
 ]],
 'customer-track':[
 ['Rastreo, recogida y reparto','Tracking, pickup & delivery'],
 [
 ['Abre Rastreo en la aplicación con tu cuenta. Cada pieza puede tener una etiqueta AC distinta.','Open Track while signed in. Each piece may have its own AC label.'],
 ['Consulta el historial de recepción, inspección y entrega. Son eventos registrados por el personal, no GPS en vivo.','View receipt, inspection and delivery history. These are staff-recorded events, not live GPS.'],
 ['Espera el aviso de recogida o coordina la entrega local. Si hay una excepción, contacta a Atlas con el código AC.','Wait for pickup notification or coordinate local delivery. If a hold appears, contact Atlas with the AC code.']
 ]],
 'customer-plus':[
 ['Atlas Plus y asistencia','Atlas Plus & support'],
 [
 ['En Mi Atlas selecciona Atlas Plus y revisa precio, condiciones y beneficios. La membresía es de prueba en Alpha.','Open Atlas Plus in My Atlas and review price, terms and benefits. Membership is simulated in Alpha.'],
 ['La prioridad de espacio depende de disponibilidad; consulta los beneficios del mes y los avisos en Notificaciones.','Priority space depends on availability; check monthly benefits and announcements in Notifications.'],
 ['Usa Atlas Assistant para preguntas frecuentes. Si necesitas atención, abre una solicitud de soporte sin compartir claves ni datos de pago.','Use Atlas Assistant for FAQs. If you need help, open a support request without sharing access keys or payment details.']
 ]],
 security:[
 ['Acceso individual y privacidad','Individual access & privacy'],
 [
 ['Inicia sesión con el correo y la clave individual que te entregó el gerente. Nunca uses ni compartas el secreto del dueño.','Sign in with the email and individual access key issued by your manager. Never use or share the owner secret.'],
 ['Tu área de trabajo está asignada a tu cuenta. No busques información de clientes fuera de tus tareas. Las etiquetas AC no contienen datos personales.','Your workspace is assigned to your account. Do not look up customers outside your tasks. AC labels contain no personal data.'],
 ['Cierra sesión al terminar o dejar un equipo compartido. Si pierdes la clave solicita restablecimiento: las sesiones anteriores se revocan.','Sign out when finished or leaving a shared device. If you lose your key, request a reset: previous sessions are revoked.']
 ]],
 'manager-operations':[
 ['Operaciones y reservas','Operations & bookings'],
 [
 ['Abre el Centro de Operaciones. Usa Pedidos Market para verificar, cotizar y comprar; el Catálogo Market es de proveedores y Atlas NOW es inventario local.','Open the Operations Center. Use Market Orders to verify, quote and purchase; Market Catalog is supplier listings and Atlas NOW is local inventory.'],
 ['En Flete y entrega > Contenedores y reservas crea una salida, configura el contenedor, las zonas de prioridad y la capacidad. Confirma reservas solo con evidencia de cotización y pago de prueba.','In Freight & Delivery > Containers & Bookings create a sailing, configure the container, priority zones and capacity. Confirm bookings only with quote and simulated payment evidence.'],
 ['Consulta el manifiesto en Warehouse: todas las piezas activas deben estar cargadas, dentro del peso declarado y sin excepciones antes de salir cuando se usa el registro.','Review the Warehouse & Courier manifest: all active pieces must be loaded, within booked weight and clear of exceptions before departure when the cargo ledger is in use.'],
 ['Registra salida y llegada reales. La llegada del contenedor no confirma recepción de cada pieza. No declares una compra o pago real desde Alpha.','Record actual departure and arrival. Container arrival does not receive every piece. Do not claim real purchases or payments from Alpha.']
 ]],
 'manager-dispatch':[
 ['Asignaciones, entregas y excepciones','Assignments, deliveries & exceptions'],
 [
 ['En Warehouse abre una pieza inspeccionada y elige un mensajero activo. Añade solo las instrucciones de entrega necesarias, verificadas con el cliente.','In Freight & Delivery > Warehouse & Courier open an inspected piece and select an active courier. Enter only necessary delivery instructions, verified with the customer.'],
 ['El personal del hub registra la entrega física al mensajero. El mensajero solo verá su propia asignación y confirmará la entrega con una referencia.','Hub staff record physical handoff to the courier. The courier sees only their assignments and confirms delivery with a reference.'],
 ['Revisa las excepciones y documenta la solución antes de desbloquear piezas. Si reasignas una pieza en reparto, confirma la transferencia física.','Review holds and document the resolution before releasing cargo. When reassigning an out-for-delivery piece, confirm physical transfer.'],
 ['Consulta el historial de acciones por empleado y conserva las referencias de entrega en el expediente privado.','Review staff-attributed custody history and retain delivery references in the private record.']
 ]],
 'manager-finance':[
 ['Centro financiero y conciliación','Financial center & reconciliation'],
 [
 ['Abre Financial Center. Practica en modo Alpha test. Usa Actual records solo para obligaciones y movimientos externos reales. Una compra o pago simulado no es ingreso real.','Open Financial Center. Practice in Alpha test. Use Actual records only for real external obligations and money movements. A simulated purchase or payment is not actual revenue.'],
 ['Registra una cuenta por cobrar vinculada a la orden o reserva; en modo real documenta el acuerdo externo verificado. No combines COP con USD.','Record an internal receivable linked to an order or booking; in actual mode document the verified external agreement. Do not combine COP with USD.'],
 ['Registra ingresos, reembolsos, costos y recuperaciones como pendientes. Usa una referencia única, etiqueta de cuenta y moneda; no ingreses datos bancarios sensibles.','Record receipts, refunds, expenses and recoveries as pending. Use a unique reference, account label and currency; never enter sensitive banking credentials.'],
 ['En Reconcile compara fecha, importe, moneda y dirección del movimiento con evidencia independiente. Marca conciliado solo cuando coincidan.','In Reconcile compare date, amount, currency and direction against independent evidence. Mark reconciled only if they match.'],
 ['El dueño autoriza créditos, anulaciones y correcciones reales. Un reembolso real se registra por separado. Exporta los reportes privados y verifica con contabilidad.','The owner authorizes actual credits, voids and corrections. Record actual refunds separately. Export private reports and review with accounting.']
 ]],
 'manager-training':[
 ['Alta y capacitación del equipo','Team provisioning & training'],
 [
 ['En Equipo y capacitación, crea una cuenta por persona. Selecciona origen, hub, mensajero o gerente según sus funciones; solo el dueño puede crear gerentes.','In Administration > Team & Training, create one account per person. Select origin, hub, courier or manager based on responsibilities; only the owner creates managers.'],
 ['Entrega la clave generada una sola vez por un canal privado. Nunca la copies en un anuncio ni la compartas con todo el equipo.','Share the once-displayed generated key through a private channel. Never put it in an announcement or share it with the entire team.'],
 ['Pide que complete los módulos de su rol. El panel muestra el progreso registrado por cada persona; la lectura no certifica competencia práctica.','Ask staff to finish their role modules. The panel shows self-recorded progress; reading does not certify practical competency.'],
 ['Valida la práctica con una etiqueta de prueba. Desactiva a personal saliente; restablece claves perdidas y vuelve a asignar entregas pendientes.','Validate practical skills with a test label. Disable departing staff; reset lost keys and reassign outstanding deliveries.']
 ]],
 'origin-receiving':[
 ['Recepción y carga en origen','Origin receipt & loading'],
 [
 ['Selecciona una reserva de flete confirmada. Registra el número de piezas, descripción y modalidad de entrega autorizada. Genera una etiqueta para cada pieza.','Select a confirmed freight reservation. Register piece count, description and approved delivery mode. Generate one label per piece.'],
 ['Escanea o escribe el código AC. Antes de confirmar recepción, compara físicamente la etiqueta, mide el peso y verifica condición.','Scan or type the AC code. Before confirming receipt, physically match the label, measure weight and check condition.'],
 ['Si el paquete está dañado o no puedes verificarlo, documenta y abre una excepción. No cargues una pieza bloqueada o que exceda el peso.','If damaged or unverifiable, document the issue and open a hold. Do not load a held or overweight piece.'],
 ['Confirma carga únicamente después de comprobar ajuste, sujeción y carga física. El gerente registra la salida del contenedor.','Confirm loading only after checking fit, securing and physical loading. The manager records departure.']
 ]],
 'hub-receiving':[
 ['Recepción y despacho en San Andrés','San Andrés receipt & dispatch'],
 [
 ['Recibe paquetes Market comprados y etiquetados o carga Freight cuyo contenedor haya llegado. Escanea el código de cada pieza.','Receive labeled purchased Market parcels or Freight whose container has arrived. Scan each piece.'],
 ['Registra peso y condición reales. Inspecciona la pieza antes de prepararla para recogida o reparto.','Record actual weight and condition. Inspect before preparing pickup or local delivery.'],
 ['Para recogida, verifica destinatario y registra la referencia de entrega. Para reparto, espera la asignación del gerente y confirma la entrega física al mensajero.','For pickup, verify the recipient and record handoff reference. For courier, wait for manager assignment and confirm physical handoff to the courier.'],
 ['Si falta una pieza o hay daño, detén la operación, abre excepción y avisa al gerente.','If a piece is missing or damaged, stop, open a hold and notify the manager.']
 ]],
 exceptions:[
 ['Daños, peso y excepciones','Damage, weight & holds'],
 [
 ['Abre una excepción con una descripción objetiva en caso de daño, identificación dudosa o discrepancia.','Open a hold with a factual description if there is damage, uncertain identity or a discrepancy.'],
 ['Si se requiere corregir el peso, vuelve a pesar físicamente y explica la diferencia. No alteres el peso para que encaje en la reserva.','If weight must be corrected, physically reweigh and explain the change. Do not alter weight to force a booking fit.'],
 ['No avances una pieza bloqueada. El gerente investiga y resuelve; después vuelve a consultar el código antes de actuar.','Do not advance held cargo. The manager investigates and resolves it; look up the code again before acting.']
 ]],
 'courier-delivery':[
 ['Ruta de entrega y comprobante','Delivery route & handoff proof'],
 [
 ['Abre Mis entregas. Solo aparecen piezas asignadas a tu cuenta. Revisa el código, estado y las instrucciones privadas.','Open My deliveries. Only pieces assigned to your account appear. Check code, status and private instructions.'],
 ['Verifica que el personal del hub registre la entrega física al mensajero; no salgas con una pieza de otro empleado.','Ensure hub staff record physical handoff to the courier; do not take another employee’s piece.'],
 ['Verifica al destinatario según el proceso de Atlas. Después de entregar realmente, registra una referencia del comprobante interno, marca la confirmación y guarda.','Verify the intended recipient according to Atlas procedure. After actual delivery, enter an internal receipt reference, acknowledge and save.'],
 ['No compartas instrucciones ni direcciones en chats públicos. La aplicación conserva un registro de entrega con hora y empleado.','Do not share instructions or addresses in public chats. The application records the delivery time and employee.']
 ]],
 'courier-exceptions':[
 ['Entrega fallida o incidencias','Failed delivery or incident'],
 [
 ['Si no se localiza al destinatario, la dirección no coincide o la pieza está dañada, no marques entregado.','If the recipient cannot be found, address does not match or cargo is damaged, do not mark delivered.'],
 ['Abre una excepción, documenta lo ocurrido sin datos innecesarios y contacta al gerente.','Open a hold, record what happened without unnecessary personal data, and contact the manager.'],
 ['Mantén la custodia segura hasta recibir instrucciones. El gerente puede resolver o reasignar después de verificar la transferencia.','Maintain safe custody until instructed. The manager can resolve or reassign after verifying the handover.']
 ]]
 };
 entries['customer-now']=[['Comprar en Atlas NOW','Shop Atlas NOW'],[
 ['Abre Atlas NOW para ver productos físicamente disponibles en San Andrés, no los productos importados de Market.','Open Atlas NOW for physically stocked products in San Andrés, not Market imports.'],
 ['Elige cantidad, recoge en sede o selecciona domicilio si está habilitado. Inicia sesión y confirma la reserva de dos horas.','Select quantity, pickup or delivery if enabled. Sign in and confirm the two-hour reservation.'],
 ['Consulta Reservas y muestra tu código privado en la entrega. La reserva no es un pago ni una compra confirmada.','Open Reservations and present your private handoff code. A reservation is not payment or a confirmed purchase.']]];
 entries['manager-now']=[['Inventario local Atlas NOW','Atlas NOW local inventory'],[
 ['Selecciona una sugerencia o escanea el código real. Completa empaque, nombres, costo, precio y foto autorizada.','Select a suggestion or scan the real code. Complete pack, names, cost, price and authorized photo.'],
 ['Guarda el producto y recibe unidades físicas por lote, ubicación y fecha de vencimiento. No publiques sugerencias sin verificar.','Save the product and receive physical units by lot, location and expiry. Never publish unverified suggestions.'],
 ['Revisa stock bajo y lotes vencidos. Retira solo unidades no reservadas con motivo documentado.','Review low stock and expired lots. Remove only unreserved units with a documented reason.'],
 ['Verifica el código del cliente antes de entregar o libera una reserva no utilizada. Registra ingresos externos verificados por separado.','Verify the customer code before fulfilling, or release an unused hold. Record independently verified external income separately.']]];
 const pick=(p,l)=>p[l==='es'?0:1];
 const roles={customer:['customer-account','customer-market','customer-now','customer-freight','customer-track','customer-plus'],manager:['security','manager-operations','manager-dispatch','manager-training','manager-finance','manager-now'],warehouse_origin:['security','origin-receiving','exceptions'],warehouse_hub:['security','hub-receiving','exceptions'],courier:['security','courier-delivery','courier-exceptions']};
 const roleName=(r,l)=>pick(({manager:['Gerente de operaciones','Operations manager'],warehouse_origin:['Almacén · Origen','Warehouse · Origin'],warehouse_hub:['Almacén · San Andrés','Warehouse · San Andrés'],courier:['Mensajero','Courier'],owner:['Dueño','Owner'],customer:['Cliente','Customer']})[r]||[r,r],l);
 function markup(role,l,completed=[],interactive=false){
  return '<div class="guide-grid">'+(roles[role]||[]).map(id=>{const [title,steps]=entries[id],done=completed.includes(id);return `<details class="guide-module" ${done?'data-complete="yes"':''}><summary><span><strong>${e(pick(title,l))}</strong><small>${steps.length} ${l==='es'?'pasos':'steps'}${done?' · '+(l==='es'?'Completado':'Completed'):''}</small></span><span aria-hidden="true" class="guide-chevron">+</span></summary><ol>${steps.map(s=>'<li>'+e(pick(s,l))+'</li>').join('')}</ol>${interactive&&!done?`<button class="st-btn st-primary" data-training="${id}">${l==='es'?'He leído este módulo':'I have read this module'}</button>`:''}</details>`}).join('')+'</div>'
 }
 window.AtlasGuides={markup,roles,roleName};
})();

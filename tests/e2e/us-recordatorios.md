# E2E — Recordatorios de cita, avisos y sede (070)

Guion de comportamiento observable. Automatizado en
`scripts/e2e-recordatorios.mjs`: con la app viva y los mocks encendidos,
`pnpm test:e2e:recordatorios` lo conduce y sale distinto de cero si algo
falla. Cada tarea de la 070 agrega aquí su sección, con el mismo nombre que su
función `seccionX()` en el script.

**Requisitos**: app en `localhost` con `AGENDA=on`, `WA_MOCK_ENABLED=true`,
`META_GRAPH_BASE_URL` → wa-mock, `OPENROUTER_BASE_URL` → ai-mock y la BD
migrada. El navegador del arnés corre en `Asia/Tokyo` y el negocio en
`America/Bogota`: todo lo que se pinte tiene que salir en la hora del NEGOCIO.

Si antes corrió otro arnés o se recreó la base, **reinicia la app**: el servidor
recuerda la organización que atiende el cerebro y cuenta las altas de cuentas
(10 cada 10 minutos). Sin reiniciar, `/api/bot/*` responde 404 y las altas de
operadores, 422.

---

## Preparación (`seccionPreparacion`)

1. La app responde `GET /api/health`.
2. Entra el propietario (se registra si la instancia está vacía) y la agenda
   está encendida.
3. Se vacía el wa-mock (`DELETE /api/dev/wa-mock/outbox`; reinicia todo su
   estado, por eso va antes de conectar) y `GET` devuelve el outbox vacío.
4. Se conecta WhatsApp contra el wa-mock (Ajustes → WhatsApp).
5. Agenda: lunes a viernes de 09:00 a 18:00 en `America/Bogota`, con enlace
   fijo.
6. Existen las sedes **Centro** y **Norte** (se crean si faltan).
7. **Ana Pérez** escribe por `POST /api/dev/wa-mock/inbound` y aparece su
   conversación en la bandeja; el arnés guarda `contactId` y `conversationId`.
8. El mensaje de **esta** corrida aparece en el hilo de Ana (la conversación
   puede venir de una corrida anterior): las secciones siguientes cuentan con
   una ventana de 24 h recién abierta.

## Sede en la API y en el título (`seccionSede`)

La instancia tiene además «Sede principal» (la predeterminada). El arnés pone el
hilo de Ana en **Centro** y el propietario lo toma, para poder agendarle.

1. `GET /api/calendar/availability` ofrece en `opciones.sedes` las sedes activas,
   cada una solo con `{id, nombre}`.
2. Agendar a Ana con `sedeId` de **Norte** ⇒ 201; el detalle y la lista traen
   `sede.nombre = "Norte"` y `tituloMostrado` termina en « · Norte».
3. Esa cita cuenta como cita pendiente para la baja de **Norte** (no de Centro,
   la sede del contacto).
4. Sin `sedeId`, la cita toma la sede del hilo (Centro). Un bloqueo no tiene sede.
5. `sedeId` de la organización **B** ⇒ 422 «Sede no válida» y el horario sigue
   libre; B no aparece entre las sedes ofrecidas a A.
6. En **B**, con una sola sede, la cita guarda su sede y el título sigue siendo
   «Cita — nombre».
7. Con el conector Google (google-mock), el evento creado lleva el mismo título
   que muestra Citas.
8. Al salir, el arnés cancela las citas de A, deja el enlace fijo y borra B.

## Sede en Agendar y en Citas (`seccionSedeUI`)

En el navegador, como propietario y con el hilo de Ana en **Centro** y a su
cargo. El conector queda en Google (google-mock) para ver el título del evento.
Las citas van a un día que no tenga otras.

1. «Agendar cita» muestra **Sede**, con «Automática (la del chat)» primero y
   luego cada sede activa; empieza en «Automática». La ayuda del título dice
   «Vacío usa «Cita — nombre · Sede».».
2. Al elegir **Norte**, el ejemplo del título pasa a «Cita — Ana Pérez · Norte»;
   la reserva se envía con esa sede.
3. El detalle se titula «Cita — Ana Pérez · Norte» y agrega «Sede: Norte».
4. En semana, día y mes, en escritorio y a 390 px, la celda dice «Ana Pérez
   · Norte» (sin «Cita — »): la sede sale entera —ni recortada ni tapada— y al
   nombre le queda sitio. El nombre accesible y `title` llevan el título
   completo. La lista muestra «Cita — Ana Pérez · Norte»; a 390 px un título
   largo baja de línea en vez de recortarse, así que la sede del final se lee.
   Para nada de esto Citas pide sedes ni disponibilidad aparte.
5. El diálogo siguiente vuelve a «Automática»: no se envía sede y la cita toma
   la del chat (**Centro**).
6. Con un título escrito a mano («Control») la celda dice «Control · Norte» y el
   detalle sigue diciendo con quién es.
7. Un bloqueo conserva su etiqueta (su nota) y su detalle no habla de sede.
8. A 390 px, la celda de mes llena crece («+1 más») en vez de montarse sobre la
   semana siguiente.
9. En **B**, con una sola sede, no aparece el selector; el ejemplo y la ayuda
   del título no nombran sede; la celda dice solo «Beto Control», el título
   completo sigue siendo «Cita — Beto Control» y el detalle no tiene «Sede:».
10. Al salir, el arnés cancela las citas de A, deja el enlace fijo y borra B.

Con `CAPTURAS_DIR=<carpeta>` el arnés guarda cada pantalla en claro, oscuro y a
390 px de ancho, para revisarlas a ojo.

## Agendar eligiendo sede como operador (`seccionSedeOperador`)

1. El propietario crea una persona operadora de **Centro**; entra, se pone en
   línea y recibe el hilo de Ana.
2. Desde ese hilo agenda eligiendo **Norte** ⇒ la reserva se envía con esa sede.
3. En su Citas la celda muestra « · Norte» y el detalle «Sede: Norte».
4. Al salir, el arnés cancela la cita, el propietario recupera el hilo y la
   persona sale del equipo.

## Ajustes de recordatorios (`seccionAjustes`)

Por la API (`GET`/`PUT /api/calendar/recordatorios`). La pantalla llega con R08.

1. Sin fila en `ajustes_recordatorios` ⇒ `activos: false`,
   `minutos: [10080, 1440, 60]`, `vigentesDesde: null`, respaldo «paciente» y
   `sedesMultiples: true`.
2. `PUT {activos: true}` sin plantilla ⇒ 422 `plantilla_requerida`.
3. Se crea `recordatorio_cita` (4 variables). Pendiente de Meta ⇒ 422
   `plantilla_no_aprobada`; aprobada en el wa-mock, `GET` la ofrece en
   `plantillas` con su cuerpo y `variables: 4`.
4. 3 variables ⇒ 422 `variables_incompletas`; `hora_anterior` en el
   recordatorio ⇒ 422 `variable_invalida`; `minutos: [10]` ⇒ 422
   `minutos_invalidos`. Ningún rechazo deja nada guardado.
5. Con la plantilla y las 4 variables ⇒ 200. `vigentesDesde` lo pone el
   servidor (el que mande el cliente se ignora) y `GET` devuelve lo guardado.
6. Los mismos minutos en otro orden (con repetidos) se normalizan y
   `vigentesDesde` se conserva; el respaldo se guarda recortado y la dirección
   en blanco queda vacía. Cambiar la lista estando encendidos mueve
   `vigentesDesde`; apagar lo conserva.
7. Una persona **operadora** ⇒ 403 en `GET` y `PUT`, y nada cambia.
8. La organización **B** sigue en los valores por defecto y no ve las
   plantillas de A; una plantilla aprobada de B en un `PUT` de A ⇒ 422
   `plantilla_no_aprobada`.
9. Al salir, el arnés saca a la operadora, borra B y borra los ajustes de A:
   los recordatorios quedan apagados.

### Meta rechaza después una plantilla elegida (dentro de `seccionAjustes`)

Corre antes de la organización B.

1. Encendida, con `cita_cancelada` aprobada como plantilla de cancelación; Meta
   la rechaza. `PUT {nombreRespaldo}` ⇒ 200 y la elección se conserva.
2. Meta rechaza también `recordatorio_cita`. `PUT {activos: false}` ⇒ 200.
3. `PUT {activos: true}` ⇒ 422 `plantilla_no_aprobada`.
4. `cita_reprogramada` pendiente como reprogramación: sin todas sus variables
   ⇒ 422 `variables_incompletas`; completa ⇒ 200 y queda elegida con su mapeo.
   Meta la rechaza y se quita; volver a elegirla ⇒ 422
   `plantilla_no_aprobada`.
5. `recordatorio_cita` vuelve a quedar aprobada.

## Un envío automático no le contesta a nadie (`seccionAutomaticos`)

Para fijar las horas a mano, el guion escribe la fila como la deja
`sendTemplate`.

1. Un paciente nuevo escribe; por SQL se lleva a hace 23 h 30 min.
2. Sale un mensaje `automatico` y mueve la última actividad del hilo.
3. `GET /api/conversations/{id}/esperas` sigue diciendo que el cliente espera
   desde que escribió, y `GET /api/analytics/hygiene` lo lista en las ventanas
   por vencer.
4. El propietario toma el hilo y responde ⇒ nadie espera y sale de la lista.

## Barrido de recordatorios (`seccionRecordatorios`)

El arnés corre cada barrido a la hora que quiere con
`POST /api/dev/recordatorios/barrer {ahora}` (solo con mocks). El worker del
servidor barre además con el reloj de verdad: para que no se cruce, toda cita
queda entre 50 h y 6 días y medio, así que ninguno de sus recordatorios vence
de verdad antes de un día y el de 1 semana ya había pasado al agendarla.

Recordatorios encendidos (`[10080, 1440, 60]`) con `recordatorio_cita`:
«Hola {{1}}, te recordamos tu cita en {{2}} a las {{3}} del {{4}}…».

1. Cita de Ana, barrido un día antes ⇒ `enviados: 1`. En el outbox, una sola
   plantilla `recordatorio_cita` a Ana con 4 parámetros, ninguno vacío, el
   primero «Ana Pérez», y la hora y la fecha de la cita en la zona del negocio.
   `biz_opaque_callback_data` es el id (`env_…`) de su fila, que queda
   `enviado` con `message_id`. En el hilo el mensaje es `automatico` y en la
   pantalla lleva la etiqueta **«Automático»**.
2. El mismo barrido otra vez ⇒ `enviados: 0` y el outbox no cambia.
3. Un paciente cuyo nombre es **+57 300 000 0000** ⇒ su recordatorio dice
   «Hola paciente».
4. Una cita cancelada antes de su hora de envío ⇒ no sale ni se anota nada.
5. Una cita movida ⇒ a la hora del recordatorio viejo no sale nada; a la del
   nuevo sale uno, con la hora y la fecha nuevas, y queda una sola fila.
6. Una cita del **Laboratorio** (escrita a mano) ⇒ no sale, no cuenta en el
   resumen y no deja fila.
7. Recordatorios apagados ⇒ `organizaciones: 0` y no sale nada.
8. Aun apagados, una fila `enviando` de hace 11 minutos queda
   `incierto/sin_confirmacion`; una de hace 9 no se toca.
9. Al salir, el arnés borra las filas escritas a mano y los datos del
   Laboratorio, borra los ajustes de A y cancela sus citas.

## Contacto sin recordatorios (`seccionContactoSinRecordatorios`)

Con los recordatorios encendidos y el hilo de Ana a cargo del propietario.

1. En el panel del contacto, junto a «IA en esta conversación», el interruptor
   **«No enviar recordatorios»** empieza apagado. Tocarlo envía
   `PATCH /api/contacts/{id} {sinRecordatorios: true}`; al recargar sigue
   marcado y `GET` lo devuelve.
2. Cita de Ana; barrido un día antes ⇒ `omitidos: 1`, no sale nada y la fila
   queda `omitido/contacto_sin_recordatorios`.
3. Desmarcarlo ⇒ `false`. El mismo barrido no reenvía ese recordatorio ni toca
   su fila; el de 1 hora sí sale a su hora.
4. Lo que llega tarde no cuenta. Una lectura del contacto pedida antes de
   guardar y entregada después no deshace lo guardado. Un guardado de Ana que
   falla cuando ya se mira a otro contacto no cambia su interruptor ni le
   muestra el error. Una lectura de Ana entregada cuando ya se mira a otro no
   pinta sus notas en el panel del otro. Mientras carga otro contacto no se
   ofrece mover la etapa, y una lectura de Ana que llega tarde no cambia de
   quién es la etapa: tocarla mueve el lead del contacto a la vista.
5. Si la lectura del contacto falla, el interruptor queda sin poder tocarse y
   dice «No pudimos leer este dato» (no «Recibe los que tengas
   configurados»); las notas y su botón quedan bloqueados, con el aviso «No
   pudimos cargar el contacto…», y lo guardado no se pierde. Con la siguiente
   lectura buena todo se habilita y las notas aparecen como estaban.
6. El propietario finaliza la atención y deja de llevar el hilo ⇒ lo cambia
   igual (200); al operador se le niega (`us-roles-sedes.md`). Si el servidor
   rechaza el cambio, el interruptor vuelve atrás y dice el motivo.
7. Al salir, el arnés recupera el hilo, deja la casilla apagada, borra los
   ajustes de A y cancela la cita.

## Recordatorios en el detalle de la cita (`seccionRecordatoriosEnCita`)

Con los recordatorios encendidos. `GET /api/bookings/{id}` trae `booking.envios`
y `booking.recordatoriosActivos` (la lista de citas, no), y el detalle en Citas
lo muestra en **«Recordatorios»**, una línea por fila y con las horas en la zona
del negocio.

1. Cita de Ana a menos de una semana: «1 semana antes · No se envió: ya había
   pasado al agendar», 1 día y 1 hora pendientes. Tras el barrido de un día
   antes: «1 día antes · Enviado 5 dic, 3:46 a. m.» (la hora en que salió) y
   «1 hora antes · Pendiente».
2. Una cita agendada hoy para el primer hueco libre: la de 1 semana dice «No se
   envió: ya había pasado al agendar».
3. Con «No enviar recordatorios», antes de que barra nadie: «1 hora antes · No
   se enviará: el paciente no los quiere». Barrido a su hora: «1 hora antes ·
   Omitido: el paciente no los quiere».
4. La cita movida ya no muestra los del horario anterior. Si Meta rechaza la
   plantilla, lo que viene dice «En pausa: La plantilla «recordatorio_cita» aún
   no está aprobada por Meta» (después se vuelve a aprobar).
5. Escritos a mano un recordatorio en `reintentar` y dos avisos: «Pendiente:
   WhatsApp desconectado, se reintenta», y los avisos al final, en orden:
   «Aviso de reprogramación · Enviado … · por Operador E2E» y «Aviso de
   cancelación · No se envió: WhatsApp estaba desconectado · por Operador E2E».
6. Se quita el de 1 hora de la lista ⇒ «No salió: WhatsApp estaba
   desconectado».
7. Con los recordatorios apagados no se deduce ninguna fila: `envios` trae solo
   lo registrado y `recordatoriosActivos: false`; el detalle dice una vez «Los
   recordatorios están apagados» y debajo el historial. Al encenderlos vuelven
   las líneas por antelación y el aviso se va.
8. Cancelada, no queda nada pendiente: solo lo registrado. Con los
   recordatorios apagados, una cita nueva y sin historial muestra únicamente
   «Los recordatorios están apagados», sin «En pausa».
9. Al salir, el arnés borra las filas escritas a mano, borra los ajustes de A y
   cancela las citas.

## Conciliar un envío incierto (`seccionConciliar`)

El id del registro (`env_…`) vuelve en `biz_opaque_callback_data` de los estados
de Meta. `POST /api/dev/wa-mock/status {waMessageId, status,
biz_opaque_callback_data}` lo reenvía al webhook; el webhook se procesa después
de contestarle, así que el arnés espera a que quede `procesado`.

1. Cita de Ana; barrido un día antes ⇒ sale el recordatorio.
2. Un estado que llega por el número de A con el id de un envío `incierto` de
   otra organización (escrita a mano) no toca esa fila.
3. La respuesta de Meta «se pierde»: por SQL la fila queda
   `incierto/meta_unavailable` y se borra su mensaje. El detalle dice «1 día
   antes · Incierto: Meta no confirmó».
4. Un `failed` de su id la cierra como `fallido/meta_error`, sin cambiar su
   hora, y el detalle dice «1 día antes · No se envió: Meta lo rechazó». Puesta
   otra vez en `incierto`, un `delivered` la pasa a `enviado`, sin motivo, sin
   cambiar su hora y sin crear mensajes; el detalle dice «1 día antes ·
   Enviado …» y el barrido no lo repite. (`message_id` queda vacío: ningún
   mensaje del hilo tiene ese id de Meta.)
5. Otro estado sobre la fila ya enviada no la cambia. Puesta en `enviando`, un
   `sent` también la deja `enviado`.
6. Al salir, borra la organización de control, las filas escritas a mano, los
   ajustes de A y cancela la cita.

## Un envío que Meta rechaza después (`seccionFalloTardio`)

1. Cita de Ana; barrido un día antes ⇒ sale el recordatorio y
   `GET /api/bot/context` lo lista en `recordatoriosEnviados`.
2. Meta manda `failed` de ese mensaje (con su id) ⇒ el detalle dice «1 día
   antes · No se envió: Meta lo rechazó», sin hora de envío, y el contexto del
   cerebro ya no lo lista. La fila sigue `enviado` y el barrido no lo repite.
3. Con las plantillas de aviso, cancelar con notificar ⇒ sale el aviso; Meta lo
   rechaza después ⇒ el detalle lo da por fallido, y pedirlo otra vez no manda
   otro: `ya_reclamado` / `aviso_ya_intentado` (no «ya se le había avisado»).
4. Al salir, borra los ajustes de A y cancela la cita.

## Ajustes → Agenda → Recordatorios (UI) (`seccionPantallaRecordatorios`)

La tarjeta **«Recordatorios y avisos»**, como propietario. El arnés empieza sin
las tres plantillas sugeridas (ni en la base ni en el wa-mock) y sin ajustes.

1. `GET /api/calendar/recordatorios` trae `negocio`, el nombre que usa la vista
   previa. Si la primera lectura al abrir llega tarde (en desarrollo React pide
   dos veces), no pisa lo que ya se está escribiendo.
2. Recién abierta: apagada, con 1 semana, 1 día y 1 hora; el interruptor no se
   deja encender y debajo dice «Elige la plantilla en Ajustes → Agenda →
   Recordatorios». Con WhatsApp desconectado, «Crear plantilla sugerida» dice
   en su bloque «Conecta tu número de WhatsApp primero» y el resto del
   formulario sigue como estaba; el guion vuelve a conectar.
3. «Crear plantilla sugerida» en **Recordatorio**, **Cancelación** y
   **Reprogramación** crea las de plan §7 (utilidad, español, un ejemplo por
   variable) y quedan elegidas, con las variables asignadas y «Pendiente de
   Meta»; la lista dice «(pendiente de Meta)» y la vista previa las llena con
   una cita de ejemplo. Sigue sin dejarse encender: «La plantilla
   «recordatorio_cita» aún no está aprobada por Meta».
4. Guardar mientras Meta revisa guarda las tres pendientes con su mapeo. Al
   recargar siguen elegidas, cada bloque dice «Meta aún la revisa. Puedes
   guardarla ya: no se envía hasta que la apruebe.» y tampoco se deja encender.
5. Si «Actualizar estado» no puede releer las plantillas, el bloque dice «No se
   pudieron leer las plantillas: vuelve a intentarlo». Meta las aprueba y
   «Actualizar estado» las trae aprobadas: el error se va y ya se deja
   encender.
6. La lista queda en **«2 días, 3 horas»**. Con 5 recordatorios no deja agregar
   el sexto («Máximo 5 recordatorios»).
7. **«10 minutos»** muestra en línea «Cada recordatorio va entre 15 minutos y 8
   semanas antes»; guardarlo ⇒ 422 con ese mensaje, sin perder lo escrito ni
   guardar nada.
8. Encender y **Guardar** ⇒ el cliente no manda `vigentesDesde`. Al recargar,
   persisten el interruptor, la lista, las tres plantillas con su mapeo, el
   nombre de respaldo y la dirección. A 390 px nada se sale por los lados.
9. Encendidos y con la plantilla sana, dejar una variable sin asignar dice
   solo qué falta, sin «En pausa». Quitar la plantilla de reprogramación ofrece
   **«Usar plantilla sugerida»**, no crearla otra vez. «Fecha anterior» solo se
   ofrece en la reprogramación.
10. Una variable sin asignar ⇒ 422 «Faltan variables por asignar en la
    plantilla «cita_cancelada»», y lo escrito sigue en la pantalla.
11. Meta rechaza la de recordatorio: la tarjeta dice «En pausa: …» y **apagar se
    guarda** aun con la lista y un mapeo a medias, que quedan en la pantalla
    con su aviso. Apagados, no se deja encender.
12. Un **operador** no tiene Ajustes → Agenda (404) ni la tarjeta.
13. Al salir, el arnés retira al operador y borra los ajustes de A.

La tarjeta tampoco existe con `AGENDA` apagada: eso lo cubre
`tests/unit/recordatorios-pantalla.test.ts` (el servidor de desarrollo no
cambia de bandera en caliente).

## Avisar al cancelar o mover (`seccionAvisos`)

Por la API, con las plantillas `cita_cancelada` y `cita_reprogramada` aprobadas
y asignadas y los **recordatorios apagados** (avisar no depende de ellos).

1. El detalle de una cita de Ana trae `avisos.cancelacion` y
   `avisos.reprogramacion` disponibles, sin motivo.
2. `PATCH {action:"cancel", notificar:true}` ⇒ 200 con `aviso.estado:
   "enviado"`; sale `cita_cancelada` a su teléfono con su nombre, la hora y la
   fecha. Repetirlo ⇒ 200, `aviso.estado: "ya_reclamado"` y ningún mensaje más.
3. El detalle guarda un solo aviso, con quien lo disparó; en el hilo queda como
   mensaje **automático**, sin autor.
4. `{action:"reschedule", notificar:true}` ⇒ 200 y sale `cita_reprogramada` con
   la fecha y la hora nuevas.
5. Mover con `notificar:false` o sin el campo ⇒ nada sale y no viene `aviso`.
6. Volver, con notificar, a un horario que ya se avisó ⇒ la cita se mueve y no
   sale un segundo aviso (`ya_reclamado` / `ya_avisado`).
7. El hilo de Ana pasa a una operadora: el **propietario** mueve y luego cancela,
   con notificar, una cita de ese hilo; los dos avisos salen y el hilo conserva
   su responsable y el estado de la IA. Cuando el propietario recupera el hilo,
   la operadora ya no puede mover una cita de Ana: 403, y el error le dice que
   tome la conversación.
8. Sin plantilla de cancelación ⇒ el detalle da el motivo «Elige la plantilla
   en Ajustes → Agenda → Recordatorios»; cancelar con notificar ⇒ 200, la cita
   queda cancelada, nada sale y el aviso queda omitido (`plantilla_no_lista`).
9. Una cita del **Laboratorio** (escrita a mano): el detalle no ofrece avisar
   («Cita del Laboratorio: no se avisa por WhatsApp») y, aunque se pida, no
   sale nada ni queda registro.
10. `notificar` que no es booleano ⇒ 422.

## Confirmar y notificar en Citas (`seccionAvisosUI`)

La prueba de aceptación de la pantalla, como **operadora** responsable del hilo
de Ana, con las plantillas de aviso aprobadas.

1. «Cancelar cita» pregunta «¿Cancelar la cita de Ana Pérez el {fecha} a las
   {hora}?», en la hora del negocio, con «Notificar al paciente por WhatsApp»
   **marcada**. Con el diálogo abierto, Shift+Tab nunca cae en el panel de la
   cita («Realizada», «No asistió», los horarios). «Volver» y Escape cierran
   solo el diálogo y el foco vuelve al botón (o al horario) que lo abrió; hecho
   el cambio, queda en el botón de cerrar el panel. La cita sigue agendada y no
   se envía nada.
2. Confirmar con la casilla ⇒ mientras corre, ni «Cancelando…», ni «Volver», ni
   la casilla se dejan tocar, y sale **un** solo `PATCH`; la cita queda
   cancelada, sale `cita_cancelada`, el detalle anota «Aviso de cancelación ·
   Enviado … · por Ursula Operadora» y el hilo lo muestra como **«Automático»**.
3. Confirmar sin la casilla ⇒ se cancela y no sale nada.
4. «Reprogramar» y elegir una hora abre «¿Mover la cita de Ana Pérez al {fecha
   nueva} a las {hora nueva}?». «Volver» no mueve nada y deja el selector
   abierto. «Mover cita» con la casilla ⇒ el aviso trae la hora nueva.
5. Volver a la hora original (avisa) y otra vez a la que ya tuvo aviso ⇒ la
   mueve, no repite el mensaje y el panel dice «La cita quedó movida. No le
   enviamos otro aviso: ya se le había avisado de este horario. Si hace falta,
   escríbele desde la conversación. Puede que su último mensaje diga otra hora:
   confírmasela desde la conversación.»
6. Meta rechaza la plantilla con el diálogo abierto ⇒ la cita se cancela igual
   y el panel avisa, sin bloquear, «La cita quedó cancelada, pero no pudimos
   avisarle: la plantilla del aviso no está lista (revísala en Ajustes →
   Agenda)».
7. Con la plantilla de cancelación sin aprobar ⇒ casilla deshabilitada y sin
   marcar, con «La plantilla «cita_cancelada» aún no está aprobada por Meta».
8. Si el detalle no se puede leer al abrir el diálogo, la casilla queda
   deshabilitada («No pudimos comprobar si se le puede avisar por WhatsApp») y
   «Cancelar cita» sigue disponible.
   Una cita cuya hora **ya pasó** (movida a ayer por SQL): al cancelarla la
   casilla viene **sin marcar** y se puede marcar; confirmada tal cual, no sale
   nada. Al moverla, en cambio, viene marcada.
9. Como propietario, una cita del **Laboratorio** ⇒ casilla deshabilitada con
   «Cita del Laboratorio: no se avisa por WhatsApp».
10. «Quitar bloqueo» sigue siendo inmediato: sin diálogo ni aviso.
11. El propietario mueve una cita del hilo de la operadora sin tomarlo ⇒ sin
    error, el aviso trae la hora nueva y el hilo sigue con ella.

Con `CAPTURAS_DIR` guarda el diálogo (cancelar, mover, sin plantilla,
Laboratorio), las dos advertencias y el aviso en el hilo, en claro, oscuro y a
390 px.

## El cerebro: agendar y leer recordatorios (`seccionBot`)

Con la llave `BOT_API_KEY` contra `/api/bot/*` (organización A) y los
recordatorios encendidos. El hilo de Ana está en **Centro**.

1. `GET /api/bot/profile` trae `agenda.recordatorios = { activos: true,
   antes: ["1 semana", "1 día", "1 hora"] }`. Si Meta rechaza
   `recordatorio_cita`, el perfil dice `activos: false` con la misma lista (no
   promete lo que no sale); el arnés la vuelve a aprobar.
2. El cerebro pide horarios (`GET /api/bot/availability`) y reserva con
   `recordatoriosAceptados: "no"` ⇒ 422 y no agenda.
3. Reserva con `recordatoriosAceptados: false` ⇒ 201; al barrer a un día de la
   cita no sale nada y queda `omitido/cita_sin_recordatorios`.
4. Reserva sin el campo ⇒ 201. `GET /api/bot/context` trae en `booking.next`
   `sede: "Centro"` y `recordatoriosEnviados: []`, y `contact.sinRecordatorios:
   false`. Al marcar «No enviar recordatorios» en la ficha de Ana el contexto
   dice `true`; el arnés la desmarca.
5. Al barrer a un día de la cita le sale `recordatorio_cita` a Ana, y el
   contexto lo lista: `{ antes: "1 día", enviadoAt }`.
6. El cerebro mueve la cita (`PATCH /api/bot/bookings`) ⇒ el contexto ya no
   lista el recordatorio del horario anterior. Una cita sin sede sigue saliendo,
   con `sede: null`.
7. Apagados y con la lista `[120, 2880]`, el perfil dice `{ activos: false,
   antes: ["2 días", "2 horas"] }`.
8. En una conversación del **Laboratorio**, con los recordatorios encendidos y
   aunque mande `recordatoriosAceptados: true`, la cita queda de prueba: el
   barrido no manda nada ni registra nada.
9. Al salir, el arnés cancela sus citas, deja los ajustes sin fila (apagados) y
   borra el hilo del Laboratorio.

## Cancelar mientras sale el recordatorio (`seccionCarreraCancelar`)

Con los recordatorios encendidos, diez veces: una cita de Ana y, a la vez, el
barrido a un día de ella y `PATCH /api/bookings/{id} {action: "cancel"}` (la
cancelación sale 0, 6, 12… 54 ms después, para cruzarse en puntos distintos).

1. En cada una sale a lo sumo un recordatorio, y la cita queda cancelada.
2. Su fila es `enviado`, con `message_id` y un mensaje en el outbox con su id; o
   `omitido/cita_cambio` sin mensaje; o no hay fila (la cancelación llegó antes
   de que el barrido leyera la cita) y tampoco mensaje.
3. Ninguna queda `enviando`. El arnés imprime cuántas cayeron en cada desenlace.

## Recorrido completo por la UI (`seccionRecorrido`)

El camino entero de una vez, con la misma paciente. De cero: sin las tres
plantillas sugeridas y con los ajustes sin fila. El arnés imprime los ids
sintéticos (contacto, cita, registros `env_`, mensajes y `wamid` del mock).

1. En Ajustes → Agenda → Recordatorios: crear las tres plantillas sugeridas,
   aprobarlas (mock), «Actualizar estado», encender y guardar ⇒ activos con 1
   semana, 1 día y 1 hora y las tres plantillas elegidas.
2. Desde el hilo de Ana, **Agendar** eligiendo la sede **Norte**, a entre 8 y 13
   días (para que el de 1 semana todavía le toque).
3. Barrer a 1 semana, 1 día y 1 hora de la cita ⇒ cada vez sale un solo
   `recordatorio_cita` con el nombre, la hora y la fecha.
4. En Citas, el detalle dice «Sede: Norte» y los tres como «… antes · Enviado …».
5. **Reprogramar**, elegir la hora y, con «Notificar al paciente por WhatsApp»
   marcado, **Mover cita** ⇒ sale `cita_reprogramada`; los tres vuelven a
   «pendiente» para el horario nuevo.
6. **Cancelar cita** con aviso ⇒ sale `cita_cancelada`; al barrer a un día del
   horario nuevo no sale nada.
7. En la ficha de Ana, marcar «No enviar recordatorios» y agendarle otra cita ⇒
   al barrer a 1 semana no sale nada y queda
   `omitido/contacto_sin_recordatorios`.
8. Al salir, el arnés desmarca la baja, deja los ajustes sin fila y cancela sus
   citas.

## 072 · Meta no contesta (`seccionMetaNoContesta`)

Va al final del guion (después de `seccionRecorrido`). El wa-mock deja
«colgado» el número —`POST /api/dev/wa-mock/revisar` con
`{ "colgadas": ["PN-E2E-070"] }`—: tarda 20 s en contestar, más que el límite
de 15 s del CRM, también con los envíos, y anota lo que le llega antes de
esperar («salió, pero la respuesta se perdió»). Con los recordatorios y los
avisos encendidos, dos citas de Ana a menos de 23 h una de otra: con la hora
del barrido a un día de la segunda, vencen los dos recordatorios de 1 día y
nada más.

1. **M2.1–M2.3** Con Meta colgado, un barrido: el recordatorio que no obtuvo
   respuesta queda `incierto` con motivo `meta_unavailable`; el otro no se
   reclama en ese barrido (no tiene fila y el resumen cuenta un solo incierto y
   ningún enviado); sale un solo mensaje al mock; y el barrido termina en
   menos de 25 s.
2. **M2.4–M2.5** Con Meta de vuelta, otro barrido: sale solo el pendiente, una
   vez, y el incierto no se reintenta. Ninguna fila queda `enviando`.
3. **M1.3** En Citas, **Reprogramar** con la casilla de aviso marcada y Meta
   colgado: la cita se mueve, el diálogo cierra en menos de 25 s y el panel
   dice «La cita quedó movida. No sabemos si le llegó el aviso: revisa la
   conversación.».
4. **M1.1–M1.2** **Cancelar cita** con la casilla marcada y Meta colgado: la
   cita queda cancelada, el diálogo cierra en menos de 25 s, el aviso es
   `incierto` y el panel dice «La cita quedó cancelada. No sabemos si le llegó
   el aviso: revisa la conversación.».
5. **M1.4** Cuando Meta vuelve, cada aviso salió una sola vez y su registro
   sigue `incierto`: nada se reintenta solo.
6. Al salir, el arnés quita el cuelgue, deja los ajustes sin fila y cancela
   sus citas.

## Con la agenda apagada (`pnpm test:e2e:recordatorios:sin-agenda`)

Guion aparte (`scripts/e2e-recordatorios-sin-agenda.mjs`): la app tiene que
arrancar sin agenda. La variable del proceso manda sobre `.env`, así que el
archivo no se toca:

```bash
AGENDA=off pnpm dev --port 3270 > /tmp/sin-agenda.log 2>&1 &
DEV_LOG=/tmp/sin-agenda.log pnpm test:e2e:recordatorios:sin-agenda
```

Al terminar, reinicia la app como siempre.

1. `/api/health` dice `features.agenda: false`.
2. El log de ese arranque no trae «[boot] recordatorios de cita»: el barrido no
   arranca.
3. `GET` y `PUT /api/calendar/recordatorios` y
   `POST /api/dev/recordatorios/barrer` ⇒ 404.
4. Ajustes no ofrece «Agenda», `/settings/calendar` ⇒ 404 sin la tarjeta
   «Recordatorios y avisos», y el panel del contacto no ofrece «No enviar
   recordatorios».
5. `GET /api/bot/profile` no trae `agenda` y `GET /api/bot/context` no trae
   `contact.sinRecordatorios`.

La otra mitad, el **Laboratorio** con la agenda encendida, ya la cubre
`pnpm test:e2e:recordatorios`: una cita de prueba con el recordatorio vencido
no sale ni deja registro (`seccionRecordatorios`, `seccionBot`), y su detalle
no ofrece avisar (`seccionAvisos`, `seccionAvisosUI`).


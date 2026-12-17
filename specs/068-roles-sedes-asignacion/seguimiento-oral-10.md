# Oral 10 · Seguimiento de la prueba de atención y agenda

**Actualizado el 3 de diciembre de 2026.** El recorrido de lanzamiento termina cuando el cliente recibe su enlace de Meet o un aviso comprensible, y cuando una persona puede responder al pedir atención humana. El equipo debe poder demostrar ambos resultados desde WhatsApp.

El seguimiento anterior registró una prueba satisfactoria de Calendar y Meet y citó Oral 10 v2.7.0, commit `6d04044`. En una conversación posterior, el cliente intentó agendar y no recibió enlace ni aviso. Al pedir una persona apareció la etiqueta de atención humana, pero el propietario no pudo responder y Operador 2 no encontró el hilo. La causa del fallo de atención humana sigue abierta. Registrar el SHA de `/api/health` y la versión del cerebro que atiende en cada reproducción.

| Prioridad | Lo que reportó el usuario | Se cierra con |
|---|---|---|
| P0 | Cita sin enlace ni explicación después de una conversación larga | A1–A3 · cliente informado y entrega verificada |
| P0 | El propietario ve la etiqueta de atención humana y no puede contestar | H1–H2 · respuesta recibida por el cliente |
| P0 | Operador 2 de la sede principal no encuentra la conversación | H1, O1–O3 · mismo hilo visible en la vista correcta |
| P1 | El propietario no sabe qué sede está viendo | S1–S2 · filtro de bandeja y sede del hilo distinguibles |
| P1 | El propietario necesita dar de baja miembros | E1–E3 · acceso revocado y trabajo recuperable |
| P1 | Faltan cambio y recuperación de contraseña | C1–C3 · ambos recorridos verificados por separado |
| P1 | Una instancia configurada aún presenta el formulario público de alta | R1–R2 · registro cerrado antes de mostrar el formulario |

El 2 de diciembre, el responsable confirmó que el incidente de reserva quedó resuelto. A1–A2 quedan cerradas por ese reporte. A3 se verificó por separado con el retraso simulado que pide la casilla.

## Preparación para QA

Usar local con los mocks. Durante el prelanzamiento, staging es opcional según el [flujo del fork](../../docs/flujo-del-fork.md). Para comprobar el comportamiento del cliente usar un contacto de prueba por el canal de WhatsApp, fuera del Laboratorio, que omite los conectores reales por diseño. Abrir sesiones distintas de propietario y de **Operador 2**, vinculado a la sede principal. Usar su credencial por el canal privado de pruebas. Preparar también un operador de otra sede como control. Para comparar los dos recorridos P0 usar el mismo identificador de hilo en las dos sesiones y registrar la hora local.

Cada casilla se trabaja y verifica por separado. En la incidencia anotar entorno, SHA, rol, sede o Recepción, filtro activo, identificadores de prueba, paso que falló y resultado que vio el cliente. Para agenda sirven el estado HTTP, la presencia de enlace y los últimos estados del saliente. Omitir contraseñas, tokens, enlaces privados de reunión y datos de pacientes. Registrar junto a cada casilla la evidencia disponible.

## P0 · Reserva y enlace de Google Meet

- [x] **A1 · Localizar dónde se interrumpió la reserva.** **QA.** En una conversación de varios turnos, pedir cita, recibir horarios, elegir uno ofrecido y confirmar. Seguir el mismo hilo en Citas y en el registro de llamadas del cerebro. Anotar si llamó a disponibilidad y a `POST /api/bot/bookings`, código de respuesta, `bookingId`, `linkPending`, presencia de `meetingLink`, evento de Calendar y saliente en WhatsApp. Si un paso falta, registrar el último que sí ocurrió. **Entrega:** distinguir entre reserva nunca solicitada, reserva rechazada, cita con enlace pendiente y enlace generado que el cliente no recibió.
- [x] **A2 · Corregir la confirmación en el componente que falló.** **Desarrollo, después de A1.** Con un hueco válido, el contrato devuelve 201. Si llega un enlace, el cerebro debe incluirlo en el mensaje de confirmación. Si ya se ocupó el hueco, ofrecer una alternativa. **QA:** comprobar una sola cita y un solo evento, abrir el enlace desde el mensaje recibido por el contacto de prueba y ensayar también el conflicto. Si falta el mensaje con una respuesta correcta del CRM, localizar la corrección en el consumidor del contrato o en el envío según la traza.
- [x] **A3 · Hacer visible una cita con enlace pendiente.** **Desarrollo + QA.** Simular demora de Google: la cita existe, `linkPending=true` y el cliente recibe confirmación del horario con aviso de enlace pendiente. El equipo ve la incidencia en Citas. Usar el reintento existente sobre la misma reserva; verificar que se recupera el enlace del mismo evento y que llega al cliente por el canal permitido. Registrar quién lo envió y el estado de entrega. Si el envío falla o la ventana cerró, la tarea de entrega sigue visible al equipo. Comprobar también el aviso de reconexión ante fallo de credenciales.

Puntos de entrada: [contrato de reservas](../../src/server/agenda/http.ts), [servicio y reintento de enlace](../../src/server/agenda/service.ts), [conector de Google](../../src/server/agenda/connectors/google.ts) y [guion de calendario](../../scripts/e2e-calendario.mjs).

## P0 · Del pedido de una persona a la primera respuesta

- [ ] **H1 · Reproducir el traspaso con un hilo identificado.** **QA.** Con la sede abierta, Operador 2 en turno y con cupo, pedir «quiero hablar con una persona». Anotar hora, llamada de handoff del cerebro, pausa de IA, ámbito vigente, estado de cola, responsable y vista que abre cada cuenta. Comparar con «Atención humana» en pantalla. Si falta sede en el número compartido, el destino esperado es Recepción. **Entrega:** registrar en qué transición difieren UI y servidor o en cuál se detiene el trabajo.
- [ ] **H2 · Tomar y contestar como propietario.** **Desarrollo + QA, después de H1.** Usar un hilo humano sin responsable y con ventana abierta. El propietario debe ver **Tomar conversación** junto al compositor, asumirlo y ver «A tu cargo». Comprobar que el compositor se habilita sin recargar y que el mensaje llega al contacto exactamente una vez. Si ya lo tiene Operador 2, mostrar el responsable antes de una toma explícita. Probar una versión obsoleta y una ventana cerrada: cada caso debe explicar la acción disponible. Conservar la validación de responsable en el servidor.
- [ ] **O1 · Distinguir visibilidad de asignación.** **QA + desarrollo.** En el hilo de H1, usar «Todas» en lugar de «No leídas». Revisar «Sin asignar» antes del reparto, «Mis conversaciones» tras asignar a Operador 2 y la búsqueda de «Toda la sede» si lo tomó otro colega. Verificar también un hilo ya leído. Acceder desde el contador «Sin asignar», independiente de las no leídas. **Aceptación:** el operador local encuentra el hilo según su estado; al obtener la asignación responde y el cliente recibe el mensaje. El operador de otra sede queda fuera de listado, URL, media y eventos.
- [x] **O2 · Corregir el indicador de turno y los candidatos.** **Desarrollo + QA.** En el perfil de la bandeja mostrar la presencia real que usa Equipo y permitir abrir el control de turno. Mantener las reglas de gracia por desconexión. Con el selector de asignación abierto en la sesión del propietario, pasar a Operador 2 de fuera de turno a disponible. Debe aparecer si es elegible. Distinguir candidatos ausentes por ámbito, turno o cupo de un fallo de carga, sin revelar miembros de otra sede. Cambiar su estado antes de confirmar y verificar que el servidor revalida y la UI explica el resultado.
- [ ] **O3 · Comprobar reparto y recuperación.** **Desarrollo + QA, después de H1 y O2.** Con Operador 2 como único elegible, el handoff asigna el hilo una vez. Con todos fuera de turno o al cupo, queda en «Sin asignar» y se reparte al recuperar capacidad. Repetir con sede cerrada y tras su apertura. Reintentar el mismo handoff y comprobar un único responsable y crédito. Si el reparto automático falla, probar asignación manual del propietario sobre el mismo estado para localizar la diferencia.

La [matriz 068](spec.md) permite al propietario o supervisor tomar trabajo y al operador atender lo asignado. El borrador anterior proponía **Tomar y responder** para operadores ante hilos sin asignar. Se conserva como decisión de producto pendiente. Si se aprueba, enmendar la matriz y probar dos tomas simultáneas frente al reparto automático, con turno, cupo, sede y permiso específico de Recepción. H2 y O1 pueden cerrarse con la política vigente.

Puntos de entrada: [control de atención del hilo](../../src/components/inbox/trabajo-hilo.tsx), [cambio de responsable](../../src/server/trabajo/operar.ts), [guarda del envío](../../src/server/inbox/escritura-hilo.ts), [reparto](../../src/server/trabajo/reparto.ts) y [presencia](../../src/server/equipo/presencia.ts).

## P1 · Sede visible en la bandeja

- [x] **S1 · Indicar el ámbito de la lista.** El propietario inicia en «Todas las sedes» y puede seleccionar la principal u otra autorizada. El operador ve el nombre de su sede; el supervisor elige entre las suyas. **QA:** combinar sede con «Sin asignar» y «Todas/No leídas». Lista, búsqueda y contadores deben describir la misma selección, incluso si el resultado es cero.
- [x] **S2 · Identificar la sede del hilo.** En el encabezado mostrar el nombre de la sede actual o «Recepción» si sigue sin destino. **QA:** con «Todas las sedes» activo, abrir dos hilos de sedes distintas y mover uno con una cuenta autorizada. Verificar el nuevo encabezado, la salida de la lista de origen y el corte del historial sin recargar.

## P1 · Baja y reactivación de un miembro

Se adopta la opción **Desactivar** ofrecida en el reporte. Conserva autorías, notas, oportunidades y cierres. En Ajustes → Equipo debe poder consultarse el estado del miembro.

- [x] **E1 · Desactivar y revocar acceso.** Solo el propietario puede confirmar la baja. Revocar sesiones, cerrar SSE, finalizar presencia y excluir al miembro de candidatos y nuevos accesos. Proteger al último propietario activo dentro de la transacción. **QA:** intentar con un supervisor, desactivar una cuenta ficticia con sesión abierta y comprobar siguiente solicitud, eventos y nuevo login; ensayar intentos concurrentes sobre el último propietario.
- [x] **E2 · Recuperar el trabajo de la persona desactivada.** En la misma baja, devolver a la cola de sede o Recepción el trabajo que requiere respuesta y activar el reparto tras el commit. Dejar «Esperando al cliente» sin responsable hasta el siguiente entrante, que se encola para cobertura. **QA:** preparar un hilo de cada estado, repetir la baja y comprobar que se puede continuar la atención, con autoría y crédito histórico intactos.
- [x] **E3 · Reactivar.** El propietario puede reactivar y revisar el ámbito del miembro. **QA:** iniciar sesión de nuevo, iniciar turno y recibir un hilo nuevo. Las sesiones revocadas continúan inválidas y los trabajos entregados a colegas conservan su responsable.

## P1 · Contraseñas

- [x] **C1 · Cambiar contraseña estando dentro.** Desde la cuenta, pedir contraseña actual, nueva y confirmación. Usar Better Auth y revocar las demás sesiones tras el cambio. **QA:** con dos sesiones de una cuenta ficticia, probar contraseña actual incorrecta y después cambio válido. Verificar acceso con la nueva, rechazo de la anterior y revocación de la segunda sesión.
- [x] **C2 · Solicitar recuperación desde el login.** Incorporar «Olvidé mi contraseña» con entrega por correo como conector opcional de la instancia, desactivado por defecto. Configurar y probar un buzón sintético antes de ofrecer el envío. Sin correo, mostrar cómo contactar al responsable de la instancia para recuperar acceso. Aplicar límite de solicitudes y respuesta genérica para correos conocidos y desconocidos. **QA:** comparar ambas respuestas y comprobar que solo la cuenta válida recibe el enlace.
- [x] **C3 · Completar la recuperación.** Usar el flujo de Better Auth con enlace de un uso y caducidad. Tras confirmar, invalidar sesiones previas y exigir login. **QA:** probar enlace válido, usado y vencido, y verificar que una cuenta desactivada continúa sin acceso. Como evidencia registrar recepción y resultado, sin reproducir el enlace.

## P1 · Cerrar el formulario de registro público

- [x] **R1 · Resolver el acceso antes de pintar el formulario.** Aplicar [la política existente de registro](../../src/server/auth/registration.ts) al renderizado de `/register` y al enlace en `/login`. En una instancia con organización y registro cerrado, la navegación directa redirige a login antes de mostrar campos o permitir envío. Mantener el rechazo directo en la API. **QA:** usar ventana privada, URL escrita a mano y un marcador anterior; comprobar destino, ausencia del formulario y rechazo 403 al POST directo en el entorno de prueba.
- [x] **R2 · Verificar las excepciones.** En una base desechable vacía crear al primer propietario y volver a abrir `/register` después del alta. Desde Equipo crear un operador. Probar aparte la excepción explícita `ALLOW_SIGNUP=true` y verificar su comportamiento. En Oral 10 registrar solo si el registro público está cerrado.

## Orden de entrega y evidencia

El incidente de agenda se cerró por reporte. Continuar con H1 y las comprobaciones independientes. Priorizar la primera transición fallida de cada recorrido y volver a probar desde WhatsApp con el mismo escenario. R1–R2 y S1–S2 pueden avanzar de forma independiente. Entregar E1 y E2 juntas para que una baja nunca deje trabajo sin cobertura. C1 puede entregarse antes de configurar correo.

El commit `4200555` agregó escenarios a los arneses existentes de [calendario](../../scripts/e2e-calendario.mjs) y [roles y sedes](../../scripts/e2e-roles-sedes.mjs). En la suite unitaria se adaptó el fixture de [lectura de Citas](../../tests/unit/bookings-rango-api.test.ts). La suite conservó sus 1.497 casos.

Una casilla se cierra con la evidencia que pide su criterio. A3, O2, S1–S2, E1–E3 y C1–C3 se cierran con los recorridos locales de Google simulado, cuentas ficticias y buzón sintético según cada caso. R1–R2 también tienen evidencia de Oral 10. Las casillas de entrega real por WhatsApp requieren una línea de prueba. Los tickets Txx pertenecen a la [lista general de la 068](tasks.md) y tienen sus propios criterios.

### Verificación que falta

| Casillas | Evidencia pendiente |
|---|---|
| H1–H2 | En Oral 10, Nea dejó el hilo en cola y el operador leyó el contexto. Falta confirmar la asignación en horario de servicio y la recepción de una sola respuesta. |
| O1 | El arnés comprueba la búsqueda de un hilo leído que atiende un colega y la vista de una operadora ficticia al recibir una asignación simulada. Falta seguir el mismo hilo real del traspaso en las vistas correspondientes. |
| O3 | El arnés comprueba el cupo, la reapertura, la recuperación de cola y el crédito único. La prueba viva fue fuera del horario de Sede principal. Falta comprobar la asignación automática en horario de servicio en Oral 10. |

## Retroalimentación del 3 de diciembre

- [x] En «Toda la sede», listar el trabajo humano abierto del operador con el buscador vacío. Mostrar «A mi cargo» con las asignaciones de la sede seleccionada y permitir abrir la bandeja propia desde ese contador.
- [x] Identificar una conversación asignada a un colega como solo lectura. Conservar la responsabilidad como condición para responder.
- [x] Permitir al propietario cancelar una cita de su organización desde Citas, con o sin responsable en el hilo. Conservar el requisito de responsabilidad para enviar el enlace y reprogramar. Probar una segunda cancelación, una cita fuera del ámbito del operador y un hilo sin cambios de asignación.

**Puerta constitucional.** La bandeja usa el alcance de tramos filtrado en servidor. La cancelación pasa por el servicio de Agenda y mantiene el alcance de organización. El cambio conserva el contrato del cerebro, las guardas del envío y las migraciones existentes.

Playwright verificó el acceso en «Toda la sede» con el buscador vacío, los contadores de cero y una asignación, la lectura de un hilo asignado a un colega y la cancelación desde Citas sin tomar el hilo. El mock de Google confirmó que se retiró un solo evento al cancelar y repetir la acción. Pasaron 1.502 pruebas unitarias, 74 comprobaciones de calendario y las puertas de tipos, lint y build.

Coolify desplegó `01e7e12` en Oral 10 a las 10:36 de Bogotá. `/api/health` confirmó el SHA verificado, Agenda activa y media escribible. Las pruebas de cancelación y permisos se hicieron con datos sintéticos.

### Segunda prueba de bandeja y citas · documentación de implementación

- **Cola inicial.** La prueba local reprodujo un hilo pendiente que el servidor devolvía para su sede mientras la vista inicial «Mis conversaciones» lo ocultaba. Abrir «Toda la sede» al entrar y dar acceso directo a «Sin asignar» y «A mi cargo» con sus contadores. «Sin asignar» cuenta hilos en la cola humana de la sede. Un hilo que atiende la IA, uno que espera al cliente y un pendiente de Recepción tienen estados distintos. Recepción conserva su permiso por número y su contador.
- **Responsable y contexto.** Mostrar el responsable en la fila. En el hilo, «Mensajes del cliente antes del traspaso» muestra hasta tres fragmentos del texto original que la sesión ya puede leer. El traslado de Nea conserva su motivo. Para información que el cerebro puede leer se usa la ficha. Las notas internas son para el equipo humano. «Role» dentro de la ficha es un campo libre del contacto. El rol de una cuenta del equipo se gestiona en Ajustes → Equipo.
- **Cita manual.** Con Agenda activa y el hilo a su cargo, el operador puede usar «Agendar cita», elegir un horario del negocio y confirmar. El servidor conserva la validación de responsabilidad y vuelve a validar el hueco al guardar. La confirmación enlaza al día en Citas, donde el operador puede consultar el enlace y compartirlo desde el hilo. El arnés comprueba un bloqueo simultáneo y el rechazo del hilo sin asignar.
- **Puerta constitucional.** El contador usa los tramos autorizados en el servidor. El contexto usa los mensajes que ya recibe esa sesión. La cita reutiliza el servicio de Agenda y su validación de disponibilidad. Se conservan el modelo de datos y el contrato público del cerebro.
- **Evidencia local.** Playwright confirmó la cola al abrir, el responsable en la fila, el contador de Recepción por permiso, el contexto del traspaso y la cita manual con recuperación de conflicto. Pasaron el arnés de roles y sedes, las 74 comprobaciones de calendario, 1.502 pruebas unitarias, tipos, lint y build.
- [ ] **Aceptación en Oral 10.** Confirmar el estado real del hilo de prueba en su sede o en Recepción, los mensajes del traspaso y el recorrido de cita manual. Registrar resultado y SHA con un contacto de prueba operado por el equipo.

### Tercera prueba de bandeja y agenda

- **Sin asignar.** El arnés reprodujo la ausencia de un hilo a cargo de la IA, porque el filtro exigía una fila de trabajo con estado `cola`. El contador y la vista ahora usan los hilos abiertos sin responsable humano dentro del alcance de la sesión. «Cola humana» filtra los hilos pendientes de reparto, y «En atención con IA» identifica los que atiende el agente.
- **Encabezado.** El equipo confirmó que pudo reservar una cita manual en Oral 10. Los controles de atención de un hilo propio aparecen junto al contacto o en una fila inferior del mismo encabezado cuando falta ancho. El distintivo «Cita agendada» lee las próximas citas confirmadas y se actualiza al reservar o cancelar.
- **Notas y ficha.** [Las notas internas](../050-notas-internas/spec.md) son mensajes de trabajo del equipo y se guardan aparte. El cerebro usa la ficha para los datos que el equipo elige compartir con él. Los campos libres de la ficha, incluido `role`, se pueden escribir desde la bandeja o desde la API del cerebro. Se conserva el último valor, sin autoría por campo. Los permisos de equipo dependen de la cuenta en Ajustes → Equipo.
- **Evidencia local.** Playwright confirmó la vista sin responsable, el filtro humano, el alcance de Recepción, los controles en móvil y el distintivo al reservar y cancelar sin recargar. Pasaron el arnés completo de roles y sedes, 1.502 pruebas unitarias, las 74 comprobaciones de calendario, tipos, lint y build.
- [ ] **Aceptación en Oral 10.** Comprobar el hilo reportado desde las sesiones del equipo, anotar si atiende la IA o está en cola humana y confirmar el distintivo con una cita futura de prueba.

### Resultado del equipo en Oral 10 · `62737b9`

- [x] **Bandeja con Nea.** Aprobada la aparición del hilo en «Sin asignar» mientras Nea lo atiende.
- [x] **Contexto del traspaso.** El operador abrió «Mensajes del cliente antes del traspaso». El hilo quedó visible en «Cola humana» y «Sin asignar».
- [x] **Traspaso fuera de horario.** Aprobado por el responsable de Oral 10. En la prueba de las 21:29 de Bogotá del jueves 3 de diciembre, el hilo quedó en cola porque Sede principal atiende de 09:00 a 18:00. El reparto se reintenta al abrir la sede, por orden de entrada, con un operador en línea y por debajo de su cupo de cinco conversaciones activas.
- [ ] **Despedida de Nea fuera de horario.** La herramienta de traspaso devuelve la próxima apertura que calculó el CRM para la sede o recepción. Nea incorpora el dato a su despedida y la envía antes de pausar. Si el saliente del turno omite la hora de apertura, el CRM intenta enviar un aviso de respaldo. El traspaso sigue si falla el aviso. Falta confirmar la redacción en el WhatsApp de prueba de Oral 10.
- **Evidencia local del aviso, 4 de diciembre de 2026.** El mock de WhatsApp recibió un solo aviso ante dos solicitudes concurrentes. La fecha saltó dos cierres configurados. En horario abierto no hubo aviso. Con la ventana del canal cerrada el hilo quedó en cola.
- **Evidencia del turno de Nea.** Las pruebas con el código de Nea 2.0.2 comprobaron que la herramienta recibe la próxima apertura y que el texto se envía antes del traspaso. También comprobaron los casos de horario abierto y CRM sin esos campos. El mock de WhatsApp recibió solo la despedida personalizada cuando incluía la apertura vigente.
- [ ] **Asignación automática y respuesta en horario.** La aceptación requiere repetir el traspaso con la sede abierta y un operador elegible para verificar la asignación y un solo saliente.
- **Visibilidad del horario.** Ajustes → Sedes mostraba un error al leer la política. El horario predeterminado omitía sábado y domingo, que el formulario requiere. Se muestran los días cerrados sin turnos. El horario efectivo y el reparto conservan la misma política.
- **Evidencia local.** Playwright abrió el horario predeterminado y comprobó que el traspaso queda en cola con la sede cerrada y un operador en línea. Luego verificó el reparto al abrir la sede. Pasaron el arnés de roles y sedes, 1.503 pruebas unitarias, tipos, lint y build.
- [x] **Reserva y cancelación manual.** Aprobadas en Oral 10 por el equipo.
- **Caso anterior de la ficha.** Sin posibilidad de repetirlo con ese hilo porque fue eliminado. No se atribuye el valor a un autor.

### Pulido de bandeja · resumen de trabajo

- **Base en Oral 10 · `2cefa5b`.** El encabezado del hilo agrupa nombre, sede y estado. «Agendar cita» tiene el mayor peso entre las acciones. «A tu cargo» se presenta como estado y los controles se distribuyen en dos columnas en móvil. La fila muestra un icono accesible cuando hay una cita próxima confirmada.
- **Evidencia de la base.** Se revisaron anchos de 320, 390, 1160 y 1440 px, temas claro y oscuro y el retorno del foco del diálogo de agenda. Playwright confirmó el alta y retiro del icono al agendar y cancelar. Pasaron el arnés de roles y sedes, 1.503 pruebas unitarias, tipos, lint y build. El SHA quedó verificado en Oral 10.
- **Aceptación operativa.** El responsable aprobó el traspaso fuera de horario. La aceptación viva de la asignación y del saliente en horario se registra por separado.
- **Controles de la bandeja.** La sede se muestra junto al título y se puede cambiar cuando hay varios ámbitos. «Toda la sede», «A mi cargo» y «Sin asignar» son accesos directos, con «Cola humana» y «Recepción» en una segunda fila. La selección es visible y se anuncia con `aria-pressed`. Las pestañas y filtros se aplican a la vista activa.
- **Turno visible.** La cabecera de cada pantalla autenticada muestra el estado del turno y su acción. «Iniciar turno» pone al operador en línea. «Finalizar turno» permite revisar el trabajo a su cargo y decidir a quién se traspasa antes de quedar fuera de línea. Si vence la señal, aparece «Por confirmar». Si falla la consulta, aparece «Turno sin verificar» con una opción para reintentar.
- **Evidencia local.** Se revisaron los controles de propietario y operador a 320, 390, 1160 y 1440 px, en claro y oscuro. Playwright verificó el foco, el cambio de vista con teclado, el alcance de sede, Recepción y el panel de filtros. Pasaron los arneses de una sede y de roles y sedes, 1.503 pruebas unitarias, tipos, lint y build.

## Evidencia local y de la instancia

- Oral 10 informó v2.7.0, SHA verificado `6d04044`, Agenda activa y WhatsApp como único canal. Las dos ramas del fork apuntaban a ese SHA antes del cambio. La imagen declarada del cerebro en el Compose de ese SHA es Nea 2.0.2. Falta constatar la versión que participa en el próximo ensayo vivo.
- **A3, local.** El guion de calendario pasó 70 comprobaciones. El consumidor simulado confirmó la cita con enlace pendiente. Citas conservó la incidencia, pidió reconectar Google tras un 401, recuperó el enlace del mismo evento y conservó el aviso al cerrar la ventana. El panel mostró la restricción al usuario sin asignación. El destinatario sintético recibió un solo saliente inicial. Tras un acuse de fallo, el equipo reintentó y Citas mostró la entrega y la autoría.
- **R1–R2, local.** Primer alta desde el navegador, redirección de la URL anterior sin formulario, ausencia del enlace en login, POST directo 403 y alta de operador desde Equipo. Con `ALLOW_SIGNUP=true` volvió a abrir el formulario y se aceptó el alta adicional sin crear otra organización ni otorgar acceso a Equipo.
- **H1–H2, O1–O3 y S1–S2, local.** WhatsApp simulado y dos sesiones separadas confirmaron la pausa, la cola aun con el hilo leído, la toma del propietario desde el compositor y un solo saliente. Se comprobó versión obsoleta, ventana cerrada, llegada y salida de candidatos según turno, cupo uno, recuperación de cola, crédito único y sede actualizada sin recarga. El control de otra sede quedó fuera de listado, URL, media y eventos.
- **E1–E3 y C1, local.** El arnés confirmó la protección del último propietario, corte de SSE y sesiones durante la baja, recuperación de cola y espera, reactivación y conservación de la asignación de un colega. El cambio de contraseña rechazó la actual incorrecta e invalidó la segunda sesión.
- **Puertas locales.** Tipos, lint, 1.497 pruebas unitarias y build de producción pasaron.
- **C2–C3, modo encendido en local.** El buzón sintético recibió el enlace solo para la cuenta conocida. Se verificaron la misma respuesta pública, el rechazo de enlaces usados y vencidos, y la revocación de la sesión anterior.
- **C2, modo apagado.** El navegador indica contactar al responsable. La API de solicitud devuelve 404. La opción de encendido requiere un relay HTTPS configurado y verificado con un buzón sintético.
- **Despliegue.** Coolify informó copias exitosas de Postgres y media de Oral 10 el 2 de diciembre a las 01:00 y 01:20 de Bogotá, respectivamente.
- **Oral 10, 07:57 de Bogotá.** Coolify completó el despliegue de `4200555`. La instancia devolvió HTTP 200 con SHA verificado, Agenda activa y media escribible. En un navegador nuevo, `/register` devolvió 307 a `/login` y el login quedó sin enlace de alta. La recuperación mostró la ayuda del modo sin correo.
- **Validación viva pendiente.** El equipo puede ejecutar el traspaso de Nea con su contacto de prueba y sus propias sesiones de propietario y Operador 2. La promoción a `main` queda pendiente de esa prueba. Coolify conserva el despliegue anterior de Tejas Trading.
- **Ampliación de QA local.** El arnés agregó búsqueda de cobertura de un hilo leído, selección del supervisor y contadores en cero, encabezado de Recepción, cupo y fallo de carga del selector, cierre de SSE, exclusión de candidatos, conservación de autoría y crédito, asignación de un hilo nuevo tras reactivar y recuperación con un enlace emitido antes de desactivar la cuenta. Las tres pruebas unitarias nuevas verifican el corte de revocación. La suite completa pasó 1.500 casos.

## Retroalimentación del 16 de diciembre

- [x] Permitir al propietario mover una cita de su organización desde Citas sin tomar el hilo, igual que cancelarla: tomarlo dejaba a Nea en pausa. Sustituye la regla del 3 de diciembre para reprogramar; marcar el resultado y enviar el enlace siguen exigiendo llevar el hilo. Supervisores y operadores conservan su regla, y el error les dice que tomen la conversación.

## Retroalimentación del 17 de diciembre

- [x] Permitir al propietario y al supervisor cambiar etapa, monto, prioridad, notas y datos del contacto sin tomar el hilo: en la prueba real, la tarjeta del Pipeline volvía sola a su columna. El supervisor, en sus sedes. Responder y pausar o reactivar a la IA siguen exigiendo llevar el hilo, y el operador conserva su regla. Configurar la instancia sigue siendo del propietario.
- [x] Decir por qué no se guardó un cambio en el Pipeline, el panel del contacto y Contactos, en lugar de deshacerlo en silencio.
- [x] Agregar «Devolver a la IA» junto a «Finalizar atención»: suelta el hilo con la IA contestando. Antes había que dejar el hilo a cargo de alguien para no pausarla.

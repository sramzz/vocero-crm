# Tareas 068 — Roles, sedes y asignación

[Especificación](spec.md) · [Modelo, contratos y reglas](plan.md). Cada casilla entrega un resultado revisable. Los identificadores entre paréntesis son prerrequisitos. «Inicio» permite comenzar de inmediato. Desarrollo puede empezar por T01 o T03. En paralelo, QA puede preparar los perfiles y las instalaciones de la tabla siguiente, comprobar el mock en la versión base y registrar los conteos iniciales para QA09. Completar una casilla solo cuando su prueba pasa. Una persona junior puede preparar el cambio y otra reproducir el resultado desde una sesión independiente.

Trabajar una casilla a la vez. Objetivo orientativo: un bloque de 2–4 horas por cambio local y hasta una jornada para una integración. Si una casilla exige cambiar dos superficies independientes, abrir dos subtareas antes de programar. En cada PR anotar US, tarea, datos usados, acción, resultado esperado/observado y evidencia. El implementador ejecuta el camino feliz e infeliz antes de entregar a QA. Para una ruta con SQL usar Postgres local; para UI probar en navegador. Guardar solo datos ficticios.

## Datos de prueba

Usar la [receta local del fork](../../docs/flujo-del-fork.md), PostgreSQL 16 y la [configuración de mocks](../001-vocero-core/quickstart.md). `pnpm db:migrate`, `pnpm doctor` y `pnpm dev`; comprobar `/api/health`. Simular entrantes por el mock de WhatsApp. Usar un perfil de navegador por rol y el outbox del mock para comprobar envíos. Para tiempo y concurrencia, fijar instantes en el arnés local y enviar solicitudes en paralelo; evitar esperas reales de 25 minutos.

| Instalación ficticia | Preparación |
|---|---|
| Única | Una sede, un número dedicado, un propietario y una operadora. Ensayar también con el cerebro apagado. |
| Compartida | Número compartido R. Sedes Centro, Norte y Sur. «Cali» → Norte; «Palmira» → Norte; «Bogotá» → Centro. Propietaria Eva. Sol supervisa Centro y Norte; Sara solo Centro. Ana y Luis operan Centro, Luz opera Norte, Inés opera Sur y tiene permiso de recepción R. Habilitar R a Sol para la prueba de recepción; probar también la revocación. |
| Operación | Lunes a viernes 09:00–18:00, America/Bogota, 25 minutos, cupo 2 salvo indicación. María es cliente; incluir un segundo cliente como control. Usar mensajes distinguibles «solo Centro», «nota para Norte» y «solo Norte», con adjuntos de prueba distintos. |

## A · Acceso y migración — US01, US11

- [x] **T01 · Inventario de permisos** (Inicio). En las rutas de equipo, sesiones, ajustes, auth de organización y menú, listar actor y acción actuales en una tabla de pruebas. Verificar propietario, admin heredado y miembro con el comportamiento previo.
- [x] **T02 · Primera acción del catálogo** (T01). Introducir lectura de capacidad por actor/ámbito y migrar solo la creación de cuentas. Probar propietario permitido y operador rechazado en el POST directo.
- [x] **T03 · Sede predeterminada** (Inicio). Generar tabla/índice de sedes y sembrar una por organización en migración y alta inicial. Comprobar dos organizaciones aisladas y dos ejecuciones sin duplicados.
- [x] **T04 · Ámbitos de membresía** (T02, T03). Persistir vínculos por sede y mapear los miembros actuales. Verificar operador de una sede, supervisor de dos y rechazo de vínculo entre organizaciones en BD. Conservar admin heredado.
- [x] **T05 · Crear una sede en Ajustes** (T04). Permitir al propietario crear/listar Centro, Norte y Sur dentro de su instalación. Verificar intento de alta con sesión de supervisor y que una sede ajena queda invisible.
- [x] **T06 · Formulario de Equipo** (T05). Añadir nombre, apellido, rol y selector de sede(s) a la creación existente. Verificar credenciales de acceso y nombre visible después del alta; mantener legible un nombre antiguo sin dividirlo artificialmente.
- [x] **T07 · Edición de ámbitos** (T06). Autorizar al propietario a cambiar rol y sedes y proteger el último propietario. Probar que una sesión abierta pierde acceso al siguiente request. Revisar también acciones equivalentes del plugin de organización.
- [x] **T08 · Permiso de recepción** (T04). Conceder o revocar acceso a R desde Equipo y comprobar el listado autorizado con Inés, Ana y Sol. Rechazar un número de otra organización.
- [x] **T09 · Regresión del catálogo** (T07, T08). Ejercitar un rol de prueba con solo lectura en Norte, y un rol desconocido. El primero ve únicamente lecturas habilitadas y el segundo no obtiene facultades; los handlers probados no requieren cambios por ese cuarto rol.

## B · Recepción y sede — US02, US04, US05

- [x] **T10 · Regla dedicada** (T05). Guardar en Ajustes → WhatsApp la sede para el número conectado. Releer la configuración tras recarga y rechazar una sede ajena.
- [x] **T11 · Regla compartida** (T10). Guardar una pregunta y respuestas con su sede. Probar dos ciudades para Norte, rechazar la misma respuesta normalizada para dos destinos y mostrarla al recargar.
- [x] **T12 · Tramos históricos** (T03). Migrar contacto/hilo/tramo con unicidad de tramo abierto. Vincular mensajes y notas previos en lote reanudable. Migrar una copia con adjunto y contacto importado sin hilo; ejecutar dos veces y comparar IDs y cantidades.
- [x] **T13 · Entrada dedicada** (T10, T12). En ingesta abrir tramo de sede y guardar cada entrante con su tramo. Repetir el webhook y obtener un hilo, un tramo y un mensaje; Laboratorio sigue aislado.
- [x] **T14 · Entrada compartida** (T08, T11, T13). Abrir recepción para contacto sin sede y mostrar sus pendientes solo al personal autorizado. Un contacto conocido conserva la sede y un desconocido no aparece en ninguna sede.
- [ ] **T15 · Resolver recepción manualmente** (T14). Permitir asumir en Recepción, aclarar el destino y enrutar a una sede. Dos decisiones simultáneas dejan un solo destino; el segundo actor recibe conflicto o el resultado idempotente correspondiente.
- [x] **T16 · Contexto del cerebro** (T14). Exponer la pregunta, opciones permitidas y estado de destino en contexto/perfil; probar lector antiguo y herramienta deshabilitada. Mantener identidad, claves existentes y cuerpo firmado de despacho.
- [x] **T17 · Herramienta de enrutamiento inicial** (T15, T16). Implementar la acción route descrita en el plan, documentarla en OpenAPI y probar «Cali», ciudad desconocida, repetición y sede ya decidida. No pausar IA al resolver solo el destino.
- [x] **T18 · Transferir de sede** (T15). Servicio transaccional y acción de supervisor con nota obligatoria. En Centro→Norte, Sol puede y Sara recibe rechazo; se cierra y abre un solo tramo, sin copiar historial. Registrar actor y motivo. Integrar desasignación y cobertura en T42.
- [x] **T19 · Consultar historial tras transferencia** (T18). Limitar listado, detalle, mensajes y paginación al tramo visible. En A→B→A, A recupera ambos intervalos propios y B solo el suyo. Comprobar entradas concurrentes en el corte.
- [ ] **T20 · Notas y ficha por tramo** (T19). Aplicar el alcance a notas internas, ficha y eventos del hilo. Datos básicos y nota de traspaso llegan al destino. Un dato libre escrito en Centro no llega a Norte ni aparece en un evento de Norte.
- [x] **T21 · Adjuntos y citas** (T19). Verificar autorización en descarga, vista previa y texto citado. Un enlace de Centro abierto por Norte después de la transferencia devuelve 404; una cita no reconstruye texto oculto.
- [ ] **T22 · Tiempo real** (T19). Filtrar SSE en servidor y catch-up desde la última lectura. Con dos sesiones abiertas, un evento de Norte solo llega a Norte y al propietario/supervisor autorizado. Revocar sede durante la conexión y repetir.
- [ ] **T23 · Estado local** (T22). Al recibir invalidación o perder acceso, vaciar datos del hilo, borrador y aviso de escritorio correspondiente. Verificar pestaña abierta y posterior reconexión sin vista previa privada.
- [ ] **T24 · Búsqueda de cobertura** (T19). Acotar búsqueda, contacto, contadores y atajos al ámbito visible. Luis encuentra a María en Centro en lectura; Luz no la encuentra antes del traslado. El resultado posterior no revela el mensaje anterior.

## C · Responsable y turnos — US03, US05, US07, US08

- [x] **T25 · Estado del trabajo** (T12). Persistir estado, responsable, versión, orden de cola e historial. Migrar solo handoffs humanos pendientes verificables. Dos pasadas no duplican trabajo y un hilo histórico cerrado no llena la cola.
- [ ] **T26 · Bandejas humanas** (T19, T25). Mostrar «Mis conversaciones», «Sin asignar» y búsqueda «Toda la sede». Un hilo de Nea activo no aparece como trabajo humano pendiente. Sin cerebro, una entrada de sede llega a «Sin asignar».
- [ ] **T27 · En línea y fuera de línea** (T04). Registrar disponibilidad explícita y señales por sesión. Dos pestañas, una cerrada, mantienen en línea al miembro; al vencer la gracia de ambas se marca por confirmar y conserva sus hilos.
- [x] **T28 · Asignar y asumir** (T26, T27). Propietario/supervisor asigna o asume antes de responder; operador carece de autoasignación inicial. Dos asignaciones simultáneas de la misma versión producen una ganadora y un conflicto.
- [x] **T29 · Texto y autor** (T28). Comprobar responsable/versionado en el preenvío y persistir autor/tramo del mensaje. Desde pestaña obsoleta: 409 o denegación legítima y cero envíos al mock. Un mensaje enviado antes del cambio mantiene su autor y tramo.
- [ ] **T30 · Otros envíos** (T21, T29). Extender la misma comprobación a plantillas, multimedia y reenvíos incluyendo origen y destino. Probar por separado texto citado, imagen y plantilla fuera de ventana. El guardarraíl de sandbox sigue vigente.
- [ ] **T31 · Operar contacto y notas** (T20, T28). Aplicar responsable a edición de contacto, escritura de nota y controles de atención del hilo. Colega ve modo lectura y la API rechaza el mismo cambio directo.
- [ ] **T32 · Operar pipeline** (T28). Restringir tarjeta y cambio de etapa por responsable; usar `stage-history.ts`. Cubrir ganado/perdido y tablero personal. El supervisor debe asumir antes de actuar; un operador no obtiene tablero por colega.
- [ ] **T33 · Preferencias del equipo** (T05). Propietario configura política individual/compartida y X positivo por sede. Comprobar persistencia y que supervisor/operador no pueden alterar valores.
- [x] **T34 · Liberar cupo** (T28, T33). Contar solo trabajo que requiere acción humana. «Esperando al cliente» libera un espacio; si el cliente vuelve y el titular sigue en línea, reabrir aun por encima del tope y suspender nuevas asignaciones. Probar titular fuera de línea con cobertura en cola.
- [ ] **T35 · Ceder mi hilo** (T28, T34). Permitir entrega directa a colega de la misma sede. Mostrar confirmación inmediata y nuevo responsable; destino fuera de línea, de otra sede o lleno produce rechazo sin cambiar titular.
- [x] **T36 · Finalizar turno** (T27, T33, T35). Mostrar cantidad y elegir colega con cupo o cola; mover en una transacción y apagar turno. Incluir hilos esperando al cliente sin ocupar cupo. Con destino lleno o versión obsoleta no hay entrega parcial. Repetir confirmación no duplica traspasos.
- [ ] **T37 · Cobertura tras desconexión** (T27, T28). Mostrar trabajo por confirmar a supervisor/propietario. Un supervisor reasigna; volver a conectar no recupera un hilo ya entregado. Verificar desconexión breve y prolongada.

## D · Oportunidades, reparto y espera — US05–US10

- [x] **T38 · Episodio comercial** (T25, T32). Añadir registro de oportunidad, atribuir la primera asignación humana una vez y cerrar desde la puerta de etapas. Tras cierre permitir marcar una compra nueva en el mismo lead. Verificar dos episodios y una sola tarjeta.
- [ ] **T39 · Reparto compartido** (T35, T38). Seleccionar en transacción menor carga elegible, rotar empates y asignar por antigüedad. Todos llenos deja el hilo en cola. Liberar cupo activa el siguiente; si no hay nadie en línea no se pierde trabajo.
- [x] **T40 · Reparto individual** (T39). Añadir saldo de prioridad según el plan. Con dos operadores disponibles y seis altas, esperar 3/3; con Ana llena, asignar a Luis y priorizar a Ana cuando tenga espacio. Tras un día offline, Ana no recibe una tanda para recuperar lo perdido.
- [ ] **T41 · Preferencia por representante** (T40). En una compra nueva atender preferencia por el anterior si cumple sede, horario, disponibilidad y cupo. Probar Ana llena y fuera de línea; la alternativa cuenta una sola oportunidad. En cobertura del episodio abierto se conserva el crédito original.
- [ ] **T42 · Reparto en transferencias** (T18, T38, T39). Al mover sede quitar el titular anterior y entregar el trabajo humano a la cola del destino manteniendo atribución y antigüedad. Un supervisor con una sola sede no realiza el movimiento. Verificar envío y traslado simultáneos.
- [x] **T43 · Herramienta de handoff** (T17, T39, T41). Implementar handoff delegado e idempotente con preferencia opcional y resultado real de cola/asignación. Ampliar OpenAPI. Probar herramienta apagada y repetir el handoff antiguo: responde como antes y el trabajo queda pendiente una vez.
- [x] **T44 · Reloj de servicio** (T33). Configurar horarios semanales, zona y umbral en Ajustes con Agenda apagada; incluir recepción. Con reloj fijo, viernes 17:50→lunes 09:15 suma 25 min. A las 09:16 supera el umbral. Validar intervalos solapados y horarios de sedes diferentes.
- [ ] **T45 · Dos tipos de espera** (T25, T29, T44). Derivar cliente sin respuesta y atención humana pendiente desde hechos persistidos. Lectura, nota y cambio de titular conservan minutos. Verificar mensaje posterior del cliente, respuesta fallida, respuesta válida de Nea seguida de handoff y eco manual que salda atención humana.
- [ ] **T46 · Señales de demora** (T37, T42, T45). Mostrar espera vencida y responsable por confirmar por separado; guardar motivo «Reasignada por demora» solo si se eligió ese motivo. Comparar con «Por vencer» y verificar minutos conservados al pasar entre sedes.
- [ ] **T47 · Apertura y comunicación** (T43, T44, T45). Exponer la siguiente apertura al cerebro y reactivar reparto al abrir aunque el proceso se reinicie. Ensayar aviso de Nea antes de pausar IA y handoff durable si falla el aviso; no generar un envío real desde el CRM por su cuenta.
- [ ] **T48 · Conteo de atendidos** (T29, T38). Agregar por autor verificable y cliente distinto dentro del período. Ana y Luis responden a María: 1 cada uno, 1 en sede. Un eco manual suma al total de sede y cero a persona; solo Nea suma cero humanos.
- [ ] **T49 · Resultados y Equipo** (T24, T32, T48). Mostrar al operador su embudo, conteo, salud de cola y colegas elegibles. Al supervisor solo sus sedes; al propietario la organización. Probar filtros manipulados, informes alternos y listado directo de miembros. Un cambio de sede no reescribe cifras históricas.

## E · Cerrar superficies y ensayar ambos lanzamientos

- [x] **T50 · Ajustes de IA** (T02, T07, T09). Aplicar el catálogo a la configuración del cerebro, su perfil, conocimiento y Laboratorio. Probar escritura del propietario y denegación por API al operador.
- [x] **T51 · Ajustes de canales** (T50). Migrar las rutas de credenciales, webhook y plantillas de configuración. Supervisor sin permiso no puede recuperar ni cambiar configuración. Probar con canales opcionales activos.
- [x] **T52 · Configuración de negocio** (T50). Aplicar permisos a marca, guía y respuestas rápidas. El operador conserva su apariencia personal y puede usar una respuesta existente en un hilo propio. Revisar permisos residuales del inventario T01.
- [ ] **T53 · Importación y eliminación** (T20, T24, T31). Restringir importación global y borrado irreversible al propietario. Verificar con contacto importado sin hilo y con hilo transferido. Mantener cascadas vigentes y evitar referencias de trabajo huérfanas.
- [x] **T54 · Agenda** (T24, T28). Con AGENDA activa limitar listados, detalle y operación de citas al contacto y ámbito autorizados. Verificar con citas anteriores a un traslado; con bandera apagada las rutas siguen en 404.
- [x] **T55 · Analíticas auxiliares** (T49). Revisar los cuatro endpoints de analytics. Acotar los agregados al ámbito de lectura de informes; cualquier informe aún global queda reservado al propietario. Un filtro inválido nunca amplía el ámbito.
- [ ] **T56 · Despacho por tramo** (T16, T19, T43). Limitar la ráfaga al tramo autorizado y revisar trabajo pendiente al trasladar. Un entrante de Centro pendiente no acompaña a la nueva ráfaga de Norte. Ejecutar fixtures actuales de firma e idempotencia.
- [ ] **T57 · Datos del cerebro** (T20, T21, T43). Limitar contexto, ficha y media del bot al tramo vigente, y mantener guardas de Laboratorio. Solicitar un adjunto del tramo previo y verificar denegación; ninguna nota privada sale en el contexto.
- [x] **T58 · Carrera de reparto** (T36, T40, T43). Con un solo espacio libre enviar dos handoffs distintos en paralelo y reintentar uno tras una respuesta perdida. Observar un asignado, uno en cola, un crédito para el asignado y ningún exceso de cupo. Reiniciar la app y comparar.
- [x] **T59 · Ensayo de una sede** (T26, T29, T47, T50, T51, T52). Ejecutar QA01 y el caso manual de QA04 en una instalación vacía. Registrar UI, códigos de respuesta y número de salientes.
- [ ] **T60 · Ensayo de tres sedes** (T23, T30, T31, T46, T47, T49, T53, T54, T55, T56, T57). Ejecutar QA02–QA04 y QA10 en la instalación compartida con dos sesiones simultáneas. Guardar evidencia por caso y versión del cerebro.
- [ ] **T61 · Ensayo de operaciones** (T46, T47, T49, T58). Ejecutar QA05–QA08 con reloj y datos repetibles. Comparar métricas con el historial de asignaciones y mensajes.
- [x] **T62 · Ensayo de actualización** (T12, T25, T38, T58). Ejecutar QA09 desde la revisión anterior, registrar versión, conteos antes/después e identidades preservadas. Probar recuperación en base desechable.
- [ ] **T63 · Cierre de lanzamiento** (T59, T60, T61, T62). Registrar gates y SHA en staging según el plan, comprobar ambos modos CI y enlazar la evidencia de las dos instalaciones. Cerrar solo después de reproducir y corregir los fallos de los ensayos.

## Pruebas de aceptación para QA

Durante el desarrollo completar el guion en `tests/e2e/us-roles-sedes.md` y su arnés en `scripts/e2e-roles-sedes.mjs`. El arnés existente `e2e-roles.mjs` cubre roles del agente de IA. Crear los nuevos casos junto al incremento que los habilita. Para cada fila anotar cuenta, sede, hora, pasos, contenido visible y resultado del outbox; al informar un fallo guardar el identificador sintético del hilo y del despacho.

| Caso | Preparar y ejecutar | Resultado que QA debe observar |
|---|---|---|
| QA01 · una sede | En Única, recibir dos mensajes de María. Primero con cerebro, luego pedir humano. Repetir con cerebro apagado y otro cliente. | Un hilo por cliente; no pregunta sede. Con cerebro atiende Nea hasta el handoff. En modo manual el trabajo llega a la cola y puede asignarse. |
| QA02 · tres sedes | Escribir por R desde una identidad nueva. Contestar «Cali». Repetir con «otra ciudad» y resolver como Inés. | Pregunta configurada o aprovecha respuesta ya conocida. Norte recibe el primer caso, el segundo permanece en Recepción hasta resolverlo. Ana no ve ninguno mientras pertenece a recepción. |
| QA03 · cambio de sede | María en Centro con texto, nota, cita y adjunto. Abrir sesiones Centro/Norte. Mover con Sol y enviar un mensaje nuevo; repetir intento con Sara. | Un solo hilo. Luz ve contacto, nota de relevo y mensajes posteriores; Ana ve historial anterior. Verificar búsqueda, URL directa de archivo, SSE, catch-up y pestaña antigua. Sara no puede mover. |
| QA04 · trabajo y permisos | Eva asigna a Ana. Luis abre vía búsqueda, intenta responder y editar, luego Ana le cede el hilo. | Antes lee pero no escribe; después responde, edita, anota y cambia etapa. Autor real visible en medición. Outbox contiene solo el envío aceptado. |
| QA05 · justicia y carga | Seis oportunidades con cupo suficiente, dos reps online. Cambiar a cupo 2, poner a Ana al límite, liberar un espacio y repetir en modo compartido. | Individual 3/3 inicial y prioridad recuperada al liberar. Compartido elige menor carga. Un día fuera de línea no da derecho retroactivo. Verificar preferencia y cobertura sin doble crédito. |
| QA06 · turno | Cerrar una de dos pestañas de Ana y después ambas; avanzar reloj. En otro turno entregar dos hilos a Luis y volver a enviar la petición. | Una sola pestaña cerrada no saca a Ana. Pasada la gracia queda marcada, mantiene hilos y deja de recibir nuevos. Entrega explícita una sola vez; si falta cupo se ofrece devolver a cola. |
| QA07 · reloj | Viernes 17:50 cliente pide persona, cierre 18:00, reapertura lunes 09:00. Leer, anotar, reasignar y observar lunes 09:16. | 26 minutos efectivos y señal visible. Un aviso de Nea no cancela la espera de humano. Una respuesta humana válida la despeja. Fuera de hora se comunica la próxima apertura. |
| QA08 · cifras | Un mismo cliente recibe respuestas de Ana y Luis. Crear otro con solo Nea y otro con eco humano de teléfono. Consultar como Ana, Sol y Eva. | En sede, dos clientes atendidos por humanos. Cada rep identificado cuenta uno. Ana no ve desempeño de Luis; Sol ve sus sedes; Eva ve las tres. |
| QA09 · recuperación | Migrar base anterior dos veces, reproducir webhook y handoff repetidos, perder respuesta y reiniciar worker. Ejecutar T58. | Mismos IDs y cantidades históricas; cola recuperable, sin duplicar mensajes/créditos, sin atribuir personas desconocidas ni exponer datos entre organizaciones. |
| QA10 · entrega integrada | Ejecutar QA02 y QA07 con la versión del cerebro que se desplegará y destinos ficticios del mock. Repetir handoff antiguo, con Agenda/canales opcionales apagados y encendidos según CI. | Se ve pregunta, respuesta, resolución de sede y aviso según horario. Si falla el cerebro el humano puede continuar. Anotar versión y resultado; un mock del consumidor solo verifica el lado CRM. |

## Evidencia local del incremento

El [arnés integrado](../../scripts/e2e-roles-sedes.mjs) cubre el alta, la migración y los escenarios de WhatsApp simulado. El [arnés de una sede](../../scripts/e2e-roles-sedes-unica.mjs) prueba el despacho firmado, el handoff y la bandeja manual. El [guion](../../tests/e2e/us-roles-sedes.md) recoge las acciones y resultados. Las casillas abiertas conservan la verificación específica del ticket, incluidos el ensayo con Nea y el SHA de staging.

QA10 requiere una imagen de Nea que consuma `/api/bot/routing`. La imagen `2.0.2` del Compose de Coolify conserva su herramienta `handoff` y requiere una actualización del consumidor para ensayar el enrutamiento y el reparto nuevos. [Herramientas de Nea 2.0.2](https://github.com/kevinrivm/nea-agent/blob/v2.0.2/app/tools.py)

El [seguimiento de Oral 10](seguimiento-oral-10.md) recoge la evidencia de `4200555` y las comprobaciones pendientes del prelanzamiento. Cada ticket Txx mantiene su propio criterio de cierre.

### Seguimiento Oral 10 · E1–E3

- [x] Generar la migración aditiva y aplicar la membresía activa a sesión, SSE y presencia.
- [x] Entregar baja y recuperación de trabajo en la misma transacción, con permisos y protección del último dueño.
- [x] Mostrar estado y acción de reactivación en Equipo. Conservar el ámbito y el historial.
- [x] Ejercer baja, repetición, reactivación y recuperación de cartera en el arnés Playwright.

### Seguimiento Oral 10 · C2–C3

- [x] Conectar la recuperación de Better Auth al relay opcional y limitar solicitudes.
- [x] Mostrar ayuda sin relay y completar el cambio desde un enlace de un uso.
- [x] Probar cuenta conocida y desconocida, token usado y vencido, y sesiones invalidadas.

### Seguimiento Oral 10 · A3

- [x] Conservar el enlace pendiente después de recuperarlo y enlazar el saliente.
- [x] Mostrar el estado de entrega, el autor y la reconexión cuando Google la requiere.
- [x] Probar demora, reintento del mismo evento, fallo de envío y entrega en el canal simulado.

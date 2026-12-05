# Tareas 069 — Lista de trabajo para desarrollo y QA

[Historias](spec.md) · [Plan y contratos](plan.md). Las cuatro entregas pueden avanzar de forma independiente. Empieza por B01 para entregar pronto una corrección visible. C01, C03a, S01a y M01 también pueden empezar de inmediato. Cada casilla tiene un entregable y una comprobación. Los sufijos a/b/c dividen tareas existentes y conservan su identificador de referencia. Desarrollo implementa cada cambio y ejecuta su prueba. QA reproduce la última columna. Las filas marcadas «QA» agrupan comprobaciones de integración. Como estimación, reservar medio día por fila y hasta una jornada para C04c (respuesta perdida de Google) o S05c (concurrencia).

## Preparación

QA usa dos organizaciones desechables, un propietario, un supervisor y un operador. En la primera prepara dos sedes, una predeterminada, un miembro inactivo con una nota histórica, un contacto importado sin hilo y un cliente con cita. Para probar agenda, usar AGENDA activa con el mock de Google, horario disponible y conversación real de prueba dentro de la ventana. Reservar un horario diferente en cada prueba. Anotar como evidencia el ID de la cita, del evento y del miembro o sede sintéticos. No registrar credenciales ni enlaces privados.

**Datos para repetir las pruebas.** Usar A como organización de trabajo y B como control. En A, llamar a las sedes Centro y Norte y anotar cuál es la predeterminada. En conocimiento, crear una P/R «¿Abren?» → «A las 9» seguida de un bloque «Horario de prueba». En calendario, usar «Control», «Consultorio 2» y «Traer documento» como título, ubicación y descripción. Tomar la cantidad inicial de eventos del mock antes de cada reserva.

**Dónde trabajar y verificar.**

| Frente | Entrada para desarrollo | Entrada para QA |
|---|---|---|
| Citas | [Ajustes de agenda](../../src/server/agenda/settings.ts), [servicio de reservas](../../src/server/agenda/service.ts), [diálogo del hilo](../../src/components/inbox/agendar-hilo.tsx) | Ampliar [E2E calendario](../../scripts/e2e-calendario.mjs). Activar AGENDA y el mock de WhatsApp. Apuntar ambas URL de Google al mock como indica el arnés y leer su estado desde `/api/dev/google-mock/_state`. |
| Sedes y equipo | [Gestión](../../src/server/equipo/gestion.ts), [bloqueo](../../src/server/equipo/bloqueo.ts), [estado del miembro](../../src/server/equipo/estado-miembro.ts) | Reutilizar las cuentas de [E2E roles y sedes](../../scripts/e2e-roles-sedes.mjs). Para las carreras usar dos peticiones contra Postgres local y registrar ambas respuestas y el estado final. |
| Conocimiento | [Pantalla Agente](../../src/components/agent/agent-client.tsx), [PATCH de la entrada](../../src/app/api/kb/%5Bid%5D/route.ts) | Probar desde navegador con propietario y operador. Guardar el ID y la respuesta antes de editar. Comparar tras recargar y consultar el campo `kb` del perfil del bot con la cuenta de prueba. |

## C · Google Calendar y detalles de la cita

| Hecha | ID y dependencia | Cambio acotado | Prueba de aceptación |
|---|---|---|---|
| [x] | C01 · inicio | Añadir los campos de reserva aprobados y la modalidad histórica con migración Drizzle aditiva. | Sembrar una cita Google antigua, una Zoom y un bloqueo. Tras migrar y arrancar de nuevo deben existir los mismos tres IDs. La cita Google conserva su modalidad con Meet, Zoom conserva su enlace y el bloqueo continúa sin evento externo. |
| [x] | C09 · C01 | Guardar el valor de Meet por organización en los ajustes de Agenda y validar en el servidor que solo lo cambie el propietario. | El propietario cambia «Con Meet» a «Sin Meet» y vuelve a leerlo. El supervisor y el operador reciben 403 si intentan cambiar ese campo. La segunda organización mantiene su valor. |
| [x] | C10 · C09 | Añadir el control de valor predeterminado en Ajustes → Agenda cuando el conector es Google. | Alternar las dos opciones, guardar y recargar. Cambiar otro ajuste conserva la preferencia y las reservas anteriores. |
| [x] | C02a · C09 | Resolver y guardar la modalidad en el servicio de alta manual. | Con distinto horario para cada prueba, verificar (predeterminado, petición → guardado): sí, omitido → sí; no, omitido → no; sí, false → no; no, true → sí. |
| [x] | C02b · C02a | Validar y guardar título, ubicación y descripción en el POST manual. | Releer los tres textos de prueba. Un título de 201 caracteres, modalidad de tipo texto o una opción Meet explícita con Zoom da 422 y deja libre el horario. |
| [x] | C03a · inicio | Hacer que el mock registre los campos del evento, la petición de conferencia y la presencia de invitados. | Crear dos eventos directamente en el mock. Solo el que pidió conferencia obtiene enlace al consultarlo varias veces. El estado expone los datos de prueba necesarios para comparar la petición. |
| [x] | C03b · C02b, C03a | Mapear la modalidad y los tres campos al crear el evento de Google. | Reservar con y sin Meet. En cada caso el contador del mock sube uno, los tres textos coinciden y hay cero invitados/invitaciones. Solo la primera petición solicita conferencia. Título vacío usa «Cita — nombre». |
| [x] | C04a · C03b | Persistir el estado de sincronización del evento separado del estado del enlace. | Hacer fallar al mock antes de crear el evento Google de una cita sin Meet. La reserva local existe, sincronización pendiente, enlace nulo y entrega de enlace desactivada. Si Calendar responde bien, queda sincronizada. |
| [x] | C04b · C03a | Preparar el fallo «evento creado, respuesta perdida» en el mock. | Provocar el fallo una vez. El cliente observa error y el contador de eventos sube uno. Al restablecer el mock el mismo evento sigue consultable. |
| [x] | C04c · C04a, C04b | Implementar reintento idempotente de la sincronización sobre la misma cita. | Con el fallo de C04b, reintentar dos veces. El contador sigue en inicial + 1, se recupera la referencia del evento y el estado cambia a sincronizado. Para esta cita sin Meet quedan cero envíos de enlace. |
| [x] | C05a · C09 | Entregar el conector y el valor predeterminado a la sesión autorizada para reservar, usando la lectura del diálogo. | El operador a cargo recibe la preferencia del negocio al abrir el diálogo. Sigue sin acceso al endpoint administrativo de ajustes. |
| [x] | C05b · C05a, C03b, C10 | Mostrar el interruptor de Meet en el diálogo cuando esté seleccionado Google. | Abrir como operador con el ajuste desactivado, activarlo para una cita y confirmar. La siguiente cita empieza de nuevo con el ajuste del propietario. |
| [x] | C05c · C05b | Añadir los tres campos opcionales al diálogo y conservar el borrador ante conflicto de horario. | Ocupar el horario desde otra sesión antes de confirmar. Elegir otro horario: los textos siguen presentes y el evento confirmado contiene los tres. |
| [x] | C06a · C04a, C05c | Mostrar en Citas los detalles y el estado efectivo. | Abrir dos fichas: sin Meet y con Meet aún pendiente. La primera muestra ubicación y «Sin videollamada»; solo la segunda indica enlace pendiente. |
| [x] | C06b · C06a, C04c | Conectar el reintento de evento desde Citas y conservar el envío de enlace para las citas virtuales elegibles. | Reproducir C04a y reintentar desde la ficha. Desaparece el aviso y nunca aparece «Enviar enlace» para la presencial. Repetir con Meet pendiente: recuperar el enlace y verificar el envío autorizado. |
| [x] | C06c · C06b | QA de reprogramación y cancelación en Calendar. | Anotar la referencia de una presencial, cambiar la hora y luego cancelarla. El mock actualiza y elimina ese mismo ID sin crear un segundo evento ni una conferencia. |
| [x] | C07 · C03b | Ampliar el alta del bot y actualizar OpenAPI y contrato de agenda. | Con cada valor predeterminado, omitir el campo devuelve 201 con la modalidad correspondiente. Enviar el valor contrario sobre otro horario ofrecido prevalece para esa reserva. Un horario no ofrecido devuelve 409 con código `slot_not_offered` y no crea cita. |
| [ ] | C08a · C07 | Conectar la herramienta de reserva de Nea con los campos opcionales del contrato. | Registrar la petición del consumidor con datos ficticios: una petición sin preferencia omite el campo y «sin Meet» explícito envía false. |
| [ ] | C08b · C08a, C06c | QA del diálogo completo por el canal de prueba con el cerebro configurado. | Pedir una cita de cada modalidad. Ambas fechas coinciden en Calendar y Citas; solo el cliente que pidió Meet recibe un enlace. Anotar versión de Nea y los dos IDs. |
| [x] | C08c · C07 | QA de agenda apagada y aislamiento del Laboratorio. | Con AGENDA apagada verificar 404 en las rutas de reserva. Con AGENDA activa crear una cita de laboratorio y verificar que el número de eventos del mock no cambia. |

## S · Eliminar sede

| Hecha | ID y dependencia | Cambio acotado | Prueba de aceptación |
|---|---|---|---|
| [x] | S01a · inicio | Añadir la marca de retiro de sede en una migración aditiva. | Aplicar a Centro y Norte existentes. Ambas siguen activas y conservan sus IDs y la sede predeterminada. |
| [x] | S01b · S01a | Filtrar las lecturas operativas manteniendo la lectura histórica. | Con Norte retirada en el fixture, el selector operativo ofrece solo Centro. Un supervisor autorizado conserva el nombre Norte en su informe previo; una organización distinta sigue sin acceso. |
| [x] | S02a · S01a | Calcular los bloqueos de configuración de la sede: número dedicado, reglas territoriales y adscripciones activas. | Crear una sola dependencia por ensayo y quitarla. Su contador pasa de 0 a 1 y vuelve a 0. Una adscripción únicamente histórica no bloquea. |
| [x] | S02b · S01a | Contar contactos actuales, trabajo y citas pendientes vinculados a la sede. | Preparar un importado sin hilo, un hilo con trabajo pendiente y una cita futura. Verificar cada categoría contra los IDs sembrados. Un tramo cerrado cuyo contacto ya cambió de sede no suma un contacto actual al origen. |
| [x] | S02c · S02a, S02b | Exponer al propietario la vista previa de dependencias usando los conteos anteriores. | Propietario ve en la respuesta las categorías y valores de su fixture. Supervisor recibe 403 y propietario de B recibe 404 al solicitar la sede de A. |
| [x] | S03a · S02b | Añadir cambio de sede para el contacto importado que todavía carece de hilo. | Mover el importado de Norte a Centro con el propietario. Conserva ID, sigue sin conversación y deja de bloquear Norte. Una sede retirada no se puede elegir. |
| [x] | S03b · S03a, S02c | Permitir resolver el contacto bloqueante desde la UI. Para uno con hilo, enlazar al traslado que ya existe. | Desde el aviso de Norte abrir el contacto importado y cambiar su sede. Repetir con el contacto con hilo y verificar que se abre el flujo de traslado con nota y corte de historial. |
| [x] | S04a · S02c | Retirar una sede secundaria sin vínculos actuales, revalidando las dependencias dentro de la transacción. | Con una regla vigente devuelve 409 e identifica la regla; al quitarla devuelve 200. Repetir devuelve 200 con la misma fecha de retiro. |
| [x] | S04b · S04a | Proteger la última sede y sustituir la predeterminada en la misma transacción. | Con solo Centro, 409. Con Centro y Norte, retirar Centro eligiendo Norte deja exactamente una predeterminada activa. Una sustituta ajena o retirada deja ambas sedes como estaban. |
| [x] | S05a · S04a | Impedir nuevos vínculos de miembro y reglas de número hacia sedes retiradas al guardar. | Abrir el formulario con Norte activa, retirarla en otra sesión e intentar guardar cada tipo de vínculo pendiente. Ninguno queda creado. |
| [x] | S05b · S04a | Aplicar la misma precondición al enrutamiento y la asignación de contactos. | Intentar enrutar un nuevo contacto a Norte después de retirarla. El contacto no queda adscrito a Norte y sigue localizable por recepción o por el responsable autorizado. |
| [x] | S05c · S05a, S05b | QA concurrente del retiro y la asignación. | Con Norte libre, lanzar retiro y asignación de un contacto a Norte a la vez. Si gana el retiro, falla la asignación; si gana la asignación, el retiro da 409. Verificar en BD que una sede retirada nunca queda con el nuevo contacto. |
| [x] | S06 · S01b, S03b, S04b, S05c | Agregar «Eliminar sede» con conteos, acciones para resolver bloqueos y confirmación con nombre. | Cancelar conserva la sede. Tras corregir dependencias y confirmar, desaparece de Ajustes y de los selectores operativos; cifras previas siguen consultables. |

## M · Eliminar personal inactivo

| Hecha | ID y dependencia | Cambio acotado | Prueba de aceptación |
|---|---|---|---|
| [x] | M01 · inicio | Introducir fecha de retiro en membresía y filtrar el directorio. | Antes de aplicar una baja definitiva, los miembros inactivos heredados siguen visibles y reactivables. |
| [x] | M02 · M01 | Implementar DELETE solo para propietario y miembro inactivo de la organización. | Activo da 409, supervisor 403 y objeto ajeno 404 bajo propietario. Segunda petición sobre el ya retirado devuelve éxito. |
| [x] | M03a · M02 | Aplicar el retiro a reactivación y edición, incluida la carrera con DELETE. | Ejecutar reactivación y retiro del mismo inactivo en paralelo. Si gana reactivación, DELETE responde 409. Si gana retiro, reactivar falla y el miembro sigue retirado. |
| [x] | M03b · M02 | Excluir una membresía retirada de la resolución de acceso y del reparto. | En una sesión que pertenecía al retirado, la API no concede acceso a la organización. Desde el propietario, comprobar que no figura como candidato. El propietario sigue viendo el nombre del retirado en la nota histórica y la cuenta de control puede recibir trabajo. |
| [x] | M04 · M03a, M03b | Añadir confirmación «Eliminar del equipo» en la fila inactiva, distinta de «Reactivar». | Tras cancelar se puede reactivar. Tras eliminar desaparece del equipo y candidatos. Mensajes, notas y crédito anterior siguen identificando al autor. |

## B · Editar en Agente → Knowledge base

| Hecha | ID y dependencia | Cambio acotado | Prueba de aceptación |
|---|---|---|---|
| [x] | B01 · inicio | Comprobar el PATCH actual y validar campos según tipo de entrada. | Cambiar respuesta de P/R conserva pregunta, ID y tipo. Contenido vacío o de otro tipo da 422; sin permiso da 403. |
| [x] | B02 · B01 | Incorporar Editar/Guardar/Cancelar a preguntas y respuestas. | Pulsar «Editar» junto a la papelera, cambiar solo la pregunta y recargar. Verificar la nueva pregunta, la respuesta original y el mismo ID. La edición hace un PATCH sin borrar ni recrear la entrada. Cancelar otra edición conserva el original y no realiza petición de escritura. |
| [x] | B03 · B02 | Reutilizar el editor para bloques de texto y mostrar error recuperable. | Editar «Horario de prueba», interrumpir el PATCH en el navegador y pulsar Guardar. El error deja el texto en el editor; al recuperar la conexión, Guardar actualiza la misma fila una vez. |
| [x] | B04 · B03 | Añadir al guion la lectura posterior por el cerebro y una cuenta sin permiso. | Cambiar «¿Abren?» por «¿A qué hora abren?». El campo kb contiene la pregunta nueva una vez y «A las 9» antes del bloque. Tras recargar, el contador de caracteres aumenta. Como operador, «Editar» está oculto y el PATCH devuelve 403. |

## Cierre

Cada PR ejecuta `pnpm typecheck`, `pnpm lint`, `pnpm test` y `pnpm build`, y el guion E2E de su recorrido. QA registra SHA, actor, pasos, respuesta esperada/observada y evidencia sintética. Cubrir permisos y fallo además del camino feliz. Las casillas pendientes describen trabajo futuro.

## Verificación en Oral 10 · `9dc7817` · 4 de diciembre de 2026

Antes de subir: copias de Oral 10 correctas (PostgreSQL 22:00 UTC y media 22:20 UTC) y una copia de PostgreSQL adicional justo antes del despliegue (`2026-12-05T00-12-43-535Z`). Tejas Trading no se despliega al hacer push: su último despliegue es del 1 de diciembre y queda pendiente de una decisión aparte. Coolify desplegó `9dc7817` a las 19:16 de Bogotá y `/api/health` confirmó el SHA verificado, la Agenda activa y media escribible. La migración 0045 quedó aplicada: `availability.opciones` responde con el conector y el valor de Meet.

Recorrido con la cuenta de propietario de prueba y datos sintéticos (38/38):

- **C09/C10/C05a.** Se cambió «Con Meet» a «Sin Meet», se releyó, el diálogo recibió el nuevo valor y se restauró el original.
- **C1/C2/C3 con Google real.** En el hilo de prueba del responsable, una cita sin Meet con título, ubicación y descripción respondió 201. Quedó sincronizada, sin enlace, sin enlace pendiente ni entrega. Una cita con Meet generó su enlace de Meet. Al reprogramar la presencial, conservó «Sin Meet» y la sincronización. Las dos se cancelaron y quedaron sin sincronización pendiente. El propietario tomó el hilo para reservar y se lo devolvió a test Operador. No se envió ningún mensaje al contacto. IDs: `bk_prwjsb8axlfx6ki1enn9`, `bk_ormcsndix03vlvee9w53`.
- **B.** Se creó una P/R de prueba, se cambió solo la pregunta y se conservaron el id y la respuesta. Un campo de otro tipo y una respuesta vacía dieron 422. La entrada se eliminó.
- **S.** Una sede desechable con cero dependencias se retiró con 200. Repetir el retiro dio 200. La sede desapareció de Ajustes y su nombre quedó reservado (409). La vista previa de «Sede principal» mostró sus dependencias actuales, y la sede no se tocó.
- **M.** Una cuenta desechable activa dio 409 al intentar eliminarla. Después de desactivarla, siguió visible. Eliminarla dio 200 y repetirlo también. Desapareció de Equipo, reactivarla dio 409 y su inicio de sesión dio 403.

**Retroalimentación · `6a3d00a`.** Tras retirar la sede «Poblado», Operación y horarios seguía mostrando su horario y su política hasta recargar. El servidor ya las filtraba: la sección conservaba lo que leyó al montarse. Ahora la página la vuelve a montar al crear o retirar una sede. `e2e-bajas` lo comprueba y fallaba sin la corrección (166/166 con ella). En Oral 10 se retiró desde la UI una sede desechable y desapareció de la sección sin recargar.

**QA del dueño por WhatsApp · `6a3d00a` · 4 de diciembre de 2026.** Con «Sin Meet» como valor del negocio, Nea (imagen actual, sin los campos nuevos) agendó una cita desde la línea de prueba. La cita apareció en Google Calendar y en Vocero sin enlace de Meet; al cancelarla en Vocero, el evento desapareció de Google. Esto confirma en vivo que una reserva del cerebro que omite `includeGoogleMeet` usa el valor de la organización. C08b sigue abierta solo para la modalidad elegida por el cliente en cada cita, que depende de C08a.

**Tejas Trading · `b01a5ee` · 4 de diciembre de 2026.** Tejas no tiene copias programadas: sus variables `COPIAS_BUCKET_*` están vacías. Antes de desplegar se tomó un `pg_dump` local en `/data/predeploy/tejas-pre-069.dump` (61 tablas, legible con `pg_restore`). Por un error al reutilizar la tarea temporal, ese archivo se sobrescribió después con un volcado posterior a las migraciones. Coolify desplegó `b01a5ee` (de `d0550eb`), el arranque aplicó 0043–0045 y las columnas nuevas están presentes. `/api/health` responde bien, pero no muestra el SHA porque Tejas no recibe `SOURCE_COMMIT` en el build. Queda pendiente configurar copias fuera del servidor para Tejas. El mismo commit quedó en `main` de sramzz/self-vocero; `main` de sramzz/vocero-crm sigue en `6d04044` y diverge.

**Pendiente.** C08a y C08b: falta conectar la herramienta de reserva de Nea con `includeGoogleMeet`, `title` y `location`, en [sramzz/nea-agent](https://github.com/sramzz/nea-agent), como proyecto aparte, y hacer la QA por WhatsApp con el cerebro. Mientras tanto, si Nea omite el campo, se aplica el valor de la organización. Falta también la verificación visual por el equipo de los diálogos de Agendar, Sedes y Equipo en Oral 10, y la promoción a `main` de sramzz/vocero-crm, que diverge y necesita un PR.

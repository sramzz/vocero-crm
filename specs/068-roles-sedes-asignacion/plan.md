# Plan 068 — Entrega por incrementos

[Comportamiento aprobado](spec.md) · [Orden de trabajo y pruebas](tasks.md). Diseño propuesto sobre Next.js, Better Auth, Drizzle y PostgreSQL existentes. Los nombres de campos y rutas nuevas que siguen son de diseño.

## Punto de partida y puerta constitucional

Antes de diseñar: el [esquema](../../src/lib/db/schema.ts) guarda el rol en `member`, una identidad por organización/canal, un hilo real y una tarjeta de pipeline por contacto. El [contexto de sesión](../../src/lib/auth/session.ts) resuelve la membresía. Hay comprobaciones directas de rol en rutas y un [permiso general de configuración](../../src/lib/auth/roles.ts). Los [eventos](../../src/app/api/events/route.ts) se suscriben por organización y el [servidor de adjuntos](../../src/app/api/media/%5BassetId%5D/route.ts) también autoriza a ese nivel. La [bitácora de etapas](../../src/server/leads/stage-history.ts) ya registra al actor. El [handoff](../../src/app/api/bot/handoff/route.ts) es idempotente y devuelve `{ok:true}`.

Después del diseño: todas las tablas de dominio nuevas llevan `organization_id NOT NULL`, índices con organización primero y relaciones verificadas dentro de la organización. Las consultas pasan por [scoped](../../src/lib/db/tenant.ts) y añaden alcance de sede, recepción o tramo. No se añade proveedor externo. Estado, relojes y reparto sobreviven a reinicios en Postgres. SSE publica tras commit. El cerebro sigue fuera del CRM, WhatsApp usa el cliente Meta existente y el Laboratorio queda aislado de colas, métricas y envíos reales. El plan exige pruebas en vivo felices e infelices. Cumple I–IX de la [constitución](../../.specify/memory/constitution.md).

## Modelo de datos y migración

| Registro propuesto | Claves, relaciones e invariantes |
|---|---|
| Perfil de equipo y sedes | Conservar `user.name` para Better Auth, añadir nombre y apellido estructurados al perfil. Mantener `member` como identidad de membresía. Roles funcionales en catálogo tipado con claves estables. Vincular miembro–sede y miembro–recepción con unicidad por pareja. Toda FK de ámbito debe impedir cruces entre organizaciones, también en inserciones concurrentes. Un equipo predeterminado por sede; sus políticas pueden vivir en la propia sede. |
| Configuración del número | Enlazar el número receptor con modo dedicado/sede o compartido/pregunta; en este último, una respuesta normalizada por número tiene un solo destino. Guardar zona IANA, intervalos semanales y umbral de espera por sede. Para recepción, configurar horario del número compartido mientras se desconoce el destino. El horario de atención funciona con AGENDA apagada. |
| Contacto e historial | Sede actual anulable en el contacto, incluso si se importó antes de que exista hilo. Al crear hilo, abrir tramo de recepción o sede. Cada tramo referencia hilo, ámbito, apertura y cierre; índice único parcial para un solo tramo abierto por hilo. Mensajes, notas, datos sensibles de ficha y eventos visibles se ligan al tramo en el que nacieron. Identidad y datos básicos de contacto acompañan al cliente. Una transferencia cierra/abre tramos en una transacción y crea la nota para el destino; excluye notas privadas anteriores. En un regreso A→B→A se leen los tramos autorizados, nunca el intervalo de B. |
| Trabajo humano | Un registro vigente por hilo con estado (agente, en cola, en atención, esperando cliente, finalizado), miembro responsable opcional, versión para detectar cambios concurrentes, instante de entrada en cola y esperas. Registrar en historial cada alta, asignación, relevo, traslado y cierre con motivo y actor (humano, cerebro o sistema). Derivar la demora de las marcas horarias. Indexar cola por organización, sede, estado y orden de llegada. |
| Presencia y reparto | Persistir última señal por sesión/pestaña, disponibilidad explícita del miembro y estado del turno. Al finalizar turno invalidar señales anteriores para que otra pestaña no reabra el turno. Registrar prioridad de reparto por sede y miembro y la última asignación para desempatar. Serializar el reparto por sede. Identificar cada operación reintentable con una clave única en su organización. |
| Oportunidad y medición | Conservar el lead actual y añadir episodios comerciales con ID, lead, sede de origen, crédito inicial, apertura/cierre y actor de cierre; un episodio abierto por lead. La cobertura cambia responsable, nunca acredita dos veces. Una oportunidad cerrada seguida de una compra nueva abre otro episodio por acción explícita desde la atención; un saludo por sí solo no genera crédito. Un mensaje nuevo guarda autor humano verificable, origen y tramo. Agregar por contacto distinto en período, sede histórica y autor. Etapas se escriben solo mediante la puerta existente. |

**Expansión primero.** Generar migraciones aditivas con `pnpm db:generate` desde el estado real de `drizzle/`. Preservar claves públicas y nombres conocidos. Crear sede y equipo inicial una sola vez por organización; asignar miembros ordinarios a esa sede y mantener al propietario. Conservar las facultades existentes del `admin` heredado con una entrada de compatibilidad hasta que el propietario elija un rol; no ofrecerlo en altas. Conservar el nombre anterior al pedir datos estructurados en la siguiente edición. Para hilos previos crear tramo inicial y relacionar sus mensajes por lote reanudable; los importados conservan su identidad. En base previa de una sede, solo un handoff pendiente verificable se importa a cola; ante duda dejar el hilo consultable para revisión. No reconstruir créditos ni autores por conjetura. En instalación nueva con número compartido, todo contacto entrante sin sede comienza en recepción.

**Activación.** En rama de integración, expandir datos y adaptar lectores y escritores antes de habilitar el trabajo multisede. Autorizar desde el primer uso en ambos lanzamientos. Mientras falte una superficie crítica, verificar localmente y en staging sin datos reales. Ensayar en una copia local la migración desde el esquema anterior y por segunda vez; comprobar cantidades, IDs, adjuntos, estados y tiempos del migrador. Volver a una versión que solo filtre por organización expondría información entre sedes. Tras activar multisede, usar una corrección compatible o restaurar el respaldo verificado en entorno aislado antes de reabrir el servicio.

## Autorización y contratos

- Un módulo de dominio decide `permiso + ámbito + recurso + relación`. Permisos distintos para leer un tramo, responder al hilo propio, cederlo, asignar la cola, tomar el hilo, trasladar sede, ver estadísticas personales/de sede y administrar configuración. La API obtiene actor y ámbitos desde sesión o credencial de servicio. El menú consume las capacidades calculadas. El servidor valida cada operación, incluidas las rutas de organización de Better Auth. Un rol desconocido recibe cero facultades. El cuarto rol de prueba combina lectura e informes sin tocar handlers.
- Rutas humanas internas: lecturas por ámbito y POST para asignar, ceder, asumir, finalizar turno y trasladar. Zod en todos los inputs. Para escrituras concurrentes enviar la versión vista de la asignación. Respuestas: 401 sin sesión, 404 si el recurso no es visible, 403 si es visible pero falta permiso, 409 por versión/cupo/estado incompatible, 422 por entrada inválida. Un rechazo nunca toca Meta. Revalidar asignación en el preenvío común; ordenar la autorización de un envío respecto a un traslado concurrente y conservar el tramo de un envío ya aceptado aunque su estado llegue tarde.
- Para SSE conservar nombres y formas vigentes, filtrar por destinatario y tramo, recalcular acceso tras un cambio de rol/sede y aplicar el mismo filtro al recuperar con `since`. Para invalidar una vista que pierde acceso emitir una invalidación mínima sin datos del nuevo destino. Purgar caché local, borrador y vista previa al perder permiso. Notas siguen fuera del despacho al cerebro. Descargar/reutilizar media requiere acceso a un mensaje autorizado que la referencie; verificar ambos extremos de reenvíos, citas y respuestas. Cubrir también resultados, búsqueda, exportaciones si existen, agenda cuando esté activa y reportes alternos.
- Mantener `POST /api/bot/handoff` con `conversationId`, `reason` opcional y respuesta vigente. Internamente crea trabajo humano una sola vez aunque llegue sin la herramienta de reparto. Proponer `GET /api/bot/context` con bloque aditivo de enrutamiento (modo, pregunta, alternativas autorizadas, próximo horario y estado actual) y `POST /api/bot/routing` con `conversationId`, `operationId`, acción `route` o `handoff`, respuesta territorial o preferencia por representante anterior cuando aplique. La acción route resuelve el destino desde las reglas y conserva respuesta automática; handoff pausa IA y solicita la cola o reparto autorizado. Enrutamiento posterior a sede distinta queda reservado al humano. Respuesta 200 con destino confirmado (recepción, cola o asignación) e identificadores autorizados; reproducir el resultado del mismo operationId y devolver 409 si se reutiliza con distinto cuerpo. Mantener el formato de error existente, 401 para llave inválida, 404 para hilo inexistente, 409 para estado incompatible o herramienta apagada y 422 para cuerpo inválido. Una respuesta territorial sin coincidencia es un resultado válido de recepción.
- Documentar el contrato en `docs/openapi.json`, actualizar el perfil de herramientas de forma aditiva y mantener byte a byte el evento ya firmado. La autorización se comprueba en el servidor aunque Nea proponga una sede o persona. Un cerebro antiguo puede entregar a humano; el CRM no le promete que sabrá hacer la nueva pregunta. En el lanzamiento probar la secuencia pregunta → respuesta → herramienta → confirmación con la versión de Nea que la consuma. El mensaje al cliente debe salir antes de pausar IA; confirmar solo cola/horario conocidos y persistir el handoff también si ese envío falla.
- Un número por instalación permite modo dedicado o compartido. La unicidad actual en `meta_credentials.organization_id` y el envío por credencial de organización implican un trabajo distinto para varios números simultáneos: guardar identidad del número receptor en el hilo/envío, resolver credenciales y plantillas por número, revisar deduplicación de contactos entre números y migrar la unicidad antes de ofrecer esa opción en Ajustes. Los dos lanzamientos permiten mantener el transporte actual.

## Dónde empezar en el repositorio

| Cambio | Puntos de entrada actuales |
|---|---|
| Equipo y accesos | `src/lib/auth/roles.ts`, `src/lib/auth/session.ts`, `src/lib/nav.ts`, `src/app/api/settings/team/route.ts`, `src/components/settings/team-client.tsx` |
| Ingesta, asignación y transferencia | `src/server/inbox/ingest.ts`, `src/server/inbox/queries.ts`, `src/server/inbox/send.ts`. Agrupar las nuevas operaciones de asignación en dominio con transacción compartida. |
| Visibilidad en vivo y adjuntos | `src/server/events/bus.ts`, `src/app/api/events/route.ts`, `src/components/use-events.ts`, `src/server/inbox/quotes.ts`, `src/server/inbox/forward-message.ts` |
| Cerebro y métricas | `src/server/bot/`, `src/server/brains/deliver.ts`, `src/server/analytics/`, `src/server/leads/stage-history.ts`, `docs/openapi.json` |

## Reglas que necesitan una prueba determinista

1. **Reparto individual.** Para cada oportunidad nueva asignada automáticamente o por excepción, repartir una unidad de prioridad entre los representantes autorizados en línea en ese instante, incluidos los temporalmente llenos. El elegido consume una unidad. Entre candidatos con cupo se escoge el saldo mayor y, en empate, quien lleva más tiempo sin recibir (por último, ID estable). Usar precisión determinista. Inicializar un turno nuevo en el nivel medio de los activos que compiten, sin abonar oportunidades perdidas fuera de línea. El historial de oportunidades recibidas conserva totales reales. Relevar, retomar una oportunidad abierta y reintentar la misma petición consumen cero unidades. En modo compartido ordenar por carga activa, después por turno. El reparto posterior al cierre se dispara también al volver en línea, liberar cupo y abrir horario.
2. **Respuesta y demora.** Persistir instantes UTC y calcular duración efectiva con el horario local y sus excepciones de cierre si están configuradas. Usar el umbral del propietario; marcar cuando la espera **supera** ese valor. No reiniciar por un segundo entrante. Una salida fallida conserva la espera; si llega un fallo tardío, recalcular con la siguiente respuesta válida. La espera humana comienza en el handoff o en un entrante humano anterior pendiente. Fuera de horario se puede recibir y responder con el cerebro, el reparto automático al equipo reanuda al abrir. Al trasladar entre horarios, conservar minutos ya consumidos en origen y continuar en destino.
3. **Historial y carrera.** Bloquear por hilo al trasladar y fijar en la escritura el tramo de cada mensaje. Un callback de estado pertenece al mensaje original. En traslado conservar crédito y desasignar al antiguo responsable; destino recibe la nota e inicia cobertura en cola. Una versión obsoleta fuerza recarga. Eliminar/conservar historial sigue las reglas de borrado vigentes.
4. **Supuestos revisables de implementación.** Para los ensayos, gracia de presencia de cinco minutos desde la última señal de cualquier pestaña; una sesión de nuevo turno requiere acción explícita. A falta de un evento comercial externo, la atención marca una compra como nueva en un lead ya cerrado. En datos previos ambiguos el destino y el autor históricos quedan pendientes de revisión. Revisar estos valores en staging antes de lanzamiento; los horarios, el cupo y las preguntas reales los define el propietario.

## Hitos y salida

| Hito | Entrega que se puede demostrar |
|---|---|
| A · Base y accesos | Migrar la demo y dar de alta operador/supervisor con sus ámbitos. |
| B · Recepción e historial | Situar una entrada en la sede correcta y probar corte de historial y permisos en dos sesiones. |
| C · Turnos y reparto | Recibir un handoff, asumirlo, cederlo y reproducir los dos modos bajo concurrencia. |
| D · Medición y lanzamiento | Reconciliar cifras contra mensajes y episodios, verificar recepción real con el cerebro y ensayar ambas instalaciones. |

Cada PR pasa `pnpm typecheck`, `pnpm lint`, `pnpm test` y `pnpm build`. Añadir al guion E2E el comportamiento visible de cada incremento y probar con los mocks existentes. Repetir con banderas CI apagadas y encendidas. Antes de producción revisar el SHA aprobado en staging según el [flujo del fork](../../docs/flujo-del-fork.md). El guion de QA documenta los ensayos locales y el cierre en staging.

## Decisiones de implementación

El identificador `member` se conserva para operadores existentes. La sede predeterminada se llama «Sede principal». El cupo inicial es cinco y el dueño puede cambiarlo por sede. Las herramientas `enrutar` y `repartir` se activan explícitamente en el perfil del agente. La configuración del número se elimina al reemplazarlo, y los tramos anteriores conservan su identificación histórica.

## Desactivación y reactivación · seguimiento Oral 10

La baja es reversible. La membresía conserva el rol, las sedes, Recepción y
las referencias históricas. Una columna aditiva indica el estado y otra guarda
la última revocación de sesiones. La política del servidor exige un propietario
activo y protege al último propietario activo bajo el bloqueo de equipo.

La baja bloquea los hilos de la cartera antes de tomar el bloqueo de equipo.
Si otro proceso agregó trabajo en ese intervalo, la transacción reintenta con
la cartera actual. En una sola transacción revoca las sesiones, termina el
turno y registra los cambios de atención. Los hilos activos vuelven a la cola
de su mismo ámbito. Los hilos en espera quedan sin responsable y recuperan
cobertura con el próximo entrante. La invalidación de SSE y el reparto se
disparan después del commit. Reactivar permite un nuevo login con el ámbito
guardado y mantiene el historial de sesiones revocadas.

**Puerta constitucional.** Escrituras y lecturas de dominio acotadas por
organización, baja repetible, migración aditiva y sin dependencias externas.
La API de Equipo es interna; los contratos públicos del cerebro se conservan.
La verificación viva usa cuentas de prueba y mide el siguiente acceso y el
estado de cada hilo después de confirmar la baja.

## Recuperación de contraseña · seguimiento Oral 10

El conector opcional entrega un único correo de recuperación mediante un relay
HTTPS administrado por la instancia. El CRM envía un POST autenticado con
`to`, `subject` y `text`. Se activa con `CORREO_RECUPERACION=on`, URL y
token de runtime. Sin esas variables, el login indica cómo pedir ayuda al
responsable. La API deja el flujo deshabilitado. Sin respuesta del relay se
registra el fallo sin el correo ni el enlace. La respuesta pública es genérica.

Better Auth almacena el identificador de verificación con hash, consume el token
una sola vez y expira el enlace a los 30 minutos. El enlace lleva el token en el
fragmento para que no llegue a los logs HTTP. Después del cambio se invalidan
las sesiones y se vuelve al login.

**Puerta constitucional.** Proveedor apagado por defecto, aislado tras el
adaptador y con el token en los secretos de runtime. La verificación usa un
buzón sintético y cubre el modo deshabilitado. El relay se configura y comprueba
con un destinatario de prueba antes de activar la entrega en una instancia.

## Enlace tardío · seguimiento Oral 10

La cita conserva la marca de que el enlace llegó tarde y una referencia al
mensaje enviado desde Citas. El reintento consulta el evento de Google ya
creado. Cuando haya enlace, la persona responsable puede enviarlo desde el
detalle de la cita. Se aplican las guardas de ventana, ámbito, responsabilidad
y Laboratorio de la bandeja. La entrega queda visible hasta que el canal informa
«entregado» o «leído». Un fallo sigue visible y permite repetir el envío cuando
la ventana lo admita. La confirmación inicial sigue en el cerebro y consume el
contrato público existente de reservas.

**Puerta constitucional.** Migración aditiva, campos solo en la API interna,
envíos por el adaptador existente, lecturas de estado acotadas al ámbito y
deduplicación de clics bajo el bloqueo del hilo.

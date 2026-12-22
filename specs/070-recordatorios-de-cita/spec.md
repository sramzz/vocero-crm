# 070 — Recordatorios de cita y avisos al paciente

**Estado: hecha.** Unida en `codex/coolify-deploy` el 5 de diciembre de 2026 y
desplegada en Oral 10. Diseño del 4 de diciembre de 2026. Decisión
de arquitectura y su porqué: [ADR-003](../../docs/adr-003-recordatorios-por-barrido.md).
El lado de Nea vive en su propio proyecto (`sramzz/nea-agent`), no aquí.

## Intención

Que el paciente no olvide su cita y se entere cuando el negocio la cancela o la
mueve, por WhatsApp y llamándolo por su nombre. Hoy el CRM no manda nada antes
de una cita, cancelar o mover en Citas es silencioso, y Nea tiene escrito en su
código que este negocio «NO manda recordatorios». Las plantillas con variables
ya existen (Ajustes → Plantillas), pero se mandan a mano y el nombre se teclea.

## Historias y criterios

| ID | Historia | Resultado observable |
|---|---|---|
| V1 | Como negocio con más de una sede quiero que cada cita diga en qué sede es. | La cita guarda su sede. Al agendar desde el hilo, la sede empieza en la del hilo (o la del contacto, o la predeterminada) y, si hay más de una sede activa, se puede cambiar. Con más de una sede activa, el título de la cita —en Citas y en el evento de Calendar— termina en « · Sede». Con una sola sede nada cambia. Nea no elige sede: la cita toma la del hilo. |
| R1 | Como propietario quiero decidir cuántos recordatorios salen y cuándo. | En Ajustes → Agenda → Recordatorios hay una lista: cada recordatorio es *cantidad + unidad* (minutos, horas, días, semanas). Por defecto: 1 semana, 1 día y 1 hora. Puedo agregar, quitar y cambiar; se guarda en minutos. Un interruptor «Enviar recordatorios» los enciende; empieza apagado. |
| R2 | Como propietario quiero que los recordatorios usen una plantilla aprobada con el nombre del paciente. | Elijo UNA plantilla aprobada para todos los recordatorios y, para cada `{{n}}`, qué la llena: nombre del paciente, fecha, hora, sede, ubicación o nombre del negocio. Una vista previa muestra el mensaje con una cita de ejemplo. Sin plantilla aprobada, el interruptor no enciende y dice por qué. |
| R3 | Como paciente quiero recibir cada recordatorio a su hora. | Cada cita real por venir recibe sus recordatorios hasta 5 minutos después de su hora (p. ej. el de «1 hora» llega entre 60 y 55 minutos antes), con fecha y hora en la zona del negocio. Da igual si la agendó Nea o el personal. |
| R4 | Como negocio no quiero recordatorios equivocados. | Un recordatorio cuya hora ya pasó cuando se agendó o movió la cita no sale (agendada a 3 días: sin el de 1 semana). Cancelar la cita apaga los que faltan. Moverla genera los de la nueva hora. Nunca sale dos veces el mismo recordatorio de la misma cita y hora. Una cita del Laboratorio jamás recibe uno. |
| R5 | Como personal quiero ver qué recordatorios tiene una cita. | El detalle de la cita muestra cada recordatorio: enviado (con hora), pendiente, omitido (con motivo) o fallido. El recordatorio aparece en el hilo como mensaje automático, distinguible del personal y de Nea. |
| R6 | Como paciente quiero poder dejar de recibirlos. | El contacto tiene «No enviar recordatorios». Encendido, sus citas no reciben recordatorios (quedan como omitidos con ese motivo). |
| A1 | Como personal, al cancelar una cita en Citas, quiero decidir si se avisa al paciente. | «Cancelar cita» pide confirmación y ofrece «Notificar al paciente por WhatsApp». Si se marca, sale la plantilla de cancelación con su nombre, aunque quien cancela no lleve ese hilo (p. ej. el propietario). Si el aviso falla, la cita queda cancelada igual y el fallo se ve. |
| A2 | Como personal, al mover una cita en Citas, quiero decidir si se avisa al paciente. | Igual que A1, con la plantilla de reprogramación (fecha y hora nuevas; opcionalmente las anteriores). |
| N1 | Como paciente que agenda con Nea quiero saber que me recordarán la cita. | Con recordatorios encendidos, Nea lo menciona al proponer la confirmación de la cita y el mensaje de confirmación lo repite en una línea con los tiempos configurados. Apagados, sigue sin ofrecerlos. *(Proyecto Nea.)* |
| N2 | Como paciente que responde a un recordatorio quiero que Nea entienda a qué respondo. | Si confirma, Nea agradece. Si no puede, ofrece horarios y mueve la cita. Si quiere cancelar sin nueva fecha, Nea le dice con amabilidad que recepción le ayuda y pasa el hilo a recepción. Si el hilo está con el personal, Nea no interviene. *(Proyecto Nea + contexto del CRM.)* |

## Reglas y garantías

- **Integridad antes que puntualidad.** Puede llegar hasta 5 minutos tarde;
  jamás debe salir para una cita cancelada, ni para la hora vieja de una cita
  movida, ni dos veces. El porqué está en el ADR-003.
- **Cuándo un recordatorio es elegible**: su hora de envío (`inicio − minutos`)
  es posterior a (a) el momento en que la cita recibió su horario actual y
  (b) el momento desde el que rige la lista de recordatorios vigente. Así,
  encender los recordatorios o cambiar la lista no dispara una ráfaga de
  envíos atrasados para las citas ya agendadas.
- **Cuándo sale**: el barrido lo toma cuando su hora de envío llegó, la cita
  sigue `agendada`, no ha empezado, y no hay otro recordatorio de la misma cita
  más cercano que también ya venció (tras una caída del proceso sale solo el
  más reciente; los anteriores quedan omitidos como «superado»).
- **Una vez como máximo** por (cita, minutos antes, horario de la cita). Si se
  pierde la respuesta de Meta tras enviar, el recordatorio queda «incierto» y
  no se reintenta: un duplicado le cuesta más al negocio que un recordatorio de
  menos, porque los otros recordatorios siguen saliendo. Solo se reintentan,
  en los barridos siguientes y mientras siga vigente, los errores que prueban
  que la petición nunca llegó a Meta: WhatsApp sin conectar o credencial
  vencida. Un error de red o un 5xx no lo prueban (la respuesta pudo perderse
  después de enviar), así que quedan «inciertos» (decisión del 2026-12-05).
- **Solo WhatsApp**: Instagram y Messenger no tienen plantillas; esas citas
  quedan omitidas con ese motivo. Sin conversación o sin identidad utilizable,
  también omitida con motivo.
- **Nombre**: el `name` del contacto tal como está guardado (el personal lo
  corrige en el contacto). Si está vacío, es solo un teléfono o es el nombre
  provisional «Contacto de WhatsApp» que recibe quien no trae perfil, se usa
  el texto de respaldo configurado junto al mapeo.
- **Sandbox**: una cita `is_test` jamás llega al barrido ni a un aviso; el
  sender lanza excepción si algo lo intenta (guardrail existente).
- **Multi-tenant**: toda tabla nueva con `organization_id` y toda query por
  `scoped()`. Todo detrás de la bandera `AGENDA`.

## Convivencia con la 071 (chequeo vital)

Revisado el 5 de diciembre de 2026 contra `specs/071-chequeo-vital/`: no hay
choque de migraciones (la 071 no migra) ni de módulos. Una regla compartida: la
señal «Clientes esperando» de la 071 (T08) toma como respuesta humana cualquier
saliente con `origin <> 'ai'`. Con la 070, un recordatorio o aviso automático
(`origin = 'automatico'`) enviado después del traspaso callaría esa alarma sin
que nadie haya contestado. La condición correcta para la 071 es
`m.origin NOT IN ('ai', 'automatico')`. Se avisa al proyecto de la 071; esta
feature no toca sus archivos.

## Fuera de alcance

- **No-objetivos**: botones de respuesta rápida en la plantilla
  («Confirmo» / «Reprogramar»); que Nea cancele citas (por ahora pasa a
  recepción); plantillas distintas por recordatorio (el modelo lo permite
  después: hoy una sola); avisos cuando Nea mueve una cita (Nea ya lo dice en
  el chat); recordatorios por Instagram o Messenger.
- **Anti-objetivos** (fracaso aunque «funcione»): un recordatorio para una cita
  cancelada o con la hora vieja; un paciente que recibe el mismo recordatorio
  dos veces; una ráfaga de recordatorios atrasados al encender la función; un
  aviso fallido que impide cancelar o mover; una cita de prueba que toca Meta;
  que los recordatorios cuenten en Resultados como respuestas del personal o
  del agente.

## Enfoques

| | Cómo | A favor | En contra |
|---|---|---|---|
| **A — Barrido (elegido)** | Un worker in-process cada 5 minutos calcula, a partir de las citas y la configuración, qué recordatorios vencieron y no han salido; los reclama y los envía. | Cambiar la configuración aplica de inmediato; mover/cancelar no requiere mantenimiento extra; una sola pieza decide. Mismo patrón que los workers existentes (despacho 2 s, webhooks 10 s, reparto 30 s). | Hasta 5 min de retraso; una consulta indexada cada 5 min aunque no haya nada. |
| B — Programar al agendar | Al agendar se insertan filas pendientes; mover/cancelar/reintentar las reescriben; un worker manda las vencidas. | Lista concreta por cita. | Cada camino que crea, mueve o cancela (personal, Nea, reintentos) debe mantenerlas; cambiar la configuración reescribe todas las futuras. Más formas de mandar uno con la hora vieja. |
| ~~C — Que Nea los mande~~ | — | — | Descartado: el CRM debe funcionar sin cerebro, las citas del personal también necesitan recordatorios y el token de WhatsApp no sale del CRM. |

El dueño eligió **A con barrido cada 5 minutos** (un barrido por minuto le
pareció desperdicio; 5 min de retraso no le importan al paciente porque el
mensaje dice la hora exacta). La mejora futura recomendada, y cuándo
adoptarla, está en el ADR-003.

## Decidido por el dueño

- Lista de recordatorios configurable: cantidad + unidad (minutos/horas/días/
  semanas); por defecto 1 semana, 1 día, 1 hora.
- Una plantilla de recordatorio para todos; aparte, una de cancelación y una de
  reprogramación (3 plantillas en total, configuradas por adelantado).
- Un recordatorio cuya hora ya pasó no se manda.
- Cancelar o mover en Citas pregunta «¿Notificar al paciente?».
- Nea **avisa** de los recordatorios antes de confirmar; no pide permiso. Es
  un cambio deliberado frente a Vocero Cloud, donde Nea pide consentimiento
  por cita (`reminderConsent`). Quien no los quiera lo dice y se respeta (ver
  «Rechazo» abajo).
- Al responder a un recordatorio, Nea actúa según lo que diga el paciente;
  cancelar sin nueva fecha → recepción, con amabilidad.
- Arquitectura A con barrido cada 5 minutos.
- **Orden de salida** (aprobado el 4 de diciembre de 2026): (1) sale la parte
  del CRM con los recordatorios **apagados** en Oral 10; (2) N1/N2 se hacen en
  el fork `sramzz/nea-agent` (clon local en
  `/Users/sramzzs4d/Projects-sramzz/nea-agent`), por otro agente en un proyecto
  aparte, junto con el parche de horario que hoy aplica
  `integraciones/nea/aplicar-horario.py`; (3) Oral 10 pasa a la imagen del
  fork, se verifica en vivo y solo entonces se encienden los recordatorios.
  Este repositorio no toca el código de Nea.

## Decidido por Claude (corregibles)

- **Una vez como máximo** ante respuesta perdida de Meta (ver Reglas).
- **Tras una caída, solo el más reciente** de los vencidos de una misma cita.
- **«No enviar recordatorios» por contacto** (R6): la política de WhatsApp
  exige respetar a quien pide no recibir mensajes.
- **Rechazo desde Nea**: si al oír el aviso el paciente dice que no los
  quiere, Nea agenda con `recordatoriosAceptados: false` (campo opcional nuevo
  en `POST /api/bot/bookings`, mismo nombre de concepto que el
  `reminderConsent` de Vocero Cloud; omitido ⇒ sí) y esa cita queda sin
  recordatorios (omitidos con ese motivo). La casilla del contacto la maneja
  el personal.
- **Sede y ubicación**: la cita gana sede (V1) y la plantilla puede usar su
  nombre. La sede no tiene dirección en el CRM, así que la variable
  «Ubicación» usa la `ubicacion` de la cita (069) y, si está vacía, la
  dirección por defecto de los ajustes de recordatorios. Una dirección por
  sede queda para después. Con una sola clínica basta la dirección por defecto
  (o escribirla fija en la plantilla, con el enlace de Maps).
- **Sede de las citas ya existentes**: la migración copia a las citas
  agendadas futuras la sede actual de su contacto. Los eventos de Calendar ya
  creados no se renombran (cero llamadas externas al migrar, como en 069).
- **Límite que no cambia aquí**: la agenda sigue siendo UNA para todo el
  negocio (un solo hueco por instante, índice `booking_org_active_slot_uq`).
  Dos sedes no pueden tener citas a la misma hora. Agendas por sede son otra
  feature.
- **Los envíos automáticos no son mensajes del personal.** Recordatorios y
  avisos A1/A2 salen por el camino de sistema de `escribirEnHilo` (sin actor:
  bloquea la conversación pero no exige ser responsable del hilo; tampoco lo
  frena que la IA esté pausada). Así el propietario que cancela sin llevar el
  hilo también puede avisar. No saldan la espera del paciente
  (`saldarEsperaHumana`) ni cuentan como atención del equipo en Resultados.
  Quién disparó un aviso queda en el registro del envío y se ve en el detalle
  de la cita, no como autor del mensaje. Ese mismo registro hace que un doble
  clic en «Cancelar y notificar» mande un solo aviso.
- **Límites**: hasta 5 recordatorios; mínimo 15 minutos antes (con barrido de
  5 min, uno de 10 llegaría a 5); máximo 8 semanas.
- **Plantilla sugerida**: junto al selector, «Crear plantilla sugerida» crea la
  plantilla de recordatorio (categoría *Utility*) con el mapeo ya hecho, por
  la vía existente de `createTemplate`. Texto propuesto: «Hola {{1}}, te
  recordamos tu cita en {{2}} a las {{3}} del {{4}}. Si necesitas cambiarla,
  respóndenos por aquí.» Igual para cancelación y reprogramación. La hora va
  antes de la fecha para que «p. m.» nunca quede pegada a un punto.
- **Respaldo del nombre**: por defecto «paciente», editable.
- **Casilla «Notificar» marcada por defecto** cuando la plantilla está aprobada
  y el contacto es alcanzable por WhatsApp; deshabilitada con el motivo si no.
  Excepción: al cancelar una cita cuya hora ya pasó empieza sin marcar.
- **El aviso sale después de confirmar la cancelación/el cambio**; su fallo no
  revierte la acción.
- **Origen del mensaje**: recordatorios y avisos se guardan con un origen
  propio (p. ej. `automatico`) y sin autor, para que el hilo los etiquete y
  Resultados no los cuente como respuesta de nadie.
- **N1 en dos lugares**: Nea lo menciona al pedir confirmación (prompt) y la
  confirmación fija lo repite en una línea (texto determinista: lo que el
  modelo olvide, el código lo dice).
- **Contexto para Nea (N2)**: Nea no recibe el historial del CRM (lleva su
  propia memoria; ver `/api/bot/context`), así que no vería el recordatorio.
  `GET /api/bot/context` agrega a `booking` los recordatorios enviados de esa
  cita (cuál y cuándo) y el perfil declara si los recordatorios están
  encendidos y sus tiempos. Contrato en `docs/openapi.json`, compatible hacia
  atrás (campos nuevos opcionales).

## Para el constructor

- Esquema exacto (tabla de envíos con clave única por cita + minutos + horario;
  columnas de configuración; marca de «horario fijado» en la cita; casilla del
  contacto), con migración nueva en `drizzle/` y relleno seguro para citas
  existentes.
- Cómo se reclama y se envía sin carreras con cancelar/mover (ver ADR-003:
  serializar con el candado de la cita / `escribirEnHilo`, re-verificar dentro
  del candado; el reloj solo decide la puntualidad).
- Formato de fecha y hora (es-CO, zona de la agenda), textos de la UI, y el
  mapeo de variables de la plantilla de reprogramación.
- Cómo el arnés E2E controla el reloj del barrido (endpoint de desarrollo tras
  `dev-guard`), extendiendo `scripts/e2e-selftest.mjs`.
- Lista de tareas y pruebas de aceptación en `plan.md` y `tasks.md`.

## Enmienda — agenda por profesional (075)

La [075](../075-agenda-por-profesional/spec.md) amplía esta especificación,
solo con la bandera `PROFESIONALES` encendida y, en lo de abajo, el interruptor
«Agendar por doctor» del negocio también encendido (si no, todo lo anterior
sigue como está):

- **Una cuarta plantilla: «Misma hora, otro doctor».** Es el aviso de que la cita
  sigue a la misma hora pero con otro doctor (tras «Pasar a otro doctor a la
  misma hora» o «Cambiar»). Se elige y se llena como las otras tres, con la
  variable nueva `profesional` (el nombre del doctor, o el del negocio si falta);
  `GET`/`PUT /api/calendar/recordatorios` ganan `plantillaCambioProfesionalId` y
  `variablesCambioProfesional`. Sale **como máximo una vez por cambio**
  (`envio_cita`), como los demás; si falla o recepción lo prefiere, queda como
  pendiente para avisar por el chat.
- **El orden de «Ubicación» cambia.** La variable `ubicacion` toma, en este
  orden: la ubicación de la cita; **la dirección de su sede** (nueva, de Ajustes →
  Sedes); la ubicación por defecto de Ajustes → Agenda; el nombre del negocio.
  Sin el modo por doctor la dirección de la sede no entra y el orden es el de
  antes.
- **«Avisos automáticos».** Un interruptor de Ajustes → Agenda deja marcada de
  entrada la opción «WhatsApp, lo envía el CRM» al mover, cancelar o cambiar de
  doctor.

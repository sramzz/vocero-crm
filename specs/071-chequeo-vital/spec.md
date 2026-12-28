# 071 — Chequeo vital: saber antes que el cliente que algo se rompió

**Feature Branch**: `071-chequeo-vital`

**Created**: 2026-12-04

**Status**: Diseño acordado con el dueño, con plan y tareas. Sin construir.
Revisada contra el código de `590bc39` el 2026-12-26 y el 2026-12-27: el
diseño de producto no cambió; lo que el código nuevo obligó a ajustar está en
[research.md R15](research.md#r15--qué-cambió-al-revisar-contra-el-código-del-26-de-diciembre)
y [R17](research.md#r17--segunda-pasada-contra-el-código-27-de-diciembre). El
dueño decidió el 2026-12-28 que un hilo «finalizado» sin respuesta sigue
contando en «Clientes esperando» (R17).

**Input**: conversación con el dueño del 2026-12-04. Pide un chequeo
automático de las partes vitales de cada instancia. Si algo falla,
debe verse en su Uptime Kuma, que corre en Coolify y avisa por Telegram. Le
preocupan dos fallas: (1) Vocero no es alcanzable y los clientes escriben sin
que nadie se entere; (2) el agente no contesta y las personas tienen que
responder.

**Carril**: ciclo completo (Principio VI). Publica un contrato que consume algo
fuera de este repo: Uptime Kuma lee `/api/vitales/*` y recibe el veredicto del
chequeo programado. No se prevé migración. Si el plan la necesita, será aditiva.

## Problema

1. **`/api/health` solo dice si la base de datos responde.** Es a propósito:
   Docker reinicia el contenedor con esa señal, y nada más debe moverla. Un
   Kuma que apunte ahí sabe que la app está arriba, no que funcione lo que
   importa.
2. **Las dos fallas que más duelen dejan todo en verde.**
   - **Entrada silenciosa.** Vocero está arriba, pero Meta dejó de entregarle
     mensajes: el token venció, la suscripción del webhook se cayó o el número
     se desconectó. La bandeja se queda callada y nada parece roto.
   - **Agente mudo.** El cerebro (Nea) se cayó, la llave de IA se quedó sin
     crédito, alguien apagó el interruptor del Agente o el despacho falla. Los
     clientes esperan y nadie sabe que hay que contestar a mano.
3. **Quien avisa comparte suerte con lo que vigila.** Kuma y las tres
   instancias (Oral 10, Tejas Trading, Staging) estaban el 4 de diciembre en
   el mismo servidor, `sramzz-ubuntu-8gb-nbg1-1`. Si ese servidor cae, Kuma
   cae con él y no llega ningún Telegram. Tejas Trading está detenida desde
   ese día: entra al chequeo cuando vuelva a arrancar.

## Decisiones

**D1 — Dos ritmos.** Durante todo el día, Kuma consulta cada pocos minutos
señales ligeras y baratas. Cuatro veces al día, a las **07:00, 13:00, 17:00 y
23:00** hora del negocio, una tarea hace lo caro:

- una conversación de prueba con el cerebro;
- preguntas a Meta sobre el token, el número y el webhook;
- el tráfico de las últimas 24 horas.

El dueño eligió esas horas por la actividad de los clientes: la apertura, el
mediodía, la tarde y el cierre del día. Lo que miran las señales ligeras
(Vocero caído, agente que falla, clientes esperando) se ve en minutos. Si Meta
deja de entregar, se ve en la siguiente ejecución: a lo sumo 6 horas de día y 8
de noche, cuando casi nadie escribe.

**D2 — Kuma pregunta y Vocero contesta.** Cada señal ligera tiene su URL bajo
`/api/vitales/<señal>`. Responde 200 si está bien y 503 si está mal, con un
motivo corto en español. Si Vocero no responde, la consulta misma falla. Así,
la caída de Vocero se detecta sin código nuevo. Los avisos se configuran en
Kuma, y Vocero no guarda credenciales de Telegram. Kuma consulta la **URL
pública**, la misma que usa Meta, y no la red interna de Docker. Así también se
ve un proxy o un certificado roto.

**D3 — El chequeo programado es una tarea de Coolify** en el contenedor
`app`, con el mismo patrón que las copias de [067](../067-copias-de-seguridad/spec.md).
Las cuatro ejecuciones hacen lo mismo. Al terminar, cada una envía su
veredicto al mismo monitor *Push* de Kuma. Si la tarea no corre porque Coolify
o el contenedor están caídos, el monitor no recibe nada y se pone rojo solo.
Un chequeo que no se hizo también avisa.

El latido del monitor es de 9 horas: el hueco más largo, de 23:00 a 07:00, más
una de margen. Un latido fijo no se ajusta a huecos desiguales, así que una
ejecución perdida se nota hasta 9 horas después de la última buena. Es un
retraso aceptado: perder una ejecución exige que Coolify falle, y lo urgente
lo vigilan las señales ligeras.

**D4 — La llave es la bandera.** La superficie existe solo si la instancia
define `VITALES_TOKEN`. Sin esa variable:

- `/api/vitales/*` responde 404, como los demás módulos opcionales (015, 016);
- `/api/health` informa `features.vitales: false`.

El envío a Kuma es un **conector opcional** (Principio II). Sin
`VITALES_PUSH_URL`, el chequeo programado corre igual, imprime su resultado y
sale con código distinto de cero si algo falla. Nada del núcleo depende de
Kuma.

**D5 — «Clientes esperando» suena cuando el agente se rindió y ninguna persona
contestó.** No se mide si el agente respondió: Nea calla a propósito ante un
cierre como «gracias» ([029](../029-agente-no-calla/spec.md)), y contar
respuestas daría falsas alarmas.

Hoy, cuando el cerebro no acepta un despacho, Vocero lo intenta tres veces y,
en cerca de un minuto, pasa la conversación al equipo: `caducado_a_humano`,
traspaso con motivo `error`. El mismo traspaso lo pide el propio cerebro
cuando recibe el mensaje y no puede contestar. El reparto le asigna una
persona en segundos. Asignar no es contestar. Por eso la señal es roja en dos
casos:

- **El agente se rindió y nadie escribió.** En las últimas 24 horas, el agente
  se rindió con una conversación, y 10 minutos después ninguna persona le ha
  escrito al cliente. Se apaga en cuanto alguien escribe. Un recordatorio de
  cita o un aviso automático ([070](../070-recordatorios-de-cita/spec.md)) no
  cuenta como «alguien escribió», y un mensaje que no se pudo enviar tampoco.
- **Un despacho atascado.** Un despacho lleva más de 10 minutos sin
  entregarse. Es una red de seguridad por si el despacho mismo se atasca, ya
  que lo normal es que caduque en un minuto.

Que el agente está fallando lo dice la señal Agente en cuanto empieza (tabla
de señales). Avisa aunque el personal conteste rápido, para que alguien lo
arregle. Clientes esperando dice otra cosa: que hay clientes sin respuesta.
Que el cerebro escriba de verdad una vez recibido el mensaje lo prueba la
conversación de prueba de cada ejecución (D6).

**D6 — La conversación de prueba usa el sandbox del Laboratorio.**

- **Qué se manda.** Una línea neutra entra como cliente de prueba, por omisión
  «Hola, ¿siguen atendiendo hoy?». Se despacha al cerebro real sin ventana de
  agrupado.
- **Cuándo pasa.** Si el cerebro escribe en menos de 90 segundos, o pasa la
  conversación a una persona por un motivo que no sea un error (a las 23:00
  puede estar fuera de horario). No se califica la respuesta: eso lo hace el
  Laboratorio.
- **Cuándo falla.** Si el cerebro no acepta el mensaje, si lo recibe y se
  rinde (traspaso por error), o si calla 90 segundos.
- **Aislamiento.** La conversación es `is_test`. El sender lanza si algo
  intenta enviarla, una cita de prueba nunca llega a un conector y el banco de
  imágenes ([076](../076-banco-de-imagenes/spec.md)) no manda nada. No aparece
  en la bandeja ni en Resultados.
- **Una sola conversación a la vez.** Cada ejecución crea una conversación de
  prueba nueva, y la de la ejecución anterior se elimina con su aviso de olvido al
  cerebro (`conversation.deleted`). Es lo que ya hace el Laboratorio por cada
  caso. Reutilizar la misma dependería de que el cerebro olvide con el mismo
  id, cosa que nadie ha probado. Además arrastraría un traspaso anterior que
  el despacho descartaría y daría un falso rojo.
- **Costo.** Cuatro turnos de IA al día por instancia.

**D7 — Un monitor por señal.** Cada instancia tiene sus monitores en Kuma, con
el nombre «Instancia · Señal», por ejemplo «Oral 10 · Agente». El Telegram
dice qué se rompió sin abrir nada. Staging lleva sus monitores sin aviso.

**D8 — Kuma se muda al servidor de Coolify.** Ese servidor es distinto del de
las aplicaciones. Si cae el servidor de las apps, Kuma sigue vivo y avisa.

Queda un hueco aceptado: si cae el servidor de Coolify, caen juntos Kuma y el
programador de tareas, y nadie avisa de que falta el vigilante. Los clientes
siguen atendidos. Un latido hacia un servicio externo gratuito lo cerraría;
queda opcional y fuera de esta spec.

**D9 — Las señales no exponen datos.**

- Solo dan estado, conteos y un motivo genérico. Nunca nombres, teléfonos,
  texto de mensajes ni secretos.
- El token se compara en tiempo constante.
- Sin token o con uno incorrecto, responden 401.

**D10 — Una instancia sin cerebro no tiene agente que vigilar.** Si la
instancia no tiene despacho configurado (falta `BRAIN_DISPATCH_URL` o
`BOT_API_KEY`), funciona como bandeja manual. En Coolify eso no pasa: cada
instancia trae su Nea. En ese caso:

- Agente y Clientes esperando responden 200 con el motivo «no aplica».
- El chequeo programado omite la conversación de prueba y lo anota.
- Esas instancias no crean esos monitores.

Con cerebro configurado, el interruptor del Agente apagado es **rojo**: para el
cliente da lo mismo, y alguien tiene que contestar a mano. Kuma avisa una sola
vez al cambiar de estado. Si el apagado es deliberado y largo, se pausa el
monitor en Kuma.

## Las señales

| Monitor | Dónde | Rojo cuando | Ritmo en Kuma |
|---|---|---|---|
| Alcanzable | `/api/health` (ya existe) | no responde o responde 503 | 60 s |
| Entrada | `/api/vitales/entrada` | hay eventos de webhook agotados en las últimas 24 h, o pendientes hace más de 15 min. Un agotado más viejo sigue a la vista en Ajustes → WhatsApp, pero ya no colorea la señal: si lo hiciera, un solo evento malo la dejaría roja 30 días y taparía los fallos nuevos | 2–5 min |
| Agente | `/api/vitales/agente` | se cumple cualquiera de estas: el interruptor está apagado; el `/health` del cerebro no está sano; todos los despachos de los últimos 15 min (al menos uno) caducaron porque el cerebro no los aceptó, lo que pasa con un `BOT_API_KEY` rotado aunque el `/health` diga que está sano; las llamadas del cerebro a la IA por Vocero fallan todas en los últimos 15 min | 2–5 min |
| Clientes esperando | `/api/vitales/esperando` | lo descrito en D5 | 2–5 min |
| Chequeo programado | monitor *Push* | una ejecución reportó un fallo, o no llegó ninguna en 9 h | 07:00, 13:00, 17:00 y 23:00 |

### Qué revisa el chequeo programado

| Comprobación | Falla cuando |
|---|---|
| Conversación de prueba (D6) | el despacho no se entrega, el cerebro se rinde, o no escribe en 90 s |
| WhatsApp | el token no es válido, el número no está conectado, o Meta no entregaría los mensajes del número a esta instancia. Se usa el mismo veredicto que la tarjeta «Revisar la conexión con Meta» de Ajustes → WhatsApp ([074](../074-revisar-meta/spec.md)), que lee el override del número y las suscripciones de la cuenta y de la Cuenta de mensajes ([065](../065-cuenta-de-mensajes/spec.md)): Kuma y la tarjeta dicen siempre lo mismo. Si la cuenta enruta a propósito a otro sitio (`waba_override`), la comprobación dice «no aplica»: Vocero no espera recibir ahí |
| Tráfico | hubo menos de N mensajes de clientes por WhatsApp en las últimas 24 h. Cuentan todas las conversaciones salvo las de prueba, también las que atiende una persona o las de contactos «sin agente»: esta comprobación prueba que Meta entrega, no que el agente conteste. N vale 1 por omisión y se ajusta con `VITALES_MIN_ENTRANTES_24H`; 0 apaga la comprobación |
| Señales ligeras | también se evalúan, para que el resumen de cada ejecución lo diga todo |

El veredicto es uno solo. Es *up* si todo pasa. Si no, es *down* con la lista
de lo que falló, por ejemplo: «Prueba con el cerebro: recibió el mensaje y no
contestó en 90 s · WhatsApp: el token no es válido o expiró».

## Comportamiento observable y criterios de aceptación

- **AC1 — Apagado por omisión.** Sin `VITALES_TOKEN`:
  - `/api/vitales/*` responde 404;
  - `features.vitales` es `false`;
  - el chequeo programado sale diciendo que no está configurado.
- **AC2 — Protegido.** Sin token o con uno incorrecto, cada señal responde 401
  y no revela nada. Con el token correcto responde 200 o 503 con estado y
  motivo, sin datos de clientes.
- **AC3 — Entrada.**
  - Con un evento de webhook agotado, Entrada responde 503 con el conteo.
  - Al reintentarlo con éxito desde Ajustes → WhatsApp, vuelve a 200.
  - Un agotado de hace más de 24 h ya no la pone en rojo.
- **AC4 — Agente.** Responde 503 con su motivo en cada uno de estos casos, y
  vuelve a 200 al corregirse:
  - el `/health` del cerebro falla;
  - el interruptor está apagado;
  - el cerebro rechaza los despachos aunque su `/health` esté sano, por
    ejemplo con un `BOT_API_KEY` rotado;
  - las llamadas a la IA por Vocero fallan todas en 15 minutos.
- **AC5 — Clientes esperando.**
  - Un mensaje cuyo despacho sigue sin entregarse a los 10 minutos pone la
    señal en 503 con el conteo.
  - Al entregarse, vuelve a 200.
  - Una conversación entregada en la que el cerebro calló a propósito sigue en
    200.
- **AC6 — El agente se rindió.** El agente se rinde con una conversación
  (traspaso con motivo `error`, por un despacho caducado o porque lo pide el
  cerebro):
  - Si una persona le escribe al cliente antes de 10 minutos, la señal nunca
    se pone roja.
  - Si a los 10 minutos nadie ha escrito, la señal pasa a 503 con el conteo,
    aunque el reparto ya haya asignado a alguien.
  - Vuelve a 200 en cuanto una persona escribe, o cuando pasan 24 h desde el
    último mensaje del cliente.
  - Un envío automático (recordatorio o aviso de cita) o un mensaje fallido
    no la apagan.
  - La señal Agente ya estaba en rojo desde el primer despacho rechazado.
- **AC7 — Lo que nunca cuenta.**
  - Las conversaciones de prueba no cuentan en ninguna señal ni en el tráfico.
  - En Clientes esperando tampoco cuentan las conversaciones que una persona
    tomó a propósito, ni los contactos «sin agente»
    ([027](../027-importar-contactos/spec.md)). En ninguno de esos casos se
    esperaba al agente.
  - El tráfico sí los cuenta: prueba que Meta entrega, no que el agente
    conteste.
- **AC8 — Ejecución en verde.** Con todo sano, la tarea imprime una línea ✓ por
  comprobación, envía *up* con un resumen y sale con 0.
- **AC9 — Ejecución con fallo.** Con el cerebro sin contestar, la tarea envía
  *down* con «Prueba con el cerebro: recibió el mensaje y no contestó en
  90 s» y sale distinto de cero. Si fallan varias cosas, salen todas en el
  mensaje.
- **AC10 — Sandbox.** La conversación de prueba no produce envíos a la API de
  WhatsApp: el wa-mock registra cero envíos. Tampoco crea citas reales ni
  aparece en la bandeja ni en Resultados. Tras varias ejecuciones, sigue
  habiendo una sola conversación de prueba.
- **AC11 — Sin Kuma.** Sin `VITALES_PUSH_URL`, la tarea corre, imprime y sale
  con 0 o con 1. Con Kuma inalcanzable, reintenta una vez, imprime y sale
  distinto de cero sin colgarse.
- **AC12 — Concurrencia.** Dos ejecuciones a la vez dejan un solo turno del
  cerebro: la segunda sale avisando que ya hay una en curso. Una corrida del
  Laboratorio en curso no hace fallar la prueba, y la prueba no hace fallar la
  corrida.
- **AC13 — Proveedor con hipo.** Un error transitorio de Meta o del cerebro se
  reintenta una vez antes de contar como fallo.
- **AC14 — Sin cerebro.** En una instancia sin despacho configurado:
  - Agente y Clientes esperando responden 200 «no aplica»;
  - el chequeo programado omite la prueba y lo anota.

## Criterios de éxito

- **SC-001** — Si Vocero deja de ser alcanzable, llega un Telegram en 3
  minutos o menos.
- **SC-002** — Si el agente deja de poder recibir mensajes, llega un Telegram
  en 15 minutos o menos, a cualquier hora. Cubre el cerebro caído, el
  interruptor apagado y el despacho que falla.
- **SC-003** — En cada horario (07:00, 13:00, 17:00 y 23:00) hay un veredicto
  en Kuma antes de 5 minutos. Si la tarea deja de correr, el monitor está rojo
  a más tardar 9 horas después de la última ejecución buena.
- **SC-007** — Si Meta deja de entregar los mensajes de un número, Kuma lo
  marca en la siguiente ejecución programada.
- **SC-004** — Una semana de tráfico real de Oral 10 sin falsas alarmas por
  silencios deliberados del agente ni por conversaciones que atiende una
  persona.
- **SC-005** — Con el servidor de las aplicaciones caído, el aviso llega igual.
- **SC-006** — El chequeo no envía ningún mensaje de WhatsApp ni crea ninguna
  cita real.

## Puesta en marcha (operación)

Esto no es código de Vocero; queda escrito para que la instalación sea
repetible.

1. **Mudar Kuma** al servidor de Coolify (`localhost` en Coolify). Primero se
   comprueba que tiene espacio y se conservan los datos de Kuma: volumen o
   copia de su base. Hecho esto, Kuma ya no comparte servidor con las
   instancias.
2. **Variables por instancia.** En Coolify, en runtime:
   - `VITALES_TOKEN`, un secreto generado;
   - `VITALES_PUSH_URL`, la URL del monitor *Push*;
   - `VITALES_MIN_ENTRANTES_24H`, solo si la instancia necesita otro umbral.

   Llegan al contenedor porque `docker-compose.coolify.yml` las pasa: es
   parte del código de esta spec.
3. **Monitores en Kuma**, por instancia:
   - Alcanzable: HTTP a `/api/health`, cada 60 s.
   - Entrada, Agente y Clientes esperando: HTTP con la cabecera del token,
     cada 2 a 5 minutos.
   - Chequeo programado: *Push* con latido de 9 h.
   - Todos llevan 1 o 2 reintentos, para que un despliegue normal no avise.
   - El aviso de Telegram va en todos menos en Staging.
4. **Tarea programada de Coolify** en el contenedor `app` a las 07:00, 13:00,
   17:00 y 23:00 del negocio. Oral 10 está en Bogotá (UTC−5):
   `0 4,12,18,22 * * *` si el servidor está en UTC, o `0 7,13,17,23 * * *` si
   está en America/Bogota. El plan fija el comando exacto.
5. **Verificación en vivo, primero en Staging y luego en Oral 10.**
   - Detener Staging y comprobar que llega el Telegram, aunque el aviso de
     Staging esté apagado: el monitor se prueba con el aviso encendido un
     momento.
   - En Staging se ensaya la tubería: el despliegue, las variables, la tarea
     programada y el *Push*. Staging está parado para pruebas: si no tiene
     WhatsApp conectado, sus señales dirán «no aplica».
   - En Oral 10, que todavía no atiende pacientes reales: correr la tarea a
     mano y ver *up* con la prueba de Nea en verde, y apagar el interruptor
     del Agente para ver Agente en rojo.

## Qué NO se hace y por qué

- **Prueba de punta a punta con un segundo número de WhatsApp: fase 2.**
  Necesita un número propio, una plantilla pagada cada día y un paciente falso
  en la bandeja real. Habría que ocultarlo del personal, de Resultados, de la
  asignación y de la agenda. Esta spec cubre cada eslabón por separado: Meta,
  tráfico, cerebro y entrega. En un día normal, los pacientes reales son la
  mejor prueba de punta a punta, y Clientes esperando salta con ellos. Si se
  hace, será una comprobación más del chequeo programado.
- **No hay temporizador dentro de la app para el chequeo programado.** La tarea de Coolify
  ya es el patrón (067), y un temporizador interno muere con la app sin
  avisar.
- **Vocero no manda avisos.** Kuma es la alarma, y Vocero no guarda
  credenciales de Telegram ni de correo (Principio II).
- **No se califica la respuesta del agente.** Eso es el Laboratorio.
- **No hay pantalla en Vocero para esto.** Kuma es la pantalla. Ajustes →
  Estado ya muestra quién responde.
- **Fuera de esta versión:**
  - las copias de seguridad (067);
  - la escritura de adjuntos (`mediaWritable`);
  - los conectores de agenda (Google, Zoom);
  - las plantillas, y que Meta bloquee los envíos que inicia el negocio (la
    tarjeta de la 074 ya lo muestra);
  - el barrido de los recordatorios de cita (070): que siga vivo y que sus
    envíos salgan;
  - el interior de Nea, que es otro proyecto.

  Son candidatos a una señal más adelante, pero no son las dos fallas que
  motivan esta spec.
- **No hay latido externo del propio Kuma** (D8). Es opcional y queda fuera.

## Supuestos

- La hora del negocio sale de la agenda (`calendar_settings`), igual que en
  Resultados. Oral 10 está en America/Bogota.
- Ante un saludo, Nea contesta con texto ([029](../029-agente-no-calla/spec.md)). Por eso la
  línea de prueba es un saludo neutro.
- La señal de IA solo ve las llamadas que el cerebro hace por `/api/bot/llm`.
  Si un cerebro usa su propia llave, esa parte dice «sin datos» y no colorea
  la señal. Hoy nada registra esas llamadas, y el proxy devuelve tal cual los
  errores del proveedor (`src/server/bot/llm-proxy.ts`). El plan define cómo
  contarlos: memoria del proceso, qué códigos cuentan como fallo y cuántos
  seguidos hacen falta.
- Nea contesta los despachos de prueba (`test: true`) del contacto de prueba.
  Si una instancia corre Nea con lista de permitidos (`ALLOWED_WA_IDS`), el
  contacto de prueba tiene que estar en ella. Se verifica en Staging antes de
  encender Oral 10.
- El comando de la tarea lo fija el plan: un script `.mjs` suelto, como los
  de 067, que llama un endpoint interno protegido
  ([research.md R1](research.md#r1--el-chequeo-programado-corre-dentro-de-la-app-no-en-un-proceso-aparte)).
- Kuma admite monitores HTTP con cabeceras y monitores *Push*, como todas sus
  versiones actuales.
- Una instancia es un negocio con una sola organización: el registro se
  cierra tras la primera, y `/api/bot/*` solo escribe en esa. Se vigila esa
  organización ([research.md R4](research.md#r4--qué-organización-se-vigila)).

## Constitution Check

| Principio | Cómo se cumple |
|---|---|
| I · Seguridad | El token se compara en tiempo constante y nunca va a logs. Las señales no llevan datos de clientes ni secretos. Del token de WhatsApp solo se dice si es válido |
| II · Soberanía | Kuma es un conector opcional: apagado sin `VITALES_PUSH_URL`, con un camino sin dependencia (la salida de la tarea). Su caída no toca la operación. Sin colas ni procesos nuevos |
| III · Multi-tenancy | Toda lectura pasa por `scoped()` con la organización de la instancia |
| IV · Idempotencia | Una sola conversación de prueba viva: cada ejecución borra la anterior. Una ejecución a la vez. Leer una señal no cambia nada |
| V · Hecho | Unitarias de cada regla de señal. Guiones E2E con mocks: verde, cerebro mudo, despacho caducado, Kuma caído, y el módulo apagado. Los cuatro gates |
| VI · Specs | Ciclo completo: esta spec, `plan.md` y `tasks.md` antes del código. Contrato de `/api/vitales/*` en `contracts/` |
| VII · Trazabilidad | D1 a D10. El hueco aceptado de D8 queda escrito |
| VIII · Foco | Que ninguna conversación de WhatsApp quede sin atender sin que alguien lo sepa |
| IX · En vivo | La tubería en Staging y Nea de verdad en Oral 10 (paso 5), antes de dar por buena la semana de avisos |

# 077 — Correcciones del piloto de Oral 10

**Estado**: en producción en Oral 10 desde el 30 de diciembre de 2026
(`18b5660`, Nea `2.1.0-fork.5`); falta la prueba en vivo del dueño (O05)
· **Ciclo**: completo (spec → plan → tareas), porque toca el contrato `/api/bot/*`
· **Rama**: `077-correcciones-piloto-oral10`, que sale de `codex/coolify-deploy`
y vuelve a ella
· **Sin migración** y **sin variables de entorno nuevas**.
[Plan](plan.md) · [Contrato](contracts/correcciones-piloto.md) ·
[Tareas](tasks.md) · [Encargo para el proyecto Nea](nea.md)

Son **correcciones**, no funciones nuevas. Las funciones que el dueño pidió en
la misma revisión van en otras specs (078 disponibilidad por fecha, 079 tipos
de cita y preferencia, 080 agendar desde la semana).

## El problema

En la primera semana del piloto el dueño encontró cinco fallos:

1. **El agente agenda un tipo de cita que no es.** Una persona pidió una cita
   con el especialista en implantes; el agente le habló de implantología y la
   cita quedó guardada con otro tipo. Otra pidió una valoración general; el
   agente le confirmó una valoración y la cita quedó como un tratamiento de
   aclaramiento. Nadie se enteró hasta mirar la agenda.
2. **El agente pregunta dos veces** si confirma la cita.
3. **El agente mezcla «tú» y «usted»** en la misma conversación, a veces en el
   mismo mensaje.
4. **Se cayó internet y la pantalla no volvió sola.** Hubo que recargar a mano.
5. **Al día siguiente la sesión estaba cerrada**, sin explicación.

Y una duda que resultó no ser un fallo: el filtro **«Sin asignar»** de la
bandeja (ver «Decidido por el dueño», punto 2).

## Lo que se encontró

Cada afirmación dice de dónde sale. «Comprobado» quiere decir que se leyó el
código o el dato; «por comprobar» lleva al lado cómo se comprueba.

### 1. El tipo de cita equivocado

**Causa (comprobada en el código y en los datos de producción).** El agente
tiene que mandar el **identificador** del tipo de cita, y nunca se le enseñó
qué identificador corresponde a cada nombre.

- En Nea, la lista de servicios que lee el modelo trae **nombres sin
  identificador** (`_lineas_servicios` en `app/prompt.py`), y el parámetro
  `servicio_id` de la herramienta de horarios es una lista cerrada de
  **identificadores sin nombre** (`con_servicios` en `app/tools.py`). La tabla
  que une las dos cosas (`_servicios_para_llm`) solo viaja en las respuestas
  de error. El modelo adivina.
- El CRM hace lo que se le pide: ofrece horas del servicio pedido
  (`ofrecerPorProfesional` en `src/app/api/bot/availability/route.ts`), guarda
  ese servicio en la oferta (`replaceOffers`) y, al reservar, toma el servicio
  de la oferta (`createSessionBooking` en `src/server/agenda/service.ts`).
- En producción hay 10 tipos de cita activos. Las dos citas equivocadas
  quedaron con el **primero** y con el **último** de la lista en el orden en
  que el CRM la entrega (`listarServicios`: por orden y nombre). Es lo que
  hace un modelo que elige a ciegas de una lista. El tipo por defecto (la
  valoración) está bien marcado: no fue eso.

**Lo que lo agrava (comprobado):**

- La respuesta del CRM dice de qué servicio son las horas (`query.servicio`),
  pero Nea no se lo pasa al modelo (`_propose_slots`). El agente ofrece horas
  sin saber de qué son.
- Nea no recuerda el servicio de lo que ofreció. Si vuelve a consultar sin
  decir cuál (por ejemplo, al cambiar de día), el CRM reemplaza la oferta por
  la del tipo por defecto.
- La confirmación es un texto fijo de Nea (`finalize_reply`) que no nombra el
  servicio, aunque la respuesta de reservar lo trae (`servicio.name`). Lo que
  la persona leyó sobre el tipo de cita lo escribió el modelo.
- El cerebro sabe qué especialidades tiene cada profesional, pero no qué
  especialidad pide cada servicio. «Quiero cita con el implantólogo» no tiene
  por dónde llegar a un servicio.

**Lo que no era:** las horas cada 20 minutos no indican una duración
equivocada. Es el paso de la agenda (`pasoMinutos` en
`src/server/agenda/profesionales/carga.ts`); la duración de cada hora es la
del servicio.

**Un dato de producción que importa:** ningún tipo de cita de Oral 10 tiene
una especialidad enlazada. El campo nuevo `especialidad` (A1) saldrá `null`
hasta que la clínica los enlace. Enlazarlos **cambia quién puede atender cada
tipo** (`profesionalesAptos` en `src/server/agenda/profesionales/motor.ts`):
es una decisión de la clínica, no de esta spec.

### 2. La doble confirmación

**Causa (comprobada).** El modelo propone el horario y pregunta si lo agenda,
pero no menciona los recordatorios. Cuando la persona dice que sí, una guarda
de Nea (`_falta_aviso_de_recordatorios` en `app/tools.py`) impide reservar
hasta que el aviso se haya dicho, y obliga a preguntar otra vez. Solo pasa en
la primera cita de la conversación: después el aviso ya está en el historial.

### 3. «Tú» y «usted» mezclados

**Causa (comprobada en el perfil y en el código; el disparo exacto, deducido).**
El perfil del negocio dice «de tú; si la persona escribe de usted, aunque sea
una vez, cambia a usted». Justo antes del cambio la persona escribió una
palabra suelta con un error de tecleo que se parece a «su». El modelo la tomó
por usted. A partir de ahí sus frases iban de usted, y los textos fijos de
Nea, que están escritos de tú, seguían de tú: mezcla dentro del mismo mensaje.

Los textos fijos de Nea que hablan a la persona y llevan trato (comprobado en
`main` del fork, versión `2.1.0-fork.4`): la confirmación y el cambio de cita
y el aviso del enlace (`finalize_reply`), las dos líneas de recordatorios
(`linea_de_aviso` y `linea_de_confirmacion` en `app/recordatorios.py`) y el
acuse de traspaso (`ACUSE_TRASPASO` en `app/turn.py`).

### 4. «Sin asignar»

**No es un fallo.** El filtro muestra las conversaciones **abiertas** que no
tienen una persona asignada, incluidas las que atiende la IA
(`sinResponsable`, `estaAbierta` y `conLaIa` en
`src/components/inbox/conversation-list.tsx`). No muestra las finalizadas
(salvo la que la IA volvió a atender después: esa cuenta como «la atiende la
IA»). Es la regla que fijó la 068 («hilos abiertos sin responsable humano»). En
producción hay una sola conversación finalizada sin persona: esa es la que
«faltaba». El texto que acompaña al filtro («Conversaciones abiertas sin
responsable humano.») no deja claro ni que incluye las de la IA ni que
excluye las finalizadas.

### 5. La pantalla no volvió sola

La reconexión existe (`useEvents` en `src/components/use-events.ts`: espera
creciente, y reabre al volver la red o la pestaña). Tiene cuatro huecos
(comprobados):

1. **La página «Sin conexión» no reintenta.** Si el navegador navega sin red,
   el service worker (`public/sw.js`) responde una página fija con un botón
   «Reintentar». Nunca vuelve sola.
2. **La banda sin botón.** Cuando el navegador dice que no hay red, la banda
   (`BandaSinConexion`) no ofrece «Reintentar ahora». Y decide si se muestra
   mirando solo lo que dice el navegador: si el navegador no avisa de que la
   red volvió, la banda se queda aunque el tiempo real ya funcione.
3. **Nadie vigila el silencio.** El servidor manda un latido cada 25 s, pero
   como comentario, y el navegador no se lo enseña a la página. Una conexión
   que quedó muda (el portátil durmió, cambió la red) parece abierta: la
   pantalla deja de actualizarse sin ningún aviso.
4. **Sesión vencida = «Reintentando…» para siempre.** Si `/api/events`
   responde 401, el cliente reintenta sin fin y nunca manda a iniciar sesión.

Cuál de los cuatro vio el dueño está **por comprobar** (no hay registro del
navegador de ese día). Se corrigen los cuatro.

Lo que el dueño pidió «solo si es barato» ya existe: lo que alguien deja
escrito en una conversación se guarda en el navegador y vuelve
(`src/lib/borradores.ts`, spec 051). Falta una comprobación automática de que
sobrevive a recargar la página.

### 6. La sesión cerrada

**Causa (el camino del código está comprobado; que fue esto, deducido: no se
pudieron leer las sesiones de producción).** La sesión dura 7 días y nunca se
alarga en el navegador:

- `src/lib/auth/index.ts` no configura la sesión: valen los valores de Better
  Auth (7 días; se renueva tras 1 día de uso).
- La app lee la sesión siempre en el servidor (`requireSession` en
  `src/lib/auth/session.ts`). Ahí Better Auth alarga la sesión en la base,
  pero la cookie nueva no llega al navegador. La página nunca llama a
  `/api/auth/get-session`, que es quien la entregaría.
- Resultado: la cookie muere a los 7 días de haber entrado, se use o no. El
  corte de internet fue una coincidencia.

La pantalla de inicio de sesión no dice por qué se llegó ahí.

## Historias y criterios

Cada criterio se comprueba con una prueba unitaria o con una comprobación del
guion `scripts/e2e-correcciones-piloto.mjs`, que lleva su identificador en la
etiqueta (X1 vive en `scripts/e2e-pwa.mjs`, que ya abre el service worker).
Los de Nea (N1–N8) los prueba el proyecto Nea. La lista completa está en
[tasks.md § Trazabilidad](tasks.md#trazabilidad).

### El tipo de cita, en el CRM

| ID | Historia | Resultado observable |
|---|---|---|
| A1 | Como cerebro quiero saber qué especialidad pide cada servicio. | `GET /api/bot/context` → cada elemento de `booking.servicios` trae `especialidad`: `{ id, name }` o `null` («lo hace cualquiera»). |
| A2 | Como cerebro quiero saber de qué servicio son las horas que ya ofrecí. | `GET /api/bot/context` → `booking.ofertaVigente`: `{ servicio: { id, name, durationMinutes } }`, o `null` si esa conversación no tiene horas ofrecidas. |
| A3 | Como negocio quiero que una cita no se guarde con un tipo distinto del que el agente cree estar agendando. | `POST /api/bot/bookings` con `servicioId` distinto del de la oferta responde `409 servicio_distinto`. No se crea la cita. La oferta sigue igual. |
| A4 | Como autor de un cerebro no quiero que nada cambie si no mando el campo. | Sin `servicioId`, o con el mismo de la oferta, reservar responde `201` como hoy. |
| A5 | Como instancia que no agenda por profesional no quiero ver nada nuevo. | Con el interruptor o la bandera apagados: `especialidad` y `ofertaVigente` no aparecen y `servicioId` se ignora. |

### El agente (lo hace el proyecto Nea; ver [nea.md](nea.md))

| ID | Historia | Resultado observable |
|---|---|---|
| N1 | Como persona quiero la cita que pedí. | El modelo ve el identificador junto al nombre de cada servicio. |
| N2 | Como persona quiero saber de qué es la cita que me ofrecen. | Al ofrecer horarios, el agente nombra el servicio. |
| N3 | Como persona quiero que la confirmación diga qué quedó agendado. | La confirmación fija nombra el servicio. |
| N4 | Como persona no quiero que el tipo de cita cambie si pido otro día. | Una nueva consulta de horarios sin servicio explícito usa el de la oferta vigente. |
| N5 | Como negocio quiero la guarda del CRM activa. | Al reservar, el agente dice qué servicio cree estar reservando y Nea lo manda como `servicioId`. |
| N6 | Como persona no quiero que me pregunten dos veces. | El aviso de recordatorios va en la primera propuesta de horario: una sola pregunta. |
| N7 | Como persona no quiero que me traten de dos formas. | Los textos fijos de Nea no llevan «tú» ni «usted». |
| N8 | Como negocio quiero que, si no está claro qué necesita la persona, se agende el tipo por defecto. | Sin servicio claro, el agente usa el predeterminado (ya es así; queda fijado por una prueba). |

### El trato

| ID | Historia | Resultado observable |
|---|---|---|
| U1 | Como negocio quiero que una palabra suelta no cambie el trato. | El perfil del agente de Oral 10 dice: de tú; a usted solo con una señal inequívoca (texto exacto en [plan § 8](plan.md#8-el-texto-del-perfil-u1)). |

### La bandeja

| ID | Historia | Resultado observable |
|---|---|---|
| B1 | Como operador quiero entender qué muestra «Sin asignar». | Bajo el filtro se lee: «Conversaciones abiertas sin una persona asignada. Incluye las que atiende la IA; no las finalizadas.» |
| B2 | Como equipo quiero que la regla no cambie sin querer. | Una tabla de pruebas fija qué conversaciones entran en «Sin asignar». |

### La conexión

| ID | Historia | Resultado observable |
|---|---|---|
| X1 | Como operador quiero que la página «Sin conexión» vuelva sola. | Al volver la red, la página se recarga sin tocar nada (como mucho en 10 s). |
| X2 | Como operador quiero poder reintentar siempre. | La banda tiene «Reintentar ahora» también cuando dice «Sin internet». |
| X3 | Como operador no quiero un aviso que se queda pegado. | Si el tiempo real ya funciona, la banda se va aunque el navegador siga diciendo que no hay red (como mucho en 30 s). |
| X4 | Como operador quiero que una conexión muda se repare sola. | Si pasan 70 s sin ninguna señal del servidor, la página abre una conexión nueva y relee la lista. |
| X5 | Como operador quiero saber que mi sesión venció. | Con la sesión vencida, la página lleva a iniciar sesión en vez de reintentar sin fin (como mucho en 90 s). |
| X6 | Como operador no quiero perder lo que estaba escribiendo. | Lo escrito a medias en una conversación sigue ahí después de recargar la página. |

### La sesión

| ID | Historia | Resultado observable |
|---|---|---|
| S1 | Como operador no quiero entrar cada semana. | La sesión dura 30 días. |
| S2 | Como operador que usa la app a diario no quiero que se cierre nunca. | Con el uso, la sesión se alarga otros 30 días, también en el navegador (la cookie se renueva, como mucho una vez al día). |
| S3 | Como operador quiero saber por qué me pide entrar. | Si había una sesión y ya no vale, la pantalla de inicio dice «Tu sesión expiró, vuelve a iniciar sesión». |
| S4 | Como operador no quiero un mensaje que no toca. | Tras «Cerrar sesión», o en un navegador que nunca entró, la pantalla de inicio no dice nada. |

## Reglas

1. **El contrato del cerebro solo crece.** Campos nuevos opcionales; ninguna
   respuesta de hoy pierde ni cambia una llave. Un cerebro que no conoce la
   077 funciona igual.
2. **Nea funciona contra un CRM sin la 077**, y el CRM con la 077 funciona
   con el Nea de hoy. Las dos mitades se pueden desplegar en cualquier orden.
3. **Con el modo por profesional apagado nada cambia** (regla R3 de la 075).
4. **Sin migración.** Si una tarea descubre que necesita una, se detiene y
   avisa: no elige número.
5. **Una cita de prueba sigue sin tocar la API real** (Laboratorio).
6. **Los borradores se siguen borrando al vencer la sesión** (051, D2): no se
   toca.
7. **Nada de nombres de personas ni mensajes reales** en el código, las
   pruebas o estos documentos: el repositorio es público.

## Fuera de alcance

- **Que el CRM adivine qué quiso la persona.** El CRM no lee la conversación:
  solo puede comprobar que el agente reserva lo que dice reservar (A3).
- **Una regla del negocio «persona nueva → siempre valoración»** aplicada por
  el CRM. Queda como comportamiento del agente (N8). Si el fallo vuelve, se
  retoma.
- **Enlazar los tipos de cita de Oral 10 con especialidades.** Es dato de la
  clínica y cambia quién puede atender; lo trata la 079.
- **Validar el servicio al mover una cita** (`PATCH /api/bot/bookings`): mover
  conserva el tipo de la cita, como hoy.
- **Que «Sin asignar» incluya las finalizadas.** Decidido que no.
- **Guardar los borradores cuando vence la sesión.** Decidido que no.
- **Reabrir sola la conversación que estaba abierta al recargar.** El borrador
  vuelve al abrirla.
- **Un campo «trato» en el perfil del agente.** El trato sigue en el texto del
  perfil.
- **Cambios en Nea** desde este repositorio: van en [nea.md](nea.md), para el
  proyecto Nea.

## Decidido por el dueño (29 de diciembre de 2026)

1. **Trato.** Se mantiene el espejo: de tú, y de usted si la persona habla de
   usted. Se endurece: solo cambia con una señal inequívoca (la palabra
   «usted» o un verbo claramente en usted dirigido al negocio). Nunca por
   «su», «sus» o «le» sueltos ni por un mensaje de una palabra. Los textos
   fijos de Nea no llevan trato: lo pone el perfil.
2. **«Sin asignar» se queda como está.** No es un fallo. Solo se aclara el
   texto. Una tabla de pruebas fija la regla de hoy.
3. **Sesión.** Dura 30 días y se renueva con el uso. La pantalla de inicio
   dice «Tu sesión expiró, vuelve a iniciar sesión» solo si había una sesión.
4. **Conexión.** Se corrigen los tres huecos (la página que no reintenta, la
   banda sin botón, el silencio sin vigilar) y el 401 lleva a iniciar sesión
   con el motivo. Los borradores siguen la regla de la 051 (un 401 los
   borra). De «conservar lo escrito»: una comprobación automática de que
   sobrevive a recargar, y nada más.
5. **Guardas en el CRM.** Sí: la especialidad de cada tipo y el servicio de la
   oferta vigente en el contexto (A1, A2), y `servicioId` opcional al reservar
   con `409` si no coincide (A3). No la regla del negocio en el CRM.
6. **El agente nombra el tipo de cita** al ofrecer y al confirmar; con una
   necesidad poco clara usa el tipo por defecto.

## Decidido por Claude (corregibles)

- **El código del 409 es `servicio_distinto`.** No trae llaves nuevas:
  `slots` repite lo ofrecido, y de qué servicio es lo dice `ofertaVigente`.
- **Si la oferta no recuerda servicio** (una de antes de encender el modo), la
  guarda no compara y se reserva como hoy.
- **Un `servicioId` vacío o que no es texto cuenta como ausente**, no como
  error: ningún cuerpo que hoy vale pasa a ser un 422.
- **`ofertaVigente` es `null` si el servicio de la oferta ya no está activo**
  (el cerebro no debe volver a pedir un servicio que el CRM rechazaría) **o
  si todas las horas ofrecidas ya pasaron**.
- **«Hubo una sesión» se recuerda en el navegador** (`localStorage`), no en el
  servidor: cuando la cookie vence, el servidor ya no sabe que existió. Lo
  borra «Cerrar sesión». En modo privado estricto no hay mensaje, y nada más
  cambia.
- **La sesión la renueva el navegador**, no el servidor: al cargar la app, al
  volver a la ventana y cada hora pregunta por la sesión (`useSession` de
  Better Auth, `GET /api/auth/get-session`) y, si toca renovar, esa misma
  respuesta entrega la cookie nueva. Las lecturas del servidor dejan de
  escribir en la base (`disableRefresh`, en `leerSesion`).
- **El aviso de la pantalla de inicio no sale si la sesión sigue viva**: un
  navegador con sesión que abre `/login` no lo ve (lo decide el servidor al
  pintar la página).
- **Salir por sesión vencida también borra los borradores**, desde cualquier
  pantalla: es la regla de la 051 (D2), ahora en un solo sitio.
- **El latido del tiempo real pasa a ser también un evento** (`ping`), además
  del comentario de hoy. El límite de silencio es 70 s (dos latidos de 25 s y
  20 s de margen).
- **La página «Sin conexión» prueba `/api/health` cada 5 s** y al evento
  `online` del navegador. Sigue sin guardar nada en el dispositivo.
- **Tras restablecer la contraseña** la pantalla de inicio también dirá «Tu
  sesión expiró…» (las sesiones se revocan). Es cierto y no estorba.
- **El texto de B1** usa «IA», la palabra que ya usa la bandeja («En atención
  con IA», «Devolver a la IA»).

## Enmiendas a otras specs

- **075** (contrato del cerebro): § 1.1 gana `servicios[].especialidad` y
  `ofertaVigente`; § 1.3 deja de decir que `servicioId` «se ignora» al
  reservar (`agendaId` se sigue ignorando).
- **001** (contrato SSE): el latido es comentario **y** evento `ping`.
- **056** (avisos y sin conexión): D5 —la banda se muestra por el estado del
  tiempo real, no solo por lo que dice el navegador, y siempre trae botón—;
  D6 —vigilante de silencio y salida a iniciar sesión con 401—.
- **048** (app instalable): la página «Sin conexión» reintenta sola.
- **068** (bandeja): cambia el texto bajo «Sin asignar»; la regla no.
- **051** (borradores): sin cambios; gana una comprobación de recarga.

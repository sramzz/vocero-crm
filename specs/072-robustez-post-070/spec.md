# 072 — Robustez e higiene de pruebas tras la 070

**Estado (19 de diciembre de 2026): sin construir; ver la nota al inicio de [tasks.md](tasks.md).**

**Diseño previo a implementación · 5 de diciembre de 2026 · base
`codex/coolify-deploy` en `1fbe24e` (070 ya unida).** Sin ADR nuevo: ninguna
de estas decisiones cambia la arquitectura. Lo que toca al barrido de
recordatorios se anota en el [ADR-003](../../docs/adr-003-recordatorios-por-barrido.md)
(tarea T18).

Fuentes, de solo lectura, en el espacio de trabajo de la 070
(`/Users/sramzzs4d/Projects-sramzz/self-vocero-070/.superpowers/sdd/tasks/`):
`final-review.md` (tabla «Deferred triage»), `fix-wave-rereview.md`
(«Out-of-Scope Observations»), `task-R09-Q03-report.md` (secciones
«resultados» y «roles-sedes-unica»), `diag-res.sh`, `diag-unica.sh` y las
líneas `minor (deferred)` de `progress.md`.

## Intención

La 070 dejó cuatro cabos sueltos que no son funciones nuevas, sino lugares
donde el CRM o sus pruebas se pueden quedar colgados, mentir o depender de la
suerte:

1. **Meta sin tiempo límite.** `graphRequest` (`src/lib/meta/client.ts`) llama
   a `fetch` sin `AbortSignal`, y casi siempre se le llama con el candado de la
   conversación (y, en un aviso, también el de la cita) tomado dentro de una
   transacción. Si Meta no contesta, el candado no se suelta: el «Cancelar y
   notificar» de Citas se queda en «Cancelando…» sin salida, el hilo no acepta
   otro envío ni la entrada de mensajes, y el barrido de recordatorios se
   detiene.
2. **Dos guiones E2E en rojo en la base** (`test:e2e:resultados` 56/81 y
   `e2e-roles-sedes-unica`), no por la 070: las reglas de «solo la persona
   responsable opera el hilo o mueve el lead» exigen tomar el hilo primero, y
   el aviso de «fuera de horario» al traspasar hace que el resultado dependa
   del día y la hora en que se corren.
3. **El panel del contacto puede escribir en el paciente equivocado.** Al
   cambiar de contacto, el panel sigue mostrando la ficha del anterior hasta
   que llega la lectura nueva, y `saveFicha` la escribiría en el nuevo;
   `FichaPanel` conserva el borrador entre contactos. Es la misma clase de
   error que la 070 cerró para la etapa del lead.
4. **Los guiones E2E dependen del orden.** `scripts/e2e-bajas.mjs` vacía
   `organization` y `user` de la base local; después,
   `scripts/e2e-recordatorios.mjs` ya no puede registrarse (el registro
   público se cierra con la primera organización) ni entrar (su cuenta ya no
   existe).

## Historias y criterios

| ID | Historia | Resultado observable |
|---|---|---|
| M1 | Como recepcionista, al cancelar o mover una cita con «Notificar», quiero que la pantalla siempre termine. | Si Meta no contesta, el diálogo se cierra en menos de 25 s, la cita queda cancelada o movida y el panel dice «La cita quedó cancelada. No sabemos si le llegó el aviso: revisa la conversación.» (o «movida»). El aviso queda `incierto` y nunca se repite solo. |
| M2 | Como negocio, no quiero que un Meta colgado se coma ni duplique recordatorios. | Un recordatorio cuya llamada a Meta agota el tiempo queda `incierto` (pudo haber salido) y no se reintenta. En ese barrido no se reclaman más recordatorios de esa organización: siguen pendientes y salen en el siguiente barrido si Meta ya contesta. Ninguna fila queda en `enviando`. |
| M3 | Como operador, si Meta no contesta mientras envío desde la bandeja, quiero saberlo y poder seguir. | El envío responde 503 `meta_unavailable` en menos de 20 s con «Meta no respondió a tiempo. Pudo haber salido: revisa la conversación antes de reenviar.». El hilo queda libre: otro envío en el mismo hilo no espera más de un tiempo límite. «Escribiendo…» del cerebro (`/api/bot/typing`) contesta `{ ok: false }` en menos de 7 s. Ninguna llamada a Meta del CRM espera sin límite. |
| P1 | Como recepcionista, al saltar de un paciente a otro, no quiero ver ni guardar la ficha del anterior. | Mientras llega la lectura del nuevo contacto, el panel dice «Cargando la ficha…» y no deja agregar, editar ni borrar. El borrador a medio escribir no pasa al otro contacto. Una lectura tardía del anterior no se pinta. Ningún `PATCH /api/contacts/{id}` con `ficha` sale hacia el contacto que no la escribió. Igual en el cajón del lead del tablero. |
| P2 | Como recepcionista, quiero saber si la ficha o las notas no se pudieron leer o guardar. | Si la lectura del contacto falla, la ficha dice «No pudimos leer la ficha. Recarga la página para verla y editarla.» en vez de «Todavía vacía». Si guardar las notas falla, aparece «No se guardaron las notas. Vuelve a intentarlo.» y desaparece al guardar bien o al cambiar de contacto. |
| P3 | Como persona que usa el teclado, quiero que el diálogo de confirmar una cita no me deje salir de él. | Con el diálogo «¿Cancelar la cita…?» o «¿Mover la cita…?» abierto, Tab y Shift+Tab recorren solo sus controles, en círculo. Escape y «Volver» siguen cerrándolo como hoy. |
| E1 | Como equipo, quiero que `test:e2e:resultados` y `e2e-roles-sedes-unica` den verde a cualquier hora y cualquier día. | Los dos guiones salen con código 0 sin quitar ni aflojar ninguna comprobación: `resultados` toma los hilos que opera, y los dos abren el horario de atención de la organización para que el traspaso no dispare el aviso de fuera de horario. El aviso de fuera de horario lo sigue probando `e2e-roles-sedes.mjs`. |
| E2 | Como equipo, quiero correr los guiones de la agenda en cualquier orden sobre una sola base local. | `pnpm test:e2e:en-orden <lista>` corre los guiones en el orden dado, sobre la misma base, reiniciando la app con el entorno de cada uno; dos órdenes distintos dan verde los dos. Ningún guion vacía una base sin `E2E_VACIAR_BASE=si`, y nunca una que no sea local y desechable. |
| E3 | Como verificador, quiero que cada comprobación de los guiones pueda fallar. | Las cuatro comprobaciones que hoy no pueden fallar o dependen del orden del DOM (lista en el plan §6) quedan con su control positivo o su ancla, y una plantilla rechazada a propósito vuelve a aprobarse aunque la sección se rompa a la mitad. |
| C1 | Como cerebro (Nea), quiero el bloque de la cita aunque falle la lectura de sus recordatorios. | Si `recordatoriosEnviadosParaBot` lanza, `GET /api/bot/context` trae igual `booking.next`/`booking.unresolved`, sin el campo `recordatoriosEnviados` (opcional en el contrato). |

## Reglas y garantías

- **Como máximo una vez, también con tiempo agotado.** Un tiempo agotado
  después de mandar la petición no prueba que no salió. Se clasifica igual que
  un error de red o un 5xx: `SendError("meta_unavailable")` ⇒ `incierto` en el
  barrido y en los avisos. No se reintenta, ni hay código nuevo de motivo.
- **Todo camino a Meta tiene límite.** `graphRequest` y las tres llamadas que
  hoy van a Meta sin pasar por él (subir y bajar adjuntos en
  `src/server/whatsapp/media.ts`, y `fetchJson` de Instagram) llevan
  `AbortSignal.timeout`. El límite cubre también la lectura del cuerpo de la
  respuesta.
- **Los llamadores no cambian.** Un tiempo agotado es un `MetaApiError` con
  `status: 0`, como un error de red: todo llamador ya lo trata como «Meta no
  disponible» (`meta_unavailable`, 503). Solo cambia el texto del envío desde
  la bandeja, para advertir que pudo haber salido.
- **El candado se suelta.** Con el límite, la transacción que tiene el hilo (y
  la cita) bloqueados dura como mucho el límite más lo que tarda la base.
- **Wrong-patient:** ningún dato de un contacto se pinta ni se escribe
  mientras otro está a la vista. Se usa el patrón que la 070 dejó en
  `useNotasDelContacto` y en el reinicio de etapa de `contact-panel.tsx`.
- **Vaciar una base nunca es implícito.** Un guion solo vacía la base si es
  local, su nombre termina en `_pruebas` o empieza por `vocero_0NN`, **y**
  `E2E_VACIAR_BASE=si`. Esto vale también para `e2e-bajas.mjs`, que hoy la
  vacía siempre.
- **Sin aflojar pruebas:** ninguna comprobación existente se borra ni cambia
  su valor esperado para que pase. Cambian la preparación (tomar el hilo,
  abrir el horario, entrar con la cuenta) y los anclajes.
- **Sandbox, tenencia y bandera:** nada de esto toca el guardarraíl de
  `is_test`, `scoped()` ni la bandera `AGENDA`. El modo lento del wa-mock vive
  tras `mockGuard()` como el resto del mock.

## Convivencia con la 071 (chequeo vital)

Revisado el 5 de diciembre de 2026 contra
`/Users/sramzzs4d/Projects-sramzz/self-vocero-071/specs/071-chequeo-vital/`
(rama `071-chequeo-vital`). Ninguna de las dos migra.

- **`src/lib/meta/client.ts`.** La 071 solo lo lee: su T09 añade
  `leerWebhookDelNumero` en `connect.ts` sobre `graphRequest`, y su prueba lo
  simula. La 072 solo agrega una opción (`tiempoLimiteMs`) y constantes: no
  rompe esa simulación. **Mejora a la 071:** su T10 llama `testConnection` y,
  con `meta_unavailable`, reintenta una vez tras 2 s. Hoy, un Meta colgado
  colgaría su chequeo hasta el límite de 6 minutos del script. Con la 072,
  falla en unos 32 s, dentro de los 90 s por prueba de la 071.
- **`src/server/bot/auth.ts`.** La T04 de la 071 usa `resolveInstanceOrg`. La
  072 (T12) solo deja de guardarlo en memoria con los mocks encendidos. En
  producción no cambia nada. En los E2E de la 071 hará una consulta más por
  petición.
- **Base local de la 071 (`vocero_071_e2e`).** Su nombre encaja en el patrón de
  base desechable. Hoy `e2e-bajas.mjs` la vaciaría si alguien lo corre ahí.
  Con la 072 nada se vacía sin `E2E_VACIAR_BASE=si`. El aviso de la 071 («No
  corras los otros guiones E2E sobre esta base») sigue valiendo.
- **Entrar en una base con datos.** La T17 de la 071 pide lo mismo que la T11
  de la 072: registrarse solo si la base está vacía y, si no, iniciar sesión.
  Si la 072 se une antes, la 071 puede usar `entrarConCuentaE2E` de
  `scripts/lib/base-e2e.mjs`. Si la 071 se une antes, nada cambia.
- **Conflictos de texto esperables:** `package.json` (las dos agregan
  `test:e2e:*`) y `CHANGELOG.md` («Sin publicar»). Se resuelven dejando las
  dos líneas.
- La 071 no toca el panel del contacto, el barrido de recordatorios ni los
  guiones que cambia la 072.

## Fuera de alcance

De la tabla «Deferred triage» (LEAVE) y de `progress.md` (`minor (deferred)`)
de la 070, lo que no es robustez, higiene de pruebas ni dato de otro paciente:

- **V01 (a)** la cita agendada no toma `exigirSedesActivas`: carrera estrecha
  con la baja de una sede, ya descartada en la 070.
- **V01 (b)** sin prueba de sede retirada: las reglas están cubiertas en
  `tests/unit/agenda-sede.test.ts`.
- **V01 (c)** ciclo de import `sede.ts` ↔ `service.ts`: sin riesgo de
  inicialización.
- **R01** `ventanasPorVencer` cuenta un envío fallido como respuesta: es una
  cifra de Resultados, anterior a la 070.
- **R03 (b)** `actorUserId` ignorado al retomar `reintentar`: sin efecto (los
  avisos no quedan en `reintentar`).
- **R03 (c)** el log de T3 puede no coincidir con la fila: solo es un log.
- **R06 (b)** «No pudimos leer este dato» por un instante: se corrige solo.
- **R07** la línea «apagados» sin prueba de render: la cubre el E2E.
- **R08** una plantilla pendiente con texto propio no se puede elegir: se
  resuelve cuando Meta la aprueba.
- **Fallo temprano de Meta (re-revisión de la 070):** ya lo cerró `1fbe24e`.
  La ventana que queda está aceptada en el ADR-003.
- **Conectores de agenda (Google, Zoom) sin tiempo límite.** No están bajo un
  candado, pero alargan el `PATCH` de cancelar o mover. Sus respuestas perdidas
  tienen su propia lógica (evento idempotente de Google), que merece revisarse
  aparte. Va en otra spec.
- **Envíos por Zernio (TikTok) sin tiempo límite:** el transporte no es de
  Meta. Va en otra spec.
- **Trampa de foco en los demás diálogos** (`block-dialog`,
  `delete-conversation-dialog`, `forward-dialog`, `amount-dialog`): la ayuda
  de T09 queda lista para ellos.
- **Los ~50 guiones E2E restantes:** se pasan a `scripts/lib/base-e2e.mjs`
  cuando se toquen. `e2e-roles-sedes.mjs` necesita una segunda base por diseño
  (migra una base vieja) y queda fuera del corredor en orden.
- **Verificar en vivo que Meta devuelve `biz_opaque_callback_data`:** es
  operación de la 070, antes de encender recordatorios.
- **Anti-objetivos** (fracaso aunque «funcione»): reintentar un envío que agotó
  el tiempo; un límite tan corto que los envíos normales queden `incierto`;
  hacer pasar un guion quitándole comprobaciones; un guion que vacía la base de
  otra feature sin que nadie lo pida.

## Enfoques

**Tiempo límite (M1–M3):**

| | Cómo | A favor | En contra |
|---|---|---|---|
| **A — En el cliente central (elegido)** | `AbortSignal.timeout` dentro de `graphRequest` y en las tres llamadas que hoy van a Meta por su cuenta; el error es un `MetaApiError` de `status 0`. | Un solo lugar; ningún llamador cambia; cubre la lectura del cuerpo. | Un mismo límite para todo (se puede afinar por llamada con `tiempoLimiteMs`). |
| B — Sacar la llamada a Meta del candado | Reclamar, soltar el candado, llamar a Meta y volver a tomarlo para anotar. | El candado nunca espera a Meta. | Rompe la serialización con cancelar/mover que sostiene «nunca para una cita cancelada» (ADR-003). Mucho más cambio. |
| C — Límite en cada ruta | Cada ruta o llamador pone su `signal`. | Límite a la medida. | Se olvida en el siguiente llamador; ya pasó una vez. |

**Orden de los guiones (E2E):**

| | Cómo | A favor | En contra |
|---|---|---|---|
| **A — Ayuda compartida + corredor (elegido)** | `scripts/lib/base-e2e.mjs` entra con la cuenta compartida o vacía la base con permiso; los guiones que piden base vacía la vacían al empezar; `scripts/e2e-en-orden.mjs` los corre en el orden dado. | Cualquier orden funciona; el corredor lo prueba de verdad. | Toca ocho guiones. |
| B — Que `bajas` deje la base como la encontró | Al terminar, vaciar y volver a registrar `e2e@vocero.test`. | Toca un guion. | No arregla `citas-meet` ni `roles-sedes-unica`, que también exigen base vacía, ni un `bajas` que se cae a la mitad. |
| C — Una base por guion | Documentar que cada guion corre en su base. | Cero código. | No es lo pedido; así trabajó la 070 y por eso no se vio el problema. |

## Decidido por el dueño (en el encargo del 5 de diciembre de 2026)

- Un tiempo agotado tras enviar significa «pudo haber salido»: `incierto`, y
  jamás se reintenta.
- `resultados` y `roles-sedes-unica` deben dar verde a cualquier día y hora,
  sin debilitar lo que comprueban.
- Los guiones deben poder correrse en cualquier orden sobre una sola base
  local.
- Sobre el panel: reutilizar el patrón de la 070 (reinicio al cambiar de
  contacto y descarte de respuestas viejas). La trampa de foco entra si cabe:
  cabe.

## Decidido por Claude (corregibles)

Cada una dice qué cuesta si está mal.

- **Límite de 15 s** para las llamadas JSON a Graph (`META_TIEMPO_LIMITE_MS`).
  Meta suele contestar en menos de 2 s; 15 s deja margen a un día lento y es
  el mismo límite que ya usa `src/lib/storage/objetos.ts`. *Si es corto:* más
  envíos `incierto` en días lentos de Meta (un recordatorio dudoso más, nunca
  uno doble). *Si es largo:* la recepcionista espera más en el peor caso. Se
  cambia en una constante.
- **60 s para subir y bajar adjuntos** (`META_TIEMPO_LIMITE_ARCHIVOS_MS`): un
  video de 16 MB por una conexión normal cabe holgado. *Si es corto:* un
  adjunto grande falla y hay que reenviarlo.
- **5 s para «escribiendo…»** (`/api/bot/typing`): es cortesía y el cerebro
  espera la respuesta antes de pensar. *Si es corto:* a veces no se ve
  «escribiendo…».
- **Cortacircuito en el barrido:** tras un `incierto` por `meta_unavailable`,
  ese barrido no reclama más recordatorios de esa organización (como ya hace
  con `reintentar`). Sin esto, un Meta caído convertiría hasta 50
  recordatorios en `incierto`, y quizá ninguno salió. *Si está mal:* con un
  hipo aislado, los demás recordatorios de esa organización salen 5 minutos
  tarde. Es aceptable: el ADR-003 pone la integridad antes que la puntualidad.
- **Sin código nuevo de motivo** para el tiempo agotado: sigue siendo
  `meta_unavailable`. El detalle de la cita y el diálogo ya tienen texto para
  `incierto`. *Si se quiere distinguir:* se agrega un motivo después sin
  migrar.
- **Mensaje propio en la bandeja** («Meta no respondió a tiempo. Pudo haber
  salido: revisa la conversación antes de reenviar.»): el operador es quien
  podría duplicar un mensaje a mano.
- **El modo lento del wa-mock se elige por el token** (que termine en
  `-lento`), igual que `-invalid`, `-sin-gestion` y `-sin-app`. Espera 20 s
  después de anotar el mensaje en el outbox: así se reproduce «salió, pero la
  respuesta se perdió».
- **El panel no deja tocar la ficha mientras carga.** Es más seguro que
  mostrarla vacía y editable. *Costo:* medio segundo sin poder editar al
  cambiar de contacto.
- **El mismo arreglo en el cajón del lead** (`lead-drawer.tsx`), que usa el
  mismo `FichaPanel` y cambia de lead sin cerrarse.
- **Abrir el horario en los guiones** con un horario de 00:00 a 23:59 los siete
  días, en una zona `Etc/GMT±N` donde al empezar la corrida es mediodía. Así
  la corrida queda a 12 horas de cualquier borde. *Si está mal:* el aviso de
  fuera de horario ya no se ejercita en esos dos guiones. Lo sigue probando
  `e2e-roles-sedes.mjs`.
- **`resultados` toma los hilos 1, 2, 4, 7 y 8** (`asumir`) antes de operarlos.
  Es el flujo real del propietario. El diagnóstico de la 070 dio 70/71 con
  solo ese cambio.
- **Permiso para vaciar por variable de entorno** (`E2E_VACIAR_BASE=si`), que
  el corredor pone solo. *Costo:* quien corre `pnpm test:e2e:bajas` a mano
  debe añadirla. Es un cambio de uso que va en el CHANGELOG.
- **Sin caché de la organización de la instancia con los mocks encendidos**
  (`resolveInstanceOrg`). Si no, tras vaciar la base, `/api/bot/*` sigue
  apuntando a una organización borrada hasta reiniciar la app. *Costo:* una
  consulta más por petición del bot, solo en desarrollo.
- **Corredor con reinicio de la app por guion.** Cada guion necesita su
  entorno (`AGENDA=off`, el cerebro falso en 3261 o en 3568…). Se reinicia la
  app, no la base. *Costo:* unos 30 s por guion.
- **Control positivo del guion sin agenda:** con `AGENDA` apagada, el arranque
  escribe «[boot] recordatorios de cita: apagados (AGENDA=off)». El guion
  exige esa línea además de la ausencia de la otra.
- **Contexto del cerebro:** si falla la lectura de recordatorios, el campo se
  omite (no `[]`). Una lista vacía le diría a Nea que no salió ninguno.

## Para el constructor

- Firmas, archivos y contratos exactos: [plan.md](plan.md). Tareas pareadas
  (desarrollo, verificación y operación) con pasos literales:
  [tasks.md](tasks.md).
- Gate de cada PR: `pnpm typecheck && pnpm lint && pnpm build && pnpm test`,
  más el guion E2E de la tarea en verde (Definición de Hecho reforzada).
- Base local de todo el equipo: `vocero_072_pruebas` (encaja en los dos
  patrones de base desechable, incluido el `_pruebas` que exige
  `e2e-roles-sedes-unica.mjs`).

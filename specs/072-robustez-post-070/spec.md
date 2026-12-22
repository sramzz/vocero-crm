# 072 — Robustez e higiene de pruebas tras la 070

> **Estado (20 de diciembre de 2026): Tramo A construido y verificado; Tramo B sin construir.**
> El **Tramo A** (T01–T16: límite de tiempo con Meta, ficha atada al contacto
> y contexto del cerebro) está en la rama `072-robustez-post-070`, verificado
> de punta a punta; falta unirlo y desplegarlo (O01, con aprobación del
> dueño). El **Tramo B** (T17–T31: guiones E2E y trampa de foco) va después
> del piloto. El detalle está al inicio de [tasks.md](tasks.md). Lo que cambió
> respecto del diseño del 5 de diciembre está en
> [«Puesta al día del 19 de diciembre de 2026»](#puesta-al-día-del-19-de-diciembre-de-2026).

**Diseño original: 5 de diciembre de 2026, sobre `1fbe24e` (070 ya unida).**
Sin ADR nuevo: ninguna decisión cambia la arquitectura. Lo que toca al barrido
de recordatorios se anota en el
[ADR-003](../../docs/adr-003-recordatorios-por-barrido.md) (tarea T16).

Fuentes de la 070, de solo lectura, en
`/Users/sramzzs4d/Projects-sramzz/self-vocero-070/.superpowers/sdd/tasks/`:
`final-review.md` (tabla «Deferred triage»), `fix-wave-rereview.md`
(«Out-of-Scope Observations»), `task-R09-Q03-report.md`, `diag-res.sh`,
`diag-unica.sh` y las líneas `minor (deferred)` de `progress.md`. Nada de la
072 necesita leerlas.

## Puesta al día del 19 de diciembre de 2026

Desde el 5 de diciembre se unieron la 073, la 074 y `c94ac3a` (propietario y
supervisor editan contactos sin tomar el hilo). Cada cambio al diseño, con su
porqué:

1. **El límite de tiempo se llama `timeoutMs`, no `tiempoLimiteMs`.** La 074
   ya añadió esa opción a `graphRequest` (`src/lib/meta/client.ts`), y
   `src/server/whatsapp/revisar-meta.ts` la usa con 8 s. Se conserva el
   nombre y solo cambia el valor por defecto: sin `timeoutMs`, hoy no hay
   límite; con la 072, son 15 s (`META_TIEMPO_LIMITE_MS`). Por eso **cambia a
   propósito** el caso de la 074 «sin timeoutMs, el init de fetch no lleva la
   clave signal» (`tests/unit/graph-timeout.test.ts`): pasa a «sin timeoutMs,
   el límite es META_TIEMPO_LIMITE_MS». Es una de las dos pruebas existentes
   que se reescriben en el Tramo A; la otra es la de C1 (punto 10).
2. **El tiempo agotado se distingue del error de red.** Un `MetaApiError` por
   tiempo agotado lleva `type: "timeout"` y el getter `tiempoAgotado`. Así,
   `callGraphSend` puede advertir «pudo haber salido» solo cuando de verdad
   pudo haber salido. El `status` sigue en 0: ningún otro llamador cambia.
3. **El wa-mock reutiliza los `colgadas` de la 074 en vez de un token
   «-lento».** La 074 ya siembra ids que se cuelgan
   (`POST /api/dev/wa-mock/revisar { colgadas: [...] }`), pero solo en las
   lecturas (GET). La 072 extiende lo mismo a `POST {número}/messages`: el
   envío se anota en el outbox y después se cuelga (salió, pero la respuesta
   se perdió); «escribiendo…» se cuelga sin anotar nada. El cuelgue sube de
   15 s a 20 s (`DEMORA_COLGADA_MS`): tiene que pasar del límite de 15 s.
   `scripts/e2e-revisar-meta.mjs` no se entera (usa su propio límite de 8 s).
4. **Una llamada más sin límite: la verificación de Instagram.** El `verify`
   de `src/app/api/settings/instagram/route.ts` llama a
   `graph.instagram.com` con `fetch` sin señal. Entra en la 072. Además, hoy
   un cuerpo que se cuelga ahí acaba en «token verificado» (por el
   `.catch(() => null)`): pasa a 503 `platform_unavailable`.
5. **Una prueba que vigila el código.** `tests/unit/meta-sin-cuelgues.test.ts`
   lee los cuatro archivos que llaman a Meta con `fetch` y falla si algún
   `fetch(` no lleva `signal`. Es la prueba de «ninguna llamada a Meta espera
   sin límite» que no depende de nadie mirando.
6. **Las pruebas de M1–M3 son guiones que fallan solos.** M1 y M2 van en una
   sección nueva de `scripts/e2e-recordatorios.mjs` (`seccionMetaNoContesta`).
   M3 va en un guion nuevo, `scripts/e2e-meta-lenta.mjs`. Se quitaron todos
   los pasos manuales de las Q (antes, Q03, Q04, Q05 y Q10 pedían mirar la
   pantalla).
7. **El panel no necesita un gancho nuevo.** El diseño anterior creaba
   `useFichaDelContacto` (`trasLeerFicha`, `comoEstaLaFicha`). Ahora basta
   con dos cosas: una `key` por contacto (el panel y el cajón se montan de
   nuevo al cambiar de contacto, así que el borrador y las lecturas tardías
   mueren con el anterior) y la ficha en `null` mientras no se ha leído. Las
   dos ayudas puras (`estadoDeFicha`, `conParche`) van en `src/lib/ficha.ts`.
   Menos código, el mismo resultado observable.
8. **P2 (notas) ya está hecho a medias.** Desde `c94ac3a`, si guardar las
   notas falla, el panel muestra el motivo del servidor en un `role="alert"`.
   La tarea T08 del diseño anterior (el texto «No se guardaron las notas.
   Vuelve a intentarlo.») se descarta: el motivo real dice más. Queda una
   comprobación de regresión en el guion del panel. Lo que falta de P2 es la
   ficha: «No pudimos leer la ficha…» cuando la lectura falla, en el panel y
   en el cajón.
9. **Los guiones nuevos del Tramo A no dependen del Tramo B.** El Tramo B
   trae `scripts/lib/base-e2e.mjs` (entrar con la cuenta compartida). Los dos
   guiones nuevos del Tramo A no lo esperan: copian el bloque «registrarse
   y, si no se puede, entrar» que ya usan `scripts/e2e-ficha-lead.mjs` y
   `scripts/e2e-resultados.mjs`. Por eso corren sobre una base vacía o sobre
   la que dejó `e2e-recordatorios.mjs`. El Tramo B (T21) los pasa a la ayuda
   compartida.
10. **C1 cambia una prueba de la 070 a propósito.** El caso «070 — si no se
    sabe qué recordatorios salieron, no hay bloque: una lista vacía diría que
    ninguno» (`tests/unit/agenda-context.test.ts`) esperaba `null`. Con C1
    espera el bloque de la cita **sin** la clave `recordatoriosEnviados`: se
    pierde el dato dudoso, no la cita.
11. **El despliegue se verifica sin manos.** La antigua Q10 (mirar en vivo)
    se funde en O01: salud del contenedor y búsqueda en los registros, con
    `deploy-ops`. O01 necesita la aprobación del dueño. No se planea ningún
    `push`.
12. **El Tramo B se pone al día con la línea base de hoy.** El 19 de
    diciembre, `e2e-resultados.mjs` da 68/71 sobre una base propia (falla el
    aviso de fuera de horario en el traspaso, un envío del propietario sin
    tomar el hilo y su consecuencia) y 67/71 tras `e2e-recordatorios.mjs`
    (falla también la cobertura de ficha, porque antes de la foto inicial vale
    `null` y el guion lo cuenta como 0). Desde `c94ac3a`, mover leads ya no
    exige tomar el hilo: `resultados` solo necesita tomar el hilo 7.
    `e2e-roles-sedes-unica.mjs` sigue en rojo por el aviso de fuera de
    horario. Las tareas del Tramo B se partieron en piezas de tres archivos
    como máximo.
13. **La convivencia con la 071 se recorta.** La 071 vive ahora en este mismo
    repositorio (`specs/071-chequeo-vital/`), sin construir.
14. **El entorno de pruebas usa un rol propio de Postgres.** El archivo
    `.env.e2e-072` no copia ningún valor de `.env`: lleva un rol
    `vocero_e2e_072` con clave recién generada y secretos nuevos (tasks, Q01).

## Intención

La 070 dejó cuatro cabos sueltos. No son funciones nuevas: son sitios donde el
CRM o sus pruebas se pueden colgar, mentir o depender de la suerte.

1. **Meta sin tiempo límite.** Sin `timeoutMs`, `graphRequest` espera sin
   límite. Casi siempre se le llama con el candado de la conversación tomado
   dentro de una transacción (y, en un aviso, también el de la cita). Si Meta
   no contesta, el candado no se suelta: el «Cancelar y notificar» de Citas se
   queda en «Cancelando…», el hilo no acepta otro envío y el barrido de
   recordatorios se detiene.
2. **El panel del contacto puede escribir en el paciente equivocado.** Al
   cambiar de contacto, el panel sigue mostrando la ficha del anterior hasta
   que llega la lectura nueva, y `FichaPanel` conserva el borrador entre
   contactos. Mientras carga, la ficha dice «Todavía vacía», como si el
   paciente no tuviera datos.
3. **El contexto del cerebro pierde la cita por un dato secundario.** Si falla
   la lectura de los recordatorios enviados, `GET /api/bot/context` pierde el
   bloque entero de la cita.
4. **Guiones E2E en rojo o que dependen del orden** (Tramo B).

## Historias y criterios

Cada criterio tiene un identificador. La tabla de trazabilidad de
[tasks.md](tasks.md#trazabilidad-del-tramo-a) dice qué prueba lo demuestra.

### Tramo A — antes del piloto

**M1 · Como recepcionista, al cancelar o mover una cita con «Notificar»,
quiero que la pantalla siempre termine.**

- **M1.1** Con Meta colgado, «Cancelar cita» con la casilla marcada cierra el
  diálogo en menos de 25 s y la cita queda `cancelada`.
- **M1.2** La respuesta trae `aviso.estado = "incierto"` y el panel dice «La
  cita quedó cancelada. No sabemos si le llegó el aviso: revisa la
  conversación.».
- **M1.3** Con Meta colgado, «Mover cita» con la casilla marcada cierra el
  diálogo en menos de 25 s, la cita queda en la hora nueva y el panel dice «La
  cita quedó movida. No sabemos si le llegó el aviso: revisa la
  conversación.».
- **M1.4** El aviso no se repite solo: cuando Meta vuelve, la plantilla de
  cancelación y la de cambio siguen en el outbox una sola vez cada una, y sus
  filas de `envio_cita` siguen en `incierto`.

**M2 · Como negocio, no quiero que un Meta colgado se coma ni duplique
recordatorios.**

- **M2.1** Un recordatorio cuya llamada a Meta agota el tiempo queda
  `incierto` con motivo `meta_unavailable`.
- **M2.2** En ese barrido no se reclama ningún otro recordatorio de esa
  organización: el resumen dice `inciertos: 1, enviados: 0`, y la otra cita no
  tiene fila del recordatorio de 1 día.
- **M2.3** El barrido con Meta colgado termina en menos de 25 s.
- **M2.4** En el barrido siguiente, con Meta respondiendo, sale exactamente un
  recordatorio: el de la otra cita. El incierto no se reintenta.
- **M2.5** Ninguna fila queda en `enviando`.
- **M2.6** El plazo del lease de un envío (`LEASE_ENVIO_MS`, 10 min) es al
  menos 10 veces el límite de Meta.

**M3 · Como operador, si Meta no contesta mientras envío desde la bandeja,
quiero saberlo y poder seguir.**

- **M3.1** Con Meta colgado, `POST /api/conversations/{id}/messages` responde
  503 `meta_unavailable` en menos de 20 s, con el texto «Meta no respondió a
  tiempo. Pudo haber salido: revisa la conversación antes de reenviar.».
- **M3.2** El hilo queda libre: un segundo envío lanzado a la vez también
  termina (503) en menos de 40 s, y cuando Meta vuelve un envío sale en menos
  de 5 s.
- **M3.3** En la bandeja, ese texto aparece en un `role="alert"` bajo el
  campo de escribir.
- **M3.4** Con Meta colgado, `POST /api/bot/typing` contesta
  `{ ok: false, reason: "meta_error" }` en menos de 7 s.
- **M3.5** Ninguna llamada del CRM a Meta espera sin límite: `graphRequest`
  pone 15 s si nadie pide otro; subir y bajar adjuntos, 60 s; Instagram, 15 s;
  y ningún `fetch(` de los archivos que llaman a Meta va sin `signal`.
- **M3.6** Un tiempo agotado se reconoce: es un `MetaApiError` con
  `status: 0`, `type: "timeout"`, `tiempoAgotado === true` y el mensaje «Meta
  no respondió a tiempo». Un error de red sigue siendo «No se pudo contactar
  la API de Meta», con `tiempoAgotado === false`.

**P1 · Como recepcionista, al saltar de un paciente a otro, no quiero ver ni
guardar la ficha del anterior.**

- **P1.1** Mientras llega la lectura del contacto nuevo, la ficha dice
  «Cargando la ficha…», sin el botón «Agregar» y sin ningún dato del anterior.
- **P1.2** Un borrador a medio escribir en la ficha de un contacto no pasa al
  otro, y no sale ningún `PATCH` con `ficha` por cambiar de contacto.
- **P1.3** Una lectura tardía del contacto anterior no se pinta en el nuevo.
- **P1.4** Lo mismo en el cajón del trato del tablero (`/pipeline`): al abrir
  otro trato con el teclado mientras carga, el cajón dice «Cargando la
  ficha…» y no muestra la ficha del anterior.

**P2 · Como recepcionista, quiero saber si la ficha o las notas no se
pudieron leer o guardar.**

- **P2.1** Si la lectura del contacto falla, la ficha dice «No pudimos leer la
  ficha. Recarga la página para verla y editarla.» en vez de «Todavía vacía»,
  sin «Agregar», en el panel y en el cajón.
- **P2.2** (Regresión de `c94ac3a`.) Si guardar las notas falla, el motivo
  aparece en un `role="alert"` y desaparece al guardar bien.

**C1 · Como cerebro (Nea), quiero el bloque de la cita aunque falle la lectura
de sus recordatorios.**

- **C1.1** Si `recordatoriosEnviadosParaBot` lanza, `citasParaContexto`
  devuelve igual `next` y `unresolved`, sin la clave
  `recordatoriosEnviados`.
- **C1.2** Si no salió ninguno, la clave está y vale `[]`.
- **C1.3** El fallo queda en el registro (`console.error`) con el id de la
  cita y el nombre del error.
- **C1.4** El contrato lo dice: la descripción de `recordatoriosEnviados` en
  `docs/openapi.json` explica que se omite cuando el CRM no pudo leerlos.

### Tramo B — después del piloto

**E1 · Como equipo, quiero que `e2e-resultados.mjs` y
`e2e-roles-sedes-unica.mjs` den verde a cualquier hora y cualquier día.**

- **E1.1** Los dos salen con código 0 sobre una base propia, sin quitar ni
  aflojar ninguna comprobación: abren el horario de atención durante la
  corrida y `resultados` toma el hilo 7 antes de enviar por él.
- **E1.2** `resultados` también da verde después de
  `e2e-recordatorios.mjs` en la misma base: la cobertura de ficha ya no es
  `null` antes de la foto inicial.

**E2 · Como equipo, quiero correr los guiones de la agenda en cualquier orden
sobre una sola base local.**

- **E2.1** `pnpm test:e2e:en-orden <lista>` corre los guiones en ese orden,
  sobre la misma base, reiniciando la app con el entorno de cada uno; dos
  órdenes distintos dan verde los dos.
- **E2.2** Ningún guion vacía una base sin `E2E_VACIAR_BASE=si`, y nunca una
  que no sea local y desechable.
- **E2.3** `/api/bot/*` no se queda con una organización borrada cuando un
  guion vacía la base (con los mocks encendidos).

**E3 · Como verificador, quiero que cada comprobación de los guiones pueda
fallar.**

- **E3.1** Las cuatro comprobaciones del plan § 10.4 tienen su control
  positivo o su ancla.
- **E3.2** Una plantilla rechazada a propósito vuelve a aprobarse aunque la
  sección se rompa a la mitad.

**P3 · Como persona que usa el teclado, quiero que el diálogo de confirmar una
cita no me deje salir de él.**

- **P3.1** Con «¿Cancelar la cita…?» o «¿Mover la cita…?» abierto, Tab y
  Shift+Tab recorren solo sus controles, en círculo. Escape y «Volver» lo
  cierran como hoy.

## Reglas y garantías

- **Como máximo una vez, también con tiempo agotado.** Un tiempo agotado
  después de mandar la petición no prueba que no salió. Se clasifica igual que
  un error de red o un 5xx: `SendError("meta_unavailable")` ⇒ `incierto` en el
  barrido y en los avisos. No se reintenta, y no hay código de motivo nuevo.
- **Todo camino a Meta tiene límite.** `graphRequest` y las llamadas que van a
  Meta sin pasar por él (subir y bajar adjuntos en
  `src/server/whatsapp/media.ts`, `fetchJson` de
  `src/server/instagram/send.ts` y `verify` de
  `src/app/api/settings/instagram/route.ts`) llevan `AbortSignal.timeout`. El
  límite cubre también la lectura del cuerpo de la respuesta.
- **Los llamadores no cambian.** Un tiempo agotado es un `MetaApiError` con
  `status: 0`, igual que un error de red. Todo llamador ya lo trata como «Meta
  no disponible» (`meta_unavailable`, 503). Solo cambia el texto del envío
  desde la bandeja, para advertir que pudo haber salido.
- **El candado se suelta.** Con el límite, la transacción que tiene el hilo (y
  la cita) bloqueados dura como mucho el límite más lo que tarde la base.
- **Ningún dato de un contacto se pinta ni se escribe mientras otro está a la
  vista.** Es la misma regla que la 070 cerró para la etapa y las notas.
- **Sin aflojar pruebas.** Ninguna comprobación existente se borra ni cambia
  su valor esperado para que pase. Las únicas pruebas existentes que cambian
  son las dos de la puesta al día (puntos 1 y 10) y, en el Tramo B, la línea
  de `e2e-recordatorios-sin-agenda.mjs` del plan § 10.4. Cada una cambia
  porque cambia el comportamiento que prueba, y la tarea lo dice.
- **Sandbox, tenencia y bandera.** Nada de esto toca el guardarraíl de
  `is_test`, `scoped()` ni la bandera `AGENDA`. Los cuelgues del wa-mock
  viven tras `mockGuard()`, como el resto del mock.
- **Vaciar una base nunca es implícito** (Tramo B). Un guion solo vacía la
  base si es local, su nombre termina en `_pruebas` o empieza por
  `vocero_0NN`, **y** `E2E_VACIAR_BASE=si`.

## Convivencia con la 071 (chequeo vital)

Revisado el 19 de diciembre contra `specs/071-chequeo-vital/` (sin
construir). Ninguna de las dos migra.

- **`src/lib/meta/client.ts`.** La 071 solo usa `graphRequest`. Su T10
  reintenta una vez `testConnection` ante `meta_unavailable`. Con la 072, un
  Meta colgado falla en unos 15 s por intento en vez de colgar su chequeo.
- **`src/server/bot/auth.ts`.** La 071 usa `resolveInstanceOrg`. La T17 de la
  072 (Tramo B) solo deja de guardarlo en memoria con los mocks encendidos.
- **Conflictos de texto esperables:** `package.json` (las dos añaden
  `test:e2e:*`) y `CHANGELOG.md` («Sin publicar»). Se resuelven dejando las
  dos líneas.

## Fuera de alcance

- **V01 (a)** la cita agendada no toma `exigirSedesActivas`: carrera estrecha
  con la baja de una sede, ya descartada en la 070.
- **V01 (b)** sin prueba de sede retirada: las reglas están cubiertas en
  `tests/unit/agenda-sede.test.ts`.
- **V01 (c)** ciclo de import `sede.ts` ↔ `service.ts`: sin riesgo de
  inicialización.
- **R01** `ventanasPorVencer` cuenta un envío fallido como respuesta: es una
  cifra de Resultados, anterior a la 070.
- **R03 (b)** `actorUserId` ignorado al retomar `reintentar`: sin efecto.
- **R03 (c)** el log de T3 puede no coincidir con la fila: solo es un log.
- **R06 (b)** «No pudimos leer este dato» por un instante: se corrige solo.
- **R07** la línea «apagados» sin prueba de render: la cubre el E2E.
- **R08** una plantilla pendiente con texto propio no se puede elegir.
- **Conectores de agenda (Google, Zoom) y envíos por Zernio sin tiempo
  límite.** No son Meta. Zernio ya acepta un `timeoutMs` propio. Van en otra
  spec.
- **La trampa de foco en los demás diálogos** (`block-dialog`,
  `delete-conversation-dialog`, `forward-dialog`, `amount-dialog`).
- **Los demás guiones E2E** pasan a `scripts/lib/base-e2e.mjs` cuando se
  toquen. `e2e-roles-sedes.mjs` necesita una segunda base por diseño y queda
  fuera del corredor.
- **El tablero detrás del cajón abierto** sigue alcanzable con el teclado (no
  es `inert`). P1.4 lo usa para probar el cambio de trato. Hacerlo `inert` es
  otra decisión de diseño.
- **Anti-objetivos** (fracaso aunque «funcione»): reintentar un envío que
  agotó el tiempo; un límite tan corto que los envíos normales queden
  `incierto`; hacer pasar un guion quitándole comprobaciones; un guion que
  vacía la base de otra feature sin que nadie lo pida.

## Enfoques

**Tiempo límite (M1–M3):**

| | Cómo | A favor | En contra |
|---|---|---|---|
| **A — En el cliente central (elegido)** | `AbortSignal.timeout` por defecto dentro de `graphRequest` y en las llamadas que van a Meta por su cuenta; el error es un `MetaApiError` de `status 0`. | Un solo sitio; ningún llamador cambia; cubre la lectura del cuerpo. | Un mismo límite para casi todo (se afina por llamada con `timeoutMs`). |
| B — Sacar la llamada a Meta del candado | Reclamar, soltar el candado, llamar a Meta y volver a tomarlo para anotar. | El candado nunca espera a Meta. | Rompe la serialización con cancelar y mover que sostiene «nunca para una cita cancelada» (ADR-003). Mucho más cambio. |
| C — Límite en cada ruta | Cada llamador pone su `signal`. | Límite a la medida. | Se olvida en el siguiente llamador. Ya pasó una vez. |

**Ficha del contacto a la vista (P1):**

| | Cómo | A favor | En contra |
|---|---|---|---|
| **A — `key` por contacto + ficha `null` hasta leer (elegido)** | El panel y el cajón se montan de nuevo al cambiar de contacto; `FichaPanel` recibe `estado`. | Todo el estado del anterior muere con él, también el que se añada mañana. | El panel vuelve a pedir el estado del cerebro al cambiar de contacto (ya lo hace hoy). |
| B — Un gancho `useFichaDelContacto` (diseño del 5 de diciembre) | Como `useNotasDelContacto`. | Simétrico con las notas. | Más código; el borrador de `FichaPanel` necesita su propio reinicio. |

**Orden de los guiones (E2, Tramo B):**

| | Cómo | A favor | En contra |
|---|---|---|---|
| **A — Ayuda compartida + corredor (elegido)** | `scripts/lib/base-e2e.mjs` entra con la cuenta compartida o vacía la base con permiso; `scripts/e2e-en-orden.mjs` corre los guiones en el orden dado. | Cualquier orden funciona y el corredor lo prueba de verdad. | Toca diez guiones. |
| B — Que `bajas` deje la base como la encontró | Al terminar, vaciar y volver a registrar. | Toca un guion. | No arregla `citas-meet` ni `roles-sedes-unica`. |
| C — Una base por guion | Documentarlo. | Cero código. | No es lo pedido. |

## Decidido por el dueño

**El 5 de diciembre de 2026:**

- Un tiempo agotado tras enviar significa «pudo haber salido»: `incierto`, y
  jamás se reintenta.
- `resultados` y `roles-sedes-unica` deben dar verde a cualquier día y hora,
  sin debilitar lo que comprueban.
- Los guiones deben poder correrse en cualquier orden sobre una sola base
  local.
- La trampa de foco entra si cabe: cabe.

**El 19 de diciembre de 2026:**

- La 072 se ajusta al código de hoy. Se pueden quitar, unir o rehacer tareas,
  y cada decisión queda en la sección de arriba.
- Dos tramos. **Tramo A, antes del piloto:** límite de tiempo en toda llamada
  a Meta y el barrido ante un Meta que no contesta (M1–M3); la ficha atada al
  contacto a la vista (P1 y lo que queda de P2); el contexto del cerebro
  conserva la cita (C1). **Tramo B, después:** higiene de los E2E (E1–E3) y
  la trampa de foco (P3). El Tramo A se sostiene solo.
- El dueño no prueba nada a mano. Cada criterio del Tramo A lo demuestra una
  prueba unitaria o un guion E2E que sale distinto de cero si falla.

## Decidido por Claude (corregibles)

Cada una dice qué cuesta si está mal.

- **15 s para las llamadas JSON a Graph** (`META_TIEMPO_LIMITE_MS`). Meta suele
  contestar en menos de 2 s, y es el mismo límite de
  `src/lib/storage/objetos.ts` y de `oauthGet` en
  `src/server/whatsapp/embedded.ts`. *Si es corto:* más envíos `incierto` en
  días lentos de Meta (un recordatorio dudoso más, nunca uno doble). *Si es
  largo:* la recepcionista espera más en el peor caso. Se cambia en una
  constante.
- **60 s para subir y bajar adjuntos** (`META_TIEMPO_LIMITE_ARCHIVOS_MS`): un
  video de 16 MB cabe holgado. *Si es corto:* un adjunto grande falla y hay que
  reenviarlo.
- **5 s para «escribiendo…»** (`TIEMPO_LIMITE_ESCRIBIENDO_MS`): es cortesía, y
  el cerebro espera la respuesta antes de pensar. *Si es corto:* a veces no se
  ve «escribiendo…».
- **Cortacircuito en el barrido:** tras un `incierto` por `meta_unavailable`,
  ese barrido no reclama más recordatorios de esa organización, como ya hace
  con `reintentar`. Sin esto, un Meta caído dejaría hasta 50 recordatorios en
  `incierto` y quizá no salió ninguno. *Si está mal:* con un hipo aislado, los
  demás recordatorios de esa organización salen 5 minutos tarde. El ADR-003
  pone la integridad antes que la puntualidad.
- **Sin código de motivo nuevo** para el tiempo agotado: sigue siendo
  `meta_unavailable`. El detalle de la cita y el diálogo ya tienen texto para
  `incierto`.
- **Mensaje propio en la bandeja** (`MENSAJE_TIEMPO_AGOTADO`): el operador es
  quien podría duplicar un mensaje a mano. Solo sale con tiempo agotado; un
  error de red sigue diciendo «Meta no está disponible ahora».
- **El cuelgue del wa-mock dura 20 s** y se siembra por número
  (`colgadas`), como en la 074. En un envío, primero anota el mensaje en el
  outbox y después se cuelga.
- **La ficha no se puede tocar mientras carga.** Es más seguro que mostrarla
  vacía y editable. *Costo:* medio segundo sin poder editar al cambiar de
  contacto.
- **La `key` del panel es el contacto, no la conversación.** Dos
  conversaciones del mismo contacto comparten ficha y notas.
- **El guion de la bandeja lenta prueba «escribiendo…» antes de tomar el
  hilo.** Al tomarlo, la IA se pausa y la ruta contestaría `ai_paused` sin
  llamar a Meta.
- **Tramo B, como en el diseño del 5 de diciembre:** abrir el horario con
  00:00–23:59 los siete días en una zona `Etc/GMT±N` donde al empezar la
  corrida es mediodía; permiso para vaciar con `E2E_VACIAR_BASE=si`, que el
  corredor pone solo; sin caché de la organización de la instancia con los
  mocks encendidos; corredor que reinicia la app por guion (unos 30 s por
  guion); y la línea «[boot] recordatorios de cita: apagados (AGENDA=off)»
  como control positivo del guion sin agenda.
- **La cobertura de ficha de `resultados` se arregla en la preparación**
  (Tramo B, T24): un contacto con ficha **antes** de la foto inicial. No se
  cambia el valor esperado (+9).

## Para el constructor

- Firmas, archivos y contratos exactos: [plan.md](plan.md). Tareas pareadas
  (desarrollo, verificación, operación) con pasos literales, el entorno de
  pruebas y la trazabilidad: [tasks.md](tasks.md).
- Gate de cada tarea: `pnpm typecheck && pnpm lint && pnpm test`; `pnpm build`
  en cada Q.
- Base local del Tramo A: `vocero_072_e2e` con el rol `vocero_e2e_072`, app en
  `http://localhost:3260`, cerebro falso en el puerto 3261 (tasks, Q01).

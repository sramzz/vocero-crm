# Tareas 072 — Robustez e higiene de pruebas tras la 070

[Spec](spec.md) · [Plan, firmas y contratos](plan.md)

> **Estado (19 dic 2026): sin construir, y hay que ponerla al día antes de empezar.** Ninguno de los archivos nuevos que nombra existe en `codex/coolify-deploy`. Los problemas que ataca siguen en el código. Se escribió contra `1fbe24e`; desde entonces cambiaron tres sitios y estas tareas ya no calzan al pie de la letra:
>
> - **T02** (`src/lib/meta/client.ts`): la 074 ya agregó la opción `timeoutMs` (solo si se pide) y el `try` de `res.text()`. Falta el límite **por defecto** y el error de tiempo agotado. Conservar el nombre `timeoutMs`, no `tiempoLimiteMs`.
> - **T07 y T08** (`src/components/inbox/contact-panel.tsx`, `ficha-panel.tsx`): el commit `c94ac3a` cambió cómo se guarda (`guardarCambio`, `decirSiFalla`, la propiedad `aviso` de `FichaPanel`). El aviso de «no se guardaron las notas» (T08) ya existe por ese camino. La ficha sigue sin atarse al contacto a la vista (T07 sigue haciendo falta, con otros pasos).
> - **T01 y T06** (wa-mock y `scripts/e2e-recordatorios.mjs`): la 074 y arreglos de la 070 movieron líneas; el diseño no choca, las referencias de línea sí.
>
> Lo demás (T03, T04, T09, T11–T17) apunta a archivos que no han cambiado.

## Cómo leer esta lista

- **T·· = desarrollo** (dev junior). **Q·· = verificación** (QA o verificador
  junior). **O·· = operación** en Coolify; la hace el dueño o el agente
  `deploy-ops`.
- Cada `T` tiene su `Q`. Nadie verifica su propio trabajo.
- **[P]**: se puede hacer en paralelo con las demás [P] de la misma fase.
- **«Necesita»**: las tareas que deben estar **verificadas** (su `Q` en verde)
  antes de empezar. La única excepción es Q01, que prepara el entorno de
  verificación y no verifica una `T`.
- **Ritual de cada `T`**:
  1. Rama desde `072-robustez-post-070`, llamada
     `072/<ID>-<nombre-corto>`.
  2. Primero la prueba, que debe fallar. Pega esa salida en rojo en el PR.
  3. Luego el código, hasta que la prueba pase.
  4. Gate: `pnpm typecheck && pnpm lint && pnpm build && pnpm test`.
  5. Commit con el mensaje **exacto** que da la tarea.
  6. PR a `072-robustez-post-070` con el ID en el título (`072 T02 · …`) y
     la salida del gate.

  Usa EXACTAMENTE los nombres y firmas de [plan.md](plan.md). Si algo no
  cierra, pregunta al líder; no inventes otra firma.
- **Ritual de cada `Q`**:
  1. Sesión limpia: otra terminal y otro navegador.
  2. Sigue los pasos al pie de la letra.
  3. Pega la evidencia en el PR: comandos, salida con su código y capturas.
  4. Aprueba, o devuelve el PR con lo observado.
- **Pruebas unitarias:** este repo **no** usa Postgres en Vitest. Las reglas
  se escriben como funciones puras con su prueba, y los módulos se simulan con
  `vi.mock` (ver `tests/unit/recordatorios-barrido.test.ts`). Los componentes
  se dibujan con `renderToStaticMarkup` (ver
  `tests/unit/recordatorios-dialogo.test.ts`). Lo que toca la base o el
  navegador lo prueban los guiones E2E.

**Lista común de verificación (toda `Q` de código):**

- [ ] Solo cambian los archivos que nombra la tarea.
- [ ] Nombres y firmas iguales a [plan.md](plan.md), letra por letra.
- [ ] Las pruebas nombradas existen, con esos casos, y el PR trae su salida en rojo.
- [ ] Ninguna comprobación E2E existente se borró ni cambió su valor esperado: `git diff -U0 <base>... -- scripts/ | grep '^-.*ok('` no muestra líneas sin su reemplazo equivalente. Única excepción: en T16, `ok("sin la línea «[boot] recordatorios de cita»", …)` de `scripts/e2e-recordatorios-sin-agenda.mjs` se reemplaza por dos más estrictas (plan §6.4).
- [ ] Ningún `console.*` nuevo escribe nombres, teléfonos, textos, tokens ni URLs de base: solo IDs y códigos.
- [ ] Gate en verde.

### Datos de prueba (los mismos para todo el equipo)

- **Base local: `vocero_072_pruebas`.** Encaja en los dos patrones de base
  desechable que usan los guiones. Se crea en Q01.
- **`.env` del equipo**, además de los secretos de `pnpm init-env`:
  ```
  APP_BASE_URL=http://localhost:3272
  DATABASE_URL=<tu servidor local>/vocero_072_pruebas
  AGENDA=on
  WA_MOCK_ENABLED=true
  META_GRAPH_BASE_URL=http://localhost:3272/api/dev/wa-mock/graph
  OPENROUTER_BASE_URL=http://localhost:3272/api/dev/ai-mock
  GOOGLE_CAL_BASE_URL=http://localhost:3272/api/dev/google-mock
  GOOGLE_OAUTH_BASE_URL=http://localhost:3272/api/dev/google-mock
  BOT_API_KEY=<32 caracteres: openssl rand -hex 16>
  ```
  **Sin** `BRAIN_DISPATCH_URL` ni `BRAIN_HEALTH_URL`: el corredor las pone por
  guion.
- **Navegador de Playwright en esta Mac:**
  `export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell`.
  Si esa carpeta no existe, mira cuáles hay con
  `ls ~/Library/Caches/ms-playwright/` y usa la más alta.
- **Cuenta de los guiones:** `e2e@vocero.test` / `password-e2e-123`
  (`CUENTA_E2E` de `scripts/lib/base-e2e.mjs`).
- **Números nuevos de la 072:**
  - panel del contacto: `PN-072-PANEL`, con token `tok-072-panel`;
  - Meta lenta: `PN-072-LENTA`, con token `tok-072` (normal) o `tok-072-lento`
    (lento);
  - contactos: `573000720001` (Ana Panel), `573000720002` (Beto Panel) y
    `573000720011` (Lina Lenta).
- **El wa-mock guarda su estado en memoria.** Tras reiniciar la app, o tras un
  `DELETE /api/dev/wa-mock/outbox`, vuelve a guardar la conexión de WhatsApp.

---

## Fase 0 · Preparación

- [ ] **Q01** · Entorno de verificación. *Necesita: —*
  1. En la raíz del checkout: `pnpm install`.
  2. Crea la base (usa la URL de tu `.env` actual; este comando no imprime
     secretos):
     ```bash
     node --env-file=.env --input-type=module -e "import postgres from 'postgres'; const u = new URL(process.env.DATABASE_URL); u.pathname = '/postgres'; const s = postgres(u.href, { max: 1 }); await s.unsafe('CREATE DATABASE vocero_072_pruebas'); await s.end(); console.log('creada')"
     ```
     Esperado: `creada`. Si dice que ya existe, sigue.
  3. Pon en `.env` los valores de «Datos de prueba» (cambia el nombre de la
     base en `DATABASE_URL`). Quita `BRAIN_DISPATCH_URL` y `BRAIN_HEALTH_URL`
     si están.
  4. `pnpm db:migrate`. Esperado: termina sin error. Córrelo otra vez: no
     aplica nada nuevo.
  5. `pnpm dev --port 3272`, y en otra terminal
     `curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3272/api/health`.
     Esperado: `200`.
  6. Exporta `PLAYWRIGHT_CHROMIUM_EXECUTABLE` como dice «Datos de prueba».
  7. **Línea base (antes de la 072):** con la app de arriba, corre
     `pnpm test:e2e:recordatorios`. Esperado: termina con código 0. Anota el
     `N/M` final.
  - **Evidencia:** la salida de los pasos 2, 4, 5 y 7, sin secretos.

- [ ] **T01** [P] · wa-mock lento: `src/app/api/dev/wa-mock/graph/[...path]/route.ts`. *Necesita: —*
  - **Qué hacer** (plan §2.4):
    1. Junto a `SIN_GESTION` y `SIN_WEBHOOK_DE_APP` (cerca de la línea 69),
       agrega `const LENTO = "-lento";` y `const DEMORA_LENTA_MS = 20_000;`,
       con el comentario del plan.
    2. Agrega `const esperarSiLento = (token: string) => token.endsWith(LENTO) ? new Promise((r) => setTimeout(r, DEMORA_LENTA_MS)) : Promise.resolve();`.
    3. En `POST`, rama `path[1] === "messages" && body.status === "read"`
       (cerca de la línea 465): `await esperarSiLento(token);` antes de
       responder.
    4. En `POST`, rama de envío `path[1] === "messages"` (cerca de la línea
       470): `await esperarSiLento(token);` **después** de
       `state.outbox.push(…)` y antes del `return Response.json(…)`.
    5. No toques `GET` ni la rama `media`.
  - **Prueba:** este archivo no tiene unitarias, y una espera de 20 s no
    cabe en Vitest. Lo prueban T05 y T06. En el PR pega este `curl`, con la
    app viva:
    `time curl -s -X POST http://localhost:3272/api/dev/wa-mock/graph/v25.0/PN-X/messages -H 'authorization: Bearer tok-x-lento' -H 'content-type: application/json' -d '{"messaging_product":"whatsapp","to":"573000720011","type":"text","text":{"body":"hola"}}'`.
    Esperado: responde con un `messages[0].id` tras unos 20 s. Repite con
    `tok-x`: responde de inmediato.
    El wa-mock acepta cualquier versión `vNN` en la ruta (`v25.0` es la de
    `META_GRAPH_API_VERSION` por defecto).
  - **Commit:** `test(072): el wa-mock puede tardar en contestar los envíos`

---

## Fase 1 · Meta con tiempo límite (M1–M3)

- [ ] **T02** · Tiempo límite en `graphRequest`: `src/lib/meta/client.ts`. *Necesita: —*
  - **Qué hacer** (plan §2.1):
    1. Exporta `META_TIEMPO_LIMITE_MS = 15_000` y
       `META_TIEMPO_LIMITE_ARCHIVOS_MS = 60_000`.
    2. Exporta `esTiempoAgotado(err)`: `true` si `err` o `err.cause` es un
       objeto con `name === "TimeoutError"`.
    3. Exporta `errorDeRed(cause, mensajeDeRed)`: con tiempo agotado,
       `new MetaApiError("Meta no respondió a tiempo", { status: 0, type: "timeout", details: cause })`;
       si no, `new MetaApiError(mensajeDeRed, { status: 0, details: cause })`.
    4. En `MetaApiError`, el getter `tiempoAgotado` (`this.type === "timeout"`).
    5. `graphRequest` acepta `tiempoLimiteMs?: number` y pasa
       `signal: AbortSignal.timeout(opts.tiempoLimiteMs ?? META_TIEMPO_LIMITE_MS)`
       a `fetch`.
       - Su `catch` usa `errorDeRed(cause, "No se pudo contactar la API de Meta")`.
       - `const text = await res.text()` va en su propio `try`, cuyo `catch`
         lanza `errorDeRed(cause, "Meta cortó la respuesta")`.
  - **Prueba** `tests/unit/meta-tiempo-limite.test.ts` (nuevo):
    - Simula `@/lib/env`:
      `vi.mock("@/lib/env", () => ({ getEnv: () => ({ META_GRAPH_BASE_URL: "http://meta.test", META_GRAPH_API_VERSION: "v25.0" }) }))`.
    - Simula `fetch` con `vi.stubGlobal("fetch", …)`. Limpia con
      `vi.unstubAllGlobals()` en `afterEach`.
    - Casos:
      1. «fetch colgado»: el doble devuelve
         `new Promise((_, rechazar) => init.signal.addEventListener("abort", () => rechazar(init.signal.reason)))`.
         Con `tiempoLimiteMs: 30` ⇒ `MetaApiError` con `status 0`,
         `tiempoAgotado === true` y mensaje «Meta no respondió a tiempo».
      2. «cuerpo colgado»: el doble resuelve
         `{ ok: true, status: 200, text: () => new Promise((_, rechazar) => init.signal.addEventListener("abort", () => rechazar(init.signal.reason))) }`
         ⇒ el mismo error.
      3. «red caída»: el doble rechaza con `new TypeError("fetch failed")` ⇒
         `status 0`, `tiempoAgotado === false`, mensaje «No se pudo contactar
         la API de Meta».
      4. «por defecto 15 s»: el doble guarda `init.signal` y responde `{}` con
         `ok: true`. La señal existe y no está abortada.
         `META_TIEMPO_LIMITE_MS === 15_000`.
      5. `esTiempoAgotado`: `{ name: "TimeoutError" }` ⇒ `true`;
         `{ cause: { name: "TimeoutError" } }` ⇒ `true`;
         `new Error("x")` ⇒ `false`; `null` ⇒ `false`.
      6. `isAuthError` de un `MetaApiError` de tiempo agotado ⇒ `false`.
    - En `tests/unit/recordatorios-fallos.test.ts`, dentro de
      `describe("070 clasificación de fallos de envío")`, un caso: «un tiempo
      agotado se lee incierto» con
      `clasificarFalloEnvio(new SendError("meta_unavailable", "Meta no respondió a tiempo"))`
      ⇒ `"incierto"`. Pasa sin tocar `fallos.ts`: es el candado de que nadie
      lo cambie.
  - **Commit:** `feat(072): tiempo límite en las llamadas a Meta`

- [ ] **T03** · Las demás llamadas a Meta y el mensaje de la bandeja. *Necesita: T02*
  - **Archivos:** `src/server/whatsapp/media.ts`, `src/server/instagram/send.ts`,
    `src/app/api/bot/typing/route.ts`, `src/server/inbox/send.ts`.
  - **Qué hacer** (plan §2.2, la tabla, fila por fila):
    1. `uploadGraphMedia`: `signal: AbortSignal.timeout(META_TIEMPO_LIMITE_ARCHIVOS_MS)`.
       Su `catch` usa `errorDeRed(cause, "No se pudo contactar la API de Meta")`,
       y `res.text()` va en un `try` con
       `errorDeRed(cause, "Meta cortó la respuesta")`.
    2. `downloadGraphMedia`: la descarga `fetch(meta.url, …)` gana
       `signal: AbortSignal.timeout(META_TIEMPO_LIMITE_ARCHIVOS_MS)`, y
       `await res.arrayBuffer()` va en un `try` que lanza
       `new MediaFetchError("No se pudo descargar el adjunto")`.
    3. `fetchJson` de Instagram:
       `res = await fetch(url, { ...init, signal: AbortSignal.timeout(META_TIEMPO_LIMITE_MS) })`.
       Su `catch` usa `errorDeRed(cause, "No se pudo contactar la API de Instagram")`,
       y `res.text()` va en un `try` con
       `errorDeRed(cause, "Instagram cortó la respuesta")`.
    4. `typing/route.ts`: `const TIEMPO_LIMITE_ESCRIBIENDO_MS = 5_000;`
       **sin** `export` (Next rechaza exportaciones extra en una ruta), y
       `tiempoLimiteMs: TIEMPO_LIMITE_ESCRIBIENDO_MS` en su `graphRequest`.
    5. `send.ts`: exporta `MENSAJE_TIEMPO_AGOTADO` (texto del plan). En
       `callGraphSend`, dentro de `if (err instanceof MetaApiError)`, **antes**
       del `if (err.isAuthError)`:
       `if (err.tiempoAgotado) throw new SendError("meta_unavailable", MENSAJE_TIEMPO_AGOTADO);`.
  - **Prueba** `tests/unit/meta-tiempo-limite-llamadores.test.ts` (nuevo):
    - Simula el cliente conservando lo real y bajando los límites:
      `vi.mock("@/lib/meta/client", async (original) => ({ ...(await original()), META_TIEMPO_LIMITE_MS: 30, META_TIEMPO_LIMITE_ARCHIVOS_MS: 30 }))`.
    - Simula `@/lib/env` como en T02.
    - Casos:
      1. `uploadGraphMedia` con un `fetch` colgado (el doble de T02) ⇒
         `MetaApiError` con `tiempoAgotado === true`.
      2. `downloadGraphMedia`: la primera llamada (metadata) responde
         `{ url: "http://cdn.test/x", mime_type: "image/jpeg" }`; la segunda
         se cuelga ⇒ `MediaFetchError` con `gone === false`.
      3. `sendInstagramText` (lee su firma en `src/server/instagram/send.ts:33`)
         con `fetch` colgado ⇒ la promesa rechaza con `MetaApiError` y
         `tiempoAgotado === true`.
      4. `callGraphSend` con `fetch` colgado ⇒
         `SendError` con `code === "meta_unavailable"` y
         `message === MENSAJE_TIEMPO_AGOTADO`. Para esta llamada, el doble de
         `graphRequest` debe lanzar
         `new MetaApiError("Meta no respondió a tiempo", { status: 0, type: "timeout" })`.
         Simula `@/server/whatsapp/credentials`
         (`markReconnectRequired: vi.fn()`) si la importación lo pide.
  - **Commit:** `feat(072): adjuntos, Instagram y «escribiendo…» con tiempo límite`

- [ ] **T04** · Cortacircuito del barrido: `src/server/recordatorios/barrido.ts`. *Necesita: T02*
  - **Qué hacer** (plan §2.3): en `barrerOrganizacion` agrega
    `metaSinResponder` tal cual el plan. Desestructura `motivo` del resultado
    de `enviarRecordatorio`. No toques nada más del archivo.
  - **Prueba** en `tests/unit/recordatorios-barrido.test.ts`, dentro de
    `describe("070 R04 qué hace con cada decisión")`. Usa los dobles que ya
    tiene el archivo (`envio.enviar`, `envio.omitir`):
    1. «tras un incierto porque Meta no contestó, no reclama más en esa
       organización».
       - Tres decisiones `enviar` para la misma organización; la primera
         devuelve `{ estado: "incierto", envioId: "env_1", motivo: "meta_unavailable" }`.
       - Resultado: `envio.enviar` se llamó **una** vez y
         `resumen.inciertos === 1`.
    2. «un incierto por otra causa no corta». La primera devuelve
       `{ estado: "incierto", envioId: "env_1", motivo: "error_desconocido" }`
       ⇒ `envio.enviar` se llamó tres veces.
    3. «las demás organizaciones siguen»: dos organizaciones con una decisión
       cada una; la primera da `incierto/meta_unavailable` ⇒ la segunda igual
       se envía.
    4. «los omitidos se siguen anotando»: tras el corte, una decisión `omitir`
       de la misma organización ⇒ `envio.omitir` se llama.
    - Y un caso suelto: «el lease es mucho mayor que el tiempo límite de
      Meta», con `LEASE_ENVIO_MS >= 10 * META_TIEMPO_LIMITE_MS`.
      `LEASE_ENVIO_MS` sale de `@/server/recordatorios/barrido` y
      `META_TIEMPO_LIMITE_MS` de `@/lib/meta/client`.
    - Copia la forma de los casos vecinos (por ejemplo «manda uno por uno: no
      empieza el siguiente hasta que termina el anterior»).
  - **Commit:** `feat(072): el barrido no gasta recordatorios mientras Meta no contesta`

- [ ] **Q02** · Verificar T02–T04. *Necesita: T02, T03, T04*
  1. `pnpm test tests/unit/meta-tiempo-limite.test.ts tests/unit/meta-tiempo-limite-llamadores.test.ts tests/unit/recordatorios-barrido.test.ts tests/unit/recordatorios-fallos.test.ts`.
     Esperado: todo en verde.
  2. Que ningún `fetch` a Meta quede sin límite:
     `grep -n "fetch(" src/lib/meta/client.ts src/server/whatsapp/media.ts src/server/instagram/send.ts`.
     Cada línea que salga tiene `signal` en su llamada (mira 3 líneas abajo).
  3. Que los llamadores siguen tratando `status 0` como Meta no disponible:
     `grep -n "status === 0" src/server/whatsapp/connect.ts src/server/whatsapp/embedded.ts src/server/whatsapp/templates.ts src/app/api/settings/messenger/route.ts src/server/inbox/send.ts`.
     Esperado: al menos una línea por archivo. Ninguno de estos archivos
     cambió en el PR, salvo `send.ts`.
  4. `git diff 072-robustez-post-070 -- src/server/recordatorios/fallos.ts src/server/recordatorios/envio.ts`.
     Esperado: vacío.
  5. Que `TIEMPO_LIMITE_ESCRIBIENDO_MS` no se exporta:
     `grep -n "export const TIEMPO" src/app/api/bot/typing/route.ts`.
     Esperado: sin salida.
  - **Evidencia:** la salida de cada paso.

- [ ] **T05** · Guion «Meta lenta» de la bandeja: `scripts/e2e-meta-lenta.mjs`, `tests/e2e/us-meta-lenta.md` y `package.json`. *Necesita: T01, T03, T11*
  - **Qué hacer.** Un guion nuevo con la forma de
    `scripts/e2e-recordatorios.mjs`. Copia de ahí `sleep`, `until`,
    `nuevaSesion` (con red `72`), `api` y el contador `ok`. Usa
    `entrarConCuentaE2E` de T11. Las comprobaciones, en este orden:
    1. `entrarConCuentaE2E` con `registrar`/`entrar` hechos con `api` ⇒
       `ok("entra con la cuenta e2e", …)`.
    2. `PUT /api/settings/whatsapp`
       `{ wabaId: "WABA-072-LENTA", phoneNumberId: "PN-072-LENTA", token: "tok-072" }`
       ⇒ 200.
    3. `POST /api/dev/wa-mock/inbound`
       `{ phoneNumberId: "PN-072-LENTA", from: "573000720011", name: "Lina Lenta", text: "Hola", waMessageId: \`wamid.e2e.072.lenta.${CORRIDA}\` }`.
       Espera con `until` a que `/api/conversations` traiga su hilo.
    4. **«Escribiendo…», antes de tomar el hilo.** Tomarlo apaga la IA del
       hilo, y entonces `/api/bot/typing` contesta `ai_paused` sin llamar a
       Meta (`src/app/api/bot/typing/route.ts`): la prueba pasaría sin probar
       nada. Por eso va aquí:
       1. Cambia al token lento: el `PUT` del paso 2 con `token: "tok-072-lento"` ⇒ 200.
       2. `POST /api/bot/typing` `{ conversationId }` con la cabecera
          `x-api-key: process.env.BOT_API_KEY` ⇒ responde en menos de 7 s con
          `ok: false` y `reason === "meta_error"` (no `ai_paused` ni
          `no_inbound`).
       3. Vuelve a `tok-072` con el mismo `PUT` ⇒ 200.
    5. El propietario toma el hilo: copia `asumir` de `scripts/e2e-calendario.mjs`
       (líneas 95-107) ⇒ 200.
    6. **Control positivo:** `POST /api/conversations/{id}/messages`
       `{ text: "normal" }` ⇒ 200 en menos de 5 s.
    7. Cambia al token lento: el mismo `PUT` del paso 2 con
       `token: "tok-072-lento"` ⇒ 200.
    8. Lanza a la vez (`Promise.all`) dos envíos al mismo hilo, «lento A» y
       «lento B», midiendo cada uno con `Date.now()`:
       - A responde 503, `error.code === "meta_unavailable"`, el mensaje es
         el de `MENSAJE_TIEMPO_AGOTADO` (cópialo literal), y tarda menos de
         20 s;
       - B también responde, en menos de 35 s: no se quedó esperando el
         candado sin fin.
    9. `GET /api/dev/wa-mock/outbox`: están «lento A» y «lento B». Salieron
       aunque el CRM no se enteró: por eso el texto avisa que revise.
    10. Vuelve a `tok-072` y manda «ya contesta» ⇒ 200 en menos de 5 s.
    - Al final imprime `N/M` y sale con 1 si hubo fallos (como los demás
      guiones).
    - `package.json`:
      `"test:e2e:meta-lenta": "node --env-file=.env scripts/e2e-meta-lenta.mjs"`.
    - `tests/e2e/us-meta-lenta.md`: los mismos pasos en palabras.
  - **Prueba:** el propio guion, verde en el PR. Pega su salida.
  - **Commit:** `test(072): la bandeja no se cuelga cuando Meta no contesta`

- [ ] **T06** · Sección «Meta no contesta» en el guion de recordatorios: `scripts/e2e-recordatorios.mjs` y `tests/e2e/us-recordatorios.md`. *Necesita: T01, T03, T04*
  - **Qué hacer.** Una función nueva `seccionMetaNoContesta()`, llamada en
    `main()` justo después de `await seccionCarreraCancelar();`. Usa solo
    ayudas que ya existen en el guion: `borrarEnviosAMano`,
    `borrarAjustesDeA`, `ponerHiloDeAnaEnCentro`, `encenderRecordatorios`,
    `configurarAvisos`, `huecosEnVentana`, `agendarCita`, `barrerYMirar`,
    `unDiaAntes`, `filasDeEnvio`, `abrirCita`, `pedirCancelar`,
    `confirmarCambio`, `loQueNoSalio`, `conectarWhatsApp`, `limpiarSeccion`.
    - Una constante:
      `const conectarLento = () => api("/api/settings/whatsapp", { method: "PUT", body: { wabaId: "WABA-E2E-070", phoneNumberId: PN, token: "tok-e2e-lento" } });`
    - Estructura `try { … } finally { await conectarWhatsApp(); await borrarEnviosAMano(); await borrarAjustesDeA(); await limpiarSeccion(creadas, null); }`.
      El `finally` vuelve **siempre** al token normal.
    - Pasos:
      1. Prepara: `borrarEnviosAMano`, `borrarAjustesDeA`,
         `ponerHiloDeAnaEnCentro`, `encenderRecordatorios` ⇒ 200,
         `configurarAvisos` ⇒ 200.
      2. **Cortacircuito.** Toma `const [h1, h2] = await huecosEnVentana()` y
         agenda las dos (`agendarCita(creadas, h1)` y `h2`). `conectarLento()`.
         Corre `const lento = await barrerYMirar(unDiaAntes(h2))`.
         - `ok("con Meta sin contestar: un incierto y ningún otro reclamado", lento.status === 200 && lento.resumen.inciertos === 1 && lento.resumen.enviados === 0 && lento.nuevas.length === 1, visto(lento))`.
         - `filasDeEnvio` de la primera cita: una fila `incierto` con motivo
           `meta_unavailable`. De la segunda: **cero** filas.
      3. **No se reintenta.** `await conectarWhatsApp()` y
         `const otra = await barrerYMirar(unDiaAntes(h2))`.
         - Sale exactamente una plantilla nueva, y es de la segunda cita: su
           `biz_opaque_callback_data` es el id de la única fila de la segunda
           cita.
         - La fila de la primera sigue `incierto`.
      4. **Cancelar con aviso termina.** `conectarLento()`. Abre la página del
         propietario (`const pagina = await ctx.newPage()`), `abrirCita(pagina, h1)`
         y `pedirCancelar`. Mide con `Date.now()` alrededor de
         `confirmarCambio(pagina, d.dialogo, "Cancelar cita")`.
         - `ok("el diálogo se cierra en menos de 25 s", ms < 25000, \`${ms} ms\`)`.
         - `status === 200` y `json.aviso.estado === "incierto"`.
         - `loQueNoSalio(panel) === "La cita quedó cancelada. No sabemos si le llegó el aviso: revisa la conversación."`.
         - `nuevas.length === 1`: salió una vez.
         - Cierra la página en el `finally`.
    - En `tests/e2e/us-recordatorios.md`, una sección «Meta no contesta» con
      estos pasos en palabras.
  - **Prueba:** `pnpm test:e2e:recordatorios` en verde. Pega el `N/M` final.
    Debe ser mayor que la línea base de Q01.
  - **Commit:** `test(072): recordatorios y avisos cuando Meta no contesta`

- [ ] **Q03** · Verificar el tiempo límite en vivo. *Necesita: T05, T06, Q01, Q07 (el corredor)*
  1. App viva como en Q01. `pnpm test:e2e:meta-lenta`. Esperado: código 0.
  2. `pnpm test:e2e:recordatorios`. Esperado: código 0, con las líneas
     `OK  con Meta sin contestar: un incierto y ningún otro reclamado` y
     `OK  el diálogo se cierra en menos de 25 s`.
  3. **A mano, en el navegador:**
     1. Entra como `e2e@vocero.test`.
     2. Ajustes → WhatsApp: guarda `PN-E2E-070` con el token `tok-e2e-lento`.
     3. En Citas, abre una cita futura de Ana, «Cancelar cita», deja
        «Notificar» marcada y confirma. Cronometra.
     4. Esperado: «Cancelando…» dura entre 15 y 25 s; el diálogo se cierra y
        el panel dice «La cita quedó cancelada. No sabemos si le llegó el
        aviso: revisa la conversación.». Captura.
     5. Vuelve a guardar el token `tok-e2e`.
  4. En el log de la app, busca la línea del aviso:
     `grep "recordatorios\] envío" <log>`. Esperado: dice `incierto` y
     `meta_unavailable`, sin teléfono, nombre ni token.
  - **Evidencia:** salida de 1 y 2, la captura de 3, la línea de 4.

---

## Fase 2 · Panel del contacto (P1–P3)

- [ ] **T07** · La ficha del contacto a la vista. *Necesita: —*
  - **Archivos:** crea `src/components/use-ficha-del-contacto.ts`. Modifica
    `src/components/ficha-panel.tsx`, `src/components/inbox/contact-panel.tsx`
    y `src/components/pipeline/lead-drawer.tsx`.
  - **Qué hacer** (plan §3.1–3.3):
    1. Antes de escribir, lee `src/components/inbox/use-notas-contacto.ts`:
       el hook nuevo es su gemelo para la ficha.
    2. Escribe `trasLeerFicha`, `conParche`, `comoEstaLaFicha` y
       `useFichaDelContacto` con las reglas del plan §3.1.
    3. `FichaPanel` gana `estado` con los dos textos del plan §3.2, sin
       «Agregar» ni botones de editar o quitar si no está `"lista"`.
    4. `ContactPanel`, en este orden:
       1. Reemplaza el `useState` de la ficha por el hook.
       2. Agrega `olvidarFicha()` al efecto de cambio de contacto (el que hoy
          llama `olvidarBaja()` y `olvidarNotas()`).
       3. Usa `alPedirContacto` del hook en `refetch` y `refreshLive`,
          también cuando `detail` es `null`.
       4. Reescribe `saveFicha` como el plan.
       5. Pon `key={contactId}` y `estado` en `<FichaPanel>`.
    5. `LeadDrawer`, en este orden:
       1. Lo mismo con `contactId = lead.contact.id`.
       2. `cargarFicha` anota con `alPedirContacto`.
       3. El `useEffect(() => setAnuncio(null), [contactId])` existente pasa
          a llamar también `olvidarFicha()`. Déjalo **antes** del efecto que
          llama `cargarFicha` (hoy línea 68 contra 70): los efectos corren en
          orden, y el olvido debe ir primero.
       4. `guardarFicha` usa el mismo guardia que `saveFicha`.
  - **Prueba**
    - `tests/unit/ficha-del-contacto.test.ts` (nuevo), solo las puras:
      - `trasLeerFicha`: lectura buena ⇒ ficha y `fallo: false`; lectura de
        otro contacto ⇒ sin cambios; fallo sin ficha ⇒ `fallo: true`; fallo
        con ficha ya leída ⇒ conserva la ficha; relectura buena con otra
        ficha ⇒ la reemplaza (la ficha se refresca en vivo).
      - `conParche`: otro contacto ⇒ sin cambios; ficha `null` ⇒ sin
        cambios; `{ a: "1", b: null }` sobre `{ b: "x", c: "y" }` ⇒
        `{ c: "y", a: "1" }`.
      - `comoEstaLaFicha`: los tres estados.
    - `tests/unit/ficha-panel-estado.test.ts` (nuevo), con
      `renderToStaticMarkup(createElement(FichaPanel, { ficha: { presupuesto: "100" }, onSave: async () => {}, estado }))`:
      - `"cargando"` ⇒ contiene «Cargando la ficha…» y no contiene
        «Agregar», «Editar Presupuesto» ni «100»;
      - `"fallo"` ⇒ contiene «No pudimos leer la ficha.» y no contiene
        «Todavía vacía»;
      - sin `estado` ⇒ contiene «Editar Presupuesto» y «Agregar».
    - `tests/unit/recordatorios-panel-contacto.test.ts` sigue verde sin
      tocarlo.
  - **Commit:** `fix(072): al cambiar de contacto no se ve ni se guarda la ficha del anterior`

- [ ] **T08** [P] · Notas que no se guardaron: `src/components/inbox/contact-panel.tsx`. *Necesita: —*
  - **Qué hacer** (plan §3.4): `notasSinGuardar`, el nuevo `saveNotes`, el
    aviso con `role="alert"` y el reinicio en el efecto de cambio de
    contacto.
  - **Prueba:** con `renderToStaticMarkup` no se puede provocar un fallo; lo
    prueba T10. En el PR, muestra con
    `grep -n "No se guardaron las notas" src/components/inbox/contact-panel.tsx`
    que el texto aparece una sola vez.
  - **Si T07 está abierta:** las dos tocan `contact-panel.tsx`. Haz esta rama
    desde la de T07, o espera su unión. Resuelve el conflicto conservando las
    dos.
  - **Commit:** `fix(072): el panel avisa cuando las notas no se guardaron`

- [ ] **T09** [P] · Trampa de foco del diálogo de confirmar. *Necesita: —*
  - **Archivos:** crea `src/lib/foco.ts`. Modifica
    `src/components/bookings/confirmar-cambio-cita.tsx` y
    `scripts/e2e-recordatorios.mjs`.
  - **Qué hacer** (plan §3.5):
    1. `ENFOCABLES` y `destinoDelTab`.
    2. En `ConfirmarCambioCita`, el `useRef` en el `div role="dialog"` y el
       `keydown` en `document` (con su limpieza).
    3. En el guion: una ayuda junto a `alPanelConShiftTab` (cerca de la línea
       2693):
       ```js
       /** Pulsa la tecla 12 veces y devuelve en qué cayó el foco fuera del diálogo. */
       async function fueraDelDialogo(pagina, dialogo, tecla) {
         const fuera = [];
         for (let i = 0; i < 12; i++) {
           await pagina.keyboard.press(tecla);
           const dentro = await dialogo.evaluate((el) => el.contains(document.activeElement));
           if (!dentro) fuera.push(await dondeEstaElFoco(pagina));
         }
         return fuera;
       }
       ```
       En `seccionAvisosUI`, después de la primera comprobación de Shift+Tab
       (la de `alPanelConShiftTab`, cerca de la línea 2754), agrega:
       - `ok("con el diálogo abierto, Tab nunca sale del diálogo", (await fueraDelDialogo(pagina, d.dialogo, "Tab")).length === 0)`;
       - `ok("ni Shift+Tab sale del diálogo", (await fueraDelDialogo(pagina, d.dialogo, "Shift+Tab")).length === 0)`.
  - **Prueba** `tests/unit/foco.test.ts` (nuevo), `destinoDelTab`:
    - `{ total: 0, actual: -1, haciaAtras: false }` ⇒ `null`;
    - fuera (`actual: -1`) hacia adelante ⇒ `0`; hacia atrás ⇒ `total - 1`;
    - último hacia adelante ⇒ `0`;
    - primero hacia atrás ⇒ `total - 1`;
    - en medio ⇒ `null` (en los dos sentidos).
    - Más `pnpm test:e2e:recordatorios` en verde.
  - **Commit:** `fix(072): el foco no sale del diálogo de confirmar una cita`

- [ ] **T10** · Guion del panel del contacto: `scripts/e2e-panel-contacto.mjs`, `tests/e2e/us-panel-contacto.md` y `package.json`. *Necesita: T07, T08, T11*
  - **Qué hacer.** Un guion nuevo con Playwright. Copia de
    `scripts/e2e-recordatorios.mjs`: `sleep`, `until`, `nuevaSesion` (red
    `73`), `api`, `seVe`, `retenerDeContacto`, `loLeidoAlPedir` y
    `elegirHilo`. Copia `asumir` de `scripts/e2e-calendario.mjs`.
    - Preparación:
      1. `entrarConCuentaE2E`.
      2. Conecta `PN-072-PANEL` con `tok-072-panel`.
      3. Ana Panel (`573000720001`) y Beto Panel (`573000720002`) escriben
         por `POST /api/dev/wa-mock/inbound`.
      4. El propietario toma los dos hilos con `asumir`.
      5. Siembra las fichas con
         `PATCH /api/contacts/{id}` `{ ficha: { alergia: "penicilina" } }`
         para Ana y `{ ficha: { presupuesto: "200" } }` para Beto.
    - Comprobaciones:
      1. **No se ve la del anterior.**
         1. Abre `/inbox?contact=<Ana>` y espera el botón
            «Editar Alergia». Ojo: `FichaPanel` dibuja **dos** botones con
            ese nombre por fila (la clave y el valor). Usa siempre
            `.first()` (como hace `seVe`), o Playwright falla por modo
            estricto. Igual con «Editar Presupuesto».
         2. Retén **todas** las lecturas `GET /api/contacts/<Beto>`, como hace
            `etapaSinCarreras` (líneas 1410-1424).
         3. Pasa a Beto con `elegirHilo(pagina, "Beto Panel")`.
         - `ok`: se ve «Cargando la ficha…»;
         - `ok`: «penicilina» no está en la página;
         - `ok`: no hay botón «Agregar» en la sección Ficha.
         4. Suelta las lecturas. `ok`: aparece «Editar Presupuesto».
      2. **El borrador no viaja.**
         1. En Ana, pulsa «Editar Alergia» y escribe «amoxicilina» en
            «Valor de Alergia», sin confirmar.
         2. Anota toda petición `PATCH /api/contacts/<Beto>` con
            `pagina.on("request", …)`.
         3. Pasa a Beto y espera a ver «Editar Presupuesto».
         - `ok`: no hay ningún campo «Valor de Alergia»;
         - `ok`: cero `PATCH` hacia Beto;
         - `ok`: por la API, la ficha de Beto sigue `{ presupuesto: "200" }`,
           sin `alergia`.
      3. **Una lectura tardía de Ana no se pinta en Beto.**
         1. Retén con `retenerDeContacto(pagina, <Ana>, "GET", loLeidoAlPedir)`.
         2. Abre Ana, pasa a Beto y suelta la lectura de Ana.
         - `ok`: tras 1 s, «penicilina» no está y «Editar Presupuesto» sí.
      4. **Fallo de lectura.**
         1. `pagina.route` de `GET /api/contacts/<Ana>` con
            `route.fulfill({ status: 500, body: "{}" })`.
         2. Abre Ana.
         - `ok`: se ve «No pudimos leer la ficha.» y no «Todavía vacía».
         3. Quita la ruta.
      5. **Notas que no se guardaron.**
         1. Abre Beto y espera a que se pueda escribir en el cuadro de notas
            (placeholder que contiene «Lo fijo del cliente»).
         2. Haz fallar el siguiente `PATCH /api/contacts/<Beto>` con
            `route.fulfill({ status: 500, body: "{}" })`.
         3. Escribe y pulsa «Guardar notas del contacto».
         - `ok`: se ve «No se guardaron las notas. Vuelve a intentarlo.»
         4. Quita la ruta y guarda otra vez.
         - `ok`: el aviso desaparece.
    - `package.json`:
      `"test:e2e:panel-contacto": "node --env-file=.env scripts/e2e-panel-contacto.mjs"`.
    - `tests/e2e/us-panel-contacto.md`: los mismos pasos en palabras.
  - **Prueba:** el guion en verde dos veces seguidas sobre la misma base.
  - **Commit:** `test(072): el panel del contacto no mezcla pacientes`

- [ ] **Q04** · Verificar el panel. *Necesita: T07, T08, T10*
  1. `pnpm test tests/unit/ficha-del-contacto.test.ts tests/unit/ficha-panel-estado.test.ts tests/unit/recordatorios-panel-contacto.test.ts`.
     Esperado: verde.
  2. `pnpm test:e2e:panel-contacto`. Esperado: código 0.
  3. **A mano, con la red lenta:**
     1. Chrome DevTools → Network → «Slow 3G».
     2. En la bandeja, abre Ana Panel y luego Beto Panel.
     3. Esperado: mientras carga, el panel de Beto dice «Cargando la ficha…»
        y nunca muestra «penicilina». Captura en el momento de la carga.
  4. **A mano, en el tablero:**
     1. Pipeline → abre el trato de Ana, y sin cerrar el cajón, el de Beto.
     2. Esperado: el cajón de Beto nunca muestra «penicilina».
  - **Evidencia:** salidas y las dos capturas.

- [ ] **Q05** · Verificar la trampa de foco. *Necesita: T09*
  1. `pnpm test tests/unit/foco.test.ts` ⇒ verde.
  2. `pnpm test:e2e:recordatorios` ⇒ código 0, con las líneas
     `OK  con el diálogo abierto, Tab nunca sale del diálogo` y
     `OK  ni Shift+Tab sale del diálogo`.
  3. **A mano, solo con el teclado:**
     1. En Citas, abre una cita de Ana, ve con Tab hasta «Cancelar cita» y
        pulsa Enter.
     2. Pulsa Tab 10 veces y luego Shift+Tab 10 veces.
     3. Esperado: el foco solo pasa por la casilla «Notificar al paciente por
        WhatsApp», «Volver» y «Cancelar cita» (las que estén habilitadas).
        Nunca se ve en el calendario ni en el menú.
     4. Escape cierra el diálogo y el foco vuelve a «Cancelar cita».
  - **Evidencia:** salida de 1 y 2, y un video corto o 3 capturas de 3.

- [ ] **T17** [P] · Contexto del cerebro sin perder la cita: `src/server/agenda/context.ts` y `docs/openapi.json`. *Necesita: —*
  - **Qué hacer** (plan §4):
    1. `recordatoriosEnviados` pasa a opcional en `CitaEnContexto`.
    2. Exporta `conRecordatorios` con su `try/catch`.
    3. En `docs/openapi.json`, agrega la frase a la descripción de
       `recordatoriosEnviados`. Búscala con
       `grep -n "recordatoriosEnviados" docs/openapi.json`.
  - **Prueba** `tests/unit/agenda-context-recordatorios.test.ts` (nuevo):
    - Simula `@/server/recordatorios/estado` con
      `recordatoriosEnviadosParaBot: vi.fn()`.
    - Casos de `conRecordatorios("org_1", cita)`, con `cita` armada a mano
      con la forma de `CitaVigente`:
      1. Si lanza, devuelve la cita **sin** la llave `recordatoriosEnviados`
         (`"recordatoriosEnviados" in r === false`) y con su `id`, `label` y
         `startUtc` intactos.
      2. Si devuelve `[]`, la llave existe y vale `[]`.
      3. Con `null`, devuelve `null` sin llamar al doble.
    - `tests/unit/agenda-context.test.ts` y
      `tests/unit/bot-context-recordatorios.test.ts` siguen verdes.
  - **Commit:** `fix(072): el contexto del cerebro conserva la cita si fallan sus recordatorios`

- [ ] **Q08** · Verificar T17. *Necesita: T17*
  1. `pnpm test tests/unit/agenda-context-recordatorios.test.ts tests/unit/agenda-context.test.ts tests/unit/bot-context-recordatorios.test.ts`
     ⇒ verde.
  2. `node -e "JSON.parse(require('fs').readFileSync('docs/openapi.json','utf8')); console.log('json ok')"`
     ⇒ `json ok`.
  3. `grep -c "no significa que no haya salido ninguno" docs/openapi.json`
     ⇒ `1`.
  - **Evidencia:** salidas.

---

## Fase 3 · Guiones E2E (E1–E3)

- [ ] **T11** · Ayuda de base y cuenta: `scripts/lib/base-e2e.mjs`. *Necesita: —*
  - **Qué hacer** (plan §6.1): las seis exportaciones con esas reglas.
    - El patrón de base desechable es **el mismo** de
      `scripts/e2e-bajas.mjs` (líneas 37-39), más la comprobación de host
      local.
    - Ningún mensaje lleva la URL completa: solo el nombre de la base.
  - **Prueba** `tests/unit/base-e2e.test.ts` (nuevo). Importa
    `../../scripts/lib/base-e2e.mjs`, como
    `tests/unit/copias-retencion.test.ts` importa `scripts/copias`. Simula
    `postgres` con
    `vi.mock("postgres", () => ({ default: vi.fn(() => sqlFalso) }))`, donde
    `sqlFalso` es una función etiquetada que anota cada consulta y tiene
    `end: vi.fn()`.
    - `esBaseDesechable`:
      - `postgresql://u:p@localhost:5432/vocero_072_pruebas` ⇒ `true`;
      - `…/vocero_070` ⇒ `true`;
      - `…@db.ejemplo.com:5432/vocero_072_pruebas` ⇒ `false`;
      - `…@localhost/vocero` ⇒ `false`;
      - `"no es url"` ⇒ `false`.
    - `puedeVaciar`: sin `E2E_VACIAR_BASE` ⇒ `false`; con `"si"` y base
      desechable ⇒ `true`; con `"si"` y base no desechable ⇒ `false`.
    - `vaciarBase` sin permiso ⇒ rechaza, y `postgres` **no** se llamó.
    - `vaciarBase` con permiso ⇒ una consulta que contiene
      `TRUNCATE organization, "user" CASCADE`, y `end()` llamado.
    - `prepararBaseVacia`:
      - con 0 organizaciones ⇒ `"ya_vacia"`;
      - con 1 y permiso ⇒ `"vaciada"`;
      - con 1 sin permiso ⇒ rechaza, y el mensaje contiene
        `E2E_VACIAR_BASE=si`.
    - `entrarConCuentaE2E`:
      - `registrar` da 200 ⇒ `"registrada"` y `entrar` no se llama;
      - `registrar` 403 y `entrar` 200 ⇒ `"entro"`;
      - los dos fallan, con permiso, y el segundo `registrar` da 200 ⇒
        `"vaciada_y_registrada"`;
      - los dos fallan sin permiso ⇒ rechaza con un mensaje que contiene
        `e2e@vocero.test`.
    - Ningún mensaje de error contiene `u:p@` (la contraseña de la URL).
  - **Commit:** `test(072): ayuda compartida para entrar y vaciar la base en los guiones`

- [ ] **T12** [P] · Sin caché de la organización con los mocks: `src/server/bot/auth.ts`. *Necesita: —*
  - **Qué hacer** (plan §5): la línea del plan en `resolveInstanceOrg`, con
    `isMockEnabled` importado de `@/lib/env`.
  - **Prueba** `tests/unit/bot-org-instancia.test.ts` (nuevo):
    - Simula `@/lib/db`. `getDb().select().from().limit()` devuelve
      `[{ id: "org_1" }]` la primera vez y `[{ id: "org_2" }]` la segunda.
      Mira cómo lo simula `tests/unit/bot-context-recordatorios.test.ts`
      (líneas 16-25).
    - `beforeEach`: `resetInstanceOrgCache()`.
    - Con `vi.stubEnv("WA_MOCK_ENABLED", "true")` y `vi.stubEnv("NODE_ENV", "test")`:
      dos llamadas devuelven `org_1` y luego `org_2`.
    - Con `vi.stubEnv("WA_MOCK_ENABLED", "false")`: dos llamadas devuelven
      `org_1` las dos, y la base se consultó una vez.
    - `afterEach`: `vi.unstubAllEnvs()`.
  - **Commit:** `fix(072): con los mocks, la organización de la instancia no queda en caché`

- [ ] **T13** · Los guiones usan la ayuda. *Necesita: T11*
  - **Archivos:** los ocho guiones de la tabla del plan §6.1, y nada más.
  - **Qué hacer.** Por cada guion de la tabla:
    1. `import { … } from "./lib/base-e2e.mjs";`.
    2. Cuenta compartida (`recordatorios`, `recordatorios-sin-agenda`,
       `calendario`, `templates-multivar`, `resultados`):
       1. Reemplaza el bloque «registrar → si falla, entrar» por
          `entrarConCuentaE2E`, con `registrar`/`entrar` hechos con el `api`
          de ese guion. Por ejemplo, en `e2e-recordatorios.mjs`:
          `registrar: async () => (await api("/api/auth/sign-up/email", { method: "POST", body: { ...CUENTA_E2E } })).status`.
       2. La comprobación `ok("registro o login …")` se queda; su condición
          pasa a «no lanzó». Envuelve en `try/catch`: si lanza,
          `ok(…, false, err.message)` y sal como hoy.
    3. Base vacía (`bajas`, `citas-meet`, `roles-sedes-unica`):
       - en `bajas`, la línea `await sql\`TRUNCATE organization, "user" CASCADE\`;`
         pasa a `await prepararBaseVacia();`;
       - en los otros dos, `await prepararBaseVacia();` va al principio,
         antes del primer registro.
       - En la cabecera de comentario de los tres, reemplaza «el guion la
         vacía al empezar» (o «una base SIN organización») por: «vacía la base
         al empezar solo con `E2E_VACIAR_BASE=si` (base local `_pruebas` o
         `vocero_0NN`)».
    4. Si el guion manda `x-forwarded-for` en una sesión, déjalo. No agregues
       sesiones nuevas.
  - **Prueba:** la cubre Q07. En el PR pega, con `.env` de «Datos de
    prueba»:
    1. `pnpm test:e2e:bajas` **sin** `E2E_VACIAR_BASE`. Esperado: sale con
       error y el mensaje pide `E2E_VACIAR_BASE=si`.
    2. `E2E_VACIAR_BASE=si pnpm test:e2e:bajas`. Esperado: código 0.
    3. Justo después, sin reiniciar nada,
       `E2E_VACIAR_BASE=si pnpm test:e2e:recordatorios`. Esperado: código 0.
       Antes de la 072, este orden fallaba.
  - **Commit:** `test(072): los guiones de la agenda entran o vacían la base solo con permiso`

- [ ] **T14** · Horario abierto y hilos tomados: `scripts/lib/horario-e2e.mjs`, `scripts/e2e-resultados.mjs`, `scripts/e2e-roles-sedes-unica.mjs`. *Necesita: T11*
  - **Qué hacer** (plan §6.2):
    1. Las tres funciones de `horario-e2e.mjs`.
    2. `e2e-resultados.mjs`:
       1. Tras `ok("conexión WhatsApp guardada (vía wa-mock)", …)`, abre los
          horarios.
       2. Antes de `// Movimientos por la API del pipeline …`, el propietario
          toma los hilos 1, 2, 4, 7 y 8, con `asumir` copiado de
          `scripts/e2e-calendario.mjs` (líneas 95-107).
       3. Las dos `ok` nuevas del plan.
    3. `e2e-roles-sedes-unica.mjs`: abre los horarios tras
       `PUT /api/settings/whatsapp` y antes de
       `PUT /api/agent/profile { enabled: true }`. Su `api` ya falla si el
       status no es 200: no hace falta `ok`.
    4. No cambies ninguna comprobación existente de los dos guiones.
  - **Prueba** `tests/unit/horario-e2e.test.ts` (nuevo), importando
    `../../scripts/lib/horario-e2e.mjs`:
    - Para cada hora UTC de 0 a 23 (`new Date(Date.UTC(2026, 11, 5, h, 0))`):
      la hora local en `zonaDondeEsMediodia` es 12. Compruébalo con
      `new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(fecha)`.
    - `zonaDondeEsMediodia(new Date(Date.UTC(2026, 11, 5, 12)))` ⇒ `"Etc/GMT"`.
    - `horarioSiempreAbierto`: los siete días con `[{ start: "00:00", end: "23:59" }]`,
      `fechasCerradas: []` y el `umbralMinutos` recibido.
    - `cuerposParaAbrir({ sedes: [{ id: "s1", nombre: "A", modoReparto: "shared", cupo: 3, horario: { umbralMinutos: 40 } }], recepcion: null })`
      ⇒ un cuerpo `tipo: "sede"` con `sedeId: "s1"`, `modoReparto: "shared"`,
      `cupo: 3` y `umbralMinutos: 40`. Con `recepcion` presente, dos cuerpos.
    - Cada `horario` producido pasa `horarioSchema` de
      `src/server/equipo/validacion-operacion.ts`
      (`horarioSchema.safeParse(h).success === true`).
  - **Prueba E2E:** los dos guiones en verde (con la app levantada con el
    entorno de su fila en el plan §6.3). En el PR pega la hora de la
    corrida.
  - **Commit:** `test(072): resultados y una sede dan verde a cualquier hora`

- [ ] **T15** · Corredor en orden: `scripts/lib/suites-e2e.mjs`, `scripts/e2e-en-orden.mjs`, `tests/e2e/us-en-orden.md` y `package.json`. *Necesita: T11, T13, T14*
  - **Qué hacer** (plan §6.3):
    1. `suites-e2e.mjs` puro, con la tabla del plan **tal cual**.
    2. `e2e-en-orden.mjs` siguiendo los 5 pasos del plan. Usa
       `node:child_process` (`spawn`, `execFileSync` para `lsof`) y
       `fetch` para `/api/health`. Para hallar y parar la app del puerto:
       `lsof -tiTCP:<puerto> -sTCP:LISTEN` da los PID; mátalos y repite el
       `lsof` cada 200 ms (hasta 20 s) hasta que no devuelva nada.
    3. `package.json`:
       `"test:e2e:en-orden": "node --env-file=.env scripts/e2e-en-orden.mjs"`.
    4. `us-en-orden.md`:
       1. Para qué sirve.
       2. Cómo se corre (`pnpm test:e2e:en-orden bajas,recordatorios`).
       3. Qué exige del `.env`.
       4. Dónde quedan los logs.
       5. Que **no** se corre contra la base de otra feature.
  - **Prueba** `tests/unit/e2e-suites.test.ts` (nuevo), importando
    `../../scripts/lib/suites-e2e.mjs`:
    - `leerOrden([])` ⇒ `ORDEN_POR_DEFECTO`;
    - `leerOrden(["--", "bajas,recordatorios"])` ⇒ `["bajas", "recordatorios"]`;
    - `leerOrden(["bajas,otra"])` lanza, con un mensaje que contiene
      `recordatorios`;
    - `leerOrden(["bajas,bajas"])` lanza.
    - `entornoDeSuite("recordatorios-sin-agenda", { logDelServidor: "/x.log" })`
      ⇒ trae `AGENDA: "off"`, `DEV_LOG: "/x.log"` y `E2E_VACIAR_BASE: "si"`.
    - `entornoDeSuite("resultados", …)` ⇒ `BRAIN_DISPATCH_URL` del plan.
    - Cada `guion` de `SUITES` existe en disco
      (`existsSync(path.resolve(guion))`).
    - `revisarEntorno`:
      - un entorno completo y bueno ⇒ `[]`;
      - con `BRAIN_DISPATCH_URL` ⇒ un problema que la nombra;
      - con `DATABASE_URL` `…/vocero` ⇒ un problema;
      - con `BOT_API_KEY` corta ⇒ un problema.
  - **Commit:** `test(072): corredor de los guiones de la agenda en cualquier orden`

- [ ] **T16** [P] · Comprobaciones que no podían fallar. *Necesita: —*
  - **Archivos:** `scripts/e2e-recordatorios.mjs`, `scripts/e2e-citas-meet.mjs`,
    `scripts/e2e-recordatorios-sin-agenda.mjs`, `src/instrumentation-node.ts`.
  - **Qué hacer:** las cuatro filas de la tabla del plan §6.4.
    - Escribe `cambiarDeCitaSinRecargar(pagina, hueco)` junto a `abrirCita`
      (cerca de la línea 1675). El evento se ubica con el mismo localizador
      que `abrirCita`:
      `pagina.locator(\`button[aria-label^="${TITULO_DE_ANA}, ${hueco.time} a "]\`)`.
      El panel abierto se lee igual que allí:
      `pagina.getByRole("dialog", { name: TITULO_DE_ANA })`.
    - El control positivo de la advertencia va antes de
      `console.log("-- Con la plantilla de cancelación sin aprobar")`:
      `ok("la advertencia de la cita anterior sí estaba", await seVe(advertencia(panel)))`.
  - **Si T09 está abierta:** las dos tocan `scripts/e2e-recordatorios.mjs`.
    Haz esta rama desde la de T09, o espera su unión.
  - **Prueba:**
    - `pnpm test:e2e:recordatorios` y `pnpm test:e2e:citas-meet` en verde.
    - Para el guion sin agenda:
      1. Arranca la app con `AGENDA=off pnpm dev --port 3272 > /tmp/sin-agenda-072.log 2>&1 &`.
      2. Corre `DEV_LOG=/tmp/sin-agenda-072.log pnpm test:e2e:recordatorios:sin-agenda`.
      3. Esperado: verde, con la línea nueva
         `OK  con la agenda apagada, el arranque dice que los recordatorios están apagados`.
    - **Prueba de que ahora pueden fallar**, en el PR:
      1. Cambia por un momento el texto esperado de la advertencia a
         «XXX». Corre `pnpm test:e2e:recordatorios`: la comprobación nueva
         falla.
      2. Deshaz el cambio. Pega las dos salidas.
  - **Commit:** `test(072): las comprobaciones de los guiones pueden fallar de verdad`

- [ ] **Q06** · `resultados` y una sede, a cualquier hora. *Necesita: T13, T14*
  1. `pnpm test tests/unit/horario-e2e.test.ts` ⇒ verde.
  2. `E2E_VACIAR_BASE=si pnpm test:e2e:en-orden resultados,roles-sedes-unica`
     (con T15 unida; si aún no, levanta la app con el entorno de cada fila
     del plan §6.3 y corre cada guion a mano).
     Esperado: los dos con código 0. En `resultados`:
     - no aparece ninguna línea `FAIL mover el lead`;
     - sí aparecen
       `el horario de atención queda abierto durante la corrida` y
       `el propietario toma los hilos que va a operar`;
     - y `y recibió el aviso del traspaso, no silencio` sale en OK.
  3. Anota la hora local de la corrida. Repítela en otra franja: si la
     primera fue entre 9:00 y 18:00 de Bogotá, la segunda fuera de esa
     franja, o en sábado o domingo. Esperado: igual de verde.
  4. Que no se aflojó nada:
     `git diff 072-robustez-post-070~N -- scripts/e2e-resultados.mjs scripts/e2e-roles-sedes-unica.mjs | grep '^-'`.
     Esperado: solo salen las líneas del registro que reemplazó T13; ninguna
     `ok(` ni `assert`. Pide el rango exacto al líder.
  - **Evidencia:** las dos salidas con su hora, y la del paso 4.

- [ ] **Q07** · Cualquier orden sobre una sola base. *Necesita: T12, T13, T15, T16*
  1. `pnpm test tests/unit/base-e2e.test.ts tests/unit/bot-org-instancia.test.ts tests/unit/e2e-suites.test.ts`
     ⇒ verde.
  2. Para la app que tengas levantada (el corredor usa el puerto 3272).
  3. **Orden A:**
     `pnpm test:e2e:en-orden bajas,recordatorios,resultados,roles-sedes-unica,citas-meet,calendario,templates-multivar,recordatorios-sin-agenda,panel-contacto,meta-lenta`.
     Esperado: la tabla final con código 0 en las diez filas, y el
     corredor sale con 0.
  4. **Orden B**, sobre la misma base y sin tocarla:
     `pnpm test:e2e:en-orden citas-meet,meta-lenta,calendario,roles-sedes-unica,recordatorios,bajas,panel-contacto,resultados,recordatorios-sin-agenda,templates-multivar`.
     Esperado: igual, todo 0.
  5. **El permiso protege otras bases:** con `DATABASE_URL` apuntando a una
     base local llamada `vocero_072_ajena` (créala como en Q01 y migra), y
     sin `E2E_VACIAR_BASE`:
     1. Registra a mano una cuenta en la app: `ana@ajena.test`.
     2. Corre `pnpm test:e2e:bajas`. Esperado: sale con error antes de tocar
        nada.
     3. Corre
        `node --env-file=.env --input-type=module -e "import postgres from 'postgres'; const s = postgres(process.env.DATABASE_URL, { max: 1 }); console.log((await s\`select email from \"user\"\`).map(r => r.email)); await s.end()"`.
        Esperado: aparece `ana@ajena.test`.
     4. Vuelve `DATABASE_URL` a `vocero_072_pruebas`.
  6. **Sin reiniciar la app** (cubre T12):
     1. Levanta la app a mano (`pnpm dev --port 3272`).
     2. Corre `E2E_VACIAR_BASE=si pnpm test:e2e:bajas` y en seguida
        `E2E_VACIAR_BASE=si pnpm test:e2e:recordatorios`.
     3. Esperado: los dos con código 0, incluida la sección del bot de
        `recordatorios` (`== 070: el cerebro … ==`).
  - **Evidencia:** las dos tablas finales del corredor, la carpeta de logs
    (`scratch/e2e-en-orden/…`) comprimida y adjunta, y las salidas de 5 y 6.

---

## Fase 4 · Documentación y salida

- [ ] **T18** · Documentación. *Necesita: T04, T13, T15*
  - **Archivos:** `CHANGELOG.md`, `docs/adr-003-recordatorios-por-barrido.md`,
    `AGENTS.md`, `CLAUDE.md`.
  - **Qué hacer:**
    1. `CHANGELOG.md`, en «Sin publicar», una entrada «Robustez (spec 072)»:
       - las llamadas a Meta esperan como mucho 15 s (60 s los adjuntos), y
         un envío que agota el tiempo queda «incierto» y no se repite;
       - el barrido deja de reclamar recordatorios de una organización
         mientras Meta no contesta;
       - el panel del contacto ya no muestra ni guarda la ficha de otro
         paciente;
       - **cambio de uso:** `pnpm test:e2e:bajas` (y `citas-meet`,
         `roles-sedes-unica`) solo vacían la base con `E2E_VACIAR_BASE=si`;
       - nuevo `pnpm test:e2e:en-orden`.
       - Sin migración.
    2. ADR-003, en «Decisión», punto 4 (el que habla de «incierto»): agrega
       una frase. «Un tiempo agotado al esperar a Meta (15 s) cuenta como
       error de red: incierto, y ese barrido no reclama más envíos de esa
       organización (072).»
    3. `AGENTS.md`, donde habla de los guiones E2E (búscalo con
       `grep -n "test:e2e" AGENTS.md`): una línea sobre
       `pnpm test:e2e:en-orden`, `scripts/lib/base-e2e.mjs` y
       `E2E_VACIAR_BASE`.
    4. `CLAUDE.md`, en la «Definición de Hecho REFORZADA», tras el párrafo de
       `pnpm test:e2e`: «Para los guiones de la agenda, `pnpm test:e2e:en-orden`
       los corre en cualquier orden sobre una base `_pruebas`.»
  - **Prueba:** ninguna automática. El verificador lee.
  - **Commit:** `docs(072): nota de versión, ADR-003 y cómo correr los guiones en orden`

- [ ] **Q09** · Verificación final local. *Necesita: todas las T y Q anteriores*
  1. `pnpm typecheck && pnpm lint && pnpm build && pnpm test`. Esperado:
     todo en verde. Pega el resumen de cada uno.
  2. Orden A de Q07, otra vez, sobre la rama `072-robustez-post-070` ya
     unida. Esperado: todo 0.
  3. Lee los cuatro documentos de T18. Cada afirmación coincide con lo que
     viste en las `Q` anteriores. Anota en el PR cada frase que no.
  - **Evidencia:** salidas y la tabla del corredor.

- [ ] **O01** · Llevarlo a Oral 10. *Necesita: Q09 y la aprobación del dueño para unir a `codex/coolify-deploy`*
  1. Copia de seguridad de Oral 10 antes del despliegue (procedimiento de
     la 067). Anota su id.
  2. Une `072-robustez-post-070` a `codex/coolify-deploy` y despliega desde
     Coolify (los despliegues son manuales).
  3. `curl -s https://<dominio de Oral 10>/api/health` ⇒ 200, con el
     `commit` nuevo.
  4. En los logs de arranque **no** aparece
     `[boot] recordatorios de cita: apagados` (Oral 10 tiene `AGENDA`
     encendida). Sí aparece `un barrido cada 5 minutos`.
  - **Hecho cuando:** salud en 200 con el commit nuevo y los logs limpios
    durante 10 minutos.

- [ ] **Q10** · Primer día en Oral 10. *Necesita: O01*
  1. Manda un mensaje de prueba desde la bandeja a un número del equipo.
     Esperado: llega, y la bandeja responde normal (menos de 3 s).
  2. Abre dos contactos seguidos en la bandeja: la ficha del segundo nunca
     muestra datos del primero.
  3. En Citas, abre y cierra el diálogo de cancelar con el teclado, con
     «Volver». Ni Tab ni Shift+Tab salen del diálogo. **No confirmes**: es
     producción.
  4. Al final del día, busca en los logs
     `grep -c "Meta no respondió a tiempo"`. Anota la cifra. Más de 5 al día
     es señal de que 15 s es corto: avisa al líder.
  - **Evidencia:** capturas de 1–3 y la cifra de 4.

---

## Dependencias

```
Fase 0:  Q01        T01 [P]
Fase 1:  T02 ─┬─ T03 ─┐
              └─ T04 ─┴─ Q02
         T01, T03, T11 ─▶ T05 ─┐
         T01, T03, T04 ─▶ T06 ─┴─▶ Q03 (después de Q07)
Fase 2:  T07 ─┐
         T08 ─┼─ T11 ─▶ T10 ─▶ Q04
         T09 ─────────────────▶ Q05
         T17 ─────────────────▶ Q08
Fase 3:  T11 ─┬─ T13 ─┐
              └─ T14 ─┼─▶ T15 ─▶ Q07
         T12 ─────────┤
         T16 ─────────┘
         T13, T14 ─▶ Q06
Fase 4:  T18 ─▶ Q09 ─▶ O01 ─▶ Q10
```

Q03 va después de Q07 porque `meta-lenta` corre también dentro del
corredor. Puede adelantarse corriendo los dos guiones a mano.

## Trabajo en paralelo (tres devs y dos QA)

| Momento | Dev A | Dev B | Dev C | QA 1 | QA 2 |
|---|---|---|---|---|---|
| Día 1 | T02 → T03 | T07 → T08 | T11 → T12 | Q01 | Q01 |
| Día 2 | T04 → T01 | T09 → T17 | T13 → T14 | Q02 | Q08, Q05 |
| Día 3 | T05 → T06 | T10 | T15 → T16 | Q04 | Q06 |
| Día 4 | correcciones | correcciones | T18 | Q07 → Q03 | Q09 |
| Después | — | — | — | Q10 | O01 (dueño o `deploy-ops`) |

## Estrategia de entrega

1. **Primero la Fase 1.** Es la que puede dejar a una recepcionista sin
   salida o comerse recordatorios en producción. T02–T04 y Q02 se pueden unir
   y desplegar solos, con T05 y T06 detrás.
2. **Luego el panel** (Fase 2): el riesgo de escribir en el paciente
   equivocado existe hoy en producción.
3. **La Fase 3** no cambia el producto, salvo T12 y la línea de arranque de
   T16. Desbloquea que los guiones vuelvan a ser una señal confiable.

## Formato

Cada tarea lleva:

- casilla;
- id (`T`, `Q` u `O` con número) y [P] si aplica;
- archivos o lugar de verificación;
- «Necesita»;
- y, en las `T`, el mensaje de commit exacto. Todo commit termina con la línea
  `Co-Authored-By` que pida el equipo.

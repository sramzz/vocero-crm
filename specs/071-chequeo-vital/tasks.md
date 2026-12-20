# Tareas 071 — Chequeo vital

[Spec](spec.md) · [Plan](plan.md) · [Investigación](research.md) ·
[Contrato](contracts/vitales.md) · [Modelo](data-model.md) ·
[Guía rápida](quickstart.md)

> **Estado (19 dic 2026): sin construir.** Solo existen estos documentos; no hay código de la 071 en `codex/coolify-deploy` (`src/server/vitales/` no existe). Todas las casillas siguen abiertas, y así debe ser.

## Cómo leer esta lista

- **T·· = desarrollo** (dev junior). **Q·· = verificación** (QA o verificador
  junior). **O·· = operación**: Coolify y Kuma, la hace el dueño o el agente
  `deploy-ops`.
- Cada `T` tiene su `Q` pareada. Un dev nunca marca su propia `Q`.
- **[P]**: se puede hacer en paralelo con las demás [P] de la misma fase:
  otros archivos, sin depender de una tarea pendiente.
- **[US1] a [US4]**: la historia a la que sirve (tabla siguiente).
- **«Necesita»**: las tareas que deben estar **verificadas** (su `Q` en verde)
  antes de empezar.
- **Tamaño**: un bloque de 2 a 4 horas. Si crece, se parte en dos antes de
  seguir.
- **Ritual de cada `T`**: rama desde `071-chequeo-vital` → código y prueba
  unitaria → `pnpm typecheck && pnpm lint && pnpm test` → PR a
  `071-chequeo-vital` con tarea, qué cambió, cómo se probó y la salida de la
  prueba.
- **Ritual de cada `Q`**: sesión limpia (otra terminal y otro navegador) →
  seguir los pasos al pie de la letra → pegar la evidencia en el PR (comandos,
  salida con el código HTTP, capturas) → aprobar, o devolver con lo
  observado.
- **SQL y pruebas unitarias.** Las pruebas unitarias de este repo **no usan
  Postgres**: simulan módulos con `vi.mock`, como en
  `tests/unit/webhook-eventos.test.ts`. Por eso cada regla se escribe como
  **función pura** con prueba unitaria. La consulta SQL que la alimenta la
  prueban el arnés E2E (T17) y la `Q` contra la base local.

### Historias

| ID | Prioridad | Historia | Cubre |
|---|---|---|---|
| US1 | P1 | Si Vocero se cae o no es alcanzable, me entero en minutos, aunque se caiga el servidor de las apps | falla 1, caso «caído»; D2, D8; SC-001, SC-005 |
| US2 | P1 | Si el agente deja de contestar, me entero, y sé si hay clientes esperando a una persona | falla 2; D5, D10; AC4–AC7; SC-002, SC-004 |
| US3 | P1 | Cuatro veces al día se prueba lo caro: el cerebro contesta, Meta entrega y hubo tráfico | falla 1, caso «entrada silenciosa», y la prueba del agente; D1, D3, D6; AC8–AC14; SC-003, SC-006, SC-007 |
| US4 | P2 | Si los mensajes que entran se atascan al procesarse, me entero | Entrada; AC3 |

### Datos de prueba (los mismos para todo el equipo)

- **Entorno local:** el de [quickstart.md §1](quickstart.md#1-entorno-local),
  con la base `vocero_071_e2e`.
- **Organización: una sola**, «Clínica Prueba». Se crea en el registro
  inicial de la base nueva, porque el registro se cierra tras la primera
  organización. Se conecta al wa-mock en Ajustes → WhatsApp con el Phone
  Number ID `PN-071-1` y el token `tok-071`.
- **El wa-mock guarda su estado en memoria.** Tras reiniciar la app, o tras un
  `DELETE /api/dev/wa-mock/outbox`, vuelve a guardar la conexión en Ajustes →
  WhatsApp. Si no, el número queda sin webhook y la comprobación WhatsApp
  falla.
- **No corras los otros guiones E2E sobre esta base.** Crean su propia cuenta
  y conexión, y borran el estado del mock.
- **Teléfonos de clientes:** `52100007101` a `52100007109`. El contacto de
  prueba del chequeo es **`5210000007100`**: no lo uses para otra cosa.
- **Cerebro:** el cerebro falso compartido (`scripts/lib/cerebro-falso.mjs`)
  en `127.0.0.1:3261`. Para controlarlo a mano se levanta en una consola de
  Node: lo explica [quickstart.md §3](quickstart.md#3-simular-cada-falla).
  - Los modos del despacho son textos: `cerebro.estado.modo = "ok" | "500" | "422" | "lento" | "colgado"`.
  - Los del `/health`: `cerebro.estado.salud = "ok" | "503" | "colgada"`.
  - A quién contesta:
    `cerebro.estado.responder = "todas" | "prueba" | "ninguna"`.
  - Lo que recibió queda en `cerebro.estado.recibidos`.

---

## Fase 0 · Preparación (todos empiezan aquí, en paralelo)

- [ ] **T01** [P] · Variables de entorno en `src/lib/env.ts` y `.env.example`. *Necesita: —*
  - **Qué hacer**
    1. En el esquema `envSchema` de `src/lib/env.ts`, junto a `BOT_API_KEY`
       (cerca de la línea 64), añade, todas `z.string().optional()`:
       - `VITALES_TOKEN`
       - `VITALES_PUSH_URL`
       - `VITALES_MIN_ENTRANTES_24H`
       - `VITALES_E2E_ESPERA_MS`
       - `VITALES_E2E_SONDA_MS`
    2. Encima de cada una, un comentario de 1 a 3 líneas con qué es y cómo se
       obtiene. Copia el texto de la tabla «Variables de entorno nuevas» de
       [contracts/vitales.md](contracts/vitales.md).
    3. En `.env.example`, la misma sección «Chequeo vital (071)», con las
       variables comentadas y su guía. `VITALES_TOKEN` se genera con
       `openssl rand -hex 24`.
  - **Prueba**: `tests/unit/doctor.test.ts` debe seguir verde, y
    `pnpm doctor` también. El doctor no lista las variables opcionales: solo
    avisaría de un valor inválido.
  - **Hecho cuando**: con o sin estas variables, la app arranca igual.

- [ ] **Q01** [P] · Preparar el entorno de verificación. *Necesita: —*
  1. Sigue [quickstart.md §1](quickstart.md#1-entorno-local) hasta tener la
     app en `http://localhost:3260` y `/api/health` en 200, con una base
     **nueva** `vocero_071_e2e`.
  2. Regístrate en la app: es la primera organización, «Clínica Prueba».
     Conecta WhatsApp en Ajustes → WhatsApp con `PN-071-1` y `tok-071`.
  3. `curl -s localhost:3260/api/dev/wa-mock/webhooks | jq` → en
     `phoneWebhooks` aparece `PN-071-1` apuntando a
     `http://localhost:3260/api/webhooks/wa/…`.
  4. Levanta el cerebro falso como dice
     [quickstart.md §3](quickstart.md#3-simular-cada-falla) y enciende el
     Agente desde la app: el interruptor solo enciende con el cerebro sano.
  - **Evidencia**: la salida de los `curl` y una captura del Agente encendido.
    Anota en el PR de Q01 el correo de la cuenta de prueba (sin la clave).

- [ ] **O01** [P] [US1] · Inventario de Kuma y del servidor de Coolify. *Necesita: —*
  1. En Kuma: versión, lista de monitores y notificaciones (Telegram),
     captura de cada una.
  2. **Exporta un respaldo de Kuma** (Ajustes → Copia de seguridad, o copia
     del volumen `uptime-kuma`) y guárdalo fuera del servidor.
  3. En Coolify, servidor `localhost` (`xs8kkgwc800g0o4gkkcwsc4g`): CPU, RAM y
     disco libres. Kuma pide unos 256 MB de RAM y algo de disco.
  - **Evidencia**: nota en `specs/071-chequeo-vital/seguimiento-oral-10.md`,
    sección «Inventario», sin secretos.

---

## Fase 1 · Cimientos (bloquea a las historias)

- [ ] **T02** [P] · Umbrales y tipos: `src/server/vitales/umbrales.ts` y `src/server/vitales/tipos.ts`. *Necesita: T01*
  - **Qué hacer**
    1. En `tipos.ts`, copia los tipos de
       [data-model.md § Tipos compartidos](data-model.md#tipos-compartidos-srcservervitalestiposts).
    2. En `umbrales.ts`, exporta las constantes de
       [research.md R12](research.md#r12--umbrales-y-pruebas-sin-esperas-reales).
    3. Exporta también `umbrales(env = process.env)`, que devuelve
       `{ esperaHumanaMs, despachoAtascadoMs, sondaTimeoutMs, sondaSilencioMs }`.
       - Si `isMockEnabled()` (de `src/lib/env.ts`) es verdadero y
         `VITALES_E2E_ESPERA_MS` es un número válido, ese número reemplaza
         `esperaHumanaMs` y `despachoAtascadoMs`.
       - Igual con `VITALES_E2E_SONDA_MS` para `sondaTimeoutMs`, y su mitad
         para `sondaSilencioMs`.
       - En cualquier otro caso, las constantes.
    4. Exporta `minimoEntrantes(env)`. Lee `VITALES_MIN_ENTRANTES_24H`: por
       omisión 1, 0 permitido. Un valor negativo o que no es número vale 1.
  - **Prueba** `tests/unit/vitales-umbrales.test.ts`. Ojo: `isMockEnabled()`
    lee `process.env` (`WA_MOCK_ENABLED` y `NODE_ENV`), no el parámetro
    `env`. Para encender y apagar los mocks en la prueba usa
    `vi.stubEnv("WA_MOCK_ENABLED", "true")` y `vi.unstubAllEnvs()`.
    - con mocks apagados, los atajos se ignoran;
    - con mocks encendidos, se aplican;
    - un valor no numérico se ignora;
    - los casos de `minimoEntrantes`: `undefined`→1, `"0"`→0, `"5"`→5,
      `"-2"`→1, `"x"`→1.

- [ ] **T03** [P] · Llave y bandera: `src/server/vitales/flag.ts`. *Necesita: T01*
  - **Qué hacer** (patrón de `src/server/bot/auth.ts`; léelo antes):
    1. `vitalesEnabled(env = process.env): boolean`: `VITALES_TOKEN` existe
       y mide 16 caracteres o más.
    2. `requireVitalesToken(req: Request): Response | null`:
       - módulo apagado → `apiError(404, "not_found", "No encontrado")`;
       - llave ausente o incorrecta → cuenta el fallo con
         ``checkRateLimit(`vitales-fail:${ip}`, { windowMs: 60_000, max: 30 })``
         y responde 401, o 429 si se pasó del límite;
       - llave correcta → `null`.
    3. La llave se lee de `X-API-Key` o de `Authorization: Bearer …`. Copia
       `llaveDe()` de `bot/auth.ts`.
    4. Se compara con `timingSafeEqual` sobre buffers del mismo largo, como
       `validBotKey`.
  - **Prueba** `tests/unit/vitales-flag.test.ts`:
    - sin variable → 404;
    - llave de 10 caracteres → 404;
    - sin cabecera → 401;
    - llave mala → 401;
    - Bearer correcto → `null`;
    - `X-API-Key` correcto → `null`;
    - 31 fallos desde la misma IP → 429.

- [ ] **T04** [P] · La organización vigilada: `src/server/vitales/organizacion.ts`. *Necesita: T01*
  - **Qué hacer**: `organizacionVigilada(): Promise<{ id: string; slug: string } | null>`.
    1. `const id = await resolveInstanceOrg()` (`src/server/bot/auth.ts`).
       Es la misma organización en la que escribe el cerebro (R4).
    2. Si es `null`, o si `getCredentialsByOrg(id)` es `null`, devuelve
       `null`: sin WhatsApp conectado.
    3. Si no, lee su `slug` de `schema.organization` y devuelve `{ id, slug }`.
  - **Prueba** `tests/unit/vitales-organizacion.test.ts`, con los dos módulos
    simulados: sin organización, sin credenciales, y con las dos.

- [ ] **T05** · Ruta de las señales y `features.vitales`: `src/app/api/vitales/[senal]/route.ts` y `src/server/health.ts`. *Necesita: T02, T03*
  - **Qué hacer**
    1. Crea la ruta con `export const dynamic = "force-dynamic"` y `GET(req, { params })`:
       1. `const bloqueo = requireVitalesToken(req); if (bloqueo) return bloqueo;`
       2. Busca la señal en un mapa
          `{ entrada: evaluarEntrada, agente: evaluarAgente, esperando: evaluarEsperando }`.
          Si no está, responde 404 `not_found`.
       3. Mientras no existan, las tres funciones se importan de módulos que
          devuelven `{ ok: true, aplica: false, motivo: "pendiente de implementar", … }`.
          T07, T08 y T09 los reemplazan.
       4. Responde con
          `Response.json(resultado, { status: resultado.ok ? 200 : 503, headers: { "cache-control": "no-store" } })`.
       5. Si el evaluador lanza, responde 503 con `motivo: "no se pudo revisar"`
          y `console.error` sin datos.
    2. En `src/server/health.ts`, añade `vitales: boolean` a `HealthFeatures`
       y calcúlalo en `healthFeatures(env)` con `vitalesEnabled(env)`.
  - **Prueba**
    - `tests/unit/vitales-ruta.test.ts`, con evaluadores simulados (patrón de
      `tests/unit/apariencia-route.test.ts`):
      - sin llave → 401;
      - señal desconocida → 404;
      - `ok: true` → 200;
      - `ok: false` → 503;
      - evaluador que lanza → 503;
      - la cabecera `no-store` está presente.
    - Amplía `tests/unit/health.test.ts`: `features.vitales` es `true` y
      `false` según la variable.

- [ ] **Q02** · Verificar T02–T05. *Necesita: T02, T03, T04, T05, Q01*
  1. Con `VITALES_TOKEN` en el entorno:
     - `curl -s localhost:3260/api/health | jq .features.vitales` → `true`;
     - los tres `curl` de [quickstart.md §2](quickstart.md#2-las-señales-a-mano)
       → 200 con `pendiente de implementar`;
     - sin llave → 401;
     - llave `x` → 401;
     - `/api/vitales/otra` → 404.
  2. Repite 31 veces con llave mala desde la misma terminal. La número 31
     responde 429.
  3. Para la app, quita `VITALES_TOKEN` y vuelve a arrancarla:
     - `/api/vitales/agente` con cualquier llave → **404**;
     - `features.vitales` → `false`.
  4. Revisa que ninguna respuesta contenga el valor de la llave:
     `curl … | grep -c "$T"` → 0.
  - **Evidencia**: la salida de cada `curl` con su código HTTP.

---

## Fase 2 · US1 — Vocero caído o inalcanzable (P1, sin código)

**Objetivo**: protegerse ya de la falla 1 en su forma más simple, antes de
que exista una línea de código de la 071. **Prueba independiente**: detener
una app y recibir el Telegram.

- [ ] **O02** [US1] · Mudar Kuma al servidor de Coolify. *Necesita: O01*
  1. En Coolify, crea un servicio Uptime Kuma en el servidor `localhost`.
     Usa la misma versión que el actual, para que el respaldo sea compatible.
  2. Restaura el respaldo de O01. Si fue una copia de volumen, restaura el
     volumen.
  3. Comprueba que están todos los monitores y que una notificación de
     prueba llega a Telegram.
  4. Mueve el dominio de Kuma al servicio nuevo. Deja el viejo **detenido, no
     borrado**, durante una semana.
  - **Hecho cuando**: Kuma responde en su dominio desde el servidor
    `localhost`, con los monitores de antes.

- [ ] **O03** [US1] · Monitores «Alcanzable» de las tres instancias. *Necesita: O02*
  - Tipo HTTP(s), contra la **URL pública** `https://<dominio>/api/health`.
  - Intervalo de 60 s, 2 reintentos con 30 s entre ellos.
  - Código aceptado: 200-299.
  - Nombres: «Oral 10 · Alcanzable», «Tejas Trading · Alcanzable» y
    «Staging · Alcanzable».
  - Telegram encendido en Oral 10 y Tejas, apagado en Staging.

- [ ] **Q03** [US1] · Verificar US1 en vivo. *Necesita: O03*
  1. Confirma en Coolify que el servicio Kuma está en el servidor
     `localhost` y **no** en `sramzz-ubuntu-8gb-nbg1-1` (SC-005).
  2. Enciende por un momento el Telegram del monitor de Staging.
  3. Detén Staging desde Coolify y toma la hora.
  4. Llega el Telegram «Staging · Alcanzable» caído **en 3 minutos o menos**
     (SC-001). Anota cuánto tardó.
  5. Vuelve a arrancar Staging: llega el aviso de recuperación.
  6. Apaga otra vez el Telegram de Staging.
  - **Evidencia**: captura del Telegram con hora y captura del historial del
    monitor.

---

## Fase 3 · US2 — El agente no contesta o hay clientes esperando (P1)

**Objetivo**: las señales `agente` y `esperando`. **Prueba independiente**:
con el cerebro falso, provocar cada causa y ver 503 con su motivo, y luego
200 al corregirla.

- [ ] **T06** [P] [US2] · Registro de llamadas a la IA: `src/server/vitales/registro-ia.ts` y `src/server/bot/llm-proxy.ts`. *Necesita: T02*
  - **Qué hacer**
    1. En `registro-ia.ts`:
       - un anillo en `globalThis.__voceroRegistroIa` con un máximo de 200
         elementos;
       - `registrarLlamadaIa(ok: boolean, en = Date.now())`;
       - `resumenIa(ahora: number, ventanaMs: number): { exitos: number; fallos: number }`;
       - `reiniciarRegistroIa()`, solo para pruebas.
    2. En `pensarPorElCerebro` (`llm-proxy.ts`), anota **una vez por llamada**:
       - rama `sin_credencial` → `false`;
       - respuesta del proveedor → `res.ok`, es decir, si el status es 2xx;
       - rama `catch` → `false`.
       - Envuelve cada anotación en `try {} catch {}`: anotar jamás puede
         romper el proxy. Lee
         [research.md R7](research.md#r7--registro-de-llamadas-a-la-ia-memoria-del-proceso).
  - **Prueba**
    - `tests/unit/vitales-registro-ia.test.ts`:
      - la llamada 201 expulsa a la primera;
      - la ventana descarta lo viejo;
      - `resumenIa` de un anillo vacío da `{0,0}`.
    - En `tests/unit/bot-llm-proxy.test.ts`, un caso por rama: 200, 401,
      `sin_credencial` y timeout. Comprueba lo anotado y que la respuesta del
      proxy **no cambia**.

- [ ] **T07** [US2] · Señal Agente: `src/server/vitales/agente.ts`. *Necesita: T04, T05, T06*
  - **Qué hacer** (lee [research.md R6](research.md#r6--agente-cuatro-causas-una-sola-señal))
    1. **La regla.** `reglaAgente(input)` es una función pura. Recibe:
       - `despacho: boolean`;
       - `organizacion: { encendido: boolean } | null`;
       - `cerebro: { reachable: boolean; problem?: string } | null`;
       - `despachos: { entregados: number; caducados: number }`;
       - `ia: { exitos: number; fallos: number }`.

       Devuelve un `ResultadoSenal`:
       - sin despacho → `ok: true`, `aplica: false`, «no aplica: bandeja
         manual»;
       - sin organización → `aplica: false`, «sin WhatsApp conectado»;
       - si no, junta los motivos de cada causa que falla, separados por
         « · »:
         - «el Agente está apagado»;
         - «el cerebro no responde (<problem>)»;
         - «el cerebro rechaza los mensajes (N en 15 min)» si
           `caducados ≥ 1 && entregados === 0`;
         - «la IA del cerebro falla (N errores en 15 min)» si
           `fallos ≥ IA_FALLOS_MIN && exitos === 0`.
       - Sin motivos → `ok: true`, «sin novedades».
       - `conteos`: `agenteApagado` (0 o 1), `despachosRechazados` y
         `fallosIa`.
    2. **La lectura.** `evaluarAgente(ahora = new Date())`:
       1. `despachoActivo()`;
       2. `organizacionVigilada()`;
       3. `agentProfile.enabled` de esa organización, con `scoped()`;
       4. `getBrainHealth(urlSaludCerebro()!)`;
       5. cuenta los `dispatch` de esa organización con `updated_at ≥ ahora − 15 min`
          y `status in ('entregado','caducado_a_humano')`, unidos a
          `conversation` con `is_test = false`;
       6. `resumenIa(ahora, AGENTE_VENTANA_MS)`;
       7. llama `reglaAgente`.
    3. Reemplaza el evaluador provisional de `agente` en la ruta de T05.
  - **Prueba** `tests/unit/vitales-agente.test.ts`, solo de `reglaAgente`, con
    una tabla de casos:
    - sin despacho;
    - sin organización;
    - todo bien;
    - cada causa sola;
    - dos causas juntas (motivo con « · »);
    - `caducados 2 / entregados 1` → bien;
    - `fallos 2` → bien;
    - `fallos 3 / exitos 1` → bien.

- [ ] **T08** [US2] · Señal Clientes esperando: `src/server/vitales/esperando.ts`. *Necesita: T04, T05*
  - **Qué hacer** (lee [research.md R8](research.md#r8--clientes-esperando))
    1. **La regla.** `reglaEsperando({ despacho, hayOrganizacion, sinRespuestaHumana, despachosAtascados })`
       es una función pura.
       - Sin despacho → «no aplica: bandeja manual».
       - Sin organización → «no aplica: sin WhatsApp conectado».
       - Rojo si alguno de los dos conteos es mayor que 0. El motivo dice,
         por ejemplo, «2 clientes sin respuesta de una persona tras 10 min ·
         1 mensaje atascado».
    2. **La lectura.** `evaluarEsperando(ahora)`, con la organización de
       `organizacionVigilada()` y con `scoped()`:
       - **sinRespuestaHumana**: conversaciones con `is_test = false`,
         `handoff_reason = 'error'`,
         `handoff_at ≤ ahora − umbrales().esperaHumanaMs`,
         `last_inbound_at ≥ ahora − 24 h` y
         `NOT EXISTS (message m WHERE m.conversation_id = c.id AND m.direction = 'out' AND m.origin <> 'ai' AND m.created_at > c.handoff_at)`.
         Con Drizzle, usa `notExists(...)` y la plantilla `sql` de Drizzle.
       - **despachosAtascados**: `dispatch` con `status in ('pendiente','en_vuelo')`
         y `first_message_at ≤ ahora − umbrales().despachoAtascadoMs`, unidos
         a `conversation` con `is_test = false`.
    3. Reemplaza el evaluador provisional de `esperando` en la ruta.
  - **Prueba** `tests/unit/vitales-esperando.test.ts`, de `reglaEsperando`:
    - sin despacho;
    - todo en 0;
    - solo un conteo;
    - los dos;
    - el texto del motivo en singular y en plural.

- [ ] **Q04** [US2] · Verificar la señal Agente con el cerebro falso. *Necesita: T07, Q02*
  - **Preparación**: el cerebro falso en una consola de Node
    ([quickstart.md §3](quickstart.md#3-simular-cada-falla)) y el interruptor
    del Agente encendido desde la app.
  - **Casos.** Por cada uno: `curl` a `/api/vitales/agente`, y anota el
    código y el `motivo`.
    1. Cerebro sano → 200 «sin novedades».
    2. `estado.salud = "503"` y espera 16 s → 503 «el cerebro no responde
       (status)». Vuelve a `"ok"` y espera 16 s → 200.
    3. Apaga el interruptor en la app → 503 «el Agente está apagado».
       Enciéndelo → 200.
    4. `cerebro.estado.modo = "500"`, manda un entrante por el wa-mock desde
       `52100007101` y espera unos 10 s, a que caduque → 503 «el cerebro
       rechaza los mensajes (1 en 15 min)». Vuelve a
       `cerebro.estado.modo = "ok"`, manda otro entrante desde `52100007102`
       y, cuando se entregue → 200.
    5. **IA sin crédito.**
       1. El caso 4 dejó una llamada buena a la IA en la ventana de 15 min, y
          con ella la regla nunca salta. Antes, reinicia la app (y vuelve a
          guardar la conexión de WhatsApp) o espera 15 minutos.
       2. En Ajustes → IA elige el proveedor **«Otro compatible con OpenAI»**,
          con URL base `http://localhost:3260/api/dev/ai-mock` y una llave que
          termine en `-sin-saldo`. El preset de OpenRouter apunta al
          OpenRouter real: no lo uses. El ai-mock responde 402
          (`src/server/dev/ai-mock.ts`).
       3. Con `cerebro.estado.responder = "todas"`, manda 3 entrantes desde
          `52100007108`, **uno a la vez**: espera a que termine cada turno,
          unos 3 s, porque `AGENT_COALESCE_MS` junta los mensajes seguidos en
          un solo despacho.
       4. Resultado: 503 «la IA del cerebro falla (3 errores en 15 min)». Tras
          el primer 402 la llave queda pausada, y eso también cuenta como
          fallo.
       5. Vuelve a poner una llave buena (por ejemplo `mock-ok`), manda un
          entrante más y, con un turno bueno → 200.
    6. Para la app sin `BRAIN_DISPATCH_URL` → 200 con `"aplica": false`.
       Vuelve a ponerla y arranca.
    7. **Limpieza para Q05.** Contesta como operador, desde la bandeja, las
       conversaciones que quedaron traspasadas (`52100007101` y
       `52100007108`). Si no, Q05 cuenta de más.
  - **Evidencia**: tabla con caso, código, motivo y hora.

- [ ] **Q05** [US2] · Verificar Clientes esperando, incluido lo que **no** debe sonar. *Necesita: T08, Q02*
  - **Preparación**: `VITALES_E2E_ESPERA_MS=3000` y el cerebro falso.
  - **Casos**
    1. **Suena.** `cerebro.estado.modo = "500"` y un entrante desde `52100007103`.
       Espera a que caduque y 3 s más → `esperando` 503 con
       `sinRespuestaHumana: 1`.
    2. **Se apaga.** Abre esa conversación en la bandeja y contesta como
       operador → 200.
    3. **No suena por silencio deliberado.** Cerebro sano con
       `responder: "prueba"`: acusa los despachos reales pero no les contesta,
       igual que Nea cuando calla ante un «gracias». Manda «gracias» desde
       `52100007104` y espera 10 s → 200. El despacho quedó `entregado` y
       nadie contestó, y no debe sonar.
    4. **No suena por traspaso a propósito.** Primero
       `cerebro.estado.responder = "todas"`: con `"prueba"`, que dejó el caso
       3, no habría traspaso y el caso pasaría por la razón equivocada. Manda
       «quiero un asesor» desde `52100007105`: el cerebro falso traspasa con
       motivo `cliente`. Espera 10 s sin contestar → 200.
    5. **No suena por contacto «sin agente».** Marca el contacto
       `52100007106` como «sin agente» (027), manda un entrante y espera →
       200.
    6. **No suena por conversaciones de prueba.** Corre el Laboratorio con
       `cerebro.estado.modo = "500"` → 200. Vuelve a `"ok"` al terminar.
    7. **Despacho atascado.** `cerebro.estado.modo = "colgado"`: el cerebro
       ni siquiera acusa. Manda un entrante y espera
       `VITALES_E2E_ESPERA_MS`. Anota lo que ves: según los tiempos del
       worker, el despacho puede caducar antes de contarse como atascado.
       Cualquiera de los dos rojos sirve. Escribe cuál fue.
  - **Evidencia**: tabla con caso, código, conteos y hora.

---

## Fase 4 · US3 — El chequeo programado (P1)

**Objetivo**: `POST /api/vitales/chequeo` y el script de Coolify.
**Prueba independiente**: correr el script contra la app local con un Kuma
falso y ver *up* o *down* con el motivo correcto.

- [ ] **T09** [P] [US3] · Lectura de solo lectura del webhook del número: `src/server/whatsapp/connect.ts`. *Necesita: T01*
  - **Qué hacer**: añade y exporta
    `leerWebhookDelNumero({ wabaId, phoneNumberId, token })`. Devuelve:
    - `{ tipo: "ajeno_waba", host }` si `GET {waba}/subscribed_apps` trae un
      override ajeno. Copia **solo la detección** del override de la función
      privada `wabaOverride` (`connect.ts`, cerca de la línea 444), **sin** su
      `try/catch`: esa función se traga los errores de Meta, y aquí deben
      subir. No cambies las funciones existentes.
    - si no, `GET {phone}?fields=webhook_configuration` y:
      - `{ tipo: "propio" }` si `phone_number === webhookUrl("wa")`;
      - `{ tipo: "otro", host }` si apunta a otra URL;
      - `{ tipo: "ninguno" }` si no hay override.
    - Si Meta falla, lanza `MetaApiError` como hoy. El llamador decide.
    - Además, `leerSuscripcionCuentaDeMensajes(messagingAccountId, token): Promise<boolean>`:
      `GET {id}/subscribed_apps` trae al menos una app.
  - **Prueba** `tests/unit/vitales-webhook-numero.test.ts`, simulando
    `graphRequest`: los cuatro tipos y la cuenta de mensajes vacía o con
    datos. Las pruebas existentes de `connect.ts` siguen verdes sin tocarlas.

- [ ] **T10** [US3] · Comprobación WhatsApp: `src/server/vitales/whatsapp.ts`. *Necesita: T02, T09*
  - **Qué hacer**: `comprobarWhatsApp(org): Promise<Comprobacion>`, con nombre
    «WhatsApp» y estos pasos (lee [research.md R9](research.md#r9--whatsapp-en-el-chequeo-programado)):
    1. `getCredentialsByOrg(org.id)`. Sin credenciales → `no_aplica`.
    2. `status === "reconnect_required"` → `falla` «WhatsApp pide
       reconectar».
    3. `testConnection(...)`:
       - `invalid_token` → `falla` «token inválido»;
       - `meta_unavailable` → espera 2 s y reintenta una vez. Si persiste →
         `falla` «Meta no responde».
    4. `leerWebhookDelNumero(...)`:
       - `ajeno_waba` → `no_aplica` «la cuenta envía sus mensajes a <host>»;
       - `otro` o `ninguno` → `falla` «el número no envía sus mensajes a esta
         instancia».
    5. Con `messagingAccountId`, si `leerSuscripcionCuentaDeMensajes` da
       `false` → `falla` «la Cuenta de mensajes no tiene la app suscrita».
    6. Todo bien → `ok` «token válido y webhook de esta instancia».
    - Un `MetaApiError` inesperado → `falla` con «Meta: <mensaje corto>».
      Nunca el token.
  - **Prueba** `tests/unit/vitales-whatsapp.test.ts`, con los módulos
    simulados: cada rama, más el reintento (falla y luego bien → `ok`).

- [ ] **T11** [P] [US3] · Comprobación de tráfico: `src/server/vitales/trafico.ts`. *Necesita: T02, T04*
  - **Qué hacer**
    1. `reglaTrafico(cuenta: number, minimo: number): Comprobacion` es pura,
       con nombre «Tráfico»:
       - `minimo === 0` → `no_aplica` «comprobación apagada»;
       - `cuenta < minimo` → `falla` «N mensajes de clientes en 24 h (mínimo
         M)»;
       - si no → `ok` «N mensajes de clientes en 24 h».
    2. `comprobarTrafico(org, ahora)`: cuenta los `message` con
       `direction = 'in'`, `created_at ≥ ahora − 24 h`, unidos a
       `conversation` con `is_test = false` y `channel = 'whatsapp'`, todo con
       `scoped()`. **No** excluyas conversaciones traspasadas ni contactos
       «sin agente» (AC7). Luego llama `reglaTrafico(cuenta, minimoEntrantes())`.
  - **Prueba** `tests/unit/vitales-trafico.test.ts`, de `reglaTrafico`: 0/0,
    0/1, 1/1, 14/1 y 3/5.

- [ ] **T12** [US3] · Conversación de prueba, parte 1: preparar y limpiar (`src/server/vitales/sonda.ts`). *Necesita: T02, T04*
  - **Qué hacer** (lee [research.md R10](research.md#r10--la-conversación-de-prueba)
    y `upsertTestContact` y `olvidar` en `src/server/lab/runner.ts`)
    1. `const TELEFONO_SONDA = "5210000007100"` y
       `const TEXTO_SONDA = "Hola, ¿siguen atendiendo hoy?"`.
    2. `contactoDeSonda(orgId)`: el mismo upsert que el Laboratorio, con
       `onConflictDoNothing` sobre `[organizationId, channel, waIdentity]`,
       nombre «Chequeo vital» y `archivedAt`. Devuelve el id.
    3. `limpiarSondasAnteriores(org, contactId)`:
       - busca con `scoped()` las conversaciones `is_test = true` de ese
         contacto;
       - por cada una, manda el aviso de olvido (copia `olvidar()`) y luego
         `delete` de la conversación, que borra en cascada mensajes y
         despachos;
       - un fallo del aviso **no** detiene el borrado; se registra con
         `console.error` sin datos.
    4. `crearSonda(org)`: crea la conversación (`isTest: true`,
       `aiEnabled: true`) y el mensaje entrante, igual que `runConversation`
       en el Laboratorio, y actualiza `lastInboundAt` y `lastMessageAt`.
       Devuelve `{ conversationId, messageId, desde }`.
  - **Prueba**: unitaria solo de lo puro, si queda algo. El borrado y la
    creación los prueban Q08 y T17.
  - **No toques** `runner.ts` ni `eliminar.ts`.

- [ ] **T13** [US3] · Conversación de prueba, parte 2: el turno y su veredicto (`src/server/vitales/sonda.ts`). *Necesita: T12, T07*
  - **Qué hacer**
    1. **La regla.** `veredictoSonda(estado)` es pura. Recibe
       `{ respuesta: boolean, traspaso: boolean, despacho: "pendiente"|"en_vuelo"|"entregado"|"caducado_a_humano"|"descartado"|null, entregadoHaceMs: number|null, transcurridoMs: number, limites }`
       y devuelve `"seguir"` o una `Comprobacion` final con nombre «Prueba con
       el cerebro»:
       - respuesta o traspaso → `ok` «el cerebro contestó» o «el cerebro
         traspasó la conversación»;
       - `caducado_a_humano` → `falla` «el cerebro no aceptó el mensaje»;
       - entregado y callado al menos `sondaSilencioMs`, **antes** del
         límite → `seguir`;
       - al llegar a `sondaTimeoutMs`:
         - entregado → `falla` «recibió el mensaje y no contestó en N s»;
         - sin entregar → `falla` «el mensaje no llegó al cerebro en N s».

       Ojo con la diferencia con el Laboratorio: aquí **el silencio es una
       falla**.
    2. **La función.** `probarCerebro(org)`:
       1. Sin despacho → `no_aplica` «bandeja manual».
       2. Interruptor apagado → `falla` «el Agente está apagado», sin
          despachar.
       3. `limpiarSondasAnteriores`, luego `crearSonda`, luego
          `encolarDespacho({ organizationId, conversationId, messageIds: [messageId], inmediato: true })`,
          `iniciarWorker()` y `programarTanda(notBefore)`.
       4. Cada 500 ms lee la respuesta saliente posterior a `desde`,
          `handoffAt` y el último `dispatch.status`, como `turnoPorDespacho`.
          Llama `veredictoSonda` hasta que deje de decir `seguir`.
       5. Si el veredicto es `falla`, repite **una vez** el paso 3 completo
          (AC13). Devuelve el segundo resultado.
  - **Prueba** `tests/unit/vitales-sonda.test.ts`, de `veredictoSonda`, con
    una tabla con cada rama y los bordes: justo antes y justo en el límite.

- [ ] **T14** [US3] · Orquestador y ruta del chequeo: `src/server/vitales/chequeo.ts` y `src/app/api/vitales/chequeo/route.ts`. *Necesita: T07, T08, T09-T13 (T16 de US4 se suma cuando exista)*
  - **Qué hacer**
    1. `ejecutarChequeo(ahora = new Date()): Promise<ResultadoChequeo>`:
       - **Candado.** Si `globalThis.__voceroVitalesEnCurso` está puesto,
         lanza `ChequeoEnCursoError`. Si no, lo pone y lo quita en
         `finally`.
       - Con la organización de `organizacionVigilada()`, **en serie**:
         `probarCerebro`, `comprobarWhatsApp` y `comprobarTrafico`. Sin
         organización, esas tres son `no_aplica` «sin WhatsApp conectado».
       - Después, las señales `evaluarEntrada`, `evaluarAgente` y
         `evaluarEsperando`, convertidas a `Comprobacion`: ok → `ok`,
         `aplica: false` → `no_aplica`, si no → `falla`.
       - Si una comprobación lanza, se convierte en `falla` «no se pudo
         revisar» y las demás siguen.
       - **El resumen** (función pura `armarResumen(comprobaciones)`):
         - con todo bien, «todo bien (N comprobaciones)»;
         - si no, «Nombre: motivo», separados por « · », con un máximo de
           200 caracteres. Si se corta, termina en «…».
    2. La ruta `POST`:
       - `requireVitalesToken`;
       - `ejecutarChequeo()` → 200 con el JSON;
       - `ChequeoEnCursoError` → 409 `en_curso`;
       - cualquier otro error → 500 sin detalles.
       - Lleva `export const dynamic = "force-dynamic"` y
         `export const maxDuration = 300`.
  - **Prueba**
    - `tests/unit/vitales-chequeo.test.ts`, con los módulos simulados:
      - todo bien;
      - una falla (el resumen la nombra);
      - una comprobación que lanza;
      - sin organización → las tres comprobaciones que dependen de ella son
        `no_aplica`;
      - `no_aplica` no tumba `ok`;
      - un resumen de más de 200 caracteres se corta;
      - dos llamadas a la vez → la segunda lanza `ChequeoEnCursoError`;
      - tras un error, el candado queda libre.
    - `tests/unit/vitales-chequeo-ruta.test.ts`: 401, 409 y 200.

- [ ] **T15** [US3] · Script de la tarea y Docker: `scripts/vitales/lib.mjs`, `scripts/vitales/ejecutar.mjs` y `Dockerfile`. *Necesita: T14 (solo para probarlo en vivo; la lógica pura puede empezar con T01)*
  - **Qué hacer** (lee [research.md R13](research.md#r13--el-script-de-la-tarea-y-el-envío-a-kuma)
    y la tabla «Salida del script» del [contrato](contracts/vitales.md))
    1. En `lib.mjs`, funciones puras y exportadas:
       - `armarUrlPush(base, ok, resumen)`: usa `new URL(base)` y
         `searchParams.set` para `status`, `msg` y `ping`. Corta `msg` a 200
         caracteres.
       - `lineas(resultado)`: una línea por comprobación con `✓`, `✗` o `–`.
       - `codigoDeSalida(resultado, envioOk)`.
       - `hostDe(url)`.
    2. `ejecutar.mjs`:
       - lee `VITALES_TOKEN`, `VITALES_PUSH_URL` y `PORT`;
       - hace el `POST` a `http://127.0.0.1:${PORT ?? 3000}/api/vitales/chequeo`
         con `AbortSignal.timeout(360_000)`;
       - imprime las líneas;
       - si hay URL de *Push*, la envía con `AbortSignal.timeout(10_000)` y
         un reintento;
       - sale con `process.exit(codigo)`.
       - Debe cubrir todas las filas de la tabla del contrato.
       - **Nunca** imprime la URL de *Push* completa: solo `hostDe(url)`.
    3. En el `Dockerfile`, junto a la línea de `copias` (línea 85):
       `COPY --chown=vocero:vocero scripts/vitales/ ./vitales/`.
  - **Prueba** `tests/unit/vitales-script.test.ts`, importando
    `../../scripts/vitales/lib.mjs` como `copias-retencion.test.ts`:
    - reemplaza `status` y `msg` que ya venían en la URL;
    - codifica tildes y « · »;
    - corta a 200;
    - los símbolos de cada estado;
    - cada código de salida del contrato;
    - `hostDe` no deja pasar la ruta ni la query.

- [ ] **Q06** [US3] · Verificar la comprobación WhatsApp. *Necesita: T10, Q02*
  - Usa la ruta del chequeo (`curl -X POST -H "Authorization: Bearer $T" localhost:3260/api/vitales/chequeo | jq`)
    y mira solo la línea «WhatsApp».
  - **Casos**
    1. Organización recién conectada al wa-mock → `ok`.
    2. **Reconexión pedida.** No se puede guardar un token `…-invalid`:
       Ajustes → WhatsApp lo rechaza con 422. Esa rama la cubre la prueba
       unitaria de T10. En su lugar, por SQL:
       `update meta_credentials set status = 'reconnect_required';` →
       `falla` «WhatsApp pide reconectar». Vuelve a `'connected'`.
    3. **Número sin webhook.** El mock hace un *handshake* real con la URL que
       le pongas, así que una URL inventada se rechaza (error 2200). Usa una
       de estas dos:
       - **3a.** `POST /api/dev/wa-mock/graph/PN-071-1` con
         `{"webhook_configuration":{"override_callback_uri":""}}` → el número
         queda sin override → `falla` «el número no envía sus mensajes a
         esta instancia».
       - **3b.** Levanta un servidor de eco que devuelva `hub.challenge`:
         ``node -e 'require("http").createServer((q,r)=>r.end(new URL(q.url,"http://x").searchParams.get("hub.challenge")??"ok")).listen(3298)'``.
         Pon el override en `http://127.0.0.1:3298/x` → la misma `falla`.
       - Comprueba con `GET /api/dev/wa-mock/webhooks` y luego vuelve a
         guardar la conexión en Ajustes → WhatsApp.
    4. **Override ajeno en la cuenta.** Con el servidor de eco,
       `POST /api/dev/wa-mock/graph/<WABA>/subscribed_apps` con
       `{"override_callback_uri":"http://127.0.0.1:3298/agencia","verify_token":"x"}`
       → `no_aplica` «la cuenta envía sus mensajes a 127.0.0.1:3298». El id de
       la WABA está en `GET /api/dev/wa-mock/webhooks`. Después, vuelve a
       guardar la conexión.
    5. Revisa la salida completa: no aparece el token en ninguna parte.
  - **Evidencia**: JSON de cada caso, solo la línea «WhatsApp».

- [ ] **Q07** [US3] · Verificar el tráfico. *Necesita: T11, Q02*
  - **Casos**
    1. Base sin entrantes en 24 h → `falla` «0 mensajes… (mínimo 1)».
    2. Manda un entrante desde `52100007107` → `ok` «1 mensaje…».
    3. Traspasa esa conversación a mano y manda otro entrante → la cuenta
       sube a 2. Un traspaso no excluye.
    4. Corre el Laboratorio → la cuenta **no** sube.
    5. Con `VITALES_MIN_ENTRANTES_24H=0` y la app reiniciada → `no_aplica`.
  - **Evidencia**: la línea «Tráfico» de cada caso.

- [ ] **Q08** [US3] · Verificar la conversación de prueba y el aislamiento. *Necesita: T13, T14, Q04*
  - **Preparación**: `VITALES_E2E_SONDA_MS=8000` y el cerebro falso.
  - **Casos**
    1. **Contesta.** `responder: "prueba"` → «Prueba con el cerebro» `ok`
       «el cerebro contestó».
    2. **Rechaza.** `cerebro.estado.modo = "500"` → `falla` «el cerebro no
       aceptó el mensaje». En `cerebro.estado.recibidos` hay despachos de
       **dos** conversaciones de prueba distintas: la prueba y su reintento.
       Cada una tiene sus 3 intentos de entrega.
    3. **Calla.** `cerebro.estado.modo = "ok"` y
       `cerebro.estado.responder = "ninguna"` → `falla` «recibió el mensaje y
       no contestó en 8 s».
    4. **Nunca recibe.** `cerebro.estado.modo = "colgado"` → `falla` «el
       mensaje no llegó…». Según los tiempos del worker, también puede salir
       «no aceptó». Anota cuál fue.
    5. **Interruptor apagado** → `falla` «el Agente está apagado», sin
       despacho nuevo en `cerebro.estado.recibidos`.
    6. **Sin `BRAIN_DISPATCH_URL`** → `no_aplica`.
  - **Aislamiento (AC10).** Después de los casos:
    - `GET /api/dev/wa-mock/outbox` no tiene **ningún** envío al
      `5210000007100` **ni** al `520000007100`: al enviar, el prefijo 521 se
      normaliza a 52 (`src/lib/meta/client.ts`);
    - en la bandeja no aparece «Chequeo vital»;
    - Resultados no cambió (compara con una captura previa);
    - por SQL, hay **una sola** conversación `is_test` del contacto
      `5210000007100`;
    - el cerebro falso recibió un aviso `conversation.deleted` por cada
      conversación anterior.
  - **Evidencia**: tabla de casos, captura de la bandeja, la consulta SQL y
    su resultado.

- [ ] **Q09** [US3] · Verificar el orquestador y el candado. *Necesita: T14, Q06, Q07, Q08*
  1. Con todo sano → `ok: true` y `resumen` «todo bien (6 comprobaciones)».
  2. Lanza **dos** `POST` a la vez (`curl … & curl …`) → uno 200 y el otro
     409 `en_curso`. El cerebro falso recibió **un** despacho de prueba.
  3. Justo después, un tercer `POST` → 200: el candado se liberó.
  4. Con todo sano, `fin − inicio` es menor que 1 minuto.
  - **Evidencia**: las tres salidas y el conteo de despachos del cerebro
    falso.

- [ ] **Q10** [US3] · Verificar el script y la imagen Docker. *Necesita: T15, Q09*
  - Kuma falso de [quickstart.md §4](quickstart.md#4-el-chequeo-programado-a-mano).
  - **Casos**: por cada uno, anota lo impreso, la URL que recibió el Kuma
    falso (sin el token del *Push*) y `$?`.
    1. Todo bien → `status=up`, salida 0.
    2. Cerebro callado → `status=down&msg=Prueba+con+el+cerebro…`, salida 1.
    3. Sin `VITALES_PUSH_URL` → imprime y no envía. Salida 0 o 1 según el
       resultado.
    4. Sin `VITALES_TOKEN` → «no configurado», salida 1.
    5. App detenida → `down` «Vocero no responde al chequeo», salida 1.
    6. Kuma falso detenido → «No se pudo avisar a Kuma (127.0.0.1:3299)»,
       salida 1, y termina en menos de 30 s.
    7. Con un chequeo en curso (lanza dos) → «Ya hay un chequeo en curso»,
       salida 1.
  - **Imagen**: la copia está en la etapa `coolify` del Dockerfile, que es
    la que usa Coolify. `docker build --target coolify -t vocero-071 .` y
    luego
    `docker run --rm --entrypoint ls vocero-071 -l /app/vitales` → aparecen
    `ejecutar.mjs` y `lib.mjs`, con dueño `vocero`.

---

## Fase 5 · US4 — Entrada atascada (P2)

**Objetivo**: la señal `entrada`. **Prueba independiente**: un evento de
webhook agotado pone la señal en 503, y al reintentarlo vuelve a 200.

- [ ] **T16** [P] [US4] · Señal Entrada: `src/server/vitales/entrada.ts`. *Necesita: T04, T05*
  - **Qué hacer** (lee [research.md R5](research.md#r5--entrada))
    1. **La regla.** `reglaEntrada({ hayOrganizacion, agotados24h, pendientesViejos })`
       es pura.
       - Sin organización → `aplica: false`.
       - Rojo si alguno es mayor que 0. El motivo dice, por ejemplo, «1
         evento de WhatsApp sin procesar (24 h) · 2 esperando hace más de 15
         min».
    2. **La lectura.** `evaluarEntrada(ahora)`, con la organización de
       `organizacionVigilada()` y `scoped()` sobre `schema.webhookEvent`:
       - `status = 'agotado' AND updated_at ≥ ahora − 24 h`;
       - `status IN ('pendiente','en_proceso') AND created_at ≤ ahora − 15 min`.
    3. Reemplaza el evaluador provisional de `entrada` en la ruta y súmalo al
       orquestador de T14, si T14 ya está.
  - **Prueba** `tests/unit/vitales-entrada.test.ts`, de `reglaEntrada`: cada
    conteo, los dos, cero y el singular y plural del motivo.

- [ ] **Q11** [US4] · Verificar la señal Entrada. *Necesita: T16, Q02*
  1. Provoca un evento agotado. Necesitas `WEBHOOK_RETRY_FAST=1` en el
     entorno, que ya está en [quickstart.md §1](quickstart.md#1-entorno-local).
     Sin él, agotar un evento tarda unas 7 horas.
     1. `curl -X POST localhost:3260/api/dev/webhook-fallo -H 'content-type: application/json' -d '{"veces":6}'`
     2. Manda un entrante por el wa-mock desde `52100007109`.
     3. Espera unos segundos a que agote los reintentos → `entrada` 503 con
        `agotados24h: 1`.
  2. Ajustes → WhatsApp → Reintentar, ya sin el fallo inyectado → 200.
  3. Provoca otro agotado y muévelo al pasado por SQL:
     `update webhook_event set updated_at = now() - interval '25 hours' where status = 'agotado';`
     → 200. Un agotado viejo ya no colorea (AC3). En Ajustes → WhatsApp sigue
     visible.
  - **Evidencia**: las salidas y la captura de Ajustes.

---

## Fase 6 · Arnés E2E y documentación (transversal)

- [ ] **T17** · Arnés E2E: `scripts/e2e-vitales.mjs`, `tests/e2e/us-vitales.md` y `package.json`. *Necesita: T07, T08, T14, T15, T16*
  - **Qué hacer**: un guion con la forma de `scripts/e2e-despacho.mjs`:
    `ok(nombre, cond)`, el cerebro falso, el contador de fallos y salida
    con 1 si algo falla. Usa `VITALES_E2E_ESPERA_MS=3000` y
    `VITALES_E2E_SONDA_MS=8000`. Los checks, en este orden:
    1. 401 sin llave, 404 con una señal desconocida y `features.vitales`.
    2. Todo sano → tres señales en 200.
    3. Interruptor apagado → `agente` 503. Se vuelve a encender.
    4. `cerebro.estado.modo = "500"` y un entrante → `agente` 503, y tras
       la espera `esperando` 503. Un operador contesta → `esperando` 200.
       Vuelve a `"ok"`.
    5. «quiero un asesor» → traspaso a propósito → `esperando` sigue en 200.
    6. Un evento de webhook agotado → `entrada` 503. Se reintenta → 200.
    7. `POST /api/vitales/chequeo` con el cerebro contestando → `ok: true`.
       Con `responder: "ninguna"` → la falla de la prueba en el resumen.
    8. Dos `POST` a la vez → un 409.
    9. Cero envíos al `5210000007100` y al `520000007100` en el outbox del
       wa-mock, y una sola conversación de prueba viva.
    - **Si el guion borra el outbox** (`DELETE /api/dev/wa-mock/outbox`),
      que vuelva a guardar la conexión justo después: el borrado limpia
      también el webhook del número, y la comprobación WhatsApp fallaría.
    - El guion hace su propio registro solo si la base está vacía. Si no,
      inicia sesión con la cuenta existente: el registro se cierra tras la
      primera organización.
    10. `node scripts/vitales/ejecutar.mjs`, con un Kuma falso levantado
        dentro del guion → recibe `status=up` o `down` según el caso.
    - Al final deja el interruptor **apagado**, como piden los demás
      guiones.
    - En `package.json`:
      `"test:e2e:vitales": "node --env-file=.env scripts/e2e-vitales.mjs"`.
    - En `tests/e2e/us-vitales.md`, los mismos pasos en palabras, como los
      demás `us-*.md`.
  - **Hecho cuando**: corre en verde **dos veces seguidas sobre la misma
    base**, porque el arnés debe poder repetirse.

- [ ] **T18** [P] · Documentación de operación: `docs/chequeo-vital.md` y enlaces. *Necesita: T15 (el comando exacto)*
  - **Qué hacer**: una guía para quien opera, sin código, con estas
    secciones:
    1. Qué vigila cada monitor: copia la tabla de señales de la spec.
    2. Variables por instancia, y cómo generar y rotar `VITALES_TOKEN`
       (cambiarlo en Coolify **y** en los monitores de Kuma).
    3. Los cinco monitores de Kuma con su configuración exacta:
       - tipo;
       - URL pública;
       - cabecera `{"Authorization": "Bearer …"}` en «Headers»;
       - intervalo de 60 s para Alcanzable y 120 s para las señales;
       - 2 reintentos;
       - *Push* con latido de 9 h (32400 s);
       - nombres «Instancia · Señal»;
       - Telegram sí o no.
    4. La tarea programada de Coolify:
       - contenedor `app`;
       - comando `su-exec vocero node /app/vitales/ejecutar.mjs`;
       - cron `0 4,12,18,22 * * *` en UTC, o `0 7,13,17,23 * * *` en Bogotá;
       - timeout de 600 s.
    5. Qué hacer cuando suena cada monitor: el primer paso y dónde mirar.
    6. Pausar un monitor cuando el Agente se apaga a propósito (D10).
    7. El hueco aceptado: si cae el servidor de Coolify (D8).
    - **Enlaces**:
      - en `docs/coolify-self-hosting.md`, un párrafo que enlace la guía;
      - en `specs/README.md`, la fila de la 071;
      - en `CHANGELOG.md`, la entrada de la 071 en «Sin publicar».

- [ ] **Q12** · Verificación final local y revisión de la guía. *Necesita: T17, T18, Q04-Q11*
  1. `pnpm typecheck && pnpm lint && pnpm build && pnpm test` → verde. Pega
     el resumen de cada uno.
  2. `pnpm test:e2e:vitales` dos veces seguidas → verde las dos.
  3. El guion de despacho (`scripts/e2e-despacho.mjs`) y el del Laboratorio
     siguen verdes: no rompimos el proxy ni el despacho.
  4. **Revisión en frío de `docs/chequeo-vital.md`.** La hace un QA que no la
     escribió: sigue los pasos con un Kuma local de pruebas
     (`docker run -p 3001:3001 louislam/uptime-kuma:1`) contra la app local.
     Anota cada paso ambiguo como comentario en el PR.

---

## Fase 7 · En vivo: Staging, luego Oral 10 (US1 a US4)

- [ ] **O04** · Desplegar en Staging y configurar. *Necesita: Q12, O03*
  1. Variables de runtime en Staging: `VITALES_TOKEN` (generado) y
     `VITALES_PUSH_URL` (del monitor *Push* nuevo).
  2. Desplegar la rama `071-chequeo-vital` en Staging. Confirmar el commit
     en `/api/health` (`commitVerified: true`).
  3. Crear la tarea programada y los cuatro monitores nuevos de Staging,
     según `docs/chequeo-vital.md`, sin Telegram.

- [ ] **Q13** · Verificación en vivo en Staging. *Necesita: O04*
  1. Corre la tarea a mano desde Coolify. En el historial: salida 0 y las
     líneas ✓. En Kuma: «Staging · Chequeo programado» *up*.
  2. **Nea acepta la prueba.** La línea «Prueba con el cerebro» es `ok`. Si
     falla con «no contestó», revisa con quien opere Nea si
     `ALLOWED_WA_IDS` excluye el `5210000007100` (supuesto de la spec), y
     anótalo.
  3. En la bandeja de Staging no aparece «Chequeo vital». El outbox real no
     aplica: es Staging con su número de pruebas. Confirma con quien opera
     que no salió ningún WhatsApp hacia `5210000007100`.
  4. Apaga el Agente en Staging → «Staging · Agente» rojo en **5 minutos o
     menos** (SC-002). Enciéndelo → verde.
  5. Corre la tarea dos veces seguidas desde Coolify: la segunda dice «en
     curso» o corre después, nunca dos pruebas a la vez.
  6. Espera a la siguiente hora programada (07, 13, 17 o 23). Llega el
     *Push* antes de 5 minutos (SC-003).
  - **Evidencia**: capturas de Coolify y Kuma, con hora, en
    `seguimiento-oral-10.md`, sección «Staging».

- [ ] **O05** · Llevarlo a Oral 10. *Necesita: Q13 y la aprobación del dueño para el merge*
  1. Merge de `071-chequeo-vital` a `codex/coolify-deploy`.
  2. **Antes de desplegar**, ejecuta la copia de PostgreSQL de Oral 10 a
     demanda (tarea `gydyauiw45koteovgk78he22`, como pide 067).
  3. Variables de runtime de Oral 10 y despliegue manual. Confirmar el
     commit en `/api/health`.
  4. Tarea programada y los cuatro monitores, **con Telegram**.

- [ ] **Q14** · El primer día de Oral 10. *Necesita: O05*
  - Las cuatro ejecuciones del día (07, 13, 17 y 23 h) llegan a Kuma *up*.
  - Las tres señales en verde durante el día.
  - Por cada aviso: hora, monitor, motivo, si fue real y qué se hizo.
  - **Evidencia**: tabla del día en `seguimiento-oral-10.md`.

- [ ] **Q15** · Una semana mirando falsas alarmas (SC-004). *Necesita: Q14*
  - Durante 7 días, registra en `seguimiento-oral-10.md` cada aviso de Kuma
    con: hora, monitor, motivo, ¿real o falso?, causa.
  - Cada **falsa alarma** abre una tarea nueva con lo observado, con la
    etiqueta `071-bug`. La 071 no se da por cerrada con una falsa alarma sin
    resolver.
  - Al terminar, resume: avisos reales, avisos falsos y tiempo medio hasta
    el aviso.

- [ ] **O06** · Tejas Trading. *Necesita: Q15*
  - Lo mismo que O05 en Tejas.
  - Si Tejas no tiene cerebro, Agente y Clientes esperando dicen «no
    aplica»: no crees esos monitores (D10).
  - Si su tráfico es bajo, considera `VITALES_MIN_ENTRANTES_24H=0`.
  - Lo verifica un QA repitiendo Q14 por un día.

---

## Dependencias

```
Fase 0:  T01 ─┬─ Q01        O01 (independiente: empieza ya)
              │
Fase 1:  T02 ─┼─ T03 ─ T04 ─ T05 ──▶ Q02
              │
Fase 2 (US1, sin código):  O01 ─▶ O02 ─▶ O03 ─▶ Q03        ← puede terminar antes que la Fase 1
              │
Fase 3 (US2): T06 ─▶ T07 ─▶ Q04
              T08 ─────────▶ Q05
              │
Fase 4 (US3): T09 ─▶ T10 ─▶ Q06
              T11 ─────────▶ Q07
              T12 ─▶ T13 ──┐
              T07, T08 ────┴─▶ T14 ─▶ Q08 ─▶ Q09 ─▶ T15 ─▶ Q10
              │
Fase 5 (US4): T16 ─▶ Q11     (puede ir en paralelo con las fases 3 y 4)
              │
Fase 6:  T17, T18 ─▶ Q12
              │
Fase 7:  O04 ─▶ Q13 ─▶ O05 ─▶ Q14 ─▶ Q15 ─▶ O06
```

**Orden de las historias.** US1 no depende de nada del código. US2 y US4 solo
dependen de la fase 1. US3 depende de US2, porque el orquestador lee sus
señales y la prueba usa el estado del interruptor.

## Trabajo en paralelo, con tres devs y dos QA

| Momento | Dev A | Dev B | Dev C | QA 1 | QA 2 / Ops |
|---|---|---|---|---|---|
| Día 1 | T01 → T02 | T03 | T04 → T05 | Q01 | O01 → O02 |
| Día 2 | T06 → T07 | T08 | T16 | Q02 | O03 → Q03 |
| Día 3 | T09 → T10 | T11 → T12 | T15, solo `lib.mjs` | Q04, Q05 | Q11 |
| Día 4 | T13 | T14 | T15, el resto → T18 | Q06, Q07 | Q08 |
| Día 5 | T17 (con QA 1) | correcciones | correcciones | Q09, Q10 | Q12 |
| Después | — | — | — | Q13 → Q14 → Q15 | O04 → O05 → O06 |

## Estrategia de entrega

1. **Primero lo que no necesita código (US1).** Con O01–O03 y Q03, el dueño
   ya recibe un Telegram si cualquier instancia se cae, y Kuma deja de
   compartir servidor con las apps. Esto se puede hacer **hoy**.
2. **Luego US2**, la segunda preocupación del dueño: con T06–T08 desplegados,
   y antes del chequeo programado, Agente y Clientes esperando ya protegen el
   día a día. Se puede desplegar a Staging como entrega intermedia si conviene.
3. **US3 y US4 completan** la 071. El hito final es Q15: una semana sin
   falsas alarmas.

## Formato

Cada tarea lleva casilla, id (`T`, `Q` u `O` con número), marca [P] si
aplica, historia [USn] en las fases de historia, y los archivos que toca o el
lugar donde se verifica.

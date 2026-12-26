# Tareas 072 — Robustez e higiene de pruebas tras la 070

[Spec](spec.md) · [Plan, firmas y contratos](plan.md)

> **Estado (20 de diciembre de 2026): Tramo A construido y verificado; Tramo B sin construir.**
> T01–T16 y Q01–Q06 están hechas en la rama `072-robustez-post-070`. Falta
> **O01** (unir, subir y desplegar en Oral 10), que espera la aprobación del
> dueño. El **Tramo B** (T17–T31, Q07–Q13) va después del piloto; sus tareas
> se revisan contra el código cuando se tomen. La numeración cambió respecto
> del 5 de diciembre: ver [Renumeración](#renumeración).
>
> **Cómo se verificó el Tramo A** (un agente que no escribió el código, sobre
> base nueva): puerta completa en verde con 180 archivos y 2 244 pruebas;
> `e2e-recordatorios` 438/438, `e2e-meta-lenta` 14/14 y `e2e-panel-contacto`
> 17/17; la trazabilidad de Q06 sin faltantes. Ese agente vio fallar M3.4 en
> dos de tres arranques en frío; con el paso previo de abajo, `e2e-meta-lenta`
> da 15/15 en dos arranques en frío seguidos. Además, dos mutaciones: sin el
> límite por defecto de `graphRequest`, `e2e-meta-lenta` cae en M3.1, M3.2 y
> M3.3; sin el arreglo del panel, `e2e-panel-contacto` cae en P1.1, P1.2, P1.3
> y P2.1. Las comprobaciones nuevas sí pueden fallar.
>
> **Lo que se corrigió al construir**, fuera de las tareas:
> - `e2e-recordatorios`: `verRecordatorios` navega antes de escuchar la
>   lectura de la cita (fallaba una de cada varias corridas con «No resource
>   with given identifier found»).
> - `e2e-meta-lenta`: devuelve el hilo a la IA si una corrida anterior lo dejó
>   tomado, y llama una vez a «escribiendo…» con Meta respondiendo antes de
>   medir M3.4 (en frío, la compilación de la ruta hacía fallar la medición).
> - Una corrida completa de las pruebas unitarias falló una vez en un solo
>   caso, bajo carga, sin que se capturara cuál; no se repitió en más de 15
>   corridas. Queda anotado como no explicado.
>
> **Para quien tome el Tramo B:** en el ritual, algunos casos son de no
> regresión y ya pasan antes de escribir el código (no es un error). Y P1.4
> abre el segundo trato con el teclado detrás del cajón abierto: al añadir la
> trampa de foco (T29, T30) habrá que cambiar la sección 5 de
> `e2e-panel-contacto.mjs`.

## Cómo leer esta lista

- **T·· = desarrollo. Q·· = verificación. O·· = operación.** Cada `T` está
  cubierta por una `Q`. Quien hace una `T` no marca su `Q`.
- **«Necesita»**: lo que debe estar hecho antes de empezar (las `T`, con su
  `Q` en verde cuando se dice `Q··`). No hay ciclos.
- **[P]**: se puede hacer a la vez que las demás [P] de su fase. Dos tareas
  [P] nunca tocan el mismo archivo.
- **Entre corchetes**, los criterios de la [spec](spec.md#historias-y-criterios)
  que la tarea sirve (`M3.5`, `P1.1`…).
- **Dónde se trabaja**: en la rama `072-robustez-post-070`, en este
  repositorio. Sin ramas por tarea, sin PR, **sin `push`**.
- **Ritual de cada `T`**:
  1. Si la tarea es de código puro, escribe primero la prueba y córrela: debe
     fallar. Guarda esa salida.
  2. Escribe el código hasta que la prueba pase.
  3. `pnpm typecheck && pnpm lint && pnpm test` en verde.
  4. **Un commit** con el mensaje exacto de la tarea, en español, que termina
     con una línea en blanco y
     `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Solo los
     archivos que la tarea nombra (`git add <archivos>`, nunca `git add -A`).
  5. Si la tarea no se pudo cerrar, no hagas commit: deja escrito qué falló.
- **Ritual de cada `Q`**: corre los comandos en orden. Cada uno dice qué debe
  salir. Si algo sale distinto, la `Q` está en rojo: anota el comando y su
  salida, y la `T` vuelve a quien la hizo. Ninguna `Q` pide mirar la pantalla.
- **Un archivo de pruebas suelto**: `pnpm test tests/unit/<archivo>.test.ts`,
  **sin `--`** (con `--`, pnpm le pasa todo a vitest y corre la suite entera).
- **Un guion E2E que falla en el inicio de sesión con 429** chocó con el
  límite de inicios (10 cada 10 minutos por IP), que vive en memoria.
  Reinicia la app (Q01, pasos 7 y 9) y vuelve a correrlo.
- **`pnpm build` y `next dev` comparten `.next/`.** Corre `pnpm build` con la
  app parada.

### Reglas para todas las tareas

1. **No inventes firmas.** Nombres, tipos, textos y constantes están en el
   [plan](plan.md). Si una tarea dice «plan § 3.5», cópialo de ahí.
2. **Anclas, no números de línea.** El código se señala por el nombre de la
   función o por una línea citada. Busca con `grep -n`.
3. **Las pruebas unitarias no usan Postgres.** Simulan módulos con `vi.mock`
   por su alias (`vi.mock("@/lib/meta/client")`, no `"./client"`).
4. **Sin variables de entorno nuevas** y sin tocar `src/lib/env.ts`.
5. **No se aflojan pruebas.** Solo cambian las pruebas existentes que la
   tarea nombra, y la tarea dice por qué.
6. **Secretos**: nunca imprimas valores de `.env` ni de `.env.e2e-072`. Los
   archivos `.env*`, `scratch/` y `.dev-media/` están en `.gitignore`: nunca
   los añadas a un commit.
7. **Textos en pantalla**: español, de «tú», tal como los da el plan.

## Entorno de pruebas

Comprobado el 19 de diciembre de 2026 en esta máquina:

- Postgres 16 de Homebrew en `127.0.0.1:5432`, con los datos en
  `tmp/vocero-postgres` (ignorado por git). Comprobación:
  `pg_isready -h 127.0.0.1 -p 5432` → `accepting connections`. Si no
  responde: `pg_ctl -D tmp/vocero-postgres -l tmp/vocero-postgres.log start`.
- El `.env` del repositorio trae un `DATABASE_URL` local con permiso para
  crear roles. Q01 lo usa **solo en memoria** para crear el rol
  `vocero_e2e_072` (con `CREATEDB` y clave nueva) y la base
  `vocero_072_e2e`. `.env.e2e-072` no copia ningún valor de `.env`.
- App en `http://localhost:3260`. `BRAIN_DISPATCH_URL` apunta a
  `127.0.0.1:3261`; ningún guion del Tramo A levanta ahí el cerebro falso.
- Chromium de Playwright ya descargado:
  `PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell`.
- Los `pnpm test:e2e:*` usan `.env`. En la 072, los guiones se corren con
  `node --env-file=.env.e2e-072 scripts/<guion>.mjs`.

Líneas base del 19 de diciembre (sin la 072, base nueva salvo donde se dice):

| Guion | Resultado |
|---|---|
| `e2e-recordatorios.mjs` | **419/419**, salida 0, unos 4 minutos (dos veces: con las credenciales de `.env` y con el rol `vocero_e2e_072`) |
| `e2e-resultados.mjs` (base propia) | 68/71, salida 1: el aviso de fuera de horario en el traspaso, el envío por el hilo 7 sin tomarlo (403) y su consecuencia en «mensajes que no llegaron» |
| `e2e-resultados.mjs` (tras `e2e-recordatorios.mjs`) | 67/71: lo anterior y la cobertura de ficha (+13 en vez de +9) |
| `e2e-roles-sedes-unica.mjs` (base `_pruebas` propia) | salida 1: el `deepEqual` del outbox lleva un aviso de fuera de horario de más |
| Gate (`pnpm typecheck && pnpm lint && pnpm build && pnpm test`) | verde, 172 archivos y 2 196 pruebas |

## Orden y paralelismo

```text
Tramo A
Q01 ─┬─ T01 ─┬─ T02 [P] ─┐
     │       ├─ T03 [P] ─┼─ T06 ─┐
     │       ├─ T04 [P] ─┤       ├─ Q02 ─┐
     │       └─ T05 [P] ─┴───────┘       │
     ├─ T07 [P] ─────────┬─ T08 (T04) ───┼─ Q03 ─┐
     │                   └─ T09 (T01,T05)┘       │
     ├─ T10 [P] ─┬─ T11 [P] ─┐                   ├─ T16 ─ Q06 ─ O01 (dueño)
     │           └─ T12 [P] ─┴─ T13 ─ T14 ─ Q04 ─┤
     └─ T15 [P] ─ Q05 ───────────────────────────┘
```

- **Tras Q01, a la vez:** T01, T07, T10, T15 (archivos distintos).
- **Tras T01, a la vez:** T02, T03, T04, T05.
- **Tras T10, a la vez:** T11, T12.
- **T08, T09 y T13** escriben guiones distintos y pueden ir a la vez cuando
  tengan lo que necesitan.
- **Las Q con guiones E2E (Q01, Q03, Q04, Q06) no van a la vez**: comparten
  puerto 3260 y base.

Tramo B: ver [su orden](#orden-del-tramo-b).

## Renumeración

| Diseño del 5 de diciembre | Ahora | Nota |
|---|---|---|
| Q01 | Q01 | Rol propio de Postgres; sin pasos manuales |
| T01 (wa-mock lento) | T07 | Con `colgadas`, sin token «-lento» |
| T02 (`graphRequest`) | T01 | Conserva `timeoutMs` |
| T03 (demás llamadas y mensaje de la bandeja) | T02, T03, T04 | Partida en tres; añade `verify` de Instagram |
| T04 (cortacircuito) | T05 | |
| — | T06 | Nueva: la prueba que vigila los `fetch(` |
| T05 (guion Meta lenta) | T08 | Sin `package.json` (va en T16) |
| T06 (sección del guion de recordatorios) | T09 | También mover |
| T07 (ficha del contacto a la vista) | T10, T11, T12 | `key` + ficha `null`; sin gancho nuevo |
| T08 (notas que no se guardaron) | — | Ya hecho por `c94ac3a`; queda la comprobación en T13 |
| T10 (guion del panel) | T13, T14 | Panel y cajón por separado |
| T17 (C1) | T15 | |
| T18 (documentación) | T16 y T31 | Una por tramo |
| Q02 | Q02 | |
| Q03 | Q03 | Ya no necesita el corredor |
| Q04 | Q04 | |
| Q08 (C1) | Q05 | |
| Q09 (final) | Q06 y Q13 | Una por tramo |
| Q10 (primer día en Oral 10) | — | Se funde en O01, sin pasos manuales |
| T12 (organización sin caché) | T17 | |
| T11 (ayuda de base y cuenta) | T18 | |
| T13 (los guiones usan la ayuda) | T19, T20, T21, T22 | Partida en cuatro |
| T14 (horario abierto) | T23, T24 | Más la cobertura de ficha; solo el hilo 7 |
| T15 (corredor) | T25, T26 | |
| T16 (comprobaciones que no podían fallar) | T27, T28 | |
| T09 (trampa de foco) | T29, T30 | Pasa al Tramo B |
| Q05 (foco) | Q12 | |
| Q06 (`resultados` a cualquier hora) | Q09 | |
| Q07 (cualquier orden) | Q10 y Q13 | |

## Trazabilidad del Tramo A

Cada criterio de la [spec](spec.md#tramo-a--antes-del-piloto) y lo que lo
demuestra. Las comprobaciones E2E se buscan por su etiqueta: cada `ok(` del
guion empieza con el identificador del criterio. Q06, paso 6, comprueba que
todas existen.

| Historia | Criterio | Prueba unitaria (archivo · caso) | Guion E2E (archivo · etiqueta) | Tarea |
|---|---|---|---|---|
| M1 | M1.1 | — | `scripts/e2e-recordatorios.mjs` · «M1.1 …» | T09 |
| M1 | M1.2 | `tests/unit/recordatorios-dialogo.test.ts` · «070 A03 textoSinAviso» (existente: el texto de `incierto`) | `scripts/e2e-recordatorios.mjs` · «M1.2 …» | T09 |
| M1 | M1.3 | — | `scripts/e2e-recordatorios.mjs` · «M1.3 …» | T09 |
| M1 | M1.4 | — | `scripts/e2e-recordatorios.mjs` · «M1.4 …» | T09 |
| M2 | M2.1 | `tests/unit/recordatorios-fallos.test.ts` (existente: `meta_unavailable` ⇒ `incierto`) | `scripts/e2e-recordatorios.mjs` · «M2.1 …» | T09 |
| M2 | M2.2 | `tests/unit/recordatorios-barrido.test.ts` · «072 tras un `incierto` por meta_unavailable…» y «072 un `incierto` por otro motivo no corta» | `scripts/e2e-recordatorios.mjs` · «M2.2 …» | T05, T09 |
| M2 | M2.3 | — | `scripts/e2e-recordatorios.mjs` · «M2.3 …» | T09 |
| M2 | M2.4 | — | `scripts/e2e-recordatorios.mjs` · «M2.4 …» | T09 |
| M2 | M2.5 | — | `scripts/e2e-recordatorios.mjs` · «M2.5 …» | T09 |
| M2 | M2.6 | `tests/unit/recordatorios-barrido.test.ts` · «072 el lease es al menos 10 veces el límite de Meta» | — | T05 |
| M3 | M3.1 | `tests/unit/meta-tiempo-bandeja.test.ts` · «072 callGraphSend: tiempo agotado …» | `scripts/e2e-meta-lenta.mjs` · «M3.1 …» | T04, T08 |
| M3 | M3.2 | — | `scripts/e2e-meta-lenta.mjs` · «M3.2 …» (dos) | T08 |
| M3 | M3.3 | — | `scripts/e2e-meta-lenta.mjs` · «M3.3 …» | T08 |
| M3 | M3.4 | `tests/unit/meta-tiempo-bandeja.test.ts` · «072 /api/bot/typing …» (dos) | `scripts/e2e-meta-lenta.mjs` · «M3.4 …» | T04, T08 |
| M3 | M3.5 | `tests/unit/graph-timeout.test.ts` · «072 sin timeoutMs, el límite es META_TIEMPO_LIMITE_MS» · `tests/unit/meta-tiempo-adjuntos.test.ts` · `tests/unit/meta-tiempo-instagram.test.ts` · `tests/unit/meta-sin-cuelgues.test.ts` | — | T01, T02, T03, T06 |
| M3 | M3.6 | `tests/unit/graph-timeout.test.ts` · casos «072 …» de tiempo agotado, red y `esTiempoAgotado` | — | T01 |
| P1 | P1.1 | `tests/unit/ficha-estado.test.ts` · «072 FichaPanel cargando …» · `tests/unit/ficha-panel-contacto.test.ts` | `scripts/e2e-panel-contacto.mjs` · «P1.1 …» | T10, T11, T13 |
| P1 | P1.2 | — | `scripts/e2e-panel-contacto.mjs` · «P1.2 …» | T13 |
| P1 | P1.3 | — | `scripts/e2e-panel-contacto.mjs` · «P1.3 …» | T13 |
| P1 | P1.4 | `tests/unit/ficha-cajon-trato.test.ts` | `scripts/e2e-panel-contacto.mjs` · «P1.4 …» | T12, T14 |
| P2 | P2.1 | `tests/unit/ficha-estado.test.ts` · «072 FichaPanel fallo …» | `scripts/e2e-panel-contacto.mjs` · «P2.1 …» (panel y cajón) | T10, T13, T14 |
| P2 | P2.2 | — | `scripts/e2e-panel-contacto.mjs` · «P2.2 …» (dos) | T13 |
| C1 | C1.1 | `tests/unit/agenda-context.test.ts` · «072 — si no se sabe qué recordatorios salieron, la cita sigue …» | — | T15 |
| C1 | C1.2 | `tests/unit/agenda-context.test.ts` · «072 — si no salió ninguno, la clave está y vale []» | — | T15 |
| C1 | C1.3 | `tests/unit/agenda-context.test.ts` · el mismo caso de C1.1 (espía de `console.error`) | — | T15 |
| C1 | C1.4 | `tests/unit/agenda-context.test.ts` · «072 — el contrato dice que puede faltar» | — | T15 |

---

# Tramo A — antes del piloto

## Fase 0 · Entorno

- [x] **Q01** · Entorno de verificación y línea base. *Necesita: —*
  1. `git branch --show-current` → `072-robustez-post-070`.
     `git status --short` → vacío.
  2. `pg_isready -h 127.0.0.1 -p 5432` → `127.0.0.1:5432 - accepting connections`.
  3. Crea `scratch/preparar-e2e-072.mjs` con este contenido (la carpeta
     `scratch/` está ignorada; dentro del repositorio, `import "postgres"`
     encuentra `node_modules`):

     ```js
     // 072 · Q01 — Prepara la base y el archivo de entorno de las pruebas E2E.
     // Se corre con: node --env-file=.env scratch/preparar-e2e-072.mjs
     // Del .env solo usa DATABASE_URL, en memoria, para crear un rol propio. No imprime ningún valor.
     import { randomBytes } from "node:crypto";
     import { existsSync, writeFileSync } from "node:fs";
     import postgres from "postgres";

     const ARCHIVO = ".env.e2e-072";
     const ROL = "vocero_e2e_072";
     const BASE = "vocero_072_e2e";
     const PUERTO_APP = 3260;

     if (existsSync(ARCHIVO)) {
       console.error(`${ARCHIVO} ya existe: bórralo tú si quieres uno nuevo`);
       process.exit(1);
     }
     const admin = new URL(process.env.DATABASE_URL ?? "postgres://sin-base");
     if (!["localhost", "127.0.0.1"].includes(admin.hostname)) {
       console.error("DATABASE_URL de .env no es local: no sigo");
       process.exit(1);
     }

     const clave = randomBytes(24).toString("hex");
     const enPostgres = new URL(admin);
     enPostgres.pathname = "/postgres";
     const sql = postgres(enPostgres.toString(), { max: 1, onnotice: () => {} });
     try {
       const [rol] = await sql`SELECT 1 FROM pg_roles WHERE rolname = ${ROL}`;
       await sql.unsafe(`${rol ? "ALTER" : "CREATE"} ROLE ${ROL} LOGIN CREATEDB PASSWORD '${clave}'`);
       const [base] = await sql`
         SELECT pg_get_userbyid(datdba) AS dueno FROM pg_database WHERE datname = ${BASE}`;
       if (!base) await sql.unsafe(`CREATE DATABASE ${BASE} OWNER ${ROL}`);
       else if (base.dueno !== ROL) {
         console.error(`La base ${BASE} existe y no es de ${ROL}: bórrala o cámbiale el dueño`);
         process.exit(1);
       }
     } finally {
       await sql.end();
     }

     const app = `http://localhost:${PUERTO_APP}`;
     const db = new URL(admin);
     db.username = ROL;
     db.password = clave;
     db.pathname = `/${BASE}`;
     db.search = "";
     const variables = {
       APP_BASE_URL: app,
       PORT: String(PUERTO_APP),
       DATABASE_URL: db.toString(),
       BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
       ENCRYPTION_KEY: randomBytes(32).toString("base64"),
       META_WEBHOOK_VERIFY_TOKEN: randomBytes(16).toString("hex"),
       BOT_API_KEY: randomBytes(16).toString("hex"),
       WA_MOCK_ENABLED: "true",
       META_GRAPH_BASE_URL: `${app}/api/dev/wa-mock/graph`,
       META_GRAPH_API_VERSION: "v25.0",
       OPENROUTER_BASE_URL: `${app}/api/dev/ai-mock`,
       OPENROUTER_API_TOKEN: "token-de-mentira",
       OPENROUTER_MODEL: "mock/agente",
       ZERNIO_BASE_URL: `${app}/api/dev/zernio-mock`,
       ZOOM_BASE_URL: `${app}/api/dev/zoom-mock`,
       ZOOM_OAUTH_BASE_URL: `${app}/api/dev/zoom-mock`,
       GOOGLE_CAL_BASE_URL: `${app}/api/dev/google-mock`,
       GOOGLE_OAUTH_BASE_URL: `${app}/api/dev/google-mock`,
       CHANNELS: "whatsapp,instagram,messenger,tiktok",
       AGENDA: "on",
       AGENT_COALESCE_MS: "1500",
       MEDIA_DIR: "./.dev-media/e2e-072",
       BRAIN_DISPATCH_URL: "http://127.0.0.1:3261/vocero/dispatch",
     };
     writeFileSync(ARCHIVO, Object.entries(variables).map(([k, v]) => `${k}=${v}`).join("\n") + "\n", { mode: 0o600 });
     console.log(`listo: rol ${ROL}, base ${BASE}, ${ARCHIVO} con ${Object.keys(variables).length} variables`);
     ```

  4. `node --env-file=.env scratch/preparar-e2e-072.mjs` →
     `listo: rol vocero_e2e_072, base vocero_072_e2e, .env.e2e-072 con 23 variables`.
     `git check-ignore -q .env.e2e-072 && echo ignorado` → `ignorado`.
  5. **Base nueva** (este comando se repite en Q03, Q04 y Q06; la app debe
     estar parada):

     ```bash
     node --env-file=.env.e2e-072 --input-type=module -e '
     import postgres from "postgres";
     const u = new URL(process.env.DATABASE_URL); const b = u.pathname.slice(1);
     if (!/^vocero_072_/.test(b)) throw new Error("solo bases vocero_072_*");
     u.pathname = "/postgres";
     const sql = postgres(u.toString(), { max: 1, onnotice: () => {} });
     await sql.unsafe(`DROP DATABASE IF EXISTS ${b}`); await sql.unsafe(`CREATE DATABASE ${b}`); await sql.end();
     console.log("base nueva", b);' \
     && node --env-file=.env.e2e-072 node_modules/drizzle-kit/bin.cjs migrate 2>&1 | grep -o "migrations applied successfully"
     ```

     → `base nueva vocero_072_e2e` y `migrations applied successfully`.
  6. `pnpm typecheck && pnpm lint && pnpm test` → salida 0; el resumen de
     vitest dice `172 passed` en archivos y `2196 passed` en pruebas. Con la
     app parada, `pnpm build` → salida 0.
  7. **Arrancar la app** (se repite en Q03, Q04 y Q06):

     ```bash
     node --env-file=.env.e2e-072 node_modules/next/dist/bin/next dev -p 3260 > scratch/app-072.log 2>&1 &
     for i in $(seq 1 90); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 http://localhost:3260/api/health); [ "$c" = "200" ] && break; sleep 2; done; echo "health=$c"
     ```

     → `health=200`. `grep "\[boot\]" scratch/app-072.log` incluye
     `[boot] recordatorios de cita: un barrido cada 5 minutos`.
  8. ```bash
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     node --env-file=.env.e2e-072 scripts/e2e-recordatorios.mjs > scratch/q01-recordatorios.log 2>&1; echo "exit=$?"; tail -1 scratch/q01-recordatorios.log
     ```
     → `exit=0` y `419/419 comprobaciones OK`.
  9. **Parar la app** (se repite al final de cada Q con app):
     `lsof -tiTCP:3260 -sTCP:LISTEN | xargs kill; sleep 3; lsof -tiTCP:3260 -sTCP:LISTEN | wc -l` → `0`.
  10. `git status --short` → vacío.

---

## Fase 1 · Meta con límite [M3.5, M3.6, M3.1, M3.4, M2.2, M2.6]

- [x] **T01** [P] · Límite por defecto en `graphRequest`. *Necesita: Q01*
  - **Archivos**: `src/lib/meta/client.ts`, `tests/unit/graph-timeout.test.ts`.
  - **Qué hacer**: todo lo de [plan § 2](plan.md#2-el-tiempo-límite-cliente-central-srclibmetaclientts):
    las tres constantes, `esTiempoAgotado`, `errorSinRespuesta` (debajo de la
    clase), el getter `tiempoAgotado` (dentro, después de `get subcode()`) y
    los tres cambios de `graphRequest`.
  - **Prueba primero** (`tests/unit/graph-timeout.test.ts`):
    - El comentario de cabecera pasa a decir que sin `timeoutMs` el límite es
      `META_TIEMPO_LIMITE_MS` (072).
    - **Cambia a propósito** (spec, puesta al día, punto 1): el caso «sin
      timeoutMs, el init de fetch no lleva la clave signal» se reemplaza por
      «072 sin timeoutMs, el límite es META_TIEMPO_LIMITE_MS»:
      `const timeout = vi.spyOn(AbortSignal, "timeout");`,
      `fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true })))`,
      `graphRequest("123", { token: "t" })` → `timeout` llamado con `15000` y
      `fetchMock.mock.calls[0][1].signal` es `instanceof AbortSignal`.
      `timeout.mockRestore()` al final (o `vi.restoreAllMocks()` en `afterEach`).
    - Los otros dos casos de la 074 no cambian.
    - Casos nuevos, en un `describe("072 tiempo límite de Meta")`. Ayudas en
      el archivo: `colgadoEnCabeceras` (la implementación de `fetchMock` del
      primer caso de la 074) y `colgadoEnCuerpo` (la del tercero).
      1. «072 con timeoutMs, manda el que se pide»: espía de
         `AbortSignal.timeout` y `fetchMock` que responde como en el caso
         reemplazado; `graphRequest("123", { token: "t", timeoutMs: 8000 })` →
         `AbortSignal.timeout` llamado con `8000`.
      2. «072 un fetch colgado agota el tiempo y se reconoce»:
         `colgadoEnCabeceras`, `timeoutMs: 50` → `MetaApiError`, `status 0`,
         `type "timeout"`, `tiempoAgotado true`, `message "Meta no respondió a tiempo"`.
      3. «072 un cuerpo colgado también se reconoce»: `colgadoEnCuerpo`,
         `timeoutMs: 50` → `tiempoAgotado true`.
      4. «072 un error de red no es tiempo agotado»:
         `fetchMock.mockRejectedValue(new TypeError("fetch failed"))` →
         `status 0`, `tiempoAgotado false`,
         `message "No se pudo contactar la API de Meta"`.
      5. «072 sin timeoutMs, un Meta colgado también termina»: guarda
         `const real = AbortSignal.timeout.bind(AbortSignal);` **antes** del
         espía, y `vi.spyOn(AbortSignal, "timeout").mockImplementation(() => real(20))`;
         `colgadoEnCabeceras`; `graphRequest("123", { token: "t" })` →
         `tiempoAgotado true`.
      6. «072 esTiempoAgotado»: `new DOMException("x", "TimeoutError")` →
         `true`; `{ cause: new DOMException("x", "TimeoutError") }` → `true`;
         `new DOMException("x", "AbortError")` → `false`; `null` → `false`;
         `"texto"` → `false`.
      7. «072 errorSinRespuesta conserva el mensaje del llamador»:
         `errorSinRespuesta(new TypeError("x"), "No se pudo contactar la API de Instagram")`
         → `message` igual a ese texto, `tiempoAgotado false`, `status 0`.
      8. «072 los límites»: `META_TIEMPO_LIMITE_MS === 15000`,
         `META_TIEMPO_LIMITE_ARCHIVOS_MS === 60000`,
         `TIEMPO_LIMITE_ESCRIBIENDO_MS === 5000`.
  - **Hecho cuando**: `pnpm test tests/unit/graph-timeout.test.ts` pasa con
    11 casos, `grep -n "opts.timeoutMs ? {" src/lib/meta/client.ts` no
    devuelve nada y
    `grep -n "opts.timeoutMs ?? META_TIEMPO_LIMITE_MS" src/lib/meta/client.ts`
    devuelve una línea.
  - **Commit**: `feat(072): límite de 15 s por defecto en las llamadas a Meta`

- [x] **T02** [P] · Adjuntos con límite. *Necesita: T01*
  - **Archivos**: `src/server/whatsapp/media.ts`,
    `tests/unit/meta-tiempo-adjuntos.test.ts` (nuevo).
  - **Qué hacer**: [plan § 3.1](plan.md#31-srcserverwhatsappmediats).
  - **Prueba primero** (`tests/unit/meta-tiempo-adjuntos.test.ts`): simula
    solo `@/lib/env`, conservando el resto del módulo:
    `vi.mock("@/lib/env", async (o) => ({ ...(await o<typeof import("@/lib/env")>()), getEnv: () => env }))`,
    con `env = { META_GRAPH_BASE_URL: "https://graph.facebook.com", META_GRAPH_API_VERSION: "v25.0" }`
    en `vi.hoisted` (comprobado el 19 de diciembre: así se importan
    `@/server/whatsapp/media` y `@/server/instagram/send` sin base).
    `fetch` con `vi.stubGlobal` como en `graph-timeout.test.ts`. Las ayudas de
    T01 no se exportan: define en este archivo `colgadoEnCabeceras` y
    `colgadoEnCuerpo` (las mismas de `graph-timeout.test.ts`) y, en cada caso
    que la use, `const real = AbortSignal.timeout.bind(AbortSignal);` antes del
    espía. Credenciales: `{ phoneNumberId: "PN", token: "t" } as never`.
    1. «072 subir un adjunto lleva el límite de archivos»:
       `vi.spyOn(AbortSignal, "timeout")`; `fetchMock` responde
       `new Response(JSON.stringify({ id: "media-1" }))`;
       `uploadGraphMedia(credenciales, { data: Buffer.from("x"), mimeType: "image/png" })`
       → `"media-1"` y el espía se llamó con `60000`.
    2. «072 subir con la respuesta colgada agota el tiempo»: el espía devuelve
       `real(20)` (como T01, caso 5) y `fetchMock` es `colgadoEnCuerpo` →
       rechaza con `MetaApiError` y `tiempoAgotado true`.
    3. «072 bajar un adjunto lleva el límite de archivos»: primera respuesta
       `new Response(JSON.stringify({ url: "https://lookaside.fbsbx.com/x", mime_type: "image/png" }))`
       (metadatos), segunda `new Response(new Uint8Array([1, 2, 3]))`;
       `downloadGraphMedia("t", "MID", 1000)` → `fileSize 3`, y la segunda
       llamada a `fetch` lleva `signal`; el espía se llamó con `60000`.
    4. «072 bajar con el cuerpo colgado es MediaFetchError»: metadatos como
       en el caso 3; la segunda respuesta es `colgadoEnCuerpo` con el espía en
       `real(20)` → rechaza con `MediaFetchError` y
       `message "No se pudo descargar el adjunto"`.
  - **Commit**: `fix(072): límite de tiempo al subir y bajar adjuntos de Meta`

- [x] **T03** [P] · Instagram con límite. *Necesita: T01*
  - **Archivos**: `src/server/instagram/send.ts`,
    `src/app/api/settings/instagram/route.ts`,
    `tests/unit/meta-tiempo-instagram.test.ts` (nuevo).
  - **Qué hacer**: [plan § 3.2 y § 3.3](plan.md#32-srcserverinstagramsendts).
  - **Prueba primero** (`tests/unit/meta-tiempo-instagram.test.ts`), con la
    misma simulación de `@/lib/env` y las mismas ayudas locales que T02.
    Credenciales:
    `{ source: "meta", igUserId: "1", token: "t" } as never`. Entrada:
    `{ credentials, recipient: "2", threadRef: null, text: "hola" }`.
    1. «072 enviar por Instagram lleva el límite de 15 s»: espía de
       `AbortSignal.timeout`; `fetchMock` responde
       `new Response(JSON.stringify({ message_id: "m1" }))` →
       `sendInstagramText(…)` da `{ platformMessageId: "m1" }` y el espía se
       llamó con `15000`.
    2. «072 Instagram colgado agota el tiempo»: espía en `real(20)`,
       `colgadoEnCabeceras` → `MetaApiError` con `tiempoAgotado true`.
    3. «072 Instagram sin red conserva su mensaje»:
       `fetchMock.mockRejectedValue(new TypeError("fetch failed"))` →
       `message "No se pudo contactar la API de Instagram"`, `tiempoAgotado false`.
    - `verify` es privada de una ruta con sesión: la cubre T06 (que su
      `fetch(` lleve `signal`). No le hagas prueba propia.
  - **Commit**: `fix(072): límite de tiempo en Instagram y su verificación`

- [x] **T04** [P] · Bandeja y «escribiendo…». *Necesita: T01*
  - **Archivos**: `src/server/inbox/send.ts`,
    `src/app/api/bot/typing/route.ts`,
    `tests/unit/meta-tiempo-bandeja.test.ts` (nuevo).
  - **Qué hacer**: [plan § 3.4 y § 3.5](plan.md#34-srcappapibottypingroutets).
  - **Prueba primero** (`tests/unit/meta-tiempo-bandeja.test.ts`):
    - Simulaciones (comprobadas el 19 de diciembre):
      - `@/lib/meta/client`: `importOriginal` y reemplaza solo
        `graphRequest` por un `vi.fn()` de `vi.hoisted`.
      - `@/lib/db`: la cola de `tests/unit/bot-etapa.test.ts` (el bloque
        `vi.mock("@/lib/db", …)` con `dbState.queue`), tal cual.
      - `@/server/bot/auth`: `{ requireBotKey: () => null, resolveInstanceOrg: async () => "org_1" }`.
      - `@/server/whatsapp/credentials`:
        `{ getCredentialsByOrg: async () => ({ phoneNumberId: "PN-1", token: "t" }) }`.
    - Importa `callGraphSend`, `SendError`, `MENSAJE_TIEMPO_AGOTADO` de
      `@/server/inbox/send` y `POST` de `@/app/api/bot/typing/route` (dentro
      de `beforeAll(…, 60_000)`, como `tests/unit/bot-availability-date.test.ts`).
      Credenciales de `callGraphSend`:
      `{ organizationId: "org_1", phoneNumberId: "PN-1", token: "t" } as never`.
    1. «072 callGraphSend: tiempo agotado → meta_unavailable con MENSAJE_TIEMPO_AGOTADO»:
       `graphRequest` rechaza con
       `new MetaApiError("Meta no respondió a tiempo", { status: 0, type: "timeout" })`
       → `SendError` con `code "meta_unavailable"` y `message` igual a
       `MENSAJE_TIEMPO_AGOTADO`.
    2. «072 callGraphSend: sin red sigue siendo «Meta no está disponible ahora»»:
       `new MetaApiError("No se pudo contactar la API de Meta", { status: 0 })`
       → `code "meta_unavailable"`, `message "Meta no está disponible ahora"`.
    3. «072 MENSAJE_TIEMPO_AGOTADO»: igual a
       `"Meta no respondió a tiempo. Pudo haber salido: revisa la conversación antes de reenviar."`.
    4. «072 /api/bot/typing pide a Meta con 5 s»: cola
       `[[{ id: "cv_1", isTest: false, aiEnabled: true, handoffAt: null }], [{ waMessageId: "wamid.1" }]]`;
       `graphRequest` resuelve `{}`; `POST(new Request("http://x/api/bot/typing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId: "cv_1" }) }))`
       → JSON `{ ok: true }` y `graphRequest` llamado con
       `"PN-1/messages", expect.objectContaining({ method: "POST", token: "t", timeoutMs: 5000 })`.
    5. «072 /api/bot/typing con Meta colgado contesta ok:false»: misma cola;
       `graphRequest` rechaza con el error del caso 1 → JSON
       `{ ok: false, reason: "meta_error" }`.
  - **Commit**: `fix(072): la bandeja avisa si Meta no respondió y «escribiendo…» espera 5 s`

- [x] **T05** [P] · Cortacircuito del barrido. *Necesita: T01*
  - **Archivos**: `src/server/recordatorios/barrido.ts`,
    `tests/unit/recordatorios-barrido.test.ts`.
  - **Qué hacer**: [plan § 4](plan.md#4-el-barrido-de-recordatorios-srcserverrecordatoriosbarridots).
  - **Prueba primero**, dentro de `describe("070 R04 qué hace con cada decisión")`,
    debajo de «tras un `reintentar` deja de mandar en esa organización, pero
    anota y sigue con las demás», copiando sus datos (`org_1` con `bk_1`,
    `bk_2` y `bk_insta` de Instagram; `org_2` con `bk_3`):
    1. «072 tras un `incierto` por meta_unavailable deja de mandar en esa organización, pero anota y sigue con las demás»:
       `bk_1` → `{ estado: "incierto", envioId: "env_1", motivo: "meta_unavailable" }`,
       los demás `{ estado: "enviado", envioId: "env_2" }` →
       `{ ...NADA, organizaciones: 2, enviados: 1, inciertos: 1, omitidos: 1 }`
       y `enviadas()` es `["bk_1", "bk_3"]`.
    2. «072 un `incierto` por otro motivo no corta»: `bk_1` →
       `{ estado: "incierto", envioId: "env_1", motivo: "error_desconocido" }` →
       `{ ...NADA, organizaciones: 2, enviados: 2, inciertos: 1, omitidos: 1 }`
       y `enviadas()` es `["bk_1", "bk_2", "bk_3"]`.
    3. En `describe("070 R04 el lease de \`enviando\`")`: «072 el lease es al
       menos 10 veces el límite de Meta» →
       `expect(LEASE_ENVIO_MS).toBeGreaterThanOrEqual(10 * META_TIEMPO_LIMITE_MS)`
       (importa `META_TIEMPO_LIMITE_MS` de `@/lib/meta/client`).
  - **Commit**: `fix(072): el barrido no sigue reclamando recordatorios si Meta no contesta`

- [x] **T06** · La prueba que vigila los `fetch(`. *Necesita: T01, T02, T03*
  - **Archivo**: `tests/unit/meta-sin-cuelgues.test.ts` (nuevo).
  - **Qué hacer**: [plan § 3.6](plan.md#36-la-prueba-que-vigila-el-código).
    `it.each` sobre los cuatro archivos: «072 cada fetch( de %s lleva
    signal». Cada caso: `readFileSync(path.join(process.cwd(), archivo), "utf8")`;
    `const usos = [...texto.matchAll(/\bfetch\(/g)]`;
    `expect(usos.length).toBeGreaterThan(0)`; para cada uso,
    `expect(texto.slice(uso.index, uso.index + 600)).toContain("signal")`
    (con el archivo y el índice en el mensaje del `expect`).
  - **Hecho cuando**: pasa; y si quitas a mano el `signal` de `fetchJson`,
    falla (deshaz ese cambio antes del commit).
  - **Commit**: `test(072): ninguna llamada a Meta con fetch va sin límite`

- [x] **Q02** · Verificar la fase 1. *Necesita: T01–T06*
  1. Cada commit de T01–T06 está en la rama, por su mensaje (puede haber
     otros commits, por ejemplo de T07, T10, T15 o correcciones `docs(072)`):
     ```bash
     for m in "feat(072): límite de 15 s por defecto en las llamadas a Meta" \
       "fix(072): límite de tiempo al subir y bajar adjuntos de Meta" \
       "fix(072): límite de tiempo en Instagram y su verificación" \
       "fix(072): la bandeja avisa si Meta no respondió y «escribiendo…» espera 5 s" \
       "fix(072): el barrido no sigue reclamando recordatorios si Meta no contesta" \
       "test(072): ninguna llamada a Meta con fetch va sin límite"; do
       git log --format=%s codex/coolify-deploy..HEAD | grep -qxF "$m" || echo "falta: $m"
     done
     ```
     → no imprime nada.
  2. ```bash
     pnpm test tests/unit/graph-timeout.test.ts && pnpm test tests/unit/meta-tiempo-adjuntos.test.ts \
       && pnpm test tests/unit/meta-tiempo-instagram.test.ts && pnpm test tests/unit/meta-tiempo-bandeja.test.ts \
       && pnpm test tests/unit/recordatorios-barrido.test.ts && pnpm test tests/unit/meta-sin-cuelgues.test.ts
     ```
     → salida 0; ningún `skipped` ni `todo`.
  3. `grep -c "072" tests/unit/graph-timeout.test.ts` → 9 o más.
     `grep -n "sin timeoutMs, el init de fetch no lleva la clave signal" tests/unit/graph-timeout.test.ts`
     → nada.
  4. `grep -n "signal" src/server/whatsapp/media.ts src/server/instagram/send.ts src/app/api/settings/instagram/route.ts | wc -l`
     → 4 o más.
  5. `grep -n "timeoutMs: TIEMPO_LIMITE_ESCRIBIENDO_MS" src/app/api/bot/typing/route.ts` → una línea.
     `grep -n "err.tiempoAgotado" src/server/inbox/send.ts` → una línea.
     `grep -n "metaSinResponder" src/server/recordatorios/barrido.ts` → tres líneas o más.
  6. `pnpm typecheck && pnpm lint && pnpm test` → salida 0, con 176 archivos
     de prueba o más (172 + los 4 nuevos de esta fase; más si ya entraron
     T07, T10 o T15).

---

## Fase 2 · wa-mock y guiones de Meta [M1, M2, M3]

- [x] **T07** [P] · `colgadas` también en los envíos del wa-mock. *Necesita: Q01*
  - **Archivos**: `src/server/dev/wa-mock-state.ts`,
    `src/app/api/dev/wa-mock/graph/[...path]/route.ts`,
    `tests/unit/wa-mock-colgadas.test.ts` (nuevo).
  - **Qué hacer**: [plan § 5](plan.md#5-el-wa-mock-colgadas-también-en-los-envíos).
  - **Prueba primero** (`tests/unit/wa-mock-colgadas.test.ts`), comprobado el
    19 de diciembre:
    - `vi.stubEnv("WA_MOCK_ENABLED", "true")` (abre `mockGuard`); en
      `beforeEach`, `resetWaMockState()` y
      `vi.useFakeTimers({ toFake: ["setTimeout"] })`; en `afterEach`,
      `vi.useRealTimers()`.
    - Importa `GET` y `POST` de `@/app/api/dev/wa-mock/graph/[...path]/route`,
      y `getWaMockState`, `resetWaMockState`, `DEMORA_COLGADA_MS` de
      `@/server/dev/wa-mock-state`.
    - Petición de envío:
      `new Request("http://localhost/api/dev/wa-mock/graph/v25.0/PN-1/messages", { method: "POST", headers: { authorization: "Bearer tok", "content-type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", to: "573000000001", type: "text", text: { body: "hola" } }) })`
      con `{ params: Promise.resolve({ path: ["v25.0", "PN-1", "messages"] }) }`.
    - Para saber si ya respondió: `let listo = false; const p = POST(req, ctx).then((r) => { listo = true; return r; });`.
    1. «072 un envío desde un número colgado se anota y tarda DEMORA_COLGADA_MS»:
       `getWaMockState().colgadas = ["PN-1"]`;
       `await vi.advanceTimersByTimeAsync(DEMORA_COLGADA_MS - 1)` → `listo`
       es `false` y `getWaMockState().outbox.length === 1`;
       `await vi.advanceTimersByTimeAsync(1)` → `listo` es `true` y `(await p).status === 200`.
    2. «072 «escribiendo…» desde un número colgado tarda y no toca el outbox»:
       cuerpo `{ messaging_product: "whatsapp", status: "read", message_id: "wamid.1", typing_indicator: { type: "text" } }`
       → igual que el 1, pero `outbox.length === 0` y la respuesta es
       `{ success: true }`.
    3. «072 sin sembrar, el envío responde enseguida»: sin `colgadas`;
       `await vi.advanceTimersByTimeAsync(0)` → `listo` es `true`.
    4. «072 una lectura colgada también usa DEMORA_COLGADA_MS»: `GET` de
       `http://localhost/api/dev/wa-mock/graph/v25.0/PN-1` con
       `path: ["v25.0", "PN-1"]` y `colgadas = ["PN-1"]` → sin responder en
       `DEMORA_COLGADA_MS - 1`, respondido en `DEMORA_COLGADA_MS`.
    5. «072 la demora pasa del límite del CRM»:
       `expect(DEMORA_COLGADA_MS).toBeGreaterThan(15_000)` (el valor de
       `META_TIEMPO_LIMITE_MS`; esta tarea no depende de T01).
  - **Commit**: `test(072): el wa-mock cuelga también los envíos de un número sembrado`

- [x] **T08** · Guion de la bandeja con Meta lento. *Necesita: T04, T07*
  - **Archivos**: `scripts/e2e-meta-lenta.mjs` (nuevo),
    `tests/e2e/us-meta-lenta.md` (nuevo).
  - **Qué hacer**: el guion de [plan § 8.2](plan.md#82-scriptse2e-meta-lentamjs-m3),
    paso por paso, con las etiquetas de `ok(` tal como están ahí (empiezan
    por `M3.…`). El `.md` sigue el formato de `tests/e2e/us-revisar-meta.md`:
    qué prueba, cómo se corre
    (`node --env-file=.env.e2e-072 scripts/e2e-meta-lenta.mjs`), qué necesita
    y una línea por sección con sus criterios. **No toques `package.json`**
    (va en T16).
  - **Prueba**: es un guion; su verificación es Q03.
    `node --check scripts/e2e-meta-lenta.mjs` → salida 0.
  - **Commit**: `test(072): guion E2E de la bandeja cuando Meta no contesta`

- [x] **T09** · Sección «Meta no contesta» del guion de recordatorios. *Necesita: T01, T05, T07*
  - **Archivos**: `scripts/e2e-recordatorios.mjs`, `tests/e2e/us-recordatorios.md`.
  - **Qué hacer**: `seccionMetaNoContesta` de
    [plan § 8.1](plan.md#81-scriptse2e-recordatoriosmjs--seccionmetanocontesta-m1-m2),
    después de `seccionCarreraCancelar`; en `main()`, la llamada después de
    `await seccionRecorrido();`. Las etiquetas de `ok(` tal como en el plan
    (empiezan por `M1.…` o `M2.…`). En el `.md`, una sección «072 · Meta no
    contesta» con lo que comprueba. No cambies ninguna otra sección.
  - **Prueba**: `node --check scripts/e2e-recordatorios.mjs` → salida 0. La
    verificación es Q03.
  - **Commit**: `test(072): el guion de recordatorios prueba un Meta que no contesta`

- [x] **Q03** · Verificar la fase 2 en vivo. *Necesita: Q02, T07, T08, T09*
  1. `pnpm test tests/unit/wa-mock-colgadas.test.ts` → 5 pasadas.
  2. App parada (Q01, paso 9). Base nueva (Q01, paso 5). Arranca la app
     (Q01, paso 7) y exporta `PLAYWRIGHT_CHROMIUM_EXECUTABLE` (Q01, paso 8).
  3. ```bash
     node --env-file=.env.e2e-072 scripts/e2e-recordatorios.mjs > scratch/q03-recordatorios.log 2>&1; echo "exit=$?"
     grep -c "  OK  M[12]\." scratch/q03-recordatorios.log; grep "FAIL" scratch/q03-recordatorios.log | head
     ```
     → `exit=0`; el conteo es `9` (M1.1–M1.4 y M2.1–M2.5); ningún `FAIL`.
     La última línea del log es `N/N comprobaciones OK`, con N mayor que 419.
  4. ```bash
     node --env-file=.env.e2e-072 scripts/e2e-meta-lenta.mjs > scratch/q03-meta-lenta.log 2>&1; echo "exit=$?"
     grep -c "  OK  M3\." scratch/q03-meta-lenta.log; grep "FAIL" scratch/q03-meta-lenta.log | head
     ```
     → `exit=0`, el conteo es `5` (M3.4, M3.1, M3.2 dos veces, M3.3) y ningún
     `FAIL`. Corre sobre la base que dejó el paso 3: así se comprueba también
     que el guion entra con la cuenta existente.
  5. `grep -n "DEMORA_COLGADA_MS" "src/app/api/dev/wa-mock/graph/[...path]/route.ts" | wc -l`
     → `3` o más (el `GET` y la función de espera).
  6. Para la app (Q01, paso 9). `git status --short` → vacío.

---

## Fase 3 · La ficha atada al contacto [P1, P2]

- [x] **T10** [P] · Estado de la ficha y `FichaPanel`. *Necesita: Q01*
  - **Archivos**: `src/lib/ficha.ts`, `src/components/ficha-panel.tsx`,
    `tests/unit/ficha-estado.test.ts` (nuevo).
  - **Qué hacer**: [plan § 6.1 y § 6.2](plan.md#61-ayudas-puras-en-srclibfichats).
  - **Prueba primero** (`tests/unit/ficha-estado.test.ts`):
    - «072 estadoDeFicha»: `(null, false)` → `"cargando"`; `(null, true)` →
      `"fallo"`; `({}, false)` → `"lista"`; `({ alergia: "x" }, true)` →
      `"lista"`.
    - «072 conParche»: `conParche({ a: "1", b: 2 }, { a: null, c: true })` →
      `{ b: 2, c: true }`, y el objeto original sigue `{ a: "1", b: 2 }`.
    - Render con
      `renderToStaticMarkup(createElement(FichaPanel, { ficha, onSave: async () => {}, estado }))`:
      - «072 FichaPanel cargando no muestra datos ni deja agregar»:
        `ficha { alergia: "penicilina" }`, `estado "cargando"` → contiene
        `Cargando la ficha…`, `role="status"` y `aria-label="Ficha"`; no
        contiene `penicilina`, `Agregar` ni `Todavía vacía`.
      - «072 FichaPanel fallo lo dice»: `ficha {}`, `estado "fallo"` →
        contiene `No pudimos leer la ficha. Recarga la página para verla y editarla.`;
        no contiene `Agregar` ni `Todavía vacía`.
      - «072 FichaPanel sin estado sigue como hoy»: `ficha {}` sin `estado` →
        contiene `Todavía vacía` y `Agregar`.
      - «072 FichaPanel conserva el aviso mientras carga»: `ficha {}`,
        `estado "cargando"` y
        `aviso: createElement("p", { role: "alert" }, "motivo x")` →
        contiene `motivo x`.
  - **Commit**: `feat(072): la ficha dice cuándo carga o no se pudo leer`

- [x] **T11** [P] · El panel del contacto. *Necesita: T10*
  - **Archivos**: `src/components/inbox/contact-panel.tsx`,
    `src/components/inbox/inbox-client.tsx`,
    `tests/unit/ficha-panel-contacto.test.ts` (nuevo).
  - **Qué hacer**: [plan § 6.3](plan.md#63-srccomponentsinboxcontact-paneltsx).
    En `inbox-client.tsx`, `key={selected.contact.id}` va como **primera**
    prop de `<ContactPanel`.
  - **Prueba primero** (`tests/unit/ficha-panel-contacto.test.ts`): copia de
    `tests/unit/notas-panel-contacto.test.ts` la constante `HILO` y la forma
    de dibujar `ContactPanel` (sin la simulación de `use-notas-contacto`).
    Sección de la ficha:
    `/<section[^>]*aria-label="Ficha"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? ""`.
    1. «072 mientras no se ha leído el contacto, la ficha dice «Cargando la ficha…»»:
       la sección contiene `Cargando la ficha…` y no contiene `Todavía vacía`.
    2. «072 la ficha no ofrece «Agregar» mientras carga»: la sección no
       contiene `Agregar`.
    3. «072 la bandeja monta un panel por contacto»:
       `readFileSync("src/components/inbox/inbox-client.tsx", "utf8")` cumple
       `/<ContactPanel\s+key=\{selected\.contact\.id\}/`.
  - **Commit**: `fix(072): el panel del contacto no muestra ni guarda la ficha del anterior`

- [x] **T12** [P] · El cajón del trato. *Necesita: T10*
  - **Archivos**: `src/components/pipeline/lead-drawer.tsx`,
    `src/components/pipeline/pipeline-client.tsx`,
    `tests/unit/ficha-cajon-trato.test.ts` (nuevo).
  - **Qué hacer**: [plan § 6.4](plan.md#64-srccomponentspipelinelead-drawertsx).
    En `pipeline-client.tsx`, `key={abierto.contact.id}` va como **primera**
    prop de `<LeadDrawer`.
  - **Prueba primero** (`tests/unit/ficha-cajon-trato.test.ts`), comprobado
    el 19 de diciembre. `LeadDrawer` sale de
    `@/components/pipeline/lead-drawer` y el tipo, con
    `import type { BoardLead } from "@/components/pipeline/pipeline-client"`:
    `const LEAD = { id: "ld_1", stageId: "st_1", position: 0, lastActivityAt: "2026-12-19T12:00:00.000Z", contact: { id: "ct_1", name: "Ana Pérez", phone: "573000000001" }, conversationId: "cv_1", amountCents: null, currency: null, priority: null } as unknown as BoardLead`;
    `renderToStaticMarkup(createElement(LeadDrawer, { lead: LEAD, stages: [], currency: "MXN", onClose: () => {}, onMoveStage: () => {}, onAmount: () => {}, onPriority: () => {}, onFallo: () => {} }))`.
    1. «072 el cajón dice «Cargando la ficha…» hasta leer el contacto»:
       contiene `Trato de Ana Pérez` y `Cargando la ficha…`; no contiene
       `Todavía vacía`.
    2. «072 el tablero monta un cajón por contacto»: el texto de
       `src/components/pipeline/pipeline-client.tsx` cumple
       `/<LeadDrawer\s+key=\{abierto\.contact\.id\}/`.
  - **Commit**: `fix(072): el cajón del trato no muestra ni guarda la ficha del anterior`

- [x] **T13** · Guion del panel del contacto. *Necesita: T11, T12*
  - **Archivos**: `scripts/e2e-panel-contacto.mjs` (nuevo),
    `tests/e2e/us-panel-contacto.md` (nuevo).
  - **Qué hacer**: el guion de
    [plan § 8.3](plan.md#83-scriptse2e-panel-contactomjs-p1-p2), con la
    preparación y las secciones 1 a 4 (P1.1, P1.2, P1.3, P2.1 del panel y
    P2.2), y el final (paso 6). Las etiquetas de `ok(` tal como en el plan.
    Deja la sección 5 para T14: después de la sección 4, dentro del mismo
    `try`, deja el comentario `// 5 · Cajón del trato (T14)` en su sitio. El `.md`, como en T08. **No
    toques `package.json`.**
  - **Prueba**: `node --check scripts/e2e-panel-contacto.mjs` → salida 0. La
    verificación es Q04.
  - **Commit**: `test(072): guion E2E de la ficha y las notas al cambiar de contacto`

- [x] **T14** · El cajón en el guion del panel. *Necesita: T13*
  - **Archivos**: `scripts/e2e-panel-contacto.mjs`,
    `tests/e2e/us-panel-contacto.md`.
  - **Qué hacer**: la sección 5 de
    [plan § 8.3](plan.md#83-scriptse2e-panel-contactomjs-p1-p2) en el sitio
    del comentario (P1.4 y P2.1 del cajón). Añade su línea al `.md`.
  - **Prueba**: `node --check scripts/e2e-panel-contacto.mjs` → salida 0.
  - **Commit**: `test(072): el guion del panel prueba también el cajón del trato`

- [x] **Q04** · Verificar la fase 3. *Necesita: T10–T14*
  1. `pnpm test tests/unit/ficha-estado.test.ts && pnpm test tests/unit/ficha-panel-contacto.test.ts && pnpm test tests/unit/ficha-cajon-trato.test.ts && pnpm test tests/unit/notas-panel-contacto.test.ts && pnpm test tests/unit/recordatorios-panel-contacto.test.ts`
     → salida 0.
  2. App parada; base nueva (Q01, paso 5); arranca la app (Q01, paso 7);
     exporta `PLAYWRIGHT_CHROMIUM_EXECUTABLE`.
  3. ```bash
     node --env-file=.env.e2e-072 scripts/e2e-panel-contacto.mjs > scratch/q04-panel.log 2>&1; echo "exit=$?"
     grep -c "  OK  P[12]\." scratch/q04-panel.log; grep "FAIL" scratch/q04-panel.log | head
     ```
     → `exit=0`, el conteo es `8` (P1.1, P1.2, P1.3, P2.1 del panel, P2.2
     dos veces, P1.4 y P2.1 del cajón) y ningún `FAIL`.
  4. Corre otra vez el paso 3 sobre la misma base (ya con organización) →
     `exit=0`: el guion entra con la cuenta existente y sus contactos ya
     existen.
  5. Para la app. `git status --short` → vacío.

---

## Fase 4 · Contexto del cerebro [C1]

- [x] **T15** [P] · La cita sigue aunque fallen sus recordatorios. *Necesita: Q01*
  - **Archivos**: `src/server/agenda/context.ts`,
    `tests/unit/agenda-context.test.ts`, `docs/openapi.json`.
  - **Qué hacer**: [plan § 7](plan.md#7-contexto-del-cerebro-c1--srcserveragendacontextts).
  - **Prueba primero** (`tests/unit/agenda-context.test.ts`):
    - **Cambia a propósito** (spec, puesta al día, punto 10): el caso «070 —
      si no se sabe qué recordatorios salieron, no hay bloque: una lista
      vacía diría que ninguno» pasa a llamarse «072 — si no se sabe qué
      recordatorios salieron, la cita sigue, sin la clave: una lista vacía
      diría que ninguno». Misma preparación. Espera:
      `r?.next` no es `null`, `r?.next?.id === "bk_1"`,
      `r?.next` no tiene la propiedad `recordatoriosEnviados`, y
      `console.error` se llamó con un texto que contiene `bk_1` y `Error`.
    - «072 — si no salió ninguno, la clave está y vale []»: misma
      preparación, sin `mockRejectedValue` (el `beforeEach` ya resuelve `[]`)
      → `r?.next?.recordatoriosEnviados` es `[]`.
    - «072 — el contrato dice que puede faltar»:
      `JSON.parse(readFileSync("docs/openapi.json", "utf8")).components.schemas.CitaEnContexto.properties.recordatoriosEnviados.description`
      contiene `072 — Se omite si el CRM no pudo leerlos`.
  - **Commit**: `fix(072): el contexto del cerebro conserva la cita si no se leen sus recordatorios`

- [x] **Q05** · Verificar la fase 4. *Necesita: T15*
  1. `pnpm test tests/unit/agenda-context.test.ts` → salida 0.
  2. `grep -n "recordatoriosEnviados?:" src/server/agenda/context.ts` → una línea.
     `grep -n "export async function conRecordatorios\|export function conRecordatorios" src/server/agenda/context.ts` → nada (sigue privada).
  3. `node -e 'JSON.parse(require("fs").readFileSync("docs/openapi.json","utf8")); console.log("json ok")'` → `json ok`.
  4. `pnpm test tests/unit/openapi.test.ts` → salida 0.

---

## Fase 5 · Cierre del Tramo A

- [x] **T16** · Documentación y comandos. *Necesita: Q02, Q03, Q04, Q05*
  - **Archivos**: `CHANGELOG.md`, `docs/adr-003-recordatorios-por-barrido.md`,
    `package.json`.
  - **Qué hacer**:
    1. [plan § 9](plan.md#9-documentación-del-tramo-a): las tres líneas en
       «### Arreglado» de «## Sin publicar» (ya existe; ponlas al principio
       de esa lista) y la frase del ADR-003.
    2. `package.json`, debajo de `"test:e2e:revisar-meta"`:
       `"test:e2e:meta-lenta": "node --env-file=.env scripts/e2e-meta-lenta.mjs",`
       y `"test:e2e:panel-contacto": "node --env-file=.env scripts/e2e-panel-contacto.mjs",`.
  - **Prueba**: `node -e 'const s=require("./package.json").scripts; if(!s["test:e2e:meta-lenta"]||!s["test:e2e:panel-contacto"]) process.exit(1); console.log("ok")'` → `ok`.
  - **Commit**: `docs(072): changelog, ADR-003 y comandos de los guiones nuevos`

- [x] **Q06** · Verificación final del Tramo A. *Necesita: T16*
  1. Los 16 commits de T01–T16 están en la rama, cada uno por su mensaje
     (además están los commits `docs(072)` de los documentos y de sus
     correcciones; cuántos, no importa):
     ```bash
     for m in "feat(072): límite de 15 s por defecto en las llamadas a Meta" \
       "fix(072): límite de tiempo al subir y bajar adjuntos de Meta" \
       "fix(072): límite de tiempo en Instagram y su verificación" \
       "fix(072): la bandeja avisa si Meta no respondió y «escribiendo…» espera 5 s" \
       "fix(072): el barrido no sigue reclamando recordatorios si Meta no contesta" \
       "test(072): ninguna llamada a Meta con fetch va sin límite" \
       "test(072): el wa-mock cuelga también los envíos de un número sembrado" \
       "test(072): guion E2E de la bandeja cuando Meta no contesta" \
       "test(072): el guion de recordatorios prueba un Meta que no contesta" \
       "feat(072): la ficha dice cuándo carga o no se pudo leer" \
       "fix(072): el panel del contacto no muestra ni guarda la ficha del anterior" \
       "fix(072): el cajón del trato no muestra ni guarda la ficha del anterior" \
       "test(072): guion E2E de la ficha y las notas al cambiar de contacto" \
       "test(072): el guion del panel prueba también el cajón del trato" \
       "fix(072): el contexto del cerebro conserva la cita si no se leen sus recordatorios" \
       "docs(072): changelog, ADR-003 y comandos de los guiones nuevos"; do
       git log --format=%s codex/coolify-deploy..HEAD | grep -qxF "$m" || echo "falta: $m"
     done
     git log --format=%s codex/coolify-deploy..HEAD | grep -vE '^(feat|fix|test|docs)\(072\): '
     ```
     → no imprime nada: ningún commit falta y todos empiezan por
     `feat(072)`, `fix(072)`, `test(072)` o `docs(072)`.
  2. App parada. `pnpm typecheck && pnpm lint && pnpm build && pnpm test` →
     salida 0; 180 archivos de prueba (172 + 8 nuevos) y ninguno `skipped`.
  3. Base nueva (Q01, paso 5); arranca la app (Q01, paso 7); exporta
     `PLAYWRIGHT_CHROMIUM_EXECUTABLE`.
  4. Los tres guiones, uno tras otro, **sobre la misma base**:
     ```bash
     for g in recordatorios meta-lenta panel-contacto; do
       node --env-file=.env.e2e-072 scripts/e2e-$g.mjs > scratch/q06-$g.log 2>&1; echo "$g exit=$?"
     done
     grep -h "FAIL" scratch/q06-*.log | head
     ```
     → `recordatorios exit=0`, `meta-lenta exit=0`, `panel-contacto exit=0`,
     ningún `FAIL`.
  5. Para la app.
  6. **Trazabilidad**: cada etiqueta E2E de la tabla existe y pasó.
     ```bash
     for c in M1.1 M1.2 M1.3 M1.4 M2.1 M2.2 M2.3 M2.4 M2.5; do grep -q "  OK  $c " scratch/q06-recordatorios.log || echo "falta $c"; done
     for c in M3.1 M3.2 M3.3 M3.4; do grep -q "  OK  $c " scratch/q06-meta-lenta.log || echo "falta $c"; done
     for c in P1.1 P1.2 P1.3 P1.4 P2.1 P2.2; do grep -q "  OK  $c " scratch/q06-panel-contacto.log || echo "falta $c"; done
     for t in "072 sin timeoutMs, el límite es META_TIEMPO_LIMITE_MS" "072 el lease es al menos 10 veces" "072 callGraphSend: tiempo agotado" "072 /api/bot/typing pide a Meta con 5 s" "072 FichaPanel cargando" "072 — si no salió ninguno" "072 — el contrato dice que puede faltar"; do grep -rqF "$t" tests/unit || echo "falta «$t»"; done
     ```
     → no imprime nada.
  7. `git status --short` → vacío.

- [x] **O01** · Llevar el Tramo A a Oral 10. *Necesita: Q06 y la aprobación
  escrita del dueño.* **No se hace sin esa aprobación. Ningún agente hace
  `push` por su cuenta.**
  1. El dueño une `072-robustez-post-070` a `codex/coolify-deploy` y la
     sube él mismo, a los remotos que usa para Oral 10.
  2. Con el agente `deploy-ops`: copia de seguridad de la base de Oral 10
     antes de desplegar; despliegue manual en Coolify.
  3. Sin manos, con `deploy-ops`:
     - `GET https://<dominio de Oral 10>/api/health` → 200.
     - En los registros del contenedor desde el arranque: aparece
       `[boot] recordatorios de cita` y no aparece `TypeError` ni
       `Unhandled`.
     - 30 minutos después: los registros muestran barridos sin
       `[recordatorios]` con `error_desconocido`.
  4. Si algo falla: `deploy-ops` vuelve a la imagen anterior y avisa al
     dueño.
  - **Hecho (22 de diciembre de 2026)**, con la aprobación del dueño: la
    rama se unió a `codex/coolify-deploy` (`65d88dc`) y se subió a los dos
    remotos; respaldo de la base y de los archivos; despliegue manual en
    Coolify; `/api/health` 200. Los registros no se podían leer con el token
    de Coolify: el 25 de diciembre el dueño pegó los del arranque de un
    despliegue posterior (`dd7f6a2`, que trae el Tramo A): aparece
    `[boot] recordatorios de cita: un barrido cada 5 minutos` y no hay
    `TypeError` ni `Unhandled`. **Sin mirar**: los barridos a los 30 minutos
    (`error_desconocido`); en la prueba en vivo del 25 los avisos de cambio
    de doctor y de cancelación salieron y figuran leídos.

---

# Tramo B — después del piloto

Empieza cuando el dueño lo pida, después del piloto. Usa el mismo entorno
(Q01). Mismo ritual.

## Orden del Tramo B

```text
T17 [P] ─────────────────────────────────┐
T18 [P] ─┬─ T19 ─┬─ T27 ─┐               │
         │       └───────┼─ T28 ─ T30 ───┤
         ├─ T20 ─────────┤               │
         ├─ T21 [P]      │               ├─ T31 ─ Q13
         └─ T22 ─────────┴─ T24 (T23) ───┤
T23 [P] ─────────────────────────────────┤
T25 [P] ─ T26 ───────────────────────────┤
T29 [P] ─ T30 ───────────────────────────┘
Q07: T17, T18 · Q08: T19–T22 · Q09: T23, T24 · Q10: T25, T26 · Q11: T27, T28 · Q12: T29, T30
```

- A la vez al empezar: T17, T18, T23, T25, T29.
- Tras T18: T19, T20, T21, T22 tocan guiones distintos y pueden ir a la vez.
- T24 necesita T20, T22 y T23 (toca `resultados` y `roles-sedes-unica`).
- T27 necesita T19 (`recordatorios-sin-agenda`). T28 necesita T19 y T22
  (`recordatorios`, `citas-meet`). T30 necesita T28 y T29.

## Fase 6 · Base y cuenta compartidas [E2]

- [ ] **T17** [P] · Sin caché de la organización con los mocks. *Necesita: Q06*
  - **Archivos**: `src/server/bot/auth.ts`, `tests/unit/bot-auth-org.test.ts` (nuevo).
  - **Qué hacer**: [plan § 10.1](plan.md#101-organización-de-la-instancia-sin-caché-en-pruebas-e23).
  - **Prueba primero**: simula `@/lib/db` con la cola de
    `tests/unit/bot-etapa.test.ts`. Llama a `resetInstanceOrgCache()` en
    `beforeEach`.
    1. «072 con los mocks, cada llamada vuelve a leer la organización»:
       `vi.stubEnv("WA_MOCK_ENABLED", "true")`; cola `[[{ id: "org_a" }], [{ id: "org_b" }]]`
       → la primera `resolveInstanceOrg()` da `"org_a"` y la segunda `"org_b"`.
    2. «072 sin mocks, se guarda la primera»: `WA_MOCK_ENABLED` vacío; misma
       cola → las dos dan `"org_a"`.
    `resolveInstanceOrg` selecciona `{ id: schema.organization.id }`: por eso
    las filas de la cola son `{ id }`. «Vacío» es
    `vi.stubEnv("WA_MOCK_ENABLED", "")`; `vi.unstubAllEnvs()` en `afterEach`.
  - **Commit**: `fix(072): con los mocks, el bot no se queda con una organización borrada`

- [ ] **T18** [P] · Ayuda de base y cuenta. *Necesita: Q06*
  - **Archivos**: `scripts/lib/base-e2e.mjs` (nuevo), `tests/unit/base-e2e.test.ts` (nuevo).
  - **Qué hacer**: [plan § 10.2](plan.md#102-scriptslibbase-e2emjs-e22).
  - **Prueba primero** (importa con `../../scripts/lib/base-e2e.mjs`, como
    `tests/unit/copias-retencion.test.ts` importa sus `.mjs`):
    - «072 esBaseDesechable»: `postgres://u:p@localhost:5432/vocero_072_e2e`
      → `true`; `…@127.0.0.1:5432/x_pruebas` → `true`;
      `…@db.ejemplo.com:5432/vocero_072_e2e` → `false`;
      `…@localhost:5432/vocero` → `false`; `"no es url"` → `false`.
    - «072 puedeVaciar exige permiso»: base desechable sin
      `E2E_VACIAR_BASE` → `false`; con `"si"` → `true`; con `"sí"` → `false`.
    - «072 motivoParaNoVaciar no filtra la URL»: con la clave `p` en la URL,
      el texto no contiene `p@` ni `postgres://`, y contiene el nombre de la base.
    - «072 entrarConCuentaE2E»: `registrar` → 200 ⇒ `"registrada"`;
      `registrar` → 400 y `entrar` → 200 ⇒ `"entro"`; los dos fallan sin
      permiso ⇒ rechaza con un `Error` que empieza por
      `No existe e2e@vocero.test y el registro está cerrado`.
  - **Commit**: `test(072): ayuda compartida para entrar o preparar la base de los guiones`

- [ ] **T19** · Cuenta compartida en recordatorios, sin agenda y calendario. *Necesita: T18*
  - **Archivos**: `scripts/e2e-recordatorios.mjs`,
    `scripts/e2e-recordatorios-sin-agenda.mjs`, `scripts/e2e-calendario.mjs`.
  - **Qué hacer**: las tres filas de [plan § 10.2](plan.md#102-scriptslibbase-e2emjs-e22)
    marcadas T19. `registrar` y `entrar` llaman a la `api` de cada guion con
    `CUENTA_E2E`. Imprime `console.log(\`  (cuenta: ${resultado})\`)`.
  - **Prueba**: `node --check` de los tres → salida 0.
  - **Commit**: `test(072): recordatorios, sin agenda y calendario entran con la cuenta compartida`

- [ ] **T20** · Cuenta compartida en templates-multivar y resultados. *Necesita: T18*
  - **Archivos**: `scripts/e2e-templates-multivar.mjs`, `scripts/e2e-resultados.mjs`.
  - **Qué hacer**: como T19, con sus filas.
  - **Commit**: `test(072): templates-multivar y resultados entran con la cuenta compartida`

- [ ] **T21** [P] · Cuenta compartida en los guiones nuevos. *Necesita: T18*
  - **Archivos**: `scripts/e2e-meta-lenta.mjs`, `scripts/e2e-panel-contacto.mjs`.
  - **Qué hacer**: el bloque «registrarse y, si no, entrar» de los dos pasa a
    `entrarConCuentaE2E`.
  - **Commit**: `test(072): los guiones de la 072 entran con la cuenta compartida`

- [ ] **T22** · Base vacía con permiso. *Necesita: T18*
  - **Archivos**: `scripts/e2e-bajas.mjs`, `scripts/e2e-citas-meet.mjs`,
    `scripts/e2e-roles-sedes-unica.mjs`.
  - **Qué hacer**: las tres filas con `prepararBaseVacia()`. En `e2e-bajas.mjs`
    se quita el ``await sql`TRUNCATE organization, "user" CASCADE`;`` y su
    comentario de cabecera dice que vaciar exige `E2E_VACIAR_BASE=si`.
  - **Commit**: `test(072): ningún guion vacía la base sin E2E_VACIAR_BASE=si`

- [ ] **Q07** · Verificar T17 y T18. *Necesita: T17, T18*
  1. `pnpm test tests/unit/bot-auth-org.test.ts && pnpm test tests/unit/base-e2e.test.ts` → salida 0.
  2. `grep -n "isMockEnabled" src/server/bot/auth.ts` → al menos una línea.

- [ ] **Q08** · Verificar T19–T22. *Necesita: T19–T22, Q07*
  1. Base nueva; arranca la app.
  2. `node --env-file=.env.e2e-072 scripts/e2e-bajas.mjs; echo "exit=$?"` →
     `exit=0`.
  3. Sin parar la app ni rehacer la base:
     `node --env-file=.env.e2e-072 scripts/e2e-bajas.mjs 2>&1 | tail -3; echo "exit=$?"`
     → `exit=1` y el texto `Esta base ya tiene una organización`.
  4. `E2E_VACIAR_BASE=si node --env-file=.env.e2e-072 scripts/e2e-bajas.mjs; echo "exit=$?"` → `exit=0`.
  5. `node --env-file=.env.e2e-072 scripts/e2e-recordatorios.mjs | tail -1` →
     `N/N comprobaciones OK` (sobre la base que dejó `bajas`).
  6. `node --env-file=.env.e2e-072 scripts/e2e-meta-lenta.mjs; echo "exit=$?"` → `exit=0`.
  7. Para la app. `git status --short` → vacío.

## Fase 7 · `resultados` y una sede a cualquier hora [E1]

- [ ] **T23** [P] · Horario siempre abierto. *Necesita: Q06*
  - **Archivos**: `scripts/lib/horario-e2e.mjs` (nuevo), `tests/unit/horario-e2e.test.ts` (nuevo).
  - **Qué hacer**: [plan § 10.3](plan.md#103-scriptslibhorario-e2emjs-y-resultados-e1).
  - **Prueba primero**:
    - «072 zonaDondeEsMediodia»: `2026-12-19T00:10:00Z` → `"Etc/GMT-12"`;
      `T12:00:00Z` → `"Etc/GMT"`; `T13:00:00Z` → `"Etc/GMT+1"`;
      `T23:59:00Z` → `"Etc/GMT+11"`.
    - «072 en esa zona son las 12»: para cada hora UTC de 0 a 23, la hora de
      `Intl.DateTimeFormat("en-GB", { timeZone: zona, hour: "2-digit", hourCycle: "h23" })`
      es `"12"`, salvo a las 0 UTC, que da `"12"` con `Etc/GMT-12`.
    - «072 el horario pasa el esquema»: `horarioSchema.safeParse(horarioSiempreAbierto(new Date("2026-12-19T15:00:00Z"))).success`
      es `true` (importa `horarioSchema` de `@/server/equipo/validacion-operacion`).
    - «072 cuerposParaAbrir»: con
      `{ sedes: [{ id: "sd_1", nombre: "Centro", modoReparto: "shared", cupo: 3, horario: { umbralMinutos: 40 } }], recepcion: { phoneNumberId: "PN", displayPhoneNumber: null, horario: { umbralMinutos: 25 } } }`
      → dos cuerpos: `tipo "sede"` con `sedeId "sd_1"`, `modoReparto "shared"`,
      `cupo 3`, `horario.umbralMinutos 40`; y `tipo "recepcion"` con
      `horario.umbralMinutos 25`. Con `recepcion: null` → un cuerpo.
  - **Commit**: `test(072): ayuda para abrir el horario de atención durante un guion`

- [ ] **T24** · `resultados` y `roles-sedes-unica` a cualquier hora. *Necesita: T20, T22, T23*
  - **Archivos**: `scripts/e2e-resultados.mjs`, `scripts/e2e-roles-sedes-unica.mjs`.
  - **Qué hacer**: los tres puntos de `resultados` y el de
    `roles-sedes-unica` de [plan § 10.3](plan.md#103-scriptslibhorario-e2emjs-y-resultados-e1).
    Ninguna comprobación existente cambia de valor esperado ni se borra.
  - **Commit**: `test(072): resultados y roles-sedes-unica dan verde a cualquier hora`

- [ ] **Q09** · Verificar T23 y T24. *Necesita: T23, T24, Q08*
  1. `pnpm test tests/unit/horario-e2e.test.ts` → salida 0.
  2. `git diff <hash de T24>~1 <hash de T24> -- scripts/e2e-resultados.mjs | grep "^-.*ok("` → nada
     (no se quitó ningún `ok(`).
  3. Base nueva (Q01, paso 5); arranca la app (Q01, paso 7);
     `node --env-file=.env.e2e-072 scripts/e2e-resultados.mjs; echo "exit=$?"` → `exit=0` (E1.1).
  4. Sin rehacer la base:
     `node --env-file=.env.e2e-072 scripts/e2e-recordatorios.mjs | tail -1` →
     `N/N comprobaciones OK`; y otra vez
     `node --env-file=.env.e2e-072 scripts/e2e-resultados.mjs; echo "exit=$?"` → `exit=0` (E1.2).
  5. Para la app. `roles-sedes-unica` exige una base cuyo nombre termine en
     `_pruebas`:
     `sed 's#/vocero_072_e2e#/vocero_072_unica_pruebas#' .env.e2e-072 > .env.e2e-072-unica && chmod 600 .env.e2e-072-unica`.
     Base nueva con el comando del paso 5 de Q01 cambiando
     `--env-file=.env.e2e-072` por `--env-file=.env.e2e-072-unica` (las dos
     veces). Arranca la app con ese archivo (paso 7 de Q01, mismo cambio) y
     `node --env-file=.env.e2e-072-unica scripts/e2e-roles-sedes-unica.mjs; echo "exit=$?"` → `exit=0`.
  6. Para la app. `git status --short` → vacío.

## Fase 8 · Cualquier orden [E2]

- [ ] **T25** [P] · Lista de guiones. *Necesita: Q06*
  - **Archivos**: `scripts/lib/suites-e2e.mjs` (nuevo), `tests/unit/suites-e2e.test.ts` (nuevo).
  - **Qué hacer**: [plan § 10.4](plan.md#104-corredor-en-orden-e21-y-e3), la parte pura.
  - **Prueba primero**: «072 leerOrden» (`[]` → `ORDEN_POR_DEFECTO`;
    `["--", "bajas,resultados"]` → `["bajas", "resultados"]`; `["nada"]` y
    `["bajas,bajas"]` lanzan); «072 entornoDeSuite» (`resultados` trae
    `E2E_VACIAR_BASE: "si"` y su `BRAIN_DISPATCH_URL`;
    `recordatorios-sin-agenda` trae `DEV_LOG` igual a `logDelServidor`);
    «072 revisarEntorno» (un entorno bueno → `[]`; con `BRAIN_DISPATCH_URL`
    → incluye `Quita BRAIN_DISPATCH_URL`; con `DATABASE_URL` remota o
    terminada en `vocero_072_e2e` → incluye
    `DATABASE_URL debe ser local y terminar en _pruebas`); «072 cada guion
    existe» (`existsSync` de cada `SUITES[n].guion`).
  - **Commit**: `test(072): lista de guiones E2E y su entorno para correrlos en orden`

- [ ] **T26** · El corredor. *Necesita: T25*
  - **Archivos**: `scripts/e2e-en-orden.mjs` (nuevo), `tests/e2e/us-en-orden.md` (nuevo), `package.json`.
  - **Qué hacer**: el corredor de [plan § 10.4](plan.md#104-corredor-en-orden-e21-y-e3);
    en `package.json`, `"test:e2e:en-orden": "node --env-file=.env scripts/e2e-en-orden.mjs"`.
    En el `.md`: cómo se corre con `.env.e2e-072-orden` (Q10, paso 2: base
    `_pruebas` y sin las líneas `BRAIN_`, porque el corredor las pone por
    guion).
  - **Commit**: `test(072): corredor que encadena los guiones E2E sobre una sola base`

- [ ] **Q10** · Verificar el corredor. *Necesita: T25, T26, Q09*
  1. `pnpm test tests/unit/suites-e2e.test.ts` → salida 0.
  2. El corredor exige una base `_pruebas` (por `roles-sedes-unica`) y un
     archivo sin `BRAIN_`:
     `sed -e 's#/vocero_072_e2e#/vocero_072_orden_pruebas#' -e '/^BRAIN_/d' .env.e2e-072 > .env.e2e-072-orden && chmod 600 .env.e2e-072-orden`.
     App parada. Base nueva con el comando del paso 5 de Q01 cambiando las
     dos veces `--env-file=.env.e2e-072` por `--env-file=.env.e2e-072-orden`
     (este cambio vale para «base nueva» en Q11 y Q13).
  3. `node --env-file=.env.e2e-072-orden scripts/e2e-en-orden.mjs recordatorios,meta-lenta,panel-contacto; echo "exit=$?"` → `exit=0`.
  4. `node --env-file=.env.e2e-072-orden scripts/e2e-en-orden.mjs nada; echo "exit=$?"` → `exit=1` con la lista de nombres válidos.
  5. `lsof -tiTCP:3260 -sTCP:LISTEN | wc -l` → `0` (el corredor no deja la app viva).

## Fase 9 · Comprobaciones que pueden fallar [E3]

- [ ] **T27** · Control positivo del guion sin agenda. *Necesita: T19*
  - **Archivos**: `src/instrumentation-node.ts`, `scripts/e2e-recordatorios-sin-agenda.mjs`.
  - **Qué hacer**: la fila del guion sin agenda en [plan § 10.4](plan.md#104-corredor-en-orden-e21-y-e3).
    Es la única comprobación existente que se reemplaza en el Tramo B; el
    commit lo dice.
  - **Commit**: `test(072): el guion sin agenda exige ver «recordatorios de cita: apagados»`

- [ ] **T28** · Anclas y limpieza en recordatorios y citas-meet. *Necesita: T19, T22*
  - **Archivos**: `scripts/e2e-recordatorios.mjs`, `scripts/e2e-citas-meet.mjs`.
  - **Qué hacer**: las tres filas restantes de la tabla de higiene de
    [plan § 10.4](plan.md#104-corredor-en-orden-e21-y-e3).
  - **Commit**: `test(072): comprobaciones con control positivo y plantilla que siempre se reaprueba`

- [ ] **Q11** · Verificar T27 y T28. *Necesita: T27, T28, Q10*
  1. Corre con el corredor (`.env.e2e-072-orden`, base nueva):
     `recordatorios-sin-agenda,citas-meet,recordatorios` → `exit=0`.
  2. `grep "recordatorios de cita: apagados (AGENDA=off)" scratch/e2e-en-orden/*/1-recordatorios-sin-agenda.servidor.log | wc -l` → `1` o más.

## Fase 10 · Trampa de foco [P3]

- [ ] **T29** [P] · El foco no sale del diálogo de confirmar. *Necesita: Q06*
  - **Archivos**: `src/lib/foco.ts` (nuevo),
    `src/components/bookings/confirmar-cambio-cita.tsx`,
    `tests/unit/foco.test.ts` (nuevo).
  - **Qué hacer**: [plan § 10.5](plan.md#105-trampa-de-foco-p3).
  - **Prueba primero**: «072 destinoDelTab» con las cinco reglas del plan
    (`total 0` → `null`; `actual -1` hacia adelante → `0` y hacia atrás →
    `total - 1`; último hacia adelante → `0`; primero hacia atrás →
    `total - 1`; en medio → `null`).
  - **Commit**: `feat(072): Tab y Shift+Tab no salen del diálogo de confirmar una cita`

- [ ] **T30** · El guion lo comprueba. *Necesita: T28, T29*
  - **Archivo**: `scripts/e2e-recordatorios.mjs`.
  - **Qué hacer**: `fueraDelDialogo` y su `ok("P3.1 …")` en `seccionAvisosUI`
    ([plan § 10.5](plan.md#105-trampa-de-foco-p3)), con el diálogo de
    cancelar abierto, antes de «Volver».
  - **Commit**: `test(072): el guion comprueba la trampa de foco del diálogo`

- [ ] **Q12** · Verificar T29 y T30. *Necesita: T29, T30, Q11*
  1. `pnpm test tests/unit/foco.test.ts` → salida 0.
  2. Base nueva, app arriba: `node --env-file=.env.e2e-072 scripts/e2e-recordatorios.mjs > scratch/q12.log 2>&1; echo "exit=$?"; grep -c "  OK  P3.1" scratch/q12.log` → `exit=0` y `1`.
  3. Control negativo: `git revert --no-commit <hash de T29>`, reinicia la
     app, corre el paso 2 → `FAIL P3.1`. `git revert --abort`; `git status --short` → vacío.

## Fase 11 · Cierre del Tramo B

- [ ] **T31** · Documentación del Tramo B. *Necesita: Q12*
  - **Archivos**: `CHANGELOG.md`, `AGENTS.md`.
  - **Qué hacer**: en «## Sin publicar» del `CHANGELOG.md`, «### Cambiado»
    (créalo si no existe): «`test:e2e:bajas` ya no vacía la base sin
    `E2E_VACIAR_BASE=si` (072).» y «Nuevo `pnpm test:e2e:en-orden`: corre los
    guiones de la agenda en el orden dado sobre una sola base (072).». En
    `AGENTS.md`, en la fila de `pnpm test:e2e` de la tabla de comandos,
    añade `test:e2e:en-orden`.
  - **Commit**: `docs(072): changelog y AGENTS del corredor de guiones`

- [ ] **Q13** · Verificación final del Tramo B. *Necesita: T31*
  1. `pnpm typecheck && pnpm lint && pnpm build && pnpm test` → salida 0 (app parada).
  2. Base nueva. `node --env-file=.env.e2e-072-orden scripts/e2e-en-orden.mjs; echo "exit=$?"` → `exit=0` (todos, orden por defecto).
  3. Base nueva. `node --env-file=.env.e2e-072-orden scripts/e2e-en-orden.mjs panel-contacto,resultados,recordatorios,bajas,meta-lenta,calendario,recordatorios-sin-agenda,citas-meet,templates-multivar,roles-sedes-unica; echo "exit=$?"` → `exit=0`.
  4. `git status --short` → vacío.

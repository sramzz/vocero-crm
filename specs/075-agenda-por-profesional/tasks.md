# Tareas 075 — Agenda por profesional

[Spec](spec.md) · [Plan](plan.md) · [Modelo de datos](data-model.md) ·
[Contrato](contracts/agenda-profesionales.md) · [Guía rápida](quickstart.md) ·
[Guiones E2E](e2e.md) · [Encargo Nea](nea.md)

> **Rehecha el 20 de diciembre de 2026 para que nadie pruebe a mano.** El
> diseño no cambió. Cambió cómo se verifica: cada criterio de la spec tiene
> una prueba unitaria con nombre o una comprobación E2E con etiqueta que sale
> distinto de cero si falla ([Trazabilidad](#trazabilidad)); las `Q` solo
> corren comandos; las `T` grandes se partieron en commits de hasta unos 3
> archivos ([Renumeración](#renumeración)). Lo construyen agentes sin una
> persona al lado; el dueño solo hace lo de la fase 11.

## Cómo leer esta lista

- **T·· = desarrollo. Q·· = verificación. O·· = operación** (Coolify, Meta y
  la clínica: el dueño o el agente `deploy-ops`). Cada `T` está cubierta por
  una `Q`. Quien hace una `T` no marca su `Q`.
- **«Necesita»**: lo que debe estar hecho antes de empezar. Una `T` partida
  (`T12a`, `T12b`…) cuenta como hecha cuando están todas sus partes; las
  partes van en orden y la primera hereda el «Necesita» de la tarea. No hay
  ciclos.
- **[P]**: se puede **escribir** a la vez que las demás [P] de su fase; dos
  tareas [P] nunca tocan el mismo archivo. Todas son también seguras una
  detrás de otra en la misma copia. **Ninguna tarea que corre la app o la
  base es [P]**: puerto 3260 y `vocero_075_e2e` son uno solo.
- **Entre corchetes**, los criterios de la [spec](spec.md#historias-y-criterios)
  que la tarea sirve (`[C1]`, `[M5]`…).
- **Dónde se trabaja**: en la rama `075-agenda-por-profesional`, que crea quien
  orquesta desde esta rama de documentos. Sin ramas por tarea, sin PR, **sin
  `push`** (el `push` es de la O03).
- **Cada `T` dice al principio su «Entrega»**: los archivos que toca, la
  prueba que la demuestra y el mensaje del commit. Si una `T` está partida,
  la entrega lista sus partes con una casilla cada una; los «pasos» se
  refieren a los de **Qué hacer**.
- **Ritual de cada `T`** (y de cada parte):
  1. Si es código puro, escribe primero la prueba y córrela: debe fallar.
     Guarda esa salida.
  2. Escribe el código hasta que la prueba pase.
  3. `pnpm typecheck && pnpm lint && pnpm test` en verde.
  4. **Un commit** con el mensaje exacto de la entrega, en español, que
     termina con una línea en blanco y
     `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Solo los
     archivos de la entrega (`git add <archivos>`, nunca `git add -A`).
  5. Si no se pudo cerrar, no hagas commit: deja escrito qué falló.
  6. Tamaño: unos 150 líneas cambiadas. Si crece, parte la tarea en otra
     letra (`T21e`) antes de seguir y anótalo en la entrega. Excepción: lo
     que se pega literal del [data-model](data-model.md) (T02, T04, T05).
- **Ritual de cada `Q`**: corre los comandos en orden. Cada uno dice qué debe
  salir. Si algo sale distinto, la `Q` está en rojo: anota el comando y su
  salida, y la `T` vuelve a quien la hizo. **Ninguna `Q` pide mirar la
  pantalla**; lo que se ve lo afirman los guiones de Playwright.
- **Un archivo de pruebas suelto**: `pnpm test tests/unit/<archivo>.test.ts`,
  **sin `--`** (con `--`, pnpm le pasa todo a vitest y corre la suite entera).
- **Un guion que falla al iniciar sesión con 429** chocó con el límite de
  inicios (10 cada 10 minutos por IP), que vive en memoria. Reinicia la app
  (Q01, pasos 9 y 11) y vuelve a correrlo.
- **`pnpm build` y `next dev` comparten `.next/`.** Corre `pnpm build` con la
  app parada.

### Reglas para todas las tareas

1. **No inventes firmas.** Los nombres de funciones, tipos, rutas, textos y
   códigos de error están en [plan.md](plan.md), [data-model.md](data-model.md),
   el [contrato](contracts/agenda-profesionales.md) y [e2e.md](e2e.md). Si una
   tarea dice «firma en plan § 5», cópiala de ahí.
2. **Anclas, no números de línea.** El código se señala por el nombre de la
   función o por una línea citada. Búscalo con `grep -n`.
3. **Toda consulta pasa por `scoped()`** (`src/lib/db/tenant.ts`), con
   `organizationId`.
4. **Las pruebas unitarias no usan Postgres.** Simulan módulos con `vi.mock`
   por su alias. Copia el patrón de `tests/unit/agenda-sede.test.ts`
   (servicio) y de `tests/unit/bot-availability-date.test.ts` (ruta; importa
   la ruta dentro de `beforeAll(…, 60_000)`). Por eso cada regla se escribe
   como **función pura** con su prueba; el SQL, las restricciones y la
   carrera los prueban los guiones de [e2e.md](e2e.md).
5. **Las dos banderas se simulan, no se leen.** En cada prueba:
   `vi.mock("@/server/agenda/flag", …)` y
   `vi.mock("@/server/agenda/profesionales/flag", …)`. La prueba debe pasar
   igual con `AGENDA=on PROFESIONALES=on pnpm test` y con `pnpm test`.
6. **Nombres de casos.** Los casos que la [tabla de trazabilidad](#trazabilidad)
   nombra se llaman **exactamente** así (empiezan por `075 <criterio> `): la
   Q11 los busca con `grep -rF`. El resto, libre.
7. **Ruta nueva = bandera en la primera línea del handler**, dentro de
   `withAuth`, igual que `src/app/api/bookings/route.ts`:
   `if (!profesionalesEnabled()) return profesionalesDisabledResponse();`.
   Resultado: sin sesión, 401; con sesión y la bandera apagada, 404.
8. **Textos en pantalla**: en español, de «tú», y las palabras Doctor /
   Consultorio / Tipo de cita salen de `useVocabulario()` (desde T14). Nunca
   un artículo o adjetivo pegado a la palabra («Agregar doctor», no «Nuevo
   doctor»). Los guiones de pantalla buscan **esos** textos: si cambias uno,
   cambia también el guion y [e2e.md](e2e.md).
9. **No toques** `src/server/agenda/availability.ts` (el motor de hoy). El
   motor nuevo vive en `src/server/agenda/profesionales/`.
10. **Nombres de pruebas**: `tests/unit/profesionales-<tema>.test.ts`.
11. **Secretos**: nunca imprimas valores de `.env` ni de `.env.e2e-075`. Los
    archivos `.env*`, `scratch/` y `.dev-media/` están en `.gitignore`:
    nunca los añadas a un commit.
12. **Firmas que ya existen y engañan** (compruébalas al usarlas):
    - `zonedWallClockToUtc(dia, "HH:mm", tz)` devuelve `Date | null`, no
      milisegundos: usa `.getTime()` y descarta el `null`.
    - `weekdayKeyOf(diaISO, tz)` recibe un día `YYYY-MM-DD` **y** la zona.
      Para un `Date`: primero `dayIsoInTz(fecha, tz)`.
    - `timeInTz(iso, tz)` recibe un texto ISO: `fecha.toISOString()`.
    - `isValidInterval({ start, end })` usa `start` / `end`, no `inicio` / `fin`.
    - `tieneCapacidad(rol, cap)` solo es `true` con alcance `"organizacion"`.
      Para «en cualquier ámbito» lee `actor.politica[cap]`.
    - `conversacionVisible(...)` y `contactoVisible(...)` devuelven una
      condición SQL para meter en un `where`, no un booleano.
    - `eventoVisible(...)` devuelve el evento o `null`.
    - En `queries.ts`, `Row.puedeGestionar` → `canManageLink` ya existe y
      significa «puede gestionar el **enlace**». No es el `puedoGestionar`
      nuevo.
    - `reclamarEnvio` (`src/server/recordatorios/envio.ts`) tiene dos
      acciones: `"enviar"` inserta con `ON CONFLICT DO NOTHING`;
      `"reintentar"` retoma una fila en estado `reintentar`.
    - El error de una ruta llega como `{ error: { code, message } }`: en
      pruebas y guiones se compara `json.error.code`.

## Entorno de pruebas

Comprobado el 20 de diciembre de 2026 en esta máquina (sin arrancar la app):

- Postgres 16 de Homebrew en `127.0.0.1:5432`:
  `pg_isready -h 127.0.0.1 -p 5432` → `accepting connections`. La extensión
  `btree_gist` está disponible y es `trusted`, así que el dueño de la base
  (un rol sin superusuario) puede crearla en la migración.
- **No** se usa el `localhost:5433` con `postgres:postgres` que citaban la
  guía rápida y la cabecera de `scripts/lib/cerebro-falso.mjs`: ese puerto no
  responde.
- El `.env` con permiso para crear roles vive en la **copia principal** del
  repositorio, no en las copias de trabajo (`git worktree`). Q01 lo encuentra
  con `git worktree list --porcelain | head -1 | cut -d' ' -f2` y lo usa
  **solo en memoria** para crear el rol `vocero_e2e_075` (con `CREATEDB` y
  clave nueva) y la base `vocero_075_e2e`. `.env.e2e-075` no copia ningún
  valor de `.env`.
- Si la copia no tiene `node_modules`: `pnpm install --frozen-lockfile`.
- App en `http://localhost:3260`. `BRAIN_DISPATCH_URL` apunta a
  `127.0.0.1:3261`; ningún guion de la 075 levanta ahí el cerebro falso.
- Chromium de Playwright ya descargado:
  `PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell`.
- Los `pnpm test:e2e:*` usan `.env`. En la 075, los guiones se corren con
  `node --env-file=.env.e2e-075 scripts/<guion>.mjs`.
- **Bases**: `vocero_075_e2e` (la de los guiones de la 075, una sola
  organización), `vocero_075_migracion` (la del guion de migración) y
  `vocero_075_r_<guion>` (una por guion de regresión). Todas las crea y
  borra el rol `vocero_e2e_075`.

Líneas base: **las toma Q01** y quedan en `scratch/q01-<guion>.log` (salida
entera) y `scratch/q01-<guion>.fallos` (sus `FAIL`, ordenados), para
`calendario`, `citas-meet`, `recordatorios`, `bajas` y `selftest`, cada uno
sobre una base nueva y sin la 075. Más tarde, «igual que la línea base»
quiere decir: `diff scratch/q01-<guion>.fallos <los FAIL de ahora>` no
imprime nada. Un guion que en la línea base ya tenía `FAIL` no bloquea la
075 por esos `FAIL`.

## Orden y paralelismo

```text
Q01 ─┬─ T01 [P] ─┐
     ├─ T02 [P] ─┤
     ├─ T03 [P] ─┼─ T04 ─ T05 ─ T64 ─ Q02 ─┐
     └─ T63 [P] ─┘                          │
Q02 ─┬─ T06 ─┬─ T08…T11 [P] ─┐              │
     ├─ T07 ─┘               ├─ T15…T17 [P] ┤
     ├─ T12 [P] ─────────────┤              ├─ T66, T67 ─ Q03   (H1)
     ├─ T13 ─ T14 ───────────┘              │
     └─ T65 [P] ────────────────────────────┘
Q03 ─ T18 [P], T19 [P], T20 ─ T21 ─ T22 ─ T68, T69 ─ Q04          (H2)
Q04 ─ T23 ─ T24 ─ T25 ─┬─ T27 ─ T28 ─ T30 ─ T31 ─┬─ T33 ─ T35 ─ T70…T73 ─ Q05 (H3)
      T26, T29, T32 [P]┘                         └─ T34 ┘
Q05 ─ T36 ─ T37 ─ T38 ─ T74 ─ Q06                                 (H4)
Q06 ─ T39 ─ T40 ─ T41 ─ T42 ─ T43 ─ T75, T76 ─ Q07
Q07 ─ T44 ─ T45 ─ T46 ─ T47 [P], T48 [P], T61 [P] ─ T77, T78 ─ Q08 (H5)
Q08 ─ T49 ─ T50 ─ T51 ─ T52 ─ T79 ─ T80 ─ T81 ─ Q09                (H6)
Q09 ─ T53 ─ T62 ─ T54 ─ T55 ─ T56 ─ T82 ─ T83 ─ T84 ─ T85 ─ Q10    (H7)
Q10 ─ T60 [P], T86 ─ T87 ─ Q11                                    (H8)
Q11 ─ O03 ─ O04 ─ O05 ─ O06                                       (H9)
O01 y O02: desde el primer día, en paralelo con todo.
```

- **Solo unitarias, sin app ni base** (se pueden repartir entre varias
  sesiones a la vez, cada una en su copia de trabajo): todas las `T` de
  código (T01–T62) salvo T05, más T63 y T79 (bibliotecas con prueba
  unitaria).
- **Necesitan Postgres pero no la app**: T05 (migra `vocero_075_e2e` con la
  app parada) y Q02 (usa `vocero_075_migracion`).
- **Necesitan la app y la base, y van solas**: Q01, Q03–Q11. Las `T` que
  escriben guiones (T64–T87) se escriben sin la app; las corre su `Q`.

## Renumeración

| Antes | Ahora | Por qué |
|---|---|---|
| T01…T56, T60, T61, T62 | las mismas, partidas en letras donde hacía falta (`T12` → `T12a`, `T12b`, `T12c`) | un commit de hasta unos 3 archivos; la letra conserva las referencias |
| T57, T58 (guion E2E en dos mitades) | T64–T85 | un guion por superficie, una sección por historia, un commit cada una ([e2e.md](e2e.md)) |
| T59 (sin bandera y guion en prosa) | T86, T87 | — |
| — | T63, T65, T79 | bibliotecas de los guiones (T63 y T79 con prueba unitaria) |
| — | T64 | guion de la migración (antes, pasos a mano de la Q02) |
| Q01 | Q01 | ahora prepara el entorno 075 y la línea base |
| Q02 | Q02 | la migración la prueba un guion |
| Q03, Q04, Q05 | Q03 | hito H1 |
| Q06, Q07 | Q04 | hito H2 |
| Q08, Q09, Q10, Q11 | Q05 | hito H3 |
| Q12 | Q06 | hito H4 |
| Q13 | Q07 | — |
| Q14, Q15 | Q08 | hito H5 |
| Q16, Q17 | Q09 | hito H6 |
| Q18, Q19 | Q10 | hito H7 |
| Q20, Q21 | Q11 | hito H8 |
| O01, O02 | O01, O02 | — |
| O03, O04 | O03 | respaldo, despliegue y restricciones |
| O05, O06 | O04 | cargar la clínica y la plantilla |
| O07, O08 | O05 | Nea y encender |
| O09 | O06 | cierre |

### Hitos

| Hito | Qué queda funcionando | Al cerrar |
|---|---|---|
| H1 | La base y el catálogo (doctores, consultorios, tipos de cita, sedes) | Q03 |
| H2 | Horarios y ausencias de cada doctor | Q04 |
| H3 | El motor: se agenda por doctor desde el chat y no hay doble reserva | Q05 |
| H4 | El cerebro agenda con doctor y tipo de cita | Q06 |
| H5 | Citas por doctor, reasignar, doctor habitual | Q08 |
| H6 | La cuenta del doctor | Q09 |
| H7 | Solicitudes de cambio, pendientes y avisos | Q10 |
| H8 | Guiones E2E verdes y documentación | Q11 |
| H9 | Oral 10 agenda por doctor en producción | O06 |

### Datos de prueba

Los de [quickstart § 2](quickstart.md#2-datos-de-prueba-los-mismos-para-todos),
cargados por los guiones con `prepararBase()` y compañía
([e2e.md § 3](e2e.md#3-datos-la-clínica-de-prueba)). Base local
`vocero_075_e2e`, app en `http://localhost:3260`.

---

## Fase 0 · Entorno y preparación

- [x] **Q01** · Entorno de verificación y línea base. *Necesita: —*
  1. `git branch --show-current` → `075-agenda-por-profesional`.
     `git status --short` → vacío.
  2. `test -d node_modules || pnpm install --frozen-lockfile` → sale 0.
  3. `pg_isready -h 127.0.0.1 -p 5432` → `127.0.0.1:5432 - accepting connections`.
  4. Crea `scratch/preparar-e2e-075.mjs` con este contenido (la carpeta
     `scratch/` está ignorada; dentro del repositorio, `import "postgres"`
     encuentra `node_modules`):

     ```js
     // 075 · Q01 — Prepara el rol, la base y el archivo de entorno de las pruebas E2E.
     // Se corre con: node --env-file=<copia principal>/.env scratch/preparar-e2e-075.mjs
     // Del .env solo usa DATABASE_URL, en memoria, para crear un rol propio. No imprime ningún valor.
     import { randomBytes } from "node:crypto";
     import { existsSync, writeFileSync } from "node:fs";
     import postgres from "postgres";

     const ARCHIVO = ".env.e2e-075";
     const ROL = "vocero_e2e_075";
     const BASE = "vocero_075_e2e";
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
       PROFESIONALES: "on",
       AGENT_COALESCE_MS: "1500",
       MEDIA_DIR: "./.dev-media/e2e-075",
       BRAIN_DISPATCH_URL: "http://127.0.0.1:3261/vocero/dispatch",
     };
     writeFileSync(ARCHIVO, Object.entries(variables).map(([k, v]) => `${k}=${v}`).join("\n") + "\n", { mode: 0o600 });
     console.log(`listo: rol ${ROL}, base ${BASE}, ${ARCHIVO} con ${Object.keys(variables).length} variables`);
     ```

  5. ```bash
     RAIZ=$(git worktree list --porcelain | head -1 | cut -d' ' -f2)
     test -f "$RAIZ/.env" && echo hay-env
     node --env-file="$RAIZ/.env" scratch/preparar-e2e-075.mjs
     git check-ignore -q .env.e2e-075 && echo ignorado
     ```
     → `hay-env`, `listo: rol vocero_e2e_075, base vocero_075_e2e, .env.e2e-075 con 24 variables`
     e `ignorado`. (Antes de la T01, `PROFESIONALES=on` no hace nada.)
  6. **Ayudantes.** Crea estos siete archivos en `scratch/` (las `Q` los usan
     siempre; ninguno imprime secretos):

     `scratch/url-075.sh` — la URL de la base dada, con el rol de la 075:

     ```bash
     #!/bin/sh
     node --env-file=.env.e2e-075 -e 'const u=new URL(process.env.DATABASE_URL); u.pathname="/"+process.argv[1]; console.log(u.toString())' "$1"
     ```

     `scratch/base-075.sh` — borra, crea y migra una base `vocero_075_*`
     (con `vacia` como segundo argumento, no la migra):

     ```bash
     #!/bin/sh
     # Uso: sh scratch/base-075.sh [base] [vacia]
     set -e
     B="${1:-vocero_075_e2e}"
     case "$B" in vocero_075_*) ;; *) echo "solo bases vocero_075_*"; exit 1;; esac
     NOMBRE="$B" node --env-file=.env.e2e-075 --input-type=module -e '
     import postgres from "postgres";
     const u = new URL(process.env.DATABASE_URL); const b = process.env.NOMBRE; u.pathname = "/postgres";
     const sql = postgres(u.toString(), { max: 1, onnotice: () => {} });
     await sql.unsafe(`DROP DATABASE IF EXISTS ${b} WITH (FORCE)`); await sql.unsafe(`CREATE DATABASE ${b}`); await sql.end();
     console.log("base nueva", b);'
     [ "$2" = "vacia" ] && exit 0
     DATABASE_URL=$(sh scratch/url-075.sh "$B") node node_modules/drizzle-kit/bin.cjs migrate 2>&1 | grep -o "migrations applied successfully"
     ```

     `scratch/app-075.sh` — arranca la app contra una base y espera a
     `/api/health`; lo que va después de la base son variables que ganan a
     las del archivo (`--env-file` no pisa el entorno del proceso):

     ```bash
     #!/bin/sh
     # Uso: sh scratch/app-075.sh <log> [base] [VAR=valor…]
     LOG="$1"; B="${2:-vocero_075_e2e}"
     if [ $# -ge 2 ]; then shift 2; else shift 1; fi
     env DATABASE_URL="$(sh scratch/url-075.sh "$B")" "$@" node --env-file=.env.e2e-075 node_modules/next/dist/bin/next dev -p 3260 > "$LOG" 2>&1 &
     for i in $(seq 1 90); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 http://localhost:3260/api/health); [ "$c" = "200" ] && break; sleep 2; done; echo "health=$c"
     ```

     `scratch/parar-075.sh` — para la app; imprime cuántos procesos quedan
     escuchando (debe ser `0`):

     ```bash
     #!/bin/sh
     lsof -tiTCP:3260 -sTCP:LISTEN | xargs kill 2>/dev/null; sleep 3; lsof -tiTCP:3260 -sTCP:LISTEN | wc -l | tr -d ' '
     ```

     `scratch/correr-075.sh` — corre un guion de la 075 **dos veces seguidas
     sobre la misma base** (regla 3 de [e2e.md](e2e.md)), con las secciones
     dadas (vacío = todas):

     ```bash
     #!/bin/sh
     # Uso: sh scratch/correr-075.sh <guion sin .mjs> <prefijo de log> [secciones]
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     for n in 1 2; do
       SECCIONES="$3" node --env-file=.env.e2e-075 scripts/$1.mjs > scratch/$2-$n.log 2>&1
       echo "$2 corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/$2-$n.log)"
     done
     ```

     `scratch/pantallas-075.sh` — el guion de pantallas **entero**, dos
     corridas sobre la misma base **reiniciando la app entre una y otra**
     (añadido al cerrar el hito H7). `next dev` se reinicia solo al llegar
     al 80 % de su memoria —más o menos una corrida completa y un poco— y,
     si lo hace con una página a medio cargar, esa página se queda sin sus
     datos y la fila se cae. La biblioteca repite las llamadas de `api()` y
     las navegaciones cortadas, pero eso no lo puede arreglar. Arranca y
     para la app él mismo (no la arranques antes):

     ```bash
     #!/bin/sh
     # Uso: sh scratch/pantallas-075.sh <prefijo de log> [secciones] [base]
     cd "$(dirname "$0")/.." || exit 1
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     P="$1"; S="$2"; B="${3:-vocero_075_e2e}"
     for n in 1 2; do
       [ "$(lsof -tiTCP:3260 -sTCP:LISTEN | wc -l | tr -d ' ')" = 0 ] || { sh scratch/parar-075.sh > /dev/null; sleep 2; }
       sh scratch/app-075.sh scratch/app-$P-$n.log "$B" > /dev/null
       SECCIONES="$S" node --env-file=.env.e2e-075 scripts/e2e-profesionales-pantallas.mjs > scratch/$P-$n.log 2>&1
       echo "$P corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/$P-$n.log)"
       sh scratch/parar-075.sh > /dev/null; sleep 2
     done
     ```

     `scratch/regresion-075.sh` — los guiones de regresión, cada uno sobre su
     base nueva, con la app arrancada contra ella:

     ```bash
     #!/bin/sh
     # Uso: sh scratch/regresion-075.sh <prefijo>   (q01, q05, q11)
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     for G in calendario citas-meet recordatorios bajas selftest; do
       B=vocero_075_r_$(echo $G | tr - _)
       sh scratch/base-075.sh $B > /dev/null
       sh scratch/app-075.sh scratch/app-$1-$G.log $B > /dev/null
       DATABASE_URL=$(sh scratch/url-075.sh $B) node --env-file=.env.e2e-075 scripts/e2e-$G.mjs > scratch/$1-$G.log 2>&1
       echo "$G exit=$? $(tail -1 scratch/$1-$G.log)"
       grep "  FAIL" scratch/$1-$G.log | sort > scratch/$1-$G.fallos
       sh scratch/parar-075.sh > /dev/null
     done
     ```

     Y `scratch/commits-075.sh` — dice qué commits de las tareas dadas faltan
     en la rama (una tarea partida incluye todas sus letras):

     ```bash
     #!/bin/sh
     # Uso: sh scratch/commits-075.sh T01 T02 …   → nada si están todos
     LOG=$(git log --format=%s codex/coolify-deploy..HEAD)
     awk '
       /^ *- \[[ x]\] \*\*T[0-9]+[a-z]?\*\*/ { id=$0; sub(/^ *- \[[ x]\] \*\*/, "", id); sub(/\*\*.*/, "", id) }
       /commit `/ { m=$0; sub(/.*commit `/, "", m); sub(/`.*/, "", m); print id "|" m }
     ' specs/075-agenda-por-profesional/tasks.md | while IFS="|" read -r id msg; do
       for t in "$@"; do
         case "$id" in "$t"|"$t"[a-z]) printf '%s\n' "$LOG" | grep -qxF "$msg" || echo "falta: $id $msg";; esac
       done
     done
     ```

  7. `sh scratch/base-075.sh` → `base nueva vocero_075_e2e` y
     `migrations applied successfully`.
  8. Gate, con la app parada:
     `pnpm typecheck && pnpm lint && pnpm test > scratch/q01-test.log 2>&1; echo "exit=$?"; grep -E "Test Files|Tests " scratch/q01-test.log`
     → `exit=0`; los dos números quedan en el log para comparar. Después
     `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0`.
  9. **Arranque**: `sh scratch/app-075.sh scratch/app-q01.log` → `health=200`;
     `grep "\[boot\]" scratch/app-q01.log` incluye
     `[boot] recordatorios de cita: un barrido cada 5 minutos`;
     `sh scratch/parar-075.sh` → `0`.
  10. **Línea base**: `sh scratch/regresion-075.sh q01` → cinco líneas
      `<guion> exit=… <resumen>`. No hace falta que estén en verde: las `Q`
      siguientes se comparan con esto. `ls scratch/q01-*.fallos | wc -l | tr -d ' '`
      → `5`.
  11. `sh scratch/parar-075.sh` → `0`. `git status --short` → vacío.

- [x] **T01** [P] · Bandera `PROFESIONALES`. *Necesita: —*
  - **Entrega**, en 4 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T01a** · paso 1 · `src/server/agenda/profesionales/flag.ts`, `tests/unit/profesionales-flag.test.ts` · prueba: casos (a)–(d) de la Prueba · commit `feat(075): bandera PROFESIONALES`
    - [x] **T01b** · pasos 2 y 4 · `src/lib/env.ts`, `src/server/health.ts`, `tests/unit/health.test.ts` · prueba: `health.test.ts` con la llave `profesionales` (`false` sin variables; `true` con `AGENDA=on` y `PROFESIONALES=on` simuladas en el `env` que recibe `healthFeatures`) · commit `feat(075): /api/health informa la bandera de profesionales`
    - [x] **T01c** · paso 5 y la mitad del 6 (los dos compose) · `.github/workflows/ci.yml`, `docker-compose.yml`, `docker-compose.coolify.yml` · prueba: `grep -c PROFESIONALES .github/workflows/ci.yml docker-compose.yml docker-compose.coolify.yml` → `2`, `1`, `1` · commit `ci(075): la matriz y los compose pasan PROFESIONALES`
    - [x] **T01d** · paso 3 y la otra mitad del 6 · `.env.example`, `railway.toml`, `render.yaml` · prueba: `grep -c PROFESIONALES .env.example railway.toml render.yaml` → cada uno ≥ 1 · commit `docs(075): guía de la variable PROFESIONALES`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 R3 PROFESIONALES sin AGENDA queda apagada` (T01a, `tests/unit/profesionales-flag.test.ts`).
  - **Qué hacer**
    1. Crea `src/server/agenda/profesionales/flag.ts` con las tres funciones
       de [plan § 4](plan.md#4-bandera-y-modo). Declara en el archivo su
       **propia** copia de `ON_VALUES` (cópiala de
       `src/server/agenda/flag.ts`, donde es privada) y de ese archivo
       importa **solo** `agendaEnabled`. No importes `parseAgendaFlag`: tres
       pruebas existentes simulan ese módulo exportando solo `agendaEnabled`
       y `agendaDisabledResponse`, y se romperían.
       `profesionalesEnabled()` =
       `agendaEnabled() && parseProfesionalesFlag(process.env.PROFESIONALES)`.
       Lee `process.env` directo, como `agendaEnabled()`.
    2. En `src/lib/env.ts`, debajo de la entrada `AGENDA`, añade
       `PROFESIONALES: z.string().optional(),` con un comentario de 2 líneas:
       qué hace y que exige `AGENDA`.
    3. En `.env.example`, debajo de `# AGENDA=on`, añade
       `# PROFESIONALES=on` con su guía (qué enciende, que exige `AGENDA`,
       que apagada no cambia nada).
    4. En `src/server/health.ts`: añade `profesionales: boolean` a
       `HealthFeatures` y, en `healthFeatures`, calcula
       `parseAgendaFlag(env.AGENDA) && parseProfesionalesFlag(env.PROFESIONALES)`.
    5. En `.github/workflows/ci.yml`: en la matriz, añade a cada
       configuración el campo `profesionales` (`""` en `default`, `"on"` en
       `completo`) y, en el bloque `env:`, `PROFESIONALES: ${{ matrix.config.profesionales }}`.
    6. **Que la variable llegue al contenedor**: en `docker-compose.yml`
       (debajo de `AGENDA`) y en `docker-compose.coolify.yml`
       (también debajo de `AGENDA`) añade `PROFESIONALES: ${PROFESIONALES:-}`. Sin esto,
       Coolify la ignora. Menciónala también en el comentario de banderas de
       `railway.toml` y `render.yaml`.
  - **Prueba**: `tests/unit/profesionales-flag.test.ts` — (a) apagada sin
    variable; (b) `PROFESIONALES=on` sin `AGENDA` ⇒ apagada; (c) las dos ⇒
    encendida; (d) `profesionalesDisabledResponse()` es 404 sin cuerpo.
    Actualiza `tests/unit/health.test.ts` (usa `toEqual`: añade la llave).
  - **Hecho cuando**: `pnpm typecheck && pnpm lint && pnpm test` en verde, con
    y sin las variables.

- [x] **T02** [P] · Tipos compartidos y prefijos de id. *Necesita: —*
  - **Entrega** · archivos: `src/lib/agenda-profesionales.ts`, `src/lib/db/ids.ts`, `tests/unit/profesionales-tipos.test.ts` · commit `feat(075): tipos compartidos y prefijos de id`
  - **Qué hacer**
    1. Crea `src/lib/agenda-profesionales.ts` copiando **tal cual** el bloque
       de [data-model § 5](data-model.md#5-tipos-compartidos-srclibagenda-profesionalests-archivo-nuevo).
    2. En `src/lib/db/ids.ts`, añade los siete prefijos de
       [data-model § 1](data-model.md#1-prefijos-de-id-nuevos-srclibdbidsts).
  - **Prueba**: `tests/unit/profesionales-tipos.test.ts` —
    `claveEquipamiento("  Rayos  X Panorámico ")` es `"rayos x panorámico"`;
    `DIAS` tiene 7 elementos y empieza en `"mon"`; `newId("profesional")`
    empieza por `prof_`.
  - **Hecho cuando**: el archivo no importa nada de `@/server`.

- [x] **T03** [P] · Capacidades nuevas y rol `profesional` en el catálogo. *Necesita: —*
  - **Entrega** · archivos: `src/lib/auth/capacidades.ts`, `src/lib/auth/roles.ts`, `tests/unit/equipo-capacidades.test.ts` · commit `feat(075): capacidades de agenda y rol profesional en el catálogo`
  - **Qué hacer**
    1. En `src/lib/auth/capacidades.ts`: añade `"agenda.configurar"` y
       `"agenda.operar"` al tipo `Capacidad`.
    2. En `catalogo`: a `owner`, las dos con `"organizacion"`; a `supervisor`,
       las dos con `"sedes"`. `member` y `admin`, sin ellas.
    3. Añade la entrada `["profesional", {}]` al final del `Map`.
    4. En `src/lib/auth/roles.ts`, añade
       `export function esSoloProfesional(role: string | null | undefined): boolean { return role === "profesional"; }`.
    5. **No** toques todavía `src/lib/equipo.ts`: el rol no se ofrece en
       Equipo hasta la T50.
  - **Prueba**: en `tests/unit/equipo-capacidades.test.ts` añade:
    `politicaDelRol("profesional")` es `{}`; `politicaDelRol("supervisor")["agenda.operar"]`
    es `"sedes"`; `tieneCapacidad("owner", "agenda.configurar")` es `true`;
    `tieneCapacidad("member", "agenda.operar")` es `false`.
  - **Hecho cuando**: ninguna prueba existente cambia de resultado.

- [x] **T63** [P] · Fechas de los guiones. *Necesita: —*
  - **Entrega** · archivos: `scripts/lib/profesionales-fechas.mjs`, `tests/unit/profesionales-e2e-fechas.test.ts` · commit `test(075): fechas de los guiones de la agenda por profesional`
  - **Qué hacer**
    1. Crea `scripts/lib/profesionales-fechas.mjs` con las ocho funciones de
       [e2e.md § 2](e2e.md#2-bibliotecas-compartidas), sin dependencias. La
       zona es `America/Bogota`, UTC−5 sin horario de verano: `utcDe` suma
       5 h a la hora de pared; `horaDe` y `diaDe` restan 5 h.
    2. La prueba importa el `.mjs` con ruta relativa
       (`../../scripts/lib/profesionales-fechas.mjs`), como
       `tests/unit/copias-retencion.test.ts` importa
       `../../scripts/copias/respaldo.mjs`.
  - **Prueba**: `tests/unit/profesionales-e2e-fechas.test.ts` — un `it` por
    fila de la tabla de e2e.md § 2, con esas entradas y salidas. Y uno más:
    para `2026-12-21`, `2027-03-15` y `2027-07-01` a las `08:00`, `utcDe` da
    lo mismo que `zonedWallClockToUtc(dia, "08:00", "America/Bogota").toISOString()`
    de `src/lib/time/slots.ts` (si Bogotá cambiara de horario, esto lo dice).
  - **Hecho cuando**: `pnpm test tests/unit/profesionales-e2e-fechas.test.ts` verde.

- [x] **O01** [P] · ¿La base de Oral 10 admite `btree_gist`? *Necesita: —*
  Lo hace el agente `deploy-ops` (solo lectura) o el dueño.
  1. En la base de producción de Oral 10:
     `select name, installed_version, trusted from pg_available_extensions join pg_available_extension_versions using (name) where name = 'btree_gist' limit 1;`
     y `select rolsuper, rolcreatedb from pg_roles where rolname = current_user;`.
  2. Si la extensión no aparece, o no es `trusted` y el usuario no es
     superusuario: **avisa al dueño antes de seguir**; hay que crear la
     extensión con el usuario administrador de la base (O03, paso 4).
  - **Evidencia**: las dos salidas, sin la cadena de conexión.
  - **Hecho (2026-12-22), por el resultado y no por la consulta**: el token
    de Coolify no lee la base. Tras desplegar (O03), con sesión de dueño,
    `GET /api/calendar/settings` → `profesionales.requisitos` no nombra las
    restricciones: la migración 0047 creó `btree_gist` y las dos exclusiones.

---

## Fase 1 · Modelo de datos (bloquea todo lo demás)

- [x] **T04** · Esquema: tablas y columnas nuevas. *Necesita: T02*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T04a** · paso 1 y la nota de orden si hace falta · `src/lib/db/schema.ts` · prueba: `pnpm typecheck` · commit `feat(075): tablas nuevas de la agenda por profesional`
    - [x] **T04b** · pasos 2–4 · `src/lib/db/schema.ts`, `src/server/recordatorios/estado.ts` (al ampliar el `enum` de `envioCita.tipo`, `enviosDeCita` deja fuera `cambio_profesional` hasta la T40a, que quita ese filtro), las pruebas que construyen filas a mano (solo si fallan; nómbralas en el commit) · prueba: `pnpm typecheck && pnpm test` · commit `feat(075): columnas nuevas para la agenda por profesional`
  - **Qué hacer**, todo en `src/lib/db/schema.ts`:
    1. Pega las tablas de [data-model § 2](data-model.md#2-tablas-nuevas-srclibdbschemats)
       donde ahí se indica.
    2. Añade las columnas, índices y llaves de
       [data-model § 3](data-model.md#3-columnas-nuevas-en-tablas-existentes),
       tabla por tabla: `sede`, `contact`, `calendarSettings`, `booking`,
       `offeredSlot`, `ajustesRecordatorios`, `envioCita`.
    3. En `booking`, **sustituye** el `.where(...)` del índice
       `booking_org_active_slot_uq` por el nuevo. No crees un índice aparte.
    4. Si TypeScript dice «used before its declaration», aplica las dos notas
       de orden del data-model (mover el bloque 075 antes de `contact`;
       `pendienteAgenda` debajo de `offeredSlot`).
  - **Prueba**: `pnpm typecheck`. No hay prueba unitaria nueva.
  - **Hecho cuando**: `pnpm typecheck && pnpm lint && pnpm test` en verde
    (alguna prueba que construye una fila de `booking` u `offeredSlot` a mano
    puede pedir los campos nuevos: añádelos con `null` / `0`).

- [x] **T05** · Migración `0047_agenda_por_profesional`. *Necesita: T04*
  - **Entrega** · archivos: `drizzle/0047_agenda_por_profesional.sql`, `drizzle/meta/_journal.json`, `drizzle/meta/0047_snapshot.json` · commit `feat(075): migración 0047 de la agenda por profesional`
  - **Qué hacer**
    1. `pnpm db:generate --name agenda_por_profesional`. Debe crear
       `drizzle/0047_agenda_por_profesional.sql` y actualizar
       `drizzle/meta/_journal.json` (entrada `idx: 47`).
    2. Lee el SQL generado. Debe contener: 8 `CREATE TABLE`, los `ALTER TABLE
       … ADD COLUMN` del data-model § 3, `DROP INDEX "booking_org_active_slot_uq"`
       seguido de su `CREATE UNIQUE INDEX` con el `WHERE` nuevo, y las llaves
       foráneas. **Ningún** `DROP TABLE` ni `DROP COLUMN`. Si aparece uno,
       para y revisa la T04.
       **Orden** (visto al construirla el 20 de diciembre): drizzle-kit
       escribe las llaves foráneas compuestas antes que los índices únicos a
       los que apuntan, y la migración falla con `42830`. Mueve a mano
       `especialidad_org_id_uq`, `profesional_org_id_uq`, `sala_org_id_uq` y
       `servicio_org_id_uq` antes del `DROP INDEX "booking_org_active_slot_uq"`,
       con un comentario que diga por qué. Si la migración se regenera con
       otro número (porque la 076 entró antes), hay que repetirlo.
    3. Pega al final, tal cual, el bloque de
       [data-model § 4](data-model.md#4-lo-que-se-añade-a-mano-al-final-de-la-migración).
    4. Aplícala a la base local, con la app parada: `sh scratch/base-075.sh`
       (Q01, paso 6) → `migrations applied successfully`.
    5. Vuelve a migrar sin borrar:
       `DATABASE_URL=$(sh scratch/url-075.sh vocero_075_e2e) node node_modules/drizzle-kit/bin.cjs migrate`
       → no hace nada ni falla.
  - **Prueba**: la cubre `scripts/e2e-profesionales-migracion.mjs` (T64) en Q02.
  - **Hecho cuando**: las dos restricciones existen y la app arranca.

- [x] **T64** · Guion de la migración y las restricciones. *Necesita: T05, T63*
  - **Entrega** · archivos: `scripts/e2e-profesionales-migracion.mjs`, `package.json` · commit `test(075): guion E2E de la migración y las restricciones`
  - **Qué hacer**
    1. Escribe el guion de [e2e.md § 4.1](e2e.md#41-scriptse2e-profesionales-migracionmjs--sin-app):
       las 13 comprobaciones con esas etiquetas. Reutiliza la forma de
       `comprobarMigracion()` de `scripts/e2e-roles-sedes.mjs` (`mkdtemp`,
       copiar los `.sql` y un `_journal.json` filtrado,
       `migrate(drizzle(sql), { migrationsFolder })`) y `ok`/resumen de
       `scripts/e2e-panel-contacto.mjs` (copiados: la biblioteca de T65 aún
       no existe y este guion no la necesita).
    2. Guardia: `DATABASE_URL` local, nombre de base que termina en
       `_migracion` y **ninguna** tabla en `public`; si no, salida 1.
    3. Un ayudante `codigoDe(promesa)` que devuelve `e.code` del error de
       `postgres` o `null` si no lanzó.
    4. Las filas se insertan con las columnas de
       [data-model §§ 2–3](data-model.md#2-tablas-nuevas-srclibdbschemats);
       `booking` necesita además las que ya exige hoy (mira los `INSERT
       INTO booking` de `scripts/e2e-recordatorios.mjs`).
    5. En `package.json`, debajo de `"test:e2e:panel-contacto"`:
       `"test:e2e:profesionales-migracion": "node --env-file=.env scripts/e2e-profesionales-migracion.mjs"`.
  - **Prueba**: `node --check scripts/e2e-profesionales-migracion.mjs` y
    `pnpm lint`; lo corre Q02.

- [x] **Q02** · Bandera, tipos, migración y restricciones. *Necesita: T01–T05, T63, T64*
  1. `sh scratch/commits-075.sh T01 T02 T03 T04 T05 T63 T64` → nada.
  2. Con la app parada: `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"`
     → `exit=0`. `AGENDA=on PROFESIONALES=on pnpm test > /dev/null 2>&1; echo "exit=$?"`
     → `exit=0`.
  3. `pnpm test tests/unit/profesionales-flag.test.ts tests/unit/profesionales-tipos.test.ts tests/unit/equipo-capacidades.test.ts tests/unit/health.test.ts tests/unit/profesionales-e2e-fechas.test.ts`
     → `5 passed` en archivos.
  4. Lo que trae la migración:
     ```bash
     M=$(ls drizzle/*_agenda_por_profesional.sql); echo $M
     grep -c "CREATE TABLE" $M; grep -cE "DROP TABLE|DROP COLUMN" $M
     grep -o "booking_[a-z]*_sin_cruce_ex" $M | sort -u
     ```
     → `drizzle/0047_agenda_por_profesional.sql` (u otro número si la 076
     entró antes), `8`, `0`, y las dos restricciones.
  5. El guion de la migración, dos veces, cada una sobre una base vacía:
     ```bash
     for n in 1 2; do
       sh scratch/base-075.sh vocero_075_migracion vacia > /dev/null
       DATABASE_URL=$(sh scratch/url-075.sh vocero_075_migracion) node scripts/e2e-profesionales-migracion.mjs > scratch/q02-migracion-$n.log 2>&1
       echo "corrida $n exit=$? $(tail -1 scratch/q02-migracion-$n.log)"
     done
     ```
     → dos veces `exit=0 14/14 comprobaciones OK` (13 hasta el 20 de
     diciembre; la 14 es `M5 una cita realizada sigue reteniendo a su
     profesional y su sala`).
  6. La base de los guiones: `sh scratch/base-075.sh` →
     `migrations applied successfully`; otra vez
     `DATABASE_URL=$(sh scratch/url-075.sh vocero_075_e2e) node node_modules/drizzle-kit/bin.cjs migrate 2>&1 | grep -o "migrations applied successfully"`
     → lo mismo (no falla ni repite nada).
  7. La bandera, con la app (cada línea arranca, pregunta y para):
     ```bash
     h() { node -e 'fetch("http://localhost:3260/api/health").then(r=>r.json()).then(j=>console.log(j.features.agenda, j.features.profesionales))'; }
     sh scratch/app-075.sh scratch/app-q02-a.log; h; sh scratch/parar-075.sh
     sh scratch/app-075.sh scratch/app-q02-b.log vocero_075_e2e PROFESIONALES=off; h; sh scratch/parar-075.sh
     sh scratch/app-075.sh scratch/app-q02-c.log vocero_075_e2e AGENDA=off; h; sh scratch/parar-075.sh
     ```
     → `true true`, `true false`, `false false` (y `health=200` y `0` en
     cada arranque y parada).
  8. Con la app parada, `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0`.

---

## Fase 2 · Catálogo [C1–C5] — hito H1

> **Construido el 20 de diciembre (T06–T13). Lo que quedó distinto del texto y
> deben saber las tareas siguientes:**
>
> - **Archivos de apoyo nuevos**: `src/server/agenda/profesionales/errores.ts`
>   (`esViolacionUnica`, `esViolacionDeLlave`, `restriccionViolada`,
>   `respuestaDeError`, con la tabla de códigos del catálogo) y
>   `tests/unit/helpers/db-falsa-075.ts` (la base simulada de las pruebas de
>   este módulo). Las tareas siguientes los **reutilizan**; no crean otros.
> - **`confirmarConCitas` también existe al editar una sala** (T10 decía
>   «igual que en la T09», pero el esquema de T07 no lo traía).
> - **`GET /api/agenda/salas?todas=1` filtra por las sedes del actor**: un
>   supervisor recibe solo las salas de sus sedes (T16 lo aprovecha).
> - **`ProfesionalDto.sedes` ya se lee de `franja_profesional`**; sale vacío
>   hasta que la T21 escriba franjas.
> - **Desactivar un profesional no retira su solicitud pendiente ni resuelve
>   sus pendientes**: eso sigue siendo de la T62.
> - **Sedes (T12)**: `editarSede` no edita una sede retirada
>   (`sede_inexistente`); `""` en dirección o enlace se guarda como `null`;
>   el botón «Editar» de `sedes-client.tsx` se muestra con la prop
>   `puedeCrear`.
> - **`sinSala`** sigue el contrato: un servicio que no pide equipamiento no
>   aparece en `sinSala` aunque no haya ninguna sala.
> - **`GET /api/settings/vocabulario`** responde 404 con la bandera apagada.
> - **Unitarias con la máquina cargada**: `vitest.config.ts` sube el tiempo
>   límite a 20 s; antes, pruebas ajenas caían por los 5 s al importar rutas.
>
> **Construido el 20 de diciembre (T14–T17, T65). Lo que deben saber quienes
> escriben los guiones (T66, T67 y siguientes) y las pantallas que faltan:**
>
> - **`src/components/agenda/catalogo-ui.tsx`** trae `pedir()` (un `fetch`
>   que no lanza) y `Dialogo` (un `<dialog>` con nombre accesible, `Esc` y
>   foco de vuelta). Las pantallas siguientes los **reutilizan**.
> - **Dos botones «Agregar» en el diálogo de Doctores**: el de «Otra
>   especialidad» se ve «Agregar» pero su nombre accesible es **«Agregar
>   especialidad»**; el que crea el doctor se llama «Agregar». En el guion,
>   `getByRole("button", { name: "Agregar", exact: true })`.
> - **Singular**: la confirmación de baja dice «tiene 1 cita por venir».
> - **Consultorios y Tipos de cita también tienen «Desactivar» / «Activar»**
>   (el texto de T16 y T17 no lo pedía; sin eso no se podían dar de baja
>   desde la pantalla). La columna Estado dice «Activo» / «Inactivo» en las
>   tres pantallas.
> - **Aviso de T17**: «No hay {consultorio} con ese equipamiento: no se
>   ofrecerá.» (la palabra sale del vocabulario; el plan la tenía fija).
> - **El tipo de cita por defecto** tiene su interruptor deshabilitado, con
>   la ayuda «Para cambiarlo, marca otro tipo de cita.».
> - **La tarjeta «Palabras»** es `role="region"` con ese título; campos con
>   `aria-label` «Quien atiende, singular», «Quien atiende, plural», etc.
> - **Biblioteca (`scripts/lib/profesionales-e2e.mjs`)**: la sala de
>   Laureles se llama «Consultorio L1»; `cuentaDeEquipo` acepta «operador»
>   como alias de `member`; `pacienteNuevo(n)` pide `n` de 0 a 9 y no toma
>   el hilo; `prepararHorarios` y `encenderModo` lanzan si no reciben 200.
>   **Nada de la biblioteca se ha corrido todavía**: quien escribe T66 la
>   corre por primera vez y la corrige si hace falta.
> - **«Horario»** en la fila de un doctor enlaza a
>   `/settings/profesionales/{id}`, que llega con la T22.

- [x] **T06** · Permisos del módulo: `src/server/agenda/profesionales/acceso.ts`. *Necesita: T01, T03, T04*
  - **Entrega** · archivos: `src/server/agenda/profesionales/acceso.ts`, `tests/unit/profesionales-acceso.test.ts` · commit `feat(075): permisos del módulo de profesionales`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 P3 el profesional edita solo su propio horario` (T06, `tests/unit/profesionales-acceso.test.ts`).
  - **Qué hacer**: implementa las seis funciones de
    [plan § 7](plan.md#accesots-del-módulo-nuevo), con esas firmas.
    1. `sedesConCapacidad`: lee `actor.politica[capacidad]`.
       `"organizacion"` → `"todas"`. `"sedes"` →
       `(await listarSedes(actor)).map((s) => s.id)` (`listarSedes` está en
       `src/server/equipo/acceso.ts` y ya devuelve solo las sedes vinculadas
       y no retiradas de quien tiene alcance `"sedes"`). Otro valor → `[]`.
    2. `perfilDelActor`: `select id, nombre from profesional where
       organization_id = … and member_id = actor.memberId and activo`
       (`SessionContext` trae `memberId`).
    3. `puedeConfigurarCatalogo(actor)`:
       `actor.politica["agenda.configurar"] !== undefined`. **No** uses
       `tieneCapacidad`: dejaría fuera al supervisor.
    4. `puedeConfigurarSede(actor, sedeId)`: `"todas"` o la lista incluye
       `sedeId`.
    5. `puedeEditarHorario(actor, profesionalId, sedeIds)`:
       - si `sedesConCapacidad(actor, "agenda.configurar")` es `"todas"`, o
         incluye **todas** las `sedeIds` → `"directo"`;
       - si no, y `perfilDelActor(actor)?.id === profesionalId` → `"propio"`;
       - si no → `"no"`.
    6. `puedeGestionarCita(actor, cita)`: `"todas"` → `true`; lista → incluye
       `cita.sedeId` (una cita sin sede solo la gestiona `"todas"`).
  - **Prueba**: `tests/unit/profesionales-acceso.test.ts`, simulando
    `@/lib/db`: propietario; supervisor con sede Poblado (sí Poblado, no
    Laureles); operador (todo `false` / `"no"`); cuenta profesional sobre su
    propio perfil (`"propio"`) y sobre otro (`"no"`); supervisor editando un
    horario con una franja en Laureles (`"no"`).
  - **Hecho cuando**: ninguna función lee `process.env`.

- [x] **T07** · Validación del catálogo: `src/server/agenda/profesionales/validacion.ts`. *Necesita: T02*
  - **Entrega** · archivos: `src/server/agenda/profesionales/validacion.ts`, `tests/unit/profesionales-validacion.test.ts` · commit `feat(075): validación del catálogo`
  - **Qué hacer**: esquemas Zod, usando `LIMITES_075`:
    - `nombreSchema`: `z.string().trim().min(1).max(LIMITES_075.nombre)`.
    - `especialidadSchema`: `{ nombre }`.
    - `profesionalCrearSchema`: `{ nombre, especialidadIds: string[] (máx. 20, sin repetidos), orden?: int 0–999, memberId?: string | null }`.
    - `profesionalEditarSchema`: lo anterior en `partial()`, más `activo?: boolean`.
    - `salaCrearSchema`: `{ sedeId, nombre, orden?, equipamiento?: string[] (máx. etiquetasPorSala; cada una trim, 1–etiqueta), limpiezaMinutos?: int 0–120 | null }`.
    - `salaEditarSchema`: parcial sin `sedeId`, más `activa?`.
    - `servicioCrearSchema`: `{ nombre, duracionMinutos: int 5–480, descripcion?: string máx. descripcion | null, especialidadId?: string | null, equipamientoRequerido?: string | null, agendablePorAgente?: boolean, predeterminado?: boolean, orden? }`.
    - `servicioEditarSchema`: parcial, más `activo?`.
    - `franjaSchema`: `{ dia: z.enum(DIAS…), inicio, fin: /^\d{2}:\d{2}$/, sedeId, servicioIds: string[] (1–60) | null }`.
    - `franjasSchema`: `{ franjas: franjaSchema[] (máx. franjasPorProfesional) }`.
    - `ausenciaSchema`: `{ profesionalId, desdeUtc, hastaUtc: ISO con Z, motivo?: string máx. 120 }`.
    - Exporta además `normalizarEquipamiento(lista: string[]): string[]`:
      recorta, quita vacías y quita duplicadas comparando con
      `claveEquipamiento` (conserva la primera forma escrita).
  - **Prueba**: `tests/unit/profesionales-validacion.test.ts` — un caso válido
    y uno inválido por esquema; duración 4 y 481 fallan; limpieza 121 falla;
    `normalizarEquipamiento(["Rayos X", " rayos  x ", ""])` → `["Rayos X"]`.
  - **Hecho cuando**: el archivo solo importa `zod` y `@/lib/*`.

- [x] **T08** [P] [C1] · Especialidades: servidor y rutas. *Necesita: T06, T07*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T08a** · paso 1 y el `GET`/`POST` del paso 2 · `src/server/agenda/profesionales/especialidades.ts`, `src/app/api/agenda/especialidades/route.ts`, `tests/unit/profesionales-especialidades-api.test.ts` · prueba: 404 sin bandera; 403 al operador en `POST`; 201; 409 `duplicada` · commit `feat(075): especialidades, servidor y ruta`
    - [x] **T08b** · `PATCH` y `DELETE` del paso 2 · `src/app/api/agenda/especialidades/[id]/route.ts`, `tests/unit/profesionales-especialidades-api.test.ts` · prueba: 409 `en_uso`; `PATCH` con nombre repetido → 409 `duplicada` · commit `feat(075): editar y borrar especialidades`
  - **Qué hacer**
    1. `src/server/agenda/profesionales/especialidades.ts`:
       `listarEspecialidades(organizationId)`, `crearEspecialidad`,
       `renombrarEspecialidad`, `borrarEspecialidad`. Devuelven
       `EspecialidadDto` o un código de error (`"duplicada"`, `"en_uso"`,
       `"no_encontrada"`) — sin lanzar. `duplicada`: captura la violación de
       unicidad (`23505`) del índice `especialidad_org_nombre_uq`. `en_uso`:
       existe una fila en `profesional_especialidad` o un `servicio` con esa
       especialidad.
    2. Rutas `src/app/api/agenda/especialidades/route.ts` (GET, POST) y
       `src/app/api/agenda/especialidades/[id]/route.ts` (PATCH, DELETE),
       según [contrato § 2.1](contracts/agenda-profesionales.md#21-especialidades).
       Lectura: cualquier sesión. Escritura: `puedeConfigurarCatalogo`, si no
       `apiError(403, "forbidden", …)`.
  - **Prueba**: `tests/unit/profesionales-especialidades-api.test.ts` — 404
    con sesión y la bandera apagada; 403 para un operador en POST; 201 para el propietario; 409 `duplicada`; 409 `en_uso`.
  - **Hecho cuando**: las cinco respuestas del contrato están cubiertas.

- [x] **T09** [P] [C1] · Profesionales: servidor y rutas (sin horario). *Necesita: T06, T07*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T09a** · paso 1 y el `GET`/`POST` del paso 2 · `src/server/agenda/profesionales/profesionales.ts`, `src/app/api/agenda/profesionales/route.ts`, `tests/unit/profesionales-catalogo-api.test.ts` · prueba: 404 sin bandera; `?todos=1` → 403 al operador; 422 `cuenta_invalida` (miembro `member` y miembro desactivado) · commit `feat(075): profesionales, servidor y ruta`
    - [x] **T09b** · `PATCH` del paso 2 · `src/app/api/agenda/profesionales/[id]/route.ts`, `tests/unit/profesionales-catalogo-api.test.ts` · prueba: 409 `con_citas` con `citas`; con `confirmarConCitas: true` → 200 sin escribir en `booking` · commit `feat(075): editar y desactivar profesionales`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 C1 ?todos=1 es solo para quien configura` (T09a, `tests/unit/profesionales-catalogo-api.test.ts`); `075 C6 desactivar con citas pide confirmar` (T09b, `tests/unit/profesionales-catalogo-api.test.ts`).
  - **Qué hacer**
    1. `src/server/agenda/profesionales/profesionales.ts`:
       - `listarProfesionales(organizationId, { incluirInactivos })` →
         `ProfesionalDto[]`, por `orden` y luego nombre; los inactivos al
         final. `sedes` sale de las franjas (vacío hasta la T21).
         `solicitudPendiente`: existe una `solicitud_cambio` `pendiente`.
       - `crearProfesional`, `editarProfesional` — en **una transacción**:
         fila de `profesional` + reemplazo de `profesional_especialidad`.
         Desactivar es `editarProfesional` con `activo: false` (no hay una
         función aparte).
       - `memberId` solo lo puede **cambiar** quien tiene
         `tieneCapacidad(actor.role, "equipo.editar")` (el propietario). Si
         otro lo envía con un valor distinto del guardado → 403.
       - Reglas y códigos de [contrato § 2.2](contracts/agenda-profesionales.md#22-profesionales).
         `cuenta_invalida`: el `member` no es de la organización, **o** su
         `role` no es `"profesional"`, **o** no está activo
         (`member.activo` es `false` o `member.retiradoAt` tiene valor). `con_citas`: cuenta las filas de
         `booking` con ese `profesional_id`, `kind = 'session'`,
         `status = 'agendada'`, `is_test = false` y `scheduled_at > now()`;
         si hay **y** el cuerpo no trae `confirmarConCitas: true`, no
         desactiva y devuelve el número. Con la confirmación, desactiva y
         **no toca las citas** ([plan § 6 «Baja de un profesional»](plan.md#baja-de-un-profesional-c6)).
         Añade `confirmarConCitas: z.boolean().optional()` al esquema de
         edición de la T07 (`validacion.ts`).
       - Al desactivar: en la misma transacción,
         `update contact set profesional_habitual_id = null where profesional_habitual_id = <id>`.
       - `limite`: más de `LIMITES_075.porCatalogo` activos.
    2. Rutas `src/app/api/agenda/profesionales/route.ts` y
       `src/app/api/agenda/profesionales/[id]/route.ts`.
  - **Prueba**: `tests/unit/profesionales-catalogo-api.test.ts` — 404 sin
    bandera; `?todos=1` da 403 al operador; 409 `con_citas` trae `citas`, y la misma petición con
    `confirmarConCitas: true` responde 200 sin escribir en `booking`; 422
    `cuenta_invalida` con un miembro de rol `member` y con uno desactivado.
  - **Hecho cuando**: un doctor se crea sin `memberId`.

- [x] **T10** [P] [C2] · Salas: servidor y rutas. *Necesita: T06, T07*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T10a** · paso 1 y el `GET`/`POST` del paso 2 · `src/server/agenda/profesionales/salas.ts`, `src/app/api/agenda/salas/route.ts`, `tests/unit/profesionales-salas-api.test.ts` · prueba: supervisor de Poblado: 201 en Poblado, 403 en Laureles; limpieza 121 → 422 · commit `feat(075): salas, servidor y ruta`
    - [x] **T10b** · `PATCH` del paso 2 · `src/app/api/agenda/salas/[id]/route.ts`, `tests/unit/profesionales-salas-api.test.ts` · prueba: 409 `duplicada`; `activa: false` → 200 · commit `feat(075): editar y desactivar salas`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 C2 el supervisor crea salas solo en su sede` (T10a, `tests/unit/profesionales-salas-api.test.ts`).
  - **Qué hacer**
    1. `src/server/agenda/profesionales/salas.ts`: `listarSalas`,
       `crearSala`, `editarSala` → `SalaDto`. `sedeNombre` con un `join` a
       `sede`. Guarda el equipamiento con `normalizarEquipamiento`.
       `sede_invalida`: la sede no existe, no es de la organización o está
       retirada (mira cómo filtra `sedesActivas` en
       `src/server/agenda/sede.ts`). `con_citas`: igual que en la T09, con
       `sala_id`.
    2. Rutas `src/app/api/agenda/salas/route.ts` y `…/salas/[id]/route.ts`.
       Permiso de escritura: `puedeConfigurarSede(actor, sedeId)` (al editar,
       la sede de la sala). `GET` devuelve también `limpiezaPorDefecto`
       (`(await getSettings(org)).bufferMinutes`).
  - **Prueba**: `tests/unit/profesionales-salas-api.test.ts` — supervisor de
    Poblado crea en Poblado (201) y no en Laureles (403); limpieza 121 → 422;
    409 `duplicada`.
  - **Hecho cuando**: `limpiezaMinutos: null` se guarda como `null`, no `0`.

- [x] **T11** [P] [C3] · Servicios: servidor y rutas. *Necesita: T06, T07*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T11a** · paso 1 y el `GET`/`POST` del paso 2 · `src/server/agenda/profesionales/servicios.ts`, `src/app/api/agenda/servicios/route.ts`, `tests/unit/profesionales-servicios.test.ts` · prueba: los tres casos de `avisosDeServicios` · commit `feat(075): servicios, servidor y ruta`
    - [x] **T11b** · `PATCH` del paso 2 · `src/app/api/agenda/servicios/[id]/route.ts`, `tests/unit/profesionales-servicios.test.ts` · prueba: 409 `es_predeterminado`; `predeterminado: true` desmarca al anterior · commit `feat(075): editar servicios y el de por defecto`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 C3 marcar otro por defecto desmarca el anterior` (T11b, `tests/unit/profesionales-servicios.test.ts`).
  - **Qué hacer**
    1. `src/server/agenda/profesionales/servicios.ts`: `listarServicios`,
       `crearServicio`, `editarServicio`, `servicioPredeterminado(organizationId)`
       (el activo con `predeterminado`, o `null`).
       - `predeterminado: true`: en una transacción, primero
         `update servicio set predeterminado = false where organization_id = … and predeterminado`,
         después escribe el nuevo.
       - `es_predeterminado`: se intenta desactivar o desmarcar el servicio
         por defecto **y** el modo está encendido. Todavía no existe
         `settings.agendarPorProfesional` (llega en la T26): lee la columna
         directamente, `select agendarPorProfesional from calendarSettings`
         con `scoped()`, y exige además `profesionalesEnabled()`.
       - `equipamientoRequerido`: guarda el texto recortado; `""` → `null`.
       - `sinProfesional` y `sinSala` (contrato § 2.6): calcúlalos en una
         función **pura** `avisosDeServicios({ servicios, profesionales, salas })`
         y pruébala. Compara equipamiento con `claveEquipamiento`.
    2. Rutas `src/app/api/agenda/servicios/route.ts` y `…/servicios/[id]/route.ts`.
  - **Prueba**: `tests/unit/profesionales-servicios.test.ts` —
    `avisosDeServicios` con: servicio de Ortodoncia sin doctor que la tenga
    (→ `sinProfesional`), servicio que exige «rayos x» con una sala «Rayos X»
    (→ no avisa), y sin ninguna sala (→ `sinSala`). API: 409
    `es_predeterminado`.
  - **Hecho cuando**: nunca quedan dos servicios activos con `predeterminado`.

- [x] **T12** [P] [C4] · Sedes: nombre, dirección y enlace de Maps. *Necesita: T04*
  - **Entrega**, en 3 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T12a** · paso 1 · `src/server/equipo/gestion.ts`, `src/server/equipo/validacion.ts`, `tests/unit/sedes-editar-api.test.ts` · prueba: 422 con `mapsUrl: "http://…"`; nombre repetido → `duplicate` · commit `feat(075): editar nombre, dirección y Maps de una sede`
    - [x] **T12b** · paso 2 · `src/app/api/settings/sedes/[id]/route.ts`, `src/server/equipo/http.ts` (solo si el paso lo pide), `tests/unit/sedes-editar-api.test.ts` · prueba: 403 al supervisor; 200 con los campos de vuelta · commit `feat(075): PATCH /api/settings/sedes/{id}`
    - [x] **T12c** · pasos 3 y 4 · `src/server/equipo/acceso.ts`, `src/lib/equipo.ts`, `src/components/settings/sedes-client.tsx` · prueba: la cubre `e2e-profesionales-pantallas.mjs`, sección `ajustes` (`C4 Ajustes → Sedes edita la dirección`) · commit `feat(075): Ajustes → Sedes edita dirección y enlace de Maps`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 C4 el enlace de Maps debe empezar por https` (T12a, `tests/unit/sedes-editar-api.test.ts`).
  - **Qué hacer**
    1. En `src/server/equipo/gestion.ts`, añade `editarSede(actor, sedeId, cambios)`
       junto a `crearSede`; usa su mismo control de permiso
       (`sedes.crear`). Valida: `nombre` 1–120 (el mismo tope de
       `crearSedeSchema` en `src/server/equipo/validacion.ts`); `direccion`
       hasta 200 o `null`; `mapsUrl` hasta 500, que empiece por `https://`, o
       `null`. Nombre repetido → devuelve `"sede_duplicada"`, el mismo valor
       que ya usa `crearSede`, para que la ruta responda con el código
       `duplicate` que ya existe (`src/server/equipo/http.ts`).
    2. `src/app/api/settings/sedes/[id]/route.ts` hoy solo exporta `DELETE`:
       añade `PATCH` ([contrato § 2.11](contracts/agenda-profesionales.md#211-sedes)).
       **Sin bandera**: existe siempre.
    3. Añade `direccion` y `mapsUrl` al `select` de `listarSedes` en
       `src/server/equipo/acceso.ts` (su `db.select`). Así los reciben a la vez la
       ruta `GET /api/settings/sedes` y la página de Sedes, que le pasa
       `sedes` al componente por prop. Añade los dos campos (opcionales) al
       tipo `Sede` de `src/lib/equipo.ts`.
    4. En `src/components/settings/sedes-client.tsx`: en cada fila, botón
       «Editar» que abre un `<dialog>` con Nombre, Dirección y «Enlace de
       Google Maps» (con la ayuda «Pega el enlace de Compartir de Google
       Maps»). Debajo del nombre, en la lista, muestra la dirección en texto
       atenuado, o «Sin dirección» si falta. Tras guardar, `router.refresh()`.
  - **Prueba**: `tests/unit/sedes-editar-api.test.ts` — 403 para supervisor;
    422 con `mapsUrl: "http://…"`; 200 y los campos de vuelta; nombre
    repetido → 409 `duplicate`.
  - **Hecho cuando**: una sede se puede renombrar.

- [x] **T13** [C5] · Vocabulario: modelo, guardado y ruta. *Necesita: T01*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T13a** · pasos 1 y 2 · `src/lib/vocabulario.ts`, `src/server/vocabulario.ts`, `tests/unit/vocabulario.test.ts` · prueba: metadata vacía; conserva `apariencia`; `enFrase` · commit `feat(075): vocabulario, modelo y guardado`
    - [x] **T13b** · paso 3 · `src/app/api/settings/vocabulario/route.ts`, `tests/unit/vocabulario.test.ts` · prueba: texto de 31 caracteres → 422; sin `negocio.configurar` → 403 · commit `feat(075): ruta del vocabulario`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 C5 guardar el vocabulario conserva la apariencia` (T13a, `tests/unit/vocabulario.test.ts`).
  - **Qué hacer**
    1. `src/lib/vocabulario.ts`: el bloque de
       [plan § 11](plan.md#11-vocabulario). `enFrase(p)` devuelve
       `p.charAt(0).toLocaleLowerCase("es") + p.slice(1)`.
    2. `src/server/vocabulario.ts`: `vocabularioDelNegocio(organizationId)` y
       `guardarVocabulario(organizationId, v)`. Copia la forma de
       `src/server/apariencia.ts` (lee y escribe `organization.metadata`,
       conservando las demás claves). Si la clave falta o no valida con
       `vocabularioSchema`, devuelve `VOCABULARIO_POR_DEFECTO`.
    3. `src/app/api/settings/vocabulario/route.ts`: GET y PUT
       ([contrato § 2.10](contracts/agenda-profesionales.md#210-vocabulario)).
       Bandera primero. PUT exige `tieneCapacidad(session.role, "negocio.configurar")`.
  - **Prueba**: `tests/unit/vocabulario.test.ts` — metadata vacía → el de por
    defecto; metadata con `apariencia` + guardar vocabulario → conserva
    `apariencia`; un texto de 31 caracteres → 422; `enFrase("Doctor")` →
    `"doctor"`.
  - **Hecho cuando**: guardar no borra ninguna otra clave de `metadata`.

- [x] **T14** [C5] · Vocabulario en pantalla y entradas de menú. *Necesita: T13, T03*
  - **Entrega**, en 4 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T14a** · pasos 1 y 2 · `src/components/vocabulario.tsx`, `src/app/(app)/layout.tsx`, `src/components/app-shell.tsx` · prueba: `pnpm typecheck`; la pantalla la cubre la sección `ajustes` · commit `feat(075): el vocabulario llega a las pantallas`
    - [x] **T14b** · paso 3, la parte de `src/lib/nav.ts` · `src/lib/nav.ts`, `tests/unit/nav.test.ts` · prueba: los cuatro casos de la Prueba · commit `feat(075): entradas de menú del catálogo`
    - [x] **T14c** · paso 3, el menú de Ajustes · `src/components/settings/settings-nav.tsx`, `src/app/(app)/settings/layout.tsx` · prueba: sección `ajustes`: `C5 con Clínica el menú dice Doctores, Consultorios y Tipos de cita` · commit `feat(075): el menú de Ajustes usa el vocabulario`
    - [x] **T14d** · pasos 4 y 5 · `src/components/settings/agenda-client.tsx`, `src/app/(app)/settings/calendar/page.tsx` · prueba: sección `ajustes`: `C5 se elige el vocabulario en Ajustes → Agenda` · commit `feat(075): elegir el vocabulario en Ajustes → Agenda`
  - **Qué hacer**
    1. `src/components/vocabulario.tsx` (`"use client"`):
       `VocabularioProvider({ value, children })` y `useVocabulario()`, que
       devuelve el `Vocabulario` (el de por defecto si no hay proveedor).
    2. En `src/app/(app)/layout.tsx`: lee `profesionalesEnabled()` y, si está
       encendida, `vocabularioDelNegocio(session.organizationId)`. Pásalos a
       `AppShell` (`src/components/app-shell.tsx`, que ya recibe la prop
       `agenda`) como dos props nuevas, `profesionales` y `vocabulario`, y
       dentro de `AppShell` envuelve el contenido con `VocabularioProvider`.
    3. En `src/lib/nav.ts`, `settingsSections` recibe dos opciones más:
       `profesionales?: boolean` y `vocabulario?: Vocabulario`. Con
       `profesionales` y permiso (`role === undefined` o
       `politicaDelRol(role)?.["agenda.configurar"] !== undefined`), añade
       tres enlaces en una sección **nueva** titulada «Agenda», colocada
       justo antes de la última sección, en este orden:
       `/settings/profesionales` (`vocabulario.profesional.varios`),
       `/settings/salas` (`vocabulario.sala.varios`),
       `/settings/servicios` (`vocabulario.servicio.varios`).
       (El enlace `/settings/calendar` de hoy está en la sección «Agente»,
       que un supervisor no ve: por eso la sección es aparte.)
    4. La única llamada a `settingsSections(` está en el componente de
       cliente `src/components/settings/settings-nav.tsx`, que recibe sus
       banderas por props desde `src/app/(app)/settings/layout.tsx`. En ese
       `layout.tsx` pasa `profesionales={profesionalesEnabled()}`; en
       `settings-nav.tsx` añade la prop y toma el vocabulario con
       `useVocabulario()`.
    5. En `src/components/settings/agenda-client.tsx`, al final, una tarjeta
       «Palabras»: tres filas (singular y plural de cada palabra) y dos
       botones de preajuste, «Clínica» y «General», que rellenan los campos
       con `VOCABULARIOS`. «Guardar» hace el `PUT /api/settings/vocabulario`
       y llama a `router.refresh()` (`useRouter` de `next/navigation`).
       El componente hoy solo recibe `esPropietario`: en
       `src/app/(app)/settings/calendar/page.tsx` pásale además
       `profesionales={profesionalesEnabled()}` y pinta la tarjeta solo con
       esa prop.
  - **Prueba**: en `tests/unit/nav.test.ts` — sin `profesionales`, los tres
    enlaces no existen; con ella y rol `owner`, existen con las palabras del
    vocabulario pasado; con rol `supervisor`, existen; con rol `member`, no.
  - **Hecho cuando**: con el preajuste «Clínica», el menú de Ajustes dice
    «Doctores», «Consultorios» y «Tipos de cita».

- [x] **T15** [P] [C1] · Pantalla Ajustes → Doctores. *Necesita: T08, T09, T14*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T15a** · pasos 1 y 2 · `src/app/(app)/settings/profesionales/page.tsx`, `src/components/agenda/profesionales-client.tsx` · prueba: sección `ajustes`: `C1 Ajustes → Doctores lista…`, `C1 Agregar doctor crea uno`, `C1 el diálogo se cierra con Esc…` · commit `feat(075): pantalla Ajustes → Doctores`
    - [x] **T15b** · paso 3 · `src/components/agenda/profesionales-client.tsx` · prueba: `e2e-profesionales-gestion.mjs`, sección `baja`, por API; en pantalla, `C6 Pendientes muestra las citas de doctores que ya no atienden` · commit `feat(075): desactivar y activar desde Ajustes → Doctores`
  - **Qué hacer**
    1. `src/app/(app)/settings/profesionales/page.tsx` (servidor): si
       `!profesionalesEnabled()` → `notFound()`; si el actor no puede
       configurar → `redirect("/settings")`. Renderiza
       `<ProfesionalesClient />`.
    2. `src/components/agenda/profesionales-client.tsx` (`"use client"`).
       Carga `GET /api/agenda/profesionales?todos=1` y
       `GET /api/agenda/especialidades`.
       - Tabla: Orden · Nombre · Especialidades (etiquetas) · Sedes · Cuenta
         («Sin cuenta» o el nombre) · Estado. Los inactivos, atenuados.
       - Botón «Agregar {profesional}» → `<dialog>` con: Nombre; Especialidades
         (casillas; debajo, un campo «Otra especialidad» + «Agregar» que hace
         el POST y la marca); Orden (número; ayuda: «El menor se ofrece
         primero»).
       - En cada fila: «Editar» (mismo diálogo), «Horario» (enlace a
         `/settings/profesionales/{id}`; la página llega en la T22) y
         «Desactivar» / «Activar». Si desactivar responde 409 `con_citas`, abre un
         `<dialog>` de confirmación: «{nombre} tiene {n} citas por venir.
         Deja de ofrecerse desde ya. Sus citas siguen en pie hasta que las
         pases a otro {profesional} o las canceles: las verás en Citas →
         Pendientes.», con «Desactivar de todos modos» (repite el `PATCH`
         con `confirmarConCitas: true`) y «Cancelar».
       - Errores del servidor: el `message` de la respuesta, en texto rojo
         bajo el formulario (mira cómo lo hace `sedes-client.tsx`).
    3. El selector de **cuenta** no va aquí: llega en la T50.
  - **Prueba**: no hay prueba unitaria de componente. La cubren los guiones (ver la entrega).
  - **Hecho cuando**: crear, editar y desactivar funcionan sin recargar.

- [x] **T16** [P] [C2] · Pantalla Ajustes → Consultorios. *Necesita: T10, T14*
  - **Entrega** · archivos: `src/app/(app)/settings/salas/page.tsx`, `src/components/agenda/salas-client.tsx` · commit `feat(075): pantalla Ajustes → Consultorios`
  - **Qué hacer**
    1. `src/app/(app)/settings/salas/page.tsx`, igual que en la T15.
    2. `src/components/agenda/salas-client.tsx`. Carga
       `GET /api/agenda/salas?todas=1` y `GET /api/settings/sedes`.
       - Agrupadas por sede (un encabezado por sede).
       - Columnas: Nombre · Equipamiento (etiquetas, o «Sin equipamiento
         especial») · Limpieza («El de la agenda: 10 min» si es `null`, o
         «Propio: 5 min») · Estado.
       - Diálogo: Sede (solo al crear; las del ámbito del actor), Nombre,
         Orden, Equipamiento (campo de texto + «Agregar»; cada etiqueta con
         su «×»), Limpieza (dos opciones: «Usar el valor de la agenda
         ({n} min)» o «Propio» + número).
  - **Prueba**: sección `ajustes`: `C2 Consultorios muestra equipamiento y limpieza`, `C2 el supervisor ve solo los consultorios de su sede`.
  - **Hecho cuando**: un supervisor solo ve y crea en sus sedes.

- [x] **T17** [P] [C3] · Pantalla Ajustes → Tipos de cita. *Necesita: T08, T10, T11, T14*
  - **Entrega** · archivos: `src/app/(app)/settings/servicios/page.tsx`, `src/components/agenda/servicios-client.tsx` · commit `feat(075): pantalla Ajustes → Tipos de cita`
  - **Qué hacer**
    1. `src/app/(app)/settings/servicios/page.tsx`, igual que en la T15.
    2. `src/components/agenda/servicios-client.tsx`. Carga
       `GET /api/agenda/servicios?todos=1`, especialidades y salas (para
       sugerir equipamiento existente con un `<datalist>`).
       - Columnas: Nombre · Duración · Lo atiende (especialidad o «Cualquier
         {profesional}») · Necesita (equipamiento o «Cualquier {sala}») ·
         Quién agenda («Agente y personal» / «Solo personal») · una etiqueta
         «Por defecto» en el predeterminado.
       - Un servicio en `sinProfesional`: aviso ámbar «Nadie activo tiene
         esta especialidad: no se ofrecerá.». En `sinSala`: «Ninguna sala
         tiene ese equipamiento: no se ofrecerá.».
       - Diálogo: Nombre; Descripción (ayuda: «Una línea para el agente:
         cuándo elegirlo»); Duración en minutos; Especialidad (select con
         «Cualquiera»); Equipamiento; «El agente puede agendarlo» (Switch);
         «Es el que se agenda cuando no está claro» (Switch).
  - **Prueba**: sección `ajustes`: `C3 Tipos de cita marca el de por defecto y el solo personal`.
  - **Hecho cuando**: marcar otro servicio como «Por defecto» mueve la
    etiqueta.

- [x] **T65** [P] · Biblioteca de los guiones: arnés y datos. *Necesita: T63*
  - **Entrega**, en 2 commits:
    - [x] **T65a** · arnés · `scripts/lib/profesionales-e2e.mjs` · prueba: `node --check` y `pnpm lint` · commit `test(075): arnés de los guiones de la agenda por profesional`
    - [x] **T65b** · datos · `scripts/lib/profesionales-e2e.mjs` · prueba: `node --check` y `pnpm lint`; los corre Q03 · commit `test(075): la clínica de prueba de los guiones`
  - **Qué hacer**
    1. **T65a**: las piezas de la tabla de
       [e2e.md § 2](e2e.md#scriptslibprofesionales-e2emjs-arnés-y-datos)
       salvo los `preparar*`, copiando de los guiones que la tabla nombra
       (no las reescribas de memoria: abre cada una con `grep -n`). `ok`
       acepta la etiqueta tal cual; `resumen()` imprime la última línea y
       llama a `process.exit`. `omitir(etiqueta)` imprime
       `  SKIP  <etiqueta>` y no cuenta (lo usa la T72). `secciones(nombres)` lee `SECCIONES` y
       devuelve las que tocan, en el orden dado; una desconocida es un
       `FAIL` (regla 12).
    2. **T65b**: `prepararBase`, `prepararCatalogo`, `prepararHorarios`,
       `encenderModo` y `limpiarEstado` de
       [e2e.md § 3](e2e.md#3-datos-la-clínica-de-prueba), y el objeto `C`.
       Cada uno es idempotente: busca por nombre, crea lo que falta y deja
       lo que existe con los valores de la tabla (`PATCH`). `limpiarEstado`
       solo toca filas de la organización del propietario.
  - **Hecho cuando**: ningún guion de la 075 necesita copiar estas piezas.

- [x] **T66** · Guion `e2e-profesionales.mjs`: sección `catalogo`. *Necesita: T65, T08–T13*
  - **Entrega** · archivos: `scripts/e2e-profesionales.mjs`, `package.json` · commit `test(075): guion E2E del catálogo`
  - **Qué hacer**
    1. El guion importa de `scripts/lib/profesionales-e2e.mjs` y declara sus
       secciones en el orden de [e2e.md § 4.2](e2e.md#42-scriptse2e-profesionalesmjs--catálogo-horario-modo-motor);
       en esta tarea solo existe `catalogo` (las demás se añaden en T68 y
       T70–T72).
    2. `catalogo`: las 23 filas de su tabla, con esas etiquetas.
    3. En `package.json`, debajo de lo que añadió la T64:
       `"test:e2e:profesionales": "node --env-file=.env scripts/e2e-profesionales.mjs"`.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q03.

- [x] **T67** · Guion `e2e-profesionales-pantallas.mjs`: sección `ajustes`. *Necesita: T65, T14–T17, T12*
  - **Entrega** · archivos: `scripts/e2e-profesionales-pantallas.mjs`, `package.json` · commit `test(075): guion E2E de las pantallas del catálogo`
  - **Qué hacer**
    1. Esqueleto con las secciones de [e2e.md § 4.6](e2e.md#46-scriptse2e-profesionales-pantallasmjs--playwright);
       aquí solo `ajustes`, sin las cuatro filas de `R4`, `M4` y `S6` (llegan
       con T73 y T76: su código aún no existe).
    2. Ayudantes propios del guion: `ancho(page)` (de
       `scripts/e2e-calendario.mjs`), `visitar(page, ruta)` (`goto` +
       `load`, nunca `networkidle`: regla 4) y `capturar(page, nombre)` (solo con
       `CAPTURAS_DIR`, como en `scripts/e2e-recordatorios.mjs`).
    3. `package.json`: `"test:e2e:profesionales-pantallas": "node --env-file=.env scripts/e2e-profesionales-pantallas.mjs"`.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q03.

- [x] **Q03** · Catálogo por API y en pantalla — hito H1. *Necesita: T06–T17, T65–T67*
  1. `sh scratch/commits-075.sh T06 T07 T08 T09 T10 T11 T12 T13 T14 T15 T16 T17 T65 T66 T67` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/profesionales-acceso.test.ts tests/unit/profesionales-validacion.test.ts tests/unit/profesionales-especialidades-api.test.ts tests/unit/profesionales-catalogo-api.test.ts tests/unit/profesionales-salas-api.test.ts tests/unit/profesionales-servicios.test.ts tests/unit/sedes-editar-api.test.ts tests/unit/vocabulario.test.ts tests/unit/nav.test.ts`
     → `9 passed` en archivos.
  4. `sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q03.log` → `health=200`.
  5. `sh scratch/correr-075.sh e2e-profesionales q03-api catalogo` → dos
     líneas `exit=0 fallos=0`.
  6. `sh scratch/correr-075.sh e2e-profesionales-pantallas q03-pantallas ajustes`
     → dos líneas `exit=0 fallos=0`.
  7. `sh scratch/parar-075.sh` → `0`. `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0`.

---

## Fase 3 · Disponibilidad del doctor [D1–D4, S1–S3] — hito H2

> **Construido el 20 de diciembre (T18–T21). Lo que deben saber las tareas
> siguientes (T22, T53, T54, T62, T68, T69):**
>
> - **`src/server/agenda/profesionales/horario-http.ts`** (nuevo, compartido
>   por las rutas de franjas y de ausencias): busca al profesional, valida
>   sedes y servicios y traduce `ResultadoPropuesta` a HTTP.
> - **`solicitudes.ts` exporta además** `simularCambio` (lo usa `?simular=1`)
>   y `resumenDePropuesta`; `crearPendiente` acepta un `tx` opcional y
>   `pendientes.ts` exporta `avisarPendientes`, para guardar la solicitud y
>   sus pendientes en una sola transacción y publicar al confirmar.
> - **`PUT …/franjas` devuelve en el 200 `{ estado, fueraDelHorarioDelNegocio }`**
>   (lo pide la fila D4 de e2e.md).
> - **Límites elegidos, cada uno con su prueba**: dos bloques pegados
>   (08–12 y 12–14) no se cruzan; una cita «cabe» si la franja la contiene
>   entera, con los dos extremos incluidos; una ausencia que termina justo
>   cuando empieza la cita no la afecta; una ausencia dura como mucho 31
>   días y no puede haber pasado entera; `{día}` va en minúscula.
> - **Quién ve los pendientes**: uno sin sede, solo quien alcanza toda la
>   organización; uno que el actor no ve responde «no encontrado». El evento
>   `agenda.pendientes` se decide por política (`sedes.leer` o
>   `agenda.operar`), antes del atajo de `tramo.leer`.
> - **Provisional hasta T53/T54**: `solicitudPendienteDe` devuelve
>   `puedoAprobar` y `puedoRetirar` en `false`; `avisoDisponible`,
>   `citasSinProfesional` y `citasDeInactivos` valen `false` / `0`;
>   `PATCH avisar` en pendientes responde 422 `invalid_body`.
> - **Orden real de los commits de T20**: T20b, T20a, T20c (el tipo del
>   evento tenía que existir antes que quien lo publica).
> - **Primeras corridas en vivo (20 de diciembre)**: `catalogo` 23/23,
>   `horario` 18/18 y `ajustes` 13/13 (las 17 filas de su tabla menos las 4
>   que llegan con T73 y T76), dos veces seguidas sobre la misma base, sin
>   ningún arreglo de producto. La regresión (`calendario`, `citas-meet`,
>   `recordatorios`, `bajas`, `selftest`) salió entera en verde y esa es
>   ahora la línea base (`scratch/q01-*.fallos`, vacíos).
> - **`cuentaDeEquipo` mira antes si la cuenta existe** (`GET
>   /api/settings/team`): cada alta, también la que choca por duplicada,
>   cuenta para el límite de 10 altas en 10 minutos, y a la quinta corrida
>   seguida la app respondía 422. Un guion que cree cuentas nuevas en cada
>   corrida debe reiniciar la app entre corridas.
> - **Pendiente de producto, para la T50**: cuando ese límite se agota, el
>   alta de un miembro responde `422 «No se pudo crear la cuenta»` (el
>   código que convierte cualquier error del registro en `cuenta_invalida`).
>   Un propietario que dé de alta a más de 10 personas en 10 minutos (una
>   clínica cargando sus doctores) lee un mensaje que no dice qué pasa.
> - **Guiones viejos reparados**: esta rama ya trae, unidos desde
>   `072-robustez-post-070`, los arreglos de `e2e-selftest`, `e2e-bajas`,
>   `e2e-imagenes` y `e2e-arrastrar-imagen`. La línea base de `selftest` y
>   `bajas` que tomó Q01 (con fallos) ya no vale: ahora los dos salen en
>   verde (`298/298` y `166/166`).

- [x] **T18** [D1, D2, D4] · Franjas: reglas puras. *Necesita: T02*
  - **Entrega** · archivos: `src/server/agenda/profesionales/franjas.ts`, `tests/unit/profesionales-franjas.test.ts` · commit `feat(075): reglas puras de las franjas`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 D1 dos franjas del mismo día no se cruzan` (T18, `tests/unit/profesionales-franjas.test.ts`); `075 D2 la intersección de servicios descarta la franja vacía` (T18, `tests/unit/profesionales-franjas.test.ts`); `075 S3 con solicitud solo se ofrece lo que queda en las dos` (T18, `tests/unit/profesionales-franjas.test.ts`).
  - **Qué hacer**: en `src/server/agenda/profesionales/franjas.ts`:
    1. `validarFranjas` y `franjasOfrecibles`, con las reglas de
       [plan § 5 «Franjas ofrecibles»](plan.md#franjas-ofrecibles-franjasts-puro).
       Mensajes de `validarFranjas`: «La hora de fin debe ser posterior a la
       de inicio ({día}).», «Dos franjas del {día} se cruzan.», «Son
       demasiadas franjas.».
    2. `fueraDelHorario(franjas: FranjaDto[], horarioNegocio: WeeklyHours): { dia; inicio; fin }[]`
       — por cada franja, los tramos que **no** caen dentro de ningún
       intervalo del negocio ese día. Si el negocio no abre ese día, la
       franja entera.
    3. Todas comparan horas «HH:mm» como texto (vale porque llevan cero a la
       izquierda). Para validar una franja con el ayudante que ya existe:
       `isValidInterval({ start: f.inicio, end: f.fin })`.
  - **Prueba**: `tests/unit/profesionales-franjas.test.ts` — turno partido
    válido (08–12 y 14–18); 08–12 y 11–13 el mismo día → se cruzan (también
    si son de sedes distintas); `fin <= inicio`; `franjasOfrecibles` con
    vigente Lun 08–18 y propuesta Lun 08–12 → Lun 08–12; con sedes distintas
    → nada; `servicioIds` `null` ∩ `["a"]` → `["a"]`; `["a"]` ∩ `["b"]` → se
    descarta; `fueraDelHorario` con negocio 08–18 y franja 07–09 → 07–08.
  - **Hecho cuando**: ninguna función toca la base.

- [x] **T19** [S2] · Citas afectadas por un cambio (pura). *Necesita: T02*
  - **Entrega** · archivos: `src/server/agenda/profesionales/solicitudes.ts`, `tests/unit/profesionales-afectadas.test.ts` · commit `feat(075): citas afectadas por un cambio de horario`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 S2 una cita fuera de la franja propuesta queda afectada` (T19, `tests/unit/profesionales-afectadas.test.ts`).
  - **Qué hacer**: en `src/server/agenda/profesionales/solicitudes.ts`, el
    tipo `CitaParaRevisar` y `citasAfectadas`, de
    [plan § 8](plan.md#solicitudests). Para el día y la hora en la zona del negocio (todo de `@/lib/time/slots`):
    `const dia = dayIsoInTz(cita.scheduledAt, timezone)`, después
    `weekdayKeyOf(dia, timezone)`, y la hora con
    `timeInTz(cita.scheduledAt.toISOString(), timezone)`. Una cita
    que cruza la medianoche local cuenta como afectada.
  - **Prueba**: `tests/unit/profesionales-afectadas.test.ts`, zona
    `America/Bogota` — cita lunes 15:00 (30 min, Poblado): con propuesta Lun
    08–12 Poblado → afectada; Lun 14–18 Poblado → no; Lun 14–18 **Laureles**
    → afectada; Lun 14–18 Poblado con `servicioIds` que no incluye el suyo →
    afectada; cita 17:45 de 30 min con franja hasta 18:00 → afectada;
    ausencia que la cruza → afectada; ausencia que termina justo a las 15:00
    → no.
  - **Hecho cuando**: la función no usa `new Date()` sin argumento.

- [x] **T20** [S5] · Pendientes: servidor, evento y rutas. *Necesita: T06*
  - **Entrega**, en 3 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T20a** · paso 1 · `src/server/agenda/profesionales/pendientes.ts`, `src/lib/agenda-profesionales.ts`, `tests/unit/profesionales-pendientes.test.ts` · prueba: quién ve qué (operador, supervisor, `profesional`); `resolverPendiente` → `no_resoluble` · commit `feat(075): pendientes de la agenda, servidor`
    - [x] **T20b** · pasos 2–4 · `src/server/events/bus.ts`, `src/server/events/visibilidad.ts`, `src/components/use-events.ts` · prueba: en `tests/unit/profesionales-pendientes.test.ts`, `eventoVisible` con el tipo nuevo (cuarto archivo tocado: es una prueba) · commit `feat(075): evento agenda.pendientes`
    - [x] **T20c** · paso 5 · `src/app/api/agenda/pendientes/route.ts`, `src/app/api/agenda/pendientes/cuenta/route.ts`, `src/app/api/agenda/pendientes/[id]/route.ts` · prueba: en `tests/unit/profesionales-pendientes.test.ts`: `PATCH { accion: "resolver" }` sobre un `solicitud_cambio` → 422; `avisar` → 422 (hasta T54) · commit `feat(075): rutas de pendientes`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 S5 el operador ve solo los avisos de su sede` (T20a, `tests/unit/profesionales-pendientes.test.ts`).
  - **Qué hacer**
    1. `src/server/agenda/profesionales/pendientes.ts`: `crearPendiente`,
       `listarPendientes`, `contarPendientes`, `resolverPendiente`, con las
       firmas y la tabla «Quién ve qué» de [plan § 8](plan.md#pendientests).
       `avisoDisponible` va en `false`, y `citasSinProfesional` y
       `citasDeInactivos` en `0`, por ahora (T54). `conversationId`: la conversación de la cita si el actor
       puede verla; `conversacionVisible` de
       `src/server/inbox/acceso-tramos.ts` devuelve una **condición SQL**:
       úsala dentro del `where` de la consulta que busca esa conversación.
       Declara el tipo `PendienteDto` en `src/lib/agenda-profesionales.ts`
       (cópialo de plan § 8) para que lo importen las pantallas.
       `resolverPendiente` devuelve `"no_resoluble"` para un pendiente
       `solicitud_cambio` (la ruta lo traduce a 422).
    2. En `src/server/events/bus.ts`, añade al tipo `SseEvent`:
       `| { type: "agenda.pendientes"; data: Record<string, never> }`.
    3. En `src/server/events/visibilidad.ts`, añade el caso
       `"agenda.pendientes"`: visible si la política del rol trae
       `sedes.leer` o `agenda.operar`.
    4. En `src/components/use-events.ts`, añade el tipo nuevo a la lista de
       eventos que el hook entrega (mira cómo está `booking.updated`).
    5. Rutas `src/app/api/agenda/pendientes/route.ts`,
       `…/pendientes/cuenta/route.ts` y `…/pendientes/[id]/route.ts`
       ([contrato § 2.8](contracts/agenda-profesionales.md#28-pendientes)). La
       acción `"avisar"` responde `422` hasta la T54.
  - **Prueba**: `tests/unit/profesionales-pendientes.test.ts` — operador de
    Poblado ve `avisar_cliente` de Poblado y no de Laureles ni
    `solicitud_cambio`; supervisor de Poblado ve los dos de Poblado; rol
    `profesional` no ve nada; resolver un `solicitud_cambio` a mano → 422.
    `eventoVisible` con el tipo nuevo: devuelve el evento para un operador y
    `null` para `profesional`.
  - **Hecho cuando**: cada escritura publica `agenda.pendientes`.

- [x] **T21** [D1–D3, S1–S3] · Proponer un cambio; rutas de horario y ausencias. *Necesita: T18, T19, T20*
  - **Entrega**, en 4 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T21a** · pasos 1 y 2 · `src/server/agenda/profesionales/franjas.ts`, `src/server/agenda/service.ts`, `tests/unit/profesionales-proponer.test.ts` · prueba: `createBlock` con `profesionalId` escribe la fila; `23P01` → `slot_taken` (`isExclusionViolation`) · commit `feat(075): leer y reemplazar franjas; ausencias como bloqueos`
    - [x] **T21b** · paso 3 · `src/server/agenda/profesionales/solicitudes.ts`, `src/lib/agenda-profesionales.ts`, `tests/unit/profesionales-proponer.test.ts` · prueba: `resumenDePropuesta` (tres casos); `aplicado`; `pendiente` con su pendiente; `ya_hay_solicitud`; `cambio_aplicado` como `"propio"` · commit `feat(075): proponer un cambio de horario`
    - [x] **T21c** · pasos 4 y 5, ruta de franjas · `src/app/api/agenda/profesionales/[id]/franjas/route.ts`, `tests/unit/profesionales-proponer.test.ts` · prueba: `?simular=1` no escribe; `sedeId` inactiva → 422 `franjas_invalidas` · commit `feat(075): rutas del horario de un profesional`
    - [x] **T21d** · paso 4, rutas de ausencias · `src/app/api/agenda/ausencias/route.ts`, `src/app/api/agenda/ausencias/[id]/route.ts`, `tests/unit/profesionales-proponer.test.ts` · prueba: `hastaUtc <= desdeUtc` → 422 `rango_invalido`; `DELETE` de una cita que no es `block` → 404 · commit `feat(075): rutas de ausencias`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 S1 un cambio propio sin citas crea cambio_aplicado` (T21b, `tests/unit/profesionales-proponer.test.ts`); `075 S2 un cambio con citas afectadas queda pendiente` (T21b, `tests/unit/profesionales-proponer.test.ts`); `075 AO4 una propuesta con afectadas no cambia las franjas` (T21b, `tests/unit/profesionales-proponer.test.ts`).
  - **Qué hacer**
    1. En `franjas.ts`: `leerFranjas(organizationId, profesionalId): Promise<FranjaDto[]>`
       y `reemplazarFranjas(tx, organizationId, profesionalId, franjas)`
       (borra las del profesional e inserta las nuevas con
       `newId("franjaProfesional")`).
    2. En `src/server/agenda/service.ts`, `createBlock` (hoy recibe
       `startUtc`, `durationMinutes` y `notes`) acepta además
       `profesionalId?: string | null` y `salaId?: string | null` y los
       escribe en la fila. Una ausencia `[desdeUtc, hastaUtc)` se convierte
       en `startUtc = desdeUtc`, `durationMinutes = (hasta − desde) / 60000`
       y `notes = motivo`. Si `createBlock` o su esquema limitan la duración,
       el tope para una ausencia es 31 días (44 640 min); el tope de 600 min
       de `POST /api/bookings` no se toca. `createBlock` usa su propia
       conexión (`getDb()`), así que **no** va dentro de la transacción de
       quien lo llama: llámalo al final. En su `catch`, además de la violación de unicidad,
       trata el SQLSTATE `23P01` como `slot_taken` (crea aquí la función
       `isExclusionViolation`, copiando la forma de `isUniqueViolation`).
    3. En `solicitudes.ts`: `proponerCambio`, con los seis pasos de
       [plan § 8](plan.md#solicitudests). Las «citas» que recibe
       `citasAfectadas` son las de ese profesional con `kind = 'session'`,
       `status = 'agendada'`, `is_test = false` y `scheduled_at > now()`.
       El `resumen` de los pendientes y de la solicitud sale de una función
       **pura** que creas aquí, en `solicitudes.ts`:
       `resumenDePropuesta(vigentes: FranjaDto[], propuesta: PropuestaCambio, nombres: { sede: Record<string, string> }, timezone: string): string`
       — para `ausencia`: «No atiende el {fecha} de {hora} a {hora}.»; para
       `horario`: por día, lo que deja y lo que añade («Deja el lunes de
       14:00 a 18:00 en Poblado. Añade el sábado de 08:00 a 10:00 en
       Poblado.»). El pendiente antepone el nombre: «{nombre}: {resumen}».
       Declara también el tipo `SolicitudDto`
       ([contrato § 2.7](contracts/agenda-profesionales.md#27-solicitudes-de-cambio))
       en `src/lib/agenda-profesionales.ts` y una función
       `solicitudPendienteDe(organizationId, profesionalId): Promise<SolicitudDto | null>`
       que el `GET` de franjas usa; por ahora con `puedoAprobar: false` y
       `puedoRetirar: false` (la T53 los calcula).
    4. Rutas `src/app/api/agenda/profesionales/[id]/franjas/route.ts` (GET,
       PUT, `?simular=1`), `src/app/api/agenda/ausencias/route.ts` (POST,
       `?simular=1`) y `src/app/api/agenda/ausencias/[id]/route.ts` (DELETE,
       que llama a `cancelBooking` tras comprobar que la fila es un `block`
       con `profesional_id` y que el actor puede editar ese horario). Códigos
       en [contrato §§ 2.3 y 2.4](contracts/agenda-profesionales.md#23-horario-de-un-profesional).
       Permiso: `puedeEditarHorario(actor, id, sedeIds)` con las sedes de las
       franjas vigentes **y** de las propuestas. El `GET` de franjas
       devuelve además `timezone` (la de la agenda), porque quien no es
       propietario no puede leer `GET /api/calendar/settings`.
    5. En el `PUT`, valida que cada `sedeId` exista y esté activa, y que cada
       id de `servicioIds` sea un servicio activo de la organización
       (`422 franjas_invalidas` si no).
  - **Prueba**: `tests/unit/profesionales-proponer.test.ts`, simulando la
    base — `resumenDePropuesta` (ausencia; horario que quita una tarde; horario
    que añade un día); sin citas afectadas → `aplicado`; con una →
    `pendiente` y se crea un pendiente `solicitud_cambio`; segunda propuesta → `ya_hay_solicitud`;
    quien actúa como `"propio"` sin afectadas → se crea `cambio_aplicado`;
    `?simular=1` no escribe.
  - **Hecho cuando**: una propuesta con citas afectadas **no** cambia
    `franja_profesional`.

- [x] **T22** [D1–D4, P3] · Editor de horario (pantalla). *Necesita: T21, T15*
  - **Entrega**, en 3 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T22a** · pasos 1 y 2 · `src/components/agenda/horario-profesional.tsx` · prueba: sección `horario`: `D1 el editor muestra el turno partido`, `D4 una franja fuera del horario avisa` · commit `feat(075): editor de horario de un profesional`
    - [x] **T22b** · pasos 3 y 4 · `src/components/agenda/horario-profesional.tsx`, `src/lib/agenda-profesionales.ts`, `tests/unit/profesionales-tipos.test.ts` · prueba: `textoCitasFuera` (1 y 2); sección `horario`: `S2 un cambio que deja citas fuera avisa y cambia el botón` · commit `feat(075): el editor avisa de las citas afectadas`
    - [x] **T22c** · pasos 5 y 6 · `src/components/agenda/horario-profesional.tsx`, `src/app/(app)/settings/profesionales/[id]/page.tsx`, `src/components/settings/agenda-client.tsx` (solo si el paso lo nombra) · prueba: sección `horario`: `D3 No atiende crea una ausencia y Quitar la borra`, `D2 Solo algunos se guarda…` · commit `feat(075): ausencias en el editor y su página`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 S2 el aviso dice 1 cita o n citas` (T22b, `tests/unit/profesionales-tipos.test.ts`).
  - **Qué hacer**
    1. `src/components/agenda/horario-profesional.tsx` (`"use client"`),
       props `{ profesionalId: string }`. Carga
       `GET /api/agenda/profesionales/{id}/franjas`, sedes
       (`GET /api/settings/sedes`) y servicios (`GET /api/agenda/servicios`).
       Sigue el mockup K ([plan § 12](plan.md#12-pantallas)):
       - una fila por día (`DIAS`, `ETIQUETA_DIA`); en cada una, sus franjas:
         `[inicio] a [fin]` (dos `<input type="time" step="300">`), sede
         (`<select>`; oculto si hay una sola), «Atiende» (`<select>`: «Todo»
         o «Solo algunos…», que despliega casillas con los servicios) y «×»;
       - «+ otra franja» en cada día (copia el patrón del editor de horario
         de `src/components/settings/agenda-client.tsx`);
       - un día sin franjas dice «No atiende».
    2. Si `fueraDelHorarioDelNegocio` no está vacío: aviso ámbar «Hay horas
       fuera del horario de atención: no se ofrecerán.» con la lista.
    3. «Guardar»: primero `PUT …?simular=1`. Si `afectadas` está vacío, hace
       el `PUT`. Si no, muestra `textoCitasFuera(afectadas.length)`: una función
       pura que añades a `src/lib/agenda-profesionales.ts` y que devuelve
       «1 cita queda fuera del nuevo horario» con 1 y «{n} citas quedan
       fuera del nuevo horario» con 2 o más (prueba en
       `tests/unit/profesionales-tipos.test.ts`, con 1 y con 2);
       la lista (hora, cliente, servicio) y dos botones: «Cancelar» y
       «Enviar al supervisor» (o «Continuar» si `puedo === "directo"`); ese
       botón hace el `PUT` (que responderá 202). Tras un 202 con
       `puedo === "directo"`, muestra «Quedó en Pendientes: resuelve las
       citas para aplicar el cambio.».
    4. Con `solicitud` pendiente: franja superior «Cambio pendiente del
       supervisor» + el `resumen`, el formulario en solo lectura, y el botón
       «Retirar solicitud» (la acción llega en la T53; por ahora,
       deshabilitado con el título «Disponible pronto»).
    5. Sección «No atiende»: lista de `ausencias` (fecha, de–a, motivo,
       «Quitar») y un formulario: fecha, «todo el día» (casilla) o desde /
       hasta, motivo. Convierte la fecha y horas a UTC con
       `zonedWallClockToUtc` de `@/lib/time/slots` (devuelve `Date | null`)
       y la `timezone` que trae el `GET …/franjas`. Mismo flujo de
       simular → confirmar.
    6. `src/app/(app)/settings/profesionales/[id]/page.tsx`: bandera, permiso
       (`puedeConfigurarCatalogo`), título con el nombre y
       `<HorarioProfesional profesionalId={id} />`.
  - **Prueba**: `textoCitasFuera` en `tests/unit/profesionales-tipos.test.ts`; el resto lo cubren los guiones (ver la entrega).
  - **Hecho cuando**: se puede cargar un turno partido en dos sedes.

- [x] **T22d** [D3] · Ausencias de varios días y su propio aviso. *Necesita: T22, T69*
  Añadida el 20 de diciembre, al ver la pantalla en vivo: el formulario de
  «No atiende» solo dejaba cargar un día, y unas vacaciones de dos semanas
  pedían catorce altas. El servidor ya admite hasta 31 días.
  - **Entrega**, en 2 commits:
    - [x] **T22d-1** · `src/components/agenda/horario-profesional.tsx`, `src/lib/agenda-profesionales.ts`, `tests/unit/profesionales-tipos.test.ts` · commit `feat(075): ausencias de varios días y su aviso`
    - [x] **T22d-2** · `scripts/e2e-profesionales-pantallas.mjs`, `specs/075-agenda-por-profesional/e2e.md`, este archivo (la cuenta de la sección `horario` en Q04 y Q05 y la trazabilidad de D3) · commit `test(075): el guion del editor prueba una ausencia de varios días`
  - **Casos con nombre**: `075 D3 el aviso de una ausencia dice 1 cita o n citas` (`tests/unit/profesionales-tipos.test.ts`).
  - **Qué hacer**
    1. En el formulario de «No atiende», debajo de «Fecha», un campo
       opcional con `<label>` **«Hasta el día»** (`<input type="date">`).
       Vacío = un solo día (como hoy). Con valor: la ausencia va de la fecha
       a ese día, los dos incluidos; con «Todo el día», de las 00:00 del
       primero a las 24:00 del último; con horas, de «Desde» del primer día
       a «Hasta» del último. Un «Hasta el día» anterior a la fecha →
       «El último día no puede ser anterior al primero.», sin pedir nada al
       servidor. Más de 31 días → el mensaje del servidor.
    2. En la lista, una ausencia de varios días se escribe «del {día corto}
       al {día corto}» (por ejemplo «del lun 21 dic al vie 1 ene»), y su
       `aria-label` igual.
    3. `textoCitasEnAusencia(n)` en `src/lib/agenda-profesionales.ts`:
       «1 cita cae en esa ausencia» con 1 y «{n} citas caen en esa ausencia»
       con 2 o más. El diálogo de confirmación de una **ausencia** usa ese
       texto (el de un cambio de horario sigue con `textoCitasFuera`).
    4. Guion: una comprobación nueva en la sección `horario` de pantallas,
       con la etiqueta `D3 una ausencia de varios días se guarda de una vez`
       (cargar del lunes al miércoles de la semana siguiente a `LUN`, todo el
       día, a un doctor sin citas esos días; la lista la muestra como una
       sola fila «del … al …»; por API, una sola ausencia de 72 h; «Quitar»
       la borra). La sección pasa de 7 a 8 comprobaciones.
  - **Prueba**: el caso con nombre, en rojo antes; la sección `horario` de
    pantallas dos veces seguidas sobre la misma base, 8 de 8.

- [x] **T68** · Guion `e2e-profesionales.mjs`: sección `horario`. *Necesita: T66, T21*
  - **Entrega** · archivos: `scripts/e2e-profesionales.mjs`, `scripts/lib/profesionales-e2e.mjs` (solo si falta algo en `prepararHorarios`) · commit `test(075): guion E2E del horario y las solicitudes`
  - **Qué hacer**: la sección `horario` de [e2e.md § 4.2](e2e.md#42-scriptse2e-profesionalesmjs--catálogo-horario-modo-motor),
    18 filas. Las citas de Ruiz las inserta por SQL (aún no hay motor): copia
    la forma de los `INSERT INTO booking` de `scripts/e2e-recordatorios.mjs`
    y añade `profesional_id`, `servicio_id`, `sede_id`, `sala_id`.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q04.

- [x] **T69** · Guion de pantallas: sección `horario`. *Necesita: T67, T22*
  - **Entrega** · archivos: `scripts/e2e-profesionales-pantallas.mjs` · commit `test(075): guion E2E del editor de horario`
  - **Qué hacer**: la sección `horario` de [e2e.md § 4.6](e2e.md#46-scriptse2e-profesionales-pantallasmjs--playwright),
    8 filas, con los textos de la T22 (la octava, `D3 una ausencia de varios
    días se guarda de una vez`, llega con la T22d).
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q04.

- [x] **Q04** · Horario, ausencias y solicitudes — hito H2. *Necesita: T18–T22, T68, T69*
  1. `sh scratch/commits-075.sh T18 T19 T20 T21 T22 T68 T69` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/profesionales-franjas.test.ts tests/unit/profesionales-afectadas.test.ts tests/unit/profesionales-pendientes.test.ts tests/unit/profesionales-proponer.test.ts`
     → `4 passed` en archivos.
  4. `sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q04.log` → `health=200`.
  5. `sh scratch/correr-075.sh e2e-profesionales q04-api catalogo,horario` → dos veces `exit=0 fallos=0`.
  6. `sh scratch/correr-075.sh e2e-profesionales-pantallas q04-pantallas ajustes,horario` → dos veces `exit=0 fallos=0`.
  7. `sh scratch/parar-075.sh` → `0`.

---

## Fase 4 · El motor [M1–M6, A1, A3] — hito H3

> **Construido el 20 de diciembre (T23–T29, solo unitarias; aún sin
> correr contra Postgres). Lo que deben saber las tareas siguientes
> (T30–T35, T22d, T70–T73):**
>
> - **Archivos nuevos**, todos en `src/server/agenda/profesionales/`:
>   `motor.ts` (puro), `modo.ts`, `carga.ts` y `disponibilidad.ts`. Solo
>   `carga.ts` y `disponibilidad.ts` importan el motor; `availability.ts`
>   no se tocó.
> - **Límites elegidos, cada uno con su prueba**: los intervalos son
>   `[inicio, fin)`; las citas pegadas del mismo doctor se permiten (la
>   limpieza retiene la sala, no al doctor); una cita cabe entera en un solo
>   tramo (08–12 y 12–14 no se suman); el aviso mínimo exactamente igual a
>   la hora la deja pasar; un paso o una duración no positivos devuelven
>   `[]`; `elegirProfesional` sin candidatos lanza un error.
> - **Qué ocupa**: un bloqueo sin doctor ni sala es un cierre general y
>   ocupa solo su duración; una cita (`session`) sin doctor ni sala —la de
>   antes de la feature— no retiene a nadie (la spec: «no retienen doctor ni
>   consultorio»; corregido tras la revisión, R6); una cita con sala y sin
>   doctor ocupa la sala y no cuenta en `citasPorDia`; un bloqueo con sala
>   la ocupa con limpieza 0. Las citas `is_test` no ocupan.
> - **Sede**: la preferida se decide sobre toda la ventana pedida, no día
>   por día; «solo el habitual» pesa más que la sede preferida; las franjas
>   y las salas de una sede retirada no se ofrecen. Con `contactId` y
>   `sedeId`, `huecosProfesional` pasa la sede como explícita a
>   `resolverSedeDeCita`, que lanza `BookingError("invalid")` si no está
>   activa.
> - **Interruptor con la bandera apagada**: pedir encender no enciende ni da
>   error (200, guardado apagado), y guardar otros ajustes no borra un
>   interruptor que ya estaba encendido. El `GET` de ajustes no trae la
>   llave `profesionales` con la bandera apagada.
> - **Ajustes**: una regla desconocida al guardar lanza
>   `CalendarSettingsError("Regla desconocida: …")`; una ya guardada que no
>   existe se lee como `"orden"`. `resolverPreferido` con `pedidoId: ""`
>   cuenta como sin pedido. `buscarHueco` solo fuerza `cualquierProfesional`
>   a `true` cuando viene `profesionalId`.
> - **T26b también toca `settings.ts`** (guardar el interruptor vive allí).
>   El rol de operador en las pruebas es `member`; `operator` no existe.
> - **Pendiente de ver contra Postgres real** (lo hacen las secciones `modo`
>   y `motor` de T70): la consulta de `pg_constraint` de `modo.ts`
>   (`restriccionesListas`) y la ventana de citas de `carga.ts`
>   (`scheduled_at + make_interval(mins => …)`, comparada con la fecha en
>   ISO `::timestamp`; la columna guarda UTC sin zona, así que la `Z` se
>   descarta y el valor coincide).
> - **Números al cerrar el bloque**: 203 archivos y 2.888 pruebas, con la
>   bandera apagada y con `AGENDA=on PROFESIONALES=on`.
>
> **Construido el 20 de diciembre (T30–T33, T70, T71). Lo que deben saber
> las tareas siguientes (T34, T35, T22d, T72, T73 y las fases 5–7):**
>
> - **Archivos nuevos**: `profesionales/reserva.ts` y
>   `profesionales/habitual.ts`. `service.ts` gana `isExclusionViolation`
>   (`23P01`), `recursosParaRespuesta` y `profesionalActivo`.
> - **Con `profesionalId`, el hueco tiene que ser de ese profesional**: no se
>   cambia de doctor en silencio. Sin él vale cualquier apto a esa hora (lo
>   que se confirma es la hora que la persona eligió) y el preferido o el
>   habitual solo desempatan.
> - **Tras un choque**, las alternativas del operador conservan al
>   profesional que pidió; las del agente no fijan ninguno. Al mover, las
>   alternativas excluyen la propia cita y mantienen su duración.
> - **`rescheduleBooking` va por el motor nuevo solo si** la cita es
>   `session`, tiene profesional **y el modo está encendido**; si no, por el
>   camino de hoy (que ahora también acepta `23P01`). El `activo` del
>   profesional se lee en una consulta aparte, no en la de la cita.
> - **`fijarHabitualAlAsistir` no hace nada** si el profesional de la cita
>   está inactivo. `cambiarHabitual` no comprueba que el contacto exista
>   (lo comprueba quien lo llama: T47).
> - **Títulos**: un servicio sin nombre de contacto sale solo; los nombres
>   en blanco se omiten. Los nombres para el título del evento y para
>   `recursos` se leen con tolerancia: un fallo ahí no rompe una cita ya
>   creada.
> - **`BookingListItem` trae las llaves nuevas** (`null`, `0`, `false`)
>   también con la bandera apagada.
> - **`GET /api/calendar/availability`**: un `excludeBookingId` que el actor
>   no puede leer se ignora; el servicio de la cita que se mueve gana al
>   parámetro `servicioId`. **Hueco abierto, para la T39/T49**: `contactId` y
>   `conversationId` no pasan por el filtro de lectura del actor, así que
>   `preferido` puede decir quién es el doctor habitual de un paciente que
>   el actor no ve.
> - **Dos filas de e2e.md contradecían lo construido y se corrigieron**:
>   `C3 el servicio por defecto no se desactiva` solo vale con el modo
>   encendido (contrato § 2.6) y va después de `R4 el modo enciende`;
>   `AO7 la cita de prueba no cuenta en Citas` acepta que Citas la traiga
>   con `isTest: true` (así es desde la 015), nunca como cita real.
> - **Los guiones**: `modo` empieza apagando el interruptor; `quitarAusencias`
>   vive en el guion, no en la biblioteca; `carrera` cancela a la ganadora de
>   cada ronda para reutilizar las horas. Al terminar `modo`, `motor`,
>   `carrera` y `laboratorio` el modo queda **encendido**.
> - **Primera corrida del motor contra Postgres real**: la consulta de
>   `pg_constraint` y la ventana con `make_interval` funcionan. `modo` 6/6,
>   `motor` 18/18, `carrera` 5/5, `laboratorio` 3/3; el guion entero 73/73,
>   dos veces sobre una base nueva; regresión con la bandera encendida y el
>   interruptor apagado: 75/75, 98/98, 438/438, bajas en verde y 298/298.
>   206 archivos y 3.001 pruebas, con la bandera apagada y encendida.
>
> **Construido el 20 de diciembre (T34, T35, T22d, T72, T73) y hito H3
> cerrado (Q05). Lo que deben saber las fases 5–10:**
>
> - **Las funciones puras de las pantallas viven en
>   `src/lib/agenda-profesionales.ts`** (`consultaAQuery`, `etiquetaDeHora`,
>   `hayVariasSedes`, `textoCitasEnAusencia`…) con sus pruebas en
>   `tests/unit/profesionales-tipos.test.ts`. Las tareas de pantalla que
>   vienen siguen esa forma: la lógica fuera del componente y probada.
> - **`SelectorHorario`**: `onOpciones(opciones, { preferido, motivoVacio })`
>   (segundo argumento nuevo); con el modo encendido la primera lectura va
>   sin parámetros y las siguientes con `consulta`; sin `consulta` la URL es
>   la de hoy. Las horas van en tres columnas cuando traen profesional.
> - **Ajustes → Agenda**: el interruptor «Agendar por {profesional}» guarda
>   al momento (un `PUT` parcial), no con el «Guardar» de arriba; apagar se
>   puede siempre, encender solo sin requisitos pendientes. Apagado dice
>   «Apagado, las citas se agendan como siempre.» (texto que el diseño no
>   definía; **lo confirma el dueño**). El mínimo del paso es 5 solo con la
>   bandera encendida; apagada sigue en 10.
> - **Agendar desde el chat**: «Ver con cualquiera» se reinicia al cambiar
>   el tipo de cita o el doctor. El `POST` lleva el profesional de la hora
>   elegida, no el del selector.
> - **Ausencias de varios días**: «del … al …» para días enteros; con horas,
>   «del lun 28 dic, 14:00 al mié 30 dic, 10:00».
> - **En los guiones**: quien agenda por API es el operador, conectado
>   (`/api/presencia`) y con el hilo asignado por el propietario
>   (`llevaElOperador`); el estado de la cita lo cambia quien lleva el chat;
>   la cita marcada «Asistió» se borra por SQL en el `finally`, y el hilo se
>   suelta (`soltarHilo`). En pantalla agenda el propietario tras tomar el
>   hilo, y el habitual se fija por SQL hasta la T47. `api()` de la
>   biblioteca solo conserva la primera línea de un error de red (antes
>   dejaba la cookie de sesión de pruebas en el registro).
> - **Tres filas `A5` de `agendar` salen `SKIP`** hasta la T47; la Q08 ya no
>   las acepta.
> - **Hueco a cerrar en la T77**: el aviso de una ausencia que pisa citas
>   («1 cita cae en esa ausencia») solo lo cubre una prueba unitaria.
> - **Q05, corrida del orquestador sobre bases nuevas**: 206 archivos y
>   3.030 pruebas con la bandera apagada y encendida; las 15 unitarias del
>   hito, 391 pruebas; `pnpm build` en 0; `e2e-profesionales` 83/83 dos
>   veces, con 3 `SKIP`; `e2e-profesionales-pantallas`
>   (`ajustes,horario,agendar`) 33/33 dos veces; regresión con la bandera
>   encendida y el interruptor apagado igual que la línea base (75/75,
>   98/98, 438/438, bajas en verde, 298/298).
>
> **Revisión independiente del hito H3 (20 de diciembre) y sus arreglos.**
> Un revisor que no construyó nada leyó el motor y la reserva, rompió el
> código a propósito 28 veces y atacó la base real con unas 1.250 reservas
> simultáneas o solapadas. **Cero dobles reservas, cero fugas entre
> organizaciones, y el modo apagado igual que hoy.** Encontró y quedó
> arreglado, cada cosa con su prueba primero:
>
> - **Un choque simultáneo respondía 500** (`40P01`, un deadlock entre las
>   dos restricciones de exclusión). Ahora, en el modo por profesional,
>   crear y mover vuelven a resolver los recursos y reintentan la escritura
>   como máximo 2 veces ante `23P01` o `40P01`; sin hueco o agotados,
>   `slot_taken` con alternativas. El reintento conserva al profesional
>   pedido. En `createBlock` y `markBookingStatus`, y con el modo apagado,
>   `40P01` es `slot_taken`. De diez simultáneas por una hora donde caben
>   dos, entran dos.
> - **Una fecha imposible daba 500** con el modo encendido: un `from`/`to`
>   que no es un día real se trata como ausente y un `startUtc` fuera de
>   rango responde lo mismo que con el modo apagado. La validación vive en
>   `src/lib/time/slots.ts` y la usan `huecosProfesional` y `cargarEntrada`
>   (cubre también las horas del cerebro, T37).
> - **Una cita de antes de la feature cerraba la hora a toda la clínica.**
>   Solo un **bloqueo** sin profesional ni sala es un cierre; una cita
>   `session` sin ellos no ocupa a nadie en el motor nuevo (spec:
>   «no retienen doctor ni consultorio»). El plan decía lo contrario y se
>   corrigió.
> - **Una hora ofrecida podía no ser confirmable** (la sede preferida se
>   decidía con ventanas distintas al ofrecer y al confirmar). Ahora toda
>   hora que devuelve `huecosProfesional` se confirma con `buscarHueco`:
>   al confirmar, la sede es una preferencia (si la hora existe en dos
>   sedes gana la preferida), no un descarte. **También la sede explícita:
>   sin profesional pedido y sin hueco en ella a esa hora, confirma en la
>   otra y la respuesta trae el `lugar`** (las pantallas y las ofertas del
>   agente siempre llevan profesional, así que solo afecta a una llamada
>   directa a la API; **lo confirma el dueño**). Mover conserva la sede
>   cuando puede.
> - **La ausencia que choca con una cita ya empezada o realizada** decía
>   «Ya tiene una ausencia en esas horas»; ahora «Tiene una cita en esas
>   horas.», con el mismo código `rango_invalido`.
> - **Pruebas que faltaban**: los inicios desde la medianoche local (pasos
>   120 y 45, y una zona de media hora); la cita `realizada` sigue
>   reteniendo profesional y sala en la base (guion de la migración, ahora
>   14 comprobaciones); la cita que empezó antes de la ventana pedida.
> - **No era un fallo**: un paso con decimales ya se guardaba entero
>   (`clampInt` redondea); quedó una prueba que lo fija.
> - **Contrato § 0 corregido**: `GET /api/bookings` y
>   `GET /api/calendar/settings` traen siempre las llaves nuevas con valor
>   neutro; en las demás rutas no aparecen con el modo apagado.
> - **Sin explicar**: una vez, en `M5 diez simultáneas…`, entró una en vez
>   de dos (sin solapes ni 500), justo después de una corrida que se cayó y
>   dejó una cita sin borrar. No se repitió en 19 corridas más; la fila
>   imprime qué más ocupaba la hora si vuelve a pasar.
> - **Queda anotado, sin tocar**: reservar mientras se desactiva una sala
>   puede dejar una cita en una sala inactiva (carrera rara, sin doble
>   reserva); un rango de 400 días con muchos doctores puede tardar; mover
>   la cita de un doctor dado de baja elige a otro apto sin avisar hasta que
>   exista el aviso «otro doctor» (T40–T42); **el interruptor no se enciende
>   en Oral 10 antes de T37, T38 y T46** (hoy el diálogo «Mover a» de Citas
>   y el cerebro no saben de doctores).
> - **Números tras los arreglos, corrida del orquestador sobre bases
>   nuevas**: 206 archivos y 3.067 pruebas con la bandera apagada y
>   encendida; `pnpm build` en 0; `e2e-profesionales` 89/89 dos veces (3
>   `SKIP`), `carrera` sola 6/6 tres veces más; la prueba de carga del
>   revisor (900 peticiones) sin un solo 500; pantallas 33/33 dos veces;
>   migración 14/14 dos veces; regresión igual que la línea base. Las
>   secciones del guion de API tienen ahora: `motor` 20 filas, `carrera` 6,
>   `agendar` 16 (13 sin los `SKIP`).

- [x] **T23** [P] [M1, M4] · Motor: aptos, ventanas, inicios y libre. *Necesita: T02*
  - **Entrega** · archivos: `src/server/agenda/profesionales/motor.ts`, `tests/unit/profesionales-motor-base.test.ts` · commit `feat(075): motor, aptos, ventanas, inicios y libre`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 D4 la franja se recorta al horario del negocio` (T23, `tests/unit/profesionales-motor-base.test.ts`); `075 M4 los inicios se alinean al paso` (T23, `tests/unit/profesionales-motor-base.test.ts`).
  - **Qué hacer**: crea `src/server/agenda/profesionales/motor.ts` con los
    tipos de [plan § 5](plan.md#5-el-motor-motorts-puro) y estas cuatro
    funciones (firmas ahí):
    1. `profesionalesAptos`: si `servicio.especialidadId` es `null`, todos; si
       no, los que la tienen en `especialidadIds`.
    2. `ventanasDelDia`: para cada franja cuyo `dia` es
       `weekdayKeyOf(diaISO, timezone)` y que admite el servicio (`servicioIds === null`
       o lo incluye): recórtala contra **cada** intervalo de
       `horarioNegocio[dia]` (mayor de los inicios, menor de los fines;
       descarta si queda vacía) y convierte los extremos con
       `zonedWallClockToUtc(diaISO, "HH:mm", timezone)`, que devuelve
       `Date | null`: usa `.getTime()` y descarta el tramo si alguno es
       `null`. Devuelve milisegundos.
    3. `iniciosAlineados`: el primer inicio es el menor
       `medianocheMs + k · pasoMinutos` que sea `>= desdeMs`; sigue sumando el
       paso mientras `inicio + duracionMinutos <= hastaMs`.
    4. `estaLibre`: ningún intervalo cumple `inicio < hastaMs && fin > desdeMs`.
  - **Prueba**: `tests/unit/profesionales-motor-base.test.ts`, zona
    `America/Bogota`:
    - `profesionalesAptos`: servicio sin especialidad → todos; con
      Endodoncia → solo Gómez.
    - `ventanasDelDia`: franja Lun 07:00–12:00 y negocio 08:00–18:00 → un
      tramo 08:00–12:00; franja con `servicioIds: ["otro"]` → nada; negocio
      con dos intervalos (08–12, 14–18) y franja 10–16 → dos tramos (10–12,
      14–16); día en que el negocio no abre → nada.
    - `iniciosAlineados`: tramo 08:10–10:00, paso 30, duración 30 → 08:30,
      09:00, 09:30; paso 15, duración 60, tramo 08:00–09:30 → 08:00, 08:15,
      08:30; duración mayor que el tramo → nada.
    - `estaLibre`: cita 10:00–11:00; pedir 11:00–11:30 → libre; 10:30–11:30 →
      ocupado.
  - **Hecho cuando**: el archivo no importa `@/lib/db`, no usa `Date.now()`
    ni `process.env`.

- [x] **T24** [P] [M1–M3] · Motor: elegir sala y elegir profesional. *Necesita: T23*
  - **Entrega** · archivos: `src/server/agenda/profesionales/motor.ts`, `tests/unit/profesionales-motor-eleccion.test.ts` · commit `feat(075): motor, elegir sala y profesional`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 M2 la regla menos citas elige al de menos citas` (T24, `tests/unit/profesionales-motor-eleccion.test.ts`).
  - **Qué hacer**: en `motor.ts`, `elegirSala` y `elegirProfesional`
    ([plan § 5](plan.md#funciones-auxiliares-exportadas-cada-una-con-su-prueba)).
    1. `elegirSala`: filtra por `sedeId`; si `equipamientoRequerido` no es
       `null`, la sala debe tener una etiqueta con la misma
       `claveEquipamiento`; debe estar libre en
       `[inicioMs, inicioMs + (duracionMinutos + sala.limpiezaMinutos) · 60000)`
       según `ocupadoSala[sala.id]`. Ordena por `orden` y luego `id`; devuelve
       la primera o `null`.
    2. `elegirProfesional`: los seis casos del paso 6 de
       [«El algoritmo»](plan.md#el-algoritmo-de-calcularhuecos-paso-a-paso).
  - **Prueba**: `tests/unit/profesionales-motor-eleccion.test.ts`:
    - Sala: dos salas libres → la de menor `orden`; la primera ocupada → la
      segunda; **limpieza**: sala con cita 10:00–11:00 y limpieza 10 (su
      ocupado ya dice 10:00–11:10): pedir 11:00 de 30 min → no; pedir 11:30 →
      sí; pedir 09:30 de 30 min con limpieza 10 → **no** (su limpieza
      chocaría con la cita de las 10:00); equipamiento «Rayos X Panorámico»
      pedido como «rayos x panorámico» → sirve; sede distinta → `null`.
    - Profesional: preferido presente → gana con su motivo; `totalAptos: 1` →
      `"unico"`; regla `orden` → el de menor `orden`, motivo `"orden"`; regla
      `menos_citas` con Ruiz 3 y Gómez 1 → Gómez, `"menos_citas"`; empate en
      citas → menor `orden`.
  - **Hecho cuando**: las dos funciones son deterministas (mismo resultado
    con la entrada en otro orden).

- [x] **T25** [M1–M4, O1] · Motor: `calcularHuecos`. *Necesita: T24*
  - **Entrega** · archivos: `src/server/agenda/profesionales/motor.ts`, `tests/unit/profesionales-motor.test.ts` · commit `feat(075): motor, calcularHuecos`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 D2 la franja limitada no ofrece otro servicio` (T25, `tests/unit/profesionales-motor.test.ts`); `075 D3 una ausencia quita las horas del profesional` (T25, `tests/unit/profesionales-motor.test.ts`); `075 M1 sin sala libre no hay hora` (T25, `tests/unit/profesionales-motor.test.ts`); `075 M1 sin profesional que haga el servicio no hay hora` (T25, `tests/unit/profesionales-motor.test.ts`); `075 M2 con habitual todas las horas son suyas` (T25, `tests/unit/profesionales-motor.test.ts`); `075 M3 la limpieza ocupa la sala y no al profesional` (T25, `tests/unit/profesionales-motor.test.ts`); `075 O1 sin horas en la sede preferida se ofrecen las de otra` (T25, `tests/unit/profesionales-motor.test.ts`); `075 AO1 cada hueco trae profesional y sala` (T25, `tests/unit/profesionales-motor.test.ts`).
  - **Qué hacer**: implementa los 7 pasos de
    [«El algoritmo»](plan.md#el-algoritmo-de-calcularhuecos-paso-a-paso) en
    `motor.ts`. Usa `eachDateInRange` de `@/lib/time/slots`.
  - **Prueba**: `tests/unit/profesionales-motor.test.ts`. Arma un ayudante
    `entrada(cambios)` con los datos del quickstart § 2 (Ruiz, Gómez, dos
    consultorios en Poblado, uno en Laureles, negocio 08–18, paso 30,
    limpieza 10, un solo día: un lunes). Casos, uno por `it`:
    1. **M1 sin sala**: las dos salas de Poblado ocupadas de 10:00 a 11:10 →
       no hay hueco a las 10:00 ni 10:30 ni 11:00, aunque Ruiz esté libre.
    2. **M1 sin profesional**: servicio Ortodoncia en lunes (Pérez solo
       sábados) → `[]`.
    3. **Dos a la vez**: Ruiz con cita 10:00 en Consultorio 1; Valoración a
       las 10:00 → se ofrece Gómez en Consultorio 2.
    4. **M3**: cita de Ruiz 10:00–11:00 en Consultorio 1 (ocupado hasta
       11:10) → a las 11:00 Ruiz se ofrece en **Consultorio 2**.
    5. **M4 paso 30 y limpieza 10**: con una sola sala, tras una cita
       10:00–11:00, el siguiente hueco en esa sala es 11:30.
    6. **M4 paso 15**: horas 08:00, 08:15, 08:30…
    7. **Duración del servicio**: Diseño de sonrisa (60), con una entrada
       que solo tiene a Ruiz → `endUtc − startUtc` es 60 min y no hay hueco
       a las 11:30 (su franja acaba a las 12:00). Con Gómez también cargado
       (lunes 08:00–13:00), las 11:30 se ofrecen con Gómez.
    8. **M2 orden**: Diseño de sonrisa, los dos libres → Ruiz (orden 1),
       motivo `"orden"`.
    9. **M2 habitual**: `preferidoId` Gómez, `soloPreferido: true` → todas las
       horas son de Gómez, motivo `"habitual"`.
    10. **M2 «algo antes»**: `soloPreferido: false` con preferido Gómez que
        empieza a las 08:00 y Ruiz también → a las 08:00 gana Gómez; a las
        14:00 (Gómez ya no atiende) se ofrece Ruiz.
    11. **Único**: Endodoncia → motivo `"unico"`.
    12. **Franja limitada**: jueves en Laureles, Gómez solo Endodoncia →
        Valoración no ofrece a Gómez ese día.
    13. **Aviso mínimo**: `minInicioMs` a las 09:10 → el primer hueco es
        09:30.
    14. **Cierre general**: un intervalo en `cierres` 12:00–14:00 → nada lo
        cruza.
    15. **O1 sede**: `sedePreferidaId` Poblado con horas en Poblado y en
        Laureles → solo Poblado; con Poblado sin horas → las de Laureles.
    16. **Equipamiento**: Radiografía → solo en Consultorio L1 (Laureles).
    17. **Orden de salida**: `startUtc` ascendente y **un** hueco por hora.
    18. **Ausencia**: Ruiz con ocupado 10:00–12:00 → sin horas suyas ahí.
  - **Hecho cuando**: los 18 casos pasan y el archivo sigue sin importar la
    base.

- [x] **T26** [M2, M4] · Ajustes de la agenda y el modo. *Necesita: T05, T11*
  - **Entrega**, en 3 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T26a** · paso 1 · `src/server/agenda/settings.ts`, `tests/unit/bot-availability-date.test.ts` · prueba: las pruebas de ajustes de hoy siguen verdes con los tres campos nuevos; `slotMinutes: 5` se guarda como 5 y `4` se recorta a 5 (`clampInt`, no se rechaza) · commit `feat(075): ajustes nuevos de la agenda`
    - [x] **T26b** · paso 2 y 3 · `src/server/agenda/profesionales/modo.ts`, `tests/unit/profesionales-modo.test.ts` · prueba: los cuatro casos de la Prueba · commit `feat(075): el modo por profesional y sus requisitos`
    - [x] **T26c** · paso 4 · `src/app/api/calendar/settings/route.ts`, `tests/unit/profesionales-modo.test.ts` · prueba: `PUT { agendarPorProfesional: true }` con requisitos → 422; `GET` trae `profesionales.requisitos` solo con la bandera · commit `feat(075): ajustes de agenda aceptan el modo`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 R4 requisitosDelModo lista lo que falta en orden` (T26b, `tests/unit/profesionales-modo.test.ts`); `075 AO6 con la bandera apagada el modo nunca está encendido` (T26b, `tests/unit/profesionales-modo.test.ts`).
  - **Qué hacer**
    1. `src/server/agenda/settings.ts`: añade a `CalendarSettings`
       `agendarPorProfesional: boolean`, `reglaProfesional: ReglaProfesional`
       y `avisosAutomaticos: boolean`; léelos en `getSettings` (por defecto
       `false`, `"orden"`, `false`) y escríbelos en `upsertSettings`. Añade
       los tres también a `DEFAULT_CALENDAR_SETTINGS` y al literal
       `SETTINGS` de `tests/unit/bot-availability-date.test.ts`,
       que es un `CalendarSettings` completo y dejaría de compilar. Baja
       `LIMITS.slotMinutes.min` de 10 a **5**.
    2. Crea `src/server/agenda/profesionales/modo.ts` con las tres funciones
       de [plan § 4](plan.md#4-bandera-y-modo). `restriccionesListas` usa
       `db.execute(sql\`select count(*)::int as n from pg_constraint where conname in (…)\`)`
       y compara `n === 2` (sin `::int`, el controlador devuelve el texto
       `"2"`).
       «Profesional activo con horario» = existe un `profesional` activo con
       al menos una fila en `franja_profesional`.
    3. En `upsertSettings`: si el valor nuevo de `agendarPorProfesional` es
       `true` y el guardado era `false`, llama a `requisitosDelModo`; si
       devuelve algo, lanza `CalendarSettingsError(faltan.join(" "))`. Si
       `!profesionalesEnabled()`, fuerza `false`.
    4. `src/app/api/calendar/settings/route.ts`: acepta los tres campos en el
       `PUT` y, en el `GET`, con la bandera encendida, añade
       `profesionales: { disponible: true, requisitos }`
       ([contrato § 3.6](contracts/agenda-profesionales.md#36-get--put-apicalendarsettings)).
  - **Prueba**: `tests/unit/profesionales-modo.test.ts` — bandera apagada ⇒
    `modoProfesional` es `false` aunque el ajuste diga `true`;
    `requisitosDelModo` devuelve las cuatro frases en orden cuando falta
    todo, y `[]` cuando está todo; encender con requisitos → error;
    apagar siempre se puede.
  - **Hecho cuando**: con la bandera apagada, el `GET` no trae la llave
    `profesionales`.

- [x] **T27** [M1, M6] · Cargar la entrada del motor. *Necesita: T25, T26, T18*
  - **Entrega** · archivos: `src/server/agenda/profesionales/carga.ts`, `tests/unit/profesionales-carga.test.ts` · commit `feat(075): cargar la entrada del motor`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 R9 las citas se cuentan por día en la zona del negocio` (T27, `tests/unit/profesionales-carga.test.ts`).
  - **Qué hacer**: `src/server/agenda/profesionales/carga.ts`.
    1. Primero una función **pura**:
       `repartirOcupacion(filas, timezone): { ocupadoProfesional, ocupadoSala, cierres, citasPorDia }`
       con la tabla «Reparto de cada fila» de
       [plan § 5](plan.md#carga-y-fachada). `filas` =
       `{ id, kind, scheduledAt: Date, durationMinutes, limpiezaMinutos, profesionalId, salaId }[]`.
    2. Después `cargarEntrada` (firma en el plan), con las lecturas que ahí
       se listan. Filtro de `booking`: `status in ('agendada','realizada')`,
       `is_test = false`, y **por solapamiento** con la ventana
       `[fromISO − 1 día, toISO + 2 días)` en UTC:
       `scheduled_at < hasta` **y**
       `scheduled_at + make_interval(mins => duration_minutes + limpieza_minutos) > desde`
       (con `sql\`…\``). Así entra una ausencia de dos semanas que empezó
       antes de la ventana. No filtres solo por `scheduled_at >= desde`.
    3. `minInicioMs = now.getTime() + settings.minNoticeHours · 3 600 000`.
       `pasoMinutos = settings.slotMinutes`. `regla = settings.reglaProfesional`.
       `horarioNegocio = settings.weeklyHours`.
    4. Devuelve `null` si el servicio no existe o está inactivo.
  - **Prueba**: `tests/unit/profesionales-carga.test.ts` —
    `repartirOcupacion`: cita con profesional y sala (limpieza 10) → el
    intervalo de la sala es 10 min más largo que el del profesional; bloqueo
    sin recursos → `cierres`; ausencia (bloqueo con profesional) → ocupa al
    profesional y **no** suma en `citasPorDia`; ausencia de 10 días → un
    solo intervalo de 10 días; cita sin profesional ni sala
    (de antes de la feature) → nada (R6: no cierra la hora); `citasPorDia` agrupa por día **local** (una
    cita a las 23:30 de Bogotá cuenta en ese día, no en el siguiente UTC).
  - **Hecho cuando**: una cita `is_test` nunca llega a `repartirOcupacion`.

- [x] **T28** [M2, O1] · Fachada: `huecosProfesional` y `buscarHueco`. *Necesita: T27*
  - **Entrega** · archivos: `src/server/agenda/profesionales/disponibilidad.ts`, `tests/unit/profesionales-preferido.test.ts`, `tests/unit/profesionales-disponibilidad.test.ts` · commit `feat(075): huecosProfesional y buscarHueco`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 AO3 un pedido que no hace el servicio es profesional_no_apto` (T28, `tests/unit/profesionales-disponibilidad.test.ts`).
  - **Qué hacer**: `src/server/agenda/profesionales/disponibilidad.ts`
    ([plan § 5](plan.md#quién-es-el-preferido-disponibilidadts)).
    1. `resolverPreferido` (pura), con la tabla de casos del plan.
    2. `huecosProfesional`: `cargarEntrada` → si `null`,
       `{ huecos: [], preferido: null, motivoVacio: "servicio_invalido" }` →
       lee `contact.profesional_habitual_id` si hay `contactId` →
       `resolverPreferido` → si `pedidoNoApto`, `motivoVacio:
       "profesional_no_apto"` → sede preferida (`c.sedeId`, o
       `resolverSedeDeCita` si hay `contactId`) → `calcularHuecos` → añade
       `label` (`labelInTz`), nombres de profesional y sede.
    3. `buscarHueco`: llama a `huecosProfesional` con `fromISO` y `toISO` =
       el día local de `whenISO` ± 1 y devuelve el hueco cuyo `startUtc`
       coincide por epoch **y** (si `c.profesionalId`) es de ese profesional.
       Importante: pásale `cualquierProfesional: true` cuando viene
       `profesionalId`, para que el filtro de «solo el habitual» no esconda
       al pedido.
  - **Prueba**: `tests/unit/profesionales-preferido.test.ts` — las cinco
    filas de la tabla de `resolverPreferido`.
    `tests/unit/profesionales-disponibilidad.test.ts`, simulando
    `./carga` — servicio inexistente → `servicio_invalido`; pedido que no
    hace el servicio → `profesional_no_apto` y `huecos: []`.
  - **Hecho cuando**: ninguna de las dos funciones escribe en la base.

- [x] **T29** [A2] · La oferta recuerda profesional, servicio y sede. *Necesita: T04*
  - **Entrega** · archivos: `src/server/agenda/offers.ts`, `tests/unit/profesionales-ofertas.test.ts` · commit `feat(075): la oferta recuerda profesional, servicio y sede`
  - **Qué hacer**: en `src/server/agenda/offers.ts`:
    1. `OfferedSlot` gana tres campos **opcionales**:
       `profesionalId?: string | null`, `servicioId?: string | null`,
       `sedeId?: string | null`.
    2. `replaceOffers` los escribe (`?? null`); `getOffers` los **añade a su
       `select`** (hoy solo lee `startUtc` y `label`).
    3. `findOffered` no cambia: compara por epoch y devuelve el elemento del
       arreglo, que ahora trae los tres campos.
  - **Prueba**: crea `tests/unit/profesionales-ofertas.test.ts` simulando
    `@/lib/db` (patrón `baseCon` de `tests/unit/agenda-context.test.ts`):
    `replaceOffers` inserta `profesionalId`, `servicioId` y `sedeId`
    (y `null` cuando no vienen); `getOffers` los devuelve; `findOffered`
    devuelve el objeto con esos campos. (`tests/unit/offers.test.ts` solo
    cubre `findOffered` y `sameInstant`; no lo toques.)
  - **Hecho cuando**: todas las llamadas existentes a `replaceOffers`
    compilan sin cambios.

- [x] **T30** [M1, M5, M6, A1] · Reservar con recursos. *Necesita: T28, T29, T21*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T30a** · paso 1 · `src/server/agenda/profesionales/reserva.ts`, `tests/unit/profesionales-reserva.test.ts` · prueba: `resolverRecursos`: los casos de la Prueba que no tocan `service.ts`, y un `profesionalId` que no hace el servicio → `invalid` · commit `feat(075): resolver los recursos de una cita`
    - [x] **T30b** · pasos 2–4 · `src/server/agenda/service.ts`, `tests/unit/profesionales-reserva.test.ts` · prueba: modo apagado = hoy; operador; agente con oferta; `23P01` → `slot_taken` con `slots`; servicio de recepción → `invalid`. `agenda-sede.test.ts`, `booking-race.test.ts` y `agenda-*.test.ts` siguen verdes sin tocarlos · commit `feat(075): reservar con profesional, sala y servicio`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 M5 una violación 23P01 es slot_taken con alternativas` (T30b, `tests/unit/profesionales-reserva.test.ts`); `075 A1 la cita del operador lleva profesional, sala, servicio y duración` (T30b, `tests/unit/profesionales-reserva.test.ts`); `075 A2 el agente no agenda un servicio de recepción` (T30b, `tests/unit/profesionales-reserva.test.ts`); `075 M1 pedir un profesional que no hace el servicio es invalid` (T30a, `tests/unit/profesionales-reserva.test.ts`).
  - **Qué hacer**
    1. `src/server/agenda/profesionales/reserva.ts`: el tipo `RecursosDeCita`
       y `resolverRecursos` ([plan § 6](plan.md#reservats)). Sin `servicioId`,
       usa `servicioPredeterminado`; si tampoco hay, `BookingError("invalid",
       "Falta definir el servicio por defecto.")`. Si viene `profesionalId`
       y ese profesional no existe, está inactivo o no está en
       `profesionalesAptos` del servicio: `BookingError("invalid", "Ese
       profesional no hace ese servicio.")` (la ruta responde
       `422 invalid_body`, [contrato § 3.2](contracts/agenda-profesionales.md#32-post-apibookings)),
       **antes** de buscar hueco. Llama a `buscarHueco`; sin
       hueco, `BookingError("slot_taken", "Ese horario acaba de ocuparse.")`.
       `limpiezaMinutos`: lee la sala asignada
       (`sala.limpiezaMinutos ?? settings.bufferMinutes`).
    2. En `src/server/agenda/service.ts`, `createSessionBooking`: los tres
       cambios de [plan § 6 «Cambios en service.ts»](plan.md#cambios-en-servicets).
       No cambies el orden de lo que ya hace. La rama nueva va dentro de
       `if (await modoProfesional(input.organizationId, settings)) { … } else { /* lo de hoy */ }`.
       Ojo: más abajo, el código de hoy usa la variable `slot`
       (`slot.startUtc` para `scheduledAt` y para la etiqueta). En la rama
       nueva `slot` no existe: usa `recursos.hueco.startUtc` y
       `recursos.hueco.label`. Los dos llamadores de `findOffered` hoy lo
       usan solo como sí/no; en la rama nueva **guarda** su resultado para
       leer `profesionalId` y `servicioId`.
    3. `refreshOffer` (función privada; hoy `opts` es `{ now?: Date }`): añade
       a `opts` `servicioId?`, `profesionalId?` y `contactId?`. Con el modo
       encendido y `servicioId`, calcula con `huecosProfesional` (misma `conversationId`, mismo `servicioId`,
       mismo `profesionalId` si era pedido), toma las 3 primeras y las guarda
       con `replaceOffers` incluyendo profesional, servicio y sede.
    4. Una cita `is_test` (conversación del Laboratorio): **también** pasa
       por `resolverRecursos` (así guarda profesional y sala para que se vea
       completa), pero nunca ocupa: las restricciones y `cargarEntrada` ya la
       excluyen. No toques el guardarraíl que impide que llegue a un
       conector.
  - **Prueba**: `tests/unit/profesionales-reserva.test.ts`, con el patrón de
    `tests/unit/agenda-sede.test.ts`:
    - modo apagado → no se llama a `resolverRecursos` y la fila no lleva
      profesional (comportamiento de hoy);
    - modo encendido, operador → la fila insertada lleva `profesionalId`,
      `salaId`, `servicioId`, `limpiezaMinutos` y la duración del servicio;
    - modo encendido, agente (`requireOffer: true`) → el `servicioId` y el
      `profesionalId` salen de la oferta aunque el `input` traiga otros;
    - el `insert` lanza un error con `code: "23P01"` → `BookingError`
      `slot_taken` con `slots`;
    - servicio no agendable por el agente con `requireOffer: true` →
      `invalid`;
    - operador con `profesionalId` de alguien que no hace el servicio →
      `invalid` y no hay `insert`.
    Copia también el esquema de `tests/unit/booking-race.test.ts` para el
    caso `23P01`.
  - **Hecho cuando**: con el modo apagado, `tests/unit/agenda-*.test.ts`
    pasan sin cambiar sus aserciones (si alguno falla por un `vi.mock` al
    que le falta un módulo nuevo, añade solo ese `vi.mock`).

- [x] **T31** [A3, A5] · Mover, asistencia y profesional habitual. *Necesita: T30*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T31a** · paso 1 · `src/server/agenda/profesionales/habitual.ts`, `tests/unit/profesionales-mover.test.ts` · prueba: `fijarHabitualAlAsistir` con `realizada` sí y con `no_show` no · commit `feat(075): profesional habitual`
    - [x] **T31b** · paso 2 · `src/server/agenda/service.ts`, `tests/unit/profesionales-mover.test.ts` · prueba: mover con `excludeBookingId` y su duración; conserva profesional; inactivo → `profesionalId: null`; sin profesional → camino de hoy · commit `feat(075): mover una cita conserva su profesional`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 A3 mover conserva el profesional` (T31b, `tests/unit/profesionales-mover.test.ts`); `075 A5 marcar realizada fija el habitual` (T31a, `tests/unit/profesionales-mover.test.ts`).
  - **Qué hacer**
    1. `src/server/agenda/profesionales/habitual.ts`: `fijarHabitualAlAsistir`
       y `cambiarHabitual` ([plan § 6](plan.md#profesional-habitual-habitualts)).
       `fijarHabitualAlAsistir` no hace nada si la cita no tiene profesional,
       es `is_test` o no es `session`.
    2. En `service.ts`:
       - `rescheduleBooking` acepta `profesionalId?: string | null` y sigue
         la regla del plan (cita sin profesional → camino de hoy; con profesional → `resolverRecursos` con `excludeBookingId` y la
         duración guardada). Si el profesional de la cita está
         **inactivo** y no llega `profesionalId`, pasa `null` (cualquiera
         apto), no el suyo: lee `profesional.activo` en la misma consulta
         que trae la cita. Acepta `23P01` en su `catch`.
       - `rescheduleForConversation` pasa el `profesionalId` de la oferta
         encontrada. En el modo nuevo, si `rescheduleBooking` lanza
         `slot_taken`, vuelve a lanzarlo con alternativas:
         `new BookingError("slot_taken", mensaje, await refreshOffer(…))`.
         (Hoy `rescheduleBooking` lanza `slot_taken` **sin** `slots`; en el
         modo de hoy eso no cambia.)
       - `markBookingStatus`: tras escribir `realizada`,
         `await fijarHabitualAlAsistir(…).catch((e) => console.warn("[075] habitual", e))`.
         Acepta `23P01` en su `catch`.
  - **Prueba**: `tests/unit/profesionales-mover.test.ts` — mover una cita con
    profesional llama a `resolverRecursos` con `excludeBookingId` y su
    duración (60), no la del servicio de hoy; mover sin `profesionalId` conserva el suyo; mover la cita de un
    profesional inactivo llama a `resolverRecursos` con `profesionalId: null`;
    una cita sin profesional va por el camino de hoy;
    marcar `realizada` llama a `fijarHabitualAlAsistir`; marcar `no_show`
    no.
  - **Hecho cuando**: un fallo de `fijarHabitualAlAsistir` no cambia la
    respuesta de `markBookingStatus`.

- [x] **T32** [V3] · Título y lectura de la cita. *Necesita: T04*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T32a** · paso 1 · `src/server/agenda/titulo.ts`, `tests/unit/agenda-titulo.test.ts` · prueba: los tres casos de la Prueba · commit `feat(075): el título de la cita lleva profesional y sala`
    - [x] **T32b** · pasos 2 y 3 · `src/server/agenda/queries.ts`, `tests/unit/agenda-titulo.test.ts` · prueba: `toListItem` devuelve `profesional`, `sala`, `servicio`, `limpiezaMinutos` (prueba con una fila simulada) · commit `feat(075): la cita se lee con profesional, sala y servicio`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 V3 el título lleva servicio, profesional y sala` (T32a, `tests/unit/agenda-titulo.test.ts`).
  - **Qué hacer**
    1. `src/server/agenda/titulo.ts`: las reglas de
       [plan § 6 «Título de la cita»](plan.md#título-de-la-cita-titulots). Los
       tres parámetros nuevos son opcionales: quien no los pasa obtiene el
       título de hoy.
    2. `src/server/agenda/queries.ts`: en `baseQuery`, `leftJoin` a
       `profesional`, `sala` y `servicio` (con `and(eq(organizationId…),
       eq(id…))`); selecciona sus `id` y `nombre`, y también `profesional.activo`. Amplía el tipo privado `Row`
       con esas columnas. En `toListItem`, añade a `BookingListItem` los
       campos `profesional`, `sala`, `servicio` y
       `limpiezaMinutos` de [contrato § 3.5](contracts/agenda-profesionales.md#35-get-apibookings-y-get-apibookingsid)
       (`puedoGestionar` llega en la T39; por ahora `false`). Pasa los
       nombres a `tituloDeCita`.
    3. En `service.ts`, `tituloDelEvento` (el título que va a Google
       Calendar): pásale también los tres nombres. Léelos con una consulta
       por `id` si la función no los tiene.
  - **Prueba**: en `tests/unit/agenda-titulo.test.ts` añade — con servicio,
    profesional y sala: `Valoración — Marta G. · Dra. Ruiz · Consultorio 1`;
    con título escrito a mano: `Control · Dra. Ruiz · Consultorio 1`; sin
    nada nuevo: **exactamente** el título de hoy (las pruebas existentes no
    se tocan).
  - **Hecho cuando**: una cita de antes (sin profesional) se lee igual que
    antes, con los tres campos en `null`.

- [x] **T33** [A1] · API interna: horas y agendar. *Necesita: T30, T32*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T33a** · paso 1 · `src/app/api/calendar/availability/route.ts`, `tests/unit/profesionales-api-interna.test.ts` · prueba: modo apagado = hoy + `modoProfesional: false`; encendido, cada hora con `profesional` · commit `feat(075): horas por profesional en la API interna`
    - [x] **T33b** · pasos 2 y 3 · `src/app/api/bookings/route.ts`, `src/server/agenda/http.ts`, `tests/unit/agenda-contract.test.ts` · prueba: `POST` pasa `servicioId` y `profesionalId`; `bookingPayload` sin `recursos` = llaves de hoy (el caso de `profesionales-api-interna.test.ts` también) · commit `feat(075): agendar con servicio y profesional desde la API interna`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 R3 sin recursos el cuerpo de la cita es el de hoy` (T33b, `tests/unit/agenda-contract.test.ts`).
  - **Qué hacer**
    1. `src/app/api/calendar/availability/route.ts`
       ([contrato § 3.1](contracts/agenda-profesionales.md#31-get-apicalendaravailability)):
       - con `profesionalesEnabled()`, `opciones` gana `modoProfesional`,
         `servicios` y `profesionales` (activos);
       - con el modo encendido, calcula con `huecosProfesional` (sin
         `servicioId` → el predeterminado) y añade a cada hora `profesional`,
         `sede`, `motivo`; añade `preferido` y `motivoVacio`;
       - con `excludeBookingId`: lee esa cita (con el filtro de lectura del
         actor); usa su `servicioId` y `durationMinutes`;
       - con el modo apagado, **no cambies nada** de la respuesta de hoy
         salvo las tres llaves de `opciones`.
    2. `src/app/api/bookings/route.ts`: en el objeto `kind: "session"` del
       `postSchema`, añade `servicioId: z.string().min(1).nullish()` y
       `profesionalId: z.string().min(1).nullish()`; pásalos a
       `createSessionBooking`.
    3. `src/server/agenda/http.ts`: `bookingPayload` añade `agenda`,
       `servicio` y `lugar` **solo si la cita tiene profesional**
       ([contrato § 1.3](contracts/agenda-profesionales.md#13-post-apibotbookings-y-patch-apibotbookings)).
       Para tenerlos, `BookingResult` gana un campo opcional
       `recursos?: { agenda: {id, name}; servicio: {id, name}; lugar: {name, address, mapsUrl} }`
       que `createSessionBooking` y `rescheduleBooking` rellenan en el modo
       nuevo.
  - **Prueba**: `tests/unit/profesionales-api-interna.test.ts` — modo
    apagado: la respuesta de horas es la de hoy más `modoProfesional: false`;
    modo encendido: cada hora trae `profesional`; `POST` pasa `servicioId` y
    `profesionalId` al servicio. En `tests/unit/agenda-contract.test.ts`:
    `bookingPayload` sin `recursos` devuelve **exactamente** las llaves de
    hoy.
  - **Hecho cuando**: las pruebas existentes de estas dos rutas pasan sin
    cambiar sus aserciones.

- [x] **T34** [M2, M4] · Ajustes → Agenda: interruptor, regla, paso y limpieza. *Necesita: T26, T14*
  - **Entrega** · archivos: `src/components/settings/agenda-client.tsx` · commit `feat(075): Ajustes → Agenda, interruptor, regla, paso y limpieza`
  - **Qué hacer**, en `src/components/settings/agenda-client.tsx`, solo si la
    respuesta del `GET` trae `profesionales`:
    1. Tarjeta nueva «Agendar por {profesional}», arriba de «Palabras»:
       - `Switch` «Agendar por {profesional}». Si `requisitos` no está vacío,
         el interruptor está deshabilitado y debajo se listan las frases
         («Para encenderlo falta:»). Encendido, ayuda: «Cada cita lleva
         {profesional}, {sala} y {servicio}.».
       - «Cuando varios pueden atender» (`<select>`): «Seguir el orden de la
         lista» (`orden`) / «Quien tenga menos citas ese día» (`menos_citas`).
    2. Con el interruptor **encendido**, cambia dos etiquetas de los campos
       que ya existen (sin cambiar qué guardan):
       - `slotMinutes` → «Cada cuánto empieza una cita» (ayuda: «La duración
         sale de cada {servicio}.»);
       - `bufferMinutes` → «Limpieza tras cada cita» (ayuda: «Cada {sala}
         puede tener la suya.»).
       Con el interruptor apagado, las etiquetas de hoy.
    3. El mínimo del campo `slotMinutes` pasa a 5.
  - **Prueba**: sección `ajustes` de `e2e-profesionales-pantallas.mjs`: `R4 con todo cargado el interruptor…`, `R4 sin doctores activos el interruptor dice qué falta`, `M4 con el modo encendido los campos cambian de nombre`.
  - **Hecho cuando**: con la bandera apagada la pantalla es idéntica a la de
    hoy.

- [x] **T35** [A1] · Agendar desde el chat con tipo de cita y doctor. *Necesita: T33, T14*
  - **Entrega**, en 3 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T35a** · paso 1 (selector de horario: profesional por hora) · `src/components/bookings/selector-horario.tsx`, `src/lib/time/calendar.ts` (solo si el paso lo nombra) · prueba: sección `agendar`: `A1 cada hora dice con quién es` · commit `feat(075): cada hora dice con quién es`
    - [x] **T35b** · pasos 2–4 · `src/components/inbox/agendar-hilo.tsx` · prueba: sección `agendar`: `A1 Agendar cita pide primero el tipo de cita`, `A1 el doctor empieza en El que toque`, `M1 un doctor que no atiende el tipo lo dice` · commit `feat(075): agendar desde el chat con tipo de cita y profesional`
    - [x] **T35c** · pasos 5–7 · `src/components/inbox/agendar-hilo.tsx` · prueba: sección `agendar`: `M2 con habitual se ofrece primero`, `M5 si la hora se ocupa al confirmar, lo dice`, `A1 agendar guarda tipo, doctor y sala` · commit `feat(075): habitual primero y hora ocupada al confirmar`
  - **Contexto**: quien pide las horas y las pinta no es `agendar-hilo.tsx`
    sino `src/components/bookings/selector-horario.tsx` (`SelectorHorario`),
    que hoy llama a `/api/calendar/availability` **sin parámetros** y cuyo
    esquema Zod descarta todo campo que no declare. Lo usan dos sitios:
    `agendar-hilo.tsx` y el diálogo de mover de `booking-drawer.tsx`.
  - **Qué hacer**
    1. En `selector-horario.tsx`:
       - amplía el esquema `opcionesAgenda` con `modoProfesional`,
         `servicios` y `profesionales` (los tres **opcionales**);
       - amplía el esquema de cada hora con `profesional`, `sede` y `motivo`
         (opcionales), y lee `preferido` y `motivoVacio` de la respuesta;
       - añade los mismos campos opcionales al tipo `DaySlot` de
         `src/lib/time/calendar.ts`;
       - prop nueva `consulta?: Record<string, string>`: se añade a la query
         y, cuando cambia, se vuelven a pedir las horas;
       - prop nueva `onOpciones?(o)`: entrega `opciones`, `preferido` y
         `motivoVacio` a quien lo usa;
       - cada hora muestra debajo «con {profesional.nombre}» si viene, y
         « · {sede.nombre}» si las horas no son todas de la misma sede;
       - `onPick` sigue entregando el `DaySlot` (ahora con `profesional`).
       Sin props nuevas debe comportarse **exactamente** como hoy (el
       diálogo de mover no se toca hasta la T46).
    2. En `src/components/inbox/agendar-hilo.tsx`, si
       `opciones.modoProfesional` es `true`, **antes** de las horas:
       - `<select>` «{Servicio}»: `opciones.servicios`, preseleccionado el
         `predeterminado`. Cada opción: «{nombre} · {duración} min».
       - `<select>` «{Profesional}»: «El que toque» (valor vacío) +
         `opciones.profesionales`.
       Con ellos arma `consulta`: `servicioId`, `profesionalId` (si no es
       vacío), `contactId`, `conversationId` y `sedeId` (si el selector de
       sede existe).
    3. Si `preferido` viene con motivo `"habitual"` y no se eligió doctor:
       una línea «Se ofrece primero a {nombre}, que le atendió la última
       vez.» y un enlace «Ver con cualquiera», que añade `cualquiera: "1"`
       a `consulta`.
    4. Si `motivoVacio === "profesional_no_apto"`: «{nombre} no atiende este
       {servicio}.». Sin horas y sin motivo: «No hay horas con esos
       criterios.».
    5. Al confirmar, el `POST /api/bookings` lleva `servicioId` y el
       `profesionalId` **de la hora elegida** (no el del selector), para que
       se reserve con quien se mostró.
    6. Si responde 409 `slot_taken`: «Ese horario acaba de ocuparse.» y
       vuelve a pedir las horas.
    7. Con `modoProfesional` en `false` o ausente: el formulario de hoy, sin
       cambios.
  - **Prueba**: La cubren los guiones (ver la entrega).
  - **Hecho cuando**: la cita creada aparece en el hilo con su título nuevo
    y el diálogo de mover de Citas sigue funcionando.

- [x] **T70** · Guion `e2e-profesionales.mjs`: secciones `modo` y `motor`. *Necesita: T68, T26, T33*
  - **Entrega**, en 2 commits:
    - [x] **T70a** · `modo` · `scripts/e2e-profesionales.mjs` · commit `test(075): guion E2E del interruptor del modo`
    - [x] **T70b** · `motor` · `scripts/e2e-profesionales.mjs` · commit `test(075): guion E2E del motor`
  - **Qué hacer**: las secciones `modo` (6 filas) y `motor` (18 filas) de
    [e2e.md § 4.2](e2e.md#42-scriptse2e-profesionalesmjs--catálogo-horario-modo-motor).
    Las fechas, siempre de `semana()`. Lo que la sección cambia en los
    ajustes (paso, regla) vuelve a su valor en un `finally`.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q05.

- [x] **T71** · Guion `e2e-profesionales.mjs`: secciones `carrera` y `laboratorio`. *Necesita: T70, T30*
  - **Entrega** · archivos: `scripts/e2e-profesionales.mjs` · commit `test(075): guion E2E de la carrera y el Laboratorio`
  - **Qué hacer**: las secciones `carrera` (5 filas) y `laboratorio` (3 filas).
    Antes de la primera carrera, **calienta** `POST /api/bookings` (regla 4).
    La cita de prueba se inserta como `citaDeLaboratorio` de
    `scripts/e2e-recordatorios.mjs`. El conector Google se configura como en
    `scripts/e2e-calendario.mjs` y se devuelve a `enlace-fijo` en el `finally`.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q05.

- [x] **T72** · Guion `e2e-profesionales.mjs`: sección `agendar`. *Necesita: T71, T31, T32*
  - **Entrega** · archivos: `scripts/e2e-profesionales.mjs` · commit `test(075): guion E2E de agendar, mover y el habitual`
  - **Qué hacer**: la sección `agendar` (13 filas). Las tres filas de
    `A5` que usan `PATCH /api/contacts/{id}` necesitan la T47 (fase 7): hasta
    entonces márcalas con `// [necesita T47]` y sáltalas con
    `omitir(etiqueta)` del arnés (imprime `  SKIP  …` y **no** cuenta; no
    uses `ok(…, true)`, que sí cuenta). La Q05 acepta esos `SKIP`; la Q08 ya no.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q05.

- [x] **T73** · Guion de pantallas: `agendar` y los ajustes del modo. *Necesita: T69, T34, T35*
  - **Entrega** · archivos: `scripts/e2e-profesionales-pantallas.mjs` · commit `test(075): guion E2E de agendar desde el chat`
  - **Qué hacer**: la sección `agendar` (9 filas) y, en `ajustes`, las tres
    filas de `R4` y `M4`. Abre el hilo como `elegirHilo` de
    `scripts/e2e-panel-contacto.mjs`; confirma como `confirmarEnDialogo` de
    `scripts/e2e-recordatorios.mjs` (el `waitForResponse` va después de
    abrir el diálogo y antes del clic, regla 5).
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q05.

- [x] **Q05** · El motor, la carrera y agendar desde el chat — hito H3. *Necesita: T23–T35, T70–T73*
  1. `sh scratch/commits-075.sh T23 T24 T25 T26 T27 T28 T29 T30 T31 T32 T33 T34 T35 T70 T71 T72 T73` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/profesionales-motor-base.test.ts tests/unit/profesionales-motor-eleccion.test.ts tests/unit/profesionales-motor.test.ts tests/unit/profesionales-modo.test.ts tests/unit/profesionales-carga.test.ts tests/unit/profesionales-preferido.test.ts tests/unit/profesionales-disponibilidad.test.ts tests/unit/profesionales-ofertas.test.ts tests/unit/profesionales-reserva.test.ts tests/unit/profesionales-mover.test.ts tests/unit/agenda-titulo.test.ts tests/unit/profesionales-api-interna.test.ts tests/unit/agenda-contract.test.ts tests/unit/booking-race.test.ts tests/unit/agenda-sede.test.ts`
     → `15 passed` en archivos.
  4. `sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q05.log` → `health=200`.
  5. `sh scratch/correr-075.sh e2e-profesionales q05-api` → dos veces
     `exit=0 fallos=0`. `grep -c "  SKIP" scratch/q05-api-1.log` → `3`.
  6. `sh scratch/correr-075.sh e2e-profesionales-pantallas q05-pantallas ajustes,horario,agendar` → dos veces `exit=0 fallos=0`.
  7. `sh scratch/parar-075.sh` → `0`.
  8. **Regresión con la bandera encendida y el interruptor apagado**:
     `sh scratch/regresion-075.sh q05`, y después
     `for G in calendario citas-meet recordatorios bajas selftest; do diff -q scratch/q01-$G.fallos scratch/q05-$G.fallos > /dev/null && echo "$G igual" || echo "$G DISTINTO"; done`
     → cinco líneas `igual`.

---

## Fase 5 · El cerebro [A2, N1–N3] — hito H4

> **Construido el 20 de diciembre (T36–T38, T74) y hito H4 cerrado (Q06).
> Lo que deben saber las fases 6–10 y quien programe el cerebro:**
>
> - **Archivos nuevos**: `profesionales/contexto.ts` y
>   `profesionales/oferta-cerebro.ts`; guion
>   `scripts/e2e-profesionales-cerebro.mjs` (`cerebro` 25 filas,
>   `carrera-cerebro` 3).
> - **Con la bandera o el interruptor apagados, `/api/bot/*` responde con
>   las mismas llaves que antes de este bloque** (comparado en vivo, llave
>   por llave, contra el código anterior y contra la 015 publicada:
>   contexto, horas, `POST`/`PATCH` de citas y el `409` con sus horas).
> - **El cerebro reserva lo que se le ofreció**: servicio y profesional
>   salen de la oferta guardada; `servicioId` y `agendaId` del cuerpo se
>   ignoran. Un `409` no cambia de doctor en silencio, y sus alternativas no
>   quedan fijadas a ese doctor.
> - **Las horas de un `409` para el cerebro** pasan por `ofertaParaCerebro`:
>   `{ startUtc, label }`, más `agenda` y `lugar` con el modo encendido.
>   Desde la T29 la oferta guardada llevaba `profesionalId`, `servicioId` y
>   `sedeId`, y esas tres llaves salían en el `409` (en `null` con el modo
>   apagado): ya no salen.
> - **Lo que se afinó en el contrato § 1 y en `docs/openapi.json`**: la
>   descripción de una agenda lista sus especialidades en orden alfabético
>   («Diseño de sonrisa, Odontología general · Poblado»; sin especialidades,
>   «· Poblado»); `servicios[].description` es `null` si está en blanco;
>   `agendaHabitual` es `null` si esa persona ya no atiende; un id
>   inventado, vacío, larguísimo, inactivo o de otra organización responde
>   `200` con `slots: []` y su `motivoVacio`, nunca un 5xx; una fecha pasada
>   o fuera del horizonte, `200`, `slots: []` y `motivoVacio: null`.
> - **Toda hora ofrecida al cerebro se puede reservar**, también pidiendo un
>   solo día (`date`) y en otra sede (fila en vivo).
> - **Pendiente, anterior a la 075 y fuera de su alcance**: un
>   `conversationId` con un byte nulo (`cv_%00x`) da `500` en
>   `/api/bot/availability` y `/api/bot/context` (Postgres rechaza el NUL),
>   con la bandera apagada también. Esas rutas solo las llama quien tiene la
>   llave del cerebro. Las dos llamadas se sacaron de la fila de entradas
>   hostiles; **decide el dueño si se arregla aparte**.
> - **Q06, corrida del orquestador sobre bases nuevas**: 209 archivos y
>   3.162 pruebas con la bandera apagada y encendida; las 6 unitarias del
>   hito, 147 pruebas; `pnpm build` en 0; `e2e-profesionales-cerebro` 28/28
>   dos veces; `e2e-profesionales` 89/89 dos veces (3 `SKIP`); ningún 500 en
>   el registro de la app; regresión igual que la línea base.

- [x] **T36** [N1, N2] · Contexto del cerebro. *Necesita: T26, T32*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T36a** · paso 1 · `src/server/agenda/profesionales/contexto.ts`, `tests/unit/profesionales-contexto.test.ts` · prueba: `descripcionDeAgenda` (dos casos) · commit `feat(075): contexto del cerebro, agendas y servicios`
    - [x] **T36b** · pasos 2 y 3 · `src/server/agenda/context.ts`, `src/app/api/bot/context/route.ts`, `tests/unit/profesionales-contexto.test.ts` · prueba: `citasEnContexto(…, true)` añade las tres llaves; `agenda-context.test.ts` (con su caso «072 — el contrato dice que puede faltar») pasa sin tocarlo · commit `feat(075): el contexto del cerebro trae agendas, servicios y habitual`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 N1 la descripción de la agenda lleva especialidades y sedes` (T36a, `tests/unit/profesionales-contexto.test.ts`).
  - **Qué hacer**
    1. `src/server/agenda/profesionales/contexto.ts`:
       `catalogoParaCerebro(organizationId, contactId): Promise<{ agendas, servicios, agendaHabitual } | null>`
       — `null` si `!(await modoProfesional(organizationId))`. Formas en
       [contrato § 1.1](contracts/agenda-profesionales.md#11-get-apibotcontext--booking).
       `description` de una agenda: especialidades por nombre, unidas con
       `", "`; si tiene sedes, ` · ` y las sedes unidas con `", "`.
       Escríbelo como función **pura** `descripcionDeAgenda(especialidades, sedes)`.
    2. `src/server/agenda/context.ts`:
       - `FilaCita` gana tres campos **opcionales**: `profesional?`,
         `servicio?` y `lugar?` (objeto o `null`). Opcionales, porque
         `tests/unit/agenda-context.test.ts` construye `FilaCita` a mano.
       - La función pura `citasEnContexto` (la que llama a `vigente()`)
         recibe un último parámetro `conRecursos = false`. Solo con
         `conRecursos`, `vigente()` añade `agenda`, `servicio` y `lugar`
         (el valor de la fila, o `null`). Sin él, **las llaves no existen**:
         así la prueba `toEqual` de hoy sigue pasando.
       - `leerCitas` trae los tres con `leftJoin` (profesional, servicio y
         sede con `direccion` y `mapsUrl`).
       - `citasParaContexto(organizationId, contactId, now)` no cambia de
         firma: dentro, llama a `catalogoParaCerebro(organizationId, contactId)`;
         si no es `null`, pasa `conRecursos: true` y añade `agendas`,
         `servicios` y `agendaHabitual` al objeto que devuelve.
    3. `src/app/api/bot/context/route.ts` no necesita cambios: `booking` ya
       viaja entero. Compruébalo con la prueba.
  - **Prueba**: `tests/unit/profesionales-contexto.test.ts` —
    `descripcionDeAgenda(["Endodoncia","Diseño de sonrisa"], ["Poblado"])` →
    `"Endodoncia, Diseño de sonrisa · Poblado"`; sin nada → `""`;
    `citasEnContexto(…, true)` añade las tres llaves (con `null` en una cita
    sin profesional). `tests/unit/agenda-context.test.ts` pasa **sin
    tocar**.
  - **Hecho cuando**: un servicio inactivo o un doctor inactivo no aparecen.

- [x] **T37** [A2, N1, N2, O1] · Horas para el cerebro. *Necesita: T28, T29, T36*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T37a** · pasos 1–4 y 9 · `src/app/api/bot/availability/route.ts`, `tests/unit/profesionales-bot-availability.test.ts` · prueba: `servicio_invalido`, `servicio_solo_personal`, `profesional_no_apto` sin tocar la oferta; `cualquierProfesional=1` llega a `huecosProfesional` · commit `feat(075): el cerebro pide horas por servicio y profesional`
    - [x] **T37b** · pasos 5–8 · `src/app/api/bot/availability/route.ts`, `src/server/agenda/spread.ts` (solo si el paso 5 lo exige), `tests/unit/profesionales-bot-availability.test.ts` · prueba: modo apagado: sin `agenda` ni `lugar` y `replaceOffers` solo con `startUtc` y `label`; encendido: `agenda`, `lugar` y la oferta con profesional, servicio y sede. `bot-availability-date.test.ts` sigue verde · commit `feat(075): cada hora del cerebro trae agenda y lugar`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 A2 un servicio de recepción responde servicio_solo_personal` (T37a, `tests/unit/profesionales-bot-availability.test.ts`); `075 N2 un servicioId desconocido responde servicio_invalido` (T37a, `tests/unit/profesionales-bot-availability.test.ts`).
  - **Qué hacer**, en `src/app/api/bot/availability/route.ts`. Todo lo nuevo
    va dentro de `if (await modoProfesional(organizationId, settings)) { … }`;
    la rama `else` es el código de hoy, sin tocar.
    1. Lee `servicioId`, `agendaId` y `cualquierProfesional` (`"true"` o
       `"1"`).
    2. Resuelve el servicio: el pedido, o `servicioPredeterminado`. Si no
       existe o está inactivo → `vacio("servicio_invalido")`. Si
       `!agendablePorAgente` → `vacio("servicio_solo_personal")`.
    3. Lee el `contactId` de la conversación (amplía el `select` que ya
       comprueba que existe).
    4. `huecosProfesional(organizationId, { servicioId, profesionalId: agendaId, contactId, conversationId, cualquierProfesional, now, settings, ...(date ? { fromISO: date, toISO: date } : {}) })`.
       Si `motivoVacio` → `vacio(motivoVacio)`.
    5. Pasa `huecos` a `armarHuecos` (de `src/server/agenda/spread.ts`) como
       `todos` (son `AvailableSlot` con campos de más). `candidatosDelDia`
       se calcula igual que hoy.
    6. Arma un `Map` de `startUtc` → hueco, y con él añade a cada `slot` de
       la respuesta `agenda: { id, name }` y `lugar: { name, address, mapsUrl }`
       (lee `direccion` y `mapsUrl` de las sedes en una consulta).
    7. `replaceOffers` con `profesionalId`, `servicioId` y `sedeId` de cada
       hora. Misma regla de hoy: una consulta por día sin horas no borra la
       oferta.
    8. `query` gana `servicio`, `agendaPreferida` y `motivoVacio: null`.
    9. `vacio(motivo)`: responde 200 con `slots: []`, `diasConAgenda: []`,
       el `query` que da `armarHuecos` con `todos: []` más `servicio` (o
       `null`), `agendaPreferida: null` y `motivoVacio: motivo`. **No** llama
       a `replaceOffers`.
  - **Prueba**: `tests/unit/profesionales-bot-availability.test.ts`, con el
    patrón de `tests/unit/bot-availability-date.test.ts`:
    - modo apagado: la respuesta no trae `agenda`, `lugar` ni las llaves
      nuevas de `query`, y `replaceOffers` recibe solo `startUtc` y `label`;
    - modo encendido: cada hora trae `agenda` y `lugar`; la oferta guardada
      trae profesional, servicio y sede;
    - `servicioId` desconocido → `servicio_invalido`, sin tocar la oferta;
    - servicio solo personal → `servicio_solo_personal`;
    - `agendaId` que no hace el servicio → `profesional_no_apto`;
    - `cualquierProfesional=1` llega a `huecosProfesional`.
  - **Hecho cuando**: `tests/unit/bot-availability-date.test.ts` pasa sin
    cambiar sus aserciones.

- [x] **T38** [A2, N3] · Reservar por el cerebro y contrato publicado. *Necesita: T33, T37*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T38a** · paso 1 · `src/app/api/bot/bookings/route.ts`, `tests/unit/profesionales-bot-bookings.test.ts` · prueba: 201 con `agenda`; `servicioId` y `agendaId` del cuerpo no llegan a `createSessionBooking` · commit `feat(075): reservar por el cerebro con el profesional de la oferta`
    - [x] **T38b** · pasos 2 y 3 · `docs/openapi.json`, `tests/unit/openapi.test.ts` (solo si el paso lo pide) · prueba: `openapi.test.ts` verde; `agenda-context.test.ts` sigue leyendo `CitaEnContexto.recordatoriosEnviados.description` (no la borres) · commit `docs(075): contrato del cerebro con agendas, servicios y lugar`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 N3 reservar responde con agenda, servicio y lugar` (T38a, `tests/unit/profesionales-bot-bookings.test.ts`); `075 R1 agendaId, profesionalId y sedeId del cuerpo se ignoran` (T38a, `tests/unit/profesionales-bot-bookings.test.ts`).
  - **Qué hacer**
    1. `src/app/api/bot/bookings/route.ts`: no cambies el esquema del cuerpo.
       `POST` y `PATCH` ya devuelven `bookingPayload(result)`: con la T33
       traen `agenda`, `servicio` y `lugar` solos. Comprueba que ninguno de
       los dos pasa `servicioId` ni `profesionalId` al servicio.
    2. `docs/openapi.json`: añade los parámetros `servicioId`, `agendaId` y
       `cualquierProfesional` a `GET /api/bot/availability`; las propiedades
       nuevas de la hora, de `query`, de `booking` en el contexto y de la
       respuesta de reservar. Todas opcionales (`required` no cambia).
       **No** añadas rutas de sesión: el archivo solo documenta `/api/bot/*`
       y `tests/unit/openapi.test.ts` falla con cualquier otra.
    3. `specs/015-motor-agenda-universal/contracts/agenda.md`: al final de
       cada sección afectada, una nota `> 075 (aditivo): …` con un enlace a
       [contracts/agenda-profesionales.md](contracts/agenda-profesionales.md).
  - **Prueba**: `tests/unit/openapi.test.ts` sigue verde. En
    `tests/unit/profesionales-bot-bookings.test.ts`: `POST` con el modo
    encendido responde 201 con `agenda`; con `servicioId` y `agendaId` en el cuerpo,
    `createSessionBooking` se llama **sin** `servicioId` ni `profesionalId`.
  - **Hecho cuando**: el JSON de `docs/openapi.json` sigue siendo válido
    (`node -e "JSON.parse(require('fs').readFileSync('docs/openapi.json','utf8'))"`).

- [x] **O02** [P] · Encargar el trabajo de Nea a un agente en su proyecto. *Necesita: —*
  1. Nea es otro proyecto (`sramzz/nea-agent`). **No** se edita desde este
     repositorio. El orquestador lanza un agente **en el proyecto Nea** con
     [nea.md](nea.md) como objetivo (y, si la 076 va en la misma tanda, su
     `nea.md` también: una sola imagen con los dos cambios).
  2. El agente trabaja contra el contrato escrito
     ([contracts/agenda-profesionales.md § 1](contracts/agenda-profesionales.md#1-superficie-del-cerebro-x-api-key-bot_api_key)),
     no contra el CRM en vivo: puede empezar el primer día.
  3. Al terminar, **informa** con: enlace al PR, etiqueta de la imagen
     publicada, qué probó y qué quedó sin probar. El orquestador lo anota
     aquí y sigue con O05.
  - **Evidencia**: enlace al PR de Nea y etiqueta de la imagen.

- [x] **T74** · Guion `e2e-profesionales-cerebro.mjs`. *Necesita: T65, T36–T38*
  - **Entrega**, en 2 commits:
    - [x] **T74a** · sección `cerebro` · `scripts/e2e-profesionales-cerebro.mjs`, `package.json` · commit `test(075): guion E2E de la superficie del cerebro`
    - [x] **T74b** · sección `carrera-cerebro` · `scripts/e2e-profesionales-cerebro.mjs` · commit `test(075): guion E2E de la carrera por el cerebro`
  - **Qué hacer**: [e2e.md § 4.3](e2e.md#43-scriptse2e-profesionales-cerebromjs--la-superficie-del-cerebro),
    23 + 2 filas. Las llamadas del cerebro van con `cerebro()` (cabecera
    `x-api-key`), nunca con la sesión. `package.json`:
    `"test:e2e:profesionales-cerebro": "node --env-file=.env scripts/e2e-profesionales-cerebro.mjs"`.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q06.

- [x] **Q06** · Como el cerebro — hito H4. *Necesita: T36–T38, T74*
  1. `sh scratch/commits-075.sh T36 T37 T38 T74` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/profesionales-contexto.test.ts tests/unit/agenda-context.test.ts tests/unit/profesionales-bot-availability.test.ts tests/unit/bot-availability-date.test.ts tests/unit/profesionales-bot-bookings.test.ts tests/unit/openapi.test.ts`
     → `6 passed` en archivos.
  4. `sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q06.log` → `health=200`.
  5. `sh scratch/correr-075.sh e2e-profesionales-cerebro q06-cerebro` → dos veces `exit=0 fallos=0`.
  6. `sh scratch/correr-075.sh e2e-profesionales q06-api` → dos veces `exit=0 fallos=0` (no regresó lo anterior).
  7. `sh scratch/parar-075.sh` → `0`.

---

## Fase 6 · Permisos de cita y avisos, en el servidor [A4, A6, S6, S7]

> **Construido el 20 de diciembre (T39–T41, solo unitarias; nada corrió
> aún contra Postgres ni contra el mock de WhatsApp). Lo que deben saber
> T42, T43, T75, T76 y las fases 7–9:**
>
> - **Firmas nuevas**: `filtroCitasDelActor(actor)`, `contactoLegible` y
>   `conversacionLegible` en `src/server/agenda/acceso.ts`;
>   `puedeGestionarCitaEn(sedes, sedeId)` en `profesionales/acceso.ts`;
>   `toListItem(r, tz, mostrarSede, gestionables)`;
>   `formularioDe(g, p, conProfesionales)`, `variablesDe(tipo,
>   conProfesionales)`, `etiquetaDeVariable` y
>   `ETIQUETA_VARIABLE_CON_PROFESIONAL` (la de 8 llaves no cambia);
>   `quienesPueden(entrada, cita)`, `opcionesDeReasignacion(org, bookingId)`
>   y `reasignarCita({ organizationId, bookingId, profesionalId?, salaId? })`
>   → `{ booking, profesionalAnterior }` en `profesionales/reserva.ts`;
>   `avisarCambioDeCita` acepta `"cambio_profesional"`.
> - **Lectura**: suma por sede solo con `agenda.operar` de alcance `sedes`;
>   `perfilDelActor` exige un profesional activo (uno dado de baja o una
>   cuenta sin vincular no lee nada «suyo»). `GET /api/calendar/availability`
>   ignora un `contactId` o `conversationId` que el actor no puede leer (el
>   hueco de la T33a, cerrado).
> - **Mensajes**: la dirección de la sede y el nombre del profesional salen
>   solo con el modo encendido (bandera e interruptor). La variable
>   «profesional» se rechaza con la bandera apagada (422 `invalid_body`).
> - **`reasignarCita`**: un destino igual al actual no es un cambio; sin
>   ningún cambio, `invalid`; una cita no agendada o un bloqueo, `invalid`;
>   una cita de antes de la 075 (sin servicio), `slot_taken`; no aplica el
>   aviso mínimo; conserva la sala si solo cambia el profesional; nunca toca
>   la hora ni la duración; `23P01` y `40P01` son `slot_taken`. Faltan el
>   aviso al reasignar (T42) y el título del evento (T61).
> - **El rol `profesional` todavía no se puede crear** (T49–T51). Hasta la
>   T51, las filas que lee un profesional traen `conversationId` y
>   `linkDelivery`.
> - **Fallo encontrado por la regresión del orquestador, a arreglar al
>   empezar la T42**: con la bandera encendida y el **interruptor apagado**,
>   `GET /api/bookings/{id}` trae `avisos.cambio_profesional`, y
>   `e2e-recordatorios` (que compara las dos llaves de siempre) baja de
>   438/438 a 437/438. La llave debe aparecer solo con el modo encendido
>   (contrato § 0), no solo con la bandera.
> - **Números al cerrar el bloque**: 213 archivos y 3.311 pruebas con la
>   bandera apagada y encendida; `pnpm build` en 0; `e2e-profesionales`
>   89/89 y `e2e-profesionales-cerebro` 28/28, dos veces cada uno;
>   regresión igual que la línea base salvo `recordatorios` (437/438, por
>   lo de arriba).
>
> **Construido el 20 de diciembre (T42, T43, T75, T76) y Q07 cerrada. Lo
> que deben saber las fases 7–10:**
>
> - **Qué depende de qué**: los permisos nuevos del `PATCH` de la cita (el
>   supervisor gestiona las de sus sedes, el profesional marca el resultado
>   de la suya) dependen de la **bandera**; `aviso`, `pendienteId` y el
>   pendiente, del **modo**. `avisos.cambio_profesional` en el detalle de la
>   cita y el cuarto bloque de plantilla en Ajustes aparecen solo con el
>   **modo** encendido (los dos se construyeron primero con la bandera y los
>   cazó `e2e-recordatorios`). Con la bandera encendida y el modo apagado,
>   `GET /api/calendar/recordatorios` trae `plantillaCambioProfesionalId` y
>   `variablesCambioProfesional` (llaves aditivas, ninguna pantalla cambia).
> - **Arreglo del orquestador (`7c4dcd8`)**: con la bandera **apagada**,
>   `filtroCitasDelActor` devuelve el filtro de hoy sin consultar nada,
>   `sedesGestionables(actor)` (nueva, en `src/server/agenda/acceso.ts`; la
>   usan las tres lecturas de citas) devuelve `[]` y `puedoGestionar` es
>   `false` para todos. Antes, un supervisor leía las citas de sus sedes
>   aunque la instancia no tuviera la feature (el rol tiene
>   `agenda.operar: "sedes"` siempre).
> - **`PATCH /api/bookings/{id}`**: reasignar una cita sin profesional es
>   422 `invalid_body`; reasignar a quien no hace el tipo de cita es
>   `slot_taken`; una cita `is_test` con `aviso: "crm"` responde
>   `omitido: cita_de_prueba` y nunca crea pendiente. `MODOS_DE_AVISO` vive
>   en `src/server/recordatorios/tipos.ts`.
> - **Guion nuevo `scripts/e2e-profesionales-gestion.mjs`**: `permisos` 21
>   filas y `avisos` 11 (más 3 `SKIP`: dos esperan la T54 y una la T44a).
>   Las secciones `solicitud`, `pendientes` y `baja` aún no existen (T82,
>   T83). La carrera de reasignaciones usa un cuarto doctor temporal que se
>   da de baja en el `finally`. `booking.updated` se comprueba leyendo
>   `/api/events` de verdad.
> - **Primera corrida de T39–T41 contra Postgres y el mock de WhatsApp**:
>   sin fallos de producto.
> - **Sin cubrir todavía**: que una cita `is_test` no avise al **reasignar**
>   (solo se probó al cancelar).
> - **Q07, corrida del orquestador sobre bases nuevas**: 214 archivos y
>   3.374 pruebas con la bandera apagada y encendida; las 7 unitarias de la
>   Q, 291 pruebas; `pnpm build` en 0; `e2e-profesionales-gestion`
>   (`permisos,avisos`) 32/32 dos veces; pantallas
>   (`ajustes,horario,agendar`) 36/36 dos veces; `e2e-profesionales` 89/89 y
>   `e2e-profesionales-cerebro` 28/28, dos veces cada uno; ningún 500 en el
>   registro; regresión igual que la línea base (recordatorios 438/438).

- [x] **T39** [A6, V1] · Quién lee y quién gestiona cada cita. *Necesita: T06, T32*
  - **Añadido tras construir la T33a (20 de diciembre)**: en
    `GET /api/calendar/availability`, con el modo encendido, `contactId` y
    `conversationId` deben pasar por el mismo filtro de lectura del actor
    antes de llegar a `huecosProfesional`; uno que el actor no puede ver se
    ignora (como ya se hace con `excludeBookingId`), para que `preferido`
    no revele el doctor habitual de un paciente ajeno. Con prueba en
    `tests/unit/profesionales-api-interna.test.ts`:
    `075 A6 las horas no revelan el habitual de un paciente que no veo`.
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T39a** · pasos 1 y 2 · `src/server/agenda/acceso.ts`, `src/server/agenda/queries.ts`, `tests/unit/profesionales-lectura.test.ts` · prueba: filtros de propietario, operador, supervisor y profesional; `puedoGestionar` · commit `feat(075): quién lee y quién gestiona cada cita`
    - [x] **T39b** · pasos 3 y 4 · `src/server/events/visibilidad.ts`, `tests/unit/profesionales-lectura.test.ts` · prueba: `booking.updated` visible para el profesional de la cita y no para otro. `agenda-permisos-api.test.ts` sin cambios · commit `feat(075): eventos de cita por sede y por profesional`
  - **Qué hacer**
    1. `src/server/agenda/acceso.ts`: añade `filtroCitasDelActor`
       ([plan § 7 «Lectura de citas»](plan.md#lectura-de-citas-srcserveragendaaccesots)).
    2. `src/server/agenda/queries.ts`: `listBookings`, `getBookingById` y
       `listBookingsInRange` usan `await filtroCitasDelActor(actor)` donde
       hoy usan `filtroLecturaCitas(actor)`.
    3. `toListItem` (o quien lo llama) rellena `puedoGestionar` (campo
       **nuevo**; no lo confundas con `canManageLink`, que ya existe): calcula
       **una vez** por petición `sedesConCapacidad(actor, "agenda.operar")` y
       aplica la regla de `puedeGestionarCita` a cada cita (sin una consulta
       por cita).
    4. `src/server/events/visibilidad.ts`, caso `booking.updated`: además de
       lo de hoy, visible si la cita es de una sede del actor con
       `agenda.operar` o si el actor es su profesional. Reutiliza
       `getBookingById(organizationId, bookingId, actor)` si eso simplifica:
       «lo ve si lo puede leer».
  - **Prueba**: `tests/unit/profesionales-lectura.test.ts` — propietario:
    filtro `undefined`; operador: el filtro de hoy; supervisor de Poblado:
    filtro que incluye la condición por sede; cuenta profesional: incluye
    `profesional_id = <suyo>`. `puedoGestionar`: `true` para el supervisor
    en una cita de Poblado, `false` en Laureles, `false` para el operador.
  - **Hecho cuando**: `tests/unit/agenda-permisos-api.test.ts` pasa (ajusta
    solo los `vi.mock` que necesiten la función nueva).

- [x] **T40** [S6] · Aviso «misma hora, otro doctor». *Necesita: T01, T04*
  - **Entrega**, en 4 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T40a** · pasos 1–3 · `src/lib/recordatorios.ts`, `src/lib/recordatorios-formulario.ts`, `src/server/recordatorios/estado.ts`, `tests/unit/recordatorios-formulario.test.ts` · prueba: `formularioDe(…, true)` con cuarto bloque; sin él, no; el `it.each` con el tipo nuevo · commit `feat(075): cuarta plantilla, misma hora otro profesional`
    - [x] **T40b** · paso 4 · `src/server/recordatorios/variables.ts`, `src/server/recordatorios/envio.ts`, `tests/unit/recordatorios-variables.test.ts` · prueba: `valoresDePlantilla(["profesional"])` con y sin nombre; `["ubicacion"]`: cita → sede → por defecto · commit `feat(075): variables Quién atiende y dirección de la sede`
    - [x] **T40c** · pasos 5 y 6 · `src/server/recordatorios/ajustes.ts`, `src/app/api/calendar/recordatorios/route.ts`, `src/components/settings/recordatorios-plantilla.tsx` (solo si el paso lo nombra) · prueba: `pnpm test` verde; la ruta acepta `plantillaCambioProfesionalId` (caso en `recordatorios-avisos.test.ts` de T40d) · commit `feat(075): ajustes de recordatorios con la cuarta plantilla`
    - [x] **T40d** · paso 7 · `src/server/recordatorios/avisos.ts`, `tests/unit/recordatorios-avisos.test.ts` · prueba: con la bandera simulada, `cambio_profesional` con `disponible: false` y `ELIGE_PLANTILLA`; apagada, la prueba de hoy sin tocar · commit `feat(075): disponibilidad del aviso de cambio de profesional`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 S6 sin plantilla el aviso de cambio de profesional no está disponible` (T40d, `tests/unit/recordatorios-avisos.test.ts`).
  - **Qué hacer** (tabla de [plan § 9](plan.md#9-avisos-al-cliente)):
    1. `src/lib/recordatorios.ts`: añade `"cambio_profesional"` a
       `TipoEnvio` y a `CAMPOS_DE_TIPO`; añade `"profesional"` a
       `VariableCita` y a `ETIQUETA_VARIABLE` («Quién atiende»).
       En `src/server/recordatorios/estado.ts`, quita de `enviosDeCita` el
       `.filter(… e.tipo !== "cambio_profesional")` que dejó la T04b (lleva
       un comentario que nombra esta tarea): con el tipo ya en `TipoEnvio`,
       el aviso se lista como los demás avisos.
    2. Eso rompe `pnpm typecheck` en tres sitios que son
       `Record<TipoEnvio, …>` o `Record<VariableCita, …>`. Arréglalos aquí:
       - `src/lib/recordatorios-formulario.ts`: `valoresDeEjemplo()` (añade
         `profesional: "Dra. Ruiz"`), `PLANTILLAS_SUGERIDAS` (añade
         `cambio_profesional`, con el texto del plan) y el tipo
         `Formulario.bloques`;
       - `src/components/settings/recordatorios-plantilla.tsx`: la constante
         `BLOQUES` (añade la entrada con el título «Misma hora, otro
         profesional»; la pantalla se termina en la T43).
    3. `formularioDe(guardado, plantillas)` es pura y no puede leer la
       bandera: añade un tercer parámetro `conProfesionales = false`. Sin
       él, el formulario **no** incluye el bloque `cambio_profesional`.
       Tipo: `bloques: Record<Exclude<TipoEnvio, "cambio_profesional">, Bloque> & { cambio_profesional?: Bloque }`.
       Quien llama a `formularioDe` en el servidor le pasa
       `profesionalesEnabled()`.
    4. `src/server/recordatorios/variables.ts`: `DatosCita` gana
       `profesionalNombre` y `sedeDireccion` (los dos `string | null`).
       En `valorDe` (función privada): `"profesional"` →
       `primeroConTexto(datos.profesionalNombre, negocio)`; `"ubicacion"`
       pasa a `datos.ubicacion` → `datos.sedeDireccion` →
       `opciones.ubicacionPorDefecto` → `negocio`.
    5. El objeto `DatosCita` se arma en un solo sitio: `enviarBajoCandado`,
       en `src/server/recordatorios/envio.ts` (líneas 215–233). Ahí la cita
       se lee con `for("update")` y la sede con una consulta aparte: añade
       `direccion` a esa consulta de sede y una consulta aparte del nombre
       del profesional por `cita.profesionalId` (sin `join`).
    6. `src/server/recordatorios/ajustes.ts` (su lista `TIPOS` es fija) y
       `src/app/api/calendar/recordatorios/route.ts`: leen y guardan
       `plantillaCambioProfesionalId` y `variablesCambioProfesional`, con la
       misma validación que las otras tres, **solo** con
       `profesionalesEnabled()`. Apagada, el campo se ignora al guardar y no
       aparece al leer.
    7. `src/server/recordatorios/avisos.ts`: `avisarCambioDeCita` acepta el
       tipo nuevo (la comprobación previa ya admite una cita `agendada` con
       el mismo horario). `disponibilidadDeAvisos` añade la llave
       `cambio_profesional` **solo** con `profesionalesEnabled()`: hay una
       prueba existente que compara con `toEqual` las dos llaves de hoy.
  - **Prueba**
    - `tests/unit/recordatorios-variables.test.ts`, a través de la función
      exportada `valoresDePlantilla(["profesional"], …)`: con nombre y sin
      nombre (cae al negocio); `["ubicacion"]` usa la de la cita, luego la
      dirección de la sede, luego la de por defecto.
    - `tests/unit/recordatorios-formulario.test.ts`: `formularioDe(…, true)`
      tiene el cuarto bloque; sin el tercer parámetro, no. Añade el tipo
      nuevo al `it.each` de plantillas sugeridas.
    - `tests/unit/recordatorios-avisos.test.ts`: con la bandera simulada
      encendida, la disponibilidad trae `cambio_profesional` con
      `disponible: false` y el motivo `ELIGE_PLANTILLA` cuando no hay
      plantilla; con la bandera apagada, la prueba de hoy pasa sin tocar.
  - **Hecho cuando**: con la bandera apagada, la respuesta de
    `GET /api/calendar/recordatorios` no cambia.

- [x] **T41** [A4] · Reasignar una cita. *Necesita: T30, T39*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T41a** · paso 1 · `src/server/agenda/profesionales/reserva.ts`, `tests/unit/profesionales-reasignar.test.ts` · prueba: `quienesPueden` (cinco casos) y `reasignarCita` con destino fuera de opciones → `slot_taken` · commit `feat(075): quién puede atender una cita a su hora`
    - [x] **T41b** · paso 2 · `src/app/api/bookings/[id]/opciones/route.ts`, `tests/unit/profesionales-reasignar.test.ts` · prueba: 403/404 como `reassign`; 200 con `profesionales` y `salas` · commit `feat(075): GET /api/bookings/{id}/opciones`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 A4 opciones lista solo a quien puede a esa hora` (T41a, `tests/unit/profesionales-reasignar.test.ts`).
  - **Qué hacer**
    1. En `reserva.ts`: `opcionesDeReasignacion` y `reasignarCita`
       ([plan § 6](plan.md#reservats)).
       - `opcionesDeReasignacion`: carga la entrada del motor para el día de
         la cita con `excludeBookingId`; profesionales = aptos para su
         servicio, con una franja que contenga la cita en esa sede, libres a
         esa hora, distintos del actual; salas = de su sede, con el
         equipamiento, libres con limpieza, distintas de la actual. Escribe
         el filtro como función **pura**
         `quienesPueden(entrada, cita): { profesionalIds, salaIds }`.
       - `reasignarCita`: valida que el destino esté en las opciones (si no,
         `BookingError("slot_taken", …)`); `update` de `profesional_id` y/o
         `sala_id` (y `limpieza_minutos` si cambia la sala); captura `23P01`
         → `slot_taken`. Si cambia el profesional y **no** la sala, la sala
         se conserva.
       - Al terminar, publica
         `publish(organizationId, { type: "booking.updated", data: { bookingId } })`
         (todas las demás acciones lo hacen dentro de `service.ts`; esta
         vive en `reserva.ts` y nadie más lo haría).
       - El título del evento de calendario **no** se actualiza aquí: es la
         T61.
       - El tipo de retorno de la fila es
         `typeof schema.booking.$inferSelect` (el alias `BookingRow` de
         `service.ts` es privado).
    2. Ruta `src/app/api/bookings/[id]/opciones/route.ts`
       ([contrato § 3.4](contracts/agenda-profesionales.md#34-get-apibookingsidopciones-nueva)).
  - **Prueba**: `tests/unit/profesionales-reasignar.test.ts` —
    `quienesPueden`: Valoración de Ruiz un lunes a las 10:00 con Gómez libre
    → Gómez; con Gómez ocupado → nadie; Endodoncia → nadie más; sala 2 libre
    → sala 2; sala 2 con limpieza que choca → no. `reasignarCita` con un
    destino que no está en las opciones → `slot_taken`.
  - **Hecho cuando**: reasignar nunca cambia `scheduled_at`.

- [x] **T42** [A4, A6, S5, S7] · `PATCH /api/bookings/{id}`: permiso, reasignar y aviso. *Necesita: T20, T31, T40, T41*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T42a** · pasos 1 y 2 (permiso y `reassign`) · `src/app/api/bookings/[id]/route.ts`, `tests/unit/profesionales-patch-cita.test.ts` · prueba: supervisor cancela en Poblado (200) y no en Laureles (403); operador sin chat → 403 con el texto de hoy; `reassign` solo de sala no avisa; el profesional marca `status` y no `cancel` · commit `feat(075): el supervisor opera las citas de sus sedes y reasigna`
    - [x] **T42b** · pasos 3–5 (aviso) · `src/app/api/bookings/[id]/route.ts`, `src/server/recordatorios/tipos.ts`, `tests/unit/profesionales-patch-cita.test.ts` · prueba: `notificar: true` sigue; `aviso: "recepcion"` crea pendiente sin enviar; `aviso: "crm"` con `omitido` crea pendiente. `agenda-permisos-api.test.ts` sin cambiar aserciones · commit `feat(075): cómo se avisa al mover, cancelar o reasignar`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 A6 el supervisor cancela sin el chat en su sede` (T42a, `tests/unit/profesionales-patch-cita.test.ts`); `075 S7 aviso crm omitido crea pendiente` (T42b, `tests/unit/profesionales-patch-cita.test.ts`); `075 R8 un aviso que falla no deshace el cambio` (T42b, `tests/unit/profesionales-patch-cita.test.ts`).
  - **Qué hacer**, en `src/app/api/bookings/[id]/route.ts`
    ([contrato § 3.3](contracts/agenda-profesionales.md#33-patch-apibookingsid)):
    1. Esquema: `aviso: z.enum(["crm","recepcion","ninguno"]).optional()` en
       `reschedule` y `cancel`; `profesionalId` opcional en `reschedule`
       (pásalo a `rescheduleBooking`); acción nueva `reassign`.
    2. Permiso. Lee la cita una vez con `getBookingById(…, session)`.
       - `cancel`, `reschedule`, `reassign`: permite si
         `await puedeGestionarCita(session, { sedeId: cita.sede?.id ?? null })`
         **o** `await puedeOperarCita(session, id)`. Esto sustituye a la
         línea `comoPropietario`; el propietario conserva lo que
         podía porque su `agenda.operar` es `organizacion`.
       - `status`: la regla de **hoy** (`puedeOperarCita`) **o**
         `(await perfilDelActor(session))?.id === cita.profesional?.id`.
         `puedeGestionarCita` **no** abre `status`: hay una prueba existente
         que exige que el propietario lleve el chat para marcar el resultado.
       - El resto de acciones, como hoy. Sin permiso: 403 si el actor puede
         leer la cita y 404 si no (como hoy).
    3. Función local `resolverAviso(tipo, anteriorAt)`:
       - `modo = body.aviso ?? (body.notificar ? "crm" : "ninguno")`;
       - `"crm"` → `avisar(tipo, anteriorAt)`; si `aviso.estado !== "enviado"`
         → crea el pendiente;
       - `"recepcion"` → crea el pendiente;
       - devuelve `{ aviso, pendienteId }` (`aviso` es `undefined` si no se
         pidió, como hoy).
       Los valores reales de `aviso.estado` son `enviando`, `enviado`,
       `omitido`, `fallido`, `reintentar`, `incierto` y `ya_reclamado`
       (`src/server/recordatorios/tipos.ts`); no existe `no_enviado`.
       El pendiente: `crearPendiente({ organizationId: session.organizationId,
       tipo: "avisar_cliente", sedeId, profesionalId, bookingId, detalle:
       { tipo: "avisar_cliente", aviso: tipo, resumen, anteriorUtc } })`.
       `resumen`: «Se canceló la cita de {cliente} del {etiqueta}.», «La
       cita de {cliente} pasó al {etiqueta}.» o «La cita de {cliente} del
       {etiqueta} ahora es con {profesional}.».
       Una cita `isTest` nunca crea pendiente ni avisa.
    4. `reassign`: llama a `reasignarCita`; avisa (tipo
       `"cambio_profesional"`) **solo** si cambió el profesional. Con la
       bandera apagada (`!profesionalesEnabled()`), `reassign` responde
       `422 invalid_body`, como hoy una acción que no existe
       ([contrato § 3.3](contracts/agenda-profesionales.md#33-patch-apibookingsid)).
    5. La función `avisar` de la ruta acepta el tipo nuevo.
  - **Prueba**: `tests/unit/profesionales-patch-cita.test.ts` — supervisor
    de Poblado cancela una cita de Poblado sin llevar el chat (200) y no una
    de Laureles (403); operador sin el chat → 403 con el texto de hoy;
    `notificar: true` sigue funcionando; `aviso: "recepcion"` crea pendiente
    y no llama a `avisarCambioDeCita`; `aviso: "crm"` con resultado
    `{ estado: "omitido" }` crea pendiente; `reassign` solo de sala no
    avisa; el profesional de la cita marca `status`, y no puede `cancel`.
    `tests/unit/agenda-permisos-api.test.ts` pasa sin cambiar sus
    aserciones.
  - **Hecho cuando**: el propietario conserva lo que podía hacer antes.

- [x] **T43** [S6, S7] · Ajustes → recordatorios: cuarta plantilla y avisos automáticos. *Necesita: T40, T26, T14*
  - **Entrega** · archivos: `src/components/settings/recordatorios-card.tsx` · commit `feat(075): Ajustes → recordatorios con el aviso de cambio de profesional`
  - **Qué hacer**
    1. `src/components/settings/recordatorios-card.tsx` y
       `recordatorios-plantilla.tsx`: si el formulario trae el bloque
       `cambio_profesional` (solo con la bandera), píntalo igual que los de
       cancelar y mover, con el título «Misma hora, otro {profesional}», su
       plantilla sugerida y la variable nueva en el selector. Sin ese
       bloque, la tarjeta es la de hoy.
    2. En la misma tarjeta, un `Switch` «Enviar los avisos de cambio sin
       preguntar» (`avisosAutomaticos`, se guarda con
       `PUT /api/calendar/settings`). Ayuda: «Al mover, cancelar o cambiar
       de {profesional}, la opción "lo envía el CRM" viene marcada. Si el
       envío falla, queda en Pendientes.».
  - **Prueba**: sección `ajustes`: `S6 los avisos tienen el bloque Misma hora, otro doctor`; por API, sección `avisos` de `e2e-profesionales-gestion.mjs`.
  - **Hecho cuando**: la plantilla sugerida se puede crear desde el botón
    que ya existe para las otras.

- [x] **T75** · Guion `e2e-profesionales-gestion.mjs`: sección `permisos`. *Necesita: T65, T39, T41, T42*
  - **Entrega** · archivos: `scripts/e2e-profesionales-gestion.mjs`, `package.json` · commit `test(075): guion E2E de permisos de cita`
  - **Qué hacer**: esqueleto con las secciones de [e2e.md § 4.4](e2e.md#44-scriptse2e-profesionales-gestionmjs--permisos-avisos-solicitudes)
    y la sección `permisos` (10 filas; la de «bandera apagada» la hace la
    T86). `package.json`:
    `"test:e2e:profesionales-gestion": "node --env-file=.env scripts/e2e-profesionales-gestion.mjs"`.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q07.

- [x] **T76** · Guion de gestión: sección `avisos`; y el bloque de la cuarta plantilla en pantalla. *Necesita: T75, T40, T43*
  - **Entrega**, en 2 commits:
    - [x] **T76a** · `avisos` · `scripts/e2e-profesionales-gestion.mjs` · commit `test(075): guion E2E de los avisos de cambio`
    - [x] **T76b** · fila `S6` de `ajustes` · `scripts/e2e-profesionales-pantallas.mjs` · commit `test(075): la cuarta plantilla se ve en Ajustes`
  - **Qué hacer**: la sección `avisos` (10 filas). Las plantillas llevan el
    sufijo de la corrida y se aprueban con `aprobar()` (un `reason` nuevo
    cada vez). El recordatorio se dispara con `POST /api/dev/recordatorios/barrer`
    con la forma de `barrer` de `scripts/e2e-recordatorios.mjs`.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q07.

- [x] **Q07** · Permisos y avisos por API. *Necesita: T39–T43, T75, T76*
  1. `sh scratch/commits-075.sh T39 T40 T41 T42 T43 T75 T76` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/profesionales-lectura.test.ts tests/unit/recordatorios-variables.test.ts tests/unit/recordatorios-formulario.test.ts tests/unit/recordatorios-avisos.test.ts tests/unit/profesionales-reasignar.test.ts tests/unit/profesionales-patch-cita.test.ts tests/unit/agenda-permisos-api.test.ts`
     → `7 passed` en archivos.
  4. `sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q07.log` → `health=200`.
  5. `sh scratch/correr-075.sh e2e-profesionales-gestion q07-gestion permisos,avisos` → dos veces `exit=0 fallos=0`.
  6. `sh scratch/correr-075.sh e2e-profesionales-pantallas q07-pantallas ajustes` → dos veces `exit=0 fallos=0`.
  7. `sh scratch/parar-075.sh` → `0`.

---

## Fase 7 · La pantalla Citas [V1–V3, A4, A5] — hito H5

> **Construido el 20 de diciembre (T44, T45, T47, T77, T78b). Lo que deben
> saber T46, T48, T61, T78a y las fases 8–10:**
>
> - **Todo lo nuevo de este bloque depende del modo (bandera e
>   interruptor), no solo de la bandera**: `recursos` en
>   `GET /api/bookings` con rango, la vista Día por recurso, el selector
>   «Por {profesional} / Por {sala}», los filtros de Sede y de profesional,
>   y `profesionalHabitual` / `profesionalHabitualId` en el contacto. El
>   contrato §§ 3.2, 3.5 y 3.8 decía «solo con la bandera» y se corrigió;
>   **bloquear una sala (T48) sigue la misma regla**. Con el interruptor
>   apagado, y con la bandera apagada, `/bookings`, la ficha y las llaves de
>   `GET /api/bookings` y `GET /api/contacts/{id}` son las de antes
>   (comprobado en vivo en los dos estados).
> - **Archivos nuevos**: `src/components/bookings/recursos-grid.tsx`,
>   `src/lib/rejilla-recursos.ts`, `src/lib/filtro-citas-profesional.ts`,
>   `src/components/.../use-habitual.ts`. `RecursosGrid` solo recibe
>   `onAbrir(id)`: el cajón de la T46 se engancha ahí. `columnasDelDia` ya
>   sabe de bloqueos de sala: los de esa sala van a su columna.
> - **La rejilla**: los cierres generales salen en todas las columnas; una
>   cita cuyo recurso no tiene columna (doctor inactivo) gana una propia con
>   «Ya no atiende»; sin sala asignada, la columna «Sin {sala}», la última.
>   El supervisor ve columnas, franjas y salas solo de sus sedes
>   (`sedes.leer`).
> - **Con el modo encendido, Citas abre en Día** (URL, luego lo guardado,
>   luego esto). **Lo confirma el dueño.**
> - **Habitual**: un `profesionalHabitualId` inexistente o inactivo es 422
>   «Ese profesional no existe o ya no atiende.» y el resto del parche no
>   se aplica. `useHabitual` repone el valor anterior si el servidor falla.
> - **Arreglo de producto (`a7a9016`)**: los `<select>` de Sede y de
>   profesional en Citas llevan `aria-label`.
> - **Huecos a cerrar en el bloque siguiente**: (1) una ausencia se guarda
>   con `profesional_id` y sin `sede_id`, y la lectura compara por
>   `booking.sede_id`: un supervisor no ve en su vista las ausencias de los
>   doctores de sus sedes; (2) que un supervisor reciba `recursos` de otra
>   sede solo lo detecta una unitaria, no una fila en vivo.
> - **Sin comprobar**: que el habitual cambie en pantalla al marcar
>   «Asistió» (solo por API); la ficha en 390 px.
> - **Guiones**: `e2e-profesionales` ya no tiene `SKIP` (92 filas);
>   pantallas `ajustes,horario,agendar,citas,ficha` 49; gestión
>   `permisos,avisos` 33 con 2 `SKIP` (esperan la T54). `pacienteNuevo(n)`
>   admite n de 0 a 9: `citas` usa 0–7 y `ficha` el 0.
> - **Corrida del orquestador sobre bases nuevas**: 218 archivos y 3.441
>   pruebas con la bandera apagada y encendida; `pnpm build` en 0; pantallas
>   49/49, API 92/92, gestión 33/33 y cerebro 28/28, dos veces cada uno;
>   ningún 500 en el registro; regresión igual que la línea base.
>
> **Segundo bloque, construido el 20 de diciembre (T46, T48, T61, T78a).
> Hito H5 cerrado (Q08). Lo que deben saber las fases 8–10:**
>
> - **Archivos nuevos**: `src/components/bookings/cambiar-recurso.tsx`
>   (el «Cambiar» de profesional y de sala del cajón) y
>   `sincronizarTituloDeCita` en `src/server/agenda/service.ts`.
>   `updateMeeting` de los conectores acepta el título.
> - **Decisiones tomadas (las confirma el dueño)**: cancelar una cita que
>   ya pasó propone «No avisar»; una cita antigua sin profesional conserva
>   el «Mover a» de hoy; «Aplica a» no se muestra cuando la única opción es
>   «Toda la agenda»; elegir otra sala guarda sin pedir aviso (al paciente
>   no le cambia nada); en «Mover a», las horas del mismo profesional van
>   primero.
> - **Los dos huecos del bloque anterior quedaron cerrados**: el supervisor
>   ve las ausencias de los doctores de sus sedes (la lectura mira
>   `bloqueosLargos`) y hay fila en vivo para `recursos` de otra sede.
> - **Queda pendiente** (entra en la fase 8 o 9, no bloquea el hito):
>   (1) `rescheduleBooking` con cambio de profesional no cambia el título
>   del evento de calendario (`reasignarCita` sí); (2) al supervisor las
>   ausencias no le llegan en vivo por SSE: las ve al recargar.
> - **Sin comprobar**: que el habitual cambie en pantalla al marcar
>   «Asistió» (solo por API); la ficha en 390 px.
> - **Guiones**: pantallas `ajustes,horario,agendar,citas,detalle,ficha`
>   63 filas, sin `SKIP`; gestión `permisos,avisos` 35 con 2 `SKIP`
>   (esperan la T54). El guion de pantallas se corre **reiniciando la app
>   entre corridas**: `next dev` se reinicia solo por memoria en corridas
>   largas (`correr-075.sh` no lo hace; ver `scratch/orq-q08.sh`).
> - **Corrida del orquestador (Q08) sobre bases nuevas**: 221 archivos y
>   3.516 pruebas con la bandera apagada y encendida; `pnpm build` en 0;
>   las 6 unitarias del hito, 100 pruebas; API 92/92 (0 `SKIP`), pantallas
>   63/63, gestión 35/35 y cerebro 28/28, dos veces cada uno; ningún 500 en
>   los registros; regresión igual que la línea base (75/75, 98/98,
>   438/438, bajas en verde, 298/298).

- [x] **T44** [V1] · Vista Día por recurso: datos y rejilla. *Necesita: T39, T36, T14*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T44a** · paso 1 · `src/app/api/bookings/route.ts`, `src/server/agenda/profesionales/contexto.ts`, `src/server/agenda/queries.ts` · prueba: `profesionales-api-interna.test.ts`: con rango y bandera, la respuesta trae `recursos`; sin bandera, no · commit `feat(075): GET /api/bookings trae los recursos del día`
    - [x] **T44b** · pasos 2 y 3 · `src/components/bookings/recursos-grid.tsx`, `tests/unit/profesionales-rejilla.test.ts` · prueba: los cinco casos de la Prueba (la parte pura de la rejilla) · commit `feat(075): vista Día por recurso`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 V1 cada cita cae en la columna de su profesional` (T44b, `tests/unit/profesionales-rejilla.test.ts`).
  - **Qué hacer**
    1. `src/app/api/bookings/route.ts`: con rango y `profesionalesEnabled()`,
       añade `recursos` a la respuesta
       ([contrato § 3.5](contracts/agenda-profesionales.md#35-get-apibookings-y-get-apibookingsid)).
       Añade a `src/server/agenda/profesionales/contexto.ts` (lo creó la T36)
       la función `recursosParaCalendario(organizationId, actor)`:
       profesionales activos (con sus especialidades en un texto), salas
       activas, todas las franjas y `avisosAutomaticos` (de los ajustes: las
       pantallas lo necesitan y quien no es propietario no puede leer
       `GET /api/calendar/settings`). Para el rol `profesional`: solo su
       propio perfil y sin salas.
       En `src/server/agenda/queries.ts`, `listBookingsInRange` solo mira 24
       horas hacia atrás (`LOOKBACK_MS`, líneas 74–78), pensando en bloqueos
       de hasta 10 horas. Una ausencia puede durar 31 días: para filas
       `kind = 'block'` amplía ese margen a 31 días, y en la rejilla
       **recorta** cada bloque al día que se pinta.
    2. `src/components/bookings/recursos-grid.tsx` (`"use client"`). Props:
       `{ dia: string; timezone: string; weeklyHours; citas: BookingListItem[]; recursos; modo: "profesional" | "sala"; sedeId: string | null; onAbrir(id: string): void }`.
       - Copia de `time-grid.tsx` la columna de horas, `HOUR_PX` (ahí es una
         constante privada: declara la tuya con el mismo valor, 48) y cómo
         posiciona una cita (arriba y alto en píxeles). **No modifiques**
         `time-grid.tsx`.
       - Una columna por recurso. Encabezado: nombre y, debajo, las
         especialidades (modo profesional) o la sede (modo sala).
       - Modo profesional: sombrea las horas **fuera** de las franjas de ese
         doctor para el día de la semana de `dia` (y, si hay `sedeId`, fuera
         de las franjas de esa sede). Las ausencias (citas `kind: "block"`
         con ese `profesional`) se pintan como bloque gris «No atiende».
       - Modo sala: bajo cada cita, una franja rayada de
         `limpiezaMinutos` de alto con el título «Limpieza».
       - Cada cita muestra hora, cliente y servicio; y la sala (modo
         profesional) o el doctor (modo sala).
       - Última columna «Sin {profesional}» **solo si** hay citas del día sin
         profesional.
       - Más de 6 columnas: desplazamiento horizontal, con la columna de
         horas fija (`position: sticky; left: 0`).
       - Clic en una cita → `onAbrir(id)`.
    3. Escribe la colocación como función **pura** exportada
       `columnasDelDia({ citas, recursos, modo, sedeId, dia, timezone })`
       → `{ id, titulo, subtitulo, citas, sombras }[]` y pruébala.
  - **Prueba**: `tests/unit/profesionales-rejilla.test.ts` — una cita de
    Ruiz cae en la columna de Ruiz; modo sala, en la de su consultorio; una
    cita sin doctor crea la columna «Sin…»; con `sedeId` Laureles, Ruiz (que
    no atiende ahí) no tiene columna; las `sombras` de Ruiz un lunes son
    antes de 08:00, 12:00–14:00 y después de 18:00.
  - **Hecho cuando**: la rejilla se ve bien con 2, 6 y 12 columnas.

- [x] **T45** [V1, V2] · Citas: selector de vista y filtros. *Necesita: T44*
  - **Entrega** · archivos: `src/components/bookings/bookings-client.tsx` · commit `feat(075): Citas, selector de vista y filtros`
  - **Qué hacer**, en `src/components/bookings/bookings-client.tsx` y
    `calendar-toolbar.tsx`, solo si la respuesta trae
    `recursos.modoProfesional === true`:
    1. En la vista **Día**: un control de dos opciones «Por {profesional}» /
       «Por {sala}» (por defecto, el primero). Pinta `RecursosGrid` en lugar
       de `TimeGrid`. Guarda la elección en `localStorage`
       con la clave `vocero:citas:recurso` (las claves del repo usan dos
       puntos: mira `vocero:citas:vista` en el mismo archivo).
    2. Con más de una sede en `recursos.salas`: `<select>` «Sede» («Todas» +
       cada una), que filtra columnas y citas.
    3. En **Semana**, **Mes** y **Lista**: `<select>` con «Todos», cada
       {profesional} activo, «Sin {profesional}» (`cita.profesional === null`)
       y «Ya no atienden» (`cita.profesional?.activo === false`). Filtra
       las citas en el cliente. Las dos últimas opciones solo aparecen si
       alguna cita cargada las cumple.
    4. La vista por defecto al abrir Citas pasa a ser **Día** cuando el modo
       está encendido (hoy puede ser otra: respeta la elección guardada del
       usuario si existe).
    5. Con el modo apagado o sin `recursos`: la pantalla de hoy, intacta.
  - **Prueba**: sección `citas`: `V1 la vista Día viene por doctor`, `V1 con dos sedes hay selector de sede`, `V2 el filtro de doctor vale en Semana, Mes y Lista`.
  - **Hecho cuando**: cambiar de vista o de filtro no vuelve a pedir datos.

- [x] **T46** [V3, A3, A4, S7] · Detalle de la cita: quién, dónde, y cambiar. *Necesita: T42, T45, T33, T35*
  - **Entrega**, en 3 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T46a** · pasos 1 y 2 · `src/components/bookings/booking-drawer.tsx` · prueba: sección `detalle`: `V3 el detalle muestra tipo, doctor, consultorio y sede`, `V3 el título lleva doctor y consultorio` · commit `feat(075): el detalle dice quién, dónde y qué`
    - [x] **T46b** · pasos 3 y 4 (Cambiar) · `src/components/bookings/booking-drawer.tsx`, `tests/unit/recordatorios-dialogo.test.ts` · prueba: `avisoDeEntrada` (tres casos); sección `detalle`: `A4 Cambiar doctor lista solo a quien puede`, `A4 elegir doctor pide cómo se avisa` · commit `feat(075): cambiar profesional o sala desde el detalle`
    - [x] **T46c** · paso 5 (Reprogramar) · `src/components/bookings/booking-drawer.tsx` · prueba: sección `detalle`: `A3 Reprogramar ofrece primero al mismo doctor` · commit `feat(075): reprogramar ofrece primero al mismo profesional`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 S7 con avisos automáticos se preelige el CRM` (T46b, `tests/unit/recordatorios-dialogo.test.ts`).
  - **Qué hacer**
    1. `src/components/bookings/booking-drawer.tsx`: bajo la fecha, tres
       filas (solo si la cita tiene `profesional`): «{Servicio}»,
       «{Profesional}», «{Sala}» (+ la sede si hay más de una).
    2. Si `booking.puedoGestionar`: junto al doctor, «Cambiar»; junto a la
       sala, «Cambiar». Cada uno abre un `<dialog>` que pide
       `GET /api/bookings/{id}/opciones` y lista las opciones (o «Nadie más
       puede atender a esa hora. Mueve la cita.»). Al elegir doctor, el
       diálogo muestra el paso de aviso (punto 4). Al elegir sala, guarda
       directo.
    3. **Mover**: el diálogo de reprogramar usa `SelectorHorario`. Pásale
       `consulta={{ excludeBookingId: id, profesionalId: <el actual> }}`
       (la prop llegó en la T35) y añade un enlace «Ver con cualquier
       {profesional}» que quita `profesionalId` de la consulta. Al
       confirmar, el `PATCH` (`reschedule`) lleva el `profesionalId` de la
       hora elegida. En una cita **sin** profesional, no pases `consulta`:
       queda como hoy.
    4. **Aviso**: `confirmar-cambio-cita.tsx` hoy tiene una casilla para
       avisar. Con el modo encendido la sustituyen tres opciones (radio):
       «WhatsApp, lo envía el CRM» (deshabilitada, con su motivo, si
       `avisos.<tipo>.disponible` es `false`), «Recepción habla con el
       cliente» y «No avisar». Preselección: «CRM» si está disponible **y**
       `recursos.avisosAutomaticos` (llega con la T44; pásalo por prop desde
       `bookings-client.tsx`); si no, «Recepción». Envía `aviso` en el
       `PATCH`. Si la respuesta trae `pendienteId`: «Quedó en Pendientes
       para avisarle.».
    5. Los botones Reprogramar, Realizada, No asistió y Cancelar hoy se
       muestran siempre que la cita está `agendada`, y es el servidor quien
       responde 403. **No los ocultes.** Lo único condicionado a
       `puedoGestionar` son los dos «Cambiar».
  - **Prueba**: `tests/unit/recordatorios-dialogo.test.ts` ya prueba la
    lógica pura del diálogo (`avisoMarcadoDeEntrada`). Añade una función
    pura `avisoDeEntrada({ disponible, automaticos })` y sus tres casos:
    disponible + automáticos → `"crm"`; disponible sin automáticos →
    `"recepcion"`; no disponible → `"recepcion"`.
  - **Hecho cuando**: un supervisor reasigna sin abrir el chat.

- [x] **T47** [A5] · Doctor habitual en la ficha del contacto. *Necesita: T31, T14, T09*
  - **Entrega** · archivos: `src/app/api/contacts/[id]/route.ts`, `src/components/inbox/contact-panel.tsx`, `tests/unit/profesionales-habitual-api.test.ts` · commit `feat(075): profesional habitual en la ficha del contacto`
  - **Qué hacer**
    1. `src/app/api/contacts/[id]/route.ts`: el `PATCH` acepta
       `profesionalHabitualId` y llama a `cambiarHabitual` (solo con
       `profesionalesEnabled()`; apagada, ignora el campo). El `GET` añade
       `profesionalHabitual`. Mismo permiso que el resto de la edición del
       contacto.
    2. `src/components/inbox/contact-panel.tsx`: con la bandera, una fila
       «{Profesional} habitual» con un `<select>`: «Sin asignar» + los
       activos (`GET /api/agenda/profesionales`). Guarda al cambiar. Copia
       la forma de `src/components/inbox/use-baja-recordatorios.ts` (el hook
       `useBajaDeRecordatorios`) para el estado y el guardado.
  - **Prueba**: `tests/unit/profesionales-habitual-api.test.ts` — id
    inexistente → 422; `null` lo quita; bandera apagada → el campo se ignora
    y responde 200.
  - **Hecho cuando**: el valor se actualiza solo al marcar «Asistió» (llega
    por el refresco de la ficha).

- [x] **T48** [M1] · Consultorio fuera de servicio. *Necesita: T21, T45, T01*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T48a** · pasos 1 y 2 · `src/app/api/bookings/route.ts`, `src/app/(app)/bookings/page.tsx`, `tests/unit/profesionales-bloqueo-sala.test.ts` · prueba: los cuatro casos de la Prueba · commit `feat(075): bloquear una sala`
    - [x] **T48b** · paso 3 · `src/components/bookings/block-dialog.tsx` · prueba: sección `detalle`: `M1 un consultorio bloqueado no se ofrece`, `M1 bloquear un consultorio con citas pide moverlas` · commit `feat(075): el diálogo de bloqueo elige a qué aplica`
  - **Qué hacer**
    1. `src/app/api/bookings/route.ts`: el objeto `kind: "block"` acepta
       `salaId: z.string().min(1).nullish()`. Con `salaId`: el permiso es
       `puedeConfigurarSede(session, sala.sedeId)` (en vez de «solo el
       propietario», que sigue valiendo para el bloqueo sin `salaId`) y se
       llama a `createBlock({ …, salaId })`. Solo con
       `profesionalesEnabled()`; apagada, `salaId` se ignora. Error
       `slot_taken` → 409 con «Hay citas en esa sala a esa hora. Muévelas
       primero.».
    2. Hoy el botón «Bloquear horario» lo ve cualquiera
       (`calendar-toolbar.tsx`) y es el servidor quien responde 403;
       `BookingsClient` no recibe rol ni permisos. Desde
       `src/app/(app)/bookings/page.tsx` pásale dos props nuevas:
       `esPropietario` y `sedesQueConfigura` (el resultado de
       `sedesConCapacidad(session, "agenda.configurar")`).
    3. `src/components/bookings/block-dialog.tsx`: con el modo encendido, un
       `<select>` «Aplica a»: «Toda la agenda» (solo con `esPropietario`) +
       cada sala activa de `sedesQueConfigura` («{Sala}: Consultorio 1»).
       Si la lista queda vacía, oculta el botón «Bloquear horario».
  - **Prueba**: `tests/unit/profesionales-bloqueo-sala.test.ts` — supervisor
    de Poblado bloquea una sala de Poblado (201) y no una de Laureles (403);
    sin `salaId` y sin ser propietario → 403 (lo de hoy); bandera apagada →
    `salaId` se ignora.
  - **Hecho cuando**: una sala bloqueada deja de ofrecerse en ese rango.

- [x] **T61** [V3] · El evento de calendario cambia de título al reasignar. *Necesita: T41*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T61a** · paso 1 · `src/server/agenda/connectors/types.ts`, `src/server/agenda/connectors/google.ts`, `src/server/agenda/connectors/zoom.ts` · prueba: `pnpm typecheck`; `enlace-fijo.ts` ya cumple el tipo (si no, es el cuarto archivo: nómbralo) · commit `feat(075): updateMeeting acepta el título`
    - [x] **T61b** · pasos 2–4 · `src/server/agenda/profesionales/reserva.ts`, `tests/unit/profesionales-titulo-evento.test.ts`, `tests/unit/agenda-sandbox.test.ts` · prueba: los tres casos de la Prueba; `agenda-sandbox.test.ts` con el caso `isTest` · commit `feat(075): el evento de calendario cambia de título al reasignar`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 M6 una cita de prueba no llama al conector` (T61b, `tests/unit/profesionales-titulo-evento.test.ts`); `075 V3 reasignar cambia el título del evento` (T61b, `tests/unit/profesionales-titulo-evento.test.ts`); `075 R5 una cita de prueba no actualiza el evento` (T61b, `tests/unit/agenda-sandbox.test.ts`).
  - **Contexto**: hoy el título del evento solo se escribe al **crear**
    (`tituloDelEvento`, privado en `service.ts`). Al mover, el conector
    recibe solo fecha y duración: `updateMeeting(externalRef, { startUtc, durationMinutes, timezone })`.
  - **Qué hacer**
    1. `src/server/agenda/connectors/types.ts`: el segundo parámetro de
       `updateMeeting` acepta además `topic?: string`.
    2. Cada conector que implementa `updateMeeting`
       (`grep -rn "updateMeeting" src/server/agenda/connectors`): si llega
       `topic`, lo envía como título del evento; si no, no lo toca. El de
       enlace fijo lo ignora.
    3. En `service.ts`, exporta
       `sincronizarTituloDeCita(organizationId: string, bookingId: string): Promise<void>`:
       lee la cita, calcula `tituloDelEvento` y llama a `updateMeeting` con
       `topic` y sus mismos `startUtc`, `durationMinutes` y `timezone`. No
       hace nada si la cita es `isTest`, no tiene evento externo o el
       conector no lo admite. **Nunca lanza**: `console.warn("[075] titulo", e)`.
    4. `reasignarCita` la llama al final, sin esperar su resultado para
       responder (`void sincronizarTituloDeCita(…)`).
  - **Prueba**: `tests/unit/profesionales-titulo-evento.test.ts` — con un
    conector simulado: cita real con evento → `updateMeeting` recibe el
    `topic` con el doctor nuevo; cita `isTest` → no se llama; el conector
    lanza → la función no lanza.
  - **Hecho cuando**: `tests/unit/agenda-sandbox.test.ts` sigue verde.

- [x] **T77** · Guion de pantallas: sección `citas`. *Necesita: T73, T44, T45*
  - **Añadido el 20 de diciembre**: en la sección `horario`, una fila más,
    `D3 una ausencia que pisa citas avisa cuántas caen`: con una cita de
    Ruiz el `MIE`, cargar por pantalla una ausencia de Ruiz ese día → el
    diálogo dice «1 cita cae en esa ausencia»; al cancelar, la ausencia no
    se guarda (por API, la lista de ausencias no cambia). Hoy ese aviso solo
    lo cubre la unitaria `075 D3 el aviso de una ausencia dice 1 cita o n citas`.
    La sección `horario` pasa de 8 a 9 comprobaciones.
  - **Entrega** · archivos: `scripts/e2e-profesionales-pantallas.mjs` · commit `test(075): guion E2E de Citas por recurso`
  - **Qué hacer**: la sección `citas` (9 filas). Los doctores de relleno
    llevan el sufijo de la corrida y se desactivan en el `finally`. La fila
    de «en otra pestaña sin recargar» espera con `expect(...).toBeVisible()`
    sobre la columna, nunca con `sleep`.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q08.

- [x] **T78** · Guion de pantallas: secciones `detalle` y `ficha`. *Necesita: T77, T46, T47, T48, T61*
  - **Entrega**, en 2 commits:
    - [x] **T78a** · `detalle` · `scripts/e2e-profesionales-pantallas.mjs` · commit `test(075): guion E2E del detalle de la cita`
    - [x] **T78b** · `ficha`, y quita los `omitir` de la T72 · `scripts/e2e-profesionales-pantallas.mjs`, `scripts/e2e-profesionales.mjs` · commit `test(075): guion E2E del doctor habitual`
  - **Qué hacer**: `detalle` (13 filas) y `ficha` (3 filas) de
    [e2e.md § 4.6](e2e.md#46-scriptse2e-profesionales-pantallasmjs--playwright);
    en `e2e-profesionales.mjs`, las tres filas `A5` de `agendar` que usan `PATCH /api/contacts/{id}` pasan a
    comprobarse de verdad.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q08.

- [x] **Q08** · Citas en pantalla — hito H5. *Necesita: T44–T48, T61, T77, T78*
  1. `sh scratch/commits-075.sh T44 T45 T46 T47 T48 T61 T77 T78` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/profesionales-rejilla.test.ts tests/unit/recordatorios-dialogo.test.ts tests/unit/profesionales-habitual-api.test.ts tests/unit/profesionales-bloqueo-sala.test.ts tests/unit/profesionales-titulo-evento.test.ts tests/unit/agenda-sandbox.test.ts`
     → `6 passed` en archivos.
  4. `sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q08.log` → `health=200`.
  5. `sh scratch/correr-075.sh e2e-profesionales q08-api` → dos veces
     `exit=0 fallos=0`; `grep -c "  SKIP" scratch/q08-api-1.log` → `0`.
  6. `sh scratch/correr-075.sh e2e-profesionales-pantallas q08-pantallas ajustes,horario,agendar,citas,detalle,ficha` → dos veces `exit=0 fallos=0`.
  7. `sh scratch/parar-075.sh` → `0`.

---

## Fase 8 · La cuenta del doctor [P1–P3] — hito H6

> **Primer bloque, construido el 20 de diciembre (T49, T79, T50). Lo que
> deben saber T51, T52, T80, T81 y las fases 9–10:**
>
> - **Cada ruta está clasificada para el rol**, lecturas y escrituras:
>   `RUTAS_ROL_PROFESIONAL` (68 `GET`: 31 «403», 12 libres, 24 sin datos,
>   1 SSE) y `MUTACIONES_ROL_PROFESIONAL` (90: 86 «403» y 4 «propia») en
>   `scripts/lib/profesionales-rutas.mjs`. Las escrituras son un añadido de
>   la revisión: el plan solo recorría los `GET`.
>   `tests/unit/profesionales-rutas-rol.test.ts` lee el disco: **una ruta
>   nueva sin clasificar pone la prueba en rojo** (`/api/agenda/mi-perfil`
>   de la T51c va como `"libre"`).
> - **Guardas nuevas** (`noParaProfesional(session)` de `src/lib/api.ts`,
>   antes de leer nada): `GET` de `analytics/equipo`, `quick-replies`,
>   `presencia`, `presencia/finalizar`, `pipeline/stages`, `templates`,
>   `settings/team`; y `PUT presencia`, `POST presencia/finalizar`,
>   `POST/PATCH/DELETE pipeline/stages`, `POST seed/demo`. El resto ya lo
>   cerraban las capacidades o la visibilidad, y se comprobó en vivo.
> - **Las 4 «propia»** (`PATCH bookings/[id]`, `PUT …/franjas`, `POST` y
>   `DELETE` de ausencias) solo se probaron sobre lo ajeno (403/404). Lo
>   propio lo prueba el guion de la T80.
> - **Ayudantes**: `noParaProfesional`, `destinoDeEntradaProfesional`,
>   `pantallasDeLaBarra`, `src/server/equipo/errores-alta.ts`.
> - **De qué depende cada cosa**: el menú, la entrada y las redirecciones
>   del rol, de la **bandera** y del rol (no del interruptor); que Equipo
>   ofrezca y acepte el rol, y «Cuenta de acceso» en el diálogo del
>   profesional, de la bandera. Con la bandera apagada el rol no se acepta
>   («Rol no disponible») y una cuenta que ya lo tuviera cae en
>   `/settings/account`.
> - **Decisiones (las confirma el dueño)**: el rol tampoco ve la página
>   Equipo ni el aviso de IA; `pipeline/board` queda «sin datos» (solo
>   nombres de etapas y moneda); un miembro que ya tiene el rol conserva la
>   opción en el selector con la bandera apagada.
> - **Desviaciones**: en `app-nav.tsx` no hay enlace `/settings/team` (el
>   menú sale de `settingsSections`); «Mi cuenta» en pantalla es «Cambiar
>   contraseña» / «Tu cuenta»; los `GET` son 68, no 59.
> - **Arreglo aparte (`34e980c`)**: el límite de altas responde 429
>   `rate_limit` «Se crearon muchas cuentas en poco tiempo…», ya no un 422.
> - **Hasta la T51**, la cuenta del doctor ve en `/bookings` la pantalla
>   Citas de hoy con sus citas, y «Mi disponibilidad» enlaza a una página
>   que aún no existe.
> - **Idea sin hacer** (para la revisión final): negar por defecto al rol
>   en `withAuth` con una lista de rutas permitidas, en vez de una guarda
>   por ruta.
> - **Arreglo del motor encontrado aquí (`9e7953a`, M5)**: diez reservas
>   simultáneas de la misma hora se resolvían todas contra el mismo doctor
>   y la misma sala y las ordenaba la base por `deadlock_timeout` (una por
>   segundo): las perdedoras tardaban hasta 27 s y, una ronda de cada ~150,
>   entraba una cita donde cabían dos (era la fila intermitente «M5 diez
>   simultáneas»). Crear, mover y reasignar toman ahora un **turno por
>   organización dentro del proceso** (`src/server/agenda/profesionales/turno.ts`),
>   solo con el modo encendido, con tope de 5 s; las restricciones y los
>   reintentos siguen igual. 150 rondas después: siempre dos; p90 de 7,3 s
>   a 0,35 s. **Supone un contenedor por negocio** (como Oral 10); con más
>   de uno, entre contenedores vale el camino de antes. **La T60 lo
>   documenta.**
> - **Corrida del orquestador sobre bases nuevas**: 228 archivos y 3.618
>   pruebas con la bandera apagada y encendida; `pnpm build` en 0;
>   `scratch/cuenta-8a.mjs` dos ciclos (encendido 192/192, interruptor
>   apagado 5/5, bandera apagada 13/13, límite 5/5); API 92/92, pantallas
>   63/63, gestión 35/35 (2 `SKIP`) y cerebro 28/28, dos veces cada uno;
>   ningún 500; regresión igual que la línea base.
>
> **Segundo bloque, construido el 20–21 de diciembre (T51, T52, T80, T81).
> Hito H6 cerrado (Q09). Lo que deben saber las fases 9–10:**
>
> - **La cita del rol sale por lista blanca** (`citaParaElRol` en
>   `src/server/agenda/queries.ts`): 32 llaves; `contact` es `{ id, name }`;
>   `conversationId`, `connector`, `linkDelivery`, `ubicacion` van en
>   neutro; `titulo`, `tituloMostrado` y `notes` salen sin teléfonos. **Una
>   llave nueva de `BookingListItem` no le llega al rol hasta que alguien
>   la añada ahí.** El detalle del rol es `{ booking }`: ni consulta envíos
>   ni avisos.
> - **Archivos nuevos**: `src/app/api/agenda/mi-perfil/route.ts`,
>   `src/components/bookings/{mis-citas,cuenta-sin-vincular}.tsx`,
>   `src/lib/mis-citas.ts`, `src/app/(app)/bookings/disponibilidad/page.tsx`,
>   `scripts/e2e-profesionales-cuenta.mjs` (35 filas, 0 `SKIP`) y la
>   sección `doctor` del guion de pantallas (12 filas).
> - **Arreglos fuera de la lista**: `8d9a7c3` (`GET …/franjas` trae
>   `sedes` cuando `puedo === "propio"`: sin eso el editor del doctor no
>   servía) y `e8c967a` (mover con cambio de profesional o de sala pone al
>   día el título del evento: el cabo suelto de la Fase 7).
> - **Decisiones (las confirma el dueño)**: `notes` se queda (es la nota de
>   la cita, no del chat), sin teléfonos; Mis citas oculta canceladas, de
>   prueba y bloqueos, y va de hoy a hoy + 7, un día a la vez; «Asistió» /
>   «No asistió» se habilitan desde la hora de inicio **solo en pantalla**:
>   el servidor deja marcar una cita futura a quien puede gestionarla (ya
>   era así para el operador).
> - **Para los guiones de la Fase 9**: `limpiarEstado` no cancela las
>   citas `realizada` (cada sección cancela las suyas); el reparto solo
>   asigna a `member` y `supervisor` y dentro del horario de la sede;
>   `desconectar` del turno responde 409 mientras el miembro tenga
>   cualquier fila en `trabajo_conversacion` (sin investigar: anterior a la
>   075).
> - **Lo que la T85 debe resolver** (visto al cerrar el hito): (1) `next
>   dev` se reinicia solo al llegar al 80 % de su memoria (8 GB aquí; subir
>   `--max-old-space-size` no cambia nada: ya es el valor por defecto) y
>   corta las peticiones en curso: `api()` de la biblioteca debe esperar
>   `/api/health` y repetir una vez ante un corte de conexión, como ya
>   hace el guion de la cuenta; (2) una corrida que se cae deja citas que
>   la siguiente no limpia: la fila «S2 un cambio con citas dice Pendiente
>   del supervisor» exige exactamente «1 cita» y falló una vez así. La
>   sección `doctor` debe dejar a Ruiz sin otras citas el lunes por la
>   tarde antes de medir. (3) El guion completo (7 secciones, 75 filas)
>   sale verde dos veces sobre base nueva **reiniciando la app entre
>   corridas**.
> - **Arreglo de guion (`56f938a`)**: la sección `doctor` fallaba entre
>   las 00:00 y las 00:30 de Bogotá (la cita «que ya empezó» caía en ayer).
> - **Corrida del orquestador (Q09) sobre bases nuevas**: 231 archivos y
>   3.658 pruebas con la bandera apagada y encendida; `pnpm build` en 0;
>   cuenta 35/35 dos veces (una corrida anterior se cayó por un reinicio
>   de `next dev` y se repitió); pantallas completas 75/75 dos veces; API
>   92/92; gestión 35/35 (2 `SKIP`); cerebro 28/28; estados de la cuenta
>   193/193, 5/5, 13/13, 5/5; apagado 11/11 con la bandera y con el
>   interruptor; ningún 500; regresión igual que la línea base.

- [x] **T49** [P1] · El rol `profesional` no ve nada que no sea suyo. *Necesita: T39*
  - **Entrega**, en 4 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T49a** · pasos 1 y 2 · `src/app/page.tsx`, `src/app/(app)/inbox/page.tsx`, las páginas `pipeline`, `contacts` y `results` (una línea cada una) · prueba: sección `doctor`: `P1 las páginas de chats lo devuelven`, `P2 al entrar cae en Mis citas` · commit `feat(075): la cuenta profesional entra por Mis citas`
    - [x] **T49b** · paso 3 · `src/lib/nav.ts`, `tests/unit/profesionales-rol.test.ts` · prueba: `appNavGroups` con el rol: dos entradas; sin bandera: ninguna; `settingsSections`: `[]` · commit `feat(075): menú de la cuenta profesional`
    - [x] **T49c** · paso 4 · `src/components/app-nav.tsx`, `src/components/app-shell.tsx`, `src/components/atajos-globales.tsx` · prueba: sección `doctor`: `P1 el menú solo tiene Mis citas y Mi disponibilidad`, `P1 sin turno no hay control de presencia` · commit `feat(075): sin Ajustes, Equipo ni turno para la cuenta profesional`
    - [x] **T49d** · pasos 5 y 6 (rutas que responden 403) · las rutas que el paso 5 nombra (`quick-replies`, `presencia` —`GET` y `PUT`—, `pipeline/stages`, `templates`, `analytics/equipo`), `tests/unit/profesionales-rol.test.ts` · prueba: `it.each` de rutas → 403, con el `PUT` de `presencia` incluido. Excepción al tamaño: seis archivos, dos líneas en cada ruta · commit `feat(075): rutas cerradas a la cuenta profesional`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 P1 las rutas cerradas responden 403 al rol` (T49d, `tests/unit/profesionales-rol.test.ts`).
  - **Qué hacer**: la tabla
    [plan § 7 «Auditoría del rol»](plan.md#auditoría-del-rol-profesional),
    fila por fila:
    1. `src/app/page.tsx` (hoy manda a `/onboarding` o a `/inbox`): antes de
       eso, si `esSoloProfesional(role)` → `redirect("/bookings")` cuando
       `profesionalesEnabled()`, y `redirect("/settings/account")` cuando no.
    2. Páginas `src/app/(app)/inbox/page.tsx`, `pipeline/page.tsx`,
       `contacts/page.tsx` y `results/page.tsx`: al principio, si
       `esSoloProfesional(session?.role)` → `redirect("/")` (la raíz decide
       el destino). `pipeline` y `contacts` hoy son síncronas y no leen la
       sesión: hazlas `async` y lee `getSessionOrNull()` de
       `src/lib/auth/session.ts`. En `inbox` la sesión puede ser `null`.
    3. `src/lib/nav.ts`, `appNavGroups` recibe una opción más,
       `profesionales?: boolean`. Con rol `profesional`: si
       `profesionales`, devuelve un solo grupo con
       `{ href: "/bookings", label: "Mis citas", icon: CalendarDays }` y
       `{ href: "/bookings/disponibilidad", label: "Mi disponibilidad", icon: ListChecks }`;
       si no, ningún grupo. `appNavGroups` se llama también desde
       `src/components/atajos-globales.tsx`: pásale lo mismo.
       `settingsSections` con ese rol: devuelve `[]`.
    4. `src/components/app-nav.tsx`: para ese rol no pintes el enlace
       «Equipo» (busca `/settings/team` en ese archivo: se muestra a todo el
       que no es propietario) ni la entrada «Ajustes» (`SETTINGS_ITEM`); deja el
       acceso a «Mi cuenta» (`/settings/account`), que está en ese mismo
       archivo. En `src/components/app-shell.tsx` no montes
       `TurnoPresencia` para ese rol.
    5. Rutas que hoy **no** miran el rol y deben responder 403 a este:
       `src/app/api/analytics/equipo/route.ts` (antes de calcular nada;
       `analytics/equipo.ts` daría alcance «organizacion» a un rol que no es
       `member` ni `supervisor`), `GET /api/quick-replies`,
       `GET` **y** `PUT /api/presencia` (hoy las dos solo exigen una
       política, y la de `profesional`, `{}`, pasa: sin la guarda el doctor
       podría conectarse al turno), `GET /api/pipeline/stages` y
       `GET /api/templates`. En cada una:
       `if (esSoloProfesional(session.role)) return apiError(403, "forbidden", "No disponible para esta cuenta");`.
    6. Recorre el resto de `GET` de `src/app/api`
       (`find src/app/api -name route.ts`, sin `dev/`, `bot/`, `webhooks/`,
       `auth/`). Por cada una anota en la prueba qué responde a este rol.
       Permitidas con 200: `health`, `events`, `branding/*`,
       `settings/appearance`, `calendar/availability`, `bookings` (las
       suyas) y las de `/api/agenda/*` de lectura. Cualquier otra que
       devuelva datos de conversaciones, mensajes, contactos, notas o
       pipeline: añádele la misma guarda.
  - **Prueba**: `tests/unit/profesionales-rol.test.ts` — `appNavGroups` con
    el rol y `profesionales`: exactamente dos entradas; sin `profesionales`:
    ninguna; `settingsSections` con el rol: `[]`; una tabla `it.each` con
    cada ruta del punto 5 → 403. El reparto de chats ya excluye al rol
    (`src/server/trabajo/reparto.ts`, `inArray(member.role, ["member", "supervisor"])`, filtra por una lista de roles
    dentro de una consulta real): no se puede probar sin Postgres; lo cubre
    el guion E2E (`e2e-profesionales-cuenta.mjs`, sección `reparto`, T80).
  - **Hecho cuando**: `RUTAS_ROL_PROFESIONAL` (T79) clasifica todas las rutas revisadas y
    qué responde cada una.

- [x] **T50** [P1, C1] · Rol «Profesional» en Equipo y cuenta vinculada. *Necesita: T49, T15*
  - **Entrega**, en 3 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T50a** · pasos 1 y 2 · `src/lib/equipo.ts`, `src/server/equipo/validacion.ts`, `tests/unit/equipo-capacidades.test.ts` · prueba: los dos casos del punto 2 · commit `feat(075): rol Profesional en Equipo`
    - [x] **T50b** · pasos 3 y 4 · `src/components/settings/selector-ambito.tsx`, `src/components/settings/team-client.tsx` · prueba: `e2e-profesionales-cuenta.mjs` crea la cuenta por API; en pantalla, sección `doctor` · commit `feat(075): Equipo ofrece el rol Profesional`
    - [x] **T50c** · paso 5 · `src/components/agenda/profesionales-client.tsx` · prueba: sección `ajustes`: «Sin cuenta» en la fila (C1) · commit `feat(075): vincular un profesional a su cuenta`
  - **Qué hacer**
    1. `src/lib/equipo.ts`: añade `"profesional"` a `rolesDeEquipo` y
       `profesional: "Profesional"` a `etiquetasDeRol`.
    2. `src/server/equipo/validacion.ts`: en el `superRefine`, rol
       `profesional` con `sedeIds` no vacío → error «Un profesional no lleva
       sedes: salen de su horario». Y si `!profesionalesEnabled()`, el rol
       no se acepta («Rol no disponible»).
    3. `src/components/settings/selector-ambito.tsx`: `ambitoCompleto` hoy
       exige ser propietario o tener alguna sede; añade que `profesional`
       con `sedeIds` vacío es válido (si no, el formulario nunca deja
       guardar). Al elegir ese rol, en vez de sedes: «No atiende chats. Sus
       sedes salen de su horario.».
    4. `src/components/settings/team-client.tsx`: el rol aparece en el
       selector **solo con la bandera** (pásala por prop desde la página).
       La etiqueta usa `vocabulario.profesional.uno`.
    5. `src/components/agenda/profesionales-client.tsx`: en el diálogo,
       `<select>` «Cuenta de acceso»: «Sin cuenta» + los miembros de rol
       `profesional` que no estén ya vinculados (`GET /api/settings/team`).
       **Solo el propietario** lo ve y lo cambia: esa ruta le devuelve a un
       supervisor únicamente a quienes comparten sede con él, y un
       profesional no tiene sedes. Para los demás: el nombre de la cuenta en
       texto y «La cuenta la vincula el propietario.». Ayuda: «Crea la
       cuenta en Equipo con el rol {Profesional}.».
  - **Prueba**: en `tests/unit/equipo-capacidades.test.ts` (es la que
    importa `ambitoEquipoSchema`), añade los dos casos del punto 2.
  - **Hecho cuando**: una cuenta vinculada entra y cae en «Mis citas».

- [x] **T51** [P2] · «Mis citas». *Necesita: T50, T42*
  - **Entrega**, en 3 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T51a** · pasos 1 y 2 · `src/server/agenda/queries.ts`, `tests/unit/profesionales-mis-citas.test.ts` · prueba: los casos de la Prueba sobre la forma de la cita para el rol · commit `feat(075): la cuenta profesional lee solo sus citas`
    - [x] **T51b** · pasos 3 y 4 · `src/app/(app)/bookings/page.tsx`, `src/components/bookings/mis-citas.tsx` · prueba: sección `doctor`: `P2 Mis citas muestra…`, `P2 marcar Asistió desde la pantalla`, `P2 no hay botones de mover ni cancelar` · commit `feat(075): pantalla Mis citas`
    - [x] **T51c** · paso 5 · `src/app/api/agenda/mi-perfil/route.ts`, `tests/unit/profesionales-mis-citas.test.ts` · prueba: sin vincular → `{ profesional: null }` · commit `feat(075): GET /api/agenda/mi-perfil`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 P2 la cita del rol no trae teléfono ni conversación` (T51a, `tests/unit/profesionales-mis-citas.test.ts`); `075 R7 el detalle del rol va sin envíos ni avisos` (T51a, `tests/unit/profesionales-mis-citas.test.ts`).
  - **Qué hacer**
    1. `src/server/agenda/queries.ts`: cuando el actor es
       `esSoloProfesional`, `toListItem` anula lo que no le corresponde.
       `BookingListItem` no trae teléfono; lo que sí hay que quitar es:
       `conversationId: null`, `linkDelivery: null`, `canManageLink: false`,
       `reconnectGoogle: false` y `puedoGestionar: false`. Se quedan: `id`,
       `kind`, `status`, las horas, los títulos, `contact` (`{ id, name }`),
       `notes`, `meetingLink`, `sede`, `profesional`, `sala` y `servicio`.
    2. `GET /api/bookings/{id}` para ese rol: sin `envios`, `avisos` ni
       `recordatoriosActivos`.
    3. `src/app/(app)/bookings/page.tsx`: para ese rol, renderiza
       `<MisCitas />` en lugar del calendario completo.
    4. `src/components/bookings/mis-citas.tsx`: lista por día (hoy y los
       próximos 7; flechas para moverse), cada cita con hora, cliente,
       servicio, sala y nota, y dos botones «Asistió» / «No asistió»
       (`PATCH` `status` con `realizada` / `no_show`), habilitados desde la
       hora de inicio. Sin mover ni
       cancelar. Vacío: «No tienes citas este día.». Si la cuenta no tiene
       perfil vinculado (`GET /api/agenda/mi-perfil` → `null`): «Tu cuenta
       aún no está vinculada. Pídeselo a quien administra la agenda.».
    5. Ruta `src/app/api/agenda/mi-perfil/route.ts`.
  - **Prueba**: `tests/unit/profesionales-mis-citas.test.ts` — el elemento
    para ese rol trae `conversationId: null` y `linkDelivery: null` (compara
    con `toEqual` contra el objeto esperado completo, para que un campo
    nuevo rompa la prueba); `status` sobre una cita ajena → 403/404.
  - **Hecho cuando**: en la pestaña Red del navegador, ninguna respuesta
    trae un teléfono ni un id de conversación (`cv_…`).

- [x] **T52** [P3] · «Mi disponibilidad». *Necesita: T22, T51*
  - **Entrega** · archivos: `src/app/(app)/bookings/disponibilidad/page.tsx` · commit `feat(075): Mi disponibilidad`
  - **Qué hacer**: `src/app/(app)/bookings/disponibilidad/page.tsx`:
    bandera → `notFound()`; lee `perfilDelActor`; sin perfil, el mismo
    mensaje de la T51; con perfil, `<HorarioProfesional profesionalId={perfil.id} />`.
    Quien **no** es de rol `profesional` y entra aquí: `redirect("/settings/profesionales")`.
  - **Prueba**: sección `doctor`: `P3 Mi disponibilidad es el editor de su horario`, `S2 un cambio con citas dice Pendiente del supervisor`.
  - **Hecho cuando**: el doctor guarda un cambio sin citas y aplica al
    instante.

- [x] **T79** [P] · Lista de rutas para la cuenta profesional. *Necesita: T49*
  - **Entrega** · archivos: `scripts/lib/profesionales-rutas.mjs`, `tests/unit/profesionales-rutas-rol.test.ts` · commit `test(075): cada ruta GET clasificada para la cuenta profesional`
  - **Qué hacer**
    1. `RUTAS_ROL_PROFESIONAL`: un objeto `ruta → "libre" | "403" | "sin-datos" | "sse"`
       con **cada** `GET` de `src/app/api` fuera de `dev/`, `bot/`,
       `webhooks/` y `auth/` que **exporta** `GET` (`export async function GET`,
       `export const GET` o `GET =`; un comentario que dice «GET», como el de
       `src/app/api/settings/ai/models/route.ts`, no cuenta). Antes de la 075
       son 59 (comprobado el 20 de diciembre de 2026); con las nuevas de la
       075, más. `"403"`: las del plan
       § 7 (auditoría del rol). `"libre"`: las de [e2e.md § 4.5](e2e.md#45-scriptse2e-profesionales-cuentamjs--la-cuenta-del-doctor).
       `"sse"`: `/api/events`. El resto, `"sin-datos"`.
    2. La prueba lee el disco con `node:fs` (recorre `src/app/api` desde la
       raíz del repositorio, que es el `cwd` de vitest), detecta los `GET`
       con `/export (const|async function) GET\b|\bGET =/` y compara con el
       objeto. La receta se probó con una prueba desechable: encuentra 59.
  - **Prueba**: `tests/unit/profesionales-rutas-rol.test.ts` — caso
    `075 P1 cada ruta GET está clasificada para el rol` (ni falta ni sobra
    ninguna); caso `075 P1 las rutas que el plan cierra son 403` (las cinco
    del plan § 7 valen `"403"`).

- [x] **T80** · Guion `e2e-profesionales-cuenta.mjs`. *Necesita: T79, T50, T51, T52*
  - **Entrega**, en 2 commits:
    - [x] **T80a** · `api`, `marcar` y `horario-propio` · `scripts/e2e-profesionales-cuenta.mjs`, `package.json` · commit `test(075): guion E2E de la cuenta del doctor por API`
    - [x] **T80b** · `sse` y `reparto` · `scripts/e2e-profesionales-cuenta.mjs` · commit `test(075): guion E2E de eventos y reparto de la cuenta del doctor`
  - **Qué hacer**: [e2e.md § 4.5](e2e.md#45-scriptse2e-profesionales-cuentamjs--la-cuenta-del-doctor).
    `api` recorre `RUTAS_ROL_PROFESIONAL` y busca en **cada** respuesta el
    teléfono de la corrida y `cv_`. Las de `sse` abren `EventSource` dentro
    de una página con la sesión de `ruiz`, como `scripts/e2e-roles-sedes.mjs`,
    y calientan `/api/events` antes. `package.json`:
    `"test:e2e:profesionales-cuenta": "node --env-file=.env scripts/e2e-profesionales-cuenta.mjs"`.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q09.

- [x] **T81** · Guion de pantallas: sección `doctor`. *Necesita: T78, T49–T52*
  - **Entrega** · archivos: `scripts/e2e-profesionales-pantallas.mjs` · commit `test(075): guion E2E de Mis citas y Mi disponibilidad`
  - **Qué hacer**: la sección `doctor` (10 filas).
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q09.

- [x] **Q09** · La cuenta del doctor — hito H6. *Necesita: T49–T52, T79–T81*
  1. `sh scratch/commits-075.sh T49 T50 T51 T52 T79 T80 T81` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/profesionales-rol.test.ts tests/unit/profesionales-rutas-rol.test.ts tests/unit/equipo-capacidades.test.ts tests/unit/profesionales-mis-citas.test.ts`
     → `4 passed` en archivos.
  4. `sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q09.log` → `health=200`.
  5. `sh scratch/correr-075.sh e2e-profesionales-cuenta q09-cuenta` → dos veces `exit=0 fallos=0`.
  6. `sh scratch/correr-075.sh e2e-profesionales-pantallas q09-pantallas doctor` → dos veces `exit=0 fallos=0`.
  7. `sh scratch/parar-075.sh` → `0`.

---

## Fase 9 · Solicitudes, pendientes y avisos [S4–S7] — hito H7

> **Primer bloque (servidor), construido el 21 de diciembre (T53a–b,
> T54, T62a–b, T82, T83). Lo que deben saber T53c, T62c, T55, T56, T84,
> T85 y la Fase 10:**
>
> - **Rutas** (bandera apagada → 404; sin sesión → 401):
>   - `GET /api/agenda/solicitudes/{id}` → `{ solicitud: { id, profesional:
>     { id, nombre }, tipo, estado, propuesta, resumen, autorNombre,
>     createdAt, afectadas: [{ bookingId, label, startUtc, contactoNombre,
>     servicioNombre, sedeId }], puedoAprobar, puedoRetirar } }`. La lee el
>     autor, el propio doctor o quien opera alguna sede de la solicitud.
>     403 si no opera ninguna sede; 404 si no existe o es de otra sede.
>   - `PATCH /api/agenda/solicitudes/{id}` `{ accion: "aprobar" | "rechazar"
>     | "retirar" }` → `200 { estado }`; 409 `citas_sin_resolver` (con
>     `afectadas: n`), `ya_resuelta` o `no_aplicable` (una ausencia que ya
>     no cabe: añadido); 403; 404; 422. **Aprobar no mueve citas**: el
>     supervisor las resuelve antes con el `PATCH /api/bookings/{id}` de
>     siempre (`reassign` / `reschedule` / `cancel`).
>   - `GET /api/agenda/pendientes` → `{ pendientes: [{ id, tipo, sede,
>     profesional, bookingId, solicitudId, conversationId, detalle,
>     avisoDisponible, createdAt }], citasSinProfesional, citasDeInactivos }`;
>     `GET …/pendientes/cuenta` → `{ total }`;
>     `PATCH …/pendientes/{id}` `{ accion: "resolver" }` → `{ ok: true }`,
>     `{ accion: "avisar" }` → `{ estado: "enviado", motivo: null }` o
>     `{ estado: "no_enviado", motivo }` (nunca 500; el pendiente sigue
>     abierto).
>   - El evento `agenda.pendientes` no trae datos: se vuelve a pedir.
> - **Un aviso sale una sola vez**: `avisarDesdePendiente` pasa por
>   `avisarCambioDeCita`, que reclama la llave de `envio_cita` (070,
>   ADR-003). **Un intento fallido también gasta la llave**: ese pendiente
>   queda abierto con `avisoDisponible: false` para siempre y el
>   supervisor avisa por el chat. La T55 no puede decir ahí «Sin plantilla
>   aprobada»: debe decir el motivo real (ver la entrega del bloque de
>   pantallas). Una cita `is_test` no ofrece aviso ni manda nada.
> - **Baja de un doctor**: desactivarlo retira su solicitud abierta y
>   resuelve su pendiente; dar de baja su cuenta en Equipo lo deja «Sin
>   cuenta» (`memberId` a `null`). La baja de los demás roles, y todo con
>   la bandera apagada, es lo de hoy (`e2e-bajas` en verde).
> - **Para el rol `profesional`**: solo retira su propia solicitud
>   (`"propia"`); el `GET` de una solicitud es `"403"` (la suya la lee por
>   `GET …/franjas`, con `puedoRetirar` real).
> - **Dos aserciones provisionales cambiaron** (lo decía la T21):
>   `puedoAprobar` deja de ser siempre `false`; `avisar` deja de ser 422.
> - **La biblioteca de los guiones sobrevive a un reinicio de `next dev`**
>   (`eb0cb6c`): ante un corte de conexión espera `/api/health` y repite
>   una vez; el resumen dice cuántos reinicios hubo.
> - **Guiones**: gestión completa 73 filas, **0 `SKIP`**; cuenta 36.
> - **Corrida del orquestador sobre bases nuevas**: 234 archivos y 3.776
>   pruebas con la bandera apagada y encendida; `pnpm build` en 0; gestión
>   73/73, API 92/92, cuenta 36/36 (dos reinicios de `next dev`, llevados
>   por la biblioteca), cerebro 28/28 y pantallas 75/75, dos veces cada
>   uno; apagado 11/11 con la bandera y con el interruptor; ningún 500;
>   regresión igual que la línea base.
>
> **Segundo bloque (pantallas), construido el 21 de diciembre (T53c,
> T62c, T55, T56, T84, T85). Hito H7 cerrado (Q10). Lo que debe saber la
> Fase 10:**
>
> - **Archivos nuevos**: `src/components/agenda/{pendientes-panel,resolver-solicitud}.tsx`,
>   `src/lib/{pendientes-agenda,resolver-solicitud}.ts`. El botón
>   «Pendientes» va en `calendar-toolbar.tsx`; el contador del menú sale
>   de `cuentaPendientesDelMenu` (`src/lib/nav.ts`), calculado en el
>   layout.
> - **Todo depende del modo** (bandera e interruptor): con cualquiera de
>   los dos apagado no hay botón, ni contador, ni una sola petición a
>   `/api/agenda/pendientes` (comprobado en vivo para propietario,
>   supervisor y operador). Nunca para el rol `profesional`.
> - **`avisoMotivo`** (añadido de la revisión, `4552eba`): cada pendiente
>   `avisar_cliente` dice por qué no ofrece el aviso (sin plantilla; ya se
>   intentó; cita de prueba). La pantalla muestra ese texto en lugar del
>   fijo «Sin plantilla aprobada», y para «ya se intentó» añade «Avísale
>   por el chat.». Contrato § 2.8 al día.
> - **Decisiones (las confirma el dueño)**: el botón «Pendientes» se ve
>   siempre con el modo encendido (el número se oculta en 0); «Mover»
>   ofrece primero las horas del mismo doctor, con un enlace a las de
>   cualquiera; `ya_resuelta` cierra el diálogo y lo dice en el panel;
>   singular «Falta 1 cita»; un doctor dado de baja con cuenta viva
>   muestra «su cuenta ya no ve citas» con «Ir a Equipo».
> - **Caminos infelices con prueba**: 409 `citas_sin_resolver` y
>   `ya_resuelta`, `avisar` → `no_enviado`, y la lista que no carga
>   («Reintentar», nunca «Nada pendiente.»): unitaria y fila en vivo.
>   **Solo con unitaria**: el supervisor sin `puedoAprobar` (solo lectura)
>   y retirar desde el editor del supervisor (en vivo se probó el del
>   doctor).
> - **Guiones**: pantallas 100 filas (la sección `pendientes`, 23); cada
>   sección parte limpia: una corrida tumbada a mitad de `agendar` o de
>   `pendientes` no deja en rojo a la siguiente. `visitar` repite una
>   navegación cortada por un reinicio de `next dev`.
> - **El guion de pantallas entero se corre con `scratch/pantallas-075.sh`**
>   (reinicia la app entre corridas; está en «Entorno de pruebas»). Dos
>   corridas seguidas sin reiniciar salieron verdes una vez y otra no: el
>   reinicio de `next dev` cayó con `/settings/salas` a medio cargar y la
>   página se quedó sin sus filas. La Q11 ya lo usa.
> - **Corrida del orquestador (Q10) sobre bases nuevas**: 237 archivos y
>   3.846 pruebas con la bandera apagada y encendida; `pnpm build` en 0;
>   gestión 73/73, API 92/92, cuenta 36/36, cerebro 28/28 y pantallas
>   100/100, dos veces cada uno; apagado (Pendientes, Citas y ficha) verde
>   con la bandera y con el interruptor; ningún 500; regresión igual que
>   la línea base.

- [x] **T53** [S2–S4] · Resolver una solicitud: servidor y rutas. *Necesita: T21, T22, T42*
  - **Entrega**, en 3 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T53a** · paso 1 · `src/server/agenda/profesionales/solicitudes.ts`, `tests/unit/profesionales-solicitudes.test.ts` · prueba: `aprobar` con afectadas → `citas_sin_resolver`; `rechazar` y `retirar`; `ya_resuelta` · commit `feat(075): resolver una solicitud de cambio`
    - [x] **T53b** · paso 2 · `src/app/api/agenda/solicitudes/[id]/route.ts`, `tests/unit/profesionales-solicitudes.test.ts` · prueba: códigos del contrato § 2.7 · commit `feat(075): rutas de una solicitud de cambio`
    - [x] **T53c** · paso 3 · `src/components/agenda/horario-profesional.tsx` · prueba: sección `doctor` y, por API, `S2 la doctora retira su solicitud` · commit `feat(075): retirar una solicitud desde el editor`
  - **Casos con nombre** (regla 6; los busca la Q11): `075 S4 aprobar con citas sin resolver se niega` (T53a, `tests/unit/profesionales-solicitudes.test.ts`).
  - **Qué hacer**
    1. En `solicitudes.ts`: `listarSolicitud`, `aprobarSolicitud`,
       `rechazarSolicitud`, `retirarSolicitud`
       ([plan § 8](plan.md#solicitudests); `SolicitudDto` en
       [contrato § 2.7](contracts/agenda-profesionales.md#27-solicitudes-de-cambio)).
       - `puedoAprobar`: `agenda.operar` y **todas** las citas afectadas en
         sus sedes (y, si no hay afectadas, alguna sede de las franjas
         tocadas).
       - `puedoRetirar`: es el autor, o `puedoAprobar`.
       - `aprobar`: recalcula afectadas (si quedan → devuelve
         `{ resultado: "citas_sin_resolver", afectadas: n }`) → en una
         transacción: reemplaza franjas (si es de horario) y
         `estado = 'aprobada'`,
         `resuelta_por_user_id`, `resuelta_at`, y resuelve los pendientes con
         ese `solicitud_id` → **después** de la transacción, si es de
         ausencia, `createBlock` (usa su propia conexión) → publica
         `agenda.pendientes`.
       - `rechazar` / `retirar`: cambian el estado y resuelven los
         pendientes. No tocan citas ya movidas.
       - `resumen`: usa `resumenDePropuesta`, que ya existe desde la T21.
       - Sustituye la `solicitudPendienteDe` provisional de la T21 para que
         calcule `puedoAprobar` y `puedoRetirar` de verdad.
    2. Rutas `src/app/api/agenda/solicitudes/[id]/route.ts` (GET, PATCH).
    3. En `horario-profesional.tsx`: activa «Retirar solicitud» (`PATCH`
       `retirar`, y recarga).
  - **Prueba**: `tests/unit/profesionales-solicitudes.test.ts` — aprobar con una cita aún afectada →
    `citas_sin_resolver` con su número; aprobar sin afectadas → aplica y resuelve
    pendientes; rechazar deja las franjas como estaban; retirar por otro
    doctor → `sin_permiso`; segunda aprobación → `ya_resuelta`.
  - **Hecho cuando**: tras rechazar, las horas vuelven a ofrecerse (lo
    comprueba `S4 rechazar deja el horario como estaba`, T82).

- [x] **T62** [C6] · Baja de un doctor: su solicitud y su cuenta. *Necesita: T53, T50*
  - **Entrega**, en 3 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T62a** · pasos 1 y 2 · `src/server/agenda/profesionales/solicitudes.ts`, `src/server/agenda/profesionales/profesionales.ts`, `tests/unit/profesionales-catalogo-api.test.ts` · prueba: desactivar retira su solicitud abierta y resuelve su pendiente · commit `feat(075): al desactivar un profesional se retira su solicitud`
    - [x] **T62b** · paso 3 · `src/server/equipo/baja-miembro.ts` · prueba: sin prueba unitaria (ver la Prueba: `bajas-sedes-equipo.test.ts` sustituye el módulo); la cubre `C6 la cuenta se da de baja en Equipo` de la sección `baja`; `bajas-sedes-equipo.test.ts` sigue verde · commit `feat(075): retirar la cuenta de un profesional lo deja sin cuenta`
    - [x] **T62c** · paso 4 · `src/components/agenda/profesionales-client.tsx` · prueba: sección `baja` por API; «Sin cuenta» en la sección `ajustes` · commit `feat(075): la fila del profesional dice Sin cuenta`
  - **Qué hacer**
    1. En `solicitudes.ts`: saca de `retirarSolicitud` una función
       `cerrarSolicitudAbierta(tx, { organizationId, profesionalId, userId })`
       que, **dentro de la transacción que recibe**, pone en `retirada` la
       solicitud `pendiente` de ese profesional (`resuelta_por_user_id`,
       `resuelta_at`) y resuelve los `pendiente_agenda` con ese
       `solicitud_id`. Devuelve `true` si había una. `retirarSolicitud` pasa
       a usarla (su comprobación de permiso se queda donde está).
    2. En `profesionales.ts`, `editarProfesional`, rama `activo: false` (la
       transacción de la T09): llama a `cerrarSolicitudAbierta`. Si devolvió
       `true`, publica `agenda.pendientes` **después** de la transacción.
    3. `src/server/equipo/baja-miembro.ts`, `retirarMiembro`: justo antes
       del `tx.update(member).set({ retiradoAt: …` añade
       `await tx.update(schema.profesional).set({ memberId: null }).where(scoped(schema.profesional.organizationId, organizationId, eq(schema.profesional.memberId, memberId)));`.
       No mira la bandera: sin perfiles vinculados no cambia ninguna fila.
    4. `src/components/agenda/profesionales-client.tsx`: en la fila de un
       profesional **inactivo** que tiene `cuenta`, texto de ayuda: «Su
       cuenta ({cuenta.nombre}) ya no ve citas. Para que no pueda entrar, el
       propietario la desactiva en Ajustes → Equipo.», con enlace a
       `/settings/team`.
  - **Prueba**: en `tests/unit/profesionales-catalogo-api.test.ts` —
    desactivar a un profesional con una solicitud abierta la deja
    `retirada`. El punto 3 no lleva prueba unitaria: hoy ninguna ejecuta
    `retirarMiembro` de verdad (`tests/unit/bajas-sedes-equipo.test.ts`
    sustituye el módulo entero). Lo comprueba `C6 la cuenta se da de baja en Equipo` (T83).
  - **Hecho cuando**: la cuenta de un doctor desactivado entra y «Mis citas»
    muestra el aviso de cuenta sin vincular (T51).

- [x] **T54** [S5–S7] · Pendientes: avisar y citas sin doctor. *Necesita: T20, T42*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T54a** · pasos 1 y 2 · `src/server/agenda/profesionales/pendientes.ts`, `tests/unit/profesionales-pendientes.test.ts` · prueba: `avisarDesdePendiente` solo con `avisar_cliente` abierto y visible; `avisoDisponible` falso si ya hay fila en `envio_cita` con esa clave · commit `feat(075): un aviso pendiente solo se ofrece una vez`
    - [x] **T54b** · pasos 3 y 4 · `src/server/agenda/profesionales/pendientes.ts`, `src/app/api/agenda/pendientes/[id]/route.ts`, `tests/unit/profesionales-pendientes.test.ts` · prueba: `avisar` → `enviado` resuelve; `no_enviado` deja abierto; `citasSinProfesional` y `citasDeInactivos` cuentan · commit `feat(075): avisar desde un pendiente y citas sin profesional`
  - **Qué hacer**, en `pendientes.ts`:
    1. `avisarDesdePendiente`: solo `avisar_cliente` abierto y visible para
       el actor. Llama a `avisarCambioDeCita` con el `aviso` y el
       `anteriorUtc` del `detalle`. Resultado con `estado: "enviado"` →
       resuelve el pendiente y devuelve `{ estado: "enviado", motivo: null }`.
       Cualquier otro `estado` (`omitido`, `fallido`, `ya_reclamado`…) → lo
       deja abierto y devuelve `{ estado: "no_enviado", motivo }`.
    2. `avisoDisponible` en `listarPendientes`: `true` solo si
       `disponibilidadDeAvisos` dice que ese tipo está disponible **y** no
       existe ya un envío para esa cita, ese tipo y ese horario. Un envío
       solo se intenta una vez por clave (`reclamarEnvio` en
       `src/server/recordatorios/envio.ts`, acción `"enviar"`, hace
       `INSERT … ON CONFLICT DO NOTHING`): si ya hubo un intento, un segundo
       siempre responde `ya_reclamado`, así que el botón no debe ofrecerse.
       Consulta `envio_cita` con las mismas columnas de esa clave. (Una
       consulta por pendiente está bien: son pocos; limita la lista a 100.)
    3. `citasSinProfesional`: con `modoProfesional` y `agenda.operar`,
       cuenta las citas futuras `agendada`, `session`, no de prueba, sin `profesional_id`, en las sedes del actor. Súmalo en `contarPendientes`.
       `citasDeInactivos`: con `agenda.operar` (con el modo encendido o
       apagado), las mismas condiciones pero con `profesional_id` de un
       profesional con `activo = false` (`innerJoin` a `profesional`).
       Súmalo también.
    4. La ruta `PATCH …/pendientes/{id}` acepta `"avisar"`.
  - **Prueba**: en `tests/unit/profesionales-pendientes.test.ts` — avisar
    con resultado `enviado` resuelve; con `omitido` no, y responde
    `no_enviado`; un pendiente con un envío previo tiene
    `avisoDisponible: false`; avisar un `cambio_aplicado` → 422; `citasSinProfesional` y
    `citasDeInactivos` son 0 para un operador; una cita futura de un
    profesional inactivo cuenta 1 para el propietario.
  - **Hecho cuando**: avisar dos veces el mismo pendiente no envía dos
    mensajes (la segunda responde 404: ya está resuelto).

- [x] **T55** [S5, S7] · Pendientes en pantalla y contador en el menú. *Necesita: T54, T45*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T55a** · paso 1 · `src/components/agenda/pendientes-panel.tsx` · prueba: sección `pendientes`: `S7 un aviso pendiente tiene sus tres botones`, `S5 Entendido resuelve un cambio aplicado` · commit `feat(075): panel de pendientes`
    - [x] **T55b** · pasos 2 y 3 · `src/lib/nav.ts`, `src/components/app-nav.tsx`, `tests/unit/nav.test.ts` · prueba: `nav.test.ts`: la entrada lleva contador; sección `pendientes`: `S5 el contador sube sin recargar` · commit `feat(075): contador de pendientes en el menú`
  - **Qué hacer**
    1. `src/components/agenda/pendientes-panel.tsx`: carga
       `GET /api/agenda/pendientes`; se vuelve a cargar con el evento
       `agenda.pendientes` (`useEvents`). Sigue el mockup I:
       - `solicitud_cambio`: «{resumen}» · «{n} citas afectadas» · botón
         «Resolver» (abre la T56).
       - `avisar_cliente`: «{resumen}» · botones «Enviar aviso por WhatsApp»
         (solo con `avisoDisponible`; si no, el texto «Sin plantilla
         aprobada»), «Abrir chat» (solo con `conversationId`; enlace a
         `/inbox?conversation={conversationId}`, como el resto de la app) y
         «Ya le avisé» (`resolver`).
       - `cambio_aplicado`: «{resumen}» · «Entendido» (`resolver`).
       - Si `citasSinProfesional > 0`: fila fija arriba «{n} citas sin
         {profesional}» · «Ver», que cierra el panel y pone la vista Lista
         con el filtro «Sin {profesional}» de la T45.
       - Si `citasDeInactivos > 0`: otra fila fija «{n} citas de
         {profesionales} que ya no atienden» · «Ver», igual con el filtro
         «Ya no atienden». Debajo: «Pásalas a otro {profesional} o
         cancélalas.».
       - Vacío: «Nada pendiente.».
    2. `calendar-toolbar.tsx`: botón «Pendientes» con el número (oculto si
       es 0 y no hay nada). Abre el panel como `<dialog>` nativo (ejemplos:
       `src/components/inbox/mover-sede.tsx`, `agendar-hilo.tsx`; el
       `booking-drawer` no sirve de modelo: es un `<aside role="dialog">`).
    3. Menú: en `src/lib/nav.ts`, `NavItem` gana
       `contador?: "pendientes"`; ponlo en la entrada «Citas» cuando
       `profesionales` está encendida (nueva opción de `appNavGroups`). En
       `src/components/app-nav.tsx`, pinta ese contador con el mismo estilo
       que el de no leídos, que se dibuja en **dos** sitios del archivo
       (menú ancho y menú compacto): los dos. Pide
       `GET /api/agenda/pendientes/cuenta` al montar y con cada evento
       `agenda.pendientes`.
  - **Prueba**: en `tests/unit/nav.test.ts` — «Citas» lleva
    `contador: "pendientes"` solo con la opción; nunca para el rol
    `profesional`.
  - **Hecho cuando**: el número baja solo al resolver, en otra pestaña.

- [x] **T56** [S4] · Resolver una solicitud (pantalla). *Necesita: T53, T46, T55*
  - **Entrega**, en 2 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T56a** · pasos 1 y 2 · `src/components/agenda/resolver-solicitud.tsx` · prueba: sección `pendientes`: `S4 Resolver abre la solicitud con sus citas`, `S4 sin nadie libre Pasar a otro doctor está apagado` · commit `feat(075): resolver una solicitud, las citas afectadas`
    - [x] **T56b** · pasos 3 y 4 · `src/components/agenda/resolver-solicitud.tsx` · prueba: sección `pendientes`: `S4 Aprobar cambio está apagado hasta resolver todas`, `S4 resolver las dos enciende Aprobar` · commit `feat(075): aprobar o rechazar una solicitud`
  - **Qué hacer**: `src/components/agenda/resolver-solicitud.tsx`, mockup F.
    Props `{ solicitudId, onCerrar }`. Carga
    `GET /api/agenda/solicitudes/{id}`.
    1. Cabecera: «{Profesional} pide: {resumen}» y quién y cuándo.
    2. Una tarjeta por cita afectada: cliente, servicio, hora. Dentro:
       - «Qué hacer»: «Mover» (abre `selector-horario` como en la T46),
         «Pasar a otro {profesional} a la misma hora» (lista de
         `GET /api/bookings/{id}/opciones`; deshabilitado con «nadie puede»
         si está vacía) o «Cancelar».
       - «Cómo se avisa»: las tres opciones de la T46, con la misma
         preselección (`avisoDeEntrada`; recibe `avisosAutomaticos` por prop
         desde `bookings-client.tsx`).
       - Botón «Aplicar» → el `PATCH` de esa cita → la tarjeta pasa a
         «Resuelta» y se vuelve a pedir la solicitud (la cita ya no está en
         `afectadas`).
    3. Pie: «Aprobar cambio» (deshabilitado mientras `afectadas.length > 0`,
       con el texto «Faltan {n} citas»), «Rechazar» (pide confirmación:
       «El horario queda como estaba. Las citas ya movidas no se
       deshacen.»).
    4. Sin `puedoAprobar`: solo lectura, con «Lo resuelve quien supervisa
       la sede.».
  - **Prueba**: La cubren los guiones (ver la entrega).
  - **Hecho cuando**: aprobar cierra el diálogo y el pendiente desaparece.

- [x] **T82** · Guion de gestión: sección `solicitud`. *Necesita: T76, T53, T62*
  - **Entrega** · archivos: `scripts/e2e-profesionales-gestion.mjs` · commit `test(075): guion E2E de una solicitud de principio a fin`
  - **Qué hacer**: la sección `solicitud` (14 filas). La cuenta `ruiz` se
    vincula con `PATCH /api/agenda/profesionales/{Ruiz} { memberId }`.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q10.

- [x] **T83** · Guion de gestión: secciones `pendientes` y `baja`. *Necesita: T82, T54*
  - **Entrega** · archivos: `scripts/e2e-profesionales-gestion.mjs` · commit `test(075): guion E2E de pendientes y la baja de un doctor`
  - **Qué hacer**: `pendientes` (6 filas) y `baja` (10 filas). La cuenta
    de Pérez se retira en la sección, y una cuenta retirada no vuelve: su
    correo da `409` al crearla otra vez y ya no puede iniciar sesión
    (`src/lib/auth/index.ts` descarta la membresía retirada). Por eso su
    correo lleva la corrida: `perez075-${CORRIDA}@prueba.test`, nueva en
    cada corrida.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q10.

- [x] **T84** · Guion de pantallas: sección `pendientes`. *Necesita: T81, T55, T56*
  - **Entrega** · archivos: `scripts/e2e-profesionales-pantallas.mjs` · commit `test(075): guion E2E de Pendientes y resolver una solicitud`
  - **Qué hacer**: la sección `pendientes` (11 filas).
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q10.

- [x] **T85** · El guion de pantallas completo cabe en una corrida. *Necesita: T84*
  - **Entrega** · archivos: `scripts/e2e-profesionales-pantallas.mjs` · commit `test(075): el guion de pantallas corre entero dos veces`
  - **Qué hacer**: corre el guion entero dos veces seguidas en tu copia con
    la app (como Q10, pasos 4–6). Si la segunda corrida falla por estado que
    dejó la primera (un doctor de relleno, una plantilla, un pendiente), el
    arreglo va en la sección que lo dejó (regla 3 de e2e.md), no en una
    espera más larga.
  - **Prueba**: dos corridas `exit=0 fallos=0`.

- [x] **Q10** · Solicitudes, pendientes y avisos — hito H7. *Necesita: T53–T56, T62, T82–T85*
  1. `sh scratch/commits-075.sh T53 T54 T55 T56 T62 T82 T83 T84 T85` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/profesionales-solicitudes.test.ts tests/unit/profesionales-pendientes.test.ts tests/unit/profesionales-catalogo-api.test.ts tests/unit/bajas-sedes-equipo.test.ts tests/unit/nav.test.ts`
     → `5 passed` en archivos.
  4. `sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q10.log` → `health=200`.
  5. `sh scratch/correr-075.sh e2e-profesionales-gestion q10-gestion` → dos veces `exit=0 fallos=0`.
  6. `sh scratch/parar-075.sh` → `0`; `sh scratch/pantallas-075.sh q10-pantallas` → dos veces `exit=0 fallos=0` (el ayudante reinicia la app entre corridas).
  7. `sh scratch/parar-075.sh` → `0`.

---

## Fase 10 · Bandera apagada, guion en prosa y documentación — hito H8

> **Unión de la 075 y la 076 (22 de diciembre de 2026).** Rama
> `integracion-075-076`: la 076 se fusionó sobre la 075. Siete conflictos
> (CHANGELOG, CLAUDE.md, package.json, specs/README, `ids.ts` y el journal y
> la instantánea de Drizzle), todos «las dos cosas». La migración de la 076
> pasó a ser la **0048** (`drizzle-kit generate` dio las mismas sentencias;
> se conservó el orden a mano: índices únicos antes de las claves
> compuestas). Las ocho rutas del banco de imágenes ya respondían 403 a la
> cuenta del profesional (las cierra `agente.conocimiento.editar`) y
> quedaron clasificadas en `scripts/lib/profesionales-rutas.mjs`. El guion
> de migración de la 075 aplicaba «todas menos la suya» antes de migrar: con
> la 0048 detrás, Drizzle se saltaba la 0047; ahora aplica solo las
> anteriores. **Corrida del orquestador sobre la unión**: gate en los tres
> estados, 256 archivos y 4.098 pruebas, `pnpm build` en 0; migración 14/14
> dos veces, y una base que parte de la 0046 con citas recibe la 0047 y la
> 0048 (49 migraciones, las dos restricciones de cruce y las tres tablas de
> imágenes); 075: API 94/94, cerebro 28/28, cuenta 40/40, gestión 75/75,
> bandera apagada 79/79, interruptor apagado 72/72, dos veces cada uno;
> pantallas 103/103 en una corrida y 101/103 en la otra (las dos filas del
> doctor que cayeron coinciden con un reinicio de `next dev`; la sección
> `doctor` sola, 14/14 dos veces); 076: banco 89/89 y pantalla 40/40 dos
> veces, imágenes 46/46, arrastrar 32/32, etapa 31/31, Meta lenta 15/15,
> conocimiento 37/37, y banco 89/89 y pantalla 40/40 con
> `PROFESIONALES=off`; ni un 500; regresión igual que la línea base.
> **Nea**: el trabajo de los dos encargos está en `main` del fork (PRs
> [#3](https://github.com/sramzz/nea-agent/pull/3),
> [#4](https://github.com/sramzz/nea-agent/pull/4) y
> [#5](https://github.com/sramzz/nea-agent/pull/5)), publicado como
> `ghcr.io/sramzz/nea-agent:2.1.0-fork.4` y fijado por digest en
> `integraciones/nea/Dockerfile`. La espera de Nea al pedir imágenes es de
> 140 s por turno (su turno se corta a los 240 s), no «al menos cuatro
> minutos».

> **Construido el 21 de diciembre (T86, T87, T60). Hito H8 cerrado (Q11).**
>
> - **`scripts/e2e-profesionales-sin-bandera.mjs`** tiene dos modos:
>   `MODO=bandera` (por defecto; app con `PROFESIONALES=off`; 79 filas) y
>   `MODO=interruptor` (bandera encendida, interruptor apagado; 71 filas;
>   lo apaga al empezar y lo deja como estaba). La lista de rutas nuevas
>   **sale del disco**: una ruta nueva sin la guarda de la bandera pone la
>   fila en rojo. Se corre justo después de `gestion`, sobre su base.
> - **Con la bandera apagada nada cambia**, salvo lo aditivo que el
>   contrato § 0 enumera: las cinco llaves neutras de las citas, tres
>   llaves en `GET /api/calendar/settings`, `features.profesionales` en
>   `/api/health`, dirección y enlace de la sede editables, y el mínimo
>   de «Duración de la cita (min)», que baja de 10 a 5.
> - **Con la bandera encendida y el interruptor apagado NO es exactamente
>   lo de hoy** (lo encontró este guion; el contrato § 0 ya lo dice):
>   (1) **el supervisor mueve y cancela las citas de sus sedes sin tomar
>   el chat** y `puedoGestionar` es `true` para propietario y supervisor:
>   el permiso A6 depende de la bandera, no del interruptor; (2)
>   `availability.opciones` trae `modoProfesional: false, servicios: [],
>   profesionales: []`; (3) los ajustes de recordatorios traen las dos
>   llaves de la cuarta plantilla. **Decisión pendiente del dueño**: la
>   spec decía que A6 valía «con la bandera apagada también»; en la fase 6
>   se construyó atado a la bandera (`7c4dcd8`) para que una instancia
>   sin la bandera no cambie en nada. Se dejó así y se documentó; atarlo
>   al interruptor es un cambio pequeño en `src/server/agenda/acceso.ts`.
>   **Decidido por el dueño el 26 de diciembre de 2026: se queda así**
>   (el supervisor conserva el permiso con el interruptor apagado).
> - **Lo que la lista decía y el código no** (manda el código; corregido
>   en e2e.md, el contrato y la guía): la fila A6 con la bandera apagada
>   es un 403 con el texto de hoy, no un 200; el CHANGELOG no dice que el
>   supervisor opere sin la bandera; el orden de carga real es sedes →
>   consultorios → doctores (con sus especialidades, que se crean en el
>   formulario del doctor) → tipos de cita → horarios → plantillas →
>   interruptor; el vocabulario por defecto es «General» (Profesional /
>   Sala / Servicio) y el de clínica es un preajuste; la regla se llama
>   «Seguir el orden de la lista»; cuatro etiquetas de la tabla de
>   trazabilidad cambiaron de nombre.
> - **Tres filas en vivo que faltaban** (sección `pendientes`, ahora 103
>   filas el guion de pantallas): el supervisor que no puede aprobar ve la
>   solicitud en solo lectura; el supervisor retira una solicitud desde el
>   editor; «Ya le avisé» sobre un pendiente que otro resolvió.
> - **Documentos**: `docs/agenda-profesionales.md` (guía para quien opera,
>   con los textos de pantalla sacados del código y el supuesto de un
>   contenedor por negocio), `tests/e2e/us-profesionales.md`, CHANGELOG,
>   README, CLAUDE.md, AGENTS.md, y las enmiendas a las specs 068 y 070.
> - **Corrida del orquestador (Q11)**: las 87 tareas tienen su commit;
>   gate en los tres estados de las banderas, 237 archivos y 3.846
>   pruebas, `pnpm build` en 0; migración 14/14; API 92/92, cerebro 28/28,
>   cuenta 36/36, pantallas 103/103, gestión 74/74, bandera apagada 79/79
>   e interruptor apagado 71/71, dos veces cada uno, sin `FAIL` ni `SKIP`
>   y sin un solo 500; trazabilidad 55 criterios, 0 faltas; regresión
>   igual que la línea base; sin conflictos con `codex/coolify-deploy` y
>   la 0047 es la última migración.
>
> **Revisión final independiente (21 de diciembre), después de H8.** Un
> revisor que no construyó nada leyó el código, atacó la app en vivo y
> rompió 58 líneas a propósito, una a la vez, contra toda la suite.
>
> - **Nada que bloquee el piloto.** En vivo: diez reservas a la vez nunca
>   se cruzaron, un id de otra organización siempre dio 404 o 422, y la
>   cuenta del doctor no llegó a nada que no fuera suyo.
> - **Diez correcciones, un commit cada una** (`3fd4fd2` … `ac3e377`):
>   R01 teléfonos con separadores o dentro del nombre ya no le llegan al
>   doctor; R02 el doctor no reabre una cita cancelada (409
>   `estado_incompatible`); R03 con el interruptor apagado, la ausencia de
>   un doctor no le quita horas a la agenda de siempre; R04 una fecha
>   fuera de 2000–2100 es 422; R05 un byte nulo es 422 `invalid_body` en
>   toda ruta con sesión y en `/api/bot/*` (cierra también el caso viejo
>   de `conversationId`); R06 una franja con `servicioIds: []` es 422;
>   R07 los inicios se alinean por la hora de pared (el día del cambio de
>   hora ya no pierde un hueco; Bogotá no cambiaba); R08 el doctor no ve
>   la cuenta vinculada de los demás; R09 el segundo cambio de profesional
>   a la misma hora dice por qué no sale el aviso, y reasignar no pisa una
>   cancelación (`status = 'agendada'` y la organización en el `UPDATE`);
>   R10 cada módulo tiene una prueba que se pone roja al quitarle el
>   `scoped()`, y otra lee las restricciones de la 0047.
> - **Límite conocido (R09)**: un envío por (cita, tipo, horario) no se
>   toca. Si una cita cambia de profesional dos veces a la misma hora, el
>   segundo aviso no sale solo: queda un pendiente para recepción con el
>   motivo verdadero.
> - **Decisión pendiente del dueño**: el supervisor puede mover una cita
>   a un doctor que solo atiende en una sede que no es suya, y deja de
>   verla. Se dejó así: un operador con el chat ya puede hacer lo mismo.
> - **Dos filas del guion de pantallas dependían del entorno** y se
>   corrigieron: «A3 Reprogramar ofrece primero al mismo doctor» fallaba
>   los lunes por la tarde (miraba solo el primer día que abre el panel);
>   «P1 las páginas de chats lo devuelven» caía si `next dev` se
>   reiniciaba justo ahí.
> - **Corrida del orquestador tras las correcciones**: gate en los tres
>   estados, 244 archivos y 3.947 pruebas, `pnpm build` en 0; migración
>   14/14; API 94/94, cerebro 28/28, cuenta 40/40, pantallas 103/103,
>   gestión 75/75, bandera apagada 79/79 e interruptor apagado 72/72, dos
>   veces cada uno, sin `FAIL` ni `SKIP` ni un 500; trazabilidad 55
>   criterios, 0 faltas; regresión igual que la línea base; sin conflictos
>   con `codex/coolify-deploy`.

- [x] **T60** [P] · Documentación. *Necesita: Q10*
  - **Entrega**, en 3 commits (los «pasos» son los de **Qué hacer**):
    - [x] **T60a** · pasos 1 y 3 · `CLAUDE.md`, `AGENTS.md`, `README.md` · prueba: `grep -c "agenda/profesionales" CLAUDE.md AGENTS.md` → ≥ 1 cada uno; `grep -c PROFESIONALES README.md` → ≥ 1 · commit `docs(075): mapa del código y README`
    - [x] **T60b** · pasos 2 y 4 · `docs/agenda-profesionales.md`, `CHANGELOG.md` · prueba: `test -f docs/agenda-profesionales.md`; `grep -c btree_gist docs/agenda-profesionales.md` → ≥ 1; la entrada va bajo «## Sin publicar» → «### Nuevo» · commit `docs(075): guía de la agenda por profesional y changelog`
    - [x] **T60c** · pasos 5–7 · `specs/068-…/spec.md`, `specs/070-recordatorios-de-cita/spec.md`, `specs/README.md` · prueba: `grep -c 075 <los tres>` → ≥ 1 cada uno · commit `docs(075): enmiendas a 068 y 070 y estado en el índice`
  - **Qué hacer**
    1. `CLAUDE.md`, tabla «Quieres cambiar… | Toca…»: una fila «Doctores,
       consultorios y tipos de cita (agenda por profesional)» →
       `src/server/agenda/profesionales/` — tras las banderas `AGENDA` +
       `PROFESIONALES`. `AGENTS.md`: su mapa es una tabla **por carpeta**
       (mira la fila de `recordatorios/`): añade la de
       `agenda/profesionales/` con ese estilo, y `profesionales` a la lista
       de `features` de `/api/health` que el archivo documenta.
    2. `docs/agenda-profesionales.md` (nuevo): guía para quien opera — qué
       es cada cosa, en qué orden se carga, qué exige el interruptor, cómo
       se resuelve una solicitud, qué ve el doctor, qué hacer si la base no
       admite `btree_gist` (el bloque SQL del data-model § 4 con un usuario
       administrador).
    3. `README.md`: no tiene una lista de módulos opcionales; añade un
       párrafo en la sección donde se explica la agenda (`AGENDA`), con la
       bandera nueva y el enlace a la guía.
    4. `CHANGELOG.md`: entrada con lo que cambia para una instancia que
       **no** enciende la bandera (nada, salvo: el supervisor opera las
       citas de sus sedes; las sedes tienen dirección y enlace; el mínimo
       de «cada cuánto» baja a 5).
    5. `specs/068-…/spec.md`: nota de enmienda al final, con enlace a la
       075 (busca la carpeta con `ls specs | grep 068`).
    6. `specs/070-recordatorios-de-cita/spec.md`: nota de enmienda (agenda
       por profesional; cuarta plantilla; orden de «Ubicación»).
    7. `specs/README.md`: en la fila de la 075, cambia «Diseño, sin
       implementar.» por el estado real.
  - **Prueba**: los comandos de la entrega, y
    `grep -o "](\.\?\.\?/[^)#]*" docs/agenda-profesionales.md | cut -c3- | while read f; do test -e "docs/$f" || echo "roto: $f"; done`
    → nada.
  - **Hecho cuando**: alguien que no estuvo en el proyecto puede configurar
    una clínica leyendo solo `docs/agenda-profesionales.md`.

- [x] **T86** · Guion `e2e-profesionales-sin-bandera.mjs`. *Necesita: T65, T85*
  - **Entrega** · archivos: `scripts/e2e-profesionales-sin-bandera.mjs`, `package.json` · commit `test(075): guion E2E con la bandera apagada`
  - **Qué hacer**: [e2e.md § 4.7](e2e.md#47-scriptse2e-profesionales-sin-banderamjs--la-bandera-apagada),
    11 filas. La guardia exige `features.profesionales === false` y
    `features.agenda === true`. Las cuentas (`supervisor`, `ruiz`) y una
    cita las crea la corrida anterior con la bandera encendida: si no
    existen, el guion falla con «corre antes e2e-profesionales-gestion».
    `package.json`:
    `"test:e2e:profesionales-sin-bandera": "node --env-file=.env scripts/e2e-profesionales-sin-bandera.mjs"`.
  - **Prueba**: `node --check` y `pnpm lint`; lo corre Q11.

- [x] **T87** · Guion en prosa. *Necesita: T86*
  - **Entrega** · archivos: `tests/e2e/us-profesionales.md` · commit `docs(075): guion E2E en prosa de la agenda por profesional`
  - **Qué hacer**: como `tests/e2e/us-recordatorios.md`: una sección por
    guion con su comando, qué prepara, qué base pide y la lista de sus
    secciones con un enlace a [e2e.md](../../specs/075-agenda-por-profesional/e2e.md).
    Sin repetir las tablas.
  - **Prueba**: `grep -c "e2e-profesionales" tests/e2e/us-profesionales.md` → ≥ 7.

- [x] **Q11** · Definición de Hecho — hito H8. *Necesita: T60, T86, T87, Q10*
  1. `sh scratch/commits-075.sh T60 T86 T87` → nada. Y, entera,
     `sh scratch/commits-075.sh T01 T02 T03 T04 T05 T06 T07 T08 T09 T10 T11 T12 T13 T14 T15 T16 T17 T18 T19 T20 T21 T22 T23 T24 T25 T26 T27 T28 T29 T30 T31 T32 T33 T34 T35 T36 T37 T38 T39 T40 T41 T42 T43 T44 T45 T46 T47 T48 T49 T50 T51 T52 T53 T54 T55 T56 T60 T61 T62 T63 T64 T65 T66 T67 T68 T69 T70 T71 T72 T73 T74 T75 T76 T77 T78 T79 T80 T81 T82 T83 T84 T85 T86 T87`
     → nada.
  2. Gate tres veces, con la app parada:
     ```bash
     for v in "" "AGENDA=on" "AGENDA=on PROFESIONALES=on"; do
       env $v sh -c 'pnpm typecheck && pnpm lint && pnpm build && pnpm test' > scratch/q11-gate.log 2>&1; echo "[$v] exit=$?"
     done
     ```
     → tres `exit=0`.
  3. **Todos los guiones, base nueva, dos corridas cada uno** (en este
     orden: el de la bandera apagada usa lo que dejó `gestion`):
     ```bash
     sh scratch/base-075.sh vocero_075_migracion vacia > /dev/null
     DATABASE_URL=$(sh scratch/url-075.sh vocero_075_migracion) node scripts/e2e-profesionales-migracion.mjs > scratch/q11-migracion-1.log 2>&1; echo "migracion exit=$?"
     # Cada guion, sobre su base nueva y con la app recién arrancada
     # (`next dev` no aguanta todos seguidos).
     for G in e2e-profesionales e2e-profesionales-cerebro e2e-profesionales-cuenta; do
       sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q11-${G#e2e-}.log
       sh scratch/correr-075.sh $G q11-${G#e2e-}
       sh scratch/parar-075.sh; sleep 2
     done
     sh scratch/base-075.sh > /dev/null && sh scratch/pantallas-075.sh q11-profesionales-pantallas
     # Gestión y, sobre SU base (usa la cita y las cuentas que deja), la
     # bandera apagada y luego el interruptor apagado.
     sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q11-profesionales-gestion.log
     sh scratch/correr-075.sh e2e-profesionales-gestion q11-profesionales-gestion
     sh scratch/parar-075.sh; sleep 2
     sh scratch/app-075.sh scratch/app-q11-sin.log vocero_075_e2e PROFESIONALES=off
     sh scratch/correr-075.sh e2e-profesionales-sin-bandera q11-sin-bandera
     sh scratch/parar-075.sh; sleep 2
     sh scratch/app-075.sh scratch/app-q11-int.log
     for n in 1 2; do MODO=interruptor node --env-file=.env.e2e-075 scripts/e2e-profesionales-sin-bandera.mjs > scratch/q11-interruptor-$n.log 2>&1; echo "q11-interruptor corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/q11-interruptor-$n.log)"; done
     sh scratch/parar-075.sh
     ```
     (para el modo `interruptor`, exporta antes
     `PLAYWRIGHT_CHROMIUM_EXECUTABLE` como hace `correr-075.sh`.)
     → `migracion exit=0` y catorce líneas
     `exit=0 fallos=0`.
  4. `grep -h "  FAIL\|  SKIP" scratch/q11-*.log` → nada.
  5. **Trazabilidad.** Crea `scratch/trazabilidad-075.mjs`:
     ```js
     // Comprueba la tabla «Trazabilidad» de tasks.md contra las pruebas y los logs de Q11.
     import { readFileSync, readdirSync } from "node:fs";
     const md = readFileSync("specs/075-agenda-por-profesional/tasks.md", "utf8");
     const tabla = md.split("\n## Trazabilidad")[1].split("\n## ")[0];
     const pruebas = readdirSync("tests/unit").filter((f) => f.endsWith(".test.ts"))
       .map((f) => readFileSync(`tests/unit/${f}`, "utf8")).join("\n");
     const logs = readdirSync("scratch").filter((f) => /^q11-.*\.log$/.test(f))
       .map((f) => readFileSync(`scratch/${f}`, "utf8")).join("\n");
     let filas = 0, faltas = 0;
     for (const fila of tabla.split("\n").filter((l) => /^\| [A-Z]+\d+ \|/.test(l) && l.split("|").length === 6)) {
       filas++;
       const [, id, uni, e2e] = fila.split("|").map((c) => c.trim());
       const casos = [...uni.matchAll(/`(075 [^`]+)`/g)].map((m) => m[1]);
       const etiquetas = [...e2e.matchAll(/`([A-Z]+\d+ [^`]+)`/g)].map((m) => m[1]);
       for (const c of casos) if (!pruebas.includes(c)) { faltas++; console.log(`falta caso: ${id} — ${c}`); }
       for (const e of etiquetas) if (!logs.includes(`  OK  ${e}`)) { faltas++; console.log(`falta etiqueta: ${id} — ${e}`); }
       if (!casos.length && !etiquetas.length) { faltas++; console.log(`sin prueba: ${id}`); }
     }
     console.log(`${filas} criterios, ${faltas} faltas`);
     process.exit(faltas ? 1 : 0);
     ```
     `node scratch/trazabilidad-075.mjs; echo "exit=$?"` →
     `55 criterios, 0 faltas` y `exit=0`.
  6. **Regresión**: `sh scratch/regresion-075.sh q11`, y
     `for G in calendario citas-meet recordatorios bajas selftest; do diff -q scratch/q01-$G.fallos scratch/q11-$G.fallos > /dev/null && echo "$G igual" || echo "$G DISTINTO"; done`
     → cinco `igual`.
  7. La rama está al día con `codex/coolify-deploy`:
     `git merge-tree --write-tree codex/coolify-deploy HEAD > /dev/null; echo "conflictos=$?"`
     → `conflictos=0`. `ls drizzle/*_agenda_por_profesional.sql` → **la
     última** migración de `drizzle/`
     (`ls drizzle/*.sql | tail -1` es la misma). Si la 076 entró antes, la
     075 regenera la suya con el número siguiente (T05 otra vez) y se
     repite esta Q.
  8. `sh scratch/parar-075.sh` → `0`. `git status --short` → vacío.

---

## Fase 11 · Salida a Oral 10 — hito H9

Cada paso que toca producción lo **confirma el dueño** antes de hacerse.

- [x] **O03** · Respaldo, despliegue con el interruptor apagado y restricciones. *Necesita: Q11, O01*
  1. Respaldo de la base de Oral 10 desde Coolify; anota la hora.
  2. Fusiona `075-agenda-por-profesional` en `codex/coolify-deploy` y haz
     push a los dos remotos (`vocero` y `origin`). Nunca con `--force`.
  3. En Coolify, añade `PROFESIONALES=on` (variable de ejecución) y
     despliega. `/api/health` → `features.profesionales: true`.
  4. En los logs del arranque, busca `075:` (el `WARNING` de la migración).
     En la base:
     `select conname from pg_constraint where conname like 'booking_%_sin_cruce_ex' order by 1;`
     → las dos. Si faltan: ejecuta el bloque `DO $$ … $$` de
     [data-model § 4](data-model.md#4-lo-que-se-añade-a-mano-al-final-de-la-migración)
     con el usuario administrador de la base y repite la consulta.
  - **Evidencia**: hora del respaldo, commit desplegado, salida de `health` y
    las dos filas.
  - **Hecho (2026-12-22)**, junto con la 076: respaldo de la base 19:17:23 UTC
    y de los archivos 19:17:39 UTC (uno tras otro); `codex/coolify-deploy` en
    `ccf9bc8` en los dos remotos; `PROFESIONALES=on` en Coolify; despliegue
    `iauyplzepcpl7uidocltxvue` terminado. `/api/health` →
    `{"ok":true,"version":"2.7.0","commit":"ccf9bc8","features":{"agenda":true,"profesionales":true,…,"media":"bucket"}}`.
    Las restricciones: sin acceso a logs ni a la base, se comprobaron por la
    app (ver O01): `requisitos` solo pedía doctor, sala y servicio por defecto.

- [ ] **O04** · Cargar la clínica y la plantilla «misma hora, otro doctor». *Necesita: O03*
  Datos que **da la clínica** (pídelos antes): doctores con sus
  especialidades y el orden en que se ofrecen; el horario semanal de cada
  uno; los tipos de cita con su duración y cuáles puede agendar el agente;
  los minutos de limpieza; cada cuánto empiezan las citas; dirección y
  enlace de Maps de la sede.
  1. Ajustes → Agenda → Palabras: «Clínica». Sedes: dirección y enlace.
  2. Especialidades, doctores, 2 consultorios, tipos de cita (uno «por
     defecto»: la valoración). Horario de cada doctor; revisa el aviso
     «fuera del horario».
  3. Cuentas de rol Profesional para los doctores que la quieran, y
     vincúlalas. **No** enciendas el interruptor todavía.
  4. Ajustes → Agenda → recordatorios: crea la plantilla sugerida
     `cita_cambio_profesional` y envíala a Meta. Cuando Meta la apruebe,
     «Actualizar estado». Mientras tanto, ese aviso va a recepción.
  - **Evidencia**: el estado de la plantilla y la salida de
    `GET /api/calendar/settings` → `profesionales.requisitos` vacío.
  - **A medias (2026-12-22): datos DE PRUEBA, no los de la clínica.** Por la
    API, con sesión de dueño: palabras «Clínica»; especialidades Odontología
    general, Endodoncia, Diseño de sonrisa y Ortodoncia; «Dra. Prueba Ruiz»
    (orden 1; L–V 09–12 y 14–18), «Dr. Prueba Gómez» (orden 2; L, X, V 09–13;
    M, J 14–18) y «Dra. Prueba Pérez» (orden 3; M 09–12, S 09–13);
    Consultorio 1 y 2; Valoración 30 min (por defecto), Diseño de sonrisa 60,
    Ortodoncia 60 y Endodoncia 90 (solo recepción). `requisitos` → `[]`.
    **Después, el mismo día**: el dueño cargó la dirección y el enlace de
    Maps de la sede (leídos de vuelta por la API). Con su aprobación se creó
    `cita_cambio_profesional` (es, UTILITY, el texto sugerido) y se envió a
    Meta: **aprobada**; quedó puesta en el aviso «cambio de doctor» con
    nombre, hora, fecha y profesional. «Avisos automáticos» sigue apagado: el
    aviso sale con el botón de reasignar. Se desplegó `dd7f6a2` (solo
    documentos) tras otro respaldo (21:34 y 21:35 UTC); `/api/health` 200.
    **Falta**: los datos reales de la clínica y las cuentas de los doctores.
    **Antes de salir en vivo: desactivar o borrar a los tres «Prueba».**

- [x] **O05** · Nea al día, encender y probar en vivo. *Necesita: O02, O04*
  1. Cuando el proyecto Nea publique la imagen, cambia la etiqueta en
     `integraciones/nea/Dockerfile` (un commit propio) y despliega. Si el
     perfil del agente de Oral 10 nombra doctores a mano, quítalo: ahora
     llegan del CRM.
  2. En una hora de poco movimiento, enciende «Agendar por doctor».
  3. Por WhatsApp real, desde un número de prueba: pide una cita → el agente
     ofrece horas y dice con quién → confirma → el mensaje trae la sede, la
     dirección y el enlace. Pide un doctor por su nombre. Pide un
     tratamiento que solo agenda recepción → el agente pasa el chat.
  4. En Citas, la cita está en la columna de su doctor, con consultorio.
     Reasígnala con aviso por el CRM (si la plantilla ya está aprobada) y
     cancélala.
  5. **Vuelta atrás**, si algo falla: apaga el interruptor. Las citas
     creadas conservan su doctor; la agenda vuelve a la de siempre. No hace
     falta redesplegar.
  - **Evidencia**: etiqueta de Nea desplegada, capturas del chat y de Citas.
  - **Pasos 1 y 2 hechos (2026-12-22)**: `GET /api/agent/brain-status` →
    cerebro `2.1.0-fork.4`, commit `ae2677c`, alcanzable, despacho activo.
    «Agendar por doctor» encendido (regla «orden», avisos automáticos
    apagados). Con él encendido, `GET /api/calendar/availability` del 23 al
    30 de diciembre da lo que dice el horario de prueba: Valoración 137
    horas, sin ninguna entre 12:30 y 14:00; Ortodoncia solo con Pérez;
    Endodoncia solo con Gómez; `profesionalId` de Gómez → `preferido` con
    motivo `pedido`. **Faltan los pasos 3 y 4: la prueba por WhatsApp, del dueño.**
  - **Pasos 3 y 4 hechos (25 de diciembre de 2026)**: el dueño hizo la prueba
    desde su número y el hilo y la cita se leyeron después por la API, con
    sesión de dueño. Pidió una valoración para el lunes en la mañana → tres
    horas, cada una con su doctor (la de las 11:40 con Gómez: a Ruiz ya no le
    cabe antes de las 12:00) → eligió las 10:00 con Ruiz → confirmación con
    doctor, sede, dirección y enlace de Maps. Preguntó por Gómez el martes →
    solo horas de la tarde y solo con él. Pidió una endodoncia → el agente no
    agendó y pasó el chat (`handoffReason: modelo`). En Citas: Valoración,
    lunes 28 a las 10:00, Consultorio 1, origen `ai`. Reasignada a Gómez con
    aviso → la plantilla `cita_cambio_profesional` llegó y figura leída;
    cancelada → `cita_cancelada`, leída. Pendientes: 0. Todos los mensajes
    del hilo sin error. El hilo quedó en manos de una persona (en cola).

> **Aprobada por el dueño el 25 de diciembre de 2026**, tras la prueba en
> vivo de la O05. Lo que sigue: empleados de la clínica la prueban con
> usuarios de prueba; los datos de prueba se quedan hasta entonces (O04).

- [ ] **O06** · Cierre — hito H9. *Necesita: O05*
  1. Una semana después: revisa Pendientes (¿quedan avisos sin atender?),
     los logs (`23P01` inesperados, errores de `[075]`) y pregunta a
     recepción qué les estorba.
  2. Anota lo aprendido en `specs/075-agenda-por-profesional/seguimiento-oral-10.md`.
  - **Evidencia**: el archivo de seguimiento.

---

## Trazabilidad

Una fila por criterio: los 39 de la [spec](spec.md#historias-y-criterios),
las nueve [reglas y garantías](spec.md#reglas-y-garantías) (R1–R9, en su
orden) y los siete [anti-objetivos](spec.md#fuera-de-alcance) (AO1–AO7, en
su orden). Los guiones se abrevian sin `e2e-profesionales-` (`profesionales`
es `scripts/e2e-profesionales.mjs`). La Q11 comprueba **cada** caso y
**cada** etiqueta de esta tabla con `scratch/trazabilidad-075.mjs`.

Resumen: 55 criterios; 49 con prueba unitaria con nombre;
53 con comprobación E2E (288 etiquetas); ninguno sin las dos.

| Regla | Qué dice |
|---|---|
| R1 | El CRM decide, el agente pide |
| R2 | Doble garantía contra la doble reserva |
| R3 | Sin romper lo que hay |
| R4 | El interruptor exige lo mínimo |
| R5 | Sandbox |
| R6 | Multi-tenant |
| R7 | Privacidad del rol Profesional |
| R8 | Avisos (camino de la 070; un aviso fallido no deshace el cambio) |
| R9 | Zona horaria |
| AO1 | una hora ofrecida sin doctor o sin consultorio |
| AO2 | un doctor o un consultorio con dos citas cruzadas |
| AO3 | el agente agendando un tratamiento con un doctor que no lo hace |
| AO4 | una cita fuera del horario de su doctor sin que nadie lo sepa |
| AO5 | una cuenta de doctor que lee un chat o un teléfono |
| AO6 | una instancia sin doctores que deja de agendar al actualizar |
| AO7 | una cita de prueba que ocupa un consultorio real |

| Criterio | Prueba unitaria (archivo · caso) | Guion E2E (guion · etiqueta) | Tareas |
|---|---|---|---|
| C1 | `profesionales-catalogo-api.test.ts` · `075 C1 ?todos=1 es solo para quien configura` | `profesionales` · `C1 especialidades: crear la misma dos veces da 409 duplicada`<br>`profesionales` · `C1 la Dra. Ruiz tiene sus dos especialidades y no tiene cuenta`<br>`profesionales` · `C1 los profesionales salen en el orden de la clínica`<br>`profesionales` · `C1 el operador no escribe en el catálogo`<br>`profesionales` · `C1 el operador lee el catálogo`<br>`profesionales` · `C1 el operador no lee los inactivos`<br>`pantallas` · `C1 Ajustes → Doctores lista a los tres con sus especialidades`<br>`pantallas` · `C1 Agregar doctor crea uno`<br>`pantallas` · `C1 el diálogo se cierra con Esc y el foco vuelve al botón`<br>`pantallas` · `C1 el operador no ve las pantallas del catálogo`<br>`pantallas` · `C1 las tres pantallas caben en 390 px` | T09a, T66, T67 |
| C2 | `profesionales-salas-api.test.ts` · `075 C2 el supervisor crea salas solo en su sede` | `profesionales` · `C2 el Consultorio 1 usa la limpieza de la clínica`<br>`profesionales` · `C2 el L1 tiene su equipamiento y 5 min propios`<br>`profesionales` · `C2 el supervisor crea una sala en su sede`<br>`profesionales` · `C2 el supervisor no crea una sala en otra sede`<br>`pantallas` · `C2 Consultorios muestra equipamiento y limpieza`<br>`pantallas` · `C2 el supervisor ve solo los consultorios de su sede` | T10a, T66, T67 |
| C3 | `profesionales-servicios.test.ts` · `075 C3 marcar otro por defecto desmarca el anterior` | `profesionales` · `C3 hay exactamente un servicio por defecto y es Valoración`<br>`profesionales` · `C3 marcar otro por defecto quita el anterior`<br>`profesionales` · `C3 Endodoncia no la agenda el agente`<br>`profesionales` · `C3 el servicio por defecto no se desactiva`<br>`pantallas` · `C3 Tipos de cita marca el de por defecto y el solo personal` | T11b, T66, T70, T67 |
| C4 | `sedes-editar-api.test.ts` · `075 C4 el enlace de Maps debe empezar por https` | `profesionales` · `C4 Poblado guarda dirección y enlace de Maps`<br>`profesionales` · `C4 un enlace de Maps sin https se rechaza`<br>`gestion` · `C4 el recordatorio usa la dirección de la sede`<br>`pantallas` · `C4 Ajustes → Sedes edita la dirección` | T12a, T66, T76, T67 |
| C5 | `vocabulario.test.ts` · `075 C5 guardar el vocabulario conserva la apariencia` | `profesionales` · `C5 el vocabulario Clínica se guarda y se lee`<br>`profesionales` · `C5 una palabra de 31 letras se rechaza`<br>`profesionales` · `C5 el operador no cambia el vocabulario`<br>`pantallas` · `C5 con General el menú dice Profesionales, Salas y Servicios`<br>`pantallas` · `C5 con Clínica el menú dice Doctores, Consultorios y Tipos de cita`<br>`pantallas` · `C5 con palabras propias el menú las usa`<br>`pantallas` · `C5 se elige el vocabulario en Ajustes → Agenda` | T13a, T66, T67 |
| C6 | `profesionales-catalogo-api.test.ts` · `075 C6 desactivar con citas pide confirmar` | `profesionales` · `C6 desactivar a un doctor con citas pide confirmar`<br>`profesionales` · `C6 confirmar lo desactiva y la cita sigue agendada`<br>`profesionales` · `C6 activar lo devuelve`<br>`gestion` · `C6 desactivar avisa cuántas citas tiene`<br>`gestion` · `C6 confirmado ya no se le ofrece nada`<br>`gestion` · `C6 el cerebro ya no la lista`<br>`gestion` · `C6 pedirla por el cerebro responde profesional_no_apto`<br>`gestion` · `C6 su solicitud quedó retirada`<br>`gestion` · `C6 sus citas siguen agendadas y salen en pendientes`<br>`gestion` · `C6 su cuenta deja de ver citas`<br>`gestion` · `C6 pasar una a otro doctor y cancelar la otra vacía la cuenta`<br>`gestion` · `C6 la cuenta se da de baja en Equipo`<br>`gestion` · `C6 activarla la devuelve con su horario`<br>`pantallas` · `C6 Pendientes muestra las citas de doctores que ya no atienden` | T09b, T66, T83, T84 |
| D1 | `profesionales-franjas.test.ts` · `075 D1 dos franjas del mismo día no se cruzan` | `profesionales` · `D1 el turno partido de la Dra. Ruiz se guarda`<br>`profesionales` · `D1 el Dr. Gómez atiende en dos sedes`<br>`profesionales` · `D1 dos franjas cruzadas se rechazan`<br>`profesionales` · `D1 una franja que acaba antes de empezar se rechaza`<br>`profesionales` · `D1 el supervisor edita el horario de quien solo atiende en su sede`<br>`profesionales` · `D1 el supervisor no edita a quien atiende en otra sede`<br>`pantallas` · `D1 el editor muestra el turno partido`<br>`pantallas` · `D1 dos franjas cruzadas muestran el error y no se guarda`<br>`pantallas` · `D1 el editor cabe en 390 px` | T18, T68, T69 |
| D2 | `profesionales-franjas.test.ts` · `075 D2 la intersección de servicios descarta la franja vacía`<br>`profesionales-motor.test.ts` · `075 D2 la franja limitada no ofrece otro servicio` | `profesionales` · `D2 el jueves de Gómez solo admite Endodoncia`<br>`profesionales` · `D2 el jueves no hay Radiografía`<br>`pantallas` · `D2 Solo algunos se guarda y se conserva al recargar` | T18, T25, T68, T70, T69 |
| D3 | `profesionales-motor.test.ts` · `075 D3 una ausencia quita las horas del profesional`<br>`profesionales-tipos.test.ts` · `075 D3 el aviso de una ausencia dice 1 cita o n citas` | `profesionales` · `D3 una ausencia sin citas se aplica`<br>`profesionales` · `D3 quitar la ausencia la borra de la lista`<br>`profesionales` · `D3 una ausencia al revés se rechaza`<br>`profesionales` · `D3 la ausencia quita esas horas`<br>`pantallas` · `D3 No atiende crea una ausencia y Quitar la borra`<br>`pantallas` · `D3 una ausencia de varios días se guarda de una vez` | T25, T68, T70, T69, T22d |
| D4 | `profesionales-motor-base.test.ts` · `075 D4 la franja se recorta al horario del negocio` | `profesionales` · `D4 una franja de 07:00 se guarda y avisa lo que queda fuera`<br>`profesionales` · `D4 nunca sale una hora fuera del horario del negocio`<br>`pantallas` · `D4 una franja fuera del horario avisa` | T23, T68, T70, T69 |
| M1 | `profesionales-motor.test.ts` · `075 M1 sin sala libre no hay hora`<br>`profesionales-motor.test.ts` · `075 M1 sin profesional que haga el servicio no hay hora`<br>`profesionales-reserva.test.ts` · `075 M1 pedir un profesional que no hace el servicio es invalid` | `profesionales` · `M1 la Valoración del lunes empieza a las 08:00 con la Dra. Ruiz`<br>`profesionales` · `M1 a las 11:30 y 12:00 solo puede el Dr. Gómez`<br>`profesionales` · `M1 la Endodoncia solo la hace Gómez`<br>`profesionales` · `M1 la Ortodoncia solo sale los sábados`<br>`profesionales` · `M1 la Radiografía solo sale en Laureles el martes`<br>`profesionales` · `M1 con los dos consultorios ocupados la hora no se ofrece`<br>`profesionales` · `M1 pedir un doctor que no hace el tratamiento no agenda`<br>`pantallas` · `M1 un doctor que no atiende el tipo lo dice`<br>`pantallas` · `M1 un consultorio bloqueado no se ofrece`<br>`pantallas` · `M1 bloquear un consultorio con citas pide moverlas` | T25, T30, T70, T72, T73, T78 |
| M2 | `profesionales-motor-eleccion.test.ts` · `075 M2 la regla menos citas elige al de menos citas`<br>`profesionales-motor.test.ts` · `075 M2 con habitual todas las horas son suyas` | `profesionales` · `M2 de 08:00 a 11:00 el Diseño de sonrisa es de la Dra. Ruiz`<br>`profesionales` · `M2 con la regla menos citas gana quien tiene menos ese día`<br>`profesionales` · `M2 con doctor habitual todas las horas son suyas`<br>`profesionales` · `M2 con cualquiera=1 aparecen los demás`<br>`cerebro` · `M2 con agendaId todas las horas son de ese doctor`<br>`cerebro` · `M2 por el cerebro el habitual va primero`<br>`cerebro` · `M2 cualquierProfesional abre a los demás`<br>`pantallas` · `M2 con habitual se ofrece primero` | T24, T25, T70, T72, T74, T73 |
| M3 | `profesionales-motor.test.ts` · `075 M3 la limpieza ocupa la sala y no al profesional` | `migracion` · `M3 la sala con 10 min de limpieza rechaza las 11:00 (23P01)`<br>`migracion` · `M3 la misma sala a las 11:10 entra`<br>`profesionales` · `M3 la limpieza ocupa la sala pero no al doctor` | T25, T64, T70 |
| M4 | `profesionales-motor-base.test.ts` · `075 M4 los inicios se alinean al paso` | `profesionales` · `M4 el paso baja hasta 5`<br>`profesionales` · `M4 la duración sale del servicio`<br>`profesionales` · `M4 con paso de 15 las horas van cada 15 min`<br>`pantallas` · `M4 con el modo encendido los campos cambian de nombre` | T23, T70, T67 |
| M5 | `profesionales-reserva.test.ts` · `075 M5 una violación 23P01 es slot_taken con alternativas` | `migracion` · `M5 el mismo profesional 10:00–11:00 y 10:30 choca (23P01)`<br>`migracion` · `M5 el mismo profesional a las 11:00 entra`<br>`migracion` · `M5 una cita cancelada no ocupa`<br>`profesionales` · `M5 diez carreras por la última sala: siempre un 201 y un 409`<br>`profesionales` · `M5 tras cada carrera hay una sola cita en esa sala`<br>`profesionales` · `M5 quien pierde recibe alternativas y no se crea nada`<br>`profesionales` · `M5 dos reservas del mismo doctor con dos salas libres: un 201 y un 409`<br>`cerebro` · `M5 cinco carreras por el cerebro: siempre un 201 y un 409`<br>`pantallas` · `M5 si la hora se ocupa al confirmar, lo dice` | T30b, T64, T71, T74, T73 |
| M6 | `profesionales-titulo-evento.test.ts` · `075 M6 una cita de prueba no llama al conector` | `migracion` · `M6 una cita de prueba encima de otra entra`<br>`profesionales` · `M6 una cita de prueba no quita la hora a un paciente real`<br>`profesionales` · `M6 la cita de prueba nunca llega al conector` | T61b, T64, T71 |
| A1 | `profesionales-reserva.test.ts` · `075 A1 la cita del operador lleva profesional, sala, servicio y duración` | `profesionales` · `A1 la cita guarda tipo, doctor, sala, sede y duración`<br>`profesionales` · `A1 la respuesta trae agenda, servicio y lugar`<br>`pantallas` · `A1 Agendar cita pide primero el tipo de cita`<br>`pantallas` · `A1 el doctor empieza en El que toque`<br>`pantallas` · `A1 cada hora dice con quién es`<br>`pantallas` · `A1 agendar guarda tipo, doctor y sala`<br>`pantallas` · `A1 el diálogo cabe en 390 px` | T30b, T72, T73 |
| A2 | `profesionales-bot-availability.test.ts` · `075 A2 un servicio de recepción responde servicio_solo_personal`<br>`profesionales-reserva.test.ts` · `075 A2 el agente no agenda un servicio de recepción` | `cerebro` · `A2 sin servicioId se ofrece la Valoración`<br>`cerebro` · `A2 un servicio de recepción no se ofrece al agente`<br>`cerebro` · `A2 esa respuesta no borra la oferta anterior` | T37a, T30b, T74 |
| A3 | `profesionales-mover.test.ts` · `075 A3 mover conserva el profesional` | `profesionales` · `A3 mover ofrece primero al mismo doctor`<br>`profesionales` · `A3 mover conserva doctor, tipo y duración`<br>`cerebro` · `A3 el cerebro mueve con el mismo doctor`<br>`cerebro` · `A3 mover a una hora ocupada entre tanto da slot_taken con alternativas`<br>`pantallas` · `A3 Reprogramar ofrece primero al mismo doctor` | T31b, T72, T74, T78 |
| A4 | `profesionales-reasignar.test.ts` · `075 A4 opciones lista solo a quien puede a esa hora` | `gestion` · `A4 opciones lista a quien puede a esa hora`<br>`gestion` · `A4 un doctor ocupado no aparece en opciones`<br>`gestion` · `A4 reasignar a otro doctor a la misma hora`<br>`gestion` · `A4 reasignar sala no pide aviso`<br>`gestion` · `A4 reasignar a quien no puede da slot_taken`<br>`pantallas` · `A4 Cambiar doctor lista solo a quien puede`<br>`pantallas` · `A4 elegir doctor pide cómo se avisa`<br>`pantallas` · `A4 la cita cambia de columna en otra pestaña sin recargar`<br>`pantallas` · `A4 Cambiar consultorio no pide aviso` | T41a, T75, T78 |
| A5 | `profesionales-mover.test.ts` · `075 A5 marcar realizada fija el habitual` | `profesionales` · `A5 marcar Asistió deja al doctor como habitual`<br>`profesionales` · `A5 recepción cambia el habitual`<br>`profesionales` · `A5 recepción quita el habitual`<br>`profesionales` · `A5 un habitual inactivo se rechaza`<br>`cuenta` · `A5 su paciente queda con ella como habitual`<br>`pantallas` · `A5 la ficha muestra el doctor habitual`<br>`pantallas` · `A5 cambiar el habitual en la ficha se guarda`<br>`pantallas` · `A5 quitar el habitual` | T31a, T72, T80, T78 |
| A6 | `profesionales-patch-cita.test.ts` · `075 A6 el supervisor cancela sin el chat en su sede` | `gestion` · `A6 el supervisor reprograma una cita de su sede sin tomar el chat`<br>`gestion` · `A6 el supervisor no opera una cita de otra sede`<br>`gestion` · `A6 el operador sin el chat no reprograma`<br>`gestion` · `A6 el operador que lleva el chat sí`<br>`gestion` · `A6 el propietario opera cualquier cita`<br>`sin-bandera` · `A6 el supervisor que no lleva el chat recibe lo de siempre: 403 con el texto de hoy y la cita sigue agendada` | T42a, T75, T86 |
| V1 | `profesionales-rejilla.test.ts` · `075 V1 cada cita cae en la columna de su profesional` | `pantallas` · `V1 la vista Día viene por doctor`<br>`pantallas` · `V1 cada cita está en la columna de su doctor`<br>`pantallas` · `V1 la ausencia se ve como No atiende`<br>`pantallas` · `V1 por consultorio se ve la limpieza`<br>`pantallas` · `V1 con dos sedes hay selector de sede`<br>`pantallas` · `V1 doce columnas caben sin romper la página`<br>`pantallas` · `V1 Citas cabe en 390 px` | T44b, T77 |
| V2 | — | `pantallas` · `V2 el filtro de doctor vale en Semana, Mes y Lista` | T77 |
| V3 | `agenda-titulo.test.ts` · `075 V3 el título lleva servicio, profesional y sala`<br>`profesionales-titulo-evento.test.ts` · `075 V3 reasignar cambia el título del evento` | `pantallas` · `V3 el detalle muestra tipo, doctor, consultorio y sede`<br>`pantallas` · `V3 el título lleva doctor y consultorio`<br>`pantallas` · `V3 el evento de Google lleva doctor y consultorio`<br>`pantallas` · `V3 al reasignar el título del evento cambia` | T32a, T61b, T78 |
| P1 | `profesionales-rol.test.ts` · `075 P1 las rutas cerradas responden 403 al rol`<br>`profesionales-rutas-rol.test.ts` · `075 P1 cada ruta GET está clasificada para el rol` | `cuenta` · `P1 las rutas que el plan cierra al rol responden 403`<br>`cuenta` · `P1 las rutas libres responden 200`<br>`cuenta` · `P1 ninguna respuesta lleva un teléfono`<br>`cuenta` · `P1 ninguna respuesta lleva una conversación`<br>`cuenta` · `P1 la cita de otro doctor no se lee`<br>`cuenta` · `P1 mi-perfil dice quién es`<br>`cuenta` · `P1 una cuenta sin vincular no rompe`<br>`cuenta` · `P1 en 5 s no llega ningún evento de mensajes`<br>`cuenta` · `P1 en 5 s no le llega el cambio de una cita ajena`<br>`cuenta` · `P1 el doctor no puede conectarse al turno`<br>`cuenta` · `P1 un chat nuevo nunca queda a nombre del doctor`<br>`pantallas` · `P1 el menú solo tiene Mis citas y Mi disponibilidad`<br>`pantallas` · `P1 las páginas de chats lo devuelven`<br>`pantallas` · `P1 sin turno no hay control de presencia` | T49d, T79, T80, T81 |
| P2 | `profesionales-mis-citas.test.ts` · `075 P2 la cita del rol no trae teléfono ni conversación` | `cuenta` · `P2 Mis citas trae solo las suyas, sin teléfono`<br>`cuenta` · `P2 su detalle no trae envíos ni avisos`<br>`cuenta` · `P2 no puede mover ni cancelar`<br>`cuenta` · `P2 le llega el cambio de su propia cita`<br>`cuenta` · `P2 el doctor marca Asistió en su cita`<br>`cuenta` · `P2 no marca una cita ajena`<br>`pantallas` · `P2 al entrar cae en Mis citas`<br>`pantallas` · `P2 Mis citas muestra paciente, tipo, hora y consultorio`<br>`pantallas` · `P2 marcar Asistió desde la pantalla`<br>`pantallas` · `P2 no hay botones de mover ni cancelar`<br>`pantallas` · `P2 Mis citas cabe en 390 px` | T51a, T80, T81 |
| P3 | `profesionales-acceso.test.ts` · `075 P3 el profesional edita solo su propio horario` | `cuenta` · `P3 el doctor lee su horario`<br>`cuenta` · `P3 no lee el de otro`<br>`pantallas` · `P3 Mi disponibilidad es el editor de su horario` | T06, T80, T81 |
| S1 | `profesionales-proponer.test.ts` · `075 S1 un cambio propio sin citas crea cambio_aplicado` | `cuenta` · `S1 un cambio sin citas aplica ya`<br>`cuenta` · `S1 el supervisor ve el cambio aplicado` | T21b, T80 |
| S2 | `profesionales-afectadas.test.ts` · `075 S2 una cita fuera de la franja propuesta queda afectada`<br>`profesionales-proponer.test.ts` · `075 S2 un cambio con citas afectadas queda pendiente`<br>`profesionales-tipos.test.ts` · `075 S2 el aviso dice 1 cita o n citas` | `profesionales` · `S2 simular un cambio que deja una cita fuera la lista`<br>`profesionales` · `S2 el cambio que deja una cita fuera queda pendiente`<br>`profesionales` · `S2 el horario no cambió`<br>`profesionales` · `S2 la solicitud abrió un pendiente de su sede`<br>`profesionales` · `S2 un segundo cambio espera al primero`<br>`gestion` · `S2 la doctora que suelta una mañana con citas crea una solicitud`<br>`gestion` · `S2 la doctora retira su solicitud`<br>`gestion` · `S2 una ausencia con citas también espera`<br>`cuenta` · `S2 un cambio con citas queda pendiente del supervisor`<br>`pantallas` · `S2 un cambio que deja citas fuera avisa y cambia el botón`<br>`pantallas` · `S2 un cambio con citas dice Pendiente del supervisor` | T19, T21b, T22b, T68, T82, T80, T69, T81 |
| S3 | `profesionales-franjas.test.ts` · `075 S3 con solicitud solo se ofrece lo que queda en las dos` | `gestion` · `S3 desde la solicitud esas horas ya no se ofrecen` | T18, T82 |
| S4 | `profesionales-solicitudes.test.ts` · `075 S4 aprobar con citas sin resolver se niega` | `gestion` · `S4 aprobar con citas sin resolver se niega`<br>`gestion` · `S4 la solicitud lista sus dos citas`<br>`gestion` · `S4 la cita de las 10:00 pasa a Gómez con aviso del CRM`<br>`gestion` · `S4 a las 11:00 nadie puede`<br>`gestion` · `S4 la de las 11:00 se mueve y recepción avisa`<br>`gestion` · `S4 resueltas las dos, aprobar aplica el horario`<br>`gestion` · `S4 rechazar deja el horario como estaba`<br>`gestion` · `S4 una solicitud resuelta no se vuelve a resolver`<br>`pantallas` · `S4 Resolver abre la solicitud con sus citas`<br>`pantallas` · `S4 Aprobar cambio está apagado hasta resolver todas`<br>`pantallas` · `S4 resolver las dos enciende Aprobar`<br>`pantallas` · `S4 sin nadie libre Pasar a otro doctor está apagado` | T53a, T82, T84 |
| S5 | `profesionales-pendientes.test.ts` · `075 S5 el operador ve solo los avisos de su sede` | `profesionales` · `S5 el supervisor de Poblado ve la solicitud`<br>`profesionales` · `S5 el operador no ve solicitudes`<br>`gestion` · `S5 el pendiente de la solicitud desaparece para todos`<br>`gestion` · `S5 la cuenta suma lo abierto que ve cada quien`<br>`gestion` · `S5 el operador ve el aviso de su sede`<br>`gestion` · `S5 un pendiente de solicitud no se resuelve a mano`<br>`gestion` · `S5 Ya le avisé lo resuelve`<br>`gestion` · `S5 llega el evento agenda.pendientes`<br>`gestion` · `S5 una cita sin doctor se cuenta`<br>`pantallas` · `S5 el menú muestra el contador de pendientes`<br>`pantallas` · `S5 el contador sube sin recargar`<br>`pantallas` · `S5 Entendido resuelve un cambio aplicado`<br>`pantallas` · `S5 Pendientes cabe en 390 px` | T20a, T68, T82, T83, T84 |
| S6 | `recordatorios-avisos.test.ts` · `075 S6 sin plantilla el aviso de cambio de profesional no está disponible` | `gestion` · `S6 sin plantilla de cambio de doctor el aviso del CRM se omite`<br>`gestion` · `S6 con la plantilla aprobada sale el aviso con el doctor nuevo`<br>`pantallas` · `S6 los avisos tienen el bloque Misma hora, otro doctor` | T40d, T76, T67 |
| S7 | `profesionales-patch-cita.test.ts` · `075 S7 aviso crm omitido crea pendiente`<br>`recordatorios-dialogo.test.ts` · `075 S7 con avisos automáticos se preelige el CRM` | `gestion` · `S7 aviso recepción crea pendiente y no envía`<br>`gestion` · `S7 desde el pendiente se envía el aviso`<br>`gestion` · `S7 un segundo cambio de doctor a la misma hora no reenvía`<br>`gestion` · `S7 ese pendiente no ofrece enviar otra vez`<br>`gestion` · `S7 el ajuste de avisos automáticos viaja a las pantallas`<br>`pantallas` · `S7 sin avisos automáticos se preelige Recepción`<br>`pantallas` · `S7 con avisos automáticos se preelige el CRM`<br>`pantallas` · `S7 un aviso pendiente tiene sus tres botones`<br>`pantallas` · `S7 Enviar aviso por WhatsApp lo envía y lo quita` | T42b, T46b, T76, T78, T84 |
| O1 | `profesionales-motor.test.ts` · `075 O1 sin horas en la sede preferida se ofrecen las de otra` | `profesionales` · `O1 sin horas en Poblado se ofrecen las de Laureles`<br>`profesionales` · `O1 cada hora dice su sede`<br>`profesionales` · `O1 con horas en Poblado no se ofrece Laureles`<br>`cerebro` · `O1 cada hora trae el lugar con dirección y Maps` | T25, T70, T74 |
| N1 | `profesionales-contexto.test.ts` · `075 N1 la descripción de la agenda lleva especialidades y sedes` | `cerebro` · `N1 el contexto trae los tres doctores en orden`<br>`cerebro` · `N1 sin cita previa no hay habitual`<br>`cerebro` · `N1 cada hora trae su doctor`<br>`cerebro` · `N1 el contexto trae al habitual` | T36a, T74 |
| N2 | `profesionales-bot-availability.test.ts` · `075 N2 un servicioId desconocido responde servicio_invalido` | `cerebro` · `N2 el contexto trae los cinco servicios`<br>`cerebro` · `N2 un servicioId inventado responde servicio_invalido` | T37a, T74 |
| N3 | `profesionales-bot-bookings.test.ts` · `075 N3 reservar responde con agenda, servicio y lugar` | `cerebro` · `N3 reservar devuelve agenda, servicio y lugar`<br>`cerebro` · `N3 la próxima cita del contexto trae doctor y lugar` | T38a, T74 |
| R1 | `profesionales-bot-bookings.test.ts` · `075 R1 agendaId, profesionalId y sedeId del cuerpo se ignoran` | `cerebro` · `R1 una hora no ofrecida se rechaza`<br>`cerebro` · `R1 un agendaId en el cuerpo se ignora`<br>`cerebro` · `R1 si el doctor de la oferta ya no puede, slot_taken sin cambiar de doctor` | T38a, T74 |
| R2 | — | `migracion` · `R2 btree_gist está instalada`<br>`migracion` · `R2 existen las dos restricciones de cruce`<br>`profesionales` · `R2 la base nunca tiene dos citas cruzadas del mismo doctor` | T64, T71 |
| R3 | `profesionales-flag.test.ts` · `075 R3 PROFESIONALES sin AGENDA queda apagada`<br>`agenda-contract.test.ts` · `075 R3 sin recursos el cuerpo de la cita es el de hoy` | `migracion` · `R3 la migración aplica sobre una base con citas de antes`<br>`migracion` · `R3 las citas de antes siguen con su hora y su estado`<br>`migracion` · `R3 volver a migrar no hace nada`<br>`migracion` · `R3 dos citas agendadas sin profesional a la misma hora chocan (23505)`<br>`profesionales` · `R3 con el interruptor apagado se agenda como siempre`<br>`cerebro` · `R3 con el interruptor apagado el contexto no trae las llaves nuevas`<br>`cerebro` · `R3 con el interruptor apagado las horas son las de la 015`<br>`pantallas` · `R3 con el interruptor apagado el diálogo es el de siempre`<br>`pantallas` · `R3 con el interruptor apagado Citas es la de siempre`<br>`sin-bandera` · `R3 sin sesión las rutas nuevas piden sesión`<br>`sin-bandera` · `R3 con sesión las rutas nuevas no existen`<br>`sin-bandera` · `R3 la sede se sigue editando`<br>`sin-bandera` · `R3 las horas son las de hoy`<br>`sin-bandera` · `R3 el contexto del cerebro es el de hoy`<br>`sin-bandera` · `R3 se agenda como siempre`<br>`sin-bandera` · `R3 reassign sin la bandera responde 422`<br>`sin-bandera` · `R3 Equipo no acepta el rol Profesional`<br>`sin-bandera` · `R3 una cuenta Profesional que ya existía entra sin romperse`<br>`sin-bandera` · `R3 el menú de Ajustes no tiene Doctores, Consultorios ni Tipos de cita` | T01a, T33b, T64, T72, T74, T73, T77, T86 |
| R4 | `profesionales-modo.test.ts` · `075 R4 requisitosDelModo lista lo que falta en orden` | `profesionales` · `R4 con todo cargado no falta nada para encender`<br>`profesionales` · `R4 sin doctores con horario dice qué falta`<br>`profesionales` · `R4 encender sin requisitos responde 422`<br>`profesionales` · `R4 el modo enciende`<br>`pantallas` · `R4 con todo cargado el interruptor Agendar por doctor se puede encender`<br>`pantallas` · `R4 sin doctores activos el interruptor dice qué falta` | T26b, T70, T67 |
| R5 | `agenda-sandbox.test.ts` · `075 R5 una cita de prueba no actualiza el evento` | `gestion` · `R5 una cita de prueba no dispara avisos` | T61b, T76 |
| R6 | — | `profesionales` · `R6 una especialidad de otra organización no se lista`<br>`profesionales` · `R6 ni se puede editar` | T66 |
| R7 | `profesionales-mis-citas.test.ts` · `075 R7 el detalle del rol va sin envíos ni avisos` | — | T51a |
| R8 | `profesionales-patch-cita.test.ts` · `075 R8 un aviso que falla no deshace el cambio` | `gestion` · `R8 un aviso que no sale no deshace el cambio` | T42b, T76 |
| R9 | `profesionales-carga.test.ts` · `075 R9 las citas se cuentan por día en la zona del negocio` | — | T27 |
| AO1 | `profesionales-motor.test.ts` · `075 AO1 cada hueco trae profesional y sala` | `profesionales` · `AO1 ninguna hora sale sin doctor ni sede` | T25, T70 |
| AO2 | — | `cerebro` · `AO2 tras las carreras del cerebro no hay citas cruzadas` | T74 |
| AO3 | `profesionales-disponibilidad.test.ts` · `075 AO3 un pedido que no hace el servicio es profesional_no_apto` | `cerebro` · `AO3 un doctor que no hace el tratamiento no se ofrece` | T28, T74 |
| AO4 | `profesionales-proponer.test.ts` · `075 AO4 una propuesta con afectadas no cambia las franjas` | `gestion` · `AO4 ninguna cita queda fuera del horario sin pendiente` | T21b, T82 |
| AO5 | — | `cuenta` · `AO5 la cuenta del doctor no lee mensajes` | T80 |
| AO6 | `profesionales-modo.test.ts` · `075 AO6 con la bandera apagada el modo nunca está encendido` | `profesionales` · `AO6 sin profesionales la agenda de siempre ofrece horas` | T26b, T72 |
| AO7 | — | `migracion` · `AO7 la cita de prueba no ocupa la sala real`<br>`profesionales` · `AO7 la cita de prueba no cuenta en Citas` | T64, T71 |

## Lo que queda para el dueño

Todo lo de las fases 0–10 lo construyen y lo verifican agentes. Al dueño le
quedan **solo** estas tareas y esta lista.

**Tareas** (detalle en la fase 11 y en O01, O02):

1. **O01** — que alguien con acceso de lectura a la base de Oral 10 (o el
   agente `deploy-ops`) mire si admite `btree_gist`.
2. **O02** — aprobar que el orquestador lance el trabajo de Nea en su
   proyecto, y leer su informe.
3. **O03** — aprobar la fusión en `codex/coolify-deploy`, el `push` y el
   despliegue con el interruptor apagado (con respaldo antes).
4. **O04** — pedirle a la clínica sus datos y cargarlos; enviar la plantilla
   `cita_cambio_profesional` a Meta.
5. **O05** — fijar la imagen nueva de Nea, encender «Agendar por doctor» y
   probar por WhatsApp real.
6. **O06** — una semana después, revisar y anotar.

**Lo que ningún guion comprueba** (una sola lista):

1. **Si se ve bien.** Los guiones afirman que cada texto y cada botón del
   diseño existe, que nada se sale a 390 px y que los diálogos se cierran con
   Esc, pero no juzgan contraste en modo oscuro, proporciones ni si la
   rejilla de 12 columnas se lee cómoda. Con `CAPTURAS_DIR=<carpeta>`, el
   guion de pantallas deja una captura por sección para mirarlas.
2. **Si los textos suenan bien** para la clínica (de «tú», sin giros
   mexicanos como «acomoda»).
3. **WhatsApp y Meta reales**: la aprobación de la plantilla, la entrega de
   verdad y un `failed` que Meta manda después por webhook (los guiones usan
   el wa-mock).
4. **Nea real**: que el agente lea `agendas`, `servicios` y `lugar` y los use
   en la conversación. Es trabajo del proyecto Nea ([nea.md](nea.md)); aquí
   solo se prueba el contrato.
5. **Google Calendar real**: los guiones usan el google-mock.
6. **Producción**: la extensión `btree_gist`, las dos restricciones, el
   respaldo y los datos reales de la clínica.
7. **Volumen**: nadie midió el motor con meses de citas reales; la carrera
   se prueba con dos reservas a la vez, no con veinte.
8. **Dos límites del diseño que el dueño ya conoce**: un segundo cambio de
   profesional de la misma cita a la misma hora no reenvía la plantilla
   (`ya_reclamado`, plan § 9), y las citas de antes de la feature no se
   pueden pasar a un doctor sin cancelarlas y volver a agendarlas (C6 y la
   antigua Q19). Si alguno estorba, es una tarea nueva.

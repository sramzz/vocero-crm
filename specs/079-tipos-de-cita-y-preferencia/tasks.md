# Tareas 079 — Tipos de cita y preferencia entre doctores

[Spec](spec.md) · [Plan](plan.md) · [Modelo de datos](data-model.md) ·
[Contrato](contracts/tipos-de-cita.md) · [Guiones E2E](e2e.md)

> **Nadie prueba a mano.** Cada criterio de la spec tiene una prueba unitaria
> con nombre o una comprobación E2E con etiqueta que sale distinto de cero si
> falla ([Trazabilidad](#trazabilidad)). Las `Q` solo corren comandos. Lo
> construyen agentes sin una persona al lado; al dueño le queda solo la
> [fase 6](#fase-6--salida-a-oral-10--hito-h6).

## Cómo leer esta lista

- **T·· = desarrollo. Q·· = verificación. O·· = operación** (Coolify y la
  clínica: el dueño o el agente `deploy-ops`). Cada `T` está cubierta por una
  `Q`. Quien hace una `T` no marca su `Q`.
- **«Necesita»**: lo que debe estar hecho antes. Una `T` partida (`T07a`,
  `T07b`) cuenta como hecha cuando están todas sus partes, que van en orden.
- **[P]**: se puede **escribir** a la vez que las demás [P] de su fase; dos
  [P] nunca tocan el mismo archivo. **Ninguna tarea que corre la app o la
  base es [P]**: el puerto 3290 y la base `vocero_079_e2e` son uno solo.
- **Entre corchetes**, los criterios de la [spec](spec.md#historias-y-criterios)
  que la tarea sirve (`[ES5]`, `[PF4]`…).
- **Dónde se trabaja**: en la rama `079-tipos-de-cita-y-preferencia`, que
  crea quien orquesta **desde la rama donde ya está la 078**
  ([plan § 9](plan.md#9-convivencia-con-las-otras-specs)). Sin ramas por
  tarea, sin PR, **sin `push`** (el `push` es de la O01).
- **Cada `T` dice su «Entrega»**: los archivos que toca, la prueba que la
  demuestra y el mensaje exacto del commit.
- **Ritual de cada `T`** (y de cada parte):
  1. Si es código puro, escribe primero la prueba y córrela: debe fallar.
  2. Escribe el código hasta que pase.
  3. `pnpm typecheck && pnpm lint && pnpm test` en verde.
  4. **Un commit** con el mensaje exacto de la entrega, en español, que
     termina con una línea en blanco y la línea `Co-Authored-By:` de tu
     sesión. Solo los archivos de la entrega (`git add <archivos>`, nunca
     `git add -A`).
  5. Si no se pudo cerrar, no hagas commit: deja escrito qué falló.
  6. Tamaño: unas 150 líneas cambiadas. Si crece, parte la tarea en otra
     letra antes de seguir y anótalo en la entrega.
- **Ritual de cada `Q`**: corre los comandos en orden. Cada uno dice qué debe
  salir. Si algo sale distinto, la `Q` está en rojo: anota el comando y su
  salida, y la `T` vuelve a quien la hizo. **Ninguna `Q` pide mirar la
  pantalla.**
- **Un archivo de pruebas suelto**: `pnpm test tests/unit/<archivo>.test.ts`,
  **sin `--`**.
- **Un guion que falla al iniciar sesión con 429** chocó con el límite de
  inicios (10 cada 10 minutos por IP, en memoria). Reinicia la app y repite.
- **`pnpm build` y `next dev` comparten `.next/`.** Corre `pnpm build` con la
  app parada.

### Reglas para todas las tareas

1. **No inventes firmas.** Los nombres de funciones, tipos, rutas, textos y
   códigos de error están en [plan.md](plan.md), [data-model.md](data-model.md),
   el [contrato](contracts/tipos-de-cita.md) y [e2e.md](e2e.md). Cópialos de
   ahí.
2. **Anclas, no números de línea.** El código se señala por el nombre de la
   función. Búscalo con `grep -n`. La 078 entró antes y movió líneas.
3. **Toda consulta pasa por `scoped()`** (`src/lib/db/tenant.ts`), con
   `organizationId`.
4. **Las pruebas unitarias no usan Postgres.** Simulan módulos con `vi.mock`.
   Copia el patrón de `tests/unit/profesionales-servicios.test.ts` (servidor
   con `tests/unit/helpers/db-falsa-075.ts`) y de
   `tests/unit/profesionales-catalogo-api.test.ts` (ruta). Cada regla se
   escribe como **función pura** con su prueba; el SQL y las restricciones
   los prueban los guiones.
5. **Las dos banderas se simulan, no se leen**:
   `vi.mock("@/server/agenda/flag", …)` y
   `vi.mock("@/server/agenda/profesionales/flag", …)`.
6. **Nombres de casos.** Los casos que la [tabla de trazabilidad](#trazabilidad)
   nombra se llaman **exactamente** así (empiezan por `079 <criterio> `): la
   Q08 los busca. El resto, libre.
7. **Ruta nueva = bandera en la primera línea del handler**, dentro de
   `withAuth`: `if (!profesionalesEnabled()) return profesionalesDisabledResponse();`.
8. **Textos en pantalla**: en español, de «tú». Doctor / Consultorio / Tipo
   de cita salen de `useVocabulario()`; «especialidad» es palabra fija. Los
   textos y `data-testid` de [plan § 7](plan.md#7-pantallas) son los que
   buscan los guiones: si cambias uno, cambia [e2e.md](e2e.md).
9. **No toques** `src/server/agenda/availability.ts`,
   `src/server/recordatorios/` ni el clon de Nea. En `motor.ts` no toques
   `ventanasDelDia`, `iniciosAlineados` ni `estaLibre`. La 078 cambió antes
   `ventanasDelDia`, `elegirSala`, `calcularHuecos` y `quienesPueden`: lo que
   ella dejó **se conserva**; esta spec solo añade.
10. **Nombres de pruebas**: `tests/unit/tipos-de-cita-<tema>.test.ts`.
11. **Secretos**: nunca imprimas valores de `.env` ni de `.env.e2e-079`.
    `.env*`, `scratch/` y `.dev-media/` están en `.gitignore`: nunca los
    añadas a un commit. `.env.e2e-079` no copia ningún valor de `.env`.
12. **Datos de prueba que se arman a mano.** Cuatro pruebas de la 075 escriben
    un `ServicioDto` o un `ProfesionalDto` literal:
    `tests/unit/profesionales-servicios.test.ts`,
    `profesionales-recursos-calendario.test.ts`,
    `profesionales-bot-availability.test.ts` y
    `profesionales-contexto.test.ts`. Cuando un tipo gana un campo
    obligatorio (T15a, T18a), añade el campo a esos datos (`[]`, `null`,
    `false`, `orden: 0`, `peso: 1`). Eso son **datos**, no afirmaciones.
    Las **afirmaciones** de la 075 que sí cambian son las de la tabla de
    [plan § 8.1](plan.md#81-pruebas-de-la-075-cuyas-afirmaciones-cambian)
    —trece filas, cada una con su tarea— y **ninguna más**: si otra prueba de
    la 075 deja de pasar, el error está en tu código (o, si de verdad afirma
    una forma exacta que esta spec amplía, ajústala igual y anótalo en tu
    entrega).
13. **Sin nombres de personas reales** en código, pruebas, guiones ni
    commits: el repositorio es público. Los de prueba son los de la 075.

## Entorno de pruebas

- Postgres 16 local en `127.0.0.1:5432`
  (`pg_isready -h 127.0.0.1 -p 5432` → `accepting connections`).
- Todo propio de la 079, para no chocar con otra spec que esté corriendo:
  `.env.e2e-079`, rol `vocero_e2e_079`, base `vocero_079_e2e`, app en
  `http://localhost:3290`, medios en `.dev-media/e2e-079`. Bases auxiliares:
  `vocero_079_migracion` y `vocero_079_r_calendario`.
- El `.env` con permiso para crear roles vive en la copia principal del
  repositorio. Q01 lo usa **solo en memoria** para crear el rol y la base.
- Chromium de Playwright ya descargado:
  `PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell`
  (el archivo existe en esta máquina, comprobado el 29 de diciembre de 2026;
  la Q01 lo vuelve a mirar).
- **Corriente.** Las corridas largas se quedan paradas con el portátil en
  batería: `pmset -g batt | head -1` debe decir `AC Power`. Si no, no
  empieces una `Q` larga.
- Los guiones se corren con `node --env-file=.env.e2e-079 scripts/<guion>.mjs`.

## Orden y paralelismo

```text
Q01 ─ T01 ─ Q02 ─ T02 ─ T03 ─ T04 ─ Q03
Q03 ─ T05 ─┬─ T06 [P] ─ T07 ─ T08 ─┐
           ├─ T09 [P] ─────────────┼─ T11 ─ Q04                (H1)
           └─ T10 [P] ─────────────┘
Q04 ─ T12 ─ T13 ─ T14 ─ T15 ─ T16 ─ T17 ─ Q05                  (H2)
Q05 ─ T18 ─ T19 ─ T20 ─ T21 ─ T22 ─ T23 ─ Q06                  (H3)
Q06 ─ T24 [P] ─ T25 ─ T26 ─┬─ T28 ─ T29 ─ T30 ─ Q07            (H4)
      T27 [P] ─────────────┘
Q07 ─ T31 ─ Q08                                                (H5)
Q08 ─ O01 ─ O02 ─ O03                                          (H6)
```

- En la fase 1, la T05 va **primero y sola** (las otras tres usan sus
  funciones); T06, T09 y T10 se pueden escribir a la vez: no comparten
  ningún archivo. En la fase 3, T19 y T20 tocan las dos `reserva.ts`: van
  una detrás de otra.
- **Solo unitarias, sin app ni base**: todas las `T` de código.
- **Necesitan Postgres pero no la app**: T03 (genera la migración) y Q03.
- **Necesitan la app y la base, y van solas**: Q01, Q02, Q04–Q08.

### Hitos

| Hito | Qué queda funcionando | Al cerrar |
|---|---|---|
| H1 | Tipos de cita agrupados por especialidad; la ficha, el horario y «Agendar» muestran solo lo que cada doctor hace | Q04 |
| H2 | Desmarcar un tipo de cita por doctor | Q05 |
| H3 | Precio, sesiones, consultorios permitidos, oculto al agente y «Duplicar» | Q06 |
| H4 | Orden por especialidad, azar, reparto, doctor anterior y motivo visible | Q07 |
| H5 | Guiones verdes dos veces, regresión de la 075, documentación | Q08 |
| H6 | Oral 10 con sus tipos enlazados a sus especialidades | O03 |

---

## Fase 0 · Entorno y migración

- [x] **Q01** · Entorno de la 079. *Necesita: la 078 fusionada en la rama base*
  1. `git branch --show-current` → `079-tipos-de-cita-y-preferencia`.
     `git status --short` → vacío. `git rev-parse HEAD > scratch/inicio-079.txt`
     (crea `scratch/` si falta; está ignorada).
  2. `ls drizzle/0049_*.sql | wc -l | tr -d ' '` → `1` (la migración de la
     078). Si sale `0`, la rama no sale de donde debe: **para** y avisa.
     `ls scripts/e2e-disponibilidad.mjs scripts/e2e-disponibilidad-pantallas.mjs scripts/e2e-disponibilidad-sin-bandera.mjs | wc -l | tr -d ' '`
     → `3` (los guiones de la 078, que la regresión del paso 7 corre). Si
     falta alguno, la 078 no está entera en la rama: **para** y avisa.
     `ls "$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell" | wc -l | tr -d ' '`
     → `1`.
  3. `pmset -g batt | head -1` → contiene `AC Power`.
  4. `test -d node_modules || pnpm install --frozen-lockfile` → sale 0.
     `pg_isready -h 127.0.0.1 -p 5432` → `accepting connections`.
     `lsof -tiTCP:3290 -sTCP:LISTEN | wc -l | tr -d ' '` → `0`.
  5. El guion que crea el rol, la base y el archivo de entorno es el de la
     Q01 de la 075, con sus nombres cambiados. Sácalo así (no lo escribas a
     mano):

     ```bash
     awk '/^     ```js$/{f=1;next} /^     ```$/{if(f)exit} f' specs/075-agenda-por-profesional/tasks.md \
       | sed -e 's/^     //' -e 's/075/079/g' -e 's/3260/3290/g' -e 's/3261/3291/g' > scratch/preparar-e2e-079.mjs
     node --check scratch/preparar-e2e-079.mjs && grep -c "075\|326" scratch/preparar-e2e-079.mjs
     grep -n "ARCHIVO =\|ROL =\|BASE =\|PUERTO_APP =" scratch/preparar-e2e-079.mjs
     ```

     → `0`, y las cuatro líneas dicen `.env.e2e-079`, `vocero_e2e_079`,
     `vocero_079_e2e` y `3290`. (Comprobado el 29 de diciembre de 2026: el
     primer bloque `js` de ese archivo es ese guion, 74 líneas.)
  6. ```bash
     RAIZ=$(git worktree list --porcelain | head -1 | cut -d' ' -f2)
     test -f "$RAIZ/.env" && echo hay-env
     node --env-file="$RAIZ/.env" scratch/preparar-e2e-079.mjs
     git check-ignore -q .env.e2e-079 && echo ignorado
     ```
     → `hay-env`, `listo: rol vocero_e2e_079, base vocero_079_e2e, .env.e2e-079 con 24 variables`
     e `ignorado`.
  7. **Ayudantes.** Crea estos archivos en `scratch/` (ninguno imprime
     secretos):

     `scratch/url-079.sh`:

     ```bash
     #!/bin/sh
     node --env-file=.env.e2e-079 -e 'const u=new URL(process.env.DATABASE_URL); u.pathname="/"+process.argv[1]; console.log(u.toString())' "$1"
     ```

     `scratch/base-079.sh` — borra, crea y migra una base `vocero_079_*`
     (con `vacia` como segundo argumento, no la migra):

     ```bash
     #!/bin/sh
     # Uso: sh scratch/base-079.sh [base] [vacia]
     set -e
     B="${1:-vocero_079_e2e}"
     case "$B" in vocero_079_*) ;; *) echo "solo bases vocero_079_*"; exit 1;; esac
     NOMBRE="$B" node --env-file=.env.e2e-079 --input-type=module -e '
     import postgres from "postgres";
     const u = new URL(process.env.DATABASE_URL); const b = process.env.NOMBRE; u.pathname = "/postgres";
     const sql = postgres(u.toString(), { max: 1, onnotice: () => {} });
     await sql.unsafe(`DROP DATABASE IF EXISTS ${b} WITH (FORCE)`); await sql.unsafe(`CREATE DATABASE ${b}`); await sql.end();
     console.log("base nueva", b);'
     [ "$2" = "vacia" ] && exit 0
     DATABASE_URL=$(sh scratch/url-079.sh "$B") node node_modules/drizzle-kit/bin.cjs migrate 2>&1 | grep -o "migrations applied successfully"
     ```

     `scratch/app-079.sh` — arranca la app contra una base y espera a
     `/api/health`; lo que va después de la base son variables que ganan a
     las del archivo:

     ```bash
     #!/bin/sh
     # Uso: sh scratch/app-079.sh <log> [base] [VAR=valor…]
     LOG="$1"; B="${2:-vocero_079_e2e}"
     if [ $# -ge 2 ]; then shift 2; else shift 1; fi
     env DATABASE_URL="$(sh scratch/url-079.sh "$B")" "$@" node --env-file=.env.e2e-079 node_modules/next/dist/bin/next dev -p 3290 > "$LOG" 2>&1 &
     for i in $(seq 1 90); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 http://localhost:3290/api/health); [ "$c" = "200" ] && break; sleep 2; done; echo "health=$c"
     ```

     `scratch/parar-079.sh` — para la app; imprime cuántos procesos quedan
     escuchando (debe ser `0`):

     ```bash
     #!/bin/sh
     lsof -tiTCP:3290 -sTCP:LISTEN | xargs kill 2>/dev/null; sleep 3; lsof -tiTCP:3290 -sTCP:LISTEN | wc -l | tr -d ' '
     ```

     `scratch/correr-079.sh` — corre un guion **dos veces seguidas sobre la
     misma base**, con las secciones dadas (vacío = todas):

     ```bash
     #!/bin/sh
     # Uso: sh scratch/correr-079.sh <guion sin .mjs> <prefijo de log> [secciones]
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     for n in 1 2; do
       SECCIONES="$3" node --env-file=.env.e2e-079 scripts/$1.mjs > scratch/$2-$n.log 2>&1
       echo "$2 corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/$2-$n.log)"
     done
     ```

     `scratch/pantallas-079.sh` — el guion de pantallas, dos corridas sobre
     la misma base **reiniciando la app entre una y otra** (`next dev` se
     reinicia solo cuando se queda sin memoria, y una página a medio cargar
     se cae). Arranca y para la app él mismo:

     ```bash
     #!/bin/sh
     # Uso: sh scratch/pantallas-079.sh <prefijo de log> [secciones]
     cd "$(dirname "$0")/.." || exit 1
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     P="$1"; S="$2"
     for n in 1 2; do
       [ "$(lsof -tiTCP:3290 -sTCP:LISTEN | wc -l | tr -d ' ')" = 0 ] || { sh scratch/parar-079.sh > /dev/null; sleep 2; }
       sh scratch/app-079.sh scratch/app-$P-$n.log > /dev/null
       SECCIONES="$S" node --env-file=.env.e2e-079 scripts/e2e-tipos-de-cita-pantallas.mjs > scratch/$P-$n.log 2>&1
       echo "$P corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/$P-$n.log)"
       sh scratch/parar-079.sh > /dev/null; sleep 2
     done
     ```

     `scratch/regresion-079.sh` — los guiones de la 075, los de la 078 y el
     de la agenda clásica, una vez cada uno (once corridas). Arranca y para
     la app él mismo:

     ```bash
     #!/bin/sh
     # Uso: sh scratch/regresion-079.sh <prefijo>   (q02, q08)
     cd "$(dirname "$0")/.." || exit 1
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     P="$1"
     uno() { # <guion> <nombre del log> [VAR=valor]
       env $3 node --env-file=.env.e2e-079 scripts/e2e-$1.mjs > scratch/$P-$2.log 2>&1; c=$?
       echo "$2 exit=$c $(tail -1 scratch/$P-$2.log)"
       # Los FAIL y el código de salida: un guion que revienta sin escribir FAIL también cuenta.
       { grep "  FAIL" scratch/$P-$2.log | sort; echo "exit=$c"; } > scratch/$P-$2.fallos
     }
     parar() { sh scratch/parar-079.sh > /dev/null; sleep 2; }
     for G in profesionales profesionales-cerebro profesionales-cuenta profesionales-pantallas; do
       sh scratch/base-079.sh > /dev/null; sh scratch/app-079.sh scratch/app-$P-$G.log > /dev/null
       uno $G $G; parar
     done
     # Gestión y, sobre SU base, la bandera apagada y luego el interruptor apagado.
     sh scratch/base-079.sh > /dev/null; sh scratch/app-079.sh scratch/app-$P-gestion.log > /dev/null
     uno profesionales-gestion profesionales-gestion; parar
     sh scratch/app-079.sh scratch/app-$P-sin.log vocero_079_e2e PROFESIONALES=off > /dev/null
     uno profesionales-sin-bandera sin-bandera; parar
     sh scratch/app-079.sh scratch/app-$P-int.log > /dev/null
     uno profesionales-sin-bandera interruptor MODO=interruptor; parar
     # Los guiones de la 078: la 079 vuelve a tocar elegirSala y quienesPueden.
     for G in disponibilidad disponibilidad-pantallas; do
       sh scratch/base-079.sh > /dev/null; sh scratch/app-079.sh scratch/app-$P-$G.log > /dev/null
       uno $G $G; parar
     done
     sh scratch/base-079.sh > /dev/null; sh scratch/app-079.sh scratch/app-$P-dsin.log vocero_079_e2e PROFESIONALES=off > /dev/null
     uno disponibilidad-sin-bandera disponibilidad-sin-bandera; parar
     # La agenda clásica, en su base.
     B=vocero_079_r_calendario
     sh scratch/base-079.sh $B > /dev/null; sh scratch/app-079.sh scratch/app-$P-calendario.log $B > /dev/null
     DATABASE_URL=$(sh scratch/url-079.sh $B) node --env-file=.env.e2e-079 scripts/e2e-calendario.mjs > scratch/$P-calendario.log 2>&1; c=$?
     echo "calendario exit=$c $(tail -1 scratch/$P-calendario.log)"
     { grep "  FAIL" scratch/$P-calendario.log | sort; echo "exit=$c"; } > scratch/$P-calendario.fallos
     parar
     ```

     Y `scratch/commits-079.sh` — dice qué commits de las tareas dadas faltan
     (una tarea partida incluye todas sus letras):

     ```bash
     #!/bin/sh
     # Uso: sh scratch/commits-079.sh T01 T02 …   → nada si están todos
     LOG=$(git log --format=%s "$(cat scratch/inicio-079.txt)"..HEAD)
     awk '
       /^ *- \[[ x]\] \*\*T[0-9]+[a-z]?\*\*/ { id=$0; sub(/^ *- \[[ x]\] \*\*/, "", id); sub(/\*\*.*/, "", id) }
       /commit `/ { m=$0; sub(/.*commit `/, "", m); sub(/`.*/, "", m); print id "|" m }
     ' specs/079-tipos-de-cita-y-preferencia/tasks.md | while IFS="|" read -r id msg; do
       for t in "$@"; do
         case "$id" in "$t"|"$t"[a-z]) printf '%s\n' "$LOG" | grep -qxF "$msg" || echo "falta: $id $msg";; esac
       done
     done
     ```

  8. `sh scratch/base-079.sh` → `base nueva vocero_079_e2e` y
     `migrations applied successfully`.
  9. Gate, con la app parada:
     `pnpm typecheck && pnpm lint && pnpm test > scratch/q01-test.log 2>&1; echo "exit=$?"; grep -E "Test Files|Tests " scratch/q01-test.log`
     → `exit=0`; los dos números quedan en el log. Después
     `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0`.
  10. `sh scratch/app-079.sh scratch/app-q01.log` → `health=200`.
      `curl -s http://localhost:3290/api/health | grep -o '"profesionales":true'`
      → `"profesionales":true`. `sh scratch/parar-079.sh` → `0`.
  11. `git status --short` → vacío.

- [x] **T01** · Los guiones aceptan la base de la 079. *Necesita: Q01*
  - **Entrega** · archivos: `scripts/lib/profesionales-e2e.mjs`, `tests/e2e/us-profesionales.md` · commit `test(079): los guiones aceptan una base vocero_NNN_e2e`
  - **Antes**: `grep -n "vocero_" scripts/lib/profesionales-e2e.mjs`. Si la
    expresión de `guardias` ya admite otra base que no sea `vocero_075_e2e`
    (la 078 pudo cambiarla), comprueba que admite `vocero_079_e2e`; si es
    así, esta tarea se cierra **sin commit** y se anota aquí.
  - **Qué hacer**: en `guardias`, cambia la expresión
    `/\/vocero_075_e2e(\?.*)?$/` por `/\/vocero_\d{3}_e2e(\?.*)?$/` y el
    mensaje por `"DATABASE_URL debe ser local y terminar en /vocero_<NNN>_e2e"`.
    Nada más: sigue exigiendo base local, mocks y una sola organización.
    En `tests/e2e/us-profesionales.md`, la frase del párrafo «**La base.**»
    que dice que cada guion exige que `DATABASE_URL` termine en
    `/vocero_075_e2e` pasa a decir `/vocero_<NNN>_e2e` (tres cifras: el
    número de la spec que lo corre). Si la tarea se cierra sin commit porque
    la 078 ya abrió la expresión, mira igual esa frase y corrígela con un
    commit solo de ese archivo.
  - **Prueba**:
    `node -e 'const r=/\/vocero_\d{3}_e2e(\?.*)?$/; console.log(r.test("postgres://u@127.0.0.1/vocero_079_e2e"), r.test("postgres://u@127.0.0.1/vocero_075_e2e"), r.test("postgres://u@127.0.0.1/vocero"), r.test("postgres://u@127.0.0.1/vocero_079_e2e_x"))'`
    → `true true false false`. Y `grep -c 'vocero_\\d{3}_e2e' scripts/lib/profesionales-e2e.mjs` → `1`.
  - **Hecho cuando**: `pnpm lint` en verde.

- [x] **Q02** · Línea base de la 075, antes de tocar nada. *Necesita: T01*
  1. `sh scratch/commits-079.sh T01` → nada (o la nota de «sin commit»).
  2. `sh scratch/regresion-079.sh q02` → once líneas `<guion> exit=… <resumen>`.
     No hace falta que estén en verde: la Q08 se compara con esto.
  3. `ls scratch/q02-*.fallos | wc -l | tr -d ' '` → `11`.
  4. `sh scratch/parar-079.sh` → `0`. `git status --short` → vacío.

- [x] **T02** · El esquema. *Necesita: Q02*
  - **Entrega** · archivo: `src/lib/db/schema.ts` · commit `feat(079): esquema de exclusiones, orden por especialidad y detalles del tipo de cita`
  - **Qué hacer**: pega, tal cual, lo de
    [data-model § 1 y § 2](data-model.md#1-tabla-nueva-profesional_servicio_excluido):
    la tabla `profesionalServicioExcluido` (después de `servicio`), las dos
    columnas y los dos `check` de `profesionalEspecialidad`, las cuatro
    columnas y los tres `check` de `servicio`. Añade `bigint` (y `index`, si
    falta) al `import` de `drizzle-orm/pg-core`. **No** cambies todavía el
    `enum` de `reglaProfesional` (es de la T25a).
  - **Prueba**: `pnpm typecheck` en verde.
    `grep -c "profesional_servicio_excluido\|precio_centavos\|oculto_al_agente\|sala_ids" src/lib/db/schema.ts`
    → `4` o más.
  - **Hecho cuando**: ningún otro archivo cambia (los campos nuevos tienen
    valor por defecto o son nulos, así que los `insert` de hoy compilan).

- [x] **T03** [RG1, AN3] · Migración 0050. *Necesita: T02*
  - **Entrega** · archivos: `drizzle/0050_tipos_de_cita_y_preferencia.sql`, `drizzle/meta/_journal.json`, `drizzle/meta/0050_snapshot.json`, `tests/unit/tipos-de-cita-migracion-0050.test.ts` · commit `feat(079): migración 0050 de tipos de cita y preferencia`
  - **Casos con nombre**: `079 RG1 la migración 0050 solo añade`;
    `079 AN3 la migración no escribe en servicio.especialidad_id ni en la regla`.
  - **Qué hacer**
    1. `node --env-file=.env.e2e-079 node_modules/drizzle-kit/bin.cjs generate --name tipos_de_cita_y_preferencia`.
       Debe crear `drizzle/0050_tipos_de_cita_y_preferencia.sql` (entrada
       `idx: 50` del journal). Si el número es otro, o el SQL trae cambios de
       otras tablas, **para**: tu rama no sale de donde debe.
    2. Compara lo generado con
       [data-model § 3](data-model.md#3-la-migración-0050). Ningún `DROP`,
       `ALTER COLUMN` ni `RENAME`.
    3. Pega al final el `UPDATE` de
       [data-model § 4](data-model.md#4-lo-que-se-añade-a-mano-al-final-de-la-migración),
       con su comentario y su `--> statement-breakpoint` delante (mira cómo
       termina `drizzle/0047_agenda_por_profesional.sql`).
  - **Prueba**: `tests/unit/tipos-de-cita-migracion-0050.test.ts`, con el
    patrón de `tests/unit/profesionales-restricciones-0047.test.ts` (lee el
    `.sql` como texto):
    - `079 RG1 la migración 0050 solo añade`: el texto no contiene `DROP `,
      `ALTER COLUMN` ni `RENAME`; contiene
      `CREATE TABLE "profesional_servicio_excluido"`, las seis
      `ADD COLUMN` y los cinco `CHECK` por su nombre; contiene el `UPDATE`
      con `pe."orden" = 0`.
    - `079 AN3 …`: el texto no contiene `"especialidad_id" =`, ni
      `regla_profesional`, ni `INSERT INTO`; y hay **una sola sentencia**
      `UPDATE`: `sql.match(/^UPDATE "/gm)` tiene longitud 1. No cuentes la
      palabra `UPDATE` a secas: las dos llaves foráneas generadas traen
      `ON UPDATE no action`.
  - **Hecho cuando**: `sh scratch/base-079.sh` → `migrations applied successfully`.

- [x] **T04** [RG1, RG2, AN3] · Biblioteca de los guiones y guion de la migración. *Necesita: T03*
  - **Entrega**, en 2 commits:
    - [x] **T04a** · `scripts/lib/tipos-de-cita-e2e.mjs` · prueba: `node --check scripts/lib/tipos-de-cita-e2e.mjs` · commit `test(079): biblioteca de los guiones E2E`
    - [x] **T04b** · `scripts/e2e-tipos-de-cita-migracion.mjs`, `package.json` · prueba: Q03 · commit `test(079): guion E2E de la migración 0050`
  - **Qué hacer**
    - T04a: lo que dice [e2e.md § 2](e2e.md#2-bibliotecas), con `DATOS_079`
      de [§ 3](e2e.md#3-datos). Importa de `./profesionales-e2e.mjs`; no
      copies sus funciones. (`validacion.ts` no usa `.strict()`: un campo que
      la fase todavía no conoce se ignora, así que `prepararCatalogo079()`
      manda siempre todos.)
    - T04b: [e2e.md § 4.3](e2e.md#43-scriptse2e-tipos-de-cita-migracionmjs).
      Copia la forma de `scripts/e2e-profesionales-migracion.mjs` (guardias
      de base vacía y `_migracion`, carpeta temporal, `codigoDe`). La
      migración propia se busca con
      `tag.includes("tipos_de_cita_y_preferencia")`. En `package.json`:
      `"test:e2e:tipos-de-cita-migracion": "node --env-file=.env scripts/e2e-tipos-de-cita-migracion.mjs"`.
  - **Hecho cuando**: `node --check` de los dos archivos sale 0.

- [x] **Q03** · La migración. *Necesita: T02–T04*
  1. `sh scratch/commits-079.sh T02 T03 T04` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
     `pnpm test tests/unit/tipos-de-cita-migracion-0050.test.ts` → `1 passed` en archivos.
  3. Dos veces, cada una sobre una base vacía nueva:
     ```bash
     for n in 1 2; do
       sh scratch/base-079.sh vocero_079_migracion vacia > /dev/null
       DATABASE_URL=$(sh scratch/url-079.sh vocero_079_migracion) node --env-file=.env.e2e-079 scripts/e2e-tipos-de-cita-migracion.mjs > scratch/q03-migracion-$n.log 2>&1
       echo "corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/q03-migracion-$n.log) $(tail -1 scratch/q03-migracion-$n.log)"
     done
     ```
     → dos líneas `exit=0 fallos=0 14/14 comprobaciones OK`.
  4. `grep -c "  OK  RG1 cada tipo lo atienden los mismos doctores en el mismo orden" scratch/q03-migracion-1.log` → `1`.
  5. `sh scratch/base-079.sh` → `migrations applied successfully`.
     `git status --short` → vacío.

---

## Fase 1 · Especialidades y tipos de cita a la vista [ES1–ES4, ES6, ES7] — hito H1

- [x] **T05** [ES1–ES4, ES7] · Funciones puras de «quién atiende qué». *Necesita: Q03*
  - **Entrega** · archivos: `src/lib/agenda-profesionales.ts`, `tests/unit/tipos-de-cita-atencion.test.ts` · commit `feat(079): funciones puras de quién atiende cada tipo de cita`
  - **Casos con nombre**: `079 ES1 los tipos se agrupan por especialidad y los sin especialidad van al final`;
    `079 ES2 una especialidad sin tipos sale como grupo vacío`;
    `079 ES3 un tipo sin especialidad lo atiende cualquiera`;
    `079 ES4 un doctor atiende todos los tipos de sus especialidades`;
    `079 ES5 un tipo excluido no lo atiende aunque tenga la especialidad`;
    `079 TC3 la sala debe cumplir lista y equipamiento`.
  - **Qué hacer**: en `src/lib/agenda-profesionales.ts`, sin tocar lo que hay:
    1. `LIMITES_079` y `OrigenAnterior` ([contrato § 1](contracts/tipos-de-cita.md#1-tipos-compartidos-srclibagenda-profesionalests)).
    2. `atiendeServicio` y `salaAdmiteServicio` (firmas en el contrato § 1;
       cuerpo de la primera en [plan § 5.2](plan.md#52-funciones-que-cambian-motorts)).
       `salaAdmiteServicio`: `false` si `servicio.salaIds` es un arreglo y no
       incluye `sala.id`; `false` si `equipamientoRequerido` no es `null` y
       ninguna etiqueta de la sala tiene la misma `claveEquipamiento`; si
       no, `true`.
    3. ```ts
       /** Activos que atienden el servicio, por el orden de su especialidad (o el general) y luego id. */
       export function profesionalesDelServicio(
         servicio: { id: string; especialidad: { id: string } | null },
         profesionales: {
           id: string; orden: number; activo: boolean;
           especialidades: { id: string; orden?: number }[];
           serviciosExcluidos?: string[];
         }[],
       ): string[];

       /** Un grupo por especialidad (por nombre), con sus servicios; al final, los que no tienen. */
       export function agruparPorEspecialidad<S extends { especialidad: { id: string } | null }>(
         servicios: S[],
         especialidades: EspecialidadDto[],
       ): { especialidad: EspecialidadDto | null; servicios: S[] }[];
       ```
       `profesionalesDelServicio`: filtra `activo` y `atiendeServicio` (con
       `especialidadIds = especialidades.map((e) => e.id)`); ordena por
       `enlace.orden ?? profesional.orden` cuando el servicio tiene
       especialidad, por `profesional.orden` cuando no; empate, `id` con `<`.
       `agruparPorEspecialidad`: un grupo por **cada** especialidad de la
       lista, por `nombre` (`localeCompare(…, "es")`), aunque no tenga
       servicios; el grupo `especialidad: null` va el último y **solo** si
       tiene servicios (ahí cae también un servicio cuya especialidad no
       está en la lista). Dentro del grupo, el orden en que llegaron.
  - **Prueba**: los seis casos, con datos en memoria. Además: `atiendeServicio`
    excluye también en un servicio sin especialidad; `profesionalesDelServicio`
    con dos doctores de `orden` general 1 y 2 y enlace 2 y 1 → el segundo
    primero; un inactivo nunca sale.
  - **Hecho cuando**: las funciones no importan nada del servidor.

- [x] **T06** [P] [ES3, ES8] · Avisos: tipo sin especialidad y tipo sin nadie. *Necesita: T05*
  - **Entrega** · archivos: `src/server/agenda/profesionales/servicios.ts`, `src/app/api/agenda/servicios/route.ts` (solo su comentario), `tests/unit/tipos-de-cita-servicios.test.ts`, `tests/unit/profesionales-servicios.test.ts` (tres casos) · commit `feat(079): avisos de tipos sin especialidad y sin nadie que los atienda`
  - **Casos con nombre**: `079 ES3 un tipo sin especialidad sale en sinEspecialidad`;
    `079 ES8 un tipo que todos excluyeron sale en sinProfesional`.
  - **Qué hacer**
    1. `avisosDeServicios` ([plan § 6.1](plan.md#61-serviciosts)): devuelve
       `{ sinProfesional, sinSala, sinEspecialidad }` y decide con
       `atiendeServicio` y `salaAdmiteServicio`. El parámetro
       `profesionales` pasa a un tipo estructural
       (`{ activo: boolean; especialidades: { id: string }[]; serviciosExcluidos?: string[] }[]`),
       para que compile antes de la T15. **No** filtres los servicios por
       `activo`: hoy la función no lo hace (la ruta decide qué lista le
       pasa) y así debe seguir. `sinSala` mira **solo** los servicios que
       restringen la sala (`equipamientoRequerido !== null`, o `salaIds`
       distinto de `null`/ausente): uno sin equipamiento y sin lista no sale
       nunca, haya o no salas.
    2. La ruta `GET` no cambia de código: ya hace
       `{ servicios, ...avisosDeServicios(...) }`, así que `sinEspecialidad`
       sale en el nivel superior de la respuesta. Actualiza solo su
       comentario, que nombra dos avisos.
    3. Tres casos de `tests/unit/profesionales-servicios.test.ts` cambian,
       como dice [plan § 8.1](plan.md#81-pruebas-de-la-075-cuyas-afirmaciones-cambian)
       (las tres primeras filas): un tipo sin especialidad con **ningún**
       profesional activo ahora sale en `sinProfesional`, y la respuesta
       gana `sinEspecialidad`. Nada más de ese archivo.
  - **Prueba**: los dos casos; y uno de equivalencia: con
    `serviciosExcluidos` ausente, `salaIds` ausente y **al menos un
    profesional activo**, `sinProfesional` y `sinSala` valen lo mismo que
    con el código de antes (un tipo con especialidad que nadie tiene → en
    `sinProfesional`; uno que exige un equipamiento que ninguna sala activa
    tiene → en `sinSala`; uno sin especialidad ni equipamiento → en ninguna
    de las dos, también con `salas: []`).

- [x] **T07** [ES1, ES2, ES3] · Pantalla de tipos de cita, por especialidad. *Necesita: T05, T06*
  - **Entrega**, en 2 commits (solo `src/components/agenda/servicios-client.tsx`):
    - [x] **T07a** · grupos, «Lo atienden» y el aviso de «Sin especialidad» · commit `feat(079): los tipos de cita se ven agrupados por especialidad`
    - [x] **T07b** · «Agregar especialidad», «Renombrar» y «Borrar» · commit `feat(079): las especialidades se gestionan desde Tipos de cita`
  - **Qué hacer**: [plan § 7.1](plan.md#71-ajustes--tipos-de-cita-servicios-clienttsx),
    sin los campos nuevos del formulario ni «Duplicar» (son de la T21).
    - T07a: la pantalla pide además `GET /api/agenda/profesionales`. Pinta
      con `agruparPorEspecialidad`. Cada bloque lleva
      `data-testid="grupo-especialidad"` y `data-especialidad` (el id, o
      `sin`). Los avisos por fila de hoy se conservan.
    - T07b: las tres acciones llaman a las rutas que ya existen
      (`POST /api/agenda/especialidades`, `PATCH` y `DELETE …/{id}`), con
      `pedir` y `Dialogo` de `catalogo-ui.tsx`. Mira cómo crea una
      especialidad hoy `profesionales-client.tsx` («Otra especialidad») y
      reutiliza su forma. `409 en_uso` → el texto del plan.
  - **Prueba**: `pnpm typecheck && pnpm lint`; la sección `tipos` del guion de
    pantallas (T11b) en la Q04.
  - **Hecho cuando**: con una sola especialidad sin tipos, la pantalla
    muestra su grupo vacío con «Agregar {tipo de cita}».

- [x] **T08** [ES4] · La ficha del doctor lista lo que atiende. *Necesita: T07*
  - **Entrega** · archivo: `src/components/agenda/profesionales-client.tsx` · commit `feat(079): la ficha del doctor lista los tipos de cita de sus especialidades`
  - **Qué hacer**: el formulario pide además `GET /api/agenda/servicios`.
    Debajo de cada especialidad **marcada**, el texto «Atiende: {nombres}»
    con sus tipos activos (o «Todavía no tiene {tipos de cita}.»). Al final,
    «Sin especialidad: {nombres}» con los tipos que no tienen. La ayuda:
    «Atiende todo lo de sus especialidades.» (la frase «Desmarca lo que no
    hace.» entra en la T16). Sin casillas todavía.
  - **Prueba**: `pnpm typecheck && pnpm lint`; la sección `ficha` (T11b).

- [x] **T09** [P] [ES6] · El horario solo deja elegir lo que el doctor hace. *Necesita: T05*
  - **Entrega**, en 2 commits:
    - [x] **T09a** · `src/server/agenda/profesionales/atencion.ts`, `src/server/agenda/profesionales/horario-http.ts`, `src/app/api/agenda/profesionales/[id]/franjas/route.ts`, `tests/unit/tipos-de-cita-horario.test.ts`, `tests/unit/profesionales-lecturas-organizacion.test.ts` (un caso), `tests/unit/profesionales-proponer.test.ts` (el ayudante `referencias`) · commit `feat(079): el horario rechaza tipos de cita que el doctor no atiende`
    - [x] **T09b** · `src/components/agenda/horario-profesional.tsx` · commit `feat(079): «Solo algunos» lista solo lo que el doctor atiende`
  - **Casos con nombre**: `079 ES6 una franja con un tipo que el doctor no atiende se rechaza`;
    `079 ES6 el horario devuelve los tipos que el doctor atiende`.
  - **Qué hacer**
    - T09a: crea `atencion.ts` ([plan § 6.4](plan.md#64-atencionts-nuevo)),
      completo: `leerAtencion` ya lee `profesionalServicioExcluido` (la
      tabla existe desde la T03, vacía).
      `referenciasInvalidas(organizationId, franjas, profesionalId)`:
      después de sus dos comprobaciones de hoy, y **solo si** alguna franja
      trae `servicioIds`, si algún id no está en
      `serviciosAtendidosPor(...)`, devuelve «Uno de los tipos de cita no lo
      atiende esta persona». La ruta `PUT` le pasa `id`; la ruta `GET` añade
      `servicioIdsAtendidos` a su respuesta. `serviciosAtendidosPor` no mira
      si el doctor está activo (plan § 6.4).
      Dos pruebas de la 075 llaman a esta función y hay que ponerlas al día
      ([plan § 8.1](plan.md#81-pruebas-de-la-075-cuyas-afirmaciones-cambian),
      filas de `profesionales-lecturas-organizacion.test.ts` —caso
      «horario-http: referenciasInvalidas…»— y de
      `profesionales-proponer.test.ts` —ayudante `referencias()`—).
    - T09b: en `cargar`, guarda `h.json.servicioIdsAtendidos` y filtra con
      él tanto la lista de «Solo algunos» como los `servicioIds` de cada
      franja (donde hoy filtra por `activos`). Si la respuesta no lo trae
      (un servidor viejo), no filtra.
  - **Prueba**: T09a con `vi.mock` de `@/lib/db` (patrón
    `db-falsa-075.ts`): doctor con Diseño de sonrisa, franja con un tipo de
    Ortodoncia → la frase; con uno de Diseño de sonrisa → `null`; con uno sin
    especialidad → `null`.

- [x] **T10** [P] [ES7] · «Agendar» lista solo a quien hace ese tipo. *Necesita: T05*
  - **Entrega**, en 2 commits:
    - [x] **T10a** · `src/app/api/calendar/availability/route.ts`, `tests/unit/tipos-de-cita-api-interna.test.ts`, `tests/unit/profesionales-api-interna.test.ts` (un caso) · commit `feat(079): la disponibilidad dice qué doctores atienden cada tipo de cita`
    - [x] **T10b** · `src/components/inbox/agendar-hilo.tsx`, `src/components/bookings/selector-horario.tsx` (`opcionesAgenda`) · commit `feat(079): el selector de doctor al agendar lista solo a quien hace ese tipo`
  - **Casos con nombre**: `079 ES7 cada tipo lista solo a los doctores que lo atienden, en su orden`.
  - **Qué hacer**
    - T10a: en `opciones.servicios`, cada elemento gana `especialidad`
      (`{ id, nombre } | null`) y `profesionalIds`
      (`profesionalesDelServicio(s, profesionales)`). La ruta ya llama a
      `listarServicios` y `listarProfesionales` cuando el modo está
      encendido: léelos **una vez** y reutilízalos para las dos listas.
      `opciones.profesionales` no cambia. Con el interruptor apagado
      `opciones.servicios` sigue siendo `[]`. El caso «opciones lleva
      modoProfesional, los servicios y los profesionales activos» de
      `tests/unit/profesionales-api-interna.test.ts` afirma con `toEqual` la
      forma exacta: añade a cada servicio esperado su `especialidad` y su
      `profesionalIds` (plan § 8.1).
    - T10b: primero, en `src/components/bookings/selector-horario.tsx`, los
      elementos de `opcionesAgenda.servicios` ganan
      `especialidad: z.object({ id: z.string(), nombre: z.string() }).nullish()`
      y `profesionalIds: z.array(z.string()).optional()`
      ([contrato § 3.1](contracts/tipos-de-cita.md#31-get-apicalendaravailability)):
      es un esquema Zod cerrado y, sin eso, `profesionalIds` no llega al
      diálogo. Después, el `<select id="agendar-profesional">` muestra solo
      los doctores cuyo id está en `profesionalIds` del tipo elegido (si el
      tipo no trae la lista, todos, como hoy). Al cambiar de tipo, si el
      doctor elegido no está, vuelve a `""` (la opción «El que toque», que no
      cambia de nombre).
  - **Prueba**: T10a con el patrón de
    `tests/unit/profesionales-api-interna.test.ts`.

- [x] **T11** [ES1–ES4, ES6, ES7] · Guiones de la fase 1. *Necesita: T07–T10*
  - **Entrega**, en 2 commits:
    - [x] **T11a** · `scripts/e2e-tipos-de-cita.mjs`, `package.json` · sección `grupos` · commit `test(079): guion E2E, sección grupos`
    - [x] **T11b** · `scripts/e2e-tipos-de-cita-pantallas.mjs`, `package.json` · secciones `tipos` (filas ES1–ES3), `ficha` (filas ES4), `horario` (primera fila) y `agendar` (filas ES7) · commit `test(079): guion E2E de pantallas, fase 1`
  - **Qué hacer**: [e2e.md § 4.1](e2e.md#41-scriptse2e-tipos-de-citamjs) y
    [§ 4.2](e2e.md#42-scriptse2e-tipos-de-cita-pantallasmjs). Deja ya
    escrita la lista completa de secciones de cada guion; las que aún no
    tienen código llaman a `omitir("<sección>: fase posterior")`. Las filas
    de una sección que son de una fase posterior se añaden en su tarea
    (T17, T23, T30). En `package.json`:
    `"test:e2e:tipos-de-cita"` y `"test:e2e:tipos-de-cita-pantallas"`, con la
    forma de los `test:e2e:profesionales*`.
  - **Hecho cuando**: `node --check` de los dos sale 0.

- [x] **Q04** · Fase 1 — hito H1. *Necesita: T05–T11*
  1. `sh scratch/commits-079.sh T05 T06 T07 T08 T09 T10 T11` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/tipos-de-cita-atencion.test.ts tests/unit/tipos-de-cita-servicios.test.ts tests/unit/tipos-de-cita-horario.test.ts tests/unit/tipos-de-cita-api-interna.test.ts`
     → `4 passed` en archivos.
  4. `sh scratch/base-079.sh > /dev/null && sh scratch/app-079.sh scratch/app-q04.log` → `health=200`.
  5. `sh scratch/correr-079.sh e2e-tipos-de-cita q04-api grupos` → dos líneas `exit=0 fallos=0`.
  6. `sh scratch/parar-079.sh` → `0`.
     `sh scratch/pantallas-079.sh q04-pantallas tipos,ficha,horario,agendar` → dos líneas `exit=0 fallos=0`.
  7. `grep -c "  OK  ES1 hay un grupo por especialidad con sus tipos" scratch/q04-pantallas-1.log` → `1`.
  8. `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0`. `git status --short` → vacío.

---

## Fase 2 · Exclusiones [ES5, ES8] — hito H2

- [x] **T12** [ES5, RG1] · El motor respeta las exclusiones. *Necesita: Q04*
  - **Entrega** · archivos: `src/server/agenda/profesionales/motor.ts`, `tests/unit/tipos-de-cita-motor.test.ts` · commit `feat(079): el motor no ofrece al doctor que no atiende ese tipo de cita`
  - **Casos con nombre**: `079 ES5 el motor no ofrece al doctor que lo tiene excluido`;
    `079 RG1 sin exclusiones, sin lista de salas y con el orden copiado el motor decide igual`.
  - **Qué hacer**: en `motor.ts`, los tres tipos de
    [plan § 5.1](plan.md#51-tipos-motorts) (los cuatro campos nuevos,
    **opcionales**) y `profesionalesAptos` con `atiendeServicio`
    ([§ 5.2.1](plan.md#52-funciones-que-cambian-motorts)). Nada más de
    `motor.ts` en esta tarea.
  - **Prueba**: `tests/unit/tipos-de-cita-motor.test.ts`, armando la entrada
    como `tests/unit/profesionales-motor.test.ts`:
    - Ruiz y Gómez con la especialidad; Ruiz con el servicio en
      `serviciosExcluidos` → `calcularHuecos` no devuelve ninguna hora de
      Ruiz, y sí las de Gómez.
    - Servicio sin especialidad y Ruiz lo excluye → igual.
    - `079 RG1 …`: toma una entrada con dos doctores, dos salas y citas;
      calcula; añade `serviciosExcluidos: []`, `peso: 1`,
      `servicio.salaIds: null` y `semilla: "x"` → la salida es
      `toEqual` a la primera. (El caso crece en T19a y T25b: mismo nombre.)
  - **Hecho cuando**: las pruebas `profesionales-motor*.test.ts` siguen en
    verde **sin tocarlas**.

- [x] **T13** [ES5, PF3] · La carga lleva al motor exclusiones, orden y peso. *Necesita: T12*
  - **Entrega** · archivos: `src/server/agenda/profesionales/carga.ts`, `tests/unit/tipos-de-cita-carga.test.ts`, `tests/unit/profesionales-carga.test.ts` (un caso) · commit `feat(079): la carga del motor lee exclusiones y el orden por especialidad`
  - **Casos con nombre**: `079 PF3 el orden efectivo es el de la especialidad del tipo`;
    `079 ES5 las exclusiones de ese tipo llegan al motor`.
  - **Qué hacer**: [plan § 5.4](plan.md#54-cargats), puntos 2 a 4 (el 1 y el
    5, `salaIds`, son de la T19a). La consulta nueva va **al final** del
    `Promise.all`. `tests/unit/profesionales-carga.test.ts` registra sus
    filas **por tabla** (`falsa.con`), no en orden, y una tabla sin
    registrar devuelve `[]`: la consulta nueva no le estorba. Lo que sí
    cambia es **un caso** de esa prueba, «los profesionales salen con sus
    especialidades y ordenados por orden», que afirma con `toEqual` cada
    profesional: los dos esperados ganan `serviciosExcluidos: []` y
    `peso: 1` (plan § 8.1). `armarProfesionalesMotor` devuelve los
    profesionales **en el orden en que llegan** (`cargarEntrada` ya los
    ordena con `porOrden`); no los reordena.
  - **Prueba**: `armarProfesionalesMotor`, pura:
    - servicio con `esp_a`; Ruiz (`orden` general 1; enlace `esp_a` orden 2,
      peso 30) y Gómez (general 2; enlace `esp_a` orden 1, peso 70) → Ruiz
      `orden 2, peso 30`; Gómez `orden 1, peso 70`.
    - servicio sin especialidad → los dos con su `orden` general y `peso 1`.
    - servicio con `esp_b` y un doctor sin ese enlace → su `orden` general
      (no es apto, pero no debe lanzar).
    - `excluidos` de otro doctor no se le pegan a este.

- [x] **T14** [ES5] · Reservar con un doctor que no atiende el tipo se rechaza. *Necesita: T13, T09*
  - **Entrega** · archivos: `src/server/agenda/profesionales/reserva.ts`, `tests/unit/tipos-de-cita-reserva.test.ts` · commit `feat(079): reservar exige que el doctor atienda ese tipo de cita`
  - **Casos con nombre**: `079 ES5 reservar con un doctor que lo tiene excluido se rechaza`.
  - **Qué hacer**: `profesionalHaceElServicio`
    ([plan § 5.6.3](plan.md#56-reservats)): `leerAtencion` + `atiendeServicio`.
    `null` (no existe o inactivo) → `false`.
  - **Prueba**: con el patrón de `tests/unit/profesionales-reserva.test.ts`:
    `resolverRecursos` con un doctor que tiene la especialidad y el servicio
    excluido → lanza `BookingError` `invalid`, «Ese profesional no hace ese
    servicio.», y **no** llama a `buscarHueco`. Esa prueba de la 075 sigue en
    verde (ajusta solo sus simulaciones si leía `profesionalEspecialidad`
    directo).

- [x] **T15** [ES5, PF3, RG2] · El catálogo guarda exclusiones y no pierde el orden. *Necesita: T13*
  - **Entrega**, en 2 commits:
    - [x] **T15a** · `src/lib/agenda-profesionales.ts`, `src/server/agenda/profesionales/validacion.ts`, `src/server/agenda/profesionales/errores.ts`, `src/server/agenda/profesionales/profesionales.ts` (`cargar`), las pruebas de la regla 12, `tests/unit/profesionales-catalogo-api.test.ts` (un caso), `tests/unit/profesionales-lecturas-organizacion.test.ts` (un caso) · commit `feat(079): el doctor trae sus exclusiones y su lugar en cada especialidad`
    - [x] **T15b** · `src/server/agenda/profesionales/profesionales.ts` (`crearProfesional`, `editarProfesional`), `tests/unit/tipos-de-cita-profesionales.test.ts`, `tests/unit/profesionales-catalogo-api.test.ts` (un caso) · commit `feat(079): guardar exclusiones por doctor sin perder el orden de sus especialidades`
  - **Casos con nombre**: `079 ES5 serviciosExcluidos reemplaza el conjunto`;
    `079 PF3 editar especialidades conserva orden y peso`;
    `079 PF3 un enlace nuevo entra al final con peso 1`;
    `079 RG2 un servicio de otra organización cuenta como inexistente al excluir`.
  - **Qué hacer**
    - T15a: `ProfesionalDto` del [contrato § 1](contracts/tipos-de-cita.md#1-tipos-compartidos-srclibagenda-profesionalests);
      `serviciosExcluidos` en `profesionalCrearSchema`
      ([§ 2.2](contracts/tipos-de-cita.md#22-doctores)); los códigos
      `servicio_invalido` y `lista_desactualizada` en `ERRORES_CATALOGO`
      ([§ 6](contracts/tipos-de-cita.md#6-códigos-de-error-nuevos)) —los
      otros tres entran en la T18a—; `cargar()` lee `orden` y `peso` de cada
      enlace y los `serviciosExcluidos` (una consulta más, con `scoped()`),
      y ordena `especialidades` por nombre como hoy. Dos casos de la 075
      afirman la forma exacta de lo que `cargar()` lee y devuelve y se ponen
      al día ([plan § 8.1](plan.md#81-pruebas-de-la-075-cuyas-afirmaciones-cambian)):
      «cualquier sesión lee los activos, con sus especialidades y su cuenta»
      (`profesionales-catalogo-api.test.ts`) y «profesionales: la lista lee…»
      (`profesionales-lecturas-organizacion.test.ts`).
    - T15b: [plan § 6.2](plan.md#62-profesionalests). El `max + 1` de un
      enlace nuevo se calcula dentro de la transacción, por especialidad,
      **en JavaScript**: una sola lectura de las filas de
      `profesional_especialidad` de la organización; de ellas salen los
      enlaces actuales del doctor (filtrando por `profesionalId`) y el mayor
      `orden` de cada especialidad (filtrando por `especialidadId`; 0 si no
      hay ninguna). La base falsa no interpreta `where` ni `max()`.
      Los ids de `serviciosExcluidos` se validan con una consulta a
      `servicio` (`scoped()` + `inArray`), **solo si vienen**: si falta
      alguno, `servicio_invalido`. `ResultadoProfesional.error` ya admite
      cualquier `CodigoCatalogo` menos `con_citas`: no hay que tocarlo. El
      caso «edita el nombre, el orden y las especialidades (200)» de
      `profesionales-catalogo-api.test.ts` cambia como dice plan § 8.1.
  - **Prueba**: con `db-falsa-075.ts` (`escrituras`):
    - `PATCH` con `especialidadIds: [a, b]` cuando ya tiene `a` (orden 4,
      peso 60) → **ningún** `delete` ni `update` sobre el enlace `a`; un
      `insert` de `b` con `orden = max + 1` y `peso: 1`.
    - `PATCH` con `especialidadIds: [b]` → se borra `a`.
    - `serviciosExcluidos: [s1]` y luego `[s2]` → al final solo `s2`.
    - `serviciosExcluidos: ["srv_de_otra"]` (la consulta no lo encuentra) →
      `servicio_invalido`, sin escrituras.
    - Sin `especialidadIds` ni `serviciosExcluidos` → no se toca ninguna de
      las dos tablas.

- [x] **T16** [ES5] · Casillas en la ficha del doctor. *Necesita: T15, T08*
  - **Entrega** · archivo: `src/components/agenda/profesionales-client.tsx` · commit `feat(079): desmarcar un tipo de cita en la ficha del doctor`
  - **Qué hacer**: [plan § 7.2](plan.md#72-ajustes--doctores-profesionales-clienttsx),
    primer bloque: el texto «Atiende: …» de la T08 pasa a casillas
    (`aria-label="{especialidad}: {tipo}"`; grupo «Sin especialidad» con
    `aria-label="Sin especialidad: {tipo}"`). El estado del formulario guarda
    el conjunto de excluidos; «Guardar» manda `serviciosExcluidos`. Al
    desmarcar una **especialidad**, sus casillas desaparecen pero las
    exclusiones que tuviera se conservan en lo que se envía. Ayuda completa:
    «Atiende todo lo de sus especialidades. Desmarca lo que no hace.»
  - **Prueba**: `pnpm typecheck && pnpm lint`; sección `ficha` (T17b).

- [x] **T17** [ES5, ES6, ES8, TC5, RG2] · Guiones de la fase 2. *Necesita: T12–T16*
  - **Entrega**, en 2 commits:
    - [x] **T17a** · `scripts/e2e-tipos-de-cita.mjs` · sección `exclusiones` (sin la fila `TC5`, que entra en la T23a, y con la fila `RG2 … orden` en `omitir`) · commit `test(079): guion E2E, sección exclusiones`
    - [x] **T17b** · `scripts/e2e-tipos-de-cita-pantallas.mjs` · filas ES5 de `ficha`, las dos filas `ES4` de `ficha` **reescritas** con casillas (la T16 quitó el texto «Atiende: …» que buscaban), segunda fila de `horario`, fila `ES8` de `tipos` · commit `test(079): guion E2E de pantallas, fase 2`
  - **Qué hacer**: [e2e.md § 4.1 `exclusiones`](e2e.md#exclusiones-fase-2) y
    las filas marcadas «fase 2» de § 4.2. La organización de control se
    inserta por SQL como dice [e2e.md § 3](e2e.md#3-datos).

- [x] **Q05** · Fase 2 — hito H2. *Necesita: T12–T17*
  1. `sh scratch/commits-079.sh T12 T13 T14 T15 T16 T17` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/tipos-de-cita-motor.test.ts tests/unit/tipos-de-cita-carga.test.ts tests/unit/tipos-de-cita-reserva.test.ts tests/unit/tipos-de-cita-profesionales.test.ts tests/unit/profesionales-motor.test.ts tests/unit/profesionales-carga.test.ts tests/unit/profesionales-reserva.test.ts`
     → `7 passed` en archivos.
  4. `git diff "$(cat scratch/inicio-079.txt)"..HEAD --stat -- tests/unit/profesionales-motor.test.ts tests/unit/profesionales-motor-eleccion.test.ts tests/unit/profesionales-motor-base.test.ts`
     → vacío (las pruebas del motor de la 075 no se tocaron).
  5. `sh scratch/base-079.sh > /dev/null && sh scratch/app-079.sh scratch/app-q05.log` → `health=200`.
  6. Primero, sobre la base recién creada, el catálogo y el motor de la 075
     (siguen igual con los enlaces sin reinsertar):
     `sh scratch/correr-079.sh e2e-profesionales q05-075 catalogo,motor` → dos
     líneas `exit=…` con el mismo número de `fallos` que
     `grep -c "  FAIL" scratch/q02-profesionales.fallos` o menos (en verde: `fallos=0`).
  7. `sh scratch/correr-079.sh e2e-tipos-de-cita q05-api grupos,exclusiones` → dos líneas `exit=0 fallos=0`.
  8. `sh scratch/parar-079.sh` → `0`.
     `sh scratch/pantallas-079.sh q05-pantallas tipos,ficha,horario,agendar` → dos líneas `exit=0 fallos=0`.
  9. `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0`.

---

## Fase 3 · Detalles del tipo de cita [TC1–TC6, AN1, AN2, AN4] — hito H3

- [x] **T18** [TC1–TC5] · El tipo de cita guarda precio, sesiones, consultorios y «oculto». *Necesita: Q05*
  - **Entrega**, en 2 commits:
    - [x] **T18a** · `src/lib/agenda-profesionales.ts` (`ServicioDto`), `src/server/agenda/profesionales/validacion.ts`, `src/server/agenda/profesionales/errores.ts`, `src/server/agenda/profesionales/servicios.ts` (`columnas`, `FilaServicio`, `aDto`, `CodigoServicio`), `src/app/api/agenda/servicios/route.ts` (`POST`), las pruebas de la regla 12 · commit `feat(079): el tipo de cita trae precio, sesiones, consultorios y si está oculto`
    - [x] **T18b** · `src/server/agenda/profesionales/servicios.ts` (`crearServicio`, `editarServicio`), `tests/unit/tipos-de-cita-servicios.test.ts` · commit `feat(079): reglas al guardar un tipo de cita oculto, con consultorios o duplicado`
  - **Casos con nombre**: `079 TC1 el precio se guarda en centavos y vacío es null`;
    `079 TC2 las sesiones admiten de 1 a 99 o vacío`;
    `079 TC3 un consultorio inactivo o de otra organización se rechaza`;
    `079 TC4 ocultar al agente fuerza que lo agende el personal`;
    `079 TC4 el tipo por defecto no se puede ocultar`;
    `079 TC5 duplicar copia las exclusiones del original`.
  - **Qué hacer**
    - T18a: `ServicioDto` y los campos de `servicioCrearSchema` del
      [contrato § 1 y § 2.1](contracts/tipos-de-cita.md#21-tipos-de-cita);
      los códigos `sala_invalida`, `oculto_predeterminado` y
      `oculto_al_agente` en `ERRORES_CATALOGO`; y esos tres **más
      `servicio_invalido`** (que entró en `ERRORES_CATALOGO` en la T15a) en
      `CodigoServicio`, que es un `Extract<CodigoCatalogo, …>` con una lista
      cerrada: sin añadirlos, `crearServicio` no puede devolverlos.
      `copiarExclusionesDe` va en un esquema aparte,
      `servicioCrearConCopiaSchema = servicioCrearSchema.extend({ copiarExclusionesDe: z.string().min(1).optional() })`,
      exportado de `validacion.ts`; así `servicioEditarSchema` no lo hereda.
      El `POST` de `src/app/api/agenda/servicios/route.ts` pasa a validar
      con él (hoy importa `servicioCrearSchema`), y el parámetro de
      `crearServicio` pasa a ser `z.infer<typeof servicioCrearConCopiaSchema>`.
    - T18b: las reglas 1 a 5 del contrato § 2.1, **en este orden** dentro de
      la transacción: (a) calcula el estado final de `ocultoAlAgente`,
      `agendablePorAgente` y `predeterminado` (lo que viene sobre lo que
      hay); (b) oculto **y** por defecto → `oculto_predeterminado`; (c)
      **ya** oculto **y** `agendablePorAgente: true` pedido en esta petición,
      sin mandar `ocultoAlAgente` → `oculto_al_agente` (si la petición trae
      `ocultoAlAgente: true` gana la regla 1 del contrato: se fuerza a
      `false`); (d) si queda oculto, escribe
      `agendablePorAgente = false`; (e) `salaIds`: `[]` → `null`; si no es
      `null`, todos deben estar entre las salas activas de la organización
      (`scoped()` + `inArray` + `activa`), o `sala_invalida`; (f) al crear
      con `copiarExclusionesDe`: comprueba que ese servicio existe en la
      organización (`servicio_invalido`) y copia sus filas de
      `profesionalServicioExcluido` con el id nuevo: **lee** las filas del
      original con un `select` y, si hay alguna, las escribe con **un**
      `insert(...).values([...])`. No uses `insert().select()`: la base
      falsa no lo tiene. En el `catch`, si
      `restriccionViolada(err) === "servicio_oculto_ck"` → `oculto_predeterminado`.
  - **Prueba**: con `db-falsa-075.ts`. Además de los seis casos:
    `precioCentavos: 2_500_000_000` pasa el esquema; `-1` y `1.5` no;
    `sesiones: 0` y `100` no; `salaIds` con un id repetido no;
    `editarServicio` con `{ ocultoAlAgente: false, agendablePorAgente: true }`
    sobre un oculto → los dos se guardan.
  - **Hecho cuando**: `tests/unit/profesionales-servicios.test.ts` sigue en
    verde, con los campos nuevos en sus datos (regla 12) y los tres casos que
    cambió la T06.

- [x] **T19** [TC3, TC6] · El motor respeta los consultorios del tipo. *Necesita: T18*
  - **Entrega**, en 2 commits:
    - [x] **T19a** · `src/server/agenda/profesionales/motor.ts` (`elegirSala`, `calcularHuecos`), `src/server/agenda/profesionales/carga.ts`, `tests/unit/tipos-de-cita-motor.test.ts`, `tests/unit/tipos-de-cita-carga.test.ts` · commit `feat(079): el motor solo asigna consultorios de la lista del tipo de cita`
    - [x] **T19b** · `src/server/agenda/profesionales/reserva.ts` (`leerServicio`, `quienesPueden`), `src/server/agenda/profesionales/servicios.ts` (`avisosDeServicios`), `tests/unit/tipos-de-cita-reserva.test.ts`, `tests/unit/tipos-de-cita-servicios.test.ts` · commit `feat(079): reasignar y los avisos respetan los consultorios del tipo de cita`
  - **Casos con nombre**: `079 TC3 con lista de salas solo se elige una de la lista`;
    `079 TC6 con paso 20 un tipo de 90 minutos ofrece horas de 90 minutos`;
    `079 TC3 al reasignar solo se ofrecen salas que sirven para el tipo`;
    `079 TC3 un tipo sin sala activa en su lista sale en sinSala`.
  - **Qué hacer**
    - T19a: [plan § 5.2.2](plan.md#52-funciones-que-cambian-motorts) y
      [§ 5.4](plan.md#54-cargats) puntos 1 y 5. La 078 va antes y ya cambió
      `elegirSala`: recibe además `soloSalaId` (el consultorio fijo de una
      fecha), `profesionalId` y `reservasSala` (no ofrece una sala
      `reservadaParaOtro`). Añade tu filtro a los suyos **sin quitar
      ninguno**, con el nombre `salaIds`, y añade a la prueba el caso «sala
      fija (`soloSalaId`) fuera de la lista → `null`»
      ([plan § 9](plan.md#9-convivencia-con-las-otras-specs)). Si
      `grep -n "soloSalaId" src/server/agenda/profesionales/motor.ts` no
      imprime nada, la 078 no está en la rama: **para** y avisa.
    - T19b: `leerServicio` devuelve `salaIds` (y `ocultoAlAgente`, que usa
      la T20) en sus dos ramas; `quienesPueden` filtra las salas con
      `salaAdmiteServicio(s, entrada.servicio)` en lugar de comparar solo el
      equipamiento, **sin quitar** lo que la 078 le añadió (no ofrecer una
      sala reservada para otro doctor); `avisosDeServicios.sinSala` ya usa
      `salaAdmiteServicio` desde la T06: aquí solo se añade su caso.
  - **Prueba**
    - `elegirSala`: Consultorio 1 (orden 1) y 2 (orden 2) libres,
      `salaIds: [c2]` → el 2; `salaIds: [c2]` con el 2 ocupado → `null`
      aunque el 1 esté libre; `salaIds: null` o ausente → el 1 (como hoy);
      lista con el 2 y equipamiento que solo tiene el 1 → `null`.
    - `079 TC6 …`: `calcularHuecos` con `pasoMinutos: 20`, un servicio de
      90 min y una franja 08:00–12:00 → ocho horas (08:00, 08:20, 08:40,
      09:00, 09:20, 09:40, 10:00 y 10:20; a las 10:40 ya no cabe) y cada una
      dura 90 min. Este caso **ya pasa** antes de tu código: protege lo que
      el punto D del feedback temía.
    - `quienesPueden`: cita en el Consultorio 2, tipo con `salaIds: [c2]` y
      el 1 libre → `salaIds` de la respuesta vacío.
    - Amplía `079 RG1 …` con `servicio.salaIds: null`.

- [x] **T20** [TC4, AN1, AN2, RG6] · El agente no ve ni agenda un tipo oculto. *Necesita: T18, T19*
  - **Entrega** · archivos: `src/server/agenda/profesionales/contexto.ts`, `src/app/api/bot/availability/route.ts`, `src/server/agenda/profesionales/reserva.ts` (`resolverRecursos`), `tests/unit/tipos-de-cita-cerebro.test.ts`, `tests/unit/tipos-de-cita-reserva.test.ts` · commit `feat(079): un tipo de cita oculto no llega al agente ni se deja agendar por él`
  - **Casos con nombre**: `079 AN2 un tipo oculto no sale en el contexto`;
    `079 AN1 ni precio ni sesiones ni salas viajan al cerebro`;
    `079 RG6 las llaves de un servicio en el contexto no cambian`;
    `079 AN2 pedir horas de un tipo oculto responde servicio_invalido`;
    `079 AN2 el agente no reserva un tipo oculto`;
    `079 TC4 el personal sí reserva un tipo oculto`.
  - **Qué hacer**: [plan § 6.5](plan.md#65-el-cerebro) y
    [§ 5.6.2](plan.md#56-reservats). Tres líneas de filtro; el `map` de
    `catalogoParaCerebro` no se toca. En `resolverRecursos`, la guarda del
    tipo oculto va **antes** de la de «Ese servicio lo agenda el personal.»:
    un tipo oculto tiene siempre `agendablePorAgente = false`, así que
    detrás de ella nunca se llegaría.
    **Si la 077 ya está en la rama** (`grep -rn "ofertaVigente" src/server | head -1`
    imprime algo): comprueba que su `especialidad` se escribe dentro de ese
    `map` (después de tu filtro) y que `ofertaVigente` sale `null` cuando el
    tipo de la oferta está oculto; añade un caso para cada cosa
    (`079 AN2 ofertaVigente es null si el tipo está oculto`). Si no está,
    anótalo aquí: lo comprobará quien fusione la 077.
  - **Prueba**
    - `tipos-de-cita-cerebro.test.ts`, con el patrón de
      `tests/unit/profesionales-contexto.test.ts` y
      `profesionales-bot-availability.test.ts`: dos servicios, uno oculto
      con precio y sesiones → `catalogoParaCerebro().servicios` tiene uno;
      `Object.keys` de ese elemento, ordenadas, son exactamente las de
      `ServicioEnContexto` en `docs/openapi.json` (léelas como hace la
      prueba de la 075); `JSON.stringify` del catálogo no contiene `precio`,
      `sesiones` ni `sala`. La ruta de horas con `servicioId` del oculto →
      `slots: []` y `query.motivoVacio === "servicio_invalido"`, y
      `huecosProfesional` **no** se llama.
    - `tipos-de-cita-reserva.test.ts`: `resolverRecursos` con
      `porAgente: true` y servicio oculto → `BookingError` `invalid`, «Ese
      servicio no existe.»; con `porAgente: false` → sigue hasta
      `buscarHueco`.

- [x] **T21** [TC1–TC5, ES8] · Pantalla: campos nuevos y «Duplicar». *Necesita: T18, T07*
  - **Entrega**, en 2 commits:
    - [x] **T21a** · `src/lib/agenda-profesionales.ts` (`textoSesiones`, `textoDelDetalleDelTipo`), `src/components/agenda/servicios-client.tsx`, `src/app/(app)/settings/servicios/page.tsx`, `tests/unit/tipos-de-cita-textos.test.ts` · formulario (Precio, Sesiones, Dónde se hace, Ocultar al agente) y fila · commit `feat(079): precio, sesiones, consultorios y «oculto al agente» en el tipo de cita`
    - [x] **T21b** · `src/components/agenda/servicios-client.tsx` · «Duplicar» y los dos avisos nuevos · commit `feat(079): duplicar un tipo de cita`
  - **Casos con nombre**: `079 TC2 una sesión se dice en singular`.
  - **Qué hacer**: [plan § 7.1](plan.md#71-ajustes--tipos-de-cita-servicios-clienttsx),
    lo que dejó fuera la T07. Las sesiones se escriben «1 sesión» cuando es una
    y «{n} sesiones» en los demás casos, con un solo ayudante (`textoSesiones`). La página pasa `moneda` como prop:
    `const { currency } = await getBranding(session.organizationId);` (de
    `@/server/branding`, como `src/app/(app)/layout.tsx`) y
    `<ServiciosClient moneda={currency} />`; hoy `ServiciosClient` no recibe
    props. El precio se convierte con `parseMoneyToCents` y se muestra con
    `formatMoneyCents` (`src/lib/money.ts`); no escribas otro formateador.
    Orden en el formulario: vacío (tras `trim()`) → `null`; si no,
    `parseMoneyToCents`; si da `null` **o un número negativo** → «Escribe un
    precio o déjalo vacío.» y no se envía (`parseMoneyToCents("-5")` es
    `-500`: el signo pasa).
  - **Prueba**: `pnpm typecheck && pnpm lint`; filas `TC…` de la sección
    `tipos` (T23b).

- [x] **T22** [TC1, TC2] · Recepción ve el precio y las sesiones al agendar. *Necesita: T18, T10*
  - **Entrega** · archivos: `src/app/api/calendar/availability/route.ts`, `src/components/inbox/agendar-hilo.tsx`, `src/components/bookings/selector-horario.tsx` (`opcionesAgenda`), `tests/unit/tipos-de-cita-api-interna.test.ts`, `tests/unit/profesionales-api-interna.test.ts` (un `vi.mock` y un caso) · commit `feat(079): al agendar se ve el precio y las sesiones del tipo de cita`
  - **Casos con nombre**: `079 TC1 recepción recibe precio, sesiones y moneda`.
  - **Qué hacer**: `opciones.moneda` (la del negocio, con `getBranding`) y
    `precioCentavos` y `sesiones` en cada elemento de `opciones.servicios`
    ([contrato § 3.1](contracts/tipos-de-cita.md#31-get-apicalendaravailability)).
    La ruta llama a `getBranding(session.organizationId)` **solo con el
    modo encendido** (con él apagado `opciones` no lleva `moneda`).
    En `src/components/bookings/selector-horario.tsx`, `opcionesAgenda` gana
    `moneda: z.string().optional()` y cada servicio
    `precioCentavos: z.number().nullish()` y `sesiones: z.number().nullish()`
    (sin eso Zod los descarta y el diálogo no los ve).
    En el diálogo, la línea `data-testid="agendar-detalle"` de
    [plan § 7.5](plan.md#75-agendar-agendar-hilotsx).
    `tests/unit/profesionales-api-interna.test.ts` no simula
    `@/server/branding`: añádele
    `vi.mock("@/server/branding", () => ({ getBranding: async () => ({ currency: "COP" }) }))`
    y pon al día su caso «opciones lleva modoProfesional, los servicios y
    los profesionales activos» (`moneda`, `precioCentavos`, `sesiones`;
    plan § 8.1). Tu prueba nueva necesita el mismo `vi.mock`.
  - **Prueba**: el caso con nombre; y que la respuesta **del cerebro**
    (`/api/bot/availability`) no gana ninguna de esas llaves (afirma sobre
    la misma simulación que `079 AN1 …`).

- [x] **T23** [TC1–TC6, AN1, AN2, AN4, RG6] · Guiones de la fase 3. *Necesita: T19–T22*
  - **Entrega**, en 2 commits:
    - [x] **T23a** · `scripts/e2e-tipos-de-cita.mjs` · secciones `detalles`, `salas` y `oculto`, y la fila `TC5` de `exclusiones` · commit `test(079): guion E2E, secciones detalles, salas y oculto`
    - [x] **T23b** · `scripts/e2e-tipos-de-cita-pantallas.mjs` · filas `TC…` de `tipos` y de `agendar` · commit `test(079): guion E2E de pantallas, fase 3`
  - **Qué hacer**: [e2e.md § 4.1](e2e.md#detalles-fase-3) y las filas
    «fase 3» de § 4.2.

- [x] **Q06** · Fase 3 — hito H3. *Necesita: T18–T23*
  1. `sh scratch/commits-079.sh T18 T19 T20 T21 T22 T23` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/tipos-de-cita-servicios.test.ts tests/unit/tipos-de-cita-motor.test.ts tests/unit/tipos-de-cita-cerebro.test.ts tests/unit/tipos-de-cita-reserva.test.ts tests/unit/openapi.test.ts tests/unit/profesionales-contexto.test.ts`
     → `6 passed` en archivos.
  4. El contrato del cerebro no cambió de forma:
     `git diff "$(cat scratch/inicio-079.txt)"..HEAD --stat -- docs/openapi.json tests/unit/openapi.test.ts`
     → vacío (el texto de `openapi.json` cambia en la T31a, no antes).
  5. `sh scratch/base-079.sh > /dev/null && sh scratch/app-079.sh scratch/app-q06.log` → `health=200`.
  6. Primero, sobre la base recién creada, el guion del cerebro de la 075:
     `sh scratch/correr-079.sh e2e-profesionales-cerebro q06-075-cerebro` → dos
     líneas con el mismo número de `fallos` que
     `grep -c "  FAIL" scratch/q02-profesionales-cerebro.fallos` (en verde: `fallos=0`).
  7. `sh scratch/correr-079.sh e2e-tipos-de-cita q06-api grupos,exclusiones,detalles,salas,oculto` → dos líneas `exit=0 fallos=0`.
  8. `grep -c "  OK  AN1 el contexto no nombra precios ni sesiones" scratch/q06-api-1.log` → `1`.
  9. `sh scratch/parar-079.sh` → `0`.
     `sh scratch/pantallas-079.sh q06-pantallas tipos,ficha,horario,agendar` → dos líneas `exit=0 fallos=0`.
  10. `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0`.
  11. Si la T20 anotó que la 077 no estaba en la rama, copia esa nota aquí.

---

## Fase 4 · Preferencia entre doctores [PF1–PF7, AN5] — hito H4

- [x] **T24** [P] [PF4, PF5, RG5] · El reparto, puro. *Necesita: Q06*
  - **Entrega** · archivos: `src/server/agenda/profesionales/reparto.ts`, `tests/unit/tipos-de-cita-reparto.test.ts` · commit `feat(079): reparto determinista por persona, al azar o por peso`
  - **Casos con nombre**: `079 RG5 fraccionDeSemilla da los valores fijados`;
    `079 RG5 el reparto no depende del orden de la entrada`;
    `079 PF4 la misma persona recibe siempre el mismo orden`;
    `079 PF4 al azar entre dos, cada uno recibe entre 45 y 55 de cada 100 personas`;
    `079 PF5 con pesos 70 y 30 el primero recibe entre 67 y 73 de cada 100 personas`;
    `079 PF5 un doctor con peso 0 queda siempre el último`;
    `079 PF4 la semilla es la persona y la especialidad`.
  - **Qué hacer**: el archivo de [plan § 5.3](plan.md#53-repartots-nuevo-puro).
    `fraccionDeSemilla` se copia **tal cual** de ahí.
  - **Prueba**: los valores de la tabla «Valores fijos» del plan:
    - las tres primeras filas con `toBe` (número exacto);
    - 10.000 semillas `ct_${i}|esp_1`: al azar entre `prof_a` y `prof_b`,
      `prof_a` primero entre 4.500 y 5.500 veces; 70/30, entre 6.700 y 7.300;
      50/30/20, cada uno a ±300 de su parte; peso 0 → nunca primero y
      siempre último;
    - la misma llamada dos veces, y con la lista al revés → `toEqual`;
    - `semillaDeReparto("ct_1", "esp_1") === "ct_1|esp_1"`;
      `("ct_1", null) === "ct_1|sin"`; `(null, "esp_1") === null`;
      `(undefined, null) === null`.
  - **Hecho cuando**: `grep -c "Math.random\|Date.now\|new Date\|process.env\|@/lib/db" src/server/agenda/profesionales/reparto.ts`
    → `0`.

- [x] **T25** [PF1, PF4, PF5, PF7, RG5] · Las reglas «al azar» y «por porcentaje». *Necesita: T24*
  - **Entrega**, en 2 commits:
    - [x] **T25a** · `src/lib/agenda-profesionales.ts` (`ReglaProfesional`, `MotivoOferta`), `src/lib/db/schema.ts` (el `enum` de `reglaProfesional`), `src/server/agenda/settings.ts` (`esReglaProfesional`), `src/app/api/calendar/settings/route.ts`, `tests/unit/tipos-de-cita-api-interna.test.ts` · commit `feat(079): la agenda admite las reglas «al azar» y «por porcentaje»`
    - [x] **T25b** · `src/server/agenda/profesionales/motor.ts` (`elegirProfesional`, `calcularHuecos`), `tests/unit/tipos-de-cita-motor.test.ts` · commit `feat(079): el motor reparte entre doctores por persona`
  - **Casos con nombre**: `079 PF7 la regla acepta azar y reparto y una desconocida se degrada a orden`;
    `079 PF1 el pedido gana al anterior y el anterior a la regla`;
    `079 PF4 el motor ofrece a cada persona su primero disponible`;
    `079 PF4 sin semilla se usa el orden`;
    `079 PF5 con peso 0 solo se ofrece si nadie más puede`;
    `079 RG5 el motor da lo mismo con la entrada en otro orden`.
  - **Qué hacer**
    - T25a: los dos tipos del [contrato § 1](contracts/tipos-de-cita.md#1-tipos-compartidos-srclibagenda-profesionalests).
      Busca quién los usa (`grep -rn "MotivoOferta\|ReglaProfesional" src`)
      y arregla lo que deje de compilar (un `Record<…>` o un `switch`
      exhaustivo). `esReglaProfesional` acepta los cuatro valores; el
      `z.enum` de la ruta, también. Después:
      `node --env-file=.env.e2e-079 node_modules/drizzle-kit/bin.cjs generate --name sobra`
      debe decir que **no hay cambios** («No schema changes»). Si crea un
      archivo, bórralo (`git status --short drizzle/` te dice cuál) y
      **para**: el `enum` de una columna `text` no debería generar SQL.
    - T25b: [plan § 5.2.3 y § 5.2.4](plan.md#52-funciones-que-cambian-motorts).
  - **Prueba**
    - T25a: `PUT` con `azar` y con `reparto` → 200 (patrón:
      `tests/unit/profesionales-modo.test.ts`, que ya prueba el `PUT` de
      `/api/calendar/settings` con `reglaProfesional: "menos_citas"`); una
      fila de la base con `regla_profesional = 'loteria'` se lee como
      `orden` (patrón: el caso de `tests/unit/bot-availability-date.test.ts`
      que lee una fila con `reglaProfesional: "al_azar"`; ese valor sigue
      siendo desconocido —la regla nueva se llama `azar`— y la prueba no
      cambia).
    - T25b, sobre `calcularHuecos` con Ruiz y Gómez libres a las mismas
      horas:
      - regla `azar` con semilla `ct_1|esp_1` → todas las horas son del
        doctor que `rangoPorReparto` pone primero para esa semilla, con
        motivo `azar`; con semilla `ct_3|esp_1` → del otro (usa los ids
        `prof_a` y `prof_b` y la fila «primero: a, a, b, a, b, b» del plan);
      - el primero de esa persona ocupado a una hora → a esa hora, el otro,
        con motivo `azar`;
      - regla `reparto`, pesos 100 y 0 → siempre el de 100, motivo
        `reparto`; el de 100 ocupado a una hora → el de 0 a esa hora;
      - regla `azar` sin `semilla` (ausente y `null`) → el de menor `orden`,
        motivo `orden`;
      - `079 PF1 …`: con `preferidoId` y `motivoPreferido: "pedido"`, regla
        `reparto` y un rango que pone primero al otro → gana el preferido,
        motivo `pedido`; lo mismo con `"habitual"`; sin preferido → el del
        rango;
      - un solo apto → motivo `unico`, con cualquier regla;
      - `079 RG5 …`: la misma entrada con `profesionales`, `franjas` y
        `salas` en orden inverso → `toEqual`.
      - Amplía `079 RG1 …` con `semilla: "x"` y regla `orden` → igual que sin
        semilla.
  - **Hecho cuando**: `grep -c "Math.random" src/server/agenda/profesionales/motor.ts` → `0`.

- [x] **T26** [PF1, PF2, PF4, RG4] · El doctor anterior, con respaldo. *Necesita: T25*
  - **Entrega**, en 2 commits:
    - [x] **T26a** · `src/server/agenda/profesionales/habitual.ts`, `tests/unit/tipos-de-cita-anterior.test.ts` · `doctorAnterior` y `leerCitasConDoctor` · commit `feat(079): el doctor anterior es el habitual o el de la última cita`
    - [x] **T26b** · `src/server/agenda/profesionales/disponibilidad.ts`, `tests/unit/tipos-de-cita-anterior.test.ts`, `tests/unit/tipos-de-cita-api-interna.test.ts`, `tests/unit/profesionales-disponibilidad.test.ts` (dos casos) · commit `feat(079): la disponibilidad usa el doctor anterior y la semilla de la persona`
  - **Casos con nombre**: `079 PF2 sin habitual vale el doctor de la última cita no cancelada que atienda el tipo`;
    `079 PF2 el habitual guardado gana a una cita más reciente`;
    `079 RG4 las citas de prueba no cuentan como última cita`;
    `079 PF2 huecosProfesional usa al doctor de la última cita y dice su origen`;
    `079 PF4 huecosProfesional pasa al motor la semilla de la persona`;
    `079 PF2 la disponibilidad devuelve el origen del doctor anterior`.
  - **Qué hacer**: [plan § 5.5](plan.md#55-doctor-anterior-semilla-y-origen).
    `resolverPreferido` y `buscarHueco` **no se tocan**. `leerHabitual` es
    una función privada de `disponibilidad.ts` (no de `habitual.ts`) y sigue
    ahí. La ruta `GET /api/calendar/availability` **no cambia**: ya devuelve
    `preferido` tal como lo da `huecosProfesional`, así que `origen` pasa
    solo (comprobado el 29 de diciembre de 2026). La ruta del cerebro **no**
    gana `origen`: `ofrecerPorProfesional` ya escribe `agendaPreferida`
    llave por llave (`{ id, name, motivo }`); no la toques. El tipo de
    salida de `huecosProfesional` pasa a
    `preferido: { id; nombre; motivo: "pedido" | "habitual"; origen: OrigenAnterior | null } | null`.
    Dos casos de `tests/unit/profesionales-disponibilidad.test.ts` afirman
    `preferido` con `toEqual` y ganan `origen` (`null` con `pedido`,
    `"asistio"` con `habitual`;
    [plan § 8.1](plan.md#81-pruebas-de-la-075-cuyas-afirmaciones-cambian)).
  - **Prueba**
    - `doctorAnterior`, pura: sin habitual y una cita `agendada` con Gómez →
      Gómez, `ultima_cita`; dos citas → la de `scheduledAt` más reciente
      cuyo doctor esté en `aptos`; una `cancelada`, una `isTest`, una
      `kind: "block"` y una sin doctor → ninguna cuenta; una `no_show` →
      cuenta; habitual en `aptos` y una cita posterior con otro → el
      habitual, `asistio`; habitual **fuera** de `aptos` y cita con uno apto
      → el de la cita; nada → `null`.
    - `huecosProfesional`, con el patrón de
      `tests/unit/profesionales-disponibilidad.test.ts`: simula
      `cargarEntrada`, `leerHabitual` (vía la base falsa) y las citas → la
      entrada que recibe `calcularHuecos` lleva `preferidoId` del doctor de
      la última cita, `motivoPreferido: "habitual"`, `soloPreferido: true` y
      `semilla: "<contactId>|<especialidadId>"`; la salida trae
      `preferido.origen === "ultima_cita"`. Con habitual apto, **no** se
      consultan las citas. Sin `contactId`, `semilla` es `null`.

- [x] **T27** [P] [PF3, PF5, RG3, RG7] · Guardar el orden y los pesos de una especialidad. *Necesita: T15*
  - **Entrega** · archivos: `src/server/agenda/profesionales/especialidades.ts`, `src/server/agenda/profesionales/validacion.ts`, `src/app/api/agenda/especialidades/[id]/orden/route.ts`, `scripts/lib/profesionales-rutas.mjs`, `tests/unit/tipos-de-cita-orden-api.test.ts` · commit `feat(079): ruta para ordenar los doctores de una especialidad`
  - **Casos con nombre**: `079 PF3 guardar el orden numera desde 1 y no toca a los inactivos`;
    `079 PF3 una lista que no coincide responde lista_desactualizada`;
    `079 PF5 todos los pesos en 0 se rechaza`;
    `079 RG3 con la bandera apagada la ruta del orden responde 404`;
    `079 RG7 un operador no puede guardar el orden de una especialidad`.
  - **Qué hacer**: `ordenDeEspecialidadSchema`
    ([contrato § 2.3](contracts/tipos-de-cita.md#23-put-apiagendaespecialidadesidorden)),
    `guardarOrdenDeEspecialidad` ([plan § 6.3](plan.md#63-especialidadests-guardarordendeespecialidad))
    y la ruta, copiando la forma de
    `src/app/api/agenda/especialidades/[id]/route.ts`: bandera en la primera
    línea, `puedeConfigurarCatalogo` (403 con `apiError`), **después**
    `parseBody`, y los errores de `guardarOrdenDeEspecialidad` con
    `respuestaDeError(resultado.error)` (`not_found` ya está en
    `ERRORES_CATALOGO`; `lista_desactualizada` entró en la T15a). El permiso
    va antes que el cuerpo: `scripts/e2e-profesionales-cuenta.mjs` llama a
    cada mutación cerrada con `{}` como doctor y espera 403, no 422.
    **Clasifica la ruta**: en `scripts/lib/profesionales-rutas.mjs`, añade a
    `MUTACIONES_ROL_PROFESIONAL` la línea
    `"PUT /api/agenda/especialidades/[id]/orden": "403",` junto a las otras
    de `especialidades`. Sin ella falla
    `tests/unit/profesionales-rutas-rol.test.ts` (recorre `src/app/api` y
    exige que toda mutación esté clasificada). El guion de la cuenta ya sabe
    resolver ese `[id]` (usa `C.esp.general`).
  - **Prueba**: con el patrón de
    `tests/unit/profesionales-especialidades-api.test.ts`. Tres enlaces (dos
    doctores activos, uno inactivo con `orden 7`): la lista de los dos
    activos → dos `update` con `orden` 1 y 2 y ninguno sobre el inactivo;
    lista con uno solo, o con un id de más → `409 lista_desactualizada` sin
    escrituras; `peso` ausente → el `update` no lo incluye; todos los pesos
    en 0 → `422 invalid_body`; especialidad que no existe → `404`; bandera
    apagada → `404`; sesión de operador → `403`.

- [x] **T28** [PF3, PF5, PF7] · Pantallas del orden y de la regla. *Necesita: T26, T27*
  - **Entrega**, en 2 commits:
    - [x] **T28a** · `src/components/agenda/orden-especialidad.tsx`, `src/components/agenda/profesionales-client.tsx`, `src/app/(app)/settings/profesionales/page.tsx` · commit `feat(079): sección «A quién se ofrece primero» por especialidad`
    - [x] **T28b** · `src/components/settings/agenda-client.tsx` · commit `feat(079): las reglas «al azar» y «por porcentaje» en Ajustes de la agenda`
  - **Qué hacer**: [plan § 7.2](plan.md#72-ajustes--doctores-profesionales-clienttsx)
    (la sección) y [§ 7.3](plan.md#73-ajustes--agenda-agenda-clienttsx).
    El enlace «Ajustes → Agenda» va a `/settings/calendar`. La página
    `settings/profesionales/page.tsx` pasa la regla:
    `regla={(await getSettings(session.organizationId)).reglaProfesional}`.
    El orden se guarda en el estado local hasta «Guardar orden». Los botones
    son `<button type="button">` con su `aria-label`; el primero no tiene
    «Subir» habilitado ni el último «Bajar». Sin arrastrar.
  - **Prueba**: `pnpm typecheck && pnpm lint`; sección `preferencia` (T30c).

- [x] **T29** [PF2, PF6] · El motivo, a la vista al agendar. *Necesita: T26*
  - **Entrega** · archivos: `src/lib/agenda-profesionales.ts` (`textoDelMotivo`, `textoHabitual`), `src/components/inbox/agendar-hilo.tsx`, `src/components/bookings/selector-horario.tsx` (`disponibilidad`, `LecturaProfesional`), `tests/unit/tipos-de-cita-textos.test.ts` · commit `feat(079): al agendar se dice por qué se ofrece ese doctor`
  - **Casos con nombre**: `079 PF6 cada motivo tiene su texto`;
    `079 PF2 la línea del habitual nombra la última cita`.
  - **Qué hacer**: los ocho textos y la variante de `textoHabitual` del
    [contrato § 7](contracts/tipos-de-cita.md#7-textos-del-motivo-pf6).
    `textoHabitual` acepta un `preferido` con `origen` opcional y **no
    cambia** su texto cuando el origen falta o es `asistio`. En el diálogo,
    la línea `data-testid="agendar-motivo"` de
    [plan § 7.5](plan.md#75-agendar-agendar-hilotsx). En
    `src/components/bookings/selector-horario.tsx` el esquema
    `disponibilidad` declara `preferido` como
    `z.object({ id, nombre, motivo: z.string() }).nullish()`: es cerrado y
    **descarta `origen`**. Añádele `origen: z.string().nullish()` y, al tipo
    `LecturaProfesional.preferido` del mismo archivo, `origen?: string | null`.
    Los motivos `azar` y `reparto` ya pasan: `motivo` es `z.string()` en la
    hora y en `preferido`. `textoDelMotivo` recibe la hora elegida tal cual
    (un `DaySlot`: `motivo?: string`, `profesional?` opcional) y devuelve
    `null` si no trae doctor o el motivo no se conoce; entonces la línea no
    se dibuja.
  - **Prueba**: una afirmación por fila de la tabla del contrato § 7;
    `textoDelMotivo` sin `profesional` → `null`, y con un motivo desconocido
    → `null`; `textoHabitual` con `origen: "ultima_cita"`, con `asistio`,
    sin origen, y con `cualquiera: true` (→ `null`, como hoy).

- [x] **T30** [PF1–PF7, AN5, RG4, RG7] · Guiones de la fase 4. *Necesita: T25–T29*
  - **Entrega**, en 3 commits:
    - [x] **T30a** · `scripts/e2e-tipos-de-cita.mjs` · secciones `orden` y `anterior`, y la fila `RG2 … orden` de `exclusiones` · commit `test(079): guion E2E, secciones orden y anterior`
    - [x] **T30b** · `scripts/e2e-tipos-de-cita.mjs` · sección `reparto` · commit `test(079): guion E2E, sección reparto`
    - [x] **T30c** · `scripts/e2e-tipos-de-cita-pantallas.mjs` · sección `preferencia` y las filas `PF…` de `agendar` · commit `test(079): guion E2E de pantallas, fase 4`
  - **Qué hacer**: [e2e.md § 4.1](e2e.md#orden-fase-4) y § 4.2. En
    `reparto`, las dos veces que se guardan pesos la lista va **Ruiz
    primero, Gómez segundo**, para no cambiar el orden. Toda sección que
    cambia la regla la devuelve a `orden` en un `finally`.

- [x] **Q07** · Fase 4 — hito H4. *Necesita: T24–T30*
  1. `sh scratch/commits-079.sh T24 T25 T26 T27 T28 T29 T30` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/tipos-de-cita-reparto.test.ts tests/unit/tipos-de-cita-motor.test.ts tests/unit/tipos-de-cita-anterior.test.ts tests/unit/tipos-de-cita-orden-api.test.ts tests/unit/tipos-de-cita-textos.test.ts tests/unit/profesionales-preferido.test.ts tests/unit/profesionales-motor-eleccion.test.ts tests/unit/profesionales-disponibilidad.test.ts`
     → `8 passed` en archivos.
  4. `grep -c "Math.random" src/server/agenda/profesionales/motor.ts src/server/agenda/profesionales/reparto.ts`
     → `…motor.ts:0` y `…reparto.ts:0`.
  5. `ls drizzle/*.sql | tail -1` → `drizzle/0050_tipos_de_cita_y_preferencia.sql`
     (la T25a no generó otra migración).
  6. `sh scratch/base-079.sh > /dev/null && sh scratch/app-079.sh scratch/app-q07.log` → `health=200`.
  7. `sh scratch/correr-079.sh e2e-tipos-de-cita q07-api` → dos líneas `exit=0 fallos=0`.
  8. `grep -c "  OK  PF5 con pesos 100 y 0 todas las personas ven al de 100" scratch/q07-api-2.log` → `1`.
  9. `sh scratch/parar-079.sh` → `0`.
     `sh scratch/pantallas-079.sh q07-pantallas` → dos líneas `exit=0 fallos=0`.
  10. `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0`.

---

## Fase 5 · Contrato, documentación y cierre — hito H5

- [x] **T31** [RG6] · Contrato y documentación. *Necesita: Q07*
  - **Entrega**, en 2 commits:
    - [x] **T31a** · `docs/openapi.json` · prueba: `pnpm test tests/unit/openapi.test.ts tests/unit/profesionales-contexto.test.ts` en verde **sin tocar esas pruebas** · commit `docs(079): el contrato del cerebro explica los tipos ocultos y el doctor anterior`
    - [x] **T31b** · `docs/agenda-profesionales.md`, `CHANGELOG.md`, `specs/075-agenda-por-profesional/contracts/agenda-profesionales.md`, `AGENTS.md`, `CLAUDE.md` · commit `docs(079): guía, cambios y enmiendas de tipos de cita y preferencia`
  - **Qué hacer**
    - T31a: las tres frases de
      [contrato § 4.1](contracts/tipos-de-cita.md#41-docsopenapijson).
      **Solo texto** de `description`: ningún `required`, `properties` ni
      `enum` cambia. `src/app/api/bot/openapi.json/route.ts` importa
      `docs/openapi.json` directamente: no hay copia que cambiar a mano. La
      tercera frase va en la `description` de `agendaPreferida` (su
      propiedad `motivo` solo tiene `enum`).
    - T31b:
      - `docs/agenda-profesionales.md`: una sección «Especialidades y tipos
        de cita» (cómo se enlazan, cómo desmarcar un tipo, qué significa
        «Sin especialidad»), una «Detalles del tipo de cita» (precio,
        sesiones, consultorios, oculto al agente, duplicar) y una «A quién se
        ofrece primero» (las cuatro reglas, el orden por especialidad, los
        pesos, el doctor anterior). De «tú», sin nombres reales.
      - `CHANGELOG.md`, bajo «Sin publicar» → «Nuevo»: una entrada
        «**Tipos de cita y preferencia** (spec 079, …)» que diga lo que
        cambia **sin configurar nada**: (1) el doctor anterior ahora es
        también el de la última cita no cancelada; (2) un tipo sin
        especialidad sale con aviso; (3) un tipo sin especialidad sale en
        `sinProfesional` si no hay ningún doctor activo. Y, **dentro de la
        misma entrada**, una frase final en negrita (como la de la entrada
        de la 075, «**Si no enciendes la bandera…**»): «**Para actualizar
        no hay que hacer nada**: la migración 0050 es aditiva y no hay
        variables nuevas.» («Sin publicar» solo tiene los apartados «Nuevo»
        y «Arreglado»; el «Actualizar desde…» se escribe al publicar una
        versión, no ahora.)
      - Contrato de la 075, § 1.1: la enmienda de
        [spec § Enmiendas](spec.md#enmiendas-a-otras-specs), con una línea
        «(enmendado por la 079)».
      - `CLAUDE.md`, fila «Doctores, consultorios y tipos de cita (agenda
        por profesional)» del mapa, y `AGENTS.md`, fila `agenda/profesionales/`
        de su tabla de módulos (ahí la fila se llama así): añade
        «exclusiones por doctor, reparto» a la lista de lo que vive en
        `src/server/agenda/profesionales/`. **No** subas la versión de
        `package.json`: AGENTS.md la sube al publicar una versión (su paso
        «Versión y release»), no con cada feature.
  - **Hecho cuando**: `grep -c "079" CHANGELOG.md docs/agenda-profesionales.md` → los dos mayores que 0.

- [x] **Q08** · Cierre: todo verde dos veces, trazabilidad y regresión — hito H5. *Necesita: T31*
  1. `sh scratch/commits-079.sh T01 T02 T03 T04 T05 T06 T07 T08 T09 T10 T11 T12 T13 T14 T15 T16 T17 T18 T19 T20 T21 T22 T23 T24 T25 T26 T27 T28 T29 T30 T31`
     → nada (salvo la nota de la T01, si se cerró sin commit).
  2. `pmset -g batt | head -1` → contiene `AC Power`.
  3. Gate, con la app parada:
     `pnpm typecheck && pnpm lint && pnpm test > scratch/q08-test.log 2>&1; echo "exit=$?"; grep -E "Test Files|Tests " scratch/q08-test.log`
     → `exit=0`, y los dos números son **mayores** que los de `scratch/q01-test.log`.
     `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0`.
  4. Los tres guiones de la 079, cada uno dos veces sobre la misma base:
     ```bash
     for n in 1 2; do
       sh scratch/base-079.sh vocero_079_migracion vacia > /dev/null
       DATABASE_URL=$(sh scratch/url-079.sh vocero_079_migracion) node --env-file=.env.e2e-079 scripts/e2e-tipos-de-cita-migracion.mjs > scratch/q08-migracion-$n.log 2>&1
       echo "q08-migracion corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/q08-migracion-$n.log)"
     done
     sh scratch/base-079.sh > /dev/null && sh scratch/app-079.sh scratch/app-q08.log
     sh scratch/correr-079.sh e2e-tipos-de-cita q08-api
     sh scratch/parar-079.sh
     sh scratch/pantallas-079.sh q08-pantallas
     ```
     → seis líneas `exit=0 fallos=0`, `health=200` y `0`.
  5. Ninguna fila quedó omitida (`omitir` imprime `  SKIP  …`):
     `grep -c "  SKIP  " scratch/q08-api-1.log scratch/q08-pantallas-1.log`
     → `0` en los dos.
  6. **Trazabilidad.** Crea `scratch/trazabilidad-079.mjs`:
     ```js
     // Comprueba la tabla «Trazabilidad» de tasks.md contra las pruebas y los logs de la Q08.
     import { readFileSync, readdirSync } from "node:fs";
     const md = readFileSync("specs/079-tipos-de-cita-y-preferencia/tasks.md", "utf8");
     const tabla = md.split("\n## Trazabilidad")[1].split("\n## ")[0];
     const pruebas = readdirSync("tests/unit").filter((f) => f.endsWith(".test.ts"))
       .map((f) => readFileSync(`tests/unit/${f}`, "utf8")).join("\n");
     const logs = readdirSync("scratch").filter((f) => /^q08-(api|pantallas|migracion)-1\.log$/.test(f))
       .map((f) => readFileSync(`scratch/${f}`, "utf8")).join("\n");
     let filas = 0, faltas = 0;
     for (const fila of tabla.split("\n").filter((l) => /^\| [A-Z]+\d+ \|/.test(l) && l.split("|").length === 6)) {
       filas++;
       const [, id, uni, e2e] = fila.split("|").map((c) => c.trim());
       const casos = [...uni.matchAll(/`(079 [^`]+)`/g)].map((m) => m[1]);
       const etiquetas = [...e2e.matchAll(/`([A-Z]+\d+ [^`]+)`/g)].map((m) => m[1]);
       for (const c of casos) if (!pruebas.includes(c)) { faltas++; console.log(`falta caso: ${id} — ${c}`); }
       for (const e of etiquetas) if (!logs.includes(`  OK  ${e}`)) { faltas++; console.log(`falta etiqueta: ${id} — ${e}`); }
       if (!casos.length && !etiquetas.length) { faltas++; console.log(`sin prueba: ${id}`); }
     }
     console.log(`${filas} criterios, ${faltas} faltas`);
     process.exit(faltas ? 1 : 0);
     ```
     `node scratch/trazabilidad-079.mjs; echo "exit=$?"` →
     `33 criterios, 0 faltas` y `exit=0`.
  7. **Regresión**: `sh scratch/regresion-079.sh q08`, y
     `for G in profesionales profesionales-cerebro profesionales-cuenta profesionales-pantallas profesionales-gestion sin-bandera interruptor disponibilidad disponibilidad-pantallas disponibilidad-sin-bandera calendario; do diff -q scratch/q02-$G.fallos scratch/q08-$G.fallos > /dev/null && echo "$G igual" || echo "$G DISTINTO"; done`
     → once `igual`. Un `DISTINTO` se abre con `diff scratch/q02-$G.fallos scratch/q08-$G.fallos`:
     una línea que solo está en `q08` es una regresión de la 079, **salvo**
     el caso anotado en [plan § 10](plan.md#10-riesgos) (PF2: una persona
     que ya tenía una cita no cancelada con otro doctor en esa sección ve
     ahora a ese doctor); ese se corrige en el guion y se anota aquí.
     Cada `.fallos` termina con la línea `exit=<código>` del guion: un guion
     que en la Q02 salió con 0 y ahora revienta sin escribir ningún `FAIL`
     también sale `DISTINTO`.
  8. RG3: `grep -c "profesionalesDisabledResponse" "src/app/api/agenda/especialidades/[id]/orden/route.ts"`
     → `2` o más (el `import` y la guarda). El guion de la bandera apagada
     saca las rutas del disco: con la ruta nueva en la rama,
     `grep -c "  FAIL" scratch/q08-sin-bandera.log` → `0` (o lo mismo que
     `scratch/q02-sin-bandera.log`).
  9. `git merge-tree --write-tree codex/coolify-deploy HEAD > /dev/null; echo "conflictos=$?"`
     → `conflictos=0`. `ls drizzle/*.sql | tail -1` →
     `drizzle/0050_tipos_de_cita_y_preferencia.sql`.
  10. `sh scratch/parar-079.sh` → `0`. `git status --short` → vacío.

---

**Resultado de la Q08** (30 de diciembre de 2026): los guiones de la 079 en verde
dos veces (migración 14/14, API 87/87, pantallas 41/41), `33 criterios, 0 faltas`,
y las once corridas de regresión iguales a la Q02 las dos veces. La única fila en
rojo ya estaba en la Q02 y viene de la 078: `interruptor`, «R3 ninguna de esas
pantallas pide una ruta de /api/agenda/» (con el interruptor apagado, una pantalla
pide `GET /api/agenda/festivos`). Fuera del texto de las tareas: el aviso «Nadie
activo lo atiende» entró en la fase 2, no en la T21b, porque la fila `ES8` de la
Q05 lo busca; y la 077 ya estaba en la rama, así que la T20 lleva sus dos casos.

---

## Fase 6 · Salida a Oral 10 — hito H6

Cada paso que toca producción lo **confirma el dueño** antes de hacerse.

- [ ] **O01** · Respaldo, despliegue y «nada cambió». *Necesita: Q08*
  - **Pasos 1 a 3 hechos el 30 de diciembre de 2026** (junto con la 078 y la 080): respaldo de la base `success` (ejecución creada 17:44:28 UTC) y de los archivos `success` (17:44:36 UTC), uno tras otro; push de `f865b66` a `vocero` y `origin`; despliegue `bzxxgl08xnzm2quhpmq4wy89` → `finished`; `/api/health` 200 tres veces con `commit: f865b66`, `commitVerified: true`, `features.profesionales: true`. Del paso 4 se comprobó: `GET /api/agenda/servicios` → 200, 10 tipos, con los campos `precioCentavos`, `sesiones`, `salaIds` y `ocultoAlAgente`, ninguno oculto y ninguno con especialidad; `GET /api/agenda/profesionales` → 200, 8 doctores, con la llave `serviciosExcluidos`; `reglaProfesional: "orden"`. **Falta**: mirar que cada especialidad de cada doctor trae `orden` igual al del doctor y `peso: 1`, y el paso 5 (el mismo doctor a la primera hora antes y después).
  1. Respaldo de la base de Oral 10 desde Coolify; anota la hora.
  2. Fusiona `079-tipos-de-cita-y-preferencia` en `codex/coolify-deploy` y
     haz `push` a los dos remotos (`vocero` y `origin`). Nunca con `--force`.
     Despliega (el despliegue es manual). No hay variables nuevas.
  3. `/api/health` → `ok: true`, `features.profesionales: true` y el commit
     desplegado.
  4. Con sesión de propietario:
     - `GET /api/agenda/servicios` → 10 tipos; `sinEspecialidad` trae los 10;
       todos con `precioCentavos: null`, `salaIds: null`, `ocultoAlAgente: false`.
     - `GET /api/agenda/profesionales` → en cada doctor, `serviciosExcluidos: []`
       y cada especialidad con `orden` igual al `orden` del doctor y `peso: 1`.
     - `GET /api/calendar/settings` → `reglaProfesional: "orden"`.
  5. Una consulta de horas del tipo por defecto, de un contacto de pruebas,
     antes y después del despliegue, da el mismo doctor a la primera hora.
  - **Evidencia**: hora del respaldo, commit, la salida de `health` y los
    tres resúmenes del paso 4.

- [ ] **O02** · Enlazar los tipos de Oral 10 con sus especialidades. *Necesita: O01*
  Datos que **da la clínica** (pídelos antes, en una sola lista): para cada
  uno de los 10 tipos, su especialidad; qué doctor **no** hace qué tipo; el
  precio y las sesiones de cada tipo (opcional); qué tipos solo se hacen en
  un consultorio; qué variantes quieren (material, arcada) y cuáles debe ver
  el agente; el orden de los doctores en cada especialidad; y si quieren
  seguir con «el orden» o repartir.
  1. **Antes de tocar nada**, guarda `GET /api/agenda/servicios?todos=1` y
     `GET /api/agenda/profesionales?todos=1` (son el punto de vuelta).
  2. **Un tipo cada vez.** En Ajustes → Tipos de cita, asigna su
     especialidad. Después de cada uno, mira el tipo: si aparece «Nadie
     activo lo atiende» o «Nadie activo tiene esta especialidad», **quita la
     especialidad** y revisa qué doctores la tienen antes de seguir. La
     valoración (el tipo por defecto) va la última: mientras no tenga
     especialidad la atiende cualquiera.
  3. En la ficha de cada doctor, desmarca lo que no hace.
  4. Carga precios, sesiones y consultorios. Crea las variantes con
     «Duplicar» y oculta al agente las que sean internas.
  5. En «A quién se ofrece primero», deja el orden de cada especialidad. Si
     la clínica eligió repartir, cambia la regla en Ajustes → Agenda y carga
     los pesos.
  6. Los 3 doctores de prueba siguen ahí (se quitan antes de salir en vivo,
     no en esta tarea): colócalos **los últimos** en cada especialidad o,
     con reparto, con peso 0.
  - **Evidencia**: `GET /api/agenda/servicios` → `sinProfesional: []` y
    `sinSala: []`; la lista de `sinEspecialidad` (lo que la clínica decidió
    dejar así); y la tabla tipo → especialidad que quedó.

- [ ] **O03** · Comprobación en vivo y a la semana. *Necesita: O02*
  1. Con un tipo oculto creado en O02: `GET /api/bot/context` de una
     conversación del número de pruebas no lo lista (con la `X-API-Key` del
     cerebro; **nunca** pegues la llave en un log ni en este archivo).
  2. Por WhatsApp, desde el número de pruebas: pide una cita de un tipo con
     especialidad → el agente ofrece horas con un doctor de esa
     especialidad; resérvala; en Citas, la cita tiene ese doctor y ese tipo.
     Pide otra del mismo tipo → ofrece primero al mismo doctor.
  3. Una semana después: cuántas citas nuevas por doctor en cada
     especialidad (¿se parece al orden o al reparto que pidió la clínica?),
     y si recepción vio algún «Nadie activo lo atiende».
  - **Evidencia**: las horas de los dos mensajes, el id de la cita y las
    cuentas de la semana.

---

## Trazabilidad

Una fila por criterio: los 21 de la [spec](spec.md#historias-y-criterios),
las siete [reglas](spec.md#reglas-y-garantías) (RG1–RG7) y los cinco
[anti-objetivos](spec.md#fuera-de-alcance) (AN1–AN5). Los archivos de prueba
se abrevian sin `tests/unit/tipos-de-cita-` ni `.test.ts`; los guiones,
`api` (`e2e-tipos-de-cita.mjs`), `pantallas` y `migracion`. La Q08 comprueba
**cada** caso y **cada** etiqueta con `scratch/trazabilidad-079.mjs`.

Resumen: 33 criterios; 31 con prueba unitaria con nombre (65 casos); 31 con
comprobación E2E (142 etiquetas); ninguno sin al menos una de las dos.

| ID | Prueba unitaria | Comprobación E2E | Tareas |
|---|---|---|---|
| ES1 | `atencion` · `079 ES1 los tipos se agrupan por especialidad y los sin especialidad van al final` | `pantallas` · `ES1 hay un grupo por especialidad con sus tipos`<br>`pantallas` · `ES1 el grupo dice quién lo atiende` | T05, T07 |
| ES2 | `atencion` · `079 ES2 una especialidad sin tipos sale como grupo vacío` | `api` · `ES2 crear una especialidad responde 201`<br>`api` · `ES2 renombrarla responde 200`<br>`api` · `ES2 borrar una especialidad con tipos responde 409 en_uso`<br>`api` · `ES2 borrar la vacía responde 200`<br>`pantallas` · `ES2 se crea una especialidad desde la pantalla`<br>`pantallas` · `ES2 se renombra desde la pantalla`<br>`pantallas` · `ES2 borrar una con tipos avisa`<br>`pantallas` · `ES2 se borra la vacía` | T05, T07 |
| ES3 | `atencion` · `079 ES3 un tipo sin especialidad lo atiende cualquiera`<br>`servicios` · `079 ES3 un tipo sin especialidad sale en sinEspecialidad` | `api` · `ES3 los tipos sin especialidad salen en sinEspecialidad`<br>`api` · `ES3 un tipo sin especialidad se ofrece con cualquier doctor`<br>`pantallas` · `ES3 los tipos sin especialidad van al final con su aviso` | T05, T06, T07 |
| ES4 | `atencion` · `079 ES4 un doctor atiende todos los tipos de sus especialidades` | `api` · `ES4 un tipo nuevo lo atienden los doctores de su especialidad`<br>`pantallas` · `ES4 la ficha lista los tipos de cada especialidad marcada`<br>`pantallas` · `ES4 al marcar otra especialidad aparecen sus tipos` | T05, T08 |
| ES5 | `atencion` · `079 ES5 un tipo excluido no lo atiende aunque tenga la especialidad`<br>`motor` · `079 ES5 el motor no ofrece al doctor que lo tiene excluido`<br>`carga` · `079 ES5 las exclusiones de ese tipo llegan al motor`<br>`reserva` · `079 ES5 reservar con un doctor que lo tiene excluido se rechaza`<br>`profesionales` · `079 ES5 serviciosExcluidos reemplaza el conjunto` | `api` · `ES5 antes de excluir se ofrece a Ruiz`<br>`api` · `ES5 excluir un tipo responde 200 y se lee de vuelta`<br>`api` · `ES5 el doctor excluido deja de ofrecerse`<br>`api` · `ES5 pedirlo a él responde profesional_no_apto`<br>`api` · `ES5 reservar con él ese tipo responde 422`<br>`api` · `ES5 sus otros tipos siguen igual`<br>`api` · `ES5 el cerebro tampoco lo ofrece con ese doctor`<br>`api` · `ES5 una cita ya agendada se conserva`<br>`api` · `ES5 volver a incluirlo lo devuelve`<br>`api` · `ES5 un tipo sin especialidad también se puede excluir`<br>`pantallas` · `ES5 desmarcar un tipo y guardar lo excluye`<br>`pantallas` · `ES5 al volver a abrir sigue desmarcado`<br>`pantallas` · `ES5 los tipos sin especialidad también tienen casilla` | T05, T12–T17 |
| ES6 | `horario` · `079 ES6 una franja con un tipo que el doctor no atiende se rechaza`<br>`horario` · `079 ES6 el horario devuelve los tipos que el doctor atiende` | `api` · `ES6 el horario dice qué atiende el doctor`<br>`api` · `ES6 una franja con un tipo que no atiende responde 422`<br>`pantallas` · `ES6 Solo algunos lista solo lo que el doctor atiende`<br>`pantallas` · `ES6 un tipo excluido deja de salir en el horario` | T09, T17 |
| ES7 | `api-interna` · `079 ES7 cada tipo lista solo a los doctores que lo atienden, en su orden` | `api` · `ES7 cada tipo dice quién lo atiende, en orden`<br>`api` · `ES7 cada tipo trae su especialidad`<br>`api` · `ES7 la lista de quién atiende sigue el orden nuevo`<br>`pantallas` · `ES7 el selector de doctor lista solo a quien hace ese tipo`<br>`pantallas` · `ES7 al cambiar de tipo vuelve a El que toque si el doctor no lo hace` | T10, T11 |
| ES8 | `servicios` · `079 ES8 un tipo que todos excluyeron sale en sinProfesional` | `api` · `ES8 un tipo que todos excluyeron sale en sinProfesional`<br>`pantallas` · `ES8 un tipo que nadie atiende lo avisa` | T06, T17 |
| TC1 | `servicios` · `079 TC1 el precio se guarda en centavos y vacío es null`<br>`api-interna` · `079 TC1 recepción recibe precio, sesiones y moneda` | `api` · `TC1 el precio se guarda en centavos`<br>`api` · `TC1 un precio de 25 millones cabe`<br>`api` · `TC1 un precio negativo responde 422`<br>`api` · `TC1 quitar el precio lo deja en null`<br>`api` · `TC1 recepción recibe precio, sesiones y moneda`<br>`pantallas` · `TC1 el precio se escribe y se ve en la fila`<br>`pantallas` · `TC1 un precio que no es un número no se envía`<br>`pantallas` · `TC1 al agendar se ve el precio y las sesiones`<br>`pantallas` · `TC1 un tipo sin precio no muestra la línea`<br>`migracion` · `TC1 la base guarda un precio de 2.500.000.000 centavos` | T18, T21, T22, T23 |
| TC2 | `servicios` · `079 TC2 las sesiones admiten de 1 a 99 o vacío`<br>`textos` · `079 TC2 una sesión se dice en singular` | `api` · `TC2 las sesiones se guardan`<br>`api` · `TC2 cero sesiones responde 422`<br>`pantallas` · `TC2 las sesiones se ven en la fila`<br>`migracion` · `TC2 la base rechaza 0 sesiones` | T18, T21, T23 |
| TC3 | `atencion` · `079 TC3 la sala debe cumplir lista y equipamiento`<br>`servicios` · `079 TC3 un consultorio inactivo o de otra organización se rechaza`<br>`servicios` · `079 TC3 un tipo sin sala activa en su lista sale en sinSala`<br>`motor` · `079 TC3 con lista de salas solo se elige una de la lista`<br>`reserva` · `079 TC3 al reasignar solo se ofrecen salas que sirven para el tipo` | `api` · `TC3 un consultorio que no existe responde 422`<br>`api` · `TC3 la lista vacía se guarda como cualquiera`<br>`api` · `TC3 sin consultorios activos en su lista sale en sinSala`<br>`api` · `TC3 la cita queda en un consultorio de la lista`<br>`api` · `TC3 con el consultorio de la lista ocupado esa hora no se ofrece`<br>`api` · `TC3 otro tipo sin lista sí se ofrece a esa hora`<br>`pantallas` · `TC3 se eligen los consultorios y la fila los nombra` | T05, T18, T19, T21, T23 |
| TC4 | `servicios` · `079 TC4 ocultar al agente fuerza que lo agende el personal`<br>`servicios` · `079 TC4 el tipo por defecto no se puede ocultar`<br>`reserva` · `079 TC4 el personal sí reserva un tipo oculto` | `api` · `TC4 ocultar fuerza que lo agende el personal`<br>`api` · `TC4 el tipo por defecto no se puede ocultar`<br>`api` · `TC4 un tipo oculto no puede ser el de por defecto`<br>`api` · `TC4 mostrar al agente un tipo oculto exige quitarle lo oculto`<br>`api` · `TC4 recepción lo ve y lo agenda`<br>`pantallas` · `TC4 ocultar al agente apaga y bloquea que lo agende`<br>`pantallas` · `TC4 la fila dice que está oculto`<br>`pantallas` · `TC4 el de por defecto no se puede ocultar`<br>`migracion` · `TC4 la base rechaza un tipo oculto que el agente agenda`<br>`migracion` · `TC4 la base rechaza un tipo oculto por defecto` | T18, T20, T21, T23 |
| TC5 | `servicios` · `079 TC5 duplicar copia las exclusiones del original` | `api` · `TC5 duplicar copia las exclusiones`<br>`pantallas` · `TC5 duplicar abre el formulario con la copia`<br>`pantallas` · `TC5 la copia queda en la misma especialidad` | T18, T21, T23 |
| TC6 | `motor` · `079 TC6 con paso 20 un tipo de 90 minutos ofrece horas de 90 minutos` | `api` · `TC6 con paso de 20 un tipo de 90 minutos ofrece horas de 90`<br>`api` · `TC6 la cita queda de 90 minutos` | T19, T23 |
| PF1 | `motor` · `079 PF1 el pedido gana al anterior y el anterior a la regla` | `api` · `PF1 el doctor pedido gana al anterior` | T25, T30 |
| PF2 | `anterior` · `079 PF2 sin habitual vale el doctor de la última cita no cancelada que atienda el tipo`<br>`anterior` · `079 PF2 el habitual guardado gana a una cita más reciente`<br>`anterior` · `079 PF2 huecosProfesional usa al doctor de la última cita y dice su origen`<br>`api-interna` · `079 PF2 la disponibilidad devuelve el origen del doctor anterior`<br>`textos` · `079 PF2 la línea del habitual nombra la última cita` | `api` · `PF2 sin historia no hay doctor anterior`<br>`api` · `PF2 una cita agendada hace de doctor anterior`<br>`api` · `PF2 el cerebro recibe motivo habitual`<br>`api` · `PF2 agendaHabitual del contexto sigue vacío`<br>`api` · `PF2 una cita cancelada deja de contar`<br>`api` · `PF2 el habitual guardado gana a una cita más reciente`<br>`api` · `PF2 un anterior que no atiende ese tipo no cuenta`<br>`api` · `PF2 con un habitual que no atiende el tipo vale la última cita`<br>`pantallas` · `PF2 la línea nombra la última cita` | T26, T29, T30 |
| PF3 | `carga` · `079 PF3 el orden efectivo es el de la especialidad del tipo`<br>`profesionales` · `079 PF3 editar especialidades conserva orden y peso`<br>`profesionales` · `079 PF3 un enlace nuevo entra al final con peso 1`<br>`orden-api` · `079 PF3 guardar el orden numera desde 1 y no toca a los inactivos`<br>`orden-api` · `079 PF3 una lista que no coincide responde lista_desactualizada` | `api` · `PF3 con el orden inicial se ofrece al primero`<br>`api` · `PF3 guardar el orden responde 200 y numera desde 1`<br>`api` · `PF3 ahora se ofrece al nuevo primero de esa especialidad`<br>`api` · `PF3 los tipos sin especialidad siguen el orden general`<br>`api` · `PF3 una lista incompleta responde 409`<br>`api` · `PF3 editar las especialidades de un doctor conserva su lugar`<br>`api` · `PF3 un doctor nuevo en la especialidad entra al final`<br>`pantallas` · `PF3 hay una lista por especialidad con sus doctores en orden`<br>`pantallas` · `PF3 con un solo doctor no hay botones`<br>`pantallas` · `PF3 bajar al primero y guardar cambia el orden` | T13, T15, T27, T28, T30 |
| PF4 | `reparto` · `079 PF4 la misma persona recibe siempre el mismo orden`<br>`reparto` · `079 PF4 al azar entre dos, cada uno recibe entre 45 y 55 de cada 100 personas`<br>`reparto` · `079 PF4 la semilla es la persona y la especialidad`<br>`motor` · `079 PF4 el motor ofrece a cada persona su primero disponible`<br>`motor` · `079 PF4 sin semilla se usa el orden`<br>`anterior` · `079 PF4 huecosProfesional pasa al motor la semilla de la persona` | `api` · `PF4 la misma persona ve lo mismo al preguntar dos veces`<br>`api` · `PF4 el motivo es azar`<br>`api` · `PF4 el cerebro ofrece al mismo doctor que recepción`<br>`api` · `PF4 sin persona se usa el orden` | T24, T25, T26, T30 |
| PF5 | `reparto` · `079 PF5 con pesos 70 y 30 el primero recibe entre 67 y 73 de cada 100 personas`<br>`reparto` · `079 PF5 un doctor con peso 0 queda siempre el último`<br>`motor` · `079 PF5 con peso 0 solo se ofrece si nadie más puede`<br>`orden-api` · `079 PF5 todos los pesos en 0 se rechaza` | `api` · `PF5 guardar pesos responde 200`<br>`api` · `PF5 con pesos 100 y 0 todas las personas ven al de 100`<br>`api` · `PF5 al de peso 0 se le ofrece cuando nadie más puede`<br>`api` · `PF5 al cambiar los pesos cambia a quién ven`<br>`api` · `PF5 todos los pesos en 0 responde 422`<br>`pantallas` · `PF5 los pesos no se ven con la regla del orden`<br>`pantallas` · `PF5 con el reparto aparecen los pesos y su porcentaje`<br>`pantallas` · `PF5 guardar los pesos los deja en la base`<br>`migracion` · `PF5 la base rechaza un peso de 101` | T24, T25, T27, T28, T30 |
| PF6 | `textos` · `079 PF6 cada motivo tiene su texto` | `pantallas` · `PF6 al elegir una hora se dice por qué ese doctor`<br>`pantallas` · `PF6 con un doctor elegido dice que lo elegiste` | T29, T30 |
| PF7 | `api-interna` · `079 PF7 la regla acepta azar y reparto y una desconocida se degrada a orden` | `api` · `PF7 la regla admite azar y reparto`<br>`api` · `PF7 una regla desconocida responde 422`<br>`pantallas` · `PF7 la sección dice la regla vigente`<br>`pantallas` · `PF7 el selector tiene las cuatro reglas`<br>`pantallas` · `PF7 elegir el reparto se guarda`<br>`pantallas` · `PF7 a 390 px la sección no se sale` | T25, T28, T30 |
| RG1 | `migracion-0050` · `079 RG1 la migración 0050 solo añade`<br>`motor` · `079 RG1 sin exclusiones, sin lista de salas y con el orden copiado el motor decide igual` | `migracion` · `RG1 la migración aplica sobre una base con datos de antes`<br>`migracion` · `RG1 cada tipo lo atienden los mismos doctores en el mismo orden`<br>`migracion` · `RG1 cada enlace queda con el orden de su doctor y peso 1`<br>`migracion` · `RG1 no hay exclusiones`<br>`migracion` · `RG1 los tipos quedan sin precio, sin sesiones, sin lista y visibles`<br>`migracion` · `RG1 migrar otra vez no cambia nada` | T03, T04, T12 |
| RG2 | `profesionales` · `079 RG2 un servicio de otra organización cuenta como inexistente al excluir` | `api` · `RG2 excluir un tipo de otra organización responde 422`<br>`api` · `RG2 la especialidad de otra organización responde 404 al guardar su orden`<br>`migracion` · `RG2 la base rechaza excluir un tipo de otra organización` | T04, T15, T17, T30 |
| RG3 | `orden-api` · `079 RG3 con la bandera apagada la ruta del orden responde 404` | (el guion `e2e-profesionales-sin-bandera.mjs` de la 075, en la regresión: Q08, pasos 7 y 8) | T27 |
| RG4 | `anterior` · `079 RG4 las citas de prueba no cuentan como última cita` | `api` · `RG4 una cita de prueba no cuenta` | T26, T30 |
| RG5 | `reparto` · `079 RG5 fraccionDeSemilla da los valores fijados`<br>`reparto` · `079 RG5 el reparto no depende del orden de la entrada`<br>`motor` · `079 RG5 el motor da lo mismo con la entrada en otro orden` | (Q07, paso 4: sin `Math.random`) | T24, T25 |
| RG6 | `cerebro` · `079 RG6 las llaves de un servicio en el contexto no cambian` | `api` · `RG6 agendaPreferida conserva sus llaves` | T20, T23, T31 |
| RG7 | `orden-api` · `079 RG7 un operador no puede guardar el orden de una especialidad` | `api` · `RG7 un operador no puede guardar el orden`<br>`api` · `RG7 un supervisor sí puede`<br>`api` · `RG7 un operador no puede excluir tipos`<br>`api` · `RG7 un supervisor no cambia la regla` | T27, T30 |
| AN1 | `cerebro` · `079 AN1 ni precio ni sesiones ni salas viajan al cerebro` | `api` · `AN1 cada servicio del contexto tiene solo las llaves del contrato`<br>`api` · `AN1 el contexto no nombra precios ni sesiones` | T20, T23 |
| AN2 | `cerebro` · `079 AN2 un tipo oculto no sale en el contexto`<br>`cerebro` · `079 AN2 pedir horas de un tipo oculto responde servicio_invalido`<br>`reserva` · `079 AN2 el agente no reserva un tipo oculto` | `api` · `AN2 el contexto no lista el tipo oculto`<br>`api` · `AN2 pedir horas del tipo oculto responde servicio_invalido`<br>`api` · `AN2 el agente no reserva un tipo que se ocultó después de ofrecerlo` | T20, T23 |
| AN3 | `migracion-0050` · `079 AN3 la migración no escribe en servicio.especialidad_id ni en la regla` | `migracion` · `AN3 ningún tipo cambió de especialidad`<br>`migracion` · `AN3 la regla sigue siendo la de antes` | T03, T04 |
| AN4 | — | `api` · `AN4 agendar un tipo de varias sesiones crea una sola cita` | T23 |
| AN5 | — | `api` · `AN5 la cita del agente queda con el doctor ofrecido`<br>`api` · `AN5 la cita de recepción queda con el doctor de la hora` | T30 |

## Lo que queda para el dueño

Todo lo de las fases 0–5 lo construyen y lo verifican agentes. Al dueño le
quedan **solo** estas tareas y esta lista.

**Tareas** (detalle en la fase 6):

1. **O01** — aprobar la fusión en `codex/coolify-deploy`, el `push` y el
   despliegue (con respaldo antes).
2. **O02** — pedirle a la clínica la lista (tipo → especialidad, quién no
   hace qué, precios, consultorios, variantes, orden) y aprobar que se
   cargue.
3. **O03** — la prueba por WhatsApp y la revisión a la semana.

**Lo que ningún guion comprueba** (una sola lista):

1. **Si se ve bien.** Los guiones afirman que cada texto, cada grupo y cada
   botón existe y que la sección nueva no se sale a 390 px; no juzgan el
   modo oscuro ni si la pantalla de Tipos de cita se lee cómoda con 10
   especialidades.
2. **Si los textos suenan bien** para la clínica (de «tú», sin giros
   mexicanos), sobre todo las ocho frases del motivo.
3. **Los datos reales**: qué especialidad lleva cada tipo y quién no hace
   qué. Un enlace mal puesto deja un tipo sin nadie; la pantalla lo avisa,
   pero decidirlo es de la clínica.
4. **Nea real.** Aquí solo se prueba el contrato. Que el agente no mencione
   una variante oculta depende además de que no esté escrita en el
   conocimiento del agente.
5. **El reparto con personas de verdad.** Las unitarias prueban 10.000
   personas inventadas; con 30 pacientes en una semana, un 70/30 puede verse
   como 60/40. Es lo esperable.
6. **El formato del precio.** `formatMoneyCents` usa por defecto el formato
   `es-MX`; el guion solo comprueba las cifras. Si la clínica lo quiere con
   el formato colombiano, es un cambio aparte en `src/lib/money.ts`.
7. **Producción**: el respaldo, la migración aplicada y las comprobaciones de
   la O01.
8. **Las decisiones corregibles** de
   [spec § Decidido por Claude](spec.md#decidido-por-claude-corregibles): si
   una no convence, dice qué cambiar.

# Tareas 078 — Disponibilidad por fecha

[Spec](spec.md) · [Plan](plan.md) · [Modelo de datos](data-model.md) ·
[Contrato](contracts/disponibilidad-por-fecha.md) · [Guiones E2E](e2e.md)

> **Nadie prueba a mano.** Cada criterio de la spec tiene una prueba unitaria
> con nombre o una comprobación E2E con etiqueta que sale distinto de cero si
> falla ([Trazabilidad](#trazabilidad)). Las `Q` solo corren comandos. Lo
> construyen agentes sin una persona al lado; el dueño solo hace lo de la
> fase 8.

## Cómo leer esta lista

- **T·· = desarrollo. Q·· = verificación. O·· = operación** (Coolify y la
  clínica: el dueño o el agente `deploy-ops`). Cada `T` está cubierta por una
  `Q`. Quien hace una `T` no marca su `Q`.
- **«Necesita»**: lo que debe estar hecho antes de empezar. Una `T` partida
  (`T17a`, `T17b`) cuenta como hecha cuando están todas sus partes, en orden.
- **[P]**: se puede **escribir** a la vez que las demás [P] de su fase; dos
  tareas [P] nunca tocan el mismo archivo. **Ninguna tarea que corre la app o
  la base es [P]**: el puerto 3260 y la base `vocero_075_e2e` son uno solo.
- **Entre corchetes**, los criterios de la [spec](spec.md#historias-y-criterios)
  que la tarea sirve.
- **Dónde se trabaja**: en la rama `078-disponibilidad-por-fecha`, que crea
  quien orquesta desde `codex/coolify-deploy`. Sin ramas por tarea, sin PR,
  **sin `push`** (el `push` es de la O01).
- **Ritual de cada `T`** (y de cada parte):
  1. Si es código puro, escribe primero la prueba y córrela: debe fallar.
  2. Escribe el código hasta que la prueba pase.
  3. `pnpm typecheck && pnpm lint && pnpm test` en verde.
  4. **Un commit** con el mensaje exacto de la entrega (termina en `[Tnn]`:
     la Q lo busca), en español, con la línea `Co-Authored-By:` de tu sesión.
     Solo los archivos de la entrega (`git add <archivos>`, nunca
     `git add -A`).
  5. Si no se pudo cerrar, no hagas commit: deja escrito qué falló.
  6. Tamaño: unas 150–250 líneas cambiadas. Si crece, parte la tarea en otra
     letra antes de seguir y anótalo en la entrega.
- **Ritual de cada `Q`**: corre los comandos en orden. Cada uno dice qué debe
  salir. Si algo sale distinto, la `Q` está en rojo: anota el comando y su
  salida, y la `T` vuelve a quien la hizo. **Ninguna `Q` pide mirar la
  pantalla.**
- **Un archivo de pruebas suelto**: `pnpm test tests/unit/<archivo>.test.ts`,
  **sin `--`**.
- **`pnpm build` y `next dev` comparten `.next/`.** Corre `pnpm build` con la
  app parada.
- **Antes de un guion largo**: `pmset -g batt`. Con batería, el equipo
  duerme y el guion se queda colgado: conéctalo a la corriente.

### Reglas para todas las tareas

1. **No inventes firmas.** Nombres de funciones, tipos, rutas, textos y
   códigos de error están en [plan.md](plan.md), [data-model.md](data-model.md),
   el [contrato](contracts/disponibilidad-por-fecha.md) y [e2e.md](e2e.md).
2. **Anclas, no números de línea.** El código se señala por el nombre de la
   función. Búscalo con `grep -n`.
3. **Toda consulta pasa por `scoped()`** (`src/lib/db/tenant.ts`), con
   `organizationId`.
4. **Las pruebas unitarias no usan Postgres.** Simulan módulos con `vi.mock`
   por su alias (patrón: `tests/unit/profesionales-carga.test.ts` y
   `tests/unit/bot-availability-date.test.ts`). Por eso cada regla se escribe
   como **función pura**; el SQL y la carrera los prueban los guiones.
5. **Las dos banderas se simulan, no se leen**
   (`vi.mock("@/server/agenda/flag", …)` y
   `vi.mock("@/server/agenda/profesionales/flag", …)`). La prueba pasa igual
   con `AGENDA=on PROFESIONALES=on pnpm test` y con `pnpm test`.
6. **Nombres de casos.** Los que la [trazabilidad](#trazabilidad) nombra se
   llaman **exactamente** así (empiezan por `078 <criterio> `): la Q09 los
   busca con `grep -rF`.
7. **Ruta nueva = bandera en la primera línea del handler**, dentro de
   `withAuth`: `if (!profesionalesEnabled()) return profesionalesDisabledResponse();`.
8. **Textos en pantalla**: en español, de «tú»; Doctor / Consultorio / Tipo
   de cita salen de `useVocabulario()`. Los guiones buscan los textos de
   [plan § 9](plan.md#9-pantallas) y [e2e.md](e2e.md): si cambias uno, cambia
   los dos.
9. **No toques** `src/server/agenda/availability.ts`,
   `src/components/bookings/block-dialog.tsx`,
   `src/app/api/bot/bookings/route.ts` ni nada del proyecto Nea.
10. **Nombres de pruebas**: `tests/unit/disponibilidad-<tema>.test.ts`, salvo
    cuando se amplía una que ya existe.
11. **Secretos**: nunca imprimas valores de `.env` ni de `.env.e2e-075`.
    `.env*`, `scratch/` y `.dev-media/` están en `.gitignore`.
12. **Sin nombres reales.** El repositorio es público: en pruebas, guiones y
    documentos solo los nombres de prueba de [e2e.md](e2e.md) («Dra. Fechas»,
    «Dra. Ruiz»…). Los doctores, consultorios y horarios de la maqueta no son
    datos.
13. **Firmas que ya existen y engañan** (las de la regla 12 de la
    [075](../075-agenda-por-profesional/tasks.md#reglas-para-todas-las-tareas)
    siguen valiendo). Además:
    - `puedeEditarHorario(actor, profesionalId, sedeIds)` con `sedeIds`
      vacío devuelve `"directo"` a cualquiera que configure alguna sede.
    - `createBlock` (`src/server/agenda/service.ts`) usa su propia conexión:
      no va dentro de una transacción.
    - `weekdayKeyOf(diaISO, tz)` necesita la zona; `weekdayKeyOfDate(iso)`
      (`src/lib/time/calendar.ts`) no.
    - Una fecha «YYYY-MM-DD» se compara como texto: `a < b` vale.
    - `reclamarYCerrar` y `leerPropuesta` son **privadas** de su archivo
      (`solicitudes.ts`, `carga.ts`): una prueba no las importa si la tarea
      no dice que se exportan.
    - `tomarTurnoDeAgenda` espera **5 s como mucho** y no es reentrante
      ([plan § 6, «El turno tiene tope»](plan.md#en-el-servidor)).
    - Un cuerpo que no pasa su esquema Zod sale de `parseBody` como
      `422 invalid_body` (nunca `400`).
    - No hay sistema de avisos flotantes («toast») ni `Sheet`/`Dialog` en
      `src/components/ui/`: no los busques ni los instales.
14. **Las pruebas también se compilan** (`tsconfig.json` incluye `tests/`), y
    varias simulan la base **por orden de consultas** o comparan un objeto
    **entero**. Si tu cambio añade una llave a un tipo, una consulta a una
    función o una llave a una respuesta y por eso una prueba que ya existía
    deja de compilar o de pasar: arréglala en el mismo commit (la llave
    nueva, o un `[]` más para la consulta nueva) y añade el archivo a la
    entrega. **Nunca** cambies lo que la prueba afirma. Las entregas ya
    nombran las que se sabe que se rompen; las demás candidatas son las
    `tests/unit/profesionales-*.test.ts` que simulan `@/lib/db`.
15. **Ruta nueva = fila en el registro.** `tests/unit/profesionales-rutas-rol.test.ts`
    falla si una ruta de `src/app/api` no está en
    `scripts/lib/profesionales-rutas.mjs` (o si está y no existe). Cada tarea
    que crea una ruta añade su fila en el mismo commit, con el valor de
    [plan § 10, «Registro de rutas»](plan.md#registro-de-rutas-de-la-cuenta-del-doctor).

## Entorno de pruebas

El de la 075, sin cambios (ver [e2e.md § 1](e2e.md#1-reglas), punto 2): app en
`http://localhost:3260`, base `vocero_075_e2e`, archivo `.env.e2e-075`,
Postgres local en `127.0.0.1:5432`. Los ayudantes viven en `scratch/`
(ignorada por git). **En esta copia del repositorio no están** (comprobado el
29 de diciembre: `ls scratch | grep 075` no imprime nada): la Q01 los recrea.

## Orden y paralelismo

```text
Q01
 ├─ Fase 1  T01 ∥ T02 ∥ T03 → T04 → Q02          (horizonte; no depende de la migración)
 └─ Fase 2  T05 → T06 → Q03
      ├─ Fase 3  T07 ∥ T08 ∥ T09
      └─ Fase 4  T10 → T11 → T12 → T13 ; T14 (tras T06) → Q04
           └─ Fase 5  T15 → T16 → T17a → T17b → T18 → T19 → T20 → T21 → T22 → Q05
                ├─ Fase 6  T23 → T24 → T25 → T26 → T27 → T28 → T29 → T30 → T31 ; T32 ∥ T33 → T34 → T35 → Q06, Q07
                └─ Fase 7  T36 → T37 → T38 → Q08
                     └─ Cierre  T39 ∥ T40 → Q09 → Fase 8 (O01 → O02 → O03 → O04 → O05)
```

La fase 1 y la fase 2 se pueden escribir a la vez. T02 y T10–T11 tocan el
mismo archivo (`motor.ts`): T02 va primero. T15 y T16 tocan el mismo
registro de rutas (regla 15): van una detrás de otra.

### Hitos

| Hito | Qué funciona | Cierra |
|---|---|---|
| H1 | Agenda a 120 días y reparto que salta. | Q02 |
| H2 | Tablas y tipos. | Q03 |
| H3 | El motor ofrece fechas sueltas y respeta la reserva. | Q04 |
| H4 | La API entera, con Pendientes. | Q05 |
| H5 | La pantalla. | Q07 |
| H6 | Copiar. | Q08 |
| H7 | Todo verde, con regresión y documentos. | Q09 |
| H8 | En Oral 10, con las fechas reales. | O05 |

---

## Fase 0 · Entorno

- [x] **Q01** · Entorno de verificación y línea base. *Necesita: —*
  1. `git branch --show-current` → `078-disponibilidad-por-fecha`.
     `git status --short` → vacío.
  2. `test -d node_modules || pnpm install --frozen-lockfile` → sale 0.
  3. `pg_isready -h 127.0.0.1 -p 5432` → `127.0.0.1:5432 - accepting connections`.
     `pmset -g batt | head -1` → contiene `AC Power`.
  4. Si falta `.env.e2e-075` o algún ayudante
     (`ls scratch/url-075.sh scratch/base-075.sh scratch/app-075.sh scratch/parar-075.sh scratch/correr-075.sh scratch/pantallas-075.sh scratch/regresion-075.sh`
     da algún error): créalos copiando **literalmente** los bloques de
     `specs/075-agenda-por-profesional/tasks.md`, tarea Q01, pasos 4 a 6
     (`scratch/preparar-e2e-075.mjs` y los ayudantes). No copies ningún valor
     de `.env` a mano: el paso 5 de allí lo hace en memoria. Si
     `.env.e2e-075` **ya existe**, no corras `preparar-e2e-075.mjs` (sale con
     `1` a propósito para no pisarlo): crea solo los ayudantes que falten.
  5. Crea `scratch/commits-078.sh`:

     ```bash
     #!/bin/sh
     # Uso: sh scratch/commits-078.sh T01 T02 …   → nada si cada tarea tiene su commit
     for t in "$@"; do git log --format=%s codex/coolify-deploy..HEAD | grep -qF "[$t]" || echo "falta $t"; done
     ```

     y `scratch/pantallas-078.sh` (el guion de pantallas de la 078, dos
     corridas reiniciando la app entre una y otra, como `pantallas-075.sh`):

     ```bash
     #!/bin/sh
     # Uso: sh scratch/pantallas-078.sh <prefijo de log> [secciones]
     cd "$(dirname "$0")/.." || exit 1
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     for n in 1 2; do
       [ "$(lsof -tiTCP:3260 -sTCP:LISTEN | wc -l | tr -d ' ')" = 0 ] || { sh scratch/parar-075.sh > /dev/null; sleep 2; }
       sh scratch/app-075.sh scratch/app-$1-$n.log > /dev/null
       SECCIONES="$2" node --env-file=.env.e2e-075 scripts/e2e-disponibilidad-pantallas.mjs > scratch/$1-$n.log 2>&1
       echo "$1 corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/$1-$n.log)"
     done
     sh scratch/parar-075.sh > /dev/null
     ```

     y `scratch/regresion-api-078.sh` — los guiones de la 075, **cada uno
     sobre su base nueva y con la app recién arrancada** (`next dev` no
     aguanta todos seguidos; es la receta de la Q11 de la 075). El de la
     bandera apagada no prepara nada: usa la cita y las cuentas que deja
     `gestion`, así que va detrás de él y sobre **su** base:

     ```bash
     #!/bin/sh
     # Uso: sh scratch/regresion-api-078.sh <prefijo>   (q01-078, q05-078, q07-078, q09-078)
     cd "$(dirname "$0")/.." || exit 1
     P="$1"
     fallos() { grep "  FAIL" scratch/$P-$1-1.log | sort > scratch/$P-$1.fallos; }
     {
       sh scratch/parar-075.sh > /dev/null
       for G in profesionales profesionales-cerebro profesionales-cuenta profesionales-gestion; do
         sh scratch/base-075.sh > /dev/null
         sh scratch/app-075.sh scratch/app-$P-$G.log > /dev/null
         sh scratch/correr-075.sh e2e-$G $P-$G; fallos $G
         sh scratch/parar-075.sh > /dev/null; sleep 2
       done
       # Sobre la base que dejó `gestion`: la bandera apagada…
       sh scratch/app-075.sh scratch/app-$P-sin-bandera.log vocero_075_e2e PROFESIONALES=off > /dev/null
       sh scratch/correr-075.sh e2e-profesionales-sin-bandera $P-sin-bandera; fallos sin-bandera
       sh scratch/parar-075.sh > /dev/null; sleep 2
       # …y las pantallas de la 075, sobre otra base nueva (arranca y para la app él mismo).
       sh scratch/base-075.sh > /dev/null
       sh scratch/pantallas-075.sh $P-pantallas; fallos pantallas
     } | sed "s/^$P-//" | tee scratch/$P-resumen.txt
     ```

     Imprime **al terminar** doce líneas
     `<guion> corrida <n> exit=… fallos=…` (las mismas quedan en
     `scratch/<prefijo>-resumen.txt`, sin el prefijo, para compararlas con
     `diff`) y deja seis archivos `scratch/<prefijo>-<guion>.fallos` con los
     `FAIL` de la primera corrida. Un guion que se cae sin imprimir ningún
     `FAIL` deja su `.fallos` vacío: por eso las Q comparan **también** el
     resumen (ahí está su `exit`). Tarda: corre con el equipo enchufado.

  6. `test -x "$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell" && echo hay-chromium`
     → `hay-chromium`. Si no: `ls $HOME/Library/Caches/ms-playwright/` y
     corrige la ruta en los ayudantes.
  7. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
     Anota en `scratch/q01-078-pruebas.txt` la línea `Test Files … passed`.
  8. **Línea base de regresión** (sin la 078), con la app parada
     (`sh scratch/parar-075.sh` → `0`):
     `sh scratch/regresion-075.sh q01-078` → cinco líneas
     `<guion> exit=… <resumen>` (deja `scratch/q01-078-<guion>.fallos` de
     `calendario`, `citas-meet`, `recordatorios`, `bajas` y `selftest`);
     después `sh scratch/regresion-api-078.sh q01-078` → doce líneas
     `… exit=… fallos=…`.
     `ls scratch/q01-078-*.fallos | wc -l | tr -d ' '` → `11`;
     `wc -l < scratch/q01-078-resumen.txt | tr -d ' '` → `12`.
     No hace falta que estén en verde: las Q siguientes comparan con esto.
  9. `sh scratch/parar-075.sh` → `0`. `git status --short` → vacío.

---

## Fase 1 · Horizonte [H1, H2, H5, H6, RG8] — hito H1

- [x] **T01** [P] [H1] · El tope de «Agenda abierta» sube a 120. *Necesita: Q01*
  - **Entrega** · archivos: `src/server/agenda/settings.ts`, `src/components/settings/agenda-client.tsx`, `src/lib/time/slots.ts`, `tests/unit/disponibilidad-horizonte.test.ts` · commit `feat(078): la agenda se abre hasta 120 días [T01]`
  - **Casos con nombre**: `078 H1 el tope de la agenda abierta es 120`.
  - **Qué hacer**:
    1. En `settings.ts`, `LIMITS.maxDaysAhead` → `{ min: 1, max: 120 }`.
    2. En `agenda-client.tsx`, el `<Input id="ahead" …>` → `max={120}`.
    3. En `slots.ts`, corrige los **dos** comentarios que dicen «60» (el de
       la cabecera de `MAX_DIAS_VENTANA`, «la ventana configurable de la
       agenda es de 60», y el «Tope defensivo: la ventana máxima configurable
       es de 60 días» de `eachDateInRange`): ahora es 120
       (`grep -n "de 60" src/lib/time/slots.ts` → nada). No cambies
       `MAX_DIAS_VENTANA` ni ningún `60_000`.
  - **Prueba**: `expect(LIMITS.maxDaysAhead).toEqual({ min: 1, max: 120 })`.
    Y `normalizarVentana` (comprobado leyendo la función: **no** recorta un
    `toISO` explícito al horizonte; solo a `MAX_DIAS_VENTANA`):
    `normalizarVentana({ hoyISO: hoy, maxDaysAhead: 120 })` (sin `fromISO`
    ni `toISO`) devuelve `{ fromISO: hoy, toISO: addDaysISO(hoy, 120) }`; con
    `toISO: addDaysISO(hoy, 200)` devuelve ese mismo día (200), sin recortar.
  - **Hecho cuando**: `grep -rn "max: 60\|max={60}" src/server/agenda/settings.ts src/components/settings/agenda-client.tsx` no imprime nada.

- [x] **T02** [P] [H5] · `estaLibre` sin recorrer la lista entera. *Necesita: Q01*
  - **Entrega** · archivos: `src/server/agenda/profesionales/motor.ts`, `tests/unit/disponibilidad-rendimiento.test.ts` · commit `perf(078): estaLibre con índice ordenado [T02]`
  - **Casos con nombre**: `078 H5 estaLibre da lo mismo que el recorrido de antes`; `078 H5 calcular 120 días tarda menos de 500 ms`.
  - **Qué hacer**: [plan § 4.2](plan.md#42-estalibre-sin-recorrer-la-lista-entera).
    La firma de `estaLibre` no cambia. Antes de cambiarla, copia la versión de
    hoy dentro de la prueba como `estaLibreDeAntes` (es la referencia).
  - **Prueba**:
    1. Generador con semilla fija (un `mulberry32` de 6 líneas dentro de la
       prueba): 200 listas de 0 a 60 intervalos al azar (algunos cruzados
       entre sí, algunos con fecha inválida `"x"`), y 50 consultas por lista →
       `estaLibre` y `estaLibreDeAntes` coinciden en las 10.000.
    2. Añadir un intervalo a una lista ya consultada y volver a consultar →
       ve el nuevo (el índice se rehace al cambiar el largo).
    3. Rendimiento: la entrada de [plan § 11](plan.md#11-pruebas); mediana de
       5 corridas de `calcularHuecos` < 500 ms. Corre antes la misma entrada
       con el código de hoy y deja el número en un comentario de la prueba
       (`// antes del índice: N ms`).
  - **Hecho cuando**: `pnpm test tests/unit/profesionales-motor-base.test.ts tests/unit/profesionales-motor.test.ts tests/unit/profesionales-reserva.test.ts` sigue en verde sin tocar esos archivos.

- [x] **T03** [P] [H2, H6] · El reparto salta al primer día con agenda. *Necesita: Q01*
  - **Entrega** · archivos: `src/server/agenda/spread.ts`, `tests/unit/agenda-huecos-por-fecha.test.ts`, `tests/unit/bot-availability-date.test.ts`, `tests/unit/profesionales-bot-availability.test.ts` (en estos dos, **solo** las dos llaves nuevas donde comparan `query` entero) · commit `feat(078): el reparto salta al primer día con agenda [T03]`
  - **Casos con nombre**: `078 H2 el reparto salta al primer día con agenda`; `078 H2 con horas en la ventana no salta`; `078 H2 sin horas en todo el horizonte no salta`; `078 H6 el salto no mira el modo de la agenda`.
  - **Qué hacer**: [plan § 4.3](plan.md#43-el-salto-del-reparto-armarhuecos-puro),
    pasos 1–5, en `armarHuecos`; `ConsultaDeHuecos` gana `windowStart` y
    `emptyUntil`. En la rama con `date`, los dos van `null`.
  - **Prueba** (en el archivo que ya prueba `armarHuecos`; copia su ayudante
    de huecos): hoy = lunes; `days: 5`, `maxDaysAhead: 120`.
    - huecos solo a 70 y 72 días → `slots[0].dayIso` es el día 70,
      `windowStart` ese día, `emptyUntil` el 69, `coveredUntil` el día 74;
    - con `limit: 2` y tres huecos el día 70 → `coveredUntil` es el día 70;
    - huecos mañana y a 70 días → solo los de mañana; `windowStart` = hoy,
      `emptyUntil: null`;
    - sin ningún hueco → `slots: []`, `windowStart` = hoy, `emptyUntil: null`;
    - hueco a 121 días (más allá del horizonte) → no salta;
    - sin `days` → como hoy (`emptyUntil: null`);
    - `armarHuecos` no recibe nada que diga el modo: el caso H6 llama con
      huecos sin `profesional` y afirma el mismo salto.
  - **Hecho cuando**: los casos que ya había pasan sin cambiarlos, salvo
    añadir las dos llaves donde comparan `query` entero. La ruta
    `GET /api/bot/availability` devuelve el `query` de `armarHuecos` tal cual
    (comprobado), así que las llaves aparecen en su respuesta **en este
    commit** y tres pruebas más las ven:
    - `tests/unit/agenda-huecos-por-fecha.test.ts`: dos `expect(query).toEqual({…})`;
    - `tests/unit/bot-availability-date.test.ts`: dos `expect(json!.query).toEqual({…})`;
    - `tests/unit/profesionales-bot-availability.test.ts`: dos
      `toEqual` de `query` entero y la lista exacta de llaves
      (`["agendaPreferida", "coveredUntil", "date", …]`), que gana
      `"emptyUntil"` y `"windowStart"` **en orden alfabético**.
    Búscalas con `grep -n "query).toEqual\|queryDe(json)).sort()" tests/unit/*.test.ts`.
    Con `date`, las dos van `null`; sin `date`, `windowStart` es el primer
    día de la ventana y `emptyUntil` es `null` si no hubo salto.

- [x] **T04** [RG8] · El contrato del cerebro y su documento. *Necesita: T03*
  - **Entrega** · archivos: `docs/openapi.json`, `tests/unit/openapi.test.ts`, `tests/unit/bot-availability-date.test.ts`, `tests/unit/profesionales-bot-availability.test.ts`, `scripts/e2e-profesionales-sin-bandera.mjs` (solo `BOT_QUERY_DE_ANTES`) · commit `docs(078): windowStart y emptyUntil en el contrato del cerebro [T04]`
  - **Casos con nombre**: `078 RG8 ConsultaDeHuecos documenta windowStart y emptyUntil`; `078 RG8 la ruta devuelve query entero en las dos agendas`.
  - **Qué hacer**:
    1. `src/app/api/bot/availability/route.ts` **no se toca** (comprobado:
       las tres respuestas —la clásica, `vacio()` y la de profesional—
       devuelven el `query` de `armarHuecos` con `query` o `...query`).
       En `scripts/e2e-profesionales-sin-bandera.mjs`, la lista
       `BOT_QUERY_DE_ANTES` (la usan dos filas `R3 …` que comparan las llaves
       **exactas** de `query` con la bandera apagada) gana `"windowStart"` y
       `"emptyUntil"`: las dos llaves no dependen de la bandera (H6).
    2. En `docs/openapi.json`, esquema `ConsultaDeHuecos`: las dos
       propiedades, con las descripciones del
       [contrato § 1.1](contracts/disponibilidad-por-fecha.md#11-get-apibotavailability--dos-llaves-nuevas-en-query).
    3. Caso nuevo en `openapi.test.ts` que lee el JSON y afirma que
       `ConsultaDeHuecos.properties` tiene las dos llaves.
    4. En las dos pruebas de la ruta, un caso que simula huecos solo a 70
       días y afirma `json.query.windowStart` y `json.query.emptyUntil`.
  - **Hecho cuando**: `pnpm test tests/unit/openapi.test.ts` en verde y
    `node --check scripts/e2e-profesionales-sin-bandera.mjs` sale 0.

- [x] **Q02** · Horizonte — hito H1. *Necesita: T01–T04*
  1. `sh scratch/commits-078.sh T01 T02 T03 T04` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/disponibilidad-horizonte.test.ts tests/unit/disponibilidad-rendimiento.test.ts tests/unit/agenda-huecos-por-fecha.test.ts tests/unit/openapi.test.ts` → `4 passed` en archivos.
  4. `grep -c "windowStart\|emptyUntil" docs/openapi.json` → 2 o más.
  5. `git diff codex/coolify-deploy..HEAD --stat -- src/server/agenda/availability.ts | wc -l | tr -d ' '` → `0`.

---

## Fase 2 · Modelo de datos [RG4] — hito H2

- [x] **T05** [RG4] · Esquema y migración 0049. *Necesita: Q01*
  - **Entrega** · archivos: `src/lib/db/ids.ts`, `src/lib/db/schema.ts`, `src/lib/agenda-profesionales.ts` (**solo** `SolicitudDto.tipo`), `drizzle/0049_disponibilidad_por_fecha.sql`, `drizzle/meta/_journal.json`, `drizzle/meta/0049_snapshot.json`, `tests/unit/disponibilidad-migracion.test.ts` · commit `feat(078): tablas de fechas, series y festivos (0049) [T05]`
  - **Casos con nombre**: `078 RG4 las tres tablas llevan organization_id NOT NULL`; `078 RG4 los índices únicos van antes de las claves compuestas`.
  - **Qué hacer**: [data-model §§ 1–4](data-model.md), al pie de la letra.
    El número es **0049**: si `ls drizzle/*.sql | tail -1` ya muestra un
    `0049_`, para y avisa (otra spec se adelantó).
    En el mismo commit, en `src/lib/agenda-profesionales.ts`, cambia **solo**
    `SolicitudDto.tipo` a `"horario" | "ausencia" | "fechas"`: `solicitudes.ts`
    tipa la fila que lee con `SolicitudDto["tipo"]` y, si el `enum` de la
    columna gana `"fechas"` y ese tipo no, `pnpm typecheck` se pone en rojo.
    `PropuestaCambio` **no** se toca aquí (es de T06).
  - **Prueba** (lee el archivo SQL como texto; patrón:
    `tests/unit/profesionales-restricciones-0047.test.ts`): cada
    `CREATE TABLE` de las tres tablas contiene
    `"organization_id" text NOT NULL`; la posición de
    `CREATE UNIQUE INDEX "serie_fecha_org_id_uq"` es menor que la de
    `"franja_fecha_serie_fk"`; el archivo contiene
    `DROP INDEX IF EXISTS "solicitud_cambio_abierta_uq"` y
    `in ('horario', 'ausencia')`; no contiene `btree_gist`.
  - **Hecho cuando**: `pnpm db:generate 2>&1 | grep -c "No schema changes"`
    → `1` (corrido otra vez no genera nada) y `ls drizzle/*.sql | wc -l | tr -d ' '`
    → `50`. `pnpm db:generate` no se conecta a ninguna base.

- [x] **T06** [RG4] · Tipos compartidos. *Necesita: T05*
  - **Entrega** · archivos: `src/lib/disponibilidad-fechas.ts` (solo tipos y `LIMITES_078`), `src/lib/agenda-profesionales.ts`, `src/server/agenda/profesionales/carga.ts` (solo `leerPropuesta`), `src/server/agenda/profesionales/contexto.ts` (solo `fechas: []`), `src/server/agenda/profesionales/solicitudes.ts` (solo las ramas neutras de abajo), `tests/unit/profesionales-carga.test.ts`, `tests/unit/profesionales-rejilla.test.ts` (su constante `RECURSOS` gana `fechas: []`) · commit `feat(078): tipos de fechas y la propuesta de tipo fechas [T06]`
  - **Casos con nombre**: `078 Y2 leerPropuesta entiende una propuesta de fechas`.
  - **Qué hacer**: [data-model § 5](data-model.md#5-tipos-compartidos).
    `RecursosCalendario.fechas` es obligatorio: donde se construye hoy
    (`armarRecursos`), devuelve `fechas: []` por ahora (lo llena T20).
    `leerPropuesta`: la rama `fechas` de
    [plan § 5](plan.md#carga-y-fachada). Hoy es privada de `carga.ts`:
    **expórtala** (la prueba la importa).
  - **Prueba**: `leerPropuesta` con una propuesta de fechas válida la
    devuelve; con `operacion` que no es objeto, `null`; las de `horario` y
    `ausencia` siguen igual.
  - **Hecho cuando**: `pnpm typecheck && pnpm test` en verde. Al ganar
    `PropuestaCambio` la variante `fechas`, **dejan de compilar** los sitios
    de `solicitudes.ts` que hoy dan por hecho «si no es `horario`, es
    `ausencia`» (no son `switch`: son `if`/ternarios; `pnpm typecheck` los
    lista). Ciérralos aquí con una rama **neutra** y el comentario
    `// 078 T19` (T19 la reemplaza por la de verdad); «devolver lo mismo que
    `ausencia`» no compila, porque `fechas` no tiene `desdeUtc`:

    | Función (`solicitudes.ts`) | Qué escribir |
    |---|---|
    | `citasAfectadas` | tras la rama `ausencia`: `if (propuesta.tipo === "fechas") return []; // 078 T14` |
    | `resumenDePropuesta` | tras la rama `ausencia`: `if (propuesta.tipo === "fechas") return "Cambio de fechas."; // 078 T19` |
    | `resumenDeSede` | la condición pasa de `propuesta.tipo === "ausencia" \|\| sedeId === null` a `propuesta.tipo !== "horario" \|\| sedeId === null` (se queda así) |
    | `sedesTocadas` | tras la rama `ausencia`: `if (propuesta.tipo === "fechas") return [null]; // 078 T19` |
    | `prepararCambio` | en el paso 2, `else` → `else if (propuesta.tipo === "ausencia")` (se queda así) |
    | `proponerCambio` | antes del `createBlock` del final: `if (propuesta.tipo !== "ausencia") throw new Error("las propuestas de fechas se guardan por fechas.ts"); // 078 T19` |
    | `aprobarSolicitud` | `else` → `else if (propuesta.tipo === "ausencia")`; con `fechas` no aplica nada todavía (`// 078 T19`) |

    Con esas siete ramas, `fechas: []` en `armarRecursos` y la llave en
    `RECURSOS` de `tests/unit/profesionales-rejilla.test.ts`, el proyecto
    compila y las pruebas que había pasan (comprobado el 29 de diciembre
    sobre una copia del repositorio, con `tsc` y `vitest`).
    Si `pnpm typecheck` marca otro sitio, misma receta y añádelo a la
    entrega (regla 14).

- [x] **Q03** · Modelo — hito H2. *Necesita: T05, T06*
  1. `sh scratch/commits-078.sh T05 T06` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `sh scratch/base-075.sh vocero_075_migracion` → `base nueva vocero_075_migracion` y `migrations applied successfully`.
  4. Las tres consultas de [data-model § 4](data-model.md#4-la-migración-0049)
     («Comprobación»), con
     `psql "$(sh scratch/url-075.sh vocero_075_migracion)" -Atc "<consulta>"`
     → `festivo`, `franja_fecha`, `serie_fecha`; `3`; y una línea que contiene
     `'horario'` y `'ausencia'`.
  5. `psql "$(sh scratch/url-075.sh vocero_075_migracion)" -Atc "select count(*) from information_schema.columns where table_name='booking' and column_name='serie_fecha_id'"` → `1`.
  6. `sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q03.log` → `health=200` (la app arranca con la migración). `sh scratch/parar-075.sh` → `0`.

---

## Fase 3 · Reglas puras [F3–F6, E1, E2, K4, L7]

- [x] **T07** [P] [E1, E2, G3] · `validarRangos` y `expandirSerie`. *Necesita: T06*
  - **Entrega** · archivos: `src/lib/disponibilidad-fechas.ts`, `tests/unit/disponibilidad-series.test.ts` · commit `feat(078): validar rangos y expandir series [T07]`
  - **Casos con nombre**: `078 E1 la serie genera los martes y jueves del rango`; `078 E2 la serie omite los festivos y los devuelve aparte`.
  - **Qué hacer**: [plan § 6, «Reglas puras»](plan.md#reglas-puras-srclibdisponibilidad-fechasts).
    Usa `eachDateInRange` (`@/lib/time/slots`) y `weekdayKeyOfDate`
    (`@/lib/time/calendar`).
  - **Prueba**: `validarRangos`: una frase por cada regla, y `null` con
    `[{09:00,12:00},{14:00,18:00}]`; dos rangos pegados (12:00 y 12:00) no se
    cruzan. `expandirSerie`: martes y jueves del 2027-03-09 al 2027-03-25 →
    `["2027-03-09","2027-03-11","2027-03-16","2027-03-18","2027-03-23","2027-03-25"]`;
    con festivo el 16 y `omitirFestivos` → sin el 16 y
    `festivosOmitidos: ["2027-03-16"]`; sin `omitirFestivos` → con el 16;
    `hasta < desde` → `{ fechas: [], festivosOmitidos: [] }`.

- [x] **T08** [P] [F3, F4, F5, U2] · `evaluarDia`. *Necesita: T06*
  - **Entrega** · archivos: `src/lib/disponibilidad-fechas.ts`, `tests/unit/disponibilidad-evaluar.test.ts` · commit `feat(078): evaluar un día antes de guardarlo [T08]`
  - **Casos con nombre**: `078 F3 un cruce con el horario semanal se omite`; `078 F3 un cruce con otra fecha se omite`; `078 F4 fuera del horario del negocio se omite`; `078 F4 un día que el negocio no abre se omite`; `078 F5 hoy y los días pasados se omiten`; `078 U2 una ausencia repetida se omite`.
  - **Qué hacer**: la tabla de once motivos de
    [plan § 6](plan.md#reglas-puras-srclibdisponibilidad-fechasts), **en ese
    orden**. Dos rangos «se cruzan» si `inicioA < finB && inicioB < finA`
    (pegados no). `WeeklyHours` se importa como tipo de
    `@/server/agenda/settings` (igual que `motor.ts`).
  - **Prueba**: un caso por motivo con su `detalle` exacto; un día que cumple
    dos motivos devuelve el de menor orden; un día limpio devuelve
    `{ estado: "ok", motivo: null, detalle: null }`; con turno partido del
    negocio (08–12 y 14–18), un rango 11:00–15:00 es `fuera_de_horario`;
    «No atiende» fuera del horario del negocio es `ok`.

- [x] **T09** [P] [K4, E1, L7] · `estadoDeSala`, `fraseDeSerie`, `notaDelAgente`. *Necesita: T06*
  - **Entrega** · archivos: `src/lib/disponibilidad-fechas.ts`, `tests/unit/disponibilidad-frases.test.ts` · commit `feat(078): estado del consultorio y frases del formulario [T09]`
  - **Casos con nombre**: `078 K4 el estado del consultorio cuenta los días libres`; `078 E1 la frase dice la regla de la serie`; `078 L7 la nota dice cuándo lo ofrecerá el agente`.
  - **Prueba**: `estadoDeSala` con 3 días y una ocupación que cruza uno →
    `{ libres: 2, de: 3, ocupados: [ese día], motivos: ["1 cita"] }`; una
    ocupación pegada (termina a la hora de inicio) no cuenta.
    `fraseDeSerie({ dias: ["tue","thu"], hasta: "2027-03-31" }, 0)` →
    `"Cada martes y jueves, hasta el 31 de marzo."`; con 2 quitados añade
    `" Sin 2 días que se quitaron o se cambiaron aparte."`. `notaDelAgente`:
    las tres frases de la spec L7 (todas dentro del horizonte; alguna fuera;
    «No atiende»).

---

## Fase 4 · El motor [F1, F2, K2, K3, K6, Y5, Y6] — hito H3

- [x] **T10** [F1, F2, F4] · Motor: una fecha suelta es una franja con día. *Necesita: T02, T06*
  - **Entrega** · archivos: `src/server/agenda/profesionales/motor.ts`, `tests/unit/disponibilidad-motor.test.ts`, `tests/unit/profesionales-motor-base.test.ts` (solo las dos llaves nuevas, abajo) · commit `feat(078): el motor acepta franjas con fecha [T10]`
  - **Casos con nombre**: `078 F1 una fecha suelta abre una ventana ese día`; `078 F2 la fecha se suma a la franja semanal`; `078 F4 el motor no abre una fecha en un día que el negocio no abre`; `078 F3 si los datos traen un cruce manda la fecha suelta`.
  - **Qué hacer**: `FranjaMotor`, `ventanasDelDia` y el punto 1 de
    `calcularHuecos` de [plan § 5](plan.md#5-el-motor-motorts-puro).
  - **Prueba** (copia el ayudante `entrada(cambios)` de
    `tests/unit/profesionales-motor.test.ts`): una franja con `fecha` de un
    miércoles → `ventanasDelDia` da un tramo ese miércoles, con
    `deFecha: true`, y ninguno el miércoles siguiente; doctor con lunes
    semanal y una fecha un miércoles → `calcularHuecos` da horas los dos
    días; fecha en domingo con el negocio cerrado → `[]`; franja semanal
    09–13 y fecha 10–12 el mismo día (datos cruzados) → cada hora sale una
    sola vez.
  - **Hecho cuando**: `pnpm test tests/unit/profesionales-motor-base.test.ts tests/unit/profesionales-motor.test.ts`
    en verde. `profesionales-motor.test.ts` no se toca. En
    `profesionales-motor-base.test.ts`, **tres** afirmaciones comparan el
    tramo entero de `ventanasDelDia`
    (`expect(tramos).toEqual([{ sedeId, desdeMs, hastaMs }])`;
    `grep -n "toEqual(\[{ sedeId" tests/unit/profesionales-motor-base.test.ts`):
    cada objeto esperado gana `salaId: null, deFecha: false`. Nada más de
    ese archivo cambia.

- [x] **T11** [K2, K3] · Motor: consultorio fijo y reserva. *Necesita: T10*
  - **Entrega** · archivos: `src/server/agenda/profesionales/motor.ts`, `tests/unit/disponibilidad-motor-reserva.test.ts` · commit `feat(078): consultorio fijo y reserva en el motor [T11]`
  - **Casos con nombre**: `078 K2 con consultorio fijo solo sirve ese consultorio`; `078 K2 con el fijo ocupado no hay hora`; `078 K3 un consultorio reservado no se le da a otro`; `078 K3 la limpieza de otro no entra en la reserva`; `078 K3 quien reservó sí usa su consultorio`.
  - **Qué hacer**: `ReservaSala`, `EntradaMotor.reservasSala`,
    `reservadaParaOtro`, las tres entradas nuevas de `elegirSala` y el punto 2
    de `calcularHuecos` ([plan § 5](plan.md#5-el-motor-motorts-puro)). Copia
    las firmas de ahí: la 079 y la 080 dependen de ellas.
  - **Prueba**: dos consultorios (orden 1 y 2), limpieza 10, paso 30,
    servicio de 30 min. (a) fecha con `salaId` del consultorio 2 → todos los
    huecos de ese doctor traen el 2; (b) con el 2 ocupado a las 10:00 → no
    hay hueco a las 10:00; (c) reserva del 1 de 09:00 a 12:00 para A; el
    doctor B a las 09:00 sale en el 2; con el 2 ocupado, B no tiene hueco a
    las 09:00; (d) B a las 08:30 (terminaría 09:00, limpieza hasta 09:10) no
    sale en el 1; (e) A a las 09:00 con su fecha en el 1 sale en el 1;
    (f) `reservadaParaOtro(reservas, null, …)` es `true` con cualquier
    reserva que cruce; `elegirSala` sin las entradas nuevas da lo mismo que
    antes.

- [x] **T12** [K6, RG7] · Carga: fechas y reservas desde la base. *Necesita: T11*
  - **Entrega** · archivos: `src/server/agenda/profesionales/carga.ts`, `tests/unit/disponibilidad-carga.test.ts`, `tests/unit/profesionales-carga.test.ts` · commit `feat(078): cargarEntrada lee las fechas sueltas [T12]`
  - **Casos con nombre**: `078 K6 un consultorio inactivo se lee como cualquiera libre`; `078 RG7 la reserva usa la hora de pared de la zona`; `078 Y2 la fecha que una solicitud quita no se ofrece y sigue reservando`.
  - **Qué hacer**: `repartirFechas` y los cambios de `cargarEntrada` de
    [plan § 5, «Carga y fachada»](plan.md#carga-y-fachada). La consulta nueva
    filtra por texto: `gte(franjaFecha.fecha, fromISO)` y
    `lte(franjaFecha.fecha, toISO)`.
  - **Prueba**: `repartirFechas` pura, zona `America/Bogota`: una fila
    2027-03-09 09:00–12:00 con consultorio activo → una franja con
    `dia: "tue"`, `fecha` y `salaId`, y una reserva de
    `2027-03-09T14:00:00.000Z` a `…T17:00:00.000Z`; consultorio inactivo o de
    otra sede → franja con `salaId: null` y sin reserva; doctor inactivo o
    sede retirada → nada; fila en `enSolicitud` → sin franja y **con**
    reserva. En `profesionales-carga.test.ts`, añade a la simulación de la
    base la consulta nueva (devuelve `[]`) para que sus casos sigan pasando.

- [x] **T13** [K3] · Reasignar respeta la reserva. *Necesita: T12*
  - **Entrega** · archivos: `src/server/agenda/profesionales/reserva.ts`, `tests/unit/profesionales-reserva.test.ts` · commit `feat(078): cambiar doctor o consultorio respeta la reserva [T13]`
  - **Casos con nombre**: `078 K3 reasignar no ofrece el consultorio reservado`; `078 K3 reasignar no ofrece a un doctor que atiende en otro consultorio`.
  - **Qué hacer**: `quienesPueden` y `EntradaDeReasignacion`
    ([plan § 5](plan.md#quienespueden-reservats)).
  - **Prueba**: cita de B en el consultorio 2 a las 09:00; el 1 reservado
    para A de 09:00 a 12:00 → `salaIds` no trae el 1. Cita de B en el 2; A
    tiene fecha con consultorio fijo 1 a esa hora → `profesionalIds` no trae
    a A; con la cita en el 1, sí. Sin `reservasSala`, igual que hoy.

- [x] **T14** [Y2, Y5, Y6] · Citas afectadas con fechas sueltas. *Necesita: T06*
  - **Entrega** · archivos: `src/server/agenda/profesionales/solicitudes.ts` (solo `citasAfectadas`), `src/server/agenda/profesionales/franjas.ts`, `tests/unit/profesionales-afectadas.test.ts`, `tests/unit/profesionales-franjas.test.ts` · commit `feat(078): las citas de una fecha suelta no quedan fuera por el horario semanal [T14]`
  - **Casos con nombre**: `078 Y5 una cita dentro de una fecha suelta no está afectada por el horario semanal`; `078 Y2 quitar una fecha deja fuera la cita que contenía`; `078 Y2 recortar una fecha no deja fuera la cita que sigue dentro`; `078 Y2 una ausencia nueva deja fuera la cita que cruza`; `078 Y6 el cruce con fechas sueltas se dice con sus días`.
  - **Qué hacer**: `citasAfectadas` y `cruceConFechas` de
    [plan § 7](plan.md#7-solicitudes-y-pendientes). En `citasAfectadas`,
    la línea `// 078 T14` que dejó T06 se reemplaza por la rama `fechas` de
    verdad.
  - **Prueba**: los cinco casos con nombre, más: sin `fechas`, las propuestas
    `horario` dan lo mismo que hoy (los casos existentes no se tocan); con
    propuesta `fechas`, una cita de un día que **no** está en `dias` nunca
    sale; una cita que ya estaba fuera de todo horario antes del cambio no
    sale. `cruceConFechas`: franja de miércoles 13–17 y fecha el miércoles
    2027-03-10 14–16 → «Se cruza con fechas sueltas: 10 mar»; 7 fechas →
    cinco y «y 2 más»; sin cruce → `null`.

- [x] **Q04** · Reglas y motor — hito H3. *Necesita: T07–T14*
  1. `sh scratch/commits-078.sh T07 T08 T09 T10 T11 T12 T13 T14` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/disponibilidad-series.test.ts tests/unit/disponibilidad-evaluar.test.ts tests/unit/disponibilidad-frases.test.ts tests/unit/disponibilidad-motor.test.ts tests/unit/disponibilidad-motor-reserva.test.ts tests/unit/disponibilidad-carga.test.ts tests/unit/profesionales-reserva.test.ts tests/unit/profesionales-afectadas.test.ts tests/unit/profesionales-franjas.test.ts tests/unit/disponibilidad-rendimiento.test.ts` → `10 passed` en archivos.
  4. `grep -c "@/lib/db\|Date.now()\|process.env" src/server/agenda/profesionales/motor.ts src/lib/disponibilidad-fechas.ts` → `0` en los dos.
  5. Sin fechas cargadas nada cambia: `sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q04.log` → `health=200`; `sh scratch/correr-075.sh e2e-profesionales q04-api` → dos líneas `exit=… fallos=…` con los mismos números que las dos líneas `profesionales corrida …` de `scratch/q01-078-resumen.txt` (`exit=0 fallos=0` si la línea base estaba en verde), y `diff <(grep "  FAIL" scratch/q04-api-1.log | sort) scratch/q01-078-profesionales.fallos` no imprime nada. `sh scratch/parar-075.sh` → `0`.

---

## Fase 5 · El servidor [F1–F7, K1–K6, E1–E4, U1–U3, Y1–Y7, G1, G4, RG5] — hito H4

- [x] **T15** [G1, RG5] · Festivos: módulo y ruta. *Necesita: Q03*
  - **Entrega** · archivos: `src/server/agenda/profesionales/festivos.ts`, `src/app/api/agenda/festivos/route.ts`, `scripts/lib/profesionales-rutas.mjs` (regla 15: `"/api/agenda/festivos": "libre"` y `"PUT /api/agenda/festivos": "403"`), `tests/unit/disponibilidad-festivos.test.ts` · commit `feat(078): festivos del negocio [T15]`
  - **Casos con nombre**: `078 G1 una fecha repetida o inexistente se rechaza`; `078 RG5 solo quien configura el negocio edita los festivos`.
  - **Qué hacer**: [plan § 6, «Festivos»](plan.md#festivos-festivosts) y
    [contrato § 2.5](contracts/disponibilidad-por-fecha.md#25-get--put-apiagendafestivos).
    Ids con `newId("festivo")`. Una fecha existe si
    `new Date(fecha + "T00:00:00Z").toISOString().slice(0, 10) === fecha`.
    En `PUT`, **el permiso va antes de `parseBody`**
    ([contrato § 2.5](contracts/disponibilidad-por-fecha.md#25-get--put-apiagendafestivos)).
  - **Prueba** (ruta, con el módulo simulado): bandera apagada → 404; `PUT`
    sin `negocio.configurar` de organización → 403, **también con el cuerpo
    `{}`**; con permiso y cuerpo `{}` → 422 `invalid_body`; `2027-02-30` →
    422 `datos_invalidos`; dos iguales → 422 `datos_invalidos`; válido → 200
    y llama a `reemplazarFestivos` con la lista.
  - **Hecho cuando**: `pnpm test tests/unit/profesionales-rutas-rol.test.ts`
    en verde (sin las dos filas del registro, falla).

- [x] **T16** [L2–L5, RG5] · Leer la disponibilidad de un doctor. *Necesita: Q04, T15*
  - **Entrega** · archivos: `src/server/agenda/profesionales/fechas.ts` (lectura), `src/server/agenda/profesionales/solicitudes.ts` (**solo** la función nueva `solicitudesDeFechasDe`), `src/app/api/agenda/disponibilidad/route.ts`, `src/app/api/agenda/disponibilidad/profesionales/route.ts`, `scripts/lib/profesionales-rutas.mjs` (regla 15: `"/api/agenda/disponibilidad": "sin-datos"` y `"/api/agenda/disponibilidad/profesionales": "libre"`), `tests/unit/disponibilidad-lectura.test.ts` · commit `feat(078): leer la disponibilidad por fecha de un doctor [T16]`
  - **Casos con nombre**: `078 RG5 quien no puede editar el horario no lee la disponibilidad`; `078 L2 un rango de más de 190 días se rechaza`.
  - **Qué hacer**: en `fechas.ts`: `leerFechas`, `sedesDelProfesional`
    ([plan § 8](plan.md#8-lo-que-solo-conocía-el-horario-semanal)),
    `leerDisponibilidad` y `listarParaDisponibilidad`; las dos rutas del
    [contrato §§ 2.1–2.2](contracts/disponibilidad-por-fecha.md#2-superficie-interna-nueva-sesión).
    Reutiliza: `buscarProfesional` y `sedesDe` (`horario-http.ts`),
    `leerFranjas` (`franjas.ts`), `puedeEditarHorario`, `perfilDelActor`,
    `puedeConfigurarCatalogo` (`acceso.ts`), `listarProfesionales`,
    `listarSalas`, `getSettings`, `leerFestivos`. La lectura de ausencias
    que usa `GET …/franjas` (`ausenciasFuturas`) **no sirve**: es una función
    privada del archivo de esa ruta y solo trae las futuras. Escribe en
    `fechas.ts` una consulta propia por rango, con `scoped()`,
    `kind = 'block'`, `status = 'agendada'`, `profesional_id` y solapamiento
    con el rango pedido.
    `solicitudes` de la respuesta: la de `solicitudPendienteDe` (horario o
    ausencia) más las de `solicitudesDeFechasDe(organizationId, profesionalId)`
    → `{ id, dias }[]` de las pendientes de tipo `fechas`
    ([plan § 7](plan.md#7-solicitudes-y-pendientes)). Esa función **se crea
    aquí** (la necesitan también T17 y T18; T19 ya la encuentra hecha).
    `citasPorDia`: citas `session`, `agendada` o `realizada`, no de prueba,
    agrupadas con `dayIsoInTz`.
  - **Prueba** (rutas, con `fechas.ts` simulado): 404 con la bandera
    apagada; 403 si `leerDisponibilidad` responde `"sin_permiso"`; 404 si
    `"no_encontrado"`; 422 `rango_invalido` con 191 días o `to < from`; 422
    sin `profesionalId` (nunca 500: el guion de la cuenta del doctor de la
    075 llama a esta ruta sin parámetros); 200 con el cuerpo tal cual.
    `…/disponibilidad/profesionales` con la cuenta de un doctor → 200 con
    solo su perfil.

- [x] **T17** [F1–F7, K1, K4, E1–E4, U1, U2, Y1, Y2, Y4, AO7] · Guardar fechas. *Necesita: T15, T16*
  - **Entrega**, en 2 commits:
    - [ ] **T17a** · `src/server/agenda/profesionales/fechas.ts` (`prepararGuardado`, `simularFechas`), `src/app/api/agenda/disponibilidad/fechas/route.ts` (solo `?simular=1`; sin él, `501` por ahora), `scripts/lib/profesionales-rutas.mjs` (regla 15: `"POST /api/agenda/disponibilidad/fechas": "propia"`), `tests/unit/profesionales-rutas-rol.test.ts` (la lista escrita a mano de las «propia» gana esa entrada, en orden alfabético), `tests/unit/disponibilidad-guardar.test.ts` · commit `feat(078): simular un guardado de fechas [T17a]`
    - [ ] **T17b** · `fechas.ts` (`guardarFechas`, `aplicarOperacion`), `src/server/agenda/service.ts` (`createBlock` acepta `serieFechaId`), la misma ruta (guardar de verdad), la misma prueba · commit `feat(078): guardar fechas, series y ausencias [T17b]`
  - **Casos con nombre**: `078 F6 de varios días se guardan los que sirven`; `078 F6 sin ningún día válido no se guarda nada`; `078 K4 el día con el fijo ocupado pasa a cualquiera libre`; `078 E3 solo este día saca la fila de su serie`; `078 E3 toda la serie reemplaza los días por venir`; `078 Y2 con citas afectadas se crea la solicitud y nada cambia`; `078 Y4 un día en Pendientes se omite`; `078 AO7 la respuesta trae todos los días con su estado`.
  - **Qué hacer**: [plan § 6, «En el servidor»](plan.md#en-el-servidor), los
    nueve pasos de `prepararGuardado` y las reglas de `guardarFechas` y
    `aplicarOperacion`; el esquema Zod y las respuestas del
    [contrato § 2.3](contracts/disponibilidad-por-fecha.md#23-post-apiagendadisponibilidadfechas--guardar).
    - Para que la lógica se pruebe sin base, `prepararGuardado` se parte en
      dos: una función que **lee** (`leerContextoDeGuardado`, con las
      consultas) y una **pura** (`armarGuardado(contexto, entrada, ahora)`)
      que devuelve `{ dias, salas, operacion, diasTocados }`. La prueba es de
      `armarGuardado`.
    - `createBlock`: añade `serieFechaId?: string | null` a su entrada y
      escríbelo en la fila. No cambies nada más de esa función.
    - La solicitud se inserta como en `proponerCambio` (misma transacción,
      `crearPendiente` por sede con citas, `avisarPendientes` al final).
    - Usa `tomarTurnoDeAgenda` alrededor de todo `guardarFechas` (suéltalo en
      `finally`). Dentro del turno no llames a nada que lo tome otra vez
      (`createSessionBooking`, `rescheduleBooking`, `reasignarCita`): no es
      reentrante y cada espera son 5 s. `createBlock` no lo toma.
  - **Prueba** (`armarGuardado`): los ocho casos con nombre, y además:
    `repetir` con festivo omitido → ese día `omitido`/`festivo`;
    `todoElDia` → una ausencia por día de 00:00 a 00:00 del día siguiente en
    la zona (en Bogotá, `…T05:00:00.000Z`); `salaId: null` con todos los
    consultorios reservados para otros todo el rango → `sin_consultorio`;
    más de 320 días → rechazo `datos_invalidos`; `reemplaza` con un id de
    otro doctor → `datos_invalidos`.

- [x] **T18** [F7, E3, U3, Y1, Y2] · Quitar fechas y ausencias. *Necesita: T17*
  - **Entrega** · archivos: `src/server/agenda/profesionales/fechas.ts` (`quitarFechas`), `src/app/api/agenda/disponibilidad/fechas/quitar/route.ts`, `scripts/lib/profesionales-rutas.mjs` (regla 15: `"POST /api/agenda/disponibilidad/fechas/quitar": "propia"`), `tests/unit/profesionales-rutas-rol.test.ts` (la lista de las «propia» gana esa entrada), `tests/unit/disponibilidad-quitar.test.ts` · commit `feat(078): quitar fechas, series y ausencias [T18]`
  - **Casos con nombre**: `078 Y1 quitar una fecha sin citas aplica`; `078 Y2 quitar una fecha con una cita queda en solicitud`; `078 U3 quitar una ausencia siempre aplica`.
  - **Qué hacer**: [contrato § 2.4](contracts/disponibilidad-por-fecha.md#24-post-apiagendadisponibilidadfechasquitar--quitar).
    Arma una `OperacionFechas` solo con `quitar` y `quitarAusencias` y reusa
    el camino de `guardarFechas` (afectadas → solicitud; si no,
    `aplicarOperacion`). Con `alcance: "serie"`: las filas de esa serie con
    `fecha > hoy` y sus bloqueos que empiezan después de hoy.

- [x] **T19** [Y2–Y4, Y6, Y7] · Solicitudes de tipo `fechas`. *Necesita: T18, T14*
  - **Entrega** · archivos: `src/server/agenda/profesionales/solicitudes.ts`, `tests/unit/disponibilidad-solicitudes.test.ts`, y solo si alguno de sus casos se rompe (regla 14): `tests/unit/profesionales-solicitudes.test.ts`, `tests/unit/profesionales-proponer.test.ts` · commit `feat(078): solicitudes de fechas, varias por doctor [T19]`
  - **Casos con nombre**: `078 Y3 aprobar una solicitud de fechas aplica la operación`; `078 Y4 una solicitud de fechas no cuenta como la abierta del horario semanal`; `078 Y6 un horario semanal que cruza fechas se rechaza`; `078 Y7 cerrar las solicitudes de un doctor resuelve los pendientes de todas`.
  - **Qué hacer**: los puntos de
    [plan § 7](plan.md#7-solicitudes-y-pendientes) que no son
    `citasAfectadas`: `prepararCambio`, `cruceConFechas` dentro de él,
    `solicitudPendienteDe`, `resumenDePropuesta`, `resumenDeSede`,
    `sedesTocadas`, `aprobarSolicitud`, `armar` y **`reclamarYCerrar`**
    (devuelve todos los ids; resuelve los pendientes con `inArray`).
    `solicitudesDeFechasDe` ya la dejó T16. Reemplaza por la rama de verdad
    cada línea `// 078 T19` que dejó T06
    (`grep -c "078 T19" src/server/agenda/profesionales/solicitudes.ts` → `0`
    al terminar); la guarda de `proponerCambio` se queda, sin el comentario
    (las propuestas de fechas nunca pasan por ahí).
    `reclamarYCerrar` es **privada** y hoy devuelve `string | null`. Al pasar
    a `string[]`, cambia sus **tres** llamadas (`cerrarSolicitudAbierta`,
    `aprobarSolicitud` y `cerrarComo`, la que rechaza o retira): donde
    preguntan `!id` / `id !== null`, pasa a `ids.length === 0` /
    `ids.length > 0` (`![]` es `false`: sin eso, «ya resuelta» dejaría de
    detectarse).
  - **Prueba**: con la base simulada de las pruebas de solicitudes que ya
    existen: `tests/unit/profesionales-solicitudes.test.ts` (aprobar,
    rechazar, retirar) y `tests/unit/profesionales-proponer.test.ts`
    (proponer), con el ayudante `tests/unit/helpers/db-falsa-075.ts`
    (`dbFalsa()`, `falsa.retornosUpdate`). Los cuatro casos con nombre.
    Para Y7, entra por `cerrarSolicitudAbierta(tx, …)` (la exportada): con
    un `update` que devuelve `[{ id: "sol_1" }, { id: "sol_2" }]`, devuelve
    `true` y el **segundo** `update` (el de `pendiente_agenda`) lleva los dos
    ids en su condición. El ayudante descarta lo que recibe `where`: para
    mirar la condición, pasa a `cerrarSolicitudAbierta` un `tx` propio de la
    prueba que guarde el argumento de cada `where`, y léelo con
    `new PgDialect().sqlToQuery(condicion).params` (de
    `drizzle-orm/pg-core`), como hace
    `tests/unit/profesionales-lecturas-organizacion.test.ts` → contiene
    `"sol_1"` y `"sol_2"`.

- [x] **T20** [AO3, K5, RG5] · Lo que solo conocía el horario semanal. *Necesita: T19*
  - **Entrega** · archivos: `src/server/agenda/profesionales/profesionales.ts`, `src/server/agenda/profesionales/modo.ts`, `src/server/agenda/profesionales/contexto.ts`, `src/app/api/bookings/route.ts`, `src/app/api/agenda/profesionales/[id]/franjas/route.ts`, `src/app/api/agenda/ausencias/[id]/route.ts`, `tests/unit/profesionales-recursos-calendario.test.ts`, y las pruebas que simulan esas lecturas por orden de consultas si se rompen (regla 14; candidatas: `tests/unit/profesionales-modo.test.ts`, `-contexto`, `-api-interna`, `-lecturas-organizacion`) · commit `feat(078): Citas, el interruptor y los permisos cuentan las fechas sueltas [T20]`
  - **Casos con nombre**: `078 AO3 un doctor con solo fechas es visible para el supervisor de esa sede`; `078 K5 los recursos traen las fechas del rango`.
  - **Qué hacer**: las filas 2, 3, 5, 6 y 7 de la tabla de
    [plan § 8](plan.md#8-lo-que-solo-conocía-el-horario-semanal):
    1. `listarProfesionales`: `sedes` une las de `franja_fecha` con
       `fecha >= hoy` (hoy = `dayIsoInTz(new Date(), timezone)` con
       `getSettings`).
    2. `requisitosDelModo`: `conHorario` también es `true` con alguna
       `franja_fecha` por venir de un doctor activo.
    3. `armarRecursos`: entrada nueva `fechas`, filtrada como `franjas`
       (doctor visible y sede visible); `recursosParaCalendario` recibe
       `{ from, to }` (días ISO en la zona) y lee con `leerFechas`. En
       `GET /api/bookings`, pásale el rango que la ruta ya calcula:
       `query.range`, que es `{ from, to }` (los días ISO pedidos) en la rama
       con rango, la única que devuelve `recursos` (comprobado).
    4. En las dos rutas de horario y en `DELETE …/ausencias/{id}`, las sedes
       para `puedeEditarHorario` son `sedesDelProfesional(...)`. En
       `prepararCambio` y `sedesTocadas` (`solicitudes.ts`) también — si T19
       no lo dejó hecho, va aquí y se añade el archivo a la entrega.
  - **Prueba**: `armarRecursos` con un doctor cuyo `sedes` viene solo de
    fechas → aparece para `sedes: ["sede-a"]`; sus `fechas` salen y las de
    una sede que el actor no ve, no.

- [x] **T21** [F1–F7, K1–K6, E1–E4, U1–U3, G1, G4, AO1, AO7, RG4] · Guion de la API, primera parte. *Necesita: T20*
  - **Entrega** · archivos: `scripts/lib/profesionales-fechas.mjs`, `tests/unit/profesionales-e2e-fechas.test.ts`, `scripts/lib/profesionales-e2e.mjs`, `scripts/e2e-disponibilidad.mjs`, `package.json` · commit `test(078): guion E2E de fechas, consultorio, series y ausencias [T21]`
  - **Qué hacer**: `diaLejano` con su prueba; `limpiarEstado` ampliado
    ([e2e.md § 2](e2e.md#2-biblioteca-lo-que-se-añade)); el guion con
    `prepararFechas()` y las secciones `festivos`, `fechas`, `sala`, `series`
    y `ausencias` de [e2e.md § 3](e2e.md#3-scriptse2e-disponibilidadmjs--la-api),
    con **esas** etiquetas. En `package.json`:
    `"test:e2e:disponibilidad": "node --env-file=.env scripts/e2e-disponibilidad.mjs"`.
    Forma del guion: copia la de `scripts/e2e-profesionales.mjs` (cabecera,
    `secciones`, `ok`, `resumen`, salida).
  - **Hecho cuando**: con la app arriba, dos corridas seguidas dan
    `exit=0 fallos=0` (lo comprueba la Q05).

- [x] **T22** [Y1–Y7, H2–H4, AO2–AO4, RG5, RG8, L1] · Guion de la API, segunda parte. *Necesita: T21, T04*
  - **Entrega** · archivos: `scripts/e2e-disponibilidad.mjs` · commit `test(078): guion E2E de pendientes, recursos, cerebro y permisos [T22]`
  - **Qué hacer**: las secciones `pendientes`, `recursos`, `cerebro` y
    `permisos` de [e2e.md § 3](e2e.md#3-scriptse2e-disponibilidadmjs--la-api).
    Las llamadas de aprobar, rechazar, desactivar a un doctor y reservar como
    cerebro se copian de `scripts/e2e-profesionales-gestion.mjs` y
    `scripts/e2e-profesionales-cerebro.mjs`.

- [x] **Q05** · La API — hito H4. *Necesita: T15–T22*
  1. `sh scratch/commits-078.sh T15 T16 T17a T17b T18 T19 T20 T21 T22` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q05.log` → `health=200`.
  4. `sh scratch/correr-075.sh e2e-disponibilidad q05-api` → dos veces `exit=0 fallos=0`. `grep -c "  SKIP" scratch/q05-api-1.log` → `0`.
  5. Las etiquetas de la sección 3 de e2e.md están todas en el log (no
     imprime nada):

     ```bash
     awk '/^## 3\./,/^## 4\./' specs/078-disponibilidad-por-fecha/e2e.md | grep '^| `' | sed 's/^| `//; s/`.*//' \
       | while read -r e; do grep -qF "  OK  $e" scratch/q05-api-2.log || echo "falta: $e"; done
     ```

  6. `sh scratch/parar-075.sh` → `0`.
  7. Regresión de la 075, cada guion sobre su base nueva (borra lo que dejó
     el paso 4): `sh scratch/regresion-api-078.sh q05-078` → doce líneas, y
     `for G in profesionales profesionales-cerebro profesionales-cuenta profesionales-gestion sin-bandera pantallas; do diff -q scratch/q01-078-$G.fallos scratch/q05-078-$G.fallos > /dev/null && echo "$G igual" || echo "$G DISTINTO"; done`
     → seis `igual` (las pantallas aún no se han tocado: su guion debe dar
     lo mismo que en la línea base). Y
     `diff scratch/q01-078-resumen.txt scratch/q05-078-resumen.txt` → nada.
  8. `sh scratch/parar-075.sh` → `0`.

---

## Fase 6 · Las pantallas [L1–L9, K4, K5, G1, G2, U4, Y2] — hito H5

- [x] **T23** [L2, L3, L6] · Lo puro de la pantalla. *Necesita: T09*
  - **Entrega** · archivos: `src/lib/calendario-disponibilidad.ts`, `tests/unit/disponibilidad-calendario.test.ts` · commit `feat(078): meses, barras, resumen y selección del calendario [T23]`
  - **Casos con nombre**: `078 L2 solo aparecen los días que el negocio abre`; `078 L3 el resumen del día dice lo que tiene`; `078 L6 mayús + clic elige el rango desde el ancla`; `078 L6 arrastrar elige el rango entre los dos días`; `078 F5 hoy y los días pasados no son elegibles`.
  - **Qué hacer**: `mesesVisibles(mesISO, cuantos, weeklyHours)` (por mes:
    nombre, y sus días en semanas, solo con las columnas de días abiertos),
    `barrasDelDia(dia, datos)` (lista de `{ clase, desdePct, hastaPct, texto }`
    con las seis clases de [plan § 9](plan.md#9-pantallas), en porcentaje de
    la franja que va de la primera a la última hora del negocio),
    `resumenDelDia(dia, datos, vocabulario)` y `seleccionar`
    ([plan § 9, «Elegir días»](plan.md#elegir-días-spec-l6--seleccionar-puro)).
  - **Prueba**: negocio de lunes a sábado → ninguna columna de domingo;
    marzo de 2027 empieza en lunes: su primera semana empieza el día 1;
    `barrasDelDia` con negocio 08–18 y una fecha 09:00–13:00 → 10 % a 50 %;
    el resumen de un día con fecha, horario semanal y 2 citas contiene las
    tres cosas; los cuatro movimientos de `seleccionar`, sin elegir nunca un
    día fuera de `elegibles`.

- [x] **T24** [L1] · Páginas, permiso y el interruptor. *Necesita: T16*
  - **Entrega** · archivos: `src/app/(app)/bookings/disponibilidad/page.tsx`, `src/app/(app)/bookings/disponibilidad/semana/page.tsx`, `src/components/bookings/calendar-toolbar.tsx`, `src/app/(app)/bookings/page.tsx`, `src/components/agenda/disponibilidad/disponibilidad-client.tsx` (un armazón con el título y el interruptor) · commit `feat(078): la vista Disponibilidad y su interruptor en Citas [T24]`
  - **Qué hacer**: [plan § 9, «Dónde vive»](plan.md#dónde-vive). La página
    `semana` es el contenido que hoy tiene
    `bookings/disponibilidad/page.tsx` (mismo `HorarioProfesional`, mismo
    `notFound()` con la bandera apagada), con el título **«Horario de la
    semana»** (hoy esa página dice «Mi disponibilidad»; la fila
    `L5 la cuenta del doctor edita su semana en su propia ruta` de
    [e2e.md § 4](e2e.md#4-scriptse2e-disponibilidad-pantallasmjs--las-pantallas)
    busca el título nuevo). El interruptor: dos `Link` con
    `aria-current="page"` en el activo; recibe por prop si se pinta. El menú
    de la cuenta del doctor no cambia («Mi disponibilidad» →
    `/bookings/disponibilidad`; `tests/unit/profesionales-rol.test.ts` lo
    afirma así).
  - **Prueba**: la cubren las filas `L1 …` del guion de pantallas (T34). Aquí,
    `pnpm typecheck && pnpm lint`.

- [x] **T25** [L2–L5] · La vista: tres meses, panel y leyenda (solo lectura). *Necesita: T23, T24*
  - **Entrega** · archivos: `src/components/agenda/disponibilidad/disponibilidad-client.tsx`, `calendario-meses.tsx`, `panel-profesionales.tsx` (los tres en esa carpeta) · commit `feat(078): calendario de tres meses con el panel de doctores [T25]`
  - **Qué hacer**: [plan § 9, «Qué se ve»](plan.md#qué-se-ve-spec-l2l5).
    Carga `GET …/disponibilidad/profesionales` y, del doctor elegido,
    `GET …/disponibilidad?profesionalId&from&to` (del primer día del primer
    mes al último del tercero). Refresca al recibir el evento
    `agenda.pendientes` de `/api/events`, como hace `bookings-client.tsx`:
    con el hook `useEvents` de `@/components/use-events`
    (`useEvents({ onAgendaPendientes: …, onBookingUpdated: …, onReconnect: … })`;
    no abras un `EventSource` propio).
    Con la cuenta del doctor, la vista solo pide
    `…/disponibilidad/profesionales`, `…/disponibilidad?profesionalId=<el suyo>`
    y `…/festivos`: cualquier otra petición que le responda 403 rompe la fila
    `P1 las dos pantallas no piden nada que el servidor le cierre` del guion
    de pantallas de la 075.
    Atributos `data-fecha`, `data-clase`, `data-festivo`, `data-elegido` y el
    `aria-label` de `resumenDelDia`. Estados de carga y de error con los
    componentes que ya usa Citas. Sin colores fijos: solo clases de tokens.

- [x] **T26** [L6, F5] · Elegir días en el calendario. *Necesita: T25*
  - **Entrega** · archivos: `src/components/agenda/disponibilidad/calendario-meses.tsx`, `disponibilidad-client.tsx` · commit `feat(078): elegir días con clic, arrastre, mayús y teclado [T26]`
  - **Qué hacer**: conecta `seleccionar` a los eventos de puntero
    (`pointerdown` / `pointerenter` / `pointerup`) y de teclado
    ([plan § 9](plan.md#elegir-días-spec-l6--seleccionar-puro)). Los días no
    elegibles llevan `aria-disabled="true"` (siguen recibiendo foco, para que
    su motivo se lea) y no cambian la selección. Barra «N días elegidos ·
    Cancelar · Seguir» cuando hay más de uno.

- [x] **T27** [F1, F6, K1, K4, G2, L7, L8] · El formulario «Atiende». *Necesita: T26, T17*
  - **Entrega**, en 2 commits:
    - [ ] **T27a** · `src/components/agenda/disponibilidad/formulario-fechas.tsx`, `disponibilidad-client.tsx` · días, horas, consultorio con su estado, nota del agente, omitidos y aviso de festivo, todo desde `?simular=1` · commit `feat(078): formulario de fechas con simulación [T27a]`
    - [ ] **T27b** · los mismos archivos · guardar, avisos (`200`, `202`, error) y «Deshacer» · commit `feat(078): guardar fechas y deshacer [T27b]`
  - **Qué hacer**: los puntos 3–6, 8–13 del formulario de
    [plan § 9](plan.md#el-formulario-un-solo-formulario). El panel lateral
    es **propio**: un `<aside role="dialog" aria-modal="false" aria-label=…>`
    dentro de la vista, que empuja el calendario. No hay nada que reutilizar
    (comprobado): `booking-drawer.tsx` solo exporta `BookingDrawer` y
    `ActResult` (su contenedor no se puede usar suelto) y `src/components/ui/`
    no tiene `Sheet` ni `Dialog` (tiene `badge`, `button`, `card`,
    `empty-state`, `input`, `label`, `switch` y `textarea`). Tampoco hay
    sistema de avisos flotantes en la app (ningún «toast»): los avisos de
    guardado (`200`, `202`, error y «Deshacer») son un bloque en línea con
    `role="status"` (los de error, `role="alert"`) dentro de la vista. No
    instales ninguna biblioteca.

- [x] **T28** [E1–E4, F7, X3] · Series, editar y quitar. *Necesita: T27*
  - **Entrega** · archivos: `src/components/agenda/disponibilidad/formulario-fechas.tsx`, `panel-profesionales.tsx` · commit `feat(078): repetir cada semana, editar y quitar por día o por serie [T28]`
  - **Qué hacer**: puntos 2, 7 y 14 del formulario: «Repetir», la frase de la
    serie (la que devuelve `frase` en la simulación), «¿Qué quieres cambiar?»
    con «Solo este día» / «Toda la serie» / «Los N días», y «Quitar…» por
    `POST …/fechas/quitar` (primero con `?simular=1` para el aviso de citas).
    En el panel, cada entrada de «Días agregados» abre su edición y tiene
    «Copiar a otros días» (abre el formulario en modo copia: mismas horas y
    consultorio, sin días elegidos, sin `reemplaza`).

- [x] **T29** [U1–U4] · «No atiende» en la vista y el enlace del editor semanal. *Necesita: T28*
  - **Entrega**, en 2 commits:
    - [ ] **T29a** · pasos 1–3 · `src/components/agenda/disponibilidad/formulario-fechas.tsx`, `disponibilidad-client.tsx`, `src/components/agenda/horario-profesional.tsx` · commit `feat(078): No atiende en la vista; el editor semanal enlaza a ella [T29a]`
    - [ ] **T29b** · paso 4 · `scripts/e2e-profesionales-pantallas.mjs`, `specs/075-agenda-por-profesional/e2e.md` (solo las filas que cambian) · commit `test(078): el guion de pantallas de la 075 sigue a la vista nueva [T29b]`
  - **Qué hacer**:
    1. Punto 1 del formulario («Atiende | No atiende»), «Todo el día» y
       «Motivo»; lista «No atiende» del panel con editar y quitar.
    2. La vista lee `?profesional=` y `?accion=no-atiende`.
    3. En `horario-profesional.tsx`: conserva el título «No atiende», la
       lista y «Quitar»; borra el formulario (campos Fecha, Todo el día,
       Hasta el día, Desde, Hasta, Motivo y el botón «Guardar ausencia») y
       pon el enlace «Agregar ausencia» a
       `/bookings/disponibilidad?profesional=<id>&accion=no-atiende`.
    4. En `scripts/e2e-profesionales-pantallas.mjs` cambia **todo** lo que
       usaba lo que se movió (la lista completa está en
       [e2e.md § 6](e2e.md#6-regresión) y en la tabla de
       [plan § 8](plan.md#8-lo-que-solo-conocía-el-horario-semanal)):
       - sección `horario`, las **tres** filas que usan «Guardar ausencia»
         (`grep -n "Guardar ausencia\|D3 " scripts/e2e-profesionales-pantallas.mjs`):
         `D3 No atiende crea una ausencia y Quitar la borra`,
         `D3 una ausencia de varios días se guarda de una vez` (pasa a
         esperar una ausencia **por día**, con el mismo `serie_fecha_id`, en
         vez de una sola de 72 h) y
         `D3 una ausencia que pisa citas avisa cuántas caen` (el aviso es el
         del formulario nuevo). La ausencia se crea por el enlace «Agregar
         ausencia» y la vista; «Quitar» sigue en el editor;
       - sección `pendientes`: el paso que visita `/bookings/disponibilidad`
         para «Retirar solicitud» visita `/bookings/disponibilidad/semana`;
       - sección `doctor`: `P3 Mi disponibilidad es el editor de su horario`
         espera el campo «Lunes, franja 2: inicio» y el editor en
         `/bookings/disponibilidad/semana`, y comprueba que «Mi
         disponibilidad» del menú abre la vista; la fila `S2 …` que sigue en
         esa página, igual.
       **No cambies las etiquetas.**
  - **Hecho cuando**: `grep -c "Guardar ausencia" src/components/agenda/horario-profesional.tsx`
    → `0` (T29a); `grep -c 'name: "Guardar ausencia"' scripts/e2e-profesionales-pantallas.mjs`
    → `0` y `node --check scripts/e2e-profesionales-pantallas.mjs` sale 0
    (T29b). El guion lo corre la Q07 (paso 5).

- [x] **T30** [Y2, Y3] · Pendientes en la vista y en «Resolver». *Necesita: T29, T19*
  - **Entrega** · archivos: `src/components/agenda/disponibilidad/formulario-fechas.tsx`, `calendario-meses.tsx` · commit `feat(078): los cambios de fechas en Pendientes se ven y se resuelven [T30]`
  - **Qué hacer**: punto 12 del formulario (aviso de citas afectadas con
    «Cancelar» / «Continuar»; texto distinto con `puedo: "propio"`); los días
    de `solicitudes[].dias` se dibujan con `data-clase="pendiente"` y su
    formulario dice «Este día tiene un cambio en Pendientes» con un enlace a
    Pendientes, sin dejar guardar. «Resolver» **no se toca**: el componente
    vive en `src/components/agenda/resolver-solicitud.tsx` (no en
    `bookings/`) y ya pinta `solicitud.resumen` sin mirar el tipo ni la
    propuesta (comprobado: `grep -n "propuesta\|\.tipo" src/components/agenda/resolver-solicitud.tsx`
    no imprime nada), así que una solicitud de `fechas` se ve y se resuelve
    con el `resumen` que deja T19.

- [x] **T31** [L9] · Teléfono y tema oscuro. *Necesita: T30*
  - **Entrega** · archivos: los cuatro de `src/components/agenda/disponibilidad/` · commit `feat(078): la vista en pantallas angostas y en tema oscuro [T31]`
  - **Qué hacer**: spec L9. Bajo 800 px: un mes por fila, `select` de doctor
    en lugar del panel (el panel pasa debajo del calendario), el formulario
    como hoja inferior, «Agregar» flotante. Revisa que ningún color salga de
    un valor fijo: `grep -n "#[0-9a-fA-F]\{3,6\}\|rgb(" src/components/agenda/disponibilidad/*.tsx`
    → nada.

- [x] **T32** [P] [G1] · Tarjeta «Festivos» en Ajustes → Agenda. *Necesita: T15*
  - **Entrega** · archivos: `src/components/settings/festivos-card.tsx`, `src/components/settings/agenda-client.tsx` · commit `feat(078): festivos en Ajustes → Agenda [T32]`
  - **Qué hacer**: [plan § 9, «Otras pantallas»](plan.md#otras-pantallas).
    La tarjeta se monta solo con la bandera encendida: `AgendaClient` ya la
    recibe en su prop `profesionales` (comprobado; con ella pinta
    `{profesionales && <PalabrasCard />}`). Monta `<FestivosCard />` igual,
    junto a esa.

- [x] **T33** [P] [K5, AO3] · La vista Día cuenta las fechas y dibuja la reserva. *Necesita: T20*
  - **Entrega** · archivos: `src/lib/time/rejilla-recursos.ts`, `src/components/bookings/recursos-grid.tsx`, `tests/unit/profesionales-rejilla.test.ts` · commit `feat(078): la vista Día muestra las fechas sueltas y la reserva [T33]`
  - **Casos con nombre**: `078 K5 la columna del consultorio trae la reserva`; `078 AO3 la fecha suelta no queda sombreada en la columna del doctor`; `078 AO3 el doctor con solo fechas tiene columna al filtrar por sede`.
  - **Qué hacer**: en `columnasDelDia` (filas 3 y 4 de
    [plan § 8](plan.md#8-lo-que-solo-conocía-el-horario-semanal)): las bandas
    del día son las semanales de `diaSemana` más las de `recursos.fechas` con
    `fecha === dia`; la condición de sede cuenta también las fechas;
    `ColumnaDelDia` gana `reservas` (vacía en modo doctor; en modo
    consultorio, una por fecha con `salaId` de esa columna y `fecha === dia`,
    con el nombre del doctor). En `recursos-grid.tsx`, píntalas detrás de las
    citas con `data-reserva` y «Reservado · {doctor}».

- [x] **T34** [L1–L8, F1, F5, F6, K4, G2, E1, E3, E4, U1, U4, Y2] · Guion de pantallas, primera parte. *Necesita: T31*
  - **Entrega** · archivos: `scripts/e2e-disponibilidad-pantallas.mjs`, `package.json` · commit `test(078): guion E2E de la vista, la selección y el formulario [T34]`
  - **Qué hacer**: las secciones `vista`, `seleccion`, `formulario`, `series`
    y `noatiende` de [e2e.md § 4](e2e.md#4-scriptse2e-disponibilidad-pantallasmjs--las-pantallas).
    Forma: la de `scripts/e2e-profesionales-pantallas.mjs` (`visitar`,
    `capturar`, sesiones). `"test:e2e:disponibilidad-pantallas"` en
    `package.json`.

- [x] **T35** [K5, AO3, G1, H1, L1, L5, L9] · Guion de pantallas, segunda parte. *Necesita: T32, T33, T34*
  - **Entrega** · archivos: `scripts/e2e-disponibilidad-pantallas.mjs` · commit `test(078): guion E2E de la vista Día, Ajustes, la cuenta y el teléfono [T35]`
  - **Qué hacer**: las secciones `dia`, `ajustes`, `cuenta` y `movil`.

- [x] **Q06** · Pantallas, a medio camino. *Necesita: T23–T28*
  1. `sh scratch/commits-078.sh T23 T24 T25 T26 T27a T27b T28` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `pnpm test tests/unit/disponibilidad-calendario.test.ts` → `1 passed`.

- [x] **Q07** · Pantallas — hito H5. *Necesita: T29–T35, Q06*
  1. `sh scratch/commits-078.sh T29a T29b T30 T31 T32 T33 T34 T35` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `sh scratch/base-075.sh > /dev/null && sh scratch/pantallas-078.sh q07-pantallas vista,seleccion,formulario,series,noatiende,dia,ajustes,cuenta,movil` → dos veces `exit=0 fallos=0`.
  4. Las etiquetas de § 4 de e2e.md (menos las tres de `copiar`, que son de
     la Q08) están en el log (no imprime nada):

     ```bash
     awk '/^## 4\./,/^## 5\./' specs/078-disponibilidad-por-fecha/e2e.md | grep '^| `' | grep -v '^| `copiar`' \
       | sed 's/^| `[a-z]*` | `//; s/`.*//' \
       | while read -r e; do grep -qF "  OK  $e" scratch/q07-pantallas-2.log || echo "falta: $e"; done
     ```

  5. Regresión de la 075, cada guion sobre su base nueva:
     `sh scratch/regresion-api-078.sh q07-078` → doce líneas, y
     `for G in profesionales profesionales-cerebro profesionales-cuenta profesionales-gestion sin-bandera pantallas; do diff -q scratch/q01-078-$G.fallos scratch/q07-078-$G.fallos > /dev/null && echo "$G igual" || echo "$G DISTINTO"; done`
     → seis `igual`, y
     `diff scratch/q01-078-resumen.txt scratch/q07-078-resumen.txt` → nada.
     Además, las filas del guion de pantallas de la 075 que
     T29b reescribió están en verde:
     `grep -c "  OK  D3 \|  OK  P3 " scratch/q07-078-pantallas-2.log` → `4`.
  6. `lsof -tiTCP:3260 -sTCP:LISTEN | wc -l | tr -d ' '` → `0`.

---

## Fase 7 · Copiar [X1–X3] — hito H6

- [x] **T36** [P] [X1, X2] · `copiarDia` y `copiarHorario`. *Necesita: Q01*
  - **Entrega** · archivos: `src/lib/copiar-horario.ts`, `tests/unit/disponibilidad-copiar.test.ts` · commit `feat(078): copiar un día y copiar el horario de otro doctor [T36]`
  - **Casos con nombre**: `078 X1 copiar el horario deja fuera las sedes ajenas`; `078 X2 copiar un día reemplaza los destinos`.
  - **Qué hacer**: [plan § 9, «Copiar»](plan.md#copiar-srclibcopiar-horariots-puro).
  - **Prueba**: lunes con 08–12 y 14–18 copiado a martes y miércoles (el
    martes tenía 09–10) → martes y miércoles quedan con las dos franjas del
    lunes y el lunes igual; copiar a `[]` no cambia nada; `origen` dentro de
    `destinos` se ignora. `copiarHorario` con franjas de dos sedes y
    `sedesPermitidas: ["sede-a"]` → solo las de la sede A y `fuera: n`; con
    `"todas"`, todas y `fuera: 0`. Las listas de `servicioIds` se copian tal
    cual.

- [x] **T37** [X1, X2] · Copiar en el editor semanal. *Necesita: T36, T29*
  - **Entrega** · archivos: `src/components/agenda/horario-profesional.tsx` · commit `feat(078): copiar horario de otro doctor y copiar un día en el editor semanal [T37]`
  - **Qué hacer**: «Copiar horario de…» (un `select` con los doctores de
    `GET /api/agenda/profesionales` menos el actual; al elegir, pide
    `GET …/profesionales/{id}/franjas`, pasa el resultado por `copiarHorario`
    con las sedes del formulario y reemplaza las filas del editor; si
    `fuera > 0`, «Se dejaron fuera N franjas de sedes que no configuras.»).
    Esa lectura responde **`403`** cuando el otro doctor tiene alguna sede
    que quien copia no configura (así es la ruta hoy, y esta spec no la
    cambia: [plan § 9, «Copiar»](plan.md#copiar-srclibcopiar-horariots-puro)):
    en ese caso no se copia nada y se muestra el mensaje del servidor
    (`error.message`) en línea, sin romper el editor.
    En cada día, «Copiar a…» con casillas de los otros días → `copiarDia`.
    Nada se guarda hasta «Guardar». No se pinta en solo lectura ni para la
    cuenta de un doctor (`puedo === "propio"`).

- [x] **T38** [X1–X3] · Sección `copiar` del guion de pantallas. *Necesita: T37, T35*
  - **Entrega** · archivos: `scripts/e2e-disponibilidad-pantallas.mjs` · commit `test(078): guion E2E de copiar [T38]`
  - **Qué hacer**: las tres filas de la sección `copiar` de
    [e2e.md § 4](e2e.md#4-scriptse2e-disponibilidad-pantallasmjs--las-pantallas).

- [x] **Q08** · Copiar — hito H6. *Necesita: T36–T38*
  1. `sh scratch/commits-078.sh T36 T37 T38` → nada.
  2. `pnpm typecheck && pnpm lint && pnpm test; echo "exit=$?"` → `exit=0`.
  3. `sh scratch/base-075.sh > /dev/null && sh scratch/pantallas-078.sh q08-copiar copiar` → dos veces `exit=0 fallos=0`; `grep -c "  OK  X[123] " scratch/q08-copiar-2.log` → `3`.

---

## Cierre — hito H7

- [x] **T39** [P] [RG3, H6, AO5] · Guion con la bandera apagada. *Necesita: T22*
  - **Entrega** · archivos: `scripts/e2e-disponibilidad-sin-bandera.mjs`, `package.json` · commit `test(078): guion E2E con PROFESIONALES apagada [T39]`
  - **Qué hacer**: [e2e.md § 5](e2e.md#5-scriptse2e-disponibilidad-sin-banderamjs).

- [x] **T40** [P] · Documentación y guion en prosa. *Necesita: Q07, Q08*
  - **Entrega** · archivos: `docs/agenda-profesionales.md`, `AGENTS.md`, `CLAUDE.md`, `specs/015-motor-agenda-universal/data-model.md`, `specs/015-motor-agenda-universal/contracts/agenda.md`, `specs/075-agenda-por-profesional/spec.md`, `tests/e2e/us-disponibilidad.md` · commit `docs(078): guía, mapa del código y contratos al día [T40]`
  - **Qué hacer**:
    1. `docs/agenda-profesionales.md`: una sección «Fechas sueltas,
       consultorio reservado y festivos» (qué es cada cosa, dónde se carga,
       qué pasa con las citas afectadas, cómo se copia), y el paso 5 de «En
       qué orden se carga» menciona la vista.
    2. `AGENTS.md`: en la fila `agenda/profesionales/` del mapa del código
       (comprobado: está ahí), añade `fechas.ts` y `festivos.ts`. `CLAUDE.md`
       tiene su propia fila («Doctores, consultorios y tipos de cita»):
       añade ahí «fechas sueltas y festivos» a la lista del paréntesis.
    3. `specs/015…`: «1–60» → «1–120» y las dos llaves nuevas de `query`
       (`grep -n "60\|coveredUntil" specs/015-motor-agenda-universal/data-model.md specs/015-motor-agenda-universal/contracts/agenda.md`).
    4. `specs/075…/spec.md`: bajo «Fuera de alcance», una nota «Levantado por
       la 078: horas extra de un solo día».
    5. `tests/e2e/us-disponibilidad.md`: el guion en prosa, una historia por
       sección de [e2e.md](e2e.md), con el nombre del guion que la automatiza.
    Sin nombres reales (regla 12).

- [x] **Q09** · Puerta final — hito H7. *Necesita: todas las T, Q02–Q08*
  1. `sh scratch/commits-078.sh T39 T40` → nada. `git status --short` → vacío.
  2. `pnpm typecheck && pnpm lint && pnpm build && pnpm test; echo "exit=$?"` → `exit=0`. También `AGENDA=on PROFESIONALES=on pnpm test; echo "exit=$?"` → `exit=0`.
  3. **Trazabilidad unitaria** (imprime `73` y nada más):

     ```bash
     awk '/^## Trazabilidad/,/^## Lo que queda/' specs/078-disponibilidad-por-fecha/tasks.md | grep -o '`078 [^`]*`' | tr -d '`' | sort -u > scratch/q09-casos.txt
     wc -l < scratch/q09-casos.txt | tr -d ' '
     while read -r c; do grep -rqF "$c" tests/unit || echo "falta: $c"; done < scratch/q09-casos.txt
     ```

  4. **E2E entero, dos veces**: `sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q09.log` → `health=200`; `sh scratch/correr-075.sh e2e-disponibilidad q09-api` → dos veces `exit=0 fallos=0`; `sh scratch/parar-075.sh` → `0`; `sh scratch/base-075.sh > /dev/null && sh scratch/pantallas-078.sh q09-pantallas` → dos veces `exit=0 fallos=0`.
  5. **Todas las etiquetas** de e2e.md §§ 3 y 4 están como `  OK  `: el comando de Q05.5 contra `scratch/q09-api-2.log` y el de Q07.4 contra `scratch/q09-pantallas-2.log`, este sin el `grep -v` de `copiar` → nada. `grep -c "  SKIP" scratch/q09-api-2.log scratch/q09-pantallas-2.log` → `0` en los dos.
  6. **Bandera apagada**: `sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q09-sin.log vocero_075_e2e PROFESIONALES=off` → `health=200`; `sh scratch/correr-075.sh e2e-disponibilidad-sin-bandera q09-sin` → dos veces `exit=0 fallos=0`. `sh scratch/parar-075.sh` → `0`. (El guion de la bandera apagada **de la 075** no corre aquí: necesita lo que deja `gestion`, y lo corre el paso 7.)
  7. **Regresión**, con la app parada: `sh scratch/regresion-075.sh q09-078` y
     `for G in calendario citas-meet recordatorios bajas selftest; do diff -q scratch/q01-078-$G.fallos scratch/q09-078-$G.fallos > /dev/null && echo "$G igual" || echo "$G DISTINTO"; done`
     → cinco líneas `igual`. Después `sh scratch/regresion-api-078.sh q09-078`
     → doce líneas, y el `for` y el `diff` del paso 5 de la Q07 con
     `q09-078` en lugar de `q07-078` → seis `igual` y nada.
     `sh scratch/parar-075.sh` → `0`.
  8. **Lo que no se toca**: `git diff codex/coolify-deploy..HEAD --stat -- src/server/agenda/availability.ts src/components/bookings/block-dialog.tsx src/app/api/bot/bookings/route.ts | wc -l | tr -d ' '` → `0`.
  9. **Sin nombres reales ni colores fijos**: `grep -rn "Unidad [123]" src scripts tests docs | wc -l | tr -d ' '` → `0`; el `grep` de colores de T31 → nada.
  10. `ls drizzle | grep -c "^0049_disponibilidad_por_fecha.sql$"` → `1`; `ls drizzle | grep -c "^0049_"` → `1`.

---

## Fase 8 · Salida a Oral 10 — hito H8

- [x] **O01** · Respaldo y despliegue. *Necesita: Q09*
  - **Hecha el 30 de diciembre de 2026** (junto con la 079 y la 080): respaldo de la base `success` (ejecución creada 17:44:28 UTC) y de los archivos `success` (17:44:36 UTC), uno tras otro; push de `f865b66` a `vocero` y `origin`; despliegue `bzxxgl08xnzm2quhpmq4wy89` → `finished`; `/api/health` 200 tres veces con `commit: f865b66`, `commitVerified: true`, `features.profesionales: true`. Con sesión de propietario: `GET /api/agenda/festivos` → 200 con 0 festivos; `GET /api/calendar/settings` → `maxDaysAhead: 60` (sin cambio), `requisitos: []`; `GET /api/agenda/disponibilidad?profesionalId=…` → 200. El cerebro sigue conectado (`2.1.0-fork.5`, alcanzable).
  1. Respaldo de la base de Oral 10 y de sus archivos desde Coolify; anota
     las dos horas (UTC).
  2. Fusiona `078-disponibilidad-por-fecha` en `codex/coolify-deploy` y haz
     push a los dos remotos (`vocero` y `origin`). Nunca con `--force`.
     Comprueba antes la rama y el remoto a mano
     (`git branch --show-current`, `git remote -v`).
  3. Despliega en Coolify (el despliegue es manual). No hay variables nuevas.
  4. `GET /api/health` → 200, con el commit desplegado y
     `features.profesionales: true`.
  5. Con sesión de propietario: `GET /api/agenda/festivos` → 200
     `{ "festivos": [] }` (la migración 0049 se aplicó);
     `GET /api/calendar/settings` → `settings.maxDaysAhead` con el valor
     que tenía antes del despliegue (el despliegue no lo cambia; anótalo).
  - **Evidencia**: horas de los respaldos, commit, salida de `health` y de
    las dos lecturas.

- [ ] **O02** · Abrir la agenda a 120 días y cargar los festivos. *Necesita: O01*
  Datos que **da el dueño**: los festivos que la clínica quiere ver marcados
  (fecha y nombre), de aquí a un año.
  1. `PUT /api/calendar/settings` con `{ "maxDaysAhead": 120 }` → `GET` trae
     120. (Confirmado con el dueño el 29 de diciembre: 120.)
  2. `PUT /api/agenda/festivos` con la lista → `GET` la devuelve ordenada.
  3. `GET /api/calendar/availability?servicioId=<valoración>` con sesión,
     **sin `from` ni `to`** → 200, y la última hora de `slots` cae más de 60
     días después de hoy: la ventana por defecto llega hasta el horizonte
     nuevo. (Con `from` y `to` escritos no prueba nada: esa ruta no recorta
     una ventana explícita al horizonte, y respondería horas igual con el
     tope viejo.)
  - **Evidencia**: las tres respuestas, sin datos de pacientes.

- [ ] **O03** · Cargar las fechas reales de los dos doctores sin horario semanal. *Necesita: O02*
  Datos que **da la clínica** (pídelos antes): para cada uno de los dos
  doctores que hoy no tienen horario semanal, los días que viene en los
  próximos meses, sus horas, y si ya se sabe el consultorio.
  1. Por cada doctor y grupo de días: primero
     `POST /api/agenda/disponibilidad/fechas?simular=1` y revisa `dias`
     (ninguno `omitido` sin explicación) y `salas`; después, sin `simular`.
     Con consultorio conocido, `salaId`; si no, `null`.
  2. `GET /api/agenda/disponibilidad?profesionalId=<id>&from=<hoy>&to=<hoy+120>`
     → `fechas` trae lo cargado.
  3. `GET /api/calendar/availability?from=<primer día>&to=<primer día>&servicioId=<un tipo que ese doctor hace>&profesionalId=<id>`
     → horas con ese doctor.
  4. Si algún día respondió `202` (había citas): no lo fuerces; queda en
     Pendientes para el supervisor. Anótalo.
  - **Evidencia**: por doctor, cuántos días se cargaron, cuántos se
    omitieron y por qué, y la salida del paso 3. **Sin nombres de personas en
    el repositorio**: en los documentos, «doctor A» y «doctor B».
  - **Recuerda**: los doctores «Prueba» y el álbum de prueba siguen en
    producción desde el 22 de diciembre; no los uses para esto y siguen
    pendientes de retirar antes de salir en vivo.

- [ ] **O04** · Comprobación en vivo, sin WhatsApp. *Necesita: O03*
  1. Con sesión de propietario, `GET /api/bookings?from=<primer día>&to=<primer día>`
     → `recursos.profesionales` trae al doctor A y `recursos.fechas`, su
     fecha.
  2. Si la fecha tiene consultorio fijo:
     `GET /api/calendar/availability?from=<ese día>&to=<ese día>&servicioId=<valoración>&cualquiera=1`
     → ninguna hora de **otro** doctor dentro de las horas reservadas cuando
     el otro consultorio está ocupado (si no hay citas ese día, basta con que
     responda 200).
  3. Nea no cambia: no hay nada que desplegar en su proyecto. La prueba por
     WhatsApp («¿cuándo viene el doctor A?») la decide el dueño; no es parte
     de esta tarea.
  - **Evidencia**: las respuestas, sin datos de pacientes.

- [ ] **O05** · Cierre — hito H8. *Necesita: O04*
  1. Marca la spec como hecha en `specs/README.md` (lo hace quien orquesta).
  2. Anota en `tasks.md`, bajo cada `O`, qué se hizo y cuándo.
  3. Memoria del proyecto: una nota con el commit, la fecha y lo que quedó
     pendiente de [«Lo que queda para el dueño»](#lo-que-queda-para-el-dueño).

---

## Trazabilidad

Cada criterio, con la prueba unitaria que lleva su nombre (regla 6) y las
etiquetas E2E que lo afirman ([e2e.md](e2e.md)). «—» = no aplica.

| Criterio | Prueba unitaria (nombre exacto) | Etiquetas E2E |
|---|---|---|
| F1 | `078 F1 una fecha suelta abre una ventana ese día` | `F1 una fecha suelta se guarda y sus horas se ofrecen`; `F1 guardar un día lo dibuja en el calendario` |
| F2 | `078 F2 la fecha se suma a la franja semanal` | `F2 un doctor sin horario semanal solo se ofrece en sus fechas`; `F2 la fecha se suma al horario semanal` |
| F3 | `078 F3 un cruce con el horario semanal se omite`; `078 F3 un cruce con otra fecha se omite`; `078 F3 si los datos traen un cruce manda la fecha suelta` | `F3 un cruce con el horario semanal se omite con cruza_semanal`; `F3 un cruce con otra fecha se omite con cruza_fecha` |
| F4 | `078 F4 fuera del horario del negocio se omite`; `078 F4 un día que el negocio no abre se omite`; `078 F4 el motor no abre una fecha en un día que el negocio no abre` | `F4 fuera del horario del negocio se omite con fuera_de_horario`; `F4 un día que el negocio no abre se omite con cerrado` |
| F5 | `078 F5 hoy y los días pasados se omiten`; `078 F5 hoy y los días pasados no son elegibles` | `F5 hoy y ayer no se pueden cargar`; `F5 hoy no se puede elegir y dice por qué` |
| F6 | `078 F6 de varios días se guardan los que sirven`; `078 F6 sin ningún día válido no se guarda nada` | `F6 de varios días se guardan los que sirven y se listan los omitidos`; `F6 sin ningún día válido no se guarda nada (422 sin_dias_validos)`; `F6 con varios días el botón dice Guardar N días y lista los omitidos` |
| F7 | — | `F7 cambiar las horas de un día reemplaza la fila`; `F7 quitar un día lo borra` |
| K1 | — | `K1 sin consultorio la fecha queda con cualquiera libre` |
| K2 | `078 K2 con consultorio fijo solo sirve ese consultorio`; `078 K2 con el fijo ocupado no hay hora` | `K2 con consultorio fijo la cita queda en ese consultorio`; `K2 con el fijo ocupado esa hora no se ofrece` |
| K3 | `078 K3 un consultorio reservado no se le da a otro`; `078 K3 la limpieza de otro no entra en la reserva`; `078 K3 quien reservó sí usa su consultorio`; `078 K3 reasignar no ofrece el consultorio reservado`; `078 K3 reasignar no ofrece a un doctor que atiende en otro consultorio` | `K3 otro doctor no recibe el consultorio reservado`; `K3 con el otro ocupado, el reservado no se le da (409 slot_taken)`; `K3 la limpieza de otro doctor no entra en la reserva`; `K3 cambiar consultorio no ofrece el reservado`; `K3 una reserva y una cita a la vez no quedan cruzadas` |
| K4 | `078 K4 el estado del consultorio cuenta los días libres`; `078 K4 el día con el fijo ocupado pasa a cualquiera libre` | `K4 simular dice Libre N de M y el motivo`; `K4 el día con el fijo ocupado se guarda como cualquiera libre`; `K4 el consultorio ocupado dice su motivo`; `K4 el aviso dice qué día quedó con cualquiera libre` |
| K5 | `078 K5 la columna del consultorio trae la reserva`; `078 K5 los recursos traen las fechas del rango` | `K5 los recursos traen la fecha con su consultorio`; `K5 la vista por consultorio dibuja la reserva` |
| K6 | `078 K6 un consultorio inactivo se lee como cualquiera libre` | `K6 un consultorio fijo desactivado deja la fecha como cualquiera libre` |
| L1 | — | `L1 Citas muestra el interruptor y lleva a Disponibilidad`; `L1 el operador no ve el interruptor y la ruta lo devuelve a Citas`; `L1 Mi disponibilidad abre la vista fija en el doctor`; `L1 la cuenta del doctor solo recibe su perfil en el panel` |
| L2 | `078 L2 solo aparecen los días que el negocio abre`; `078 L2 un rango de más de 190 días se rechaza` | `L2 se ven tres meses y solo los días que el negocio abre`; `L2 mes siguiente avanza el rango` |
| L3 | `078 L3 el resumen del día dice lo que tiene` | `L3 cada tipo se dibuja con su marca`; `L3 el nombre del día dice lo que tiene` |
| L4 | — | `L4 el panel lista al doctor con +N días` |
| L5 | — | `L5 cada semana es de solo lectura y enlaza al editor`; `L5 sin horario semanal lo dice`; `L5 la cuenta del doctor edita su semana en su propia ruta` |
| L6 | `078 L6 mayús + clic elige el rango desde el ancla`; `078 L6 arrastrar elige el rango entre los dos días` | `L6 un clic abre el formulario de ese día`; `L6 arrastrar elige un rango`; `L6 mayús + clic elige desde el último día`; `L6 con el teclado se elige y Escape cierra` |
| L7 | `078 L7 la nota dice cuándo lo ofrecerá el agente` | `L7 la nota dice cuándo lo ofrecerá el agente` |
| L8 | — | `L8 deshacer quita lo recién guardado` |
| L9 | — | `L9 en 390 px hay selector de doctor y hoja inferior`; `L9 en tema oscuro la vista cambia con los tokens de la app` |
| E1 | `078 E1 la serie genera los martes y jueves del rango`; `078 E1 la frase dice la regla de la serie` | `E1 cada martes y jueves hasta una fecha crea una fila por día`; `E1 la frase dice la regla` |
| E2 | `078 E2 la serie omite los festivos y los devuelve aparte` | `E2 la serie omite los festivos y los lista` |
| E3 | `078 E3 solo este día saca la fila de su serie`; `078 E3 toda la serie reemplaza los días por venir` | `E3 solo este día saca el día de la serie`; `E3 toda la serie cambia los días por venir`; `E3 quitar toda la serie borra sus días por venir`; `E3 al editar un día de una serie se elige Solo este día o Toda la serie` |
| E4 | — | `E4 varios días guardados juntos comparten grupo`; `E4 en un grupo se elige Solo este día o Los N días` |
| U1 | — | `U1 no atiende todo el día crea una ausencia por día`; `U1 nadie agenda encima de la ausencia`; `U1 no atiende por horas con repetición crea una ausencia por semana`; `U1 No atiende todo el día se dibuja rayado` |
| U2 | `078 U2 una ausencia repetida se omite` | `U2 un día que ya tiene ausencia se omite con ya_no_atiende` |
| U3 | `078 U3 quitar una ausencia siempre aplica` | `U3 quitar toda la serie cancela sus ausencias` |
| U4 | — | `U4 el editor semanal enlaza a la vista en No atiende`; `U4 el diálogo Bloquear de Citas sigue igual` |
| Y1 | `078 Y1 quitar una fecha sin citas aplica` | `Y1 quitar una fecha sin citas aplica al instante (200)`; `Y1 el cambio del propio doctor deja aviso en Pendientes` |
| Y2 | `078 Y2 quitar una fecha deja fuera la cita que contenía`; `078 Y2 recortar una fecha no deja fuera la cita que sigue dentro`; `078 Y2 una ausencia nueva deja fuera la cita que cruza`; `078 Y2 con citas afectadas se crea la solicitud y nada cambia`; `078 Y2 quitar una fecha con una cita queda en solicitud`; `078 Y2 la fecha que una solicitud quita no se ofrece y sigue reservando`; `078 Y2 leerPropuesta entiende una propuesta de fechas` | `Y2 quitar una fecha con una cita queda en Pendientes (202) y nada cambia`; `Y2 las horas que se sueltan dejan de ofrecerse`; `Y2 con citas afectadas avisa y el día queda En Pendientes` |
| Y3 | `078 Y3 aprobar una solicitud de fechas aplica la operación` | `Y3 aprobar con la cita sin resolver responde que faltan citas`; `Y3 rechazar deja la fecha como estaba`; `Y3 con la cita cancelada, aprobar aplica el cambio` |
| Y4 | `078 Y4 un día en Pendientes se omite`; `078 Y4 una solicitud de fechas no cuenta como la abierta del horario semanal` | `Y4 otra fecha del mismo doctor se puede cambiar con una solicitud abierta`; `Y4 el día en Pendientes no admite otro cambio (en_pendientes)`; `Y4 la regla de una solicitud de horario semanal no cambia (409 ya_hay_solicitud)` |
| Y5 | `078 Y5 una cita dentro de una fecha suelta no está afectada por el horario semanal` | `Y5 un cambio del horario semanal no cuenta la cita de una fecha suelta` |
| Y6 | `078 Y6 el cruce con fechas sueltas se dice con sus días`; `078 Y6 un horario semanal que cruza fechas se rechaza` | `Y6 un horario semanal que se cruza con una fecha suelta se rechaza (422 franjas_invalidas)` |
| Y7 | `078 Y7 cerrar las solicitudes de un doctor resuelve los pendientes de todas` | `Y7 desactivar al doctor retira todas sus solicitudes y sus pendientes` |
| X1 | `078 X1 copiar el horario deja fuera las sedes ajenas` | `X1 copiar el horario de otro doctor llena el editor sin guardar` |
| X2 | `078 X2 copiar un día reemplaza los destinos` | `X2 copiar un día a otros días los reemplaza` |
| X3 | — | `X3 copiar una fecha a otros días crea fechas nuevas` |
| H1 | `078 H1 el tope de la agenda abierta es 120` | `H1 el campo Agenda abierta admite 120`; `H6 la agenda clásica admite 120 días` |
| H2 | `078 H2 el reparto salta al primer día con agenda`; `078 H2 con horas en la ventana no salta`; `078 H2 sin horas en todo el horizonte no salta` | `H2 sin horas cerca el reparto salta al primer día con agenda`; `H2 con horas cerca el reparto no salta` |
| H3 | — | `H3 un día a 75 días responde available`; `H3 más allá del horizonte responde beyond_horizon` |
| H4 | — | `H4 el agente reserva la hora lejana` |
| H5 | `078 H5 estaLibre da lo mismo que el recorrido de antes`; `078 H5 calcular 120 días tarda menos de 500 ms` | — |
| H6 | `078 H6 el salto no mira el modo de la agenda` | `H6 la agenda clásica admite 120 días`; `H6 el reparto clásico salta al primer día con agenda` |
| G1 | `078 G1 una fecha repetida o inexistente se rechaza` | `G1 la lista de festivos se guarda y se lee`; `G1 una fecha repetida se rechaza con 422 datos_invalidos`; `G1 se agrega y se quita un festivo en Ajustes` |
| G2 | — | `G2 un festivo avisa y deja guardar` |
| G3 | `078 E2 la serie omite los festivos y los devuelve aparte` | `E2 la serie omite los festivos y los lista` |
| G4 | — | `G4 un festivo no quita horas del horario semanal` |
| RG1 | — | la regresión de la 075 (Q05.7, Q07.5, Q09.7) |
| RG2 | — | `K3 una reserva y una cita a la vez no quedan cruzadas` |
| RG3 | — | `RG3 las rutas de disponibilidad responden 404`; `RG3 las páginas de disponibilidad responden 404`; Q04.5 |
| RG4 | `078 RG4 las tres tablas llevan organization_id NOT NULL`; `078 RG4 los índices únicos van antes de las claves compuestas` | `RG4 las filas nuevas llevan la organización del propietario`; Q03.4 |
| RG5 | `078 RG5 solo quien configura el negocio edita los festivos`; `078 RG5 quien no puede editar el horario no lee la disponibilidad` | `RG5 un supervisor no edita los festivos (403)`; `RG5 un operador no lee la disponibilidad (403)`; `RG5 un supervisor no carga fechas en una sede ajena (403)`; `RG5 el doctor carga sus fechas y no las de otro` |
| RG6 | — | la sección `laboratorio` de `e2e-profesionales` (regresión) |
| RG7 | `078 RG7 la reserva usa la hora de pared de la zona` | — |
| RG8 | `078 RG8 ConsultaDeHuecos documenta windowStart y emptyUntil`; `078 RG8 la ruta devuelve query entero en las dos agendas` | `RG8 la respuesta conserva las llaves de siempre` |
| AO1 | `078 K3 un consultorio reservado no se le da a otro` | `AO1 ninguna cita de otro doctor quedó en un consultorio reservado` |
| AO2 | `078 Y5 una cita dentro de una fecha suelta no está afectada por el horario semanal` | `AO2 el horario semanal se guarda sin tocar la cita de la fecha suelta` |
| AO3 | `078 AO3 un doctor con solo fechas es visible para el supervisor de esa sede`; `078 AO3 la fecha suelta no queda sombreada en la columna del doctor`; `078 AO3 el doctor con solo fechas tiene columna al filtrar por sede` | `AO3 el doctor con solo fechas aparece en los recursos de Citas`; `AO3 con solo fechas sueltas el interruptor enciende`; `AO3 la columna del doctor no sombrea las horas de su fecha suelta` |
| AO4 | `078 H2 el reparto salta al primer día con agenda` | `AO4 con fechas dentro del horizonte la lista no llega vacía` |
| AO5 | — | las dos etiquetas de RG3 (Q09.6) y la regresión con la bandera apagada (`sin-bandera` en Q09.7) |
| AO6 | — | `G4 un festivo no quita horas del horario semanal` |
| AO7 | `078 AO7 la respuesta trae todos los días con su estado` | `AO7 la respuesta trae todos los días con su estado` |

## Lo que queda para el dueño

- **Dar los datos de la O02 y la O03**: los festivos que quiere ver, y los
  días, horas y consultorio de los dos doctores que vienen por fecha.
- **Decidir la prueba por WhatsApp** de «¿cuándo viene el doctor…?» (O04,
  paso 3). No hace falta para dar la spec por hecha.
- **Anotado, sin tarea**:
  - cambiar el horario del negocio puede dejar fechas sueltas fuera de él:
    esas horas dejan de ofrecerse, pero nadie avisa (plan § 13);
  - Nea podría decirle al modelo «antes del {día} no hay horas» usando
    `query.emptyUntil`: es una mejora del proyecto Nea, opcional;
  - los doctores y el álbum de prueba siguen en producción y hay que
    retirarlos antes de salir en vivo (ya estaba pendiente);
  - aprobar una solicitud de fechas no toma el turno de la agenda ni vuelve
    a mirar si el consultorio fijo sigue libre (así aprueba hoy la 075): si
    entre pedir y aprobar otro doctor recibió una cita en ese consultorio,
    la reserva queda cruzada con esa cita (plan §§ 7 y 13);
  - «Copiar horario de…» no puede leer a un doctor que tiene alguna sede
    que quien copia no configura (la lectura responde 403): la frase «se
    dejan fuera N franjas» de X1 solo se ve con sedes retiradas
    (plan § 9, «Copiar»). Cambiarlo es otra lectura con otro permiso;
  - el turno de la agenda espera 5 s como mucho y solo ordena dentro de un
    proceso: la reserva del consultorio no la cierra la base (plan § 13).

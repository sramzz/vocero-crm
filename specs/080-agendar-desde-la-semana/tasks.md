# Tareas 080 — Agendar desde la semana

[Spec](spec.md) · [Plan](plan.md) · [Contrato](contracts/agendar-desde-la-semana.md) · [Guiones E2E](e2e.md)

36 tareas de código (`T00`–`T33`, más `T08b` y `T17b`, que llegaron con las
decisiones del dueño del 30 de diciembre de 2026), 6 de verificación
(`Q01`–`Q06`) y 2 de operación (`O01`, `O02`). Las hacen agentes; el dueño no prueba a mano. Cada
criterio de la spec termina en una prueba unitaria con nombre o en una
etiqueta de guion (casi siempre en las dos): [Trazabilidad](#trazabilidad).

## Cómo leer esta lista

Mismo formato que la 075
([tasks.md de la 075](../075-agenda-por-profesional/tasks.md#cómo-leer-esta-lista)):

- **`T`** la escribe un agente; **`Q`** la corre **otro** agente, que no
  escribió esas `T`; **`O`** toca producción y la confirma el dueño.
- **«Necesita»**: lo que debe estar hecho antes. No hay ciclos.
- **[P]**: se puede escribir a la vez que las demás [P] de su fase; dos [P]
  nunca tocan el mismo archivo. Ninguna tarea que corre la app o la base es
  [P]: el puerto 3260 y la base son uno solo.
- **Entre corchetes**, los criterios de la [spec](spec.md#historias-y-criterios).
- **Dónde se trabaja**: en la rama `080-agendar-desde-la-semana`, que crea
  quien orquesta **desde el commit que ya tiene la 078 y la 079** (el orden
  previsto es 077 y 078, después 079, después 080: plan § 2.1). Antes que la
  078 no se puede empezar; antes que la 079 sí, con lo que dice el plan
  § 2.2. Sin ramas por tarea, sin PR, **sin `push`** (el `push` es de la O01).
- **Cada `T` dice su «Entrega»**: archivos, prueba y mensaje del commit.
- **Ritual de cada `T`**: (1) si es código puro, primero la prueba, y verla
  fallar; (2) el código hasta que pase; (3)
  `pnpm typecheck && pnpm lint && pnpm test` en verde; (4) **un commit** con
  el mensaje exacto de la entrega y la línea `Co-Authored-By` de tu sesión,
  solo con los archivos de la entrega (`git add <archivos>`, nunca
  `git add -A`); (5) si no se pudo cerrar, sin commit: deja escrito qué
  falló. Tamaño: unas 150 líneas cambiadas; si crece, pártela en letras
  (`T22a`, `T22b`) y anótalo en la entrega.
- **Ritual de cada `Q`**: los comandos, en orden. Cada uno dice qué debe
  salir. Si sale otra cosa, la `Q` está en rojo: anota el comando y su
  salida, y la `T` vuelve a quien la hizo. **Ninguna `Q` pide mirar una
  pantalla.**
- Un archivo de pruebas suelto: `pnpm test tests/unit/<archivo>.test.ts`,
  **sin `--`**.
- `pnpm build` se corre con la app parada (comparte `.next/` con `next dev`).
- Un guion que falla al entrar con `429` chocó con el límite de inicios de
  sesión (10 cada 10 minutos por IP, en memoria): reinicia la app y repite.
- **Antes de una corrida larga de guiones**: `pmset -g batt`. Con batería, la
  máquina se duerme y la corrida se cuelga: enchúfala.

### Reglas para todas las tareas

1. **No inventes firmas.** Nombres de funciones, tipos, rutas, textos y
   códigos están en [plan.md](plan.md), el
   [contrato](contracts/agendar-desde-la-semana.md) y [e2e.md](e2e.md). Los
   textos de pantalla, en [e2e.md § 5](e2e.md#5-textos-de-pantalla).
2. **Anclas, no números de línea.** Busca con `grep -n`.
3. **Toda consulta pasa por `scoped()`** (`src/lib/db/tenant.ts`).
4. **Las pruebas unitarias no usan Postgres**: `vi.mock` por alias. Patrones
   para copiar: `tests/unit/profesionales-reserva.test.ts` (servicio),
   `tests/unit/profesionales-api-interna.test.ts` (ruta),
   `tests/unit/profesionales-motor.test.ts` (motor puro).
5. **Las dos banderas se simulan** (`vi.mock("@/server/agenda/flag", …)` y
   `vi.mock("@/server/agenda/profesionales/flag", …)`): cada prueba pasa
   igual con `AGENDA=on PROFESIONALES=on pnpm test` y con `pnpm test`.
6. **Nombres de casos.** Los que nombra la [Trazabilidad](#trazabilidad) se
   llaman **exactamente** así (empiezan por `080 <criterio> `). El resto, libre.
7. **Ruta nueva**: las cuatro líneas de
   [plan § 7](plan.md#7-permisos), en ese orden, y **además** su fila en
   `scripts/lib/profesionales-rutas.mjs` (si no,
   `tests/unit/profesionales-rutas-rol.test.ts` falla).
8. **`route.ts` solo exporta handlers.** La lógica vive en `src/server/`.
9. **Textos**: español, de «tú», con `useVocabulario()` y `enFrase()`. Ni
   «Doctor», ni «Consultorio», ni «Tipo de cita» escritos en el código.
10. **No toques**: `src/components/bookings/time-grid.tsx`,
    `recursos-grid.tsx`, `booking-drawer.tsx`,
    `src/components/inbox/agendar-hilo.tsx`,
    `src/server/agenda/availability.ts`, `src/app/api/bot/**`,
    `docs/openapi.json`, `drizzle/**`, `src/lib/db/schema.ts`,
    `src/server/recordatorios/**`, `src/server/inbox/acceso-tramos.ts`
    (qué contactos y chats ve cada rol) ni `src/server/events/visibilidad.ts`.
    Si una tarea parece necesitarlo: para y avisa.
11. **Sin migración.** Si crees que hace falta una columna: para y avisa. No
    elijas número.
12. **Nada del prototipo**: ni «Urgencia», ni el 1 de enero como festivo, ni
    nombres de personas, ni `<link>` de fuentes, ni colores escritos a mano.
13. **Secretos**: nunca imprimas valores de `.env` ni de `.env.e2e-075`, y
    nunca copies uno a otro. `.env*` y `scratch/` están ignorados: no van a
    ningún commit.
14. **Pruebas**: `tests/unit/agendar-semana-<tema>.test.ts`. Única
    excepción: los casos de T08b van en
    `tests/unit/profesionales-lectura.test.ts`, que ya tiene el arnés que
    compila el SQL del filtro de lectura.
15. **Firmas que engañan** (además de las de la regla 12 de las tareas de la 075):
    - `ventanasDelDia`, `elegirSala`, `calcularHuecos` y `cargarEntrada` son
      **las de la 078** (y `profesionalesAptos`, la de la 079): mira su firma
      real en la tabla de T00 antes de usarlas.
    - `soloSalaId` de `elegirSala` **ya existe** (lo trae la 078 para el
      consultorio fijo de una fecha): la 080 no lo añade, lo reutiliza.
    - Un festivo de la 078 **no cierra** el día: no lo trates como cerrado.
    - `contactoVisible(actor, columna)` devuelve una condición SQL, no un
      booleano; para un booleano, `contactoLegible(actor, id)`
      (`src/server/agenda/acceso.ts`).
    - `puedeOperarContactoCita` exige **llevar** el chat: no es «puede ver».
    - `hhmm(minutos)` (`src/lib/time/calendar.ts`) da `"09:00"`, con cero.
    - `HuecoProfesional` trae `salaId` (un id), no el nombre.
    - El catálogo de capacidades: `tieneCapacidad` solo es `true` con
      `"organizacion"`; para «en cualquier ámbito», `actor.politica[cap]`.
    - La columna de la sala es **`sala.activa`** (femenino), no `activo`; la
      del profesional sí es `activo`.
    - `obtenerSala(organizationId, id)` **ya existe**
      (`src/server/agenda/profesionales/salas.ts`): devuelve el `SalaDto`
      (con `sedeId` y `activa`) o `null`. No escribas otra lectura de sala.
    - `hayVariasSedes` (`src/lib/agenda-profesionales.ts`) recibe **horas con
      `sede: { id, nombre }`**, no salas con `sedeId`.
    - `select(b)` de `BookingsClient` (lo que abre el detalle) recibe la
      **cita entera** (`Booking`), no su id.
    - `longDayLabel("2027-01-04")` da «lunes, 4 de enero»: lleva **coma**
      después del día de la semana.
    - `createSchema` de `POST /api/contacts` solo **recorta espacios de los
      extremos** antes de exigir `/^\d{7,15}$/`: un `+`, un guion o un
      espacio en medio es `422`. El servidor, además, normaliza los números
      de México (`521…` → `52…`) antes de guardar.
    - `huecosProfesional` devuelve **una** hora por instante (con el doctor
      que le toca); con `profesionalId`, solo las de ese doctor aunque venga
      `cualquiera=1` (`resolverPreferido`).
    - `normalizarVentana` (`src/lib/time/slots.ts`) solo usa `maxDaysAhead`
      cuando **no** llega `to`: hoy ni `GET /api/calendar/availability` con
      `to` ni `POST /api/bookings` rechazan una hora más allá de ese tope.
    - Los colores `brand` son `var(--accent)` (Tailwind 3): un modificador
      de opacidad (`border-brand/40`) **no genera ninguna clase**. Usa los
      tokens enteros (`border-brand`, `bg-brand-soft`).
    - **Mocks que sustituyen un módulo entero.** Varias pruebas de la 075
      hacen `vi.mock("@/server/agenda/acceso", () => ({ puedeOperarCita … }))`
      (sin `importOriginal`): `profesionales-patch-cita`,
      `profesionales-reasignar`, `profesionales-mis-citas`,
      `agenda-permisos-api`, `agenda-meet-api`, `profesionales-api-interna`;
      y `profesionales-reasignar` y `profesionales-recursos-calendario`
      hacen lo mismo con `@/server/agenda/profesionales/acceso`. Si una ruta
      o `queries.ts` pasa a usar una función nueva de uno de esos módulos,
      esas pruebas fallan con «No "…" export is defined on the mock». El
      arreglo —y el único cambio permitido en esas pruebas— es añadir la
      función al objeto del `vi.mock` con su valor neutro
      (`gestionaCitaSinChat: () => false`, `sedesDondeAgenda: async () => []`,
      `puedeAgendarDesdeCitas: async () => "sin_contacto"`). Si lo que falla
      es un módulo **nuevo** que corre de verdad contra una base simulada
      (`unir-chat.ts`), simúlalo en esa prueba igual
      (`vi.mock("@/server/agenda/unir-chat", () => ({ conversacionRealDe: async () => null, unirCitasSinChat: async () => 0 }))`).
    - `tests/unit/profesionales-lectura.test.ts` simula `sedesConCapacidad`
      **por módulo**: una función del mismo archivo
      `profesionales/acceso.ts` que la llame por dentro (`sedesDondeAgenda`)
      no pasa por esa simulación. Por eso `filtroCitasDelActor` llama a
      `sedesConCapacidad` directamente (plan § 7.1).
    - `textoDelMotivo` (079: por qué **se ofrece** un doctor) y
      `textoDelMotivoProfesional` (080: por qué un doctor **no puede**) son
      dos funciones distintas, en dos archivos distintos.
    - `formatMoneyCents(cents, currency)` (`src/lib/money.ts`) recibe
      **centavos** y devuelve `string | null` (`null` sin precio).
    - El pie del detalle de una cita (`booking-drawer.tsx`) muestra
      «Reprogramar», «Realizada», «No asistió» y «Cancelar cita» a **todo**
      el que lee la cita, pueda o no: lo que no puede se lo dice el `403`
      del servidor, que el detalle pinta en su alerta. Por eso importa el
      texto (plan § 7.2) y no hay que tocar el componente.

## Entorno de pruebas

El de la 075, sin cambios: app en `http://localhost:3260`, base
`vocero_075_e2e` (la biblioteca de guiones lo exige), entorno
`.env.e2e-075` con secretos nuevos, Postgres local en `127.0.0.1:5432`,
Chromium ya descargado. Detalle en [e2e.md § 2](e2e.md#2-entorno-y-bibliotecas)
y en «Entorno de pruebas» de la 075. La Q01 lo deja listo.

## Orden y paralelismo

```text
Q01 ─ T00 ─┬─ T01 ─ T02 ─ T03 ─ T04 ─┬─ T06 ─ T07 ─ Q02                    (H1)
           └─ T05 [P] ───────────────┘
Q02 ─┬─ T08 [P] ─┬─ T11 ─ T18 ─┐
     ├─ T09 [P] ─┼─ T10 ─ T16 ─┤
     │           └─ T12 ─ T13 ─┼─ T19 ─ T20 ─ Q03
     ├─ T14 ─ T15 ─────────────┤
     ├─ T08b (tras T08) ───────┤
     └─ T17 (tras T08b) ─ T17b ┘
Q03 ─ T21 ─ T22 ─┬─ T26 ─ T27 ─ Q04                                        (H2)
      T23 [P] ─ T24 ─ T25 ┘
Q04 ─ T28 ─ T29 ─ T30 ─ Q05                                                (H3)
Q05 ─ T31 ─ T32 ─ T33 ─ Q06                                                (H4)
Q06 ─ O01 ─ O02                                                            (H5)
```

- **Solo unitarias, sin app ni base**: todas las `T` salvo las que escriben
  guiones (T07, T19, T20, T27, T30, T31, T32), que se escriben sin la app y
  las corre su `Q`.
- **Necesitan la app y la base, y van solas**: todas las `Q`.

## Hitos

| Hito | Se puede enseñar |
|---|---|
| H1 | La semana dice doctor, consultorio y tipo; riel y foco. |
| H2 | Franjas libres y el panel: se agenda desde la semana a cualquiera; recepción ve todas las citas de su sede y marca el resultado de las que no tienen chat. |
| H3 | Buscar hueco. |
| H4 | Todo verde, con bandera y modo apagados, y documentado. |
| H5 | En Oral 10. |

## Fase 0 · Entorno y preparación

- [x] **Q01** · Entorno de verificación y línea base. *Necesita: la 078 fusionada en la rama*
  1. `git branch --show-current` → `080-agendar-desde-la-semana`.
     `git status --short` → vacío.
     `mkdir -p scratch; test -f scratch/base-080.txt || git rev-parse HEAD > scratch/base-080.txt; cat scratch/base-080.txt`
     → un hash de 40 caracteres: **el commit del que parte la 080**. Las `Q`
     comparan contra él (`$(cat scratch/base-080.txt)..HEAD`) y no contra
     `codex/coolify-deploy`, porque la rama puede traer la 078 y la 079 sin
     desplegar (y esas sí tocan `drizzle/`, `schema.ts` y `src/app/api`). Si
     el archivo ya existe, no lo pises.
  2. `ls drizzle | grep -c "^0049_"` → `1` (la migración de la 078 está).
     `ls specs | grep -c "^078-"` → `1`. Si alguno da `0`, **para y avisa**.
     `ls drizzle | grep -c "^0050_"` → `1` (la de la 079). Si da `0`, la 080
     va por delante de la 079: no pares, anótalo en T00 (filas N8–N10 «no
     existe») y avisa a quien orquesta.
  3. `pmset -g batt | head -1` → contiene `AC Power`.
  4. `test -d node_modules || pnpm install --frozen-lockfile` → sale 0.
     `pg_isready -h 127.0.0.1 -p 5432` → `accepting connections`.
  5. **Ayudantes.** `ls scratch/base-075.sh scratch/app-075.sh scratch/parar-075.sh scratch/url-075.sh scratch/correr-075.sh scratch/preparar-e2e-075.mjs 2>/dev/null | wc -l | tr -d ' '`
     → si no da `6`, crea los que falten copiando su contenido **literal** de
     la [Q01 de la 075](../075-agenda-por-profesional/tasks.md#fase-0--entorno-y-preparación),
     pasos 4 y 6.
  6. **Entorno.** `test -f .env.e2e-075 && echo ya-existe`. Si no imprime
     nada:

     ```bash
     RAIZ=$(git worktree list --porcelain | head -1 | cut -d' ' -f2)
     node --env-file="$RAIZ/.env" scratch/preparar-e2e-075.mjs
     ```

     → `listo: rol vocero_e2e_075, base vocero_075_e2e, .env.e2e-075 con 24 variables`.
     `git check-ignore -q .env.e2e-075 && echo ignorado` → `ignorado`.
     (El archivo se genera con secretos nuevos; no copia nada de `.env`.)
  7. Crea `scratch/pantallas-080.sh` (el guion de pantallas de la 080, dos
     corridas sobre la misma base, reiniciando la app entre una y otra):

     ```bash
     #!/bin/sh
     # Uso: sh scratch/pantallas-080.sh <prefijo de log> [secciones]
     cd "$(dirname "$0")/.." || exit 1
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     P="$1"; S="$2"
     for n in 1 2; do
       [ "$(lsof -tiTCP:3260 -sTCP:LISTEN | wc -l | tr -d ' ')" = 0 ] || { sh scratch/parar-075.sh > /dev/null; sleep 2; }
       sh scratch/app-075.sh scratch/app-$P-$n.log vocero_075_e2e > /dev/null
       SECCIONES="$S" node --env-file=.env.e2e-075 scripts/e2e-agendar-semana-pantallas.mjs > scratch/$P-$n.log 2>&1
       echo "$P corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/$P-$n.log)"
       sh scratch/parar-075.sh > /dev/null; sleep 2
     done
     ```

  8. Crea `scratch/regresion-080.sh` (cada guion de regresión sobre una base
     nueva; los de la 075 usan `vocero_075_e2e`, los otros dos, la suya):

     ```bash
     #!/bin/sh
     # Uso: sh scratch/regresion-080.sh <prefijo>   (q01, q06)
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     for G in calendario recordatorios profesionales profesionales-gestion profesionales-cerebro profesionales-cuenta profesionales-pantallas; do
       case $G in profesionales*) B=vocero_075_e2e;; *) B=vocero_075_r_$G;; esac
       sh scratch/base-075.sh $B > /dev/null
       sh scratch/app-075.sh scratch/app-$1-$G.log $B > /dev/null
       DATABASE_URL=$(sh scratch/url-075.sh $B) node --env-file=.env.e2e-075 scripts/e2e-$G.mjs > scratch/$1-$G.log 2>&1
       echo "$G exit=$? $(tail -1 scratch/$1-$G.log)"
       # Solo la etiqueta: el detalle tras « — » lleva datos de la corrida y cambia cada vez.
       grep "  FAIL" scratch/$1-$G.log | sed 's/ — .*//' | sort > scratch/$1-$G.fallos
       sh scratch/parar-075.sh > /dev/null
     done
     ```

     (`e2e-calendario.mjs` y `e2e-recordatorios.mjs` no miran el nombre de
     la base: solo exigen app y base locales y `WA_MOCK_ENABLED=true`. Los
     `e2e-profesionales*.mjs` sí exigen que `DATABASE_URL` termine en
     `/vocero_075_e2e`. `e2e-profesionales-sin-bandera.mjs` **no** va en
     esta lista: necesita lo que deja `e2e-profesionales-gestion.mjs` en la
     misma base y la app con `PROFESIONALES=off`; lo corre la Q06, paso 8.)

     Los guiones de la 078 corren en este mismo entorno: añádelos a la lista
     `for G` (T00, fila N13, dice sus nombres). Los de la 079 usan otro
     (`.env.e2e-079`, puerto 3290): **no** van en esta lista.
  9. `sh scratch/base-075.sh` → `base nueva vocero_075_e2e` y
     `migrations applied successfully`.
  10. Gate, con la app parada:
      `pnpm typecheck && pnpm lint && pnpm test > scratch/q01-test.log 2>&1; echo "exit=$?"; grep -E "Test Files|Tests " scratch/q01-test.log`
      → `exit=0`. `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0`.
  11. **Línea base**: `sh scratch/regresion-080.sh q01` → siete líneas
      `<guion> exit=… <resumen>`. No hace falta que estén en verde: las `Q`
      siguientes se comparan con esto.
      `ls scratch/q01-*.fallos | wc -l | tr -d ' '` → `7`.
  12. `sh scratch/parar-075.sh` → `0`. `git status --short` → vacío.

- [x] **T00** · Comprobar la 078 y la 079 y anotar sus nombres reales. *Necesita: Q01*
  - **Entrega** · archivo: este (`specs/080-agendar-desde-la-semana/tasks.md`, la tabla de abajo) y, si cambian valores esperados, `specs/080-agendar-desde-la-semana/e2e.md` · prueba: la tabla no tiene ninguna celda «¿?» · commit `docs(080): nombres reales de la 078 y la 079`
  - **Qué hacer**
    1. Lee `specs/078-*/spec.md`, su plan y su contrato; y los de la 079 si
       existen (`ls specs | grep "^079-"`).
    2. Corre cada comando de la columna «Cómo» y escribe el resultado en
       «Hoy es». Si algo **no existe**, escribe «no existe» y mira la columna
       «Si no existe».
    3. Recalcula con los datos reales de `DATOS`
       (`scripts/lib/profesionales-e2e.mjs`) los valores esperados de
       [e2e.md § 4](e2e.md#4-los-guiones-y-sus-comprobaciones) que dependan de
       horarios, tipos o especialidades. Si alguno cambió, corrige la tabla
       de e2e.md en este mismo commit.
    4. Resuelve cada «por comprobar» de [plan.md](plan.md),
       [e2e.md](e2e.md) y el [contrato](contracts/agendar-desde-la-semana.md)
       (`grep -in "por comprobar" specs/080-agendar-desde-la-semana/plan.md specs/080-agendar-desde-la-semana/e2e.md specs/080-agendar-desde-la-semana/contracts/*.md`):
       corre el comando que cada uno indica y sustituye la frase por el dato.

    | # | Qué | Cómo | Hoy es | Si no existe |
    |---|---|---|---|---|
    | N1 | Función de tramos de un doctor **por fecha**. Se espera: `ventanasDelDia` devuelve `{ sedeId, desdeMs, hastaMs, salaId, deFecha }[]` | `grep -n "export function ventanasDelDia" -B 14 -A 6 src/server/agenda/profesionales/motor.ts` | `ventanasDelDia({ diaISO, timezone, servicioId, franjas, horarioNegocio }): Tramo[]`, exportada; `Tramo` (tipo **sin exportar**) es `{ sedeId, desdeMs, hastaMs, salaId: string \| null, deFecha: boolean }`. Como se esperaba. | Para y avisa: la 080 no se puede hacer sin ella. |
    | N2 | ¿Se puede llamar sin tipo de cita? Se espera: **no** (la 078 no cambia su entrada) | leer la firma de N1 | No: `servicioId: string` es obligatorio y filtra las franjas «solo algunos». T14 le añade `null`. La llaman `motor.ts` (`calcularHuecos`) y `reserva.ts` (`quienesPueden`). | T14 le añade `servicioId: string \| null`. |
    | N3 | ¿El tramo dice su consultorio fijo? Se espera: `salaId: string \| null` | leer el tipo que devuelve N1 | Sí: `Tramo.salaId: string \| null` (de `FranjaMotor.salaId`; solo en fechas sueltas). | `ventanas[].salaId` va siempre `null`; no se emiten `fijada` ni `reservada`. |
    | N4 | `elegirSala`: se espera que ya tenga `profesionalId`, `reservasSala` y `soloSalaId`, y que exista `reservadaParaOtro` | `grep -n "export function elegirSala" -A 14 src/server/agenda/profesionales/motor.ts` · `grep -n "export function reservadaParaOtro" -A 8 src/server/agenda/profesionales/motor.ts` | `elegirSala({ salas, sedeId, equipamientoRequerido, ocupadoSala, inicioMs, duracionMinutos, profesionalId?, reservasSala?, soloSalaId?, salaIds? }): SalaMotor \| null`. `reservadaParaOtro(reservas, profesionalId, desdeMs, hastaMs): boolean`, exportada; `hastaMs` va con la limpieza sumada. | **Para y avisa**: sin `soloSalaId` la T09 no se puede hacer como está escrita (habría que añadirlo, y eso es de la 078). |
    | N4b | Cómo llama `calcularHuecos` a `elegirSala` (se espera `soloSalaId: tramo.salaId`) y cómo se llama la variable del tramo en ese bucle | `grep -n "elegirSala(" -B 6 -A 10 src/server/agenda/profesionales/motor.ts` | `soloSalaId: tramo.salaId`, en `for (const tramo of tramos) { … for (const t of inicios) {`; un inicio se descarta con `continue`. La defensa de la fecha suelta va **dentro** del bucle (`if (!tramo.deFecha && deFecha.some(…)) continue;`): T12 la saca a una función. | Igual que N4. |
    | N5 | `EntradaMotor`: campos nuevos de la 078 (se espera `reservasSala`) y de la 079 (`semilla`) | `grep -n "export type EntradaMotor" -A 50 src/server/agenda/profesionales/motor.ts` | 078: `reservasSala?: Record<string, ReservaSala[]>`. 079: `semilla?: string \| null` (`azar` y `reparto`) y `ServicioMotor.salaIds`. De antes: `sedePreferidaPorHora?`, `duracionMinutos?`. `elegirProfesional` gana `rango` (`rangoPorReparto`, de `reparto.ts`). | — |
    | N6 | Rutas que guardan y quitan una fecha suelta. Se espera `POST /api/agenda/disponibilidad/fechas` y `…/fechas/quitar` | `ls src/app/api/agenda/disponibilidad/fechas/` y el contrato de la 078 § 2.3 y § 2.4 | `POST /api/agenda/disponibilidad/fechas` y `…/fechas/quitar`, con el cuerpo del contrato de la 078. La respuesta aplicada trae `estado: "aplicado"` y `creadas: FranjaFechaDto[]` (con `id`). `limpiarEstado()` ya borra `franja_fecha`, `serie_fecha` y `festivo`. | La fila `V5 una fecha suelta…` de e2e.md se quita (y de la Trazabilidad). |
    | N6b | Festivos: se espera que **no** cierren el día (078, criterio G4) | `grep -rn "festivo" src/server/agenda/profesionales/motor.ts src/server/agenda/profesionales/carga.ts` → sin salida | Sin salida: no cierran el día. | Si el motor **sí** los mira, para y avisa: cambia el paso 5 del plan § 6.3 y la fila `V5 un festivo no cierra el día`. |
    | N7 | `maxDaysAhead` de `prepararBase()` | `grep -n "maxDaysAhead" scripts/lib/profesionales-e2e.mjs` | `maxDaysAhead: 14`. | — |
    | N8 | Función «qué doctores atienden un tipo». Se espera: `profesionalesAptos` usa `atiendeServicio` (079) | `grep -n "export function profesionalesAptos" -A 8 src/server/agenda/profesionales/motor.ts` · `grep -n "export function atiendeServicio" src/lib/agenda-profesionales.ts` | `profesionalesAptos(servicio, profesionales)` filtra con `atiendeServicio(profesional, servicio)` (`src/lib/agenda-profesionales.ts`). | Se usa `profesionalesAptos` como esté. |
    | N9 | Consultorios permitidos del tipo. Se espera: `ServicioMotor.salaIds`, `elegirSala({ salaIds })` y `salaAdmiteServicio` (079) | `grep -n "export type ServicioMotor" -A 8 src/server/agenda/profesionales/motor.ts` · `grep -n "export function salaAdmiteServicio" src/lib/agenda-profesionales.ts` | `ServicioMotor.salaIds?: string[] \| null`; `elegirSala({ salaIds })`; `salaAdmiteServicio(sala, servicio): boolean` (lista **y** equipamiento juntos: para saber cuál de los dos falla se mira `salaIds` aparte). | No se emite `no_admite_el_tipo`. |
    | N10 | ¿El personal recibe los tipos ocultos al agente? Se espera: sí, en `GET /api/agenda/servicios` y en `opciones.servicios` de `GET /api/calendar/availability` | leer `src/app/api/agenda/servicios/route.ts`; `grep -rn "ocultoAlAgente" src/server/agenda src/app/api` | Sí a los dos: el comentario de las dos rutas lo dice y solo filtran `ocultoAlAgente` `contexto.ts` y `/api/bot/*`. | — |
    | N11 | ¿Cambió `recursos` (`RecursosCalendario`)? | `grep -n "export type RecursosCalendario" -A 14 src/lib/agenda-profesionales.ts` | Sí, la 078 añadió `fechas: { profesionalId, sedeId, fecha, inicio, fin, salaId }[]`. Lo demás, igual. | — |
    | N12 | ¿Cambió `DATOS` o `prepararHorarios()`? | `git log --oneline -5 -- scripts/lib/profesionales-e2e.mjs` | No. La 078 le añadió a `limpiarEstado()` el borrado de fechas sueltas, series y festivos, y la 079 que `guardias` acepte `vocero_NNN_e2e`. `DATOS` y `prepararHorarios()` están como en e2e.md § 3. | — |
    | N13 | Guiones nuevos de la 078 y la 079 | `ls scripts | grep -E "078|079|disponibilidad|tipos"` | 078: `e2e-disponibilidad`, `-pantallas`, `-sin-bandera` (este entorno). 079: `e2e-tipos-de-cita`, `-pantallas`, `-migracion` (el suyo). | — |
    | N14 | Pruebas que fijan el catálogo de capacidades | `grep -rln "politicaDelRol\|operacion" tests/unit` | `equipo-capacidades.test.ts` fija el catálogo; `profesionales-lectura.test.ts` y `profesionales-mis-citas.test.ts` sacan de él la política. El resto de la salida son otras «operaciones». | — |
    | N15 | Precio y sesiones del tipo (079). Se espera: `ServicioDto.precioCentavos` y `.sesiones` (`number \| null`); `PATCH /api/agenda/servicios/{id}` los acepta; la línea `data-testid="agendar-detalle"` del «Agendar» del chat; y si esa línea sale de una función exportada, su nombre | `grep -n "precioCentavos\|sesiones" src/lib/agenda-profesionales.ts src/server/agenda/profesionales/servicios.ts` · `grep -n "agendar-detalle" -B 8 -A 4 src/components/inbox/agendar-hilo.tsx` · `grep -n "export function formatMoneyCents" src/lib/money.ts` (esta existe siempre) | Todo existe. `textoDelDetalleDelTipo(tipo, moneda): string \| null` y `textoSesiones(n)` están **exportadas** en `src/lib/agenda-profesionales.ts`: la 080 las importa y no escribe la suya. | `textoDelDetalleDelTipo` (T23) se escribe igual y devuelve `null`; las dos filas `G11 …` de pantallas se quitan de e2e.md § 4.2 y de la Trazabilidad en este commit, y la Q04 espera dos `OK` menos. |
    | N16 | La frase de por qué se ofrece un doctor (079). Se espera: `textoDelMotivo(hora, origen)` en `src/lib/agenda-profesionales.ts`; `doctorAnterior` en `habitual.ts` devuelve `{ id, origen }`; `MotivoOferta` con `"azar"` y `"reparto"` | `grep -n "export function textoDelMotivo" -A 6 src/lib/agenda-profesionales.ts` · `grep -rn "export function doctorAnterior" -A 8 src/server/agenda/profesionales/` · `grep -rn "export type MotivoOferta" src/lib/agenda-profesionales.ts src/server/agenda/profesionales/motor.ts` | `textoDelMotivo(hora, origen): string \| null` en `src/lib/agenda-profesionales.ts`; `doctorAnterior({ habitualId, aptos, citas }): { id, origen } \| null` en `habitual.ts` (`OrigenAnterior`); `MotivoOferta` en `src/lib/agenda-profesionales.ts`, con `azar` y `reparto`. | `sugerencia` viaja con `origen: null` (T12, T13) y las filas de API `G12 …` valen. `textoDeLaSugerencia` (T23) y su línea (T25) **no** se escriben; su caso unitario queda `it.skip` con el motivo, y las dos filas `G12 …` de pantallas se quitan de e2e.md § 4.2 y de la Trazabilidad en este commit. |

  - **Hecho cuando**: ninguna celda dice «¿?» y
    `grep -ci "por comprobar" specs/080-agendar-desde-la-semana/plan.md specs/080-agendar-desde-la-semana/e2e.md specs/080-agendar-desde-la-semana/contracts/agendar-desde-la-semana.md`
    → `0` en los tres.

## Fase 1 · Ver la semana [V1–V7] — hito H1

Solo cliente, con lo que `GET /api/bookings` ya devuelve (`profesional`,
`sala`, `servicio` y `recursos`: `BookingListItem` en
`src/server/agenda/queries.ts`, `RecursosCalendario` en
`src/lib/agenda-profesionales.ts`).

- [x] **T01** · Reglas puras de un bloque. *Necesita: T00*
  - **Entrega** · archivos: `src/lib/time/semana-recursos.ts` (nuevo), `tests/unit/agendar-semana-bloques.test.ts` · commit `feat(080): qué muestra cada cita de la semana`
  - **Casos con nombre**: `080 V1 el consultorio nunca se oculta` · `080 V1 abreviarSala deja letra y número` · `080 V1 el nombre accesible lleva persona, tipo, doctor, consultorio y hora`
  - **Qué hacer**
    1. Crea el archivo con `abreviarSala`, `inicialesDe`, `contenidoDeCita` y
       `nombreAccesibleDeCita`, con las firmas y las reglas de
       [plan § 8.1](plan.md#81-srclibtimesemana-recursosts-pura). No importa
       nada de `@/server` ni de React.
    2. `abreviarSala(nombre)`: primera letra de la primera palabra en
       mayúscula + el último número del nombre si lo hay («Consultorio 2» →
       «C2», «Consultorio L1» → «C1»); sin número y con dos palabras o más,
       las iniciales de las dos primeras («Sala azul» → «SA»); con una sola
       palabra, sus tres primeras letras («Rayos» → «Ray»). Vacío → «—».
    3. `inicialesDe(nombre)`: quita los tratamientos «Dr.», «Dra.», «Lic.»
       solo si queda algo; iniciales de la primera y la última palabra en
       mayúscula («Ana María Pérez» → «AP»); una sola palabra → sus dos
       primeras letras («Dra. Ruiz» → «RU»).
    4. `contenidoDeCita`: la tabla de plan § 8.1. El tipo de retorno no
       admite `sala: "oculta"`.
    5. `nombreAccesibleDeCita(cita, dia, timezone, v)`: el texto de
       [e2e.md § 5](e2e.md#rejilla); usa `bookingSegments` y `hhmm` de
       `src/lib/time/calendar.ts` para las horas y `longDayLabel` para el
       día. Omite las partes que falten (un bloqueo no tiene persona).
  - **Prueba**: los tres casos con nombre, más: `contenidoDeCita` en los
    bordes 29, 30, 49 y 50 minutos con 1, 2 y 3 columnas (12 combinaciones,
    en una tabla `it.each`); `abreviarSala` con los cinco ejemplos.
  - **Hecho cuando**: `pnpm test tests/unit/agendar-semana-bloques.test.ts` verde.

- [x] **T02** · Reglas puras del foco y del riel. *Necesita: T01*
  - **Entrega** · archivos: `src/lib/time/semana-recursos.ts`, `tests/unit/agendar-semana-foco.test.ts` · commit `feat(080): foco, tira y riel de la semana`
  - **Casos con nombre**: `080 V2 filasDelRiel cuenta hoy y semana por doctor y por consultorio` · `080 V3 repartirPorFoco separa frente y tira` · `080 V3 la tira tiene una columna por consultorio` · `080 V4 textoDeContexto sin foco, con foco y en singular`
  - **Qué hacer**
    1. Añade `Foco`, `esDelFoco`, `repartirPorFoco`, `carrilesDeLaTira`,
       `filasDelRiel` y `textoDeContexto` (plan § 8.1).
    2. `filasDelRiel`: cuenta solo citas (`kind === "session"`) con estado
       `agendada` o `realizada` y que no son de prueba. `dias[i]` de cada
       doctor es `true` si tiene alguna franja de `recursos.franjas` ese día
       de la semana (`weekdayKeyOfDate` de `src/lib/time/calendar.ts`).
       `detalle` del doctor: `especialidades`; de la sala: `sedeNombre` solo
       si las salas de `recursos` son de más de una sede
       (`new Set(recursos.salas.map((s) => s.sedeId)).size > 1`), si no
       `null`. **No** uses `hayVariasSedes` de
       `src/lib/agenda-profesionales.ts` con las salas: esa función recibe
       horas con `sede: { id, nombre }`, no salas con `sedeId`.
    3. `carrilesDeLaTira`: una entrada por sala con citas, en el orden de
       `recursos.salas`; las citas sin sala, al final, con
       `salaId: null` y abreviatura «—».
    4. `textoDeContexto`: los textos de [e2e.md § 5](e2e.md#riel-y-contexto).
       Con `minutosLibres === null` (fase 1, o sin ocupación) usa «{Nombre}:
       {n} citas esta semana.»
  - **Prueba**: los cuatro casos, con una lista fija de 4 citas (dos del
    foco, una de otro doctor en otra sala, un bloqueo).
  - **Hecho cuando**: el archivo de pruebas, verde.

- [x] **T03** · `SemanaRecursos`: la rejilla y los bloques con etiquetas. *Necesita: T02*
  - **Entrega** · archivo: `src/components/bookings/semana-recursos.tsx` (nuevo) · prueba: `pnpm typecheck && pnpm lint` (lo que se ve lo afirma T07) · commit `feat(080): la semana muestra doctor, consultorio y tipo`
  - **Qué hacer**
    1. Lee entero `src/components/bookings/time-grid.tsx` (318 líneas): la
       estructura (columna de horas, cabecera fija, una columna por día,
       `HOUR_PX = 48`, línea de «ahora») se **reproduce**, no se importa
       (`DayColumn` y `EventBlock` son privados y ese archivo no se toca).
    2. Props: las de [plan § 8.3](plan.md#83-componentes). En esta tarea
       `foco`, `ocupacion`, `fantasma` y `huecos` se reciben y se ignoran.
    3. Cada cita es un `<button data-cita={id}>` con `aria-label` y `title` =
       `nombreAccesibleDeCita(…)`, y dentro lo que diga
       `contenidoDeCita({ minutos, columnas })` (`columnas` = `cols` de
       `layoutOverlaps`). La etiqueta de la sala es
       `<span data-sala-chip>` con el nombre o `abreviarSala(nombre)`.
       Color y estado: `bookingTone()` de `booking-look.ts`.
    4. Lo no hábil se sombrea con `offHoursBands(weeklyHours, day)` y la
       clase `cal-off`, como hoy. Cada sombra: `<div data-sombra="HH:mm|HH:mm">`.
    5. La cabecera de cada día lleva `data-resumen-dia={dia}` con
       «{n} citas» (plural y singular).
    6. Marcas: `data-semana-recursos` en la raíz, `data-day={dia}` en cada
       columna.
    7. Una cita sin doctor (de antes de la 075) o un bloqueo se dibujan
       igual que hoy, sin etiqueta de sala si no la tienen.
    8. `onSelect` recibe la **cita entera** (`onSelect(b: Booking)`), igual
       que en `TimeGrid`: es lo que espera `select(b)` de `BookingsClient`.
  - **Hecho cuando**: `pnpm typecheck && pnpm lint` verdes y
    `grep -cE "#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(" src/components/bookings/semana-recursos.tsx` → `0`.

- [x] **T04** · `SemanaRecursos`: primer plano y tira. *Necesita: T03*
  - **Entrega** · archivo: `src/components/bookings/semana-recursos.tsx` · prueba: `pnpm typecheck && pnpm lint` · commit `feat(080): foco en un doctor o un consultorio`
  - **Qué hacer**
    1. Con `foco !== null`: por día, `repartirPorFoco(citasDelDia, foco)`.
       Las de `frente` se dibujan como en T03, ocupando el ancho de la
       columna **menos** la tira.
    2. La tira: `<div data-tira>` pegada al borde derecho de la columna, con
       una columna de 16 px por carril de `carrilesDeLaTira`. Cada cita de la
       tira es un `<button data-cita={id}>` de 16 px de ancho con solo la
       abreviatura de la sala, y con el mismo `aria-label` y `title`
       completos. Sin citas en `tira` ese día, no hay tira.
    3. La raíz lleva `data-foco="profesional:<id>"` o `"sala:<id>"` (sin
       foco, no lleva el atributo).
  - **Hecho cuando**: `pnpm typecheck && pnpm lint` verdes.

- [x] **T05** [P] · `RielRecursos`. *Necesita: T02*
  - **Entrega** · archivo: `src/components/bookings/riel-recursos.tsx` (nuevo) · prueba: `pnpm typecheck && pnpm lint` · commit `feat(080): riel de doctores y consultorios`
  - **Qué hacer**
    1. Props `{ filas, foco, onFoco }` (plan § 8.3). `filas` es lo que
       devuelve `filasDelRiel`.
    2. En `lg` o más: `<nav aria-label={`${v.profesional.varios} y ${enFrase(v.sala.varios)}`} className="hidden lg:block …" data-riel>`
       con el botón «Toda la semana» y dos grupos con su encabezado
       (`kicker`). Cada fila, un `<button aria-pressed>`: nombre, `detalle`,
       las siete letras de los días (solo doctores) y «{n} hoy · {n} sem.».
       Tocar la fila que ya tiene el foco llama `onFoco(null)`.
    3. En menos de `lg`: `<label>` «Ver la semana de» + `<select className="lg:hidden">`
       con la opción «Toda la semana» y dos `<optgroup>` con las palabras del
       vocabulario en plural. El valor de cada opción es
       `"profesional:<id>"` o `"sala:<id>"`.
    4. Textos: [e2e.md § 5](e2e.md#riel-y-contexto). Altura mínima de cada
       botón: 40 px.
  - **Hecho cuando**: `pnpm typecheck && pnpm lint` verdes; sin colores a mano (el `grep` de T03 sobre este archivo → `0`).

- [x] **T06** · Montarlo en Citas. *Necesita: T04, T05*
  - **Entrega** · archivos: `src/components/bookings/bookings-client.tsx`, `scripts/e2e-profesionales-pantallas.mjs`, `specs/075-agenda-por-profesional/e2e.md` (y `specs/075-agenda-por-profesional/tasks.md` si lleva la etiqueta `V2…`) · prueba: `pnpm typecheck && pnpm lint && pnpm test` · commit `feat(080): la semana por doctor y consultorio en Citas`
  - **Qué hacer**
    1. En `BookingsClient`, estado nuevo `const [foco, setFoco] = useState<Foco | null>(null)`.
       Se borra (`setFoco(null)`) si el foco deja de existir en `recursos`.
    2. Busca dónde se monta `TimeGrid` (`grep -n "<TimeGrid" src/components/bookings/bookings-client.tsx`).
       Con `view === "semana" && recursos !== null`, en su lugar: un
       contenedor `flex` con una columna de 276 px (`lg:w-[276px]`) que monta
       `RielRecursos`, y a su derecha la franja de contexto
       (`<div data-contexto>` de alto fijo, con `textoDeContexto(…)` y, con
       foco, el botón «Ver todo») sobre `SemanaRecursos`. En menos de `lg`,
       el selector va encima de la franja de contexto.
       **Con `recursos === null` o en la vista Día, la rama es la de hoy,
       sin tocar.**
    3. En Semana con `recursos`, `onAgendar` todavía no hace nada (llega en
       T26) y `onSelect` es el de hoy.
    4. El `<select>` de doctor que hoy sale en Semana, Mes y Lista vive en
       el componente local `ControlesDeRecursos` de ese mismo archivo
       (`grep -n "ControlesDeRecursos\|filtrarPorProfesional" src/components/bookings/bookings-client.tsx`;
       su nombre accesible es `vocabulario.profesional.uno`, «Doctor»): deja
       de montarse **solo** cuando `view === "semana" && recursos !== null`,
       y en ese caso las citas no se filtran por él (hoy se filtran con
       `recursos && view !== "dia"`). El estado del filtro se conserva: Mes y
       Lista lo siguen usando, y «Ver» de Pendientes lo pone antes de pasar
       a Lista.
    5. Tecla Esc: un `useEffect` con `keydown` en `window` que, con foco
       puesto y sin diálogo abierto (`document.querySelector("dialog[open]") === null`),
       llama `setFoco(null)`.
    6. **Dos** filas de la sección `citas` del guion de la 075
       (`scripts/e2e-profesionales-pantallas.mjs`) dependen de ese
       `<select>` en Semana y hay que corregirlas en este commit:
       - `V2 el filtro de doctor vale en Semana, Mes y Lista`
         (`grep -n "V2 el filtro de doctor" -B 32 scripts/e2e-profesionales-pantallas.mjs`):
         quita `Semana` del objeto `rutas`, cambia la etiqueta a
         `V2 el filtro de doctor vale en Mes y Lista` y pon la misma
         etiqueta en la tabla `citas` de
         `specs/075-agenda-por-profesional/e2e.md` y en su tabla de
         Trazabilidad (`grep -rn "V2 el filtro de doctor" specs/075-agenda-por-profesional/`).
         No toques `specs/075-agenda-por-profesional/tasks.md` salvo esa
         etiqueta, si aparece.
       - `V1 Citas cabe en 390 px`
         (`grep -n "V1 Citas cabe en 390 px" -B 8 scripts/e2e-profesionales-pantallas.mjs`):
         tras abrir `/bookings?vista=semana&fecha=…` **espera** con
         `page.getByLabel("Doctor", { exact: true }).waitFor(…)`. Ese
         control ya no existe en Semana y el `waitFor` agota su plazo y
         **tumba la sección entera** (lanza). Cámbialo por
         `page.getByLabel("Ver la semana de").waitFor({ timeout: 90000 })`
         (a 390 px el riel es ese selector). La etiqueta no cambia.
  - **Hecho cuando**: gate verde y `git diff --stat` solo lista los tres
    archivos (cuatro si la etiqueta `V2…` también estaba en el `tasks.md` de
    la 075).

- [x] **T07** · Guion de pantallas: arnés y sección `ver`. *Necesita: T06*
  - **Entrega** · archivo: `scripts/e2e-agendar-semana-pantallas.mjs` (nuevo) · prueba: lo corre la Q02 · commit `test(080): guion de pantallas, sección ver`
  - **Qué hacer**
    1. Copia de `scripts/e2e-profesionales-pantallas.mjs` la cabecera, los
       `import`, `visitar`, `ancho`, `capturar` y el `main()` con
       `secciones(…)` (añade `omitir` y `nuevaSesion` al `import` de
       `./lib/profesionales-e2e.mjs`: la biblioteca los exporta y ese guion
       no los importa). Lista de secciones:
       `["ver", "franjas", "panel", "hueco", "accesible"]`; las que aún no
       existen se registran con `omitir("<sección>: llega en T27/T30/T31")`.
    2. Antes de la primera sección: `guardias({ profesionales: true })`,
       `prepararBase()`, `prepararCatalogo()`, `prepararHorarios()`,
       `encenderModo()` y las cuentas de [e2e.md § 3](e2e.md#3-datos) con
       `cuentaDeEquipo`.
    3. Escribe los ayudantes de [e2e.md § 2](e2e.md#2-entorno-y-bibliotecas)
       (`personaSinChat`, `agendar`, `cita`, `y`).
    4. Sección `ver`: las 14 filas de [e2e.md § 4.2](e2e.md#42-scriptse2e-agendar-semana-pantallasmjs--playwright),
       con esas etiquetas exactas.
  - **Hecho cuando**: `node --check scripts/e2e-agendar-semana-pantallas.mjs` sale 0 y
    `grep -oE '"(V[1-7]|AO1|X5) [^"]+"' scripts/e2e-agendar-semana-pantallas.mjs | sort -u | wc -l | tr -d ' '`
    → `14` (las 14 etiquetas de `ver`; cuenta la cadena, esté o no en la
    misma línea que `ok(`).

- [x] **Q02** · Hito H1: se ve. *Necesita: T01–T07*
  1. `git status --short` → vacío. `git log --format=%s $(cat scratch/base-080.txt)..HEAD | grep -c "(080)"` ≥ `8`.
  2. `pnpm typecheck && pnpm lint && pnpm test > scratch/q02-test.log 2>&1; echo "exit=$?"` → `exit=0`.
  3. `for c in "080 V1 el consultorio nunca se oculta" "080 V3 repartirPorFoco separa frente y tira" "080 V4 textoDeContexto sin foco, con foco y en singular"; do grep -rqF "$c" tests/unit && echo ok || echo "FALTA $c"; done` → tres `ok`.
  4. `git diff --stat $(cat scratch/base-080.txt)..HEAD -- src/components/bookings/time-grid.tsx src/components/bookings/recursos-grid.tsx src/app/api src/server drizzle | wc -l | tr -d ' '` → `0` (la fase 1 no toca servidor).
  5. `sh scratch/base-075.sh` → base nueva. `sh scratch/pantallas-080.sh q02 ver` →
     `q02 corrida 1 exit=0 fallos=0` y `q02 corrida 2 exit=0 fallos=0`.
  6. `grep -c "  OK  " scratch/q02-1.log` ≥ `14`.
  7. Regresión del modo apagado:
     `sh scratch/base-075.sh vocero_075_r_calendario > /dev/null; sh scratch/app-075.sh scratch/app-q02-cal.log vocero_075_r_calendario; DATABASE_URL=$(sh scratch/url-075.sh vocero_075_r_calendario) node --env-file=.env.e2e-075 scripts/e2e-calendario.mjs > scratch/q02-calendario.log 2>&1; grep "  FAIL" scratch/q02-calendario.log | sed 's/ — .*//' | sort | diff scratch/q01-calendario.fallos -; sh scratch/parar-075.sh`
     → `health=200`, el `diff` no imprime nada, y `0`.
  8. La sección `citas` de la 075 con sus dos filas corregidas (exporta
     antes el navegador, como hace `correr-075.sh`):
     `sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q02-075.log; sh scratch/correr-075.sh e2e-profesionales-pantallas q02-citas citas; sh scratch/parar-075.sh`
     → `health=200`, `q02-citas corrida 1 exit=0 fallos=0`,
     `q02-citas corrida 2 exit=0 fallos=0` y `0`.
     `grep -c "  OK  V2 el filtro de doctor vale en Mes y Lista" scratch/q02-citas-1.log` → `1`;
     `grep -c "  OK  V1 Citas cabe en 390 px" scratch/q02-citas-1.log` → `1`.

## Fase 2 · Agendar [L1–L4, G1–G12, M1–M5, P1–P10, R1–R8] — hito H2

### Servidor

- [x] **T08** [P] · Capacidad `agenda.agendar` y sus preguntas. *Necesita: Q02*
  - **Entrega** · archivos: `src/lib/auth/capacidades.ts`, `src/server/agenda/profesionales/acceso.ts`, `src/server/agenda/acceso.ts`, `tests/unit/agendar-semana-capacidad.test.ts` (y las pruebas de T00 fila N14 que fijen el catálogo) · commit `feat(080): capacidad agenda.agendar`
  - **Casos con nombre**: `080 P1 owner, supervisor y member tienen agenda.agendar` · `080 P3 admin y profesional no tienen agenda.agendar` · `080 P4 gestionaCitaSinChat exige sin conversación y sede propia`
  - **Qué hacer**
    1. `capacidades.ts`: el cambio literal de [plan § 6.1](plan.md#61-capacidad-y-acceso)
       (`Capacidad`, `operacion`, `owner`).
    2. `profesionales/acceso.ts`: amplía `CapacidadDeAgenda`; añade
       `sedesDondeAgenda` y `puedeAgendarEnSede` (reutilizan
       `sedesConCapacidad` y `puedeGestionarCitaEn`, que ya están ahí).
    3. `agenda/acceso.ts`: añade `puedeAgendarDesdeCitas` (la consulta del
       contacto es la de `contactoLegible`, en ese mismo archivo) y la pura
       `gestionaCitaSinChat`.
    4. Si una prueba existente compara la política de `member` o
       `supervisor` con un objeto exacto, añádele la llave nueva (es el
       cambio esperado); ninguna otra prueba cambia.
    5. **No toques `filtroCitasDelActor` aquí**: es de T08b. Con solo esta
       tarea, el operador tiene la capacidad y sigue leyendo lo de hoy.
  - **Prueba**: los tres casos; `sedesDondeAgenda` da `[]` con la bandera
    simulada apagada, `"todas"` al propietario y las sedes de `listarSedes`
    (simulada) al operador; `puedeAgendarDesdeCitas` devuelve los tres
    valores.
  - **Hecho cuando**: gate verde.

- [x] **T08b** · El operador lee las citas de sus sedes. *Necesita: T08*
  - **Entrega** · archivos: `src/server/agenda/acceso.ts`, `tests/unit/profesionales-lectura.test.ts` (regla 14: es la excepción) · commit `feat(080): recepción lee las citas de sus sedes`
  - **Casos con nombre**: `080 P7 el operador de Poblado: el filtro de hoy O las citas de Poblado` · `080 P7 el operador se entera de las citas de su sede` · `080 P7 el operador ve las ausencias de los doctores de sus sedes` · `080 P7 con la bandera apagada el operador lee exactamente lo de hoy` · `080 P7 solo el alcance sedes de agenda.agendar suma por sede` · `080 P8 leer por sede no toca el filtro de contactos ni el de conversaciones`
  - **Qué hacer**
    1. Lee [plan § 7.1](plan.md#71-qué-citas-lee-cada-rol) entero antes de
       abrir el código.
    2. `filtroCitasDelActor` (`grep -n "export async function filtroCitasDelActor" -A 40 src/server/agenda/acceso.ts`):
       sustituye **solo** la constante `sedes` por las cuatro líneas de
       plan § 7.1 (`capacidad` y `sedes`). Llama a `sedesConCapacidad`
       **directamente**, no a `sedesDondeAgenda` (regla 15). La línea
       `if (!profesionalesEnabled()) return base;` no se mueve. Actualiza el
       comentario de la función: el operador también suma por sede (080 P7).
       No toques ninguna otra función del archivo.
    3. `tests/unit/profesionales-lectura.test.ts` — corre primero
       `pnpm test tests/unit/profesionales-lectura.test.ts`: tienen que
       fallar **exactamente tres** casos. Si fallan otros, para y avisa.
       Reescribe esos tres (las afirmaciones nuevas, en la tabla de plan
       § 7.1):
       - «el operador no gana citas por sede aunque alguien le simule
         sedes: no tiene agenda.operar» → `080 P7 el operador de Poblado: el filtro de hoy O las citas de Poblado`.
         Copia las afirmaciones del caso del supervisor que le sigue, con
         una diferencia: `h.llamadasSedes` vale `["agenda.agendar"]`.
       - «el operador sigue como hoy: solo lo que ya veía, sin sede ni
         profesional» (en `eventoVisible — booking.updated`) →
         `080 P7 el operador se entera de las citas de su sede`: con
         `h.sedes = ["sede_poblado"]` (el id que use el caso del supervisor
         de ese mismo `describe`), la consulta nombra `booking.sede_id` con
         esa sede y sigue sin nombrar `profesional_id`.
       - «el operador no gana ausencias, ni con la opción» →
         `080 P7 el operador ve las ausencias de los doctores de sus sedes`:
         las afirmaciones de «075 V1 el supervisor ve las ausencias…», con
         la sesión del operador.
    4. En el mismo archivo: cambia **solo el título** de «el operador sin
       perfil: exactamente el filtro de hoy, sin sede ni profesional» por
       «el operador sin sedes ni perfil: exactamente el filtro de hoy»
       (sigue verde: ese caso no le da sedes).
    5. Tres casos nuevos:
       - `080 P7 con la bandera apagada el operador lee exactamente lo de hoy`,
         en el `describe` «con la bandera PROFESIONALES apagada…»: copia
         «075 R3 con la bandera apagada el supervisor lee exactamente lo de
         hoy» con la sesión del operador y sedes simuladas; además,
         `h.llamadasSedes` queda vacío (ni pregunta).
       - `080 P7 solo el alcance sedes de agenda.agendar suma por sede`,
         junto a «una política con agenda.operar de toda la organización…»:
         lo mismo con la política
         `{ "agenda.agendar": "organizacion", "tramo.leer": "sedes" }`.
       - `080 P8 leer por sede no toca el filtro de contactos ni el de conversaciones`,
         en el `describe` «contactoLegible y conversacionLegible…»: con la
         sesión del operador y `h.sedes = ["sede_poblado"]`, con
         `h.filas = []`: `contactoLegible(operador, "ct_x")` y
         `conversacionLegible(operador, "cv_x")` dan `false`; ninguna de las
         dos consultas contiene `"booking"."sede_id"` ni el parámetro
         `"sede_poblado"`; y `h.llamadasSedes` queda `[]` (leer un contacto
         o un chat no pregunta por las sedes de la agenda).
  - **Hecho cuando**: gate verde;
    `grep -c '"080 P[78] ' tests/unit/profesionales-lectura.test.ts` → `6`;
    `git diff --stat HEAD~1 -- src/server/inbox/acceso-tramos.ts src/server/events/visibilidad.ts src/server/agenda/queries.ts | wc -l | tr -d ' '` → `0`.

- [x] **T09** [P] · El motor acepta un consultorio pedido. *Necesita: Q02*
  - **Entrega** · archivos: `src/server/agenda/profesionales/motor.ts`, `tests/unit/agendar-semana-motor.test.ts` · commit `feat(080): el motor filtra por el consultorio pedido`
  - **Casos con nombre**: `080 R1 soloSalaId filtra después de sede y equipamiento` · `080 R1 una sala pedida que no pasa los filtros no se asigna` · `080 R1 una sala pedida distinta de la fija del tramo no da hora` · `080 H6 salaPedidaId deja solo horas en esa sala`
  - **Qué hacer**
    1. **No toques `elegirSala`**: `soloSalaId` ya existe (T00, N4). Si no
       existe, para y avisa.
    2. `EntradaMotor`: añade `salaPedidaId?: string | null`.
    3. En `calcularHuecos`, en la llamada a `elegirSala` que hoy pasa
       `soloSalaId: tramo.salaId` (T00, N4b), haz lo del
       [plan § 6.2](plan.md#62-el-consultorio-pedido-en-el-motor): si el tramo
       fija un consultorio y el pedido es otro, ese candidato no da hora; si
       no, `soloSalaId: tramo.salaId ?? e.salaPedidaId ?? null`. Nada más:
       no cambies el orden de los filtros ni lo que ya le pasan la 078 y la
       079.
  - **Prueba**: copia la entrada base de
    `tests/unit/profesionales-motor.test.ts`. Casos: (a) sin `salaPedidaId`,
    la salida es idéntica a la de antes (`toEqual` con la misma llamada sin
    el campo); (b) pedida la segunda sala por orden, todas las horas salen en
    ella; (c) pedida una sala de otra sede que el tramo, cero horas; (d)
    pedida una sala sin el equipamiento exigido, cero horas; (e) pedida una
    sala ocupada a las 10:00, esa hora no sale y las demás sí; (f) el doctor
    tiene una fecha suelta con consultorio fijo C1 (una franja con `fecha` y
    `salaId`): pedida C2, cero horas ese día; pedida C1, las mismas horas que
    sin pedir nada; (g) C1 está reservada para otro doctor de 09:00 a 12:00
    (`reservasSala`): pedida C1 para este doctor, ninguna hora entre las
    09:00 y las 12:00. Los casos (a)–(e) son de `080 R1 soloSalaId…`,
    `080 R1 una sala pedida que no pasa…` y `080 H6…`; (f) y (g), de
    `080 R1 una sala pedida distinta de la fija…`.
  - **Hecho cuando**: `pnpm test tests/unit/agendar-semana-motor.test.ts tests/unit/profesionales-motor.test.ts` verde.

- [x] **T10** · El consultorio pedido, de la consulta a la reserva. *Necesita: T09*
  - **Entrega** · archivos: `src/server/agenda/profesionales/carga.ts`, `disponibilidad.ts`, `reserva.ts`, `src/server/agenda/service.ts`, `tests/unit/agendar-semana-reserva.test.ts` · commit `feat(080): reservar en el consultorio pedido`
  - **Casos con nombre**: `080 G8 resolverRecursos devuelve la sala pedida` · `080 G9 sin hueco en la sala pedida pero sí en otra: slot_taken con su mensaje` · `080 R5 una sala de otra organización no existe`
  - **Qué hacer**
    1. `carga.ts`: `EntradaCargada.nombres` gana `sala`
       (`Record<string, string>`), de las salas activas que ya lee para
       `salasMotor`. Hoy ese `select` **no** trae el nombre: añádele
       `nombre: sala.nombre` (`grep -n "limpiezaMinutos: sala" -B 6 src/server/agenda/profesionales/carga.ts`).
    2. `disponibilidad.ts`: `ConsultaProfesional.salaId`; en
       `huecosProfesional`, pásalo a la entrada como `salaPedidaId`; cada
       `HuecoProfesional` gana `sala: { id, nombre }` (de `nombres.sala`) y
       conserva `salaId`.
    3. `reserva.ts`, `resolverRecursos`: los tres pasos de
       [plan § 6.2](plan.md#62-el-consultorio-pedido-en-el-motor). La sala
       se lee con `obtenerSala(organizationId, salaId)`
       (`src/server/agenda/profesionales/salas.ts`, ya va por `scoped`) y
       se exige `sala.activa === true` (la columna es `activa`).
    4. `service.ts`, `createSessionBooking`: añade `salaId?: string | null`
       al tipo de entrada y pásalo a `resolverRecursos`.
  - **Prueba**: copia el arranque de `tests/unit/profesionales-reserva.test.ts`.
    Los tres casos; más: sin `salaId`, `buscarHueco` se llama una vez y sin
    el campo (nada cambia para quien no lo manda); sin hueco ni con sala ni
    sin ella, el mensaje es «Ese horario acaba de ocuparse.».
  - **Hecho cuando**: gate verde;
    `pnpm test tests/unit/profesionales-reserva.test.ts tests/unit/profesionales-disponibilidad.test.ts tests/unit/profesionales-carga.test.ts` verde sin tocar esos archivos (salvo añadir `sala` a un `toEqual` de nombres, si lo hay).

- [x] **T11** · `POST /api/bookings` desde la semana. *Necesita: T08, T10*
  - **Entrega** · archivos: `src/app/api/bookings/route.ts`, `src/server/agenda/unir-chat.ts` (nuevo, solo `conversacionRealDe`), `tests/unit/agendar-semana-rutas.test.ts` · commit `feat(080): agendar desde Citas a cualquiera, en el consultorio elegido`
  - **Casos con nombre**: `080 P1 con salaId agenda quien ve a la persona y tiene la sede` · `080 P2 sede ajena es 403 y persona invisible es 404` · `080 P5 con el modo apagado salaId se ignora` · `080 P6 sin salaId el permiso es el de hoy` · `080 M3 sin conversationId la cita se une a la conversación real del contacto`
  - **Qué hacer**
    1. `unir-chat.ts`: `conversacionRealDe` (firma en
       [plan § 6.5](plan.md#65-unir-la-cita-al-chat)): una consulta `scoped`
       a `conversation` por `contactId` e `isTest = false`, `limit(1)`.
    2. En `postSchema`, rama `session`: `salaId: z.string().min(1).nullish()`.
    3. En el handler, rama `session`: los cinco pasos de
       [plan § 6.6](plan.md#66-rutas), en ese orden. La sala se lee con
       `obtenerSala(session.organizationId, salaId)` de
       `src/server/agenda/profesionales/salas.ts` — **ya existe** y la rama
       `block` de este mismo archivo ya la importa—; no existe o
       `activa === false` → `422 invalid_body` «Esa sala no existe.».
    4. No cambies la rama `block` ni el `GET`.
  - **Prueba**: copia el arranque de una prueba de ruta de la 075
    (regla 4). Los cinco casos; más: `salaId` que no existe → `422`
    `invalid_body`; con `conversationId` en el cuerpo se sigue llamando a
    `puedeOperarConversacionCita` y **no** a `conversacionRealDe`.
  - **Hecho cuando**: gate verde.

- [x] **T12** · `opcionesDelInstante` (pura). *Necesita: T09*
  - **Entrega** · archivos: `src/server/agenda/profesionales/opciones-hora.ts` (nuevo), `tests/unit/agendar-semana-opciones.test.ts` · commit `feat(080): quién y dónde puede a una hora, con el motivo`
  - **Casos con nombre**: `080 G5 cada motivo de doctor sale en su orden` · `080 G5 el sugerido es el que elegirProfesional daría` · `080 G6 cada motivo de consultorio sale en su orden` · `080 G6 la sugerida es la de elegirSala` · `080 G7 cada problema de la hora sale en su orden` · `080 G12 la sugerencia lleva el motivo de elegirProfesional y el origen solo del habitual` · `080 R2 puede coincide con calcularHuecos en todo el día`
  - **Qué hacer**
    1. Tipos `OpcionesDeHora`, `ProblemaDeHora`, `MotivoProfesional`,
       `MotivoSala`: copia los del
       [contrato § 3](contracts/agendar-desde-la-semana.md#3-get-apiagendaopciones-de-hora-nueva)
       (sin `mensajes`, que lo añade T13). `sugerencia` va incluida:
       `{ motivo: string; origen: string | null } | null`.
    2. `opcionesDelInstante`: el algoritmo de
       [plan § 6.3](plan.md#63-opciones-de-una-hora), tabla por tabla, en ese
       orden. Usa **las funciones del motor** (`profesionalesAptos`,
       `ventanasDelDia`, `estaLibre`, `elegirSala`, `elegirProfesional`); no
       copies sus reglas. Las horas de los motivos, con `timeInTz` de
       `src/lib/time/slots.ts`.
    3. `fijada` sale de `tramo.salaId` (N3); `reservada`, de
       `reservadaParaOtro` con el mismo `finMs` que `elegirSala` (N4);
       `no_admite_el_tipo`, de `servicio.salaIds` o `salaAdmiteServicio`
       (N9). Emite cada uno solo si T00 dice que su fila existe. Si no, no lo
       emitas y deja un caso `it.skip` con su nombre y el motivo.
    4. `sugerencia` (G12): guarda lo que devuelve la **misma** llamada a
       `elegirProfesional` que marca al `sugerido` (no la llames dos veces).
       `motivo` = el suyo; `origen` = `pedido.origenPreferido` solo si el
       motivo es `"habitual"`, y `null` en cualquier otro caso. Sin sugerido,
       `sugerencia: null`. `pedido.origenPreferido` es un campo nuevo de la
       entrada (`string | null`): aquí solo se recibe; lo llena T13.
  - **Prueba**: una entrada fija (dos doctores, dos salas en una sede y una
    en otra, un tipo con equipamiento; y, si T00 dice que N3 y N4 existen,
    una fecha suelta de un doctor con consultorio fijo, que es también una
    reserva para el otro). Un `it` por código de cada tabla.
    **G12**: (a) dos doctores atienden el tipo, regla «orden», sin habitual
    → `sugerencia` es `{ motivo: "orden", origen: null }`; (b) un solo
    doctor atiende el tipo → `{ motivo: "unico", origen: null }`; (c) con
    `preferidoId` = el segundo doctor y `origenPreferido: "asistio"` → el
    sugerido es el segundo y `sugerencia` es
    `{ motivo: "habitual", origen: "asistio" }`; (d) el mismo
    `origenPreferido` pero el habitual no puede a esa hora → `origen: null`;
    (e) una hora con problema → `sugerencia: null`.
    **R2**: para cada inicio del día de paso en paso, cada doctor `p` y cada
    sala `s`: `opcionesDelInstante({ profesionalId: p, salaId: s })` da
    `p.puede && s.puede` exactamente cuando
    `calcularHuecos({ …entrada, preferidoId: p, soloPreferido: true, salaPedidaId: s })`
    contiene ese inicio.
  - **Hecho cuando**: el archivo de pruebas, verde.

- [x] **T13** · `GET /api/agenda/opciones-de-hora`. *Necesita: T08, T12*
  - **Entrega** · archivos: `src/server/agenda/profesionales/opciones-hora.ts`, `src/app/api/agenda/opciones-de-hora/route.ts` (nuevo), `scripts/lib/profesionales-rutas.mjs`, `tests/unit/agendar-semana-rutas.test.ts` · commit `feat(080): ruta de las opciones de una hora`
  - **Casos con nombre**: `080 M2 opciones-de-hora calcula el impedimento con impedimentoDeCita` · `080 P3 el rol profesional recibe 403` · `080 P5 con la bandera apagada las rutas nuevas son 404`
  - **Qué hacer**
    1. `opcionesDeHora` (con base): lo que dice el último párrafo de
       [plan § 6.3](plan.md#63-opciones-de-una-hora). `origenPreferido`
       sale de `doctorAnterior(…)` (`.origen`, T00 fila N16); si esa
       función todavía devuelve solo el id, pasa `null`. `mensajes`: con
       `contactId` legible, lee `contact.channel` y
       `contact.sinRecordatorios` (`scoped`), llama a `conversacionRealDe` y
       a `impedimentoDeCita` (`src/server/recordatorios/planificar.ts`, se
       **importa**, no se toca).
    2. La ruta: las cuatro líneas de [plan § 7](plan.md#7-permisos), la
       consulta con el esquema Zod del contrato § 3 (los parámetros vienen
       en la URL: valida un objeto armado desde `searchParams`) y
       `Response.json`. `null` de `opcionesDeHora` → `422 invalid_body`.
    3. `profesionales-rutas.mjs`: `"/api/agenda/opciones-de-hora": "403"`.
  - **Prueba**: los tres casos; más: sin `agenda.agendar` (rol `admin`
    simulado) → `403`; interruptor apagado → `404`; `startUtc` que no es un
    instante → `422`; `contactId` no legible → `mensajes: null`.
  - **Hecho cuando**: gate verde (incluida `tests/unit/profesionales-rutas-rol.test.ts`).

- [x] **T14** · `cargarAgenda` y `armarOcupacion`. *Necesita: T00*
  - **Entrega** · archivos: `src/server/agenda/profesionales/carga.ts`, `src/server/agenda/profesionales/ocupacion-semana.ts` (nuevo), y `motor.ts` solo si T00 fila N2 lo pide · `tests/unit/agendar-semana-ocupacion.test.ts` · commit `feat(080): ocupación anónima de la semana`
  - **Casos con nombre**: `080 V5 armarOcupacion resuelve las ventanas por fecha` · `080 L2 armarOcupacion no lleva ids de citas ni nombres` · `080 L2 solo salen los recursos visibles`
  - **Qué hacer**
    1. `carga.ts`: parte `cargarEntrada` en `cargarAgenda` + el tipo
       ([plan § 6.4](plan.md#64-ocupación-de-la-semana)). **Sin cambiar** lo
       que `cargarEntrada` devuelve.
    2. Si N2 dice que la función de tramos exige el tipo: acepta
       `servicioId: string | null` (`null` = no filtrar por tipo). Con un
       id, se comporta exactamente como antes.
    3. `armarOcupacion`: lo que dice plan § 6.4. Tipo `OcupacionSemana`: el
       del [contrato § 2](contracts/agendar-desde-la-semana.md#2-get-apiagendaocupacion-nueva).
       Recibe también `sedes: "todas" | string[]` y deja fuera las ventanas
       de una sede que el actor no ve.
  - **Prueba**: los tres casos. Para «solo visibles»: un doctor que no está
    en `profesionalIds` no sale ni como llave vacía; y de un doctor visible
    con ventanas en dos sedes, con `sedes: ["la primera"]`, solo salen las
    de la primera (con `sedes: "todas"`, las dos). Para «no lleva ids»: la entrada de prueba
    tiene citas con `id: "bk_secreto"`; `JSON.stringify(salida)` no contiene
    `bk_secreto`. Para «por fecha»: una franja con `fecha` (fecha suelta de
    la 078, N1) abre una ventana ese día y no los demás, y su `salaId` sale
    en la ventana (N3); el horario semanal sale con `salaId: null`.
  - **Hecho cuando**: gate verde; `pnpm test tests/unit/profesionales-carga.test.ts` verde **sin tocar ese archivo**.

- [x] **T15** · `GET /api/agenda/ocupacion` y `recursos.puedoAgendar`. *Necesita: T08, T14*
  - **Entrega** · archivos: `src/server/agenda/profesionales/ocupacion-semana.ts`, `src/app/api/agenda/ocupacion/route.ts` (nuevo), `src/lib/agenda-profesionales.ts`, `src/server/agenda/profesionales/contexto.ts`, `scripts/lib/profesionales-rutas.mjs`, `tests/unit/agendar-semana-rutas.test.ts`, `tests/unit/profesionales-recursos-calendario.test.ts` · commit `feat(080): ruta de la ocupación de la semana`
  - **Casos con nombre**: `080 L2 la ruta de ocupación responde solo con agenda.agendar y el modo encendido`
  - **Qué hacer**
    1. `ocupacionDeLaSemana`: saca los ids visibles llamando a
       `recursosParaCalendario` (`contexto.ts`); después `cargarAgenda` y
       `armarOcupacion`. Las `sedes` que le pasa son las que
       `recursosParaCalendario` calcula hoy en una constante local
       (`const sedes: "todas" | string[] = …`): sácala a una función
       exportada del mismo archivo, `sedesDelCalendario(actor)`, **sin
       cambiar su resultado**, y úsala en los dos sitios.
    2. La ruta: las cuatro líneas de plan § 7; valida `from`/`to` (contrato
       § 2: formato, orden, 31 días como mucho); cabecera
       `Cache-Control: no-store`.
    3. `RecursosCalendario` gana `puedoAgendar: boolean`; `armarRecursos` lo
       recibe en su entrada y lo copia; `recursosParaCalendario` lo calcula
       con `actor.politica["agenda.agendar"] !== undefined` (y `false` para
       el rol `profesional`).
    4. `profesionales-rutas.mjs`: `"/api/agenda/ocupacion": "403"`.
    5. En `tests/unit/profesionales-recursos-calendario.test.ts`, añade la
       llave a los `toEqual` que comparen `recursos` entero.
  - **Prueba**: el caso con nombre; `422` para cada error de fechas.
  - **Hecho cuando**: gate verde.

- [x] **T16** · La disponibilidad dice el consultorio. *Necesita: T10*
  - **Entrega** · archivos: `src/app/api/calendar/availability/route.ts`, `tests/unit/agendar-semana-rutas.test.ts`, `tests/unit/agendar-semana-cerebro.test.ts` (nuevo) · commit `feat(080): cada hora de la disponibilidad trae su consultorio`
  - **Casos con nombre**: `080 H2 cada hora de la disponibilidad trae sala` · `080 H6 salaId llega al motor como salaPedidaId` · `080 R6 las respuestas del cerebro no ganan llaves`
  - **Qué hacer**
    1. En la rama del modo encendido: lee `salaId` con `leerId(url, "salaId")`.
       Si vino, búscala con `obtenerSala(session.organizationId, salaId)`
       (`src/server/agenda/profesionales/salas.ts`): si no existe o
       `!sala.activa`, **trátala como si no hubiera venido** (contrato § 5:
       «se ignora»; sin este paso, un id inventado llegaría al motor y la
       respuesta saldría sin ninguna hora). Si vale, pásala a
       `huecosProfesional`; en el `map` de `slots`, añade `sala: h.sala`.
    2. No toques la rama del modo apagado.
    3. `agendar-semana-cerebro.test.ts`: importa las rutas
       `src/app/api/bot/availability/route.ts` y
       `src/app/api/bot/bookings/route.ts` con `huecosProfesional` simulado
       devolviendo huecos **con** `sala`, y comprueba que el JSON de la
       respuesta no tiene la llave `sala` ni `salaId` en ningún nivel. Copia
       el arranque de `tests/unit/profesionales-bot-availability.test.ts`.
  - **Hecho cuando**: gate verde; `git diff --stat -- src/app/api/bot docs/openapi.json | wc -l | tr -d ' '` → `0`.

- [x] **T17** · Una cita sin chat la gestiona la sede, que también marca su resultado. *Necesita: T08b*
  - **Entrega** · archivos: `src/app/api/bookings/[id]/route.ts`, `src/app/api/bookings/[id]/opciones/route.ts`, `src/server/agenda/queries.ts`, `tests/unit/agendar-semana-rutas.test.ts`, y **solo el objeto del `vi.mock`** de `tests/unit/profesionales-patch-cita.test.ts`, `profesionales-reasignar.test.ts` y `profesionales-mis-citas.test.ts` (paso 4) · commit `feat(080): quien agenda en la sede gestiona sus citas sin chat y marca su resultado`
  - **Casos con nombre**: `080 P4 PATCH acepta la tercera vía` · `080 P4 puedoGestionar es verdadero en la cita sin chat de mi sede` · `080 P4 el operador no cambia una cita con chat que no lleva` · `080 P10 operador y supervisor marcan el resultado de una cita sin chat de su sede` · `080 P10 con chat el resultado sigue siendo de quien lleva el chat` · `080 P10 admin, la cuenta del doctor y la bandera apagada siguen como hoy`
  - **Qué hacer**
    1. `[id]/route.ts`: localiza la condición de permiso de `cancel`,
       `reschedule` y `reassign` (`grep -n "puedeGestionarCita" "src/app/api/bookings/[id]/route.ts"`).
       Añade la tercera vía con `gestionaCitaSinChat(await sedesDondeAgenda(session), { conversationId, sedeId })`,
       tal como está escrita en
       [plan § 7.3](plan.md#73-marcar-el-resultado-de-una-cita-sin-chat-p10)
       (`sinChatEnSuSede`). Vale para **cuatro** acciones: `cancel`,
       `reschedule`, `reassign` y —decisión del dueño del 30-dic— `status`
       (P10). `send_link`, `retry_link` y `retry_sync` quedan fuera. No
       toques `puedeOperarCita`, ni el `case "status"`, ni
       `markBookingStatus` (`src/server/agenda/service.ts`): lo que pasa al
       marcar es lo de hoy.
    2. `[id]/opciones/route.ts`: la misma tercera vía en `puede`.
    3. `queries.ts`: donde hoy pone
       `puedoGestionar: puedeGestionarCitaEn(gestionables, r.booking.sedeId)`,
       suma `|| gestionaCitaSinChat(dondeAgenda, { conversationId: r.booking.conversationId, sedeId: r.booking.sedeId })`.
       `dondeAgenda` se lee **una vez** por consulta, junto a `gestionables`
       (`grep -n "sedesGestionables" src/server/agenda/queries.ts`: son tres
       sitios, `listBookings`, `getBookingById` y `listBookingsInRange`) y
       viaja hasta ahí por `toListItem`. Añádelo como **último** parámetro
       de `toListItem` (después de `paraProfesional`) con valor por defecto
       `[]`: hay pruebas que la llaman con cinco argumentos por posición
       (`tests/unit/profesionales-telefonos.test.ts`,
       `tests/unit/agenda-titulo.test.ts`) y no deben cambiar. La versión
       para el rol `profesional` (`citaParaElRol`) sigue en `false`.
    4. **Los mocks de la 075** (regla 15, [plan § 7.2](plan.md#72-el-texto-del-403-al-cambiar-una-cita)).
       Tres pruebas sustituyen los módulos de acceso por un objeto que no
       tiene las funciones nuevas. Añádeles **solo** estas llaves, con su
       valor neutro (dejan la tercera vía apagada en esas pruebas); no
       toques ningún `it` ni ninguna afirmación:
       - `tests/unit/profesionales-patch-cita.test.ts`, en
         `vi.mock("@/server/agenda/acceso", …)`: `gestionaCitaSinChat: () => false`.
       - `tests/unit/profesionales-reasignar.test.ts`: en
         `vi.mock("@/server/agenda/acceso", …)`, `gestionaCitaSinChat: () => false`;
         en `vi.mock("@/server/agenda/profesionales/acceso", …)`,
         `sedesDondeAgenda: async () => []`.
       - `tests/unit/profesionales-mis-citas.test.ts`: en
         `vi.mock("@/server/agenda/acceso", …)`, `gestionaCitaSinChat: () => false`;
         en `vi.mock("@/server/agenda/profesionales/acceso", …)`, junto a
         `perfilDelActor`, `sedesDondeAgenda: async () => []`.
       En la ruta, calcula la tercera vía **solo** cuando las dos primeras
       dieron falso (así las pruebas que cuentan las llamadas no cambian).
  - **Prueba**: los seis casos; más: bandera apagada → la tercera vía no
    existe. `080 P4 el operador no cambia…`: operador con `agenda.agendar`,
    cita **con** conversación en su sede, sin llevar el chat → `403` para
    `cancel`, `reschedule` y `reassign`, y `cancelBooking` no se llama.
    En los tres de **P10**, `puedeOperarCita` simulada en `false` (nadie
    lleva el chat) y `markBookingStatus` simulada, para ver si se llama y
    con qué:
    - `080 P10 operador y supervisor marcan…`: cita sin conversación en
      Poblado; con la política del operador y con la del supervisor (las
      dos del catálogo, `politicaDelRol`) y `sedesDondeAgenda` → `["sede_poblado"]`:
      `status: "realizada"` → `200` y `markBookingStatus` recibe
      `{ organizationId, bookingId, status: "realizada" }`; `status: "no_show"`
      → `200`. Con `sedesDondeAgenda` → `"todas"` (propietario) → `200`.
      La misma cita en Laureles → `403` y no se llama. Una cita sin sede
      (`sede: null`) → `403` para la lista y `200` para `"todas"`.
    - `080 P10 con chat…`: la misma cita **con** `conversationId`, en su
      sede: operador, supervisor y propietario → `403` los tres y
      `markBookingStatus` no se llama (gestionar la sede no abre el
      resultado de una cita con chat).
    - `080 P10 admin, la cuenta del doctor y la bandera apagada…`: cita sin
      conversación en Poblado. (a) política del `admin` (sin
      `agenda.agendar`; usa la función real `sedesDondeAgenda`, que le da
      `[]`) → `403`; (b) rol `profesional` que **no** es el doctor de la
      cita → `403`, y que **sí** lo es → `200` (la vía de la 075, intacta);
      (c) bandera apagada y política del operador → `403`, y
      `sedesDondeAgenda` no se llega a llamar.
  - **Hecho cuando**: gate verde;
    `pnpm test tests/unit/profesionales-patch-cita.test.ts tests/unit/profesionales-reasignar.test.ts tests/unit/profesionales-mis-citas.test.ts`
    verde; `git diff HEAD~1 -- tests/unit/profesionales-patch-cita.test.ts tests/unit/profesionales-reasignar.test.ts tests/unit/profesionales-mis-citas.test.ts | grep -c '^[-+] .*\(it(\|expect(\)'`
    → `0` (no se tocó ningún caso).

- [x] **T17b** · El `403` dice qué hacer. *Necesita: T17*
  - **Entrega** · archivos: `src/lib/agenda-profesionales.ts`, `src/app/api/bookings/[id]/route.ts`, `tests/unit/agendar-semana-capacidad.test.ts`, `tests/unit/agendar-semana-rutas.test.ts` · commit `feat(080): el 403 de una cita dice quién la puede cambiar`
  - **Casos con nombre**: `080 P9 textoSinPermiso elige el texto de cada caso` · `080 P9 sin agenda.agendar o con la bandera apagada el texto es el de hoy` · `080 P9 PATCH responde 403 con el texto de su caso`
  - **Qué hacer**
    1. `src/lib/agenda-profesionales.ts`: las cuatro constantes y la función
       pura `textoSinPermiso` de
       [plan § 7.2](plan.md#72-el-texto-del-403-al-cambiar-una-cita). Los
       tres textos nuevos, **copiados** de [e2e.md § 5](e2e.md#5-textos-de-pantalla)
       (no los reescribas: los guiones comparan la cadena entera).
       `SIN_LA_CONVERSACION` se **muda** desde la ruta sin cambiar una
       letra (`grep -n "SIN_LA_CONVERSACION" -A 3 "src/app/api/bookings/[id]/route.ts"`).
    2. `[id]/route.ts`: `sinPermiso` pasa a ser el de plan § 7.2 (lee la
       cita, `404` si no la lee, `403` con `textoSinPermiso(…)`). Ningún
       código de estado cambia; `GET /api/bookings/{id}/opciones` no se
       toca.
    3. No toques `src/components/bookings/booking-drawer.tsx`: ya pinta el
       mensaje del servidor en su alerta.
  - **Prueba**: `textoSinPermiso` — un `it.each` con las cinco filas de la
    tabla de plan § 7.2 (más: `action: "send_link"` con
    `agendaDesdeCitas: true` → el de hoy). Ruta — operador con
    `agenda.agendar` y la bandera encendida: (a) cita con chat que no lleva,
    `cancel` → `403` y `error.message === SIN_EL_CHAT`; (b) cita sin chat de
    otra sede, `reschedule` → `DE_OTRA_SEDE`; (c) cita sin chat de **otra**
    sede, `status` → `RESULTADO_DE_OTRA_SEDE` (en la suya ya no hay `403`:
    P10, T17); (c2) cita **con** chat que no lleva, `status` →
    `SIN_LA_CONVERSACION` (el de hoy, que ahí es verdad: plan § 7.2); (d) la
    misma (a) con una política sin
    `agenda.agendar` → `SIN_LA_CONVERSACION`; (e) la misma (a) con la
    bandera apagada → `SIN_LA_CONVERSACION`; (f) una cita que no lee →
    `404`.
  - **Hecho cuando**: gate verde;
    `pnpm test tests/unit/profesionales-patch-cita.test.ts` verde **sin
    tocarlo en esta tarea**;
    `git diff --stat HEAD~1 -- src/components/bookings/booking-drawer.tsx | wc -l | tr -d ' '` → `0`.

- [x] **T18** · Unir las citas al chat cuando aparece. *Necesita: T11*
  - **Entrega** · archivos: `src/server/agenda/unir-chat.ts`, `src/server/inbox/ingest.ts`, `tests/unit/agendar-semana-unir-chat.test.ts` · commit `feat(080): las citas sin chat se unen a la conversación cuando se crea`
  - **Casos con nombre**: `080 M4 getOrCreateConversation une las citas solo cuando crea la conversación` · `080 M4 una cita unida antes de la hora del recordatorio se envía` · `080 M4 un recordatorio ya omitido no se recupera` · `080 R8 un fallo al unir no se propaga`
  - **Qué hacer**
    1. `unirCitasSinChat` (firma y condiciones en
       [plan § 6.5](plan.md#65-unir-la-cita-al-chat)): un `update(booking)`
       `scoped`, dentro de `try/catch`; en el `catch`, `console.error` con un
       prefijo `[agenda]` y sin datos de la persona, y devuelve `0`.
    2. `ingest.ts`, `getOrCreateConversation`: el cambio literal de plan
       § 6.5. Importa `agendaEnabled` de `@/server/agenda/flag`.
  - **Prueba**: (a) con el `insert` simulado devolviendo una fila, se llama a
    `unirCitasSinChat` una vez; devolviendo vacío (la conversación ya
    existía), ninguna; (b) con `unirCitasSinChat` simulada lanzando… no puede
    lanzar: prueba la función real con `getDb` simulado que lanza → devuelve
    `0`; (c) los dos casos de recordatorios, sobre la función pura
    `planificarRecordatorios` (`src/server/recordatorios/planificar.ts`):
    una cita con `conversationId` puesto y un recordatorio cuya hora ya
    llegó y sin envío previo → decisión `enviar`; la misma con un envío
    previo en estado `omitido` → ninguna decisión.
  - **Hecho cuando**: gate verde; `git diff --stat -- src/server/recordatorios | wc -l | tr -d ' '` → `0`.

- [x] **T19** · Guion de API: `permisos`, `sala`, `gestion`, `apagado`. *Necesita: T08b, T11, T17b*
  - **Entrega** · archivo: `scripts/e2e-agendar-semana.mjs` (nuevo) · prueba: lo corre la Q03 · commit `test(080): guion de API, permisos y consultorio pedido`
  - **Qué hacer**
    1. Arnés: copia la estructura de `scripts/e2e-profesionales-gestion.mjs`
       (cabecera, `import`, `main()` con `secciones`). Secciones, en este
       orden: `permisos`, `sala`, `opciones`, `ocupacion`, `mensajes`,
       `gestion`, `hueco`, `apagado`; las de T20, con `omitir(…)`.
    2. Preparación y ayudantes: como en T07 (pasos 2 y 3), más `opciones`,
       `ocupacion`, `fechaSuelta`, `quitarFechaSuelta` y
       `encenderRecordatorios` / `apagarRecordatorios`
       ([e2e.md § 2](e2e.md#2-entorno-y-bibliotecas)). La cuenta `ruiz080`
       se crea con `cuentaDeEquipo("ruiz080@prueba.test", "profesional", [])`
       y se vincula con
       `PATCH /api/agenda/profesionales/{id de Ruiz} { memberId }`, en un
       `try` cuyo `finally` la suelta (`{ memberId: null }`): si queda
       vinculada, el guion de pantallas de la 075 parte de doctores «Sin
       cuenta» y lo nota.
    3. Las filas de las cuatro secciones de
       [e2e.md § 4.1](e2e.md#41-scriptse2e-agendar-semanamjs--api), con esas
       etiquetas exactas. Los tres textos nuevos del `403` de `gestion`
       (`P9 …`) y el de hoy (`SIN_LA_CONVERSACION`, fila `P10 el resultado
       de una cita con chat…`) se declaran como constantes al principio del
       guion, copiadas de [e2e.md § 5](e2e.md#5-textos-de-pantalla), y se
       comparan con `===` contra `error.message` (no con `includes`).
    4. `gestion` marca el resultado de `A2` y de `Z2` (filas `P10 …`). Una
       cita `realizada` sigue ocupando su hora y `limpiarEstado()` no la
       cancela: el `finally` de la sección hace
       un `UPDATE booking SET status = 'cancelada' WHERE id IN (…)` con
       la función `sql` de la biblioteca y esos dos ids (modelo: el `finally` de la sección que marca
       «realizada» en `scripts/e2e-profesionales-cerebro.mjs`,
       `grep -n "sigue ocupando" -A 3 scripts/e2e-profesionales-cerebro.mjs`).
       Respeta el orden de las filas de e2e.md: la de la cuenta del doctor
       usa `A2` **antes** de que el operador la marque.
  - **Hecho cuando**: `node --check scripts/e2e-agendar-semana.mjs` sale 0.

- [x] **T20** · Guion de API: `opciones`, `ocupacion`, `mensajes`, `hueco`. *Necesita: T13, T15, T16, T18, T19*
  - **Entrega** · archivo: `scripts/e2e-agendar-semana.mjs` · prueba: lo corre la Q03 · commit `test(080): guion de API, opciones, ocupación y mensajes`
  - **Qué hacer**: las filas de esas cuatro secciones de e2e.md § 4.1. Quita
    sus `omitir`. Las filas que T00 marcó como «se quitan» no se escriben (y
    ya no están en e2e.md).
  - **Hecho cuando**: `node --check` sale 0 y `grep -c "omitir(" scripts/e2e-agendar-semana.mjs` → `0`.

- [x] **Q03** · El servidor de la fase 2. *Necesita: T08–T20 (con T08b y T17b)*
  1. `git status --short` → vacío.
  2. `pnpm typecheck && pnpm lint && pnpm test > scratch/q03-test.log 2>&1; echo "exit=$?"` → `exit=0`.
     Con las banderas: `AGENDA=on PROFESIONALES=on pnpm test > scratch/q03-test-on.log 2>&1; echo "exit=$?"` → `exit=0`.
  3. `git diff --stat $(cat scratch/base-080.txt)..HEAD -- drizzle src/lib/db/schema.ts src/app/api/bot docs/openapi.json src/server/recordatorios src/server/inbox/acceso-tramos.ts src/server/events/visibilidad.ts src/components/bookings/booking-drawer.tsx | wc -l | tr -d ' '` → `0`.
     Las pruebas de la 075 sobre leer y cambiar citas, por nombre:
     `pnpm test tests/unit/profesionales-lectura.test.ts tests/unit/profesionales-patch-cita.test.ts tests/unit/profesionales-reasignar.test.ts tests/unit/profesionales-mis-citas.test.ts > scratch/q03-075.log 2>&1; echo "exit=$?"` → `exit=0`.
  4. `sh scratch/base-075.sh` → base nueva. `sh scratch/app-075.sh scratch/app-q03.log` → `health=200`.
  5. `sh scratch/correr-075.sh e2e-agendar-semana q03` →
     `q03 corrida 1 exit=0 fallos=0` y `q03 corrida 2 exit=0 fallos=0`.
  6. `grep -c "  SKIP" scratch/q03-1.log` → `0`.
  7. Cada etiqueta de e2e.md § 4.1 está en el log:
     `awk '/^### 4.1/,/^### 4.2/' specs/080-agendar-desde-la-semana/e2e.md | grep -o '^| `[A-Z]*[0-9]* [^`]*`' | sed 's/^| `//; s/`$//' | while read -r e; do grep -qF "  OK  $e" scratch/q03-1.log || echo "FALTA $e"; done`
     → no imprime nada. Y lo que decidió el dueño el 30-dic, por nombre:
     `for e in "P7 el operador lee con nombre la cita de su sede de una persona que no ve" "P8 leer la cita no le abre el contacto" "P9 el 403 de una cita con chat dice que tome el chat o se lo pida a un supervisor" "P4 el supervisor de la sede sí cancela la cita con chat que no lleva" "P10 el operador marca Realizada en una cita sin chat de su sede" "P10 el resultado de una cita con chat sigue siendo de quien lleva el chat"; do grep -qF "  OK  $e" scratch/q03-1.log && echo ok || echo "FALTA $e"; done`
     → seis `ok`. (La segunda corrida en `fallos=0` del paso 5 prueba
     además que el `finally` de `gestion` canceló las citas que marcó: una
     cita `realizada` que siguiera ocupando su hora haría fallar la segunda.)
  8. El cerebro no se entera (sobre base nueva, como en la línea base):
     `sh scratch/parar-075.sh; sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q03-cerebro.log; sh scratch/correr-075.sh e2e-profesionales-cerebro q03-cerebro`
     → `0`, `health=200` y las dos corridas con el mismo número de fallos
     que `wc -l < scratch/q01-profesionales-cerebro.fallos`.
  9. La tabla de rutas del rol Profesional sigue completa con las dos rutas
     nuevas (la lee `e2e-profesionales-cuenta.mjs`, fila `P1 todas las rutas
     GET cerradas al rol responden 403`):
     `sh scratch/parar-075.sh; sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q03-cuenta.log; sh scratch/correr-075.sh e2e-profesionales-cuenta q03-cuenta`
     → las dos corridas con el mismo número de fallos que
     `wc -l < scratch/q01-profesionales-cuenta.fallos`.
  10. `sh scratch/parar-075.sh` → `0`.

### Cliente

- [x] **T21** · Reglas puras de sombras y franjas. *Necesita: Q03*
  - **Entrega** · archivos: `src/lib/time/semana-recursos.ts`, `src/lib/time/rejilla-recursos.ts` (solo `export` delante de `function fueraDe`), `tests/unit/agendar-semana-franjas.test.ts` · commit `feat(080): sombras y franjas libres del foco`
  - **Casos con nombre**: `080 V5 sombrasDelFoco es lo que queda fuera de las ventanas` · `080 V5 resumenDelDia dice No atiende, Sin espacio, libres y citas` · `080 L1 franjasLibres de un doctor: horario menos ocupado y con sala libre` · `080 L1 franjasLibres de un consultorio exige un doctor libre` · `080 L1 no hay franjas antes de desdeUtc ni más cortas que el paso` · `080 L1 un consultorio fijado a otro doctor no cuenta` · `080 L3 toda hora del motor cae dentro de una franja de su doctor y de su consultorio` · `080 L4 bajarAlPaso baja al múltiplo del paso`
  - **Qué hacer**
    1. Añade `OcupacionSemana` (tipo del contrato § 2; aquí se **redeclara**
       para no importar de `@/server` en una biblioteca de cliente, y un caso
       de prueba comprueba con `satisfies` que una salida de `armarOcupacion`
       cabe en él), `ventanasDelFoco`, `sombrasDelFoco`, `franjasLibres`,
       `textoDeTiempo`, `resumenDelDia`, `bajarAlPaso`. **No** hay función
       para dibujar «Ocupado»: desde la decisión del dueño del 30-dic el
       operador lee las citas de sus sedes, y lo ocupado que no es una cita
       en pantalla simplemente no es franja libre (spec L2).
    2. Las reglas exactas: [plan § 8.1](plan.md#81-srclibtimesemana-recursosts-pura).
       Los instantes UTC se pasan a minutos del día con `wallClock` de
       `src/lib/time/calendar.ts`; un tramo que cruza la medianoche se
       recorta al día.
    3. Escribe una función interna `restar(bandas, ocupadas)` y otra
       `cruzar(a, b)` sobre `Banda[]` ordenadas; pruébalas aparte (casos
       libres).
  - **Prueba**: los ocho casos. En `080 L1 franjasLibres de un doctor…`,
    añade esta afirmación (es L2): un tramo ocupado de la ocupación que
    **no** corresponde a ninguna cita de la lista no queda dentro de ninguna
    franja. **L3**: con la entrada del motor de
    `tests/unit/profesionales-motor.test.ts`, calcula `calcularHuecos` para
    un tipo, arma la ocupación con `armarOcupacion` y comprueba que cada
    hueco `[inicio, fin]` está dentro de una banda de
    `franjasLibres({ foco: su doctor })` y de una de
    `franjasLibres({ foco: su sala })`.
  - **Hecho cuando**: el archivo de pruebas, verde; `pnpm test tests/unit/profesionales-rejilla.test.ts` verde sin tocarlo.

- [x] **T22** · `SemanaRecursos`: sombras, franjas, cabeceras, fantasma y clics. *Necesita: T21*
  - **Entrega** · archivos: `src/components/bookings/semana-recursos.tsx`, `src/components/bookings/bookings-client.tsx` · prueba: `pnpm typecheck && pnpm lint` · commit `feat(080): horas libres del foco en la semana`
  - **Qué hacer**
    1. `BookingsClient`: estado `ocupacion: OcupacionSemana | null` y
       `fallaOcupacion: boolean`. Se pide
       `GET /api/agenda/ocupacion?from=&to=` (el rango de `visibleRange`)
       cuando `view === "semana" && recursos?.puedoAgendar`, al cambiar el
       rango y cuando llega `booking.updated` (mismo sitio donde hoy se
       recargan las citas: `grep -n "useEvents" -A 12 src/components/bookings/bookings-client.tsx`).
       La respuesta se valida con Zod; si no valida o falla, `ocupacion = null`
       y `fallaOcupacion = true`, y bajo la franja de contexto sale
       «No se pudieron calcular las horas libres.» con «Reintentar».
    2. `SemanaRecursos`, con `foco` y `ocupacion`:
       - sombras: `sombrasDelFoco(…)` en vez de `offHoursBands`;
       - cabecera: `resumenDelDia(…)`;
       - franjas: un `<button data-libre="<dia>|<HH:mm>|<HH:mm>">` por banda
         de `franjasLibres(…)`, con el texto y el `aria-label` de
         [e2e.md § 5](e2e.md#rejilla), detrás de las citas (`z-index` menor).
         Clic: `onAgendar(dia, bajarAlPaso(minutoDelClic, pasoMinutos))`;
         con teclado, el inicio de la banda.
       Lo ocupado que no es una cita de la pantalla **no se dibuja**: queda
       como espacio sin franja (spec L2). No existe ningún `[data-ocupado]`.
    3. Sin foco: clic en un espacio vacío de la columna →
       `onAgendar(dia, bajarAlPaso(minuto, pasoMinutos ?? 30))`.
    4. `fantasma`: `<div data-fantasma data-valido="true|false">` con título
       y detalle, sin capturar clics (`pointer-events-none`).
    5. `huecos`: cada uno, `<button data-hueco={startUtc}>` con su etiqueta;
       el resaltado, con `huecoResaltado`.
    6. La franja de contexto usa `minutosLibres` (suma de las franjas de la
       semana) cuando hay ocupación.
  - **Hecho cuando**: `pnpm typecheck && pnpm lint` verdes; el `grep` de colores de T03 → `0`;
    `grep -rn "ocupadoAnonimo\|data-ocupado" src | wc -l | tr -d ' '` → `0`.

- [x] **T23** [P] · Reglas puras del panel. *Necesita: Q03*
  - **Entrega** · archivos: `src/lib/agendar-semana.ts` (nuevo), `tests/unit/agendar-semana-panel.test.ts` · commit `feat(080): textos y reglas del panel Agendar cita`
  - **Casos con nombre**: `080 G2 no se busca con menos de dos caracteres` · `080 G3 un teléfono válido son de 7 a 15 dígitos` · `080 G4 horasDelDia va de paso en paso dentro del horario` · `080 G4 diasParaAgendar quita los pasados y los que pasan de hastaDia` · `080 G5 textoDelMotivoProfesional de cada código` · `080 G6 textoDelMotivoSala de cada código` · `080 G7 textoDelProblema de cada código` · `080 G8 cuerpoDeAgendar manda persona, hora, tipo, doctor y consultorio` · `080 G10 consultaDeOpciones cambia cuando cambia cualquier campo` · `080 G11 textoDelDetalleDelTipo dice precio y sesiones, una sola parte o nada` · `080 G12 textoDeLaSugerencia solo habla cuando el elegido es el sugerido` · `080 M2 avisoDeMensajes de cada impedimento y nada sin impedimento` · `080 R4 ningún texto nuevo promete un mensaje` · `080 X5 los textos usan el vocabulario que reciben`
  - **Qué hacer**
    1. Las funciones de [plan § 8.2](plan.md#82-srclibagendar-semanats-pura)
       (menos `huecosDeLaLista` y `textoSinHuecos`, que son de T28), más
       `consultaDePersonas(texto): string | null` (recorta; `null` con menos
       de 2 caracteres), `telefonoLimpio(texto): string` (quita espacios,
       `+`, guiones y paréntesis) y `telefonoValido(texto): boolean`
       (`/^\d{7,15}$/` sobre `telefonoLimpio(texto)`). Ojo: `createSchema`
       de `src/app/api/contacts/route.ts` exige esa misma expresión pero
       **solo recorta los extremos**; por eso el panel manda siempre
       `telefonoLimpio(texto)`, nunca lo tecleado.
    2. `EstadoDelPanel`:
       `{ contactId: string | null; dia: string; hora: string; servicioId: string | null; profesionalId: string | null; salaId: string | null }`.
    3. `cuerpoDeAgendar`: `{ kind: "session", contactId, startUtc, servicioId, profesionalId, salaId }`
       con `startUtc` = `blockStartUtc(dia, hora, timezone)` de
       `src/lib/time/calendar.ts`; `null` si falta persona, tipo, doctor o
       consultorio, o si la hora no se puede convertir.
    4. Los textos, de [e2e.md § 5](e2e.md#panel), palabra por palabra.
    5. `textoDelDetalleDelTipo(tipo, moneda)` (G11): las reglas de plan
       § 8.2. El dinero, con `formatMoneyCents` de `src/lib/money.ts`
       (recibe **centavos**; devuelve `null` sin precio). No escribas otro
       formateador. Si T00 (fila N15) anotó que la 079 exporta una función
       para esa línea, impórtala y no escribas esta.
    6. `textoDeLaSugerencia(opciones, elegidoId)` (G12): las reglas de plan
       § 8.2. La frase la da `textoDelMotivo` de la 079
       (`src/lib/agenda-profesionales.ts`, T00 fila N16): se **llama**, no
       se copian sus frases. No la confundas con `textoDelMotivoProfesional`
       (regla 15). Si N16 no existe, no escribas esta función y deja su
       caso como `it.skip` con el motivo.
  - **Prueba**: los catorce casos. **G11**: (a) `{ precioCentavos: 180000000, sesiones: 2 }`
    → empieza por «Precio: », contiene `formatMoneyCents(180000000, moneda)`
    y termina en « · 2 sesiones» (compara con lo que devuelve
    `formatMoneyCents`, no con una cifra escrita a mano: el formato depende
    de la moneda); (b) solo precio → «Precio: …» sin « · »; (c) solo
    `sesiones: 3` → «3 sesiones»; (d) los dos `null`, los dos `undefined` o
    el objeto vacío → `null`. **G12**: con una respuesta de opciones donde
    Ruiz es la sugerida y `sugerencia = { motivo: "orden", origen: null }`:
    (a) elegida Ruiz → lo mismo que
    `textoDelMotivo({ motivo: "orden", profesional: { nombre: "Dra. Ruiz" } }, null)`
    y no es `null`; (b) elegido Gómez → `null`; (c) `sugerencia: null` →
    `null`; (d) nadie con `sugerido: true` → `null`; (e) un motivo que no
    existe (`"otro"`) → `null`; (f) `{ motivo: "habitual", origen: "asistio" }`
    → contiene «le atendió la última vez». **R4**: recorre la salida de todas las
    funciones de texto con todos sus códigos y comprueba que ninguna cumple
    `/le (va a |van a )?llegar|se le (envía|enviará)|recibirá/i` salvo las
    que contienen «no le van a llegar».
  - **Hecho cuando**: el archivo de pruebas, verde.

- [x] **T24** · `AgendarPanel`: la persona. *Necesita: T23*
  - **Entrega** · archivo: `src/components/bookings/agendar-panel.tsx` (nuevo) · prueba: `pnpm typecheck && pnpm lint` · commit `feat(080): panel Agendar cita, buscar o crear a la persona`
  - **Qué hacer**
    1. Lee `src/components/inbox/agendar-hilo.tsx` entero: de ahí sale el
       patrón del `<dialog>`, de los estados de carga y de cómo se muestran
       los errores. No lo modifiques.
    2. El `<dialog aria-label="Agendar cita" data-panel="agendar">` y su modo
       (`show()` / `showModal()`) según
       [plan § 8.3](plan.md#83-componentes). Props:
       `{ abierto, borrador, onBorrador, recursos, ocupacion, timezone, weeklyHours, dias, hoy, moneda, desdeHuecos, onVolverAHuecos, onCerrar, onAgendada }`
       (`moneda: string`, la del negocio: la usa T25 para la línea de precio).
       El estado del formulario (`EstadoDelPanel` más la persona elegida
       `{ id, nombre }`) vive en el padre (`borrador`), para que la rejilla
       pinte el fantasma.
    3. «Persona»: `<Input>` con su `<Label>`; con
       `consultaDePersonas(texto) !== null` y 250 ms sin teclear,
       `GET /api/contacts?q=`; la lista (`{ contacts: [...] }`, validada con
       Zod: de cada uno solo `id`, `name` y `phone`, que puede ser `null`)
       sale debajo como botones; al elegir, se muestra el nombre con
       «Cambiar». Cada búsqueda aborta la anterior (`AbortController`).
    4. Debajo de la lista, siempre que haya texto: «Crear a “{texto}”» →
       campos «Nombre» (con el texto) y «Teléfono con indicativo», botón
       «Crear y elegir» (deshabilitado si `!telefonoValido`).
       `POST /api/contacts { name, phone: telefonoLimpio(texto) }`:
       - `201` → persona elegida (`{ contact: { id, name, phone }, lead }`);
       - `409` con `error.code === "duplicate"` →
         `GET /api/contacts?q=<los últimos 10 dígitos del teléfono limpio>`
         (todos, si tiene menos de 10). La respuesta es `{ contacts: [...] }`;
         con tres dígitos o más busca dentro del teléfono, solo entre los
         contactos que el actor ve, y **no** lista los archivados. Se busca
         por los últimos 10 y no por el número entero porque el servidor
         guarda los de México sin el `1` que va tras el `52`
         (`normalizeMx`). Si sale **uno solo** cuyo `phone` termina en esos
         dígitos, se elige; si no, el texto de «otra sede» de e2e.md § 5;
       - otro error → su `error.message` bajo el campo.
    5. Todo `fetch` trata como fallo una respuesta que no valida.
  - **Hecho cuando**: `pnpm typecheck && pnpm lint` verdes.

- [x] **T25** · `AgendarPanel`: cuándo, tipo, doctor, consultorio y guardar. *Necesita: T24*
  - **Entrega** · archivo: `src/components/bookings/agendar-panel.tsx` · prueba: `pnpm typecheck && pnpm lint` · commit `feat(080): panel Agendar cita, opciones con motivo y guardar`
  - **Qué hacer**
    1. «Día»: `<select>` con `diasParaAgendar(…)`; «Hora»: `<select>` con
       `horasDelDia(…)` (el paso, de `ocupacion.pasoMinutos`).
    2. Tipo: `GET /api/agenda/servicios` al abrir (responde
       `{ servicios: [...] }`, solo los activos; Zod: `id`, `nombre`,
       `duracionMinutos`, `predeterminado`, y —para G11—
       `precioCentavos: z.number().nullish()` y
       `sesiones: z.number().nullish()`: Zod descarta lo que el esquema no
       nombra, y sin esas dos líneas el precio nunca saldría); `<select>` con
       «{nombre} · {n} min» — es lo que ya devuelve `textoServicioDeLista`
       de `src/lib/agenda-profesionales.ts`: úsala—; elegido el
       `predeterminado` si el borrador no trae uno. Debajo, la línea del
       tipo (G11): `textoDelDetalleDelTipo(tipoElegido, moneda)` en un
       `<p data-detalle-tipo className="text-sm text-text-2">`; si devuelve
       `null`, el `<p>` **no se dibuja** (ni vacío). Y debajo, «Termina a
       las {hora}.» con `hora.termina` de las opciones.
    3. Opciones: cada vez que cambia `consultaDeOpciones(borrador, timezone)`
       y no es `null`, `GET /api/agenda/opciones-de-hora?…` (Zod con los
       tipos del contrato § 3; aborta la anterior).
    4. Dos `role="radiogroup"` (nombre: la palabra del vocabulario). Cada
       opción: `role="radio"`, `aria-checked`, `aria-disabled={!puede}`, el
       motivo (`textoDelMotivo…`) en un `<span id>` enlazado con
       `aria-describedby`, y la marca «Sugerencia» / «Libre». Flechas arriba
       y abajo: a la siguiente con `puede`. Una sola opción es tabulable
       (`tabIndex` 0 la marcada, −1 las demás). El doctor que no atiende
       el tipo **sigue en la lista**, deshabilitado y con su motivo (G5):
       no lo filtres.
    4b. Debajo del grupo de doctores, la línea de por qué se sugiere (G12):
       `textoDeLaSugerencia(opciones, borrador.profesionalId)` en un
       `<p data-motivo-sugerencia className="text-sm text-text-2">`; `null`
       → no se dibuja. El esquema Zod de las opciones declara
       `sugerencia: z.object({ motivo: z.string(), origen: z.string().nullable() }).nullable()`.
    5. Preselección tras cada respuesta: si el doctor del borrador ya no
       `puede` (o no hay), el `sugerido`; si la sala del borrador ya no
       `puede` (o no hay), la `sugerida`. Si el borrador venía con doctor o
       sala fijados por el foco y no pueden, **no** se cambian: se muestra
       su motivo.
    6. Problema de la hora: `<p role="alert">` con `textoDelProblema(…)`.
       Mensajes: `<p role="status">` con `avisoDeMensajes(…)` (para una
       persona recién creada, `sin_conversacion` sin esperar). Siempre, la
       línea de M1.
    7. «Agendar cita»: deshabilitado si `cuerpoDeAgendar(…) === null`, hay
       problema, el doctor o la sala elegidos no `puede`, o está guardando.
       `POST /api/bookings` con ese cuerpo:
       - `201` → `onAgendada({ bookingId, texto: textoDeCitaAgendada(…) })`;
       - `409` → alerta con `error.message` y se vuelven a pedir opciones (y
         el padre vuelve a pedir la ocupación);
       - `403`, `404`, `422` → alerta con el texto de
         [plan § 10](plan.md#10-casos-de-error).
    8. Falla la lectura de opciones: «No se pudieron leer las opciones.» +
       «Reintentar».
  - **Hecho cuando**: `pnpm typecheck && pnpm lint` verdes; el `grep` de colores → `0`.

- [x] **T26** · Abrir, cerrar, fantasma y aviso. *Necesita: T22, T25*
  - **Entrega** · archivos: `src/components/bookings/bookings-client.tsx`, `src/app/(app)/bookings/page.tsx` · prueba: gate · commit `feat(080): agendar desde la semana, de punta a punta`
  - **Qué hacer**
    1. Estado `lateral: "riel" | "panel" | "huecos"` y `borrador`.
    1b. La moneda del negocio (G11). En `src/app/(app)/bookings/page.tsx`:
       `const { currency } = await getBranding(session.organizationId);`
       (`import { getBranding } from "@/server/branding"`; así lo hacen ya
       `src/app/(app)/layout.tsx` y `src/app/(app)/results/page.tsx`) y
       `<BookingsClient … moneda={currency} />`. `BookingsClient` gana la
       prop `moneda: string` (obligatoria: solo esta página lo monta) y se
       la pasa tal cual a `AgendarPanel`. No escribas una moneda por
       defecto en el cliente. Nada más de la página cambia.
    2. `onAgendar(dia, minuto)` de `SemanaRecursos`:
       - si `recursos.puedoAgendar` es falso, nada;
       - si el instante ya pasó (comparado con `ocupacion.desdeUtc`; sin
         ocupación, con `nowMinutes` y `today`): `setNotice("Esa hora ya pasó. Elige una desde ahora.")`
         y no abre;
       - si no: guarda `document.activeElement`, arma el borrador (día,
         hora, y el doctor o la sala del foco) y `lateral = "panel"`.
       Con el panel abierto, tocar otra franja solo cambia día y hora.
    3. El `fantasma` que recibe `SemanaRecursos` sale del borrador y de la
       última respuesta de opciones (el panel se la pasa al padre con
       `onBorrador`): `valido` = no hay problema y lo elegido `puede`.
    4. Elegir un doctor en el panel: si el foco no es una sala,
       `setFoco({ tipo: "profesional", id })`.
    5. `onAgendada`: cierra el panel, recarga citas y ocupación,
       `setNotice(texto)` y guarda el id para el botón «Ver cita». Ese botón
       busca la cita por id entre las ya recargadas y llama a `select(b)`
       (el mismo que un clic en la cita; recibe la cita entera, no el id);
       mientras la cita no haya llegado, el botón está deshabilitado. El
       `<p>` del aviso —hoy `<p className="text-sm text-text-2">{notice}</p>`,
       sin rol— pasa a llevar `role="status"`.
    6. Cerrar (botón o Esc): `lateral = "riel"`, borra el borrador y
       devuelve el foco del teclado al elemento guardado. El `keydown` de
       T06 no quita el foco de la rejilla en esa misma pulsación.
  - **Hecho cuando**: gate verde.

- [x] **T27** · Guion de pantallas: `franjas` y `panel`. *Necesita: T26*
  - **Entrega** · archivo: `scripts/e2e-agendar-semana-pantallas.mjs` · prueba: lo corre la Q04 · commit `test(080): guion de pantallas, franjas y panel`
  - **Qué hacer**: las filas de esas dos secciones de
    [e2e.md § 4.2](e2e.md#42-scriptse2e-agendar-semana-pantallasmjs--playwright),
    con sus etiquetas exactas. Quita sus `omitir`. Añade al arnés los
    ayudantes `ponerPrecio` y `quitarPrecio` de
    [e2e.md § 2](e2e.md#2-entorno-y-bibliotecas): la sección `panel` pone el
    precio en su preparación y lo quita en un `finally` (si se queda
    puesto, la segunda corrida y los guiones de la 079 parten de otro
    estado). Las filas que T00 marcó como «se quitan» no se escriben.
    `franjas` marca `Z` como realizada (fila `P10 el operador marca
    Realizada desde el detalle…`): su `finally` la cancela por `sql`, igual
    que en T19 (paso 4). La cita `Y` (con chat, miércoles) se agenda en la
    preparación de `franjas` con el propietario.
  - **Hecho cuando**: `node --check` sale 0.

- [x] **Q04** · Hito H2: se agenda desde la semana. *Necesita: T21–T27*
  1. `git status --short` → vacío. Gate:
     `pnpm typecheck && pnpm lint && pnpm test > scratch/q04-test.log 2>&1; echo "exit=$?"` → `exit=0`.
     `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0` (app parada).
  2. `sh scratch/base-075.sh` → base nueva.
     `sh scratch/pantallas-080.sh q04 ver,franjas,panel` → dos líneas con `exit=0 fallos=0`.
  3. `grep -c "  OK  " scratch/q04-1.log` ≥ `50` (14 de `ver`, 12 de `franjas`, 24 de `panel`; menos las filas que T00 quitó por N15 o N16).
     `grep -c "  SKIP" scratch/q04-1.log` → `0` (con `SECCIONES`, las que
     no se piden no se registran: un `SKIP` aquí es una fila sin escribir).
  4. Lo esencial, por nombre:
     `for e in "G8 Agendar cita crea la cita en el consultorio elegido" "M2 con una persona sin chat el panel avisa que no le llegará nada" "G9 si alguien ocupa la hora, el panel lo dice y no crea nada" "P7 el operador ve con nombre la cita de su sede de una persona que no ve" "P10 el operador marca Realizada desde el detalle de una cita sin chat de su sede" "P10 con chat el detalle dice que el resultado es de quien lleva la conversación" "G11 el panel muestra el precio y las sesiones del tipo" "G12 el panel dice por qué se sugiere al doctor"; do grep -qF "  OK  $e" scratch/q04-1.log && echo ok || echo "FALTA $e"; done`
     → ocho `ok` (seis si T00 quitó las filas `G11 …` y `G12 …`).
     `grep -rn "ocupadoAnonimo\|data-ocupado" src | wc -l | tr -d ' '` → `0`.
  5. La API sigue verde tras el cliente:
     `sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q04.log; sh scratch/correr-075.sh e2e-agendar-semana q04-api; sh scratch/parar-075.sh`
     → `health=200`, dos líneas con `exit=0 fallos=0`, y `0`.

## Fase 3 · Buscar hueco [H1–H6] — hito H3

- [x] **T28** · Reglas puras de «Buscar hueco». *Necesita: Q04*
  - **Entrega** · archivos: `src/lib/agendar-semana.ts`, `tests/unit/agendar-semana-panel.test.ts` · commit `feat(080): reglas de Buscar hueco`
  - **Casos con nombre**: `080 H2 huecosDeLaLista da como mucho 8 y solo de mis sedes` · `080 H3 la jornada parte en las 12:00` · `080 H5 textoSinHuecos de cada jornada`
  - **Qué hacer**: `huecosDeLaLista` (orden por `startUtc`; filtra por
    `sede.id ∈ sedeIds`; jornada por `time < "12:00"` / `>= "12:00"`; corta
    en `max`) y `textoSinHuecos` (textos de
    [e2e.md § 5](e2e.md#buscar-hueco)).
  - **Hecho cuando**: el archivo de pruebas, verde.

- [x] **T29** · `BuscarHueco`, el botón de la barra y los huecos en la rejilla. *Necesita: T28*
  - **Entrega** · archivos: `src/components/bookings/buscar-hueco.tsx` (nuevo), `src/components/bookings/calendar-toolbar.tsx`, `src/components/bookings/bookings-client.tsx` · prueba: gate · commit `feat(080): Buscar hueco desde la semana`
  - **Qué hacer**
    1. `CalendarToolbar`: prop opcional `onBuscarHueco?: () => void`. Con
       ella, un `<Button size="sm" variant="outline">` «Buscar hueco» antes
       de «Pendientes». Sin ella, la barra es la de hoy.
    2. `BookingsClient` pasa `onBuscarHueco` solo con
       `view === "semana" && recursos?.puedoAgendar`; al tocar,
       `lateral = "huecos"`.
    3. `BuscarHueco` (mismo `<dialog>` de dos modos que el panel): paso 1,
       tipos de `GET /api/agenda/servicios`; paso 2,
       `GET /api/calendar/availability?from=&to=&servicioId=&cualquiera=1`
       más `profesionalId` o `salaId` según el foco (`from` = el mayor entre
       hoy y el primer día visible; `to` = el **menor** entre el último día
       visible y `ocupacion.hastaDia`; si `from > to`, no se consulta y la
       lista sale vacía. Hace falta porque esa ruta, cuando recibe `to`, no
       aplica el tope de «días adelante» por su cuenta, y el panel sí lo
       aplica con `muy_lejos`). Valida con
       Zod (`startUtc`, `endUtc`, `dayIso`, `time`, `profesional`, `sede`,
       `sala`). La lista: `huecosDeLaLista(slots, { jornada, sedeIds: sedes de recursos.salas, max: 8 })`,
       agrupada con `groupSlotsByDay` (`src/lib/time/calendar.ts`). Cada
       fila: `<button data-hueco-fila={startUtc}>`.
    4. «Jornada»: tres botones `aria-pressed`; cambian el filtro sin volver a
       pedir.
    5. El padre recibe la lista filtrada y la pasa a `SemanaRecursos` como
       `huecos`; pasar el ratón o el foco por una fila pone
       `huecoResaltado`, y por un hueco de la rejilla resalta la fila.
    6. Tocar una fila o un hueco: borrador con día, hora, tipo, doctor y
       sala; `lateral = "panel"` con `desdeHuecos = true` («Volver a los
       huecos» regresa a `lateral = "huecos"` conservando tipo y jornada).
    7. Sin horas: `textoSinHuecos(…)` y «Buscar en la semana siguiente»
       (llama al mismo desplazamiento que el botón «Semana siguiente» de la
       barra —`shift(1)` en `BookingsClient`— y repite la consulta).
  - **Hecho cuando**: gate verde; el `grep` de colores sobre `buscar-hueco.tsx` → `0`.

- [x] **T30** · Guion de pantallas: `hueco`. *Necesita: T29*
  - **Entrega** · archivo: `scripts/e2e-agendar-semana-pantallas.mjs` · prueba: lo corre la Q05 · commit `test(080): guion de pantallas, Buscar hueco`
  - **Qué hacer**: las 9 filas de la sección `hueco` de e2e.md § 4.2. Quita su `omitir`.
  - **Hecho cuando**: `node --check` sale 0.

- [x] **Q05** · Hito H3: Buscar hueco. *Necesita: T28–T30*
  1. `git status --short` → vacío. Gate → `exit=0` (como Q04, paso 1, sin el `build`).
  2. `sh scratch/base-075.sh` → base nueva.
     `sh scratch/pantallas-080.sh q05 hueco` → dos líneas con `exit=0 fallos=0`.
  3. `grep -c "  OK  H" scratch/q05-1.log` ≥ `9`.
  4. La barra del modo apagado no cambió:
     como Q02, paso 7, con el prefijo `q05` → el `diff` no imprime nada.
  5. Lo anterior sigue verde tras tocar `bookings-client.tsx` y la barra:
     `sh scratch/base-075.sh > /dev/null; sh scratch/pantallas-080.sh q05-antes ver,franjas,panel`
     → dos líneas con `exit=0 fallos=0`.

## Fase 4 · Cierre — hito H4

- [x] **T31** · Guion de pantallas: `accesible`, y lo que haga falta arreglar. *Necesita: Q05*
  - **Entrega** · archivos: `scripts/e2e-agendar-semana-pantallas.mjs` y los componentes de la 080 que la sección obligue a corregir · prueba: la sección en verde (la corre quien la escribe, con `sh scratch/pantallas-080.sh t31 accesible`) · commit `test(080): teclado, nombres accesibles, tema oscuro y 390 px`
  - **Qué hacer**: las 10 filas de la sección `accesible` de e2e.md § 4.2.
    Si una falla, se corrige **la pantalla**, no la etiqueta. Quita el
    último `omitir`. El tema oscuro de la fila `X3` se pone con los
    ayudantes `temaOscuro()` / `temaDeAntes()` de
    [e2e.md § 2](e2e.md#2-entorno-y-bibliotecas) (cambian la apariencia del
    negocio con el propietario y la devuelven en un `finally`).
  - **Hecho cuando**: `grep -c "omitir(" scripts/e2e-agendar-semana-pantallas.mjs` → `0`.

- [x] **T32** · La bandera apagada. *Necesita: Q05*
  - **Entrega** · archivo: `scripts/e2e-profesionales-sin-bandera.mjs` · prueba: lo corre la Q06 · commit `test(080): con la bandera apagada no existe nada de la semana`
  - **Qué hacer**: lee la cabecera del guion. Sus secciones son
    `const TODAS = ["rutas", "llaves", "pantallas", "citas", "equipo"]`; la
    guardia es `guardias({ profesionales: CON_BANDERA })` y corre en dos
    modos (`MODO=bandera`, por defecto, con la app en `PROFESIONALES=off`; y
    `MODO=interruptor`, con las banderas encendidas y el interruptor
    apagado). Añade `"semana"` al final de `TODAS` y su función al mapa de
    secciones, con las 3 filas de
    [e2e.md § 4.3](e2e.md#43-la-bandera-apagada): valen en los **dos**
    modos (con el interruptor apagado las rutas nuevas también son `404`),
    así que no llevan `noAplica`. La sección `rutas` que ya existe recorre
    el disco: las dos rutas nuevas entran solas en su lista (están bajo
    `/api/agenda/`), y por eso su primera línea tiene que ser la de la
    bandera (plan § 7).
  - **Hecho cuando**: `node --check scripts/e2e-profesionales-sin-bandera.mjs`
    sale 0 y `grep -c '"semana"' scripts/e2e-profesionales-sin-bandera.mjs` ≥ `1`.

- [x] **T33** · Documentos. *Necesita: Q05*
  - **Entrega** · archivos: `docs/agenda-profesionales.md`, `tests/e2e/us-agendar-semana.md` (nuevo), `CLAUDE.md`, `AGENTS.md`, `package.json` · commit `docs(080): agendar desde la semana`
  - **Qué hacer**
    1. `docs/agenda-profesionales.md`: una sección «Agendar desde la
       semana»: qué se ve, quién puede (la tabla de
       [plan § 7](plan.md#7-permisos)), qué pasa con los mensajes
       ([plan § 9](plan.md#9-mensajes-qué-sale-y-qué-no)) y las dos rutas
       nuevas, con enlace a esta carpeta. En «Quién puede qué (con la
       bandera encendida)», la línea del **Operador** pasa a decir lo que
       decidió el dueño el 30-dic-2026: **ve** todas las citas de sus sedes
       con el nombre de la persona (ver una cita no le abre el contacto ni
       el chat); **agenda** desde Citas en sus sedes; **mueve o cancela**
       las citas de los chats que lleva y las citas sin chat de sus sedes;
       para las demás toma el chat o se lo pide a un supervisor; y **marca
       «Realizada» o «No asistió»** en las citas sin chat de sus sedes (en
       las citas con chat, lo marca quien lleva el chat o el doctor). En la
       línea del **Supervisor**, añade esa misma última frase: hoy no marca
       el resultado de ninguna cita cuyo chat no lleve, y desde la 080 sí el
       de las citas sin chat de sus sedes. Y una frase con los tres textos
       nuevos del `403`
       ([plan § 7.2](plan.md#72-el-texto-del-403-al-cambiar-una-cita)).
    2. `tests/e2e/us-agendar-semana.md`: el guion en prosa (una historia por
       letra de la spec), con el comando de cada guion.
    3. `CLAUDE.md`: en la fila «Doctores, consultorios y tipos de cita» del
       mapa, añade «la semana por doctor y consultorio y el panel Agendar
       cita (`src/components/bookings/semana-recursos.tsx`,
       `agendar-panel.tsx`; reglas puras en `src/lib/time/semana-recursos.ts`
       y `src/lib/agendar-semana.ts`)». `AGENTS.md`: la misma mención donde
       lista la agenda por profesional.
    4. `package.json`: dos scripts, con la misma forma que los
       `test:e2e:*` que ya hay (`grep -n "test:e2e" package.json`):
       `test:e2e:agendar-semana` y `test:e2e:agendar-semana-pantallas`.
    5. No añadas la spec a `specs/README.md` (lo hace quien orquesta).
  - **Hecho cuando**: `pnpm lint` verde.

- [x] **Q06** · Definición de Hecho — hito H4. *Necesita: T31–T33*
  1. `git status --short` → vacío. `pmset -g batt | head -1` → `AC Power`.
  2. Gate completo, app parada:
     `pnpm typecheck && pnpm lint && pnpm build && pnpm test > scratch/q06-test.log 2>&1; echo "exit=$?"` → `exit=0`.
     `AGENDA=on PROFESIONALES=on pnpm test > scratch/q06-test-on.log 2>&1; echo "exit=$?"` → `exit=0`.
  3. **Trazabilidad.** Crea `scratch/trazabilidad-080.mjs`:

     ```js
     // 080 · Q06 — cada caso y cada etiqueta de la tabla de Trazabilidad existe.
     import { readFileSync, readdirSync } from "node:fs";
     // Por encabezado de línea: este mismo bloque nombra los dos títulos.
     const tabla = readFileSync("specs/080-agendar-desde-la-semana/tasks.md", "utf8")
       .split(/^## Trazabilidad$/m)[1].split(/^## Lo que queda para el dueño$/m)[0];
     // Los casos de T08b (P7, P8) viven en la prueba de lectura de la 075.
     const unit = readdirSync("tests/unit")
       .filter((f) => f.startsWith("agendar-semana-") || f === "profesionales-lectura.test.ts")
       .map((f) => readFileSync(`tests/unit/${f}`, "utf8")).join("\n");
     const e2e = ["scripts/e2e-agendar-semana.mjs", "scripts/e2e-agendar-semana-pantallas.mjs", "scripts/e2e-profesionales-sin-bandera.mjs"]
       .map((f) => readFileSync(f, "utf8")).join("\n");
     let faltan = 0;
     for (const [, texto] of tabla.matchAll(/`([^`]+)`/g)) {
       if (/^080 /.test(texto)) { if (!unit.includes(texto)) { console.log("FALTA caso:", texto); faltan++; } }
       else if (/^(V|L|G|M|H|P|X|R|AO)\d+ /.test(texto)) { if (!e2e.includes(texto)) { console.log("FALTA etiqueta:", texto); faltan++; } }
     }
     console.log(faltan ? `faltan ${faltan}` : "trazabilidad completa");
     process.exit(faltan ? 1 : 0);
     ```

     `node scratch/trazabilidad-080.mjs` → `trazabilidad completa`.
  4. **Lo que no se debía tocar**:
     `git diff --stat $(cat scratch/base-080.txt)..HEAD -- drizzle src/lib/db/schema.ts src/app/api/bot docs/openapi.json src/server/recordatorios src/components/bookings/time-grid.tsx src/components/bookings/recursos-grid.tsx src/components/bookings/booking-drawer.tsx src/components/inbox/agendar-hilo.tsx src/server/agenda/availability.ts src/server/inbox/acceso-tramos.ts src/server/events/visibilidad.ts | wc -l | tr -d ' '`
     → `0` (R6, R7, AO2, P8).
     `grep -rn "ocupadoAnonimo\|data-ocupado" src | wc -l | tr -d ' '`
     → `0` (L2: no se dibuja «Ocupado»).
     Las pruebas de otras specs que cambiaron, para la evidencia:
     `git diff --stat $(cat scratch/base-080.txt)..HEAD -- tests/unit | grep -v "agendar-semana-"`
     → tienen que estar `profesionales-lectura` (T08b), `-patch-cita`,
     `-reasignar` y `-mis-citas` (T17, solo el objeto del `vi.mock`) y
     `-recursos-calendario` (T15). Cualquier otra tiene que venir de la
     regla 15 o del paso 4 de T08, y se anota cuál y por qué.
  5. **Nada del prototipo ni colores a mano** (X3, AO4):
     `grep -nE "#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(|fonts\.googleapis|Urbanist|Urgencia" src/components/bookings/semana-recursos.tsx src/components/bookings/riel-recursos.tsx src/components/bookings/agendar-panel.tsx src/components/bookings/buscar-hueco.tsx src/lib/time/semana-recursos.ts src/lib/agendar-semana.ts | wc -l | tr -d ' '`
     → `0`.
     `grep -nE "\"(Doctor|Doctores|Consultorio|Consultorios|Tipo de cita)\"|>(Doctor|Consultorio)<" src/components/bookings/semana-recursos.tsx src/components/bookings/riel-recursos.tsx src/components/bookings/agendar-panel.tsx src/components/bookings/buscar-hueco.tsx | wc -l | tr -d ' '`
     → `0` (X5).
  6. **Guiones de la 080, dos veces cada uno sobre base nueva**:
     `sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q06.log; sh scratch/correr-075.sh e2e-agendar-semana q06-api; sh scratch/parar-075.sh`
     → `health=200`, dos líneas `exit=0 fallos=0`, `0`.
     `sh scratch/base-075.sh > /dev/null; sh scratch/pantallas-080.sh q06` → dos líneas `exit=0 fallos=0`.
     `grep -c "  SKIP" scratch/q06-api-1.log scratch/q06-1.log` → `0` en los dos.
     `grep -c '"test:e2e:agendar-semana' package.json` → `2` y
     `test -f tests/e2e/us-agendar-semana.md && grep -c "Agendar desde la semana" docs/agenda-profesionales.md`
     ≥ `1` (lo de T33).
  7. **Cada etiqueta de e2e.md está en los logs**:
     `grep -o '^| `[A-Z]*[0-9]* [^`]*`' specs/080-agendar-desde-la-semana/e2e.md | sed 's/^| `//; s/`$//' | sort -u > scratch/q06-etiquetas.txt; wc -l < scratch/q06-etiquetas.txt`
     → un número mayor que `100`. (La sección `semana` del guion sin bandera
     se comprueba en el paso 8.)
     `while read -r e; do grep -qhF "  OK  $e" scratch/q06-api-1.log scratch/q06-1.log scratch/q06-sin-bandera-1.log 2>/dev/null || echo "FALTA $e"; done < scratch/q06-etiquetas.txt`
     → tras el paso 8, no imprime nada.
  8. **Bandera apagada.** Ese guion usa la cita y las cuentas que deja
     `e2e-profesionales-gestion.mjs` **entero** en la misma base (sobre una
     base nueva falla con «corre antes e2e-profesionales-gestion»), y la app
     con la bandera apagada:

     ```bash
     sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q06-gestion.log
     sh scratch/correr-075.sh e2e-profesionales-gestion q06-gestion
     sh scratch/parar-075.sh; sleep 2
     sh scratch/app-075.sh scratch/app-q06-sb.log vocero_075_e2e PROFESIONALES=off
     sh scratch/correr-075.sh e2e-profesionales-sin-bandera q06-sin-bandera
     sh scratch/parar-075.sh; sleep 2
     sh scratch/app-075.sh scratch/app-q06-int.log
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     MODO=interruptor node --env-file=.env.e2e-075 scripts/e2e-profesionales-sin-bandera.mjs > scratch/q06-interruptor.log 2>&1; echo "interruptor exit=$? fallos=$(grep -c '  FAIL' scratch/q06-interruptor.log)"
     sh scratch/parar-075.sh
     ```

     → dos veces `health=200` antes de cada guion; las dos corridas de
     `q06-gestion` con los mismos fallos que la línea base
     (`wc -l < scratch/q01-profesionales-gestion.fallos`);
     `q06-sin-bandera corrida 1 exit=0 fallos=0` y `corrida 2 exit=0 fallos=0`;
     `interruptor exit=0 fallos=0`; y `0` al parar. Repite ahora el segundo
     comando del paso 7.
     `grep -c "  OK  V7 sin la bandera la Semana es la de hoy" scratch/q06-sin-bandera-1.log scratch/q06-interruptor.log`
     → `1` en los dos.
  9. **Regresión**: `sh scratch/regresion-080.sh q06` → siete líneas; y
     `for G in calendario recordatorios profesionales profesionales-gestion profesionales-cerebro profesionales-cuenta profesionales-pantallas; do diff scratch/q01-$G.fallos scratch/q06-$G.fallos > /dev/null && echo "$G igual" || echo "$G DISTINTO"; done`
     → siete `igual`. Única diferencia admitida: en
     `profesionales-pantallas`, las dos filas corregidas en T06 (si en la
     línea base no fallaban, no aparecen en ninguno de los dos archivos; la
     `V2…` cambió de etiqueta). Si la lista `for G` de
     `regresion-080.sh` lleva también los guiones de la 078 (Q01, paso 8),
     añádelos a este `for` y el número de líneas sube con ellos.
     **La 079** corre en su propio entorno: `test -f .env.e2e-079 && echo hay-079`.
     Si imprime `hay-079`, corre sus guiones como dice la última `Q` de
     `specs/079-tipos-de-cita-y-preferencia/tasks.md` y anota el resultado
     en la evidencia; si no imprime nada, anota «entorno de la 079 no
     montado: sus guiones no se corrieron» (no bloquea, pero se dice).
  10. `sh scratch/parar-075.sh` → `0`. `git status --short` → vacío.
  - **Evidencia**: las salidas de los pasos 2, 3, 6, 8 y 9.

## Fase 5 · Salida a Oral 10 — hito H5

Cada paso que toca producción lo **confirma el dueño** antes de hacerse.

- [x] **O01** · Respaldo y despliegue. *Necesita: Q06*
  - **Hecha el 30 de diciembre de 2026** (junto con la 078 y la 079): respaldo de la base `success` (ejecución creada 17:44:28 UTC) y de los archivos `success` (17:44:36 UTC), uno tras otro; push de `f865b66` a `vocero` y `origin`; despliegue `bzxxgl08xnzm2quhpmq4wy89` → `finished`; `/api/health` 200 tres veces con `commit: f865b66`, `commitVerified: true`, `features.profesionales: true`. Con sesión de propietario: `GET /api/agenda/ocupacion?from=2027-01-04&to=2027-01-10` → 200 con `ventanas` y `ocupado` (no se contó el número de ventanas); `GET /api/bookings` de esa semana → 200 con `recursos.puedoAgendar: true`.
  1. Respaldo de la base de Oral 10 desde Coolify (y de los archivos, uno
     tras otro); anota las dos horas en UTC.
  2. Fusiona `080-agendar-desde-la-semana` en `codex/coolify-deploy` y haz
     `push` a los dos remotos (`vocero` y `origin`). Nunca con `--force`.
     Antes, a mano: `git branch --show-current` y `git remote -v`.
  3. Despliega en Coolify (el despliegue es manual). No hay variable nueva
     ni migración.
  4. `GET /api/health` → `ok: true`, `features.profesionales: true` y el
     commit de la fusión.
  5. Con sesión de propietario:
     `GET /api/agenda/ocupacion?from=<lunes>&to=<domingo>` → `200`, con
     `ventanas` de los doctores «Prueba».
  - **Evidencia**: horas de los respaldos, commit desplegado, salida de
    `health` y el número de ventanas.
  - **Vuelta atrás**: `git revert -m 1 <commit de la fusión>`, `push` y
    redesplegar. No hay datos que deshacer.

- [ ] **O02** · Prueba en vivo y limpieza. *Necesita: O01*
  1. En Citas → Semana: riel con los doctores y consultorios «Prueba»; foco
     en uno; franjas libres.
  2. Agenda desde una franja a un contacto **de prueba, creado ahí** con un
     teléfono de prueba. El panel debe decir que no hay chat. Comprueba por
     la API que la cita quedó en el consultorio elegido y con
     `conversationId` nulo, y que **no** salió ningún mensaje.
  3. Con una cuenta de operador: lo mismo, y cancelar esa cita.
  4. Cancela las citas de prueba y borra el contacto de prueba.
  5. Recordatorio: los doctores «Prueba» y el álbum de imágenes siguen en
     producción hasta la salida en vivo; esta tarea no los quita.
  - **Evidencia**: ids de las citas de prueba (ya canceladas) y la respuesta
    de `GET /api/bookings/{id}` de una de ellas.

## Trazabilidad

Una fila por criterio: los 49 de las [historias](spec.md#historias-y-criterios)
(con G11, G12, P7, P8, P9 y P10, de las decisiones del dueño del 30-dic-2026),
las ocho [reglas](spec.md#reglas-y-garantías) y los cinco
[anti-objetivos](spec.md#fuera-de-alcance): 62 en total. «API» es
`scripts/e2e-agendar-semana.mjs`; «Pantallas»,
`scripts/e2e-agendar-semana-pantallas.mjs`. La Q06 comprueba **cada** caso y
**cada** etiqueta de esta tabla con `scratch/trazabilidad-080.mjs`. Los
casos de P7 y P8 son los únicos que no están en un archivo
`agendar-semana-…`: viven en `tests/unit/profesionales-lectura.test.ts`
(regla 14).

| Criterio | Prueba unitaria (archivo `agendar-semana-…` · caso) | Guion E2E (guion · etiqueta) | Tareas |
|---|---|---|---|
| V1 | `bloques` · `080 V1 el consultorio nunca se oculta` | Pantallas · `V1 la cita dice persona, tipo, doctor y consultorio` | T01, T03 |
| V2 | `foco` · `080 V2 filasDelRiel cuenta hoy y semana por doctor y por consultorio` | Pantallas · `V2 el riel lista doctores y consultorios` | T02, T05 |
| V3 | `foco` · `080 V3 repartirPorFoco separa frente y tira` | Pantallas · `V3 tocar un doctor pone el foco y manda lo demás a la tira` | T02, T04, T06 |
| V4 | `foco` · `080 V4 textoDeContexto sin foco, con foco y en singular` | Pantallas · `V4 sin foco la franja de contexto cuenta las citas` | T02, T06 |
| V5 | `franjas` · `080 V5 sombrasDelFoco es lo que queda fuera de las ventanas` | API · `V5 una fecha suelta abre una ventana fuera del horario semanal`, `V5 un festivo no cierra el día`; Pantallas · `V5 con foco se sombrea fuera del horario del doctor` | T14, T20, T21, T22 |
| V6 | — | Pantallas · `V6 en 800 px el riel es el selector Ver la semana de` | T05 |
| V7 | — | Pantallas · `V7 en Semana ya no sale el filtro por doctor y en Mes sí`; sin bandera · `V7 sin la bandera la Semana es la de hoy`; regresión `e2e-calendario` | T06, T32 |
| L1 | `franjas` · `080 L1 franjasLibres de un doctor: horario menos ocupado y con sala libre` | Pantallas · `L1 las franjas libres del doctor rodean sus citas` | T21, T22 |
| L2 | `ocupacion` · `080 L2 armarOcupacion no lleva ids de citas ni nombres` | API · `L2 la ocupación no lleva datos de nadie`, `L2 lo ocupado de un doctor en otra sede le llega al operador sin datos de la cita` | T14, T15, T20, T21 |
| L3 | `franjas` · `080 L3 toda hora del motor cae dentro de una franja de su doctor y de su consultorio` | — | T21 |
| L4 | `franjas` · `080 L4 bajarAlPaso baja al múltiplo del paso` | Pantallas · `L4 tocar una franja abre el panel en esa hora` | T21, T26 |
| G1 | — | Pantallas · `G1 el panel ocupa el lugar del riel y la rejilla no se mueve` | T24, T26 |
| G2 | `panel` · `080 G2 no se busca con menos de dos caracteres` | Pantallas · `G2 buscar encuentra a la persona por nombre` | T23, T24 |
| G3 | `panel` · `080 G3 un teléfono válido son de 7 a 15 dígitos` | Pantallas · `G3 crear a una persona nueva desde el panel` | T23, T24 |
| G4 | `panel` · `080 G4 horasDelDia va de paso en paso dentro del horario` | Pantallas · `G4 el tipo llega con el de por defecto y dice cuándo termina` | T23, T25 |
| G5 | `opciones` · `080 G5 cada motivo de doctor sale en su orden` | API · `G5 el doctor ocupado trae de cuándo a cuándo`; Pantallas · `G5 el doctor que no puede sale deshabilitado con su motivo` | T12, T13, T25 |
| G6 | `opciones` · `080 G6 cada motivo de consultorio sale en su orden` | API · `G6 el consultorio ocupado trae hasta cuándo, con la limpieza`, `G6 el consultorio fijo de una fecha suelta manda`, `G6 un consultorio con reserva no sirve para otro doctor`; Pantallas · `G6 el consultorio sugerido llega elegido` | T12, T20, T25 |
| G7 | `opciones` · `080 G7 cada problema de la hora sale en su orden` | Pantallas · `G7 una hora que nadie puede lo dice y marca el fantasma` | T12, T22, T26 |
| G8 | `reserva` · `080 G8 resolverRecursos devuelve la sala pedida` | API · `G8 la cita queda en el consultorio pedido y no en el sugerido`; Pantallas · `G8 Agendar cita crea la cita en el consultorio elegido` | T10, T11, T25 |
| G9 | `reserva` · `080 G9 sin hueco en la sala pedida pero sí en otra: slot_taken con su mensaje` | Pantallas · `G9 si alguien ocupa la hora, el panel lo dice y no crea nada` | T10, T25 |
| G10 | `panel` · `080 G10 consultaDeOpciones cambia cuando cambia cualquier campo` | Pantallas · `G10 elegir un doctor en el panel mueve el foco` | T23, T26 |
| G11 | `panel` · `080 G11 textoDelDetalleDelTipo dice precio y sesiones, una sola parte o nada` | Pantallas · `G11 el panel muestra el precio y las sesiones del tipo`, `G11 un tipo sin precio ni sesiones no muestra la línea` | T23, T25, T26, T27 |
| G12 | `opciones` · `080 G12 la sugerencia lleva el motivo de elegirProfesional y el origen solo del habitual`; `panel` · `080 G12 textoDeLaSugerencia solo habla cuando el elegido es el sugerido` | API · `G12 las opciones dicen por qué se sugiere al doctor`, `G12 con un solo doctor que atiende el tipo el motivo es unico`, `G12 sin doctor sugerido no hay sugerencia`; Pantallas · `G12 el panel dice por qué se sugiere al doctor`, `G12 al elegir a otro doctor la línea de sugerencia desaparece` | T12, T13, T20, T23, T25 |
| M1 | — | Pantallas · `M1 el panel dice que agendar no envía mensajes` | T25 |
| M2 | `panel` · `080 M2 avisoDeMensajes de cada impedimento y nada sin impedimento` | API · `M2 las opciones dicen sin_conversacion para una persona sin chat`; Pantallas · `M2 con una persona sin chat el panel avisa que no le llegará nada` | T13, T23, T25 |
| M3 | `rutas` · `080 M3 sin conversationId la cita se une a la conversación real del contacto` | API · `M3 la cita de una persona con chat queda unida a su chat` | T11 |
| M4 | `unir-chat` · `080 M4 getOrCreateConversation une las citas solo cuando crea la conversación` | API · `M4 cuando la persona escribe, su cita futura se une al chat` | T18 |
| M5 | — | API · `M5 el detalle de una cita sin chat dice que no hay conversación` | T20 (la fila; el comportamiento ya pasa) |
| H1 | — | Pantallas · `H1 Buscar hueco lista los tipos de cita` | T29 |
| H2 | `panel` · `080 H2 huecosDeLaLista da como mucho 8 y solo de mis sedes` | API · `H2 cada hora de la disponibilidad trae su consultorio`; Pantallas · `H2 salen como mucho 8 horas con doctor y consultorio` | T16, T28, T29 |
| H3 | `panel` · `080 H3 la jornada parte en las 12:00` | Pantallas · `H3 Tarde deja solo horas desde las 12:00 sin volver a consultar` | T28, T29 |
| H4 | — | Pantallas · `H4 tocar una hora abre el panel con todo puesto` | T29 |
| H5 | `panel` · `080 H5 textoSinHuecos de cada jornada` | Pantallas · `H5 sin horas lo dice y ofrece la semana siguiente` | T28, T29 |
| H6 | `motor` · `080 H6 salaPedidaId deja solo horas en esa sala` | API · `H6 con salaId solo salen horas de ese consultorio`; Pantallas · `H6 con foco en un doctor solo salen sus horas` | T09, T16, T29 |
| P1 | `capacidad` · `080 P1 owner, supervisor y member tienen agenda.agendar` | API · `P1 el operador agenda a una persona sin chat en un consultorio de su sede` | T08, T11 |
| P2 | `rutas` · `080 P2 sede ajena es 403 y persona invisible es 404` | API · `P2 el operador no agenda en un consultorio de otra sede` | T11 |
| P3 | `capacidad` · `080 P3 admin y profesional no tienen agenda.agendar` | API · `P3 la cuenta del doctor recibe 403 en las dos rutas nuevas` | T08, T13, T15 |
| P4 | `capacidad` · `080 P4 gestionaCitaSinChat exige sin conversación y sede propia`; `rutas` · `080 P4 el operador no cambia una cita con chat que no lleva` | API · `P4 el operador cancela una cita sin chat de su sede`, `P4 el operador no gestiona una cita con chat que no lleva`, `P4 el supervisor de la sede sí cancela la cita con chat que no lleva` | T08, T17, T19 |
| P5 | `rutas` · `080 P5 con la bandera apagada las rutas nuevas son 404` | API · `P5 con el interruptor apagado las dos rutas nuevas son 404`; sin bandera · `P5 sin la bandera las dos rutas nuevas son 404` | T11, T13, T15, T32 |
| P6 | `rutas` · `080 P6 sin salaId el permiso es el de hoy` | API · `P6 agendar desde el chat responde como antes` | T11 |
| P7 | `profesionales-lectura.test.ts` · `080 P7 el operador de Poblado: el filtro de hoy O las citas de Poblado`, `080 P7 el operador se entera de las citas de su sede`, `080 P7 el operador ve las ausencias de los doctores de sus sedes`, `080 P7 con la bandera apagada el operador lee exactamente lo de hoy`, `080 P7 solo el alcance sedes de agenda.agendar suma por sede` | API · `P7 el operador lee con nombre la cita de su sede de una persona que no ve`, `P7 el operador no lee la cita de otra sede de una persona que no ve`; Pantallas · `P7 el operador ve con nombre la cita de su sede de una persona que no ve`, `P7 una cita nueva de la sede aparece sin recargar` | T08b, T19, T27 |
| P8 | `profesionales-lectura.test.ts` · `080 P8 leer por sede no toca el filtro de contactos ni el de conversaciones` | API · `P8 leer la cita no le abre el contacto`, `P8 leer la cita no le deja agendarle`; Pantallas · `P8 una persona que el operador no ve no sale al buscarla`; Q03 paso 3 y Q06 paso 4 (`acceso-tramos.ts` sin cambios) | T08b, T19, T27 |
| P9 | `capacidad` · `080 P9 textoSinPermiso elige el texto de cada caso`, `080 P9 sin agenda.agendar o con la bandera apagada el texto es el de hoy`; `rutas` · `080 P9 PATCH responde 403 con el texto de su caso` | API · `P9 el 403 de una cita sin chat de otra sede no manda a tomar ninguna conversación`, `P9 el 403 de una cita con chat dice que tome el chat o se lo pida a un supervisor`, `P9 marcar el resultado de una cita sin chat de otra sede dice quién puede` | T17b, T19 |
| P10 | `rutas` · `080 P10 operador y supervisor marcan el resultado de una cita sin chat de su sede`, `080 P10 con chat el resultado sigue siendo de quien lleva el chat`, `080 P10 admin, la cuenta del doctor y la bandera apagada siguen como hoy` | API · `P10 el operador marca Realizada en una cita sin chat de su sede`, `P10 el supervisor marca No asistió en una cita sin chat de su sede`, `P10 el resultado de una cita con chat sigue siendo de quien lleva el chat`, `P10 marcar Realizada deja al doctor de la cita como habitual de la persona`, `P10 marcar el resultado no envía nada ni mueve la etapa`; Pantallas · `P10 el operador marca Realizada desde el detalle de una cita sin chat de su sede`, `P10 con chat el detalle dice que el resultado es de quien lleva la conversación` | T17, T19, T27 |
| X1 | — | Pantallas · `X1 una franja abre el panel con Enter y el cursor queda en Persona` | T25, T26, T31 |
| X2 | — | Pantallas · `X2 cada franja tiene su nombre accesible` | T22, T31 |
| X3 | — | Pantallas · `X3 en tema oscuro la semana tiene todo y no se desborda`; Q06 paso 5 | T31 |
| X4 | — | Pantallas · `X4 la semana cabe en 390 px` | T31 |
| X5 | `panel` · `080 X5 los textos usan el vocabulario que reciben` | Pantallas · `X5 con el vocabulario General el riel dice Profesionales y salas`; Q06 paso 5 | T23, T05 |
| R1 | `motor` · `080 R1 soloSalaId filtra después de sede y equipamiento`, `080 R1 una sala pedida distinta de la fija del tramo no da hora` | API · `R1 un consultorio ocupado no se asigna`, `R1 pedir otro consultorio que el fijo no se asigna` | T09, T10, T20 |
| R2 | `opciones` · `080 R2 puede coincide con calcularHuecos en todo el día` | API · `R2 lo que las opciones dan por posible se confirma` | T12 |
| R3 | — | API · `R3 dos reservas a la vez del mismo consultorio dejan una` | T11 |
| R4 | `panel` · `080 R4 ningún texto nuevo promete un mensaje` | Pantallas · `M2 con una persona con chat no dice nada de recordatorios` | T23 |
| R5 | `reserva` · `080 R5 una sala de otra organización no existe` | — | T10 |
| R6 | `cerebro` · `080 R6 las respuestas del cerebro no ganan llaves` | API · `R6 la disponibilidad del cerebro no gana llaves`; Q06 paso 4 | T16 |
| R7 | — | Q03 paso 3 y Q06 paso 4 (`drizzle` y `schema.ts` sin cambios) | — |
| R8 | `unir-chat` · `080 R8 un fallo al unir no se propaga` | Pantallas · `R8 si la ocupación falla la semana sigue` | T18, T22 |
| AO1 | — | Pantallas · `AO1 Citas sigue abriendo en Día con el modo encendido` | — (ya pasa) |
| AO2 | — | regresión `e2e-calendario` (Q02 paso 7, Q06 paso 9); Q06 paso 4 | T06 |
| AO3 | — | API · `AO3 agendar desde la semana no envía nada en 3 s` | T11 |
| AO4 | — | Q06 paso 5 | — |
| AO5 | `opciones` · `080 R2 puede coincide con calcularHuecos en todo el día` | — | T12 |

Resumen: 62 criterios; 45 con prueba unitaria con nombre; 59 con etiqueta de
guion o comprobación de `Q`; ninguno sin al menos una de las dos. Los que no
tienen prueba unitaria son de pantalla (lo que se ve), de carrera (R3) o de
«no se tocó» (R7, AO2, AO4).

## Lo que queda para el dueño

Todo lo de las fases 0–4 lo construyen y lo verifican agentes. Al dueño le
quedan **solo**:

**Antes de construir**

El dueño contestó el 30 de diciembre de 2026 todas las decisiones que
estaban abiertas (quién agenda, quién mueve o cancela sin llevar el chat,
qué ve recepción, el precio y las sesiones en el panel, y quién marca el
resultado de una cita sin chat): están en
[«Decidido por el dueño»](spec.md#decidido-por-el-dueño). **No queda
ninguna pregunta abierta.** Queda solo:

1. Mirar, si quiere, las decisiones marcadas con ★ en
   [«Decidido por Claude»](spec.md#decidido-por-claude-corregibles) que
   salieron de las suyas: que el `admin` no agenda desde la semana (D12),
   que recepción lee por sede también con el interruptor «Agendar por
   doctor» apagado (D15), a quién le llegan los textos nuevos del `403`
   (D17) y cómo se mide «sin chat» al marcar el resultado (D18): una cita
   agendada por teléfono que **se une al chat** porque la persona escribe
   antes de la cita pasa a la regla de las citas con chat, y su resultado
   lo marca quien lleve ese chat o el doctor, no recepción por sede.

**Al salir**

3. **O01** — aprobar la fusión, el `push` y el despliegue (con respaldo antes).
4. **O02** — mirar la prueba en vivo.

**Lo que ningún guion comprueba**

1. **Si se ve bien**: contraste en oscuro, si la tira se lee, si las franjas
   punteadas molestan. Con `CAPTURAS_DIR=<carpeta>`, el guion de pantallas
   deja una captura por sección.
2. **Si los textos suenan bien** para la clínica (los de
   [e2e.md § 5](e2e.md#5-textos-de-pantalla)).
3. **WhatsApp real**: que un recordatorio llegue de verdad después de que la
   persona escriba (los guiones prueban que la cita se une; el envío lo
   cubre una prueba unitaria sobre el planificador de la 070).
4. **Volumen**: la lectura de ocupación con meses de citas reales.
5. **Los motivos que dependen de la 078 y la 079** con datos reales de la
   clínica (consultorio fijo por fecha, tipos por especialidad).
6. **Lo que recepción ve ahora de más**: abrir con una cuenta de operador
   real la semana de su sede y confirmar que es lo que el dueño quiere que
   vea (nombre, tipo, notas y título de cada cita de la sede, también de
   personas cuyo chat lleva otra persona). Si la persona no tiene nombre de
   perfil en WhatsApp, lo que se guarda como nombre es su número: recepción
   lo vería ahí, igual que hoy lo ve el supervisor.
7. **El precio con la moneda real** del negocio (los guiones solo
   comprueban la cifra, no el símbolo). Con una sola sesión el texto dice
   «1 sesión» (lo fija la 079).

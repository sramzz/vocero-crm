# Tareas 081 — Ajustes del piloto de Oral 10, segunda ronda

[Spec](spec.md) · [Plan](plan.md) · [Contrato](contracts/ajustes-piloto.md) · [Guiones E2E](e2e.md) · [Encargo para Nea](nea.md)

La 081 sale en **dos entregas** ([spec § Dos entregas](spec.md#dos-entregas)).
Cada tarea lleva su entrega entre corchetes: **[E1]** o **[E2]**.

| | Entrega 1 [E1] | Entrega 2 [E2] |
|---|---|---|
| Qué | H (el horario en Disponibilidad), P (vista previa de la plantilla), M (el acento en Apariencia) | A (quién atiende la respuesta), X (lo que ve el cerebro) |
| Rama | `081-ajustes-piloto-oral10-2` | `081b-quien-atiende`, desde `codex/coolify-deploy` **después** de la O01 |
| Código | `T00`–`T19` (20) | `T20`–`T27` (8) |
| Verificación | `Q01`–`Q05` (5) | `Q06`–`Q09` (4) |
| Operación | `O01`, `O02` (2) | `O03`–`O05` (3) |
| Guion nuevo | `scripts/e2e-ajustes-piloto.mjs` (51 etiquetas) | `scripts/e2e-quien-atiende.mjs` (35 etiquetas) |
| Sale a producción | Sola (O01) | Junto con la versión de Nea que lee `plantillasEnviadas` (O04) |

Las hacen agentes; el dueño no prueba a mano. Cada criterio de la spec
termina en una prueba unitaria con nombre o en una etiqueta de guion (casi
siempre en las dos): [Trazabilidad](#trazabilidad).

## Cómo leer esta lista

Mismo formato que la 080
([tasks.md de la 080](../080-agendar-desde-la-semana/tasks.md#cómo-leer-esta-lista)):

- **`T`** la escribe un agente; **`Q`** la corre **otro** agente, que no
  escribió esas `T`; **`O`** toca producción u otro proyecto y la confirma
  el dueño.
- **«Necesita»**: lo que debe estar hecho antes. No hay ciclos.
- **[P]**: se puede escribir a la vez que las demás [P] de su entrega; dos
  [P] nunca tocan el mismo archivo. Ninguna tarea que corre la app o la base
  es [P]: el puerto 3260 y la base son uno solo.
- **Entre corchetes al final del título**, los criterios de la
  [spec](spec.md#historias-y-criterios).
- **Dónde se trabaja.** La Entrega 1, en la rama
  `081-ajustes-piloto-oral10-2`; la Entrega 2, en `081b-quien-atiende`. Las
  dos las crea **quien orquesta**. Antes de la Q01, quien orquesta deja en
  la rama de la Entrega 1 **un commit con esta carpeta y la fila de
  `specs/README.md`** (`docs(081): spec, plan, tareas y guiones`): sin ese
  commit, `git status` no sale vacío y la Q01 no puede empezar. Sin ramas
  por tarea, sin PR, **sin `push`** (el `push` es de la O01 y de la O04).
- **Cada `T` dice su «Entrega»**: archivos, prueba y mensaje del commit.
- **Ritual de cada `T`**: (1) si es código puro, primero la prueba, y verla
  fallar; (2) el código hasta que pase; (3)
  `pnpm typecheck && pnpm lint && pnpm test` en verde; (4) **un commit** con
  el mensaje exacto de la entrega y la línea `Co-Authored-By` de tu sesión,
  solo con los archivos de la entrega (`git add <archivos>`, nunca
  `git add -A`); (5) si no se pudo cerrar, sin commit: deja escrito qué
  falló. Tamaño: unas 150 líneas cambiadas; si crece, pártela en letras
  (`T05a`, `T05b`) y anótalo en la entrega.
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
   [contrato](contracts/ajustes-piloto.md) y [e2e.md](e2e.md). Los textos de
   pantalla, en [e2e.md § 5](e2e.md#5-textos-de-pantalla). Lo que dice la
   tabla de T00 manda sobre lo que recuerdes del código.
2. **Anclas, no números de línea.** Busca con `grep -n`.
3. **Toda consulta pasa por `scoped()`** (`src/lib/db/tenant.ts`).
4. **Las pruebas unitarias no usan Postgres**: `vi.mock` por alias. Patrones
   para copiar: `tests/unit/apariencia-route.test.ts` (ruta con sesión),
   `tests/unit/templates.test.ts` y `tests/unit/disponibilidad-copiar.test.ts`
   (reglas puras), `tests/unit/bot-context-recordatorios.test.ts` (contexto
   del cerebro, con la base simulada en cola).
5. **Las dos banderas se simulan** donde la prueba toque la agenda
   (`vi.mock("@/server/agenda/flag", …)` y
   `vi.mock("@/server/agenda/profesionales/flag", …)`): cada prueba pasa
   igual con `AGENDA=on PROFESIONALES=on pnpm test` y con `pnpm test`.
6. **Nombres de casos.** Los que nombra la [Trazabilidad](#trazabilidad) se
   llaman **exactamente** así (empiezan por `081 <criterio> `). El resto,
   libre.
7. **Ruta nueva** (solo hay una, en la Entrega 2: el `GET` de
   `start-conversation`). Primera línea del handler:
   `const cerrada = noParaProfesional(session); if (cerrada) return cerrada;`
   (`src/lib/api.ts`). Y su fila en `scripts/lib/profesionales-rutas.mjs`,
   en el mapa **`RUTAS_ROL_PROFESIONAL`**, cuyas llaves **no llevan método**:
   `"/api/contacts/[id]/start-conversation": "403"`. (El otro mapa,
   `MUTACIONES_ROL_PROFESIONAL`, sí lleva el método en la llave y ya tiene
   la fila del `POST`: no se toca.) Si falta,
   `tests/unit/profesionales-rutas-rol.test.ts` falla.
8. **`route.ts` solo exporta handlers.** La lógica vive en `src/server/` o
   `src/lib/`.
9. **Textos**: español, de «tú». Dentro de `src/components/agenda/`, «doctor»
   sale de `useVocabulario()` y `enFrase()`; nunca escrito a mano.
10. **No toques** (en ninguna entrega): `drizzle/**`, `src/lib/db/schema.ts`,
    `src/server/agenda/profesionales/motor.ts`, `reserva.ts`,
    `src/server/trabajo/operar.ts`, `src/server/inbox/escritura-hilo.ts`,
    `src/server/inbox/ingest.ts`, `src/server/dispatch/**`,
    `src/server/recordatorios/**`, `src/server/inbox/acceso-tramos.ts`,
    `src/lib/auth/capacidades.ts`, `src/lib/temas.ts`, `src/lib/branding.ts`,
    `src/components/bookings/**`. Si una tarea parece necesitarlo: para y
    avisa.
    - **Además, la Entrega 1 no toca**: `src/app/api/contacts/**`,
      `src/app/api/bot/**`, `docs/openapi.json`,
      `src/server/whatsapp/templates.ts`, `src/server/inbox/**`,
      `scripts/lib/profesionales-rutas.mjs`. Nada de «Quién atiende», de
      `atiende`, del `GET` de `start-conversation` ni de
      `plantillasEnviadas` entra en su rama.
    - **Además, la Entrega 2 no toca**: `src/components/agenda/**`,
      `src/server/agenda/**`, `src/components/settings/**`,
      `src/app/api/settings/**`, `src/components/plantilla-campos.tsx`,
      `src/lib/templates.ts`, `src/components/inbox/**`,
      `scripts/e2e-ajustes-piloto.mjs`, ni ninguna ruta de
      `src/app/api/bot/**` salvo `context/route.ts` (T25).
11. **Sin migración.** Si crees que hace falta una columna: para y avisa.
12. **Repositorio público**: ni nombres de personas reales, ni teléfonos
    reales, ni textos de conversaciones en el código, las pruebas o los
    guiones. Personas: `Persona …`; teléfonos: los de
    [e2e.md § 1](e2e.md#1-reglas) (`persona(seccion, n)`).
13. **Secretos**: nunca imprimas valores de `.env` ni de `.env.e2e-075`, y
    nunca copies uno a otro. `.env*` y `scratch/` están ignorados: no van a
    ningún commit.
14. **Pruebas**: `tests/unit/ajustes-piloto-<tema>.test.ts`.
15. **Nea no se toca.** Ni se abre su clon para escribir, ni `git fetch`
    ahí. Su parte es [nea.md](nea.md) y la O03. Lo único de Nea en este
    repositorio es la línea `FROM` de `integraciones/nea/Dockerfile` (O04).
16. **En los guiones, cada `ok(` lleva la etiqueta en la misma línea**, entre
    comillas dobles y copiada tal cual de [e2e.md](e2e.md):
    `ok("H1 Editar horario semanal abre la hoja sin cambiar de ruta", …)`.
17. **Firmas que engañan**:
    - `FranjaDto` (`src/lib/agenda-profesionales.ts`) dice qué atiende una
      franja con **`servicioIds: string[] | null`**. Solo `null` es «Todo»;
      `[]` es «Solo algunos…» sin nada marcado. `servicioIdsAtendidos` es
      otra cosa: la lista de tipos del doctor, en la respuesta del horario.
    - `scripts/lib/profesionales-rutas.mjs` tiene **dos** mapas (regla 7).
    - El equipo solo acepta los roles `owner`, `supervisor`, `member` y
      `profesional`. **No existe `admin`**: `cuentaDeEquipo(…, "admin", …)`
      da `422`.
    - En `contacts-client.tsx` el contacto abierto se llama `escribiendo`,
      no `contact`.
    - La hoja se monta **antes** de que el editor termine de cargar: quien
      espere «la hoja lista» espera el botón «Guardar» dentro del diálogo
      (`hojaLista` de [e2e.md § 1](e2e.md#1-reglas)).
    - El botón de texto «Copiar a…» se llama, para un lector de pantalla y
      para Playwright, «Copiar el lunes a…».
    - Lo que va a salir en la plantilla se lee de `[data-vista-previa]` (el
      globo), no de la sección «Así lo leerá la persona».
    - `api()` de `scripts/lib/profesionales-e2e.mjs` devuelve
      `{ status, json }` y recibe `body` como **objeto**; `encenderAgente` y
      `apagarAgente` de `scripts/lib/cerebro-falso.mjs` esperan otro `api`
      (`{ res, json }`, `body` en texto): no los uses con el de la 075
      ([e2e.md § 2](e2e.md#2-entorno-y-bibliotecas)).
    - `POST /api/contacts` responde `201 { contact }`; un teléfono repetido,
      `409`.
    - `escribirEnHilo` **con** `actor` exige que el actor lleve la
      conversación (`trabajo.memberId === actor.memberId`); **sin** `actor`
      no comprueba ni eso ni la visibilidad del tramo.
    - `operarTrabajo(…"asumir")` es lo que apaga al agente en la
      conversación; `sendTemplate` no toca `aiEnabled`.
    - `operarTrabajo` abre su propia transacción: no lo llames **dentro**
      del callback de `escribirEnHilo`.
    - `leerTrabajo(organizationId, conversationId, db = getDb())`: el tercer
      argumento es la transacción.
    - `getContactById` vive en `@/server/contacts`, no en
      `@/server/inbox/queries`.
    - La cuenta de un doctor recibe hoy `404` (no `403`) en el `POST` de
      `start-conversation`: no ve ningún contacto. Así se queda.
    - `buscarProfesional` no filtra por `activo`; `listarParaDisponibilidad`
      sí (solo activos).
    - `primerNombre` (`src/lib/respuestas-rapidas.ts`) devuelve `""` si el
      nombre no tiene letras o lleva `:`.
    - El `PUT` de la marca responde `{ ok: true }`, no la marca. Su `GET` es
      público (lo usa la pantalla de entrada).
    - Los errores de validación de `parseBody` son `422` con código
      `invalid_body`.
    - Los colores `brand` son `var(--accent)`: un modificador de opacidad
      (`bg-brand/40`) no genera ninguna clase. Usa los tokens enteros.
    - Los temas oscuros dibujan el acento en una variante más clara: el
      mismo color guardado da un `--accent` distinto en un tema claro y en
      uno oscuro.
    - Solo **una** prueba carga la ruta del contexto del cerebro
      (`bot-context-recordatorios`), y simula la base **en cola**
      (`dbState.queue.shift()`): una lectura nueva en la ruta le desordena
      la cola. Por eso `plantillasEnviadas` se simula por módulo (T25).
    - El panel de «Disponibilidad» escribe las horas con raya
      («10:00–12:00»), y una ausencia de varios días es **una** entrada.
    - El registro público se cierra en cuanto existe una organización: los
      guiones que crean su propio propietario (`e2e-alta-manual`,
      `e2e-cuenta-de-mensajes`, `e2e-apariencia`, `e2e-favicon`) necesitan
      **cada uno una base nueva**.

## Entorno de pruebas

El de la 075, sin cambios: app en `http://localhost:3260`, base
`vocero_075_e2e`, entorno `.env.e2e-075` con secretos nuevos, Postgres local
en `127.0.0.1:5432`, Chromium ya descargado. Detalle en
[e2e.md § 2](e2e.md#2-entorno-y-bibliotecas). La Q01 lo deja listo.

## Orden y paralelismo

```text
ENTREGA 1 — rama 081-ajustes-piloto-oral10-2
Q01 ─ T00 ─┬─ T01 [P] ─┐
           ├─ T02 [P] ─┼─ T04 ─ T05 ─ T06 ─ T07 ─ T08 ─ T09 ─ T10 ─ Q02      (H1)
           ├─ T03 [P] ─┘
           ├─ T11 [P] ─ T12 ─ T13 ──────────── T14 (tras T10) ─ Q03          (H2)
           └─ T15 [P] ─ T16 ─ T17 ──────────── T18 (tras T14) ─ Q04          (H3)
Q02 + Q03 + Q04 ─ T19 ─ Q05                                                  (H4)
Q05 ─ O01 ─ O02                                                              (H5)

ENTREGA 2 — rama 081b-quien-atiende (se crea después de la O01)
O01 ─ Q06 ─┬─ T20 [P] ─ T21 ─ T22 ─ T23 ─ T24 ─ Q07                          (H6)
           └─ T25 [P] ───────────────── T26 (tras T24) ─ Q08                 (H7)
Q07 + Q08 ─ T27 ─ Q09                                                        (H8)
O03 (encargo a Nea: puede empezar en cuanto el dueño lo apruebe)
Q09 + O03 ─ O04 ─ O05                                                        (H9)
```

- **Entrega 1.** Las tres líneas de código (H, P, M) no comparten archivos
  de `src/`: se pueden escribir a la vez. **El guion
  `scripts/e2e-ajustes-piloto.mjs` es un solo archivo**: lo crea T10 y lo
  amplían, en este orden, T14 y T18. Ninguna de las tres es [P].
- **Entrega 2.** `src/components/contacts/start-conversation.tsx` y
  `contacts-client.tsx` los dejó preparados T12 y los amplía T23. **El guion
  `scripts/e2e-quien-atiende.mjs`** lo crea T24 y lo amplía T26.
- **Necesitan la app y la base, y van solas**: todas las `Q`.
- **La Entrega 2 no empieza hasta que la Entrega 1 está fusionada** en
  `codex/coolify-deploy` (O01): su rama sale de ahí.

## Hitos

| Hito | Entrega | Se puede enseñar |
|---|---|---|
| H1 | 1 | El horario de la semana se edita en «Disponibilidad»; las direcciones viejas llegan ahí. |
| H2 | 1 | La plantilla se ve como la va a leer la persona, en Contactos y en la Bandeja. |
| H3 | 1 | El color de acento se cambia en Apariencia. |
| H4 | 1 | La Entrega 1, toda en verde, con bandera e interruptor apagados, y documentada. |
| H5 | 1 | La Entrega 1 en Oral 10. |
| H6 | 2 | «Quién atiende la respuesta»: Agente o Yo. |
| H7 | 2 | El contexto del cerebro trae la plantilla enviada. |
| H8 | 2 | La Entrega 2, toda en verde y documentada. |
| H9 | 2 | La Entrega 2 y la versión nueva de Nea en Oral 10. |

---

# Entrega 1

## Fase 0 · Entorno y preparación

- [x] **Q01** [E1] · Entorno de verificación y línea base. *Necesita: la rama `081-ajustes-piloto-oral10-2` creada, con el commit de la spec que deja quien orquesta*
  1. `git branch --show-current` → `081-ajustes-piloto-oral10-2`.
     `git status --short` → vacío. (Si sale `?? specs/081-ajustes-piloto-oral10-2/`
     o `M specs/README.md`, falta el commit de la spec: es de quien
     orquesta. Para y avisa; no lo hagas tú.)
     `git log --oneline -1 -- specs/081-ajustes-piloto-oral10-2 | wc -l | tr -d ' '` → `1`.
     `mkdir -p scratch; test -f scratch/base-081.txt || git rev-parse HEAD > scratch/base-081.txt; cat scratch/base-081.txt`
     → un hash de 40 caracteres: el commit del que parte la Entrega 1. Si el
     archivo ya existe, no lo pises.
  2. `pmset -g batt | head -1` → contiene `AC Power`.
  3. `test -d node_modules || pnpm install --frozen-lockfile` → sale 0.
     `pg_isready -h 127.0.0.1 -p 5432` → `accepting connections`.
  4. **Ayudantes.** `ls scratch/base-075.sh scratch/app-075.sh scratch/parar-075.sh scratch/url-075.sh scratch/correr-075.sh scratch/preparar-e2e-075.mjs 2>/dev/null | wc -l | tr -d ' '`
     → si no da `6`, crea los que falten copiando su contenido **literal** de
     la [Q01 de la 075](../075-agenda-por-profesional/tasks.md#fase-0--entorno-y-preparación),
     pasos 4 y 6. (El 31 de diciembre de 2026 no estaban en `scratch/` del
     checkout principal: lo normal es tener que crearlos.)
  5. **Entorno.** `test -f .env.e2e-075 && echo ya-existe`. Si no imprime
     nada:

     ```bash
     RAIZ=$(git worktree list --porcelain | head -1 | cut -d' ' -f2)
     node --env-file="$RAIZ/.env" scratch/preparar-e2e-075.mjs
     ```

     → `listo: rol vocero_e2e_075, base vocero_075_e2e, .env.e2e-075 con 24 variables`.
     `git check-ignore -q .env.e2e-075 && echo ignorado` → `ignorado`.
     (El archivo se genera con secretos nuevos; no copia nada de `.env`.)
     **Efecto aceptado**: ese comando cambia la contraseña del rol
     `vocero_e2e_075`, que es **uno solo para toda la máquina**. Los
     `.env.e2e-075` de otros checkouts (los de specs anteriores) dejan de
     servir hasta que se regeneren allí con el mismo comando. Y al revés: si
     más adelante un guion de aquí falla con `password authentication failed`,
     otro checkout regeneró el suyo; borra `.env.e2e-075` y repite este paso.
  6. Crea `scratch/regresion-081.sh` (cada guion sobre una base nueva y la
     app recién levantada; sin guiones en la línea de comandos, corre los
     diez de la Entrega 1):

     ```bash
     #!/bin/sh
     # Uso: sh scratch/regresion-081.sh <prefijo> [guion…]   (sin «e2e-» ni «.mjs»)
     P="$1"; shift
     [ $# -eq 0 ] && set -- profesionales-pantallas disponibilidad-pantallas disponibilidad profesionales-cuenta profesionales-gestion agendar-semana alta-manual cuenta-de-mensajes apariencia favicon
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     for G in "$@"; do
       sh scratch/base-075.sh > /dev/null
       sh scratch/app-075.sh scratch/app-$P-$G.log > /dev/null
       node --env-file=.env.e2e-075 scripts/e2e-$G.mjs > scratch/$P-$G.log 2>&1
       echo "$G exit=$? $(tail -1 scratch/$P-$G.log)"
       # Solo la etiqueta: el detalle tras « — » cambia en cada corrida.
       # Los guiones viejos escriben «✗» o «FALLA» en vez de «FAIL».
       grep -E "^  (FAIL|FALLA|✗) " scratch/$P-$G.log | sed 's/ — .*//' | sort > scratch/$P-$G.fallos
       sh scratch/parar-075.sh > /dev/null; sleep 2
     done
     ```

     Y `scratch/etiquetas-081.mjs` (dice si un guion tiene todas las
     etiquetas de [e2e.md](e2e.md) que empiezan por unas letras):

     ```js
     // Uso: node scratch/etiquetas-081.mjs <guion> <letras>
     //   node scratch/etiquetas-081.mjs scripts/e2e-ajustes-piloto.mjs H   → «29 de 29»
     import { readFileSync } from "node:fs";
     const [, , guion, letras] = process.argv;
     // Solo § 4.1 y § 4.2: la § 4.3 habla de etiquetas de otros guiones.
     const md = readFileSync("specs/081-ajustes-piloto-oral10-2/e2e.md", "utf8").split(/^### 4\.3 /m)[0];
     const codigo = readFileSync(guion, "utf8");
     const etiquetas = [...md.matchAll(/^\| `([A-Z]\d+ [^`]+)`/gm)].map((m) => m[1]).filter((e) => letras.includes(e[0]));
     const faltan = etiquetas.filter((e) => !codigo.includes(e));
     for (const e of faltan) console.log("FALTA", e);
     console.log(`${etiquetas.length - faltan.length} de ${etiquetas.length}`);
     process.exit(faltan.length ? 1 : 0);
     ```

  7. `sh scratch/base-075.sh` → `base nueva vocero_075_e2e` y
     `migrations applied successfully`.
  8. Gate, con la app parada:
     `pnpm typecheck && pnpm lint && pnpm test > scratch/q01-test.log 2>&1; echo "exit=$?"; grep -E "Test Files|Tests " scratch/q01-test.log`
     → `exit=0`. `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0`.
  9. **Línea base**: `sh scratch/regresion-081.sh q01` → diez líneas
     `<guion> exit=… <resumen>`. No hace falta que estén en verde: las `Q`
     siguientes se comparan con esto.
     `ls scratch/q01-*.fallos | wc -l | tr -d ' '` → `10`.
  10. `sh scratch/parar-075.sh` → `0`. `git status --short` → vacío.
  - **Evidencia**: el hash de `scratch/base-081.txt` y las diez líneas del
    paso 9.
  - **Hecho el 31 de diciembre de 2026**: base `823723f`; gate y build en 0 (4631 pruebas). La línea base se corrió después de escribir el código, en una copia aparte de ese commit: `profesionales-pantallas` 103/103, `disponibilidad-pantallas` 39/39, `disponibilidad` 69/69, `profesionales-cuenta` 40/40, `profesionales-gestion` 75/75, `agendar-semana` 88/88, `alta-manual` 14/14, `cuenta-de-mensajes` 36/36, `favicon` 21/21; `apariencia` sale 1 sobre base nueva en los dos commits (espera una conversación en la Bandeja y no hay).

- [x] **T00** [E1] · Confirmar lo que el plan cita del código. *Necesita: Q01*
  - **Entrega** · archivo: este (`specs/081-ajustes-piloto-oral10-2/tasks.md`: la línea «Comprobado…» bajo la tabla y, si algo cambió, la celda «Hoy es») y, si cambia algo, `plan.md` o `e2e.md` de esta carpeta · prueba: la línea «Comprobado…» tiene fecha y hash · commit `docs(081): comprobado lo que el plan cita del código`
  - **Qué hacer**
    1. Todas las filas ya traen su respuesta: las abrió quien escribió el
       plan y las contrastó un revisor independiente el 31 de diciembre de
       2026, en el commit `23a23f9`. Corre cada comando de «Cómo» y compara
       con «Hoy es».
    2. Si todo coincide: escribe bajo la tabla
       `Comprobado el <fecha> en <hash corto de HEAD>: sin cambios.`
    3. Si una fila ya no coincide: corrige la celda, corrige el plan (o
       e2e.md) en este mismo commit, y dilo en esa línea
       (`…: cambió N7 — <qué>`). Si el cambio rompe una tarea, para y avisa.
    4. Las filas marcadas `2` son de la Entrega 2: confírmalas igual ahora.
       La Q06 las vuelve a correr cuando empiece la Entrega 2.

    | # | E | Qué | Cómo | Hoy es | Consecuencia |
    |---|---|---|---|---|---|
    | N1 | 1 | Cómo dice `FranjaDto` que una franja atiende «Todo» | `grep -n "servicioIds" src/lib/agenda-profesionales.ts` | `servicioIds: string[] \| null`. Solo `null` es «Todo»; `[]` es «Solo algunos…» sin nada marcado | T01 compara con `servicioIds`; `null` y `[]` son distintos |
    | N2 | 1 | Si «Cada semana» se ve en 390 px | `grep -n "min-\[800px\]:block" src/components/agenda/disponibilidad/panel-profesionales.tsx` | Una línea: el `ul` de la lista de doctores (`hidden … min-[800px]:block`). Bajo 800 px solo se esconde esa lista; «Cada semana» sigue a la vista, debajo del calendario | T05 **no** duplica el botón en la cabecera del teléfono |
    | N3 | 2 | Firma de `leerTrabajo` | `grep -n "export async function leerTrabajo" -A 4 src/server/trabajo/estado.ts` | `leerTrabajo(organizationId, conversationId, db = getDb())`; `db` acepta la transacción | T21 la llama con la transacción dentro del candado |
    | N4 | 2 | Qué recibe la cuenta de un doctor en el `POST` de `start-conversation` | `grep -c "noParaProfesional" "src/app/api/contacts/[id]/start-conversation/route.ts"` | `0`: no hay guarda explícita. Recibe `404` «Contacto no encontrado», porque `contactoVisible` es falso para su política vacía. El mapa de rutas dice `"403"` y pasa porque el guion de la cuenta acepta `403` o `404` en las mutaciones | El `POST` **sigue sin** `noParaProfesional` (`404`, como hoy); el `GET` nuevo sí la lleva (`403` exacto) |
    | N5 | 2 | Qué pruebas cargan la ruta del contexto del cerebro | `grep -ln "api/bot/context/route" tests/unit/*.test.ts` | Dos archivos: `bot-context-recordatorios.test.ts` (la importa y simula la base en cola) y `profesionales-contexto.test.ts` (solo lee su texto fuente) | Solo `bot-context-recordatorios` necesita el `vi.mock` de T25 |
    | N6 | 2 | Cómo se pide el contexto y cómo contesta el cerebro | `grep -n "bot/context" scripts/e2e-profesionales-cerebro.mjs \| head -2; grep -n '"/api/bot/messages"' scripts/lib/cerebro-falso.mjs` | Contexto: `` cerebro(`/api/bot/context?conversationId=${hilo}`) ``. Respuesta del agente: `POST /api/bot/messages { conversationId, text }` | Las copia T26 |
    | N7 | 1 | Cómo se crea y se desactiva un doctor por la API | `grep -n '"/api/agenda/profesionales"' scripts/e2e-profesionales-gestion.mjs \| head -2; grep -n "activo: false" scripts/e2e-profesionales-gestion.mjs` | `POST /api/agenda/profesionales { nombre, especialidadIds, orden? }` → `201 { profesional }`. `PATCH /api/agenda/profesionales/{id} { activo: false }` → `200` | Las usa T10 (`INACTIVO`) |
    | N8 | 1 | Guiones que rellenan huecos de plantilla por la pantalla | `grep -rn "Valor de" scripts tests/e2e` | Tres líneas: `tests/e2e/us6-templates.md` (un guion manual; lo actualiza T19) y dos de `scripts/e2e-panel-contacto.mjs` («Valor de Alergia»: es la ficha del contacto, **no** una plantilla) | Ningún `scripts/*.mjs` cambia por P |
    | N9 | 1 | Llaves de `C.prof` y qué día usar | `grep -n "ruiz:\|gomez:\|perez:" scripts/lib/profesionales-e2e.mjs` | `ruiz`, `gomez`, `perez`. `ruiz` atiende de lunes a viernes en dos turnos; el sábado está libre y el negocio abre (08:00–18:00); el domingo el negocio cierra | `DOC = C.prof.ruiz`, `OTRO = C.prof.gomez`; `H3` usa el sábado y el aviso de fuera de horario, el domingo |
    | N10 | 1 | Ancho del menú lateral | `grep -n "w-\[76px\]" src/components/app-nav.tsx` | 76 px desde `lg` | La cuenta de plan § 3.1 vale |
    | N11 | 2 | Cómo recibe `params` el handler | `grep -n "withAuth\|ctx.params" "src/app/api/contacts/[id]/start-conversation/route.ts"` | `withAuth(async (session, req: Request, ctx: Params) => { const { id } = await ctx.params; …` | T22 escribe el `GET` con la misma forma |
    | N12 | 2 | Qué evento publica el CRM cuando cambia quién atiende | `grep -n "conversation.updated" src/server/trabajo/operar.ts` | `publish(organizationId, { type: "conversation.updated", data: { conversation: { id: conversationId } } })` | T21 publica el mismo, con `publicarEnHilo` |
    | N13 | 1 | Qué esperan los guiones tras entrar a la dirección de la semana | `grep -n "/semana" scripts/e2e-profesionales-pantallas.mjs scripts/e2e-disponibilidad-pantallas.mjs` | Tres líneas. `profesionales-pantallas`: una visita seguida de esperar el botón «Retirar solicitud» (**no cambia**) y una espera de la ruta vieja con un `h1` (fila `P3 …`: **cambia**). `disponibilidad-pantallas`: una espera de `` `${VISTA}/semana` `` con un encabezado (fila `L5 la cuenta del doctor…`: **cambia**) | Las dos que cambian están en [e2e.md § 4.3](e2e.md#43-guiones-existentes-entrega-1); T09 |
    | N14 | 1 | Cómo corren los guiones que crean su propio propietario | `grep -n "APP_BASE_URL" scripts/e2e-alta-manual.mjs scripts/e2e-cuenta-de-mensajes.mjs scripts/e2e-apariencia.mjs scripts/e2e-favicon.mjs` | Los cuatro leen `APP_BASE_URL` (por defecto, el puerto 3000) y registran su propio propietario | Se corren con `node --env-file=.env.e2e-075 …`, **cada uno sobre una base nueva**: `regresion-081.sh` ya lo hace |
    | N15 | 1 | Quién usa el `id` del título del editor | `grep -n "horario-semana" src/components/agenda/horario-profesional.tsx` | Dos líneas: el `h4` (`id="horario-semana"`) y el `fieldset` (`aria-labelledby="horario-semana"`). Nadie más lo usa | T04 quita el `h4` y pone `aria-label="Horario de la semana"` en el `fieldset` (plan § 3.2) |
    | N16 | 1 | Si la ruta de franjas devuelve `profesional` tal cual | `grep -n "buscarProfesional" "src/app/api/agenda/profesionales/[id]/franjas/route.ts"` | Sí: devuelve lo que lee `buscarProfesional` | Con T03, esa ruta también trae `activo` (contrato § 1) |
    | N17 | 1 | Cómo se llama la función de la página vieja del editor | `grep -rn "HorarioProfesional" "src/app/(app)"` | Cinco líneas, en las dos páginas; una es `export default async function HorarioProfesionalPage` | T08 comprueba con `grep "<HorarioProfesional"`, no con el nombre suelto |
    | N18 | 2 | Los mapas de rutas del rol doctor | `grep -n "^export const .*_ROL_PROFESIONAL\|contacts/\[id\]/start" scripts/lib/profesionales-rutas.mjs` | Dos mapas: `RUTAS_ROL_PROFESIONAL` (los `GET`; llaves sin método) y `MUTACIONES_ROL_PROFESIONAL` (llaves `"POST /…"`); el `POST` de `start-conversation` ya está en el segundo | T22 añade **una** fila al primero (regla 7) |
    | N19 | 1 | Qué roles acepta el equipo | `grep -n "rolesDeEquipo" src/lib/equipo.ts \| head -1` | `["owner", "supervisor", "member", "profesional"]` | El «no propietario» de `M3` y `M6` es un supervisor (`SUP`) |
    | N20 | 1 | Cómo se llama el contacto abierto en Contactos | `grep -n "escribiendo" src/components/contacts/contacts-client.tsx \| head -3` | `const [escribiendo, setEscribiendo] = useState<ContactDto \| null>(null)` | T12 pasa `nombreContacto={escribiendo.name}` |
    | N21 | 1 | La frase del acento en «Tema» | `grep -c "marca se queda en todos" src/components/settings/apariencia-client.tsx` | `1`. La frase está partida en dos líneas del archivo («…El acento de tu» / «marca se queda en todos.») | T16 comprueba con ese trozo, no con la frase entera |
    | N22 | 2 | Los códigos de error de `sendTemplate` | `grep -n "^export class TemplateError" -A 7 src/server/whatsapp/templates.ts` | `TemplateError` con `not_connected`, `reconnect_required`, `invalid`, `not_found`, `meta_error`, `meta_unavailable` | No cambian; la ruta los traduce con el `catch` de hoy (contrato § 2.2) |

    Comprobado el 31 de diciembre de 2026 en `823723f`: sin cambios.

  - **Hecho cuando**: la línea «Comprobado…» tiene fecha y hash, y ninguna
    celda contradice al código.

## Fase 1 · El horario en Disponibilidad [H1–H11] — hito H1

- [x] **T01** [E1] [P] · Saber si el horario tiene cambios sin guardar. *Necesita: T00* [H5]
  - **Hecho**: `d6acc98` · casos de `ajustes-piloto-horario.test.ts` en verde.
  - **Entrega** · archivos: `src/lib/copiar-horario.ts`, `tests/unit/ajustes-piloto-horario.test.ts` (nuevo) · commit `feat(081): saber si el horario tiene cambios sin guardar`
  - **Casos con nombre**: `081 H5 un horario igual en otro orden no tiene cambios` · `081 H5 cambiar una hora es un cambio` · `081 H5 cambiar lo que atiende una franja es un cambio` · `081 H5 Solo algunos sin nada marcado no es Todo`
  - **Qué hacer**: añade `hayCambiosDeHorario(original, actual)` con la
    firma y la clave de [plan § 3.3](plan.md). El tipo es `FranjaDto`, que
    el archivo ya importa. El trozo «atiende» de la clave sale de
    `servicioIds`: `"todo"` si es `null`; si es una lista, sus ids ordenados
    y unidos con `,` (una lista vacía da la cadena vacía, que no es
    `"todo"`).
  - **Prueba**: los cuatro casos, más: dos listas vacías → `false`; una
    franja de más → `true`; los mismos `servicioIds` en otro orden → `false`.
  - **Hecho cuando**: `pnpm test tests/unit/ajustes-piloto-horario.test.ts` verde.

- [x] **T02** [E1] [P] · La hoja compartida. *Necesita: T00*
  - **Hecho**: `4a87951` · gate en verde; las hojas de fechas y de la semana usan `Hoja`.
  - **Entrega** · archivos: `src/components/agenda/disponibilidad/hoja.tsx` (nuevo), `src/components/agenda/disponibilidad/formulario-fechas.tsx` · prueba: typecheck; la conducta la comprueban `L9` (guion de la 078) y `H1`, `H10` en la Q02 · commit `refactor(081): la hoja lateral de Disponibilidad, compartida`
  - **Qué hacer**
    1. Mueve `Marco` de `formulario-fechas.tsx` a `hoja.tsx` como `Hoja`,
       con la firma de [plan § 3.1](plan.md). Con `tamano="normal"` (o sin
       la prop) la cadena de clases del `<aside>` es **la de hoy, carácter
       por carácter**.
    2. Con `tamano="amplio"`, la cadena **literal** del bloque de plan
       § 3.1. Cópiala entera: no lleva ninguna clase `lg:`.
    3. En `formulario-fechas.tsx`: importa `Hoja`, sustituye los dos usos de
       `Marco` y borra su definición y los `import` que queden sin usar. Sus
       exportaciones no cambian.
  - **Hecho cuando**
    - `grep -c "function Marco" src/components/agenda/disponibilidad/formulario-fechas.tsx` → `0`.
    - La cadena de hoy está intacta en el archivo nuevo:
      `grep -cF "$(git show $(cat scratch/base-081.txt):src/components/agenda/disponibilidad/formulario-fechas.tsx | grep -o 'fixed inset-x-0[^"]*')" src/components/agenda/disponibilidad/hoja.tsx` → `1`.
    - `grep -c "min-\[800px\]:w-\[460px\]" src/components/agenda/disponibilidad/hoja.tsx` → `1`.
    - El gate en verde.

- [x] **T03** [E1] [P] · La lectura dice si el doctor está activo y a dónde va la hoja. *Necesita: T00* [H7, H9]
  - **Hecho**: `76619d0` · casos de `ajustes-piloto-horario-ruta.test.ts` en verde; ninguna prueba de otra spec tuvo que cambiar.
  - **Entrega** · archivos: `src/lib/calendario-disponibilidad.ts`, `src/server/agenda/profesionales/horario-http.ts`, `src/server/agenda/profesionales/fechas.ts`, `tests/unit/ajustes-piloto-horario-ruta.test.ts` (nuevo) · commit `feat(081): la disponibilidad dice si el doctor está activo`
  - **Casos con nombre**: `081 H7 la ruta de la hoja lleva doctor y accion` · `081 H7 sin doctor la ruta es la de la cuenta propia`
  - **Qué hacer**
    1. `rutaDeLaSemana(profesionalId?)` en
       `src/lib/calendario-disponibilidad.ts`, como en
       [plan § 3.6](plan.md). El id va con `encodeURIComponent`.
    2. `buscarProfesional` (`horario-http.ts`): añade
       `activo: profesional.activo` al `select` y al tipo de retorno.
    3. `fechas.ts`: `DisponibilidadDto.profesional` pasa a
       `{ id; nombre; activo }`; y `editarSemanal` pasa a
       `rutaDeLaSemana(profesionalId)` (hoy depende de `puedo`).
    4. `pnpm typecheck`: si alguna prueba o ruta arma un `{ id, nombre }` a
       mano para ese tipo, añádele `activo: true`. Es el único cambio
       permitido en pruebas de otras specs; anota cuáles en la entrega.
  - **Hecho cuando**: la prueba nueva en verde;
    `grep -c 'settings/profesionales/\${' src/server/agenda/profesionales/fechas.ts` → `0`
    (hoy `1`); el gate en verde.

- [x] **T04** [E1] · El editor pasa a ser el contenido de la hoja. *Necesita: T01, T03* [H2, H3, H4, H6]
  - **Hecho**: `af34e79` · gate en verde; tras guardar se dan por guardadas las franjas enviadas, para que cerrar enseguida no pregunte. Después, `31e6e99`: una lectura tardía ya no pisa lo escrito.
  - **Entrega** · archivo: `src/components/agenda/horario-profesional.tsx` · prueba: typecheck; la conducta, en T09 y T10 · commit `feat(081): el editor del horario cabe en la hoja y avisa al guardar`
  - **Qué hacer** — todo está en [plan § 3.2](plan.md); en este orden:
    1. **Props.** Dos nuevas, opcionales: `onGuardado` y `onSucio`. No hay
       una prop de «modo hoja»: después de la 081 el componente solo vive en
       la hoja.
    2. **Distribución.** La raíz (`<div className="space-y-4">`) pasa a las
       tres cajas de plan § 3.2: una columna, una zona que desplaza y un
       pie. **Al pie** van, tal como están hoy, los tres bloques que hoy
       quedan justo encima de la sección «No atiende»: el
       `<p role="alert">` de `errorGuardar`, el `<p role="status">` de
       `aviso` y el `div` del botón «Guardar». **Todo lo demás** va en la
       zona que desplaza. El `Dialogo` de las citas fuera se queda donde
       está, al final. Los dos retornos tempranos («Cargando…» y el del
       error con «Reintentar») llevan `p-4`.
    3. **El título.** Borra el `h4` «Horario de la semana»
       (`id="horario-semana"`). En el `fieldset`, cambia
       `aria-labelledby="horario-semana"` por
       `aria-label="Horario de la semana"`.
    4. **Cada día**: la clase `grid gap-2 py-3 sm:grid-cols-[7rem_minmax(0,1fr)]`
       pasa a `grid gap-2 py-3`.
    5. **Quita la sección «No atiende»** entera: su `h4`, «Ausencias por
       venir», los «Quitar» (`DELETE /api/agenda/ausencias/{id}`) y el
       enlace «Agregar ausencia». Borra el estado y los `import` que queden
       sin usar. El tipo `Horario` conserva `ausencias`.
    6. `Horario.profesional` pasa a `{ id; nombre; activo: boolean }`.
    7. **`onGuardado?.()`** tras el `PUT` real con `200`, con `202`, y tras
       «Retirar solicitud» con éxito.
    8. **`onSucio`.** En `cargar()`, en la misma línea donde hoy se hace
       `setFilas(conClaves(soloDeLaLista(h.json.franjas, suyos)))`, guarda
       esa misma lista **ya filtrada** (`soloDeLaLista(...)`, sin las
       claves) en un estado nuevo `cargadas`. Un `useEffect` llama
       `onSucio?.(hayCambiosDeHorario(cargadas, sinClaves(filas)))`
       (`sinClaves` ya existe en el archivo: es lo que usa `guardar` para
       armar el `PUT`). No hace falta nada más para «después de guardar»:
       `cargar()` ya se vuelve a llamar tras un `200`, un `202` y «Retirar
       solicitud».
    9. **No cambies** ningún `aria-label`, texto de botón ni mensaje de los
       que lista plan § 3.2 bajo «No cambian».
  - **Hecho cuando**
    - `grep -c "Agregar ausencia\|Ausencias por venir" src/components/agenda/horario-profesional.tsx` → `0`.
    - `grep -c "horario-semana" src/components/agenda/horario-profesional.tsx` → `0`.
    - `grep -c 'aria-label="Horario de la semana"' src/components/agenda/horario-profesional.tsx` → `1`.
    - `grep -c "Copiar horario de…" src/components/agenda/horario-profesional.tsx` → `2` (como hoy).
    - `grep -c "sm:grid-cols-\[7rem" src/components/agenda/horario-profesional.tsx` → `0`.
    - El gate en verde.

- [x] **T05** [E1] · Abrir la hoja desde «Cada semana». *Necesita: T02, T03, T04* [H1, H3, H4, H7]
  - **Hecho**: `4e87a42` · gate en verde; filas H1, H3, H4 y H7 del guion.
  - **Entrega** · archivos: `src/components/agenda/disponibilidad/panel-profesionales.tsx`, `src/components/agenda/disponibilidad/disponibilidad-client.tsx`, `src/app/(app)/bookings/disponibilidad/page.tsx` · prueba: typecheck; la conducta, en T10 · commit `feat(081): el horario de la semana se edita en Disponibilidad`
  - **Qué hacer** — [plan § 3.4](plan.md):
    1. `PanelProfesionales`: la prop `editarSemanal: string | null` pasa a
       `onEditarSemanal: (() => void) | null`. En `CadaSemana`, el `Link` es
       ahora `<button type="button">` con el mismo texto («Editar horario
       semanal») y las mismas clases. Quita el `import` de `Link` si queda
       sin usar.
    2. **El botón existe una sola vez**: no lo añadas en la cabecera del
       teléfono (T00, fila N2).
    3. `DisponibilidadClient`: prop nueva `abrirSemana: boolean`; estado
       `semana` (plan § 3.3; en esta tarea basta `abierta`) y una función
       `cerrarSemana()` que lo deja en `{ abierta: false, sucia: false }`;
       abre la hoja
       **una vez** cuando llegan los datos del doctor elegido, con un `ref`
       igual al que ya existe para `abrirNoAtiende` (`porAbrir`).
    4. Dibuja la hoja como en plan § 3.4 (`<Hoja … tamano="amplio">` con
       `<HorarioProfesional key={elegido} … onGuardado={recargar} />`).
       **Dónde**: justo después del bloque
       `{formulario && deElegido && (<FormularioFechas … />)}`, como hermano
       suyo dentro del mismo `div` (el que lleva `min-[800px]:flex-row`):
       así, desde 1280 px, la hoja es la última columna de esa fila. Las dos
       hojas no conviven: abrir la del horario cierra la de fechas
       (`cerrar()`), y abrir la de fechas cierra la del horario.
    5. El relleno `max-[799px]:pb-[65dvh]` sigue dependiendo solo del
       formulario de fechas; la hoja del horario no lo activa.
    6. La página: `abrirSemana={params.accion === "semana"}`, junto a
       `abrirNoAtiende`.
    7. El tipo `Disponibilidad.profesional` del cliente gana
       `activo: boolean`.
  - **Hecho cuando**: `grep -c "editarSemanal=" src/components/agenda/disponibilidad/disponibilidad-client.tsx`
    → `0` (hoy `1`); `grep -c 'tamano="amplio"' src/components/agenda/disponibilidad/disponibilidad-client.tsx`
    → `1`; el gate en verde.

- [x] **T06** [E1] · Cambios sin guardar. *Necesita: T05* [H5]
  - **Hecho**: `af524b3` · `grep` → `1`; filas H5 del guion. Al seguir editando se suelta el día tocado en el calendario. Después, `56e1c10`: el `close` atrasado del diálogo ya no cierra la pregunta.
  - **Entrega** · archivo: `src/components/agenda/disponibilidad/disponibilidad-client.tsx` · prueba: typecheck; la conducta, las siete filas `H5 …` de T10 · commit `feat(081): la hoja del horario pregunta antes de descartar cambios`
  - **Qué hacer** — [plan § 3.3](plan.md), punto por punto:
    1. `semana.sucia` (lo pone `onSucio`) y `porConfirmar`.
    2. `intentar(accion)`: si la hoja está abierta y sucia, guarda la acción
       y muestra el diálogo; si no, la ejecuta.
    3. Pasan por `intentar` tres cosas, y cada una se envuelve **en un solo
       sitio**:
       - **Abrir el formulario de fechas.** Hoy todo pasa por una función,
         `abrir(apertura, dias)` (la llaman `agregar`, `abrirEntrada`,
         «Seguir» y `FormularioFechas`). Renombra su cuerpo a
         `abrirDeVerdad` (que además cierra la hoja del horario) y deja
         `abrir` como `(apertura, dias) => intentar(() => abrirDeVerdad(apertura, dias))`.
         Así no hay que tocar ninguna de sus llamadas.
       - **Cambiar de doctor.** En `elegir(id)`, después de
         `if (id === elegido) return;`, el resto del cuerpo va dentro de
         `intentar(() => { … })`.
       - **Cerrar la hoja del horario**: su `onCerrar` es
         `() => intentar(cerrarSemana)`.
    4. El diálogo: `Dialogo` de `src/components/agenda/catalogo-ui.tsx`
       (el archivo ya importa `pedir` de ahí):
       `<Dialogo abierto={porConfirmar !== null} nombre="Cambios sin guardar" onCerrar={() => setPorConfirmar(null)}>`,
       con el texto y los dos botones de
       [e2e.md § 5](e2e.md#5-textos-de-pantalla). «Seguir editando» pone
       `porConfirmar` en `null`; «Descartar cambios» ejecuta la acción
       guardada (la acción **cruda**, sin volver a pasar por `intentar`) y
       después pone `porConfirmar` en `null`. `Dialogo` llama a `onCerrar`
       también cuando se cierra con Esc.
    5. **Esc.** El `useEffect` que hoy hace
       `e.key === "Escape" && cerrar()`: (a) no hace nada si
       `document.querySelector("dialog[open]")` encuentra algo; (b) si va a
       abrir la pregunta, llama antes `e.preventDefault()`; (c) con la hoja
       del horario abierta, Esc pasa por `intentar` igual que «Cerrar».
  - **Hecho cuando**: `grep -c "Descartar cambios" src/components/agenda/disponibilidad/disponibilidad-client.tsx`
    → `1`; `grep -c 'dialog\[open\]' src/components/agenda/disponibilidad/disponibilidad-client.tsx`
    → `1`; el gate en verde.

- [x] **T07** [E1] · Un doctor inactivo se abre por enlace. *Necesita: T06* [H9]
  - **Hecho**: `36ad18e` · filas H9 del guion. `diasSemana` sale de su `semanal` (plan § 3.5 corregido); con la hoja abierta no se cambia de doctor aunque salga de la lista; si el doctor del enlace da 404 o 403, no se abre la hoja de otro.
  - **Entrega** · archivo: `src/components/agenda/disponibilidad/disponibilidad-client.tsx` · prueba: typecheck; la conducta, las cuatro filas `H9 …` de T10 · commit `feat(081): Disponibilidad abre a un doctor inactivo por enlace`
  - **Qué hacer** — [plan § 3.5](plan.md):
    1. **Conservar al elegido que vino de la dirección.** Un `ref` nuevo,
       `inicialDescartado = useRef(false)`.
       - En `cargarLista`, la línea que hoy hace
         `setElegido((previo) => (profesionales.some((p) => p.id === previo) ? previo : (profesionales[0]?.id ?? null)))`
         conserva `previo` también cuando
         `previo === profesionalInicial && !inicialDescartado.current`.
       - En `cargarDatos`, donde hoy hace `if (!r.ok) return setError(r.message)`:
         si `r.status` es `404` o `403`, `elegido === profesionalInicial` y
         `!inicialDescartado.current`, entonces
         `inicialDescartado.current = true` y `void cargarLista()` (que ahora
         sí lo cambia por el primero de la lista, o por `null` si está
         vacía), en vez de mostrar el error. (`pedir` devuelve `status`.)
    2. **El estado vacío.** La condición que hoy dibuja «Sin doctores»
       (`lista?.length === 0`) pasa a `lista?.length === 0 && elegido === null`.
    3. Con `deElegido.profesional.activo === false`: el aviso «Inactivo: no
       se ofrece hasta que lo actives.» (`role="status"`) encima del
       calendario; y la lista que reciben el panel y el selector del
       teléfono lleva una entrada más para él, al final, con el nombre
       seguido de « · inactivo» (los demás campos, como en plan § 3.5).
    4. Al elegir otro doctor, esa entrada desaparece sola (ya no es el
       elegido).
  - **Hecho cuando**: `grep -c "Inactivo: no se ofrece hasta que lo actives." src/components/agenda/disponibilidad/disponibilidad-client.tsx`
    → `1`; `grep -c "elegido === null" src/components/agenda/disponibilidad/disponibilidad-client.tsx`
    ≥ `1`; el gate en verde.

- [x] **T08** [E1] · Las direcciones viejas redirigen y Doctores enlaza a Disponibilidad. *Necesita: T05* [H7, H8, H11]
  - **Hecho**: `8509c8f` · filas H7 y H8 del guion.
  - **Entrega** · archivos: `src/app/(app)/settings/profesionales/[id]/page.tsx`, `src/app/(app)/bookings/disponibilidad/semana/page.tsx`, `src/components/agenda/profesionales-client.tsx` · prueba: typecheck; la conducta, `H7 …` y `H8 …` de T10 y los guiones sin bandera en la Q05 · commit `feat(081): el editor viejo redirige a Disponibilidad`
  - **Qué hacer** — [plan § 3.6](plan.md):
    1. Las dos páginas: **las mismas guardas, en el mismo orden**
       ([contrato § 1.1](contracts/ajustes-piloto.md#11-páginas)), y al
       final `redirect(rutaDeLaSemana(id))` /
       `redirect(rutaDeLaSemana())`. `notFound()` sin bandera sigue siendo
       lo primero. Borra los `import` que queden sin usar. La función de la
       primera página se sigue llamando `HorarioProfesionalPage`.
    2. `profesionales-client.tsx`: el enlace «Horario» pasa a
       «Disponibilidad» con `href`
       `/bookings/disponibilidad?profesional=<id>` (con
       `encodeURIComponent`, como hoy; sin `accion`).
  - **Hecho cuando**
    - `grep -c "<HorarioProfesional" "src/app/(app)/settings/profesionales/[id]/page.tsx" "src/app/(app)/bookings/disponibilidad/semana/page.tsx"` → `0` en los dos (hoy `1` en cada uno).
    - `grep -rl "<HorarioProfesional" src | wc -l | tr -d ' '` → `1` (`disponibilidad-client.tsx`).
    - `grep -c ">Horario<\|^ *Horario$" src/components/agenda/profesionales-client.tsx` → `0`.
    - El gate en verde.

- [x] **T09** [E1] · Los guiones que entraban al editor. *Necesita: T07, T08*
  - **Hecho**: `70b168d` · los `grep` de «Hecho cuando» dan lo esperado.
  - **Entrega** · archivos: `scripts/e2e-profesionales-pantallas.mjs`, `scripts/e2e-disponibilidad-pantallas.mjs` · prueba: la Q02 · commit `test(081): los guiones del editor entran por la hoja`
  - **Qué hacer**: las dos tablas de
    [e2e.md § 4.3](e2e.md#43-guiones-existentes-entrega-1), fila por fila.
    No cambies ninguna otra fila ni ningún ayudante que no esté en esas
    tablas. La fila de `scripts/lib/profesionales-rutas.mjs` de esa sección
    **no es de esta tarea** (es de T22, Entrega 2).
  - **Hecho cuando**: `node --check` de los dos archivos sale 0;
    `grep -c "P3 Mi disponibilidad abre la hoja de su horario" scripts/e2e-profesionales-pantallas.mjs`
    → `1`; `grep -c "L5 cada semana es de solo lectura y abre la hoja del horario\|L5 la cuenta del doctor edita su semana en la hoja\|U4 el editor semanal ya no lista ausencias" scripts/e2e-disponibilidad-pantallas.mjs`
    → `3`; `git diff --stat -- scripts/lib | wc -l | tr -d ' '` → `0`.

- [x] **T10** [E1] · Guion nuevo: arnés y sección `horario`. *Necesita: T09*
  - **Hecho**: `6f4f5af` · 29 de 29 etiquetas; 29 `ok("H…`.
  - **Entrega** · archivos: `scripts/e2e-ajustes-piloto.mjs` (nuevo), `package.json` (una línea) · prueba: la Q02 · commit `test(081): guion de ajustes del piloto, sección horario`
  - **Qué hacer**
    1. Arnés. Copia la cabecera de `scripts/e2e-disponibilidad-pantallas.mjs`
       (los `import`, `visitar`, cómo abre el navegador y cómo termina) y
       ajústala a [e2e.md § 2 y § 3](e2e.md#2-entorno-y-bibliotecas):
       `guardias({ profesionales: true })`, `prepararBase()`,
       `prepararCatalogo()`, `prepararHorarios()`, `encenderModo()`;
       `const PEDIDAS = secciones(["horario", "plantilla", "acento"])`; un
       `if (PEDIDAS.includes("horario")) { … }` por sección (las dos que
       faltan, vacías, con un comentario `// T14` y `// T18`); `resumen()`
       al final; un `finally` que cierra el navegador y deja lo que dice
       e2e.md § 1 («Lo que cada guion deja como estaba»).
    2. Los ayudantes `hojaLista`, `persona` y `telefono` de
       [e2e.md § 1](e2e.md#1-reglas), tal cual.
    3. Los datos de la sección: `DOC`, `OTRO`, el horario limpio e
       `INACTIVO` ([e2e.md § 3](e2e.md#3-datos)).
    4. Las **29 filas** de la sección `horario` de
       [e2e.md § 4.1](e2e.md#sección-horario), con sus etiquetas tal cual
       (regla 16) y en ese orden.
    5. `package.json`: `"test:e2e:ajustes-piloto": "node --env-file=.env scripts/e2e-ajustes-piloto.mjs"`,
       después de `test:e2e:agendar-semana-pantallas`.
  - **Hecho cuando**: `node --check scripts/e2e-ajustes-piloto.mjs` sale 0;
    `node scratch/etiquetas-081.mjs scripts/e2e-ajustes-piloto.mjs H` →
    `29 de 29`; `grep -c 'ok("H[0-9]* ' scripts/e2e-ajustes-piloto.mjs` → `29`.

- [x] **Q02** [E1] · Hito H1: el horario vive en Disponibilidad. *Necesita: T01–T10*
  1. `git status --short` → vacío. `pmset -g batt | head -1` → `AC Power`.
  2. Gate, app parada:
     `pnpm typecheck && pnpm lint && pnpm build > /dev/null 2>&1 && pnpm test > scratch/q02-test.log 2>&1; echo "exit=$?"`
     → `exit=0`.
  3. `sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q02.log`
     → `health=200`.
     `export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell`
     `for n in 1 2; do SECCIONES=horario node --env-file=.env.e2e-075 scripts/e2e-ajustes-piloto.mjs > scratch/q02-horario-$n.log 2>&1; echo "corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/q02-horario-$n.log) ok=$(grep -c '  OK  H' scratch/q02-horario-$n.log)"; done`
     → dos líneas `exit=0 fallos=0 ok=29`. `sh scratch/parar-075.sh` → `0`.
  4. Los dos guiones tocados, cada uno sobre base nueva:
     `sh scratch/regresion-081.sh q02 profesionales-pantallas disponibilidad-pantallas`
     → dos líneas.
     `for G in profesionales-pantallas disponibilidad-pantallas; do comm -13 scratch/q01-$G.fallos scratch/q02-$G.fallos; done`
     → **no imprime nada** (ningún fallo que no estuviera en la línea base).
  5. Las filas tocadas pasan:
     `grep -c "  OK  D3 \|  OK  D1 el editor cabe en 390 px\|  OK  P3 Mi disponibilidad abre la hoja de su horario\|  OK  S2 la doctora retira su solicitud desde el editor\|  OK  D2 Solo algunos se guarda y se conserva al recargar\|  OK  D4 una franja fuera del horario avisa" scratch/q02-profesionales-pantallas.log`
     → `8`.
     `grep -c "  OK  L5 cada semana es de solo lectura y abre la hoja del horario\|  OK  L5 la cuenta del doctor edita su semana en la hoja\|  OK  U4 el editor semanal ya no lista ausencias" scratch/q02-disponibilidad-pantallas.log`
     → `3`.
     `grep -c "  FAIL L5 \|  FAIL U4 \|  FAIL X1 \|  FAIL X2 \|  FAIL L9 " scratch/q02-disponibilidad-pantallas.log`
     → `0`.
     (Si el primer número es menor que `8` y la fila que falta ya estaba en
     `scratch/q01-profesionales-pantallas.fallos`, no es de la 081: anótalo
     en la evidencia y sigue.)
  6. `git status --short` → vacío.
  - **Evidencia**: las salidas de los pasos 3, 4 y 5.
  - **Hecho el 31 de diciembre de 2026**: `horario` dos veces: `exit=0 fallos=0 ok=29`. Los dos guiones tocados, 103/103 y 39/39, sin fallos nuevos; paso 5: `8`, `3` y `0`. Los pasos 1 y 2 se hicieron juntos con la Q05.

## Fase 2 · La vista previa de la plantilla [P1–P9] — hito H2

- [x] **T11** [E1] [P] · Reglas puras de los campos de una plantilla. *Necesita: T00* [P1, P2, P3, P5, P7]
  - **Hecho**: `f7b41a3` · 50 casos de `ajustes-piloto-plantilla.test.ts` y 15 de `templates.test.ts` en verde.
  - **Entrega** · archivos: `src/lib/templates.ts`, `tests/unit/ajustes-piloto-plantilla.test.ts` (nuevo) · commit `feat(081): los huecos de una plantilla tienen nombre y vista previa`
  - **Casos con nombre**: `081 P2 el hueco tras el saludo es el nombre de la persona` · `081 P2 un hueco repetido es un solo campo` · `081 P3 los demás huecos son Dato N con su pista` · `081 P3 la pista no cruza otro hueco ni un signo de corte` · `081 P3 sin saludo ningún hueco es el nombre` · `081 P7 un nombre sin letras deja el campo vacío` · `081 P1 la vista previa conserva los saltos de línea` · `081 P5 faltantes lista los huecos vacíos`
  - **Qué hacer**: `camposDePlantilla`, `valoresIniciales`, `vistaPrevia` y
    `faltantes`, con las firmas y las reglas de [plan § 4.1](plan.md).
    Importa `primerNombre` de `@/lib/respuestas-rapidas`. No toques
    `renderBody`, `countVariables` ni las demás funciones del archivo.
  - **Prueba**: los ocho casos, más: una tabla `it.each` con cada palabra de
    saludo de plan § 4.1 (en mayúsculas y con tilde también); los tres
    ejemplos de pista del plan, con el texto exacto («Va después de “Tu cita
    es el”», «Va después de “a las”», «Va antes de “tiene cita pendiente”»);
    un texto sin huecos (lista vacía); y «¡Hola, {{1}}!» (signos y coma
    entre el saludo y el hueco).
  - **Hecho cuando**: `pnpm test tests/unit/ajustes-piloto-plantilla.test.ts`
    y `pnpm test tests/unit/templates.test.ts` verdes.

- [x] **T12** [E1] · El formulario con nombres y vista previa, en Contactos. *Necesita: T11* [P1–P7, P9]
  - **Hecho**: `b4b2d75` · los cinco `grep` dan lo esperado. `PlantillaCampos` no recibe `nombreContacto` (plan § 4.2 corregido); el diálogo se desplaza si no cabe.
  - **Entrega** · archivos: `src/components/plantilla-campos.tsx` (nuevo), `src/components/contacts/start-conversation.tsx`, `src/components/contacts/contacts-client.tsx` · prueba: typecheck; la conducta, en T14 · commit `feat(081): vista previa de la plantilla al escribir primero`
  - **Qué hacer**
    1. `PlantillaCampos`, como en [plan § 4.2](plan.md): un campo por hueco
       (`<label>` visible e `<input>` con `aria-label` igual a la etiqueta,
       y la pista debajo); la vista previa, que es una
       `<section aria-label="Así lo leerá la persona">` con su título
       visible y, dentro, el globo `<div data-vista-previa>` con
       `whitespace-pre-wrap` (los valores en negrita; cada hueco vacío, una
       marca con `data-falta="<n>"` y la etiqueta dentro); y la nota.
    2. `start-conversation.tsx`:
       - borra su `countVariables` local y los campos «Valor de la variable
         N»;
       - recibe `nombreContacto: string | null`;
       - guarda `valores` y los reinicia con `valoresIniciales` al cambiar
         de plantilla;
       - el botón va deshabilitado y con el texto `Falta: <etiquetas>`
         mientras `faltantes(...)` no esté vacío;
       - el `POST` sigue enviando **solo** `{ templateId, variables }` (los
         valores recortados, en orden) y `onStarted(conversationId)` no
         cambia: la app va a la Bandeja como hoy.
    3. **El orden del formulario** es el de plan § 4.3 (frase de arriba,
       plantilla, `PlantillaCampos`, hueco, error y botón). En el hueco deja
       solo este comentario, que T23 sustituye:
       `{/* 081 · Entrega 2: «Quién atiende la respuesta» va aquí */}`.
    4. **Los textos** (P9; tabla de plan § 4.3):
       - la frase de arriba pasa a «No te ha escrito en las últimas 24 h:
         para escribirle hay que usar una plantilla aprobada.»;
       - sin plantillas aprobadas: «WhatsApp solo permite escribirle con una
         **plantilla aprobada**, y todavía no tienes ninguna.» (el botón «Ir
         a plantillas» no cambia);
       - con la ventana abierta: no cambia nada (se sigue descubriendo al
         enviar, con el mensaje del `409 window_open`).
    5. `contacts-client.tsx`: pasa `nombreContacto={escribiendo.name}`.
  - **Hecho cuando**
    - `grep -c "Valor de" src/components/contacts/start-conversation.tsx` → `0` (hoy `2`).
    - `grep -c "Nunca te ha escrito\|nunca te ha escrito" src/components/contacts/start-conversation.tsx` → `0`.
    - `grep -c "No te ha escrito en las últimas 24 h" src/components/contacts/start-conversation.tsx` → `1`.
    - `grep -c "Quién atiende la respuesta\|atiende:" src/components/contacts/start-conversation.tsx` → `1` (solo el comentario del hueco).
    - `grep -rn "api/agenda" src/components/plantilla-campos.tsx src/components/contacts/start-conversation.tsx | wc -l | tr -d ' '` → `0` (R3).
    - El gate en verde.

- [x] **T13** [E1] · El mismo formulario en la Bandeja. *Necesita: T12* [P8]
  - **Hecho**: `bc72c6c` · los `grep` dan `0` y `2`. Después, `21d4a2f`: el formulario se desplaza por dentro, porque la tarjeta del chat recortaba el botón.
  - **Entrega** · archivos: `src/components/inbox/template-sender.tsx`, `src/components/inbox/composer.tsx` · prueba: typecheck; la conducta, `P8 …` de T14 · commit `feat(081): la plantilla de la Bandeja usa la misma vista previa`
  - **Qué hacer**: `TemplateSender` recibe `nombreContacto: string | null`
    (en `composer.tsx`, donde se dibuja `<TemplateSender …>`:
    `nombreContacto={conversation.contact.name}`), sustituye sus campos
    «Valor de {{N}}» por `PlantillaCampos` y aplica la misma regla al botón
    «Enviar plantilla» (deshabilitado y con `Falta: …`). La ruta que llama y
    lo que envía no cambian. **No** se añade nada sobre quién atiende (D7).
  - **Hecho cuando**: `grep -c "Valor de" src/components/inbox/template-sender.tsx`
    → `0` (hoy `1`); `grep -c "PlantillaCampos" src/components/inbox/template-sender.tsx`
    ≥ `2` (el `import` y el uso); el gate en verde.

- [x] **T14** [E1] · Guion: sección `plantilla`. *Necesita: T10, T13*
  - **Hecho**: `8cb9f76` · 11 de 11 etiquetas; 11 `ok("P…`. P8 exige además que el botón quede a la vista (e2e.md corregido).
  - **Entrega** · archivo: `scripts/e2e-ajustes-piloto.mjs` · prueba: la Q03 · commit `test(081): guion de ajustes del piloto, sección plantilla`
  - **Qué hacer**: los datos (`saludo`, `sin_saludo`,
    `persona("plantilla", n)`, `sinNombre`; [e2e.md § 3](e2e.md#3-datos)) y
    las **11 filas** de la sección `plantilla` de
    [e2e.md § 4.1](e2e.md#sección-plantilla), en ese orden. La sección **no
    toca el interruptor del Agente** ni elige ninguna opción de quién
    atiende: así sigue valiendo, sin cambios, cuando llegue la Entrega 2.
  - **Hecho cuando**: `node --check` sale 0;
    `node scratch/etiquetas-081.mjs scripts/e2e-ajustes-piloto.mjs P` →
    `11 de 11`; `grep -c 'ok("P[0-9]* ' scripts/e2e-ajustes-piloto.mjs` → `11`.

- [x] **Q03** [E1] · Hito H2: la plantilla se ve antes de enviarla. *Necesita: T11–T14*
  1. `git status --short` → vacío. Gate, app parada, como el paso 2 de la
     Q02 (log `scratch/q03-test.log`) → `exit=0`.
  2. `sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q03.log`
     → `health=200`. Con `PLAYWRIGHT_CHROMIUM_EXECUTABLE` exportada (paso 3
     de la Q02):
     `for n in 1 2; do SECCIONES=plantilla node --env-file=.env.e2e-075 scripts/e2e-ajustes-piloto.mjs > scratch/q03-plantilla-$n.log 2>&1; echo "corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/q03-plantilla-$n.log) ok=$(grep -c '  OK  P' scratch/q03-plantilla-$n.log)"; done`
     → dos líneas `exit=0 fallos=0 ok=11`. `sh scratch/parar-075.sh` → `0`.
  3. `grep -c "Valor de" src/components/inbox/template-sender.tsx src/components/contacts/start-conversation.tsx`
     → `0` en los dos. (No busques en todo `src/components`: la ficha del
     contacto tiene sus propios «Valor de …», que no son de plantillas.)
  4. La Entrega 1 no pregunta quién atiende:
     `grep -rl "atiende: \"agente\"\|name=\"atiende\"" src | wc -l | tr -d ' '` → `0`.
  - **Evidencia**: la salida del paso 2.
  - **Hecho el 31 de diciembre de 2026**: `plantilla` dos veces: `exit=0 fallos=0 ok=11`. El gate del paso 1 se hizo junto con la Q05.

## Fase 3 · El acento en Apariencia [M1–M6] — hito H3

- [x] **T15** [E1] [P] · La marca acepta cambios parciales. *Necesita: T00* [M2, M4, M6]
  - **Hecho**: `01e4266` · 6 casos de `ajustes-piloto-marca.test.ts` y 20 de `branding.test.ts` en verde.
  - **Entrega** · archivos: `src/app/api/settings/branding/route.ts`, `tests/unit/ajustes-piloto-marca.test.ts` (nuevo) · commit `feat(081): la marca se puede guardar por partes`
  - **Casos con nombre**: `081 M2 solo el color conserva nombre y moneda` · `081 M4 solo el nombre conserva el color` · `081 M2 un cuerpo vacío es 422` · `081 M2 el cuerpo completo sigue valiendo` · `081 M6 quien no es propietario recibe 403`
  - **Qué hacer**: [plan § 5](plan.md), primer punto. `putSchema` pasa a los
    tres campos opcionales con «al menos uno» (`.partial().refine(...)`);
    lo guardado es `{ ...actual, ...body.data, favicon: actual.favicon }`.
    El `403` sigue yendo antes de leer el cuerpo. La respuesta sigue siendo
    `{ ok: true }`. El `GET` no se toca.
  - **Prueba**: simula `@/server/branding` (`getBranding`, `saveBranding`) y
    la sesión (patrón de `tests/unit/apariencia-route.test.ts`); afirma con
    qué objeto se llamó `saveBranding`.
  - **Hecho cuando**: `pnpm test tests/unit/ajustes-piloto-marca.test.ts` y
    `pnpm test tests/unit/branding.test.ts` verdes.

- [x] **T16** [E1] · La tarjeta «Color de acento» en Apariencia. *Necesita: T15* [M1, M2, M3, M5]
  - **Hecho**: `210fb67` · los `grep` dan `1`, `0` y `1`.
  - **Entrega** · archivos: `src/components/settings/acento-card.tsx` (nuevo), `src/components/settings/apariencia-client.tsx`, `src/app/(app)/settings/appearance/page.tsx` · prueba: typecheck; la conducta, en T18 · commit `feat(081): el color de acento se cambia en Apariencia`
  - **Qué hacer** — [plan § 5](plan.md), puntos 2 a 4:
    1. `AcentoCard` recibe `inicial: string`. **Copia** de
       `branding-client.tsx` (sin borrarlos de allí: eso es de T17) los
       colores (`ACCENT_PRESETS`), el selector «Personalizado» y el ayudante
       `accentVars`.
    2. La muestra va dentro de `<section aria-label="Muestra del color">`
       (una `section` con nombre es una región; un `div` con `aria-label`
       no): «Botón de ejemplo», «Enlace de ejemplo» y una fila de menú
       seleccionada (`navItemClass(true)`), con las variables del color
       elegido. El resto de la página no cambia hasta guardar.
    3. «Guardar color» → `PUT /api/settings/branding { accent }` → «Color
       guardado ✓» y `router.refresh()`.
    4. La página: `session` puede ser `null` ahí. Pasa
       `puedeMarca={session?.politica["marca.editar"] === "organizacion"}` y
       `acento={(await getBranding(session?.organizationId)).accent}`.
    5. `apariencia-client.tsx`: con `puedeMarca`, dibuja `AcentoCard` debajo
       de la tarjeta «Tema». La descripción de «Tema» termina con una de las
       dos frases de [e2e.md § 5](e2e.md#5-textos-de-pantalla) (propietario
       / los demás), en lugar de «El acento de tu marca se queda en todos.»
  - **Hecho cuando**: `grep -c "Guardar color" src/components/settings/acento-card.tsx`
    → `1`; `grep -c "marca se queda en todos" src/components/settings/apariencia-client.tsx`
    → `0` (hoy `1`); `grep -c 'aria-label="Muestra del color"' src/components/settings/acento-card.tsx`
    → `1`; el gate en verde.

- [x] **T17** [E1] · Marca sin el selector. *Necesita: T16* [M4]
  - **Hecho**: `9ce152a` · los `grep` dan `0`, `1` y `2`. La frase entera es el enlace.
  - **Entrega** · archivo: `src/components/settings/branding-client.tsx` · prueba: typecheck; la conducta, en T18 · commit `feat(081): Marca indica dónde quedó el color de acento`
  - **Qué hacer** — [plan § 5](plan.md), el punto de `branding-client.tsx`:
    1. Sale el bloque «Color de acento» (los colores y «Personalizado»).
    2. El `PUT` envía `{ name, currency }`.
    3. De la vista previa sale **solo** la mitad derecha («Botón de
       ejemplo»). **Se quedan** la mitad del logo, `accentVars` y el estado
       `accent` (se sigue llenando con el `GET` del montaje; «Marca guardada
       ✓» lo usa para su color). Lo que desaparece es lo que lo cambiaba.
    4. La descripción de la tarjeta pasa a «Este CRM es tuyo: ponle el
       nombre de tu negocio. Se refleja en toda la interfaz y en la pantalla
       de inicio de sesión.»
    5. Entra la línea «El color de acento ahora se cambia en Apariencia.»
       con un `Link` a `/settings/appearance`.
  - **Hecho cuando**: `grep -c "Color de acento\|Personalizado\|Botón de ejemplo\|tu color" src/components/settings/branding-client.tsx`
    → `0`; `grep -c "El color de acento ahora se cambia en Apariencia." src/components/settings/branding-client.tsx`
    → `1`; `grep -c "accentVars" src/components/settings/branding-client.tsx`
    ≥ `2`; el gate en verde.
    (Ojo: la frase nueva contiene «color de acento» en minúscula; el primer
    `grep` distingue mayúsculas y no la cuenta.)

- [x] **T18** [E1] · Guion: sección `acento`. *Necesita: T14, T17*
  - **Hecho**: `5df0637` · 11 de 11 etiquetas; 11 `ok("M…`.
  - **Entrega** · archivo: `scripts/e2e-ajustes-piloto.mjs` · prueba: la Q04 · commit `test(081): guion de ajustes del piloto, sección acento`
  - **Qué hacer**: el dato `SUP` (un **supervisor** con todas las sedes;
    [e2e.md § 3](e2e.md#3-datos)) y las **11 filas** de la sección `acento`
    de [e2e.md § 4.1](e2e.md#sección-acento). Para `M2 la pantalla de
    entrada…` abre un contexto de navegador nuevo, sin cookies. Para `M5`,
    copia de `scripts/e2e-apariencia.mjs` cómo se elige un tema
    (`getByRole("radio", { name: "Papel" })`). En el `finally`:
    `PUT { accent: "#0d5bff" }` como propietario y el tema de vuelta a
    «Vocero».
  - **Hecho cuando**: `node --check` sale 0;
    `node scratch/etiquetas-081.mjs scripts/e2e-ajustes-piloto.mjs M` →
    `11 de 11`; `grep -c 'ok("M[0-9]* ' scripts/e2e-ajustes-piloto.mjs` → `11`.

- [x] **Q04** [E1] · Hito H3: el color se cambia en Apariencia. *Necesita: T15–T18*
  1. `git status --short` → vacío. Gate, app parada (log
     `scratch/q04-test.log`) → `exit=0`.
  2. `sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q04.log`
     → `health=200`. Con `PLAYWRIGHT_CHROMIUM_EXECUTABLE` exportada:
     `for n in 1 2; do SECCIONES=acento node --env-file=.env.e2e-075 scripts/e2e-ajustes-piloto.mjs > scratch/q04-acento-$n.log 2>&1; echo "corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/q04-acento-$n.log) ok=$(grep -c '  OK  M' scratch/q04-acento-$n.log)"; done`
     → dos líneas `exit=0 fallos=0 ok=11`.
  3. El acento volvió al de fábrica (el `GET` de la marca es público):
     `curl -s http://localhost:3260/api/settings/branding | grep -ci '"accent":"#0d5bff"'`
     → `1`. `sh scratch/parar-075.sh` → `0`.
  4. Los dos guiones de la marca, cada uno sobre base nueva:
     `sh scratch/regresion-081.sh q04 apariencia favicon` → dos líneas;
     `for G in apariencia favicon; do comm -13 scratch/q01-$G.fallos scratch/q04-$G.fallos; done`
     → no imprime nada.
  - **Evidencia**: las salidas de los pasos 2, 3 y 4.
  - **Hecho el 31 de diciembre de 2026**: `acento` dos veces: `exit=0 fallos=0 ok=11`; el acento volvió al de fábrica (`1`). `favicon` 21/21; `apariencia` sale 1 sobre base nueva en los dos commits (espera una conversación en la Bandeja y no hay). Sobre una base con conversaciones, `apariencia` da 26/26 dos veces en la rama y dos en `823723f`. El gate del paso 1 se hizo junto con la Q05.

## Fase 4 · Cierre de la Entrega 1 — hito H4

- [x] **T19** [E1] · Documentos de la Entrega 1. *Necesita: Q02, Q03, Q04*
  - **Hecho**: `caef54f` · los `grep` de «Hecho cuando» dan lo esperado.
  - **Entrega** · archivos: `docs/agenda-profesionales.md`, `tests/e2e/us-ajustes-piloto.md` (nuevo), `tests/e2e/us6-templates.md`, `tests/e2e/us-disponibilidad.md`, `specs/075-agenda-por-profesional/spec.md`, `specs/078-disponibilidad-por-fecha/spec.md`, `specs/078-disponibilidad-por-fecha/contracts/disponibilidad-por-fecha.md`, `specs/README.md`, `CLAUDE.md`, `AGENTS.md` · prueba: los `grep` de «Hecho cuando» · commit `docs(081): el horario en Disponibilidad, la vista previa y el acento`
  - **Qué hacer**
    1. `docs/agenda-profesionales.md`: donde dice que el horario de la
       semana se edita en Ajustes → Doctores → «Horario» o que «Mi
       disponibilidad» lleva a otra página
       (`grep -n "Horario\b\|Mi disponibilidad\|settings/profesionales" docs/agenda-profesionales.md`),
       di que se edita en Citas → «Disponibilidad», en la hoja «Horario de
       la semana», que la fila de Doctores enlaza ahí con «Disponibilidad»,
       y que las ausencias viven en «No atiende» de esa pantalla.
    2. `tests/e2e/us-ajustes-piloto.md`: el guion por historia, en el
       formato de `tests/e2e/us-disponibilidad.md`: qué cubre cada sección
       de `scripts/e2e-ajustes-piloto.mjs` (`horario`, `plantilla`,
       `acento`) y cómo se corre. Con un apartado «Entrega 2» vacío, que
       rellena T27.
    3. `tests/e2e/us6-templates.md`: donde nombra «Valor de {{1}}», los
       campos nuevos («Nombre de la persona», «Dato N») y la vista previa.
    4. `tests/e2e/us-disponibilidad.md`: «Editar horario semanal» abre la
       hoja.
    5. En las specs 075 y 078, **una línea** al final de la sección de
       historias (o en su sección de enmiendas, si la tiene:
       `grep -n "^## Enmiendas" <spec>`): «**Enmendado por la
       [081](../081-ajustes-piloto-oral10-2/spec.md#enmiendas-a-otras-specs)**:
       D1–D4 y P3» en la 075; «…: L5, U4, X1 y X2» en la 078. En el contrato
       de la 078, § 2.2, una nota con el valor nuevo de `editarSemanal` y
       con `profesional.activo`. No reescribas esas specs.
    6. `specs/README.md`: la fila de la 081 **ya existe** (se añadió al
       diseñar, con el estado «Diseñada, sin construir»). Cambia solo el
       texto en negrita a «**Entrega 1 construida y verificada; sin
       desplegar. Entrega 2 sin construir.**». Si la fila no estuviera,
       añádela debajo de la 080 con su mismo formato.
    7. `CLAUDE.md`: en la fila del mapa «Doctores, consultorios y tipos de
       cita (agenda por profesional)», añade que el horario de la semana se
       edita en la hoja de «Disponibilidad»
       (`src/components/agenda/disponibilidad/hoja.tsx`). `AGENTS.md`: lo
       mismo en su fila `agenda/profesionales/` (ahí las filas se llaman por
       carpeta, no por título). En esta entrega **no** se toca la fila de la
       ingesta (`inbox/`): es de T27.
    8. Sin nombres de personas ni datos de Oral 10 en ningún documento.
  - **Hecho cuando**: `test -f tests/e2e/us-ajustes-piloto.md`;
    `grep -c "081" specs/075-agenda-por-profesional/spec.md specs/078-disponibilidad-por-fecha/spec.md`
    ≥ `1` en los dos; `grep -c "Horario de la semana" docs/agenda-profesionales.md`
    ≥ `1`; `grep -c "disponibilidad/hoja.tsx" CLAUDE.md AGENTS.md` ≥ `1` en
    los dos; `grep -c "081-ajustes-piloto-oral10-2" specs/README.md` ≥ `1` y
    `grep -c "Diseñada, sin construir" specs/README.md` → `0`.

- [x] **Q05** [E1] · Definición de Hecho de la Entrega 1 — hito H4. *Necesita: T19*
  1. `git status --short` → vacío. `pmset -g batt | head -1` → `AC Power`.
  2. Gate completo, app parada:
     `pnpm typecheck && pnpm lint && pnpm build && pnpm test > scratch/q05-test.log 2>&1; echo "exit=$?"` → `exit=0`.
     `AGENDA=on PROFESIONALES=on pnpm test > scratch/q05-test-on.log 2>&1; echo "exit=$?"` → `exit=0`.
  3. **Trazabilidad.** Crea `scratch/trazabilidad-081.mjs`:

     ```js
     // 081 — cada caso y cada etiqueta de la tabla de Trazabilidad de una entrega existe.
     // Uso: node scratch/trazabilidad-081.mjs <1|2>
     import { readFileSync, readdirSync } from "node:fs";
     const entrega = process.argv[2];
     // Por encabezado de línea: este mismo bloque nombra los títulos.
     const todo = readFileSync("specs/081-ajustes-piloto-oral10-2/tasks.md", "utf8")
       .split(/^## Trazabilidad$/m)[1].split(/^## Lo que queda para el dueño$/m)[0];
     const tabla = todo.split(/^### Entrega \d.*$/m)[Number(entrega)];
     const unit = readdirSync("tests/unit").filter((f) => f.startsWith("ajustes-piloto-"))
       .map((f) => readFileSync(`tests/unit/${f}`, "utf8")).join("\n");
     const guiones = entrega === "1"
       ? ["scripts/e2e-ajustes-piloto.mjs", "scripts/e2e-profesionales-pantallas.mjs", "scripts/e2e-disponibilidad-pantallas.mjs"]
       : ["scripts/e2e-quien-atiende.mjs", "scripts/e2e-profesionales-cuenta.mjs"];
     const e2e = guiones.map((f) => readFileSync(f, "utf8")).join("\n");
     let faltan = 0;
     for (const [, texto] of tabla.matchAll(/`([^`]+)`/g)) {
       if (/^081 /.test(texto)) { if (!unit.includes(texto)) { console.log("FALTA caso:", texto); faltan++; } }
       else if (/^[A-Z]\d+ /.test(texto)) { if (!e2e.includes(texto)) { console.log("FALTA etiqueta:", texto); faltan++; } }
     }
     console.log(faltan ? `faltan ${faltan}` : `trazabilidad de la entrega ${entrega} completa`);
     process.exit(faltan ? 1 : 0);
     ```

     `node scratch/trazabilidad-081.mjs 1` → `trazabilidad de la entrega 1 completa`.
  4. **Lo que no se debía tocar** (regla 10):
     `git diff --stat $(cat scratch/base-081.txt)..HEAD -- drizzle src/lib/db/schema.ts src/server/agenda/profesionales/motor.ts src/server/agenda/profesionales/reserva.ts src/server/trabajo src/server/inbox src/server/dispatch src/server/recordatorios src/server/whatsapp src/lib/auth/capacidades.ts src/lib/temas.ts src/lib/branding.ts src/components/bookings src/app/api/contacts src/app/api/bot docs/openapi.json scripts/lib/profesionales-rutas.mjs integraciones | wc -l | tr -d ' '`
     → `0`.
     `git diff --stat $(cat scratch/base-081.txt)..HEAD -- package.json pnpm-lock.yaml | grep -c "pnpm-lock"`
     → `0` (ninguna dependencia nueva).
     **Nada de la Entrega 2**:
     `grep -rl "Quién atiende la respuesta\|plantillasEnviadas" src docs/openapi.json | grep -v "start-conversation.tsx" | wc -l | tr -d ' '`
     → `0`; y `grep -c "Quién atiende la respuesta" src/components/contacts/start-conversation.tsx`
     → `1` (el comentario del hueco).
     Las pruebas de otras specs que cambiaron, para la evidencia:
     `git diff --stat $(cat scratch/base-081.txt)..HEAD -- tests/unit | grep -v "ajustes-piloto-"`
     → nada, o solo las que T03 anotó (un `activo: true`). Cualquier otra
     se explica.
  5. **R3 por el código**:
     `grep -rln "api/agenda" src/components/plantilla-campos.tsx src/components/settings/acento-card.tsx src/components/contacts/start-conversation.tsx src/components/inbox/template-sender.tsx | wc -l | tr -d ' '`
     → `0`.
  6. **El guion de la Entrega 1, entero, dos veces sobre base nueva**:
     `sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q05.log; sh scratch/correr-075.sh e2e-ajustes-piloto q05-ajustes; sh scratch/parar-075.sh`
     → `health=200`, dos líneas `exit=0 fallos=0`, `0`.
     `grep -c "  OK  " scratch/q05-ajustes-1.log` → `51` (29 + 11 + 11).
     `grep -c "  SKIP" scratch/q05-ajustes-1.log` → `0`.
  7. **Cada etiqueta de e2e.md § 4.1 está en el log**:
     `awk '/^### 4.1/,/^### 4.2/' specs/081-ajustes-piloto-oral10-2/e2e.md | grep -o '^| `[A-Z][0-9]* [^`]*`' | sed 's/^| `//; s/`$//' | sort -u > scratch/q05-etiquetas.txt; wc -l < scratch/q05-etiquetas.txt`
     → `51`.
     `while read -r e; do grep -qF "  OK  $e" scratch/q05-ajustes-1.log || echo "FALTA $e"; done < scratch/q05-etiquetas.txt`
     → no imprime nada.
  8. **Interruptor y bandera apagados** (`H11`, R3). El guion sin bandera
     usa lo que deja `e2e-profesionales-gestion.mjs` **entero** en la misma
     base (sobre una base nueva falla con «corre antes
     e2e-profesionales-gestion»):

     ```bash
     sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q05-gestion.log
     sh scratch/correr-075.sh e2e-profesionales-gestion q05-gestion
     sh scratch/parar-075.sh; sleep 2
     sh scratch/app-075.sh scratch/app-q05-sb.log vocero_075_e2e PROFESIONALES=off
     sh scratch/correr-075.sh e2e-profesionales-sin-bandera q05-sin-bandera
     sh scratch/parar-075.sh; sleep 2
     sh scratch/app-075.sh scratch/app-q05-int.log
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     MODO=interruptor node --env-file=.env.e2e-075 scripts/e2e-profesionales-sin-bandera.mjs > scratch/q05-interruptor.log 2>&1; echo "interruptor exit=$? fallos=$(grep -c '  FAIL' scratch/q05-interruptor.log)"
     sh scratch/parar-075.sh; sleep 2
     ```

     → `health=200` antes de cada guion; las dos corridas de `q05-gestion`
     con los mismos fallos que la línea base
     (`wc -l < scratch/q01-profesionales-gestion.fallos`);
     `q05-sin-bandera corrida 1 exit=0 fallos=0` y `corrida 2 exit=0 fallos=0`;
     `interruptor exit=0 fallos=0`; `0` al parar.

     Y el guion sin bandera de «Disponibilidad», como lo corre la 078:
     sobre una **base nueva** y con la app en `PROFESIONALES=off`:

     ```bash
     sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q05-dsb.log vocero_075_e2e PROFESIONALES=off
     sh scratch/correr-075.sh e2e-disponibilidad-sin-bandera q05-disp-sin-bandera
     sh scratch/parar-075.sh
     ```

     → `health=200`; dos líneas `exit=0 fallos=0`; `0`.
     `grep -c "  OK  RG3 las páginas de disponibilidad responden 404" scratch/q05-disp-sin-bandera-1.log`
     → `1` (las dos direcciones viejas siguen dando 404 **antes** de
     redirigir).
  9. **Regresión**: `sh scratch/regresion-081.sh q05` → diez líneas; y
     `for G in profesionales-pantallas disponibilidad-pantallas disponibilidad profesionales-cuenta profesionales-gestion agendar-semana alta-manual cuenta-de-mensajes apariencia favicon; do comm -13 scratch/q01-$G.fallos scratch/q05-$G.fallos | sed "s/^/$G NUEVO: /"; done`
     → no imprime nada. (Las etiquetas renombradas en T09 no cuentan como
     fallo nuevo salvo que fallen.)
     La 079 corre en su propio entorno: `test -f .env.e2e-079 && echo hay-079`.
     Si lo imprime, corre `e2e-tipos-de-cita-pantallas.mjs` como dice la
     última `Q` de `specs/079-tipos-de-cita-y-preferencia/tasks.md` y
     comprueba `  OK  ES6 Solo algunos lista solo lo que el doctor atiende`
     en su log. Si no lo imprime, anota «entorno de la 079 no montado»: no
     bloquea, porque `H2 Solo algunos muestra los tipos del doctor en la
     hoja` (paso 6) y `D2 Solo algunos se guarda y se conserva al recargar`
     (regresión) cubren lo mismo en este entorno.
  10. `sh scratch/parar-075.sh` → `0`. `git status --short` → vacío.
  - **Evidencia**: las salidas de los pasos 2, 3, 4, 6, 8 y 9.
  - **Hecho el 31 de diciembre de 2026**: en `4156b7b`: typecheck, lint y build en 0; 305 archivos y 4698 pruebas, también con las banderas encendidas; trazabilidad completa; archivos vedados `0`; el guion entero dos veces, 51 de 51; `gestion` ×2, sin bandera ×2, interruptor apagado y `disponibilidad-sin-bandera` ×2 con `exit=0 fallos=0`; diez guiones de regresión sin fallos nuevos: `profesionales-pantallas` 103/103, `disponibilidad-pantallas` 39/39, `disponibilidad` 69/69, `profesionales-cuenta` 40/40, `profesionales-gestion` 75/75, `agendar-semana` 88/88, `alta-manual` 14/14, `cuenta-de-mensajes` 36/36, `favicon` 21/21; `apariencia` sale 1 sobre base nueva en los dos commits (espera una conversación en la Bandeja y no hay). Entorno de la 079 no montado.

## Fase 5 · La Entrega 1 sale a Oral 10 — hito H5

Cada paso que toca producción lo **confirma el dueño** antes de hacerse.

- [x] **O01** [E1] · Respaldo, fusión y despliegue de la Entrega 1. *Necesita: Q05 y el visto bueno del dueño*
  1. Respaldo de la base de Oral 10 desde Coolify (y de los archivos, uno
     tras otro); anota las dos horas en UTC.
  2. Fusiona `081-ajustes-piloto-oral10-2` en `codex/coolify-deploy` y haz
     `push` a los dos remotos (`vocero` y `origin`). Nunca con `--force`.
     Antes, a mano: `git branch --show-current` y `git remote -v`.
  3. Despliega el CRM en Coolify (el despliegue es manual). No hay variable
     nueva ni migración. **La imagen de Nea no se toca en esta entrega.**
  4. `GET /api/health` → `ok: true`, `features.profesionales: true` y el
     commit de la fusión.
  5. Comprobaciones:
     - `GET /api/settings/branding` (es público) → el mismo `accent` que
       antes del despliegue;
     - con sesión de propietario,
       `GET /api/agenda/disponibilidad?profesionalId=<un doctor>&from=<hoy>&to=<hoy + 7>`
       → `200`, con `profesional.activo` y un `editarSemanal` que termina en
       `accion=semana`.
  6. `specs/README.md`: el estado de la fila 081 pasa a «**Entrega 1 en
     producción en Oral 10 desde el <fecha> (commit `<hash>`); Entrega 2 sin
     construir.**» (commit de documentos y `push` a los dos remotos).
  - **Evidencia**: horas de los respaldos, commit desplegado, salida de
    `health` y las dos respuestas del paso 5.
  - **Vuelta atrás**: `git revert -m 1 <commit de la fusión>`, `push` y
    redesplegar. No hay datos que deshacer: el color sigue guardado donde
    estaba y los horarios no cambian de tabla.
  - **Hecho el 1 de enero de 2027 (UTC), junto con la O04**: el dueño pidió
    un solo despliegue para las dos entregas, así que la Entrega 1 no salió
    sola. Fusión local `0614f36`; lo desplegado es `210c6bb`, que la
    contiene. Respaldos, `health` y despliegue: los de la O04. Paso 5:
    `GET /api/settings/branding` → `200`, `accent: "#ffffff"` (el
    despliegue no escribe ese dato y no hay migración; el valor de antes no
    se leyó, así que «el mismo que antes» queda sin comparar); con sesión
    de propietario, `/settings/profesionales/<id>` → `307` a
    `/bookings/disponibilidad?profesional=<id>&accion=semana`,
    `/bookings/disponibilidad?accion=semana` → `200` y
    `/settings/appearance` → `200`. **Sin hacer**: la llamada
    `GET /api/agenda/disponibilidad?profesionalId=…` del paso 5
    (`profesional.activo` y `editarSemanal`); queda para la O02.

- [ ] **O02** [E1] · Prueba en vivo de la Entrega 1 y limpieza. *Necesita: O01*
  1. **El horario, con un doctor «Prueba».** Los tres doctores «Prueba»
     están inactivos, así que no salen en la lista de «Disponibilidad»: se
     entra por Configuración → Doctores → fila de uno de ellos →
     «Disponibilidad». Debe verse el aviso «Inactivo: no se ofrece hasta que
     lo actives.» Ahí: «Editar horario semanal», añadir una franja, guardar,
     quitarla y guardar. (Así se prueba H9 y no se toca a ningún doctor
     real.)
  2. Abrir la dirección vieja `/settings/profesionales/<id de ese doctor>`:
     llega a «Disponibilidad» con la hoja abierta.
  3. **La plantilla.** Contactos → crear un **contacto de prueba** con un
     teléfono de prueba del equipo → «Escribir primero»: comprobar los
     campos con nombre y la vista previa, y enviar. En esta entrega la
     conversación queda con quien envió, como hoy. En la Bandeja, en esa
     conversación, «Plantilla aprobada» muestra el mismo formulario.
  4. **El color.** Apariencia: cambiar el color, comprobar un botón, y
     dejarlo como estaba (o como lo pida el dueño).
  5. **Limpieza.** Con la cuenta del propietario, eliminar la conversación
     de prueba **junto con su contacto** (en la Bandeja, eliminar la
     conversación marcando que se borre también la persona; por la API,
     `DELETE /api/conversations/<id>?contacto=1`). Comprobar que el contacto
     ya no aparece en Contactos.
  6. Recordatorio: los doctores «Prueba» y el álbum de imágenes de prueba
     siguen en producción hasta la salida en vivo; esta tarea no los quita.
  - **Evidencia**: el id del doctor «Prueba» usado, el id de la conversación
    de prueba (ya eliminada) y el `accent` final.

---

# Entrega 2

No empieza hasta que la O01 está hecha. Se construye y se verifica entera
(Q09), pero **no se fusiona ni se despliega** hasta que exista la versión de
Nea de la O03.

## Fase 6 · Quién atiende la respuesta [A1–A15] — hito H6

- [x] **Q06** [E2] · Rama, entorno y línea base de la Entrega 2. *Necesita: O01 (la Entrega 1 fusionada en `codex/coolify-deploy`) y la rama `081b-quien-atiende` creada desde ahí por quien orquesta*
  1. `git branch --show-current` → `081b-quien-atiende`.
     `git status --short` → vacío.
     `test -f scripts/e2e-ajustes-piloto.mjs && test -f src/components/plantilla-campos.tsx && echo entrega-1-dentro`
     → `entrega-1-dentro`.
     `mkdir -p scratch; test -f scratch/base-081b.txt || git rev-parse HEAD > scratch/base-081b.txt; cat scratch/base-081b.txt`
     → un hash de 40 caracteres: el commit del que parte la Entrega 2.
  2. `pmset -g batt | head -1` → `AC Power`. Los ayudantes y el entorno:
     `ls scratch/base-075.sh scratch/app-075.sh scratch/parar-075.sh scratch/url-075.sh scratch/correr-075.sh scratch/preparar-e2e-075.mjs scratch/regresion-081.sh scratch/etiquetas-081.mjs scratch/trazabilidad-081.mjs .env.e2e-075 2>/dev/null | wc -l | tr -d ' '`
     → `10`. Si falta alguno (otro checkout), créalo con los pasos 4, 5 y 6
     de la Q01 y el paso 3 de la Q05.
  3. **Lo que el plan cita del código de la Entrega 2 sigue igual.** Corre
     los comandos de las filas N3, N4, N5, N6, N11, N12, N18 y N22 de la
     tabla de T00 y compara con «Hoy es». Si alguna cambió: la `Q` está en
     rojo; anota cuál y qué salió, y para.
  4. Gate, app parada:
     `pnpm typecheck && pnpm lint && pnpm test > scratch/q06-test.log 2>&1; echo "exit=$?"`
     → `exit=0`. `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0`.
  5. **Línea base**:
     `sh scratch/regresion-081.sh q06 profesionales-cuenta profesionales-gestion agendar-semana profesionales-cerebro alta-manual cuenta-de-mensajes`
     → seis líneas. `ls scratch/q06-*.fallos | wc -l | tr -d ' '` → `6`.
  6. El guion de la Entrega 1 sigue en verde antes de tocar nada:
     `sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q06.log; sh scratch/correr-075.sh e2e-ajustes-piloto q06-ajustes; sh scratch/parar-075.sh`
     → `health=200`, dos líneas `exit=0 fallos=0`, `0`.
  7. `git status --short` → vacío.
  - **Evidencia**: el hash de `scratch/base-081b.txt` y las salidas de los
    pasos 3, 5 y 6.
  - **Hecho el 31 de diciembre de 2026**: parte de `0614f3628e963cb4d174ae3229d21d4217584116`. N3, N4, N5, N6, N11, N12, N18 y N22 siguen igual. Gate en 0 (305 archivos, 4698 pruebas). Línea base sin fallos: `profesionales-cuenta` 40/40, `profesionales-gestion` 75/75, `agendar-semana` 88/88, `profesionales-cerebro` 28/28, `alta-manual` 14/14, `cuenta-de-mensajes` 36/36. `e2e-ajustes-piloto` ×2: 51 de 51. Corrió en copias del commit de partida, parte de ella en un segundo carril (puerto 3290, otra base).

- [x] **T20** [E2] [P] · La decisión, pura. *Necesita: Q06* [A1, A5, A6, A8, A10, A11]
  - **Hecho**: `a879122` · 33 pruebas de `ajustes-piloto-atiende.test.ts` en verde.
  - **Entrega** · archivos: `src/lib/iniciar-conversacion.ts` (nuevo), `tests/unit/ajustes-piloto-atiende.test.ts` (nuevo) · commit `feat(081): decidir quién puede atender al escribir primero`
  - **Casos con nombre**: `081 A1 una persona sin conversación ofrece Agente por defecto` · `081 A5 sin cerebro, apagado o en pausa el motivo es el suyo` · `081 A6 la conversación propia ofrece Agente` · `081 A8 en la cola solo se ofrece Yo` · `081 A8 si la lleva otra persona no se ofrece nada` · `081 A10 la ventana abierta cierra las dos opciones` · `081 A11 sin permiso no se ofrece nada salvo en la propia`
  - **Qué hacer**: los tipos, `SITUACIONES_DE_INICIO`, `decidirInicio` y
    `TEXTO_DE_MOTIVO` de [plan § 6.1](plan.md), con las dos tablas del
    [contrato § 2.1](contracts/ajustes-piloto.md#21-get-apicontactsidstart-conversation-nueva)
    (`situacion` y `motivo`) **en su orden**. Sin `import` de `@/server` ni
    de React.
  - **Prueba**: los siete casos, más una tabla `it.each` con las seis
    situaciones × (`puedeAsignar` sí/no) × (agente disponible sí/no): 24
    filas con la `predeterminada` esperada; y que `TEXTO_DE_MOTIVO` tiene
    los siete textos del contrato, exactos.
  - **Hecho cuando**: `pnpm test tests/unit/ajustes-piloto-atiende.test.ts` verde.

- [x] **T21** [E2] · El ejecutor: leer la situación y enviar. *Necesita: T20* [A2, A4, A5, A6, A7, A9, A14, A15, K4, K13]
  - **Hecho**: `a70af54` · 19 pruebas de `ajustes-piloto-iniciar.test.ts` en verde.
  - **Entrega** · archivos: `src/server/inbox/iniciar-conversacion.ts` (nuevo), `src/server/whatsapp/templates.ts`, `tests/unit/ajustes-piloto-iniciar.test.ts` (nuevo) · commit `feat(081): escribir primero sin tomar la conversación`
  - **Casos con nombre**: `081 A2 Agente envía sin tomar la conversación` · `081 A2 el mensaje lleva el autor aunque no haya responsable` · `081 A2 sin responsable se comprueba que quien envía ve el tramo` · `081 A2 el aviso a la Bandeja sale por publicarEnHilo` · `081 A4 Yo toma y envía como hoy` · `081 A5 pedir Agente sin agente da agente_no_disponible` · `081 A6 la propia se devuelve al agente después de enviar` · `081 A6 si no se puede devolver, avisa y queda con quien envió` · `081 A7 en pausa enciende la IA después de enviar` · `081 A9 si la situación cambió dentro del candado no se envía` · `081 A9 si la situación no es la que vio el formulario no se envía` · `081 A14 con Agente, si el envío falla la atención no cambia` · `081 A14 con Yo sobre una propia, si el envío falla la atención no cambia` · `081 A15 con Yo sobre una que no llevaba, si el envío falla queda tomada` · `081 K4 Yo toma una conversación que nadie lleva`
  - **Qué hacer** — [plan § 6.2](plan.md):
    1. `sendTemplate` (`src/server/whatsapp/templates.ts`): el campo
       opcional `authorUserId`; el mensaje guarda
       `input.authorUserId ?? escrituraActual()?.actor?.userId`. Nada más
       cambia ahí.
    2. `leerSituacion` (interna), `leerInicio` e `iniciarConversacion`, con
       las firmas y la tabla de pasos de plan § 6.2. **Copia** aquí, sin
       cambiarla, la lógica que hoy vive en el `POST` de la ruta (contacto
       visible con `getContactById` de `@/server/contacts`, `no_identity`,
       ventana, `getOrCreateConversation`, `asumir`, `escribirEnHilo`,
       `sendTemplate`): el caso `yo` + `nueva` hace exactamente las mismas
       llamadas, en el mismo orden. **No toques la ruta**: quitarle esa
       lógica es de T22.
    3. Paso 1 del plan: si `entrada.situacion` viene y no es la calculada →
       `409 atencion_cambio` (K13). Si la opción pedida no está disponible →
       el error del
       [contrato § 2.2](contracts/ajustes-piloto.md#22-post-apicontactsidstart-conversation).
    4. Con «Yo», tomar va **antes** de enviar (`escribirEnHilo` con `actor`
       exige ser el responsable). Si el envío falla después, la conversación
       queda tomada: **no hay vuelta atrás** (A15).
    5. En los tres casos de «Agente» sin responsable (`nueva`, `con_agente`,
       `en_pausa`), dentro del callback de `escribirEnHilo` y **en este
       orden**: (a) el tramo: si `escrituraActual()!.tramo` existe y
       `actor.politica["tramo.leer"] !== "organizacion"`, se comprueba con
       `tramoVisible(actor, tramo.id, true)` y, si no es visible →
       `404 not_found` «Conversación no encontrada»; (b) se vuelve a leer la
       conversación y el trabajo (`leerTrabajo(org, id, tx)`), se pasa por
       `decidirInicio` y, si la situación cambió → `409 atencion_cambio`;
       (c) `sendTemplate({ …, authorUserId: actor.userId })`; (d) solo en
       `en_pausa`: el `update` con `aiEnabled: true`, `handoffAt: null`,
       `handoffReason: null`; (e)
       `publicarEnHilo(organizationId, { type: "conversation.updated", data: { conversation: { id } } })`.
    6. `agente` + `propia`: `escribirEnHilo` **con** `actor` y
       `sendTemplate`; después, **fuera**,
       `operarTrabajo(actor, id, { accion: "devolver_ia", version })`, hasta
       3 intentos si responde `version_obsoleta` (releyendo la versión con
       `leerTrabajo`). Si no queda `ok`: se devuelve `atiende: "yo"` y
       `aviso: "no_se_devolvio"`.
    7. Los errores de `sendTemplate` (`TemplateError`, `SendError`) y de
       `escribirEnHilo` (`EscrituraHiloError`) **se propagan**. Los errores
       propios del ejecutor (pasos 3, 5a y 5b) vuelven como
       `{ ok: false, … }`: dentro del candado se lanza una clase propia que
       la función atrapa fuera.
  - **Prueba**: `vi.mock` de `@/server/contacts` (`getContactById`),
    `@/server/inbox/acceso-tramos` (`contactoVisible`, `tramoVisible`),
    `@/server/inbox/ingest` (`getOrCreateConversation`),
    `@/server/trabajo/operar`, `@/server/trabajo/estado`,
    `@/server/inbox/escritura-hilo` (un `escribirEnHilo` falso que llama al
    callback y deja registrar si recibió `actor`; `escrituraActual` y
    `publicarEnHilo` falsos), `@/server/whatsapp/templates`,
    `@/server/brains/config` y `@/lib/db`. Cada caso afirma **qué se llamó y
    en qué orden**. En particular: en `A2 Agente envía…`, que
    `operarTrabajo` no se llamó y que `escribirEnHilo` no recibió `actor`;
    en los dos `A14`, que tras lanzar `sendTemplate` no hubo `update` ni
    `devolver_ia` ni `asumir`; en `A15`, que `asumir` **sí** se llamó antes
    y que el error de `sendTemplate` se propaga.
  - **Hecho cuando**: `pnpm test tests/unit/ajustes-piloto-iniciar.test.ts`
    verde; `git diff --stat -- "src/app/api/contacts" | wc -l | tr -d ' '`
    → `0`.

- [x] **T22** [E2] · La ruta: `GET` nuevo y `POST` con `atiende`. *Necesita: T21* [A1, A9, A11, A12]
  - **Hecho**: `697627f` · 10 pruebas de `ajustes-piloto-ruta-inicio.test.ts` en verde; la fila P1 de `profesionales-cuenta` incluye el `GET` nuevo.
  - **Entrega** · archivos: `src/app/api/contacts/[id]/start-conversation/route.ts`, `scripts/lib/profesionales-rutas.mjs`, `tests/unit/ajustes-piloto-ruta-inicio.test.ts` (nuevo) · commit `feat(081): la ruta de escribir primero dice y recibe quién atiende`
  - **Casos con nombre**: `081 A1 el GET devuelve la decisión` · `081 A1 la cuenta del doctor recibe 403 en el GET` · `081 A9 el POST pasa la situación que vio el formulario` · `081 A11 sin permiso el POST responde 403` · `081 A12 sin atiende vale yo` · `081 A12 la cuenta del doctor recibe en el POST el 404 del ejecutor`
  - **Qué hacer**
    1. `GET`: la primera línea de la regla 7; `leerInicio` → `404 not_found`
       / `422 no_identity` / `200` con la decisión. La forma del handler es
       la que ya usa el archivo (T00, fila N11).
    2. `POST`: el esquema gana
       `atiende: z.enum(["agente", "yo"]).default("yo")` y
       `situacion: z.enum(SITUACIONES_DE_INICIO).optional()`; llama a
       `iniciarConversacion` (con el `x-vocero-tramo` de hoy) y traduce su
       resultado a la respuesta del
       [contrato § 2.2](contracts/ajustes-piloto.md#22-post-apicontactsidstart-conversation).
       **Quita** de la ruta la lógica que T21 copió. Conserva el bloque
       `catch` de hoy (`errorEscrituraHilo`, `TemplateError` →
       `templateErrorStatus`, `SendError` → `409`). El `POST` va **sin**
       `noParaProfesional`.
    3. `scripts/lib/profesionales-rutas.mjs`: **una** fila en
       `RUTAS_ROL_PROFESIONAL`, junto a `"/api/contacts/[id]"`:
       `"/api/contacts/[id]/start-conversation": "403"`. No toques
       `MUTACIONES_ROL_PROFESIONAL`.
  - **Prueba**: simula `@/server/inbox/iniciar-conversacion` y la sesión
    (patrón de `tests/unit/apariencia-route.test.ts`). `A12 sin atiende…`:
    un `POST` sin `atiende` llama a `iniciarConversacion` con
    `atiende: "yo"`. `A12 la cuenta del doctor…`: con sesión de rol
    `profesional`, el `POST` **llama** al ejecutor (simulado devolviendo
    `{ ok: false, estado: 404, … }`) y responde `404`.
  - **Hecho cuando**: la prueba nueva y
    `pnpm test tests/unit/profesionales-rutas-rol.test.ts` verdes;
    `grep -c "getOrCreateConversation\|operarTrabajo" "src/app/api/contacts/[id]/start-conversation/route.ts"`
    → `0`; `grep -c "noParaProfesional" "src/app/api/contacts/[id]/start-conversation/route.ts"`
    → `2` (el `import` y el `GET`).

- [x] **T23** [E2] · El formulario pregunta quién atiende. *Necesita: T22* [A1, A2, A4, A5, A6, A8, A9, A10, A11]
  - **Hecho**: `26ec07b`, con la corrección `4d0ff0d` (el aviso «Enviado» salía en otro contacto si el diálogo se cerraba con un envío en curso) · typecheck en 0; la conducta, en la Q07.
  - **Entrega** · archivos: `src/components/contacts/start-conversation.tsx`, `src/components/contacts/contacts-client.tsx` · prueba: typecheck; la conducta, en T24 · commit `feat(081): al escribir primero se elige quién atiende la respuesta`
  - **Qué hacer** — [plan § 6.3](plan.md). **Se añade; no se reescribe** lo
    que dejó T12 (los campos, la vista previa, el botón «Falta: …» y la
    frase de arriba se quedan como están):
    1. Al montarse pide `GET /api/contacts/{id}/start-conversation` junto
       con `/api/templates`. Mientras falte cualquiera: «Cargando…».
    2. Qué se dibuja, **por orden de prioridad** (la tabla de plan § 6.3):
       ventana abierta → solo su texto y «Ver conversación»; las dos
       opciones cerradas por el mismo motivo (`sin_permiso`,
       `la_lleva_otra_persona`) → solo ese texto; sin plantillas → el estado
       de T12; lo demás → el formulario; el `GET` falla → «No se pudo
       cargar. Vuelve a abrir el formulario.»
    3. En el hueco que dejó T12 (sustituye el comentario): `<fieldset>` con
       `<legend>` «Quién atiende la respuesta» y dos
       `<input type="radio" name="atiende">`, «Agente» y «Yo». La elegida al
       abrir es `predeterminada`. Una opción no disponible va `disabled` y
       con su texto debajo (`TEXTO_DE_MOTIVO`).
    4. Al enviar manda también `atiende` y `situacion` (la del `GET`). Con
       `409 atencion_cambio` o `409 agente_no_disponible`: muestra el
       mensaje del servidor y **vuelve a pedir el `GET`**.
    5. `onStarted(conversationId, atiende, aviso)`; en `contacts-client.tsx`
       las tres salidas de plan § 6.3: «Yo» sin aviso → a la Bandeja, como
       hoy; «Agente» → se queda, con «Enviado. El agente contestará cuando
       la persona responda.» y «Ver conversación»; `no_se_devolvio` →
       «Enviado, pero la conversación sigue contigo: devuélvela al agente
       desde la Bandeja.» y el mismo enlace.
  - **Hecho cuando**: `grep -c "Quién atiende la respuesta" src/components/contacts/start-conversation.tsx`
    → `1` (la `legend`; el comentario ya no está);
    `grep -c "Entrega 2" src/components/contacts/start-conversation.tsx` → `0`;
    `grep -c "api/agenda" src/components/contacts/start-conversation.tsx` → `0` (R3);
    `git diff --stat $(cat scratch/base-081b.txt)..HEAD -- src/components/plantilla-campos.tsx | wc -l | tr -d ' '`
    → `0`; el gate en verde.

- [x] **T24** [E2] · Guion nuevo: arnés y sección `atiende`. *Necesita: T23*
  - **Hecho**: `52a12b5` (un solo commit con la T26) · 29 de 29 en la Q07.
  - **Entrega** · archivos: `scripts/e2e-quien-atiende.mjs` (nuevo), `package.json` (una línea) · prueba: la Q07 · commit `test(081): guion de quién atiende, sección atiende`
  - **Qué hacer**
    1. Arnés: como el de `scripts/e2e-ajustes-piloto.mjs` (la misma
       preparación, `visitar`, `persona` y `telefono`), con
       `secciones(["atiende", "cerebro"])` (la segunda, vacía, con un
       comentario `// T26`).
    2. El cerebro falso (`levantarCerebroFalso({ base: BASE, botKey: process.env.BOT_API_KEY, responder: "ninguna" })`),
       levantado una vez antes de las secciones, y el ayudante `agente` de
       [e2e.md § 2](e2e.md#2-entorno-y-bibliotecas), tal cual. En el
       `finally`: `agente(false)`, cerrar el cerebro falso y el navegador.
    3. Los datos: las dos plantillas, `SUP` (supervisor, con **todas** las
       sedes) y `REC` (`member`, con la predeterminada) ([e2e.md § 3](e2e.md#3-datos)).
    4. Las **29 filas** de la sección `atiende` de
       [e2e.md § 4.2](e2e.md#sección-atiende), **en ese orden** (varias
       filas reutilizan la conversación de una anterior). La primera es
       `A0 el agente se pudo encender`: si falla, el resto de la sección se
       omite con `omitir(...)`.
    5. `package.json`: `"test:e2e:quien-atiende": "node --env-file=.env scripts/e2e-quien-atiende.mjs"`,
       después de `test:e2e:ajustes-piloto`.
  - **Hecho cuando**: `node --check scripts/e2e-quien-atiende.mjs` sale 0;
    `node scratch/etiquetas-081.mjs scripts/e2e-quien-atiende.mjs A` →
    `29 de 29`; `grep -c 'ok("A[0-9]* ' scripts/e2e-quien-atiende.mjs` → `29`;
    `git diff --stat $(cat scratch/base-081b.txt)..HEAD -- scripts/e2e-ajustes-piloto.mjs | wc -l | tr -d ' '`
    → `0`.

- [x] **Q07** [E2] · Hito H6: Agente o Yo. *Necesita: T20–T24*
  1. `git status --short` → vacío. Gate, app parada:
     `pnpm typecheck && pnpm lint && pnpm build > /dev/null 2>&1 && pnpm test > scratch/q07-test.log 2>&1; echo "exit=$?"`
     → `exit=0`.
  2. `lsof -tiTCP:3261 -sTCP:LISTEN | wc -l | tr -d ' '` → `0` (el puerto
     del cerebro falso está libre).
  3. `sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q07.log`
     → `health=200`.
     `export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell`
     `for n in 1 2; do SECCIONES=atiende node --env-file=.env.e2e-075 scripts/e2e-quien-atiende.mjs > scratch/q07-atiende-$n.log 2>&1; echo "corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/q07-atiende-$n.log) ok=$(grep -c '  OK  A' scratch/q07-atiende-$n.log) skip=$(grep -c '  SKIP' scratch/q07-atiende-$n.log)"; done`
     → dos líneas `exit=0 fallos=0 ok=29 skip=0`.
  4. El agente quedó apagado:
     `psql "$(sh scratch/url-075.sh vocero_075_e2e)" -Atc "select count(*) from agent_profile where enabled"`
     → `0`. `sh scratch/parar-075.sh` → `0`.
  5. **El formulario de la Entrega 1 sigue igual con el bloque nuevo
     encima** (sobre base nueva, la sección `plantilla` del guion de la
     Entrega 1, que no se tocó):
     `sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q07-p.log`
     → `health=200`.
     `for n in 1 2; do SECCIONES=plantilla node --env-file=.env.e2e-075 scripts/e2e-ajustes-piloto.mjs > scratch/q07-plantilla-$n.log 2>&1; echo "corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/q07-plantilla-$n.log) ok=$(grep -c '  OK  P' scratch/q07-plantilla-$n.log)"; done`
     → dos líneas `exit=0 fallos=0 ok=11`. `sh scratch/parar-075.sh` → `0`.
  6. Los guiones que ya llamaban a la ruta y el de la cuenta del doctor,
     cada uno sobre base nueva:
     `sh scratch/regresion-081.sh q07 agendar-semana profesionales-cuenta alta-manual cuenta-de-mensajes`
     → cuatro líneas;
     `for G in agendar-semana profesionales-cuenta alta-manual cuenta-de-mensajes; do comm -13 scratch/q06-$G.fallos scratch/q07-$G.fallos | sed "s/^/$G NUEVO: /"; done`
     → no imprime nada.
     `grep -c "  OK  P1 todas las rutas GET cerradas al rol responden 403" scratch/q07-profesionales-cuenta.log`
     → `1` (incluye el `GET` nuevo, por la fila de T22).
  7. Ningún secreto en los logs:
     `grep -cF "$(grep '^BOT_API_KEY=' .env.e2e-075 | cut -d= -f2-)" scratch/q07-atiende-1.log`
     → `0`.
  - **Evidencia**: las salidas de los pasos 3, 4, 5 y 6.
  - **Hecho el 31 de diciembre de 2026**: en `4d0ff0d`: `atiende` ×2 `exit=0 fallos=0 ok=29 skip=0`; agentes encendidos `0` (medido tras correr el guion entero en la Q09); `plantilla` ×2 `exit=0 fallos=0 ok=11`; los cuatro guiones del paso 6 sin fallos nuevos (la misma corrida que la Q09, paso 9); P1 `1`; llave en los logs `0`. En el segundo carril (puerto 3290).

## Fase 7 · Lo que ve el cerebro [X1–X4] — hito H7

- [x] **T25** [E2] [P] · El contexto trae las plantillas enviadas. *Necesita: Q06* [X1–X4]
  - **Hecho**: `0a5774e` · 8 pruebas de `ajustes-piloto-contexto.test.ts` y 7 de `openapi.test.ts` en verde.
  - **Corregido el 31 de diciembre de 2026**: `bc2a1ad` · la plantilla sigue viniendo después de que el agente contesta (K10 de la [spec](spec.md)); siguen siendo 8 pruebas y 7 de `openapi.test.ts`, en verde.
  - **Entrega** · archivos: `src/lib/plantillas-enviadas.ts` (nuevo), `src/server/inbox/plantillas-enviadas.ts` (nuevo), `src/app/api/bot/context/route.ts`, `docs/openapi.json`, `tests/unit/ajustes-piloto-contexto.test.ts` (nuevo), `tests/unit/bot-context-recordatorios.test.ts` (solo una línea `vi.mock`) · commit `feat(081): el cerebro ve las plantillas que el negocio envió`
  - **Casos con nombre**: `081 X1 trae la fecha y el texto de cada plantilla` · `081 X1 nunca más de tres y la más vieja primero` · `081 X1 nunca de hace más de treinta días, haya o no mensajes del agente` · `081 X1 una plantilla que falló no entra` · `081 X1 el texto se corta en 1024` · `081 X2 sin plantillas el contexto no trae el campo` · `081 X2 una plantilla anterior a un mensaje del agente sigue viniendo` · `081 X3 un mensaje automático no entra`
  - **Qué hacer** — [plan § 7](plan.md). **La regla es una sola** (contrato
    § 3): como mucho 3; nunca de hace más de 30 días; la más vieja primero.
    1. `src/lib/plantillas-enviadas.ts`: `resumirPlantillas` y sus tres
       constantes. Pura: sin `import` de `@/server`.
    2. `src/server/inbox/plantillas-enviadas.ts`: `plantillasEnviadas`, con
       su lectura con `scoped()`; el resultado pasa por
       `resumirPlantillas`.
    3. La ruta: llama a `plantillasEnviadas` **después** de todas sus
       lecturas de hoy y añade el campo **solo** si la lista no está vacía
       (`...(plantillas.length ? { plantillasEnviadas: plantillas } : {})`).
    4. `tests/unit/bot-context-recordatorios.test.ts` (la única prueba que
       carga la ruta): añade
       `vi.mock("@/server/inbox/plantillas-enviadas", () => ({ plantillasEnviadas: async () => [] }));`
       Nada más cambia en ella. No toques `profesionales-contexto`,
       `bot-context-bsuid` ni `agenda-context`.
    5. `docs/openapi.json`: `plantillasEnviadas` en el esquema
       `conversation` de `/api/bot/context`, **no requerido**, con la regla
       del [contrato § 3](contracts/ajustes-piloto.md#3-contexto-del-cerebro--entrega-2)
       en su descripción.
  - **Prueba**: los siete casos de la regla sobre `resumirPlantillas`
    (pura); `X2 sin plantillas…` sobre la ruta, con `plantillasEnviadas`
    simulada devolviendo `[]` (`"plantillasEnviadas" in body.conversation`
    es `false`) y devolviendo un elemento (sí está).
  - **Hecho cuando**: la prueba nueva,
    `pnpm test tests/unit/bot-context-recordatorios.test.ts` y
    `pnpm test tests/unit/openapi.test.ts` verdes;
    `node -e "JSON.parse(require('fs').readFileSync('docs/openapi.json','utf8'))"`
    sale 0; `git diff --stat -- src/app/api/bot | grep -c "|"` → `1`
    (solo `context/route.ts`).

- [x] **T26** [E2] · Guion: sección `cerebro`. *Necesita: T24, T25*
  - **Hecho**: `52a12b5` (un solo commit con la T24) · 6 de 6 en la Q08.
  - **Corregido el 31 de diciembre de 2026**: `bc2a1ad` · la fila `X2` de cuando el agente contesta afirma ahora que la lista sigue igual.
  - **Entrega** · archivo: `scripts/e2e-quien-atiende.mjs` · prueba: la Q08 · commit `test(081): guion de quién atiende, sección cerebro`
  - **Qué hacer**: las **6 filas** de la sección `cerebro` de
    [e2e.md § 4.2](e2e.md#sección-cerebro), con `persona("cerebro", n)` y
    las dos llamadas de la fila N6 de T00 (el contexto con `cerebro(...)`;
    la respuesta del agente con `POST /api/bot/messages`). La sección
    enciende el agente al empezar (`agente(true)`); el cerebro falso es el
    que el arnés ya levantó.
  - **Hecho cuando**: `node --check` sale 0;
    `node scratch/etiquetas-081.mjs scripts/e2e-quien-atiende.mjs X` →
    `6 de 6`; `grep -c 'ok("X[0-9]* ' scripts/e2e-quien-atiende.mjs` → `6`.

- [x] **Q08** [E2] · Hito H7: el cerebro ve la plantilla. *Necesita: T25, T26*
  1. `git status --short` → vacío. Gate, app parada (log
     `scratch/q08-test.log`) → `exit=0`.
  2. `sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q08.log`
     → `health=200`. Con `PLAYWRIGHT_CHROMIUM_EXECUTABLE` exportada:
     `for n in 1 2; do SECCIONES=cerebro node --env-file=.env.e2e-075 scripts/e2e-quien-atiende.mjs > scratch/q08-cerebro-$n.log 2>&1; echo "corrida $n exit=$? fallos=$(grep -c '  FAIL' scratch/q08-cerebro-$n.log) ok=$(grep -c '  OK  X' scratch/q08-cerebro-$n.log)"; done`
     → dos líneas `exit=0 fallos=0 ok=6`.
     `psql "$(sh scratch/url-075.sh vocero_075_e2e)" -Atc "select count(*) from agent_profile where enabled"`
     → `0`. `sh scratch/parar-075.sh` → `0`.
  3. El contrato del cerebro sigue documentado:
     `pnpm test tests/unit/openapi.test.ts > /dev/null 2>&1; echo "exit=$?"`
     → `exit=0`; `grep -c "plantillasEnviadas" docs/openapi.json` ≥ `1`.
  4. El guion del contexto del cerebro, sobre base nueva:
     `sh scratch/regresion-081.sh q08 profesionales-cerebro` → una línea;
     `comm -13 scratch/q06-profesionales-cerebro.fallos scratch/q08-profesionales-cerebro.fallos`
     → no imprime nada.
  - **Evidencia**: las salidas de los pasos 2, 3 y 4.
  - **Hecho el 31 de diciembre de 2026**: en `4d0ff0d`: `cerebro` ×2 `exit=0 fallos=0 ok=6`; agentes encendidos `0`; `openapi.test.ts` en 0; `profesionales-cerebro` 28/28 sin fallos nuevos (la misma corrida que la Q09, paso 9). En el segundo carril (puerto 3290).

## Fase 8 · Cierre de la Entrega 2 — hito H8

- [x] **T27** [E2] · Documentos de la Entrega 2. *Necesita: Q07, Q08*
  - **Hecho**: `074ecd0` · los `grep` de «Hecho cuando» dan lo esperado.
  - **Entrega** · archivos: `tests/e2e/us-ajustes-piloto.md`, `specs/README.md`, `CLAUDE.md`, `AGENTS.md` · prueba: los `grep` de «Hecho cuando» · commit `docs(081): quién atiende la respuesta y lo que ve el cerebro`
  - **Qué hacer**
    1. `tests/e2e/us-ajustes-piloto.md`: el apartado «Entrega 2»: qué cubre
       cada sección de `scripts/e2e-quien-atiende.mjs` (`atiende`,
       `cerebro`) y cómo se corre (necesita el puerto 3261 libre para el
       cerebro falso).
    2. `CLAUDE.md`: en la fila del mapa «La ingesta/envío de mensajes»,
       añade `src/server/inbox/iniciar-conversacion.ts` («escribir primero:
       quién atiende la respuesta») y
       `src/server/inbox/plantillas-enviadas.ts` («lo que el cerebro ve de
       las plantillas»). `AGENTS.md`: lo mismo en su fila `inbox/`.
    3. `specs/README.md`: el estado de la fila 081 pasa a «**Entrega 1 en
       producción…** (lo que ya diga) **Entrega 2 construida y verificada;
       sale junto con la versión de Nea que lee `plantillasEnviadas`.**»
    4. Sin nombres de personas ni datos de Oral 10 en ningún documento.
  - **Hecho cuando**: `grep -c "e2e-quien-atiende" tests/e2e/us-ajustes-piloto.md`
    ≥ `1`; `grep -c "iniciar-conversacion" CLAUDE.md AGENTS.md` ≥ `1` en los
    dos; `grep -c "Entrega 2 construida y verificada" specs/README.md` → `1`.

- [x] **Q09** [E2] · Definición de Hecho de la Entrega 2 — hito H8. *Necesita: T27*
  1. `git status --short` → vacío. `pmset -g batt | head -1` → `AC Power`.
  2. Gate completo, app parada:
     `pnpm typecheck && pnpm lint && pnpm build && pnpm test > scratch/q09-test.log 2>&1; echo "exit=$?"` → `exit=0`.
     `AGENDA=on PROFESIONALES=on pnpm test > scratch/q09-test-on.log 2>&1; echo "exit=$?"` → `exit=0`.
  3. **Trazabilidad**: `node scratch/trazabilidad-081.mjs 2` →
     `trazabilidad de la entrega 2 completa`. Y la de la Entrega 1 sigue
     completa: `node scratch/trazabilidad-081.mjs 1` →
     `trazabilidad de la entrega 1 completa`.
  4. **Lo que no se debía tocar** (regla 10):
     `git diff --stat $(cat scratch/base-081b.txt)..HEAD -- drizzle src/lib/db/schema.ts src/server/trabajo/operar.ts src/server/inbox/escritura-hilo.ts src/server/inbox/ingest.ts src/server/inbox/acceso-tramos.ts src/server/dispatch src/server/recordatorios src/server/agenda src/lib/auth/capacidades.ts src/lib/temas.ts src/lib/branding.ts src/lib/templates.ts src/components/agenda src/components/bookings src/components/settings src/components/inbox src/components/plantilla-campos.tsx src/app/api/settings scripts/e2e-ajustes-piloto.mjs integraciones | wc -l | tr -d ' '`
     → `0`.
     `git diff --stat $(cat scratch/base-081b.txt)..HEAD -- src/app/api/bot | grep -v "context/route.ts" | grep -c "|"`
     → `0`.
     `git diff --stat $(cat scratch/base-081b.txt)..HEAD -- package.json pnpm-lock.yaml | grep -c "pnpm-lock"`
     → `0`.
     Las pruebas de otras specs que cambiaron:
     `git diff --stat $(cat scratch/base-081b.txt)..HEAD -- tests/unit | grep -v "ajustes-piloto-"`
     → solo `bot-context-recordatorios.test.ts` (una línea). Cualquier otra
     se explica.
  5. **R3 por el código**:
     `grep -c "api/agenda" src/components/contacts/start-conversation.tsx src/components/contacts/contacts-client.tsx`
     → `0` en los dos.
  6. **Los dos guiones de la 081, enteros, dos veces cada uno, cada uno
     sobre base nueva**:
     `sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q09.log; sh scratch/correr-075.sh e2e-quien-atiende q09-atiende; sh scratch/parar-075.sh`
     → `health=200`, dos líneas `exit=0 fallos=0`, `0`.
     `grep -c "  OK  " scratch/q09-atiende-1.log` → `35` (29 + 6);
     `grep -c "  SKIP" scratch/q09-atiende-1.log` → `0`.
     `sh scratch/base-075.sh > /dev/null; sh scratch/app-075.sh scratch/app-q09-e1.log; sh scratch/correr-075.sh e2e-ajustes-piloto q09-ajustes; sh scratch/parar-075.sh`
     → `health=200`, dos líneas `exit=0 fallos=0`, `0`.
     `grep -c "  OK  " scratch/q09-ajustes-1.log` → `51`.
  7. **Cada etiqueta de e2e.md § 4.2 está en el log**:
     `awk '/^### 4.2/,/^### 4.3/' specs/081-ajustes-piloto-oral10-2/e2e.md | grep -o '^| `[A-Z][0-9]* [^`]*`' | sed 's/^| `//; s/`$//' | sort -u > scratch/q09-etiquetas.txt; wc -l < scratch/q09-etiquetas.txt`
     → `35`.
     `while read -r e; do grep -qF "  OK  $e" scratch/q09-atiende-1.log || echo "FALTA $e"; done < scratch/q09-etiquetas.txt`
     → no imprime nada.
  8. **Interruptor apagado** (R3):

     ```bash
     sh scratch/base-075.sh > /dev/null && sh scratch/app-075.sh scratch/app-q09-gestion.log
     sh scratch/correr-075.sh e2e-profesionales-gestion q09-gestion
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     MODO=interruptor node --env-file=.env.e2e-075 scripts/e2e-profesionales-sin-bandera.mjs > scratch/q09-interruptor.log 2>&1; echo "interruptor exit=$? fallos=$(grep -c '  FAIL' scratch/q09-interruptor.log)"
     sh scratch/parar-075.sh; sleep 2
     ```

     → `health=200`; las dos corridas de `q09-gestion` con los mismos fallos
     que la línea base (`wc -l < scratch/q06-profesionales-gestion.fallos`);
     `interruptor exit=0 fallos=0`; `0`.
  9. **Regresión**:
     `sh scratch/regresion-081.sh q09 profesionales-cuenta profesionales-gestion agendar-semana profesionales-cerebro alta-manual cuenta-de-mensajes`
     → seis líneas; y
     `for G in profesionales-cuenta profesionales-gestion agendar-semana profesionales-cerebro alta-manual cuenta-de-mensajes; do comm -13 scratch/q06-$G.fallos scratch/q09-$G.fallos | sed "s/^/$G NUEVO: /"; done`
     → no imprime nada.
  10. Ningún secreto en los logs:
      `grep -lF "$(grep '^BOT_API_KEY=' .env.e2e-075 | cut -d= -f2-)" scratch/q09-*.log | wc -l | tr -d ' '`
      → `0`.
  11. `sh scratch/parar-075.sh` → `0`. `git status --short` → vacío.
  - **Evidencia**: las salidas de los pasos 2, 3, 4, 6, 8 y 9.
  - **Hecho el 31 de diciembre de 2026**: en `4d0ff0d`: typecheck, lint y build en 0; 309 archivos y 4768 pruebas, también con las banderas encendidas; trazabilidad completa en las dos entregas; archivos vedados `0`; `e2e-quien-atiende` ×2 35 de 35 sin SKIP y las 35 etiquetas de e2e.md en el log; `e2e-ajustes-piloto` ×2 51 de 51; `gestion` ×2 75/75, interruptor apagado `exit=0 fallos=0` y, además de lo pedido, sin bandera ×2 82/82 después de `gestion` en la misma base; los seis guiones de regresión sin fallos nuevos (paso 9, en el segundo carril: puerto 3290); llave en los logs `0`.
  - **Repetido tras la corrección de K10, el 31 de diciembre de 2026**: en `18c4cd1`: typecheck, lint y build en 0; 309 archivos y 4768 pruebas; trazabilidad de la entrega 2 completa; `e2e-quien-atiende` ×2, cada una sobre base y app nuevas, 35 de 35 sin SKIP; `profesionales-cerebro` 28/28 y `recordatorios` 438/438 una vez cada uno.

## Fase 9 · La Entrega 2 sale con Nea — hito H9

Cada paso que toca producción u otro proyecto lo **confirma el dueño** antes
de hacerse. La Entrega 2 **no se fusiona** antes de la O04.

- [x] **O03** [E2] · El encargo a Nea. *Necesita: el visto bueno del dueño. Puede empezar antes de la Q09: trabaja contra el contrato escrito*
  1. Un agente en el proyecto de Nea (su fork, `sramzz/nea-agent`; nunca el
     repositorio de origen) recibe [nea.md](nea.md) y el
     [contrato § 3](contracts/ajustes-piloto.md#3-contexto-del-cerebro--entrega-2).
     Desde este repositorio no se edita nada de Nea, ni se hace `git fetch`
     en su clon.
  2. Ese agente informa con: PR, **etiqueta y digest** de la imagen
     publicada, commit, y la prueba de cada punto N1–N4.
  - **Evidencia**: PR, etiqueta, digest y commit de Nea. Sin probar desde
    aquí: cómo contesta el modelo con el dato nuevo.
  - **Hecho el 31 de diciembre de 2026**: en `sramzz/nea-agent`, los PR #8
    (lee `plantillasEnviadas`) y #9 (se presenta como asistente virtual en
    su primera respuesta), fusionados por el dueño; etiqueta
    `v2.1.0-fork.6` en el commit `1d0a834`; imagen
    `ghcr.io/sramzz/nea-agent:2.1.0-fork.6@sha256:3517de01958b6bfb658aa362bf679c6b916f53cc050108dff63e61c85d46469c`.
    Comprobado desde aquí: la fusión, la etiqueta y el digest en el
    registro, y la lectura del cambio en el prompt. Sin repetir desde
    aquí: la batería de pruebas de Nea (la informa su agente). Sin probar:
    cómo contesta un modelo real con el dato nuevo (O05).

- [x] **O04** [E2] · Despliegue conjunto: el CRM primero, Nea después. *Necesita: Q09, O03 y el visto bueno del dueño*
  1. Respaldo de la base de Oral 10 desde Coolify (y de los archivos, uno
     tras otro); anota las dos horas en UTC.
  2. **El CRM.** Fusiona `081b-quien-atiende` en `codex/coolify-deploy` y
     haz `push` a los dos remotos (`vocero` y `origin`). Nunca con
     `--force`. Antes, a mano: `git branch --show-current` y `git remote -v`.
     Despliega en Coolify (manual). `GET /api/health` → `ok: true`,
     `features.profesionales: true` y el commit de la fusión.
     (En este punto el CRM ya envía `plantillasEnviadas` y la versión vieja
     de Nea aún no lo lee: por eso el paso 3 va **enseguida**, sin que
     nadie use «Escribir primero» entre los dos.)
  3. **Nea.** En `integraciones/nea/Dockerfile`, la línea `FROM` pasa a la
     etiqueta **y el digest** que informó la O03
     (`FROM ghcr.io/sramzz/nea-agent:<etiqueta>@sha256:<digest>`). **Un
     commit propio**: `chore(nea): imagen <etiqueta> (081)`. `push` a los
     dos remotos. Despliega (manual).
  4. Con sesión de propietario: `GET /api/agent/brain-status` → la versión
     nueva, alcanzable, despacho activo. `GET /api/health` → `200`.
  5. Con sesión de propietario:
     `GET /api/contacts/<un contacto de prueba>/start-conversation` → `200`
     con `opciones` y `predeterminada`.
  6. `specs/README.md`: el estado de la fila 081 pasa a «**En producción en
     Oral 10: Entrega 1 desde el <fecha>; Entrega 2 desde el <fecha>
     (commit `<hash>`), con Nea `<etiqueta>`.**» (commit de documentos y
     `push` a los dos remotos).
  - **Evidencia**: horas de los respaldos, los dos commits desplegados, la
    salida de `health`, la de `brain-status` y la respuesta del paso 5.
  - **Vuelta atrás**: Nea, con la línea `FROM` anterior
    (`git log -p integraciones/nea/Dockerfile`) y redesplegar; el CRM, con
    `git revert -m 1 <commit de la fusión>`, `push` y redesplegar. Si se
    devuelve solo Nea, se devuelve también el CRM: «Agente» por defecto no
    se queda en producción con un agente que no lee la plantilla (D5). No
    hay datos que deshacer.
  - **Hecho el 1 de enero de 2027 (UTC; 31 de diciembre por la noche en
    Colombia), con el visto bueno del dueño a un solo despliegue**: la
    aplicación de Coolify reconstruye el CRM y Nea a la vez, así que los
    pasos 2 y 3 fueron uno: la línea `FROM` ya iba en la rama (`5333340`)
    y no hubo un rato con el CRM nuevo y Nea vieja. Antes de publicar, en
    `210c6bb`: typecheck, lint y build en 0; 309 archivos y 4768 pruebas.
    - Respaldos, uno tras otro, los dos `success`: base 03:10:24 UTC,
      archivos 03:10:36 UTC.
    - `push` de `codex/coolify-deploy` a `vocero` y a `origin`:
      `823723f..210c6bb`, sin `--force`.
    - Despliegue `finished` en 225 s. `GET /api/health` → `ok: true`,
      `commit: "210c6bb"`, `commitVerified: true`,
      `features.profesionales: true`, webhooks pendientes `0`.
    - `GET /api/agent/brain-status` → `version: "2.1.0-fork.6"`,
      `commit: "1d0a834"`, `reachable: true`, `dispatch.active: true`,
      `problem: null`, `pending: 0`.
    - `GET /api/contacts/<id>/start-conversation` en tres contactos →
      `200`, `situacion: "con_agente"`, las dos opciones disponibles,
      `predeterminada: "agente"`.
    - Sesión cerrada (`brain-status` después → `401`); credenciales y
      cookies borradas.
    - Nada se envió por WhatsApp ni se escribió ningún dato en producción.

- [ ] **O05** [E2] · Prueba en vivo de la Entrega 2 y limpieza. *Necesita: O04*
  1. Contactos → crear un **contacto de prueba** con un teléfono de prueba
     del equipo → «Escribir primero»: «Agente» viene elegido. Enviar.
     Comprobar por la API que la conversación quedó sin responsable y con el
     agente encendido, y que en la Bandeja dice «En atención con IA».
  2. Responder desde ese teléfono algo corto que solo se entienda con la
     plantilla delante (por ejemplo «sí, por favor»). Leer por la API que el
     agente contestó, que la conversación sigue sin responsable, y que la
     respuesta es coherente con la plantilla.
  3. Otro envío con «Yo» a ese mismo contacto cuando la ventana se cierre (o
     a un segundo contacto de prueba): la conversación queda con quien
     envió.
  4. **Limpieza.** Con la cuenta del propietario, eliminar las
     conversaciones de prueba **junto con su contacto**
     (`DELETE /api/conversations/<id>?contacto=1`, o desde la Bandeja
     marcando que se borre también la persona).
  5. Recordatorio: los doctores «Prueba» y el álbum de imágenes de prueba
     siguen en producción hasta la salida en vivo; esta tarea no los quita.
  - **Evidencia**: los ids de las conversaciones de prueba (ya eliminadas)
    y la respuesta de `GET /api/contacts/<id>/start-conversation` antes de
    enviar.

---

## Trazabilidad

Cada criterio, con su prueba unitaria (los casos que empiezan por «081», en
los archivos `tests/unit/ajustes-piloto-*.test.ts`) y su etiqueta de guion.
La Q05 (Entrega 1) y la Q09 (Entrega 2) buscan cada texto entre comillas
invertidas de su tabla.

### Entrega 1

Guiones: `scripts/e2e-ajustes-piloto.mjs` y, donde se dice, los dos guiones
de pantallas que T09 ajusta.

| Criterio | Tareas | Prueba unitaria | Etiqueta de guion |
|---|---|---|---|
| H1 | T02, T05, T10 | — | `H1 Editar horario semanal abre la hoja sin cambiar de ruta` · `H1 en 1280 px la hoja y el calendario se ven a la vez` · `H1 en 1024 px la hoja va encima sin desplazamiento horizontal` |
| H2 | T04, T10 | — | `H2 la hoja tiene los controles del editor` · `H2 la hoja muestra un solo título` · `H2 Solo algunos muestra los tipos del doctor en la hoja` · `H2 una franja fuera del horario de atención avisa en la hoja` · `H2 Quitar franja quita la fila y se guarda` · de la 075: `D2 Solo algunos se guarda y se conserva al recargar` · `D4 una franja fuera del horario avisa` |
| H3 | T04, T05, T10 | — | `H3 guardar actualiza Cada semana sin recargar` · `H3 el horario quedó guardado` · de la 075: `S2 un cambio que deja citas fuera avisa y cambia el botón` |
| H4 | T05, T09 | — | `P3 Mi disponibilidad abre la hoja de su horario` · `L5 la cuenta del doctor edita su semana en la hoja` · `S2 la doctora retira su solicitud desde el editor` |
| H5 | T01, T06, T10 | `081 H5 un horario igual en otro orden no tiene cambios` · `081 H5 cambiar una hora es un cambio` · `081 H5 cambiar lo que atiende una franja es un cambio` · `081 H5 Solo algunos sin nada marcado no es Todo` | `H5 sin cambios la hoja cierra sin preguntar` · `H5 cerrar con cambios pregunta antes de descartar` · `H5 Seguir editando conserva el cambio` · `H5 Esc con cambios pregunta y no cierra la hoja` · `H5 cambiar de doctor con cambios pregunta` · `H5 Agregar con cambios pregunta` · `H5 Descartar cambios cierra la hoja y no guarda` |
| H6 | T04, T09, T10 | — | `H6 la hoja no lista ausencias ni tiene Agregar ausencia` · `H6 accion=no-atiende sigue abriendo el formulario` · `U4 el editor semanal ya no lista ausencias` · `D3 No atiende crea una ausencia y Quitar la borra` |
| H7 | T03, T08, T10 | `081 H7 la ruta de la hoja lleva doctor y accion` · `081 H7 sin doctor la ruta es la de la cuenta propia` | `H7 la dirección vieja del editor redirige a la hoja` · `H7 un doctor que no existe sigue dando 404` · `H7 quien no es doctor va a Doctores desde la dirección de la cuenta` |
| H8 | T08, T10 | — | `H8 la fila de Doctores enlaza a Disponibilidad` |
| H9 | T03, T07, T10 | — | `H9 un doctor inactivo se abre por enlace con su aviso` · `H9 el horario de un doctor inactivo se puede guardar` · `H9 al elegir otro doctor el inactivo sale de la lista` · `H9 sin doctores activos, el inactivo se abre igual` |
| H10 | T02, T04, T10 | — | `H10 en 390 px la hoja ocupa la pantalla` · `H10 en 390 px Guardar queda a la vista` · `D1 el editor cabe en 390 px` |
| H11 | T08 | — | Q05, paso 8: los dos guiones sin bandera y el modo interruptor, sin cambios |
| P1 | T11, T12, T14 | `081 P1 la vista previa conserva los saltos de línea` | `P1 la vista previa muestra el texto con sus saltos de línea` · `P1 lo enviado es lo que mostró la vista previa` |
| P2 | T11, T12, T14 | `081 P2 el hueco tras el saludo es el nombre de la persona` · `081 P2 un hueco repetido es un solo campo` | `P2 el nombre de la persona viene puesto` |
| P3 | T11, T12, T14 | `081 P3 los demás huecos son Dato N con su pista` · `081 P3 la pista no cruza otro hueco ni un signo de corte` · `081 P3 sin saludo ningún hueco es el nombre` | `P3 los otros huecos se llaman Dato N y dicen dónde van` · `P3 sin saludo todos los huecos son Dato N` |
| P4 | T12, T14 | — | `P4 escribir cambia la vista previa` |
| P5 | T11, T12, T14 | `081 P5 faltantes lista los huecos vacíos` | `P5 con un hueco vacío el botón dice qué falta` |
| P6 | T12, T14 | — | `P6 la nota de encabezado, pie y botones está` |
| P7 | T11, T12, T14 | `081 P7 un nombre sin letras deja el campo vacío` | `P7 un contacto sin nombre deja el campo vacío` |
| P8 | T13, T14 | — | `P8 la Bandeja usa el mismo formulario` |
| P9 | T12, T14 | — | `P9 la frase de arriba vale para cualquier persona` |
| M1 | T16, T18 | — | `M1 el propietario ve Color de acento en Apariencia` |
| M2 | T15, T16, T18 | `081 M2 solo el color conserva nombre y moneda` · `081 M2 un cuerpo vacío es 422` · `081 M2 el cuerpo completo sigue valiendo` | `M2 guardar el color cambia el acento de la app` · `M2 guardar el color conserva nombre, moneda y favicon` · `M2 la pantalla de entrada usa el color nuevo` · `M2 un cuerpo vacío da 422` · `M2 el cuerpo completo sigue valiendo` |
| M3 | T16, T18 | — | `M3 quien no es propietario no ve la tarjeta y lee la frase` |
| M4 | T15, T17, T18 | `081 M4 solo el nombre conserva el color` | `M4 Marca ya no tiene el selector y enlaza a Apariencia` · `M4 guardar el nombre en Marca conserva el color` |
| M5 | T16, T18 | — | `M5 cambiar a otro tema claro conserva el acento` |
| M6 | T15, T18 | `081 M6 quien no es propietario recibe 403` | `M6 un supervisor recibe 403 al guardar el color` |

### Entrega 2

Guiones: `scripts/e2e-quien-atiende.mjs` y, donde se dice,
`scripts/e2e-profesionales-cuenta.mjs`.

| Criterio | Tareas | Prueba unitaria | Etiqueta de guion |
|---|---|---|---|
| (preparación) | T24 | — | `A0 el agente se pudo encender` |
| A1 | T20, T22, T23, T24 | `081 A1 una persona sin conversación ofrece Agente por defecto` · `081 A1 el GET devuelve la decisión` · `081 A1 la cuenta del doctor recibe 403 en el GET` | `A1 el GET dice que Agente es la opción por defecto` · `A1 el formulario pregunta quién atiende con Agente elegido` · del guion de la cuenta: `P1 todas las rutas GET cerradas al rol responden 403` |
| A2 | T21, T23, T24 | `081 A2 Agente envía sin tomar la conversación` · `081 A2 el mensaje lleva el autor aunque no haya responsable` · `081 A2 sin responsable se comprueba que quien envía ve el tramo` · `081 A2 el aviso a la Bandeja sale por publicarEnHilo` | `A2 con Agente el formulario se queda en Contactos y enlaza la conversación` · `A2 la conversación queda sin responsable y con la IA encendida` · `A2 la plantilla salió por WhatsApp` · `A2 el mensaje guarda quién lo envió` · `A2 la Bandeja la muestra En atención con IA` |
| A3 | (sin código: ya lo hace el despacho) | — | `A3 la respuesta de la persona llega al cerebro` · `A3 la respuesta no entra a la cola de personas (5 s)` |
| A4 | T21, T23, T24 | `081 A4 Yo toma y envía como hoy` | `A4 con Yo la conversación queda con quien envió y la IA apagada` · `A4 con Yo la app va a la Bandeja` · `A4 Yo toma una conversación de la cola y envía` |
| A5 | T20, T21, T23, T24 | `081 A5 sin cerebro, apagado o en pausa el motivo es el suyo` · `081 A5 pedir Agente sin agente da agente_no_disponible` | `A5 con el agente apagado, Agente no está disponible y Yo es la opción por defecto` · `A5 pedir Agente con el agente apagado da 409` · `A5 el formulario muestra el motivo y elige Yo` · `A5 con la persona en pausa el motivo es contacto_en_pausa` |
| A6 | T20, T21, T23, T24 | `081 A6 la conversación propia ofrece Agente` · `081 A6 la propia se devuelve al agente después de enviar` · `081 A6 si no se puede devolver, avisa y queda con quien envió` | `A6 una conversación propia vuelve al agente` · `A6 el formulario avisa cuando la conversación sigue contigo (respuesta simulada)` |
| A7 | T21, T24 | `081 A7 en pausa enciende la IA después de enviar` | `A7 una conversación en pausa sin responsable enciende la IA` |
| A8 | T20, T23, T24 | `081 A8 en la cola solo se ofrece Yo` · `081 A8 si la lleva otra persona no se ofrece nada` | `A8 en la cola, Agente no está disponible y Yo sí` · `A8 si la lleva otra persona no se puede con ninguna opción` |
| A9 (y K13) | T21, T22, T23, T24 | `081 A9 si la situación cambió dentro del candado no se envía` · `081 A9 si la situación no es la que vio el formulario no se envía` · `081 A9 el POST pasa la situación que vio el formulario` | `A9 si la atención cambia con el formulario abierto, no se envía y lo dice` |
| A10 | T20, T23, T24 | `081 A10 la ventana abierta cierra las dos opciones` | `A10 con la ventana abierta el POST responde 409` · `A10 el GET dice que la ventana está abierta` · `A10 el formulario lo dice al abrir` |
| A11 | T20, T22, T23, T24 | `081 A11 sin permiso no se ofrece nada salvo en la propia` · `081 A11 sin permiso el POST responde 403` | `A11 recepción no puede abrir una conversación nueva` |
| A12 | T22, T24 | `081 A12 sin atiende vale yo` · `081 A12 la cuenta del doctor recibe en el POST el 404 del ejecutor` | `A12 sin atiende la ruta se comporta como hoy` |
| A13 | (sin código: la Bandeja no cambia) | — | `A13 una plantilla desde la Bandeja no cambia quién atiende` |
| A14 | T21 | `081 A14 con Agente, si el envío falla la atención no cambia` · `081 A14 con Yo sobre una propia, si el envío falla la atención no cambia` | — (el wa-mock no rechaza plantillas a pedido) |
| A15 | T21 | `081 A15 con Yo sobre una que no llevaba, si el envío falla queda tomada` | — (igual) |
| K4 | T21, T24 | `081 K4 Yo toma una conversación que nadie lleva` | `A4 Yo toma una conversación de la cola y envía` |
| X1 | T25, T26 | `081 X1 trae la fecha y el texto de cada plantilla` · `081 X1 nunca más de tres y la más vieja primero` · `081 X1 nunca de hace más de treinta días, haya o no mensajes del agente` · `081 X1 una plantilla que falló no entra` · `081 X1 el texto se corta en 1024` | `X1 el contexto trae la plantilla enviada` · `X1 el texto es el rellenado` · `X1 después de responder la persona, la plantilla sigue en el contexto` |
| X2 | T25, T26 | `081 X2 sin plantillas el contexto no trae el campo` · `081 X2 una plantilla anterior a un mensaje del agente sigue viniendo` | `X2 sin plantillas el campo no viene` · `X2 cuando el agente contesta, la plantilla sigue en el contexto` |
| X3 | T25 | `081 X3 un mensaje automático no entra` | — |
| X4 | T25, T26 | — (la prueba del contrato, `tests/unit/openapi.test.ts`) | `X4 el resto del contexto no cambió` |
| N1–N4 | O03 | En el proyecto de Nea ([nea.md](nea.md)) | — |

## Lo que queda para el dueño

No queda ninguna pregunta abierta: las tres que decidían el alcance están
respondidas (D5, D6, D7 de la [spec](spec.md#decidido-por-el-dueño)).

1. **Dar el visto bueno**, cada uno en su momento:
   - Entrega 1: al respaldo, la fusión y el despliegue (O01) y a la prueba
     en vivo (O02).
   - Entrega 2: al encargo de Nea (O03, que puede empezar ya), al
     despliegue conjunto (O04) y a la prueba en vivo (O05).
2. **Tres decisiones de Claude que no se le preguntaron** y puede corregir
   cuando quiera ([spec § Decidido por Claude](spec.md#decidido-por-claude-corregibles)):
   K3 (un doctor inactivo se abre por enlace), K4 («Yo» toma una
   conversación que nadie lleva) y K5 (se rellena el primer nombre).
3. Nada que probar a mano: lo que se puede comprobar lo comprueban las `Q`.
   Lo que no se puede comprobar desde aquí está dicho en
   [plan § 11](plan.md): sobre todo, cómo contesta el modelo con el dato
   nuevo, que solo se ve en la O05.

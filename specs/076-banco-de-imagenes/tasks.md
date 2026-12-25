# Tareas 076 — Banco de imágenes

[Spec](spec.md) · [Plan, firmas y guiones](plan.md) ·
[Contrato](contracts/banco-imagenes.md) · [Entorno y datos](quickstart.md)

> **Estado (25 de diciembre de 2026): en producción en Oral 10, probado en
> vivo y aprobado por el dueño; faltan las fotos reales (O04, pasos 2 a 5).**
> Antes (20 de diciembre): construido y verificado; faltaban las tareas del
> dueño (O01–O04). T01–T33 y Q01–Q09 hechas. Última pasada de
> Q09, sobre una base nueva: `192` archivos y `2395` pruebas unitarias en
> verde, `pnpm build` en 0; `e2e-banco-imagenes` `89/89` y
> `e2e-banco-imagenes-pantalla` `40/40`, dos veces seguidas cada uno; las
> regresiones `imagenes` `46/46`, `arrastrar-imagen` `32/32`, `etapa`
> `31/31`, `meta-lenta` `15/15` y `kb-editar` `37/37`. Una revisión
> independiente (Q02–Q09 de nuevo, más diez cambios dañinos puestos a
> propósito para ver si alguna prueba los detectaba) encontró siete huecos,
> cerrados fuera de las tareas con su prueba primero (commits `fix(076): …`
> y `test(076): …` posteriores a T30): el tope del cuerpo al subir se
> aplica mientras se lee; un fallo del almacenamiento ya no pasa por imagen
> perdida (`ErrorLecturaImagen`); anotar un envío nunca cambia la respuesta
> (ni cuando la imagen salió ni cuando Meta no contestó); el navegador no
> rechaza un archivo sin tipo; el diálogo de confirmar tiene tiempo límite;
> y hay pruebas nuevas del aislamiento entre organizaciones y de la pausa
> del agente. Nada se ha unido, publicado ni desplegado.
>
> El diseño de producto no cambió. Cambió cómo se verifica: estas tareas las
> construyen y verifican agentes, sin una persona en el bucle. Ninguna `Q`
> pide mirar la pantalla, hacer capturas ni comparar a ojo: cada criterio
> tiene una prueba unitaria con nombre o una comprobación de guion E2E con
> etiqueta, y cada `Q` es una lista de comandos con su salida esperada. Lo
> que solo puede hacer el dueño está en las tareas `O` y en
> [Lo que no cubre ninguna prueba automática](#lo-que-no-cubre-ninguna-prueba-automática).
>
> Las referencias al código se comprobaron contra `d32b3e9` (la 072
> terminada). La numeración cambió respecto del diseño del 5 de diciembre:
> ver [Renumeración](#renumeración). Son **33 `T`, 9 `Q` y 4 `O`**.
>
> Revisadas contra el código el mismo día (revisión de hechos): corregidas
> y con las tres decisiones de envío de
> [plan § 6](plan.md#cuando-meta-no-contesta-072), que el dueño confirma.

## Cómo leer esta lista

- **T·· = desarrollo. Q·· = verificación. O·· = operación.** Cada `T` está
  cubierta por una `Q`. Quien hace una `T` no marca su `Q`.
- **«Necesita»**: lo que debe estar hecho antes de empezar (las `T`, con su
  `Q` en verde cuando se dice `Q··`). No hay ciclos.
- **[P]**: se puede hacer a la vez que las demás [P] de su fase. Dos tareas
  [P] nunca tocan el mismo archivo. **Hechas una tras otra también
  funcionan**: ninguna [P] arranca la app ni toca la base (el puerto 3270 y
  la base de pruebas son de una sola tarea a la vez).
- **Entre corchetes**, los criterios que la tarea sirve (`B1.1`, `E3.2`…).
  Son los de la [trazabilidad](#trazabilidad).
- **Dónde se trabaja**: en la rama `076-banco-de-imagenes`, que ya existe
  y lleva estos documentos (Q01 comprueba que estás en ella).
  Sin ramas por tarea, sin PR, **sin `push`**.
- **Tamaño**: una `T` es un commit de unos 3 archivos y unas 150 líneas como
  mucho. Si crece, se parte antes de seguir y se anota aquí.
- **Ritual de cada `T`**:
  1. Si la tarea es de código, escribe primero la prueba y córrela: debe
     fallar. Guarda esa salida. **Los casos marcados «no regresión» ya pasan
     antes del código**: no es un error, es lo que fijan.
  2. Escribe el código hasta que la prueba pase.
  3. `pnpm typecheck && pnpm lint && pnpm test` en verde.
  4. **Un commit** con el mensaje exacto de la tarea, en español, que termina
     con una línea en blanco y
     `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Solo los
     archivos que la tarea nombra (`git add <archivos>`, nunca `git add -A`
     ni `git add .`).
  5. Si la tarea no se pudo cerrar, no hagas commit: deja escrito qué falló.
- **Ritual de cada `Q`**: corre los comandos en orden. Cada uno dice qué debe
  salir. Si algo sale distinto, la `Q` está en rojo: anota el comando y su
  salida, y la `T` vuelve a quien la hizo.
- **Un archivo de pruebas suelto**: `pnpm test tests/unit/<archivo>.test.ts`,
  **sin `--`** (con `--`, pnpm le pasa todo a vitest y corre la suite entera).
- **Un guion E2E que falla en el inicio de sesión con 429** chocó con el
  límite de inicios (10 cada 10 minutos por IP), que vive en memoria.
  Reinicia la app (Q01, pasos 9 y 8) y vuelve a correrlo.
- **`pnpm build` y `next dev` comparten `.next/`.** Corre `pnpm build` con la
  app parada.

### Reglas para todas las tareas

1. **No inventes firmas.** Nombres, tipos, textos, códigos y etiquetas están
   en el [plan](plan.md), el [contrato](contracts/banco-imagenes.md) o en la
   tarea. Si una tarea dice «plan § 6», cópialo de ahí.
2. **Anclas, no números de línea.** El código se señala por el nombre de la
   función o por una línea citada. Búscalo con `grep -n`.
3. **Toda consulta pasa por `scoped()`** (`src/lib/db/tenant.ts`), con
   `organizationId`. Q04 y Q05 lo comprueban con `grep`, línea a línea:
   escribe `.where(scoped(` siempre en una sola línea.
4. **Las pruebas unitarias no usan Postgres.** Simulan módulos con `vi.mock`
   por su alias (`vi.mock("@/server/imagenes/banco")`, no `"./banco"`).
   Cada caso nuevo se escribe `it("076 …", …)` (o `it.each(…)("076 …", …)`)
   con el nombre **exacto** de la tarea: Q09 busca cada nombre de la
   trazabilidad tal cual. Las
   del servidor del banco usan la [base simulada](#la-base-simulada); las de
   rutas de sesión, la [sesión simulada](#la-sesión-simulada).
5. **Sin variables de entorno nuevas** y sin tocar `src/lib/env.ts`: esta
   feature no tiene bandera.
6. **El archivo nunca viaja al cerebro.** Ninguna respuesta de `/api/bot/*`
   lleva bytes, rutas del disco ni enlaces al binario.
7. **El tipo de una imagen sale de sus bytes** (`sniffImagenMime`), nunca del
   `content-type` que declare el cliente.
8. **No se aflojan pruebas.** Solo cambian las pruebas existentes que la
   tarea nombra, y la tarea dice por qué.
9. **Secretos**: nunca imprimas valores de `.env`, `.env.e2e-076` ni
   `.env.e2e-076-kb`. Los archivos `.env*`, `scratch/` y `.dev-media/` están
   en `.gitignore`: nunca los añadas a un commit.
10. **Textos en pantalla**: español, de «tú», tal como los da el plan o la
    tarea.
11. **Firmas que ya existen y engañan** (comprobadas el 20 de diciembre):
    - `saveMediaFile(organizationId, assetId, data, contentType?)`,
      `readMediaFile(organizationId, assetId): Promise<Buffer>` y
      `deleteMediaFile(organizationId, assetId)` en
      `src/server/whatsapp/media.ts`. El segundo parámetro es la llave del
      archivo: aquí, el `id` de la imagen del banco. `readMediaFile`
      **lanza** si el archivo no está.
    - `sendMediaMessage` (`src/server/inbox/send.ts`) guarda una **copia** del
      archivo en un `media_asset` nuevo por cada envío. Pásale los bytes,
      nunca el `id` de la imagen del banco.
    - `escribirEnHilo(contexto, fn)` (`src/server/inbox/escritura-hilo.ts`)
      bloquea la conversación mientras corre `fn`. Con `bot: true` lanza
      `EscrituraHiloError(409, "ai_paused", …)` si la IA está pausada. Si `fn`
      lanza un `SendError` con `messageId`, confirma la burbuja fallida y
      relanza el error.
    - `herramientasEfectivas(null)` devuelve las herramientas **no**
      optativas: `imagenes` no está entre ellas.
    - `guardarRespuestaDePrueba({ organizationId, conversationId, text })`
      (`src/server/lab/sandbox.ts`) solo guarda texto y devuelve
      `{ messageId }`.
    - `mediaResponseHeaders(asset, byteLength)`
      (`src/server/whatsapp/media-headers.ts`) devuelve un objeto con
      `cache-control: private, max-age=86400`: la ruta del archivo lo
      sustituye por `private, max-age=3600` (contrato § 2).

### La base simulada

Para `banco-imagenes-albumes`, `-imagenes`, `-envio` y `-perfil`. Es la de
`tests/unit/responder-citando.test.ts` (función `chain`) con `delete`,
`transaction`, errores y filas devueltas por las escrituras. Comprobada el 20
de diciembre con una prueba de borrador (consultas de Drizzle reales sobre
`schema`, con `scoped`, `count`, `asc`, `transaction`, `update`, `delete` e
`insert`). Cópiala al principio del archivo de pruebas:

```ts
const h = vi.hoisted(() => ({
  /** Lo que devuelve cada `select`, en el orden en que el código los hace. Un `Error` hace fallar esa consulta. */
  lecturas: [] as (unknown[] | Error)[],
  /** Cada `insert`, `update` y `delete`, con su tabla y lo que se le pasó a `values` o `set`. */
  escrituras: [] as { op: "insert" | "update" | "delete"; tabla: unknown; valores?: unknown }[],
  /** Lo que devuelve cada escritura (`returning`), en orden. Si está vacía, devuelve `[valores]`. */
  devueltas: [] as unknown[][],
  /** La próxima escritura de ese tipo lanza este error (una sola vez). */
  fallaEscritura: null as null | { op: "insert" | "update" | "delete"; error: unknown },
  transacciones: 0,
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  type Cadena = Record<string, unknown>;
  const cadena = (resultado: () => Promise<unknown[]>): Cadena => {
    const c: Cadena = {};
    for (const m of ["from", "innerJoin", "leftJoin", "where", "orderBy", "groupBy", "limit", "onConflictDoNothing", "returning"]) {
      c[m] = () => c;
    }
    c.then = (ok: (v: unknown[]) => unknown, ko?: (e: unknown) => unknown) => resultado().then(ok, ko);
    return c;
  };
  const escritura = (op: "insert" | "update" | "delete", tabla: unknown): Cadena => {
    const registro: { op: typeof op; tabla: unknown; valores?: unknown } = { op, tabla };
    h.escrituras.push(registro);
    const c = cadena(async () => {
      if (h.fallaEscritura?.op === op) {
        const { error } = h.fallaEscritura;
        h.fallaEscritura = null;
        throw error;
      }
      return h.devueltas.length > 0 ? h.devueltas.shift()! : [registro.valores ?? {}];
    });
    c.values = (v: unknown) => ((registro.valores = v), c);
    c.set = (v: unknown) => ((registro.valores = v), c);
    return c;
  };
  const db = {
    select: (_campos?: unknown) => {
      const filas = h.lecturas.shift() ?? [];
      return cadena(async () => {
        if (filas instanceof Error) throw filas;
        return filas;
      });
    },
    insert: (t: unknown) => escritura("insert", t),
    update: (t: unknown) => escritura("update", t),
    delete: (t: unknown) => escritura("delete", t),
    transaction: async <T>(fn: (tx: unknown) => Promise<T>) => {
      h.transacciones++;
      return fn(db);
    },
  };
  return { ...original, getDb: () => db };
});

import { schema } from "@/lib/db";
```

En `beforeEach`: `h.lecturas = []; h.escrituras = []; h.devueltas = []; h.fallaEscritura = null; h.transacciones = 0;`.
Para saber qué se escribió en una tabla:
`h.escrituras.filter((e) => e.tabla === schema.imagenBanco)`.

**Cada tarea del servidor fija el orden de sus consultas** («Lecturas, en
este orden»): la prueba encola `h.lecturas` en ese orden. Una consulta de
más o de menos rompe la prueba: es a propósito.

### La sesión simulada

Para las rutas con `withAuth` (`src/lib/api.ts`). Es la de
`tests/unit/agenda-permisos-api.test.ts`, con un 401 posible:

```ts
const sesion = vi.hoisted(() => ({
  actor: null as null | Record<string, unknown>,
}));
const DUENO = { userId: "usr_1", memberId: "mem_1", organizationId: "org_a", role: "owner", politica: { "agente.conocimiento.editar": "organizacion" } };
const OPERADOR = { userId: "usr_2", memberId: "mem_2", organizationId: "org_a", role: "member", politica: {} };

vi.mock("@/lib/auth/session", () => {
  class UnauthorizedError extends Error {}
  return {
    UnauthorizedError,
    requireSession: async () => {
      if (!sesion.actor) throw new UnauthorizedError();
      return sesion.actor;
    },
    getSessionOrNull: async () => sesion.actor,
  };
});
```

En `beforeEach`: `sesion.actor = DUENO;`. Las rutas se importan arriba, de
forma estática (`vi.mock` se iza por encima). Los parámetros de ruta:
`{ params: Promise.resolve({ id: "alb_1" }) }`.

## Entorno de pruebas

> **Puerto propio (desde el 20 de diciembre): la 076 usa el `3270`** (y el
> `3271` para el cerebro de mentira), no el `3260` de las demás features, para
> poder verificarse a la vez que la 075. `.env.e2e-076` y `.env.e2e-076-kb`
> ya apuntan ahí. Los guiones leen `APP_BASE_URL`; ninguno de los que usa la
> 076 lleva el puerto escrito.

Comprobado el 20 de diciembre de 2026 en esta máquina:

- Postgres 16 de Homebrew en `127.0.0.1:5432`, con los datos en
  `tmp/vocero-postgres` **del checkout principal** (ignorado por git).
  Comprobación: `pg_isready -h 127.0.0.1 -p 5432` →
  `127.0.0.1:5432 - accepting connections`. Su locale es `C` (ver
  [plan § 6, «Pendiente del dueño», punto 4](plan.md#cuando-meta-no-contesta-072)).
- El `.env` del checkout principal trae un `DATABASE_URL` local con permiso
  para crear roles. Un worktree **no** tiene `.env`: Q01 lo busca en el
  checkout principal y lo usa **solo en memoria** para crear el rol
  `vocero_e2e_076` (con `CREATEDB` y clave nueva) y la base
  `vocero_076_e2e`. `.env.e2e-076` no copia ningún valor de `.env`.
- Una segunda base, `vocero_076_kb`, para `e2e-kb-editar.mjs`, que necesita
  una base sin organización (`.env.e2e-076-kb`: el mismo archivo con otra
  base).
- App en `http://localhost:3270`. **El puerto es compartido con otras
  tareas y otros agentes**: antes de arrancar, comprueba que está libre; si
  no lo está, no mates nada, espera o avisa. `BRAIN_DISPATCH_URL` apunta a
  `127.0.0.1:3271`, donde solo `e2e-etapa.mjs` levanta su cerebro falso.
- Chromium de Playwright ya descargado:
  `PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell`.
- Los guiones se corren con `node --env-file=.env.e2e-076 scripts/<guion>.mjs`
  (los `pnpm test:e2e:*` usan `.env`).
- Línea base de las pruebas unitarias en `d32b3e9`: **180 archivos y 2 244
  pruebas**, en verde. La 076 añade 11 archivos: al final, 191.

Qué fases necesitan la app y la base:

| Fase | App y base | Por qué |
|---|---|---|
| 0 (Q01) | sí | línea base y entorno |
| 1, 3, 4 y 5 (T01–T23, Q02, Q04–Q06) | **no** | pruebas unitarias y `pnpm build` |
| 2 (Q03) | solo la base, con la app parada | la migración contra Postgres |
| 6 (Q07, Q08) | sí | los guiones E2E |
| 7 (Q09) | sí | todo junto, dos veces, y las regresiones |
| 8 (O01–O04) | Oral 10 | del dueño |

## Orden y paralelismo

```text
Q01 ─┬─ T01 [P] ─┬─────────────────────────────── Q02 ─┐
     ├─ T02 [P] ─┤                                     │
     ├─ T03 [P] ─┘                                     │
     └─ T04 [P] ─ T05 ─ Q03 ──────────────────────────┤
                                                       │
T01 ─ T06 [P] ─┐                                       │
T01,T04 ─ T07 ─┼─ T08 [P] ─ T09 ─────┐                 │
               └─ T10 [P] ─ T11 ─ T12 (T08) ─ T13 (T09) ─ Q04 ─┐
                                                                │
T14 (T03,T08) ─ T15 ─ T16 (T06,T02) ─┐                          │
T17 [P] (T02,T04) ─ T18 ─────────────┴─ T19 ─ Q05 ─────────────┤
                                                                │
T20 (T01) ─ T21 (T02) ─ T22 ─ T23 ─ Q06 ────────────────────────┤
                                                                │
Q04,Q05 ─ T24 ─ T25 ─ T26 ─ Q07 ─┐                              │
Q06,T24 ─ T27 ─ T28 ─ T29 ─ T30 ─┴─ Q08 ─ T31, T32 [P] ─ Q09 ─ T33 ─ O01 ─ O03 ─ O04
                                                     O02 (cuando el dueño lo apruebe) ─┘
```

- **Tras Q01, a la vez:** T01, T02, T03, T04 (archivos distintos).
- **Tras T07, a la vez:** T08 y T10. **Tras T02 y T04:** T17, a la vez que
  la fase 3.
- **La fase 5 (pantalla)** solo necesita T01 y T02: puede ir a la vez que
  las fases 3 y 4. Sus cuatro tareas van en fila (comparten
  `album-card.tsx` o su prueba).
- **Las `Q` con app (Q01, Q03, Q07, Q08, Q09) no van a la vez**: comparten
  puerto 3270 y base. Las demás `Q` sí pueden ir a la vez que ellas.

## Renumeración

| Diseño del 5 de diciembre | Ahora | Nota |
|---|---|---|
| T01 | T01 | Archivo de prueba `banco-imagenes-lib` (como antes) |
| T02 | T02 | Igual; más casos en `roles-como-datos` |
| T03 | T03 | Cinco casos, incluidos los dos de Meta sin respuesta (072) |
| T04 | T04 | Con prueba propia (`banco-imagenes-esquema`) |
| T05 | T05 | |
| T06 | T06 | Prueba propia (`banco-imagenes-validacion`), no `banco-imagenes-api` |
| T07 | T07 | Prueba propia (`banco-imagenes-albumes`) |
| T08 | T08, T09 | Partida: subir, leer y borrar / pie y orden |
| T09 | T10, T11 | Partida: lista y crear / editar y borrar |
| T10 | T12, T13 | Partida: subir / editar, borrar y ver |
| T11 | T20, T21 | Partida: tarjeta (cabecera) / sección. `AlbumCard` existe desde el principio |
| T12 | T22, T23 | Partida: subida / rejilla; con pruebas de marcado |
| T13 | T14, T15 | Partida: guardas y envío / fallos y Meta sin respuesta |
| T14 | T16 | |
| T15 | T17, T18 | Partida: `perfil.ts` / su uso en el perfil del cerebro |
| T16 | T19 | |
| T17 | T24–T30 | Dos guiones (API y pantalla), una tarea por sección o grupo |
| T18 | T31, T32 | Partida; el estado de la spec pasa a T33 |
| — | T33 | Nueva: casillas y estado, tras Q09 |
| Q01 | Q01, Q02 | Entorno propio (rol y base) / verificar la fase 1 |
| Q02 | Q03 | Sin `psql` a mano: un comando que imprime lo esperado |
| Q03 | Q04, Q07 | Unitarias / guion por API |
| Q04 | Q06, Q08 | Unitarias / guion de la pantalla, sin revisión visual |
| Q05, Q06 | Q05, Q07 | Unitarias / guion por API |
| Q07 | Q09 | |
| O01–O04 | O01–O04 | Con aprobación escrita y comprobaciones sin manos |

## Trazabilidad

Cada criterio y lo que lo demuestra. `B`, `E` y `N` parten las historias de
la [spec](spec.md#historias-y-criterios) en sus resultados observables;
`R1`–`R6` son las [reglas](spec.md#reglas); `P7` y `P8` son lo que piden
[plan § 7](plan.md#7-permisos) y [plan § 8](plan.md#8-pantalla).

- **Prueba unitaria**: `x · «caso»` es el caso «caso» de
  `tests/unit/banco-imagenes-x.test.ts`; `bot-images`, `bot-profile`,
  `roles-como-datos` y `responder-citando` son `tests/unit/<nombre>.test.ts`.
- **Guion E2E**: `api` es `scripts/e2e-banco-imagenes.mjs` y `pantalla` es
  `scripts/e2e-banco-imagenes-pantalla.mjs`. Cada `ok(` empieza por el
  identificador del criterio y un espacio; Q09 los busca todos.

| Criterio | Qué | Prueba unitaria | Guion E2E | Tareas |
|---|---|---|---|---|
| B1.1 | Crear un álbum con nombre y «Cuándo enviarlas»; límites de texto | `validacion` · «076 albumCrearSchema recorta y limita el nombre», «076 cuando y pie: vacío es null, 301 es error» · `albumes` · «076 crearAlbum: orden siguiente y lo que llega» · `rutas-albumes` · «076 POST crea → 201» | `api`, `pantalla` | T06, T07, T10, T20, T21, T24, T27 |
| B1.2 | Dos álbumes no se llaman igual | `albumes` · «076 crearAlbum: nombre repetido → duplicado», «076 editarAlbum: nombre repetido → duplicado» · `rutas-albumes` · «076 POST duplicado o en el límite → 409» | `api`, `pantalla` | T07, T10, T11, T24, T27 |
| B1.3 | Hasta 20 álbumes | `albumes` · «076 crearAlbum: con 20 álbumes → limite» | `api` | T07, T24 |
| B2.1 | Elegir varias a la vez | — | `pantalla` | T22, T28 |
| B2.2 | Arrastrarlas | — | `pantalla` | T22, T28 |
| B2.3 | JPEG, PNG y WebP | `lib` · «076 sniffImagenMime reconoce PNG, JPEG y WebP por sus bytes» | `api` | T01, T24 |
| B2.4 | Hasta 5 MB; nada vacío | `imagenes` · «076 subirImagen: vacía → vacio, sin tocar nada», «076 subirImagen: más de 5 MB → tamano» · `rutas-imagenes` · «076 subir con content-length de más → 413 sin leer el cuerpo», «076 subir sin content-length y de más → 413 sin leer el cuerpo hasta el final» · `pantalla` · «076 rechazoEnNavegador: tamaño y formato como el servidor», «076 rechazoEnNavegador: un tipo vacío lo decide el servidor, uno declarado no admitido se rechaza» | `api`, `pantalla` | T08, T12, T22, T24, T28 |
| B2.5 | Cada rechazada dice por qué | `rutas-imagenes` · «076 subir: cada rechazo con su código y su mensaje» | `pantalla` | T12, T22, T28 |
| B2.6 | Hasta 30 por álbum | `imagenes` · «076 subirImagen: con 30 → limite» · `pantalla` · «076 AlbumCard: con 30 imágenes dice «Llegaste a 30»» | `api`, `pantalla` | T08, T22, T24, T28 |
| B3.1 | Sin la casilla de permiso no sube | `rutas-imagenes` · «076 subir sin ?autorizo=1 → 422 sin_autorizacion» · `pantalla` · «076 AlbumCard: casilla de permiso y «Subir imágenes» deshabilitado sin ella» | `api`, `pantalla` | T12, T22, T24, T28 |
| B3.2 | Queda quién la subió y cuándo | `imagenes` · «076 subirImagen: guarda el archivo y después la fila» · `rutas-imagenes` · «076 subir: pasa los bytes y quién la autorizó → 201» | `api` | T08, T12, T24 |
| B4.1 | Pie opcional, guardado | `validacion` · «076 imagenEditarSchema: pie o mover, al menos uno» · `imagenes` · «076 editarImagen: guarda el pie» | `api`, `pantalla` | T06, T09, T13, T23, T24, T29 |
| B4.2 | El pie sale tal cual como texto de la imagen | `envio` · «076 envío: salen en orden, con su pie, como mensaje de la IA», «076 envío: una imagen sin pie sale sin caption» | `api` | T14, T25 |
| B5.1 | Mover arriba o abajo | `imagenes` · «076 mover abajo intercambia el orden con la siguiente», «076 mover arriba en la primera no hace nada», «076 mover con órdenes repetidos los renumera antes» · `pantalla` · «076 AlbumCard: botones de icono con nombre; los extremos deshabilitados» | `api`, `pantalla` | T09, T23, T24, T29 |
| B5.2 | El agente manda primero las de arriba | `lib` · «076 elegirImagenes: las primeras que no se enviaron» · `envio` · «076 envío: salen en orden, con su pie, como mensaje de la IA» | `api` | T01, T14, T25 |
| B6.1 | Pausar y reanudar un álbum | `albumes` · «076 editarAlbum: solo cambia lo que llega» · `envio` · «076 envío: álbum inexistente o en pausa → 404 album_no_encontrado» | `api`, `pantalla` | T07, T11, T14, T20, T24, T25, T27 |
| B6.2 | Borrar una imagen; las enviadas siguen | `imagenes` · «076 borrarImagen: fila primero, archivo después» | `api`, `pantalla` | T08, T13, T23, T24, T29, T30 |
| B6.3 | Borrar un álbum borra sus imágenes, tras confirmar | `albumes` · «076 borrarAlbum: borra la fila y después los archivos de sus imágenes» | `api`, `pantalla` | T07, T11, T20, T24, T27 |
| E1.1 | Manda de 1 a 3 del álbum, cada una con su pie | `envio` · «076 envío: salen en orden, con su pie, como mensaje de la IA», «076 envío: salió pero falla anotarla → 200 con la imagen y el error registrado» | `api` | T14, T25 |
| E1.2 | Llegan como imágenes normales de WhatsApp | — | `api` | T25 |
| E2.1 | Primero las que no ha recibido | `lib` · «076 elegirImagenes: las primeras que no se enviaron» | `api` | T01, T25 |
| E2.2 | Si ya las recibió todas, nada y `sin_nuevas` | `lib` · «076 elegirImagenes: sin nuevas» · `envio` · «076 envío: ya las recibió todas → sin_nuevas» | `api` | T01, T14, T25 |
| E2.3 | Pasados 30 días se pueden repetir | `lib` · «076 límites del banco» (`memoriaDias: 30`) | `api` | T01, T14, T25 |
| E3.1 | Como máximo 3 por petición | `validacion` · «076 envioSchema: cantidad de 1 a 3, 1 por defecto» · `bot-images` · «076 /api/bot/images cantidad 4 o 0 → 422 y no se envía nada» | `api` | T06, T16, T25 |
| E3.2 | 10 por conversación cada 24 h | `envio` · «076 envío: con 10 en 24 h → 409 limite_imagenes», «076 envío: con 9 en 24 h y cantidad 3, sale 1» | `api` | T14, T25 |
| E4.1 | En el hilo, marcadas como de la IA | `responder-citando` · «076 adjunto con aiGenerated → mensaje de la IA» · `envio` · «076 envío: salen en orden, con su pie, como mensaje de la IA» | `api`, `pantalla` | T03, T14, T25, T30 |
| E4.2 | Como un adjunto a mano (que sigue siendo del operador) | `responder-citando` · «076 adjunto sin aiGenerated → del operador» | `api` | T03, T26 |
| E5.1 | Un perfil que nunca la activó la tiene apagada | `roles-como-datos` · «076 un perfil sin configurar no la trae» · `perfil` · «076 perfil: herramienta apagada → null sin consultar» | `api` | T02, T17, T25 |
| E5.2 | «Cargar el rol» la enciende | `roles-como-datos` · «076 «Cargar el rol» la enciende» | `api` | T02, T25 |
| E5.3 | Apagada: sin lista y `herramienta_apagada` | `perfil` · «076 perfil: herramienta apagada → null sin consultar» · `envio` · «076 envío: herramienta apagada → 409 herramienta_apagada» | `api` | T14, T17, T25 |
| E5.4 | Es una herramienta del perfil, con su interruptor | `roles-como-datos` · «076 «Enviar imágenes» es optativa y va antes de escalar» | `pantalla` | T02, T29 |
| E6.1 | No, si una persona tomó el chat (si ya salió alguna, 200 con esa) | `envio` · «076 envío: una persona tomó el chat → 409 ai_paused», «076 envío: una persona toma el chat tras la primera → 200 con la primera» · `bot-images` · «076 /api/bot/images si una persona tomó el chat antes de la primera → 409 ai_paused» | `api` (el 409, también con un álbum que no existe y en una conversación de prueba con la IA en pausa; el 200 tras la primera, solo unitaria: el guion no puede tomar el chat entre dos imágenes sin esperas fijas) | T14, T15, T16, T26 |
| E6.2 | No, con la ventana de 24 h cerrada | `envio` · «076 envío: SendError en la primera → el error, con su status» | `api` | T15, T26 |
| E6.3 | No, si el canal no admite adjuntos | `envio` · «076 envío: canal sin adjuntos → 409 canal_sin_imagenes» | `api` | T14, T26 |
| E6.4 | En el Laboratorio, una línea de texto y nada a WhatsApp | `lib` · «076 textoDePrueba con y sin pie» · `envio` · «076 envío: en el Laboratorio queda una línea de texto y nada sale» | `api` | T01, T14, T26 |
| N1.1 | El perfil trae `imagenes.albumes` | `perfil` · «076 perfil: álbumes activos con imágenes, en orden» · `bot-profile` · «076 GET /api/bot/profile añade el bloque de imágenes» | `api` | T17, T18, T19, T25 |
| N1.2 | Falta sin la herramienta o sin álbumes activos con imágenes | `perfil` · «076 perfil: sin álbumes activos con imágenes → null» · `bot-profile` · «076 GET /api/bot/profile sin bloque no trae la clave» | `api` | T17, T18, T25 |
| N2.1 | Una llamada; la respuesta del contrato | `bot-images` · «076 /api/bot/images éxito → solo las cuatro claves» | `api` | T16, T25 |
| N2.2 | Cada error con su código | `bot-images` · «076 /api/bot/images sin llave → 401», «076 /api/bot/images sin albumId → 422», «076 /api/bot/images un 409 del envío pasa tal cual» · `envio` · «076 envío: conversación que no existe → 404 not_found», «076 envío: álbum sin imágenes → 409 album_vacio» | `api` | T14, T16, T25 |
| N2.3 | Meta falla o no contesta | `responder-citando` · «076 Meta no contesta al subir → upload_failed», «076 Meta no contesta al enviar → meta_unavailable con el aviso» · `envio` · «076 envío: Meta no contesta al subir la primera → 502 upload_failed», «076 envío: Meta no contesta al enviar la primera → 502 meta_unavailable y queda anotada», «076 envío: Meta no contesta y tampoco se puede anotar → sigue el 502 meta_unavailable, con el error registrado», «076 envío: SendError en la segunda → 200 con la primera y fallidas 1» · `bot-images` · «076 /api/bot/images un 502 del envío pasa tal cual» | `api` (también que, tras el tiempo agotado, no se intenta la segunda) | T03, T15, T16, T26 |
| N2.4 | Un archivo perdido no da 500 | `envio` · «076 envío: falta el archivo de la única elegida → 200 con fallidas 1», «076 envío: falta el archivo de la primera, la segunda sale», «076 envío: falla el almacenamiento al leer la única elegida → el error sube y nada se anota», «076 envío: falla el almacenamiento al leer la segunda → 200 con la primera y fallidas 1» · `imagenes` · «076 leerImagen: otro error del almacenamiento → lanza ErrorLecturaImagen y lo registra con su causa» · `rutas-imagenes` · «076 archivo: un fallo del almacenamiento → 500, no 404» | `api` (y el registro de la app) | T15, T26 |
| R1 | Solo imágenes del banco | `validacion` · «076 envioSchema solo conoce conversationId, albumId y cantidad» · `bot-images` · «076 /api/bot/images cantidad 1 por defecto y sin claves de más» | — (el cuerpo no tiene dónde llevar otra cosa) | T06, T16 |
| R2.1 | El binario, solo con sesión y con cabeceras seguras | `rutas-imagenes` · «076 archivo: bytes con su tipo, nosniff, sandbox y caché privada de una hora», «076 archivo sin sesión → 401» | `api` | T13, T24 |
| R2.2 | El cerebro no recibe enlaces ni rutas | `perfil` · «076 perfil: sin enlaces ni rutas» | `api` | T17, T25 |
| R3.1 | Un HTML disfrazado de PNG se rechaza | `lib` · «076 sniffImagenMime rechaza lo demás» · `imagenes` · «076 subirImagen: un HTML → formato» | `api` | T01, T08, T24 |
| R3.2 | Un PNG declarado `text/plain` se acepta como PNG | `imagenes` · «076 subirImagen: el tipo sale de los bytes» · `rutas-imagenes` · «076 subir: pasa los bytes y quién la autorizó → 201» | `api` | T08, T12, T24 |
| R4 | Regla del Laboratorio | = E6.4 | = E6.4 | — |
| R5.1 | Nada de otra organización | `esquema` · «076 organization_id NOT NULL en las tres», «076 índices y claves foráneas» · `rutas-albumes` · «076 PATCH de un álbum de otra organización → 404» · `rutas-imagenes` · «076 archivo de otra organización o sin archivo → 404» · `imagenes` · «076 leerImagen: la lectura de la fila lleva la organización en su condición» | `api` (la imagen ajena tiene su archivo en el disco: el 404 es por la organización) | T04, T11, T13, T26 |
| R6.1 | El archivo vive en `MEDIA_DIR/<organización>/<id>` | `imagenes` · «076 subirImagen: guarda el archivo y después la fila» | `api` | T08, T24 |
| P7.1 | Un operador no tiene la pantalla | — | `pantalla` | T27 |
| P7.2 | Un operador recibe 403 en las rutas | `rutas-albumes` · «076 rutas de álbumes: un operador → 403 sin llamar al banco» · `rutas-imagenes` · «076 subir: un operador → 403», «076 imagen: un operador → 403 en PATCH, DELETE y archivo» | `pantalla` | T10–T13, T27 |
| P8.1 | Sin álbumes, la sección lo dice | — | `pantalla` | T21, T27 |
| P8.2 | Diálogo nativo; Esc lo cierra y el foco vuelve | `pantalla` · «076 DialogoAlbum: nombre, «Cuándo enviarlas» y sus botones» | `pantalla` | T20, T27 |
| P8.3 | Los botones de icono tienen nombre | `pantalla` · «076 AlbumCard: botones de icono con nombre; los extremos deshabilitados» | — (los guiones encuentran cada botón por su nombre) | T23 |
| P8.4 | La ayuda de formatos | `pantalla` · «076 AlbumCard: la ayuda de formatos» | `pantalla` | T22, T28 |
| P8.5 | Miniaturas servidas por el CRM | `pantalla` · «076 AlbumCard: una miniatura por imagen, desde el CRM» | `pantalla` | T23, T28 |
| P8.6 | Aviso con la herramienta apagada | `pantalla` · «076 avisoHerramienta: solo apagada y con alguna imagen» | `pantalla` | T21, T29 |
| P8.7 | Sin desplazamiento horizontal a 390 px | — | `pantalla` | T29 |

**58 identificadores** (R4 es E6.4). De los otros 57, 51 tienen prueba
unitaria y 55 tienen comprobación E2E. Solo E2E: B2.1, B2.2, E1.2, P7.1, P8.1 y P8.7 (lo que
ocurre en un navegador o en el wa-mock). Solo unitaria: R1 (estructural) y
P8.3 (marcado). Ninguno queda sin prueba.

## Lo que no cubre ninguna prueba automática

Lo revisa el dueño en O03 y O04, o queda anotado como riesgo:

1. **Cómo se ve.** Colores, espaciado, tema claro y oscuro, y la calidad de
   las miniaturas. Los guiones comprueban que todo está, que carga y que no
   desborda a 390 px; no juzgan el diseño.
2. **El texto pasajero «Subiendo 2 de 5…».** Con imágenes de 70 bytes dura
   milisegundos: ninguna comprobación lo atrapa sin volverse frágil. Los
   guiones sí comprueban el resultado (cuántas subieron, cuáles se
   rechazaron y por qué).
3. **WhatsApp de verdad.** Que Meta acepte las fotos reales de la clínica
   (tamaño, formato, pie) y que se vean bien en un teléfono. El wa-mock
   acepta lo que el CRM le manda.
4. **Nea.** Cuándo decide el modelo mandar fotos, qué álbum elige y cómo lo
   dice. Lo prueba el proyecto Nea (O02) y, en vivo, O04.
5. **Meta colgado al subir.** El wa-mock no cuelga las subidas
   (`POST {pn}/media`), solo los envíos. Lo cubren las pruebas unitarias de
   T03 y T15.
6. **Un fallo de Meta en la segunda imagen** y **una persona que toma el
   chat entre dos imágenes** (la regla «en cuanto sale una, 200»): solo
   unitarias (T15); en el guion no hay forma de fallar justo la segunda ni
   de tomar el chat entre dos envíos sin esperas fijas (el wa-mock no tiene
   un gancho entre dos imágenes, y `colgar` cuelga ya la primera).
7. **El locale del Postgres de Oral 10** (plan § 6, pendiente 4). O03 lo
   lee, sin escribir.
8. **El disco**: cuánto crece `MEDIA_DIR` con el uso real (O04, una semana
   después).
9. **Fotos HEIC** de un iPhone: el guion prueba un formato no admitido con
   un HTML; un HEIC real lo rechaza la misma regla (`sniffImagenMime`), pero
   ninguna prueba usa uno.

---

## Fase 0 · Entorno

- [x] **Q01** · Entorno de verificación y línea base. *Necesita: —*
  1. Rama. Desde el checkout o worktree donde vas a trabajar:
     ```bash
     git status --short
     git branch --show-current
     git merge-base --is-ancestor 072-robustez-post-070 HEAD && echo "con la 072"
     test -f scratch/076-base.txt || { mkdir -p scratch && git rev-parse HEAD > scratch/076-base.txt; }
     ```
     → `git status --short` vacío antes de empezar, `076-banco-de-imagenes` y
     `con la 072`. La rama ya existe y lleva estos documentos, encima de la
     072: el envío de adjuntos de la 076 depende de los límites de tiempo de
     la 072. No crees otra rama. Si `git branch --show-current` dice otra
     cosa, `git switch 076-banco-de-imagenes` (si Git dice que la rama está
     en otro worktree, trabaja en ese worktree). `codex/coolify-deploy` aún
     no tiene la 072 (ver O01). En una segunda vuelta de Q01,
     `scratch/076-base.txt` ya existe y no se toca.
  2. `pnpm install --frozen-lockfile` → salida 0.
  3. ```bash
     RAIZ=$(git worktree list --porcelain | awk '/^worktree /{print $2; exit}')
     test -f "$RAIZ/.env" && echo "hay .env"
     pg_isready -h 127.0.0.1 -p 5432
     ```
     → `hay .env` y `127.0.0.1:5432 - accepting connections`. `RAIZ` es el
     checkout principal (en él mismo, es su propia carpeta). Si Postgres no
     responde: `pg_ctl -D "$RAIZ/tmp/vocero-postgres" -l "$RAIZ/tmp/vocero-postgres.log" start`.
  4. Crea `scratch/preparar-e2e-076.mjs` con este contenido (la carpeta
     `scratch/` está ignorada; dentro del repositorio, `import "postgres"`
     encuentra `node_modules`). Es el de la 072 con los nombres de la 076:

     ```js
     // 076 · Q01 — Prepara la base y el archivo de entorno de las pruebas E2E.
     // Se corre con: node --env-file="$RAIZ/.env" scratch/preparar-e2e-076.mjs
     // Del .env solo usa DATABASE_URL, en memoria, para crear un rol propio. No imprime ningún valor.
     import { randomBytes } from "node:crypto";
     import { existsSync, writeFileSync } from "node:fs";
     import postgres from "postgres";

     const ARCHIVO = ".env.e2e-076";
     const ROL = "vocero_e2e_076";
     const BASE = "vocero_076_e2e";
     const PUERTO_APP = 3270;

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
       MEDIA_DIR: "./.dev-media/e2e-076",
       BRAIN_DISPATCH_URL: "http://127.0.0.1:3271/vocero/dispatch",
     };
     writeFileSync(ARCHIVO, Object.entries(variables).map(([k, v]) => `${k}=${v}`).join("\n") + "\n", { mode: 0o600 });
     console.log(`listo: rol ${ROL}, base ${BASE}, ${ARCHIVO} con ${Object.keys(variables).length} variables`);
     ```

  5. ```bash
     node --env-file="$RAIZ/.env" scratch/preparar-e2e-076.mjs
     sed 's#/vocero_076_e2e$#/vocero_076_kb#' .env.e2e-076 > .env.e2e-076-kb && chmod 600 .env.e2e-076-kb
     grep -c '/vocero_076_kb$' .env.e2e-076-kb
     for f in .env.e2e-076 .env.e2e-076-kb scratch/preparar-e2e-076.mjs .dev-media/e2e-076/x; do git check-ignore -q "$f" || echo "no ignorado: $f"; done
     ```
     → `listo: rol vocero_e2e_076, base vocero_076_e2e, .env.e2e-076 con 23 variables`,
     después `1`, y el bucle no imprime nada.
  6. **Base nueva** (se repite en Q03, Q07, Q08 y Q09; la app debe estar
     parada). `E` es el archivo de entorno: `.env.e2e-076`, o
     `.env.e2e-076-kb` para la base de `e2e-kb-editar`:

     ```bash
     E=.env.e2e-076
     node --env-file=$E --input-type=module -e '
     import postgres from "postgres";
     const u = new URL(process.env.DATABASE_URL); const b = u.pathname.slice(1);
     if (!/^vocero_076_/.test(b)) throw new Error("solo bases vocero_076_*");
     u.pathname = "/postgres";
     const sql = postgres(u.toString(), { max: 1, onnotice: () => {} });
     await sql.unsafe(`DROP DATABASE IF EXISTS ${b}`); await sql.unsafe(`CREATE DATABASE ${b}`); await sql.end();
     console.log("base nueva", b);' \
     && node --env-file=$E node_modules/drizzle-kit/bin.cjs migrate 2>&1 | grep -o "migrations applied successfully"
     ```

     → `base nueva vocero_076_e2e` y `migrations applied successfully`.
  7. `pnpm typecheck && pnpm lint && pnpm test` → salida 0; el resumen de
     vitest dice `180 passed` en archivos y `2244 passed` en pruebas. Con la
     app parada, `pnpm build` → salida 0.
  8. **Arrancar la app** (se repite en cada `Q` con app; `E` como en el
     paso 6):

     ```bash
     E=.env.e2e-076
     test "$(lsof -tiTCP:3270 -sTCP:LISTEN | wc -l | tr -d ' ')" = 0 && echo "3270 libre"
     node --env-file=$E node_modules/next/dist/bin/next dev -p 3270 > scratch/app-076.log 2>&1 &
     for i in $(seq 1 90); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 http://localhost:3270/api/health); [ "$c" = "200" ] && break; sleep 2; done; echo "health=$c"
     ```

     → `3270 libre` y `health=200`. **Si no dice `3270 libre`, no sigas ni
     mates nada**: otra tarea o agente usa el puerto. Espera a que quede
     libre.
  9. **Parar la app** (al final de cada `Q` con app):
     `lsof -tiTCP:3270 -sTCP:LISTEN | xargs kill; sleep 3; lsof -tiTCP:3270 -sTCP:LISTEN | wc -l` → `0`.
  10. Línea base de las regresiones (app arrancada en el paso 8, sobre la
      base del paso 6):

      ```bash
      export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
      mkdir -p scratch/pw-browsers && ln -sfn "$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248" scratch/pw-browsers/chromium_headless_shell-1228
      export PLAYWRIGHT_BROWSERS_PATH=$PWD/scratch/pw-browsers
      for g in imagenes arrastrar-imagen etapa meta-lenta; do
        node --env-file=.env.e2e-076 scripts/e2e-$g.mjs > scratch/q01-$g.log 2>&1; echo "$g exit=$?"; tail -1 scratch/q01-$g.log
      done
      ```

      Los guiones `e2e-imagenes` y `e2e-arrastrar-imagen` llaman a
      `chromium.launch()` sin leer `PLAYWRIGHT_CHROMIUM_EXECUTABLE` y buscan
      el Chromium `1228`, que no está en la caché: por eso el enlace y
      `PLAYWRIGHT_BROWSERS_PATH`. Sin ellos mueren con
      `browserType.launch: Executable doesn't exist`.

      → cuatro `exit=0`, cada uno con una última línea `N/N …` (los dos
      números iguales). **Anota los cuatro `N/N`**: Q09 espera los mismos.
      Si alguno no sale en verde aquí, todavía sin la 076, para: anótalo
      como línea base roja y avisa (no es un fallo de la 076, pero Q09 no
      podrá usarlo de regresión).
  11. Para la app (paso 9). Base nueva con `E=.env.e2e-076-kb` (paso 6, que
      imprime `base nueva vocero_076_kb`), arranca la app con
      `E=.env.e2e-076-kb` (paso 8) y:

      ```bash
      node --env-file=.env.e2e-076-kb scripts/e2e-kb-editar.mjs > scratch/q01-kb-editar.log 2>&1; echo "exit=$?"; tail -1 scratch/q01-kb-editar.log
      ```

      → `exit=0` y `N/N comprobaciones OK`. Anota el `N/N`. Para la app.
  12. `git status --short` → vacío.

---

## Fase 1 · Piezas sueltas [B2.3, B5.2, E2, E4, E5, E6.4, N2.3, R3]

Unitarias. Sin app ni base.

- [x] **T01** [P] · Límites y reglas puras. *Necesita: Q01*
  - **Archivos**: `src/lib/banco-imagenes.ts` (nuevo),
    `tests/unit/banco-imagenes-lib.test.ts` (nuevo).
  - **Qué hacer**: todo lo de [plan § 5](plan.md#5-srclibbanco-imagenests),
    con esos nombres y firmas. El archivo no importa nada del servidor (ni
    `@/lib/db`, ni `@/server/*`, ni `node:*`).
    - `sniffImagenMime(bytes)`: con menos de 12 bytes → `null`. JPEG:
      `bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff`. PNG:
      los 8 primeros son `0x89 0x50 0x4e 0x47 0x0d 0x0a 0x1a 0x0a`. WebP:
      0–3 son `R I F F` y 8–11 son `W E B P`. Estilo: `sniffFaviconMime` en
      `src/lib/favicon.ts`.
  - **Prueba primero** (`tests/unit/banco-imagenes-lib.test.ts`). Datos:
    `PNG = Buffer.from(PNG_B64, "base64")` con el `PNG_B64` de
    [plan § 12.1](plan.md#121-lo-común) (70 bytes);
    `JPEG = [0xff, 0xd8, 0xff, 0xe0]` + 8 ceros;
    `WEBP = "RIFF"` + 4 ceros + `"WEBP"`; `IMGS = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }]`.
    1. «076 sniffImagenMime reconoce PNG, JPEG y WebP por sus bytes» →
       `"image/png"`, `"image/jpeg"`, `"image/webp"`.
    2. «076 sniffImagenMime rechaza lo demás» → `null` para
       `Buffer.from("<html><script>alert(1)</script></html>")`, para
       `"GIF89a"` + 6 ceros, para `PNG.subarray(0, 3)` y para
       `new Uint8Array(0)`.
    3. «076 elegirImagenes: las primeras que no se enviaron» →
       sin enviadas y `cantidad: 2`: `{ elegidas: ["a", "b"], restantes: 2, motivo: null }`;
       con `a`, `b` enviadas y `cantidad: 3`: `{ elegidas: ["c", "d"], restantes: 0, motivo: null }`;
       con `b` enviada y `cantidad: 2`: `{ elegidas: ["a", "c"], restantes: 1, motivo: null }`.
    4. «076 elegirImagenes: sin nuevas» → con las cuatro enviadas, y con
       `imagenes: []`: `{ elegidas: [], restantes: 0, motivo: "sin_nuevas" }`.
    5. «076 textoDePrueba con y sin pie» →
       `textoDePrueba("Diseño de sonrisa", "Caso 1") === "🖼 Imagen del álbum «Diseño de sonrisa»: Caso 1"`
       y `textoDePrueba("Diseño de sonrisa", null) === "🖼 Imagen del álbum «Diseño de sonrisa»"`.
    6. «076 extensionDe» → `jpg`, `png`, `webp`.
    7. «076 límites del banco» → `LIMITES_BANCO` igual a
       `{ albumes: 20, imagenesPorAlbum: 30, nombre: 60, cuando: 300, pie: 300, maxBytes: 5242880, porEnvio: 3, porConversacionEn24h: 10, memoriaDias: 30 }`;
       `LIMITES_BANCO.maxBytes === MEDIA_LIMITS.image.maxBytes` (importado
       de `@/server/whatsapp/media` solo en la prueba; se importa sin
       simulaciones, comprobado); `MIMES_BANCO` igual a
       `["image/jpeg", "image/png", "image/webp"]`.
  - **Hecho cuando**: `pnpm test tests/unit/banco-imagenes-lib.test.ts` pasa
    con 7 casos y
    `grep -nE 'from "(@/server|@/lib/db|node:)' src/lib/banco-imagenes.ts`
    no devuelve nada.
  - **Commit**: `feat(076): límites y reglas puras del banco de imágenes`

- [x] **T02** [P] · La herramienta en el catálogo. *Necesita: Q01*
  - **Archivos**: `src/lib/agent-roles.ts`, `tests/unit/roles-como-datos.test.ts`,
    `docs/openapi.json`.
  - **Qué hacer**:
    1. `ClaveHerramienta` gana `| "imagenes"`.
    2. En `HERRAMIENTAS`, **justo antes** de la entrada `escalar` (que sigue
       siendo la última):
       `{ clave: "imagenes", etiqueta: "Enviar imágenes", descripcion: "Manda fotos del banco de imágenes cuando el cliente las pide. Súbelas abajo, en Imágenes.", optativa: true }`.
    3. **No toques `ROLES`**: `calificador` toma `CLAVES_HERRAMIENTA`, así
       que «Cargar el rol» la enciende (spec E5).
    4. `docs/openapi.json`, en
       `components.schemas.Perfil.properties.profile.properties.tools`: en
       `items.enum`, `"imagenes"` antes de `"escalar"`; en su
       `description`, donde dice que `enrutar` y `repartir` requieren
       activación explícita, pasa a decir `enrutar`, `repartir` e `imagenes`.
  - **Prueba primero** (`tests/unit/roles-como-datos.test.ts`):
    - **Cambia a propósito**: la lista de claves escrita a mano, en la línea
      `expect(CLAVES_HERRAMIENTA).toEqual([…` (búscala con
      `grep -n 'expect(CLAVES_HERRAMIENTA).toEqual' tests/unit/roles-como-datos.test.ts`),
      pasa a terminar en `…, "repartir", "imagenes", "escalar"`. Nada más
      cambia: la línea de `herramientasEfectivas(["repartir", "enrutar"])`
      sigue igual (no lleva `imagenes`).
    - Casos nuevos:
      1. «076 «Enviar imágenes» es optativa y va antes de escalar» →
         `HERRAMIENTAS.find((h) => h.clave === "imagenes")` contiene
         `{ etiqueta: "Enviar imágenes", optativa: true }`;
         `CLAVES_HERRAMIENTA.at(-2) === "imagenes"` y `.at(-1) === "escalar"`.
      2. «076 un perfil sin configurar no la trae» →
         `herramientasEfectivas(null)` no contiene `"imagenes"`.
      3. «076 encendida, viaja con escalar» →
         `herramientasEfectivas(["imagenes"])` es `["imagenes", "escalar"]`.
      4. «076 «Cargar el rol» la enciende» →
         `ROLES.calificador.herramientas` contiene `"imagenes"`.
    - `tests/unit/openapi.test.ts` compara el `enum` con
      `CLAVES_HERRAMIENTA`: falla antes del punto 4 y pasa después. No se
      toca.
  - **Hecho cuando**: `pnpm test tests/unit/roles-como-datos.test.ts` y
    `pnpm test tests/unit/openapi.test.ts` pasan.
  - **Commit**: `feat(076): herramienta «Enviar imágenes» en el catálogo del agente`

- [x] **T03** [P] · Un adjunto de la IA. *Necesita: Q01*
  - **Archivos**: `src/server/inbox/send.ts`, `tests/unit/responder-citando.test.ts`.
  - **Qué hacer**: [plan § 6, «`sendMediaMessage`»](plan.md#sendmediamessage).
    En el tipo del parámetro, `aiGenerated?: boolean;` con el comentario
    `/** 076: lo envía el cerebro (imagen del banco). */`. En las **dos**
    llamadas a `persistOutbound` de `sendMediaMessage` (la del envío y la
    del `catch`): `origin: input.aiGenerated ? "ai" : "operator"` y
    `aiGenerated: input.aiGenerated`. Nada más.
  - **Prueba primero** (`tests/unit/responder-citando.test.ts`, que ya
    simula `graphRequest`, `uploadGraphMedia`, `saveMediaFile` y el
    `insert` del mensaje). Un `describe("076 adjuntos de la IA y Meta sin respuesta")`
    después de `describe("envío con context")`. Cada caso: `conectado()`,
    `h.saveMediaFile.mockResolvedValue("org_1/asset.jpg")`,
    `h.selectRows.push([CONVERSACION_WA])` y
    `sendMediaMessage({ conversationId: "cv_1", organizationId: "org_1", file: { data: Buffer.from("x"), mimeType: "image/jpeg" }, caption: "Caso 1", … })`.
    `MetaApiError` se importa de `@/lib/meta/client`; `SendError` y
    `MENSAJE_TIEMPO_AGOTADO`, de `@/server/inbox/send`.
    1. «076 adjunto con aiGenerated → mensaje de la IA»:
       `h.uploadGraphMedia.mockResolvedValue("media_1")`, `aiGenerated: true`
       → `insertsDeMensajes().at(-1)` contiene `{ origin: "ai", aiGenerated: true }`.
    2. «076 adjunto sin aiGenerated → del operador» (**no regresión**): sin
       el campo → `origin: "operator"` y `aiGenerated` no es `true`.
    3. «076 adjunto de la IA que falla → burbuja fallida de la IA»:
       `h.uploadGraphMedia.mockRejectedValue(new MetaApiError("x", { status: 400, code: 100 }))`,
       `aiGenerated: true` → lanza `SendError` con `code: "upload_failed"`;
       el último mensaje contiene `{ status: "failed", origin: "ai", aiGenerated: true }`.
    4. «076 Meta no contesta al subir → upload_failed» (**no regresión**,
       comprobado el 20 de diciembre):
       `h.uploadGraphMedia.mockRejectedValue(new MetaApiError("Meta no respondió a tiempo", { status: 0, type: "timeout" }))`
       → `SendError` con `code: "upload_failed"`,
       `message: "No se pudo subir el adjunto a WhatsApp"` y `messageId`
       definido; `h.graphRequest` no se llamó; el último mensaje tiene
       `status: "failed"`.
    5. «076 Meta no contesta al enviar → meta_unavailable con el aviso»
       (**no regresión**): `h.uploadGraphMedia.mockResolvedValue("media_1")`
       y `h.graphRequest.mockRejectedValue(new MetaApiError("Meta no respondió a tiempo", { status: 0, type: "timeout" }))`
       → `SendError` con `code: "meta_unavailable"` y
       `message === MENSAJE_TIEMPO_AGOTADO`; el último mensaje tiene
       `status: "failed"` y `error === MENSAJE_TIEMPO_AGOTADO`.
  - **Hecho cuando**: los casos 1 y 3 fallaban antes del cambio y ahora
    pasan; `pnpm test tests/unit/responder-citando.test.ts`,
    `pnpm test tests/unit/media-send.test.ts` y
    `pnpm test tests/unit/forward-image.test.ts` pasan;
    `grep -c 'origin: input.aiGenerated ? "ai" : "operator"' src/server/inbox/send.ts`
    → `3` (las dos de esta tarea y la que ya tenía `sendText`).
  - **Commit**: `feat(076): un adjunto puede salir como mensaje de la IA`

- [x] **Q02** · Verificar la fase 1. *Necesita: T01, T02, T03*
  1. ```bash
     for m in "feat(076): límites y reglas puras del banco de imágenes" \
       "feat(076): herramienta «Enviar imágenes» en el catálogo del agente" \
       "feat(076): un adjunto puede salir como mensaje de la IA"; do
       git log --format=%s "$(cat scratch/076-base.txt)"..HEAD | grep -qxF "$m" || echo "falta: $m"
     done
     ```
     → no imprime nada.
  2. ```bash
     pnpm test tests/unit/banco-imagenes-lib.test.ts && pnpm test tests/unit/roles-como-datos.test.ts \
       && pnpm test tests/unit/openapi.test.ts && pnpm test tests/unit/responder-citando.test.ts \
       && pnpm test tests/unit/media-send.test.ts && pnpm test tests/unit/forward-image.test.ts
     ```
     → salida 0; ningún `skipped` ni `todo`.
  3. `grep -c 'it("076 ' tests/unit/banco-imagenes-lib.test.ts` → `7`.
     `grep -c 'it("076 ' tests/unit/roles-como-datos.test.ts` → `4`.
     `grep -c 'it("076 ' tests/unit/responder-citando.test.ts` → `5`.
  4. `grep -nE 'from "(@/server|@/lib/db|node:)' src/lib/banco-imagenes.ts` → nada.
     `node -e 'const s=require("./docs/openapi.json").components.schemas.Perfil.properties.profile.properties.tools; const e=s.items.enum; if(e.at(-2)!=="imagenes"||e.at(-1)!=="escalar"||!s.description.includes("imagenes")) process.exit(1); console.log("enum ok")'`
     → `enum ok`.
  5. `pnpm typecheck && pnpm lint && pnpm test` → salida 0, con 181 archivos
     de prueba o más (180 + `banco-imagenes-lib`; más si ya entraron otras
     fases).

---

## Fase 2 · Modelo de datos [R5]

- [x] **T04** [P] · Las tablas en el esquema. *Necesita: Q01*
  - **Archivos**: `src/lib/db/schema.ts`, `src/lib/db/ids.ts`,
    `tests/unit/banco-imagenes-esquema.test.ts` (nuevo).
  - **Qué hacer**: [plan § 4](plan.md#4-modelo-de-datos).
    1. `ids.ts`: `albumImagenes: "alb"`, `imagenBanco: "img"`,
       `imagenEnvio: "ienv"` en `prefixes`. Antes,
       `grep -n '"alb"\|"img"\|"ienv"' src/lib/db/ids.ts` → nada (comprobado).
    2. `schema.ts`: las tres tablas del plan, al final del archivo (después
       de `conversation` y de `user`, que referencian). `foreignKey`,
       `uniqueIndex`, `index` y `sql` ya se importan arriba: compruébalo con
       `grep -n "foreignKey\|uniqueIndex" src/lib/db/schema.ts | head -3`.
  - **Prueba primero** (`tests/unit/banco-imagenes-esquema.test.ts`, sin
    simulaciones; `getTableConfig` de `drizzle-orm/pg-core`):
    1. «076 prefijos del banco» → `newId("albumImagenes")` empieza por
       `alb_`, `newId("imagenBanco")` por `img_`, `newId("imagenEnvio")` por
       `ienv_`.
    2. «076 índices y claves foráneas» →
       `getTableConfig(schema.albumImagenes).indexes.map((i) => i.config.name)`
       contiene `album_imagenes_org_id_uq` y `album_imagenes_org_nombre_uq`;
       los de `imagenBanco`, `imagen_banco_org_id_uq` e
       `imagen_banco_org_album_idx`; los de `imagenEnvio`,
       `imagen_envio_org_conv_idx`;
       `getTableConfig(schema.imagenBanco).foreignKeys.map((f) => f.getName())`
       contiene `imagen_banco_album_fk`, y los de `imagenEnvio`,
       `imagen_envio_imagen_fk`.
    3. «076 organization_id NOT NULL en las tres» →
       `schema.albumImagenes.organizationId.notNull`,
       `schema.imagenBanco.organizationId.notNull` y
       `schema.imagenEnvio.organizationId.notNull` son `true`.
    4. «076 tipos de imagen admitidos» →
       `schema.imagenBanco.mimeType.enumValues` igual a
       `["image/jpeg", "image/png", "image/webp"]`.
  - **Hecho cuando**: `pnpm test tests/unit/banco-imagenes-esquema.test.ts`
    pasa con 4 casos y `pnpm typecheck` en verde.
  - **Commit**: `feat(076): tablas del banco de imágenes en el esquema`

- [x] **T05** · La migración. *Necesita: T04*
  - **Archivos**: `drizzle/00NN_banco_de_imagenes.sql` (nuevo; hoy, `0047`),
    `drizzle/meta/_journal.json`, `drizzle/meta/00NN_snapshot.json` (nuevo).
  - **Qué hacer**:
    `node --env-file=.env.e2e-076 node_modules/drizzle-kit/bin.cjs generate --name banco_de_imagenes`
    (no necesita la base; `pnpm db:generate` leería `.env`, que un worktree
    no tiene). Si trae cambios de otras tablas, tu rama está
    desactualizada: no lo edites; descarta lo generado y avisa.
    **Un solo cambio a mano, obligatorio** (visto al construirla el 20 de
    diciembre): drizzle-kit escribe las claves foráneas compuestas antes que
    los índices únicos `(organization_id, id)` a los que apuntan, Postgres
    las rechaza y `drizzle-kit migrate` sale con código 1 sin decir por qué.
    Reordena las sentencias, sin cambiar ninguna: primero las tablas,
    después los índices, al final las claves; y deja arriba un comentario
    que lo diga. Si la migración se regenera con otro número (porque la 075
    entró antes), hay que repetirlo.
  - **Prueba**: la cubre Q03.
    ```bash
    f=$(ls drizzle/*_banco_de_imagenes.sql); echo "$f"
    grep -c '^CREATE TABLE' "$f"
    grep -E '^(CREATE|ALTER|DROP)' "$f" | grep -vE '^CREATE TABLE "(album_imagenes|imagen_banco|imagen_envio)"|^ALTER TABLE "(album_imagenes|imagen_banco|imagen_envio)" ADD CONSTRAINT|^CREATE (UNIQUE )?INDEX "(album_imagenes|imagen_banco|imagen_envio)_'
    git status --short drizzle
    ```
    → la ruta del `.sql` (hoy `drizzle/0047_banco_de_imagenes.sql`), `3`,
    nada, y solo los tres archivos de la tarea.
  - **Commit**: `feat(076): migración del banco de imágenes`

- [x] **Q03** · La migración contra Postgres. *Necesita: T05*
  App parada (Q01, paso 9). **No necesita arrancarla.**
  1. Base nueva (Q01, paso 6, con `E=.env.e2e-076`) → `base nueva vocero_076_e2e`
     y `migrations applied successfully`.
  2. Otra vez, solo la migración:
     `node --env-file=.env.e2e-076 node_modules/drizzle-kit/bin.cjs migrate 2>&1 | grep -o "migrations applied successfully"`
     → `migrations applied successfully` (re-ejecutable, sin cambios).
  3. ```bash
     node --env-file=.env.e2e-076 --input-type=module -e '
     import postgres from "postgres";
     const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
     const fallo = async (q) => { try { await q; return "sin error"; } catch (e) { return e.constraint_name ?? e.message; } };
     const A = "org_q03_a", B = "org_q03_b";
     try {
       const tablas = (await sql`SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema()`).map((r) => r.table_name);
       console.log("tablas", ["album_imagenes", "imagen_banco", "imagen_envio"].filter((x) => tablas.includes(x)).join(","));
       await sql`INSERT INTO organization (id, name) VALUES (${A}, ${"Q03 A"}), (${B}, ${"Q03 B"})`;
       await sql`INSERT INTO album_imagenes (id, organization_id, nombre) VALUES (${"alb_q03_a"}, ${A}, ${"Sonrisa"}), (${"alb_q03_b"}, ${B}, ${"Otra"})`;
       console.log("mayusculas", await fallo(sql`INSERT INTO album_imagenes (id, organization_id, nombre) VALUES (${"alb_q03_c"}, ${A}, ${"SONRISA"})`));
       console.log("otra_org", await fallo(sql`INSERT INTO album_imagenes (id, organization_id, nombre) VALUES (${"alb_q03_d"}, ${B}, ${"Sonrisa"})`));
       console.log("cruzada", await fallo(sql`INSERT INTO imagen_banco (id, organization_id, album_id, mime_type, file_size) VALUES (${"img_q03_x"}, ${A}, ${"alb_q03_b"}, ${"image/png"}, 70)`));
       await sql`INSERT INTO imagen_banco (id, organization_id, album_id, mime_type, file_size) VALUES (${"img_q03_a"}, ${A}, ${"alb_q03_a"}, ${"image/png"}, 70)`;
       await sql`DELETE FROM album_imagenes WHERE id = ${"alb_q03_a"}`;
       const [c] = await sql`SELECT count(*)::int AS n FROM imagen_banco WHERE id = ${"img_q03_a"}`;
       console.log("cascada", c.n);
     } finally {
       await sql`DELETE FROM organization WHERE id IN (${A}, ${B})`;
       await sql.end();
     }'
     ```
     → exactamente:
     ```text
     tablas album_imagenes,imagen_banco,imagen_envio
     mayusculas album_imagenes_org_nombre_uq
     otra_org sin error
     cruzada imagen_banco_album_fk
     cascada 0
     ```
     (Los nombres solo cambian letras sin acento: ver plan § 6, pendiente 4.)
  4. `git status --short` → vacío.

---

## Fase 3 · El banco en el servidor [B1–B6, R3, R5, R6, P7.2]

Unitarias. Sin app ni base.

- [x] **T06** [P] · Validación. *Necesita: T01*
  - **Archivos**: `src/server/imagenes/validacion.ts` (nuevo),
    `tests/unit/banco-imagenes-validacion.test.ts` (nuevo).
  - **Qué hacer**, con Zod y `LIMITES_BANCO`:
    - `textoOpcional(max)`: acepta `string | null | undefined`; recorta;
      una cadena vacía (tras recortar) es `null`; más de `max` → error.
      **`undefined` se queda `undefined`** (la clave no llegó): si lo
      conviertes en `null`, un `PATCH` que solo trae `activo` borraría
      «Cuándo enviarlas».
    - `albumCrearSchema`: `z.object({ nombre: z.string().trim().min(1).max(LIMITES_BANCO.nombre), cuando: textoOpcional(LIMITES_BANCO.cuando) })`.
    - `albumEditarSchema`: `nombre`, `cuando` y `activo: z.boolean()`, todos
      opcionales, con un `.refine` que exige al menos una clave definida.
    - `imagenEditarSchema`: `{ pie: textoOpcional(LIMITES_BANCO.pie), mover: z.enum(["arriba", "abajo"]) }`,
      opcionales, al menos una.
    - `envioSchema`: `z.object({ conversationId: z.string().min(1), albumId: z.string().min(1), cantidad: z.number().int().min(1).max(LIMITES_BANCO.porEnvio).default(1) })`.
  - **Prueba primero** (`tests/unit/banco-imagenes-validacion.test.ts`; con
    `safeParse`):
    1. «076 albumCrearSchema recorta y limita el nombre» →
       `{ nombre: "  Espacios  " }` da `nombre: "Espacios"`; 60 caracteres
       pasa; 61 falla; `"   "` falla.
    2. «076 cuando y pie: vacío es null, 301 es error» → `cuando: "   "` da
       `null`; `cuando: null` da `null`; 300 pasa; 301 falla. Lo mismo con
       `pie` en `imagenEditarSchema`.
    3. «076 albumEditarSchema no inventa claves» → `{ activo: false }` da
       un objeto cuyas claves definidas son solo `["activo"]`
       (`Object.entries(d).filter(([, v]) => v !== undefined)`); `{}` falla.
    4. «076 imagenEditarSchema: pie o mover, al menos uno» →
       `{ mover: "arriba" }` pasa; `{ mover: "lado" }` falla; `{}` falla.
    5. «076 envioSchema: cantidad de 1 a 3, 1 por defecto» → sin `cantidad`
       da `1`; `3` pasa; `4`, `0` y `1.5` fallan; sin `albumId` falla.
    6. «076 envioSchema solo conoce conversationId, albumId y cantidad» →
       `{ conversationId: "cv_1", albumId: "alb_1", url: "https://x.test/a.png", archivo: "/tmp/a" }`
       da un objeto con `Object.keys(d).sort()` igual a
       `["albumId", "cantidad", "conversationId"]`.
  - **Hecho cuando**: la prueba pasa con 6 casos y
    `grep -n '@/lib/db' src/server/imagenes/validacion.ts` → nada.
  - **Commit**: `feat(076): validación de álbumes, imágenes y envíos`

- [x] **T07** · Álbumes en el servidor. *Necesita: T01, T04*
  - **Archivos**: `src/server/imagenes/banco.ts` (nuevo),
    `tests/unit/banco-imagenes-albumes.test.ts` (nuevo).
  - **Qué hacer**: la parte de álbumes de
    [plan § 6, «`banco.ts`»](plan.md#bancots): `listarAlbumes`,
    `crearAlbum`, `editarAlbum`, `borrarAlbum`. Todas las consultas con
    `scoped()`. Fechas en el DTO: `createdAt.toISOString()`.
    - `isUniqueViolation`: cópiala como función privada de
      `src/server/agenda/service.ts` (busca `function isUniqueViolation`; mira
      también `cause`).
    - **Lecturas, en este orden** (la prueba las encola así):
      - `listarAlbumes`: (1) los álbumes, por `orden, createdAt`; (2) las
        imágenes de la organización, por `orden, createdAt`. Se arman en
        memoria.
      - `crearAlbum`: (1) `{ n: count(), max: max(orden) }` de los álbumes
        de la organización. Con `n >= LIMITES_BANCO.albumes` → `"limite"`.
        Si no, `insert` con `id = newId("albumImagenes")` y
        `orden = (max ?? -1) + 1`; el DTO sale de lo insertado, con
        `activo: true` e `imagenes: []`. Una violación de índice único →
        `"duplicado"`; otro error se relanza.
      - `editarAlbum`: `update … set(solo las claves que llegan + updatedAt) … returning()`;
        sin filas → `"no_encontrado"`; si no, (1) las imágenes del álbum,
        por `orden`, para el DTO. Violación única → `"duplicado"`.
      - `borrarAlbum`: (1) los `id` de sus imágenes; después
        `delete … returning({ id })`; sin filas → `"no_encontrado"`. Por
        cada imagen, `await deleteMediaFile(organizationId, id).catch(() => null)`.
  - **Prueba primero** (`tests/unit/banco-imagenes-albumes.test.ts`, con la
    [base simulada](#la-base-simulada) y
    `vi.mock("@/server/whatsapp/media", () => ({ deleteMediaFile: h2.deleteMediaFile }))`,
    con `h2.deleteMediaFile = vi.fn().mockResolvedValue(undefined)`):
    1. «076 listarAlbumes arma cada álbum con sus imágenes en orden» →
       lecturas `[[álbum alb_1, álbum alb_2]]`, `[[img_2 de alb_1 con orden 0, img_1 de alb_1 con orden 1]]`
       → `[{ id: "alb_1", imagenes: [img_2, img_1] }, { id: "alb_2", imagenes: [] }]`,
       con `createdAt` en texto ISO.
    2. «076 crearAlbum: con 20 álbumes → limite» → lecturas `[[{ n: 20, max: 19 }]]`
       → `"limite"` y ninguna escritura.
    3. «076 crearAlbum: orden siguiente y lo que llega» → lecturas
       `[[{ n: 3, max: 2 }]]`, `crearAlbum("org_1", { nombre: "Diseño", cuando: null })`
       → un `insert` en `schema.albumImagenes` con
       `{ organizationId: "org_1", nombre: "Diseño", cuando: null, orden: 3 }`
       y un `id` que empieza por `alb_`; el resultado tiene
       `album.activo === true` y `album.imagenes` vacío. Con
       `[[{ n: 0, max: null }]]`, `orden: 0`.
    4. «076 crearAlbum: nombre repetido → duplicado» →
       `h.fallaEscritura = { op: "insert", error: { code: "23505" } }` →
       `"duplicado"`; con `{ cause: { code: "23505" } }`, también; con
       `new Error("otra")`, la promesa se rechaza con «otra».
    5. «076 editarAlbum: solo cambia lo que llega» → `h.devueltas = [[fila con activo false]]`,
       lecturas `[[]]`, `editarAlbum("org_1", "alb_1", { activo: false })`
       → las claves del `set` son exactamente `activo` y `updatedAt`; el
       resultado tiene `album.activo === false`.
    6. «076 editarAlbum: no existe → no_encontrado» → `h.devueltas = [[]]`.
    7. «076 editarAlbum: nombre repetido → duplicado» →
       `h.fallaEscritura = { op: "update", error: { code: "23505" } }`.
    8. «076 borrarAlbum: borra la fila y después los archivos de sus imágenes»
       → lecturas `[[{ id: "img_1" }, { id: "img_2" }]]`, `h.devueltas = [[{ id: "alb_1" }]]`,
       y `h2.deleteMediaFile.mockRejectedValueOnce(new Error("disco"))` →
       `"ok"`; un `delete` en `schema.albumImagenes`; `deleteMediaFile`
       llamado con `("org_1", "img_1")` y `("org_1", "img_2")`.
    9. «076 borrarAlbum: no existe → no_encontrado y no toca archivos» →
       lecturas `[[]]`, `h.devueltas = [[]]` → `"no_encontrado"`;
       `deleteMediaFile` sin llamadas.
  - **Hecho cuando**: la prueba pasa con 9 casos y
    `grep -c '\.where(' src/server/imagenes/banco.ts` es igual a
    `grep -c '\.where(scoped(' src/server/imagenes/banco.ts`.
  - **Commit**: `feat(076): álbumes del banco en el servidor`

- [x] **T08** [P] · Subir, leer y borrar imágenes. *Necesita: T07*
  - **Archivos**: `src/server/imagenes/banco.ts`,
    `tests/unit/banco-imagenes-imagenes.test.ts` (nuevo).
  - **Qué hacer**: `subirImagen`, `borrarImagen` y `leerImagen`, con las
    reglas de [plan § 6](plan.md#bancots).
    - `subirImagen`, en este orden y **sin tocar la base** en los tres
      primeros: vacío → `"vacio"`; más de `LIMITES_BANCO.maxBytes` →
      `"tamano"`; `sniffImagenMime` nulo → `"formato"`. **Lecturas**: (1) el
      álbum (`id`), sin filas → `"album_no_encontrado"`; (2)
      `{ n: count(), max: max(orden) }` de sus imágenes, con
      `n >= LIMITES_BANCO.imagenesPorAlbum` → `"limite"`. Después:
      `id = newId("imagenBanco")` → `saveMediaFile(organizationId, id, data, mime)`
      → `insert` con `{ id, organizationId, albumId, pie: null, mimeType: mime, fileSize: data.byteLength, orden: (max ?? -1) + 1, autorizadaPorUserId: archivo.userId, createdAt: new Date() }`
      y `.returning()`. El `createdAt` va explícito: la base simulada
      devuelve solo lo que se le pasó a `values`, y el DTO lo necesita.
      Si el `insert` lanza, `await deleteMediaFile(organizationId, id).catch(() => null)`
      y relanza.
    - `borrarImagen`: `delete … returning({ id })`; sin filas →
      `"no_encontrada"`; después `deleteMediaFile(...).catch(() => null)`.
    - `leerImagen`: **lectura** (1) la fila (`mimeType`); sin fila → `null`.
      Después `readMediaFile` dentro de un `try`; si lanza → `null`.
  - **Prueba primero** (`tests/unit/banco-imagenes-imagenes.test.ts`, con la
    base simulada y `vi.mock("@/server/whatsapp/media", …)` que simula
    `saveMediaFile`, `readMediaFile` y `deleteMediaFile`; un arreglo
    `h2.orden` donde cada simulación y cada escritura anota su nombre).
    `PNG` y `JPEG` como en T01; usuario `usr_1`.
    1. «076 subirImagen: vacía → vacio, sin tocar nada» →
       `new Uint8Array(0)` → `"vacio"`; ni escrituras ni `saveMediaFile`.
    2. «076 subirImagen: más de 5 MB → tamano» →
       `Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(5 * 1024 * 1024 + 1 - 8)])`
       → `"tamano"`.
    3. «076 subirImagen: un HTML → formato» → `"formato"`.
    4. «076 subirImagen: álbum inexistente o de otra organización → album_no_encontrado»
       → lecturas `[[]]`; ni `saveMediaFile` ni escrituras.
    5. «076 subirImagen: con 30 → limite» → lecturas
       `[[{ id: "alb_1" }], [{ n: 30, max: 29 }]]`.
    6. «076 subirImagen: guarda el archivo y después la fila» → lecturas
       `[[{ id: "alb_1" }], [{ n: 2, max: 1 }]]`, `PNG` →
       `saveMediaFile` llamado con `("org_1", id, bytes, "image/png")`,
       con `id` que empieza por `img_`; el `insert` en `schema.imagenBanco`
       contiene `{ id, organizationId: "org_1", albumId: "alb_1", mimeType: "image/png", fileSize: 70, orden: 2, autorizadaPorUserId: "usr_1" }`;
       `h2.orden` es `["saveMediaFile", "insert"]`; el resultado es
       `{ imagen: { id, pie: null, mimeType: "image/png", fileSize: 70, orden: 2, … } }`.
    7. «076 subirImagen: si la fila falla, se borra el archivo» →
       `h.fallaEscritura = { op: "insert", error: new Error("x") }` → se
       rechaza con «x»; `deleteMediaFile` llamado con `("org_1", id)`.
    8. «076 subirImagen: el tipo sale de los bytes» → `JPEG` → el `insert`
       lleva `mimeType: "image/jpeg"`.
    9. «076 borrarImagen: fila primero, archivo después» →
       `h.devueltas = [[{ id: "img_1" }]]` → `"ok"`; `h2.orden` es
       `["delete", "deleteMediaFile"]`.
    10. «076 borrarImagen: no existe → no_encontrada y no toca el archivo»
        → `h.devueltas = [[]]`.
    11. «076 leerImagen: devuelve los bytes y el tipo guardado» → lecturas
        `[[{ mimeType: "image/png" }]]`, `readMediaFile` resuelve `PNG` →
        `{ data: PNG, mimeType: "image/png" }`.
    12. «076 leerImagen: sin fila → null, sin leer el disco» → lecturas
        `[[]]` → `null`; `readMediaFile` sin llamadas.
    13. «076 leerImagen: el archivo no está → null» → `readMediaFile`
        rechaza → `null`.
  - **Hecho cuando**: la prueba pasa con 13 casos, la de T07 sigue en verde
    y la comprobación de `scoped` de T07 sigue igual.
  - **Commit**: `feat(076): subir, leer y borrar imágenes del banco`

- [x] **T09** · Pie y orden. *Necesita: T08*
  - **Archivos**: `src/server/imagenes/banco.ts`,
    `tests/unit/banco-imagenes-imagenes.test.ts`.
  - **Qué hacer**: `editarImagen`. Si llegan los dos, primero el pie.
    - `pie`: `update … set({ pie }) … returning()`; sin filas →
      `"no_encontrada"`.
    - `mover`, dentro de `getDb().transaction(async (tx) => …)`.
      **Lecturas**: (1) la fila entera de la imagen (`select()` sin
      columnas: el DTO necesita `pie`, `mimeType`, `fileSize` y
      `createdAt`), sin filas → `"no_encontrada"`; (2) las imágenes de su álbum (`id`, `orden`), por
      `orden, createdAt`. Si hay dos con el mismo `orden`, primero un
      `update` por imagen con su posición (0, 1, 2…). Después, si tiene
      vecina en esa dirección, dos `update`: intercambia sus `orden`. En un
      extremo no escribe nada. El DTO lleva el `orden` nuevo.
  - **Prueba primero** (mismo archivo que T08). Una fila completa de imagen
    se escribe con
    `const fila = (id: string, orden: number, pie: string | null = null) => ({ id, organizationId: "org_1", albumId: "alb_1", pie, mimeType: "image/png", fileSize: 70, orden, autorizadaPorUserId: "usr_1", createdAt: new Date("2026-12-01T00:00:00Z") })`.
    1. «076 editarImagen: guarda el pie» → `h.devueltas = [[fila("img_1", 0, "Caso 1")]]`
       → `imagen.pie === "Caso 1"`; las claves del `set` son solo `pie`.
    2. «076 editarImagen: no existe → no_encontrada» → con `pie`,
       `h.devueltas = [[]]`; con `mover`, lecturas `[[]]`.
    3. «076 mover abajo intercambia el orden con la siguiente» → lecturas
       `[[fila("b", 1)], [{ id: "a", orden: 0 }, { id: "b", orden: 1 }, { id: "c", orden: 2 }]]`,
       `{ mover: "abajo" }` en `b` → dos `update` con `{ orden: 2 }` y
       `{ orden: 1 }`; `h.transacciones === 1`; `imagen.orden === 2`.
    4. «076 mover arriba en la primera no hace nada» → lecturas
       `[[fila("a", 0)], [{ id: "a", orden: 0 }, { id: "b", orden: 1 }]]`, `a` arriba → ningún
       `update`; `imagen.orden === 0`.
    5. «076 mover con órdenes repetidos los renumera antes» → lecturas
       `[[fila("c", 0)], [{ id: "a", orden: 0 }, { id: "b", orden: 0 }, { id: "c", orden: 0 }]]`, `c` arriba → el último `orden`
       escrito para cada una deja `a` en 0, `c` en 1 y `b` en 2. (Para
       saber a qué fila va cada `update`, la prueba lee el orden de las
       escrituras: renumerar va en el orden de la lista; intercambiar
       escribe primero la que se mueve.)
  - **Hecho cuando**: el archivo de pruebas pasa con 18 casos.
  - **Commit**: `feat(076): pie y orden de cada imagen`

- [x] **T10** [P] · Rutas: listar y crear álbumes. *Necesita: T06, T07*
  - **Archivos**: `src/app/api/agent/imagenes/route.ts` (nuevo),
    `src/app/api/agent/imagenes/albumes/route.ts` (nuevo),
    `tests/unit/banco-imagenes-rutas-albumes.test.ts` (nuevo).
  - **Qué hacer**, con la forma de `src/app/api/settings/branding/favicon/route.ts`:
    `withAuth`, `export const dynamic = "force-dynamic";` y, como primera
    línea del handler,
    `if (session.politica["agente.conocimiento.editar"] !== "organizacion") return apiError(403, "forbidden", "Solo quien administra puede gestionar las imágenes del agente");`
    (la condición de `src/app/api/kb/route.ts`).
    - `GET /api/agent/imagenes` → `200 { albumes: await listarAlbumes(org), limites: { albumes, imagenesPorAlbum, maxBytes } }`
      (de `LIMITES_BANCO`).
    - `POST /api/agent/imagenes/albumes`: `parseBody(req, albumCrearSchema)`;
      `crearAlbum` → `201 { album }`; `"duplicado"` → 409 `duplicado`
      «Ya hay un álbum con ese nombre»; `"limite"` → 409 `limite`
      «Llegaste al máximo de 20 álbumes».
  - **Prueba primero** (`tests/unit/banco-imagenes-rutas-albumes.test.ts`,
    con la [sesión simulada](#la-sesión-simulada) y
    `vi.mock("@/server/imagenes/banco", () => ({ listarAlbumes: h.listarAlbumes, crearAlbum: h.crearAlbum, editarAlbum: h.editarAlbum, borrarAlbum: h.borrarAlbum }))`):
    1. «076 rutas de álbumes: sin sesión → 401» → `sesion.actor = null` →
       `GET` 401 `unauthorized`.
    2. «076 rutas de álbumes: un operador → 403 sin llamar al banco» →
       `OPERADOR` → `GET` y `POST` 403 `forbidden`; ninguna función del
       banco se llamó.
    3. «076 GET lista los álbumes con los límites» → 200,
       `limites` igual a `{ albumes: 20, imagenesPorAlbum: 30, maxBytes: 5242880 }`;
       `listarAlbumes` llamado con `"org_a"`.
    4. «076 POST crea → 201» → cuerpo `{ "nombre": "  Diseño  ", "cuando": "" }`
       → `crearAlbum("org_a", { nombre: "Diseño", cuando: null })` y 201.
    5. «076 POST duplicado o en el límite → 409» → con `"duplicado"`: 409,
       `code` `duplicado` y el mensaje de arriba; con `"limite"`: 409,
       `limite`.
    6. «076 POST con un cuerpo malo → 422» → `"no es json"` y
       `{ "nombre": "x" × 61 }` → 422 `invalid_body`; `crearAlbum` sin
       llamadas.
  - **Hecho cuando**: la prueba pasa con 6 casos y
    `grep -n '@/lib/db' src/app/api/agent/imagenes/route.ts src/app/api/agent/imagenes/albumes/route.ts`
    → nada.
  - **Commit**: `feat(076): rutas para listar y crear álbumes`

- [x] **T11** · Rutas: editar y borrar un álbum. *Necesita: T10*
  - **Archivos**: `src/app/api/agent/imagenes/albumes/[id]/route.ts` (nuevo),
    `tests/unit/banco-imagenes-rutas-albumes.test.ts`.
  - **Qué hacer**: `PATCH` (`albumEditarSchema`) y `DELETE`, con el mismo
    permiso. `ctx.params` es una promesa (como en
    `src/app/api/media/[assetId]/route.ts`). `"no_encontrado"` → 404
    `not_found` «Ese álbum no existe»; `"duplicado"` → 409 como en T10;
    `DELETE` → `200 { ok: true }`.
  - **Prueba primero** (mismo archivo):
    1. «076 PATCH y DELETE de un operador → 403».
    2. «076 PATCH cambia un álbum → 200» → `{ "activo": false }` →
       `editarAlbum` llamado con `("org_a", "alb_1", d)` y
       `Object.keys(d)` filtrando `undefined` igual a `["activo"]`.
    3. «076 PATCH de un álbum de otra organización → 404» → `"no_encontrado"` → 404 `not_found`.
    4. «076 PATCH duplicado → 409; sin claves → 422».
    5. «076 DELETE → 200; si no existe → 404».
  - **Hecho cuando**: el archivo pasa con 11 casos.
  - **Commit**: `feat(076): rutas para editar y borrar un álbum`

- [x] **T12** · Ruta: subir una imagen. *Necesita: T08, T11*
  - **Archivos**: `src/app/api/agent/imagenes/albumes/[id]/imagenes/route.ts` (nuevo),
    `tests/unit/banco-imagenes-rutas-imagenes.test.ts` (nuevo).
  - **Qué hacer**: `POST`, mismo permiso, cuerpo crudo como
    `src/app/api/settings/branding/favicon/route.ts`:
    1. `new URL(req.url).searchParams.get("autorizo") !== "1"` → 422
       `sin_autorizacion` «Marca que tienes permiso para compartir la imagen».
    2. Si `content-length` existe y pasa de `LIMITES_BANCO.maxBytes` → 413
       `tamano`, **sin leer el cuerpo**.
    3. `subirImagen(org, id, { data: new Uint8Array(await req.arrayBuffer()), userId: session.userId })`.
       El `content-type` de la petición no se mira.
    4. `"vacio"` → 422 `vacio` «La imagen llegó vacía»; `"tamano"` → 413
       `tamano` «La imagen pasa del límite de 5 MB de WhatsApp»; `"formato"`
       → 422 `formato` «Formato no admitido. Usa JPEG, PNG o WebP»;
       `"album_no_encontrado"` → 404 `not_found` «Ese álbum no existe»;
       `"limite"` → 409 `limite` «Este álbum ya tiene 30 imágenes»; éxito →
       `201 { imagen }`.
  - **Prueba primero** (`tests/unit/banco-imagenes-rutas-imagenes.test.ts`,
    sesión simulada y `@/server/imagenes/banco` simulado con
    `subirImagen`, `editarImagen`, `borrarImagen`, `leerImagen`). Petición
    real: `new Request("http://localhost/api/agent/imagenes/albumes/alb_1/imagenes?autorizo=1", { method: "POST", headers: { "content-type": "text/plain" }, body: PNG })`.
    1. «076 subir: un operador → 403».
    2. «076 subir sin ?autorizo=1 → 422 sin_autorizacion» → sin el
       parámetro: 422 `sin_autorizacion`; `subirImagen` sin llamadas.
    3. «076 subir con content-length de más → 413 sin leer el cuerpo» →
       una petición falsa
       `{ url: "http://localhost/…?autorizo=1", headers: new Headers({ "content-length": "9999999" }), arrayBuffer: vi.fn() } as unknown as Request`
       → 413 `tamano`; `arrayBuffer` sin llamadas.
    4. «076 subir: cada rechazo con su código y su mensaje» (`it.each`) →
       los cinco de arriba, con status, `code` y `message` exactos.
    5. «076 subir: pasa los bytes y quién la autorizó → 201» →
       `subirImagen` llamado con `("org_a", "alb_1", { data, userId: "usr_1" })`
       y `Buffer.compare(Buffer.from(data), PNG) === 0`, aunque la
       petición dice `text/plain`; 201 con la `imagen`.
  - **Hecho cuando**: la prueba pasa con 9 casos (el `it.each` cuenta 5).
  - **Commit**: `feat(076): ruta para subir una imagen a un álbum`

- [x] **T13** · Rutas: editar, borrar y ver una imagen. *Necesita: T09, T12*
  - **Archivos**: `src/app/api/agent/imagenes/[imagenId]/route.ts` (nuevo),
    `src/app/api/agent/imagenes/[imagenId]/archivo/route.ts` (nuevo),
    `tests/unit/banco-imagenes-rutas-imagenes.test.ts`.
  - **Qué hacer**, mismo permiso:
    - `PATCH` (`imagenEditarSchema`) → `200 { imagen }`; `"no_encontrada"`
      → 404 `not_found` «Esa imagen no existe». `DELETE` → `200 { ok: true }`
      o 404.
    - `GET …/archivo`: `leerImagen`; `null` → 404 `not_found`. Si no,
      `new Response(new Uint8Array(data), { headers: { ...mediaResponseHeaders({ mimeType, fileName: null }, data.byteLength), "cache-control": "private, max-age=3600" } })`.
  - **Prueba primero** (mismo archivo; params `{ params: Promise.resolve({ imagenId: "img_1" }) }`):
    1. «076 imagen: un operador → 403 en PATCH, DELETE y archivo».
    2. «076 PATCH del pie → 200; de otra organización → 404».
    3. «076 DELETE → 200; si no existe → 404».
    4. «076 archivo: bytes con su tipo, nosniff, sandbox y caché privada de una hora»
       → `leerImagen` resuelve `{ data: PNG, mimeType: "image/png" }` → 200;
       `content-type` `image/png`; `x-content-type-options` `nosniff`;
       `content-security-policy` contiene `sandbox`; `cache-control`
       `private, max-age=3600`; los bytes son `PNG`.
    5. «076 archivo de otra organización o sin archivo → 404» →
       `leerImagen` resuelve `null`.
    6. «076 archivo sin sesión → 401».
  - **Hecho cuando**: el archivo pasa con 15 casos.
  - **Commit**: `feat(076): rutas para editar, borrar y ver una imagen`

- [x] **Q04** · Verificar la fase 3. *Necesita: T06–T13, Q02, Q03*
  1. ```bash
     for m in "feat(076): tablas del banco de imágenes en el esquema" \
       "feat(076): migración del banco de imágenes" \
       "feat(076): validación de álbumes, imágenes y envíos" \
       "feat(076): álbumes del banco en el servidor" \
       "feat(076): subir, leer y borrar imágenes del banco" \
       "feat(076): pie y orden de cada imagen" \
       "feat(076): rutas para listar y crear álbumes" \
       "feat(076): rutas para editar y borrar un álbum" \
       "feat(076): ruta para subir una imagen a un álbum" \
       "feat(076): rutas para editar, borrar y ver una imagen"; do
       git log --format=%s "$(cat scratch/076-base.txt)"..HEAD | grep -qxF "$m" || echo "falta: $m"
     done
     ```
     → nada.
  2. ```bash
     for t in esquema validacion albumes imagenes rutas-albumes rutas-imagenes; do
       pnpm test tests/unit/banco-imagenes-$t.test.ts > scratch/q04-$t.log 2>&1; echo "$t exit=$? $(grep -o 'Tests  *[0-9]* passed' scratch/q04-$t.log)"
     done
     ```
     → `exit=0` en los seis, con `4`, `6`, `9`, `18`, `11` y `15` pruebas
     (por ese orden).
  3. ```bash
     a=$(grep -c '\.where(' src/server/imagenes/banco.ts); b=$(grep -c '\.where(scoped(' src/server/imagenes/banco.ts); [ "$a" = "$b" ] && echo "scoped $a"
     grep -rln '@/lib/db' src/app/api/agent/imagenes src/server/imagenes/validacion.ts
     grep -rL 'agente.conocimiento.editar' $(find src/app/api/agent/imagenes -name route.ts)
     ```
     → `scoped N` (N > 0), y los dos `grep` no imprimen nada (las rutas no
     consultan la base; todas exigen el permiso).
  4. Con la app parada: `pnpm typecheck && pnpm lint && pnpm build && pnpm test`
     → salida 0 (el `build` comprueba los tipos de las rutas de Next).
  5. `git status --short` → vacío.

---

## Fase 4 · El agente [E1–E6, N1, N2, R1, R2.2]

Unitarias. Sin app ni base.

- [x] **T14** · El envío del cerebro: guardas y envío. *Necesita: T01, T03, T08*
  - **Archivos**: `src/server/imagenes/envio.ts` (nuevo),
    `tests/unit/banco-imagenes-envio.test.ts` (nuevo).
  - **Qué hacer**: `enviarImagenesPorElCerebro`, pasos 1 a 9 de
    [plan § 6, «`envio.ts`»](plan.md#enviots), **sin** el manejo de errores
    del paso 9 (es T15: aquí, un `SendError` o un archivo que falta se
    dejan pasar). Pasos 1 a 3: la forma (y los mensajes) de
    `moverEtapaPorElCerebro` en `src/server/bot/stage.ts`, con `"imagenes"`
    y «La herramienta «Enviar imágenes» está apagada en el perfil del
    agente».
    - **Lecturas, en este orden**: (1) la conversación (`aiEnabled`,
      `handoffAt`, `isTest`, `channel`); (2) el perfil (`tools`); (3) el
      álbum activo (`id`, `nombre`); (4) sus imágenes (`id`, `pie`), por
      `orden, createdAt`; (5) `{ n: count() }` de `imagen_envio` de la
      conversación con `created_at` en las últimas 24 h; (6) los
      `imagenId` de `imagen_envio` de la conversación en los últimos
      `LIMITES_BANCO.memoriaDias` días. Fechas:
      `new Date(Date.now() - 24 * 60 * 60 * 1000)` y
      `new Date(Date.now() - LIMITES_BANCO.memoriaDias * 24 * 60 * 60 * 1000)`,
      con `gt(imagenEnvio.createdAt, …)`.
    - Mensajes (en `message`): `album_no_encontrado` «Ese álbum no existe o
      está en pausa. Vuelve a leer el perfil y usa un id de
      imagenes.albumes»; `album_vacio` «Ese álbum no tiene imágenes»;
      `canal_sin_imagenes` «Por este canal no se pueden enviar imágenes.
      Sigue con texto»; `limite_imagenes` «Ya se enviaron 10 imágenes a esta
      conversación en las últimas 24 horas. Sigue con texto».
    - Paso 9, **en serie** (`for … of` con `await`): de prueba,
      `guardarRespuestaDePrueba`; real, `leerImagen` y después
      `escribirEnHilo({ organizationId, conversationId, bot: true }, () => sendMediaMessage({ …, file: { data, mimeType, fileName: \`imagen.${extensionDe(mimeType)}\` }, caption: imagen.pie ?? undefined, aiGenerated: true }))`.
      Tras cada una, `insert` en `imagen_envio` con
      `{ id: newId("imagenEnvio"), organizationId, conversationId, imagenId, messageId }`.
    - Importa `sendMediaMessage` de `@/server/inbox/send`, `escribirEnHilo`
      de `@/server/inbox/escritura-hilo`, `guardarRespuestaDePrueba` de
      `@/server/lab/sandbox`, `capabilitiesFor` de
      `@/server/channels/capabilities` y `leerImagen` de
      `@/server/imagenes/banco`.
  - **Prueba primero** (`tests/unit/banco-imagenes-envio.test.ts`, con la
    base simulada y estas simulaciones:
    `@/server/inbox/send` con `importOriginal` cambiando solo
    `sendMediaMessage` por `h2.send` (que resuelve `{ messageId: "msg_<n>" }`);
    `@/server/inbox/escritura-hilo` con `importOriginal` cambiando
    `escribirEnHilo` por `h2.hilo = vi.fn(async (_ctx, fn) => fn())`;
    `@/server/lab/sandbox` con `guardarRespuestaDePrueba: h2.prueba`
    (resuelve `{ messageId: "msg_prueba_<n>" }`); `@/server/imagenes/banco`
    con `leerImagen: h2.leer` (resuelve `{ data: PNG, mimeType: "image/png" }`).
    Una ayuda `preparar({ conversacion, tools, album, imagenes, en24h, yaEnviadas })`
    encola las seis lecturas, con estos valores por defecto:
    conversación `{ aiEnabled: true, handoffAt: null, isTest: false, channel: "whatsapp" }`,
    `tools: ["imagenes"]`, álbum `{ id: "alb_1", nombre: "Diseño de sonrisa" }`,
    imágenes `img_1` «Caso 1», `img_2` «Caso 2», `img_3` sin pie, `en24h: 0`,
    `yaEnviadas: []`. La llamada: `{ organizationId: "org_1", conversationId: "cv_1", albumId: "alb_1", cantidad }`.
    1. «076 envío: conversación que no existe → 404 not_found» → la primera lectura `[]`.
    2. «076 envío: una persona tomó el chat → 409 ai_paused» → con
       `handoffAt: new Date()` y, aparte, con `aiEnabled: false`.
    3. «076 envío: herramienta apagada → 409 herramienta_apagada» → con
       `tools: null` y con `["ficha"]`; `h2.send` sin llamadas.
    4. «076 envío: álbum inexistente o en pausa → 404 album_no_encontrado».
    5. «076 envío: álbum sin imágenes → 409 album_vacio».
    6. «076 envío: canal sin adjuntos → 409 canal_sin_imagenes» →
       `channel: "instagram"`.
    7. «076 envío: con 10 en 24 h → 409 limite_imagenes» → `en24h: 10`.
    8. «076 envío: con 9 en 24 h y cantidad 3, sale 1» → `enviadas.length === 1`;
       `h2.send` una vez.
    9. «076 envío: ya las recibió todas → sin_nuevas» → `yaEnviadas` con
       las tres → `{ ok: true, enviadas: [], fallidas: 0, restantes: 0, motivo: "sin_nuevas" }`;
       `h2.send` sin llamadas.
    10. «076 envío: salen en orden, con su pie, como mensaje de la IA» →
        `cantidad: 2` → `h2.hilo` llamado dos veces con
        `{ organizationId: "org_1", conversationId: "cv_1", bot: true }`;
        `h2.send` con `{ conversationId: "cv_1", organizationId: "org_1", file: { data: PNG, mimeType: "image/png", fileName: "imagen.png" }, caption: "Caso 1", aiGenerated: true }`
        y después con «Caso 2»; dos `insert` en `schema.imagenEnvio` con
        `imagenId` y `messageId`; resultado
        `{ ok: true, enviadas: [{ imagenId: "img_1", messageId: "msg_1", pie: "Caso 1" }, { imagenId: "img_2", messageId: "msg_2", pie: "Caso 2" }], fallidas: 0, restantes: 1, motivo: null }`.
    11. «076 envío: una imagen sin pie sale sin caption» →
        `yaEnviadas: [img_1, img_2]` → `h2.send` con `caption: undefined`.
    12. «076 envío: en el Laboratorio queda una línea de texto y nada sale»
        → `isTest: true` y `channel: "instagram"` (en prueba el canal no se
        mira) → `h2.prueba` llamado con
        `{ organizationId: "org_1", conversationId: "cv_1", text: "🖼 Imagen del álbum «Diseño de sonrisa»: Caso 1" }`;
        `h2.send` y `h2.leer` sin llamadas; un `insert` en `imagen_envio`
        con `messageId: "msg_prueba_1"`.
  - **Hecho cuando**: la prueba pasa con 12 casos y
    `grep -c '\.where(' src/server/imagenes/envio.ts` es igual a
    `grep -c '\.where(scoped(' src/server/imagenes/envio.ts`.
  - **Commit**: `feat(076): el cerebro envía imágenes del banco, con sus guardas`

- [x] **T15** · El envío cuando algo falla. *Necesita: T14*
  - **Archivos**: `src/server/imagenes/envio.ts`,
    `tests/unit/banco-imagenes-envio.test.ts`.
  - **Qué hacer**: el manejo de errores del paso 9 de
    [plan § 6](plan.md#enviots) y su tabla:
    - `leerImagen` da `null` → `console.error("[076] falta el archivo", id)`,
      `fallidas++`, sigue con la siguiente.
    - un `SendError` → deja de enviar (las que faltan **no** se intentan).
      Si es `meta_unavailable` con `err.message === MENSAJE_TIEMPO_AGOTADO`,
      antes `insert` en `imagen_envio` con
      `{ id: newId("imagenEnvio"), organizationId, conversationId, imagenId, messageId: err.messageId ?? null }`
      (pudo haber salido: cuenta para el tope y no se repite). Ningún otro
      `SendError` se anota. Después, sin ninguna enviada:
      `{ ok: false, status, code: err.code, message: err.message }`, con
      `status` 409 para `window_closed`, `message_limit` y
      `sandbox_violation`, y 502 para los demás. Con alguna enviada:
      `fallidas++` y `ok: true`.
    - otro error (también `EscrituraHiloError`) → sin ninguna enviada, se
      relanza. Con alguna enviada: deja de enviar, `fallidas++` y `ok: true`;
      si no es `EscrituraHiloError`, antes
      `console.error("[076] error tras enviar", err)`. **En cuanto sale una
      imagen, la respuesta es 200.**
    - `restantes` = el de `elegirImagenes` **más** las elegidas que no
      salieron (fallidas o sin intentar), **salvo** la que quedó anotada por
      tiempo agotado.
    - Sin código nuevo para Meta sin respuesta: `sendMediaMessage` ya lanza
      `upload_failed` o `meta_unavailable` (plan § 6, «Cuando Meta no
      contesta»).
  - **Prueba primero** (mismo archivo; `SendError`, `MENSAJE_TIEMPO_AGOTADO`
    y `EscrituraHiloError` de sus módulos reales):
    13. «076 envío: falta el archivo de la única elegida → 200 con fallidas 1»
        → `h2.leer.mockResolvedValueOnce(null)`, `cantidad: 1` →
        `{ ok: true, enviadas: [], fallidas: 1, restantes: 3, motivo: null }`;
        `console.error` (espía) llamado con `"[076] falta el archivo"` y
        `"img_1"`; ni `h2.send` ni `insert` en `imagen_envio`.
    14. «076 envío: falta el archivo de la primera, la segunda sale» →
        `cantidad: 2` → `enviadas` con `img_2`, `fallidas: 1`.
    15. «076 envío: SendError en la primera → el error, con su status»
        (`it.each`) → `window_closed`, `message_limit`, `sandbox_violation`
        → 409; `meta_error`, `not_connected`, `reconnect_required`, y
        `meta_unavailable` con «Meta no está disponible ahora» (no es tiempo
        agotado) → 502; `message` es el del error; ningún `insert` en
        `imagen_envio`.
    16. «076 envío: Meta no contesta al subir la primera → 502 upload_failed»
        → `cantidad: 2`, `h2.send` rechaza `new SendError("upload_failed", "No se pudo subir el adjunto a WhatsApp")`
        → `{ ok: false, status: 502, code: "upload_failed", message: "No se pudo subir el adjunto a WhatsApp" }`;
        `h2.send` una vez (la segunda no se intenta); ningún `insert` en
        `imagen_envio`.
    17. «076 envío: Meta no contesta al enviar la primera → 502 meta_unavailable y queda anotada»
        → `cantidad: 2`, `h2.send` rechaza
        `Object.assign(new SendError("meta_unavailable", MENSAJE_TIEMPO_AGOTADO), { messageId: "msg_fallido" })`
        → `{ ok: false, status: 502, code: "meta_unavailable", message: MENSAJE_TIEMPO_AGOTADO }`;
        **un** `insert` en `schema.imagenEnvio` que contiene
        `{ imagenId: "img_1", messageId: "msg_fallido" }`; `h2.send` una vez
        (la segunda no se intenta).
    18. «076 envío: SendError en la segunda → 200 con la primera y fallidas 1»
        → `cantidad: 3`, la segunda rechaza el mismo error del caso 17 →
        `{ ok: true, enviadas: [{ imagenId: "img_1", messageId: "msg_1", pie: "Caso 1" }], fallidas: 1, restantes: 1, motivo: null }`
        (la tercera sigue en `restantes`; la segunda, anotada, no); dos
        `insert` en `imagen_envio` (`img_1` con `msg_1`, `img_2` con
        `msg_fallido`); `h2.send` dos veces (la tercera no se intenta).
    19. «076 envío: otro error en la primera se relanza» → `h2.hilo` rechaza
        `new EscrituraHiloError(409, "ai_paused", "La IA está pausada en esta conversación")`
        → la promesa se rechaza con ese mismo error; ningún `insert`.
    20. «076 envío: una persona toma el chat tras la primera → 200 con la primera»
        → `cantidad: 3`;
        `h2.hilo.mockImplementationOnce(async (_c, fn) => fn()).mockRejectedValueOnce(new EscrituraHiloError(409, "ai_paused", "La IA está pausada en esta conversación"))`
        → `{ ok: true, enviadas: [{ imagenId: "img_1", messageId: "msg_1", pie: "Caso 1" }], fallidas: 1, restantes: 2, motivo: null }`;
        un `insert` en `imagen_envio`; `h2.hilo` dos veces (la tercera no se
        intenta); `console.error` sin llamadas.
  - **Hecho cuando**: el archivo pasa con 26 casos (el `it.each` cuenta 7).
  - **Commit**: `feat(076): el envío de imágenes sobrevive a un archivo perdido y a un Meta que falla`

- [x] **T16** · Ruta `POST /api/bot/images`. *Necesita: T02, T06, T15*
  - **Archivos**: `src/app/api/bot/images/route.ts` (nuevo),
    `tests/unit/bot-images.test.ts` (nuevo), `docs/openapi.json`.
  - **Qué hacer**:
    1. La forma de `src/app/api/bot/stage/route.ts`: `requireBotKey(req)` →
       `resolveInstanceOrg()` (sin organización: 409 `no_org` «La instancia
       aún no tiene organización») → `parseBody(req, envioSchema)`.
    2. `enviarImagenesPorElCerebro({ organizationId, ...body.data })` en un
       `try`; en el `catch`,
       `const alcance = errorEscrituraHilo(err); if (alcance) return alcance; throw err;`
       (como `src/app/api/bot/messages/route.ts`).
    3. `!res.ok` → `apiError(res.status, res.code, res.message)`. Éxito →
       `Response.json({ enviadas: res.enviadas, fallidas: res.fallidas, restantes: res.restantes, motivo: res.motivo })`.
    4. Comentario de cabecera con los códigos del
       [contrato § 1.2](contracts/banco-imagenes.md#12-post-apibotimages).
    5. `docs/openapi.json`: ruta `/api/bot/images` (`post`), con la
       estructura de `/api/bot/stage`: cuerpo, respuesta 200 y las
       respuestas `401`, `404`, `409`, `422` y `502`. No puede esperar:
       `tests/unit/openapi.test.ts` falla si una ruta de `src/app/api/bot/*`
       no está documentada.
  - **Prueba primero** (`tests/unit/bot-images.test.ts`, con la forma de
    `tests/unit/bot-profile.test.ts`: `vi.mock("@/server/bot/auth")` con
    `importOriginal` cambiando solo `resolveInstanceOrg` (resuelve
    `"org_1"`, o `null` en el caso 9), `vi.stubEnv("BOT_API_KEY", KEY)` con
    una llave de 16 caracteres o más, `resetRateLimit()` en `beforeEach`;
    `vi.mock("@/server/imagenes/envio", () => ({ enviarImagenesPorElCerebro: h.enviar }))`):
    1. «076 /api/bot/images sin llave → 401».
    2. «076 /api/bot/images cantidad 4 o 0 → 422 y no se envía nada» →
       422 `invalid_body`; `h.enviar` sin llamadas.
    3. «076 /api/bot/images sin albumId → 422».
    4. «076 /api/bot/images un 409 del envío pasa tal cual» →
       `{ ok: false, status: 409, code: "limite_imagenes", message: "m" }` →
       409 con `{ error: { code: "limite_imagenes", message: "m" } }`.
    5. «076 /api/bot/images un 502 del envío pasa tal cual» →
       `meta_unavailable` con `MENSAJE_TIEMPO_AGOTADO` → 502 y ese mensaje.
    6. «076 /api/bot/images éxito → solo las cuatro claves» →
       `Object.keys(json).sort()` igual a
       `["enviadas", "fallidas", "motivo", "restantes"]`.
    7. «076 /api/bot/images cantidad 1 por defecto y sin claves de más» →
       cuerpo con `url` y `archivo` de más → `h.enviar` llamado con
       exactamente `{ organizationId: "org_1", conversationId: "cv_1", albumId: "alb_1", cantidad: 1 }`.
    8. «076 /api/bot/images si una persona tomó el chat antes de la primera → 409 ai_paused»
       → `h.enviar` rechaza `new EscrituraHiloError(409, "ai_paused", "La IA está pausada en esta conversación")`
       → 409 `ai_paused`.
    9. «076 /api/bot/images sin organización → 409 no_org».
    10. «076 el contrato documenta /api/bot/images» →
        `Object.keys(require("docs/openapi.json").paths["/api/bot/images"].post.responses)`
        contiene `"200"`, `"401"`, `"404"`, `"409"`, `"422"` y `"502"`
        (léelo con `readFileSync` y `JSON.parse`).
  - **Hecho cuando**: la prueba pasa con 10 casos,
    `pnpm test tests/unit/openapi.test.ts` pasa y
    `grep -n '@/lib/db' src/app/api/bot/images/route.ts` → nada.
  - **Commit**: `feat(076): ruta POST /api/bot/images`

- [x] **T17** [P] · Los álbumes que ve el cerebro. *Necesita: T02, T04*
  - **Archivos**: `src/server/imagenes/perfil.ts` (nuevo),
    `tests/unit/banco-imagenes-perfil.test.ts` (nuevo).
  - **Qué hacer**: [plan § 6, «`perfil.ts`»](plan.md#perfilts). Primera
    línea: `if (!herramientasEfectivas(tools).includes("imagenes")) return null;`.
    Después, **una** lectura: los álbumes activos con su número de imágenes
    (`innerJoin` con `imagen_banco`, `count`, `groupBy`), por `orden` y
    `createdAt`; `cantidad: Number(fila.cantidad)`. Sin filas → `null`. Todo
    en `try`/`catch` con `console.error("[076] no se pudieron leer los álbumes", err)`
    y `return null`. `maxPorEnvio: LIMITES_BANCO.porEnvio`.
  - **Prueba primero** (`tests/unit/banco-imagenes-perfil.test.ts`, con la
    base simulada):
    1. «076 perfil: herramienta apagada → null sin consultar» → con
       `tools: null` y `["ficha"]`, con una lectura encolada → `null` y
       `h.lecturas.length` sigue en 1.
    2. «076 perfil: álbumes activos con imágenes, en orden» →
       `["imagenes"]`, lecturas
       `[[{ id: "alb_1", nombre: "A", cuando: "c", cantidad: "4" }, { id: "alb_2", nombre: "B", cuando: null, cantidad: 1 }]]`
       → `{ maxPorEnvio: 3, albumes: [{ id: "alb_1", nombre: "A", cuando: "c", cantidad: 4 }, { id: "alb_2", nombre: "B", cuando: null, cantidad: 1 }] }`
       (exactamente esas claves).
    3. «076 perfil: sin álbumes activos con imágenes → null» → lecturas `[[]]`.
    4. «076 perfil: si la base falla → null y deja rastro» → lecturas
       `[new Error("caída")]` → `null`; `console.error` llamado con un
       texto que empieza por `[076]`.
    5. «076 perfil: sin enlaces ni rutas» → con las filas del caso 2,
       `JSON.stringify(r)` no casa con `/https?:|\/api\/|dev-media|data:/`.
  - **Hecho cuando**: la prueba pasa con 5 casos y
    `grep -c '\.where(' src/server/imagenes/perfil.ts` es igual a
    `grep -c '\.where(scoped(' src/server/imagenes/perfil.ts`.
  - **Commit**: `feat(076): los álbumes que ve el cerebro`

- [x] **T18** · El bloque en el perfil del cerebro. *Necesita: T17*
  - **Archivos**: `src/server/bot/profile.ts`, `src/app/api/bot/profile/route.ts`,
    `tests/unit/bot-profile.test.ts`.
  - **Qué hacer**:
    1. `serializeBotProfile` gana el quinto parámetro
       `imagenes: BotImagenes | null = null` y añade
       `...(imagenes ? { imagenes } : {})` al final del objeto. En el
       comentario de cabecera, un párrafo «076 — `imagenes`: …».
    2. En la ruta, tras `agendaParaPerfil`:
       `const imagenes = await imagenesParaPerfil(organizationId, profile.tools);`
       y pásalo a `serializeBotProfile`. Comentario:
       `{profile, kb, resources, llm, agenda?, imagenes?}`.
  - **Prueba primero** (`tests/unit/bot-profile.test.ts`). Arriba,
    `vi.mock("@/server/imagenes/perfil", () => ({ imagenesParaPerfil: hImg.leer }))`
    con `hImg.leer = vi.fn().mockResolvedValue(null)`: así **todas** las
    pruebas de hoy siguen igual, byte a byte.
    1. «076 serializeBotProfile sin imágenes no trae la clave» (**no
       regresión**) → `serializeBotProfile(profileRow(), [])` no tiene la
       propiedad `imagenes`.
    2. «076 serializeBotProfile con imágenes las trae tal cual» → quinto
       parámetro `{ maxPorEnvio: 3, albumes: [] }` → `out.imagenes` igual.
    3. «076 GET /api/bot/profile añade el bloque de imágenes» → con la
       preparación del caso «perfil + KB → 200 con el payload del
       serializador», `hImg.leer.mockResolvedValueOnce(bloque)` → `json.imagenes`
       igual a `bloque`; `hImg.leer` llamado con el `organizationId` y las
       `tools` del perfil.
    4. «076 GET /api/bot/profile sin bloque no trae la clave» → con `null`,
       `"imagenes" in json` es `false`.
  - **Hecho cuando**: `pnpm test tests/unit/bot-profile.test.ts` pasa, con
    los casos de antes sin cambios.
  - **Commit**: `feat(076): el perfil del cerebro trae el bloque de imágenes`

- [x] **T19** · El bloque en el contrato publicado. *Necesita: T16, T18*
  - **Archivos**: `docs/openapi.json`, `tests/unit/banco-imagenes-perfil.test.ts`.
  - **Qué hacer**: en `components.schemas.Perfil.properties`, la propiedad
    opcional `imagenes` (no en `required`): objeto con `maxPorEnvio`
    (entero) y `albumes` (arreglo de objetos con `id`, `nombre`, `cuando`
    —texto o `null`— y `cantidad`). Su `description` dice cuándo falta
    (herramienta apagada, sin álbumes activos con imágenes, o fallo de
    lectura). `src/app/api/bot/openapi.json/route.ts` sirve este mismo
    archivo: no hay otra copia.
  - **Prueba primero** (mismo archivo que T17):
    6. «076 el contrato publica Perfil.imagenes como opcional» → en
       `JSON.parse(readFileSync("docs/openapi.json", "utf8")).components.schemas.Perfil`,
       `properties.imagenes.properties` tiene `maxPorEnvio` y `albumes`;
       `properties.imagenes.properties.albumes.items.properties` tiene `id`,
       `nombre`, `cuando` y `cantidad`; `(Perfil.required ?? [])` no
       contiene `"imagenes"` (hoy `Perfil` no tiene `required`).
  - **Hecho cuando**: el archivo pasa con 6 casos y
    `pnpm test tests/unit/openapi.test.ts` pasa.
  - **Commit**: `docs(076): el perfil publicado describe el bloque de imágenes`

- [x] **Q05** · Verificar la fase 4. *Necesita: T14–T19, Q04*
  1. ```bash
     for m in "feat(076): el cerebro envía imágenes del banco, con sus guardas" \
       "feat(076): el envío de imágenes sobrevive a un archivo perdido y a un Meta que falla" \
       "feat(076): ruta POST /api/bot/images" \
       "feat(076): los álbumes que ve el cerebro" \
       "feat(076): el perfil del cerebro trae el bloque de imágenes" \
       "docs(076): el perfil publicado describe el bloque de imágenes"; do
       git log --format=%s "$(cat scratch/076-base.txt)"..HEAD | grep -qxF "$m" || echo "falta: $m"
     done
     ```
     → nada.
  2. ```bash
     for t in banco-imagenes-envio banco-imagenes-perfil bot-images bot-profile openapi; do
       pnpm test tests/unit/$t.test.ts > scratch/q05-$t.log 2>&1; echo "$t exit=$? $(grep -o 'Tests  *[0-9]* passed' scratch/q05-$t.log)"
     done
     ```
     → `exit=0` en los cinco; `banco-imagenes-envio` con 26,
     `banco-imagenes-perfil` con 6 y `bot-images` con 10.
  3. ```bash
     a=$(grep -c '\.where(' src/server/imagenes/envio.ts src/server/imagenes/perfil.ts | awk -F: '{s+=$2} END {print s}')
     b=$(grep -c '\.where(scoped(' src/server/imagenes/envio.ts src/server/imagenes/perfil.ts | awk -F: '{s+=$2} END {print s}')
     [ "$a" = "$b" ] && echo "scoped $a"
     grep -n 'readMediaFile\|storagePath\|MEDIA_DIR' src/app/api/bot/images/route.ts src/server/imagenes/perfil.ts
     grep -n 'aiGenerated: true' src/server/imagenes/envio.ts | wc -l | tr -d ' '
     ```
     → `scoped N`, nada, y `1`.
  4. `node -e 'const d=require("./docs/openapi.json"); if(!d.paths["/api/bot/images"]||!d.components.schemas.Perfil.properties.imagenes) process.exit(1); console.log("contrato ok")'`
     → `contrato ok`.
  5. Con la app parada: `pnpm typecheck && pnpm lint && pnpm build && pnpm test` → salida 0.
  6. `git status --short` → vacío.

---

## Fase 5 · La pantalla [B1–B6, E5.4, P8]

Unitarias (marcado dibujado con `renderToStaticMarkup`, como
`tests/unit/ficha-cajon-trato.test.ts`). Sin app ni base. Las cuatro tareas
van en fila. Los textos y el marcado son los de
[plan § 8](plan.md#8-pantalla) y sus [anclas](plan.md#anclas-para-el-guion-de-la-pantalla):
el guion de la pantalla (fase 6) los busca tal cual. Estilos: copia las
clases de `KbSection` en `agent-client.tsx` (tarjeta, botones, textos); los
avisos usan `text-warning-text` (no hay clases `amber` en el repo).

- [x] **T20** · Tarjeta de álbum: cabecera y diálogo. *Necesita: T01*
  - **Archivos**: `src/components/agent/album-card.tsx` (nuevo),
    `tests/unit/banco-imagenes-pantalla.test.ts` (nuevo).
  - **Qué hacer** (`"use client"`):
    1. `DialogoAlbum({ modo, album, abierto, onCerrar, onGuardado })`
       (exportado; `modo: "nuevo" | "editar"`): un `<dialog>` nativo con
       `aria-label` «Nuevo álbum» o «Editar álbum», abierto con
       `showModal()` cuando `abierto` pasa a `true` (ejemplo de `<dialog>`:
       `src/components/inbox/mover-sede.tsx`), `onClose` → `onCerrar()`.
       Dentro: `<label>` «Nombre» con un `<input maxLength={60}>`,
       `<label>` «Cuándo enviarlas» con un `<textarea maxLength={300}>` y,
       **fuera** del `<label>` (para que el nombre del campo siga siendo
       «Cuándo enviarlas»), la ayuda «El agente lo lee para decidir cuándo
       mandarlas»; botones
       «Guardar» y «Cancelar». Guardar hace `POST /api/agent/imagenes/albumes`
       (nuevo) o `PATCH /api/agent/imagenes/albumes/{id}` (editar); un
       error se muestra en `<p role="alert">` con su `message` y el diálogo
       sigue abierto; un éxito cierra y llama a `onGuardado()`. Al
       cerrarse, el foco vuelve al botón que lo abrió (guarda la referencia
       antes de abrir).
    2. `AlbumCard({ album, limites, onChanged })` (exportado), solo la
       cabecera por ahora: `<section aria-label={\`Álbum ${album.nombre}\`}>`
       con el nombre, `{n} imágenes`, el `Switch` compartido
       (`@/components/ui/switch`) con `label="Enviar"`, `checked={album.activo}`
       y `PATCH { activo }`; «Cuándo enviarlas» en gris; botones «Editar»
       (abre `DialogoAlbum` en modo editar) y «Borrar álbum»
       (`window.confirm("Se borran sus {n} imágenes. Las ya enviadas siguen en sus chats.")`
       y, si acepta, `DELETE`). Tras cada cambio, `onChanged()`.
  - **Prueba primero** (`tests/unit/banco-imagenes-pantalla.test.ts`:
    `createElement` + `renderToStaticMarkup`; una ayuda
    `album(n, extra)` que arma un `AlbumDto` «Diseño de sonrisa» con `n`
    imágenes `img_1…`, la primera con pie «Caso 1» y las demás sin pie;
    `LIMITES = { imagenesPorAlbum: 30, maxBytes: 5242880 }`):
    1. «076 AlbumCard: la región se llama como el álbum» → el HTML contiene
       `<section` y `aria-label="Álbum Diseño de sonrisa"`.
    2. «076 AlbumCard: contador, «Cuándo enviarlas» e interruptor «Enviar»»
       → con 4 imágenes y `cuando` «Cuando pregunten…»: contiene
       `4 imágenes`, el texto de `cuando`, `role="switch"`,
       `aria-label="Enviar"` y `aria-checked="true"`; con `activo: false`,
       `aria-checked="false"`.
    3. «076 AlbumCard: «Editar» y «Borrar álbum»» → los dos textos, en
       `<button`.
    4. «076 DialogoAlbum: nombre, «Cuándo enviarlas» y sus botones» →
       `modo: "nuevo"`, `abierto: false`: contiene `<dialog`,
       `aria-label="Nuevo álbum"`, `Nombre`, `maxLength="60"` o
       `maxlength="60"`, `Cuándo enviarlas`, `300`, `Guardar` y
       `Cancelar`; `modo: "editar"` → `aria-label="Editar álbum"`.
  - **Hecho cuando**: la prueba pasa con 4 casos y
    `pnpm test tests/unit/switch.test.ts` pasa (no hay otra copia del
    interruptor).
  - **Commit**: `feat(076): tarjeta de álbum con pausa, edición y borrado`

- [x] **T21** · La sección «Imágenes». *Necesita: T02, T20*
  - **Archivos**: `src/components/agent/imagenes-section.tsx` (nuevo),
    `src/components/agent/agent-client.tsx`,
    `tests/unit/banco-imagenes-pantalla.test.ts`.
  - **Qué hacer**:
    1. `ImagenesSection({ puedeEditar, herramientaEncendida })`
       (`"use client"`): sin `puedeEditar` → `return null`, **después** de
       todos los hooks (un `return` antes de un hook rompe el lint; el
       `useEffect` de carga no pide nada sin permiso). Carga
       `GET /api/agent/imagenes` al montar y tras cada `onChanged`. Dentro
       de `<section aria-label="Imágenes">`: el título «Imágenes», la línea
       «Fotos que el agente puede enviar cuando un cliente las pide.
       Agrúpalas por servicio.», el aviso (si `avisoHerramienta(…)` no es
       `null`), el botón «Nuevo álbum» (abre `DialogoAlbum` en modo nuevo),
       un `AlbumCard` por álbum y, cargado y sin álbumes, «Aún no hay
       álbumes. Crea uno por servicio: «Diseño de sonrisa», «Ortodoncia»…».
    2. Exporta `avisoHerramienta(herramientaEncendida: boolean, albumes: AlbumDto[]): string | null`:
       el texto «El agente no las enviará hasta que enciendas «Enviar
       imágenes» en las herramientas de arriba.» si la herramienta está
       apagada **y** hay alguna imagen; si no, `null`.
    3. `agent-client.tsx`: tras `<KbSection … />`, dentro de la rejilla,
       exactamente lo de [plan § 8](plan.md#8-pantalla)
       (`<div className="lg:col-span-2"><ImagenesSection puedeEditar={puedeEditarKb} herramientaEncendida={profile.tools.includes("imagenes")} /></div>`).
  - **Prueba primero** (mismo archivo):
    5. «076 ImagenesSection: sin permiso no pinta nada» →
       `renderToStaticMarkup(createElement(ImagenesSection, { puedeEditar: false, herramientaEncendida: true })) === ""`.
    6. «076 ImagenesSection: título, ayuda y «Nuevo álbum»» → con
       `puedeEditar: true`: contiene `aria-label="Imágenes"`, la línea de
       ayuda y `Nuevo álbum`.
    7. «076 avisoHerramienta: solo apagada y con alguna imagen» →
       `(false, [album(1)])` da el texto; `(true, [album(1)])`, `(false, [album(0)])`
       y `(false, [])` dan `null`.
    8. «076 agent-client monta la sección tras el conocimiento» →
       `readFileSync("src/components/agent/agent-client.tsx", "utf8")`
       contiene `herramientaEncendida={profile.tools.includes("imagenes")}`,
       y el índice de `<ImagenesSection` es mayor que el de `<KbSection`.
  - **Hecho cuando**: el archivo pasa con 8 casos.
  - **Commit**: `feat(076): sección Imágenes en la pantalla Agente`

- [x] **T22** · Subir imágenes a un álbum. *Necesita: T21*
  - **Archivos**: `src/components/agent/album-card.tsx`,
    `tests/unit/banco-imagenes-pantalla.test.ts`.
  - **Qué hacer**, en `AlbumCard`:
    1. Casilla `<label><input type="checkbox"> Tengo permiso para compartir estas imágenes con clientes</label>`,
       botón «Subir imágenes» que abre un
       `<input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only">`;
       los dos deshabilitados sin la casilla o con
       `album.imagenes.length >= limites.imagenesPorAlbum`. En ese segundo
       caso, además, un texto aparte junto al botón (un `<p>`, no dentro del
       `<button>`): «Llegaste a 30». El botón se sigue llamando «Subir
       imágenes»: el guion lo busca por ese nombre.
    2. Bajo el botón, en gris: «JPEG, PNG o WebP, hasta 5 MB. Mejor si
       pesan menos de 500 KB.».
    3. Exporta `rechazoEnNavegador(file: { type: string; size: number }, maxBytes: number): string | null`
       con la regla de `IMAGEN_ADJUNTA` (`src/lib/imagen-adjunta.ts`): tipo
       que no casa con `IMAGEN_ADJUNTA.mimes` → «Formato no admitido. Usa
       JPEG, PNG o WebP»; más de `maxBytes` → «La imagen pasa del límite de
       5 MB de WhatsApp» (los mismos textos que el servidor, T12); si no,
       `null`.
    4. Subida: por cada archivo elegido o soltado, **en serie**: si
       `rechazoEnNavegador` da un motivo, no se sube; si no,
       `fetch(\`/api/agent/imagenes/albumes/${album.id}/imagenes?autorizo=1\`, { method: "POST", headers: { "content-type": file.type || "application/octet-stream" }, body: file })`.
       Mientras, «Subiendo {i} de {n}…». Al terminar, una
       `<ul aria-label="Imágenes rechazadas">` con un `<li>` por rechazo:
       `{nombre} — {mensaje}` (el del navegador o el `message` del
       servidor), y `onChanged()`.
    5. Arrastrar: `onDragOver` (con `preventDefault`) y `onDrop` sobre la
       `<section>` (ejemplo: busca `onDrop` en `src/components/inbox/`). Sin
       la casilla, soltar muestra
       `<p role="alert">Marca primero que tienes permiso para compartirlas.</p>`
       y no sube nada.
  - **Prueba primero** (mismo archivo):
    9. «076 AlbumCard: casilla de permiso y «Subir imágenes» deshabilitado sin ella»
       → contiene `type="checkbox"`, el texto de la casilla,
       `Subir imágenes` en un `<button` con `disabled=""`, y un
       `type="file"` con `multiple=""`,
       `accept="image/jpeg,image/png,image/webp"` y `sr-only`.
    10. «076 AlbumCard: con 30 imágenes dice «Llegaste a 30»» → `album(30)`
        contiene `Llegaste a 30`; `album(29)` no.
    11. «076 AlbumCard: la ayuda de formatos» → contiene
        `JPEG, PNG o WebP, hasta 5 MB. Mejor si pesan menos de 500 KB.`
    12. «076 rechazoEnNavegador: tamaño y formato como el servidor» →
        `{ type: "image/heic", size: 10 }` → «Formato no admitido. Usa
        JPEG, PNG o WebP»; `{ type: "image/png", size: 5242881 }` → «La
        imagen pasa del límite de 5 MB de WhatsApp»;
        `{ type: "image/png", size: 100 }` → `null`.
  - **Hecho cuando**: el archivo pasa con 12 casos.
  - **Commit**: `feat(076): subir imágenes a un álbum, con permiso y sus rechazos`

- [x] **T23** · Pie, orden y borrado de cada imagen. *Necesita: T22*
  - **Archivos**: `src/components/agent/album-card.tsx`,
    `tests/unit/banco-imagenes-pantalla.test.ts`.
  - **Qué hacer**, en `AlbumCard`: `<ul aria-label="Imágenes del álbum">`
    (`grid grid-cols-2 sm:grid-cols-4 gap-3`), un `<li>` por imagen con:
    - `<img src={\`/api/agent/imagenes/${id}/archivo\`} loading="lazy" alt={pie ?? \`Imagen ${posición}\`}>`
      (`aspect-square object-cover rounded-md`);
    - `<input aria-label={\`Pie de la imagen ${posición}\`} maxLength={300}>`
      que guarda con `PATCH { pie }` al salir (`blur`) o con Enter, **solo
      si cambió**;
    - tres botones de icono con `aria-label` «Subir en el orden», «Bajar en
      el orden» y «Borrar imagen». El primero, deshabilitado en la primera
      imagen; el segundo, en la última. Borrar pide
      `window.confirm("Se borra del banco. Las ya enviadas siguen en sus chats.")`.
      Tras cada cambio, `onChanged()`.
  - **Prueba primero** (mismo archivo):
    13. «076 AlbumCard: una miniatura por imagen, desde el CRM» → `album(3)`:
        `aria-label="Imágenes del álbum"`, tres `<li`, `src="/api/agent/imagenes/img_1/archivo"`,
        `loading="lazy"`, `alt="Caso 1"` y `alt="Imagen 2"`.
    14. «076 AlbumCard: el pie se edita con su nombre» →
        `aria-label="Pie de la imagen 1"` con `value="Caso 1"`.
    15. «076 AlbumCard: botones de icono con nombre; los extremos deshabilitados»
        → con `album(3)`, los `<button` que contienen
        `aria-label="Subir en el orden"` son 3 y solo el primero tiene
        `disabled`; los de «Bajar en el orden», 3 y solo el último
        deshabilitado; «Borrar imagen», 3. (Busca cada etiqueta `<button …>`
        con una expresión regular y mira si contiene `disabled`.)
  - **Hecho cuando**: el archivo pasa con 15 casos.
  - **Commit**: `feat(076): pie, orden y borrado de cada imagen en la pantalla`

- [x] **Q06** · Verificar la fase 5. *Necesita: T20–T23*
  1. ```bash
     for m in "feat(076): tarjeta de álbum con pausa, edición y borrado" \
       "feat(076): sección Imágenes en la pantalla Agente" \
       "feat(076): subir imágenes a un álbum, con permiso y sus rechazos" \
       "feat(076): pie, orden y borrado de cada imagen en la pantalla"; do
       git log --format=%s "$(cat scratch/076-base.txt)"..HEAD | grep -qxF "$m" || echo "falta: $m"
     done
     ```
     → nada.
  2. `pnpm test tests/unit/banco-imagenes-pantalla.test.ts` → salida 0, 15
     pruebas. `pnpm test tests/unit/switch.test.ts` → salida 0.
  3. Cada ancla del plan está en el código, tal cual:
     ```bash
     for a in 'aria-label="Imágenes"' 'Álbum ${' '"Nuevo álbum"' '"Editar álbum"' 'role="alert"' 'label="Enviar"' 'Borrar álbum' \
       'Tengo permiso para compartir estas imágenes con clientes' 'Subir imágenes' 'Marca primero que tienes permiso para compartirlas.' \
       'aria-label="Imágenes rechazadas"' 'aria-label="Imágenes del álbum"' 'Pie de la imagen ${' 'Subir en el orden' 'Bajar en el orden' \
       'Borrar imagen' 'Llegaste a 30' 'Aún no hay álbumes' 'Se borran sus' 'Se borra del banco. Las ya enviadas siguen en sus chats.'; do
       grep -qF "$a" src/components/agent/album-card.tsx src/components/agent/imagenes-section.tsx src/lib/banco-imagenes.ts || echo "falta: $a"
     done
     ```
     → nada.
  4. Con la app parada: `pnpm typecheck && pnpm lint && pnpm build && pnpm test` → salida 0.
  5. `git status --short` → vacío.

---

## Fase 6 · Guiones E2E [todos]

Cada guion sigue [plan § 12](plan.md#12-guiones-e2e) **al pie de la
letra**: las etiquetas de `ok(` tal como están ahí (empiezan por el
identificador del criterio y un espacio), la preparación de § 12.1 y la
regla «Repetible». Lecciones de la 072, obligatorias:

- **Escuchas después de navegar**: un `pagina.on("request" | "response", …)`
  o un `waitForResponse` se pone después del `goto` o del `reload`, nunca
  antes.
- **Esperar condiciones, no tiempos**: `until(…)`, `waitFor`,
  `waitForResponse`. Un `sleep` solo donde se comprueba que algo **no**
  pasa (el plan lo dice en cada caso).
- **Nada de compilación dentro de una medición**: antes de medir el tiempo
  de una ruta, llámala una vez sin medir (en N2.3 ya está hecho por el
  orden de las secciones).
- **Dos veces seguidas sobre la misma base** deben salir en verde.

Cada tarea de guion: `node --check scripts/<guion>.mjs` → salida 0. Si el
puerto está libre, puedes correr el guion con el entorno de Q01 (pasos 6, 8
y 9) antes del commit; la verificación oficial es de su `Q`.

- [x] **T24** · Guion por API: preparación y el banco. *Necesita: Q04, Q05*
  - **Archivos**: `scripts/e2e-banco-imagenes.mjs` (nuevo),
    `tests/e2e/us-banco-imagenes.md` (nuevo).
  - **Qué hacer**: el comentario de cabecera (qué prueba, cómo se corre:
    `node --env-file=.env.e2e-076 scripts/e2e-banco-imagenes.mjs`, qué
    necesita), lo común de [§ 12.1](plan.md#121-lo-común), el contexto y
    los datos de [§ 12.2](plan.md#122-scriptse2e-banco-imagenesmjs-b-e-n-r),
    el `try`/`catch`/`finally` y la sección **1 · El banco por API**
    completa. Deja después, dentro del `try`, los comentarios
    `// 2 · El perfil y la herramienta (T25)`, `// 3 · El envío (T25)`,
    `// 4 · Las guardas (T26)`, `// 5 · Cuando algo falla (T26)` y
    `// 6 · Otra organización (T26)`. El `.md` con la forma de
    `tests/e2e/us-meta-lenta.md` y la línea de la sección 1. **No toques
    `package.json`** (va en T31).
  - **Commit**: `test(076): guion E2E del banco de imágenes por API`

- [x] **T25** · Guion por API: el perfil y el envío. *Necesita: T24*
  - **Archivos**: `scripts/e2e-banco-imagenes.mjs`, `tests/e2e/us-banco-imagenes.md`.
  - **Qué hacer**: las secciones **2** y **3** de § 12.2 en el sitio de sus
    comentarios, y sus líneas en el `.md`.
  - **Commit**: `test(076): el guion prueba el perfil del cerebro y el envío`

- [x] **T26** · Guion por API: guardas, fallos y otra organización. *Necesita: T25*
  - **Archivos**: `scripts/e2e-banco-imagenes.mjs`, `tests/e2e/us-banco-imagenes.md`.
  - **Qué hacer**: las secciones **4**, **5** y **6** de § 12.2, y sus
    líneas en el `.md`. En el `finally`, además: `colgar([])`, el
    `DELETE FROM organization WHERE id LIKE 'org_e2e076_%'` y, si quedó
    cambiada, la conversación de Fede devuelta a `whatsapp` y la de Eva a
    `is_test = false`.
  - **Commit**: `test(076): el guion prueba las guardas, los fallos y otra organización`

- [x] **Q07** · El guion por API en vivo. *Necesita: T24, T25, T26*
  1. App parada. Base nueva (Q01, paso 6). Arranca la app (Q01, paso 8).
  2. ```bash
     for n in 1 2; do
       node --env-file=.env.e2e-076 scripts/e2e-banco-imagenes.mjs > scratch/q07-api-$n.log 2>&1; echo "corrida $n exit=$?"
       grep -c "  FAIL" scratch/q07-api-$n.log; tail -1 scratch/q07-api-$n.log
     done
     ```
     → en las dos corridas, `exit=0`, `0` y `89/89 comprobaciones OK`: las 5
     de la preparación de § 12.1 y las 84 de § 12.2 (la de «el guion corre
     sin excepciones» solo aparece si algo lanza). Otro número es rojo: falta
     o sobra una comprobación del plan. La segunda corrida es sobre la
     base que dejó la primera: así se comprueba que el guion es repetible.
  3. ```bash
     for c in B1.1 B1.2 B1.3 B2.3 B2.4 B2.6 B3.1 B3.2 B4.1 B4.2 B5.1 B5.2 B6.1 B6.2 B6.3 \
       E1.1 E1.2 E2.1 E2.2 E2.3 E3.1 E3.2 E4.1 E4.2 E5.1 E5.2 E5.3 E6.1 E6.2 E6.3 E6.4 \
       N1.1 N1.2 N2.1 N2.2 N2.3 N2.4 R2.1 R2.2 R3.1 R3.2 R5.1 R6.1; do
       grep -q "  OK  $c " scratch/q07-api-2.log || echo "falta $c"
     done
     grep -c "\[076\] falta el archivo" scratch/app-076.log
     ```
     → el bucle no imprime nada, y el conteo es `2` (uno por corrida).
  4. ```bash
     node --env-file=.env.e2e-076 --input-type=module -e '
     import postgres from "postgres";
     const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
     const [o] = await sql`SELECT count(*)::int AS n FROM organization`;
     const [a] = await sql`SELECT count(*)::int AS n FROM album_imagenes WHERE id LIKE ${"alb_e2e076_%"}`;
     const [t] = await sql`SELECT count(*)::int AS n FROM conversation WHERE is_test OR channel <> ${"whatsapp"}`;
     console.log("organizaciones", o.n, "ajenos", a.n, "cambiadas", t.n); await sql.end();'
     ```
     → `organizaciones 1 ajenos 0 cambiadas 0` (el guion limpió lo suyo).
  5. Para la app (Q01, paso 9). `git status --short` → vacío.

- [x] **T27** · Guion de la pantalla: preparación y álbumes. *Necesita: Q06, T24*
  - **Archivos**: `scripts/e2e-banco-imagenes-pantalla.mjs` (nuevo),
    `tests/e2e/us-banco-imagenes-pantalla.md` (nuevo).
  - **Qué hacer**: cabecera, lo común de § 12.1 (copiado del guion de T24),
    el navegador, `datos`/`soltar` y las ayudas de
    [§ 12.3](plan.md#123-scriptse2e-banco-imagenes-pantallamjs-b-e4-e54-p7-p8),
    la preparación, y la sección **1 · Álbumes**. Comentarios en su sitio
    para las secciones 2 (T28), 3 (T29) y 4 (T30). En el `finally`, también
    `browser.close()`. El `.md`, como en T24.
  - **Commit**: `test(076): guion E2E de la pantalla de imágenes`

- [x] **T28** · Guion de la pantalla: la subida. *Necesita: T27*
  - **Archivos**: `scripts/e2e-banco-imagenes-pantalla.mjs`,
    `tests/e2e/us-banco-imagenes-pantalla.md`.
  - **Qué hacer**: la sección **2 · Subida** de § 12.3. El escucha de
    peticiones (`posts`) se pone **después** de `pagina.reload()` y de ver
    el álbum, como dice el plan. El único `sleep` es el del paso 2.
  - **Commit**: `test(076): el guion de la pantalla prueba la subida`

- [x] **T29** · Guion de la pantalla: pie, orden, borrado y la herramienta. *Necesita: T28*
  - **Archivos**: `scripts/e2e-banco-imagenes-pantalla.mjs`,
    `tests/e2e/us-banco-imagenes-pantalla.md`.
  - **Qué hacer**: la sección **3** de § 12.3. El escucha de `PATCH`
    (`patches`), después de la recarga. El único `sleep` es el del paso 2.
  - **Commit**: `test(076): el guion de la pantalla prueba pie, orden, borrado y la herramienta`

- [x] **T30** · Guion de la pantalla: el hilo. *Necesita: T29*
  - **Archivos**: `scripts/e2e-banco-imagenes-pantalla.mjs`,
    `tests/e2e/us-banco-imagenes-pantalla.md`.
  - **Qué hacer**: la sección **4** de § 12.3.
  - **Commit**: `test(076): el guion de la pantalla prueba el hilo`

- [x] **Q08** · El guion de la pantalla en vivo. *Necesita: T27–T30, Q07*
  1. App parada. Base nueva (Q01, paso 6). Arranca la app (Q01, paso 8).
     Exporta `PLAYWRIGHT_CHROMIUM_EXECUTABLE` (Q01, paso 10).
  2. ```bash
     for n in 1 2; do
       node --env-file=.env.e2e-076 scripts/e2e-banco-imagenes-pantalla.mjs > scratch/q08-pantalla-$n.log 2>&1; echo "corrida $n exit=$?"
       grep -c "  FAIL" scratch/q08-pantalla-$n.log; tail -1 scratch/q08-pantalla-$n.log
     done
     ```
     → en las dos, `exit=0`, `0` y `40/40 comprobaciones OK`: las 5 de la
     preparación de § 12.1 y las 35 de § 12.3. Otro número es rojo.
  3. ```bash
     for c in B1.1 B1.2 B2.1 B2.2 B2.4 B2.5 B2.6 B3.1 B4.1 B5.1 B6.1 B6.2 B6.3 \
       E4.1 E5.4 P7.1 P7.2 P8.1 P8.2 P8.4 P8.5 P8.6 P8.7; do
       grep -q "  OK  $c " scratch/q08-pantalla-2.log || echo "falta $c"
     done
     grep -cE "await sleep\([0-9]{4,}\)" scripts/e2e-banco-imagenes-pantalla.mjs
     grep -cE "await sleep\([0-9]{4,}\)" scripts/e2e-banco-imagenes.mjs
     ```
     → el bucle no imprime nada; los conteos son `2` y `0`: las únicas
     esperas fijas de un segundo o más son las de B3.1 y B4.1, donde se
     comprueba que algo **no** pasa (las de 250–300 ms de `until`,
     `asumir` y `devolverALaIA` son reintentos).
  4. El orden de las escuchas: para cada `pagina.on(` del guion, la línea
     anterior más cercana con `goto(` o `reload(` está antes que él:
     ```bash
     awk '/pagina\.(goto|reload)\(/{nav=NR} /pagina\.on\(/{ if (!nav) print "escucha antes de navegar, línea " NR }' scripts/e2e-banco-imagenes-pantalla.mjs
     ```
     → nada.
  5. Para la app. `git status --short` → vacío.

---

## Fase 7 · Cierre

- [x] **T31** [P] · Comandos y changelog. *Necesita: Q07, Q08*
  - **Archivos**: `package.json`, `CHANGELOG.md`.
  - **Qué hacer**:
    1. `package.json`, debajo de `"test:e2e:panel-contacto"`:
       `"test:e2e:banco-imagenes": "node --env-file=.env scripts/e2e-banco-imagenes.mjs",`
       y `"test:e2e:banco-imagenes-pantalla": "node --env-file=.env scripts/e2e-banco-imagenes-pantalla.mjs",`.
    2. `CHANGELOG.md`, en «## Sin publicar», una entrada con la forma de
       las vecinas: el banco de imágenes en Agente → Imágenes, la
       herramienta «Enviar imágenes» y `POST /api/bot/images`.
  - **Prueba**:
    `node -e 'const s=require("./package.json").scripts; if(!s["test:e2e:banco-imagenes"]||!s["test:e2e:banco-imagenes-pantalla"]) process.exit(1); console.log("ok")'`
    → `ok`.
  - **Commit**: `docs(076): changelog y comandos de los guiones`

- [x] **T32** [P] · Los mapas del código. *Necesita: Q07, Q08*
  - **Archivos**: `AGENTS.md`, `CLAUDE.md`, `README.md`.
  - **Qué hacer**:
    1. `AGENTS.md` y `CLAUDE.md`, tabla «Mapa del código»: una fila «El
       banco de imágenes que el agente envía» → `src/server/imagenes/`
       (banco, envío, perfil) · `src/lib/banco-imagenes.ts` · pantalla en
       `src/components/agent/imagenes-section.tsx` · spec
       `specs/076-banco-de-imagenes/spec.md`.
    2. La fila `POST /api/bot/images` en las tablas que enumeran
       `/api/bot/*` en `AGENTS.md` y `README.md` (búscalas con
       `grep -n "api/bot/stage" AGENTS.md README.md`). No toques
       `docs/bitacora-2.0.md` ni `docs/migrar-a-2.0.md`: son historia.
  - **Prueba**: `grep -c "api/bot/images" AGENTS.md README.md` → al menos
    `1` en cada uno; `grep -c "src/server/imagenes/" AGENTS.md CLAUDE.md` →
    al menos `1` en cada uno.
  - **Commit**: `docs(076): el banco de imágenes en los mapas del código y la tabla del cerebro`

- [x] **Q09** · Verificación final. *Necesita: T31, T32*
  1. Los 32 commits de T01–T32 están en la rama, y todos los commits desde
     el inicio de la rama son de la 076:
     ```bash
     B=$(cat scratch/076-base.txt)
     for m in "feat(076): límites y reglas puras del banco de imágenes" \
       "feat(076): herramienta «Enviar imágenes» en el catálogo del agente" \
       "feat(076): un adjunto puede salir como mensaje de la IA" \
       "feat(076): tablas del banco de imágenes en el esquema" \
       "feat(076): migración del banco de imágenes" \
       "feat(076): validación de álbumes, imágenes y envíos" \
       "feat(076): álbumes del banco en el servidor" \
       "feat(076): subir, leer y borrar imágenes del banco" \
       "feat(076): pie y orden de cada imagen" \
       "feat(076): rutas para listar y crear álbumes" \
       "feat(076): rutas para editar y borrar un álbum" \
       "feat(076): ruta para subir una imagen a un álbum" \
       "feat(076): rutas para editar, borrar y ver una imagen" \
       "feat(076): el cerebro envía imágenes del banco, con sus guardas" \
       "feat(076): el envío de imágenes sobrevive a un archivo perdido y a un Meta que falla" \
       "feat(076): ruta POST /api/bot/images" \
       "feat(076): los álbumes que ve el cerebro" \
       "feat(076): el perfil del cerebro trae el bloque de imágenes" \
       "docs(076): el perfil publicado describe el bloque de imágenes" \
       "feat(076): tarjeta de álbum con pausa, edición y borrado" \
       "feat(076): sección Imágenes en la pantalla Agente" \
       "feat(076): subir imágenes a un álbum, con permiso y sus rechazos" \
       "feat(076): pie, orden y borrado de cada imagen en la pantalla" \
       "test(076): guion E2E del banco de imágenes por API" \
       "test(076): el guion prueba el perfil del cerebro y el envío" \
       "test(076): el guion prueba las guardas, los fallos y otra organización" \
       "test(076): guion E2E de la pantalla de imágenes" \
       "test(076): el guion de la pantalla prueba la subida" \
       "test(076): el guion de la pantalla prueba pie, orden, borrado y la herramienta" \
       "test(076): el guion de la pantalla prueba el hilo" \
       "docs(076): changelog y comandos de los guiones" \
       "docs(076): el banco de imágenes en los mapas del código y la tabla del cerebro"; do
       git log --format=%s "$B"..HEAD | grep -qxF "$m" || echo "falta: $m"
     done
     git log --format=%s "$B"..HEAD | grep -vE '^(feat|fix|test|docs)\(076\): |^test\(e2e\): |^test: sube a 20 s el tiempo límite de las unitarias$|^Merge branch .072-robustez-post-070. into 076-banco-de-imagenes$'
     ```
     → no imprime nada. (Además de los de la 076, la rama trae, a propósito:
     los cuatro `test(e2e): …` que pusieron al día los guiones viejos, unidos
     desde `072-robustez-post-070`; el commit de esa unión; y el que sube el
     tiempo límite de las unitarias.)
  2. App parada. `pnpm typecheck && pnpm lint && pnpm build && pnpm test` →
     salida 0; `192 passed` en archivos (180 + 12 nuevos) y ningún
     `skipped`.
  3. Base nueva (Q01, paso 6); arranca la app (Q01, paso 8); exporta
     `PLAYWRIGHT_CHROMIUM_EXECUTABLE` y `PLAYWRIGHT_BROWSERS_PATH` (con el
     enlace de Q01, paso 10). Los dos guiones de la 076, dos veces,
     y las regresiones, **sobre la misma base**:
     ```bash
     n=0
     for g in banco-imagenes banco-imagenes-pantalla banco-imagenes banco-imagenes-pantalla imagenes arrastrar-imagen etapa meta-lenta; do
       n=$((n+1)); node --env-file=.env.e2e-076 scripts/e2e-$g.mjs > scratch/q09-$n-$g.log 2>&1; echo "$n $g exit=$? $(tail -1 scratch/q09-$n-$g.log)"
     done
     grep -l "  FAIL" scratch/q09-*.log
     ```
     → ocho `exit=0`; las regresiones dicen `46/46` (`imagenes`), `32/32`
     (`arrastrar-imagen`), `31/31` (`etapa`) y `15/15` (`meta-lenta`); el
     `grep` no imprime nada. (En Q01 `imagenes` y `arrastrar-imagen` se caían
     por estar desactualizados; se repararon el 20 de diciembre en la rama de
     la 072 y esta rama ya los trae.) Manda el `exit`:
     `e2e-arrastrar-imagen` marca sus fallos con `✗`, no con `FAIL`.
  4. Para la app. Base nueva con `E=.env.e2e-076-kb`; arranca la app con
     ese archivo; `node --env-file=.env.e2e-076-kb scripts/e2e-kb-editar.mjs > scratch/q09-kb.log 2>&1; echo "exit=$?"; tail -1 scratch/q09-kb.log`
     → `exit=0` y el mismo `N/N` que en Q01, paso 11. Para la app.
  5. **Trazabilidad**: cada etiqueta E2E de la tabla existe y pasó, y cada
     caso unitario de la tabla existe.
     ```bash
     for c in B1.1 B1.2 B1.3 B2.3 B2.4 B2.6 B3.1 B3.2 B4.1 B4.2 B5.1 B5.2 B6.1 B6.2 B6.3 E1.1 E1.2 E2.1 E2.2 E2.3 E3.1 E3.2 E4.1 E4.2 E5.1 E5.2 E5.3 E6.1 E6.2 E6.3 E6.4 N1.1 N1.2 N2.1 N2.2 N2.3 N2.4 R2.1 R2.2 R3.1 R3.2 R5.1 R6.1; do
       grep -q "  OK  $c " scratch/q09-3-banco-imagenes.log || echo "falta api $c"; done
     for c in B1.1 B1.2 B2.1 B2.2 B2.4 B2.5 B2.6 B3.1 B4.1 B5.1 B6.1 B6.2 B6.3 E4.1 E5.4 P7.1 P7.2 P8.1 P8.2 P8.4 P8.5 P8.6 P8.7; do
       grep -q "  OK  $c " scratch/q09-4-banco-imagenes-pantalla.log || echo "falta pantalla $c"; done
     node -e '
     const fs = require("fs");
     const t = fs.readFileSync("specs/076-banco-de-imagenes/tasks.md", "utf8");
     const tabla = t.slice(t.indexOf("## Trazabilidad"), t.indexOf("## Lo que no cubre"));
     const src = fs.readdirSync("tests/unit").filter((f) => f.endsWith(".test.ts")).map((f) => fs.readFileSync("tests/unit/" + f, "utf8")).join("\n");
     const casos = new Set(); let i = 0;
     while ((i = tabla.indexOf("«076 ", i)) !== -1) { let d = 0, j = i; for (; j < tabla.length; j++) { if (tabla[j] === "«") d++; else if (tabla[j] === "»" && --d === 0) break; } casos.add(tabla.slice(i + 1, j)); i = j; }
     for (const c of casos) if (!src.includes(c)) console.log("falta «" + c + "»");
     console.log(casos.size, "casos de la tabla");'
     ```
     → los dos bucles no imprimen nada, y el último comando solo imprime
     `100 casos de la tabla` (cada nombre se busca tal cual, con sus «»
     interiores, en `tests/unit`).
  6. Lectura del diff completo, con comandos:
     ```bash
     B=$(cat scratch/076-base.txt)
     git diff "$B"..HEAD --stat | tail -1
     git diff "$B"..HEAD -- src | grep -E '^\+.*console\.log' 
     git diff "$B"..HEAD --name-only | grep -vE '^(src/|tests/|scripts/e2e-banco-imagenes|scripts/e2e-(imagenes|arrastrar-imagen|selftest|bajas)\.mjs|vitest\.config\.ts|drizzle/|docs/openapi\.json|package\.json|CHANGELOG\.md|AGENTS\.md|CLAUDE\.md|README\.md|specs/076-banco-de-imagenes/|specs/README\.md)'
     git diff "$B"..HEAD --name-only | grep -E '^src/lib/env\.ts|\.env'
     ```
     → el resumen, y los otros tres no imprimen nada (sin `console.log`
     nuevos, ningún archivo fuera de lo previsto, ni `env.ts` ni `.env*`).
  7. `git status --short` → vacío.

- [x] **T33** · Casillas y estado. *Necesita: Q09*
  - **Archivos**: `specs/076-banco-de-imagenes/tasks.md`,
    `specs/076-banco-de-imagenes/spec.md`, `specs/README.md`.
  - **Qué hacer**: marca `[x]` en T01–T32 y Q01–Q09; en la nota de estado
    de arriba, «construido y verificado» con los números reales de Q09
    (archivos y pruebas unitarias, `N/N` de cada guion) y lo que se haya
    corregido fuera de las tareas. `spec.md`: **Estado** → implementada,
    falta O01–O04. `specs/README.md`: la fila de la 076 con la forma de
    las vecinas.
  - **Commit**: `docs(076): banco de imágenes construido y verificado, casillas marcadas`

---

## Fase 8 · Salida a Oral 10

**Las hace el dueño, o el agente `deploy-ops` con su aprobación escrita en
cada paso. Ningún agente hace `push`, une ramas ni despliega por su cuenta.**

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

- [x] **O01** · Unir la rama, con un solo número de migración. *Necesita: T33 y la aprobación escrita del dueño.*
  1. `076-banco-de-imagenes` contiene la 072, que aún no está en
     `codex/coolify-deploy`. El dueño decide: unir antes la 072 (su O01) o
     llevarla junto con la 076.
  2. Si `codex/coolify-deploy` ya tiene una migración con el mismo número
     (la de la 075), en la 076: borra `drizzle/00NN_banco_de_imagenes.sql`
     y **su** entrada y su instantánea en `drizzle/meta/`, trae la rama
     destino y vuelve a generar (T05). Conflictos previstos con la 075:
     `src/lib/db/schema.ts`, `src/lib/db/ids.ts`, `docs/openapi.json` y
     `tests/unit/roles-como-datos.test.ts`.
  3. Tras unir: Q03 y Q09 otra vez, en verde.
  4. El dueño sube la rama a los remotos que usa para Oral 10.

- [x] **O02** [P] · El encargo de Nea. *Necesita: la aprobación del dueño.*
  1. Es **el mismo encargo** que la O02 de la 075: un agente en el proyecto
     Nea (`sramzz/nea-agent`) recibe [075/nea.md](../075-agenda-por-profesional/nea.md)
     y [nea.md](nea.md) y publica **una** imagen con los dos cambios. Nea no
     se edita desde este repositorio. Trabaja contra el contrato escrito:
     puede empezar el primer día.
  2. Informa con: PR, etiqueta de la imagen, qué probó y qué no.

- [x] **O03** · Desplegar y comprobar sin manos. *Necesita: O01 y la aprobación escrita del dueño.*
  1. Con `deploy-ops`: copia de seguridad de la base de Oral 10;
     despliegue manual en Coolify.
  2. Sin manos, con `deploy-ops`:
     - `GET https://<dominio de Oral 10>/api/health` → 200.
     - En los registros del contenedor desde el arranque: la migración
       aplicada, y ni `TypeError` ni `Unhandled`.
     - Solo lectura en la base de Oral 10:
       `SELECT count(*) FROM information_schema.tables WHERE table_name IN ('album_imagenes','imagen_banco','imagen_envio')`
       → `3`; `SELECT tools FROM agent_profile` → no contiene `imagenes`
       (nada cambió para los pacientes; ojo: «Cargar el rol» en Agente la
       encendería); y `SELECT datcollate, lower('DISEÑO') FROM pg_database WHERE datname = current_database()`
       para el pendiente 4 del plan (anótalo para el dueño).
     - Con la llave del cerebro de Oral 10: `GET /api/bot/profile` no trae
       `imagenes`.
  3. Si algo falla: `deploy-ops` vuelve a la imagen anterior y avisa.
  - **Hecho en parte (2026-12-22)**, junto con la 075 (su O03): respaldos
    19:17 UTC, despliegue de `ccf9bc8`, `/api/health` 200. Con sesión de
    dueño: `GET /api/agent/imagenes` → 200 con `albumes: []` (las tablas de
    la 0048 existen) y las herramientas del agente sin `imagenes`. **Sin
    comprobar** (el token de Coolify no lee logs ni la base, y la llave del
    cerebro no sale del servidor): los registros del arranque, el locale
    (pendiente 4 del plan) y `GET /api/bot/profile`.
  - **Registros del arranque (los pegó el dueño, 25 de diciembre)**, del
    contenedor de `dd7f6a2`: `[migrate] migraciones aplicadas`, `Ready`,
    `[boot] despacho al cerebro activo → nea:8000`, `[boot] recordatorios de
    cita: un barrido cada 5 minutos` y limpiezas de `[webhooks]`; ni
    `TypeError`, ni `Unhandled`, ni `075:`. Ese arranque ya no tenía
    migraciones por aplicar: el de `ccf9bc8`, que aplicó la 0047 y la 0048,
    no se vio (sus efectos sí: ver la O01 y la O03 de la 075). Sigue sin
    mirar el locale (solo decide si «DISEÑO» y «Diseño» cuentan como el mismo
    nombre de álbum); `GET /api/bot/profile` lo cubre la prueba por WhatsApp.
  - **Locale (lo corrió el dueño, 25 de diciembre)**: `en_US.utf8` y
    `lower('DISEÑO')` → `diseño`. En Oral 10 «DISEÑO DE SONRISA» y «Diseño de
    sonrisa» **sí** cuentan como el mismo nombre de álbum (pendiente 4 del
    plan, cerrado). Y el cerebro recibe los álbumes: ver la O04, paso 1.

- [ ] **O04** · Fotos reales y prueba por WhatsApp. *Necesita: O03, O02.* **Solo el dueño.**
  Lo que **da la clínica**: las fotos por servicio (JPEG o PNG; las de
  iPhone en HEIC hay que exportarlas a JPEG), el pie de cada una, y la
  confirmación de que tiene permiso de los pacientes que aparecen.
  1. Con la imagen de Nea desplegada (cambio de etiqueta en
     `integraciones/nea/Dockerfile`, un commit propio): en Agente →
     Imágenes, un álbum «Prueba» con dos imágenes de ejemplo (no de
     pacientes); enciende «Enviar imágenes»; por WhatsApp real **desde un
     número propio**, pide fotos → llegan las dos con su pie. Apaga la
     herramienta y borra «Prueba».
  2. La clínica sube sus fotos reales, con su «Cuándo enviarlas» y sus
     pies, y marca el permiso. Enciende «Enviar imágenes».
  3. Por WhatsApp, desde un número propio: «¿tienen fotos del diseño de
     sonrisa?» → 1 a 3 imágenes con su pie; pide más → otras; pide fotos
     de algo sin álbum → el agente lo dice con texto. En la bandeja, las
     imágenes están en el hilo, marcadas como de la IA. Revisa también
     cómo se ve la pantalla en claro, oscuro y en el teléfono (lo que
     ninguna prueba juzga).
  4. **Vuelta atrás**: apagar la herramienta. No hace falta redesplegar.
  - **Paso 1, preparado (2026-12-22)**: álbum «Prueba (borrar antes de salir
    en vivo)» con dos imágenes rotuladas «Imagen de prueba 1/2» (hechas para
    esto, sin personas), cada una con su pie; una se leyó de vuelta del
    almacenamiento (PNG, 23 496 bytes). «Enviar imágenes» encendida. **Falta
    pedir las fotos por WhatsApp (el dueño), y después apagar y borrar «Prueba».**
  - **Paso 1, probado (25 de diciembre de 2026)**: el dueño pidió fotos desde
    su número → llegaron las dos imágenes, cada una con su pie, y un texto
    del agente; en el hilo figuran como de la IA, leídas y sin error. **Sigue
    encendida «Enviar imágenes» y sigue el álbum «Prueba»**: se apagan y se
    borran al cargar las fotos reales (paso 2).
  5. Una semana después: cuánto creció `MEDIA_DIR` y si recepción ve fotos
     enviadas cuando no tocaba.

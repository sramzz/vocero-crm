# 076 — Tareas

Spec: [spec.md](spec.md) · Plan: [plan.md](plan.md) ·
Contrato: [contracts/banco-imagenes.md](contracts/banco-imagenes.md) ·
Entorno: [quickstart.md](quickstart.md)

## Cómo leer esta lista

- **T·· = desarrollo**, **Q·· = verificación independiente**,
  **O·· = operación** (Coolify, la clínica, el proyecto Nea).
- Cada `T` tiene una `Q` que la cubre. Quien hace una `T` nunca marca su `Q`.
- **[P]**: se puede hacer en paralelo con las demás [P] de la misma fase.
- **Entre corchetes**, la historia de la [spec](spec.md) a la que sirve.
- **«Necesita»**: tareas que deben estar hechas (y su `Q` en verde) antes.
- **Tamaño**: un bloque de 2 a 4 horas. Si crece, se parte antes de seguir.
- **Antes de la primera tarea**: crea la rama `076-banco-de-imagenes` desde
  `codex/coolify-deploy` (`git switch -c 076-banco-de-imagenes codex/coolify-deploy`).
  Trae a esa rama la carpeta `specs/076-banco-de-imagenes/`.
- **Ritual de cada `T`**: rama desde `076-banco-de-imagenes` → código y
  prueba unitaria → `pnpm typecheck && pnpm lint && pnpm test` → PR a
  `076-banco-de-imagenes` con: tarea, qué cambió, cómo se probó y la salida de
  la prueba.
- **Ritual de cada `Q`**: sesión limpia → seguir los pasos al pie de la letra
  → pegar la evidencia en el PR (comandos, salida con el código HTTP,
  capturas) → aprobar, o devolver con lo observado.

### Reglas que valen para todas las tareas

1. **No inventes firmas.** Los nombres de funciones, tipos, rutas y códigos de
   error están en [plan.md](plan.md) y en el
   [contrato](contracts/banco-imagenes.md). Si una tarea dice «firma en
   plan § 6», cópiala de ahí.
2. **Toda consulta pasa por `scoped()`** (`src/lib/db/tenant.ts`), con
   `organizationId`.
3. **Las pruebas unitarias no usan Postgres.** Simulan módulos con `vi.mock`.
   Para solo lecturas sirve el patrón de `tests/unit/bot-etapa.test.ts`
   (una cola de resultados que `getDb()` va entregando), pero su simulación
   solo encadena `select/from/where/limit/orderBy`. Si tu código hace
   `insert`, `update`, `delete`, `innerJoin`, `groupBy` o `transaction`,
   copia la simulación más completa de
   `tests/unit/responder-citando.test.ts` (líneas 86–140) y añádele lo que
   falte. Para una ruta: `tests/unit/bot-availability-date.test.ts`
   (importa la ruta dentro de `beforeAll(…, 60_000)`). Los módulos se
   simulan por su ruta con alias: `vi.mock("@/server/imagenes/banco")`, no
   `"./banco"`.
4. **Esta feature no tiene bandera de despliegue.** No añadas variables de
   entorno ni toques `src/lib/env.ts`.
5. **El archivo nunca viaja al cerebro.** Ninguna respuesta de `/api/bot/*`
   lleva bytes, rutas del disco ni enlaces al binario.
6. **El tipo de una imagen sale de sus bytes** (`sniffImagenMime`), nunca del
   `content-type` que declare el cliente.
7. **Textos en pantalla**: en español, de «tú».
8. **Nombres de pruebas**: los de [plan § 9](plan.md#9-pruebas).
9. **Firmas que ya existen y engañan** (compruébalas al usarlas):
   - `saveMediaFile(organizationId, assetId, data, contentType?)`,
     `readMediaFile(organizationId, assetId)` y
     `deleteMediaFile(organizationId, assetId)` están en
     `src/server/whatsapp/media.ts`. El segundo parámetro es la llave del
     archivo: aquí, el `id` de la imagen del banco. `readMediaFile` **lanza**
     si el archivo no está.
   - `sendMediaMessage` (`src/server/inbox/send.ts`) guarda una **copia** del
     archivo en un `media_asset` nuevo por cada envío. No le pases el `id` de
     la imagen del banco: pásale los bytes.
   - `escribirEnHilo(contexto, fn)` (`src/server/inbox/escritura-hilo.ts`):
     úsalo exactamente como `src/app/api/bot/messages/route.ts`.
   - `herramientasEfectivas(null)` devuelve las herramientas **no** optativas:
     `imagenes` no está entre ellas.
   - `guardarRespuestaDePrueba` (`src/server/lab/sandbox.ts`) solo guarda
     texto.

### Hitos

| Hito | Qué queda funcionando | Al cerrar |
|---|---|---|
| H1 | El banco por API: álbumes, subida segura, archivo | Q03 |
| H2 | La pantalla Agente → Imágenes | Q04 |
| H3 | El agente envía imágenes con todas sus guardas | Q06 |
| H4 | Guion E2E verde y documentación | Q07 |
| H5 | Oral 10 envía fotos por WhatsApp | O04 |

### Datos de prueba

Los de [quickstart.md § 2](quickstart.md#2-datos-de-prueba-los-mismos-para-todos).
Base local `vocero_076_e2e`, app en `http://localhost:3260`.

---

## Fase 0 · Preparación (en paralelo)

- [ ] **T01** [P] · Tipos, límites y reglas puras. *Necesita: —*
  - **Qué hacer**: crea `src/lib/banco-imagenes.ts` con **todo** lo de
    [plan § 5](plan.md#5-srclibbanco-imagenests), con esos nombres y firmas.
    El archivo no importa nada del servidor (ni `@/lib/db`, ni `node:*`).
    1. `LIMITES_BANCO`, `MIMES_BANCO`, `MimeBanco`, `ImagenDto`, `AlbumDto`.
    2. `sniffImagenMime(bytes)`: compara los primeros bytes.
       JPEG: `bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff`.
       PNG: los 8 primeros son `0x89 0x50 0x4e 0x47 0x0d 0x0a 0x1a 0x0a`.
       WebP: los bytes 0–3 son `R I F F` y los 8–11 son `W E B P`.
       Con menos de 12 bytes → `null` (por eso, en las pruebas, rellena cada cabecera con ceros hasta 12 bytes). Mira `sniffFaviconMime` en
       `src/lib/favicon.ts` como ejemplo de estilo.
    3. `elegirImagenes`, `textoDePrueba` y `extensionDe`, según los
       comentarios del plan.
  - **Prueba**: `tests/unit/banco-imagenes-lib.test.ts`.
    - `sniffImagenMime`: un PNG real (el base64 del
      [quickstart § 2](quickstart.md#2-datos-de-prueba-los-mismos-para-todos)),
      una cabecera JPEG y una WebP rellenadas hasta 12 bytes, un HTML → `null`,
      un GIF (`GIF89a…`) → `null`, y un arreglo de 3 bytes → `null`.
    - `elegirImagenes` con 4 imágenes `a,b,c,d`: nada enviado y `cantidad: 2`
      → `["a","b"]`, `restantes: 2`, `motivo: null`; con `a,b` enviadas y
      `cantidad: 3` → `["c","d"]`, `restantes: 0`; con las cuatro enviadas →
      `[]`, `restantes: 0`, `motivo: "sin_nuevas"`; álbum vacío → `[]` y
      `"sin_nuevas"`.
    - `textoDePrueba("Diseño de sonrisa", "Caso 1")` →
      `🖼 Imagen del álbum «Diseño de sonrisa»: Caso 1`; con `null` → sin los
      dos puntos.
    - `LIMITES_BANCO.maxBytes` es igual a `MEDIA_LIMITS.image.maxBytes`
      (impórtalo de `@/server/whatsapp/media` solo en la prueba).
  - **Hecho cuando**: `grep -nE 'from "(@/server|@/lib/db|node:)' src/lib/banco-imagenes.ts`
    no devuelve nada.

- [ ] **T02** [P] [E5] · Herramienta «Enviar imágenes» en el catálogo. *Necesita: —*
  - **Qué hacer**
    1. `src/lib/agent-roles.ts`: añade `| "imagenes"` al tipo
       `ClaveHerramienta`.
    2. En el mismo archivo, añade al arreglo `HERRAMIENTAS`, **justo antes**
       de la entrada `escalar` (que debe seguir siendo la última):
       `{ clave: "imagenes", etiqueta: "Enviar imágenes", descripcion: "Manda fotos del banco de imágenes cuando el cliente las pide. Súbelas abajo, en Imágenes.", optativa: true }`.
    3. **No toques `ROLES`.** El rol `calificador` toma sus herramientas de
       `CLAVES_HERRAMIENTA`, así que «Cargar el rol» encenderá también esta,
       como ya hace con `enrutar` y `repartir`. Es lo esperado (spec E5).
    4. `docs/openapi.json`: en
       `components.schemas.Perfil.properties.profile.properties.tools.items.enum`,
       añade `"imagenes"` **antes** de `"escalar"`. En la `description` de
       `tools`, donde dice que `enrutar` y `repartir` requieren activación
       explícita, añade `imagenes`.
  - **Prueba**
    - `tests/unit/roles-como-datos.test.ts`: la lista de claves escrita a
      mano (línea 15) pasa a terminar en `…, "repartir", "imagenes", "escalar"`.
      Añade: `herramientasEfectivas(null)` **no** incluye `"imagenes"`;
      `herramientasEfectivas(["imagenes"])` es `["imagenes", "escalar"]`.
    - `tests/unit/openapi.test.ts` compara ese `enum` con
      `CLAVES_HERRAMIENTA`: pasa gracias al punto 4.
  - **Hecho cuando**: en la pantalla Agente aparece el interruptor «Enviar
    imágenes», apagado en un perfil que nunca cargó el rol.

- [ ] **T03** [P] [E4] · `sendMediaMessage` acepta `aiGenerated`. *Necesita: —*
  - **Qué hacer**, en `src/server/inbox/send.ts`, función `sendMediaMessage`:
    1. Añade al tipo del parámetro: `aiGenerated?: boolean;` con el
       comentario `/** 076: lo envía el cerebro (imagen del banco). */`.
    2. La función llama **dos veces** a `persistOutbound` (una tras el envío
       correcto y otra en el `catch`). En las dos: cambia
       `origin: "operator"` por
       `origin: input.aiGenerated ? "ai" : "operator"` y añade
       `aiGenerated: input.aiGenerated`.
    3. No cambies nada más de la función.
  - **Prueba**: en `tests/unit/responder-citando.test.ts` (es la que simula
    el `insert` del mensaje; `media-send.test.ts` no llega hasta ahí),
    junto al caso del adjunto que se envía citando (hacia la línea 403) —
    con `aiGenerated: true`, `insertsDeMensajes().at(-1)` lleva
    `origin: "ai"` y `aiGenerated: true`; sin el campo, `origin: "operator"`.
  - **Hecho cuando**: `tests/unit/forward-image.test.ts`,
    `tests/unit/media-send.test.ts` y `tests/unit/responder-citando.test.ts`
    pasan.

- [ ] **Q01** · Entorno de verificación y Fase 0. *Necesita: T01, T02, T03*
  1. Monta el entorno del [quickstart § 1](quickstart.md#1-entorno-local)
     (las tablas aún no existen: el `psql` de comprobación llega en Q02) y
     regístrate como dice el § 2 (solo la cuenta y la conexión de WhatsApp).
  2. `pnpm typecheck && pnpm lint && pnpm test`.
  3. En la pantalla Agente: el interruptor «Enviar imágenes» existe y está
     apagado. Enciéndelo, recarga: sigue encendido. Con `K` y `B` del
     [quickstart § 4](quickstart.md#4-como-el-cerebro-a-mano):
     `curl -s -H "X-API-Key: $K" $B/api/bot/profile | jq .profile.tools`
     incluye `"imagenes"`. Apágalo.
  4. `curl -s $B/api/bot/openapi.json | jq '.components.schemas.Perfil.properties.profile.properties.tools.items.enum'`
     trae `"imagenes"`.
  - **Evidencia**: salida del gate y de los dos comandos.

---

## Fase 1 · Modelo de datos (bloquea las fases 2 a 4)

- [ ] **T04** · Esquema y prefijos. *Necesita: T01*
  - **Qué hacer**
    1. `src/lib/db/ids.ts`: añade al objeto `prefixes` las tres entradas de
       [plan § 4](plan.md#4-modelo-de-datos): `albumImagenes: "alb"`,
       `imagenBanco: "img"`, `imagenEnvio: "ienv"`. Antes, comprueba con
       `grep -n '"alb"\|"img"\|"ienv"' src/lib/db/ids.ts` que no existen.
    2. `src/lib/db/schema.ts`: copia las tres tablas del plan § 4, **después**
       de la declaración de `conversation` (la referencian) y de `user`.
       Añade a los `import` de arriba lo que falte (`foreignKey`,
       `uniqueIndex`, `sql`: comprueba cuáles ya están).
  - **Prueba**: `pnpm typecheck`.
  - **Hecho cuando**: `newId("imagenBanco")` empieza por `img_`.

- [ ] **T05** · Migración. *Necesita: T04*
  - **Qué hacer**
    1. `pnpm db:generate --name banco_de_imagenes`. Crea un archivo
       `drizzle/00NN_banco_de_imagenes.sql` (NN = el siguiente número libre)
       y actualiza `drizzle/meta/`.
    2. Abre el `.sql`: debe tener **solo** tres `CREATE TABLE`, sus índices y
       sus claves foráneas. Si trae cambios de otras tablas, tu rama está
       desactualizada: no lo edites a mano; trae la rama base y vuelve a
       generar.
    3. No añadas SQL a mano.
  - **Prueba**: la cubre Q02.
  - **Hecho cuando**: `git status` muestra el `.sql` nuevo y los cambios de
    `drizzle/meta/`, y nada más en `drizzle/`.

- [ ] **Q02** · Verificar la migración contra Postgres real. *Necesita: T05*
  1. En una base **nueva** (`createdb … vocero_076_q02`): `pnpm db:migrate`
     con su `DATABASE_URL` → el `psql` del
     [quickstart § 1](quickstart.md#1-entorno-local), contra esa base, lista
     las tres tablas. Después migra también la base de Q01
     (`vocero_076_e2e`), que es la que usan las `Q` siguientes.
  2. Ejecuta `pnpm db:migrate` otra vez: no falla y no cambia nada.
  3. Con `psql`, inserta una organización de prueba
     (`insert into organization (id, name) values ('org_q02', 'Q02');` —
     añade las columnas obligatorias que pida el error, si las hay), un álbum
     y una imagen suyos. Comprueba:
     - un segundo álbum con el mismo nombre en mayúsculas → falla por
       `album_imagenes_org_nombre_uq`;
     - una imagen con un `album_id` de otra organización → falla por
       `imagen_banco_album_fk`;
     - `delete from album_imagenes where id = …` borra también la imagen.
     Borra la organización de prueba.
  - **Evidencia**: la salida de cada comando.

---

## Fase 2 · El banco, en el servidor [B1–B6] — hito H1

- [ ] **T06** [P] · Validación. *Necesita: T01*
  - **Qué hacer**: `src/server/imagenes/validacion.ts`, con Zod:
    - `albumCrearSchema`: `{ nombre: z.string().trim().min(1).max(LIMITES_BANCO.nombre), cuando: textoOpcional(LIMITES_BANCO.cuando) }`.
    - `albumEditarSchema`: `{ nombre?, cuando?, activo?: boolean }`, y un
      `.refine` que exige al menos una clave.
    - `imagenEditarSchema`: `{ pie?: textoOpcional(LIMITES_BANCO.pie), mover?: z.enum(["arriba", "abajo"]) }`,
      con al menos una clave.
    - `textoOpcional(max)`: acepta `string | null | undefined`; recorta
      espacios; una cadena vacía se convierte en `null`; más de `max` →
      error. **`undefined` se queda `undefined`** (la clave no llegó): si
      lo conviertes en `null`, un `PATCH` que solo trae `activo` borraría
      «Cuándo enviarlas».
    - `envioSchema` (para la ruta del cerebro):
      `{ conversationId: z.string().min(1), albumId: z.string().min(1), cantidad: z.number().int().min(1).max(LIMITES_BANCO.porEnvio).default(1) }`.
  - **Prueba**: en `tests/unit/banco-imagenes-api.test.ts` (créalo aquí) —
    nombre de 61 caracteres → error; `cuando: "  "` → `null`; editar con solo `{ activo: false }` no trae la
    clave `cuando`; edición sin claves → error; `cantidad: 4` → error; sin `cantidad` → `1`.
  - **Hecho cuando**: el archivo no importa `@/lib/db`.

- [ ] **T07** [B1, B6] · Álbumes: servidor. *Necesita: T04, T06*
  - **Qué hacer**: `src/server/imagenes/banco.ts`, la parte de álbumes de
    [plan § 6](plan.md#bancots): `listarAlbumes`, `crearAlbum`,
    `editarAlbum`, `borrarAlbum`.
    1. `listarAlbumes`: dos consultas (álbumes por `orden, createdAt`;
       imágenes de la organización por `orden, createdAt`) y se arman en
       memoria. Convierte `createdAt` a texto ISO.
    2. `crearAlbum`: cuenta los álbumes de la organización; con
       `LIMITES_BANCO.albumes` o más → `"limite"`. `orden` = máximo actual
       + 1 (0 si no hay). `id = newId("albumImagenes")`.
    3. `"duplicado"`: envuelve el `insert` / `update` en `try` y reconoce la
       violación de índice único. Copia a este archivo, como función privada,
       `isUniqueViolation` de `src/server/agenda/service.ts` (busca
       `function isUniqueViolation`).
    4. `editarAlbum`: actualiza solo las claves que llegan, y `updatedAt`.
    5. `borrarAlbum`: lee los `id` de sus imágenes → borra el álbum (la
       cascada borra las filas de imagen) → para cada `id`,
       `await deleteMediaFile(organizationId, id).catch(() => null)`.
  - **Prueba**: en `tests/unit/banco-imagenes-api.test.ts`, simulando
    `@/lib/db` y `@/server/whatsapp/media` — con 20 álbumes, `crearAlbum` →
    `"limite"`; un `insert` que lanza `{ code: "23505" }` → `"duplicado"`;
    `borrarAlbum` de un álbum con 2 imágenes llama 2 veces a
    `deleteMediaFile`; álbum inexistente → `"no_encontrado"` y ninguna
    llamada.
  - **Hecho cuando**: todas las consultas usan `scoped()`.

- [ ] **T08** [B2–B6] · Imágenes: servidor. *Necesita: T07*
  - **Qué hacer**: en `banco.ts`, `subirImagen`, `editarImagen`,
    `borrarImagen` y `leerImagen`, con las reglas de
    [plan § 6](plan.md#bancots).
    1. `subirImagen`: las comprobaciones **en el orden del plan**. Guarda
       `mimeType` con el resultado de `sniffImagenMime`, `fileSize` con
       `data.byteLength` y `autorizadaPorUserId` con `archivo.userId`.
       `orden` = máximo del álbum + 1.
    2. `editarImagen` con `mover`: en una transacción (`getDb().transaction`),
       lee las imágenes del álbum por `orden, createdAt`; localiza la actual;
       si tiene vecina en esa dirección, **intercambia** sus dos `orden`. Si
       dos imágenes tuvieran el mismo `orden`, antes reescribe el `orden` de
       todas con su posición (0, 1, 2…) y después intercambia.
    3. `borrarImagen`: fila primero, archivo después.
    4. `leerImagen`: lee la fila (con `scoped()`) y, dentro de un `try`,
       `readMediaFile`. Sin fila o sin archivo → `null`.
  - **Prueba**: en `tests/unit/banco-imagenes-api.test.ts` — arreglo vacío →
    `"vacio"`; 5 MB + 1 byte → `"tamano"`; bytes de HTML → `"formato"`; álbum
    con 30 → `"limite"`; un PNG válido llama a `saveMediaFile` con el `id`
    nuevo y `"image/png"`; si el `insert` lanza, se llama a
    `deleteMediaFile`; `readMediaFile` que lanza → `leerImagen` devuelve
    `null`.
  - **Hecho cuando**: ningún camino guarda una fila sin haber guardado antes
    el archivo.

- [ ] **T09** [B1, B6] · Rutas de álbumes. *Necesita: T07*
  - **Qué hacer**: las tres primeras rutas de
    [contrato § 2](contracts/banco-imagenes.md#2-rutas-de-sesión-apiagentimagenes):
    `src/app/api/agent/imagenes/route.ts` (`GET`),
    `…/imagenes/albumes/route.ts` (`POST`) y
    `…/imagenes/albumes/[id]/route.ts` (`PATCH`, `DELETE`).
    1. Todas con `withAuth` y `export const dynamic = "force-dynamic";`.
    2. Primera línea del handler:
       `if (session.politica["agente.conocimiento.editar"] !== "organizacion") return apiError(403, "forbidden", "Solo quien administra puede gestionar las imágenes del agente");`
       (la misma condición de `src/app/api/kb/route.ts`).
    3. Cuerpos con `parseBody(req, esquema)` de `@/lib/api`.
    4. `GET` devuelve también `limites` (tres números de `LIMITES_BANCO`).
    5. Traduce los resultados de `banco.ts`: `"duplicado"` → 409
       `duplicado` («Ya hay un álbum con ese nombre»); `"limite"` → 409
       `limite` («Llegaste al máximo de 20 álbumes»); `"no_encontrado"` → 404
       `not_found`.
    6. Para los parámetros de ruta, sigue la forma de
       `src/app/api/media/[assetId]/route.ts` (`ctx.params` es una promesa).
  - **Prueba**: en `tests/unit/banco-imagenes-api.test.ts`, simulando
    `@/server/imagenes/banco` y la sesión como hacen las demás pruebas de
    rutas con `withAuth` (busca un ejemplo con
    `grep -rl "withAuth\|getSession" tests/unit | head`) — operador → 403 en
    las cuatro; propietario crea → 201; duplicado → 409.
  - **Hecho cuando**: ninguna ruta responde 500 ante un cuerpo mal formado.

- [ ] **T10** [B2–B5] · Rutas de imágenes. *Necesita: T08, T09*
  - **Qué hacer**: `…/imagenes/albumes/[id]/imagenes/route.ts` (`POST`),
    `…/imagenes/[imagenId]/route.ts` (`PATCH`, `DELETE`) y
    `…/imagenes/[imagenId]/archivo/route.ts` (`GET`). Mismo permiso que la
    T09.
    1. **Subida** (`POST`), siguiendo
       `src/app/api/settings/branding/favicon/route.ts`:
       - `new URL(req.url).searchParams.get("autorizo") !== "1"` → 422
         `sin_autorizacion` («Marca que tienes permiso para compartir la
         imagen»);
       - si la cabecera `content-length` existe y pasa de
         `LIMITES_BANCO.maxBytes` → 413 `tamano`, **sin leer el cuerpo**;
       - `const buf = new Uint8Array(await req.arrayBuffer());`
       - `subirImagen(session.organizationId, id, { data: buf, userId: session.userId })`;
       - traduce: `"vacio"` → 422; `"tamano"` → 413 («La imagen pasa del
         límite de 5 MB de WhatsApp»); `"formato"` → 422 («Formato no
         admitido. Usa JPEG, PNG o WebP»); `"album_no_encontrado"` → 404
         `not_found`; `"limite"` → 409 («Este álbum ya tiene 30 imágenes»);
       - éxito → 201 `{ imagen }`.
    2. **Archivo** (`GET`): `leerImagen`; `null` → 404. Respuesta:
       `new Response(new Uint8Array(data), { headers: { ...mediaResponseHeaders({ mimeType, fileName: null }, data.byteLength), "cache-control": "private, max-age=3600" } })`.
       `mediaResponseHeaders` está en `src/server/whatsapp/media-headers.ts`.
  - **Prueba**: en `tests/unit/banco-imagenes-api.test.ts` — sin `autorizo`
    → 422 y `subirImagen` no se llama; `content-length: 9999999` → 413 sin
    leer; `"formato"` → 422; archivo de otra organización (`leerImagen` →
    `null`) → 404; la respuesta del archivo trae
    `x-content-type-options: nosniff`.
  - **Hecho cuando**: subir `falsa.png` del quickstart responde 422
    `formato`.

- [ ] **Q03** · El banco por API — hito H1. *Necesita: T09, T10, Q02*
  1. Con la sesión del propietario, sigue el
     [quickstart § 3](quickstart.md#3-con-sesión-por-curl): crea los tres
     álbumes del § 2 y sube las imágenes del álbum 1 y del 2.
  2. Prueba cada fila de las dos tablas del
     [contrato § 2](contracts/banco-imagenes.md#2-rutas-de-sesión-apiagentimagenes).
     Anota código esperado y obtenido. Como mínimo: nombre repetido con otra
     capitalización → 409; `falsa.png` → 422 `formato`; `grande.png` → 413;
     sin `?autorizo=1` → 422; mover la primera «arriba» → 200 y el orden no
     cambia; mover la primera «abajo» → pasa a ser la segunda.
  3. `curl -s -D - -o /dev/null -b $C $B/api/agent/imagenes/<img_…>/archivo`
     → 200, `content-type: image/png`, `x-content-type-options: nosniff`.
     Sin cookie → 401.
  4. Con la sesión de `operador076`: `GET /api/agent/imagenes` → 403; el
     archivo → 403.
  5. Mira `MEDIA_DIR/<id de la organización>/`: hay un archivo por imagen
     subida, con el nombre de su `id`. Borra una imagen por API: su archivo desaparece. Borra el álbum 2:
     desaparece el suyo.
  6. Otra organización (solo hay una; se simula con `psql`):
     `insert into organization (id, name) values ('org_otra', 'Otra');` y un
     `album_imagenes` suyo. `GET /api/agent/imagenes` no lo lista; `PATCH` y `DELETE` sobre su `id` → 404.
     **Al terminar, borra `org_otra`** (`delete from organization where id = 'org_otra';`):
     `/api/bot/*` toma «la» organización de la instancia sin orden, y con
     dos podría elegir la otra tras un reinicio.
  7. `pnpm typecheck && pnpm lint && pnpm test && pnpm build`.
  - **Evidencia**: la tabla de códigos, el listado de `MEDIA_DIR` antes y
    después, y la salida del gate.

---

## Fase 3 · La pantalla [B1–B6] — hito H2

- [ ] **T11** [B1, B6] · Sección «Imágenes»: álbumes. *Necesita: T09, T02*
  - **Qué hacer**
    1. `src/components/agent/imagenes-section.tsx` (`"use client"`), con las
       props `{ puedeEditar: boolean; herramientaEncendida: boolean }` y lo
       descrito en [plan § 8](plan.md#8-pantalla):
       - sin `puedeEditar` → `return null`, pero **después** de todos los
         hooks (`useState`, `useEffect`…): un `return` antes de un hook
         rompe el lint. El `useEffect` de carga no pide nada sin permiso;
       - carga `GET /api/agent/imagenes` al montar y tras cada cambio;
       - título, línea de ayuda, aviso (solo si la herramienta está
         apagada **y** hay alguna imagen; con los colores de aviso que ya
         usa `agent-client.tsx`: busca `text-warning-text`; no hay clases
         `amber` en el repo), botón «Nuevo álbum», lista, y el
         texto de vacío;
       - diálogo de crear / editar: `<dialog>` nativo (ejemplo:
         `src/components/inbox/mover-sede.tsx`) con «Nombre» (máximo 60) y
         «Cuándo enviarlas» (`<textarea>`, máximo 300; ayuda: «El agente lo
         lee para decidir cuándo mandarlas»). Errores del servidor: el
         `message`, en rojo bajo el formulario.
    2. Por ahora, cada álbum se pinta con un componente mínimo dentro del
       mismo archivo: nombre, «{n} imágenes», el `Switch` «Enviar»
       (`import { Switch } from "@/components/ui/switch"`; `PATCH` con
       `activo`), «Editar» y «Borrar álbum» (confirmación con el texto del
       plan). La T12 lo sustituye por `AlbumCard`.
    3. `src/components/agent/agent-client.tsx`: importa la sección y móntala
       como dice el plan § 8, después de `<KbSection … />`. `puedeEditarKb`
       ya existe en ese componente.
    4. Usa las clases y componentes que ya usa `KbSection`, que está en
       `agent-client.tsx` (tarjeta, botones, textos): copia su marcado, no
       inventes estilos.
  - **Prueba**: no hay prueba unitaria de componente. La cubre Q04.
  - **Hecho cuando**: crear, renombrar, pausar y borrar un álbum funciona
    sin recargar la página.

- [ ] **T12** [B2–B5] · Tarjeta de álbum: subir, pie, orden y borrar. *Necesita: T10, T11*
  - **Qué hacer**: `src/components/agent/album-card.tsx` y úsalo en la
    sección. Props: `{ album: AlbumDto; limites: { imagenesPorAlbum: number; maxBytes: number }; onChanged: () => void }`.
    Todo lo de «`AlbumCard`» en [plan § 8](plan.md#8-pantalla):
    1. Casilla de permiso + botón «Subir imágenes» (deshabilitado sin la
       casilla o con 30 imágenes).
    2. Subida: por cada archivo elegido o soltado, **en serie**,
       `fetch(\`/api/agent/imagenes/albumes/${album.id}/imagenes?autorizo=1\`, { method: "POST", headers: { "content-type": file.type || "application/octet-stream" }, body: file })`.
       Antes de enviar, descarta en el cliente lo que pase de `maxBytes` o
       no sea JPEG / PNG / WebP (mismo mensaje que daría el servidor). La
       regla ya existe: `IMAGEN_ADJUNTA.mimes` y `IMAGEN_ADJUNTA.maxBytes`
       en `src/lib/imagen-adjunta.ts`.
       Muestra «Subiendo 2 de 5…» y, al terminar, una línea por rechazado
       con el nombre del archivo y el `message`. Llama a `onChanged()` al
       final.
    3. Arrastrar: `onDragOver` (con `preventDefault`) y `onDrop` sobre la
       tarjeta; mira `src/components/inbox/` para un ejemplo de arrastre de
       imagen (busca `onDrop`). Sin la casilla marcada, soltar muestra «Marca
       primero que tienes permiso para compartirlas.» y no sube nada.
    4. Rejilla: `grid grid-cols-2 sm:grid-cols-4 gap-3`; cada celda con la
       miniatura (`aspect-square object-cover rounded-md`), el `<input>` del
       pie (guarda con `PATCH` al salir o con Enter; no guarda si no cambió),
       y tres botones de icono con `aria-label`: «Subir en el orden», «Bajar
       en el orden», «Borrar imagen». El primero deshabilitado en la primera
       imagen y el segundo en la última. Borrar pide confirmación («Se borra
       del banco. Las ya enviadas siguen en sus chats.»).
    5. Bajo el botón de subir, en gris: «JPEG, PNG o WebP, hasta 5 MB. Mejor
       si pesan menos de 500 KB.».
  - **Prueba**: no hay prueba unitaria de componente. La cubre Q04.
  - **Hecho cuando**: se pueden subir 4 imágenes de una vez y `falsa.png`
    aparece rechazada sin detener a las demás.

- [ ] **Q04** · La pantalla — hito H2. *Necesita: T11, T12, Q03*
  1. Parte de una base sin álbumes (borra los de Q03). Carga **desde la
     pantalla** los tres álbumes del
     [quickstart § 2](quickstart.md#2-datos-de-prueba-los-mismos-para-todos).
     Crea además un cuarto, **«Revisión visual»**, con dos o tres fotos
     reales en JPEG: los pasos 4 a 7 se hacen sobre ese álbum.
  2. En «Revisión visual», sube a la vez `caso1.png`, `falsa.png` y
     `grande.png`: sube una y las otras dos salen rechazadas, cada una con su
     motivo.
  3. Sin marcar la casilla de permiso: el botón está deshabilitado y soltar
     archivos muestra el aviso.
  4. Escribe un pie, sal del campo, recarga: sigue ahí. Mueve una imagen
     arriba y abajo, recarga: el orden se conserva.
  5. Con la herramienta apagada y alguna imagen: se ve el aviso. Enciéndela:
     desaparece.
  6. Pausa el álbum, recarga: sigue en pausa. Borra una imagen: pide
     confirmación.
  7. Revisa en claro y oscuro, y a 390 px de ancho: nada se corta ni se
     sale. Teclado: todo se alcanza con Tab; los diálogos se cierran con Esc
     y el foco vuelve al botón.
  8. Como `operador076`: `/agent` responde 404 (así es hoy para un operador:
     la sección no llega a existir para él).
  9. **Al terminar, borra «Revisión visual»** (pide confirmación) y comprueba
     que quedan exactamente los tres álbumes del quickstart § 2, con 4, 1 y 0
     imágenes: Q05 cuenta con eso.
  - **Evidencia**: capturas (claro, oscuro, 390 px) y del rechazo múltiple.

---

## Fase 4 · El agente [E1–E6, N1, N2] — hito H3

- [ ] **T13** [E1–E3, E6] · Enviar imágenes por el cerebro. *Necesita: T03, T08*
  - **Qué hacer**: `src/server/imagenes/envio.ts`, función
    `enviarImagenesPorElCerebro`, siguiendo **paso a paso** la lista de
    [plan § 6 «`envio.ts`»](plan.md#enviots).
    1. Los pasos 1 a 3 son los mismos de `moverEtapaPorElCerebro` en
       `src/server/bot/stage.ts`: copia la forma (y los mensajes) de ahí,
       cambiando `"etapa"` por `"imagenes"` y el texto a «La herramienta
       «Enviar imágenes» está apagada en el perfil del agente». Añade
       `isTest` y `channel` a lo que lees de la conversación.
    2. Mensajes para el modelo (van en `message`):
       - `album_no_encontrado`: «Ese álbum no existe o está en pausa. Vuelve
         a leer el perfil y usa un id de imagenes.albumes».
       - `album_vacio`: «Ese álbum no tiene imágenes».
       - `canal_sin_imagenes`: «Por este canal no se pueden enviar imágenes.
         Sigue con texto».
       - `limite_imagenes`: «Ya se enviaron 10 imágenes a esta conversación
         en las últimas 24 horas. Sigue con texto».
    3. Fechas: `new Date(Date.now() - 24 * 60 * 60 * 1000)` y
       `new Date(Date.now() - LIMITES_BANCO.memoriaDias * 24 * 60 * 60 * 1000)`,
       comparadas con `gt(imagenEnvio.createdAt, …)`.
    4. El bucle del paso 9, **en serie** (`for … of` con `await`). Importa
       `SendError` y `sendMediaMessage` de `@/server/inbox/send`,
       `escribirEnHilo` de `@/server/inbox/escritura-hilo`,
       `guardarRespuestaDePrueba` de `@/server/lab/sandbox`,
       `capabilitiesFor` de `@/server/channels/capabilities` y `leerImagen`
       de `@/server/imagenes/banco`.
    5. `restantes` de la respuesta = el de `elegirImagenes`, **más** las
       elegidas que al final no salieron.
  - **Prueba**: `tests/unit/banco-imagenes-envio.test.ts`, simulando
    `@/lib/db` (cola de resultados), `@/server/inbox/send`,
    `@/server/inbox/escritura-hilo` (que ejecute la función que recibe),
    `@/server/lab/sandbox` y `@/server/imagenes/banco`. Un caso por salida:
    `not_found`; `ai_paused` (con `handoffAt`); `herramienta_apagada` (con
    `tools: null`); `album_no_encontrado`; `album_vacio`;
    `canal_sin_imagenes` (canal `instagram`); `limite_imagenes` (10 en 24 h);
    con 9 en 24 h y `cantidad: 3` solo sale 1; `sin_nuevas`; conversación de
    prueba → llama a `guardarRespuestaDePrueba` y **nunca** a
    `sendMediaMessage`; envío real → `sendMediaMessage` recibe
    `aiGenerated: true` y el pie como `caption`; `SendError("window_closed")`
    en la primera → `{ ok: false, status: 409, code: "window_closed" }`;
    `SendError("meta_error")` en la segunda → `ok: true`, una enviada,
    `fallidas: 1`; archivo perdido (`leerImagen` → `null`) → se salta y cuenta como fallida;
    si era la única elegida → `ok: true`, `enviadas: []`, `fallidas: 1`,
    `motivo: null`.
  - **Hecho cuando**: en la prueba de «conversación de prueba»,
    `sendMediaMessage` tiene cero llamadas.

- [ ] **T14** [N2] · Ruta `POST /api/bot/images`. *Necesita: T13, T06*
  - **Qué hacer**
    1. `src/app/api/bot/images/route.ts`, con la misma forma que
       `src/app/api/bot/stage/route.ts`: `requireBotKey(req)` →
       `resolveInstanceOrg()` (sin organización: 409 `no_org`) →
       `parseBody(req, envioSchema)`.
    2. `const res = await enviarImagenesPorElCerebro({ organizationId, ...body.data })`
       dentro de un `try`; en el `catch`:
       `const alcance = errorEscrituraHilo(err); if (alcance) return alcance; throw err;`
       (como `src/app/api/bot/messages/route.ts`).
    3. `!res.ok` → `apiError(res.status, res.code, res.message)`.
    4. Éxito → `Response.json({ enviadas: res.enviadas, fallidas: res.fallidas, restantes: res.restantes, motivo: res.motivo })`.
    5. Comentario de cabecera con la lista de códigos del contrato § 1.2.
    6. **En esta misma tarea**, `docs/openapi.json`: ruta nueva
       `/api/bot/images` (`post`), copiando la estructura de
       `/api/bot/stage`: cuerpo, respuesta 200 y los códigos 404, 409, 422 y
       502 del [contrato § 1.2](contracts/banco-imagenes.md#12-post-apibotimages).
       No puede esperar: `tests/unit/openapi.test.ts` recorre
       `src/app/api/bot/*/route.ts` y falla si una ruta existe sin estar
       documentada (y también al revés).
  - **Prueba**: `tests/unit/bot-images.test.ts`. Para poder probar el 401,
    **no** sustituyas entero `@/server/bot/auth`: sigue
    `tests/unit/bot-profile.test.ts` (`importOriginal` cambiando solo
    `resolveInstanceOrg`, más `vi.stubEnv("BOT_API_KEY", …)` y
    `resetRateLimit()`). Simula `@/server/imagenes/envio`. Casos: sin llave →
    401; `cantidad: 5` → 422 `invalid_body`; un `ok: false` con 409 pasa tal
    cual; éxito → las cuatro claves.
  - **Hecho cuando**: la ruta no importa `@/lib/db` y
    `tests/unit/openapi.test.ts` pasa.

- [ ] **T15** [N1, E5] · El perfil del cerebro trae los álbumes. *Necesita: T07, T02*
  - **Qué hacer**
    1. `src/server/imagenes/perfil.ts`: `BotImagenes` e
       `imagenesParaPerfil`, de [plan § 6 «`perfil.ts`»](plan.md#perfilts).
       Primera línea:
       `if (!herramientasEfectivas(tools).includes("imagenes")) return null;`.
       Después, una consulta: álbumes activos con su número de imágenes
       (`innerJoin` + `count`, agrupando), por `orden`. Sin filas → `null`.
       Todo dentro de `try`/`catch` con `console.error("[076] …", err)` y
       `return null`.
    2. `src/server/bot/profile.ts`: `serializeBotProfile` recibe un quinto
       parámetro `imagenes: BotImagenes | null = null` y añade
       `...(imagenes ? { imagenes } : {})` al final del objeto. Añade al
       comentario de cabecera un párrafo «076 — `imagenes`: …».
    3. `src/app/api/bot/profile/route.ts`: tras `agendaParaPerfil`,
       `const imagenes = await imagenesParaPerfil(organizationId, profile.tools);`
       y pásalo a `serializeBotProfile`. Actualiza el comentario
       (`{profile, kb, resources, llm, agenda?, imagenes?}`).
  - **Prueba**: en `tests/unit/bot-profile.test.ts` — sin el quinto
    parámetro, el resultado **no** tiene la clave `imagenes` (las pruebas de
    hoy no se tocan); con él, la trae tal cual. En
    `tests/unit/banco-imagenes-envio.test.ts` — `imagenesParaPerfil` con
    `tools: null` devuelve `null` **sin consultar** la base; con la
    herramienta y sin filas → `null`; un error de la base → `null`.
  - **Hecho cuando**: con la herramienta apagada, la respuesta de
    `GET /api/bot/profile` es byte a byte la de antes.

- [ ] **T16** [N1] · El perfil en el contrato publicado. *Necesita: T14, T15*
  - **Qué hacer**, en `docs/openapi.json` (la ruta `/api/bot/images` ya la
    añadió la T14, y la clave de la herramienta, la T02):
    1. En `components.schemas.Perfil.properties` (la respuesta de
       `/api/bot/profile` es un `$ref` a ese esquema): propiedad opcional
       `imagenes`, un objeto con `maxPorEnvio` (entero) y `albumes` (arreglo
       de objetos con `id`, `nombre`, `cuando` —texto o `null`— y
       `cantidad`). No la añadas a `required`.
    2. En su `description`: cuándo falta (herramienta apagada, sin álbumes
       activos con imágenes, o fallo de lectura).
    3. `src/app/api/bot/openapi.json/route.ts` sirve ese mismo archivo, sin
       llave: no hay una segunda copia que actualizar.
  - **Prueba**: `tests/unit/openapi.test.ts` pasa.
  - **Hecho cuando**: `curl -s $B/api/bot/openapi.json | jq '.paths | keys'`
    incluye `/api/bot/images`, y
    `jq '.components.schemas.Perfil.properties | keys'` incluye `imagenes`.

- [ ] **Q05** · Como el cerebro. *Necesita: T14, T15, T16, Q04*
  Con los datos del quickstart § 2, la herramienta **encendida** y una
  conversación real con la IA activa
  ([quickstart § 4](quickstart.md#4-como-el-cerebro-a-mano)).
  1. `GET /api/bot/profile`: `imagenes.albumes` trae «Diseño de sonrisa»
     (4) y «La clínica» (1); **no** trae «Ortodoncia» (vacío).
  2. Pide 2 de «Diseño de sonrisa» → 200, dos `enviadas` con pies «Caso 1» y
     «Caso 2», `restantes: 2`. En el wa-mock (`/api/dev/wa-mock/outbox`) hay
     dos mensajes de tipo imagen, el primero con el pie «Caso 1». En la
     bandeja, el hilo muestra las dos imágenes marcadas como de la IA.
  3. Pide 3 más → llegan 2 («Caso 3» y la sin pie), `restantes: 0`.
  4. Pide otra → 200, `enviadas: []`, `motivo: "sin_nuevas"`. El outbox no
     crece.
  5. Tope diario: con `psql`, inserta filas en `imagen_envio` hasta sumar
     10 en esa conversación (usa el `imagen_id` de «La clínica» y
     `created_at = (now() at time zone 'utc')`) → pide «La clínica» → 409
     `limite_imagenes`. Borra esas filas.
  6. Errores: `albumId` inventado → 404 `album_no_encontrado`; el id de
     «Ortodoncia» → 409 `album_vacio`; pausa «La clínica» y pídelo → 404;
     `cantidad: 4` → 422; sin llave → 401.
  7. Mira `MEDIA_DIR/<id de la organización>/`: hay un archivo nuevo por cada imagen enviada (la
     copia del mensaje), además de los del banco.
  - **Evidencia**: cada respuesta con su código, el outbox y una captura del
    hilo.

- [ ] **Q06** · Guardas — hito H3. *Necesita: Q05*
  1. **Herramienta apagada**: apágala → `GET /api/bot/profile` no trae
     `imagenes` ni `"imagenes"` en `tools`; `POST /api/bot/images` → 409
     `herramienta_apagada`. Enciéndela.
  2. **Una persona tomó el chat**: toma la conversación desde la bandeja →
     409 `ai_paused`. Mientras la tienes, arrastra una imagen al chat y
     envíala a mano: en la base,
     `select origin, ai_generated from message where conversation_id = '<cv_…>' order by created_at desc limit 1`
     → `operator`, `f` (lo de hoy no cambió). Devuelve la conversación a la
     IA.
  3. **Conversación de prueba** (regla del Laboratorio). Deja entrar un
     WhatsApp desde **otro teléfono** del quickstart y marca esa conversación
     como de prueba:
     `update conversation set is_test = true where id = '<cv_nueva>';`.
     Anota cuántos mensajes tiene el outbox del wa-mock. Pide 2 imágenes para
     esa conversación → 200 con dos `enviadas`;
     `select text from message where conversation_id = '<cv_nueva>' order by created_at desc limit 2`
     devuelve dos líneas «🖼 Imagen del álbum «Diseño de sonrisa»: …»; el
     outbox **no** creció. (La bandeja no muestra conversaciones de prueba:
     la evidencia es el `psql`.) Vuelve a ponerla en `false`.
  4. **Ventana cerrada**:
     `update conversation set last_inbound_at = (now() at time zone 'utc') - interval '25 hours' where id = '<cv_…>';`
     → 409 `window_closed`. Restáurala con `(now() at time zone 'utc')`.
  5. **Borrar del banco no rompe el chat**: borra una imagen ya enviada →
     en la bandeja, el mensaje sigue mostrando su imagen.
  6. **Archivo perdido**: crea un álbum «Perdida» con una imagen, borra a
     mano su archivo de `MEDIA_DIR/<id de la organización>/<img_…>` y pídelo
     → 200 con `enviadas: []` y `fallidas: 1`, **sin** 500; el log de la app
     trae `[076] falta el archivo`. Borra el álbum.
  7. `pnpm typecheck && pnpm lint && pnpm test && pnpm build`.
  - **Evidencia**: cada respuesta, la salida de los `psql` y el gate.

---

## Fase 5 · Guion E2E y documentación — hito H4

- [ ] **T17** · Guion E2E. *Necesita: Q06*
  - **Qué hacer**
    1. `scripts/e2e-banco-imagenes.mjs`. Se corre contra una base recién
       migrada y sin organización
       ([quickstart § 5](quickstart.md#5-los-guiones)): el guion crea su
       propia cuenta. Copia el arranque de `scripts/e2e-etapa.mjs`: los `import`, `BASE`, `BOT_KEY`, `sql`, la
       función `ok(nombre, condición)`, el `api(...)` con cookie, el inicio
       de sesión, el WhatsApp entrante por `/api/dev/wa-mock/inbound` y el
       encendido del agente con el cerebro falso
       (`levantarCerebroFalso({ …, responder: "ninguna" })`: aquí el guion
       hace de cerebro con `fetch` y la cabecera `x-api-key`).
    2. Pasos, cada uno con su `ok(...)`:
       - crea un álbum y sube tres PNG (los bytes del base64 del quickstart,
         con `Buffer.from(b64, "base64")`); sube un HTML → 422 `formato`;
       - deja la herramienta en un estado conocido: `PUT /api/agent/profile`
         con `tools` **sin** `"imagenes"` → `GET /api/bot/profile` no trae
         `imagenes`; después `PUT` con `"imagenes"` añadida (el guion
         modelo carga el rol al arrancar, y cargar el rol la enciende);
       - `GET /api/bot/profile` trae el álbum con `cantidad: 3`;
       - llega un WhatsApp; `POST /api/bot/images` con `cantidad: 2` → 2
         `enviadas`; el outbox del wa-mock creció en 2;
       - otra vez con `cantidad: 3` → 1; otra → `sin_nuevas`;
       - en la base, los mensajes tienen `origin = 'ai'`;
       - apaga la herramienta → 409 `herramienta_apagada`; enciéndela;
       - `albumId` inventado → 404;
       - borra el álbum → `GET /api/agent/imagenes` ya no lo trae.
    3. Al final: borra lo que creó, cierra `sql` y sale con código 1 si
       `failures > 0` (como el guion modelo).
    4. `package.json`: `"test:e2e:banco-imagenes": "node --env-file=.env scripts/e2e-banco-imagenes.mjs"`,
       junto a los demás `test:e2e:*`.
    5. `tests/e2e/us-banco-imagenes.md`: el guion en prosa (qué hace cada
       paso y qué debe verse), con la forma de `tests/e2e/us-etapa.md`.
  - **Prueba**: el propio guion, dos veces seguidas, en verde.
  - **Hecho cuando**: una segunda corrida no falla por datos de la primera.

- [ ] **T18** [P] · Documentación. *Necesita: Q06*
  - **Qué hacer**
    1. `AGENTS.md` y `CLAUDE.md`, tabla «Mapa del código»: una fila «El
       banco de imágenes que el agente envía» → `src/server/imagenes/`
       (banco, envío, perfil) · `src/lib/banco-imagenes.ts` · pantalla en
       `src/components/agent/imagenes-section.tsx` · spec
       `specs/076-banco-de-imagenes/spec.md`.
    2. `CHANGELOG.md`: entrada con la forma de las anteriores.
    3. `specs/README.md`: la fila de la 076 pasa de «Diseño, sin
       implementar» a implementada, con la forma de las filas vecinas.
    4. En `specs/076-banco-de-imagenes/spec.md`: **Estado** → implementada.
    5. Añade la fila `POST /api/bot/images` a las tablas que enumeran
       `/api/bot/*` en `AGENTS.md` y en `README.md` (búscalas con
       `grep -n "api/bot/stage" AGENTS.md README.md`). No toques
       `docs/bitacora-2.0.md` ni `docs/migrar-a-2.0.md`: son historia.
  - **Prueba**: `pnpm lint` (si revisa Markdown) y los enlaces a mano.
  - **Hecho cuando**: ningún enlace nuevo lleva a un archivo que no existe.

- [ ] **Q07** · Definición de Hecho — hito H4. *Necesita: T17, T18*
  1. `pnpm typecheck && pnpm lint && pnpm build && pnpm test`.
  2. Los guiones, como dice el [quickstart § 5](quickstart.md#5-los-guiones):
     cada uno contra una base recién migrada, **no** contra la de las pruebas
     a mano. `scripts/e2e-banco-imagenes.mjs`, dos veces seguidas.
  3. Regresiones: `scripts/e2e-etapa.mjs` y `scripts/e2e-imagenes.mjs` en la
     misma base; `scripts/e2e-kb-editar.mjs` en la suya.
  4. El camino infeliz (archivo perdido, sin 500) ya lo cubrió Q06 paso 6:
     comprueba que su evidencia está en el PR.
  5. Lee el diff completo de la rama buscando: consultas sin `scoped()`,
     respuestas de `/api/bot/*` con rutas o bytes, y `console.log` olvidados.
  - **Evidencia**: salidas de los comandos y el resultado de la lectura.

---

## Fase 6 · Salida a Oral 10 — hito H5

Las hace el dueño o el agente `deploy-ops`. Cada despliegue se confirma antes
con el dueño.

- [ ] **O01** · Un solo número de migración. *Necesita: Q07*
  1. Antes de fusionar en `codex/coolify-deploy`, trae esa rama. Si ya tiene
     una migración con el mismo número que la de la 076 (la de la 075):
     borra `drizzle/00NN_banco_de_imagenes.sql` y **su** entrada y su
     instantánea en `drizzle/meta/`, fusiona la rama destino y repite
     `pnpm db:generate --name banco_de_imagenes`.
  2. Repite Q02 con el archivo nuevo.
  - **Evidencia**: `ls drizzle | tail -3` y la salida de Q02.

- [ ] **O02** [P] · Encargar el trabajo de Nea a un agente en su proyecto. *Necesita: —*
  1. Es **el mismo encargo** que la tarea O02 de la 075: un agente en el
     proyecto Nea (`sramzz/nea-agent`) recibe los dos archivos,
     [075/nea.md](../075-agenda-por-profesional/nea.md) y [nea.md](nea.md), y
     publica **una** imagen con los dos cambios. Nea no se edita desde este
     repositorio.
  2. Trabaja contra el contrato escrito, así que puede empezar el primer día.
  3. Al terminar informa con: PR, etiqueta de la imagen, qué probó y qué no.
  - **Evidencia**: enlace al PR de Nea y etiqueta.

- [ ] **O03** · Desplegar y probar con ejemplos. *Necesita: O01*
  1. Respaldo, y despliegue de `codex/coolify-deploy`. La herramienta no se
     enciende sola: nada cambia para los pacientes. (Ojo: «Cargar el rol» en
     la pantalla Agente enciende todas las herramientas, también esta.)
  2. En Agente → Imágenes, crea un álbum «Prueba» con dos imágenes de
     ejemplo (no de pacientes).
  3. Cuando la imagen de Nea esté desplegada (cambio de etiqueta en
     `integraciones/nea/Dockerfile`, un commit propio): enciende la
     herramienta y, por WhatsApp real **desde un número propio**, pide fotos
     → llegan las dos imágenes de ejemplo. No hay una conversación de prueba
     donde escribir a mano; las del Laboratorio siguen guiones fijos.
  4. Apaga la herramienta y borra el álbum «Prueba».
  - **Evidencia**: captura del chat y `/health`.

- [ ] **O04** · Fotos reales y prueba en vivo — hito H5. *Necesita: O03, O02*
  Lo que **da la clínica**: las fotos por servicio (JPEG o PNG; las de iPhone
  en HEIC hay que exportarlas a JPEG), el pie de cada una, y la confirmación
  de que tiene permiso de los pacientes que aparecen.
  1. Crea un álbum por servicio, con su «Cuándo enviarlas». Sube las fotos y
     escribe los pies.
  2. Enciende «Enviar imágenes».
  3. Por WhatsApp real, desde un número propio: «¿tienen fotos del diseño de
     sonrisa?» → llegan 1 a 3 imágenes con su pie. Pide más → llegan otras.
     Pide fotos de algo que no tiene álbum → el agente lo dice con texto.
  4. En la bandeja, las imágenes están en el hilo, marcadas como de la IA.
  5. **Vuelta atrás**: apagar la herramienta. No hace falta redesplegar.
  6. Una semana después: mira cuánto creció `MEDIA_DIR` y pregunta a
     recepción si el agente manda fotos cuando no toca.
  - **Evidencia**: capturas del chat y de la bandeja, sin datos de pacientes.

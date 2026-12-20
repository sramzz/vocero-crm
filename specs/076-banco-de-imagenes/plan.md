# 076 — Plan

Spec: [spec.md](spec.md) · Contrato: [contracts/banco-imagenes.md](contracts/banco-imagenes.md)
· Tareas: [tasks.md](tasks.md)

## 1. Resumen técnico

Tres tablas nuevas, un módulo de servidor (`src/server/imagenes/`), seis rutas
de sesión bajo `/api/agent/imagenes`, una ruta del cerebro
(`POST /api/bot/images`), un bloque opcional en `GET /api/bot/profile`, una
herramienta optativa en el catálogo (`imagenes`) y una sección en la pantalla
Agente.

Se apoya en lo que ya existe, sin duplicarlo:

| Necesidad | Lo que ya hay |
|---|---|
| Guardar y leer el archivo | `saveMediaFile`, `readMediaFile`, `deleteMediaFile` en `src/server/whatsapp/media.ts` (disco o bucket, spec 037) |
| Enviar una imagen por WhatsApp | `sendMediaMessage` en `src/server/inbox/send.ts` (valida, sube a Graph, guarda el mensaje, respeta ventana y Laboratorio) |
| Escribir en el hilo como el cerebro | `escribirEnHilo({ organizationId, conversationId, bot: true }, fn)` en `src/server/inbox/escritura-hilo.ts` |
| Saber si la herramienta está encendida | `herramientasEfectivas(perfil.tools)` en `src/lib/agent-roles.ts` (patrón de `src/server/bot/stage.ts`) |
| Subir un archivo suelto | cuerpo crudo con su `content-type`, como `src/app/api/settings/branding/favicon/route.ts` |
| Servir un binario con cabeceras seguras | `mediaResponseHeaders` en `src/server/whatsapp/media-headers.ts` |
| Guardar la respuesta de una conversación de prueba | `guardarRespuestaDePrueba` en `src/server/lab/sandbox.ts` |
| Qué imagen acepta WhatsApp (5 MB, JPEG/PNG/WebP), en el navegador | `IMAGEN_ADJUNTA` en `src/lib/imagen-adjunta.ts` |

## 2. Constitution Check

| Principio | Cómo se cumple |
|---|---|
| I. Seguridad | El binario solo se sirve con sesión y permiso. El tipo se decide por los bytes. El cerebro no recibe archivos ni enlaces. Las rutas del cerebro exigen la llave (`requireBotKey`). |
| II. Soberanía | Sin terceros: usa el almacén de adjuntos de la instancia. |
| III. Multi-tenancy | `organization_id` NOT NULL en las tres tablas; toda consulta con `scoped()`; claves foráneas compuestas con la organización. |
| IV. Idempotencia | Migración re-ejecutable. El envío no es idempotente a propósito (cada petición manda imágenes nuevas); el tope de 24 h limita el daño de un reintento. |
| Sandbox del Laboratorio | En una conversación `is_test` no se llama a `sendMediaMessage`: se guarda una línea de texto. |
| Módulos opcionales | Sin bandera de despliegue: no es un conector ni un módulo que una instancia «no use», es conocimiento del agente. Se gobierna con una herramienta **optativa** del perfil (apagada en un perfil sin configurar; «Cargar el rol» la enciende junto con las demás, como ya pasa con `enrutar` y `repartir`). Con la herramienta apagada, el perfil del cerebro no cambia en nada y `POST /api/bot/images` responde 409. La migración se aplica siempre. |

## 3. Mapa de archivos

### Nuevos

| Archivo | Qué es |
|---|---|
| `src/lib/banco-imagenes.ts` | Límites, tipos compartidos (`AlbumDto`, `ImagenDto`), `sniffImagenMime`, `elegirImagenes` (pura), `textoDePrueba`. Sin dependencias del servidor. |
| `src/server/imagenes/validacion.ts` | Esquemas Zod de álbum e imagen. |
| `src/server/imagenes/banco.ts` | Álbumes e imágenes: listar, crear, editar, mover, borrar, subir, leer. |
| `src/server/imagenes/envio.ts` | `enviarImagenesPorElCerebro`. |
| `src/server/imagenes/perfil.ts` | `imagenesParaPerfil`. |
| `src/app/api/agent/imagenes/route.ts` | `GET` lista. |
| `src/app/api/agent/imagenes/albumes/route.ts` | `POST` crear álbum. |
| `src/app/api/agent/imagenes/albumes/[id]/route.ts` | `PATCH`, `DELETE` álbum. |
| `src/app/api/agent/imagenes/albumes/[id]/imagenes/route.ts` | `POST` subir imagen. |
| `src/app/api/agent/imagenes/[imagenId]/route.ts` | `PATCH`, `DELETE` imagen. |
| `src/app/api/agent/imagenes/[imagenId]/archivo/route.ts` | `GET` binario. |
| `src/app/api/bot/images/route.ts` | `POST` envío del cerebro. |
| `src/components/agent/imagenes-section.tsx` | La sección: álbumes. |
| `src/components/agent/album-card.tsx` | Un álbum: subida, rejilla, pie, orden. |
| `drizzle/00NN_banco_de_imagenes.sql` | Migración (el número lo pone Drizzle: el siguiente libre). |
| `tests/unit/banco-imagenes-lib.test.ts`, `banco-imagenes-api.test.ts`, `banco-imagenes-envio.test.ts`, `bot-images.test.ts` | Pruebas. |
| `scripts/e2e-banco-imagenes.mjs`, `tests/e2e/us-banco-imagenes.md` | Guion E2E. |

### Que cambian

| Archivo | Cambio |
|---|---|
| `src/lib/db/schema.ts`, `src/lib/db/ids.ts` | Tres tablas y tres prefijos (§ 4). |
| `src/lib/agent-roles.ts` | Clave `imagenes` en `ClaveHerramienta` y en `HERRAMIENTAS`, con `optativa: true`. |
| `src/server/inbox/send.ts` | `sendMediaMessage` acepta `aiGenerated?: boolean`. |
| `src/server/bot/profile.ts`, `src/app/api/bot/profile/route.ts` | Bloque `imagenes` en el perfil. |
| `src/components/agent/agent-client.tsx` | Monta `<ImagenesSection />`. |
| `docs/openapi.json` | Ruta nueva y bloque nuevo. |
| `package.json` | Guion `test:e2e:banco-imagenes`. |
| `tests/unit/roles-como-datos.test.ts`, `tests/unit/openapi.test.ts`, `tests/unit/responder-citando.test.ts`, `tests/unit/bot-profile.test.ts` | Casos nuevos y la lista de claves del catálogo. |
| `AGENTS.md`, `README.md` (tablas de `/api/bot/*`), `CLAUDE.md` (mapa del código), `CHANGELOG.md`, `specs/README.md` | Documentación. |

## 4. Modelo de datos

Prefijos nuevos en `src/lib/db/ids.ts`: `albumImagenes: "alb"`,
`imagenBanco: "img"`, `imagenEnvio: "ienv"`.

```ts
/** 076 — Un grupo de imágenes que el agente puede enviar (por servicio o tema). */
export const albumImagenes = pgTable("album_imagenes", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  nombre: text("nombre").notNull(),
  /** «Cuándo enviarlas»: texto para el agente. */
  cuando: text("cuando"),
  activo: boolean("activo").notNull().default(true),
  orden: integer("orden").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("album_imagenes_org_id_uq").on(t.organizationId, t.id),
  uniqueIndex("album_imagenes_org_nombre_uq").on(t.organizationId, sql`lower(${t.nombre})`),
]);

/**
 * 076 — Una imagen del banco. Su `id` es también la llave del archivo en el
 * almacén de adjuntos (`saveMediaFile(organizationId, id, …)`).
 */
export const imagenBanco = pgTable("imagen_banco", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  albumId: text("album_id").notNull(),
  /** El texto que el cliente lee bajo la imagen. */
  pie: text("pie"),
  mimeType: text("mime_type", { enum: ["image/jpeg", "image/png", "image/webp"] }).notNull(),
  fileSize: integer("file_size").notNull(),
  orden: integer("orden").notNull().default(0),
  /** Quién marcó «tengo permiso para compartirlas» al subirla. */
  autorizadaPorUserId: text("autorizada_por_user_id")
    .references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("imagen_banco_org_id_uq").on(t.organizationId, t.id),
  index("imagen_banco_org_album_idx").on(t.organizationId, t.albumId, t.orden),
  foreignKey({
    columns: [t.organizationId, t.albumId],
    foreignColumns: [albumImagenes.organizationId, albumImagenes.id],
    name: "imagen_banco_album_fk",
  }).onDelete("cascade"),
]);

/** 076 — Qué imagen se envió a qué conversación (para no repetir y para el tope). */
export const imagenEnvio = pgTable("imagen_envio", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  conversationId: text("conversation_id").notNull()
    .references(() => conversation.id, { onDelete: "cascade" }),
  imagenId: text("imagen_id").notNull(),
  /** El mensaje del hilo (o la línea de texto, en una conversación de prueba). */
  messageId: text("message_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  index("imagen_envio_org_conv_idx").on(t.organizationId, t.conversationId, t.createdAt),
  foreignKey({
    columns: [t.organizationId, t.imagenId],
    foreignColumns: [imagenBanco.organizationId, imagenBanco.id],
    name: "imagen_envio_imagen_fk",
  }).onDelete("cascade"),
]);
```

- Las tres tablas se declaran **después** de `conversation` y de `user` en
  `schema.ts` (las referencian).
- Migración: `pnpm db:generate --name banco_de_imagenes`. Es solo `CREATE
  TABLE` + índices; no lleva SQL a mano.
- Borrar una imagen borra sus filas de `imagen_envio` (cascada): esa imagen ya
  no existe, así que no hace falta recordar a quién se envió. Los mensajes ya
  enviados no se tocan: cada uno tiene su propia copia en `media_asset`.
- **Dos ramas, un número.** La 075 también añade una migración. La que se
  fusione **segunda** en `codex/coolify-deploy` borra su archivo `.sql` y su
  entrada en `drizzle/meta/`, trae la rama destino y vuelve a generar (tarea
  O01).

## 5. `src/lib/banco-imagenes.ts`

```ts
export const LIMITES_BANCO = {
  albumes: 20,
  imagenesPorAlbum: 30,
  nombre: 60,
  cuando: 300,
  pie: 300,
  maxBytes: 5 * 1024 * 1024,   // el de `MEDIA_LIMITS.image`
  porEnvio: 3,
  porConversacionEn24h: 10,
  memoriaDias: 30,
} as const;

export const MIMES_BANCO = ["image/jpeg", "image/png", "image/webp"] as const;
export type MimeBanco = (typeof MIMES_BANCO)[number];

/** El tipo según los primeros bytes; `null` si no es JPEG, PNG ni WebP. */
export function sniffImagenMime(bytes: Uint8Array): MimeBanco | null;
// JPEG: FF D8 FF · PNG: 89 50 4E 47 0D 0A 1A 0A · WebP: "RIFF" en 0–3 y "WEBP" en 8–11

export type ImagenDto = {
  id: string; pie: string | null; mimeType: MimeBanco;
  fileSize: number; orden: number; createdAt: string;
};
export type AlbumDto = {
  id: string; nombre: string; cuando: string | null;
  activo: boolean; orden: number; imagenes: ImagenDto[];
};

/** Pura. `imagenes` llega en el orden del álbum. */
export function elegirImagenes(input: {
  imagenes: readonly { id: string }[];
  yaEnviadas: ReadonlySet<string>;
  cantidad: number;
}): { elegidas: string[]; restantes: number; motivo: null | "sin_nuevas" };
// nuevas = imagenes que no están en yaEnviadas
// elegidas = las primeras `cantidad` de nuevas
// restantes = nuevas.length - elegidas.length
// motivo = "sin_nuevas" si nuevas está vacía; si no, null

/** La línea que queda en una conversación de prueba en lugar de la imagen. */
export function textoDePrueba(album: string, pie: string | null): string;
// con pie:  🖼 Imagen del álbum «{album}»: {pie}
// sin pie:  🖼 Imagen del álbum «{album}»

/** Extensión para el nombre del archivo que ve WhatsApp. */
export function extensionDe(mime: MimeBanco): "jpg" | "png" | "webp";
```

## 6. Servidor

### `banco.ts`

```ts
export async function listarAlbumes(organizationId: string): Promise<AlbumDto[]>;
// por `orden` y luego `createdAt`; las imágenes de cada uno, por `orden`.

export async function crearAlbum(organizationId: string, datos: { nombre: string; cuando: string | null }):
  Promise<{ album: AlbumDto } | "duplicado" | "limite">;
export async function editarAlbum(organizationId: string, id: string,
  cambios: { nombre?: string; cuando?: string | null; activo?: boolean }):
  Promise<{ album: AlbumDto } | "no_encontrado" | "duplicado">;
export async function borrarAlbum(organizationId: string, id: string): Promise<"ok" | "no_encontrado">;

export async function subirImagen(organizationId: string, albumId: string,
  archivo: { data: Uint8Array; userId: string }):
  Promise<{ imagen: ImagenDto } | "album_no_encontrado" | "limite" | "vacio" | "tamano" | "formato">;
export async function editarImagen(organizationId: string, id: string,
  cambios: { pie?: string | null; mover?: "arriba" | "abajo" }):
  Promise<{ imagen: ImagenDto } | "no_encontrada">;
export async function borrarImagen(organizationId: string, id: string): Promise<"ok" | "no_encontrada">;
export async function leerImagen(organizationId: string, id: string):
  Promise<{ data: Buffer; mimeType: MimeBanco } | null>;
```

Reglas:

- **Orden**: un álbum o una imagen nuevos reciben `orden = (máximo actual) + 1`.
  `mover` intercambia el `orden` con la vecina (la anterior o la siguiente del
  mismo álbum), en una transacción; en un extremo no hace nada.
- **`duplicado`**: capturar la violación del índice único (código `23505`,
  como hace el resto del repo) al crear o renombrar.
- **`subirImagen`**, en este orden: vacío → `vacio`; más de
  `LIMITES_BANCO.maxBytes` → `tamano`; `sniffImagenMime` nulo → `formato`;
  álbum inexistente → `album_no_encontrado`; ya hay 30 → `limite`. Después:
  `id = newId("imagenBanco")` → `saveMediaFile(organizationId, id, data, mime)`
  → `insert`. Si el `insert` falla, `deleteMediaFile` (sin esperar error) y
  relanza.
- **Borrar**: primero la fila, después el archivo
  (`deleteMediaFile(...).catch(() => null)`): un archivo huérfano es
  inofensivo; una fila sin archivo, no. `borrarAlbum` lee antes los ids de sus
  imágenes para poder borrar los archivos.
- **`leerImagen`**: `readMediaFile` dentro de un `try`; si el archivo no está,
  `null`.

### `envio.ts`

```ts
export type ResultadoEnvioImagenes =
  | { ok: true;
      enviadas: { imagenId: string; messageId: string; pie: string | null }[];
      fallidas: number; restantes: number; motivo: null | "sin_nuevas" }
  | { ok: false; status: 404 | 409 | 502; code: string; message: string };

export async function enviarImagenesPorElCerebro(input: {
  organizationId: string; conversationId: string; albumId: string; cantidad: number;
}): Promise<ResultadoEnvioImagenes>;
```

Pasos, en orden. Cada salida es `{ ok: false, … }` con el código de la tabla
del [contrato § 1.2](contracts/banco-imagenes.md#12-post-apibotimages):

1. Lee la conversación con `scoped()`: `aiEnabled`, `handoffAt`, `isTest`,
   `channel`. No existe → 404 `not_found`.
2. `!aiEnabled || handoffAt` → 409 `ai_paused`.
3. Lee `agentProfile.tools`. `herramientasEfectivas(tools)` no incluye
   `"imagenes"` → 409 `herramienta_apagada`.
4. Lee el álbum (`activo = true`) y sus imágenes por `orden`. Sin álbum →
   404 `album_no_encontrado`. Sin imágenes → 409 `album_vacio`.
5. Si **no** es de prueba y `capabilitiesFor(channel).outboundMedia` es
   `false` → 409 `canal_sin_imagenes`.
6. Cuenta las filas de `imagen_envio` de esa conversación en las últimas 24 h.
   Si ya son `porConversacionEn24h` o más → 409 `limite_imagenes`.
   `cantidad = min(cantidad, porConversacionEn24h - cuenta)`.
7. `yaEnviadas`: los `imagen_id` de `imagen_envio` de esa conversación en los
   últimos `memoriaDias` días. `elegirImagenes(...)`.
8. Sin elegidas → `{ ok: true, enviadas: [], fallidas: 0, restantes: 0, motivo: "sin_nuevas" }`.
9. Por cada elegida, **una tras otra** (no en paralelo: deben llegar en orden):
   - de prueba: `guardarRespuestaDePrueba({ organizationId, conversationId, text: textoDePrueba(album.nombre, imagen.pie) })`;
   - real: `const leida = await leerImagen(...)`; si da `null`:
     `console.error("[076] falta el archivo", id)`, `fallidas++` y sigue con
     la siguiente (aunque sea la primera). Si no, con
     `const { data, mimeType } = leida`:
     `escribirEnHilo({ organizationId, conversationId, bot: true }, () => sendMediaMessage({ conversationId, organizationId, file: { data, mimeType, fileName: \`imagen.${extensionDe(mimeType)}\` }, caption: imagen.pie ?? undefined, aiGenerated: true }))`;
   - si salió: inserta la fila de `imagen_envio` con su `messageId`.
   - si lanza `SendError`: **deja de enviar**. Si aún no salió ninguna,
     devuelve el error (tabla de abajo). Si ya salió alguna, `fallidas++` y
     devuelve `ok: true` con lo enviado.
   - cualquier otro error se relanza (la ruta lo convierte con
     `errorEscrituraHilo`).

| `SendError.code` | Respuesta |
|---|---|
| `window_closed`, `message_limit`, `sandbox_violation` | 409, el mismo código |
| los demás | 502, el mismo código |

### `perfil.ts`

```ts
export type BotImagenes = {
  maxPorEnvio: number;
  albumes: { id: string; nombre: string; cuando: string | null; cantidad: number }[];
};

/** `null` con la herramienta apagada, sin álbumes activos con imágenes, o si falla la lectura. */
export async function imagenesParaPerfil(organizationId: string, tools: readonly string[] | null | undefined): Promise<BotImagenes | null>;
```

Con la herramienta apagada **no toca la base**. Un fallo de lectura se
registra con `console.error("[076] …")` y devuelve `null`: el perfil es lo que
deja al cerebro contestar y las imágenes son opcionales (mismo criterio que
`agendaParaPerfil`).

`serializeBotProfile` gana un quinto parámetro `imagenes: BotImagenes | null = null`
y añade `...(imagenes ? { imagenes } : {})`.

### `sendMediaMessage`

Parámetro nuevo `aiGenerated?: boolean`. En las **dos** llamadas a
`persistOutbound` de esa función (la del envío correcto y la del `catch`):
`aiGenerated: input.aiGenerated` y
`origin: input.aiGenerated ? "ai" : "operator"`. Quien no lo pasa obtiene lo
de hoy.

## 7. Permisos

| Acción | Quién |
|---|---|
| Ver, crear, editar y borrar álbumes e imágenes; ver el binario | `session.politica["agente.conocimiento.editar"] === "organizacion"` (la misma condición de `src/app/api/kb/route.ts`) |
| Encender «Enviar imágenes» | `agente.perfil.editar` (ya lo controla `src/app/api/agent/profile/route.ts`) |
| `POST /api/bot/images`, `GET /api/bot/profile` | la llave del cerebro (`requireBotKey`) |

Sin permiso: 403 `forbidden`. Un álbum o una imagen de otra organización: 404.

## 8. Pantalla

En `agent-client.tsx`, dentro de la rejilla, después de `<KbSection … />`:

```tsx
<div className="lg:col-span-2">
  <ImagenesSection puedeEditar={puedeEditarKb} herramientaEncendida={profile.tools.includes("imagenes")} />
</div>
```

`ImagenesSection`:

- Título «Imágenes» y una línea: «Fotos que el agente puede enviar cuando un
  cliente las pide. Agrúpalas por servicio.».
- Si `herramientaEncendida` es `false` y hay alguna imagen: aviso ámbar «El
  agente no las enviará hasta que enciendas «Enviar imágenes» en las
  herramientas de arriba.».
- Botón «Nuevo álbum» → `<dialog>` con Nombre y «Cuándo enviarlas».
- Un `<AlbumCard />` por álbum. Vacío: «Aún no hay álbumes. Crea uno por
  servicio: «Diseño de sonrisa», «Ortodoncia»…».
- Sin `puedeEditar`: la sección no se pinta.

`AlbumCard`:

- Cabecera: nombre, «{n} imágenes», interruptor «Enviar» (el `Switch`
  compartido que ya usa la pantalla), «Editar» y «Borrar álbum» (con
  confirmación: «Se borran sus {n} imágenes. Las ya enviadas siguen en sus
  chats.»).
- «Cuándo enviarlas», en texto gris.
- Subida: casilla «Tengo permiso para compartir estas imágenes con clientes»
  + botón «Subir imágenes» (un `<input type="file" multiple accept="image/jpeg,image/png,image/webp">`)
  + la tarjeta entera acepta arrastrar. El botón está deshabilitado sin la
  casilla. Los archivos se suben **uno por uno**; debajo, una línea por cada
  rechazado: «foto.heic — Formato no admitido. Usa JPEG, PNG o WebP.».
- Rejilla de miniaturas (`<img src="/api/agent/imagenes/{id}/archivo">`,
  `loading="lazy"`, `alt` = el pie o «Imagen {n}»). Bajo cada una: el pie en
  un `<input>` que guarda al salir (`blur`) o con Enter; «↑», «↓» y «Borrar».
- Con 30 imágenes: el botón de subir se deshabilita y dice «Llegaste a 30».

Accesibilidad: todo alcanzable con teclado; los botones de icono llevan
`aria-label`; el foco vuelve al botón que abrió un diálogo.

## 9. Pruebas

| Qué | Dónde |
|---|---|
| `sniffImagenMime`, `elegirImagenes`, `textoDePrueba` | `tests/unit/banco-imagenes-lib.test.ts` |
| Rutas de sesión: permisos, códigos, subida | `tests/unit/banco-imagenes-api.test.ts` |
| `enviarImagenesPorElCerebro`: cada salida de § 6 | `tests/unit/banco-imagenes-envio.test.ts` |
| `POST /api/bot/images`: llave, cuerpo, mapeo de códigos | `tests/unit/bot-images.test.ts` |
| Perfil con y sin herramienta | `tests/unit/bot-profile.test.ts` (existente) |
| Catálogo de herramientas | `tests/unit/roles-como-datos.test.ts`, `tests/unit/openapi.test.ts` (existentes) |
| `sendMediaMessage` con `aiGenerated` | `tests/unit/responder-citando.test.ts` (existente; es la que simula el `insert` del mensaje) |
| De punta a punta, con el wa-mock | `scripts/e2e-banco-imagenes.mjs` |

Las pruebas unitarias no usan Postgres: simulan `@/lib/db` con `vi.mock`,
como las demás del repo.

## 10. Riesgos

| Riesgo | Qué se hace |
|---|---|
| **Disco**: cada envío guarda una copia del archivo. 300 KB × 1 000 envíos ≈ 300 MB. | Tope de 10 por conversación al día. Recomendar imágenes de menos de 500 KB en la pantalla. Si crece, la mejora es reutilizar el `wa_media_id` de Graph (tarea futura; no cambia el contrato). |
| Una imagen muestra a un paciente sin su permiso. | Casilla obligatoria con constancia de quién subió. El CRM no puede verificar más. |
| El cerebro reintenta y manda de más. | No repite imágenes en 30 días y hay tope diario. |
| Dos peticiones simultáneas mandan la misma imagen. | Aceptado: el cerebro procesa un turno a la vez por conversación. |
| El modelo inventa un `albumId`. | 404 `album_no_encontrado` con un mensaje que le dice que relea el perfil. |
| HEIC (fotos de iPhone) no es admitido por WhatsApp. | Se rechaza al subir con un mensaje claro. |
| Choque de número de migración con la 075. | Tarea O01. |

## 11. Salida a Oral 10

1. Desplegar (la herramienta no se enciende sola: nada cambia).
2. Probar con imágenes de ejemplo, por WhatsApp desde un número propio (no
   hay una conversación de prueba donde escribir a mano).
3. Publicar la imagen de Nea que conoce la herramienta (el mismo encargo que
   la 075: una sola imagen con los dos cambios).
4. La clínica sube sus fotos reales y marca el permiso.
5. Encender «Enviar imágenes» y probar por WhatsApp desde un número propio.
6. Vuelta atrás: apagar la herramienta. No hace falta redesplegar.

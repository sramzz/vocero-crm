# 076 — Plan

Spec: [spec.md](spec.md) · Contrato: [contracts/banco-imagenes.md](contracts/banco-imagenes.md)
· Tareas: [tasks.md](tasks.md)

> **20 de diciembre de 2026.** El diseño no cambió. Cambió cómo se verifica:
> ninguna tarea pide mirar la pantalla; cada criterio tiene una prueba
> unitaria o una comprobación de guion E2E (§ 9 y § 12). Las referencias al
> código se revisaron contra `d32b3e9` (la 072 terminada), que cambió el
> envío de adjuntos: ver § 6, «Cuando Meta no contesta».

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
| `src/components/agent/imagenes-section.tsx` | La sección: álbumes. Exporta también `avisoHerramienta` (puro), para probar el aviso sin navegador. |
| `src/components/agent/album-card.tsx` | Un álbum: subida, rejilla, pie, orden. Exporta también `DialogoAlbum` (crear y editar, lo usan la sección y la tarjeta) y `rechazoEnNavegador` (puro). |
| `drizzle/00NN_banco_de_imagenes.sql` | Migración (el número lo pone Drizzle: el siguiente libre; hoy, `0047`). |
| `tests/unit/banco-imagenes-*.test.ts` (diez archivos) y `tests/unit/bot-images.test.ts` | Pruebas unitarias: la lista, en § 9. |
| `scripts/e2e-banco-imagenes.mjs`, `tests/e2e/us-banco-imagenes.md` | Guion E2E del banco por API y del cerebro (§ 12.2). |
| `scripts/e2e-banco-imagenes-pantalla.mjs`, `tests/e2e/us-banco-imagenes-pantalla.md` | Guion E2E de la pantalla, con navegador (§ 12.3). |

### Que cambian

| Archivo | Cambio |
|---|---|
| `src/lib/db/schema.ts`, `src/lib/db/ids.ts` | Tres tablas y tres prefijos (§ 4). |
| `src/lib/agent-roles.ts` | Clave `imagenes` en `ClaveHerramienta` y en `HERRAMIENTAS`, con `optativa: true`. |
| `src/server/inbox/send.ts` | `sendMediaMessage` acepta `aiGenerated?: boolean`. |
| `src/server/bot/profile.ts`, `src/app/api/bot/profile/route.ts` | Bloque `imagenes` en el perfil. |
| `src/components/agent/agent-client.tsx` | Monta `<ImagenesSection />`. |
| `docs/openapi.json` | Ruta nueva y bloque nuevo. |
| `package.json` | Guiones `test:e2e:banco-imagenes` y `test:e2e:banco-imagenes-pantalla`. |
| `tests/unit/roles-como-datos.test.ts`, `tests/unit/responder-citando.test.ts`, `tests/unit/bot-profile.test.ts` | Casos nuevos y la lista de claves del catálogo. `tests/unit/openapi.test.ts` no cambia: ya compara el `enum` con el catálogo y las rutas con el documento. |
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
- Migración: `drizzle-kit generate --name banco_de_imagenes`. Es solo `CREATE
  TABLE` + índices + claves, sin SQL añadido; lo único que se hace a mano es
  poner los índices antes de las claves foráneas que los usan (T05).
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
- **`leerImagen`**: `readMediaFile` dentro de un `try`. Si el archivo no
  está (`ENOENT`), `null`: es una imagen perdida. Cualquier otro fallo del
  almacenamiento (permisos, disco) **no** es una imagen perdida: se registra
  con `console.error("[076] no se pudo leer el archivo de la imagen", id, …)`
  y se lanza `ErrorLecturaImagen`. Quien llama no lo toma por un 404: la ruta
  del archivo responde 500, y el envío lo trata como «cualquier otro error»
  (abajo).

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
   - si lanza `SendError`: **deja de enviar** (las elegidas que faltan no se
     intentan). Si es `meta_unavailable` con `message === MENSAJE_TIEMPO_AGOTADO`
     (Meta no contestó: la imagen pudo haber salido), antes inserta su fila
     de `imagen_envio` con `messageId: err.messageId ?? null`: cuenta para el
     tope y no se repite. Después: si aún no salió ninguna, devuelve el
     error (tabla de abajo); si ya salió alguna, `fallidas++` y devuelve
     `ok: true` con lo enviado.
   - cualquier otro error (también `EscrituraHiloError`, cuando una persona
     toma la conversación entre dos imágenes): si aún no salió ninguna, se
     relanza (la ruta lo convierte con `errorEscrituraHilo`); si ya salió
     alguna, deja de enviar, `fallidas++` y devuelve `ok: true` con lo
     enviado (si no es `EscrituraHiloError`, antes
     `console.error("[076] error tras enviar", err)`). **Regla**: en cuanto
     sale una imagen, la respuesta es 200.
   - anotar no puede cambiar la respuesta: si la imagen salió y el `insert`
     de `imagen_envio` falla, se registra
     (`"[076] la imagen salió pero no se pudo anotar el envío"`) y la imagen
     cuenta como enviada; si Meta no contestó y el `insert` falla, se
     registra (`"[076] la imagen en duda no se pudo anotar"`) y la respuesta
     sigue siendo la del tiempo agotado, no un 500.
   - `restantes` = el de `elegirImagenes` más las elegidas que no salieron,
     salvo la que quedó anotada por tiempo agotado.

| `SendError.code` | Respuesta |
|---|---|
| `window_closed`, `message_limit`, `sandbox_violation` | 409, el mismo código |
| los demás | 502, el mismo código |

En las dos filas, `message` es el del `SendError`.

#### Cuando Meta no contesta (072)

Comprobado el 20 de diciembre contra `d32b3e9`, con una prueba de borrador
sobre `tests/unit/responder-citando.test.ts`. Desde la 072, toda llamada a
Meta tiene un límite, y `sendMediaMessage` ya traduce el tiempo agotado a un
`SendError` que existe:

| Dónde se cuelga | Límite | Lo que `sendMediaMessage` lanza | Respuesta si es la 1.ª imagen | Si ya salió alguna |
|---|---|---|---|---|
| Subir el archivo (`uploadGraphMedia`, `src/server/whatsapp/media.ts`) | 60 s (`META_TIEMPO_LIMITE_ARCHIVOS_MS`) | `SendError("upload_failed", "No se pudo subir el adjunto a WhatsApp")`: el `MetaApiError` con `tiempoAgotado` cae en la rama de «no se pudo subir» del `catch` | 502 `upload_failed`, deja de enviar | 200, `fallidas + 1`, deja de enviar |
| Enviar el mensaje (`callGraphSend`, `src/server/inbox/send.ts`) | 15 s (`META_TIEMPO_LIMITE_MS`) | `SendError("meta_unavailable", MENSAJE_TIEMPO_AGOTADO)` | 502 `meta_unavailable`, `message` = `MENSAJE_TIEMPO_AGOTADO`; la imagen queda anotada en `imagen_envio`; deja de enviar | 200, `fallidas + 1`, la imagen queda anotada, deja de enviar |

En los dos casos `sendMediaMessage` guarda antes la burbuja fallida
(`status: "failed"`, con el `error`) y el `SendError` lleva su `messageId`:
`escribirEnHilo` confirma esa burbuja y relanza el error. Lo único nuevo de
la 076 es la fila de `imagen_envio` del segundo caso (paso 9). Las pruebas
lo fijan (T03, T15, T16 y el guion, `N2.3`).

**Decidido el 20 de diciembre** (lo decidió el orquestador de la revisión;
el dueño lo confirma):

1. **Una imagen en duda cuenta como enviada.** Con `meta_unavailable` por
   tiempo agotado, la imagen **pudo haber llegado** al cliente (el wa-mock
   lo reproduce: la anota y luego no contesta). Se anota igual en
   `imagen_envio`, con el `messageId` de la burbuja fallida: cuenta para el
   tope de 24 h y no se vuelve a mandar (E2). El contrato le dice al
   cerebro que ese 502 significa «pudo haber salido: no la vuelvas a pedir
   en este turno». Sin códigos nuevos. Un `upload_failed` no se anota: si
   la subida no terminó, la imagen no pudo salir.
2. **Tras un tiempo agotado no se intenta nada más.** Ya era así: cualquier
   `SendError` (y los dos tiempos agotados lo son) corta el bucle del paso
   9; las elegidas que faltan no se intentan, no cuentan en `fallidas` y
   siguen en `restantes`. **Cuánto puede tardar la ruta**: lo normal es
   menos de un segundo. En el peor caso, cada imagen espera hasta 60 s la
   subida y 15 s el envío (75 s), y mientras tanto `escribirEnHilo` tiene la
   conversación bloqueada (como hoy un adjunto de la bandeja). Como un
   tiempo agotado corta, el peor caso son tres imágenes lentas pero
   aceptadas: 3 × 75 s = 3 min 45 s, más la espera si en ese momento
   alguien envía un adjunto en la misma conversación. Lo dice
   [nea.md](nea.md).
3. **En cuanto sale una imagen, la respuesta es 200.** Si una persona toma
   la conversación **entre** dos imágenes, `escribirEnHilo` lanza
   `EscrituraHiloError` en la segunda: la ruta deja de enviar y responde 200
   con lo que salió (`fallidas + 1`). Lo mismo con cualquier otro error
   tras la primera. 409 `ai_paused` queda para cuando no salió ninguna.

**Pendiente del dueño** (no cambia lo que se construye):

4. **Mayúsculas con acento.** El índice `album_imagenes_org_nombre_uq` usa
   `lower(nombre)`, como `sede_org_nombre_uq`. En el Postgres de esta máquina
   (locale `C`, comprobado el 20 de diciembre: `lower('DISEÑO')` da
   `diseÑo`) «DISEÑO DE SONRISA» y «Diseño de sonrisa» **no** chocan; solo
   chocan las que difieren en letras sin acento. El Postgres de Oral 10 puede
   tener otro locale: O03 lo mira, sin escribir nada. Las pruebas usan
   variaciones sin acento para dar el mismo resultado en los dos.
   **Mirado el 25 de diciembre de 2026**: la base de Oral 10 tiene locale
   `en_US.utf8` y `lower('DISEÑO')` da `diseño`: allí esos dos nombres **sí**
   chocan.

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
  Con una sola imagen el contador dice «1 imagen» y la confirmación «Se
  borra su imagen. Las ya enviadas siguen en sus chats.»; con el álbum
  vacío, «Se borra el álbum. No tiene imágenes.» (`cuentaDeImagenes` y
  `avisoDeBorrarAlbum`, en `src/lib/banco-imagenes.ts`).
- «Cuándo enviarlas», en texto gris.
- Subida: casilla «Tengo permiso para compartir estas imágenes con clientes»
  + botón «Subir imágenes» (un `<input type="file" multiple accept="image/jpeg,image/png,image/webp">`)
  + la tarjeta entera acepta arrastrar. El botón está deshabilitado sin la
  casilla. Los archivos se suben **uno por uno**; debajo, una línea por cada
  rechazado: «foto.heic — Formato no admitido. Usa JPEG, PNG o WebP» (el
  mensaje va tal cual, sin punto final, como el del servidor).
- Rejilla de miniaturas (`<img src="/api/agent/imagenes/{id}/archivo">`,
  `loading="lazy"`, `alt` = el pie o «Imagen {n}»). Bajo cada una: el pie en
  un `<input>` que guarda al salir (`blur`) o con Enter; «↑», «↓» y «Borrar».
- Con 30 imágenes: el botón de subir se deshabilita y a su lado aparece el
  texto «Llegaste a 30». El botón **conserva** su nombre «Subir imágenes»
  (el guion lo busca por él).

Accesibilidad: todo alcanzable con teclado; los botones de icono llevan
`aria-label`; el foco vuelve al botón que abrió un diálogo.

### Anclas para el guion de la pantalla

El guion (§ 12.3) encuentra cada cosa por su rol y su nombre accesible. No
son textos nuevos en pantalla: son los nombres que ya da este apartado, más
tres `aria-label` de agrupación. Se escriben **exactamente** así:

| Qué | Marcado |
|---|---|
| La sección | `<section aria-label="Imágenes">` alrededor de la tarjeta |
| Un álbum | `<section aria-label={\`Álbum ${album.nombre}\`}>` como raíz de `AlbumCard` |
| Diálogo de crear / editar | `<dialog aria-label="Nuevo álbum">` o `"Editar álbum"`, abierto con `showModal()`; campos con `<label>` «Nombre» y «Cuándo enviarlas» (la ayuda va fuera del `<label>`: el nombre accesible es exactamente ese); botones «Guardar» y «Cancelar»; el error del servidor en `<p role="alert">` |
| Contador | el texto `{n} imágenes` (`1 imagen` con una sola: `cuentaDeImagenes`) |
| Pausar | `<Switch label="Enviar" …/>` dentro del álbum |
| Editar y borrar el álbum | botones «Editar» y «Borrar álbum» dentro del álbum |
| Confirmaciones | `window.confirm(texto)`, como «Cargar el rol» en `agent-client.tsx`, con los textos de arriba |
| Permiso | `<input type="checkbox">` dentro de un `<label>` con el texto de la casilla |
| Subir | botón «Subir imágenes» que abre un `<input type="file" multiple accept="image/jpeg,image/png,image/webp" class="sr-only">`; los dos deshabilitados sin la casilla o con 30 |
| Aviso al soltar sin permiso | `<p role="alert">Marca primero que tienes permiso para compartirlas.</p>` |
| Rechazos | `<ul aria-label="Imágenes rechazadas">`, un `<li>` por archivo: `{nombre} — {mensaje}` |
| Rejilla | `<ul aria-label="Imágenes del álbum">`, un `<li>` por imagen |
| Pie | `<input aria-label={\`Pie de la imagen ${posición}\`}>` (posición desde 1) |
| Orden y borrar | botones con `aria-label` «Subir en el orden», «Bajar en el orden», «Borrar imagen» |

## 9. Pruebas

| Qué | Dónde |
|---|---|
| `sniffImagenMime`, `elegirImagenes`, `textoDePrueba`, `extensionDe`, límites | `tests/unit/banco-imagenes-lib.test.ts` |
| Prefijos, índices y claves foráneas del esquema | `tests/unit/banco-imagenes-esquema.test.ts` |
| Esquemas Zod (`validacion.ts`) | `tests/unit/banco-imagenes-validacion.test.ts` |
| Álbumes en el servidor (`banco.ts`) | `tests/unit/banco-imagenes-albumes.test.ts` |
| Imágenes en el servidor (`banco.ts`) | `tests/unit/banco-imagenes-imagenes.test.ts` |
| Rutas de sesión de álbumes | `tests/unit/banco-imagenes-rutas-albumes.test.ts` |
| Rutas de sesión de imágenes (subida, edición, archivo) | `tests/unit/banco-imagenes-rutas-imagenes.test.ts` |
| `enviarImagenesPorElCerebro`: cada salida de § 6 | `tests/unit/banco-imagenes-envio.test.ts` |
| `imagenesParaPerfil` | `tests/unit/banco-imagenes-perfil.test.ts` |
| La pantalla, dibujada en el servidor (`renderToStaticMarkup`) | `tests/unit/banco-imagenes-pantalla.test.ts` |
| `POST /api/bot/images`: llave, cuerpo, mapeo de códigos | `tests/unit/bot-images.test.ts` |
| Perfil con y sin el bloque | `tests/unit/bot-profile.test.ts` (existente) |
| Catálogo de herramientas | `tests/unit/roles-como-datos.test.ts`, `tests/unit/openapi.test.ts` (existentes) |
| `sendMediaMessage` con `aiGenerated`, y Meta sin respuesta al subir o enviar | `tests/unit/responder-citando.test.ts` (existente; es la que simula el `insert` del mensaje y `uploadGraphMedia`) |
| El banco por API y el cerebro, de punta a punta con el wa-mock | `scripts/e2e-banco-imagenes.mjs` (§ 12.2) |
| La pantalla y el hilo, con Playwright | `scripts/e2e-banco-imagenes-pantalla.mjs` (§ 12.3) |

Las pruebas unitarias no usan Postgres: simulan `@/lib/db` con `vi.mock`,
como las demás del repo. Qué prueba cubre cada criterio de la spec: la tabla
de trazabilidad de [tasks.md](tasks.md#trazabilidad).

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

Las tareas O01–O04 de [tasks.md](tasks.md#fase-8--salida-a-oral-10) dicen
quién hace cada paso y qué aprobación necesita.

## 12. Guiones E2E

Dos guiones, contra la app local con los mocks (`WA_MOCK_ENABLED=true`). Los
dos se pueden correr **dos veces seguidas sobre la misma base**: no suponen
nada del estado inicial (§ 12.1, «Repetible»). Cada comprobación es un
`ok(etiqueta, condición, detalle)`; la etiqueta **empieza por el
identificador del criterio** (`B1.1`, `E3.2`, `N2.3`…), tal como lo escribe
este apartado, para que la verificación la busque con `grep`. Las etiquetas
sin identificador son de preparación.

Los identificadores son los de la tabla de trazabilidad de
[tasks.md](tasks.md#trazabilidad): `B`, `E` y `N` parten las historias de la
spec en sus resultados observables; `R1`–`R6` son las reglas de la spec;
`P7` y `P8` son lo que piden § 7 (permisos) y § 8 (pantalla) de este plan.

### 12.1 Lo común

Copiado de `scripts/e2e-meta-lenta.mjs`, tal cual:

- la guarda «solo local» (`const local = (url) => …` y su `if`, que exige
  `WA_MOCK_ENABLED=true` y una `DATABASE_URL` local);
- `ok`, `sleep`, `until` y los contadores `failures` / `checks`;
- `asumir` (tomar el hilo) y `devolverALaIA` (devolverlo a la IA);
- `colgar(ids)` (`POST /api/dev/wa-mock/revisar` con `{ colgadas: ids }`) y
  `medir(promesa)`;
- el final: `console.log(\`\n${checks - failures}/${checks} comprobaciones OK\`)`
  y `process.exit(failures === 0 ? 0 : 1)`, fuera del `finally`.

Lo propio, en los dos guiones:

```js
import postgres from "postgres";
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const BOT_KEY = process.env.BOT_API_KEY ?? "";
const PN = "PN-076-BANCO";
const RUN = Date.now().toString(36);
const D = String(Date.now() % 100000).padStart(5, "0");
/** Un teléfono por persona y por corrida (12 dígitos, Colombia): ninguna corrida hereda los envíos de otra. */
const tel = (n) => `57300${D}${String(n).padStart(2, "0")}`;
const MENSAJE = "Meta no respondió a tiempo. Pudo haber salido: revisa la conversación antes de reenviar.";
// El PNG de 1×1 (70 bytes) que ya usa el quickstart.
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const PNG = Buffer.from(PNG_B64, "base64");
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(12)]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(4)]);
const HTML = Buffer.from("<html><script>alert(1)</script></html>");
/** 5 MB + 1 byte que empieza como PNG: falla por tamaño, no por formato. */
const GRANDE = Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(5 * 1024 * 1024 + 1 - 8)]);
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {}, connection: { TimeZone: "UTC" } });
```

Ayudas (en los dos):

```js
/** Como `api` de e2e-meta-lenta (60 s de espera; JSON). */
async function api(path, opts = {})                      // → { status, json }
/** Sube bytes crudos a un álbum. */
async function subir(albumId, bytes, { tipo = "image/png", autorizo = true } = {})
// req.fetch(`${BASE}/api/agent/imagenes/albumes/${albumId}/imagenes${autorizo ? "?autorizo=1" : ""}`,
//   { method: "POST", headers: { origin: BASE, "content-type": tipo }, data: bytes, failOnStatusCode: false, timeout: 60000 })
//   → { status, json }
/** Lo que hace un cerebro: con la llave, sin sesión. */
async function bot(path, cuerpo, { llave = BOT_KEY } = {})
// fetch(`${BASE}${path}`, { method: cuerpo === undefined ? "GET" : "POST",
//   headers: { "content-type": "application/json", ...(llave ? { "x-api-key": llave } : {}) },
//   body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo), signal: AbortSignal.timeout(60000) })
//   → { status, json, ms }
const enviarImagenes = (conversationId, albumId, cantidad) =>
  bot("/api/bot/images", { conversationId, albumId, ...(cantidad === undefined ? {} : { cantidad }) });
const albumes = async () => (await api("/api/agent/imagenes")).json?.albumes ?? [];
/** Las imágenes que salieron hacia un teléfono, en orden. */
const imagenesA = async (telefono) =>
  ((await api("/api/dev/wa-mock/outbox")).json?.outbox ?? []).filter((m) => m.type === "image" && m.to === telefono);
const subidas = async () => (await api("/api/dev/wa-mock/outbox")).json?.uploads ?? [];
/** Escribe por el wa-mock y devuelve la conversación (por el nombre del contacto). */
async function conversacionDe(nombre, telefono)
// POST /api/dev/wa-mock/inbound { phoneNumberId: PN, from: telefono, name: nombre, text: `hola ${RUN}` }
// y `until` que GET /api/conversations traiga la de `contact.name === nombre`.
const mensajesDe = async (conversationId) =>
  (await api(`/api/conversations/${conversationId}/messages`)).json?.messages ?? [];
const sinEnlaces = (valor) => !/https?:|\/api\/|dev-media|data:/.test(JSON.stringify(valor ?? null));
```

**Preparación** (en los dos, en este orden):

1. Entrar como en `e2e-meta-lenta`, paso 1 (`e2e@vocero.test`):
   `ok("registro o login del propietario", …)`.
2. `ok("el wa-mock no tiene números colgados al empezar", (await colgar([])).status === 200)`.
3. `PUT /api/settings/whatsapp` con
   `{ wabaId: "WABA-076-BANCO", phoneNumberId: PN, token: "tok-076-banco" }`:
   `ok("WhatsApp conectado contra el wa-mock", status === 200)`.
4. `POST /api/agent/profile/preset` con `{ role: "calificador" }` (el
   perfil ya existe: lo crea el registro del propietario; sin él, la ruta
   da 404) y `PUT /api/agent/profile` con `{ enabled: false }`:
   `ok("el perfil del agente existe y el interruptor queda apagado", los dos 200)`.
   Con el interruptor apagado el CRM no despacha a ningún cerebro: el guion
   hace de cerebro.
5. Borra **todos** los álbumes (`DELETE` de cada `albumes()`), y con `sql`
   `DELETE FROM organization WHERE id LIKE 'org_e2e076_%'`:
   `ok("no quedan álbumes de una corrida anterior", (await albumes()).length === 0)`.

**Repetible**: cada corrida usa teléfonos nuevos (`tel`), borra los álbumes
al empezar y deja la herramienta, el interruptor y el wa-mock como los
encontró (`finally`: `colgar([])`, borrar `org_e2e076_%` y los archivos que
escribió a mano en `MEDIA_DIR`, `sql.end()`, cerrar el navegador). Las conversaciones de corridas anteriores se quedan:
ninguna comprobación las cuenta.

### 12.2 `scripts/e2e-banco-imagenes.mjs` (B, E, N, R)

Sin navegador: el contexto es
`await request.newContext({ extraHTTPHeaders: { "x-forwarded-for": \`10.76.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}\` } })`
(`import { request } from "playwright"`), y `api` usa ese contexto (la
cookie de sesión queda en él). Datos:

```js
const A = { nombre: "Diseño de sonrisa", cuando: "Cuando pregunten por resultados o por el antes y después", pies: ["Caso 1", "Caso 2", "Caso 3", null] };
const L = { nombre: "La clínica", cuando: null, pies: ["Recepción"] };
const O = { nombre: "Ortodoncia", cuando: null, pies: [] };
const M = { nombre: "Muchas", cuando: null, pies: ["M1", "M2", "M3", "M4", "M5", "M6", "M7", "M8", "M9", "M10"] };
const P = { ana: 1, beto: 2, carla: 3, dora: 4, eva: 5, fede: 6, gabi: 7, hugo: 8 }; // nombre: `${Clave} 076 ${RUN}`
```

Todo va dentro de `try { … } catch (err) { ok("el guion corre sin excepciones", false, err?.stack) } finally { … }`.

**1 · El banco por API** [B1–B6, R2.1, R3, R6]

1. `POST /api/agent/imagenes/albumes` con `A` →
   `ok("B1.1 crear un álbum con nombre y «Cuándo enviarlas» → 201", status === 201 && album.nombre === A.nombre && album.cuando === A.cuando && album.activo === true && album.imagenes.length === 0)`.
   Crea `L`, `O` y `M`: `ok("B1.1 se crean los demás álbumes de prueba", las tres 201)`.
2. `{ nombre: "x".repeat(61) }` y `{ nombre: "Largo", cuando: "x".repeat(301) }` →
   `ok("B1.1 un nombre de 61 caracteres o un «Cuándo» de 301 → 422", las dos 422 invalid_body)`.
   `{ nombre: "  Espacios  ", cuando: "   " }` →
   `ok("B1.1 los textos se recortan y un «Cuándo» vacío se guarda como null", 201 && nombre === "Espacios" && cuando === null)`;
   bórralo.
3. `{ nombre: "diseño DE sonrisa" }` →
   `ok("B1.2 el mismo nombre con otra capitalización → 409 duplicado", 409 && code === "duplicado")`.
   `PATCH /api/agent/imagenes/albumes/{L}` con `{ nombre: "diseño de SONRISA" }` →
   `ok("B1.2 renombrar a un nombre ya usado → 409 duplicado", …)`.
   Las variaciones solo cambian letras sin acento: en una base con locale `C`
   (la de esta máquina), `lower('DISEÑO')` deja la `Ñ` en mayúscula. Ver § 6,
   «Pendiente del dueño», punto 4.
4. Crea `Relleno 1` … `Relleno 16` (20 en total) y después `Relleno 17` →
   `ok("B1.3 con 20 álbumes, el siguiente → 409 limite", los 16 primeros 201 && el último 409 limite)`.
   Borra los rellenos.
5. Sube 4 `PNG` a `A`, 1 a `L` y 10 a `M` (en ese orden; los pies, en el paso 9).
   Con la primera de `A`:
   `ok("B2.3 un PNG → 201 con mimeType image/png y su tamaño", 201 && imagen.mimeType === "image/png" && imagen.fileSize === PNG.length && imagen.pie === null)`.
6. Crea el álbum `Formatos`. `JPEG` y `WEBP` →
   `ok("B2.3 un JPEG y un WebP → 201 con su tipo", "image/jpeg" y "image/webp")`.
   `HTML` con `tipo: "image/png"` →
   `ok("R3.1 un HTML declarado image/png → 422 formato", …)`.
   `PNG` con `tipo: "text/plain"` →
   `ok("R3.2 un PNG declarado text/plain → 201 image/png", …)`.
   `GRANDE` → `ok("B2.4 más de 5 MB → 413 tamano", …)`.
   `Buffer.alloc(0)` → `ok("B2.4 un cuerpo vacío → 422 vacio", …)`.
   `PNG` con `autorizo: false` →
   `ok("B3.1 sin ?autorizo=1 → 422 sin_autorizacion y no se guarda nada", 422 && code === "sin_autorizacion" && el álbum sigue con 3 imágenes)`.
7. Con `sql`: `SELECT autorizada_por_user_id, extract(epoch from (now() at time zone 'utc') - created_at) AS segundos FROM imagen_banco WHERE id = {primera de A}`
   y `SELECT id FROM "user" WHERE email = 'e2e@vocero.test'` →
   `ok("B3.2 queda quién la subió y cuándo", autorizada_por_user_id === id del usuario && segundos < 600)`.
   `org = (SELECT organization_id FROM album_imagenes WHERE id = {A})`;
   `readFileSync(path.resolve(process.env.MEDIA_DIR ?? "./.dev-media", org, idPrimera))` →
   `ok("R6.1 el archivo vive en MEDIA_DIR/<organización>/<id>, con sus bytes", Buffer.compare(archivo, PNG) === 0)`.
8. `req.fetch(\`${BASE}/api/agent/imagenes/${idPrimera}/archivo\`)` →
   `ok("R2.1 el binario se sirve con sesión, con su tipo, nosniff y sandbox", status 200 && content-type "image/png" && x-content-type-options "nosniff" && content-security-policy contiene "sandbox" && cache-control "private, max-age=3600" && los bytes son PNG)`.
   Con otro contexto sin sesión (`request.newContext()`) →
   `ok("R2.1 sin sesión, el binario → 401", …)`.
9. `PATCH /api/agent/imagenes/{id}` con `{ pie }` a cada imagen de `A`, `L`
   y `M`, con el pie de su posición en los datos (`A`: «Caso 1», «Caso 2»,
   «Caso 3»; la cuarta, `null`, no se toca; `L`: «Recepción»; `M`: «M1» a
   «M10»); `GET` →
   `ok("B4.1 los pies se guardan y se leen igual", los pies de A en orden son ["Caso 1", "Caso 2", "Caso 3", null])`.
   A la cuarta de `A`, `{ pie: "" }` → `pie === null`; `{ pie: "x".repeat(301) }` → 422:
   `ok("B4.1 un pie vacío se guarda como null y uno de 301 → 422", …)`.
10. `{ mover: "arriba" }` a la primera de `A` →
    `ok("B5.1 subir la primera no cambia el orden", 200 && mismo orden)`.
    `{ mover: "abajo" }` a la primera → segunda; `{ mover: "arriba" }` a esa misma →
    `ok("B5.1 bajar la primera la deja segunda, y subirla la devuelve", …)`.
11. `PATCH` de `L` con `{ activo: false }` y luego `{ activo: true }` →
    `ok("B6.1 pausar un álbum lo deja en activo:false y reanudarlo, en true", …)`.
12. `DELETE /api/agent/imagenes/{la JPEG de Formatos}` →
    `ok("B6.2 borrar una imagen quita su fila y su archivo; otra vez → 404", 200 && no está en la lista && existsSync de su archivo es false && un segundo DELETE da 404)`.
13. Crea `Treinta` y súbele 30 `PNG`; la 31 →
    `ok("B2.6 la imagen 31 de un álbum → 409 limite", …)`.
    Anota sus ids; `DELETE` del álbum →
    `ok("B6.3 borrar un álbum borra sus imágenes y sus archivos", 200 && (SELECT count(*) FROM imagen_banco WHERE album_id = …) === 0 && ninguno de los 30 archivos existe)`.
    `DELETE` otra vez →
    `ok("B6.3 borrar un álbum que no existe → 404", …)`. Borra `Formatos`.

**2 · El perfil y la herramienta** [E5, N1, R2.2]

1. `ana = await conversacionDe(\`Ana 076 ${RUN}\`, tel(P.ana))`;
   `ok("la conversación de Ana entra con la IA activa", await devolverALaIA(ana.id))`.
2. `UPDATE agent_profile SET tools = NULL WHERE organization_id = ${org}` →
   `ok("E5.1 un perfil que nunca la activó no la trae: ni en Agente ni en el perfil del cerebro", GET /api/agent/profile → profile.tools sin "imagenes" && bot GET /api/bot/profile → profile.tools sin "imagenes" && !("imagenes" in json))`.
3. `POST /api/agent/profile/preset` `{ role: "calificador" }` →
   `ok("E5.2 «Cargar el rol» la enciende", GET /api/agent/profile → tools incluye "imagenes")`.
4. `perfil = (await bot("/api/bot/profile")).json` →
   `ok("N1.1 el perfil trae los álbumes activos con imágenes, en orden de creación", perfil.imagenes.maxPorEnvio === 3 && albumes.map((a) => [a.id, a.nombre, a.cuando, a.cantidad])` igual a `[[A.id, A.nombre, A.cuando, 4], [L.id, L.nombre, null, 1], [M.id, M.nombre, null, 10]])`;
   `ok("N1.1 un álbum vacío no aparece", ningún id es el de O)`;
   `ok("R2.2 el perfil no lleva enlaces ni rutas de archivos", sinEnlaces(perfil.imagenes))`.
5. Pausa `L` → `ok("N1.2 un álbum en pausa no aparece", …)`. Pausa también
   `A` y `M` → `ok("N1.2 sin ningún álbum activo con imágenes, el bloque falta", !("imagenes" in perfil))`.
   Reanuda los tres.
6. `PUT /api/agent/profile` con `{ tools: ["ficha", "etapa", "salida"] }` →
   `ok("E5.3 apagada, el perfil no trae ni la clave ni el bloque", …)`;
   `enviarImagenes(ana.id, A.id, 1)` →
   `ok("E5.3 apagada, el envío → 409 herramienta_apagada y no sale nada", 409 && code && (await imagenesA(tel(P.ana))).length === 0)`.
   `PUT` con `{ tools: ["ficha", "etapa", "salida", "imagenes"] }` →
   `ok("la herramienta vuelve a quedar encendida", …)`.

**3 · El envío** [E1–E4, N2.1, N2.2, B4.2, B5.2, B6.1]

1. `r = await enviarImagenes(ana.id, A.id, 2)` →
   `ok("E1.1 pedir 2 → salen las 2 primeras, con su pie", r.status === 200 && r.json.enviadas.map((e) => e.pie)` igual a `["Caso 1", "Caso 2"] && r.json.restantes === 2 && r.json.fallidas === 0 && r.json.motivo === null)`.
   `ok("N2.1 la respuesta trae solo lo del contrato", Object.keys(r.json).sort()` igual a `["enviadas", "fallidas", "motivo", "restantes"]` y cada enviada con `["imagenId", "messageId", "pie"]`, con los `imagenId` de las dos primeras de A)`.
   `ok("R2.2 la respuesta del envío no lleva enlaces ni rutas", sinEnlaces(r.json))`.
2. `salidas = await imagenesA(tel(P.ana))` →
   `ok("E1.2 llegan a WhatsApp como imágenes, en orden", salidas.length === 2)`;
   `ok("B4.2 el pie sale tal cual como texto de la imagen", salidas.map((m) => m.body.image.caption)` igual a `["Caso 1", "Caso 2"])`;
   las dos últimas de `subidas()` →
   `ok("E1.2 lo que se subió a WhatsApp son los bytes PNG del banco", type === "image/png" && head === "89504e47")`.
3. Pide 3 más →
   `ok("E2.1 pedir 3 más → salen las 2 que faltan", pies ["Caso 3", null] && restantes === 0)`;
   `ok("B4.2 una imagen sin pie sale sin texto", la cuarta del outbox no tiene body.image.caption)`.
4. Pide 1 más →
   `ok("E2.2 ya las recibió todas → 200, enviadas [] y motivo sin_nuevas", …)`;
   `ok("E2.2 y no sale nada más", (await imagenesA(tel(P.ana))).length === 4)`.
5. `salientes = (await mensajesDe(ana.id)).filter((m) => m.direction === "out" && m.type === "image")` →
   `ok("E4.1 quedan en el hilo como imágenes de la IA, con su pie", salientes.length === 4 && todas con aiGenerated === true, origin === "ai", media.kind === "image" && los media.caption son ["Caso 1", "Caso 2", "Caso 3", null])`;
   `ok("N2.1 cada messageId es un mensaje del hilo", los 4 messageId de las respuestas están entre los id de salientes)`.
6. `UPDATE imagen_envio SET created_at = created_at - interval '31 days' WHERE conversation_id = ${ana.id}`;
   pide 1 → `ok("E2.3 pasados 30 días, se puede volver a enviar", 200 && pie "Caso 1")`.
7. `beto = await conversacionDe(…)`. Sube «Caso 3» al primer lugar (dos
   `{ mover: "arriba" }`); pide 1 de `A` para Beto →
   `ok("B5.2 el agente manda primero la de arriba", pie === "Caso 3")`. Devuélvela
   a su lugar (dos `{ mover: "abajo" }`).
8. Pausa `L`; `enviarImagenes(ana.id, L.id, 1)` →
   `ok("B6.1 un álbum en pausa no se envía → 404 album_no_encontrado", …)`. Reanúdalo.
9. `cantidad: 4` y `cantidad: 0` →
   `ok("E3.1 cantidad 4 o 0 → 422 invalid_body", …)`.
10. Para Beto (ya tiene 1): `M` 3, `M` 3, `A` 2 (van 9); `M` 3 →
    `ok("E3.2 con 9 en 24 h, pedir 3 → sale 1", enviadas.length === 1)`;
    `L` 1 → `ok("E3.2 con 10 en 24 h → 409 limite_imagenes", …)`;
    `ok("E3.2 a Beto le llegaron 10 imágenes, ni una más", (await imagenesA(tel(P.beto))).length === 10)`.
11. Errores, sobre Ana:
    `ok("N2.2 un albumId inventado → 404 album_no_encontrado", …)` (`"alb_no_existe"`);
    `ok("N2.2 un álbum vacío → 409 album_vacio", …)` (`O`);
    `ok("N2.2 una conversación que no existe → 404 not_found", …)` (`"cv_no_existe"`);
    `ok("N2.2 sin llave o con otra → 401", bot(…, { llave: "" }) y bot(…, { llave: "llave-equivocada-123456" }) dan 401)`;
    `ok("N2.2 sin albumId → 422 invalid_body", …)`.

**4 · Las guardas** [E6, E4.2]

1. `carla`: `asumir(carla.id)` (200) y pide 1 →
   `ok("E6.1 una persona tomó el chat → 409 ai_paused y no sale nada", 409 && code === "ai_paused" && imagenesA(tel(P.carla)) vacío)`.
   Con el hilo tomado, `POST /api/conversations/{carla}/messages/media` con
   `req.fetch(url, { method: "POST", headers: { origin: BASE }, multipart: { file: { name: "a-mano.png", mimeType: "image/png", buffer: PNG } }, failOnStatusCode: false, timeout: 60000 })`
   (201). **No** con `api`: `api` fija `content-type: application/json` y
   la ruta respondería 400. El último saliente de `mensajesDe(carla.id)` →
   `ok("E4.2 un adjunto mandado a mano sigue siendo del operador", type === "image" && origin === "operator" && aiGenerated === false)`.
   Todavía con el hilo tomado, pide 1 de un álbum que no existe
   (`alb_e2e076_no_existe_${RUN}`) →
   `ok("E6.1 con el chat tomado, un álbum que no existe → 409 ai_paused (la guarda va antes de buscar el álbum)", 409 && code === "ai_paused")`.
   Sin la guarda del envío, `escribirEnHilo` pondría el mismo código, pero más
   tarde: antes saldría el 404 `album_no_encontrado`.
   `devolverALaIA(carla.id)`.
2. `dora`: `UPDATE conversation SET last_inbound_at = last_inbound_at - interval '25 hours' WHERE id = ${dora.id}`; pide 1 →
   `ok("E6.2 ventana de 24 h cerrada → 409 window_closed y no sale nada", …)`.
3. `fede`: `UPDATE conversation SET channel = 'instagram' WHERE id = ${fede.id}`; pide 1 →
   `ok("E6.3 un canal que no admite adjuntos → 409 canal_sin_imagenes", …)`.
   Devuélvela a `'whatsapp'` enseguida (aunque falle el `ok`).
4. `eva`: `n = (await subidas()).length`; `UPDATE conversation SET is_test = true WHERE id = ${eva.id}`; pide 2 de `A` →
   `ok("E6.4 en una conversación de prueba responde como siempre", 200 && pies ["Caso 1", "Caso 2"])`;
   `SELECT text, origin FROM message WHERE conversation_id = ${eva.id} AND direction = 'out' ORDER BY created_at` →
   `ok("E6.4 en el hilo queda la línea de texto de cada imagen", los textos son ["🖼 Imagen del álbum «Diseño de sonrisa»: Caso 1", "🖼 Imagen del álbum «Diseño de sonrisa»: Caso 2"] y origin "ai")`;
   `ok("E6.4 nada sale a WhatsApp", imagenesA(tel(P.eva)) vacío && (await subidas()).length === n)`.
   Vuelve a `is_test = false`.
5. `eva` otra vez: `n = cuenta de sus mensajes salientes`; `UPDATE conversation SET is_test = true WHERE id = ${eva.id}`;
   `POST /api/bot/handoff` con `{ conversationId: eva.id, reason: "cliente" }` (200; «tomar» con `asumir`
   no existe para una conversación de prueba: responde 404, y la pausa del Laboratorio es la del traspaso
   del cerebro: `ai_enabled = false` y `handoff_at`); pide 1 de `A` →
   `ok("E6.1 una conversación de prueba con la IA en pausa → 409 ai_paused y no queda ninguna línea", handoff 200 && 409 && code === "ai_paused" && sus mensajes salientes === n)`.
   El Laboratorio no pasa por `escribirEnHilo`: solo la guarda del envío lo
   impide (sin ella saldrían las líneas de texto, 200).
   Deja la conversación como estaba: `is_test = false, ai_enabled = true, handoff_at = NULL, handoff_reason = NULL`
   (también en el `finally`).

**5 · Cuando algo falla** [N2.3, N2.4]

1. `hugo`. Crea el álbum `Perdida` con un `PNG` (pie «Sin archivo») y borra a
   mano su archivo (`unlinkSync` de `MEDIA_DIR/<org>/<id>`). Pide 1 →
   `ok("N2.4 si falta el archivo → 200 con fallidas 1, sin 500 y sin enviar", 200 && enviadas.length === 0 && fallidas === 1 && motivo === null && imagenesA(tel(P.hugo)) vacío)`.
   Borra `Perdida`. (El `console.error("[076] falta el archivo", …)` lo
   busca la verificación en el registro de la app.)
2. `gabi`. La ruta ya se llamó muchas veces en este proceso: no hay
   compilación dentro de la medición (si esta sección se mueve antes, haz
   antes una llamada que no se mide). `colgar([PN])`;
   `r = await enviarImagenes(gabi.id, A.id, 2)` →
   `ok("N2.3 Meta no contesta al enviar la primera → 502 meta_unavailable con el aviso, en menos de 20 s", r.status === 502 && r.json.error.code === "meta_unavailable" && r.json.error.message === MENSAJE && r.ms < 20000)`;
   `ok("N2.3 la imagen pudo haber salido: el wa-mock la tiene, y no se intentó la segunda", (await imagenesA(tel(P.gabi))).length === 1)`;
   `burbuja` = el último saliente de `mensajesDe(gabi.id)` →
   `ok("N2.3 en el hilo queda la burbuja fallida con el aviso", burbuja.type === "image" && burbuja.status === "failed" && burbuja.error contiene "Meta no respondió a tiempo")`;
   `SELECT imagen_id, message_id FROM imagen_envio WHERE conversation_id = ${gabi.id}` →
   `ok("N2.3 la imagen en duda queda anotada con su burbuja", una sola fila, imagen_id === la primera de A y message_id === burbuja.id)`
   (§ 6, «Decidido el 20 de diciembre», punto 1).
   `colgar([])`; pide 1 →
   `ok("N2.3 con Meta de vuelta, sale la siguiente y no repite la que pudo haber salido", 200 && enviadas.length === 1 && enviadas[0].pie === "Caso 2")`.
   El `colgar([])` va también en el `finally`.

**6 · Otra organización** [R5]

1. Con `sql`, en este orden: `INSERT INTO organization (id, name) VALUES ('org_e2e076_${RUN}', 'Otra 076')`;
   un `album_imagenes` (`id` `alb_e2e076_${RUN}`, nombre «Ajeno», `orden` 0);
   un `imagen_banco` (`id` `img_e2e076_${RUN}`, ese álbum, `mime_type` `image/png`, `file_size` 70, `orden` 0).
   La organización de la instancia ya quedó fijada en el proceso de la app
   (`resolveInstanceOrg` guarda la primera): por eso esta sección va al final.
   La imagen ajena tiene archivo de verdad (sin él, leerla daría 404 con o sin
   el alcance de la organización): `writeFileSync(PNG)` en
   `MEDIA_DIR/org_e2e076_${RUN}/img_e2e076_${RUN}` y también en
   `MEDIA_DIR/<organización de la instancia>/img_e2e076_${RUN}`, que es donde
   `readMediaFile(<organización de la sesión>, id)` lo buscaría si la lectura
   de la fila no filtrara por organización. El `finally` quita los dos
   archivos y la carpeta de la ajena.
2. `ok("R5.1 la imagen ajena tiene su archivo en el disco: su 404 es por la organización, no por faltar el archivo", los dos archivos existen)`;
   `ok("R5.1 la lista no trae lo de otra organización", ningún id de albumes() es el ajeno)`;
   `ok("R5.1 editar o borrar el álbum ajeno → 404", PATCH y DELETE 404)`;
   `ok("R5.1 subir al álbum ajeno → 404", subir(…) 404)`;
   `ok("R5.1 editar, borrar o leer la imagen ajena → 404", PATCH, DELETE y GET …/archivo 404)`;
   `ok("R5.1 el cerebro no puede enviar un álbum ajeno → 404 album_no_encontrado", enviarImagenes(ana.id, alb ajeno, 1))`;
   `ok("R5.1 lo ajeno sigue intacto", las dos filas siguen)`.
3. `DELETE FROM organization WHERE id = 'org_e2e076_${RUN}'` (también en el `finally`).

Guion escrito: `tests/e2e/us-banco-imagenes.md`, con la forma de
`tests/e2e/us-meta-lenta.md` (qué prueba, cómo se corre, qué necesita y una
línea por sección con sus criterios).

### 12.3 `scripts/e2e-banco-imagenes-pantalla.mjs` (B, E4, E5.4, P7, P8)

Con Playwright. El navegador y el contexto como `e2e-meta-lenta`
(`chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })`,
`viewport` 1440×900, `locale: "es-CO"`, `x-forwarded-for` al azar con
`10.77.`); `api` usa `ctx.request`, así comparte la sesión con la página.
Copia también `datos` y `soltar` de `scripts/e2e-arrastrar-imagen.mjs`,
con estos cambios: el `DataTransfer` lleva un `File` por cada
`{ nombre, b64, tipo }` que recibe, y `soltar(destino, archivos)` despacha
`dragenter`, `dragover` y `drop` sobre `destino`.

Ayudas propias:

```js
const seccion = () => pagina.getByRole("region", { name: "Imágenes", exact: true });
const album = (nombre) => pagina.getByRole("region", { name: `Álbum ${nombre}`, exact: true });
const rejilla = (nombre) => album(nombre).getByRole("list", { name: "Imágenes del álbum" }).getByRole("listitem");
const pie = (nombre, n) => album(nombre).getByLabel(`Pie de la imagen ${n}`, { exact: true });
/** Responde la próxima confirmación (`window.confirm`) y guarda su texto. */
function confirmar(aceptar, ms = 5000) // → { texto: () => string, esperar: () => Promise<boolean> }; usa pagina.once("dialog", …) ANTES del clic.
// Tras el clic, `await esperar()` espera la confirmación como mucho `ms`; si no sale ninguna, quita su escucha
// (que si no atraparía la de otro paso) y `texto()` queda en "": la comprobación falla con su FAIL y el guion llega al resumen.
/** Espera la respuesta de esa ruta mientras hace la acción (como P2.2 de la 072). */
const conRespuesta = (metodo, prefijo, accion) => Promise.all([
  pagina.waitForResponse((x) => x.request().method() === metodo && new URL(x.url()).pathname.startsWith(prefijo), { timeout: 30000 }),
  accion(),
]).then(([res]) => res);
const anchoSobrante = () => pagina.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const cargo = (img) => img.evaluate((el) => el.complete && el.naturalWidth > 0);
/** Las miniaturas y las burbujas llevan `loading="lazy"`: fuera de la vista no cargan nunca. */
const cargada = async (img) => { await img.scrollIntoViewIfNeeded(); return until(() => cargo(img), 15000); };
```

Preparación: la de § 12.1 (pasos 1 a 5). Después
`pagina = await ctx.newPage()` y `pagina.goto(\`${BASE}/agent\`, { waitUntil: "domcontentloaded", timeout: 90000 })`;
espera `seccion()` visible (60 s: la primera compilación).

**1 · Álbumes** [B1, B6.1, B6.3, P7, P8]

1. `ok("P8.1 sin álbumes, la sección lo dice", seccion() contiene "Aún no hay álbumes")`.
2. Clic en «Nuevo álbum»; en `getByRole("dialog", { name: "Nuevo álbum" })`
   llena «Nombre» con `Diseño de sonrisa` y «Cuándo enviarlas» con el texto
   de `A`; clic en «Guardar»; espera `album("Diseño de sonrisa")` →
   `ok("B1.1 desde la pantalla se crea un álbum con nombre y «Cuándo enviarlas»", la región contiene el texto de cuando y "0 imágenes" && albumes() lo trae con ese cuando)`.
3. «Nuevo álbum» otra vez, nombre `DISEño DE SONRISA`, «Guardar» →
   `ok("B1.2 un nombre repetido se rechaza con su motivo, sin cerrar el diálogo", el diálogo sigue visible && su role=alert contiene "Ya hay un álbum con ese nombre")`.
   `pagina.keyboard.press("Escape")` →
   `ok("P8.2 Esc cierra el diálogo y el foco vuelve a «Nuevo álbum»", el diálogo ya no está visible && await pagina.evaluate(() => document.activeElement?.textContent?.includes("Nuevo álbum")))`.
4. «Editar» del álbum; cambia «Cuándo enviarlas» a `Cuando pidan fotos ${RUN}`;
   «Guardar» →
   `ok("B1.1 «Editar» cambia «Cuándo enviarlas»", la región y albumes() traen el texto nuevo)`.
5. `album(…).getByRole("switch", { name: "Enviar", exact: true })`: clic
   esperando el `PATCH` (`conRespuesta`), `pagina.reload()` →
   `ok("B6.1 el interruptor «Enviar» pausa el álbum y sigue en pausa al recargar", aria-checked "false" tras recargar && albumes() dice activo:false)`;
   clic otra vez → `ok("B6.1 y lo reanuda", aria-checked "true" && activo:true)`.
6. Por API: álbum `Para borrar` con 2 `PNG`. Operador: `POST /api/settings/team`
   con `{ name: "Operador 076", email: "operador076@vocero.test", password: "password-e2e-076" }`
   (201, o 409 si ya existe); otro contexto del navegador (su propio
   `x-forwarded-for`) entra con esa cuenta;
   `ok("P7.1 un operador no tiene la pantalla Agente: /agent → 404", (await paginaOperador.goto(\`${BASE}/agent\`)).status() === 404)`;
   `ok("P7.2 al operador, las rutas del banco le responden 403", GET /api/agent/imagenes, POST /api/agent/imagenes/albumes y GET …/{una imagen de Para borrar}/archivo dan 403)`.
   Cierra ese contexto.
7. `pagina.reload()`. `confirmar(false)`, clic en «Borrar álbum» de
   `Para borrar` y `await esperar()` →
   `ok("B6.3 al cancelar la confirmación, el álbum sigue", texto === "Se borran sus 2 imágenes. Las ya enviadas siguen en sus chats." && la región sigue && albumes() lo trae)`.
   `confirmar(true)`, clic (con `conRespuesta("DELETE", …)`) y `await esperar()` →
   `ok("B6.3 al confirmar, el álbum y sus imágenes desaparecen", la región ya no está && albumes() no lo trae)`.

**2 · Subida** [B2, B3]

Tras `pagina.reload()` y con `album("Diseño de sonrisa")` visible, y **no
antes** (lección de la 072: un escucha puesto antes de navegar atrapa
peticiones de la página anterior):
`const posts = []; pagina.on("request", (r) => r.method() === "POST" && /\/api\/agent\/imagenes\/albumes\/[^/]+\/imagenes/.test(new URL(r.url()).pathname) && posts.push(r.url()));`.

1. `ok("B3.1 sin la casilla, «Subir imágenes» está deshabilitado", await album(…).getByRole("button", { name: "Subir imágenes" }).isDisabled())`.
2. `soltar(album(…), [{ nombre: "suelta.png", b64: PNG_B64, tipo: "image/png" }])`;
   espera el `role=alert` con «Marca primero que tienes permiso para
   compartirlas.»; `await sleep(1000)` (aquí sí: se comprueba que algo
   **no** pasa) →
   `ok("B3.1 sin la casilla, soltar avisa y no sube nada", posts.length === 0)`.
3. Marca la casilla (`getByRole("checkbox", { name: "Tengo permiso para compartir estas imágenes con clientes" })`) →
   `ok("B3.1 con la casilla, el botón se habilita", !isDisabled())`.
4. `album(…).locator('input[type="file"]').setInputFiles([...])` con, en este
   orden: `caso1.png` (PNG), `falsa.png` (`HTML`, `mimeType: "image/png"`),
   `caso2.png`, `grande.png` (`GRANDE`, `image/png`), `caso3.png`. Espera
   «3 imágenes» en la región (30 s) →
   `ok("B2.1 elegir varias a la vez sube las válidas", albumes() trae 3 imágenes en ese álbum)`;
   `ok("B2.5 cada rechazada dice por qué", la lista «Imágenes rechazadas» tiene dos líneas: una contiene "falsa.png — Formato no admitido" y otra "grande.png — La imagen pasa del límite de 5 MB")`;
   `ok("B2.4 la de más de 5 MB se descarta en el navegador, sin subirla", posts.length === 4)`.
5. `soltar(album(…), [{ nombre: "caso4.png", b64: PNG_B64, tipo: "image/png" }])`; espera «4 imágenes» →
   `ok("B2.2 arrastrar una imagen a la tarjeta la sube", …)`.
6. Por API: álbum `Treinta` con 30 `PNG`. `pagina.reload()`; marca su casilla →
   `ok("B2.6 con 30 imágenes, subir se deshabilita y dice «Llegaste a 30»", await album("Treinta").getByRole("button", { name: "Subir imágenes" }).isDisabled() && la región contiene "Llegaste a 30")`.
   Borra `Treinta` por API.
7. `ok("P8.4 la ayuda de formatos está a la vista", la región contiene "JPEG, PNG o WebP, hasta 5 MB. Mejor si pesan menos de 500 KB.")`;
   `ok("P8.5 las miniaturas cargan desde el CRM", las 4 img de la rejilla tienen src que empieza por "/api/agent/imagenes/" y await cargada(img) es true para cada una)`.

**3 · Pie, orden y borrar** [B4.1, B5.1, B6.2, E5.4, P8]

`pagina.reload()`; con la rejilla visible, un escucha de `PATCH` a
`/api/agent/imagenes/img_…` (`patches`), puesto después de la recarga.

1. `pie(…, 1).fill("Caso 1")` + `press("Tab")` con `conRespuesta("PATCH", "/api/agent/imagenes/img_", …)`;
   `pie(…, 2).fill("Caso 2")` + `press("Enter")`, igual; `pagina.reload()` →
   `ok("B4.1 el pie se guarda al salir del campo o con Enter, y sigue al recargar", inputValue de los dos)`.
2. `n = patches.length`; `pie(…, 1).focus()` + `press("Tab")`; `await sleep(1500)` →
   `ok("B4.1 salir sin cambiar el pie no guarda nada", patches.length === n)`.
3. `ok("B5.1 en los extremos, subir o bajar está deshabilitado", el «Subir en el orden» de la primera y el «Bajar en el orden» de la última están deshabilitados)`.
4. «Subir en el orden» de la segunda (con `conRespuesta`); `pagina.reload()` →
   `ok("B5.1 «Subir en el orden» cambia el orden y se conserva al recargar", pie 1 es "Caso 2" && pie 2 es "Caso 1")`.
   Devuélvela («Subir en el orden» de la segunda otra vez, también con
   `conRespuesta`).
5. `confirmar(false)`, «Borrar imagen» de la última y `await esperar()` →
   `ok("B6.2 al cancelar, la imagen sigue", texto === "Se borra del banco. Las ya enviadas siguen en sus chats." && «4 imágenes»)`;
   `confirmar(true)`, otra vez (con `conRespuesta("DELETE", …)`) y `await esperar()` →
   `ok("B6.2 al confirmar, la imagen se borra", «3 imágenes» && albumes() trae 3)`.
6. `PUT /api/agent/profile` con `{ tools: ["ficha", "etapa", "salida"] }`; `pagina.reload()` →
   `ok("P8.6 con la herramienta apagada y alguna imagen, la sección avisa", seccion() contiene "El agente no las enviará hasta que enciendas «Enviar imágenes» en las herramientas de arriba.")`.
   Clic en `pagina.getByRole("switch", { name: "Enviar imágenes", exact: true })`
   con `conRespuesta("PUT", "/api/agent/profile", …)` →
   `ok("E5.4 el interruptor «Enviar imágenes» la enciende y el aviso se va", el aviso ya no está)`;
   `pagina.reload()` → `ok("E5.4 sigue encendida al recargar", aria-checked "true")`.
7. `pagina.setViewportSize({ width: 390, height: 844 })`; `pagina.reload()`;
   espera `seccion()` →
   `ok("P8.7 a 390 px de ancho no hay desplazamiento horizontal", await anchoSobrante() <= 0)`.
   Vuelve a 1440×900.

**4 · El hilo** [E4.1, B6.2]

1. `iris = await conversacionDe(\`Iris 076 ${RUN}\`, tel(20))`;
   `ok("la conversación de Iris entra con la IA activa", await devolverALaIA(iris.id))`.
   `r = await enviarImagenes(iris.id, idDeDiseño, 1)` (200, pie «Caso 1»).
2. `pagina.goto(\`${BASE}/inbox?contact=${iris.contact.id}\`, { waitUntil: "domcontentloaded", timeout: 90000 })`;
   `img = pagina.getByRole("img", { name: "Caso 1" })`; espera visible (60 s) →
   `ok("E4.1 en la bandeja, la imagen de la IA se ve, con su pie", await cargada(img))`;
   `ok("E4.1 y lleva la marca de la IA", await pagina.getByTitle("Respuesta generada por IA").count() >= 1)`.
3. `DELETE /api/agent/imagenes/${r.json.enviadas[0].imagenId}` (200);
   `pagina.reload()`; espera `img` →
   `ok("B6.2 borrar la imagen del banco no rompe el chat", await cargada(img))`.

Guion escrito: `tests/e2e/us-banco-imagenes-pantalla.md`, con la misma forma.

## 13. Lo que ninguna prueba automática cubre

Lo que queda para el dueño está en las tareas `O` y, junto, en
[tasks.md](tasks.md#lo-que-no-cubre-ninguna-prueba-automática).

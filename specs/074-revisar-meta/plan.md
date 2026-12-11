# Plan 074 — Revisar la conexión con Meta

[Spec](spec.md) · [Tareas](tasks.md)

## Resumen

Hay seis piezas:

1. **Lo puro y compartido** (`src/lib/revisar-meta.ts`): tipos, lectura de
   las respuestas de Meta, veredictos, textos e informe. Sin imports de
   servidor, para que la pantalla también lo use.
2. **El servidor** (`src/server/whatsapp/revisar-meta.ts`): las llamadas a
   Graph en paralelo, con tiempo máximo, más la lectura de las plantillas
   aprobadas del CRM.
3. **La ruta**: `GET /api/settings/whatsapp/revisar?cuenta=<id opcional>`.
4. **La tarjeta**: `src/components/settings/revisar-meta-card.tsx`, montada
   en `whatsapp-wizard.tsx`.
5. **`graphRequest`**: gana `timeoutMs?`.
6. **El wa-mock**: lo que hace falta para sembrar el caso de Oral 10, más un
   guion E2E.

No hay migración, bandera, variable de entorno ni dependencia nueva.

## Código

| Archivo | Cambio |
|---|---|
| `src/lib/meta/client.ts` | `graphRequest(path, { …, timeoutMs? })`. Ver [abajo](#graphrequest) |
| `src/server/whatsapp/connect.ts` | añade `export` a `sameWebhookPath`, `pathOf` y `hostOf` (líneas ~518–537), sin cambiar su cuerpo |
| `src/lib/revisar-meta.ts` | nuevo: tipos, `clasificarRuta`, `leerSalud`, `plantillasFaltantes`, los tres veredictos, `TEXTOS`, etiquetas e `informeEnTexto` |
| `src/server/whatsapp/revisar-meta.ts` | nuevo: `revisarConexionMeta` y `describirErrorDeMeta` |
| `src/app/api/settings/whatsapp/revisar/route.ts` | nuevo: `GET` |
| `src/components/settings/revisar-meta-card.tsx` | nuevo: la tarjeta |
| `src/components/settings/whatsapp-wizard.tsx` | una línea de `import` y una de montaje. Nada más |
| `src/server/dev/wa-mock-state.ts` | seis campos 074 en el estado del mock |
| `src/app/api/dev/wa-mock/graph/[...path]/route.ts` | responde `health_status`, los campos del nombre, `name,currency`, plantillas por cuenta, fallos y cuelgues sembrados |
| `src/app/api/dev/wa-mock/revisar/route.ts` | nuevo: siembra (`POST`) y limpia (`DELETE`) |
| `tests/unit/revisar-meta.test.ts` | nuevo: lo puro |
| `tests/unit/revisar-meta-servidor.test.ts` | nuevo: el servidor con `fetch` falso |
| `tests/unit/revisar-meta-ruta.test.ts` | nuevo: permisos, 409, 422 y 429 |
| `tests/unit/graph-timeout.test.ts` | nuevo: `timeoutMs` |
| `scripts/e2e-revisar-meta.mjs` + `tests/e2e/us-revisar-meta.md` + `package.json` | guion E2E y su script |
| `AGENTS.md`, `CHANGELOG.md`, `specs/README.md` | una entrada cada uno |

## `graphRequest`

En `src/lib/meta/client.ts`. Dos cambios, nada más:

1. **El parámetro.** `opts` gana `timeoutMs?: number`. Si viene, el `fetch`
   recibe `signal: AbortSignal.timeout(opts.timeoutMs)`. Si no viene, el
   objeto que recibe `fetch` **no tiene** la clave `signal`: usa un spread
   condicional, `...(opts.timeoutMs ? { signal: AbortSignal.timeout(opts.timeoutMs) } : {})`.
2. **El cuerpo también puede colgarse.** Hoy `const text = await res.text();`
   (línea ~77) está fuera del `try`. Si Meta manda las cabeceras y se cuelga
   en el cuerpo, el aborto rompe `res.text()` con un error que no es
   `MetaApiError`. Envuélvelo:

   ```ts
   let text: string;
   try {
     text = await res.text();
   } catch (cause) {
     throw new MetaApiError("No se pudo contactar la API de Meta", { status: 0, details: cause });
   }
   ```

Lo demás no cambia. Ninguna llamada existente pasa `timeoutMs`, así que todas
se comportan como hoy.

## Contrato de la ruta

`GET /api/settings/whatsapp/revisar` y, opcionalmente,
`?cuenta=<solo dígitos, 1 a 32>`. Un `cuenta` vacío (`?cuenta=`) cuenta como
ausente.

| Respuesta | Cuándo |
|---|---|
| 200 | El cuerpo es un `Diagnostico` (abajo) |
| 401 | Sin sesión (`withAuth`) |
| 403 | `session.politica["canales.leer"] !== "organizacion"`: `forbidden`, «Solo quien administra puede revisar la conexión con Meta» |
| 422 | `cuenta` con algo que no sean dígitos, o con más de 32: `invalid`, «El ID de la cuenta son solo números» |
| 429 | `checkRateLimit(\`revisar-meta:${organizationId}\`, { windowMs: 60_000, max: 6 })` devuelve `allowed: false`: `rate_limit`, «Espera un minuto antes de volver a revisar» |
| 409 | Sin conexión guardada: `sin_conexion`, «Primero guarda la conexión de WhatsApp.». Con `creds.status === "reconnect_required"`: `reconnect_required`, «El token expiró: reconecta el número.» |
| 500 | Lo que `withAuth` ya hace con un error no controlado, por ejemplo si falla la base |

**Orden de las comprobaciones**: 403, luego 422, luego 429, luego 409.

Respuestas de error con `apiError(status, code, message)` de `@/lib/api`,
como las demás rutas. La 200 lleva la cabecera `Cache-Control: no-store`.

### Tipos (`src/lib/revisar-meta.ts`)

```ts
/** A dónde manda Meta una URL de webhook. Nunca la URL: puede llevar un secreto (spec D2). */
export type Ruta =
  | { tipo: "este_crm" }
  | { tipo: "otro"; host: string }
  | { tipo: "ninguna" };

/** Lo que se pudo leer, o por qué no. */
export type Lectura<T> = { ok: true; valor: T } | { ok: false; error: string };

export type AppSuscrita = { id: string | null; nombre: string | null; ruta: Ruta };

export type EstadoEnvio = "AVAILABLE" | "LIMITED" | "BLOCKED";

export type ErrorDeMeta = {
  codigo: number | null;
  /** `entity_type` de Meta: PHONE_NUMBER, WABA, BUSINESS, APP. */
  entidad: string | null;
  descripcion: string;
  solucion: string | null;
  /** Nuestra explicación en español, si el código está en EXPLICACIONES. */
  explicacion: string | null;
};

export type Salud = {
  puedeEnviar: EstadoEnvio | null;
  errores: ErrorDeMeta[];
  /** Los de CODIGOS_DE_LLAMADAS, aparte (spec D5). */
  llamadas: ErrorDeMeta[];
  /** `additional_info` de las entidades, sin repetir. */
  avisos: string[];
};

export type PlantillaClave = { name: string; language: string };

export type PlantillasDeCuenta =
  | { tipo: "lista"; aprobadas: number; faltan: PlantillaClave[] }
  | { tipo: "no_guarda" }; // #100/2388339

export type Papel = "whatsapp" | "mensajes" | "extra";

export type CuentaRevisada = {
  id: string;
  papel: Papel;
  info: Lectura<{ nombre: string | null; moneda: string | null }>;
  suscripciones: Lectura<AppSuscrita[]>;
  salud: Lectura<Salud>;
  plantillas: Lectura<PlantillasDeCuenta>;
};

export type NombreParaMostrar = {
  verificado: string | null;
  estado: string | null;      // name_status tal cual (APPROVED, DECLINED…)
  nuevoEstado: string | null; // new_name_status, o null
  nuevoNombre: string | null; // new_display_name, o null
  calidad: string | null;     // quality_rating
  modo: string | null;        // account_mode
};

export type VeredictoEntrantes =
  | { tipo: "ok" }
  | { tipo: "otro_destino"; host: string }
  | { tipo: "sin_suscripcion" }
  | { tipo: "sin_ruta" }
  | { tipo: "desconocido" };

export type VeredictoEnvios = "ok" | "limitado" | "bloqueado" | "desconocido";
export type VeredictoPlantillas = "ok" | "faltan" | "desconocido";

export type Diagnostico = {
  revisadoEn: string; // ISO
  numero: {
    id: string;
    mostrado: string | null; // creds.displayPhoneNumber
    override: Lectura<Ruta>;
    salud: Lectura<Salud>;
    nombre: Lectura<NombreParaMostrar>;
  };
  cuentas: CuentaRevisada[];
  /** Cuántas plantillas aprobadas tiene el CRM. Sale de la base: si falla, la ruta da 500 (spec D6). */
  plantillasDelCrm: number;
  veredicto: {
    entrantes: VeredictoEntrantes;
    envios: VeredictoEnvios;
    plantillas: VeredictoPlantillas;
  };
};
```

## Lo puro (`src/lib/revisar-meta.ts`)

Sin imports de `@/server/*`, ni de `node:*`, ni de la base. Solo tipos y
funciones.

```ts
export const CODIGOS_DE_LLAMADAS = new Set([138024, 138025]);

export const EXPLICACIONES: Record<number, string> = {
  141006:
    "Hay un problema con el método de pago de esta cuenta: agrégalo o cámbialo en el Administrador de WhatsApp → Configuración de pago.",
};
```

**`clasificarRuta(url: unknown, rutaPropia: string, mismaRuta: (url: string, ruta: string) => boolean, host: (url: string) => string): Ruta`**

- Si `url` no es texto o está vacío (tras `trim`): `ninguna`.
- Si `mismaRuta(url, rutaPropia)`: `este_crm`.
- Si no: `otro`, con `host(url)`.

`mismaRuta` y `host` se inyectan para no importar `connect.ts` en la
pantalla. El servidor le pasa `sameWebhookPath` y `hostOf`; las pruebas, las
mismas, importadas de `@/server/whatsapp/connect`.

**`leerSalud(raw: unknown): Salud`**, para la respuesta de `?fields=health_status`:

- `hs = raw?.health_status`.
- `puedeEnviar`: `hs.can_send_message` si es `AVAILABLE`, `LIMITED` o
  `BLOCKED`. Si no, `null`.
- Recorre `hs.entities` (si es un array). Por cada `entity.errors[]` (si es
  un array) arma un `ErrorDeMeta`:
  - `codigo`: `Number(error_code) || null`;
  - `entidad`: `entity.entity_type ?? null`;
  - `descripcion`: `error_description ?? ""`;
  - `solucion`: `possible_solution ?? null`;
  - `explicacion`: `EXPLICACIONES[codigo] ?? null`.
- Si `codigo` está en `CODIGOS_DE_LLAMADAS`, va a `llamadas`; si no, a
  `errores`.
- Quita los repetidos por `codigo` + `entidad`.
- `avisos`: todos los `entity.additional_info` que sean texto, más los textos
  de los `entity.additional_info` que sean arrays, sin repetir.
- Tolera cualquier forma rara sin lanzar: lo que no reconoce, lo ignora.

Así devolvió Meta las dos respuestas del caso de Oral 10, recortadas y **con
los IDs cambiados** (este repositorio es público). Sirven de dato de prueba en
la unitaria y en la E2E:

```json
{"health_status":{"can_send_message":"BLOCKED","entities":[
  {"entity_type":"WABA","id":"900000000000001","can_send_message":"BLOCKED","errors":[{"error_code":141006,"error_description":"There is an error with the payment method. This will block business initiated conversations.","possible_solution":"There was an error with your payment method. Please add a new payment method to the account."}]},
  {"entity_type":"BUSINESS","id":"900000000000002","can_send_message":"AVAILABLE"},
  {"entity_type":"APP","id":"900000000000003","can_send_message":"AVAILABLE"}]}}
```

```json
{"health_status":{"can_send_message":"LIMITED","entities":[
  {"entity_type":"PHONE_NUMBER","id":"900000000000004","can_send_message":"LIMITED","can_receive_call_sip":"BLOCKED","errors":[{"error_code":138024,"error_description":"WhatsApp Business calling cannot use SIP because it is not enabled","possible_solution":"Configure SIP using {PHONE_NUMBER_ID}/settings API"}],"additional_info":["Your display name has not been approved yet. Your message limit will increase after the display name is approved."]},
  {"entity_type":"WABA","id":"900000000000005","can_send_message":"AVAILABLE"}]}}
```

**`plantillasFaltantes(delCrm: PlantillaClave[], aprobadasEnMeta: PlantillaClave[]): PlantillaClave[]`**

Las del CRM que no están en Meta con el mismo `name` **y** el mismo
`language`, comparando exacto. Conserva el orden del CRM.

### Los veredictos

Cada uno aplica su tabla de la spec D4 **en el orden de la tabla**: la
primera fila que se cumple decide.

- `veredictoEntrantes(override: Lectura<Ruta>, cuentas: CuentaRevisada[]): VeredictoEntrantes`
- `veredictoEnvios(numero: Lectura<Salud>, cuentas: CuentaRevisada[]): VeredictoEnvios`
- `veredictoPlantillas(cuentas: CuentaRevisada[]): VeredictoPlantillas`

Las tres empiezan quitando las cuentas con `papel === "extra"`. Las que
quedan son «las que cuentan».

**`veredictoEntrantes`**:

1. `!override.ok` → `desconocido`.
2. Todas las que cuentan tienen `suscripciones.ok` con `valor.length === 0`
   → `sin_suscripcion`.
3. `override.valor.tipo === "este_crm"` → `ok`.
4. `override.valor.tipo === "otro"` → `otro_destino` con su `host`.
5. Alguna suscripción legible de las que cuentan tiene `ruta.tipo === "este_crm"` → `ok`.
6. Alguna tiene `ruta.tipo === "otro"` → `otro_destino` con el host de la
   primera.
7. Alguna de las que cuentan tiene `suscripciones.ok === false` →
   `desconocido`.
8. Si no → `sin_ruta`.

**`veredictoEnvios`**. Junta los `puedeEnviar` del número y de las que
cuentan:

1. Alguno es `BLOCKED` → `bloqueado`.
2. Alguno es `LIMITED` → `limitado`.
3. Alguna de esas lecturas (`numero` o `cuenta.salud`) es `ok: false`, o
   alguna `ok: true` tiene `puedeEnviar === null` → `desconocido`.
4. Si no → `ok`.

**`veredictoPlantillas`**:

1. Alguna de las que cuentan tiene `plantillas.ok === false` →
   `desconocido`.
2. Alguna con `{ tipo: "lista" }` tiene `faltan.length > 0` → `faltan`.
3. Ninguna es `{ tipo: "lista" }` (todas `no_guarda`) → `desconocido`.
4. Si no → `ok`.

`no_guarda` no es un error: esa cuenta simplemente no entra en la
comparación.

### Textos

Todo en `TEXTOS`, exportado. La pantalla y el informe los toman de ahí;
ninguno se escribe suelto en el componente. `{host}` se reemplaza al usarlo.

| Clave | Texto | Tono |
|---|---|---|
| `entrantes.ok` | «Los mensajes de este número llegan a este CRM.» | éxito |
| `entrantes.otro_destino` | «Los mensajes de este número van a otro servicio ({host}), no a este CRM.» | aviso |
| `entrantes.sin_suscripcion` | «Ninguna app está suscrita a estas cuentas: Meta no avisa a nadie de los mensajes nuevos. Pulsa «Registrar en Meta» en la tarjeta del webhook.» | peligro |
| `entrantes.sin_ruta` | «No hay override hacia este CRM: los mensajes van a la URL del panel de la app. Pulsa «Registrar en Meta» en la tarjeta del webhook.» | aviso |
| `entrantes.desconocido` | «No se pudo saber por dónde llegan los mensajes.» | aviso |
| `envios.ok` | «El número y las cuentas pueden enviar.» | éxito |
| `envios.limitado` | «Se puede enviar, con límites. Mira los avisos.» | aviso |
| `envios.bloqueado` | «Meta bloquea los mensajes que inicia el negocio (plantillas, recordatorios, avisos). Mira el error.» | peligro |
| `envios.desconocido` | «No se pudo leer si se puede enviar.» | aviso |
| `plantillas.ok` | «Las plantillas aprobadas del CRM están en Meta.» | éxito |
| `plantillas.faltan` | «A una cuenta le faltan plantillas del CRM. Si Meta las busca ahí, esos envíos fallan con #132001.» | aviso |
| `plantillas.desconocido` | «No se pudieron comparar las plantillas.» | aviso |
| `llamadas` | «Llamadas por SIP sin configurar (no afecta los mensajes).» | apagado |
| `nombre.arreglo` | «Cámbialo en el Administrador de WhatsApp → Números de teléfono → Perfil. Debe coincidir exactamente con tu marca tal como aparece en tu web.» | — |

Etiquetas, también exportadas:

- **`can_send_message`**: `AVAILABLE` «Puede enviar», `LIMITED` «Limitado»,
  `BLOCKED` «Bloqueado». `null`: «Sin dato».
- **`name_status`**:

  | Valor | Etiqueta | Tono |
  |---|---|---|
  | `APPROVED` | «Aprobado» | éxito |
  | `AVAILABLE_WITHOUT_REVIEW` | «Disponible sin revisión» | éxito |
  | `PENDING_REVIEW` | «En revisión» | aviso |
  | `DECLINED` | «Rechazado» | peligro, con `nombre.arreglo` |
  | `EXPIRED` | «Vencido» | aviso, con `nombre.arreglo` |
  | `NONE` | «Sin nombre» | aviso, con `nombre.arreglo` |
  | otro | el valor tal cual | apagado |

- **`quality_rating`**: `GREEN` «Alta», `YELLOW` «Media», `RED` «Baja».
  Otro valor, tal cual.
- **Papel**: `whatsapp` «Cuenta del WABA ID», `mensajes` «Cuenta de
  mensajes», `extra` «Otra cuenta».
- **Ruta**: `este_crm` «Este CRM», `otro` «Otro servicio: {host}», `ninguna`
  «Sin override (usa la URL del panel de la app)».
- **Suscripción**: «App «{nombre}» ({id}) → {ruta}». Sin apps: «Ninguna app
  suscrita».
- **Plantillas de una cuenta**: «{n} aprobadas», más «; faltan: a (es), b (es)»
  si faltan. Nombra como mucho 10 (`MAX_FALTANTES_NOMBRADAS`) y cuenta el
  resto: «… y 3 más». `no_guarda`: «No guarda plantillas».

### `informeEnTexto(d: Diagnostico, hora: string): string`

Texto plano. Usa solo `TEXTOS` y las etiquetas de arriba. Una línea por dato,
con sangría de dos espacios y «· » en los detalles, y los bloques separados
por una línea en blanco. Debe dar este orden:

```
Revisión de la conexión con Meta — {hora}
Número: {mostrado} ({id})

Mensajes que entran: {frase del veredicto}
  · Número (override): {ruta}
  · {papel} {id}: {suscripciones…}

Envíos: {frase del veredicto}
  · Número: {estado} — {errores y avisos}
  · {papel} {id}: {estado} — {código}: {descripción} ({explicación})
  · Llamadas: {texto de llamadas}        ← solo si hay alguna

Plantillas: {frase del veredicto} ({plantillasDelCrm} aprobadas en el CRM)
  · {papel} {id}: {plantillas de la cuenta}

Nombre para mostrar: «{verificado}» — {etiqueta}{; nuevo: «…» — …}
```

- Las cuentas `extra` llevan su papel, «Otra cuenta», como las demás.
- Una sección `{ ok: false }` se escribe «No se pudo leer: {error}».
- `mostrado` `null` se escribe «sin número visible».

## El servidor (`src/server/whatsapp/revisar-meta.ts`)

```ts
export async function revisarConexionMeta(opts: {
  organizationId: string;
  creds: Credentials; // la ruta ya los leyó con getCredentialsByOrg
  cuentaExtra: string | null;
}): Promise<Diagnostico>
```

**Imports:**

- `import type { Credentials } from "@/server/whatsapp/credentials";` (solo
  el tipo);
- `graphRequest` y `MetaApiError` de `@/lib/meta/client`;
- `webhookPath` de `@/server/whatsapp/webhook-url`, para `rutaPropia = webhookPath("wa")`;
- `sameWebhookPath` y `hostOf` de `@/server/whatsapp/connect`;
- `getDb` y `schema` de `@/lib/db`, `scoped` de `@/lib/db/tenant` y `eq` de
  `drizzle-orm`;
- lo puro, de `@/lib/revisar-meta`.

Toda llamada a Graph lleva `{ token: creds.token, timeoutMs: 8000 }`.

**Las cuentas:**

- `{ id: creds.wabaId, papel: "whatsapp" }`;
- más `{ id: creds.messagingAccountId, papel: "mensajes" }`, si existe y es
  distinto;
- más `{ id: cuentaExtra, papel: "extra" }`, si viene y es distinto de las
  dos.

**Las llamadas.** Todas a la vez, con `Promise.all`. Cada una, envuelta en un
`leer()` que convierte cualquier error en
`{ ok: false, error: describirErrorDeMeta(err) }`:

| Para | Llamada | Se lee |
|---|---|---|
| número | `{phone}?fields=webhook_configuration` | `clasificarRuta(res?.webhook_configuration?.phone_number, …)` |
| número | `{phone}?fields=health_status` | `leerSalud(res)` |
| número | `{phone}?fields=verified_name,name_status,quality_rating,account_mode` | los cuatro campos, cada uno texto o `null` |
| número | `{phone}?fields=new_name_status,new_display_name` | **best-effort**: si falla, los dos van en `null` y `nombre` no se marca como fallido |
| cada cuenta | `{cuenta}?fields=name,currency` | `{ nombre, moneda }` |
| cada cuenta | `{cuenta}/subscribed_apps` | `data[]` → `{ id: whatsapp_business_api_data?.id ?? null, nombre: whatsapp_business_api_data?.name ?? null, ruta: clasificarRuta(override_callback_uri, …) }` |
| cada cuenta | `{cuenta}?fields=health_status` | `leerSalud(res)` |
| cada cuenta | `{cuenta}/message_templates?fields=name,language,status&limit=100`, paginada | ver abajo |
| una vez | base: las aprobadas del CRM | ver abajo; **sin** `leer()` |

**Plantillas de Meta.** Copia el bucle de paginación de `syncTemplates`
(`src/server/whatsapp/templates.ts`, líneas ~306–326):

- sigue `paging.next` con `after`;
- para si un cursor se repite;
- tope de 100 páginas.

Se queda con las de `status === "APPROVED"`. Si el error es un
`MetaApiError` con `subcode === 2388339`, devuelve
`{ ok: true, valor: { tipo: "no_guarda" } }`, no un error. Cualquier otro
error va por `describirErrorDeMeta`.

**Plantillas del CRM**, sin `leer()`: si la base falla, la excepción sube y
`withAuth` responde 500.

```ts
const { template } = schema;
const delCrm = await getDb()
  .select({ name: template.name, language: template.language })
  .from(template)
  .where(scoped(template.organizationId, organizationId, eq(template.status, "approved")));
```

**`describirErrorDeMeta(err: unknown): string`** se exporta para probarla.
Se evalúa en este orden:

| Error | Texto |
|---|---|
| `MetaApiError` con `isAuthError` | «El token no es válido o expiró.» |
| `MetaApiError` con `status === 0` (red o tiempo máximo) | «Meta no respondió.» |
| `MetaApiError` con `code === 200`, `code === 10` o `status === 403` | «El token no tiene permiso sobre esta cuenta. Asígnala al usuario del sistema en Meta.» |
| `MetaApiError` con `code === 100` y `subcode === 33` | «Meta no encuentra esta cuenta, o el token no la ve.» |
| otro `MetaApiError` | `` `Meta: ${err.message}` `` |
| cualquier otra cosa | «Error inesperado al consultar a Meta.» |

Nunca incluye el token, la URL de la petición ni `details`.

Al final arma el `Diagnostico`:

- `revisadoEn: new Date().toISOString()`;
- en cada cuenta con lista, `faltan` con `plantillasFaltantes(delCrm, aprobadasDeEsaCuenta)`;
- `plantillasDelCrm: delCrm.length`;
- los tres veredictos.

## La ruta (`src/app/api/settings/whatsapp/revisar/route.ts`)

```ts
export const dynamic = "force-dynamic";
export const GET = withAuth(async (session, req: Request) => { … });
```

1. Comprueba en el orden del contrato. `cuenta` sale de
   `new URL(req.url).searchParams.get("cuenta")`; vacío o `null` es «sin
   cuenta»; si viene, debe cumplir `/^\d{1,32}$/`.
2. Lee la conexión con `getCredentialsByOrg(session.organizationId)`.
3. Llama a `revisarConexionMeta`.
4. Responde `Response.json(diag, { headers: { "Cache-Control": "no-store" } })`.

No hace `console.log` del diagnóstico.

## La tarjeta (`revisar-meta-card.tsx`)

`"use client"`. Usa los componentes y los íconos que ya usa
`whatsapp-wizard.tsx`:

- `Card`, `CardHeader`, `CardTitle`, `CardDescription` y `CardContent` de
  `@/components/ui/card`;
- `Button` de `@/components/ui/button`, `Input` de `@/components/ui/input` y
  `Label` de `@/components/ui/label`;
- `CheckCircle2`, `AlertTriangle`, `Info` y `Copy` de `lucide-react`.

**No revisa al montarse.** Ningún `useEffect` llama a la ruta: solo el botón
(spec D8).

**Estado:**

- `cuenta` (texto, solo dígitos: `onChange` hace `e.target.value.replace(/\D/g, "")`);
- `revisando`;
- `diag: Diagnostico | null`;
- `error: string | null`;
- `copiado`.

**«Revisar ahora»:**

1. `fetch("/api/settings/whatsapp/revisar" + (cuenta ? "?cuenta=" + cuenta : ""))`.
2. Si responde `ok`, guarda `diag` y limpia `error`.
3. Si no, pinta `json.error.message`, o «Sin conexión con el servidor.» si
   no hubo respuesta.

**Los cuatro bloques**, en este orden:

- «Mensajes que entran»;
- «Envíos»;
- «Plantillas»;
- «Nombre para mostrar».

Cada bloque es una `<section aria-label="…">` con:

- un encabezado con el ícono y el color del veredicto (spec D8);
- la frase de `TEXTOS`;
- una lista `<ul>` con los detalles: los mismos que el informe, en filas.

**Mensajes de Meta**: los muestra tal cual, en un `<span lang="en">`. La
explicación en español va primero si existe.

**«Copiar informe»**: `navigator.clipboard.writeText(informeEnTexto(diag, hora))`
y luego «Copiado ✓» durante 1,5 s, como el botón de copiar URL de
`WebhookCard`.

`hora`:
`new Date(diag.revisadoEn).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })`.

**Montaje**: en `whatsapp-wizard.tsx`, entre el bloque `{webhook && (<WebhookCard … />)}`
(~157–166) y `{connection && <EntregasCard />}` (~169):

```tsx
{/* 074 — Revisar, sin cambiar nada, lo que Meta tiene de esta conexión. */}
{connection && webhook && <RevisarMetaCard />}
```

`webhook` solo se carga si quien mira tiene `canales.leer`, así que la
tarjeta sale a las mismas personas que la del webhook. El `import` va junto al
de `EntregasCard`.

## El wa-mock

Todo tras `mockGuard()`. En producción da 404, como el resto del mock.

### Estado (`src/server/dev/wa-mock-state.ts`)

Seis campos nuevos en `WaMockState`, en `freshState()` (vacíos) y en el
bloque `??=` de `getWaMockState()`:

```ts
/** 074 — Por id (número o cuenta): el valor de `health_status` (lo de dentro: `{ can_send_message, entities }`). Sin entrada: AVAILABLE. */
salud: Record<string, unknown>;
/** 074 — Por phone_number_id: los campos del nombre para mostrar. */
nombres: Record<string, { verified_name?: string; name_status?: string; quality_rating?: string; new_name_status?: string; new_display_name?: string }>;
/** 074 — Por id de cuenta: lo que responde `?fields=name,currency`. */
infoCuentas: Record<string, { name?: string; currency?: string }>;
/** 074 — Por id de cuenta: solo estas plantillas ("name|language") se listan ahí. Sin entrada: todas. */
plantillasPorCuenta: Record<string, string[]>;
/** 074 — ids cuyas lecturas responden 500. */
fallan: string[];
/** 074 — ids cuyas lecturas tardan 15 s en responder. */
colgadas: string[];
```

`resetWaMockState()` (`DELETE /api/dev/wa-mock/outbox`) los vacía solo,
porque usa `freshState()`.

### Graph GET (`graph/[...path]/route.ts`)

1. **Justo después del chequeo del token `-invalid`** (línea ~173):
   - si `state.fallan.includes(path[0])`, responde `500` con
     `{ error: { message: "An unknown error occurred", code: 1, type: "OAuthException" } }`;
   - si `state.colgadas.includes(path[0])`, `await new Promise((r) => setTimeout(r, 15_000))`
     y sigue.
2. **En `message_templates`** (línea ~218), después del chequeo de
   `splitAccounts`:

   ```ts
   const soloEstas = state.plantillasPorCuenta[path[0]!];
   const lista = soloEstas
     ? state.templates.filter((t) => soloEstas.includes(`${t.name}|${t.language}`))
     : state.templates;
   ```

   Y en el resto del bloque, `lista` reemplaza a `state.templates` en sus
   **tres** usos: el `limit` por defecto, el `slice` y el `end < … .length`.
   No reasignes `state.templates`.
3. **Después del bloque de `webhook_configuration` (~291–302) y antes del de
   `paid_messaging_account_id` (~307)**, cuatro manejadores, **en este
   orden**:

   ```ts
   // 074 — salud de un número o una cuenta
   if (path.length === 1 && fields.includes("health_status")) {
     return Response.json({ id: path[0], health_status: state.salud[path[0]!] ?? { can_send_message: "AVAILABLE" } });
   }
   // 074 — antes que name_status: "new_name_status" también contiene "name_status"
   if (path.length === 1 && fields.includes("new_name_status")) {
     const n = state.nombres[path[0]!] ?? {};
     return Response.json({
       id: path[0],
       ...(n.new_name_status ? { new_name_status: n.new_name_status } : {}),
       ...(n.new_display_name ? { new_display_name: n.new_display_name } : {}),
     });
   }
   if (path.length === 1 && fields.includes("name_status")) {
     const n = state.nombres[path[0]!] ?? {};
     return Response.json({
       id: path[0],
       verified_name: n.verified_name ?? "Número de prueba Vocero",
       name_status: n.name_status ?? "APPROVED",
       quality_rating: n.quality_rating ?? "GREEN",
       account_mode: "LIVE",
     });
   }
   // 074 — antes que el manejador genérico de `name` (Facebook Pages), que atraparía `name,currency`
   if (path.length === 1 && fields.includes("currency")) {
     const c = state.infoCuentas[path[0]!] ?? {};
     return Response.json({ id: path[0], name: c.name ?? "Cuenta de prueba", currency: c.currency ?? "USD" });
   }
   ```

   `state` es `getWaMockState()`. Ninguna llamada que ya existe pide estos
   campos: `testConnection` pide `display_phone_number,verified_name`, que no
   contiene `name_status`.

### `POST /api/dev/wa-mock/revisar`

Cuerpo Zod, todo opcional:

```ts
z.object({
  salud: z.record(z.string(), z.unknown().nullable()).optional(),
  nombres: z.record(z.string(), z.object({
    verified_name: z.string().optional(),
    name_status: z.string().optional(),
    quality_rating: z.string().optional(),
    new_name_status: z.string().optional(),
    new_display_name: z.string().optional(),
  }).nullable()).optional(),
  infoCuentas: z.record(z.string(), z.object({ name: z.string().optional(), currency: z.string().optional() }).nullable()).optional(),
  plantillasPorCuenta: z.record(z.string(), z.array(z.string()).nullable()).optional(),
  fallan: z.array(z.string()).optional(),
  colgadas: z.array(z.string()).optional(),
  suscripciones: z.record(z.string(), z.object({ overrideCallbackUri: z.string().nullable() }).nullable()).optional(),
  overridesDeNumero: z.record(z.string(), z.string().nullable()).optional(),
})
```

**Cómo se aplica** (una sola regla para todo):

- **Los registros** (`salud`, `nombres`, `infoCuentas`,
  `plantillasPorCuenta`, `suscripciones`, `overridesDeNumero`) se mezclan
  **por clave**: cada clave que viene reemplaza la del estado; con `null`, la
  borra. Las claves que no vienen no se tocan.
  - `suscripciones` escribe en `state.wabaSubscriptions`;
  - `overridesDeNumero` escribe en `state.phoneWebhooks`.
- **Los arreglos** (`fallan`, `colgadas`) se **reemplazan** enteros.
- Responde `{ ok: true }`.

Con `parseBody(req, esquema)` de `@/lib/api`, como `template-status`.

**`DELETE /api/dev/wa-mock/revisar`**: vacía solo los seis campos 074 y
responde `{ ok: true }`. No toca suscripciones ni overrides.

**Por qué hace falta sembrar overrides a mano.** El `POST {número}` del mock
verifica el callback de verdad (`callbackVerificationError`), así que no
acepta un host ajeno.

## Pruebas

### Unitarias

**`tests/unit/revisar-meta.test.ts`** (lo puro, sin mocks de módulos):

- `clasificarRuta`, con `sameWebhookPath` y `hostOf` importadas de
  `@/server/whatsapp/connect`: vacío, `null`, misma ruta con otro dominio,
  otro host, texto que no es URL.
- `leerSalud`:
  - las dos respuestas del plan;
  - `null`;
  - `{}`;
  - `entities` que no es un array;
  - error repetido;
  - el 141006 trae su `explicacion`;
  - el 138024 va a `llamadas` y no a `errores`.
- `plantillasFaltantes`: mismo nombre con otro idioma cuenta como faltante;
  conserva el orden.
- **Cada paso numerado** de los tres veredictos (arriba), una prueba por
  paso. Más una prueba de que añadir una cuenta `extra` con lo peor posible
  (`BLOCKED`, sin suscripciones, faltan plantillas) no cambia ninguno.
- `informeEnTexto`:
  - contiene los cuatro títulos («Mensajes que entran», «Envíos»,
    «Plantillas», «Nombre para mostrar»);
  - con una ruta `otro` de host `otro.ejemplo`, contiene «Otro servicio:
    otro.ejemplo» y no contiene `/api/webhooks/`;
  - escribe «No se pudo leer: » en una sección fallida;
  - con un `llamadas` no vacío, contiene el texto de `TEXTOS.llamadas`.

**`tests/unit/revisar-meta-servidor.test.ts`**. Mocks como
`tests/unit/cuenta-de-mensajes.test.ts`:

- `@/lib/env`, con el mismo objeto `env` de ese archivo (líneas 16–22). Trae
  `META_WEBHOOK_VERIFY_TOKEN: "verify-token-xyz"`;
- `fetch` con `vi.stubGlobal`;
- `@/lib/db`:

  ```ts
  const db = vi.hoisted(() => ({ aprobadas: [] as { name: string; language: string }[] }));
  vi.mock("@/lib/db", () => ({
    getDb: () => ({ select: () => ({ from: () => ({ where: async () => db.aprobadas }) }) }),
    schema: { template: { organizationId: "organization_id", name: "name", language: "language", status: "status" } },
  }));
  ```

  Si `scoped` o `eq` fallan con esas columnas de mentira, mockea además
  `@/lib/db/tenant` con `scoped: () => undefined`.

`creds` es un objeto `Credentials` de ejemplo, con `token: "EAAG-SECRETO"`.

El `fetch` falso responde **por URL**, no por orden: las llamadas son
paralelas. Usa `fetchMock.mockImplementation(async (url: string) => …)` con
una función que mire la URL. **Comprueba `new_name_status` antes que
`name_status`**, por la misma razón que en el mock.

Casos:

- **el caso de Oral 10 de antes del arreglo**: cuenta `whatsapp` con la salud
  `BLOCKED` del plan y 0 plantillas; número con la `LIMITED` del plan,
  `name_status: "DECLINED"` y override a este CRM
  (`https://crm.ejemplo.test/api/webhooks/wa/verify-token-xyz`); el CRM con
  una aprobada. Da:
  - `entrantes: ok`;
  - `envios: bloqueado`;
  - `plantillas: faltan`;
  - `numero.nombre.valor.estado === "DECLINED"`;
- `new_name_status` falla → `nombre.ok` sigue `true`, con los nuevos en
  `null`;
- `subscribed_apps` de una cuenta da 500 → solo esa sección es `ok: false`;
- 2388339 en las plantillas → `no_guarda`;
- `cuentaExtra` igual al WABA ID → no se duplica la cuenta;
- **sin secretos**: con una suscripción cuyo override es
  `https://otro.ejemplo/hook/SECRETO123`, el `JSON.stringify` del resultado
  no contiene `EAAG-SECRETO`, `verify-token-xyz`, `/api/webhooks/` ni
  `SECRETO123`, y sí contiene `otro.ejemplo`;
- `describirErrorDeMeta`: cada fila de su tabla.

**`tests/unit/revisar-meta-ruta.test.ts`**. Patrón de
`tests/unit/agenda-permisos-api.test.ts` (líneas ~1–25):

- mockea `@/lib/auth/session` con **`UnauthorizedError`** (una clase) y
  `requireSession` (devuelve el actor del caso). `@/lib/api` importa los
  dos: si falta la clase, el import falla;
- mockea `@/server/whatsapp/credentials` (`getCredentialsByOrg`) y
  `@/server/whatsapp/revisar-meta` (`revisarConexionMeta`);
- `beforeEach(() => resetRateLimit())`, con `resetRateLimit` de
  `@/lib/rate-limit`.

Casos:

- 403 sin permiso;
- 422 con `?cuenta=abc`;
- 409 sin conexión;
- 409 con `reconnect_required`;
- 200 con `Cache-Control: no-store`, y `revisarConexionMeta` recibió
  `cuentaExtra: "123"` con `?cuenta=123`;
- seis llamadas seguidas responden 200 y la 7.ª, 429.

**`tests/unit/graph-timeout.test.ts`**, con `@/lib/env` mockeado como arriba:

1. un `fetch` falso que nunca resuelve hasta que su `init.signal` aborta (y
   entonces rechaza con `init.signal.reason`); con `timeoutMs: 50`,
   `graphRequest` lanza `MetaApiError` con `status === 0`;
2. sin `timeoutMs`, el `init` que recibe `fetch` no tiene la clave `signal`
   (`expect("signal" in init).toBe(false)`);
3. un `fetch` que resuelve enseguida con
   `new Response(new ReadableStream({ start(c) { init.signal.addEventListener("abort", () => c.error(init.signal.reason)); } }))`:
   el cuerpo se cuelga. Con `timeoutMs: 50`, `graphRequest` lanza
   `MetaApiError` con `status === 0`.

### E2E: `scripts/e2e-revisar-meta.mjs`

**Estructura**: la del encabezado de `scripts/e2e-cuenta-de-mensajes.mjs`:

- `api(path, opts)` con `fetch`, la cookie y `origin: BASE`;
- `ok(cond, label)` con el contador. **Nunca** le pases como detalle la
  respuesta de `/api/dev/wa-mock/webhooks` ni el JSON del diagnóstico:
  llevan la URL con el verify token y se imprimirían;
- registro o login de `e2e@vocero.test` / `password-e2e-123`;
- `stamp`.

**Dos añadidos:**

- **Una IP distinta por corrida**: cada `fetch` lleva `x-forwarded-for:
  10.74.<a>.<b>`, con `<a>` y `<b>` sacados de `Date.now()`, y el contexto
  del navegador lleva la misma en `extraHTTPHeaders`. Mira
  `scripts/e2e-recordatorios.mjs`, líneas 70–76.
- **El mock limpio al empezar**: `DELETE /api/dev/wa-mock/outbox`.

**El verify token**: `const VERIFY = process.env.META_WEBHOOK_VERIFY_TOKEN ?? ""`.
Nunca se imprime. Toda comprobación con él se escribe
`VERIFY && !texto.includes(VERIFY)`, para que un `VERIFY` vacío no la dé por
buena sin querer.

**Los IDs:**

- `PN = "PN-074-" + stamp`;
- `WABA = "9" + stamp + "01"`;
- `EXTRA = "9" + stamp + "03"`.

`stamp` son solo dígitos (`Date.now()`), así que `WABA` y `EXTRA` también: el
campo «Otra cuenta» solo acepta dígitos.

**El límite de 6 por minuto obliga a contar.** La ventana es deslizante: las
siete revisiones del guion tienen que caber en 60 s. El guion hace
exactamente estas, en este orden, y la 7.ª es la del 429. Antes de la
primera, todo lo lento (navegador y siembra) ya está hecho.

1. **Preparación**. No cuenta como revisión.
   1. Lanza Chromium (`chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })`),
      crea el contexto con la `x-forwarded-for` y los permisos
      `["clipboard-read", "clipboard-write"]` (con `origin: BASE`), e inicia
      sesión **desde el contexto**:
      `ctx.request.post(\`${BASE}/api/auth/sign-in/email\`, { headers: { origin: BASE }, data: { email, password } })`.
   2. Guarda la conexión: `PUT /api/settings/whatsapp` con
      `{ wabaId: WABA, phoneNumberId: PN, token: "tok-074", messagingAccountId: "" }`.
      Así el override del número queda en este CRM y la cuenta `whatsapp`,
      suscrita.
   3. Crea `aviso_074_<stamp>` (es, `UTILITY`, cuerpo «Hola {{1}}, tu cita
      quedó cancelada.», `examples: ["Ana"]`) y apruébala:
      `POST /api/dev/wa-mock/template-status` con
      `{ wabaId: WABA, name, language: "es", event: "APPROVED", notify: false }`,
      y después `POST /api/templates/sync`.
   4. Siembra con `POST /api/dev/wa-mock/revisar`:
      - `salud[WABA]` = el valor de `health_status` de la respuesta
        `BLOCKED` del plan (lo de dentro, no el objeto entero);
      - `salud[PN]` = el de la `LIMITED`;
      - `nombres[PN] = { name_status: "DECLINED", verified_name: "Clínica Ejemplo" }`;
      - `plantillasPorCuenta[WABA] = []`;
      - `infoCuentas[EXTRA] = { name: "Cuenta ajena", currency: "COP" }`;
      - `suscripciones[EXTRA] = { overrideCallbackUri: null }`.
   5. Guarda dos fotos para AC13, sin imprimirlas:
      - el texto de `GET /api/dev/wa-mock/webhooks`;
      - el texto de `GET /api/dev/wa-mock/graph/v25.0/<EXTRA>/message_templates`
        (sin `limit`: el mock lo da todo de una vez).
   6. Abre `/settings/whatsapp` en el navegador y espera a ver «Revisar la
      conexión con Meta». **No** pulses nada todavía.
   7. `const t0 = Date.now()`.
2. **Revisión 1**: `GET /api/settings/whatsapp/revisar?cuenta=EXTRA`.
   - Si responde 429, falla con este mensaje: «Hubo revisiones en el último
     minuto: espera 60 s y vuelve a correr el guion».
   - 200;
   - `veredicto.entrantes.tipo === "ok"`, `veredicto.envios === "bloqueado"`
     y `veredicto.plantillas === "faltan"`;
   - en la cuenta `whatsapp`, `faltan` incluye `aviso_074_<stamp>` (es);
   - en la cuenta `extra`, `faltan` **no** incluye `aviso_074_<stamp>`. No
     compruebes que esté vacía: el CRM de pruebas guarda aprobadas de
     corridas anteriores que el mock ya olvidó;
   - el 141006 trae `explicacion`;
   - el 138024 está en `numero.salud.valor.llamadas`;
   - `numero.nombre.valor.estado === "DECLINED"`;
   - el JSON no contiene `/api/webhooks/`, y `VERIFY && !json.includes(VERIFY)`.

   Después, vuelve a pedir las dos fotos: idénticas a las guardadas (AC13).
3. **Revisión 2**: siembra `overridesDeNumero[PN] = "https://otro.ejemplo/hook/SECRETO123"`.
   Comprueba `entrantes` `otro_destino` con `host === "otro.ejemplo"`, y que
   el JSON no contiene `SECRETO123` (AC3).
4. **Revisión 3**: siembra `overridesDeNumero[PN] = null` y
   `suscripciones[WABA] = null`. Comprueba `entrantes.tipo === "sin_suscripcion"`
   (AC2).
5. **Revisión 4**: siembra `fallan = [WABA]`. Comprueba:
   - 200;
   - las cuatro lecturas de la cuenta `whatsapp` (`info`, `suscripciones`,
     `salud`, `plantillas`) en `ok: false`;
   - `numero.salud.ok === true` (AC10).
6. **Revisión 5**: siembra `fallan = []` y `colgadas = [PN]`. Mide el tiempo:
   - responde 200 en menos de 12 s;
   - `numero.override`, `numero.salud` y `numero.nombre` en `ok: false`, con
     «Meta no respondió.» (AC10).

   Después siembra `colgadas = []`.
7. **Revisión 6**, con el navegador. Primero restaura el caso del paso 1:
   - `suscripciones[WABA] = { overrideCallbackUri: null }`;
   - el override del número, con `POST /api/settings/webhook` (sin cuerpo).

   Luego, en la página ya abierta:
   1. escribe `EXTRA` en «Otra cuenta (opcional)»;
   2. pulsa «Revisar ahora»;
   3. espera cada frase **dentro de su bloque**, porque una `<section>` con
      `aria-label` es una región:
      - `page.getByRole("region", { name: "Mensajes que entran" }).getByText(<TEXTOS entrantes.ok>)`;
      - lo mismo con «Envíos» y `envios.bloqueado`, y con «Plantillas» y
        `plantillas.faltan`;
      - `page.getByRole("region", { name: "Nombre para mostrar" }).getByText("Rechazado", { exact: true })`.

      Copia las frases de `src/lib/revisar-meta.ts` al guion como texto: un
      `.mjs` no importa TypeScript. Si cambias una en `TEXTOS`, cámbiala
      aquí también;
   4. pulsa «Copiar informe» y lee el portapapeles con
      `page.evaluate(() => navigator.clipboard.readText())`. Comprueba que
      contiene «Revisión de la conexión con Meta», «Otra cuenta», y que no
      contiene `http`, `/api/webhooks/` ni el verify token (AC12).
8. **Revisión 7**: `GET /api/settings/whatsapp/revisar` responde 429 (AC11).
   Si `Date.now() - t0 > 55_000` antes de pedirla, falla con «El guion tardó
   más de un minuto: el 429 ya no es comprobable» en lugar de dar un falso
   rojo o verde.
9. **Limpieza**: `DELETE /api/dev/wa-mock/revisar` y cierra el navegador.

**Cierre**: termina con `process.exit(failures ? 1 : 0)` e imprime
`N/M comprobaciones`, como los demás guiones.

**Dos corridas seguidas** necesitan 60 s entre una y otra: la primera deja
siete revisiones en la ventana.

## Entorno local para la E2E

Todo corre en el worktree `../self-vocero-074`, con base y puerto propios.

**El archivo `.env.e2e-074`.** Toma los cuatro secretos de
`../self-vocero/.env`: `BETTER_AUTH_SECRET`, `ENCRYPTION_KEY`,
`META_WEBHOOK_VERIFY_TOKEN` y `BOT_API_KEY`. También el usuario y la
contraseña de su `DATABASE_URL`. **Nunca los imprimas.** El resto:

```bash
APP_BASE_URL=http://localhost:3274
PORT=3274
DATABASE_URL=postgresql://<usuario>:<contraseña>@127.0.0.1:5432/vocero_074
WA_MOCK_ENABLED=true
META_GRAPH_BASE_URL=http://localhost:3274/api/dev/wa-mock/graph
META_GRAPH_API_VERSION=v25.0
OPENROUTER_BASE_URL=http://localhost:3274/api/dev/ai-mock
OPENROUTER_API_TOKEN=x
OPENROUTER_MODEL=mock/agente
ZERNIO_BASE_URL=http://localhost:3274/api/dev/zernio-mock
ZOOM_BASE_URL=http://localhost:3274/api/dev/zoom-mock
ZOOM_OAUTH_BASE_URL=http://localhost:3274/api/dev/zoom-mock
GOOGLE_CAL_BASE_URL=http://localhost:3274/api/dev/google-mock
GOOGLE_OAUTH_BASE_URL=http://localhost:3274/api/dev/google-mock
CHANNELS=whatsapp,instagram,messenger,tiktok
AGENDA=on
AGENT_COALESCE_MS=1500
MEDIA_DIR=./.dev-media
BRAIN_DISPATCH_URL=http://127.0.0.1:3264/vocero/dispatch
```

**Instalar, migrar y arrancar:**

```bash
createdb -h 127.0.0.1 -p 5432 -U <usuario> vocero_074   # con PGPASSWORD del .env, sin imprimirla
pnpm install --frozen-lockfile
DATABASE_URL=<la de .env.e2e-074> pnpm db:migrate
node --env-file=.env.e2e-074 node_modules/next/dist/bin/next dev -p 3274
```

**Correr un guion:**

```bash
PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell \
  node --env-file=.env.e2e-074 scripts/e2e-revisar-meta.mjs
```

Comprueba primero que esa ruta existe. Si no, busca otra
`chromium_headless_shell-*` en `~/Library/Caches/ms-playwright/`.

**Dos cuidados:**

- **`pnpm build` y `next dev` chocan**: los dos usan `.next/`. Para el
  servidor de desarrollo antes de `pnpm build` y vuelve a arrancarlo
  después. Al reiniciarlo, el mock y los límites en memoria se vacían.
- **El `.env.e2e-074` queda sin commit.** `.gitignore` ya cubre `.env.*`.

## Puerta técnica

```bash
pnpm typecheck && pnpm lint && pnpm build && pnpm test
```

Más el guion E2E en verde y, como regresión, estos en verde:

- `scripts/e2e-cuenta-de-mensajes.mjs` y `scripts/e2e-templates-sync.mjs`,
  porque cambia el manejador de plantillas del mock;
- `scripts/e2e-recuperar-webhook.mjs`, porque toca el mock de webhooks y lo
  que lee `webhook_configuration`.

Para correr un archivo de pruebas suelto: `pnpm test tests/unit/<archivo>.test.ts`,
**sin `--`**. Con `--`, pnpm 11 se lo pasa a vitest y vitest ignora el filtro.

## Riesgos

- **`new_name_status` y `new_display_name` sin probar en Meta real.** Van en
  una llamada aparte y best-effort: si Meta no los conoce, se omiten.
- **`fields=name,currency` sobre una Cuenta de WhatsApp ya partida.** Puede
  responder 2388339. Esa lectura queda `ok: false` con el texto de Meta; no
  afecta a los veredictos, que no la usan.
- **Falsas alarmas de plantillas.** Una cuenta puede responder la lista
  aunque Meta no busque ahí. Por eso `faltan` es un aviso en ámbar, no un
  error, y la frase dice «si Meta las busca ahí».
- **El límite de 6 por minuto vive en memoria**, como el de las demás rutas
  (`checkRateLimit`). Con una sola instancia por negocio, basta.

# Plan 073 — Plantillas al día

[Spec](spec.md) · [Tareas](tasks.md)

## Resumen

Hay tres cambios de código y uno de pruebas:

1. **El servidor**: `syncTemplates` copia también el texto y el ID de Meta,
   y cuenta qué textos cambiaron.
2. **La ruta**: la respuesta de `POST /api/templates/sync` gana `textos`.
3. **La pantalla**: Ajustes → Plantillas renombra el botón y dice qué textos
   cambiaron.
4. **Las pruebas**: el wa-mock deja cambiar el texto de una plantilla «en
   Meta», y hay un guion E2E nuevo.

No hay migración, ni bandera, ni variable de entorno, ni dependencia nueva.

## Código

| Archivo | Cambio |
|---|---|
| `src/server/whatsapp/templates.ts` | `syncTemplatesDetalle` (nueva, exportada) con la lógica de hoy más D1–D3. `syncTemplates` queda como envoltorio que devuelve `.updated`. Funciones puras nuevas `cuerpoDeMeta` y `cambiosDeSync` |
| `src/app/api/templates/sync/route.ts` | llama a `syncTemplatesDetalle` y responde `{ ok, updated, textos }` |
| `src/components/settings/templates-client.tsx` | etiqueta y `title` del botón; mensaje con los textos nuevos; aviso ámbar si cambian las variables |
| `src/app/api/dev/wa-mock/template-status/route.ts` | campo opcional `body` para cambiar el texto en el «panel de Meta» simulado |
| `tests/unit/plantillas-al-dia.test.ts` | nuevo: las funciones puras y `syncTemplatesDetalle`, con `fetch` y base falsos |
| `scripts/e2e-plantillas-al-dia.mjs` + `tests/e2e/us-plantillas-al-dia.md` + `package.json` | guion E2E nuevo y su script `test:e2e:plantillas-al-dia` |
| `CHANGELOG.md`, `specs/README.md` | una entrada cada uno |

**No se tocan:**

- `importableTemplate`;
- `createTemplate`;
- `sendTemplate`;
- `applyTemplateStatusEvent`;
- `recordatorios-card.tsx`;
- `src/lib/recordatorios.ts`.

## Diseño

### La regla, como funciones puras

En `src/server/whatsapp/templates.ts`, debajo de `importableTemplate`. Usa
`countVariables` y `validateBodyVariables`, que el archivo ya importa de
`@/lib/templates`.

```ts
/** 073 — El texto de Meta que el CRM puede tomar, o null si no sirve (spec D1). */
export function cuerpoDeMeta(remote: RemoteTemplate): string | null {
  const body = (remote.components ?? []).find(
    (c) => (c.type ?? "").toUpperCase() === "BODY"
  )?.text;
  if (!body || validateBodyVariables(body)) return null;
  return body;
}

/** 073 — Lo que hay que escribir en una fila que casó con una plantilla de Meta. */
export type CambioDeSync = {
  set: {
    status: TemplateRow["status"];
    category: string;
    body: string;
    waTemplateId: string | null;
    rejectionReason: string | null;
  };
  texto: { variablesAntes: number; variablesAhora: number } | null;
};

/**
 * 073 — `null` = nada cambió (spec D3). Pura: no lee la base ni la red.
 * `body` puede faltar en las filas falsas de las pruebas de la 065: se lee como "".
 */
export function cambiosDeSync(
  local: {
    status: TemplateRow["status"];
    category: string;
    body: string | null | undefined;
    waTemplateId: string | null;
    rejectionReason?: string | null;
  },
  remote: RemoteTemplate,
  status: TemplateRow["status"]
): CambioDeSync | null {
  const antes = local.body ?? "";
  const category = remote.category ?? local.category;
  const body = cuerpoDeMeta(remote) ?? antes;
  const waTemplateId = remote.id ?? local.waTemplateId ?? null;
  if (
    local.status === status &&
    local.category === category &&
    antes === body &&
    (local.waTemplateId ?? null) === waTemplateId
  ) {
    return null;
  }
  const rejectionReason =
    remote.rejected_reason ?? (status === "rejected" ? (local.rejectionReason ?? null) : null);
  return {
    set: { status, category, body, waTemplateId, rejectionReason },
    texto:
      body !== antes
        ? { variablesAntes: countVariables(antes), variablesAhora: countVariables(body) }
        : null,
  };
}
```

Notas:

- **`waTemplateId`** (D2): si casó por ID, `remote.id` es el mismo. Si casó por
  `name` + `language`, toma el de Meta. Si Meta no trae `id`, se conserva el
  guardado.
- **`rejectionReason`**: hoy es `remote.rejected_reason ?? null`. Con la 073
  se conserva el local cuando la fila queda `rejected` y Meta no manda motivo
  (spec D3). No entra en la comparación de «¿cambió algo?», igual que hoy.

### `syncTemplatesDetalle`

Es el cuerpo actual de `syncTemplates` (`templates.ts`, desde la línea 298),
renombrado.

**Sin cambios:**

- la lectura paginada de Meta;
- la carga de `local`.

**Antes del bucle:**

```ts
const textos: ResultadoSync["textos"] = [];
/** Filas ya escritas en esta pasada: cada una, como mucho una vez (spec D3). */
const tocadas = new Set<string>();
```

**En el bucle**, la búsqueda del `match` prefiere el ID y salta las filas ya
tocadas:

```ts
const match =
  (remote.id ? local.find((t) => t.waTemplateId === remote.id) : undefined) ??
  local.find((t) => t.name === remote.name && t.language === remote.language);
if (match && tocadas.has(match.id)) continue;
```

La rama sin `match` (la importación) no cambia. La rama con `match` pasa de
esto:

```ts
const category = remote.category ?? match.category;
if (match.status === status && match.category === category) continue;
await db.update(schema.template).set({ status, category, rejectionReason: …, waTemplateId: match.waTemplateId ?? remote.id ?? null, updatedAt: new Date() })…
updated += 1;
```

a esto:

```ts
tocadas.add(match.id);
const cambio = cambiosDeSync(match, remote, status);
if (!cambio) continue;
await db
  .update(schema.template)
  .set({ ...cambio.set, updatedAt: new Date() })
  .where(eq(schema.template.id, match.id));
updated += 1;
if (cambio.texto) {
  textos.push({ name: match.name, language: match.language, ...cambio.texto });
}
```

`tocadas.add` va **antes** del `continue` de «sin cambios». Una fila que casó
y no cambió también queda tomada: la segunda plantilla duplicada no la
reescribe.

Devuelve:

```ts
export type ResultadoSync = {
  updated: number;
  textos: { name: string; language: string; variablesAntes: number; variablesAhora: number }[];
};
export async function syncTemplatesDetalle(organizationId: string): Promise<ResultadoSync>
```

Y `syncTemplates` se queda con su firma:

```ts
/** … (comentario original) … Desde la 073 es un envoltorio: las pruebas de la 065 esperan un número. */
export async function syncTemplates(organizationId: string): Promise<number> {
  return (await syncTemplatesDetalle(organizationId)).updated;
}
```

**Las pruebas de la 065 siguen pasando**:

- `tests/unit/cuenta-de-mensajes.test.ts` llama a `syncTemplates` y espera
  números. Las líneas 443, 467 y 491 siguen funcionando con el envoltorio.
- La prueba «lo que ya existe sigue el camino de siempre» usa una fila **sin
  `body`**. Por eso `cambiosDeSync` lee `local.body ?? ""`.
- Esa prueba comprueba
  `toMatchObject({ status: "approved", waTemplateId: "hw_1" })`. Con la 073
  sigue igual: el objeto gana `body`, y `toMatchObject` lo admite.

### La ruta

```ts
const { updated, textos } = await syncTemplatesDetalle(session.organizationId);
return Response.json({ ok: true, updated, textos });
```

El permiso (`negocio.configurar`) y el manejo de `TemplateError` no cambian.

`recordatorios-card.tsx` también llama a esta ruta (líneas ~88 y ~153), pero
no lee `updated` ni nada del cuerpo: el campo nuevo no le afecta.

### La pantalla

En `templates-client.tsx`:

1. El tipo de la respuesta de `sync` pasa a
   `{ updated: number; textos?: { name: string; language: string; variablesAntes: number; variablesAhora: number }[] }`.
   `textos` es opcional para tolerar un servidor viejo durante el despliegue.
2. El estado `syncMsg` pasa de `string | null` a
   `{ texto: string; avisos: string[] } | null`. Los `setSyncMsg` cambian así:
   - `setSyncMsg(null)` sigue igual;
   - el de error de red pasa a `{ texto: mensaje, avisos: [] }`.
3. Si no es `silent`:
   - `texto`: con `updated > 0`, «N plantilla(s) actualizada(s)», y si
     `textos` no está vacío, más « · Texto nuevo de Meta: «a» (es), «b» (es)».
     Sin cambios, «Todo al día»;
   - `avisos`: uno por cada entrada con `variablesAntes !== variablesAhora`:
     `«${name}» (${language}) pasó de ${variablesAntes} a ${variablesAhora} variables: revisa Ajustes → Agenda → Recordatorios y avisos`.
4. Pinta `texto` como hoy (`text-xs text-muted-foreground`). Cada aviso va en
   un `<p role="status">` con las clases que ya usa `whatsapp-wizard.tsx`
   (línea ~508): `rounded-md border border-warning-soft bg-warning-tint p-3 text-xs text-warning-text`.
5. El botón:
   - texto: «Actualizar desde Meta»;
   - `title`: «Trae de Meta el estado y el texto de cada plantilla».
6. La recarga `if (!silent || data.updated > 0) void refetch();` (línea ~144)
   no cambia. Por eso el texto nuevo aparece solo al abrir la pantalla.

### El wa-mock

En `src/app/api/dev/wa-mock/template-status/route.ts`.

**El esquema** (`bodySchema`) gana un campo:

```ts
/** 073 — Cambia el texto en el panel simulado, como una edición en el Administrador de WhatsApp. */
body: z.string().min(1).optional(),
```

Ojo con los nombres: la variable del request ya se llama `body` (`const body =
await parseBody(req, bodySchema)`), así que el campo nuevo es `body.data.body`.

**Dentro del `if (tpl) { … }`** que ya existe, antes de la rama de
`notify === false`:

```ts
if (body.data.body) {
  tpl.body = body.data.body;
  const componentes = tpl.components as { type?: string; text?: string }[] | undefined;
  const cuerpo = componentes?.find((c) => (c.type ?? "").toUpperCase() === "BODY");
  if (cuerpo) cuerpo.text = body.data.body;
}
```

Hace falta cambiar los dos:

- `tpl.body`, porque el envío del mock cuenta las variables de ahí;
- `components`, porque el `GET` lista `t.components ?? [{ type: "BODY", text: t.body }]`,
  y `createTemplate` sí guarda `components`.

`event` sigue siendo obligatorio en el esquema. Por eso toda llamada que
cambie el texto manda `{ wabaId, name, language, event: "APPROVED", notify:
false, body }`.

## Pruebas

### Unitarias: `tests/unit/plantillas-al-dia.test.ts`

Copia **solo estas partes** de `tests/unit/cuenta-de-mensajes.test.ts`, para
que `pnpm lint` no falle por imports o constantes sin usar:

- líneas 1–83: comentario, `env`, `creds`, los mocks de módulos y la base
  falsa `db`. Ajusta el comentario a la 073;
- líneas 97–99: `fetchMock` y `respond`;
- líneas 111–134: `beforeEach` y `afterEach`.

Importa solo `{ cambiosDeSync, cuerpoDeMeta, syncTemplates, syncTemplatesDetalle }`
de `@/server/whatsapp/templates`.

Las filas de `db.local` llevan `id`, `name`, `language`, `status`,
`category`, `body`, `waTemplateId` y `rejectionReason`. Meta responde con
`respond({ data: [...] })`; los `components` van como los manda Meta:
`[{ type: "BODY", text: "…" }]`.

| Caso | Qué comprueba |
|---|---|
| `cambiosDeSync` sin cambios | → `null` |
| solo cambia el texto | `set.body` nuevo, `texto` con las variables de antes y de ahora |
| Meta trae `{{1}}` y `{{3}}` | `body` local intacto; si nada más cambia, `null` |
| Meta sin `BODY` | igual que el anterior |
| fila sin `body` (como las de la 065) | no lanza; `variablesAntes: 0` |
| `id` distinto, lo demás igual | `set.waTemplateId` es el de Meta (AC4) |
| fila `rejected` con motivo local y Meta sin `rejected_reason`, solo cambia el texto | `set.rejectionReason` es el local |
| `syncTemplatesDetalle`: una fila y Meta con texto nuevo | un `update` con `body`; `textos` con 1; `updated` 1 (AC1) |
| Meta pasa de 3 a 4 variables | `textos[0]` con `variablesAntes: 3, variablesAhora: 4` (AC2) |
| todo igual | `updated: 0`, `textos: []`, `db.actualizados` vacío (AC5) |
| dos plantillas de Meta con el mismo `name` + `language` e `id` distintos | `db.actualizados` tiene **una** escritura |
| una plantilla nueva en Meta | se importa como hoy (`db.insertados`) y no sale en `textos` |
| `syncTemplates` | devuelve el mismo `updated`, como número |

### E2E: `scripts/e2e-plantillas-al-dia.mjs`

**Estructura**: la del encabezado de `scripts/e2e-cuenta-de-mensajes.mjs`:

- `api(path, opts)` con `fetch` y la cookie en una variable, y `body` como
  `JSON.stringify`;
- `ok()` con el contador;
- registro o login de `e2e@vocero.test` / `password-e2e-123`;
- `stamp`.

**Dos añadidos:**

- **Una IP distinta por corrida**: cada `fetch` manda la cabecera
  `x-forwarded-for: 10.73.<a>.<b>`, con `<a>` y `<b>` sacados de `Date.now()`.
  Si no, el límite de login (10 cada 10 min por IP) corta las corridas
  repetidas. El mismo valor va en `browser.newContext({ extraHTTPHeaders })`,
  como `scripts/e2e-recordatorios.mjs` líneas 70–76.
- **El mock limpio al empezar**: `DELETE /api/dev/wa-mock/outbox`, que
  reinicia todo el estado del mock (`outbox/route.ts`). Va antes de guardar la
  conexión.

**Pasos:**

1. **Guarda la conexión**: `PUT /api/settings/whatsapp` con
   `{ wabaId: "WABA-073-<stamp>", phoneNumberId: "PN-073-<stamp>", token: "tok-073", messagingAccountId: "" }`.
2. **Crea la plantilla**: `aviso_073_<stamp>` en `es`, `UTILITY`, cuerpo
   «Hola {{1}}, tu cita quedó cancelada.» y `examples: ["Ana"]`
   (`POST /api/templates`).
3. **Apruébala en el mock**: `POST /api/dev/wa-mock/template-status` con
   `{ wabaId, name, language: "es", event: "APPROVED", notify: false }`.
   Luego `POST /api/templates/sync`:
   - `updated ≥ 1`;
   - `textos` **no** trae `aviso_073_<stamp>`.
4. **Cámbiale el texto en el mock**: mismo endpoint, con
   `body: "Hola {{1}},\n\nTu cita quedó cancelada."` (más `event` y `notify`).
   Luego sync:
   - `textos` trae `{ name: "aviso_073_<stamp>", language: "es", variablesAntes: 1, variablesAhora: 1 }`;
   - `GET /api/templates` muestra ese cuerpo, idéntico. Es lo que lee la
     vista previa de Recordatorios (`recordatorios-card.tsx`);
   - `GET /api/calendar/recordatorios` trae el cuerpo nuevo en
     `plantillas[].body` (la lista de aprobadas; responde 404 si `AGENDA` no
     está encendida, por eso el `.env.e2e-073` la enciende).
5. **Sincroniza otra vez**: `updated: 0` y `textos: []`.
6. **Pasa a dos variables**: body «Hola {{1}}, tu cita del {{2}} quedó
   cancelada.» → sync → `textos` con 1 → 2.
7. **En el navegador** (Chromium como en `e2e-recordatorios.mjs`:
   `chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })`):
   1. Crea el contexto con la misma `x-forwarded-for` e inicia sesión
      **desde el contexto**, así la cookie queda en el navegador:
      `await ctx.request.post(\`${BASE}/api/auth/sign-in/email\`, { headers: { origin: BASE }, data: { email, password } })`.
   2. `page.goto(\`${BASE}/settings/templates\`)`. Espera a que la lista
      muestre el cuerpo de dos variables, y después
      `await page.waitForLoadState("networkidle")`. La pantalla sincroniza en
      silencio al montarse, y en desarrollo puede hacerlo dos veces: hay que
      dejarla terminar.
   3. **Recién entonces**, cambia el texto en el mock a «Hola {{1}}, tu cita
      del {{2}} a las {{3}} quedó cancelada.».
   4. Pulsa el botón `getByRole("button", { name: "Actualizar desde Meta" })`.
   5. Espera `getByText(/Texto nuevo de Meta: .*aviso_073_<stamp>/)`.
   6. Espera `getByText(/aviso_073_<stamp>.*pasó de 2 a 3 variables/)`.
   7. Comprueba que la lista muestra el cuerpo de tres variables.

   No uses un `getByText` con solo el nombre: aparece en la lista, en el
   mensaje y en el aviso, y el modo estricto de Playwright lanza error.

**Cierre**: termina con `process.exit(failures ? 1 : 0)` e imprime
`N/M comprobaciones`, como los demás guiones.

## Entorno local para la E2E

Todo corre en el worktree `../self-vocero-073`, con base y puerto propios.

**El archivo `.env.e2e-073`.** Toma los cuatro secretos de
`../self-vocero/.env`: `BETTER_AUTH_SECRET`, `ENCRYPTION_KEY`,
`META_WEBHOOK_VERIFY_TOKEN` y `BOT_API_KEY`. También el usuario y la
contraseña de su `DATABASE_URL`. **Nunca los imprimas.** El resto:

```bash
APP_BASE_URL=http://localhost:3273
PORT=3273
DATABASE_URL=postgresql://<usuario>:<contraseña>@127.0.0.1:5432/vocero_073
WA_MOCK_ENABLED=true
META_GRAPH_BASE_URL=http://localhost:3273/api/dev/wa-mock/graph
META_GRAPH_API_VERSION=v25.0
OPENROUTER_BASE_URL=http://localhost:3273/api/dev/ai-mock
OPENROUTER_API_TOKEN=x
OPENROUTER_MODEL=mock/agente
ZERNIO_BASE_URL=http://localhost:3273/api/dev/zernio-mock
ZOOM_BASE_URL=http://localhost:3273/api/dev/zoom-mock
ZOOM_OAUTH_BASE_URL=http://localhost:3273/api/dev/zoom-mock
GOOGLE_CAL_BASE_URL=http://localhost:3273/api/dev/google-mock
GOOGLE_OAUTH_BASE_URL=http://localhost:3273/api/dev/google-mock
CHANNELS=whatsapp,instagram,messenger,tiktok
AGENDA=on
AGENT_COALESCE_MS=1500
MEDIA_DIR=./.dev-media
BRAIN_DISPATCH_URL=http://127.0.0.1:3263/vocero/dispatch
```

Antes de usarlo, comprueba en el encabezado de `scripts/e2e-recordatorios.mjs`
si ese guion pide algo más. Si lo pide, añádelo.

**Instalar, migrar y arrancar:**

```bash
createdb -h 127.0.0.1 -p 5432 -U <usuario> vocero_073   # con PGPASSWORD del .env, sin imprimirla
pnpm install --frozen-lockfile
DATABASE_URL=<la de .env.e2e-073> pnpm db:migrate
node --env-file=.env.e2e-073 node_modules/next/dist/bin/next dev -p 3273
```

**Correr un guion:**

```bash
PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell \
  node --env-file=.env.e2e-073 scripts/e2e-plantillas-al-dia.mjs
```

Comprueba primero que esa ruta existe. Si no, busca otra
`chromium_headless_shell-*` en `~/Library/Caches/ms-playwright/`.

**Dos cuidados:**

- **`pnpm build` y `next dev` chocan**: los dos usan `.next/`. Para el
  servidor de desarrollo antes de `pnpm build` y vuelve a arrancarlo
  después. Al reiniciarlo, el mock pierde su estado en memoria; los guiones
  vuelven a guardar la conexión al empezar.
- **El `.env.e2e-073` queda sin commit.** `.gitignore` ya cubre `.env.*`.

## Puerta técnica

```bash
pnpm typecheck && pnpm lint && pnpm build && pnpm test
```

Más los guiones E2E en verde: el nuevo y los de regresión de Q05. Las pruebas
de la 065 (`cuenta-de-mensajes`) y `templates` no se editan.

Para correr un archivo de pruebas suelto: `pnpm test tests/unit/<archivo>.test.ts`,
**sin `--`**. Con `--`, pnpm 11 se lo pasa a vitest y vitest ignora el filtro.

## Riesgos

- **Una edición en Meta que Vocero no sabe enviar**, por ejemplo con variables
  con salto: el texto local no cambia (D1) y el envío sigue como hoy. No
  empeora nada.
- **Meta devuelve el texto en revisión mientras la versión aprobada sigue
  activa.** Se copia igual: el estado pasa a `pending` en el mismo sync y
  `sendTemplate` no envía una pendiente. Es lo que ya pasa hoy con el estado.

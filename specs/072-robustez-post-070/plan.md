# Plan 072 — Robustez e higiene de pruebas tras la 070

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para implementar [tasks.md](tasks.md) tarea por tarea. Las tareas usan casillas (`- [ ]`).

**Objetivo:** que ninguna llamada a Meta deje un candado tomado sin límite, que el panel del contacto nunca pinte ni guarde datos de otro paciente, y que los guiones E2E de la agenda den verde a cualquier hora y en cualquier orden sobre una sola base local.

**Arquitectura:** sin módulos nuevos de servidor ni migraciones. El tiempo límite vive en el cliente central de Meta (`src/lib/meta/client.ts`) y llega a los llamadores como el `MetaApiError` de `status 0` que ya entienden. El barrido de recordatorios gana un cortacircuito junto al que ya tiene para `reintentar`. El panel adopta el patrón de la 070 (`useNotasDelContacto`). Los guiones comparten dos ayudas nuevas en `scripts/lib/` y un corredor que los encadena.

**Stack:** Next.js 15 (App Router) · TypeScript estricto · Vitest (`tests/unit/`, entorno `node`; los componentes se prueban con `renderToStaticMarkup`) · guiones E2E `scripts/e2e-*.mjs` contra la app viva con wa-mock y Playwright.

**Spec:** [spec.md](spec.md) · **Tareas:** [tasks.md](tasks.md)

## Restricciones globales

- Cero migraciones y cero dependencias nuevas.
- Toda consulta nueva con `scoped()` (`src/lib/db/tenant.ts`); todo input externo con Zod. (Esta feature no agrega rutas con cuerpo nuevo.)
- No tocar el guardarraíl de `is_test` (`sendTemplate`, `sendText`, el sender). Una cita o conversación de prueba jamás llega a Meta.
- `AGENDA` apagada ⇒ lo de la agenda sigue en 404. El modo lento del wa-mock y todo `/api/dev/*` siguen tras `mockGuard()` (`src/lib/dev-guard.ts`).
- Logs: solo IDs y códigos. Un tiempo agotado no escribe el token, la URL con el número ni el cuerpo.
- Ninguna comprobación E2E existente se borra ni cambia su valor esperado.
- Textos de UI en español, tuteo, tono colombiano neutro.
- Gate de cada PR: `pnpm typecheck && pnpm lint && pnpm build && pnpm test` + el guion E2E de la tarea.

## Focos de revisión

Condiciones que más pueden morder; cada una tiene su prueba en la tarea dueña.

1. **El límite también corta la lectura del cuerpo.** `res.text()` va fuera del `try` de `fetch` en `graphRequest`: un Meta que manda cabeceras y se calla colgaría igual. Prueba: T02, caso «cuerpo colgado».
2. **Un tiempo agotado jamás se reintenta.** Debe acabar `incierto`, nunca `reintentar` ni `fallido`. Prueba: T02 (`clasificarFalloEnvio`) y T06 (E2E: un solo mensaje en el outbox tras dos barridos).
3. **El lease no puede vencer antes que el límite.** `LEASE_ENVIO_MS` (600 000) debe ser mucho mayor que `META_TIEMPO_LIMITE_MS`. Si no, el barrido cerraría como `incierto` una fila que el envío todavía va a anotar. Prueba: T04.
4. **Al cambiar de contacto, la ficha del anterior no se escribe en el nuevo.** Prueba: T07 (unitaria de `trasLeerFicha`) y T10 (E2E con la lectura retenida).
5. **Vaciar la base solo con permiso.** `vaciarBase` sin `E2E_VACIAR_BASE=si`, o con una base que no es desechable, lanza antes de abrir conexión. Prueba: T11.

## 1. Flujo del tiempo límite

```
llamador (envío, aviso, recordatorio, plantillas, conexión, CAPI, typing…)
   └─► graphRequest(path, { token, tiempoLimiteMs? = 15 000 })
          fetch(url, { signal: AbortSignal.timeout(ms) })
            ├─ responde a tiempo ─► como hoy
            └─ se agota (en fetch o en res.text()) ─► MetaApiError(status 0, type "timeout",
                                                        "Meta no respondió a tiempo")
   └─► el llamador ya traduce status 0 a «Meta no disponible»:
          callGraphSend ─► SendError("meta_unavailable", MENSAJE_TIEMPO_AGOTADO)   (503 en la bandeja)
          sendTemplate (vía callGraphSend) ─► clasificarFalloEnvio ⇒ "incierto"     (recordatorio o aviso)
          barrerOrganizacion: incierto + motivo meta_unavailable ⇒ no reclama más en esa organización
```

## 2. Tiempo límite en las llamadas a Meta (M1–M3)

### 2.1 `src/lib/meta/client.ts`

```ts
/** 072 — Lo más que se espera a Graph en una llamada JSON. */
export const META_TIEMPO_LIMITE_MS = 15_000;
/** 072 — Subir o bajar un adjunto (hasta 16 MB de video). */
export const META_TIEMPO_LIMITE_ARCHIVOS_MS = 60_000;

/** El error de `fetch` (o de leer el cuerpo) es el de `AbortSignal.timeout`. */
export function esTiempoAgotado(err: unknown): boolean;
// true si `err` (o `err.cause`) es un objeto con `name === "TimeoutError"`.

/**
 * El MetaApiError de una llamada que no llegó a tener respuesta: status 0.
 * Con tiempo agotado: type "timeout" y mensaje "Meta no respondió a tiempo".
 * Si no: type null y `mensajeDeRed` (el texto que cada llamador usa hoy).
 */
export function errorDeRed(cause: unknown, mensajeDeRed: string): MetaApiError;

export class MetaApiError extends Error {
  // … igual que hoy, más:
  /** 072 — La llamada se cortó por tiempo: pudo haber llegado a Meta. */
  get tiempoAgotado(): boolean; // this.type === "timeout"
}

export async function graphRequest<T>(
  path: string,
  opts: { method?: "GET" | "POST" | "DELETE"; token: string; body?: unknown; tiempoLimiteMs?: number }
): Promise<T>;
```

Reglas de `graphRequest`:

- `const signal = AbortSignal.timeout(opts.tiempoLimiteMs ?? META_TIEMPO_LIMITE_MS)`, pasado a `fetch`.
- `catch` de `fetch` ⇒ `throw errorDeRed(cause, "No se pudo contactar la API de Meta")`.
- `res.text()` va en su propio `try`; su `catch` ⇒ `throw errorDeRed(cause, "Meta cortó la respuesta")`.
- El resto (JSON, `!res.ok`) no cambia.
- `isAuthError` no cambia: un `status 0` nunca es de autenticación.

### 2.2 Llamadas a Meta fuera de `graphRequest`

| Archivo · función | Cambio | Qué ve quien llama |
|---|---|---|
| `src/server/whatsapp/media.ts` · `uploadGraphMedia` | `signal: AbortSignal.timeout(META_TIEMPO_LIMITE_ARCHIVOS_MS)`; `catch` ⇒ `errorDeRed(cause, "No se pudo contactar la API de Meta")`; `res.text()` en su `try` con `errorDeRed(cause, "Meta cortó la respuesta")`. | El `catch` de `sendMedia` (`src/server/inbox/send.ts`) ya convierte cualquier `MetaApiError` que no sea de autenticación en `SendError("upload_failed")` y guarda el mensaje como fallido: subir un adjunto no envía nada todavía, así que no hay duda de duplicado. |
| `src/server/whatsapp/media.ts` · `downloadGraphMedia` | El `graphRequest` de la metadata queda con el límite por defecto. La descarga (`fetch(meta.url, …)`) gana `signal: AbortSignal.timeout(META_TIEMPO_LIMITE_ARCHIVOS_MS)`. `res.arrayBuffer()` va en un `try` que lanza `new MediaFetchError("No se pudo descargar el adjunto")` (sin `gone`). | Como con cualquier `MediaFetchError` sin `gone`: `ensureAssetAvailable` deja el adjunto en `failed` y `/api/bot/media/[mediaId]` contesta 502. |
| `src/server/instagram/send.ts` · `fetchJson` (privada) | `signal: AbortSignal.timeout(META_TIEMPO_LIMITE_MS)` combinado con lo que traiga `init` (`method`, `headers`, `body`; hoy no trae `signal`); `catch` ⇒ `errorDeRed(cause, "No se pudo contactar la API de Instagram")`; `res.text()` en su `try` ⇒ `errorDeRed(cause, "Instagram cortó la respuesta")`. | `callInstagramSend` (`send.ts`) ya traduce status 0 a `meta_unavailable`. |
| `src/app/api/bot/typing/route.ts` · `POST` | `graphRequest(…, { …, tiempoLimiteMs: TIEMPO_LIMITE_ESCRIBIENDO_MS })` con `const TIEMPO_LIMITE_ESCRIBIENDO_MS = 5_000;` **sin `export`**: un archivo de ruta de Next solo exporta `GET`, `POST`, `dynamic`… | Su `catch` ya contesta `{ ok: false, reason: "meta_error" }`. |
| `src/server/inbox/send.ts` · `callGraphSend` | Dentro de `if (err instanceof MetaApiError)`, como primera línea (antes de `if (err.isAuthError)` y de la rama `status === 0 \|\| status >= 500`): `if (err.tiempoAgotado) throw new SendError("meta_unavailable", MENSAJE_TIEMPO_AGOTADO)`. | Bandeja: 503 `meta_unavailable` con ese texto. Recordatorios y avisos: `incierto`. |

```ts
// src/server/inbox/send.ts
export const MENSAJE_TIEMPO_AGOTADO =
  "Meta no respondió a tiempo. Pudo haber salido: revisa la conversación antes de reenviar.";
```

Los demás llamadores de `graphRequest` no cambian. `src/server/whatsapp/connect.ts`, `embedded.ts`, `templates.ts` y `src/app/api/settings/messenger/route.ts` ya tratan `status === 0` como Meta no disponible (el verificador lo comprueba con `grep -n "status === 0"`, tasks Q02). `src/server/messenger/send.ts` deja pasar el `MetaApiError` y lo traduce `src/server/inbox/send.ts`; `src/lib/meta/capi.ts` y `src/server/whatsapp/media.ts` (la metadata) tratan cualquier `MetaApiError` como fallo, sin mirar el status.

### 2.3 Barrido de recordatorios (`src/server/recordatorios/barrido.ts`)

En `barrerOrganizacion`, junto a `let sinConexion = false;`:

```ts
// 072: tras un `incierto` porque Meta no contestó, los demás de esta organización correrían la misma suerte.
let metaSinResponder = false;
…
} else if (sinConexion || metaSinResponder || cupo.envios <= 0) {
  continue;
}
…
const { estado, motivo } = await enviarRecordatorio({ … });
…
if (estado === "reintentar") sinConexion = true;
if (estado === "incierto" && motivo === "meta_unavailable") metaSinResponder = true;
```

- Las `omitir` de esa organización se siguen anotando (como con `sinConexion`).
- Las otras organizaciones del mismo barrido no se afectan.
- Nada se reclama de lo saltado: sin fila, el planificador lo vuelve a decidir en el siguiente barrido.
- Ni `fallos.ts`, ni `envio.ts`, ni el lease cambian: `clasificarFalloEnvio` ya devuelve `incierto` para `SendError("meta_unavailable")`.

### 2.4 wa-mock lento (`src/app/api/dev/wa-mock/graph/[...path]/route.ts`)

```ts
/** 072 — Con un token que termina así, Meta «no contesta» a los envíos a tiempo. */
const LENTO = "-lento";
/** Más que META_TIEMPO_LIMITE_MS (15 s) y que el límite de «escribiendo…» (5 s). */
const DEMORA_LENTA_MS = 20_000;
```

- En `POST`, rama `path[1] === "messages"` con `body.status === "read"`: si `token.endsWith(LENTO)`, `await new Promise((r) => setTimeout(r, DEMORA_LENTA_MS))` antes de responder.
- En `POST`, rama `path[1] === "messages"` (envío): primero `state.outbox.push(…)` como hoy, **después** la misma espera, y luego la respuesta de siempre. Así el mensaje «sale» aunque el CRM no se entere.
- `GET` (validar el token al conectar) y `media` no esperan: conectar con `tok-…-lento` funciona normal.

## 3. Panel del contacto (P1–P3)

### 3.1 La ficha del contacto a la vista

```ts
// src/components/use-ficha-del-contacto.ts — "use client"
import type { FichaDto, FichaValue } from "@/lib/types";

export type FichaDelContacto = {
  contactId: string;
  /** `null` mientras no se haya leído bien la de ESTE contacto. */
  ficha: FichaDto | null;
  /** La primera lectura falló y todavía no llega una buena. */
  fallo: boolean;
};

/** Pura. Qué queda tras leer el contacto (`contacto` ausente = la lectura falló). */
export function trasLeerFicha(
  estado: FichaDelContacto,
  contactId: string,
  contacto: { ficha?: FichaDto | null } | null | undefined
): FichaDelContacto;

/** Pura. El parche optimista; solo si la ficha es de ese contacto y ya se leyó. */
export function conParche(
  estado: FichaDelContacto,
  contactId: string,
  patch: Record<string, FichaValue | null>
): FichaDelContacto;

/** Pura. «lista» | «cargando» | «fallo», para FichaPanel. */
export function comoEstaLaFicha(estado: FichaDelContacto): "lista" | "cargando" | "fallo";

export function useFichaDelContacto(contactId: string): FichaDelContacto & {
  olvidar: () => void;                       // al cambiar de contacto
  alPedirContacto: () => (contacto: { ficha?: FichaDto | null } | null | undefined) => void;
  aplicarParche: (patch: Record<string, FichaValue | null>) => void;
};
```

Reglas de las puras:

- `trasLeerFicha`: si `estado.contactId !== contactId` ⇒ `estado` sin cambios. Si `contacto` existe ⇒ `{ contactId, ficha: contacto.ficha ?? {}, fallo: false }`: la ficha **sí** se refresca en vivo, porque el agente la va llenando. Si no existe y `estado.ficha !== null` ⇒ `estado` (una relectura fallida no borra lo que se ve). Si no existe y `estado.ficha === null` ⇒ `{ contactId, ficha: null, fallo: true }`.
- `conParche`: si `estado.contactId !== contactId` o `estado.ficha === null` ⇒ `estado`. Si no, copia de `ficha` donde `null` borra la clave y cualquier otro valor la pone.
- `comoEstaLaFicha`: `ficha !== null` ⇒ `"lista"`; si no, `fallo` ⇒ `"fallo"`; si no ⇒ `"cargando"`.
- El hook copia la forma de `useNotasDelContacto` (`src/components/inbox/use-notas-contacto.ts`): `vuelta` en un `useRef` que sube al `olvidar`; `alPedirContacto` captura la vuelta y descarta lo que llegue de una vuelta vieja; el estado de otro contacto se lee como `{ contactId, ficha: null, fallo: false }`.

### 3.2 `FichaPanel` (`src/components/ficha-panel.tsx`)

```ts
export function FichaPanel(props: {
  ficha: FichaDto;
  onSave: (patch: Record<string, FichaValue | null>) => Promise<void>;
  /** 072 — Sin «lista», no se puede agregar, editar ni borrar. Por defecto "lista". */
  estado?: "lista" | "cargando" | "fallo";
}): JSX.Element;
```

- `"cargando"` ⇒ en lugar de las entradas y de «Todavía vacía…», el texto `Cargando la ficha…`. Sin botón «Agregar».
- `"fallo"` ⇒ `No pudimos leer la ficha. Recarga la página para verla y editarla.` con `role="status"`. Sin «Agregar».
- `"lista"` ⇒ como hoy.
- Quien lo usa le pone `key={contactId}`: al cambiar de contacto, React lo monta de nuevo y el borrador (`editando`, `borrador`, `agregando`, `claveNueva`, `valorNuevo`) se pierde.

### 3.3 `ContactPanel` (`src/components/inbox/contact-panel.tsx`) y `LeadDrawer` (`src/components/pipeline/lead-drawer.tsx`)

- Se quita `const [ficha, setFicha] = useState<FichaDto>({})`. En su lugar va `const ficha = useFichaDelContacto(contactId)`, con `olvidar` y `alPedirContacto`.
- `refetch` y `refreshLive` del panel llaman `const anotarFicha = ficha.alPedirContacto()` antes del `fetch`, y `anotarFicha(detail?.contact)` donde hoy está `setFicha(...)`. Va también cuando `detail` es `null`, para anotar el fallo.
- El efecto de cambio de contacto llama `olvidarFicha()` junto a `olvidarBaja()` y `olvidarNotas()`.
- `saveFicha(patch)`:
  ```ts
  const paraQuien = contactId;
  if (ficha.contactId !== paraQuien || ficha.ficha === null) return;
  ficha.aplicarParche(patch);
  await fetch(`/api/contacts/${paraQuien}`, { method: "PATCH", … body: JSON.stringify({ ficha: patch }) }).catch(() => null);
  if (aLaVista.current === paraQuien) void refreshLive();
  ```
- `<FichaPanel key={contactId} ficha={ficha.ficha ?? {}} estado={comoEstaLaFicha(ficha)} onSave={saveFicha} />`.
- `LeadDrawer`: igual con `contactId = lead.contact.id`. `cargarFicha` usa `alPedirContacto` y descarta lo de otro contacto. El `useEffect(() => setAnuncio(null), [contactId])` existente llama también `olvidar()`; debe seguir declarado **antes** del efecto que llama `cargarFicha`, para que el olvido corra primero. El `key` es `contactId`.

### 3.4 Notas que no se guardaron (P2)

En `ContactPanel`:

```ts
/** 072 — El contacto cuyas notas no se pudieron guardar; null si nada falló. */
const [notasSinGuardar, setNotasSinGuardar] = useState<string | null>(null);

async function saveNotes() {
  if (notas.texto === null) return;
  const paraQuien = contactId;
  setSavingNotes(true);
  const res = await fetch(`/api/contacts/${paraQuien}`, { … body: JSON.stringify({ notes: notas.texto }) }).catch(() => null);
  setSavingNotes(false);
  if (aLaVista.current === paraQuien) setNotasSinGuardar(res?.ok ? null : paraQuien);
}
```

- Bajo el botón de guardar notas: `{notasSinGuardar === contactId && <p role="alert" className="mt-2 text-[11px] text-destructive">No se guardaron las notas. Vuelve a intentarlo.</p>}`.
- El efecto de cambio de contacto hace `setNotasSinGuardar(null)`.

### 3.5 Trampa de foco del diálogo de confirmar (P3)

```ts
// src/lib/foco.ts — pura, sin DOM
/** Lo que se puede enfocar con Tab dentro de un diálogo. */
export const ENFOCABLES =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A qué control mandar el foco al pulsar Tab: un índice, o `null` para
 * dejar que el navegador avance solo. `actual` es -1 si el foco está fuera.
 */
export function destinoDelTab(input: { total: number; actual: number; haciaAtras: boolean }): number | null;
```

Reglas: `total === 0` ⇒ `null`. `actual === -1` ⇒ `haciaAtras ? total - 1 : 0`. `haciaAtras && actual === 0` ⇒ `total - 1`. `!haciaAtras && actual === total - 1` ⇒ `0`. Si no ⇒ `null`.

En `ConfirmarCambioCita` (`src/components/bookings/confirmar-cambio-cita.tsx`): `const caja = useRef<HTMLDivElement>(null)` en el `div role="dialog"`, y un `useEffect` sin dependencias que registra en `document` un `keydown`:

```ts
if (e.key !== "Tab" || !caja.current) return;
const controles = [...caja.current.querySelectorAll<HTMLElement>(ENFOCABLES)];
const destino = destinoDelTab({ total: controles.length, actual: controles.indexOf(document.activeElement as HTMLElement), haciaAtras: e.shiftKey });
if (destino === null) return;
e.preventDefault();
controles[destino]?.focus();
```

y lo quita al desmontar. `inert` del cajón y `autoFocus` de «Volver» no cambian.

## 4. Contexto del cerebro (C1)

En `src/server/agenda/context.ts`:

```ts
export type CitaEnContexto = CitaVigente & {
  /** 070 — … 072: se omite si no se pudo leer (nunca `[]` por un error). */
  recordatoriosEnviados?: { antes: string; enviadoAt: string }[];
};

/** 072 — exportada para su prueba; solo la usa este módulo. */
export async function conRecordatorios(organizationId: string, cita: CitaVigente | null): Promise<CitaEnContexto | null>;
```

- `try { return { ...cita, recordatoriosEnviados: await recordatoriosEnviadosParaBot(organizationId, cita.id) }; }`
- `catch (err) { console.error(\`[agenda] recordatorios de la cita ${cita.id}: no se pudieron leer (${err instanceof Error ? err.name : typeof err})\`); return { ...cita }; }`
- `docs/openapi.json`: a la descripción de `recordatoriosEnviados` se le agrega «Se omite si el CRM no pudo leerlos: no significa que no haya salido ninguno.»

## 5. Organización de la instancia sin caché en pruebas

En `src/server/bot/auth.ts`, `resolveInstanceOrg`:

```ts
// 072: con los mocks, un guion puede vaciar la base; la organización guardada quedaría apuntando a una borrada.
if (cachedOrgId && !isMockEnabled()) return cachedOrgId;
```

`isMockEnabled` se importa de `@/lib/env`. Con los mocks apagados, nada cambia.

## 6. Guiones E2E (E1–E3)

### 6.1 `scripts/lib/base-e2e.mjs`

```js
/** La cuenta que comparten los guiones de la agenda. */
export const CUENTA_E2E = { email: "e2e@vocero.test", password: "password-e2e-123", name: "Operador E2E" };

/** Local y desechable: termina en _pruebas o empieza por vocero_0NN (el patrón de e2e-bajas.mjs). */
export function esBaseDesechable(databaseUrl) // → boolean; URL inválida → false
// host 127.0.0.1 o localhost, y pathname que cumple /(_pruebas|\/vocero_0\d\d[a-z0-9_]*)$/

/** Base desechable Y permiso explícito. */
export function puedeVaciar(env = process.env) // → env.E2E_VACIAR_BASE === "si" && esBaseDesechable(env.DATABASE_URL ?? "")

/** Por qué no se puede vaciar, en una frase para el que corre el guion; null si se puede. */
export function motivoParaNoVaciar(env = process.env) // → string | null

/** TRUNCATE organization, "user" CASCADE. Lanza Error(motivoParaNoVaciar) antes de conectar si no se puede. */
export async function vaciarBase(env = process.env) // → Promise<void>

/** Para los guiones que piden una base SIN organización. */
export async function prepararBaseVacia(env = process.env) // → Promise<"ya_vacia" | "vaciada">
// cuenta las filas de organization; 0 ⇒ "ya_vacia"; >0 y puedeVaciar ⇒ vaciarBase ⇒ "vaciada";
// >0 sin permiso ⇒ lanza Error("Esta base ya tiene una organización. Córrelo sobre una base vacía o con E2E_VACIAR_BASE=si (base local _pruebas o vocero_0NN).")

/**
 * Entra con la cuenta compartida: registrarse → si no, entrar → si no, y con
 * permiso, vaciar la base y registrarse. `registrar` y `entrar` hacen la
 * petición con la sesión del guion y devuelven el código HTTP.
 */
export async function entrarConCuentaE2E({ registrar, entrar, env = process.env }) // → Promise<"registrada" | "entro" | "vaciada_y_registrada">
// sin permiso y sin poder entrar ⇒ lanza Error("No existe e2e@vocero.test y el registro está cerrado: …" + motivoParaNoVaciar)
```

- Usa `postgres` (ya es dependencia) con `{ max: 1, onnotice: () => {} }` y cierra la conexión al terminar (`sql.end()`).
- Ningún mensaje imprime la URL de la base completa: solo su nombre (`new URL(url).pathname.slice(1)`).

Quién la usa (tarea T13):

| Guion | Antes | Después |
|---|---|---|
| `scripts/e2e-recordatorios.mjs` (`seccionPreparacion`, línea ~109) | registrar → entrar con `credenciales` | `entrarConCuentaE2E` |
| `scripts/e2e-recordatorios-sin-agenda.mjs` (`main`, línea ~100) | entrar → registrar | `entrarConCuentaE2E` |
| `scripts/e2e-calendario.mjs` (línea ~147) | registrar → entrar | `entrarConCuentaE2E` |
| `scripts/e2e-templates-multivar.mjs` (línea ~103) | registrar → entrar | `entrarConCuentaE2E` |
| `scripts/e2e-resultados.mjs` (`main`, línea ~159) | registrar → entrar | `entrarConCuentaE2E` |
| `scripts/e2e-bajas.mjs` (`main`, línea 89) | `TRUNCATE` siempre | `await prepararBaseVacia()` |
| `scripts/e2e-citas-meet.mjs` (antes del primer `entrar`) | exige base vacía (cabecera) | `await prepararBaseVacia()` |
| `scripts/e2e-roles-sedes-unica.mjs` (primera línea del `try`) | exige base vacía | `await prepararBaseVacia()` |

### 6.2 `scripts/lib/horario-e2e.mjs` (E1)

```js
/** La zona Etc/GMT±N donde, en `ahora`, son las 12 del día (±30 min). */
export function zonaDondeEsMediodia(ahora = new Date()) // → string
// desfase = 12 − ahora.getUTCHours(); llevado a −11..+12 (si >12, −24).
// 0 ⇒ "Etc/GMT"; desfase > 0 ⇒ `Etc/GMT-${desfase}`; desfase < 0 ⇒ `Etc/GMT+${-desfase}` (el signo de Etc va al revés).

/** De 00:00 a 23:59 los siete días, en esa zona, sin fechas cerradas. */
export function horarioSiempreAbierto(ahora = new Date(), umbralMinutos = 25)
// → { weeklyHours: { mon…sun: [{ start: "00:00", end: "23:59" }] }, timezone: zonaDondeEsMediodia(ahora), umbralMinutos, fechasCerradas: [] }

/**
 * Los cuerpos de PUT /api/settings/operacion que abren todo, a partir de lo
 * que devolvió GET /api/settings/operacion (`{ sedes, recepcion }`).
 * Conserva modoReparto, cupo y umbralMinutos de cada uno.
 */
export function cuerposParaAbrir(operacion, ahora = new Date())
// → [ ...sedes.map(s => ({ tipo: "sede", sedeId: s.id, modoReparto: s.modoReparto, cupo: s.cupo, horario: horarioSiempreAbierto(ahora, s.horario.umbralMinutos) })),
//     ...(recepcion ? [{ tipo: "recepcion", horario: horarioSiempreAbierto(ahora, recepcion.horario.umbralMinutos) }] : []) ]
```

El esquema (`src/server/equipo/validacion-operacion.ts`) acepta `00:00`–`23:59` y cualquier zona IANA válida; `Etc/GMT-12`…`Etc/GMT+11` lo son.

Uso:

- `scripts/e2e-resultados.mjs`: después de guardar la conexión de WhatsApp (la recepción necesita número), `GET /api/settings/operacion` y un `PUT` por cuerpo; `ok("el horario de atención queda abierto durante la corrida", todos 200)`. Luego, justo antes de `// Movimientos por la API del pipeline`, el propietario toma (`accion: "asumir"`) los hilos 1, 2, 4, 7 y 8 con la función `asumir` copiada de `scripts/e2e-calendario.mjs` (líneas 95-107, reintento ante 409), adaptada a la forma `{ res, json }` del `api` de este guion; `ok("el propietario toma los hilos que va a operar", todos 200)`.
- `scripts/e2e-roles-sedes-unica.mjs`: tras `PUT /api/settings/whatsapp` y antes de encender el agente, lo mismo con su `api` (que ya valida el status 200). Su `deepEqual` del outbox no cambia.

### 6.3 Corredor en orden (E2)

```js
// scripts/lib/suites-e2e.mjs — pura
export const SUITES; // nombre → { guion: string, entorno: Record<string,string>, conLogDelServidor?: true }
export const ORDEN_POR_DEFECTO; // string[]: todas las de SUITES
export function leerOrden(argumentos) // string[] (process.argv.slice(2)) → string[]
// ignora "--"; sin lista ⇒ ORDEN_POR_DEFECTO; "a,b,c" ⇒ ["a","b","c"];
// un nombre desconocido o repetido ⇒ lanza Error que lista los válidos.
export function entornoDeSuite(nombre, { logDelServidor }) // → Record<string,string>
// { ...SUITES[nombre].entorno, E2E_VACIAR_BASE: "si", ...(conLogDelServidor ? { DEV_LOG: logDelServidor } : {}) }
export function revisarEntorno(env) // → string[] (vacío = todo bien)
// "APP_BASE_URL debe ser local con puerto" · "DATABASE_URL debe ser local y terminar en _pruebas"
// · "WA_MOCK_ENABLED debe ser true" · "BOT_API_KEY debe tener 16 caracteres o más"
// · "Quita BRAIN_DISPATCH_URL de .env: el corredor la pone por guion" (igual con BRAIN_HEALTH_URL)
```

| Nombre | `guion` | `entorno` |
|---|---|---|
| `bajas` | `scripts/e2e-bajas.mjs` | `{}` |
| `recordatorios` | `scripts/e2e-recordatorios.mjs` | `{ AGENDA: "on" }` |
| `recordatorios-sin-agenda` | `scripts/e2e-recordatorios-sin-agenda.mjs` | `{ AGENDA: "off" }`, `conLogDelServidor: true` |
| `calendario` | `scripts/e2e-calendario.mjs` | `{ AGENDA: "on" }` |
| `citas-meet` | `scripts/e2e-citas-meet.mjs` | `{ AGENDA: "on" }` |
| `templates-multivar` | `scripts/e2e-templates-multivar.mjs` | `{}` |
| `roles-sedes-unica` | `scripts/e2e-roles-sedes-unica.mjs` | `{ BRAIN_DISPATCH_URL: "http://127.0.0.1:3568/dispatch", BRAIN_HEALTH_URL: "http://127.0.0.1:3568/health" }` |
| `resultados` | `scripts/e2e-resultados.mjs` | `{ BRAIN_DISPATCH_URL: "http://127.0.0.1:3261/vocero/dispatch", OPENROUTER_API_TOKEN: "token-de-mentira", OPENROUTER_MODEL: "mock/agente", AGENT_COALESCE_MS: "1500", CHANNELS: "whatsapp,instagram,messenger,tiktok" }` |
| `panel-contacto` | `scripts/e2e-panel-contacto.mjs` | `{}` |
| `meta-lenta` | `scripts/e2e-meta-lenta.mjs` | `{}` |

`ORDEN_POR_DEFECTO` es el de la tabla. El entorno de `resultados` es el que dio verde en la 070, copiado aquí: no hace falta ningún archivo de la 070.

`scripts/e2e-en-orden.mjs` (se corre con `node --env-file=.env`, `pnpm test:e2e:en-orden [lista]`):

1. `revisarEntorno(process.env)`: si hay problemas, los imprime y sale con 1.
2. `orden = leerOrden(process.argv.slice(2))`. `puerto = new URL(APP_BASE_URL).port`.
3. `carpeta = scratch/e2e-en-orden/<AAAAMMDD-HHMMSS>/` (`scratch/` ya está en `.gitignore`).
4. Por cada guion, numerado desde 1:
   1. Libera el puerto: `lsof -tiTCP:<puerto> -sTCP:LISTEN` y `kill` a cada PID; espera hasta 20 s a que quede libre.
   2. Levanta `pnpm dev --port <puerto>` con `env: { ...process.env, ...entornoDeSuite(nombre, { logDelServidor }) }`, `detached: true` y su salida a `<carpeta>/<n>-<nombre>.servidor.log` (ese archivo es `logDelServidor`).
   3. Espera `GET <APP_BASE_URL>/api/health` en 200, hasta 180 s. Si no llega, anota el guion como fallido («la app no arrancó») y sigue con el siguiente.
   4. Corre `node --env-file=.env <guion>` con el mismo `env`. La salida va a `<carpeta>/<n>-<nombre>.log` y a la consola, con prefijo `[<nombre>]`. Anota el código de salida y los segundos.
   5. `process.kill(-servidor.pid, "SIGTERM")` (todo el grupo) y espera a que el puerto quede libre.
5. Imprime una tabla `n · guion · código · segundos` y la carpeta. Sale con 1 si algún código ≠ 0.

No vacía la base entre guiones: esa es la prueba. Cada guion se prepara solo con §6.1.

### 6.4 Higiene de comprobaciones (E3)

| Lugar | Problema | Arreglo |
|---|---|---|
| `scripts/e2e-recordatorios.mjs` · `seccionAvisosUI`, «en otra cita no queda la advertencia anterior» (línea ~2879) | `abrirCita` hace `pagina.goto`: la advertencia nunca podría quedar, la comprobación no puede fallar. | Antes de cambiar de cita, comprobar que la advertencia de h4 **sí** se ve (control positivo). Abrir h5 sin recargar con `cambiarDeCitaSinRecargar(pagina, h5)`: clic en el evento si se ve; si no, clic en «Día siguiente» (`getByRole("button", { name: "Día siguiente", exact: true })`, el `aria-label` de `NavButton` en `src/components/bookings/calendar-toolbar.tsx`) hasta 14 veces hasta que se vea. «Día siguiente» existe porque `abrirCita` deja el calendario en la vista `dia` (en `semana` sería «Semana siguiente»). Nunca `goto`. |
| `scripts/e2e-recordatorios.mjs` · `seccionAvisosUI`, «Meta rechaza la de cancelación» (línea ~2868) | Si algo lanza entre el rechazo y la reaprobación (línea ~2889), la plantilla queda rechazada para el resto del guion. | `let cancelacionRechazada = false;` en `true` tras el rechazo y en `false` tras la reaprobación; en el `finally` de la sección (línea ~2957): `if (cancelacionRechazada) await aprobarPlantilla(PLANTILLA_CANCELACION.name);`. |
| `scripts/e2e-citas-meet.mjs` · línea 267 | `.first()` elige el «Guardar» de la agenda por orden en el DOM. | `ajustes.locator('xpath=//button[normalize-space()="Guardar"][not(ancestor::*[@aria-label="Recordatorios y avisos"])]')`. La tarjeta de recordatorios es `role="region"` con ese `aria-label` (`src/components/settings/recordatorios-card.tsx:168`). |
| `scripts/e2e-recordatorios-sin-agenda.mjs` · línea ~97 | «sin la línea [boot] recordatorios de cita» no tiene control positivo. | `src/instrumentation-node.ts`, `resumeRecordatorios`: con la agenda apagada, `console.log("[boot] recordatorios de cita: apagados (AGENDA=off)")` antes del `return`. La comprobación existente `ok("sin la línea «[boot] recordatorios de cita»", … !log.includes("[boot] recordatorios de cita"))` fallaría con la línea nueva: se **reemplaza** por dos más estrictas, que el log **incluya** esa línea y **no incluya** `"[boot] recordatorios de cita: un barrido"`. Es la única comprobación existente que cambia en la 072. |

## 7. Lo que no cambia

- La clasificación de fallos (`clasificarFalloEnvio`), `comoQuedo`, el lease, `envio_cita`, los candados y el orden «reclamar → bloquear → enviar».
- Los textos de `textoSinAviso` (ya hay uno para `incierto`).
- Los códigos HTTP de todas las rutas.
- El contrato de `/api/bot/*`, salvo que `recordatoriosEnviados` puede faltar (ya era opcional en `docs/openapi.json`; en el tipo `CitaEnContexto` pasa a opcional ahora).
- El esquema de la base.

## 8. Salida

1. PRs por tarea a la rama `072-robustez-post-070`, cada uno con su gate y su guion.
2. Q09: gate completo + `pnpm test:e2e:en-orden` en dos órdenes, en verde.
3. Unión a `codex/coolify-deploy` (Oral 10) con la aprobación del dueño. Despliegue con copia de seguridad previa (O01). Verificación en vivo (Q10).
4. `main` (Staging) recibe la 072 cuando el dueño decida llevar la 070 allí: la 072 se apoya en el código de la 070.

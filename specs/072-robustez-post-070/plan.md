# Plan 072 — Robustez e higiene de pruebas tras la 070

**Spec:** [spec.md](spec.md) · **Tareas:** [tasks.md](tasks.md) · Al día con
`c4f6dc1` (19 de diciembre de 2026).

**Objetivo:** que ninguna llamada a Meta deje un candado tomado sin límite, que
el panel del contacto y el cajón del trato nunca pinten ni guarden la ficha de
otro paciente, que el contexto del cerebro conserve la cita aunque falle un
dato secundario (Tramo A) y que los guiones E2E de la agenda den verde a
cualquier hora y en cualquier orden (Tramo B).

**Arquitectura:** sin módulos nuevos de servidor ni migraciones. El tiempo
límite vive en el cliente central de Meta (`src/lib/meta/client.ts`) y llega a
los llamadores como el `MetaApiError` de `status 0` que ya entienden. El
barrido gana un cortacircuito junto al que ya tiene para `reintentar`. El
panel y el cajón se montan de nuevo por contacto (`key`) y no pintan la ficha
hasta leerla. Los guiones E2E del Tramo A no necesitan nada del Tramo B.

**Stack:** Next.js 15 (App Router) · TypeScript estricto · Vitest
(`tests/unit/**/*.test.ts`, entorno `node`; los componentes se prueban con
`renderToStaticMarkup(createElement(...))`) · guiones E2E `scripts/e2e-*.mjs`
contra la app viva con wa-mock y Playwright.

## Índice

1. Restricciones globales
2. El tiempo límite: cliente central (`src/lib/meta/client.ts`)
3. Llamadas a Meta fuera de `graphRequest`, «escribiendo…» y el envío
4. El barrido de recordatorios
5. El wa-mock: `colgadas` también en los envíos
6. La ficha atada al contacto (P1, P2)
7. Contexto del cerebro (C1)
8. Guiones E2E del Tramo A
9. Documentación del Tramo A
10. Tramo B: organización sin caché, ayudas E2E, corredor, higiene, foco
11. Lo que no cambia

## 1. Restricciones globales

- Sin migraciones ni variables de entorno nuevas. No se toca `src/lib/env.ts`.
- Toda consulta sigue pasando por `scoped()` (`src/lib/db/tenant.ts`).
- El guardarraíl de `is_test` no se toca. La bandera `AGENDA` tampoco.
- Los mocks viven tras `mockGuard()` (`src/lib/dev-guard.ts`).
- Un archivo de ruta de Next (`route.ts`) no puede exportar nombres que no
  sean de Next. Las constantes que una ruta y una prueba comparten van en un
  módulo aparte (`src/lib/meta/client.ts` o `src/server/dev/wa-mock-state.ts`).
- Textos en pantalla: español, de «tú».
- Nada de secretos en registros ni en la salida de los guiones.

## 2. El tiempo límite: cliente central (`src/lib/meta/client.ts`)

```text
llamador ──graphRequest(path, { timeoutMs? })──► fetch(url, { signal: AbortSignal.timeout(timeoutMs ?? 15 000) })
   ▲                                                  │ cabeceras y cuerpo bajo la misma señal
   │                                                  ▼
   └── MetaApiError { status: 0, type: "timeout", message: "Meta no respondió a tiempo" }   (tiempo agotado)
       MetaApiError { status: 0, type: null, message: "No se pudo contactar la API de Meta" } (red)
```

Constantes y ayudas nuevas, **debajo de la clase `MetaApiError`**:

```ts
/** 072 — Límite por defecto de una llamada a Graph, cabeceras y cuerpo incluidos. */
export const META_TIEMPO_LIMITE_MS = 15_000;
/** 072 — Límite de subir o bajar un adjunto (`src/server/whatsapp/media.ts`). */
export const META_TIEMPO_LIMITE_ARCHIVOS_MS = 60_000;
/** 072 — Límite de «escribiendo…» (`/api/bot/typing`): es cortesía. */
export const TIEMPO_LIMITE_ESCRIBIENDO_MS = 5_000;

/** 072 — true si `err` (o su `cause`) es el aborto de un `AbortSignal.timeout`. */
export function esTiempoAgotado(err: unknown): boolean {
  const nombre = (e: unknown) => (e as { name?: unknown } | null | undefined)?.name;
  return (
    nombre(err) === "TimeoutError" ||
    nombre((err as { cause?: unknown } | null | undefined)?.cause) === "TimeoutError"
  );
}

/** 072 — El error de una llamada que no obtuvo respuesta de Meta. */
export function errorSinRespuesta(
  cause: unknown,
  mensaje = "No se pudo contactar la API de Meta"
): MetaApiError {
  return esTiempoAgotado(cause)
    ? new MetaApiError("Meta no respondió a tiempo", { status: 0, type: "timeout", details: cause })
    : new MetaApiError(mensaje, { status: 0, details: cause });
}
```

Getter nuevo **dentro** de `MetaApiError`, después de `get subcode()`:

```ts
/** 072 — Meta no contestó dentro del límite: la petición pudo haber llegado. */
get tiempoAgotado(): boolean {
  return this.status === 0 && this.type === "timeout";
}
```

Cambios en `graphRequest`:

1. El comentario de `timeoutMs` pasa a decir: «Tiempo máximo en ms, cabeceras
   y cuerpo incluidos; sin él, `META_TIEMPO_LIMITE_MS` (072).»
2. La línea
   `...(opts.timeoutMs ? { signal: AbortSignal.timeout(opts.timeoutMs) } : {}),`
   se reemplaza por
   `signal: AbortSignal.timeout(opts.timeoutMs ?? META_TIEMPO_LIMITE_MS),`.
3. Los dos `throw new MetaApiError("No se pudo contactar la API de Meta", { status: 0, details: cause })`
   (el del `fetch` y el de `res.text()`) pasan a `throw errorSinRespuesta(cause);`.

Comprobado el 19 de diciembre con Node 22: un `fetch` sin cabeceras y un
`res.text()` o `res.arrayBuffer()` colgados rechazan con un `DOMException` de
nombre `"TimeoutError"` cuando vence `AbortSignal.timeout`.

Quién usa `timeoutMs` hoy: solo `src/server/whatsapp/revisar-meta.ts`
(`TIEMPO_MAXIMO_MS = 8000`). No cambia. Nadie pasa `timeoutMs: 0`.

Por qué ningún llamador cambia: todos los que miran el error de Meta tratan
`status === 0` como «no disponible» (`callGraphSend` y `callInstagramSend` en
`src/server/inbox/send.ts`, `src/server/whatsapp/connect.ts`,
`src/server/whatsapp/embedded.ts`, `src/server/whatsapp/templates.ts`,
`src/app/api/settings/messenger/route.ts`). `isAuthError` da `false` con
`status 0`. Ninguno compara `type` con `"timeout"`.

## 3. Llamadas a Meta fuera de `graphRequest`, «escribiendo…» y el envío

### 3.1 `src/server/whatsapp/media.ts`

Importa `META_TIEMPO_LIMITE_ARCHIVOS_MS` y `errorSinRespuesta` de
`@/lib/meta/client` (el archivo ya importa de ahí `graphRequest` y
`MetaApiError`).

`downloadGraphMedia`:

- La lectura de metadatos (`graphRequest<GraphMediaMeta>(waMediaId, { token })`)
  no cambia: ya hereda los 15 s.
- `fetch(meta.url, { headers: { Authorization: … } })` pasa a
  `fetch(meta.url, { headers: { Authorization: … }, signal: AbortSignal.timeout(META_TIEMPO_LIMITE_ARCHIVOS_MS) })`.
- `const buf = Buffer.from(await res.arrayBuffer());` pasa a:

```ts
let buf: Buffer;
try {
  buf = Buffer.from(await res.arrayBuffer());
} catch {
  throw new MediaFetchError("No se pudo descargar el adjunto");
}
```

`uploadGraphMedia`:

- El `fetch(url, { method: "POST", headers, body: form })` lleva además
  `signal: AbortSignal.timeout(META_TIEMPO_LIMITE_ARCHIVOS_MS)`.
- Su `catch (cause)` pasa a `throw errorSinRespuesta(cause);`.
- `const text = await res.text();` pasa a:

```ts
let text: string;
try {
  text = await res.text();
} catch (cause) {
  throw errorSinRespuesta(cause);
}
```

Un tiempo agotado al subir termina, como hoy un error de red, en
`SendError("upload_failed")` (el `catch` de `sendMediaMessage` en
`src/server/inbox/send.ts`). No salió nada: no hay riesgo de duplicado.

### 3.2 `src/server/instagram/send.ts`

`fetchJson` (privada; la usan `sendViaMeta` y `sendViaZernio`):

```ts
let res: Response;
try {
  res = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(META_TIEMPO_LIMITE_MS) });
} catch (cause) {
  throw errorSinRespuesta(cause, "No se pudo contactar la API de Instagram");
}

let text: string;
try {
  text = await res.text();
} catch (cause) {
  throw errorSinRespuesta(cause, "No se pudo contactar la API de Instagram");
}
```

El resto de la función no cambia. El transporte de Zernio para Instagram
también pasa por aquí y gana el mismo límite.

### 3.3 `src/app/api/settings/instagram/route.ts` · `verify`

```ts
async function verify(data: { token: string; igUserId: string }): Promise<Check> {
  const url = …; // como hoy
  const sinPlataforma: Check = {
    ok: false,
    status: 503,
    code: "platform_unavailable",
    message: "No se pudo contactar la plataforma; intenta de nuevo",
  };
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${data.token}` },
      signal: AbortSignal.timeout(META_TIEMPO_LIMITE_MS),
    });
  } catch {
    return sinPlataforma;
  }
  if (!res.ok) { /* como hoy: 422 invalid_token */ }

  let texto: string;
  try {
    texto = await res.text();
  } catch {
    return sinPlataforma; // 072: un cuerpo colgado ya no da el token por bueno
  }
  let json: { id?: string; username?: string } | null = null;
  try {
    json = texto ? JSON.parse(texto) : null;
  } catch {
    // respuesta no-JSON: como hoy, sin id que comparar
  }
  // desde aquí, como hoy: id_mismatch u ok
}
```

### 3.4 `src/app/api/bot/typing/route.ts`

Importa `TIEMPO_LIMITE_ESCRIBIENDO_MS` junto a `graphRequest` y añade
`timeoutMs: TIEMPO_LIMITE_ESCRIBIENDO_MS` a la llamada
`graphRequest(\`${creds.phoneNumberId}/messages\`, { method: "POST", token: creds.token, body: … })`.
El `catch` ya devuelve `{ ok: false, reason: "meta_error" }`.

### 3.5 `src/server/inbox/send.ts` · `callGraphSend`

Constante nueva, exportada, debajo de la clase `SendError`:

```ts
/** 072 — Meta no contestó a tiempo: el mensaje pudo haber salido. */
export const MENSAJE_TIEMPO_AGOTADO =
  "Meta no respondió a tiempo. Pudo haber salido: revisa la conversación antes de reenviar.";
```

En el `catch` de `callGraphSend`, primera línea dentro de
`if (err instanceof MetaApiError) {`:

```ts
if (err.tiempoAgotado) throw new SendError("meta_unavailable", MENSAJE_TIEMPO_AGOTADO);
```

El resto no cambia: un error de red sigue en «Meta no está disponible ahora».
`src/app/api/conversations/[id]/messages/route.ts` ya mapea
`meta_unavailable` a 503 y devuelve `{ error: { code, message } }`
(`apiError` de `src/lib/api.ts`). La bandeja muestra `error.message` en el
`role="alert"` del compositor.

### 3.6 La prueba que vigila el código

`tests/unit/meta-sin-cuelgues.test.ts` lee con `readFileSync` estos cuatro
archivos: `src/lib/meta/client.ts`, `src/server/whatsapp/media.ts`,
`src/server/instagram/send.ts` y `src/app/api/settings/instagram/route.ts`.
Para cada archivo busca `/\bfetch\(/g`. Exige al menos un resultado y que,
en cada uno, los 600 caracteres siguientes contengan `signal`. El 19 de
diciembre hay cinco `fetch(` en esos archivos (uno, dos, uno y uno).

## 4. El barrido de recordatorios (`src/server/recordatorios/barrido.ts`)

En `barrerOrganizacion`, junto a `let sinConexion = false;`:

```ts
// 072: tras un `incierto` por Meta sin respuesta, los demás de esta organización esperarían lo mismo.
let metaSinResponder = false;
```

- `} else if (sinConexion || cupo.envios <= 0) {` pasa a
  `} else if (sinConexion || metaSinResponder || cupo.envios <= 0) {`.
- `const { estado } = await enviarRecordatorio({` pasa a
  `const { estado, motivo } = await enviarRecordatorio({`.
- Después de `if (estado === "reintentar") sinConexion = true;`:
  `if (estado === "incierto" && motivo === "meta_unavailable") metaSinResponder = true;`

`motivo` es el código del `SendError` (`codigoDeError` en
`src/server/recordatorios/envio.ts`). Un 5xx o un error de red también dan
`meta_unavailable`, y también cortan: Meta está caído para esa organización.
Las omisiones (`registrarOmision`) se siguen anotando, porque van antes en el
`if`.

Por qué no cambia `LEASE_ENVIO_MS` (600 000): con el límite, una fila en
`enviando` se cierra en unos 15 s. El lease de 10 minutos queda 40 veces por
encima. La prueba fija la relación (≥ 10 veces).

## 5. El wa-mock: `colgadas` también en los envíos

`src/server/dev/wa-mock-state.ts`:

```ts
/** 072 — Cuánto tarda en responder un id de `colgadas`: más que el límite de 15 s del CRM. */
export const DEMORA_COLGADA_MS = 20_000;
```

El comentario de `colgadas` en `WaMockState` pasa a: «074 — ids cuyas
lecturas tardan `DEMORA_COLGADA_MS` en responder. 072 — también los envíos
desde ese número (`POST {id}/messages`).»

`src/app/api/dev/wa-mock/graph/[...path]/route.ts`:

1. Importa `DEMORA_COLGADA_MS` junto a `getWaMockState`.
2. En `GET`, `await new Promise((r) => setTimeout(r, 15_000));` pasa a
   `await new Promise((r) => setTimeout(r, DEMORA_COLGADA_MS));`.
3. Función privada nueva (no exportada), cerca de `normalizePath`:

```ts
/** 072 — Un número sembrado en `colgadas` tarda en contestar, como un Meta sin respuesta. */
async function esperarSiEstaColgado(id: string): Promise<void> {
  if (getWaMockState().colgadas.includes(id)) {
    await new Promise((r) => setTimeout(r, DEMORA_COLGADA_MS));
  }
}
```

4. En `POST`, la rama de leído y «escribiendo…»
   (`if (path.length === 2 && path[1] === "messages" && body.status === "read") {`)
   llama `await esperarSiEstaColgado(path[0]!);` antes de su `return`. No toca
   el outbox.
5. En `POST`, la rama de mensajes (`if (path.length === 2 && path[1] === "messages") {`)
   llama `await esperarSiEstaColgado(path[0]!);` **después** de
   `state.outbox.push({ … });` y antes de su `return Response.json({ messaging_product: "whatsapp", … })`.
   Así se reproduce «salió, pero la respuesta se perdió».

Se siembra y se limpia como en la 074:
`POST /api/dev/wa-mock/revisar` con `{ "colgadas": ["<phoneNumberId>"] }` y
con `{ "colgadas": [] }`. El arreglo se reemplaza entero.
`resetWaMockState` ya lo vacía.

## 6. La ficha atada al contacto (P1, P2)

### 6.1 Ayudas puras en `src/lib/ficha.ts`

```ts
/** 072 — En qué está la ficha del contacto a la vista. */
export type EstadoDeFicha = "lista" | "cargando" | "fallo";

/**
 * 072 — `ficha` es `null` mientras no se ha leído. Si la lectura falló y no
 * hay ficha, "fallo"; si no hay ficha, "cargando"; si la hay, "lista".
 */
export function estadoDeFicha(ficha: FichaDto | null, fallo: boolean): EstadoDeFicha;

/** 072 — La ficha tras un parche: `null` borra la clave; lo demás la pone. No muta `ficha`. */
export function conParche(ficha: FichaDto, patch: Record<string, FichaValue | null>): FichaDto;
```

`FichaDto` y `FichaValue` vienen de `@/lib/types`, como ya usa el archivo.

### 6.2 `src/components/ficha-panel.tsx`

- Prop nueva, opcional: `estado?: EstadoDeFicha` (por defecto `"lista"`).
- El `<section className="border-b p-4">` gana `aria-label="Ficha"` (rol
  `region`: los guiones la encuentran con
  `getByRole("region", { name: "Ficha" })`).
- Con `estado !== "lista"`:
  - no se dibuja el botón «Agregar», ni las filas, ni el formulario de
    agregar, ni el texto «Todavía vacía…»;
  - en su lugar, un `<p role="status" className="text-xs text-text-3">` con
    «Cargando la ficha…» (`"cargando"`) o «No pudimos leer la ficha. Recarga
    la página para verla y editarla.» (`"fallo"`);
  - `aviso` se sigue dibujando debajo.
- Con `estado === "lista"`, todo como hoy.

### 6.3 `src/components/inbox/contact-panel.tsx`

- `const [ficha, setFicha] = useState<FichaDto>({});` pasa a
  `useState<FichaDto | null>(null)`, y se añade
  `const [fichaFallo, setFichaFallo] = useState(false);`.
- En `refetch`, dentro de `if (detail) {`: `setFicha(detail.contact?.ficha ?? {});`
  y `setFichaFallo(false);`. Después del `if`, `if (!detail) setFichaFallo(true);`.
  (Va después de `if (aLaVista.current !== contactId) return;`, como todo lo
  demás.)
- En `refreshLive`, dentro de `if (detail) {`: el `setFicha` de siempre y
  `setFichaFallo(false);`. Si falla, no toca nada: la ficha ya leída se queda.
- En el efecto de cambio de contacto (el que hace `aLaVista.current = contactId;`):
  añade `setFicha(null);` y `setFichaFallo(false);` junto a `setAnuncio(null);`.
- `saveFicha`: si `ficha === null`, `return` al empezar (sin leer no se
  escribe). El `setFicha((prev) => …)` optimista pasa a
  `setFicha((prev) => (prev === null ? prev : conParche(prev, patch)));`.
- El render pasa a
  `<FichaPanel ficha={ficha ?? {}} estado={estadoDeFicha(ficha, fichaFallo)} onSave={saveFicha} aviso={avisoDe("ficha")} />`.

`src/components/inbox/inbox-client.tsx`: el `<ContactPanel` que recibe
`conversation={selected}` gana `key={selected.contact.id}`. Al cambiar de
contacto, React desmonta el panel: el borrador de `FichaPanel` y las lecturas
en vuelo del anterior mueren con él (un `setState` sobre un componente
desmontado no hace nada). La `key` es el contacto, no la conversación: dos
conversaciones del mismo contacto comparten ficha.

### 6.4 `src/components/pipeline/lead-drawer.tsx`

- `useState<FichaDto>({})` pasa a `useState<FichaDto | null>(null)`, más
  `const [fichaFallo, setFichaFallo] = useState(false);`.
- `cargarFicha`: con `detail`, `setFicha(detail.contact?.ficha ?? {})` y
  `setFichaFallo(false)`; sin `detail`, `setFichaFallo(true)` y la ficha no se
  toca (si ya estaba leída, se queda). `setAnuncio(detail?.anuncio ?? null)`
  como hoy.
- `guardarFicha`: `if (ficha === null) return;` al empezar; el optimista pasa
  a `setFicha((prev) => (prev === null ? prev : conParche(prev, patch)));`.
- Render:
  `<FichaPanel ficha={ficha ?? {}} estado={estadoDeFicha(ficha, fichaFallo)} onSave={guardarFicha} />`.

`src/components/pipeline/pipeline-client.tsx`: el `<LeadDrawer` que recibe
`lead={abierto}` gana `key={abierto.contact.id}`.

### 6.5 Notas (P2.2)

Nada que construir: desde `c94ac3a`, `saveNotes` pasa por
`decirSiFalla("notas", guardarCambio(…))` y el panel dibuja el motivo con
`avisoDe("notas")` en un `role="alert"`. El guion del panel lo comprueba
(§ 8.3, sección 4).

## 7. Contexto del cerebro (C1) · `src/server/agenda/context.ts`

- En `export type CitaEnContexto`, `recordatoriosEnviados: …` pasa a
  `recordatoriosEnviados?: …`. El comentario añade: «072 — Falta si no se
  pudieron leer: no es lo mismo que `[]`.»
- `conRecordatorios` (privada; no se exporta):

```ts
async function conRecordatorios(
  organizationId: string,
  cita: CitaVigente | null
): Promise<CitaEnContexto | null> {
  if (!cita) return null;
  try {
    return { ...cita, recordatoriosEnviados: await recordatoriosEnviadosParaBot(organizationId, cita.id) };
  } catch (err) {
    // 072: sin este dato la cita sigue sirviendo; una lista vacía diría que no salió ninguno.
    console.error(
      `[agenda] no se pudieron leer los recordatorios de la cita ${cita.id}: ${err instanceof Error ? err.name : typeof err}`
    );
    return { ...cita };
  }
}
```

- `docs/openapi.json`: en la `description` de `recordatoriosEnviados` (la que
  empieza «070 — Opcional.»), al final: « 072 — Se omite si el CRM no pudo
  leerlos: no significa que no haya salido ninguno.»

## 8. Guiones E2E del Tramo A

Los tres corren contra la app de Q01 (`.env.e2e-072`, puerto 3260) con
`node --env-file=.env.e2e-072 scripts/<guion>.mjs`. Los `pnpm test:e2e:*` del
`package.json` usan `.env`, así que en la 072 no se usan para verificar.

### 8.1 `scripts/e2e-recordatorios.mjs` · `seccionMetaNoContesta` (M1, M2)

Función nueva, después de `seccionCarreraCancelar` y antes de
`seccionRecorrido`. En `main()`, la llamada va al final:
`await seccionMetaNoContesta();` después de `await seccionRecorrido();`.

Usa solo ayudas que ya existen en el guion: `api`, `ok`, `sleep`, `sql`,
`ctx`, `PN`, `HORA`, `huecos`, `huecosEnVentana`, `unDiaAntes`,
`barrerYMirar`, `filasDeEnvio`, `plantillasDelOutbox`, `agendarCita`,
`detalle`, `borrarEnviosAMano`, `borrarAjustesDeA`, `ponerHiloDeAnaEnCentro`,
`guardarBajaDeAna`, `encenderRecordatorios`, `configurarAvisos`, `abrirCita`,
`pedirCancelar`, `pedirMover`, `confirmarCambio`, `cambio`, `loQueNoSalio`,
`limpiarSeccion`, `PLANTILLA_CANCELACION`, `PLANTILLA_REPROGRAMACION`.

```text
console.log("== 072: Meta no contesta ==")
creadas = []; pagina = null
colgar(ids) = api("/api/dev/wa-mock/revisar", { method: "POST", body: { colgadas: ids } })
deUnDia(filas) = filas.filter((f) => f.tipo === "recordatorio" && Number(f.minutos_antes) === 1440)
try:
  borrarEnviosAMano(); borrarAjustesDeA(); ponerHiloDeAnaEnCentro(); guardarBajaDeAna(false)
  ok("recordatorios encendidos", (await encenderRecordatorios()).status === 200)
  ok("plantillas de aviso aprobadas y asignadas", (await configurarAvisos()).status === 200)
  libres = await huecosEnVentana()
  hA = libres[0]
  hB = la primera de libres con startUtc > hA.startUtc y menos de 23 * HORA después de hA
  si no hay hB: throw new Error("no hay dos huecos a menos de 23 h en la ventana")
  citaA = agendarCita(creadas, hA); citaB = agendarCita(creadas, hB)
  ahora = unDiaAntes(hB)            // vencen los dos recordatorios de 1 día, y nada más

  -- M2: un barrido con Meta colgado
  ok("Meta queda colgado para el número", (await colgar([PN])).status === 200)
  t0 = Date.now(); primero = await barrerYMirar(ahora); msBarrido = Date.now() - t0
  filasA = deUnDia(await filasDeEnvio(citaA)); filasB = deUnDia(await filasDeEnvio(citaB))
  [colgada, libre] = filasA.length ? [{ cita: citaA, hueco: hA }, { cita: citaB, hueco: hB }]
                                   : [{ cita: citaB, hueco: hB }, { cita: citaA, hueco: hA }]
  filaColgada = deUnDia(await filasDeEnvio(colgada.cita))
  ok("M2.1 el recordatorio sin respuesta queda incierto por meta_unavailable",
     filaColgada.length === 1 && filaColgada[0].estado === "incierto" && filaColgada[0].motivo === "meta_unavailable")
  ok("M2.2 y en ese barrido no se reclama el otro",
     primero.status === 200 && primero.resumen?.inciertos === 1 && primero.resumen?.enviados === 0 &&
     deUnDia(await filasDeEnvio(libre.cita)).length === 0 && primero.nuevas.length === 1)
  ok("M2.3 el barrido termina en menos de 25 s", msBarrido < 25000, `${msBarrido} ms`)

  -- M2: Meta vuelve
  ok("Meta vuelve a contestar", (await colgar([])).status === 200)
  segundo = await barrerYMirar(ahora)
  filaLibre = deUnDia(await filasDeEnvio(libre.cita))
  ok("M2.4 sale solo el pendiente, una vez, y el incierto no se reintenta",
     segundo.status === 200 && segundo.resumen?.enviados === 1 && segundo.resumen?.inciertos === 0 &&
     segundo.nuevas.length === 1 && filaLibre.length === 1 &&
     segundo.nuevas[0]?.body?.biz_opaque_callback_data === filaLibre[0].id &&
     deUnDia(await filasDeEnvio(colgada.cita))[0]?.estado === "incierto")
  enviando = await sql`SELECT id FROM envio_cita WHERE estado = 'enviando' AND booking_id IN ${sql(creadas)}`
  ok("M2.5 ninguna fila queda «enviando»", enviando.length === 0)

  -- M1: avisos desde Citas con Meta colgado (el propietario no necesita el hilo)
  pagina = await ctx.newPage()
  antesM1 = (await plantillasDelOutbox()).length
  ok("Meta colgado otra vez", (await colgar([PN])).status === 200)
  [destino] = await huecos()
  panel = await abrirCita(pagina, libre.hueco)
  m = await pedirMover(pagina, panel, destino)
  ok("al mover, la casilla de aviso viene marcada", m.puede && m.marcada)
  t1 = Date.now(); movida = await confirmarCambio(pagina, m.dialogo, "Mover cita"); msMover = Date.now() - t1
  ok("M1.3 mover con Meta colgado termina y lo dice",
     movida.status === 200 && msMover < 25000 && movida.json?.aviso?.estado === "incierto" &&
     (await detalle(libre.cita))?.scheduledAtUtc === destino.startUtc &&
     (await loQueNoSalio(panel)) === "La cita quedó movida. No sabemos si le llegó el aviso: revisa la conversación.",
     `${cambio(movida)} ${msMover} ms`)
  panel = await abrirCita(pagina, colgada.hueco)
  d = await pedirCancelar(pagina, panel)
  ok("al cancelar, la casilla de aviso viene marcada", d.puede && d.marcada)
  t2 = Date.now(); cancelada = await confirmarCambio(pagina, d.dialogo, "Cancelar cita"); msCancelar = Date.now() - t2
  ok("M1.1 cancelar con Meta colgado cierra el diálogo en menos de 25 s",
     cancelada.status === 200 && msCancelar < 25000 && (await detalle(colgada.cita))?.status === "cancelada",
     `${cambio(cancelada)} ${msCancelar} ms`)
  ok("M1.2 el aviso queda incierto y el panel lo dice",
     cancelada.json?.aviso?.estado === "incierto" &&
     (await loQueNoSalio(panel)) === "La cita quedó cancelada. No sabemos si le llegó el aviso: revisa la conversación.")

  -- M1.4: cuando Meta vuelve, nada se repite
  ok("Meta contesta de nuevo", (await colgar([])).status === 200)
  await sleep(3000)
  salidas = (await plantillasDelOutbox()).slice(antesM1)
  de = (nombre) => salidas.filter((x) => x.body?.template?.name === nombre).length
  avisoCancelar = (await filasDeEnvio(colgada.cita)).filter((f) => f.tipo === "cancelacion")
  avisoMover = (await filasDeEnvio(libre.cita)).filter((f) => f.tipo === "reprogramacion")
  ok("M1.4 cada aviso salió una sola vez y sigue incierto",
     de(PLANTILLA_CANCELACION.name) === 1 && de(PLANTILLA_REPROGRAMACION.name) === 1 &&
     avisoCancelar.length === 1 && avisoCancelar[0].estado === "incierto" &&
     avisoMover.length === 1 && avisoMover[0].estado === "incierto",
     JSON.stringify({ salidas: salidas.map((x) => x.body?.template?.name), avisoCancelar, avisoMover }))
finally:
  await colgar([])
  if (pagina) await pagina.close()
  await borrarAjustesDeA()
  await limpiarSeccion(creadas, null)
```

Por qué los dos recordatorios vencen juntos: con `ahora = unDiaAntes(hB)` y
`hB − hA < 23 h`, el de 1 día de las dos citas ya venció y el de 1 hora de
`hA` todavía no. Por qué no importa el orden: el barrido recorre las citas en
el orden en que las lee; la sección averigua cuál quedó colgada por sus filas.

### 8.2 `scripts/e2e-meta-lenta.mjs` (M3)

Guion nuevo, con Playwright. Cabecera de comentario: qué prueba (M3 de la
072), cómo se corre y qué necesita (app local con `WA_MOCK_ENABLED=true`,
`BOT_API_KEY`, `PLAYWRIGHT_CHROMIUM_EXECUTABLE`).

Bloques que se copian de `scripts/e2e-recordatorios.mjs`, tal cual:

- la guarda «solo local» (`const local = (url) => …` y su `if`);
- `ok`, `sleep`, `until` y el contador `failures`/`checks`;
- `chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })`.

Lo propio del guion:

```js
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const PN = "PN-072-LENTA";
const LINA = { telefono: "573000720011", nombre: "Lina Lenta" };
const RUN = Date.now().toString(36);
const MENSAJE = "Meta no respondió a tiempo. Pudo haber salido: revisa la conversación antes de reenviar.";
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: "es-CO",
  extraHTTPHeaders: { "x-forwarded-for": `10.72.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` },
});
/** Como `api` de e2e-recordatorios, con 60 s de espera: un envío colgado tarda hasta 31 s. */
async function api(path, opts = {}) // → { status, json }; usa ctx.request.fetch(..., { timeout: 60000 })
const colgar = (ids) => api("/api/dev/wa-mock/revisar", { method: "POST", body: { colgadas: ids } });
/** Lo que tarda y lo que responde. */
async function medir(promesa) // → { ms, status, json }
const enviar = (texto) => api(`/api/conversations/${conv.id}/messages`, { method: "POST", body: { text: texto } });
const enElOutbox = async (texto) =>
  ((await api("/api/dev/wa-mock/outbox")).json?.outbox ?? []).filter((m) => m.body?.text?.body === texto).length;
```

Pasos, en orden, dentro de `try { … } finally { await colgar([]); await browser.close(); }`:

1. **Entrar.** `POST /api/auth/sign-up/email` con
   `{ email: "e2e@vocero.test", password: "password-e2e-123", name: "Operador E2E" }`;
   si responde ≥ 400, `POST /api/auth/sign-in/email` con email y password.
   `ok("registro o login del propietario", status < 400)`.
2. **Preparar.** `ok(… (await colgar([])).status === 200)`.
   `PUT /api/settings/whatsapp` con
   `{ wabaId: "WABA-072-LENTA", phoneNumberId: PN, token: "tok-072-lenta" }` → 200.
   `POST /api/dev/wa-mock/inbound` con
   `{ phoneNumberId: PN, from: LINA.telefono, name: LINA.nombre, text: \`hola ${RUN}\` }` → 200.
   Con `until`, espera la conversación de `GET /api/conversations` cuyo
   `contact.name === LINA.nombre` (`conv`).
3. **M3.4 «escribiendo…»**, antes de tomar el hilo (al tomarlo, la IA se
   pausa y la ruta contestaría `ai_paused` sin llamar a Meta). Dos pasos
   previos, añadidos al construir (20 de diciembre):
   - `ok("el hilo de Lina arranca con la IA activa", await devolverALaIA(conv.id))`:
     una corrida anterior sobre la misma base deja el hilo tomado;
     `devolverALaIA` usa la acción `devolver_ia` de
     `POST /api/conversations/{id}/trabajo` si hace falta.
   - Con Meta respondiendo, una primera llamada a `/api/bot/typing`:
     `ok("con Meta respondiendo, «escribiendo…» contesta ok:true", status === 200 && json.ok === true)`.
     Sin ella, `next dev` compila la ruta dentro de la medición (unos 2 s) y
     M3.4 falla en frío.

   Después: `colgar([PN])`; `t = Date.now()`;
   `fetch(\`${BASE}/api/bot/typing\`, { method: "POST", headers: { "content-type": "application/json", "x-api-key": process.env.BOT_API_KEY }, body: JSON.stringify({ conversationId: conv.id }), signal: AbortSignal.timeout(30000) })`.
   `ok("M3.4 «escribiendo…» con Meta colgado contesta ok:false en menos de 7 s", status === 200 && json.ok === false && json.reason === "meta_error" && ms < 7000)`.
   `colgar([])`.
4. **Tomar el hilo.** La función `asumir` de `scripts/e2e-calendario.mjs`,
   copiada (8 intentos ante 409, `version` de `hilo?.trabajo?.version ?? 0`).
   `ok("el propietario toma el hilo de Lina", status === 200)`.
5. **Control.** `medir(enviar(\`control ${RUN}\`))` →
   `ok("con Meta respondiendo, un envío sale en menos de 5 s", status === 200 && ms < 5000)`.
6. **M3.1 y M3.2.** `colgar([PN])`. Dos envíos a la vez:
   `const [uno, dos] = await Promise.all([medir(enviar(\`uno ${RUN}\`)), medir(enviar(\`dos ${RUN}\`))]);`
   - `ok("M3.1 el primero que termina: 503 meta_unavailable con el aviso, en menos de 20 s", …)`:
     el de menor `ms` tiene `status === 503`, `json.error.code === "meta_unavailable"`,
     `json.error.message === MENSAJE` y `ms < 20000`.
   - `ok("M3.2 el hilo queda libre: el segundo también termina, en menos de 40 s", …)`:
     el otro tiene `status === 503` y `ms < 40000`.
   - `ok("los dos llegaron a Meta: pudieron haber salido", (await enElOutbox(\`uno ${RUN}\`)) === 1 && (await enElOutbox(\`dos ${RUN}\`)) === 1)`.
7. **M3.3 en la pantalla**, con Meta todavía colgado:
   `pagina = await ctx.newPage()`;
   `pagina.goto(\`${BASE}/inbox?contact=${conv.contact.id}\`, { waitUntil: "domcontentloaded", timeout: 90000 })`;
   `campo = pagina.getByPlaceholder("Escribe una respuesta")`; espera visible;
   `campo.fill(\`pantalla ${RUN}\`)`;
   `pagina.getByRole("button", { name: "Enviar", exact: true }).click()`;
   `ok("M3.3 la bandeja muestra el aviso en un role=alert", await pagina.getByRole("alert").filter({ hasText: MENSAJE }).first().waitFor({ timeout: 40000 }).then(() => true, () => false))`.
8. **M3.2, cuando Meta vuelve.** `colgar([])`;
   `medir(enviar(\`de vuelta ${RUN}\`))` →
   `ok("M3.2 con Meta de vuelta, el envío sale en menos de 5 s", status === 200 && ms < 5000 && (await enElOutbox(\`de vuelta ${RUN}\`)) === 1)`.
9. Al final: `console.log(\`\n${checks - failures}/${checks} comprobaciones OK\`)` y
   `process.exit(failures === 0 ? 0 : 1)` (fuera del `finally`, tras cerrar).

Comprobado el 19 de diciembre sobre la app viva (sin la 072): con un número
nuevo conectado a la organización de `e2e@vocero.test`, «escribiendo…» antes
de tomar el hilo contesta `{ ok: true }`; enviar sin tomarlo da 403; `asumir`
da 200; el envío siguiente sale en menos de 100 ms; «escribiendo…» después de
tomarlo contesta `{ ok: false, reason: "ai_paused" }`.

`package.json`: `"test:e2e:meta-lenta": "node --env-file=.env scripts/e2e-meta-lenta.mjs"`,
debajo de `"test:e2e:revisar-meta"`. Guion escrito: `tests/e2e/us-meta-lenta.md`
(qué prueba, cómo se corre, qué necesita, las secciones con sus criterios).

### 8.3 `scripts/e2e-panel-contacto.mjs` (P1, P2)

Guion nuevo, con Playwright. Copia de `scripts/e2e-recordatorios.mjs` los
mismos bloques que § 8.2 (guarda local, `ok`, `sleep`, `until`, lanzar
Chromium) y además, tal cual: `seVe`, `retenerDeContacto`, `loLeidoAlPedir` y
`elegirHilo`. De § 8.2 toma también `BASE`, `RUN` y `ctx` (con su
`x-forwarded-for`). Su `api` es la de § 8.2 (con `ctx.request`). Entra igual
que § 8.2, paso 1.

Datos:

```js
const PN = "PN-072-PANEL";
const ANA = { telefono: "573000720001", nombre: "Ana Panel", ficha: { alergia: "penicilina" } };
const BETO = { telefono: "573000720002", nombre: "Beto Panel", ficha: { alergia: "ninguna", presupuesto: "200" } };
```

Preparación: `PUT /api/settings/whatsapp` con
`{ wabaId: "WABA-072-PANEL", phoneNumberId: PN, token: "tok-072-panel" }`;
un `POST /api/dev/wa-mock/inbound` por persona (`text: "hola"`); con `until`,
espera las dos conversaciones y guarda `ana.contactId`/`beto.contactId`.
`PATCH /api/contacts/{id}` con `{ ficha }` a cada uno (200; el propietario no
necesita el hilo desde `c94ac3a`). `ok` de que `GET /api/contacts/{id}` trae
`lead.id` para los dos. Las dos fichas comparten la clave `alergia`: así un
borrador que se filtrara de una a otra se vería.

Ayudas propias:

```js
const fichaDe = async (id) => (await api(`/api/contacts/${id}`)).json?.contact?.ficha ?? null;
const region = (donde) => donde.getByRole("region", { name: "Ficha" });
/** Abre la bandeja en ese contacto con el panel a la vista; devuelve la región de la ficha. */
async function abrirPanel(pagina, contactId) // goto /inbox?contact=…; si «Mostrar detalles» se ve, clic; espera region(pagina)
const CARGANDO = "Cargando la ficha…";
const NO_LEIDA = "No pudimos leer la ficha. Recarga la página para verla y editarla.";
```

`pagina = await ctx.newPage()`. Anota cada `PATCH` de ficha:
`pagina.on("request", (r) => r.method() === "PATCH" && /^\/api\/contacts\//.test(new URL(r.url()).pathname) && "ficha" in (r.postDataJSON() ?? {}) && parches.push(new URL(r.url()).pathname))`.

Secciones:

1. **Cargando y borrador (P1.1, P1.2).** `abrirPanel(pagina, ana.contactId)`;
   espera `penicilina` en la región. Clic en
   `region(pagina).getByRole("button", { name: "Editar Alergia" }).first()`;
   `region(pagina).getByLabel("Valor de Alergia").fill("amoxicilina")` (sin
   Enter). `r = await retenerDeContacto(pagina, beto.contactId, "GET", loLeidoAlPedir)`;
   `elegirHilo(pagina, BETO.nombre)`; `await r.interceptada()`.
   - `ok("P1.1 mientras carga Beto, la ficha dice «Cargando la ficha…» sin datos de Ana ni «Agregar»", …)`:
     la región contiene `CARGANDO`, no contiene `penicilina`, y
     `region(pagina).getByRole("button", { name: "Agregar" }).count() === 0`.
   - `r.soltar()`; espera `ninguna` en la región; `r.quitar()`.
   - `ok("P1.2 el borrador de Ana no pasa a Beto y no sale ningún PATCH", …)`:
     `region(pagina).getByLabel("Valor de Alergia").count() === 0`,
     `parches.length === 0`, `fichaDe(ana)` igual a `ANA.ficha` y
     `fichaDe(beto)` igual a `BETO.ficha` (`JSON.stringify` con las claves
     ordenadas, o `assert.deepStrictEqual` dentro de un `try`).
2. **Lectura tardía (P1.3).** Con Beto a la vista:
   `r = await retenerDeContacto(pagina, ana.contactId, "GET", loLeidoAlPedir)`;
   `elegirHilo(pagina, ANA.nombre)`; `await r.interceptada()`;
   `elegirHilo(pagina, BETO.nombre)`; espera `ninguna` en la región;
   `r.soltar()`; `await sleep(1500)`; `r.quitar()`.
   `ok("P1.3 la lectura tardía de Ana no se pinta sobre Beto", …)`: la región
   contiene `ninguna` y no contiene `penicilina`.
3. **Lectura que falla (P2.1, panel).**
   `pagina.route((u) => u.pathname === \`/api/contacts/${ana.contactId}\`, (route) => route.request().method() === "GET" ? route.fulfill({ status: 500, body: "{}" }) : route.continue())`;
   `elegirHilo(pagina, ANA.nombre)`.
   `ok("P2.1 si la lectura falla, la ficha lo dice y no se puede agregar", …)`:
   la región contiene `NO_LEIDA`, no contiene «Todavía vacía» y no tiene
   botón «Agregar». Después `pagina.unroute(…)` con la misma función.
4. **Notas que no se guardan (P2.2, regresión de `c94ac3a`).**
   `abrirPanel(pagina, ana.contactId)`. Campo:
   `pagina.locator('textarea[placeholder^="Lo fijo del cliente"]')`;
   `fill(\`nota 072 ${RUN}\`)`. Ruta que falla:
   `PATCH` de `/api/contacts/${ana.contactId}` →
   `route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "prueba", message: "Sin conexión con el servidor (prueba 072)" } }) })`.
   Clic en `getByRole("button", { name: "Guardar notas del contacto" })`.
   `ok("P2.2 si guardar las notas falla, el motivo sale en un role=alert", …)`:
   `getByRole("alert").filter({ hasText: "Sin conexión con el servidor (prueba 072)" })`
   visible en menos de 15 s. Quita la ruta y haz el segundo clic **esperando
   su respuesta**:
   `Promise.all([pagina.waitForResponse((x) => x.request().method() === "PATCH" && new URL(x.url()).pathname === \`/api/contacts/${ana.contactId}\`, { timeout: 15000 }), pagina.getByRole("button", { name: "Guardar notas del contacto" }).click()])`.
   Hace falta: al hacer clic, el panel borra el aviso antes de guardar, así
   que «ya no está» se cumple enseguida y un `GET` inmediato puede leer las
   notas de antes (comprobado el 19 de diciembre). Después,
   `ok("P2.2 y desaparece al guardar bien", …)`: esa respuesta es 200, el
   `alert` con ese texto ya no está y `GET /api/contacts/{ana}` trae
   `contact.notes === \`nota 072 ${RUN}\``.
5. **Cajón del trato (P1.4, P2.1 cajón).**
   `pagina.goto(\`${BASE}/pipeline\`, { waitUntil: "domcontentloaded", timeout: 90000 })`;
   clic en `getByRole("button", { name: \`Abrir el trato de ${ANA.nombre}\` })`;
   `cajonAna = pagina.getByRole("dialog", { name: \`Trato de ${ANA.nombre}\` })`;
   espera `penicilina` en `region(cajonAna)`.
   `r = await retenerDeContacto(pagina, beto.contactId, "GET", loLeidoAlPedir)`;
   `pagina.getByRole("button", { name: \`Abrir el trato de ${BETO.nombre}\` }).focus()`;
   `pagina.keyboard.press("Enter")`; `await r.interceptada()`;
   `cajonBeto = pagina.getByRole("dialog", { name: \`Trato de ${BETO.nombre}\` })`.
   - `ok("P1.4 el cajón de Beto dice «Cargando la ficha…» y no muestra la de Ana", …)`:
     `region(cajonBeto)` contiene `CARGANDO`, no contiene `penicilina`, y no
     tiene botón «Agregar».
   - `r.soltar()`; espera `ninguna` en `region(cajonBeto)`; `r.quitar()`.
   - Lectura que falla en el cajón: misma ruta 500 del paso 3 sobre Ana;
     abre su trato (foco + Enter);
     `ok("P2.1 en el cajón, si la lectura falla, la ficha lo dice", region(cajonAna) contiene NO_LEIDA)`.
6. Final como § 8.2, paso 9.

`package.json`:
`"test:e2e:panel-contacto": "node --env-file=.env scripts/e2e-panel-contacto.mjs"`,
debajo de la de `meta-lenta`. Guion escrito: `tests/e2e/us-panel-contacto.md`.

Comprobado el 19 de diciembre sobre la app viva: los dos contactos nacen con
lead y el propietario guarda su ficha sin tomar el hilo (200).

## 9. Documentación del Tramo A

- `CHANGELOG.md`, «## Sin publicar»:
  - en su «### Arreglado» (ya existe), al principio de la lista: «Ninguna llamada a Meta espera sin límite (15 s; 60 s los
    adjuntos). Si Meta no contesta, cancelar o mover una cita con aviso
    termina, el envío desde la bandeja lo dice y el barrido de recordatorios
    no se detiene (072).» y «Al cambiar de contacto, la ficha del panel y del
    cajón del trato ya no muestra ni guarda la del anterior; si no se pudo
    leer, lo dice (072).» y «El contexto del cerebro conserva la cita aunque
    no se puedan leer sus recordatorios enviados (072).»
- `docs/adr-003-recordatorios-por-barrido.md`, «## Decisión», al final del
  punto 4 («**Como máximo una vez.** …»): «Desde la 072, una llamada a Meta
  que no contesta en 15 s cuenta como `incierto` (`meta_unavailable`), y ese
  barrido no reclama más recordatorios de la organización.»

## 10. Tramo B

### 10.1 Organización de la instancia sin caché en pruebas (E2.3)

En `src/server/bot/auth.ts`, `resolveInstanceOrg`, la línea
`if (cachedOrgId) return cachedOrgId;` pasa a:

```ts
// 072: con los mocks, un guion puede vaciar la base; la organización guardada quedaría apuntando a una borrada.
if (cachedOrgId && !isMockEnabled()) return cachedOrgId;
```

`isMockEnabled` se importa de `@/lib/env`. Con los mocks apagados, nada cambia.

### 10.2 `scripts/lib/base-e2e.mjs` (E2.2)

```js
/** La cuenta que comparten los guiones de la agenda. */
export const CUENTA_E2E = { email: "e2e@vocero.test", password: "password-e2e-123", name: "Operador E2E" };

/** Local y desechable: host 127.0.0.1 o localhost y nombre /(_pruebas|\/vocero_0\d\d[a-z0-9_]*)$/. URL inválida → false. */
export function esBaseDesechable(databaseUrl) // → boolean

/** Base desechable Y permiso explícito. */
export function puedeVaciar(env = process.env) // → env.E2E_VACIAR_BASE === "si" && esBaseDesechable(env.DATABASE_URL ?? "")

/** Por qué no se puede vaciar, en una frase; null si se puede. Nunca incluye la URL completa: solo el nombre de la base. */
export function motivoParaNoVaciar(env = process.env) // → string | null

/** TRUNCATE organization, "user" CASCADE. Lanza Error(motivoParaNoVaciar(env)) antes de conectar si no se puede. */
export async function vaciarBase(env = process.env) // → Promise<void>

/** Para los guiones que piden una base SIN organización. */
export async function prepararBaseVacia(env = process.env) // → Promise<"ya_vacia" | "vaciada">
// 0 organizaciones ⇒ "ya_vacia"; > 0 y puedeVaciar ⇒ vaciarBase ⇒ "vaciada";
// > 0 sin permiso ⇒ Error("Esta base ya tiene una organización. Córrelo sobre una base vacía o con E2E_VACIAR_BASE=si (base local _pruebas o vocero_0NN).")

/**
 * Entra con la cuenta compartida: registrarse → si no, entrar → si no y con
 * permiso, vaciar la base y registrarse. `registrar` y `entrar` hacen la
 * petición con la sesión del guion y devuelven el código HTTP.
 */
export async function entrarConCuentaE2E({ registrar, entrar, env = process.env }) // → Promise<"registrada" | "entro" | "vaciada_y_registrada">
// sin permiso y sin poder entrar ⇒ Error("No existe e2e@vocero.test y el registro está cerrado: " + motivoParaNoVaciar(env))
```

Usa `postgres` (ya es dependencia) con `{ max: 1, onnotice: () => {} }` y
cierra con `sql.end()`.

| Guion | Hoy | Después | Tarea |
|---|---|---|---|
| `scripts/e2e-recordatorios.mjs` (en `seccionPreparacion`, el `let su = await api("/api/auth/sign-up/email"`) | registrar → entrar | `entrarConCuentaE2E` | T19 |
| `scripts/e2e-recordatorios-sin-agenda.mjs` (`sesion = await api("/api/auth/sign-up/email"`) | entrar → registrar | `entrarConCuentaE2E` | T19 |
| `scripts/e2e-calendario.mjs` (`let su = await api("/api/auth/sign-up/email"`) | registrar → entrar | `entrarConCuentaE2E` | T19 |
| `scripts/e2e-templates-multivar.mjs` (`let su = await api("/api/auth/sign-up/email"`) | registrar → entrar | `entrarConCuentaE2E` | T20 |
| `scripts/e2e-resultados.mjs` (`let su = await api("/api/auth/sign-up/email"`) | registrar → entrar | `entrarConCuentaE2E` | T20 |
| `scripts/e2e-meta-lenta.mjs`, `scripts/e2e-panel-contacto.mjs` | registrar → entrar | `entrarConCuentaE2E` | T21 |
| `scripts/e2e-bajas.mjs` (``await sql`TRUNCATE organization, "user" CASCADE`;``) | vacía siempre | `await prepararBaseVacia()` | T22 |
| `scripts/e2e-citas-meet.mjs` (antes de su primer `sign-up/email`) | exige base vacía | `await prepararBaseVacia()` | T22 |
| `scripts/e2e-roles-sedes-unica.mjs` (antes de su `sign-up/email`) | exige base vacía | `await prepararBaseVacia()` | T22 |

### 10.3 `scripts/lib/horario-e2e.mjs` y `resultados` (E1)

```js
/** La zona Etc/GMT±N donde, en `ahora`, son las 12 del día (±30 min). */
export function zonaDondeEsMediodia(ahora = new Date()) // → string
// desfase = 12 − ahora.getUTCHours(), llevado a −11..+12 (si > 12, −24).
// 0 ⇒ "Etc/GMT"; desfase > 0 ⇒ `Etc/GMT-${desfase}`; desfase < 0 ⇒ `Etc/GMT+${-desfase}` (el signo de Etc va al revés).

/** De 00:00 a 23:59 los siete días, en esa zona, sin fechas cerradas. */
export function horarioSiempreAbierto(ahora = new Date(), umbralMinutos = 25)
// → { weeklyHours: { mon…sun: [{ start: "00:00", end: "23:59" }] }, timezone: zonaDondeEsMediodia(ahora), umbralMinutos, fechasCerradas: [] }

/** Los cuerpos de PUT /api/settings/operacion que abren todo, a partir del GET (`{ sedes, recepcion }`). */
export function cuerposParaAbrir(operacion, ahora = new Date())
// → [ ...sedes.map((s) => ({ tipo: "sede", sedeId: s.id, modoReparto: s.modoReparto, cupo: s.cupo, horario: horarioSiempreAbierto(ahora, s.horario.umbralMinutos) })),
//     ...(recepcion ? [{ tipo: "recepcion", horario: horarioSiempreAbierto(ahora, recepcion.horario.umbralMinutos) }] : []) ]
```

El esquema `horarioSchema` (`src/server/equipo/validacion-operacion.ts`)
acepta 00:00–23:59 y cualquier zona que pase `isValidTimeZone`
(`src/lib/time/slots.ts`).

Uso (T24):

- `scripts/e2e-resultados.mjs`:
  1. Tras guardar la conexión de WhatsApp: `GET /api/settings/operacion` y un
     `PUT` por cuerpo de `cuerposParaAbrir`;
     `ok("el horario de atención queda abierto durante la corrida", todos 200)`.
  2. Antes de `const antes = await foto(q);`: da de alta a mano un contacto
     (`POST /api/contacts` con `{ name: \`Ficha previa ${RUN}\`, phone: <un teléfono libre del guion>, source: "referido" }`,
     el mismo camino que la siembra 9) y `PATCH /api/contacts/{id}` con
     `{ ficha: { origen: "previa" } }`. Así la cobertura de ficha
     (`coberturaDeFicha` en `src/server/analytics/bot.ts`, que devuelve
     `null` si ningún contacto real tiene ficha) ya no es `null` en la foto
     inicial y la diferencia «+9» se mide igual en una base nueva o usada.
     `ok("hay una ficha antes de la foto inicial", …)`.
  3. Antes de `// Un envío que Meta rechaza`, el propietario toma el hilo 7
     con la `asumir` de `scripts/e2e-calendario.mjs`, adaptada a la forma
     `{ res, json }` del `api` de este guion;
     `ok("el propietario toma el hilo 7 antes de enviar por él", status 200)`.
- `scripts/e2e-roles-sedes-unica.mjs`: tras `PUT /api/settings/whatsapp`, lo
  mismo que el punto 1 con su `api`. Su `assert.deepEqual` del outbox no
  cambia.

### 10.4 Corredor en orden (E2.1) y E3

`scripts/lib/suites-e2e.mjs` (pura):

```js
export const SUITES; // nombre → { guion: string, entorno: Record<string,string>, conLogDelServidor?: true }
export const ORDEN_POR_DEFECTO; // string[]: el orden de la tabla
export function leerOrden(argumentos) // process.argv.slice(2) → string[]
// ignora "--"; sin lista ⇒ ORDEN_POR_DEFECTO; "a,b,c" ⇒ ["a","b","c"]; desconocido o repetido ⇒ Error con los válidos
export function entornoDeSuite(nombre, { logDelServidor }) // → { ...SUITES[nombre].entorno, E2E_VACIAR_BASE: "si", ...(conLogDelServidor ? { DEV_LOG: logDelServidor } : {}) }
export function revisarEntorno(env) // → string[] (vacío = bien)
// "APP_BASE_URL debe ser local con puerto" · "DATABASE_URL debe ser local y terminar en _pruebas" (lo exige roles-sedes-unica)
// · "WA_MOCK_ENABLED debe ser true" · "BOT_API_KEY debe tener 16 caracteres o más"
// · "Quita BRAIN_DISPATCH_URL del archivo de entorno: el corredor la pone por guion" (igual con BRAIN_HEALTH_URL)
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
| `meta-lenta` | `scripts/e2e-meta-lenta.mjs` | `{}` |
| `panel-contacto` | `scripts/e2e-panel-contacto.mjs` | `{}` |

`scripts/e2e-en-orden.mjs` (se corre con `node --env-file=<archivo>`;
`pnpm test:e2e:en-orden [lista]` usa `.env`):

1. `revisarEntorno(process.env)`: si hay problemas, los imprime y sale con 1.
2. `orden = leerOrden(process.argv.slice(2))`; `puerto = new URL(APP_BASE_URL).port`.
3. `carpeta = scratch/e2e-en-orden/<AAAAMMDD-HHMMSS>/` (`scratch/` está en
   `.gitignore`).
4. Por cada guion, numerado desde 1:
   1. Libera el puerto (`lsof -tiTCP:<puerto> -sTCP:LISTEN` y `kill` a cada
      PID; espera hasta 20 s).
   2. Levanta `node node_modules/next/dist/bin/next dev -p <puerto>` con
      `env: { ...process.env, ...entornoDeSuite(nombre, { logDelServidor }) }`,
      `detached: true` y la salida a `<carpeta>/<n>-<nombre>.servidor.log`
      (ese archivo es `logDelServidor`).
   3. Espera `GET <APP_BASE_URL>/api/health` en 200, hasta 180 s. Si no
      llega, anota el guion como fallido («la app no arrancó») y sigue.
   4. Corre `node <guion>` con el mismo `env`. Salida a
      `<carpeta>/<n>-<nombre>.log` y a la consola con prefijo `[<nombre>]`.
      Anota el código y los segundos.
   5. `process.kill(-servidor.pid, "SIGTERM")` y espera el puerto libre.
5. Imprime `n · guion · código · segundos` y la carpeta. Sale con 1 si algún
   código ≠ 0.

No vacía la base entre guiones: esa es la prueba.

Higiene (E3):

| Lugar | Problema | Arreglo | Tarea |
|---|---|---|---|
| `scripts/e2e-recordatorios.mjs` · `seccionAvisosUI`, «en otra cita no queda la advertencia anterior» | `abrirCita` hace `pagina.goto`: la advertencia nunca podría quedar. | Antes, comprobar que la advertencia de `h4` **sí** se ve (control positivo). Abrir `h5` sin recargar con `cambiarDeCitaSinRecargar(pagina, h5)`: clic en el evento si se ve; si no, clic en `getByRole("button", { name: "Día siguiente", exact: true })` (`NavButton` de `src/components/bookings/calendar-toolbar.tsx`) hasta 14 veces. Nunca `goto`. | T28 |
| `scripts/e2e-recordatorios.mjs` · `seccionAvisosUI`, `ok("Meta rechaza la de cancelación", await rechazarPlantilla(…))` | Si algo lanza antes de `ok("la de cancelación vuelve a quedar aprobada", …)`, la plantilla queda rechazada para el resto del guion. | `let cancelacionRechazada = false;` en `true` tras el rechazo y en `false` tras la reaprobación; en el `finally` de la sección: `if (cancelacionRechazada) await aprobarPlantilla(PLANTILLA_CANCELACION.name);`. | T28 |
| `scripts/e2e-citas-meet.mjs` · `const guardarAgenda = ajustes.getByRole("button", { name: "Guardar", exact: true }).first();` | `.first()` elige por orden en el DOM. | `ajustes.locator('xpath=//button[normalize-space()="Guardar"][not(ancestor::*[@aria-label="Recordatorios y avisos"])]')` (la tarjeta de `src/components/settings/recordatorios-card.tsx` es `role="region"` con ese `aria-label`). | T28 |
| `scripts/e2e-recordatorios-sin-agenda.mjs` · `ok("sin la línea «[boot] recordatorios de cita»", …)` | Sin control positivo. | `src/instrumentation-node.ts`, `resumeRecordatorios`: con la agenda apagada, `console.log("[boot] recordatorios de cita: apagados (AGENDA=off)")` antes del `return`. La comprobación se **reemplaza** por dos: el log **incluye** esa línea y **no incluye** `"[boot] recordatorios de cita: un barrido"`. | T27 |

### 10.5 Trampa de foco (P3)

```ts
// src/lib/foco.ts — pura, sin DOM
/** Lo que se puede enfocar con Tab dentro de un diálogo. */
export const ENFOCABLES =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** A qué control mandar el foco al pulsar Tab: un índice, o `null` para dejar que el navegador avance. `actual` es -1 si el foco está fuera. */
export function destinoDelTab(input: { total: number; actual: number; haciaAtras: boolean }): number | null;
// total === 0 ⇒ null · actual === -1 ⇒ haciaAtras ? total - 1 : 0 · haciaAtras && actual === 0 ⇒ total - 1
// · !haciaAtras && actual === total - 1 ⇒ 0 · si no ⇒ null
```

En `ConfirmarCambioCita` (`src/components/bookings/confirmar-cambio-cita.tsx`):
`const caja = useRef<HTMLDivElement>(null)` en el `div role="dialog"`, y un
`useEffect` sin dependencias que registra en `document` un `keydown`:

```ts
if (e.key !== "Tab" || !caja.current) return;
const controles = [...caja.current.querySelectorAll<HTMLElement>(ENFOCABLES)];
const destino = destinoDelTab({ total: controles.length, actual: controles.indexOf(document.activeElement as HTMLElement), haciaAtras: e.shiftKey });
if (destino === null) return;
e.preventDefault();
controles[destino]?.focus();
```

y lo quita al desmontar. El guion (T30) añade a `seccionAvisosUI`, con el
diálogo de cancelar abierto, `fueraDelDialogo(pagina)`: pulsa Tab 12 veces y
luego Shift+Tab 12 veces, y devuelve los controles enfocados fuera del
`role="dialog"` del diálogo; `ok("P3.1 Tab y Shift+Tab no salen del diálogo", lista vacía)`.

## 11. Lo que no cambia

- La clasificación de fallos (`clasificarFalloEnvio`), `comoQuedo`, el lease,
  `envio_cita`, los candados y el orden «reclamar → bloquear → enviar».
- Los textos de `textoSinAviso` (ya hay uno para `incierto`).
- Los códigos HTTP de todas las rutas.
- El contrato de `/api/bot/*`, salvo que `recordatoriosEnviados` puede faltar
  (ya era «Opcional» en `docs/openapi.json`; en el tipo pasa a opcional).
- El esquema de la base.

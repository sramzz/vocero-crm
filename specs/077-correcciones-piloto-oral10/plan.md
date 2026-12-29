# Plan 077 — Correcciones del piloto de Oral 10

[Spec](spec.md) · [Contrato](contracts/correcciones-piloto.md) ·
[Tareas](tasks.md) · [Encargo para el proyecto Nea](nea.md)

Las referencias al código se comprobaron contra `ad2088c`
(`codex/coolify-deploy`, 29 de diciembre de 2026) y contra `main` del fork de
Nea (`ae2677c`, etiqueta `v2.1.0-fork.4`). El código se señala por el nombre
de la función; los números de línea solo orientan.

## 1. Resumen técnico

Cinco arreglos independientes. Ninguno necesita migración ni variable nueva.

| Arreglo | Dónde | Tamaño |
|---|---|---|
| El tipo de cita (A1–A5) | `src/server/agenda/` y `src/app/api/bot/` | dos llaves nuevas en el contexto, una guarda al reservar |
| La bandeja (B1, B2) | `src/lib/filtros-bandeja.ts`, `src/components/inbox/conversation-list.tsx` | mover tres funciones, una tabla de pruebas, dos textos |
| La sesión (S1–S4) | `src/lib/auth/`, `src/lib/sesion.ts` (nuevo), la pantalla de inicio | tres opciones de Better Auth, un componente de 20 líneas |
| La conexión (X1–X6) | `src/components/use-events.ts`, la banda, `public/sw.js`, `src/app/api/events/route.ts` | un vigilante, un botón, un guion de 15 líneas en la página sin conexión |
| El trato (U1) | el perfil del agente de Oral 10 (dato, no código) | dos textos |

Lo del agente (N1–N8) no se hace aquí: va en [nea.md](nea.md) y lo construye
el proyecto Nea.

**Lo que no se toca:** `src/server/agenda/availability.ts` (el motor de hoy),
`src/app/api/bot/availability/route.ts`, `rescheduleForConversation`, el
esquema de la base, `scripts/lib/profesionales-e2e.mjs`.

## 2. Constitution Check

| Principio | Cómo se cumple |
|---|---|
| I. Seguridad | Nada nuevo guarda secretos. La marca «hubo una sesión» del navegador es un `"1"`, no un token. Los guiones nunca imprimen una cookie ni `BOT_API_KEY`. |
| II. Soberanía | Ningún servicio nuevo. La página sin conexión sigue sin guardar nada en el dispositivo. |
| III. Multi-tenancy | La única lectura nueva (`getOffers` desde el contexto) ya pasa por `scoped()`. `servicioId` se compara en memoria: nunca llega a una consulta. |
| IV. Idempotencia | Sin migración. El guion E2E corre dos veces sobre la misma base. |
| Sandbox del Laboratorio | Sin cambios: la guarda nueva corre antes de crear la cita y no toca ningún conector. |
| Módulos opcionales | Todo lo del tipo de cita vive detrás de `AGENDA` + `PROFESIONALES` + el interruptor (`modoProfesional`). Con el modo apagado: ni una llave nueva (A5). |
| Contrato del cerebro | Solo crece ([contrato](contracts/correcciones-piloto.md)). `docs/openapi.json` y sus pruebas se actualizan en la misma tarea que el código. |

## 3. Mapa de archivos

### Nuevos

| Archivo | Qué es |
|---|---|
| `src/lib/sesion.ts` | Puro. Cuánto dura la sesión, la marca «hubo una sesión» y la salida a iniciar sesión. |
| `src/lib/tiempo-real.ts` | Puro, sin imports. El latido, el límite de silencio y la sonda del canal. |
| `src/components/mantener-sesion.tsx` | Cliente. Mantiene viva la cookie y saca a iniciar sesión cuando ya no hay sesión. |
| `tests/unit/sesion.test.ts` | |
| `tests/unit/tiempo-real.test.ts` | |
| `scripts/e2e-correcciones-piloto.mjs` | El guion de esta spec (§ 11). |
| `tests/e2e/us-correcciones-piloto.md` | El guion en prosa. |

### Que cambian

| Archivo | Cambio | Criterio |
|---|---|---|
| `src/server/agenda/profesionales/contexto.ts` | `ServicioEnContexto.especialidad`; `ofertaVigenteDe` (pura) | A1, A2 |
| `src/server/agenda/context.ts` | `citasParaContexto` acepta la conversación y añade `ofertaVigente` | A2, A5 |
| `src/app/api/bot/context/route.ts` | pasa la conversación | A2 |
| `src/server/agenda/offers.ts` | `leerServicioEsperado`, `esDeOtroServicio` (puras) | A3, A4 |
| `src/server/agenda/service.ts` | `BookingErrorCode` gana `servicio_distinto`; la guarda en `createSessionBooking` | A3–A5 |
| `src/server/agenda/http.ts` | `bookingErrorStatus`: `servicio_distinto` → 409 | A3 |
| `src/app/api/bot/bookings/route.ts` | lee `servicioId` y lo pasa como `servicioEsperado` | A3, A4 |
| `docs/openapi.json` | § 9 | A1–A4 |
| `src/lib/filtros-bandeja.ts` | recibe `conLaIa`, `estaAbierta`, `sinResponsable`; gana `enColaSinAsignar` | B2 |
| `src/components/inbox/conversation-list.tsx` | usa las funciones movidas; dos textos | B1 |
| `src/lib/auth/index.ts` | `session: { expiresIn, updateAge, deferSessionRefresh }` | S1, S2 |
| `src/lib/auth/client.ts` | `sessionOptions.refetchInterval` | S2, X5 |
| `src/components/app-shell.tsx` | monta `<MantenerSesion />` | S2, S3, X5 |
| `src/components/app-nav.tsx` | `salir()` olvida la marca | S4 |
| `src/components/inbox/inbox-client.tsx` | el 401 de `refetchConversations` sale a iniciar sesión | X5 |
| `src/app/(auth)/login/page.tsx`, `login-form.tsx` | el mensaje «Tu sesión expiró…» | S3, S4 |
| `src/app/api/events/route.ts` | el latido también como evento `ping` | X3, X4 |
| `src/components/use-events.ts` | señales, vigilante de silencio, 401 | X3–X5 |
| `src/lib/avisos-sistema.ts` | `bandaVisible` (pura) | X2, X3 |
| `src/components/banda-sin-conexion.tsx` | usa `bandaVisible`; el botón siempre | X2, X3 |
| `public/sw.js` | la página sin conexión reintenta sola | X1 |
| `scripts/e2e-pwa.mjs` | una comprobación: la página vuelve sola | X1 |
| `scripts/e2e-profesionales-cerebro.mjs` | una línea (§ 4.5) | A3 |
| Pruebas unitarias | `profesionales-contexto`, `profesionales-ofertas`, `profesionales-reserva`, `profesionales-bot-bookings`, `filtros-bandeja`, `avisos-sistema`, `pwa` | |
| Documentos | `specs/075-…/contracts/agenda-profesionales.md` (§ 1.1 y § 1.3), `specs/075-…/tasks.md` (un nombre de prueba), `specs/001-vocero-core/contracts/sse.md`, `tests/e2e/us-pwa.md`, `CHANGELOG.md`, `package.json` (un script) | |

## 4. El tipo de cita en el CRM (A1–A5)

### 4.1 `especialidad` en cada servicio (A1)

`src/server/agenda/profesionales/contexto.ts`:

- `ServicioEnContexto` gana
  `especialidad: { id: string; name: string } | null`.
- En `catalogoParaCerebro`, dentro del `servicios.map`:
  `especialidad: s.especialidad ? { id: s.especialidad.id, name: s.especialidad.nombre } : null`.
  `s` es un `ServicioDto` (`src/lib/agenda-profesionales.ts`): su
  `especialidad` ya es `{ id, nombre } | null`. No hay consulta nueva.

### 4.2 `ofertaVigente` (A2, A5)

En el mismo archivo, una función **pura**:

```ts
export type OfertaVigente = { servicio: { id: string; name: string; durationMinutes: number } };

export function ofertaVigenteDe(
  ofertas: { startUtc: string; servicioId?: string | null }[],
  servicios: ServicioEnContexto[],
  ahora: Date
): OfertaVigente | null
```

- Solo cuentan las horas que aún no pasaron
  (`Date.parse(o.startUtc) > ahora.getTime()`).
- Toma el `servicioId` de la primera que lo tenga (todas las horas de una
  oferta son del mismo servicio: `replaceOffers` reemplaza el conjunto).
- Lo busca en `servicios` (que solo trae los activos). Si no está, `null`.
- Devuelve `{ servicio: { id, name, durationMinutes } }`.

`src/server/agenda/context.ts`:

- `CitasEnContexto` pasa a
  `Citas<CitaEnContexto> & Partial<CatalogoParaCerebro> & { ofertaVigente?: OfertaVigente | null }`.
- `citasParaContexto(organizationId, contactId, now = new Date(), conversationId: string | null = null)`.
  El cuarto parámetro es opcional: las llamadas de hoy (las pruebas, con tres
  argumentos) siguen valiendo y **no** reciben la llave.
- `leerCitas` recibe también `conversationId`. Después de `catalogoSeguro`:
  si `catalogo` no es `null` **y** hay `conversationId`, llama a
  `ofertaVigenteSegura(organizationId, conversationId, catalogo.servicios, now)`,
  que hace `getOffers` (de `@/server/agenda/offers`) dentro de un `try`. Si
  falla: `console.error` con el nombre del error (como `catalogoSeguro`) y
  devuelve `undefined`. En el objeto que se devuelve:
  `...(ofertaVigente === undefined ? {} : { ofertaVigente })`.

`src/app/api/bot/context/route.ts`: la llamada pasa a
`citasParaContexto(organizationId, contact.id, new Date(), conversation.id)`.
La línea `...(booking ? { booking } : {})` **no se toca**: una prueba la busca
tal cual.

Por qué en el contexto y no en una ruta nueva: el cerebro ya lo pide en cada
turno, y es donde Nea decide qué servicio consultar.

### 4.3 La guarda al reservar (A3–A5)

`src/server/agenda/offers.ts`, dos funciones **puras**:

```ts
/** 077 — El `servicioId` del cuerpo: un texto con algo, o `null` (cuenta como ausente). */
export function leerServicioEsperado(raw: unknown): string | null

/** 077 — ¿La hora se ofreció para un servicio distinto del que el cerebro dice reservar? */
export function esDeOtroServicio(
  oferta: Pick<OfferedSlot, "servicioId">,
  esperado: string | null
): boolean
```

- `leerServicioEsperado`: `typeof raw === "string" && raw.trim() ? raw.trim() : null`.
- `esDeOtroServicio`: `Boolean(esperado && oferta.servicioId && oferta.servicioId !== esperado)`.
  Sin `esperado` o sin servicio en la oferta, `false`.

`src/server/agenda/service.ts`:

- `BookingErrorCode` gana `"servicio_distinto"`.
- `createSessionBooking` gana la entrada opcional
  `servicioEsperado?: string | null` (documentada: «077 — solo con
  `requireOffer`; lo que el cerebro dice estar reservando»).
- Hoy `const offers = await getOffers(…)` vive **dentro** del
  `if (input.requireOffer) { … }`. Se saca fuera como
  `let ofrecidas: OfferedSlot[] = [];` y se asigna dentro.
- Justo después de `const porProfesional = await modoProfesional(…)`:

  ```ts
  // 077 · A3 — el agente reserva lo que dice reservar.
  if (porProfesional && oferta && esDeOtroServicio(oferta, input.servicioEsperado ?? null)) {
    throw new BookingError("servicio_distinto", MENSAJE_SERVICIO_DISTINTO, ofrecidas);
  }
  ```

  `MENSAJE_SERVICIO_DISTINTO` es una constante exportada del archivo con el
  texto exacto del [contrato § 2](contracts/correcciones-piloto.md#2-post-apibotbookings--servicioid-opcional).
- La oferta **no** se borra (el `clearOffers` está más abajo, tras crear).

`src/server/agenda/http.ts`: en `bookingErrorStatus`, `case "servicio_distinto":`
junto a `slot_taken` y `slot_not_offered` (409). El `switch` es exhaustivo:
sin este caso, `pnpm typecheck` falla.

`src/app/api/bot/bookings/route.ts`:

- `createSchema` gana `servicioId: z.unknown().optional()` (con el
  comentario «077 — no se valida: solo se lee»). El esquema no es estricto, y
  con `z.unknown()` ningún cuerpo que hoy vale pasa a ser un 422.
- En `POST`, `createSessionBooking({ …, servicioEsperado: leerServicioEsperado(body.data.servicioId) })`.
- `PATCH` no cambia.
- `errorParaCerebro` no cambia: ya traduce `err.slots` con `ofertaParaCerebro`.

### 4.4 Pruebas unitarias

| Archivo | Casos (nombre exacto) |
|---|---|
| `tests/unit/profesionales-contexto.test.ts` | `077 A1 cada servicio dice su especialidad, o null` · `077 A2 ofertaVigenteDe: el servicio de las horas ofrecidas` · `077 A2 ofertaVigenteDe: null sin horas, sin servicio, con el servicio inactivo o con horas pasadas` · `077 A2 el contexto trae ofertaVigente cuando recibe la conversación` · `077 A2 sin conversación, o si la oferta no se puede leer, la llave falta` · `077 A5 con el modo apagado no hay ofertaVigente ni se lee la oferta` · `077 A1 A2 el OpenAPI declara especialidad y ofertaVigente` |
| `tests/unit/profesionales-ofertas.test.ts` | `077 A3 esDeOtroServicio: solo con los dos ids y distintos` · `077 A4 leerServicioEsperado: vacío, espacios o lo que no es texto cuenta como ausente` |
| `tests/unit/profesionales-reserva.test.ts` | `077 A3 un servicio distinto del de la oferta no reserva: servicio_distinto` · `077 A4 con el mismo servicio, o sin decirlo, reserva como hoy` · `077 A4 si la oferta no recuerda servicio, no se compara` · `077 A5 con el modo apagado el servicio esperado se ignora` |
| `tests/unit/profesionales-bot-bookings.test.ts` | `077 A3 la ruta pasa servicioId como servicioEsperado, y nada más del cuerpo` · `077 A3 servicio_distinto responde 409 con las horas ofrecidas` · `077 A4 un servicioId que no es texto llega como null y no es un 422` · `077 A3 A4 el OpenAPI declara servicioId al reservar y servicio_distinto` |

La prueba de hoy `075 R1 servicioId y agendaId del cuerpo se ignoran` deja
de ser cierta. Pasa a llamarse
`075 R1 agendaId, profesionalId y sedeId del cuerpo se ignoran`: sigue
afirmando que la llamada **no** lleva `servicioId`, `agendaId`,
`profesionalId` ni `sedeId` (el servicio viaja en `servicioEsperado`, otra
llave). El nombre se cambia también en las dos menciones de
`specs/075-agenda-por-profesional/tasks.md`.

### 4.5 El guion de la 075 que cambia

`scripts/e2e-profesionales-cerebro.mjs`, en la fila
`R1 un agendaId en el cuerpo se ignora`, reserva una hora de Valoración
mandando `servicioId: srv.ortodoncia` y espera `201`. Con A3 eso es un `409`.
Se quita **solo** `servicioId: srv.ortodoncia` de ese cuerpo; quedan
`agendaId` y `profesionalId`, que es lo que la etiqueta afirma. La fila
`reservar con ids largos en el cuerpo` no cambia (sigue siendo `409`: la hora
no está ofrecida, y esa comprobación va antes).

## 5. La bandeja (B1, B2)

`src/components/inbox/conversation-list.tsx` tiene tres funciones privadas:
`conLaIa`, `estaAbierta` y `sinResponsable`. Se mueven **sin cambiar una
sola condición** a `src/lib/filtros-bandeja.ts`, exportadas, con un tipo
estructural (para probarlas sin armar un `ConversationDto` entero):

```ts
type ConTrabajo = {
  tramo?: { sedeId: string | null; phoneNumberId: string | null } | null;
  soloHistorial?: boolean;
  trabajo?: { estado: "cola" | "atencion" | "espera" | "finalizado"; propio: boolean; responsable?: string | null } | null;
  aiEnabled: boolean;
  handoffAt: string | null;
  lastMessageAt: string | null;
};
```

Y una cuarta, que hoy está escrita en línea donde se calcula `sinAsignar`:

```ts
/** 068/077 — Entra en «Sin asignar»: abierta, sin persona, y en una sede (o en Recepción si puedes verla). */
export function enColaSinAsignar(hilo: ConTrabajo, puedeRecepcion: boolean): boolean {
  return sinResponsable(hilo) && Boolean(hilo.tramo?.sedeId || (puedeRecepcion && hilo.tramo?.phoneNumberId));
}
```

La regla, tal como está hoy (es lo que fija la tabla de B2):

| Conversación | ¿En «Sin asignar»? |
|---|---|
| sin trabajo, la IA encendida, con mensajes | sí (la atiende la IA) |
| en cola, sin persona | sí |
| en espera, sin persona | sí |
| en atención | no |
| con responsable, o propia | no |
| finalizada, con la IA apagada o ya traspasada (`handoffAt`) | **no** |
| finalizada, con la IA encendida y sin traspaso, con mensajes | sí: cuenta como «la atiende la IA» |
| sin tramo, o solo historial | no |
| sin trabajo, sin mensajes | no |
| en Recepción (sin sede) y no puedes ver Recepción | no |

Textos en `conversation-list.tsx`:

- bajo el filtro: «Conversaciones abiertas sin una persona asignada. Incluye
  las que atiende la IA; no las finalizadas.»
- lista vacía: «No hay conversaciones abiertas sin una persona asignada.»

Ningún guion ni prueba busca los textos de hoy (comprobado con `grep` en
`src`, `tests` y `scripts`).

Pruebas (`tests/unit/filtros-bandeja.test.ts`):
`077 B2 qué entra en «Sin asignar»` (una fila de la tabla de arriba por
caso, con `it.each`) y `077 B1 el texto bajo «Sin asignar» dice qué muestra`
(lee `conversation-list.tsx` y busca las dos frases; y que ya no define
`function sinResponsable`).

## 6. La sesión (S1–S4)

### 6.1 Por qué se cerraba

Comprobado en `node_modules/better-auth/dist/api/routes/session.mjs`
(Better Auth 1.6.23): al leer la sesión, si ya pasó `updateAge`, Better Auth
alarga `expires_at` en la base y pone la cookie nueva **en la respuesta de
esa llamada**. La app solo lee la sesión en el servidor
(`auth.api.getSession` en `requireSession`), donde esa respuesta no existe:
la base se alarga y la cookie del navegador no. Como la base ya quedó
alargada, ninguna lectura posterior vuelve a intentarlo.

### 6.2 El cambio

> **Se construyó el plan B de [§ 13](#13-riesgos-y-por-comprobar)** (29 de
> diciembre de 2026). El guion mostró que el `POST /api/auth/get-session` del
> cliente responde **415**: lo manda sin cuerpo ni `Content-Type`, y Next le
> entrega a Better Auth un cuerpo vacío en vez de ninguno. Así que no hay
> `deferSessionRefresh`: el navegador renueva con el `GET` de `useSession` y el
> servidor lee siempre con `leerSesion()` (`src/lib/auth/session.ts`), que pasa
> `query: { disableRefresh: true }`. `src/app/(app)/layout.tsx` leía la sesión
> por su cuenta y también pasa por ahí: si no, cada carga alargaría la base sin
> entregar la cookie, que es el fallo de § 6.1. Lo que sigue se conserva como se
> diseñó; en lo que difiera, manda esta nota.

`src/lib/sesion.ts` (nuevo, puro; solo importa `limpiarBorradores` de
`@/lib/borradores`):

```ts
export const SESION_DURA_S = 30 * 24 * 3600;      // 30 días
export const SESION_RENUEVA_CADA_S = 24 * 3600;   // como mucho una vez al día
export const SESION_REVISAR_CADA_S = 3600;        // el navegador pregunta cada hora
export const CLAVE_SESION_PREVIA = "vocero.sesion.previa";
export const TEXTO_SESION_EXPIRADA = "Tu sesión expiró, vuelve a iniciar sesión.";

export type AlmacenSesion = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export function marcarEn(a: AlmacenSesion): void;
export function olvidarEn(a: AlmacenSesion): void;
export function huboEn(a: AlmacenSesion): boolean;
export function marcarSesionPrevia(): void;    // con localStorage; nunca lanza
export function olvidarSesionPrevia(): void;   // ídem
export function huboSesionPrevia(): boolean;   // ídem; false si no hay localStorage
/** PURA: el mensaje sale solo si hubo una sesión y el servidor dice que ya no hay. */
export function debeAvisarExpirada(c: { hubo: boolean; haySesion: boolean }): boolean;
/** Una sola vez por página: borra los borradores (051, D2) y navega a /login. */
export function salirPorSesionVencida(): void;
```

`salirPorSesionVencida` no hace nada si ya se llamó o si la página ya es
`/login`; usa `window.location.assign("/login")` (navegación completa: no
queda estado de la sesión anterior en memoria).

`src/lib/auth/index.ts`, en `betterAuth({ … })`:

```ts
session: {
  expiresIn: SESION_DURA_S,
  updateAge: SESION_RENUEVA_CADA_S,
  // Las lecturas del servidor no escriben: la renovación la hace el navegador,
  // que es quien puede recibir la cookie nueva.
  deferSessionRefresh: true,
},
```

`src/lib/auth/client.ts`:
`createAuthClient({ plugins: […], sessionOptions: { refetchInterval: SESION_REVISAR_CADA_S, refetchOnWindowFocus: true } })`.

Con eso el cliente de Better Auth hace el trabajo (comprobado en
`dist/client/session-atom.mjs` y `session-refresh.mjs`): `useSession()` pide
`GET /api/auth/get-session` al montarse, al volver a la ventana y cada hora;
si la respuesta trae `needsRefresh`, hace él mismo
`POST /api/auth/get-session`, que alarga la sesión y entrega la cookie.

`src/components/mantener-sesion.tsx` (nuevo, `"use client"`), montado en
`src/components/app-shell.tsx` junto a `<BandaSinConexion />`:

```tsx
export function MantenerSesion() {
  const { data, isPending, error } = useSession();
  useEffect(() => marcarSesionPrevia(), []);
  useEffect(() => {
    if (!isPending && !error && data === null) salirPorSesionVencida();
  }, [data, isPending, error]);
  return null;
}
```

Un fallo de red deja `error`: no saca a nadie.

La pantalla de inicio:

- `src/app/(auth)/login/page.tsx` lee `getSessionOrNull()` (ya existe en
  `src/lib/auth/session.ts`; con `.catch(() => null)`) y pasa
  `haySesion={Boolean(sesion)}` al formulario. Así un navegador con la sesión
  viva que abre `/login` no ve el mensaje.
- `login-form.tsx`: en un `useEffect` al montar,
  `setExpirada(debeAvisarExpirada({ hubo: huboSesionPrevia(), haySesion }))`.
  Si es `true`, pinta encima del formulario
  `<p role="status">{TEXTO_SESION_EXPIRADA}</p>` (clase
  `text-sm text-text-2`). Se calcula en el efecto, no en el render: el
  servidor no conoce `localStorage` y la página no debe parpadear al hidratar.
- `src/components/app-nav.tsx`, `salir()`: `olvidarSesionPrevia()` junto a
  `limpiarBorradores()`.

`src/components/inbox/inbox-client.tsx`, en `refetchConversations`: dentro
del `if (res?.status === 401 && …)`, después de lo que ya limpia,
`salirPorSesionVencida()`.

### 6.3 Pruebas unitarias

`tests/unit/sesion.test.ts` (estilo de `tests/unit/borradores.test.ts`, con
un almacén de memoria):
`077 S1 la sesión dura 30 días y se renueva como mucho una vez al día`
(las constantes, y que `src/lib/auth/index.ts` contiene
`expiresIn: SESION_DURA_S`, `updateAge: SESION_RENUEVA_CADA_S` y
`deferSessionRefresh: true`) ·
`077 S2 el navegador pregunta por la sesión cada hora y al volver a la ventana`
(`src/lib/auth/client.ts` contiene `refetchInterval: SESION_REVISAR_CADA_S`,
`src/components/app-shell.tsx` contiene `<MantenerSesion />` y el componente
usa `useSession()`) ·
`077 S3 marcar, saber y olvidar que hubo una sesión` ·
`077 S3 S4 el aviso sale solo si hubo sesión y ya no hay` (las cuatro
combinaciones de `debeAvisarExpirada`) ·
`077 S4 un almacén que lanza no rompe nada` ·
`077 X5 salirPorSesionVencida navega a /login una sola vez, y nunca desde /login` ·
`077 S4 cerrar sesión olvida la marca` (`app-nav.tsx` contiene
`olvidarSesionPrevia()`) ·
`077 X5 un 401 de la bandeja sale a iniciar sesión` (`inbox-client.tsx`
contiene `salirPorSesionVencida()`) ·
`077 S3 la pantalla de inicio muestra el aviso con lo que dice el servidor`
(`page.tsx` pasa `haySesion` y `login-form.tsx` usa `debeAvisarExpirada`).

Lo que solo se ve con un navegador y la base (la cookie, el `POST`, la
redirección) lo prueba el guion (§ 11, sección `sesion`).

## 7. La conexión (X1–X6)

### 7.1 Lo puro

`src/lib/tiempo-real.ts` (nuevo, **sin imports**: lo usan el servidor y el
navegador):

```ts
export const LATIDO_MS = 25_000;
export const SILENCIO_MAX_MS = 70_000;   // dos latidos y 20 s de margen
export const REVISAR_CADA_MS = 10_000;
export const TRAMA_LATIDO = ": ping\nevent: ping\ndata: {}\n\n";
/** ¿Lleva demasiado sin dar señales? */
export function canalMudo(ultimaSenal: number, ahora: number, limite = SILENCIO_MAX_MS): boolean;
/** El estado HTTP de /api/events, o null si no hubo respuesta. Cierra la conexión nada más leerlo. */
export function estadoDelCanal(pedir: typeof fetch = fetch): Promise<number | null>;
```

`estadoDelCanal` hace `pedir("/api/events", { signal, cache: "no-store" })`
con un `AbortController`, guarda `res.status`, aborta y lo devuelve; si
`pedir` lanza, `null`.

`src/lib/avisos-sistema.ts` gana, junto a `RETRASO_BANDA_MS`:

```ts
/** 077 — La banda se muestra por el estado del tiempo real, no por lo que diga el navegador. */
export function bandaVisible(c: { caidaDesde: number | null; enLinea: boolean; ahora: number }): boolean {
  if (c.caidaDesde === null) return false;
  return !c.enLinea || c.ahora - c.caidaDesde >= RETRASO_BANDA_MS;
}
```

### 7.2 El latido como evento

`src/app/api/events/route.ts`: `HEARTBEAT_MS` pasa a ser `LATIDO_MS` y
`` send(`: ping\n\n`) `` pasa a `send(TRAMA_LATIDO)`. Nada más. Se actualiza
`specs/001-vocero-core/contracts/sse.md` (la línea «Heartbeat»).

### 7.3 `useEvents`

`src/components/use-events.ts`, dentro del `useEffect`:

1. `let ultimaSenal = Date.now();`
2. Una función
   `const senal = (es: EventSource) => { … }`: si `es !== source`, nada;
   `ultimaSenal = Date.now()`; y si `hadError` y
   `es.readyState === EventSource.OPEN`: `hadError = false`, `intento = 0`,
   `estado.abierta()`, `handlersRef.current.onReconnect?.()`. (Es el caso X3:
   el navegador dijo «sin red» pero el canal sigue vivo.)
3. `listen` llama a `senal(es)` antes de despachar; se añade
   `es.addEventListener("ping", () => senal(es))`; `es.onopen` llama a
   `senal(es)` **después** de su lógica de hoy (para no avisar dos veces de
   la misma reconexión).
4. `conectar()` pone `ultimaSenal = Date.now()` al crear el `EventSource`.
5. El vigilante:

   ```ts
   const vigia = setInterval(() => {
     if (cerrado || source?.readyState !== EventSource.OPEN) return;
     if (!canalMudo(ultimaSenal, Date.now())) return;
     hadError = true;
     estado.caida();
     intento = 0;
     conectar();
   }, REVISAR_CADA_MS);
   ```

   Se limpia en la función de limpieza (`clearInterval(vigia)`).
6. En `es.onerror`, cuando `es.readyState === EventSource.CLOSED`: además de
   programar el reintento de hoy,
   `void estadoDelCanal().then((s) => { if (s === 401 && es === source) salirPorSesionVencida(); })`.

`reabrirSiHaceFalta`, `alVolverAlFrente` y `sinRed` no cambian.

7. (Añadido al verificar, 29 de diciembre de 2026.) El evento `online` marca
   `hadError = true` antes de `reabrirSiHaceFalta()`. Con el punto 2, una señal
   que llega **durante** el corte por la conexión que sobrevivió quita la marca
   y pide la puesta al día en ese momento, sin red: fallaba, y al volver la red
   nadie la repetía. Lo encontró `e2e-avisos-y-conexion` («y aparece lo que
   llegó mientras tanto, sin recargar»).

### 7.4 La banda

`src/components/banda-sin-conexion.tsx`:

- `if (!bandaVisible({ caidaDesde, enLinea, ahora })) return null;`
  (sustituye a `sinTiempoReal` y a su `if`).
- El botón «Reintentar ahora» sale siempre (se quita el `{enLinea && …}`).
- Los dos textos no cambian.

### 7.5 La página «Sin conexión»

`public/sw.js`, dentro de `PAGINA_SIN_CONEXION`, después del botón:

```html
<p id="estado" role="status">Se vuelve a intentar sola cada pocos segundos.</p>
<script>
(function () {
  var probando = false;
  function probar() {
    if (probando) return;
    probando = true;
    fetch("/api/health", { cache: "no-store" })
      .then(function (r) { if (r.ok) location.reload(); })
      .catch(function () {})
      .then(function () { probando = false; });
  }
  addEventListener("online", probar);
  setInterval(probar, 5000);
})();
</script>
```

Reglas: la página vive dentro de una plantilla de JavaScript (entre acentos
graves): el guion no puede llevar acentos graves ni `${`. No guarda nada.
`/api/health` no es una navegación, así que el service worker no la toca. El
botón «Reintentar» se queda.

### 7.6 Pruebas unitarias

| Archivo | Casos |
|---|---|
| `tests/unit/tiempo-real.test.ts` | `077 X4 canalMudo: 70 s sin señal, ni uno menos` · `077 X4 el latido es comentario y evento a la vez` (`TRAMA_LATIDO` empieza por `: ping\n`, contiene `event: ping\ndata: {}\n` y termina en `\n\n`; `LATIDO_MS * 2 < SILENCIO_MAX_MS`) · `077 X5 estadoDelCanal: devuelve el estado y cierra; sin respuesta, null` (con un `fetch` de mentira que apunta la señal recibida) · `077 X3 X4 el servidor manda TRAMA_LATIDO` (`src/app/api/events/route.ts` contiene `send(TRAMA_LATIDO)` y ya no `` `: ping\n\n` ``) · `077 X4 X5 useEvents vigila el silencio y sondea el 401` (`use-events.ts` contiene `canalMudo(`, `estadoDelCanal(`, `salirPorSesionVencida(`, `addEventListener("ping"` y `clearInterval(vigia)`) |
| `tests/unit/avisos-sistema.test.ts` | `077 X3 bandaVisible: sin caída no hay banda, diga lo que diga el navegador` · `077 X2 bandaVisible: sin red se ve ya; con red, a los 4 s` · `077 X2 la banda siempre trae «Reintentar ahora»` (el componente usa `bandaVisible(` y ya no condiciona el botón) |
| `tests/unit/pwa.test.ts` | `077 X1 la página sin conexión reintenta sola` (el código del service worker contiene `fetch("/api/health"`, `location.reload()`, `addEventListener("online", probar)` y `setInterval(probar, 5000)`); los tres casos de hoy siguen pasando |

`useEvents` y la banda son código de navegador: los prueba el guion (§ 11,
sección `conexion`).

## 8. El texto del perfil (U1)

Es un **dato** del negocio, no código: lo aplica una tarea de operación
(O03) con la sesión del dueño, por `PUT /api/agent/profile`
(`src/app/api/agent/profile/route.ts`: `tone` hasta 500 caracteres,
`instructions` hasta 8000; se puede mandar solo lo que cambia). Antes se
guarda una copia de los dos textos de hoy.

**Tono** — se sustituye la frase del trato por esta (el resto del tono no se
toca; el total debe seguir en 500 caracteres o menos):

> Trato: de tú. Pasa a usted solo ante una señal inequívoca (ver «Trato» en
> las instrucciones) y mantenlo.

**Instrucciones** — se sustituye el párrafo que empieza por «Trato:» por
este:

> Trato: habla de tú. Cambia a usted solo si la persona da una señal
> inequívoca de que te habla de usted: escribe la palabra «usted», o usa un
> verbo dirigido a ti claramente en usted («¿me puede agendar?», «¿me ayuda
> con…?», «dígame», «quisiera que me explique»). No cuentan: «su», «sus»,
> «le» o «se» sueltos; «ustedes» (es el plural normal); un verbo que habla
> de la clínica o de un servicio («¿tiene parqueadero?», «¿atienden
> sábados?»); ni un mensaje de una sola palabra o con errores de tecleo
> («su» por «sí»). Ante la duda, sigue de tú. Cuando cambies a usted,
> mantenlo hasta el final de la conversación, también en las preguntas de
> horario («¿Cuál le queda mejor?»).

Comprobación automática de la O03: `GET /api/agent/profile` → `tone`
contiene «señal inequívoca» y `instructions` contiene «No cuentan».

Que el modelo obedezca el texto no lo prueba nada automático: es la prueba
en vivo (O05). El arreglo que sí es de código está en Nea (N7: los textos
fijos dejan de llevar trato, así que no puede haber mezcla dentro de un
mensaje aunque el modelo cambie).

## 9. El contrato y `docs/openapi.json`

Todo aditivo ([contrato](contracts/correcciones-piloto.md)). `info.version`
no cambia (la sube quien publique la versión).

| Dónde en `docs/openapi.json` | Cambio |
|---|---|
| `components.schemas.ServicioEnContexto` | `properties.especialidad`: `{ "description": "077 — …", "oneOf": [{ "type": "object", "required": ["id", "name"], "properties": { "id": { "type": "string" }, "name": { "type": "string" } } }, { "type": "null" }] }`; y `"especialidad"` en `required` |
| `components.schemas.Contexto.properties.booking.properties` | `ofertaVigente`: `oneOf` de `{ "type": "object", "required": ["servicio"], "properties": { "servicio": { "type": "object", "required": ["id", "name", "durationMinutes"], … } } }` y `{ "type": "null" }`, con la descripción del contrato § 1.2. **No** va en `required` |
| `paths["/api/bot/bookings"].post.requestBody…schema.properties` | `servicioId`: `{ "type": ["string", "null"], "description": "077 — Opcional. …" }` |
| `paths["/api/bot/bookings"].post.description` | «un `servicioId` o `agendaId` en el cuerpo se ignora» pasa a «un `agendaId` en el cuerpo se ignora; 077 — un `servicioId` no elige el servicio: si es distinto del de la oferta, `409 servicio_distinto`» |
| `components.responses.ConflictoDeAgenda.description` | añade «077 — `servicio_distinto`: la hora se ofreció para otro servicio; `slots` es lo que sí está ofrecido y la oferta no cambia» |

Pruebas que lo vigilan: `tests/unit/openapi.test.ts` (rutas contra el
documento; no hay ruta nueva, debe seguir verde sin tocarla), la de llaves
de `tests/unit/profesionales-contexto.test.ts`
(`AgendaEnContexto y ServicioEnContexto tienen las llaves que arma catalogoParaCerebro`:
compara las llaves reales con las del documento, así que el código y el
documento van **en la misma tarea**) y las dos nuevas `… el OpenAPI declara …`.

El canal SSE no está en el OpenAPI (es de la sesión, no del cerebro): su
contrato es `specs/001-vocero-core/contracts/sse.md`.

Enmienda al contrato de la 075
(`specs/075-agenda-por-profesional/contracts/agenda-profesionales.md`):
§ 1.1 gana las dos llaves con un enlace a este contrato; § 1.3 cambia «se
ignora» por lo de arriba.

## 10. Pruebas: resumen

- **Unitarias**: 2 archivos nuevos y 7 que crecen (§ 4.4, § 5, § 6.3, § 7.6):
  37 casos con nombre.
  Todas sin Postgres, con los mismos simulacros que ya usa cada archivo.
- **Guion nuevo**: `scripts/e2e-correcciones-piloto.mjs` (§ 11).
- **Guiones que cambian**: `scripts/e2e-pwa.mjs` (gana X1) y
  `scripts/e2e-profesionales-cerebro.mjs` (una línea).
- **Regresión**: `e2e-profesionales-cerebro` (dos veces),
  `e2e-profesionales-sin-bandera`, `e2e-avisos-y-conexion`, `e2e-pwa`,
  `e2e-borradores` y `e2e-roles-sedes`, comparados con su línea base de Q01.
- **Gate**: `pnpm typecheck && pnpm lint && pnpm build && pnpm test`.

## 11. El guion E2E

`scripts/e2e-correcciones-piloto.mjs`. Sigue las reglas de
[075/e2e.md § 1](../075-agenda-por-profesional/e2e.md#1-reglas-de-todos-los-guiones):
app en el puerto 3260, base nueva, secretos nuevos, nunca `networkidle`,
se puede repetir, sale distinto de cero si algo falla.

Usa la biblioteca de la 075 (`scripts/lib/profesionales-e2e.mjs` y
`profesionales-fechas.mjs`) **sin editarla**. Por eso corre sobre el entorno
de la 075: `guardias()` exige que la base se llame `vocero_075_e2e`. La
clínica de prueba es la de `DATOS` (Valoración, Diseño de sonrisa,
Ortodoncia, Endodoncia, Radiografía; tres doctores; dos sedes).

Esqueleto: el de `scripts/e2e-profesionales-cerebro.mjs` (`guardias`,
`secciones`, `prepararBase`, `prepararCatalogo`, `resumen`, el `finally` que
cierra el navegador y `sql`). Secciones, en este orden:
`cerebro`, `bandeja`, `borrador`, `sesion`, `conexion`. Cada una empieza con
`limpiarEstado()`.

Pacientes (`pacienteNuevo(n)`): 0 a 3 en `cerebro`, 4 en `borrador`.

### 11.1 `cerebro`

Con `encenderModo()`. Las llamadas son las mismas funciones cortas del guion
de la 075 (`contexto`, `pedirHoras`, `reservar`, `filaDeCita`, `citasDe`),
copiadas.

| Etiqueta | Cómo | Pasa si |
|---|---|---|
| `A1 cada servicio del contexto trae especialidad` | `contexto(uno)` | todos los elementos de `booking.servicios` tienen la llave `especialidad`; la de «Valoración» es `null`; la de «Diseño de sonrisa» es `{ id: C.esp.sonrisa, name: "Diseño de sonrisa" }` |
| `A2 sin horas ofrecidas ofertaVigente es null` | el mismo contexto | `"ofertaVigente" in booking && booking.ofertaVigente === null` |
| `A2 tras ofrecer Diseño de sonrisa el contexto lo dice` | `pedirHoras(uno, "servicioId=" + C.srv.sonrisa)`, luego `contexto(uno)` | hay horas, y `ofertaVigente.servicio` es `{ id: C.srv.sonrisa, name: "Diseño de sonrisa", durationMinutes: 60 }` |
| `A3 reservar con otro servicio responde 409 servicio_distinto` | `reservar(uno, hora, { servicioId: C.srv.valoracion })` | `409`, `error.code === "servicio_distinto"`, `slots.length > 0` y ninguna hora de `slots` trae `servicioId` ni `profesionalId` |
| `A3 el 409 no crea cita ni cambia la oferta` | `citasDe(uno.contactId)` antes y después; `contexto(uno)` | el número no cambia y `ofertaVigente.servicio.id` sigue siendo el de Diseño de sonrisa |
| `A3 un servicioId inventado también es 409 servicio_distinto` | `reservar(uno, hora, { servicioId: "srv_no_existe" })` | `409 servicio_distinto` |
| `A4 con el mismo servicio reserva y la cita queda con ese tipo` | `reservar(uno, hora, { servicioId: C.srv.sonrisa })`, `filaDeCita` | `201` y `servicio_id === C.srv.sonrisa` |
| `A2 después de reservar ofertaVigente vuelve a null` | `contexto(uno)` | `ofertaVigente === null` |
| `A4 sin servicioId reserva como hoy` `// [ya pasa]` | `pedirHoras(dos)`, `reservar(dos, hora)` | `201` y `servicio_id === C.srv.valoracion` |
| `A4 un servicioId vacío cuenta como ausente` | `pedirHoras(tres)`, `reservar(tres, hora, { servicioId: "  " })` | `201` |
| `A5 con el interruptor apagado el contexto no trae ofertaVigente ni especialidad` | `PUT /api/calendar/settings { agendarPorProfesional: false }`, `pedirHoras(cuatro)`, `contexto(cuatro)` | `booking` existe, sin `ofertaVigente` y sin `servicios` |
| `A5 con el interruptor apagado servicioId se ignora` | `reservar(cuatro, hora, { servicioId: "srv_cualquiera" })` | `201` |

El interruptor se vuelve a encender con `encenderModo()` en un `finally`.

### 11.2 `bandeja`

Con una página de la sesión del propietario (`sesionDelPropietario().newPage()`)
en `/inbox`.

| Etiqueta | Cómo | Pasa si |
|---|---|---|
| `B1 bajo «Sin asignar» se lee qué muestra` | clic en el botón que casa con `/^Sin asignar/`, repetido hasta que el texto aparece | se ve «Conversaciones abiertas sin una persona asignada. Incluye las que atiende la IA; no las finalizadas.» |

### 11.3 `borrador`

| Etiqueta | Cómo | Pasa si |
|---|---|---|
| `X6 lo escrito a medias sigue ahí después de recargar` | `pacienteNuevo(4)`; `/inbox?conversation=<id>`; escribir `Borrador 077 <CORRIDA>` en `getByPlaceholder("Escribe una respuesta")`; esperar a que `localStorage` tenga una llave `vocero.borrador.`; `page.reload()`; si la conversación no quedó abierta, abrirla por el nombre del paciente | el valor de la caja es el texto escrito |

Al final vacía la caja (para que la segunda corrida parta limpia).

### 11.4 `sesion`

En un contexto **propio** (`nuevaSesion(77)` sin credenciales): así la
sesión que se rompe no es la que usa `api()`. Se entra por el formulario
(`/login`: «Correo», «Contraseña», «Entrar») con `PROPIETARIO`.

El token de la sesión sale de la cookie cuyo nombre termina en
`session_token`: `decodeURIComponent(valor).split(".")[0]`. Nunca se imprime.

| Etiqueta | Cómo | Pasa si |
|---|---|---|
| `S4 un navegador que nunca entró no ve el aviso` | `/login` antes de entrar | no existe el texto «Tu sesión expiró» |
| `S1 la cookie y la sesión duran 30 días` | tras entrar: `expires` de la cookie y `SELECT expires_at FROM session WHERE token = …` | los dos están a 30 días de ahora, ± 1 hora |
| `S2 una lectura del servidor no alarga la sesión` | `UPDATE session SET expires_at = now() + interval '20 days'`; `page.request.get("/api/conversations")`; releer | `expires_at` sigue a 20 días (± 1 hora) |
| `S2 al cargar la app el navegador renueva la sesión y recibe la cookie` | `const r = page.waitForResponse(POST /api/auth/get-session); await page.reload(); await r` | la respuesta es `200`, su `set-cookie` nombra `session_token` y trae `Max-Age=2592000`, y `expires_at` vuelve a estar a 30 días |
| `S3 si la sesión ya no vale, la pantalla de inicio lo dice` | `DELETE FROM session WHERE token = …`; `page.reload()` | la página acaba en `/login` y se ve «Tu sesión expiró, vuelve a iniciar sesión.» |
| `X5 con la sesión vencida la página lleva sola a iniciar sesión (90 s)` | entrar otra vez; ir a `/pipeline`; `DELETE` de esa sesión; **sin** recargar ni tocar nada | en 90 s o menos la URL es `/login` y se ve el aviso |
| `S4 después de «Cerrar sesión» no hay aviso` | entrar otra vez; cerrar sesión por el menú (como `abrirCuenta` en `scripts/e2e-borradores.mjs`) | la página acaba en `/login` y **no** existe el texto «Tu sesión expiró» |

Las dos primeras filas de `S2` son, además, la comprobación de dos cosas
«por comprobar» (§ 13, puntos 1 y 2).

### 11.5 `conexion`

Una página de la sesión del propietario, con un `addInitScript` que envuelve
`window.EventSource` (como `simularNavegador` en
`scripts/e2e-avisos-y-conexion.mjs`): guarda cada conexión en `window.__sse`
y cuenta en `window.__pings` los eventos `ping`. `page.clock.install()` va
**antes** del `goto` (Playwright 1.61).

«El navegador dice que no hay red» se simula sin cortar la red:
`Object.defineProperty(navigator, "onLine", { get: () => false, configurable: true })`
y `window.dispatchEvent(new Event("offline"))`.

La banda: `page.getByRole("status").filter({ hasText: /Sin internet|Sin conexión en tiempo real/ })`.

| Etiqueta | Cómo | Pasa si |
|---|---|---|
| `X4 el latido llega a la página como evento ping (35 s)` | esperar | `window.__pings >= 1` |
| `X2 con «Sin internet» la banda trae «Reintentar ahora»` | simular «sin red» | la banda dice «Sin internet…» y tiene el botón |
| `X2 el botón quita la banda si el tiempo real funciona` | clic en el botón | la banda desaparece en 5 s |
| `X3 la banda se va sola aunque el navegador siga diciendo que no hay red (30 s)` | simular «sin red» otra vez; no tocar nada | la banda aparece y, en 30 s o menos, desaparece; `navigator.onLine` sigue en `false` |
| `X4 tras 80 s sin señales la página abre otra conexión y relee la lista` | `/inbox`; anotar `window.__sse.length`; `const p = page.waitForRequest(GET /api/conversations)`; `page.clock.fastForward(80_000)` | en 20 s o menos `window.__sse.length` creció y llegó la petición |
| `X4 la conexión nueva queda abierta y sin banda` | después | la última conexión de `window.__sse` tiene `readyState === 1` y no hay banda |

Al terminar devuelve `navigator.onLine` a su sitio (o cierra la página).

### 11.6 X1, en `scripts/e2e-pwa.mjs`

La página «Sin conexión» la sirve el service worker, que necesita el perfil
persistente que ese guion ya abre (`launchPersistentContext`). En su bloque
«AC5 · sin conexión», después de `await ctx.setOffline(false)` y **antes**
del clic en «Reintentar»:

| Etiqueta | Cómo | Pasa si |
|---|---|---|
| `X1 al volver la red la página se recarga sola, sin tocar nada (20 s)` | esperar, sin clic | la URL contiene `/pipeline` y el cuerpo ya no dice «Sin conexión» |

La spec dice 10 s (la página prueba cada 5 s y al evento `online`); el plazo
del guion es 20 s porque `next dev` puede tardar en volver a pintar la
pantalla.

El clic en «Reintentar» que venía después pasa a tener `{ timeout: 2000 }`
(el botón ya no está: sin eso esperaría 30 s), y su comprobación
(`al volver la red, Reintentar carga la pantalla`) sigue valiendo.

## 12. Convivencia con las otras specs

La 078 (disponibilidad por fecha), la 079 (tipos de cita y preferencia) y la
080 (agendar desde la semana) se escriben a la vez.

- **Migraciones**: la 077 **no tiene**. La 078 usa la 0049 y la 079 la 0050.
  Si una tarea de la 077 descubre que necesita una, se detiene y avisa.
- **Lo que la 079 espera de la 077** (ya lo cita en su contrato):
  `servicios[].especialidad` y `booking.ofertaVigente`, con esos nombres.
  `ofertaVigenteDe` busca el servicio en `catalogo.servicios`: cuando la 079
  quite de esa lista los tipos ocultos al agente, `ofertaVigente` saldrá
  `null` para ellos sin tocar la 077.
- **Archivos que también tocan otras** (cambios pequeños y aditivos; quien
  llegue segundo resuelve el conflicto conservando «las dos cosas»):

  | Archivo | Quién más |
  |---|---|
  | `docs/openapi.json` | 078, 079, 080 |
  | `src/server/agenda/profesionales/contexto.ts` | 078 (`armarRecursos`, `recursosParaCalendario`: otras funciones), 079 (la lista de `servicios`) |
  | `src/server/agenda/service.ts` | 078, 079, 080 (la 077 solo toca el arranque de `createSessionBooking` y `BookingErrorCode`) |
  | `src/app/api/bot/bookings/route.ts` | 078 lo menciona |
  | `tests/unit/profesionales-contexto.test.ts`, `tests/unit/openapi.test.ts` | 079 |
  | `scripts/e2e-profesionales-sin-bandera.mjs` | 079 lo edita; la 077 solo lo corre |
  | `package.json`, `CHANGELOG.md` | todas |
  | `integraciones/nea/Dockerfile` | cualquier spec con encargo a Nea: **una** imagen con todo, un solo cambio de etiqueta |

- **Lo que la 077 no toca y ellas sí**: `src/lib/db/schema.ts`, `drizzle/`,
  `src/app/api/bot/availability/route.ts`, `motor.ts`, `carga.ts`,
  `scripts/lib/profesionales-e2e.mjs`.
- **El entorno de pruebas es uno** (puerto 3260, base `vocero_075_e2e`): los
  guiones de las cuatro specs se corren **en serie**, nunca a la vez. Antes
  de arrancar la app, comprueba que el puerto está libre; si no lo está, no
  mates nada: espera o avisa.
- **Orden de unión recomendado**: la 077 primero (es la más pequeña y arregla
  producción). Las demás se rebasan sobre ella.

## 13. Riesgos y «por comprobar»

| # | Qué | Cómo se comprueba | Si resulta que no |
|---|---|---|---|
| 1 | Que `auth.api.getSession({ headers })` llamado desde el servidor cuente como lectura (no escribe) con `deferSessionRefresh`. Leído en el código de Better Auth (`ctx.method === "POST"` decide), no ejecutado. | Guion, `S2 una lectura del servidor no alarga la sesión`. | Plan B, sin `deferSessionRefresh`: `requireSession` y `getSessionOrNull` pasan `query: { disableRefresh: true }` (existe en la misma ruta) y el navegador renueva con el `GET` de `useSession`. Se detiene la tarea y se avisa antes de cambiar de plan. |
| 2 | Que el `POST /api/auth/get-session` del cliente pase la comprobación de origen de Better Auth y devuelva la cookie con `Max-Age`. | Guion, `S2 al cargar la app el navegador renueva…`. | Igual que el 1. |
| 3 | Que `useSession()` montado en toda la app no repinte de más. | `e2e-avisos-y-conexion` y `e2e-borradores` en verde (regresión). | `MantenerSesion` usa `authClient.getSession()` en un efecto con temporizador, en vez del hook. |
| 4 | Que `page.clock` mueva el reloj del vigilante sin romper el resto de la página. | Guion, las dos filas `X4 tras 80 s…`. | No se inventa una puerta de pruebas en el código de la app: la tarea se detiene y avisa. La regla ya queda cubierta por la unitaria de `canalMudo`. |
| 5 | Cuál de los cuatro huecos de la conexión vio el dueño. | No se puede (no hay registro del navegador). | Se corrigen los cuatro. |
| 6 | Que la sesión de producción se cerró por los 7 días. | `deploy-ops`, solo lectura: `SELECT created_at, expires_at, updated_at FROM session ORDER BY created_at DESC LIMIT 5` en Oral 10 (O02). | No cambia el arreglo. |
| 7 | Que el modelo eligió un identificador equivocado (y no otra cosa). Los datos lo dicen; los registros de Nea no se leyeron. | El proyecto Nea, con sus registros de esas dos conversaciones (O01). | A3 lo frena igual en el CRM. |

Riesgos aceptados:

- **Una página abierta contra un servidor de antes del despliegue** no
  recibe `ping` y reabre la conexión cada 70 s durante los segundos que dura
  el cambio. Inofensivo.
- **Varias conexiones por página** (cada `useEvents` abre la suya): cada una
  tiene su vigilante y su sonda. Son pocas.
- **Tras revocar el acceso a una persona**, su pantalla de inicio dirá «Tu
  sesión expiró…». Es impreciso y no dice nada que no deba.
- **Hasta que Nea mande `servicioId`**, A3 no protege nada: la guarda solo
  compara si el cerebro dice qué reserva. Por eso N1–N5 van en el mismo
  encargo.

## 14. Salida a Oral 10

Las tareas `O` de [tasks.md](tasks.md). En orden:

1. **El encargo de Nea** (O01) se entrega el primer día: trabaja contra el
   contrato escrito y contra un CRM sin la 077.
2. **El CRM** (O02): unir `077-correcciones-piloto-oral10` a
   `codex/coolify-deploy`, respaldo, despliegue manual, `/api/health`. Sin
   migración. Al desplegar, **todas las sesiones abiertas siguen valiendo**
   (la cookie no cambia de forma); se alargan a 30 días en cuanto cada
   persona abra la app.
3. **El texto del perfil** (O03): cuando el dueño quiera; no depende de nada.
4. **La imagen de Nea** (O04): cambiar la etiqueta y el digest en
   `integraciones/nea/Dockerfile` (una línea, un commit propio) y volver a
   desplegar.
5. **La prueba en vivo** (O05): las dos frases que fallaron.

**Vuelta atrás**: el CRM vuelve a la imagen anterior (no hay migración que
deshacer; las sesiones de 30 días siguen valiendo hasta su fecha). Nea
vuelve a `2.1.0-fork.4` cambiando la línea del Dockerfile. El perfil vuelve
con la copia guardada.

## 15. Lo que ninguna prueba automática cubre

- **Que el modelo elija bien el tipo de cita y nombre el servicio.** Nea lo
  prueba con su modelo de mentira; con el de verdad, solo la prueba en vivo
  (O05).
- **Que el modelo respete el trato del perfil.** Ídem.
- **Un corte de red de verdad en el equipo del dueño** (wifi que se cae,
  portátil que duerme). El guion simula cada hueco por separado.
- **Los 30 días.** El guion mueve la fecha en la base; nadie espera un mes.
- **Cómo se ven** el aviso de la pantalla de inicio, la banda con botón y la
  página sin conexión en claro, oscuro y teléfono.

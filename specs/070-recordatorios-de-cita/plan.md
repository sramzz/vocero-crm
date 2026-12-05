# Plan 070 — Recordatorios de cita, avisos al paciente y sede

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para implementar [tasks.md](tasks.md) tarea por tarea. Las tareas usan casillas (`- [ ]`).

**Objetivo:** que cada cita real reciba por WhatsApp los recordatorios configurados con el nombre del paciente, que cancelar o mover en Citas pueda avisarle, y que cada cita lleve su sede.

**Arquitectura:** un barrido in-process cada 5 minutos deriva, de las citas y los ajustes, qué recordatorio toca (función pura `planificarRecordatorios`) y registra cada intento en la tabla `envio_cita` con clave única. Enviar = reclamar la fila → bloquear la cita y re-verificar → `sendTemplate`. Los avisos de cancelación y reprogramación usan el mismo registro y el mismo camino. El porqué: [ADR-003](../../docs/adr-003-recordatorios-por-barrido.md).

**Stack:** Next.js 15 (App Router) · TypeScript estricto · PostgreSQL + Drizzle · Zod · Vitest (`tests/unit/`) · guiones E2E `scripts/e2e-*.mjs` contra la app viva con wa-mock.

**Spec:** [spec.md](spec.md) · **Tareas:** [tasks.md](tasks.md)

## Restricciones globales

- Todo detrás de la bandera `AGENDA` (`src/server/agenda/flag.ts`): apagada ⇒ rutas nuevas en 404 y el worker no arranca.
- Toda tabla nueva con `organization_id` NOT NULL; toda query con `scoped()` (`src/lib/db/tenant.ts`).
- Todo input externo validado con Zod; errores con `apiError(status, code, mensaje)`.
- Una cita o conversación `is_test` jamás llega a Meta. No tocar el guardarraíl de `sendTemplate`.
- Una sola migración aditiva: `drizzle/0046_recordatorios_cita.sql`, generada con `pnpm db:generate`. Instantes en `timestamp` sin zona, marco UTC (convención del repo).
- Cero dependencias nuevas.
- Barrido cada `300_000` ms. Lista de recordatorios: 1 a 5 elementos, cada uno entre `15` y `80_640` minutos; por defecto `[10080, 1440, 60]`.
- Respaldo del nombre por defecto: `"paciente"`.
- Textos de UI en español, tuteo, tono colombiano neutro. Sin «¿Cuál te acomoda?».
- Este repositorio NO toca el código de Nea (`/Users/sramzzs4d/Projects-sramzz/nea-agent`).
- Gate de cada PR: `pnpm typecheck && pnpm lint && pnpm build && pnpm test` + su guion E2E.

## Focos de revisión

Condiciones que la spec implica y que más pueden morder; cada una tiene su prueba en la tarea dueña.

1. **Cita movida a una hora cuyo recordatorio ya pasó** — no debe salir el de esa antelación; sí los siguientes. Prueba: P02 caso 5.
2. **Cancelar mientras un recordatorio está en vuelo** — el envío y la cancelación se serializan por el candado de la cita; nunca sale un recordatorio después de que la cancelación se confirmó. Prueba: R03 «cita cancelada entre reclamo y envío».
3. **Proceso caído varios días** — al volver sale solo el recordatorio vencido más cercano a la cita; los demás quedan `omitido/superado`. Prueba: P02 caso 1.
4. **Zona horaria** — una cita a las 8:00 de Bogotá dice «8:00 a. m.», no la hora UTC. Prueba: P03.
5. **Nombre que no es nombre** — vacío, solo teléfono, con saltos de línea o emojis: la plantilla nunca recibe un parámetro vacío ni con `\n` (Meta lo rechaza). Prueba: P03.

## 1. Flujo

```
Ajustes → Agenda → Recordatorios ──PUT /api/calendar/recordatorios──► ajustes_recordatorios
                                                                          │
worker (cada 5 min) ─► barrerRecordatorios(ahora)                          │
   1. orgs con activos=true y plantilla lista ◄───────────────────────────┘
   2. filas 'enviando' viejas (> 10 min) ⇒ 'incierto'
   3. citas agendadas próximas + envíos previos ─► planificarRecordatorios() (pura)
   4. 'omitir' ⇒ registrarOmision()   'enviar'/'reintentar' ⇒ enviarRecordatorio()
                                             │
              T1 reclamarEnvio(): INSERT envio_cita estado='enviando' (clave única)
              T2 escribirEnHilo(sin actor): SELECT booking FOR UPDATE, re-verifica,
                 sendTemplate(origin='automatico', bizOpaqueCallbackData=envioId),
                 UPDATE envio_cita estado='enviado'
              T3 si T2 lanza: clasificarFalloEnvio() ⇒ 'reintentar' | 'fallido' | 'incierto'

Citas: Cancelar/Mover + «Notificar» ─PATCH /api/bookings/{id}─► cancelBooking/rescheduleBooking
                                                     └─► avisarCambioDeCita() (mismo T1/T2/T3)
```

## 2. Esquema — migración `0046_recordatorios_cita`

| Tabla.columna (TS) | Tipo / default | Semántica |
|---|---|---|
| **`ajustes_recordatorios`** (nueva, prefijo de id `arec`) | | Una fila por organización (`uniqueIndex` en `organization_id`). Sin fila ⇒ valores por defecto. |
| `.activos` | boolean NOT NULL default `false` | Interruptor «Enviar recordatorios». |
| `.minutos` | jsonb NOT NULL default `[10080,1440,60]` | Antelaciones en minutos, sin repetidos, orden descendente. |
| `.vigentes_desde` (`vigentesDesde`) | timestamp NULL | Se pone en `ahora` cuando `activos` pasa a `true` o cuando cambia `minutos` estando activos. Solo son elegibles los envíos posteriores. |
| `.plantilla_recordatorio_id` / `_cancelacion_id` / `_reprogramacion_id` | text NULL, FK `template.id` on delete set null | Plantilla de cada tipo. |
| `.variables_recordatorio` / `_cancelacion` / `_reprogramacion` | jsonb NOT NULL default `[]` | `VariableCita[]`: el elemento `i` llena `{{i+1}}`. |
| `.nombre_respaldo` | text NOT NULL default `'paciente'` | Si el nombre del contacto no sirve. |
| `.ubicacion_por_defecto` | text NULL | Si la cita no trae `ubicacion`. |
| **`envio_cita`** (nueva, prefijo `env`) | | Registro de cada intento. Es lo único que se guarda de los recordatorios. |
| `.booking_id` | text NOT NULL, FK `booking.id` on delete cascade | |
| `.tipo` | text enum `recordatorio`, `cancelacion`, `reprogramacion` | |
| `.minutos_antes` | integer NOT NULL | Antelación; `0` en los avisos. |
| `.horario` | timestamp NOT NULL | `booking.scheduled_at` al que corresponde. Mover la cita cambia la clave. |
| `.estado` | text enum `enviando`, `enviado`, `omitido`, `fallido`, `reintentar`, `incierto` | |
| `.motivo` | text NULL | `MotivoOmision` o código de error. |
| `.message_id` | text NULL, FK `message.id` on delete set null | |
| `.actor_user_id` | text NULL, FK `user.id` on delete set null | Quién disparó un aviso. `null` en recordatorios. |
| `.intentos` | integer NOT NULL default `0` | |
| `.created_at`, `.updated_at` | timestamp NOT NULL default now | `updated_at` es el lease de `enviando`. |
| índice único `envio_cita_clave_uq` | `(organization_id, booking_id, tipo, minutos_antes, horario)` | La garantía «una vez como máximo». |
| índice `envio_cita_estado_idx` | `(organization_id, estado)` | Para barrer `enviando` viejos. |
| `booking.horario_fijado_at` (`horarioFijadoAt`) | timestamp NOT NULL default now | Cuándo recibió la cita su horario actual. Se escribe al crear y al reprogramar. **Relleno:** `= created_at`. |
| `booking.sede_id` (`sedeId`) | text NULL, FK compuesta `(organization_id, sede_id)` → `sede` (como `contact_sede_fk`) | Sede de la cita. **Relleno:** citas `session` `agendada` futuras con contacto ⇒ `contact.sede_id`. |
| `booking.sin_recordatorios` (`sinRecordatorios`) | boolean NOT NULL default `false` | El paciente los rechazó al agendar con Nea. |
| `contact.sin_recordatorios` (`sinRecordatorios`) | boolean NOT NULL default `false` | «No enviar recordatorios» del contacto. |
| `message.origin` (solo TS) | agregar `"automatico"` al enum | Columna `text`: no requiere SQL. |

Prefijos nuevos en `src/lib/db/ids.ts`: `ajustesRecordatorios: "arec"`, `envioCita: "env"`.

## 3. Contratos HTTP

| Ruta | Cambio | Respuestas |
|---|---|---|
| `GET /api/calendar/recordatorios` (nueva) | Lee `AjustesRecordatorios` + plantillas aprobadas `{id,name,language,body,variables}` + `sedesMultiples` + `negocio` (nombre de la organización, para la vista previa). Permiso `politica["negocio.configurar"] === "organizacion"`. | 200 · 403 · 404 con AGENDA apagada |
| `PUT /api/calendar/recordatorios` (nueva) | Cuerpo parcial de `AjustesRecordatorios` (sin `vigentesDesde`). | 200 con los ajustes guardados · 403 · 422 `minutos_invalidos` · `plantilla_requerida` · `plantilla_no_aprobada` · `variables_incompletas` · `variable_invalida` |
| `PATCH /api/bookings/{id}` | `cancel` y `reschedule` aceptan `notificar?: boolean`. | 200 `{ ok, label?, aviso?: ResultadoEnvio }`. Un aviso fallido NO cambia el 200. |
| `GET /api/bookings/{id}` | `booking` gana `sede: {id,nombre}\|null`, `tituloMostrado`, `recordatoriosActivos: boolean`, `envios: FilaEstadoEnvio[]` (apagados: solo lo registrado), `avisos: {cancelacion, reprogramacion}: DisponibilidadAviso`. | sin cambios |
| `GET /api/bookings` (lista) | `BookingListItem` gana `sede`, `tituloMostrado`, `sedeEnTitulo: string\|null` (la sede agregada al título) y `variasSedes: boolean` (más de una sede activa). | sin cambios |
| `POST /api/bookings` (`kind: session`) | `sedeId?: string \| null`. | 422 `invalid_body` «Sede no válida» si no es activa de la organización (`BookingError("invalid")`, mapeo existente de `src/server/agenda/http.ts`) |
| `PATCH /api/contacts/{id}` | `sinRecordatorios?: boolean`. | sin cambios |
| `POST /api/bot/bookings` | `recordatoriosAceptados?: boolean`; `false` ⇒ `booking.sin_recordatorios = true`; omitido ⇒ `false`. | sin cambios |
| `GET /api/bot/profile` | Con AGENDA: `agenda: { recordatorios: { activos: boolean, antes: string[] } }` (p. ej. `["1 semana","1 día","1 hora"]`). | sin cambios |
| `GET /api/bot/context` | `booking.next` y `booking.unresolved` ganan `sede: string \| null` y `recordatoriosEnviados: { antes: string, enviadoAt: string }[]`. | sin cambios |
| `POST /api/dev/recordatorios/barrer` (nueva, `mockGuard()`) | `{ ahora?: string ISO }` ⇒ `ResumenBarrido`. | 404 en producción |

Todo campo nuevo del contrato del cerebro es opcional y aditivo: actualizar `docs/openapi.json` y `specs/015-motor-agenda-universal/contracts/agenda.md`.

## 4. Módulos y firmas

Lógica pura compartida con la UI en `src/lib/recordatorios.ts`; servidor en `src/server/recordatorios/`; sede y título en `src/server/agenda/`.

```ts
// src/lib/recordatorios.ts — pura, sin imports de servidor
export type VariableCita = "nombre" | "fecha" | "hora" | "sede" | "ubicacion" | "negocio" | "fecha_anterior" | "hora_anterior";
export type Unidad = "minutos" | "horas" | "dias" | "semanas";
export const MINUTOS_POR_DEFECTO: readonly number[];            // [10080, 1440, 60]
export const MAX_RECORDATORIOS = 5, MIN_MINUTOS = 15, MAX_MINUTOS = 80_640;
export const ETIQUETA_VARIABLE: Record<VariableCita, string>;  // "Nombre del paciente", "Fecha", …
export function aMinutos(cantidad: number, unidad: Unidad): number;
export function deMinutos(minutos: number): { cantidad: number; unidad: Unidad }; // unidad exacta más grande
export function textoAntelacion(minutos: number): string;      // 10080→"1 semana", 2880→"2 días", 60→"1 hora", 90→"90 minutos"
export function normalizarMinutos(lista: number[]): number[];  // sin repetidos, descendente
export function validarMinutos(lista: number[]): string | null;// mensaje de error o null
export function nombreUnidad(unidad: Unidad, cantidad: number): string; // "día"/"días"
export type TipoEnvio = "recordatorio" | "cancelacion" | "reprogramacion";
export const CAMPOS_DE_TIPO: Record<TipoEnvio, { plantilla: string; variables: string }>; // campos de AjustesRecordatorios de cada tipo
export const ELIGE_PLANTILLA: string;
export type FalloDePlantilla = { code: "plantilla_no_aprobada" | "variables_incompletas" | "variable_invalida"; message: string };
export type Exigencia = { admitePendiente?: boolean }; // dejar elegida una plantilla también con Meta revisándola; sin ella, la de enviar
export function revisarPlantilla(plantilla: { name: string; status: string; body: string }, variables: VariableCita[], exigencia?: Exigencia): FalloDePlantilla | null;
export function revisarVariables(variables: VariableCita[], tipo: TipoEnvio): FalloDePlantilla | null;
export function motivoPlantillaNoLista(plantilla: { name: string; status: string; body: string } | undefined, variables: VariableCita[], tipo: TipoEnvio, exigencia?: Exigencia): string | null; // sin exigencia, el texto de `plantillaLista`; lo usan servidor y pantalla

// src/lib/recordatorios-formulario.ts — pura, lo de la pantalla de Ajustes: lista editable,
// plantillas sugeridas (§7), vista previa, `estadoDelInterruptor` (bloqueo y avisos) y
// `cuerpoDeGuardado` (qué viaja en el PUT)

// src/server/recordatorios/tipos.ts
export type { TipoEnvio };                                       // la de `src/lib/recordatorios.ts`
export type EstadoEnvio = "enviando" | "enviado" | "omitido" | "fallido" | "reintentar" | "incierto";
export type MotivoOmision = "superado" | "cita_cambio" | "cita_sin_recordatorios" | "contacto_sin_recordatorios" | "sin_conversacion" | "sin_whatsapp" | "sin_identidad" | "plantilla_no_lista";
export type MotivoDeAviso = "cita_de_prueba" | "ya_avisado" | "aviso_ya_intentado" | "error_desconocido"; // lo que contesta `avisos.ts` además de lo que anota el envío
export type ClaveEnvio = { bookingId: string; tipo: TipoEnvio; minutosAntes: number; horario: Date };
export type ResultadoEnvio = { estado: EstadoEnvio | "ya_reclamado"; envioId: string | null; messageId?: string; motivo?: string };

// src/server/recordatorios/planificar.ts — pura
export type CitaParaPlan = { id: string; scheduledAt: Date; horarioFijadoAt: Date; sinRecordatorios: boolean; contactoSinRecordatorios: boolean; canal: "whatsapp" | "instagram" | "messenger" | "tiktok"; conversationId: string | null };
export type EnvioPrevio = { bookingId: string; minutosAntes: number; horario: Date; estado: EstadoEnvio };
export type EntradaPlan = { ahora: Date; minutos: number[]; vigentesDesde: Date; citas: CitaParaPlan[]; envios: EnvioPrevio[] };
export type Decision =
  | { bookingId: string; minutosAntes: number; horario: Date; accion: "enviar" | "reintentar" }
  | { bookingId: string; minutosAntes: number; horario: Date; accion: "omitir"; motivo: MotivoOmision };
export function planificarRecordatorios(entrada: EntradaPlan): Decision[];
export function impedimentoDeCita(cita: Pick<CitaParaPlan, "sinRecordatorios" | "contactoSinRecordatorios" | "conversationId" | "canal">): MotivoOmision | null; // regla 6 de §5; la usa también estado.ts

// src/server/recordatorios/variables.ts — pura
export type DatosCita = { contactName: string; scheduledAt: Date; anteriorAt: Date | null; sedeNombre: string | null; ubicacion: string | null; negocio: string; timezone: string };
export function limpiarParametro(texto: string): string;               // sin \n ni \t, espacios colapsados, trim, ≤ 200
export function nombreParaPlantilla(nombre: string, respaldo: string): string;
export function fechaParaPlantilla(utc: Date, tz: string): string;     // "viernes 11 de diciembre"
export function horaParaPlantilla(utc: Date, tz: string): string;      // "3:00 p. m." (espacios normales)
export function valoresDePlantilla(mapeo: VariableCita[], datos: DatosCita, opciones: { nombreRespaldo: string; ubicacionPorDefecto: string | null }): string[];

// src/server/recordatorios/fallos.ts — pura
export function clasificarFalloEnvio(err: unknown): "reintentar" | "fallido" | "incierto";
export function comoQuedo<E extends { estado: EstadoEnvio; motivo: string | null }>(envio: E, estadoDelMensaje: string | null): E; // un `enviado` cuyo mensaje del hilo falló, o con motivo `meta_error`, es `fallido/meta_error`

// src/server/recordatorios/ajustes.ts
export type AjustesRecordatorios = { activos: boolean; minutos: number[]; vigentesDesde: Date | null; plantillaRecordatorioId: string | null; variablesRecordatorio: VariableCita[]; plantillaCancelacionId: string | null; variablesCancelacion: VariableCita[]; plantillaReprogramacionId: string | null; variablesReprogramacion: VariableCita[]; nombreRespaldo: string; ubicacionPorDefecto: string | null };
export class AjustesRecordatoriosError extends Error { code: "minutos_invalidos" | "plantilla_requerida" | "plantilla_no_aprobada" | "variables_incompletas" | "variable_invalida" }
export async function leerAjustesRecordatorios(organizationId: string): Promise<AjustesRecordatorios>;
export async function nombreDelNegocio(organizationId: string): Promise<string>; // el `{{negocio}}` del envío y de la vista previa
export async function guardarAjustesRecordatorios(organizationId: string, cambios: Partial<Omit<AjustesRecordatorios, "vigentesDesde">>, ahora?: Date): Promise<AjustesRecordatorios>;
export async function plantillaLista(organizationId: string, plantillaId: string | null, variables: VariableCita[], tipo: TipoEnvio): Promise<{ ok: true; template: typeof schema.template.$inferSelect } | { ok: false; motivo: string }>;

// src/server/recordatorios/envio.ts
export async function reclamarEnvio(organizationId: string, clave: ClaveEnvio, accion: "enviar" | "reintentar", actorUserId?: string | null): Promise<string | null>;
export async function registrarOmision(organizationId: string, clave: ClaveEnvio, motivo: MotivoOmision): Promise<void>;
export async function envioDeLaClave(organizationId: string, clave: ClaveEnvio): Promise<{ id: string; estado: EstadoEnvio } | null>;
export async function omitir(organizationId: string, envioId: string, motivo: MotivoOmision): Promise<ResultadoEnvio>; // cierra sin enviar una fila reclamada
export async function enviarEnvio(input: { organizationId: string; envioId: string; clave: ClaveEnvio; plantillaId: string; variables: VariableCita[]; anteriorAt: Date | null; ajustes: AjustesRecordatorios }): Promise<ResultadoEnvio>; // T2 + T3
export async function enviarRecordatorio(input: { organizationId: string; bookingId: string; minutosAntes: number; horario: Date; accion: "enviar" | "reintentar"; ajustes: AjustesRecordatorios }): Promise<ResultadoEnvio>; // T1 + enviarEnvio

// src/server/recordatorios/barrido.ts
export const LEASE_ENVIO_MS = 600_000, MAX_ENVIOS_POR_BARRIDO = 50;
export type ResumenBarrido = { organizaciones: number; enviados: number; omitidos: number; fallidos: number; inciertos: number; reintentar: number };
export async function barrerRecordatorios(ahora: Date): Promise<ResumenBarrido>;

// src/server/recordatorios/worker.ts
export const RECORDATORIOS_INTERVALO_MS = 300_000;
export function iniciarRecordatorios(): void;

// src/server/recordatorios/estado.ts
export type FilaEstadoEnvio = { tipo: TipoEnvio; minutosAntes: number; antes: string; horario: string; estado: EstadoEnvio | "pendiente" | "ya_pasado" | "no_se_enviara" | "en_pausa"; motivo: string | null; enviadoAt: string | null; actorNombre: string | null };
export type CitaParaEstado = Omit<CitaParaPlan, "id">;
export type EstadoDelBarrido = { activos: boolean; plantillaPendiente: string | null }; // plantillaPendiente = motivo de plantillaLista
export function filasDeEstado(minutos: number[], cita: CitaParaEstado, envios: { tipo: TipoEnvio; minutosAntes: number; horario: Date; estado: EstadoEnvio; motivo: string | null; updatedAt: Date; actorNombre: string | null }[], vigentesDesde: Date | null, ahora: Date, barrido: EstadoDelBarrido): FilaEstadoEnvio[]; // pura
export type EnviosDeCita = { recordatoriosActivos: boolean; envios: FilaEstadoEnvio[] }; // recordatoriosActivos = ajustes.activos
export async function enviosDeCita(organizationId: string, bookingId: string, ahora?: Date): Promise<EnviosDeCita>;
export async function recordatoriosEnviadosParaBot(organizationId: string, bookingId: string): Promise<{ antes: string; enviadoAt: string }[]>; // solo `recordatorio` + `enviado` del horario actual de la cita

// src/server/recordatorios/avisos.ts
export type DisponibilidadAviso = { disponible: boolean; motivo: string | null };
export async function disponibilidadDeAvisos(organizationId: string, bookingId: string): Promise<{ cancelacion: DisponibilidadAviso; reprogramacion: DisponibilidadAviso }>;
export async function avisarCambioDeCita(input: { organizationId: string; bookingId: string; tipo: "cancelacion" | "reprogramacion"; anteriorAt: Date | null; actorUserId: string }): Promise<ResultadoEnvio>;

// src/server/agenda/sede.ts
export async function sedesActivas(organizationId: string): Promise<{ id: string; nombre: string; predeterminada: boolean }[]>;
export async function resolverSedeDeCita(input: { organizationId: string; explicita?: string | null; conversationId?: string | null; contactId: string }): Promise<string | null>;

// src/server/agenda/titulo.ts — pura
export function tituloDeCita(input: { titulo: string | null; contactName: string | null; sedeNombre: string | null; mostrarSede: boolean }): string;

// Núcleos puros de los módulos con base de datos: se prueban en unitarias sin mocks
// de BD; el módulo carga los datos, llama al núcleo y escribe. Lo de BD lo prueba el E2E.
export function elegirSede(input: { explicita: string | null | undefined; activas: string[]; sedeDelHilo: string | null; sedeDelContacto: string | null; predeterminada: string | null }): string | null | "invalida"; // sede.ts
export function verificarCitaParaEnvio(cita: { status: string; isTest: boolean; scheduledAt: Date }, clave: ClaveEnvio): "cita_cambio" | null; // envio.ts
export function validarAjustes(a: AjustesRecordatorios, plantillas: Map<string, { name: string; status: string; body: string }>, antes: AjustesRecordatorios): AjustesRecordatoriosError | null; // ajustes.ts
export function nuevoVigentesDesde(antes: AjustesRecordatorios, despues: AjustesRecordatorios, ahora: Date): Date | null; // ajustes.ts
export function disponibilidad(input: { plantilla: { ok: true } | { ok: false; motivo: string }; canal: string; conversationId: string | null; isTest: boolean }): DisponibilidadAviso; // avisos.ts
```

Reglas de los núcleos:

- `filasDeEstado`: `minutos` es la lista que la cita espera (`enviosDeCita` pasa `[]` si no es `session`, `agendada` y real). Con los recordatorios encendidos, el detalle anticipa lo que el barrido hará con lo que aún está por salir (sin fila, o en un `reintentar` que todavía se retomaría): `impedimentoDeCita` ⇒ `no_se_enviara` con ese motivo; si no, plantilla no lista ⇒ `en_pausa` con el motivo de `plantillaLista`; si no, `pendiente` (o el `reintentar`). Apagados no se deduce ninguna fila por antelación: solo salen las de `envio_cita` (recordatorios del horario actual y avisos), y un `reintentar` ya no se retoma (`sin_reintento`) porque al encender la lista vuelve a regir desde ese momento. El detalle lo dice una sola vez: «Los recordatorios están apagados». La línea «Los recordatorios están apagados» la pone el componente solo en una cita `agendada`, real y futura.
- Rechazo tardío (ADR-003): `enviosDeCita`, `recordatoriosEnviadosParaBot` y `envioDeLaClave` unen `message` por `envio_cita.message_id`, dentro de la organización, y aplican la regla de `comoQuedo` (el cerebro, que ya pide solo enviados, quita esos): un `enviado` cuyo mensaje está `failed` se lee `fallido/meta_error` — sin `enviadoAt` en el detalle, fuera de lo que lee el cerebro y, al repetir un aviso, `aviso_ya_intentado`. La fila no se reescribe ni se reintenta.
- `elegirSede`: `explicita` no vacía ⇒ ella si está en `activas`, si no `"invalida"`. Sin explícita ⇒ la primera de `sedeDelHilo`, `sedeDelContacto` que esté en `activas`; luego `predeterminada`; luego `null`.
- `verificarCitaParaEnvio`: `cita_cambio` si `isTest`, si `scheduledAt` ≠ `clave.horario` (comparar `getTime()`), o si el estado no es el esperado: `agendada` para `recordatorio` y `reprogramacion`, `cancelada` para `cancelacion`.
- `validarAjustes(a, plantillas, antes)`: `minutos` con `validarMinutos` ⇒ `minutos_invalidos`, siempre. Una plantilla recién elegida (distinta de la guardada) que no exista en la organización ⇒ `plantilla_no_aprobada`, siempre, también al apagar. Fuera de eso, apagar (`antes.activos` y `!a.activos`) no revisa ninguna plantilla ni su mapeo: apagar nunca falla por el estado de una ni por lo que le falte. En los demás guardados, la plantilla de un tipo y su mapeo se revisan solo si el guardado cambia la elegida o el mapeo o, la de recordatorio, si enciende (`activos` de `false` a `true`). Al revisarla: la de recordatorio sin elegir y con `activos` ⇒ `plantilla_requerida`; la elegida debe existir y estar `approved` o `pending` (la que Meta aún revisa se guarda con su mapeo) ⇒ si no, `plantilla_no_aprobada`; con los recordatorios encendidos (al encender o al cambiarla estando encendidos) la de recordatorio tiene que estar `approved` ⇒ si no, `plantilla_no_aprobada` (una pendiente los dejaría en pausa sin que nadie lo decida); los avisos sí admiten `pending`; tiene que tener tantas variables como `countVariables(body)` ⇒ `variables_incompletas`; `fecha_anterior`/`hora_anterior` fuera de la plantilla de reprogramación ⇒ `variable_invalida`. Lo que el guardado no toca no se vuelve a validar (que Meta rechace después una plantilla elegida no frena otros cambios): el envío ya consulta `plantillaLista`, que solo admite `approved`.
- `nuevoVigentesDesde`: apagado ⇒ conserva el anterior; pasa de apagado a encendido ⇒ `ahora`; encendido y cambia `normalizarMinutos(minutos)` ⇒ `ahora`; si no, conserva.
- `enviarEnvio`, dentro del candado y después de `verificarCitaParaEnvio`: solo en un recordatorio, `booking.sin_recordatorios` ⇒ `omitido / cita_sin_recordatorios` y si no `contact.sin_recordatorios` ⇒ `omitido / contacto_sin_recordatorios` (los avisos no miran estas bajas); en todo envío, contacto sin teléfono ni BSUID ⇒ `omitido / sin_identidad`, sin llamar a Meta.
- `disponibilidad`, en este orden: `isTest` ⇒ «Cita del Laboratorio: no se avisa por WhatsApp»; plantilla no lista ⇒ su `motivo`; sin conversación ⇒ «La cita no tiene conversación»; canal ≠ `whatsapp` ⇒ «El paciente no está en WhatsApp»; si no, disponible.
- `avisarCambioDeCita` nunca lanza (el cambio de la cita ya está hecho). Cita del Laboratorio ⇒ `omitido / cita_de_prueba`, sin fila. Plantilla no lista al ir a mandar ⇒ fila `omitido / plantilla_no_lista`. Clave ya reclamada (doble clic, o la cita volvió a un horario del que ya hubo aviso, p. ej. A→B→A→B) ⇒ `ya_reclamado` sin segundo mensaje, con `ya_avisado` si aquel consta enviado y `aviso_ya_intentado` si no (un enviado que Meta rechazó después no consta); no se reintenta. Un tropiezo ajeno al envío ⇒ `fallido` (sin fila reclamada) o `incierto`, con `error_desconocido`.
- El detalle de la cita confirma antes de cancelar o mover (un bloqueo no: no tiene a quién avisar). La casilla se consulta al abrir el diálogo; si no se puede leer, queda deshabilitada y la acción sigue disponible. Si se pidió avisar y no salió un mensaje, el panel lo dice sin bloquear (`textoSinAviso`); `ya_reclamado` no se cuenta como fallo, e `incierto` no afirma que no se le avisó (§7). Hecho el aviso, `PATCH /api/bookings/{id}` publica otra vez `booking.updated`: quien más tenga la cita abierta no se queda en «Enviando…».
- Motivos de `plantillaLista`: sin plantilla ⇒ «Elige la plantilla en Ajustes → Agenda → Recordatorios»; no aprobada ⇒ «La plantilla «{name}» aún no está aprobada por Meta»; variables ⇒ «Faltan variables por asignar en la plantilla «{name}»».

Cambios a firmas existentes:

- `sendTemplate` (`src/server/whatsapp/templates.ts`) gana `origin?: "template" | "automatico"` (default `"template"`) y `bizOpaqueCallbackData?: string` (va como `biz_opaque_callback_data` en el payload).
- `createSessionBooking` gana `sedeId?: string | null` y `sinRecordatorios?: boolean`; escribe `sedeId` (resuelta), `sinRecordatorios` y `horarioFijadoAt: now`.
- `rescheduleBooking` escribe `horarioFijadoAt: now` junto con `scheduledAt` y devuelve además `anteriorUtc: string`.
- El título del evento (`src/server/agenda/service.ts:608`) pasa a `tituloDeCita(...)`.

## 5. Reglas del planificador

Para cada cita (`session`, `agendada`, no `is_test`, `scheduledAt > ahora`) y cada `m` de `minutos`: `envioAt = scheduledAt − m`.

1. **Elegible** ⇔ `envioAt > horarioFijadoAt` **y** `envioAt > vigentesDesde` (estrictos).
2. **Vencido** ⇔ `envioAt ≤ ahora`.
3. Sea `D` = elegibles y vencidos de la cita. Si `D` está vacío, nada.
4. Previos: una fila con la misma `(bookingId, m, horario)` cuenta como «ya tratado», salvo `reintentar`.
5. Sea `c` = el `m` más pequeño de `D` (el más cercano a la cita). Para cada `m` de `D` sin fila (o con `reintentar`) y distinto de `c` ⇒ `omitir / superado`.
6. Para `c` sin fila (o con `reintentar`), en este orden: `cita.sinRecordatorios` ⇒ `omitir / cita_sin_recordatorios`; `contactoSinRecordatorios` ⇒ `omitir / contacto_sin_recordatorios`; `conversationId === null` ⇒ `omitir / sin_conversacion`; `canal !== "whatsapp"` ⇒ `omitir / sin_whatsapp`; si no, `enviar` (o `reintentar` si había fila `reintentar`).

El planificador no decide `sin_identidad` (no mira la identidad del contacto): lo decide el envío, dentro del candado, donde un recordatorio también vuelve a mirar las dos bajas, que pudieron marcarse después de planear (§4).

## 6. Clasificación de fallos (`clasificarFalloEnvio`)

| Error | Desenlace | Por qué |
|---|---|---|
| `SendError` o `TemplateError` con `not_connected` / `reconnect_required` | `reintentar` | No llegó a Meta; se arregla reconectando. |
| `SendError("meta_error")`, `TemplateError` `invalid` / `not_found` / `meta_error`, `SendError("sandbox_violation")`, `EscrituraHiloError` | `fallido` | Meta lo rechazó (4xx) o nuestra validación lo frenó: no salió y repetir no ayuda. |
| `SendError("meta_unavailable")` (red o 5xx) y cualquier otro error | `incierto` | Pudo haber salido. Como máximo una vez: no se repite. |

Los avisos (`cancelacion`, `reprogramacion`) son de una sola vez: si les toca `reintentar`, `enviarEnvio` guarda `fallido` con el mismo motivo (el barrido no relee avisos, y quien lo disparó ve el fallo). `clasificarFalloEnvio` no cambia.

**Estados que Meta manda después** (webhook, por `biz_opaque_callback_data`, solo en la organización del número):

| Estado | Fila `incierto` o `enviando` | Fila `enviado`, `fallido`, `omitido` o `reintentar` |
|---|---|---|
| `sent`, `delivered`, `read` | `enviado` | no cambia |
| `failed` | `fallido / meta_error` | no cambia; si es un `enviado` con su mensaje en el hilo, el mensaje queda `failed` y así se lee (§4, «Rechazo tardío») |

La conciliación no mueve `updated_at`. Si el `failed` cierra la fila `enviando` como `fallido` y el envío anota `enviado` justo después (esa escritura no toca `motivo`), `comoQuedo` lee igual `fallido/meta_error` por el motivo: `enviado` + `meta_error` es fallido; `enviado` + `sin_confirmacion` sigue siendo enviado (el lease la cerró y el envío terminó). Límites aceptados: una fila conciliada a `enviado` sin mensaje enlazado no puede mostrar un fallo posterior, y un `failed` que espera el candado del envío y luego ve `enviado` (el instante del commit) se pierde.

## 7. Variables de plantilla

| Variable | Valor | Si falta |
|---|---|---|
| `nombre` | `contact.name` limpio | Vacío, solo teléfono (`/^\+?[\d\s()-]+$/`) o el provisional `NOMBRE_SIN_PERFIL` («Contacto de WhatsApp») ⇒ `nombreRespaldo` |
| `fecha` | `fechaParaPlantilla(scheduledAt, tz)` → «viernes 11 de diciembre» (`es-CO`, weekday/month `long`) | — |
| `hora` | `horaParaPlantilla(scheduledAt, tz)` → «3:00 p. m.»: hora y minutos con `hourCycle: "h23"`, y «a. m.»/«p. m.» puestos por el código (no por `Intl`, que cambia entre versiones de Node) | — |
| `sede` | nombre de `booking.sede_id` | nombre del negocio |
| `ubicacion` | `booking.ubicacion` | `ubicacionPorDefecto`, luego nombre del negocio |
| `negocio` | `organization.name` | — |
| `fecha_anterior`, `hora_anterior` | horario anterior (solo plantilla de reprogramación) | el actual |

`tz` = `getSettings(org).timezone`. Cada valor pasa por `limpiarParametro`.

**Plantillas sugeridas** (categoría `UTILITY`, idioma `es`), creadas con `createTemplate`:

- `recordatorio_cita`: «Hola {{1}}, te recordamos tu cita en {{2}} a las {{3}} del {{4}}. Si necesitas cambiarla, respóndenos por aquí.» ⇒ `["nombre","negocio","hora","fecha"]`
- `cita_cancelada`: «Hola {{1}}, tu cita de las {{2}} del {{3}} quedó cancelada. Si quieres agendar otra, escríbenos por aquí.» ⇒ `["nombre","hora","fecha"]`
- `cita_reprogramada`: «Hola {{1}}, tu cita cambió: ahora es a las {{2}} del {{3}}. Si no te sirve, respóndenos por aquí.» ⇒ `["nombre","hora","fecha"]`
- La hora va antes de la fecha en los tres: «3:00 p. m.» termina en punto, y «p. m.. Si…» se ve roto.

**Pantalla** (Ajustes → Agenda → Recordatorios): la lista de cada bloque ofrece las plantillas aprobadas y la ya elegida; «Crear plantilla sugerida» solo si no hay una con ese nombre en `es`. Al guardar solo viajan las plantillas que se tocaron, también la que Meta aún revisa: queda elegida con su mapeo, el bloque dice que no se envía hasta que la apruebe y encender sigue esperando la aprobación. Excepción: con los recordatorios encendidos, la de recordatorio pendiente no se guarda (422) y el bloque lo dice (`avisoDePendiente`). Al apagar, la lista o el bloque a medias se quedan en la pantalla, sin guardar y con su aviso. Bajo el interruptor, «En pausa: …» sale de lo guardado, que es lo que mira el barrido; lo que falta en lo que se está escribiendo se dice sin ese prefijo.

**Citas** (confirmar y notificar): «Notificar al paciente por WhatsApp» viene marcada, salvo al **cancelar** una cita cuya hora ya pasó (poner en orden citas viejas no le escribe a nadie); la casilla se puede usar igual. Al mover viene marcada siempre. Con el diálogo abierto, el panel de la cita queda inerte (`inert`) y al cerrarlo el foco vuelve a lo que lo abrió o, hecho el cambio, al botón de cerrar el panel. Lo que se dice cuando se pidió avisar y no salió:

- No salió: «La cita quedó cancelada, pero no pudimos avisarle: {motivo}» (o «movida»).
- `incierto`: «La cita quedó cancelada. No sabemos si le llegó el aviso: revisa la conversación.» (o «movida»).
- `ya_reclamado`: «La cita quedó cancelada. No le enviamos otro aviso: {motivo}. Si hace falta, escríbele desde la conversación.» (o «movida»). Al mover con `ya_avisado` se añade: «Puede que su último mensaje diga otra hora: confírmasela desde la conversación.»

## 8. Lo que no cambia

- La lógica de crear, mover y cancelar citas, salvo las columnas nuevas y el título.
- Un solo hueco por instante en toda la organización (`booking_org_active_slot_uq`).
- `cancelBooking` y `rescheduleBooking` hacen `UPDATE` de la fila: si un envío tiene la cita `FOR UPDATE`, esperan a que termine. No hace falta tocarlos para serializar.
- El código de Nea.

## 9. Salida

1. PRs por frente (ver [tasks.md](tasks.md)), cada uno con su gate y su guion.
2. Despliegue a Oral 10 con `activos = false`. Verificar la migración, la sede en Citas, los avisos de cancelación/reprogramación y Ajustes → Recordatorios sin encender.
3. Nea N1/N2 en `sramzz/nea-agent` (otro proyecto) → Oral 10 a la imagen del fork → verificación en vivo → encender recordatorios.

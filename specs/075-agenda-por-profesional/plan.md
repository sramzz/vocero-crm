# Plan 075 — Agenda por profesional

[Spec](spec.md) · [Modelo de datos](data-model.md) ·
[Contrato](contracts/agenda-profesionales.md) · [Guía rápida](quickstart.md) ·
[Tareas](tasks.md) · [Guiones E2E](e2e.md)

Rama: `075-agenda-por-profesional` (sale de `codex/coolify-deploy` y vuelve a
ella). Migración: `drizzle/0047_agenda_por_profesional.sql`.

## 1. Resumen técnico

La agenda de hoy es un motor de **un recurso**: el negocio. Esta feature le
añade un segundo motor, de **dos recursos por cita** (profesional y sala) y
duración por servicio, sin tocar el primero.

- **Qué decide cuál corre**: `modoProfesional(organizationId)` = bandera
  `PROFESIONALES` encendida **y** `calendar_settings.agendar_por_profesional`.
  Con cualquiera de las dos apagada, ningún camino de hoy cambia.
- **Dónde vive la regla**: en funciones **puras** (`motor.ts`), probadas sin
  base de datos, como `buildCandidateSlots` y `filterFreeSlots` hoy.
- **Quién cierra la carrera**: dos restricciones de exclusión en `booking`
  (data-model § 4). El servicio traduce `23P01` a `slot_taken`, igual que hoy
  traduce `23505`.
- **Qué recuerda el CRM de una oferta**: `offered_slot` gana profesional,
  servicio y sede. El cerebro reserva mandando solo la hora; el CRM sabe con
  quién era.

## 2. Constitution Check

| Principio | Cómo se cumple |
|---|---|
| I. Seguridad | Sin secretos nuevos. La cuenta «Profesional» no lee chats ni teléfonos (§ 7). |
| II. Soberanía | Cero terceros. `btree_gist` es un módulo de Postgres, no un servicio. La disponibilidad sigue sin leer calendarios externos (ADR-002). |
| III. Multi-tenancy | Toda tabla nueva con `organization_id`; llaves foráneas compuestas; toda consulta por `scoped()`. Las restricciones de exclusión incluyen `organization_id`. |
| IV. Idempotencia | La oferta se reemplaza completa; el aviso sale una vez como máximo (clave de `envio_cita`); el bloque a mano de la migración es re-ejecutable. |
| V / IX. Hecho = verificado | Motor puro con pruebas unitarias; siete guiones E2E contra Postgres real y la app ([e2e.md](e2e.md)), entre ellos la carrera; cada criterio de la spec tiene su prueba con nombre o su etiqueta ([tasks.md § Trazabilidad](tasks.md#trazabilidad)). |
| VI. Specs antes de código | Ciclo completo: este plan, modelo, contrato y tareas. |
| Módulos opcionales | Bandera `PROFESIONALES`, apagada por defecto, superficie en 404, migración aplicada igual. CI la prueba apagada y encendida. |
| Sandbox | `is_test` queda fuera de «ocupado», de las restricciones y de los avisos. |

**Complejidad que se acepta y por qué**

| Decisión | Alternativa más simple | Por qué no |
|---|---|---|
| Restricciones `EXCLUDE` con `btree_gist` | Bloquear filas (`FOR UPDATE`) y comprobar en código | La garantía dependería de que todos los caminos que escriben la respeten, hoy y mañana. El repo ya eligió «la base cierra la carrera» (índice único de la 015). |
| Bandera **e** interruptor | Solo bandera | Una clínica tarda días en cargar doctores y horarios. Sin interruptor, el motor cambiaría a medio configurar y el agente no ofrecería nada. |
| Vocabulario configurable | Textos fijos «Doctor» | El dueño lo pidió: el producto sirve a otros negocios. |

## 3. Mapa de archivos

### Nuevos

| Archivo | Qué contiene |
|---|---|
| `src/lib/agenda-profesionales.ts` | Tipos y constantes compartidos (data-model § 5). Sin imports de servidor. |
| `src/lib/vocabulario.ts` | Tipo `Vocabulario`, preajustes, esquema Zod, `enFrase()`. |
| `src/server/vocabulario.ts` | `vocabularioDelNegocio`, `guardarVocabulario` (patrón de `src/server/apariencia.ts`). |
| `src/server/agenda/profesionales/flag.ts` | Bandera `PROFESIONALES`. |
| `src/server/agenda/profesionales/modo.ts` | `modoProfesional`, `restriccionesListas`, `requisitosDelModo`. |
| `src/server/agenda/profesionales/acceso.ts` | Quién configura, quién gestiona, perfil del actor. |
| `src/server/agenda/profesionales/validacion.ts` | Esquemas Zod del catálogo y de las franjas. |
| `src/server/agenda/profesionales/especialidades.ts` · `profesionales.ts` · `salas.ts` · `servicios.ts` | Catálogo. |
| `src/server/agenda/profesionales/franjas.ts` | Horario semanal: validación pura, lectura, reemplazo. |
| `src/server/agenda/profesionales/motor.ts` | **El motor, puro.** |
| `src/server/agenda/profesionales/carga.ts` | Lee la base y arma la entrada del motor. |
| `src/server/agenda/profesionales/disponibilidad.ts` | `huecosProfesional`, `buscarHueco`. |
| `src/server/agenda/profesionales/reserva.ts` | `resolverRecursos`, `reasignarCita`, `opcionesDeReasignacion`. |
| `src/server/agenda/profesionales/habitual.ts` | Profesional habitual del contacto. |
| `src/server/agenda/profesionales/solicitudes.ts` | Cambios de horario que esperan al supervisor. |
| `src/server/agenda/profesionales/pendientes.ts` | La lista de pendientes. |
| `src/server/agenda/profesionales/contexto.ts` | Lo que el cerebro lee: agendas y servicios. |
| `src/app/api/agenda/**` | Rutas internas nuevas (contrato § 2). |
| `src/app/(app)/settings/{profesionales,salas,servicios}/page.tsx` | Pantallas de catálogo. |
| `src/app/(app)/bookings/disponibilidad/page.tsx` | «Mi disponibilidad». |
| `src/components/agenda/*.tsx` | Clientes del catálogo, editor de franjas, pendientes, resolver solicitud. |
| `src/components/bookings/recursos-grid.tsx` | Vista Día por profesional o por sala. |
| `src/components/vocabulario.tsx` | Proveedor y `useVocabulario()`. |
| `scripts/e2e-profesionales.mjs`, `-migracion.mjs`, `-cerebro.mjs`, `-gestion.mjs`, `-cuenta.mjs`, `-pantallas.mjs`, `-sin-bandera.mjs` | Guiones E2E; diseño y etiquetas en [e2e.md](e2e.md). |
| `scripts/lib/profesionales-fechas.mjs` · `scripts/lib/profesionales-e2e.mjs` · `scripts/lib/profesionales-rutas.mjs` | Fechas, arnés y datos, y la lista de rutas del rol, compartidos por los guiones. |
| `tests/e2e/us-profesionales.md` | El guion en prosa. |

### Que cambian

| Archivo | Cambio |
|---|---|
| `src/lib/db/schema.ts`, `src/lib/db/ids.ts` | data-model §§ 1–3. |
| `src/lib/env.ts`, `.env.example`, `src/server/health.ts`, `docker-compose.yml`, `docker-compose.coolify.yml` | Bandera y `features.profesionales`. Los dos compose pasan las variables por lista: sin añadirla ahí, no llega al contenedor. |
| `.github/workflows/ci.yml` | `PROFESIONALES` en la matriz. |
| `src/lib/auth/capacidades.ts`, `src/lib/auth/roles.ts`, `src/lib/equipo.ts`, `src/server/equipo/validacion.ts` | Capacidades `agenda.configurar` y `agenda.operar`; rol `profesional`; `esSoloProfesional`. |
| `src/server/agenda/settings.ts`, `src/app/api/calendar/settings/route.ts` | Tres ajustes nuevos; mínimo de `slotMinutes` baja a 5. |
| `src/server/agenda/offers.ts` | La oferta recuerda profesional, servicio y sede. |
| `src/server/agenda/service.ts` | Crear, mover, bloquear y marcar asistencia en el modo nuevo; `23P01`. |
| `src/server/agenda/acceso.ts`, `queries.ts`, `titulo.ts`, `context.ts`, `http.ts` | Lectura por perfil y por sede; campos nuevos. |
| `src/app/api/bookings/route.ts`, `src/app/api/bookings/[id]/route.ts`, `src/app/api/calendar/availability/route.ts` | Parámetros y acciones nuevas. |
| `src/app/api/bot/availability/route.ts` | Contrato del cerebro. (El contexto cambia en `src/server/agenda/context.ts`; su ruta no se toca.) |
| `docs/openapi.json`, `specs/015-motor-agenda-universal/contracts/agenda.md` | Contrato publicado. |
| `src/lib/recordatorios.ts`, `src/lib/recordatorios-formulario.ts`, `src/server/recordatorios/{ajustes,avisos,envio,variables}.ts`, `src/app/api/calendar/recordatorios/route.ts` | Cuarto tipo de aviso y variable `profesional`. |
| `src/server/events/bus.ts`, `src/server/events/visibilidad.ts`, `src/components/use-events.ts` | Evento `agenda.pendientes`; `booking.updated` visible para el profesional. |
| `src/lib/nav.ts`, `src/components/app-nav.tsx`, `src/components/app-shell.tsx`, `src/components/atajos-globales.tsx`, `src/components/settings/settings-nav.tsx`, `src/app/(app)/layout.tsx`, `src/app/(app)/settings/layout.tsx`, `src/app/page.tsx`, páginas de `inbox`, `pipeline`, `contacts`, `results` | Menú y entrada por rol; vocabulario; contador de pendientes. |
| `src/app/api/analytics/equipo/route.ts`, `src/app/api/quick-replies/route.ts`, `src/app/api/presencia/route.ts`, `src/app/api/pipeline/stages/route.ts`, `src/app/api/templates/route.ts` | 403 para el rol `profesional`. |
| `src/app/api/contacts/[id]/route.ts` | Profesional habitual. |
| `src/server/equipo/baja-miembro.ts` | Al retirar una cuenta, se desvincula de su profesional. |
| `src/server/agenda/connectors/*` | `updateMeeting` acepta `topic` (título al reasignar). |
| `src/components/bookings/*` (en especial `selector-horario.tsx`, que es quien pide y pinta las horas), `src/lib/time/calendar.ts` (`DaySlot`), `src/components/inbox/agendar-hilo.tsx`, `src/components/inbox/contact-panel.tsx` | Pantalla Citas, agendar y ficha. |
| `src/components/settings/{agenda-client,sedes-client,selector-ambito,team-client,recordatorios-*}.tsx` | Ajustes. |
| `src/app/api/settings/sedes/[id]/route.ts` (hoy solo `DELETE`), `src/server/equipo/gestion.ts`, `src/server/equipo/acceso.ts` (`listarSedes`) | Editar sede (nombre, dirección, Maps). |
| `AGENTS.md`, `README.md`, `CHANGELOG.md`, `specs/README.md`, `specs/068-…/spec.md` | Documentación. |

## 4. Bandera y modo

`src/server/agenda/profesionales/flag.ts` (copia la forma de
`src/server/agenda/flag.ts`, incluida su **propia** copia de `ON_VALUES`, que
allí es privada; de ese archivo importa solo `agendaEnabled`):

```ts
export function parseProfesionalesFlag(raw: string | undefined): boolean;   // mismos ON_VALUES
/** Exige también AGENDA: sin agenda no hay nada que agendar por profesional. */
export function profesionalesEnabled(): boolean;   // agendaEnabled() && parseProfesionalesFlag(process.env.PROFESIONALES)
export function profesionalesDisabledResponse(): Response;   // 404 sin cuerpo
```

`src/server/agenda/profesionales/modo.ts`:

```ts
/** ¿Corre el motor por profesional en esta organización? */
export async function modoProfesional(organizationId: string, settings?: CalendarSettings): Promise<boolean>;
// = profesionalesEnabled() && (settings ?? await getSettings(organizationId)).agendarPorProfesional

/** ¿Existen en la base las dos restricciones de exclusión de la migración 0047? */
export async function restriccionesListas(): Promise<boolean>;
// select count(*)::int as n from pg_constraint where conname in
//   ('booking_profesional_sin_cruce_ex','booking_sala_sin_cruce_ex')  → n === 2
// (sin ::int el controlador devuelve el texto "2")

/** Lo que falta para poder encender el interruptor. Vacío ⇒ se puede. */
export async function requisitosDelModo(organizationId: string): Promise<string[]>;
```

`requisitosDelModo` devuelve frases listas para mostrar, en este orden:

1. `"La base de datos no tiene las restricciones de la agenda por profesional. Revisa el arranque de la app."` si `!restriccionesListas()`;
2. `"Falta un profesional activo con horario."`;
3. `"Falta una sala activa."`;
4. `"Falta marcar el servicio que se agenda por defecto."`.

`upsertSettings` rechaza `agendarPorProfesional: true` con
`CalendarSettingsError(faltan.join(" "))` si la lista no está vacía. Apagarlo
siempre se permite.

Los textos de arriba usan palabras neutras a propósito: la ruta los devuelve
tal cual y la pantalla los muestra bajo el interruptor.

## 5. El motor (`motor.ts`, puro)

Sin base de datos, sin reloj, sin `process.env`. Todo entra por parámetro.

```ts
import type { WeekdayKey } from "@/lib/time/slots";
import type { WeeklyHours } from "@/server/agenda/settings";
import type { MotivoOferta, ReglaProfesional } from "@/lib/agenda-profesionales";

export type IntervaloUtc = { startUtc: string; endUtc: string };

export type ProfesionalMotor = { id: string; nombre: string; orden: number; especialidadIds: string[] };
export type FranjaMotor = {
  profesionalId: string; sedeId: string; dia: WeekdayKey;
  inicio: string; fin: string; servicioIds: string[] | null;
};
export type SalaMotor = { id: string; sedeId: string; orden: number; equipamiento: string[]; limpiezaMinutos: number };
export type ServicioMotor = {
  id: string; duracionMinutos: number;
  especialidadId: string | null; equipamientoRequerido: string | null;
};

export type EntradaMotor = {
  servicio: ServicioMotor;
  /** Solo activos. */
  profesionales: ProfesionalMotor[];
  /** Ya recortadas por la solicitud pendiente (`franjasOfrecibles`). */
  franjas: FranjaMotor[];
  /** Solo activas, con la limpieza ya resuelta (propia o la del negocio). */
  salas: SalaMotor[];
  /** Por profesional: citas, ausencias y ausencias en solicitud. */
  ocupadoProfesional: Record<string, IntervaloUtc[]>;
  /** Por sala: citas y bloqueos, con la limpieza YA sumada al final. */
  ocupadoSala: Record<string, IntervaloUtc[]>;
  /** Bloqueos generales: ocupan a todos. */
  cierres: IntervaloUtc[];
  horarioNegocio: WeeklyHours;
  timezone: string;
  pasoMinutos: number;
  /** Días en la zona del negocio, los dos incluidos. */
  desdeISO: string;
  hastaISO: string;
  /** Nada empieza antes de este instante (ahora + aviso mínimo). */
  minInicioMs: number;
  regla: ReglaProfesional;
  /** profesionalId → día ISO → citas activas ese día. */
  citasPorDia: Record<string, Record<string, number>>;
  preferidoId: string | null;
  motivoPreferido: "pedido" | "habitual" | null;
  /** true ⇒ solo se devuelven horas del preferido. */
  soloPreferido: boolean;
  sedePreferidaId: string | null;
  /** Duración a usar en vez de la del servicio (al mover una cita ya creada). */
  duracionMinutos?: number;
};

export type HuecoMotor = IntervaloUtc & {
  profesionalId: string; sedeId: string; salaId: string; motivo: MotivoOferta;
};

export function calcularHuecos(e: EntradaMotor): HuecoMotor[];
```

### Funciones auxiliares (exportadas, cada una con su prueba)

```ts
/** Quién puede atender el servicio: todos si no exige especialidad. */
export function profesionalesAptos(servicio: ServicioMotor, profesionales: ProfesionalMotor[]): ProfesionalMotor[];

/**
 * Tramos de un día en que el profesional puede atender ESE servicio:
 * cada franja de ese día de la semana que admite el servicio, recortada al
 * horario del negocio de ese día. Devuelve milisegundos UTC.
 */
export function ventanasDelDia(input: {
  diaISO: string; timezone: string; servicioId: string;
  franjas: FranjaMotor[];          // las de UN profesional
  horarioNegocio: WeeklyHours;
}): { sedeId: string; desdeMs: number; hastaMs: number }[];

/**
 * Inicios posibles dentro de un tramo: múltiplos de `pasoMinutos` contados
 * desde la medianoche local, con la cita entera dentro del tramo.
 */
export function iniciosAlineados(input: {
  desdeMs: number; hastaMs: number; medianocheMs: number;
  pasoMinutos: number; duracionMinutos: number;
}): number[];

/** ¿[desdeMs, hastaMs) no se cruza con ningún intervalo? */
export function estaLibre(intervalos: IntervaloUtc[], desdeMs: number, hastaMs: number): boolean;

/**
 * La sala que se asigna: de esa sede, con el equipamiento exigido, libre
 * durante la cita MÁS su limpieza. Gana la de menor `orden`; empate, menor id.
 */
export function elegirSala(input: {
  salas: SalaMotor[]; sedeId: string; equipamientoRequerido: string | null;
  ocupadoSala: Record<string, IntervaloUtc[]>;
  inicioMs: number; duracionMinutos: number;
}): SalaMotor | null;

/** A quién se ofrece una hora cuando varios pueden (regla M2). */
export function elegirProfesional(input: {
  candidatos: ProfesionalMotor[];   // los que pueden a esa hora, ya con sala
  totalAptos: number;               // cuántos hacen ese servicio en el negocio
  regla: ReglaProfesional;
  citasDelDia: Record<string, number>;   // profesionalId → citas ese día
  preferidoId: string | null;
  motivoPreferido: "pedido" | "habitual" | null;
}): { profesional: ProfesionalMotor; motivo: MotivoOferta };
```

### El algoritmo de `calcularHuecos`, paso a paso

1. `aptos = profesionalesAptos(servicio, profesionales)`. Si no hay, `[]`.
2. `duracion = e.duracionMinutos ?? servicio.duracionMinutos`.
3. Para cada día de `eachDateInRange(desdeISO, hastaISO)` (de
   `@/lib/time/slots`), y cada profesional apto:
   1. `ventanasDelDia(...)` con las franjas de ese profesional.
      2. Para cada tramo, `iniciosAlineados(...)`; `medianocheMs` sale de
      `zonedWallClockToUtc(diaISO, "00:00", timezone)` (devuelve
      `Date | null`: `.getTime()`, y se salta el día si es `null`).
   3. Se descarta un inicio `t` si: `t < minInicioMs`; o el profesional no
      está libre en `[t, t + duracion)` (`ocupadoProfesional`); o un cierre
      general se cruza con `[t, t + duracion)`.
   4. `elegirSala(...)` en la sede del tramo. Sin sala, se descarta.
   5. Lo que queda es un **candidato**: `{ t, profesional, sedeId, sala }`.
4. **Preferido.** Si `soloPreferido` y `preferidoId`, se quedan solo los
   candidatos de ese profesional.
5. **Sede.** Si `sedePreferidaId` y hay al menos un candidato en esa sede, se
   quedan solo los de esa sede. Si no hay ninguno, se quedan todos (regla O1).
6. **Uno por hora.** Se agrupan por `t`. En cada grupo, `elegirProfesional`:
   - si el preferido está en el grupo, gana, con `motivoPreferido`;
   - si `totalAptos === 1`, motivo `"unico"`;
   - con regla `"menos_citas"`: gana quien tenga menos citas ese día; empate,
     menor `orden`; motivo `"menos_citas"`;
   - con regla `"orden"`: gana el de menor `orden`; empate, menor `id`;
     motivo `"orden"`.
7. Salida ordenada por `startUtc`, con `endUtc = t + duracion`.

El motor no etiqueta ni pone nombres: eso lo hace `disponibilidad.ts`.

### Franjas ofrecibles (`franjas.ts`, puro)

```ts
/** null si son válidas; si no, la frase del primer problema. */
export function validarFranjas(franjas: FranjaDto[]): string | null;
// - «HH:mm» válidas y fin > inicio (isValidInterval({ start: inicio, end: fin }) de @/lib/time/slots);
// - dos franjas del mismo día no se cruzan (aunque sean de sedes distintas);
// - como mucho LIMITES_075.franjasPorProfesional.

/**
 * Lo que se puede OFRECER mientras hay una solicitud de horario pendiente:
 * solo lo que está en el horario vigente Y en el propuesto.
 * Sin solicitud, devuelve las vigentes.
 */
export function franjasOfrecibles(vigentes: FranjaDto[], propuestas: FranjaDto[] | null): FranjaDto[];
```

Intersección de dos franjas: mismo `dia` y misma `sedeId`; `inicio` = el mayor
de los dos, `fin` = el menor; se descarta si `fin <= inicio`. `servicioIds`:
si una es `null`, vale la otra; si las dos listan, la intersección (y si queda
vacía, se descarta la franja).

### Quién es el preferido (`disponibilidad.ts`)

```ts
/** Pura. */
export function resolverPreferido(input: {
  pedidoId: string | null;      // el que la persona pidió
  habitualId: string | null;    // contact.profesional_habitual_id
  aptos: string[];              // ids de profesionales activos que hacen el servicio
  cualquiera: boolean;          // la persona quiere algo antes: abre a los demás
}): { preferidoId: string | null; motivo: "pedido" | "habitual" | null; solo: boolean; pedidoNoApto: boolean };
```

| Caso | Resultado |
|---|---|
| `pedidoId` y está en `aptos` | preferido = pedido, motivo `"pedido"`, `solo: true` (aunque `cualquiera` sea true) |
| `pedidoId` y no está en `aptos` | `pedidoNoApto: true`; quien llama responde sin horas |
| sin pedido, `habitualId` en `aptos`, `cualquiera: false` | preferido = habitual, `"habitual"`, `solo: true` |
| sin pedido, `habitualId` en `aptos`, `cualquiera: true` | preferido = habitual, `"habitual"`, `solo: false` (gana los empates) |
| lo demás | sin preferido |

### Carga y fachada

```ts
// carga.ts
export async function cargarEntrada(organizationId: string, opts: {
  servicioId: string;
  fromISO: string; toISO: string;
  now: Date; settings: CalendarSettings;
  excludeBookingId?: string;
}): Promise<{
  entrada: Omit<EntradaMotor, "preferidoId" | "motivoPreferido" | "soloPreferido" | "sedePreferidaId" | "duracionMinutos">;
  nombres: { profesional: Record<string, string>; sede: Record<string, string> };
} | null>;   // null ⇒ el servicio no existe o está inactivo
```

Lecturas, todas con `scoped()`: el servicio; profesionales activos con sus
especialidades; franjas; la solicitud `pendiente` de cada profesional (si es
de `horario`, `franjasOfrecibles`; si es de `ausencia`, su rango entra en
`ocupadoProfesional`); salas activas (`limpiezaMinutos ?? settings.bufferMinutes`);
sedes activas; y las filas de `booking` con `status in ('agendada','realizada')`,
`is_test = false` y que **se solapan** con la ventana
`[fromISO − 1 día, toISO + 2 días)`: `scheduled_at < hasta` y
`scheduled_at + duración + limpieza > desde`. Se lee por solapamiento y no por
fecha de inicio porque una ausencia es una sola fila que puede durar hasta 31
días.

Reparto de cada fila de `booking`:

| La fila tiene | Va a |
|---|---|
| `profesionalId` | `ocupadoProfesional[profesionalId]`: `[inicio, inicio + duración)` |
| `salaId` | `ocupadoSala[salaId]`: `[inicio, inicio + duración + limpiezaMinutos)` |
| `kind = 'block'` y ni uno ni otro (bloqueo general) | `cierres` |
| `kind = 'session'` y ni uno ni otro (cita de antes de la feature) | nada: no retiene doctor ni consultorio (spec, «Citas anteriores a la feature») |
| `kind = 'session'` y `profesionalId` | además suma 1 en `citasPorDia[profesionalId][día]` (día con `dayIsoInTz`) |

La fila `excludeBookingId` se ignora.

```ts
// disponibilidad.ts
export type HuecoProfesional = AvailableSlot & {   // AvailableSlot = { startUtc, endUtc, label }
  profesional: { id: string; nombre: string };
  sede: { id: string; nombre: string };
  salaId: string;
  motivo: MotivoOferta;
};

export type ConsultaProfesional = {
  servicioId: string;
  profesionalId?: string | null;       // el pedido
  contactId?: string | null;           // para leer el habitual y la sede
  conversationId?: string | null;      // para la sede del hilo
  sedeId?: string | null;              // sede elegida a mano
  cualquierProfesional?: boolean;
  fromISO?: string; toISO?: string;
  excludeBookingId?: string;
  duracionMinutos?: number;
  now?: Date; settings?: CalendarSettings;
};

export async function huecosProfesional(organizationId: string, c: ConsultaProfesional): Promise<{
  huecos: HuecoProfesional[];
  preferido: { id: string; nombre: string; motivo: "pedido" | "habitual" } | null;
  /** "servicio_invalido" | "profesional_no_apto" | null. («servicio_solo_personal» lo decide la ruta del cerebro.) */
  motivoVacio: string | null;
}>;

/** El hueco exacto de un instante, o null. Recalcula ±1 día. Se llama AL CONFIRMAR. */
export async function buscarHueco(organizationId: string, whenISO: string, c: ConsultaProfesional): Promise<HuecoProfesional | null>;
```

- Ventana por defecto, igual que `computeAvailability`: de hoy a
  `hoy + settings.maxDaysAhead`.
- Sede preferida: `c.sedeId`, o la que devuelva `resolverSedeDeCita`
  (`src/server/agenda/sede.ts`) cuando hay `contactId`.
- `label` con `labelInTz(startUtc, timezone)`.

## 6. Crear, mover y reasignar

### `reserva.ts`

```ts
export type RecursosDeCita = {
  servicioId: string; profesionalId: string; salaId: string; sedeId: string;
  duracionMinutos: number; limpiezaMinutos: number;
  hueco: HuecoProfesional;
};

/**
 * Qué profesional, sala y sede tendrá la cita. Lanza `BookingError`:
 *  - "invalid" si falta el servicio, no existe o está inactivo;
 *  - "invalid" («Ese servicio lo agenda el personal») si `porAgente` y el
 *    servicio no es agendable por el agente;
 *  - "invalid" («Ese profesional no hace ese servicio.») si viene
 *    `profesionalId` y no existe, está inactivo o no hace ese servicio
 *    (→ `422 invalid_body`, contrato § 3.2);
 *  - "slot_taken" si a esa hora ya no hay profesional o sala.
 */
export async function resolverRecursos(input: {
  organizationId: string; startUtc: string;
  servicioId: string | null | undefined;
  profesionalId: string | null | undefined;
  sedeId: string | null;
  contactId: string; conversationId?: string | null;
  porAgente: boolean;
  excludeBookingId?: string; duracionMinutos?: number;
  now?: Date; settings: CalendarSettings;
}): Promise<RecursosDeCita>;

/** Pasa una cita a otro profesional o a otra sala, a la MISMA hora. */
export async function reasignarCita(input: {
  organizationId: string; bookingId: string;
  profesionalId?: string; salaId?: string;
}): Promise<{ booking: typeof schema.booking.$inferSelect; profesionalAnterior: string | null }>;
// Publica `booking.updated` al terminar y lanza `sincronizarTituloDeCita` (T61).

/** Quién y dónde puede atender esa cita a su hora (para los selectores). */
export async function opcionesDeReasignacion(organizationId: string, bookingId: string): Promise<{
  profesionales: { id: string; nombre: string }[];
  salas: { id: string; nombre: string }[];
}>;
```

`limpiezaMinutos` de la cita = la de la sala asignada (`sala.limpiezaMinutos ??
settings.bufferMinutes`), copiada al crear.

### Cambios en `service.ts`

`createSessionBooking` recibe dos campos opcionales más: `servicioId` y
`profesionalId`. El flujo de hoy no cambia de orden; se insertan tres cosas:

1. Después de `resolverSedeDeCita` y de la REGLA 1 (la oferta): si
   `await modoProfesional(organizationId, settings)`:
      - con `requireOffer` (el agente): `servicioId` y `profesionalId` salen **de
     la oferta encontrada**, no del cuerpo de la petición. Hoy `OfferedSlot`
     es `{ startUtc, label }` y los dos llamadores usan `findOffered` solo
     como sí/no: hay que ampliar `OfferedSlot`, `getOffers` y `replaceOffers`
     con `profesionalId`, `servicioId` y `sedeId`, y guardar el resultado de
     `findOffered`;
   - `recursos = await resolverRecursos({... porAgente: input.requireOffer })`,
     dentro de un `try` que convierte `slot_taken` en
     `new BookingError("slot_taken", mensaje, await refreshOffer(...))`;
   - **no** se llama a `findSlot`.
2. En el `insert`: con `recursos`, `durationMinutes: recursos.duracionMinutos`,
   `sedeId: recursos.sedeId`, y además `profesionalId`, `salaId`, `servicioId`,
   `limpiezaMinutos`.
3. En el `catch`: `isUniqueViolation(err) || isExclusionViolation(err)`.

```ts
/** 23P01 = exclusion_violation de Postgres (misma forma que isUniqueViolation). */
function isExclusionViolation(err: unknown): boolean;
```

`refreshOffer` (privada; hoy `opts` es `{ now?: Date }`) gana tres campos en
`opts`: `servicioId?: string`, `profesionalId?: string | null`,
`contactId?: string`. Con el modo encendido y
`servicioId`, calcula con `huecosProfesional` y guarda en la oferta el
profesional, el servicio y la sede de cada alternativa.

`rescheduleBooking` recibe `profesionalId?: string | null`:

- si la cita **no** tiene `profesionalId` (cita del modo de hoy): camino de hoy;
- si lo tiene: `resolverRecursos` con `servicioId` de la cita,
  `profesionalId = input.profesionalId ?? cita.profesionalId`,
  `excludeBookingId = cita.id` y `duracionMinutos = cita.durationMinutes`; el
  `update` escribe también `profesionalId`, `salaId`, `sedeId` y
  `limpiezaMinutos`; el `catch` acepta `23P01`.

`rescheduleForConversation` pasa a `rescheduleBooking` el `profesionalId` de la
oferta encontrada. En el modo nuevo, un `slot_taken` al mover lleva
alternativas (`refreshOffer`); hoy `rescheduleBooking` lo lanza sin `slots`, y
en el modo de hoy eso no cambia.

`createBlock` (hoy: `startUtc`, `durationMinutes`, `notes`) recibe además
`profesionalId?` y `salaId?` (ausencia y sala fuera de servicio) y acepta
`23P01` en su `catch`. Usa su propia conexión: no puede ir dentro de la
transacción de quien lo llama.

`markBookingStatus`: tras escribir `realizada`, llama a
`fijarHabitualAlAsistir` (no puede tumbar la acción: `.catch` con
`console.warn`). Su `catch` acepta `23P01`.

### Profesional habitual (`habitual.ts`)

```ts
/** Al marcar «Asistió»: el profesional de esa cita pasa a ser el habitual. */
export async function fijarHabitualAlAsistir(organizationId: string, bookingId: string): Promise<void>;
/** Edición manual desde la ficha; null lo quita. Valida que exista y esté activo. */
export async function cambiarHabitual(organizationId: string, contactId: string, profesionalId: string | null): Promise<"ok" | "profesional_invalido">;
```

### Baja de un profesional (C6)

`editarProfesional` con `activo: false`, en **una transacción**:

1. Cuenta sus citas por venir (`kind = 'session'`, `status = 'agendada'`,
   `is_test = false`, `scheduled_at > now()`). Si hay alguna y el cuerpo no
   trae `confirmarConCitas: true` → 409 `con_citas` con el número, sin cambiar
   nada.
2. `activo = false`.
3. `profesional_habitual_id = null` en sus contactos.
4. Su solicitud `pendiente`, si existe, pasa a `retirada` y sus pendientes se
   resuelven (tarea T62; las mismas escrituras que `retirarSolicitud`).

Las citas **no se tocan**. Lo que ya ocurre sin código adicional:

- el motor solo carga profesionales activos: no hay horas nuevas con él, y
  deja de salir en `agendas` del contexto del cerebro;
- sus citas agendadas siguen siendo citas reales: ocupan su sala y las dos
  restricciones de la base siguen valiendo;
- `perfilDelActor` exige `activo`: su cuenta deja de ver citas y de editar
  horario.

Lo que sí cambia:

- `rescheduleBooking`: si el profesional de la cita está inactivo y no llega
  `profesionalId`, pasa `null` (cualquiera apto) en lugar del suyo.
- `listarPendientes` y `contarPendientes` suman `citasDeInactivos` (§ 8).
- La lectura de la cita trae `profesional.activo`, para el filtro «Ya no
  atienden» de la pantalla Citas.
- `retirarMiembro` (`src/server/equipo/baja-miembro.ts`), en su transacción:
  `update profesional set member_id = null where member_id = <id>`. El
  profesional queda «Sin cuenta» y se puede vincular a otra. Desactivar una
  cuenta (reversible) no la desvincula.
- `cuenta_invalida` también cuando la cuenta está desactivada o retirada.

Reactivar (`activo: true`) solo comprueba el límite de activos: las franjas y
las ausencias nunca se tocaron.

Las cuentas de supervisor, operador y propietario ya se desactivan
(`cambiarEstadoMiembro`) y se retiran (`retirarMiembro`) desde Ajustes →
Equipo, con sus reglas de la 068 y la 069 (los chats vuelven a la cola; el
último propietario no se puede desactivar). Una cuenta de rol `profesional`
pasa por esas mismas dos funciones, sin cambios: no lleva chats ni sedes.

### Título de la cita (`titulo.ts`)

`tituloDeCita` y `sedeDelTitulo` reciben tres campos opcionales:
`servicioNombre`, `profesionalNombre`, `salaNombre` (todos `string | null`,
por defecto `null`).

- Base: `titulo` escrito a mano, o `«{servicio} — {contacto}»`, o
  `«Cita — {contacto}»` si no hay servicio.
- Sufijos, en este orden y cada uno solo si existe: ` · {profesional}`,
  ` · {sala}`, ` · {sede}` (la sede, con la regla de hoy).

Ejemplo: `Valoración — Marta G. · Dra. Ruiz · Consultorio 1`.

El título del **evento de calendario** hoy solo se escribe al crear la cita.
Para que cambie al reasignar, `updateMeeting` de los conectores acepta
`topic?` y `service.ts` exporta `sincronizarTituloDeCita` (tarea T61). Nunca
para una cita de prueba.

## 7. Permisos

### Capacidades nuevas (`src/lib/auth/capacidades.ts`)

| Capacidad | owner | supervisor | member | admin | profesional |
|---|---|---|---|---|---|
| `agenda.configurar` — catálogo y horarios | `organizacion` | `sedes` | — | — | — |
| `agenda.operar` — mover, reasignar y cancelar citas; resolver solicitudes | `organizacion` | `sedes` | — | — | — |

Rol nuevo: `["profesional", {}]` en `catalogo`. Política vacía: no lee tramos,
ni sedes, ni recepción.

### `acceso.ts` (del módulo nuevo)

```ts
/** El perfil de profesional vinculado a esta cuenta, si lo hay. */
export async function perfilDelActor(actor: SessionContext): Promise<{ id: string; nombre: string } | null>;

/** Sedes sobre las que el actor tiene la capacidad: "todas", una lista o []. */
export async function sedesConCapacidad(actor: SessionContext, capacidad: "agenda.configurar" | "agenda.operar"): Promise<"todas" | string[]>;
// "organizacion" → "todas"; "sedes" → (await listarSedes(actor)).map(s => s.id); si no, []

/** Catálogo general (profesionales, servicios, especialidades). */
export function puedeConfigurarCatalogo(actor: SessionContext): boolean;
// actor.politica["agenda.configurar"] !== undefined. NO `tieneCapacidad`: solo es true con "organizacion".

/** Salas: además, la sede de la sala debe estar en su ámbito. */
export async function puedeConfigurarSede(actor: SessionContext, sedeId: string): Promise<boolean>;

/**
 * Horario de un profesional: quien configura (todas sus franjas, vigentes y
 * propuestas, en sedes de su ámbito) o el propio profesional.
 */
export async function puedeEditarHorario(actor: SessionContext, profesionalId: string, sedeIds: string[]): Promise<"directo" | "propio" | "no">;

/** Mover, reasignar o cancelar esta cita sin llevar el chat. */
export async function puedeGestionarCita(actor: SessionContext, cita: { sedeId: string | null }): Promise<boolean>;
// agenda.operar "organizacion" → true; "sedes" → cita.sedeId está en sus sedes
```

### Reglas por acción

| Acción | Quién |
|---|---|
| Crear, editar, desactivar profesional, servicio, especialidad | `puedeConfigurarCatalogo` |
| Crear, editar, desactivar sala | `puedeConfigurarSede(sala.sedeId)` |
| Editar el horario de un profesional | `puedeEditarHorario` ≠ `"no"` |
| Ver la lista de profesionales, salas y servicios activos | cualquier sesión (los necesita «Agendar cita») |
| Agendar desde el chat | igual que hoy (`puedeOperarContactoCita`) |
| Mover, cancelar, reasignar una cita | `puedeGestionarCita` **o** lo de hoy (`puedeOperarCita`) |
| Marcar «Asistió / No asistió» | la regla de hoy (`puedeOperarCita`) **o** ser el profesional de la cita. `agenda.operar` no la abre. |
| Vincular una cuenta a un profesional | `equipo.editar` (propietario) |
| Bloquear una sala | `puedeConfigurarSede(sala.sedeId)` |
| Aprobar o rechazar una solicitud | `agenda.operar` y todas las citas afectadas en sus sedes |
| Retirar una solicitud | su autor, o quien puede aprobarla |
| Encender el interruptor, regla y avisos automáticos | `negocio.configurar` (como el resto de Ajustes → Agenda) |
| Editar una sede (nombre, dirección, Maps) | `sedes.crear` (propietario) |

En `src/app/api/bookings/[id]/route.ts`, la línea
`const comoPropietario = session.role === "owner" && (...)` se sustituye por
una comprobación de `puedeGestionarCita` para `cancel`, `reschedule` y
`reassign`. El propietario conserva lo que tenía, porque su `agenda.operar` es
`organizacion`. Sin permiso se responde como hoy: 403 si el actor puede leer la
cita, 404 si no.

### Lectura de citas (`src/server/agenda/acceso.ts`)

`filtroLecturaCitas` es síncrona y la usan tres consultas. Se añade una
hermana asíncrona y las tres consultas pasan a usarla:

```ts
/** El filtro de hoy, más: las citas de mis sedes (agenda.operar) y las mías (perfil). */
export async function filtroCitasDelActor(actor: SessionContext): Promise<SQL | undefined>;
```

- `filtroLecturaCitas(actor) === undefined` → `undefined` (ve todo).
- Si no: `or(base, enMisSedes, soyElProfesional)`, donde `enMisSedes` existe
  solo con `agenda.operar === "sedes"` (`inArray(booking.sedeId, misSedes)`) y
  `soyElProfesional` solo con perfil (`eq(booking.profesionalId, perfil.id)`).

`eventoVisible` (`src/server/events/visibilidad.ts`), caso `booking.updated`:
usa el mismo filtro, para que la pantalla del profesional se refresque sola.

### Auditoría del rol `profesional`

Cada sitio que hoy nombra un rol, y qué pasa con el nuevo:

| Sitio | Hoy | Con `profesional` |
|---|---|---|
| `capacidades.ts` `catalogo` | sin entrada ⇒ no puede entrar | **añadir** `["profesional", {}]` |
| `src/lib/equipo.ts` `rolesDeEquipo`, `etiquetasDeRol` | 3 roles | **añadir** `"profesional"`, etiqueta «Profesional» |
| `equipo/validacion.ts` `superRefine` | reglas de sede por rol | **añadir**: `profesional` con `sedeIds` no vacío → «Un profesional no lleva sedes: salen de su horario» |
| `selector-ambito.tsx` | radios o casillas de sede | **añadir**: sin sedes, con el texto «No atiende chats. Sus sedes salen de su horario.» |
| `trabajo/operar.ts:86,172`, `trabajo/reparto.ts:44`, `equipo/estado-miembro.ts:39` | listas `["member","supervisor"]` | **sin cambio**: no recibe chats. Se fija con una prueba. |
| `analytics/equipo.ts:63` | quien no es `member` ni `supervisor` ⇒ alcance «organizacion» | **cambiar**: la ruta `src/app/api/analytics/equipo/route.ts` responde 403 al rol `profesional` |
| `analytics/acceso.ts` | solo `owner` | sin cambio |
| `pipeline/board/route.ts:37` | `contactoVisible` | sin cambio: con política vacía no ve nada |
| `src/app/page.tsx` | a `/onboarding` o a `/inbox` | **cambiar**: `profesional` a `/bookings` (a `/settings/account` si la bandera está apagada) |
| páginas `inbox`, `pipeline`, `contacts`, `results` | sin control de rol (`pipeline` y `contacts` ni leen la sesión) | **añadir**: `profesional` → `redirect("/")` |
| `src/lib/nav.ts` `appNavGroups` | Bandeja, Pipeline, Contactos y Resultados siempre | **cambiar**: con `profesional`, solo «Mis citas» y «Mi disponibilidad» (ninguna con la bandera apagada) |
| `src/lib/nav.ts` `settingsSections` | un `member` ve «Apariencia» | **cambiar**: `[]` para `profesional` |
| `src/components/app-nav.tsx:518` | «Equipo» para todo el que no es propietario | **cambiar**: ni «Equipo» ni «Ajustes» para `profesional`; sí «Mi cuenta» |
| `src/components/app-shell.tsx` | monta `TurnoPresencia` para todos | **cambiar**: no para `profesional` |
| `src/components/settings/selector-ambito.tsx:15` `ambitoCompleto` | exige propietario o alguna sede | **cambiar**: `profesional` sin sedes es válido |
| `src/server/agenda/acceso.ts:72` `puedeOperarCita` | una cita sin contacto (bloqueo) solo la opera el `owner` | sin cambio: las ausencias y los bloqueos de sala tienen sus propias rutas y permisos |
| `src/server/analytics/equipo.ts:17` | `personal = role === "member"` | sin cambio: la ruta responde 403 antes |
| `GET /api/quick-replies`, `GET` y `PUT /api/presencia`, `GET /api/pipeline/stages`, `GET /api/templates` | solo exigen una política (la de `profesional` es `{}`, que pasa) | **añadir**: 403 para `profesional` |
| compuertas «solo `owner`» (`conversations/[id]`, `contacts/import`, `settings/team/[memberId]/estado`, `settings/whatsapp/routing`, páginas `settings/calendar` y `settings/whatsapp`, `equipo/gestion.ts`) | solo el propietario | sin cambio: ya excluyen al rol |
| `bookings/route.ts:91` (bloqueos) | solo `owner` | sin cambio para el bloqueo general |

Helper nuevo en `src/lib/auth/roles.ts`:
`export function esSoloProfesional(role: string | null | undefined): boolean { return role === "profesional"; }`.

## 8. Solicitudes de cambio y pendientes

### `solicitudes.ts`

```ts
export type CitaParaRevisar = {
  id: string; scheduledAt: Date; durationMinutes: number;
  sedeId: string | null; servicioId: string | null;
  contactoNombre: string;
};

/** Pura: las citas que la propuesta deja sin horario. */
export function citasAfectadas(input: {
  citas: CitaParaRevisar[];          // futuras, agendadas, reales, de ESE profesional
  propuesta: PropuestaCambio;
  timezone: string;
}): CitaParaRevisar[];
```

- Propuesta `horario`: una cita queda afectada si **ninguna** franja propuesta
  la contiene entera (mismo día de la semana en la zona del negocio, misma
  sede, `inicio ≤ hora de la cita` y `fin ≥ hora de fin`, y el servicio de la
  cita admitido por la franja).
- Propuesta `ausencia`: afectada si se cruza con `[desdeUtc, hastaUtc)`.

```ts
export type ResultadoPropuesta =
  | { estado: "aplicado" }
  | { estado: "pendiente"; solicitudId: string; afectadas: number }
  | { estado: "rechazado"; codigo: "franjas_invalidas" | "ya_hay_solicitud" | "sin_permiso" | "rango_invalido"; mensaje: string };

export async function proponerCambio(actor: SessionContext, profesionalId: string, propuesta: PropuestaCambio): Promise<ResultadoPropuesta>;
export async function listarSolicitud(actor: SessionContext, solicitudId: string): Promise<SolicitudDto | null>;
export async function aprobarSolicitud(actor: SessionContext, solicitudId: string): Promise<
  | { resultado: "ok" | "no_encontrada" | "sin_permiso" | "ya_resuelta" }
  | { resultado: "citas_sin_resolver"; afectadas: number }
>;
export async function rechazarSolicitud(actor: SessionContext, solicitudId: string): Promise<"ok" | "no_encontrada" | "sin_permiso" | "ya_resuelta">;
export async function retirarSolicitud(actor: SessionContext, solicitudId: string): Promise<"ok" | "no_encontrada" | "sin_permiso" | "ya_resuelta">;
```

`proponerCambio`, en orden:

1. Permiso (`puedeEditarHorario`). `"no"` → `sin_permiso`.
2. Validación (`validarFranjas`, o `hastaUtc > desdeUtc` en una ausencia).
3. Si ya hay una solicitud `pendiente` de ese profesional → `ya_hay_solicitud`.
4. `afectadas = citasAfectadas(...)`.
5. **Sin afectadas**: se aplica en una transacción (reemplazar las franjas, o
   `createBlock` con `profesionalId`). Si quien propone actúa como `"propio"`,
   se crea un pendiente `cambio_aplicado` por cada sede tocada. → `aplicado`.
6. **Con afectadas**: se inserta la solicitud `pendiente` y un pendiente
   `solicitud_cambio` por cada sede con citas afectadas. → `pendiente`. Vale
   igual para un supervisor: él mismo la resuelve en la misma pantalla.

`aprobarSolicitud` recalcula `citasAfectadas` en el momento. Si queda alguna →
`citas_sin_resolver`, con cuántas. Si no, aplica la propuesta, marca `aprobada`, resuelve
los pendientes de esa solicitud y publica `agenda.pendientes`.

Una cita afectada se resuelve con las acciones que ya existen sobre la cita
(`reschedule`, `reassign`, `cancel` de `PATCH /api/bookings/[id]`). La
solicitud no guarda decisiones: mira el estado real de las citas.

### `pendientes.ts`

`PendienteDto` y `SolicitudDto` se declaran en
`src/lib/agenda-profesionales.ts`, para que los importen las pantallas.

```ts
export type PendienteDto = {
  id: string; tipo: "solicitud_cambio" | "avisar_cliente" | "cambio_aplicado";
  sede: { id: string; nombre: string } | null;
  profesional: { id: string; nombre: string } | null;
  bookingId: string | null; solicitudId: string | null;
  conversationId: string | null;         // para «Abrir chat»; null si el actor no puede verlo
  detalle: DetallePendiente;
    /**
   * El aviso por plantilla se puede enviar: la plantilla está lista Y aún no
   * hubo un intento para esa cita, ese tipo y ese horario (solo hay uno).
   */
  avisoDisponible: boolean;
  /** Solo en `avisar_cliente`: null si `avisoDisponible`; si no, por qué no se ofrece (texto legible). */
  avisoMotivo?: string | null;
  createdAt: string;
};

export async function crearPendiente(input: { organizationId: string; tipo: PendienteDto["tipo"]; sedeId: string | null; profesionalId?: string | null; bookingId?: string | null; solicitudId?: string | null; detalle: DetallePendiente }): Promise<string>;
export async function listarPendientes(actor: SessionContext): Promise<{ pendientes: PendienteDto[]; citasSinProfesional: number; citasDeInactivos: number }>;
export async function contarPendientes(actor: SessionContext): Promise<number>;
/** "no_resoluble": un `solicitud_cambio` no se cierra a mano (la ruta responde 422). */
export async function resolverPendiente(actor: SessionContext, id: string): Promise<"ok" | "no_encontrado" | "no_resoluble">;
/** Envía el aviso por plantilla y, si sale, resuelve el pendiente. */
export async function avisarDesdePendiente(actor: SessionContext, id: string): Promise<{ estado: "enviado" | "no_enviado"; motivo: string | null }>;
```

Quién ve qué (`listarPendientes`):

| Tipo | Lo ve |
|---|---|
| `solicitud_cambio` | quien tiene `agenda.operar` sobre la sede del pendiente |
| `avisar_cliente`, `cambio_aplicado` | quien lee esa sede: `listarSedes(actor)` de `src/server/equipo/acceso.ts` la incluye |
| el número `citasSinProfesional` | quien tiene `agenda.operar` (cuenta las citas futuras agendadas, reales, `kind = 'session'`, sin `profesional_id`, con el modo encendido) |
| el número `citasDeInactivos` | quien tiene `agenda.operar` (las mismas citas, pero con un `profesional_id` cuyo profesional está inactivo; con el modo encendido o apagado) |

El rol `profesional` no ve pendientes (`listarSedes` le devuelve `[]`).

`crearPendiente` y todo lo que cambie la lista publican
`publish(organizationId, { type: "agenda.pendientes", data: {} })`. El evento
no lleva datos: cada pantalla vuelve a pedir su cuenta.

## 9. Avisos al cliente

Se reutiliza la 070 entera. Lo nuevo:

| Pieza | Cambio |
|---|---|
| `TipoEnvio` (`src/lib/recordatorios.ts`) | añade `"cambio_profesional"` |
| `CAMPOS_DE_TIPO` | `cambio_profesional: { plantilla: "plantillaCambioProfesionalId", variables: "variablesCambioProfesional" }` |
| `VariableCita`, `ETIQUETA_VARIABLE` | añade `"profesional"` → «Quién atiende» |
| `DatosCita`, `valorDe` (`variables.ts`; `valorDe` es privada: se prueba por `valoresDePlantilla`) | `profesionalNombre` y `sedeDireccion`, los dos `string \| null`; `"profesional"` → `primeroConTexto(datos.profesionalNombre, negocio)`. El objeto se arma en `enviarBajoCandado` (`envio.ts`). |
| `"ubicacion"` en `valorDe` | orden nuevo: `datos.ubicacion` → `datos.sedeDireccion` → `opciones.ubicacionPorDefecto` → `negocio` |
| `PLANTILLAS_SUGERIDAS` | `cambio_profesional: { name: "cita_cambio_profesional", body: "Hola {{1}}, tu cita sigue a las {{2}} del {{3}}. Ahora te atiende {{4}}. Si no te sirve, respóndenos por aquí.", variables: ["nombre", "hora", "fecha", "profesional"] }` |
| `disponibilidadDeAvisos` (`avisos.ts`) | devuelve también `cambio_profesional`, solo con la bandera encendida |
| `formularioDe` (`recordatorios-formulario.ts`) | tercer parámetro `conProfesionales`; sin él no hay cuarto bloque |
| `avisarCambioDeCita` | acepta el tipo nuevo; sin más cambios (la cita sigue `agendada`) |

**Cómo se decide el aviso** en `PATCH /api/bookings/[id]` (`reschedule`,
`cancel`, `reassign`). Campo nuevo `aviso: "crm" | "recepcion" | "ninguno"`;
el booleano `notificar` de hoy sigue valiendo (`true` ⇒ `"crm"`).

| `aviso` | Qué pasa |
|---|---|
| `"crm"` | `avisarCambioDeCita`. Si el resultado no es `enviado`, se crea el pendiente `avisar_cliente`. |
| `"recepcion"` | se crea el pendiente `avisar_cliente`. |
| `"ninguno"` u omitido | nada. |

`avisosAutomaticos` no cambia el servidor: la pantalla lo usa para **preelegir**
`"crm"` cuando la plantilla está lista; apagado, preelige `"recepcion"`.

Los estados reales de un aviso son `enviando`, `enviado`, `omitido`,
`fallido`, `reintentar`, `incierto` y `ya_reclamado`
(`src/server/recordatorios/tipos.ts`).

Límite conocido: la clave del envío es (cita, tipo, horario) y solo admite
**un intento**. Dos consecuencias:

- un segundo cambio de profesional de la misma cita a la misma hora no vuelve
  a enviar plantilla: responde `ya_reclamado` y queda como pendiente;
- un pendiente que nació de un intento que no salió no ofrece «Enviar aviso
  por WhatsApp» (`avisoDisponible: false`): se resuelve hablando con el
  cliente.

Un `failed` que Meta manda **después**, por webhook, no crea pendiente: el
envío ya figuraba como `enviado`. Se ve en el detalle de la cita, como hoy.

## 10. Contrato del cerebro (resumen)

El detalle está en [contracts/agenda-profesionales.md](contracts/agenda-profesionales.md).
Todo es **aditivo**: un cerebro que no sabe nada de esto sigue agendando (la
valoración, con el profesional que toque).

| Punto | Añade |
|---|---|
| `GET /api/bot/context` → `booking` | `agendas[]`, `servicios[]`, `agendaHabitual`; en `next` y `unresolved`: `agenda`, `servicio`, `lugar` |
| `GET /api/bot/availability` | parámetros `servicioId`, `agendaId`, `cualquierProfesional`; en cada hora: `agenda`, `lugar`; en `query`: `servicio`, `agendaPreferida`, `motivoVacio` |
| `POST` / `PATCH /api/bot/bookings` | petición sin cambios; la respuesta añade `agenda`, `servicio`, `lugar` |

El lado de Nea (enviar `agendaId` y `servicioId`, dejar pasar `agenda` y
`lugar`) es un proyecto aparte: [nea.md](nea.md).

## 11. Vocabulario

`src/lib/vocabulario.ts`:

```ts
export type Palabra = { uno: string; varios: string };
export type Vocabulario = { profesional: Palabra; sala: Palabra; servicio: Palabra };

export const VOCABULARIOS = {
  general: { profesional: { uno: "Profesional", varios: "Profesionales" }, sala: { uno: "Sala", varios: "Salas" }, servicio: { uno: "Servicio", varios: "Servicios" } },
  clinica: { profesional: { uno: "Doctor", varios: "Doctores" }, sala: { uno: "Consultorio", varios: "Consultorios" }, servicio: { uno: "Tipo de cita", varios: "Tipos de cita" } },
} as const satisfies Record<string, Vocabulario>;

export const VOCABULARIO_POR_DEFECTO: Vocabulario = VOCABULARIOS.general;
export const vocabularioSchema: z.ZodType<Vocabulario>;   // cada texto: trim, 1 a 30 caracteres
/** En minúscula, para dentro de una frase: «Sin doctor». */
export function enFrase(palabra: string): string;
```

Se guarda en `organization.metadata.vocabulario` (patrón exacto de
`src/server/apariencia.ts`). `src/app/(app)/layout.tsx` lo lee y lo pasa a
`AppShell`, que lo pone en un contexto de React (`src/components/vocabulario.tsx`,
`useVocabulario()`). El menú de Ajustes lo pinta un componente de cliente
(`settings-nav.tsx`), que toma las palabras de ese contexto.

**Regla de redacción** para no pelear con el género del español: nunca un
adjetivo o artículo pegado a la palabra. Sí: «Agregar doctor», «Sin doctor»,
«Doctor: Dra. Ruiz». No: «Nuevo doctor», «el doctor».

## 12. Pantallas

Los mockups que el dueño vio y aprobó (rondas del 17 y 18 de diciembre) fijan
lo siguiente. Todas usan los componentes que ya existen (`Button`, `Input`,
`Label`, `Switch`, `Card`, `<select>` nativo, `<dialog>` nativo) y los tokens
de `src/app/globals.css`.

| Mockup | Pantalla | Lo que debe verse |
|---|---|---|
| A | Citas, vista Día | Selector «Por {profesional} / Por {sala}». Una columna por recurso con su nombre y, debajo, sus especialidades (o la sede). Horas en que el profesional no atiende, sombreadas. Cada cita: paciente, servicio y sala (o profesional). |
| B | — | Es la regla M2; se verifica con pruebas, no es pantalla. |
| C, K | Horario de un profesional | Una fila por día. En cada fila, franjas: `[hora] a [hora] [sede] [Atiende: todo | solo…]`, «+ otra franja», «×». Debajo, «No atiende»: fecha, desde, hasta, motivo. Si el cambio deja citas fuera: aviso «1 cita queda fuera del nuevo horario» o «N citas quedan fuera del nuevo horario» y el botón pasa a «Enviar al supervisor» (o «Continuar» si quien edita puede aprobar). |
| D, H | Ajustes → Doctores, Consultorios, Tipos de cita | Tablas con las columnas de la spec (C1–C3). En Consultorios: equipamiento como etiquetas y limpieza «El de la agenda: 10 min» o «Propio: 5 min» (los textos de la T16). |
| E | Cuenta del doctor | «Mis citas»: lista del día con hora, paciente, servicio, sala, nota y los botones «Asistió» / «No asistió». Menú: solo «Mis citas» y «Mi disponibilidad». |
| F | Resolver solicitud | Lo que ve el doctor: «Pendiente del supervisor». Lo que ve el supervisor: título «{Doctor} pide …», una tarjeta por cita afectada con «Qué hacer con la cita» y «Cómo se avisa», vista previa del mensaje, y «Aprobar cambio» apagado hasta resolver todas. |
| G | Ficha del contacto | Selector «{Profesional} habitual». |
| I | Citas → Pendientes | Botón «Pendientes» con contador en la barra de Citas y en el menú. Lista con una fila por pendiente y sus botones. |
| J | Ajustes → Sedes | Nombre, dirección y enlace de Google Maps, editables. |

Los archivos de los mockups no viven en el repositorio; esta tabla es su
resumen vinculante.

## 13. Pruebas

| Capa | Qué prueba | Dónde |
|---|---|---|
| Unitarias puras | `motor.ts`, `franjas.ts`, `resolverPreferido`, `citasAfectadas`, `tituloDeCita`, `valorDe`, `vocabulario` | `tests/unit/profesionales-*.test.ts` |
| Unitarias con base simulada | servicio (crear, mover, `23P01`), rutas, permisos, rol | mismo prefijo; patrón de `tests/unit/agenda-sede.test.ts` y `tests/unit/bot-availability-date.test.ts` |
| Contrato | `docs/openapi.json` frente a las rutas | `tests/unit/openapi.test.ts` (ya existe; debe seguir verde) |
| E2E sin app | la migración sobre datos de antes y las dos restricciones | `scripts/e2e-profesionales-migracion.mjs` |
| E2E con Postgres real | catálogo, horario, motor, **carrera**, Laboratorio, cerebro, permisos, avisos, solicitudes, pendientes, cuenta del doctor | `scripts/e2e-profesionales.mjs`, `-cerebro.mjs`, `-gestion.mjs`, `-cuenta.mjs` |
| E2E de pantallas (Playwright) | todo lo que se ve: textos del diseño, 390 px, Esc, tiempo real | `scripts/e2e-profesionales-pantallas.mjs` |
| E2E con bandera apagada | todo en 404 y la agenda de hoy intacta | `scripts/e2e-profesionales-sin-bandera.mjs` |

Cada guion corre dos veces seguidas sobre la misma base y sale distinto de
cero si algo falla. Diseño, etiquetas y reglas: [e2e.md](e2e.md).

Las pruebas unitarias **no usan Postgres**. Por eso la carrera (M5) y las
restricciones solo se prueban en los guiones E2E. Cada prueba unitaria debe pasar
con `AGENDA` y `PROFESIONALES` apagadas **y** encendidas: simula
`@/server/agenda/flag` y `@/server/agenda/profesionales/flag`, nunca leas el
entorno real.

## 14. Riesgos

| Riesgo | Qué se hace |
|---|---|
| La base no permite `btree_gist` | La migración no falla; `requisitosDelModo` lo dice; O-tarea lo comprueba en Oral 10 antes de desplegar. |
| Una instancia sin profesionales cambia de comportamiento | Bandera apagada por defecto; el índice único de hoy sigue protegiendo las citas sin profesional; guion E2E «sin bandera». |
| El cerebro reserva con otro profesional del que dijo | La oferta guarda el profesional; el cuerpo de la reserva no puede elegirlo. |
| Fuga de datos al rol nuevo | Política vacía, auditoría de § 7, prueba unitaria por ruta y sección del guion E2E con una cuenta real. |
| Cambio de horario (DST) descuadra las horas «redondas» | Los inicios se cuentan desde la medianoche local de cada día. Colombia no cambia la hora. |
| Plantilla nueva sin aprobar el día del piloto | Sin ella, el aviso «otro doctor» va a recepción (S6). O-tarea: enviarla a Meta al empezar. |
| Tareas largas en la pantalla Citas | La vista por recurso es un componente nuevo; no se reescribe `TimeGrid`. |

## 15. Salida a Oral 10

1. Se fusiona en `codex/coolify-deploy` y se despliega con `PROFESIONALES=on`
   y el interruptor **apagado**: nada cambia para nadie.
2. Se carga el catálogo real (doctores, horarios, 2 consultorios, tipos de
   cita, dirección de la sede) y el vocabulario «Clínica».
3. Se crea y envía a Meta la plantilla `cita_cambio_profesional`.
4. El proyecto Nea entrega su parte ([nea.md](nea.md)) y Oral 10 pasa a esa
   imagen.
5. Se enciende «Agendar por doctor» y se prueba en vivo por WhatsApp.

Cada paso está en [tasks.md](tasks.md), fase 11.

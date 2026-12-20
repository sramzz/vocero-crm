# Modelo de datos 075 — Agenda por profesional

[Spec](spec.md) · [Plan](plan.md) · [Tareas](tasks.md)

Una sola migración, `drizzle/0047_agenda_por_profesional.sql`: generada con
`pnpm db:generate --name agenda_por_profesional` (sin `--name` el archivo sale
con un nombre al azar) y **editada a mano al final** (§ 4). Se aplica en todas las
instancias, con la bandera encendida o apagada (ADR-001).

Convenciones del repo que este modelo respeta:

- `organization_id` NOT NULL en toda tabla; las llaves foráneas hacia las
  tablas nuevas y hacia `sede` son **compuestas** `(organization_id, x_id)`,
  como `booking_sede_fk`. Hacia `booking`, `member`, `user` y `template` son
  simples, como en el resto del repo (`booking` no tiene índice único
  `(organization_id, id)`).
- Los ids se generan en código con `newId()` (`src/lib/db/ids.ts`); no hay
  `$defaultFn`.
- Nada se borra: doctores, consultorios y tipos de cita se **desactivan**.
  Por eso las llaves foráneas de `booking` hacia ellos no llevan `onDelete`.
- Todos los `timestamp` son sin zona y en UTC (ver cabecera de `schema.ts`).

## 1. Prefijos de id nuevos (`src/lib/db/ids.ts`)

Añadir al objeto `prefixes`, después de `envioCita: "env"`:

```ts
  // 075 — agenda por profesional
  especialidad: "esp",
  profesional: "prof",
  sala: "sala",
  servicio: "srv",
  franjaProfesional: "fr",
  solicitudCambio: "sol",
  pendienteAgenda: "pend",
```

## 2. Tablas nuevas (`src/lib/db/schema.ts`)

Van en un bloque nuevo, justo **antes** del comentario
`/** Configuración de la agenda del negocio: una fila por organización. */`
(que precede a `calendarSettings`), porque `booking` las referencia.

```ts
/* ============================================================
 * 075 — Agenda por profesional (tras las banderas AGENDA + PROFESIONALES)
 * Nombres neutros: en pantalla cada negocio elige sus palabras.
 * ============================================================ */

/** Lo que un profesional sabe hacer. Decide quién puede atender un servicio. */
export const especialidad = pgTable("especialidad", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  nombre: text("nombre").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("especialidad_org_id_uq").on(t.organizationId, t.id),
  uniqueIndex("especialidad_org_nombre_uq").on(t.organizationId, sql`lower(${t.nombre})`),
]);

/** Quien atiende. Existe sin cuenta de acceso: `memberId` es opcional. */
export const profesional = pgTable("profesional", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  /** Como se le dice al cliente: «Dra. Ruiz». */
  nombre: text("nombre").notNull(),
  /** Lugar en el orden del negocio: el menor se ofrece primero. */
  orden: integer("orden").notNull().default(0),
  activo: boolean("activo").notNull().default(true),
  /** Cuenta del equipo vinculada; null ⇒ sin cuenta. */
  memberId: text("member_id").references(() => member.id, { onDelete: "set null" }),
  /** Id en un sistema externo de gestión; hoy nadie lo escribe. */
  referenciaExterna: text("referencia_externa"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("profesional_org_id_uq").on(t.organizationId, t.id),
  uniqueIndex("profesional_org_nombre_uq").on(t.organizationId, sql`lower(${t.nombre})`),
  uniqueIndex("profesional_org_member_uq").on(t.organizationId, t.memberId)
    .where(sql`${t.memberId} is not null`),
  index("profesional_org_orden_idx").on(t.organizationId, t.orden),
]);

export const profesionalEspecialidad = pgTable("profesional_especialidad", {
  organizationId: text("organization_id").notNull(),
  profesionalId: text("profesional_id").notNull(),
  especialidadId: text("especialidad_id").notNull(),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.profesionalId, t.especialidadId] }),
  foreignKey({
    columns: [t.organizationId, t.profesionalId],
    foreignColumns: [profesional.organizationId, profesional.id],
    name: "profesional_especialidad_prof_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.especialidadId],
    foreignColumns: [especialidad.organizationId, especialidad.id],
    name: "profesional_especialidad_esp_fk",
  }).onDelete("cascade"),
]);

/** Donde se atiende. Pertenece a una sede. */
export const sala = pgTable("sala", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  sedeId: text("sede_id").notNull(),
  nombre: text("nombre").notNull(),
  /** A igualdad de condiciones se asigna la de menor orden. */
  orden: integer("orden").notNull().default(0),
  /** Etiquetas libres: «Rayos X panorámico». Se comparan normalizadas. */
  equipamiento: jsonb("equipamiento").notNull().$type<string[]>().default(sql`'[]'::jsonb`),
  /** Minutos de limpieza tras cada cita; null ⇒ el valor del negocio. */
  limpiezaMinutos: integer("limpieza_minutos"),
  activa: boolean("activa").notNull().default(true),
  referenciaExterna: text("referencia_externa"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("sala_org_id_uq").on(t.organizationId, t.id),
  uniqueIndex("sala_org_sede_nombre_uq").on(t.organizationId, t.sedeId, sql`lower(${t.nombre})`),
  foreignKey({
    columns: [t.organizationId, t.sedeId],
    foreignColumns: [sede.organizationId, sede.id],
    name: "sala_sede_fk",
  }),
  check("sala_limpieza_ck", sql`${t.limpiezaMinutos} is null or ${t.limpiezaMinutos} between 0 and 120`),
]);

/** Lo que se agenda: duración y qué exige de quien atiende y de la sala. */
export const servicio = pgTable("servicio", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  nombre: text("nombre").notNull(),
  /** Una línea para el cerebro: cuándo elegir este servicio. */
  descripcion: text("descripcion"),
  duracionMinutos: integer("duracion_minutos").notNull(),
  /** null ⇒ lo atiende cualquier profesional. */
  especialidadId: text("especialidad_id"),
  /** null ⇒ sirve cualquier sala. */
  equipamientoRequerido: text("equipamiento_requerido"),
  /** false ⇒ solo lo agenda el personal; el cerebro traspasa. */
  agendablePorAgente: boolean("agendable_por_agente").notNull().default(true),
  /** El que se agenda cuando no está claro qué necesita la persona. */
  predeterminado: boolean("predeterminado").notNull().default(false),
  activo: boolean("activo").notNull().default(true),
  orden: integer("orden").notNull().default(0),
  referenciaExterna: text("referencia_externa"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("servicio_org_id_uq").on(t.organizationId, t.id),
  uniqueIndex("servicio_org_nombre_uq").on(t.organizationId, sql`lower(${t.nombre})`),
  uniqueIndex("servicio_org_predeterminado_uq").on(t.organizationId)
    .where(sql`${t.predeterminado} and ${t.activo}`),
  foreignKey({
    columns: [t.organizationId, t.especialidadId],
    foreignColumns: [especialidad.organizationId, especialidad.id],
    name: "servicio_especialidad_fk",
  }),
  check("servicio_duracion_ck", sql`${t.duracionMinutos} between 5 and 480`),
]);

/**
 * Un bloque del horario semanal de un profesional, en una sede. Varias filas
 * por día = turno partido. Hora de PARED, como `calendar_settings.weekly_hours`.
 */
export const franjaProfesional = pgTable("franja_profesional", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  profesionalId: text("profesional_id").notNull(),
  sedeId: text("sede_id").notNull(),
  dia: text("dia", { enum: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] }).notNull(),
  /** «HH:mm». */
  inicio: text("inicio").notNull(),
  fin: text("fin").notNull(),
  /** null ⇒ todo lo que el profesional hace; si no, solo estos servicios. */
  servicioIds: jsonb("servicio_ids").$type<string[]>(),
}, (t) => [
  index("franja_profesional_org_prof_idx").on(t.organizationId, t.profesionalId),
  foreignKey({
    columns: [t.organizationId, t.profesionalId],
    foreignColumns: [profesional.organizationId, profesional.id],
    name: "franja_profesional_prof_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.sedeId],
    foreignColumns: [sede.organizationId, sede.id],
    name: "franja_profesional_sede_fk",
  }),
]);

/**
 * Un cambio de horario que deja citas fuera: espera al supervisor. Mientras
 * esté `pendiente`, las horas que suelta no se ofrecen.
 */
export const solicitudCambio = pgTable("solicitud_cambio", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  profesionalId: text("profesional_id").notNull(),
  tipo: text("tipo", { enum: ["horario", "ausencia"] }).notNull(),
  estado: text("estado", { enum: ["pendiente", "aprobada", "rechazada", "retirada"] })
    .notNull().default("pendiente"),
  /** Ver `PropuestaCambio` en `src/lib/agenda-profesionales.ts`. */
  propuesta: jsonb("propuesta").notNull(),
  autorUserId: text("autor_user_id").references(() => user.id, { onDelete: "set null" }),
  resueltaPorUserId: text("resuelta_por_user_id").references(() => user.id, { onDelete: "set null" }),
  resueltaAt: timestamp("resuelta_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("solicitud_cambio_org_id_uq").on(t.organizationId, t.id),
  /** Una sola abierta por profesional. */
  uniqueIndex("solicitud_cambio_abierta_uq").on(t.organizationId, t.profesionalId)
    .where(sql`${t.estado} = 'pendiente'`),
  foreignKey({
    columns: [t.organizationId, t.profesionalId],
    foreignColumns: [profesional.organizationId, profesional.id],
    name: "solicitud_cambio_prof_fk",
  }).onDelete("cascade"),
]);

/** Lo que el personal tiene por resolver en la agenda. */
export const pendienteAgenda = pgTable("pendiente_agenda", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  tipo: text("tipo", { enum: ["solicitud_cambio", "avisar_cliente", "cambio_aplicado"] }).notNull(),
  estado: text("estado", { enum: ["abierto", "resuelto"] }).notNull().default("abierto"),
  /** Sede a la que pertenece; null ⇒ lo ve quien alcance toda la organización. */
  sedeId: text("sede_id"),
  profesionalId: text("profesional_id"),
  bookingId: text("booking_id").references(() => booking.id, { onDelete: "cascade" }),
  solicitudId: text("solicitud_id"),
  /** Ver `DetallePendiente` en `src/lib/agenda-profesionales.ts`. */
  detalle: jsonb("detalle").notNull().default(sql`'{}'::jsonb`),
  resueltoPorUserId: text("resuelto_por_user_id").references(() => user.id, { onDelete: "set null" }),
  resueltoAt: timestamp("resuelto_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  index("pendiente_agenda_org_estado_idx").on(t.organizationId, t.estado, t.createdAt),
  index("pendiente_agenda_solicitud_idx").on(t.organizationId, t.solicitudId),
]);
```

> `pendienteAgenda` referencia `booking`, que se declara más abajo en el
> archivo. Drizzle lo admite porque la referencia es una función (`() =>
> booking.id`). Si TypeScript se queja por el orden, mueve **solo**
> `pendienteAgenda` debajo de `offeredSlot`.

## 3. Columnas nuevas en tablas existentes

### `sede`

```ts
  /** 075 — dirección para decirle al cliente dónde es. */
  direccion: text("direccion"),
  /** 075 — enlace de Google Maps. */
  mapsUrl: text("maps_url"),
```

### `contact`

```ts
    /** 075 — quien lo atendió la última vez; se ofrece primero. */
    profesionalHabitualId: text("profesional_habitual_id"),
```

Y en su lista de índices y llaves:

```ts
    foreignKey({
      columns: [t.organizationId, t.profesionalHabitualId],
      foreignColumns: [profesional.organizationId, profesional.id],
      name: "contact_profesional_habitual_fk",
    }),
```

`contact` se declara antes que `profesional` en el archivo. Si TypeScript
marca «used before its declaration», mueve el bloque 075 (§ 2, sin
`pendienteAgenda`) justo **antes de `contact`** y después de `horarioSede`.

### `calendarSettings`

```ts
    /** 075 — el motor agenda por profesional + sala + servicio. */
    agendarPorProfesional: boolean("agendar_por_profesional").notNull().default(false),
    /** 075 — a quién se ofrece cuando hay varios libres. */
    reglaProfesional: text("regla_profesional", { enum: ["orden", "menos_citas"] })
      .notNull().default("orden"),
    /** 075 — los avisos de cambio salen sin preguntar. */
    avisosAutomaticos: boolean("avisos_automaticos").notNull().default(false),
```

Con el modo encendido, dos columnas que ya existen cambian de significado en
pantalla, no en la base:

| Columna | Modo de hoy | Modo por profesional |
|---|---|---|
| `slot_minutes` | duración de la cita y paso | **paso**: cada cuánto empieza una cita |
| `buffer_minutes` | respiro entre citas | **limpieza por defecto** de una sala |

### `booking`

```ts
    /** 075 — quién atiende; null en citas del modo de hoy y en bloqueos generales. */
    profesionalId: text("profesional_id"),
    /** 075 — dónde; null igual que arriba. En un bloqueo: sala fuera de servicio. */
    salaId: text("sala_id"),
    /** 075 — qué se agenda. */
    servicioId: text("servicio_id"),
    /**
     * 075 — minutos que la sala queda ocupada después de la cita. Se COPIA al
     * crear: cambiar la limpieza de la sala no reescribe el pasado.
     */
    limpiezaMinutos: integer("limpieza_minutos").notNull().default(0),
    /** 075 — id en un sistema externo de gestión; hoy nadie lo escribe. */
    referenciaExterna: text("referencia_externa"),
```

En su lista de índices, **cambia** el índice único existente y añade el resto:

```ts
    // ANTES:
    //   .where(sql`${t.status} in ('agendada','realizada') and ${t.isTest} = false`),
    // DESPUÉS (075): la unicidad por instante solo rige para las citas SIN
    // profesional (el modo de hoy). Las que tienen profesional las protegen
    // las dos restricciones de exclusión de la migración.
    uniqueIndex("booking_org_active_slot_uq")
      .on(t.organizationId, t.scheduledAt)
      .where(
        sql`${t.status} in ('agendada','realizada') and ${t.isTest} = false and ${t.profesionalId} is null and ${t.salaId} is null`
      ),
    index("booking_org_prof_when_idx").on(t.organizationId, t.profesionalId, t.scheduledAt),
    index("booking_org_sala_when_idx").on(t.organizationId, t.salaId, t.scheduledAt),
    foreignKey({
      columns: [t.organizationId, t.profesionalId],
      foreignColumns: [profesional.organizationId, profesional.id],
      name: "booking_profesional_fk",
    }),
    foreignKey({
      columns: [t.organizationId, t.salaId],
      foreignColumns: [sala.organizationId, sala.id],
      name: "booking_sala_fk",
    }),
    foreignKey({
      columns: [t.organizationId, t.servicioId],
      foreignColumns: [servicio.organizationId, servicio.id],
      name: "booking_servicio_fk",
    }),
```

### `offeredSlot`

Sin llaves foráneas: son filas efímeras que se reemplazan en cada oferta.

```ts
    /** 075 — con quién se ofreció; null en el modo de hoy. */
    profesionalId: text("profesional_id"),
    /** 075 — para qué servicio se ofreció. */
    servicioId: text("servicio_id"),
    /** 075 — en qué sede. */
    sedeId: text("sede_id"),
```

### `ajustesRecordatorios`

```ts
    plantillaCambioProfesionalId: text("plantilla_cambio_profesional_id"),
    variablesCambioProfesional: jsonb("variables_cambio_profesional").notNull()
      .$type<VariableCita[]>().default(sql`'[]'::jsonb`),
```

Y su llave, con nombre corto (límite de 63 caracteres de Postgres), junto a
las tres que ya existen:

```ts
    foreignKey({
      columns: [t.plantillaCambioProfesionalId],
      foreignColumns: [template.id],
      name: "ajustes_recordatorios_tpl_cambio_prof_fk",
    }).onDelete("set null"),
```

### `envioCita`

Solo cambia el `enum` de TypeScript de `tipo` (la columna es `text` sin CHECK,
así que no genera SQL):

```ts
    tipo: text("tipo", { enum: ["recordatorio", "cancelacion", "reprogramacion", "cambio_profesional"] }).notNull(),
```

### Sin migración

- **Rol `profesional`**: `member.role` es `text` sin CHECK.
- **Vocabulario**: clave `vocabulario` dentro de `organization.metadata`
  (JSON), igual que `apariencia`.

## 4. Lo que se añade a mano al final de la migración

`drizzle-kit` no genera extensiones ni restricciones de exclusión. Después de
`pnpm db:generate`, pega esto **al final** de
`drizzle/0047_agenda_por_profesional.sql`, tal cual:

```sql
--> statement-breakpoint
-- 075 (a mano): dos citas activas del mismo profesional, o de la misma sala
-- con su limpieza, no pueden cruzarse. Es la mitad de la regla M5 que cierra
-- la BASE; la otra mitad es volver a calcular al confirmar.
--
-- Tolerante a propósito: si esta base no deja crear `btree_gist`, la migración
-- NO falla (una instancia sin profesionales no debe dejar de arrancar por
-- esto). En ese caso el interruptor «Agendar por profesional» no enciende:
-- `restriccionesListas()` comprueba que las dos restricciones existan.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS btree_gist;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_profesional_sin_cruce_ex') THEN
    ALTER TABLE "booking" ADD CONSTRAINT "booking_profesional_sin_cruce_ex"
      EXCLUDE USING gist (
        "organization_id" WITH =,
        "profesional_id" WITH =,
        tsrange("scheduled_at", "scheduled_at" + make_interval(mins => "duration_minutes")) WITH &&
      )
      WHERE ("profesional_id" IS NOT NULL AND "status" IN ('agendada','realizada') AND "is_test" = false);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_sala_sin_cruce_ex') THEN
    ALTER TABLE "booking" ADD CONSTRAINT "booking_sala_sin_cruce_ex"
      EXCLUDE USING gist (
        "organization_id" WITH =,
        "sala_id" WITH =,
        tsrange("scheduled_at", "scheduled_at" + make_interval(mins => "duration_minutes" + "limpieza_minutos")) WITH &&
      )
      WHERE ("sala_id" IS NOT NULL AND "status" IN ('agendada','realizada') AND "is_test" = false);
  END IF;
EXCEPTION
  WHEN insufficient_privilege OR undefined_file OR feature_not_supported THEN
    RAISE WARNING '075: no se pudieron crear las restricciones de exclusión (%). La agenda por profesional no podrá encenderse en esta base.', SQLERRM;
END $$;
```

Notas para quien revisa el SQL:

- `tsrange(a, b)` es `[a, b)`: una cita de 10:00 a 11:00 y otra de 11:00 a
  12:00 **no** se cruzan.
- El rango de la sala incluye la limpieza; el del profesional, no (regla M3).
- La violación de una restricción de exclusión es el código SQLSTATE
  **`23P01`**, no `23505`. El servicio debe traducir los dos a `slot_taken`.
- Las citas de hoy no tienen profesional ni sala: quedan fuera de las dos
  restricciones y siguen bajo el índice único `booking_org_active_slot_uq`.
- No hay relleno de datos: las columnas nuevas nacen en `null`, `false` o `0`.

## 5. Tipos compartidos (`src/lib/agenda-profesionales.ts`, archivo nuevo)

Es un archivo sin imports de servidor, para que lo usen rutas y componentes.

```ts
import type { WeekdayKey } from "@/lib/time/slots";

export const DIAS: WeekdayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const ETIQUETA_DIA: Record<WeekdayKey, string> = {
  mon: "Lunes", tue: "Martes", wed: "Miércoles", thu: "Jueves",
  fri: "Viernes", sat: "Sábado", sun: "Domingo",
};

export const LIMITES_075 = {
  duracionMinutos: { min: 5, max: 480 },
  limpiezaMinutos: { min: 0, max: 120 },
  porCatalogo: 60,
  nombre: 80,
  descripcion: 300,
  etiqueta: 40,
  etiquetasPorSala: 10,
  franjasPorProfesional: 60,
} as const;

export type ReglaProfesional = "orden" | "menos_citas";

/** Una franja tal como viaja entre pantalla y servidor. */
export type FranjaDto = {
  dia: WeekdayKey;
  inicio: string; // «HH:mm»
  fin: string;
  sedeId: string;
  servicioIds: string[] | null;
};

export type EspecialidadDto = { id: string; nombre: string };

export type ProfesionalDto = {
  id: string;
  nombre: string;
  orden: number;
  activo: boolean;
  especialidades: EspecialidadDto[];
  /** Sedes donde tiene alguna franja. */
  sedes: { id: string; nombre: string }[];
  cuenta: { memberId: string; nombre: string } | null;
  /** Hay una solicitud de cambio abierta. */
  solicitudPendiente: boolean;
};

export type SalaDto = {
  id: string;
  sedeId: string;
  sedeNombre: string;
  nombre: string;
  orden: number;
  equipamiento: string[];
  /** null ⇒ usa el valor del negocio. */
  limpiezaMinutos: number | null;
  activa: boolean;
};

export type ServicioDto = {
  id: string;
  nombre: string;
  descripcion: string | null;
  duracionMinutos: number;
  especialidad: EspecialidadDto | null;
  equipamientoRequerido: string | null;
  agendablePorAgente: boolean;
  predeterminado: boolean;
  activo: boolean;
  orden: number;
};

export type PropuestaCambio =
  | { tipo: "horario"; franjas: FranjaDto[] }
  | { tipo: "ausencia"; desdeUtc: string; hastaUtc: string; motivo: string | null };

export type TipoAvisoCambio = "cancelacion" | "reprogramacion" | "cambio_profesional";

export type DetallePendiente =
  | { tipo: "solicitud_cambio"; resumen: string; afectadas: number }
  | { tipo: "avisar_cliente"; aviso: TipoAvisoCambio; resumen: string; anteriorUtc: string | null }
  | { tipo: "cambio_aplicado"; resumen: string };

/** Por qué se ofrece ese profesional a esa hora (regla M2). */
export type MotivoOferta = "pedido" | "habitual" | "unico" | "orden" | "menos_citas";

// `SolicitudDto` (contrato § 2.7) y `PendienteDto` (plan § 8) también viven
// en este archivo: los añaden las tareas T21 y T20.

/** Normaliza una etiqueta de equipamiento para compararla. */
export function claveEquipamiento(texto: string): string {
  return texto.trim().replace(/\s+/g, " ").toLocaleLowerCase("es");
}
```

## 6. Estados y transiciones

**Solicitud de cambio**

```
(se propone un cambio)
      ├─ no afecta citas ──► se aplica ya; no se crea solicitud; pendiente «cambio_aplicado» (solo si lo hizo el propio profesional)
   └─ afecta citas ─────► pendiente ──┬─ aprobar (0 afectadas) ──► aprobada (se aplica)
                                      ├─ rechazar ───────────────► rechazada
                                      └─ retirar (el autor) ─────► retirada
```

Solo `pendiente` cambia de estado. Aprobar con citas todavía afectadas
responde 409 `citas_sin_resolver`.

**Pendiente**: `abierto → resuelto`. Los de tipo `solicitud_cambio` se
resuelven solos cuando la solicitud deja de estar `pendiente`.

## 7. Qué cuenta como «ocupado»

| Recurso | Ocupado por | Rango |
|---|---|---|
| Profesional | sus citas y ausencias con `status in ('agendada','realizada')` y `is_test = false` | `[inicio, inicio + duración)`. Una ausencia puede durar hasta 31 días en una sola fila. |
| Profesional | su solicitud de **ausencia** pendiente | `[desdeUtc, hastaUtc)` |
| Sala | sus citas y bloqueos, mismas condiciones | `[inicio, inicio + duración + limpieza)` |
| Todos | los bloqueos generales (`kind = 'block'` sin profesional ni sala) | `[inicio, inicio + duración)` |

Una **ausencia** es una fila de `booking` con `kind = 'block'` y
`profesional_id`. Una **sala fuera de servicio** es un `block` con `sala_id`.

# 078 — Modelo de datos

[Spec](spec.md) · [Plan](plan.md) ·
[Contrato](contracts/disponibilidad-por-fecha.md) · [Tareas](tasks.md)

Migración: **`drizzle/0049_disponibilidad_por_fecha.sql`**. El número está
acordado con las otras specs de la tanda (la 079 usa la 0050): no uses otro.
La última aplicada hoy es `0048_banco_de_imagenes.sql`.

Reglas de siempre (constitución III y IV):

- toda tabla nueva lleva `organization_id` NOT NULL con
  `ON DELETE CASCADE` a `organization`, y toda consulta pasa por `scoped()`
  (`src/lib/db/tenant.ts`);
- los índices únicos `(organization_id, id)` van **antes** de las claves
  foráneas compuestas que los usan: `drizzle-kit` los genera al revés y
  Postgres rechaza la clave (ver la cabecera de
  `drizzle/0048_banco_de_imagenes.sql`). Después de `pnpm db:generate` hay que
  reordenar a mano;
- la migración se aplica siempre, con la bandera `PROFESIONALES` encendida o
  apagada.

## 1. Prefijos de id nuevos (`src/lib/db/ids.ts`)

Añade al final del objeto, tras el bloque `// 076 — banco de imágenes`:

```ts
  // 078 — disponibilidad por fecha
  franjaFecha: "ff",
  serieFecha: "sf",
  festivo: "fes",
```

Comprobado el 29 de diciembre de 2026: ninguno de los tres prefijos existe
(`grep -n '"ff"\|"sf"\|"fes"' src/lib/db/ids.ts` no imprime nada).

## 2. Tablas nuevas (`src/lib/db/schema.ts`)

Van después de `franjaProfesional` y antes de `solicitudCambio`. Fechas y
horas son **texto de pared**, igual que `franja_profesional.inicio` y que
`calendar_settings.weekly_hours`: `fecha` es «YYYY-MM-DD» y las horas
«HH:mm». En el esquema no hay columnas `date`: se sigue esa costumbre.

### `serie_fecha`

La regla de una repetición semanal, o el grupo de varios días guardados
juntos. Sus días son filas de `franja_fecha` (clase `atiende`) o bloqueos de
`booking` (clase `no_atiende`). **No se borra**: una serie sin días por venir
es una fila sin uso.

```ts
export const serieFecha = pgTable("serie_fecha", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  profesionalId: text("profesional_id").notNull(),
  clase: text("clase", { enum: ["atiende", "no_atiende"] }).notNull(),
  /** true = «Cada semana»; false = grupo de días sueltos guardados juntos. */
  repite: boolean("repite").notNull().default(false),
  /** Con `repite`: los días de la semana de la regla. Si no, []. */
  dias: jsonb("dias").$type<WeekdayKey[]>().notNull().default([]),
  /** «YYYY-MM-DD». Con `repite`, la regla; si no, el primer y el último día del grupo. */
  desde: text("desde").notNull(),
  hasta: text("hasta").notNull(),
  omitirFestivos: boolean("omitir_festivos").notNull().default(true),
  autorUserId: text("autor_user_id").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("serie_fecha_org_id_uq").on(t.organizationId, t.id),
  index("serie_fecha_org_prof_idx").on(t.organizationId, t.profesionalId),
  foreignKey({
    columns: [t.organizationId, t.profesionalId],
    foreignColumns: [profesional.organizationId, profesional.id],
    name: "serie_fecha_prof_fk",
  }).onDelete("cascade"),
  check("serie_fecha_rango_ck", sql`${t.desde} ~ '^\\d{4}-\\d{2}-\\d{2}$' and ${t.hasta} ~ '^\\d{4}-\\d{2}-\\d{2}$' and ${t.hasta} >= ${t.desde}`),
]);
```

`WeekdayKey` **no** está importado en `schema.ts` (comprobado:
`grep -n "WeekdayKey" src/lib/db/schema.ts` no imprime nada; `franja_profesional`
escribe sus días a mano). Añade arriba, junto al otro `import type` y **con
ruta relativa** (`drizzle-kit` corre fuera de Next y no entiende `@/`; un
`import type` se borra al compilar, así que no carga nada):

```ts
import type { WeekdayKey } from "../time/slots";
```

Los demás nombres que usan estas tablas (`boolean`, `check`, `foreignKey`,
`index`, `jsonb`, `uniqueIndex`, `sql`) ya están importados.

### `franja_fecha`

Una franja de horas de un doctor en **un día concreto**. Varias filas el
mismo día = turno partido.

```ts
export const franjaFecha = pgTable("franja_fecha", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  profesionalId: text("profesional_id").notNull(),
  sedeId: text("sede_id").notNull(),
  /** «YYYY-MM-DD», día de pared en la zona de la agenda. */
  fecha: text("fecha").notNull(),
  /** «HH:mm». */
  inicio: text("inicio").notNull(),
  fin: text("fin").notNull(),
  /** null ⇒ «Cualquier consultorio libre». Con valor: fijo y RESERVADO. */
  salaId: text("sala_id"),
  /** La serie o el grupo con que se guardó; null = día suelto o separado de su serie. */
  serieId: text("serie_id"),
  autorUserId: text("autor_user_id").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("franja_fecha_org_id_uq").on(t.organizationId, t.id),
  /** El doble envío del mismo guardado no duplica. */
  uniqueIndex("franja_fecha_inicio_uq").on(t.organizationId, t.profesionalId, t.fecha, t.inicio),
  /** La carga del motor: todas las fechas de una ventana. */
  index("franja_fecha_org_fecha_idx").on(t.organizationId, t.fecha),
  index("franja_fecha_org_serie_idx").on(t.organizationId, t.serieId),
  foreignKey({
    columns: [t.organizationId, t.profesionalId],
    foreignColumns: [profesional.organizationId, profesional.id],
    name: "franja_fecha_prof_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.sedeId],
    foreignColumns: [sede.organizationId, sede.id],
    name: "franja_fecha_sede_fk",
  }),
  foreignKey({
    columns: [t.organizationId, t.salaId],
    foreignColumns: [sala.organizationId, sala.id],
    name: "franja_fecha_sala_fk",
  }),
  foreignKey({
    columns: [t.organizationId, t.serieId],
    foreignColumns: [serieFecha.organizationId, serieFecha.id],
    name: "franja_fecha_serie_fk",
  }),
  check("franja_fecha_formato_ck", sql`${t.fecha} ~ '^\\d{4}-\\d{2}-\\d{2}$' and ${t.inicio} ~ '^\\d{2}:\\d{2}$' and ${t.fin} ~ '^\\d{2}:\\d{2}$' and ${t.fin} > ${t.inicio}`),
]);
```

Notas:

- Las claves a `sede` y a `sala` no llevan `onDelete`, igual que
  `franja_profesional_sede_fk` y `booking_sala_fk`: una sede o un consultorio
  no se borran, se retiran o se desactivan. Un consultorio **inactivo** se
  trata al leer (K6): ver [plan § 5](plan.md#carga-y-fachada).
- No hay columna de tipos de cita (`servicio_ids`): una fecha suelta atiende
  todo lo que el doctor hace (spec, «Decidido por Claude»).
- **Sin restricción de exclusión.** Que dos fechas del mismo doctor no se
  crucen, y que dos doctores no reserven el mismo consultorio a la vez, lo
  valida el servidor dentro del turno de la agenda
  ([plan § 6](plan.md#6-guardar-fechas-fechasts)). `franja_fecha_inicio_uq` solo
  frena el duplicado exacto.

### `festivo`

```ts
export const festivo = pgTable("festivo", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  /** «YYYY-MM-DD». */
  fecha: text("fecha").notNull(),
  nombre: text("nombre").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("festivo_org_fecha_uq").on(t.organizationId, t.fecha),
  check("festivo_fecha_ck", sql`${t.fecha} ~ '^\\d{4}-\\d{2}-\\d{2}$'`),
]);
```

## 3. Columnas e índices que cambian en tablas existentes

### `booking`

Una columna, para enlazar las ausencias de una serie o de un grupo:

```ts
    /** 078 — La serie o el grupo de «No atiende» con que se creó este bloqueo. */
    serieFechaId: text("serie_fecha_id"),
```

y su clave, junto a `booking_servicio_fk`:

```ts
    foreignKey({
      columns: [t.organizationId, t.serieFechaId],
      foreignColumns: [serieFecha.organizationId, serieFecha.id],
      name: "booking_serie_fecha_fk",
    }),
```

Solo la usan los bloqueos con doctor (`kind = 'block'`, `profesional_id` con
valor). Es nula en todo lo demás y en todas las filas de hoy.

### `solicitud_cambio`

- `tipo` admite un valor más: `"fechas"`. La columna es `text` sin `CHECK`
  (comprobado en `drizzle/0047_agenda_por_profesional.sql`: las únicas
  `CHECK` son `sala_limpieza_ck` y `servicio_duracion_ck`), así que el cambio
  es solo del `enum` de TypeScript:
  `tipo: text("tipo", { enum: ["horario", "ausencia", "fechas"] }).notNull()`.
  **En el mismo commit** cambia `SolicitudDto.tipo` en
  `src/lib/agenda-profesionales.ts` a `"horario" | "ausencia" | "fechas"`:
  `solicitudes.ts` tipa con él la fila que lee de esta tabla y, sin eso,
  `pnpm typecheck` falla (comprobado con `tsc`).
- El índice de «una sola abierta por profesional» deja fuera las de fechas
  (spec Y4):

```ts
  /** Una sola abierta de horario semanal o de ausencia por profesional. Las de fechas, varias. */
  uniqueIndex("solicitud_cambio_abierta_uq").on(t.organizationId, t.profesionalId)
    .where(sql`${t.estado} = 'pendiente' and ${t.tipo} in ('horario', 'ausencia')`),
```

### `calendar_settings`

**Sin migración.** `max_days_ahead` es un entero sin `CHECK`; el tope vive en
`LIMITS.maxDaysAhead` de `src/server/agenda/settings.ts` (hoy
`{ min: 1, max: 60 }`).

## 4. La migración `0049`

1. Edita `schema.ts` e `ids.ts` como arriba.
2. `pnpm db:generate` → crea `drizzle/0049_<nombre al azar>.sql`. Renómbrala a
   `0049_disponibilidad_por_fecha.sql` y cambia el `tag` de su entrada en
   `drizzle/meta/_journal.json` por `0049_disponibilidad_por_fecha` (el
   archivo de `drizzle/meta/0049_snapshot.json` no se renombra).
3. Abre el SQL. `drizzle-kit` lo genera así (comprobado el 29 de diciembre
   con este mismo esquema, sobre una copia del repositorio): las tres
   `CREATE TABLE` (en orden alfabético), `DROP INDEX "solicitud_cambio_abierta_uq"`,
   el `ALTER TABLE "booking" ADD COLUMN`, **las claves foráneas**, y solo
   después los índices. `franja_fecha_serie_fk` queda antes del índice único
   que necesita (`serie_fecha_org_id_uq`) y Postgres la rechaza. Déjalo en
   este orden, con esta cabecera:

```sql
-- 078: los índices únicos (org_id, id) van ANTES de las claves foráneas compuestas que los usan.
-- drizzle-kit los genera al revés y Postgres rechaza la clave («no unique constraint matching given keys»).
-- Si regeneras esta migración, repite este orden.
```

   1. `CREATE TABLE "serie_fecha"`, `CREATE TABLE "franja_fecha"`,
      `CREATE TABLE "festivo"`;
   2. `ALTER TABLE "booking" ADD COLUMN "serie_fecha_id" text;`
   3. los dos `CREATE UNIQUE INDEX … ("organization_id","id")`
      (`serie_fecha_org_id_uq` —el que usan `franja_fecha_serie_fk` y
      `booking_serie_fecha_fk`— y `franja_fecha_org_id_uq`) y
      `festivo_org_fecha_uq`;
   4. las claves foráneas (`… ADD CONSTRAINT …`);
   5. el resto de índices;
   6. el índice de solicitudes, que `drizzle-kit` genera como
      `DROP INDEX "solicitud_cambio_abierta_uq";` (arriba, tras las tablas) y
      `CREATE UNIQUE INDEX …` (al final). Junta las dos líneas aquí y añade
      **a mano** `IF EXISTS`:

```sql
DROP INDEX IF EXISTS "solicitud_cambio_abierta_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "solicitud_cambio_abierta_uq" ON "solicitud_cambio" USING btree ("organization_id","profesional_id") WHERE "solicitud_cambio"."estado" = 'pendiente' and "solicitud_cambio"."tipo" in ('horario', 'ausencia');
```

4. **A mano solo tres cosas**: el nombre del archivo y su `tag`, el orden de
   las sentencias y el `IF EXISTS`. Cada sentencia conserva su
   `--> statement-breakpoint` al final (la última, no). No hay extensiones ni
   restricciones de exclusión nuevas. No se rellena ningún dato: las tablas
   nacen vacías y `booking.serie_fecha_id` nace nula. Al terminar,
   `pnpm db:generate` otra vez imprime `No schema changes, nothing to migrate`
   y no crea nada (no se conecta a ninguna base).
5. La migración no depende de `btree_gist`: una base donde la 0047 no pudo
   crear la extensión aplica la 0049 igual.

**Comprobación** (la hace la tarea Q03, sobre una base recién creada):

```sql
select table_name from information_schema.tables
 where table_name in ('serie_fecha','franja_fecha','festivo') order by 1;
-- → festivo, franja_fecha, serie_fecha
select count(*) from information_schema.columns
 where table_name in ('serie_fecha','franja_fecha','festivo')
   and column_name = 'organization_id' and is_nullable = 'NO';
-- → 3
select indexdef from pg_indexes where indexname = 'solicitud_cambio_abierta_uq';
-- → contiene: tipo = ANY (ARRAY['horario'::text, 'ausencia'::text])
```

## 5. Tipos compartidos

### `src/lib/disponibilidad-fechas.ts` (archivo nuevo, puro: lo usan el servidor y el navegador)

```ts
import type { WeekdayKey } from "@/lib/time/slots";

export const LIMITES_078 = {
  rangosPorDia: 6,
  diasPorGuardado: 320,
  diasHaciaAdelante: 365,
  diasDeVista: 190,
  festivos: 100,
  nombreFestivo: 80,
  motivo: 200,
} as const;

export type FranjaFechaDto = {
  id: string;
  profesionalId: string;
  sedeId: string;
  fecha: string;          // «YYYY-MM-DD»
  inicio: string;         // «HH:mm»
  fin: string;
  salaId: string | null;  // null = cualquiera libre
  serieId: string | null;
};
export type FranjaFechaNueva = Omit<FranjaFechaDto, "id" | "profesionalId">;

export type SerieFechaDto = {
  id: string;
  clase: "atiende" | "no_atiende";
  repite: boolean;
  dias: WeekdayKey[];
  desde: string;
  hasta: string;
  omitirFestivos: boolean;
};

export type AusenciaDto = {
  id: string;             // id del bloqueo (`booking`)
  desdeUtc: string;
  hastaUtc: string;
  motivo: string | null;
  serieId: string | null;
};
export type AusenciaNueva = Omit<AusenciaDto, "id">;

export type FestivoDto = { fecha: string; nombre: string };

/** Lo que un guardado hace, ya expandido y validado. Es lo que se aplica y lo que guarda una solicitud. */
export type OperacionFechas = {
  quitar: string[];            // ids de `franja_fecha`
  poner: FranjaFechaNueva[];
  quitarAusencias: string[];   // ids de bloqueos del profesional
  ausencias: AusenciaNueva[];
  series: SerieFechaDto[];     // series nuevas, con el id ya generado
};

export type CodigoOmision =
  | "pasado" | "hoy" | "lejos" | "cerrado" | "fuera_de_horario"
  | "cruza_semanal" | "cruza_fecha" | "no_atiende" | "ya_no_atiende"
  | "festivo" | "en_pendientes" | "sin_consultorio" | "limite";

export type DiaEvaluado = {
  fecha: string;
  estado: "ok" | "omitido";
  motivo: CodigoOmision | null;
  /** La frase lista para mostrar: «ya atiende 09:00–13:00 cada semana». */
  detalle: string | null;
  /** Con consultorio fijo pedido: si ese día quedó con él o pasó a cualquiera libre. */
  sala: "fija" | "cualquiera" | null;
};
```

### `src/lib/agenda-profesionales.ts` (cambia)

```ts
export type PropuestaCambio =
  | { tipo: "horario"; franjas: FranjaDto[] }
  | { tipo: "ausencia"; desdeUtc: string; hastaUtc: string; motivo: string | null }
  /** 078 — `dias`: los días que la operación toca (candado de Y4 y resumen). */
  | { tipo: "fechas"; operacion: OperacionFechas; dias: string[] };

export type SolicitudDto = { /* … */ tipo: "horario" | "ausencia" | "fechas"; /* … */ };

export type RecursosCalendario = {
  /* … lo de hoy … */
  /** 078 — Las fechas sueltas del rango pedido, de los profesionales visibles. */
  fechas: { profesionalId: string; sedeId: string; fecha: string; inicio: string; fin: string; salaId: string | null }[];
};
```

`ProfesionalDto.sedes` pasa de «sedes donde tiene alguna franja» a «sedes
donde tiene alguna franja **o alguna fecha suelta por venir**»
([plan § 8](plan.md#8-lo-que-solo-conocía-el-horario-semanal)).

## 6. Estados y transiciones

- **Fecha suelta**: existe o no existe. Editarla es quitar la fila y poner
  otra, en la misma operación.
- **Serie**: `repite = true` (regla semanal) o `false` (grupo). «Solo este
  día» pone `serie_id = null` en la fila nueva de ese día: el día sale de la
  serie. «Toda la serie» quita las filas de la serie con `fecha > hoy` y pone
  las nuevas con el mismo `serie_id`.
- **Ausencia**: el bloqueo de la 075 (`agendada` → `cancelada` al quitarla).
- **Solicitud de fechas**: `pendiente` → `aprobada` | `rechazada` |
  `retirada`, como las de la 075.

## 7. Qué cuenta como «ocupado» y como «reservado»

| Cosa | Ocupa al doctor | Ocupa el consultorio | Reserva el consultorio |
|---|---|---|---|
| Cita activa (075) | sí | sí, con su limpieza | no |
| Ausencia del doctor (075 y U1) | sí | no | no |
| Bloqueo del consultorio (075) | no | sí | no |
| Fecha con consultorio fijo | no | no | **sí**, para todos menos su doctor, de `inicio` a `fin` |
| Fecha con «cualquiera libre» | no | no | no |
| Fecha con consultorio fijo **inactivo** | no | no | no (se lee como «cualquiera libre») |
| Fecha quitada por una solicitud pendiente | no se ofrece | no | sí, hasta que se apruebe |
| Cita `is_test` | no | no | no |

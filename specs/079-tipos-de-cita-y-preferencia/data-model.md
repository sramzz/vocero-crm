# 079 — Modelo de datos

[Spec](spec.md) · [Plan](plan.md) · [Contrato](contracts/tipos-de-cita.md) ·
[Tareas](tasks.md)

Una migración, la **0050** (`drizzle/0050_tipos_de_cita_y_preferencia.sql`).
La 0049 es de la [078](../078-disponibilidad-por-fecha/spec.md), que se
construye antes. Todo es **aditivo**: una tabla nueva y columnas nuevas con
valor por defecto o nulas. No se borra, no se renombra y no se cambia el tipo
de nada. No hay id nuevo con prefijo (`src/lib/db/ids.ts` no cambia): la tabla
nueva es un enlace con llave compuesta.

Todo se escribe en `src/lib/db/schema.ts`, junto a las tablas de la 075
(búscalas con `grep -n "profesional_especialidad\|export const servicio" src/lib/db/schema.ts`).

## 1. Tabla nueva: `profesional_servicio_excluido`

Una fila = «este doctor **no** atiende este tipo de cita», aunque tenga su
especialidad (o aunque el tipo no pida ninguna). Sin fila, lo atiende.

| Columna | Tipo | Notas |
|---|---|---|
| `organization_id` | `text NOT NULL` | Constitución III. |
| `profesional_id` | `text NOT NULL` | |
| `servicio_id` | `text NOT NULL` | |
| `created_at` | `timestamp NOT NULL DEFAULT now()` | |

- Llave primaria: (`organization_id`, `profesional_id`, `servicio_id`).
- `profesional_servicio_excluido_prof_fk`: (`organization_id`,
  `profesional_id`) → `profesional` (`organization_id`, `id`), `ON DELETE CASCADE`.
- `profesional_servicio_excluido_srv_fk`: (`organization_id`, `servicio_id`)
  → `servicio` (`organization_id`, `id`), `ON DELETE CASCADE`. El índice
  único `servicio_org_id_uq` que la llave necesita ya existe.
- Índice `profesional_servicio_excluido_srv_idx` en (`organization_id`,
  `servicio_id`): el motor lee por tipo de cita.

Las llaves compuestas hacen imposible enlazar un doctor de una organización
con un tipo de otra, igual que `profesional_especialidad`.

```ts
/** 079 — Lo que un profesional NO atiende, aunque su especialidad lo traiga. */
export const profesionalServicioExcluido = pgTable("profesional_servicio_excluido", {
  organizationId: text("organization_id").notNull(),
  profesionalId: text("profesional_id").notNull(),
  servicioId: text("servicio_id").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.profesionalId, t.servicioId] }),
  foreignKey({
    columns: [t.organizationId, t.profesionalId],
    foreignColumns: [profesional.organizationId, profesional.id],
    name: "profesional_servicio_excluido_prof_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.servicioId],
    foreignColumns: [servicio.organizationId, servicio.id],
    name: "profesional_servicio_excluido_srv_fk",
  }).onDelete("cascade"),
  index("profesional_servicio_excluido_srv_idx").on(t.organizationId, t.servicioId),
]);
```

Va **después** de `servicio` en el archivo (la llave lo nombra).

## 2. Columnas nuevas

### 2.1 `profesional_especialidad` (el enlace doctor ↔ especialidad)

| Columna | Tipo | Notas |
|---|---|---|
| `orden` | `integer NOT NULL DEFAULT 0` | Lugar del doctor **en esa especialidad**. Menor = se ofrece primero. `CHECK (orden >= 0)` → `profesional_especialidad_orden_ck`. |
| `peso` | `integer NOT NULL DEFAULT 1` | Su parte en «Repartir por porcentaje». `CHECK (peso between 0 and 100)` → `profesional_especialidad_peso_ck`. |

```ts
  /** 079 — Lugar en ESTA especialidad: el menor se ofrece primero. */
  orden: integer("orden").notNull().default(0),
  /** 079 — Su parte en el reparto por porcentaje (0 = solo si nadie más puede). */
  peso: integer("peso").notNull().default(1),
```

y, en la lista de restricciones de la tabla:

```ts
  check("profesional_especialidad_orden_ck", sql`${t.orden} >= 0`),
  check("profesional_especialidad_peso_ck", sql`${t.peso} between 0 and 100`),
```

`profesional.orden` **no se toca**: sigue siendo el orden general (columnas de
Citas, tipos sin especialidad).

### 2.2 `servicio` (el tipo de cita)

| Columna | Tipo | Notas |
|---|---|---|
| `precio_centavos` | `bigint` (nulo) | Centavos enteros en la moneda del negocio. Nulo = sin precio (no es cero). `CHECK (precio_centavos is null or precio_centavos between 0 and 100000000000)` → `servicio_precio_ck`. |
| `sesiones` | `integer` (nulo) | Informativo. `CHECK (sesiones is null or sesiones between 1 and 99)` → `servicio_sesiones_ck`. |
| `sala_ids` | `jsonb` (nulo) | `string[] \| null`. Nulo = cualquier consultorio. Misma forma que `franja_profesional.servicio_ids`: sin llave foránea; un id que ya no es un consultorio activo no coincide con ninguno. Nunca se guarda `[]` (se normaliza a nulo). |
| `oculto_al_agente` | `boolean NOT NULL DEFAULT false` | El cerebro no lo recibe. |

Restricción `servicio_oculto_ck`:
`CHECK (not (oculto_al_agente and (agendable_por_agente or predeterminado)))`.
Un tipo oculto no lo agenda el agente y no puede ser el de por defecto. La
base lo garantiza aunque una ruta futura olvide la regla.

```ts
  /** 079 — Solo para el personal. Centavos enteros; null = sin precio. Nunca viaja al cerebro. */
  precioCentavos: bigint("precio_centavos", { mode: "number" }),
  /** 079 — Informativo: cuántas sesiones lleva. No agenda varias citas. */
  sesiones: integer("sesiones"),
  /** 079 — Salas donde se puede hacer. null ⇒ cualquiera (además del equipamiento). */
  salaIds: jsonb("sala_ids").$type<string[] | null>(),
  /** 079 — true ⇒ el cerebro no lo recibe ni lo puede agendar. */
  ocultoAlAgente: boolean("oculto_al_agente").notNull().default(false),
```

```ts
  check("servicio_precio_ck", sql`${t.precioCentavos} is null or ${t.precioCentavos} between 0 and 100000000000`),
  check("servicio_sesiones_ck", sql`${t.sesiones} is null or ${t.sesiones} between 1 and 99`),
  check("servicio_oculto_ck", sql`not (${t.ocultoAlAgente} and (${t.agendablePorAgente} or ${t.predeterminado}))`),
```

**Por qué `bigint` y no `integer`** (como `lead.amount_cents`): un entero de
32 bits llega a 21.474.836,47. En pesos colombianos un tratamiento de
25.000.000,00 son 2.500.000.000 centavos y no cabe. Con `mode: "number"`
Drizzle devuelve un `number`; el tope del `CHECK` (1.000.000.000,00) queda
muy por debajo de `Number.MAX_SAFE_INTEGER`. `bigint` hay que importarlo de
`drizzle-orm/pg-core` en `schema.ts` (hoy no se usa:
`grep -n "bigint" src/lib/db/schema.ts` → nada).

La **moneda** no se guarda en el tipo de cita: es la del negocio
(`Branding.currency`, `src/lib/branding.ts`). Si el negocio cambia de moneda,
los precios no se convierten; es un dato que el propietario revisa.

### 2.3 `calendar_settings.regla_profesional`

La columna es `text` **sin `CHECK`** (se creó así en
`drizzle/0047_agenda_por_profesional.sql`:
`ADD COLUMN "regla_profesional" text DEFAULT 'orden' NOT NULL`). Los valores
nuevos `azar` y `reparto` **no necesitan SQL**: solo cambia la lista del tipo
en `schema.ts` (`enum: ["orden", "menos_citas", "azar", "reparto"]`), que
`drizzle-kit` no convierte en migración.

Compruébalo: después de generar la migración (§ 3, paso 2), el archivo no
debe nombrar `regla_profesional`.

## 3. La migración 0050

1. Edita `src/lib/db/schema.ts` (§ 1 y § 2).
2. `node --env-file=.env.e2e-079 node_modules/drizzle-kit/bin.cjs generate --name tipos_de_cita_y_preferencia`
   (no necesita la base; `pnpm db:generate` leería `.env`, que una copia de
   trabajo no tiene) → crea `drizzle/0050_tipos_de_cita_y_preferencia.sql`,
   su `snapshot` y la entrada del `_journal.json`. Si el número no es 0050,
   la 078 todavía no está en la rama: **para** y avisa (ver
   [plan § 9](plan.md#9-convivencia-con-las-otras-specs)). Las llaves
   foráneas nuevas apuntan a índices únicos que **ya existen**
   (`profesional_org_id_uq`, `servicio_org_id_uq`), así que aquí no hace
   falta reordenar nada a mano, como sí pasó en la 0047.
3. Lo generado debe ser, en cualquier orden y con el formato de Drizzle
   (`--> statement-breakpoint` entre sentencias):

   ```sql
   CREATE TABLE "profesional_servicio_excluido" (
     "organization_id" text NOT NULL,
     "profesional_id" text NOT NULL,
     "servicio_id" text NOT NULL,
     "created_at" timestamp DEFAULT now() NOT NULL,
     CONSTRAINT "profesional_servicio_excluido_organization_id_profesional_id_servicio_id_pk"
       PRIMARY KEY("organization_id","profesional_id","servicio_id")
   );
   ALTER TABLE "profesional_especialidad" ADD COLUMN "orden" integer DEFAULT 0 NOT NULL;
   ALTER TABLE "profesional_especialidad" ADD COLUMN "peso" integer DEFAULT 1 NOT NULL;
   ALTER TABLE "servicio" ADD COLUMN "precio_centavos" bigint;
   ALTER TABLE "servicio" ADD COLUMN "sesiones" integer;
   ALTER TABLE "servicio" ADD COLUMN "sala_ids" jsonb;
   ALTER TABLE "servicio" ADD COLUMN "oculto_al_agente" boolean DEFAULT false NOT NULL;
   ALTER TABLE "profesional_servicio_excluido" ADD CONSTRAINT "profesional_servicio_excluido_prof_fk" FOREIGN KEY ("organization_id","profesional_id") REFERENCES "public"."profesional"("organization_id","id") ON DELETE cascade ON UPDATE no action;
   ALTER TABLE "profesional_servicio_excluido" ADD CONSTRAINT "profesional_servicio_excluido_srv_fk" FOREIGN KEY ("organization_id","servicio_id") REFERENCES "public"."servicio"("organization_id","id") ON DELETE cascade ON UPDATE no action;
   CREATE INDEX "profesional_servicio_excluido_srv_idx" ON "profesional_servicio_excluido" USING btree ("organization_id","servicio_id");
   ALTER TABLE "profesional_especialidad" ADD CONSTRAINT "profesional_especialidad_orden_ck" CHECK ("profesional_especialidad"."orden" >= 0);
   ALTER TABLE "profesional_especialidad" ADD CONSTRAINT "profesional_especialidad_peso_ck" CHECK ("profesional_especialidad"."peso" between 0 and 100);
   ALTER TABLE "servicio" ADD CONSTRAINT "servicio_precio_ck" CHECK (…);
   ALTER TABLE "servicio" ADD CONSTRAINT "servicio_sesiones_ck" CHECK (…);
   ALTER TABLE "servicio" ADD CONSTRAINT "servicio_oculto_ck" CHECK (…);
   ```

   El nombre exacto de la llave primaria y el texto de los `CHECK` los pone
   Drizzle: no los corrijas a mano. Lo que **no** puede aparecer: `DROP`,
   `ALTER COLUMN`, `RENAME`, `regla_profesional`, ni otra tabla.

## 4. Lo que se añade a mano al final de la migración

Una sola sentencia, después de la última generada (con su
`--> statement-breakpoint` delante, como el bloque `DO $$ … $$` del final de
`drizzle/0047_agenda_por_profesional.sql`):

```sql
-- 079: cada doctor empieza, en cada una de sus especialidades, en el mismo
-- lugar que tenía en el orden general. Así migrar no cambia a quién se ofrece
-- primero. Se puede volver a correr: solo toca enlaces que nadie ordenó.
UPDATE "profesional_especialidad" pe
SET "orden" = p."orden"
FROM "profesional" p
WHERE p."organization_id" = pe."organization_id"
  AND p."id" = pe."profesional_id"
  AND pe."orden" = 0
  AND p."orden" <> 0;
```

- Empareja por `organization_id` **y** `id`: nunca cruza organizaciones.
- `pe.orden = 0` quiere decir «nadie lo ordenó»: guardar el orden de una
  especialidad escribe 1, 2, 3… y un enlace nuevo entra con `max + 1`
  ([contrato § 2.3](contracts/tipos-de-cita.md#23-put-apiagendaespecialidadesidorden)).
- La migración **no** escribe en `servicio.especialidad_id`, ni en
  `calendar_settings`, ni crea exclusiones (AN3).

Las migraciones se aplican al arrancar el contenedor, una vez. El guion de
migración ([e2e.md § 4.3](e2e.md#43-scriptse2e-tipos-de-cita-migracionmjs))
la corre dos veces y comprueba que la segunda no cambia nada.

## 5. Prueba de que migrar no cambia a quién se ofrece cada tipo

Sea **T** un tipo de cita activo y **D** los doctores activos, justo después
de la migración y antes de que nadie toque nada.

| Decisión del motor | Antes (075) | Después (079) | Por qué es igual |
|---|---|---|---|
| **Quién puede** (`profesionalesAptos`) | Todos si `T.especialidad_id` es nulo; si no, los que tienen esa especialidad. | Lo mismo, menos los que tengan fila en `profesional_servicio_excluido` para T. | La tabla nace vacía: no se quita a nadie. |
| **En qué orden** (`elegirProfesional`, regla `orden`; y los desempates de `menos_citas`) | Por `profesional.orden`, luego `id`. | Si T tiene especialidad: por `profesional_especialidad.orden` de ese enlace, luego `id`. Si no: por `profesional.orden`, luego `id`. | § 4 deja cada enlace con el `orden` de su doctor. Todo doctor apto para un T con especialidad tiene ese enlace. Mismos pares (orden, id) ⇒ mismo orden total. |
| **Qué regla** | `calendar_settings.regla_profesional`. | La misma columna, sin tocar. | La migración no la escribe. Las reglas nuevas solo corren si alguien las elige. |
| **En qué consultorio** (`elegirSala`) | De la sede, con el equipamiento, libre. | Lo mismo y, si `sala_ids` no es nulo, que esté en la lista. | `sala_ids` nace nulo: el filtro no quita ninguno. |
| **Qué ve el cerebro** (`catalogoParaCerebro`) | Los tipos activos. | Los activos con `oculto_al_agente = false`. | La columna nace en `false` para todos. |
| **Doctor anterior** | El habitual guardado, si atiende T. | El habitual guardado, si atiende T; si no hay, el de la última cita no cancelada que atienda T. | **Esto sí cambia**, y es lo que pide PF2: es código, no datos. Quien tenía habitual ve lo mismo. |

Lo único que cambia sin que nadie configure nada es la última fila. Se
anuncia en el `CHANGELOG.md`.

El guion de migración lo comprueba con datos: carga una organización «de
antes» (doctores con `orden` distintos y con empate, especialidades, tipos con
y sin especialidad, un doctor inactivo), guarda la lista de pares
(tipo, doctor) aptos **en orden**, migra, y la vuelve a calcular con la tabla
de exclusiones y el orden del enlace. Las dos listas deben ser iguales
([e2e.md § 4.3](e2e.md#43-scriptse2e-tipos-de-cita-migracionmjs)).

## 6. Lo que no cambia

- `booking`: ninguna columna nueva. La cita ya guarda `servicio_id`,
  `profesional_id` y `sala_id`.
- `contact.profesional_habitual_id`: se sigue escribiendo solo al marcar
  «Asistió» o a mano. El respaldo de PF2 se **calcula** al consultar; no se
  guarda.
- `franja_profesional.servicio_ids`: misma forma. Un id de un tipo que el
  doctor ya no atiende no ofrece nada (el motor filtra primero por «quién
  puede») y el editor lo quita al cargar.
- `sala.equipamiento` y `servicio.equipamiento_requerido`: como están.

## 7. Datos de Oral 10 después de desplegar

Nada se mueve solo. La tarea de operación **O02** ([tasks.md](tasks.md))
enlaza los 10 tipos con sus especialidades, con la lista que dé la clínica, y
revisa el orden por especialidad. Hasta entonces Oral 10 ve sus 10 tipos bajo
«Sin especialidad», con el aviso, y agenda igual que hoy.

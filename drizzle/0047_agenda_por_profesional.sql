CREATE TABLE "especialidad" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"nombre" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "franja_profesional" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"profesional_id" text NOT NULL,
	"sede_id" text NOT NULL,
	"dia" text NOT NULL,
	"inicio" text NOT NULL,
	"fin" text NOT NULL,
	"servicio_ids" jsonb
);
--> statement-breakpoint
CREATE TABLE "pendiente_agenda" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"tipo" text NOT NULL,
	"estado" text DEFAULT 'abierto' NOT NULL,
	"sede_id" text,
	"profesional_id" text,
	"booking_id" text,
	"solicitud_id" text,
	"detalle" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"resuelto_por_user_id" text,
	"resuelto_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profesional" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"nombre" text NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"member_id" text,
	"referencia_externa" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profesional_especialidad" (
	"organization_id" text NOT NULL,
	"profesional_id" text NOT NULL,
	"especialidad_id" text NOT NULL,
	CONSTRAINT "profesional_especialidad_organization_id_profesional_id_especialidad_id_pk" PRIMARY KEY("organization_id","profesional_id","especialidad_id")
);
--> statement-breakpoint
CREATE TABLE "sala" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"sede_id" text NOT NULL,
	"nombre" text NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	"equipamiento" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"limpieza_minutos" integer,
	"activa" boolean DEFAULT true NOT NULL,
	"referencia_externa" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "sala_limpieza_ck" CHECK ("sala"."limpieza_minutos" is null or "sala"."limpieza_minutos" between 0 and 120)
);
--> statement-breakpoint
CREATE TABLE "servicio" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"nombre" text NOT NULL,
	"descripcion" text,
	"duracion_minutos" integer NOT NULL,
	"especialidad_id" text,
	"equipamiento_requerido" text,
	"agendable_por_agente" boolean DEFAULT true NOT NULL,
	"predeterminado" boolean DEFAULT false NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	"referencia_externa" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "servicio_duracion_ck" CHECK ("servicio"."duracion_minutos" between 5 and 480)
);
--> statement-breakpoint
CREATE TABLE "solicitud_cambio" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"profesional_id" text NOT NULL,
	"tipo" text NOT NULL,
	"estado" text DEFAULT 'pendiente' NOT NULL,
	"propuesta" jsonb NOT NULL,
	"autor_user_id" text,
	"resuelta_por_user_id" text,
	"resuelta_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- 075 (a mano): estos cuatro índices únicos van ANTES de las llaves foráneas
-- compuestas que los referencian; drizzle-kit los generó después y la
-- migración fallaba con 42830 (no hay restricción única para la llave).
CREATE UNIQUE INDEX "especialidad_org_id_uq" ON "especialidad" USING btree ("organization_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "profesional_org_id_uq" ON "profesional" USING btree ("organization_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "sala_org_id_uq" ON "sala" USING btree ("organization_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "servicio_org_id_uq" ON "servicio" USING btree ("organization_id","id");--> statement-breakpoint
DROP INDEX "booking_org_active_slot_uq";--> statement-breakpoint
ALTER TABLE "ajustes_recordatorios" ADD COLUMN "plantilla_cambio_profesional_id" text;--> statement-breakpoint
ALTER TABLE "ajustes_recordatorios" ADD COLUMN "variables_cambio_profesional" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "profesional_id" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "sala_id" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "servicio_id" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "limpieza_minutos" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "referencia_externa" text;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN "agendar_por_profesional" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN "regla_profesional" text DEFAULT 'orden' NOT NULL;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN "avisos_automaticos" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "contact" ADD COLUMN "profesional_habitual_id" text;--> statement-breakpoint
ALTER TABLE "offered_slot" ADD COLUMN "profesional_id" text;--> statement-breakpoint
ALTER TABLE "offered_slot" ADD COLUMN "servicio_id" text;--> statement-breakpoint
ALTER TABLE "offered_slot" ADD COLUMN "sede_id" text;--> statement-breakpoint
ALTER TABLE "sede" ADD COLUMN "direccion" text;--> statement-breakpoint
ALTER TABLE "sede" ADD COLUMN "maps_url" text;--> statement-breakpoint
ALTER TABLE "especialidad" ADD CONSTRAINT "especialidad_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franja_profesional" ADD CONSTRAINT "franja_profesional_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franja_profesional" ADD CONSTRAINT "franja_profesional_prof_fk" FOREIGN KEY ("organization_id","profesional_id") REFERENCES "public"."profesional"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franja_profesional" ADD CONSTRAINT "franja_profesional_sede_fk" FOREIGN KEY ("organization_id","sede_id") REFERENCES "public"."sede"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pendiente_agenda" ADD CONSTRAINT "pendiente_agenda_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pendiente_agenda" ADD CONSTRAINT "pendiente_agenda_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pendiente_agenda" ADD CONSTRAINT "pendiente_agenda_resuelto_por_user_id_user_id_fk" FOREIGN KEY ("resuelto_por_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profesional" ADD CONSTRAINT "profesional_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profesional" ADD CONSTRAINT "profesional_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profesional_especialidad" ADD CONSTRAINT "profesional_especialidad_prof_fk" FOREIGN KEY ("organization_id","profesional_id") REFERENCES "public"."profesional"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profesional_especialidad" ADD CONSTRAINT "profesional_especialidad_esp_fk" FOREIGN KEY ("organization_id","especialidad_id") REFERENCES "public"."especialidad"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sala" ADD CONSTRAINT "sala_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sala" ADD CONSTRAINT "sala_sede_fk" FOREIGN KEY ("organization_id","sede_id") REFERENCES "public"."sede"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_especialidad_fk" FOREIGN KEY ("organization_id","especialidad_id") REFERENCES "public"."especialidad"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solicitud_cambio" ADD CONSTRAINT "solicitud_cambio_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solicitud_cambio" ADD CONSTRAINT "solicitud_cambio_autor_user_id_user_id_fk" FOREIGN KEY ("autor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solicitud_cambio" ADD CONSTRAINT "solicitud_cambio_resuelta_por_user_id_user_id_fk" FOREIGN KEY ("resuelta_por_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solicitud_cambio" ADD CONSTRAINT "solicitud_cambio_prof_fk" FOREIGN KEY ("organization_id","profesional_id") REFERENCES "public"."profesional"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "especialidad_org_nombre_uq" ON "especialidad" USING btree ("organization_id",lower("nombre"));--> statement-breakpoint
CREATE INDEX "franja_profesional_org_prof_idx" ON "franja_profesional" USING btree ("organization_id","profesional_id");--> statement-breakpoint
CREATE INDEX "pendiente_agenda_org_estado_idx" ON "pendiente_agenda" USING btree ("organization_id","estado","created_at");--> statement-breakpoint
CREATE INDEX "pendiente_agenda_solicitud_idx" ON "pendiente_agenda" USING btree ("organization_id","solicitud_id");--> statement-breakpoint
CREATE UNIQUE INDEX "profesional_org_nombre_uq" ON "profesional" USING btree ("organization_id",lower("nombre"));--> statement-breakpoint
CREATE UNIQUE INDEX "profesional_org_member_uq" ON "profesional" USING btree ("organization_id","member_id") WHERE "profesional"."member_id" is not null;--> statement-breakpoint
CREATE INDEX "profesional_org_orden_idx" ON "profesional" USING btree ("organization_id","orden");--> statement-breakpoint
CREATE UNIQUE INDEX "sala_org_sede_nombre_uq" ON "sala" USING btree ("organization_id","sede_id",lower("nombre"));--> statement-breakpoint
CREATE UNIQUE INDEX "servicio_org_nombre_uq" ON "servicio" USING btree ("organization_id",lower("nombre"));--> statement-breakpoint
CREATE UNIQUE INDEX "servicio_org_predeterminado_uq" ON "servicio" USING btree ("organization_id") WHERE "servicio"."predeterminado" and "servicio"."activo";--> statement-breakpoint
CREATE UNIQUE INDEX "solicitud_cambio_org_id_uq" ON "solicitud_cambio" USING btree ("organization_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "solicitud_cambio_abierta_uq" ON "solicitud_cambio" USING btree ("organization_id","profesional_id") WHERE "solicitud_cambio"."estado" = 'pendiente';--> statement-breakpoint
ALTER TABLE "ajustes_recordatorios" ADD CONSTRAINT "ajustes_recordatorios_tpl_cambio_prof_fk" FOREIGN KEY ("plantilla_cambio_profesional_id") REFERENCES "public"."template"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_profesional_fk" FOREIGN KEY ("organization_id","profesional_id") REFERENCES "public"."profesional"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_sala_fk" FOREIGN KEY ("organization_id","sala_id") REFERENCES "public"."sala"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_servicio_fk" FOREIGN KEY ("organization_id","servicio_id") REFERENCES "public"."servicio"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact" ADD CONSTRAINT "contact_profesional_habitual_fk" FOREIGN KEY ("organization_id","profesional_habitual_id") REFERENCES "public"."profesional"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_org_prof_when_idx" ON "booking" USING btree ("organization_id","profesional_id","scheduled_at");--> statement-breakpoint
CREATE INDEX "booking_org_sala_when_idx" ON "booking" USING btree ("organization_id","sala_id","scheduled_at");--> statement-breakpoint
CREATE UNIQUE INDEX "booking_org_active_slot_uq" ON "booking" USING btree ("organization_id","scheduled_at") WHERE "booking"."status" in ('agendada','realizada') and "booking"."is_test" = false and "booking"."profesional_id" is null and "booking"."sala_id" is null;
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

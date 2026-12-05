CREATE TABLE "ajustes_recordatorios" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"activos" boolean DEFAULT false NOT NULL,
	"minutos" jsonb DEFAULT '[10080,1440,60]'::jsonb NOT NULL,
	"vigentes_desde" timestamp,
	"plantilla_recordatorio_id" text,
	"plantilla_cancelacion_id" text,
	"plantilla_reprogramacion_id" text,
	"variables_recordatorio" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"variables_cancelacion" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"variables_reprogramacion" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"nombre_respaldo" text DEFAULT 'paciente' NOT NULL,
	"ubicacion_por_defecto" text
);
--> statement-breakpoint
CREATE TABLE "envio_cita" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"booking_id" text NOT NULL,
	"tipo" text NOT NULL,
	"minutos_antes" integer NOT NULL,
	"horario" timestamp NOT NULL,
	"estado" text NOT NULL,
	"motivo" text,
	"message_id" text,
	"actor_user_id" text,
	"intentos" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "horario_fijado_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "sede_id" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "sin_recordatorios" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "contact" ADD COLUMN "sin_recordatorios" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ajustes_recordatorios" ADD CONSTRAINT "ajustes_recordatorios_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ajustes_recordatorios" ADD CONSTRAINT "ajustes_recordatorios_tpl_recordatorio_fk" FOREIGN KEY ("plantilla_recordatorio_id") REFERENCES "public"."template"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ajustes_recordatorios" ADD CONSTRAINT "ajustes_recordatorios_tpl_cancelacion_fk" FOREIGN KEY ("plantilla_cancelacion_id") REFERENCES "public"."template"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ajustes_recordatorios" ADD CONSTRAINT "ajustes_recordatorios_tpl_reprogramacion_fk" FOREIGN KEY ("plantilla_reprogramacion_id") REFERENCES "public"."template"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_cita" ADD CONSTRAINT "envio_cita_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_cita" ADD CONSTRAINT "envio_cita_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_cita" ADD CONSTRAINT "envio_cita_message_id_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."message"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_cita" ADD CONSTRAINT "envio_cita_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ajustes_recordatorios_org_uq" ON "ajustes_recordatorios" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "envio_cita_clave_uq" ON "envio_cita" USING btree ("organization_id","booking_id","tipo","minutos_antes","horario");--> statement-breakpoint
CREATE INDEX "envio_cita_estado_idx" ON "envio_cita" USING btree ("organization_id","estado");--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_sede_fk" FOREIGN KEY ("organization_id","sede_id") REFERENCES "public"."sede"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Relleno 070: las citas que ya existían recibieron su horario al crearse.
UPDATE "booking" SET "horario_fijado_at" = "created_at";--> statement-breakpoint
-- Relleno 070: solo las citas futuras agendadas heredan la sede del contacto;
-- las pasadas, canceladas y los bloqueos se quedan sin sede.
UPDATE "booking" b SET "sede_id" = c."sede_id"
  FROM "contact" c
 WHERE b."contact_id" = c."id" AND b."organization_id" = c."organization_id"
   AND b."kind" = 'session' AND b."status" = 'agendada'
   AND b."scheduled_at" > (now() at time zone 'utc') AND c."sede_id" IS NOT NULL;
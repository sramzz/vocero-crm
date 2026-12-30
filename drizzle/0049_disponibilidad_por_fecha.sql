-- 078: los índices únicos (org_id, id) van ANTES de las claves foráneas compuestas que los usan.
-- drizzle-kit los genera al revés y Postgres rechaza la clave («no unique constraint matching given keys»).
-- Si regeneras esta migración, repite este orden.
CREATE TABLE "serie_fecha" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"profesional_id" text NOT NULL,
	"clase" text NOT NULL,
	"repite" boolean DEFAULT false NOT NULL,
	"dias" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"desde" text NOT NULL,
	"hasta" text NOT NULL,
	"omitir_festivos" boolean DEFAULT true NOT NULL,
	"autor_user_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "serie_fecha_rango_ck" CHECK ("serie_fecha"."desde" ~ '^\d{4}-\d{2}-\d{2}$' and "serie_fecha"."hasta" ~ '^\d{4}-\d{2}-\d{2}$' and "serie_fecha"."hasta" >= "serie_fecha"."desde")
);
--> statement-breakpoint
CREATE TABLE "franja_fecha" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"profesional_id" text NOT NULL,
	"sede_id" text NOT NULL,
	"fecha" text NOT NULL,
	"inicio" text NOT NULL,
	"fin" text NOT NULL,
	"sala_id" text,
	"serie_id" text,
	"autor_user_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "franja_fecha_formato_ck" CHECK ("franja_fecha"."fecha" ~ '^\d{4}-\d{2}-\d{2}$' and "franja_fecha"."inicio" ~ '^\d{2}:\d{2}$' and "franja_fecha"."fin" ~ '^\d{2}:\d{2}$' and "franja_fecha"."fin" > "franja_fecha"."inicio")
);
--> statement-breakpoint
CREATE TABLE "festivo" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"fecha" text NOT NULL,
	"nombre" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "festivo_fecha_ck" CHECK ("festivo"."fecha" ~ '^\d{4}-\d{2}-\d{2}$')
);
--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "serie_fecha_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "serie_fecha_org_id_uq" ON "serie_fecha" USING btree ("organization_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "franja_fecha_org_id_uq" ON "franja_fecha" USING btree ("organization_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "festivo_org_fecha_uq" ON "festivo" USING btree ("organization_id","fecha");--> statement-breakpoint
ALTER TABLE "festivo" ADD CONSTRAINT "festivo_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franja_fecha" ADD CONSTRAINT "franja_fecha_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franja_fecha" ADD CONSTRAINT "franja_fecha_autor_user_id_user_id_fk" FOREIGN KEY ("autor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franja_fecha" ADD CONSTRAINT "franja_fecha_prof_fk" FOREIGN KEY ("organization_id","profesional_id") REFERENCES "public"."profesional"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franja_fecha" ADD CONSTRAINT "franja_fecha_sede_fk" FOREIGN KEY ("organization_id","sede_id") REFERENCES "public"."sede"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franja_fecha" ADD CONSTRAINT "franja_fecha_sala_fk" FOREIGN KEY ("organization_id","sala_id") REFERENCES "public"."sala"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franja_fecha" ADD CONSTRAINT "franja_fecha_serie_fk" FOREIGN KEY ("organization_id","serie_id") REFERENCES "public"."serie_fecha"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serie_fecha" ADD CONSTRAINT "serie_fecha_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serie_fecha" ADD CONSTRAINT "serie_fecha_autor_user_id_user_id_fk" FOREIGN KEY ("autor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serie_fecha" ADD CONSTRAINT "serie_fecha_prof_fk" FOREIGN KEY ("organization_id","profesional_id") REFERENCES "public"."profesional"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_serie_fecha_fk" FOREIGN KEY ("organization_id","serie_fecha_id") REFERENCES "public"."serie_fecha"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "franja_fecha_inicio_uq" ON "franja_fecha" USING btree ("organization_id","profesional_id","fecha","inicio");--> statement-breakpoint
CREATE INDEX "franja_fecha_org_fecha_idx" ON "franja_fecha" USING btree ("organization_id","fecha");--> statement-breakpoint
CREATE INDEX "franja_fecha_org_serie_idx" ON "franja_fecha" USING btree ("organization_id","serie_id");--> statement-breakpoint
CREATE INDEX "serie_fecha_org_prof_idx" ON "serie_fecha" USING btree ("organization_id","profesional_id");--> statement-breakpoint
DROP INDEX IF EXISTS "solicitud_cambio_abierta_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "solicitud_cambio_abierta_uq" ON "solicitud_cambio" USING btree ("organization_id","profesional_id") WHERE "solicitud_cambio"."estado" = 'pendiente' and "solicitud_cambio"."tipo" in ('horario', 'ausencia');

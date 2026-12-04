DROP INDEX "sede_org_predeterminada_uq";--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "incluye_google_meet" boolean;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "titulo" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "ubicacion" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "calendar_sync_pending" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "external_event_id" text;--> statement-breakpoint
ALTER TABLE "calendar_settings" ADD COLUMN "google_meet_por_defecto" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "retirado_at" timestamp;--> statement-breakpoint
ALTER TABLE "sede" ADD COLUMN "retirada_at" timestamp;--> statement-breakpoint
CREATE UNIQUE INDEX "booking_org_external_event_uq" ON "booking" USING btree ("organization_id","external_event_id") WHERE "booking"."external_event_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "sede_org_predeterminada_uq" ON "sede" USING btree ("organization_id") WHERE "sede"."predeterminada" and "sede"."retirada_at" is null;--> statement-breakpoint
-- Compatibilidad 069 (solo SQL, sin llamadas externas): toda cita Google
-- anterior se creó pidiendo Meet, así que su modalidad histórica es «con Meet».
-- Idempotente: solo toca filas aún sin modalidad.
UPDATE "booking" SET "incluye_google_meet" = true WHERE "connector" = 'google' AND "kind" = 'session' AND "incluye_google_meet" IS NULL;

CREATE TABLE "sede" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"nombre" text NOT NULL,
	"predeterminada" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "nombre" text;--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "apellido" text;--> statement-breakpoint
ALTER TABLE "sede" ADD CONSTRAINT "sede_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sede_org_id_uq" ON "sede" USING btree ("organization_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "sede_org_nombre_uq" ON "sede" USING btree ("organization_id",lower("nombre"));--> statement-breakpoint
CREATE UNIQUE INDEX "sede_org_predeterminada_uq" ON "sede" USING btree ("organization_id") WHERE "sede"."predeterminada";--> statement-breakpoint
CREATE UNIQUE INDEX "member_org_id_uq" ON "member" USING btree ("organization_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "meta_credentials_org_phone_uq" ON "meta_credentials" USING btree ("organization_id","phone_number_id");
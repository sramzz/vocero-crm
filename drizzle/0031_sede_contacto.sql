ALTER TABLE "contact" ADD COLUMN "sede_id" text;--> statement-breakpoint
ALTER TABLE "contact" ADD CONSTRAINT "contact_sede_fk" FOREIGN KEY ("organization_id","sede_id") REFERENCES "public"."sede"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contact_org_sede_idx" ON "contact" USING btree ("organization_id","sede_id");--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_org_id_uq" ON "conversation" USING btree ("organization_id","id");
CREATE TABLE "miembro_recepcion" (
	"organization_id" text NOT NULL,
	"member_id" text NOT NULL,
	"phone_number_id" text NOT NULL,
	CONSTRAINT "miembro_recepcion_organization_id_member_id_phone_number_id_pk" PRIMARY KEY("organization_id","member_id","phone_number_id")
);
--> statement-breakpoint
CREATE TABLE "miembro_sede" (
	"organization_id" text NOT NULL,
	"member_id" text NOT NULL,
	"sede_id" text NOT NULL,
	CONSTRAINT "miembro_sede_organization_id_member_id_sede_id_pk" PRIMARY KEY("organization_id","member_id","sede_id")
);
--> statement-breakpoint
ALTER TABLE "miembro_recepcion" ADD CONSTRAINT "miembro_recepcion_member_fk" FOREIGN KEY ("organization_id","member_id") REFERENCES "public"."member"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "miembro_recepcion" ADD CONSTRAINT "miembro_recepcion_numero_fk" FOREIGN KEY ("organization_id","phone_number_id") REFERENCES "public"."meta_credentials"("organization_id","phone_number_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "miembro_sede" ADD CONSTRAINT "miembro_sede_member_fk" FOREIGN KEY ("organization_id","member_id") REFERENCES "public"."member"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "miembro_sede" ADD CONSTRAINT "miembro_sede_sede_fk" FOREIGN KEY ("organization_id","sede_id") REFERENCES "public"."sede"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "miembro_recepcion_org_phone_idx" ON "miembro_recepcion" USING btree ("organization_id","phone_number_id");--> statement-breakpoint
CREATE INDEX "miembro_sede_org_sede_idx" ON "miembro_sede" USING btree ("organization_id","sede_id");
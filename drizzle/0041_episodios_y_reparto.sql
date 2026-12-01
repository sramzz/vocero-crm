CREATE TABLE "episodio_comercial" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"lead_id" text NOT NULL,
	"sede_origen_id" text NOT NULL,
	"preferido_member_id" text,
	"credito_member_id" text,
	"credito_asignado_at" timestamp,
	"abierto_at" timestamp DEFAULT now() NOT NULL,
	"abierto_por_user_id" text,
	"operation_id" text,
	"cerrado_at" timestamp,
	"cierre_tipo" text,
	"cerrado_por_user_id" text,
	CONSTRAINT "episodio_comercial_credito_ck" CHECK (("episodio_comercial"."credito_member_id" is null) = ("episodio_comercial"."credito_asignado_at" is null)),
	CONSTRAINT "episodio_comercial_cierre_ck" CHECK (("episodio_comercial"."cerrado_at" is null) = ("episodio_comercial"."cierre_tipo" is null))
);
--> statement-breakpoint
CREATE TABLE "prioridad_miembro_sede" (
	"organization_id" text NOT NULL,
	"sede_id" text NOT NULL,
	"member_id" text NOT NULL,
	"turno_iniciado_at" timestamp,
	"saldo_micro" integer DEFAULT 0 NOT NULL,
	"ultima_asignacion_at" timestamp,
	CONSTRAINT "prioridad_miembro_sede_organization_id_sede_id_member_id_pk" PRIMARY KEY("organization_id","sede_id","member_id")
);
--> statement-breakpoint
ALTER TABLE "episodio_comercial" ADD CONSTRAINT "episodio_comercial_abierto_por_user_id_user_id_fk" FOREIGN KEY ("abierto_por_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "episodio_comercial" ADD CONSTRAINT "episodio_comercial_cerrado_por_user_id_user_id_fk" FOREIGN KEY ("cerrado_por_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "episodio_comercial" ADD CONSTRAINT "episodio_comercial_lead_fk" FOREIGN KEY ("organization_id","lead_id") REFERENCES "public"."lead"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "episodio_comercial" ADD CONSTRAINT "episodio_comercial_sede_fk" FOREIGN KEY ("organization_id","sede_origen_id") REFERENCES "public"."sede"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "episodio_comercial" ADD CONSTRAINT "episodio_comercial_preferido_fk" FOREIGN KEY ("organization_id","preferido_member_id") REFERENCES "public"."member"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "episodio_comercial" ADD CONSTRAINT "episodio_comercial_credito_fk" FOREIGN KEY ("organization_id","credito_member_id") REFERENCES "public"."member"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prioridad_miembro_sede" ADD CONSTRAINT "prioridad_miembro_sede_membresia_fk" FOREIGN KEY ("organization_id","member_id","sede_id") REFERENCES "public"."miembro_sede"("organization_id","member_id","sede_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "episodio_comercial_abierto_uq" ON "episodio_comercial" USING btree ("organization_id","lead_id") WHERE "episodio_comercial"."cerrado_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "episodio_comercial_operation_uq" ON "episodio_comercial" USING btree ("organization_id","operation_id") WHERE "episodio_comercial"."operation_id" is not null;--> statement-breakpoint
CREATE INDEX "episodio_comercial_org_sede_abierto_idx" ON "episodio_comercial" USING btree ("organization_id","sede_origen_id","abierto_at");--> statement-breakpoint
CREATE INDEX "episodio_comercial_org_lead_idx" ON "episodio_comercial" USING btree ("organization_id","lead_id","abierto_at");
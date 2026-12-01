CREATE TABLE "evento_trabajo" (
	"organization_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"version" integer NOT NULL,
	"tipo" text NOT NULL,
	"responsable_id" text,
	"actor_user_id" text,
	"motivo" text,
	"ocurrido_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "evento_trabajo_organization_id_conversation_id_version_pk" PRIMARY KEY("organization_id","conversation_id","version")
);
--> statement-breakpoint
CREATE TABLE "operacion_ruteo" (
	"organization_id" text NOT NULL,
	"operation_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"huella" text NOT NULL,
	"resultado" jsonb,
	CONSTRAINT "operacion_ruteo_organization_id_operation_id_pk" PRIMARY KEY("organization_id","operation_id")
);
--> statement-breakpoint
CREATE TABLE "trabajo_conversacion" (
	"organization_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"estado" text NOT NULL,
	"member_id" text,
	"version" integer DEFAULT 1 NOT NULL,
	"en_cola_at" timestamp DEFAULT now() NOT NULL,
	"espera_humana_at" timestamp,
	CONSTRAINT "trabajo_conversacion_organization_id_conversation_id_pk" PRIMARY KEY("organization_id","conversation_id"),
	CONSTRAINT "trabajo_estado_responsable_ck" CHECK (("trabajo_conversacion"."estado" in ('atencion', 'espera')) = ("trabajo_conversacion"."member_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "evento_trabajo" ADD CONSTRAINT "evento_trabajo_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evento_trabajo" ADD CONSTRAINT "evento_trabajo_conversacion_fk" FOREIGN KEY ("organization_id","conversation_id") REFERENCES "public"."trabajo_conversacion"("organization_id","conversation_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evento_trabajo" ADD CONSTRAINT "evento_trabajo_responsable_fk" FOREIGN KEY ("organization_id","responsable_id") REFERENCES "public"."member"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operacion_ruteo" ADD CONSTRAINT "operacion_ruteo_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operacion_ruteo" ADD CONSTRAINT "operacion_ruteo_conversacion_fk" FOREIGN KEY ("organization_id","conversation_id") REFERENCES "public"."conversation"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trabajo_conversacion" ADD CONSTRAINT "trabajo_conversacion_fk" FOREIGN KEY ("organization_id","conversation_id") REFERENCES "public"."conversation"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trabajo_conversacion" ADD CONSTRAINT "trabajo_responsable_fk" FOREIGN KEY ("organization_id","member_id") REFERENCES "public"."member"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "operacion_ruteo_org_conversacion_idx" ON "operacion_ruteo" USING btree ("organization_id","conversation_id");--> statement-breakpoint
CREATE INDEX "trabajo_org_estado_cola_idx" ON "trabajo_conversacion" USING btree ("organization_id","estado","en_cola_at");--> statement-breakpoint
CREATE INDEX "trabajo_org_miembro_estado_idx" ON "trabajo_conversacion" USING btree ("organization_id","member_id","estado");
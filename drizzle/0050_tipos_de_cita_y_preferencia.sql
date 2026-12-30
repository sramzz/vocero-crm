CREATE TABLE "profesional_servicio_excluido" (
	"organization_id" text NOT NULL,
	"profesional_id" text NOT NULL,
	"servicio_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "profesional_servicio_excluido_organization_id_profesional_id_servicio_id_pk" PRIMARY KEY("organization_id","profesional_id","servicio_id")
);
--> statement-breakpoint
ALTER TABLE "profesional_especialidad" ADD COLUMN "orden" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "profesional_especialidad" ADD COLUMN "peso" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "servicio" ADD COLUMN "precio_centavos" bigint;--> statement-breakpoint
ALTER TABLE "servicio" ADD COLUMN "sesiones" integer;--> statement-breakpoint
ALTER TABLE "servicio" ADD COLUMN "sala_ids" jsonb;--> statement-breakpoint
ALTER TABLE "servicio" ADD COLUMN "oculto_al_agente" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "profesional_servicio_excluido" ADD CONSTRAINT "profesional_servicio_excluido_prof_fk" FOREIGN KEY ("organization_id","profesional_id") REFERENCES "public"."profesional"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profesional_servicio_excluido" ADD CONSTRAINT "profesional_servicio_excluido_srv_fk" FOREIGN KEY ("organization_id","servicio_id") REFERENCES "public"."servicio"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "profesional_servicio_excluido_srv_idx" ON "profesional_servicio_excluido" USING btree ("organization_id","servicio_id");--> statement-breakpoint
ALTER TABLE "profesional_especialidad" ADD CONSTRAINT "profesional_especialidad_orden_ck" CHECK ("profesional_especialidad"."orden" >= 0);--> statement-breakpoint
ALTER TABLE "profesional_especialidad" ADD CONSTRAINT "profesional_especialidad_peso_ck" CHECK ("profesional_especialidad"."peso" between 0 and 100);--> statement-breakpoint
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_precio_ck" CHECK ("servicio"."precio_centavos" is null or "servicio"."precio_centavos" between 0 and 100000000000);--> statement-breakpoint
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_sesiones_ck" CHECK ("servicio"."sesiones" is null or "servicio"."sesiones" between 1 and 99);--> statement-breakpoint
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_oculto_ck" CHECK (not ("servicio"."oculto_al_agente" and ("servicio"."agendable_por_agente" or "servicio"."predeterminado")));--> statement-breakpoint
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

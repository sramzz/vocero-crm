CREATE TABLE "horario_recepcion" (
	"organization_id" text NOT NULL,
	"phone_number_id" text NOT NULL,
	"weekly_hours" jsonb NOT NULL,
	"timezone" text DEFAULT 'America/Bogota' NOT NULL,
	"umbral_minutos" integer DEFAULT 25 NOT NULL,
	"fechas_cerradas" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "horario_recepcion_organization_id_phone_number_id_pk" PRIMARY KEY("organization_id","phone_number_id")
);
--> statement-breakpoint
CREATE TABLE "horario_sede" (
	"organization_id" text NOT NULL,
	"sede_id" text NOT NULL,
	"weekly_hours" jsonb NOT NULL,
	"timezone" text DEFAULT 'America/Bogota' NOT NULL,
	"umbral_minutos" integer DEFAULT 25 NOT NULL,
	"fechas_cerradas" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "horario_sede_organization_id_sede_id_pk" PRIMARY KEY("organization_id","sede_id")
);
--> statement-breakpoint
CREATE TABLE "turno_equipo" (
	"organization_id" text NOT NULL,
	"member_id" text NOT NULL,
	"disponible" boolean DEFAULT false NOT NULL,
	"turno_iniciado_at" timestamp,
	CONSTRAINT "turno_equipo_organization_id_member_id_pk" PRIMARY KEY("organization_id","member_id")
);
--> statement-breakpoint
CREATE TABLE "turno_sesion" (
	"organization_id" text NOT NULL,
	"member_id" text NOT NULL,
	"session_id" text NOT NULL,
	"last_signal_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "turno_sesion_organization_id_member_id_session_id_pk" PRIMARY KEY("organization_id","member_id","session_id")
);
--> statement-breakpoint
ALTER TABLE "sede" ADD COLUMN "modo_reparto" text DEFAULT 'shared' NOT NULL;--> statement-breakpoint
ALTER TABLE "sede" ADD COLUMN "cupo" integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "horario_recepcion" ADD CONSTRAINT "horario_recepcion_numero_fk" FOREIGN KEY ("organization_id","phone_number_id") REFERENCES "public"."meta_credentials"("organization_id","phone_number_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "horario_sede" ADD CONSTRAINT "horario_sede_sede_fk" FOREIGN KEY ("organization_id","sede_id") REFERENCES "public"."sede"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turno_equipo" ADD CONSTRAINT "turno_equipo_member_fk" FOREIGN KEY ("organization_id","member_id") REFERENCES "public"."member"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turno_sesion" ADD CONSTRAINT "turno_sesion_member_fk" FOREIGN KEY ("organization_id","member_id") REFERENCES "public"."member"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "turno_sesion_org_member_signal_idx" ON "turno_sesion" USING btree ("organization_id","member_id","last_signal_at");--> statement-breakpoint
ALTER TABLE "sede" ADD CONSTRAINT "sede_cupo_positivo_ck" CHECK ("sede"."cupo" > 0);
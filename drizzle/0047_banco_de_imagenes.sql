-- 076: los índices únicos (org_id, id) van ANTES de las claves foráneas compuestas que los usan.
-- drizzle-kit los genera al revés y Postgres rechaza la clave («no unique constraint matching given keys»).
-- Si regeneras esta migración, repite este orden.
CREATE TABLE "album_imagenes" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"nombre" text NOT NULL,
	"cuando" text,
	"activo" boolean DEFAULT true NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "imagen_banco" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"album_id" text NOT NULL,
	"pie" text,
	"mime_type" text NOT NULL,
	"file_size" integer NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	"autorizada_por_user_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "imagen_envio" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"imagen_id" text NOT NULL,
	"message_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "album_imagenes_org_id_uq" ON "album_imagenes" USING btree ("organization_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "album_imagenes_org_nombre_uq" ON "album_imagenes" USING btree ("organization_id",lower("nombre"));--> statement-breakpoint
CREATE UNIQUE INDEX "imagen_banco_org_id_uq" ON "imagen_banco" USING btree ("organization_id","id");--> statement-breakpoint
CREATE INDEX "imagen_banco_org_album_idx" ON "imagen_banco" USING btree ("organization_id","album_id","orden");--> statement-breakpoint
CREATE INDEX "imagen_envio_org_conv_idx" ON "imagen_envio" USING btree ("organization_id","conversation_id","created_at");--> statement-breakpoint
ALTER TABLE "album_imagenes" ADD CONSTRAINT "album_imagenes_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imagen_banco" ADD CONSTRAINT "imagen_banco_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imagen_banco" ADD CONSTRAINT "imagen_banco_autorizada_por_user_id_user_id_fk" FOREIGN KEY ("autorizada_por_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imagen_banco" ADD CONSTRAINT "imagen_banco_album_fk" FOREIGN KEY ("organization_id","album_id") REFERENCES "public"."album_imagenes"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imagen_envio" ADD CONSTRAINT "imagen_envio_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imagen_envio" ADD CONSTRAINT "imagen_envio_conversation_id_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imagen_envio" ADD CONSTRAINT "imagen_envio_imagen_fk" FOREIGN KEY ("organization_id","imagen_id") REFERENCES "public"."imagen_banco"("organization_id","id") ON DELETE cascade ON UPDATE no action;
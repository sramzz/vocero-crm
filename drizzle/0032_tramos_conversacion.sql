CREATE TABLE "tramo_conversacion" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"sede_id" text,
	"phone_number_id" text,
	"abierto_at" timestamp DEFAULT now() NOT NULL,
	"cerrado_at" timestamp,
	"ficha" jsonb,
	"nota_traspaso" text,
	"actor_user_id" text,
	CONSTRAINT "tramo_org_conversacion_id_uq" UNIQUE("organization_id","conversation_id","id"),
	CONSTRAINT "tramo_ambito_ck" CHECK (("tramo_conversacion"."sede_id" is null) <> ("tramo_conversacion"."phone_number_id" is null))
);
--> statement-breakpoint
ALTER TABLE "conversation_note" ADD COLUMN "tramo_id" text;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "tramo_id" text;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "author_user_id" text;--> statement-breakpoint
ALTER TABLE "tramo_conversacion" ADD CONSTRAINT "tramo_conversacion_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tramo_conversacion" ADD CONSTRAINT "tramo_conversacion_fk" FOREIGN KEY ("organization_id","conversation_id") REFERENCES "public"."conversation"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tramo_conversacion" ADD CONSTRAINT "tramo_sede_fk" FOREIGN KEY ("organization_id","sede_id") REFERENCES "public"."sede"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tramo_org_conversacion_abierto_uq" ON "tramo_conversacion" USING btree ("organization_id","conversation_id") WHERE "tramo_conversacion"."cerrado_at" is null;--> statement-breakpoint
CREATE INDEX "tramo_org_sede_idx" ON "tramo_conversacion" USING btree ("organization_id","sede_id","conversation_id");--> statement-breakpoint
CREATE INDEX "tramo_org_numero_idx" ON "tramo_conversacion" USING btree ("organization_id","phone_number_id","conversation_id");--> statement-breakpoint
ALTER TABLE "conversation_note" ADD CONSTRAINT "conversation_note_tramo_fk" FOREIGN KEY ("organization_id","conversation_id","tramo_id") REFERENCES "public"."tramo_conversacion"("organization_id","conversation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_tramo_fk" FOREIGN KEY ("organization_id","conversation_id","tramo_id") REFERENCES "public"."tramo_conversacion"("organization_id","conversation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversation_note_org_tramo_idx" ON "conversation_note" USING btree ("organization_id","tramo_id","created_at");--> statement-breakpoint
CREATE INDEX "message_org_tramo_idx" ON "message" USING btree ("organization_id","tramo_id","created_at");
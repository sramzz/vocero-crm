CREATE TABLE "whatsapp_routing" (
	"organization_id" text NOT NULL,
	"phone_number_id" text NOT NULL,
	"mode" text NOT NULL,
	"sede_id" text,
	"question" text,
	CONSTRAINT "whatsapp_routing_pk" PRIMARY KEY("organization_id","phone_number_id"),
	CONSTRAINT "whatsapp_routing_mode_ck" CHECK (
    ("whatsapp_routing"."mode" = 'dedicated' AND "whatsapp_routing"."sede_id" IS NOT NULL AND "whatsapp_routing"."question" IS NULL)
    OR ("whatsapp_routing"."mode" = 'shared' AND "whatsapp_routing"."sede_id" IS NULL AND "whatsapp_routing"."question" IS NOT NULL)
  )
);
--> statement-breakpoint
CREATE TABLE "whatsapp_routing_rule" (
	"organization_id" text NOT NULL,
	"phone_number_id" text NOT NULL,
	"normalized_response" text NOT NULL,
	"response" text NOT NULL,
	"sede_id" text NOT NULL,
	CONSTRAINT "whatsapp_routing_rule_pk" PRIMARY KEY("organization_id","phone_number_id","normalized_response")
);
--> statement-breakpoint
ALTER TABLE "whatsapp_routing" ADD CONSTRAINT "whatsapp_routing_number_fk" FOREIGN KEY ("organization_id","phone_number_id") REFERENCES "public"."meta_credentials"("organization_id","phone_number_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_routing" ADD CONSTRAINT "whatsapp_routing_sede_fk" FOREIGN KEY ("organization_id","sede_id") REFERENCES "public"."sede"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_routing_rule" ADD CONSTRAINT "whatsapp_routing_rule_config_fk" FOREIGN KEY ("organization_id","phone_number_id") REFERENCES "public"."whatsapp_routing"("organization_id","phone_number_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_routing_rule" ADD CONSTRAINT "whatsapp_routing_rule_sede_fk" FOREIGN KEY ("organization_id","sede_id") REFERENCES "public"."sede"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "whatsapp_routing_rule_org_sede_idx" ON "whatsapp_routing_rule" USING btree ("organization_id","sede_id");
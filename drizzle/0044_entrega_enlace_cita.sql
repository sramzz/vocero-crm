ALTER TABLE "booking" ADD COLUMN "link_needs_delivery" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "link_message_id" text;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_link_message_id_message_id_fk" FOREIGN KEY ("link_message_id") REFERENCES "public"."message"("id") ON DELETE set null ON UPDATE no action;
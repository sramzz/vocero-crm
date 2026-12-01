ALTER TABLE "trabajo_conversacion" DROP CONSTRAINT "trabajo_estado_responsable_ck";--> statement-breakpoint
ALTER TABLE "trabajo_conversacion" ADD CONSTRAINT "trabajo_estado_responsable_ck" CHECK ("trabajo_conversacion"."estado" = 'espera' OR
        ("trabajo_conversacion"."estado" = 'atencion') = ("trabajo_conversacion"."member_id" is not null));
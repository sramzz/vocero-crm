UPDATE "contact" c
SET "sede_id" = s."id"
FROM "sede" s
WHERE c."organization_id" = s."organization_id" AND s."predeterminada"
  AND c."sede_id" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "conversation" cv
    WHERE cv."organization_id" = c."organization_id" AND cv."contact_id" = c."id"
      AND (cv."is_test" OR EXISTS (
        SELECT 1 FROM "tramo_conversacion" t
        WHERE t."organization_id" = cv."organization_id" AND t."conversation_id" = cv."id"
      ))
  );
--> statement-breakpoint
INSERT INTO "tramo_conversacion" ("id", "organization_id", "conversation_id", "sede_id", "abierto_at", "ficha")
SELECT 'tr_inicial_' || cv."id", cv."organization_id", cv."id", c."sede_id", cv."created_at", c."ficha"
FROM "conversation" cv
JOIN "contact" c ON c."organization_id" = cv."organization_id" AND c."id" = cv."contact_id"
WHERE NOT cv."is_test" AND c."sede_id" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "tramo_conversacion" t
    WHERE t."organization_id" = cv."organization_id" AND t."conversation_id" = cv."id"
  )
ON CONFLICT DO NOTHING;
--> statement-breakpoint
UPDATE "message" m SET "tramo_id" = t."id"
FROM "tramo_conversacion" t
WHERE t."organization_id" = m."organization_id" AND t."conversation_id" = m."conversation_id"
  AND t."id" = 'tr_inicial_' || m."conversation_id" AND m."tramo_id" IS NULL;
--> statement-breakpoint
UPDATE "conversation_note" n SET "tramo_id" = t."id"
FROM "tramo_conversacion" t
WHERE t."organization_id" = n."organization_id" AND t."conversation_id" = n."conversation_id"
  AND t."id" = 'tr_inicial_' || n."conversation_id" AND n."tramo_id" IS NULL;

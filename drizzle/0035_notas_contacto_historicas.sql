UPDATE "tramo_conversacion" t SET "notas_contacto" = c."notes"
FROM "conversation" cv
JOIN "contact" c ON c."organization_id" = cv."organization_id" AND c."id" = cv."contact_id"
WHERE t."organization_id" = cv."organization_id" AND t."conversation_id" = cv."id"
  AND t."id" = 'tr_inicial_' || cv."id" AND t."cerrado_at" IS NULL AND t."notas_contacto" IS NULL;

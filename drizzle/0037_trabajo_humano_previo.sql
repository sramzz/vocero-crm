WITH sembrado AS (
  INSERT INTO "trabajo_conversacion" ("organization_id", "conversation_id", "estado", "en_cola_at", "espera_humana_at")
  SELECT cv."organization_id", cv."id", 'cola', cv."handoff_at", cv."handoff_at"
  FROM "conversation" cv
  WHERE NOT cv."is_test" AND cv."handoff_at" IS NOT NULL
    AND cv."handoff_reason" IN ('cliente', 'modelo', 'error', 'ventana', 'hostilidad')
    AND EXISTS (
      SELECT 1 FROM "message" m
      WHERE m."organization_id" = cv."organization_id" AND m."conversation_id" = cv."id"
        AND m."direction" = 'in'
    )
    AND NOT EXISTS (
      SELECT 1 FROM "message" m
      WHERE m."organization_id" = cv."organization_id" AND m."conversation_id" = cv."id"
        AND m."direction" = 'out' AND NOT m."ai_generated" AND m."status" <> 'failed'
        AND m."created_at" >= cv."handoff_at"
    )
    ON CONFLICT DO NOTHING
    RETURNING *
)
INSERT INTO "evento_trabajo" ("organization_id", "conversation_id", "version", "tipo", "ocurrido_at")
SELECT "organization_id", "conversation_id", "version", 'migracion', "en_cola_at" FROM sembrado
ON CONFLICT DO NOTHING;

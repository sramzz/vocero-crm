INSERT INTO "sede" ("id", "organization_id", "nombre", "predeterminada")
SELECT 'sede_inicial_' || "id", "id", 'Sede principal', true
FROM "organization"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "miembro_sede" ("organization_id", "member_id", "sede_id")
SELECT m."organization_id", m."id", s."id"
FROM "member" m
JOIN "sede" s ON s."organization_id" = m."organization_id" AND s."predeterminada"
WHERE m."role" = 'member'
  AND NOT EXISTS (
    SELECT 1 FROM "miembro_sede" ms
    WHERE ms."organization_id" = m."organization_id" AND ms."member_id" = m."id"
  )
ON CONFLICT DO NOTHING;

# E2E — Recordatorios de cita, avisos y sede (070)

Guion de comportamiento observable. Automatizado en
`scripts/e2e-recordatorios.mjs`: con la app viva y los mocks encendidos,
`pnpm test:e2e:recordatorios` lo conduce y sale distinto de cero si algo
falla. Cada tarea de la 070 agrega aquí su sección, con el mismo nombre que su
función `seccionX()` en el script.

**Requisitos**: app en `localhost` con `AGENDA=on`, `WA_MOCK_ENABLED=true`,
`META_GRAPH_BASE_URL` → wa-mock, `OPENROUTER_BASE_URL` → ai-mock y la BD
migrada. El navegador del arnés corre en `Asia/Tokyo` y el negocio en
`America/Bogota`: todo lo que se pinte tiene que salir en la hora del NEGOCIO.

---

## Preparación (`seccionPreparacion`)

1. La app responde `GET /api/health`.
2. Entra el propietario (se registra si la instancia está vacía) y la agenda
   está encendida.
3. Se vacía el wa-mock (`DELETE /api/dev/wa-mock/outbox`; reinicia todo su
   estado, por eso va antes de conectar) y `GET` devuelve el outbox vacío.
4. Se conecta WhatsApp contra el wa-mock (Ajustes → WhatsApp).
5. Agenda: lunes a viernes de 09:00 a 18:00 en `America/Bogota`, con enlace
   fijo.
6. Existen las sedes **Centro** y **Norte** (se crean si faltan).
7. **Ana Pérez** escribe por `POST /api/dev/wa-mock/inbound` y aparece su
   conversación en la bandeja; el arnés guarda `contactId` y `conversationId`.

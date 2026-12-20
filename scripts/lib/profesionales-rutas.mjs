/**
 * 075 · T79 — Qué responde cada ruta `GET` de la API a la cuenta del doctor
 * (rol `profesional`).
 *
 * Una entrada por cada `GET` de `src/app/api` fuera de `dev/`, `bot/`,
 * `webhooks/` y `auth/` (los de nivel superior: `analytics/bot` SÍ cuenta). La
 * prueba `tests/unit/profesionales-rutas-rol.test.ts` recorre el disco y falla
 * si falta o sobra una: una ruta nueva no se queda sin clasificar.
 *
 * Los valores, tal como los lee el guion `e2e-profesionales-cuenta.mjs`
 * (sección `api`). Las `[id]` del guion se rellenan con ids AJENOS
 * (conversación, contacto, cita de otro doctor, medio):
 *
 * - `"libre"`: responde 200 y lo que trae es de la propia cuenta o del
 *   negocio sin datos de pacientes (el catálogo, la marca, la agenda propia).
 * - `"403"`: responde 403 siempre, sea cual sea el estado de las banderas: la
 *   cierra una guarda del rol (`noParaProfesional`) o la capacidad que su
 *   política vacía no tiene.
 * - `"sin-datos"`: responde, pero sin un solo dato de un paciente: una lista
 *   vacía, un 404 porque el id es ajeno, o un 404 porque la bandera de esa
 *   superficie está apagada. Nunca lleva un teléfono ni un id de conversación.
 * - `"sse"`: `/api/events`; la respuesta no termina y no se pide con `api()`.
 *   Lo cubre la sección `sse` del guion.
 */
export const RUTAS_ROL_PROFESIONAL = {
  // El catálogo de la agenda: lo lee quien agenda, sin datos de pacientes.
  "/api/agenda/especialidades": "libre",
  "/api/agenda/profesionales": "libre",
  "/api/agenda/salas": "libre",
  "/api/agenda/servicios": "libre",
  // Los pendientes son de quien opera la sede: el rol recibe la lista vacía.
  "/api/agenda/pendientes": "sin-datos",
  "/api/agenda/pendientes/cuenta": "sin-datos",
  // El horario de OTRO profesional: 403 (el propio se prueba aparte, `puedo: "propio"`).
  "/api/agenda/profesionales/[id]/franjas": "403",
  "/api/agent/brain-status": "403",
  "/api/agent/profile": "403",
  "/api/analytics/ads": "403",
  "/api/analytics/bot": "403",
  "/api/analytics/equipo": "403",
  "/api/analytics/hygiene": "403",
  "/api/analytics/sales": "403",
  // Sus citas, sin teléfono ni conversación; la de otro doctor es 404.
  "/api/bookings": "libre",
  "/api/bookings/[id]": "sin-datos",
  "/api/bookings/[id]/opciones": "sin-datos",
  "/api/branding/app-icon": "libre",
  "/api/branding/favicon": "libre",
  "/api/calendar/availability": "libre",
  "/api/calendar/recordatorios": "403",
  "/api/calendar/settings": "403",
  // Contactos y conversaciones: con la política vacía no se ve nada.
  "/api/contacts": "sin-datos",
  "/api/contacts/[id]": "sin-datos",
  "/api/conversations": "sin-datos",
  "/api/conversations/[id]/esperas": "sin-datos",
  "/api/conversations/[id]/eventos": "sin-datos",
  "/api/conversations/[id]/messages": "sin-datos",
  "/api/conversations/[id]/notes": "sin-datos",
  "/api/conversations/[id]/sede": "sin-datos",
  "/api/conversations/[id]/trabajo": "sin-datos",
  "/api/events": "sse",
  "/api/health": "libre",
  "/api/kb": "403",
  "/api/kb/size": "403",
  "/api/lab/runs": "403",
  "/api/lab/runs/[id]": "403",
  "/api/media/[assetId]": "sin-datos",
  "/api/onboarding/status": "403",
  // El tablero: sin contactos visibles no trae ni una tarjeta.
  "/api/pipeline/board": "sin-datos",
  "/api/pipeline/stages": "403",
  "/api/presencia": "403",
  "/api/presencia/finalizar": "403",
  "/api/quick-replies": "403",
  "/api/settings/ai": "403",
  "/api/settings/appearance": "libre",
  "/api/settings/branding": "libre",
  // Con ATRIBUCION apagada es 404; con ella encendida, 403: en los dos, sin datos.
  "/api/settings/capi": "sin-datos",
  "/api/settings/capi/events": "sin-datos",
  // Los canales sociales: 404 si el canal está apagado, 403 si está encendido.
  "/api/settings/channels": "sin-datos",
  "/api/settings/google": "403",
  "/api/settings/instagram": "sin-datos",
  "/api/settings/messenger": "sin-datos",
  "/api/settings/operacion": "403",
  "/api/settings/sedes": "sin-datos",
  "/api/settings/sedes/[id]/dependencias": "403",
  "/api/settings/team": "403",
  "/api/settings/team/recepcion": "sin-datos",
  "/api/settings/tiktok": "sin-datos",
  "/api/settings/vocabulario": "libre",
  "/api/settings/webhook": "403",
  "/api/settings/webhook/eventos": "403",
  "/api/settings/whatsapp": "403",
  // Sin las llaves de Meta es 404; con ellas, `{ ready, canManage: false }`.
  "/api/settings/whatsapp/embedded": "sin-datos",
  "/api/settings/whatsapp/revisar": "403",
  "/api/settings/whatsapp/routing": "403",
  "/api/settings/zoom": "403",
  "/api/templates": "403",
};

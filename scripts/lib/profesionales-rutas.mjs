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
  // 078 — la disponibilidad por fecha. Sin `profesionalId` (como la pide el guion) es 422, sin
  // datos de nadie; la de otro doctor es 403. El panel solo trae su propio perfil.
  "/api/agenda/disponibilidad": "sin-datos",
  "/api/agenda/disponibilidad/profesionales": "libre",
  // El catálogo de la agenda: lo lee quien agenda, sin datos de pacientes.
  "/api/agenda/especialidades": "libre",
  // 078 — los festivos del negocio: fecha y nombre.
  "/api/agenda/festivos": "libre",
  // Quién es la cuenta como profesional: solo `id` y `nombre`, o `null` sin vincular.
  "/api/agenda/mi-perfil": "libre",
  "/api/agenda/profesionales": "libre",
  "/api/agenda/salas": "libre",
  "/api/agenda/servicios": "libre",
  // 080 — agendar desde la semana es del personal: la cuenta del doctor no tiene `agenda.agendar`.
  "/api/agenda/ocupacion": "403",
  "/api/agenda/opciones-de-hora": "403",
  // Los pendientes son de quien opera la sede: el rol recibe la lista vacía.
  "/api/agenda/pendientes": "sin-datos",
  "/api/agenda/pendientes/cuenta": "sin-datos",
  // El horario de OTRO profesional: 403 (el propio se prueba aparte, `puedo: "propio"`).
  "/api/agenda/profesionales/[id]/franjas": "403",
  // La solicitud para resolverla es del supervisor; la doctora ve la suya dentro de su horario.
  "/api/agenda/solicitudes/[id]": "403",
  "/api/agent/brain-status": "403",
  // 076 — el banco de imágenes es de quien administra el agente (`agente.conocimiento.editar`).
  "/api/agent/imagenes": "403",
  "/api/agent/imagenes/[imagenId]/archivo": "403",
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
  "/api/contacts/[id]/start-conversation": "403",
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

/**
 * 075 · T49 (mutaciones) — Qué responde cada `POST`, `PUT`, `PATCH` y `DELETE`
 * de la API a la cuenta del doctor. La llave es `"METODO /api/ruta"`; las
 * mismas rutas que `RUTAS_ROL_PROFESIONAL` (sin `dev/`, `bot/`, `webhooks/` ni
 * `auth/` de nivel superior). La prueba `profesionales-rutas-rol.test.ts` la
 * compara con el disco: ni falta ni sobra una.
 *
 * La cuenta del doctor solo puede mutar tres cosas:
 *
 * - `"propia"`: el resultado de SUS citas (`PATCH /api/bookings/[id]` con
 *   `status`), SU disponibilidad (franjas y ausencias; lo que no tiene citas
 *   encima se aplica, lo demás queda como solicitud), retirar SU solicitud
 *   (`PATCH /api/agenda/solicitudes/[id]`: aprobar y rechazar son 403, y la
 *   de otro doctor también) y, fuera de esta lista, su cuenta (`/api/auth/*`,
 *   que no es de este directorio).
 * - `"403"`: todo lo demás. Responde 403, o 404 donde la ruta ya oculta así lo
 *   ajeno (un contacto, una conversación, una cita de otro doctor). Nunca 2xx
 *   y nunca 500, con un cuerpo válido mínimo.
 *
 * Dentro de `"propia"`, lo que NO es suyo también se cierra (la cita de otro
 * doctor, el horario de otro, mover o cancelar): lo prueban las secciones
 * `marcar` y `horario-propio` del guion de la cuenta.
 */
export const MUTACIONES_ROL_PROFESIONAL = {
  "POST /api/agenda/ausencias": "propia",
  "DELETE /api/agenda/ausencias/[id]": "propia",
  // 078 — sus fechas sueltas y sus días sin atender (las de otro doctor, 403).
  "POST /api/agenda/disponibilidad/fechas": "propia",
  "POST /api/agenda/disponibilidad/fechas/quitar": "propia",
  "POST /api/agenda/especialidades": "403",
  "DELETE /api/agenda/especialidades/[id]": "403",
  "PATCH /api/agenda/especialidades/[id]": "403",
  "PUT /api/agenda/especialidades/[id]/orden": "403",
  // 078 — los festivos son del negocio: el permiso va antes de leer el cuerpo.
  "PUT /api/agenda/festivos": "403",
  "PATCH /api/agenda/pendientes/[id]": "403",
  "POST /api/agenda/profesionales": "403",
  "PATCH /api/agenda/profesionales/[id]": "403",
  "PUT /api/agenda/profesionales/[id]/franjas": "propia",
  "POST /api/agenda/salas": "403",
  "PATCH /api/agenda/salas/[id]": "403",
  "PATCH /api/agenda/solicitudes/[id]": "propia",
  "POST /api/agenda/servicios": "403",
  "PATCH /api/agenda/servicios/[id]": "403",
  // 076 — el banco de imágenes: lo cierra la capacidad antes de leer el cuerpo.
  "PATCH /api/agent/imagenes/[imagenId]": "403",
  "DELETE /api/agent/imagenes/[imagenId]": "403",
  "POST /api/agent/imagenes/albumes": "403",
  "PATCH /api/agent/imagenes/albumes/[id]": "403",
  "DELETE /api/agent/imagenes/albumes/[id]": "403",
  "POST /api/agent/imagenes/albumes/[id]/imagenes": "403",
  "PUT /api/agent/profile": "403",
  "POST /api/agent/profile/preset": "403",
  "POST /api/bookings": "403",
  "PATCH /api/bookings/[id]": "propia",
  "PUT /api/calendar/recordatorios": "403",
  "PUT /api/calendar/settings": "403",
  "POST /api/contacts": "403",
  "PATCH /api/contacts/[id]": "403",
  "PATCH /api/contacts/[id]/sede": "403",
  "POST /api/contacts/[id]/start-conversation": "403",
  "POST /api/contacts/import": "403",
  "DELETE /api/conversations/[id]": "403",
  "PATCH /api/conversations/[id]": "403",
  "POST /api/conversations/[id]/messages": "403",
  "POST /api/conversations/[id]/messages/forward": "403",
  "POST /api/conversations/[id]/messages/forward-image": "403",
  "POST /api/conversations/[id]/messages/media": "403",
  "POST /api/conversations/[id]/messages/template": "403",
  "POST /api/conversations/[id]/notes": "403",
  "DELETE /api/conversations/[id]/notes/[noteId]": "403",
  "POST /api/conversations/[id]/oportunidad": "403",
  "POST /api/conversations/[id]/sede": "403",
  "POST /api/conversations/[id]/trabajo": "403",
  "POST /api/kb": "403",
  "DELETE /api/kb/[id]": "403",
  "PATCH /api/kb/[id]": "403",
  "POST /api/lab/runs": "403",
  "POST /api/lab/suggestions/apply": "403",
  "PATCH /api/pipeline/leads/[id]": "403",
  "POST /api/pipeline/stages": "403",
  "DELETE /api/pipeline/stages/[id]": "403",
  "PATCH /api/pipeline/stages/[id]": "403",
  "PUT /api/presencia": "403",
  "POST /api/presencia/finalizar": "403",
  "POST /api/quick-replies": "403",
  "DELETE /api/quick-replies/[id]": "403",
  "PATCH /api/quick-replies/[id]": "403",
  "POST /api/seed/demo": "403",
  "DELETE /api/settings/ai": "403",
  "PUT /api/settings/ai": "403",
  "POST /api/settings/ai/models": "403",
  "POST /api/settings/ai/test": "403",
  "PUT /api/settings/appearance": "403",
  "PUT /api/settings/branding": "403",
  "DELETE /api/settings/branding/favicon": "403",
  "PUT /api/settings/branding/favicon": "403",
  "DELETE /api/settings/capi": "403",
  "PUT /api/settings/capi": "403",
  "POST /api/settings/channels": "403",
  "DELETE /api/settings/google": "403",
  "PUT /api/settings/google": "403",
  "POST /api/settings/google/test": "403",
  "PUT /api/settings/instagram": "403",
  "PUT /api/settings/messenger": "403",
  "PUT /api/settings/operacion": "403",
  "POST /api/settings/sedes": "403",
  "DELETE /api/settings/sedes/[id]": "403",
  "PATCH /api/settings/sedes/[id]": "403",
  "POST /api/settings/team": "403",
  "DELETE /api/settings/team/[memberId]": "403",
  "PATCH /api/settings/team/[memberId]": "403",
  "PATCH /api/settings/team/[memberId]/estado": "403",
  "PATCH /api/settings/team/recepcion": "403",
  "PUT /api/settings/tiktok": "403",
  "PUT /api/settings/vocabulario": "403",
  "POST /api/settings/webhook": "403",
  "POST /api/settings/webhook/eventos": "403",
  "DELETE /api/settings/whatsapp": "403",
  "PUT /api/settings/whatsapp": "403",
  "POST /api/settings/whatsapp/embedded": "403",
  "PUT /api/settings/whatsapp/routing": "403",
  "POST /api/settings/whatsapp/test": "403",
  "DELETE /api/settings/zoom": "403",
  "PUT /api/settings/zoom": "403",
  "POST /api/settings/zoom/test": "403",
  "POST /api/templates": "403",
  "POST /api/templates/sync": "403",
};

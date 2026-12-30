# Contrato: Canal SSE de la bandeja

Ruta `GET /api/events`, autenticada por sesión. Los datos de hilos se filtran por organización y tramo visible. Las citas se filtran por el ámbito del contacto.
`export const dynamic = 'force-dynamic'`.

Headers de respuesta (obligatorios, exactos):

```
Content-Type: text/event-stream
Cache-Control: no-cache, no-transform
X-Accel-Buffering: no
Connection: keep-alive
```

- **Heartbeat**: cada ~25 s, en un solo bloque, el comentario `: ping` (mantiene vivo el
  stream detrás de Caddy/Traefik y proxies intermedios) **y** el evento `ping` con
  `data: {}` (es lo que el navegador sí entrega a la página). Ver
  [077 § 3](../../077-correcciones-piloto-oral10/contracts/correcciones-piloto.md#3-get-apievents--el-latido-también-es-un-evento).
- **Eventos** (`event: <tipo>`, `data: <json>`, `id: <epoch_ms>`):
  - `message.new` — `{ conversationId, message: {...} }` (nunca de conversaciones `is_test`)
  - `message.status` — `{ conversationId, messageId, status }`
  - `conversation.updated` — `{ conversation: {...} }` (handoff, unread, last_message_at)
  - **068** `conversation.scope` — `{ conversationId }`. Un traslado invalida el hilo y los borradores locales. El cliente relee la conversación con sus permisos actuales.
  - **068** `access.changed` — `{}`. Invalida la lista, el hilo, los borradores y los avisos locales tras cambiar el alcance del miembro.
  - `lab.run` — `{ runId, status, progress: {done, total}, score? }`
  - **050** `note.new` — `{ conversationId, note: NotaDto }`: una nota interna nueva
    (la escribe el equipo; el cliente nunca la ve). El campo `note.puedeBorrar` viene
    calculado para el autor: quien la recibe relee `GET /api/conversations/{id}/notes`.
  - **050** `note.deleted` — `{ conversationId, noteId }`.
- **Catch-up**: el cliente manda `Last-Event-ID` (o el front refetch desde su último
  `last_message_at`) al reconectar; el servidor NO garantiza replay — el cliente hace
  refetch de conversaciones/mensajes con `since=<timestamp>` al evento `open` tras una
  reconexión. EventSource reconecta solo (retry por defecto).
- **Bus interno**: EventEmitter in-process por organización (`server/events`); publicar
  tras commit de BD.

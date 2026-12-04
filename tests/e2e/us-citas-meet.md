# E2E — Citas con o sin Meet, detalles del evento y sincronización (069)

Guion de comportamiento observable. Automatizado en
`scripts/e2e-citas-meet.mjs`: con la app viva y los mocks encendidos,
`pnpm test:e2e:citas-meet` lo conduce (API + Playwright) y sale distinto de
cero si algo falla. Cubre las tareas C09, C10, C02a, C02b, C03a, C03b, C04a,
C04b, C04c, C05a, C05b, C05c, C06a, C06b, C06c, C07 y C08c de
[specs/069-citas-bajas-edicion](../../specs/069-citas-bajas-edicion/tasks.md).
C08a y C08b (la herramienta de Nea y la prueba con el cerebro desplegado) no
se pueden automatizar aquí: este guion solo fija el contrato del CRM que Nea
consume (omitir `includeGoogleMeet` y `false` explícito).

**Preparación**: app en `localhost` con `AGENDA=on`, `WA_MOCK_ENABLED=true`,
`META_GRAPH_BASE_URL` → `…/api/dev/wa-mock/graph`, `GOOGLE_CAL_BASE_URL` y
`GOOGLE_OAUTH_BASE_URL` → `…/api/dev/google-mock`, `BOT_API_KEY`, y una base
SIN organización (el registro público se cierra con la primera). El guion crea
al propietario, un supervisor y un operador, y una segunda organización de
control directamente en la base. Lee el estado del Google de mentira en
`/api/dev/google-mock/_state` (eventos con campos, conferencia pedida, invitados,
`inserts`, `conflicts`). `_config` admite `fallarAntesDeCrear: n` y
`perderRespuesta: n` («creado, respuesta perdida») para el camino infeliz.

---

## Con `AGENDA` apagada (segunda ejecución, `AGENDA=off`)

1. `GET`/`POST /api/bookings`, `PATCH /api/bookings/{id}`, `GET`/`PUT
   /api/calendar/settings` y `GET /api/calendar/availability` son **404**.
2. `POST` y `PATCH /api/bot/bookings` son **404**.

## C09 / C10 — el valor por defecto es del propietario

1. Una instalación Google arranca en «Con Meet» (`googleMeetPorDefecto: true`).
2. El propietario lo pasa a «Sin Meet» y lo relee. Supervisor y operador reciben
   **403** al intentar cambiarlo; el valor queda; la segunda organización
   conserva el suyo. Un valor no booleano es 422.
3. En Ajustes → Agenda (solo con Google) el control «Con Meet / Sin Meet» se
   guarda y sobrevive a recargar; cambiar otro ajuste lo conserva y no toca las
   citas anteriores. El operador no ve la pantalla (404).

## C03a — el Google de mentira

1. Crear dos eventos directamente: solo el que pidió conferencia (cuerpo +
   `conferenceDataVersion=1`) obtiene enlace en lecturas repetidas.
2. `_state` expone resumen, descripción, ubicación, conferencia pedida,
   invitados y `sendUpdates`. Un id propio se respeta, repetirlo da 409 y uno
   fuera de `[a-v0-9]{5,1024}` da 400.

## C02a / C02b / C03b — modalidad, textos y evento

1. Matriz (predeterminado → petición → guardado): sí/omitida → con Meet;
   no/omitida → sin Meet; sí/false → sin Meet; no/true → con Meet. El mock sube
   un evento por reserva y la conferencia se pide solo con Meet.
2. «Control», «Consultorio 2» y «Traer documento» se guardan, se releen y
   coinciden en el evento; sin Meet: sin enlace, sin enlace pendiente, sin
   entrega pendiente, sincronizada, cero invitados y sin `sendUpdates`. La
   identidad del evento es `sha256(id de la cita)` y es la que Google guarda.
3. Título vacío usa «Cita — nombre»; ubicación y descripción vacías se omiten.
4. Título/ubicación de 201 caracteres, modalidad de texto, o una opción Meet
   explícita (true o false) con Zoom: **422**, el horario sigue libre y no hay
   cita ni evento.

## C04a / C04b / C04c — Calendar falla

1. `fallarAntesDeCrear`: la reserva (201) existe con `calendarSyncPending`,
   enlace nulo, sin enlace pendiente y sin entrega; el mock no tiene evento.
   «Enviar enlace» no aplica. `retry_sync` la sincroniza (evento +1) y ya no es
   reintentable (422).
2. `perderRespuesta`: el contador sube uno aunque el cliente vea el fallo; el
   evento sigue consultable. Un primer reintento con Google caído la deja
   pendiente; el segundo recibe 409, recupera el MISMO id y la deja
   sincronizada. El contador queda en inicial + 1 y no hubo envíos de enlace.

## C05 — el diálogo del hilo (operador)

1. El operador lee conector y valor por defecto en `GET
   /api/calendar/availability` (`opciones`) y sigue con 403 en
   `/api/calendar/settings`.
2. «Añadir Google Meet» empieza con el valor del propietario; activarlo crea
   una cita con Meet aunque el negocio esté en «Sin Meet». La cita siguiente
   vuelve a empezar con el valor del propietario y los campos vacíos.
3. Con título, ubicación y descripción escritos, otra sesión ocupa el horario:
   el aviso aparece, los textos siguen en el diálogo y, tras elegir otro
   horario, el evento confirmado trae los tres.

## C06 — Citas

1. La ficha sin Meet muestra título, ubicación, descripción y «Sin
   videollamada», y nunca «Enlace pendiente» ni «Enviar enlace». La ficha con
   Meet aún pendiente muestra «Enlace pendiente»; «Reintentar enlace» trae el
   enlace del mismo evento y «Enviar enlace al cliente» lo manda una vez.
2. Con Calendar caído, la ficha dice «falta sincronizar Calendar» y ofrece
   «Reintentar sincronización»; al reintentar el aviso desaparece y el evento
   existe una vez.
3. Reprogramar actualiza el mismo evento (misma identidad, sin conferencia,
   contador sin cambio); cancelar elimina ese ID una vez; repetir es 200.

## C07 — el cerebro (`POST /api/bot/bookings`)

1. Omitir `includeGoogleMeet` aplica el valor del negocio; el valor contrario
   explícito (true o false) prevalece; `null` equivale a omitido. Título,
   ubicación y descripción llegan al evento sin invitados.
2. Título de 201 caracteres o modalidad de texto: 422 y el horario sigue
   ofrecido. Un horario no ofrecido: 409 `slot_not_offered`, sin cita ni evento.
   Sin la llave: 401.

## C08c — aislamiento del Laboratorio

1. Con AGENDA activa, una cita de una conversación `is_test` se crea (201) pero
   el mock no recibe ni siquiera un intento (`inserts` y eventos sin cambio) y
   la cita no guarda identidad de evento ni sincronización pendiente.
2. Ningún evento de citas de la corrida tuvo invitados ni `sendUpdates`.

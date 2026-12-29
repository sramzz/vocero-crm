# 077 — Contrato: lo que cambia para el cerebro y para el tiempo real

Spec: [../spec.md](../spec.md) · Plan: [../plan.md](../plan.md) ·
Encargo de Nea: [../nea.md](../nea.md)

Todo es **aditivo**. Ninguna respuesta de hoy pierde ni cambia una llave.
Enmienda al contrato de la 075
([agenda-profesionales.md](../../075-agenda-por-profesional/contracts/agenda-profesionales.md),
§ 1.1 y § 1.3) y al del canal SSE
([sse.md](../../001-vocero-core/contracts/sse.md)).

Los errores usan la forma de siempre:
`{ "error": { "code": "…", "message": "…" } }`.

## 0. Cuándo existe cada cosa

| Estado | § 1 (`especialidad`, `ofertaVigente`) | § 2 (`servicioId` al reservar) | § 3 (evento `ping`) |
|---|---|---|---|
| `AGENDA` apagada | no hay `booking` | la ruta responde 404, como hoy | existe |
| `AGENDA` encendida y modo por profesional apagado (bandera `PROFESIONALES` o interruptor) | **no aparecen** | **se ignora** | existe |
| modo por profesional encendido | aparecen | se comprueba | existe |

## 1. `GET /api/bot/context` — dos llaves nuevas dentro de `booking`

```json
{
  "booking": {
    "timezone": "America/Bogota",
    "agendas": [
      { "id": "prof_a1", "name": "Dra. Ruiz", "description": "Diseño de sonrisa, Odontología general · Poblado" }
    ],
    "servicios": [
      { "id": "srv_v1", "name": "Valoración", "description": "Primera visita o cuando no está claro qué necesita.", "durationMinutes": 30, "bookable": true, "default": true, "especialidad": null },
      { "id": "srv_d1", "name": "Diseño de sonrisa", "description": null, "durationMinutes": 60, "bookable": true, "default": false, "especialidad": { "id": "esp_s1", "name": "Diseño de sonrisa" } }
    ],
    "agendaHabitual": null,
    "ofertaVigente": { "servicio": { "id": "srv_d1", "name": "Diseño de sonrisa", "durationMinutes": 60 } },
    "next": null,
    "unresolved": null,
    "lastClosed": null
  }
}
```

### 1.1 `servicios[].especialidad`

- `{ "id", "name" }`: la especialidad que debe tener quien atiende ese
  servicio. El mismo `name` aparece en `agendas[].description` de los
  profesionales que la tienen: así el cerebro puede ir de «quiero cita con el
  especialista en X» a un servicio.
- `null`: el servicio no pide especialidad (lo atiende cualquiera).
- La llave está **siempre** en cada servicio cuando `servicios` existe.

### 1.2 `ofertaVigente`

De qué servicio son las horas que esta conversación tiene ofrecidas ahora
mismo (las últimas que devolvió `GET /api/bot/availability` y que
`POST /api/bot/bookings` aceptaría).

| Valor | Cuándo |
|---|---|
| `{ "servicio": { "id", "name", "durationMinutes" } }` | hay horas ofrecidas que aún no pasaron y su servicio sigue activo |
| `null` | no hay horas ofrecidas (o ya pasaron todas), la oferta es de antes de encender el modo (no recuerda servicio), o su servicio ya no está activo |
| la llave **falta** | modo por profesional apagado, o el CRM no pudo leer la oferta |

Para qué sirve: un cerebro que no guarda el servicio de lo que ofreció puede
repetir la consulta de horarios con el mismo `servicioId` (por ejemplo, al
cambiar de día), en vez de omitirlo y recibir horas del servicio por defecto.

La oferta se borra al reservar: después de un `201`, `ofertaVigente` es
`null`.

## 2. `POST /api/bot/bookings` — `servicioId` opcional

Petición (lo nuevo es `servicioId`):

```json
{ "conversationId": "cv_…", "startUtc": "2027-01-12T15:00:00.000Z", "servicioId": "srv_d1" }
```

| `servicioId` | Resultado |
|---|---|
| falta, es `null`, es una cadena vacía o de espacios, o no es texto | cuenta como ausente. Lo de hoy: la cita toma el servicio de la oferta |
| igual al de la oferta | lo de hoy: `201` |
| distinto del de la oferta (también un id inventado o larguísimo) | **`409 servicio_distinto`**: no se crea la cita y la oferta **no cambia** |
| cualquier valor, con el modo por profesional apagado | se ignora |
| cualquier valor, y la hora ofrecida no recuerda servicio (oferta de antes de encender el modo) | no se compara: lo de hoy |

Ningún cuerpo que hoy es válido pasa a ser un `422`: el campo nunca se valida
como parte del esquema, solo se lee (como `leerId` en
`GET /api/bot/availability`). El valor se compara en memoria con el de la
oferta: nunca llega a una consulta.

Orden de las comprobaciones: primero que la hora esté ofrecida
(`409 slot_not_offered`), después el servicio (`409 servicio_distinto`),
después que siga libre (`409 slot_taken`).

El `409 servicio_distinto`:

```json
{
  "error": {
    "code": "servicio_distinto",
    "message": "Ese horario se ofreció para otro servicio, no para el que mandas. Vuelve a consultar los horarios con el servicio correcto."
  },
  "slots": [
    { "startUtc": "2027-01-12T15:00:00.000Z", "label": "mar 12 ene, 10:00", "agenda": { "id": "prof_a1", "name": "Dra. Ruiz" }, "lugar": { "name": "Poblado", "address": "Cra 43A # 1-50, Medellín", "mapsUrl": "https://maps.app.goo.gl/…" } }
  ]
}
```

- `slots` es **lo que sí está ofrecido** (igual que en `slot_not_offered`),
  con la forma de siempre: `startUtc`, `label`, `agenda`, `lugar`. Nunca los
  ids internos de la oferta.
- El mensaje es fijo y no nombra el servicio: de qué servicio es la oferta lo
  dice `booking.ofertaVigente` (§ 1.2).
- Qué hace el cerebro: vuelve a `GET /api/bot/availability` con el
  `servicioId` correcto y ofrece esas horas. No reintenta la misma reserva.
- `servicioId` **no elige** el servicio: solo lo confirma. El servicio se
  elige al consultar horarios.

`PATCH /api/bot/bookings` (mover) **no cambia**: no acepta `servicioId`; la
cita conserva su tipo. `agendaId` en el cuerpo de `POST` o `PATCH` se sigue
ignorando.

## 3. `GET /api/events` — el latido también es un evento

Cada ~25 s el servidor manda, en un solo bloque:

```
: ping
event: ping
data: {}

```

- La primera línea es el comentario de siempre (mantiene vivo el flujo detrás
  de Caddy/Traefik): quien lo lea a mano lo sigue viendo.
- `event: ping` es nuevo: el navegador sí se lo entrega a la página, que así
  sabe que la conexión sigue viva.
- El evento no lleva `id` (no mueve `Last-Event-ID`) y `data` es `{}`.
- Una página que no reciba **ninguna** señal (un evento cualquiera o un
  `ping`) durante 70 s da la conexión por muerta, abre otra y relee la lista.

Este canal es de la sesión del navegador, no del cerebro: no está en
`docs/openapi.json`.

## 4. Compatibilidad

| Quién | Con qué | Qué pasa |
|---|---|---|
| Cerebro de hoy (no conoce la 077) | CRM con la 077 | Recibe dos llaves que no lee; no manda `servicioId`; todo igual. |
| Cerebro con el encargo de [nea.md](../nea.md) | CRM sin la 077 | No recibe `especialidad` ni `ofertaVigente`: se comporta como hoy en eso. Manda `servicioId` al reservar y el CRM lo ignora (hoy ya ignora las llaves que no conoce). |
| Página abierta de antes del despliegue | servidor nuevo | Recibe `ping` y no lo escucha: igual que hoy. |
| Página nueva | servidor de antes (unos segundos durante el despliegue) | No recibe `ping`: a los 70 s reabre la conexión, que ya cae en el servidor nuevo. |

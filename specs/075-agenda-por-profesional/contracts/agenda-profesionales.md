# Contrato de API 075 — Agenda por profesional

[Spec](../spec.md) · [Plan](../plan.md) · [Modelo de datos](../data-model.md)

Extiende el contrato de la 015
([contracts/agenda.md](../../015-motor-agenda-universal/contracts/agenda.md)).
Todo lo que ese documento dice sigue valiendo: errores anidados
(`{"error":{"code","message"}}`), `slots` como hermano en los `409`, instantes
en UTC con `Z`, crear responde `201` y mover `200`.

## 0. Cuándo existe cada cosa

| Estado | Rutas nuevas (`/api/agenda/*`, `/api/settings/vocabulario`) | Campos nuevos en rutas que ya existen |
|---|---|---|
| `AGENDA` apagada | 404 | las rutas no existen |
| `AGENDA` encendida, `PROFESIONALES` apagada | **404** | no aparecen (salvo las dos lecturas de abajo); los parámetros nuevos se ignoran |
| las dos encendidas, interruptor apagado («modo de hoy») | existen (para cargar el catálogo) | no aparecen (salvo las dos lecturas de abajo); los parámetros nuevos se ignoran |
| las dos encendidas, interruptor encendido («modo por profesional») | existen | aparecen |

**Las dos lecturas que siempre traen llaves nuevas.** Sea cual sea el estado
(también con la bandera o el interruptor apagados), dos lecturas añaden llaves
con un valor neutro; son aditivas y quien las ignora no nota nada:

- `GET /api/bookings` (y `GET /api/bookings/{id}`): cada cita trae siempre
  `profesional: null`, `sala: null`, `servicio: null`, `limpiezaMinutos: 0` y
  `puedoGestionar: false` mientras no haya nada que mostrar. Lo que **sí**
  depende del estado es `recursos` (§ 3.5) y los valores reales.
- `GET /api/calendar/settings`: `settings` trae siempre `agendarPorProfesional`
  (`false`), `reglaProfesional` (`"orden"`) y `avisosAutomaticos` (`false`). Lo
  que **sí** depende de la bandera es la llave `profesionales` (§ 3.6): sin la
  bandera, no aparece.

En las demás rutas existentes (disponibilidad, `/api/bot/*`, contactos…) las
llaves nuevas **no aparecen** hasta que el modo por profesional esté
encendido. Hay tres excepciones, todas con la **bandera** encendida y el
interruptor apagado (con la bandera apagada no aparece nada de esto):
`opciones` de `GET /api/calendar/availability` trae `modoProfesional: false`,
`servicios: []` y `profesionales: []` (§ 3.1); `ajustes` de
`GET /api/calendar/recordatorios` trae `plantillaCambioProfesionalId` y
`variablesCambioProfesional` (§ 3.7); y los permisos de gestión por sede
(`puedoGestionar`, el supervisor que mueve o cancela las citas de sus sedes
sin llevar el chat) dependen de la bandera, no del interruptor.

En cada ruta nueva de sesión la bandera es la primera línea del handler,
dentro de `withAuth`, igual que en `/api/bookings`:

```ts
if (!profesionalesEnabled()) return profesionalesDisabledResponse();
```

Sin sesión, 401; con sesión y la bandera apagada, 404. (En `/api/bot/*` la
bandera `AGENDA` se sigue evaluando antes que la llave, como hoy.)

**Lo que ocupa el modo de hoy.** Con la bandera encendida y el interruptor
apagado se pueden cargar ausencias de un doctor y consultorios fuera de
servicio (son bloques con `profesional_id` o `sala_id`). La disponibilidad
«de siempre» (`GET /api/calendar/availability`, `/api/bot/availability`,
reservar y mover) **no cuenta esos bloques**: son de un recurso, no del
negocio, y quitarían huecos a una agenda que no conoce doctores ni salas.
Las citas con doctor sí ocupan, y un bloqueo sin doctor ni sala sigue
cerrando la hora a todos.

`PATCH /api/settings/sedes/{id}` es la excepción: existe siempre (la dirección
de la sede sirve a los recordatorios aunque no haya profesionales).

---

## 1. Superficie del cerebro (`X-API-Key: BOT_API_KEY`)

Todo es **aditivo**. Un cerebro que ignora los campos nuevos sigue agendando:
el CRM usa el servicio por defecto y elige al profesional.

### 1.1 `GET /api/bot/context` → `booking`

Con el modo por profesional, `booking` gana tres llaves. Con el modo de hoy,
**faltan** (ni `null` ni vacías). Desde la 077, cada servicio trae además
`especialidad` y `booking` trae `ofertaVigente`: ver
[077 § 1](../../077-correcciones-piloto-oral10/contracts/correcciones-piloto.md).
`servicios` trae los servicios activos **que no están ocultos al agente**
(enmendado por la 079).

```json
{
  "booking": {
    "timezone": "America/Bogota",
    "agendas": [
      { "id": "prof_a1", "name": "Dra. Ruiz", "description": "Diseño de sonrisa, Odontología general · Poblado" },
      { "id": "prof_b2", "name": "Dr. Gómez", "description": "Diseño de sonrisa, Endodoncia · Laureles, Poblado" }
    ],
    "servicios": [
      { "id": "srv_v1", "name": "Valoración", "description": "Primera visita o cuando no está claro qué necesita.", "durationMinutes": 30, "bookable": true, "default": true },
      { "id": "srv_e1", "name": "Endodoncia", "description": null, "durationMinutes": 90, "bookable": false, "default": false }
    ],
    "agendaHabitual": { "id": "prof_a1", "name": "Dra. Ruiz" },
    "next": { "…": "lo de hoy", "agenda": { "id": "prof_a1", "name": "Dra. Ruiz" }, "servicio": { "id": "srv_v1", "name": "Valoración" }, "lugar": { "name": "Poblado", "address": "Cra 43A # 1-50, Medellín", "mapsUrl": "https://maps.app.goo.gl/…" } },
    "unresolved": null,
    "lastClosed": null
  }
}
```

- `agendas`: los profesionales **activos**, en el orden del negocio.
  `description` = sus especialidades separadas por coma, ` · `, y las sedes
  donde atiende; unas y otras **por orden alfabético**. Sin especialidades ni
  sedes, `""`; sin especialidades pero con sedes, `"· Poblado"` (el separador
  queda por delante, para que una sede no se lea como especialidad).
- `servicios`: los **activos**, en su orden. `bookable: false` ⇒ el cerebro no
  lo agenda: pasa la conversación al equipo. Exactamente uno trae
  `default: true`. `description` es `null` si no tiene o está en blanco.
- `agendaHabitual`: quien atendió al contacto la última vez, o `null` (también
  `null` si esa persona ya no atiende: solo se nombra a quien está en
  `agendas`).
- En `next` y `unresolved`: `agenda`, `servicio` y `lugar` son `null` si la
  cita no tiene profesional (cita anterior a la feature). `sede` (el nombre,
  como texto) sigue igual. `lugar.address` y `lugar.mapsUrl` pueden ser
  `null`.

### 1.2 `GET /api/bot/availability`

Parámetros nuevos, todos opcionales:

| Parámetro | Qué es | Si falta |
|---|---|---|
| `servicioId` | un `id` de `booking.servicios` | el servicio por defecto |
| `agendaId` | un `id` de `booking.agendas`: la persona pidió a ese profesional | regla M2 (habitual, luego la del negocio) |
| `cualquierProfesional` | `true` o `1`: la persona quiere algo antes y acepta a otro | `false` |

Respuesta en el modo por profesional (lo nuevo marcado con `←`):

```json
{
  "slots": [
    {
      "startUtc": "2027-01-12T15:00:00.000Z", "endUtc": "2027-01-12T15:30:00.000Z",
      "label": "mar 12 ene, 10:00", "dayIso": "2027-01-12",
      "dayLabel": "martes, 12 de enero", "time": "10:00",
      "agenda": { "id": "prof_a1", "name": "Dra. Ruiz" },
      "lugar": { "name": "Poblado", "address": "Cra 43A # 1-50, Medellín", "mapsUrl": "https://maps.app.goo.gl/…" }
    }
  ],
  "diasConAgenda": ["2027-01-12"],
  "query": {
    "date": null, "status": null, "coveredUntil": "2027-01-14", "horizonEnd": "2027-01-19", "perDay": 3,
    "servicio": { "id": "srv_v1", "name": "Valoración", "durationMinutes": 30 },
    "agendaPreferida": { "id": "prof_a1", "name": "Dra. Ruiz", "motivo": "habitual" },
    "motivoVacio": null
  }
}
```

Reglas:

- Cada hora trae **un** profesional. `endUtc − startUtc` es la duración del
  servicio, no el paso de la agenda.
- `query.agendaPreferida`: `null` si no hay preferido. `motivo` es `"pedido"`
  (vino `agendaId`) o `"habitual"`.
- Con preferido y sin `cualquierProfesional`, **todas** las horas son de ese
  profesional.
- `query.motivoVacio` explica un `slots: []` que no es «agenda llena»:

| `motivoVacio` | Qué pasó | Qué hace el cerebro |
|---|---|---|
| `null` | hay horas, o simplemente no queda ninguna | lo de siempre |
| `"servicio_invalido"` | `servicioId` no existe o está inactivo | vuelve a leer el contexto; no inventes ids |
| `"servicio_solo_personal"` | ese servicio lo agenda el equipo | traspaso |
| `"profesional_no_apto"` | `agendaId` no existe, está inactivo o no hace ese servicio | dilo y ofrece sin `agendaId` |

- Con `motivoVacio` distinto de `null`, la respuesta es `200`, `slots: []`, y
  **no se toca la oferta vigente**. Un `servicioId` o `agendaId` que no existe
  se trata igual aunque sea un texto cualquiera (vacío cuenta como ausente;
  larguísimo, con símbolos o de otra organización no existen): jamás un `5xx`.
  `date` mal formada o imposible sigue siendo `422 invalid_body`; un día fuera
  de lo agendable (`past`, `beyond_horizon`) responde `200` con `slots: []` y
  `motivoVacio: null`, y `query.status` lo explica.
- La oferta que se guarda recuerda, por cada hora, profesional, servicio y
  sede. Es lo que usa la reserva.
- `date`, `limit`, `perDay`, `days` y `query.status` funcionan igual que hoy.
  `status: "closed"` sigue queriendo decir que el **negocio** no abre ese día;
  si abre pero ningún profesional atiende ese servicio, es `"full"`.
- Otra sede (O1): se devuelven primero las horas de la sede de la
  conversación; solo si no hay ninguna en la ventana, las de otras sedes. Por
  eso `lugar` va en cada hora. **Toda hora que se ofrece se puede reservar**,
  también la de otra sede y también si se pidió con `date` (un solo día).

En el modo de hoy la respuesta es **exactamente** la de la 015: sin `agenda`,
sin `lugar`, y `query` sin las tres llaves nuevas.

### 1.3 `POST /api/bot/bookings` y `PATCH /api/bot/bookings`

El cerebro manda `conversationId` y `startUtc`; el profesional, el servicio y
la sede salen de la oferta guardada. Un `agendaId` en el cuerpo se ignora.
Desde la 077, un `servicioId` en el `POST` se comprueba: si no es el de la
oferta, `409 servicio_distinto` y no se reserva (en el `PATCH` se ignora); ver
[077 § 2](../../077-correcciones-piloto-oral10/contracts/correcciones-piloto.md).

La respuesta (`201` al crear, `200` al mover) gana tres llaves **cuando la
cita tiene profesional**; si no, faltan:

```json
{
  "bookingId": "bk_…", "meetingLink": null, "linkPending": false,
  "calendarSyncPending": false, "includeGoogleMeet": null,
  "label": "mar 12 ene, 10:00",
  "agenda": { "id": "prof_a1", "name": "Dra. Ruiz" },
  "servicio": { "id": "srv_v1", "name": "Valoración" },
  "lugar": { "name": "Poblado", "address": "Cra 43A # 1-50, Medellín", "mapsUrl": "https://maps.app.goo.gl/…" }
}
```

Errores: los de hoy. Lo que cambia es **cuándo** ocurre `slot_taken`:

| Caso | Código | `slots` |
|---|---|---|
| A esa hora ese profesional ya no puede, o no queda sala | `409 slot_taken` | alternativas del **mismo servicio**, con `agenda` y `lugar`, ya guardadas como oferta. En `PATCH` esto es nuevo: hoy (y en el modo de hoy) mover responde `slots: []`. |
| La hora no se ofreció | `409 slot_not_offered` | lo ofrecido, con `agenda` y `lugar` |

Cada elemento de `slots` en un `409` es `{ "startUtc", "label" }` y, con el
modo por profesional, además `agenda: { id, name }` y
`lugar: { name, address, mapsUrl }` (los mismos de `GET /api/bot/availability`).
**Nunca** trae los ids internos de la oferta (`profesionalId`, `servicioId`,
`sedeId`). Con el modo apagado son solo `startUtc` y `label`, como siempre.

El CRM **nunca** cambia de profesional en silencio: si el de la oferta ya no
puede, responde `slot_taken`.

`PATCH` mueve la próxima cita: la hora nueva debe estar ofrecida, y la cita
toma el profesional de **esa** oferta. Para ofrecer primero al mismo
profesional, el cerebro pide las horas con `agendaId` = `booking.next.agenda.id`
(o sin `agendaId`: el habitual ya gana).

---

## 2. Superficie interna (sesión)

Convenciones para todas las rutas de esta sección:

- `withAuth` de `src/lib/api.ts`; cuerpo validado con Zod y `parseBody`.
- Sin permiso: `403 forbidden`. Recurso que no existe **o** que no es de la
  organización: `404 not_found`.
- Los permisos son los de [plan.md § 7](../plan.md#7-permisos).
- Los tipos `…Dto` están en `src/lib/agenda-profesionales.ts`
  ([data-model.md § 5](../data-model.md)); `SolicitudDto` (§ 2.7) y
  `PendienteDto` ([plan § 8](../plan.md#pendientests)) se declaran ahí
  también.

### 2.1 Especialidades

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/agenda/especialidades` | — | `200 { "especialidades": EspecialidadDto[] }` (orden alfabético) |
| `POST /api/agenda/especialidades` | `{ "nombre" }` | `201 { "especialidad": EspecialidadDto }` · `409 duplicada` |
| `PATCH /api/agenda/especialidades/{id}` | `{ "nombre" }` | `200 { "especialidad" }` · `409 duplicada` |
| `DELETE /api/agenda/especialidades/{id}` | — | `200 { "ok": true }` · `409 en_uso` si la tiene un profesional o un servicio |

Leer: cualquier sesión. Escribir: `puedeConfigurarCatalogo`.

### 2.2 Profesionales

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/agenda/profesionales` | — | `200 { "profesionales": ProfesionalDto[] }` — solo activos, por `orden` |
| `GET /api/agenda/profesionales?todos=1` | — | igual, con los inactivos al final. Exige `puedeConfigurarCatalogo` (si no, `403`) |
| `POST /api/agenda/profesionales` | `{ "nombre", "especialidadIds": string[], "orden"?: number, "memberId"?: string \| null }` | `201 { "profesional": ProfesionalDto }` |
| `PATCH /api/agenda/profesionales/{id}` | cualquiera de: `nombre`, `especialidadIds`, `orden`, `memberId`, `activo`, `confirmarConCitas` | `200 { "profesional" }` |

Errores de escritura:

| Código | HTTP | Cuándo |
|---|---|---|
| `duplicado` | 409 | ya hay un profesional con ese nombre |
| `especialidad_invalida` | 422 | un id de `especialidadIds` no existe |
| `cuenta_invalida` | 422 | `memberId` no es de la organización, su rol no es `profesional`, o la cuenta está desactivada o retirada |
| `cuenta_en_uso` | 409 | esa cuenta ya está vinculada a otro profesional |
| `forbidden` | 403 | cambia `memberId` alguien sin `equipo.editar` (solo el propietario vincula cuentas) |
| `con_citas` | 409 | `activo: false` con citas por venir y **sin** `confirmarConCitas: true`. Cuerpo: `{ "error": {…}, "citas": 3 }` |
| `limite` | 409 | ya hay 60 activos |

`ProfesionalDto.cuenta.nombre` es el nombre del usuario vinculado.

**Baja de un profesional (spec C6).** `{ "activo": false, "confirmarConCitas": true }`
lo desactiva aunque tenga citas por venir. Las citas no cambian: siguen
agendadas con él y se cuentan en `citasDeInactivos` (§ 2.8) hasta que alguien
las pase a otro profesional o las cancele. Desde ese momento: no sale en
`agendas` del contexto del cerebro ni en ninguna hora ofrecida; su solicitud
de cambio abierta queda `retirada`; su cuenta deja de ver citas
(`GET /api/agenda/mi-perfil` → `null`); y mover una de sus citas busca
cualquier profesional apto. `{ "activo": true }` lo devuelve con su horario.

### 2.3 Horario de un profesional

`GET /api/agenda/profesionales/{id}/franjas`

```json
{
  "profesional": { "id": "prof_a1", "nombre": "Dra. Ruiz" },
  "franjas": [ { "dia": "mon", "inicio": "08:00", "fin": "12:00", "sedeId": "sede_1", "servicioIds": null } ],
  "ausencias": [ { "id": "bk_…", "desdeUtc": "…", "hastaUtc": "…", "motivo": "Congreso" } ],
  "solicitud": null,
    "fueraDelHorarioDelNegocio": [ { "dia": "sat", "inicio": "07:00", "fin": "08:00" } ],
  "timezone": "America/Bogota",
  "puedo": "directo"
}
```

- `ausencias`: las futuras (bloqueos con ese profesional, `agendada`).
- `solicitud`: la pendiente, o `null`. Forma: `SolicitudDto` (§ 2.7).
- `fueraDelHorarioDelNegocio`: los tramos de las franjas que caen fuera del
  horario de Ajustes → Agenda (regla D4). Solo informa.
- `timezone`: la zona de la agenda, para convertir fechas de ausencias.
- `puedo`: `"directo"` (configura), `"propio"` (es su horario) — lo devuelve
  `puedeEditarHorario`. Con `"no"`, la ruta responde `403`.

`PUT /api/agenda/profesionales/{id}/franjas` — cuerpo `{ "franjas": FranjaDto[] }`
(reemplaza el horario entero).

| Resultado | HTTP | Cuerpo |
|---|---|---|
| Aplicado | `200` | `{ "estado": "aplicado" }` |
| Deja citas fuera | `202` | `{ "estado": "pendiente", "solicitudId": "sol_…", "afectadas": 2 }` |
| Franjas mal | `422 franjas_invalidas` | el mensaje dice cuál |
| Ya hay una solicitud | `409 ya_hay_solicitud` | — |

`PUT …/franjas?simular=1` — mismo cuerpo, **no escribe nada**:
`200 { "afectadas": [ { "bookingId", "label", "contactoNombre", "servicioNombre" } ] }`.
La pantalla lo usa para avisar antes de guardar.

### 2.4 Ausencias

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `POST /api/agenda/ausencias` | `{ "profesionalId", "desdeUtc", "hastaUtc", "motivo"?: string }` | igual que el `PUT` de franjas: `200 aplicado` · `202 pendiente` · `422 rango_invalido` · `409 ya_hay_solicitud` |
| `POST /api/agenda/ausencias?simular=1` | igual | `200 { "afectadas": […] }` |
| `DELETE /api/agenda/ausencias/{bookingId}` | — | `200 { "ok": true }` — cancela ese bloqueo |

`rango_invalido`: `hastaUtc <= desdeUtc`, más de 31 días, ya pasó entero, o una
fecha que no es un instante válido (ISO 8601, un día que existe, año de 2000 a
2100: `+010000-01-01…` y `9999-12-31…` también). Las demás rutas que reciben un
instante de la 075 (`startUtc` de un bloqueo con `salaId` y de `reschedule` con
`profesionalId`) responden `422 invalid_body`.
Una ausencia es **una** fila de `booking` (`kind = 'block'`) que puede durar
días: quien lee citas por rango debe buscar por solapamiento, no por fecha de
inicio.

### 2.5 Salas

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/agenda/salas` | — | `200 { "salas": SalaDto[], "limpiezaPorDefecto": 10 }` — activas, por sede y `orden` |
| `GET /api/agenda/salas?todas=1` | — | con las inactivas; exige `agenda.configurar` |
| `POST /api/agenda/salas` | `{ "sedeId", "nombre", "orden"?, "equipamiento"?: string[], "limpiezaMinutos"?: number \| null }` | `201 { "sala": SalaDto }` |
| `PATCH /api/agenda/salas/{id}` | cualquiera de los anteriores (menos `sedeId`) y `activa` | `200 { "sala" }` |

Errores: `duplicada` (409, mismo nombre en la sede) · `sede_invalida` (422) ·
`con_citas` (409, con `"citas": n`) · `limite` (409) · `invalid_body` (422:
limpieza fuera de 0–120, más de 10 etiquetas, etiqueta de más de 40
caracteres).

`limpiezaPorDefecto` es `calendar_settings.buffer_minutes`.

### 2.6 Servicios

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/agenda/servicios` | — | `200 { "servicios": ServicioDto[], "sinProfesional": string[], "sinSala": string[] }` — activos, por `orden` |
| `GET /api/agenda/servicios?todos=1` | — | con los inactivos; exige `puedeConfigurarCatalogo` |
| `POST /api/agenda/servicios` | `{ "nombre", "duracionMinutos", "descripcion"?, "especialidadId"?: string \| null, "equipamientoRequerido"?: string \| null, "agendablePorAgente"?: boolean, "predeterminado"?: boolean, "orden"? }` | `201 { "servicio": ServicioDto }` |
| `PATCH /api/agenda/servicios/{id}` | cualquiera de los anteriores y `activo` | `200 { "servicio" }` |

- `sinProfesional`: ids de servicios cuya especialidad no la tiene ningún
  profesional activo. `sinSala`: ids cuyo equipamiento no lo tiene ninguna
  sala activa. La pantalla los marca con un aviso.
- `predeterminado: true` desmarca al anterior en la misma transacción.
- Errores: `duplicado` (409) · `especialidad_invalida` (422) ·
  `es_predeterminado` (409: desactivar o desmarcar el servicio por defecto con
  el modo por profesional encendido) · `limite` (409) · `invalid_body` (422).

### 2.7 Solicitudes de cambio

`GET /api/agenda/solicitudes/{id}` → `200 { "solicitud": SolicitudDto }`

```ts
type SolicitudDto = {
  id: string;
  profesional: { id: string; nombre: string };
  tipo: "horario" | "ausencia";
  estado: "pendiente" | "aprobada" | "rechazada" | "retirada";
  propuesta: PropuestaCambio;
  /** Una frase: «Deja de atender los jueves por la tarde en Poblado». */
  resumen: string;
  autorNombre: string | null;
  createdAt: string;
  /** Las que SIGUEN afectadas ahora mismo (se recalcula en cada lectura). */
  afectadas: {
    bookingId: string; label: string; startUtc: string;
    contactoNombre: string; servicioNombre: string | null;
    sedeId: string | null;
  }[];
  puedoAprobar: boolean;
  puedoRetirar: boolean;
};
```

`PATCH /api/agenda/solicitudes/{id}` — cuerpo `{ "accion": "aprobar" | "rechazar" | "retirar" }`

| Resultado | HTTP |
|---|---|
| Hecho | `200 { "estado": "aprobada" \| "rechazada" \| "retirada" }` |
| Quedan citas afectadas (solo `aprobar`) | `409 citas_sin_resolver`, con `"afectadas": n` |
| Ya no está pendiente | `409 ya_resuelta` |
| Sin permiso | `403 forbidden` |

### 2.8 Pendientes

| Método y ruta | Respuesta |
|---|---|
| `GET /api/agenda/pendientes` | `200 { "pendientes": PendienteDto[], "citasSinProfesional": 0, "citasDeInactivos": 0 }` — abiertos, el más viejo primero |
| `GET /api/agenda/pendientes/cuenta` | `200 { "total": 3 }` — pendientes abiertos que ve el actor + `citasSinProfesional` + `citasDeInactivos` |
| `PATCH /api/agenda/pendientes/{id}` con `{ "accion": "resolver" }` | `200 { "ok": true }` |
| `PATCH /api/agenda/pendientes/{id}` con `{ "accion": "avisar" }` | `200 { "estado": "enviado" \| "no_enviado", "motivo": string \| null }` |

- `PendienteDto` está en [plan.md § 8](../plan.md#pendientests).
- `"avisar"` solo vale para `avisar_cliente`. Si sale `enviado`, el pendiente
  queda resuelto; si no, sigue abierto y `motivo` dice por qué.
- Un pendiente `solicitud_cambio` no se resuelve a mano: `422 invalid_body`.
- `avisoDisponible` es `false` si ya hubo un intento de envío para esa cita,
  ese tipo y ese horario: solo se puede intentar una vez.
- `avisoMotivo: string | null` (solo en `avisar_cliente`; los demás tipos no
  llevan la llave): `null` cuando `avisoDisponible` es `true`; si no, el motivo
  legible por el que no se ofrece el aviso: sin plantilla aprobada (el texto de
  la plantilla), «Ya hubo un intento de aviso para este cambio, y no se
  repite» (un intento fallido también gasta la llave: se avisa por el chat),
  «Es una cita de prueba: no se avisa por WhatsApp», «La cita ya no existe»,
  «La cita cambió desde que se creó este pendiente»… La pantalla lo enseña
  tal cual en lugar de un texto fijo.
- Un pendiente que el actor no ve: `404`.
- `citasDeInactivos`: citas por venir, agendadas y reales, cuyo profesional
  está inactivo, en las sedes del actor. Solo para quien tiene
  `agenda.operar`; para los demás, `0`.

Evento SSE: `{ "type": "agenda.pendientes", "data": {} }`. Lo reciben las
sesiones con `sedes.leer` o `agenda.operar`. Al recibirlo, la pantalla vuelve a
pedir `/api/agenda/pendientes/cuenta`.

### 2.9 Mi perfil

`GET /api/agenda/mi-perfil` → `200 { "profesional": { "id", "nombre" } | null }`.

### 2.10 Vocabulario

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/settings/vocabulario` | — | `200 { "vocabulario": Vocabulario }` (cualquier sesión) |
| `PUT /api/settings/vocabulario` | `{ "vocabulario": Vocabulario }` | `200 { "vocabulario" }` · `403` sin `negocio.configurar` · `422 invalid_body` |

### 2.11 Sedes

`PATCH /api/settings/sedes/{id}` — cuerpo: cualquiera de `nombre`,
`direccion` (`string | null`, hasta 200), `mapsUrl` (`string | null`; debe
empezar por `https://`, hasta 500).

`200 { "sede": { "id", "nombre", "direccion", "mapsUrl" } }` · `403` sin
`sedes.crear` · `404` · `409 duplicate` (el código que ya usa crear sede) ·
`422 invalid_body`. El archivo de la ruta existe y hoy solo exporta `DELETE`.

`GET /api/settings/sedes` añade `direccion` y `mapsUrl` a cada sede (salen de
`listarSedes`, en `src/server/equipo/acceso.ts`).

---

## 3. Rutas que ya existen y cambian

### 3.1 `GET /api/calendar/availability`

Parámetros nuevos (todos opcionales; en el modo de hoy se ignoran):
`servicioId`, `profesionalId`, `sedeId`, `contactId`, `conversationId`,
`excludeBookingId`, `cualquiera=1`.

`opciones` gana, **siempre que la bandera `PROFESIONALES` esté encendida**:

```json
{
  "opciones": {
    "connector": "…", "googleMeetPorDefecto": false, "sedes": [ { "id", "nombre" } ],
    "modoProfesional": true,
    "servicios": [ { "id", "nombre", "duracionMinutos", "predeterminado" } ],
    "profesionales": [ { "id", "nombre" } ]
  }
}
```

Con `modoProfesional: false`, `servicios` y `profesionales` van vacíos y
`slots` es lo de hoy.

Con `modoProfesional: true`, cada hora de `slots` gana `profesional:
{ id, nombre }`, `sede: { id, nombre }` y `motivo` (`MotivoOferta`), y la
respuesta gana `preferido: { id, nombre, motivo } | null` y
`motivoVacio: string | null`. Sin `servicioId` se usa el servicio por defecto.
Esta ruta **no** guarda oferta (igual que hoy).

`excludeBookingId`: al mover una cita, para que su propio horario cuente como
libre. Con él, la duración es la de esa cita.

### 3.2 `POST /api/bookings`

`kind: "session"` acepta `servicioId` y `profesionalId` (opcionales). En el
modo por profesional: sin `servicioId` se usa el servicio por defecto; sin
`profesionalId` decide la regla M2. La respuesta añade `agenda`, `servicio` y
`lugar` (como en § 1.3). Un `profesionalId` que no existe, está inactivo o
no hace ese servicio responde `422 invalid_body` («Ese profesional no hace
ese servicio.») y no crea la cita; si el profesional sí lo hace pero ya no
tiene esa hora libre, `409 slot_taken` como hoy.

`kind: "block"` acepta `salaId` (opcional, solo con el modo por profesional
encendido: bandera e interruptor; apagado, el campo se ignora y la pantalla
no lo ofrece): sala fuera de servicio. Permiso: `puedeConfigurarSede` de la sede de esa sala. Con citas en esa sala a esa
hora: `409 slot_taken`, mensaje «Hay citas en esa sala a esa hora. Muévelas
primero.». Sin `salaId` es el bloqueo general de hoy (solo el propietario).

### 3.3 `PATCH /api/bookings/{id}`

| Acción | Cambio |
|---|---|
| `reschedule` | acepta `profesionalId` (opcional: mover **y** cambiar de profesional) y `aviso` |
| `cancel` | acepta `aviso` |
| `reassign` (nueva) | `{ "action": "reassign", "profesionalId"?: string, "salaId"?: string, "aviso"? }` — al menos uno de los dos. Misma hora. |
| `status` | la regla de hoy, y además el profesional de la cita. `agenda.operar` no la abre. |

`aviso`: `"crm" | "recepcion" | "ninguno"`. `notificar: true` (070) equivale a
`aviso: "crm"`.

Respuesta de `reschedule`, `cancel` y `reassign`:

```json
{ "ok": true, "label": "…", "aviso": { "estado": "enviado" }, "pendienteId": null }
```

- `label`: en `reschedule` y `reassign`; `cancel` no la trae (como hoy).
- `aviso`: lo que devuelve `avisarCambioDeCita`; falta si no se pidió
  `aviso: "crm"` (como hoy con `notificar`). Su `estado` es uno de `enviando`,
  `enviado`, `omitido`, `fallido`, `reintentar`, `incierto`, `ya_reclamado`.
- `pendienteId`: el pendiente `avisar_cliente` que se creó, o `null`.
- `reassign` solo avisa cuando cambia el **profesional**; cambiar de sala
  nunca avisa (la sala es interna).

Errores de `reassign`: `409 slot_taken` (ese profesional o esa sala no pueden
a esa hora) · `422 invalid_body` (no vino ninguno de los dos, o la cita no
tiene profesional) · `404`. Con la bandera apagada, `reassign` responde
`422 invalid_body`, como hoy cualquier acción que no existe.

Permiso de `cancel`, `reschedule` y `reassign`: `puedeGestionarCita` **o**
`puedeOperarCita`. Sin ninguno, como hoy: `403` con el texto de hoy si el actor
puede leer la cita; `404` si no.

### 3.4 `GET /api/bookings/{id}/opciones` (nueva)

`200 { "profesionales": [ { "id", "nombre" } ], "salas": [ { "id", "nombre" } ] }`
— quién y dónde puede atender **esa** cita a **su** hora (sin contar al
profesional ni la sala que ya tiene). Mismo permiso que `reassign`.

### 3.5 `GET /api/bookings` y `GET /api/bookings/{id}`

Cada cita (`BookingListItem`) gana:

```ts
  /** `activo: false` ⇒ ya no atiende: la cita espera a que la pasen o la cancelen. */
  profesional: { id: string; nombre: string; activo: boolean } | null;
  sala: { id: string; nombre: string } | null;
  servicio: { id: string; nombre: string } | null;
  /** Minutos de limpieza de la sala tras la cita. */
  limpiezaMinutos: number;
  /** El actor puede mover, reasignar y cancelar esta cita. */
  puedoGestionar: boolean;
```

Con rango (`?from=&to=`), la respuesta gana `recursos`, solo con el modo por
profesional encendido (bandera e interruptor; § 0). Con el interruptor
apagado la respuesta tiene las llaves de siempre:

```json
{
  "recursos": {
    "modoProfesional": true,
    "profesionales": [ { "id", "nombre", "especialidades": "Endodoncia, Diseño de sonrisa" } ],
        "salas": [ { "id", "nombre", "sedeId", "sedeNombre" } ],
    "franjas": [ { "profesionalId", "sedeId", "dia", "inicio", "fin" } ],
    "avisosAutomaticos": false
  }
}
```

`avisosAutomaticos` va aquí porque las pantallas lo necesitan para preelegir
cómo se avisa y quien no es propietario no puede leer
`GET /api/calendar/settings`.

El detalle (`GET /api/bookings/{id}`) trae `avisos: { cancelacion,
reprogramacion }` como siempre. La llave `avisos.cambio_profesional` (con la
misma forma `{ disponible, motivo }`) aparece **solo con el modo por
profesional encendido** (la bandera y el interruptor); con cualquiera de los
dos apagado, `avisos` tiene exactamente las dos llaves de hoy.

**Para el rol `profesional`**: solo recibe sus citas, con
`conversationId: null`, `linkDelivery: null`, `canManageLink: false`,
`reconnectGoogle: false` y `puedoGestionar: false`; `contact` queda en
`{ id, name }` (el elemento nunca trae teléfono). El detalle
(`GET /api/bookings/{id}`) va sin `envios`, `avisos` ni
`recordatoriosActivos`. Tarea T51.

### 3.6 `GET` / `PUT /api/calendar/settings`

`settings` gana `agendarPorProfesional: boolean`, `reglaProfesional:
"orden" | "menos_citas"`, `avisosAutomaticos: boolean`.

`GET` añade, con la bandera encendida:
`"profesionales": { "disponible": true, "requisitos": string[] }` —
`requisitos` es lo que falta para encender el interruptor (vacío ⇒ se puede).

`PUT` con `agendarPorProfesional: true` y requisitos sin cumplir:
`422 invalid_body` con el mensaje que los lista.

El mínimo de `slotMinutes` baja de 10 a **5**.

### 3.7 `GET` / `PUT /api/calendar/recordatorios`

Los ajustes ganan `plantillaCambioProfesionalId` y
`variablesCambioProfesional`, con las mismas reglas que las otras tres
plantillas. La variable nueva es `"profesional"`.

### 3.8 `PATCH /api/contacts/{id}`

Acepta `profesionalHabitualId: string | null`. `422 invalid_body` si no existe
o está inactivo («Ese profesional no existe o ya no atiende.»; el resto del
parche no se aplica). Solo con el modo por profesional encendido (bandera e
interruptor; § 0); apagado, el campo se ignora.
Con el modo encendido, el `GET` del contacto añade
`profesionalHabitual: { id, nombre } | null`; apagado, la llave no aparece.

### 3.9 `GET /api/health`

`features` gana `profesionales: boolean`.

---

## 4. Variables de entorno

| Variable | Valores | Por defecto | Qué hace |
|---|---|---|---|
| `PROFESIONALES` | `on`, `1`, `true`, `si`, `sí`, `yes` (los mismos de `AGENDA`) | apagada | Enciende el módulo. Exige `AGENDA`. Apagada: las rutas nuevas son 404 y nada cambia. |

No hay secretos nuevos.

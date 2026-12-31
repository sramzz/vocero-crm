# 078 — Contrato de API

[Spec](../spec.md) · [Plan](../plan.md) · [Modelo de datos](../data-model.md) ·
[Tareas](../tasks.md)

Convenciones (las de hoy, ver `src/lib/api.ts`):

- todo error es `{ "error": { "code": "…", "message": "…" } }`;
- las rutas internas van dentro de `withAuth`: sin sesión, `401`;
- las fechas son «YYYY-MM-DD» y las horas «HH:mm», de pared, en la zona de la
  agenda; los instantes (`…Utc`) son ISO 8601 en UTC;
- todo cuerpo se valida con Zod (`parseBody`); un cuerpo que no es JSON o
  no cumple el esquema responde **`422 invalid_body`** (comprobado en
  `src/lib/api.ts`; no hay `400`). Las reglas que Zod no expresa responden
  `422` con el código que dice cada ruta.

## 0. Cuándo existe cada cosa

| Superficie | `AGENDA` apagada | `AGENDA` on, `PROFESIONALES` off | Las dos encendidas |
|---|---|---|---|
| `PUT /api/calendar/settings` con `maxDaysAhead` hasta 120 | 404 (como hoy) | sí | sí |
| `GET /api/bot/availability` con `query.windowStart` y `query.emptyUntil` | 404 (como hoy) | sí | sí |
| `/api/agenda/disponibilidad*` y `/api/agenda/festivos` | 404 | 404 | sí |
| `/bookings/disponibilidad` y `/bookings/disponibilidad/semana` | 404 | 404 | sí |
| `recursos.fechas` en `GET /api/bookings` | — | — | solo con «Agendar por doctor» encendido (como `recursos`) |

Primera línea de cada handler nuevo, dentro de `withAuth`:
`if (!profesionalesEnabled()) return profesionalesDisabledResponse();`

## 1. Superficie del cerebro (`X-API-Key: BOT_API_KEY`)

### 1.1 `GET /api/bot/availability` — dos llaves nuevas en `query`

Ningún parámetro cambia (`conversationId`, `limit` 1–48, `perDay` 1–8, `days`
1–14, `date`, `servicioId`, `agendaId`, `cualquierProfesional`). Nada se quita
ni se renombra.

```jsonc
{
  "slots": [ /* igual que hoy */ ],
  "diasConAgenda": ["2027-03-09", "2027-03-11"],
  "query": {
    "date": null,
    "status": null,
    "coveredUntil": "2027-03-13",
    "horizonEnd": "2027-04-28",
    "perDay": 3,
    "windowStart": "2027-03-09",   // NUEVA
    "emptyUntil": "2027-03-08"     // NUEVA
    /* + lo de hoy en modo por profesional: servicio, agendaPreferida, motivoVacio */
  }
}
```

| Llave | Tipo | Significado |
|---|---|---|
| `query.windowStart` | `string \| null` | Primer día de la ventana que se repartió. Es hoy, salvo que el reparto saltó (ver abajo). `null` cuando se pidió `date`. |
| `query.emptyUntil` | `string \| null` | Solo cuando el reparto saltó: último día **revisado sin horas** (el anterior a `windowStart`). Si no saltó, `null`. |

**El salto.** Sin `date` y con `days`: si entre hoy y `hoy + days − 1` no hay
ninguna hora y sí la hay más adelante, hasta `horizonEnd`, la respuesta trae
las horas de la ventana de `days` días que empieza en el **primer día con
agenda**, repartidas con los mismos `limit` y `perDay`. `coveredUntil` sigue
queriendo decir «último día revisado»: todos los días hasta él que no aparecen
**no tienen horas**. La oferta se registra con esas horas, como siempre.

Con `date`, nada cambia (las dos llaves van `null`). En esta ruta `days`
**siempre** tiene valor (1–14; `5` si no viene: comprobado en
`src/app/api/bot/availability/route.ts`), así que el salto vale para toda
consulta sin `date`. Si no hay ninguna hora en todo el horizonte, la respuesta
es la de hoy: `slots: []`, `windowStart` = hoy, `emptyUntil: null`.

`horizonEnd` puede quedar hasta 120 días después de hoy (antes, 60).

**Documentación**: en `docs/openapi.json`, el esquema `ConsultaDeHuecos` gana
las dos propiedades (`type: ["string", "null"]`, `format: date`) con estas
descripciones. En `tests/unit/openapi.test.ts`, un caso nuevo:
`078 RG8 ConsultaDeHuecos documenta windowStart y emptyUntil`.

**Nea**: no necesita cambios (spec, «Decidido por Claude»).

### 1.2 `GET /api/bot/context`

Sin llaves nuevas. `booking.agendas[].description` de un doctor que solo
tiene fechas sueltas pasa a incluir su sede (antes salía sin sede), porque
`ProfesionalDto.sedes` las cuenta.

## 2. Superficie interna nueva (sesión)

### 2.1 `GET /api/agenda/disponibilidad/profesionales`

El panel izquierdo de la vista.

- **Permiso**: `puedeConfigurarCatalogo(session)` o cuenta de doctor. Si no,
  `403 forbidden`.
- **Respuesta `200`**:

```ts
{
  profesionales: {
    id: string;
    nombre: string;
    especialidades: string;        // «Endodoncia, Diseño de sonrisa»
    diasSemana: WeekdayKey[];      // días con alguna franja semanal, en orden mon…sun
    fechasFuturas: number;         // días distintos con fecha suelta, desde mañana
    puedo: "directo" | "propio";   // los que darían "no" no se listan
  }[];
}
```

Solo doctores activos. La cuenta de un doctor recibe solo el suyo.

### 2.2 `GET /api/agenda/disponibilidad?profesionalId=&from=&to=`

Todo lo que la vista dibuja de **un** doctor.

- **Query** (Zod): `profesionalId: z.string().min(1)`; `from` y `to`:
  `z.string().regex(/^\d{4}-\d{2}-\d{2}$/)`. `to >= from` y como mucho
  `LIMITES_078.diasDeVista` (190) días entre los dos; si no, `422 rango_invalido`.
- **Permiso**: `puedeEditarHorario` distinto de `"no"`; si no, `403 forbidden`.
  Doctor que no existe en la organización: `404 not_found`.
- **Respuesta `200`**:

```ts
{
  profesional: { id: string; nombre: string };
  puedo: "directo" | "propio";
  timezone: string;
  hoy: string;                       // en la zona de la agenda
  maxDaysAhead: number;
  weeklyHours: WeeklyHours;          // horario del negocio
  sedes: { id: string; nombre: string }[];                 // activas que el actor puede usar con este doctor
  salas: { id: string; nombre: string; sedeId: string }[]; // activas
  semanal: FranjaDto[];              // el horario permanente (solo lectura aquí)
  fechas: FranjaFechaDto[];          // con fecha entre from y to
  series: SerieFechaDto[];           // las de esas fechas y esas ausencias
  ausencias: AusenciaDto[];          // bloqueos activos del doctor que tocan el rango
  solicitudes: { id: string; tipo: "horario" | "ausencia" | "fechas"; dias: string[] }[]; // pendientes; `dias` vacío salvo en "fechas"
  citasPorDia: Record<string, number>;   // fecha → citas activas (no de prueba) del doctor
  festivos: FestivoDto[];            // los del rango
  editarSemanal: string;             // adónde lleva «Editar horario semanal»
}
```

`editarSemanal` es `/settings/profesionales/{id}` con `puedo: "directo"` y
`/bookings/disponibilidad/semana` con `"propio"`.

> **Desde la 081** ([contrato § 1](../../081-ajustes-piloto-oral10-2/contracts/ajustes-piloto.md#1-disponibilidad--entrega-1)):
> `editarSemanal` es `/bookings/disponibilidad?profesional={id}&accion=semana`
> con `"directo"` y `/bookings/disponibilidad?accion=semana` con `"propio"`, y
> `profesional` trae además `activo: boolean`.

### 2.3 `POST /api/agenda/disponibilidad/fechas` — guardar

Con `?simular=1` no escribe nada.

- **Cuerpo** (Zod):

```ts
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const dia = z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);

const guardarSchema = z.object({
  profesionalId: z.string().min(1),
  clase: z.enum(["atiende", "no_atiende"]),
  dias: z.array(fecha).min(1).max(LIMITES_078.diasPorGuardado).nullish(),
  repetir: z.object({
    dias: z.array(dia).min(1).max(7),
    desde: fecha,
    hasta: fecha,
    omitirFestivos: z.boolean(),
  }).nullish(),
  rangos: z.array(z.object({ inicio: hora, fin: hora })).max(LIMITES_078.rangosPorDia).default([]),
  todoElDia: z.boolean().default(false),
  motivo: z.string().max(LIMITES_078.motivo).nullish(),
  sedeId: z.string().min(1).nullish(),
  salaId: z.string().min(1).nullish(),
  reemplaza: z.discriminatedUnion("alcance", [
    z.object({ alcance: z.literal("dia"), ids: z.array(z.string().min(1)).max(60).default([]), ausenciaIds: z.array(z.string().min(1)).max(60).default([]) }),
    z.object({ alcance: z.literal("serie"), serieId: z.string().min(1) }),
  ]).nullish(),
});
```

  Reglas que Zod no expresa (→ `422 datos_invalidos` con la frase):
  exactamente uno de `dias` y `repetir`; con `clase: "atiende"`, `sedeId`
  obligatoria y al menos un rango; con `no_atiende`, `todoElDia` o al menos
  un rango, y sin `sedeId` ni `salaId`; las frases de `validarRangos`;
  `salaId` activa y de esa sede; lo de `reemplaza` es de ese doctor.

- **Permiso**: `puedeEditarHorario` (sedes del doctor más `sedeId`). `"no"` →
  `403 forbidden`. Doctor inexistente → `404 not_found`.

- **Respuesta con `?simular=1` — `200`**:

```ts
{
  dias: DiaEvaluado[];          // uno por día pedido o generado por la serie, en orden
  guardables: number;           // cuántos quedaron "ok"
  salas: { id: string; nombre: string; libres: number; de: number; ocupados: string[]; motivos: string[] }[]; // solo "atiende": los de la sede
  afectadas: AfectadaDto[];     // citas que el cambio dejaría fuera
  frase: string | null;         // con `repetir`: «Cada martes y jueves, hasta el 31 de marzo.»
  nota: string;                 // la nota del agente (spec L7)
}
```

- **Respuesta al guardar**:

| Estado | Cuándo | Cuerpo |
|---|---|---|
| `200` | Se aplicó. | `{ estado: "aplicado", creadas: FranjaFechaDto[], quitadas: FranjaFechaDto[], ausenciasCreadas: AusenciaDto[], ausenciasQuitadas: AusenciaDto[], dias: DiaEvaluado[], serieId: string \| null }` |
| `202` | Deja citas fuera: quedó como solicitud. Nada cambió. | `{ estado: "pendiente", solicitudId: string, afectadas: number, dias: DiaEvaluado[] }` |
| `403 forbidden` | Sin permiso. | error |
| `404 not_found` | El doctor no existe. | error |
| `409 ya_hay_solicitud` | **Todos** los días pedidos tienen un cambio en Pendientes. (Si solo algunos, esos se omiten con `en_pendientes` y el resto sigue.) | error; el mensaje nombra los días |
| `422 datos_invalidos` | Forma o referencias. | error |
| `422 sin_dias_validos` | Ningún día quedó «ok» y no hay nada que quitar. | error; el mensaje dice el motivo del primer día |

`dias` trae **todos** los días, también los omitidos, con su `motivo` y su
`detalle`: la pantalla y los guiones leen de ahí qué entró (AO7).

### 2.4 `POST /api/agenda/disponibilidad/fechas/quitar` — quitar

Con `?simular=1` no escribe nada.

```ts
const quitarSchema = z.object({
  profesionalId: z.string().min(1),
  alcance: z.enum(["dia", "serie"]),
  ids: z.array(z.string().min(1)).max(60).default([]),           // filas de `franja_fecha` (alcance "dia")
  ausenciaIds: z.array(z.string().min(1)).max(60).default([]),   // bloqueos del doctor (alcance "dia")
  serieId: z.string().min(1).nullish(),                          // alcance "serie": sus días por venir
});
```

- Con `alcance: "dia"`: al menos un id entre `ids` y `ausenciaIds`. Con
  `"serie"`: `serieId` obligatorio. Si no, `422 datos_invalidos`.
- Un id que no es de ese doctor o de esa organización: `404 not_found`.
- **Simular** → `200 { afectadas: AfectadaDto[], cuantos: number }`
  (`cuantos` = filas y ausencias que se quitarían).
- **Quitar** → `200 { estado: "aplicado", quitadas, ausenciasQuitadas }` ·
  `202 { estado: "pendiente", solicitudId, afectadas }` · `403` · `404` ·
  `409 ya_hay_solicitud` (algún día tiene un cambio en Pendientes).

Quitar una ausencia nunca deja citas fuera (no puede haber una cita encima):
siempre aplica.

### 2.5 `GET` / `PUT /api/agenda/festivos`

- `GET` → `200 { festivos: FestivoDto[] }`, ordenados por fecha. Cualquier
  sesión.
- `PUT` — reemplaza la lista entera.

```ts
const festivosSchema = z.object({
  festivos: z.array(z.object({
    fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    nombre: z.string().trim().min(1).max(LIMITES_078.nombreFestivo),
  })).max(LIMITES_078.festivos),
});
```

  - Permiso: `session.politica["negocio.configurar"] === "organizacion"`; si
    no, `403 forbidden`. **El permiso se mira antes de leer el cuerpo**: sin
    permiso, un cuerpo inválido también responde `403` (el guion de la cuenta
    del doctor de la 075 manda `{}` a toda mutación cerrada y cuenta un `422`
    como fallo).
  - Una fecha que no existe en el calendario (30 de febrero) o repetida en la
    lista → `422 datos_invalidos`.
  - `200 { festivos: FestivoDto[] }` con lo guardado.

## 3. Rutas que ya existen y cambian

### 3.1 `PUT /api/calendar/settings`

`maxDaysAhead` admite hasta 120. Un valor mayor se guarda como 120 (se
recorta, igual que hoy con 60). `GET` devuelve el valor guardado.

### 3.2 `PUT /api/agenda/profesionales/{id}/franjas`

Además de lo de hoy:

- `422 franjas_invalidas` cuando el horario propuesto se cruza con fechas
  sueltas por venir de ese doctor. Mensaje: «Se cruza con fechas sueltas:
  3 mar, 10 mar» (hasta 5 y «y N más»). También con `?simular=1`.
- Las citas que caen dentro de una fecha suelta ya **no** aparecen en
  `afectadas`.
- El permiso cuenta también las sedes de sus fechas por venir.

`GET` no cambia de forma. `solicitud` solo trae una solicitud de tipo
`horario` o `ausencia` (una de fechas no pone el editor en solo lectura).

### 3.3 `POST /api/agenda/ausencias` y `DELETE /api/agenda/ausencias/{id}`

Sin cambios de forma. El permiso cuenta también las sedes de las fechas por
venir del doctor.

### 3.4 `GET /api/agenda/solicitudes/{id}` y sus acciones

`tipo` puede ser `"fechas"`. `propuesta` es entonces
`{ tipo: "fechas", operacion: OperacionFechas, dias: string[] }` y `resumen`,
una frase («Quita 2 días (3 mar, 10 mar)»). Aprobar, rechazar y retirar
responden lo de hoy; aprobar aplica la operación entera.

Las acciones (comprobado en `src/app/api/agenda/solicitudes/[id]/route.ts`;
no cambian): `PATCH /api/agenda/solicitudes/{id}` con el cuerpo
`{ "accion": "aprobar" | "rechazar" | "retirar" }`. Aprobar con alguna cita
todavía afectada responde `409 citas_sin_resolver`; una solicitud ya resuelta,
`409 ya_resuelta`; una que ya no se puede aplicar, `409 no_aplicable`. El
`200` trae `{ estado: "aprobada" | "rechazada" | "retirada" }`.

### 3.5 `GET /api/bookings` → `recursos`

```ts
recursos.fechas: { profesionalId: string; sedeId: string; fecha: string; inicio: string; fin: string; salaId: string | null }[]
```

Las fechas sueltas con `fecha` entre el `from` y el `to` pedidos (en la zona
de la agenda), de los doctores visibles para el actor, con el mismo filtro de
sede que `recursos.franjas`. `recursos.profesionales` incluye a los doctores
que solo tienen fechas sueltas en una sede visible.

### 3.6 `GET /api/calendar/availability`

Sin cambios de forma. Las horas de una fecha suelta salen como cualquier
otra, y las de un consultorio reservado para otro doctor no salen.

### 3.7 `GET /api/bookings/{id}/opciones` y `PATCH /api/bookings/{id}`

Sin cambios de forma. `salas` no lista un consultorio reservado para otro
doctor a esa hora; `profesionales` no lista a un doctor que a esa hora solo
puede atender en otro consultorio. Reasignar a uno que no está en la lista
responde `409 slot_taken`, como hoy.

## 4. Variables de entorno

Ninguna nueva.

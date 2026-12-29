# Contrato de API 080 — Agendar desde la semana

[Spec](../spec.md) · [Plan](../plan.md) · [Tareas](../tasks.md)

Extiende el contrato de la 075
([agenda-profesionales.md](../../075-agenda-por-profesional/contracts/agenda-profesionales.md)).
Todo lo que ese documento dice sigue valiendo: errores anidados
(`{"error":{"code","message"}}`), `slots` como hermano en los `409`,
instantes en UTC con `Z`, crear responde `201`.

**Todas las rutas de este documento son de sesión (personal).** Nada cambia
bajo `/api/bot/*`: ni rutas, ni parámetros, ni llaves de respuesta.
**`docs/openapi.json` queda como está.** La prueba
`tests/unit/agendar-semana-cerebro.test.ts` y el guion
`scripts/e2e-profesionales-cerebro.mjs` lo protegen.

## 0. Cuándo existe cada cosa

| Estado | Rutas nuevas (§ 2, § 3) | Campos nuevos en rutas que ya existen (§ 4–§ 7) |
|---|---|---|
| `AGENDA` apagada | 404 | las rutas no existen |
| `AGENDA` encendida, `PROFESIONALES` apagada | **404** | no aparecen; `salaId` se ignora |
| las dos encendidas, interruptor apagado | **404** (`not_found`, «No disponible») | no aparecen; `salaId` se ignora |
| las dos encendidas, interruptor encendido | existen | aparecen |

Orden de las comprobaciones en las dos rutas nuevas (dentro de `withAuth`):

1. sin sesión → `401`;
2. `PROFESIONALES` apagada → `404` (`profesionalesDisabledResponse()`);
3. rol `profesional` → `403 forbidden` «No disponible para esta cuenta» (`noParaProfesional`);
4. sin la capacidad `agenda.agendar` → `403 forbidden` «No puedes agendar desde Citas.»;
5. interruptor apagado → `404 not_found` «No disponible».

## 1. Capacidad `agenda.agendar`

No es una ruta: es la llave nueva del catálogo
(`src/lib/auth/capacidades.ts`) que deciden los permisos de este contrato.

| Rol | Alcance |
|---|---|
| `owner` | `organizacion` |
| `supervisor` | `sedes` |
| `member` (operador) | `sedes` |
| `admin` | — (no la tiene) |
| `profesional` | — |

«Las sedes del actor» = `"todas"` con alcance `organizacion`; con `sedes`,
las de `listarSedes(actor)`. Con la bandera `PROFESIONALES` apagada, ninguna.

## 2. `GET /api/agenda/ocupacion` (nueva)

El horario por fecha y los tramos ocupados de una semana, **sin datos de
nadie**: ni nombres, ni teléfonos, ni ids de citas, ni tipos de cita.

**Consulta** (Zod):

```ts
z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})
// y además: from <= to, y como mucho 31 días entre los dos
```

**Respuesta `200`**:

```ts
type OcupacionSemana = {
  timezone: string;
  /** «Cada cuánto empieza una cita» (settings.slotMinutes). */
  pasoMinutos: number;
  /** Nada se puede agendar antes de este instante (ahora + aviso mínimo). */
  desdeUtc: string;
  /** Último día agendable (hoy + maxDaysAhead), YYYY-MM-DD en la zona del negocio. */
  hastaDia: string;
  /**
   * Tramos en que cada doctor atiende, YA resueltos por fecha: horario
   * semanal más fechas sueltas (078). Recortados al horario del negocio.
   * Sin filtrar por tipo de cita. Las ausencias no recortan los tramos:
   * salen en `ocupado.profesionales`. Un festivo no quita nada (078, G4).
   */
  ventanas: {
    profesionalId: string;
    sedeId: string;
    dia: string;          // YYYY-MM-DD
    inicio: string;       // HH:mm, hora de pared
    fin: string;          // HH:mm
    /**
     * 078 — consultorio fijo de ese tramo (solo en fechas sueltas); null si no hay.
     * Es también la reserva: durante ese tramo, ese consultorio solo sirve a ese doctor.
     */
    salaId: string | null;
  }[];
  ocupado: {
    /** Citas, ausencias y ausencias en solicitud. */
    profesionales: Record<string, { startUtc: string; endUtc: string }[]>;
    /** Citas y bloqueos, con la limpieza ya sumada al final. */
    salas: Record<string, { startUtc: string; endUtc: string }[]>;
    /** Bloqueos generales: ocupan a todos. */
    cierres: { startUtc: string; endUtc: string }[];
  };
};
```

- Solo aparecen los doctores y consultorios que el actor recibe en
  `recursos` de `GET /api/bookings` (los de sus sedes). Un id de otro no sale
  ni como llave vacía.
- De un doctor visible, en `ventanas` solo salen los tramos de las sedes que
  el actor ve: el mismo filtro que `recursos.franjas` ya aplica hoy
  (`armarRecursos`, `src/server/agenda/profesionales/contexto.ts`). Quien
  lee toda la organización los recibe todos.
- Las citas de prueba (`is_test`) y las canceladas o «no asistió» no ocupan
  (igual que el motor: `ESTADOS_QUE_OCUPAN` en `carga.ts`).
- `Cache-Control: no-store`.

**Errores**: `422 invalid_body` (fechas mal formadas, `from > to`, más de 31
días) · los de § 0.

## 3. `GET /api/agenda/opciones-de-hora` (nueva)

Quién y dónde puede atender **una hora y un tipo de cita**, con el motivo
cuando no. Es lo que pinta el panel «Agendar cita».

**Consulta** (Zod):

```ts
z.object({
  startUtc: z.string().datetime(),          // instante UTC con Z
  servicioId: z.string().min(1),
  profesionalId: z.string().min(1).optional(),
  salaId: z.string().min(1).optional(),
  contactId: z.string().min(1).optional(),
})
```

- `profesionalId` y `salaId` son «lo que la persona tiene elegido ahora»: las
  opciones del otro grupo se calculan respecto a eso.
- Un `profesionalId` o `salaId` que no existe, está inactivo o no es visible
  para el actor **se ignora** (como si no viniera).
- Un `contactId` que el actor no puede leer (`contactoLegible`) se ignora:
  `mensajes` es `null` y el doctor habitual no se usa.

**Respuesta `200`**:

```ts
type OpcionesDeHora = {
  hora: {
    startUtc: string;
    endUtc: string;
    /** «10:30», hora de pared del negocio. */
    termina: string;
    problema: ProblemaDeHora | null;
  };
  profesionales: {
    id: string; nombre: string;
    puede: boolean;
    /** El que el motor ofrecería a esa hora (regla del negocio, habitual). Como mucho uno. */
    sugerido: boolean;
    motivo: MotivoProfesional | null;       // null si puede, o si el problema es de la hora
  }[];
  salas: {
    id: string; nombre: string; sedeId: string;
    puede: boolean;
    /** La que el motor asignaría. Como mucho una. */
    sugerida: boolean;
    motivo: MotivoSala | null;
  }[];
  /** null si no vino `contactId` o el actor no lo puede leer. */
  mensajes: { impedimento: "sin_conversacion" | "sin_whatsapp" | "contacto_sin_recordatorios" | null } | null;
};

type ProblemaDeHora =
  | { codigo: "ya_paso" }
  | { codigo: "aviso_minimo"; horas: number }
  | { codigo: "muy_lejos"; dias: number }
  | { codigo: "fuera_de_paso"; pasoMinutos: number }
  | { codigo: "cerrado" }
  | { codigo: "cierre" }
  | { codigo: "nadie_puede" };

type MotivoProfesional =
  | { codigo: "no_hace_el_tipo" }
  | { codigo: "no_atiende_ese_dia" }
  | { codigo: "fuera_de_horario"; ventanas: { desde: string; hasta: string }[] }   // HH:mm
  | { codigo: "otra_sede"; sede: string }
  | { codigo: "ocupado"; desde: string; hasta: string }                           // HH:mm
  | { codigo: "sin_sala" };

type MotivoSala =
  | { codigo: "otra_sede"; profesional: string; sede: string }
  | { codigo: "sin_equipamiento"; equipamiento: string }
  | { codigo: "no_admite_el_tipo" }                                               // 079
  | { codigo: "fijada"; profesional: string; sala: string }                       // 078
  | { codigo: "reservada"; profesional: string; desde: string; hasta: string }    // 078
  | { codigo: "ocupada"; desde: string; hasta: string };
```

- `profesionales`: todos los activos que el actor recibe en `recursos`, en el
  orden del motor (`orden`, luego `id`).
- `salas`: las activas de las sedes del actor (§ 1), en el orden del motor.
- El orden en que se decide cada motivo está en
  [plan § 6.3](../plan.md#63-opciones-de-una-hora).
- `mensajes.impedimento` sale de `impedimentoDeCita`
  (`src/server/recordatorios/planificar.ts`): es el mismo motivo con que la
  070 anotaría omitido un recordatorio de esa persona.
- `fijada` sale del consultorio fijo del tramo (`salaId` de `ventanasDelDia`,
  078); `reservada`, de `reservadaParaOtro` (078); `no_admite_el_tipo`, de la
  lista de consultorios del tipo (`ServicioMotor.salaIds`, 079). Cada uno
  solo se emite si el código trae ese dato (plan § 2: la 080 va después de
  las dos).
- Esta ruta **no reserva nada** ni guarda oferta.

**Garantía**: si `profesionales[p].puede` y `salas[s].puede` en una
respuesta pedida con `profesionalId = p` y `salaId = s`, entonces
`POST /api/bookings` con esos mismos valores responde `201`, salvo que
alguien ocupe la hora entre las dos llamadas (`409 slot_taken`).

**Errores**: `422 invalid_body` (falta `startUtc` o `servicioId`, o
`startUtc` no es un instante; «Ese servicio no existe.» / «Ese servicio no
está disponible.» si el tipo no existe o está inactivo) · los de § 0.

## 4. `POST /api/bookings` (cambia)

`kind: "session"` acepta un campo más:

```ts
salaId: z.string().min(1).nullish()
```

Lo demás del esquema no cambia (`contactId` sigue siendo obligatorio).

**Con el modo por profesional encendido**:

| Paso | Regla |
|---|---|
| Sala | `salaId` que no existe, está inactiva o es de otra organización → `422 invalid_body` «Esa sala no existe.» |
| Sede | Con `salaId`, la sede de la cita es la de esa sala; `sedeId` del cuerpo se ignora. |
| Permiso | Vale la regla de hoy (`puedeOperarContactoCita`) **o**, solo si vino `salaId`: la persona es visible para el actor **y** la sede de la sala es una de las suyas (§ 1). |
| | Sin permiso y la persona no es visible (o no vino `salaId`) → `404 not_found` «Contacto no encontrado» (como hoy). |
| | Sin permiso y la persona sí es visible pero la sede no es suya → `403 forbidden` «No puedes agendar en esa sede.» |
| Conversación | Con `conversationId` en el cuerpo: la comprobación de hoy. Sin él: la cita se une a la conversación real de la persona, si existe. |
| Recursos | El motor busca la hora con ese doctor (si vino) **y en esa sala** (si vino). La sala pedida es un filtro más: no salta sede, equipamiento, limpieza, el consultorio fijo ni la reserva de la 078, ni las salas permitidas del tipo (079). `booking.sala_id` lo escribe siempre el motor (`elegirSala`), nunca la ruta. |

**Respuesta `201`**: la de hoy (`{ booking: { id }, bookingId, …, agenda, servicio, lugar }`), sin llaves nuevas.

**Errores nuevos**:

| Código | Mensaje | Cuándo |
|---|---|---|
| `422 invalid_body` | «Esa sala no existe.» | ver arriba |
| `403 forbidden` | «No puedes agendar en esa sede.» | ver arriba |
| `409 slot_taken` | «Esa sala no se puede usar a esa hora.» | a esa hora hay hueco con ese doctor, pero no en la sala pedida (ocupada, de otra sede, sin el equipamiento, fuera de la lista del tipo, reservada para otro doctor, o el doctor tiene otra fija ese día) |
| `409 slot_taken` | «Ese horario acaba de ocuparse.» | el de hoy: no hay hueco ni cambiando de sala |

Con el modo apagado (bandera o interruptor), `salaId` **se ignora** y la
ruta responde exactamente como hoy.

`kind: "block"` no cambia.

## 5. `GET /api/calendar/availability` (cambia)

Con el modo por profesional encendido:

- Parámetro nuevo opcional `salaId`: solo horas en esa sala. Una sala que no
  existe o está inactiva se ignora.
- Cada elemento de `slots` gana `sala: { id: string; nombre: string }`.

```json
{
  "startUtc": "2027-01-04T14:00:00.000Z", "endUtc": "…", "label": "…",
  "dayIso": "2027-01-04", "dayLabel": "…", "time": "09:00",
  "profesional": { "id": "…", "nombre": "Dra. Ruiz" },
  "sede": { "id": "…", "nombre": "Poblado" },
  "sala": { "id": "…", "nombre": "Consultorio 1" },
  "motivo": "orden"
}
```

Con el modo apagado, `slots` es el de hoy (sin `sala`) y `salaId` se ignora.
El rol `profesional` sigue leyendo esta ruta como hoy (`sala` no es un dato
de ninguna persona).

## 6. `PATCH /api/bookings/{id}` y `GET /api/bookings/{id}/opciones` (cambian)

Permiso de `cancel`, `reschedule` y `reassign` (y de leer `opciones`), con la
bandera `PROFESIONALES` encendida — se añade una tercera vía:

1. `puedeOperarCita` (lleva el chat; regla de hoy), **o**
2. `puedeGestionarCita` (`agenda.operar` en la sede de la cita; 075), **o**
3. **080**: la cita **no tiene conversación** (`conversation_id` nulo) y la
   sede de la cita es una de las sedes donde el actor agenda (§ 1).

`status` (marcar realizada o no asistió) y `send_link` no cambian. Las
respuestas y los demás errores no cambian. Con la bandera apagada, la
tercera vía no existe.

## 7. `GET /api/bookings` (cambia)

- `puedoGestionar` de cada cita es verdadero también por la tercera vía de
  § 6.
- `recursos` (solo con el modo encendido) gana una llave:

```ts
  /** 080 — el actor puede agendar desde la semana (tiene `agenda.agendar`). */
  puedoAgendar: boolean;
```

Sin `puedoAgendar`, la pantalla muestra etiquetas, riel y foco (fase 1),
pero no pide la ocupación, no dibuja franjas y no ofrece el panel ni «Buscar
hueco».

Para el rol `profesional`, `puedoAgendar` es `false` y `puedoGestionar`
sigue en `false`.

## 8. Rutas que el panel usa sin cambiarlas

| Ruta | Para qué | Lo que el panel lee |
|---|---|---|
| `GET /api/contacts?q=` | Buscar a la persona (nombre sin acentos, o teléfono por dígitos) | `{ contacts }`: de cada uno, `id`, `name`, `phone`. Solo los que el actor ve (`contactoVisible`), sin los archivados, como mucho 200; el teléfono se busca por dígitos seguidos, con 3 o más |
| `POST /api/contacts` | Crearla | Cuerpo `{ name, phone }` (teléfono de 7 a 15 dígitos, con indicativo). `201 { contact, lead }` · `409 duplicate` «Ya existe un contacto con ese teléfono» · `403 forbidden` «Necesitas una sede para crear contactos» · `422` |
| `GET /api/agenda/servicios` | Tipos de cita activos | `servicios[]`: `id`, `nombre`, `duracionMinutos`, `predeterminado`, `especialidad` |

`POST /api/contacts` da al contacto la sede por defecto del actor: por eso
quien lo crea lo ve y le puede agendar en esa sede.

## 9. Clasificación para la cuenta del doctor

`scripts/lib/profesionales-rutas.mjs`, `RUTAS_ROL_PROFESIONAL` (la prueba
`tests/unit/profesionales-rutas-rol.test.ts` falla si una ruta `GET` nueva
no está):

```js
"/api/agenda/ocupacion": "403",
"/api/agenda/opciones-de-hora": "403",
```

Ninguna ruta de escritura nueva: `MUTACIONES_ROL_PROFESIONAL` no cambia.

## 10. Variables de entorno

Ninguna nueva.

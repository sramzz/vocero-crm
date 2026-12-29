# 079 — Contrato: tipos de cita, exclusiones y preferencia

[Spec](../spec.md) · [Plan](../plan.md) · [Modelo de datos](../data-model.md) ·
[Tareas](../tasks.md)

Qué cambia en las rutas. Lo que aquí no se nombra queda como en el
[contrato de la 075](../../075-agenda-por-profesional/contracts/agenda-profesionales.md).

| Superficie | Qué cambia | Sección |
|---|---|---|
| Rutas internas del catálogo (`/api/agenda/*`, sesión) | Campos nuevos; una ruta nueva | § 2 |
| Agenda del personal (`/api/calendar/*`, `/api/bookings`) | Campos nuevos, dos reglas nuevas | § 3 |
| Contrato del cerebro (`/api/bot/*`, público) | **Ninguna llave nueva, ninguna quitada.** Solo cambia qué tipos aparecen | § 4 |
| Nea | Ningún cambio | § 5 |

Reglas de siempre: toda ruta de `/api/agenda/*` empieza con
`if (!profesionalesEnabled()) return profesionalesDisabledResponse();`
(404 con la bandera apagada, 401 sin sesión). Los errores viajan como
`{ "error": { "code", "message" } }`. Todo cuerpo se valida con Zod
(`parseBody`, `src/lib/api`): un cuerpo que no cumple responde
`422 invalid_body`. Todo id que no es de la organización de la sesión se
trata como inexistente.

## 1. Tipos compartidos (`src/lib/agenda-profesionales.ts`)

```ts
export const LIMITES_079 = {
  precioCentavos: { min: 0, max: 100_000_000_000 },
  sesiones: { min: 1, max: 99 },
  peso: { min: 0, max: 100 },
} as const;

export type ReglaProfesional = "orden" | "menos_citas" | "azar" | "reparto";
export type MotivoOferta = "pedido" | "habitual" | "unico" | "orden" | "menos_citas" | "azar" | "reparto";

/** De dónde sale el doctor anterior: asistió (o se puso a mano), o su última cita. */
export type OrigenAnterior = "asistio" | "ultima_cita";

export type ServicioDto = {
  // …lo de hoy: id, nombre, descripcion, duracionMinutos, especialidad,
  // equipamientoRequerido, agendablePorAgente, predeterminado, activo, orden
  precioCentavos: number | null;   // nuevo
  sesiones: number | null;         // nuevo
  salaIds: string[] | null;        // nuevo — null ⇒ cualquier sala
  ocultoAlAgente: boolean;         // nuevo
};

export type ProfesionalDto = {
  // …lo de hoy: id, nombre, orden, activo, sedes, cuenta, solicitudPendiente
  especialidades: { id: string; nombre: string; orden: number; peso: number }[];   // gana orden y peso
  serviciosExcluidos: string[];    // nuevo — ids de tipos que NO atiende
};
```

`EspecialidadDto` (`{ id, nombre }`) no cambia: `ProfesionalDto.especialidades`
pasa a ser un tipo propio que lo extiende.

Dos funciones puras, usadas por el servidor **y** por las pantallas, para que
«quién atiende qué» se decida en un solo lugar:

```ts
/** ¿Ese profesional atiende ese servicio? Su especialidad lo trae y no lo tiene excluido. */
export function atiendeServicio(
  profesional: { especialidadIds: string[]; serviciosExcluidos?: string[] },
  servicio: { id: string; especialidadId: string | null },
): boolean;

/** ¿Esa sala sirve para ese servicio? Está en su lista (si tiene) y tiene el equipamiento (si exige). */
export function salaAdmiteServicio(
  sala: { id: string; equipamiento: string[] },
  servicio: { salaIds?: string[] | null; equipamientoRequerido: string | null },
): boolean;
```

## 2. Catálogo (`/api/agenda/*`)

Permiso para escribir: `puedeConfigurarCatalogo(session)`
(`src/server/agenda/profesionales/acceso.ts`: propietario y supervisor). Sin
él, `403 forbidden`.

### 2.1 Tipos de cita

**`GET /api/agenda/servicios`** — respuesta:

```json
{
  "servicios": [ { "…": "ServicioDto" } ],
  "sinProfesional": ["srv_…"],
  "sinSala": ["srv_…"],
  "sinEspecialidad": ["srv_…"]
}
```

La lista **incluye los tipos ocultos al agente** (es la del personal; lo
oculto solo se filtra hacia `/api/bot/*`, § 4).

Las tres listas se calculan sobre los tipos que la respuesta trae (los
activos; con `?todos=1`, también los inactivos, como hoy):

- `sinProfesional`: tipos que **ningún** doctor activo atiende
  (`atiendeServicio`). Antes solo miraba la especialidad; ahora también las
  exclusiones, y vale para los tipos sin especialidad. **Cambio visible**:
  hoy un tipo sin especialidad nunca sale en esta lista; ahora sale si no hay
  ningún doctor activo (o todos lo tienen desmarcado).
- `sinSala`: solo se miran los tipos que **restringen** el consultorio
  (`equipamientoRequerido !== null` o `salaIds !== null`); de esos, los que
  **ninguna** sala activa admite (`salaAdmiteServicio`). Un tipo sin
  equipamiento y sin lista **nunca** sale en `sinSala`, haya o no salas: es
  la regla de hoy (`avisosDeServicios`,
  `src/server/agenda/profesionales/servicios.ts`) y la protegen las pruebas de
  `tests/unit/profesionales-servicios.test.ts`.
- `sinEspecialidad` (nuevo): tipos con `especialidad: null`.

Las tres van en el **nivel superior** de la respuesta (la ruta hace
`{ servicios, ...avisosDeServicios(...) }`); no hay un objeto `avisos`.

**`POST /api/agenda/servicios`** y **`PATCH /api/agenda/servicios/{id}`** —
el cuerpo de hoy más:

```ts
// servicioCrearSchema gana estos cuatro (servicioEditarSchema los hereda: es
// servicioCrearSchema.partial().extend({ activo })):
precioCentavos: z.number().int().min(0).max(LIMITES_079.precioCentavos.max).nullable().optional(),
sesiones: z.number().int().min(LIMITES_079.sesiones.min).max(LIMITES_079.sesiones.max).nullable().optional(),
salaIds: z.array(z.string().min(1)).max(LIMITES_075.porCatalogo)
  .refine((ids) => new Set(ids).size === ids.length, "salaIds: sin repetidos")
  .nullable().optional(),            // [] se guarda como null
ocultoAlAgente: z.boolean().optional(),

// Solo al crear. NO va en servicioCrearSchema (lo heredaría el PATCH): es un
// esquema aparte, el que pasa a usar el POST de
// src/app/api/agenda/servicios/route.ts en lugar de servicioCrearSchema.
export const servicioCrearConCopiaSchema = servicioCrearSchema.extend({
  copiarExclusionesDe: z.string().min(1).optional(),
});
```

Ninguno de estos esquemas es estricto: Zod descarta las llaves que no conoce.
Un `PATCH` que mande `copiarExclusionesDe` lo ignora sin error.

Reglas:

1. `ocultoAlAgente: true` **fuerza** `agendablePorAgente = false` en la misma
   escritura, venga lo que venga.
2. `ocultoAlAgente: true` sobre el tipo por defecto, o junto con
   `predeterminado: true` → `409 oculto_predeterminado`. Marcar por defecto un
   tipo ya oculto → el mismo error.
3. `agendablePorAgente: true` sobre un tipo oculto, sin mandar
   `ocultoAlAgente: false` en la misma petición → `409 oculto_al_agente`
   («Está oculto al agente: muéstralo antes»). Con `ocultoAlAgente: false` en
   la misma petición, se guardan los dos.
4. Cada id de `salaIds` debe ser una sala **activa** de la organización →
   si no, `422 sala_invalida`.
5. `copiarExclusionesDe` (solo `POST`): id de un tipo de la organización. El
   tipo nuevo nace con una fila de exclusión por cada doctor que tenía
   excluido el original, en la misma transacción. Un id que no existe →
   `422 servicio_invalido`.
6. El resto, como hoy: `409 duplicado` (nombre), `422 especialidad_invalida`,
   `409 limite`, `409 es_predeterminado`, `404 not_found`.

Respuesta: `{ "servicio": ServicioDto }` (201 al crear, 200 al editar).

### 2.2 Doctores

**`GET /api/agenda/profesionales`** — cada doctor trae `especialidades` con
`orden` y `peso`, y `serviciosExcluidos`.

**`POST /api/agenda/profesionales`** y **`PATCH /api/agenda/profesionales/{id}`**
— el cuerpo de hoy más:

```ts
serviciosExcluidos: z.array(z.string().min(1)).max(LIMITES_075.porCatalogo)
  .refine((ids) => new Set(ids).size === ids.length, "serviciosExcluidos: sin repetidos")
  .optional(),
```

Reglas:

1. `serviciosExcluidos` **reemplaza** el conjunto del doctor (como
   `especialidadIds`). Ausente = no se toca. `[]` = atiende todo lo de sus
   especialidades.
2. Cada id debe ser un tipo de la organización (activo o no) → si no,
   `422 servicio_invalido`. Se acepta excluir un tipo de una especialidad que
   el doctor no tiene: no cambia nada hoy y vale si mañana la gana.
3. **`especialidadIds` ya no borra y vuelve a crear los enlaces.** Se quitan
   los que sobran y se añaden los que faltan; los que siguen **conservan su
   `orden` y su `peso`**. Un enlace nuevo entra con
   `orden = (mayor orden de esa especialidad) + 1` y `peso = 1`.
4. Lo demás, como hoy.

### 2.3 `PUT /api/agenda/especialidades/{id}/orden`

**Ruta nueva.** Guarda, para una especialidad, quién se ofrece primero y con
qué peso.

```ts
const ordenDeEspecialidadSchema = z.object({
  profesionales: z.array(z.object({
    profesionalId: z.string().min(1),
    peso: z.number().int().min(LIMITES_079.peso.min).max(LIMITES_079.peso.max).optional(),
  })).min(1).max(LIMITES_075.porCatalogo)
    .refine((l) => new Set(l.map((x) => x.profesionalId)).size === l.length, "profesionales: sin repetidos")
    .refine((l) => l.some((x) => x.peso === undefined) || l.some((x) => (x.peso ?? 0) > 0),
      "profesionales: al menos un peso mayor que 0"),
});
```

- El orden del arreglo **es** el orden: el primero queda con `orden = 1`, el
  segundo con `2`…
- `peso` ausente = no se toca el de ese doctor.
- La lista debe ser **exactamente** la de los doctores **activos** que tienen
  esa especialidad. Si falta o sobra alguno → `409 lista_desactualizada`
  («La lista cambió: vuelve a cargarla»). Los inactivos no se tocan.
- Todo en una transacción.
- Orden de las comprobaciones de la ruta, como en
  `src/app/api/agenda/especialidades/[id]/route.ts`: bandera (404) → sesión
  (401, `withAuth`) → permiso (403) → cuerpo (422). El permiso va **antes**
  de `parseBody`: `scripts/e2e-profesionales-cuenta.mjs` llama a cada
  mutación clasificada `"403"` con el cuerpo `{}` y espera 403, no 422.
- La ruta se **clasifica** en `scripts/lib/profesionales-rutas.mjs`
  (`MUTACIONES_ROL_PROFESIONAL`):
  `"PUT /api/agenda/especialidades/[id]/orden": "403"`. Sin esa línea falla
  `tests/unit/profesionales-rutas-rol.test.ts`, que recorre `src/app/api` y
  exige que toda mutación esté clasificada.

| Respuesta | Cuándo |
|---|---|
| `200 { "especialidadId": "esp_…", "profesionales": [{ "profesionalId", "orden", "peso" }] }` | Guardado; la lista va en el orden nuevo. |
| `404 not_found` | La especialidad no existe en la organización; o la bandera está apagada. |
| `403 forbidden` | Sin `puedeConfigurarCatalogo`. |
| `409 lista_desactualizada` | La lista no coincide con los activos. |
| `422 invalid_body` | Cuerpo inválido (incluye «todos los pesos en 0»). |

### 2.4 Horario del doctor

**`GET /api/agenda/profesionales/{id}/franjas`** — gana
`servicioIdsAtendidos: string[]`: los tipos **activos** que ese doctor
atiende. El editor lista solo esos en «Solo algunos» (la cuenta de un doctor
no lee la lista de doctores, por eso viaja aquí).

**`PUT /api/agenda/profesionales/{id}/franjas`** — además de lo de hoy, si un
id de `servicioIds` es un tipo que ese doctor no atiende:
`422 franjas_invalidas`, mensaje «Uno de los tipos de cita no lo atiende esta
persona». Lo decide `referenciasInvalidas`
(`src/server/agenda/profesionales/horario-http.ts`), que gana el id del
doctor.

### 2.5 Especialidades

`GET`, `POST`, `PATCH` y `DELETE` de `/api/agenda/especialidades[/{id}]` **no
cambian**. La pantalla de Tipos de cita pasa a usarlas (antes solo se creaban
desde la ficha del doctor).

## 3. Agenda del personal

### 3.1 `GET /api/calendar/availability`

`opciones` (solo con el modo por doctor encendido):

```jsonc
{
  "moneda": "COP",                       // nuevo: Branding.currency del negocio
  "servicios": [{
    "id": "srv_…", "nombre": "…", "duracionMinutos": 60, "predeterminado": false,
    "especialidad": { "id": "esp_…", "nombre": "…" },   // nuevo; null si no tiene
    "profesionalIds": ["prof_…"],        // nuevo: activos que lo atienden, en el orden en que se ofrecen
    "precioCentavos": 180000000,         // nuevo; null si no tiene
    "sesiones": 2                        // nuevo; null si no tiene
  }],
  "profesionales": [{ "id": "prof_…", "nombre": "…" }]   // sin cambio: todos los activos
}
```

- La lista incluye los tipos ocultos al agente: recepción los agenda.
- `profesionalIds` sale de `atiendeServicio`, ordenado por el orden de la
  especialidad del tipo (o el general si no tiene) y luego por id.
- Con el interruptor apagado `opciones` queda **exactamente** como hoy
  (`modoProfesional: false`, `servicios: []`, `profesionales: []`, sin
  `moneda`); con la bandera apagada, sin ninguna de esas llaves.
- **El cliente tiene que declarar los campos nuevos.** Las pantallas leen esta
  respuesta con dos esquemas Zod cerrados de
  `src/components/bookings/selector-horario.tsx` (`opcionesAgenda` y
  `disponibilidad`); Zod descarta lo que el esquema no nombra, así que sin
  ampliarlos `moneda`, `especialidad`, `profesionalIds`, `precioCentavos`,
  `sesiones` y `preferido.origen` **no llegan** a «Agendar». Se amplían así
  (todo opcional, para que el modo apagado siga leyendo igual):

  ```ts
  // opcionesAgenda
  moneda: z.string().optional(),
  // cada elemento de opcionesAgenda.servicios, además de lo de hoy
  especialidad: z.object({ id: z.string(), nombre: z.string() }).nullish(),
  profesionalIds: z.array(z.string()).optional(),
  precioCentavos: z.number().nullish(),
  sesiones: z.number().nullish(),
  // disponibilidad.preferido, además de id, nombre y motivo
  origen: z.string().nullish(),
  ```

  y el tipo `LecturaProfesional.preferido` del mismo archivo gana
  `origen?: string | null`.

Cada hora de `slots` ya trae `motivo`; ahora puede valer también `"azar"` o
`"reparto"`.

`preferido` (nivel superior) gana `origen`:

```jsonc
"preferido": { "id": "prof_…", "nombre": "…", "motivo": "habitual", "origen": "ultima_cita" }
```

`origen` es `"asistio"` o `"ultima_cita"` con `motivo: "habitual"`, y `null`
con `motivo: "pedido"`.

### 3.2 `PUT /api/calendar/settings`

`reglaProfesional: z.enum(["orden", "menos_citas", "azar", "reparto"])`.
Permiso sin cambio: `session.politica["negocio.configurar"] === "organizacion"`
(el propietario; un supervisor recibe `403`), en el `GET` y en el `PUT`. `GET`
devuelve el valor guardado.

### 3.3 Reservar y mover (`POST /api/bookings`, `PATCH /api/bookings/{id}`)

Mismos cuerpos y mismas respuestas. Lo que cambia es qué se acepta:

- Un doctor que no atiende el tipo (por exclusión) → `422 invalid_body`,
  «Ese profesional no hace ese servicio.» (el mismo error de hoy para quien
  no tiene la especialidad).
- Un tipo con `salaIds`: la cita queda en una sala de la lista, o
  `409 slot_taken` si a esa hora no hay ninguna libre.
- Al pasar una cita a otra sala (`quienesPueden`), solo se ofrecen salas que
  sirven para su tipo.
- El personal agenda tipos ocultos al agente sin restricción.

## 4. Contrato del cerebro (`/api/bot/*`)

**Ninguna llave se añade, se quita ni cambia de nombre.** Cambia el contenido:

| Ruta | Antes | Ahora |
|---|---|---|
| `GET /api/bot/context` → `booking.servicios` | Los tipos activos. | Los tipos activos **que no están ocultos al agente**. Cada elemento sigue teniendo exactamente las llaves de `ServicioEnContexto` (`id`, `name`, `description`, `durationMinutes`, `bookable`, `default`, más `especialidad` cuando entre la 077). **Nunca** precio, sesiones ni consultorios. |
| `GET /api/bot/availability?servicioId=` | Un id que no es un tipo activo → `slots: []`, `motivoVacio: "servicio_invalido"`. | Lo mismo, y **también** si el tipo está oculto al agente. No se responde `servicio_solo_personal`: para el cerebro ese tipo no existe. |
| `GET /api/bot/availability` sin `servicioId` | Usa el tipo por defecto. | Igual. El tipo por defecto nunca está oculto (`servicio_oculto_ck`). |
| `POST /api/bot/bookings` | Reserva la hora ofrecida con el tipo y el doctor de la oferta. | Igual. Si el tipo de la oferta quedó oculto entre ofrecer y reservar → `422 invalid_body`, «Ese servicio no existe.». |
| `PATCH /api/bot/bookings` (mover) | Mueve con el tipo de la cita. | Igual, **también si el tipo está oculto**: la cita ya existe y mover no pasa por la guarda de «quién agenda» (`rescheduleBooking` llama a `resolverRecursos` con `porAgente: false`). |
| `query.agendaPreferida.motivo` | `"pedido"` o `"habitual"`. | Los mismos dos valores. `"habitual"` incluye ahora al doctor de la última cita (PF2). |
| `booking.agendaHabitual` | El habitual guardado, si sigue activo. | **Sin cambio**: solo el guardado. |

Con la **077** encendida, lo mismo vale para lo que ella añade:
`booking.ofertaVigente` es `null` si el tipo de la oferta está oculto, y el
`servicioId` que el cerebro manda al reservar se compara con la oferta como
ella dice.

### 4.1 `docs/openapi.json`

Solo cambian descripciones (texto), no esquemas:

- `ServicioEnContexto.description` del componente: añade «No incluye los
  servicios que el negocio ocultó al agente.»
- El parámetro `servicioId` de `GET /api/bot/availability`: añade «Un
  servicio oculto al agente responde `motivoVacio: "servicio_invalido"`.»
- `agendaPreferida` (su `description`; la propiedad `motivo` de dentro solo
  tiene `enum: ["pedido", "habitual"]` y no se toca): añade «`habitual`: quien
  le atendió la última vez o, si no hay registro, el de su última cita no
  cancelada.»

`tests/unit/openapi.test.ts` y la comprobación de llaves de
`tests/unit/profesionales-contexto.test.ts` deben seguir en verde **sin
tocar sus afirmaciones** (prueba de que el esquema no cambió). A la segunda
solo se le añaden los campos nuevos a los `ServicioDto` y `ProfesionalDto`
que arma a mano, para que compile ([tasks.md, regla 12](../tasks.md#reglas-para-todas-las-tareas)).

## 5. Nea: ningún cambio

Leído en el clon de solo lectura de Nea (`app/tools.py`, `app/prompt.py`,
`app/crm.py`), el 29 de diciembre de 2026:

1. Nea arma la lista de tipos con lo que trae `booking.servicios` y ofrece el
   `servicio_id` de su herramienta como una **lista cerrada** de esos ids
   (`con_servicios`). Un tipo oculto no llega, así que no lo puede elegir.
2. Si aun así manda un id que no está en la lista, el CRM responde
   `motivoVacio: "servicio_invalido"`, que Nea ya trata (`_motivo_vacio`).
3. Nea no lee `query.agendaPreferida`; lee `booking.agendaHabitual`, que no
   cambia.
4. Las reglas nuevas y el orden por especialidad solo cambian **qué doctor**
   viene en cada hora ofrecida. Nea ya repite el doctor que el CRM le da.
5. Precio, sesiones y consultorios no viajan: no hay nada nuevo que leer.

**Por comprobar al desplegar** (tarea O03): con un tipo oculto en producción,
`GET /api/bot/context` de una conversación real no lo lista.

## 6. Códigos de error nuevos

Se añaden a `ERRORES_CATALOGO` (`src/server/agenda/profesionales/errores.ts`):

| Código | HTTP | Mensaje |
|---|---|---|
| `sala_invalida` | 422 | «Uno de los consultorios no existe o está desactivado» |
| `servicio_invalido` | 422 | «Uno de los tipos de cita no existe» |
| `oculto_predeterminado` | 409 | «El que se agenda por defecto no puede estar oculto al agente» |
| `oculto_al_agente` | 409 | «Está oculto al agente: muéstralo antes» |
| `lista_desactualizada` | 409 | «La lista cambió: vuelve a cargarla» |

Los mensajes del catálogo ya nombran las cosas con palabras fijas (ver los
existentes); la pantalla muestra su propio texto con `useVocabulario()`.

## 7. Textos del motivo (PF6)

Una función pura en `src/lib/agenda-profesionales.ts`:

```ts
export function textoDelMotivo(
  hora: { motivo?: string; profesional?: { nombre: string } },
  origen: string | null | undefined,
): string | null;
```

La firma es así de abierta a propósito: la pantalla le pasa la hora elegida,
que es un `DaySlot` (`src/lib/time/calendar.ts`: `motivo?: string`,
`profesional?` opcional), y `preferido.origen` tal como llega de la red. Es la
misma convención de `textoHabitual`, que recibe `motivo: string`. Devuelve
`null` —y la pantalla no dibuja la línea— si la hora no trae doctor o si
`motivo` no es uno de los siete de `MotivoOferta`.

| `motivo` | `origen` | Texto |
|---|---|---|
| `pedido` | — | «Se ofrece a {nombre} porque lo elegiste.» |
| `habitual` | `asistio`, `null` o cualquier otro valor | «Se ofrece a {nombre} porque le atendió la última vez.» |
| `habitual` | `ultima_cita` | «Se ofrece a {nombre} porque tuvo con esa persona su última cita.» |
| `unico` | — | «Se ofrece a {nombre} porque nadie más lo atiende.» |
| `orden` | — | «Se ofrece a {nombre} porque va primero en el orden.» |
| `menos_citas` | — | «Se ofrece a {nombre} porque tiene menos citas ese día.» |
| `azar` | — | «Se ofrece a {nombre} porque le tocó al azar.» |
| `reparto` | — | «Se ofrece a {nombre} porque le tocó en el reparto.» |

`textoHabitual` (la línea que ya existe sobre la lista de horas) gana el
origen: su primer parámetro pasa a
`{ id: string; nombre: string; motivo: string; origen?: string | null } | null | undefined`
(el segundo, `cualquiera`, no cambia). Con `origen: "ultima_cita"` dice «Se ofrece primero a {nombre}, con
quien tuvo su última cita.»; con `asistio` o sin origen, el texto de hoy sin
tocar («Se ofrece primero a {nombre}, que le atendió la última vez.»).

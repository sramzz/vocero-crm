# Guiones E2E 080 — Agendar desde la semana

[Spec](spec.md) · [Plan](plan.md) · [Contrato](contracts/agendar-desde-la-semana.md) · [Tareas](tasks.md)

Qué afirma cada guion, etiqueta por etiqueta. Las `T` que escriben guiones
copian de aquí las etiquetas **tal cual**; la `Q` final las busca con
`grep -F`.

## 1. Reglas

Valen las doce reglas de
[e2e.md § 1 de la 075](../075-agenda-por-profesional/e2e.md#1-reglas-de-todos-los-guiones)
sin cambios. Las que más se olvidan:

- **Etiqueta = criterio + frase** (`ok("V3 Esc quita el foco", cond, extra)`).
  Los ids son los de la [spec](spec.md#historias-y-criterios): `V1`…`X5`,
  `R1`…`R8`, `AO1`…`AO5`. No se repiten dentro de un guion.
- **Sale distinto de cero si algo falla**; una excepción también.
- **Cada guion corre dos veces seguidas sobre la misma base** y las dos salen
  verdes: nombres fijos o con `CORRIDA`; cada sección empieza con
  `limpiarEstado()`; nunca se cuentan absolutos, se compara antes y después.
- **Nunca `networkidle`**: cada página se abre con `visitar(page, ruta)`
  (copia la función de `scripts/e2e-profesionales-pantallas.mjs`).
- **`waitForResponse` se registra después del `goto` y antes del clic.**
- **Condiciones, no esperas**: `until(fn, ms)`. `sleep` solo para afirmar que
  algo **no** pasa, con la ventana en la etiqueta.
- **`// [ya pasa]`** en las comprobaciones que protegen algo que hoy ya
  funciona.
- **Fechas**: de `semana()` (`scripts/lib/profesionales-fechas.mjs`): `LUN`
  es el próximo lunes; `MAR`…`SAB`, los cinco días siguientes.
- **Sin secretos en el log.**

Propias de la 080:

- **Selectores**: por rol y texto (`getByRole`, `getByText`) con los textos
  de [§ 5](#5-textos-de-pantalla); para lo que no tiene texto propio (un
  bloque, una franja, la tira), las marcas `data-*` de
  [plan § 8.3](plan.md#83-componentes).
- **Clic en un punto de la rejilla**: la columna del día es
  `[data-day="<dia>"]`; una hora `HH:mm` está a
  `(horas × 60 + minutos) × 48 / 60` px de su borde superior (48 px por
  hora, igual que `time-grid.tsx`). Se hace `scrollIntoViewIfNeeded()` y
  `click({ position: { x: 20, y } })`.
- **Nada del prototipo**: ningún guion usa «Urgencia», el 1 de enero ni
  nombres de personas reales. Las personas se llaman `Persona ${CORRIDA}-n`.

## 2. Entorno y bibliotecas

El mismo de la 075, porque los guiones usan su biblioteca y sus guardias
(`guardias()` de `scripts/lib/profesionales-e2e.mjs` exige que
`DATABASE_URL` termine en `/vocero_075_e2e`; la 079 le enseña a aceptar
además su propia base, que la 080 no usa):

| Cosa | Valor |
|---|---|
| App | `http://localhost:3260`, `next dev`, con `AGENDA=on`, `PROFESIONALES=on` y los mocks |
| Base | `vocero_075_e2e`, **recién creada** por `scratch/base-075.sh` antes de cada `Q` |
| Entorno | `.env.e2e-075`, con **secretos nuevos** (lo crea `scratch/preparar-e2e-075.mjs`; no copia ningún valor de `.env`) |
| Navegador | `PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell` |
| Cómo se corre | `node --env-file=.env.e2e-075 scripts/<guion>.mjs`, uno detrás de otro, nunca dos a la vez |

Los archivos de `scratch/` no están en el repositorio (la carpeta está
ignorada): la [Q01](tasks.md#fase-0--entorno-y-preparación) los vuelve a
crear copiándolos de la Q01 de la 075.

De `scripts/lib/profesionales-e2e.mjs` se usa lo que ya exporta: `BASE`, `C`,
`CORRIDA`, `DATOS`, `PN`, `api`, `aprobar`, `asumir`, `cerebro`,
`conReintento`, `crearPlantilla`, `cuentaDeEquipo`, `elegir`,
`encenderModo`, `guardias`, `limpiarEstado`, `navegador`, `nuevaSesion`,
`ok`, `omitir`, `outbox`, `pacienteNuevo`, `prepararBase`,
`prepararCatalogo`, `prepararHorarios`, `resumen`, `secciones`,
`sesionDelPropietario`, `sleep`, `sql`, `until`.
**No se cambia** esa biblioteca, salvo lo que hayan añadido la 078 y la 079.
De `scripts/lib/profesionales-fechas.mjs`: `semana`, `utcDe`, `sumarDias`,
`hoyEnBogota`, `horaDe`.

Tres cosas de esa biblioteca que hay que saber:

- `api(ruta, opciones, sesion)`: la sesión es el **tercer** argumento (por
  defecto, el propietario). `cuentaDeEquipo(email, rol, sedeIds)` devuelve
  `{ sesion, memberId }`.
- `pacienteNuevo(n)` admite `n` de 0 a 9, usa el teléfono
  `57300${CORRIDA}${n}` y un `waMessageId` fijo por teléfono: llamarla dos
  veces con el mismo `n` en una corrida devuelve a la misma persona (no
  falla, pero tampoco crea otra). Cada sección usa un `n` distinto.
- `limpiarEstado()` cancela **todas** las citas, bloqueos y ausencias
  vigentes de la organización (son filas de `booking`), pero no borra
  contactos.

Ayudantes propios, escritos dentro de cada guion (no en la biblioteca):

| Ayudante | Hace |
|---|---|
| `personaSinChat(n, sesion)` | `POST /api/contacts { name: "Persona ${CORRIDA}-${n}", phone: "57301${CORRIDA}${n}" }` con esa sesión (por defecto, el propietario); la respuesta es `201 { contact, lead }` y el id es `json.contact.id`. Devuelve `{ contactId, nombre, telefono }`. `n` de 0 a 99. **Guarda lo creado en un `Map` por `n`**: una segunda llamada con el mismo `n` en la misma corrida devuelve lo guardado sin volver a llamar (crear dos veces el mismo teléfono responde `409 duplicate`). Cada `n` se usa siempre con la misma sesión: los de la tabla «Personas» de § 3. Cualquier respuesta que no sea `201` es un fallo, con el cuerpo. El contacto queda en la sede predeterminada de quien lo crea (o en su primera sede). |
| `agendar(sesion, { contactId, dia, hora, servicio, profesional, sala })` | `POST /api/bookings { kind: "session", contactId, startUtc: utcDe(dia, hora), servicioId, profesionalId, salaId }`; devuelve `{ status, json }`. Los que falten no se mandan. |
| `cita(id)` | `sql` → la fila de `booking` (`sala_id`, `profesional_id`, `sede_id`, `conversation_id`, `status`, `scheduled_at`). |
| `opciones(sesion, { dia, hora, servicio, profesional, sala, contactId })` | `GET /api/agenda/opciones-de-hora?…` |
| `ocupacion(sesion, from, to)` | `GET /api/agenda/ocupacion?from=&to=` |
| `fechaSuelta(sesion, { profesional, dia, inicio, fin, sede, sala })` | Ruta de la 078: `POST /api/agenda/disponibilidad/fechas { profesionalId, clase: "atiende", dias: [dia], rangos: [{ inicio, fin }], sedeId, salaId }` (`salaId` solo si viene `sala`). Exige `200` y `estado: "aplicado"`; si no, falla con el cuerpo. Devuelve los ids de `creadas` (`FranjaFechaDto.id`, según el data-model de la 078; T00, fila N6, lo comprueba contra el código). |
| `quitarFechaSuelta(sesion, profesional, ids)` | `POST /api/agenda/disponibilidad/fechas/quitar { profesionalId, alcance: "dia", ids }`. Va siempre en un `finally`, para que la fecha suelta no siga viva en las filas siguientes de la misma sección. Según el e2e.md de la 078 (§ 1, regla 5), desde esa spec `limpiarEstado()` también borra `franja_fecha` y `festivo`; T00 lo confirma con `grep -n "franja_fecha" scripts/lib/profesionales-e2e.mjs` (si no imprime nada, el `finally` es lo único que limpia). |
| `encenderRecordatorios()` · `apagarRecordatorios()` | Con el propietario. Encender: guarda `(await api("/api/calendar/recordatorios")).json.ajustes`; `crearPlantilla("rec_080", "Tu cita es el {{1}}. Te esperamos.")` y `aprobar(nombre)` (una vez por corrida); `PUT /api/calendar/recordatorios { activos: true, minutos: [1440], plantillaRecordatorioId: <id>, variablesRecordatorio: ["fecha"] }` → exige `200` (sin plantilla aprobada responde `422 plantilla_requerida`). Apagar: `PUT { activos: false }` y después otro `PUT` con lo guardado (`activos`, `minutos`, `plantillaRecordatorioId`, `variablesRecordatorio`). Modelo: «La dirección de la sede en el recordatorio» en `scripts/e2e-profesionales-gestion.mjs` y el `finally` de la sección `pendientes` de `scripts/e2e-profesionales-pantallas.mjs`. |
| `ponerPrecio(servicioId, { precioCentavos, sesiones })` · `quitarPrecio(servicioId)` | Con el propietario, ruta de la 079: `PATCH /api/agenda/servicios/{id} { precioCentavos, sesiones }` → exige `200`. `quitarPrecio` manda `{ precioCentavos: null, sesiones: null }` y va en un `finally`. Después del `PATCH`, `ponerPrecio` lee `GET /api/agenda/servicios` y **falla con el cuerpo** si el tipo no trae `precioCentavos: 180000000` (sin la 079 el `PATCH` ignoraría esas llaves en silencio). Si T00 (fila N15) dice que la 079 no está en la rama, las filas `G11 …` se quitan de este documento en ese commit y este ayudante no se escribe. |
| `temaOscuro()` · `temaDeAntes()` | Con el propietario (cambiar la apariencia del negocio exige propietario o admin). `GET /api/settings/appearance` → `{ apariencia }`, que se guarda (`null` si el negocio nunca eligió: entonces se parte de la de Vocero, como `e2e-apariencia.mjs`); `PUT /api/settings/appearance { tema: "noche", letra, tamano, densidad }` con los otros tres valores de lo guardado. Las cuentas de prueba no eligieron tema propio (va en una cookie), así que ven el del negocio: `<html data-theme="dark" data-tema="noche">`. `temaDeAntes()` hace el `PUT` con lo guardado; va en un `finally`. |
| `visitar(page, ruta)` · `ancho(page)` | copiadas de `scripts/e2e-profesionales-pantallas.mjs` |
| `y(hhmm)` | los píxeles de esa hora (regla de arriba) |

## 3. Datos

La clínica de prueba de la 075 (`DATOS`), tal como la deja
`prepararBase()` + `prepararCatalogo()` + `prepararHorarios()` +
`encenderModo()`:

- Negocio: `America/Bogota`, lunes a sábado 08:00–18:00, paso 30 min,
  limpieza 10 min, aviso mínimo 0 h, 14 días adelante.
- Dra. Ruiz (orden 1): lunes a viernes 08:00–12:00 y 14:00–18:00, Poblado.
  Dr. Gómez (orden 2): lunes, miércoles y viernes 08:00–13:00 en Poblado;
  martes y jueves 09:00–17:00 en Laureles (el jueves, solo Endodoncia).
  Dra. Pérez (orden 3): sábado 08:00–12:00, Poblado.
- Consultorio 1 y 2 (Poblado, limpieza la del negocio: 10 min) y L1
  (Laureles, «Rayos X panorámico», limpieza 5 min).
- Valoración 30 min (por defecto, cualquier doctor), Diseño de sonrisa 60
  (Ruiz, Gómez), Ortodoncia 60 (Pérez), Endodoncia 90 (Gómez; solo
  personal), Radiografía 15 (exige Rayos X).

La 078 corre sus guiones en este mismo entorno y con estos mismos `DATOS`
(su e2e.md § 1); la 079 usa **otra** base (`vocero_079_e2e`, app en `:3290`)
y sus tipos de prueba (`DATOS_079`) no existen en esta. Comprobado
en T00 (fila N12): ninguna de las dos cambió `DATOS` ni
`prepararHorarios()`, así que los valores esperados de las tablas de abajo
valen como están.

Los guiones de la 078 dejan en la base datos propios con nombre fijo (doctor
«Dra. Fechas», especialidad y tipo de cita «Periodoncia 078»: su e2e.md § 1,
regla 6). Los de la 080 se corren siempre sobre una base **recién creada**
(así lo hacen todas las `Q`), no sobre la que dejaron los de la 078: con esos
datos, el riel tendría un doctor más y «Buscar hueco» un tipo más.

Cuentas (con `cuentaDeEquipo`):

| Cuenta | Rol | Sedes |
|---|---|---|
| propietario | `owner` | todas |
| `supervisor080@prueba.test` | supervisor | Poblado |
| `operador080@prueba.test` | operador (`member`) | Poblado |
| `laureles080@prueba.test` | supervisor | Laureles |
| `ruiz080@prueba.test` | profesional | — · `cuentaDeEquipo("ruiz080@prueba.test", "profesional", [])` y después, con el propietario, `PATCH /api/agenda/profesionales/{Ruiz} { memberId }` (exige `200`); el `finally` del guion la suelta con `{ memberId: null }`. Es lo que hace la sección `doctor` de `scripts/e2e-profesionales-pantallas.mjs`. |

Personas: las que crea `personaSinChat` con el propietario quedan en la sede
por defecto (Poblado) y el operador las ve. Una creada con la sesión de
`laureles080` queda en Laureles y el operador de Poblado **no** la ve: ni
el contacto ni su chat. Sus **citas en Poblado** sí las lee, con nombre
(P7); las que tenga en Laureles, no.

Qué número usa cada sección (ninguno se repite con otra sesión, y `n` no se
comparte entre `personaSinChat` y `pacienteNuevo`: son teléfonos distintos):

| Guion | `personaSinChat(n)` | `pacienteNuevo(n)` |
|---|---|---|
| API | `permisos`: 0 · `sala`: 2 y 3 · `opciones`: 4 y 1 · `ocupacion`: 5 · `mensajes`: 6, 7 y 8 · `gestion`: 9 · `apagado`: 11 · **con `laureles080`**: 10 (`permisos`, `ocupacion`, `mensajes` y `gestion`) | `permisos`: 0 · `mensajes`: 1 · `gestion`: 2 · `hueco`: 3 |
| Pantallas | `ver`: 0, 1 y 2 · `panel`: 3 · `franjas`: 4 · `accesible`: 6 · **con `laureles080`**: 5 (`franjas` y `panel`) | `panel`: 2 · `franjas`: 4 |

## 4. Los guiones y sus comprobaciones

«`403 forbidden`» quiere decir `status === 403` **y**
`json.error.code === "forbidden"`.

### 4.1 `scripts/e2e-agendar-semana.mjs` — API

Secciones, en este orden: `permisos`, `sala`, `opciones`, `ocupacion`,
`mensajes`, `gestion`, `hueco`, `apagado`. Cada una empieza con
`limpiarEstado()`.

**`permisos`** — `p0` = `personaSinChat(0)`; `pL` = `personaSinChat(10, laureles080)`.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `P1 el operador agenda a una persona sin chat en un consultorio de su sede` | operador: `agendar` `p0`, `LUN` 09:00, Valoración, Ruiz, Consultorio 2 | `201`; `cita`: `sala_id` = C2, `profesional_id` = Ruiz, `sede_id` = Poblado, `conversation_id` nulo |
| `P1 el supervisor agenda igual` | supervisor: `p0`, `LUN` 10:00, Valoración, Ruiz, Consultorio 1 | `201` |
| `P1 el propietario agenda en cualquier sede` | propietario: `p0`, `MAR` 09:00, Valoración, Gómez, L1 | `201`; `sede_id` = Laureles |
| `P2 el operador no agenda en un consultorio de otra sede` | operador: `p0`, `MAR` 10:00, Valoración, Gómez, L1 | `403 forbidden`; el número de citas de `p0` no cambió |
| `P2 una persona que el operador no ve es 404` | operador: `pL`, `LUN` 11:00, Valoración, Ruiz, Consultorio 1 | `404`; ninguna cita de `pL` |
| `P1 sin consultorio pedido el operador sigue con la regla de hoy` | operador: `p0`, `LUN` 11:00, Valoración, sin `salaId` | `404` `// [ya pasa]` |
| `P6 agendar desde el chat responde como antes` | `pacienteNuevo(0)`; el propietario le asigna el chat al operador (conectado: por rol no puede tomarlo él); `POST` con `conversationId`, sin `salaId`, `LUN` 11:30 | `201`; la cita tiene esa `conversation_id` `// [ya pasa]` |
| `P3 la cuenta del doctor recibe 403 en las dos rutas nuevas` | sesión `ruiz080`: `ocupacion` y `opciones` | `403` y `403` |

**`sala`** — propietario; `p2` = `personaSinChat(2)`.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `G8 la cita queda en el consultorio pedido y no en el sugerido` | `MIE` 09:00, Valoración, Ruiz, Consultorio 2 (el motor daría el 1) | `201`; `sala_id` = C2 |
| `R1 un consultorio ocupado no se asigna` | después de la anterior: `MIE` 09:00, Valoración, Gómez, Consultorio 2 | `409 slot_taken`, mensaje «Esa sala no se puede usar a esa hora.»; sin cita nueva |
| `R1 la limpieza del consultorio cuenta` | `MIE` 09:30, Valoración, Gómez, Consultorio 2 (limpieza hasta 09:40) | `409 slot_taken` |
| `R1 el mismo doctor a la misma hora cabe en el otro consultorio` | `MIE` 09:30, Valoración, Gómez, Consultorio 1 | `201` |
| `R1 un consultorio de otra sede que la del doctor no se asigna` | `MAR` 09:00, Valoración, Gómez (en Laureles), Consultorio 1 | `409 slot_taken`; sin cita nueva |
| `G8 una sala que no existe es 422` | `salaId: "sala_que_no_existe"` | `422`, `error.code === "invalid_body"` |
| `R3 dos reservas a la vez del mismo consultorio dejan una` | calentar con un `GET /api/bookings`; `Promise.all` de dos `agendar` a `VIE` 10:00 en Consultorio 1: una con Ruiz y `p2`, otra con Gómez y `personaSinChat(3)` | exactamente un `201` y un `409 slot_taken`; en la base, una sola cita `agendada` en C1 a esa hora |

**`opciones`** — operador, salvo donde dice. Antes: el propietario agenda
`personaSinChat(4)` con Ruiz, `LUN` 10:00, Valoración, Consultorio 1.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `G5 el doctor que no hace el tipo lo dice` | `LUN` 09:00, Ortodoncia | Ruiz y Gómez: `puede: false`, `motivo.codigo === "no_hace_el_tipo"`; `hora.problema.codigo === "nadie_puede"` |
| `G5 el que no trabaja ese día lo dice` | `LUN` 09:00, Valoración | Pérez: `no_atiende_ese_dia` |
| `G5 fuera de su horario trae sus tramos` | `LUN` 13:00, Valoración | Ruiz: `fuera_de_horario` con `ventanas` `[08:00–12:00, 14:00–18:00]`; Gómez: `fuera_de_horario` con `[08:00–13:00]` |
| `G5 el doctor ocupado trae de cuándo a cuándo` | `LUN` 10:00, Valoración | Ruiz: `ocupado`, `desde: "10:00"`, `hasta: "10:30"`; Gómez: `puede: true` |
| `G5 llega sugerido el que el motor ofrecería` | `LUN` 09:00, Valoración | Ruiz `sugerido: true`; Gómez `puede: true`, `sugerido: false`; exactamente un sugerido |
| `G12 las opciones dicen por qué se sugiere al doctor` | la misma respuesta | `sugerencia.motivo === "orden"` (la clínica de prueba usa la regla «orden» y Valoración la atienden los tres) y `sugerencia.origen === null` |
| `G12 con un solo doctor que atiende el tipo el motivo es unico` | propietario: `SAB` 09:00, Ortodoncia | Pérez `sugerido: true`; `sugerencia.motivo === "unico"` |
| `G6 llega sugerido el consultorio que el motor asignaría` | la respuesta de `G5 llega sugerido…` | Consultorio 1 `sugerida: true`; Consultorio 2 `puede: true`, `sugerida: false` |
| `G6 el consultorio ocupado trae hasta cuándo, con la limpieza` | `LUN` 10:00, Valoración, `profesionalId` = Gómez | Consultorio 1: `ocupada`, `desde: "10:00"`, `hasta: "10:40"`; Consultorio 2: `puede: true`, `sugerida: true` |
| `G6 el consultorio de otra sede dice dónde atiende el doctor` | propietario: `MAR` 09:00, Valoración, `profesionalId` = Gómez | Consultorio 1: `otra_sede`, `sede: "Laureles"`; L1: `puede: true` |
| `G5 con un consultorio de otra sede el doctor dice dónde atiende` | propietario: `MAR` 09:00, Valoración, `salaId` = Consultorio 1 | Gómez: `otra_sede`, `sede: "Laureles"`; Ruiz: `puede: true` |
| `G7 una hora pasada lo dice` | ayer 09:00, Valoración | `hora.problema.codigo === "ya_paso"`; ningún doctor `puede` |
| `G12 sin doctor sugerido no hay sugerencia` | la misma respuesta | ningún `sugerido: true`; `sugerencia === null` |
| `G7 una hora fuera del paso lo dice` | `LUN` 09:10 | `fuera_de_paso` |
| `G7 con el negocio cerrado lo dice` | `LUN` 19:00 | `cerrado` |
| `G4 la hora dice cuándo termina` | `LUN` 09:00, Diseño de sonrisa | `hora.termina === "10:00"` |
| `P2 las opciones listan solo los consultorios de mis sedes` | operador y propietario, `LUN` 09:00 | operador: ids ⊆ {C1, C2}; propietario: incluye L1 |
| `G4 un tipo que no existe es 422` | `servicioId: "srv_que_no_existe"` | `422 invalid_body` |
| `G6 el consultorio fijo de una fecha suelta manda` | propietario. `fechaSuelta`: Pérez, `JUE` 09:00–11:00, Poblado, Consultorio 2 (se quita en el `finally` de la sección). `opciones`: `JUE` 09:00, Valoración, `profesionalId` = Pérez | Consultorio 2: `puede: true`, `sugerida: true`; Consultorio 1: `puede: false`, `motivo.codigo === "fijada"`, `motivo.sala` = «Consultorio 2» |
| `G6 un consultorio con reserva no sirve para otro doctor` | con la misma fecha suelta: `opciones` `JUE` 09:00, Valoración, `profesionalId` = Ruiz | Consultorio 2: `puede: false`, `motivo.codigo === "reservada"`, `desde: "09:00"`, `hasta: "11:00"`; Consultorio 1: `puede: true` |
| `R1 pedir otro consultorio que el fijo no se asigna` | con la misma fecha suelta: propietario `agendar` `personaSinChat(1)`, `JUE` 09:30, Valoración, Pérez, Consultorio 1 | `409 slot_taken`, mensaje «Esa sala no se puede usar a esa hora.»; sin cita nueva de esa persona |
| `R2 lo que las opciones dan por posible se confirma` | `LUN` 11:00, Valoración, `profesionalId` = Gómez, `salaId` = Consultorio 2 → los dos `puede: true`; después `agendar` con esos mismos valores | `201`; `sala_id` = C2, `profesional_id` = Gómez |

**`ocupacion`** — antes: el propietario agenda `personaSinChat(5)` con Ruiz,
`LUN` 10:00, Valoración, Consultorio 1 (id `K`), y a
`personaSinChat(10, laureles080)` con Gómez, `MAR` 09:00, Valoración, L1
(id `K2`: una cita en Laureles de una persona de Laureles, que el operador
de Poblado **no** lee).

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `L1 trae las ventanas por fecha de cada doctor` | propietario, `LUN`…`SAB` | Ruiz en `LUN`: 08:00–12:00 y 14:00–18:00 en Poblado; Gómez en `MAR`: 09:00–17:00 en Laureles; Pérez solo en `SAB`: 08:00–12:00 |
| `L2 una cita ocupa a su doctor y a su consultorio con la limpieza` | la misma respuesta | `ocupado.profesionales[Ruiz]` tiene `LUN` 10:00–10:30; `ocupado.salas[C1]` tiene `LUN` 10:00–10:40 |
| `L2 la ocupación no lleva datos de nadie` | `JSON.stringify` de la respuesta | no contiene `K`, ni el nombre ni el teléfono de la persona, ni «Valoración» |
| `L2 el operador recibe solo lo de sus sedes` | operador | `ocupado.salas` sin la llave L1; ninguna ventana con la sede Laureles (las de Gómez el martes y el jueves no salen: contrato § 2); sí salen las de Gómez en Poblado |
| `L2 lo ocupado de un doctor en otra sede le llega al operador sin datos de la cita` | operador: `ocupacion` y `GET /api/bookings?from=LUN&to=SAB` | `ocupado.profesionales[Gómez]` tiene `MAR` 09:00–09:30; el texto de la respuesta de ocupación no contiene `K2`; la lista de citas no trae `K2` (por esto la lectura sigue siendo anónima: contrato § 2) |
| `L2 un bloqueo general sale en cierres` | propietario (un bloqueo sin `salaId` solo lo crea el propietario): `POST /api/bookings { kind: "block", startUtc: utcDe(LUN, "17:00"), durationMinutes: 60 }` → `201` | `ocupado.cierres` tiene ese tramo |
| `L2 una cita cancelada deja de ocupar` | `PATCH /api/bookings/K { action: "cancel", aviso: "ninguno" }` | el tramo de `K` ya no está en ninguno de los dos |
| `V5 la ausencia de un doctor cuenta` | propietario: ausencia de Ruiz `MAR` 08:00–12:00 con `POST /api/agenda/ausencias { profesionalId, desdeUtc: utcDe(MAR, "08:00"), hastaUtc: utcDe(MAR, "12:00"), motivo: "080" }` → `200` (no hay citas encima) | ese tramo está en `ocupado.profesionales[Ruiz]`, o ninguna ventana de Ruiz lo cubre |
| `V5 una fecha suelta abre una ventana fuera del horario semanal` | `fechaSuelta`: Pérez, `MIE` 09:00–11:00, Poblado, Consultorio 2 (T00, fila N6) | hay una ventana de Pérez en `MIE` 09:00–11:00 con `salaId` = C2; las ventanas de Ruiz ese día llevan `salaId: null`; el `finally` la quita |
| `V5 un festivo no cierra el día` | propietario: guarda la lista de `GET /api/agenda/festivos`; `PUT /api/agenda/festivos { festivos: [...lista, { fecha: JUE, nombre: "Festivo de prueba" }] }`; el `finally` vuelve a poner la lista guardada | las ventanas de `JUE` son las mismas que antes del `PUT` (078, criterio G4: un festivo no cierra nada) |
| `L2 más de 31 días es 422` | `from` = `LUN`, `to` = `LUN` + 40 | `422 invalid_body` |
| `L2 las fechas mal escritas son 422` | `from=ayer` | `422 invalid_body` |

**`mensajes`** — `p6` = `personaSinChat(6)`; `c` = `pacienteNuevo(1)` (nadie toma el chat).

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `M2 las opciones dicen sin_conversacion para una persona sin chat` | supervisor: `opciones` con `contactId` = `p6` | `mensajes.impedimento === "sin_conversacion"` |
| `M2 para una persona con chat de WhatsApp no hay impedimento` | `contactId` = `c.contactId` | `mensajes.impedimento === null` |
| `M2 quien pidió no recibir recordatorios lo dice` | `sql`: `UPDATE contact SET sin_recordatorios = true WHERE id = <c.contactId>` (la columna existe con ese nombre en `src/lib/db/schema.ts`); el `finally` lo devuelve a `false` | `"contacto_sin_recordatorios"` |
| `M2 una persona que el actor no ve no trae mensajes` | operador, `contactId` = `personaSinChat(10, laureles080)` | `mensajes === null` |
| `M3 la cita de una persona con chat queda unida a su chat` | supervisor: `agendar` `c.contactId`, `JUE` 09:00, Valoración, Ruiz, Consultorio 1, **sin** `conversationId` | `201`; `conversation_id` = `c.conversationId` |
| `AO3 agendar desde la semana no envía nada en 3 s` | `outbox()` antes y 3 s después de la anterior | mismos envíos |
| `M4 cuando la persona escribe, su cita futura se une al chat` | propietario: `agendar` `p6`, `JUE` 10:00 (`conversation_id` nulo); mensaje entrante por `POST /api/dev/wa-mock/inbound { phoneNumberId: PN, from: p6.telefono, name: p6.nombre, text: "Hola (080)", waMessageId: "wamid.e2e.080." + p6.telefono }` (el cuerpo de `pacienteNuevo`, con otro `waMessageId`) | `until`: la cita tiene `conversation_id` y es el de la conversación nueva de `p6` |
| `M4 una cita cancelada no se une` | antes del mensaje: otra cita de `p6` (`JUE` 11:00) cancelada | sigue con `conversation_id` nulo |
| `M4 abrir el chat con una plantilla también une` | propietario (abrir un chat nuevo exige `trabajo.asignar`: propietario, admin o supervisor; al operador le responde `403`). `p7` = `personaSinChat(7)` con cita `VIE` 09:00; `crearPlantilla("abrir_080", "Hola, te escribimos de la clínica.")` + `aprobar`; `POST /api/contacts/{p7.contactId}/start-conversation { templateId }` | `200` con `conversationId`; `until`: la cita queda con ese `conversation_id` |
| `M5 el detalle de una cita sin chat dice que no hay conversación` | **la última fila de la sección.** Propietario: `p8` = `personaSinChat(8)` con cita `VIE` 10:00 (Valoración, Ruiz, Consultorio 1). `encenderRecordatorios()` (§ 2); el `finally` llama a `apagarRecordatorios()`. `GET /api/bookings/{id}` | `json.booking.recordatoriosActivos === true`; en `json.booking.envios` hay una fila con `tipo: "recordatorio"`, `estado: "no_se_enviara"` y `motivo: "sin_conversacion"`; y `json.booking.avisos.cancelacion.disponible === false` `// [ya pasa]` |

**`gestion`** — `p9` = `personaSinChat(9)`. El propietario agenda `A` (`p9`,
`LUN` 14:00, Ruiz, C1), `A2` (`p9`, `LUN` 16:00, Ruiz, C1; es la que usa la
fila de la cuenta del doctor) y `B` (`p9`, `MAR` 09:00, Gómez, L1). `C` es
la cita de `M3` rehecha aquí: `pacienteNuevo(2)` (nadie toma el chat),
agendada por el supervisor (`JUE` 09:00, Valoración, Ruiz, Consultorio 1).
`pL` = `personaSinChat(10, laureles080)` (el operador no la ve); el
propietario le agenda `Z2` (`LUN` 17:00, Valoración, Ruiz, C1: en Poblado) y
`B2` (`MAR` 10:00, Valoración, Gómez, L1: en Laureles).
La cuenta `ruiz080` se vincula a Dra. Ruiz al empezar (§ 3).

Esta sección **marca el resultado** de dos citas (`A2` y `Z2`). Una cita
`realizada` sigue ocupando a su doctor y a su consultorio y
`limpiarEstado()` no la toca (solo cancela las `agendada`): el `finally` de
la sección las cancela por `sql`
(`UPDATE booking SET status = 'cancelada' WHERE id IN (A2, Z2)`), como hace
`scripts/e2e-profesionales-cerebro.mjs` con la suya. Sin eso, la segunda
corrida y la sección siguiente encuentran ocupadas esas horas.

Los tres textos nuevos del `403` (contrato § 6), como constantes del guion:
`SIN_EL_CHAT` = «Para cambiar esta cita tienes que llevar la conversación de esta persona. Tómala con «Tomar conversación» o pídele el cambio a un supervisor de la sede de la cita.» · `DE_OTRA_SEDE` = «Esta cita no tiene chat y no es de una de tus sedes. Pídele el cambio a un supervisor de la sede de la cita o al propietario.» ·
`RESULTADO_DE_OTRA_SEDE` = «Esta cita no tiene chat y no es de una de tus sedes. Su resultado lo marca recepción o un supervisor de la sede de la cita, el propietario o el profesional de la cita desde su cuenta.» (sin las comillas « » de fuera). Y el de hoy, que la 080 no cambia: `SIN_LA_CONVERSACION` = «Para cambiar esta cita tienes que llevar la conversación del paciente. Ábrela y pulsa «Tomar conversación», o pídele el cambio a quien la lleva.»

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `P4 puedoGestionar es verdadero en la cita sin chat de mi sede` | operador: `GET /api/bookings?from=LUN&to=SAB` | `A.puedoGestionar === true`; `C.puedoGestionar === false` |
| `P4 las opciones de cambio responden al operador` | operador: `GET /api/bookings/A/opciones` | `200` |
| `P4 el operador cambia el consultorio de una cita sin chat` | operador: `PATCH A { action: "reassign", salaId: C2, aviso: "ninguno" }` | `200`; `sala_id` = C2 |
| `P4 el operador mueve una cita sin chat de su sede` | operador: `PATCH A { action: "reschedule", startUtc: utcDe(LUN, "15:00"), aviso: "ninguno" }` | `200`; `cita(A).scheduled_at` es esa hora |
| `P4 el operador cancela una cita sin chat de su sede` | operador: `PATCH A { action: "cancel", aviso: "ninguno" }` | `200`; `status` = `cancelada` |
| `P4 el operador no gestiona una cita sin chat de otra sede` | operador: `PATCH B { action: "cancel", aviso: "ninguno" }` | `403`; `B` sigue `agendada` |
| `P9 el 403 de una cita sin chat de otra sede no manda a tomar ninguna conversación` | la respuesta de la fila anterior | `error.message === DE_OTRA_SEDE` |
| `P4 el operador no gestiona una cita con chat que no lleva` | operador: `PATCH C { action: "cancel", aviso: "ninguno" }` | `403`; `C` sigue `agendada` `// [ya pasa]` |
| `P9 el 403 de una cita con chat dice que tome el chat o se lo pida a un supervisor` | la respuesta de la fila anterior | `error.message === SIN_EL_CHAT` |
| `P9 marcar el resultado de una cita sin chat de otra sede dice quién puede` | operador: `PATCH B { action: "status", status: "realizada" }` | `403 forbidden`; `error.message === RESULTADO_DE_OTRA_SEDE`; `B` sigue `agendada` |
| `P10 el resultado de una cita con chat sigue siendo de quien lleva el chat` | operador y supervisor (ninguno lleva el chat de `C`): `PATCH C { action: "status", status: "realizada" }` | `403` los dos, con `error.message === SIN_LA_CONVERSACION` (el texto de hoy); `C` sigue `agendada` `// [ya pasa] el código` |
| `P4 la cuenta del doctor no gana nada` | `ruiz080`: `PATCH A2 { action: "cancel", aviso: "ninguno" }` | `403` o `404`, nunca `2xx`; `A2` sigue `agendada` `// [ya pasa]` |
| `P10 el operador marca Realizada en una cita sin chat de su sede` | antes: `outbox()`, y por `sql` `profesional_habitual_id` de `p9` (`contact`) y `stage_id` de su `lead`. Operador: `PATCH A2 { action: "status", status: "realizada" }` | `200 { ok: true }`; `cita(A2).status === "realizada"` |
| `P10 marcar Realizada deja al doctor de la cita como habitual de la persona` | `sql`: `SELECT profesional_habitual_id FROM contact WHERE id = p9.contactId` | antes era `null`; ahora es el id de Dra. Ruiz (como en `A5 marcar Asistió deja al doctor como habitual`, de la 075) |
| `P10 marcar el resultado no envía nada ni mueve la etapa` | `outbox()` 3 s después; `sql`: `SELECT stage_id FROM lead WHERE contact_id = p9.contactId` | los mismos envíos que antes; el mismo `stage_id` |
| `P7 el operador lee con nombre la cita de su sede de una persona que no ve` | operador: `GET /api/bookings?from=LUN&to=SAB` y `GET /api/bookings/Z2` | la lista trae `Z2` con `contact.name === pL.nombre` y `puedoGestionar === true` (sin chat y en su sede: P4); el detalle responde `200` |
| `P7 el operador no lee la cita de otra sede de una persona que no ve` | la misma lista; `GET /api/bookings/B2` | la lista no trae `B2`; el detalle responde `404` `// [ya pasa]` |
| `P8 leer la cita no le abre el contacto` | operador: `GET /api/contacts/{pL.contactId}` y `GET /api/contacts?q=` + el nombre de `pL` | `404`; `contacts` no trae a `pL` `// [ya pasa]` |
| `P8 leer la cita no le deja agendarle` | operador: `agendar` `pL`, `LUN` 17:30, Valoración, Ruiz, Consultorio 2 | `404`; `pL` sigue con dos citas `// [ya pasa]` |
| `P10 el supervisor marca No asistió en una cita sin chat de su sede` | supervisor (tampoco ve a `pL` como contacto; lee `Z2` por su sede): `PATCH Z2 { action: "status", status: "no_show" }` | `200`; `cita(Z2).status === "no_show"` |
| `P4 el supervisor de la sede sí cancela la cita con chat que no lleva` | **la última fila.** supervisor: `PATCH C { action: "cancel", aviso: "ninguno" }` | `200`; `C` queda `cancelada` `// [ya pasa]` |

**`hueco`** — operador.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `H2 cada hora de la disponibilidad trae su consultorio` | `GET /api/calendar/availability?from=LUN&to=SAB&servicioId=<Valoración>&cualquiera=1` | más de 0 horas; todas con `sala.id` y `sala.nombre` |
| `H6 con salaId solo salen horas de ese consultorio` | `&salaId=<C2>` | más de 0; todas con `sala.id` = C2 |
| `H6 con profesionalId solo salen horas de ese doctor` | `&profesionalId=<Gómez>` | todas con Gómez `// [ya pasa]` |
| `R6 la disponibilidad del cerebro no gana llaves` | `h` = `pacienteNuevo(3)` (esa ruta exige `conversationId`); `cerebro("/api/bot/availability?conversationId=" + h.conversationId + "&servicioId=<Valoración>&date=" + LUN)`, como `scripts/e2e-profesionales-cerebro.mjs` | `200`; el texto de la respuesta no contiene `"sala"` ni `"salaId"` |

**`apagado`** — `PUT /api/calendar/settings { agendarPorProfesional: false }`;
el `finally` llama a `encenderModo()`. `q` = `personaSinChat(11)`.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `P5 con el interruptor apagado las dos rutas nuevas son 404` | propietario: `ocupacion` y `opciones` | `404` y `404` |
| `P5 con el interruptor apagado salaId se ignora` | propietario: `agendar` `q`, `SAB`, la primera hora libre (la agenda de siempre no va de media en media), con `salaId` = C2 | `201`; `sala_id` nulo |
| `P5 con el interruptor apagado el operador sigue sin poder` | operador: lo mismo, `SAB` 10:00 | `404` |
| `V7 con el interruptor apagado las citas no traen recursos` | `GET /api/bookings?from=LUN&to=SAB` | sin la llave `recursos` `// [ya pasa]` |

### 4.2 `scripts/e2e-agendar-semana-pantallas.mjs` — Playwright

Secciones: `ver`, `franjas`, `panel`, `hueco`, `accesible`. Cada una prepara
sus datos **por API** y usa el navegador solo para lo que se ve. Ventana
1440 × 900 salvo donde dice. La Semana se abre con
`visitar(page, "/bookings?vista=semana&fecha=" + LUN)`. Con
`CAPTURAS_DIR=<carpeta>` guarda una captura por sección.

**`ver`** — propietario. Por API: `A` = Ruiz `LUN` 09:00 Valoración C1
(`Persona …-0`); `B` = Gómez `LUN` 09:00 Valoración C2 (`Persona …-1`); `D` =
Ruiz `MAR` 10:00 Diseño de sonrisa C1 (`Persona …-2`).

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `V1 la cita dice persona, tipo, doctor y consultorio` | `[data-cita="D"]` | su `aria-label` contiene «Persona …-2», «Diseño de sonrisa», «con Dra. Ruiz», «Consultorio 1» y «de 10:00 a 11:00» |
| `V1 el consultorio nunca desaparece del bloque` | `[data-cita="A"] [data-sala-chip]` y el de `B` | visibles; el texto es «Consultorio 1» o «C1» (y «Consultorio 2» o «C2») |
| `V2 el riel lista doctores y consultorios` | `getByRole("navigation", { name: "Doctores y consultorios" })` | botones «Toda la semana», los tres doctores y los tres consultorios |
| `V2 cada fila cuenta sus citas de la semana` | las filas de Ruiz y de Gómez | contienen «2 sem.» y «1 sem.» |
| `V4 sin foco la franja de contexto cuenta las citas` | `[data-contexto]` | «3 citas esta semana. Elige doctor o consultorio para ver sus horas libres.» |
| `V3 tocar un doctor pone el foco y manda lo demás a la tira` | clic en «Dra. Ruiz» | `aria-pressed="true"`; `[data-tira] [data-cita="B"]` existe; `A` no está dentro de `[data-tira]` |
| `V4 con foco la franja de contexto dice de quién y ofrece Ver todo` | `[data-contexto]` | empieza por «Dra. Ruiz: 2 citas»; botón «Ver todo» |
| `V3 Esc quita el foco` | `Escape` | `aria-pressed="false"`; ningún `[data-tira]` |
| `V3 tocarlo otra vez quita el foco` | dos clics en «Consultorio 2» | tras el segundo, `aria-pressed="false"` |
| `V2 el supervisor ve solo lo de su sede` | sesión del supervisor | el riel no tiene «Consultorio L1» |
| `V6 en 800 px el riel es el selector Ver la semana de` | `setViewportSize({ width: 800, height: 900 })` | no se ve la navegación; `getByLabel("Ver la semana de")` es un `select`; elegir «Dr. Gómez» deja `[data-semana-recursos]` con `data-foco` de Gómez |
| `V7 en Semana ya no sale el filtro por doctor y en Mes sí` | Semana; después `?vista=mes` | en Semana no hay el `select` del filtro; en Mes sí `// la mitad de Mes ya pasa` |
| `AO1 Citas sigue abriendo en Día con el modo encendido` | `localStorage.clear()`; `/bookings` | el botón «Día» de «Vista» tiene `aria-pressed="true"` `// [ya pasa]` |
| `X5 con el vocabulario General el riel dice Profesionales y salas` | `PUT /api/settings/vocabulario` con «General»; el `finally` vuelve a «Clínica» | la navegación se llama «Profesionales y salas» |

**`franjas`** — operador. Por API (propietario): `A` = Ruiz `LUN` 10:00
Valoración C1 (`personaSinChat(4)`, de Poblado); `Z` = Ruiz `LUN` 15:00
Valoración C1 para `personaSinChat(5, laureles080)` (`Persona …-5`: es de
Laureles y el operador **no** la ve como contacto, pero la cita es de
Poblado y **sí** la lee, con nombre: P7); `Y` = Ruiz `MIE` 10:00 Valoración
C1 para `pacienteNuevo(4)` (tiene chat y nadie lo lleva; la agenda el
propietario, y queda unida a ese chat: M3). `Y` va en miércoles para no
mover las franjas del lunes que cuentan las filas de abajo. La sección marca
`Z` como realizada: su `finally` la cancela por `sql`
(`UPDATE booking SET status = 'cancelada' WHERE id = Z`), porque
`limpiarEstado()` no toca una cita `realizada` y seguiría ocupando esa hora.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `V5 con foco se sombrea fuera del horario del doctor` | foco en «Dra. Ruiz» | en `[data-day="LUN"]` hay `[data-sombra="12:00|14:00"]` |
| `V5 la cabecera dice No atiende el día que no trabaja` | `[data-resumen-dia="SAB"]` | «No atiende» |
| `V5 la cabecera suma las horas libres` | `[data-resumen-dia="LUN"]` | «7 h libres» (8 h menos dos citas de 30 min) |
| `L1 las franjas libres del doctor rodean sus citas` | `[data-day="LUN"] [data-libre]` | exactamente `LUN|08:00|10:00`, `LUN|10:30|12:00`, `LUN|14:00|15:00`, `LUN|15:30|18:00` |
| `P7 el operador ve con nombre la cita de su sede de una persona que no ve` | `[data-day="LUN"] [data-cita="Z"]` | visible, fuera de `[data-tira]`; su `aria-label` contiene «Persona …-5», «con Dra. Ruiz» y «Consultorio 1»; en toda la página no hay ningún `[data-ocupado]` |
| `P10 el operador marca Realizada desde el detalle de una cita sin chat de su sede` | clic en `[data-cita="Z"]`; en el detalle (`getByRole("dialog")` con el nombre de la persona) no hay enlace «Abrir conversación» (la cita no tiene chat); botón «Realizada»; después, si el detalle sigue abierto, cerrarlo con «Cerrar el panel de la cita» | `until`: `cita(Z).status === "realizada"`; ningún `getByRole("alert")` en el detalle. (Las filas siguientes no cambian: una cita realizada sigue ocupando de 15:00 a 15:30.) |
| `P10 con chat el detalle dice que el resultado es de quien lleva la conversación` | clic en `[data-cita="Y"]` (foco en «Dra. Ruiz»); botón «Realizada»; después, cerrar el detalle | `getByRole("alert")` con «Para cambiar esta cita tienes que llevar la conversación del paciente. Ábrela y pulsa «Tomar conversación», o pídele el cambio a quien la lleva.»; `cita(Y).status` sigue `agendada` `// [ya pasa]` |
| `L1 con foco en un consultorio se ven sus franjas` | foco en «Consultorio 2» | `LUN|08:00|13:00`, `LUN|14:00|15:00` y `LUN|15:30|18:00` (de 13:00 a 14:00 nadie atiende; de 15:00 a 15:30 Ruiz está ocupada) |
| `L4 tocar una franja abre el panel en esa hora` | foco en Ruiz; clic 2 px bajo el borde de `LUN|14:00|15:00` | `getByRole("dialog", { name: "Agendar cita" })` visible; «Día» = `LUN`; «Hora» = `14:00`; «Dra. Ruiz» marcada |
| `L4 una hora pasada no abre el panel` | sin foco; `?fecha=` de ayer; clic en la columna de ayer a las 10:00 | `getByRole("status")` con «Esa hora ya pasó. Elige una desde ahora.»; ningún diálogo |
| `P7 una cita nueva de la sede aparece sin recargar` | abrir la Semana de `LUN` y poner foco en «Dra. Ruiz»; después, por API, el propietario agenda a `Persona …-5` con Ruiz, `MAR` 09:00, Valoración, Consultorio 1 (id `N`) | `until` (20 s): `[data-cita="N"]` visible **sin** `reload` (le llegó `booking.updated`); `[data-libre]` de `MAR` ya no cubre 09:00–09:30 |
| `R8 si la ocupación falla la semana sigue` | `page.route("**/api/agenda/ocupacion*", (r) => r.abort())`; abrir la Semana y poner foco; después `unroute` | `[data-cita="A"]` visible; se ve «No se pudieron calcular las horas libres.» y «Reintentar»; ningún `[data-libre]` |

**`panel`** — operador. Por API: `Persona …-3` = `personaSinChat(3)` (sin
chat); `c` = `pacienteNuevo(2)`; `Z` como en `franjas` (la misma persona,
`personaSinChat(5, laureles080)`; la cita se vuelve a crear porque
`limpiarEstado()` la canceló). Antes de abrir nada:
`ponerPrecio(<Diseño de sonrisa>, { precioCentavos: 180000000, sesiones: 2 })`
(§ 2); el `finally` de la sección llama a `quitarPrecio`. El panel se abre
con foco en Ruiz y clic en la franja `LUN|14:00|15:00`, salvo donde dice.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `G1 el panel ocupa el lugar del riel y la rejilla no se mueve` | `boundingBox()` de `[data-semana-recursos]` antes y después de abrir | misma `x` y mismo `width` (±1); la navegación del riel no se ve |
| `M1 el panel dice que agendar no envía mensajes` | — | se ve «Agendar aquí no le envía ningún mensaje a la persona.» |
| `G2 buscar encuentra a la persona por nombre` | escribir «Persona ${CORRIDA}-3» en «Persona» | sale la opción; al elegirla, el panel muestra su nombre y «Cambiar» |
| `G2 buscar encuentra por teléfono` | «Cambiar»; escribir los últimos 8 dígitos del teléfono (`1${CORRIDA}3`; con 7 saldría también `pacienteNuevo(3)` si existiera, que termina igual) | la misma opción |
| `P8 una persona que el operador no ve no sale al buscarla` | con el buscador abierto («Cambiar» si hay una persona elegida): escribir «Persona ${CORRIDA}-5» (la de `Z`, de Laureles) | ninguna opción con ese nombre; sale «Crear a “Persona …-5”». Después, borrar el campo y volver a elegir a `Persona …-3` |
| `M2 con una persona sin chat el panel avisa que no le llegará nada` | con `Persona …-3` elegida | `getByRole("status")` con «Todavía no hay chat con Persona …-3: no le van a llegar recordatorios ni avisos de esta cita. Avísale tú.» |
| `M2 con una persona con chat no dice nada de recordatorios` | «Cambiar»; elegir a `c` | no se ve «no le van a llegar» |
| `G3 crear a una persona nueva desde el panel` | «Cambiar»; escribir `Nueva ${CORRIDA}`; «Crear a “Nueva …”»; «Teléfono con indicativo» = `57302${CORRIDA}7`; «Crear y elegir» | `POST /api/contacts` `201`; queda elegida; sale el aviso de «Todavía no hay chat…» sin esperar |
| `G3 un teléfono repetido elige al que ya existe` | «Cambiar»; crear otra vez con ese teléfono y otro nombre | queda elegida `Nueva …`; en la base hay **un** contacto con ese teléfono |
| `G4 el tipo llega con el de por defecto y dice cuándo termina` | — | «Tipo de cita» = «Valoración · 30 min»; se ve «Termina a las 14:30.» |
| `G4 cambiar el tipo cambia la hora de fin` | elegir «Diseño de sonrisa · 60 min» y volver a Valoración | «Termina a las 15:00.» y otra vez «14:30» |
| `G11 el panel muestra el precio y las sesiones del tipo` | elegir «Diseño de sonrisa · 60 min» | `[data-detalle-tipo]` coincide con `/^Precio: .*1[.,]800[.,]000.* · 2 sesiones$/` (la misma expresión del guion de la 079, que solo mira las cifras); se sigue viendo «Termina a las 15:00.» |
| `G11 un tipo sin precio ni sesiones no muestra la línea` | volver a «Valoración · 30 min» | ningún `[data-detalle-tipo]` |
| `G12 el panel dice por qué se sugiere al doctor` | grupo «Doctor», con «Dra. Ruiz» marcada | `[data-motivo-sugerencia]` dice «Se ofrece a Dra. Ruiz porque va primero en el orden.» |
| `G5 el doctor que no puede sale deshabilitado con su motivo` | grupo «Doctor» | «Dr. Gómez» con `aria-disabled="true"` y «Atiende de 08:00 a 13:00.»; «Dra. Pérez» con «No atiende el lunes.» |
| `G6 el consultorio sugerido llega elegido` | grupo «Consultorio» | «Consultorio 1» con `aria-checked="true"` y «Sugerencia»; «Consultorio 2» con «Libre» |
| `G6 se puede elegir otro consultorio libre` | clic en «Consultorio 2» | `aria-checked="true"` |
| `G7 el bloque fantasma sigue lo elegido` | `[data-day="LUN"] [data-fantasma]` | `data-valido="true"`; contiene «14:00» y «Consultorio 2» o «C2» |
| `G7 una hora que nadie puede lo dice y marca el fantasma` | «Hora» = `15:00` (Ruiz ocupada por `Z`) | `getByRole("alert")` con «Nadie puede a esa hora. Prueba con otra hora.»; `data-valido="false"`; «Agendar cita» deshabilitado |
| `G8 Agendar cita crea la cita en el consultorio elegido` | «Hora» = `14:00`; «Consultorio 2»; «Agendar cita» | `POST /api/bookings` `201`; en la base `sala_id` = C2; aparece `[data-cita="<id>"]`; `getByRole("status")` con «Cita agendada: Nueva …, lunes … a las 14:00, con Dra. Ruiz en Consultorio 2.» y el botón «Ver cita» |
| `G9 si alguien ocupa la hora, el panel lo dice y no crea nada` | abrir en `LUN|15:30|18:00` (15:30), elegir persona; por API el propietario agenda Ruiz `LUN` 15:30; «Agendar cita» | `409`; alerta «Ese horario acaba de ocuparse.»; el diálogo sigue abierto; no hay cita nueva de esa persona |
| `G10 elegir un doctor en el panel mueve el foco` | sin foco; clic en `[data-day="LUN"]` a las 09:00; elegir «Dr. Gómez» | `[data-semana-recursos]` tiene `data-foco="profesional:<Gómez>"` |
| `G12 al elegir a otro doctor la línea de sugerencia desaparece` | «Cerrar»; «Ver todo»; clic en `[data-day="LUN"]` a las 09:30 (llega marcada «Dra. Ruiz», la sugerida); elegir «Dr. Gómez» | antes de elegir: `[data-motivo-sugerencia]` nombra a «Dra. Ruiz»; después: ningún `[data-motivo-sugerencia]` |
| `G1 Esc cierra el panel y el foco vuelve` | abrir con `focus()` + `Enter` sobre una franja; `Escape` | el diálogo no se ve; `document.activeElement` es esa franja (o, si ya no existe, un botón del riel) |

**`hueco`** — operador. Sin citas (solo `limpiarEstado()`).

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `H1 Buscar hueco lista los tipos de cita` | botón «Buscar hueco» | se ven «Valoración · 30 min» y «Endodoncia · 90 min» |
| `H2 salen como mucho 8 horas con doctor y consultorio` | elegir «Valoración · 30 min» | entre 1 y 8 `[data-hueco-fila]`; cada una con un nombre de doctor y «, hasta las » |
| `H2 las horas se dibujan en la rejilla` | — | hay tantos `[data-hueco]` como filas |
| `H3 Tarde deja solo horas desde las 12:00 sin volver a consultar` | contar respuestas de `/api/calendar/availability`; clic en «Tarde» | todas las filas empiezan a las 12:00 o después; el contador no subió |
| `H4 tocar una hora abre el panel con todo puesto` | clic en la primera fila | diálogo «Agendar cita»; «Tipo de cita» = Valoración; «Hora» = la de la fila; un doctor y un consultorio marcados; botón «Volver a los huecos» |
| `H4 Volver a los huecos regresa a la lista` | clic | la lista otra vez, con «Tarde» puesto |
| `H5 sin horas lo dice y ofrece la semana siguiente` | «Cambiar»; «Ortodoncia · 60 min»; «Tarde» | «No quedan huecos de Ortodoncia en la tarde esta semana. Prueba con todo el día.» y el botón «Buscar en la semana siguiente» |
| `H5 Buscar en la semana siguiente avanza la semana` | clic | la URL tiene `fecha=` de `LUN` + 7 |
| `H6 con foco en un doctor solo salen sus horas` | cerrar; foco en «Dr. Gómez»; «Buscar hueco»; Valoración | todas las filas dicen «Dr. Gómez» |

**`accesible`** — operador. Una cita de Ruiz `LUN` 10:00 (Valoración,
Consultorio 1, `personaSinChat(6)`), creada por el propietario.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `X1 el riel se usa con teclado` | `focus()` en «Dra. Ruiz» + `Enter` | `aria-pressed="true"` |
| `X2 cada franja tiene su nombre accesible` | la primera `[data-libre]` de `LUN` | `aria-label` cumple `/^Agendar con Dra\. Ruiz, lunes, \d{1,2} de \p{L}+, libre de 08:00 a 10:00$/u` (el día largo es el de `longDayLabel`: «lunes, 4 de enero», con coma tras el día de la semana) |
| `X1 una franja abre el panel con Enter y el cursor queda en Persona` | `focus()` + `Enter` | diálogo visible; `document.activeElement` es el campo «Persona» |
| `X1 las flechas cambian de consultorio saltando los que no se pueden` | `focus()` en el consultorio marcado; `ArrowDown` | queda marcado el siguiente que `puede` |
| `X2 el problema de la hora es una alerta` | «Hora» = `12:00` (Ruiz no atiende; Gómez sí: elegir Ortodoncia para que nadie pueda) | `getByRole("alert")` no está vacío |
| `X1 Esc cierra primero el panel y después quita el foco` | `Escape`; `Escape` | tras el primero: sin diálogo y Ruiz sigue con `aria-pressed="true"`; tras el segundo: `false` |
| `X3 en tema oscuro la semana tiene todo y no se desborda` | `temaOscuro()` (§ 2) y recargar; foco en Ruiz; el `finally` llama a `temaDeAntes()` | `document.documentElement.getAttribute("data-theme") === "dark"`; riel, `[data-libre]`, `[data-sombra]` y `[data-cita]` visibles; `ancho(page)` |
| `X4 la semana cabe en 390 px` | `setViewportSize({ width: 390, height: 844 })` | `ancho(page)`; se ve «Ver la semana de» |
| `X4 el panel cabe en 390 px` | elegir «Dra. Ruiz» en el selector; tocar una franja | diálogo visible; `ancho(page)`; su `boundingBox()` cabe en la ventana |
| `X4 Buscar hueco cabe en 390 px` | «Buscar hueco» | `ancho(page)` |

### 4.3 La bandera apagada

Se añaden a `scripts/e2e-profesionales-sin-bandera.mjs` estas
comprobaciones, en una sección nueva `semana` (la sexta: hoy tiene
`rutas`, `llaves`, `pantallas`, `citas` y `equipo`). Ese guion corre en dos
modos —`MODO=bandera`, con la app en `PROFESIONALES=off`, y
`MODO=interruptor`, con las banderas encendidas y el interruptor apagado— y
las tres filas valen en los dos. No llama a `limpiarEstado()` (sus rutas dan
`404` con la bandera apagada) y necesita lo que deja una corrida **entera**
de `scripts/e2e-profesionales-gestion.mjs` en la misma base. Su sección
`rutas` recorre el disco: las dos rutas nuevas entran solas en la lista de
«`401` sin sesión, `404` con ella».

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `P5 sin la bandera las dos rutas nuevas son 404` | propietario: `GET /api/agenda/ocupacion?…` y `GET /api/agenda/opciones-de-hora?…` | `404` y `404` |
| `P5 sin la bandera salaId se ignora` | propietario: crea un contacto (`POST /api/contacts`, teléfono `57303${CORRIDA}0`) y le agenda con `POST /api/bookings { kind: "session", contactId, startUtc, salaId: "sala_inventada" }` a una hora libre de `GET /api/calendar/availability` (el guion ya tiene `horaLibre(dia, n)`); el `finally` cancela la cita | `201` (como hoy); `sala_id` nulo |
| `V7 sin la bandera la Semana es la de hoy` | Playwright, `/bookings?vista=semana` | ningún `[data-semana-recursos]`, ninguna navegación de riel, ningún botón «Buscar hueco» |

### 4.4 Regresión

Guiones que ya existen y deben quedar **igual que su línea base** (la toma
la Q01):

| Guion | Protege |
|---|---|
| `scripts/e2e-calendario.mjs` | La Semana y el resto de Citas con el modo apagado (V7, AO2). |
| `scripts/e2e-profesionales-pantallas.mjs` | Día por doctor y por consultorio, el detalle, el diálogo del chat (P6). **Dos filas cambian a propósito** (T06 las corrige): `V2 el filtro de doctor vale en Semana, Mes y Lista` pasa a llamarse `V2 el filtro de doctor vale en Mes y Lista`, y `V1 Citas cabe en 390 px` deja de esperar el selector «Doctor» en Semana (espera «Ver la semana de»). |
| `scripts/e2e-profesionales.mjs`, `-gestion.mjs`, `-cuenta.mjs` | Motor, permisos de la 075 y la cuenta del doctor (incluida la tabla de rutas). |
| `scripts/e2e-profesionales-cerebro.mjs` | R6: el cerebro no se entera. |
| `scripts/e2e-recordatorios.mjs` | La 070 sigue igual. |
| Los guiones de la 078 (`scripts/e2e-disponibilidad*.mjs`, en este mismo entorno) | Fechas sueltas, reservas de consultorio y festivos siguen igual después de tocar `calcularHuecos`, `ventanasDelDia` y `cargarEntrada`. Nombres exactos: T00, fila N13. |
| Los guiones de la 079 (`scripts/e2e-tipos-de-cita*.mjs`) | Corren en su propio entorno (`.env.e2e-079`, app en `:3290`, base `vocero_079_e2e`). La Q06 (paso 9) los corre si ese entorno existe; si no, lo anota. |

### 4.5 Lo que ningún guion afirma

- Si se ve bien: contraste en oscuro, proporciones, si la tira se lee.
- WhatsApp real: que un recordatorio llegue de verdad tras unir el chat (los
  guiones usan el wa-mock y no esperan al barrido; lo cubre la prueba
  unitaria `080 M4 …` sobre `planificarRecordatorios`).
- El motivo `sin_equipamiento` dentro de una misma sede: la clínica de prueba
  no tiene dos consultorios en Laureles. Lo cubre la prueba unitaria.
- El motivo `no_admite_el_tipo`: la clínica de prueba de esta base no tiene
  un tipo con lista de consultorios (los de la 079 viven en su propia base).
  Lo cubre la prueba unitaria; T00 decide si se añade una fila creando el
  tipo por la API de la 079.
- Que la semana marque los festivos: la 080 no los dibuja (spec, «Fuera de
  alcance»).
- Los motivos `habitual`, `menos_citas`, `azar` y `reparto` de la
  sugerencia (G12): la clínica de prueba usa la regla «orden». La frase de
  cada uno la prueba la 079 (`textoDelMotivo`); la 080 prueba en unitarias
  que `sugerencia` lleva el motivo y el origen que devuelve el motor.
- «Abrir conversación» hacia un chat que el operador no ve (P8): haría falta
  una persona con chat en una sede ajena y cita en la propia. La bandeja no
  cambia en la 080; lo que sí afirman los guiones es que el contacto sigue
  en `404` y que no sale al buscarlo.
- El texto del `403` para el `admin` y con la bandera apagada: lo fijan las
  pruebas unitarias `080 P9 …` y la fila `A6 el supervisor que no lleva el
  chat recibe lo de siempre…` que ya tiene el guion sin bandera.
- Los tres textos nuevos del `403` **en pantalla**: su texto exacto lo
  afirma el guion de API; en pantalla se afirma que el detalle de la cita
  pinta el mensaje del servidor (fila `P10 con chat el detalle dice…`, con
  el texto de hoy). El detalle no se toca.
- Que el `admin` y la cuenta del doctor no ganan nada al marcar el
  resultado (P10): no hay cuenta `admin` en estos guiones; lo fija la
  prueba unitaria `080 P10 admin, la cuenta del doctor y la bandera apagada
  siguen como hoy`. Que el doctor marca las suyas ya lo afirma
  `scripts/e2e-profesionales-cuenta.mjs` (regresión).
- Marcar por la API una cita futura o una ya cancelada: el servidor no lo
  impide hoy a quien puede marcar y la 080 no lo cambia (plan § 7.3). Los
  guiones marcan citas `agendada`, que es lo único que ofrece la pantalla.
- Que con la bandera apagada el operador lee lo de hoy: prueba unitaria
  `080 P7 con la bandera apagada el operador lee lo de hoy`. (Con la bandera
  encendida y el interruptor apagado **sí** lee por sede: spec, D15.)
- Un tipo con una sola sesión («1 sesión»): el singular lo fija la prueba
  unitaria de la 079; la 080 usa su mismo texto.

## 5. Textos de pantalla

Los guiones buscan **estos** textos. Entre llaves, lo que cambia. Las
palabras `{Profesional}`, `{Sala}`, `{Servicio}` (y sus plurales, y en
minúscula con `enFrase`) salen del vocabulario; aquí se muestran con
«Clínica». Las horas, con `hhmm` (`09:00`).

### Riel y contexto

| Dónde | Texto |
|---|---|
| Nombre de la navegación | «Doctores y consultorios» |
| Primer botón | «Toda la semana» · debajo, «Doctores y consultorios a la vez» |
| Encabezados | «Doctores» · «Consultorios» |
| Cuenta de cada fila | «{n} hoy · {n} sem.» |
| Días en que atiende | siete letras «L M X J V S D»; las de los días en que atiende, resaltadas (y con `title` «Atiende el lunes») |
| Selector en menos de 1024 px | etiqueta «Ver la semana de» |
| Contexto sin foco | «{n} citas esta semana. Elige doctor o consultorio para ver sus horas libres.» («1 cita esta semana. …») |
| Contexto con foco, sin ocupación | «{Nombre}: {n} citas esta semana.» |
| Contexto con foco | «{Nombre}: {n} citas y {tiempo} libres esta semana. Toca una franja libre para agendar.» |
| Con el panel abierto | «… Toca otra franja para cambiar la hora.» |
| Con huecos | «{Tipo}: {n} huecos esta semana. Toca uno para agendar.» |
| Botón | «Ver todo» |
| Falla la ocupación | «No se pudieron calcular las horas libres.» · «Reintentar» |

### Rejilla

| Dónde | Texto |
|---|---|
| Nombre accesible de una cita | «{persona}, {tipo}, con {doctor}, {consultorio}, {día largo} de {HH:mm} a {HH:mm}» (las partes que falten se omiten) |
| Cabecera del día | «{n} citas» · «1 cita» · «No atiende» · «Sin espacio» · «{h} h {m} libres» · «1 h libre» · «{m} min libres» |
| Franja libre | «Libre {HH:mm}–{HH:mm}» |
| Nombre accesible de la franja | «Agendar con {foco}, {día largo}, libre de {HH:mm} a {HH:mm}» |
| Bloque fantasma sin persona | «Nueva cita» |
| Hora pasada | «Esa hora ya pasó. Elige una desde ahora.» |

### Panel

| Dónde | Texto |
|---|---|
| Título y nombre del diálogo | «Agendar cita» |
| Campos | «Persona» (ayuda: «Nombre o teléfono») · «Día» · «Hora» · «Tipo de cita» · «Doctor» · «Consultorio» |
| Persona elegida | su nombre y el botón «Cambiar» |
| Crear | «Crear a “{texto}”» · «Nombre» · «Teléfono con indicativo» · «Crear y elegir» |
| Teléfono de otra sede | «Ya hay un contacto con ese teléfono en otra sede. Pídele a un supervisor que lo agende.» |
| Falta la persona | «Elige a la persona.» |
| Tipo | «{nombre} · {n} min» · debajo, «Termina a las {HH:mm}.» |
| Detalle del tipo (entre el selector y «Termina a las…»; solo si el tipo tiene precio o sesiones) | «Precio: {precio} · {n} sesiones» · solo «Precio: {precio}» · solo «{n} sesiones». `{precio}` es `formatMoneyCents(precioCentavos, moneda)` |
| Marcas de opción | «Sugerencia» · «Libre» |
| Por qué se sugiere al doctor (debajo de «Doctor»; solo si el elegido es el sugerido) | la frase de `textoDelMotivo` de la 079: «Se ofrece a {nombre} porque va primero en el orden.» · «…porque le atendió la última vez.» · «…porque tuvo con esa persona su última cita.» · «…porque nadie más lo atiende.» · «…porque tiene menos citas ese día.» · «…porque le tocó al azar.» · «…porque le tocó en el reparto.» |
| Siempre | «Agendar aquí no le envía ningún mensaje a la persona.» |
| Botones | «Agendar cita» (mientras guarda, «Agendando…») · «Cerrar» · «Volver a los huecos» |
| Fallan las opciones | «No se pudieron leer las opciones.» · «Reintentar» |
| Persona que no se encuentra | «No se encontró a esa persona.» |
| Hecho | «Cita agendada: {persona}, {día largo} a las {HH:mm}, con {doctor} en {consultorio}.» · «Ver cita» |

Motivos de un doctor (`textoDelMotivoProfesional`):

| Código | Texto |
|---|---|
| `no_hace_el_tipo` | «No atiende lo que elegiste.» |
| `no_atiende_ese_dia` | «No atiende el {día de la semana}.» |
| `fuera_de_horario` | «Atiende de {HH:mm} a {HH:mm}.» · con dos tramos, «Atiende de {…} a {…} y de {…} a {…}.» |
| `otra_sede` | «A esa hora atiende en {sede}.» |
| `ocupado` | «Tiene ocupado de {HH:mm} a {HH:mm}.» |
| `sin_sala` | «Sin consultorio libre a esa hora.» |

Motivos de un consultorio (`textoDelMotivoSala`):

| Código | Texto |
|---|---|
| `otra_sede` | «{doctor} atiende en {sede} a esa hora.» |
| `sin_equipamiento` | «No tiene {equipamiento}.» |
| `no_admite_el_tipo` | «Ahí no se atiende lo que elegiste.» |
| `fijada` | «{doctor} atiende en {consultorio} ese día.» |
| `reservada` | «Con reserva para {doctor} de {HH:mm} a {HH:mm}.» |
| `ocupada` | «No está libre de {HH:mm} a {HH:mm}.» |

Problemas de la hora (`textoDelProblema`):

| Código | Texto |
|---|---|
| `ya_paso` | «Esa hora ya pasó. Elige una desde ahora.» |
| `aviso_minimo` | «Falta menos de {n} h para esa hora. Elige una más adelante.» |
| `muy_lejos` | «Solo se agenda hasta {n} días adelante.» |
| `fuera_de_paso` | «Las citas empiezan cada {n} min.» |
| `cerrado` | «A esa hora el negocio está cerrado.» |
| `cierre` | «Hay un bloqueo a esa hora.» |
| `nadie_puede` | «Nadie puede a esa hora. Prueba con otra hora.» |

Mensajes (`avisoDeMensajes`): los tres de
[plan § 9.3](plan.md#93-lo-que-dice-el-panel).

Errores que vienen del servidor y se muestran tal cual (con las palabras
genéricas, como los que ya existen): «Ese horario acaba de ocuparse.» ·
«Esa sala no se puede usar a esa hora.» · «Esa sala no existe.» · «No puedes
agendar en esa sede.»

Los tres nuevos del `403` al cambiar una cita (los muestra el detalle de la cita en
su alerta; cuándo sale cada uno: [contrato § 6](contracts/agendar-desde-la-semana.md#6-patch-apibookingsid-y-get-apibookingsidopciones-cambian)):

| Caso | Texto |
|---|---|
| Cita con chat que no llevas | «Para cambiar esta cita tienes que llevar la conversación de esta persona. Tómala con «Tomar conversación» o pídele el cambio a un supervisor de la sede de la cita.» |
| Cita sin chat que no es de tus sedes | «Esta cita no tiene chat y no es de una de tus sedes. Pídele el cambio a un supervisor de la sede de la cita o al propietario.» |
| Resultado de una cita sin chat que no es de tus sedes | «Esta cita no tiene chat y no es de una de tus sedes. Su resultado lo marca recepción o un supervisor de la sede de la cita, el propietario o el profesional de la cita desde su cuenta.» |

El resultado de una cita **con** chat que no llevas conserva el texto de
hoy («Para cambiar esta cita tienes que llevar la conversación del paciente.
Ábrela y pulsa «Tomar conversación», o pídele el cambio a quien la lleva.»).
En una cita sin chat de una sede tuya no hay `403`: se marca (P10).

### Buscar hueco

| Dónde | Texto |
|---|---|
| Botón de la barra y título | «Buscar hueco» |
| Paso 1 | «¿Qué se va a agendar?» · filas «{nombre} · {n} min» |
| Paso 2 | el tipo elegido y «Cambiar» · grupo «Jornada»: «Todo el día», «Mañana», «Tarde» |
| Fila | «{HH:mm}» · «{doctor}» · «{consultorio}, hasta las {HH:mm}» |
| Sin horas | «No quedan huecos de {tipo} esta semana.» · «No quedan huecos de {tipo} en la mañana esta semana. Prueba con todo el día.» · «…en la tarde…» |
| Botón | «Buscar en la semana siguiente» |

Regla de redacción (la de la 075): de «tú», sin artículo ni adjetivo pegado
a una palabra del vocabulario («Sin consultorio libre», no «Ningún
consultorio»), y sin la palabra «acomodar».

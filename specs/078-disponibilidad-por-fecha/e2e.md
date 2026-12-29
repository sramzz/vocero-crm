# 078 — Diseño de los guiones E2E

[Spec](spec.md) · [Plan](plan.md) ·
[Contrato](contracts/disponibilidad-por-fecha.md) · [Tareas](tasks.md)

Este archivo dice **qué comprueba cada guion, con qué etiqueta y cómo**. Las
tareas `T` de [tasks.md](tasks.md) lo convierten en código; las `Q` solo
corren los guiones y buscan las etiquetas en el log. Nadie mira la pantalla:
lo que se ve lo afirma Playwright.

## 1. Reglas

Valen **todas** las de
[`specs/075-agenda-por-profesional/e2e.md` § 1](../075-agenda-por-profesional/e2e.md#1-reglas-de-todos-los-guiones)
(etiqueta = criterio + frase; salida distinta de cero si algo falla; dos
corridas seguidas sobre la misma base; calentar antes de medir; nunca
`networkidle`; escuchar después de navegar; condiciones, no esperas; una app y
una base, en serie; guardias; sin secretos en el log; secciones con
`SECCIONES=a,b`). Lo que cambia o se añade:

1. **Etiquetas.** `<ID>` es un criterio de la [spec](spec.md) (`F1`…`G4`),
   una regla (`RG1`…`RG8`) o un anti-objetivo (`AO1`…`AO7`).
2. **Mismo entorno que la 075.** App en `http://localhost:3260`, base
   `vocero_075_e2e`, archivo `.env.e2e-075`. No se crea otra base: la guardia
   de `scripts/lib/profesionales-e2e.mjs` (`guardias`) exige ese nombre, y así
   no se toca. La Q01 de [tasks.md](tasks.md) recrea el entorno si falta.
3. **Fechas lejanas.** La regla 11 de la 075 («todo cae dentro de los 14
   días») no vale aquí. Los días salen de `scripts/lib/profesionales-fechas.mjs`:
   los cercanos, de `semana()` (`LUN`…`SAB`); los lejanos, de la función nueva
   `diaLejano(dia, minimo)` (§ 2). Nunca «hoy» ni «mañana» a secas, salvo en
   las filas que prueban justo eso (F5), que usan `hoyEnBogota()`.
4. **El horizonte se devuelve.** `prepararBase()` deja `maxDaysAhead: 14`.
   Toda sección que lo sube a 120 lo devuelve a 14 en un `finally`.
5. **Estado limpio.** Cada sección empieza con `limpiarEstado()`, que desde
   esta spec también borra, **solo en la organización del propietario**, las
   filas de `franja_fecha` y de `festivo`, y pone en `NULL`
   `booking.serie_fecha_id` antes de borrar las de `serie_fecha`.
6. **Datos propios de la 078**, con nombre fijo y buscados antes de crear
   (una función `prepararFechas()` en cada guion, tras `prepararCatalogo()`):
   - especialidad «Periodoncia 078»;
   - doctor «Dra. Fechas», orden 9, con esa especialidad y **sin** horario
     semanal;
   - tipo de cita «Periodoncia 078», 45 min, con esa especialidad, que el
     agente puede agendar.
   Con eso, las horas de «Periodoncia 078» son solo las de «Dra. Fechas».
   Los ids quedan en `C.esp.periodoncia`, `C.prof.fechas` y
   `C.srv.periodoncia`.
7. **La limpieza es de 10 minutos** en las secciones `sala` y `dia`.
   `prepararBase()` ya deja `bufferMinutes: 10` (comprobado) y los
   consultorios `c1` y `c2` no traen limpieza propia, así que valen esos 10.
   Aun así, esas dos secciones lo fijan al empezar
   (`PUT /api/calendar/settings` con `bufferMinutes: 10`), para que las filas
   de K3 no dependan de lo que otra sección haya dejado.
8. **Lo que la clínica de prueba ya trae** (`DATOS` y `prepararHorarios()` de
   `scripts/lib/profesionales-e2e.mjs`; las filas de abajo cuentan con ello):
   el negocio abre de lunes a sábado de 08:00 a 18:00, con paso de 30 min;
   «Dra. Ruiz» atiende de lunes a viernes 08:00–12:00 y 14:00–18:00 en
   Poblado; «Dr. Gómez», lunes, miércoles y viernes 08:00–13:00 en Poblado y
   martes y jueves 09:00–17:00 en Laureles; «Dra. Pérez», sábados
   08:00–12:00 en Poblado. «Valoración» dura 30 min y **no pide
   especialidad**: la atiende cualquier doctor activo, también «Dra. Fechas»
   (por eso las filas que agendan Valoración dicen con qué doctor, y mandan
   su `profesionalId`). «Diseño de sonrisa» y «Ortodoncia» duran 60 min.
9. **Lo que no se puede pedir por la API**: `POST /api/bookings` con
   `kind: "session"` acepta `sedeId` y `profesionalId`, pero **no**
   `salaId` (el consultorio lo elige el motor: el primero libre por orden,
   `c1` antes que `c2`). Para que una cita caiga en `c2`, bloquea antes `c1`
   a esa hora (`kind: "block"`, con `salaId`). Desactivar un doctor es
   `PATCH /api/agenda/profesionales/{id}` con
   `{ activo: false, confirmarConCitas: true }`; un consultorio,
   `PATCH /api/agenda/salas/{id}` con `{ activa: false, confirmarConCitas: true }`
   (**`activa`**, en femenino). Sin `confirmarConCitas`, con citas por venir
   responden un error y no desactivan.

## 2. Biblioteca: lo que se añade

### `scripts/lib/profesionales-fechas.mjs`

| Función | Hace | Ejemplos (prueba `tests/unit/profesionales-e2e-fechas.test.ts`) |
|---|---|---|
| `diaLejano(dia, minimo, ahora = new Date())` | primer día con ese nombre que está **al menos** `minimo` días después de hoy en Bogotá | ahora `2026-12-29T15:00Z` (martes): `("tue", 70)` → `"2027-03-09"`; `("thu", 70)` → `"2027-03-11"`; `("tue", 0)` → `"2026-12-29"` |

Comprobado a mano: el 29 de diciembre de 2026 es martes; 70 días después es
el martes 9 de marzo de 2027.

### `scripts/lib/profesionales-e2e.mjs`

- `limpiarEstado()`: lo de la regla 5, **antes** de `prepararCatalogo()`.
- Nada más cambia. La guardia de la base no se toca.

## 3. `scripts/e2e-disponibilidad.mjs` — la API

`guardias({ profesionales: true })`, `prepararBase()`, `prepararCatalogo()`,
`prepararFechas()`, `prepararHorarios()`, `encenderModo()`. Cuentas (con
`cuentaDeEquipo(email, rol, sedeIds)`): un supervisor de Poblado, un
supervisor de Laureles, un operador y una cuenta de rol `profesional`
vinculada a «Dra. Fechas» con
`PATCH /api/agenda/profesionales/{id}` y `{ memberId }` (como `vincularARuiz`
en `scripts/e2e-profesionales-cuenta.mjs`; se repite tras cada
`limpiarEstado()`). Días:
`LEJ1 = diaLejano("tue", 70)`, `LEJ2 = sumarDias(LEJ1, 2)`, `LEJ3 = sumarDias(LEJ1, 7)`,
`LEJ4 = sumarDias(LEJ1, 14)`.

Abreviaturas de las tablas: **guardar** = `POST /api/agenda/disponibilidad/fechas`;
**simular** = lo mismo con `?simular=1`; **quitar** =
`POST /api/agenda/disponibilidad/fechas/quitar`; **horas** =
`GET /api/calendar/availability?from=&to=&servicioId=` con sesión;
**agendar** = `POST /api/bookings` con `kind: "session"` (cuerpo como en
`scripts/e2e-profesionales.mjs`). «`422 x`» quiere decir `status === 422` y
`json.error.code === "x"`.

### Sección `festivos`

| Etiqueta | Cómo |
|---|---|
| `G1 la lista de festivos se guarda y se lee` | `PUT /api/agenda/festivos` con dos fechas → 200; `GET` devuelve las dos, ordenadas. |
| `G1 una fecha repetida se rechaza con 422 datos_invalidos` | `PUT` con la misma fecha dos veces. |
| `RG5 un supervisor no edita los festivos (403)` | el `PUT` con la sesión del supervisor de Poblado. |
| `G4 un festivo no quita horas del horario semanal` | festivo en `MAR`; **horas** de Valoración en `MAR` → más de 0. |

### Sección `fechas` (sube el horizonte a 120)

| Etiqueta | Cómo |
|---|---|
| `F1 una fecha suelta se guarda y sus horas se ofrecen` | **guardar** a «Dra. Fechas» `LEJ1` 09:00–12:00 en Poblado, sin consultorio → 200 `aplicado`; **horas** de Periodoncia en `LEJ1` → más de 0 y todas con `profesional.id === C.prof.fechas`. |
| `F2 un doctor sin horario semanal solo se ofrece en sus fechas` | **horas** de Periodoncia en `sumarDias(LEJ1, 1)` → 0. |
| `F2 la fecha se suma al horario semanal` | **guardar** a «Dra. Pérez» (semanal: sábado) `MIE` 14:00–16:00; **horas** de Ortodoncia de `LUN` a `SAB` → hay en `MIE` y en `SAB`. |
| `F3 un cruce con el horario semanal se omite con cruza_semanal` | **simular** a «Dra. Ruiz» `LUN` 09:00–10:00 → `dias[0].motivo === "cruza_semanal"` y `guardables === 0`. |
| `F3 un cruce con otra fecha se omite con cruza_fecha` | **simular** a «Dra. Fechas» `LEJ1` 11:00–13:00. |
| `F4 fuera del horario del negocio se omite con fuera_de_horario` | **simular** `LEJ2` 17:00–19:00. |
| `F4 un día que el negocio no abre se omite con cerrado` | **simular** el domingo siguiente a `LEJ1` (`sumarDias(LEJ1, 5)`). |
| `F5 hoy y ayer no se pueden cargar` | **simular** con `hoyEnBogota()` y el día anterior → motivos `hoy` y `pasado`. |
| `F6 de varios días se guardan los que sirven y se listan los omitidos` | **guardar** `[LEJ1, LEJ2, LEJ3]` 09:00–12:00 → 200; `creadas` solo de `LEJ2` y `LEJ3`; `dias` trae `LEJ1` como `omitido`. |
| `F6 sin ningún día válido no se guarda nada (422 sin_dias_validos)` | **guardar** solo `LEJ1` 09:00–12:00 otra vez; el conteo de `franja_fecha` no cambia. |
| `AO7 la respuesta trae todos los días con su estado` | en la respuesta de la fila F6: `dias.length === 3` y cada uno con `estado`. |
| `F7 cambiar las horas de un día reemplaza la fila` | **guardar** `LEJ2` 10:00–11:00 con `reemplaza: { alcance: "dia", ids: [id de LEJ2] }` → la fila vieja no existe y hay una con 10:00–11:00. |
| `F7 quitar un día lo borra` | **quitar** `{ alcance: "dia", ids: [id de LEJ3] }` → 200; la fila no existe. |
| `RG4 las filas nuevas llevan la organización del propietario` | SQL: ninguna fila de `franja_fecha`, `serie_fecha` ni `festivo` con otra `organization_id`. |

### Sección `sala` (horizonte 120, limpieza 10)

En `LEJ1` (martes) «Dra. Ruiz» atiende en Poblado por su horario semanal.

| Etiqueta | Cómo |
|---|---|
| `K1 sin consultorio la fecha queda con cualquiera libre` | **guardar** `LEJ2` 09:00–12:00 sin `salaId` → `creadas[0].salaId === null`. |
| `K2 con consultorio fijo la cita queda en ese consultorio` | **guardar** `LEJ1` 09:00–12:00 con `salaId: C.salas.c2`; **agendar** Periodoncia a las 09:00 de `LEJ1` con «Dra. Fechas» → la cita tiene `sala_id = c2` (sin la regla sería `c1`, que va primero). |
| `K2 con el fijo ocupado esa hora no se ofrece` | bloqueo de `c2` de 10:00 a 11:00 de `LEJ1` (`POST /api/bookings`, `kind: "block"`, `salaId`); **horas** de Periodoncia en `LEJ1` no traen 09:30, 10:00 ni 10:30 (la cita de 45 min cruzaría el bloqueo) y sí traen 11:00. |
| `K3 otro doctor no recibe el consultorio reservado` | reserva de `c1` para «Dra. Fechas» en `LEJ3` 09:00–12:00; **agendar** Valoración con «Dra. Ruiz» a las 09:00 de `LEJ3` → `sala_id = c2`. |
| `K3 con el otro ocupado, el reservado no se le da (409 slot_taken)` | con esa cita en `c2` (ocupado hasta las 09:40), **agendar** Valoración con «Dra. Ruiz» a las 09:30 → `409 slot_taken`. |
| `K3 la limpieza de otro doctor no entra en la reserva` | en otro día lejano sin nada más (`LEJ4 = sumarDias(LEJ1, 14)`), reserva de `c1` 09:00–12:00; **agendar** Valoración con «Dra. Ruiz» a las 08:30 (terminaría a las 09:00 y limpiaría hasta las 09:10) → `sala_id = c2`. Sin la regla sería `c1`. |
| `K3 cambiar consultorio no ofrece el reservado` | `GET /api/bookings/{id}/opciones` de la cita de las 09:00 → `salas` no trae `c1`. |
| `K3 una reserva y una cita a la vez no quedan cruzadas` | 4 rondas en días lejanos distintos en que «Dra. Ruiz» atiende (los martes `sumarDias(LEJ1, 21)`, `28`, `35` y `42`: caen dentro de los 120 días), con `c2` bloqueado: `Promise.all` de **guardar** a «Dra. Fechas» con `salaId: c1` (14:00–16:00) y **agendar** Valoración con «Dra. Ruiz» a las 14:00. Después, por SQL: no existen a la vez la fila con `sala_id = c1` y la cita de Ruiz en `c1`. |
| `K4 simular dice Libre N de M y el motivo` | un día, bloqueo de `c1` y, a esa hora, cita de Valoración con «Dra. Ruiz» (cae en `c2`: regla 9); **simular** a «Dra. Fechas» ese día y otro con `salaId: c2`, en horas que cruzan la cita → la entrada de `c2` en `salas` trae `libres: 1`, `de: 2` y un motivo. |
| `K4 el día con el fijo ocupado se guarda como cualquiera libre` | **guardar** eso mismo → la fila de ese día tiene `sala_id` nulo y la del otro, `c2`; `dias[].sala` dice `"cualquiera"` y `"fija"`. |
| `K6 un consultorio fijo desactivado deja la fecha como cualquiera libre` | desactiva `c2` (`PATCH /api/agenda/salas/{id}` con `{ activa: false, confirmarConCitas: true }`); **horas** de Periodoncia de un día con `c2` fijo → más de 0. En `finally`, se reactiva (`{ activa: true }`). |
| `AO1 ninguna cita de otro doctor quedó en un consultorio reservado` | SQL al final: 0 citas activas cuyo consultorio y horas (con limpieza) cruzan una `franja_fecha` con `sala_id` de **otro** doctor. |

### Sección `series` (horizonte 120)

| Etiqueta | Cómo |
|---|---|
| `E1 cada martes y jueves hasta una fecha crea una fila por día` | **guardar** a «Dra. Fechas», 09:00–12:00 en Poblado, con `repetir: { dias: ["tue","thu"], desde: LEJ1, hasta: sumarDias(LEJ1, 20), omitirFestivos: true }` → 6 filas con el mismo `serie_id` y `repite = true` en `serie_fecha`. |
| `E2 la serie omite los festivos y los lista` | festivo en `LEJ3`; después, **guardar** otra serie con la misma regla y **otras horas** que no se crucen con la de E1 (16:00–17:00: con las mismas horas todos los días darían `cruza_fecha` y la respuesta sería `422 sin_dias_validos`, sin `dias`) → 200; `dias` trae `LEJ3` como `omitido` / `festivo` y la serie nueva no tiene fila de `LEJ3` (tiene 5). |
| `E3 solo este día saca el día de la serie` | **guardar** `LEJ2` 10:00–11:00 con `reemplaza: { alcance: "dia", ids }` → esa fila tiene `serie_id` nulo; las demás, intactas. |
| `E3 toda la serie cambia los días por venir` | **guardar** con el mismo `repetir`, 14:00–16:00 y `reemplaza: { alcance: "serie", serieId }` → todas las filas de la serie tienen 14:00–16:00 y el mismo `serie_id`. |
| `E3 quitar toda la serie borra sus días por venir` | **quitar** `{ alcance: "serie", serieId }` → 0 filas con ese `serie_id`. |
| `E4 varios días guardados juntos comparten grupo` | **guardar** `dias: [LEJ1, LEJ2]` → las dos filas comparten `serie_id` y su serie tiene `repite = false`. |

### Sección `ausencias` (horizonte 120)

| Etiqueta | Cómo |
|---|---|
| `U1 no atiende todo el día crea una ausencia por día` | **guardar** `clase: "no_atiende"`, `todoElDia: true`, `dias: [LEJ1, LEJ2]` → 2 bloqueos con `profesional_id` y el mismo `serie_fecha_id`. |
| `U1 nadie agenda encima de la ausencia` | **guardar** «No atiende» a «Dra. Ruiz» `MAR` 08:00–12:00; **horas** de Diseño de sonrisa con Ruiz en `MAR` no traen ninguna antes de las 12:00. |
| `U1 no atiende por horas con repetición crea una ausencia por semana` | `repetir` los martes por tres semanas, 09:00–10:00 → 3 bloqueos de 60 min. |
| `U2 un día que ya tiene ausencia se omite con ya_no_atiende` | **simular** otra vez `LEJ1` todo el día. |
| `U3 quitar toda la serie cancela sus ausencias` | **quitar** `{ alcance: "serie", serieId }` → los bloqueos quedan `cancelada`. |

### Sección `pendientes` (horizonte 120)

| Etiqueta | Cómo |
|---|---|
| `Y1 quitar una fecha sin citas aplica al instante (200)` | **quitar** una fecha sin citas. |
| `Y1 el cambio del propio doctor deja aviso en Pendientes` | con la cuenta de «Dra. Fechas», **guardar** una fecha → 200 y un `pendiente_agenda` `cambio_aplicado` más que antes. |
| `Y2 quitar una fecha con una cita queda en Pendientes (202) y nada cambia` | cita de Periodoncia en `LEJ1` 09:00; **quitar** `LEJ1` → 202; la fila sigue. |
| `Y2 las horas que se sueltan dejan de ofrecerse` | **horas** de Periodoncia en `LEJ1` → 0. |
| `Y4 otra fecha del mismo doctor se puede cambiar con una solicitud abierta` | **guardar** `LEJ2` → 200. |
| `Y4 el día en Pendientes no admite otro cambio (en_pendientes)` | **simular** `LEJ1` 14:00–15:00 → `motivo === "en_pendientes"`. |
| `Y3 aprobar con la cita sin resolver responde que faltan citas` | `PATCH /api/agenda/solicitudes/{id}` con `{ accion: "aprobar" }` → `409 citas_sin_resolver` (rechazar y retirar son la misma ruta con `accion: "rechazar"` / `"retirar"`; responden `200 { estado }`). |
| `Y3 rechazar deja la fecha como estaba` | rechazar → la fila sigue y **horas** vuelve a traer `LEJ1`. |
| `Y3 con la cita cancelada, aprobar aplica el cambio` | otra solicitud igual; cancelar la cita; aprobar → la fila ya no existe. |
| `Y4 la regla de una solicitud de horario semanal no cambia (409 ya_hay_solicitud)` `// [ya pasa]` | dos `PUT …/franjas` de «Dra. Ruiz» que dejan citas fuera: el segundo, `409`. |
| `Y5 un cambio del horario semanal no cuenta la cita de una fecha suelta` | «Dra. Pérez»: fecha `MIE` 14:00–16:00 con una cita de Ortodoncia a las 14:00; `PUT …/franjas?simular=1` con su sábado de 08:00 a 11:00 → `afectadas` no trae esa cita. |
| `AO2 el horario semanal se guarda sin tocar la cita de la fecha suelta` | el mismo `PUT` sin simular → 200 `aplicado` y la cita sigue `agendada`. |
| `Y6 un horario semanal que se cruza con una fecha suelta se rechaza (422 franjas_invalidas)` | `PUT …/franjas` de «Dra. Pérez» con miércoles 13:00–17:00. |
| `Y7 desactivar al doctor retira todas sus solicitudes y sus pendientes` | dos solicitudes de fechas abiertas de «Dra. Fechas» (dos días, cada uno con cita); desactivarla (`PATCH /api/agenda/profesionales/{id}` con `{ activo: false, confirmarConCitas: true }`: tiene citas por venir, y sin `confirmarConCitas` la ruta no desactiva) → las dos `retirada` y 0 pendientes abiertos con esos `solicitud_id`. En `finally`, se reactiva (`{ activo: true }`). |

### Sección `recursos` (horizonte 120)

| Etiqueta | Cómo |
|---|---|
| `AO3 el doctor con solo fechas aparece en los recursos de Citas` | con el supervisor de Poblado, `GET /api/bookings?from=LEJ1&to=LEJ1` → `recursos.profesionales` trae a «Dra. Fechas». |
| `K5 los recursos traen la fecha con su consultorio` | en esa respuesta, `recursos.fechas` trae la fila de `LEJ1` con su `salaId`. |
| `AO3 con solo fechas sueltas el interruptor enciende` | deja sin franjas semanales a los tres doctores (`PUT …/franjas` con `[]`), apaga y enciende «Agendar por doctor» → `GET /api/calendar/settings` trae `profesionales.requisitos` vacío. `limpiarEstado()` de la sección siguiente devuelve los horarios. |

### Sección `cerebro` (horizonte 120)

Una conversación nueva con `pacienteNuevo(n)`. Las llamadas, con `cerebro()`.

| Etiqueta | Cómo |
|---|---|
| `H2 sin horas cerca el reparto salta al primer día con agenda` | fecha de «Dra. Fechas» en `LEJ1`; `GET /api/bot/availability?conversationId=…&limit=12&perDay=3&days=5&servicioId=<periodoncia>` → `slots[0].dayIso === LEJ1`, `query.windowStart === LEJ1`, `query.emptyUntil === sumarDias(LEJ1, -1)`. |
| `AO4 con fechas dentro del horizonte la lista no llega vacía` | en esa respuesta, `slots.length > 0` y `query.motivoVacio == null`. |
| `H2 con horas cerca el reparto no salta` | lo mismo sin `servicioId` (Valoración) → `query.emptyUntil === null`. |
| `RG8 la respuesta conserva las llaves de siempre` | `query` trae `date`, `status`, `coveredUntil`, `horizonEnd` y `perDay`. |
| `H3 un día a 75 días responde available` | con `date=LEJ1` → `query.status === "available"` y horas. |
| `H3 más allá del horizonte responde beyond_horizon` `// [ya pasa]` | `date` a 130 días. |
| `H4 el agente reserva la hora lejana` | `POST /api/bot/bookings` con la primera hora (cuerpo como en `scripts/e2e-profesionales-cerebro.mjs`) → la cita existe con `profesional_id` de «Dra. Fechas» y `servicio_id` de Periodoncia. |

### Sección `permisos`

| Etiqueta | Cómo |
|---|---|
| `RG5 un operador no lee la disponibilidad (403)` | `GET /api/agenda/disponibilidad?…` y `…/profesionales` con el operador. |
| `RG5 un supervisor no carga fechas en una sede ajena (403)` | el supervisor de Laureles **guarda** una fecha en Poblado. |
| `RG5 el doctor carga sus fechas y no las de otro` | la cuenta de «Dra. Fechas»: **guardar** lo suyo → 200; **guardar** a «Dra. Ruiz» → 403. |
| `L1 la cuenta del doctor solo recibe su perfil en el panel` | `GET …/disponibilidad/profesionales` → un solo doctor. |

## 4. `scripts/e2e-disponibilidad-pantallas.mjs` — las pantallas

Mismo arranque que § 3. Sesiones con `nuevaSesion` (1440×900). Cada primera
visita con `visitar(page, ruta)`. Los días se buscan por `[data-fecha="…"]`;
los tipos de dibujo, por `[data-clase="…"]` ([plan § 9](plan.md#9-pantallas)).
Los datos que una fila necesita se crean por la API antes de abrir la página.

| Sección | Etiqueta | Cómo |
|---|---|---|
| `vista` | `L1 Citas muestra el interruptor y lleva a Disponibilidad` | propietario en `/bookings`: clic en «Disponibilidad» → la URL es `/bookings/disponibilidad` y se ve el título «Disponibilidad». |
| `vista` | `L1 el operador no ve el interruptor y la ruta lo devuelve a Citas` | operador: no hay enlace «Disponibilidad»; `goto("/bookings/disponibilidad")` termina en `/bookings`. |
| `vista` | `L2 se ven tres meses y solo los días que el negocio abre` | 3 regiones de mes; ningún `[data-fecha]` cae en domingo (el negocio de la prueba abre de lunes a sábado). |
| `vista` | `L2 mes siguiente avanza el rango` | clic en «Mes siguiente» → aparece un `[data-fecha]` del cuarto mes. |
| `vista` | `L3 cada tipo se dibuja con su marca` | un día con consultorio fijo tiene `[data-clase="fija"]` con el texto del consultorio; otro, `cualquiera`; un día de horario semanal, `semanal`; una ausencia, `no-atiende`; un festivo, `data-festivo`. |
| `vista` | `L3 el nombre del día dice lo que tiene` | el `aria-label` del día con fecha contiene «atiende 09:00–12:00». |
| `vista` | `L4 el panel lista al doctor con +N días` | la fila de «Dra. Fechas» contiene «+2 días». |
| `vista` | `L5 cada semana es de solo lectura y enlaza al editor` | con «Dra. Ruiz»: «Cada semana» lista sus franjas, no hay campos de hora, y «Editar horario semanal» lleva a `/settings/profesionales/<id>`. |
| `vista` | `L5 sin horario semanal lo dice` | con «Dra. Fechas»: «No tiene horario semanal. Solo atiende los días agregados.» |
| `seleccion` | `L6 un clic abre el formulario de ese día` | clic en `LEJ2` → diálogo «Agregar horario» con ese día. |
| `seleccion` | `L6 arrastrar elige un rango` | `mouse.down` en un día, `mouse.move` a tres días después, `mouse.up` → 4 `[data-elegido="true"]` (menos los que el negocio no abre) y la barra «N días elegidos». |
| `seleccion` | `L6 mayús + clic elige desde el último día` | clic en un día, `click({ modifiers: ["Shift"] })` en otro → los de en medio quedan elegidos. |
| `seleccion` | `L6 con el teclado se elige y Escape cierra` | foco en un día, `ArrowRight`, `Enter` → formulario del día siguiente; `Escape` → se cierra. |
| `seleccion` | `F5 hoy no se puede elegir y dice por qué` | el botón de hoy está deshabilitado (`aria-disabled`) y su `aria-label` contiene «hoy ya está en curso». |
| `formulario` | `F1 guardar un día lo dibuja en el calendario` | elegir día, 09:00–12:00, «Guardar» → aparece `[data-clase="cualquiera"]` en ese día. |
| `formulario` | `F6 con varios días el botón dice Guardar N días y lista los omitidos` | tres días, uno con cruce → el botón dice «Guardar 2 días» y se lee «Se omite 1 día». |
| `formulario` | `K4 el consultorio ocupado dice su motivo` | con una cita de otro doctor en `c2`: el botón de «Consultorio 2» dice «Ocupada» o «Libre 1 de 2» y su motivo. |
| `formulario` | `K4 el aviso dice qué día quedó con cualquiera libre` | tras guardar con `c2` fijo: texto «queda con cualquiera libre». |
| `formulario` | `G2 un festivo avisa y deja guardar` | elegir un festivo → «es festivo»; «Guardar» está habilitado. |
| `formulario` | `L7 la nota dice cuándo lo ofrecerá el agente` | con el horizonte en 14 y un día lejano: «El agente los ofrecerá cuando falten 14 días». |
| `formulario` | `L8 deshacer quita lo recién guardado` | tras guardar, clic en «Deshacer» → el dibujo desaparece y la API ya no trae la fila. |
| `formulario` | `Y2 con citas afectadas avisa y el día queda En Pendientes` | día con cita; «Quitar día» → «1 cita queda por fuera»; «Continuar» → `[data-clase="pendiente"]` en ese día. |
| `series` | `E1 la frase dice la regla` | «Repetir: Cada semana», martes y jueves, «Hasta» → se lee «Cada martes y jueves, hasta el». |
| `series` | `E3 al editar un día de una serie se elige Solo este día o Toda la serie` | clic en un día de la serie → los dos botones, y ningún «Este y los siguientes». |
| `series` | `E4 en un grupo se elige Solo este día o Los N días` | clic en un día de un grupo de 2 → «Los 2 días». |
| `noatiende` | `U1 No atiende todo el día se dibuja rayado` | «No atiende», «Todo el día», «Guardar» → `[data-clase="no-atiende"]`. |
| `noatiende` | `U4 el editor semanal enlaza a la vista en No atiende` | en `/settings/profesionales/<id>`: se ve el título «No atiende», no hay botón «Guardar ausencia», y «Agregar ausencia» lleva a `/bookings/disponibilidad?profesional=<id>&accion=no-atiende` con el formulario «Nueva ausencia» abierto. |
| `noatiende` | `U4 el diálogo Bloquear de Citas sigue igual` `// [ya pasa]` | en Citas, clic en el botón «Bloquear horario» → el diálogo «Bloquear horario» trae el campo «Aplica a» (así lo abre la sección `citas` de `scripts/e2e-profesionales-pantallas.mjs`, `llenarBloqueo`). |
| `copiar` | `X1 copiar el horario de otro doctor llena el editor sin guardar` | editor de «Dra. Fechas»: «Copiar horario de…» → «Dra. Ruiz» → aparecen sus franjas; la API sigue devolviendo `franjas: []` hasta «Guardar». |
| `copiar` | `X2 copiar un día a otros días los reemplaza` | en el lunes, «Copiar a…» martes y miércoles → esos días muestran las franjas del lunes; tras «Guardar», la API las trae. |
| `copiar` | `X3 copiar una fecha a otros días crea fechas nuevas` | «Copiar a otros días» de una fecha → elegir dos días → «Guardar 2 días» → la API trae 2 filas más con las mismas horas y el mismo consultorio. |
| `dia` | `K5 la vista por consultorio dibuja la reserva` | Citas → Día en `LEJ1` → «Por consultorio»: la columna de `c2` tiene `[data-reserva]` con «Reservado» y «Dra. Fechas». |
| `dia` | `AO3 la columna del doctor no sombrea las horas de su fecha suelta` | «Por doctor» en `LEJ1`: la columna de «Dra. Fechas» existe (`[data-recurso="<su id>"]`) y ninguna de sus sombras (`[data-sombra]` dentro de la columna) cubre de 09:00 a 12:00. La columna mide 24 horas de alto: con `getBoundingClientRect()` de la columna y de cada sombra, ninguna sombra se cruza con la franja que va de `9/24` a `12/24` del alto de la columna (con 2 px de margen). Ningún guion de la 075 mide las sombras: esta comprobación es nueva. |
| `ajustes` | `G1 se agrega y se quita un festivo en Ajustes` | Ajustes → Agenda → «Festivos»: agregar fecha y nombre → aparece y la API lo trae; «Quitar» → desaparece. |
| `ajustes` | `H1 el campo Agenda abierta admite 120` | el campo `#ahead` tiene `max="120"`; escribir 120 y «Guardar» → la API trae 120. En `finally`, 14. |
| `cuenta` | `L1 Mi disponibilidad abre la vista fija en el doctor` | la cuenta de «Dra. Fechas» en `/bookings/disponibilidad`: título «Disponibilidad», sin lista de otros doctores. |
| `cuenta` | `L5 la cuenta del doctor edita su semana en su propia ruta` | «Editar horario semanal» lleva a `/bookings/disponibilidad/semana`, con el título «Horario de la semana». |
| `movil` | `L9 en 390 px hay selector de doctor y hoja inferior` | contexto de 390×844: un `select` de doctor; al tocar un día, el formulario ocupa el ancho y está pegado abajo. |
| `movil` | `L9 en tema oscuro la vista cambia con los tokens de la app` | con el tema oscuro puesto como lo hace la app: la cookie `vocero-theme=dark` en el contexto antes de abrir la página (`context.addCookies([{ name: "vocero-theme", value: "dark", url: BASE }])`; `src/server/apariencia.ts` pinta entonces la pareja oscura del tema del negocio y `<html>` trae `data-theme="dark"`, que la fila también afirma), el fondo calculado de la vista es distinto del claro y ningún elemento de la vista trae un color fijo en `style` (`[style*="#"]` → 0). |

## 5. `scripts/e2e-disponibilidad-sin-bandera.mjs`

App arrancada con `AGENDA=on PROFESIONALES=off`.
`guardias({ profesionales: false })`. Modelo:
`scripts/e2e-profesionales-sin-bandera.mjs`.

| Etiqueta | Cómo |
|---|---|
| `RG3 las rutas de disponibilidad responden 404` | con sesión: `GET /api/agenda/disponibilidad`, `GET …/disponibilidad/profesionales`, `POST …/disponibilidad/fechas`, `POST …/fechas/quitar`, `GET` y `PUT /api/agenda/festivos` → todas 404. |
| `RG3 las páginas de disponibilidad responden 404` | `GET /bookings/disponibilidad` y `/bookings/disponibilidad/semana` con sesión → 404. |
| `H6 la agenda clásica admite 120 días` | `PUT /api/calendar/settings` con `maxDaysAhead: 120` → `GET` trae 120. |
| `H6 el reparto clásico salta al primer día con agenda` | horario del negocio solo el día de la semana de `hoy + 3`; `GET /api/bot/availability?…&days=2` → `slots[0].dayIso` es ese día y `query.emptyUntil` el anterior. En `finally`, el horario y el horizonte de antes. |

## 6. Regresión

Se corren antes (Q01) y después (Q05, Q07, Q09), y sus `FAIL` se comparan
con `diff`:

- los cinco de `scratch/regresion-075.sh`: `e2e-calendario`,
  `e2e-citas-meet`, `e2e-recordatorios`, `e2e-bajas` y `e2e-selftest`, cada
  uno sobre su base;
- los de la 075, con `scratch/regresion-api-078.sh` (lo crea la Q01):
  `e2e-profesionales`, `-cerebro`, `-cuenta` y `-gestion`, **cada uno sobre
  una base nueva y con la app recién arrancada**; `-sin-bandera`, sobre la
  base que deja `-gestion` y con `PROFESIONALES=off` (no prepara nada: usa su
  cita y sus cuentas); y `-pantallas`, sobre otra base nueva. Correrlos uno
  tras otro sobre la misma base, o con la misma app, da fallos que no son de
  la 078.

Lo que cambia **a propósito** en los guiones de la 075:

- `scripts/e2e-profesionales-sin-bandera.mjs`: `BOT_QUERY_DE_ANTES` gana
  `windowStart` y `emptyUntil` (H6; tarea T04);
- `scripts/e2e-profesionales-pantallas.mjs` (U4 y L1; tarea T29b):
  - sección `horario`, las **tres** filas que usan «Guardar ausencia»:
    `D3 No atiende crea una ausencia y Quitar la borra`,
    `D3 una ausencia de varios días se guarda de una vez` y
    `D3 una ausencia que pisa citas avisa cuántas caen`. La ausencia se crea
    desde la vista nueva (enlace «Agregar ausencia»); «Quitar» sigue en el
    editor. La de varios días pasa a esperar **una ausencia por día** (U1) en
    vez de una sola de 72 horas, y la que pisa citas, el aviso del
    formulario nuevo;
  - sección `pendientes`: el paso que abre `/bookings/disponibilidad` para
    «Retirar solicitud» abre `/bookings/disponibilidad/semana`;
  - sección `doctor`: `P3 Mi disponibilidad es el editor de su horario` y la
    fila `S2 …` que sigue en esa página usan
    `/bookings/disponibilidad/semana` (ahí están el campo «Lunes, franja 2:
    inicio» y el editor); `P3` comprueba además que «Mi disponibilidad» del
    menú lleva a la vista.

Sus etiquetas no cambian, así que la comparación con la línea base sigue
valiendo.

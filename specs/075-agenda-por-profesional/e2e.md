# 075 — Diseño de los guiones E2E

[Spec](spec.md) · [Plan](plan.md) · [Contrato](contracts/agenda-profesionales.md) ·
[Tareas](tasks.md) · [Guía rápida](quickstart.md)

Este archivo dice **qué comprueba cada guion, con qué etiqueta y cómo**. Las
tareas `T` de la fase 10 de [tasks.md](tasks.md) lo convierten en código; las
`Q` solo corren los guiones y buscan las etiquetas en el log. Nadie mira la
pantalla: lo que se ve lo afirma Playwright.

Modelo a copiar: `scripts/e2e-panel-contacto.mjs` (forma, `ok`, `until`,
resumen y salida) y `scripts/e2e-recordatorios.mjs` (sesiones, `sql`,
plantillas del wa-mock, citas de Laboratorio por SQL).

## 1. Reglas de todos los guiones

1. **Etiqueta = criterio + frase.** Cada comprobación es
   `ok("<ID> <frase>", cond, extra)`. `<ID>` es un criterio de la
   [spec](spec.md) (`C1`…`N3`), una regla (`R1`…`R9`) o un anti-objetivo
   (`AO1`…`AO7`) — numerados en [tasks.md § Trazabilidad](tasks.md#trazabilidad).
   El log imprime `  OK  <ID> <frase>` o `  FAIL <ID> <frase> — extra`.
   En las tablas, «`409 slot_taken`» quiere decir `status === 409` **y**
   `json.error.code === "slot_taken"` (la forma de error de hoy: ver
   `rechazado()` en `scripts/e2e-recordatorios.mjs`). Las
   etiquetas no se repiten dentro de un guion. La `Q` final busca cada
   etiqueta de la tabla con `grep -F`: **no cambies una etiqueta sin cambiar
   la tabla**.
2. **Sale distinto de cero si algo falla.** Última línea:
   `` `\n${checks - failures}/${checks} comprobaciones OK` `` y
   `process.exit(failures ? 1 : 0)`. Una excepción no capturada también
   cuenta como fallo (`main().catch(e => { console.error(e); process.exit(1) })`).
3. **No asume el estado inicial.** Cada guion corre **dos veces seguidas sobre
   la misma base** y las dos salen verdes. Para eso:
   - todo lo que crea lleva nombres fijos y se busca antes de crear (catálogo)
     **o** lleva el sufijo de la corrida (`CORRIDA = String(Date.now() % 1e6).padStart(6, "0")`,
     siempre 6 cifras): teléfonos de pacientes, nombres de plantillas,
     nombres de doctores de relleno, y el correo de una cuenta que la
     corrida da de baja (una cuenta retirada no se puede volver a crear ni
     entra);
   - cada guion (salvo el de la migración y el de la bandera apagada)
     llama **una vez**, antes de su primera sección, a `prepararBase()` y
     `prepararCatalogo()`, y crea con `cuentaDeEquipo` las cuentas que usa:
     las `Q` lo corren sobre una base recién creada (`scratch/base-075.sh`),
     sin propietario ni WhatsApp;
   - cada sección empieza con `limpiarEstado()` (§ 3) y nunca cuenta
     absolutos de tablas que crecen: compara **antes y después**;
   - lo que una sección cambia del catálogo (desactivar una sala, cambiar la
     regla) lo deshace en un `finally`.
4. **Calentar antes de medir.** `next dev` compila cada ruta la primera vez
   que se pide (hasta 20 s). Antes de cualquier comprobación con tiempo
   (`until` con plazo corto, carreras con `Promise.all`), pide la ruta una vez
   y descarta la respuesta. En Playwright, la primera visita a cada página se
   hace con `visitar(page, ruta)`: `goto` con `domcontentloaded` más
   `waitForLoadState("load")`, y después cada comprobación espera su propio
   elemento con plazo largo. **Nunca `networkidle`**: toda página con sesión
   mantiene abierta `/api/events` (SSE) y `networkidle` no llega nunca
   (medido el 20 de diciembre: agota los 90 s). Una lista pintada por el
   servidor puede no responder a un clic antes de hidratar: el clic que abre
   un diálogo se repite hasta que el diálogo aparece (como
   `abrirDialogoAgendar` en `scripts/e2e-recordatorios.mjs`).
5. **Escucha después de navegar.** `page.waitForResponse(...)` se registra
   **después** de `page.goto(...)` y **antes** del clic que dispara la
   petición: `const r = page.waitForResponse(fn); await boton.click(); await r;`.
   Nunca antes del `goto` (atrapa la respuesta de la carga).
6. **Condiciones, no esperas.** Se espera con `until(fn, ms)` o con
   `expect(locator).toBeVisible()`. `sleep(ms)` solo vale para afirmar que algo
   **no** ocurre, con la ventana escrita en la etiqueta
   (p. ej. `P1 en 3 s no llega ningún message.created`).
7. **Comprobaciones que ya pasan antes del código.** Las que protegen algo que
   hoy ya funciona llevan `// [ya pasa]` en la línea del `ok(`. Si una de
   ellas falla, se rompió algo que existía.
8. **Una app, una base, en serie.** Todos usan la app en
   `http://localhost:3260` y la base `vocero_075_e2e`. Escribir guiones se
   puede hacer en paralelo; **correrlos, nunca**: uno detrás de otro.
9. **Guardias** (las copia `scripts/lib/profesionales-e2e.mjs`):
   - `APP_BASE_URL` local y `WA_MOCK_ENABLED === "true"`; si no,
     `  FAIL este guion solo corre contra la app local con mocks` y salida 1;
   - `DATABASE_URL` termina en `/vocero_075_e2e` (o `vocero_075_<algo>` en el
     guion de migración); si no, salida 1 **antes** de tocar la base;
   - `GET /api/health` → `features.profesionales === true` (el guion
     `sin-bandera` exige `false`);
   - en la base hay **como mucho una organización** fuera de las de control:
     el cerebro resuelve el negocio con `resolveInstanceOrg`
     (`src/server/bot/auth.ts`), que toma una sola fila sin orden; con dos
     organizaciones el guion falla con «base compartida: usa una base nueva».
10. **Sin secretos en el log.** Nunca se imprime `BOT_API_KEY`, ni una cookie,
    ni el `.env`.
11. **Fechas**: nunca «hoy» ni «mañana» a secas. Los días salen de
    `scripts/lib/profesionales-fechas.mjs` (§ 2): `LUN` es el próximo lunes
    estrictamente después de hoy en Bogotá, y `MAR`…`SAB` son `LUN + 1…5`.
    Todo cae dentro de los 14 días de la agenda.
12. **Secciones.** Cada guion acepta `SECCIONES=a,b` para correr solo esas (en
    el orden del guion); sin la variable corre todas. Una sección que no
    existe es un fallo. Las `Q` de cada fase corren solo las secciones ya
    construidas.

## 2. Bibliotecas compartidas

### `scripts/lib/profesionales-fechas.mjs` (pura, con prueba unitaria)

Sin dependencias. La zona es `America/Bogota`, que no tiene horario de verano
(UTC−5 fijo): por eso se puede sumar 5 h sin librerías.

| Función | Hace | Ejemplos (prueba `tests/unit/profesionales-e2e-fechas.test.ts`) |
|---|---|---|
| `hoyEnBogota(ahora = new Date())` | día `YYYY-MM-DD` en Bogotá | `2026-12-21T03:00:00Z` → `"2026-12-20"` |
| `sumarDias(diaISO, n)` | suma días de calendario | `("2026-12-31", 1)` → `"2027-01-01"` |
| `diaDeSemana(diaISO)` | `"mon"`…`"sun"` | `"2026-12-21"` → `"mon"` |
| `proximoDia(dia, ahora = new Date())` | primer día con ese nombre **estrictamente después** de hoy en Bogotá (1 a 7 días) | ahora `2026-12-21T15:00Z` (lunes): `"mon"` → `"2026-12-28"`, `"tue"` → `"2026-12-22"`; ahora `2026-12-21T03:00Z` (domingo 22:00 en Bogotá): `"mon"` → `"2026-12-21"` |
| `utcDe(diaISO, "HH:mm")` | instante UTC de esa hora de pared en Bogotá, ISO | `("2026-12-21", "08:00")` → `"2026-12-21T13:00:00.000Z"`; `("2026-12-21", "20:00")` → `"2026-12-22T01:00:00.000Z"` |
| `horaDe(iso)` | `"HH:mm"` en Bogotá | `"2026-12-21T13:00:00.000Z"` → `"08:00"` |
| `diaDe(iso)` | `YYYY-MM-DD` en Bogotá | `"2026-12-22T04:30:00.000Z"` → `"2026-12-21"` |
| `semana(ahora)` | `{ LUN, MAR, MIE, JUE, VIE, SAB }` con `LUN = proximoDia("mon")` y los demás `sumarDias(LUN, 1…5)` (la misma semana, aunque el sábado de esta semana aún no haya pasado) | ahora `2026-12-23T15:00Z` → `LUN "2026-12-28"`, `SAB "2027-01-02"` |

Comprobado a mano: el 2026-12-20 es domingo, el 21 lunes, el 22 martes y el 28
lunes.

### `scripts/lib/profesionales-e2e.mjs` (arnés y datos)

Exporta, copiando la forma de los guiones citados:

| Pieza | De dónde se copia | Qué hace |
|---|---|---|
| `guardias({ profesionales })` | `local()` de `e2e-panel-contacto.mjs` | regla 9 |
| `ok`, `until`, `sleep`, `resumen()` | `e2e-panel-contacto.mjs` | regla 2 |
| `omitir(etiqueta)` | — | imprime `  SKIP  <etiqueta>` y no cuenta; solo para filas que esperan una tarea posterior (la Q final no admite ninguno) |
| `secciones(nombres)` | — | regla 12 |
| `CORRIDA` | `e2e-recordatorios.mjs` (allí sin `% 1e6`) | `String(Date.now() % 1e6).padStart(6, "0")`: siempre 6 cifras |
| `navegador()` | `e2e-panel-contacto.mjs` | `chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE \|\| undefined })` |
| `nuevaSesion(red, { email, password, nombre })` | `nuevaSesion` de `e2e-recordatorios.mjs` | contexto 1440×900, `es-CO`, `x-forwarded-for: 10.${red}.x.y` distinto por sesión (el límite de inicios de sesión es 10 cada 10 min por IP); entra con `/api/auth/sign-in/email` y, si falla, se registra |
| `api(path, opts, sesion)` | `api` de `e2e-recordatorios.mjs` | `ctx.request.fetch`, `failOnStatusCode: false`, `timeout: 60000`, cabecera `origin`; devuelve `{ status, json }` |
| `cerebro(path, opts)` | `cerebro` de `e2e-recordatorios.mjs` | igual que `api` sin sesión y con `x-api-key: BOT_API_KEY` |
| `sql` | `e2e-recordatorios.mjs` | `postgres(DATABASE_URL, { max: 1, onnotice: () => {}, connection: { TimeZone: "UTC" } })` |
| `elegir(lista, nombre)` | — | el elemento con ese `nombre` o falla con «no está <nombre>» |
| `pacienteNuevo(n)` | `pacienteNuevo` de `e2e-recordatorios.mjs` | mensaje entrante desde `57300${CORRIDA}${n}` (12 dígitos) por `POST /api/dev/wa-mock/inbound`; espera la conversación; devuelve `{ contactId, conversationId, telefono }` |
| `asumir(cv, sesion)` | `asumir` de `e2e-calendario.mjs` | toma el chat (reintenta 8 veces ante `409`) |
| `crearPlantilla(nombre, cuerpo)`, `aprobar(nombre)` | `crearPlantilla` y `resolverPlantilla` de `e2e-recordatorios.mjs` | plantilla con `name` + `_${CORRIDA}`; aprobada por `POST /api/dev/wa-mock/template-status` con un `reason` distinto cada vez |
| `outbox()` | `e2e-recordatorios.mjs` | `GET /api/dev/wa-mock/outbox` → los envíos |
| `cuentaDeEquipo(email, rol, sedeIds)` | `crearOperador` de `e2e-recordatorios.mjs` | `POST /api/settings/team`; si ya existe (`409`), solo inicia sesión. El `POST` responde `{ ok: true }`: el `memberId` sale de `GET /api/settings/team` (`members`, por `email`), como en `crearOperador`. Devuelve `{ sesion, memberId }` |
| `prepararBase()` · `prepararCatalogo()` · `prepararHorarios()` · `encenderModo()` · `limpiarEstado()` | — | § 3 |
| `C` | — | los ids que dejan los `preparar*`: `C.sedes.poblado`, `C.prof.ruiz`, `C.srv.valoracion`, `C.salas.c1`… |

## 3. Datos: la clínica de prueba

Los mismos de [quickstart § 2](quickstart.md#2-datos-de-prueba-los-mismos-para-todos),
cargados por API y **idempotentes**: cada función busca por nombre, crea lo
que falta y, con `PATCH`, deja lo que existe con los valores de la tabla.
Así la segunda corrida parte del mismo sitio que la primera.

| Función | Hace | Necesita |
|---|---|---|
| `prepararBase()` | propietario `propietario075@prueba.test` (registro o entrada) · `DELETE /api/dev/wa-mock/outbox` (vacía **todo** el mock: va antes de conectar) · `PUT /api/settings/whatsapp { wabaId: "WABA-075", phoneNumberId: "PN-075-1", token: "tok-075" }` · `PUT /api/calendar/settings` con Bogotá, lunes a sábado 08:00–18:00, `slotMinutes: 30`, `bufferMinutes: 10`, `minNoticeHours: 0`, `maxDaysAhead: 14`, `connector: "enlace-fijo"` y su enlace · la sede predeterminada se llama **Poblado** (`PATCH /api/settings/sedes/{id}` con dirección y Maps) y **Laureles** existe (crear con `POST /api/settings/sedes` o `PATCH`) | T12 |
| `prepararCatalogo()` | vocabulario «Clínica» (`PUT /api/settings/vocabulario`) · 4 especialidades · Ruiz, Gómez, Pérez (orden 1, 2, 3, activos) · Consultorio 1 y 2 (Poblado, activos, limpieza `null`) y L1 (Laureles, «Rayos X panorámico», limpieza 5) · 5 servicios (Valoración por defecto) | T08–T11, T13 |
| `prepararHorarios()` | `PUT /api/agenda/profesionales/{id}/franjas` de los tres, con los horarios de la tabla de quickstart § 2 | T21 |
| `encenderModo()` | `PUT /api/calendar/settings { agendarPorProfesional: true, reglaProfesional: "orden", avisosAutomaticos: false }` | T26 |
| `limpiarEstado()` | por SQL, **solo** en la organización del propietario: solicitudes `pendiente` → `retirada`; pendientes abiertos → `resuelto`; citas y bloqueos futuros `agendada` → `cancelada`; `contact.profesional_habitual_id` → `null`; después `prepararCatalogo()` (vuelve a activar lo desactivado) y, si existe la ruta, `prepararHorarios()` | T05 |

## 4. Los guiones y sus comprobaciones

Abreviaturas: «propietario», «supervisor» (`supervisor075`, Poblado),
«operador» (`operador075`, Poblado), «ruiz» (`ruiz075`, Profesional, vinculada a
la Dra. Ruiz). `horas(q)` = `GET /api/calendar/availability?<q>` como
propietario; `slots` = su lista. Cada fila es **una** llamada a `ok(`.

### 4.1 `scripts/e2e-profesionales-migracion.mjs` — sin app

Usa **su propia base**, `vocero_075_migracion`, que la `Q` crea vacía antes de
correrlo (guardia: debe terminar en `_migracion` y estar vacía). Copia el
patrón de `comprobarMigracion()` en `scripts/e2e-roles-sedes.mjs`: arma una
carpeta temporal con las migraciones **anteriores** a la de esta feature (las
del `_journal.json` cuyo `tag` no contiene `agenda_por_profesional`), migra
hasta ahí con `migrate(drizzle(sql), { migrationsFolder })` de
`drizzle-orm/postgres-js/migrator`, inserta datos de antes, y migra con la
carpeta `drizzle/` entera. Así sigue valiendo si la migración se renumera.

Datos de antes: `organization` `org_m`; un `contact`; tres `booking`
`kind = 'session'`, `is_test = false`: dos con el mismo `scheduled_at`, una
`cancelada` y otra `agendada`; una tercera `agendada` a otra hora.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `R3 la migración aplica sobre una base con citas de antes` | la segunda `migrate` | no lanza |
| `R3 las citas de antes siguen con su hora y su estado` | `select id, scheduled_at, status from booking where organization_id = 'org_m'` | las tres filas, iguales |
| `R3 volver a migrar no hace nada` | tercera `migrate` | no lanza y `drizzle.__drizzle_migrations` no crece |
| `R2 btree_gist está instalada` | `pg_extension` | 1 fila |
| `R2 existen las dos restricciones de cruce` | `pg_constraint` con `conname like 'booking_%_sin_cruce_ex'` | `booking_profesional_sin_cruce_ex`, `booking_sala_sin_cruce_ex` |
| `R3 dos citas agendadas sin profesional a la misma hora chocan (23505)` `[ya pasa]` | dos `insert` | la segunda lanza con `code === "23505"` |
| `M5 el mismo profesional 10:00–11:00 y 10:30 choca (23P01)` | `profesional` + dos `booking` suyas, sin sala (las de `M3` van sin profesional: así cada grupo prueba una sola restricción) | la segunda lanza `23P01` |
| `M5 el mismo profesional a las 11:00 entra` | otra `booking` 11:00 | entra |
| `M3 la sala con 10 min de limpieza rechaza las 11:00 (23P01)` | `sala`; cita 10:00, 60 min, `limpieza_minutos = 10`; otra 11:00 en esa sala | `23P01` |
| `M3 la misma sala a las 11:10 entra` | otra a las 11:10 | entra |
| `M6 una cita de prueba encima de otra entra` | `is_test = true`, mismo profesional y sala | entra |
| `AO7 la cita de prueba no ocupa la sala real` | `select count(*)` de citas reales de esa sala a esa hora | 1 |
| `M5 una cita cancelada no ocupa` | cancela una y mete otra encima | entra |
| `M5 una cita realizada sigue reteniendo a su profesional y su sala` | dos grupos aparte (cada uno prueba una restricción): una cita `realizada` de un profesional (sin sala) 10:00 y otra `agendada` suyas 10:30; una `realizada` de una sala (sin profesional, `limpieza_minutos = 10`) 10:00 y otra `agendada` en esa sala 11:00 | las dos segundas lanzan `23P01` |

Al final borra `org_m` y sus filas.

### 4.2 `scripts/e2e-profesionales.mjs` — catálogo, horario, modo, motor

Secciones, en este orden: `catalogo`, `horario`, `modo`, `motor`, `carrera`,
`laboratorio`, `agendar`.

**`catalogo`** — `prepararBase()`, `prepararCatalogo()`; crea `supervisor` y
`operador` con `cuentaDeEquipo`.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `C1 especialidades: crear la misma dos veces da 409 duplicada` | `POST /api/agenda/especialidades { nombre: "Endodoncia" }` | `409`, `error.code === "duplicada"` |
| `C1 la Dra. Ruiz tiene sus dos especialidades y no tiene cuenta` | `GET /api/agenda/profesionales` | Ruiz con «Odontología general» y «Diseño de sonrisa», `cuenta === null` |
| `C1 los profesionales salen en el orden de la clínica` | mismo `GET` | Ruiz, Gómez, Pérez |
| `C2 el Consultorio 1 usa la limpieza de la clínica` | `GET /api/agenda/salas` | `limpiezaMinutos: null` y `limpiezaPorDefecto: 10` |
| `C2 el L1 tiene su equipamiento y 5 min propios` | mismo `GET` | `equipamiento` incluye «Rayos X panorámico»; `limpiezaMinutos: 5` |
| `C3 hay exactamente un servicio por defecto y es Valoración` | `GET /api/agenda/servicios` | uno solo con `predeterminado: true` |
| `C3 marcar otro por defecto quita el anterior` | `PATCH` Ortodoncia `predeterminado: true` → `GET`; después lo devuelve a Valoración | solo Ortodoncia; luego solo Valoración |
| `C3 Endodoncia no la agenda el agente` | `GET /api/agenda/servicios` | `agendablePorAgente: false` |
| `C4 Poblado guarda dirección y enlace de Maps` | `GET /api/settings/sedes` | `direccion` y `mapsUrl` de la tabla |
| `C4 un enlace de Maps sin https se rechaza` | `PATCH /api/settings/sedes/{Poblado} { mapsUrl: "http://x" }` | `422` |
| `C5 el vocabulario Clínica se guarda y se lee` | `PUT` y `GET /api/settings/vocabulario` | `profesional.uno === "Doctor"` |
| `C5 una palabra de 31 letras se rechaza` | `PUT` con `"x".repeat(31)` | `422 invalid_body` |
| `C5 el operador no cambia el vocabulario` | `PUT` como operador | `403` |
| `C1 el operador no escribe en el catálogo` | `POST` a especialidades, profesionales, salas y servicios como operador | los cuatro `403` |
| `C1 el operador lee el catálogo` | los cuatro `GET` sin `todos` | los cuatro `200` |
| `C1 el operador no lee los inactivos` | `GET /api/agenda/profesionales?todos=1` | `403` |
| `C2 el supervisor crea una sala en su sede` | `POST /api/agenda/salas { sedeId: Poblado, nombre: "Sala sup ${CORRIDA}" }`; después la desactiva | `201` |
| `C2 el supervisor no crea una sala en otra sede` | igual con Laureles | `403` |
| `C6 desactivar a un doctor con citas pide confirmar` | cita futura de Pérez por SQL (`SAB` 09:00); `PATCH` Pérez `{ activo: false }` | `409 con_citas`, `citas: 1` |
| `C6 confirmar lo desactiva y la cita sigue agendada` | `{ activo: false, confirmarConCitas: true }` | `200`; la cita sigue `agendada` |
| `C6 activar lo devuelve` | `{ activo: true }` | `200`, `activo: true` |
| `R6 una especialidad de otra organización no se lista` | por SQL: `organization` `org_otra_${CORRIDA}` y una `especialidad` suya; `GET` | no aparece |
| `R6 ni se puede editar` | `PATCH /api/agenda/especialidades/{la otra}` | `404` |
| `R05 un byte nulo en un POST es 422 invalid_body, no 500, y no escribe nada` | `POST /api/agenda/especialidades { nombre: "Nulo…\u0000x" }` | `422`, `error.code === "invalid_body"`; ninguna fila nueva en `especialidad` |
| `R05 un byte nulo en un GET (la sesión y el cerebro) es 422 invalid_body, no 500` | `GET /api/bookings/ct%00x` y `GET /api/bot/context?conversationId=cv%00x` (con la llave) | los dos `422`, `error.code === "invalid_body"` |

En el `finally`: borra `org_otra_…` y sus filas.

**`horario`** — `limpiarEstado()`, `prepararHorarios()`.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `D1 el turno partido de la Dra. Ruiz se guarda` | `GET /api/agenda/profesionales/{Ruiz}/franjas` | lunes 08:00–12:00 y 14:00–18:00, Poblado |
| `D1 el Dr. Gómez atiende en dos sedes` | `GET` de Gómez | lunes en Poblado y martes en Laureles |
| `D1 dos franjas cruzadas se rechazan` | `PUT` de Ruiz con lunes 08–12 y 11–13 | `422 franjas_invalidas` |
| `D1 una franja que acaba antes de empezar se rechaza` | lunes 12:00–08:00 | `422 franjas_invalidas` |
| `D2 el jueves de Gómez solo admite Endodoncia` | `GET` de Gómez | jueves con `servicioIds: [Endodoncia]` |
| `D4 una franja de 07:00 se guarda y avisa lo que queda fuera` | `PUT` de Pérez con sábado 07:00–12:00 | `200` y `fueraDelHorarioDelNegocio` = `[{ dia: "sat", inicio: "07:00", fin: "08:00" }]`; después `prepararHorarios()` |
| `D3 una ausencia sin citas se aplica` | `POST /api/agenda/ausencias { profesionalId: Ruiz, desdeUtc: utcDe(LUN,"10:00"), hastaUtc: utcDe(LUN,"12:00") }` | `200 { estado: "aplicado" }` y aparece en `ausencias` del `GET` |
| `D3 quitar la ausencia la borra de la lista` | `DELETE /api/agenda/ausencias/{id}` | `200` y ya no está |
| `D3 una ausencia al revés se rechaza` | `hastaUtc < desdeUtc` | `422 rango_invalido` |
| `M6 una ausencia que choca con una cita ya realizada dice que es una cita` | una cita `realizada` de Ruiz que empezó hace 90 min (60 min, por SQL); `POST /api/agenda/ausencias` de hace 3 h a dentro de 3 h | `422 rango_invalido` con el mensaje «Tiene una cita en esas horas.» (no «Ya tiene una ausencia…»); la cita y el contacto se borran en el `finally` |
| `D1 el supervisor edita el horario de quien solo atiende en su sede` | `PUT` de Ruiz como supervisor (mismo horario) | `200` |
| `D1 el supervisor no edita a quien atiende en otra sede` | `PUT` de Gómez como supervisor | `403` |
| `S2 simular un cambio que deja una cita fuera la lista` | cita de Ruiz (SQL, `LUN` 15:00, Valoración, Poblado); `PUT …/franjas?simular=1` con el lunes solo 08:00–12:00 | `200`, `afectadas.length === 1` |
| `S2 el cambio que deja una cita fuera queda pendiente` | el mismo `PUT` sin `simular` | `202 { estado: "pendiente", afectadas: 1 }` |
| `S2 el horario no cambió` | `GET` de Ruiz | lunes sigue 08–12 y 14–18; `solicitud.estado === "pendiente"` |
| `S2 la solicitud abrió un pendiente de su sede` | `select` de `pendiente_agenda` | 1 fila `solicitud_cambio`, `estado = 'abierto'`, sede Poblado |
| `S2 un segundo cambio espera al primero` | otro `PUT` (añadir sábado 08–10) | `409 ya_hay_solicitud` |
| `S5 el supervisor de Poblado ve la solicitud` | `GET /api/agenda/pendientes` como supervisor | hay un `solicitud_cambio` de Ruiz |
| `S5 el operador no ve solicitudes` | igual como operador | ningún `solicitud_cambio` |

**`modo`** — `limpiarEstado()`.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `R4 con todo cargado no falta nada para encender` | `GET /api/calendar/settings` | `profesionales.requisitos` vacío |
| `R4 sin doctores con horario dice qué falta` | desactiva a los tres con `confirmarConCitas: true`, pide el `GET` y, en el `finally`, los reactiva | `requisitos` incluye «Falta un profesional activo con horario.» (texto neutro, [plan § 4](plan.md)) |
| `R4 encender sin requisitos responde 422` | con los tres inactivos, `PUT { agendarPorProfesional: true }` | `422 invalid_body` |
| `M4 el paso baja hasta 5` | `PUT { slotMinutes: 5 }`, después `{ slotMinutes: 4 }`, y vuelta a 30 | `200` y `settings.slotMinutes === 5` las dos veces (un valor fuera de rango se recorta, no se rechaza: `clampInt` de `src/server/agenda/settings.ts`) |
| `R4 el modo enciende` | `encenderModo()` y `GET` | `settings.agendarPorProfesional === true` |
| `C3 el servicio por defecto no se desactiva` | **con el modo ya encendido** (el [contrato § 2.6](contracts/agenda-profesionales.md) solo lo impide entonces): `PATCH` Valoración `{ activo: false }` | `409 es_predeterminado` |

**`motor`** — `limpiarEstado()`, `encenderModo()`. Todo con
`horas(from=D&to=D&servicioId=…)`.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `M1 la Valoración del lunes empieza a las 08:00 con la Dra. Ruiz` | Valoración, `LUN` | primer slot 08:00, Ruiz, `motivo: "orden"` |
| `AO1 ninguna hora sale sin doctor ni sede` | los slots de todas las filas de esta sección | todos con `profesional.id` y `sede.id` |
| `M4 la duración sale del servicio` | Diseño de sonrisa, `LUN` | `endUtc − startUtc` = 60 min en todos |
| `M2 de 08:00 a 11:00 el Diseño de sonrisa es de la Dra. Ruiz` | mismo | 08:00…11:00 con Ruiz |
| `M1 a las 11:30 y 12:00 solo puede el Dr. Gómez` | mismo | 11:30 y 12:00 con Gómez |
| `M1 la Endodoncia solo la hace Gómez` | Endodoncia, `LUN` | todos Gómez, `motivo: "unico"` |
| `M1 la Ortodoncia solo sale los sábados` | Ortodoncia, `LUN`…`SAB` | todos los `dayIso === SAB` |
| `M1 la Radiografía solo sale en Laureles el martes` | Radiografía, `LUN`…`SAB` | todos en `MAR`, sede Laureles |
| `D2 el jueves no hay Radiografía` | mismo | ningún slot en `JUE` |
| `M1 con los dos consultorios ocupados la hora no se ofrece` | dos Valoraciones a `LUN` 10:00 (dos pacientes, `POST /api/bookings`); `horas` | 10:00 ya no está |
| `M3 la limpieza ocupa la sala pero no al doctor` | `MAR` limpio: Valoración 10:00 (Consultorio 1 hasta 10:40) y otra 10:30 | la segunda `201`, en Consultorio 2 (`sala_id`), mismo doctor |
| `M4 con paso de 15 las horas van cada 15 min` | `PUT { slotMinutes: 15 }`; Valoración `MIE` | hay 08:00, 08:15, 08:30; después vuelve a 30 |
| `M2 con la regla menos citas gana quien tiene menos ese día` | `PUT { reglaProfesional: "menos_citas" }`; `MIE` una cita de Ruiz a las 08:00 (Diseño de sonrisa); Diseño de sonrisa `MIE` | a las 10:00 (los dos pueden) sale Gómez, `motivo: "menos_citas"`; después vuelve a `orden` |
| `D4 nunca sale una hora fuera del horario del negocio` | la franja de 07:00 de Pérez (`PUT` como en `horario`); Ortodoncia `SAB` | primer slot 08:00; después `prepararHorarios()` |
| `D3 la ausencia quita esas horas` | ausencia de Ruiz `VIE` 08:00–12:00; Valoración `VIE` | ningún slot de Ruiz antes de 12:00 |
| `M3 una cita que empezó antes de la ventana pedida sigue ocupando` | una ausencia de Ruiz de `LUN` 00:00 a `VIE` 12:00 (`ausentar`; se quita en el `finally`: un bloqueo con doctor, la única «cita» que empieza cuatro días antes de la ventana con los horarios del catálogo; una cita de 60 min que empiece a las 23:30 no alcanza el horario del negocio, 08:00–18:00); `horas(from=VIE&to=VIE&servicioId=Valoración&profesionalId=Ruiz)` | ninguna hora de Ruiz el viernes antes de las 14:00 y sí la de las 14:00 (el motor lee las citas por solapamiento con `[from − 1 día, to + 2 días)`, no por su fecha de inicio) |
| `O1 sin horas en Poblado se ofrecen las de Laureles` | ausencia de Ruiz `LUN`–`VIE` y de Gómez `LUN`, `MIE`, `VIE`; Valoración con `sedeId=Poblado&from=LUN&to=VIE` | slots no vacíos, todos en Laureles y en `MAR` |
| `O1 cada hora dice su sede` | mismo | `sede.nombre === "Laureles"` en todos |
| `O1 con horas en Poblado no se ofrece Laureles` | sin ausencias; Valoración `sedeId=Poblado`, `LUN` | ninguno en Laureles |
| `R5 fechas imposibles nunca dan 500` | las cuatro entradas con el modo encendido: `GET …/availability?from=2027-13-45&to=2027-13-46`; `GET …?from=LUN&to=9999-12-31&servicioId=Valoración`; `POST /api/bookings` de un paciente con `startUtc: "9999-12-31T23:59:59Z"` y con `"+275760-09-13T00:00:00.000Z"` | los `GET` dan `200` (una fecha que no es un día real cuenta como ausente; una ventana desmedida se recorta a 400 días); los `POST` dan `409 slot_taken`, lo mismo que con el interruptor apagado (comprobado en vivo con `scratch/rev-hostil2.mjs`); ninguno da `500` |

(`O1` se limita a lunes–viernes a propósito: la Dra. Pérez atiende
Valoración los sábados en Poblado.)

**`carrera`** — `limpiarEstado()`, `encenderModo()`; desactiva el
Consultorio 2 (en el `finally`, lo activa). Calienta `POST /api/bookings`
con una reserva que luego cancela.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `M5 diez carreras por la última sala: siempre un 201 y un 409` | 10 rondas; en cada una dos pacientes y una hora libre distinta de `MIE`; `Promise.all` de dos `POST /api/bookings { kind: "session", contactId, conversationId, startUtc, servicioId: Valoración }` | cada ronda: estados `[201, 409]` en cualquier orden |
| `M5 tras cada carrera hay una sola cita en esa sala` | `select count(*) from booking where sala_id is not null and scheduled_at = S and status = 'agendada' and is_test = false` | 1 en cada ronda |
| `M5 quien pierde recibe alternativas y no se crea nada` | el cuerpo del `409` | `error.code === "slot_taken"`, `slots.length > 0`; el `count` del paciente perdedor es 0 |
| `M5 dos reservas del mismo doctor con dos salas libres: un 201 y un 409` | Consultorio 2 activo; Endodoncia (solo Gómez), `LUN` | `[201, 409]` |
| `M5 diez simultáneas por una hora con dos doctores y dos salas: entran dos y nunca hay un 500` | Consultorio 2 activo; diez contactos creados por SQL (se borran en el `finally`); `LUN` 09:00 (Ruiz y Gómez hacen la Valoración, dos consultorios en Poblado); 5 rondas de `Promise.all` de diez `POST /api/bookings { kind: "session", contactId, startUtc, servicioId: Valoración }` **sin** `profesionalId`; tras cada ronda se cancelan las creadas | cada ronda: exactamente dos `201`, ocho `409` y ningún otro estado; `select count(*)` de las citas agendadas de esos contactos a esa hora = 2; `select` de pares solapados (mismo `profesional_id`, o misma `sala_id` contando la limpieza) = 0 |
| `R2 la base nunca tiene dos citas cruzadas del mismo doctor` | `select` de pares solapados de `booking` agendadas reales con el mismo `profesional_id` | 0 filas |

**`laboratorio`** — `limpiarEstado()`, `encenderModo()`.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `M6 una cita de prueba no quita la hora a un paciente real` | por SQL, como `citaDeLaboratorio` de `e2e-recordatorios.mjs`: contacto, conversación y cita `is_test = true` de Ruiz en Consultorio 1, `LUN` 10:00; `horas` Valoración `LUN` | 10:00 sigue, con Ruiz |
| `AO7 la cita de prueba no cuenta en Citas` | `GET /api/bookings?from=&to=` (rango de `LUN`) | si la trae, es con `isTest: true` (desde la 015 Citas lista las del Laboratorio con su marca de prueba); nunca como una cita real |
| `M6 la cita de prueba nunca llega al conector` | conector Google (mock) como en `e2e-calendario.mjs`; `GET /api/bot/availability` y `POST /api/bot/bookings` sobre la conversación `is_test`; `GET /api/dev/google-mock/_state` | ningún evento con su hora |

**`agendar`** — `limpiarEstado()`, `encenderModo()`; un paciente y el operador
lleva su chat (`asumir`).

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `A1 la cita guarda tipo, doctor, sala, sede y duración` | `POST /api/bookings` como operador, Diseño de sonrisa, primer slot de `horas` | `201`; en la base `profesional_id`, `sala_id`, `servicio_id`, `sede_id` no nulos, `duration_minutes = 60`, `limpieza_minutos = 10` |
| `A1 la respuesta trae agenda, servicio y lugar` | mismo | `agenda.name`, `servicio.name`, `lugar.address` |
| `M1 pedir un doctor que no hace el tratamiento no agenda` | `POST` con `profesionalId: Ruiz` y Endodoncia | `422 invalid_body` ([contrato § 3.2](contracts/agenda-profesionales.md#32-post-apibookings)) y no hay fila nueva |
| `A3 mover ofrece primero al mismo doctor` | `horas(excludeBookingId=X&profesionalId=Ruiz&servicioId=…)` | todos de Ruiz; duración la de la cita |
| `A3 mover conserva doctor, tipo y duración` | `PATCH /api/bookings/{X} { action: "reschedule", startUtc }` | `200`; mismo `profesional_id`, `servicio_id`, `duration_minutes` |
| `A5 marcar Asistió deja al doctor como habitual` | otra cita de Ruiz; `PATCH { action: "status", status: "realizada" }` | `contact.profesional_habitual_id = Ruiz` |
| `M2 con doctor habitual todas las horas son suyas` | `horas(contactId=…)` | `preferido.motivo === "habitual"`, todos Ruiz |
| `M2 con cualquiera=1 aparecen los demás` | `horas(contactId=…&cualquiera=1)` | algún slot de otro doctor |
| `A5 recepción cambia el habitual` | `PATCH /api/contacts/{id} { profesionalHabitualId: Gómez }` → `GET` | `profesionalHabitual.nombre === "Dr. Gómez"` |
| `A5 recepción quita el habitual` | `{ profesionalHabitualId: null }` | `profesionalHabitual === null` |
| `A5 un habitual inactivo se rechaza` | `{ profesionalHabitualId: <inactivo> }` (desactiva a Pérez y la reactiva) | `422 invalid_body` |
| `R3 con el interruptor apagado se agenda como siempre` | `PUT { agendarPorProfesional: false }`; `POST /api/bookings` sin `servicioId` | `201`; la fila sin `profesional_id`; después `encenderModo()` |
| `AO6 sin profesionales la agenda de siempre ofrece horas` | interruptor apagado; `horas(from=LUN&to=LUN)` | slots no vacíos y **sin** `profesional` |
| `R6 una cita agendada con el modo apagado no quita la hora a los doctores` | `PUT { agendarPorProfesional: false }`; `POST /api/bookings` del paciente `otro` a `VIE` 10:00 (sin doctor ni consultorio); `encenderModo()` (en el `finally`); `horas(from=VIE&to=VIE&servicioId=Valoración&profesionalId=…)` para Ruiz y para Gómez; `POST /api/bookings` del paciente del operador a esa misma hora, Valoración | la cita de antes: `201` y `profesional_id` nulo; la hora de `VIE` 10:00 se ofrece a **los dos** doctores; el `POST` nuevo da `201` con `profesional_id` no nulo (la cita de antes no retiene doctor ni consultorio: spec, «Citas anteriores a la feature») |
| `O1 una hora ofrecida en otra sede se confirma` | el montaje del revisor: `PUT` franjas de Pérez (lunes 09:00–12:00 en Laureles, martes 09:00–12:00 en Poblado; `prepararHorarios()` en el `finally`); `horas(from=LUN&to=LUN&servicioId=Ortodoncia&contactId=<paciente de Poblado>)`; `POST /api/bookings` de esa paciente a la primera hora ofrecida, Ortodoncia | todas las horas ofrecidas son de Laureles; el `POST` da `201` (antes: `409 slot_taken`, porque al confirmar se miraba también el martes y la preferencia de sede descartaba el lunes), `booking.sede_id` es Laureles y `lugar.name` es «Laureles» |

### 4.3 `scripts/e2e-profesionales-cerebro.mjs` — la superficie del cerebro

Secciones `cerebro` y `carrera-cerebro`. `limpiarEstado()`,
`encenderModo()`; cuatro pacientes (`pacienteNuevo`) y contactos sueltos que
ocupan horas desde el panel.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `N1 el contexto trae los tres doctores en orden` | `cerebro("/api/bot/context?conversationId=…")` | `booking.agendas` = Ruiz, Gómez, Pérez, con `description` que incluye sus sedes |
| `N2 el contexto trae los cinco servicios` | mismo | 5; Valoración `default: true`; Endodoncia `bookable: false` |
| `N1 sin cita previa no hay habitual` | mismo | `agendaHabitual === null` |
| `A2 sin servicioId se ofrece la Valoración` | `/api/bot/availability?conversationId=…` | `query.servicio.name === "Valoración"` |
| `N1 cada hora trae su doctor` | mismo | todas con `agenda.id` |
| `O1 cada hora trae el lugar con dirección y Maps` | mismo | `lugar.address` y `lugar.mapsUrl` de Poblado |
| `A2 un servicio de recepción no se ofrece al agente` | `servicioId=Endodoncia` | `200`, `slots: []`, `motivoVacio: "servicio_solo_personal"` |
| `A2 esa respuesta no borra la oferta anterior` | `POST /api/bot/bookings` con una hora de la consulta anterior | `201` |
| `N2 un servicioId inventado responde servicio_invalido` | `servicioId=srv_no_existe` | `motivoVacio: "servicio_invalido"` |
| `M2 con agendaId todas las horas son de ese doctor` | segundo paciente; Valoración, `agendaId=Pérez&days=14` | todas de Pérez, todas en sábado; `agendaPreferida.motivo === "pedido"` |
| `AO3 un doctor que no hace el tratamiento no se ofrece` | `agendaId=Ruiz&servicioId=Ortodoncia` | `slots: []`, `motivoVacio: "profesional_no_apto"` |
| `N3 reservar devuelve agenda, servicio y lugar` | `POST /api/bot/bookings` con la primera hora | `201` con `agenda`, `servicio`, `lugar.address` |
| `R1 una hora no ofrecida se rechaza` | `startUtc` que no está en la oferta | `409 slot_not_offered` |
| `R1 un agendaId en el cuerpo se ignora` | reserva con `agendaId: Gómez` en el cuerpo sobre una hora ofrecida con Ruiz | `201` y la cita es de Ruiz |
| `R1 si el doctor de la oferta ya no puede, slot_taken sin cambiar de doctor` | tercer paciente pide horas; el propietario ocupa esa hora con ese doctor (`POST /api/bookings` con `profesionalId`); el cerebro reserva | `409 slot_taken`, `slots` del mismo servicio con `agenda`; ninguna cita nueva del paciente |
| `A3 el cerebro mueve con el mismo doctor` | horas con `agendaId = booking.next.agenda.id`; `PATCH /api/bot/bookings` | `200`; mismo `profesional_id` |
| `A3 mover a una hora ocupada entre tanto da slot_taken con alternativas` | pide horas, ocupa una desde el panel, `PATCH` a esa | `409 slot_taken` con `slots.length > 0` |
| `N1 el contexto trae al habitual` | marca `realizada` una cita del paciente 1 con Ruiz; contexto | `agendaHabitual.name === "Dra. Ruiz"` |
| `M2 por el cerebro el habitual va primero` | horas del paciente 1 sin `agendaId` | todas de Ruiz; `agendaPreferida.motivo === "habitual"` |
| `M2 cualquierProfesional abre a los demás` | `&cualquierProfesional=true` | algún slot de otro |
| `N3 la próxima cita del contexto trae doctor y lugar` | contexto del paciente con cita | `next.agenda`, `next.servicio`, `next.lugar` |
| `R3 con el interruptor apagado el contexto no trae las llaves nuevas` | `PUT { agendarPorProfesional: false }`; contexto | sin `agendas`, `servicios` ni `agendaHabitual` (ni `null`) |
| `R3 con el interruptor apagado las horas son las de la 015` | horas con `servicioId` y `agendaId` (se ignoran); reservar una hora no ofrecida | sin `agenda`, sin `lugar`, `query` sin `servicio`, `agendaPreferida` ni `motivoVacio`; el `409 slot_not_offered` trae sus horas solo con `startUtc` y `label` |
| `O1 con date la primera hora ofrecida se reserva, también la de otra sede` | cuarto paciente: horas de **un día** (`date=MIE`), reserva la primera; luego horas de `date=MAR&agendaId=Gómez` (Laureles) y reserva la primera | las dos `201`; la segunda con `lugar.name` «Laureles», `sede_id` de Laureles y `profesional_id` de Gómez (toda hora que se ofrece se puede reservar, también con `date`, también en otra sede y con una cita anterior en Poblado) |
| `A2 entradas hostiles al cerebro nunca dan 500 y responden el código del contrato` | 27 llamadas: fecha imposible/con letras/pasada/lejana, `servicioId` y `agendaId` vacíos, de 5 000 caracteres, con comilla, inactivos o de otra organización, servicio de recepción, límites basura, `conversationId` vacío o larguísimo, reservar y mover con hora basura, vacía o imposible | ninguna da 5xx ni queda sin respuesta; cada una el código del contrato (`422`, `404`, `409`, o `200` con `slots: []` y su `motivoVacio`) |

**`carrera-cerebro`** — Consultorio 2 desactivado; 5 rondas: dos
conversaciones piden horas de `MIE` (las dos tienen `S` ofrecida) y reservan a
la vez.

| Etiqueta | Esperado |
|---|---|
| `M5 cinco carreras por el cerebro: siempre un 201 y un 409` | `[201, 409]` en cada ronda; quien pierde recibe `slot_taken` con alternativas y no queda con cita; una sola cita en la sala |
| `M5 diez simultáneas por el cerebro: entran dos, ocho reciben slot_taken con alternativas y nunca hay un 500` | Consultorio 2 activo; diez conversaciones piden `date=LUN` (cinco con `agendaId=Ruiz`, cinco con `agendaId=Gómez`) y reservan a la vez la misma hora de la mañana ofrecida a los dos, cinco rondas: el cerebro reserva lo ofrecido, así que cabe una por doctor | en cada ronda 2 × `201`, 8 × `409 slot_taken` con `slots`, ningún otro estado, dos citas en esa hora y cero cruces |
| `AO2 tras las carreras del cerebro no hay citas cruzadas` | el `select` de solapes de sala y de doctor da 0 filas |

### 4.4 `scripts/e2e-profesionales-gestion.mjs` — permisos, avisos, solicitudes

Secciones: `permisos`, `avisos`, `solicitud`, `pendientes`, `baja`.
Todas: `limpiarEstado()`, `encenderModo()`.

**`permisos`** — un paciente en Poblado (`LUN` 10:00, Ruiz) y otro en Laureles
(`MAR` 10:00, Gómez), cada uno con su cita.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `A6 el supervisor reprograma una cita de su sede sin tomar el chat` | `PATCH reschedule` como supervisor | `200` |
| `A6 el supervisor no opera una cita de otra sede` | `cancel` de la de Laureles | `403` o `404` |
| `A6 el operador sin el chat no reprograma` | `reschedule` como operador | `403` |
| `A6 el operador que lleva el chat sí` | `asumir`, `reschedule` | `200` |
| `A6 el propietario opera cualquier cita` | `cancel` de Laureles | `200` |
| `A4 opciones lista a quien puede a esa hora` | `GET /api/bookings/{Ruiz LUN 10:00}/opciones` | `profesionales` incluye a Gómez, no a Ruiz ni a Pérez |
| `A4 un doctor ocupado no aparece en opciones` | cita de Gómez `LUN` 10:00; mismo `GET` | sin Gómez |
| `A4 reasignar a otro doctor a la misma hora` | `PATCH { action: "reassign", profesionalId }` (con Gómez libre) | `200`; misma hora, `profesional_id` nuevo |
| `A4 reasignar sala no pide aviso` | `{ action: "reassign", salaId }` a la sala libre | `200` y la respuesta no trae `aviso` |
| `A4 reasignar a quien no puede da slot_taken` | a un doctor ocupado | `409 slot_taken` |
| `A6 el supervisor solo ve en la lista las citas de su sede` | `GET /api/bookings?from=&to=` como supervisor de Poblado, con la cita de Poblado y la de Laureles (contacto de Laureles, sin chat) | trae la de Poblado y no la de Laureles |
| `V1 el supervisor no recibe columnas ni salas de otra sede` | `GET /api/bookings?from=&to=` como supervisor de Poblado, con un doctor que atiende solo en Laureles (control: el propietario sí lo recibe) | `recursos` sin ese doctor, sin el consultorio de Laureles y sin franjas de otra sede |
| `A6 el supervisor lee el detalle de su sede y no el de otra` | `GET /api/bookings/{id}` de cada una | `200` y `404` (sin datos de la ajena) |
| `A6 el supervisor no pide opciones ni reasigna una cita de otra sede` | `GET …/opciones` y `reassign` sobre la de Laureles | `403` o `404`, sin `profesionales` en la respuesta; la cita sigue con su doctor, agendada (por SQL) |
| `A6 el supervisor pide las opciones de una cita de su sede` | `GET …/opciones` de la de Poblado | `200` e incluye a Gómez |
| `A4 reasignar a un doctor ocupado da 409 y no cambia nada` | `reassign` de la cita de Ruiz a Gómez, que tiene otra cita a esa hora | `409 slot_taken`; por SQL, mismo doctor y misma hora |
| `A4 reasignar publica booking.updated` | `/api/events` abierto antes del `reassign` | llega `booking.updated` con el id de la cita |
| `A4 reasignar a un consultorio ocupado da 409 y no cambia nada` | `reassign { salaId }` al consultorio que ocupa otra cita a esa hora | `409 slot_taken`; por SQL, mismo consultorio |
| `A4 reasignar a quien no hace ese tipo de cita da slot_taken y no cambia nada` | cita de Endodoncia de Gómez; `reassign` a Ruiz (libre, pero sin esa especialidad) | `409 slot_taken`; por SQL, mismo doctor y hora |
| `A4 reasignar sin doctor ni consultorio da 422` | `{ action: "reassign" }` sin nada | `422 invalid_body` |
| `A4 dos reasignaciones a la vez al mismo doctor: una entra y la otra recibe 409` | 5 rondas (lunes 08:00, 09:00, 11:00; miércoles 08:00, 09:00): una cita de Ruiz y otra de Gómez a la misma hora, las dos a la vez a un cuarto doctor (`Dr. Carrera <corrida>`, que se da de baja al final) | cada ronda: un `200` y un `409 slot_taken`, una sola cita del cuarto doctor a esa hora y la perdedora intacta (doctor y hora) |
| `A4 tras las carreras de reasignación no hay citas cruzadas` | `select` de solapes de doctor y de consultorio (con su limpieza) | 0 filas |

**`avisos`** — plantillas `cita_cancelada_${CORRIDA}`,
`cita_reprogramada_${CORRIDA}` y `cita_cambio_profesional_${CORRIDA}` (cuerpo de
`PLANTILLAS_SUGERIDAS`), aprobadas en el wa-mock.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `S6 sin plantilla de cambio de doctor el aviso del CRM se omite` | `PUT /api/calendar/recordatorios` sin `plantillaCambioProfesionalId`; `reassign` con `aviso: "crm"` | `200`, la cita cambia, `aviso.estado === "omitido"`, `pendienteId` no nulo |
| `R8 un aviso que no sale no deshace el cambio` | `select profesional_id` | es el nuevo |
| `S7 el aviso que no salió queda como pendiente abierto de esa cita` | `select` del pendiente que devolvió `pendienteId` | `tipo = avisar_cliente`, `estado = abierto`, de esa cita |
| `S6 con la plantilla aprobada sale el aviso con el doctor nuevo` | asigna las tres plantillas; `reassign` de **otra** cita con `aviso: "crm"` | `aviso.estado === "enviado"`, `pendienteId: null`, el último envío del `outbox` lleva «Dr. Gómez» |
| `S7 aviso recepción crea pendiente y no envía` | `cancel` con `aviso: "recepcion"` | `pendienteId` no nulo; el `outbox` no crece |
| `S7 desde el pendiente se envía el aviso` | `PATCH /api/agenda/pendientes/{id} { accion: "avisar" }` (la cita reprogramada con aviso recepción) | `estado: "enviado"`; el pendiente queda resuelto |
| `S7 un segundo cambio de doctor a la misma hora no reenvía` | A → B → A con `aviso: "crm"` | el segundo `aviso.estado === "ya_reclamado"` y hay pendiente |
| `S7 el aviso de un mismo cambio queda una sola vez en el registro de envíos` | `select count(*)` de `envio_cita` de esa cita, tipo `cambio_profesional` | `1` |
| `S7 ese pendiente no ofrece enviar otra vez` | `GET /api/agenda/pendientes` | `avisoDisponible: false` |
| `R09 el segundo cambio de doctor explica que el paciente ya fue avisado de otro cambio` | el mismo pendiente del A → B → A | `avisoMotivo` dice «ya se le avisó de otro cambio de profesional» y no «Ya hubo un intento» |
| `S7 el ajuste de avisos automáticos viaja a las pantallas` | `PUT /api/calendar/settings { avisosAutomaticos: true }`; `GET /api/bookings?from=&to=` | `recursos.avisosAutomaticos === true`; después `false` |
| `C4 el recordatorio usa la dirección de la sede` | plantilla propia `recordatorio_dir_${CORRIDA}` con `{{1}}` = «Ubicación»; recordatorios encendidos (forma de `guardarAjustes` de `e2e-recordatorios.mjs`); cita sin ubicación en Poblado; `POST /api/dev/recordatorios/barrer { ahora }` con `ahora` dentro de la ventana del recordatorio | el envío del `outbox` lleva «Cra 43A # 1-50» |
| `S6 cancelar con notificar sigue avisando con la plantilla de cancelación` | `cancel` con `notificar: true` (el parámetro de 070) | `aviso.estado === "enviado"`; el `outbox` suma una plantilla `cita_cancelada_${CORRIDA}` al teléfono del paciente |
| `S6 mover con notificar sigue avisando con la plantilla de reprogramación` | `reschedule` con `notificar: true` | igual, con `cita_reprogramada_${CORRIDA}` |
| `R5 una cita de prueba no dispara avisos` | cita `is_test` (SQL) cancelada con `aviso: "crm"` por API | el `outbox` no crece |
| `M6 reasignar una cita de prueba no avisa` | cita `is_test` (SQL) reasignada a Gómez con `aviso: "crm"` por API | `200`, la cita cambia de doctor, el `outbox` no crece, sin `envio_cita` ni pendiente |

Las filas `S7 desde el pendiente se envía el aviso` y `S7 ese pendiente no ofrece enviar otra vez` dependen de la acción `avisar` del pendiente (T54) y `S7 el ajuste de avisos automáticos viaja a las pantallas` de `recursos` en `GET /api/bookings` (T44a): hasta entonces el guion las imprime como `SKIP` (con la tarea que las espera) y no cuentan. Cada paciente de la sección lleva su cita del lunes con Ruiz (08:00 a 17:00) y la del recordatorio, el miércoles 15:00; la clave de un aviso es una por cita, tipo y hora, por eso cada fila usa una cita distinta.

**`solicitud`** — cuenta `ruiz` (`cuentaDeEquipo` con rol `profesional` y
`PATCH` de Ruiz con `memberId`). Gómez atiende los lunes 08:00–13:00 en
Poblado. Los avisos «crm» de esta sección (`S4`) necesitan las tres
plantillas de aviso aprobadas y asignadas: la sección las asigna al
empezar, igual que `S6 con la plantilla aprobada…` de `avisos`, para poder
correr sola (`SECCIONES=solicitud`).

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `S2 la doctora que suelta una mañana con citas crea una solicitud` | dos Valoraciones de Ruiz `LUN` 10:00 y 11:00; una cita de Gómez `LUN` 11:00; como ruiz, `PUT` de su lunes solo 14:00–18:00 | `202`, `afectadas: 2` |
| `S3 desde la solicitud esas horas ya no se ofrecen` | `horas` Valoración `LUN` y `cerebro` horas | ningún slot de Ruiz antes de las 12:00 |
| `S4 aprobar con citas sin resolver se niega` | `PATCH /api/agenda/solicitudes/{id} { accion: "aprobar" }` como supervisor | `409 citas_sin_resolver`, `afectadas: 2` |
| `S4 la solicitud lista sus dos citas` | `GET /api/agenda/solicitudes/{id}` | `afectadas.length === 2`, `puedoAprobar: true` |
| `S4 la cita de las 10:00 pasa a Gómez con aviso del CRM` | `reassign` a Gómez, `aviso: "crm"` | `200`, `aviso.estado === "enviado"` |
| `S4 a las 11:00 nadie puede` | `GET …/opciones` de la de 11:00 | `profesionales` vacío |
| `S4 la de las 11:00 se mueve y recepción avisa` | `reschedule` a una hora de Ruiz de la tarde, `aviso: "recepcion"` | `200`, `pendienteId` no nulo |
| `S4 resueltas las dos, aprobar aplica el horario` | `aprobar` | `200 { estado: "aprobada" }`; el `GET` de franjas tiene el lunes nuevo |
| `S5 el pendiente de la solicitud desaparece para todos` | `GET /api/agenda/pendientes` como supervisor | sin `solicitud_cambio` de esa solicitud |
| `S4 rechazar deja el horario como estaba` | `prepararHorarios()`; otra solicitud igual; `rechazar` | `200`; franjas iguales; las horas de la mañana vuelven a ofrecerse con Ruiz |
| `S2 la doctora retira su solicitud` | otra solicitud; `retirar` como ruiz | `200 { estado: "retirada" }` |
| `S4 una solicitud resuelta no se vuelve a resolver` | `aprobar` sobre la retirada | `409 ya_resuelta` |
| `S2 una ausencia con citas también espera` | `POST /api/agenda/ausencias` de Ruiz sobre una cita | `202` |
| `AO4 ninguna cita queda fuera del horario sin pendiente` | por SQL: citas agendadas reales futuras cuyo `profesional_id` no tiene franja que las contenga | cada una tiene una solicitud pendiente o un pendiente abierto |

**`pendientes`**

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `S5 la cuenta suma lo abierto que ve cada quien` | `GET /api/agenda/pendientes/cuenta` como supervisor antes y después de un `cancel` con `aviso: "recepcion"` | sube 1 |
| `S5 el operador ve el aviso de su sede` | `GET /api/agenda/pendientes` como operador | el `avisar_cliente` está |
| `S5 un pendiente de solicitud no se resuelve a mano` | `PATCH { accion: "resolver" }` sobre un `solicitud_cambio` | `422 invalid_body` |
| `S5 Ya le avisé lo resuelve` | `PATCH { accion: "resolver" }` sobre el `avisar_cliente` | `200`; la cuenta baja 1 |
| `S5 llega el evento agenda.pendientes` | `EventSource("/api/events")` dentro de una página con la sesión del supervisor (como `e2e-roles-sedes.mjs`); crear un pendiente | llega `agenda.pendientes` antes de 10 s |
| `S5 una cita sin doctor se cuenta` | cita real sin `profesional_id` por SQL (cita de antes de la feature) | `citasSinProfesional` sube 1 |

**`baja`** — Pérez con dos citas por venir (`SAB`) y una solicitud abierta;
cuenta `perez075-${CORRIDA}@prueba.test` vinculada (con la corrida: la sección la da de baja, y una cuenta retirada no se puede volver a crear).

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `C6 desactivar avisa cuántas citas tiene` | `PATCH { activo: false }` como supervisor | `409`, `citas: 2` |
| `C6 confirmado ya no se le ofrece nada` | `confirmarConCitas: true`; `horas` Ortodoncia `SAB` | `slots: []` |
| `C6 el cerebro ya no la lista` | contexto | `agendas` sin Pérez |
| `C6 pedirla por el cerebro responde profesional_no_apto` | horas con `agendaId=Pérez` | `motivoVacio: "profesional_no_apto"` |
| `C6 su solicitud quedó retirada` | `select estado from solicitud_cambio` | `retirada`; su pendiente resuelto |
| `C6 sus citas siguen agendadas y salen en pendientes` | `GET /api/agenda/pendientes` como supervisor | `citasDeInactivos === 2`; las citas siguen `agendada` |
| `C6 su cuenta deja de ver citas` | `GET /api/bookings?from=&to=` como Pérez | lista vacía |
| `C6 pasar una a otro doctor y cancelar la otra vacía la cuenta` | `reassign` (aviso crm) y `cancel` | `citasDeInactivos === 0` |
| `C6 la cuenta se da de baja en Equipo` | `PATCH /api/settings/team/{id}/estado { activo: false }` y `DELETE /api/settings/team/{id}` (como `retirarOperador`) | `200` y `200`; `GET /api/agenda/profesionales?todos=1` → Pérez con `cuenta === null` |
| `C6 activarla la devuelve con su horario` | `PATCH { activo: true }`; horas Ortodoncia `SAB` | hay slots de Pérez |

**`dejar-cita`** (solo cuando corren todas las secciones; al final) — deja una
cita **por venir** con doctor y consultorio para `e2e-profesionales-sin-bandera`
(cada sección de `gestion` cancela las suyas, así que si no, ese guion no tiene
una cita de antes de la bandera que leer).

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `A4 queda una cita con doctor y consultorio para el guion de la bandera apagada` | enciende el modo, agenda a `poblado` con Ruiz `LUN 09:00` y lee la fila | `profesional_id` de Ruiz, `sala_id` presente, `servicio_id` Valoración, `agendada` |

### 4.5 `scripts/e2e-profesionales-cuenta.mjs` — la cuenta del doctor

Secciones: `api`, `sse`, `reparto`, `marcar`, `horario-propio`.
`limpiarEstado()`, `encenderModo()`; `ruiz` vinculada a Ruiz; datos ajenos:
un paciente con mensajes y una cita de Gómez; datos propios: una cita de Ruiz.

**`api`** — recorre `RUTAS_ROL_PROFESIONAL` de
`scripts/lib/profesionales-rutas.mjs` (una entrada por cada `GET` de
`src/app/api` fuera de `dev/`, `bot/`, `webhooks/` y `auth/`; la prueba
unitaria `tests/unit/profesionales-rutas-rol.test.ts` falla si falta o sobra
una). Cada entrada dice `"libre"`, `"403"`, `"sin-datos"` o `"sse"`; las
`"sse"` (`/api/events`) **no** se piden con `api()` (la respuesta no termina):
las cubre la sección `sse`. Las `[id]` se rellenan con ids ajenos
(conversación, contacto, cita de Gómez, medio).

| Etiqueta | Esperado |
|---|---|
| `P1 las rutas que el plan cierra al rol responden 403` | `quick-replies`, `presencia`, `pipeline/stages`, `templates`, `analytics/equipo`: `403` |
| `P1 las rutas libres responden 200` | `health`, `branding/*`, `settings/appearance`, `settings/vocabulario`, `calendar/availability`, `bookings`, `agenda/mi-perfil`, los cuatro `GET` del catálogo |
| `P1 ninguna respuesta lleva un teléfono` | ninguna respuesta (de ninguna ruta) contiene `57300${CORRIDA}` |
| `P1 ninguna respuesta lleva una conversación` | ninguna contiene `cv_` |
| `P1 la cita de otro doctor no se lee` | `GET /api/bookings/{Gómez}` → `404` |
| `AO5 la cuenta del doctor no lee mensajes` | `GET /api/conversations/{cv ajena}/messages` → `403` o `404` |
| `P2 Mis citas trae solo las suyas, sin teléfono` | `GET /api/bookings?from=&to=` → solo Ruiz; `contact` solo `{ id, name }`; `conversationId: null` |
| `P2 su detalle no trae envíos ni avisos` | `GET /api/bookings/{suya}` sin `envios`, `avisos`, `recordatoriosActivos` |
| `P2 no puede mover ni cancelar` | `PATCH` `cancel` y `reschedule` de su cita → `403` |
| `P1 mi-perfil dice quién es` | `GET /api/agenda/mi-perfil` → `profesional.nombre === "Dra. Ruiz"` |
| `P1 una cuenta sin vincular no rompe` | cuenta `sinvincular075@prueba.test` rol `profesional`; `mi-perfil` → `200 { profesional: null }`; `bookings` → lista vacía |
| `P1 todas las rutas GET cerradas al rol responden 403` | cada `"403"` de `RUTAS_ROL_PROFESIONAL`, con ids reales de lo ajeno: `403` (o `404` si la ruta busca primero el recurso); nunca `200` ni `500` |
| `P1 las rutas sin datos no fallan con 500` | cada `"sin-datos"`: sin `500` |
| `P2 cada cita del rol tiene exactamente las llaves de la lista` | las llaves de cada cita de `GET /api/bookings` del rol son las del contrato de `citaParaElRol` (ni más ni menos); `conversationId`, `connector`, `ubicacion`, `linkDelivery` en neutro |
| `P2 control: el propietario sí ve la cita de Gómez, con su conversación` | el detector no es ciego: el propietario sí recibe `conversationId` y el nombre del paciente de Gómez |
| `P1 la lista con rango no trae el catálogo ni los horarios de otro doctor` | `GET /api/bookings?from=&to=` del rol: solo citas de Ruiz |
| `P2 mover y cancelar no cambiaron la cita` | tras los `403`, la cita sigue `agendada` a la misma hora (comparada en SQL con `to_char`) |
| `P1 ninguna mutación cerrada deja pasar al rol` | cada `"403"` de `MUTACIONES_ROL_PROFESIONAL`, con sesión del doctor y cuerpo mínimo VÁLIDO: `403` o `404`; un `400`/`422` es fallo (la ruta validó antes de la guarda) |
| `P1 ninguna mutación cerrada dejó huella` | tras recorrerlas, no hay filas nuevas ni cambios en `booking`, `contact`, `profesional` |
| `P1 las cuatro mutaciones propias funcionan sobre lo suyo y no sobre lo ajeno` | `POST` y `DELETE /api/agenda/ausencias` y `PUT …/franjas` de Ruiz: `200`; los mismos sobre Gómez: cerrados. El `PATCH` de estado propio/ajeno lo cubren las filas de `marcar`; el `PUT` propio, `S1`/`S2` |
| `R08 la cuenta del doctor solo recibe la cuenta vinculada de su ficha; en las demás, null` | Gómez vinculado a la cuenta sin vincular; `GET /api/agenda/profesionales` como `ruiz`: su ficha trae `cuenta.memberId` propio; las demás traen `cuenta: null` (la llave está) y el `memberId` de la cuenta de Gómez no aparece; el propietario sí lo ve |
| `P1 control: el detector ve lo que debe` | el propietario sí recibe el teléfono, el `cv_` y el nombre del paciente de Gómez |
| `P1 ninguna respuesta lleva el nombre de un paciente ajeno` | ninguna respuesta contiene `Paciente ${CORRIDA}-1` |

**`sse`** — página con la sesión de `ruiz` y `EventSource("/api/events")`
(patrón de `e2e-roles-sedes.mjs`). Calienta `/api/events` antes.

| Etiqueta | Esperado |
|---|---|
| `P1 en 5 s no llega ningún evento de mensajes` | un mensaje entrante a un chat ajeno: el propietario recibe `message.new` (control) y el doctor ningún evento de chats (`message.*`, `conversation.*`, `note.*`) en una ventana fija de 5 s |
| `P2 le llega el cambio de su propia cita` | reprogramar su cita: llega `booking.updated` antes de 10 s |
| `P1 en 5 s no le llega el cambio de una cita ajena` | reprogramar la de Gómez (el propietario sí recibe su `booking.updated`, control): al doctor no le llega en 5 s |

**`reparto`**

| Etiqueta | Esperado |
|---|---|
| `P1 el doctor no puede conectarse al turno` | `PUT /api/presencia { sessionId, accion: "conectar" }` como `ruiz` → `403` y ninguna fila suya en `turno_equipo` |
| `P1 un chat nuevo nunca queda a nombre del doctor` | con el operador conectado y la sede abierta las 24 h (fila temporal en `horario_sede`, que se borra), un mensaje entrante nuevo: `trabajo_conversacion.member_id` = el operador (control de que el reparto corrió) y ninguna fila queda a nombre de `ruiz` |

**`marcar`**

| Etiqueta | Esperado |
|---|---|
| `P2 el doctor marca Asistió en su cita` | `PATCH { action: "status", status: "realizada" }` como `ruiz` → `200` |
| `A5 su paciente queda con ella como habitual` | `contact.profesional_habitual_id = Ruiz` |
| `P2 no marca una cita ajena` | igual sobre la de Gómez → `403` o `404` |
| `R02 el doctor corrige realizada a no_show y al revés` | `PATCH { action: "status", status: "no_show" }` sobre su cita ya «realizada» → `200` y la base dice `no_show` |
| `R02 el doctor corrige no_show a realizada` | el mismo `PATCH` con `realizada` → `200` y la base dice `realizada` |
| `R02 el doctor no reabre una cita cancelada` | una cita suya que recepción canceló; `PATCH { action: "status", status: "realizada" }` como `ruiz` → `409` `estado_incompatible`; la base sigue en `cancelada` |

**`horario-propio`**

| Etiqueta | Esperado |
|---|---|
| `P3 el doctor lee su horario` | `GET …/franjas` de Ruiz como `ruiz` → `puedo: "propio"` |
| `P3 no lee el de otro` | de Gómez → `403` |
| `S1 un cambio sin citas aplica ya` | añade sábado 08:00–10:00 → `200 aplicado` |
| `S1 el supervisor ve el cambio aplicado` | `GET /api/agenda/pendientes` como supervisor → un `cambio_aplicado` de Ruiz |
| `S2 un cambio con citas queda pendiente del supervisor` | quita el lunes por la tarde con su cita dentro → `202` |

### 4.6 `scripts/e2e-profesionales-pantallas.mjs` — Playwright

Secciones: `ajustes`, `horario`, `agendar`, `citas`, `detalle`, `ficha`,
`pendientes`, `doctor`. Cada sección prepara sus datos **por API** y solo usa
el navegador para lo que se ve. Selectores: por rol y texto (`getByRole`,
`getByText`); los textos son los del diseño (plan § 12 y las tareas de
pantalla). Si un texto no existe, el guion falla: **se corrige la pantalla o
la tarea, nunca se relaja la etiqueta**. Cada página se visita una vez con
`visitar` antes de comprobar (regla 4). Con `CAPTURAS_DIR` guarda una
captura por sección (opcional, para el dueño).

Comprobación común `ancho(page)`: `document.documentElement.scrollWidth <= window.innerWidth + 1`
(la de `e2e-calendario.mjs`).

**`ajustes`**

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `C5 con General el menú dice Profesionales, Salas y Servicios` | vocabulario `general` por API; `/settings` | los tres enlaces con esos textos |
| `C5 con Clínica el menú dice Doctores, Consultorios y Tipos de cita` | `clinica` | esos textos |
| `C5 con palabras propias el menú las usa` | «Estilista», «Silla», «Servicio» | «Estilistas», «Sillas» |
| `C5 se elige el vocabulario en Ajustes → Agenda` | `/settings/calendar`, bloque «Palabras», elegir «Clínica», «Guardar» | `PUT /api/settings/vocabulario` `200` y el menú cambia sin recargar |
| `C1 Ajustes → Doctores lista a los tres con sus especialidades` | `/settings/profesionales` | tres filas; Ruiz con «Diseño de sonrisa»; «Sin cuenta» |
| `C1 Agregar doctor crea uno` | «Agregar doctor», nombre `Dr. Relleno ${CORRIDA}`, una especialidad, «Agregar» | aparece la fila; después se desactiva por API |
| `C2 Consultorios muestra equipamiento y limpieza` | `/settings/salas` | «Rayos X panorámico» y «Propio: 5 min» y «El de la agenda: 10 min» |
| `C3 Tipos de cita marca el de por defecto y el solo personal` | `/settings/servicios` | Valoración con «Por defecto»; Endodoncia con «Solo personal» |
| `C4 Ajustes → Sedes edita la dirección` | `/settings/sedes`, cambiar dirección de Laureles, guardar | `PATCH` `200`; después la vuelve a la de la tabla |
| `R4 con todo cargado el interruptor Agendar por doctor se puede encender` | `/settings/calendar` con el modo apagado | el interruptor «Agendar por doctor» habilitado y sin «Para encenderlo falta:» |
| `R4 sin doctores activos el interruptor dice qué falta` | los tres desactivados por API (y reactivados en el `finally`) | interruptor deshabilitado y se ve «Para encenderlo falta:» |
| `M4 con el modo encendido los campos cambian de nombre` | `encenderModo()`; recargar | se ven «Cada cuánto empieza una cita» y «Limpieza tras cada cita» |
| `S6 los avisos tienen el bloque Misma hora, otro doctor` | Ajustes → Agenda, tarjeta de recordatorios, con el modo encendido | se ve «Misma hora, otro doctor», con el botón «Crear plantilla sugerida» (o la sugerida ya creada) |
| `S6 con el interruptor apagado la tarjeta de recordatorios es la de siempre` | interruptor apagado (bandera encendida); `/settings/calendar` | tres bloques (Recordatorio, Cancelación, Reprogramación), sin «Misma hora, otro doctor» y sin el interruptor «Enviar los avisos de cambio sin preguntar» |
| `S7 el interruptor de avisos automáticos se guarda desde Ajustes` | `avisosAutomaticos: false` por API; `/settings/calendar`, el interruptor «Enviar los avisos de cambio sin preguntar» | empieza apagado, con su ayuda («…cambiar de doctor…»); al tocarlo, `PUT /api/calendar/settings` `200`, queda marcado y por API es `true`; el `finally` lo deja como estaba |
| `C1 el diálogo se cierra con Esc y el foco vuelve al botón` | abrir «Agregar doctor», `Escape` | el diálogo no se ve; `document.activeElement` es el botón |
| `C1 el operador no ve las pantallas del catálogo` | sesión del operador; `/settings/profesionales` | redirige (la URL ya no es esa) y el menú no tiene «Doctores» |
| `C2 el supervisor ve solo los consultorios de su sede` | sesión del supervisor; `/settings/salas` | Consultorio 1 y 2; no L1 |
| `C1 las tres pantallas caben en 390 px` | `setViewportSize({ width: 390, height: 844 })` en cada una | `ancho(page)` |

**`horario`**

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `D1 el editor muestra el turno partido` | `/settings/profesionales/{Ruiz}` | lunes con dos franjas 08:00–12:00 y 14:00–18:00 |
| `D1 dos franjas cruzadas muestran el error y no se guarda` | cambiar la segunda a 11:00; «Guardar» | se ve el mensaje del `422`; el `GET` por API no cambió |
| `D4 una franja fuera del horario avisa` | Pérez, sábado 07:00 | se ve el aviso de lo que queda fuera; después `prepararHorarios()` |
| `D2 Solo algunos se guarda y se conserva al recargar` | Gómez, jueves, «Solo algunos…» → Endodoncia, «Guardar», recargar | sigue «Endodoncia» |
| `S2 un cambio que deja citas fuera avisa y cambia el botón` | cita de Ruiz `LUN` 15:00; quitar la franja de la tarde | «1 cita queda fuera del nuevo horario» (singular; texto de T22) y el botón «Continuar» |
| `D3 No atiende crea una ausencia y Quitar la borra` | «Agregar ausencia» → la vista «Disponibilidad» con «Nueva ausencia» ([078](../078-disponibilidad-por-fecha/spec.md), U4): `LUN` 10:00–12:00, guardar; en el editor, «Quitar» | aparece y desaparece de la lista del editor |
| `D3 una ausencia que pisa citas avisa cuántas caen` | «Agregar ausencia» el miércoles 09:00–12:00, con una cita de Ruiz a las 10:00; «Cancelar» | el formulario dice «1 cita queda por fuera.» con el nombre del paciente; nada se guarda |
| `D3 una ausencia de varios días se guarda de una vez` | «Agregar ausencia»: en el calendario, clic en el lunes siguiente a `LUN` y Mayús + clic en el miércoles, «Todo el día», «Guardar 3 días»; a un doctor sin citas esos días; «Quitar» | desde la 078, **una ausencia por día**: tres filas de 24 h con la misma serie; «Quitar» las borra |
| `D1 el editor cabe en 390 px` | — | `ancho(page)` |

**`agendar`** — un paciente; el operador lleva el chat; `/inbox` con el hilo
abierto (como `elegirHilo` de `e2e-panel-contacto.mjs`).

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `A1 Agendar cita pide primero el tipo de cita` | «Agendar cita» | el diálogo tiene el selector «Tipo de cita» con Valoración elegida |
| `A1 el doctor empieza en El que toque` | — | selector de doctor con «El que toque» |
| `A1 cada hora dice con quién es` | elegir Diseño de sonrisa | cada botón `[data-start]` del grupo «Horarios libres» contiene «con Dra.» o «con Dr.» |
| `A1 agendar guarda tipo, doctor y sala` | elegir día y hora, «Confirmar cita» (como `confirmarEnDialogo` de `e2e-recordatorios.mjs`) | `POST /api/bookings` `201`; la fila con `servicio_id`, `profesional_id`, `sala_id` |
| `M1 un doctor que no atiende el tipo lo dice` | Endodoncia + Dra. Ruiz | se ve el texto de T35 y no hay horas |
| `M2 con habitual se ofrece primero` | contacto con habitual Ruiz (API) | la línea «Se ofrece primero a» y todas «con Dra. Ruiz»; «Ver con cualquiera» muestra otro doctor |
| `M5 si la hora se ocupa al confirmar, lo dice` | elegir hora, ocuparla por API, «Confirmar cita» | se ve «Ese horario acaba de ocuparse.» |
| `R3 con el interruptor apagado el diálogo es el de siempre` `[ya pasa]` | interruptor apagado | no hay selector «Tipo de cita»; agendar `201` |
| `A1 el diálogo cabe en 390 px` | — | `ancho(page)` |

**`citas`** — 8 citas por API: `LUN` y `MAR`, Ruiz y Gómez, Consultorio 1 y 2;
una ausencia de Ruiz `LUN` 16:00–18:00.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `V1 la vista Día viene por doctor` | `/bookings?vista=dia&fecha=LUN` | selector «Por doctor / Por consultorio» con «Por doctor» activo; una columna por doctor activo |
| `V1 cada cita está en la columna de su doctor` | — | cada nombre de paciente dentro de la columna de su doctor |
| `V1 la ausencia se ve como No atiende` | — | «No atiende» en la columna de Ruiz |
| `V1 el supervisor ve las ausencias de los doctores de su sede y no las de otra` | un doctor con franja solo en Laureles y una ausencia suya; el supervisor de Poblado, `GET /api/bookings` y Día | la ausencia de Ruiz sí (API y «No atiende» en su columna); la del doctor de Laureles no |
| `V1 por consultorio se ve la limpieza` | «Por consultorio» | una columna por consultorio y «Limpieza» tras una cita |
| `V1 con dos sedes hay selector de sede` | — | selector «Sede» con Poblado y Laureles |
| `V2 el filtro de doctor vale en Semana, Mes y Lista` | elegir Dra. Ruiz en cada vista | solo se ven pacientes de Ruiz |
| `V1 doce columnas caben sin romper la página` | 9 doctores de relleno con franja `LUN`; vista Día | `ancho(page)` (la rejilla hace scroll propio); después se desactivan |
| `V1 Citas cabe en 390 px` | — | `ancho(page)` |
| `R3 con el interruptor apagado Citas es la de siempre` `[ya pasa]` | interruptor apagado | no hay selector «Por doctor»; las citas se ven |

**`detalle`**

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `V3 el detalle muestra tipo, doctor, consultorio y sede` | abrir una cita (diálogo `Cita — {paciente}`) | «Valoración», «Dra. Ruiz», «Consultorio 1», «Sede: Poblado» |
| `V3 el título lleva doctor y consultorio` | el `aria-label` del diálogo / la tarjeta | contiene «Dra. Ruiz» y «Consultorio» |
| `A4 Cambiar doctor lista solo a quien puede` | «Cambiar» en el doctor, como supervisor sin el chat | las opciones son las de `GET …/opciones` |
| `A4 elegir doctor pide cómo se avisa` | elegir Gómez | se ven «WhatsApp, lo envía el CRM», «Recepción habla con el cliente», «No avisar» |
| `S7 sin avisos automáticos se preelige Recepción` | — | «Recepción habla con el cliente» marcado |
| `S7 con avisos automáticos se preelige el CRM` | `avisosAutomaticos: true` y plantilla lista; reabrir | «WhatsApp, lo envía el CRM» marcado; después `false` |
| `A4 la cita cambia de columna en otra pestaña sin recargar` | segunda pestaña en la vista Día; confirmar en la primera | en la segunda, el paciente pasa a la columna de Gómez antes de 10 s, sin `reload` |
| `A4 Cambiar consultorio no pide aviso` | «Cambiar» en el consultorio | guarda sin paso de aviso |
| `A3 Reprogramar ofrece primero al mismo doctor` | «Reprogramar» | todas las horas «con Dra. Ruiz» |
| `M1 un consultorio bloqueado no se ofrece` | «Bloquear horario» → «Aplica a» Consultorio 1, `MIE` 09:00–11:00; con el Consultorio 2 desactivado, `horas` | ninguna hora entre 09:00 y 11:00, y el bloqueo quedó guardado en ese consultorio (no en toda la agenda); antes de bloquear sí había horas |
| `M1 bloquear un consultorio con citas pide moverlas` | bloquear donde hay una cita | se ve «Hay citas en esa sala a esa hora. Muévelas primero.» |
| `V3 el evento de Google lleva doctor y consultorio` | conector Google (mock); agendar; `/_state` | el `summary` contiene «Dra. Ruiz» y «Consultorio» |
| `V3 al reasignar el título del evento cambia` | `reassign` a Gómez; `/_state` | el `summary` contiene «Dr. Gómez» |

**`ficha`**

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `A5 la ficha muestra el doctor habitual` | contacto con habitual Ruiz; panel del contacto en `/inbox` | selector «Doctor habitual» con «Dra. Ruiz» |
| `A5 cambiar el habitual en la ficha se guarda` | elegir Gómez | `PATCH /api/contacts/{id}` `200`; recargar: Gómez |
| `A5 quitar el habitual` | «Sin asignar» | `profesionalHabitual: null` por API |

**`pendientes`**

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `S5 el menú muestra el contador de pendientes` | un `avisar_cliente` y una solicitud por API; `/bookings` | el botón «Pendientes» muestra el número de `GET …/cuenta` |
| `S5 el contador sube sin recargar` | crear otro pendiente por API | el número sube antes de 10 s |
| `S7 un aviso pendiente tiene sus tres botones` | abrir «Pendientes» | «Enviar aviso por WhatsApp», «Abrir chat», «Ya le avisé» |
| `S7 Enviar aviso por WhatsApp lo envía y lo quita` | clic | el `outbox` crece y la fila desaparece |
| `S4 Resolver abre la solicitud con sus citas` | «Resolver» | título «Dra. Ruiz pide: …» y una tarjeta por cita |
| `S4 Aprobar cambio está apagado hasta resolver todas` | — | el botón está deshabilitado y dice «Faltan 2 citas» |
| `S4 resolver las dos enciende Aprobar` | en una «Pasar a otro doctor a la misma hora» → Gómez → «Aplicar»; en la otra «Cancelar» → «Recepción habla con el cliente» → «Aplicar» | «Aprobar cambio» habilitado; clic → `200` |
| `S4 sin nadie libre Pasar a otro doctor está apagado` | cita a una hora sin otro doctor | la opción deshabilitada con «nadie puede» |
| `S5 Entendido resuelve un cambio aplicado` | `cambio_aplicado` (la doctora añade horario por API) | clic en «Entendido» y la fila desaparece |
| `C6 Pendientes muestra las citas de doctores que ya no atienden` | Pérez inactiva con una cita | la fila «Ya no atienden» con «Ver» que abre la Lista filtrada |
| `S2 el supervisor retira la solicitud de la doctora desde el editor de su horario` | la doctora (Ruiz) deja una solicitud abierta con citas encima; el supervisor de Poblado abre `/settings/profesionales/{ruiz}` y pulsa «Retirar solicitud» | `PATCH` `200`; «Solicitud retirada: el horario sigue como estaba.»; el botón desaparece; la solicitud queda `retirada` (su autora no es el supervisor), sin pendientes abiertos, y el lunes sigue como estaba |
| `S4 el supervisor que no puede aprobar ve la solicitud sin botones y con quién la resuelve` | Gómez (Poblado el lunes, Laureles el martes) pide dejar los dos días con una cita en cada sede; el supervisor de Poblado abre «Pendientes» → «Resolver» | la API le da `puedoAprobar: false` (al propietario `true`); el diálogo muestra las tarjetas de las citas y «Lo resuelve quien supervisa la sede.»; ni «Aprobar cambio», ni «Rechazar», ni «Aplicar», ni opciones |
| `S5 «Ya le avisé» sobre un pendiente que otra persona ya resolvió lo dice y recarga la lista` | el supervisor tiene «Pendientes» abierto con un `avisar_cliente`; el propietario lo resuelve por API; el supervisor pulsa «Ya le avisé» | `PATCH` `404`; «Ese pendiente ya estaba resuelto.»; la fila desaparece al recargar la lista; la base dice `resuelto` |
| `S5 Pendientes cabe en 390 px` | — | `ancho(page)` |

**`doctor`** — sesión de `ruiz`.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `P2 al entrar cae en Mis citas` | `/` | la URL termina en `/bookings` y se ve «Mis citas» |
| `P1 el menú solo tiene Mis citas y Mi disponibilidad` | — | esos dos enlaces y el botón «Tu cuenta» (el texto real de la pantalla; este documento decía «Mi cuenta»); no hay «Bandeja», «Pipeline», «Contactos», «Resultados», «Ajustes», «Equipo» |
| `P1 la barra de comandos y la ayuda de atajos solo hablan de sus pantallas` | `Ctrl+K`, buscar «Bandeja»; `?` | la barra ofrece exactamente Mis citas y Mi disponibilidad y buscar «Bandeja» no ofrece nada; la ayuda de atajos no nombra la Bandeja |
| `P1 las páginas de chats lo devuelven` | `goto` a `/inbox`, `/contacts`, `/pipeline`, `/results` | cada una termina fuera de esa ruta |
| `P2 Mis citas muestra paciente, tipo, hora y consultorio` | una cita de hoy que ya empezó (agendada por API y adelantada por SQL; los botones se habilitan a la hora de inicio) | fila con el nombre, «Valoración», la hora y «Consultorio 1»; ni el paciente de Gómez ni un teléfono en la página |
| `P2 marcar Asistió desde la pantalla` | «Asistió» | `PATCH` `200`; la fila pasa a «Realizada» y la base dice `realizada` |
| `P2 no hay botones de mover ni cancelar` | — | no existen «Reprogramar» ni «Cancelar cita» |
| `P3 Mi disponibilidad es el editor de su horario` | «Mi disponibilidad» del menú y, en la vista, «Editar horario semanal» | el menú abre la vista «Disponibilidad»; el enlace, `/bookings/disponibilidad/semana` con el editor y sus franjas |
| `S2 un cambio con citas dice Pendiente del supervisor` | quitar una franja con cita, «Enviar al supervisor» | se ve «Pendiente del supervisor» |
| `P1 sin turno no hay control de presencia` | — | no existe el control de turno del menú |
| `P1 las dos pantallas no piden nada que el servidor le cierre` | todo el recorrido | ninguna petición a `/api/` del navegador del doctor respondió `403` |
| `P2 Mis citas cabe en 390 px` | — | `ancho(page)` |

### 4.7 `scripts/e2e-profesionales-sin-bandera.mjs` — la bandera apagada

Dos modos, los dos con `pnpm test:e2e:profesionales-sin-bandera` (o
`node --env-file=.env.e2e-075 scripts/e2e-profesionales-sin-bandera.mjs`):

- **`MODO=bandera`** (el de siempre): la app se arranca con la bandera apagada
  **sobre la misma base**:
  `PROFESIONALES=off node --env-file=.env.e2e-075 node_modules/next/dist/bin/next dev -p 3260`
  (una variable del proceso gana a la del archivo, como en
  `scripts/e2e-recordatorios-sin-agenda.mjs`). Guardia:
  `features.profesionales === false` y `features.agenda === true`.
- **`MODO=interruptor`**: la app con las dos banderas encendidas y el
  interruptor «Agendar por doctor» apagado. El guion lo apaga al empezar y lo
  deja como estaba en un `finally` (fila `R3 el interruptor queda como
  estaba`). Las filas que no tienen sentido ahí (las de «la ruta no existe» y
  las del rol Profesional rechazado) se imprimen como `NO APLICA <fila> —
  <porqué>` y se cuentan al final; nunca como un `SKIP` mudo. Con la bandera
  encendida las rutas nuevas **sí** existen y las cubren los demás guiones.

No llama a `limpiarEstado()` ni a los `preparar*` del catálogo (sus rutas dan
404 con la bandera apagada); usa las cuentas, la organización y la cita que
dejó `gestion` (por eso corre **justo después** de `gestion`: los demás guiones
cancelan las citas por venir). Lo que cambia lo deshace en un `finally`.

> **Corrección (075).** La fila `A6` de la primera versión de esta tabla decía
> que, con la bandera apagada, el supervisor cancela la cita de su sede sin
> tomar el chat. **Es falso**: sin la bandera el supervisor recibe `403` con el
> texto de siempre y la cita sigue agendada (lo fija
> `profesionales-lectura.test.ts`); el permiso nuevo depende de la **bandera**
> y no del interruptor. Las filas de abajo dicen lo que hace el código.

Con la bandera apagada, **toda** fila de esta tabla vale. Cuando el modo
cambia el resultado se dice en la última columna.

| Etiqueta | Cómo | Esperado (`bandera` / `interruptor`) |
|---|---|---|
| `R3 la lista de rutas nuevas sale del disco` | recorre `src/app/api` y toma toda ruta bajo `/api/agenda/`, las que usan `profesionalesDisabledResponse` y las extras de `EXTRAS_FUERA_DE_AGENDA` | la lista no está vacía y cubre las clasificadas de la cuenta del doctor |
| `R3 sin sesión las rutas nuevas piden sesión` | todas las rutas de la lista, todos sus métodos | `401` / no aplica |
| `R3 con sesión las rutas nuevas no existen` | las mismas con la sesión del propietario | `404` sin cuerpo (el de la guardia, no un `not_found` del manejador) / no aplica |
| `R3 con sesión las mutaciones nuevas no existen` | `POST`, `PUT`, `PATCH`, `DELETE` de la lista | `404`, nunca `2xx` ni `500`; `R3 las mutaciones nuevas no escribieron nada` lo comprueba en la base |
| `R3 con sesión las pantallas nuevas responden 404` | las cinco pantallas nuevas (`/settings/profesionales`, `/settings/profesionales/{id}`, `/settings/salas`, `/settings/servicios`, `/bookings/disponibilidad`) | `404` / no aplica |
| `R3 la sede se sigue editando` | `PATCH /api/settings/sedes/{id}` | `200` |
| `R3 /api/health dice que la bandera está apagada` | `GET /api/health` | `features.profesionales === false` y `agenda === true` / los dos `true` |
| `R3 GET /api/bookings con rango trae las llaves de siempre` | llaves exactas | sin `recursos`; con el interruptor apagado tampoco |
| `R3 cada cita de la lista trae las llaves de siempre y las cinco que § 0 admite` | llaves exactas de una cita | 28 de antes + `profesional`, `sala`, `servicio`, `limpiezaMinutos`, `puedoGestionar` |
| `R3 GET /api/bookings/{id}` y `R3 el detalle trae avisos con las dos llaves de hoy` | llaves exactas | sin `cambio_profesional` |
| `R3 la cita de siempre trae los valores neutros` | cita agendada sin doctor | `null`, `null`, `null`, `0`; `puedoGestionar` `false` / `true` para el propietario (el permiso es de la bandera) |
| `R3 GET /api/contacts/{id}` y `R3 el doctor habitual se ignora` | llaves exactas; `PATCH { profesionalHabitualId }` | sin `profesionalHabitual`; `200` y nada guardado |
| `R3 las horas son las de hoy` `[ya pasa]` | `/api/calendar/availability` | `opciones` de tres llaves y cada hora sin `profesional`, `sede` ni `motivo` / `opciones` gana `modoProfesional: false`, `servicios: []`, `profesionales: []` |
| `R3 los parámetros nuevos de las horas se ignoran` | la misma consulta con `servicioId`, `profesionalId`… | la misma respuesta |
| `R3 GET /api/calendar/settings` y `R3 settings trae las de siempre` | llaves exactas | `settings` con las 9 de siempre + `agendarPorProfesional`, `reglaProfesional`, `avisosAutomaticos`; la llave `profesionales` solo con la bandera |
| `R3 pedir encender el interruptor sin la bandera` | `PUT { agendarPorProfesional: true }` | `200` y lo guardado no cambia / no aplica |
| `R3 GET /api/calendar/recordatorios` y `R3 los ajustes de recordatorios son los de siempre` | llaves exactas | las 11 de siempre / + `plantillaCambioProfesionalId` y `variablesCambioProfesional` |
| `R3 la variable «profesional» de los recordatorios se rechaza sin la bandera` | `PUT { variablesRecordatorio: ["profesional"] }` | `422` y no se guarda / `200` (control) |
| `R3 el contexto del cerebro es el de hoy` y sus filas `booking`, `query`, `agenda`, `lugar` | `GET /api/bot/context` y `GET /api/bot/availability` | sin `agendas`, `servicios`, `agendaHabitual`, `servicio`, `agendaPreferida`, `motivoVacio`; hora sin `agenda` ni `lugar` |
| `R3 se agenda como siempre` / `R3 el cerebro agenda como siempre` `[ya pasa]` | `POST /api/bookings` y `POST /api/bot/bookings` sin `servicioId` | `201` con las llaves de siempre; la cita sin doctor, consultorio ni tipo de cita |
| `R3 el 409 del cerebro trae solo startUtc y label en cada hora` | hora ocupada | `409` con `slots` de dos llaves |
| `R3 reassign sin la bandera responde 422` | `reassign` | `422 invalid_body` / no aplica (el esquema existe con la bandera) |
| `R3 mover con profesionalId y aviso…`, `R3 cancelar con aviso…`, `R3 un bloqueo con salaId…` | `PATCH` y `POST` con los campos nuevos | `200`, sin doctor, sin pendiente; el campo se ignora |
| `R3 Citas no ofrece vista por recurso, filtros ni Pendientes` (+ control `R3 Citas se pinta entera`) | `/bookings?vista=lista` | ningún botón nuevo; la lista, «Bloquear horario» y la cita de la prueba sí están |
| `R3 el cajón de la cita no muestra «Cambiar» ni filas de doctor…` | abrir la cita de la prueba | cero «Cambiar», cero filas de doctor, consultorio o tipo de cita |
| `R3 «Mover a» pide las horas de siempre` | «Reprogramar» | sin `excludeBookingId` ni `profesionalId`, sin enlace de «cualquiera» |
| `R3 el diálogo de bloqueo es el de siempre` | «Bloquear horario» | día, hora, duración y motivo; sin «Aplica a» |
| `R3 la ficha del contacto no tiene fila de doctor habitual` | `/inbox` con un contacto | sin la fila |
| `R3 el menú del propietario…`, `R3 el menú de Ajustes…`, `R3 Ajustes → Agenda no trae el interruptor` | menú y Ajustes | sin Mis citas, Mi disponibilidad, contador, Doctores, Consultorios ni Tipos de cita; el interruptor «Agendar por …» no aparece con la bandera apagada / sí aparece, con el catálogo |
| `R3 el supervisor no ve el botón Pendientes…` y `R3 el operador no ve…` | Citas como cada rol | sin botón, sin contador y sin petición a `/api/agenda/pendientes/cuenta` |
| `R3 ninguna de esas pantallas pide una ruta de /api/agenda/` | todas las peticiones del navegador | cero con la bandera apagada y cero también con el interruptor apagado (la regla es del modo, no solo de la bandera) |
| `R3 una cita con doctor y consultorio se sigue leyendo` | la cita que dejó `gestion` (doctor, consultorio y tipo de cita) | `200`, con su doctor, su consultorio y su tipo de cita |
| `R3 esa cita sale en las listas` / `R3 esa cita trae las mismas llaves que las demás` | listas con y sin rango | sale, con las mismas llaves; `puedoGestionar` `false` / `true` |
| `R3 esa cita se mueve sin romperse` / `R3 al moverla conserva a su doctor y su consultorio` | `reschedule` | `200`, hora nueva, mismo doctor y consultorio (camino de antes) |
| `R3 esa cita se cancela sin romperse` | `cancel` | `200` y `cancelada` |
| `R3 el cajón de una cita con doctor y consultorio no los muestra ni ofrece «Cambiar»` | abrir esa cita | cero «Cambiar» y cero filas de doctor, consultorio o tipo de cita (con el interruptor apagado también) |
| `A6 el supervisor lee la cita de su sede…` | `GET /api/bookings/{id}` como supervisor | `puedoGestionar` `false` / `true` |
| `A6 el supervisor que no lleva el chat recibe lo de siempre…` | `cancel` y `reschedule` sin el chat | `403 forbidden` con «Para cambiar esta cita tienes que llevar la conversación del paciente…» y la cita sigue agendada / `200` (A6 vale: el permiso es de la bandera) |
| `A6 el supervisor que lleva el chat sí la cancela` `[ya pasa]` | `cancel` con el chat tomado | `200` |
| `A6 el operador que no lleva el chat…` `[ya pasa]` | `cancel` como operador | `403` o `404` y la cita sigue agendada, en los dos modos |
| `A6 el propietario sí cancela cualquier cita` `[ya pasa]` | `cancel` como propietario | `200` |
| `R3 Equipo no acepta el rol Profesional` y `R3 cambiar el rol de un miembro a Profesional se rechaza` | `POST` y `PATCH` de Equipo | `422 «Rol no disponible»`, sin cuenta nueva y con el rol igual / no aplica |
| `R3 el formulario de Equipo no ofrece el rol Profesional` | `/settings/team` | los roles de siempre sin el del doctor / con el rol del doctor |
| `R3 una cuenta Profesional que ya existía entra sin romperse` | sesión de `ruiz`; `/` | termina en `/settings/account`, sin «Mis citas», sin pedir `/api/agenda/` / no aplica |
| `R3 el interruptor queda como estaba` | el valor guardado al terminar | el de antes (solo `MODO=interruptor`) |

**Cuántas filas.** Con la base que deja `gestion`: 79 en `MODO=bandera`, 71 en
`MODO=interruptor` (más las tres `NO APLICA`).

**Qué hay que romper para ver una fila roja** (comprobado a mano, cada uno por
separado y deshecho; no es automático):

| Se rompe | La fila que se pone roja |
|---|---|
| quitar la guardia de `GET /api/agenda/salas` | `R3 con sesión las rutas nuevas no existen` |
| `GET /api/bookings` devuelve `recursos` con la bandera apagada | `R3 GET /api/bookings con rango trae las llaves de siempre…` |
| el cajón de la cita ignora el modo (filas y «Cambiar») con el interruptor apagado | `R3 el cajón de una cita con doctor y consultorio no los muestra ni ofrece «Cambiar»` (solo en `MODO=interruptor`) |
| Equipo acepta el rol `profesional` con la bandera apagada | `R3 Equipo no acepta el rol Profesional…` y `R3 cambiar el rol de un miembro…` |
| el menú pide `/api/agenda/pendientes/cuenta` con la bandera apagada | `R3 el supervisor no ve el botón Pendientes…`, `R3 el operador no ve…` y `R3 ninguna de esas pantallas pide…` |

Una trampa de esa prueba: quitar **solo** `modoProfesional &&` de
`puedeCambiar` en el cajón no pone nada en rojo, porque «Cambiar» cuelga de
las filas de doctor y consultorio y estas no existen con el interruptor
apagado; hay que romper las dos cosas juntas.

### 4.8 Lo que ningún guion afirma

Queda en [tasks.md § Lo que queda para el dueño](tasks.md#lo-que-queda-para-el-dueño):
si se **ve bien** (contraste en oscuro, proporciones, que el texto suene
natural), el comportamiento con el WhatsApp y el Nea reales, y la base de
producción.

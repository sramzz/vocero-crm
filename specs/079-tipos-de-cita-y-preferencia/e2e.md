# 079 — Diseño de los guiones E2E

[Spec](spec.md) · [Plan](plan.md) · [Contrato](contracts/tipos-de-cita.md) ·
[Tareas](tasks.md)

Qué comprueba cada guion, con qué etiqueta y cómo. Las tareas `T` lo
convierten en código; las `Q` solo corren los guiones y buscan las etiquetas
en el log. Nadie mira la pantalla: lo que se ve lo afirma Playwright.

Modelo a copiar: `scripts/e2e-profesionales.mjs` (API y cerebro),
`scripts/e2e-profesionales-pantallas.mjs` (Playwright) y
`scripts/e2e-profesionales-migracion.mjs` (migración).

## 1. Reglas

Valen **las doce reglas** de
[e2e.md § 1 de la 075](../075-agenda-por-profesional/e2e.md#1-reglas-de-todos-los-guiones),
con los nombres del entorno cambiados como dice la tabla de abajo. Las que
más se olvidan:

1. Cada comprobación es `ok("<ID> <frase>", cond, extra)`. `<ID>` es un
   criterio de la [spec](spec.md) (`ES1`…`AN5`). Las etiquetas no se repiten
   dentro de un guion y son **exactamente** las de las tablas de § 4: la Q08
   las busca con `grep -F`.
2. El guion sale distinto de cero si algo falla, también con una excepción.
3. Corre **dos veces seguidas sobre la misma base** y las dos salen verdes.
4. Nunca `networkidle`. La primera visita a cada página, con `visitar()`.
5. `waitForResponse` se registra después del `goto` y antes del clic.
6. Condiciones (`until`, `expect`), no esperas.
7. Lo que ya pasa antes del código lleva `// [ya pasa]`.
8. Una app, una base, en serie.

Lo que cambia respecto a la 075:

| | 075 | 079 |
|---|---|---|
| Archivo de entorno | `.env.e2e-075` | `.env.e2e-079` (secretos nuevos; no copia nada de `.env`) |
| Rol de Postgres | `vocero_e2e_075` | `vocero_e2e_079` |
| Base | `vocero_075_e2e` | `vocero_079_e2e` |
| Base de la migración | `vocero_075_migracion` | `vocero_079_migracion` |
| Puerto de la app | 3260 | **3290** |
| Ayudantes | `scratch/*-075.sh` | `scratch/*-079.sh` (Q01) |

**Por qué un entorno propio y no el de la 075** (como hacen la 077 y la 078).
Lo único que ata los guiones a una base es una expresión de `guardias`
(`scripts/lib/profesionales-e2e.mjs`), que hoy exige que `DATABASE_URL`
termine en `/vocero_075_e2e`; la T01 la abre a `/vocero_<NNN>_e2e` sin quitar
las otras guardas (base local, mocks encendidos, una sola organización).
Todo lo demás ya es por variable: la dirección de la app sale de
`APP_BASE_URL` y el archivo de entorno deriva del puerto las direcciones de
los mocks. Con base y puerto propios, la 079 puede correr mientras otra spec
usa el entorno de la 075, y los tipos `079 …` de § 3 no quedan en la base de
las demás (la 080 cuenta con eso). La 077 y la 078 siguen usando el de la
075: la expresión nueva también acepta su base.

Lo que **no** cambia y hay que recordar al escribir un guion:

- Una instancia = una organización, y la primera cuenta que se registra la
  crea. Los guiones que usan `prepararBase()` de la biblioteca (los
  `e2e-profesionales*`, los de la 078 y los de la 079) entran todos con la
  misma cuenta (`PROPIETARIO`: inicia sesión y, si no existe, se registra),
  así que **pueden compartir base**; es lo que hacen las Q04–Q07. Un guion de
  otra familia (`e2e-calendario`) registra su propia cuenta: necesita una
  base **recién migrada y sin organización** para él solo (por eso
  `vocero_079_r_calendario`). La regresión da además una base nueva a cada
  guion para que sus `FAIL` no dependan del guion anterior.
- La organización de control se inserta por SQL con el prefijo `org_otra_`,
  que `guardias` no cuenta.
- No existe una conversación de prueba «a mano»: `is_test` solo lo ponen las
  corridas del Laboratorio. La cita de prueba de `RG4` se inserta por SQL.
- El estado de los mocks (lo que «envió» WhatsApp) vive en la memoria de la
  app: reiniciarla lo borra. Ninguna comprobación de la 079 lo lee.

Un cambio de texto en pantalla obliga a cambiar la tabla de aquí y la de
[plan § 7](plan.md#7-pantallas).

## 2. Bibliotecas

- **`scripts/lib/profesionales-e2e.mjs`** (de la 075), sin copiar nada: `ok`,
  `omitir`, `until`, `resumen`, `secciones`, `guardias`, `sql`, `navegador`,
  `nuevaSesion`, `sesionDelPropietario`, `api`, `cerebro`, `pacienteNuevo`,
  `asumir`, `cuentaDeEquipo`, `conReintento`, `BASE`, `DATOS`, `C`,
  `CORRIDA`, `prepararBase`, `prepararCatalogo`, `prepararHorarios`,
  `encenderModo`, `limpiarEstado`. `guardias` acepta la base de la 079 desde
  la T01.
- **`scripts/lib/profesionales-fechas.mjs`**: `semana()` (`LUN`…`SAB`: la
  semana que empieza el próximo lunes) y `utcDe(dia, "HH:mm")`. Este archivo
  ya exporta un `horaDe(iso)` (la hora local de un instante): por eso el
  ayudante nuevo de abajo se llama `horaEn`, no `horaDe`.
- **`scripts/lib/tipos-de-cita-e2e.mjs`** (nueva, T04), que exporta:

  | Nombre | Qué hace |
  |---|---|
  | `DATOS_079` | Los tres tipos de § 3. |
  | `C79` | `{ srv: { resina, porcelana, limpieza } }`: los ids que deja `prepararCatalogo079()`. |
  | `prepararCatalogo079()` | Idempotente: busca cada tipo por nombre en `GET /api/agenda/servicios?todos=1`; lo crea si falta; con `PATCH` lo deja con los valores de § 3 (y `activo: true`). Los campos que la fase aún no tiene se mandan igual: los esquemas de `validacion.ts` no usan `.strict()` (comprobado el 29 de diciembre de 2026), así que Zod descarta las llaves que todavía no conoce. |
  | `limpiarEstado079()` | `limpiarEstado()` de la 075; después, **solo** en `C.organizationId`: `DELETE FROM profesional_servicio_excluido`; `UPDATE profesional_especialidad pe SET orden = p.orden, peso = 1 FROM profesional p WHERE …`; `encenderModo()` (deja la regla en `orden`); `PUT /api/calendar/settings` con `slotMinutes: 30`; `prepararCatalogo079()`. Antes de la T03 las tablas no existen: comprueba `to_regclass('profesional_servicio_excluido')` y sáltalo. |
  | `pacienteExtra(n)` | Como `pacienteNuevo(n)` pero con teléfono `57301${CORRIDA}${n}` y `waMessageId` `wamid.e2e.079.<teléfono>`: diez pacientes más por corrida. |
  | `horasDe(q)` | `GET /api/calendar/availability?<q>` como propietario → `{ status, slots, opciones, preferido, motivoVacio }`. |
  | `horaEn(slots, dia, hhmm)` | El elemento de `slots` cuyo `startUtc` es `utcDe(dia, hhmm)`, o `null`. |
  | `agendar(paciente, startUtc, extra)` | `POST /api/bookings` con `kind: "session"`, el contacto y la conversación. |
  | `filaDeCita(id)` | `SELECT profesional_id, sala_id, servicio_id, duration_minutes FROM booking`. |

## 3. Datos

Los de la 075 ([e2e.md § 3](../075-agenda-por-profesional/e2e.md#3-datos-la-clínica-de-prueba)):
Dra. Ruiz (orden 1; Odontología general y Diseño de sonrisa; L–V 08–12 y
14–18, Poblado), Dr. Gómez (orden 2; Endodoncia y Diseño de sonrisa; L, X, V
08–13, Poblado; M y J en Laureles), Dra. Pérez (orden 3; Ortodoncia; S 08–12,
Poblado). Consultorio 1 y 2 en Poblado; L1 en Laureles. Paso de 30 min,
limpieza 10 min, agenda a 14 días. Los nombres son de mentira.

**El lunes (`LUN`) de 08:00 a 12:00 los dos, Ruiz y Gómez, atienden en
Poblado**, y los dos tienen Diseño de sonrisa: es donde se prueba quién va
primero.

Lo que añade la 079 (`DATOS_079`):

| Clave | Nombre | Min | Especialidad | Precio (centavos) | Sesiones | Consultorios | Oculto | Lo agenda el agente | Orden |
|---|---|---|---|---|---|---|---|---|---|
| `resina` | 079 Sonrisa en resina | 60 | Diseño de sonrisa | 180000000 | 2 | cualquiera | no | sí | 20 |
| `porcelana` | 079 Sonrisa en porcelana | 90 | Diseño de sonrisa | 450000000 | 3 | solo Consultorio 2 | **sí** | no | 21 |
| `limpieza` | 079 Limpieza | 30 | — | — | — | cualquiera | no | sí | 22 |

Lo que una sección crea además lleva `CORRIDA` en el nombre
(`079 Temporal 123456`) y se **desactiva** en un `finally`.

Organización de control (RG2): la sección `exclusiones` inserta por SQL, con
`ON CONFLICT DO NOTHING`, la organización `org_otra_079` (el prefijo
`org_otra_` es el que `guardias` no cuenta), con una especialidad
`esp_otra_079` y un servicio `srv_otra_079`. La inserta justo antes de las
filas `RG2` y **la borra al terminar la sección**: una instancia es de un solo
negocio, y el cerebro toma la única organización que encuentra y la recuerda
(`src/server/bot/auth.ts`). Si se quedara, todo `/api/bot/*` respondería 404.

## 4. Guiones

### 4.1 `scripts/e2e-tipos-de-cita.mjs`

API y cerebro. Empieza con `guardias({ profesionales: true })`,
`prepararBase()`, `prepararCatalogo()`, `prepararHorarios()`, `encenderModo()`
y `prepararCatalogo079()`. Cada sección empieza con `limpiarEstado079()`.
Secciones (`SECCIONES=`): `grupos`, `exclusiones`, `detalles`, `salas`,
`oculto`, `orden`, `anterior`, `reparto`.

En las tablas, `horas(X)` es `horasDe("from=LUN&to=LUN&servicioId=X&contactId=…")`
de un paciente nuevo de esa sección, salvo que se diga otro día; «a las 09:00»
es `horaEn(slots, LUN, "09:00")`.

#### `grupos` (fase 1)

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `ES2 crear una especialidad responde 201` | `POST /api/agenda/especialidades` con `079 Esp <CORRIDA>` | 201 y trae `especialidad.id` |
| `ES2 renombrarla responde 200` | `PATCH …/{id}` con `079 Esp <CORRIDA> b` | 200 |
| `ES2 borrar una especialidad con tipos responde 409 en_uso` | `DELETE …/{C.esp.sonrisa}` | `409 en_uso` `// [ya pasa]` |
| `ES2 borrar la vacía responde 200` | `DELETE` de la creada | 200 `// [ya pasa]` |
| `ES3 los tipos sin especialidad salen en sinEspecialidad` | `GET /api/agenda/servicios` | `sinEspecialidad` incluye `limpieza` y `C.srv.valoracion`; no incluye `resina` |
| `ES3 un tipo sin especialidad se ofrece con cualquier doctor` | `horasDe` de `limpieza` el `SAB` | hay horas y todas son de Pérez `// [ya pasa]` |
| `ES4 un tipo nuevo lo atienden los doctores de su especialidad` | `POST /api/agenda/servicios` `079 Temporal <CORRIDA>`, 60 min, Diseño de sonrisa; `horas` de ese tipo | a las 09:00 hay hora y es de Ruiz. `finally`: `PATCH activo: false` |
| `ES7 cada tipo dice quién lo atiende, en orden` | `opciones.servicios` de cualquier `horasDe` | `resina` → `[ruiz, gomez]`; `C.srv.ortodoncia` → `[perez]`; `limpieza` → `[ruiz, gomez, perez]` |
| `ES7 cada tipo trae su especialidad` | lo mismo | `resina.especialidad.id === C.esp.sonrisa`; `limpieza.especialidad === null` |

#### `exclusiones` (fase 2)

Pacientes: `A = pacienteNuevo(0)`, `B = pacienteNuevo(1)`.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `ES5 antes de excluir se ofrece a Ruiz` | `horas(resina)` de A | a las 09:00, Ruiz |
| (preparación, sin etiqueta) | `agendar(A, LUN 10:00, { servicioId: resina, profesionalId: ruiz })`; si no responde 201, el guion lanza | — |
| `ES5 excluir un tipo responde 200 y se lee de vuelta` | `PATCH /api/agenda/profesionales/{ruiz}` `{ serviciosExcluidos: [resina] }` | 200; `profesional.serviciosExcluidos` es `[resina]` |
| `ES5 el doctor excluido deja de ofrecerse` | `horas(resina)` de B | hay horas; ninguna de Ruiz; a las 09:00, Gómez |
| `ES5 pedirlo a él responde profesional_no_apto` | `horasDe` con `profesionalId=ruiz` | `slots` vacío y `motivoVacio === "profesional_no_apto"` |
| `ES5 reservar con él ese tipo responde 422` | `agendar(B, LUN 09:00, { servicioId: resina, profesionalId: ruiz })` | `422 invalid_body` |
| `ES5 sus otros tipos siguen igual` | `horas(C.srv.sonrisa)` de B | a las 09:00, Ruiz |
| `ES5 el cerebro tampoco lo ofrece con ese doctor` | `cerebro("/api/bot/availability?conversationId=<B>&servicioId=<resina>&agendaId=<ruiz>")` | `slots` vacío y `query.motivoVacio === "profesional_no_apto"` |
| `ES5 una cita ya agendada se conserva` | `filaDeCita` de la cita de A | sigue con Ruiz; `status` `agendada` |
| `ES6 el horario dice qué atiende el doctor` | `GET /api/agenda/profesionales/{ruiz}/franjas` | `servicioIdsAtendidos` incluye `C.srv.sonrisa` y no incluye `resina` |
| `ES6 una franja con un tipo que no atiende responde 422` | `PUT …/{ruiz}/franjas` con una franja `mon 08:00–12:00` y `servicioIds: [resina]` | `422 franjas_invalidas` |
| `TC5 duplicar copia las exclusiones` | `POST /api/agenda/servicios` `079 Copia <CORRIDA>`, 60 min, Diseño de sonrisa, `copiarExclusionesDe: resina`; `GET /api/agenda/profesionales` | 201; Ruiz tiene el id nuevo en `serviciosExcluidos`. `finally`: desactívalo |
| `ES8 un tipo que todos excluyeron sale en sinProfesional` | excluye `resina` también en Gómez; `GET /api/agenda/servicios` y `horas(resina)` | `sinProfesional` incluye `resina`; `slots` vacío |
| `ES5 volver a incluirlo lo devuelve` | `PATCH` de los dos con `serviciosExcluidos: []`; `horas(resina)` de B | a las 09:00, Ruiz |
| `ES5 un tipo sin especialidad también se puede excluir` | `PATCH` Ruiz `{ serviciosExcluidos: [limpieza] }`; `horas(limpieza)` de B | a las 09:00, Gómez |
| `RG2 excluir un tipo de otra organización responde 422` | `PATCH` Ruiz `{ serviciosExcluidos: ["srv_otra_079"] }` | `422 servicio_invalido` |
| `RG2 la especialidad de otra organización responde 404 al guardar su orden` | `PUT /api/agenda/especialidades/esp_otra_079/orden` con Ruiz | `404 not_found` (desde la fase 4; antes, `omitir`) |

#### `detalles` (fase 3)

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `TC1 el precio se guarda en centavos` | `PATCH …/servicios/{resina}` `{ precioCentavos: 195000000 }`; `GET` | 200; `precioCentavos === 195000000` |
| `TC1 un precio de 25 millones cabe` | `PATCH` `{ precioCentavos: 2500000000 }` | 200 y se lee igual |
| `TC1 un precio negativo responde 422` | `PATCH` `{ precioCentavos: -1 }` | `422 invalid_body` |
| `TC1 quitar el precio lo deja en null` | `PATCH` `{ precioCentavos: null }` | `precioCentavos === null` |
| `TC2 las sesiones se guardan` | `PATCH` `{ sesiones: 3 }` | `sesiones === 3` |
| `TC2 cero sesiones responde 422` | `PATCH` `{ sesiones: 0 }` | `422 invalid_body` |
| `TC1 recepción recibe precio, sesiones y moneda` | `horasDe` → `opciones` | `moneda` es un texto de 3 letras; la entrada de `porcelana` trae `precioCentavos: 450000000` y `sesiones: 3` |
| `AN4 agendar un tipo de varias sesiones crea una sola cita` | cuenta por SQL las citas del contacto; `agendar(A, LUN 09:00, { servicioId: resina })` (con `sesiones: 3`); cuenta otra vez | 201; después = antes + 1 |
| `TC6 con paso de 20 un tipo de 90 minutos ofrece horas de 90` | `PUT /api/calendar/settings` `{ slotMinutes: 20 }`; `horas(porcelana)` | hay horas; en todas `endUtc − startUtc` son 90 min y el minuto de inicio es 00, 20 o 40. `finally`: `slotMinutes: 30` `// [ya pasa]` |
| `TC6 la cita queda de 90 minutos` | `agendar(B, <primera hora>, { servicioId: porcelana })`; `filaDeCita` | 201; `duration_minutes === 90` `// [ya pasa]` |

#### `salas` (fase 3)

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `TC3 un consultorio que no existe responde 422` | `PATCH …/{resina}` `{ salaIds: ["sala_no_existe"] }` | `422 sala_invalida` |
| `TC3 la lista vacía se guarda como cualquiera` | `PATCH …/{resina}` `{ salaIds: [] }` | 200; `salaIds === null` |
| `TC3 sin consultorios activos en su lista sale en sinSala` | `PATCH /api/agenda/salas/{c2}` `{ activa: false, confirmarConCitas: true }`; `GET /api/agenda/servicios` | `sinSala` incluye `porcelana`. `finally`: `activa: true` |
| `TC3 la cita queda en un consultorio de la lista` | `agendar(A, LUN 09:00, { servicioId: porcelana })`; `filaDeCita` | 201; `sala_id === C.salas.c2` (sin lista habría sido el Consultorio 1) |
| `TC3 con el consultorio de la lista ocupado esa hora no se ofrece` | `horas(porcelana)` de B | ninguna hora empieza entre las 08:00 y las 10:30 del `LUN` (el Consultorio 2 está ocupado hasta las 10:40 con su limpieza; el 1 está libre) |
| `TC3 otro tipo sin lista sí se ofrece a esa hora` | `horas(resina)` de B | a las 09:00 hay hora |

#### `oculto` (fase 3)

Paciente `A` con conversación (para el cerebro).

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `AN2 el contexto no lista el tipo oculto` | `cerebro("/api/bot/context?conversationId=<A>")` | los ids de `booking.servicios` incluyen `resina` y no `porcelana` |
| `AN1 cada servicio del contexto tiene solo las llaves del contrato` | lo mismo | toda llave de cada elemento está en `id, name, description, durationMinutes, bookable, default, especialidad` |
| `AN1 el contexto no nombra precios ni sesiones` | `JSON.stringify` de la respuesta | no contiene `precio`, `sesiones`, `salaIds`, `180000000` ni `450000000` |
| `AN2 pedir horas del tipo oculto responde servicio_invalido` | `cerebro("/api/bot/availability?conversationId=<A>&servicioId=<porcelana>")` | `slots` vacío; `query.motivoVacio === "servicio_invalido"` |
| `TC4 ocultar fuerza que lo agende el personal` | `PATCH …/{resina}` `{ ocultoAlAgente: true }` | 200; `agendablePorAgente === false`. `finally`: `{ ocultoAlAgente: false, agendablePorAgente: true }` |
| `AN2 el agente no reserva un tipo que se ocultó después de ofrecerlo` | pide horas de `resina` por el cerebro (hay); oculta `resina`; `cerebro("/api/bot/bookings", POST { conversationId, startUtc })` | `422`; por SQL, el contacto no tiene cita nueva. `finally`: `PATCH …/{resina}` `{ ocultoAlAgente: false, agendablePorAgente: true }` |
| `TC4 el tipo por defecto no se puede ocultar` | `PATCH …/{C.srv.valoracion}` `{ ocultoAlAgente: true }` | `409 oculto_predeterminado` |
| `TC4 un tipo oculto no puede ser el de por defecto` | `PATCH …/{porcelana}` `{ predeterminado: true }` | `409 oculto_predeterminado` |
| `TC4 mostrar al agente un tipo oculto exige quitarle lo oculto` | `PATCH …/{porcelana}` `{ agendablePorAgente: true }` | `409 oculto_al_agente` |
| `TC4 recepción lo ve y lo agenda` | `horas(porcelana)` de A y `agendar` la primera | `opciones.servicios` incluye `porcelana`; 201 |
| `RG6 agendaPreferida conserva sus llaves` | `cerebro` availability de `resina` | `query.agendaPreferida` es `null` o sus llaves son `id, name, motivo` |

#### `orden` (fase 4)

Cuentas: `supervisor079@prueba.test` (`supervisor`) y
`operador079@prueba.test` (`member`), con `cuentaDeEquipo`.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `PF3 con el orden inicial se ofrece al primero` | `horas(resina)` | a las 09:00, Ruiz, `motivo === "orden"` `// [ya pasa]` |
| `PF3 guardar el orden responde 200 y numera desde 1` | `PUT /api/agenda/especialidades/{sonrisa}/orden` `{ profesionales: [{ profesionalId: gomez }, { profesionalId: ruiz }] }` | 200; `profesionales` es Gómez `orden 1`, Ruiz `orden 2` |
| `PF3 ahora se ofrece al nuevo primero de esa especialidad` | `horas(resina)` | a las 09:00, Gómez, `motivo === "orden"` |
| `PF3 los tipos sin especialidad siguen el orden general` | `horas(limpieza)` | a las 09:00, Ruiz |
| `ES7 la lista de quién atiende sigue el orden nuevo` | `opciones.servicios` | `resina.profesionalIds` es `[gomez, ruiz]` |
| `PF3 una lista incompleta responde 409` | `PUT …/orden` solo con Gómez | `409 lista_desactualizada` |
| `PF3 editar las especialidades de un doctor conserva su lugar` | `PATCH` Ruiz `{ especialidadIds: [general, sonrisa] }`; `GET /api/agenda/profesionales` | en Diseño de sonrisa, Gómez `orden 1` y Ruiz `orden 2` |
| `PF3 un doctor nuevo en la especialidad entra al final` | `PATCH` Pérez `{ especialidadIds: [ortodoncia, sonrisa] }`; `GET` | Pérez, en Diseño de sonrisa, `orden 3` y `peso 1`. `finally`: `[ortodoncia]` |
| `RG7 un operador no puede guardar el orden` | el mismo `PUT` con la sesión del operador | `403 forbidden` |
| `RG7 un supervisor sí puede` | con la del supervisor | 200 |
| `RG7 un operador no puede excluir tipos` | `PATCH` de un doctor con la del operador | `403 forbidden` `// [ya pasa]` |
| `PF7 la regla admite azar y reparto` | `PUT /api/calendar/settings` `{ reglaProfesional: "azar" }`, luego `"reparto"`; `GET` | 200 las dos; `GET` dice `reparto`. `finally`: `orden` |
| `PF7 una regla desconocida responde 422` | `{ reglaProfesional: "loteria" }` | `422 invalid_body` `// [ya pasa]` |
| `RG7 un supervisor no cambia la regla` | el `PUT` con la del supervisor | `403` `// [ya pasa]` |

#### `anterior` (fase 4)

Pacientes `A`…`D` (`pacienteNuevo(0…3)`). `horasMIE(X, p)` es
`horasDe("from=MIE&to=MIE&servicioId=X&contactId=<p>")`.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `PF2 sin historia no hay doctor anterior` | `horasMIE(resina, A)` | `preferido === null` `// [ya pasa]` |
| `PF2 una cita agendada hace de doctor anterior` | `agendar(A, LUN 10:00, { servicioId: resina, profesionalId: gomez })`; `horasMIE(resina, A)` | `preferido` es Gómez, `motivo: "habitual"`, `origen: "ultima_cita"`; todas las horas son de Gómez |
| `PF2 el cerebro recibe motivo habitual` | `cerebro` availability de `resina` para A | `query.agendaPreferida.id === gomez` y `motivo === "habitual"` |
| `PF2 agendaHabitual del contexto sigue vacío` | `cerebro` context de A | `booking.agendaHabitual === null` |
| `PF1 el doctor pedido gana al anterior` | `horasDe` de A con `profesionalId=ruiz` | `preferido` es Ruiz, `motivo: "pedido"`, `origen: null` |
| `PF2 una cita cancelada deja de contar` | `PATCH /api/bookings/{id}` `{ action: "cancel" }`; `horasMIE(resina, A)` | `preferido === null` |
| `RG4 una cita de prueba no cuenta` | inserta por SQL una cita `is_test = true`, `agendada`, con Gómez, del contacto B (columnas: `id` = `bk_079_<CORRIDA>`, `organization_id`, `kind` = `'session'`, `status` = `'agendada'`, `contact_id`, `scheduled_at` = `LUN` 16:00, `duration_minutes` = 60, `profesional_id`, `servicio_id` = resina, `is_test` = `true`; las demás tienen valor por defecto o admiten nulo. Gómez no atiende el lunes por la tarde: esa fila no le quita ninguna hora a otra sección); `horasMIE(resina, B)` | `preferido === null` |
| `PF2 el habitual guardado gana a una cita más reciente` | por SQL, `contact.profesional_habitual_id = ruiz` en C; `agendar(C, LUN 11:00, { servicioId: resina, profesionalId: gomez })`; `horasMIE(resina, C)` | `preferido` es Ruiz, `origen: "asistio"` |
| `PF2 un anterior que no atiende ese tipo no cuenta` | por SQL, habitual de D = Pérez; `horasMIE(resina, D)` | `preferido === null` |
| `PF2 con un habitual que no atiende el tipo vale la última cita` | `agendar(D, LUN 09:00, { servicioId: resina, profesionalId: gomez })`; `horasMIE(resina, D)` | `preferido` es Gómez, `origen: "ultima_cita"` |

#### `reparto` (fase 4)

Pacientes `P0`…`P2` (`pacienteExtra(0…2)`). En un `finally`: regla `orden` y
`limpiarEstado079()`.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `PF5 guardar pesos responde 200` | regla `reparto`; `PUT …/{sonrisa}/orden` con Ruiz `peso 100` y Gómez `peso 0` | 200; se leen 100 y 0 |
| `PF5 con pesos 100 y 0 todas las personas ven al de 100` | `horas(resina)` de P0, P1 y P2 | a las 09:00, las tres ven a Ruiz con `motivo === "reparto"` |
| `PF5 al de peso 0 se le ofrece cuando nadie más puede` | `horas(resina)` de P0 | a las 12:00 (Ruiz no atiende) hay hora y es de Gómez |
| `PF5 al cambiar los pesos cambia a quién ven` | `PUT` con Ruiz `peso 0` y Gómez `peso 100`; `horas(resina)` de las tres | a las 09:00, las tres ven a Gómez |
| `PF5 todos los pesos en 0 responde 422` | `PUT` con los dos en 0 | `422 invalid_body` |
| `PF4 la misma persona ve lo mismo al preguntar dos veces` | regla `azar`; `horas(resina)` de P0 dos veces | las dos listas de (`startUtc`, `profesional.id`) son iguales y no están vacías |
| `PF4 el motivo es azar` | lo mismo | a las 09:00, `motivo === "azar"` |
| `PF4 el cerebro ofrece al mismo doctor que recepción` | `cerebro` availability de `resina` con `date=LUN` para P0; se toma **la primera hora que devuelve** (el cerebro recibe una muestra repartida de las horas, no todas: no cuentes con que traiga las 09:00) | su `agenda.id` es el `profesional.id` de la hora con el mismo `startUtc` en la lista que vio recepción |
| `AN5 la cita del agente queda con el doctor ofrecido` | `cerebro("/api/bot/bookings", POST { conversationId: P0, startUtc: <esa hora> })`; `filaDeCita` | 201; `profesional_id` es el ofrecido |
| `AN5 la cita de recepción queda con el doctor de la hora` | `horas(resina)` de P1; `agendar(P1, <una hora>, { servicioId: resina, profesionalId: <el de la hora> })`; `filaDeCita` | 201; `profesional_id` es el de la hora |
| `PF4 sin persona se usa el orden` | `horasDe("from=LUN&to=LUN&servicioId=<resina>")` sin `contactId` | a las 09:00, Ruiz, `motivo === "orden"` |

### 4.2 `scripts/e2e-tipos-de-cita-pantallas.mjs`

Playwright, con la sesión del propietario. Copia `visitar(page, ruta)` y
`abrirDialogoAgendar(page, contactId)` de
`scripts/e2e-profesionales-pantallas.mjs` (son funciones locales de ese
guion; `visitar` usa `conReintento`, `until` y `BASE`, que sí exporta la
biblioteca). Misma preparación que § 4.1; cada sección empieza con
`limpiarEstado079()`.
Secciones: `tipos`, `ficha`, `horario`, `agendar`, `preferencia`.

`grupo(id)` es `[data-testid="grupo-especialidad"][data-especialidad="<id>"]`;
`bloque(id)` es `[data-testid="orden-especialidad"][data-especialidad="<id>"]`.
Los textos llevan las palabras de la clínica de prueba (Doctor, Consultorio,
Tipo de cita).

#### `tipos` (fases 1 y 3)

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `ES1 hay un grupo por especialidad con sus tipos` | `/settings/servicios` | `grupo(sonrisa)` contiene «Diseño de sonrisa» y «079 Sonrisa en resina»; `grupo(ortodoncia)` contiene «Ortodoncia» |
| `ES1 el grupo dice quién lo atiende` | — | `grupo(sonrisa)` contiene «Lo atienden: Dra. Ruiz, Dr. Gómez» |
| `ES3 los tipos sin especialidad van al final con su aviso` | — | `grupo("sin")` es el último grupo, contiene «Valoración» y «Lo puede atender cualquier doctor. Asígnale una especialidad.» |
| `ES2 se crea una especialidad desde la pantalla` | «Agregar especialidad», nombre `079 Pantalla <CORRIDA>`, «Agregar» | aparece un grupo con ese nombre y «Nadie activo tiene esta especialidad.» |
| `ES2 se renombra desde la pantalla` | «Renombrar» en ese grupo → `079 Pantalla <CORRIDA> b` | el grupo muestra el nombre nuevo |
| `ES2 borrar una con tipos avisa` | «Borrar» en `grupo(sonrisa)` y confirmar | se ve «Tiene tipos de cita o doctores: muévelos o quítalos antes.»; el grupo sigue |
| `ES2 se borra la vacía` | «Borrar» en el grupo creado y confirmar | el grupo desaparece |
| `TC1 el precio se escribe y se ve en la fila` (fase 3) | «Editar» en la resina; «Precio» = `1.950.000`; «Guardar» | la fila coincide con `/1[.,]950[.,]000/`; por SQL, `precio_centavos = 195000000` |
| `TC1 un precio que no es un número no se envía` | «Precio» = `abc`; «Guardar» | se ve «Escribe un precio o déjalo vacío.»; ningún `PATCH` sale (se escucha con `page.on("request")`) |
| `TC2 las sesiones se ven en la fila` | — | la fila de la resina contiene «2 sesiones» (con 1 diría «1 sesión»: lo prueba `079 TC2 una sesión se dice en singular`) |
| `TC3 se eligen los consultorios y la fila los nombra` | «Editar» en la resina; «Dónde se hace» = «Solo en algunos…»; marca «Consultorio 2 · Poblado»; «Guardar» | la fila contiene «Consultorio 2»; por SQL, `sala_ids = ["<c2>"]` |
| `TC4 ocultar al agente apaga y bloquea que lo agende` | «Editar» en la resina; enciende «Ocultar al agente» | «El agente puede agendarlo» queda apagado y deshabilitado |
| `TC4 la fila dice que está oculto` | «Guardar» | la fila contiene «Oculto al agente» |
| `TC4 el de por defecto no se puede ocultar` | «Editar» en «Valoración» | «Ocultar al agente» está deshabilitado y se ve «El que se agenda por defecto no se puede ocultar.» |
| `TC5 duplicar abre el formulario con la copia` | «Duplicar» en la resina (se abre el diálogo «Duplicar {nombre}») | el campo del nombre vale «079 Sonrisa en resina (copia)» y la duración 60 |
| `TC5 la copia queda en la misma especialidad` | nombre `079 Dup <CORRIDA>`; «Agregar» | la fila nueva está en `grupo(sonrisa)`. `finally`: desactívala por API |
| `ES8 un tipo que nadie atiende lo avisa` (fase 2) | por API, Ruiz y Gómez excluyen la resina; recarga | la fila contiene «Nadie activo lo atiende: no se ofrecerá.» |

#### `ficha` (fases 1 y 2)

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `ES4 la ficha lista los tipos de cada especialidad marcada` | `/settings/profesionales`, «Editar» en la Dra. Ruiz | se ve la casilla «Diseño de sonrisa: 079 Sonrisa en resina», marcada (fase 1: el texto «Atiende: … 079 Sonrisa en resina …») |
| `ES4 al marcar otra especialidad aparecen sus tipos` | marca la especialidad «Ortodoncia» | aparece la casilla «Ortodoncia: Ortodoncia» (fase 1: el texto «Atiende: Ortodoncia»); al desmarcar la especialidad, desaparece |

Las dos filas `ES4` se escriben en la T11b con la forma de la fase 1 (texto)
y **se reescriben en la T17b** con la de la fase 2 (casillas): la T16
sustituye el texto por las casillas, así que la forma de la fase 1 deja de
existir. La etiqueta no cambia.

| `ES5 desmarcar un tipo y guardar lo excluye` | desmarca «Diseño de sonrisa: 079 Sonrisa en resina»; «Guardar» | por SQL, hay fila en `profesional_servicio_excluido` de Ruiz y la resina |
| `ES5 al volver a abrir sigue desmarcado` | «Editar» otra vez | la casilla está desmarcada |
| `ES5 los tipos sin especialidad también tienen casilla` | — | se ve «Sin especialidad: 079 Limpieza», marcada |

#### `horario` (fase 1; con exclusión, fase 2)

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `ES6 Solo algunos lista solo lo que el doctor atiende` | `/settings/profesionales/<ruiz>`; en la primera franja, «Atiende» = «Solo algunos…» | se ven «Diseño de sonrisa» y «079 Limpieza»; **no** se ve «Ortodoncia» ni «Endodoncia» |
| `ES6 un tipo excluido deja de salir en el horario` (fase 2) | por API, Ruiz excluye la resina; recarga y repite | no se ve «079 Sonrisa en resina» |

#### `agendar` (fases 1, 3 y 4)

Pacientes `A = pacienteNuevo(0)`, `B = pacienteNuevo(1)`.

`agendar-servicio` y `agendar-profesional` son los **`id`** de los dos
`<select>` del diálogo (`#agendar-servicio`, `#agendar-profesional`), no
`data-testid`. El tipo se elige **por valor** (`selectOption(<id del tipo>)`):
el texto de cada opción es «{nombre} · {n} min», no el nombre a secas. El
doctor, también por valor (su id); la primera opción, «El que toque», vale
`""`. `agendar-detalle` y `agendar-motivo` sí son `data-testid` (nuevos).

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `ES7 el selector de doctor lista solo a quien hace ese tipo` | `abrirDialogoAgendar(page, A.contactId)`; `agendar-servicio` = `C.srv.ortodoncia` | las opciones de `agendar-profesional`, sin la primera, son solo «Dra. Pérez» |
| `ES7 al cambiar de tipo vuelve a El que toque si el doctor no lo hace` | `agendar-servicio` = resina; `agendar-profesional` = Gómez; `agendar-servicio` = `C.srv.ortodoncia` | `agendar-profesional` vale `""` |
| `TC1 al agendar se ve el precio y las sesiones` (fase 3) | `agendar-servicio` = resina | `agendar-detalle` coincide con `/Precio: .*1[.,]800[.,]000.* · 2 sesiones/` |
| `TC1 un tipo sin precio no muestra la línea` | `agendar-servicio` = «079 Limpieza» | `agendar-detalle` no existe |
| `PF6 al elegir una hora se dice por qué ese doctor` (fase 4) | resina; elige la primera hora del `LUN` | `agendar-motivo` dice «Se ofrece a Dra. Ruiz porque va primero en el orden.» |
| `PF6 con un doctor elegido dice que lo elegiste` | `agendar-profesional` = «Dr. Gómez»; elige una hora | «Se ofrece a Dr. Gómez porque lo elegiste.» |
| `PF2 la línea nombra la última cita` | por API, `agendar(B, LUN 10:00, { servicioId: resina, profesionalId: gomez })`; `abrirDialogoAgendar(B)`; resina | se ve «Se ofrece primero a Dr. Gómez, con quien tuvo su última cita.» |

#### `preferencia` (fase 4)

En un `finally`: regla `orden` por API y `limpiarEstado079()`.

| Etiqueta | Cómo | Esperado |
|---|---|---|
| `PF3 hay una lista por especialidad con sus doctores en orden` | `/settings/profesionales` | en `bloque(sonrisa)`, los `li` empiezan por «Dra. Ruiz» y «Dr. Gómez», en ese orden |
| `PF7 la sección dice la regla vigente` | — | se ve «Regla: Seguir el orden de la lista.» |
| `PF3 con un solo doctor no hay botones` | — | `bloque(ortodoncia)` contiene «Solo Dra. Pérez la atiende.» y ningún botón «Subir…» |
| `PF5 los pesos no se ven con la regla del orden` | — | no hay ningún campo «Peso de …» |
| `PF3 bajar al primero y guardar cambia el orden` | «Bajar a Dra. Ruiz en Diseño de sonrisa»; «Guardar orden» (espera el `PUT` 200); recarga | los `li` empiezan por «Dr. Gómez» y «Dra. Ruiz»; por SQL, `orden` 1 y 2 |
| `PF7 el selector tiene las cuatro reglas` | `/settings/calendar` (Ajustes → Agenda; `/settings/agenda` no existe), selector «Cuando varios pueden atender» (`#regla-profesional`) | sus opciones son «Seguir el orden de la lista», «Quien tenga menos citas ese día», «Repartir al azar», «Repartir por porcentaje» |
| `PF7 elegir el reparto se guarda` | elige «Repartir por porcentaje» (espera el `PUT` 200) | por SQL, `regla_profesional = 'reparto'` |
| `PF5 con el reparto aparecen los pesos y su porcentaje` | `/settings/profesionales`; «Peso de Dr. Gómez en Diseño de sonrisa» = 70; «Peso de Dra. Ruiz en Diseño de sonrisa» = 30 | `bloque(sonrisa)` contiene «≈ 70 %» y «≈ 30 %» |
| `PF5 guardar los pesos los deja en la base` | «Guardar orden» (espera el `PUT` 200) | por SQL, `peso` 70 y 30 |
| `PF7 a 390 px la sección no se sale` | `setViewportSize({ width: 390, height: 800 })` | `document.documentElement.scrollWidth <= 390` |

### 4.3 `scripts/e2e-tipos-de-cita-migracion.mjs`

Copia la forma de `scripts/e2e-profesionales-migracion.mjs`: base **vacía**
cuyo nombre termina en `_migracion`, sin la app. Pasos:

1. Copia a una carpeta temporal las migraciones **anteriores** a la que tiene
   `tipos_de_cita_y_preferencia` en su `tag`, y migra con ellas.
2. Inserta los datos «de antes», todo en `org_m079`:
   - especialidades `esp_a`, `esp_b`;
   - doctores `prof_1` (`orden 5`; `esp_a`), `prof_2` (`orden 1`; `esp_a` y
     `esp_b`), `prof_3` (`orden 1`; `esp_b`), `prof_4` (`orden 0`; `esp_a`;
     **inactivo**);
   - tipos `srv_a` (`esp_a`, agendable por el agente, por defecto), `srv_b`
     (`esp_b`), `srv_libre` (sin especialidad);
   - `calendar_settings` con `regla_profesional = 'menos_citas'`;
   - y otra organización, `org_m079_b`, con un doctor `prof_x` y un tipo
     `srv_x`.
3. Guarda la lista **antes**: por cada tipo, los doctores activos aptos, en
   orden (`ORDER BY p.orden, p.id`):

   ```sql
   SELECT s.id AS servicio, array_agg(p.id ORDER BY p.orden, p.id) AS doctores
   FROM servicio s JOIN profesional p ON p.organization_id = s.organization_id AND p.activo
   WHERE s.organization_id = 'org_m079'
     AND (s.especialidad_id IS NULL OR EXISTS (
       SELECT 1 FROM profesional_especialidad pe
       WHERE pe.organization_id = p.organization_id AND pe.profesional_id = p.id AND pe.especialidad_id = s.especialidad_id))
   GROUP BY s.id ORDER BY s.id;
   ```

4. Migra con la carpeta entera.
5. Calcula la lista **después**, con las reglas nuevas: sin los excluidos y
   ordenando por el `orden` del enlace cuando el tipo tiene especialidad:

   ```sql
   SELECT s.id AS servicio,
          array_agg(p.id ORDER BY coalesce(pe.orden, p.orden), p.id) AS doctores
   FROM servicio s
   JOIN profesional p ON p.organization_id = s.organization_id AND p.activo
   LEFT JOIN profesional_especialidad pe
     ON pe.organization_id = p.organization_id AND pe.profesional_id = p.id AND pe.especialidad_id = s.especialidad_id
   WHERE s.organization_id = 'org_m079'
     AND (s.especialidad_id IS NULL OR pe.profesional_id IS NOT NULL)
     AND NOT EXISTS (
       SELECT 1 FROM profesional_servicio_excluido x
       WHERE x.organization_id = p.organization_id AND x.profesional_id = p.id AND x.servicio_id = s.id)
   GROUP BY s.id ORDER BY s.id;
   ```

| Etiqueta | Esperado |
|---|---|
| `RG1 la migración aplica sobre una base con datos de antes` | `migrate` no lanza |
| `RG1 cada tipo lo atienden los mismos doctores en el mismo orden` | la lista de después es igual a la de antes (`srv_a`: `prof_2, prof_1`; `srv_b`: `prof_2, prof_3`; `srv_libre`: `prof_2, prof_3, prof_1`) |
| `RG1 cada enlace queda con el orden de su doctor y peso 1` | `profesional_especialidad`: `prof_1` 5, `prof_2` 1 y 1, `prof_3` 1, `prof_4` 0; todos `peso = 1` |
| `RG1 no hay exclusiones` | `count(*) = 0` |
| `RG1 los tipos quedan sin precio, sin sesiones, sin lista y visibles` | las cuatro columnas en `NULL`, `NULL`, `NULL` y `false` |
| `AN3 ningún tipo cambió de especialidad` | `srv_a → esp_a`, `srv_b → esp_b`, `srv_libre → NULL` |
| `AN3 la regla sigue siendo la de antes` | `regla_profesional = 'menos_citas'` |
| `RG1 migrar otra vez no cambia nada` | segundo `migrate` sin error; mismas filas en `drizzle.__drizzle_migrations`; mismos `orden` |
| `TC4 la base rechaza un tipo oculto que el agente agenda` | `UPDATE servicio SET oculto_al_agente = true WHERE id = 'srv_b'` → error `23514` |
| `TC4 la base rechaza un tipo oculto por defecto` | `UPDATE … SET oculto_al_agente = true, agendable_por_agente = false WHERE id = 'srv_a'` → `23514` |
| `TC1 la base guarda un precio de 2.500.000.000 centavos` | `UPDATE … SET precio_centavos = 2500000000` → sin error y se lee igual |
| `TC2 la base rechaza 0 sesiones` | `UPDATE … SET sesiones = 0` → `23514` |
| `PF5 la base rechaza un peso de 101` | `UPDATE profesional_especialidad SET peso = 101` → `23514` |
| `RG2 la base rechaza excluir un tipo de otra organización` | `INSERT INTO profesional_servicio_excluido` (`org_m079`, `prof_1`, `srv_x`) → `23503` |

## 5. Regresión

`scratch/regresion-079.sh` (Q01) corre, una vez cada uno y cada uno sobre una
base **nueva**: `e2e-profesionales`, `e2e-profesionales-cerebro`,
`e2e-profesionales-cuenta`, `e2e-profesionales-pantallas`,
`e2e-profesionales-gestion` y, sobre la base que deja este último,
`e2e-profesionales-sin-bandera` dos veces (con la app en `PROFESIONALES=off`,
y con `MODO=interruptor`); los tres guiones de la 078, que se construyó antes
y cuyas funciones del motor (`elegirSala`, `quienesPueden`) esta spec vuelve
a tocar: `e2e-disponibilidad` y `e2e-disponibilidad-pantallas` (base nueva
cada uno) y `e2e-disponibilidad-sin-bandera` (base nueva, app en
`PROFESIONALES=off`); y `e2e-calendario` (la agenda clásica) en
`vocero_079_r_calendario`. Son **once** corridas. La **Q02** lo corre antes
de tocar el código y la **Q08** al final: los `FAIL` de las dos deben ser los
mismos.

La fila `M1 un doctor que no atiende el tipo lo dice` de
`e2e-profesionales-pantallas` elegía Endodoncia y luego a la Dra. Ruiz, que no
la hace: desde ES7 el selector ya no la ofrece. La afirmación no cambia; cambia
cómo se llega: el guion le quita `profesionalIds` a la respuesta de la
disponibilidad, que es el caso en que el aviso sigue haciendo falta.

El guion de la bandera apagada lee las rutas del disco, así que cubre la ruta
nueva sin tocarlo (RG3): una ruta bajo `/api/agenda/` sin la guarda de la
bandera pone su fila en rojo.

## 6. Lo que ningún guion comprueba

Va en [tasks.md § Lo que queda para el dueño](tasks.md#lo-que-queda-para-el-dueño).

# Tareas 075 — Agenda por profesional

[Spec](spec.md) · [Plan](plan.md) · [Modelo de datos](data-model.md) ·
[Contrato](contracts/agenda-profesionales.md) · [Guía rápida](quickstart.md) ·
[Encargo Nea](nea.md)

## Cómo leer esta lista

- **T·· = desarrollo.** **Q·· = verificación** (otra persona u otra sesión).
  **O·· = operación**: Coolify, Meta y la clínica; la hace el dueño o el
  agente `deploy-ops`.
- Cada `T` tiene una `Q` que la cubre. Quien hace una `T` nunca marca su `Q`.
- **[P]**: se puede hacer en paralelo con las demás [P] de la misma fase.
- **Entre corchetes**, la historia de la [spec](spec.md) a la que sirve
  (`[C1]`, `[M5]`…).
- **«Necesita»**: tareas que deben estar hechas (y su `Q` en verde) antes.
- **Tamaño**: un bloque de 2 a 4 horas. Si crece, se parte antes de seguir.
- **Numeración**: va en orden salvo la **T61** (fase 7) y la **T62**
  (fase 9), que se añadieron al revisar.
- **Ritual de cada `T`**: rama desde `075-agenda-por-profesional` → código y
  prueba unitaria → `pnpm typecheck && pnpm lint && pnpm test` → PR a
  `075-agenda-por-profesional` con: tarea, qué cambió, cómo se probó y la
  salida de la prueba.
- **Ritual de cada `Q`**: sesión limpia → seguir los pasos al pie de la letra
  → pegar la evidencia en el PR (comandos, salida con el código HTTP,
  capturas) → aprobar, o devolver con lo observado.

### Reglas que valen para todas las tareas

1. **No inventes firmas.** Los nombres de funciones, tipos, rutas y códigos de
   error están en [plan.md](plan.md), [data-model.md](data-model.md) y el
   [contrato](contracts/agenda-profesionales.md). Si una tarea dice «firma en
   plan § 5», cópiala de ahí.
2. **Toda consulta pasa por `scoped()`** (`src/lib/db/tenant.ts`), con
   `organizationId`.
3. **Las pruebas unitarias no usan Postgres.** Simulan módulos con `vi.mock`.
   Copia el patrón de `tests/unit/agenda-sede.test.ts` (servicio) y de
   `tests/unit/bot-availability-date.test.ts` (ruta; importa la ruta dentro de
   `beforeAll(…, 60_000)`). Por eso cada regla se escribe como **función
   pura** con su prueba; el SQL lo prueban las `Q` y el guion E2E.
4. **Las dos banderas se simulan, no se leen.** En cada prueba:
   `vi.mock("@/server/agenda/flag", …)` y
   `vi.mock("@/server/agenda/profesionales/flag", …)`. La prueba debe pasar
   igual con `AGENDA=on PROFESIONALES=on pnpm test` y con `pnpm test`.
5. **Ruta nueva = bandera en la primera línea del handler**, dentro de
   `withAuth`, igual que `src/app/api/bookings/route.ts`:
   `if (!profesionalesEnabled()) return profesionalesDisabledResponse();`.
   Resultado: sin sesión, 401; con sesión y la bandera apagada, 404.
6. **Textos en pantalla**: en español, y las palabras Doctor / Consultorio /
   Tipo de cita salen de `useVocabulario()` (desde T14). Regla de redacción:
   nunca un artículo o adjetivo pegado a la palabra («Agregar doctor», no
   «Nuevo doctor»).
7. **No toques** `src/server/agenda/availability.ts` (el motor de hoy). El
   motor nuevo vive en `src/server/agenda/profesionales/`.
8. **Nombres de pruebas**: `tests/unit/profesionales-<tema>.test.ts`.
9. **Firmas que ya existen y engañan** (compruébalas al usarlas):
   - `zonedWallClockToUtc(dia, "HH:mm", tz)` devuelve `Date | null`, no
     milisegundos: usa `.getTime()` y descarta el `null`.
   - `weekdayKeyOf(diaISO, tz)` recibe un día `YYYY-MM-DD` **y** la zona.
     Para un `Date`: primero `dayIsoInTz(fecha, tz)`.
   - `timeInTz(iso, tz)` recibe un texto ISO: `fecha.toISOString()`.
   - `isValidInterval({ start, end })` usa `start` / `end`, no `inicio` / `fin`.
   - `tieneCapacidad(rol, cap)` solo es `true` con alcance `"organizacion"`.
     Para «en cualquier ámbito» lee `actor.politica[cap]`.
   - `conversacionVisible(...)` y `contactoVisible(...)` devuelven una
     condición SQL para meter en un `where`, no un booleano.
   - `eventoVisible(...)` devuelve el evento o `null`.
   - En `queries.ts`, `Row.puedeGestionar` → `canManageLink` ya existe y
     significa «puede gestionar el **enlace**». No es el `puedoGestionar`
     nuevo.

### Hitos

| Hito | Qué queda funcionando | Al cerrar |
|---|---|---|
| H1 | La base y el catálogo (doctores, consultorios, tipos de cita, sedes) | Q05 |
| H2 | Horarios y ausencias de cada doctor | Q07 |
| H3 | El motor: se agenda por doctor desde el chat y no hay doble reserva | Q11 |
| H4 | El cerebro agenda con doctor y tipo de cita | Q12 |
| H5 | Citas por doctor, reasignar, doctor habitual | Q15 |
| H6 | La cuenta del doctor | Q17 |
| H7 | Solicitudes de cambio, pendientes y avisos | Q19 |
| H8 | Guiones E2E verdes y documentación | Q21 |
| H9 | Oral 10 agenda por doctor en producción | O09 |

### Datos de prueba

Los de [quickstart.md § 2](quickstart.md#2-datos-de-prueba-los-mismos-para-todos).
Base local `vocero_075_e2e`, app en `http://localhost:3260`.

---

## Fase 0 · Preparación (en paralelo)

- [ ] **T01** [P] · Bandera `PROFESIONALES`. *Necesita: —*
  - **Qué hacer**
    1. Crea `src/server/agenda/profesionales/flag.ts` con las tres funciones
       de [plan § 4](plan.md#4-bandera-y-modo). Declara en el archivo su
       **propia** copia de `ON_VALUES` (cópiala de
       `src/server/agenda/flag.ts`, donde es privada) y de ese archivo
       importa **solo** `agendaEnabled`. No importes `parseAgendaFlag`: tres
       pruebas existentes simulan ese módulo exportando solo `agendaEnabled`
       y `agendaDisabledResponse`, y se romperían.
       `profesionalesEnabled()` =
       `agendaEnabled() && parseProfesionalesFlag(process.env.PROFESIONALES)`.
       Lee `process.env` directo, como `agendaEnabled()`.
    2. En `src/lib/env.ts`, debajo de `AGENDA` (línea 41), añade
       `PROFESIONALES: z.string().optional(),` con un comentario de 2 líneas:
       qué hace y que exige `AGENDA`.
    3. En `.env.example`, debajo de `# AGENDA=on` (línea 124), añade
       `# PROFESIONALES=on` con su guía (qué enciende, que exige `AGENDA`,
       que apagada no cambia nada).
    4. En `src/server/health.ts`: añade `profesionales: boolean` a
       `HealthFeatures` y, en `healthFeatures`, calcula
       `parseAgendaFlag(env.AGENDA) && parseProfesionalesFlag(env.PROFESIONALES)`.
    5. En `.github/workflows/ci.yml`: en la matriz, añade a cada
       configuración el campo `profesionales` (`""` en `default`, `"on"` en
       `completo`) y, en el bloque `env:`, `PROFESIONALES: ${{ matrix.config.profesionales }}`.
    6. **Que la variable llegue al contenedor**: en `docker-compose.yml`
       (debajo de `AGENDA`, línea 70) y en `docker-compose.coolify.yml`
       (línea 36) añade `PROFESIONALES: ${PROFESIONALES:-}`. Sin esto,
       Coolify la ignora. Menciónala también en el comentario de banderas de
       `railway.toml` y `render.yaml`.
  - **Prueba**: `tests/unit/profesionales-flag.test.ts` — (a) apagada sin
    variable; (b) `PROFESIONALES=on` sin `AGENDA` ⇒ apagada; (c) las dos ⇒
    encendida; (d) `profesionalesDisabledResponse()` es 404 sin cuerpo.
    Actualiza `tests/unit/health.test.ts` (usa `toEqual`: añade la llave).
  - **Hecho cuando**: `pnpm typecheck && pnpm lint && pnpm test` en verde, con
    y sin las variables.

- [ ] **T02** [P] · Tipos compartidos y prefijos de id. *Necesita: —*
  - **Qué hacer**
    1. Crea `src/lib/agenda-profesionales.ts` copiando **tal cual** el bloque
       de [data-model § 5](data-model.md#5-tipos-compartidos-srclibagenda-profesionalests-archivo-nuevo).
    2. En `src/lib/db/ids.ts`, añade los siete prefijos de
       [data-model § 1](data-model.md#1-prefijos-de-id-nuevos-srclibdbidsts).
  - **Prueba**: `tests/unit/profesionales-tipos.test.ts` —
    `claveEquipamiento("  Rayos  X Panorámico ")` es `"rayos x panorámico"`;
    `DIAS` tiene 7 elementos y empieza en `"mon"`; `newId("profesional")`
    empieza por `prof_`.
  - **Hecho cuando**: el archivo no importa nada de `@/server`.

- [ ] **T03** [P] · Capacidades nuevas y rol `profesional` en el catálogo. *Necesita: —*
  - **Qué hacer**
    1. En `src/lib/auth/capacidades.ts`: añade `"agenda.configurar"` y
       `"agenda.operar"` al tipo `Capacidad`.
    2. En `catalogo`: a `owner`, las dos con `"organizacion"`; a `supervisor`,
       las dos con `"sedes"`. `member` y `admin`, sin ellas.
    3. Añade la entrada `["profesional", {}]` al final del `Map`.
    4. En `src/lib/auth/roles.ts`, añade
       `export function esSoloProfesional(role: string | null | undefined): boolean { return role === "profesional"; }`.
    5. **No** toques todavía `src/lib/equipo.ts`: el rol no se ofrece en
       Equipo hasta la T50.
  - **Prueba**: en `tests/unit/equipo-capacidades.test.ts` añade:
    `politicaDelRol("profesional")` es `{}`; `politicaDelRol("supervisor")["agenda.operar"]`
    es `"sedes"`; `tieneCapacidad("owner", "agenda.configurar")` es `true`;
    `tieneCapacidad("member", "agenda.operar")` es `false`.
  - **Hecho cuando**: ninguna prueba existente cambia de resultado.

- [ ] **Q01** · Entorno de verificación y Fase 0. *Necesita: T01, T02, T03*
  1. Sigue [quickstart § 1](quickstart.md#1-entorno-local) hasta tener la app
     en `http://localhost:3260`. (Las dos restricciones aún no existen: llegan
     con la T05.)
  2. `curl -s localhost:3260/api/health | jq .features.profesionales` → `true`.
  3. Para la app, quita `PROFESIONALES=on`, arranca → `false`. Vuelve a
     ponerla.
  4. Con `PROFESIONALES=on` y **sin** `AGENDA` → `false`.
  5. `pnpm typecheck && pnpm lint && pnpm test && pnpm build` en verde.
  - **Evidencia**: salida de los `curl` y del gate.

- [ ] **O01** [P] · ¿La base de Oral 10 admite `btree_gist`? *Necesita: —*
  1. En la base de producción de Oral 10 (solo lectura), ejecuta:
     `select name, installed_version from pg_available_extensions where name = 'btree_gist';`
     y `select rolsuper, rolcreatedb from pg_roles where rolname = current_user;`.
  2. Si la extensión no aparece, o el usuario no es superusuario y Postgres es
     anterior a 13: **avisa al dueño antes de seguir**; hay que crear la
     extensión con el usuario administrador de la base (O04).
  - **Evidencia**: las dos salidas, sin la cadena de conexión.

---

## Fase 1 · Modelo de datos (bloquea todo lo demás)

- [ ] **T04** · Esquema: tablas y columnas nuevas. *Necesita: T02*
  - **Qué hacer**, todo en `src/lib/db/schema.ts`:
    1. Pega las tablas de [data-model § 2](data-model.md#2-tablas-nuevas-srclibdbschemats)
       donde ahí se indica.
    2. Añade las columnas, índices y llaves de
       [data-model § 3](data-model.md#3-columnas-nuevas-en-tablas-existentes),
       tabla por tabla: `sede`, `contact`, `calendarSettings`, `booking`,
       `offeredSlot`, `ajustesRecordatorios`, `envioCita`.
    3. En `booking`, **sustituye** el `.where(...)` del índice
       `booking_org_active_slot_uq` por el nuevo. No crees un índice aparte.
    4. Si TypeScript dice «used before its declaration», aplica las dos notas
       de orden del data-model (mover el bloque 075 antes de `contact`;
       `pendienteAgenda` debajo de `offeredSlot`).
  - **Prueba**: `pnpm typecheck`. No hay prueba unitaria nueva.
  - **Hecho cuando**: `pnpm typecheck && pnpm lint && pnpm test` en verde
    (alguna prueba que construye una fila de `booking` u `offeredSlot` a mano
    puede pedir los campos nuevos: añádelos con `null` / `0`).

- [ ] **T05** · Migración `0047_agenda_por_profesional`. *Necesita: T04*
  - **Qué hacer**
    1. `pnpm db:generate --name agenda_por_profesional`. Debe crear
       `drizzle/0047_agenda_por_profesional.sql` y actualizar
       `drizzle/meta/_journal.json` (entrada `idx: 47`).
    2. Lee el SQL generado. Debe contener: 8 `CREATE TABLE`, los `ALTER TABLE
       … ADD COLUMN` del data-model § 3, `DROP INDEX "booking_org_active_slot_uq"`
       seguido de su `CREATE UNIQUE INDEX` con el `WHERE` nuevo, y las llaves
       foráneas. **Ningún** `DROP TABLE` ni `DROP COLUMN`. Si aparece uno,
       para y revisa la T04.
    3. Pega al final, tal cual, el bloque de
       [data-model § 4](data-model.md#4-lo-que-se-añade-a-mano-al-final-de-la-migración).
    4. Aplícala a la base local:
       `DATABASE_URL=postgresql://postgres:postgres@localhost:5433/vocero_075_e2e pnpm db:migrate`.
    5. Vuelve a ejecutar el mismo comando: no debe hacer nada ni fallar.
  - **Prueba**: los dos `psql` de [quickstart § 1](quickstart.md#1-entorno-local).
  - **Hecho cuando**: las dos restricciones existen y la app arranca.

- [ ] **Q02** · Verificar la migración contra Postgres real. *Necesita: T05*
  1. **Base nueva**: `createdb … vocero_075_q02`, migra, y comprueba las dos
     restricciones (quickstart § 1).
  2. **Base con datos de antes**: crea `vocero_075_q02b`; en una copia del
     repo en el commit anterior a la T04 migra hasta la 0046; inserta con
     `psql` una organización y dos filas de `booking` con el mismo
     `scheduled_at` pero una `cancelada`; vuelve a esta rama y migra. Debe
     aplicar sin error y conservar las filas.
  3. **El índice de hoy sigue vivo** (en `vocero_075_q02`, con una
     organización de prueba): inserta dos `booking` `agendada`, `is_test =
     false`, mismo `scheduled_at`, sin profesional → la segunda falla con
     `23505`.
  4. **Profesional**: crea un `profesional` y dos `booking` suyos, 10:00 (60
     min) y 10:30 (30 min) → la segunda falla con `23P01`. Con la segunda a
     las 11:00 → entra.
  5. **Sala con limpieza**: una `sala`; cita 10:00, 60 min,
     `limpieza_minutos = 10`; otra en la misma sala a las 11:00 → `23P01`; a
     las 11:10 → entra.
  6. **Prueba**: una cita con `is_test = true` encima de otra → entra.
  7. **Cancelada**: cancela una cita y agenda otra encima → entra.
  - **Evidencia**: cada `insert` con su resultado (`\set VERBOSITY verbose`
    en `psql` para ver el SQLSTATE).

---

## Fase 2 · Catálogo [C1–C5] — hito H1

- [ ] **T06** · Permisos del módulo: `src/server/agenda/profesionales/acceso.ts`. *Necesita: T01, T03, T04*
  - **Qué hacer**: implementa las seis funciones de
    [plan § 7](plan.md#accesots-del-módulo-nuevo), con esas firmas.
    1. `sedesConCapacidad`: lee `actor.politica[capacidad]`.
       `"organizacion"` → `"todas"`. `"sedes"` →
       `(await listarSedes(actor)).map((s) => s.id)` (`listarSedes` está en
       `src/server/equipo/acceso.ts` y ya devuelve solo las sedes vinculadas
       y no retiradas de quien tiene alcance `"sedes"`). Otro valor → `[]`.
    2. `perfilDelActor`: `select id, nombre from profesional where
       organization_id = … and member_id = actor.memberId and activo`
       (`SessionContext` trae `memberId`).
    3. `puedeConfigurarCatalogo(actor)`:
       `actor.politica["agenda.configurar"] !== undefined`. **No** uses
       `tieneCapacidad`: dejaría fuera al supervisor.
    4. `puedeConfigurarSede(actor, sedeId)`: `"todas"` o la lista incluye
       `sedeId`.
    5. `puedeEditarHorario(actor, profesionalId, sedeIds)`:
       - si `sedesConCapacidad(actor, "agenda.configurar")` es `"todas"`, o
         incluye **todas** las `sedeIds` → `"directo"`;
       - si no, y `perfilDelActor(actor)?.id === profesionalId` → `"propio"`;
       - si no → `"no"`.
    6. `puedeGestionarCita(actor, cita)`: `"todas"` → `true`; lista → incluye
       `cita.sedeId` (una cita sin sede solo la gestiona `"todas"`).
  - **Prueba**: `tests/unit/profesionales-acceso.test.ts`, simulando
    `@/lib/db`: propietario; supervisor con sede Poblado (sí Poblado, no
    Laureles); operador (todo `false` / `"no"`); cuenta profesional sobre su
    propio perfil (`"propio"`) y sobre otro (`"no"`); supervisor editando un
    horario con una franja en Laureles (`"no"`).
  - **Hecho cuando**: ninguna función lee `process.env`.

- [ ] **T07** · Validación del catálogo: `src/server/agenda/profesionales/validacion.ts`. *Necesita: T02*
  - **Qué hacer**: esquemas Zod, usando `LIMITES_075`:
    - `nombreSchema`: `z.string().trim().min(1).max(LIMITES_075.nombre)`.
    - `especialidadSchema`: `{ nombre }`.
    - `profesionalCrearSchema`: `{ nombre, especialidadIds: string[] (máx. 20, sin repetidos), orden?: int 0–999, memberId?: string | null }`.
    - `profesionalEditarSchema`: lo anterior en `partial()`, más `activo?: boolean`.
    - `salaCrearSchema`: `{ sedeId, nombre, orden?, equipamiento?: string[] (máx. etiquetasPorSala; cada una trim, 1–etiqueta), limpiezaMinutos?: int 0–120 | null }`.
    - `salaEditarSchema`: parcial sin `sedeId`, más `activa?`.
    - `servicioCrearSchema`: `{ nombre, duracionMinutos: int 5–480, descripcion?: string máx. descripcion | null, especialidadId?: string | null, equipamientoRequerido?: string | null, agendablePorAgente?: boolean, predeterminado?: boolean, orden? }`.
    - `servicioEditarSchema`: parcial, más `activo?`.
    - `franjaSchema`: `{ dia: z.enum(DIAS…), inicio, fin: /^\d{2}:\d{2}$/, sedeId, servicioIds: string[] (1–60) | null }`.
    - `franjasSchema`: `{ franjas: franjaSchema[] (máx. franjasPorProfesional) }`.
    - `ausenciaSchema`: `{ profesionalId, desdeUtc, hastaUtc: ISO con Z, motivo?: string máx. 120 }`.
    - Exporta además `normalizarEquipamiento(lista: string[]): string[]`:
      recorta, quita vacías y quita duplicadas comparando con
      `claveEquipamiento` (conserva la primera forma escrita).
  - **Prueba**: `tests/unit/profesionales-validacion.test.ts` — un caso válido
    y uno inválido por esquema; duración 4 y 481 fallan; limpieza 121 falla;
    `normalizarEquipamiento(["Rayos X", " rayos  x ", ""])` → `["Rayos X"]`.
  - **Hecho cuando**: el archivo solo importa `zod` y `@/lib/*`.

- [ ] **T08** [P] [C1] · Especialidades: servidor y rutas. *Necesita: T06, T07*
  - **Qué hacer**
    1. `src/server/agenda/profesionales/especialidades.ts`:
       `listarEspecialidades(organizationId)`, `crearEspecialidad`,
       `renombrarEspecialidad`, `borrarEspecialidad`. Devuelven
       `EspecialidadDto` o un código de error (`"duplicada"`, `"en_uso"`,
       `"no_encontrada"`) — sin lanzar. `duplicada`: captura la violación de
       unicidad (`23505`) del índice `especialidad_org_nombre_uq`. `en_uso`:
       existe una fila en `profesional_especialidad` o un `servicio` con esa
       especialidad.
    2. Rutas `src/app/api/agenda/especialidades/route.ts` (GET, POST) y
       `src/app/api/agenda/especialidades/[id]/route.ts` (PATCH, DELETE),
       según [contrato § 2.1](contracts/agenda-profesionales.md#21-especialidades).
       Lectura: cualquier sesión. Escritura: `puedeConfigurarCatalogo`, si no
       `apiError(403, "forbidden", …)`.
  - **Prueba**: `tests/unit/profesionales-especialidades-api.test.ts` — 404
    con sesión y la bandera apagada; 403 para un operador en POST; 201 para el propietario; 409 `duplicada`; 409 `en_uso`.
  - **Hecho cuando**: las cinco respuestas del contrato están cubiertas.

- [ ] **T09** [P] [C1] · Profesionales: servidor y rutas (sin horario). *Necesita: T06, T07*
  - **Qué hacer**
    1. `src/server/agenda/profesionales/profesionales.ts`:
       - `listarProfesionales(organizationId, { incluirInactivos })` →
         `ProfesionalDto[]`, por `orden` y luego nombre; los inactivos al
         final. `sedes` sale de las franjas (vacío hasta la T21).
         `solicitudPendiente`: existe una `solicitud_cambio` `pendiente`.
       - `crearProfesional`, `editarProfesional` — en **una transacción**:
         fila de `profesional` + reemplazo de `profesional_especialidad`.
         Desactivar es `editarProfesional` con `activo: false` (no hay una
         función aparte).
       - `memberId` solo lo puede **cambiar** quien tiene
         `tieneCapacidad(actor.role, "equipo.editar")` (el propietario). Si
         otro lo envía con un valor distinto del guardado → 403.
       - Reglas y códigos de [contrato § 2.2](contracts/agenda-profesionales.md#22-profesionales).
         `cuenta_invalida`: el `member` no es de la organización, **o** su
         `role` no es `"profesional"`, **o** no está activo
         (`member.activo` es `false` o `member.retiradoAt` tiene valor). `con_citas`: cuenta las filas de
         `booking` con ese `profesional_id`, `kind = 'session'`,
         `status = 'agendada'`, `is_test = false` y `scheduled_at > now()`;
         si hay **y** el cuerpo no trae `confirmarConCitas: true`, no
         desactiva y devuelve el número. Con la confirmación, desactiva y
         **no toca las citas** ([plan § 6 «Baja de un profesional»](plan.md#baja-de-un-profesional-c6)).
         Añade `confirmarConCitas: z.boolean().optional()` al esquema de
         edición de la T07 (`validacion.ts`).
       - Al desactivar: en la misma transacción,
         `update contact set profesional_habitual_id = null where profesional_habitual_id = <id>`.
       - `limite`: más de `LIMITES_075.porCatalogo` activos.
    2. Rutas `src/app/api/agenda/profesionales/route.ts` y
       `src/app/api/agenda/profesionales/[id]/route.ts`.
  - **Prueba**: `tests/unit/profesionales-catalogo-api.test.ts` — 404 sin
    bandera; `?todos=1` da 403 al operador; 409 `con_citas` trae `citas`, y la misma petición con
    `confirmarConCitas: true` responde 200 sin escribir en `booking`; 422
    `cuenta_invalida` con un miembro de rol `member` y con uno desactivado.
  - **Hecho cuando**: un doctor se crea sin `memberId`.

- [ ] **T10** [P] [C2] · Salas: servidor y rutas. *Necesita: T06, T07*
  - **Qué hacer**
    1. `src/server/agenda/profesionales/salas.ts`: `listarSalas`,
       `crearSala`, `editarSala` → `SalaDto`. `sedeNombre` con un `join` a
       `sede`. Guarda el equipamiento con `normalizarEquipamiento`.
       `sede_invalida`: la sede no existe, no es de la organización o está
       retirada (mira cómo filtra `sedesActivas` en
       `src/server/agenda/sede.ts`). `con_citas`: igual que en la T09, con
       `sala_id`.
    2. Rutas `src/app/api/agenda/salas/route.ts` y `…/salas/[id]/route.ts`.
       Permiso de escritura: `puedeConfigurarSede(actor, sedeId)` (al editar,
       la sede de la sala). `GET` devuelve también `limpiezaPorDefecto`
       (`(await getSettings(org)).bufferMinutes`).
  - **Prueba**: `tests/unit/profesionales-salas-api.test.ts` — supervisor de
    Poblado crea en Poblado (201) y no en Laureles (403); limpieza 121 → 422;
    409 `duplicada`.
  - **Hecho cuando**: `limpiezaMinutos: null` se guarda como `null`, no `0`.

- [ ] **T11** [P] [C3] · Servicios: servidor y rutas. *Necesita: T06, T07*
  - **Qué hacer**
    1. `src/server/agenda/profesionales/servicios.ts`: `listarServicios`,
       `crearServicio`, `editarServicio`, `servicioPredeterminado(organizationId)`
       (el activo con `predeterminado`, o `null`).
       - `predeterminado: true`: en una transacción, primero
         `update servicio set predeterminado = false where organization_id = … and predeterminado`,
         después escribe el nuevo.
       - `es_predeterminado`: se intenta desactivar o desmarcar el servicio
         por defecto **y** el modo está encendido. Todavía no existe
         `settings.agendarPorProfesional` (llega en la T26): lee la columna
         directamente, `select agendarPorProfesional from calendarSettings`
         con `scoped()`, y exige además `profesionalesEnabled()`.
       - `equipamientoRequerido`: guarda el texto recortado; `""` → `null`.
       - `sinProfesional` y `sinSala` (contrato § 2.6): calcúlalos en una
         función **pura** `avisosDeServicios({ servicios, profesionales, salas })`
         y pruébala. Compara equipamiento con `claveEquipamiento`.
    2. Rutas `src/app/api/agenda/servicios/route.ts` y `…/servicios/[id]/route.ts`.
  - **Prueba**: `tests/unit/profesionales-servicios.test.ts` —
    `avisosDeServicios` con: servicio de Ortodoncia sin doctor que la tenga
    (→ `sinProfesional`), servicio que exige «rayos x» con una sala «Rayos X»
    (→ no avisa), y sin ninguna sala (→ `sinSala`). API: 409
    `es_predeterminado`.
  - **Hecho cuando**: nunca quedan dos servicios activos con `predeterminado`.

- [ ] **T12** [P] [C4] · Sedes: nombre, dirección y enlace de Maps. *Necesita: T04*
  - **Qué hacer**
    1. En `src/server/equipo/gestion.ts`, añade `editarSede(actor, sedeId, cambios)`
       junto a `crearSede` (línea 83); usa su mismo control de permiso
       (`sedes.crear`). Valida: `nombre` 1–120 (el mismo tope de
       `crearSedeSchema` en `src/server/equipo/validacion.ts`); `direccion`
       hasta 200 o `null`; `mapsUrl` hasta 500, que empiece por `https://`, o
       `null`. Nombre repetido → devuelve `"sede_duplicada"`, el mismo valor
       que ya usa `crearSede`, para que la ruta responda con el código
       `duplicate` que ya existe (`src/server/equipo/http.ts`).
    2. `src/app/api/settings/sedes/[id]/route.ts` hoy solo exporta `DELETE`:
       añade `PATCH` ([contrato § 2.11](contracts/agenda-profesionales.md#211-sedes)).
       **Sin bandera**: existe siempre.
    3. Añade `direccion` y `mapsUrl` al `select` de `listarSedes` en
       `src/server/equipo/acceso.ts` (línea 37). Así los reciben a la vez la
       ruta `GET /api/settings/sedes` y la página de Sedes, que le pasa
       `sedes` al componente por prop. Añade los dos campos (opcionales) al
       tipo `Sede` de `src/lib/equipo.ts`.
    4. En `src/components/settings/sedes-client.tsx`: en cada fila, botón
       «Editar» que abre un `<dialog>` con Nombre, Dirección y «Enlace de
       Google Maps» (con la ayuda «Pega el enlace de Compartir de Google
       Maps»). Debajo del nombre, en la lista, muestra la dirección en texto
       atenuado, o «Sin dirección» si falta. Tras guardar, `router.refresh()`.
  - **Prueba**: `tests/unit/sedes-editar-api.test.ts` — 403 para supervisor;
    422 con `mapsUrl: "http://…"`; 200 y los campos de vuelta; nombre
    repetido → 409 `duplicate`.
  - **Hecho cuando**: una sede se puede renombrar.

- [ ] **T13** [C5] · Vocabulario: modelo, guardado y ruta. *Necesita: T01*
  - **Qué hacer**
    1. `src/lib/vocabulario.ts`: el bloque de
       [plan § 11](plan.md#11-vocabulario). `enFrase(p)` devuelve
       `p.charAt(0).toLocaleLowerCase("es") + p.slice(1)`.
    2. `src/server/vocabulario.ts`: `vocabularioDelNegocio(organizationId)` y
       `guardarVocabulario(organizationId, v)`. Copia la forma de
       `src/server/apariencia.ts` (lee y escribe `organization.metadata`,
       conservando las demás claves). Si la clave falta o no valida con
       `vocabularioSchema`, devuelve `VOCABULARIO_POR_DEFECTO`.
    3. `src/app/api/settings/vocabulario/route.ts`: GET y PUT
       ([contrato § 2.10](contracts/agenda-profesionales.md#210-vocabulario)).
       Bandera primero. PUT exige `tieneCapacidad(session.role, "negocio.configurar")`.
  - **Prueba**: `tests/unit/vocabulario.test.ts` — metadata vacía → el de por
    defecto; metadata con `apariencia` + guardar vocabulario → conserva
    `apariencia`; un texto de 31 caracteres → 422; `enFrase("Doctor")` →
    `"doctor"`.
  - **Hecho cuando**: guardar no borra ninguna otra clave de `metadata`.

- [ ] **T14** [C5] · Vocabulario en pantalla y entradas de menú. *Necesita: T13, T03*
  - **Qué hacer**
    1. `src/components/vocabulario.tsx` (`"use client"`):
       `VocabularioProvider({ value, children })` y `useVocabulario()`, que
       devuelve el `Vocabulario` (el de por defecto si no hay proveedor).
    2. En `src/app/(app)/layout.tsx`: lee `profesionalesEnabled()` y, si está
       encendida, `vocabularioDelNegocio(session.organizationId)`. Pásalos a
       `AppShell` (`src/components/app-shell.tsx`, que ya recibe la prop
       `agenda`) como dos props nuevas, `profesionales` y `vocabulario`, y
       dentro de `AppShell` envuelve el contenido con `VocabularioProvider`.
    3. En `src/lib/nav.ts`, `settingsSections` recibe dos opciones más:
       `profesionales?: boolean` y `vocabulario?: Vocabulario`. Con
       `profesionales` y permiso (`role === undefined` o
       `politicaDelRol(role)?.["agenda.configurar"] !== undefined`), añade
       tres enlaces en una sección **nueva** titulada «Agenda», colocada
       justo antes de la última sección, en este orden:
       `/settings/profesionales` (`vocabulario.profesional.varios`),
       `/settings/salas` (`vocabulario.sala.varios`),
       `/settings/servicios` (`vocabulario.servicio.varios`).
       (El enlace `/settings/calendar` de hoy está en la sección «Agente»,
       que un supervisor no ve: por eso la sección es aparte.)
    4. La única llamada a `settingsSections(` está en el componente de
       cliente `src/components/settings/settings-nav.tsx`, que recibe sus
       banderas por props desde `src/app/(app)/settings/layout.tsx`. En ese
       `layout.tsx` pasa `profesionales={profesionalesEnabled()}`; en
       `settings-nav.tsx` añade la prop y toma el vocabulario con
       `useVocabulario()`.
    5. En `src/components/settings/agenda-client.tsx`, al final, una tarjeta
       «Palabras»: tres filas (singular y plural de cada palabra) y dos
       botones de preajuste, «Clínica» y «General», que rellenan los campos
       con `VOCABULARIOS`. «Guardar» hace el `PUT /api/settings/vocabulario`
       y llama a `router.refresh()` (`useRouter` de `next/navigation`).
       El componente hoy solo recibe `esPropietario`: en
       `src/app/(app)/settings/calendar/page.tsx` pásale además
       `profesionales={profesionalesEnabled()}` y pinta la tarjeta solo con
       esa prop.
  - **Prueba**: en `tests/unit/nav.test.ts` — sin `profesionales`, los tres
    enlaces no existen; con ella y rol `owner`, existen con las palabras del
    vocabulario pasado; con rol `supervisor`, existen; con rol `member`, no.
  - **Hecho cuando**: con el preajuste «Clínica», el menú de Ajustes dice
    «Doctores», «Consultorios» y «Tipos de cita».

- [ ] **T15** [P] [C1] · Pantalla Ajustes → Doctores. *Necesita: T08, T09, T14*
  - **Qué hacer**
    1. `src/app/(app)/settings/profesionales/page.tsx` (servidor): si
       `!profesionalesEnabled()` → `notFound()`; si el actor no puede
       configurar → `redirect("/settings")`. Renderiza
       `<ProfesionalesClient />`.
    2. `src/components/agenda/profesionales-client.tsx` (`"use client"`).
       Carga `GET /api/agenda/profesionales?todos=1` y
       `GET /api/agenda/especialidades`.
       - Tabla: Orden · Nombre · Especialidades (etiquetas) · Sedes · Cuenta
         («Sin cuenta» o el nombre) · Estado. Los inactivos, atenuados.
       - Botón «Agregar {profesional}» → `<dialog>` con: Nombre; Especialidades
         (casillas; debajo, un campo «Otra especialidad» + «Agregar» que hace
         el POST y la marca); Orden (número; ayuda: «El menor se ofrece
         primero»).
       - En cada fila: «Editar» (mismo diálogo), «Horario» (enlace a
         `/settings/profesionales/{id}`; la página llega en la T22) y
         «Desactivar» / «Activar». Si desactivar responde 409 `con_citas`, abre un
         `<dialog>` de confirmación: «{nombre} tiene {n} citas por venir.
         Deja de ofrecerse desde ya. Sus citas siguen en pie hasta que las
         pases a otro {profesional} o las canceles: las verás en Citas →
         Pendientes.», con «Desactivar de todos modos» (repite el `PATCH`
         con `confirmarConCitas: true`) y «Cancelar».
       - Errores del servidor: el `message` de la respuesta, en texto rojo
         bajo el formulario (mira cómo lo hace `sedes-client.tsx`).
    3. El selector de **cuenta** no va aquí: llega en la T50.
  - **Prueba**: no hay prueba unitaria de componente. La cubre Q04.
  - **Hecho cuando**: crear, editar y desactivar funcionan sin recargar.

- [ ] **T16** [P] [C2] · Pantalla Ajustes → Consultorios. *Necesita: T10, T14*
  - **Qué hacer**
    1. `src/app/(app)/settings/salas/page.tsx`, igual que en la T15.
    2. `src/components/agenda/salas-client.tsx`. Carga
       `GET /api/agenda/salas?todas=1` y `GET /api/settings/sedes`.
       - Agrupadas por sede (un encabezado por sede).
       - Columnas: Nombre · Equipamiento (etiquetas, o «Sin equipamiento
         especial») · Limpieza («El de la agenda: 10 min» si es `null`, o
         «Propio: 5 min») · Estado.
       - Diálogo: Sede (solo al crear; las del ámbito del actor), Nombre,
         Orden, Equipamiento (campo de texto + «Agregar»; cada etiqueta con
         su «×»), Limpieza (dos opciones: «Usar el valor de la agenda
         ({n} min)» o «Propio» + número).
  - **Prueba**: la cubre Q04.
  - **Hecho cuando**: un supervisor solo ve y crea en sus sedes.

- [ ] **T17** [P] [C3] · Pantalla Ajustes → Tipos de cita. *Necesita: T08, T10, T11, T14*
  - **Qué hacer**
    1. `src/app/(app)/settings/servicios/page.tsx`, igual que en la T15.
    2. `src/components/agenda/servicios-client.tsx`. Carga
       `GET /api/agenda/servicios?todos=1`, especialidades y salas (para
       sugerir equipamiento existente con un `<datalist>`).
       - Columnas: Nombre · Duración · Lo atiende (especialidad o «Cualquier
         {profesional}») · Necesita (equipamiento o «Cualquier {sala}») ·
         Quién agenda («Agente y personal» / «Solo personal») · una etiqueta
         «Por defecto» en el predeterminado.
       - Un servicio en `sinProfesional`: aviso ámbar «Nadie activo tiene
         esta especialidad: no se ofrecerá.». En `sinSala`: «Ninguna sala
         tiene ese equipamiento: no se ofrecerá.».
       - Diálogo: Nombre; Descripción (ayuda: «Una línea para el agente:
         cuándo elegirlo»); Duración en minutos; Especialidad (select con
         «Cualquiera»); Equipamiento; «El agente puede agendarlo» (Switch);
         «Es el que se agenda cuando no está claro» (Switch).
  - **Prueba**: la cubre Q04.
  - **Hecho cuando**: marcar otro servicio como «Por defecto» mueve la
    etiqueta.

- [ ] **Q03** · Catálogo por API y permisos. *Necesita: T08–T13*
  1. Crea las cuentas `supervisor075` y `operador075` del quickstart § 2
     (rol Profesional todavía no existe).
  2. Con cada sesión (propietario, supervisor, operador), prueba con `curl`
     cada fila de las tablas del contrato §§ 2.1, 2.2, 2.5, 2.6, 2.10 y 2.11.
     Anota código HTTP esperado y obtenido.
  3. Comprueba, como mínimo: operador → 403 en toda escritura y 200 en las
     lecturas sin `todos`; supervisor de Poblado → 201 al crear sala en
     Poblado, 403 en Laureles; `con_citas` (inserta con `psql` una cita futura
     del doctor y desactívalo: 409 con `citas: 1`; repite con
     `confirmarConCitas: true`: 200, y la cita sigue `agendada`; vuelve a
     activarlo); dos servicios «por defecto» seguidos → solo
     queda el último.
  4. Otra organización: no se puede probar por registro (hay una sola). En su
     lugar, con `psql`: primero
     `insert into organization (id, name) values ('org_otra', 'Otra');` y
     después una `especialidad` con `organization_id = 'org_otra'`.
     Comprueba que `GET` no la lista y `PATCH` da 404.
  5. Apaga `PROFESIONALES` → con sesión, todas las rutas de §§ 2.1–2.10 dan
     404 (sin sesión, 401); `PATCH /api/settings/sedes/{id}` sigue
     respondiendo.
  - **Evidencia**: la tabla de códigos.

- [ ] **Q04** · Catálogo en pantalla. *Necesita: T14–T17, Q03*
  1. Carga **todos** los datos del [quickstart § 2](quickstart.md#2-datos-de-prueba-los-mismos-para-todos)
     desde la interfaz (sin horarios: llegan en la fase 3).
  2. Vocabulario: con «General» el menú dice Profesionales / Salas /
     Servicios; con «Clínica», Doctores / Consultorios / Tipos de cita; con
     palabras propias («Estilista», «Silla», «Servicio»), esas.
  3. Revisa cada pantalla en claro y oscuro, y a 390 px de ancho: nada se
     corta ni se sale.
  4. Teclado: los diálogos se abren y cierran con Enter y Esc; el foco vuelve
     al botón.
  5. Como supervisor: ve las tres pantallas, y en Consultorios solo Poblado.
     Como operador: los tres enlaces no aparecen y la URL directa redirige.
  - **Evidencia**: capturas de las tres pantallas (claro, oscuro, 390 px).

- [ ] **Q05** · Cierre del hito H1. *Necesita: Q02, Q03, Q04*
  1. `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, con y sin
     `AGENDA=on PROFESIONALES=on`.
  2. Con el interruptor apagado (aún no existe en pantalla), agenda una cita
     desde un chat como siempre: funciona igual que antes.
  - **Evidencia**: salida del gate y una captura de la cita.

---

## Fase 3 · Disponibilidad del doctor [D1–D4, S1–S3] — hito H2

- [ ] **T18** [D1, D2, D4] · Franjas: reglas puras. *Necesita: T02*
  - **Qué hacer**: en `src/server/agenda/profesionales/franjas.ts`:
    1. `validarFranjas` y `franjasOfrecibles`, con las reglas de
       [plan § 5 «Franjas ofrecibles»](plan.md#franjas-ofrecibles-franjasts-puro).
       Mensajes de `validarFranjas`: «La hora de fin debe ser posterior a la
       de inicio ({día}).», «Dos franjas del {día} se cruzan.», «Son
       demasiadas franjas.».
    2. `fueraDelHorario(franjas: FranjaDto[], horarioNegocio: WeeklyHours): { dia; inicio; fin }[]`
       — por cada franja, los tramos que **no** caen dentro de ningún
       intervalo del negocio ese día. Si el negocio no abre ese día, la
       franja entera.
    3. Todas comparan horas «HH:mm» como texto (vale porque llevan cero a la
       izquierda). Para validar una franja con el ayudante que ya existe:
       `isValidInterval({ start: f.inicio, end: f.fin })`.
  - **Prueba**: `tests/unit/profesionales-franjas.test.ts` — turno partido
    válido (08–12 y 14–18); 08–12 y 11–13 el mismo día → se cruzan (también
    si son de sedes distintas); `fin <= inicio`; `franjasOfrecibles` con
    vigente Lun 08–18 y propuesta Lun 08–12 → Lun 08–12; con sedes distintas
    → nada; `servicioIds` `null` ∩ `["a"]` → `["a"]`; `["a"]` ∩ `["b"]` → se
    descarta; `fueraDelHorario` con negocio 08–18 y franja 07–09 → 07–08.
  - **Hecho cuando**: ninguna función toca la base.

- [ ] **T19** [S2] · Citas afectadas por un cambio (pura). *Necesita: T02*
  - **Qué hacer**: en `src/server/agenda/profesionales/solicitudes.ts`, el
    tipo `CitaParaRevisar` y `citasAfectadas`, de
    [plan § 8](plan.md#solicitudests). Para el día y la hora en la zona del negocio (todo de `@/lib/time/slots`):
    `const dia = dayIsoInTz(cita.scheduledAt, timezone)`, después
    `weekdayKeyOf(dia, timezone)`, y la hora con
    `timeInTz(cita.scheduledAt.toISOString(), timezone)`. Una cita
    que cruza la medianoche local cuenta como afectada.
  - **Prueba**: `tests/unit/profesionales-afectadas.test.ts`, zona
    `America/Bogota` — cita lunes 15:00 (30 min, Poblado): con propuesta Lun
    08–12 Poblado → afectada; Lun 14–18 Poblado → no; Lun 14–18 **Laureles**
    → afectada; Lun 14–18 Poblado con `servicioIds` que no incluye el suyo →
    afectada; cita 17:45 de 30 min con franja hasta 18:00 → afectada;
    ausencia que la cruza → afectada; ausencia que termina justo a las 15:00
    → no.
  - **Hecho cuando**: la función no usa `new Date()` sin argumento.

- [ ] **T20** [S5] · Pendientes: servidor, evento y rutas. *Necesita: T06*
  - **Qué hacer**
    1. `src/server/agenda/profesionales/pendientes.ts`: `crearPendiente`,
       `listarPendientes`, `contarPendientes`, `resolverPendiente`, con las
       firmas y la tabla «Quién ve qué» de [plan § 8](plan.md#pendientests).
       `avisoDisponible` va en `false`, y `citasSinProfesional` y
       `citasDeInactivos` en `0`, por ahora (T54). `conversationId`: la conversación de la cita si el actor
       puede verla; `conversacionVisible` de
       `src/server/inbox/acceso-tramos.ts` devuelve una **condición SQL**:
       úsala dentro del `where` de la consulta que busca esa conversación.
       Declara el tipo `PendienteDto` en `src/lib/agenda-profesionales.ts`
       (cópialo de plan § 8) para que lo importen las pantallas.
       `resolverPendiente` devuelve `"no_resoluble"` para un pendiente
       `solicitud_cambio` (la ruta lo traduce a 422).
    2. En `src/server/events/bus.ts`, añade al tipo `SseEvent`:
       `| { type: "agenda.pendientes"; data: Record<string, never> }`.
    3. En `src/server/events/visibilidad.ts`, añade el caso
       `"agenda.pendientes"`: visible si la política del rol trae
       `sedes.leer` o `agenda.operar`.
    4. En `src/components/use-events.ts`, añade el tipo nuevo a la lista de
       eventos que el hook entrega (mira cómo está `booking.updated`).
    5. Rutas `src/app/api/agenda/pendientes/route.ts`,
       `…/pendientes/cuenta/route.ts` y `…/pendientes/[id]/route.ts`
       ([contrato § 2.8](contracts/agenda-profesionales.md#28-pendientes)). La
       acción `"avisar"` responde `422` hasta la T54.
  - **Prueba**: `tests/unit/profesionales-pendientes.test.ts` — operador de
    Poblado ve `avisar_cliente` de Poblado y no de Laureles ni
    `solicitud_cambio`; supervisor de Poblado ve los dos de Poblado; rol
    `profesional` no ve nada; resolver un `solicitud_cambio` a mano → 422.
    `eventoVisible` con el tipo nuevo: devuelve el evento para un operador y
    `null` para `profesional`.
  - **Hecho cuando**: cada escritura publica `agenda.pendientes`.

- [ ] **T21** [D1–D3, S1–S3] · Proponer un cambio; rutas de horario y ausencias. *Necesita: T18, T19, T20*
  - **Qué hacer**
    1. En `franjas.ts`: `leerFranjas(organizationId, profesionalId): Promise<FranjaDto[]>`
       y `reemplazarFranjas(tx, organizationId, profesionalId, franjas)`
       (borra las del profesional e inserta las nuevas con
       `newId("franjaProfesional")`).
    2. En `src/server/agenda/service.ts`, `createBlock` (hoy recibe
       `startUtc`, `durationMinutes` y `notes`) acepta además
       `profesionalId?: string | null` y `salaId?: string | null` y los
       escribe en la fila. Una ausencia `[desdeUtc, hastaUtc)` se convierte
       en `startUtc = desdeUtc`, `durationMinutes = (hasta − desde) / 60000`
       y `notes = motivo`. Si `createBlock` o su esquema limitan la duración,
       el tope para una ausencia es 31 días (44 640 min); el tope de 600 min
       de `POST /api/bookings` no se toca. `createBlock` usa su propia
       conexión (`getDb()`), así que **no** va dentro de la transacción de
       quien lo llama: llámalo al final. En su `catch`, además de la violación de unicidad,
       trata el SQLSTATE `23P01` como `slot_taken` (crea aquí la función
       `isExclusionViolation`, copiando la forma de `isUniqueViolation`).
    3. En `solicitudes.ts`: `proponerCambio`, con los seis pasos de
       [plan § 8](plan.md#solicitudests). Las «citas» que recibe
       `citasAfectadas` son las de ese profesional con `kind = 'session'`,
       `status = 'agendada'`, `is_test = false` y `scheduled_at > now()`.
       El `resumen` de los pendientes y de la solicitud sale de una función
       **pura** que creas aquí, en `solicitudes.ts`:
       `resumenDePropuesta(vigentes: FranjaDto[], propuesta: PropuestaCambio, nombres: { sede: Record<string, string> }, timezone: string): string`
       — para `ausencia`: «No atiende el {fecha} de {hora} a {hora}.»; para
       `horario`: por día, lo que deja y lo que añade («Deja el lunes de
       14:00 a 18:00 en Poblado. Añade el sábado de 08:00 a 10:00 en
       Poblado.»). El pendiente antepone el nombre: «{nombre}: {resumen}».
       Declara también el tipo `SolicitudDto`
       ([contrato § 2.7](contracts/agenda-profesionales.md#27-solicitudes-de-cambio))
       en `src/lib/agenda-profesionales.ts` y una función
       `solicitudPendienteDe(organizationId, profesionalId): Promise<SolicitudDto | null>`
       que el `GET` de franjas usa; por ahora con `puedoAprobar: false` y
       `puedoRetirar: false` (la T53 los calcula).
    4. Rutas `src/app/api/agenda/profesionales/[id]/franjas/route.ts` (GET,
       PUT, `?simular=1`), `src/app/api/agenda/ausencias/route.ts` (POST,
       `?simular=1`) y `src/app/api/agenda/ausencias/[id]/route.ts` (DELETE,
       que llama a `cancelBooking` tras comprobar que la fila es un `block`
       con `profesional_id` y que el actor puede editar ese horario). Códigos
       en [contrato §§ 2.3 y 2.4](contracts/agenda-profesionales.md#23-horario-de-un-profesional).
       Permiso: `puedeEditarHorario(actor, id, sedeIds)` con las sedes de las
       franjas vigentes **y** de las propuestas. El `GET` de franjas
       devuelve además `timezone` (la de la agenda), porque quien no es
       propietario no puede leer `GET /api/calendar/settings`.
    5. En el `PUT`, valida que cada `sedeId` exista y esté activa, y que cada
       id de `servicioIds` sea un servicio activo de la organización
       (`422 franjas_invalidas` si no).
  - **Prueba**: `tests/unit/profesionales-proponer.test.ts`, simulando la
    base — `resumenDePropuesta` (ausencia; horario que quita una tarde; horario
    que añade un día); sin citas afectadas → `aplicado`; con una →
    `pendiente` y se crea un pendiente `solicitud_cambio`; segunda propuesta → `ya_hay_solicitud`;
    quien actúa como `"propio"` sin afectadas → se crea `cambio_aplicado`;
    `?simular=1` no escribe.
  - **Hecho cuando**: una propuesta con citas afectadas **no** cambia
    `franja_profesional`.

- [ ] **T22** [D1–D4, P3] · Editor de horario (pantalla). *Necesita: T21, T15*
  - **Qué hacer**
    1. `src/components/agenda/horario-profesional.tsx` (`"use client"`),
       props `{ profesionalId: string }`. Carga
       `GET /api/agenda/profesionales/{id}/franjas`, sedes
       (`GET /api/settings/sedes`) y servicios (`GET /api/agenda/servicios`).
       Sigue el mockup K ([plan § 12](plan.md#12-pantallas)):
       - una fila por día (`DIAS`, `ETIQUETA_DIA`); en cada una, sus franjas:
         `[inicio] a [fin]` (dos `<input type="time" step="300">`), sede
         (`<select>`; oculto si hay una sola), «Atiende» (`<select>`: «Todo»
         o «Solo algunos…», que despliega casillas con los servicios) y «×»;
       - «+ otra franja» en cada día (copia el patrón del editor de horario
         de `src/components/settings/agenda-client.tsx`);
       - un día sin franjas dice «No atiende».
    2. Si `fueraDelHorarioDelNegocio` no está vacío: aviso ámbar «Hay horas
       fuera del horario de atención: no se ofrecerán.» con la lista.
    3. «Guardar»: primero `PUT …?simular=1`. Si `afectadas` está vacío, hace
       el `PUT`. Si no, muestra «{n} citas quedan fuera del nuevo horario»,
       la lista (hora, cliente, servicio) y dos botones: «Cancelar» y
       «Enviar al supervisor» (o «Continuar» si `puedo === "directo"`); ese
       botón hace el `PUT` (que responderá 202). Tras un 202 con
       `puedo === "directo"`, muestra «Quedó en Pendientes: resuelve las
       citas para aplicar el cambio.».
    4. Con `solicitud` pendiente: franja superior «Cambio pendiente del
       supervisor» + el `resumen`, el formulario en solo lectura, y el botón
       «Retirar solicitud» (la acción llega en la T53; por ahora,
       deshabilitado con el título «Disponible pronto»).
    5. Sección «No atiende»: lista de `ausencias` (fecha, de–a, motivo,
       «Quitar») y un formulario: fecha, «todo el día» (casilla) o desde /
       hasta, motivo. Convierte la fecha y horas a UTC con
       `zonedWallClockToUtc` de `@/lib/time/slots` (devuelve `Date | null`)
       y la `timezone` que trae el `GET …/franjas`. Mismo flujo de
       simular → confirmar.
    6. `src/app/(app)/settings/profesionales/[id]/page.tsx`: bandera, permiso
       (`puedeConfigurarCatalogo`), título con el nombre y
       `<HorarioProfesional profesionalId={id} />`.
  - **Prueba**: la cubre Q06.
  - **Hecho cuando**: se puede cargar un turno partido en dos sedes.

- [ ] **Q06** · Horario y ausencias en pantalla. *Necesita: T22*
  1. Carga los horarios de los tres doctores del quickstart § 2.
  2. Intenta: dos franjas cruzadas el mismo día (mensaje claro, no guarda);
     fin antes que inicio; una franja de sábado 07:00–09:00 (guarda, y avisa
     que 07:00–08:00 queda fuera).
  3. Jueves del Dr. Gómez: «Solo algunos» → Endodoncia. Recarga: se conserva.
  4. Ausencia de la Dra. Ruiz mañana de 10:00 a 12:00. Aparece en la lista.
     Quítala.
  5. Como supervisor de Poblado: puede editar a la Dra. Ruiz; al Dr. Gómez
     (tiene Laureles), la ruta responde 403 y la pantalla lo dice.
  - **Evidencia**: capturas y, de la base,
    `select dia, inicio, fin, sede_id, servicio_ids from franja_profesional order by 1,2`.

- [ ] **Q07** · Cambios que afectan citas — hito H2. *Necesita: T21, Q06*
  1. Inserta con `psql` una cita futura real de la Dra. Ruiz (lunes próximo,
     15:00, 30 min, Poblado, servicio Valoración, con `profesional_id`,
     `sala_id` y un `contact_id` existente).
  2. Cambia su lunes a solo 08:00–12:00 → la pantalla avisa de 1 cita;
     «Continuar» (como propietario) → respuesta 202; en la base hay una `solicitud_cambio`
     `pendiente`, un `pendiente_agenda` `solicitud_cambio`, y
     `franja_profesional` **no cambió**.
  3. Intenta otro cambio → «ya tienes un cambio pendiente» (409).
  4. Cambio sin citas afectadas (añadir sábado 08–10) con la solicitud ya
     abierta → 409 también (una sola abierta). Anótalo como comportamiento
     esperado.
  5. `GET /api/agenda/pendientes` como supervisor de Poblado → lo ve; como
     operador → no.
  - **Evidencia**: respuestas y filas de las tres tablas.

---

## Fase 4 · El motor [M1–M6, A1, A3] — hito H3

- [ ] **T23** [P] [M1, M4] · Motor: aptos, ventanas, inicios y libre. *Necesita: T02*
  - **Qué hacer**: crea `src/server/agenda/profesionales/motor.ts` con los
    tipos de [plan § 5](plan.md#5-el-motor-motorts-puro) y estas cuatro
    funciones (firmas ahí):
    1. `profesionalesAptos`: si `servicio.especialidadId` es `null`, todos; si
       no, los que la tienen en `especialidadIds`.
    2. `ventanasDelDia`: para cada franja cuyo `dia` es
       `weekdayKeyOf(diaISO, timezone)` y que admite el servicio (`servicioIds === null`
       o lo incluye): recórtala contra **cada** intervalo de
       `horarioNegocio[dia]` (mayor de los inicios, menor de los fines;
       descarta si queda vacía) y convierte los extremos con
       `zonedWallClockToUtc(diaISO, "HH:mm", timezone)`, que devuelve
       `Date | null`: usa `.getTime()` y descarta el tramo si alguno es
       `null`. Devuelve milisegundos.
    3. `iniciosAlineados`: el primer inicio es el menor
       `medianocheMs + k · pasoMinutos` que sea `>= desdeMs`; sigue sumando el
       paso mientras `inicio + duracionMinutos <= hastaMs`.
    4. `estaLibre`: ningún intervalo cumple `inicio < hastaMs && fin > desdeMs`.
  - **Prueba**: `tests/unit/profesionales-motor-base.test.ts`, zona
    `America/Bogota`:
    - `profesionalesAptos`: servicio sin especialidad → todos; con
      Endodoncia → solo Gómez.
    - `ventanasDelDia`: franja Lun 07:00–12:00 y negocio 08:00–18:00 → un
      tramo 08:00–12:00; franja con `servicioIds: ["otro"]` → nada; negocio
      con dos intervalos (08–12, 14–18) y franja 10–16 → dos tramos (10–12,
      14–16); día en que el negocio no abre → nada.
    - `iniciosAlineados`: tramo 08:10–10:00, paso 30, duración 30 → 08:30,
      09:00, 09:30; paso 15, duración 60, tramo 08:00–09:30 → 08:00, 08:15,
      08:30; duración mayor que el tramo → nada.
    - `estaLibre`: cita 10:00–11:00; pedir 11:00–11:30 → libre; 10:30–11:30 →
      ocupado.
  - **Hecho cuando**: el archivo no importa `@/lib/db`, no usa `Date.now()`
    ni `process.env`.

- [ ] **T24** [P] [M1–M3] · Motor: elegir sala y elegir profesional. *Necesita: T23*
  - **Qué hacer**: en `motor.ts`, `elegirSala` y `elegirProfesional`
    ([plan § 5](plan.md#funciones-auxiliares-exportadas-cada-una-con-su-prueba)).
    1. `elegirSala`: filtra por `sedeId`; si `equipamientoRequerido` no es
       `null`, la sala debe tener una etiqueta con la misma
       `claveEquipamiento`; debe estar libre en
       `[inicioMs, inicioMs + (duracionMinutos + sala.limpiezaMinutos) · 60000)`
       según `ocupadoSala[sala.id]`. Ordena por `orden` y luego `id`; devuelve
       la primera o `null`.
    2. `elegirProfesional`: los seis casos del paso 6 de
       [«El algoritmo»](plan.md#el-algoritmo-de-calcularhuecos-paso-a-paso).
  - **Prueba**: `tests/unit/profesionales-motor-eleccion.test.ts`:
    - Sala: dos salas libres → la de menor `orden`; la primera ocupada → la
      segunda; **limpieza**: sala con cita 10:00–11:00 y limpieza 10 (su
      ocupado ya dice 10:00–11:10): pedir 11:00 de 30 min → no; pedir 11:30 →
      sí; pedir 09:30 de 30 min con limpieza 10 → **no** (su limpieza
      chocaría con la cita de las 10:00); equipamiento «Rayos X Panorámico»
      pedido como «rayos x panorámico» → sirve; sede distinta → `null`.
    - Profesional: preferido presente → gana con su motivo; `totalAptos: 1` →
      `"unico"`; regla `orden` → el de menor `orden`, motivo `"orden"`; regla
      `menos_citas` con Ruiz 3 y Gómez 1 → Gómez, `"menos_citas"`; empate en
      citas → menor `orden`.
  - **Hecho cuando**: las dos funciones son deterministas (mismo resultado
    con la entrada en otro orden).

- [ ] **T25** [M1–M4, O1] · Motor: `calcularHuecos`. *Necesita: T24*
  - **Qué hacer**: implementa los 7 pasos de
    [«El algoritmo»](plan.md#el-algoritmo-de-calcularhuecos-paso-a-paso) en
    `motor.ts`. Usa `eachDateInRange` de `@/lib/time/slots`.
  - **Prueba**: `tests/unit/profesionales-motor.test.ts`. Arma un ayudante
    `entrada(cambios)` con los datos del quickstart § 2 (Ruiz, Gómez, dos
    consultorios en Poblado, uno en Laureles, negocio 08–18, paso 30,
    limpieza 10, un solo día: un lunes). Casos, uno por `it`:
    1. **M1 sin sala**: las dos salas de Poblado ocupadas de 10:00 a 11:10 →
       no hay hueco a las 10:00 ni 10:30 ni 11:00, aunque Ruiz esté libre.
    2. **M1 sin profesional**: servicio Ortodoncia en lunes (Pérez solo
       sábados) → `[]`.
    3. **Dos a la vez**: Ruiz con cita 10:00 en Consultorio 1; Valoración a
       las 10:00 → se ofrece Gómez en Consultorio 2.
    4. **M3**: cita de Ruiz 10:00–11:00 en Consultorio 1 (ocupado hasta
       11:10) → a las 11:00 Ruiz se ofrece en **Consultorio 2**.
    5. **M4 paso 30 y limpieza 10**: con una sola sala, tras una cita
       10:00–11:00, el siguiente hueco en esa sala es 11:30.
    6. **M4 paso 15**: horas 08:00, 08:15, 08:30…
    7. **Duración del servicio**: Diseño de sonrisa (60), con una entrada
       que solo tiene a Ruiz → `endUtc − startUtc` es 60 min y no hay hueco
       a las 11:30 (su franja acaba a las 12:00). Con Gómez también cargado
       (lunes 08:00–13:00), las 11:30 se ofrecen con Gómez.
    8. **M2 orden**: Diseño de sonrisa, los dos libres → Ruiz (orden 1),
       motivo `"orden"`.
    9. **M2 habitual**: `preferidoId` Gómez, `soloPreferido: true` → todas las
       horas son de Gómez, motivo `"habitual"`.
    10. **M2 «algo antes»**: `soloPreferido: false` con preferido Gómez que
        empieza a las 08:00 y Ruiz también → a las 08:00 gana Gómez; a las
        14:00 (Gómez ya no atiende) se ofrece Ruiz.
    11. **Único**: Endodoncia → motivo `"unico"`.
    12. **Franja limitada**: jueves en Laureles, Gómez solo Endodoncia →
        Valoración no ofrece a Gómez ese día.
    13. **Aviso mínimo**: `minInicioMs` a las 09:10 → el primer hueco es
        09:30.
    14. **Cierre general**: un intervalo en `cierres` 12:00–14:00 → nada lo
        cruza.
    15. **O1 sede**: `sedePreferidaId` Poblado con horas en Poblado y en
        Laureles → solo Poblado; con Poblado sin horas → las de Laureles.
    16. **Equipamiento**: Radiografía → solo en Consultorio L1 (Laureles).
    17. **Orden de salida**: `startUtc` ascendente y **un** hueco por hora.
    18. **Ausencia**: Ruiz con ocupado 10:00–12:00 → sin horas suyas ahí.
  - **Hecho cuando**: los 18 casos pasan y el archivo sigue sin importar la
    base.

- [ ] **T26** [M2, M4] · Ajustes de la agenda y el modo. *Necesita: T05, T11*
  - **Qué hacer**
    1. `src/server/agenda/settings.ts`: añade a `CalendarSettings`
       `agendarPorProfesional: boolean`, `reglaProfesional: ReglaProfesional`
       y `avisosAutomaticos: boolean`; léelos en `getSettings` (por defecto
       `false`, `"orden"`, `false`) y escríbelos en `upsertSettings`. Añade
       los tres también a `DEFAULT_CALENDAR_SETTINGS` (línea 54) y al literal
       `SETTINGS` de `tests/unit/bot-availability-date.test.ts` (línea 21),
       que es un `CalendarSettings` completo y dejaría de compilar. Baja
       `LIMITS.slotMinutes.min` de 10 a **5**.
    2. Crea `src/server/agenda/profesionales/modo.ts` con las tres funciones
       de [plan § 4](plan.md#4-bandera-y-modo). `restriccionesListas` usa
       `db.execute(sql\`select count(*)::int as n from pg_constraint where conname in (…)\`)`
       y compara `n === 2` (sin `::int`, el controlador devuelve el texto
       `"2"`).
       «Profesional activo con horario» = existe un `profesional` activo con
       al menos una fila en `franja_profesional`.
    3. En `upsertSettings`: si el valor nuevo de `agendarPorProfesional` es
       `true` y el guardado era `false`, llama a `requisitosDelModo`; si
       devuelve algo, lanza `CalendarSettingsError(faltan.join(" "))`. Si
       `!profesionalesEnabled()`, fuerza `false`.
    4. `src/app/api/calendar/settings/route.ts`: acepta los tres campos en el
       `PUT` y, en el `GET`, con la bandera encendida, añade
       `profesionales: { disponible: true, requisitos }`
       ([contrato § 3.6](contracts/agenda-profesionales.md#36-get--put-apicalendarsettings)).
  - **Prueba**: `tests/unit/profesionales-modo.test.ts` — bandera apagada ⇒
    `modoProfesional` es `false` aunque el ajuste diga `true`;
    `requisitosDelModo` devuelve las cuatro frases en orden cuando falta
    todo, y `[]` cuando está todo; encender con requisitos → error;
    apagar siempre se puede.
  - **Hecho cuando**: con la bandera apagada, el `GET` no trae la llave
    `profesionales`.

- [ ] **T27** [M1, M6] · Cargar la entrada del motor. *Necesita: T25, T26, T18*
  - **Qué hacer**: `src/server/agenda/profesionales/carga.ts`.
    1. Primero una función **pura**:
       `repartirOcupacion(filas, timezone): { ocupadoProfesional, ocupadoSala, cierres, citasPorDia }`
       con la tabla «Reparto de cada fila» de
       [plan § 5](plan.md#carga-y-fachada). `filas` =
       `{ id, kind, scheduledAt: Date, durationMinutes, limpiezaMinutos, profesionalId, salaId }[]`.
    2. Después `cargarEntrada` (firma en el plan), con las lecturas que ahí
       se listan. Filtro de `booking`: `status in ('agendada','realizada')`,
       `is_test = false`, y **por solapamiento** con la ventana
       `[fromISO − 1 día, toISO + 2 días)` en UTC:
       `scheduled_at < hasta` **y**
       `scheduled_at + make_interval(mins => duration_minutes + limpieza_minutos) > desde`
       (con `sql\`…\``). Así entra una ausencia de dos semanas que empezó
       antes de la ventana. No filtres solo por `scheduled_at >= desde`.
    3. `minInicioMs = now.getTime() + settings.minNoticeHours · 3 600 000`.
       `pasoMinutos = settings.slotMinutes`. `regla = settings.reglaProfesional`.
       `horarioNegocio = settings.weeklyHours`.
    4. Devuelve `null` si el servicio no existe o está inactivo.
  - **Prueba**: `tests/unit/profesionales-carga.test.ts` —
    `repartirOcupacion`: cita con profesional y sala (limpieza 10) → el
    intervalo de la sala es 10 min más largo que el del profesional; bloqueo
    sin recursos → `cierres`; ausencia (bloqueo con profesional) → ocupa al
    profesional y **no** suma en `citasPorDia`; ausencia de 10 días → un
    solo intervalo de 10 días; cita sin profesional ni sala
    (modo de hoy) → `cierres`; `citasPorDia` agrupa por día **local** (una
    cita a las 23:30 de Bogotá cuenta en ese día, no en el siguiente UTC).
  - **Hecho cuando**: una cita `is_test` nunca llega a `repartirOcupacion`.

- [ ] **T28** [M2, O1] · Fachada: `huecosProfesional` y `buscarHueco`. *Necesita: T27*
  - **Qué hacer**: `src/server/agenda/profesionales/disponibilidad.ts`
    ([plan § 5](plan.md#quién-es-el-preferido-disponibilidadts)).
    1. `resolverPreferido` (pura), con la tabla de casos del plan.
    2. `huecosProfesional`: `cargarEntrada` → si `null`,
       `{ huecos: [], preferido: null, motivoVacio: "servicio_invalido" }` →
       lee `contact.profesional_habitual_id` si hay `contactId` →
       `resolverPreferido` → si `pedidoNoApto`, `motivoVacio:
       "profesional_no_apto"` → sede preferida (`c.sedeId`, o
       `resolverSedeDeCita` si hay `contactId`) → `calcularHuecos` → añade
       `label` (`labelInTz`), nombres de profesional y sede.
    3. `buscarHueco`: llama a `huecosProfesional` con `fromISO` y `toISO` =
       el día local de `whenISO` ± 1 y devuelve el hueco cuyo `startUtc`
       coincide por epoch **y** (si `c.profesionalId`) es de ese profesional.
       Importante: pásale `cualquierProfesional: true` cuando viene
       `profesionalId`, para que el filtro de «solo el habitual» no esconda
       al pedido.
  - **Prueba**: `tests/unit/profesionales-preferido.test.ts` — las cinco
    filas de la tabla de `resolverPreferido`.
    `tests/unit/profesionales-disponibilidad.test.ts`, simulando
    `./carga` — servicio inexistente → `servicio_invalido`; pedido que no
    hace el servicio → `profesional_no_apto` y `huecos: []`.
  - **Hecho cuando**: ninguna de las dos funciones escribe en la base.

- [ ] **T29** [A2] · La oferta recuerda profesional, servicio y sede. *Necesita: T04*
  - **Qué hacer**: en `src/server/agenda/offers.ts`:
    1. `OfferedSlot` gana tres campos **opcionales**:
       `profesionalId?: string | null`, `servicioId?: string | null`,
       `sedeId?: string | null`.
    2. `replaceOffers` los escribe (`?? null`); `getOffers` los **añade a su
       `select`** (hoy solo lee `startUtc` y `label`).
    3. `findOffered` no cambia: compara por epoch y devuelve el elemento del
       arreglo, que ahora trae los tres campos.
  - **Prueba**: crea `tests/unit/profesionales-ofertas.test.ts` simulando
    `@/lib/db` (patrón `baseCon` de `tests/unit/agenda-context.test.ts`):
    `replaceOffers` inserta `profesionalId`, `servicioId` y `sedeId`
    (y `null` cuando no vienen); `getOffers` los devuelve; `findOffered`
    devuelve el objeto con esos campos. (`tests/unit/offers.test.ts` solo
    cubre `findOffered` y `sameInstant`; no lo toques.)
  - **Hecho cuando**: todas las llamadas existentes a `replaceOffers`
    compilan sin cambios.

- [ ] **T30** [M1, M5, M6, A1] · Reservar con recursos. *Necesita: T28, T29, T21*
  - **Qué hacer**
    1. `src/server/agenda/profesionales/reserva.ts`: el tipo `RecursosDeCita`
       y `resolverRecursos` ([plan § 6](plan.md#reservats)). Sin `servicioId`,
       usa `servicioPredeterminado`; si tampoco hay, `BookingError("invalid",
       "Falta definir el servicio por defecto.")`. Llama a `buscarHueco`; sin
       hueco, `BookingError("slot_taken", "Ese horario acaba de ocuparse.")`.
       `limpiezaMinutos`: lee la sala asignada
       (`sala.limpiezaMinutos ?? settings.bufferMinutes`).
    2. En `src/server/agenda/service.ts`, `createSessionBooking`: los tres
       cambios de [plan § 6 «Cambios en service.ts»](plan.md#cambios-en-servicets).
       No cambies el orden de lo que ya hace. La rama nueva va dentro de
       `if (await modoProfesional(input.organizationId, settings)) { … } else { /* lo de hoy */ }`.
       Ojo: más abajo, el código de hoy usa la variable `slot`
       (`slot.startUtc` para `scheduledAt` y para la etiqueta). En la rama
       nueva `slot` no existe: usa `recursos.hueco.startUtc` y
       `recursos.hueco.label`. Los dos llamadores de `findOffered` hoy lo
       usan solo como sí/no; en la rama nueva **guarda** su resultado para
       leer `profesionalId` y `servicioId`.
    3. `refreshOffer` (función privada; hoy `opts` es `{ now?: Date }`): añade
       a `opts` `servicioId?`, `profesionalId?` y `contactId?`. Con el modo
       encendido y `servicioId`, calcula con `huecosProfesional` (misma `conversationId`, mismo `servicioId`,
       mismo `profesionalId` si era pedido), toma las 3 primeras y las guarda
       con `replaceOffers` incluyendo profesional, servicio y sede.
    4. Una cita `is_test` (conversación del Laboratorio): **también** pasa
       por `resolverRecursos` (así guarda profesional y sala para que se vea
       completa), pero nunca ocupa: las restricciones y `cargarEntrada` ya la
       excluyen. No toques el guardarraíl que impide que llegue a un
       conector.
  - **Prueba**: `tests/unit/profesionales-reserva.test.ts`, con el patrón de
    `tests/unit/agenda-sede.test.ts`:
    - modo apagado → no se llama a `resolverRecursos` y la fila no lleva
      profesional (comportamiento de hoy);
    - modo encendido, operador → la fila insertada lleva `profesionalId`,
      `salaId`, `servicioId`, `limpiezaMinutos` y la duración del servicio;
    - modo encendido, agente (`requireOffer: true`) → el `servicioId` y el
      `profesionalId` salen de la oferta aunque el `input` traiga otros;
    - el `insert` lanza un error con `code: "23P01"` → `BookingError`
      `slot_taken` con `slots`;
    - servicio no agendable por el agente con `requireOffer: true` →
      `invalid`.
    Copia también el esquema de `tests/unit/booking-race.test.ts` para el
    caso `23P01`.
  - **Hecho cuando**: con el modo apagado, `tests/unit/agenda-*.test.ts`
    pasan sin cambiar sus aserciones (si alguno falla por un `vi.mock` al
    que le falta un módulo nuevo, añade solo ese `vi.mock`).

- [ ] **T31** [A3, A5] · Mover, asistencia y profesional habitual. *Necesita: T30*
  - **Qué hacer**
    1. `src/server/agenda/profesionales/habitual.ts`: `fijarHabitualAlAsistir`
       y `cambiarHabitual` ([plan § 6](plan.md#profesional-habitual-habitualts)).
       `fijarHabitualAlAsistir` no hace nada si la cita no tiene profesional,
       es `is_test` o no es `session`.
    2. En `service.ts`:
       - `rescheduleBooking` acepta `profesionalId?: string | null` y sigue
         la regla del plan (cita sin profesional → camino de hoy; con profesional → `resolverRecursos` con `excludeBookingId` y la
         duración guardada). Si el profesional de la cita está
         **inactivo** y no llega `profesionalId`, pasa `null` (cualquiera
         apto), no el suyo: lee `profesional.activo` en la misma consulta
         que trae la cita. Acepta `23P01` en su `catch`.
       - `rescheduleForConversation` pasa el `profesionalId` de la oferta
         encontrada. En el modo nuevo, si `rescheduleBooking` lanza
         `slot_taken`, vuelve a lanzarlo con alternativas:
         `new BookingError("slot_taken", mensaje, await refreshOffer(…))`.
         (Hoy `rescheduleBooking` lanza `slot_taken` **sin** `slots`; en el
         modo de hoy eso no cambia.)
       - `markBookingStatus`: tras escribir `realizada`,
         `await fijarHabitualAlAsistir(…).catch((e) => console.warn("[075] habitual", e))`.
         Acepta `23P01` en su `catch`.
  - **Prueba**: `tests/unit/profesionales-mover.test.ts` — mover una cita con
    profesional llama a `resolverRecursos` con `excludeBookingId` y su
    duración (60), no la del servicio de hoy; mover sin `profesionalId` conserva el suyo; mover la cita de un
    profesional inactivo llama a `resolverRecursos` con `profesionalId: null`;
    una cita sin profesional va por el camino de hoy;
    marcar `realizada` llama a `fijarHabitualAlAsistir`; marcar `no_show`
    no.
  - **Hecho cuando**: un fallo de `fijarHabitualAlAsistir` no cambia la
    respuesta de `markBookingStatus`.

- [ ] **T32** [V3] · Título y lectura de la cita. *Necesita: T04*
  - **Qué hacer**
    1. `src/server/agenda/titulo.ts`: las reglas de
       [plan § 6 «Título de la cita»](plan.md#título-de-la-cita-titulots). Los
       tres parámetros nuevos son opcionales: quien no los pasa obtiene el
       título de hoy.
    2. `src/server/agenda/queries.ts`: en `baseQuery`, `leftJoin` a
       `profesional`, `sala` y `servicio` (con `and(eq(organizationId…),
       eq(id…))`); selecciona sus `id` y `nombre`, y también `profesional.activo`. Amplía el tipo privado `Row` (línea 80)
       con esas columnas. En `toListItem`, añade a `BookingListItem` los
       campos `profesional`, `sala`, `servicio` y
       `limpiezaMinutos` de [contrato § 3.5](contracts/agenda-profesionales.md#35-get-apibookings-y-get-apibookingsid)
       (`puedoGestionar` llega en la T39; por ahora `false`). Pasa los
       nombres a `tituloDeCita`.
    3. En `service.ts`, `tituloDelEvento` (el título que va a Google
       Calendar): pásale también los tres nombres. Léelos con una consulta
       por `id` si la función no los tiene.
  - **Prueba**: en `tests/unit/agenda-titulo.test.ts` añade — con servicio,
    profesional y sala: `Valoración — Marta G. · Dra. Ruiz · Consultorio 1`;
    con título escrito a mano: `Control · Dra. Ruiz · Consultorio 1`; sin
    nada nuevo: **exactamente** el título de hoy (las pruebas existentes no
    se tocan).
  - **Hecho cuando**: una cita de antes (sin profesional) se lee igual que
    antes, con los tres campos en `null`.

- [ ] **T33** [A1] · API interna: horas y agendar. *Necesita: T30, T32*
  - **Qué hacer**
    1. `src/app/api/calendar/availability/route.ts`
       ([contrato § 3.1](contracts/agenda-profesionales.md#31-get-apicalendaravailability)):
       - con `profesionalesEnabled()`, `opciones` gana `modoProfesional`,
         `servicios` y `profesionales` (activos);
       - con el modo encendido, calcula con `huecosProfesional` (sin
         `servicioId` → el predeterminado) y añade a cada hora `profesional`,
         `sede`, `motivo`; añade `preferido` y `motivoVacio`;
       - con `excludeBookingId`: lee esa cita (con el filtro de lectura del
         actor); usa su `servicioId` y `durationMinutes`;
       - con el modo apagado, **no cambies nada** de la respuesta de hoy
         salvo las tres llaves de `opciones`.
    2. `src/app/api/bookings/route.ts`: en el objeto `kind: "session"` del
       `postSchema`, añade `servicioId: z.string().min(1).nullish()` y
       `profesionalId: z.string().min(1).nullish()`; pásalos a
       `createSessionBooking`.
    3. `src/server/agenda/http.ts`: `bookingPayload` añade `agenda`,
       `servicio` y `lugar` **solo si la cita tiene profesional**
       ([contrato § 1.3](contracts/agenda-profesionales.md#13-post-apibotbookings-y-patch-apibotbookings)).
       Para tenerlos, `BookingResult` gana un campo opcional
       `recursos?: { agenda: {id, name}; servicio: {id, name}; lugar: {name, address, mapsUrl} }`
       que `createSessionBooking` y `rescheduleBooking` rellenan en el modo
       nuevo.
  - **Prueba**: `tests/unit/profesionales-api-interna.test.ts` — modo
    apagado: la respuesta de horas es la de hoy más `modoProfesional: false`;
    modo encendido: cada hora trae `profesional`; `POST` pasa `servicioId` y
    `profesionalId` al servicio. En `tests/unit/agenda-contract.test.ts`:
    `bookingPayload` sin `recursos` devuelve **exactamente** las llaves de
    hoy.
  - **Hecho cuando**: las pruebas existentes de estas dos rutas pasan sin
    cambiar sus aserciones.

- [ ] **T34** [M2, M4] · Ajustes → Agenda: interruptor, regla, paso y limpieza. *Necesita: T26, T14*
  - **Qué hacer**, en `src/components/settings/agenda-client.tsx`, solo si la
    respuesta del `GET` trae `profesionales`:
    1. Tarjeta nueva «Agendar por {profesional}», arriba de «Palabras»:
       - `Switch` «Agendar por {profesional}». Si `requisitos` no está vacío,
         el interruptor está deshabilitado y debajo se listan las frases
         («Para encenderlo falta:»). Encendido, ayuda: «Cada cita lleva
         {profesional}, {sala} y {servicio}.».
       - «Cuando varios pueden atender» (`<select>`): «Seguir el orden de la
         lista» (`orden`) / «Quien tenga menos citas ese día» (`menos_citas`).
    2. Con el interruptor **encendido**, cambia dos etiquetas de los campos
       que ya existen (sin cambiar qué guardan):
       - `slotMinutes` → «Cada cuánto empieza una cita» (ayuda: «La duración
         sale de cada {servicio}.»);
       - `bufferMinutes` → «Limpieza tras cada cita» (ayuda: «Cada {sala}
         puede tener la suya.»).
       Con el interruptor apagado, las etiquetas de hoy.
    3. El mínimo del campo `slotMinutes` pasa a 5.
  - **Prueba**: la cubre Q08.
  - **Hecho cuando**: con la bandera apagada la pantalla es idéntica a la de
    hoy.

- [ ] **T35** [A1] · Agendar desde el chat con tipo de cita y doctor. *Necesita: T33, T14*
  - **Contexto**: quien pide las horas y las pinta no es `agendar-hilo.tsx`
    sino `src/components/bookings/selector-horario.tsx` (`SelectorHorario`),
    que hoy llama a `/api/calendar/availability` **sin parámetros** y cuyo
    esquema Zod descarta todo campo que no declare. Lo usan dos sitios:
    `agendar-hilo.tsx` y el diálogo de mover de `booking-drawer.tsx`.
  - **Qué hacer**
    1. En `selector-horario.tsx`:
       - amplía el esquema `opcionesAgenda` con `modoProfesional`,
         `servicios` y `profesionales` (los tres **opcionales**);
       - amplía el esquema de cada hora con `profesional`, `sede` y `motivo`
         (opcionales), y lee `preferido` y `motivoVacio` de la respuesta;
       - añade los mismos campos opcionales al tipo `DaySlot` de
         `src/lib/time/calendar.ts`;
       - prop nueva `consulta?: Record<string, string>`: se añade a la query
         y, cuando cambia, se vuelven a pedir las horas;
       - prop nueva `onOpciones?(o)`: entrega `opciones`, `preferido` y
         `motivoVacio` a quien lo usa;
       - cada hora muestra debajo «con {profesional.nombre}» si viene, y
         « · {sede.nombre}» si las horas no son todas de la misma sede;
       - `onPick` sigue entregando el `DaySlot` (ahora con `profesional`).
       Sin props nuevas debe comportarse **exactamente** como hoy (el
       diálogo de mover no se toca hasta la T46).
    2. En `src/components/inbox/agendar-hilo.tsx`, si
       `opciones.modoProfesional` es `true`, **antes** de las horas:
       - `<select>` «{Servicio}»: `opciones.servicios`, preseleccionado el
         `predeterminado`. Cada opción: «{nombre} · {duración} min».
       - `<select>` «{Profesional}»: «El que toque» (valor vacío) +
         `opciones.profesionales`.
       Con ellos arma `consulta`: `servicioId`, `profesionalId` (si no es
       vacío), `contactId`, `conversationId` y `sedeId` (si el selector de
       sede existe).
    3. Si `preferido` viene con motivo `"habitual"` y no se eligió doctor:
       una línea «Se ofrece primero a {nombre}, que le atendió la última
       vez.» y un enlace «Ver con cualquiera», que añade `cualquiera: "1"`
       a `consulta`.
    4. Si `motivoVacio === "profesional_no_apto"`: «{nombre} no atiende este
       {servicio}.». Sin horas y sin motivo: «No hay horas con esos
       criterios.».
    5. Al confirmar, el `POST /api/bookings` lleva `servicioId` y el
       `profesionalId` **de la hora elegida** (no el del selector), para que
       se reserve con quien se mostró.
    6. Si responde 409 `slot_taken`: «Ese horario acaba de ocuparse.» y
       vuelve a pedir las horas.
    7. Con `modoProfesional` en `false` o ausente: el formulario de hoy, sin
       cambios.
  - **Prueba**: la cubre Q11.
  - **Hecho cuando**: la cita creada aparece en el hilo con su título nuevo
    y el diálogo de mover de Citas sigue funcionando.

- [ ] **Q08** · Encender el modo. *Necesita: T26, T34, Q06*
  1. En una base **sin** catálogo: el interruptor está apagado, deshabilitado
     y lista lo que falta. `PUT /api/calendar/settings` con
     `agendarPorProfesional: true` → 422 con las frases.
  2. Borra a mano una restricción (`alter table booking drop constraint
     booking_sala_sin_cruce_ex`) → la primera frase dice que faltan las
     restricciones. Vuelve a migrar: **no** se recrea sola (la migración ya
     corrió); recréala pegando el bloque `DO $$ … $$` del data-model § 4 en
     `psql`. Anota esto para la O04.
  3. Con el catálogo del quickstart § 2 completo: enciende. Las etiquetas de
     «cada cuánto» y «limpieza» cambian.
  4. Intenta desactivar el servicio por defecto → 409 `es_predeterminado`.
  - **Evidencia**: capturas y respuestas.

- [ ] **Q09** · El motor por API (reglas M1–M4, O1). *Necesita: T33, Q08*
  Con los datos del quickstart § 2 y el modo encendido, como propietario,
  usando `GET /api/calendar/availability?from=…&to=…&servicioId=…`:
  1. Valoración, un lunes: la primera hora es 08:00 con la Dra. Ruiz
     (motivo `orden`).
  2. Diseño de sonrisa: horas de 60 min. De 08:00 a 11:00 se ofrece Ruiz
     (orden 1); a las 11:30 y 12:00 solo puede Gómez (la franja de Ruiz
     acaba a las 12:00 y la de Gómez a las 13:00).
  3. Endodoncia: solo Gómez, motivo `unico`.
  4. Ortodoncia: solo sábados.
  5. Radiografía: solo martes y jueves, sede Laureles… y el jueves **no**
     (Gómez ese día solo hace Endodoncia). Confírmalo.
  6. Agenda dos citas a las 10:00 del lunes (dos contactos). La tercera
     petición de horas ya no ofrece las 10:00 (2 consultorios).
  7. M3, en **otro** día sin citas: agenda una Valoración a las 10:00
     (Consultorio 1, ocupado hasta las 10:40). Las 10:30 se siguen
     ofreciendo; agenda otra a las 10:30 y comprueba en la base que recibió
     el Consultorio 2.
  8. Cambia el paso a 15 → horas cada 15 min. Vuelve a 30.
  9. Cambia la regla a «menos citas» → a una hora en que los dos pueden, se
     ofrece quien tiene menos ese día.
  10. O1: crea una ausencia de la Dra. Ruiz toda la semana, y del Dr. Gómez
      solo lunes, miércoles y viernes (los días que está en Poblado). Pide
      Valoración con `&sedeId=<Poblado>` → no hay horas de Poblado y se
      ofrecen las de Laureles (martes; el jueves Gómez solo hace
      Endodoncia), cada una con su `sede`. Quita las ausencias.
  - **Evidencia**: una tabla caso → esperado → obtenido, con el JSON
    relevante.

- [ ] **Q10** · Carrera (M5) y Laboratorio (M6). *Necesita: T30, Q09*
  1. Deja **una sola sala** libre (desactiva el Consultorio 2). Con la
     cookie de una sesión de propietario en `cookies.txt`, dos contactos
     distintos (`CT1`, `CT2`) y una hora `S` libre:
     ```bash
     for CT in $CT1 $CT2; do
       curl -s -o /dev/null -w "%{http_code}\n" -b cookies.txt -H "origin: http://localhost:3260" \
         -H "content-type: application/json" \
         -d "{\"kind\":\"session\",\"contactId\":\"$CT\",\"startUtc\":\"$S\"}" \
         http://localhost:3260/api/bookings &
     done; wait
     ```
     Siempre una línea `201` y una `409`. Repite 10 veces con horas
     distintas. Tras cada ronda, el `select count(*)` de
     [quickstart § 4](quickstart.md#4-la-carrera-regla-m5) da 1.
  2. Variante «mismo doctor»: reactiva el Consultorio 2 (dos salas libres) y
     usa `"servicioId"` de Endodoncia (un solo doctor) → un 201 y un 409.
  3. El 409 trae `slots` con alternativas y **no** hay cita creada.
  4. M6: en el Laboratorio, lanza un caso cuya conversación de prueba
     agende a las 10:00 (o inserta con `psql` una cita `is_test = true` con
     el doctor y la sala de las 10:00). Como cliente real, las 10:00
     **siguen** ofreciéndose con el mismo doctor y la misma sala.
  - **Evidencia**: salidas de los `curl` y los `select count(*)`.

- [ ] **Q11** · Agendar desde el chat — hito H3. *Necesita: T31, T32, T35, Q10*
  1. Como operador que lleva un chat: «Agendar cita» → elige Diseño de
     sonrisa, «El que toque» → cada hora dice con quién → agenda. En la base:
     `profesional_id`, `sala_id`, `servicio_id`, `duration_minutes = 60`,
     `limpieza_minutos = 10`.
  2. Elige a la Dra. Ruiz y Endodoncia → «no atiende este tipo de cita».
  3. En Citas, marca la cita como «Realizada» (el botón se llama así hasta
     la T51) → `contact.profesional_habitual_id` es la doctora. Vuelve a «Agendar cita» con ese contacto → aparece la línea
     «Se ofrece primero a…» y todas las horas son suyas; «Ver con
     cualquiera» abre a los demás.
  4. Agenda **otra** cita (una `realizada` ya no se mueve) y muévela por
     API: `PATCH /api/bookings/{id}` con `{"action":"reschedule","startUtc":…}`
     a una hora en la que su doctor atiende → 200, mismo doctor, misma
     duración. (El diálogo «Reprogramar» de Citas se adapta en la T46.)
  5. **Modo apagado**: apaga el interruptor y agenda desde un chat → el
     formulario de siempre; la cita no lleva doctor. Corre
     `scripts/e2e-calendario.mjs` y `scripts/e2e-recordatorios.mjs` (sobre
     una base aparte, quickstart § 5): verdes.
  - **Evidencia**: capturas, filas de `booking` y la salida de los dos
    guiones.

---

## Fase 5 · El cerebro [A2, N1–N3] — hito H4

- [ ] **O02** [P] · Encargar el trabajo de Nea a un agente en su proyecto. *Necesita: —*
  1. Nea es otro proyecto (`sramzz/nea-agent`). **No** se edita desde este
     repositorio. El orquestador lanza un agente **en el proyecto Nea** con
     [nea.md](nea.md) como objetivo (y, si la 076 va en la misma tanda, su
     `nea.md` también: una sola imagen con los dos cambios).
  2. El agente trabaja contra el contrato escrito
     ([contracts/agenda-profesionales.md § 1](contracts/agenda-profesionales.md#1-superficie-del-cerebro-x-api-key-bot_api_key)),
     no contra el CRM en vivo: puede empezar el primer día, en paralelo con
     la fase 0.
  3. Al terminar, **informa** con: enlace al PR, etiqueta de la imagen
     publicada, qué probó y qué quedó sin probar. El orquestador lo anota
     aquí y sigue con O07.
  - **Evidencia**: enlace al PR de Nea y etiqueta de la imagen.

- [ ] **T36** [N1, N2] · Contexto del cerebro. *Necesita: T26, T32*
  - **Qué hacer**
    1. `src/server/agenda/profesionales/contexto.ts`:
       `catalogoParaCerebro(organizationId, contactId): Promise<{ agendas, servicios, agendaHabitual } | null>`
       — `null` si `!(await modoProfesional(organizationId))`. Formas en
       [contrato § 1.1](contracts/agenda-profesionales.md#11-get-apibotcontext--booking).
       `description` de una agenda: especialidades por nombre, unidas con
       `", "`; si tiene sedes, ` · ` y las sedes unidas con `", "`.
       Escríbelo como función **pura** `descripcionDeAgenda(especialidades, sedes)`.
    2. `src/server/agenda/context.ts`:
       - `FilaCita` gana tres campos **opcionales**: `profesional?`,
         `servicio?` y `lugar?` (objeto o `null`). Opcionales, porque
         `tests/unit/agenda-context.test.ts` construye `FilaCita` a mano.
       - La función pura `citasEnContexto` (la que llama a `vigente()`)
         recibe un último parámetro `conRecursos = false`. Solo con
         `conRecursos`, `vigente()` añade `agenda`, `servicio` y `lugar`
         (el valor de la fila, o `null`). Sin él, **las llaves no existen**:
         así la prueba `toEqual` de hoy sigue pasando.
       - `leerCitas` trae los tres con `leftJoin` (profesional, servicio y
         sede con `direccion` y `mapsUrl`).
       - `citasParaContexto(organizationId, contactId, now)` no cambia de
         firma: dentro, llama a `catalogoParaCerebro(organizationId, contactId)`;
         si no es `null`, pasa `conRecursos: true` y añade `agendas`,
         `servicios` y `agendaHabitual` al objeto que devuelve.
    3. `src/app/api/bot/context/route.ts` no necesita cambios: `booking` ya
       viaja entero. Compruébalo con la prueba.
  - **Prueba**: `tests/unit/profesionales-contexto.test.ts` —
    `descripcionDeAgenda(["Endodoncia","Diseño de sonrisa"], ["Poblado"])` →
    `"Endodoncia, Diseño de sonrisa · Poblado"`; sin nada → `""`;
    `citasEnContexto(…, true)` añade las tres llaves (con `null` en una cita
    sin profesional). `tests/unit/agenda-context.test.ts` pasa **sin
    tocar**.
  - **Hecho cuando**: un servicio inactivo o un doctor inactivo no aparecen.

- [ ] **T37** [A2, N1, N2, O1] · Horas para el cerebro. *Necesita: T28, T29, T36*
  - **Qué hacer**, en `src/app/api/bot/availability/route.ts`. Todo lo nuevo
    va dentro de `if (await modoProfesional(organizationId, settings)) { … }`;
    la rama `else` es el código de hoy, sin tocar.
    1. Lee `servicioId`, `agendaId` y `cualquierProfesional` (`"true"` o
       `"1"`).
    2. Resuelve el servicio: el pedido, o `servicioPredeterminado`. Si no
       existe o está inactivo → `vacio("servicio_invalido")`. Si
       `!agendablePorAgente` → `vacio("servicio_solo_personal")`.
    3. Lee el `contactId` de la conversación (amplía el `select` que ya
       comprueba que existe).
    4. `huecosProfesional(organizationId, { servicioId, profesionalId: agendaId, contactId, conversationId, cualquierProfesional, now, settings, ...(date ? { fromISO: date, toISO: date } : {}) })`.
       Si `motivoVacio` → `vacio(motivoVacio)`.
    5. Pasa `huecos` a `armarHuecos` (de `src/server/agenda/spread.ts`) como
       `todos` (son `AvailableSlot` con campos de más). `candidatosDelDia`
       se calcula igual que hoy.
    6. Arma un `Map` de `startUtc` → hueco, y con él añade a cada `slot` de
       la respuesta `agenda: { id, name }` y `lugar: { name, address, mapsUrl }`
       (lee `direccion` y `mapsUrl` de las sedes en una consulta).
    7. `replaceOffers` con `profesionalId`, `servicioId` y `sedeId` de cada
       hora. Misma regla de hoy: una consulta por día sin horas no borra la
       oferta.
    8. `query` gana `servicio`, `agendaPreferida` y `motivoVacio: null`.
    9. `vacio(motivo)`: responde 200 con `slots: []`, `diasConAgenda: []`,
       el `query` que da `armarHuecos` con `todos: []` más `servicio` (o
       `null`), `agendaPreferida: null` y `motivoVacio: motivo`. **No** llama
       a `replaceOffers`.
  - **Prueba**: `tests/unit/profesionales-bot-availability.test.ts`, con el
    patrón de `tests/unit/bot-availability-date.test.ts`:
    - modo apagado: la respuesta no trae `agenda`, `lugar` ni las llaves
      nuevas de `query`, y `replaceOffers` recibe solo `startUtc` y `label`;
    - modo encendido: cada hora trae `agenda` y `lugar`; la oferta guardada
      trae profesional, servicio y sede;
    - `servicioId` desconocido → `servicio_invalido`, sin tocar la oferta;
    - servicio solo personal → `servicio_solo_personal`;
    - `agendaId` que no hace el servicio → `profesional_no_apto`;
    - `cualquierProfesional=1` llega a `huecosProfesional`.
  - **Hecho cuando**: `tests/unit/bot-availability-date.test.ts` pasa sin
    cambiar sus aserciones.

- [ ] **T38** [A2, N3] · Reservar por el cerebro y contrato publicado. *Necesita: T33, T37*
  - **Qué hacer**
    1. `src/app/api/bot/bookings/route.ts`: no cambies el esquema del cuerpo.
       `POST` y `PATCH` ya devuelven `bookingPayload(result)`: con la T33
       traen `agenda`, `servicio` y `lugar` solos. Comprueba que ninguno de
       los dos pasa `servicioId` ni `profesionalId` al servicio.
    2. `docs/openapi.json`: añade los parámetros `servicioId`, `agendaId` y
       `cualquierProfesional` a `GET /api/bot/availability`; las propiedades
       nuevas de la hora, de `query`, de `booking` en el contexto y de la
       respuesta de reservar. Todas opcionales (`required` no cambia).
       **No** añadas rutas de sesión: el archivo solo documenta `/api/bot/*`
       y `tests/unit/openapi.test.ts` falla con cualquier otra.
    3. `specs/015-motor-agenda-universal/contracts/agenda.md`: al final de
       cada sección afectada, una nota `> 075 (aditivo): …` con un enlace a
       [contracts/agenda-profesionales.md](contracts/agenda-profesionales.md).
  - **Prueba**: `tests/unit/openapi.test.ts` sigue verde. En
    `tests/unit/profesionales-bot-bookings.test.ts`: `POST` con el modo
    encendido responde 201 con `agenda`; con `servicioId` y `agendaId` en el cuerpo,
    `createSessionBooking` se llama **sin** `servicioId` ni `profesionalId`.
  - **Hecho cuando**: el JSON de `docs/openapi.json` sigue siendo válido
    (`node -e "JSON.parse(require('fs').readFileSync('docs/openapi.json','utf8'))"`).

- [ ] **Q12** · Como el cerebro — hito H4. *Necesita: T36–T38, Q11*
  Sigue [quickstart § 3](quickstart.md#3-como-el-cerebro-a-mano) y comprueba:
  1. El contexto trae 3 agendas, 5 servicios (Endodoncia con
     `bookable: false`, Valoración con `default: true`) y `agendaHabitual`.
  2. Horas sin `servicioId` → `query.servicio.name` es «Valoración»; cada
     hora trae `agenda` y `lugar` con dirección y enlace.
  3. `servicioId` de Endodoncia → `slots: []`,
     `motivoVacio: "servicio_solo_personal"`, y la oferta anterior sigue
     viva (reserva una hora de la consulta anterior: 201).
  4. `agendaId` de la Dra. Pérez con Valoración y `&days=14` → horas solo de
     sábado (es la única franja que tiene), todas suyas. (Con el `days` por
     defecto, 5, un lunes la ventana acaba el viernes y la lista sale
     vacía: es correcto.)
  5. `agendaId` de la Dra. Ruiz con Ortodoncia → `profesional_no_apto`.
  6. Reserva (201): la respuesta trae `agenda`, `servicio`, `lugar`. Una
     hora no ofrecida → 409 `slot_not_offered`.
  7. Reserva con `"agendaId"` de otro doctor en el cuerpo → se ignora: la
     cita queda con el de la oferta.
  8. Ocupa a mano (desde el panel) la hora ofrecida con ese doctor y reserva
     → 409 `slot_taken`, con `slots` del mismo servicio y **sin** cambio
     silencioso de doctor.
  9. `PATCH` (mover): pide horas con `agendaId` del doctor de la cita, mueve
     → 200, mismo doctor.
  10. Contacto con doctor habitual: sin `agendaId`, todas las horas son del
      habitual y `agendaPreferida.motivo` es `"habitual"`; con
      `cualquierProfesional=true`, aparecen otros.
  11. Modo apagado: las tres rutas responden como antes (compara con una
      respuesta guardada de la rama `codex/coolify-deploy`).
  12. La carrera por el cerebro:
      [quickstart § 4](quickstart.md#4-la-carrera-regla-m5), 5 rondas →
      siempre un 201 y un 409.
  13. `PATCH` a una hora ofrecida que se ocupó entre tanto → 409
      `slot_taken` **con** `slots` (alternativas del mismo servicio).
  - **Evidencia**: el JSON de cada paso.

---

## Fase 6 · Permisos de cita y avisos, en el servidor [A4, A6, S6, S7]

- [ ] **T39** [A6, V1] · Quién lee y quién gestiona cada cita. *Necesita: T06, T32*
  - **Qué hacer**
    1. `src/server/agenda/acceso.ts`: añade `filtroCitasDelActor`
       ([plan § 7 «Lectura de citas»](plan.md#lectura-de-citas-srcserveragendaaccesots)).
    2. `src/server/agenda/queries.ts`: `listBookings`, `getBookingById` y
       `listBookingsInRange` usan `await filtroCitasDelActor(actor)` donde
       hoy usan `filtroLecturaCitas(actor)`.
    3. `toListItem` (o quien lo llama) rellena `puedoGestionar` (campo
       **nuevo**; no lo confundas con `canManageLink`, que ya existe): calcula
       **una vez** por petición `sedesConCapacidad(actor, "agenda.operar")` y
       aplica la regla de `puedeGestionarCita` a cada cita (sin una consulta
       por cita).
    4. `src/server/events/visibilidad.ts`, caso `booking.updated`: además de
       lo de hoy, visible si la cita es de una sede del actor con
       `agenda.operar` o si el actor es su profesional. Reutiliza
       `getBookingById(organizationId, bookingId, actor)` si eso simplifica:
       «lo ve si lo puede leer».
  - **Prueba**: `tests/unit/profesionales-lectura.test.ts` — propietario:
    filtro `undefined`; operador: el filtro de hoy; supervisor de Poblado:
    filtro que incluye la condición por sede; cuenta profesional: incluye
    `profesional_id = <suyo>`. `puedoGestionar`: `true` para el supervisor
    en una cita de Poblado, `false` en Laureles, `false` para el operador.
  - **Hecho cuando**: `tests/unit/agenda-permisos-api.test.ts` pasa (ajusta
    solo los `vi.mock` que necesiten la función nueva).

- [ ] **T40** [S6] · Aviso «misma hora, otro doctor». *Necesita: T01, T04*
  - **Qué hacer** (tabla de [plan § 9](plan.md#9-avisos-al-cliente)):
    1. `src/lib/recordatorios.ts`: añade `"cambio_profesional"` a
       `TipoEnvio` y a `CAMPOS_DE_TIPO`; añade `"profesional"` a
       `VariableCita` y a `ETIQUETA_VARIABLE` («Quién atiende»).
    2. Eso rompe `pnpm typecheck` en tres sitios que son
       `Record<TipoEnvio, …>` o `Record<VariableCita, …>`. Arréglalos aquí:
       - `src/lib/recordatorios-formulario.ts`: `valoresDeEjemplo()` (añade
         `profesional: "Dra. Ruiz"`), `PLANTILLAS_SUGERIDAS` (añade
         `cambio_profesional`, con el texto del plan) y el tipo
         `Formulario.bloques`;
       - `src/components/settings/recordatorios-plantilla.tsx`: la constante
         `BLOQUES` (añade la entrada con el título «Misma hora, otro
         profesional»; la pantalla se termina en la T43).
    3. `formularioDe(guardado, plantillas)` es pura y no puede leer la
       bandera: añade un tercer parámetro `conProfesionales = false`. Sin
       él, el formulario **no** incluye el bloque `cambio_profesional`.
       Tipo: `bloques: Record<Exclude<TipoEnvio, "cambio_profesional">, Bloque> & { cambio_profesional?: Bloque }`.
       Quien llama a `formularioDe` en el servidor le pasa
       `profesionalesEnabled()`.
    4. `src/server/recordatorios/variables.ts`: `DatosCita` gana
       `profesionalNombre` y `sedeDireccion` (los dos `string | null`).
       En `valorDe` (función privada): `"profesional"` →
       `primeroConTexto(datos.profesionalNombre, negocio)`; `"ubicacion"`
       pasa a `datos.ubicacion` → `datos.sedeDireccion` →
       `opciones.ubicacionPorDefecto` → `negocio`.
    5. El objeto `DatosCita` se arma en un solo sitio: `enviarBajoCandado`,
       en `src/server/recordatorios/envio.ts` (líneas 215–233). Ahí la cita
       se lee con `for("update")` y la sede con una consulta aparte: añade
       `direccion` a esa consulta de sede y una consulta aparte del nombre
       del profesional por `cita.profesionalId` (sin `join`).
    6. `src/server/recordatorios/ajustes.ts` (su lista `TIPOS` es fija) y
       `src/app/api/calendar/recordatorios/route.ts`: leen y guardan
       `plantillaCambioProfesionalId` y `variablesCambioProfesional`, con la
       misma validación que las otras tres, **solo** con
       `profesionalesEnabled()`. Apagada, el campo se ignora al guardar y no
       aparece al leer.
    7. `src/server/recordatorios/avisos.ts`: `avisarCambioDeCita` acepta el
       tipo nuevo (la comprobación previa ya admite una cita `agendada` con
       el mismo horario). `disponibilidadDeAvisos` añade la llave
       `cambio_profesional` **solo** con `profesionalesEnabled()`: hay una
       prueba existente que compara con `toEqual` las dos llaves de hoy.
  - **Prueba**
    - `tests/unit/recordatorios-variables.test.ts`, a través de la función
      exportada `valoresDePlantilla(["profesional"], …)`: con nombre y sin
      nombre (cae al negocio); `["ubicacion"]` usa la de la cita, luego la
      dirección de la sede, luego la de por defecto.
    - `tests/unit/recordatorios-formulario.test.ts`: `formularioDe(…, true)`
      tiene el cuarto bloque; sin el tercer parámetro, no. Añade el tipo
      nuevo al `it.each` de plantillas sugeridas.
    - `tests/unit/recordatorios-avisos.test.ts`: con la bandera simulada
      encendida, la disponibilidad trae `cambio_profesional` con
      `disponible: false` y el motivo `ELIGE_PLANTILLA` cuando no hay
      plantilla; con la bandera apagada, la prueba de hoy pasa sin tocar.
  - **Hecho cuando**: con la bandera apagada, la respuesta de
    `GET /api/calendar/recordatorios` no cambia.

- [ ] **T41** [A4] · Reasignar una cita. *Necesita: T30, T39*
  - **Qué hacer**
    1. En `reserva.ts`: `opcionesDeReasignacion` y `reasignarCita`
       ([plan § 6](plan.md#reservats)).
       - `opcionesDeReasignacion`: carga la entrada del motor para el día de
         la cita con `excludeBookingId`; profesionales = aptos para su
         servicio, con una franja que contenga la cita en esa sede, libres a
         esa hora, distintos del actual; salas = de su sede, con el
         equipamiento, libres con limpieza, distintas de la actual. Escribe
         el filtro como función **pura**
         `quienesPueden(entrada, cita): { profesionalIds, salaIds }`.
       - `reasignarCita`: valida que el destino esté en las opciones (si no,
         `BookingError("slot_taken", …)`); `update` de `profesional_id` y/o
         `sala_id` (y `limpieza_minutos` si cambia la sala); captura `23P01`
         → `slot_taken`. Si cambia el profesional y **no** la sala, la sala
         se conserva.
       - Al terminar, publica
         `publish(organizationId, { type: "booking.updated", data: { bookingId } })`
         (todas las demás acciones lo hacen dentro de `service.ts`; esta
         vive en `reserva.ts` y nadie más lo haría).
       - El título del evento de calendario **no** se actualiza aquí: es la
         T61.
       - El tipo de retorno de la fila es
         `typeof schema.booking.$inferSelect` (el alias `BookingRow` de
         `service.ts` es privado).
    2. Ruta `src/app/api/bookings/[id]/opciones/route.ts`
       ([contrato § 3.4](contracts/agenda-profesionales.md#34-get-apibookingsidopciones-nueva)).
  - **Prueba**: `tests/unit/profesionales-reasignar.test.ts` —
    `quienesPueden`: Valoración de Ruiz un lunes a las 10:00 con Gómez libre
    → Gómez; con Gómez ocupado → nadie; Endodoncia → nadie más; sala 2 libre
    → sala 2; sala 2 con limpieza que choca → no. `reasignarCita` con un
    destino que no está en las opciones → `slot_taken`.
  - **Hecho cuando**: reasignar nunca cambia `scheduled_at`.

- [ ] **T42** [A4, A6, S5, S7] · `PATCH /api/bookings/{id}`: permiso, reasignar y aviso. *Necesita: T20, T31, T40, T41*
  - **Qué hacer**, en `src/app/api/bookings/[id]/route.ts`
    ([contrato § 3.3](contracts/agenda-profesionales.md#33-patch-apibookingsid)):
    1. Esquema: `aviso: z.enum(["crm","recepcion","ninguno"]).optional()` en
       `reschedule` y `cancel`; `profesionalId` opcional en `reschedule`
       (pásalo a `rescheduleBooking`); acción nueva `reassign`.
    2. Permiso. Lee la cita una vez con `getBookingById(…, session)`.
       - `cancel`, `reschedule`, `reassign`: permite si
         `await puedeGestionarCita(session, { sedeId: cita.sede?.id ?? null })`
         **o** `await puedeOperarCita(session, id)`. Esto sustituye a la
         línea `comoPropietario` (línea 68); el propietario conserva lo que
         podía porque su `agenda.operar` es `organizacion`.
       - `status`: la regla de **hoy** (`puedeOperarCita`) **o**
         `(await perfilDelActor(session))?.id === cita.profesional?.id`.
         `puedeGestionarCita` **no** abre `status`: hay una prueba existente
         que exige que el propietario lleve el chat para marcar el resultado.
       - El resto de acciones, como hoy. Sin permiso: 403 si el actor puede
         leer la cita y 404 si no (como hoy).
    3. Función local `resolverAviso(tipo, anteriorAt)`:
       - `modo = body.aviso ?? (body.notificar ? "crm" : "ninguno")`;
       - `"crm"` → `avisar(tipo, anteriorAt)`; si `aviso.estado !== "enviado"`
         → crea el pendiente;
       - `"recepcion"` → crea el pendiente;
       - devuelve `{ aviso, pendienteId }` (`aviso` es `undefined` si no se
         pidió, como hoy).
       Los valores reales de `aviso.estado` son `enviando`, `enviado`,
       `omitido`, `fallido`, `reintentar`, `incierto` y `ya_reclamado`
       (`src/server/recordatorios/tipos.ts`); no existe `no_enviado`.
       El pendiente: `crearPendiente({ organizationId: session.organizationId,
       tipo: "avisar_cliente", sedeId, profesionalId, bookingId, detalle:
       { tipo: "avisar_cliente", aviso: tipo, resumen, anteriorUtc } })`.
       `resumen`: «Se canceló la cita de {cliente} del {etiqueta}.», «La
       cita de {cliente} pasó al {etiqueta}.» o «La cita de {cliente} del
       {etiqueta} ahora es con {profesional}.».
       Una cita `isTest` nunca crea pendiente ni avisa.
    4. `reassign`: llama a `reasignarCita`; avisa (tipo
       `"cambio_profesional"`) **solo** si cambió el profesional.
    5. La función `avisar` de la ruta acepta el tipo nuevo.
  - **Prueba**: `tests/unit/profesionales-patch-cita.test.ts` — supervisor
    de Poblado cancela una cita de Poblado sin llevar el chat (200) y no una
    de Laureles (403); operador sin el chat → 403 con el texto de hoy;
    `notificar: true` sigue funcionando; `aviso: "recepcion"` crea pendiente
    y no llama a `avisarCambioDeCita`; `aviso: "crm"` con resultado
    `{ estado: "omitido" }` crea pendiente; `reassign` solo de sala no
    avisa; el profesional de la cita marca `status`, y no puede `cancel`.
    `tests/unit/agenda-permisos-api.test.ts` pasa sin cambiar sus
    aserciones.
  - **Hecho cuando**: el propietario conserva lo que podía hacer antes.

- [ ] **T43** [S6, S7] · Ajustes → recordatorios: cuarta plantilla y avisos automáticos. *Necesita: T40, T26, T14*
  - **Qué hacer**
    1. `src/components/settings/recordatorios-card.tsx` y
       `recordatorios-plantilla.tsx`: si el formulario trae el bloque
       `cambio_profesional` (solo con la bandera), píntalo igual que los de
       cancelar y mover, con el título «Misma hora, otro {profesional}», su
       plantilla sugerida y la variable nueva en el selector. Sin ese
       bloque, la tarjeta es la de hoy.
    2. En la misma tarjeta, un `Switch` «Enviar los avisos de cambio sin
       preguntar» (`avisosAutomaticos`, se guarda con
       `PUT /api/calendar/settings`). Ayuda: «Al mover, cancelar o cambiar
       de {profesional}, la opción "lo envía el CRM" viene marcada. Si el
       envío falla, queda en Pendientes.».
  - **Prueba**: la cubre Q13.
  - **Hecho cuando**: la plantilla sugerida se puede crear desde el botón
    que ya existe para las otras.

- [ ] **Q13** · Permisos y avisos por API. *Necesita: T39–T43*
  1. Matriz de `PATCH /api/bookings/{id}` con cuatro casos de sesión
     (propietario, supervisor Poblado, y `operador075` con el chat tomado y
     sin tomarlo) × tres
     acciones (`cancel`, `reschedule`, `reassign`) × cita en Poblado y en
     Laureles. Anota esperado y obtenido.
  2. `GET /api/bookings/{id}/opciones` para una Valoración de la Dra. Ruiz
     un **lunes a las 10:00** (Gómez atiende lunes de 08:00 a 13:00): lista
     a Gómez; ocúpalo a esa hora y vuelve a pedir: ya no.
  3. `reassign` a Gómez con `aviso: "crm"` **sin** plantilla configurada →
     la cita cambia, `aviso.estado` es `omitido`, y aparece un pendiente
     `avisar_cliente`.
  4. Crea las tres plantillas sugeridas (`cita_cancelada`,
     `cita_reprogramada`, `cita_cambio_profesional`), asígnalas y apruébalas
     en el wa-mock con
     `POST /api/dev/wa-mock/template-status { wabaId, name, language: "es", event: "APPROVED", reason }`
     (un `reason` distinto cada vez; así lo hace
     `scripts/e2e-recordatorios.mjs`). Repite con otra cita →
     `enviado`, sin pendiente, y en el wa-mock el cuerpo lleva el nombre del
     doctor nuevo.
  5. `aviso: "recepcion"` → pendiente, sin envío.
  6. Sede con dirección: ninguna plantilla sugerida usa la variable
     «Ubicación». Crea una plantilla propia de recordatorio con una `{{n}}`
     asignada a «Ubicación», enciende los recordatorios y dispara el barrido
     con `POST /api/dev/recordatorios/barrer` (como
     `scripts/e2e-recordatorios.mjs`). En el wa-mock, el cuerpo lleva la
     dirección de la sede para una cita sin ubicación propia.
  7. Con `AGENDA=on` y `PROFESIONALES` apagada: el supervisor **sí** puede
     cancelar una cita de su sede (A6 vale siempre); `reassign` → 422.
  - **Evidencia**: la matriz y los cuerpos del wa-mock.

---

## Fase 7 · La pantalla Citas [V1–V3, A4, A5] — hito H5

- [ ] **T44** [V1] · Vista Día por recurso: datos y rejilla. *Necesita: T39, T36, T14*
  - **Qué hacer**
    1. `src/app/api/bookings/route.ts`: con rango y `profesionalesEnabled()`,
       añade `recursos` a la respuesta
       ([contrato § 3.5](contracts/agenda-profesionales.md#35-get-apibookings-y-get-apibookingsid)).
       Añade a `src/server/agenda/profesionales/contexto.ts` (lo creó la T36)
       la función `recursosParaCalendario(organizationId, actor)`:
       profesionales activos (con sus especialidades en un texto), salas
       activas, todas las franjas y `avisosAutomaticos` (de los ajustes: las
       pantallas lo necesitan y quien no es propietario no puede leer
       `GET /api/calendar/settings`). Para el rol `profesional`: solo su
       propio perfil y sin salas.
       En `src/server/agenda/queries.ts`, `listBookingsInRange` solo mira 24
       horas hacia atrás (`LOOKBACK_MS`, líneas 74–78), pensando en bloqueos
       de hasta 10 horas. Una ausencia puede durar 31 días: para filas
       `kind = 'block'` amplía ese margen a 31 días, y en la rejilla
       **recorta** cada bloque al día que se pinta.
    2. `src/components/bookings/recursos-grid.tsx` (`"use client"`). Props:
       `{ dia: string; timezone: string; weeklyHours; citas: BookingListItem[]; recursos; modo: "profesional" | "sala"; sedeId: string | null; onAbrir(id: string): void }`.
       - Copia de `time-grid.tsx` la columna de horas, `HOUR_PX` (ahí es una
         constante privada: declara la tuya con el mismo valor, 48) y cómo
         posiciona una cita (arriba y alto en píxeles). **No modifiques**
         `time-grid.tsx`.
       - Una columna por recurso. Encabezado: nombre y, debajo, las
         especialidades (modo profesional) o la sede (modo sala).
       - Modo profesional: sombrea las horas **fuera** de las franjas de ese
         doctor para el día de la semana de `dia` (y, si hay `sedeId`, fuera
         de las franjas de esa sede). Las ausencias (citas `kind: "block"`
         con ese `profesional`) se pintan como bloque gris «No atiende».
       - Modo sala: bajo cada cita, una franja rayada de
         `limpiezaMinutos` de alto con el título «Limpieza».
       - Cada cita muestra hora, cliente y servicio; y la sala (modo
         profesional) o el doctor (modo sala).
       - Última columna «Sin {profesional}» **solo si** hay citas del día sin
         profesional.
       - Más de 6 columnas: desplazamiento horizontal, con la columna de
         horas fija (`position: sticky; left: 0`).
       - Clic en una cita → `onAbrir(id)`.
    3. Escribe la colocación como función **pura** exportada
       `columnasDelDia({ citas, recursos, modo, sedeId, dia, timezone })`
       → `{ id, titulo, subtitulo, citas, sombras }[]` y pruébala.
  - **Prueba**: `tests/unit/profesionales-rejilla.test.ts` — una cita de
    Ruiz cae en la columna de Ruiz; modo sala, en la de su consultorio; una
    cita sin doctor crea la columna «Sin…»; con `sedeId` Laureles, Ruiz (que
    no atiende ahí) no tiene columna; las `sombras` de Ruiz un lunes son
    antes de 08:00, 12:00–14:00 y después de 18:00.
  - **Hecho cuando**: la rejilla se ve bien con 2, 6 y 12 columnas.

- [ ] **T45** [V1, V2] · Citas: selector de vista y filtros. *Necesita: T44*
  - **Qué hacer**, en `src/components/bookings/bookings-client.tsx` y
    `calendar-toolbar.tsx`, solo si la respuesta trae
    `recursos.modoProfesional === true`:
    1. En la vista **Día**: un control de dos opciones «Por {profesional}» /
       «Por {sala}» (por defecto, el primero). Pinta `RecursosGrid` en lugar
       de `TimeGrid`. Guarda la elección en `localStorage`
       con la clave `vocero:citas:recurso` (las claves del repo usan dos
       puntos: mira `vocero:citas:vista` en el mismo archivo).
    2. Con más de una sede en `recursos.salas`: `<select>` «Sede» («Todas» +
       cada una), que filtra columnas y citas.
    3. En **Semana**, **Mes** y **Lista**: `<select>` con «Todos», cada
       {profesional} activo, «Sin {profesional}» (`cita.profesional === null`)
       y «Ya no atienden» (`cita.profesional?.activo === false`). Filtra
       las citas en el cliente. Las dos últimas opciones solo aparecen si
       alguna cita cargada las cumple.
    4. La vista por defecto al abrir Citas pasa a ser **Día** cuando el modo
       está encendido (hoy puede ser otra: respeta la elección guardada del
       usuario si existe).
    5. Con el modo apagado o sin `recursos`: la pantalla de hoy, intacta.
  - **Prueba**: la cubre Q14.
  - **Hecho cuando**: cambiar de vista o de filtro no vuelve a pedir datos.

- [ ] **T46** [V3, A3, A4, S7] · Detalle de la cita: quién, dónde, y cambiar. *Necesita: T42, T45, T33, T35*
  - **Qué hacer**
    1. `src/components/bookings/booking-drawer.tsx`: bajo la fecha, tres
       filas (solo si la cita tiene `profesional`): «{Servicio}»,
       «{Profesional}», «{Sala}» (+ la sede si hay más de una).
    2. Si `booking.puedoGestionar`: junto al doctor, «Cambiar»; junto a la
       sala, «Cambiar». Cada uno abre un `<dialog>` que pide
       `GET /api/bookings/{id}/opciones` y lista las opciones (o «Nadie más
       puede atender a esa hora. Mueve la cita.»). Al elegir doctor, el
       diálogo muestra el paso de aviso (punto 4). Al elegir sala, guarda
       directo.
    3. **Mover**: el diálogo de reprogramar usa `SelectorHorario`. Pásale
       `consulta={{ excludeBookingId: id, profesionalId: <el actual> }}`
       (la prop llegó en la T35) y añade un enlace «Ver con cualquier
       {profesional}» que quita `profesionalId` de la consulta. Al
       confirmar, el `PATCH` (`reschedule`) lleva el `profesionalId` de la
       hora elegida. En una cita **sin** profesional, no pases `consulta`:
       queda como hoy.
    4. **Aviso**: `confirmar-cambio-cita.tsx` hoy tiene una casilla para
       avisar. Con el modo encendido la sustituyen tres opciones (radio):
       «WhatsApp, lo envía el CRM» (deshabilitada, con su motivo, si
       `avisos.<tipo>.disponible` es `false`), «Recepción habla con el
       cliente» y «No avisar». Preselección: «CRM» si está disponible **y**
       `recursos.avisosAutomaticos` (llega con la T44; pásalo por prop desde
       `bookings-client.tsx`); si no, «Recepción». Envía `aviso` en el
       `PATCH`. Si la respuesta trae `pendienteId`: «Quedó en Pendientes
       para avisarle.».
    5. Los botones Reprogramar, Realizada, No asistió y Cancelar hoy se
       muestran siempre que la cita está `agendada`, y es el servidor quien
       responde 403. **No los ocultes.** Lo único condicionado a
       `puedoGestionar` son los dos «Cambiar».
  - **Prueba**: `tests/unit/recordatorios-dialogo.test.ts` ya prueba la
    lógica pura del diálogo (`avisoMarcadoDeEntrada`). Añade una función
    pura `avisoDeEntrada({ disponible, automaticos })` y sus tres casos:
    disponible + automáticos → `"crm"`; disponible sin automáticos →
    `"recepcion"`; no disponible → `"recepcion"`.
  - **Hecho cuando**: un supervisor reasigna sin abrir el chat.

- [ ] **T47** [A5] · Doctor habitual en la ficha del contacto. *Necesita: T31, T14, T09*
  - **Qué hacer**
    1. `src/app/api/contacts/[id]/route.ts`: el `PATCH` acepta
       `profesionalHabitualId` y llama a `cambiarHabitual` (solo con
       `profesionalesEnabled()`; apagada, ignora el campo). El `GET` añade
       `profesionalHabitual`. Mismo permiso que el resto de la edición del
       contacto.
    2. `src/components/inbox/contact-panel.tsx`: con la bandera, una fila
       «{Profesional} habitual» con un `<select>`: «Sin asignar» + los
       activos (`GET /api/agenda/profesionales`). Guarda al cambiar. Copia
       la forma de `src/components/inbox/use-baja-recordatorios.ts` (el hook
       `useBajaDeRecordatorios`) para el estado y el guardado.
  - **Prueba**: `tests/unit/profesionales-habitual-api.test.ts` — id
    inexistente → 422; `null` lo quita; bandera apagada → el campo se ignora
    y responde 200.
  - **Hecho cuando**: el valor se actualiza solo al marcar «Asistió» (llega
    por el refresco de la ficha).

- [ ] **T48** [M1] · Consultorio fuera de servicio. *Necesita: T21, T45, T01*
  - **Qué hacer**
    1. `src/app/api/bookings/route.ts`: el objeto `kind: "block"` acepta
       `salaId: z.string().min(1).nullish()`. Con `salaId`: el permiso es
       `puedeConfigurarSede(session, sala.sedeId)` (en vez de «solo el
       propietario», que sigue valiendo para el bloqueo sin `salaId`) y se
       llama a `createBlock({ …, salaId })`. Solo con
       `profesionalesEnabled()`; apagada, `salaId` se ignora. Error
       `slot_taken` → 409 con «Hay citas en esa sala a esa hora. Muévelas
       primero.».
    2. Hoy el botón «Bloquear horario» lo ve cualquiera
       (`calendar-toolbar.tsx`) y es el servidor quien responde 403;
       `BookingsClient` no recibe rol ni permisos. Desde
       `src/app/(app)/bookings/page.tsx` pásale dos props nuevas:
       `esPropietario` y `sedesQueConfigura` (el resultado de
       `sedesConCapacidad(session, "agenda.configurar")`).
    3. `src/components/bookings/block-dialog.tsx`: con el modo encendido, un
       `<select>` «Aplica a»: «Toda la agenda» (solo con `esPropietario`) +
       cada sala activa de `sedesQueConfigura` («{Sala}: Consultorio 1»).
       Si la lista queda vacía, oculta el botón «Bloquear horario».
  - **Prueba**: `tests/unit/profesionales-bloqueo-sala.test.ts` — supervisor
    de Poblado bloquea una sala de Poblado (201) y no una de Laureles (403);
    sin `salaId` y sin ser propietario → 403 (lo de hoy); bandera apagada →
    `salaId` se ignora.
  - **Hecho cuando**: una sala bloqueada deja de ofrecerse en ese rango.

- [ ] **T61** [V3] · El evento de calendario cambia de título al reasignar. *Necesita: T41*
  - **Contexto**: hoy el título del evento solo se escribe al **crear**
    (`tituloDelEvento`, privado en `service.ts`). Al mover, el conector
    recibe solo fecha y duración: `updateMeeting(externalRef, { startUtc, durationMinutes, timezone })`.
  - **Qué hacer**
    1. `src/server/agenda/connectors/types.ts`: el segundo parámetro de
       `updateMeeting` acepta además `topic?: string`.
    2. Cada conector que implementa `updateMeeting`
       (`grep -rn "updateMeeting" src/server/agenda/connectors`): si llega
       `topic`, lo envía como título del evento; si no, no lo toca. El de
       enlace fijo lo ignora.
    3. En `service.ts`, exporta
       `sincronizarTituloDeCita(organizationId: string, bookingId: string): Promise<void>`:
       lee la cita, calcula `tituloDelEvento` y llama a `updateMeeting` con
       `topic` y sus mismos `startUtc`, `durationMinutes` y `timezone`. No
       hace nada si la cita es `isTest`, no tiene evento externo o el
       conector no lo admite. **Nunca lanza**: `console.warn("[075] titulo", e)`.
    4. `reasignarCita` la llama al final, sin esperar su resultado para
       responder (`void sincronizarTituloDeCita(…)`).
  - **Prueba**: `tests/unit/profesionales-titulo-evento.test.ts` — con un
    conector simulado: cita real con evento → `updateMeeting` recibe el
    `topic` con el doctor nuevo; cita `isTest` → no se llama; el conector
    lanza → la función no lanza.
  - **Hecho cuando**: `tests/unit/agenda-sandbox.test.ts` sigue verde.

- [ ] **Q14** · Citas en pantalla. *Necesita: T44–T48*
  Con al menos 8 citas repartidas en dos días, dos doctores y dos salas:
  1. Día · Por doctor: cada cita en su columna; las horas sin atender,
     sombreadas; una ausencia se ve como «No atiende».
  2. Día · Por consultorio: la limpieza se ve tras cada cita.
  3. Filtro de doctor en Semana, Mes y Lista.
  4. Detalle: tipo de cita, doctor, consultorio. El título lleva doctor y
     consultorio.
  5. Como supervisor (sin llevar el chat): «Cambiar» doctor → lista solo a
     quien puede → elige → paso de aviso → la cita cambia de columna **sin
     recargar** (llega por SSE) en otra pestaña abierta.
  6. «Cambiar» consultorio: guarda sin paso de aviso.
  7. Mover: ofrece primero al mismo doctor.
  8. Bloquear el Consultorio 1 mañana de 9 a 11 → no se ofrece; con una cita
     dentro → el mensaje pide moverla.
  9. Ficha del contacto: cambiar y quitar el doctor habitual.
  10. Claro, oscuro, 390 px, y con 12 columnas (crea doctores de relleno).
  - **Evidencia**: capturas de cada punto.

- [ ] **Q15** · Cierre del hito H5. *Necesita: Q13, Q14, T61*
  1. Gate completo, con y sin banderas.
  2. Modo apagado: Citas se ve y funciona como antes (compara con capturas
     de `codex/coolify-deploy`).
  3. Conector de Google (mock): el evento creado lleva el título con doctor
     y consultorio; al reasignar, el título se actualiza.
  - **Evidencia**: gate, capturas, y el evento en el mock.

---

## Fase 8 · La cuenta del doctor [P1–P3] — hito H6

- [ ] **T49** [P1] · El rol `profesional` no ve nada que no sea suyo. *Necesita: T39*
  - **Qué hacer**: la tabla
    [plan § 7 «Auditoría del rol»](plan.md#auditoría-del-rol-profesional),
    fila por fila:
    1. `src/app/page.tsx` (hoy manda a `/onboarding` o a `/inbox`): antes de
       eso, si `esSoloProfesional(role)` → `redirect("/bookings")` cuando
       `profesionalesEnabled()`, y `redirect("/settings/account")` cuando no.
    2. Páginas `src/app/(app)/inbox/page.tsx`, `pipeline/page.tsx`,
       `contacts/page.tsx` y `results/page.tsx`: al principio, si
       `esSoloProfesional(session?.role)` → `redirect("/")` (la raíz decide
       el destino). `pipeline` y `contacts` hoy son síncronas y no leen la
       sesión: hazlas `async` y lee `getSessionOrNull()` de
       `src/lib/auth/session.ts`. En `inbox` la sesión puede ser `null`.
    3. `src/lib/nav.ts`, `appNavGroups` recibe una opción más,
       `profesionales?: boolean`. Con rol `profesional`: si
       `profesionales`, devuelve un solo grupo con
       `{ href: "/bookings", label: "Mis citas", icon: CalendarDays }` y
       `{ href: "/bookings/disponibilidad", label: "Mi disponibilidad", icon: ListChecks }`;
       si no, ningún grupo. `appNavGroups` se llama también desde
       `src/components/atajos-globales.tsx`: pásale lo mismo.
       `settingsSections` con ese rol: devuelve `[]`.
    4. `src/components/app-nav.tsx`: para ese rol no pintes el enlace
       «Equipo» (cerca de la línea 518 se muestra a todo el que no es
       propietario) ni la entrada «Ajustes» (`SETTINGS_ITEM`); deja el
       acceso a «Mi cuenta» (`/settings/account`), que está en ese mismo
       archivo. En `src/components/app-shell.tsx` no montes
       `TurnoPresencia` para ese rol.
    5. Rutas que hoy **no** miran el rol y deben responder 403 a este:
       `src/app/api/analytics/equipo/route.ts` (antes de calcular nada;
       `analytics/equipo.ts` daría alcance «organizacion» a un rol que no es
       `member` ni `supervisor`), `GET /api/quick-replies`,
       `GET /api/presencia`, `GET /api/pipeline/stages` y
       `GET /api/templates`. En cada una:
       `if (esSoloProfesional(session.role)) return apiError(403, "forbidden", "No disponible para esta cuenta");`.
    6. Recorre el resto de `GET` de `src/app/api`
       (`find src/app/api -name route.ts`, sin `dev/`, `bot/`, `webhooks/`,
       `auth/`). Por cada una anota en la prueba qué responde a este rol.
       Permitidas con 200: `health`, `events`, `branding/*`,
       `settings/appearance`, `calendar/availability`, `bookings` (las
       suyas) y las de `/api/agenda/*` de lectura. Cualquier otra que
       devuelva datos de conversaciones, mensajes, contactos, notas o
       pipeline: añádele la misma guarda.
  - **Prueba**: `tests/unit/profesionales-rol.test.ts` — `appNavGroups` con
    el rol y `profesionales`: exactamente dos entradas; sin `profesionales`:
    ninguna; `settingsSections` con el rol: `[]`; una tabla `it.each` con
    cada ruta del punto 5 → 403. El reparto de chats ya excluye al rol
    (`src/server/trabajo/reparto.ts:44` filtra por una lista de roles
    dentro de una consulta real): no se puede probar sin Postgres; lo cubre
    el guion E2E (T58).
  - **Hecho cuando**: el PR incluye la lista completa de rutas revisadas y
    qué responde cada una.

- [ ] **T50** [P1, C1] · Rol «Profesional» en Equipo y cuenta vinculada. *Necesita: T49, T15*
  - **Qué hacer**
    1. `src/lib/equipo.ts`: añade `"profesional"` a `rolesDeEquipo` y
       `profesional: "Profesional"` a `etiquetasDeRol`.
    2. `src/server/equipo/validacion.ts`: en el `superRefine`, rol
       `profesional` con `sedeIds` no vacío → error «Un profesional no lleva
       sedes: salen de su horario». Y si `!profesionalesEnabled()`, el rol
       no se acepta («Rol no disponible»).
    3. `src/components/settings/selector-ambito.tsx`: `ambitoCompleto` hoy
       exige ser propietario o tener alguna sede; añade que `profesional`
       con `sedeIds` vacío es válido (si no, el formulario nunca deja
       guardar). Al elegir ese rol, en vez de sedes: «No atiende chats. Sus
       sedes salen de su horario.».
    4. `src/components/settings/team-client.tsx`: el rol aparece en el
       selector **solo con la bandera** (pásala por prop desde la página).
       La etiqueta usa `vocabulario.profesional.uno`.
    5. `src/components/agenda/profesionales-client.tsx`: en el diálogo,
       `<select>` «Cuenta de acceso»: «Sin cuenta» + los miembros de rol
       `profesional` que no estén ya vinculados (`GET /api/settings/team`).
       **Solo el propietario** lo ve y lo cambia: esa ruta le devuelve a un
       supervisor únicamente a quienes comparten sede con él, y un
       profesional no tiene sedes. Para los demás: el nombre de la cuenta en
       texto y «La cuenta la vincula el propietario.». Ayuda: «Crea la
       cuenta en Equipo con el rol {Profesional}.».
  - **Prueba**: en `tests/unit/equipo-capacidades.test.ts` (es la que
    importa `ambitoEquipoSchema`), añade los dos casos del punto 2.
  - **Hecho cuando**: una cuenta vinculada entra y cae en «Mis citas».

- [ ] **T51** [P2] · «Mis citas». *Necesita: T50, T42*
  - **Qué hacer**
    1. `src/server/agenda/queries.ts`: cuando el actor es
       `esSoloProfesional`, `toListItem` anula lo que no le corresponde.
       `BookingListItem` no trae teléfono; lo que sí hay que quitar es:
       `conversationId: null`, `linkDelivery: null`, `canManageLink: false`,
       `reconnectGoogle: false` y `puedoGestionar: false`. Se quedan: `id`,
       `kind`, `status`, las horas, los títulos, `contact` (`{ id, name }`),
       `notes`, `meetingLink`, `sede`, `profesional`, `sala` y `servicio`.
    2. `GET /api/bookings/{id}` para ese rol: sin `envios`, `avisos` ni
       `recordatoriosActivos`.
    3. `src/app/(app)/bookings/page.tsx`: para ese rol, renderiza
       `<MisCitas />` en lugar del calendario completo.
    4. `src/components/bookings/mis-citas.tsx`: lista por día (hoy y los
       próximos 7; flechas para moverse), cada cita con hora, cliente,
       servicio, sala y nota, y dos botones «Asistió» / «No asistió»
       (`PATCH` `status` con `realizada` / `no_show`), habilitados desde la
       hora de inicio. Sin mover ni
       cancelar. Vacío: «No tienes citas este día.». Si la cuenta no tiene
       perfil vinculado (`GET /api/agenda/mi-perfil` → `null`): «Tu cuenta
       aún no está vinculada. Pídeselo a quien administra la agenda.».
    5. Ruta `src/app/api/agenda/mi-perfil/route.ts`.
  - **Prueba**: `tests/unit/profesionales-mis-citas.test.ts` — el elemento
    para ese rol trae `conversationId: null` y `linkDelivery: null` (compara
    con `toEqual` contra el objeto esperado completo, para que un campo
    nuevo rompa la prueba); `status` sobre una cita ajena → 403/404.
  - **Hecho cuando**: en la pestaña Red del navegador, ninguna respuesta
    trae un teléfono ni un id de conversación (`cv_…`).

- [ ] **T52** [P3] · «Mi disponibilidad». *Necesita: T22, T51*
  - **Qué hacer**: `src/app/(app)/bookings/disponibilidad/page.tsx`:
    bandera → `notFound()`; lee `perfilDelActor`; sin perfil, el mismo
    mensaje de la T51; con perfil, `<HorarioProfesional profesionalId={perfil.id} />`.
    Quien **no** es de rol `profesional` y entra aquí: `redirect("/settings/profesionales")`.
  - **Prueba**: la cubre Q17.
  - **Hecho cuando**: el doctor guarda un cambio sin citas y aplica al
    instante.

- [ ] **Q16** · Privacidad de la cuenta del doctor, por API. *Necesita: T49–T51*
  Con la sesión de `ruiz075` (cookie en `curl`):
  1. Pide **cada** ruta `GET` de `src/app/api` (saca la lista con
     `find src/app/api -name route.ts`, quitando `dev/`, `bot/`, `webhooks/`
     y `auth/`). Para las que llevan `[id]`, usa ids reales de otra sesión
     (una conversación, un contacto, un mensaje, una cita de otro doctor).
  2. Anota el código de cada una. Esperado: 200 solo en `health`, `events`,
     `branding/*`, `settings/appearance`, `settings/vocabulario`, su cuenta,
     `calendar/availability`, `bookings` (las suyas), `agenda/mi-perfil`,
     las lecturas de catálogo y su horario. Todo lo demás: 403 o 404, o
     lista vacía.
  3. Busca en **todas** las respuestas 200 las cadenas de un teléfono de
     prueba (`57300000750`) y de un `cv_`: no deben aparecer.
  4. SSE: abre `/api/events` con su sesión, y desde otra sesión manda un
     mensaje a un chat y mueve una cita ajena y una suya → solo llega el
     `booking.updated` de la suya.
  5. `PATCH` `cancel` y `reschedule` sobre su propia cita → 403.
  - **Evidencia**: la tabla completa ruta → código, y la búsqueda del
    punto 3.

- [ ] **Q17** · La cuenta del doctor en pantalla — hito H6. *Necesita: T52, Q16*
  1. Entra como `ruiz075`: cae en «Mis citas». El menú tiene dos entradas,
     más el acceso a «Mi cuenta»; no hay «Ajustes», «Equipo» ni el control
     de turno.
     Escribir `/inbox`, `/contacts`, `/pipeline`, `/results` en la barra →
     vuelve a «Mis citas».
  2. Marca «Asistió» → el contacto queda con ella como habitual (míralo con
     el propietario).
  3. «Mi disponibilidad»: añade sábado 08–10 (aplica ya, y el supervisor lo
     ve en `GET /api/agenda/pendientes` como `cambio_aplicado`); quita el
     lunes por la tarde con una cita dentro → «Pendiente del supervisor».
  4. Una cuenta de rol Profesional **sin** vincular: ve el mensaje, no un
     error.
  5. `PROFESIONALES` apagada (con `AGENDA` encendida): en Equipo no existe
     el rol; una cuenta que ya lo tenía entra, cae en «Mi cuenta» y su menú
     no tiene entradas de citas (sin romperse).
  - **Evidencia**: capturas.

---

## Fase 9 · Solicitudes, pendientes y avisos [S4–S7] — hito H7

- [ ] **T53** [S2–S4] · Resolver una solicitud: servidor y rutas. *Necesita: T21, T22, T42*
  - **Qué hacer**
    1. En `solicitudes.ts`: `listarSolicitud`, `aprobarSolicitud`,
       `rechazarSolicitud`, `retirarSolicitud`
       ([plan § 8](plan.md#solicitudests); `SolicitudDto` en
       [contrato § 2.7](contracts/agenda-profesionales.md#27-solicitudes-de-cambio)).
       - `puedoAprobar`: `agenda.operar` y **todas** las citas afectadas en
         sus sedes (y, si no hay afectadas, alguna sede de las franjas
         tocadas).
       - `puedoRetirar`: es el autor, o `puedoAprobar`.
       - `aprobar`: recalcula afectadas (si quedan → devuelve
         `{ resultado: "citas_sin_resolver", afectadas: n }`) → en una
         transacción: reemplaza franjas (si es de horario) y
         `estado = 'aprobada'`,
         `resuelta_por_user_id`, `resuelta_at`, y resuelve los pendientes con
         ese `solicitud_id` → **después** de la transacción, si es de
         ausencia, `createBlock` (usa su propia conexión) → publica
         `agenda.pendientes`.
       - `rechazar` / `retirar`: cambian el estado y resuelven los
         pendientes. No tocan citas ya movidas.
       - `resumen`: usa `resumenDePropuesta`, que ya existe desde la T21.
       - Sustituye la `solicitudPendienteDe` provisional de la T21 para que
         calcule `puedoAprobar` y `puedoRetirar` de verdad.
    2. Rutas `src/app/api/agenda/solicitudes/[id]/route.ts` (GET, PATCH).
    3. En `horario-profesional.tsx`: activa «Retirar solicitud» (`PATCH`
       `retirar`, y recarga).
  - **Prueba**: `tests/unit/profesionales-solicitudes.test.ts` — aprobar con una cita aún afectada →
    `citas_sin_resolver` con su número; aprobar sin afectadas → aplica y resuelve
    pendientes; rechazar deja las franjas como estaban; retirar por otro
    doctor → `sin_permiso`; segunda aprobación → `ya_resuelta`.
  - **Hecho cuando**: tras rechazar, las horas vuelven a ofrecerse (lo
    comprueba Q18).

- [ ] **T62** [C6] · Baja de un doctor: su solicitud y su cuenta. *Necesita: T53, T50*
  - **Qué hacer**
    1. En `solicitudes.ts`: saca de `retirarSolicitud` una función
       `cerrarSolicitudAbierta(tx, { organizationId, profesionalId, userId })`
       que, **dentro de la transacción que recibe**, pone en `retirada` la
       solicitud `pendiente` de ese profesional (`resuelta_por_user_id`,
       `resuelta_at`) y resuelve los `pendiente_agenda` con ese
       `solicitud_id`. Devuelve `true` si había una. `retirarSolicitud` pasa
       a usarla (su comprobación de permiso se queda donde está).
    2. En `profesionales.ts`, `editarProfesional`, rama `activo: false` (la
       transacción de la T09): llama a `cerrarSolicitudAbierta`. Si devolvió
       `true`, publica `agenda.pendientes` **después** de la transacción.
    3. `src/server/equipo/baja-miembro.ts`, `retirarMiembro`: justo antes
       del `tx.update(member).set({ retiradoAt: …` añade
       `await tx.update(schema.profesional).set({ memberId: null }).where(scoped(schema.profesional.organizationId, organizationId, eq(schema.profesional.memberId, memberId)));`.
       No mira la bandera: sin perfiles vinculados no cambia ninguna fila.
    4. `src/components/agenda/profesionales-client.tsx`: en la fila de un
       profesional **inactivo** que tiene `cuenta`, texto de ayuda: «Su
       cuenta ({cuenta.nombre}) ya no ve citas. Para que no pueda entrar, el
       propietario la desactiva en Ajustes → Equipo.», con enlace a
       `/settings/team`.
  - **Prueba**: en `tests/unit/profesionales-catalogo-api.test.ts` —
    desactivar a un profesional con una solicitud abierta la deja
    `retirada`. El punto 3 no lleva prueba unitaria: hoy ninguna ejecuta
    `retirarMiembro` de verdad (`tests/unit/bajas-sedes-equipo.test.ts`
    sustituye el módulo entero). Lo comprueba Q19 paso 5 («Sin cuenta»).
  - **Hecho cuando**: la cuenta de un doctor desactivado entra y «Mis citas»
    muestra el aviso de cuenta sin vincular (T51).

- [ ] **T54** [S5–S7] · Pendientes: avisar y citas sin doctor. *Necesita: T20, T42*
  - **Qué hacer**, en `pendientes.ts`:
    1. `avisarDesdePendiente`: solo `avisar_cliente` abierto y visible para
       el actor. Llama a `avisarCambioDeCita` con el `aviso` y el
       `anteriorUtc` del `detalle`. Resultado con `estado: "enviado"` →
       resuelve el pendiente y devuelve `{ estado: "enviado", motivo: null }`.
       Cualquier otro `estado` (`omitido`, `fallido`, `ya_reclamado`…) → lo
       deja abierto y devuelve `{ estado: "no_enviado", motivo }`.
    2. `avisoDisponible` en `listarPendientes`: `true` solo si
       `disponibilidadDeAvisos` dice que ese tipo está disponible **y** no
       existe ya un envío para esa cita, ese tipo y ese horario. Un envío
       solo se intenta una vez por clave (`reclamarEnvio` en
       `src/server/recordatorios/envio.ts:79-90` hace
       `INSERT … ON CONFLICT DO NOTHING`): si ya hubo un intento, un segundo
       siempre responde `ya_reclamado`, así que el botón no debe ofrecerse.
       Consulta `envio_cita` con las mismas columnas de esa clave. (Una
       consulta por pendiente está bien: son pocos; limita la lista a 100.)
    3. `citasSinProfesional`: con `modoProfesional` y `agenda.operar`,
       cuenta las citas futuras `agendada`, `session`, no de prueba, sin `profesional_id`, en las sedes del actor. Súmalo en `contarPendientes`.
       `citasDeInactivos`: con `agenda.operar` (con el modo encendido o
       apagado), las mismas condiciones pero con `profesional_id` de un
       profesional con `activo = false` (`innerJoin` a `profesional`).
       Súmalo también.
    4. La ruta `PATCH …/pendientes/{id}` acepta `"avisar"`.
  - **Prueba**: en `tests/unit/profesionales-pendientes.test.ts` — avisar
    con resultado `enviado` resuelve; con `omitido` no, y responde
    `no_enviado`; un pendiente con un envío previo tiene
    `avisoDisponible: false`; avisar un `cambio_aplicado` → 422; `citasSinProfesional` y
    `citasDeInactivos` son 0 para un operador; una cita futura de un
    profesional inactivo cuenta 1 para el propietario.
  - **Hecho cuando**: avisar dos veces el mismo pendiente no envía dos
    mensajes (la segunda responde 404: ya está resuelto).

- [ ] **T55** [S5, S7] · Pendientes en pantalla y contador en el menú. *Necesita: T54, T45*
  - **Qué hacer**
    1. `src/components/agenda/pendientes-panel.tsx`: carga
       `GET /api/agenda/pendientes`; se vuelve a cargar con el evento
       `agenda.pendientes` (`useEvents`). Sigue el mockup I:
       - `solicitud_cambio`: «{resumen}» · «{n} citas afectadas» · botón
         «Resolver» (abre la T56).
       - `avisar_cliente`: «{resumen}» · botones «Enviar aviso por WhatsApp»
         (solo con `avisoDisponible`; si no, el texto «Sin plantilla
         aprobada»), «Abrir chat» (solo con `conversationId`; enlace a
         `/inbox?conversation={conversationId}`, como el resto de la app) y
         «Ya le avisé» (`resolver`).
       - `cambio_aplicado`: «{resumen}» · «Entendido» (`resolver`).
       - Si `citasSinProfesional > 0`: fila fija arriba «{n} citas sin
         {profesional}» · «Ver», que cierra el panel y pone la vista Lista
         con el filtro «Sin {profesional}» de la T45.
       - Si `citasDeInactivos > 0`: otra fila fija «{n} citas de
         {profesionales} que ya no atienden» · «Ver», igual con el filtro
         «Ya no atienden». Debajo: «Pásalas a otro {profesional} o
         cancélalas.».
       - Vacío: «Nada pendiente.».
    2. `calendar-toolbar.tsx`: botón «Pendientes» con el número (oculto si
       es 0 y no hay nada). Abre el panel como `<dialog>` nativo (ejemplos:
       `src/components/inbox/mover-sede.tsx`, `agendar-hilo.tsx`; el
       `booking-drawer` no sirve de modelo: es un `<aside role="dialog">`).
    3. Menú: en `src/lib/nav.ts`, `NavItem` gana
       `contador?: "pendientes"`; ponlo en la entrada «Citas» cuando
       `profesionales` está encendida (nueva opción de `appNavGroups`). En
       `src/components/app-nav.tsx`, pinta ese contador con el mismo estilo
       que el de no leídos, que se dibuja en **dos** sitios del archivo
       (menú ancho y menú compacto): los dos. Pide
       `GET /api/agenda/pendientes/cuenta` al montar y con cada evento
       `agenda.pendientes`.
  - **Prueba**: en `tests/unit/nav.test.ts` — «Citas» lleva
    `contador: "pendientes"` solo con la opción; nunca para el rol
    `profesional`.
  - **Hecho cuando**: el número baja solo al resolver, en otra pestaña.

- [ ] **T56** [S4] · Resolver una solicitud (pantalla). *Necesita: T53, T46, T55*
  - **Qué hacer**: `src/components/agenda/resolver-solicitud.tsx`, mockup F.
    Props `{ solicitudId, onCerrar }`. Carga
    `GET /api/agenda/solicitudes/{id}`.
    1. Cabecera: «{Profesional} pide: {resumen}» y quién y cuándo.
    2. Una tarjeta por cita afectada: cliente, servicio, hora. Dentro:
       - «Qué hacer»: «Mover» (abre `selector-horario` como en la T46),
         «Pasar a otro {profesional} a la misma hora» (lista de
         `GET /api/bookings/{id}/opciones`; deshabilitado con «nadie puede»
         si está vacía) o «Cancelar».
       - «Cómo se avisa»: las tres opciones de la T46, con la misma
         preselección (`avisoDeEntrada`; recibe `avisosAutomaticos` por prop
         desde `bookings-client.tsx`).
       - Botón «Aplicar» → el `PATCH` de esa cita → la tarjeta pasa a
         «Resuelta» y se vuelve a pedir la solicitud (la cita ya no está en
         `afectadas`).
    3. Pie: «Aprobar cambio» (deshabilitado mientras `afectadas.length > 0`,
       con el texto «Faltan {n} citas»), «Rechazar» (pide confirmación:
       «El horario queda como estaba. Las citas ya movidas no se
       deshacen.»).
    4. Sin `puedoAprobar`: solo lectura, con «Lo resuelve quien supervisa
       la sede.».
  - **Prueba**: la cubre Q18.
  - **Hecho cuando**: aprobar cierra el diálogo y el pendiente desaparece.

- [ ] **Q18** · Una solicitud de principio a fin. *Necesita: T53–T56*
  0. Antes de empezar: retira o resuelve lo que dejaron las `Q` anteriores
     (la solicitud de Q17.3, los pendientes de Q13) y anota el contador.
     Las plantillas de Q13.4 deben seguir aprobadas.
  1. Como `ruiz075`: quita el lunes por la **mañana** (08:00–12:00), con
     **dos** Valoraciones dentro: una a las 10:00 con Gómez libre a esa hora
     y otra a las 11:00 con Gómez ocupado (agéndale antes una cita a las
     11:00). Gómez atiende los lunes de 08:00 a 13:00 en Poblado.
  2. Antes de resolver: pide horas del lunes por la mañana (panel y cerebro)
     → la Dra. Ruiz **ya no se ofrece** ahí (S3).
  3. Como supervisor de Poblado: el contador sube en 1. Abre «Resolver».
     «Aprobar» está apagado.
  4. Cita de las 10:00: «Pasar a otro doctor» → Gómez → «lo envía el CRM»
     (con la plantilla aprobada) → llega el mensaje al wa-mock con el nombre
     de Gómez.
  5. Cita de las 11:00: «Pasar a otro doctor» está deshabilitado («nadie
     puede»). «Mover» → otra hora de la Dra. Ruiz → «Recepción habla» →
     aparece un pendiente `avisar_cliente`.
  6. «Aprobar» se enciende → aprobar → el horario cambia y el pendiente de
     solicitud desaparece para todos.
  7. Como operador: ve el `avisar_cliente`; «Enviar aviso por WhatsApp» →
     sale la plantilla de reprogramación → el pendiente se resuelve.
  8. Repite el punto 1 y **rechaza**: el horario queda igual y las horas
     vuelven a ofrecerse.
  9. Repite y **retira** como la doctora.
  10. Ausencia con una cita dentro → mismo flujo.
  - **Evidencia**: capturas por paso y los cuerpos del wa-mock.

- [ ] **Q19** · Avisos automáticos y casos límite — hito H7. *Necesita: Q18, T62*
  1. Enciende «Enviar los avisos de cambio sin preguntar»: al cancelar una
     cita, «lo envía el CRM» viene marcado.
  2. El wa-mock acepta siempre un envío válido (el `failed` de Meta llega
     después, por webhook). Para ver el camino «no salió»: quita la
     plantilla de cancelación de los ajustes de recordatorios y cancela con
     «lo envía el CRM» por API (`aviso: "crm"`) → `aviso.estado` es
     `omitido`, la cita se cancela igual y aparece el pendiente, **sin**
     botón de enviar. Vuelve a poner la plantilla.
  3. Reasigna dos veces la misma cita a la misma hora (A → B → A): el
     segundo aviso no se envía (`ya_reclamado`) y queda un pendiente. Es el
     límite conocido del plan § 9.
  4. Cita de antes de la feature (insértala sin doctor ni servicio): aparece
     en «citas sin doctor» y no tiene «Cambiar». Es lo esperado: esas citas
     se cancelan y se vuelven a agendar desde el chat. Anótalo en el PR; si
     el dueño quiere asignarles doctor sin reagendar, es una tarea nueva.
  5. **Un doctor deja la clínica** (C6). Deja a la Dra. Pérez con dos citas
     por venir y una solicitud de cambio abierta. Como supervisor, en
     Ajustes → Doctores pulsa «Desactivar»:
     - sale el diálogo con «2 citas por venir»; confirma;
     - `GET /api/bot/context` (curl del quickstart § 3) ya no la trae en
       `agendas`, y pedir horas con su `agendaId` responde
       `motivoVacio: "profesional_no_apto"`;
     - su solicitud quedó `retirada` y su pendiente desapareció;
     - Pendientes muestra «2 citas de doctores que ya no atienden» → «Ver»
       abre la Lista con las dos;
     - pasa una a otro doctor (con aviso) y cancela la otra → la fila
       desaparece sola;
     - entra con la cuenta de la Dra. Pérez: «Mis citas» dice que la cuenta
       no está vinculada;
     - como propietario, en Ajustes → Equipo: «Desactivar» → «Confirmar
       baja»; después «Eliminar del equipo», escribe su nombre y «Confirmar
       eliminación». En Doctores, su fila dice «Sin cuenta»;
     - «Activar»: vuelve a ofrecerse con el horario que tenía.
  6. Gate completo.
  - **Evidencia**: capturas y gate.

---

## Fase 10 · Guiones E2E y documentación — hito H8

- [ ] **T57** · Guion E2E, primera mitad. *Necesita: Q12*
  - **Qué hacer**: `scripts/e2e-profesionales.mjs`. Copia de
    `scripts/e2e-recordatorios.mjs` la cabecera, el candado «solo local»,
    `ok`, `until`, `nuevaSesion`, `api` y la preparación (registro del
    propietario, WhatsApp contra el wa-mock, agenda en `America/Bogota`).
    Si `PROFESIONALES` no está encendida, el guion falla al empezar con un
    mensaje claro. Una `async function seccionX()` por bloque:
    1. `seccionCatalogo`: crea por API los datos del quickstart § 2 y
       comprueba los errores `duplicado`, `con_citas` y el permiso del
       operador.
    2. `seccionModo`: el interruptor no enciende sin catálogo y sí con él.
    3. `seccionMotor`: los casos 1 a 7 de Q09, por
       `GET /api/calendar/availability`.
    4. `seccionCarrera`: 5 rondas de dos `POST /api/bot/bookings`
       simultáneos (`Promise.all`) sobre la misma hora con una sola sala
       libre → siempre `[201, 409]`, y `select count(*)` = 1.
    5. `seccionCerebro`: los pasos 1 a 9 de Q12, con `X-API-Key`.
    6. `seccionLaboratorio`: M6.
  - **Prueba**: el propio guion. Sale con código distinto de cero si falla
    un `ok`.
  - **Hecho cuando**: corre dos veces seguidas en verde sobre bases nuevas.

- [ ] **T58** · Guion E2E, segunda mitad. *Necesita: T57, Q19*
  - **Qué hacer**, en el mismo archivo:
    1. `seccionRol`: crea la cuenta de la doctora, la vincula, y repite por
       API los puntos 1 a 3 y 5 de Q16 (lista de rutas fija en el guion).
       Además, con `psql` desde el guion: tras entrar 3 mensajes nuevos de
       clientes, ninguna conversación queda asignada al miembro de rol
       `profesional` (el reparto lo excluye).
    2. `seccionSolicitud`: Q18, pasos 1 a 8, por API (más una pasada en
       navegador que abre «Resolver» y aprueba).
    3. `seccionAvisos`: Q13 pasos 3 a 6 y Q19 paso 2.
    4. `seccionPantallas` (Playwright): Ajustes → Doctores, Consultorios,
       Tipos de cita; Citas por doctor y por consultorio; agendar desde un
       chat eligiendo tipo y doctor; «Mis citas». Con `CAPTURAS_DIR`, guarda
       capturas en claro, oscuro y 390 px.
    5. `seccionSede`: O1 (otra sede) y que el recordatorio usa la dirección
       de la sede.
  - **Prueba**: el propio guion.
  - **Hecho cuando**: imprime el total de comprobaciones y `0 FAIL`.

- [ ] **T59** · Guion «sin bandera», guion en prosa y comandos. *Necesita: T58*
  - **Qué hacer**
    1. `scripts/e2e-profesionales-sin-bandera.mjs` (copia la forma de
       `scripts/e2e-recordatorios-sin-agenda.mjs`): con `AGENDA=on` y sin
       `PROFESIONALES`, comprueba 404 en una ruta de cada grupo de
       `/api/agenda/*` y en `/api/settings/vocabulario`;
       `features.profesionales === false`; el contexto y las horas del
       cerebro **no** traen ninguna llave nueva; agendar y mover por el
       cerebro funciona como en la 015 (dos citas a la misma hora → 409);
       el supervisor cancela una cita de su sede (A6).
    2. `package.json`: `"test:e2e:profesionales"` y
       `"test:e2e:profesionales:sin-bandera"`, con la forma de los de
       recordatorios (leen `.env`; para otro archivo se llama al guion con
       `node --env-file=…`, como en el quickstart § 6).
    3. `tests/e2e/us-profesionales.md`: el guion en prosa, una sección por
       historia de la spec, con el mismo formato que
       `tests/e2e/us-recordatorios.md`.
  - **Prueba**: los dos guiones.
  - **Hecho cuando**: el guion «sin bandera» falla si se corre con la
    bandera encendida (candado al empezar).

- [ ] **T60** [P] · Documentación. *Necesita: T58*
  - **Qué hacer**
    1. `CLAUDE.md`, tabla «Quieres cambiar… | Toca…»: una fila «Doctores,
       consultorios y tipos de cita (agenda por profesional)» →
       `src/server/agenda/profesionales/` — tras las banderas `AGENDA` +
       `PROFESIONALES`. `AGENTS.md`: su mapa es una tabla **por carpeta**
       (mira la fila de `recordatorios/`): añade la de
       `agenda/profesionales/` con ese estilo, y `profesionales` a la lista
       de `features` de `/api/health` que el archivo documenta.
    2. `docs/agenda-profesionales.md` (nuevo): guía para quien opera — qué
       es cada cosa, en qué orden se carga, qué exige el interruptor, cómo
       se resuelve una solicitud, qué ve el doctor, qué hacer si la base no
       admite `btree_gist` (el bloque SQL del data-model § 4 con un usuario
       administrador).
    3. `README.md`: no tiene una lista de módulos opcionales; añade un
       párrafo en la sección donde se explica la agenda (`AGENDA`), con la
       bandera nueva y el enlace a la guía.
    4. `CHANGELOG.md`: entrada con lo que cambia para una instancia que
       **no** enciende la bandera (nada, salvo: el supervisor opera las
       citas de sus sedes; las sedes tienen dirección y enlace; el mínimo
       de «cada cuánto» baja a 5).
    5. `specs/068-…/spec.md`: nota de enmienda al final, con enlace a la
       075 (busca la carpeta con `ls specs | grep 068`).
    6. `specs/070-recordatorios-de-cita/spec.md`: nota de enmienda (agenda
       por profesional; cuarta plantilla; orden de «Ubicación»).
    7. `specs/README.md`: en la fila de la 075, cambia «Diseño, sin
       implementar.» por el estado real.
  - **Prueba**: abre cada enlace relativo que añadiste y comprueba que el
    archivo existe.
  - **Hecho cuando**: alguien que no estuvo en el proyecto puede configurar
    una clínica leyendo solo `docs/agenda-profesionales.md`.

- [ ] **Q20** · Los guiones y las regresiones. *Necesita: T59*
  En bases nuevas, con el Chromium en caché:
  1. `node --env-file=.env.e2e-075 scripts/e2e-profesionales.mjs` → verde.
  2. `scripts/e2e-profesionales-sin-bandera.mjs`, con la app arrancada sin
     la bandera (quickstart § 6) → verde.
  3. Regresión con las dos banderas encendidas y el interruptor apagado:
     `e2e-calendario`, `e2e-citas-meet`, `e2e-recordatorios`, `e2e-bajas`,
     `e2e-roles-sedes`, `e2e-selftest` → verdes. Cada guion crea su propia
     cuenta: **una base nueva por guion**, con la app reiniciada contra esa
     base (quickstart § 5).
  4. Revisa las capturas de `CAPTURAS_DIR` a ojo: nada cortado, contraste
     correcto en oscuro.
  - **Evidencia**: la última línea de cada guion y la carpeta de capturas.

- [ ] **Q21** · Definición de Hecho — hito H8. *Necesita: Q20, T60*
  1. `pnpm typecheck && pnpm lint && pnpm build && pnpm test`, tres veces:
     sin banderas; con `AGENDA=on`; con `AGENDA=on PROFESIONALES=on`.
  2. Repasa la tabla «Historias y criterios» de la [spec](spec.md): por cada
     ID (C1…N3), anota qué `Q` o qué sección del guion lo demuestra. Si
     alguno queda sin evidencia, **no** está hecho.
  3. Repasa los anti-objetivos de la spec: uno por uno, cómo se comprobó
     que no ocurre.
  4. La rama `075-agenda-por-profesional` está al día con
     `codex/coolify-deploy` (sin conflictos) y la migración sigue siendo la
     `0047` (si entró otra antes, renumera y vuelve a generar).
  - **Evidencia**: la tabla historia → evidencia, en el PR final.

---

## Fase 11 · Salida a Oral 10 — hito H9

Cada paso que toca producción lo **confirma el dueño** antes de hacerse.

- [ ] **O03** · Respaldo y despliegue con el interruptor apagado. *Necesita: Q21, O01*
  1. Respaldo de la base de Oral 10 desde Coolify; anota la hora.
  2. Fusiona `075-agenda-por-profesional` en `codex/coolify-deploy` y haz
     push a los dos remotos (`vocero` y `origin`), como dice la memoria del
     proyecto. Nunca con `--force`.
  3. En Coolify, añade `PROFESIONALES=on` (variable de ejecución) y
     despliega.
  4. `/api/health` → `features.profesionales: true`. Agenda una cita de
     prueba como hoy: nada cambió.
  - **Evidencia**: hora del respaldo, commit desplegado, salida de `health`.

- [ ] **O04** · Las restricciones existen en producción. *Necesita: O03*
  1. En los logs del arranque, busca `075:` (el `WARNING` de la migración).
  2. En la base: la consulta de [quickstart § 1](quickstart.md#1-entorno-local)
     debe devolver las dos restricciones.
  3. Si faltan: ejecuta el bloque `DO $$ … $$` del data-model § 4 con el
     usuario administrador de la base y repite el punto 2.
  - **Evidencia**: las dos filas.

- [ ] **O05** · Cargar la clínica. *Necesita: O04*
  Datos que **da la clínica** (pídelos antes): doctores con sus
  especialidades y el orden en que se ofrecen; el horario semanal de cada
  uno; los tipos de cita con su duración y cuáles puede agendar el agente;
  los minutos de limpieza; cada cuánto empiezan las citas; dirección y
  enlace de Maps de la sede.
  1. Ajustes → Agenda → Palabras: «Clínica».
  2. Sedes: dirección y enlace.
  3. Especialidades, doctores, 2 consultorios, tipos de cita (uno «por
     defecto»: la valoración).
  4. Horario de cada doctor. Revisa el aviso «fuera del horario».
  5. Cuentas de rol Profesional para los doctores que la quieran, y
     vincúlalas.
    6. **No** enciendas el interruptor todavía.

  **Primero con datos ficticios.** Antes de pedirle nada a la clínica, carga
  doctores, horarios y cuentas de prueba y recorre O08 con ellos. Antes de
  cargar los datos reales: cancela las citas de prueba, desactiva los
  doctores, consultorios y tipos de cita de prueba (quedan ocultos tras
  «Ver inactivos»; o renómbralos y reutilízalos para los reales) y, en
  Ajustes → Equipo, desactiva y da de baja las cuentas de prueba.
  - **Evidencia**: capturas de las cuatro pantallas, sin datos de pacientes.

- [ ] **O06** · Plantilla «misma hora, otro doctor». *Necesita: O03*
  1. Ajustes → Agenda → recordatorios: crea la plantilla sugerida
     `cita_cambio_profesional` y envíala a Meta.
  2. Cuando Meta la apruebe, pulsa «Actualizar estado» en ese bloque (o
     «Actualizar desde Meta» en Ajustes → Plantillas) y comprueba que queda
     listo. Mientras tanto, ese aviso va a recepción.
  - **Evidencia**: estado de la plantilla.

- [ ] **O07** · Nea con profesional, servicio y lugar. *Necesita: O02*
  1. Cuando el proyecto Nea publique la imagen, cambia la etiqueta en
     `integraciones/nea/Dockerfile` (un commit propio) y despliega.
  2. Actualiza el perfil del agente de Oral 10 si menciona doctores a mano:
     esa información ahora llega del CRM.
  - **Evidencia**: etiqueta desplegada y `/health` de Nea.

- [ ] **O08** · Encender y probar en vivo. *Necesita: O05, O06, O07*
  1. Elige una hora de poco movimiento. Enciende «Agendar por doctor».
  2. Por WhatsApp real, desde un número de prueba: pide una cita → el
     agente ofrece horas y dice con quién → confirma → el mensaje trae la
     sede, la dirección y el enlace.
  3. Pide un doctor por su nombre. Pide un tratamiento que solo agenda
     recepción → el agente pasa el chat.
  4. En Citas: la cita está en la columna de su doctor, con consultorio.
  5. Reasigna la cita de prueba con aviso por el CRM (si la plantilla ya
     está aprobada) y cancélala.
  6. **Vuelta atrás**, si algo falla: apaga el interruptor. Las citas
     creadas conservan su doctor; la agenda vuelve a la de siempre. No hace
     falta redesplegar.
  - **Evidencia**: capturas del chat y de Citas.

- [ ] **O09** · Cierre — hito H9. *Necesita: O08*
  1. Una semana después: revisa Pendientes (¿quedan avisos sin atender?),
     los logs (`23P01` inesperados, errores de `[075]`) y pregunta a
     recepción qué les estorba.
  2. Anota lo aprendido en `specs/075-agenda-por-profesional/seguimiento-oral-10.md`.
  - **Evidencia**: el archivo de seguimiento.

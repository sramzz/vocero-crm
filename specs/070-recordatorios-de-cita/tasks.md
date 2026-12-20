# Tareas 070 — Desarrollo, verificación y QA

[Historias](spec.md) · [Plan, contratos y firmas](plan.md) · [Por qué (ADR-003)](../../docs/adr-003-recordatorios-por-barrido.md)

> **Estado (19 dic 2026): hecha.** Las 28 tareas (D01–Q03) están unidas en `codex/coolify-deploy` desde el 5 de diciembre y desplegadas en Oral 10. Casillas marcadas el 19 de diciembre tras comprobar, tarea por tarea, que sus archivos, pruebas, secciones del guion E2E y commits existen. La «Lista común de verificación» de abajo es una plantilla por PR: por eso queda sin marcar. Los cabos sueltos que dejó la revisión final están diseñados en la 072, sin construir.

## Cómo se trabaja

Tres roles por tarea. Nadie verifica ni prueba su propio trabajo.

- **Desarrollo.** Toma una tarea cuyas dependencias estén hechas, en una rama `070/<ID>-<nombre-corto>`. Sigue los pasos en orden: primero la prueba (debe fallar), luego el código (debe pasar), luego el gate. Usa EXACTAMENTE los nombres y firmas de [plan.md §4](plan.md#4-módulos-y-firmas): otra persona está escribiendo la tarea vecina contra esos nombres. Si algo del plan no cierra, pregunta al líder; no inventes otra firma. Abre el PR con el ID en el título (`070 P02 · planificador`) y pega la salida del gate.
- **Verificación.** Lee el PR contra su tarea con la lista «Verificar» de la tarea y la lista común de abajo. Corre en local `pnpm test <archivo de prueba>` y el gate. Aprueba o devuelve con la casilla que falla. No prueba la UI: eso es de QA.
- **QA.** Con la app viva y los mocks (ver «Preparación»), reproduce la «Prueba de aceptación» de la tarea y anota: SHA, actor, pasos, resultado esperado y observado, IDs sintéticos. Un fallo vuelve a Desarrollo con esa evidencia.

**Lista común de verificación (toda tarea):**

- [ ] Solo cambian los archivos listados en la tarea (más `drizzle/meta/*` si hay migración).
- [ ] Las firmas coinciden con [plan.md §4](plan.md#4-módulos-y-firmas), letra por letra.
- [ ] Las pruebas listadas existen con esos nombres y esas aserciones; fallaban antes del cambio (pedir la salida en rojo en el PR).
- [ ] Toda query nueva usa `scoped(...)` con `organization_id`; todo input nuevo pasa por Zod.
- [ ] Ningún camino nuevo envía por WhatsApp una cita o conversación `is_test`.
- [ ] Ningún `console.*` nuevo escribe nombres, teléfonos, textos de mensaje ni tokens (solo IDs y códigos).
- [ ] Gate en verde: `pnpm typecheck && pnpm lint && pnpm build && pnpm test`.

**Estimación:** medio día por tarea; un día para P02, R03, R08 y A03.

## Preparación (QA y E2E)

1. `.env` con `AGENDA=on`, `WA_MOCK_ENABLED=true`, `META_GRAPH_BASE_URL` apuntando a wa-mock y `OPENROUTER_BASE_URL` a ai-mock, como indica `specs/001-vocero-core/quickstart.md`. `pnpm db:migrate && pnpm dev`.
2. Organización de prueba **A** (trabajo) y **B** (control). En A: sedes **Centro** (predeterminada) y **Norte**; zona horaria de la agenda `America/Bogota`; un propietario y un operador.
3. Contactos de A, creados escribiendo por `POST /api/dev/wa-mock/inbound`: **Ana Pérez** (WhatsApp), **+57 300 000 0000** (nombre = teléfono) y **Smarketing Digital**. Un contacto de Instagram si el mock de canales está disponible.
4. Plantillas: crear desde Ajustes → Plantillas (o con «Crear plantilla sugerida» cuando exista R08) y aprobarlas con `POST /api/dev/wa-mock/template-status`.
5. Correr un barrido a una hora dada: `curl -X POST $APP_BASE_URL/api/dev/recordatorios/barrer -H 'content-type: application/json' -d '{"ahora":"2026-12-10T15:00:00Z"}'` (existe desde R04).
6. Ver lo enviado: `GET /api/dev/wa-mock/outbox`; vaciarlo: `DELETE /api/dev/wa-mock/outbox`.
7. Guion automático: `pnpm test:e2e:recordatorios` (existe desde Q00 y crece con cada tarea).

## Orden y dependencias

```
P01 P02 P03 P04 P05 Q00 D01          ← pueden empezar ya, en paralelo
D01 ─► V01 ─► V02 ─► V03
 │      └────────► N01
 ├─► R01 ─► R08
 ├─► R02 ─┐
 │  P03,P04 ─► R03 ─► R04 ─► R05
 │              │      └──► R07
 │              ├──► A01 ─► A02 ─► A03
 │              └──► R09 (opcional, al final)
 ├─► R06
 └─► (R01,V01) ─► N02 ─► N03
Q01 Q02 Q03 al final
```

---

## Fase 0 · Base

### Task D01 · Migración y esquema · depende: nada

**Archivos:** Modificar `src/lib/db/schema.ts`, `src/lib/db/ids.ts` · Crear `drizzle/0046_recordatorios_cita.sql` (+ `drizzle/meta/*` generados)

- [x] Agregar a `schema.ts` las tablas `ajustesRecordatorios` y `envioCita`, las columnas `booking.horarioFijadoAt`, `booking.sedeId` (FK compuesta como `contact_sede_fk`), `booking.sinRecordatorios`, `contact.sinRecordatorios`, y `"automatico"` al enum TS de `message.origin`, tal cual [plan.md §2](plan.md#2-esquema--migración-0046_recordatorios_cita). Índices `envio_cita_clave_uq` y `envio_cita_estado_idx`.
- [x] Agregar en `ids.ts`: `ajustesRecordatorios: "arec"`, `envioCita: "env"`.
- [x] `pnpm db:generate --name recordatorios_cita` y revisar que el SQL generado solo AGREGA (ningún `DROP`, ningún `ALTER ... TYPE`).
- [x] Añadir al final del SQL el relleno:
  ```sql
  UPDATE "booking" SET "horario_fijado_at" = "created_at";
  UPDATE "booking" b SET "sede_id" = c."sede_id"
    FROM "contact" c
   WHERE b."contact_id" = c."id" AND b."organization_id" = c."organization_id"
     AND b."kind" = 'session' AND b."status" = 'agendada'
     AND b."scheduled_at" > (now() at time zone 'utc') AND c."sede_id" IS NOT NULL;
  ```
- [x] `pnpm db:migrate` en local: aplica sin error; correrlo otra vez no hace nada.
- [x] `pnpm typecheck` verde. Si falla un `switch` sobre `message.origin`, agregar el caso `"automatico"` con el mismo tratamiento que `"template"`.
- [x] Commit `feat(070): esquema de recordatorios, avisos y sede de la cita`.

**Verificar:** el SQL no tiene `DROP`; el relleno usa `now() at time zone 'utc'`; la clave única tiene las 5 columnas en el orden del plan; `envio_cita.booking_id` es `on delete cascade` y `message_id`/`actor_user_id` son `set null`.

**Prueba de aceptación (QA):** en una base con una cita futura agendada de Ana (contacto en Norte), una cita pasada y un bloqueo, aplicar la migración. Las tres filas siguen con sus IDs; la futura tiene `sede_id` = Norte; las tres tienen `horario_fijado_at = created_at`; `ajustes_recordatorios` y `envio_cita` existen vacías.

### Task Q00 · Esqueleto del guion E2E · depende: nada

**Archivos:** Crear `scripts/e2e-recordatorios.mjs`, `tests/e2e/us-recordatorios.md` · Modificar `package.json`

- [x] Copiar de `scripts/e2e-calendario.mjs` los ayudantes `ok`, `api` y la preparación (sesión de propietario, credenciales del wa-mock, agenda encendida, horario semanal, zona `America/Bogota`).
- [x] Preparación propia: vaciar el outbox del wa-mock; crear sedes Centro y Norte si no existen (`POST /api/settings/sedes`); escribir como Ana con `POST /api/dev/wa-mock/inbound` y guardar `contactId` y `conversationId`.
- [x] Estructura: una función `async function seccionX()` por tarea, llamadas en orden desde `main()`; al final imprime `N/M` y sale con código 1 si hubo fallos.
- [x] `package.json`: `"test:e2e:recordatorios": "node --env-file=.env scripts/e2e-recordatorios.mjs"`.
- [x] `us-recordatorios.md`: el guion humano con las mismas secciones (se completa en cada tarea).
- [x] Commit `test(070): esqueleto del guion E2E de recordatorios`.

**Verificar:** el script no tiene secretos ni teléfonos reales; sale con 1 si una comprobación falla (probar forzando una).

**Prueba de aceptación (QA):** con la app viva, `pnpm test:e2e:recordatorios` imprime la preparación en verde y termina con código 0.

---

## Fase 1 · Lógica pura (sin base de datos)

### Task P01 · Antelaciones · depende: nada

**Archivos:** Crear `src/lib/recordatorios.ts` · Test `tests/unit/recordatorios-antelacion.test.ts`
**Produce:** `aMinutos`, `deMinutos`, `textoAntelacion`, `normalizarMinutos`, `validarMinutos`, constantes y `ETIQUETA_VARIABLE` ([plan.md §4](plan.md#4-módulos-y-firmas)).

- [x] **Prueba primero.** `describe("070 antelaciones")` con:
  - `textoAntelacion`: `10080→"1 semana"`, `20160→"2 semanas"`, `1440→"1 día"`, `4320→"3 días"`, `60→"1 hora"`, `120→"2 horas"`, `90→"90 minutos"`, `15→"15 minutos"`.
  - `deMinutos`: `10080→{cantidad:1,unidad:"semanas"}`, `2880→{2,"dias"}`, `180→{3,"horas"}`, `90→{90,"minutos"}`. `aMinutos(2,"dias") === 2880`, `aMinutos(1,"semanas") === 10080`.
  - `normalizarMinutos([60,1440,60,10080])` → `[10080,1440,60]`.
  - `validarMinutos`: `[]` → `"Agrega al menos un recordatorio"`; `[10]` y `[80641]` → `"Cada recordatorio va entre 15 minutos y 8 semanas antes"`; 6 elementos → `"Máximo 5 recordatorios"`; `[1.5]` → `"Usa minutos enteros"`; `[10080,1440,60]` → `null`.
  - `ETIQUETA_VARIABLE.nombre === "Nombre del paciente"`.
- [x] `pnpm test tests/unit/recordatorios-antelacion.test.ts` → FALLA (módulo inexistente).
- [x] Implementar. Unidad = la más grande que divide exacto (semanas 10080, días 1440, horas 60, si no minutos); singular con cantidad 1.
- [x] Correr la prueba → PASA. Gate. Commit `feat(070): antelaciones de recordatorio`.

**Verificar:** `src/lib/recordatorios.ts` no importa nada de `@/server` ni de `@/lib/db` (lo usa la UI).
**QA:** sin prueba propia; lo cubre R08.

### Task P02 · Planificador · depende: nada · 1 día

**Archivos:** Crear `src/server/recordatorios/tipos.ts`, `src/server/recordatorios/planificar.ts` · Test `tests/unit/recordatorios-planificar.test.ts`
**Produce:** los tipos de `tipos.ts` y `planificarRecordatorios` ([plan.md §4–5](plan.md#5-reglas-del-planificador)).

- [x] **Prueba primero.** Fijos: `ahora = 2026-12-10T15:00:00Z`, `minutos = [10080,1440,60]`, `vigentesDesde = 2026-12-01T00:00:00Z`, cita base `bk_1` con `scheduledAt = 2026-12-11T15:00:00Z`, `horarioFijadoAt = 2026-12-01T00:00:00Z`, sin banderas, `canal: "whatsapp"`, `conversationId: "cv_1"`. Comparar ignorando el orden. Casos:
  1. «tras una caída sale solo el más cercano»: sin envíos ⇒ `1440 enviar` y `10080 omitir/superado` (exactamente 2).
  2. «lo ya enviado no se repite»: envío `10080` `enviado` ⇒ solo `1440 enviar`.
  3. «nada vencido»: cita en `2026-12-20T15:00:00Z` ⇒ `[]`.
  4. «agendada hace poco: sin el de 1 semana»: cita `2026-12-12T15:00:00Z`, fijada `2026-12-10T14:00:00Z` ⇒ `[]`.
  5. «movida: la antelación que ya pasó no sale»: cita `2026-12-11T14:00:00Z`, fijada `2026-12-10T14:30:00Z`, envío previo `1440` `enviado` con `horario = 2026-12-12T15:00:00Z` ⇒ `[]`.
  6. «movida: la nueva hora genera su recordatorio»: cita `2026-12-11T15:00:00Z`, fijada `2026-12-10T14:30:00Z`, mismo envío previo ⇒ `1440 enviar` con `horario = 2026-12-11T15:00:00Z`.
  7. «encender no dispara ráfaga»: `vigentesDesde = 2026-12-10T14:00:00Z` ⇒ solo `1440 enviar`.
  8. «reintentar»: envíos `1440 reintentar` y `10080 enviado` ⇒ `1440 reintentar`.
  9. «estados finales no se tocan»: para cada uno de `enviando`, `enviado`, `omitido`, `fallido`, `incierto` en `1440` (y `10080 enviado`) ⇒ `[]`.
  10. «motivos en orden» (con `10080 enviado`): `sinRecordatorios` + canal `instagram` ⇒ `cita_sin_recordatorios`; `contactoSinRecordatorios` ⇒ `contacto_sin_recordatorios`; `conversationId: null` ⇒ `sin_conversacion`; canal `instagram` ⇒ `sin_whatsapp`.
  11. «bordes»: fijada exactamente en `2026-12-10T15:00:00Z` (= envío del de 1 día) ⇒ sin `1440` (estricto); cita con `scheduledAt = ahora` ⇒ `[]`.
- [x] Correr → FALLA.
- [x] Implementar siguiendo [plan.md §5](plan.md#5-reglas-del-planificador) al pie de la letra. Sin acceso a BD ni a `Date.now()`.
- [x] Correr → PASA. Gate. Commit `feat(070): planificador de recordatorios`.

**Verificar:** los 11 casos están y usan esas fechas; la función no lee el reloj; las comparaciones son con `getTime()`.
**QA:** sin prueba propia; lo cubren R04 y Q03.

### Task P03 · Variables de plantilla · depende: nada

**Archivos:** Crear `src/server/recordatorios/variables.ts` · Test `tests/unit/recordatorios-variables.test.ts`

- [x] **Prueba primero:**
  - `nombreParaPlantilla("  Ana  María\nPérez ", "paciente") === "Ana María Pérez"`; `("", "paciente") === "paciente"`; `("+57 300 123 4567", "paciente") === "paciente"`; `("Smarketing Digital","paciente") === "Smarketing Digital"`; `("😀 Luz","paciente") === "😀 Luz"`.
  - `fechaParaPlantilla(new Date("2026-12-11T20:00:00Z"), "America/Bogota") === "viernes 11 de diciembre"`; `horaParaPlantilla(...) === "3:00 p. m."`.
  - `horaParaPlantilla(new Date("2026-12-11T13:00:00Z"), "America/Bogota") === "8:00 a. m."`.
  - Cambio de día: `2026-12-12T03:00:00Z` en Bogotá ⇒ `"viernes 11 de diciembre"` y `"10:00 p. m."`.
  - `limpiarParametro("a\n\tb    c ") === "a b c"`; un texto de 250 caracteres sale con 200.
  - `valoresDePlantilla(["nombre","negocio","fecha","hora"], datos, op)` con Ana, «Oral 10», `2026-12-11T20:00:00Z` ⇒ `["Ana Pérez","Oral 10","viernes 11 de diciembre","3:00 p. m."]`.
  - `sede` con `sedeNombre: null` ⇒ el negocio; `ubicacion` con `ubicacion: null` y `ubicacionPorDefecto: "Calle 10 # 5-20"` ⇒ esa; ambas nulas ⇒ el negocio.
  - `fecha_anterior` con `anteriorAt = 2026-12-10T20:00:00Z` ⇒ `"jueves 10 de diciembre"`; con `anteriorAt: null` ⇒ la fecha actual.
- [x] Correr → FALLA. Implementar según [plan.md §7](plan.md#7-variables-de-plantilla) sin depender de cómo cada versión de Node escribe «p. m.»: fecha con `Intl.DateTimeFormat("es-CO", { timeZone, weekday:"long", day:"numeric", month:"long" }).formatToParts` y armar `"${weekday} ${day} de ${month}"`; hora con `formatToParts` y `hourCycle: "h23"` para leer hora y minutos, y armar `"${h12}:${mm} ${h24 < 12 ? "a. m." : "p. m."}"` (`h12 = h24 % 12 || 12`). Correr → PASA. Gate. Commit `feat(070): variables de plantilla de cita`.

**Verificar:** ningún valor puede salir vacío (buscar el caso en las pruebas); no se usa `toLocaleString` sin zona.
**QA:** lo cubre R04 (texto del mensaje en el outbox).

### Task P04 · Clasificación de fallos · depende: nada

**Archivos:** Crear `src/server/recordatorios/fallos.ts` · Test `tests/unit/recordatorios-fallos.test.ts`

- [x] **Prueba primero**, una aserción por fila de [plan.md §6](plan.md#6-clasificación-de-fallos-clasificarfalloenvio): `new SendError("not_connected","x")` y `new TemplateError("reconnect_required","x")` ⇒ `"reintentar"`; `SendError("meta_error")`, `TemplateError("invalid")`, `TemplateError("not_found")`, `SendError("sandbox_violation")`, `new EscrituraHiloError(403,"forbidden","x")` ⇒ `"fallido"`; `SendError("meta_unavailable")`, `new Error("x")`, `undefined` ⇒ `"incierto"`.
- [x] Correr → FALLA. Implementar con `instanceof`. Correr → PASA. Gate. Commit `feat(070): clasificación de fallos de envío`.

**Verificar:** el caso por defecto es `"incierto"`, nunca `"reintentar"`.

### Task P05 · Título de la cita · depende: nada

**Archivos:** Crear `src/server/agenda/titulo.ts` · Test `tests/unit/agenda-titulo.test.ts`

- [x] **Prueba primero:** `{titulo:null, contactName:"Ana", sedeNombre:"Norte", mostrarSede:true}` ⇒ `"Cita — Ana · Norte"`; igual con `mostrarSede:false` ⇒ `"Cita — Ana"`; `titulo:"Control"` ⇒ `"Control · Norte"`; `titulo:"Control norte"` ⇒ `"Control norte"` (ya la nombra, sin distinguir mayúsculas); `contactName:null, sedeNombre:null` ⇒ `"Cita"`; `sedeNombre:null, mostrarSede:true` ⇒ `"Cita — Ana"`.
- [x] Correr → FALLA. Implementar. Correr → PASA. Gate. Commit `feat(070): título de cita con sede`.

---

## Fase 2 · Sede de la cita (V)

### Task V01 · Resolver y guardar la sede · depende: D01, P05

**Archivos:** Crear `src/server/agenda/sede.ts` · Modificar `src/server/agenda/service.ts` · Test `tests/unit/agenda-sede.test.ts`
**Produce:** `sedesActivas`, `elegirSede`, `resolverSedeDeCita`; `createSessionBooking` con `sedeId`/`sinRecordatorios`; `rescheduleBooking` con `horarioFijadoAt` y `anteriorUtc`.

- [x] **Prueba primero** de `elegirSede` (pura): explícita activa ⇒ ella; explícita retirada o ajena ⇒ `"invalida"`; sin explícita ⇒ la del hilo; hilo `null` ⇒ la del contacto; contacto en sede retirada ⇒ la predeterminada; nada ⇒ `null`.
- [x] Correr → FALLA. Implementar `elegirSede` y `sedesActivas` (filtra `retiradaAt IS NULL`); `resolverSedeDeCita` carga hilo (`tramoVigente`), contacto y sedes y llama a `elegirSede`; `"invalida"` ⇒ `throw new BookingError("invalid", "Sede no válida")`.
- [x] En `createSessionBooking`: resolver la sede ANTES del insert (una sede inválida no consume el hueco) y escribir `sedeId`, `sinRecordatorios: input.sinRecordatorios ?? false`, `horarioFijadoAt: new Date()`.
- [x] En `rescheduleBooking`: el `UPDATE` escribe también `horarioFijadoAt: new Date()`; el retorno agrega `anteriorUtc: booking.scheduledAt.toISOString()`.
- [x] Correr → PASA. Gate (las pruebas de agenda existentes siguen verdes). Commit `feat(070): sede de la cita`.

**Verificar:** la sede se resuelve antes del insert; `horarioFijadoAt` se escribe en los DOS caminos; `BookingResult` del bot no cambia de forma (solo se agrega un campo).
**QA:** lo cubre V02.

### Task V02 · API y título con sede · depende: V01

**Archivos:** Modificar `src/app/api/bookings/route.ts`, `src/server/agenda/queries.ts`, `src/server/agenda/service.ts:608`, `src/app/api/calendar/availability/route.ts` · E2E `scripts/e2e-recordatorios.mjs` (`seccionSede`)

- [x] `POST /api/bookings` (session): `sedeId: z.string().min(1).nullish()` ⇒ `createSessionBooking`.
- [x] `BookingListItem` y `getBookingById`: agregar `sede: { id, nombre } | null` y `tituloMostrado` = `tituloDeCita({ …, mostrarSede: (await sedesActivas(org)).length > 1 })` (una lectura de sedes por petición, no por fila).
- [x] El título del evento de Calendar (`service.ts:608`) pasa a `tituloDeCita(...)` con el nombre de la sede de la cita.
- [x] `GET /api/calendar/availability`: `opciones.sedes: {id,nombre}[]` (activas).
- [x] **E2E `seccionSede`:** con Centro y Norte activas, agendar a Ana con `sedeId` de Norte ⇒ 201; `GET /api/bookings/{id}` trae `sede.nombre === "Norte"` y `tituloMostrado` termina en `" · Norte"`; sin `sedeId` ⇒ la sede del hilo; `sedeId` de la organización B ⇒ 422 y el hueco sigue libre. Si el guion usa el mock de Google, el evento creado tiene ese mismo título.
- [x] Gate + `pnpm test:e2e:recordatorios`. Commit `feat(070): sede en la API y en el título`.

**Verificar:** con UNA sede activa, `tituloMostrado` es igual al de antes (sin « · »).
**Prueba de aceptación (QA):** el E2E en verde; además, en B (una sola sede) una cita nueva conserva «Cita — nombre».

### Task V03 · Sede en la UI · depende: V02

**Archivos:** Modificar `src/components/inbox/agendar-hilo.tsx`, `src/components/bookings/booking-drawer.tsx`, `src/components/bookings/time-grid.tsx`, `src/components/bookings/month-grid.tsx`, `src/components/bookings/agenda-list.tsx`

- [x] Agendar desde el hilo: con `opciones.sedes.length > 1`, mostrar «Sede» con primera opción «Automática (la del chat)» (no envía `sedeId`) y luego cada sede. El placeholder del título muestra « · Sede» cuando hay una elegida.
- [x] Citas (grilla, mes, lista, detalle): mostrar `tituloMostrado`; el detalle agrega la línea «Sede: Norte».
- [x] Gate. Commit `feat(070): sede en Agendar y en Citas`.

**Verificar:** con una sola sede no aparece el selector; no se agregó ninguna llamada nueva al servidor desde la grilla.
**Prueba de aceptación (QA):** como operador con el hilo de Ana, agendar eligiendo Norte ⇒ Citas muestra «Cita — Ana Pérez · Norte» en la grilla y «Sede: Norte» en el detalle. Repetir con «Automática» ⇒ la sede del chat. En B (una sede) no hay selector y el título no cambia. Revisar en claro y oscuro, y en ancho de teléfono.

---

## Fase 3 · Recordatorios (R)

### Task R01 · Ajustes de recordatorios · depende: D01, P01

**Archivos:** Crear `src/server/recordatorios/ajustes.ts`, `src/app/api/calendar/recordatorios/route.ts` · Test `tests/unit/recordatorios-ajustes.test.ts` · E2E `seccionAjustes`

- [x] **Prueba primero** de `validarAjustes` y `nuevoVigentesDesde` (reglas en [plan.md §4](plan.md#4-módulos-y-firmas)): apagado sin plantilla ⇒ `null`; encendido sin plantilla ⇒ `plantilla_requerida`; plantilla `pending` ⇒ `plantilla_no_aprobada`; cuerpo con `{{1}}..{{4}}` y 3 variables ⇒ `variables_incompletas`; `fecha_anterior` en recordatorio ⇒ `variable_invalida`, en reprogramación ⇒ `null`; `minutos: [10]` ⇒ `minutos_invalidos`. `nuevoVigentesDesde`: apagado→encendido ⇒ `ahora`; encendido y `[10080,1440,60]`→`[1440,60]` ⇒ `ahora`; encendido y mismos minutos en otro orden ⇒ conserva; encendido→apagado ⇒ conserva.
- [x] Correr → FALLA. Implementar núcleos, `leerAjustesRecordatorios` (sin fila ⇒ defaults del plan), `guardarAjustesRecordatorios` (upsert por `organization_id`, normaliza minutos, aplica `nuevoVigentesDesde`, lanza `AjustesRecordatoriosError`) y `plantillaLista`.
- [x] Ruta `GET`/`PUT` con el permiso y las respuestas de [plan.md §3](plan.md#3-contratos-http); `AjustesRecordatoriosError` ⇒ 422 con su `code`.
- [x] **E2E `seccionAjustes`:** GET sin fila ⇒ `activos:false`, `minutos:[10080,1440,60]`; PUT `activos:true` sin plantilla ⇒ 422 `plantilla_requerida`; crear y aprobar `recordatorio_cita` (4 variables), PUT con plantilla y 4 variables ⇒ 200 y `vigentesDesde` presente; como operador ⇒ 403; la organización B sigue en defaults.
- [x] Gate + E2E. Commit `feat(070): ajustes de recordatorios`.

**Verificar:** el PUT nunca acepta `vigentesDesde` del cliente; la plantilla se busca con `scoped` (una plantilla de B no sirve en A).

### Task R02 · Envío automático de plantilla · depende: D01

**Archivos:** Modificar `src/server/whatsapp/templates.ts` (`sendTemplate`), `src/server/analytics/equipo.ts:19`, `src/components/inbox/message-thread.tsx:589`, `src/server/dev/wa-mock-state.ts` (si hace falta guardar el campo) · Test `tests/unit/recordatorios-plantilla-automatica.test.ts`

- [x] **Prueba primero** (copiar los mocks de `tests/unit/cuenta-de-mensajes.test.ts`): `sendTemplate({…, origin:"automatico", bizOpaqueCallbackData:"env_1"})` ⇒ el payload a `callGraphSend` incluye `biz_opaque_callback_data: "env_1"` y el mensaje insertado tiene `origin: "automatico"` y `authorUserId` indefinido; sin esos campos ⇒ payload sin la llave y `origin: "template"` (sin regresión).
- [x] Correr → FALLA. Implementar.
- [x] Resultados: en `equipo.ts` excluir `message.origin = 'automatico'` del conteo de atención del equipo.
- [x] Hilo: un mensaje `automatico` muestra la etiqueta «Automático» (junto a la de `manual`).
- [x] Correr → PASA. Gate. Commit `feat(070): plantillas automáticas`.

**Verificar:** el guardarraíl `is_test` de `sendTemplate` sigue igual; `saldarEsperaHumana` sigue corriendo SOLO con actor.

### Task R03 · Reclamar y enviar · depende: R01, R02, P03, P04 · 1 día

**Archivos:** Crear `src/server/recordatorios/envio.ts` · Test `tests/unit/recordatorios-envio.test.ts`
**Produce:** `reclamarEnvio`, `registrarOmision`, `verificarCitaParaEnvio`, `enviarEnvio`, `enviarRecordatorio`.

- [x] **Prueba primero** de `verificarCitaParaEnvio`: recordatorio con cita `agendada` y mismo horario ⇒ `null`; `cancelada` ⇒ `cita_cambio`; horario distinto ⇒ `cita_cambio`; `isTest` ⇒ `cita_cambio`; cancelación con cita `cancelada` ⇒ `null` y con `agendada` ⇒ `cita_cambio`.
- [x] Correr → FALLA. Implementar:
  - `reclamarEnvio`: `accion "enviar"` ⇒ `INSERT … estado='enviando', intentos=1 ON CONFLICT DO NOTHING RETURNING id`; `"reintentar"` ⇒ `UPDATE … SET estado='enviando', intentos=intentos+1, updated_at=now WHERE clave AND estado='reintentar' RETURNING id`. Sin fila ⇒ `null` (otro ya la tiene).
  - `registrarOmision`: `INSERT estado='omitido', motivo` con `ON CONFLICT (clave) DO UPDATE SET estado='omitido', motivo=… WHERE envio_cita.estado='reintentar'`.
  - `enviarEnvio` (T2): `escribirEnHilo({ organizationId, conversationId })` SIN actor ⇒ dentro, `dbDelHilo().select().from(booking)…for("update")` (igual que `src/server/agenda/enviar-enlace.ts`), `verificarCitaParaEnvio`; si cambió ⇒ marcar `omitido/cita_cambio` y salir. Si no ⇒ armar `valoresDePlantilla`, `sendTemplate({ origin:"automatico", bizOpaqueCallbackData: envioId })`, `UPDATE estado='enviado', message_id`. Si T2 lanza (T3) ⇒ `clasificarFalloEnvio` y `UPDATE estado=<desenlace>, motivo=<code del error>`.
  - `enviarRecordatorio` = `reclamarEnvio` + `enviarEnvio` con la plantilla de recordatorio.
- [x] Correr → PASA. Gate. Commit `feat(070): reclamar y enviar con candado`.

**Verificar:** el reclamo (T1) se confirma ANTES de llamar a Meta, en su propia transacción; la verificación es DENTRO del candado; en ningún camino se llama dos veces a `sendTemplate` para el mismo `envioId`.
**QA:** lo cubren R04 y Q02.

### Task R04 · Barrido y endpoint de desarrollo · depende: R03, P02

**Archivos:** Crear `src/server/recordatorios/barrido.ts`, `src/app/api/dev/recordatorios/barrer/route.ts` · E2E `seccionRecordatorios`

- [x] Implementar `barrerRecordatorios(ahora)`: (1) ajustes con `activos` y `plantillaLista` ok (si no, saltar la organización); (2) `enviando` con `updated_at < ahora − LEASE_ENVIO_MS` ⇒ `incierto` motivo `sin_confirmacion`; (3) citas `session`, `agendada`, `is_test = false`, `scheduled_at > ahora` y `≤ ahora + max(minutos)` con `contact.sin_recordatorios` y `contact.channel`, más sus filas de `envio_cita` `tipo='recordatorio'`; (4) `planificarRecordatorios`; (5) omitir ⇒ `registrarOmision`; enviar/reintentar ⇒ `enviarRecordatorio`, uno por uno, hasta `MAX_ENVIOS_POR_BARRIDO`; (6) `try/catch` por organización y por envío; log solo con IDs y nombre del error.
- [x] Ruta dev: `mockGuard()`, Zod `{ ahora?: string datetime }`, responde `ResumenBarrido`.
- [x] **E2E `seccionRecordatorios`** (con ajustes de R01 encendidos y `vigentesDesde` anterior; usar `ahora` explícito):
  1. Cita de Ana a 24 h de `ahora` ⇒ barrer ⇒ outbox con 1 plantilla `recordatorio_cita`, 4 parámetros ninguno vacío y el primero `"Ana Pérez"`; el payload trae `biz_opaque_callback_data` con prefijo `env_`; `enviados: 1`.
  2. Barrer otra vez con el mismo `ahora` ⇒ outbox sin cambios (`enviados: 0`).
  3. Cita del contacto **+57 300 000 0000** ⇒ el primer parámetro es `"paciente"`.
  4. Cancelar una cita antes de su hora de envío ⇒ barrer ⇒ nada sale.
  5. Mover una cita ⇒ barrer a la hora del recordatorio nuevo ⇒ sale con la hora nueva.
  6. Cita del Laboratorio ⇒ nunca sale (y `is_test` no aparece en el resumen).
  7. Con AGENDA encendida pero `activos:false` ⇒ `organizaciones: 0`.
- [x] Gate + E2E. Commit `feat(070): barrido de recordatorios`.

**Verificar:** la consulta usa el rango `scheduled_at` (índice `booking_org_when_idx`); no hay `Promise.all` sobre envíos; la ruta dev responde 404 con `NODE_ENV=production`.
**Prueba de aceptación (QA):** los 7 puntos a mano con `curl` y el outbox. Abrir el hilo de Ana: el recordatorio aparece como «Automático».

### Task R05 · Worker · depende: R04

**Archivos:** Crear `src/server/recordatorios/worker.ts` · Modificar `src/instrumentation-node.ts`

- [x] `iniciarRecordatorios()` con el patrón de `src/server/trabajo/worker.ts`: guardia en `globalThis` (`__voceroRecordatorios`), bandera `ocupado` (un barrido a la vez), `setInterval(…, RECORDATORIOS_INTERVALO_MS)`, `timer.unref()`, un barrido al arrancar, `barrerRecordatorios(new Date())`.
- [x] Registrar en `instrumentation-node.ts` SOLO si `agendaEnabled()`.
- [x] Gate. Commit `feat(070): worker de recordatorios`.

**Verificar:** con AGENDA apagada no se llama a `iniciarRecordatorios`; dos llamadas no crean dos intervalos.
**Prueba de aceptación (QA):** con la app viva y una cita cuyo recordatorio vence en 6 minutos, sin tocar `curl`, el mensaje aparece en el outbox antes de 11 minutos.

### Task R06 · «No enviar recordatorios» del contacto · depende: D01

**Archivos:** Modificar `src/app/api/contacts/[id]/route.ts`, `src/components/inbox/contact-panel.tsx` · E2E `seccionContactoSinRecordatorios`

- [x] `patchSchema` gana `sinRecordatorios: z.boolean().optional()`; el GET lo devuelve.
- [x] Panel del contacto: interruptor «No enviar recordatorios» junto a «Pausar IA», con el mismo permiso.
- [x] **E2E:** marcarlo en Ana ⇒ barrer a la hora de su recordatorio ⇒ nada sale y la fila queda `omitido/contacto_sin_recordatorios`; desmarcarlo no reenvía ese mismo recordatorio.
- [x] Gate + E2E. Commit `feat(070): contacto sin recordatorios`.

**Prueba de aceptación (QA):** el interruptor persiste al recargar; el E2E en verde.

### Task R07 · Estado en el detalle de la cita · depende: R04

**Archivos:** Crear `src/server/recordatorios/estado.ts` · Modificar `src/app/api/bookings/[id]/route.ts` (GET), `src/components/bookings/booking-drawer.tsx` · Test `tests/unit/recordatorios-estado.test.ts`

- [x] **Prueba primero** de `filasDeEstado` (firma en [plan.md §4](plan.md#4-módulos-y-firmas)): un recordatorio con fila del horario actual ⇒ su estado y motivo; sin fila y elegible ⇒ `pendiente`; no elegible por `horarioFijadoAt` o por `vigentesDesde` ⇒ `ya_pasado`; una fila de un horario anterior (cita movida) no aparece; los avisos (`cancelacion`, `reprogramacion`) van al final con `actorNombre`.
- [x] Correr → FALLA. Implementar `enviosDeCita` y `recordatoriosEnviadosParaBot` (solo `tipo='recordatorio'`, `estado='enviado'`). GET `/api/bookings/{id}` agrega `envios`.
- [x] Detalle de la cita: sección «Recordatorios» con una línea por fila: «1 semana antes · Enviado 4 dic, 3:00 p. m.» / «Pendiente» / «Omitido: el paciente no los quiere» / «No se envió: ya había pasado al agendar» / «Incierto: Meta no confirmó». Copias de motivo en un solo mapa del componente.
- [x] Gate. Commit `feat(070): recordatorios en el detalle de la cita`.

**Prueba de aceptación (QA):** tras la sección de R04, el detalle de la cita de Ana muestra el de 1 día «Enviado» y el de 1 hora «Pendiente»; una cita agendada hoy para mañana muestra el de 1 semana «No se envió: ya había pasado al agendar».

### Task R08 · Ajustes → Agenda → Recordatorios (UI) · depende: R01 · 1 día

**Archivos:** Crear `src/components/settings/recordatorios-card.tsx` · Modificar `src/components/settings/agenda-client.tsx`

- [x] Tarjeta «Recordatorios y avisos» en Ajustes → Agenda, solo para quien tiene `negocio.configurar`:
  - Interruptor «Enviar recordatorios» con la razón visible cuando no se puede encender (texto de `plantillaLista`).
  - Lista editable: cantidad (número) + unidad (minutos/horas/días/semanas) con `aMinutos`/`deMinutos`; «Agregar recordatorio» hasta 5; quitar. Errores de `validarMinutos` en línea.
  - Tres bloques (Recordatorio, Cancelación, Reprogramación): selector de plantilla aprobada; por cada `{{n}}` un selector con `ETIQUETA_VARIABLE`; vista previa con una cita de ejemplo; botón «Crear plantilla sugerida» que crea la de [plan.md §7](plan.md#7-variables-de-plantilla) por `POST /api/templates` y deja el mapeo hecho (queda «pendiente de Meta»).
  - Campos «Nombre si el contacto no tiene uno» y «Dirección por defecto».
  - Guardar ⇒ `PUT`; un 422 muestra su mensaje sin perder lo escrito.
- [x] Gate. Commit `feat(070): pantalla de recordatorios`.

**Verificar:** la tarjeta no aparece con AGENDA apagada; no se guarda `vigentesDesde` desde el cliente.
**Prueba de aceptación (QA):** como propietario: crear las tres plantillas sugeridas, aprobarlas en el mock, cambiar la lista a «2 días, 3 horas», encender, recargar ⇒ todo persiste. Intentar 6 recordatorios ⇒ no deja. Intentar «10 minutos» ⇒ error en línea. Como operador ⇒ la tarjeta no aparece. Claro, oscuro y ancho de teléfono.

### Task R09 · Conciliar inciertos (opcional, al final) · depende: R03

**Archivos:** Modificar `src/server/inbox/status.ts` (`applyStatusUpdate`), `src/app/api/dev/wa-mock/status/route.ts` · Test `tests/unit/recordatorios-conciliar.test.ts`

- [x] Si un webhook de estado trae `biz_opaque_callback_data` que empieza con `env_` y esa fila está `incierto`, pasarla a `enviado`. Nunca al revés.
- [x] El mock de estado acepta y reenvía `biz_opaque_callback_data`.
- [x] Prueba: fila `incierto` + estado `delivered` con su id ⇒ `enviado`; fila `enviado` no cambia; un id de otra organización no toca nada.
- [x] Gate. Commit `feat(070): conciliar recordatorios inciertos`.

---

## Fase 4 · Avisos al cancelar o mover (A)

### Task A01 · Servicio de avisos · depende: R03

**Archivos:** Crear `src/server/recordatorios/avisos.ts` · Test `tests/unit/recordatorios-avisos.test.ts`

- [x] **Prueba primero** de `disponibilidad` con los motivos exactos de [plan.md §4](plan.md#4-módulos-y-firmas): Laboratorio; plantilla no lista (pasa su motivo); sin conversación; Instagram; todo bien ⇒ `{disponible:true, motivo:null}`. El orden importa: Laboratorio gana a todo.
- [x] Correr → FALLA. Implementar `disponibilidad`, `disponibilidadDeAvisos` y `avisarCambioDeCita`: clave `{ tipo, minutosAntes: 0, horario: cita.scheduledAt }`, `reclamarEnvio(..., "enviar", actorUserId)` (un doble clic ⇒ `ya_reclamado`, sin segundo mensaje), luego `enviarEnvio` con la plantilla del tipo y `anteriorAt`.
- [x] Correr → PASA. Gate. Commit `feat(070): avisos de cancelación y reprogramación`.

### Task A02 · «Notificar» en la API de citas · depende: A01, V01

**Archivos:** Modificar `src/app/api/bookings/[id]/route.ts` · E2E `seccionAvisos`

- [x] `patchSchema`: `cancel` y `reschedule` ganan `notificar: z.boolean().optional()`.
- [x] Tras `cancelBooking`/`rescheduleBooking` exitosos y con `notificar === true` ⇒ `avisarCambioDeCita({ …, anteriorAt: reschedule ? new Date(result.anteriorUtc) : null, actorUserId: session.userId })`; el resultado va en `aviso`. Un aviso fallido no cambia el 200 ni deshace la acción.
- [x] GET agrega `avisos: await disponibilidadDeAvisos(...)`.
- [x] **E2E `seccionAvisos`:** cancelar con `notificar:true` ⇒ 200, `aviso.estado === "enviado"`, outbox con `cita_cancelada` y el nombre; repetir el PATCH ⇒ 200 y outbox sin un segundo aviso; mover con `notificar:true` ⇒ `cita_reprogramada` con fecha y hora nuevas; mover con `notificar:false` ⇒ nada sale; el propietario cancela una cita de un hilo que no lleva ⇒ el aviso sale igual; sin plantilla de cancelación configurada ⇒ la cita se cancela y `aviso.estado` no es `enviado`.
- [x] Gate + E2E. Commit `feat(070): notificar al cancelar o mover`.

**Verificar:** `cancelaComoPropietario` sigue funcionando igual; el aviso usa el camino sin actor (no exige ser responsable).

### Task A03 · Diálogos en el detalle de la cita · depende: A02 · 1 día

**Archivos:** Crear `src/components/bookings/confirmar-cambio-cita.tsx` · Modificar `src/components/bookings/booking-drawer.tsx`

- [x] «Cancelar cita» abre un diálogo: «¿Cancelar la cita de {nombre} el {fecha} a las {hora}?» con la casilla «Notificar al paciente por WhatsApp». Marcada por defecto si `avisos.cancelacion.disponible`; si no, deshabilitada con `avisos.cancelacion.motivo` debajo. Botones «Cancelar cita» y «Volver».
- [x] Mover: al elegir hora en `SelectorHorario`, el mismo diálogo en modo reprogramación («¿Mover la cita de {nombre} al {fecha nueva} a las {hora nueva}?»).
- [x] Tras confirmar: si `aviso` vino y no es `enviado`, aviso no bloqueante «La cita quedó cancelada, pero no pudimos avisarle: {motivo}». El botón se deshabilita mientras corre (sin doble envío).
- [x] Gate. Commit `feat(070): confirmar y notificar en Citas`.

**Prueba de aceptación (QA):** como operador responsable: cancelar con la casilla ⇒ el hilo muestra el aviso «Automático»; cancelar otra sin la casilla ⇒ nada. Mover con la casilla ⇒ el aviso trae la hora nueva. «Volver» no cambia nada. Con la plantilla de cancelación sin aprobar ⇒ casilla deshabilitada con el motivo. Una cita del Laboratorio ⇒ casilla deshabilitada. Claro, oscuro, teléfono.

---

## Fase 5 · Contrato del cerebro, lado CRM (N)

### Task N01 · `recordatoriosAceptados` al agendar · depende: D01, V01

**Archivos:** Modificar `src/app/api/bot/bookings/route.ts` · E2E `seccionBot`

- [x] `createSchema` gana `recordatoriosAceptados: z.boolean().optional()` ⇒ `createSessionBooking({ …, sinRecordatorios: body.recordatoriosAceptados === false })`.
- [x] **E2E:** el bot agenda con `false` ⇒ al barrer, `omitido/cita_sin_recordatorios`; omitido ⇒ sale normal.
- [x] Gate + E2E. Commit `feat(070): el cerebro registra el rechazo de recordatorios`.

### Task N02 · Perfil y contexto · depende: R01, R07, V01

**Archivos:** Modificar `src/server/bot/profile.ts`, `src/server/agenda/context.ts`, `src/app/api/bot/context/route.ts` · Test: ampliar `tests/unit/bot-profile.test.ts` y `tests/unit/agenda-context.test.ts`

- [x] **Prueba primero:** perfil con AGENDA y ajustes `activos:true, minutos:[10080,1440,60]` ⇒ `agenda.recordatorios = { activos:true, antes:["1 semana","1 día","1 hora"] }`; con AGENDA apagada ⇒ sin llave `agenda`. Contexto: `CitaEnContexto` trae `sede: "Norte"` y `recordatoriosEnviados: [{ antes:"1 día", enviadoAt }]`.
- [x] Correr → FALLA. Implementar. Correr → PASA. Gate. Commit `feat(070): recordatorios y sede en el contrato del cerebro`.

**Verificar:** todos los campos nuevos son aditivos; ningún campo existente cambia de forma.

### Task N03 · Documentar el contrato · depende: N01, N02

**Archivos:** Modificar `docs/openapi.json`, `specs/015-motor-agenda-universal/contracts/agenda.md`

- [x] Documentar `recordatoriosAceptados`, `agenda.recordatorios`, `sede` y `recordatoriosEnviados` como opcionales, con ejemplo.
- [x] `pnpm test` (las pruebas de contrato existentes siguen verdes). Commit `docs(070): contrato de recordatorios para el cerebro`.
- [x] Avisar al proyecto de Nea que el contrato está publicado (lo hace el líder).

---

## Fase 6 · QA de integración

### Task Q01 · Bandera apagada y Laboratorio · depende: todo lo anterior

- [x] Con `AGENDA` apagada: `GET/PUT /api/calendar/recordatorios` y `POST /api/dev/recordatorios/barrer` ⇒ 404; la tarjeta no aparece; el worker no arranca (log de arranque).
- [x] Con AGENDA encendida: una cita del Laboratorio con recordatorio vencido ⇒ barrer ⇒ el outbox no cambia; su detalle no ofrece «Notificar».

### Task Q02 · Carrera cancelar contra enviar · depende: R04, A02

- [x] Agregar al guion: 10 veces, crear una cita con recordatorio vencido y lanzar a la vez el barrido y `PATCH cancel`. Para cada una: a lo sumo 1 recordatorio en el outbox; si la fila es `enviado` tiene `message_id`; si es `omitido/cita_cambio` no hay mensaje; ninguna queda `enviando`.

### Task Q03 · Recorrido completo por UI · depende: todo

- [x] Con `us-recordatorios.md`: configurar desde cero (R08), agendar a Ana en Norte desde el hilo (V03), barrer a 1 semana, 1 día y 1 hora, ver el detalle (R07), mover con aviso, cancelar con aviso (A03), marcar «No enviar recordatorios» (R06). Evidencia con IDs sintéticos.
- [x] `pnpm test:e2e:recordatorios` y los guiones vecinos (`test:e2e:calendario`, `test:e2e:citas-meet`, `test:e2e:bajas`) en verde.

## Salida (líder)

1. Unir los PRs; gate y guiones en verde sobre la rama.
2. Copia de seguridad de Oral 10 y despliegue con `activos = false`. Verificar: migración 0046 aplicada, sede en Citas, avisos al cancelar/mover, la tarjeta de Recordatorios visible sin encender.
3. Publicar el contrato (N03) al proyecto de Nea. Tras su entrega: Oral 10 a la imagen del fork, verificación en vivo por WhatsApp (N1/N2 de la spec) y solo entonces encender los recordatorios.

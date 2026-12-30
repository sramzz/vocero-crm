# Plan 080 — Agendar desde la semana

[Spec](spec.md) · [Contrato](contracts/agendar-desde-la-semana.md) · [Tareas](tasks.md) · [Guiones E2E](e2e.md)

Todo lo que este plan cita del código se abrió el 29 de diciembre de 2026 en
`codex/coolify-deploy` (commit `ad2088c`) y se volvió a contrastar con el
código ese mismo día (commit `1ca1d53`, que solo añade documentos). Lo que
depende de la 078 o la 079 (que todavía no estaban en el repositorio) queda
señalado como pendiente de T00, con la forma de comprobarlo (son las dos
frases que encuentra el `grep` de esa tarea: una en § 2.1 y otra en
[e2e.md § 3](e2e.md#3-datos)); la tarea
[T00](tasks.md#fase-0--entorno-y-preparación) las resuelve antes de escribir
código.

El 30 de diciembre de 2026 el dueño respondió las preguntas abiertas
([spec § Decidido por el dueño](spec.md#decidido-por-el-dueño)). Lo que
cambió en este plan: el operador lee todas las citas de sus sedes (§ 7.1),
el `403` de quien no puede cambiar una cita tiene un texto por caso (§ 7.2),
el panel muestra el precio y las sesiones del tipo y por qué se sugiere al
doctor (§ 6.3, § 8.2), y desaparece el bloque «Ocupado» (§ 6.4, § 8.1). Ese
mismo día respondió la última: el resultado de una cita sin chat lo marcan
también recepción y el supervisor en sus sedes (§ 7.3). Lo que se citó del
código para esos cambios se abrió ese día en el commit `16f83d0`.

## 1. Resumen técnico

| Pieza | Dónde | Qué |
|---|---|---|
| La Semana por recurso | `src/components/bookings/semana-recursos.tsx` (nuevo) | La rejilla de la semana con el modo encendido: etiquetas, foco, tira, sombras, franjas libres, bloque fantasma y huecos. `time-grid.tsx` no se toca. |
| El riel | `src/components/bookings/riel-recursos.tsx` (nuevo) | Navegación de doctores y consultorios; selector en menos de 1024 px. |
| El panel | `src/components/bookings/agendar-panel.tsx` (nuevo) | «Agendar cita»: persona, cuándo, tipo, doctor, consultorio. |
| Buscar hueco | `src/components/bookings/buscar-hueco.tsx` (nuevo) | Tipos, jornada y lista de horas. |
| Reglas puras de pantalla | `src/lib/time/semana-recursos.ts`, `src/lib/agendar-semana.ts` (nuevos) | Todo lo que decide qué se dibuja y qué texto sale. Sin React, con prueba unitaria. |
| Consultorio pedido | `motor.ts`, `disponibilidad.ts`, `reserva.ts`, `service.ts` | Una entrada más del motor (`salaPedidaId`) que `calcularHuecos` pasa a `elegirSala` por el `soloSalaId` que ya trae la 078; llega desde `POST /api/bookings`. |
| Opciones de una hora | `src/server/agenda/profesionales/opciones-hora.ts` (nuevo) + `GET /api/agenda/opciones-de-hora` | Quién y dónde puede a esa hora, con el motivo cuando no. |
| Ocupación de la semana | `src/server/agenda/profesionales/ocupacion-semana.ts` (nuevo) + `GET /api/agenda/ocupacion` | Horario por fecha y tramos ocupados, sin datos de nadie. |
| Permiso | `src/lib/auth/capacidades.ts`, `src/server/agenda/acceso.ts`, `src/server/agenda/profesionales/acceso.ts` | Capacidad `agenda.agendar`: agendar, gestionar las citas sin chat de la sede y marcar su resultado (§ 7.3), y **leer todas las citas de la sede** (`filtroCitasDelActor`). |
| Texto del `403` | `src/app/api/bookings/[id]/route.ts` | Un texto por caso para quien lee una cita y no la puede cambiar (§ 7.2). |
| Unir al chat | `src/server/agenda/unir-chat.ts` (nuevo), `src/server/inbox/ingest.ts` | La cita se une a la conversación de la persona. |

Sin migración, sin variables de entorno nuevas, sin dependencias nuevas, sin
cambios en `/api/bot/*`.

## 2. Convivencia con las otras specs

### 2.1 La 080 se implementa encima de la 078 (y después de la 079)

**Orden de construcción: 077 y 078 primero, 079 después, 080 al final**, cada
una sobre la rama donde ya está la anterior. Es el orden que fija la 079
([su plan § 9](../079-tipos-de-cita-y-preferencia/plan.md#9-convivencia-con-las-otras-specs)).
Si el dueño decide adelantar la 080 a la 079, § 2.2 dice qué cambia; **antes
que la 078 no se puede**: la 080 extiende justo las funciones que la 078
reescribe.

La 078 y la 079 estaban **escritas pero sin implementar** cuando se cerró este
plan. Los nombres de abajo salen de sus documentos
([078 plan § 5 y § 12](../078-disponibilidad-por-fecha/plan.md),
[078 contrato § 2.5 y § 3.5](../078-disponibilidad-por-fecha/contracts/disponibilidad-por-fecha.md)),
no del código: la tarea T00 los comprueba contra el código que de verdad
quede y anota cualquier diferencia.

Lo que la 080 necesita de la 078:

| # | Necesita | Cómo lo deja la 078 (según sus documentos) | Para qué | Cómo se comprueba (T00) |
|---|---|---|---|---|
| N1 | Una función pura que dé los tramos en que un doctor atiende **en una fecha**. | `ventanasDelDia` (`src/server/agenda/profesionales/motor.ts`) acepta franjas con `fecha` junto a las semanales y devuelve `{ sedeId, desdeMs, hastaMs, salaId, deFecha }[]`. | Sombras, «No atiende», franjas libres (V5, L1) y motivos del panel (G5). | `grep -n "export function ventanasDelDia" -B 14 -A 6 src/server/agenda/profesionales/motor.ts`. |
| N2 | Que esa función se pueda llamar **sin tipo de cita**. | **No lo trae**: la 078 dice «misma entrada», así que sigue exigiendo `servicioId` y descartando las franjas «solo algunos» que no lo incluyen. | Las franjas libres no tienen tipo (S2). | Leer la firma. T14 le añade `servicioId: string \| null` (`null` = no filtrar). |
| N3 | Que cada tramo diga su **consultorio fijo**. | `salaId: string \| null` en cada tramo (viene de `FranjaMotor.salaId`, solo en fechas sueltas). | L1 (qué consultorios puede usar), motivo `fijada` (G6). | Leer el tipo que devuelve N1. |
| N4 | Que `elegirSala` respete el consultorio fijo y las reservas de otros doctores. | `elegirSala` gana `profesionalId`, `reservasSala` y `soloSalaId`; `reservadaParaOtro(reservas, profesionalId, desdeMs, hastaMs)` es nueva y está exportada; `calcularHuecos` pasa `soloSalaId: tramo.salaId`. | R1; motivo `reservada` (G6). | `grep -n "export function elegirSala" -A 14 src/server/agenda/profesionales/motor.ts` y `grep -n "export function reservadaParaOtro" src/server/agenda/profesionales/motor.ts`. |
| N5 | Que `cargarEntrada` (`carga.ts`) cargue las fechas sueltas y las reservas dentro de la entrada del motor. | Lee `franja_fecha`, y con `repartirFechas` añade franjas y `EntradaMotor.reservasSala`; las ausencias de una solicitud de fechas pendiente ocupan al doctor. | `opcionesDelInstante` y `armarOcupacion` reciben la misma entrada. | Leer `EntradaMotor` y `cargarEntrada`. |
| N6 | Una ruta para guardar y quitar una fecha suelta de un doctor. | `POST /api/agenda/disponibilidad/fechas` y `POST /api/agenda/disponibilidad/fechas/quitar` (su contrato § 2.3 y § 2.4). | Solo para los guiones: la fila `V5 una fecha suelta…` de [e2e.md](e2e.md). La pantalla de la 080 **no** usa `recursos.fechas` (lo que la 078 añade a `GET /api/bookings`): las sombras del foco salen de la lectura de ocupación (§ 6.4), que ya trae los tramos resueltos por fecha. | `ls src/app/api/agenda/disponibilidad/fechas/`. |
| N7 | `maxDaysAhead` hasta 120: la 080 no asume 14. | Tope 120 en Ajustes → Agenda. | «Cuándo» del panel y `muy_lejos`. | — |

Reglas de convivencia con la 078:

- La 080 **no** vuelve a implementar nada de eso. Si N1–N6 quedan con otro
  nombre u otra forma, se usan como estén y se anota en la tabla de T00.
- **`elegirSala` no gana ningún parámetro en la 080.** El consultorio pedido
  es una entrada de `EntradaMotor` (`salaPedidaId`) y `calcularHuecos` lo pasa
  por el `soloSalaId` de la 078, como pide
  [su plan § 12](../078-disponibilidad-por-fecha/plan.md#12-convivencia-con-las-otras-specs):
  si el tramo ya trae consultorio fijo y no es el pedido, a esa hora **no hay
  hueco**; si coincide o el tramo no fija ninguno, `soloSalaId` es el pedido
  (§ 6.2). Así el pedido nunca salta la reserva (R1).
- La 080 **nunca escribe `booking.sala_id` sin pasar por `elegirSala`**: el
  panel no manda una sala «a mano»; `resolverRecursos` la pide al motor.
- **Los festivos de la 078 no cierran nada** (su criterio G4): un doctor con
  horario ese día se sigue ofreciendo. La 080 no los lee ni los dibuja: no
  cambian sombras, franjas libres ni motivos. Marcar el festivo en la
  cabecera del día queda fuera de alcance (la lista se puede leer con
  `GET /api/agenda/festivos`, abierta a cualquier sesión, si el dueño lo
  pide después).
- Los motivos `reservada` y `fijada` del panel (contrato § 3) solo existen si
  el código trae N3 y N4. Sin ellos, esos dos códigos no se emiten y el resto
  funciona.
- La 078 también toca `bookings-client.tsx`, `calendar-toolbar.tsx`,
  `contexto.ts`, `src/app/api/bookings/route.ts` y
  `src/lib/agenda-profesionales.ts` (interruptor de su pantalla y
  `recursos.fechas`). La 080 edita esos archivos **sobre lo que deje la 078**:
  añade, no reordena.
- Los guiones de la 080 usan el mismo entorno que la 075 y la 078 (app en
  `:3260`, base `vocero_075_e2e`, `.env.e2e-075`). Los casos que tocan fechas
  sueltas las crean con la ruta de la 078 (N6) y las quitan en su `finally`;
  el cuerpo está en [e2e.md § 2](e2e.md#2-entorno-y-bibliotecas) (ayudante
  `fechaSuelta`).
  Por comprobar en T00: que el cuerpo siga siendo el del contrato de la 078
  § 2.3 (`grep -rn "guardarSchema" -A 22 src/server/agenda/profesionales/ src/app/api/agenda/disponibilidad/`).

### 2.2 La 079 («tipos de cita y preferencia»)

Lo que la 080 necesita de la 079:

| # | Necesita | Cómo lo deja la 079 (según sus documentos) | Para qué |
|---|---|---|---|
| N8 | La regla de **qué doctores atienden un tipo**. | `atiendeServicio(profesional, servicio)` en `src/lib/agenda-profesionales.ts` (especialidad **y** exclusiones por doctor); `profesionalesAptos` (`motor.ts`) pasa a usarla. | Motivo `no_hace_el_tipo` (G5). |
| N9 | Los **consultorios permitidos** del tipo. | `ServicioMotor.salaIds` (`null` = cualquiera); `elegirSala` gana `salaIds`; `salaAdmiteServicio(sala, servicio)` en `src/lib/agenda-profesionales.ts` (lista **y** equipamiento). | Motivos `no_admite_el_tipo` y `sin_equipamiento` (G6); R1. |
| N10 | Que los tipos **ocultos al agente** sigan saliendo para el personal. | `opciones.servicios` de `GET /api/calendar/availability` los incluye, y cada tipo trae `profesionalIds` (quién lo atiende, en el orden en que se ofrece); `GET /api/agenda/servicios` no los filtra. | G4. |
| N15 | El **precio y las sesiones** de cada tipo, y cómo se escribe el dinero. | `ServicioDto` (lo que devuelve `GET /api/agenda/servicios`) gana `precioCentavos: number \| null` y `sesiones: number \| null` (columnas `precio_centavos` y `sesiones` de `servicio`, migración `0050`). El dinero se escribe con `formatMoneyCents(cents, currency)` de `src/lib/money.ts` (**ya existe hoy**), en la moneda del negocio (`Branding.currency`, que se lee con `getBranding` de `@/server/branding`). La línea del «Agendar» del chat es `data-testid="agendar-detalle"`: «Precio: {precio}» y «{n} sesiones», separados por « · »; no se dibuja si los dos son nulos ([079 plan § 7.5](../079-tipos-de-cita-y-preferencia/plan.md#75-agendar-agendar-hilotsx)). | G11. |
| N16 | La frase de **por qué se ofrece un doctor**. | `textoDelMotivo(hora: { motivo?: string; profesional?: { nombre: string } }, origen: string \| null \| undefined): string \| null` en `src/lib/agenda-profesionales.ts` ([079 contrato § 7](../079-tipos-de-cita-y-preferencia/contracts/tipos-de-cita.md#7-textos-del-motivo-pf6)); `MotivoOferta` gana `"azar"` y `"reparto"`; `doctorAnterior` (`habitual.ts`) devuelve `{ id, origen }` con `origen: "asistio" \| "ultima_cita"`. | G12. |

Reglas de convivencia con la 079:

- `opcionesDelInstante` **llama** a `profesionalesAptos` y a `elegirSala`; no
  copia sus reglas. Para los motivos de consultorio usa `salaAdmiteServicio`
  si existe (N9). Las condiciones se suman, como dice la 079: un consultorio
  sirve si pasa lo de la 078 **y** está en la lista del tipo **y** tiene el
  equipamiento; si el consultorio fijo del doctor no está en la lista del
  tipo, esa hora no se ofrece.
- El panel **no** decide quién atiende un tipo: pinta lo que responde
  `GET /api/agenda/opciones-de-hora`, que ya dice quién puede y por qué no,
  con las mismas funciones de la 079 (`profesionalesAptos`, `elegirSala`).
  **Lista a todos los doctores** y deshabilita, con el motivo, al que no
  atiende el tipo (G5; decisión del dueño del 30-dic): en eso se distingue
  del «Agendar» del chat de la 079, que solo lista a los que lo atienden.
  El plan de la 079 (§ 7.5 y § 9) lo dice así desde esa misma fecha.
- **Precio y sesiones (G11)**: el panel no pide nada nuevo. Los lee de
  `GET /api/agenda/servicios` (N15) y los escribe con `formatMoneyCents`;
  no se escribe otro formateador (§ 8.2).
- **Por qué se sugiere al doctor (G12)**: el panel llama a `textoDelMotivo`
  de la 079 (N16) con el motivo que devuelve `elegirProfesional` para el
  doctor sugerido (§ 6.3). No copia sus frases.
- La 079 corre sus guiones en **otro** entorno (app en `:3290`, base
  `vocero_079_e2e`) y cambia `guardias` para aceptar su base. La 080 no
  necesita ese cambio: usa la base de la 075.
- **Si la 080 se adelanta a la 079**: usa `profesionalesAptos` y `elegirSala`
  tal como estén; `no_admite_el_tipo` no se emite (T12 deja ese caso como
  `it.skip` con el motivo). Cuando la 079 llegue, `opcionesDelInstante`
  hereda sus reglas porque llama a las mismas funciones, y a la 079 solo le
  toca activar ese código y su texto en `src/lib/agendar-semana.ts`.
  Sin N15 no hay nada que mostrar: `textoDelDetalleDelTipo` se escribe
  igual (lee campos opcionales y devuelve `null`), la línea de G11 no se
  dibuja nunca, y T00 quita de e2e.md y de la Trazabilidad las dos filas
  `G11 …` de pantallas. Sin N16 (`textoDelMotivo` no existe) la línea de G12
  no se construye: `sugerencia` viaja igual en la respuesta (las filas de
  API `G12 …` valen), `textoDeLaSugerencia` no se escribe y T00 quita las
  dos filas `G12 …` de pantallas. Con la 079 en la rama —lo previsto—, las
  dos líneas son obligatorias.

### 2.3 Las demás

| Spec | Relación |
|---|---|
| 077 (arreglos) | Toca `src/app/api/bot/`. La 080 no toca esa carpeta. Sin cruce. |
| 075 | La 080 extiende su motor y su pantalla Citas. Levanta su exclusión «agendar desde Citas a alguien sin chat». La vista Día (`recursos-grid.tsx`, `columnasDelDia`) no cambia. |
| 070 | No cambia ninguna regla de envío. `unir-chat.ts` solo escribe `booking.conversation_id`. |
| 068 | Capacidad nueva en `src/lib/auth/capacidades.ts`; no cambia ninguna existente. **Enmienda su regla de lectura de citas** para el operador (§ 7.1). Qué contactos y qué chats ve cada rol no cambia. |

### 2.4 Migraciones

La 078 es dueña de la `0049` y la 079 de la `0050`. **La 080 no necesita
ninguna**: `booking.sala_id`, `booking.conversation_id` y las restricciones de
exclusión ya existen (`src/lib/db/schema.ts`, tabla `booking`), y las
capacidades viven en código. Si al implementar aparece la necesidad de una
columna, la tarea se detiene y se avisa: no se elige número.

## 3. Constitution Check

| Principio | Cómo se cumple |
|---|---|
| I · Seguridad | Sin secretos nuevos. La lectura de ocupación no lleva nombres, teléfonos ni ids de citas. El operador lee más citas (las de sus sedes), pero ningún contacto ni chat más (§ 7.1). |
| II · Soberanía | Sin terceros nuevos. |
| III · Multi-tenancy | Toda consulta nueva pasa por `scoped()`; sin tablas nuevas. |
| IV · Idempotencia | Unir citas a un chat es un `UPDATE … WHERE conversation_id IS NULL`: repetirlo no cambia nada. Sin migración. |
| Sandbox | Las citas de prueba no entran en la ocupación ni se unen a un chat real; el panel solo agenda a contactos reales. |
| Módulos opcionales | Todo detrás de `AGENDA` + `PROFESIONALES` y del interruptor del negocio; rutas nuevas en `404` con la bandera apagada. |
| Definición de Hecho | Cada criterio tiene prueba unitaria con nombre o etiqueta de guion (o las dos): [tasks.md § Trazabilidad](tasks.md#trazabilidad). |

## 4. Mapa de archivos

### Nuevos

| Archivo | Contenido |
|---|---|
| `src/lib/time/semana-recursos.ts` | Reglas puras de la rejilla (§ 8.1). |
| `src/lib/agendar-semana.ts` | Reglas puras del panel y de «Buscar hueco» (§ 8.2). |
| `src/components/bookings/semana-recursos.tsx` | `SemanaRecursos`. |
| `src/components/bookings/riel-recursos.tsx` | `RielRecursos`. |
| `src/components/bookings/agendar-panel.tsx` | `AgendarPanel`. |
| `src/components/bookings/buscar-hueco.tsx` | `BuscarHueco`. |
| `src/server/agenda/profesionales/opciones-hora.ts` | `opcionesDelInstante` (pura) y `opcionesDeHora`. |
| `src/server/agenda/profesionales/ocupacion-semana.ts` | `armarOcupacion` (pura) y `ocupacionDeLaSemana`. |
| `src/server/agenda/unir-chat.ts` | `conversacionRealDe`, `unirCitasSinChat`. |
| `src/app/api/agenda/opciones-de-hora/route.ts` | `GET`. |
| `src/app/api/agenda/ocupacion/route.ts` | `GET`. |
| `scripts/e2e-agendar-semana.mjs` | Guion de API. |
| `scripts/e2e-agendar-semana-pantallas.mjs` | Guion de Playwright. |
| `tests/unit/agendar-semana-*.test.ts` | Una por tema (ver § 13). |
| `tests/e2e/us-agendar-semana.md` | El guion en prosa. |

### Que cambian

| Archivo | Cambio |
|---|---|
| `src/lib/auth/capacidades.ts` | `Capacidad` gana `"agenda.agendar"`; `operacion` la lleva con `"sedes"`; `owner`, con `"organizacion"`. |
| `src/server/agenda/profesionales/acceso.ts` | `CapacidadDeAgenda` gana `"agenda.agendar"`; funciones `sedesDondeAgenda`, `puedeAgendarEnSede`. |
| `src/server/agenda/acceso.ts` | `puedeAgendarDesdeCitas`, `gestionaCitaSinChat`. `filtroCitasDelActor` suma las sedes donde el actor agenda (§ 7.1). |
| `src/server/agenda/profesionales/motor.ts` | `EntradaMotor.salaPedidaId`; `calcularHuecos` lo cruza con el consultorio fijo del tramo y lo pasa por `soloSalaId` (de la 078). `elegirSala` no cambia. `ventanasDelDia` acepta `servicioId: null` (T14). |
| `src/server/agenda/profesionales/carga.ts` | `nombres.sala`; `cargarAgenda` (lo de `cargarEntrada` sin el tipo). |
| `src/server/agenda/profesionales/disponibilidad.ts` | `ConsultaProfesional.salaId`; `HuecoProfesional.sala`. |
| `src/server/agenda/profesionales/reserva.ts` | `resolverRecursos` acepta `salaId`. |
| `src/server/agenda/service.ts` | `createSessionBooking` acepta `salaId`. |
| `src/server/agenda/queries.ts` | `puedoGestionar` también en citas sin chat (P4). |
| `src/lib/agenda-profesionales.ts` | `textoSinPermiso` y sus cuatro textos (§ 7.2). |
| `src/lib/agenda-profesionales.ts` · `src/server/agenda/profesionales/contexto.ts` | `RecursosCalendario` gana `puedoAgendar: boolean`; `armarRecursos` lo recibe y lo copia; `recursosParaCalendario` lo calcula (`actor.politica["agenda.agendar"] !== undefined`). |
| `src/app/api/bookings/route.ts` | `POST`: `salaId`, permiso nuevo, unión al chat. |
| `src/app/api/bookings/[id]/route.ts` · `[id]/opciones/route.ts` | Permiso P4. En la primera, además, el resultado de la cita sin chat (P10, § 7.3) y el texto del `403` por caso (§ 7.2). |
| `src/app/(app)/bookings/page.tsx` | Le pasa a `BookingsClient` la moneda del negocio (`moneda`), para la línea de precio del panel (§ 8.3). |
| `tests/unit/profesionales-lectura.test.ts` | Tres casos de la 075 afirman que el operador **no** lee por sede: se reescriben a propósito, y a un cuarto se le corrige el título (§ 7.1). |
| `tests/unit/profesionales-patch-cita.test.ts` · `profesionales-reasignar.test.ts` · `profesionales-mis-citas.test.ts` | Solo el objeto de su `vi.mock` de los módulos de acceso: gana las funciones nuevas con su valor neutro (§ 7.2). Ningún caso ni afirmación cambia. |
| `src/app/api/calendar/availability/route.ts` | Parámetro `salaId`; cada hora trae `sala`. |
| `src/server/inbox/ingest.ts` | `getOrCreateConversation` llama a `unirCitasSinChat` cuando crea la conversación. |
| `src/lib/time/rejilla-recursos.ts` | Solo `export` delante de `fueraDe` (hoy privada). |
| `src/components/bookings/bookings-client.tsx` | Monta `SemanaRecursos`, el riel, el panel y «Buscar hueco» cuando `view === "semana"` y hay `recursos`. Prop nueva `moneda`, que pasa al panel. |
| `src/components/bookings/calendar-toolbar.tsx` | Prop opcional `onBuscarHueco`. |
| `scripts/lib/profesionales-rutas.mjs` | Las dos rutas `GET` nuevas, clasificadas `"403"` para el rol `profesional`. |
| `docs/agenda-profesionales.md`, `CLAUDE.md`, `AGENTS.md` | Una sección / una fila. |

**No se tocan**: `src/components/bookings/time-grid.tsx`,
`recursos-grid.tsx`, `src/components/bookings/booking-drawer.tsx`,
`src/components/inbox/agendar-hilo.tsx`,
`src/server/agenda/availability.ts`, todo `src/app/api/bot/`,
`docs/openapi.json`, `drizzle/`, `src/lib/db/schema.ts`,
`src/server/recordatorios/`; ni nada de lo que decide qué contactos y qué
chats ve cada rol: `src/server/inbox/acceso-tramos.ts` (`contactoVisible`,
`conversacionVisible`), `filtroLecturaCitas`, `contactoLegible` y
`conversacionLegible` (`src/server/agenda/acceso.ts`), y
`src/server/events/visibilidad.ts` (usa `filtroCitasDelActor` tal como
quede; no hay que editarlo).

## 5. Fases

| Fase | Hito | Qué entrega | Servidor |
|---|---|---|---|
| 0 | — | Entorno, línea base y la tabla de nombres reales de la 078 y la 079. | — |
| 1 | H1 · **Ver** | Etiquetas de doctor, consultorio y tipo; riel; foco con tira; franja de contexto; selector en móvil. Solo con datos que `GET /api/bookings` ya devuelve. | Nada. |
| 2 | H2 · **Agendar** | Sombras y franjas libres del foco; panel (con precio, sesiones y por qué se sugiere al doctor); consultorio pedido; crear contacto; mensajes; permisos; el operador lee las citas de sus sedes. | Capacidad, lectura por sede, motor, dos rutas nuevas, tres que cambian, textos del `403`, unión al chat. |
| 3 | H3 · **Buscar hueco** | Tipos, jornada, lista y rejilla. | Nada más (usa lo de la fase 2). |
| 4 | H4 · Cierre | Bandera y modo apagados, accesibilidad, documentos, Definición de Hecho. | — |
| 5 | H5 · Salida | Respaldo, despliegue y prueba en Oral 10. | — |

La fase 1 se puede desplegar sola: con foco, sombrea el horario del negocio
(como hoy) y no dibuja franjas.

## 6. Servidor

### 6.1 Capacidad y acceso

`src/lib/auth/capacidades.ts` — hoy `member` recibe el objeto `operacion` y
`supervisor` lo extiende (`...operacion`). Añadir la llave a `operacion` la
da a los dos:

```ts
const operacion = {
  "sedes.leer": "sedes",
  "tramo.leer": "sedes",
  "recepcion.enrutar": "numeros",
  "recepcion.leer": "numeros",
  "agenda.agendar": "sedes",        // 080
} satisfies Politica;
// owner: "agenda.agendar": "organizacion"   · admin y profesional: sin ella
```

`src/server/agenda/profesionales/acceso.ts`:

```ts
type CapacidadDeAgenda = "agenda.configurar" | "agenda.operar" | "agenda.agendar";

/** Sedes donde el actor agenda desde Citas. Con la bandera apagada, ninguna. */
export async function sedesDondeAgenda(actor: SessionContext): Promise<"todas" | string[]>;
//   = profesionalesEnabled() ? sedesConCapacidad(actor, "agenda.agendar") : []

export async function puedeAgendarEnSede(actor: SessionContext, sedeId: string): Promise<boolean>;
//   = puedeGestionarCitaEn(await sedesDondeAgenda(actor), sedeId)
```

`src/server/agenda/acceso.ts`:

```ts
/**
 * 080 — Agendar desde Citas sin llevar el chat. La persona tiene que ser
 * visible (`contactoVisible`) y la sede, una donde el actor agenda.
 */
export async function puedeAgendarDesdeCitas(
  actor: SessionContext,
  input: { contactId: string; sedeId: string }
): Promise<"si" | "sin_contacto" | "fuera_de_sede">;

/** PURA — P4 y P10: una cita sin conversación la gestiona, y le marca el resultado, quien agenda en su sede. */
export function gestionaCitaSinChat(
  sedes: "todas" | string[],
  cita: { conversationId: string | null; sedeId: string | null }
): boolean;
//   = cita.conversationId === null && puedeGestionarCitaEn(sedes, cita.sedeId)
```

`puedeAgendarDesdeCitas` lee el contacto con la misma consulta que
`contactoLegible` (mismo archivo): si no sale, `"sin_contacto"`; si sale y
`puedeAgendarEnSede` es falso, `"fuera_de_sede"`.

En el mismo archivo cambia `filtroCitasDelActor` (qué citas lee cada quien):
el detalle, con el código de hoy y el que queda, está en
[§ 7.1](#71-qué-citas-lee-cada-rol).

### 6.2 El consultorio pedido en el motor

`src/server/agenda/profesionales/motor.ts` (sobre la versión de la 078):

```ts
export type EntradaMotor = {
  // …lo de hoy, lo de la 078 (`reservasSala`) y lo de la 079 (`semilla`)…
  /** 080 — solo valen horas en ESTE consultorio. Un filtro más: no salta ninguna regla. */
  salaPedidaId?: string | null;
};
```

**`elegirSala` no se toca.** La 078 ya le da `soloSalaId` («solo este
consultorio sirve»), que `calcularHuecos` llena con el consultorio fijo del
tramo (`soloSalaId: tramo.salaId`). La 080 cambia **solo esa llamada** dentro
de `calcularHuecos`:

```ts
const pedida = e.salaPedidaId ?? null;
// El tramo fija un consultorio y la persona pidió otro: a esa hora no hay hueco.
if (pedida && tramo.salaId && tramo.salaId !== pedida) continue;
const sala = elegirSala({
  // …lo que ya pasa la 078 (profesionalId, reservasSala) y la 079 (salaIds)…
  soloSalaId: tramo.salaId ?? pedida,
});
```

Hoy, antes de la 078, ese sitio es el bucle
`for (const tramo of tramos) { … for (const t of inicios) { … const sala = elegirSala({ … }); if (sala === null) continue; … } }`
de `calcularHuecos`: la variable del tramo se llama `tramo` y un inicio se
descarta con `continue`. La 078 dice que conserva esa forma; T00 (fila N4b)
lo confirma en el código que quede. Nada más cambia en el motor. Lo que
sigue valiendo sin tocarlo, porque son los filtros de `elegirSala`:

- un consultorio pedido de otra sede que el tramo: lo descarta el filtro de
  sede;
- uno sin el equipamiento, o fuera de la lista del tipo (079): sus filtros;
- uno reservado a esa hora para otro doctor: `reservadaParaOtro` (078);
- uno ocupado, contando la limpieza: `ocupadoSala`.

`disponibilidad.ts`: `ConsultaProfesional` gana `salaId?: string | null`;
`huecosProfesional` lo copia a la entrada (`salaPedidaId`) en el mismo sitio
donde hoy pone el preferido: el objeto literal que pasa a
`calcularHuecos({ ...entrada, preferidoId, motivoPreferido, soloPreferido, sedePreferidaId, sedePreferidaPorHora, duracionMinutos })`,
unas líneas después de `const { entrada, nombres } = cargada;`.
`huecosProfesional` no valida ese id: un `salaId` que no existe o está
inactivo lo descarta la **ruta** `GET /api/calendar/availability` antes de
llamar (contrato § 5, T16); en `resolverRecursos` es un error (abajo).
`HuecoProfesional` gana `sala: { id: string; nombre: string }` y **conserva**
`salaId`. `carga.ts`: `EntradaCargada.nombres` gana
`sala: Record<string, string>`. Las salas activas ya se leen ahí para
`salasMotor`, pero ese `select` hoy no trae el nombre: se le añade
`nombre: sala.nombre`. (`nombres` hoy es `{ profesional, sede }`.)

`reserva.ts` — `resolverRecursos` gana `salaId?: string | null`:

1. Si viene `salaId` y la sala no existe, no está activa o es de otra
   organización: `BookingError("invalid", "Esa sala no existe.")`
   (`bookingErrorResponse` lo traduce a `422 invalid_body`). Se lee con
   `obtenerSala(organizationId, salaId)` de
   `src/server/agenda/profesionales/salas.ts`, que ya existe y va por
   `scoped()`; la columna es `sala.activa`.
2. Lo pasa a `buscarHueco` (`salaId`).
3. Si no hay hueco **y** venía `salaId`: vuelve a llamar a `buscarHueco` sin
   él. Si ahora sí hay: `BookingError("slot_taken", "Esa sala no se puede usar a esa hora.")`.
   Si tampoco: el de hoy, `"Ese horario acaba de ocuparse."`.

`service.ts` — `createSessionBooking` gana `salaId?: string | null` y lo pasa
a `resolverRecursos`. Con el modo apagado no llega a `resolverRecursos` (como
hoy) y el campo se ignora.

Los mensajes del servidor usan las palabras genéricas («sala»,
«profesional»), como los que ya existen en `reserva.ts`.

### 6.3 Opciones de una hora

`src/server/agenda/profesionales/opciones-hora.ts`. Tipos en el
[contrato § 3](contracts/agendar-desde-la-semana.md#3-get-apiagendaopciones-de-hora-nueva).

```ts
/** PURA. `entrada` es la del motor para ESE tipo y ESE día (cargada con `cargarEntrada`). */
export function opcionesDelInstante(
  entrada: EntradaMotor,
  pedido: {
    inicioMs: number;
    ahoraMs: number;
    profesionalId: string | null;
    salaId: string | null;
    /** Los consultorios que el actor puede usar (sus sedes), en el orden del motor. */
    salaIdsVisibles: string[];
    nombres: { profesional: Record<string, string>; sede: Record<string, string>; sala: Record<string, string> };
    /** Para `muy_lejos`. */
    maxDiasAdelante: number;
    /** 079 — de dónde sale el habitual (`"asistio"` | `"ultima_cita"`); `null` si no hay o si la 079 no está. Solo para `sugerencia`. */
    origenPreferido: string | null;
  }
): Omit<OpcionesDeHora, "mensajes">;

export async function opcionesDeHora(
  organizationId: string,
  actor: SessionContext,
  consulta: { startUtc: string; servicioId: string; profesionalId?: string | null; salaId?: string | null; contactId?: string | null; now?: Date }
): Promise<(OpcionesDeHora & { mensajes: { impedimento: MotivoOmision | null } | null }) | null>;
```

**Algoritmo de `opcionesDelInstante`** (`dur` = `entrada.duracionMinutos ??
entrada.servicio.duracionMinutos`; `fin` = `inicio + dur`; `dia` =
`dayIsoInTz(new Date(inicioMs), entrada.timezone)`):

*Problema de la hora* — el primero que aplique, o `null`:

| Orden | Código | Condición |
|---|---|---|
| 1 | `ya_paso` | `inicioMs < ahoraMs` |
| 2 | `aviso_minimo` | `inicioMs < entrada.minInicioMs` (`horas` = `(minInicioMs − ahoraMs) / 3 600 000`) |
| 3 | `muy_lejos` | `dia > addDaysISO(dayIsoInTz(new Date(ahoraMs), entrada.timezone), maxDiasAdelante)` — el mismo día que `hastaDia` de la ocupación (§ 6.4); lleva `dias: maxDiasAdelante`. **No** se compara con `entrada.hastaISO`: `opcionesDeHora` carga la entrada solo de `dia − 1` a `dia + 1`, así que ese campo nunca queda por detrás de `dia` |
| 4 | `fuera_de_paso` | los minutos de pared de `inicio` no son múltiplo de `entrada.pasoMinutos` |
| 5 | `cerrado` | ningún intervalo del negocio ese día contiene `[inicio, fin]`. Un festivo de la 078 **no** cuenta: no cierra nada (su criterio G4) |
| 6 | `cierre` | `!estaLibre(entrada.cierres, inicioMs, finMs)` |
| 7 | `nadie_puede` | ninguno de los anteriores y ningún doctor `puede` |

*Cada doctor* de `entrada.profesionales`, por `orden` y luego `id` — el
primer motivo que aplique; si ninguno, `puede: true`:

| Orden | Código | Condición |
|---|---|---|
| 1 | `no_hace_el_tipo` | no está en `profesionalesAptos(entrada.servicio, [p])` (con la 079, eso ya mira las exclusiones por doctor: N8), **o** tiene tramos ese día solo si no se mira el tipo (franja «solo algunos») |
| 2 | `no_atiende_ese_dia` | no tiene ningún tramo ese día (N1, sin tipo) |
| 3 | `fuera_de_horario` | ningún tramo (con tipo) contiene `[inicio, fin]`; lleva `ventanas` |
| 4 | `otra_sede` | viene `salaId` y los tramos que contienen la hora son de otra sede; lleva `sede` |
| 5 | `ocupado` | `!estaLibre(entrada.ocupadoProfesional[p.id] ?? [], inicioMs, finMs)`; lleva `desde` y `hasta` del primer intervalo que choca |
| 6 | `sin_sala` | con `salaId`: ese consultorio no vale para él (ver abajo); sin `salaId`: `elegirSala` de la sede de su tramo devuelve `null` |

Si la hora tiene un problema de 1 a 6, todos los doctores salen con
`puede: false` y `motivo: null` (el problema ya lo dice la alerta).

«El tramo de un doctor a esa hora» se decide **igual que en
`calcularHuecos`**, con sus mismas defensas. En particular, la de la 078: un
inicio de un tramo semanal se descarta si `[inicio, fin)` cruza un tramo de
fecha suelta de ese doctor ese día (manda la fecha suelta). Si
`calcularHuecos` deja esa regla en una función aparte, se llama a esa
función; si la deja dentro del bucle, T12 la saca a una función exportada y
las dos la usan (sin cambiar lo que devuelve `calcularHuecos`: sus pruebas
son la red). La prueba R2 incluye un día con fecha suelta para que esa
diferencia no pase.

`sugerido`: entre los que `puede`, el que devuelve `elegirProfesional` con la
regla, las citas del día y el preferido de `entrada` — la misma llamada que
hace `calcularHuecos` al agrupar por hora (hoy:
`elegirProfesional({ candidatos, totalAptos, regla, citasDelDia, preferidoId, motivoPreferido })`).
Con la 079 esa llamada gana argumentos (`rango`, de la regla de reparto, y
el orden por tipo): se copian tal cual de `calcularHuecos`; si la 079 deja
ese paso en una función aparte, se llama a esa función.

`sugerencia` (G12): `elegirProfesional` devuelve hoy
`{ profesional, motivo }` (`motivo: MotivoOferta`). Con un sugerido,
`sugerencia = { motivo, origen }`, donde `origen` es `pedido.origenPreferido`
si `motivo === "habitual"` y `null` en cualquier otro caso (la misma regla
con que la 079 llena `preferido.origen`). Sin sugerido —la hora tiene un
problema o nadie `puede`—, `sugerencia` es `null`. El motivo nunca es
`"pedido"`: el `profesionalId` de la consulta es «lo que está elegido en el
panel», no una petición al motor, así que no entra como preferido (el
preferido es solo el habitual del contacto).

Sobre el tope de días (`muy_lejos`): hoy el servidor **no** lo exige al
confirmar. `normalizarVentana` (`src/lib/time/slots.ts`) solo usa
`maxDaysAhead` cuando no llega `to`, y `buscarHueco` siempre lo manda. La
080 no cambia eso: `muy_lejos` es un aviso del panel, y la garantía R2 se
enuncia para horas sin problema (`hora.problema === null`). Que el servidor
no lo rechace queda decidido así para esta spec (spec, D13).

*Cada consultorio* de `salaIdsVisibles` — se evalúa para el **doctor
efectivo** `d`: el pedido si `puede`; si no vino ninguno, el sugerido; si no
hay ninguno, `d` es `null`:

| Orden | Código | Condición |
|---|---|---|
| 1 | `otra_sede` | `d` existe y su tramo a esa hora es de otra sede; lleva `profesional` y `sede` |
| 2 | `sin_equipamiento` | el tipo exige un equipamiento que la sala no tiene (`claveEquipamiento`, como `elegirSala`) |
| 3 | `no_admite_el_tipo` | 079 (N9): `entrada.servicio.salaIds` no es `null` y no incluye la sala |
| 4 | `fijada` | 078 (N3): el tramo de `d` a esa hora trae `salaId` y no es esta sala; lleva `profesional` y `sala` (el nombre de la fija) |
| 5 | `reservada` | 078 (N4): `reservadaParaOtro(entrada.reservasSala?.[s.id], d.id, inicioMs, finMs + limpieza)`; lleva `profesional` (el de la primera reserva que choca), `desde`, `hasta` |
| 6 | `ocupada` | `!estaLibre(entrada.ocupadoSala[s.id] ?? [], inicioMs, finMs + s.limpiezaMinutos · 60 000)`; lleva `desde` y `hasta` del primer intervalo que choca |

Con `d === null`, las salas salen con `puede: false` y solo los motivos 2, 3
y 6 (los que no dependen del doctor), o `motivo: null`. El `finMs` de los
motivos 5 y 6 es el mismo que usa `elegirSala` (duración más limpieza): si no,
la garantía R2 se rompe en el borde de una reserva.

`sugerida`: la que devuelve `elegirSala` para el tramo de `d`, llamada igual
que en `calcularHuecos` **sin** consultorio pedido (`soloSalaId: tramo.salaId`,
más `profesionalId`, `reservasSala` y `salaIds`).

**Garantía R2** (prueba `080 R2 …`): para todo instante del día, todo doctor
`p` y toda sala `s`: `opcionesDelInstante` con `profesionalId: p, salaId: s`
dice `p.puede && s.puede` **si y solo si** `calcularHuecos` de la misma
entrada con `preferidoId: p, soloPreferido: true, salaPedidaId: s` contiene
ese instante. La prueba recorre un día entero de una entrada fija, de paso en
paso.

`opcionesDeHora` (con base de datos): lee los ajustes; `cargarEntrada` con
`fromISO = dia − 1` y `toISO = dia + 1` (como `buscarHueco`), el preferido
igual que `huecosProfesional` cuando viene `contactId` legible
(`contactoLegible`): `resolverPreferido` con el habitual del contacto (y,
con la 079, lo que `huecosProfesional` haga en ese mismo paso);
`maxDiasAdelante` = `settings.maxDaysAhead`; `salaIdsVisibles` = salas
activas cuyas sedes están en `sedesDondeAgenda(actor)`; `origenPreferido` =
el `origen` que devuelve `doctorAnterior` de la 079 en ese mismo paso
(`null` sin contacto legible, sin habitual o sin la 079: N16); `mensajes`
según § 9.3. Un `profesionalId` que no está entre los profesionales que el actor
recibe en `recursos`, o un `salaId` que no está en `salaIdsVisibles`, **se
ignora** (se trata como si no hubiera venido: contrato § 3). Devuelve `null`
si el tipo no existe o está inactivo (la ruta responde `422`).

### 6.4 Ocupación de la semana

`src/server/agenda/profesionales/carga.ts` — se parte `cargarEntrada` en dos
sin cambiar lo que devuelve:

```ts
/** Todo lo de `cargarEntrada` salvo el tipo de cita. */
export async function cargarAgenda(organizationId: string, opts: {
  fromISO: string; toISO: string; now: Date; settings: CalendarSettings; excludeBookingId?: string;
}): Promise<{ agenda: Omit<EntradaMotor, "servicio" | "regla" | …>; nombres: … }>;
```

Hoy, de `EntradaMotor`, solo `servicio` depende del tipo (lo demás
—`profesionales`, `franjas`, `salas`, lo ocupado, `cierres`, horario, paso,
ventana, `minInicioMs`, `regla`, `citasPorDia`— sale igual para cualquier
tipo; `preferidoId`, `motivoPreferido`, `soloPreferido`, `sedePreferidaId` y
`duracionMinutos` los pone quien llama, no `cargarEntrada`). Con la 079 el
orden, el peso y las exclusiones de `profesionales` pasan a depender del
tipo: T14 mira qué lee `cargarEntrada` **por tipo** en el código que quede y
deja eso —y solo eso— fuera de `cargarAgenda`. `cargarEntrada` pasa a ser
«`cargarAgenda` más el tipo». Las pruebas de `tests/unit/profesionales-carga.test.ts` no cambian y
siguen verdes: es la red de este cambio.

`src/server/agenda/profesionales/ocupacion-semana.ts`:

```ts
/** PURA. Tipo `OcupacionSemana` en el contrato § 2. */
export function armarOcupacion(entrada: {
  agenda: /* lo de cargarAgenda */;
  fromISO: string; toISO: string;
  /** Lo que el actor ve en `recursos`: mismos ids. */
  profesionalIds: string[]; salaIds: string[];
  /** Las sedes que el actor ve, como las calcula `recursosParaCalendario`. */
  sedes: "todas" | string[];
  ahoraMs: number; maxDiasAdelante: number;
}): OcupacionSemana;

export async function ocupacionDeLaSemana(
  organizationId: string, actor: SessionContext,
  rango: { fromISO: string; toISO: string; now?: Date }
): Promise<OcupacionSemana>;
```

`armarOcupacion`:

- `ventanas`: por cada día del rango y cada doctor visible, los tramos de N1
  **sin tipo**, en hora de pared (`inicio`, `fin`), con `sedeId` y el
  `salaId` del tramo (N3: el consultorio fijo de una fecha suelta; `null` en
  el horario semanal). No hace falta mandar `reservasSala` aparte: una
  reserva **es** un tramo con `salaId`, y el cliente la lee de ahí (§ 8.1).
  **Solo los tramos de una sede que el actor ve**: es el mismo filtro con
  que `armarRecursos` (`contexto.ts`) recorta hoy `recursos.franjas`
  (`veSede`), y el que la 078 aplica a `recursos.fechas`. Un operador de
  Poblado ve a Dr. Gómez (atiende allí lunes, miércoles y viernes) pero no
  recibe sus tramos de martes y jueves en Laureles: para él, esos días
  Gómez «No atiende».
- `ocupado.profesionales`, `ocupado.salas`, `ocupado.cierres`: los de la
  entrada del motor, recortados al rango y solo de los ids visibles. Los de
  sala ya traen la limpieza sumada (`repartirOcupacion`).
- `desdeUtc` = `minInicioMs` (ahora + aviso mínimo); `hastaDia` =
  `addDaysISO(hoy, maxDiasAdelante)`, con `hoy` en la zona del negocio.
- Lo que ocupa son las citas en estado `agendada` o `realizada` que no son
  de prueba (`ESTADOS_QUE_OCUPAN`, constante **privada** de `carga.ts`:
  `armarOcupacion` no la necesita, recibe lo ya repartido).
- Nada más: ni ids de citas ni nombres.

**Por qué esta lectura sigue existiendo, y sigue siendo anónima, ahora que
el operador lee todas las citas de sus sedes** (decisión del 30-dic, § 7.1).
Con las citas que la pantalla ya tiene no se puede saber qué está libre:

| Lo que hace falta | Por qué no sale de las citas |
|---|---|
| Los tramos en que atiende cada doctor, resueltos **por fecha** | Las fechas sueltas de la 078 y su consultorio fijo; `recursos.franjas` solo trae el horario semanal. |
| Las ausencias que están en una solicitud todavía sin aprobar | Ocupan al doctor (N5) y no son una fila que la pantalla lea. |
| La limpieza de cada consultorio | Se suma al final de cada cita al repartir la ocupación (`repartirOcupacion`). |
| `desdeUtc`, `hastaDia`, `pasoMinutos` | Salen de los ajustes del negocio y del reloj del servidor. |
| Las citas de un doctor compartido **en una sede que el actor no ve** | El operador de Poblado no lee la cita de Dr. Gómez en Laureles, pero esa cita ocupa a Gómez. |

La última fila es la razón de que no lleve nombres ni ids: puede traer
tiempo de citas que el actor no lee. Lo que se quitó es el **dibujo**: el
bloque «Ocupado» existía solo para tapar las citas de la propia sede que el
operador no leía, y ya las lee. El tiempo ocupado que no es una cita en
pantalla (las tres filas del medio y la última) simplemente no es franja
libre; si alguien toca ese espacio, el panel dice el motivo.

`ocupacionDeLaSemana` usa los mismos ids que `recursosParaCalendario`
(`contexto.ts`) le daría al actor: reutiliza esa función para sacarlos, no
duplica su regla de sedes. Las `sedes` salen del mismo cálculo, que hoy es
una constante local de `recursosParaCalendario` (`"todas"` para quien lee
toda la organización; si no, `listarSedes(actor)`): T15 la saca a una
función exportada, `sedesDelCalendario(actor)`, sin cambiar su resultado.

### 6.5 Unir la cita al chat

`src/server/agenda/unir-chat.ts`:

```ts
/** La conversación REAL (no de prueba) del contacto, o null. Hay como mucho una. */
export async function conversacionRealDe(organizationId: string, contactId: string): Promise<string | null>;

/**
 * Une a `conversationId` las citas del contacto que no tienen conversación:
 * `kind = 'session'`, `status = 'agendada'`, `is_test = false`,
 * `scheduled_at > now()`. Devuelve cuántas. No envía nada. No lanza: si
 * falla, lo registra y devuelve 0.
 */
export async function unirCitasSinChat(organizationId: string, contactId: string, conversationId: string): Promise<number>;
```

Que hay como mucho una conversación real por contacto lo garantiza el índice
único `conversation_org_contact_real_uq` (`src/lib/db/schema.ts`).

`src/server/inbox/ingest.ts`, en `getOrCreateConversation`: hoy
`if (inserted[0]) return inserted[0];`. Pasa a:

```ts
if (inserted[0]) {
  if (agendaEnabled() && !inserted[0].isTest) {
    await unirCitasSinChat(organizationId, contactId, inserted[0].id);
  }
  return inserted[0];
}
```

Solo corre cuando la conversación **se crea** (una vez por contacto), no en
cada mensaje. `POST /api/contacts/{id}/start-conversation` también pasa por
`getOrCreateConversation`, así que abrir el chat con una plantilla une igual.

### 6.6 Rutas

Detalle en el [contrato](contracts/agendar-desde-la-semana.md).

| Ruta | Cambio |
|---|---|
| `GET /api/agenda/ocupacion` | Nueva. |
| `GET /api/agenda/opciones-de-hora` | Nueva. |
| `POST /api/bookings` | `salaId` en `kind: "session"`; permiso de § 7; unión al chat. |
| `GET /api/calendar/availability` | `salaId`; cada hora trae `sala`. |
| `PATCH /api/bookings/{id}` · `GET /api/bookings/{id}/opciones` | P4. En el `PATCH`, además, `action: "status"` en la cita sin chat de la sede (P10, § 7.3) y el texto del `403` por caso (§ 7.2). |
| `GET /api/bookings` | `puedoGestionar` con P4; `recursos.puedoAgendar`. |
| `GET /api/bookings` (la lista y el rango) · `GET /api/bookings/{id}` · `GET /api/calendar/availability?excludeBookingId=` · `GET /api/events` (`booking.updated`) | No cambia ni una línea de las rutas: al operador le llegan más citas porque todas leen con `filtroCitasDelActor` (§ 7.1). |
| `GET /api/contacts?q=` · `POST /api/contacts` · `GET /api/agenda/servicios` | Sin cambios: el panel las usa como están. De la tercera lee además `precioCentavos` y `sesiones` (los añade la 079: N15). |

`POST /api/bookings` (`src/app/api/bookings/route.ts`), rama `session`, en
este orden:

1. `modo` = `await modoProfesional(session.organizationId, settings)`. Si no
   hay modo, `salaId` se descarta y todo sigue como hoy.
2. Con `salaId`: se lee la sala con `obtenerSala(organizationId, salaId)`
   (`src/server/agenda/profesionales/salas.ts`; la rama `block` de esta
   misma ruta ya la usa). No existe o `activa === false` →
   `422 invalid_body` «Esa sala no existe.». Su `sedeId` es la sede de la cita.
3. Permiso: `puedeOperarContactoCita(session, contactId)` (la regla de hoy)
   **o**, solo con `salaId`, `puedeAgendarDesdeCitas(session, { contactId, sedeId })`.
   - ninguna y `"sin_contacto"` (o sin `salaId`) → `404` «Contacto no encontrado», como hoy;
   - ninguna y `"fuera_de_sede"` → `403 forbidden` «No puedes agendar en esa sede.».
4. Conversación: si el cuerpo trae `conversationId`, la comprobación de hoy
   (`puedeOperarConversacionCita`). Si **no** la trae y hay modo:
   `conversationId = await conversacionRealDe(organizationId, contactId)`.
5. `createSessionBooking({ …, sedeId: <la de la sala, si vino>, salaId })`.

## 7. Permisos

Con las dos banderas encendidas y el interruptor encendido:

| Acción | Propietario | Supervisor | Operador | Admin | Doctor (`profesional`) |
|---|---|---|---|---|---|
| Ver la Semana con riel y foco | sí, todo | sí, sus sedes | sí, sus sedes | sí (lee todo) | no (ve «Mis citas») |
| Leer `GET /api/agenda/ocupacion` | todo | sus sedes | sus sedes | `403` | `403` |
| Leer `GET /api/agenda/opciones-de-hora` | todo | sus sedes | sus sedes | `403` | `403` |
| Agendar desde la semana (`POST` con `salaId`) | cualquier sede | sus sedes | sus sedes | regla de hoy | no |
| Crear el contacto desde el panel | sí | sí | sí (necesita una sede) | regla de hoy | no |
| **Leer** las citas | todas | las de las personas que ve y todas las de sus sedes (regla de hoy) | **las de las personas que ve y todas las de sus sedes (P7)** | todas | las suyas |
| Mover / cambiar / cancelar una cita **sin chat** | sí | sus sedes | **sus sedes (P4)** | regla de hoy | no |
| Mover / cambiar / cancelar una cita **con chat** | sí (regla de hoy) | sus sedes (regla de hoy) | solo si lleva el chat (regla de hoy); si no, `403` con el texto de § 7.2 | regla de hoy | regla de hoy |
| Marcar el resultado de una cita **sin chat** | **sí (P10)**; hoy solo si la persona no tiene ningún chat | **sus sedes (P10)** | **sus sedes (P10)** | regla de hoy | regla de hoy (las suyas) |
| Marcar el resultado de una cita **con chat** | regla de hoy (solo si lleva el chat) | regla de hoy (solo si lleva el chat) | regla de hoy (solo si lleva el chat) | regla de hoy | regla de hoy (las suyas) |
| Abrir el contacto o el chat de una persona | regla de hoy | regla de hoy | regla de hoy (P8) | regla de hoy | — |
| Agendar desde el chat | regla de hoy | regla de hoy | regla de hoy | regla de hoy | — |

«Sus sedes» son las de `listarSedes(actor)` (lo que ya usa
`sedesConCapacidad`).

**Lo que hay hoy, comprobado en el código** (`POST /api/bookings`,
`src/app/api/bookings/route.ts`; `puedeOperarContactoCita`,
`src/server/agenda/acceso.ts`; `contactoOperable`,
`src/server/trabajo/acceso.ts`; `filtroCitasDelActor`,
`src/server/agenda/acceso.ts`; catálogo en `src/lib/auth/capacidades.ts`):

| Hoy | Propietario | Supervisor | Operador (`member`) | Admin | Doctor |
|---|---|---|---|---|---|
| Capacidades de agenda | `agenda.configurar` y `agenda.operar`: organización | las dos: sus sedes | ninguna | ninguna | ninguna (política vacía) |
| Citas que **lee** | todas | las de las personas que ve **y** todas las de sus sedes | las de las personas que ve (su sede, o un chat que ve) | todas | las suyas |
| **Crear** una cita a una persona **sin chat** | sí | **no**: `404` «Contacto no encontrado» | **no**: `404` | sí | no |
| Crear una cita a una persona **con chat que lleva él** | sí | sí | sí | sí | no |
| Crear una cita a una persona con chat que **lleva otro** (o nadie) | **no**: `404` | no: `404` | no: `404` | no: `404` | no |
| Mover / cancelar / reasignar una cita **sin chat** | sí | sí, en sus sedes (`agenda.operar`) | **no**: `403` si la lee, `404` si no | sí (persona sin chat) | no |
| Mover / cancelar / reasignar una cita **con chat** | sí (`agenda.operar`) | sí, en sus sedes | solo si lleva el chat | solo si lleva el chat | no (solo marca el resultado de las suyas) |
| **Marcar el resultado** de una cita de una persona **sin ningún chat** | sí | **no**: `403` | **no**: `403` | sí | solo las suyas |
| Marcar el resultado de una cita de una persona **con chat** | solo si lleva el chat | solo si lleva el chat | solo si lleva el chat | solo si lleva el chat | solo las suyas |

La «regla de hoy» para crear es, pues: la persona es visible
(`contactoVisible`) **y** quien agenda lleva su chat (`trabajoPropio` sobre
una conversación real vigente), o —solo quien lee toda la organización:
propietario y `admin`— la persona no tiene ninguna conversación real. El
`404` es deliberado: no revela si la persona existe. Con `conversationId` en
el cuerpo se comprueba además `puedeOperarConversacionCita` (`404`
«Conversación no encontrada»).

Para gestionar, con la bandera encendida: `puedeOperarCita` (misma regla,
sobre el contacto y la conversación de la cita) **o** `puedeGestionarCita`
(`agenda.operar` sobre la sede de la cita). Quien no puede y sí lee la cita
recibe `403` «Para cambiar esta cita tienes que llevar la conversación del
paciente…»; quien no la lee, `404`.

**Lo que cambia con la 080**: solo las celdas en negrita de la primera
tabla. En la práctica, lo nuevo es (1) crear con `salaId` a una persona
visible en una sede propia, para propietario, supervisor y operador, lleve
quien lleve el chat; (2) gestionar una cita sin chat de una sede propia,
que solo es nuevo para el operador (el supervisor ya podía por
`agenda.operar` y el propietario por las dos vías); (3) que el operador
lea todas las citas de sus sedes (§ 7.1); y (4) marcar el resultado de una
cita sin chat de una sede propia, nuevo para el supervisor y el operador
(§ 7.3). Nada cambia sin `salaId` al crear,
ni para el `admin`, ni para la cuenta del doctor. Mover o cancelar una cita
con chat sin llevarlo sigue siendo del propietario y del supervisor
(decisión del dueño del 30-dic); el operador recibe `403` con un texto que
le dice qué hacer (§ 7.2).

Las dos rutas nuevas empiezan así, en este orden:

```ts
if (!profesionalesEnabled()) return profesionalesDisabledResponse();   // 404
const cerrada = noParaProfesional(session); if (cerrada) return cerrada; // 403
if (!session.politica["agenda.agendar"]) return apiError(403, "forbidden", "No puedes agendar desde Citas.");
if (!(await modoProfesional(session.organizationId))) return apiError(404, "not_found", "No disponible");
```

### 7.1 Qué citas lee cada rol

Es la enmienda a la regla de lectura de la 068
([spec § Enmiendas](spec.md#enmiendas-a-otras-specs)). **Cambia una sola
función**: `filtroCitasDelActor` (`src/server/agenda/acceso.ts`). Hoy:

```ts
const sedes = actor.politica["agenda.operar"] === "sedes"
  ? await sedesConCapacidad(actor, "agenda.operar")
  : [];
```

Queda:

```ts
// 075 — las sedes donde opera; 080 — más las sedes donde agenda (P7).
// `sedesConCapacidad` devuelve lo mismo para las dos capacidades (las sedes
// del actor), así que basta preguntar una vez por la que tenga.
const capacidad =
  actor.politica["agenda.operar"] === "sedes" ? "agenda.operar"
  : actor.politica["agenda.agendar"] === "sedes" ? "agenda.agendar"
  : null;
const sedes = capacidad ? await sedesConCapacidad(actor, capacidad) : [];
```

El resto de la función no cambia: `enMisSedes`
(`inArray(booking.sedeId, sedes)`), `ausenciasDeMisDoctores` (los bloqueos
con `profesional_id` de los doctores que tienen franjas en esas sedes, solo
cuando quien llama lo pide) y `soyElProfesional` se calculan igual, y el
resultado sigue siendo `or(base, enMisSedes, ausenciasDeMisDoctores, soyElProfesional)`.

Reglas que hay que conservar, cada una con su prueba (T08b):

- **Es una suma.** `base` (las citas de las personas que el actor ve) sigue
  dentro del `or`: nadie deja de leer nada.
- **Solo el alcance `"sedes"` suma por sede** (ya lo dice el comentario de
  la función): una política con `agenda.agendar: "organizacion"` que no lea
  todos los tramos no gana lectura por eso.
- **Con la bandera apagada, nada**: la línea
  `if (!profesionalesEnabled()) return base;` va antes y no se mueve.
- **`admin` y la cuenta del doctor no tienen `agenda.agendar`**: el `admin`
  ya lee todo (`tramo.leer: "organizacion"` → `undefined`), y el doctor
  sigue leyendo solo por su perfil.
- **No se toca nada más de ese archivo**: `filtroLecturaCitas`,
  `contactoLegible`, `conversacionLegible`, `puedeOperarContactoCita`,
  `puedeOperarConversacionCita` y `puedeOperarCita` quedan igual. Tampoco
  `contactoVisible` ni `conversacionVisible`
  (`src/server/inbox/acceso-tramos.ts`).

Quién usa `filtroCitasDelActor` (ninguno se edita):

| Dónde | Para qué | Qué gana el operador |
|---|---|---|
| `listBookings` (`src/server/agenda/queries.ts`) | La lista de Citas sin rango. | Las citas de sus sedes. |
| `listBookingsInRange` (misma) — pide `ausenciasDeMisDoctores` cuando el calendario pide bloqueos largos | Día, Semana, Mes y Lista. | Las citas de sus sedes y las ausencias de sus doctores. |
| `getBookingById` (misma) | El detalle (`GET /api/bookings/{id}`), el `PATCH` (para decidir `403` o `404`), `GET /api/bookings/{id}/opciones` y `excludeBookingId` de `GET /api/calendar/availability`. | Abre el detalle de esas citas; si no puede cambiarlas recibe `403` (antes, `404`). |
| `eventoVisible`, caso `booking.updated` (`src/server/events/visibilidad.ts`) | La actualización en vivo. | La semana se refresca sola cuando cambia una cita de su sede. |

Qué trae una cita leída así: lo mismo que cualquier otra (`toListItem`):
la persona con su `id` y su nombre —**sin teléfono**: `contact` es
`{ id, name }`; ojo, cuando WhatsApp no dio nombre de perfil el nombre
guardado puede ser el propio número—, `conversationId`, título, notas, tipo,
doctor, consultorio, sede, y en el detalle el estado de recordatorios y
avisos.

**Lo que el operador puede abrir desde una cita de una persona que no ve
(P8)** — comprobado en el código del 30-dic:

| Desde el detalle | Qué pasa | Por qué |
|---|---|---|
| Ver la cita con todos sus datos | sí | `getBookingById` con el filtro nuevo. |
| «Abrir conversación» | El botón sale si la cita tiene conversación (`b.contact && b.conversationId`, `booking-drawer.tsx`) y lleva a `/inbox?contact=<id>`; la bandeja **no selecciona nada** si ese chat no está entre los que el actor ve (`inbox-client.tsx`: busca el contacto solo en la lista visible). No se lee ni un mensaje. | La bandeja sigue filtrando por tramos (068). Es lo que ya le pasa al supervisor desde la 075. |
| Abrir el contacto | `GET /api/contacts/{id}` → `404`. El detalle de la cita no enlaza a la ficha. | `contactoVisible` no cambia. |
| Buscarla en Contactos o en «Persona» del panel | No sale. | `GET /api/contacts?q=` filtra por contactos visibles. |
| Agendarle otra cita | `404` «Contacto no encontrado» (P2). | `puedeAgendarDesdeCitas` exige contacto visible. |
| Mover, cancelar o cambiar de doctor | Sin chat y en su sede: sí (P4). Con chat: `403` con el texto de § 7.2. | — |
| «Realizada» / «No asistió» | Sin chat y en su sede: sí (P10). Con chat que no lleva: `403` con el texto de hoy (lo marca quien lleva el chat o el doctor de la cita). | § 7.3. |

No se oculta «Abrir conversación» cuando el chat no es visible: haría falta
una llave nueva en cada cita de `GET /api/bookings` y tocar
`booking-drawer.tsx`; queda fuera de alcance (spec), igual que está hoy para
el supervisor.

Pruebas de la 075 que afirman la regla vieja
(`tests/unit/profesionales-lectura.test.ts`). Ese archivo saca la política
de cada rol del catálogo real (`politicaDelRol`), así que en cuanto el
operador tenga `agenda.agendar` y la función cambie, **tres casos se ponen
rojos y se reescriben a propósito**, y uno sigue verde con un título que ya
no es cierto (T08b dice cómo queda cada uno):

| Caso de hoy | Qué afirma | Qué pasa | Cómo queda |
|---|---|---|---|
| «el operador no gana citas por sede aunque alguien le simule sedes: no tiene agenda.operar» | Con sedes, el filtro del operador no nombra `booking.sede_id`. | Rojo. | «080 P7 el operador de Poblado: el filtro de hoy O las citas de Poblado»: mismas afirmaciones que el caso del supervisor que le sigue. |
| «el operador sigue como hoy: solo lo que ya veía, sin sede ni profesional» (`eventoVisible`) | Que la consulta del evento no nombra la sede. | Rojo. | «080 P7 el operador se entera de las citas de su sede»: la consulta nombra `booking.sede_id` con `sede_poblado`, y sigue sin nombrar `profesional_id`. |
| «el operador no gana ausencias, ni con la opción» | Que con `ausenciasDeMisDoctores` su filtro es el de hoy. | Rojo. | «080 P7 el operador ve las ausencias de los doctores de sus sedes»: las mismas afirmaciones que «075 V1 el supervisor ve las ausencias…». |
| «el operador sin perfil: exactamente el filtro de hoy, sin sede ni profesional» | Que al operador no se le suma nada. | Verde, porque el caso no le da sedes (`h.sedes = []`). | Solo cambia el título: «el operador sin sedes ni perfil: exactamente el filtro de hoy». |

Y un caso nuevo junto a «una política con agenda.operar de toda la
organización… no se abre sola»: lo mismo con
`{ "agenda.agendar": "organizacion", "tramo.leer": "sedes" }`.

### 7.2 El texto del `403` al cambiar una cita

`PATCH /api/bookings/{id}` responde `403` cuando el actor **lee** la cita y
no la puede cambiar (si no la lee, `404` «Cita no encontrada»). Hoy el
mensaje es siempre el mismo (`SIN_LA_CONVERSACION`,
`src/app/api/bookings/[id]/route.ts`):

> «Para cambiar esta cita tienes que llevar la conversación del paciente.
> Ábrela y pulsa «Tomar conversación», o pídele el cambio a quien la lleva.»

Con la 080 el operador va a leer muchas citas que no puede cambiar, y ese
texto manda a «tomar la conversación» también donde no hay ninguna. El
detalle de la cita (`booking-drawer.tsx`) muestra el mensaje del servidor
tal cual, en su alerta: no hay que tocar el componente.

Función nueva, **pura**, en `src/lib/agenda-profesionales.ts` (un archivo
sin imports de servidor, que ninguna prueba sustituye con `vi.mock`: así la
ruta la puede importar sin tocar los mocks de las pruebas de la 075):

```ts
export const SIN_LA_CONVERSACION = "…";   // el de hoy, se muda aquí desde la ruta sin cambiar una letra
export const SIN_EL_CHAT =
  "Para cambiar esta cita tienes que llevar la conversación de esta persona. Tómala con «Tomar conversación» o pídele el cambio a un supervisor de la sede de la cita.";
export const DE_OTRA_SEDE =
  "Esta cita no tiene chat y no es de una de tus sedes. Pídele el cambio a un supervisor de la sede de la cita o al propietario.";
export const RESULTADO_DE_OTRA_SEDE =
  "Esta cita no tiene chat y no es de una de tus sedes. Su resultado lo marca recepción o un supervisor de la sede de la cita, el propietario o el profesional de la cita desde su cuenta.";

/** 080 P9 — qué decirle a quien lee la cita y no la puede cambiar. */
export function textoSinPermiso(input: {
  /** `profesionalesEnabled() && session.politica["agenda.agendar"] !== undefined` */
  agendaDesdeCitas: boolean;
  action: string;
  conversationId: string | null;
}): string;
```

| `agendaDesdeCitas` | `action` | La cita | Texto |
|---|---|---|---|
| `false` | cualquiera | cualquiera | `SIN_LA_CONVERSACION` (el de hoy) |
| `true` | `cancel`, `reschedule`, `reassign` | con conversación | `SIN_EL_CHAT` |
| `true` | `cancel`, `reschedule`, `reassign` | sin conversación | `DE_OTRA_SEDE` |
| `true` | `status` | sin conversación | `RESULTADO_DE_OTRA_SEDE` |
| `true` | cualquier otro caso (`status` o el enlace de una cita con chat; `send_link`, `retry_link`, `retry_sync`) | — | `SIN_LA_CONVERSACION` |

La función no recibe la sede: no le hace falta. Quien tiene
`agendaDesdeCitas` y llega al `403` con una cita **sin** conversación es
porque la cita no es de una sede suya (o no tiene sede): si lo fuera, la
tercera vía le habría dejado pasar, tanto para mover o cancelar (P4) como
para marcar el resultado (P10, § 7.3).

Por qué cada uno es verdad:

- `SIN_EL_CHAT`: una cita con chat la cambia quien lleva el chat, el
  supervisor de la sede de la cita o el propietario (regla de hoy). Vale
  también para el supervisor de **otra** sede. Si el chat no está entre los
  que el actor ve, no puede tomarlo: le queda la segunda mitad de la frase.
- `DE_OTRA_SEDE`: quien agenda desde Citas y lee una cita sin chat que no
  puede cambiar es porque la cita no es de una sede suya (la lee porque ve
  a la persona) o porque la cita no tiene sede. En los dos casos la cambia
  el supervisor de esa sede o el propietario.
- `RESULTADO_DE_OTRA_SEDE`: el resultado de una cita sin chat lo marca quien
  agenda en la sede de la cita —recepción y el supervisor de esa sede, y el
  propietario— (P10) o el doctor de la cita desde su cuenta (075). No dice
  «toma la conversación»: no hay ninguna.
- `SIN_LA_CONVERSACION` para el **resultado de una cita con chat**: sigue
  siendo verdad palabra por palabra. Ese resultado lo marca quien lleva la
  conversación (la toma, o se lo pide a quien la lleva); el supervisor de la
  sede **no** puede, y por eso ahí no vale `SIN_EL_CHAT`, que lo nombra.

En la ruta, `sinPermiso` pasa a usarla. La cita ya está leída en ese punto
(`leerCita()`); `BookingListItem` trae `conversationId`:

```ts
const sinPermiso = async () => {
  const cita = await leerCita();
  if (!cita) return apiError(404, "not_found", "Cita no encontrada");
  return apiError(403, "forbidden", textoSinPermiso({
    agendaDesdeCitas: conProfesionales && session.politica["agenda.agendar"] !== undefined,
    action,
    conversationId: cita.conversationId ?? null,
  }));
};
```

Lo que **no** cambia: con la bandera apagada, para el `admin` y para la
cuenta del doctor, el texto es el de hoy; `GET /api/bookings/{id}/opciones`
sigue con «No puedes reasignar esta cita.»; ningún código de estado cambia.
Las pruebas de la 075 que afirman el texto de hoy
(`tests/unit/profesionales-patch-cita.test.ts`) arman la política a mano y
sin `agenda.agendar`, así que **el texto que esperan no cambia**; el guion
sin bandera (`A6 el supervisor que no lleva el chat recibe lo de siempre…`)
solo lo afirma con la bandera apagada.

**Los mocks de las pruebas de la 075.** Tres pruebas sustituyen
`@/server/agenda/acceso` entero por un objeto con solo las funciones que la
ruta usaba (`vi.mock("@/server/agenda/acceso", () => ({ puedeOperarCita … }))`):
`profesionales-patch-cita.test.ts`, `profesionales-reasignar.test.ts` y
`profesionales-mis-citas.test.ts`; la segunda hace lo mismo con
`@/server/agenda/profesionales/acceso`. En cuanto la ruta (o `queries.ts`)
importe de esos módulos una función nueva y la use, esas pruebas fallan con
«No "…" export is defined on the mock». No es un fallo del código: T17 les
añade a esos `vi.mock` la función que falta con su valor neutro
(`gestionaCitaSinChat: () => false`, `sedesDondeAgenda: async () => []`),
que deja la tercera vía apagada en las pruebas de la 075. En
`profesionales-mis-citas.test.ts`, además, `sedesDondeAgenda` se simula
(`async () => []`) aunque ese `vi.mock` conserve el módulo real: la sesión
de esa prueba sale del catálogo, el operador ya tiene `agenda.agendar`, y
la función real iría a leer sus sedes contra una base simulada que solo
sabe devolver citas. Es el único cambio permitido en esas pruebas: ningún
`it` ni ninguna afirmación se toca. Las otras pruebas que sustituyen
`@/server/agenda/acceso` entero (`agenda-permisos-api`, `agenda-meet-api`,
`profesionales-api-interna`) ejercitan `POST /api/bookings`: si T11 las
pone rojas, se arreglan igual (tasks, regla 15).

### 7.3 Marcar el resultado de una cita sin chat (P10)

Decisión del dueño del 30 de diciembre de 2026: «Realizada» y «No asistió»
de una cita **sin chat** los marcan también recepción y el supervisor, cada
uno en sus sedes.

**Quién lo decide hoy** (código del commit `16f83d0`). Una sola ruta:
`PATCH /api/bookings/{id}` con `{ action: "status", status: "realizada" | "no_show" }`
(`src/app/api/bookings/[id]/route.ts`). Antes de ejecutar nada, la ruta
exige una de estas dos cosas:

| Vía | Función | Qué pide |
|---|---|---|
| Operar la cita | `puedeOperarCita(session, id)` (`src/server/agenda/acceso.ts`) → `puedeOperarContactoCita` → `contactoOperable` (`src/server/trabajo/acceso.ts`) | La persona es visible **y** el actor **lleva** su chat (`trabajoPropio` sobre la conversación real), **o** el actor lee toda la organización (propietario, `admin`) y la persona **no tiene ninguna conversación real**. |
| Ser el doctor de la cita (075, solo con la bandera) | `perfilDelActor(session)?.id === cita.profesional.id`, y solo para `action === "status"` | La cuenta está vinculada al doctor de esa cita. No reabre una cancelada (`409 estado_incompatible`). |

Gestionar la sede (`puedeGestionarCita`, `agenda.operar`) abre mover,
reasignar y cancelar, pero **no** el resultado: la ruta lo dice en un
comentario y lo fija `tests/unit/profesionales-patch-cita.test.ts`
(«gestionar la sede tampoco abre el resultado…»). Por eso hoy, de una cita
sin chat, ni el supervisor ni el operador marcan nada.

**El cambio.** La tercera vía de P4 (`gestionaCitaSinChat`, § 6.1) pasa a
valer también para `status`. En la rama de la bandera encendida:

```ts
} else if (!(await puedeOperarCita(session, id))) {
  const cita = await leerCita();
  const gestiona = /* como hoy: cancel | reschedule | reassign, con puedeGestionarCita */;
  const esSuProfesional = /* como hoy: status, y es su doctor */;
  // 080 P4 y P10 — la cita SIN conversación de una sede donde el actor agenda:
  // moverla, reasignarla, cancelarla y marcar su resultado. Se calcula solo
  // si las dos vías de arriba dieron falso.
  const sinChatEnSuSede =
    cita !== null && !gestiona && !esSuProfesional &&
    (action === "cancel" || action === "reschedule" || action === "reassign" || action === "status") &&
    gestionaCitaSinChat(await sedesDondeAgenda(session), {
      conversationId: cita.conversationId ?? null,
      sedeId: cita.sede?.id ?? null,
    });
  if (!gestiona && !esSuProfesional && !sinChatEnSuSede) return sinPermiso();
}
```

Nada más se toca: ni `puedeOperarCita`, ni `contactoOperable`, ni
`markBookingStatus`, ni el `case "status"` de la ruta, ni la rama de la
bandera apagada. `send_link`, `retry_link` y `retry_sync` siguen fuera de la
tercera vía. `GET /api/bookings/{id}/opciones` (reasignar) conserva la
tercera vía de P4 y no sabe nada del resultado.

Alcance exacto, caso por caso (bandera encendida):

| La cita | Propietario | Supervisor | Operador | `admin` | Cuenta del doctor |
|---|---|---|---|---|---|
| Sin conversación, en una sede del actor | sí (**nuevo** cuando la persona ya tiene chat y la cita no se unió; lo demás ya podía) | **sí (nuevo)** | **sí (nuevo)** | como hoy: solo si la persona no tiene ningún chat | como hoy: solo si es su cita |
| Sin conversación, en otra sede (o sin sede) | sí (para él todas son suyas) | `403` `RESULTADO_DE_OTRA_SEDE` | `403` `RESULTADO_DE_OTRA_SEDE` | como hoy | como hoy |
| Con conversación | como hoy: solo si lleva el chat | como hoy | como hoy | como hoy | como hoy |
| Un bloqueo o una ausencia | como hoy | como hoy (no tienen sede: `puedeGestionarCitaEn` con una lista da falso) | como hoy | como hoy | como hoy |

Por qué `agenda.agendar` y no otra capacidad: los que nombró el dueño
(propietario; supervisor y recepción en sus sedes) son exactamente quienes
la tienen, con ese alcance. `agenda.operar` dejaría fuera a recepción, y el
`admin` y la cuenta del doctor no tienen ninguna de las dos, así que «no
cambian» sin escribir nada.

«Sin chat» es `booking.conversation_id IS NULL`: se mira **la cita**. No es
lo mismo que «la persona no tiene chat» (lo que mira `contactoOperable`).
Se cruzan así:

- La persona escribe **antes** de la cita → la cita futura se une al chat
  (M4, § 6.5) → es una cita con chat: su resultado lo marca quien lleve ese
  chat o el doctor. Recepción deja de poder marcarla por sede.
- La persona escribe **después** de la hora de la cita → M4 no une citas
  pasadas → la cita sigue sin conversación → la sigue marcando la sede.

**Lo que hace marcar el resultado** (`markBookingStatus`,
`src/server/agenda/service.ts`; no se toca). Nada de esto mira si hay chat,
así que con una cita sin chat pasa exactamente lo mismo:

| Efecto | Dónde | ¿Cambia algo sin chat? |
|---|---|---|
| Escribe `booking.status`. No comprueba el estado anterior ni la hora: quien puede marcar puede, por la API, marcar una cita futura o volver a `realizada` una cancelada (si el hueco está ocupado, `409 slot_taken`). La pantalla solo ofrece los botones en una cita «Agendada» (`booking-drawer.tsx`). | `markBookingStatus` | No. Es lo de hoy para quien lleva el chat; la 080 no añade ni quita condiciones (spec D18). |
| `no_show` deja libres al doctor y al consultorio; `realizada` los sigue ocupando. | `ESTADOS_QUE_OCUPAN` (`carga.ts`), `availability.ts` | No. La semana lo refleja al recargar la ocupación. |
| Con `realizada`, el doctor de la cita pasa a ser el **habitual** de la persona (`contact.profesional_habitual_id`), si la cita es una sesión real, tiene doctor y contacto, y el doctor sigue activo. Un fallo aquí no tumba la acción. | `fijarHabitualAlAsistir` (`src/server/agenda/profesionales/habitual.ts`) | No: lee la cita y el contacto, no la conversación. Lo nuevo es **quién** puede provocarlo: recepción y el supervisor, para personas agendadas por teléfono. Es lo que se quiere (la próxima vez el motor ofrece primero a ese doctor; con la 079, con el origen `"asistio"`). |
| Publica `booking.updated`. | `markBookingStatus` | No. Le llega también al operador de la sede (P7). |
| **Etapa del contacto**: no se mueve. El lead solo avanza al **crear** la cita (`advanceLeadStage`, desde `createSessionBooking`). | `service.ts` | No. |
| **Mensajes**: ninguno. El `case "status"` no llama a `avisarCambioDeCita`; el barrido de recordatorios solo mira citas `agendada` (`src/server/recordatorios/barrido.ts`), así que una cita marcada deja de esperar recordatorios. | ruta, `barrido.ts` | No. Además, sin chat no había nada que enviar. |
| **Resultados**: las citas del periodo se cuentan por estado, sin mirar el chat (`src/server/analytics/bot.ts`). | — | No en el código. En la práctica, las citas agendadas por teléfono dejan de quedarse para siempre en «Agendada» y pasan a contar como asistidas o no. |
| **Lo que ve el cerebro**: el contexto del contacto distingue la cita que ya empezó y nadie cerró (`unresolved`, hasta 7 días) de la última cerrada (`lastClosed`) (`src/server/agenda/context.ts`). | — | No. Si la persona escribe después, el agente la ve cerrada en vez de «sin resolver». |
| Conector de reunión (Zoom, Meet), atribución y CAPI | — | `markBookingStatus` no los toca. |

Pruebas: `agendar-semana-rutas.test.ts` (los casos `080 P10 …` de
[T17](tasks.md)) y las filas `P10 …` del guion de API y del de pantallas
([e2e.md](e2e.md)). Las dos pruebas de la 075 que fijan «gestionar la sede
no abre el resultado» siguen verdes sin tocarlas: en
`profesionales-patch-cita.test.ts` la tercera vía está apagada por el valor
neutro del `vi.mock` (§ 7.2), y siguen siendo ciertas para las citas con
chat.

## 8. Cliente

### 8.1 `src/lib/time/semana-recursos.ts` (pura)

```ts
export type Foco = { tipo: "profesional" | "sala"; id: string };

// — Fase 1 —
/** «Consultorio 2» → «C2»; «Sala azul» → «SA»; «Rayos» → «Ray». */
export function abreviarSala(nombre: string): string;
/** «Dra. Ruiz» → «RU» (sin el tratamiento); «Ana María Pérez» → «AP». */
export function inicialesDe(nombre: string): string;
/** Qué cabe en un bloque de `minutos` de alto repartido en `columnas`. */
export function contenidoDeCita(input: { minutos: number; columnas: number }): {
  lineas: 1 | 2 | 3; servicio: boolean;
  profesional: "completo" | "iniciales" | "oculto";
  sala: "completa" | "corta";
};
export function nombreAccesibleDeCita(cita, dia: string, timezone: string, v: Vocabulario): string;
export function esDelFoco(cita: { profesional: { id: string } | null; sala: { id: string } | null }, foco: Foco | null): boolean;
export function repartirPorFoco<T>(citas: T[], foco: Foco | null): { frente: T[]; tira: T[] };
/** La tira: una columna por consultorio con citas ese día, en el orden de `recursos.salas`. */
export function carrilesDeLaTira<T>(citas: T[], salas: RecursosCalendario["salas"]): { salaId: string | null; abreviatura: string; citas: T[] }[];
export function filasDelRiel(input: { recursos: RecursosCalendario; citas; dias: string[]; hoy: string; timezone: string }): {
  profesionales: { id: string; nombre: string; detalle: string; dias: boolean[]; hoy: number; semana: number }[];
  salas: { id: string; nombre: string; detalle: string | null; hoy: number; semana: number }[];
};
export function textoDeContexto(input: { foco: { nombre: string } | null; citas: number; minutosLibres: number | null; v: Vocabulario }): string;

// — Fase 2 —
export type OcupacionSemana = /* contrato § 2 */;
/** Tramos en que el foco atiende ese día, en minutos del día. Sala: el horario del negocio. */
export function ventanasDelFoco(input: { ocupacion: OcupacionSemana; foco: Foco; dia: string; weeklyHours }): Banda[];
export function sombrasDelFoco(input: /* igual */): Banda[];          // = fueraDe(ventanasDelFoco(…))
export function franjasLibres(input: { ocupacion: OcupacionSemana; foco: Foco; dia: string; salas: RecursosCalendario["salas"]; weeklyHours; timezone: string }): Banda[];
/** «2 h 30», «1 h», «30 min». */
export function textoDeTiempo(minutos: number): string;
export function resumenDelDia(input: { foco: Foco | null; dia: string; hoy: string; ventanas: Banda[]; libres: Banda[]; citas: number }): string;
/** 580 con paso 30 → 570. */
export function bajarAlPaso(minuto: number, pasoMinutos: number): number;
```

Reglas exactas:

- **`contenidoDeCita`**. El alto es `minutos × 48 / 60` px (48 px por hora,
  igual que `time-grid.tsx`).
  - `minutos >= 50` y `columnas <= 2`: 3 líneas (persona / tipo / doctor
    completo), sala completa.
  - `minutos >= 30`: 2 líneas (persona / tipo si `columnas === 1`, y doctor
    en iniciales), sala corta si `columnas >= 2`, completa si no.
  - menos: 1 línea (persona), doctor oculto, sala corta.
  - **La sala nunca es «oculta»**: el tipo lo impide (V1).
- **`franjasLibres`, foco en doctor `d`**. Por cada ventana `w` de `d` ese
  día: `w` menos `ocupado.profesionales[d]`, menos `ocupado.cierres`, menos
  lo anterior a `desdeUtc`; el resultado se cruza con la unión, sobre las
  salas que `d` puede usar en `w`, de «la sala está libre». Salas que puede
  usar: si `w.salaId` no es `null`, solo esa; si no, las de `w.sedeId` que en
  ese tramo no estén fijadas a otro doctor (alguna ventana de otro doctor con
  ese `salaId` que se cruce). Sala libre: fuera de `ocupado.salas[sala]`.
- **Foco en sala `s`**. El horario del negocio ese día (`workingBands`)
  menos `ocupado.salas[s]`, menos cierres, menos lo pasado; cruzado con la
  unión, sobre los doctores con ventana en la sede de `s` ese día que puedan
  usar `s` (su ventana no fija otra sala y `s` no está fijada a otro), de
  «ventana menos `ocupado.profesionales[doctor]`».
- Se unen los tramos pegados y se descartan los más cortos que
  `ocupacion.pasoMinutos`.
- **`resumenDelDia`**: `dia < hoy` → «{n} citas» (o «1 cita»); sin foco →
  igual; con foco: sin ventanas → «No atiende»; ventanas y 0 minutos libres
  → «Sin espacio»; si no → `textoDeTiempo` + « libres» (singular «1 h libre»).

### 8.2 `src/lib/agendar-semana.ts` (pura)

```ts
/** `diaDeLaSemana`: «lunes», en minúscula (para «No atiende el lunes.»). Quien llama lo saca de `longDayLabel(dia).split(",")[0]`. */
export function textoDelMotivoProfesional(m: MotivoProfesional, v: Vocabulario, diaDeLaSemana: string): string;
export function textoDelMotivoSala(m: MotivoSala, v: Vocabulario): string;
export function textoDelProblema(p: ProblemaDeHora, v: Vocabulario): string;
export function avisoDeMensajes(impedimento: string | null, nombre: string): string | null;
export function diasParaAgendar(dias: string[], hoy: string, hastaDia: string): string[];
export function horasDelDia(input: { dia: string; weeklyHours; pasoMinutos: number }): string[];   // "HH:mm"
export function consultaDeOpciones(estado: EstadoDelPanel, timezone: string): string | null;        // null = falta algo
export function cuerpoDeAgendar(estado: EstadoDelPanel, timezone: string): Record<string, unknown> | null;
export function textoDeCitaAgendada(input: { persona: string; diaLargo: string; hora: string; profesional: string; sala: string }): string;
export function huecosDeLaLista<T extends { startUtc: string; time: string; sede: { id: string } }>(slots: T[], f: { jornada: "todo" | "manana" | "tarde"; sedeIds: string[]; max: number }): T[];
export function textoSinHuecos(servicio: string, jornada: "todo" | "manana" | "tarde"): string;
/** G11 — «Precio: {precio} · {n} sesiones»; `null` si el tipo no tiene ni precio ni sesiones. */
export function textoDelDetalleDelTipo(tipo: { precioCentavos?: number | null; sesiones?: number | null }, moneda: string): string | null;
/** G12 — la frase de la 079 para el doctor sugerido, solo si es el elegido; `null` si no. */
export function textoDeLaSugerencia(opciones: Pick<OpcionesDeHora, "profesionales" | "sugerencia">, elegidoId: string | null): string | null;
```

- **`textoDelDetalleDelTipo`**: `precio = formatMoneyCents(tipo.precioCentavos, moneda)`
  (`src/lib/money.ts`; devuelve `null` sin precio). Partes, en este orden:
  `"Precio: " + precio` si `precio` no es `null`; `` `${tipo.sesiones} sesiones` ``
  si `tipo.sesiones` es un número (con una sola, «1 sesión»). Se unen con
  `" · "`; sin ninguna parte, `null`. Es la regla de la línea
  `agendar-detalle` de la 079 (N15), que desde el 30 de diciembre de 2026
  escribe el singular: con una sesión dice «1 sesión», igual que allí. **Si la
  079 dejó esa línea en una función exportada (T00, fila N15), se importa
  esa función y esta no se escribe.**
- **`textoDeLaSugerencia`**: `s` = el doctor con `sugerido: true`. Si no
  hay `s`, o `opciones.sugerencia` es `null`, o `s.id !== elegidoId` →
  `null`. Si no: `textoDelMotivo({ motivo: opciones.sugerencia.motivo, profesional: { nombre: s.nombre } }, opciones.sugerencia.origen)`
  (la función de la 079, N16; ya devuelve `null` con un motivo que no
  conoce). No se copian sus frases aquí.

Los textos, palabra por palabra, están en
[e2e.md § 5](e2e.md#5-textos-de-pantalla): los guiones buscan esos.

### 8.3 Componentes

Todos en `src/components/bookings/`, `"use client"`, con los componentes de
`src/components/ui/` (`Button`, `Input`, `Label`, `Badge`) y las clases que
ya usan `time-grid.tsx` y `recursos-grid.tsx` (`cal-off`, `booking-hatch`,
`kicker`, `bookingTone()` de `booking-look.ts`).

**`SemanaRecursos`** — misma estructura que `TimeGrid` (columna de horas,
cabecera fija, una columna por día de `datesOf(visibleRange("semana", …))`,
lunes a domingo), pero propia. Props:

```ts
{
  days: string[]; bookings: Booking[]; timezone: string; weeklyHours; today: string; nowMinutes: number;
  recursos: RecursosCalendario; foco: Foco | null;
  ocupacion: OcupacionSemana | null;            // null = fase 1, cargando o falló
  fantasma: { dia: string; inicioMin: number; minutos: number; titulo: string; detalle: string; valido: boolean } | null;
  huecos: { startUtc: string; dia: string; inicioMin: number; minutos: number; etiqueta: string }[];
  huecoResaltado: string | null;
  selectedId: string | null;
  onSelect(b: Booking): void;                    // la cita entera, como en `TimeGrid`: es lo que espera `select(b)` del cliente
  onAgendar(dia: string, minuto: number): void;  // franja libre o espacio vacío
  onHueco(startUtc: string): void;
}
```

Usa `bookingSegments`, `layoutOverlaps`, `dayHeading` y `hhmm` de
`src/lib/time/calendar.ts`. Marcas para los guiones: `data-semana-recursos`
en la raíz; `data-day="<dia>"` en cada columna; `data-cita="<id>"` en cada
bloque y `data-sala-chip` en su etiqueta; `data-tira` en la tira;
`data-sombra`; `data-libre="<dia>|<HH:mm>|<HH:mm>"` en cada franja;
`data-fantasma` (con `data-valido="true|false"`);
`data-hueco="<startUtc>"`; `data-resumen-dia="<dia>"` en la cabecera.

**`RielRecursos`** — `<nav aria-label="{Profesionales} y {salas}">` con
botones `aria-pressed`. En menos de 1024 px (`lg:` de Tailwind), un
`<select>` con `<label>` «Ver la semana de» y dos `<optgroup>`.
Props: `{ filas, foco, onFoco(foco | null) }`.

**`AgendarPanel`** — un solo `<dialog aria-label="Agendar cita">`: en 1024 px
o más se abre con `show()` (no modal, dentro de la columna del riel); en
menos, con `showModal()` (hoja con fondo; el navegador atrapa el foco y
cierra con Esc). Qué modo toca lo dice `matchMedia("(min-width: 1024px)")`.
Mismo patrón de `<dialog>` que `src/components/inbox/agendar-hilo.tsx`.
Lecturas: `GET /api/contacts?q=` (espera 250 ms tras la última tecla; mínimo
2 caracteres), `GET /api/agenda/servicios`, `GET /api/agenda/opciones-de-hora`
(cada vez que cambia algo de § G10; la respuesta vieja se descarta con
`AbortController`). Escrituras: `POST /api/contacts`, `POST /api/bookings`.
Recibe además la prop `moneda: string` (la del negocio).

Dos líneas de solo lectura, las dos `<p className="text-sm text-text-2">`:

- **Detalle del tipo (G11)**, entre el selector «Tipo de cita» y «Termina a
  las {hora}.»: `textoDelDetalleDelTipo(tipoElegido, moneda)`, con la marca
  `data-detalle-tipo`. Si devuelve `null`, el `<p>` **no se dibuja** (no
  queda un hueco). El esquema Zod con que el panel lee
  `GET /api/agenda/servicios` declara `precioCentavos: z.number().nullish()`
  y `sesiones: z.number().nullish()`: Zod descarta lo que el esquema no
  nombra, y sin eso la línea nunca saldría.
- **Por qué se sugiere (G12)**, debajo del grupo «Doctor»:
  `textoDeLaSugerencia(opciones, profesionalElegidoId)`, con la marca
  `data-motivo-sugerencia`. `null` → no se dibuja. El esquema Zod de
  `GET /api/agenda/opciones-de-hora` declara
  `sugerencia: z.object({ motivo: z.string(), origen: z.string().nullable() }).nullable()`.

**`BuscarHueco`** — ocupa el lugar del riel (o es hoja en menos de 1024 px).
Paso 1: tipos de `GET /api/agenda/servicios`. Paso 2:
`GET /api/calendar/availability?from=&to=&servicioId=&cualquiera=1` (más
`profesionalId` o `salaId` según el foco) y `huecosDeLaLista`.

**`BookingsClient`** — nuevo estado `foco`, `ocupacion`, `lateral`
(`"riel" | "panel" | "huecos"`), `borrador` del panel. Prop nueva
`moneda: string` (obligatoria: solo la página monta este componente), que
solo se le pasa a `AgendarPanel`: la página
(`src/app/(app)/bookings/page.tsx`) la lee como ya lo hacen
`src/app/(app)/layout.tsx` y `src/app/(app)/results/page.tsx`:

```tsx
const { currency } = await getBranding(session.organizationId);   // import { getBranding } from "@/server/branding"
// … <BookingsClient … moneda={currency} />
```

Con `view === "semana" && recursos !== null`:

- en vez de `TimeGrid`, la columna lateral (riel, panel o huecos) más
  `SemanaRecursos`; el `<select>` de doctor que hoy sale en Semana, Mes y
  Lista deja de salir **solo en Semana** (lo sustituye el riel);
- todo lo de la fase 2 y la 3 (ocupación, franjas, panel, «Buscar hueco»)
  depende de `recursos.puedoAgendar`; sin él queda lo de la fase 1;
- `ocupacion` se pide al entrar en Semana y cada vez que cambia el rango o
  llega `booking.updated` por `useEvents` (el mismo evento que ya recarga las
  citas); si falla, `ocupacion = null` y sale «No se pudieron calcular las
  horas libres.» con «Reintentar» (R8);
- `CalendarToolbar` recibe `onBuscarHueco`;
- el aviso de «Cita agendada» usa el estado `notice` que ya existe (hoy se
  pinta en un `<p className="text-sm text-text-2">` sin rol), que pasa a ser
  un `<p role="status">`, con el botón «Ver cita» (busca la cita por id
  entre las cargadas y llama a `select(b)`).

Con `recursos === null` (modo apagado) no se ejecuta ni una línea nueva: la
rama es la de hoy (`TimeGrid`, `openBlock`).

## 9. Mensajes: qué sale y qué no

### 9.1 Lo que hace el código hoy (comprobado)

| Hecho | Dónde |
|---|---|
| Crear una cita no envía nada a la persona: llama al conector de la reunión, avanza la etapa y publica `booking.updated`. | `createSessionBooking`, `src/server/agenda/service.ts` |
| Enviar el enlace de la reunión es una acción manual y exige conversación («La cita no tiene una conversación para enviar el enlace»). | `src/server/agenda/enviar-enlace.ts` |
| Un recordatorio se decide cuando llega su hora de envío. Si la cita no tiene conversación se anota **omitido** con `sin_conversacion`; lo ya anotado no se reintenta (solo se reintenta el estado `reintentar`). | `impedimentoDeCita` y `planificarRecordatorios`, `src/server/recordatorios/planificar.ts` |
| Al enviar se vuelve a mirar: sin conversación, canal que no es WhatsApp o sin identidad → omitido. | `src/server/recordatorios/envio.ts` (`sin_conversacion`, `sin_whatsapp`, `sin_identidad`) |
| El canal que se mira es el del **contacto**; la conversación, la de la **cita**. | `src/server/recordatorios/barrido.ts` (`canal: contact.channel`, `conversationId: booking.conversationId`) |
| Los avisos de cancelar, mover y cambiar de doctor tampoco salen sin conversación: `disponibilidad()` responde `disponible: false` con el motivo «La cita no tiene conversación». **Orden**: primero mira si es de prueba, después si hay plantilla elegida y aprobada (si no, el motivo es el de la plantilla, p. ej. «Elige la plantilla en Ajustes → Agenda → Recordatorios»), y solo después la conversación y el canal. | `src/server/recordatorios/avisos.ts` |
| El detalle de la cita deduce las filas de recordatorio **solo con los recordatorios del negocio encendidos**; entonces una cita sin conversación trae `estado: "no_se_enviara"`, `motivo: "sin_conversacion"`. Con ellos apagados dice «Los recordatorios están apagados». | `src/server/recordatorios/estado.ts`, `src/components/bookings/recordatorios-de-cita.tsx` |
| Nada en `src/server` escribe `booking.conversation_id` después de crear la cita. | `grep -rn "conversationId" src/server/agenda/service.ts` |
| Los textos «la cita no tiene conversación», «el paciente no está en WhatsApp» ya existen en el detalle. | `src/components/bookings/recordatorios-de-cita.tsx` |
| Una plantilla sale aunque la ventana de 24 h esté cerrada: con conversación, el recordatorio sale. | 070 |
| Hay como mucho una conversación real por contacto. | índice `conversation_org_contact_real_uq`, `src/lib/db/schema.ts` |
| Se puede abrir un chat con alguien que nunca escribió, con una plantilla, desde Contactos. | `src/app/api/contacts/[id]/start-conversation/route.ts`, `src/components/contacts/start-conversation.tsx` |

### 9.2 Lo que cambia

- **Al crear** (M3): si la persona tiene conversación real, la cita nace
  unida a ella aunque no llegue `conversationId` (§ 6.6, paso 4).
- **Después** (M4): al crearse la conversación, sus citas futuras sin chat se
  unen (§ 6.5). Como el recordatorio se decide cuando llega su hora, los que
  todavía no vencieron salen; los ya omitidos no.
- Ningún envío nuevo. Ninguna regla de la 070 cambia.

### 9.3 Lo que dice el panel

`opcionesDeHora` calcula `mensajes.impedimento` con `impedimentoDeCita`
(la función pura de la 070) sobre
`{ sinRecordatorios: false, contactoSinRecordatorios: contact.sinRecordatorios, conversationId: <conversacionRealDe>, canal: contact.channel }`.
El panel muestra `avisoDeMensajes(impedimento, nombre)`:

| `impedimento` | Texto |
|---|---|
| `sin_conversacion` | «Todavía no hay chat con {nombre}: no le van a llegar recordatorios ni avisos de esta cita. Avísale tú.» |
| `sin_whatsapp` | «{nombre} no escribe por WhatsApp: los recordatorios y avisos solo salen por WhatsApp.» |
| `contacto_sin_recordatorios` | «{nombre} pidió no recibir recordatorios.» |
| `null` | nada |

Y siempre, junto al botón: «Agendar aquí no le envía ningún mensaje a la
persona.» (M1). Para una persona recién creada el panel no espera al
servidor: muestra `sin_conversacion` de inmediato.

## 10. Casos de error

| Caso | Respuesta del servidor | Qué hace la pantalla |
|---|---|---|
| Consultorio de otra sede | `403 forbidden` | No ocurre desde el panel (solo lista los suyos); si ocurre, alerta con el mensaje. |
| Persona que el actor no ve | `404 not_found` | Alerta «No se encontró a esa persona.» |
| `salaId` que no existe o inactiva | `422 invalid_body` | Alerta con el mensaje y relee las opciones. |
| Doctor que no hace el tipo | `422 invalid_body` (hoy) | Igual. |
| Alguien ocupó la hora o el consultorio | `409 slot_taken` | Alerta con el mensaje, relee opciones y ocupación; no cierra el panel (G9). |
| Teléfono repetido al crear | `409 duplicate` | Busca por ese teléfono; si lo ve, lo elige; si no, el texto de G3. |
| Teléfono mal escrito | `422` | El mensaje bajo el campo. |
| El actor no tiene sede | `403 forbidden` de `POST /api/contacts` | El mensaje bajo el campo. |
| Falla `GET /api/agenda/ocupacion` | 5xx o red | Sin franjas ni sombras del foco; «No se pudieron calcular las horas libres.» + «Reintentar». Las citas siguen (R8). |
| Falla `GET /api/agenda/opciones-de-hora` | 5xx o red | «No se pudieron leer las opciones.» + «Reintentar»; el botón «Agendar cita» queda deshabilitado. |
| Respuesta con forma inesperada | — | Todo `fetch` nuevo valida con Zod; lo que no valida se trata como fallo. |
| Dos «Agendar cita» seguidos | — | El botón se deshabilita mientras guarda. |
| Hora pasada | `opciones` con `ya_paso` | No abre el panel desde la rejilla (L4); dentro del panel, alerta (G7). |
| Falla unir citas al chat | se registra y sigue | Nada: el mensaje entrante se procesa igual (R8). |
| El operador intenta mover, cancelar o marcar una cita que lee y no puede cambiar | `403 forbidden` con el texto de § 7.2 | El detalle de la cita lo muestra en su alerta, como hoy (no se toca `booking-drawer.tsx`). |
| Un tipo sin precio ni sesiones, o un código de moneda que `Intl` rechaza | — | Sin precio ni sesiones no hay línea (G11); con un código de moneda inválido `formatMoneyCents` ya escribe el número y el código en vez de romper (su `catch`). |
| `sugerencia` con un motivo que la pantalla no conoce | — | `textoDelMotivo` devuelve `null`: no hay línea (G12). |

## 11. Accesibilidad

- **Orden de tabulación**: barra → riel (o selector) → franja de contexto →
  rejilla (las citas y las franjas son botones, en orden de día y hora) →
  panel.
- **Riel**: `<nav>` con nombre; cada fila es un `<button aria-pressed>`.
- **Franjas libres**: `<button aria-label="Agendar con {foco}, {día largo}, libre de {HH:mm} a {HH:mm}">`.
  Con teclado abren el panel al principio de la franja.
- **Citas**: `<button aria-label>` completo (V1) y `title` igual.
- **La tira**: cada cita sigue siendo un botón con su nombre completo.
- **Panel**: `<dialog aria-label="Agendar cita">`; al abrir, el cursor va a
  «Persona»; al cerrar, vuelve al elemento que lo abrió (se guarda
  `document.activeElement` antes de abrir). Doctor y consultorio son
  `role="radiogroup"` con `role="radio"`, `aria-checked`, `aria-disabled` y
  el motivo unido con `aria-describedby`; flechas arriba/abajo cambian de
  opción saltando las deshabilitadas.
- **Esc**: con el panel o «Buscar hueco» abierto, lo cierra; sin ellos y con
  foco, quita el foco. Nunca las dos cosas con una sola pulsación.
- **Alertas**: el problema de la hora, `role="alert"`; avisos de mensajes y
  «Cita agendada», `role="status"`.
- **Movimiento**: el pulso de la cita nueva respeta
  `prefers-reduced-motion`. La app ya lo hace de forma global
  (`src/app/globals.css`: con `prefers-reduced-motion: reduce`, toda
  transición y animación dura 0,01 ms); donde haga falta quitar un
  desplazamiento, las utilidades `motion-reduce:` que ya usa
  `src/components/inbox/agendar-hilo.tsx`.
- **Tamaño de toque**: botones del riel y opciones del panel, 40 px de alto
  o más.

## 12. Temas y diseño

- Solo tokens de `src/app/globals.css`: no se escribe ningún color
  (`#…`, `rgb(`, `hsl(`) en los archivos nuevos. La Q de cierre lo busca con
  `grep`.
- Lo no hábil y las sombras del foco: la clase `cal-off` (token `--cal-off`,
  definido para claro y oscuro). Bloqueos: `booking-hatch`.
- Estado de la cita (agendada, realizada, no asistió, cancelada):
  `bookingTone()` de `booking-look.ts`, sin tocarlo.
- Franja libre: borde punteado y fondo de la marca muy suave
  (`border border-dashed border-brand bg-brand-soft`). `bg-brand-soft`
  existe (`brand.soft` = `var(--accent-soft)` en `tailwind.config.ts`, con
  valor para claro y oscuro). **Sin modificador de opacidad**
  (`border-brand/40` no genera ninguna clase: los colores `brand` son
  variables CSS sin canal alfa, y en el repositorio no hay ni un uso de
  `brand/NN`).
- Fuentes: las de `src/app/layout.tsx`. Ningún `<link>` ni `@import`.
- El guion de pantallas recorre la Semana en claro y en oscuro y afirma que
  los elementos clave existen y que nada se desborda; **no** juzga si se ve
  bien (queda en [lo que queda para el dueño](tasks.md#lo-que-queda-para-el-dueño)).

## 13. Pruebas

| Archivo (`tests/unit/`) | Qué prueba |
|---|---|
| `agendar-semana-bloques.test.ts` | `abreviarSala`, `inicialesDe`, `contenidoDeCita`, `nombreAccesibleDeCita` |
| `agendar-semana-foco.test.ts` | `esDelFoco`, `repartirPorFoco`, `carrilesDeLaTira`, `filasDelRiel`, `textoDeContexto` |
| `agendar-semana-franjas.test.ts` | `ventanasDelFoco`, `sombrasDelFoco`, `franjasLibres`, `resumenDelDia`, `textoDeTiempo`, `bajarAlPaso`; y L3 contra `calcularHuecos` |
| `agendar-semana-capacidad.test.ts` | catálogo de capacidades, `sedesDondeAgenda`, `puedeAgendarEnSede`, `gestionaCitaSinChat`, `textoSinPermiso` (§ 7.2) |
| `profesionales-lectura.test.ts` (de la 075; ya tiene el arnés que compila el SQL del filtro) | `filtroCitasDelActor` con la política real de cada rol: tres casos reescritos, un título y los casos nuevos `080 P7 …` y `080 P8 …` (§ 7.1). Es la **única** excepción a «las pruebas de la 080 van en `agendar-semana-*.test.ts`»: copiar ese arnés a otro archivo serían 120 líneas duplicadas |
| `agendar-semana-motor.test.ts` | `calcularHuecos` con `salaPedidaId`: solo, contra el consultorio fijo del tramo y contra una reserva de otro doctor |
| `agendar-semana-reserva.test.ts` | `resolverRecursos` con `salaId` (los tres errores) |
| `agendar-semana-opciones.test.ts` | `opcionesDelInstante`: cada motivo, sugerencias, `sugerencia` (motivo y origen) y R2 |
| `agendar-semana-ocupacion.test.ts` | `armarOcupacion`: ventanas por fecha, sin datos de nadie |
| `agendar-semana-rutas.test.ts` | las dos rutas nuevas, `POST /api/bookings`, y de `PATCH /api/bookings/{id}` la tercera vía (P4), el resultado de la cita sin chat (P10, § 7.3) y el `403`: banderas, permisos, códigos y textos |
| `agendar-semana-unir-chat.test.ts` | `getOrCreateConversation` llama a `unirCitasSinChat` solo al crear; un fallo no se propaga |
| `agendar-semana-panel.test.ts` | todo `src/lib/agendar-semana.ts`, incluidas `textoDelDetalleDelTipo` y `textoDeLaSugerencia` |
| `agendar-semana-cerebro.test.ts` | R6: las respuestas de `/api/bot/availability` y `/api/bot/bookings` no ganan llaves |

Patrón de siempre: sin Postgres, módulos simulados con `vi.mock`, las dos
banderas simuladas (reglas 4 y 5 de las tareas de la 075). Los guiones E2E y
sus tablas están en [e2e.md](e2e.md).

## 14. Riesgos

| Riesgo | Qué se hace |
|---|---|
| El código de la 078 o de la 079 queda distinto de sus documentos (`ventanasDelDia`, `elegirSala`, `reservadaParaOtro`, `cargarEntrada`, `atiendeServicio`, `salaAdmiteServicio`). | T00 lo mira primero y anota los nombres reales; las tareas citan «la función de N1», no una firma congelada. Si algo de N1–N5 falta, se detiene y se avisa. |
| Las franjas libres y el motor se desvían (una dice libre, el otro no). | Las franjas usan los tramos que calcula **el servidor** con la función del motor; la prueba L3 las cruza con `calcularHuecos`; y nunca prometen (S2). |
| Ampliar permisos sin querer. | El permiso nuevo exige `salaId`, contacto visible y sede propia; el guion `permisos` prueba los tres rechazos y que el chat sigue igual (P6). |
| `getOrCreateConversation` es camino caliente de la entrada de mensajes. | El `UPDATE` corre solo cuando la conversación se crea (una vez por contacto), no lanza, y tiene prueba de que un fallo no se propaga. |
| `bookings-client.tsx` ya es grande (842 líneas). | Lo nuevo vive en cuatro componentes; el cliente solo decide qué montar. La rama del modo apagado no cambia y la protege `e2e-calendario.mjs`. |
| `next dev` se queda sin memoria en corridas largas de Playwright. | Igual que en la 075: el guion de pantallas se corre reiniciando la app entre corridas. |
| Ampliar la lectura del operador más de lo decidido (que leer una cita le abra el contacto o el chat). | Solo cambia `filtroCitasDelActor`; `contactoVisible`, `conversacionVisible`, `contactoLegible` y `filtroLecturaCitas` no se tocan. Lo fijan la prueba `080 P8 …` y las filas `P8 …` del guion (el contacto sigue en `404`). |
| Queda tiempo ocupado sin bloque que lo explique (ausencia pedida sin aprobar, limpieza, la cita de un doctor compartido en otra sede). | No es franja libre y el panel dice el motivo al elegir esa hora (L2). Si recepción lo echa de menos, dibujarlo es un cambio de pantalla: la ocupación ya trae el dato. |
| El texto nuevo del `403` rompe una prueba que afirma el de hoy. | Los textos nuevos solo salen para quien tiene `agenda.agendar` y con la bandera encendida (§ 7.2); las pruebas de la 075 arman la política sin esa capacidad. A esas pruebas T17 solo les añade funciones neutras al `vi.mock` (§ 7.2), y la Q de la fase 2 las corre por nombre. |
| Abrir el resultado más de lo decidido (que la sede marque citas **con** chat, o que el `admin` o el doctor ganen algo). | La vía nueva exige `conversationId === null` y sede propia (`gestionaCitaSinChat`, pura y con prueba); los casos `080 P10 …` y las filas `P10 …` del guion fijan que con chat sigue en `403`. Las dos pruebas de la 075 sobre «gestionar la sede no abre el resultado» no se tocan. |
| Una cita agendada por teléfono se une al chat cuando la persona escribe (M4) y recepción deja de poder marcar su resultado por sede. | Es la regla decidida: con chat, lo marca quien lleva el chat o el doctor. El `403` lo dice (texto de hoy). Queda anotado para el dueño ([tasks](tasks.md#lo-que-queda-para-el-dueño)). |

## 15. Salida a Oral 10

1. Respaldo de la base desde Coolify.
2. Fusión en `codex/coolify-deploy`, `push` a `vocero` y a `origin` (sin
   `--force`), despliegue manual. No hay variable nueva ni migración.
3. `/api/health` → `features.profesionales: true`; con sesión,
   `GET /api/agenda/ocupacion?from=&to=` responde `200`.
4. Prueba en vivo con los doctores «Prueba» que ya están en producción: una
   cita agendada desde la semana a un contacto de prueba, y cancelarla.
5. Vuelta atrás: revertir el commit de la fusión y redesplegar. No hay datos
   que deshacer (una cita creada desde el panel es una cita normal).

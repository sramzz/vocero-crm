# 078 — Plan de implementación

[Spec](spec.md) · [Modelo de datos](data-model.md) ·
[Contrato](contracts/disponibilidad-por-fecha.md) · [Guiones E2E](e2e.md) ·
[Tareas](tasks.md)

Todo lo que este plan cita del código se abrió el 29 de diciembre de 2026 en
la rama `codex/coolify-deploy` (commit `ad2088c`). El código se señala por el
**nombre de la función**, no por número de línea: búscalo con `grep -n`. Lo
que no se pudo abrir está marcado **«por comprobar»** con el comando que lo
comprueba.

## 1. Resumen técnico

- **Una tabla de fechas que el motor lee como franjas.** `franja_fecha`
  guarda una fila por doctor, día y franja de horas, con consultorio opcional.
  `cargarEntrada` las convierte en `FranjaMotor` con dos campos nuevos
  (`fecha`, `salaId`) y `ventanasDelDia` las acepta junto a las semanales.
- **La reserva es un mapa del motor.** `EntradaMotor.reservasSala` dice, por
  consultorio, en qué horas está reservado y para quién. `elegirSala` y
  `quienesPueden` lo consultan. No hay restricción nueva en la base.
- **Un guardado = una operación.** Lo que se guarda desde la vista se
  convierte en una `OperacionFechas` (quitar, poner, ausencias, series) ya
  expandida y validada. Esa operación se aplica al instante o se guarda como
  propuesta de una solicitud de tipo `fechas`; aprobarla es aplicar la misma
  operación.
- **Horizonte.** El tope de `maxDaysAhead` sube a 120; `armarHuecos` salta a
  los primeros días con agenda cuando la ventana está vacía; `estaLibre` deja
  de recorrer listas enteras.
- **Sin terceros, sin colas, sin variables de entorno nuevas.**

Producción hoy (leído el 29 de diciembre): 2 consultorios en una sede; paso
de 20 min; `maxDaysAhead` 60; regla `orden`; 5 doctores, 2 de ellos sin
horario semanal; ningún tipo de cita exige especialidad.

## 2. Constitution Check

| Principio | Cómo se cumple |
|---|---|
| I · Seguridad | Sin secretos nuevos. Las rutas nuevas van dentro de `withAuth` y comprueban permiso por doctor y por sede. |
| II · Soberanía | Nada de terceros. Los festivos son una lista del negocio, sin servicio externo ni tabla de país. |
| III · Multi-tenant | `serie_fecha`, `franja_fecha` y `festivo` llevan `organization_id` NOT NULL; toda consulta pasa por `scoped()`. |
| IV · Idempotencia | Migración 0049 sin datos que rellenar; índice único contra el doble envío; los guiones corren dos veces sobre la misma base. |
| Sandbox | Las citas `is_test` siguen fuera de la ocupación (`ESTADOS_QUE_OCUPAN` e `isTest` en `cargarEntrada`) y de las afectadas (`citasFuturas`). |
| Módulos opcionales | Todo lo de fechas va tras `profesionalesEnabled()`: 404 con la bandera apagada. H1 y H6 son de la agenda base (bandera `AGENDA`). |

## 3. Mapa de archivos

### Nuevos

| Archivo | Qué es |
|---|---|
| `drizzle/0049_disponibilidad_por_fecha.sql` | La migración ([data-model § 4](data-model.md#4-la-migración-0049)). |
| `src/lib/disponibilidad-fechas.ts` | Tipos, límites y reglas **puras** de fechas: `validarRangos`, `expandirSerie`, `evaluarDia`, `estadoDeSala`, `fraseDeSerie`, `notaDelAgente`. |
| `src/lib/calendario-disponibilidad.ts` | Puro, de la pantalla: `mesesVisibles`, `barrasDelDia`, `resumenDelDia`, y el reductor de selección `seleccionar`. |
| `src/lib/copiar-horario.ts` | Puro: `copiarDia`, `copiarHorario`. |
| `src/server/agenda/profesionales/fechas.ts` | Leer, simular, guardar, quitar y aplicar fechas. |
| `src/server/agenda/profesionales/festivos.ts` | `leerFestivos`, `reemplazarFestivos`. |
| `src/app/api/agenda/disponibilidad/route.ts` | `GET`: la vista de un doctor. |
| `src/app/api/agenda/disponibilidad/profesionales/route.ts` | `GET`: el panel de doctores. |
| `src/app/api/agenda/disponibilidad/fechas/route.ts` | `POST`: guardar (y `?simular=1`). |
| `src/app/api/agenda/disponibilidad/fechas/quitar/route.ts` | `POST`: quitar (y `?simular=1`). |
| `src/app/api/agenda/festivos/route.ts` | `GET` y `PUT`. |
| `src/app/(app)/bookings/disponibilidad/semana/page.tsx` | El editor semanal de la cuenta del doctor (lo que hoy está en `/bookings/disponibilidad`). |
| `src/components/agenda/disponibilidad/disponibilidad-client.tsx` | La vista: estado, carga y armado. |
| `src/components/agenda/disponibilidad/calendario-meses.tsx` | Los tres meses y sus días. |
| `src/components/agenda/disponibilidad/panel-profesionales.tsx` | El panel izquierdo. |
| `src/components/agenda/disponibilidad/formulario-fechas.tsx` | El formulario (panel lateral u hoja inferior). |
| `src/components/settings/festivos-card.tsx` | La tarjeta «Festivos» de Ajustes → Agenda. |
| `scripts/e2e-disponibilidad.mjs`, `scripts/e2e-disponibilidad-pantallas.mjs`, `scripts/e2e-disponibilidad-sin-bandera.mjs` | Los guiones ([e2e.md](e2e.md)). |
| `tests/unit/disponibilidad-*.test.ts` | Las unitarias (una por tema; nombres en [tasks.md](tasks.md)). |
| `tests/e2e/us-disponibilidad.md` | El guion en prosa. |

### Que cambian

| Archivo | Qué cambia |
|---|---|
| `src/lib/db/schema.ts`, `src/lib/db/ids.ts` | Tablas, columna e índice ([data-model](data-model.md)). |
| `src/lib/agenda-profesionales.ts` | `PropuestaCambio` gana `fechas`; `SolicitudDto.tipo`; `RecursosCalendario.fechas`. |
| `src/server/agenda/settings.ts` | `LIMITS.maxDaysAhead.max`: 60 → 120. |
| `src/components/settings/agenda-client.tsx` | `max={120}` en «Agenda abierta (días)»; monta `FestivosCard`. |
| `src/server/agenda/spread.ts` | `armarHuecos`: el salto; `ConsultaDeHuecos` gana `windowStart` y `emptyUntil`. |
| `src/app/api/bot/availability/route.ts` | Solo si alguna rama no devuelve `query` entero (**por comprobar**: `grep -n "query" src/app/api/bot/availability/route.ts`). |
| `src/server/agenda/profesionales/motor.ts` | `FranjaMotor`, `ventanasDelDia`, `estaLibre`, `elegirSala`, `calcularHuecos`, `reservadaParaOtro` (nueva). |
| `src/server/agenda/profesionales/carga.ts` | Lee `franja_fecha`; `repartirFechas` (nueva); `leerPropuesta` entiende `fechas`. |
| `src/server/agenda/profesionales/reserva.ts` | `quienesPueden` y `EntradaDeReasignacion` respetan la reserva. |
| `src/server/agenda/profesionales/solicitudes.ts` | `citasAfectadas`, `prepararCambio`, `resumenDePropuesta`, `aprobarSolicitud`, `solicitudPendienteDe`, `cerrarSolicitudAbierta`. |
| `src/server/agenda/profesionales/franjas.ts` | `validarFranjas` no cambia; nueva `cruceConFechas`. |
| `src/server/agenda/profesionales/profesionales.ts` | `listarProfesionales`: `sedes` incluye las de fechas por venir. |
| `src/server/agenda/profesionales/modo.ts` | `requisitosDelModo`: vale un doctor con fechas por venir. |
| `src/server/agenda/profesionales/contexto.ts` | `armarRecursos` y `recursosParaCalendario`: `fechas`. |
| `src/server/agenda/service.ts` | `createBlock` acepta `serieFechaId`. |
| `src/app/api/bookings/route.ts` | `GET`: pasa el rango a `recursosParaCalendario`. |
| `src/lib/time/rejilla-recursos.ts`, `src/components/bookings/recursos-grid.tsx` | Sombras con fechas sueltas; banda de reserva. |
| `src/components/agenda/horario-profesional.tsx` | «Copiar horario de…», «Copiar a…»; el formulario de ausencias pasa a enlace. |
| `src/components/bookings/resolver-solicitud.tsx` | Muestra una solicitud de fechas (**por comprobar** qué lee de `propuesta`: `grep -n "propuesta" src/components/bookings/resolver-solicitud.tsx`). |
| `src/components/bookings/calendar-toolbar.tsx`, `src/app/(app)/bookings/page.tsx` | El interruptor «Citas \| Disponibilidad». |
| `src/app/(app)/bookings/disponibilidad/page.tsx` | Deja de pintar el editor semanal: pinta la vista. |
| `src/lib/nav.ts` | Sin cambio de rutas: «Mi disponibilidad» sigue apuntando a `/bookings/disponibilidad`. |
| `docs/openapi.json`, `tests/unit/openapi.test.ts` | Las dos llaves nuevas de `query`. |
| `scripts/lib/profesionales-e2e.mjs`, `scripts/lib/profesionales-fechas.mjs` | `limpiarEstado` limpia las tablas nuevas; `diaLejano`. |
| `scripts/e2e-profesionales-pantallas.mjs` | La fila D3 y la sección `doctor` (rutas que se mueven). |
| `package.json` | Tres `test:e2e:disponibilidad*`. |
| `docs/agenda-profesionales.md`, `AGENTS.md`, `specs/015-motor-agenda-universal/data-model.md`, `specs/015-motor-agenda-universal/contracts/agenda.md` | Documentación. |

**No se tocan**: `src/server/agenda/availability.ts` (motor clásico),
`src/components/bookings/block-dialog.tsx`, `src/app/api/bot/bookings/route.ts`
(es de la 077), nada de Nea.

## 4. Horizonte y reparto

### 4.1 El tope

`LIMITS.maxDaysAhead` en `src/server/agenda/settings.ts` pasa a
`{ min: 1, max: 120 }`. `upsertSettings` ya recorta con `clampInt`. El
`<Input id="ahead">` de `agenda-client.tsx` pasa a `max={120}`. La ventana
tope de verdad es `MAX_DIAS_VENTANA = 400` en `src/lib/time/slots.ts`: no se
toca. Los comentarios de `slots.ts` que dicen «60» se corrigen.

### 4.2 `estaLibre` sin recorrer la lista entera

Hoy `estaLibre(intervalos, desdeMs, hastaMs)` hace `Date.parse` de cada
intervalo en cada llamada, y `calcularHuecos` la llama por cada inicio
candidato, tres veces (doctor, cierres, cada consultorio). En el reparto del
cerebro se calcula **todo el horizonte** en cada consulta
(`ofrecerPorProfesional` llama a `huecosProfesional` sin ventana cuando no hay
`date`). Con 120 días el coste se duplica o más.

Cambio, **sin tocar la firma**:

```ts
type Indice = { n: number; inicios: number[]; maxFin: number[] };
const INDICES = new WeakMap<IntervaloUtc[], Indice>();
```

- `indiceDe(intervalos)`: si no hay índice para esa lista, o su `n` no es
  `intervalos.length`, lo construye: convierte a milisegundos (descarta los
  `NaN`), ordena por inicio y guarda en `maxFin[i]` el mayor fin de los
  primeros `i + 1`.
- `estaLibre`: lista vacía → `true`. Si no, busca con búsqueda binaria
  cuántos intervalos empiezan **antes** de `hastaMs` (`k`); está libre si
  `k === 0` o `maxFin[k - 1] <= desdeMs`.

Da el mismo resultado que hoy (un intervalo cruza si `inicio < hastaMs` y
`fin > desdeMs`) en tiempo logarítmico. La prueba compara las dos formas con
datos al azar de semilla fija.

### 4.3 El salto del reparto (`armarHuecos`, puro)

Solo en la rama **sin** `date` y **con** `days`:

1. Calcula `ventanaHasta` como hoy.
2. `enVentana` = los de `todos` con día entre `hoy` y `ventanaHasta`.
3. Si `enVentana` está vacío, busca el **primer** hueco de `todos` con día
   mayor que `ventanaHasta` y menor o igual que `horizonEnd`. Si existe:
   `desde = su día`; `hasta = min(addDaysISO(desde, days - 1), horizonEnd)`;
   `emptyUntil = addDaysISO(desde, -1)`. Si no existe, nada cambia.
4. Reparte con `spreadByDay` los de `desde`…`hasta` (mismos `limit` y
   `perDay`).
5. `coveredUntil` = el último día incluido si el reparto se llenó; si no,
   `hasta`.

`ConsultaDeHuecos` gana:

```ts
  /** Primer día de la ventana repartida. Hoy, salvo que el reparto saltó. null con `date`. */
  windowStart: string | null;
  /** Con salto: último día revisado SIN horas (el anterior a `windowStart`). Si no, null. */
  emptyUntil: string | null;
```

Sirve a las dos agendas: la ruta clásica y `ofrecerPorProfesional` ya le pasan
todo el horizonte en `todos`. Las ofertas se registran como hoy
(`replaceOffers` / las de profesional) con los huecos que salen.

**Por comprobar** (lo hace la sección `cerebro` del guion): que
`POST /api/bot/bookings` acepta una oferta a 75 días. Nada del código leído
lo impide, pero no se abrió esa ruta (es de la 077).

## 5. El motor (`motor.ts`, puro)

Estas son las formas exactas. La 079 y la 080 construyen sobre ellas
([§ 12](#12-convivencia-con-las-otras-specs)).

```ts
export type FranjaMotor = {
  profesionalId: string; sedeId: string; dia: WeekdayKey;
  inicio: string; fin: string; servicioIds: string[] | null;
  /** 078 — Fecha suelta: «YYYY-MM-DD». Ausente o null = franja semanal. Con fecha, `dia` es su día de la semana. */
  fecha?: string | null;
  /** 078 — Solo con `fecha`: consultorio fijo. Ausente o null = cualquiera libre. */
  salaId?: string | null;
};

/** 078 — Un consultorio reservado para un profesional. */
export type ReservaSala = IntervaloUtc & { profesionalId: string };

export type EntradaMotor = {
  /* … todo lo de hoy … */
  /** 078 — salaId → reservas. Ausente = sin reservas. */
  reservasSala?: Record<string, ReservaSala[]>;
};
```

### `ventanasDelDia`

Misma entrada. Devuelve
`{ sedeId: string; desdeMs: number; hastaMs: number; salaId: string | null; deFecha: boolean }[]`.

- Una franja con `fecha` entra si `fecha === diaISO`; una sin `fecha`, si
  `dia` es el día de la semana (como hoy).
- El recorte contra `horarioNegocio[dia]` no cambia: un día que el negocio no
  abre devuelve `[]` también para una fecha suelta (F4).
- `salaId` = `franja.salaId ?? null`; `deFecha` = `franja.fecha != null`.

Quien ya la usa (`calcularHuecos`, `quienesPueden`) lee `sedeId`, `desdeMs` y
`hastaMs`: las llaves nuevas no rompen nada.

### `reservadaParaOtro` (nueva, exportada)

```ts
export function reservadaParaOtro(
  reservas: ReservaSala[] | undefined,
  profesionalId: string | null,   // null = no se sabe quién: cualquier reserva cuenta
  desdeMs: number,
  hastaMs: number
): boolean
```

`true` si alguna reserva cumple `inicio < hastaMs && fin > desdeMs` y su
`profesionalId` no es el dado.

### `elegirSala`

Tres entradas opcionales más:

```ts
export function elegirSala(input: {
  salas: SalaMotor[]; sedeId: string; equipamientoRequerido: string | null;
  ocupadoSala: Record<string, IntervaloUtc[]>;
  inicioMs: number; duracionMinutos: number;
  /** 078 — Para quién se busca. Sin él, toda reserva cuenta como ajena. */
  profesionalId?: string | null;
  /** 078 */
  reservasSala?: Record<string, ReservaSala[]>;
  /** 078 — Solo este consultorio sirve (consultorio fijo). null o ausente = cualquiera. */
  soloSalaId?: string | null;
}): SalaMotor | null
```

Orden de filtros: sede → equipamiento → `soloSalaId` (si viene, solo esa) →
orden. Un consultorio sirve si está libre en `ocupadoSala` de `inicioMs` a
`finMs = inicioMs + (duración + limpieza)` **y**
`!reservadaParaOtro(reservasSala?.[sala.id], profesionalId ?? null, inicioMs, finMs)`.
El mismo `finMs` para las dos comprobaciones: por eso la cita de otro doctor
cuya limpieza entra en la reserva no se ofrece (K3).

### `calcularHuecos`

Dos cambios dentro del bucle de candidatos:

1. Por doctor y día, separa los tramos `deFecha` de los semanales. Un inicio
   `t` de un tramo **semanal** se descarta si `[t, t + duración)` cruza algún
   tramo `deFecha` de ese doctor ese día. Es una defensa: los datos no deben
   traer ese cruce (F3, Y6), pero si lo traen manda la fecha suelta.
2. `elegirSala` recibe `profesionalId: profesional.id`,
   `reservasSala: e.reservasSala` y `soloSalaId: tramo.salaId`.

Lo demás (orden, preferido, sede preferida, un doctor por hora) no cambia.

### Carga y fachada

`cargarEntrada` (`carga.ts`):

- una consulta más en el `Promise.all`: las filas de `franja_fecha` con
  `fecha >= fromISO` y `fecha <= toISO` (texto ISO: se compara como texto),
  con `scoped()`;
- `leerPropuesta` devuelve también
  `{ tipo: "fechas", operacion, dias }` cuando `p.tipo === "fechas"` y
  `p.operacion` es un objeto con `quitar` y `ausencias` en forma de lista;
- por cada solicitud pendiente de tipo `fechas`: sus `operacion.quitar` van a
  un conjunto `enSolicitud`, y sus `operacion.ausencias` ocupan al doctor
  igual que las de tipo `ausencia` (`agregar(ocupacionDeSolicitudes, …)`);
- llama a la función pura nueva y añade su resultado a la entrada:

```ts
export type FilaFecha = {
  id: string; profesionalId: string; sedeId: string;
  fecha: string; inicio: string; fin: string; salaId: string | null;
};

export function repartirFechas(filas: FilaFecha[], ctx: {
  timezone: string;
  profesionalesActivos: ReadonlySet<string>;
  sedesActivas: ReadonlySet<string>;
  /** salaId → sedeId, solo las activas de sedes activas. */
  salasActivas: ReadonlyMap<string, string>;
  /** ids de `franja_fecha` que una solicitud de fechas pendiente quita. */
  enSolicitud: ReadonlySet<string>;
}): { franjas: FranjaMotor[]; reservasSala: Record<string, ReservaSala[]> }
```

  Reglas de `repartirFechas`:
  - descarta las filas de un doctor inactivo o de una sede retirada;
  - el consultorio vale solo si está en `salasActivas` **y** es de la sede de
    la fila; si no, se trata como `null` (K6);
  - **franja**: una por fila que **no** está en `enSolicitud`:
    `{ profesionalId, sedeId, dia: weekdayKeyOf(fecha, timezone), inicio, fin, servicioIds: null, fecha, salaId }`
    (si `weekdayKeyOf` devuelve `null`, se descarta);
  - **reserva**: una por fila con consultorio válido, **esté o no** en
    `enSolicitud`: `{ startUtc, endUtc, profesionalId }` con
    `zonedWallClockToUtc(fecha, inicio | fin, timezone)` (devuelve
    `Date | null`: si alguno es `null`, sin reserva).

`EntradaCargada.entrada` es `Omit<EntradaMotor, …>`: gana `reservasSala` sin
tocar el tipo. `huecosProfesional` y `buscarHueco`
(`disponibilidad.ts`) no cambian: reciben la entrada ya completa, así que
**volver a calcular al confirmar respeta la reserva** (RG2).

### `quienesPueden` (`reserva.ts`)

`EntradaDeReasignacion` añade `"reservasSala"` a su `Pick`. Con
`finSalaMs = finMs + limpieza del consultorio de la cita`:

- **Doctores** (pasar la cita a otro, a la misma hora y en el mismo
  consultorio): además de lo de hoy, el tramo que contiene la cita debe tener
  `salaId === null` o `salaId === cita.salaId`, y el consultorio de la cita no
  puede estar reservado para otro:
  `!reservadaParaOtro(entrada.reservasSala?.[cita.salaId], p.id, inicioMs, finSalaMs)`
  (si la cita no tiene consultorio, esta parte no aplica).
- **Consultorios** (cambiar de consultorio): además de lo de hoy,
  `!reservadaParaOtro(entrada.reservasSala?.[s.id], cita.profesionalId, inicioMs, finMs + s.limpiezaMinutos · 60000)`.

`reasignarCita` no cambia: valida contra `opcionesDe`, que usa
`quienesPueden`.

## 6. Guardar fechas (`fechas.ts`)

### Reglas puras (`src/lib/disponibilidad-fechas.ts`)

```ts
export function validarRangos(rangos: { inicio: string; fin: string }[]): string | null
```
Devuelve la primera frase que aplique, o `null`: «Falta al menos una franja de
horas.»; «Las horas van en múltiplos de 5 minutos.»; «La hora final debe ser
después de la inicial.»; «Dos franjas se cruzan. Ajusta las horas.»; «Un día
admite hasta 6 franjas.».

```ts
export function expandirSerie(
  regla: { dias: WeekdayKey[]; desde: string; hasta: string; omitirFestivos: boolean },
  festivos: ReadonlySet<string>
): { fechas: string[]; festivosOmitidos: string[] }
```
Recorre con `eachDateInRange(desde, hasta)` y se queda con los días cuyo
`weekdayKeyOfDate` está en `regla.dias`. Con `omitirFestivos`, los que están
en `festivos` van a `festivosOmitidos`.

```ts
export function evaluarDia(input: {
  fecha: string;
  clase: "atiende" | "no_atiende";
  rangos: { inicio: string; fin: string }[];   // con «todo el día»: []
  todoElDia: boolean;
  hoy: string;
  horarioNegocio: WeeklyHours;
  semanales: FranjaDto[];                          // del profesional
  fechas: { fecha: string; inicio: string; fin: string }[];   // suyas, sin las que este guardado reemplaza
  ausencias: { fecha: string; inicio: string; fin: string; motivo: string | null }[];  // suyas, en hora de pared, sin las que reemplaza
  diasEnPendientes: ReadonlySet<string>;
}): Omit<DiaEvaluado, "sala">
```

El primer motivo que aplique, en este orden:

| Orden | Motivo | Cuándo | `detalle` |
|---|---|---|---|
| 1 | `pasado` | `fecha < hoy` | «ya pasó» |
| 2 | `hoy` | `fecha === hoy` | «hoy ya está en curso» |
| 3 | `lejos` | `fecha > addDaysISO(hoy, 365)` | «está a más de un año» |
| 4 | `en_pendientes` | `diasEnPendientes.has(fecha)` | «tiene un cambio en Pendientes» |
| 5 | `cerrado` | *atiende* y `horarioNegocio[dia]` vacío | «la clínica no abre ese día» |
| 6 | `fuera_de_horario` | *atiende* y algún rango no cabe **entero** en un intervalo de `horarioNegocio[dia]` | «la clínica abre de 08:00 a 18:00» (los intervalos del día, unidos con « y ») |
| 7 | `no_atiende` | *atiende* y algún rango cruza una ausencia | «no atiende» + (`: motivo` si lo hay) |
| 8 | `cruza_semanal` | *atiende* y algún rango cruza una franja semanal de ese día | «ya atiende 09:00–13:00 cada semana» |
| 9 | `cruza_fecha` | *atiende* y algún rango cruza otra fecha suya | «ya tiene 09:00–12:00» |
| 10 | `limite` | *atiende* y con este guardado el día pasaría de 6 franjas | «ese día ya tiene 6 franjas» |
| 11 | `ya_no_atiende` | *no atiende* y cruza una ausencia | «ya está como No atiende» |

`festivo` y `sin_consultorio` los pone el servidor (no son de `evaluarDia`).
La palabra «clínica» de las frases sale del vocabulario en pantalla
(**por comprobar** si el vocabulario tiene palabra para el negocio:
`grep -n "negocio\|clinica" src/lib/vocabulario*.ts src/lib/agenda-profesionales.ts`;
si no la tiene, se usa «el negocio»: «el negocio abre de…»).

```ts
export function estadoDeSala(input: {
  salaId: string;
  dias: { fecha: string; rangos: { inicio: string; fin: string }[] }[];   // los días «ok»
  /** Lo que ocupa cada consultorio, en hora de pared, sin lo del propio profesional. */
  ocupaciones: { salaId: string; fecha: string; inicio: string; fin: string; motivo: string }[];
}): { libres: number; de: number; ocupados: string[]; motivos: string[] }
```
`ocupados` son las fechas donde algún rango cruza una ocupación de ese
consultorio; `motivos`, sus frases sin repetir («1 cita», «reservado para
{doctor}», «bloqueado: {nota}»).

```ts
export function fraseDeSerie(serie: Pick<SerieFechaDto, "dias" | "hasta">, quitados: number): string
// «Cada martes y jueves, hasta el 31 de marzo.» + (quitados > 0 ? « Sin N días que se quitaron o se cambiaron aparte.» : «»)
export function notaDelAgente(input: { fechas: string[]; hoy: string; maxDaysAhead: number; clase: "atiende" | "no_atiende" }): string
// spec L7
```

### En el servidor

```ts
export type GuardadoFechas = {
  profesionalId: string;
  clase: "atiende" | "no_atiende";
  dias: string[] | null;                   // o `repetir`
  repetir: { dias: WeekdayKey[]; desde: string; hasta: string; omitirFestivos: boolean } | null;
  rangos: { inicio: string; fin: string }[];
  todoElDia: boolean;                      // solo no_atiende
  motivo: string | null;                   // solo no_atiende
  sedeId: string | null;                   // solo atiende
  salaId: string | null;                   // solo atiende
  reemplaza: { alcance: "dia"; ids: string[]; ausenciaIds: string[] } | { alcance: "serie"; serieId: string } | null;
};

export type ResultadoFechas =
  | { estado: "aplicado"; creadas: FranjaFechaDto[]; quitadas: FranjaFechaDto[]; ausenciasCreadas: AusenciaDto[]; ausenciasQuitadas: AusenciaDto[]; dias: DiaEvaluado[]; serieId: string | null }
  | { estado: "pendiente"; solicitudId: string; afectadas: number; dias: DiaEvaluado[] }
  | { estado: "rechazado"; codigo: "sin_permiso" | "datos_invalidos" | "sin_dias_validos" | "ya_hay_solicitud"; mensaje: string; dias?: DiaEvaluado[] };

export async function simularFechas(actor: SessionContext, entrada: GuardadoFechas, ahora?: Date): Promise<Simulacion | Rechazo>
export async function guardarFechas(actor: SessionContext, entrada: GuardadoFechas, ahora?: Date): Promise<ResultadoFechas>
export async function quitarFechas(actor: SessionContext, entrada: QuitadoFechas, ahora?: Date): Promise<ResultadoFechas>
export async function aplicarOperacion(organizationId: string, profesionalId: string, operacion: OperacionFechas, autorUserId: string | null): Promise<Aplicado>
```

`prepararGuardado` (interna; la usan `simularFechas` y `guardarFechas`), en
este orden:

1. **Doctor**: `buscarProfesional`; si no existe, `sin_permiso` (como
   `prepararCambio`).
2. **Permiso**: `puedeEditarHorario(actor, profesionalId, sedeIds)` con
   `sedeIds` = sedes de sus franjas semanales (`leerFranjas`) ∪ sedes de sus
   fechas por venir ∪ `entrada.sedeId`. `"no"` → `sin_permiso`.
3. **Forma**: `validarRangos` (salvo «todo el día»); `sedeId` activa
   (`sedesActivas`); `salaId`, si viene, activa y de esa sede; con `repetir`,
   `hasta >= desde` y al menos un día de la semana. Si falla →
   `datos_invalidos` con la frase.
4. **Días**: `entrada.dias`, o `expandirSerie(entrada.repetir, festivos)`.
   Más de `LIMITES_078.diasPorGuardado` → `datos_invalidos`.
5. **Lo que reemplaza**: con `alcance: "dia"`, las filas `ids` y los bloqueos
   `ausenciaIds` (deben ser de ese doctor; si no, `datos_invalidos`). Con
   `alcance: "serie"`, las filas de esa serie con `fecha > hoy` y los bloqueos
   de esa serie que empiezan después de hoy. Esas filas salen de «lo vigente»
   antes de evaluar.
6. **Evaluar cada día** con `evaluarDia`. `diasEnPendientes` = los `dias` de
   las solicitudes de fechas pendientes de ese doctor. Los festivos omitidos
   por la serie se añaden como `omitido` / `festivo` / «es festivo».
7. **Consultorio** (solo *atiende*): junta las `ocupaciones` de los
   consultorios de la sede en los días «ok» —citas activas de **otros**
   doctores con su limpieza, bloqueos del consultorio, y fechas de **otros**
   doctores con consultorio fijo— y llama a `estadoDeSala` por consultorio.
   - Con `salaId`: cada día de `ocupados` queda con `sala: "cualquiera"`; los
     demás, `sala: "fija"`.
   - Con `salaId: null`: un día donde **todos** los consultorios de la sede
     están en `ocupados` durante **todas** sus horas pasa a `omitido` /
     `sin_consultorio` / «no hay consultorio libre».
8. **Operación**: `quitar` y `quitarAusencias` = lo del paso 5; `poner` = una
   fila por día «ok» y rango; `ausencias` = una por día «ok» (con «todo el
   día», de las 00:00 de ese día a las 00:00 del siguiente, en la zona de la
   agenda; por horas, una por rango); `series` = una serie nueva cuando hay
   `repetir` o más de un día y no se está reemplazando una serie (al
   reemplazar una serie se conserva su id).
9. **Afectadas**: `citasAfectadas` con la propuesta
   `{ tipo: "fechas", operacion, dias }`, las fechas vigentes y el horario
   semanal vigente ([§ 7](#7-solicitudes-y-pendientes)).

`simularFechas` devuelve `{ dias, salas, afectadas, guardables }` (ver
contrato). `guardarFechas`:

- sin días «ok» y sin nada que quitar → `sin_dias_validos`;
- **toma el turno** (`tomarTurnoDeAgenda(organizationId)`), vuelve a correr
  `prepararGuardado` dentro (lo de fuera pudo cambiar) y suelta en `finally`;
- con afectadas → inserta la solicitud (`tipo: "fechas"`) y un pendiente por
  sede con citas, igual que `proponerCambio`; `202`;
- sin afectadas → `aplicarOperacion`; si el actor es el propio doctor
  (`permiso === "propio"`), un pendiente `cambio_aplicado` por sede tocada.

`aplicarOperacion`:

1. en **una transacción**: borra `quitar`; inserta `series` (si el id ya
   existe, no hace nada: `onConflictDoNothing`); inserta `poner`. Una
   violación de `franja_fecha_inicio_uq` se devuelve como día omitido
   (`cruza_fecha`), no como error 500;
2. **fuera** de la transacción (como hace hoy `proponerCambio`:
   `createBlock` usa su propia conexión): `cancelBooking` por cada
   `quitarAusencias`; `createBlock({ …, profesionalId, serieFechaId })` por
   cada ausencia. Un `BookingError` `slot_taken` de una ausencia se devuelve
   como día omitido con «tiene una cita o una ausencia en esas horas»: las
   demás siguen (AO7: la respuesta dice cuáles entraron).

`quitarFechas` arma una operación solo con `quitar` / `quitarAusencias` y
sigue el mismo camino (afectadas → Pendientes).

### Festivos (`festivos.ts`)

```ts
export async function leerFestivos(organizationId: string): Promise<FestivoDto[]>           // ordenados por fecha
export async function reemplazarFestivos(organizationId: string, lista: FestivoDto[]): Promise<FestivoDto[]>   // borra e inserta, en una transacción
```

## 7. Solicitudes y pendientes

Cambios en `solicitudes.ts`:

- **`citasAfectadas`** gana dos entradas opcionales:

  ```ts
  export function citasAfectadas<C extends CitaParaRevisar>(input: {
    citas: C[];
    propuesta: PropuestaCambio;
    timezone: string;
    /** 078 — Fechas sueltas vigentes del profesional. */
    fechas?: FranjaFechaDto[];
    /** 078 — Solo con `fechas` como propuesta: su horario semanal vigente. */
    semanales?: FranjaDto[];
  }): C[]
  ```

  - `horario`: una cita **no** está afectada si la contiene una franja
    propuesta (lo de hoy) **o** una fecha vigente (mismo día, misma sede si la
    cita tiene sede, `inicio <= desde` y `fin >= hasta`). Sin `fechas`, igual
    que hoy.
  - `ausencia`: sin cambios.
  - `fechas`: sea `despues` = `fechas` sin las de `operacion.quitar`, más
    `operacion.poner`. Una cita está afectada si **cruza** alguna de
    `operacion.ausencias`, **o** si su día está en `propuesta.dias`, la
    contenía alguna fila de `operacion.quitar` y ya no la contiene ninguna
    franja de `semanales` ni de `despues`. (Así, una cita que ya estaba fuera
    de todo horario antes del cambio no se cuenta.)
- **`prepararCambio`**: pasa `fechas` (las vigentes por venir del doctor, con
  `leerFechas`) a `citasAfectadas`. El paso «una sola solicitud abierta» mira
  solo las de tipo `horario` y `ausencia`. Con propuesta `horario`, llama a
  `cruceConFechas` (abajo) y, si hay cruce, rechaza con `franjas_invalidas`
  (Y6).
- **`cruceConFechas(franjas: FranjaDto[], fechas: FranjaFechaDto[], timezone): string | null`**
  (`franjas.ts`, pura): la frase «Se cruza con fechas sueltas: 3 mar, 10 mar»
  (hasta 5 fechas y «y N más»), o `null`.
- **`solicitudPendienteDe`**: añade
  `inArray(solicitudCambio.tipo, ["horario", "ausencia"])`. Es la que pone el
  editor semanal en solo lectura: una solicitud de fechas no debe bloquearlo.
- **`solicitudesDeFechasDe(organizationId, profesionalId)`** (nueva):
  `{ id, dias }[]` de las pendientes de tipo `fechas`.
- **`resumenDePropuesta`** / `resumenDeSede`: para `fechas`, una frase:
  «Quita 2 días (3 mar, 10 mar)», «Cambia el 3 mar a 09:00–11:00», «No
  atiende 3 días (del 3 al 5 mar)».
- **`aprobarSolicitud`**: rama `fechas` → `aplicarOperacion` con la operación
  guardada. Si algo ya no se puede aplicar, `no_aplicable` con la frase.
- **`cerrarSolicitudAbierta` / `reclamarYCerrar`** — **trampa**: hoy el
  `update` cierra todas las solicitudes pendientes que cumplen `donde`, pero
  `returning` toma **solo la primera** y resuelve los pendientes de esa. Con
  varias solicitudes de fechas por doctor, las demás quedarían cerradas con
  sus pendientes abiertos. `reclamarYCerrar` debe devolver **todos** los ids
  y resolver los pendientes de todos (`inArray`) (Y7).
- **`armar`** (la lectura de una solicitud): pasa `fechas` y `semanales` a
  `citasAfectadas` para recalcular las que siguen afectadas.

`pendientes.ts` no cambia: `crearPendiente` y `avisarPendientes` sirven tal
cual.

## 8. Lo que solo conocía el horario semanal

Cada uno es una trampa de regresión con su prueba.

| Dónde | Qué asume hoy | Qué pasa sin arreglar | Arreglo |
|---|---|---|---|
| `citasAfectadas` | Una cita está cubierta solo por franjas semanales. | Cualquier cambio semanal marca como afectadas las citas de las fechas sueltas (AO2). | § 7. |
| `listarProfesionales` → `ProfesionalDto.sedes` | «Sedes donde tiene alguna franja». | `armarRecursos` filtra por `p.sedes`: un supervisor de sede no ve al doctor que solo tiene fechas (AO3); el cerebro no recibe su sede en `agenda.description`. | Unir las sedes de sus `franja_fecha` con `fecha >= hoy`. |
| `armarRecursos` / `columnasDelDia` | Las sombras salen de `recursos.franjas` por día de la semana. | La columna del doctor sale sombreada entera el día de su fecha suelta (AO3). | `recursos.fechas`; en `columnasDelDia`, las bandas del día son las semanales de ese día **más** las fechas de `dia`. |
| `columnasDelDia` con `sedeId` | `if (sedeId && !propias.some(f => f.sedeId === sedeId)) continue`. | El doctor con solo fechas no tiene columna al filtrar por sede. | Contar también sus fechas de esa sede. |
| `requisitosDelModo` | «Profesional activo con horario» = alguna franja semanal. | Una clínica donde todos vienen por fecha no puede encender el interruptor. | Vale también una `franja_fecha` con `fecha >= hoy`. |
| `sedesTocadas` y el permiso de `prepararCambio` | Las sedes salen de las franjas semanales. | Una ausencia de un doctor sin horario semanal avisa a `[null]` (sin sede). | Añadir las sedes de sus fechas por venir. |
| `GET` / `PUT …/profesionales/{id}/franjas` y `DELETE /api/agenda/ausencias/{id}` | `puedeEditarHorario(session, id, sedesDe(vigentes))`: las sedes del doctor son las de sus franjas semanales. | Con la lista vacía, `every` da `true`: un supervisor de **otra** sede puede editar a un doctor que solo tiene fechas sueltas en una sede que no es la suya. (Con un doctor recién creado, sin nada cargado, que cualquier supervisor pueda empezar su horario es lo esperado y no cambia.) | En los tres sitios, las sedes del doctor son las de sus franjas **más** las de sus fechas por venir: una función `sedesDelProfesional(organizationId, profesionalId, hoy)` en `fechas.ts`. |
| `GET /api/bookings` (`parseRangeQuery`, `MAX_RANGE_DAYS = 92`) | El listado admite 92 días. | Tres meses pueden ser 92–93 días y, con los días de relleno de la rejilla, más. | La vista **no** usa `/api/bookings`: tiene su `GET /api/agenda/disponibilidad`, con tope propio de 190 días y solo un conteo de citas por día. |
| `e2e.md` de la 075, regla 11 | «Todo cae dentro de los 14 días de la agenda». | Los guiones nuevos necesitan días a 75. | `diaLejano` en `profesionales-fechas.mjs`; cada sección que sube `maxDaysAhead` lo devuelve a 14 en un `finally`. |
| `scripts/e2e-profesionales-pantallas.mjs` | La fila D3 usa «Guardar ausencia» del editor semanal; la sección `doctor` abre el editor en `/bookings/disponibilidad`; `abrir…` espera el título «No atiende». | Las tres se rompen con U4 y L1. | El título «No atiende» **se conserva** en el editor. La fila D3 y la sección `doctor` se reescriben en la misma tarea que mueve las pantallas. |

## 9. Pantallas

La maqueta aprobada es la referencia de **qué se ve y cómo se comporta**. No
se copia su código, ni sus nombres de doctores, ni los de sus consultorios, ni su
horario, ni su tabla de festivos, ni su enlace a Google Fonts, ni sus
colores por doctor (esos tokens no existen en `src/app/globals.css`). Se
construye con los componentes de `src/components/ui/` y los tokens de la app,
en tema claro y oscuro. La vista muestra un doctor a la vez: no hace falta un
color por doctor; se usa el acento.

### Dónde vive

- `/bookings/disponibilidad` → la vista. Con la bandera apagada, `notFound()`
  (como hoy). Quien no puede (`!puedeConfigurarCatalogo(session)` y no es
  cuenta de doctor) → `redirect("/bookings")`. La cuenta de doctor
  (`esSoloProfesional`) la ve fija en su perfil (`perfilDelActor`); sin perfil
  vinculado, `CuentaSinVincular` como hoy.
- `/bookings/disponibilidad/semana` → `HorarioProfesional` de la cuenta del
  doctor (lo que hoy pinta `/bookings/disponibilidad`). Quien no es cuenta de
  doctor → `redirect("/settings/profesionales")`.
- El interruptor «Citas | Disponibilidad» son dos enlaces con aspecto de
  control segmentado, en la barra de Citas y en la de la vista. Solo se pinta
  para quien puede abrir la vista. **Por comprobar** dónde encaja en
  `calendar-toolbar.tsx` (`grep -n "Semana\|Lista" src/components/bookings/calendar-toolbar.tsx`).
- Admite `?profesional=<id>` (doctor elegido) y `?accion=no-atiende` (abre el
  formulario en «No atiende»): los usa el enlace del editor semanal (U4).

### Qué se ve (spec L2–L5)

- **Barra**: título «Disponibilidad», «Hoy», mes anterior / siguiente, el
  rango («ene – mar 2027»), el interruptor y «Agregar».
- **Tres meses** en fila (uno por fila bajo 800 px). Columnas: solo los días
  de la semana con horario del negocio (`weeklyHours[dia].length > 0`).
- **Cada día** es un `button` con una franja vertical que va de la primera a
  la última hora del horario del negocio. Dentro, de `barrasDelDia`: banda
  punteada (semanal), barra llena con el nombre corto del consultorio (fijo),
  barra con borde (cualquiera libre), rayado (no atiende), marca en el número
  (festivo), borde punteado de aviso (en Pendientes). Cada tipo lleva un
  atributo `data-clase` (`semanal`, `fija`, `cualquiera`, `no-atiende`,
  `pendiente`) y el día `data-fecha`, `data-festivo` y `data-elegido`: los
  guiones afirman sobre ellos.
- **Nombre accesible del día** (`aria-label`, de `resumenDelDia`): «martes 3
  de marzo: atiende 09:00–13:00 en Consultorio 2; cada semana 14:00–18:00; 2
  citas». Es lo que la maqueta mostraba al pasar el cursor.
- **Panel izquierdo**: doctores (nombre, especialidades, días de la semana
  que atiende siempre, «+N días»); del elegido, «Días agregados» (día suelto,
  grupo o serie, cada uno con «Copiar a otros días»), «No atiende» y «Cada
  semana» (solo lectura, con «Editar horario semanal» → Ajustes → Doctores →
  el doctor, o `/bookings/disponibilidad/semana` para la cuenta del doctor).
- **Leyenda** con los seis tipos.

### Elegir días (spec L6) — `seleccionar`, puro

```ts
export type Seleccion = { dias: string[]; ancla: string | null; varios: boolean };
export function seleccionar(s: Seleccion, accion:
  | { tipo: "clic"; fecha: string }
  | { tipo: "mayus_clic"; fecha: string }
  | { tipo: "arrastre"; desde: string; hasta: string }
  | { tipo: "limpiar" },
  elegibles: readonly string[]): Seleccion
```

- `clic` sin varios: elige ese día (abre el formulario). Con `varios`: lo
  agrega o lo quita.
- `mayus_clic`: todos los `elegibles` entre el ancla y la fecha; `varios`.
- `arrastre`: todos los `elegibles` entre los dos; `varios` si son más de uno.
- `elegibles` no trae hoy ni días pasados ni días que el negocio no abre.
- Teclado: las flechas mueven el foco entre días (`roving tabindex`); Enter o
  espacio es un `clic`; Mayús + Enter, un `mayus_clic`; Escape cierra el
  formulario y limpia.

### El formulario (un solo formulario)

Títulos: «Agregar horario», «Nueva ausencia», «Editar horario», «Editar
ausencia», «Copiar a otros días».

1. «Atiende | No atiende» (solo al crear).
2. Al editar un día de un grupo o serie: «¿Qué quieres cambiar?» → «Solo este
   día» / «Toda la serie» (o «Los N días» en un grupo sin repetición).
3. Los días: fichas que se quitan (hasta 8 y «y N más»), o un campo de fecha
   con un solo día.
4. Aviso de festivo (spec G2).
5. «Ese día ya tiene»: lo semanal y lo ya cargado (un clic edita).
6. Horas: una o más franjas (`type="time"`, `step={300}`, como el editor
   semanal), «+ otra franja», quitar. En ausencia: «Todo el día» y «Motivo».
7. «Repetir»: «No se repite» / «Cada semana» → días de la semana, «Desde»,
   «Hasta», «Omitir festivos» (marcado), y la frase de `fraseDeSerie`.
8. Consultorio (solo «Atiende»): «Cualquiera libre — Se asigna al agendar
   cada cita» (por defecto) y un botón por consultorio de la sede con su
   estado («Libre», «Libre 3 de 4», «Ocupada») y motivo. «Ocupada» en todos
   los días → deshabilitado.
9. La nota del agente (`notaDelAgente`).
10. Lo que se omite: «Se omiten 2 días: 3 mar (ya atiende 09:00–13:00 cada
    semana), 10 mar (es festivo)». Con un solo día: «No se puede guardar: …».
11. Consultorio que cambió: «Consultorio 2 está ocupado el 3 mar. Ese día
    queda con cualquiera libre.»
12. Citas afectadas: «N citas quedan por fuera. Si continúas, el cambio pasa
    a Pendientes hasta que resuelvas cada una.» con «Cancelar» / «Continuar».
    Desde la cuenta del doctor: «…se envía al supervisor».
13. Botón: «Guardar», «Guardar N días», «Guardar la serie», «Guardar
    cambios». Deshabilitado sin días guardables.
14. Al editar: «Copiar» y «Quitar» / «Quitar día» / «Quitar la serie» /
    «Quitar los N días».

Cada cambio del formulario llama a `POST …/fechas?simular=1` (con una espera
de 250 ms) y pinta lo que vuelve: el servidor es quien decide qué se omite.
Al guardar: `200` → aviso con «Deshacer» (8 s); `202` → «Quedó en Pendientes:
resuelve las citas para aplicar el cambio.»; `409`/`422` → la frase del
error.

«Deshacer» envía la operación inversa con las mismas rutas: lo creado se
quita (`…/fechas/quitar` con sus ids) y lo quitado se vuelve a poner
(`…/fechas` con sus datos). Si la inversa no aplica entera, lo dice.

### Otras pantallas

- **Ajustes → Agenda → «Festivos»** (`festivos-card.tsx`): lista ordenada
  con fecha y nombre, «Agregar festivo» (fecha + nombre) y «Quitar». Guarda
  con `PUT /api/agenda/festivos`. Solo con la bandera `PROFESIONALES`.
- **Citas → Día → «Por consultorio»**: `ColumnaDelDia` gana
  `reservas: { profesionalId: string; nombre: string; startMin: number; endMin: number }[]`;
  `recursos-grid.tsx` las pinta **detrás** de las citas con `data-reserva` y
  el texto «Reservado · {doctor}».
- **Citas → Día → «Por doctor»**: sin cambios visibles salvo que las horas de
  una fecha suelta ya no salen sombreadas.
- **Editor semanal** (`horario-profesional.tsx`): «Copiar horario de…» (un
  selector con los demás doctores) y, en cada día, «Copiar a…» (casillas de
  los otros días). El bloque «No atiende» conserva título, lista y «Quitar»;
  su formulario se reemplaza por el enlace «Agregar ausencia».
- **Resolver solicitud** (`resolver-solicitud.tsx`): una solicitud de fechas
  se muestra con su `resumen`; la lista de citas afectadas y sus acciones son
  las de hoy.

### Copiar (`src/lib/copiar-horario.ts`, puro)

```ts
export function copiarDia(franjas: FranjaDto[], origen: WeekdayKey, destinos: WeekdayKey[]): FranjaDto[]
// Quita las franjas de `destinos` y pone copias de las de `origen` con el día cambiado. `origen` no se toca.
export function copiarHorario(deOtro: FranjaDto[], sedesPermitidas: "todas" | string[]): { franjas: FranjaDto[]; fuera: number }
// Las franjas de sedes que el actor no configura se dejan fuera y se cuentan.
```

Las franjas del otro doctor salen de
`GET /api/agenda/profesionales/{id}/franjas`, que ya existe y ya exige
`puedeEditarHorario` sobre ese doctor. La cuenta de un doctor no puede leer
el horario de otro: para ella «Copiar horario de…» no se pinta.

## 10. Permisos

| Acción | Quién |
|---|---|
| Abrir la vista | Quien tiene `agenda.configurar` en algún ámbito (`puedeConfigurarCatalogo`) o la cuenta de un doctor (solo el suyo). |
| Leer la disponibilidad de un doctor | `puedeEditarHorario(actor, id, sedes)` distinto de `"no"`. |
| Guardar o quitar fechas y ausencias | Lo mismo. `"propio"` deja aviso en Pendientes (Y1). |
| Aprobar o rechazar una solicitud de fechas | Las reglas de la 075 (`puedoAprobar`). |
| Leer los festivos | Cualquier sesión con la bandera encendida. |
| Editar los festivos | `session.politica["negocio.configurar"] === "organizacion"` (la misma regla de `PUT /api/calendar/settings`). |

## 11. Pruebas

- **Unitarias** (sin Postgres, con `vi.mock` por alias; reglas 4–6 de
  [tasks.md](tasks.md#reglas-para-todas-las-tareas)): una por función pura
  de §§ 4–9. Los casos que la trazabilidad nombra empiezan por
  `078 <criterio> `.
- **E2E**: tres guiones ([e2e.md](e2e.md)), con las reglas de
  `specs/075-agenda-por-profesional/e2e.md` § 1.
- **Rendimiento** (`tests/unit/disponibilidad-rendimiento.test.ts`): entrada
  de 120 días, 5 doctores (3 con horario semanal de lunes a sábado 08–18, 2
  con 3 fechas cada uno), 2 consultorios, paso 20, servicio de 30 min y 1.200
  citas repartidas; mediana de 5 corridas de `calcularHuecos` menor que
  500 ms. La tarea anota cuánto tardaba **antes** del cambio de § 4.2.
- **Regresión**: los siete guiones `e2e-profesionales*`, `e2e-calendario`,
  `e2e-recordatorios` y `e2e-selftest`, comparados con la línea base que toma
  la Q01.

## 12. Convivencia con las otras specs

La 078 se implementa **primero**. Lo que deja fijado:

| Pieza | Forma que deja la 078 | Quién construye encima |
|---|---|---|
| Consultorio fijo | `FranjaMotor.fecha?`, `FranjaMotor.salaId?`; `ventanasDelDia` devuelve `salaId` y `deFecha`; `elegirSala({ …, soloSalaId })`. | **079** añade a `elegirSala` su lista de consultorios permitidos por tipo de cita como **otra** entrada (p. ej. `salasPermitidas?: string[] \| null`), que se cruza con `soloSalaId`: sirve un consultorio que pase las dos. **080** añade el consultorio pedido por la persona como entrada de `EntradaMotor` (p. ej. `salaPedidaId`) y lo pasa por `soloSalaId`; si el tramo ya trae `salaId` y no coincide, no hay hueco. |
| Reserva | `ReservaSala`, `EntradaMotor.reservasSala?`, `reservadaParaOtro(reservas, profesionalId, desdeMs, hastaMs)`; `elegirSala({ …, profesionalId, reservasSala })`; `quienesPueden` la respeta. | **080**: al dejar elegir consultorio desde Citas, pasa siempre por `elegirSala` (o por `reservadaParaOtro` con el doctor de la cita). Nunca escribe `booking.sala_id` sin esa comprobación. |
| Quién puede atender | `profesionalesAptos` y `elegirProfesional` **no se tocan** en la 078. | **079** los cambia. |
| Carga | `repartirFechas`; `cargarEntrada` lee `franja_fecha` y arma `reservasSala`. | **079** añade sus lecturas al mismo `Promise.all`. |
| Afectadas | `citasAfectadas({ …, fechas?, semanales? })`; propuesta `fechas`. | — |
| Migraciones | **0049** (078), **0050** (079). | No cambies el número. |

Archivos que más de una spec toca (coordinar el orden de fusión; la 078 va
primero):

- `src/server/agenda/profesionales/motor.ts`, `carga.ts`, `reserva.ts` — 078,
  079, 080;
- `src/lib/db/schema.ts`, `drizzle/meta/_journal.json` — 078, 079;
- `src/lib/agenda-profesionales.ts` — 078, 079, 080;
- `src/server/agenda/profesionales/contexto.ts` — 078 (`armarRecursos`,
  `recursosParaCalendario`) y 077 (el contexto del cerebro,
  `catalogoParaCerebro`): funciones distintas del mismo archivo;
- `src/app/api/bookings/route.ts`, `src/components/bookings/bookings-client.tsx`,
  `calendar-toolbar.tsx` — 078 (interruptor y `recursos.fechas`) y 080;
- `src/components/agenda/horario-profesional.tsx` — 078; la 079 si cambia
  «Atiende: Todo / Solo algunos»;
- `src/server/agenda/service.ts` — 078 (`createBlock`) y 080
  (`createSessionBooking`);
- `docs/openapi.json` — 078 (`ConsultaDeHuecos`) y 077;
- `scripts/lib/profesionales-e2e.mjs` — todas.

La 077 toca `src/app/api/bot/bookings/route.ts`; la 078 no. La 078 toca
`spread.ts` y `src/app/api/bot/availability/route.ts`; la 077 no.

## 13. Riesgos

| Riesgo | Qué se hace |
|---|---|
| La reserva no la cierra la base. | Toda escritura de `booking.sala_id` pasa por el motor dentro del turno; guardar una fecha con consultorio fijo también lo toma. El guion `sala` lanza una reserva y una cita a la vez y exige que una de las dos pierda (K3). Con más de un proceso de la app el turno no bastaría: hoy la instancia es una sola (sin colas ni réplicas). |
| Reservar baja la capacidad de los doctores semanales. | Es la decisión del dueño. El formulario dice el estado del consultorio antes de guardar, y la vista Día dibuja la reserva. |
| El reparto calcula 120 días en cada consulta del cerebro. | § 4.2 y la prueba de rendimiento. |
| Un guardado de 300 días tarda. | Una transacción con inserción por lotes; las ausencias, una por día, fuera de ella. Límite de 320 días. |
| Una serie y una edición a la vez sobre el mismo día. | Todo guardado toma el turno y vuelve a evaluar dentro. |
| Cambiar el horario del negocio deja fechas fuera. | El motor ya recorta: esas horas no se ofrecen. La vista dibuja la fecha y el aviso «la clínica abre de…» aparece al editarla. No se valida al cambiar el horario del negocio (queda anotado en «Lo que queda» de tasks.md). |
| Los guiones de la 075 dependen de pantallas que se mueven. | § 8, última fila: se actualizan en la misma tarea. |

## 14. Salida a Oral 10

1. Respaldo y despliegue (O01): la migración 0049 se aplica al arrancar; sin
   fechas cargadas, nada cambia en lo que se ofrece.
2. «Agenda abierta» a 120 y festivos del negocio (O02).
3. Las fechas reales de los dos doctores sin horario semanal (O03), con los
   datos que da la clínica.
4. Comprobación en vivo por la API interna, sin tocar WhatsApp (O04).

Detalle y evidencias en [tasks.md § Fase 8](tasks.md#fase-8--salida-a-oral-10--hito-h8).

# 079 — Plan de implementación

[Spec](spec.md) · [Modelo de datos](data-model.md) ·
[Contrato](contracts/tipos-de-cita.md) · [Guiones E2E](e2e.md) ·
[Tareas](tasks.md)

Escrito contra el código de `codex/coolify-deploy` en `ad2088c` (29 de
diciembre de 2026). El código se nombra **por función**, no por línea: la 078
entra antes y mueve líneas. Antes de tocar una función, búscala con `grep -n`.

## 1. Resumen técnico

Cuatro cambios, en este orden, cada uno desplegable sin los siguientes:

1. **Ver juntas especialidades y tipos de cita** (A2, sin datos nuevos). Una
   función pura, `atiendeServicio`, decide «quién atiende qué» para el motor,
   las rutas y las pantallas. Las pantallas se reagrupan.
2. **Exclusiones** (A2): la tabla `profesional_servicio_excluido` y su filtro
   en `profesionalesAptos`.
3. **Detalles del tipo de cita** (A1): precio, sesiones, consultorios
   permitidos (`elegirSala`), oculto al agente (`catalogoParaCerebro`) y
   «Duplicar».
4. **Preferencia** (A3): orden y peso por especialidad, reglas `azar` y
   `reparto` (`reparto.ts`, `elegirProfesional`), doctor anterior con
   respaldo (`doctorAnterior`) y el motivo a la vista.

Una sola migración (0050), al principio, con todas las columnas: son aditivas
y con valor por defecto, así que tenerlas antes de usarlas no cambia nada
([data-model § 5](data-model.md#5-prueba-de-que-migrar-no-cambia-a-quién-se-ofrece-cada-tipo)).

No hay dependencias nuevas, ni variables de entorno, ni banderas nuevas.

## 2. Constitution Check

| Principio | Cómo se cumple |
|---|---|
| I. Seguridad | No hay secretos nuevos. El precio no sale por `/api/bot/*` (AN1). |
| II. Soberanía | Ningún tercero. Todo dentro de la agenda. |
| III. Multi-tenancy | Tabla nueva con `organization_id NOT NULL` y llaves compuestas; columnas nuevas en tablas que ya lo tienen. Toda consulta con `scoped()`. |
| IV. Idempotencia | Migración aditiva; el `UPDATE` a mano se puede repetir. Guardar exclusiones y orden son reemplazos: repetirlos deja lo mismo. |
| Sandbox | Las citas de prueba no cuentan como «última cita» (RG4). |
| Módulos opcionales | Mismas banderas `AGENDA` + `PROFESIONALES` y mismo interruptor. La ruta nueva responde 404 con la bandera apagada. La migración se aplica igual. |
| Contrato `/api/bot/*` | Ninguna llave nueva, quitada ni renombrada. Solo texto en `docs/openapi.json`. |
| Definición de Hecho | Cada criterio con prueba unitaria con nombre o etiqueta E2E; las `Q` solo corren comandos. |

## 3. Mapa de archivos

### Nuevos

| Archivo | Qué es |
|---|---|
| `drizzle/0050_tipos_de_cita_y_preferencia.sql` (+ `meta/0050_snapshot.json`, `meta/_journal.json`) | La migración. |
| `src/server/agenda/profesionales/atencion.ts` | Lecturas de «quién atiende qué»: `leerAtencion`, `serviciosAtendidosPor`. |
| `src/server/agenda/profesionales/reparto.ts` | Puro: `fraccionDeSemilla`, `rangoPorReparto`, `semillaDeReparto`. |
| `src/app/api/agenda/especialidades/[id]/orden/route.ts` | `PUT`: orden y pesos de una especialidad. |
| `src/components/agenda/orden-especialidad.tsx` | La sección «A quién se ofrece primero». |
| `tests/unit/tipos-de-cita-*.test.ts` | Unitarias (§ 8). |
| `scripts/lib/tipos-de-cita-e2e.mjs` | Datos y limpieza de los guiones de la 079. |
| `scripts/e2e-tipos-de-cita.mjs`, `scripts/e2e-tipos-de-cita-pantallas.mjs`, `scripts/e2e-tipos-de-cita-migracion.mjs` | Guiones ([e2e.md](e2e.md)). |

### Que cambian

| Archivo | Función o bloque | Cambio |
|---|---|---|
| `src/lib/db/schema.ts` | `profesionalEspecialidad`, `servicio`, `calendarSettings.reglaProfesional`; tabla nueva | [data-model](data-model.md). |
| `src/lib/agenda-profesionales.ts` | `ReglaProfesional`, `MotivoOferta`, `ServicioDto`, `ProfesionalDto`, `textoHabitual`; nuevas `LIMITES_079`, `OrigenAnterior`, `atiendeServicio`, `salaAdmiteServicio`, `profesionalesDelServicio`, `agruparPorEspecialidad`, `textoDelMotivo` | [contrato § 1 y § 7](contracts/tipos-de-cita.md). |
| `src/server/agenda/profesionales/motor.ts` | `ProfesionalMotor`, `ServicioMotor`, `EntradaMotor`, `profesionalesAptos`, `elegirSala`, `elegirProfesional`, `calcularHuecos` | § 5. |
| `src/server/agenda/profesionales/carga.ts` | `cargarEntrada`; nueva `armarProfesionalesMotor` | § 5.4. |
| `src/server/agenda/profesionales/disponibilidad.ts` | `huecosProfesional` (y su tipo de salida) | § 5.5. |
| `src/server/agenda/profesionales/habitual.ts` | nuevas `doctorAnterior`, `leerCitasConDoctor` | § 5.5. |
| `src/server/agenda/profesionales/reserva.ts` | `leerServicio`, `profesionalHaceElServicio`, `resolverRecursos`, `quienesPueden` | § 5.6. |
| `src/server/agenda/profesionales/servicios.ts` | `avisosDeServicios`, `columnas`, `aDto`, `crearServicio`, `editarServicio` | § 6.1. |
| `src/server/agenda/profesionales/profesionales.ts` | `cargar`, `crearProfesional`, `editarProfesional` | § 6.2. |
| `src/server/agenda/profesionales/especialidades.ts` | nueva `guardarOrdenDeEspecialidad` | § 6.3. |
| `src/server/agenda/profesionales/validacion.ts` | `servicioCrearSchema`, `profesionalCrearSchema`; nuevos `servicioCrearConCopiaSchema` y `ordenDeEspecialidadSchema` | [contrato § 2](contracts/tipos-de-cita.md#2-catálogo-apiagenda). |
| `src/server/agenda/profesionales/errores.ts` | `ERRORES_CATALOGO` | [contrato § 6](contracts/tipos-de-cita.md#6-códigos-de-error-nuevos). |
| `src/server/agenda/profesionales/horario-http.ts` | `referenciasInvalidas` | Gana `profesionalId`; rechaza tipos que no atiende. |
| `src/server/agenda/profesionales/contexto.ts` | `catalogoParaCerebro` | Filtra `ocultoAlAgente`. |
| `src/server/agenda/settings.ts` | `esReglaProfesional` | Acepta `azar` y `reparto`. |
| `src/app/api/calendar/settings/route.ts` | `putSchema.reglaProfesional` | Enum de cuatro. |
| `src/app/api/calendar/availability/route.ts` | `opciones`, `preferido` | [contrato § 3.1](contracts/tipos-de-cita.md#31-get-apicalendaravailability). |
| `src/app/api/bot/availability/route.ts` | `ofrecerPorProfesional` | Un tipo oculto cuenta como inexistente. |
| `src/app/api/agenda/servicios/route.ts` | `GET`, `POST` | `GET`: el código no cambia (ya hace `...avisosDeServicios(...)`, así que `sinEspecialidad` sale solo); se actualiza su comentario. `POST`: valida con `servicioCrearConCopiaSchema` en lugar de `servicioCrearSchema`. |
| `src/app/api/agenda/profesionales/[id]/franjas/route.ts` | `GET`, `PUT` | `servicioIdsAtendidos`; pasa el id a `referenciasInvalidas`. |
| `src/components/agenda/servicios-client.tsx` | toda la pantalla | Grupos, especialidades, campos nuevos, «Duplicar». |
| `src/components/agenda/profesionales-client.tsx` | formulario | Tipos de cada especialidad con casilla; monta `orden-especialidad.tsx`. |
| `src/components/agenda/horario-profesional.tsx` | `cargar`, lista «Solo algunos» | Solo lo que atiende. |
| `src/components/settings/agenda-client.tsx` | `REGLAS` | Dos opciones más. |
| `src/components/inbox/agendar-hilo.tsx` | selector de doctor, líneas de detalle y motivo | ES7, TC1, TC2, PF6. |
| `src/components/bookings/selector-horario.tsx` | `opcionesAgenda`, `disponibilidad`, `LecturaProfesional` | Declaran los campos nuevos de la respuesta. Son esquemas Zod cerrados: lo que no nombran se descarta y no llega a «Agendar» ([contrato § 3.1](contracts/tipos-de-cita.md#31-get-apicalendaravailability)). |
| `src/app/(app)/settings/servicios/page.tsx`, `src/app/(app)/settings/profesionales/page.tsx` | props | Moneda del negocio; regla vigente. |
| `scripts/lib/profesionales-e2e.mjs` | `guardias` | Acepta una base `vocero_<NNN>_e2e`. |
| `tests/e2e/us-profesionales.md` | la frase que documenta la guarda («exige que `DATABASE_URL` termine en `/vocero_075_e2e`») | Pasa a `/vocero_<NNN>_e2e`. |
| `scripts/lib/profesionales-rutas.mjs` | `MUTACIONES_ROL_PROFESIONAL` | Gana `"PUT /api/agenda/especialidades/[id]/orden": "403"`. Sin esa línea falla `tests/unit/profesionales-rutas-rol.test.ts` (exige que toda mutación de `src/app/api` esté clasificada) y `scripts/e2e-profesionales-cuenta.mjs` no la prueba. |
| Pruebas de la 075 cuyas afirmaciones cambian (§ 8.1) | `tests/unit/profesionales-servicios.test.ts`, `profesionales-lecturas-organizacion.test.ts`, `profesionales-catalogo-api.test.ts`, `profesionales-api-interna.test.ts`, `profesionales-disponibilidad.test.ts` | Solo los casos que § 8.1 nombra, y solo lo que allí se dice. |
| `docs/openapi.json`, `docs/agenda-profesionales.md`, `CHANGELOG.md`, `package.json` (scripts), contrato de la 075 | texto | Fase 5. |

**No se toca**: `src/server/agenda/availability.ts` (la agenda clásica),
`src/server/recordatorios/`, `src/server/agenda/connectors/`, el clon de Nea.

## 4. Fases

| Fase | Qué queda funcionando | Hito | Cierra |
|---|---|---|---|
| 0 | Entorno 079, línea base de la 075, migración 0050 aplicada y probada | — | Q03 |
| 1 | A2 a la vista: tipos agrupados, especialidades en esa pantalla, la ficha del doctor lista lo que atiende, el horario y «Agendar» filtran | H1 | Q04 |
| 2 | Exclusiones: desmarcar un tipo por doctor | H2 | Q05 |
| 3 | A1: precio, sesiones, consultorios permitidos, oculto al agente, «Duplicar» | H3 | Q06 |
| 4 | A3: orden por especialidad, azar, reparto, doctor anterior con respaldo, motivo visible | H4 | Q07 |
| 5 | Contrato en `docs/openapi.json`, guía, `CHANGELOG.md`, todos los guiones verdes dos veces, regresión de la 075 | H5 | Q08 |
| 6 | Oral 10: desplegado, tipos enlazados a sus especialidades | H6 | O03 |

Cada fase deja `pnpm typecheck && pnpm lint && pnpm test` en verde. Por eso
los campos nuevos de los tipos del motor son **opcionales** (§ 5.1): las
pruebas de la 075 que arman un `ProfesionalMotor` a mano siguen compilando.

## 5. El motor

### 5.1 Tipos (`motor.ts`)

```ts
export type ProfesionalMotor = {
  id: string; nombre: string;
  /** Lugar para EL SERVICIO de esta entrada: el de su especialidad o, si el servicio no tiene, el general. */
  orden: number;
  especialidadIds: string[];
  /** 079 — Servicios que NO atiende. Ausente = ninguno. */
  serviciosExcluidos?: string[];
  /** 079 — Su peso en el reparto para el servicio de esta entrada. Ausente = 1. */
  peso?: number;
};

export type ServicioMotor = {
  id: string; duracionMinutos: number;
  especialidadId: string | null; equipamientoRequerido: string | null;
  /** 079 — Salas donde se puede hacer. Ausente o null = cualquiera. */
  salaIds?: string[] | null;
};

export type EntradaMotor = {
  // …lo de hoy (y lo que añada la 078)…
  /** 079 — Persona + especialidad, para las reglas `azar` y `reparto`. Ausente o null = sin sorteo. */
  semilla?: string | null;
};
```

`regla` sigue siendo `ReglaProfesional`, que ahora tiene cuatro valores.
`HuecoMotor.motivo` sigue siendo `MotivoOferta`, que gana `azar` y `reparto`.

**Opcionales a propósito.** `serviciosExcluidos`, `peso`, `salaIds` y
`semilla` ausentes se comportan como hoy. Así las pruebas de la 075 y lo que
la 078 escriba contra estos tipos **compilan** sin tocarlas. (Otra cosa son
las afirmaciones exactas de algunas pruebas de la 075 sobre respuestas que
ganan llaves: están en § 8.1.)

### 5.2 Funciones que cambian (`motor.ts`)

Mismas firmas salvo donde se dice.

1. **`profesionalesAptos(servicio, profesionales)`** — pasa a ser
   `profesionales.filter((p) => atiendeServicio(p, servicio))`, con
   `atiendeServicio` de `src/lib/agenda-profesionales.ts`:

   ```ts
   export function atiendeServicio(profesional, servicio) {
     if ((profesional.serviciosExcluidos ?? []).includes(servicio.id)) return false;
     return servicio.especialidadId === null || profesional.especialidadIds.includes(servicio.especialidadId);
   }
   ```

   La exclusión vale también para un servicio sin especialidad.

2. **`elegirSala(input)`** — `input` gana `salaIds?: string[] | null`. Se
   añade **un** filtro a los que ya tiene, sin cambiar su orden ni lo demás:
   `.filter((s) => permitidas === null || permitidas.includes(s.id))` con
   `const permitidas = input.salaIds ?? null`. `calcularHuecos` le pasa
   `salaIds: e.servicio.salaIds`.

   Al escribir esto la función es la de la 075 (filtros: sede y
   equipamiento). Cuando llegue la 079 ya tendrá los parámetros de la 078
   (`soloSalaId`, `profesionalId`, `reservasSala`,
   [078 plan § 12](../078-disponibilidad-por-fecha/plan.md#12-convivencia-con-las-otras-specs))
   y sus filtros: **no se quita ninguno**. El nombre de la entrada es
   `salaIds` (la 078 lo menciona como ejemplo con otro nombre,
   `salasPermitidas`; vale `salaIds`, que es el que la 080 espera).

3. **`elegirProfesional(input)`** — `input` gana
   `rango?: Record<string, number> | null` (id → puesto; 0 es el primero).
   El orden de decisión queda:
   1. el preferido, si está entre los candidatos, con su motivo (sin cambio);
   2. `totalAptos === 1` → `"unico"` (sin cambio);
   3. regla `"menos_citas"` (sin cambio);
   4. regla `"azar"` o `"reparto"` **con** `rango`: gana el candidato de menor
      `rango[id]` (un id sin puesto va al final); empate, menor `orden`,
      luego `id`. Motivo: la regla (`"azar"` o `"reparto"`);
   5. lo demás —regla `"orden"`, o `azar`/`reparto` **sin** `rango`—: menor
      `orden`, luego `id`. Motivo `"orden"`.

4. **`calcularHuecos(e)`** — antes del paso «6. Un profesional por hora»:

   ```ts
   const rango = (e.regla === "azar" || e.regla === "reparto") && e.semilla
     ? rangoPorReparto({
         profesionales: aptos.map((p) => ({ id: p.id, peso: p.peso ?? 1 })),
         semilla: e.semilla,
         regla: e.regla,
       })
     : null;
   ```

   y se lo pasa a `elegirProfesional`. El rango se calcula **una vez, sobre
   todos los aptos** (no sobre los que pueden a cada hora): así el orden de
   una persona es el mismo a todas las horas.

   Nada más cambia en `calcularHuecos`: ni el paso 3 (candidatos), ni el 4
   (solo el preferido), ni el 5 (sede).

`ventanasDelDia`, `iniciosAlineados` y `estaLibre` **no se tocan**. La 078
cambia `ventanasDelDia` (y `elegirSala`, `calcularHuecos`, `quienesPueden`)
antes que esta spec: sus cambios se conservan.

### 5.3 `reparto.ts` (nuevo, puro)

Sin base, sin reloj, sin `Math.random()`.

```ts
/** Un número en (0, 1) que solo depende del texto. FNV-1a de 32 bits + mezcla final. */
export function fraccionDeSemilla(texto: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) + 0.5) / 4294967296;
}

/** id → puesto (0 = se ofrece primero) para UNA persona. */
export function rangoPorReparto(input: {
  profesionales: { id: string; peso: number }[];
  semilla: string;
  regla: "azar" | "reparto";
}): Record<string, number>;

/** La semilla de una consulta: persona + especialidad. Sin persona, null. */
export function semillaDeReparto(contactId: string | null | undefined, especialidadId: string | null): string | null;
// → contactId ? `${contactId}|${especialidadId ?? "sin"}` : null
```

`rangoPorReparto`, paso a paso:

1. Para cada profesional: `u = fraccionDeSemilla(`${semilla}|${id}`)`;
   `peso = regla === "azar" ? 1 : p.peso`; `clave = -Math.log(u) / peso` si
   `peso > 0`; si `peso` es 0, `clave = -Math.log(u)` y se marca «sin peso».
2. Ordena: primero los que tienen peso, después los «sin peso»; dentro de cada
   grupo, `clave` ascendente; empate, `id` ascendente (comparación de texto
   con `<`, no `localeCompare`).
3. Devuelve `{ [id]: índice }`.

Es el muestreo ponderado sin reemplazo de Efraimidis y Spirakis: la
probabilidad de quedar primero es `peso / suma de pesos`. Con una semilla por
persona, la persona ve siempre el mismo orden y, entre muchas personas, el
reparto se acerca a los pesos.

**Valores fijos para las pruebas** (calculados con este mismo código el 29 de
diciembre de 2026, Node 22). En la tabla, `\|` es una barra `|` escapada: la
semilla de la segunda fila es `ct_1|esp_1|prof_a`.

| Entrada | Salida |
|---|---|
| `fraccionDeSemilla("a")` | `0.10352621681522578` |
| `fraccionDeSemilla("ct_1\|esp_1\|prof_a")` | `0.7985344644403085` |
| `fraccionDeSemilla("")` | `0.6689221885753796` |
| `rangoPorReparto` con `prof_a` peso 70, `prof_b` peso 30, semilla `ct_1\|esp_1`, `reparto` | `{ prof_a: 0, prof_b: 1 }` (igual con la lista al revés) |
| `azar`, `prof_a` y `prof_b`, semillas `ct_1\|esp_1` … `ct_6\|esp_1` | primero: `a, a, b, a, b, b` |
| `azar`, dos doctores, semillas `ct_0\|esp_1` … `ct_9999\|esp_1` | `prof_a` primero 5.020 veces |
| `reparto` 70/30, las mismas 10.000 semillas | `prof_a` primero 7.023 veces |
| `reparto` 50/30/20 (`prof_a`, `prof_b`, `prof_c`), las mismas 10.000 | 5.066 / 2.959 / 1.975 |
| `reparto` con `prof_a` peso 0 y `prof_b`, `prof_c` peso 1, las mismas 10.000 | `prof_a` nunca primero y siempre último |

Las pruebas afirman **rangos** (45–55 %, 67–73 %), no el número exacto, salvo
las tres primeras filas, que fijan el algoritmo.

### 5.4 `carga.ts`

Nueva función pura, exportada:

```ts
export function armarProfesionalesMotor(input: {
  /** Activos. */
  profesionales: { id: string; nombre: string; orden: number }[];
  enlaces: { profesionalId: string; especialidadId: string; orden: number; peso: number }[];
  excluidos: { profesionalId: string; servicioId: string }[];
  /** La especialidad del servicio de la entrada, o null. */
  especialidadId: string | null;
}): ProfesionalMotor[];
```

Para cada profesional: `especialidadIds` = las de sus enlaces;
`serviciosExcluidos` = los suyos; y si `especialidadId` no es `null` **y**
tiene ese enlace → `orden = enlace.orden`, `peso = enlace.peso`; si no →
`orden = profesional.orden`, `peso = 1`. Escribe siempre las seis llaves
(`id`, `nombre`, `orden`, `especialidadIds`, `serviciosExcluidos`, `peso`) y
devuelve los profesionales **en el orden en que llegan**: `cargarEntrada` ya
los trae ordenados con `porOrden` (el orden general) y el motor no depende
del orden de la lista.

`cargarEntrada`:

1. La consulta de `servicio` suma `salaIds: servicio.salaIds`.
2. La consulta de `profesionalEspecialidad` suma `orden` y `peso`.
3. Una consulta más en el mismo `Promise.all`: las filas de
   `profesionalServicioExcluido` de la organización con
   `eq(profesionalServicioExcluido.servicioId, opts.servicioId)`, con
   `scoped()`.
4. `profesionalesMotor` sale de `armarProfesionalesMotor` (sustituye al
   `activos.map(...)` de hoy).
5. `entrada.servicio` suma `salaIds`.

No arma `semilla`: no conoce a la persona. La pone `huecosProfesional`.

### 5.5 Doctor anterior, semilla y origen

`habitual.ts`, nueva función pura:

```ts
export type CitaConDoctor = {
  profesionalId: string | null;
  scheduledAt: Date;
  status: "agendada" | "realizada" | "no_show" | "cancelada";
  kind: "session" | "block";
  isTest: boolean;
};

export function doctorAnterior(input: {
  habitualId: string | null;      // contact.profesional_habitual_id
  aptos: string[];                // activos que atienden el servicio
  citas: CitaConDoctor[];         // del contacto, en cualquier orden
}): { id: string; origen: OrigenAnterior } | null;
```

1. `habitualId` está en `aptos` → `{ id: habitualId, origen: "asistio" }`.
2. Si no: de `citas`, descarta las `cancelada`, las `isTest`, las que no son
   `session` y las que no tienen doctor; ordena por `scheduledAt`
   descendente; la primera cuyo doctor esté en `aptos` →
   `{ id, origen: "ultima_cita" }`.
3. Si no, `null`.

Los filtros se aplican aquí **y** en la consulta, como hace `cargarEntrada`
con la ocupación: lo que no debe contar nunca llega a contar.

`leerCitasConDoctor(organizationId, contactId)` (misma carpeta): las últimas
20 citas del contacto con `status <> 'cancelada'`, `is_test = false`,
`kind = 'session'` y `profesional_id is not null`, por `scheduled_at`
descendente, con `scoped()`.

`huecosProfesional` (`disponibilidad.ts`):

1. Lee el habitual como hoy (`leerHabitual`, una función privada de
   `disponibilidad.ts`; no está en `habitual.ts`). **Solo si** no está en
   `aptos` (o no hay), lee `leerCitasConDoctor`. Sin `contactId`, ninguna de
   las dos.
2. `const anterior = doctorAnterior({ habitualId, aptos, citas })`.
3. Llama a `resolverPreferido` **sin cambiarla**, con
   `habitualId: anterior?.id ?? null`.
4. Pasa al motor `semilla: semillaDeReparto(c.contactId, entrada.servicio.especialidadId)`.
5. `preferido` de la salida gana `origen`: el de `anterior` cuando
   `motivo === "habitual"`, `null` cuando es `"pedido"`.

`buscarHueco` no cambia: llama a `huecosProfesional` con el mismo contacto,
así que al confirmar se usa la misma semilla y el mismo anterior. Además el
agente confirma con el doctor de la oferta (`createSessionBooking`,
`profesionalPedido = oferta?.profesionalId`) y recepción con el de la hora
elegida (`recursosDelPost`): AN5 ya se cumple y se protege con una prueba.

### 5.6 `reserva.ts`

1. `leerServicio`: suma `salaIds` y `ocultoAlAgente` a lo que lee y devuelve
   (en las dos ramas: la del servicio por defecto y la del id).
2. `resolverRecursos`: **antes** de la guarda de `agendablePorAgente` (la que
   lanza «Ese servicio lo agenda el personal.») y después de la de «Ese
   servicio no está disponible.»:
   `if (input.porAgente && servicio.ocultoAlAgente) throw new BookingError("invalid", "Ese servicio no existe.")`.
   El orden importa: un tipo oculto tiene siempre `agendablePorAgente = false`,
   así que si fuera después nunca se llegaría a ella.
3. `profesionalHaceElServicio`: lee con `leerAtencion` (§ 6.4) y decide con
   `atiendeServicio`. Deja de armar un `ProfesionalMotor` a mano.
4. `quienesPueden`: el filtro de salas pasa a
   `salaAdmiteServicio(s, entrada.servicio)` (lista **y** equipamiento). La
   lista de profesionales ya usa `profesionalesAptos`, que ahora mira las
   exclusiones. Lo que la 078 haya añadido a esta función (no ofrecer una
   sala `reservadaParaOtro`) **se conserva**: solo se sustituye la
   comparación de equipamiento.

## 6. Servidor: catálogo

### 6.1 `servicios.ts`

- `columnas()`, `FilaServicio`, `aDto`: suman `precioCentavos`, `sesiones`,
  `salaIds`, `ocultoAlAgente`.
- `avisosDeServicios(entrada)` devuelve
  `{ sinProfesional, sinSala, sinEspecialidad }`:
  - `sinProfesional`: servicios para los que ningún profesional **activo**
    cumple `atiendeServicio` (con sus `especialidades` y `serviciosExcluidos`).
  - `sinSala`: de los servicios que **restringen** la sala
    (`equipamientoRequerido !== null` o `salaIds !== null`), aquellos para
    los que ninguna sala **activa** cumple `salaAdmiteServicio`. Un servicio
    sin equipamiento y sin lista no sale nunca, haya o no salas (es la regla
    de hoy; sin esa condición, un negocio sin salas activas vería **todos**
    sus tipos en `sinSala`).
  - `sinEspecialidad`: servicios con `especialidad === null`.
  Con exclusiones vacías y `salaIds` nulo, las dos primeras listas son las de
  hoy **salvo** un caso: hoy un servicio sin especialidad nunca sale en
  `sinProfesional`; ahora sale si no hay ningún profesional activo. Es más
  correcto y no afecta a un negocio con doctores. Ese caso **sí cambia tres
  afirmaciones** de `tests/unit/profesionales-servicios.test.ts`, que arman
  servicios sin especialidad y ningún profesional (§ 8.1).
- `crearServicio` / `editarServicio`: las reglas 1 a 5 de
  [contrato § 2.1](contracts/tipos-de-cita.md#21-tipos-de-cita). `salaIds`
  se valida contra las salas activas de la organización; `[]` se guarda como
  `null`. `copiarExclusionesDe`: dentro de la misma transacción, **lee** las
  filas de exclusión del original
  (`select({ profesionalId }).from(profesionalServicioExcluido)` con
  `scoped()` y `eq(servicioId, original)`) y, si hay alguna, hace **un**
  `insert(...).values([...])` con el id nuevo. No uses `insert().select()`:
  la base falsa de las unitarias (`tests/unit/helpers/db-falsa-075.ts`) no lo
  tiene y la prueba de la T18 no podría verlo. `crearServicio` recibe el dato
  de `servicioCrearConCopiaSchema`; el tipo de su parámetro lo incluye.
- Una violación de `servicio_oculto_ck` que se escape (`restriccionViolada`)
  se traduce a `oculto_predeterminado`.

### 6.2 `profesionales.ts`

- `cargar()`: `especialidades` con `orden` y `peso` del enlace;
  `serviciosExcluidos` leídos de la tabla nueva.
- `crearProfesional`: cada enlace nuevo con `orden = max + 1` de su
  especialidad y `peso = 1`; inserta `serviciosExcluidos` si vienen.
- `editarProfesional`: **deja de borrar y reinsertar** los enlaces. Calcula
  la diferencia: borra los que ya no están, inserta los nuevos
  (`orden = max + 1`, `peso = 1`), no toca los que siguen. El `max` se
  calcula **en JavaScript**: se leen las filas de `profesional_especialidad`
  de la organización (`especialidadId`, `orden`, `profesionalId`), se filtran
  por `especialidadId` en el código y se toma el mayor `orden` (0 si no hay
  ninguna). No con `max()` de SQL: la base falsa de las unitarias devuelve
  las filas registradas por tabla y no interpreta agregados ni `where`. De
  esa misma lectura salen los enlaces **actuales** del doctor
  (`filas.filter((f) => f.profesionalId === id)`). Lo mismo en
  `crearProfesional`, después de validar las especialidades.
  `serviciosExcluidos`, si viene, reemplaza el conjunto (borra e inserta).
  Valida los ids contra los servicios de la organización
  (`servicio_invalido`).

  Esto importa también para los guiones de la 075: `prepararCatalogo()`
  (`scripts/lib/profesionales-e2e.mjs`) hace `PATCH` con `especialidadIds` en
  cada sección; sin la diferencia, cada `PATCH` borraría el orden y el peso.

### 6.3 `especialidades.ts`: `guardarOrdenDeEspecialidad`

```ts
export async function guardarOrdenDeEspecialidad(
  organizationId: string,
  especialidadId: string,
  lista: { profesionalId: string; peso?: number }[],
): Promise<
  | { ok: true; profesionales: { profesionalId: string; orden: number; peso: number }[] }
  | { ok: false; error: "not_found" | "lista_desactualizada" }
>;
```

En una transacción: comprueba que la especialidad existe; lee los enlaces de
esa especialidad cuyos profesionales están **activos**; si el conjunto de ids
no es igual al de `lista` → `lista_desactualizada`; si no, `UPDATE` de cada
enlace con `orden = índice + 1` y, si viene, `peso`. Los enlaces de inactivos
no se tocan.

`borrarEspecialidad` no cambia: ya responde `en_uso` si un doctor o un
servicio la usa (comprobado en `src/server/agenda/profesionales/especialidades.ts`).
Las funciones que ya hay en ese archivo nombran sus errores en español
(`"duplicada" | "en_uso" | "no_encontrada"`) y la ruta los traduce; la
función nueva devuelve directamente los códigos HTTP del catálogo
(`not_found`, `lista_desactualizada`), como dice la firma de arriba.

### 6.4 `atencion.ts` (nuevo)

```ts
/** Las especialidades y exclusiones de un profesional; null si no existe o está inactivo. */
export async function leerAtencion(organizationId: string, profesionalId: string):
  Promise<{ especialidadIds: string[]; serviciosExcluidos: string[] } | null>;

/** Ids de los servicios ACTIVOS que ese profesional atiende, por orden y nombre. [] si no existe. */
export async function serviciosAtendidosPor(organizationId: string, profesionalId: string): Promise<string[]>;
```

Lo usan `profesionalHaceElServicio`, `referenciasInvalidas` y el `GET` de las
franjas. Todo con `scoped()`.

Las dos tratan distinto al doctor **inactivo**, a propósito:

- `leerAtencion` devuelve `null` para un inactivo, igual que hoy
  `profesionalHaceElServicio` responde `false`: con un inactivo no se reserva.
- `serviciosAtendidosPor` lee, por este orden, `profesional` (¿existe?),
  `profesional_especialidad`, `profesional_servicio_excluido` y `servicio`
  (los activos de la organización), y decide con `atiendeServicio`.
  `referenciasInvalidas` la llama **solo** si alguna franja trae
  `servicioIds`, después de sus dos comprobaciones de hoy.
- `serviciosAtendidosPor` **no** mira si el doctor está activo: solo si
  existe. Hoy el horario de un doctor inactivo se puede abrir y guardar
  (`GET` y `PUT …/franjas` no lo impiden); si devolviera `[]`, el editor le
  borraría todos los «Solo algunos» y el `PUT` los rechazaría.

### 6.5 El cerebro

- `catalogoParaCerebro` (`contexto.ts`): `servicios.filter((s) => !s.ocultoAlAgente)`
  antes del `map`. El `map` **no se toca**: sigue escribiendo llave por
  llave, que es lo que impide que el precio se cuele.
- `ofrecerPorProfesional` (`src/app/api/bot/availability/route.ts`): la lista
  `activos` pasa a ser `(await listarServicios(...)).filter((s) => !s.ocultoAlAgente)`.
  Un id oculto ya no se encuentra → `vacio("servicio_invalido", null)`, por el
  camino que ya existe.

## 7. Pantallas

Todo con los componentes de `src/components/ui/` y
`src/components/agenda/catalogo-ui.tsx`. Palabras de `useVocabulario()`;
«especialidad» es palabra fija. Los textos y los `data-testid` de esta sección
son los que buscan los guiones: si cambias uno, cambia [e2e.md](e2e.md).

### 7.1 Ajustes → Tipos de cita (`servicios-client.tsx`)

- La pantalla lee `GET /api/agenda/servicios?todos=1`,
  `GET /api/agenda/especialidades`, `GET /api/agenda/profesionales` y
  `GET /api/agenda/salas`.
- Un bloque por especialidad (`agruparPorEspecialidad`, por nombre), con
  `data-testid="grupo-especialidad"` y `data-especialidad="<id>"`. Al final,
  el bloque «Sin especialidad» (`data-especialidad="sin"`), solo si tiene
  tipos.
- Cabecera del bloque: el nombre; debajo «Lo atienden: {nombres}» con los
  doctores activos de esa especialidad, o «Nadie activo tiene esta
  especialidad.»; a la derecha «Renombrar», «Borrar» y
  «Agregar {tipo de cita}» (abre el formulario con esa especialidad puesta).
- Arriba de la pantalla: «Agregar especialidad» (un `Dialogo` con el nombre).
- «Borrar» pide confirmar. `409 en_uso` → «Tiene tipos de cita o doctores:
  muévelos o quítalos antes.» (con las palabras del vocabulario).
- Bloque «Sin especialidad»: aviso fijo
  «Lo puede atender cualquier {doctor}. Asígnale una especialidad.»
- Cada fila: nombre, duración, precio (`formatMoneyCents(precio, moneda)`),
  «1 sesión» o «{n} sesiones» (`textoSesiones`), dónde se hace («Cualquier
  {consultorio}» o los nombres),
  quién agenda, y las marcas «Por defecto» y «Oculto al agente». Acciones:
  «Editar», «Duplicar», «Desactivar» / «Activar».
- Avisos por fila. Se conservan los dos textos de hoy cuando la causa es la
  de hoy, y se añaden dos:
  - el tipo tiene especialidad y ningún activo la tiene → «Nadie activo tiene
    esta especialidad: no se ofrecerá.» (el de hoy);
  - cualquier otro caso de `sinProfesional` → «Nadie activo lo atiende: no se
    ofrecerá.»;
  - `sinSala` sin lista de consultorios → el texto de hoy sobre el
    equipamiento;
  - `sinSala` con lista → «Ningún {consultorio} de su lista sirve: no se
    ofrecerá.»
- Formulario (campos nuevos, con estas etiquetas):
  - «Precio» — texto. Primero se mira si está vacío (tras `trim()`): vacío →
    `null`. Si no, se convierte con `parseMoneyToCents` (`src/lib/money.ts`).
    Da `null` (no es un número) **o un valor negativo** → error «Escribe un
    precio o déjalo vacío.» y no se envía. (`parseMoneyToCents` devuelve
    `null` tanto para vacío como para texto, por eso el vacío se mira antes;
    y acepta el signo: `parseMoneyToCents("-5")` es `-500`.) Ayuda: «Solo lo
    ve el equipo. El agente no lo dice.»
  - «Sesiones» — número 1–99 o vacío. Ayuda: «Informativo: agendar crea una
    sola cita.»
  - «Dónde se hace» — selector «Cualquier {consultorio}» / «Solo en
    algunos…»; con el segundo, una casilla por consultorio activo
    («{nombre} · {sede}»). Sin ninguna marcada no se envía: «Marca al menos un
    {consultorio}.» (una lista vacía significaría «en cualquiera»).
  - «Ocultar al agente» — interruptor. Al encenderlo, «El agente puede
    agendarlo» se apaga y se deshabilita. Deshabilitado si el tipo es el de por
    defecto, con «El que se agenda por defecto no se puede ocultar.»
- «Duplicar»: abre el formulario de **crear** con todo copiado, el nombre
  `"{nombre} (copia)"` (recortado a `LIMITES_075.nombre`), sin «por defecto»,
  y manda `copiarExclusionesDe: <id original>`.
- La página (`src/app/(app)/settings/servicios/page.tsx`) le pasa `moneda`:
  la del negocio. Hoy devuelve `<ServiciosClient />` sin props; pasa a

  ```tsx
  const { currency } = await getBranding(session.organizationId);   // import { getBranding } from "@/server/branding"
  return <ServiciosClient moneda={currency} />;
  ```

  Es como la leen ya `src/app/(app)/layout.tsx` y
  `src/app/(app)/results/page.tsx`.

### 7.2 Ajustes → Doctores (`profesionales-client.tsx`)

- En el formulario, debajo de cada especialidad **marcada**, sus tipos de cita
  activos. Fase 1: como texto («Atiende: …»). Fase 2: como casillas, todas
  marcadas salvo las de `serviciosExcluidos`; `aria-label` de cada una:
  `"{especialidad}: {tipo}"`. Al final, el grupo «Sin especialidad» con los
  tipos que no tienen, igual (`aria-label` `"Sin especialidad: {tipo}"`).
- Ayuda: «Atiende todo lo de sus especialidades. Desmarca lo que no hace.»
- Guardar manda `especialidadIds` y `serviciosExcluidos`.
- Una especialidad sin tipos: «Todavía no tiene {tipos de cita}.»
- El campo «Orden» conserva su nombre; su ayuda pasa a: «Lugar en la lista y
  en los {tipos de cita} sin especialidad. El orden dentro de cada
  especialidad está en “A quién se ofrece primero”.»
- Debajo de la lista de doctores, la sección **«A quién se ofrece primero»**
  (`orden-especialidad.tsx`), visible si hay al menos una especialidad con un
  doctor activo:
  - Primera línea: «Regla: {texto de la regla}. Se cambia en Ajustes →
    Agenda.» (enlace a `/settings/calendar`, que es la ruta de esa pantalla;
    `/settings/agenda` no existe). La regla llega por prop desde
    `src/app/(app)/settings/profesionales/page.tsx`, que hoy solo pasa
    `puedeVincular`: suma
    `regla={(await getSettings(session.organizationId)).reglaProfesional}`
    (`getSettings` de `src/server/agenda/settings.ts`).
  - Un bloque por especialidad con doctores activos,
    `data-testid="orden-especialidad"` y `data-especialidad="<id>"`: una lista
    ordenada (`<ol>`); en cada elemento, el nombre, «Subir»
    (`aria-label="Subir a {nombre} en {especialidad}"`), «Bajar»
    (`aria-label="Bajar a {nombre} en {especialidad}"`) y, **solo con la regla
    `reparto`**, el campo «Peso»
    (`aria-label="Peso de {nombre} en {especialidad}"`) y al lado
    «≈ {n} %» (`Math.round(peso · 100 / suma)`).
  - «Guardar orden» por bloque → `PUT …/orden`. `409 lista_desactualizada` →
    recarga y avisa «La lista cambió. Revísala y guarda otra vez.»
  - Con un solo doctor: sin botones, y «Solo {nombre} la atiende.»
  - Con la regla `menos_citas`: nota «Con esta regla el orden solo desempata.»
  - Con la regla `azar`: nota «Con esta regla el orden solo vale cuando no se
    conoce a la persona.»

### 7.3 Ajustes → Agenda (`agenda-client.tsx`)

`REGLAS` gana `{ valor: "azar", texto: "Repartir al azar" }` y
`{ valor: "reparto", texto: "Repartir por porcentaje" }`. Debajo del selector,
con una de las dos: «Cada persona ve siempre al mismo {doctor}. Los pesos se
ajustan en Ajustes → {Doctores}.»

### 7.4 El horario del doctor (`horario-profesional.tsx`)

`cargar` usa `servicioIdsAtendidos` de la respuesta: la lista de «Solo
algunos» muestra solo esos tipos, y al cargar se quitan de cada franja los
ids que no están (hoy ya se quitan los desactivados, de la misma forma). Sin
ningún tipo: «No atiende ningún {tipo de cita} todavía.»

### 7.5 «Agendar» (`agendar-hilo.tsx`)

- El selector de doctor (`<select id="agendar-profesional">`; es un `id`, no
  un `data-testid`, igual que `id="agendar-servicio"`) lista solo los
  `profesionalIds` del tipo elegido. Al cambiar de tipo, si el doctor elegido
  no está, vuelve a la opción vacía, que hoy se llama «El que toque»
  (`value=""`). No se le cambia el nombre.
- Debajo del tipo, `data-testid="agendar-detalle"`: «Precio: {precio}» y
  «1 sesión» o «{n} sesiones», separados por « · »; no se dibuja si los dos son
  nulos. El texto sale de `textoDelDetalleDelTipo(tipo, moneda)` y el de las
  sesiones, de `textoSesiones(n)`: las dos en `src/lib/agenda-profesionales.ts`,
  las mismas para la lista de tipos y para el diálogo.
- Con una hora elegida, `data-testid="agendar-motivo"`:
  `textoDelMotivo(seleccion, lectura.preferido?.origen)`. Si devuelve `null`
  (la hora no trae doctor o el motivo no se conoce), la línea no se dibuja.
- La línea del habitual que ya existe usa `textoHabitual` con el origen.
- El panel de la 080 reutiliza dos de estas tres piezas tal cual —la línea
  de precio y sesiones y la de `textoDelMotivo`, esta solo para el doctor
  que sugiere— y resuelve distinta la primera: lista a **todos** los
  doctores y deshabilita, con el motivo, al que no atiende el tipo (§ 9).

## 8. Pruebas

### Unitarias (sin Postgres; `vi.mock`; patrón de `tests/unit/profesionales-*.test.ts`)

| Archivo | Qué prueba |
|---|---|
| `tipos-de-cita-atencion.test.ts` | `atiendeServicio`, `salaAdmiteServicio`, `profesionalesDelServicio`, `agruparPorEspecialidad` |
| `tipos-de-cita-migracion-0050.test.ts` | El texto del SQL: solo añade; una sola sentencia `UPDATE` (`/^UPDATE "/gm`; las llaves foráneas traen `ON UPDATE no action`, que no cuenta); nada sobre `especialidad_id` ni la regla (patrón: `profesionales-restricciones-0047.test.ts`) |
| `tipos-de-cita-motor.test.ts` | `profesionalesAptos`, `elegirSala`, `elegirProfesional` y `calcularHuecos` con lo nuevo; equivalencia con lo de antes (RG1) |
| `tipos-de-cita-reparto.test.ts` | `reparto.ts` |
| `tipos-de-cita-carga.test.ts` | `armarProfesionalesMotor` |
| `tipos-de-cita-reserva.test.ts` | `resolverRecursos` con un doctor que tiene el tipo excluido y con un tipo oculto (agente y personal); `quienesPueden` con la lista de salas |
| `tipos-de-cita-anterior.test.ts` | `doctorAnterior`; `huecosProfesional` pasa semilla y origen |
| `tipos-de-cita-servicios.test.ts` | Esquemas Zod, `avisosDeServicios`, reglas de crear y editar |
| `tipos-de-cita-profesionales.test.ts` | Exclusiones; los enlaces conservan orden y peso |
| `tipos-de-cita-orden-api.test.ts` | `guardarOrdenDeEspecialidad` y su ruta (bandera, permiso, 409) |
| `tipos-de-cita-horario.test.ts` | `referenciasInvalidas` con el doctor |
| `tipos-de-cita-cerebro.test.ts` | Contexto sin ocultos y sin llaves nuevas; horas y reserva de un oculto |
| `tipos-de-cita-api-interna.test.ts` | `opciones` de la disponibilidad; regla en ajustes |
| `tipos-de-cita-textos.test.ts` | `textoSesiones`, `textoDelDetalleDelTipo`, `textoDelMotivo`, `textoHabitual` |

Para simular la base: `tests/unit/helpers/db-falsa-075.ts` (`falsa.con`,
`conEnOrden`, `escrituras`). Esa base falsa **no interpreta SQL**: un
`select` devuelve las filas que la prueba registró para esa tabla (una tabla
sin registrar devuelve `[]`), sea cual sea el `where`; no tiene
`insert().select()` ni agregados. Por eso § 6.1 y § 6.2 piden leer filas y
decidir en JavaScript.

### 8.1 Pruebas de la 075 cuyas afirmaciones cambian

Leídas una por una el 29 de diciembre de 2026 (`ad2088c`). Son **todas** las
que se encontraron; cada una cambia en la tarea que se indica y **solo** en lo
que aquí se dice. Si otra prueba de la 075 deja de pasar, primero sospecha de
tu código; si de verdad afirma una forma exacta que esta spec amplía, ajústala
igual que estas y anótalo en la entrega de la tarea.

| Archivo (`tests/unit/`) | Caso | Por qué deja de pasar | Qué se cambia | Tarea |
|---|---|---|---|---|
| `profesionales-servicios.test.ts` | «un servicio que exige «rayos x» con una sala «Rayos X» → no avisa» | El servicio no tiene especialidad y no hay ningún profesional: ahora sale en `sinProfesional`; y la respuesta gana `sinEspecialidad`. | `profesionales: [doctor("prof_1", [])]` y se espera `{ sinProfesional: [], sinSala: [], sinEspecialidad: ["srv_rx"] }`. | T06 |
| `profesionales-servicios.test.ts` | «un servicio sin especialidad ni equipamiento nunca avisa» | Lo mismo. | `profesionales: [doctor("prof_1", [])]` y se espera `{ sinProfesional: [], sinSala: [], sinEspecialidad: ["srv_1"] }`. | T06 |
| `profesionales-servicios.test.ts` | «cualquier sesión lee los servicios con sus avisos» (ruta `GET`) | No registra profesionales; `srv_rx` no tiene especialidad. | `cuerpo.sinProfesional` pasa a `["srv_orto", "srv_rx"]`; se añade `expect(cuerpo.sinEspecialidad).toEqual(["srv_rx"])`. `sinSala` no cambia. | T06 |
| `profesionales-lecturas-organizacion.test.ts` | «horario-http: referenciasInvalidas lee las sedes y los servicios por la organización» | La función gana el tercer parámetro y lee más tablas. | Registra `schema.profesional` con `[{ id: "pr_1", activo: true }]`; la fila del servicio pasa a `{ id: "sv_1", especialidadId: null, activo: true }`; llama con `"pr_1"` de tercer argumento; el conjunto esperado pasa a `["sede", "servicio", "profesional", "profesional_especialidad", "profesional_servicio_excluido"]`. | T09a |
| `profesionales-proponer.test.ts` | el ayudante `referencias()` (lo usan los casos del `PUT` de franjas, entre ellos «D2 un servicio activo en servicioIds se guarda») | Registra los servicios como `{ id }`: sin `especialidadId`, `atiendeServicio` dice que nadie los atiende y el `PUT` respondería 422. | Las filas pasan a `{ id, especialidadId: null, activo: true }`. Ninguna afirmación cambia. | T09a |
| `profesionales-api-interna.test.ts` | «opciones lleva modoProfesional, los servicios y los profesionales activos» | Afirma con `toEqual` la forma exacta de `opciones`. | T10a: cada servicio esperado gana `especialidad` y `profesionalIds` (según lo que `state.servicios` y `state.profesionales` traigan). T22: gana `precioCentavos` y `sesiones`, y `opciones` gana `moneda`. | T10a, T22 |
| `profesionales-api-interna.test.ts` | todo el archivo | La ruta pasa a llamar a `getBranding` con el modo encendido y el archivo no simula `@/server/branding` (iría a la base). | Añade `vi.mock("@/server/branding", () => ({ getBranding: async () => ({ currency: "COP" }) }))`. La ruta llama a `getBranding` **solo** con el modo encendido. | T22 |
| `profesionales-carga.test.ts` | «los profesionales salen con sus especialidades y ordenados por orden» | Afirma con `toEqual` cada `ProfesionalMotor`; `armarProfesionalesMotor` escribe siempre `serviciosExcluidos` y `peso`. | Los dos profesionales esperados ganan `serviciosExcluidos: []` y `peso: 1` (el servicio de esa prueba no tiene especialidad: `orden` sigue siendo el general). | T13 |
| `profesionales-catalogo-api.test.ts` | «cualquier sesión lee los activos, con sus especialidades y su cuenta» | Afirma con `toEqual` el doctor entero. | La fila de `schema.profesionalEspecialidad` gana `orden: 2, peso: 1`; se espera `especialidades: [{ id: "esp_1", nombre: "Ortodoncia", orden: 2, peso: 1 }]` y `serviciosExcluidos: []`. | T15a |
| `profesionales-lecturas-organizacion.test.ts` | «profesionales: la lista lee profesionales, especialidades, sedes, cuentas y solicitudes por la organización» | `cargar()` lee una tabla más. | El conjunto esperado gana `"profesional_servicio_excluido"`. | T15a |
| `profesionales-catalogo-api.test.ts` | «edita el nombre, el orden y las especialidades (200)» | Espera un `delete` de enlaces aunque no hubiera ninguno, y un `insert` sin `orden` ni `peso`. | Registra el enlace actual: `falsa.con(schema.profesionalEspecialidad, [{ organizationId: "org_1", profesionalId: "prof_1", especialidadId: "esp_1", orden: 4, peso: 60 }])`. Sigue habiendo **un** `delete` (el de `esp_1`) y el `insert` esperado pasa a `[{ organizationId: "org_1", profesionalId: "prof_1", especialidadId: "esp_2", orden: 1, peso: 1 }]`. | T15b |
| `profesionales-disponibilidad.test.ts` | «el profesional pedido: solo sus horas, motivo «pedido», y vuelve como preferido» | `preferido` gana `origen`. | Se espera `{ id: "pr_gomez", nombre: "Dr. Gómez", motivo: "pedido", origen: null }`. | T26b |
| `profesionales-disponibilidad.test.ts` | «con habitual (lo lee del contacto): …» | Lo mismo. | Se espera `{ id: "pr_gomez", nombre: "Dr. Gómez", motivo: "habitual", origen: "asistio" }`. | T26b |

Lo que **no** cambia y sirve de prueba de que el contrato sigue igual:
`tests/unit/openapi.test.ts`, la comprobación de llaves de
`tests/unit/profesionales-contexto.test.ts` (solo se le añaden los campos
nuevos a sus datos de entrada, [tasks.md, regla 12](tasks.md#reglas-para-todas-las-tareas)),
`profesionales-bot-availability.test.ts` y las tres del motor
(`profesionales-motor*.test.ts`).

Para que «crear lee la cuenta vinculada (member) y las especialidades por la
organización» (`profesionales-lecturas-organizacion.test.ts`, conjunto exacto
`profesional`, `member`, `especialidad`) siga en verde, `crearProfesional`
valida las especialidades **antes** de leer los enlaces para el `max`, y solo
consulta `servicio` si `serviciosExcluidos` viene con algún id.

### E2E

Tres guiones, [e2e.md](e2e.md). Además, en la Q08: los guiones de la 075
(`e2e-profesionales`, `-cerebro`, `-cuenta`, `-gestion`, `-pantallas`,
`-sin-bandera`), los tres de la 078 (`e2e-disponibilidad`, `-pantallas`,
`-sin-bandera`) y `e2e-calendario`, cada uno sobre una base nueva,
comparados con su línea base de la Q02 ([e2e.md § 5](e2e.md#5-regresión)).

## 9. Convivencia con las otras specs

**Orden de construcción: 077 y 078 antes; 079 después, sobre su rama; 080
después de la 079.** La rama de la 079 sale de la rama donde la 078 ya está
(si no, la migración no saldría con el número 0050: la tarea T03 lo comprueba
y para).

| Spec | Dónde se cruza | Qué hacer |
|---|---|---|
| **078** (disponibilidad por fecha; migración 0049) | `elegirSala`: la 078 la restringe al consultorio **fijo** de una fecha y respeta los **reservados** de otros doctores. | Las condiciones se **suman**: una sala sirve si cumple lo de la 078 **y** está en `salaIds` (si hay lista) **y** tiene el equipamiento. Si el consultorio fijo del doctor no está en la lista del tipo, esa hora **no se ofrece** (no se cambia de consultorio en silencio). Al rebasar, añade el filtro de § 5.2.2 a la versión de la 078 sin quitar los suyos, y añade un caso a `tipos-de-cita-motor.test.ts`: sala fija fuera de la lista → `null`. |
| 078 | `EntradaMotor`, `FranjaMotor`, `cargarEntrada`, `ventanasDelDia` | `EntradaMotor` gana campos de las dos; los de la 079 son opcionales y no chocan. En `cargarEntrada`, la consulta nueva va al final del `Promise.all`. La 079 no toca `ventanasDelDia` ni `FranjaMotor`. |
| 078 | `maxDaysAhead` a 120 | Ninguno. `leerCitasConDoctor` no depende de la ventana. |
| 078 | Fechas sueltas con «Solo algunos» | No las tiene: una fecha suelta de la 078 atiende todo (`servicioIds: null`; su tabla no tiene `servicio_ids`, [078 data-model](../078-disponibilidad-por-fecha/data-model.md)). Hoy `referenciasInvalidas` solo la llama el `PUT` de `…/franjas` (y la prueba `tests/unit/profesionales-lecturas-organizacion.test.ts`). Al rebasar, `grep -rn "referenciasInvalidas(" src tests` dice si la 078 añadió otra llamada: toda llamada debe pasar el id del doctor. |
| **077** (correcciones del piloto) | `GET /api/bot/context`: añade `servicios[].especialidad` y `booking.ofertaVigente`; `POST /api/bot/bookings`: `servicioId` opcional | No se duplican sus tareas. La 079 solo exige: (a) su `especialidad` se escribe dentro del `map` de `catalogoParaCerebro`, **después** del filtro de ocultos; (b) `ofertaVigente` es `null` si el tipo de la oferta está oculto. La T20 añade esos dos casos a `tipos-de-cita-cerebro.test.ts` **si la 077 ya está en la rama** (`grep -n "ofertaVigente" src/server -r`); si no, quedan anotados en la Q06. |
| **080** (agendar desde la semana) | Su panel elige doctor y consultorio a mano | Lista a **todos** los doctores y consultorios y deshabilita, con el motivo a la vista, a los que no sirven para el tipo (no los quita de la lista): lo decide su ruta `GET /api/agenda/opciones-de-hora` con las mismas reglas de aquí (`atiendeServicio` vía `profesionalesAptos`, `salaAdmiteServicio`). Muestra la línea de precio y sesiones (`precioCentavos`, `sesiones`, con `formatMoneyCents`) y, para el doctor que sugiere, la frase de `textoDelMotivo` ([080 spec, G5, G11 y G12](../080-agendar-desde-la-semana/spec.md#g--el-panel-agendar-cita)). El servidor ya rechaza lo que no cumpla (`resolverRecursos`, `atiendeServicio`). La 079 no escribe ese panel. |
| **075** | Contrato § 1.1, regla M2, sus guiones | Enmiendas en la fase 5. Sus guiones deben seguir verdes (Q08). |

## 10. Riesgos

| Riesgo | Qué se hace |
|---|---|
| `editarProfesional` deja de reinsertar enlaces y rompe algo que dependía de ello | Prueba unitaria de la diferencia + los guiones de la 075 en las Q05 y Q08. |
| PF2 cambia a quién ve una persona que **ya tiene una cita no cancelada** con un doctor, y algún guion de la 075 (o de la 078) lo nota | Leídos `scripts/e2e-profesionales.mjs` y `-cerebro.mjs` (29 de diciembre de 2026): no se encontró ninguna comprobación que dependa de ello (las consultas con contacto que siguen a una reserva llevan doctor pedido, o esperan al mismo doctor de esa reserva). Los guiones de pantallas, gestión y cuenta (agendan desde el diálogo, que siempre manda el contacto) **no se revisaron uno por uno**: si en la Q07 o la Q08 uno cambia y la causa es esta (la persona ya tenía cita con otro doctor en esa sección), el cambio es el esperado: se corrige el guion para que use un paciente sin cita, y se anota. |
| Con `reparto`, una clínica pone peso 0 a todos menos uno y cree que el resto «no atiende» | El texto del campo lo explica; peso 0 = «solo si nadie más puede». Todos en 0 se rechaza. |
| El sorteo cambia cuando cambia la lista de doctores (alguien nuevo en la especialidad) | Solo cambia para parte de las personas (las claves de los demás no cambian). Quien ya tiene cita conserva a su doctor por PF2. |
| `Math.log` da un último dígito distinto en otra versión de Node | Solo importaría en un empate casi exacto entre dos claves; el desempate por `id` lo deja determinista en cada máquina. Las pruebas afirman rangos. |
| Un tipo con lista de consultorios y todos desactivados deja de ofrecerse | Sale en `sinSala` con su aviso. |
| Ocultar un tipo que el agente tiene ofrecido en una conversación viva | Reservar responde 422; el cerebro vuelve a pedir horas. La 077 hace que `ofertaVigente` sea `null`. |
| La pantalla de Tipos de cita pide cuatro listas | Ya pide tres hoy (servicios, especialidades y salas, en un `Promise.all` de `cargar`); son listas de ≤ 60 elementos. |
| El `CHECK` `servicio_oculto_ck` impide marcar «por defecto» un tipo oculto desde otra ruta | Es lo que se quiere; `editarServicio` responde `oculto_predeterminado` antes de llegar a la base. |

## 11. Salida a Oral 10

1. Respaldo, fusión en `codex/coolify-deploy`, `push` a los dos remotos y
   despliegue (O01). No hay variables nuevas. La migración se aplica al
   arrancar.
2. Comprobar que nada cambió: los 10 tipos bajo «Sin especialidad», la regla
   en «Seguir el orden», `GET /api/agenda/profesionales` con cada enlace en
   el `orden` de su doctor (O01).
3. Con la lista que dé la clínica: enlazar cada tipo con su especialidad,
   revisar qué doctor no hace qué, cargar precios, sesiones y consultorios, y
   crear las variantes ocultas (O02). **Enlazar un tipo cambia quién lo puede
   atender** (deja de ser «cualquiera»): se hace tipo por tipo, mirando el
   aviso «Nadie activo lo atiende».
4. Revisar «A quién se ofrece primero» por especialidad y, si la clínica lo
   quiere, cambiar la regla (O02).
5. Una prueba por WhatsApp en el número de pruebas y una revisión a la semana
   (O03).

# 079 — Tipos de cita y preferencia entre doctores

**Construida y verificada el 30 de diciembre de 2026 (diseño del 29) · Oral 10 · en producción desde ese día (`f865b66`); faltan el resto de la O01, la O02 y la O03.**
Carril: **ciclo completo** (toca el modelo de datos y el motor de la agenda).
[Plan](plan.md) · [Modelo de datos](data-model.md) ·
[Contrato](contracts/tipos-de-cita.md) · [Guiones E2E](e2e.md) ·
[Tareas](tasks.md)

Sale del feedback del piloto de Oral 10 del 29 de diciembre de 2026, puntos
**A1** (cada tipo de cita tiene sus detalles), **A2** (unificar especialidades
y tipos de cita) y **A3** (preferencia entre doctores de la misma
especialidad). Extiende la [075](../075-agenda-por-profesional/spec.md): mismas
banderas (`AGENDA` + `PROFESIONALES`), mismo interruptor «Agendar por doctor»,
mismo motor.

## Intención

Hoy la clínica configura dos veces lo mismo. Cada doctor tiene sus
especialidades y cada tipo de cita dice qué especialidad exige, pero las dos
listas viven en pantallas distintas y nada las muestra juntas: no se ve qué
tipos de cita atiende un doctor ni se puede decir «este doctor es de Diseño
de sonrisa pero no hace porcelana».

Un tipo de cita solo guarda nombre, duración y equipamiento. La clínica
necesita además el precio, el número de sesiones y el consultorio donde se
hace («un implante dura 90 min y necesita la Unidad 2»), y que las variantes
internas (material, arcada) existan para recepción sin que el agente las
ofrezca ni pregunte por ellas.

Cuando dos doctores hacen lo mismo, el CRM ya decide a quién ofrecer, pero la
clínica no lo ve y no lo puede ajustar por especialidad. Esta spec deja a la
vista el motivo, respeta al doctor anterior aunque la cita aún no esté
marcada como atendida, y añade dos reglas: al azar y por porcentaje.

### Qué hay hoy en Oral 10 (leído el 29 de diciembre de 2026)

- 10 especialidades y 10 tipos de cita activos. **Ningún tipo está enlazado
  a una especialidad**: hoy cualquier tipo se ofrece con cualquier doctor.
- El tipo por defecto es la valoración general.
- 8 doctores activos (3 son de prueba), con `orden` 1, 2, 3, 5, 8, 10, 20 y
  30. Regla: «Seguir el orden de la lista».
- 2 consultorios sin etiquetas de equipamiento. Paso de la agenda: 20 min.
- El error del punto D del feedback («el implante se ofreció en huecos de
  20 min») estaba en el cerebro, que adivinó el id del tipo de cita. La
  duración por tipo ya funciona; lo corrige la
  [077](../077-correcciones-piloto-oral10/spec.md).

### Por qué hoy «no se ve» la preferencia

1. El doctor habitual solo se guarda cuando una cita se marca **Asistió**
   (`fijarHabitualAlAsistir`, `src/server/agenda/profesionales/habitual.ts`).
   Si recepción no marca las citas, nadie tiene habitual.
2. Como ningún tipo tiene especialidad, todos los doctores valen para todo y
   siempre gana el de menor `orden`.
3. El motivo de cada hora (`motivo`) ya llega a la pantalla de recepción
   (`src/components/bookings/selector-horario.tsx` lo lee) pero no se
   muestra. Solo hay una línea para el habitual.

## Vocabulario

Vale el de la [075](../075-agenda-por-profesional/spec.md#vocabulario). Lo
que se añade:

| En pantalla (Oral 10) | En código y datos | En el contrato del cerebro |
|---|---|---|
| Especialidad (palabra fija: no entra en «Palabras») | `especialidad` | `servicios[].especialidad` (lo añade la 077) |
| Tipo de cita que el doctor no atiende | `profesional_servicio_excluido` | no viaja |
| Precio | `servicio.precio_centavos` | **no viaja** |
| Sesiones | `servicio.sesiones` | **no viaja** |
| Consultorios donde se hace | `servicio.sala_ids` | no viaja |
| Oculto al agente | `servicio.oculto_al_agente` | el tipo no aparece |
| A quién se ofrece primero | `profesional_especialidad.orden` | no viaja |
| Peso (reparto por porcentaje) | `profesional_especialidad.peso` | no viaja |
| Doctor anterior | `contact.profesional_habitual_id` o su última cita | `agendaPreferida.motivo: "habitual"` (sin cambio) |

## Historias y criterios

Cada criterio tiene una prueba unitaria con nombre o una comprobación E2E con
etiqueta ([tasks.md § Trazabilidad](tasks.md#trazabilidad)). Nadie prueba a
mano.

### Especialidades y tipos de cita (A2)

| ID | Historia | Resultado observable |
|---|---|---|
| ES1 | Como propietario quiero ver los tipos de cita dentro de su especialidad. | Ajustes → Tipos de cita muestra un grupo por especialidad, con sus tipos debajo, y un grupo «Sin especialidad» al final. Cada grupo dice qué doctores activos tienen esa especialidad. |
| ES2 | Como propietario quiero crear, renombrar y borrar especialidades donde las uso. | En esa misma pantalla: «Agregar especialidad», «Renombrar» y «Borrar» en cada grupo. Borrar una especialidad con tipos de cita o con doctores responde `409 en_uso` y la pantalla lo dice. Una especialidad recién creada aparece como grupo vacío. |
| ES3 | Como clínica con datos cargados no quiero que nada deje de ofrecerse. | Un tipo sin especialidad se sigue ofreciendo con cualquier doctor, como hoy. Aparece en «Sin especialidad» con el aviso «Lo puede atender cualquier doctor. Asígnale una especialidad.». `GET /api/agenda/servicios` lo lista en `sinEspecialidad` (una lista del nivel superior de la respuesta, junto a `sinProfesional` y `sinSala`). |
| ES4 | Como propietario quiero que un doctor atienda todo lo de sus especialidades sin marcarlo dos veces. | Al marcar una especialidad en la ficha del doctor aparecen debajo sus tipos de cita, todos marcados. Un tipo de cita nuevo en esa especialidad lo atiende ese doctor sin tocar su ficha. |
| ES5 | Como propietario quiero decir que un doctor no hace un tipo concreto. | Desmarco ese tipo en la ficha del doctor. Desde ese momento ese doctor no se ofrece para ese tipo, ni por el agente ni por recepción, y reservar con él ese tipo responde `422`. Sus citas ya agendadas no cambian. Vale también para un tipo sin especialidad. |
| ES6 | Como supervisor quiero que el horario solo me deje elegir lo que el doctor hace. | En el editor de horario, «Solo algunos» lista únicamente los tipos que ese doctor atiende. Guardar una franja con un tipo que no atiende responde `422 franjas_invalidas`. Un tipo que dejó de atender desaparece de la franja al abrir el editor, igual que hoy uno desactivado. |
| ES7 | Como recepción quiero elegir solo entre los doctores que hacen ese tipo. | En «Agendar», al elegir un tipo de cita, el selector de doctor lista solo a quienes lo atienden. Si el doctor elegido no hace el tipo nuevo, el selector vuelve a «El que toque» (la opción vacía que ya existe). |
| ES8 | Como propietario quiero saber si un tipo de cita se quedó sin nadie. | Un tipo activo que ningún doctor activo atiende (por especialidad o porque todos lo desmarcaron) muestra «Nadie activo lo atiende: no se ofrecerá.» y sale en `sinProfesional` (nivel superior de la respuesta de `GET /api/agenda/servicios`). |

### Detalles de cada tipo de cita (A1)

| ID | Historia | Resultado observable |
|---|---|---|
| TC1 | Como propietario quiero guardar el precio de cada tipo. | El formulario tiene «Precio», en la moneda del negocio (Ajustes → Marca). Vacío = sin precio. La lista lo muestra. Recepción lo ve al agendar. **El agente no lo recibe** (AN1). |
| TC2 | Como propietario quiero anotar cuántas sesiones lleva un tratamiento. | «Sesiones» admite de 1 a 99 o vacío. Es informativo: se muestra en la lista y al agendar; agendar crea **una** cita (AN4). |
| TC3 | Como propietario quiero decir en qué consultorios se hace un tipo de cita. | «Dónde se hace»: «Cualquier consultorio» (por defecto) o una lista de consultorios marcados. Un tipo con lista solo se ofrece y solo se agenda en esos consultorios; con todos ocupados, esa hora no se ofrece aunque haya otro libre. El equipamiento exigido sigue valiendo: el consultorio debe cumplir las dos cosas. |
| TC4 | Como propietario quiero tipos de cita que el agente no vea. | «Ocultar al agente»: el tipo no aparece en lo que el cerebro recibe, el cerebro no puede pedir horas ni reservar con su id (AN2), y recepción lo agenda igual que cualquier otro. Un tipo oculto no puede ser «el de por defecto» (`409 oculto_predeterminado`) y queda como «lo agenda el personal». |
| TC5 | Como propietario quiero crear variantes sin volver a escribir todo. | «Duplicar» abre el formulario con los datos del tipo, el nombre «{nombre} (copia)» y sin la marca de por defecto. Al guardar, el tipo nuevo queda en la misma especialidad y hereda qué doctores lo tenían desmarcado. |
| TC6 | Como paciente quiero que la cita dure lo que dura el tratamiento. | Con paso de 20 min y un tipo de 90 min, cada hora ofrecida dura 90 min y la cita se guarda con 90 min. (Ya funciona; se protege con una prueba.) |

### Preferencia entre doctores (A3)

| ID | Regla | Resultado observable |
|---|---|---|
| PF1 | Quién atiende, en este orden: el doctor que la persona pidió; su doctor anterior; la regla de la clínica. | Con doctor pedido y doctor anterior distintos, las horas son del pedido. Sin pedido, del anterior. Sin ninguno, decide la regla. |
| PF2 | El doctor anterior existe aunque nadie haya marcado «Asistió». | Si la persona no tiene doctor habitual guardado (o el guardado no atiende ese tipo), vale el doctor de su **última cita no cancelada** que atienda ese tipo. Las citas de prueba no cuentan. El habitual guardado (por asistencia o a mano en el panel del contacto) gana siempre. |
| PF3 | El orden entre doctores se decide **por especialidad**. | Ajustes → Doctores tiene «A quién se ofrece primero»: una lista ordenada por especialidad, con «Subir» y «Bajar». Un doctor puede ir primero en una especialidad y último en otra. Con la regla «Seguir el orden», a una hora en que varios pueden se ofrece el primero de la lista de **esa** especialidad. Los tipos sin especialidad usan el «Orden» general del doctor. |
| PF4 | Regla «Repartir al azar». | A cada persona le toca un doctor al azar entre los que atienden ese tipo, **siempre el mismo** mientras no cambie la lista: preguntar dos veces da el mismo doctor a la misma hora. Entre muchas personas, cada doctor recibe una parte parecida. |
| PF5 | Regla «Repartir por porcentaje». | Cada doctor tiene un peso por especialidad (0 a 100). Con pesos 70 y 30, cerca del 70 % de las personas ve primero al primero. Peso 0: ese doctor solo se ofrece cuando nadie más puede a esa hora. La misma persona ve siempre al mismo. |
| PF6 | El personal ve por qué se ofrece a ese doctor. | En «Agendar», al elegir una hora aparece la razón: «Se ofrece a {doctor} porque …» (lo elegiste, le atendió la última vez, tuvo su última cita, nadie más lo atiende, va primero en el orden, tiene menos citas ese día, le tocó al azar, le tocó en el reparto). Los ocho textos exactos están en el [contrato § 7](contracts/tipos-de-cita.md#7-textos-del-motivo-pf6). |
| PF7 | La regla se elige en un solo lugar. | Ajustes → Agenda (`/settings/calendar`) → «Cuando varios pueden atender» tiene cuatro opciones: «Seguir el orden de la lista», «Quien tenga menos citas ese día», «Repartir al azar», «Repartir por porcentaje». La sección «A quién se ofrece primero» dice cuál está puesta y solo muestra los pesos con la última. |

## Reglas y garantías

| ID | Regla | Cómo se comprueba |
|---|---|---|
| RG1 | **Migrar no cambia nada.** Tras aplicar la migración 0050 sin tocar ningún dato, cada tipo de cita lo atienden los mismos doctores, en el mismo orden y en los mismos consultorios, y el cerebro recibe la misma lista. | Guion de migración sobre una base con datos «de antes» ([data-model § 5](data-model.md#5-prueba-de-que-migrar-no-cambia-a-quién-se-ofrece-cada-tipo)). |
| RG2 | **Multi-tenant.** Toda tabla y columna nueva vive en filas con `organization_id NOT NULL`; toda consulta pasa por `scoped()`. Un id de otra organización se trata como inexistente. | Unitarias de las rutas + una organización de control en el guion. |
| RG3 | **Banderas.** Con `PROFESIONALES` apagada, la ruta nueva responde 404 y nada cambia en la agenda clásica. Con la bandera encendida y el interruptor «Agendar por doctor» apagado, el cerebro no recibe nada nuevo. | `scripts/e2e-profesionales-sin-bandera.mjs` (lee las rutas del disco) y unitaria de la ruta. |
| RG4 | **Sandbox.** Las citas del Laboratorio no cuentan como «última cita» ni ocupan a nadie. | Unitaria de `doctorAnterior`. |
| RG5 | **Determinismo.** El reparto no usa `Math.random()` ni el reloj: la misma entrada da la misma salida, llegue en el orden que llegue. | Unitarias de `reparto.ts` y del motor; `grep` en la Q. |
| RG6 | **El contrato del cerebro no se rompe.** Ninguna llave de `/api/bot/*` se quita ni cambia de nombre. Nea no necesita ningún cambio. | `tests/unit/openapi.test.ts` y la unitaria de las llaves de `servicios[]`. |
| RG7 | **Permisos.** El catálogo (tipos, especialidades, exclusiones, orden y pesos) lo cambian el propietario y los supervisores (`puedeConfigurarCatalogo`). La regla la cambia solo quien configura el negocio entero (`session.politica["negocio.configurar"] === "organizacion"`: el propietario), como hoy; un supervisor recibe `403` en `PUT /api/calendar/settings`. Operador y doctor reciben `403` en todo lo anterior. | Unitarias de las rutas + guion. |

## Fuera de alcance

**No-objetivos** (no se hacen en esta spec):

- **Varias citas por tratamiento.** «Sesiones» es un número informativo.
- **Precio para el paciente.** Ni el agente lo dice ni viaja al cerebro. Si la
  clínica quiere que el agente dé precios, van en el conocimiento del agente.
- **Variantes como sub-opciones de un tipo.** Cada variante es un tipo de cita
  más, de la misma especialidad (decisión del dueño).
- **Un doctor que atiende un tipo de una especialidad que no tiene.** La
  especialidad manda; lo que se puede es **quitar** tipos sueltos.
- **Arrastrar para ordenar.** El orden se cambia con «Subir» y «Bajar».
- **Enlazar los tipos de Oral 10 con sus especialidades.** Es dato de la
  clínica: lo hace una tarea de operación (O02), no la migración.
- **Cambios en Nea.** Ninguno (ver [contrato § 5](contracts/tipos-de-cita.md#5-nea-ningún-cambio)).
- **Agendar desde la vista semanal** eligiendo doctor y consultorio a mano:
  es la 080. Las listas de esta spec le aplican (ver
  [plan § 9](plan.md#9-convivencia-con-las-otras-specs)).

**Anti-objetivos** (no deben ocurrir nunca; cada uno tiene su prueba):

| ID | Qué no debe pasar |
|---|---|
| AN1 | El precio, las sesiones o los consultorios de un tipo de cita llegan al cerebro. |
| AN2 | El agente ofrece o agenda un tipo oculto, aunque adivine su id. |
| AN3 | La migración enlaza un tipo de cita con una especialidad, o cambia la regla, sin que nadie lo pida. |
| AN4 | Agendar un tipo con «3 sesiones» crea más de una cita. |
| AN5 | A la persona se le ofrece una hora con un doctor y la cita queda con otro. |

## Decidido por el dueño (29 de diciembre de 2026)

1. **A2, opción (a).** Una especialidad contiene tipos de cita. Un doctor
   atiende todos los tipos de sus especialidades. Se pueden desmarcar tipos
   sueltos por doctor. Los datos cargados se conservan.
2. **Variantes** (material, arcada…) = tipos de cita separados bajo la misma
   especialidad, con un botón «Duplicar» y un interruptor por tipo que lo
   oculta al agente.

## Supuestos (decididos por quien coordina; cada uno se puede comprobar)

| # | Supuesto | Dónde se comprueba |
|---|---|---|
| S1 | El precio es solo para el personal (`precio_centavos`, como `lead.amount_cents` y `src/lib/money.ts`). Nunca viaja al cerebro. | AN1 |
| S2 | Las sesiones son informativas; no agendan varias citas. | AN4 |
| S3 | El consultorio exigido es una **lista explícita** de consultorios permitidos en el tipo. Las etiquetas de equipamiento siguen como están. | TC3 |
| S4 | El cerebro sigue recibiendo nombre, descripción, duración, `bookable` y `default`. El agente no le pregunta a la persona por detalles internos. | AN1, RG6 |
| S5 | Un tipo sin especialidad funciona como hoy (cualquier doctor), bajo «Sin especialidad» con un aviso visible. Nada se migra adivinando. | ES3, AN3 |
| S6 | A3: (1) el doctor pedido, (2) el doctor anterior, con respaldo en la última cita no cancelada, (3) la regla. | PF1, PF2 |
| S7 | El orden es por especialidad (se guarda en el enlace doctor↔especialidad) y se edita como una lista ordenada visible. | PF3 |
| S8 | Reglas nuevas «al azar» y «reparto por porcentaje» con un peso por doctor, decididas **por persona** (con semilla, puras, deterministas). | PF4, PF5, RG5 |
| S9 | El motivo se muestra al personal («se ofrece primero a… porque…»). | PF6 |

## Decidido por Claude (corregibles)

Cada punto dice qué cambiar si el dueño piensa otra cosa.

1. **«Doctor anterior» es por tipo de cita.** El respaldo busca la última cita
   no cancelada **cuyo doctor atienda el tipo que se pide**, no solo la última
   a secas; y se usa también cuando el habitual guardado no atiende ese tipo.
   Es más amplio que «cuando nunca asistió». Para dejarlo estricto: en
   `doctorAnterior`, mirar solo la primera cita y solo si `habitualId` es
   `null`.
2. **Una cita «No asistió» cuenta** como última cita (no está cancelada). Para
   excluirla: filtrar `no_show` en `leerCitasConDoctor`.
3. **Una cita futura también cuenta.** Quien ya tiene cita con un doctor y pide
   otra del mismo tipo ve primero a ese doctor.
4. **Lo que el cerebro llama «habitual» no cambia.** `booking.agendaHabitual`
   del contexto sigue siendo solo el habitual guardado (asistió o puesto a
   mano), porque Nea dice con él «la última vez te atendió…». El respaldo
   viaja como `agendaPreferida.motivo: "habitual"`, que ya existe.
5. **El reparto ordena, no esconde.** Con «al azar» o «por porcentaje», a cada
   hora se ofrece el primer doctor de la lista **de esa persona** que pueda a
   esa hora. Si su primero no atiende ese día, ve al segundo. No se limitan
   las horas a un solo doctor (eso escondería horas libres). Para limitarlas:
   tratar al primero como `soloPreferido`.
6. **La semilla es persona + especialidad.** La misma persona ve al mismo
   doctor en todos los tipos de una especialidad. Sin persona (una consulta
   sin contacto) no hay sorteo: se usa el orden.
7. **Tipos sin especialidad:** usan el «Orden» general del doctor y, con
   reparto por porcentaje, pesos iguales (no hay enlace donde guardar el peso).
8. **Un id de tipo oculto se responde como inexistente** (`servicio_invalido`),
   no como «lo agenda el personal». Así un cerebro que adivina un id vuelve a
   la lista, y no le dice a la persona que existe algo que no debe mencionar.
9. **Mover una cita de un tipo oculto sí puede hacerlo el agente.** La cita ya
   existe y mover no pasa por la guarda de «quién agenda»
   (`porAgente: false` en `rescheduleBooking`, `src/server/agenda/service.ts`).
10. **El precio se guarda en `bigint`**, no en `integer` como
    `lead.amount_cents`: en pesos colombianos un tratamiento de 25.000.000,00
    son 2.500.000.000 centavos y no cabe en un entero de 32 bits.
11. **Peso 0 a 100, entero.** Los porcentajes que ve el propietario se
    calculan (`peso / suma`); no hace falta que sumen 100. Todos en 0 se
    rechaza.
12. **Un doctor nuevo en una especialidad entra al final** de su lista, con
    peso 1.
13. **El «Orden» general del doctor se queda.** Ordena las columnas de Citas
    y los tipos sin especialidad. La ficha lo explica.
14. **«Duplicar» no copia el horario.** Las franjas «Solo algunos» de cada
    doctor nombran tipos concretos; el tipo nuevo no entra en ellas hasta que
    alguien lo marque.

## Enmiendas a otras specs

- **075**, contrato § 1.1 (`booking.servicios`): «los servicios activos» pasa
  a «los servicios activos **que no están ocultos al agente**».
- **075**, regla M2 y plan § 5: el orden entre doctores es el de la
  especialidad del tipo; `MotivoOferta` y `ReglaProfesional` ganan `azar` y
  `reparto`.
- **075**, C1: el «Orden» de la ficha del doctor pasa a ser el orden general.
- **077**: su `servicios[].especialidad` y su `ofertaVigente` no deben mostrar
  un tipo oculto (ver [plan § 9](plan.md#9-convivencia-con-las-otras-specs)).

## Para el constructor

- Lee antes [AGENTS.md](../../AGENTS.md) y la
  [guía de la agenda por profesional](../../docs/agenda-profesionales.md).
- Reusa `src/components/ui/`, `src/components/agenda/catalogo-ui.tsx`
  (`pedir`, `Dialogo`) y los tokens de `src/app/globals.css`. Textos en
  español y de «tú». Las palabras Doctor, Consultorio y Tipo de cita salen de
  `useVocabulario()`.
- El motor se **extiende**; no se escribe otro. `motor.ts` sigue puro.
- Esta spec se construye **después** de la 078 y sobre su rama
  ([plan § 9](plan.md#9-convivencia-con-las-otras-specs)).

# 078 — Disponibilidad por fecha: días sueltos, consultorio reservado y agenda a 120 días

**Construida y verificada el 30 de diciembre de 2026 (diseño del 29) · Oral 10 · en producción desde ese día (`f865b66`); faltan las tareas O02 a O05.**
Carril: **ciclo completo** (toca el modelo de datos, el motor de la agenda y el
contrato `/api/bot/*`, solo con campos nuevos).
[Plan](plan.md) · [Modelo de datos](data-model.md) ·
[Contrato](contracts/disponibilidad-por-fecha.md) · [Guiones E2E](e2e.md) ·
[Tareas](tasks.md)

Sale del feedback de la clínica del 29 de diciembre de 2026 (puntos B2 y B3) y
de la maqueta que el dueño aprobó (versión 2 de «Disponibilidad»). Es la
**primera** de las specs de agenda de esta tanda: la 079 (tipos de cita y
preferencia entre doctores) y la 080 (agendar desde la semana) construyen
encima de lo que aquí se define ([plan § 12](plan.md#12-convivencia-con-las-otras-specs)).

## Intención

Algunos doctores vienen a la clínica de una a tres veces al mes, cada mes en
un día y una hora distintos, y lo avisan con dos meses o más de anticipación.
Hoy la agenda solo conoce un horario **semanal** por doctor: a esos doctores no
se les puede cargar nada, así que ni el agente ni recepción pueden ofrecerlos.
En Oral 10 son dos de los cinco doctores.

Además, aunque se cargaran, el agente no llegaría a ellos: la agenda se abre
como mucho 60 días, y el reparto que el agente consulta solo mira los próximos
días. Con un doctor que viene el mes que viene, la respuesta de hoy es «no hay
horarios».

Esta spec añade tres cosas:

1. **Fechas sueltas**: horas de un doctor en un día concreto, que **se suman**
   a su horario semanal. Se cargan desde un calendario de tres meses, de uno o
   varios días a la vez, con repetición semanal hasta una fecha, y con «No
   atiende» en la misma pantalla.
2. **Consultorio fijo y reservado**: al cargar una fecha se elige «Cualquier
   consultorio libre» (como hoy: se asigna al agendar) o un consultorio fijo.
   El fijo queda **reservado** para ese doctor en esas horas: a nadie más se
   le agenda ahí.
3. **Agenda a 120 días y reparto que llega lejos**: el tope sube de 60 a 120
   días, y cuando los próximos días no tienen horas, el reparto salta a los
   primeros días que sí tienen.

Y una herramienta que la clínica pidió al cargar horarios: **copiar** (el
horario semanal de otro doctor, un día de la semana a otros días, una fecha
suelta a otras fechas).

## Vocabulario

Igual que en la [075](../075-agenda-por-profesional/spec.md#vocabulario): en
código los nombres son neutros; en pantalla salen de las palabras del negocio
(`useVocabulario()`). Esta spec usa las de Oral 10.

| En pantalla (Oral 10) | En código y datos | En el contrato del cerebro |
|---|---|---|
| Fecha suelta, «día agregado» | `franja_fecha` | no viaja: sus horas salen como cualquier otra |
| Serie («Cada semana», o un grupo de días) | `serie_fecha` | no viaja |
| Consultorio fijo | `franja_fecha.sala_id` | no viaja |
| Reserva del consultorio | `reservasSala` (motor) | no viaja |
| Festivo | `festivo` | no viaja |
| Cada semana (horario permanente) | `franja_profesional` (075) | no viaja |
| No atiende | bloqueo con doctor (`booking`, 075) | no viaja |

## Historias y criterios

Cada fila tiene una comprobación automática con su nombre o su etiqueta en
[tasks.md § Trazabilidad](tasks.md#trazabilidad). Nadie prueba a mano.

### Fechas sueltas

| ID | Historia | Resultado observable |
|---|---|---|
| F1 | Como supervisor quiero cargarle a un doctor las horas de un día concreto. | Una fecha suelta tiene doctor, día, sede, una o varias franjas de horas (hasta 6 por día) y consultorio. Desde que se guarda, esas horas se ofrecen como cualquier otra: al agente, a recepción y al propietario. |
| F2 | Como clínica quiero que las fechas se sumen al horario semanal. | Un doctor con horario semanal los lunes y una fecha suelta un miércoles se ofrece los dos días. Un doctor **sin** horario semanal se ofrece solo en sus fechas sueltas. |
| F3 | Como clínica no quiero dos horarios encima del mismo doctor. | Las horas de una fecha suelta no pueden cruzarse con las del horario semanal de ese doctor ese día, ni con otra fecha suelta suya del mismo día. El día que choca no se guarda y dice por qué («ya atiende 09:00–13:00 cada semana», «ya tiene 09:00–12:00»). |
| F4 | Como negocio no quiero horas fuera de mi horario. | Una fecha suelta cabe **entera** en el horario de atención de ese día (Ajustes → Agenda). Fuera de él, o en un día que el negocio no abre, se rechaza con «la clínica abre de 08:00 a 18:00» o «la clínica no abre ese día». |
| F5 | Como supervisor no quiero cargar horas que ya no sirven. | Solo se cargan días desde **mañana** (zona del negocio) y hasta 365 días adelante. Hoy y los días pasados no se pueden elegir y dicen por qué. |
| F6 | Como supervisor quiero cargar varios días de una vez. | Elijo varios días y les pongo las mismas horas y el mismo consultorio. Los días que chocan con algo **se saltan y se listan con su motivo**; los demás se guardan. Si ningún día sirve, no se guarda nada y se dice por qué. |
| F7 | Como supervisor quiero cambiar o quitar una fecha. | Puedo cambiar las horas o el consultorio de un día, o quitarlo. Si el cambio no deja citas fuera, aplica al instante. |

### Consultorio fijo y reservado

| ID | Historia | Resultado observable |
|---|---|---|
| K1 | Como supervisor quiero decir el consultorio solo cuando lo sé. | Al cargar una fecha elijo «Cualquiera libre» (por defecto; el consultorio se asigna al agendar cada cita, como hoy) o un consultorio de esa sede. |
| K2 | Como doctor con consultorio fijo quiero atender siempre ahí. | En las horas de una fecha con consultorio fijo, a ese doctor solo se le ofrecen horas en ese consultorio. Si el consultorio está ocupado a una hora, esa hora no se ofrece. |
| K3 | Como doctor quiero que mi consultorio esté libre cuando llego. | En esas horas, a **ningún otro doctor** se le agenda en ese consultorio: ni por el agente, ni por recepción, ni con «Cambiar consultorio» o «Cambiar doctor». Una cita de otro doctor cuya limpieza se meta en las horas reservadas tampoco se ofrece. |
| K4 | Como supervisor quiero saber si el consultorio que elijo está libre. | El formulario dice de cada consultorio «Libre», «Libre N de M» (días) u «Ocupada», con el motivo. Si el fijo está ocupado un día al guardar, **ese día se guarda como «Cualquiera libre»** y se avisa cuáles fueron. |
| K5 | Como recepción quiero ver la reserva. | En Citas → Día → «Por consultorio», la columna del consultorio muestra una banda «Reservado · {doctor}» en esas horas. |
| K6 | Como clínica no quiero que un consultorio desactivado deje a un doctor sin horas. | Si el consultorio fijo de una fecha se desactiva, esa fecha se ofrece como «Cualquiera libre» y deja de reservar. |

### La pantalla «Disponibilidad»

| ID | Historia | Resultado observable |
|---|---|---|
| L1 | Como supervisor quiero llegar desde Citas. | Citas tiene un interruptor «Citas \| Disponibilidad». Lo ve quien puede editar horarios (propietario y supervisores). La cuenta de un doctor llega a la misma vista, fija en él, desde «Mi disponibilidad» (`/bookings/disponibilidad`). Recepción (operador) no la ve. |
| L2 | Como supervisor quiero ver tres meses de un doctor. | Elijo un doctor en el panel izquierdo y veo tres meses seguidos, con «Hoy» y mes anterior / siguiente. Solo aparecen los días de la semana que el negocio abre. Cada día es una franja vertical con el horario de atención. |
| L3 | Como supervisor quiero distinguir de un vistazo qué es qué. | En cada día se dibujan, con su leyenda: fecha con **consultorio fijo** (barra llena con el nombre corto del consultorio), fecha con **cualquiera libre** (barra con borde), **cada semana** (banda punteada), **no atiende** (rayado), **festivo** (marca en el número) y **en Pendientes** (borde punteado de aviso). El nombre accesible de cada día dice lo mismo en texto. |
| L4 | Como supervisor quiero saber a quién estoy viendo. | El panel lista los doctores con sus especialidades, los días de la semana que atienden siempre y «+N días» (fechas sueltas por venir). Del doctor elegido muestra «Días agregados», «No atiende» y «Cada semana». |
| L5 | Como supervisor quiero ver el horario permanente sin poder romperlo aquí. | «Cada semana» es de solo lectura y enlaza a donde se edita hoy (Ajustes → Doctores → el doctor; para la cuenta del doctor, su editor semanal). Sin horario: «No tiene horario semanal. Solo atiende los días agregados.» |
| L6 | Como supervisor quiero elegir días como en un calendario. | Un clic en un día abre el formulario de ese día. Arrastrar elige un rango. Mayús + clic elige desde el último día tocado. Con varios elegidos, un clic agrega o quita un día. Con el teclado: flechas para moverse, Enter o espacio para elegir, Escape para cerrar. |
| L7 | Como supervisor quiero saber cuándo lo ofrecerá el agente. | El formulario dice: «El agente ya puede ofrecer estos días.», o «El agente los ofrecerá cuando falten 120 días» (el número de Ajustes → Agenda) cuando alguno queda más lejos, o «El agente no ofrecerá esos días.» en «No atiende». |
| L8 | Como supervisor que se equivoca quiero deshacer. | Tras guardar o quitar algo que aplicó al instante, un aviso ofrece «Deshacer» durante 8 segundos. Lo que quedó en Pendientes se retira desde Pendientes. |
| L9 | Como supervisor quiero usarla en el teléfono y en modo oscuro. | En pantallas angostas: un mes por fila, el doctor en un selector, el formulario como hoja inferior y una barra «N días elegidos · Cancelar · Seguir». Todo usa los componentes y los tokens de la app, en tema claro y oscuro. |

### Repetición (series)

| ID | Historia | Resultado observable |
|---|---|---|
| E1 | Como supervisor quiero cargar «cada martes y jueves hasta el 31 de marzo». | «Repetir: Cada semana» pide los días de la semana, «Desde», «Hasta» y «Omitir festivos» (marcado). Crea una fecha suelta por cada día que cumple la regla. El formulario muestra la regla en una frase. |
| E2 | Como supervisor quiero saber qué días no entraron. | Los festivos omitidos y los días que chocan se listan con su motivo, igual que en F6. |
| E3 | Como supervisor quiero cambiar un día sin tocar los demás, o todos a la vez. | Al editar o quitar un día de una serie se elige **«Solo este día»** o **«Toda la serie»**. No hay «este y los siguientes». «Toda la serie» cambia los días que aún no llegan; los pasados quedan como estaban. |
| E4 | Como supervisor quiero lo mismo con un grupo de días sin repetición. | Varios días guardados juntos forman un grupo: al editar uno se elige «Solo este día» o «Los N días». |

### «No atiende» desde esta vista

| ID | Historia | Resultado observable |
|---|---|---|
| U1 | Como supervisor quiero marcar ausencias con las mismas herramientas. | «No atiende» admite todo el día o unas horas, uno o varios días, y repetición semanal. Cada día es una ausencia del doctor (la misma de la 075): se ve en Citas y nadie agenda encima. |
| U2 | Como supervisor no quiero ausencias duplicadas. | Un día que ya tiene una ausencia en esas horas se salta con «ya está como No atiende». |
| U3 | Como supervisor quiero quitarlas igual. | Al quitar una ausencia de una serie o de un grupo se elige «Solo este día» o «Toda la serie» / «Los N días». |
| U4 | Como clínica quiero un solo formulario de ausencias. | El editor semanal del doctor conserva la lista «No atiende» con «Quitar», y su formulario se reemplaza por «Agregar ausencia», que abre esta vista en «No atiende» con ese doctor. El diálogo «Bloquear» de Citas (cierres generales y consultorios fuera de servicio) no cambia. |

### Cambios que tocan citas

| ID | Historia | Resultado observable |
|---|---|---|
| Y1 | Como supervisor quiero que lo que no afecta a nadie aplique ya. | Agregar una fecha nunca afecta citas: aplica al instante. Quitar o recortar una fecha, o marcar «No atiende», aplica al instante si no deja citas fuera. Si lo hace la cuenta del doctor, supervisor y recepción de la sede lo ven en Pendientes («cambio aplicado»), como hoy. |
| Y2 | Como clínica no quiero dejar a un paciente sin atención. | Un cambio que deja citas fuera **no se aplica**: el formulario lo avisa antes («N citas quedan por fuera…») y, si se continúa, el cambio entero queda en Pendientes. Desde ese momento las horas que se sueltan dejan de ofrecerse, y la vista dibuja esos días «En Pendientes». |
| Y3 | Como supervisor quiero resolverlo como los cambios de horario. | La solicitud lista las citas afectadas; cada una se mueve, se pasa a otro doctor o se cancela (lo de la 075). «Aprobar» aplica el cambio entero; «Rechazar» o «Retirar» lo deja como estaba. |
| Y4 | Como supervisor no quiero quedar bloqueado por un cambio pendiente. | Un doctor puede tener varias solicitudes de fechas abiertas, siempre que no compartan ningún día. Un día con un cambio pendiente no admite otro: se salta con «tiene un cambio en Pendientes». La regla de la 075 (una sola solicitud de **horario semanal** o de ausencia de la 075 por doctor) no cambia. |
| Y5 | Como clínica no quiero que un cambio del horario semanal toque las citas de una fecha suelta. | Al cambiar el horario semanal, una cita que cae dentro de una fecha suelta **no** cuenta como afectada. |
| Y6 | Como supervisor no quiero crear el cruce por el otro lado. | Un horario semanal nuevo que se cruza con fechas sueltas por venir se rechaza y dice cuáles («Se cruza con fechas sueltas: 3 mar, 10 mar»). |
| Y7 | Como clínica quiero que dar de baja a un doctor cierre lo suyo. | Al desactivar a un doctor se retiran **todas** sus solicitudes abiertas, con sus pendientes. |

### Copiar

| ID | Historia | Resultado observable |
|---|---|---|
| X1 | Como supervisor quiero partir del horario de otro doctor. | En el editor semanal, «Copiar horario de…» lista a los demás doctores; al elegir uno, sus franjas llenan el editor (las de sedes que no puedo configurar se dejan fuera y se dice cuántas). Nada se guarda hasta «Guardar», que sigue el camino de siempre (aviso de citas afectadas y Pendientes). |
| X2 | Como supervisor quiero repetir un día en otros días. | En cada día del editor semanal, «Copiar a…» deja elegir otros días de la semana; sus franjas se reemplazan por las del día copiado. Tampoco se guarda hasta «Guardar». |
| X3 | Como supervisor quiero repetir una fecha suelta en otras fechas. | En la vista, «Copiar a otros días» de una fecha abre el formulario con sus horas y su consultorio y deja elegir los días. Se guardan como fechas nuevas, con las reglas de F3–F6 y K4. |

### Horizonte y reparto

| ID | Historia | Resultado observable |
|---|---|---|
| H1 | Como dueño quiero abrir la agenda hasta 120 días. | «Agenda abierta (días)» en Ajustes → Agenda admite de 1 a 120. Un valor mayor se guarda como 120. |
| H2 | Como paciente quiero que me ofrezcan al doctor que viene el mes que viene. | Cuando el reparto (sin día pedido) no encuentra horas en su ventana y sí las hay más adelante dentro del horizonte, entrega las de los **primeros días con agenda**, con las mismas reglas (`limit`, `perDay`, `days`). La respuesta dice desde qué día reparte y hasta qué día no hubo nada. |
| H3 | Como paciente quiero preguntar por un día lejano. | Con la agenda a 120 días, `date=` a 75 días responde `available` con las horas de ese día. Más allá del horizonte sigue respondiendo `beyond_horizon`. |
| H4 | Como paciente quiero quedarme con esa hora. | El agente reserva una hora ofrecida a 75 días y la cita queda con ese doctor, el tipo de cita y el consultorio. |
| H5 | Como clínica no quiero que abrir más días vuelva lenta la agenda. | Calcular 120 días con 5 doctores, 2 consultorios y 1.200 citas tarda menos de 500 ms en la prueba de rendimiento. |
| H6 | Como instancia sin doctores quiero lo mismo. | El tope de 120 y el salto del reparto valen también con la agenda clásica (sin «Agendar por doctor»). |

### Festivos

| ID | Historia | Resultado observable |
|---|---|---|
| G1 | Como dueño quiero cargar los festivos de mi negocio. | Ajustes → Agenda tiene «Festivos»: una lista de fechas con nombre (hasta 100), que se agregan y se quitan. No viene ninguna lista de país. |
| G2 | Como supervisor quiero que me avise. | En la vista, un festivo lleva su marca y su nombre. Al elegirlo, el formulario avisa «El 1 de enero es festivo (Año Nuevo). Confirma que la clínica abre.» y **deja guardar**. |
| G3 | Como supervisor no quiero cargar festivos sin querer. | Una serie con «Omitir festivos» marcado se los salta y los lista. |
| G4 | Como negocio no quiero que un festivo me cierre la agenda. | Un festivo no cierra nada por sí solo: un doctor con horario semanal ese día se sigue ofreciendo. Para cerrar se usa «Bloquear» o «No atiende», como hoy. |

## Reglas y garantías

- **RG1 · El CRM decide.** Las reglas de la 075 siguen enteras: una hora solo
  se ofrece con doctor, consultorio y tipo de cita; se vuelve a calcular al
  confirmar; el agente no manda doctor ni consultorio.
- **RG2 · La reserva es del motor.** La reserva de un consultorio no es una
  restricción de la base: se cumple porque toda cita nueva, movida o
  reasignada pasa por el motor dentro del turno de la agenda
  (`tomarTurnoDeAgenda`). Guardar una fecha con consultorio fijo también toma
  ese turno.
- **RG3 · Sin romper lo que hay.** Con la bandera `PROFESIONALES` apagada,
  las rutas y pantallas nuevas responden 404 y la agenda clásica funciona
  igual, salvo H1 y H6 (que son de toda instancia con `AGENDA`). Con la
  bandera encendida y sin ninguna fecha suelta, lo que se ofrece es
  exactamente lo de hoy.
- **RG4 · Multi-tenant.** Las tres tablas nuevas llevan `organization_id`
  NOT NULL y toda consulta pasa por `scoped()`.
- **RG5 · Permisos.** Carga fechas quien hoy puede editar el horario de ese
  doctor (`puedeEditarHorario`): quien configura la agenda en las sedes
  tocadas, o el propio doctor desde su cuenta. Los festivos los edita quien
  configura el negocio (`negocio.configurar` de organización).
- **RG6 · Sandbox.** Una cita `is_test` no ocupa consultorio ni cuenta como
  afectada, como hoy.
- **RG7 · Zona horaria.** Fechas y horas son de pared, en la zona de la
  agenda (`calendar_settings.timezone`).
- **RG8 · Contrato del cerebro.** `/api/bot/availability` solo gana dos
  llaves en `query` (`windowStart`, `emptyUntil`). Nada se quita ni se
  renombra.

- **Anti-objetivos** (fracaso aunque «funcione»):
  - **AO1** una cita de otro doctor en un consultorio reservado;
  - **AO2** un cambio del horario semanal que marca como afectada, o deja
    cancelar, una cita que está dentro de una fecha suelta;
  - **AO3** un doctor que solo tiene fechas sueltas invisible en Citas, o con
    su día entero sombreado;
  - **AO4** el agente diciendo «no hay horarios» cuando hay horas dentro del
    horizonte;
  - **AO5** una instancia sin la bandera que cambia algo más que H1 y H6;
  - **AO6** un festivo que cierra la agenda sin que nadie lo haya pedido;
  - **AO7** un guardado de varios días que aplica una parte sin decir cuál.

## Enfoques

| | Cómo | A favor | En contra |
|---|---|---|---|
| **A — Tabla de fechas que el motor lee junto al horario semanal (elegido)** | `franja_fecha` guarda una fila por día y franja. El motor trata una fecha como una franja más, con día exacto y consultorio opcional. La reserva es un mapa que el motor consulta al elegir consultorio. | El motor sigue puro y probado sin base. Una sola regla de «qué horas atiende». Las series son filas, no reglas que se evalúan al vuelo. | Toca los cuatro archivos del motor y la regla de «citas afectadas». |
| B — Horario semanal con vigencia (desde / hasta) | Cada franja semanal gana fechas de inicio y fin. | No hay tabla nueva. | Un doctor que viene «el 3 y el 17» necesita dos franjas de un día: es la tabla de fechas con otro nombre, y rompe el editor semanal. |
| C — Reservar el consultorio con un bloqueo | La reserva sería un bloqueo del consultorio. | La base ya impide el cruce. | El bloqueo cierra el consultorio para **todos**, también para el doctor que lo reservó. Habría que exceptuarlo en cada lectura. |

## Decidido por el dueño (29 de diciembre de 2026)

1. **Consultorio fijo = reservado para ese doctor.** En esas horas nadie más
   se agenda en ese consultorio. La reserva se dibuja en la vista Día por
   consultorio.
2. **Festivos: una lista de fechas por negocio**, que se carga en Ajustes →
   Agenda. Sirve solo para el aviso y para «Omitir festivos». No cierra la
   agenda. Sin tabla de país.
3. **Horizonte**: el tope de «Agenda abierta» sube a 120 días, y el reparto
   salta a los primeros días con agenda cuando los próximos están vacíos. Con
   su guarda de rendimiento.
4. Del feedback: las fechas **se suman** al horario semanal; el consultorio
   es opcional («Cualquier consultorio libre» por defecto); varios días a la
   vez; repetición semanal hasta una fecha; «No atiende» en la misma vista;
   copiar horarios.

## Supuestos (cada uno con su comprobación)

Salen del feedback y de la maqueta aprobada. Son corregibles; el criterio que
los comprueba está entre paréntesis.

1. Las fechas se suman al horario semanal y sus horas no pueden cruzarse con
   las semanales de ese día (F2, F3).
2. Una fecha fuera del horario del negocio, o en un día que no abre, se
   rechaza (F4).
3. Los días en conflicto se saltan y se listan con su motivo; se guarda si al
   menos un día sirve (F6).
4. Un consultorio fijo ocupado al guardar: ese día queda como «Cualquier
   consultorio libre», con aviso (K4).
5. Series: repetición semanal hasta una fecha; al editar o quitar solo hay
   «Solo este día» y «Toda la serie» (E1, E3).
6. «No atiende» desde esta vista, todo el día o por horas, uno o varios días,
   con repetición; se unifica solo con el formulario de ausencias del doctor,
   no con «Bloquear» (U1, U4).
7. Los cambios que tocan citas van a Pendientes como hoy; la regla de «una
   solicitud abierta» se amplía para las fechas (Y2–Y4).
8. El horario semanal se ve en esta vista y se edita donde se edita hoy (L5).
9. Cargan fechas quienes pueden editar el horario del doctor, y el propio
   doctor desde «Mi disponibilidad» con la regla de hoy (RG5, Y1).
10. La vista vive tras el interruptor «Citas | Disponibilidad»; la cuenta del
    doctor llega por `/bookings/disponibilidad` (L1).
11. Copiar: horario semanal de otro doctor, un día a otros días, una fecha a
    otras fechas (X1–X3).

## Decidido por Claude (corregibles)

- **Una fila por día y franja.** Una serie se guarda ya expandida: las
  fechas son filas, y la serie solo recuerda la regla. Así el motor no
  evalúa reglas y «Solo este día» es cambiar una fila.
- **La reserva incluye la limpieza del que llega antes.** Otro doctor no se
  ofrece en ese consultorio si su cita **más su limpieza** entra en las horas
  reservadas: el consultorio está listo cuando el doctor llega. La última cita
  del doctor que reservó sí puede terminar al final de sus horas; su limpieza
  la protege la ocupación de siempre.
- **«Cambiar consultorio» a mano no obliga al fijo.** La reserva impide meter
  a otro doctor en el consultorio reservado; no impide que un supervisor pase
  una cita del doctor que reservó a otro consultorio libre.
- **Mientras un cambio de fechas está en Pendientes**, la fecha que se quita
  o se cambia no se ofrece (ninguna de sus horas), y la que la reemplaza
  todavía no. La reserva del consultorio sigue hasta que se apruebe.
- **Un consultorio fijo ocupado después de guardar** (alguien bloquea el
  consultorio) no cambia la fecha: en las horas del bloqueo el doctor no se
  ofrece, como dice K2.
- **«Ocupada» al guardar (K4)** quiere decir, en las horas de la fecha: una
  cita de otro doctor en ese consultorio (con su limpieza), un bloqueo del
  consultorio, o la reserva de otro doctor.
- **Con «Cualquiera libre», el día se salta** solo si todos los consultorios
  de la sede están reservados para otros o fuera de servicio durante todas
  sus horas («no hay consultorio libre»).
- **Una fecha suelta atiende todo lo que el doctor hace.** No se puede
  limitar a ciertos tipos de cita (el horario semanal sí puede).
- **Límites**: 6 franjas por día; 320 días por guardado; 365 días hacia
  adelante; 100 festivos; motivo de ausencia hasta 200 caracteres. Horas en
  múltiplos de 5 minutos, como el editor semanal.
- **Las filas de serie no se borran.** Al quitar «toda la serie» se quitan
  sus días por venir; la fila de la regla queda, sin días.
- **Sin restricción de exclusión nueva.** El cruce entre fechas de un mismo
  doctor se valida en el servidor dentro del turno de la agenda; un índice
  único evita el duplicado por doble envío.
- **Deshacer** se arma en el navegador con la operación inversa: no hay
  papelera en el servidor.
- **El salto del reparto vive en la función pura `armarHuecos`**, que ya
  comparten la agenda clásica y la de doctores.
- **Nea no necesita cambios.** El reparto responde con la misma forma; solo
  empiezan más tarde las horas, y cada una ya trae su día en palabras («jueves
  11 de febrero»). Nea lee `query` con `.get(...)` y pasa por alto las llaves
  que no conoce (`app/tools.py`, `_cobertura`), y solo responde «sin
  disponibilidad» cuando la lista llega vacía (`propose_slots`), que ahora es
  solo cuando no hay nada en todo el horizonte. Por eso esta spec **no** lleva
  `nea.md`. Mejora opcional, fuera de esta spec: que Nea le diga al modelo
  «antes del {emptyUntil} no hay horas».

## Fuera de alcance

- Agendar desde la vista semanal y elegir consultorio al agendar: spec **080**.
- Tipos de cita por especialidad y preferencia entre doctores: spec **079**.
- «Este y los siguientes» al editar una serie.
- Repeticiones que no sean semanales (cada dos semanas, «el primer martes»).
- Limitar una fecha suelta a ciertos tipos de cita.
- Una lista de festivos de país, o festivos que cierran la agenda solos.
- Que el doctor le escriba a un agente para cargar su disponibilidad (sigue
  fuera, como en la 075).
- Tiempo de traslado entre sedes el mismo día.
- Correos o notificaciones al teléfono.

## Enmiendas a otras specs

- **075**: se levanta la exclusión «horas extra de un solo día (un sábado
  puntual)» de su «Fuera de alcance»: es F1. La regla «una solicitud abierta
  por doctor» pasa a ser «una de horario semanal o de ausencia; las de fechas,
  varias si no comparten día» (Y4). «Mi disponibilidad» (P3) abre la vista
  nueva, y el editor semanal del doctor pasa a
  `/bookings/disponibilidad/semana`. El formulario «No atiende» del editor
  semanal se reemplaza por un enlace (U4).
- **015**: `maxDaysAhead` pasa de 1–60 a 1–120; el reparto de
  `/api/bot/availability` gana `query.windowStart` y `query.emptyUntil`
  (compatibles hacia atrás). `contracts/agenda.md`, `data-model.md` y
  `docs/openapi.json` se actualizan.

**Enmendado por la [081](../081-ajustes-piloto-oral10-2/spec.md#enmiendas-a-otras-specs)**: L5, U4, X1 y X2.

## Para el constructor

Todo lo necesario está en [plan.md](plan.md) (arquitectura, firmas y trampas),
[data-model.md](data-model.md) (esquema y migración 0049),
[contracts/disponibilidad-por-fecha.md](contracts/disponibilidad-por-fecha.md)
(API), [e2e.md](e2e.md) (guiones) y [tasks.md](tasks.md) (tareas pareadas
T/Q/O). La maqueta aprobada está descrita en palabras en
[plan § 9](plan.md#9-pantallas); es la referencia de qué se ve y cómo se
comporta, **no** código para copiar: sus nombres de doctores, consultorios,
horarios y festivos no son datos.

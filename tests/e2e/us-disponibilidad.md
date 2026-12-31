# E2E — Disponibilidad por fecha (078)

Guion de comportamiento observable de las fechas sueltas de un doctor, el
consultorio reservado, las repeticiones, los festivos y la vista
«Disponibilidad» de Citas. Son **tres guiones**; aquí se cuenta qué historia
recorre cada sección. Cada fila —su etiqueta, cómo se hace y qué se espera— está
en [e2e.md](../../specs/078-disponibilidad-por-fecha/e2e.md); este documento no
repite esas tablas.

La preparación —el archivo de entorno con secretos nuevos, la base
`vocero_075_e2e`, una base nueva para cada guion, reiniciar la app antes de cada
uno— es la de [us-profesionales.md](us-profesionales.md#preparación-común). Cada
guion se corre **dos veces seguidas** sobre la misma base y las dos salen verdes.
Con `SECCIONES=a,b` corre solo esas secciones.

Personajes: «Dra. Fechas», sin horario semanal, que hace «Periodoncia 078»;
«Dra. Ruiz», con horario semanal; dos consultorios en Poblado. Los días de prueba
caen a 70 días o más, donde ningún otro guion agenda.

## 1. La API — `scripts/e2e-disponibilidad.mjs`

App con `AGENDA=on` y `PROFESIONALES=on`.

| Sección | Historia |
|---|---|
| `festivos` | El propietario guarda la lista de festivos; un supervisor no puede; una fecha repetida se rechaza. Un festivo no quita horas al horario semanal. |
| `fechas` | Se cargan días sueltos y sus horas se ofrecen. Los que no sirven se omiten con su motivo y los demás se guardan. Se cambia y se quita un día. |
| `sala` | Una fecha con consultorio fijo manda ahí sus citas y se lo niega a los demás, también cuando la reserva y la cita llegan a la vez. |
| `series` | «Cada martes y jueves» crea una fila por día y salta los festivos. «Solo este día» y «Toda la serie» tocan lo que dicen. |
| `ausencias` | «No atiende» todo el día, por horas y cada semana. |
| `pendientes` | Quitar un día con una cita no cambia nada hasta que se resuelve; se aprueba, se rechaza y convive con el horario semanal. |
| `recursos` | Citas y el interruptor «Agendar por doctor» cuentan las fechas sueltas. |
| `cerebro` | El agente encuentra y reserva una hora lejana; el reparto salta al primer día con agenda. |
| `permisos` | Operador, supervisor de otra sede y cuenta del doctor: cada uno lee y carga solo lo suyo. |

## 2. Las pantallas — `scripts/e2e-disponibilidad-pantallas.mjs`

La misma app, reiniciada entre una corrida y otra.

| Sección | Historia |
|---|---|
| `vista` | Desde Citas, el interruptor lleva a los tres meses; cada tipo de día tiene su dibujo; el panel dice qué tiene cada doctor y «Editar horario semanal» abre la hoja «Horario de la semana» (081). El operador no entra. |
| `seleccion` | Elegir con clic, arrastre, mayús + clic y teclado; hoy no se puede y dice por qué. |
| `formulario` | Guardar un día y varios, ver los omitidos, el consultorio ocupado, el aviso de festivo, «Deshacer» y el día que queda En Pendientes. |
| `series` | La frase de la repetición y la pregunta «Solo este día» / «Toda la serie» / «Los N días». |
| `noatiende` | Una ausencia se dibuja rayada; el editor semanal ya no lista ausencias; «Bloquear horario» de Citas sigue igual. |
| `copiar` | El horario de otro doctor, un día en otros y una fecha en otras. |
| `dia` | En la vista Día, la reserva del consultorio y las horas de la fecha sin sombrear. |
| `ajustes` | Agregar y quitar un festivo; «Agenda abierta» admite 120. |
| `cuenta` | «Mi disponibilidad» muestra solo lo del doctor y «Editar horario semanal» abre su semana en la hoja, sin cambiar de página (081). |
| `movil` | En 390 px: selector de doctor y hoja inferior; en tema oscuro, los colores de la app. |

## 3. Con la bandera apagada — `scripts/e2e-disponibilidad-sin-bandera.mjs`

App con `AGENDA=on` y `PROFESIONALES=off`. Las rutas y las páginas nuevas
responden 404; la agenda clásica admite 120 días y su reparto salta al primer día
con agenda.

# Agenda por doctor (consultorios, tipos de cita y horarios)

Esta guía es para quien deja lista la agenda de una clínica —o de cualquier
negocio que atiende con varias personas y varios lugares— y para quien la
opera después. No hace falta haber estado en el proyecto: aquí está todo, en el
orden en que se hace.

**Qué cambia.** Sin esto, la agenda de Vocero es **una sola agenda**: se ofrecen
horas libres del negocio y se agenda una cita por hora. Con la agenda por
doctor, cada hora que se ofrece ya tiene **quién atiende** (un doctor que hace
ese tipo de cita y trabaja a esa hora), **dónde** (un consultorio libre de esa
sede, con lo que el tratamiento exige) y **qué** (el tipo de cita, que fija la
duración). Una hora que no cumple las tres cosas no se ofrece, ni al agente ni
a recepción ni al propietario.

**Cómo se enciende.** Son dos pasos distintos:

1. **La bandera de despliegue** `PROFESIONALES=on` (además de `AGENDA=on`).
   La pone quien instala Vocero, en las variables del servidor. Sin ella, las
   pantallas de esta guía no existen y la agenda funciona exactamente como
   antes. Sirve para que una instancia que no la necesita no vea nada nuevo.
2. **El interruptor «Agendar por doctor»** de Ajustes → Agenda, que cada negocio
   enciende cuando ya cargó lo necesario (ver [Qué exige el
   interruptor](#qué-exige-el-interruptor)). Mientras esté apagado, las citas se
   agendan como siempre; puedes cargar y revisar todo con calma antes de
   encenderlo.

> **Las palabras.** Por defecto la agenda dice «Profesional», «Sala» y
> «Servicio». Esta guía usa las de una clínica —«Doctor», «Consultorio» y «Tipo
> de cita»—. Para verlas igual: Ajustes → Agenda, tarjeta «Palabras» (al final de
> la pantalla), botón «Clínica» y «Guardar». También puedes escribir las tuyas
> («Estilista», «Cabina», «Servicio»…): el menú y las pantallas las usan al
> momento.

## Qué es cada cosa

- **Sede**: cada local del negocio. Tiene nombre, **dirección** y **enlace de
  Google Maps**; la dirección es la que llega al paciente en el recordatorio
  cuando la cita no trae otra ubicación.
- **Doctor**: quien atiende. Tiene nombre, una o varias **especialidades**, un
  lugar en el **orden** general (el menor se ofrece primero) y, si quiere entrar
  al CRM, una **cuenta**. Puede existir sin cuenta: su horario lo lleva un
  supervisor.
- **Especialidad**: lo que un doctor sabe hacer (Endodoncia, Diseño de sonrisa…).
  Cada una agrupa sus tipos de cita (ver [Especialidades y tipos de
  cita](#especialidades-y-tipos-de-cita)). Se crean en Ajustes → Tipos de cita o
  desde el formulario del doctor.
- **Consultorio**: dónde se atiende. Pertenece a una sede, puede tener
  **equipamiento** (etiquetas como «Rayos X panorámico») y una **limpieza**
  propia entre cita y cita.
- **Tipo de cita**: lo que se agenda. Tiene nombre, **duración**, la
  **especialidad** que exige («Cualquiera» si no exige ninguna), el
  **equipamiento** que exige del consultorio, si **el agente puede agendarlo** y
  si es **el que se agenda cuando no está claro** (la valoración). Exactamente
  uno es el de por defecto. Además puede tener precio, sesiones y consultorios
  propios (ver [Detalles del tipo de cita](#detalles-del-tipo-de-cita)).
- **Horario** de un doctor: sus franjas por día de la semana y sede (un día
  admite varias, p. ej. 08:00–12:00 y 14:00–18:00), y sus **ausencias** («No
  atiende»: un día u horas concretas).
- **Fecha suelta**: un día concreto en que un doctor atiende, aparte de su
  horario de cada semana (ver [Fechas sueltas, consultorio reservado y
  festivos](#fechas-sueltas-consultorio-reservado-y-festivos)).
- **Solicitud de cambio**: cuando un cambio de horario deja citas sin horario,
  no se aplica solo: queda pendiente de que un supervisor decida qué hacer con
  cada cita.
- **Pendientes**: lo que el personal tiene por resolver (avisos al paciente que
  faltan, solicitudes, citas sin doctor). Se ven en el botón «Pendientes» de
  Citas.

## En qué orden se carga

Hazlo en este orden: cada paso usa lo del anterior. Todo está en **Ajustes**, a
la izquierda.

1. **Sedes** (Ajustes → Sedes). Por cada sede, «Editar» y llena **Dirección** y
   **Enlace de Google Maps** («Pega el enlace de Compartir de Google Maps»). Solo
   el propietario edita las sedes.
2. **Consultorios** (Ajustes → Consultorios). «Agregar consultorio»: la **Sede**,
   el **Nombre**, el **Orden**, el **Equipamiento** si el consultorio tiene algo
   que un tipo de cita pueda exigir (escribe la etiqueta y «Agregar») y la
   **Limpieza**: «Usar el valor de la agenda» o «Propio» con sus minutos.
3. **Doctores** (Ajustes → Doctores). «Agregar doctor»: **Nombre**, las
   **Especialidades** (si falta una, escríbela en «Otra especialidad» y
   «Agregar»; también se crean en Tipos de cita), el **Orden** y la **Cuenta de
   acceso** si ya tiene cuenta en Equipo (ver [La cuenta del
   doctor](#la-cuenta-del-doctor)).
4. **Tipos de cita** (Ajustes → Tipos de cita). «Agregar tipo de cita»: **Nombre**,
   **Duración en minutos**, **Especialidad**, **Equipamiento**, «El agente puede
   agendarlo» y, en uno solo, «Es el que se agenda cuando no está claro» (es el
   que se usa cuando alguien pide «una cita» sin decir cuál; para cambiarlo, se
   marca otro). Si ningún doctor activo tiene la especialidad que
   exige un tipo, la pantalla avisa «Nadie activo tiene esta especialidad: no se
   ofrecerá.»
5. **Horario de cada doctor** (Citas → **«Disponibilidad»**; en Ajustes →
   Doctores, el enlace «Disponibilidad» de cada fila lleva directo a ese doctor).
   En «Cada semana», el botón «Editar horario semanal» abre al lado la hoja
   «Horario de la semana»: ahí carga sus franjas por día, con su sede. Los días
   que cambian de una semana a otra y las ausencias («No atiende») se cargan en
   esa misma pantalla, con «Agregar». Un doctor puede no tener horario semanal y
   atender solo los días que le cargues. Cerrar la hoja con cambios sin guardar
   pregunta antes de perderlos. Si una franja queda fuera del horario de atención
   del negocio,
   la pantalla avisa «Hay horas fuera del horario de atención: no se ofrecerán.»
   Un cambio que no afecta ninguna cita se aplica al instante («Horario
   guardado.»). Para no repetir trabajo, «Copiar horario de…» trae el de otro
   doctor y «Copiar a…» repite un día en otros; nada queda guardado hasta
   «Guardar». A un doctor inactivo también se le puede preparar el horario desde
   su fila: la pantalla avisa que no se ofrece hasta que lo actives.
6. **Plantillas de aviso** (Ajustes → Agenda → «Recordatorios y avisos»). Para
   avisar al paciente de un cambio hace falta una plantilla aprobada por Meta en
   cada caso: **Cancelación**, **Reprogramación** y, nueva, **Misma hora, otro
   doctor** (el aviso de que su cita sigue a la misma hora pero con otro doctor).
   La variable `profesional` de ese bloque llena el nombre del doctor. Sin
   plantilla elegida, ese aviso no se ofrece por WhatsApp y recepción avisa por el
   chat.
7. **El interruptor** (Ajustes → Agenda → «Agendar por doctor»).

## Qué exige el interruptor

El interruptor solo se enciende si hay lo mínimo para ofrecer una hora. Si falta
algo, queda apagado y la pantalla dice «Para encenderlo falta:» con esta lista
(las frases salen de `requisitosDelModo`, en `src/server/agenda/profesionales/modo.ts`):

| Si ves… | Qué hacer |
|---|---|
| «Falta un profesional activo con horario.» | Crea un doctor y cárgale al menos una franja o una fecha por venir (paso 3 y 5). Un doctor desactivado no cuenta. |
| «Falta una sala activa.» | Crea un consultorio (paso 2). Uno desactivado no cuenta. |
| «Falta marcar el servicio que se agenda por defecto.» | Crea un tipo de cita y marca «Es el que se agenda cuando no está claro» (paso 4). Uno desactivado no cuenta. |
| «La base de datos no tiene las restricciones de la agenda por profesional. Revisa el arranque de la app.» | La base no pudo instalar la protección que impide dos citas a la vez del mismo doctor o consultorio. No es algo que se arregle en pantalla: ve a [Si la base no tiene `btree_gist`](#si-la-base-no-tiene-btree_gist). |

Las frases son las literales del servidor: no cambian con las palabras del
negocio.

Una vez encendido, hay una decisión más, **«Cuando varios pueden atender»**:

- **Seguir el orden de la lista**
- **Quien tenga menos citas ese día**
- **Repartir al azar**
- **Repartir por porcentaje**

Qué hace cada una está en [A quién se ofrece
primero](#a-quién-se-ofrece-primero). A cada hora se ofrece **un solo doctor**.

Encendido, en Ajustes → Agenda dos campos cambian de nombre: la duración de la
cita pasa a llamarse **«Cada cuánto empieza una cita»** (la duración sale de cada
tipo de cita; puede ser de 5 minutos en adelante) y el respiro entre citas, **«Limpieza
tras cada cita»**, que cada consultorio puede tener propia.

## Especialidades y tipos de cita

Ajustes → Tipos de cita muestra un grupo por especialidad con sus tipos de cita
y, debajo del nombre, quién los atiende. Ahí mismo se crean, se renombran y se
borran las especialidades; una que tiene tipos de cita o doctores no se puede
borrar hasta moverlos.

**Cómo se enlazan.** El tipo de cita tiene una especialidad y el doctor tiene las
suyas. Un doctor atiende **todos** los tipos de cita de sus especialidades: al
marcarle «Diseño de sonrisa» queda habilitado para todo lo de ese grupo, también
para lo que agregues después.

**Desmarcar un tipo.** Si un doctor tiene la especialidad pero no hace algo de
ella, ábrelo en Ajustes → Doctores → «Editar» y quítale la marca a ese tipo de
cita. Desde ese momento no se le ofrece a nadie para eso, ni el agente ni
recepción lo pueden agendar con ese doctor, y el tipo deja de salir en su
horario. Las citas que ya tenía no se tocan.

**«Sin especialidad».** Un tipo de cita sin especialidad lo puede atender
cualquier doctor activo. Es lo correcto para una valoración o una limpieza que
hacen todos; para lo demás, asígnale una especialidad: por eso ese grupo va al
final y con un aviso.

Si un tipo de cita se queda sin nadie que lo atienda, su fila lo dice («Nadie
activo tiene esta especialidad» o «Nadie activo lo atiende») y no se ofrece.

## Detalles del tipo de cita

Todo esto es opcional y se edita en Ajustes → Tipos de cita → «Editar»:

- **Precio** y **Sesiones**. Los ve el equipo en la lista y al agendar («Precio:
  … · 2 sesiones»). El agente **no** los recibe ni los dice, y agendar crea una
  sola cita, no una por sesión.
- **Dónde se hace**. «Cualquier consultorio» o «Solo en algunos…», y marcas
  cuáles. Se suma al **Equipamiento**: el consultorio tiene que estar en la lista
  **y** tener lo que el tipo exige. Con los de la lista ocupados, esa hora no se
  ofrece aunque haya otro libre.
- **Ocultar al agente**. El agente no sabe que ese tipo de cita existe: no lo
  nombra, no ofrece horas y no lo puede agendar. Recepción lo sigue viendo y
  agendando. Es distinto de apagar «El agente puede agendarlo»: en ese caso el
  agente lo conoce y pasa la conversación al equipo. El que se agenda por
  defecto no se puede ocultar.
- **Duplicar**. Abre uno nuevo con todo copiado, incluidos los doctores que no
  hacen el original. Sirve para variantes («en resina», «en porcelana») con otra
  duración u otro precio.

## A quién se ofrece primero

Cuando varios doctores pueden atender a la misma hora, el CRM decide en este
orden:

1. **El doctor que se pidió**, si lo atiende.
2. **El doctor anterior** de esa persona: quien la atendió la última vez (el
   «Doctor habitual» de su panel) o, si todavía no hay registro, el de su última
   cita que no se canceló. Si ese doctor no hace el tipo de cita, no cuenta.
3. **La regla** de Ajustes → Agenda → «Cuando varios pueden atender»:
   - **Seguir el orden de la lista**: el que va primero.
   - **Quien tenga menos citas ese día**: si empatan, el que va primero.
   - **Repartir al azar**: a cada persona le toca un doctor, todos con la misma
     probabilidad.
   - **Repartir por porcentaje**: igual, pero según el peso que le des a cada
     uno.

**El orden es por especialidad.** Está en Ajustes → Doctores, en «A quién se
ofrece primero»: cada especialidad con varios doctores tiene su lista; muévelos
con las flechas y «Guardar orden». El «Orden» del formulario del doctor es el
general: vale para los tipos de cita sin especialidad y para la lista de
doctores.

**Los pesos** aparecen en esa misma lista con «Repartir por porcentaje». No
tienen que sumar 100: 70 y 30 es lo mismo que 7 y 3, y al lado se ve cuánto es.
Un doctor con peso 0 solo se ofrece cuando nadie más puede. Al menos uno debe
tener más de 0.

**El reparto es por persona, no por cita.** A la misma persona le toca siempre el
mismo doctor en esa especialidad, por más veces que pregunte: no le cambia de un
mensaje a otro. Si ese doctor no está libre a una hora, a esa hora se ofrece el
siguiente. Los porcentajes se cumplen mirando muchas personas; con diez puede
salir disparejo.

Al agendar desde el chat, debajo de las horas se lee por qué se ofrece ese
doctor («Se ofrece a Dr. Gómez porque le tocó en el reparto.»).

## Cómo se agenda con el modo encendido

**El agente.** Recibe del CRM la lista de doctores y de tipos de cita, y para
agendar pide las horas **del tipo de cita** que el paciente quiere (y, si el
paciente lo pidió, de un doctor en concreto). Solo puede reservar una hora que
el CRM le ofreció; la hora lleva ya su doctor y su consultorio. Si el paciente
pide algo vago, usa el tipo de cita de por defecto. Si dos pacientes eligen la
misma hora a la vez, uno la obtiene y el otro recibe horas nuevas: nunca se
confirma una cita que no se creó.

**Una persona del equipo.** En el chat, «Agendar cita»: elige el **Tipo de
cita**, el **Doctor** (solo salen los que hacen ese tipo; por defecto «El que
toque»: lo decide la regla), la
**Sede** («Automática (la del chat)» o una concreta) y una hora. Cada hora dice
«con Dra. Ruiz» y, si hay varias sedes, también la sede. «Ver con cualquiera»
deja de ofrecer primero al doctor habitual del paciente.

**Citas que ya estaban.** Las citas agendadas antes de encender el modo **no se
tocan**: siguen siendo válidas, se leen, se mueven y se cancelan como siempre, y
no retienen a ningún doctor ni consultorio. Aparecen en Pendientes como «N citas
sin doctor», con el botón «Ver», por si quieres pasarlas a un doctor. Al
mover una de ellas ya con el modo encendido, la cita toma doctor y consultorio.

**Mover y cambiar.** En el panel de una cita agendada, «Reprogramar» abre
«Mover a» con las horas **del mismo doctor** y, con «Ver con cualquier doctor»,
las de los demás.
«Cambiar» junto al doctor o al consultorio los pasa a otro que esté libre a esa
misma hora; si nadie más puede, dice «Nadie más puede atender a esa hora. Mueve
la cita.»

**Doctor habitual.** El CRM recuerda quién atendió a cada paciente la última
vez (al marcar «Asistió») y le ofrece primero las horas de ese doctor. Se ve y se
corrige en el panel del contacto, en el campo «Doctor habitual». Si está vacío,
vale el doctor de su última cita no cancelada.

**Limpieza del consultorio.** Después de cada cita el consultorio queda ocupado
unos minutos más (la limpieza). Esos minutos **no** los espera el doctor: el
doctor puede empezar otra cita justo al terminar, pero **el mismo consultorio**
no. La limpieza de un consultorio es la suya, o la general de Ajustes → Agenda si
dejó «Usar el valor de la agenda».

**Bloquear un consultorio.** «Bloquear horario» ahora pregunta «Aplica a»: «Toda
la agenda» (solo el propietario) o un consultorio concreto, para un
mantenimiento.

## Agendar desde la semana

Con el interruptor encendido, la vista **Semana** de Citas muestra de cada cita la
persona, el tipo, el doctor y el consultorio, y deja agendar ahí mismo, también a
alguien que nunca ha escrito.

**Mirar a uno solo.** A la izquierda hay una lista de doctores y consultorios. Al
tocar uno, sus citas quedan al frente, las demás se apartan a una tira angosta al
borde de cada día y aparecen sus **horas libres**. «Ver todo» o la tecla Esc
vuelven a la semana completa. En el teléfono la lista es un selector, «Ver la
semana de».

**Agendar.** Se toca una hora libre (o cualquier espacio vacío) y se abre «Agendar
cita» con ese día, esa hora y ese doctor o consultorio puestos. Falta la persona:
se busca por nombre o teléfono y, si no está, se crea ahí con su nombre y su
teléfono. El panel dice cuándo termina, a quién se sugiere y por qué, y un doctor o
un consultorio que no se puede usar a esa hora sale igual, apagado y **con el
motivo**. Una franja libre es «atiende y no tiene nada»: si el tipo de cita es más
largo que la franja, el panel lo dice. La cita queda en el consultorio que se ve
elegido.

**Buscar hueco.** Se elige el tipo de cita y salen las próximas ocho horas libres
de la semana (en la mañana, en la tarde o todo el día); si no queda ninguna, se
busca en la semana siguiente. Con un doctor o un consultorio elegido, solo busca
en ese.

**Mensajes.** Agendar no le envía nada a la persona, y el panel lo recuerda. Si ya
tiene un chat, la cita queda unida a él, aunque lo lleve otro, y los recordatorios
y avisos salen como siempre. Si no lo tiene, no le llega nada: el panel lo dice
para que le avises tú. Cuando esa persona escriba, o le abras un chat con una
plantilla desde Contactos, sus citas por venir se unen al chat y desde ahí recibe
los recordatorios que todavía no hayan vencido.

**Qué usa por dentro.** `GET /api/agenda/ocupacion` (en qué horas atiende cada
quien y qué está ocupado, sin datos de nadie) y `GET /api/agenda/opciones-de-hora`
(quién y dónde puede a una hora, con el motivo cuando no). Son de la pantalla: el
agente no las usa ni recibe nada nuevo. El diseño y el contrato están en
[`specs/080-agendar-desde-la-semana`](../specs/080-agendar-desde-la-semana/spec.md).

## Fechas sueltas, consultorio reservado y festivos

**Dónde.** Citas → «Disponibilidad» (el doctor la abre en «Mi disponibilidad»).
Se elige un doctor y se ven tres meses, solo con los días que el negocio abre.
Cada tipo de día tiene su dibujo, explicado en la leyenda: con consultorio fijo,
con cualquiera libre, cada semana, «No atiende», festivo y «En Pendientes».

**Cargar días.** Un clic abre el formulario de ese día. Para varios, arrastra,
usa mayús + clic o, en el teléfono, «Elegir varios»; luego «Seguir». Se ponen las
horas, la sede y el consultorio. «Repetir: Cada semana» crea los días que cumplen
la regla («cada martes y jueves, hasta el 31 de marzo»).

- Las horas de una fecha **se suman** al horario de cada semana de ese doctor.
- Se pueden cargar días **desde mañana y hasta dentro de un año**. Hoy no.
- Un día que no sirve **se omite y se dice por qué**; los demás se guardan. No
  sirve un día que el negocio no abre, unas horas fuera del horario de atención o
  que se cruzan con otras del mismo doctor.
- Después de guardar hay unos segundos para «Deshacer».
- El agente no los ofrece todos de inmediato: solo hasta donde llega «Agenda
  abierta (días)» de Ajustes → Agenda, que admite hasta 120. El formulario lo
  avisa: «El agente los ofrecerá cuando falten 14 días.»

**Consultorio reservado.** «Cualquiera libre» asigna el consultorio al agendar
cada cita. Si eliges uno, **queda reservado para ese doctor en esas horas**: sus
citas van ahí y a los demás no se les ofrece. En Citas → Día → «Por consultorio»
se ve como «Reservado · Dra. Ruiz». Si ese día el consultorio ya está ocupado, la
pantalla lo dice y ese día se guarda con cualquiera libre.

**Cambiar, quitar o copiar.** Un clic en un día cargado lo abre para editarlo.
Si salió de una repetición, se elige «Solo este día» o «Toda la serie»; si se
guardó junto con otros, «Solo este día» o «Los N días». Los días que ya pasaron no
cambian. «Copiar a otros días» crea días nuevos con las mismas horas y el mismo
consultorio.

**«No atiende».** Es el otro lado del mismo formulario: todo el día o unas horas,
un día, varios o cada semana. El agente no ofrece esas horas.

**Si hay citas.** Quitar o cambiar un día que deja citas por fuera avisa antes
(«1 cita queda por fuera»). Al continuar, el día queda «En Pendientes»: **nada
cambia todavía**, sus horas dejan de ofrecerse y ese día no admite otro cambio
hasta que se resuelva en Citas → Pendientes, igual que un cambio de horario (ver
abajo). Los demás días del doctor se pueden seguir cambiando.

**Festivos.** Ajustes → Agenda → «Festivos»: fecha y nombre (solo el propietario).
**No cierran la agenda**: al cargar un día festivo la pantalla avisa, y «Repetir»
los omite salvo que desmarques «Omitir festivos». El horario de cada semana sigue
igual; si un doctor no viene ese día, cárgale «No atiende».

## Cuando un doctor pide cambiar su horario

Un doctor con cuenta ve su horario en **«Mi disponibilidad»** y lo edita ahí
mismo (las franjas, en la hoja «Horario de la semana»; las ausencias, con «No
atiende»). Qué pasa al guardar:

- Si el cambio **no deja ninguna cita sin horario**, se aplica al instante:
  «Horario guardado.» (o «Ausencia guardada.»).
- Si **deja citas fuera**, la pantalla las lista —«2 citas quedan fuera del nuevo
  horario»— y el botón dice «Enviar al supervisor». Al enviarlo, el horario **no
  cambia todavía**: «Se envió al supervisor: el cambio se aplica cuando resuelva
  las citas.» La pantalla del doctor muestra «Cambio pendiente del supervisor» y
  puede «Retirar solicitud» mientras no se resuelva («Retirar anula esta
  solicitud: el horario sigue como está.»).

Un supervisor (o el propietario) que edita el horario de un doctor y deja citas
fuera pasa por lo mismo: el botón dice «Continuar» y el cambio queda en
Pendientes hasta que resuelva cada cita.

**Cómo se resuelve una solicitud.** Citas → «Pendientes», la fila de la solicitud
(«Dra. Ruiz pide: …», con «2 citas afectadas») → «Resolver». Se abre una tarjeta
por cada cita afectada, y para cada una se elige **qué hacer**:

- «Mover» (a otra hora libre, con el mismo doctor u otro que la ofrezca);
- «Pasar a otro doctor a la misma hora» (se apaga si nadie más puede atenderla a
  esa hora: «nadie puede»);
- «Cancelar».

Y **cómo se avisa** al paciente: «WhatsApp, lo envía el CRM» o «Recepción habla
con el cliente». Cada tarjeta tiene su botón «Aplicar»; al terminar, queda
«Resuelta». Mientras falte alguna, el botón general dice «Faltan 2 citas» y está
apagado; cuando están todas, **«Aprobar cambio»** aplica el horario nuevo y cierra
la solicitud («Cambio aprobado.»). Si en cambio no se quiere el cambio:
**«Rechazar solicitud»** deja el horario como estaba («Solicitud rechazada: el
horario queda como estaba.»); las citas que ya se movieron no se deshacen.

Si mientras tanto se añadió otra cita que también quedaría fuera, «Aprobar
cambio» lo dice («Mientras tanto se añadió una cita que también hay que
resolver. Falta 1 cita.») y no aplica nada. Y si otra persona ya resolvió la
solicitud, la pantalla lo dice («Otra persona ya resolvió esta solicitud.») y se
cierra.

**Quién resuelve.** El propietario resuelve cualquiera. Un supervisor resuelve la
solicitud cuando **todas** sus citas afectadas son de sus sedes; si alguna es de
otra sede, la ve pero sin botones y con la nota «Lo resuelve quien supervisa la
sede.»

## Pendientes y avisos al paciente

El botón «Pendientes» de Citas (y el número junto a «Citas» en el menú) cuenta lo
que el personal tiene por resolver. Tres clases de fila:

- **Avisar al paciente.** Nace cuando se cambia de doctor, se mueve o se cancela
  una cita **sin avisar por WhatsApp** (porque se eligió «Recepción habla con el
  cliente», o porque el envío falló). Botones: «Enviar aviso por WhatsApp» (solo si
  se puede), «Abrir chat» y «Ya le avisé».
- **Solicitud de cambio**: se resuelve con «Resolver» (arriba).
- **Cambio aplicado**: un cambio de horario que se aplicó solo; se cierra con
  «Entendido».

Además, arriba, filas fijas si hace falta: «N citas sin doctor» y «N citas de
doctores que ya no atienden» (con «Ver», que lleva a la Lista filtrada).

**El aviso sale una sola vez.** Cada cambio tiene **un único intento** de aviso
por WhatsApp, aunque alguien pulse dos veces o dos personas a la vez. Si Meta lo
rechaza, la fila lo dice («No se envió el aviso: …»), el botón «Enviar aviso por
WhatsApp» **no vuelve a ofrecerse** («Ya hubo un intento de aviso para este
cambio, y no se repite») y hay que **avisarle al paciente por el chat**: «Abrir
chat» y, al terminar, «Ya le avisé». Un pendiente que otra persona ya resolvió
se quita de la lista: «Ese pendiente ya estaba resuelto.»

**Avisos automáticos.** En Ajustes → Agenda → «Recordatorios y avisos», el
interruptor «Enviar los avisos de cambio sin preguntar» deja marcada de entrada
la opción «WhatsApp, lo envía el CRM» al mover, cancelar o cambiar de doctor. Si
el envío falla, queda en Pendientes.

## La cuenta del doctor

El doctor entra al CRM con una **cuenta del equipo con el rol «Doctor»** (el rol
«Profesional» de Ajustes → Equipo, con la palabra del negocio):

1. Ajustes → Equipo: crea la persona con el rol «Doctor» (no lleva sedes: las
   suyas salen de su horario).
2. Ajustes → Doctores → «Editar» el doctor → **Cuenta de acceso**: elige esa
   cuenta. Solo el propietario vincula cuentas. Una cuenta se vincula a un solo
   doctor.

**Qué ve y qué hace.** Su menú tiene solo **Mis citas** y **Mi disponibilidad**,
y su inicial arriba, «Tu cuenta», con «Cambiar contraseña». En **Mis citas** ve
las citas **suyas** de hoy y de los siete días siguientes, con el paciente y el
tipo de cita, y puede marcar «Asistió» o «No asistió». En **Mi disponibilidad**
carga sus días sueltos y sus ausencias y, con «Editar horario semanal», abre la
hoja de su horario (ver arriba cómo se aprueba). Lo que cambia él solo queda anotado en
Pendientes para que el supervisor lo sepa.

**Qué no ve ni hace.** No ve Ajustes, ni la bandeja, ni los chats, ni los
contactos, ni Pendientes, ni las citas de otros doctores. No ve teléfonos ni
conversaciones de los pacientes. No mueve ni cancela citas. No entra al turno de
atención ni recibe chats. Si su cuenta aún no está vinculada a un doctor, **Mis
citas** dice «Tu cuenta aún no está vinculada. Pídeselo a quien administra la
agenda.»

## Quién puede qué (con la bandera encendida)

- **Propietario**: todo, en todas las sedes. Agenda desde la semana en cualquiera.
- **Supervisor**: configura consultorios y horarios, y opera las citas de **sus
  sedes** (mover, cancelar, cambiar doctor o consultorio) **sin necesidad de
  llevar el chat** del paciente. Con la bandera apagada, en cambio, un supervisor
  opera una cita solo si lleva la conversación de ese paciente, como siempre.
  Agenda desde la semana en sus sedes, y marca «Realizada» o «No asistió» en las
  citas **sin chat** de esas sedes (en las citas con chat, lo marca quien lleva el
  chat o el doctor).
- **Operador** (recepción): **ve** todas las citas de sus sedes con el nombre de la
  persona; ver una cita no le abre el contacto ni el chat. **Agenda** desde la
  semana en sus sedes, a las personas que ya podía ver. **Mueve o cancela** las
  citas de los chats que lleva y las citas sin chat de sus sedes; para las demás
  tiene que llevar el chat o pedírselo a un supervisor. **Marca «Realizada» o «No
  asistió»** en las citas sin chat de sus sedes (en las citas con chat, lo marca
  quien lleva el chat o el doctor). No ve solicitudes de cambio de horario.
- **Administrador** (rol `admin`): lee todas las citas, y opera como siempre las de
  los chats que lleva y las de personas que no tienen ningún chat. No agenda desde
  la semana.
- **Doctor**: lo de arriba.

Cuando alguien ve una cita y no la puede cambiar, el mensaje le dice a quién
acudir: en una cita con chat, llevar esa conversación o pedírselo a un supervisor
de la sede; en una sin chat de otra sede, a un supervisor de esa sede o al
propietario; y para el resultado de una de esas, a la recepción o el supervisor de
la sede, al propietario o al doctor desde su cuenta.

## Dar de baja a un doctor

Ajustes → Doctores → «Desactivar». Si tiene citas por venir, la pantalla dice
cuántas («Dra. Ruiz tiene 2 citas por venir. Deja de ofrecerse desde ya. Sus
citas siguen en pie hasta que las pases a otro doctor o las canceles: las verás
en Citas → Pendientes.») y pide confirmar con «Desactivar de todos modos». Desde
ese momento no se le ofrece nada nuevo. Sus citas **siguen agendadas** y salen en
Pendientes como «citas de doctores que ya no atienden», para pasarlas a otro
doctor (con aviso al paciente) o cancelarlas. Nada se borra: las citas pasadas
conservan su nombre y «Activar» lo devuelve con su horario.

Su **cuenta** deja de ver citas en el acto, pero sigue pudiendo entrar:
la fila del doctor lo dice («Su cuenta (…) ya no ve citas. Para que no pueda
entrar, el propietario la desactiva en Ajustes → Equipo.»), con el enlace «Ir a
Equipo».

## Apagar el interruptor o la bandera

- **Apagar el interruptor** («Agendar por doctor» en Ajustes → Agenda): la agenda
  vuelve a ser la de siempre. **Se conserva todo**: doctores, consultorios, tipos
  de cita, horarios, ausencias, la cuenta de cada doctor y las citas ya hechas con
  su doctor y su consultorio (se siguen leyendo, moviendo y cancelando; al moverlas
  conservan doctor y consultorio). Dejan de mostrarse Pendientes, la vista por
  doctor y los selectores de doctor y tipo de cita. Se puede apagar siempre;
  encenderlo otra vez exige los requisitos de arriba.
- **Apagar la bandera** `PROFESIONALES` (en el servidor): las pantallas y rutas
  nuevas dejan de existir (responden 404) y Ajustes no ofrece el rol Doctor. **Se
  conservan los datos** y vuelven si se vuelve a encender. Una cuenta con el rol
  «Doctor» que ya existía sigue entrando y cae en su cuenta (la tarjeta «Cambiar contraseña»), sin
  agenda. Los permisos nuevos del supervisor dejan de valer.
- Con cualquiera de las dos, la base **sigue protegiendo** que dos citas con el
  mismo doctor o consultorio no se crucen, para las citas que ya lo tienen.

## Un solo contenedor por negocio

La agenda por doctor **supone un solo contenedor de la app por negocio**.

Cuando varias personas (o el agente) piden la misma hora a la vez, la app las
atiende **una por una dentro del proceso**, para que la primera se agende y las
demás reciban de inmediato horas nuevas. Esa fila vive en la memoria del proceso
(`src/server/agenda/profesionales/turno.ts`) y espera como máximo 5 segundos.

Lo que garantiza que **nunca** haya dos citas cruzadas no es esa fila sino la
base de datos (dos restricciones que rechazan el cruce). Por eso, si por error
corres **más de un contenedor** de la misma instancia, **no se rompe nada ni se
duplica una cita**: lo que cambia es que, con reservas simultáneas de la misma
hora que caigan en contenedores distintos, las perdedoras tardan más (decenas de
segundos) en recibir alternativas y alguna puede agotar sus reintentos y avisar
que la hora ya no está. Si necesitas más de un contenedor, el costo es ese: más
espera en la competencia por una misma hora, nunca una cita doble.

## Si la base no tiene `btree_gist`

La protección contra citas cruzadas necesita la extensión `btree_gist` de
PostgreSQL. La migración de esta función intenta crearla sola, y **si no puede
(por permisos de la base, p. ej. en algunos servicios gestionados), no falla**:
la app arranca igual y la migración deja un aviso así (búscalo en el registro del
arranque, en el servidor de la base o en la salida de la migración):

```text
WARNING: 075: no se pudieron crear las restricciones de exclusión (...). La agenda por profesional no podrá encenderse en esta base.
```

Mientras no existan, el interruptor «Agendar por doctor» no enciende y dice «La
base de datos no tiene las restricciones de la agenda por profesional. Revisa el
arranque de la app.» (la agenda de siempre sigue funcionando).

Para arreglarlo, entra a la base **con un usuario administrador** (uno que pueda
crear extensiones) y ejecuta este bloque. Se puede repetir sin riesgo: no hace
nada si ya existen.

```sql
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS btree_gist;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_profesional_sin_cruce_ex') THEN
    ALTER TABLE "booking" ADD CONSTRAINT "booking_profesional_sin_cruce_ex"
      EXCLUDE USING gist (
        "organization_id" WITH =,
        "profesional_id" WITH =,
        tsrange("scheduled_at", "scheduled_at" + make_interval(mins => "duration_minutes")) WITH &&
      )
      WHERE ("profesional_id" IS NOT NULL AND "status" IN ('agendada','realizada') AND "is_test" = false);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_sala_sin_cruce_ex') THEN
    ALTER TABLE "booking" ADD CONSTRAINT "booking_sala_sin_cruce_ex"
      EXCLUDE USING gist (
        "organization_id" WITH =,
        "sala_id" WITH =,
        tsrange("scheduled_at", "scheduled_at" + make_interval(mins => "duration_minutes" + "limpieza_minutos")) WITH &&
      )
      WHERE ("sala_id" IS NOT NULL AND "status" IN ('agendada','realizada') AND "is_test" = false);
  END IF;
END $$;
```

Después, vuelve a Ajustes → Agenda y enciende el interruptor: no hace falta
reiniciar la app. Si el administrador tampoco puede crear la extensión, pídele a
quien administra la base que habilite `btree_gist` (viene con PostgreSQL; solo
hay que activarla en esa base).

## Dónde está el código

Si vas a adaptar esta función para un cliente, el mapa está en
[`CLAUDE.md`](../CLAUDE.md) y [`AGENTS.md`](../AGENTS.md) (carpeta
`src/server/agenda/profesionales/`). El diseño, las reglas y el contrato están en
[`specs/075-agenda-por-profesional`](../specs/075-agenda-por-profesional/spec.md)
y el guion de pruebas, en
[`tests/e2e/us-profesionales.md`](../tests/e2e/us-profesionales.md). Los de las
fechas sueltas, el consultorio reservado y los festivos, en
[`specs/078-disponibilidad-por-fecha`](../specs/078-disponibilidad-por-fecha/spec.md)
y [`tests/e2e/us-disponibilidad.md`](../tests/e2e/us-disponibilidad.md). Los de
las exclusiones, los detalles del tipo de cita y la preferencia entre doctores, en
[`specs/079-tipos-de-cita-y-preferencia`](../specs/079-tipos-de-cita-y-preferencia/spec.md).
Y los de la semana, en
[`specs/080-agendar-desde-la-semana`](../specs/080-agendar-desde-la-semana/spec.md)
y [`tests/e2e/us-agendar-semana.md`](../tests/e2e/us-agendar-semana.md). El horario
de la semana dentro de «Disponibilidad», en
[`specs/081-ajustes-piloto-oral10-2`](../specs/081-ajustes-piloto-oral10-2/spec.md)
y [`tests/e2e/us-ajustes-piloto.md`](../tests/e2e/us-ajustes-piloto.md).

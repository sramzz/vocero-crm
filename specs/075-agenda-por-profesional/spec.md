# 075 — Agenda por profesional: doctores, consultorios y tipos de cita

**Diseño previo a implementación · 18 de diciembre de 2026 · Oral 10.**
Carril: **ciclo completo** (toca el modelo de datos y el contrato `/api/bot/*`).
[Plan](plan.md) · [Modelo de datos](data-model.md) ·
[Contrato](contracts/agenda-profesionales.md) · [Guía rápida](quickstart.md) ·
[Tareas](tasks.md) · [Encargo para el proyecto Nea](nea.md)

Esta feature **bloquea la salida a producción de Oral 10** (decisión del dueño,
17 de diciembre de 2026).

## Intención

Una clínica tiene varios doctores, cada uno con sus especialidades y su
horario, y consultorios donde se atiende. Una cita solo es posible cuando hay,
a la misma hora, **un doctor que hace ese tratamiento y un consultorio libre**.

Hoy el CRM tiene una sola agenda para todo el negocio: un horario semanal, una
duración de cita y un único hueco por instante. La cita no guarda doctor,
consultorio ni tipo. Dos pacientes no pueden tener cita a la misma hora aunque
haya dos doctores y dos consultorios.

El CRM decide con reglas fijas. Lo único que no es determinista es que el
agente entienda qué necesita la persona; por eso el agente solo elige un tipo
de cita de la lista de la clínica y el CRM rechaza cualquier doctor, hora o
consultorio que rompa las reglas.

## Vocabulario

En el código y en el contrato los nombres son neutros, porque Vocero sirve a
negocios que no son clínicas. En pantalla, cada negocio elige sus palabras
(historia C5). Esta spec usa las de Oral 10.

| En pantalla (Oral 10) | En código y datos | En el contrato del cerebro |
|---|---|---|
| Doctor | `profesional` | `agenda` (el nombre que Nea ya usa) |
| Consultorio | `sala` | no viaja: es interno |
| Tipo de cita | `servicio` | `servicio` |
| Especialidad | `especialidad` | dentro de `agenda.description` |
| Equipo del consultorio | `equipamiento` | no viaja |
| Bloque de horario | `franja` | no viaja |

## Historias y criterios

### Catálogo (lo configuran el propietario y los supervisores)

| ID | Historia | Resultado observable |
|---|---|---|
| C1 | Como propietario quiero registrar a los doctores con sus especialidades. | En Ajustes → Doctores creo un doctor con nombre, una o varias especialidades (p. ej. Endodoncia y Diseño de sonrisa) y su lugar en el orden de la clínica. Un doctor existe sin cuenta de acceso: su horario lo puede llevar un supervisor. Puedo vincularlo a una cuenta del equipo. Cuando deja la clínica, se desactiva (C6). |
| C2 | Como propietario quiero registrar los consultorios de cada sede. | En Ajustes → Consultorios creo un consultorio en una sede, con su equipamiento (etiquetas, p. ej. «Rayos X panorámico») y su tiempo de limpieza. Vacío usa el valor de la clínica. Oral 10 tiene 2 consultorios iguales. |
| C3 | Como propietario quiero definir los tipos de cita. | En Ajustes → Tipos de cita cada tipo tiene nombre, duración, la especialidad que exige (o «cualquier doctor»), el equipamiento que exige (o «cualquier consultorio») y si el agente lo puede agendar. Exactamente un tipo está marcado como «el que se agenda cuando no está claro» (la valoración). |
| C4 | Como propietario quiero que cada sede tenga nombre, dirección y enlace de Google Maps. | En Ajustes → Sedes edito el nombre, la dirección y el enlace de cada sede. El recordatorio usa esa dirección cuando la cita no trae ubicación. El cerebro recibe nombre, dirección y enlace con cada cita. |
| C5 | Como agencia quiero cambiar las palabras «Doctor», «Consultorio» y «Tipo de cita» según el negocio. | En Ajustes → Agenda elijo un vocabulario listo («Clínica» o «General») o escribo el mío. El menú, los títulos y los botones usan esas palabras. Por defecto: «General» (Profesional, Sala, Servicio). |
| C6 | Como propietario o supervisor quiero dar de baja a un doctor que deja la clínica. | En Ajustes → Doctores pulso «Desactivar». Si tiene citas por venir, la pantalla dice cuántas y pide confirmar. Desde ese momento no se le ofrece ninguna cita nueva, ni por el agente ni por recepción. Sus citas ya agendadas siguen en pie y aparecen en Pendientes como «citas de doctores que ya no atienden», para pasarlas a otro doctor (con aviso al paciente) o cancelarlas. Su cuenta deja de ver citas en el acto; el propietario la desactiva o la retira en Ajustes → Equipo. Nada se borra: las citas pasadas conservan su nombre, y «Activar» lo devuelve con su horario. Supervisores, operadores y propietarios ya se desactivan y se retiran en Equipo (068 y 069); la cuenta «Profesional» sigue esas mismas reglas. |

### Disponibilidad del doctor

| ID | Historia | Resultado observable |
|---|---|---|
| D1 | Como supervisor quiero cargar el horario semanal de un doctor, por sede. | Cada franja tiene día, hora de inicio, hora de fin y sede. Un día admite varias franjas (turno partido: 08:00–12:00 y 14:00–18:00). Un doctor puede atender en sedes distintas en días distintos. Dos franjas del mismo doctor no se pueden cruzar. |
| D2 | Como supervisor quiero limitar una franja a ciertos tipos de cita. | Cada franja tiene «Atiende»: por defecto todo lo que el doctor hace; puedo dejar solo algunos tipos (p. ej. los jueves en Laureles solo Endodoncia). En esa franja no se ofrece ningún otro tipo. |
| D3 | Como supervisor quiero registrar que un doctor no atiende un día o unas horas. | «No atiende» crea una ausencia con fecha y horas. Se ve en la columna del doctor y nadie puede agendar encima. |
| D4 | Como negocio quiero que un horario mal escrito no ofrezca citas a medianoche. | Nunca se ofrece una hora fuera del horario de la clínica (Ajustes → Agenda), aunque la franja del doctor la incluya. La pantalla avisa cuando una franja queda fuera. |

### El motor (reglas fijas)

| ID | Regla | Resultado observable |
|---|---|---|
| M1 | Una hora solo se ofrece si hay un doctor con la especialidad del tipo de cita, que atiende a esa hora en esa sede, sin otra cita ni ausencia, **y** un consultorio de esa sede con el equipamiento que el tipo exige, libre durante la cita y su limpieza. | Con los 2 consultorios ocupados y un doctor libre, esa hora no se ofrece. Con un consultorio libre y sin doctor que haga el tratamiento, tampoco. Nadie puede saltarse esta regla: ni el agente, ni recepción, ni el propietario. |
| M2 | Quién atiende, en este orden: el doctor que la persona pidió; su doctor habitual; la regla de la clínica. | La regla de la clínica se elige en Ajustes → Agenda: «Orden de doctores» (por defecto) o «Menos citas ese día». A cada hora se ofrece un solo doctor. Si la persona tiene doctor habitual, se le ofrecen primero las horas de ese doctor; las de otro, solo si pide algo antes. |
| M3 | Después de cada cita el consultorio queda ocupado durante su tiempo de limpieza. El doctor no. | Con limpieza de 10 min, tras una cita de 10:00 a 11:00 en el Consultorio 1, ese consultorio vuelve a ofrecerse desde las 11:10 y el doctor puede atender a las 11:00 en el Consultorio 2. |
| M4 | Las citas empiezan en horas «redondas» según un paso que elige la clínica (5 a 240 min; por defecto 30). La duración sale del tipo de cita. | Con paso de 15 min se ofrece 10:00, 10:15, 10:30… Con paso de 30 y limpieza de 10, el mismo consultorio vuelve a ofrecerse a las 11:30. |
| M5 | Dos reservas simultáneas nunca dejan a un doctor o a un consultorio con dos citas que se cruzan. | La base de datos rechaza la segunda. Quien pierde recibe «ese horario acaba de ocuparse» con alternativas, y no se crea nada. |
| M6 | Una cita del Laboratorio no ocupa a ningún doctor ni consultorio real y nunca llega a un conector. | Agendar en el Laboratorio no cambia lo que se le ofrece a un paciente real. |

### Agendar, mover y asignar

| ID | Historia | Resultado observable |
|---|---|---|
| A1 | Como recepción quiero agendar desde el chat eligiendo tipo de cita y, si quiero, doctor. | «Agendar cita» pide primero el tipo. El doctor empieza en «El que toque» (regla M2). Cada hora dice con quién es. El CRM elige el consultorio. La cita guarda tipo, doctor, consultorio, sede y duración. |
| A2 | Como paciente quiero agendar con el agente. | El agente elige el tipo de cita de la lista de la clínica. Si no está claro, agenda una valoración. Un tipo marcado «lo agenda recepción» no se puede agendar por el agente: el CRM lo rechaza y el agente pasa el chat. El agente solo reserva una hora que el CRM le ofreció, con el doctor que el CRM dijo. |
| A3 | Como paciente que mueve su cita quiero seguir con mi doctor. | Mover una cita ofrece primero las horas del mismo doctor y conserva el tipo de cita. |
| A4 | Como supervisor quiero pasar una cita a otro doctor a la misma hora. | En el detalle de la cita, «Cambiar doctor» lista solo a los doctores que pueden atenderla a esa hora. «Cambiar consultorio» lista solo los consultorios libres que sirven. |
| A5 | Como clínica quiero que el paciente vuelva con quien lo atendió. | Al marcar una cita como «Asistió», ese doctor queda como doctor habitual del paciente. Recepción lo puede cambiar o quitar en la ficha del contacto. |
| A6 | Como supervisor quiero mover, reasignar o cancelar cualquier cita de mis sedes sin tomar el chat. | El supervisor opera las citas de sus sedes; el propietario, todas. El operador sigue necesitando llevar la conversación. |

### La pantalla Citas

| ID | Historia | Resultado observable |
|---|---|---|
| V1 | Como recepción quiero ver el día por doctor. | La vista Día tiene un selector «Por doctor / Por consultorio». Por doctor (por defecto): una columna por doctor, con sus horas sin atender sombreadas y sus ausencias. Por consultorio: una columna por consultorio, con la limpieza marcada. Con varias sedes, un selector de sede. |
| V2 | Como recepción quiero filtrar por doctor en Semana, Mes y Lista. | Un selector «Todos los doctores / un doctor» filtra las tres vistas. |
| V3 | Como personal quiero ver en la cita con quién, dónde y qué. | El detalle muestra tipo de cita, doctor, consultorio y sede. El título de la cita —en Citas y en el evento de Google Calendar— lleva el doctor y el consultorio. |

### La cuenta del doctor

| ID | Historia | Resultado observable |
|---|---|---|
| P1 | Como propietario quiero darle una cuenta a un doctor sin abrirle los chats. | Equipo tiene el rol «Profesional». Esa cuenta no ve Bandeja, Pipeline, Contactos ni Resultados, no recibe chats en el reparto y no puede leer ninguna conversación ni teléfono, tampoco por la API. |
| P2 | Como doctor quiero ver mis citas y marcar quién asistió. | Al entrar veo «Mis citas»: solo las mías, con nombre del paciente, tipo, hora, consultorio y la nota de la cita. Puedo marcar «Asistió» o «No asistió». No puedo mover ni cancelar. |
| P3 | Como doctor quiero cargar mi disponibilidad. | «Mi disponibilidad» es el mismo editor de D1–D3, solo con mi horario. |

### Cambios de horario y pendientes

| ID | Historia | Resultado observable |
|---|---|---|
| S1 | Como doctor que cambia un horario sin pacientes quiero que aplique ya. | Un cambio que no afecta ninguna cita se guarda al instante. Supervisor y recepción de esa sede lo ven en Pendientes («Dra. Ruiz agregó horario…»). |
| S2 | Como clínica no quiero que un doctor deje a un paciente sin atención. | Un cambio que deja citas fuera del horario no se aplica: queda como solicitud «Pendiente del supervisor». Un doctor tiene como mucho una solicitud abierta y la puede retirar. |
| S3 | Como clínica no quiero agendar más pacientes en horas que el doctor va a soltar. | Desde que existe la solicitud, esas horas dejan de ofrecerse, al agente y a recepción. Si se rechaza, vuelven. |
| S4 | Como supervisor quiero resolver cada cita afectada antes de aprobar. | La solicitud lista las citas afectadas. Para cada una elijo: mover, pasar a otro doctor a la misma hora o cancelar; y cómo se avisa: «WhatsApp, lo envía el CRM» (con vista previa) o «Recepción habla con el paciente». «Aprobar» solo se enciende con todas resueltas. «Rechazar» deja todo como estaba. |
| S5 | Como personal quiero ver lo que tengo por resolver. | Citas tiene «Pendientes», con contador en el menú. Cada quien ve lo suyo: solicitudes de cambio (supervisor y propietario), «Avisar a un paciente» (recepción y supervisor de la sede), cambios aplicados (informativo, «Entendido») y citas sin doctor. Sin correo ni notificaciones al teléfono. |
| S6 | Como paciente quiero enterarme si cambia mi doctor. | Hay una cuarta plantilla, «misma hora, otro doctor», con la variable «Doctor». Mientras Meta no la apruebe, ese aviso no se puede enviar por el CRM y el caso va a recepción. |
| S7 | Como propietario quiero que los avisos salgan solos cuando confíe en ellos. | Un pendiente «Avisar a un paciente» tiene «Enviar aviso por WhatsApp» además de «Abrir chat» y «Ya le avisé». Con el ajuste «Enviar los avisos de cambio sin preguntar» encendido (apagado por defecto), la opción «lo envía el CRM» viene marcada al resolver la cita y el pendiente no se crea. Si el aviso no sale en ese momento, el pendiente sí se crea. |

### Otra sede y el cerebro

| ID | Historia | Resultado observable |
|---|---|---|
| O1 | Como paciente quiero que me ofrezcan otra sede si la mía no tiene horas. | Se ofrecen primero las horas de la sede del chat. Si no hay ninguna en la ventana pedida, se ofrecen las de las otras sedes, y cada hora dice la sede con su dirección y enlace de Maps. Con una sola sede nada cambia. |
| N1 | Como paciente quiero que el agente me diga con quién es cada hora. | El contexto lista los doctores (`booking.agendas`) y cada hora ofrecida trae el suyo. *(Nea ya lo lee; el cliente de Nea para este CRM debe dejarlo pasar: proyecto Nea.)* |
| N2 | Como paciente quiero agendar el tratamiento que necesito. | El contexto lista los tipos de cita (`booking.servicios`) y el agente pide las horas con `servicioId`. Sin él, el CRM usa la valoración. *(Proyecto Nea.)* |
| N3 | Como paciente quiero saber dónde es la cita. | La respuesta al agendar trae la sede con dirección y enlace. *(Proyecto Nea: usarla en la confirmación.)* |

## Reglas y garantías

- **El CRM decide, el agente pide.** El agente nunca manda un doctor ni un
  consultorio al reservar: manda la hora ofrecida, y la oferta guardada en el
  CRM dice qué doctor y qué tipo de cita eran. Una oferta que ya no se puede
  cumplir con ese doctor responde «ya no está disponible» con alternativas; el
  CRM no cambia de doctor en silencio.
- **Doble garantía contra la doble reserva**: se vuelve a calcular al
  confirmar, y la base de datos impide que dos citas activas del mismo doctor,
  o del mismo consultorio (con su limpieza), se crucen.
- **Sin romper lo que hay.** Con la bandera `PROFESIONALES` apagada, o con el
  interruptor «Agendar por doctor» apagado, la agenda funciona exactamente como
  hoy: un horario, una duración, un hueco por instante. Las tablas existen
  igual (la migración se aplica siempre).
- **El interruptor exige lo mínimo**: «Agendar por doctor» solo enciende con al
  menos un doctor activo con horario, un consultorio activo y el tipo de cita
  por defecto definido. Si falta algo, dice qué.
- **Sandbox**: una cita `is_test` no cuenta como ocupada, queda fuera de las
  restricciones de la base y jamás llega a un conector ni a un aviso.
- **Multi-tenant**: toda tabla nueva lleva `organization_id` y toda consulta
  pasa por `scoped()`.
- **Privacidad del rol Profesional**: la cuenta solo lee las citas donde es el
  doctor. El detalle no trae teléfono, conversación ni ficha del contacto.
- **Avisos**: salen por el mismo camino de la 070 (plantilla aprobada, una vez
  como máximo, sin autor, origen `automatico`). Un aviso fallido no deshace el
  cambio de la cita.
- **Zona horaria**: la de la agenda (`calendar_settings.timezone`), una por
  negocio.

## Fuera de alcance

- **No-objetivos**:
  - que un doctor le escriba a un agente para cargar su disponibilidad (etapa
    siguiente; el dueño lo pidió para después);
  - sincronizar con un sistema de gestión de clínica (más adelante; por eso
    doctor, consultorio, tipo de cita y cita guardan `referencia_externa`);
  - un calendario de Google por doctor (hoy uno compartido);
  - horas extra de un solo día (un sábado puntual): hoy se resuelve agregando
    la franja y quitándola después. **Levantado por la
    [078](../078-disponibilidad-por-fecha/spec.md)**: las fechas sueltas;
  - saltarse la limpieza para una cita concreta: se baja el tiempo de limpieza
    del consultorio o de la clínica;
  - tiempo de traslado de un doctor entre sedes el mismo día: quien carga el
    horario deja el espacio;
  - agendar desde Citas a alguien sin chat (limitación que ya existe: la cita
    se crea desde el chat);
  - que el agente redacte por su cuenta el aviso de un cambio. El cerebro no
    puede iniciar un mensaje: el contrato del despacho solo le entrega
    mensajes entrantes. El aviso «automático» de S7 lo envía el CRM con la
    plantilla; el agente atiende la respuesta;
  - banco de imágenes por tipo de cita para que el agente las comparta: es la
    feature **076**, con su propia spec;
  - que el agente cancele citas (decisión vigente de la 070).
- **Anti-objetivos** (fracaso aunque «funcione»): una hora ofrecida sin doctor
  o sin consultorio; un doctor o un consultorio con dos citas cruzadas; el
  agente agendando un tratamiento con un doctor que no lo hace; una cita que
  queda fuera del horario de su doctor sin que nadie lo sepa; una cuenta de
  doctor que lee un chat o un teléfono; una instancia sin doctores que deja de
  agendar al actualizar; una cita de prueba que ocupa un consultorio real.

## Enfoques

| | Cómo | A favor | En contra |
|---|---|---|---|
| **A — Recursos en el núcleo de la agenda (elegido)** | Doctor, consultorio y tipo de cita son datos del CRM. El motor calcula las horas con reglas puras y la base cierra la carrera con restricciones de exclusión. | Determinista y probado sin base de datos. El agente no decide nada. Funciona sin terceros. | Es el cambio más grande que ha tenido la agenda: toca la tabla de citas y el contrato del cerebro. |
| B — Describir a los doctores en el conocimiento del agente | Texto en la base de conocimiento; recepción asigna el doctor. | Cero código. | No impide citas cruzadas, no registra el doctor, no respeta horarios. El dueño lo descartó: bloquea el piloto. |
| C — Un calendario externo por doctor | La disponibilidad se lee de Google Calendar. | Los doctores ya lo usan. | Contradice el ADR-002: la disponibilidad no depende de un tercero. Su caída dejaría a la clínica sin agendar. |

## Decidido por el dueño (17 y 18 de diciembre de 2026)

1. Doctores con **varias especialidades**; un solo calendario por doctor.
2. La **primera cita** la define cada tipo de cita; si no está claro, el
   agente agenda una valoración.
3. **Quién atiende**: el doctor que el paciente pide; si es recurrente, quien
   lo atendió antes; para los demás, la clínica elige entre «orden fijo» y
   «menos citas ese día». Las dos reglas existen.
4. **Consultorios**: cualquiera sirve en Oral 10 (2 iguales), pero el
   equipamiento por consultorio se construye ya, para otras clínicas.
5. **Un cambio de horario que afecta citas se bloquea**; lo resuelve el
   supervisor; supervisor y operador se enteran; el paciente se informa por
   plantilla aprobada o por recepción.
6. **El doctor** ve solo sus citas y marca asistencia. Sin chats.
7. **Sedes**: nombre, dirección y enlace de Maps claros. Oral 10 tiene una;
   ofrecer otra sede debe estar listo para el piloto.
8. **Citas abre por doctor**. Sin doctor adecuado o sin consultorio, no se
   agenda.
9. Algunos doctores hacen ciertos tratamientos solo algunos días o en algunas
   sedes: **límite por franja** (opcional).
10. Las **horas en solicitud dejan de ofrecerse** de inmediato.
11. **Doctor habitual ocupado**: primero sus próximas horas; otro doctor solo
    si el paciente quiere algo antes.
12. **El supervisor** mueve, reasigna y cancela cualquier cita de sus sedes.
13. **Limpieza por consultorio**, con un valor por defecto de la clínica. La
    limpieza retiene el consultorio, no al doctor.
14. **Cada cuánto empiezan las citas** es configurable.
15. **Google Calendar**: uno compartido por ahora.
16. **Pendientes**: lista dentro de Citas con contador. Sin correo.
17. **Plantillas**: el recordatorio no necesita el nombre del doctor el primer
    día; se agrega la variable y la plantilla «misma hora, otro doctor».
18. **El doctor ve del paciente**: nombre, tipo de cita, hora, consultorio y
    la nota. Sin teléfono ni chat.
19. **Palabras en pantalla**: una capa para cambiarlas por negocio.
20. **Turno partido**: varias franjas por día.
21. **Avisar al paciente**: botón para que salga el aviso, y un ajuste para
    que salga solo cuando haya confianza.
22. El propietario y los supervisores configuran doctores, consultorios y
    tipos de cita; el doctor solo su horario. El consultorio es interno: al
    paciente se le dice la sede. Mover una cita ofrece primero el mismo
    doctor. El horario de la clínica es el límite exterior.
23. **Quien deja la clínica se da de baja**: doctores, supervisores,
    operadores y propietarios se desactivan o se retiran, sin perder el
    historial.
24. **La prueba empieza con datos ficticios.** Al salir en vivo se retiran
    las cuentas de prueba y se desactivan los doctores de prueba.
25. **El banco de imágenes por servicio** también sale con el piloto. Es la
    spec [076](../076-banco-de-imagenes/spec.md) y se puede construir en
    paralelo.

## Decidido por Claude (corregibles)

- **Bandera y interruptor.** La bandera de despliegue `PROFESIONALES` (exige
  `AGENDA`) hace que las pantallas existan. El interruptor «Agendar por
  doctor», en Ajustes → Agenda, cambia el motor. Así una clínica carga todo
  con calma y cambia de modo en un momento elegido, no a medias.
- **Las ausencias son bloqueos** de la agenda con doctor. Se ven en la rejilla
  y la misma restricción de la base impide agendar encima. Un consultorio
  fuera de servicio es un bloqueo con consultorio.
- **«Automático» es el CRM con la plantilla**, no el agente redactando (ver
  Fuera de alcance). Si más adelante se quiere que el agente lo diga con sus
  palabras, es un evento nuevo en el contrato del despacho, en los dos
  proyectos.
- **El permiso del supervisor (A6) vale con la bandera apagada también**: es
  una regla de la agenda, no de los doctores. Enmienda la matriz de la 068.
  **Como quedó construido (21 de diciembre de 2026)**: A6 vale con la bandera
  `PROFESIONALES` encendida —esté o no encendido el interruptor— y **no** con
  la bandera apagada, para que una instancia que no la enciende no cambie en
  nada. **Decidido por el dueño el 26 de diciembre de 2026: se queda como
  quedó construido.** La nota de la Fase 10 en [tasks.md](tasks.md) lo cuenta.
- **Una solicitud abierta por doctor.** Una segunda se rechaza con «ya tienes
  un cambio pendiente».
- **Un solo intento de aviso** por cita, tipo y horario (regla de la 070). Si
  ese intento no sale, el caso queda en Pendientes para que recepción hable
  con el paciente; no hay un segundo envío de la misma plantilla. Un rechazo
  que Meta comunica más tarde se ve en el detalle de la cita, como hoy, y no
  crea pendiente.
- **Vincular una cuenta a un doctor lo hace el propietario**, que es quien
  crea las cuentas. El supervisor configura todo lo demás del doctor.
- **Marcar asistencia** sigue la regla de hoy (quien lleva el chat) más el
  doctor de la cita. El permiso nuevo del supervisor cubre mover, reasignar y
  cancelar, no la asistencia.
- **Una ausencia dura hasta 31 días**; unas vacaciones más largas son dos.
- **Dar de baja a un doctor no cancela nada por su cuenta.** Desactivarlo
  corta las citas nuevas de inmediato y deja las ya agendadas a la vista de
  recepción, que decide una por una (pasar a otro doctor o cancelar). Su
  solicitud de cambio abierta se retira sola. En el catálogo nada se borra
  de verdad: un doctor, consultorio o tipo de cita de prueba queda inactivo
  y oculto. Borrar del todo los que nunca tuvieron una cita sería una tarea
  aparte.
- **Horas redondas**: 10:00, 10:15…, contadas desde la medianoche, no desde
  el inicio de la franja.
- **Doctor habitual** = el de la última cita marcada «Asistió». Si ese doctor
  se desactiva, el paciente queda sin doctor habitual.
- **El doctor que el paciente pide** se respeta solo si hace ese tratamiento;
  si no, el CRM responde sin horas y dice por qué.
- **Especialidades como catálogo; equipamiento como etiquetas.** La
  especialidad decide quién atiende, así que lleva integridad referencial. El
  equipamiento se compara sin distinguir mayúsculas ni espacios, y la pantalla
  avisa si un tipo de cita exige uno que ningún consultorio tiene.
- **Citas anteriores a la feature**: aparecen como «sin doctor» en Pendientes
  y no retienen doctor ni consultorio. No tienen tipo de cita, así que no se
  les puede asignar doctor: se cancelan y se vuelven a agendar desde el chat.
  Como esta feature sale antes del piloto, se esperan muy pocas.
- **Nea sigue siendo de propósito general; sin fork para clínicas.** Nea solo
  aprende tres ideas neutras —profesional, servicio y lugar— y todo lo dental
  es dato del CRM. Un fork por vertical obliga a portar cada arreglo a cada
  copia. El encargo para el proyecto Nea está en [nea.md](nea.md).
- **Restricciones de exclusión de Postgres** (`btree_gist`) para M5. Si la
  base no deja crear la extensión, la migración avisa y sigue, y el
  interruptor «Agendar por doctor» no enciende hasta que existan (ver plan).
- **Vocabulario** guardado en `organization.metadata`, como la apariencia.
- **Límites**: tipo de cita de 5 a 480 min; limpieza de 0 a 120 min; hasta
  60 doctores, 60 consultorios y 60 tipos de cita activos por negocio.

## Enmiendas a otras specs

- **068**: el supervisor opera las citas de sus sedes sin llevar el chat (A6);
  rol nuevo «Profesional» en el catálogo central.
- **070**: «la agenda sigue siendo UNA para todo el negocio» deja de valer con
  el interruptor encendido; plantilla y variable nuevas; la variable
  «Ubicación» usa la dirección de la sede antes que la dirección por defecto.
- **015**: el contrato `/api/bot/*` gana campos opcionales (compatibles hacia
  atrás); `contracts/agenda.md` y `docs/openapi.json` se actualizan.

**Enmendado por la [081](../081-ajustes-piloto-oral10-2/spec.md#enmiendas-a-otras-specs)**: D1–D4 y P3.

## Para el constructor

Todo lo necesario está en [plan.md](plan.md) (arquitectura, firmas y
algoritmo), [data-model.md](data-model.md) (esquema y migración),
[contracts/agenda-profesionales.md](contracts/agenda-profesionales.md) (API) y
[tasks.md](tasks.md) (tareas pareadas T/Q/O). Los mockups aprobados por el
dueño están descritos en plan.md § Pantallas.

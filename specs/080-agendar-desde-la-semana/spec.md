# Spec 080 — Agendar desde la semana

**Estado**: construida, verificada y en producción en Oral 10 desde el 30 de diciembre de 2026 (`f865b66`); falta la O02 · **Diseño**: 29 de diciembre de 2026, con las decisiones del dueño del 30
[Plan](plan.md) · [Contrato](contracts/agendar-desde-la-semana.md) · [Tareas](tasks.md) · [Guiones E2E](e2e.md)

Se construye **encima de la 078** («disponibilidad por fecha») y, en el orden
previsto, **después de la 079** («tipos de cita y preferencia»). Qué necesita
de cada una está en [plan § 2](plan.md#2-convivencia-con-las-otras-specs).

## Intención

En una clínica con varios doctores y consultorios, recepción mira la semana
para decidir dónde cabe una cita. Hoy la vista Semana de Citas no dice con
quién ni en qué consultorio es cada cita, no deja filtrar por consultorio y
no deja agendar: la cita solo se crea desde el chat.

Esta spec hace tres cosas, en este orden:

1. **Ver.** En la semana, cada cita dice persona, tipo, doctor y consultorio.
   Un riel al lado lista doctores y consultorios; tocar uno «enfoca» la
   semana en él.
2. **Agendar.** Con el foco puesto se ven sus horas libres como franjas que
   se tocan. Tocar una abre el panel «Agendar cita» ahí mismo: persona, día y
   hora, tipo, doctor y consultorio, con el motivo escrito cuando una opción
   no se puede. La persona puede no tener chat: se busca entre los contactos
   o se crea ahí con nombre y teléfono.
3. **Buscar hueco.** Se elige un tipo de cita y salen las próximas horas
   libres de la semana; tocar una abre el panel con todo puesto.

Para que la semana se pueda leer entera, **recepción ve todas las citas de sus
sedes**, con el nombre de la persona, como hoy las ve el supervisor (decisión
del dueño del 30 de diciembre; es una [enmienda a la 068](#enmiendas-a-otras-specs)).

Todo vive detrás de las banderas `AGENDA` y `PROFESIONALES` y del interruptor
«Agendar por doctor» del negocio. Con cualquiera de los tres apagado, la
pantalla de Citas es exactamente la de hoy. Los permisos (quién lee y quién
gestiona una cita) dependen solo de las banderas, como los de la 075: ver D15.

Esta spec **levanta una exclusión de la 075**: su «Fuera de alcance» decía
«agendar desde Citas a alguien sin chat (limitación que ya existe: la cita se
crea desde el chat)». Desde la 080 sí se puede (ver
[Enmiendas](#enmiendas-a-otras-specs)).

## Vocabulario

Las palabras del negocio salen de la capa de vocabulario de la 075
(`useVocabulario()` de `src/components/vocabulario.tsx` y `enFrase()` de
`src/lib/vocabulario.ts`). En este
documento se escribe con las de «Clínica» (Doctor, Consultorio, Tipo de
cita); el código nunca las lleva escritas, y nunca pega un artículo o un
adjetivo a la palabra.

| Palabra | Quiere decir |
|---|---|
| **Riel** | La columna de la izquierda de la semana, con «Toda la semana», los doctores y los consultorios. |
| **Foco** | El doctor o el consultorio elegido en el riel. Sin foco se ve toda la semana. |
| **Tira** | Con foco, la franja angosta al borde derecho de cada día donde quedan, apretadas, las citas que no son del foco. |
| **Franja libre** | Un tramo en que el foco atiende y no tiene nada. Es «horario menos ocupado»: no sabe de tipos de cita y **no promete** que una cita quepa. |
| **Panel** | «Agendar cita»: ocupa el lugar del riel; la rejilla no se mueve. |
| **Bloque fantasma** | El dibujo, en la rejilla, de la cita que se está armando en el panel. |
| **Paso** | «Cada cuánto empieza una cita» del negocio (`slotMinutes`). Las horas del panel van de paso en paso, porque el motor solo ofrece esas. |
| **Persona** | El contacto al que se le agenda. No se le llama «paciente» en pantalla: el vocabulario no tiene esa palabra. |
| **Cita sin chat** | Una cita cuya persona no tiene conversación con el negocio (`booking.conversation_id` vacío). |

## Historias y criterios

Cada criterio tiene un identificador. La tabla de
[tasks.md § Trazabilidad](tasks.md#trazabilidad) dice qué prueba unitaria y
qué etiqueta de guion lo comprueba; ningún criterio se queda sin una
comprobación automática. «La clínica de prueba» es la de
[`scripts/lib/profesionales-e2e.mjs`](../../scripts/lib/profesionales-e2e.mjs)
(`DATOS`): Dra. Ruiz, Dr. Gómez y Dra. Pérez; Consultorio 1 y 2 en Poblado y
L1 en Laureles.

### V · Ver la semana

Como persona de recepción, quiero ver en la semana con quién y dónde es cada
cita, y poder mirar la semana de un solo doctor o de un solo consultorio.

| ID | Criterio |
|---|---|
| **V1** | Con el modo por profesional encendido, cada cita de la vista Semana muestra la persona, el tipo de cita, el doctor y el consultorio. El consultorio va en una etiqueta propia que **nunca desaparece**: en un bloque angosto o corto se abrevia («Consultorio 2» → «C2»), y lo primero que se recorta es el tipo, después el doctor (nombre → iniciales). El nombre accesible del bloque siempre es completo: «{persona}, {tipo}, con {doctor}, {consultorio}, {día} de {hora} a {hora}». |
| **V2** | A la izquierda de la semana hay un riel con «Toda la semana», la lista de doctores (nombre, especialidades, los días de la semana visible en que atiende y «{n} hoy · {n} sem.») y la lista de consultorios (nombre, la sede si hay más de una, y la misma cuenta). Solo salen los doctores y consultorios que el actor ya recibe en `recursos` (los de sus sedes). |
| **V3** | Tocar un doctor o un consultorio pone el foco: sus citas quedan en primer plano y las demás pasan a la tira (una columna angosta por consultorio, con solo su abreviatura). El botón del riel queda marcado (`aria-pressed="true"`). Tocarlo otra vez, tocar «Toda la semana», «Ver todo» o la tecla Esc quitan el foco. |
| **V4** | Sobre la rejilla, una franja de contexto de alto fijo dice qué se está viendo: sin foco, «{n} citas esta semana. Elige doctor o consultorio para ver sus horas libres.»; con foco, «{Nombre}: {n} citas y {tiempo} libres esta semana. Toca una franja libre para agendar.» y el botón «Ver todo». |
| **V5** | Con foco, lo que queda fuera del horario del foco se sombrea, y la cabecera de cada día dice «No atiende» (el foco no trabaja ese día), «Sin espacio» (trabaja y no le queda nada), «{tiempo} libres» («2 h 30 libres», «1 h libre», «30 min libres») o, en los días ya pasados, «{n} citas». El horario del foco cuenta las fechas sueltas de la 078 y las ausencias, no solo el horario semanal. Un festivo de la 078 no cambia nada: allí un festivo no cierra la agenda por sí solo. |
| **V6** | En pantallas de menos de 1024 px el riel se convierte en un selector «Ver la semana de», con dos grupos (doctores y consultorios) y la opción «Toda la semana». |
| **V7** | Con el interruptor «Agendar por doctor» apagado, o con la bandera `PROFESIONALES` apagada, la vista Semana es la de hoy: sin riel, sin etiquetas, sin franjas, y tocar un espacio vacío abre «Bloquear horario» como hoy. Las vistas Día, Mes y Lista no cambian en ningún caso. |

### L · Franjas libres

Como persona de recepción, quiero ver de un vistazo cuándo está libre un
doctor o un consultorio y tocar ahí para agendar.

| ID | Criterio |
|---|---|
| **L1** | Con foco en un doctor, cada tramo en que atiende, no tiene cita ni ausencia y hay al menos un consultorio libre que él pueda usar se dibuja como un botón «Libre {hora}–{hora}». Con foco en un consultorio, cada tramo en que está libre (contando la limpieza de la cita anterior) y hay al menos un doctor que atiende en esa sede y está libre. No se dibuja nada antes de «ahora más el aviso mínimo» ni tramos más cortos que el paso. |
| **L2** | Las franjas se calculan con lo que responde el servidor sobre la semana (horario por fecha y tramos ocupados **sin datos de nadie**), no con las citas que el actor tiene en pantalla: también ocupa lo que no es una cita suya (la cita de un doctor compartido en una sede que el actor no ve, una ausencia pedida que todavía no se aprueba, la limpieza de un consultorio). Ese tiempo no se dibuja como un bloque: no es franja libre, y si se elige esa hora el panel dice el motivo (G5, G6). |
| **L3** | Toda hora que el motor ofrece para un tipo de cita cae dentro de una franja libre de su doctor y de una de su consultorio (la franja nunca esconde una hora que sí existe). Al revés no se promete: dentro de una franja puede no caber un tipo largo; eso lo dice el panel. |
| **L4** | Tocar una franja libre abre el panel con el día y la hora del punto tocado, bajada al paso («09:40» con paso de 30 → «09:30»), y con el doctor o el consultorio del foco ya elegido. Sin foco, tocar un espacio vacío abre el panel en esa hora sin nada elegido. Una hora que ya pasó no abre el panel: sale el aviso «Esa hora ya pasó. Elige una desde ahora.» |

### G · El panel «Agendar cita»

Como persona de recepción, quiero agendarle a cualquiera sin salir de la
semana y sin tener que abrir un chat.

| ID | Criterio |
|---|---|
| **G1** | El panel ocupa el lugar del riel y la rejilla conserva su ancho y su posición. En menos de 1024 px es una hoja lateral, y en menos de 640 px una hoja inferior, con fondo oscurecido. Se cierra con «Cerrar» o con Esc y el foco del teclado vuelve a donde estaba. |
| **G2** | «Persona»: al escribir dos caracteres o más se buscan los contactos por nombre o por teléfono y se elige uno de la lista. Solo salen los contactos que el actor puede ver. |
| **G3** | Si la persona no está, «Crear a “{texto}”» pide nombre y teléfono con indicativo y la crea ahí. Si ya hay un contacto con ese teléfono, el panel lo elige cuando el actor puede verlo, y si no dice «Ya hay un contacto con ese teléfono en otra sede. Pídele a un supervisor que lo agende.» No se crea un contacto sin teléfono (uno que ya existe sin teléfono sí se puede elegir). |
| **G4** | «Cuándo» ofrece los días de la semana visible que no han pasado y las horas del día de paso en paso. «Tipo de cita» lista los activos como «{nombre} · {n} min», incluidos los que el agente no puede agendar (y los que la 079 esconde al agente), con el de por defecto elegido. Debajo: «Termina a las {hora}». |
| **G5** | «Doctor» lista a todos los del riel. El que no puede a esa hora sale deshabilitado y con el motivo escrito («No atiende lo que elegiste.», «No atiende el lunes.», «Atiende de 08:00 a 12:00 y de 14:00 a 18:00.», «Tiene ocupado de 10:00 a 11:30.», «A esa hora atiende en Laureles.», «Sin consultorio libre a esa hora.»). Llega elegido el del foco, o el único que puede, o el que el motor ofrecería. |
| **G6** | «Consultorio» lista los de las sedes del actor. Llega elegido el que el motor sugiere, marcado «Sugerencia»; cualquier otro que se pueda está marcado «Libre» y se puede elegir. El que no se puede sale deshabilitado y con el motivo («No está libre de 10:00 a 10:40.», «No tiene Rayos X panorámico.», «Con reserva para Dr. Gómez de 08:00 a 12:00.», «Ahí no se atiende lo que elegiste.», «Dra. Ruiz atiende en Poblado a esa hora.»). Con foco en un consultorio, ese llega elegido. |
| **G7** | Mientras el panel está abierto, la rejilla dibuja un bloque fantasma en el día, la hora y la duración elegidos, con el nombre de la persona (o «Nueva cita»), la hora, el consultorio y el tipo. Si lo elegido no se puede, el bloque lo marca y el panel muestra el problema en una alerta («Esa hora ya pasó. Elige una desde ahora.», «Falta menos de {n} h para esa hora. Elige una más adelante.», «A esa hora el negocio está cerrado.», «Nadie puede a esa hora. Prueba con otra hora.»). Con un problema, el botón «Agendar cita» queda deshabilitado. |
| **G8** | «Agendar cita» crea la cita con la persona, la hora, el tipo, el doctor y **el consultorio elegidos**. El panel se cierra, la cita aparece en la rejilla y sale el aviso «Cita agendada: {persona}, {día} a las {hora}, con {doctor} en {consultorio}.» |
| **G9** | Si entre abrir el panel y guardar alguien ocupó ese doctor o ese consultorio, no se crea nada, el panel dice «Ese horario acaba de ocuparse.» o «Esa sala no se puede usar a esa hora.» (los mensajes del servidor usan las palabras genéricas, como los de la 075) y vuelve a leer las opciones. |
| **G10** | Cambiar el día, la hora, el tipo, el doctor o el consultorio vuelve a pedir las opciones y actualiza motivos, sugerencia y bloque fantasma. Elegir un doctor en el panel mueve el foco de la rejilla a ese doctor (salvo que el foco esté en un consultorio). |
| **G11** | Debajo de «Tipo de cita», entre el selector y «Termina a las {hora}», una línea dice lo que el negocio cargó para el tipo elegido: «Precio: {precio}» y «{n} sesiones», separados por « · ». Sale la parte que exista; si el tipo no tiene precio ni sesiones, la línea **no se dibuja**. El precio va en la moneda del negocio (Ajustes → Marca). Es la misma línea, con los mismos datos y el mismo formato, que la 079 pone en el «Agendar» del chat. Solo la ve el personal: ni el precio ni las sesiones viajan a la persona ni al agente. |
| **G12** | Cuando el doctor elegido es el que el motor ofrecería a esa hora, debajo de «Doctor» sale por qué, con las frases de la 079: «Se ofrece a {nombre} porque va primero en el orden.», «…porque le atendió la última vez.», «…porque tuvo con esa persona su última cita.», «…porque nadie más lo atiende.», «…porque tiene menos citas ese día.», «…porque le tocó al azar.», «…porque le tocó en el reparto.» Al elegir a otro doctor la línea desaparece. Si a esa hora no hay a quién ofrecer, no hay línea. |

### M · Mensajes a la persona

Como dueño, no quiero que la pantalla prometa un mensaje que no va a salir.

Lo que ya pasa hoy, comprobado en el código (detalle en
[plan § 9](plan.md#9-mensajes-qué-sale-y-qué-no)): crear una cita **no envía
nada** a la persona, tenga o no chat. Los recordatorios (070) y los avisos al
cancelar, mover o cambiar de doctor salen solo por la conversación unida a la
cita; una cita sin conversación deja el recordatorio anotado como omitido
(«la cita no tiene conversación») cuando llega su hora, y no lo reintenta. El
aviso de cancelar o mover se ofrece solo si hay plantilla elegida **y**
conversación: sin conversación, no se ofrece.

| ID | Criterio |
|---|---|
| **M1** | El panel dice siempre, junto al botón: «Agendar aquí no le envía ningún mensaje a la persona.» |
| **M2** | Si la persona elegida no tiene conversación (también la recién creada), el panel lo dice con todas las letras: «Todavía no hay chat con {nombre}: no le van a llegar recordatorios ni avisos de esta cita. Avísale tú.» Si su canal no es WhatsApp: «{nombre} no escribe por WhatsApp: los recordatorios y avisos solo salen por WhatsApp.» Si pidió no recibir recordatorios: «{nombre} pidió no recibir recordatorios.» Si no hay impedimento, el panel **no dice nada** sobre recordatorios (no promete). |
| **M3** | Cuando la persona sí tiene conversación, la cita creada desde el panel queda unida a ella aunque quien agenda no lleve ese chat. Así los recordatorios y avisos siguen las reglas de la 070 como en una cita creada desde el chat. |
| **M4** | Si una persona con citas sin chat escribe después, o alguien le abre un chat con una plantilla desde Contactos, sus citas futuras y agendadas se unen a esa conversación en ese momento. Desde ahí reciben los recordatorios cuya hora de envío todavía no llegó; los que ya quedaron omitidos no se recuperan. |
| **M5** | El detalle de una cita sin chat sigue diciendo por qué no hay recordatorios («la cita no tiene conversación»), como hoy. Eso se ve con los recordatorios del negocio **encendidos** (Ajustes → Agenda → Recordatorios); con ellos apagados el detalle dice, como hoy, «Los recordatorios están apagados». |

### H · Buscar hueco

Como persona de recepción, cuando me piden «lo más pronto que haya», quiero
elegir el tipo de cita y ver las próximas horas libres.

| ID | Criterio |
|---|---|
| **H1** | Con el modo encendido, la barra de Citas tiene el botón «Buscar hueco» en la vista Semana. Al tocarlo, el lugar del riel muestra los tipos de cita activos («{nombre} · {n} min»). |
| **H2** | Al elegir un tipo salen las **próximas 8 horas libres de la semana visible**, agrupadas por día, cada una con la hora, el doctor y «{consultorio}, hasta las {hora}». Son las horas que ofrece el motor (una por hora, con el doctor que le toca según la regla del negocio) en las sedes del actor. Las mismas horas se dibujan en la rejilla. |
| **H3** | El filtro «Jornada» tiene «Todo el día», «Mañana» (empieza antes de las 12:00) y «Tarde» (a las 12:00 o después) y cambia la lista y la rejilla sin volver a consultar. |
| **H4** | Tocar una hora (en la lista o en la rejilla) abre el panel con el día, la hora, el tipo, el doctor y el consultorio ya puestos, y con «Volver a los huecos». |
| **H5** | Sin horas: «No quedan huecos de {tipo} esta semana.» (o «…en la mañana esta semana. Prueba con todo el día.», «…en la tarde…») y el botón «Buscar en la semana siguiente», que avanza la semana y repite la búsqueda. |
| **H6** | Con foco en un doctor, la búsqueda es solo de ese doctor; con foco en un consultorio, solo de horas en ese consultorio. |

### P · Quién puede

| ID | Criterio |
|---|---|
| **P1** | Propietario, supervisor y operador agendan desde la semana, a cualquier persona que puedan ver, en los consultorios de sus sedes (el propietario, en todos). No hace falta llevar el chat de la persona. |
| **P2** | Un consultorio de una sede que no es del actor responde `403` («No puedes agendar en esa sede.») y no crea nada. Una persona que el actor no puede ver responde `404`, como hoy. |
| **P3** | La cuenta del doctor (rol `profesional`) no gana nada: las rutas nuevas le responden `403` y su pantalla «Mis citas» no cambia. |
| **P4** | Mover, cambiar de doctor o de consultorio y cancelar una cita **sin llevar el chat de la persona** es cosa del propietario (todas) y del supervisor (las de sus sedes): la regla de hoy. Recepción (el operador) lo hace en dos casos: la cita **no tiene chat** y es de una de sus sedes, o él **lleva el chat** de esa persona. En cualquier otro caso recibe `403`, la cita no cambia y el mensaje le dice qué hacer (P9). |
| **P5** | Con la bandera `PROFESIONALES` apagada, las rutas nuevas responden `404` y los campos nuevos se ignoran. Con el interruptor apagado, las rutas que necesitan el modo responden `404`. |
| **P6** | Agendar desde el chat no cambia: mismo diálogo, mismos permisos, mismas respuestas. |
| **P7** | Con la bandera `PROFESIONALES` encendida, el operador **lee todas las citas de sus sedes** con todos sus datos (persona, tipo, doctor, consultorio, hora, notas y estado de los recordatorios), igual que el supervisor hoy, y las ausencias de los doctores que atienden en esas sedes. Vale en todas las vistas de Citas, en el detalle de la cita y en la actualización en vivo. Las citas de otras sedes siguen como hoy: solo las de las personas que puede ver. Con la bandera apagada, la lectura es la de hoy. |
| **P8** | Leer una cita **no abre nada más**. De una persona que el operador no podía ver antes de la 080 sigue sin poder: abrir el contacto (`404`), leer su chat (el botón «Abrir conversación» del detalle lleva a la bandeja, que no abre un chat que no es de los suyos), encontrarla en Contactos o en «Persona» del panel (G2), ni agendarle (`404`, P2). Qué contactos y qué chats ve cada rol no cambia. |
| **P9** | El `403` de quien lee una cita y no la puede cambiar dice qué hacer, según el caso. **Mover, cambiar o cancelar** una cita **con chat** que no lleva: «Para cambiar esta cita tienes que llevar la conversación de esta persona. Tómala con «Tomar conversación» o pídele el cambio a un supervisor de la sede de la cita.» Mover, cambiar o cancelar una cita **sin chat** de una sede que no es suya: «Esta cita no tiene chat y no es de una de tus sedes. Pídele el cambio a un supervisor de la sede de la cita o al propietario.» **Marcar el resultado** («Realizada», «No asistió») de una cita **sin chat** de una sede que no es suya: «Esta cita no tiene chat y no es de una de tus sedes. Su resultado lo marca recepción o un supervisor de la sede de la cita, el propietario o el profesional de la cita desde su cuenta.» Marcar el resultado de una cita **con chat** que no lleva: el texto de hoy, que en ese caso es verdad («Para cambiar esta cita tienes que llevar la conversación del paciente. Ábrela y pulsa «Tomar conversación», o pídele el cambio a quien la lleva.»). Quien no tiene la capacidad de agendar desde Citas (el `admin`, la cuenta del doctor) y toda instancia con la bandera apagada reciben siempre el texto de hoy. Ningún texto dice «toma la conversación» cuando no hay conversación que tomar, ni nombra a alguien que no puede hacerlo. En la cita sin chat de una sede **propia** ya no hay `403` al marcar el resultado (P10). |
| **P10** | **El resultado de una cita sin chat.** Con la bandera `PROFESIONALES` encendida, «Realizada» y «No asistió» de una cita **sin chat** (la cita no tiene conversación unida) los marca también quien agenda en la sede de la cita: el propietario (cualquiera) y el supervisor y el operador (las de sus sedes). Siguen pudiendo quienes ya podían: el doctor de la cita desde su cuenta, y el propietario y el `admin` cuando la persona no tiene ningún chat. Una cita **con chat** no cambia: su resultado lo marca quien **lleva el chat** de la persona o el doctor de la cita desde su cuenta; gestionar la sede no lo abre, tampoco al supervisor ni al propietario (regla de la 075). El `admin` y la cuenta del doctor no ganan nada. Marcar el resultado hace lo mismo que hoy, haya chat o no: no envía ningún mensaje, no mueve la etapa del contacto, y con «Realizada» el doctor de la cita queda como doctor habitual de la persona. Con la bandera apagada, la regla es la de hoy. |

### X · Teclado, lector de pantalla y temas

| ID | Criterio |
|---|---|
| **X1** | Todo se hace con teclado: el riel, las franjas libres y las horas de «Buscar hueco» son botones; doctor y consultorio son grupos de opciones que se recorren con las flechas; Esc cierra primero el panel y después quita el foco. Al abrir el panel el cursor queda en «Persona»; al cerrarlo vuelve al elemento que lo abrió. |
| **X2** | El riel es una navegación con nombre («Doctores y consultorios»); cada franja libre se llama «Agendar con {foco}, {día}, libre de {hora} a {hora}»; el problema del panel es una alerta (`role="alert"`); los avisos de mensajes y el de «Cita agendada» son estados (`role="status"`). |
| **X3** | Las pantallas nuevas usan solo los componentes y los tokens de la app, en tema claro y oscuro: ningún color escrito a mano y ninguna fuente nueva. |
| **X4** | A 390 px de ancho nada se desborda: la semana, el selector «Ver la semana de», la hoja del panel y la de «Buscar hueco». |
| **X5** | Con el vocabulario «General», los mismos textos dicen Profesional, Sala y Servicio. |

## Reglas y garantías

| ID | Regla |
|---|---|
| **R1** | **El consultorio pedido es un filtro más, nunca un atajo.** El motor decide qué consultorios valen (sede del tramo, equipamiento, limpieza, la reserva por fecha de la 078, los consultorios permitidos del tipo de la 079); el pedido solo elige **entre esos**. Uno que el motor no permite no se asigna y se dice por qué. |
| **R2** | **Lo que el panel ofrece se puede confirmar.** Toda combinación de doctor y consultorio que las opciones marcan como posible es una hora que el motor ofrece con ese mismo doctor y ese mismo consultorio (salvo que alguien la ocupe entre tanto: G9). |
| **R3** | **Dos citas nunca comparten doctor ni consultorio a la misma hora.** Lo siguen garantizando las restricciones de exclusión de la base (075); dos «Agendar cita» a la vez sobre el mismo consultorio dejan una cita y un `409`. |
| **R4** | **Nunca se promete un mensaje.** Ningún texto nuevo dice que a la persona le llegará algo. |
| **R5** | **Un negocio no ve a otro.** Toda consulta nueva pasa por `scoped()`; un id de otra organización es «no existe». |
| **R6** | **El cerebro no se entera.** Nada cambia bajo `/api/bot/*`; `docs/openapi.json` queda igual y las respuestas del cerebro no ganan llaves. |
| **R7** | **Sin migración.** La 080 no añade tablas ni columnas. |
| **R8** | **Un fallo de lo nuevo no tumba lo de siempre.** Si la lectura de la semana falla, la rejilla sigue mostrando las citas y avisa que no pudo calcular las horas libres. Unir citas a un chat nuevo (M4) nunca hace fallar la entrada de un mensaje. |

## Fuera de alcance

**No-objetivos** (no se hacen en esta spec; se pueden pedir después):

- «Deshacer» en el aviso de «Cita agendada». Cancelar tiene su propio
  permiso y su propia pregunta de aviso; el aviso lleva «Ver cita», que abre
  el detalle, donde vive «Cancelar».
- Arrastrar una cita para moverla, o estirarla.
- Agendar desde las vistas Día, Mes o Lista. La vista Día no cambia.
- El estado «libre ahora / ocupado hasta» de cada consultorio en el riel.
- Botones «Ver la semana de…» dentro del detalle de una cita.
- Crear un contacto sin teléfono, o con otro canal que no sea WhatsApp.
- Abrir el chat con una plantilla desde el panel (ya existe en Contactos).
- Enviar una confirmación automática al agendar.
- Buscar hueco más allá de la semana visible en una sola consulta.
- Marcar los festivos en la semana. La 078 los guarda (Ajustes → Agenda) y
  los marca en su propia pantalla de disponibilidad; aquí no cambian nada
  porque no cierran la agenda.
- Que el operador mueva o cancele las citas con chat de su sede sin llevar
  ese chat (decidido por el dueño: eso es del supervisor y del propietario).
- Ocultar «Abrir conversación» en el detalle cuando el chat no es visible
  para quien mira (hoy ya le pasa al supervisor: la bandeja abre sin
  seleccionar nada).

**Anti-objetivos** (no se hacen nunca dentro de esta spec):

| ID | Anti-objetivo |
|---|---|
| **AO1** | No cambia la vista con la que abre Citas: con el modo encendido sigue abriendo en Día. |
| **AO2** | No toca el modo de hoy: con el interruptor apagado no hay ni un elemento nuevo. |
| **AO3** | Agendar desde el panel no envía ningún mensaje. |
| **AO4** | No se copia nada del prototipo que no sea comportamiento: ni el servicio inventado «Urgencia», ni el 1 de enero como festivo fijo, ni los nombres de personas, ni el enlace de la fuente (la app carga las suyas en `src/app/layout.tsx`). La 080 no trae ni dibuja festivos: los del negocio son la lista de la 078, que no cierra la agenda. |
| **AO5** | El motor de la 075 no se duplica: las opciones del panel y «Buscar hueco» usan sus funciones; lo único que se calcula aparte, y sin tipo, son las franjas libres. |

## Enfoques

| Enfoque | Qué es | Por qué sí / no |
|---|---|---|
| A · Semana con columnas por recurso | Cada día partido en una columna por doctor | Con 3 doctores y 6 días son 18 columnas: no cabe. Descartado en los prototipos. |
| B · Solo filtro | Un selector de doctor o consultorio sobre la semana de hoy | No enseña quién está libre ni deja ver el resto. Descartado. |
| **C · Híbrido (elegido por el dueño)** | Riel + foco + tira + franjas libres + panel en el lugar del riel | Se ve todo sin foco y lo de uno con foco; agendar no saca de la semana. |

## Decidido por el dueño

| Fecha | Decisión |
|---|---|
| 29-dic-2026 | El diseño es la opción C (híbrido). |
| 29-dic-2026 | Desde la semana agendan **todos**: supervisor y recepción. |
| 29-dic-2026 | Desde el panel se le agenda a **cualquiera**: se busca un contacto o se crea ahí con nombre y teléfono. El panel dice claro cuándo no puede salir ningún mensaje de WhatsApp porque todavía no hay chat con esa persona. |
| 30-dic-2026 | **Quién agenda desde la semana**: el propietario, los supervisores y recepción (operadores), cada uno en sus sedes, lleve quien lleve el chat de la persona. Quedan **confirmadas como están escritas** D1 (capacidad `agenda.agendar`), D2 (una cita sin chat la gestiona su sede) y D3 (la cita se une sola al chat de la persona). La cuenta del doctor y el rol `admin` no ganan nada. |
| 30-dic-2026 | **Mover o cancelar una cita sin llevar el chat de la persona**: solo el propietario y el supervisor. Recepción sigue con la regla de hoy: gestiona las citas sin chat de su sede y las de los chats que lleva; para las demás, toma el chat o se lo pide a un supervisor. El mensaje del `403` se lo dice así, con un texto para cada caso (P4, P9). |
| 30-dic-2026 | **Qué ve recepción: todo el detalle.** El operador lee todas las citas de sus sedes con el nombre de la persona, como el supervisor. Sustituye a la lectura anónima «Ocupado» que traía el borrador (P7, P8; [enmienda a la 068](#enmiendas-a-otras-specs)). |
| 30-dic-2026 | **El panel muestra el precio y las sesiones** del tipo de cita elegido (solo para el personal), en una línea bajo el tipo, vacía si el tipo no los tiene cargados (G11). Los doctores que no atienden el tipo siguen **listados y deshabilitados**, con el motivo (G5). La línea «por qué se ofrece este doctor» de la 079 sale para el doctor sugerido (G12). |
| 30-dic-2026 | **El resultado de una cita sin chat**: «Realizada» y «No asistió» los marcan también recepción (operadores) y los supervisores, cada uno en sus sedes, además del propietario y del doctor desde su cuenta. Solo en citas **sin chat**: en una cita con chat sigue la regla de hoy (lo marca quien lleva el chat o el doctor de la cita). El `admin` y la cuenta del doctor no cambian (P10; el `403` que queda, en P9). Era la última pregunta abierta. |

## Supuestos

Decididos por quien orquesta a partir del prototipo. Si alguno no es lo que
quieres, se cambia antes de construir.

| # | Supuesto |
|---|---|
| S1 | Quien agenda **puede elegir el consultorio**; llega elegido el que sugiere el motor. Un doctor o un consultorio que no se puede elegir muestra el motivo. |
| S2 | Las franjas libres se dibujan como «horario menos ocupado», sin tipo de cita (barato). Al motor se le pregunta solo cuando ya hay un tipo elegido. |
| S3 | Con el modo por profesional, la Semana sigue disponible junto a Día. La vista por defecto no cambia. |

## Decidido por Claude (corregibles)

Decisiones que hubo que tomar para que la spec cerrara. Cada una se puede
cambiar sin rehacer el resto. Las marcadas con ★ tocan permisos o mensajes:
D1, D2 y D3 las **confirmó el dueño el 30 de diciembre de 2026** (tabla de
arriba); D12 a D18 son de esa misma fecha y siguen siendo corregibles.

| # | Decisión | Por qué |
|---|---|---|
| D1 ★ (confirmada) | **Capacidad nueva `agenda.agendar`** (propietario: toda la organización; supervisor y operador: sus sedes). Con ella se agenda desde la semana a una persona visible, en un consultorio de la sede, sin llevar su chat. | Hoy `POST /api/bookings` exige que la persona sea visible **y** que quien agenda lleve su chat; la única excepción es una persona **sin** chat, y solo para quien lee toda la organización (propietario y `admin`). Con esa regla, recepción y supervisor reciben `404` «Contacto no encontrado» para toda persona sin chat y para toda persona cuyo chat lleva otro —y el propietario también, si la persona tiene chat y no lo lleva él—: lo contrario de lo que pidió el dueño. El rol `admin` no recibe la capacidad (no la pidió nadie). Detalle de lo que hay hoy y de lo que cambia: [plan § 7](plan.md#7-permisos). |
| D2 ★ (confirmada) | **Una cita sin chat la gestiona la sede** (P4): quien agenda en la sede de la cita la mueve, la cambia de doctor o de consultorio y la cancela. | Sin chat no hay «responsable actual» (068). Si no, el operador que agendó por teléfono no podría corregir su propia cita. |
| D3 ★ (confirmada) | **La cita se une sola al chat de la persona**, al crearla (M3) y cuando el chat aparece después (M4). | Es la única forma de que los recordatorios funcionen igual que desde el chat. No se envía nada al unir. |
| D4 | El permiso nuevo solo se evalúa cuando la petición trae el consultorio (`salaId`). | El consultorio fija la sede sin ambigüedad. Sin él la sede es una preferencia del motor y la cita podría caer en otra. |
| D5 | Las franjas libres salen de una lectura nueva del servidor con tramos ocupados **anónimos** (L2), no de las citas que hay en pantalla. | Desde el 30-dic el operador ya lee todas las citas de sus sedes (P7), pero con las citas solas no se sabe qué está libre: hacen falta el horario resuelto por fecha (fechas sueltas de la 078), las ausencias pedidas que todavía no se aprueban, la limpieza de cada consultorio, el aviso mínimo, y las citas de un doctor compartido en una sede que el actor **no** ve. Por esto último la lectura sigue sin llevar nombres ni ids de citas. Lo que se quitó con la decisión del 30-dic es el bloque «Ocupado» que tapaba las citas que el operador no leía: ya las lee. |
| D6 | «Buscar hueco» busca en la semana visible y ofrece «Buscar en la semana siguiente» (H5). | Así cada hora de la lista se puede dibujar en la rejilla. |
| D7 | «Buscar hueco» muestra una hora por instante, con el doctor que le toca según la regla del negocio; para ver las de otro doctor se pone el foco en él (H6). | Es lo que el motor ya calcula y lo mismo que ofrece el agente. |
| D8 | El aviso de «Cita agendada» lleva «Ver cita» en vez de «Deshacer». | Ver No-objetivos. |
| D9 | En la Semana con el modo encendido, tocar un espacio vacío abre el panel y ya no «Bloquear horario» (que sigue en su botón de la barra). | Agendar es lo frecuente. Con el modo apagado no cambia. |
| D10 | El foco no se guarda en la URL ni entre visitas. | Simple; se puede añadir después. |
| D11 | Las horas del panel van de paso en paso y respetan el aviso mínimo también para el personal. | Es lo que el motor hace hoy al confirmar; cambiarlo sería otra spec. |
| D12 ★ | **El rol `admin` no agenda desde la semana.** Ve la Semana con riel y foco, pero no las franjas, ni el panel, ni «Buscar hueco»; las dos rutas nuevas le responden `403`. Lo que ya podía (agendar y gestionar por la regla de la 068) no cambia. | No tiene ninguna capacidad de la agenda por profesional (ni `agenda.configurar` ni `agenda.operar`): configura la cuenta, no la agenda, y ningún negocio lo usa para recepción. Si hiciera falta, es una línea en `capacidades.ts`. |
| D13 | **El tope de «días adelante» (`maxDaysAhead`) es una regla de pantalla en la 080.** El panel dice «Solo se agenda hasta {n} días adelante.» y «Buscar hueco» no pasa de ese día, pero el servidor **no** lo rechaza al confirmar. | Hoy tampoco lo rechaza desde el chat ni para el agente: ese tope solo acota la ventana por defecto de las horas que se ofrecen (`normalizarVentana`). Rechazarlo en el servidor cambia `resolverRecursos` para todos (chat, agente y semana): es otra spec. |
| D14 | **De un doctor que atiende en varias sedes, cada quien recibe solo los tramos de las sedes que ve.** Para un operador de Poblado, un doctor que martes y jueves atiende en Laureles sale esos días como «No atiende». | Es el filtro que ya aplican `recursos.franjas` (075) y `recursos.fechas` (078). Sin él, el operador vería franjas libres en una sede donde no puede agendar. |
| D15 ★ | **La lectura por sede del operador (P7) la da la capacidad `agenda.agendar` y depende de la bandera `PROFESIONALES`, no del interruptor.** No se crea una capacidad aparte para leer. | Así funciona ya la del supervisor (`agenda.operar`, 075): `filtroCitasDelActor` mira la bandera y la capacidad. Quien agenda en una sede necesita ver qué hay en ella; una capacidad «solo leer» no la pidió nadie. **Consecuencia**: en una instancia con la bandera encendida y el interruptor apagado, el operador también lee las citas de sus sedes (las citas llevan sede aunque el interruptor esté apagado: `resolverSedeDeCita`), igual que ya le pasa al supervisor; la pantalla de Citas no gana ningún elemento. Atarlo al interruptor obligaría a leer los ajustes del negocio en cada consulta de citas y en cada evento en vivo. |
| D16 | **La línea de precio y sesiones (G11) sigue la regla de la 079 al pie de la letra**: sale la parte que exista (un tipo con sesiones y sin precio dice solo «{n} sesiones») y usa su mismo formato de dinero. | Que el panel y el «Agendar» del chat digan lo mismo del mismo tipo. El dueño pidió «vacía si el tipo no tiene precio cargado»: se cumple cuando no hay ninguno de los dos datos; si solo quiere el precio, se quita la segunda parte. |
| D17 ★ | **Los textos nuevos del `403` (P9) solo los recibe quien agenda desde Citas** (propietario, supervisor y operador), con la bandera encendida. El `admin`, la cuenta del doctor, cualquier otra acción (marcar el resultado o mandar el enlace de una cita **con** chat) y toda la instancia con la bandera apagada siguen recibiendo el texto de hoy. | Los textos de hoy los fijan pruebas de la 075 y el guion sin bandera; cambiarlos solo donde la 080 cambia algo deja esas pruebas como están. El texto del resultado queda solo para la cita sin chat de **otra** sede: en la propia el resultado ya se puede marcar (P10, decisión del dueño). |
| D18 ★ | **El resultado de una cita sin chat (P10) lo abre la misma regla que P4**: la capacidad `agenda.agendar` sobre la sede de la cita y que la cita no tenga conversación (`gestionaCitaSinChat`). Depende de la bandera `PROFESIONALES`, no del interruptor. No se añade ninguna condición de estado ni de hora: marcar es la operación de hoy (`markBookingStatus`), sin cambios. | Quienes nombró el dueño (propietario; supervisor y recepción, cada uno en sus sedes) son exactamente quienes tienen `agenda.agendar`; `agenda.operar` dejaría fuera a recepción y una capacidad nueva no aporta nada. «Sin chat» se mide en **la cita**, no en la persona: una cita ya pasada que nunca se unió a un chat (M4 solo une las futuras) la sigue marcando la sede aunque la persona haya escrito después. **Consecuencia**: si la persona escribe **antes** de la cita, la cita se une a su chat (M4) y desde entonces su resultado lo marca quien lleve ese chat o el doctor, como en cualquier cita con chat. |

## Lo que queda por decidir

**Nada pendiente.** Las seis preguntas del borrador, y la que apareció al
aplicarlas (quién marca «Realizada» o «No asistió» en una cita sin chat), se
respondieron el 30 de diciembre de 2026: están arriba, en
[«Decidido por el dueño»](#decidido-por-el-dueño) y en
[D12 a D18](#decidido-por-claude-corregibles). De la última se construye lo
que el dueño eligió (P10), no la opción «dejarlo como hoy» que traía el
borrador.

## Enmiendas a otras specs

| Spec | Qué cambia |
|---|---|
| 075 · Fuera de alcance | Se levanta «agendar desde Citas a alguien sin chat». |
| 075 · Contrato § 3.1, § 3.2, § 3.5 | `GET /api/calendar/availability` acepta `salaId` y cada hora trae `sala`; `POST /api/bookings` acepta `salaId` en una cita; `puedoGestionar` también es verdadero en las citas sin chat de las sedes donde el actor agenda. Detalle en el [contrato](contracts/agendar-desde-la-semana.md). |
| 075 · «No modifiques `time-grid.tsx`» | Se cumple: la Semana con el modo encendido es un componente nuevo; `time-grid.tsx` no se toca. |
| 068 · Matriz de permisos | Fila nueva «Agendar desde Citas»: organización / sus sedes / sus sedes. La fila «Cancelar o mover una cita» queda: propietario, organización; supervisor, las de sus sedes (075) o como responsable actual; operador, **como responsable actual, o la cita no tiene chat y es de una de sus sedes** (P4). |
| 068 · Lectura de citas | **Enmienda a la regla de lectura.** La matriz de la 068 no tiene fila para leer citas: la regla vive en su código (`filtroLecturaCitas`, `src/server/agenda/acceso.ts`) y la 075 la amplió para el supervisor (`filtroCitasDelActor`). Queda así, y se añade como fila «Leer citas» a la matriz. **Antes**: el operador lee las citas de las personas que puede ver (las de su sede y las de los chats que ve). **Desde la 080, con la bandera `PROFESIONALES` encendida**: el operador lee, además, **toda cita cuya sede es una de las suyas**, con todos sus datos, y las ausencias de los doctores que atienden en esas sedes: lo mismo que el supervisor desde la 075. Propietario y `admin` (leen todo), supervisor y cuenta del doctor no cambian. **Lo que no cambia**: qué contactos y qué conversaciones ve cada rol (`contactoVisible`, `conversacionVisible`); leer una cita no da acceso al contacto ni al chat (P8). Con la bandera apagada, la regla es la de antes. Función que cambia: `filtroCitasDelActor`; la usan sin cambiar `listBookings`, `getBookingById` y `listBookingsInRange` (`src/server/agenda/queries.ts`) y `eventoVisible` (`src/server/events/visibilidad.ts`). Detalle en [plan § 7.1](plan.md#71-qué-citas-lee-cada-rol). |
| 075 · Texto del `403` al cambiar una cita | Con la bandera encendida y para quien agenda desde Citas, el texto depende del caso (P9). Con la bandera apagada es el de siempre. |
| 075 · Quién marca el resultado de una cita | La matriz de la 068 no tiene fila para esto: la regla vive en el código (`puedeOperarCita`) y la 075 le sumó al doctor de la cita y dejó escrito que «gestionar la sede no abre el resultado». **Desde la 080, con la bandera encendida**, se suma un caso: la cita **no tiene conversación** y es de una sede donde el actor agenda (`agenda.agendar`: propietario, supervisor, operador). Para las citas **con** chat, la frase de la 075 sigue valiendo (P10). |
| 070 · Recordatorios | No cambia ninguna regla de envío. Cambia cuándo una cita tiene conversación (M3, M4). |

## Para el constructor

- El prototipo `opcion-c-hibrido.html` es referencia de **comportamiento**
  y **no está en el repositorio**: no hace falta abrirlo, todo lo que hay
  que construir está escrito aquí, en el plan y en e2e.md.
  No es código para copiar: se usan los componentes de `src/components/ui/`,
  `src/components/bookings/` y `src/components/agenda/` y los tokens de
  `src/app/globals.css` (claro y oscuro).
- Todo nombre de función, ruta, texto y código de error está en el
  [plan](plan.md), el [contrato](contracts/agendar-desde-la-semana.md) y
  [e2e.md](e2e.md). No inventes firmas. Los textos de pantalla, palabra por
  palabra, son los de [e2e.md § 5](e2e.md#5-textos-de-pantalla): si un
  ejemplo de esta spec y esa tabla no coinciden, manda la tabla.
- La 078 y la 079 estaban escritas pero **sin implementar** cuando se cerró
  esto: sus nombres salen de sus documentos, no del código. La primera tarea
  ([T00](tasks.md)) los comprueba contra el código real y anota lo que
  difiera.

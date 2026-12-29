# Spec 080 — Agendar desde la semana

**Estado**: borrador para aprobar · **Fecha**: 29 de diciembre de 2026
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

Todo vive detrás de las banderas `AGENDA` y `PROFESIONALES` y del interruptor
«Agendar por doctor» del negocio. Con cualquiera de los tres apagado, Citas
es exactamente la de hoy.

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
| **L2** | Las franjas se calculan con lo que responde el servidor sobre la semana (horario por fecha y tramos ocupados **sin datos de nadie**), no con las citas que el actor alcanza a ver: una cita que el actor no puede leer igual ocupa. Con foco, ese tiempo ocupado que no corresponde a ninguna cita visible se dibuja como «Ocupado». |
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
| **P4** | Una cita sin chat la puede mover, cambiar de doctor o de consultorio y cancelar cualquiera que pueda agendar en la sede de esa cita. Una cita con chat sigue con la regla de hoy (quien lleva el chat, o quien gestiona la sede). |
| **P5** | Con la bandera `PROFESIONALES` apagada, las rutas nuevas responden `404` y los campos nuevos se ignoran. Con el interruptor apagado, las rutas que necesitan el modo responden `404`. |
| **P6** | Agendar desde el chat no cambia: mismo diálogo, mismos permisos, mismas respuestas. |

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
- Que el operador lea todas las citas de su sede (ver
  [lo que queda por decidir](#lo-que-queda-por-decidir)).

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
cambiar sin rehacer el resto; las marcadas con ★ tocan permisos o mensajes y
conviene que el dueño las mire.

| # | Decisión | Por qué |
|---|---|---|
| D1 ★ | **Capacidad nueva `agenda.agendar`** (propietario: toda la organización; supervisor y operador: sus sedes). Con ella se agenda desde la semana a una persona visible, en un consultorio de la sede, sin llevar su chat. | Hoy `POST /api/bookings` exige que la persona sea visible **y** que quien agenda lleve su chat; la única excepción es una persona **sin** chat, y solo para quien lee toda la organización (propietario y `admin`). Con esa regla, recepción y supervisor reciben `404` «Contacto no encontrado» para toda persona sin chat y para toda persona cuyo chat lleva otro —y el propietario también, si la persona tiene chat y no lo lleva él—: lo contrario de lo que pidió el dueño. El rol `admin` no recibe la capacidad (no la pidió nadie). Detalle de lo que hay hoy y de lo que cambia: [plan § 7](plan.md#7-permisos). |
| D2 ★ | **Una cita sin chat la gestiona la sede** (P4). | Sin chat no hay «responsable actual» (068). Si no, el operador que agendó por teléfono no podría corregir su propia cita. |
| D3 ★ | **La cita se une sola al chat de la persona**, al crearla (M3) y cuando el chat aparece después (M4). | Es la única forma de que los recordatorios funcionen igual que desde el chat. No se envía nada al unir. |
| D4 | El permiso nuevo solo se evalúa cuando la petición trae el consultorio (`salaId`). | El consultorio fija la sede sin ambigüedad. Sin él la sede es una preferencia del motor y la cita podría caer en otra. |
| D5 | Las franjas libres salen de una lectura nueva del servidor con tramos ocupados **anónimos** (L2), no de las citas visibles. | Un operador no lee las citas de personas que no ve; con las citas visibles las franjas mentirían. La lectura no lleva nombres ni ids de citas. |
| D6 | «Buscar hueco» busca en la semana visible y ofrece «Buscar en la semana siguiente» (H5). | Así cada hora de la lista se puede dibujar en la rejilla. |
| D7 | «Buscar hueco» muestra una hora por instante, con el doctor que le toca según la regla del negocio; para ver las de otro doctor se pone el foco en él (H6). | Es lo que el motor ya calcula y lo mismo que ofrece el agente. |
| D8 | El aviso de «Cita agendada» lleva «Ver cita» en vez de «Deshacer». | Ver No-objetivos. |
| D9 | En la Semana con el modo encendido, tocar un espacio vacío abre el panel y ya no «Bloquear horario» (que sigue en su botón de la barra). | Agendar es lo frecuente. Con el modo apagado no cambia. |
| D10 | El foco no se guarda en la URL ni entre visitas. | Simple; se puede añadir después. |
| D11 | Las horas del panel van de paso en paso y respetan el aviso mínimo también para el personal. | Es lo que el motor hace hoy al confirmar; cambiarlo sería otra spec. |

## Lo que queda por decidir

No bloquea construir, pero es del dueño:

1. **D1, D2 y D3** (arriba): confirmar o corregir. Para cada una, las
   opciones son (a) como está escrita o (b) no hacerla: sin D1, recepción y
   supervisor siguen sin poder agendar a quien no tiene chat o no llevan;
   sin D2, una cita sin chat solo la corrigen el supervisor de la sede, el
   propietario y el `admin`; sin D3, una cita agendada desde la semana nunca recibe
   recordatorios aunque la persona tenga chat. Recomendación: (a) en las
   tres.
2. **¿El operador debe leer todas las citas de su sede?** Hoy lee las de las
   personas que puede ver (las de su sede y las de los chats que ve). En un
   negocio de una sola sede eso es todo. Con varias sedes, una cita en su
   sede de una persona de otra sede no le sale como bloque; con foco la verá
   como «Ocupado» (L2). El supervisor sí las lee todas (`agenda.operar`).
   - (a) Dejarlo así (lo que se construye): el operador ve «Ocupado».
   - (b) Que el operador lea todas las citas de sus sedes, como el
     supervisor: es ampliar la lectura de la 068
     (`filtroCitasDelActor`, `src/server/agenda/acceso.ts`).
   Recomendación: (a): no amplía lo que cada rol lee; se revisa si
   recepción lo pide tras usarlo.
3. **El rol `admin`**: hoy no tiene ninguna capacidad de la agenda por
   profesional (ni `agenda.configurar` ni `agenda.operar`), pero lee todas
   las citas y, por la regla de la 068, puede crear y gestionar la cita de
   una persona sin chat o de un chat que él lleve. Con la 080 ve la Semana
   con riel y foco, pero **no** las franjas, ni el panel, ni «Buscar hueco»
   (no tiene `agenda.agendar`). ¿Debe agendar desde la semana?
   - (a) No (lo que se construye): el `admin` configura la cuenta, no la
     agenda.
   - (b) Sí, en toda la organización, como el propietario: una línea en
     `capacidades.ts`.
   Recomendación: (a) mientras ningún negocio use ese rol para recepción.
4. **Corregir una cita de alguien con chat.** Si la persona tiene chat, la
   cita agendada desde la semana nace unida a ese chat (M3). Desde ese
   momento vale la regla de hoy: la mueve o la cancela quien **lleva** el
   chat, el supervisor de la sede o el propietario. Un operador que la
   agendó sin llevar el chat **no** puede corregirla después (recibe `403`),
   y lo mismo le pasa con una cita sin chat cuando la persona escribe y la
   cita se une (M4).
   - (a) Dejarlo así (lo que se construye): es la regla de la 068.
   - (b) Que quien agenda en la sede gestione **todas** las citas de la
     sede, con o sin chat (equivale a dar `agenda.operar` al operador).
   - (c) Que el operador gestione solo las citas que agendó él (hace falta
     guardar quién la creó: columna nueva, otra spec).
   Recomendación: (a) para el piloto, y mirar en la primera semana si
   recepción se queda atascada; si pasa, (b) es un cambio de una línea.
5. **El tope de «días adelante» al confirmar.** Hoy ese tope
   (`maxDaysAhead`) solo acota la ventana por defecto de las horas que se
   ofrecen; ni `GET /api/calendar/availability` con fechas ni
   `POST /api/bookings` rechazan una hora más lejana. La 080 lo respeta en
   pantalla (el panel dice «Solo se agenda hasta {n} días adelante.» y
   «Buscar hueco» no pasa de ese día), pero una llamada directa a la API lo
   puede saltar, igual que hoy desde el chat.
   - (a) Dejarlo así (lo que se construye): no cambia nada de lo que ya
     funciona desde el chat ni para el agente.
   - (b) Que el servidor también lo rechace al confirmar: cambia
     `resolverRecursos` para todos (chat, agente y semana); es otra spec.
   Recomendación: (a).
6. **Lo que la 079 espera del panel.** El plan de la 079 (§ 7.5 y § 9) dice
   que el panel de la 080 «debe reutilizar» tres piezas de su «Agendar» del
   chat: listar solo los doctores que atienden el tipo elegido, la línea
   «Precio: … · {n} sesiones» del tipo, y la línea que explica por qué se
   ofrece ese doctor. El panel de esta spec hace otra cosa en la primera
   (lista a **todos** los doctores visibles y deshabilita al que no atiende
   el tipo, con su motivo: G5) y no trae las otras dos. El servidor rechaza
   igual lo que no cumple, así que no hay riesgo de datos; la diferencia es
   de pantalla.
   - (a) Dejar el panel como está escrito aquí (lo que se construye) y
     corregir esa frase en la 079.
   - (b) Añadir al panel la línea de precio y sesiones (un criterio nuevo en
     G4 y una fila de guion; los datos ya llegan en `GET /api/agenda/servicios`
     cuando la 079 esté).
   - (c) Además, ocultar en vez de deshabilitar a los doctores que no
     atienden el tipo (cambia G5).
   Recomendación: (b) si recepción cotiza al agendar; si no, (a). No (c):
   ver por qué un doctor no sale evita llamadas a soporte.

## Enmiendas a otras specs

| Spec | Qué cambia |
|---|---|
| 075 · Fuera de alcance | Se levanta «agendar desde Citas a alguien sin chat». |
| 075 · Contrato § 3.1, § 3.2, § 3.5 | `GET /api/calendar/availability` acepta `salaId` y cada hora trae `sala`; `POST /api/bookings` acepta `salaId` en una cita; `puedoGestionar` también es verdadero en las citas sin chat de las sedes donde el actor agenda. Detalle en el [contrato](contracts/agendar-desde-la-semana.md). |
| 075 · «No modifiques `time-grid.tsx`» | Se cumple: la Semana con el modo encendido es un componente nuevo; `time-grid.tsx` no se toca. |
| 068 · Matriz de permisos | Fila nueva «Agendar desde Citas»: organización / sus sedes / sus sedes. La fila «Cancelar o mover una cita» gana la excepción de las citas sin chat (P4). |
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

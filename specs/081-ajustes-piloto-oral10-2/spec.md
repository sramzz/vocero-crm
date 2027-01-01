# Spec 081 — Ajustes del piloto de Oral 10, segunda ronda

**Estado**: las dos entregas en producción en Oral 10 desde el 1 de enero de 2027 (UTC; commit `210c6bb`), con Nea `2.1.0-fork.6`; falta la prueba en vivo (O02 y O05) · **Ciclo**: comentarios del dueño del 31 de diciembre de 2026, con sus decisiones del mismo día · **Sin migración**
**Ramas**: `081-ajustes-piloto-oral10-2` (Entrega 1) y `081b-quien-atiende` (Entrega 2), las dos desde `codex/coolify-deploy`
[Plan](plan.md) · [Contrato](contracts/ajustes-piloto.md) · [Tareas](tasks.md) · [Guiones E2E](e2e.md) · [Encargo para Nea](nea.md)

Se construye encima de la 075 (agenda por doctor), la 078 (disponibilidad por
fecha), la 079 y la 080, que ya están en producción en Oral 10.

## El problema

Después de probar la 077–080 en la clínica, el dueño dejó tres comentarios:

1. **Disponibilidad.** El horario de cada semana de un doctor se edita en
   Configuración → Doctores → «Horario». Los días sueltos y las ausencias se
   cargan en Citas → «Disponibilidad». Son dos pantallas para lo mismo, y
   desde ninguna se puede hacer lo de la otra. Pidió **un solo lugar**.
2. **Contactos.** Al escribirle primero a una persona con una plantilla (un
   mensaje aprobado por Meta, el único que se puede enviar cuando la persona
   no ha escrito en las últimas 24 horas), el formulario muestra el texto con
   `{{1}}` y `{{2}}` y pide «Valor de {{1}}». No se entiende qué va en cada
   hueco ni cómo va a quedar el mensaje. Además, al enviar, la conversación
   queda siempre con quien la envió y el agente apagado: pidió que **por
   defecto la atienda el agente**.
3. **Color de los botones.** El color de los botones se cambia en
   Configuración → Marca, pero quien quiere cambiar cómo se ve la app lo busca
   en Configuración → Apariencia, y ahí no está.

## Dos entregas

El dueño decidió (D5) que «quién atiende» sale **junto con** la versión de Nea
que sabe qué plantilla se envió. Por eso la spec se construye en dos entregas,
cada una con su rama, su verificación y su despliegue:

| | Entrega 1 | Entrega 2 |
|---|---|---|
| Rama | `081-ajustes-piloto-oral10-2` | `081b-quien-atiende`, desde `codex/coolify-deploy` **después** de fusionar la Entrega 1 |
| Criterios | **H** (el horario en Disponibilidad), **P** (vista previa de la plantilla, en Contactos y en la Bandeja), **M** (el acento en Apariencia) | **A** (quién atiende la respuesta), **X** (lo que el agente sabe de la plantilla) |
| Sale a producción | Sola, cuando esté verificada | Solo junto con una versión de Nea que lea el campo nuevo ([nea.md](nea.md)): primero el CRM, después la imagen de Nea |
| No contiene | «Quién atiende», el campo `atiende`, el `GET` de `start-conversation` ni `plantillasEnviadas` | — |

X va en la Entrega 2 y no en la 1 porque nadie ha confirmado cómo trata la
versión de Nea que está en producción un campo que no conoce.

## Lo que se encontró

Comprobado en el código el 31 de diciembre de 2026 (commit `23a23f9`) y
contrastado ese día por dos revisores independientes; el detalle, con
archivos, está en [plan.md](plan.md).

**Disponibilidad**

- El editor del horario de la semana es un solo componente
  (`HorarioProfesional`) que hoy se dibuja en dos páginas: una para quien
  configura (`/settings/profesionales/{id}`) y otra para la cuenta del doctor
  (`/bookings/disponibilidad/semana`). La pantalla «Disponibilidad» ya lo
  resume en el bloque «Cada semana», de solo lectura, con un enlace «Editar
  horario semanal» que saca a la persona de la pantalla.
- El editor tiene su propia sección «No atiende» (lista de ausencias y enlace
  «Agregar ausencia»), que repite lo que ya hace «Disponibilidad».
- «Disponibilidad» solo lista doctores **activos**, y si no hay ninguno
  muestra «Sin doctores» en vez del calendario; el editor de hoy sí abre a
  uno inactivo (sirve para dejarle el horario listo antes de activarlo).

**Plantillas y quién atiende**

- De una plantilla el CRM solo guarda nombre, idioma, categoría y **el texto**.
  No guarda qué significa cada hueco, ni el encabezado, el pie o los botones
  que la plantilla pueda tener en Meta. Lo que va en cada hueco hay que
  deducirlo del texto.
- Lo que apaga al agente al escribir primero **no es la plantilla**: es que el
  CRM, al abrir la conversación, se la asigna a quien la abre
  (`operarTrabajo … "asumir"`), y tomar una conversación apaga al agente.
  Enviar la plantilla sin tomarla la deja con el agente.
- Hoy solo puede escribir primero quien puede asignar conversaciones
  (propietario y supervisor) o quien ya lleva esa conversación. Recepción no
  puede abrir una conversación nueva.
- Si el agente no puede contestar (no hay agente conectado, está apagado o
  está en pausa para esa persona), la respuesta de la persona ya cae hoy en la
  cola de la Bandeja para que la tome alguien. Eso no cambia.
- **El agente no ve lo que envió el CRM.** El CRM le pasa al agente solo lo
  que escribe la persona; el agente lleva su propia memoria. Si la persona
  responde «sí, por favor» a una plantilla, el agente recibe «sí, por favor»
  y nada más. Ya pasa lo mismo con el texto del anuncio y con los
  recordatorios, y para esos dos casos el CRM se lo cuenta al agente en
  `GET /api/bot/context` (`adOrigen`, `recordatoriosEnviados`). Para las
  plantillas no existe nada equivalente: lo añade la Entrega 2.
- La cuenta de un doctor recibe hoy `404` al llamar al `POST` de
  `start-conversation` (no ve ningún contacto). Eso no cambia.

**Color**

- El color de acento se guarda en la marca del negocio (junto al nombre, la
  moneda y el favicon) y solo lo cambia el propietario. La ruta que lo guarda
  exige enviar nombre, color y moneda juntos.
- Apariencia cambia el tema (fondo, texto, marcos), la letra y la densidad.
  Ningún tema cambia el color guardado; los temas oscuros lo dibujan en una
  variante más clara para que se lea, como ya pasa hoy.

## Palabras de esta spec

- **Hoja**: el panel que se abre a la derecha de «Disponibilidad» (en el
  teléfono, encima de la pantalla) sin cambiar de página. Ya existe una: la de
  «Agregar» fechas.
- **Hueco** de una plantilla: cada `{{1}}`, `{{2}}`… del texto, que se rellena
  al enviar.
- **Tomar** una conversación: quedar como la persona que la atiende. Al
  tomarla, el agente deja de contestar en ella.
- **Acento**: el color de los botones principales, los enlaces y lo
  seleccionado. Es uno solo para todo el negocio.
- **Cerebro**: el agente conectado al lado del CRM (en Oral 10, Nea).

## Historias y criterios

### H · El horario de la semana se edita en Disponibilidad — Entrega 1

| ID | Historia | Resultado observable |
|---|---|---|
| H1 | Quien configura la agenda abre Citas → «Disponibilidad», elige un doctor y toca «Editar horario semanal» en el bloque «Cada semana». | Se abre la hoja «Horario de la semana» en la misma pantalla. La dirección sigue siendo `/bookings/disponibilidad`. Desde 1280 px de ancho, el calendario de tres meses sigue a la vista al lado de la hoja; en pantallas más angostas la hoja va encima. |
| H2 | En la hoja hace lo mismo que hacía en el editor. | Están, con los mismos nombres: las franjas por día con inicio, fin, sede y «Atiende» («Todo» / «Solo algunos…»), «+ otra franja», «Quitar franja», «Copiar a…», «Copiar horario de…» (solo quien configura), el aviso «Hay horas fuera del horario de atención: no se ofrecerán.» y «Guardar». El título «Horario de la semana» aparece una sola vez. |
| H3 | Guarda un cambio. | «Horario guardado.» y, sin recargar la página, «Cada semana» y el calendario muestran el horario nuevo. Si el cambio deja citas fuera, sale la misma confirmación de hoy y, al continuar, «Quedó en Pendientes: resuelve las citas para aplicar el cambio.» |
| H4 | La cuenta de un doctor abre «Mi disponibilidad» y toca «Editar horario semanal». | Se abre la misma hoja con su horario. Si su cambio deja citas fuera, el botón dice «Enviar al supervisor» y queda el aviso «Cambio pendiente del supervisor» con «Retirar solicitud», como hoy. |
| H5 | Con cambios sin guardar, cierra la hoja, pulsa Esc, elige otro doctor o toca «Agregar». | Sale «Tienes cambios sin guardar en el horario de la semana.» con «Seguir editando» y «Descartar cambios». Nada se pierde sin que lo confirme. |
| H6 | Busca las ausencias del doctor. | Están en un solo lugar: el bloque «No atiende» del panel de «Disponibilidad». La hoja del horario ya no las lista ni tiene «Agregar ausencia». |
| H7 | Abre un enlace viejo guardado (`/settings/profesionales/{id}` o `/bookings/disponibilidad/semana`). | Llega a «Disponibilidad» con ese doctor y la hoja del horario abierta. Ninguno da 404 (con la agenda por doctor encendida en el despliegue). |
| H8 | En Configuración → Doctores mira la fila de un doctor. | Donde decía «Horario» dice «Disponibilidad» y lleva a «Disponibilidad» con ese doctor elegido. La pantalla de Doctores sigue teniendo nombre, especialidades, cuenta y activar o desactivar. |
| H9 | Abre «Disponibilidad» de un doctor inactivo desde la fila de Doctores. | Se ve su calendario y su horario con el aviso «Inactivo: no se ofrece hasta que lo actives.» y se puede editar, **aunque no haya ningún doctor activo**. En la lista de doctores de la pantalla aparece marcado «inactivo» solo mientras está elegido. |
| H10 | Abre la hoja en un teléfono (390 px). | La hoja ocupa toda la pantalla, «Guardar» queda a la vista abajo y nada obliga a desplazarse de lado. |
| H11 | El despliegue tiene la agenda por doctor apagada, o el negocio tiene apagado «Agendar por doctor». | Nada cambia respecto a hoy: sin la bandera, las tres direcciones dan 404; con el interruptor apagado, ninguna pantalla de las que hoy no piden `/api/agenda/*` empieza a pedirlo. |

### P · La plantilla se ve como la va a leer la persona — Entrega 1

| ID | Historia | Resultado observable |
|---|---|---|
| P1 | En Contactos toca «Escribir primero» en una persona y elige una plantilla. | Debajo aparece «Así lo leerá la persona»: el texto de la plantilla con los saltos de línea, y cada hueco con el valor que lleva o, si falta, marcado con el nombre del campo. Lo que se envía es ese mismo texto. |
| P2 | La plantilla saluda con un hueco («Hola {{1}}, …»). | Ese campo se llama «Nombre de la persona» y ya viene con el primer nombre del contacto. Se puede cambiar. |
| P3 | La plantilla tiene otros huecos. | Cada uno se llama «Dato 2», «Dato 3»… y debajo dice dónde va: «Va después de “Tu cita es el”» o «Va antes de “tiene cita pendiente”». |
| P4 | Escribe en un campo. | La vista previa cambia al escribir, sin enviar nada. |
| P5 | Falta un campo. | El botón no envía y dice qué falta: «Falta: Dato 2». |
| P6 | La plantilla puede tener encabezado, pie o botones en Meta. | Bajo la vista previa dice: «Se muestra el texto del mensaje. Si la plantilla tiene encabezado, pie o botones en Meta, también le llegan.» |
| P7 | El contacto no tiene nombre usable (vacío, o es un número). | El campo «Nombre de la persona» queda vacío y marcado como faltante; no se inventa nada. |
| P8 | En la Bandeja, con la ventana de 24 horas cerrada, usa «Plantilla aprobada». | El mismo formulario: campos con nombre, primer nombre puesto y vista previa. Ahí no se pregunta quién atiende. |
| P9 | Abre el formulario de Contactos. | La frase de arriba vale para cualquier persona: «No te ha escrito en las últimas 24 h: para escribirle hay que usar una plantilla aprobada.» (hoy dice «Nunca te ha escrito», que no es cierto para una conversación vieja). |

En la Entrega 1 enviar desde Contactos **hace lo de hoy**: la conversación
queda con quien envió y la app va a la Bandeja.

### A · Quién atiende la respuesta — Entrega 2

| ID | Historia | Resultado observable |
|---|---|---|
| A1 | En Contactos abre «Escribir primero». | El formulario pregunta «Quién atiende la respuesta» con dos opciones: «Agente» (elegida) y «Yo». |
| A2 | Envía con «Agente» a una persona sin conversación. | La plantilla sale; la conversación queda sin nadie asignado y con el agente encendido (en la Bandeja, «En atención con IA»). Se queda en Contactos con «Enviado. El agente contestará cuando la persona responda.» y el enlace «Ver conversación». |
| A3 | La persona responde. | La respuesta le llega al agente (el CRM se la despacha) y no entra a la cola de personas. |
| A4 | Envía con «Yo». | Como hoy: la conversación queda con quien envió, el agente apagado en ella, y la app va a la Bandeja. |
| A5 | El agente no puede contestar: no hay agente conectado, está apagado, o está en pausa para esa persona. | «Agente» sale deshabilitada con el motivo escrito y «Yo» queda elegida. |
| A6 | La conversación ya existe y la lleva quien envía; elige «Agente». | La plantilla sale y la conversación vuelve al agente (igual que «Devolver a la IA» en la Bandeja). Si no se pudo devolver, el formulario dice «Enviado, pero la conversación sigue contigo: devuélvela al agente desde la Bandeja.» |
| A7 | La conversación ya existe, nadie la lleva y el agente está en pausa en ella; elige «Agente». | La plantilla sale y el agente queda encendido en esa conversación. |
| A8 | La conversación espera a una persona en la cola, o la lleva otra persona del equipo. | «Agente» sale deshabilitada con el motivo. Si la lleva otra persona, «Yo» también: no se le quita desde Contactos. |
| A9 | Entre abrir el formulario y enviar, la atención de la conversación cambió (otra persona la tomó, entró a la cola). | No se envía nada: «Cambió la atención de esta conversación. Vuelve a abrir el formulario.», y el formulario vuelve a leer la situación. |
| A10 | La persona escribió hace menos de 24 horas. | Como hoy: no se envía plantilla; el formulario dice que se le puede responder directo desde la Bandeja. |
| A11 | Recepción (que no puede asignar conversaciones) abre el formulario de una persona cuya conversación no lleva. | No puede enviar con ninguna opción; ve «Una persona que pueda asignar debe abrir la conversación». Igual que hoy (D6). |
| A12 | Un guion o una integración llama a la ruta sin decir quién atiende. | Se comporta como hoy («Yo»). |
| A13 | Las plantillas que se envían **desde la Bandeja** (conversación ya tomada). | Sin cambio: sigue con quien la lleva. |
| A14 | El envío falla (Meta rechaza la plantilla) con «Agente», o con «Yo» sobre una conversación que quien envía ya llevaba. | La atención de la conversación queda como estaba. |
| A15 | El envío falla con «Yo» sobre una conversación que quien envía **no** llevaba (nueva, con el agente, en pausa o en la cola). | La conversación queda con quien envió, como pasa hoy con una conversación nueva: el CRM tiene que tomarla antes de poder enviar. No es un defecto: puede reintentar desde la Bandeja o devolverla al agente. |

### X · Lo que el agente sabe de la plantilla — Entrega 2

| ID | Historia | Resultado observable |
|---|---|---|
| X1 | El agente pregunta por el contexto de una conversación a la que el CRM le envió una plantilla, la haya contestado ya o no. | `GET /api/bot/context` trae `conversation.plantillasEnviadas`: fecha y texto ya rellenado de cada una. Como mucho 3; nunca de hace más de 30 días; la más vieja primero. Sigue viniendo después de que el agente contesta. |
| X2 | No hay plantillas de los últimos 30 días. | El campo no viene. |
| X3 | Recordatorios y avisos automáticos de cita. | No entran en esa lista: ya tienen su campo (`recordatoriosEnviados`). |
| X4 | Un cerebro que no conoce el campo. | Nada más cambia en la respuesta del contexto. |

El cambio del lado del agente (que lo lea y lo use) no vive en este
repositorio: está descrito en [nea.md](nea.md), criterios N1–N4.

### M · El color de acento se cambia en Apariencia — Entrega 1

| ID | Historia | Resultado observable |
|---|---|---|
| M1 | El propietario abre Configuración → Apariencia. | Hay una tarjeta «Color de acento» con los cinco colores de siempre, «Personalizado» y una muestra (un botón, un enlace y una fila de menú seleccionada). |
| M2 | Elige un color y toca «Guardar color». | «Color guardado ✓». Los botones principales de toda la app cambian a ese color, para todo el equipo y en la pantalla de entrada. El nombre, la moneda y el favicon no cambian. |
| M3 | Cualquier otra persona abre Apariencia. | No ve la tarjeta. En «Tema» lee: «El color de acento es el mismo para todo el equipo: lo elige el propietario.» |
| M4 | El propietario abre Configuración → Marca. | Ya no está el selector de color. Dice «El color de acento ahora se cambia en Apariencia.» con un enlace. Guardar el nombre o la moneda no cambia el color. |
| M5 | Cambia de tema en Apariencia. | El color guardado no cambia, y entre dos temas claros los botones se ven del mismo color (ya pasa hoy). |
| M6 | Alguien que no es el propietario intenta guardar el color por la API. | `403`, como hoy. |

## Reglas

1. **Banderas.** Todo lo de H vive donde ya vive «Disponibilidad»: detrás de
   `AGENDA` + `PROFESIONALES`. Sin ellas, las páginas dan 404 **antes** de
   redirigir. P, A, X y M no dependen de ninguna bandera.
2. **Regla R3 de la 075** (con «Agendar por doctor» apagado, ninguna pantalla
   pide `/api/agenda/*` si antes no lo pedía). Cuándo se dibuja cada control
   nuevo o movido:

   | Control | Entrega | Dónde se dibuja | Pide `/api/agenda/*` |
   |---|---|---|---|
   | Hoja «Horario de la semana» | 1 | Solo dentro de «Disponibilidad», al abrirla | Sí, las mismas rutas que el editor de hoy; la pantalla ya las pedía |
   | Enlace «Disponibilidad» en Doctores | 1 | En la fila del doctor, donde hoy está «Horario» | No (es un enlace) |
   | Vista previa de la plantilla | 1 | En el diálogo «Escribir primero» de Contactos y en la Bandeja | No |
   | Tarjeta «Color de acento» | 1 | Apariencia, solo para el propietario | No |
   | «Quién atiende la respuesta» | 2 | En el diálogo «Escribir primero» de Contactos | No |

3. **Permisos sin cambios.** Quién edita el horario de quién, quién puede
   escribir primero y quién cambia la marca siguen siendo los de hoy. Esta
   spec no le da a nadie algo que no podía hacer, con una excepción escrita:
   K4.
4. **El guardarraíl del Laboratorio no se toca.** Una conversación de prueba
   nunca envía una plantilla real.
5. **Sin migración, sin variables de entorno, sin dependencias nuevas.**
6. **El CRM no trae agente.** Nada de esta spec decide qué contesta el
   agente. Lo único que cambia hacia el cerebro es un dato más en
   `/api/bot/context`, opcional y documentado en `docs/openapi.json`
   (Entrega 2).
7. **Nea no se toca desde este repositorio.** Su cambio va por
   [nea.md](nea.md), en su proyecto. Lo único de Nea que vive aquí es la
   imagen fijada en `integraciones/nea/Dockerfile`.
8. **Repositorio público.** Ni nombres de personas, ni teléfonos, ni textos de
   conversaciones reales en el código, las pruebas o los documentos.
9. **Cada entrega se sostiene sola.** La rama de la Entrega 1 no contiene
   nada de A ni de X; la Entrega 2 no cambia nada de H ni de M.

## Fuera de alcance

- Crear el contacto y escribirle en un solo paso, el prefijo del teléfono y
  los botones de la lista de Contactos (el dueño eligió solo la vista previa).
- Guardar en el CRM el significado de cada hueco, o el encabezado, el pie y
  los botones de las plantillas.
- Cambiar quién atiende al enviar una plantilla desde la Bandeja.
- Que recepción pueda abrir conversaciones nuevas (D6).
- Deshacer la toma de una conversación cuando Meta rechaza la plantilla
  enviada con «Yo» (A15).
- Un color de acento por persona, o más de un color.
- Mover el nombre, la moneda o el favicon fuera de Marca.
- Cualquier cambio en el motor de la agenda o en cómo se calcula un hueco.
- Comprobar desde el CRM si el cerebro conectado lee `plantillasEnviadas` (el
  `/health` del cerebro no declara capacidades).

## Decidido por el dueño

31 de diciembre de 2026.

- **D1.** El lugar único es Citas → «Disponibilidad». El horario de la semana
  se edita ahí, al lado del calendario. Configuración → Doctores conserva
  nombre, especialidades y cuenta, con un atajo a la disponibilidad de ese
  doctor.
- **D2.** De Contactos, solo la vista previa de la plantilla rellenada (huecos
  con nombre, el nombre de la persona puesto cuando encaja, y el mensaje como
  lo va a leer).
- **D3.** Quién atiende: «Agente» por defecto, con opción «Yo». Solo en
  Contactos; las plantillas de la Bandeja siguen como hoy.
- **D4.** El color de acento pasa a Apariencia. Es uno solo. Marca conserva
  nombre, moneda y favicon, con una indicación de dónde quedó el color.
- **D5.** «Quién atiende» sale **junto con** la versión de Nea que lee la
  plantilla enviada: el agente no contesta a ciegas ni un día. De ahí las
  [dos entregas](#dos-entregas).
- **D6.** Recepción sigue sin poder abrir una conversación nueva, con
  cualquiera de las dos opciones (A11).
- **D7.** La Bandeja lleva la misma vista previa de la plantilla (P8). Ahí no
  se añade «Quién atiende».
- **D8.** (Respondida en el proyecto de Nea, 31 de diciembre de 2026.) En su
  primera respuesta después de una plantilla, el agente dice en una frase
  corta que es el asistente virtual del negocio y contesta en el mismo
  mensaje; no saluda desde cero ni se vuelve a presentar después.
- **D9.** (Ídem.) El agente puede contestar con lo que dice la plantilla (un
  precio, una fecha) aunque no esté en el conocimiento del negocio: ese texto
  lo envió el propio negocio.

## Decidido por Claude (corregibles)

- **K1. La hoja reutiliza el editor de hoy**, con los mismos textos y nombres
  de los controles, en vez de un editor nuevo. Tamaños: pantalla completa por
  debajo de 800 px; 460 px encima del borde derecho entre 800 y 1279 px; una
  columna fija al lado del calendario desde 1280 px.
- **K2. Las ausencias salen del editor.** El bloque «No atiende» del panel
  muestra las de los tres meses visibles; el editor mostraba todas las futuras.
  Para ver una más lejana se avanza el calendario.
- **K3. Los doctores inactivos se abren por enlace** (desde la fila de
  Doctores), no desde la lista de «Disponibilidad», que sigue mostrando solo
  activos. No se le preguntó al dueño. La alternativa es exigir activarlo
  primero, y entonces empieza a ofrecerse con el horario que tenga.
- **K4. «Yo» toma una conversación existente que nadie lleva.** Hoy, escribir
  primero a alguien con una conversación vieja que nadie lleva da `403` hasta
  tomarla en la Bandeja. Con la opción «Yo», el CRM la toma y envía, si quien
  envía puede asignar. Es lo que «Yo» promete. No se le preguntó al dueño. La
  alternativa es mantener el `403` de hoy.
- **K5. El primer nombre**, no el nombre completo, rellena «Nombre de la
  persona» (usa `primerNombre`, que ya usan las respuestas rápidas). No se le
  preguntó al dueño; se puede cambiar a mano en cada envío.
- **K6. El campo del nombre se reconoce por el saludo**: el primer hueco que
  va justo después de «hola», «buenos días», «estimado/a»… Si la plantilla no
  saluda así, todos los huecos son «Dato N».
- **K7. «El agente puede contestar»** se decide con lo que el CRM ya sabe sin
  salir a la red: hay cerebro configurado, el interruptor del Agente está
  encendido y la persona no tiene el agente en pausa. No se consulta la salud
  del cerebro en ese momento.
- **K8. Sin `atiende`, la ruta se comporta como hoy** («Yo»), para no cambiar
  los guiones ni las integraciones que ya la llaman. El «por defecto: Agente»
  es del formulario.
- **K9. Volver al agente una conversación propia se hace en dos pasos**
  (enviar y luego devolver), con las funciones que ya existen. Si el segundo
  falla, la plantilla ya salió y la conversación sigue con quien envió; el
  formulario lo dice (A6).
- **K10. `plantillasEnviadas` no depende de si el agente ya contestó** (31 de
  diciembre de 2026; reemplaza la decisión anterior, que lo cortaba en el
  último mensaje del agente). La única regla: como mucho 3; nunca de hace más
  de 30 días; la más vieja primero. El porqué: el cerebro no guarda el texto.
  Con el corte solo lo veía en su primera respuesta, y si la persona
  preguntaba dos mensajes después por un detalle de lo ofrecido, el agente ya
  no sabía qué le había dicho el negocio. El cerebro lee el campo en cada
  turno.
- **K11. Solo el propietario ve la tarjeta del color**, porque es quien puede
  cambiar la marca hoy.
- **K12. La ruta de la marca acepta cambios parciales** (solo el color, solo
  el nombre…), para que Apariencia y Marca no se pisen. Enviar los tres juntos
  sigue valiendo.
- **K13. El formulario le dice al servidor qué situación vio** (`situacion`).
  Si al enviar ya no es esa, el servidor no envía (A9). Así el aviso no
  depende de una carrera de milisegundos.

## Preguntas abiertas

Ninguna. Las tres que decidían el alcance las respondió el dueño (D5, D6,
D7). K3, K4 y K5 no se le preguntaron: son decisiones de Claude y siguen
siendo corregibles.

## Enmiendas a otras specs

- **075 · D1–D4.** El editor del horario de la semana ya no tiene página
  propia: vive en la hoja de «Disponibilidad». Las ausencias (D3) se crean y
  se quitan solo desde «Disponibilidad».
- **075 · P3.** «Mi disponibilidad» ya no lleva a
  `/bookings/disponibilidad/semana`: abre la hoja en la misma pantalla.
- **078 · L5.** «Cada semana» sigue de solo lectura, pero «Editar horario
  semanal» abre la hoja en vez de cambiar de página.
- **078 · U4.** El editor semanal ya no tiene lista de ausencias ni «Agregar
  ausencia»; `?accion=no-atiende` sigue abriendo el formulario.
- **078 · X1, X2.** «Copiar horario de…» y «Copiar a…» siguen iguales, ahora
  dentro de la hoja.
- **078 · contrato § 2.2.** `editarSemanal` cambia de valor y `profesional`
  gana `activo` ([contrato § 1](contracts/ajustes-piloto.md#1-disponibilidad--entrega-1)).
- **Alta manual (`start-conversation`).** La ruta gana un `GET` y los campos
  opcionales `atiende` y `situacion`
  ([contrato § 2](contracts/ajustes-piloto.md#2-escribir-primero--entrega-2)).
- **036 · contrato del cerebro.** `/api/bot/context` gana
  `conversation.plantillasEnviadas`
  ([contrato § 3](contracts/ajustes-piloto.md#3-contexto-del-cerebro--entrega-2)).

# 077 — Encargo para el proyecto Nea

Este archivo es el objetivo de un agente que trabaja **en el repositorio de
Nea** (`sramzz/nea-agent`), no en el del CRM. Nea no se edita desde el
repositorio del CRM.

Son siete cambios pequeños del **chasis** (valen para cualquier negocio) y
una prueba que fija algo que ya funciona. Ninguno añade vocabulario de un
sector: se dice «la persona», «el servicio», «quien atiende».

Las referencias son a `main` del fork en `ae2677c` (`v2.1.0-fork.4`), leído
el 29 de diciembre de 2026. Los números de línea orientan; busca por el
nombre de la función.

Si otra spec del CRM (078, 079, 080) trae su propio encargo, va **en la
misma versión**: una sola imagen con todo.

## El caso donde apareció

En una instancia con diez servicios, una persona pidió una cita de un
servicio y quedó agendada con otro: dos veces, con el primero y con el
último de la lista. En las dos, lo que el agente le dijo a la persona era lo
correcto; lo que reservó, no. En la misma semana el agente preguntó dos
veces si confirmaba una cita, y trató a una persona de «tú» y de «usted» en
el mismo mensaje.

## Por qué pasa (leído en el código de Nea)

1. **El modelo tiene que mandar un identificador que nunca vio junto a un
   nombre.** `_lineas_servicios` (`app/prompt.py`) escribe los servicios
   por nombre, sin `id`. `con_servicios` (`app/tools.py`) declara
   `servicio_id` como una lista cerrada de `id`, sin nombres. La tabla que
   une las dos cosas (`_servicios_para_llm`) solo viaja en las respuestas de
   error. `resolver_servicio` aceptaría el nombre exacto, pero la lista
   cerrada no deja que el modelo lo mande.
2. **El modelo ofrece horas sin saber de qué servicio son.** El CRM lo dice
   en la respuesta (`query.servicio`), y `_propose_slots` no lo pasa al
   modelo.
3. **La confirmación fija no nombra el servicio.** `finalize_reply` escribe
   «Listo, tu cita quedó confirmada para …» con el horario; `_quien_y_donde`
   toma de la respuesta quién atiende y dónde, y no el `servicio.name` que
   viene al lado.
4. **Nea no recuerda el servicio de lo que ofreció.** Su tabla
   `offered_slots` (`app/db.py`, `OfferedSlot` en `app/state.py`) guarda
   hora y etiqueta. Si el modelo vuelve a consultar sin `servicio_id` (la
   persona pide otro día), el CRM contesta con el servicio predeterminado y
   reemplaza la oferta.
5. **La segunda pregunta la provoca una guarda.** El modelo propone un
   horario y pregunta si lo agenda, sin mencionar los recordatorios. Cuando
   la persona dice que sí, `_falta_aviso_de_recordatorios` devuelve
   `avisa_recordatorios_primero`, y el modelo tiene que dar el aviso y
   preguntar otra vez.
6. **Los textos fijos hablan de «tú».** Si el perfil del negocio pide
   «usted» (o el modelo cambia de trato por lo que escribió la persona), el
   mensaje sale con las dos formas. Son siete textos: en `finalize_reply`
   («Listo, tu cita quedó confirmada para…», «Listo, tu cita quedó movida
   para…», «El enlace de la videollamada te llegará por aquí en un
   momento.», dos veces); en `app/recordatorios.py`, `linea_de_aviso` («Te
   llegarán recordatorios…») y las dos frases de `linea_de_confirmacion`; y
   `ACUSE_TRASPASO` en `app/turn.py`.

## Lo que el CRM añade (y el contrato en que te apoyas)

Contrato completo: [contracts/correcciones-piloto.md](contracts/correcciones-piloto.md).
Todo es aditivo. Resumen:

- `GET /api/bot/context` → cada elemento de `booking.servicios` trae
  `especialidad`: `{ id, name }` o `null`. El mismo `name` aparece en la
  `description` de quienes la tienen (`booking.agendas`).
- `GET /api/bot/context` → `booking.ofertaVigente`:
  `{ servicio: { id, name, durationMinutes } }` o `null`: de qué servicio
  son las horas que esa conversación tiene ofrecidas ahora.
- `POST /api/bot/bookings` acepta `servicioId` opcional. Si es distinto del
  de la oferta: `409` con `error.code = "servicio_distinto"` y `slots` (lo
  que sí está ofrecido). No se crea la cita.

**Regla de compatibilidad, obligatoria:** Nea debe funcionar igual contra un
CRM que **no** tiene nada de esto. Sin `especialidad` y sin `ofertaVigente`
se comporta como hoy; un `servicioId` de más en el cuerpo de reservar lo
ignora un CRM anterior. Y debe seguir funcionando contra un CRM sin la 075
(sin `booking.servicios`): ahí el prompt y las herramientas quedan
**idénticos** a los de hoy.

## Qué debe hacer Nea

### N1 · El identificador, junto al nombre

- **Dónde**: `_lineas_servicios` en `app/prompt.py`; `con_servicios` en
  `app/tools.py`.
- **Cambio**: en la línea «SERVICIOS que se agendan aquí», cada servicio
  lleva su `id` (por ejemplo `Nombre [id: srv_…] (30 min; descripción)`), y
  si el contexto trae `especialidad`, su nombre (`… lo atiende: <name>`). La
  descripción de `servicio_id` en `con_servicios` lista los pares
  `id = nombre`. La lista cerrada de `id` se queda.
- **Por qué es del chasis**: Nea le pide al modelo un dato que no le
  enseñó. Pasa con cualquier catálogo de más de un servicio.
- **Prueba** (`tests/test_servicios_075.py`): con tres servicios en el
  contexto, el prompt contiene cada `id` al lado de su nombre, y la
  descripción de `servicio_id` contiene los tres pares. Sin
  `booking.servicios`, el prompt y el catálogo de herramientas son
  idénticos a los de hoy.
- **Hecho cuando**: esas dos pruebas pasan y ninguna de las de hoy cambia.

### N2 · El servicio, en el resultado de `propose_slots`

- **Dónde**: `_propose_slots` en `app/tools.py` (y `_lineas_servicios` para
  la instrucción).
- **Cambio**: cuando la respuesta del CRM trae `query.servicio`, el
  resultado que ve el modelo lleva `servicio: { id, nombre, minutos }`. La
  instrucción del prompt dice: al ofrecer horarios, nombra el servicio
  («para <nombre>»); si no es lo que la persona pidió, vuelve a consultar
  con el `servicio_id` correcto antes de ofrecer nada.
- **Por qué**: el modelo no puede detectar que consultó el servicio
  equivocado si nadie le dice cuál consultó.
- **Prueba** (`tests/test_servicios_075.py`): con un CRM de mentira que
  responde `query.servicio`, el resultado de la herramienta lo trae; sin
  `query.servicio`, el resultado es el de hoy.
- **Hecho cuando**: las dos pasan.

### N3 · El servicio, en la confirmación fija

- **Dónde**: `_quien_y_donde` y `finalize_reply` en `app/tools.py`.
- **Cambio**: si la respuesta de reservar (o de mover) trae `servicio.name`,
  la confirmación lo nombra. Texto en N7. Sin `servicio`, la frase de hoy
  (ya sin trato).
- **Por qué**: lo que queda escrito sobre la cita lo debe decir el código,
  con el dato que devolvió el CRM, no el modelo.
- **Prueba** (`tests/test_confirmacion_y_horarios.py`): reservar con
  `servicio: { name: "X" }` en la respuesta → el texto final contiene «X»;
  sin `servicio` → no contiene paréntesis vacíos ni «None».
- **Hecho cuando**: las dos pasan.

### N4 · El servicio de la oferta se conserva

- **Dónde**: `_propose_slots` en `app/tools.py`; el contexto llega por
  `get_context` (`app/crm.py`).
- **Cambio**: si el modelo llama a `propose_slots` **sin** `servicio_id` y
  el contexto trae `booking.ofertaVigente.servicio.id`, Nea consulta con ese
  `id`. Un `servicio_id` explícito del modelo siempre gana. Sin
  `ofertaVigente` (CRM anterior, o `null`), lo de hoy.
- **Por qué así**: evita un cambio de esquema en Nea (`offered_slots` no
  guarda servicio) y usa la única fuente que no se desincroniza: lo que el
  CRM tiene ofrecido.
- **Prueba** (`tests/test_servicios_075.py`): contexto con
  `ofertaVigente` de «B» y llamada sin `servicio_id` → `consultar_huecos`
  recibe el `id` de «B»; con `servicio_id` de «C» → recibe el de «C»; sin
  `ofertaVigente` → no recibe ninguno.
- **Hecho cuando**: las tres pasan.

### N5 · Decirle al CRM qué se reserva

- **Dónde**: `con_servicios` y `_book_session` en `app/tools.py`;
  `create_booking` en `app/crm.py`.
- **Cambio**: la herramienta `book_session` gana un parámetro opcional
  `servicio_id` (la misma lista cerrada y los mismos pares `id = nombre` que
  en `propose_slots`; solo existe cuando el contexto trae
  `booking.servicios`). La instrucción: «al reservar, pasa el `servicio_id`
  del servicio que le dijiste a la persona». Nea lo manda al CRM como
  `servicioId`; si el modelo no lo pasa, **no manda el campo** (mandar el de
  la oferta no comprobaría nada: siempre coincidiría). Si el CRM responde
  `409 servicio_distinto`, el modelo recibe un error que dice: «ese horario
  era de otro servicio: vuelve a consultar con el servicio correcto y ofrece
  esas horas» (más `slots`). No se reintenta la misma reserva y **no** se le
  dice a la persona que quedó agendada.
- **Por qué**: la guarda del CRM compara lo que el agente **dice** reservar
  con lo que tiene ofrecido. Solo sirve si el dato sale de la intención del
  modelo, no de la respuesta del CRM.
- **Prueba** (`tests/test_servicios_075.py`): `book_session` con
  `servicio_id` de «B» → `create_booking` manda `servicioId` de «B»; sin
  `servicio_id` → el cuerpo no lleva `servicioId`; un `409
  servicio_distinto` del CRM de mentira llega al modelo como error con ese
  texto y el turno no afirma una cita; sin `booking.servicios`, el esquema
  de `book_session` es idéntico al de hoy.
- **Hecho cuando**: las cuatro pasan.

### N6 · Una sola pregunta

- **Dónde**: donde se arma el texto final del turno (`finalize_reply` en
  `app/tools.py`), `linea_de_aviso` en `app/recordatorios.py`, y la marca
  `recordatorios_avisados` (se calcula en `app/turn.py`).
- **Cambio**: en el turno en que el modelo ofrece horarios
  (`propose_slots` devolvió horas), si los recordatorios están activos, la
  persona no los rechazó y el aviso aún no se dijo en la conversación, **el
  código** añade la línea del aviso al final del mensaje. Así, cuando la
  persona acepta, la guarda `_falta_aviso_de_recordatorios` ya está
  satisfecha. La guarda se queda como red de seguridad.
- **Por qué**: «lo que el modelo olvide decir, el código lo dice» ya es la
  regla de `linea_de_confirmacion`. Aquí el olvido cuesta una pregunta
  repetida.
- **Prueba** (`tests/test_recordatorios_070.py`): un turno que ofrece horas
  termina con la línea del aviso **una** vez; el turno siguiente, con la
  persona aceptando, reserva sin `avisa_recordatorios_primero`; con los
  recordatorios apagados, o ya avisados, no se añade nada.
- **Hecho cuando**: las tres pasan.

### N7 · Textos fijos sin trato

- **Dónde**: `finalize_reply` (`app/tools.py`), `linea_de_aviso` y
  `linea_de_confirmacion` (`app/recordatorios.py`), `ACUSE_TRASPASO`
  (`app/turn.py`).
- **Cambio**: ningún texto fijo que lea la persona lleva «tú» ni «usted»:
  ni pronombres ni verbos conjugados hacia ella. Propuesta (el proyecto Nea
  puede ajustar la redacción si conserva la regla):

  | Hoy | Propuesta |
  |---|---|
  | «Listo, tu cita quedó confirmada para {label}.» | «Listo, la cita quedó confirmada para {label}.» · con servicio: «Listo, la cita de {servicio} quedó confirmada para {label}.» |
  | «Listo, tu cita quedó movida para {nuevo}.» | «Listo, la cita quedó movida para {nuevo}.» · con servicio: «Listo, la cita de {servicio} quedó movida para {nuevo}.» |
  | «El enlace de la videollamada te llegará por aquí en un momento.» | «El enlace de la videollamada llegará por aquí en un momento.» |
  | «Te llegarán recordatorios por WhatsApp {tiempos}.» | «Llegarán recordatorios por WhatsApp {tiempos}.» |
  | «Te llegarán recordatorios por WhatsApp {tiempos} de tu cita.» | «Llegarán recordatorios por WhatsApp {tiempos} de la cita.» |
  | «Como me pediste, no te llegarán recordatorios de esta cita.» | «No se enviarán recordatorios de esta cita.» |
  | «Dame un momento: una persona de nuestro equipo te atiende en breve.» | «Un momento: una persona de nuestro equipo continúa esta conversación en breve.» |

  Cuidado: `rechazo_creible` y la detección de `recordatorios_avisados`
  buscan la palabra «recordatorio» en el texto. Las frases nuevas la
  conservan.
- **Por qué es del chasis**: el trato lo fija el perfil de cada negocio. Un
  texto del chasis con trato propio contradice a medio mundo.
- **Prueba** (archivo nuevo o `tests/test_confirmacion_y_horarios.py`): una
  prueba recorre los textos fijos (con valores de ejemplo) y falla si alguno
  casa con `\b(tú|tu|tus|te|ti|contigo|usted|ustedes|le|su|sus|dame|pediste)\b`
  sin distinguir mayúsculas.
- **Hecho cuando**: esa prueba pasa y las pruebas que comparan los textos
  antiguos se actualizan.
- **Nota**: esto se pidió ya el 7 de diciembre; en `main` (`fork.4`) los
  textos siguen de «tú».

### N8 · Sin servicio claro, el predeterminado (ya es así)

- **Dónde**: `_lineas_servicios` (la instrucción ya lo dice) y
  `_propose_slots`.
- **Cambio**: ninguno de comportamiento. Con N4, el orden queda: lo que diga
  el modelo → la oferta vigente → nada (el CRM usa el predeterminado).
- **Prueba** (`tests/test_servicios_075.py`): sin `servicio_id` y sin
  `ofertaVigente`, `consultar_huecos` no recibe servicio; el prompt sigue
  diciendo que ante la duda se usa el `[predeterminado]`.
- **Hecho cuando**: pasa.

## Lo que no cambia

- El resto del contrato `/api/bot/*`. Mover una cita (`PATCH`) no lleva
  `servicioId`.
- La guarda de los recordatorios y `linea_de_confirmacion` (salvo su
  redacción).
- La regla de que el modelo solo reserva horas ofrecidas.
- El esquema de la base de Nea.

## Antes de empezar, si puedes

Los registros de las dos conversaciones del caso (los tiene quien opera la
instancia): confirmar que el modelo mandó un `servicio_id` válido pero
equivocado. Si muestran otra cosa (por ejemplo, que no mandó ninguno y aun
así no se usó el predeterminado), avisa antes de construir N1: la causa
sería otra.

## Al terminar, informa

- Enlace al PR y etiqueta de la imagen publicada (se espera
  `2.1.0-fork.5`), con su digest `sha256`.
- Por cada punto N1–N8: la prueba que lo cubre y su resultado.
- Qué se probó contra un CRM sin la 077 y contra uno sin la 075.
- Cualquier cosa del contrato que haya resultado ambigua.

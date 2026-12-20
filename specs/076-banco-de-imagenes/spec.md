# 076 — Banco de imágenes

**Estado**: implementada y verificada sin manos (20 de diciembre); faltan
las tareas del dueño O01–O04 (unir, encargo de Nea, desplegar, fotos reales)
· **Ciclo**: completo (spec → plan → tareas)
· **Rama**: `076-banco-de-imagenes`, que ya existe, lleva estos documentos e
incluye la 072 (Q01 lo comprueba; `codex/coolify-deploy` aún no tiene la
072: ver O01)
· **Sale con el piloto de Oral 10**, junto con la [075](../075-agenda-por-profesional/spec.md).
No depende de ella: se puede construir en paralelo.

## El problema

Un paciente escribe «¿tienen fotos de cómo queda el diseño de sonrisa?». Hoy
el agente solo puede contestar con texto. Recepción tiene las fotos en el
celular y las manda a mano, cuando puede.

## Lo que se construye

Un **banco de imágenes** dentro de la pantalla Agente. Las imágenes se agrupan
en **álbumes** (uno por servicio o por tema: «Diseño de sonrisa», «Ortodoncia»,
«La clínica»). Con la herramienta **«Enviar imágenes»** encendida, el agente
sabe qué álbumes hay y le pide al CRM que mande imágenes de uno. El CRM las
envía por WhatsApp; el agente nunca toca el archivo ni el token.

## Palabras

| En pantalla | En el código | En el contrato del cerebro |
|---|---|---|
| Álbum | `album` | `albumes[]`, `albumId` |
| Imagen | `imagen` | `enviadas[]`, `imagenId` |
| Pie (el texto bajo la imagen) | `pie` | `pie` |
| Cuándo enviarlas | `cuando` | `cuando` |

## Historias y criterios

### El banco (lo lleva quien edita el conocimiento del agente)

| ID | Historia | Resultado observable |
|---|---|---|
| B1 | Como propietario quiero agrupar las imágenes por servicio. | En Agente → Imágenes creo un álbum con nombre («Diseño de sonrisa») y un texto «Cuándo enviarlas» («Cuando pregunten por resultados o por el antes y después»). Dos álbumes no se llaman igual. Hasta 20 álbumes. |
| B2 | Como propietario quiero subir imágenes a un álbum. | Arrastro o elijo varias a la vez. Se aceptan JPEG, PNG y WebP de hasta 5 MB (el límite de WhatsApp). Cada una rechazada dice por qué. Hasta 30 por álbum. |
| B3 | Como propietario quiero dejar constancia de que puedo compartirlas. | Para subir hay que marcar «Tengo permiso para compartir estas imágenes con clientes». Queda guardado quién las subió y cuándo. Sin la casilla, no sube. |
| B4 | Como propietario quiero escribir lo que el paciente lee bajo cada imagen. | Cada imagen tiene un pie opcional («Diseño de sonrisa, 8 carillas, 2 semanas»). Sale tal cual como texto de la imagen en WhatsApp. |
| B5 | Como propietario quiero decidir cuáles salen primero. | Las imágenes de un álbum tienen orden; las muevo arriba o abajo. El agente manda primero las de arriba. |
| B6 | Como propietario quiero dejar de enviar algo sin perderlo. | Un álbum se pausa («No enviar») y se reanuda. Una imagen se borra del todo: las copias ya enviadas siguen en sus chats. Borrar un álbum borra sus imágenes, tras confirmar. |

### El agente

| ID | Historia | Resultado observable |
|---|---|---|
| E1 | Como paciente quiero ver fotos cuando las pido. | Con la herramienta «Enviar imágenes» encendida, el agente manda de 1 a 3 imágenes del álbum que corresponde, cada una con su pie. Llegan como imágenes normales de WhatsApp. |
| E2 | Como paciente no quiero recibir la misma foto dos veces. | En una conversación, el CRM manda primero las que esa persona no ha recibido en los últimos 30 días. Si ya las recibió todas, no manda nada y el agente se lo dice. |
| E3 | Como negocio no quiero que el agente inunde un chat. | Como máximo 3 imágenes por petición y 10 por conversación cada 24 horas. Al llegar al tope, el agente recibe un error con el motivo y lo explica con sus palabras. |
| E4 | Como operador quiero ver lo que el agente mandó. | Las imágenes quedan en el hilo, marcadas como enviadas por la IA, igual que un adjunto mandado a mano. |
| E5 | Como propietario quiero apagarlo sin borrar nada. | «Enviar imágenes» es una herramienta del perfil del agente. No se enciende sola: un perfil que nunca la activó la tiene apagada. («Cargar el rol» enciende todas las herramientas, también esta, como ya pasa hoy con las demás.) Apagada, el agente no recibe la lista de álbumes y el envío responde `herramienta_apagada`. |
| E6 | Como negocio quiero las mismas guardas de siempre. | El agente no manda imágenes si una persona tomó el chat, si la ventana de 24 h está cerrada, o si el canal no admite adjuntos (Instagram, Messenger, TikTok hoy). En una conversación del Laboratorio no sale nada a WhatsApp: queda una línea de texto que dice qué imagen se habría enviado. |

### Nea

| ID | Historia | Resultado observable |
|---|---|---|
| N1 | Como cerebro quiero saber qué imágenes hay sin verlas. | `GET /api/bot/profile` trae `imagenes.albumes` (id, nombre, cuándo, cuántas) solo si la herramienta está encendida y hay al menos un álbum activo con imágenes. |
| N2 | Como cerebro quiero pedir un envío con una sola llamada. | `POST /api/bot/images` con la conversación, el álbum y cuántas. La respuesta dice cuáles salieron, con su pie, y cuántas nuevas quedan. |

## Reglas

1. **El agente solo manda imágenes del banco.** Nunca una URL, nunca un
   archivo que le pase el cerebro, nunca una imagen que envió un paciente.
2. **El archivo no sale del CRM** salvo hacia WhatsApp. El cerebro recibe
   nombres y pies, no binarios ni enlaces.
3. **El tipo de archivo se decide por sus bytes**, no por lo que diga el
   navegador.
4. **Una imagen de prueba nunca llega a WhatsApp** (regla del Laboratorio).
5. **Multi-tenant**: todo con `organization_id` y `scoped()`.
6. **Nada de terceros**: las imágenes viven donde ya viven los adjuntos
   (`MEDIA_DIR`, o el bucket propio si la instancia lo usa).

## Fuera de alcance

- Que **el operador** elija una imagen del banco desde el compositor del chat.
  Hoy puede pegar o arrastrar una imagen; el selector del banco sería una
  tarea posterior, pequeña.
- **Videos, PDF y catálogos.** Solo imágenes.
- **Recortar, comprimir o editar** imágenes. Se envían como se subieron.
- **Enlazar un álbum con un tipo de cita de la 075.** El álbum se reconoce por
  su nombre y su «Cuándo enviarlas»; así sirve también para lo que no es un
  tipo de cita (la clínica, el equipo, cómo llegar) y no obliga a esperar a la
  075.
- Que el agente **elija una imagen concreta** dentro del álbum. Elige el álbum
  y cuántas; el orden lo pone el negocio.
- Estadísticas de qué imágenes se envían más.

## Decidido por el dueño

1. Un banco de imágenes **por servicio**, para que el agente las comparta
   cuando el paciente pida fotos.
2. **Sale con el piloto** y se puede trabajar en paralelo con la 075.
3. Nea sigue siendo de propósito general: recibe álbumes como dato, sin nada
   propio de clínicas.

## Decidido por Claude (corregibles)

- **Álbumes libres, no atados a los tipos de cita** (ver Fuera de alcance).
- **Sin bandera de despliegue.** Es parte del conocimiento del agente, no usa
  ningún tercero y se gobierna con una herramienta optativa del perfil,
  como «Identificar la sede» y «Solicitar reparto».
- **El agente manda sin pedir permiso a recepción.** Es lo que pidió el dueño;
  el freno son los topes (3 por petición, 10 por conversación al día) y que
  solo existe lo que el negocio subió.
- **Casilla de permiso obligatoria al subir.** Un «antes y después» muestra a
  un paciente. El CRM no puede saber si hay autorización; deja constancia de
  quién dijo que sí. La autorización del paciente es responsabilidad de la
  clínica.
- **No repetir en 30 días** por conversación. Pasado ese tiempo, se pueden
  volver a enviar.
- **Cada envío guarda una copia** del archivo junto al mensaje, igual que un
  reenvío de hoy. Es lo más simple y lo más seguro (borrar una imagen del
  banco no rompe los chats). Cuesta disco: ver riesgos en el plan.
- **En el Laboratorio, texto en lugar de imagen**: «🖼 Imagen del álbum
  «Diseño de sonrisa»: 8 carillas, 2 semanas». El juez del Laboratorio solo lee texto. Hoy ninguna persona del
  Laboratorio pide fotos, así que esto es sobre todo una guarda; añadir una
  persona que las pida sería una tarea aparte.
- **Límites**: 20 álbumes, 30 imágenes por álbum, nombre de 60 caracteres,
  «Cuándo enviarlas» y pie de 300.
- **Quién lo administra**: quien ya puede editar el conocimiento del agente
  (`agente.conocimiento.editar`).
- **Cuando un envío falla a medias** (decidido el 20 de diciembre en la
  revisión; lo confirma el dueño): tras cualquier fallo no se intenta la
  siguiente imagen; una imagen que Meta no confirmó a tiempo cuenta como
  enviada (pudo haber llegado: no se repite); y en cuanto sale una imagen,
  el cerebro recibe 200 con lo que salió. Detalle en
  [plan § 6](plan.md#cuando-meta-no-contesta-072).

## Enmiendas a otras specs

- **034** (roles como datos): herramienta nueva `imagenes`, optativa.
- **035** (contrato del cerebro): `GET /api/bot/profile` gana el bloque
  opcional `imagenes`; ruta nueva `POST /api/bot/images`.
- **Adjuntos** (lo que el código llama «008»): `sendMediaMessage` acepta
  `aiGenerated`.

## Para el constructor

[plan.md](plan.md) (arquitectura, modelo de datos, firmas y guiones E2E),
[contracts/banco-imagenes.md](contracts/banco-imagenes.md) (API),
[quickstart.md](quickstart.md) (entorno y datos de prueba), [tasks.md](tasks.md)
(tareas T/Q/O: las `T` y las `Q` las hacen agentes, con pruebas que se
comprueban solas; las `O` son del dueño) y [nea.md](nea.md) (el encargo para
el proyecto Nea).

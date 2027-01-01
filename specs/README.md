# specs/

Especificaciones de Vocero CRM. **Esta carpeta no es el mapa completo del
producto** — y saberlo antes de leerla ahorra una confusión.

## Qué hay aquí

| | Carril | Artefactos |
|---|---|---|
| `001-vocero-core` | Ciclo completo | spec, plan, research, data-model, 5 contratos, tasks, checklist |
| `002-diseno-atlas-white-label` | — | spec + plan |
| `003-paridad-inbox-whatsapp` | — | spec |
| `014-canal-instagram` | Ciclo completo | spec |
| `015-motor-agenda-universal` | Ciclo completo | spec, plan, research, data-model, 2 contratos, quickstart, checklist, tasks + la enmienda constitucional que habilitó los conectores |
| `016-atribucion-capi` | Ciclo completo | spec, plan, research, data-model, 2 contratos, quickstart, checklist, tasks |
| `017-canal-messenger` | Ciclo completo | spec (sobre los cimientos de 014: mismo adaptador-por-canal y bandera) |
| `018-anuncio-de-origen` | Ciclo completo | spec, plan, data-model, tasks (puerto de la spec 212 de Vocero Cloud; enmienda la captura de 016) |
| `019-resultados` | Ligero | spec (puerto de la pantalla Resultados de Vocero Cloud, sin gasto publicitario ni migración) |
| `020-token-ia-ui` | Ligero, con el modelo de datos dentro | spec (puerto de `ai_credentials` de Vocero Cloud, #85: Ajustes → IA, migración aditiva `0015`, sin registro de llamadas) |
| `021-despacho-estandar` | Ciclo completo | spec, plan, data-model, 1 contrato, tasks (#89: el CRM le despacha cada turno al cerebro; puerto del despachador de Vocero Cloud, migración aditiva `0016`) |
| `022-canal-tiktok` | Ciclo completo | spec, plan, tasks (TikTok por Zernio sobre los cimientos de 014 y 017; migración aditiva `0018`; la ventana y los límites pasan a declararse por canal) |
| `023-ajustes-canales` | Ligero | spec (pantalla de Instagram, Ajustes → Estado, la cuenta de Zernio resuelta contra la llave, un secreto de firma para todos los canales y el webhook dado de alta por el CRM; puerto de cuatro arreglos de un CRM de cliente, sin migración) |
| `024-texto-social-ventana-humana` | Ligero | spec (el texto de la IA sale sin formato en redes; la ventana humana de 7 días de Instagram y Messenger pasa a ser una capacidad del canal con una sola puerta; puerto de dos specs de un CRM de cliente, sin migración) |
| `026-eliminar-conversacion` | Ciclo completo | spec, plan, tasks (eliminar una conversación o el contacto entero y pedirle al cerebro que la olvide; puerto de Vocero Cloud #106; sin migración, enmienda el contrato del 021 con el evento `conversation.deleted`) |
| `028-pulido-visual` | Ligero | spec (el compositor solo ofrece lo que el canal manda; bandeja vacía y filtro por canal; «multicanal» en menú, pestaña y entrada; un compositor por conversación) |
| `029-agente-no-calla` | Ligero | spec (el agente incluido contesta saludos y «hola, prueba»; solo calla ante un cierre; recordatorio de formato al final del turno; `pnpm eval:silencios` mide contra el modelo real) |
| `027-importar-contactos` | Ligero, con el modelo de datos dentro | spec (importar un CSV de contactos con vista previa y marcar contactos «sin agente»; puerto de Vocero Cloud #108, migración aditiva `0019`) |
| `030-secreto-zernio-cifrado` | Ciclo completo | spec, plan, tasks (el secreto de firma de Zernio de los tres canales sociales pasa a AES-256-GCM; migración aditiva `0020` y los secretos ya guardados se cifran al arrancar la app) |
| `025-despacho-recuerda` | Ciclo completo | spec, plan, tasks (el despacho anota qué mensajes debe; puerto de Vocero Cloud #111, #116 y #117, migración aditiva `0017`; enmienda el contrato del 021) |
| `046-referencias-2.2` | Exento (estudio) | research (lo que se aprendió de siete CRM y bandejas open source, licencias verificadas, ranking y plan de la 2.2; la elección de Kevin) |
| `047-webhook-a-prueba-de-fallos` | Ciclo completo | spec, plan, tasks (el evento del webhook se guarda antes del 200 y se reintenta si falla; migración aditiva `0023`; enmienda el contrato del webhook: 503 si no se pudo guardar) |
| `048-pwa` | Ligero | spec (Vocero instalable en el celular con la marca de la organización: manifest, iconos PNG con `next/og`, service worker que no guarda nada y botón «Instalar app»; sin Web Push) |
| `049-respuestas-rapidas` | Ciclo completo | spec, plan, tasks (respuestas rápidas con «/» en el compositor, administradas en Ajustes; migración aditiva `0024`) |
| `050-notas-internas` | Ciclo completo | spec, plan, tasks (notas internas en el hilo, en su propia tabla; migración aditiva `0025`; enmienda el contrato SSE con `note.new` y `note.deleted`) |
| `051-borrador-por-conversacion` | Ligero | spec (lo escrito en una conversación vuelve al regresar; en el navegador, se borra al enviar, a los 7 días y al cerrar sesión) |
| `061-diseno-tarjetas` | Ligero | spec (diseño de tarjetas inspirado en la referencia 6: marco, riel de iconos, Bandeja en tarjetas, cliente en burbuja oscura, compositor en cápsula; tema Menta / Noche) |
| `062-apariencia` | Ligero | spec (Ajustes → Apariencia: temas listos, tema propio, letra, tamaño y densidad; predeterminado del negocio y elección por persona) |
| `063-fondo-chat-dibujos` | Ligero | spec (fondo del chat con dibujos a la WhatsApp, con el carnero, el pulpo, el plato de DJ y la diosa de AISHIA; Alto contraste sin dibujos) |
| `064-lista-conversaciones-rapida` | Ligero | spec (la vista previa de la lista usa el índice de `message` y una ráfaga de mensajes recarga la lista una vez por pestaña, no cuatro; menú y Ctrl+K toman la lista de la Bandeja; sin migración) |
| `065-cuenta-de-mensajes` | Ciclo completo | spec, plan, tasks, migrar (el split de Meta de 2026: se guarda también la Cuenta de mensajes, las plantillas se crean y sincronizan ahí y el webhook se registra en las dos; el sync importa `hello_world` y las creadas fuera de Vocero; migración aditiva `0026`) |
| `066-embedded-signup` | Ciclo completo | spec, plan, tasks («Conectar con Meta»: Embedded Signup v4 en Ajustes → WhatsApp con `META_APP_ID` + `META_EMBEDDED_CONFIG_ID` + `META_APP_SECRET`; canje del code, registro del número con PIN, webhook en las dos cuentas; `2388339` en la cuenta de WhatsApp ya no es fatal; sin migración; sin coexistencia) |
| `055-atajos-de-teclado` | Ligero | spec (Ctrl+K para ir a una pantalla o conversación, «?» para la ayuda; Alt+J/K, «/», Alt+R y Alt+N en la Bandeja) |
| `054-eventos-en-el-hilo` | Ligero | spec (cambios de etapa y traspaso a una persona pintados en el hilo, con lo que ya se guarda; `GET …/eventos`) |
| `056-avisos-y-sin-conexion` | Ligero | spec (avisos del sistema con Vocero oculto, sin push; banda «sin conexión» y reconexión del SSE con espera creciente) |
| `059-reenviar-y-deslizar` | Ligero | spec (reenviar cualquier mensaje con `POST …/messages/forward`; en el celular, deslizar para responder y mantener presionado para el menú) |
| `052-filtros-ventana` | Ligero | spec (filtro «Por vencer» con el chip «Vence en…»; enmienda del 2026-10-23: «Todas | No leídas» y un solo botón «Filtrar», sin «Sin responder») |
| [068-roles-sedes-asignacion](068-roles-sedes-asignacion/spec.md) | Ciclo completo | Implementación y ensayos locales. Roles por sede, recepción del número compartido, reparto de oportunidades y traspasos con historial. [Plan](068-roles-sedes-asignacion/plan.md) y [tareas con pruebas de aceptación](068-roles-sedes-asignacion/tasks.md). |
| [069-citas-bajas-edicion](069-citas-bajas-edicion/spec.md) | Ciclo completo | Opciones de Google Meet al reservar, baja de sedes y miembros inactivos y edición desde Agente. [Plan](069-citas-bajas-edicion/plan.md) y [tareas](069-citas-bajas-edicion/tasks.md). |
| [070-recordatorios-de-cita](070-recordatorios-de-cita/spec.md) | Ciclo completo | **Hecha y desplegada.** Recordatorios de cita por WhatsApp con plantilla y variables, aviso al cancelar o mover, sede de la cita y campos aditivos para el cerebro; barrido en proceso ([ADR-003](../docs/adr-003-recordatorios-por-barrido.md)), migración `0046`. [Plan](070-recordatorios-de-cita/plan.md) y [tareas](070-recordatorios-de-cita/tasks.md). |
| [071-chequeo-vital](071-chequeo-vital/spec.md) | Ciclo completo | **Diseño, sin implementar; revisado contra el código el 26 y el 27 de diciembre de 2026.** Chequeo de las partes vitales de cada instancia (¿Vocero responde?, ¿el agente contesta?) visible en Uptime Kuma, que avisa por Telegram. La comprobación de WhatsApp se apoya en la 074, y las tareas las construyen y verifican agentes. [Plan](071-chequeo-vital/plan.md) y [tareas](071-chequeo-vital/tasks.md). |
| [072-robustez-post-070](072-robustez-post-070/spec.md) | Ciclo completo | **Tramo A en producción en Oral 10 desde el 22 de diciembre de 2026; Tramo B sin implementar.** Cabos sueltos de la 070, en dos tramos. El A, antes del piloto: tiempo límite en toda llamada a Meta (un Meta colgado ya no deja tomado el hilo ni detiene el barrido), la ficha del panel atada al contacto a la vista y el contexto del cerebro sin perder la cita. El B, después: guiones E2E que no dependen del orden ni de la hora, y la trampa de foco del diálogo de confirmar. [Plan](072-robustez-post-070/plan.md) y [tareas](072-robustez-post-070/tasks.md). |
| [073-plantillas-al-dia](073-plantillas-al-dia/spec.md) | Ligero | «Actualizar desde Meta» trae también el texto y el identificador de cada plantilla (antes solo estado y categoría) y avisa si cambió su número de variables; sin migración. [Plan](073-plantillas-al-dia/plan.md) y [tareas](073-plantillas-al-dia/tasks.md). |
| [074-revisar-meta](074-revisar-meta/spec.md) | Ligero | Tarjeta «Revisar la conexión con Meta» en Ajustes → WhatsApp: por dónde llegan los mensajes, si se puede enviar, plantillas y nombre para mostrar, solo lectura y sin secretos. [Plan](074-revisar-meta/plan.md) y [tareas](074-revisar-meta/tasks.md). |
| [075-agenda-por-profesional](075-agenda-por-profesional/spec.md) | Ciclo completo | **En producción en Oral 10 desde el 22 de diciembre de 2026; prueba en vivo en verde y aprobada por el dueño el 25.** Doctores, consultorios y tipos de cita: una hora solo se ofrece con un profesional que hace ese servicio y una sala libre; cuenta «Profesional», solicitudes de cambio de horario, pendientes y aviso «otro doctor». Tras la bandera `PROFESIONALES` (exige `AGENDA`). [Plan](075-agenda-por-profesional/plan.md), [modelo](075-agenda-por-profesional/data-model.md), [contrato](075-agenda-por-profesional/contracts/agenda-profesionales.md) y [tareas](075-agenda-por-profesional/tasks.md). [Guía para quien opera](../docs/agenda-profesionales.md) y [guion de pruebas](../tests/e2e/us-profesionales.md). Oral 10 sigue con datos de prueba: faltan los datos reales de la clínica y el cierre a la semana (O04 y O06). |
| [076-banco-de-imagenes](076-banco-de-imagenes/spec.md) | Ciclo completo | **En producción en Oral 10 desde el 22 de diciembre de 2026; prueba en vivo en verde y aprobado por el dueño el 25.** Faltan las fotos reales de la clínica (O04, pasos 2 a 5). Banco de imágenes por álbum (uno por servicio) en la pantalla Agente; con la herramienta optativa «Enviar imágenes», el cerebro pide un envío por `POST /api/bot/images` y el CRM manda de 1 a 3 imágenes con su pie, sin repetir y con tope diario. Sin bandera de despliegue. [Plan](076-banco-de-imagenes/plan.md), [contrato](076-banco-de-imagenes/contracts/banco-imagenes.md) y [tareas](076-banco-de-imagenes/tasks.md). |
| [077-correcciones-piloto-oral10](077-correcciones-piloto-oral10/spec.md) | Ciclo completo | **En producción en Oral 10 desde el 30 de diciembre de 2026, con Nea `2.1.0-fork.5`; falta la prueba en vivo del dueño.** Correcciones tras la revisión del dueño: el agente agendaba un tipo de cita distinto del que decía (la causa está en el cerebro; el CRM añade una guarda y dos datos al contexto), la pantalla que no volvía sola tras una caída de internet y la sesión que se cerraba a los 7 días sin explicar por qué. «Sin asignar» se queda como está, por decisión del dueño. Sin migración. [Plan](077-correcciones-piloto-oral10/plan.md) · [Contrato](077-correcciones-piloto-oral10/contracts/correcciones-piloto.md) · [Tareas](077-correcciones-piloto-oral10/tasks.md) · [Encargo para Nea](077-correcciones-piloto-oral10/nea.md) |
| [078-disponibilidad-por-fecha](078-disponibilidad-por-fecha/spec.md) | Ciclo completo | **En producción en Oral 10 desde el 30 de diciembre de 2026 (commit `f865b66`); faltan la carga de datos de la clínica y la prueba en vivo.** Disponibilidad por fecha para quien atiende pocas veces al mes: calendario de tres meses, varios días a la vez, repetición semanal, «No atiende», consultorio fijo reservado, festivos por negocio, copiar horarios, y agenda abierta hasta 120 días con horas que saltan al primer día con agenda. Migración 0049. [Plan](078-disponibilidad-por-fecha/plan.md) · [Modelo](078-disponibilidad-por-fecha/data-model.md) · [Contrato](078-disponibilidad-por-fecha/contracts/disponibilidad-por-fecha.md) · [E2E](078-disponibilidad-por-fecha/e2e.md) · [Tareas](078-disponibilidad-por-fecha/tasks.md) |
| [079-tipos-de-cita-y-preferencia](079-tipos-de-cita-y-preferencia/spec.md) | Ciclo completo | **En producción en Oral 10 desde el 30 de diciembre de 2026 (commit `f865b66`); faltan la carga de datos de la clínica y la prueba en vivo.** La especialidad contiene tipos de cita (con excepciones por doctor), cada tipo lleva precio, sesiones, consultorios permitidos y puede ocultarse al agente, y la preferencia entre doctores gana orden por especialidad, reparto al azar o por porcentaje, y el motivo a la vista. Migración 0050; se implementa después de la 078. [Plan](079-tipos-de-cita-y-preferencia/plan.md) · [Modelo](079-tipos-de-cita-y-preferencia/data-model.md) · [Contrato](079-tipos-de-cita-y-preferencia/contracts/tipos-de-cita.md) · [E2E](079-tipos-de-cita-y-preferencia/e2e.md) · [Tareas](079-tipos-de-cita-y-preferencia/tasks.md) |
| [080-agendar-desde-la-semana](080-agendar-desde-la-semana/spec.md) | Ciclo completo | **En producción en Oral 10 desde el 30 de diciembre de 2026 (commit `f865b66`); faltan la carga de datos de la clínica y la prueba en vivo.** La semana muestra doctor, consultorio y tipo, se enfoca en un doctor o un consultorio, y desde ahí se agenda a cualquiera (con o sin chat) y se busca hueco. Sin migración; se implementa después de la 078. [Plan](080-agendar-desde-la-semana/plan.md) · [Contrato](080-agendar-desde-la-semana/contracts/agendar-desde-la-semana.md) · [E2E](080-agendar-desde-la-semana/e2e.md) · [Tareas](080-agendar-desde-la-semana/tasks.md) |
| [081-ajustes-piloto-oral10-2](081-ajustes-piloto-oral10-2/spec.md) | Ciclo completo | **Entrega 1 construida y verificada; sin desplegar.** **Entrega 2 construida y verificada; sale junto con la versión de Nea que lee `plantillasEnviadas`.** Segunda ronda de ajustes tras la revisión del dueño, en dos entregas. Entrega 1: el horario de la semana se edita en Citas → «Disponibilidad» (las direcciones viejas redirigen ahí), la plantilla se ve rellenada antes de enviarla, en Contactos y en la Bandeja, y el color de acento se cambia en Apariencia. Entrega 2: al escribir primero se elige quién atiende la respuesta («Agente» por defecto, o «Yo») y el cerebro recibe en su contexto la plantilla enviada; sale junto con la versión de Nea que la lee. Sin migración. [Plan](081-ajustes-piloto-oral10-2/plan.md) · [Contrato](081-ajustes-piloto-oral10-2/contracts/ajustes-piloto.md) · [E2E](081-ajustes-piloto-oral10-2/e2e.md) · [Tareas](081-ajustes-piloto-oral10-2/tasks.md) · [Encargo para Nea](081-ajustes-piloto-oral10-2/nea.md) |

Los tres carriles —ciclo completo, ligero y exento— están definidos en el
[Principio VI de la constitución](../.specify/memory/constitution.md). El
criterio no es el tamaño de la feature: es si toca el **modelo de datos** o un
**contrato publicado**.

Lo que se ve arriba es esa gradación en la práctica, antes de que estuviera
escrita: `001` era el producto entero y llevó el ciclo completo; los siguientes
fueron acotándose.

## Dónde está el resto

Entre `003` y la versión 1.2.0 de la app entraron doce features con
comportamiento observable —la API de servicio para un cerebro externo, bitácora
de etapas, alta manual de prospectos, monto, prioridad, ficha del lead, tema
oscuro, responsividad, plantillas multivariable, envío instantáneo, icono de la
pestaña y versión visible— **sin spec en esta carpeta**. Se implementaron antes
de que el Principio VI tuviera un carril intermedio, y esa es la razón, no una
excusa.

Su comportamiento sí está especificado, en dos sitios mejores que un documento
escrito a posteriori:

- **[`tests/e2e/`](../tests/e2e/)** — el comportamiento observable, con sus
  criterios de aceptación. A diferencia de un spec, estos guiones **se
  ejecutan**: cada uno tiene su `scripts/e2e-*.mjs` o se conduce con Playwright.
  Si el código deja de cumplirlos, se pone rojo.
- **El historial de PRs** — el problema que resolvía cada feature, las
  decisiones de diseño con su motivo, y qué se descartó y por qué.

No se van a escribir specs retroactivos para esas trece. Serían una cuarta copia
de algo ya documentado, y la única que nadie ejecuta: la que envejece hasta
contradecir a las otras tres, con el agravante de estar en la carpeta donde uno
espera encontrar la verdad.

## De aquí en adelante

Toda feature declara su carril **antes** de escribir código y deja su `spec.md`
aquí, ciclo completo o ligero. Un spec escrito después de implementar se marca
como tal en su encabezado: es documentación, no diseño, y confundirlos hace
creer dentro de un año que esas decisiones se tomaron antes de programar.

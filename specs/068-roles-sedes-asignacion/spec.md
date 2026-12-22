# 068 — Roles, sedes y asignación de conversaciones

**Fecha** 2026-12-01 · **Estado** Implementación y verificación local · **Carril** Ciclo completo por cambios de datos, API del cerebro y alcance del SSE. [Plan técnico](plan.md) · [Tareas y guion de QA](tasks.md).

## Qué debe poder hacer el negocio

En el primer lanzamiento hay dos instalaciones independientes. Una atiende desde una sede. La otra atiende tres sedes por un número de WhatsApp compartido. En ambas, el cerebro conectado puede responder a cualquier hora. Cuando hace falta una persona, el CRM debe saber quién puede leer, quién responde ahora y a quién corresponde la oportunidad original. Sin cerebro, el equipo realiza la recepción y la atención manualmente.

Una sede puede representar una sucursal, un almacén o un territorio. Cada sede tiene un equipo predeterminado. Cada contacto puede estar en recepción o tener una sede actual. Conserva un hilo real aunque cambie de sede. Una oportunidad es un episodio comercial dentro de esa relación. Una venta posterior puede originar otra oportunidad.

## Matriz de permisos de lanzamiento

| Acción | Propietario | Supervisor | Operador |
|---|---|---|---|
| Gestionar cuentas, roles, sedes, ámbitos, reglas del número, IA, horarios, cupos y política de reparto | Organización | — | — |
| Buscar y leer hilos y adjuntos | Organización | Sedes autorizadas | Trabajo abierto de su sede y consulta por cliente, incluidas conversaciones de colegas |
| Ver recepción del número y atender para identificar destino | Sí | Con autorización de recepción | Con autorización de recepción |
| Asignar trabajo pendiente o tomar un hilo antes de responder | Sí | En sus sedes | Solo puede entregar su propio trabajo a un colega elegible de su sede o devolverlo al finalizar turno |
| Responder, dejar notas internas en el hilo y pausar o reactivar a la IA | Tras asumir el hilo | Tras asumir el hilo | Como responsable actual |
| Editar el contacto (nombre, notas, ficha, recordatorios, archivar), su etapa, monto y prioridad; ganar o perder una oportunidad | Organización | Contactos de sus sedes | Como responsable actual |
| Cancelar o mover una cita | Organización | Como responsable actual | Como responsable actual |
| Cambiar sede de un cliente ya enrutado | Sí | Requiere acceso a origen y destino | — |
| Ver Resultados y Equipo | Toda la organización | Operación de sus sedes | Sus clientes atendidos, sus oportunidades por etapa, salud agregada de su cola y nombres/disponibilidad de colegas elegibles |

Recepción es un permiso sobre un número. Autoriza aclarar el destino y enrutar la primera vez. El operador con este permiso puede asumir la atención de recepción únicamente en esa cola. El cerebro es un actor de servicio con herramientas habilitadas por el propietario. Puede solicitar enrutamiento inicial y asignación a un grupo permitido. Un cambio posterior de sede requiere la decisión humana de la matriz.

## Historias y criterios de aceptación

1. **US01 · Equipo.** Como propietario quiero dar de alta a una persona con nombre, apellido, credenciales, rol y sede para darle acceso desde el primer turno. Un operador tiene una sede y un supervisor una o más. El propietario ve todas. Cambiar permisos afecta también sesiones abiertas. Un cuarto rol que combine permisos existentes se incorpora mediante el catálogo central y sus pruebas.
2. **US02 · Entrada.** Como cliente quiero indicar el destino una vez para que el equipo correcto me atienda. En un número dedicado se conoce la sede. En uno compartido el propietario configura la pregunta y el mapa de respuestas; varias ciudades pueden llevar a un almacén. Nea usa una respuesta inequívoca ya dada o pregunta. Un valor desconocido queda en Recepción. Con el agente apagado, recepción puede resolverlo. Los siguientes mensajes del cliente conservan su sede.
3. **US03 · Bandeja y trabajo.** Como operador quiero ver «A mi cargo», «Sin asignar» y el trabajo abierto en «Toda la sede», incluso con el buscador vacío. El contador «A mi cargo» muestra mis asignaciones de la sede seleccionada, incluidas las que esperan al cliente. «Cola humana» filtra las pendientes de reparto. Buscar permite consultar además los hilos históricos. Una asignación a otra persona aparece como consulta de solo lectura. Solo el responsable puede escribir o modificar el trabajo. El operador no dispone de cartera filtrable por colega, informes individuales ajenos ni asignación inicial libre. Abrir una URL directa respeta las mismas reglas.
4. **US04 · Relevo de sede.** Como supervisor autorizado en ambas sedes quiero mover un cliente y dejar una nota explícita para dar continuidad. El origen conserva su historial hasta el corte; el destino recibe los datos de contacto, la nota de traspaso y los mensajes futuros. Adjuntos, citas de mensajes, notas, fichas, eventos, vistas previas y notificaciones respetan el corte. Una respuesta desde una pestaña antigua se rechaza antes del envío. Una entrega nunca crea otro hilo real.
5. **US05 · Atención humana.** Como cliente quiero que Nea me avise cuando necesite una persona, incluso fuera de horario. Fuera de horario informa cuándo vuelve a abrir el equipo. En ausencia de responsable confirmado comunica la cola, sin prometer una persona concreta. El handoff pausa las respuestas automáticas. Un fallo de entrega del aviso no pierde el handoff. Si el cerebro falla o está apagado, la atención manual sigue disponible. Aplican las ventanas y plantillas del canal.
6. **US06 · Reparto.** Como responsable de sede quiero elegir «Comisión individual» o «Equipo compartido» y un cupo X positivo. Solo participan miembros autorizados en línea con espacio. En individual se equilibra la oportunidad de recibir clientes entre quienes coinciden en línea. Estar temporalmente al cupo preserva prioridad; estar fuera de línea no genera derecho acumulado. En compartido se elige al elegible con menos conversaciones que requieren acción humana. Los empates rotan. Se atiende primero la espera más antigua. Si todos están al cupo o fuera de línea, el trabajo sigue en «Sin asignar» y se reintenta cuando se libera capacidad.
7. **US07 · Continuidad comercial.** Como representante quiero que cubrir un turno conserve la atribución original. En una oportunidad abierta, el relevo mueve la responsabilidad actual. En una compra nueva puede preferirse al anterior representante si está en su sede, en línea y con cupo; si no, se usa el reparto normal. Una asignación excepcional de una oportunidad nueva también cuenta. «Esperando al cliente» libera cupo. Si vuelve a escribir y el responsable sigue disponible, recupera el trabajo aunque exceda temporalmente X; si está fuera de línea, se busca cobertura. Se registra quién cerró.
8. **US08 · Disponibilidad.** Como operador quiero ponerme en línea y finalizar turno cuando corresponda. Puedo transferir en bloque a un colega disponible o devolver a la cola. La entrega es inmediata y muestra el número de hilos afectados. Si el destino carece de cupo, se informa antes de transferir y puedo elegir la cola. Una desconexión breve conserva el trabajo. Vencida la gracia, se detienen nuevas asignaciones, se marca la disponibilidad por confirmar y se muestran pendientes al supervisor. La última pestaña activa del miembro determina su presencia.
9. **US09 · Demoras.** Como supervisor quiero distinguir un cliente esperando, una petición humana pendiente y una desconexión. El límite inicial es 25 minutos de servicio, configurable por el propietario. Se acumula desde el primer entrante sin respuesta. Un envío aceptado de una persona o del cerebro despeja esa espera; una lectura, una nota o una reasignación la mantienen. El handoff inicia «Pendiente de atención humana» y conserva una espera anterior sin saldar. Un mensaje del agente anunciando el handoff no salda la atención humana. Un traspaso motivado por demora registra «Reasignada por demora». «Por vencer» sigue midiendo la ventana del canal.
10. **US10 · Medición.** Como miembro quiero entender mis cifras. Cada persona que envió una respuesta al cliente cuenta una vez por cliente y período. Si Ana y Luis contestan al mismo cliente, cada uno cuenta uno y la sede cuenta un único cliente. Un eco desde un teléfono compartido salda la espera y cuenta en la sede; sin autor identificado no suma a una persona. Un mensaje exclusivo de Nea no suma atención humana. «Oportunidades recibidas» cuenta altas comerciales asignadas. El embudo personal refleja oportunidades actuales a cargo por etapa.
11. **US11 · Instalaciones existentes.** Como responsable de una instalación quiero actualizar con cuentas y datos previos. Se conservan identidades, IDs, hilos, etapas y atribución conocida. En la instalación de una sede se crea la sede predeterminada. El dueño puede configurar tres sedes antes de abrir la segunda instalación. Los históricos sin autor verificable quedan identificados como tales. Los hilos antiguos resueltos permanecen consultables sin llenar la cola.

## Ajustes de bandeja y agenda tras la prueba de Oral 10

Carril ligero. Una conversación abierta puede carecer de responsable humano mientras la atiende la IA, espera al cliente o está en cola. El operador debe encontrar estos casos en «Sin asignar» y distinguirlos por su estado.

- «Sin asignar» abre y cuenta los hilos abiertos sin responsable humano que la sesión puede leer. Sigue el filtro de sede e incluye los pendientes visibles de Recepción cuando se consultan todas las sedes accesibles. «En atención con IA» identifica los hilos a cargo del agente. «Cola humana» permite ver solo el trabajo pendiente de reparto.
- El encabezado del hilo separa el nombre y los datos del contacto de los controles de atención. En un hilo propio se distingue el estado «A tu cargo» del botón principal «Agendar cita» y de las acciones de espera, cesión y cierre disponibles. En pantallas estrechas los controles se distribuyen en dos columnas.
- Con Agenda activa, una cita real confirmada que aún no ha empezado muestra «Cita agendada» en el encabezado y un icono de calendario con una marca y nombre accesible en la fila de la bandeja. Ambos indicadores aparecen al reservar y desaparecen al cancelar la última cita próxima, sin recargar. El estado se consulta únicamente dentro del tramo activo que la sesión puede leer.
- La cabecera de «Bandeja» separa el ámbito de sede de las vistas de trabajo. «Toda la sede», «A mi cargo» y «Sin asignar» son accesos directos y el activo se distingue visualmente y con teclado. «Cola humana» y «Recepción» aparecen como vistas adicionales según el alcance. Los contadores conservan su cálculo por sede. «Todas», «No leídas» y «Filtrar» siguen actuando sobre la lista de la vista elegida.

**Puerta constitucional.** La bandeja filtra por los tramos ya autorizados. La etiqueta de cita se deriva de Agenda y se actualiza con su evento existente. La visibilidad de las notas internas, las asignaciones, el esquema de datos y los contratos públicos se conservan.

## Límites y decisiones de lanzamiento

Los roles son fijos en v1. El diseño admite nuevos roles que reutilicen permisos y ámbitos. Quedan para otro trabajo el editor de roles personalizados, múltiples equipos por sede, carteras privadas entre compañeros de la misma sede y la integración de productos, importes y liquidación de comisiones. «Comisión individual» solo cambia el reparto de oportunidades.

Un número conectado por instalación cubre ambos lanzamientos. Se soportan sus modos dedicado y compartido. La conexión simultánea de varios números en una instalación tiene dependencias de credenciales, plantillas y transporte que detalla el plan. La pregunta territorial, sus respuestas, los horarios, la zona horaria y el cupo son configuración real de cada negocio. Los valores del [guion de QA](tasks.md#datos-de-prueba) sirven para reproducir pruebas.

## Enmienda — agenda por profesional (075)

La [075](../075-agenda-por-profesional/spec.md) toca tres cosas de esta
especificación, siempre detrás de la bandera `PROFESIONALES` (apagada, nada de
esto existe y lo de arriba sigue igual):

- **Un cuarto rol, «Profesional» (el doctor).** Se ofrece en Equipo solo con la
  bandera, **no lleva sedes** (las suyas salen de su horario) y su política no
  tiene capacidades de la 068: lo que ve y toca lo decide el módulo de agenda,
  y se limita a sus propias citas y a su horario. No entra al reparto de chats
  ni a la bandeja. Retirarlo o desactivarlo sigue las mismas reglas que a
  cualquier otra persona del equipo (069).
- **Quien supervisa opera las citas de sus sedes.** Con la bandera encendida, un
  supervisor mueve, cancela y reasigna las citas de **sus** sedes aunque no lleve
  la conversación del paciente. Para eso la política gana dos capacidades,
  `agenda.configurar` y `agenda.operar` (el propietario, en toda la organización; el
  supervisor, en sus sedes). Con la bandera apagada, como antes: solo si lleva el
  chat.
- **Una sede tiene dirección y enlace de Google Maps.** El propietario los edita
  en Ajustes → Sedes (`PATCH /api/settings/sedes/{id}`, que existe siempre); la
  dirección completa la «Ubicación» de los recordatorios (ver la enmienda de la
  [070](../070-recordatorios-de-cita/spec.md)) y el agente la recibe con cada hora
  cuando el negocio agenda por doctor.

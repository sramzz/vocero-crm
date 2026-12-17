# US01 y US11 · Equipo, sedes y acceso inicial

## Inventario de la versión anterior a 068 (T01)

«Sesión» significa cualquier miembro autenticado de la organización. Las banderas de despliegue siguen condicionando las rutas de los conectores.

| Superficie | Acción | Propietario | Admin heredado | Miembro |
|---|---|---|---|---|
| `GET /api/settings/team` | Listar miembros de la organización | Sí | Sí | Sí |
| `POST /api/settings/team` | Crear cuenta | Sí | 403 | 403 |
| `/api/auth/get-session`, sesión del CRM | Autenticar y resolver la membresía en BD | Sí | Sí | Sí |
| Better Auth `/api/auth/organization/*` | Leer organización activa y miembros | Sí | Sí | Sí |
| Better Auth `/api/auth/organization/*` | Crear organizaciones, cambiar miembros/roles, invitar, salir y borrar | Permisos del plugin | Permisos del plugin | Permisos del plugin |
| Ajustes de canales, marca y favicon | Escrituras con comprobación de propietario | Sí | 403 | 403 |
| WhatsApp integrado, apariencia de negocio, recuperación/eventos del webhook, guía y escritura de respuestas rápidas | Configurar vía `canConfigure` | Sí | Sí | 403 |
| IA, perfil, conocimiento, Laboratorio, WhatsApp manual, agenda y atribución | Rutas con comprobación de sesión. Algunas acciones tienen guardas de configuración adicionales | Sí | Sí | Sí |
| Menú principal | Bandeja, Pipeline, Contactos, Agente, Laboratorio, Resultados y Ajustes | Sí | Sí | Sí |
| Menú principal | Guía de inicio | Sí | Sí | Oculta |

El arnés de 068 verifica las reglas de Equipo, de sesión y de menú que conserva el incremento. El cierre del resto de Ajustes corresponde a T50–T55.

## Hito A · Verificación

Ejecutar la aplicación con Postgres 16 de pruebas y el mock de WhatsApp. Ejecutar `node scripts/e2e-roles-sedes.mjs` con `APP_BASE_URL` y `DATABASE_URL` del entorno aislado indicado en el arnés.

- Comparar una base con miembros previos y el primer registro en una base vacía. Repetir la migración, conservar nombres e IDs y encontrar exactamente una sede principal por organización.
- Dar de alta Centro, Norte y Sur desde Ajustes → Sedes. Un supervisor no puede crear sedes por POST ni ver sedes de otra organización.
- Crear un operador de Centro y una supervisora de Centro y Norte desde Ajustes → Equipo. Entrar con las credenciales creadas, verificar el nombre y probar el POST de Equipo con ambas sesiones.
- Cambiar las sedes de la supervisora mediante Equipo. La siguiente lectura con su sesión abierta entrega el alcance nuevo. Probar la protección del último propietario y el rechazo de cambios equivalentes a través de Better Auth.
- Con el número de prueba conectado, autorizar a Inés y Sol para Recepción. Ana recibe el listado vacío. Revocar a Sol y repetir con su misma sesión. Un número de otra organización devuelve 404.
- Probar en Vitest el catálogo con una política de solo lectura en Norte y con un rol desconocido.

## Hito B · Configuración de recepción (T10–T11)

Con la sesión de Eva y el número de pruebas ya conectado:

- Guarda el número dedicado a Centro, recarga WhatsApp y comprueba que Centro sigue seleccionado. El API rechaza 404 si se envía una sede de otra organización; un operador recibe 403.
- Cambia el número a compartido. Guarda la pregunta «¿En qué ciudad te encuentras?» y asigna Cali y Palmira a Norte, Bogotá a Centro.
- Recarga la pantalla. La pregunta, las tres respuestas y sus sedes deben conservarse. El GET de configuración muestra las respuestas normalizadas cali, palmira y bogota.
- Intenta guardar «Bogotá» → Centro y « BOGOTA! » → Norte. Recibe 422 y conserva las reglas anteriores.
- Verifica en Vitest que Cali y Palmira resuelven a una sede común, que una respuesta desconocida devuelve pregunta y destinos únicos de recepción, y que el modo dedicado siempre devuelve su sede.
- Configura un número diferente. La regla anterior no aparece ni autoriza el nuevo número. Un POST directo con el número viejo devuelve 404.

## Hitos B–E · Ensayo integrado

El mismo arnés conduce el webhook de WhatsApp simulado y el navegador. Para probar las herramientas del cerebro, configura una `BOT_API_KEY` ficticia común al arnés y a la app. Repite con Agenda y los canales opcionales activos para verificar las guardas de las citas.

| Caso | Evidencia |
|---|---|
| Actualización | Una base hasta 0027 conserva los IDs del contacto, hilo, mensaje, adjunto y nota. El contacto importado recibe su sede. Una segunda pasada conserva las cantidades y la cola importada. |
| Restauración de la actualización | Tras migrar desde 0027, se restauró un dump en otra base desechable de PostgreSQL 16 con `pg_restore --single-transaction --exit-on-error`. Se compararon `msg_hist`, `ma_hist`, `nota_hist`, la ficha y el estado `cola`. En ambas bases hubo dos sedes y un evento de trabajo del historial migrado. |
| Entrada y asignación | El doble webhook dedicado crea un solo mensaje y una cola. Un operador no puede tomarla por POST. Dos solicitudes con la misma versión producen un ganador y un 409. |
| Centro → Norte → Centro | Se conserva el mismo hilo. Centro lee sus dos tramos y Norte solo el propio. El adjunto anterior devuelve 404 en Norte, la cita no muestra su texto y solo llega la nota de traspaso. SSE entrega el entrante de Norte a la sesión autorizada y avisa del cambio de ámbito a Centro. |
| Recepción | Una sesión sin permiso no encuentra el pendiente. Con la herramienta apagada hay 409. La respuesta desconocida conserva Recepción. «Cali» decide Norte y repetir el mismo `operationId` recupera el resultado. El handoff anterior conserva `{ok:true}`. |
| Reparto y turno | Dos handoffs concurrentes con cupo uno dejan una asignación, una cola y un crédito. El mensaje aceptado guarda autor y tramo. Esperar al cliente libera el cupo. Finalizar el turno conserva la espera y devuelve el pendiente a la cola. |
| Resultados y Agenda | Un operador recibe sus cifras y una sede ajena devuelve 404. Los informes globales requieren propietario. Con Agenda activa, el cambio de sede afecta la lectura de una cita anterior y el operador sin responsabilidad recibe 403 al intentar cancelarla. |
| Reinicio | Al reiniciar la app con la misma base se conservan la cola, la espera del cliente, la presencia y los dos créditos históricos del ensayo. |
| Compra nueva | Dos autores responden a un mismo contacto y el equipo cuenta un cliente único. Al ganar la primera compra y marcar otra, el mismo lead conserva su crédito anterior y abre un segundo episodio. |

## Instalación de una sede

Arranca la app sobre una base de pruebas vacía con las migraciones aplicadas y el mock de WhatsApp activo. Configura `BRAIN_DISPATCH_URL=http://127.0.0.1:3568/dispatch`, `BRAIN_HEALTH_URL=http://127.0.0.1:3568/health` y una `BOT_API_KEY` ficticia. Ejecuta `node scripts/e2e-roles-sedes-unica.mjs` con las mismas variables y Chromium de Playwright o `PLAYWRIGHT_CHROMIUM_EXECUTABLE` apuntando a un Chromium local. El arnés inicia el cerebro simulado, comprueba la firma del despacho y registra dos salientes por el hilo del agente y uno por el hilo manual. El trabajo humano aparece al pedir el traspaso o al escribir con el agente apagado. En el navegador, «Sin asignar» muestra el entrante manual y «Tomar conversación» devuelve 200 y cambia el estado visible a «A tu cargo».

Las pruebas unitarias de 068 cubren el catálogo de capacidades, los permisos de Ajustes y Agenda, la normalización de respuestas, la distribución de seis altas y el reloj de servicio. El cierre de lanzamiento en staging debe registrar el SHA aprobado y reproducir el flujo con la versión de Nea que consume las herramientas nuevas.

## Seguimiento de Oral 10

### Estado y controles del turno

1. Abrir la Bandeja como operador. La cabecera muestra «Fuera de línea» y permite iniciar el turno desde la misma pantalla. Al empezar, cambiar el estado a «En línea» y comprobar que la acción ahora es «Finalizar turno».
2. Abrir el cierre y cancelarlo con Escape. El operador sigue en línea y recupera el foco en «Finalizar turno». Al confirmar el cierre, comprobar que aparece «Fuera de línea».
3. Repetir en móvil. Con conversaciones a cargo, comprobar que el cierre muestra el total y ofrece devolverlas a la cola o elegir una persona elegible.

### Aviso al traspasar fuera de horario

1. Con la sede cerrada, pedir a Nea que pase el chat al equipo. WhatsApp recibe una despedida contextual con el día y la hora local de la próxima apertura; si es hoy o mañana, lo dice («mañana, jueves 17 de diciembre, a partir de las 9:00 a. m.»). Las fechas de cierre se saltan. El hilo queda en «Cola humana» aunque haya un operador en línea.
2. Simular un cerebro que omite el horario y repetir la petición de traspaso. El CRM envía un solo aviso de respaldo. Con la ventana del canal vencida, el hilo pasa a la cola aunque el aviso no pueda salir.
3. Pedir el traspaso con la sede abierta. No aparece aviso de cierre. La asignación sigue la política habitual de la sede.

### Cola, contexto del traspaso y cita manual

1. Enviar un mensaje al número dedicado con un contacto ficticio y dejarlo en cola. Abrir la bandeja como operador de la sede. «Toda la sede» debe mostrar el hilo sin buscarlo. Abrir «Sin asignar» desde su contador y comprobar que conserva el hilo incluso después de leerlo.
2. Asignar el hilo a otra persona y volver a «Toda la sede». La fila debe mostrar «A cargo de» con su nombre. Deben quedar disponibles la lectura y la búsqueda. El operador que consulta sigue sin poder responder ni agendar en ese hilo. Desde otra sede, comprobar que el hilo sigue fuera del listado.
3. Enviar por un número compartido sin resolver la sede. Con permiso sobre ese número, comprobar el pendiente en «Recepción». Con la cuenta sin acceso al número, comprobar que el contador sigue en cero y el hilo queda fuera del listado.
4. Simular un traspaso del cerebro. Abrir «Mensajes del cliente antes del traspaso» en el hilo y comprobar que se cita el mensaje original. Usar la prueba de notas internas para verificar que el cerebro solo recibe la ficha y los datos de su contrato.
5. Con `AGENDA=on`, abrir la conversación propia y pulsar «Agendar cita». Elegir un horario. Ocuparlo con un bloqueo del propietario y confirmar. El operador debe ver el conflicto, elegir de nuevo entre los huecos actualizados y confirmar una sola cita para el contacto. Abrir «Ver en Citas» para consultar el día reservado. Una solicitud de cita sobre el hilo sin asignar debe quedar rechazada.

### Hilos sin responsable y cita en el encabezado

1. Preparar dos hilos abiertos de la misma sede, uno que atiende el agente sin fila de trabajo y otro en cola humana. «Sin asignar» cuenta y muestra los dos. «En atención con IA» identifica el primero y «Cola humana» filtra el segundo. Otra sede queda fuera de ambos modos.
2. Preparar un hilo pendiente de Recepción. «Sin asignar» lo incluye cuando el número es visible y no se eligió una sede específica. Con otra cuenta sin acceso al número, comprobar que el hilo queda fuera del listado y de su URL directa.
3. Abrir el hilo propio. Comprobar «A tu cargo», «Agendar cita», «Esperando al cliente», «Finalizar atención» y «Ceder» en el encabezado. Repetir el acceso con un viewport de 390 px de ancho.
4. Agendar desde ese hilo. «Cita agendada» aparece en el encabezado y la fila muestra solo el icono, con «Cita agendada» como nombre accesible. Cancelar la cita desde otra sesión o desde la API autenticada. Ambos indicadores desaparecen en la misma pestaña.

### Editar el contacto sin tomar la conversación

Pedido en la prueba real de Oral 10 (17 de diciembre de 2026): el propietario movía la tarjeta en el Pipeline y volvía sola a su columna, sin explicación.

1. Con la conversación en la cola o a cargo de otra persona, el propietario y el supervisor de esa sede arrastran la tarjeta en el Pipeline, cambian monto y prioridad, y editan notas, ficha y etapa en el panel del contacto. Todo queda guardado al recargar y la conversación sigue como estaba: nadie la toma y la IA no se pausa.
2. Un supervisor de otra sede recibe 404. El operador que no la lleva recibe 403 y la pantalla deshace el cambio **y dice por qué**, en el tablero, el cajón del trato, el panel del contacto y Contactos.
3. Pausar al agente desde el contacto sigue exigiendo llevar la conversación.
4. En el panel del contacto, pasar a una etapa perdida pide el motivo, igual que en el tablero.

### Devolver a la IA

1. Quien lleva la conversación ve «Devolver a la IA» junto a «Finalizar atención». La primera suelta la conversación y la IA vuelve a contestar; la segunda la suelta con la IA en pausa.
2. Tras devolverla, el hilo y la lista dicen «En atención con IA» y no queda a cargo de nadie. Si la IA vuelve a pedir una persona, entra a la cola.
3. Quien no la lleva recibe 403; con una versión vieja, 409.

### Controles de la bandeja

1. Con una cuenta de una sede, comprobar que su nombre se lee junto a «Bandeja». Con una cuenta de varias sedes, cambiar el ámbito desde el selector y comprobar que la lista y los contadores respetan la sede elegida.
2. Abrir «Toda la sede», «A mi cargo», «Sin asignar», «Cola humana» y, cuando esté disponible, «Recepción». Cada vista indica su selección. Activar una con teclado y comprobar el foco. «Recepción» muestra su contador y oculta el selector de sede mientras está activa.
3. Cambiar entre «Todas» y «No leídas» y aplicar «Filtrar» dentro de una vista. Comprobar el total y la lista. Repetir con los controles en el ancho de un teléfono y con los temas claro y oscuro.

Ejecutar el arnés integrado con una base migrada vacía, una segunda base vacía para migración, el mock de WhatsApp y una llave de bot ficticia. Para probar la recuperación por correo, configurar en la app y el arnés `CORREO_RECUPERACION=on`, la URL de un puerto local libre en `127.0.0.1` y el mismo token ficticio. El arnés abre el buzón en ese puerto. Repetir con el correo apagado para comprobar la ayuda del login. Con `next dev`, abrir antes `/settings/team` una vez: si se compila durante la prueba, la recarga del servidor de desarrollo puede cancelar la navegación (`net::ERR_ABORTED`). En una máquina con poca memoria, arrancar con `next dev --turbopack`: webpack descarta y recompila rutas a mitad de la prueba y los pasos vencen por tiempo.

| Caso | Evidencia observable |
|---|---|
| Bandeja y ámbito | Un hilo leído aparece en la búsqueda de cobertura y queda fuera de «No leídas». La supervisora solo elige sus sedes. La búsqueda en una sede sin coincidencias muestra ambos contadores en cero. El encabezado distingue Recepción y el cambio de sede actualiza el hilo y la lista. |
| Candidatos | El selector distingue turno, cupo y fallo del servicio. Una persona disponible de otra sede no aparece. Una asignación con turno revocado recibe un rechazo. |
| Baja y reactivación | La sesión anterior pierde API y SSE. El operador sale de candidatos. Autor y crédito previos se conservan. Tras reactivar, la cuenta puede iniciar turno y recibir un hilo nuevo. |
| Recuperación | La cuenta conocida y la desconocida reciben la misma respuesta pública. Solo la conocida recibe un enlace. Los enlaces usados o vencidos se rechazan. Un enlace emitido antes de desactivar no devuelve acceso a la cuenta desactivada. |
| Conversaciones abiertas y carga propia | En «Toda la sede», con el buscador vacío, se ven los hilos abiertos de la sede, incluidos los asignados a colegas. El compositor de un hilo ajeno muestra «Solo lectura · Conversación asignada». «A mi cargo» indica cero sin asignaciones y abre la bandeja personal cuando el reparto suma una. |
| Cancelación y cambio de hora por propietario | Desde Citas, el propietario cancela o mueve (y confirma en el diálogo de la 070) una cita visible cuyo hilo está en cola o a cargo de otra persona. El estado del hilo se conserva. Un operador sin responsabilidad recibe 403 dentro de su sede y 404 fuera de su ámbito. |

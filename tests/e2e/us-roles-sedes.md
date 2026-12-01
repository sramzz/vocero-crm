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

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

# E2E — Bajas: eliminar sede y eliminar personal inactivo (069 · S01b–S06, M02–M04)

Guion de comportamiento observable. Automatizado en `scripts/e2e-bajas.mjs`:
con la app viva y los mocks encendidos, `pnpm test:e2e:bajas` lo conduce con
HTTP + Playwright y sale distinto de cero si algo falla.

**Preparación**: app en `localhost` con `WA_MOCK_ENABLED=true` y
`META_GRAPH_BASE_URL` → wa-mock, sobre una base DESECHABLE migrada cuyo nombre
termine en `_pruebas` o empiece por `vocero_069` (el guion la vacía). El alta
de equipo por API comparte el límite de 10 registros por 10 minutos: reiniciar
la app entre corridas. Datos: organización A (trabajo) y B (control);
propietario, supervisor, operadores; sedes Centro (predeterminada) y Norte; un
inactivo con nota, mensaje y crédito históricos; un importado sin hilo; un hilo
con trabajo pendiente y una cita futura; un contacto con tramo cerrado en Norte.

## S01b — Lecturas operativas vs. histórica

1. Con una sede retirada en el fixture, el selector del propietario y el del
   supervisor ofrecen solo las activas.
2. El informe de Equipo del supervisor autorizado y el del propietario siguen
   mostrando el nombre de la sede retirada; el propietario de B no. Un
   supervisor sin vínculo no gana acceso histórico.

## S02a–S02c — Dependencias y vista previa

1. Una dependencia por ensayo (número dedicado, regla territorial, personal
   activo): el contador pasa de 0 a 1 y vuelve a 0. Una adscripción solo
   histórica (inactivo) no cuenta.
2. Contra los IDs sembrados: contactos actuales (importado + hilo), el
   importado sin hilo, trabajo pendiente 1, cita futura 1; el contacto con
   tramo cerrado en Norte no suma, la cita pasada tampoco.
3. `GET /api/settings/sedes/{id}/dependencias`: propietario 200; supervisor y
   operador 403; propietario de B 404; sin sesión 401.

## S03a/S03b — Resolver contactos

1. `PATCH /api/contacts/{id}/sede` (propietario): el importado pasa a Centro
   conservando id y sin conversación; deja de bloquear. Sede retirada 409,
   ajena 404, supervisor 403, contacto con hilo 409 `tiene_hilo` con la
   conversación a trasladar.
2. Desde Ajustes → Sedes → «Eliminar sede» → el aviso lista los contactos: el
   importado se cambia ahí; el del hilo enlaza a la Bandeja y el traslado
   existente deja nota y corte de historial.

## S04a/S04b — Retiro

1. `DELETE /api/settings/sedes/{id}`: con una regla vigente 409 que la
   identifica; al quitarla 200; repetir 200 con la misma fecha. Supervisor 403,
   otra organización 404, sin sesión 401. El nombre queda reservado.
2. Última sede activa: 409. Predeterminada sin sustituta: 409; sustituta
   ajena, inexistente, retirada o la misma: 409 y nada cambia. Con sustituta
   válida: exactamente una predeterminada activa, la retirada la suelta.

## S05a–S05c — Escritores y carreras

1. Con la sede retirada: alta de operador, cambio de alcance, regla dedicada y
   regla territorial hacia ella se rechazan sin dejar filas.
2. Un contacto que llega por un número cuya regla apunta a una sede retirada no
   queda adscrito: su tramo nace en recepción del número. El traslado manual
   hacia ella da 404.
3. Carrera (10 rondas): retiro y asignación simultáneos (cambio de sede del
   contacto y traslado de conversación). Un solo ganador: o 200 al retiro y
   409/404 a la asignación, o 200 a la asignación y 409 al retiro. Invariante en
   BD: ninguna sede retirada conserva un contacto, un tramo abierto ni personal.

## M02/M03a — Eliminar del equipo

1. `DELETE /api/settings/team/{id}`: activo 409; supervisor/operador 403;
   otra organización 404; con titularidad vigente 409; propietario sobre un
   inactivo 200; repetir 200. La fila y el `user_id` se conservan.
2. Reactivar, editar el alcance o conceder recepción a un retirado: 409.
3. Carrera (8 rondas): reactivación y eliminación del mismo inactivo. Un solo
   resultado; nunca «activo y retirado».

## M03b — Acceso y candidatos

1. La sesión de una persona cuya membresía se retira recibe 401 en todas las
   rutas, y no puede iniciar sesión (403).
2. No figura como candidata; la cuenta de control sigue recibiendo trabajo.

## S06/M04 — Interfaz

1. Ajustes → Sedes: «Eliminar sede» muestra los conteos; cancelar conserva la
   sede; sin bloqueos pide escribir el nombre; tras confirmar desaparece de la
   lista y de los selectores, y el informe conserva su nombre.
2. Equipo → Inactivos: «Eliminar del equipo» (distinto de «Reactivar») explica
   que conserva la autoría y termina la reactivación; cancelar no cambia nada;
   un error del servidor mantiene la fila visible; confirmar la quita. La nota,
   el mensaje y el crédito siguen firmados por la persona.

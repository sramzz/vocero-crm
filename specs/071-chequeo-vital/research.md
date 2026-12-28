# 071 — Investigación y decisiones técnicas

[Spec](spec.md) · [Plan](plan.md)

Cada decisión dice qué se eligió, por qué y qué se descartó. Lo que se leyó en
el código va con su archivo y el nombre de la función, para que quien
implementa lo pueda comprobar con `grep -n`. No se citan números de línea: se
mueven.

**Revisado contra el código de `590bc39` el 26 de diciembre de 2026.** Lo que
cambió respecto del 5 de diciembre está en
[R15](#r15--qué-cambió-al-revisar-contra-el-código-del-26-de-diciembre).

## R1 — El chequeo programado corre dentro de la app, no en un proceso aparte

- **Decisión.** El trabajo pesado vive en un endpoint interno protegido,
  `POST /api/vitales/chequeo`. La tarea de Coolify ejecuta un script pequeño,
  `scripts/vitales/ejecutar.mjs`, que llama ese endpoint por `127.0.0.1`,
  imprime el resultado y lo envía a Kuma.
- **Por qué.**
  - La conversación de prueba necesita el worker de despacho
    (`src/server/dispatch/worker.ts`). Ese worker vive en el proceso de la
    app.
  - Un segundo proceso con su propio worker competiría con el de la app.
  - Los scripts de 067 (`scripts/copias/*.mjs`) son `.mjs` sueltos que el
    Dockerfile copia tal cual, en la etapa `coolify`
    (`COPY --chown=vocero:vocero scripts/copias/ ./copias/`). No pueden
    importar el código TypeScript de la app, y este script tampoco lo
    necesita.
  - La imagen escucha en todas las interfaces (`ENV HOSTNAME=0.0.0.0` y
    `ENV PORT=3000` en el Dockerfile), así que `127.0.0.1:3000` responde
    dentro del contenedor.
- **Descartado.**
  - Empaquetar un CLI con esbuild, como `migrate.mjs`: duplicaría el worker.
  - Que Kuma llame directamente el endpoint pesado: su intervalo no se puede
    fijar a una hora, y la prueba tarda minutos.
  - Un barrido dentro del proceso, como el de los recordatorios
    ([ADR-003](../../docs/adr-003-recordatorios-por-barrido.md)). Ese barrido
    es trabajo del producto: si la app muere, deja de mandar y vuelve al
    arrancar. Un vigilante que muere con lo que vigila no avisa de nada.

## R2 — Kuma consulta las señales ligeras; el chequeo programado empuja

- **Decisión.**
  - Las señales ligeras son `GET /api/vitales/{entrada|agente|esperando}`.
    Responden 200 o 503.
  - El chequeo programado empuja a un monitor *Push* de Kuma con
    `?status=up|down&msg=…&ping=`.
- **Por qué.** Si Vocero está caído, la consulta falla y Kuma lo ve sin código
  nuevo. Si el chequeo no corre, el *Push* no llega y Kuma se pone en rojo
  solo.
- **Descartado.** Que la app empuje cada señal con un temporizador interno: si
  la app se cuelga, nadie empuja nada útil.

## R3 — Autenticación: una llave propia, con el patrón de `/api/bot/*`

- **Decisión.**
  - `VITALES_TOKEN` (16 caracteres o más) llega en `Authorization: Bearer` o
    en `X-API-Key`.
  - Se compara con `timingSafeEqual`.
  - Los intentos fallidos se cuentan por IP con `checkRateLimit`: 30 por
    minuto, y luego 429.
  - Es el mismo patrón que `requireBotKey` en `src/server/bot/auth.ts`.
  - Sin `VITALES_TOKEN`, o con uno de menos de 16 caracteres, toda la
    superficie responde **404** y no 401: el módulo no existe (patrón de
    `agendaEnabled()`, pero con el cuerpo JSON del contrato: el 404 de la
    agenda no lleva cuerpo).
  - La bandera (`vitalesEnabled`) vive sola en `flag.ts`, sin imports,
    porque la lee `health.ts`. La comprobación de la llave va en `llave.ts`
    (R17).
- **Por qué no reutilizar `BOT_API_KEY`.** Esa llave escribe en la bandeja. La
  de Kuma solo debe leer estados. Si se filtra, no debe dar acceso a nada más.
- **Las variables tienen que estar en los `docker-compose`.**
  `docker-compose.coolify.yml` y `docker-compose.yml` enumeran una a una las
  variables que pasan al contenedor `app`. Una variable puesta en Coolify que
  no esté ahí no llega. Las tres de producción (`VITALES_TOKEN`,
  `VITALES_PUSH_URL` y `VITALES_MIN_ENTRANTES_24H`) se añaden con la forma
  `${VAR:-}`, así que sin definir llegan **vacías**: todo lo que las lee trata
  vacío como no definido.

## R4 — Qué organización se vigila

- **Decisión.** La organización de la instancia, la misma que usa la API del
  cerebro: `resolveInstanceOrg()` (`src/server/bot/auth.ts`), siempre que
  tenga WhatsApp conectado (`getCredentialsByOrg`).
- **Por qué una sola.**
  - Una instancia es un negocio.
  - El registro público se cierra tras la primera organización
    (`isPublicSignupAllowed`).
  - `/api/bot/*` solo escribe en esa organización. Una segunda ni siquiera
    podría recibir la respuesta del cerebro a su prueba.
- **Sin WhatsApp conectado**, las tres señales responden 200 con «no aplica:
  sin WhatsApp conectado», y el chequeo programado lo dice.
- Toda consulta usa `scoped()` con esa organización (Principio III).

## R5 — Entrada

- **Decisión.** Lee `webhook_event` de la organización vigilada (R4):
  - **agotados recientes**: `status = 'agotado'` y `updated_at` en las
    últimas 24 h;
  - **pendientes viejos**: `status in ('pendiente','en_proceso')` y
    `created_at` hace más de 15 min.
- **Rojo** si alguno de los dos conteos es mayor que 0.
- **Por qué `updated_at`.** Es lo que se mueve al agotar o reintentar
  (`reintentarOAgotar` y `reintentarAgotados` en
  `src/server/webhooks/eventos.ts`).
- **Descartado.** Usar `conteoGlobal()` tal cual: cuenta los agotados de los
  últimos 30 días (spec, tabla de señales).

## R6 — Agente: cuatro causas, una sola señal

**Antes de las causas.** Si no hay despacho configurado (`despachoActivo()` en
`src/server/brains/config.ts`: falta `BRAIN_DISPATCH_URL`, o `BOT_API_KEY`
mide menos de 16), la señal responde 200 con «no aplica: bandeja manual»
(D10). En Coolify eso no pasa: `docker-compose.coolify.yml` fija
`BRAIN_DISPATCH_URL` y levanta una Nea junto a cada instancia.

Con la organización de la instancia conectada, la señal se pone en rojo por
cualquiera de estas causas:

| Causa | Cómo se lee | Ya existe |
|---|---|---|
| Interruptor apagado | `agent_profile.enabled = false` | sí |
| El cerebro no responde | `getBrainHealth(urlSaludCerebro())`, con `reachable: false`. La caché de 15 s (`BRAIN_HEALTH_TTL_MS`) evita martillar a Nea | sí (`src/server/bot/status.ts`) |
| El cerebro rechaza los despachos | `dispatch` de conversaciones que no son de prueba, con `updated_at` en los últimos 15 min: al menos un `caducado_a_humano` y ningún `entregado` | sí, la tabla |
| La IA falla | Registro en memoria de las llamadas a `/api/bot/llm`: 3 o más fallos y ningún éxito en 15 min | **no**: hay que crearlo (R7) |

- **Por qué despachos y no solo `/health`.** Con un `BOT_API_KEY` rotado, el
  `/health` de Nea sigue sano, pero el despacho cae a humano en segundos. Son
  3 intentos con espera de 1 s y 4 s (`MAX_INTENTOS` y `BACKOFF_MS` en
  `src/server/dispatch/outbox.ts`).
- **El motivo** junta todas las causas que fallan, separadas por « · ».

## R7 — Registro de llamadas a la IA (memoria del proceso)

- **Decisión.**
  - Un anillo en `globalThis`: `src/server/vitales/registro-ia.ts`, con los
    últimos 200 resultados `{ en, ok }`.
  - `pensarPorElCerebro` (`src/server/bot/llm-proxy.ts`) anota cada llamada.
    Anota éxito si el proveedor contestó 2xx y fallo en cualquier otro caso:
    no 2xx, la rama `sin_credencial` (402) o un timeout o error de red (504).
- **Por qué en memoria.**
  - Es el mismo criterio que `markBotSeen()` en `src/server/bot/status.ts`.
  - Si se reinicia, la parte de IA dice «sin datos» y no colorea. La prueba
    del chequeo programado cubre ese hueco.
  - No hace falta migración.
- **Ojo.** El proxy devuelve `ok: true` con el **status del proveedor**, aunque
  sea 401 o 402 (el `return { ok: true, status: res.status, … }` de
  `pensarPorElCerebro`). Lo que se anota es `res.ok`, el del proveedor.
- **Anotar nunca rompe el proxy.** `registrarLlamadaIa` no lanza: es el camino
  con el que piensa Nea.

## R8 — Clientes esperando

En la organización vigilada (R4), con conversaciones que no son de prueba,
se cuentan dos cosas:

- **El agente se rindió y nadie escribió.**
  - `handoff_reason = 'error'`;
  - `handoff_at` de hace más de 10 min;
  - `last_inbound_at` de las últimas 24 h;
  - y **no existe** un mensaje de una persona posterior al traspaso.
- **Despacho atascado.** `dispatch.status in ('pendiente','en_vuelo')` y
  `first_message_at` de hace más de 10 min.

**Qué es «un mensaje de una persona».** Un saliente (`direction = 'out'`) con
`ai_generated = false`, `origin <> 'automatico'` y `status <> 'failed'`. Es
la definición que ya usa el repo en `src/server/trabajo/esperas.ts` (las
esperas de la 068); `src/server/brains/deliver.ts` usa la misma, sin el
filtro de `failed`. Tres cosas quedan fuera a propósito:

- **Lo que escribe el agente** (`ai_generated = true`). Incluye el aviso
  «Gracias por la paciencia…» que Vocero manda al traspasar fuera de horario
  (`src/server/bot/aviso-handoff.ts`): sale con `aiGenerated: true`.
- **Los envíos automáticos** de la 070 (`origin = 'automatico'`): un
  recordatorio de cita o un aviso de cancelación no le contesta a nadie. Sin
  esta exclusión, un recordatorio que saliera después del traspaso apagaría
  la alarma con el cliente todavía esperando.
- **Los envíos fallidos** (`status = 'failed'`): no llegaron.

Notas:

- **De dónde sale el traspaso por `error`.** De dos sitios, y los dos
  cuentan: Vocero lo deja cuando el despacho caduca (`pasarAHumano` en
  `src/server/dispatch/outbox.ts`), y el cerebro lo pide por
  `POST /api/bot/handoff` cuando recibe el mensaje y no puede contestar.
- **La asignación del reparto no es una respuesta** (spec, D5).
- **Cuándo se apaga sin que nadie escriba.** Cuando la persona cierra la
  atención y devuelve la conversación al agente, `handoff_at` y
  `handoff_reason` se borran (`src/server/trabajo/operar.ts`) y deja de
  contar.
- **Lo que no cuenta, por construcción:**
  - un traspaso a propósito, que tiene otro `handoff_reason`;
  - un contacto «sin agente» (`contact.ai_paused`), que nunca se despacha.

  Hay que probarlo de todos modos (AC7).
- **Sin despacho configurado**, la señal responde 200 con «no aplica».

## R9 — WhatsApp en el chequeo programado, sobre la 074

Desde la [074](../074-revisar-meta/spec.md) existe una lectura de solo lectura
de la conexión con Meta: `revisarConexionMeta()` en
`src/server/whatsapp/revisar-meta.ts`. Lee el override del número, las
suscripciones de la cuenta de WhatsApp y de la Cuenta de mensajes (065), y da
un veredicto puro, `veredicto.entrantes` (`veredictoEntrantes` en
`src/lib/revisar-meta.ts`). **La 071 no escribe ninguna lectura de Meta
nueva**: usa esa. Así, Kuma y la tarjeta «Revisar la conexión con Meta» de
Ajustes → WhatsApp dicen siempre lo mismo.

Con la organización de la instancia:

1. Si `meta_credentials.status = 'reconnect_required'`, es una falla:
   «WhatsApp pide reconectar».
2. Se llama `testConnection(phoneNumberId, token)`
   (`src/server/whatsapp/connect.ts`).
   - `invalid_token` es una falla.
   - `meta_unavailable` se reintenta una vez y, si persiste, es una falla.
     Desde la 072 toda llamada a Meta tiene tiempo límite (15 s), y un Meta
     colgado llega aquí como `meta_unavailable`.
3. Se llama `revisarConexionMeta({ organizationId, creds, cuentaExtra: null })`
   y se traduce `veredicto.entrantes`:

   | Veredicto de la 074 | En el chequeo |
   |---|---|
   | `ok` | pasa |
   | `otro_destino`, porque el **número** apunta a otro servicio | falla |
   | `otro_destino`, porque lo decide la **cuenta** (el número no tiene override) | «no aplica», con el host: es el enrutado a propósito de `waba_override` |
   | `sin_suscripcion` | falla |
   | `sin_ruta` | falla: Vocero registra el override en el propio número, y aquí no está |
   | `desconocido` (una lectura falló) | se repite una vez; si sigue, falla |

Notas:

- **Se compara la ruta, no el dominio.** La 074 da por «este CRM» una URL con
  la misma ruta (`sameWebhookPath`), aunque el dominio sea otro. El diseño del
  5 de diciembre comparaba la URL completa para atrapar un dominio viejo. Se
  cede: tener dos reglas distintas para la misma pregunta confunde más de lo
  que protege. Un dominio viejo lo atrapan el monitor Alcanzable, que consulta
  la URL pública, y la comprobación de tráfico.
- **Solo se mira si los mensajes llegan.** `veredicto.envios` (si Meta deja
  enviar) y `veredicto.plantillas` no cambian el resultado: quedan para una
  señal futura (spec, «Qué NO se hace»).
- **El wa-mock sirve todas estas lecturas**, y
  `POST /api/dev/wa-mock/revisar` deja sembrar el override del número y las
  suscripciones hacia un host ajeno (es lo que usa
  `scripts/e2e-revisar-meta.mjs`).
- **Un token `-invalid` no se puede guardar.** Ajustes → WhatsApp prueba la
  conexión al guardar y responde 422. Por eso la rama «token inválido» se
  cubre con prueba unitaria. En el guion se usa
  `status = 'reconnect_required'`.
- **No se toca `connect.ts`.** El diseño anterior le añadía
  `leerWebhookDelNumero()`: ya no hace falta.

## R10 — La conversación de prueba

- **Contacto fijo.** Teléfono e identidad `5210000007100`, archivado, nombre
  «Chequeo vital». Se crea con el mismo `onConflictDoNothing` sobre
  `(organizationId, channel, waIdentity)` que el Laboratorio
  (`upsertTestContact` en `src/server/lab/runner.ts`).
- **Antes de cada prueba:**
  - por cada conversación `is_test` de ese contacto se manda
    `avisarOlvido(construirEventoOlvido(...))`, igual que `olvidar()` en el
    Laboratorio, y después se borra;
  - al borrarla caen en cascada sus mensajes, despachos, notas y registros de
    envío. Una cita de prueba conserva su fila sin conversación (`set null`).
    Todas las tablas que apuntan a `conversation` son `cascade` o `set null`
    (comprobado en `src/lib/db/schema.ts`);
  - no se usa `src/server/inbox/eliminar.ts`: rechaza a propósito las
    conversaciones de prueba (`fila.conversation.isTest` →
    `no_encontrada`).
- **La prueba:**
  1. Se crea la conversación (`isTest: true`, `aiEnabled: true`).
  2. Se inserta el mensaje entrante «Hola, ¿siguen atendiendo hoy?».
  3. Se ejecuta
     `encolarDespacho({ ..., inmediato: true }) → iniciarWorker() → programarTanda(notBefore)`,
     como `turnoPorDespacho` en el Laboratorio.
  4. Se sondea cada 500 ms hasta 90 s.
- **El veredicto, en este orden** (la primera que se cumple decide):
  1. hay un mensaje `out` posterior → pasa: «el cerebro contestó»;
  2. el despacho quedó `caducado_a_humano` → falla: «el cerebro no aceptó el
     mensaje»;
  3. hay traspaso con motivo `error` → falla: «el cerebro recibió el mensaje
     y se rindió»;
  4. hay traspaso con otro motivo → pasa: «el cerebro traspasó la
     conversación». A las 23:00 Nea puede pasar la conversación por estar
     fuera de horario: eso también prueba que recibió, pensó y actuó;
  5. pasaron 90 s con el despacho entregado → falla: «recibió el mensaje y
     no contestó en 90 s»;
  6. pasaron 90 s sin entregar → falla: «el mensaje no llegó al cerebro en
     90 s».
- **Por qué el orden.** Cuando un despacho caduca, Vocero mismo deja la
  conversación traspasada con motivo `error`. Si «hay traspaso» se mirara
  antes que el despacho, un cerebro caído saldría en verde. Y un traspaso por
  `error` que pide el propio cerebro quiere decir que no pudo pensar: es la
  falla que más importa (la llave de IA sin crédito), no un éxito.
- **A diferencia del Laboratorio**, que da por bueno el silencio, aquí callar
  ante un saludo neutro es una falla.
- **Interruptor apagado.** La prueba no despacha y falla con «el Agente está
  apagado».
- **Reintento.** Una prueba fallida se repite una vez, con una conversación
  nueva (AC13).
- **No se refactoriza `runner.ts`.** Copiar el sondeo, unas 40 líneas, es
  menos riesgo que cambiar el Laboratorio. Se anota como deuda en R14.

## R11 — Un chequeo a la vez

- **Decisión.** Una bandera en `globalThis` mientras corre
  `ejecutarChequeo()`. Una segunda llamada responde **409** `en_curso`, y el
  script lo imprime y sale con 1.
- **Por qué basta.** Vocero corre en un solo contenedor por instancia, y el
  despacho ya impide dos despachos vivos por conversación con un índice único
  (`dispatch_conversation_vivo_uq`).
- **El Laboratorio no choca.** Su candado es una corrida por organización en
  `agent_test_run`, y la prueba no crea corridas.

## R12 — Umbrales y pruebas sin esperas reales

- **Constantes** en `src/server/vitales/umbrales.ts`:

  | Constante | Valor |
  |---|---|
  | `ENTRADA_PENDIENTE_MS` | 15 min |
  | `VENTANA_24H_MS` | 24 h |
  | `AGENTE_VENTANA_MS` | 15 min |
  | `IA_FALLOS_MIN` | 3 |
  | `ESPERA_HUMANA_MS` | 10 min |
  | `DESPACHO_ATASCADO_MS` | 10 min |
  | `SONDA_TIMEOUT_MS` | 90 s |

- **Atajos para los guiones E2E.** Para no esperar 10 minutos reales, con los
  mocks encendidos (`isMockEnabled()` de `src/lib/env.ts`) se aceptan
  `VITALES_E2E_ESPERA_MS` y `VITALES_E2E_SONDA_MS`. En producción se ignoran:
  no se pueden poner por error.
- **Las reglas son funciones puras**, como `reglaEntrada` o `reglaAgente`, que
  reciben conteos y un `ahora`. Las pruebas unitarias las cubren sin base de
  datos.
- **Cuánto tarda el chequeo en el peor caso.** La prueba dos veces (180 s),
  más WhatsApp con sus reintentos (unos 50 s), más las lecturas: cerca de 4
  minutos.

## R13 — El script de la tarea y el envío a Kuma

- `scripts/vitales/ejecutar.mjs` es ESM de Node 22 sin dependencias. Su lógica
  pura vive en `scripts/vitales/lib.mjs` y se prueba con Vitest, como
  `tests/unit/copias-retencion.test.ts`.
- **Variables que usa:**
  - `VITALES_TOKEN` (obligatoria; sin ella imprime «no configurado» y sale
    con 1);
  - `VITALES_PUSH_URL` (opcional);
  - `PORT` (por omisión 3000).

  Una variable vacía cuenta como no definida (R3).
- **La llamada al chequeo.** `fetch('http://127.0.0.1:' + PORT + '/api/vitales/chequeo', { method: 'POST' })`
  con un tiempo límite de **280 s**. El `fetch` de Node se rinde por su cuenta
  a los 300 s sin recibir cabeceras, así que un límite mayor no serviría; y el
  chequeo tarda como mucho unos 4 minutos (R12).
  - Si la app no contesta, el veredicto es *down* con «Vocero no responde al
    chequeo».
- **El envío.** Se toma `VITALES_PUSH_URL`, se reemplazan los parámetros
  `status`, `msg` y `ping` con `URL.searchParams.set` y se hace un `GET` con
  10 s de tiempo límite y un reintento.
  - `msg` se corta a 200 caracteres.
  - Jamás se imprime la URL completa: lleva el token del monitor. Solo el
    host.
- **Código de salida.** 0 si todo pasó y 1 en cualquier otro caso. Un fallo al
  enviar a Kuma también da 1, y la ejecución queda roja en el historial de
  Coolify.
- **El comando de la tarea**: `su-exec vocero node /app/vitales/ejecutar.mjs`.
  No lleva `flock`, a diferencia de las copias: el candado está en la app
  (R11). Coolify rechaza comandos de más de 255 caracteres; este es mucho
  más corto.

## R14 — Lo que se deja como deuda conocida

- El sondeo de la prueba duplica el del Laboratorio (R10). Si un tercer lugar
  lo necesita, conviene extraerlo a `src/server/dispatch/`.
- El registro de la IA se pierde al reiniciar (R7).
- Si hubiera varias réplicas, el candado de R11 no bastaría. Hoy hay una.
- La comprobación WhatsApp compara la ruta del webhook, no el dominio (R9).

## R15 — Qué cambió al revisar contra el código del 26 de diciembre

Entre el diseño (5 de diciembre) y esta revisión entraron la 070, la 072
Tramo A y las 073 a 076. El diseño de producto es el mismo. Cambió esto:

| Qué | Antes | Ahora | Por qué |
|---|---|---|---|
| «Contestó una persona» (R8) | cualquier saliente con `origin <> 'ai'` | saliente con `ai_generated = false`, que no es `automatico` ni `failed` | la 070 añadió el origen `automatico`: un recordatorio habría apagado la alarma |
| Comprobación WhatsApp (R9) | una lectura nueva en `connect.ts` | el veredicto de la 074 | la lectura ya existe, con su mock y sus pruebas |
| Veredicto de la prueba (R10) | «respuesta o traspaso» pasa | el despacho caducado y el traspaso por `error` fallan antes | Vocero deja un traspaso por `error` al caducar: un cerebro caído habría salido en verde |
| Variables de entorno (R3) | `env.ts` y `.env.example` | también los dos `docker-compose` | sin eso no llegan al contenedor |
| Tiempo límite del script (R13) | 6 min | 280 s | el `fetch` de Node se rinde a los 300 s |
| «Sin cerebro» (R6) | sin `BRAIN_DISPATCH_URL` | sin despacho configurado | en Coolify la URL siempre está |
| `SONDA_SILENCIO_MS` (R12) | 45 s | retirada | no cambiaba ningún resultado |
| Quién verifica | QA junior con pasos a mano | agentes, con guiones y comandos | es como se trabaja desde la 072 ([R16](#r16--cómo-se-verifica-sin-personas)) |
| Dónde se prueba en vivo | todo en Staging | la tubería en Staging; Nea de verdad en Oral 10 | Staging está parado y Oral 10 aún no atiende pacientes |
| Tejas Trading | un monitor más | cuando vuelva a arrancar | está detenida desde el 4 de diciembre |

Sigue igual, comprobado: `resolveInstanceOrg`, `despachoActivo`,
`urlSaludCerebro`, `getBrainHealth`, `encolarDespacho` con `inmediato`,
`iniciarWorker`, `programarTanda`, `construirEventoOlvido`, `avisarOlvido`,
las funciones del Laboratorio que se copian, `pensarPorElCerebro`, los estados
de `dispatch` y de `webhook_event`, el cerebro falso y el wa-mock.

No se volvió a comprobar: dónde corren hoy Kuma y las instancias en Coolify
(dato del 4 de diciembre). Lo comprueba O01.

## R16 — Cómo se verifica sin personas

- **Cada criterio de la spec tiene una prueba unitaria con nombre** (empieza
  por `071`) **o una comprobación con etiqueta en un guion E2E**
  ([tasks.md, trazabilidad](tasks.md#trazabilidad)).
- **Dos guiones.** `scripts/e2e-vitales.mjs` conduce la app real con el
  wa-mock, el ai-mock y el cerebro falso, y provoca cada falla desde el
  propio guion: lo que antes hacía una persona con una consola de Node
  abierta. `scripts/e2e-vitales-apagado.mjs` comprueba el módulo apagado
  (sin llave) y la instancia sin cerebro, con la app arrancada con otro
  archivo de entorno. La constitución pide probar un módulo opcional apagado
  y encendido.
- **Los guiones comparan el antes y el después**, no conteos absolutos, y
  empiezan por un punto de partida escrito por SQL: así corren dos veces
  seguidas sobre la misma base.
- **La regresión es `e2e-selftest`** (`pnpm test:e2e`) más
  `e2e-revisar-meta`, cada uno sobre una base nueva, comparados con la línea
  base que Q01 guarda antes de escribir código.
- **Las consultas SQL se prueban en el guion.** Las pruebas unitarias de este
  repo no usan Postgres.
- **Lo que ningún guion puede probar** (Telegram, Nea y Meta de verdad, el
  cron, una semana de tráfico real) está en las tareas `O` y en
  [tasks.md](tasks.md#lo-que-no-cubre-ninguna-prueba-automática).

## R17 — Segunda pasada contra el código (27 de diciembre)

Dos lecturas independientes de estos documentos contra el código de
`590bc39`, más el montaje real del entorno de Q01. Lo que se confirmó está en
R15. Lo que hubo que corregir:

| Qué | Problema | Corrección |
|---|---|---|
| Rutas nuevas y permisos por rol | `tests/unit/profesionales-rutas-rol.test.ts` (075) exige que toda ruta de `src/app/api` esté en las listas de permisos por rol, salvo `dev`, `bot`, `webhooks` y `auth`. `/api/vitales/*` la habría puesto en rojo | T05 añade `vitales` a las carpetas que no usan la sesión |
| El operador en los guiones | desde la 072, escribir en un hilo exige tenerlo (`escribirEnHilo` en `src/server/inbox/escritura-hilo.ts`: 403). Los guiones respondían sin tomarlo | toman el hilo antes de escribir (T16). Tomar un hilo ya traspasado no cambia su motivo (`src/server/trabajo/operar.ts`) |
| Guion de referencia | `e2e-despacho.mjs` es anterior a la 072 y nunca toma los hilos | el modelo y la regresión son `e2e-selftest.mjs` (`pnpm test:e2e`) |
| Rechazo del despacho en los guiones | con un 500 hay 3 intentos, con esperas de 1 s y 4 s que solo recoge el barrido de 2 s: el despacho caduca entre 7 y 9 s después, alrededor del límite de 8 s de la prueba | los guiones rechazan con 422, que no se reintenta (`clasificarRespuesta`) |
| Bandera y llave | `health.ts` habría importado `apiError`, y con él la sesión y Better Auth | `flag.ts` sin imports y `llave.ts` aparte (R3) |
| `organizacionVigilada` | devolvía un `slug` que nadie usa | devuelve `{ id }` |
| Atajo E2E de la espera | 3 s dejaban poco margen para leer «todavía no» | 5 s |
| `VITALES_*` en `.env` | la regla general de credenciales pide un marcador `REEMPLAZA_…`. Con 16 caracteres o más, ese marcador **enciende el módulo** con una llave adivinable | en `.env` van comentadas (T01) |
| El `.env` de la carpeta | `next dev` lo carga para lo que falte en `--env-file`: un `VITALES_TOKEN` o un `BRAIN_DISPATCH_URL` ahí anularía las variantes «sin llave» y «sin cerebro» | Q01 lo comprueba |
| Repetir los guiones | un rojo heredado de la vuelta anterior podía colorear la siguiente | punto de partida por SQL al empezar (T16) |
| Motivo de Entrada | decía «evento de WhatsApp», y la consulta cuenta todas las fuentes | «evento entrante» |
| Método equivocado | un `GET` al chequeo o un `POST` a una señal no llega al código de la ruta | responde 405, que da Next. El contrato lo dice |
| Pruebas con nombre que no se podían escribir | «si anotar lanza…» (la función nunca lanza) y dos del script que no eran funciones puras | renombrada la primera; las otras se definen sobre `lib.mjs` (T06, T14) |

**Medido el 27 de diciembre**, en `590bc39`, con el entorno de Q01 recién
montado: el rol, la base, los tres archivos de entorno y la app en el 3280
(`/api/health` 200). `e2e-selftest` terminó en `298/298 checks OK` (unos 3
minutos) y `e2e-revisar-meta` en `34/34`, cada uno sobre una base nueva. Es
la línea base de las regresiones. `e2e-despacho.mjs` no se corrió.

**Decidido por el dueño (28 de diciembre): se queda como está.** Si alguien
pulsa «Finalizar» en un hilo traspasado por `error` sin haberle escrito al
cliente, «Clientes esperando» sigue en rojo hasta 24 h después del último
mensaje del cliente. No es una falsa alarma: nadie le contestó. La regla del
dueño: Nea contesta siempre, salvo que el hilo pase a una persona; entonces
contesta la persona, y si no lo hace a tiempo esta versión no hace nada más
que avisar.

Lo que apaga el aviso hoy:

- un mensaje escrito por una persona en el hilo;
- una plantilla enviada a mano desde el hilo. Sale con `origin = 'template'`
  y `ai_generated = false` (`sendTemplate` en
  `src/server/whatsapp/templates.ts`), así que cuenta como «un mensaje de una
  persona»;
- devolver el hilo a la IA (`devolver_ia`).

**Para una feature futura.** El dueño quiere que mover al cliente a una etapa
pueda disparar una plantilla de WhatsApp. Eso no existe hoy: ninguna etapa
envía nada (los únicos que llaman a `sendTemplate` son el hilo, «Iniciar
conversación» y los recordatorios de la 070). Quien lo construya debe decidir
cómo se guarda ese envío. Si sale como `automatico`, no apagará «Clientes
esperando». Para que lo apague debe salir como `template`, porque lo provocó
una persona al mover la etapa.

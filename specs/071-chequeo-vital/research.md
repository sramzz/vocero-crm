# 071 — Investigación y decisiones técnicas

[Spec](spec.md) · [Plan](plan.md)

Cada decisión dice qué se eligió, por qué y qué se descartó. Lo que se leyó en
el código va con su archivo, para que quien implementa lo pueda comprobar.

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
    Dockerfile copia tal cual (`Dockerfile:85`). No pueden importar el código
    TypeScript de la app, y este script tampoco lo necesita.
- **Descartado.**
  - Empaquetar un CLI con esbuild, como `migrate.mjs`: duplicaría el worker.
  - Que Kuma llame directamente el endpoint pesado: su intervalo no se puede
    fijar a una hora, y la prueba tarda hasta 3 minutos.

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
  - Es el mismo patrón que `src/server/bot/auth.ts`.
  - Sin `VITALES_TOKEN`, o con uno de menos de 16 caracteres, toda la
    superficie responde **404** y no 401: el módulo no existe (patrón de
    `agendaEnabled()`).
- **Por qué no reutilizar `BOT_API_KEY`.** Esa llave escribe en la bandeja. La
  de Kuma solo debe leer estados. Si se filtra, no debe dar acceso a nada más.

## R4 — Qué organización se vigila

- **Decisión.** La organización de la instancia, la misma que usa la API del
  cerebro: `resolveInstanceOrg()` (`src/server/bot/auth.ts:93`), siempre que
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
  (`src/server/webhooks/eventos.ts:199-233`).
- **Descartado.** Usar `conteoGlobal()` tal cual: cuenta los agotados de los
  últimos 30 días (spec, tabla de señales).

## R6 — Agente: cuatro causas, una sola señal

**Antes de las causas.** Si no hay despacho configurado
(`despachoActivo()` en `src/server/brains/config.ts`), la señal responde 200
con «no aplica: bandeja manual» (D10).

Con la organización de la instancia conectada, la señal se pone en rojo por
cualquiera de estas causas:

| Causa | Cómo se lee | Ya existe |
|---|---|---|
| Interruptor apagado | `agent_profile.enabled = false` | sí |
| El cerebro no responde | `getBrainHealth(urlSaludCerebro())`, con `reachable: false`. La caché de 15 s evita martillar a Nea | sí (`src/server/bot/status.ts`) |
| El cerebro rechaza los despachos | `dispatch` de conversaciones que no son de prueba, con `updated_at` en los últimos 15 min: al menos un `caducado_a_humano` y ningún `entregado` | sí, la tabla |
| La IA falla | Registro en memoria de las llamadas a `/api/bot/llm`: 3 o más fallos y ningún éxito en 15 min | **no**: hay que crearlo (R7) |

- **Por qué despachos y no solo `/health`.** Con un `BOT_API_KEY` rotado, el
  `/health` de Nea sigue sano, pero el despacho cae a humano en un minuto. Son
  3 intentos con espera de 1 s y 4 s, según `src/server/dispatch/outbox.ts:41-43`.
- **El motivo** junta todas las causas que fallan, separadas por « · ».

## R7 — Registro de llamadas a la IA (memoria del proceso)

- **Decisión.**
  - Un anillo en `globalThis`: `src/server/vitales/registro-ia.ts`, con los
    últimos 200 resultados `{ en, ok }`.
  - `pensarPorElCerebro` (`src/server/bot/llm-proxy.ts`) anota cada llamada.
    Anota `ok` si `res.ok` (2xx) y fallo en cualquier otro caso: no 2xx, la
    rama `sin_credencial` (402) o un timeout o error de red (504).
- **Por qué en memoria.**
  - Es el mismo criterio que `markBotSeen()` en `src/server/bot/status.ts`.
  - Si se reinicia, la parte de IA dice «sin datos» y no colorea. La prueba
    del chequeo programado cubre ese hueco.
  - No hace falta migración.
- **Ojo.** El proxy devuelve `ok: true` con el **status del proveedor**, aunque
  sea 401 o 402 (`llm-proxy.ts:77-82`). Hay que mirar `status`, no `ok`.

## R8 — Clientes esperando

En la organización vigilada (R4), con conversaciones que no son de prueba,
se cuentan dos cosas:

- **El agente se rindió y nadie escribió.**
  - `handoff_reason = 'error'`;
  - `handoff_at` de hace más de 10 min;
  - `last_inbound_at` de las últimas 24 h;
  - y **no existe** un mensaje `direction = 'out'` con `origin <> 'ai'` y
    `created_at > handoff_at`. Los orígenes que cuentan como persona son
    `operator`, `manual` y `template`.
- **Despacho atascado.** `dispatch.status in ('pendiente','en_vuelo')` y
  `first_message_at` de hace más de 10 min.

Notas:

- **Por qué `origin`.** Es la columna que distingue a la IA de una persona
  (`schema.ts`, tabla `message`, `origin: ai | operator | manual | template`).
  La asignación del reparto (`trabajo_conversacion`) no es una respuesta
  (spec, D5).
- **Lo que no cuenta, por construcción:**
  - un traspaso a propósito, que tiene otro `handoff_reason`;
  - un contacto «sin agente», que nunca se despacha.

  Hay que probarlo de todos modos (AC7).
- **Sin despacho configurado**, la señal responde 200 con «no aplica».

## R9 — WhatsApp (en el chequeo programado)

Con la organización de la instancia:

1. Si `meta_credentials.status = 'reconnect_required'`, es una falla:
   «WhatsApp pide reconectar».
2. Se llama `testConnection(phoneNumberId, token)`
   (`src/server/whatsapp/connect.ts:15`).
   - `invalid_token` es una falla.
   - `meta_unavailable` se reintenta una vez y, si persiste, es una falla.
3. Se leen los webhooks con un ayudante **nuevo y de solo lectura** en
   `connect.ts`, `leerWebhookDelNumero()`. Reutiliza lo que ya hacen los pasos
   1 y 3 de `registerWebhookForNumber`:
   - `GET {waba}/subscribed_apps`: si hay un override ajeno, el resultado es
     «no aplica» con su host (`skipped: "waba_override"`).
   - `GET {phone}?fields=webhook_configuration`: es correcto si
     `phone_number === webhookUrl("wa")`. Si falta, o apunta a otra URL,
     incluido otro dominio, es una falla: «el número no envía sus mensajes a
     esta instancia».
4. **Cuenta de mensajes (065).** Si `messagingAccountId` existe, se revisa
   `GET {messagingAccountId}/subscribed_apps`. Si viene vacío, es una falla.

Notas:

- **Por qué la URL completa y no la ruta.** Para desconectar se compara la ruta
  (`sameWebhookPath`), porque el dominio pudo cambiar. Para saber si los
  mensajes **llegan aquí**, un dominio viejo es justo la falla que se busca.
- **El wa-mock ya sirve estas lecturas**
  (`src/app/api/dev/wa-mock/graph/[...path]/route.ts:250-300`), y un token que
  termina en `-invalid` produce el error 190.
- **Un token `-invalid` no se puede guardar.** Ajustes → WhatsApp prueba la
  conexión al guardar y responde 422. Por eso la rama «token inválido» se
  cubre con prueba unitaria. En vivo, la QA usa
  `status = 'reconnect_required'`.

## R10 — La conversación de prueba

- **Contacto fijo.** Teléfono e identidad `5210000007100`, archivado, nombre
  «Chequeo vital». Se crea con el mismo `onConflictDoNothing` sobre
  `(organizationId, channel, waIdentity)` que el Laboratorio
  (`src/server/lab/runner.ts:upsertTestContact`).
- **Antes de cada prueba:**
  - se borran las conversaciones `is_test` de ese contacto, y los mensajes y
    despachos caen en cascada;
  - por cada una se manda `avisarOlvido(construirEventoOlvido(...))`, igual
    que `olvidar()` en el Laboratorio.
  - No se usa `src/server/inbox/eliminar.ts`: rechaza a propósito las
    conversaciones de prueba (`eliminar.ts:87`).
- **La prueba:**
  1. Se crea la conversación (`isTest: true`, `aiEnabled: true`).
  2. Se inserta el mensaje entrante «Hola, ¿siguen atendiendo hoy?».
  3. Se ejecuta
     `encolarDespacho({ ..., inmediato: true }) → iniciarWorker() → programarTanda(notBefore)`,
     como `turnoPorDespacho` en el Laboratorio.
  4. Se sondea cada 500 ms hasta 90 s.
- **Cuándo pasa, a diferencia del Laboratorio.** El Laboratorio da por bueno
  el silencio. Aquí no: con un saludo neutro, callar es una falla. Pasa si hay
  un mensaje `out` posterior, **o un traspaso**. A las 23:00 Nea puede pasar la
  conversación por estar fuera de horario: eso también prueba que el cerebro
  recibió, pensó y actuó.
- **Fallas, cada una con su motivo:**
  - `caducado_a_humano`: «el cerebro no aceptó el mensaje»;
  - entregado y callado durante 90 s: «recibió el mensaje y no contestó en
    90 s»;
  - nunca entregado: «el mensaje no llegó al cerebro en 90 s».
- **Interruptor apagado.** La prueba no despacha y falla con «el Agente está
  apagado».
- **Reintento.** Una prueba fallida se repite una vez (AC13). El chequeo
  completo puede tardar hasta unos 3 minutos y medio.
- **No se refactoriza `runner.ts`.** Copiar el sondeo, unas 40 líneas, es
  menos riesgo que cambiar el Laboratorio. Se anota como deuda en el plan.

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
  | `SONDA_SILENCIO_MS` | 45 s |

- **Atajos para el arnés E2E.** Para no esperar 10 minutos reales, con los
  mocks encendidos (`isMockEnabled()` de `src/lib/env.ts`) se aceptan
  `VITALES_E2E_ESPERA_MS` y `VITALES_E2E_SONDA_MS`. En producción se ignoran:
  no se pueden poner por error.
- **Las reglas son funciones puras**, como `reglaEntrada` o `reglaAgente`, que
  reciben conteos y un `now`. Las pruebas unitarias las cubren sin base de
  datos.

## R13 — El script de la tarea y el envío a Kuma

- `scripts/vitales/ejecutar.mjs` es ESM de Node 22 sin dependencias. Su lógica
  pura vive en `scripts/vitales/lib.mjs` y se prueba con Vitest, como
  `tests/unit/copias-retencion.test.ts`.
- **Variables que usa:**
  - `VITALES_TOKEN` (obligatoria; sin ella imprime «no configurado» y sale
    con 1);
  - `VITALES_PUSH_URL` (opcional);
  - `PORT` (por omisión 3000).
- **La llamada al chequeo.** `fetch('http://127.0.0.1:' + PORT + '/api/vitales/chequeo', { method: 'POST' })`
  con un timeout de 6 min.
  - Si la app no contesta, el veredicto es *down* con «Vocero no responde al
    chequeo».
- **El envío.** Se toma `VITALES_PUSH_URL`, se reemplazan los parámetros
  `status`, `msg` y `ping` con `URL.searchParams.set` y se hace un `GET` con
  10 s de timeout y un reintento.
  - `msg` se corta a 200 caracteres.
  - Jamás se imprime la URL completa: lleva el token del monitor. Solo el
    host.
- **Código de salida.** 0 si todo pasó y 1 en cualquier otro caso. Un fallo al
  enviar a Kuma también da 1, y la ejecución queda roja en el historial de
  Coolify.

## R14 — Lo que se deja como deuda conocida

- El sondeo de la prueba duplica el del Laboratorio (R10). Si un tercer lugar
  lo necesita, conviene extraerlo a `src/server/dispatch/`.
- El registro de la IA se pierde al reiniciar (R7).
- Si hubiera varias réplicas, el candado de R11 no bastaría. Hoy hay una.

# 071 — Entorno de prueba y datos

[Spec](spec.md) · [Plan](plan.md) · [Contrato](contracts/vitales.md) ·
[Tareas](tasks.md)

Para las tareas de [tasks.md](tasks.md). Todo lo local corre con mocks: ningún
paso toca WhatsApp real ni gasta IA. **La verificación la hacen los guiones**;
este archivo dice cómo se monta el entorno, qué datos usan y cómo mirar algo a
mano cuando un guion falla. Nada de lo de abajo sustituye a una `Q`.

## 1. El entorno

Lo monta **Q01** ([tasks.md, fase 0](tasks.md#fase-0--entorno)), con comandos
y su salida esperada. En resumen:

| Qué | Valor |
|---|---|
| Postgres | el de Homebrew en `127.0.0.1:5432` (datos en `tmp/vocero-postgres` del checkout principal) |
| Rol propio | `vocero_e2e_071`, con `CREATEDB` y clave nueva (nunca la de `.env`) |
| Base | `vocero_071_e2e` |
| Archivo de entorno | `.env.e2e-071`: 27 variables, con secretos generados al crearlo. Ignorado por git |
| Variantes | `.env.e2e-071-sin-llave` (sin `VITALES_TOKEN`) y `.env.e2e-071-sin-cerebro` (sin `BRAIN_DISPATCH_URL`) |
| App | `http://localhost:3280`, con `WA_MOCK_ENABLED=true` y los mocks de Meta y de la IA |
| Cerebro falso | `127.0.0.1:3281`. Lo levanta cada guion |

Lo que `.env.e2e-071` añade a la configuración estándar de los guiones:

```bash
VITALES_TOKEN=<48 caracteres generados>
VITALES_E2E_ESPERA_MS=5000     # «10 minutos» pasan a ser 5 segundos
VITALES_E2E_SONDA_MS=8000      # «90 segundos» pasan a ser 8
WEBHOOK_RETRY_FAST=1           # agotar un evento de webhook tarda segundos, no horas
```

Las dos `VITALES_E2E_*` solo valen con los mocks encendidos. En producción se
ignoran.

**Secretos.** Nunca copies valores de `.env` a un archivo de pruebas ni los
imprimas. El registro de `next dev` escribe la ruta
`/api/webhooks/wa/<token>`: si enseñas un trozo, tapa el token.

**Fechas.** Las columnas de fecha guardan la hora en UTC, sin zona. Si
escribes una fecha a mano, usa `(now() at time zone 'utc')`, no `now()`.

## 2. Los datos de los guiones

No hay que cargar nada a mano: cada guion entra, conecta el wa-mock, crea lo
suyo y deja el interruptor del Agente apagado.

| Qué | Valor |
|---|---|
| Cuenta | `e2e@vocero.test`, contraseña `password-e2e-123`. Es la de `e2e-selftest`: se registra en una base sin organización, o entra si ya existe |
| WhatsApp (wa-mock) | cuenta `WABA-071`, número `PN-071`, token `tok-071` |
| Clientes | un teléfono por caso y por corrida (`telefono(n)`, en los [atajos comunes](tasks.md#atajos-comunes) de los guiones) |
| Contacto de la prueba | `5210000007100`, «Chequeo vital», archivado. No se usa para nada más |

**El wa-mock guarda su estado en memoria.** Tras reiniciar la app, o tras un
`DELETE /api/dev/wa-mock/outbox`, hay que volver a guardar la conexión de
WhatsApp: si no, el número queda sin webhook y la comprobación WhatsApp falla.
Los guiones lo hacen solos.

## 3. Correr los guiones

Con la app arrancada sobre `vocero_071_e2e` (Q01, paso 8):

```bash
node --env-file=.env.e2e-071 scripts/e2e-vitales.mjs
```

Los otros dos piden la app arrancada con su archivo:

```bash
node --env-file=.env.e2e-071-sin-llave   scripts/e2e-vitales-apagado.mjs sin-llave
node --env-file=.env.e2e-071-sin-cerebro scripts/e2e-vitales-apagado.mjs sin-cerebro
```

Cada uno termina en `N/N comprobaciones OK` y sale con 0, o imprime `FAIL` en
lo que falló y sale con 1.

## 4. Mirar algo a mano

Solo para entender un `FAIL`. La llave se lee del archivo, sin imprimirla:

```bash
set -a; . ./.env.e2e-071; set +a
for s in entrada agente esperando; do
  curl -s -w " → HTTP %{http_code}\n" -H "Authorization: Bearer $VITALES_TOKEN" http://localhost:3280/api/vitales/$s
done
curl -s -X POST -H "Authorization: Bearer $VITALES_TOKEN" http://localhost:3280/api/vitales/chequeo
```

Lo esperado depende del estado de la base:

- **Sin WhatsApp conectado:** las tres señales responden 200 con
  `"aplica": false`.
- **Con WhatsApp y sin cerebro levantado:** `agente` responde 503 con «el
  cerebro no responde».

Para provocar una falla a mano, levanta el cerebro falso en una consola de
Node que se quede abierta, desde la raíz del repo:

```bash
node --env-file=.env.e2e-071
```

```js
const { levantarCerebroFalso } = await import(process.cwd() + "/scripts/lib/cerebro-falso.mjs");
const cerebro = await levantarCerebroFalso({ base: process.env.APP_BASE_URL, botKey: process.env.BOT_API_KEY });
cerebro.estado.modo = "422";        // "ok" | "500" | "422" | "lento" | "colgado"
cerebro.estado.salud = "503";       // "ok" | "503" | "colgada"
cerebro.estado.responder = "todas"; // "todas" | "prueba" | "ninguna"
cerebro.estado.recibidos.length;    // lo que le llegó
```

Los modos son **textos**: `cerebro.estado.modo = 500`, como número, no hace
nada.

| Para ver… | Haz… | Espera… |
|---|---|---|
| Agente rojo por interruptor | apaga el Agente (`PUT /api/agent/profile` con `{"enabled": false}`) | `agente` 503 «el Agente está apagado» |
| Agente rojo por `/health` | `cerebro.estado.salud = "503"`; espera 16 s por la caché | `agente` 503 «el cerebro no responde» |
| Agente rojo por despachos rechazados | `cerebro.estado.modo = "422"` (un 422 no se reintenta: caduca al momento); manda un entrante por `POST /api/dev/wa-mock/inbound` | `agente` 503 «el cerebro rechaza los mensajes» |
| Clientes esperando | lo mismo de arriba y espera 5 s | `esperando` 503 con `sinRespuestaHumana: 1` |
| …y que se apague | toma el hilo (`POST /api/conversations/<id>/trabajo` con `{"accion":"asumir","version":<la del hilo>}`) y contesta como operador (`POST /api/conversations/<id>/messages`). Sin tomarlo, la respuesta es un 403 (072) | `esperando` 200 |
| Entrada roja | `POST /api/dev/webhook-fallo` con `{"veces":6}` y un entrante | `entrada` 503 con `agotados24h ≥ 1` |
| WhatsApp pide reconectar | `update meta_credentials set status = 'reconnect_required';` | el chequeo dice «WhatsApp: WhatsApp pide reconectar» |
| El número apunta a otro sitio | `POST /api/dev/wa-mock/revisar` con `{"overridesDeNumero":{"PN-071":"https://otro.ejemplo/hook/x"}}` | el chequeo dice «WhatsApp: el número envía sus mensajes a otro servicio (otro.ejemplo)» |

## 5. El script de la tarea, a mano

Un Kuma falso que imprime lo que recibe:

```bash
node -e 'require("http").createServer((q,r)=>{console.log(new Date().toISOString(), q.url);r.end("{\"ok\":true}")}).listen(3299)'
```

En otra terminal:

```bash
set -a; . ./.env.e2e-071; set +a
PORT=3280 VITALES_PUSH_URL="http://127.0.0.1:3299/api/push/kuma-falso?status=up&msg=OK&ping=" \
  node scripts/vitales/ejecutar.mjs; echo "salió con $?"
```

Lo esperado:

- Una línea por comprobación (`✓`, `✗` o `–`).
- El Kuma falso imprime `/api/push/kuma-falso?status=up&msg=todo+bien…`, o
  `status=down&msg=…` si algo falló.
- El script sale con 0 o con 1.

## 6. En vivo

La puesta en marcha está en [tasks.md, fase 8](tasks.md#fase-8--en-vivo-staging-luego-oral-10)
y, cuando exista, en [docs/chequeo-vital.md](../../docs/chequeo-vital.md)
(tarea T19). Primero la tubería en Staging; después Oral 10, donde Nea
contesta a la prueba de verdad.

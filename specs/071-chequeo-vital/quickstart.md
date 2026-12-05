# 071 — Guía rápida: probar el chequeo vital en local y en Staging

[Spec](spec.md) · [Plan](plan.md) · [Contrato](contracts/vitales.md)

Esta guía es para quien programa y para quien verifica. Todo lo local corre con
mocks: ningún paso toca WhatsApp real ni gasta IA.

## 1. Entorno local

Parte de la configuración estándar de los guiones, descrita arriba de
`scripts/lib/cerebro-falso.mjs`. Cópiala en un archivo `.env.e2e-071` y haz
dos cambios:

1. En `DATABASE_URL`, cambia el nombre de la base de `vocero_036_e2e` a
   **`vocero_071_e2e`**. Créala vacía:
   `createdb -h localhost -p 5433 -U postgres vocero_071_e2e`.
2. Añade al final:

```bash
VITALES_TOKEN=vitales-local-0123456789abcdef
VITALES_PUSH_URL=http://127.0.0.1:3299/api/push/kuma-falso?status=up&msg=OK&ping=
VITALES_E2E_ESPERA_MS=3000
VITALES_E2E_SONDA_MS=8000
WEBHOOK_RETRY_FAST=1
```

Luego migra y arranca. `pnpm db:migrate` lee `.env`, así que pásale la base a
mano:

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5433/vocero_071_e2e pnpm db:migrate
node --env-file=.env.e2e-071 node_modules/next/dist/bin/next dev -p 3260
```

Primera vez: regístrate en `http://localhost:3260`, que crea la única
organización, y conecta WhatsApp en Ajustes → WhatsApp con `PN-071-1` y
`tok-071`. El wa-mock guarda su estado en memoria: **tras cada reinicio de la
app, vuelve a guardar la conexión.**

Comprueba:

```bash
curl -s http://localhost:3260/api/health | jq .features.vitales   # → true
```

## 2. Las señales a mano

```bash
T=vitales-local-0123456789abcdef
for s in entrada agente esperando; do
  curl -s -o /dev/stdout -w " → HTTP %{http_code}\n" \
    -H "Authorization: Bearer $T" http://localhost:3260/api/vitales/$s
done
```

Lo esperado depende del estado de la base:

- **Sin organización con WhatsApp conectado:** las tres responden 200 con
  `"aplica": false`.
- **Con una conectada pero sin cerebro levantado:** `agente` responde 503 con
  «el cerebro no responde».

Comprueba también:

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3260/api/vitales/agente                  # 401
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer x" http://localhost:3260/api/vitales/agente  # 401
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer $T" http://localhost:3260/api/vitales/otra   # 404
```

## 3. Simular cada falla

El arnés `scripts/e2e-vitales.mjs` (tarea T17) levanta el cerebro falso
solo. Para probar a mano, levántalo en una consola de Node que se quede
abierta, desde la raíz del repo:

```bash
node --env-file=.env.e2e-071
```

```js
const { levantarCerebroFalso } = await import(process.cwd() + "/scripts/lib/cerebro-falso.mjs");
const cerebro = await levantarCerebroFalso({ base: process.env.APP_BASE_URL, botKey: process.env.BOT_API_KEY });
// Desde aquí lo cambias mientras la app corre:
cerebro.estado.modo = "500";        // "ok" | "500" | "422" | "lento" | "colgado"
cerebro.estado.salud = "503";       // "ok" | "503" | "colgada"
cerebro.estado.responder = "todas"; // "todas" | "prueba" | "ninguna"
cerebro.estado.recibidos.length;    // lo que le llegó
```

Los modos son **textos**: `cerebro.estado.modo = 500`, como número, no hace
nada.

| Para ver… | Haz… | Espera… |
|---|---|---|
| Agente rojo por interruptor | apaga el Agente en la app (Agente → interruptor) | `agente` 503 «el Agente está apagado» |
| Agente rojo por `/health` | `cerebro.estado.salud = "503"`; espera 16 s por la caché | `agente` 503 «el cerebro no responde» |
| Agente rojo por despachos rechazados | `cerebro.estado.modo = "500"`; manda un entrante por `POST /api/dev/wa-mock/inbound` | `agente` 503 «el cerebro rechaza los mensajes» |
| Clientes esperando | lo mismo de arriba y espera `VITALES_E2E_ESPERA_MS` | `esperando` 503 con `sinRespuestaHumana: 1` |
| …y que se apague | contesta desde la bandeja como operador | `esperando` 200 |
| Entrada roja | `POST /api/dev/webhook-fallo` con `{"veces":6}` y un entrante (necesita `WEBHOOK_RETRY_FAST=1`) | `entrada` 503 con `agotados24h ≥ 1` |
| WhatsApp pide reconectar | `update meta_credentials set status = 'reconnect_required';`. Un token `-invalid` no se puede guardar: esa rama la cubre la prueba unitaria | el chequeo dice «WhatsApp: WhatsApp pide reconectar» |

## 4. El chequeo programado a mano

Levanta un Kuma falso que imprima lo que recibe:

```bash
node -e 'require("http").createServer((q,r)=>{console.log(new Date().toISOString(), q.url);r.end("{\"ok\":true}")}).listen(3299)'
```

En otra terminal:

```bash
PORT=3260 VITALES_TOKEN=$T VITALES_PUSH_URL="http://127.0.0.1:3299/api/push/kuma-falso?status=up&msg=OK&ping=" \
  node scripts/vitales/ejecutar.mjs; echo "salió con $?"
```

Lo esperado:

- Una línea por comprobación (`✓`, `✗` o `–`).
- El Kuma falso imprime `/api/push/kuma-falso?status=up&msg=todo+bien…`, o
  `status=down&msg=…` si algo falló.
- El script sale con 0 o con 1.
- El outbox del wa-mock (`GET /api/dev/wa-mock/outbox`) no gana ningún envío
  por la prueba.

## 5. En Staging, antes de Oral 10

Estos pasos los hace quien verifica, con quien tenga acceso a Coolify y a
Kuma. La lista completa está en [tasks.md](tasks.md), fase 7.

1. Desplegar la rama en Staging y poner `VITALES_TOKEN` y `VITALES_PUSH_URL`
   en las variables de runtime.
2. Crear en Kuma los cinco monitores de Staging. Cuáles y cómo, en
   [docs/chequeo-vital.md](../../docs/chequeo-vital.md), que crea la tarea T18.
3. Correr la tarea programada a mano desde Coolify y ver *up* en Kuma.
4. Apagar el interruptor del Agente en Staging y ver «Staging · Agente» en
   rojo en 5 minutos o menos. Volver a encenderlo.
5. Detener la aplicación de Staging y ver «Staging · Alcanzable» en rojo,
   con el aviso de Telegram encendido solo para esta prueba.

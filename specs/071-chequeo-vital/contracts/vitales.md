# Contrato 071 — `/api/vitales/*` y el envío a Uptime Kuma

[Spec](../spec.md) · [Plan](../plan.md) · [Investigación](../research.md)

Lo consume algo fuera de este repo: Uptime Kuma. Un cambio incompatible aquí
rompe los monitores de cada instancia, así que se versiona como cualquier
contrato publicado (Principio VI).

## Existencia y autenticación (todas las rutas)

| Situación | Respuesta |
|---|---|
| `VITALES_TOKEN` sin definir o con menos de 16 caracteres | `404` `{ "error": { "code": "not_found", "message": "No encontrado" } }` |
| Sin llave o con una llave incorrecta | `401` `{ "error": { "code": "unauthorized", "message": "No autorizado" } }` |
| Más de 30 intentos fallidos por minuto desde la misma IP | `429` `{ "error": { "code": "rate_limited", … } }` |

- La llave llega en `Authorization: Bearer <VITALES_TOKEN>` o en
  `X-API-Key: <VITALES_TOKEN>`.
- Todas las respuestas llevan `Cache-Control: no-store`.
- Ninguna lleva nombres, teléfonos, texto de mensajes, URLs completas ni
  secretos.

## `GET /api/vitales/{señal}`

La `señal` es `entrada`, `agente` o `esperando`. Cualquier otro valor
responde `404`.

**200 (bien) o 503 (mal)**, con el mismo cuerpo:

```json
{
  "ok": false,
  "senal": "agente",
  "motivo": "el cerebro no responde (timeout) · el Agente está apagado",
  "aplica": true,
  "conteos": { "despachosRechazados": 0, "fallosIa": 0 },
  "revisadoEn": "2026-12-05T16:02:11.000Z"
}
```

| Campo | Tipo | Significado |
|---|---|---|
| `ok` | boolean | `true` si el código es 200 y `false` si es 503 |
| `senal` | string | la señal pedida |
| `motivo` | string | una frase corta en español. Con varias causas van separadas por « · ». Con todo bien: «sin novedades» |
| `aplica` | boolean | `false` cuando la señal no tiene sentido en esta instancia, como «no aplica: bandeja manual» o «sin WhatsApp conectado». En ese caso, `ok: true` y 200 |
| `conteos` | objeto de números | lo contado. Las claves dependen de la señal (tabla siguiente) |
| `revisadoEn` | ISO 8601 | cuándo se calculó |

| Señal | Claves de `conteos` |
|---|---|
| `entrada` | `agotados24h`, `pendientesViejos` |
| `agente` | `agenteApagado` (0 o 1), `despachosRechazados`, `fallosIa` |
| `esperando` | `sinRespuestaHumana`, `despachosAtascados` |

El significado de cada señal está en el [spec, tabla de señales](../spec.md#las-señales)
y la regla exacta en [research.md](../research.md) (R5, R6, R8).

## `POST /api/vitales/chequeo`

Corre el chequeo programado completo. Tarda entre segundos y unos 3,5 minutos.
Lo llama el script de la tarea por `127.0.0.1`. Kuma no lo llama.

| Situación | Respuesta |
|---|---|
| Terminó (bien o mal) | `200` con el cuerpo de abajo |
| Ya hay un chequeo en curso | `409` `{ "error": { "code": "en_curso", "message": "Ya hay un chequeo en curso" } }` |

```json
{
  "ok": false,
  "inicio": "2026-12-05T12:00:00.000Z",
  "fin": "2026-12-05T12:01:34.000Z",
  "comprobaciones": [
    { "nombre": "Prueba con el cerebro", "estado": "falla", "motivo": "recibió el mensaje y no contestó en 90 s" },
    { "nombre": "WhatsApp", "estado": "ok", "motivo": "token válido y webhook de esta instancia" },
    { "nombre": "Tráfico", "estado": "ok", "motivo": "14 mensajes de clientes en 24 h" },
    { "nombre": "Entrada", "estado": "ok", "motivo": "sin novedades" },
    { "nombre": "Agente", "estado": "ok", "motivo": "sin novedades" },
    { "nombre": "Clientes esperando", "estado": "ok", "motivo": "sin novedades" }
  ],
  "resumen": "Prueba con el cerebro: recibió el mensaje y no contestó en 90 s"
}
```

- **`estado`** vale `ok`, `falla` o `no_aplica`.
  - `ok` en la raíz es `true` si ninguna comprobación quedó en `falla`.
  - `no_aplica` no cuenta como falla.
- **`resumen`:**
  - con todo bien, «todo bien (6 comprobaciones)»;
  - si no, las fallas como «Nombre: motivo», separadas por « · ».
  - Mide 200 caracteres como máximo.

## El envío a Kuma (lo hace el script, no la app)

`GET <VITALES_PUSH_URL>`, reemplazando estos parámetros:

| Parámetro | Valor |
|---|---|
| `status` | `up` si `ok`, `down` si no |
| `msg` | el `resumen` (URL-encoded por `URLSearchParams`) |
| `ping` | vacío |

Sin `VITALES_PUSH_URL` no se envía nada.

**Salida del script** (`node /app/vitales/ejecutar.mjs`):

| Caso | Imprime | Envía | Sale con |
|---|---|---|---|
| Todo bien | una línea `✓ Nombre — motivo` por comprobación | `up` | 0 |
| Alguna falla | `✓`, `✗` o `–` (no aplica) por línea | `down` con el resumen | 1 |
| Sin `VITALES_TOKEN` | `Chequeo vital no configurado: falta VITALES_TOKEN` | nada | 1 |
| La app no contesta | `✗ Vocero no responde al chequeo` | `down` «Vocero no responde al chequeo» | 1 |
| `409` en curso | `– Ya hay un chequeo en curso` | nada | 1 |
| Kuma no contesta tras un reintento | lo de arriba más `✗ No se pudo avisar a Kuma (<host>)` | — | 1 |

## `GET /api/health` (cambio aditivo)

`features` gana `vitales: boolean`, que vale `true` cuando `VITALES_TOKEN` está
definido y válido. No cambia `ok` ni el código HTTP.

## Variables de entorno nuevas

| Variable | Obligatoria | Para qué |
|---|---|---|
| `VITALES_TOKEN` | para encender el módulo | llave de Kuma y del script; 16 caracteres o más (`openssl rand -hex 24`) |
| `VITALES_PUSH_URL` | no | URL del monitor *Push* de Kuma |
| `VITALES_MIN_ENTRANTES_24H` | no | mínimo de mensajes de clientes en 24 h (por omisión 1; 0 apaga la comprobación) |
| `VITALES_E2E_ESPERA_MS`, `VITALES_E2E_SONDA_MS` | no | solo con mocks encendidos: acortan las esperas en el arnés E2E. En producción se ignoran |

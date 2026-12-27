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
- Un método que la ruta no define (un `POST` a una señal, un `GET` al
  chequeo) responde `405`. Lo da Next antes de llegar al código, con el
  módulo encendido o apagado.
- Todas las demás respuestas llevan `Cache-Control: no-store`.
- Ninguna lleva nombres, teléfonos, texto de mensajes, URLs completas ni
  secretos. De un webhook ajeno solo se dice el host.

## `GET /api/vitales/{señal}`

La `señal` es `entrada`, `agente` o `esperando`. Cualquier otro valor
responde `404`.

**200 (bien) o 503 (mal)**, con el mismo cuerpo:

```json
{
  "ok": false,
  "senal": "agente",
  "motivo": "el Agente está apagado · el cerebro no responde (timeout)",
  "aplica": true,
  "conteos": { "agenteApagado": 1, "despachosRechazados": 0, "fallosIa": 0 },
  "revisadoEn": "2026-12-05T16:02:11.000Z"
}
```

| Campo | Tipo | Significado |
|---|---|---|
| `ok` | boolean | `true` si el código es 200 y `false` si es 503 |
| `senal` | string | la señal pedida |
| `motivo` | string | una frase corta en español. Con varias causas van separadas por « · ». Con todo bien: «sin novedades» |
| `aplica` | boolean | `false` cuando la señal no tiene sentido en esta instancia: «no aplica: bandeja manual» o «no aplica: sin WhatsApp conectado». En ese caso, `ok: true` y 200 |
| `conteos` | objeto de números | lo contado. Las claves dependen de la señal (tabla siguiente) |
| `revisadoEn` | ISO 8601 | cuándo se calculó |

| Señal | Claves de `conteos` |
|---|---|
| `entrada` | `agotados24h`, `pendientesViejos` |
| `agente` | `agenteApagado` (0 o 1), `despachosRechazados`, `fallosIa` |
| `esperando` | `sinRespuestaHumana`, `despachosAtascados` |

El significado de cada señal está en el [spec, tabla de señales](../spec.md#las-señales)
y la regla exacta en [research.md](../research.md) (R5, R6, R8).

Si la señal no se pudo calcular (la base no responde, por ejemplo), responde
`503` con el mismo cuerpo: `motivo: "no se pudo revisar"`, `aplica: true` y
`conteos: {}`.

El motivo de `entrada` dice «evento entrante», no «de WhatsApp»: cuenta
también los canales opcionales.

## `POST /api/vitales/chequeo`

Corre el chequeo programado completo. Tarda entre segundos y unos 4 minutos.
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
    { "nombre": "WhatsApp", "estado": "ok", "motivo": "token válido; los mensajes del número llegan a esta instancia" },
    { "nombre": "Tráfico", "estado": "ok", "motivo": "14 mensajes de clientes en 24 h" },
    { "nombre": "Entrada", "estado": "ok", "motivo": "sin novedades" },
    { "nombre": "Agente", "estado": "ok", "motivo": "sin novedades" },
    { "nombre": "Clientes esperando", "estado": "ok", "motivo": "sin novedades" }
  ],
  "resumen": "Prueba con el cerebro: recibió el mensaje y no contestó en 90 s"
}
```

- **Las comprobaciones** van siempre en este orden y con estos nombres:
  «Prueba con el cerebro», «WhatsApp», «Tráfico», «Entrada», «Agente» y
  «Clientes esperando».
- **`estado`** vale `ok`, `falla` o `no_aplica`.
  - `ok` en la raíz es `true` si ninguna comprobación quedó en `falla`.
  - `no_aplica` no cuenta como falla.
- **`resumen`:**
  - con todo bien, «todo bien (6 comprobaciones)»;
  - si no, las fallas como «Nombre: motivo», separadas por « · ».
  - Mide 200 caracteres como máximo. Si se corta, termina en «…».

**Motivos de «Prueba con el cerebro»** (regla en [research.md R10](../research.md#r10--la-conversación-de-prueba)):

| Estado | Motivo |
|---|---|
| `ok` | «el cerebro contestó» · «el cerebro traspasó la conversación» |
| `falla` | «el cerebro no aceptó el mensaje» · «el cerebro recibió el mensaje y se rindió» · «recibió el mensaje y no contestó en N s» · «el mensaje no llegó al cerebro en N s» · «el Agente está apagado» |
| `no_aplica` | «bandeja manual» · «sin WhatsApp conectado» |

**Motivos de «WhatsApp»** (regla en [research.md R9](../research.md#r9--whatsapp-en-el-chequeo-programado-sobre-la-074)):

| Estado | Motivo |
|---|---|
| `ok` | «token válido; los mensajes del número llegan a esta instancia» |
| `falla` | «WhatsApp pide reconectar» · «el token no es válido o expiró» · «Meta no responde» · «Meta rechazó la consulta del número» · «el número envía sus mensajes a otro servicio (host)» · «ninguna app está suscrita: Meta no avisa de los mensajes nuevos» · «no hay ruta hacia esta instancia: pulsa Registrar en Meta en Ajustes → WhatsApp» · «no se pudo leer en Meta por dónde llegan los mensajes» |
| `no_aplica` | «sin WhatsApp conectado» · «la cuenta envía sus mensajes a otro servicio (host)» |

Una comprobación que no se pudo hacer sale como `falla` «no se pudo revisar».

## El envío a Kuma (lo hace el script, no la app)

`GET <VITALES_PUSH_URL>`, reemplazando estos parámetros:

| Parámetro | Valor |
|---|---|
| `status` | `up` si `ok`, `down` si no |
| `msg` | el `resumen` (URL-encoded por `URLSearchParams`) |
| `ping` | vacío |

Sin `VITALES_PUSH_URL`, o con ella vacía, no se envía nada.

**Salida del script** (`node /app/vitales/ejecutar.mjs`):

| Caso | Imprime | Envía | Sale con |
|---|---|---|---|
| Todo bien | una línea `✓ Nombre — motivo` por comprobación | `up` | 0 |
| Alguna falla | `✓`, `✗` o `–` (no aplica) por línea | `down` con el resumen | 1 |
| Sin `VITALES_TOKEN` | `Chequeo vital no configurado: falta VITALES_TOKEN` | nada | 1 |
| La app no contesta en 280 s, o contesta otra cosa | `✗ Vocero no responde al chequeo` | `down` «Vocero no responde al chequeo» | 1 |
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
| `VITALES_E2E_ESPERA_MS`, `VITALES_E2E_SONDA_MS` | no | solo con mocks encendidos: acortan las esperas en los guiones E2E. En producción se ignoran |

Las tres primeras pasan al contenedor por `docker-compose.coolify.yml` y
`docker-compose.yml`. Una variable vacía cuenta como no definida.

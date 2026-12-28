# Plan 071 — Chequeo vital

**Branch**: `071-chequeo-vital` (la crea Q01 desde `codex/coolify-deploy`) |
**Date**: 2026-12-04, revisado el 2026-12-26 y el 2026-12-27 | **Spec**: [spec.md](spec.md)

**Artefactos**: [research.md](research.md) (decisiones R1–R17) ·
[data-model.md](data-model.md) · [contracts/vitales.md](contracts/vitales.md) ·
[quickstart.md](quickstart.md) · [tasks.md](tasks.md)

**Quién lo construye**: agentes, con tareas pequeñas y verificación sin una
persona en el bucle. Este plan dice qué archivo toca cada pieza, qué función
existente reutiliza y cómo se prueba. Quien implementa no debería tener que
adivinar. Si algo no está aquí, se pregunta antes de inventarlo (Principio
VII).

**Revisado contra el código de `590bc39`** (26 de diciembre de 2026). Lo que
cambió respecto del 5 de diciembre está en
[research.md R15](research.md#r15--qué-cambió-al-revisar-contra-el-código-del-26-de-diciembre),
y lo que corrigió la segunda pasada del 27 de diciembre, en
[R17](research.md#r17--segunda-pasada-contra-el-código-27-de-diciembre).

## Resumen

Vocero gana dos superficies protegidas por `VITALES_TOKEN`:

1. **Señales ligeras.** `GET /api/vitales/{entrada|agente|esperando}` responde
   200 o 503 en milisegundos. Uptime Kuma las consulta cada 2 a 5 minutos.
2. **Chequeo programado.** `POST /api/vitales/chequeo` corre una conversación
   de prueba con el cerebro, revisa WhatsApp en Meta, cuenta el tráfico de
   24 h y vuelve a leer las señales. Lo llama un script, `node
   /app/vitales/ejecutar.mjs`, que Coolify ejecuta a las 07:00, 13:00, 17:00 y
   23:00. El script envía el veredicto a un monitor *Push* de Kuma.

No hay migración, ni dependencias nuevas, ni pantalla. Kuma se muda al
servidor de Coolify, y eso es trabajo de operación, no de código.

## Contexto técnico

| | |
|---|---|
| **Lenguaje** | TypeScript estricto (`strict` + `noUncheckedIndexedAccess`), Node 22. El script de la tarea es ESM `.mjs` sin dependencias |
| **Framework** | Next.js 15 App Router: rutas en `src/app/api/vitales/`. En una ruta dinámica, `params` es una promesa |
| **Base** | PostgreSQL + Drizzle, solo lectura salvo la conversación de prueba. Toda consulta con `scoped()`. Las fechas se guardan en UTC, sin zona |
| **Pruebas** | Vitest (`tests/unit/**/*.test.ts`, sin Postgres) para reglas, rutas y script. Dos guiones E2E, `scripts/e2e-vitales.mjs` y `scripts/e2e-vitales-apagado.mjs`, con el wa-mock, el ai-mock y el cerebro falso (`scripts/lib/cerebro-falso.mjs`) |
| **Plataforma** | Contenedor `app` de Coolify (un proceso por instancia, con su Nea al lado). Tarea programada de Coolify como en 067 |
| **Rendimiento** | Una señal debe responder en menos de 1 s con la base sana. El `/health` del cerebro ya tiene caché de 15 s (`getBrainHealth`) |
| **Límites** | El chequeo completo tarda unos 4 minutos como máximo. El script corta a los 280 s |
| **Escala** | Oral 10 (antes de salir a pacientes), Staging (parado para pruebas) y Tejas Trading (detenida). Una organización por instancia (R4) |

No quedan puntos por aclarar: todo lo abierto se resolvió en
[research.md](research.md).

## Constitution Check

*Puerta antes de la fase 0; revisada de nuevo tras el diseño y el 26 de
diciembre.*

| Principio | Cómo se cumple | ✓ |
|---|---|---|
| I · Seguridad | `VITALES_TOKEN` se compara en tiempo constante y nunca va a logs ni respuestas. El script nunca imprime la URL del *Push*, solo su host. Las señales no llevan datos de clientes. Del token de WhatsApp solo se dice si es válido, y de un webhook ajeno solo el host | ✓ |
| II · Soberanía | Kuma es un conector opcional: el núcleo no lo llama. Lo llama el script, solo con `VITALES_PUSH_URL`. Sin él, la salida impresa es el camino sin dependencia. Sin colas ni procesos permanentes nuevos. Las credenciales de Telegram viven en Kuma | ✓ |
| III · Multi-tenancy | Las señales leen la organización de la instancia, siempre con `scoped()` (R4) | ✓ |
| IV · Idempotencia | Leer una señal no escribe nada. El chequeo deja como mucho una conversación de prueba viva y tiene un candado de un chequeo a la vez. Nada escribe en Meta | ✓ |
| V · Hecho | Unitarias de cada regla, ruta y script. Guiones E2E con verde, falla y recuperación, con el módulo encendido y apagado. Los cuatro gates | ✓ |
| VI · Specs | Ciclo completo: spec, plan, contrato y tareas antes del código | ✓ |
| VII · Trazabilidad | Las decisiones de la spec (D1 a D10) y de research (R1 a R17), con la deuda conocida en R14 y lo que cambió en R15 y R17 | ✓ |
| VIII · Foco | Que ninguna conversación de WhatsApp quede sin atender sin que alguien lo sepa | ✓ |
| IX · En vivo | La tubería en Staging y Nea de verdad en Oral 10 (fase 8 de tasks.md), y una semana mirando falsas alarmas (SC-004) | ✓ |
| Sandbox | La conversación de prueba es `is_test`: el sender lanza, la agenda no llega a conectores y el banco de imágenes no envía. El guion comprueba cero envíos en el outbox del wa-mock | ✓ |
| Módulos opcionales | La llave es la bandera: sin `VITALES_TOKEN`, 404 (R3). Un guion lo prueba apagado | ✓ |

**Resultado**: pasa, sin excepciones que justificar.

## Arquitectura

```
                       ┌──────────────── servidor de Coolify ───────────────┐
                       │  Uptime Kuma ──Telegram──▶ dueño                    │
                       └───▲───────────────────────────▲─────────────────────┘
          GET cada 1–5 min │ (URL pública)              │ GET push (status, msg)
                           │                            │
┌──────────────────────────┼─────── servidor de apps ───┼─────────────────────┐
│  contenedor app (Vocero) │                            │                      │
│                          │                            │                      │
│   /api/health ───────────┤                            │                      │
│   /api/vitales/[senal] ──┘                            │                      │
│      └─ server/vitales/{entrada,agente,esperando}.ts  │                      │
│                                                       │                      │
│   /api/vitales/chequeo  ◀── POST 127.0.0.1 ── vitales/ejecutar.mjs ──────────┘
│      └─ server/vitales/chequeo.ts                     ▲
│           ├─ sonda.ts ──despacho──▶ cerebro (Nea)     │ Coolify: 07, 13, 17, 23 h
│           ├─ whatsapp.ts ─▶ revisar-meta (074) ─▶ Meta│
│           ├─ trafico.ts                                │
│           └─ las tres señales                          │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Estructura del proyecto

### Documentación (esta feature)

```text
specs/071-chequeo-vital/
├── spec.md                  # qué y por qué (aprobada)
├── plan.md                  # este archivo
├── research.md              # decisiones R1–R17
├── data-model.md            # sin migración; qué se lee y escribe
├── quickstart.md            # el entorno y cómo mirar algo a mano
├── contracts/vitales.md     # el contrato con Kuma
├── checklists/requirements.md
└── tasks.md                 # tareas de desarrollo, verificación y operación
```

### Código: archivos nuevos

```text
src/server/vitales/
├── umbrales.ts        # constantes + atajos E2E solo con mocks (R12)
├── tipos.ts           # ResultadoSenal, Comprobacion, ResultadoChequeo
├── flag.ts            # vitalesEnabled(): sin imports, lo lee health.ts (R3)
├── llave.ts           # requireVitalesToken(req): 404, 401 o 429 (R3)
├── organizacion.ts    # organizacionVigilada(): la de la instancia, si tiene WhatsApp (R4)
├── entrada.ts         # reglaEntrada (pura) + evaluarEntrada (R5)
├── registro-ia.ts     # anillo en memoria de llamadas a la IA (R7)
├── agente.ts          # reglaAgente (pura) + evaluarAgente (R6)
├── esperando.ts       # reglaEsperando (pura) + evaluarEsperando (R8)
├── whatsapp.ts        # comprobarWhatsApp(org), sobre la 074 (R9)
├── trafico.ts         # reglaTrafico (pura) + comprobarTrafico(org)
├── sonda.ts           # veredictoSonda (pura) + probarCerebro(org) (R10)
└── chequeo.ts         # ejecutarChequeo(): orquesta, candado, resumen (R11)

src/app/api/vitales/
├── [senal]/route.ts   # GET de las tres señales
└── chequeo/route.ts   # POST del chequeo programado

scripts/vitales/
├── lib.mjs            # puro: armarUrlPush, lineas, codigoDeSalida, hostDe (R13)
└── ejecutar.mjs       # lo que corre Coolify

scripts/e2e-vitales.mjs           # guion E2E: señales, chequeo y script
scripts/e2e-vitales-apagado.mjs   # guion E2E: sin llave y sin cerebro
tests/e2e/us-vitales.md           # los guiones en palabras
tests/unit/vitales-*.test.ts      # 15 archivos (flag.ts y llave.ts comparten uno)
docs/chequeo-vital.md             # guía de operación: Kuma, Coolify, Telegram
```

### Código: archivos que cambian

| Archivo | Cambio | Riesgo |
|---|---|---|
| `src/lib/env.ts` | cinco variables opcionales `VITALES_*` en el esquema, documentadas | bajo |
| `.env.example` | las tres de producción, comentadas, con su guía | bajo |
| `docker-compose.coolify.yml`, `docker-compose.yml` | las tres de producción pasan al contenedor `app`. Sin esto, lo que se ponga en Coolify no llega | bajo, pero imprescindible |
| `src/server/health.ts` | `features.vitales` (aditivo) y `VITALES_TOKEN` en `FlagEnv`. Importa solo `vitales/flag.ts`, que no tiene dependencias | bajo: `tests/unit/health.test.ts` compara el objeto entero en tres casos y hay que añadirles el campo |
| `tests/unit/profesionales-rutas-rol.test.ts`, `scripts/lib/profesionales-rutas.mjs` | `vitales` entra en las carpetas de `src/app/api` que no usan la sesión (como `bot` y `webhooks`) | bajo, pero imprescindible: sin esto la prueba de permisos por rol (075) se pone roja |
| `src/server/bot/llm-proxy.ts` | tres llamadas a `registrarLlamadaIa(...)`, una por rama | medio: es el camino con el que piensa Nea. Prueba obligatoria |
| `Dockerfile` | `COPY --chown=vocero:vocero scripts/vitales/ ./vitales/` en la etapa `coolify`, debajo de la de `copias` | bajo |
| `package.json` | `test:e2e:vitales` y `test:e2e:vitales-apagado` | bajo |
| `docs/coolify-self-hosting.md` | un enlace a `docs/chequeo-vital.md` | bajo |
| `AGENTS.md`, `CLAUDE.md` | una fila en el mapa del código | bajo |
| `specs/README.md`, `CHANGELOG.md` | la fila de la 071 y su entrada | bajo |

**No se toca**: `src/server/lab/runner.ts`, `src/server/inbox/eliminar.ts`,
`src/server/whatsapp/connect.ts`, `src/server/whatsapp/revisar-meta.ts`,
`src/lib/revisar-meta.ts`, el sender ni el worker de despacho. Si una tarea
parece exigirlo, se pregunta antes.

## Qué reutiliza cada módulo

| Módulo nuevo | Reutiliza (no reescribir) |
|---|---|
| `flag.ts` | nada: no importa nada, como `src/server/agenda/flag.ts` |
| `llave.ts` | patrón de `requireBotKey` en `src/server/bot/auth.ts` (`timingSafeEqual`), `checkRateLimit` y `clientIp` (`src/lib/rate-limit.ts`) y `apiError` (`src/lib/api.ts`). Responde 404 como la agenda, pero con el cuerpo JSON del contrato |
| `organizacion.ts` | `resolveInstanceOrg` (`src/server/bot/auth.ts`) + `getCredentialsByOrg` (`src/server/whatsapp/credentials.ts`) |
| `entrada.ts` | `schema.webhookEvent` |
| `agente.ts` | `despachoActivo`, `urlSaludCerebro` (`src/server/brains/config.ts`), `getBrainHealth` (`src/server/bot/status.ts`), `schema.agentProfile`, `schema.dispatch` |
| `esperando.ts` | `schema.conversation`, `schema.message`, `schema.dispatch`. La definición de «contestó una persona» es la de `src/server/trabajo/esperas.ts` |
| `whatsapp.ts` | `testConnection` (`src/server/whatsapp/connect.ts`) y `revisarConexionMeta` (`src/server/whatsapp/revisar-meta.ts`, 074) con su `veredicto.entrantes` |
| `sonda.ts` | `encolarDespacho` (`src/server/dispatch/outbox.ts`), `iniciarWorker` y `programarTanda` (`src/server/dispatch/worker.ts`), `construirEventoOlvido` (`src/server/brains/contract.ts`), `avisarOlvido` (`src/server/brains/deliver.ts`), `newId` (`src/lib/db/ids.ts`). El sondeo se copia de `turnoPorDespacho` en `runner.ts`, con otra regla de éxito (R10) |
| `chequeo.ts` | todo lo anterior |

## Cómo se trabaja

### Roles

| Rol | Hace | No hace |
|---|---|---|
| **Quien desarrolla** (una `T`) | escribe primero la prueba, luego el código, y deja un commit por tarea en la rama `071-chequeo-vital` | marcar su propia `Q`; `push` |
| **Quien verifica** (una `Q`) | corre los comandos de la `Q` en orden y compara con la salida esperada | arreglar el código: devuelve la tarea con el comando y su salida |
| **Ops** (el dueño, o el agente `deploy-ops` con su permiso) | Kuma, Coolify, variables de entorno y Telegram (fases 2 y 8 de tasks.md) | cambiar código de la app |

### Ciclo de cada tarea

1. Se toma una `T` cuyos prerrequisitos ya están hechos.
2. Prueba primero, código después, y
   `pnpm typecheck && pnpm lint && pnpm test`.
3. Un commit con el mensaje de la tarea y solo sus archivos. Sin ramas por
   tarea, sin PR, sin `push`.
4. La `Q` de la fase corre sus comandos. Si algo sale distinto de lo
   esperado, la `T` vuelve a quien la hizo.

**Datos.** Solo ficticios. El contacto de la prueba es `5210000007100`.

### Definición de hecho de la feature

Además de cada tarea:

- `pnpm typecheck && pnpm lint && pnpm build && pnpm test` en verde, con 271
  archivos de prueba.
- `scripts/e2e-vitales.mjs` en verde dos veces seguidas sobre la misma base,
  y `scripts/e2e-vitales-apagado.mjs` en sus dos modos.
- Los guiones `e2e-selftest` (`pnpm test:e2e`) y `e2e-revisar-meta` dan lo
  mismo que en la línea base de Q01.
- La fase 8 en Staging y en Oral 10, con evidencia.
- Una semana de Oral 10 sin falsas alarmas (SC-004), registrada en
  `seguimiento-oral-10.md` de esta carpeta.

## Riesgos y cómo se cubren

| Riesgo | Cubierto por |
|---|---|
| La prueba molesta a Nea: crea historia o una cita | conversación nueva cada vez, con olvido de la anterior (R10); `is_test` en la agenda y en el banco de imágenes. El guion lo comprueba (`A10.1` a `A10.4`) |
| Nea no contesta a la prueba por su lista de permitidos | Supuesto de la spec. Se ve en vivo, en O07 (o en O06 si Staging tiene WhatsApp) |
| A las 23:00 Nea traspasa en vez de contestar | un traspaso que no es por `error` cuenta como éxito (R10) |
| Un cerebro caído sale en verde porque «hubo traspaso» | el despacho caducado y el traspaso por `error` se miran antes (R10). Prueba unitaria con nombre |
| Romper el proxy de IA al anotar llamadas | `registrarLlamadaIa` no lanza nunca. Prueba unitaria de las tres ramas y regresión con `e2e-selftest` |
| Rojos falsos por silencios deliberados | Clientes esperando se mide por la entrega y por la respuesta humana, no por la del agente (R8). El guion lo prueba (`A5.3`, `A7.1`, `A7.2`) |
| Un recordatorio automático apaga la alarma | los envíos `automatico` no cuentan como respuesta (R8). El guion lo prueba (`A6.4`) |
| La variable no llega al contenedor | los dos `docker-compose` la pasan, con prueba unitaria (T01) |
| Un marcador `REEMPLAZA_…` en `.env` enciende el módulo con una llave adivinable | las `VITALES_*` solo van comentadas en `.env` y `.env.example` (T01) |
| Los guiones no pueden escribir como operador (072: solo quien tiene el hilo) | toman el hilo antes de escribir (`asumir`, T16) |
| Un guion que depende del reloj: con un 500 el despacho caduca alrededor del límite de la prueba | los guiones rechazan con 422, que no se reintenta (R17) |
| Un hilo traspasado por error que se cierra con «Finalizar» sin escribir sigue sonando hasta 24 h | es lo que decidió el dueño el 28 de diciembre (R17): nadie contestó. Se apaga con un mensaje de una persona, una plantilla a mano o devolviendo el hilo a la IA |
| Kuma avisa en cada despliegue | 1 o 2 reintentos en cada monitor (docs/chequeo-vital.md) |
| El chequeo se cuelga | 90 s por prueba, tiempo límite en toda llamada a Meta (072), 280 s en el script, y el candado se suelta en `finally` |
| Kuma y la tarjeta de Ajustes dicen cosas distintas sobre Meta | las dos leen el mismo veredicto de la 074 (R9) |
| Llave filtrada | solo da lectura de estados, sin datos. Se rota cambiando la variable en Coolify y en Kuma |

## Seguimiento de complejidad

Sin violaciones de la constitución que justificar. La duplicación del sondeo
del Laboratorio está anotada en R14.

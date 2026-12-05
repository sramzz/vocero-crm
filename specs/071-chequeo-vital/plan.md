# Plan 071 — Chequeo vital

**Branch**: `071-chequeo-vital` | **Date**: 2026-12-04 | **Spec**: [spec.md](spec.md)

**Artefactos**: [research.md](research.md) (decisiones R1–R14) ·
[data-model.md](data-model.md) · [contracts/vitales.md](contracts/vitales.md) ·
[quickstart.md](quickstart.md) · [tasks.md](tasks.md)

**Equipo previsto**: devs junior, y verificadores y QA junior. Este plan dice
qué archivo toca cada pieza, qué función existente reutiliza y cómo se prueba.
Quien implementa no debería tener que adivinar. Si algo no está aquí, se
pregunta antes de inventarlo (Principio VII).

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
| **Framework** | Next.js 15 App Router: rutas en `src/app/api/vitales/` |
| **Base** | PostgreSQL + Drizzle, solo lectura salvo la conversación de prueba. Toda consulta con `scoped()` |
| **Pruebas** | Vitest (`tests/unit/**/*.test.ts`) para reglas, rutas y script. Arnés E2E `scripts/e2e-vitales.mjs` con wa-mock, ai-mock y el cerebro falso (`scripts/lib/cerebro-falso.mjs`) |
| **Plataforma** | Contenedor `app` de Coolify (un proceso por instancia). Tarea programada de Coolify como en 067 |
| **Rendimiento** | Una señal debe responder en menos de 1 s con la base sana. El `/health` del cerebro ya tiene caché de 15 s (`getBrainHealth`) |
| **Límites** | El chequeo completo tarda 4 minutos como máximo. El script corta a los 6 |
| **Escala** | Tres instancias hoy: Oral 10, Tejas Trading y Staging. Una organización por instancia (R4) |

No quedan puntos por aclarar: todo lo abierto se resolvió en
[research.md](research.md).

## Constitution Check

*Puerta antes de la fase 0; revisada de nuevo tras el diseño.*

| Principio | Cómo se cumple | ✓ |
|---|---|---|
| I · Seguridad | `VITALES_TOKEN` se compara en tiempo constante y nunca va a logs ni respuestas. El script nunca imprime la URL del *Push*, solo su host. Las señales no llevan datos de clientes. Del token de WhatsApp solo se dice si es válido | ✓ |
| II · Soberanía | Kuma es un conector opcional: el núcleo no lo llama. Lo llama el script, solo con `VITALES_PUSH_URL`. Sin él, la salida impresa es el camino sin dependencia. Sin colas ni procesos permanentes nuevos. Las credenciales de Telegram viven en Kuma | ✓ |
| III · Multi-tenancy | Las señales leen la organización de la instancia, siempre con `scoped()` (R4) | ✓ |
| IV · Idempotencia | Leer una señal no escribe nada. El chequeo deja como mucho una conversación de prueba viva y tiene un candado de un chequeo a la vez | ✓ |
| V · Hecho | Unitarias de cada regla, ruta y script. Arnés E2E con verde, falla y recuperación. Los cuatro gates | ✓ |
| VI · Specs | Ciclo completo: spec, plan, contrato y tareas antes del código | ✓ |
| VII · Trazabilidad | Las decisiones de la spec (D1 a D10) y de research (R1 a R14), con la deuda conocida en R14 | ✓ |
| VIII · Foco | Que ninguna conversación de WhatsApp quede sin atender sin que alguien lo sepa | ✓ |
| IX · En vivo | Staging antes de Oral 10 (fase 7 de tasks.md), y una semana mirando falsas alarmas (SC-004) | ✓ |
| Sandbox | La conversación de prueba es `is_test`: el sender lanza y la agenda no llega a conectores. El arnés comprueba cero envíos en el outbox del wa-mock | ✓ |
| Módulos opcionales | La llave es la bandera: sin `VITALES_TOKEN`, 404 (R3) | ✓ |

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
│           ├─ whatsapp.ts ──Graph──▶ Meta              │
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
├── research.md              # decisiones R1–R14
├── data-model.md            # sin migración; qué se lee y escribe
├── quickstart.md            # probar en local y en Staging
├── contracts/vitales.md     # el contrato con Kuma
├── checklists/requirements.md
└── tasks.md                 # tareas para devs, QA y operación
```

### Código: archivos nuevos

```text
src/server/vitales/
├── umbrales.ts        # constantes + atajos E2E solo con mocks (R12)
├── tipos.ts           # ResultadoSenal, Comprobacion, ResultadoChequeo
├── flag.ts            # vitalesEnabled(), requireVitalesToken(req) (R3)
├── organizacion.ts   # organizacionVigilada(): la de la instancia, si tiene WhatsApp (R4)
├── entrada.ts         # reglaEntrada (pura) + evaluarEntrada (R5)
├── registro-ia.ts     # anillo en memoria de llamadas a la IA (R7)
├── agente.ts          # reglaAgente (pura) + evaluarAgente (R6)
├── esperando.ts       # reglaEsperando (pura) + evaluarEsperando (R8)
├── whatsapp.ts        # comprobarWhatsApp(org) (R9)
├── trafico.ts         # comprobarTrafico(org) (spec: tabla «Qué revisa»)
├── sonda.ts           # probarCerebro(org): la conversación de prueba (R10)
└── chequeo.ts         # ejecutarChequeo(): orquesta, candado, resumen (R11)

src/app/api/vitales/
├── [senal]/route.ts   # GET de las tres señales
└── chequeo/route.ts   # POST del chequeo programado

scripts/vitales/
├── lib.mjs            # puro: armarUrlPush, lineas, codigoDeSalida (R13)
└── ejecutar.mjs       # lo que corre Coolify

scripts/e2e-vitales.mjs        # arnés E2E
tests/e2e/us-vitales.md        # el guion en palabras
tests/unit/vitales-*.test.ts   # una prueba por módulo
docs/chequeo-vital.md          # guía de operación: Kuma, Coolify, Telegram
```

### Código: archivos que cambian

| Archivo | Cambio | Riesgo |
|---|---|---|
| `src/lib/env.ts` | tres variables opcionales `VITALES_*` en el esquema, documentadas | bajo |
| `.env.example` | las mismas variables, con su guía en comentarios | bajo |
| `src/server/health.ts` | `features.vitales` (aditivo) | bajo: `tests/unit/health.test.ts` lo cubre |
| `src/server/bot/llm-proxy.ts` | una línea por rama: `registrarLlamadaIa(...)` | medio: es el camino con el que piensa Nea. Prueba obligatoria |
| `src/server/whatsapp/connect.ts` | nueva `leerWebhookDelNumero()` de solo lectura, sin tocar las existentes | medio |
| `Dockerfile` | `COPY --chown=vocero:vocero scripts/vitales/ ./vitales/`, junto a la de `copias` (línea 85) | bajo |
| `package.json` | `"test:e2e:vitales": "node --env-file=.env scripts/e2e-vitales.mjs"` | bajo |
| `docs/coolify-self-hosting.md` | un enlace a `docs/chequeo-vital.md` | bajo |
| `specs/README.md`, `CHANGELOG.md` | la fila de la 071 y su entrada | bajo |

**No se toca**: `src/server/lab/runner.ts`, `src/server/inbox/eliminar.ts`, el
sender ni el worker de despacho. Si una tarea parece exigirlo, se pregunta
antes.

## Qué reutiliza cada módulo

| Módulo nuevo | Reutiliza (no reescribir) |
|---|---|
| `flag.ts` | patrón de `src/server/bot/auth.ts` (`timingSafeEqual`, `checkRateLimit`, `clientIp`, `apiError`) y de `src/server/agenda/flag.ts` |
| `organizacion.ts` | `resolveInstanceOrg` (`src/server/bot/auth.ts`) + `getCredentialsByOrg` (`src/server/whatsapp/credentials.ts`) |
| `entrada.ts` | `schema.webhookEvent` |
| `agente.ts` | `despachoActivo`, `urlSaludCerebro` (`src/server/brains/config.ts`), `getBrainHealth` (`src/server/bot/status.ts`), `schema.agentProfile`, `schema.dispatch` |
| `esperando.ts` | `schema.conversation`, `schema.message`, `schema.dispatch` |
| `whatsapp.ts` | `testConnection` y la nueva `leerWebhookDelNumero` (`connect.ts`), `webhookUrl` (`src/server/whatsapp/webhook-url.ts`), `graphRequest` (`src/lib/meta/client.ts`) |
| `sonda.ts` | `encolarDespacho` (`src/server/dispatch/outbox.ts`), `iniciarWorker` y `programarTanda` (`src/server/dispatch/worker.ts`), `construirEventoOlvido` (`src/server/brains/contract.ts`), `avisarOlvido` (`src/server/brains/deliver.ts`), `newId` (`src/lib/db/ids.ts`). El sondeo se copia de `turnoPorDespacho` en `runner.ts`, con otra regla de éxito (R10) |
| `chequeo.ts` | todo lo anterior |

## Cómo trabaja el equipo

### Roles

| Rol | Hace | No hace |
|---|---|---|
| **Dev junior** | implementa una tarea `T` con sus pruebas unitarias, corre el camino feliz y el infeliz en local, y abre un PR pequeño | marcar su propia tarea como verificada |
| **QA o verificador junior** | reproduce la tarea `Q` pareada desde una sesión limpia, con los pasos escritos, y deja evidencia en el PR | arreglar el código: devuelve la tarea con lo observado |
| **Ops** (dueño o agente `deploy-ops`) | Kuma, Coolify y variables de entorno (fases 2 y 7 de tasks.md) | cambiar código de la app |

### Ciclo de cada tarea

1. El dev toma una `T` cuyos prerrequisitos ya están verificados.
2. Implementa, escribe la prueba unitaria y corre
   `pnpm typecheck && pnpm lint && pnpm test`.
3. Abre un PR hacia `071-chequeo-vital` con:
   - la tarea;
   - qué cambió;
   - cómo lo probó;
   - la salida de la prueba.
4. El QA toma la `Q` pareada y la sigue al pie de la letra en su propia
   máquina o sesión. Deja en el PR la evidencia: la salida de `curl` con el
   código HTTP, capturas de Kuma o el log del script.
5. Con la `Q` verde, se hace el merge y se marcan las dos casillas en
   `tasks.md`.

**Tamaño.** Cada tarea cabe en un bloque de 2 a 4 horas. Si crece, se parte
en dos antes de seguir.

**Datos.** Solo ficticios. Los teléfonos de prueba empiezan con `521000`.

### Definición de hecho de la feature

Además de cada tarea:

- `pnpm typecheck && pnpm lint && pnpm build && pnpm test` en verde.
- `pnpm test:e2e:vitales` en verde contra la app local con mocks.
- La fase 7 en Staging, con evidencia.
- Una semana de Oral 10 sin falsas alarmas (SC-004), registrada en
  `seguimiento-oral-10.md` de esta carpeta.

## Riesgos y cómo se cubren

| Riesgo | Cubierto por |
|---|---|
| La prueba molesta a Nea: crea historia o una cita | conversación nueva cada vez, con olvido de la anterior (R10); `is_test` en la agenda. El QA lo verifica en Q08 |
| Nea no contesta a la prueba por su lista de permitidos | Supuesto de la spec. Q13 lo comprueba en Staging antes de Oral 10 |
| A las 23:00 Nea traspasa en vez de contestar | el traspaso cuenta como éxito (R10) |
| Romper el proxy de IA al anotar llamadas | la anotación no lanza nunca: va envuelta en `try`. Prueba unitaria de las cuatro ramas (T06) |
| Rojos falsos por silencios deliberados | Clientes esperando se mide por la entrega y por la respuesta humana, no por la del agente (R8). Q05 lo prueba |
| Kuma avisa en cada despliegue | 1 o 2 reintentos en cada monitor (docs/chequeo-vital.md) |
| El chequeo se cuelga | timeout de 90 s por prueba, 6 min en el script, y el candado se suelta en `finally` |
| Llave filtrada | solo da lectura de estados, sin datos. Se rota cambiando la variable en Coolify y en Kuma |

## Seguimiento de complejidad

Sin violaciones de la constitución que justificar. La duplicación del sondeo
del Laboratorio está anotada en R14.

# Tareas 071 — Chequeo vital

[Spec](spec.md) · [Plan](plan.md) · [Investigación](research.md) ·
[Contrato](contracts/vitales.md) · [Modelo](data-model.md) ·
[Entorno y datos](quickstart.md)

> **Estado (27 de diciembre de 2026): sin construir.** Solo existen estos
> documentos: no hay código de la 071 (`src/server/vitales/` no existe) y la
> rama `071-chequeo-vital` todavía no existe (Q01 la crea). Todas las
> casillas siguen abiertas.
>
> **Revisadas contra el código de `590bc39`** (`codex/coolify-deploy` y
> `main`, con la 070, la 072 Tramo A y las 073 a 076 dentro). El diseño de
> producto no cambió. Cambió lo que el código nuevo obliga a cambiar
> ([research.md R15](research.md#r15--qué-cambió-al-revisar-contra-el-código-del-26-de-diciembre)
> y [R17](research.md#r17--segunda-pasada-contra-el-código-27-de-diciembre))
> y cómo se verifica: estas tareas las construyen y verifican agentes, sin
> una persona en el bucle. Ninguna `Q` pide mirar la pantalla ni hacer
> capturas: cada criterio tiene una prueba unitaria con nombre o una
> comprobación de guion E2E con etiqueta, y cada `Q` es una lista de comandos
> con su salida esperada. Lo que solo puede hacer el dueño está en las tareas
> `O` y en
> [Lo que no cubre ninguna prueba automática](#lo-que-no-cubre-ninguna-prueba-automática).
>
> Son **19 `T`, 6 `Q` y 10 `O`**. La numeración cambió respecto del 5 de
> diciembre: ver [Renumeración](#renumeración).

## Cómo leer esta lista

- **T·· = desarrollo. Q·· = verificación. O·· = operación** (Coolify, Kuma y
  Telegram: el dueño, o el agente `deploy-ops` con su permiso).
- Cada `T` está cubierta por una `Q`. Quien hace una `T` no marca su `Q`.
- **«Necesita»**: lo que debe estar hecho antes de empezar. No hay ciclos.
- **[P]**: se puede hacer a la vez que las demás [P] de su fase. Dos tareas
  [P] nunca tocan el mismo archivo. Hechas una tras otra también funcionan.
- **Entre corchetes**, los criterios de la spec que la tarea sirve (`AC4`,
  `SC-002`…). Están en la [trazabilidad](#trazabilidad).
- **Dónde se trabaja**: en la rama `071-chequeo-vital`, que Q01 crea desde
  `codex/coolify-deploy`. Sin ramas por tarea, sin PR, **sin `push`**.
- **Tamaño**: una `T` es un commit de unos 3 o 4 archivos. Si crece, se parte
  antes de seguir y se anota aquí.
- **Ritual de cada `T`**:
  1. Escribe primero la prueba y córrela: debe fallar. Los casos marcados
     «no regresión» ya pasan antes del código.
  2. Escribe el código hasta que la prueba pase.
  3. `pnpm typecheck && pnpm lint && pnpm test` en verde.
  4. **Un commit** con el mensaje de la tarea, en español, con la línea de
     atribución de tu sesión al final. Solo los archivos que la tarea nombra
     (`git add <archivos>`, nunca `git add -A` ni `git add .`).
  5. Si la tarea no se pudo cerrar, no hagas commit: deja escrito qué falló.
- **Ritual de cada `Q`**: corre los comandos en orden. Cada uno dice qué debe
  salir. Si algo sale distinto, la `Q` está en rojo: anota el comando y su
  salida, y la `T` vuelve a quien la hizo.
- **Un archivo de pruebas suelto**: `pnpm test tests/unit/<archivo>.test.ts`,
  **sin `--`** (con `--`, pnpm corre la suite entera).
- **`pnpm build` y `next dev` comparten `.next/`.** Corre `pnpm build` con la
  app parada.

### Reglas para todas las tareas

1. **No inventes firmas.** Nombres, tipos, textos y códigos están en la
   tarea, en el [contrato](contracts/vitales.md), en el
   [modelo](data-model.md) o en la [investigación](research.md). Si algo no
   está, se pregunta antes de inventarlo (Principio VII).
2. **Anclas, no números de línea.** El código se señala por el nombre de la
   función o por una línea citada. Búscalo con `grep -n`.
3. **Toda consulta pasa por `scoped()`** (`src/lib/db/tenant.ts`) con la
   organización de `organizacionVigilada()`. Escribe `.where(scoped(` en una
   sola línea: Q03 y Q04 lo cuentan con `grep`. Vale también para las
   consultas que se copian de `runner.ts` (reescríbelas así al copiarlas) y
   para la subconsulta del `notExists` de T08.
4. **Las pruebas unitarias no usan Postgres.** Simulan módulos con `vi.mock`
   por su alias (`vi.mock("@/server/vitales/agente")`, no `"./agente"`). Por
   eso cada regla es una **función pura** con su prueba, y la consulta SQL
   que la alimenta la prueba el guion E2E. Cada caso nuevo se escribe
   `it("071 …", …)` con el nombre **exacto** que da la tarea: las `Q` buscan
   esos nombres.
5. **El motivo nunca lleva datos.** Ni nombres, ni teléfonos, ni texto de
   mensajes, ni URLs completas, ni llaves. De una URL solo se dice el host.
6. **Nada de la 071 escribe en Meta.** Solo lecturas (`GET`).
7. **No se tocan** `src/server/lab/runner.ts`, `src/server/inbox/eliminar.ts`,
   `src/server/whatsapp/connect.ts`, `src/server/whatsapp/revisar-meta.ts`,
   `src/lib/revisar-meta.ts`, el sender ni el worker de despacho. Si una
   tarea parece exigirlo, se pregunta antes.
8. **No se aflojan pruebas.** Solo cambian las pruebas existentes que la
   tarea nombra, y la tarea dice por qué.
9. **Secretos**: nunca imprimas valores de `.env` ni de `.env.e2e-071*`. Los
   archivos `.env*`, `scratch/` y `.dev-media/` están en `.gitignore`: nunca
   los añadas a un commit. Si enseñas un trozo del registro de `next dev`,
   tapa la ruta `/api/webhooks/wa/<token>`.
10. **Las fechas de la base van en UTC, sin zona.** Si un guion escribe una
    fecha por SQL, usa `(now() at time zone 'utc')`, no `now()`.
11. **Una fecha dentro de una consulta de la app**: compárala con `lte` o
    `gte` de Drizzle y un `Date`. Dentro de una plantilla `sql`, escribe
    `${fecha.toISOString()}::timestamp`: un `Date` suelto ahí lanza al
    ejecutar, y ninguna prueba unitaria lo ve (no usan Postgres).

## Entorno de pruebas

Comprobado el 27 de diciembre de 2026 en esta máquina, corriendo de verdad
los pasos 3 a 6 y 8 a 10 de Q01. Lo monta **Q01**.

| Qué | Valor |
|---|---|
| Postgres | el de Homebrew en `127.0.0.1:5432` (datos en `tmp/vocero-postgres` del checkout principal) |
| Rol propio | `vocero_e2e_071`, con `CREATEDB` y clave nueva (nunca la de `.env`) |
| Base | `vocero_071_e2e` |
| Archivos de entorno | `.env.e2e-071` (27 variables, secretos generados al crearlo), `.env.e2e-071-sin-llave` y `.env.e2e-071-sin-cerebro` (el mismo sin una variable). Ignorados por git |
| App | `http://localhost:3280`, con los mocks de Meta y de la IA |
| Cerebro falso | `127.0.0.1:3281`, lo levanta cada guion (`scripts/lib/cerebro-falso.mjs`) |
| Kuma falso | lo levanta el guion en un puerto libre que elige el sistema |

- **Puerto propio: la 071 usa el `3280` y el `3281`**, para no chocar con el
  `3260` de otras features ni con el `3270` de la 076. Antes de arrancar,
  comprueba que está libre. Si no lo está, no mates nada: espera o avisa.
- Los guiones se corren con `node --env-file=.env.e2e-071 scripts/<guion>.mjs`
  (los `pnpm test:e2e:*` usan `.env`).
- Línea base de las pruebas unitarias en `590bc39`: **256 archivos y 4 098
  pruebas**, en verde. La 071 añade 15 archivos: al final, 271.
- Línea base de las regresiones en `590bc39` (27 de diciembre, cada guion
  sobre una base nueva): `e2e-selftest` termina en
  `===== 298/298 checks OK, 0 fallos =====` (unos 3 minutos) y
  `e2e-revisar-meta` en `TODO VERDE — 34/34 comprobaciones`.
- **El equipo tiene que seguir despierto** durante los guiones. Un portátil
  con batería se duerme con la tapa cerrada aunque uses `caffeinate`, y el
  guion se queda a medias sin fallar. Enchúfalo.

Qué fases necesitan la app y la base:

| Fase | App y base | Por qué |
|---|---|---|
| 0 (Q01) | sí | entorno y línea base |
| 1 a 5 (T01–T15, Q02–Q04) | **no** | pruebas unitarias y `pnpm build` |
| 6 (T16–T18, Q05) | sí | los guiones E2E |
| 7 (Q06) | sí | todo junto, dos veces, y las regresiones |
| 2 y 8 (O01–O10) | Kuma, Staging y Oral 10 | del dueño |

## Orden y paralelismo

```
Fase 0:  Q01                      O01 (independiente: se puede hacer ya)
Fase 1:  T01 ─┬─ T02 ─┬─ T05 ──▶ Q02
              ├─ T03 ─┤
              └─ T04 ─┘
Fase 2 (US1, sin código):  O01 ─▶ O02 ─▶ O03 ─▶ O04
Fase 3 (US2):  T06 ─▶ T07 ─┬─▶ Q03
               T08 ────────┘
Fase 4 (US3):  T09, T10 ───────┐
               T11 ─▶ T12 ─────┴─▶ T13 ─▶ Q04
               T14 (solo necesita T02) ─▶ Q04
Fase 5 (US4):  T15 ─────────────────────▶ Q04
Fase 6:        T16 ─▶ T17 ─▶ T18 ─▶ Q05
Fase 7:        T19 ─▶ Q06
Fase 8:        O05 ─▶ O06 ─▶ O07 ─▶ O08 ─▶ O09 ─▶ O10
```

US1 no depende de nada del código. US2 y US4 solo dependen de la fase 1.
US3 depende de US2 solo en T13: el orquestador lee sus señales. T14 no
depende de ninguna otra tarea de su fase.

### Historias

| ID | Prioridad | Historia | Cubre |
|---|---|---|---|
| US1 | P1 | Si Vocero se cae o no es alcanzable, me entero en minutos, aunque se caiga el servidor de las apps | D2, D8; SC-001, SC-005 |
| US2 | P1 | Si el agente deja de contestar, me entero, y sé si hay clientes esperando a una persona | D5, D10; AC4–AC7; SC-002, SC-004 |
| US3 | P1 | Cuatro veces al día se prueba lo caro: el cerebro contesta, Meta entrega y hubo tráfico | D1, D3, D6; AC8–AC14; SC-003, SC-006, SC-007 |
| US4 | P2 | Si los mensajes que entran se atascan al procesarse, me entero | AC3 |

## Renumeración

| Antes (5 dic) | Ahora | Qué pasó |
|---|---|---|
| T01–T08 | T01–T08 | iguales. T01 suma los dos `docker-compose` |
| T09 (`leerWebhookDelNumero` en `connect.ts`) | — | **retirada**: la lectura ya existe desde la 074 (`revisarConexionMeta`) |
| T10 (WhatsApp) | T09 | se apoya en la 074 |
| T11 (tráfico) | T10 | igual |
| T12, T13 (prueba con el cerebro) | T11, T12 | el traspaso por `error` ahora es una falla |
| T14 (orquestador) | T13 | igual |
| T15 (script y Docker) | T14 | el script corta a los 280 s |
| T16 (Entrada) | T15 | igual |
| T17 (arnés E2E) | T16, T17, T18 | partido en tres y con todo lo que antes hacía una persona |
| T18 (documentación) | T19 | suma los mapas del código |
| Q01–Q02 | Q01–Q02 | comandos con salida esperada |
| Q04–Q11 (casos a mano con el cerebro en una consola) | Q03, Q04, Q05 | los casos pasaron a los guiones |
| Q12 | Q06 | igual, sin la revisión a ojo |
| Q03 (Telegram en vivo) | O04 | es del dueño |
| O04, Q13 (Staging) | O06 | Staging solo ensaya la tubería |
| O05, Q14, Q15, O06 | O05, O07–O10 | Oral 10 y Tejas |

## Trazabilidad

Cada criterio de la [spec](spec.md) y dónde se comprueba. Los nombres de
prueba son exactos. Las etiquetas (`A4.1`…) son las de las comprobaciones de
los guiones.

| Criterio | Prueba unitaria | Guion |
|---|---|---|
| AC1 apagado por omisión | `071 sin VITALES_TOKEN la ruta responde 404`, `071 features.vitales es false sin la llave` | `e2e-vitales-apagado sin-llave`: `A1.1`–`A1.4` |
| AC2 protegido | `071 sin cabecera responde 401`, `071 una llave equivocada responde 401`, `071 31 fallos desde la misma IP responden 429` | `A2.1`–`A2.5` |
| AC3 Entrada | `071 entrada en rojo con un agotado reciente`, `071 entrada en rojo con un pendiente viejo` | `A3.1`–`A3.4` |
| AC4 Agente | `071 agente en rojo con el interruptor apagado`, `071 agente en rojo si el cerebro no responde`, `071 agente en rojo si el cerebro rechaza los despachos`, `071 agente en rojo si la IA falla tres veces sin un éxito` | `A4.1`–`A4.5` |
| AC5 despacho atascado y silencio deliberado | `071 esperando en rojo con un despacho atascado` | `A5.1`–`A5.3` |
| AC6 el agente se rindió | `071 esperando en rojo si nadie contestó tras el traspaso por error` | `A6.1`–`A6.6` |
| AC7 lo que nunca cuenta | — (lo deciden las consultas) | `A7.1`–`A7.4` |
| AC8 ejecución en verde | `071 el resumen de un chequeo sano dice todo bien`, `071 el script sale con 0 cuando todo pasa` | `A8.1`, `S1` |
| AC9 ejecución con fallo | `071 el resumen nombra cada falla`, `071 el script sale con 1 si algo falla` | `A9.1`–`A9.3`, `S2` |
| AC10 sandbox | — | `A10.1`–`A10.4` |
| AC11 sin Kuma | `071 sin VITALES_PUSH_URL no se envía nada`, `071 un Kuma que no contesta da salida 1` | `S3`, `S6` |
| AC12 concurrencia | `071 dos chequeos a la vez: el segundo lanza ChequeoEnCursoError`, `071 tras un error el candado queda libre` | `A12.1`–`A12.3`, `S7` |
| AC13 proveedor con hipo | `071 whatsapp reintenta una vez si Meta no responde`, `071 la prueba se repite una vez si falla` | `A13.1` |
| AC14 sin cerebro | `071 agente no aplica sin despacho`, `071 esperando no aplica sin despacho`, `071 la prueba no aplica sin despacho` | `e2e-vitales-apagado sin-cerebro`: `A14.1`–`A14.3` |
| SC-006 ningún WhatsApp ni cita real | — | `A10.1` |
| SC-001, SC-002, SC-003, SC-005, SC-007 | — | en vivo: O04, O06, O07 y O08 |
| SC-004 una semana sin falsas alarmas | — | en vivo: O09 |

## Lo que no cubre ninguna prueba automática

Lo revisa el dueño en las tareas `O`, o queda anotado como riesgo:

1. **Kuma y Telegram de verdad.** Que el aviso llegue al teléfono, cuánto
   tarda y que Kuma ya no comparta servidor con las apps (O02 a O04).
2. **Nea de verdad.** Que Nea conteste a la prueba y que su lista de
   permitidos (`ALLOWED_WA_IDS`) no la descarte. Solo se ve en vivo (O06 si
   Staging tiene WhatsApp; si no, O07).
3. **Meta de verdad.** El wa-mock contesta lo que el CRM espera. Que el
   veredicto de la 074 sea el correcto para el número real de Oral 10 se
   comprueba en O07, antes de crear los monitores.
4. **Un token de WhatsApp inválido.** No se puede guardar uno en la app
   (Ajustes → WhatsApp lo rechaza con 422), así que solo lo cubre la prueba
   unitaria de T09. En el guion, la rama vecina es «WhatsApp pide
   reconectar».
5. **El traspaso por error que pide el propio cerebro** (Nea recibe el
   mensaje y no puede pensar). El cerebro falso no lo hace: solo la prueba
   unitaria de T12.
6. **El cron de Coolify**: que la tarea corra a las 07, 13, 17 y 23 h de
   Bogotá (O08).
7. **Falsas alarmas con tráfico real** (SC-004): una semana de Oral 10 (O09).
8. **Resultados**: que la conversación de prueba no cuente ahí depende de la
   exclusión de `is_test` que ya existe (`src/server/analytics/shared.ts`) y
   tiene sus pruebas. La 071 no la toca ni la vuelve a probar.
9. **Un hilo traspasado por error que se cierra con «Finalizar» sin
   escribirle al cliente** sigue contando en «Clientes esperando» hasta 24 h
   después de su último mensaje. Es lo que el dueño decidió el 28 de
   diciembre: nadie le contestó, así que no es una falsa alarma
   ([research.md R17](research.md#r17--segunda-pasada-contra-el-código-27-de-diciembre)).
   Ninguna prueba lo cubre aparte; O09 lo anota si pasa.

---

## Fase 0 · Entorno

- [ ] **Q01** · Entorno de verificación y línea base. *Necesita: —*

  Antes de empezar: estos documentos ya están en `codex/coolify-deploy`
  (Q01 parte de un árbol limpio), y el equipo está enchufado (ver
  [Entorno de pruebas](#entorno-de-pruebas)).
  1. Rama. Desde el checkout o worktree donde vas a trabajar:
     ```bash
     git status --short
     git rev-parse --verify --quiet 071-chequeo-vital >/dev/null || git branch 071-chequeo-vital codex/coolify-deploy
     git switch 071-chequeo-vital
     git branch --show-current
     git merge-base --is-ancestor 590bc39 HEAD && echo "con la 076"
     test -f scratch/071-base.txt || { mkdir -p scratch && git rev-parse HEAD > scratch/071-base.txt; }
     ```
     → `git status --short` vacío antes de empezar, `071-chequeo-vital` y
     `con la 076`. Si Git dice que la rama está en otro worktree, trabaja en
     ese worktree. En una segunda vuelta de Q01, `scratch/071-base.txt` ya
     existe y no se toca.
  2. `pnpm install --frozen-lockfile` → salida 0.
  3. ```bash
     RAIZ=$(git worktree list --porcelain | awk '/^worktree /{print $2; exit}')
     test -f "$RAIZ/.env" && echo "hay .env"
     pg_isready -h 127.0.0.1 -p 5432
     ```
     → `hay .env` y `127.0.0.1:5432 - accepting connections`. `RAIZ` es el
     checkout principal. Si Postgres no responde:
     `pg_ctl -D "$RAIZ/tmp/vocero-postgres" -l "$RAIZ/tmp/vocero-postgres.log" start`.
  4. **Si `.env.e2e-071` ya existe en esta carpeta** (una vuelta anterior de
     Q01), no lo borres ni lo regeneres: salta este paso y, en el 5, su
     primera línea. Si no existe, crea `scratch/preparar-e2e-071.mjs`
     copiando el de la 076 (`specs/076-banco-de-imagenes/tasks.md`, Q01,
     paso 4) con estos cambios y ninguno más:
     - `ARCHIVO = ".env.e2e-071"`, `ROL = "vocero_e2e_071"`,
       `BASE = "vocero_071_e2e"`, `PUERTO_APP = 3280`.
     - `MEDIA_DIR: "./.dev-media/e2e-071"`.
     - `BRAIN_DISPATCH_URL: "http://127.0.0.1:3281/vocero/dispatch"`.
     - Cuatro variables más, al final del objeto:
       ```js
       VITALES_TOKEN: randomBytes(24).toString("hex"),
       VITALES_E2E_ESPERA_MS: "5000",
       VITALES_E2E_SONDA_MS: "8000",
       WEBHOOK_RETRY_FAST: "1",
       ```
     No pongas `VITALES_PUSH_URL`: el guion se la pasa al script cuando la
     necesita.
  5. ```bash
     node --env-file="$RAIZ/.env" scratch/preparar-e2e-071.mjs
     grep -v '^VITALES_TOKEN=' .env.e2e-071 > .env.e2e-071-sin-llave && chmod 600 .env.e2e-071-sin-llave
     grep -v '^BRAIN_DISPATCH_URL=' .env.e2e-071 > .env.e2e-071-sin-cerebro && chmod 600 .env.e2e-071-sin-cerebro
     grep -c '^VITALES_TOKEN=' .env.e2e-071 .env.e2e-071-sin-llave .env.e2e-071-sin-cerebro
     grep -c '^VITALES_E2E_ESPERA_MS=5000$' .env.e2e-071
     for f in .env.e2e-071 .env.e2e-071-sin-llave .env.e2e-071-sin-cerebro scratch/preparar-e2e-071.mjs .dev-media/e2e-071/x; do git check-ignore -q "$f" || echo "no ignorado: $f"; done
     test ! -f .env || grep -c '^\(VITALES_[A-Z0-9_]*\|BRAIN_DISPATCH_URL\)=' .env
     ```
     → `listo: rol vocero_e2e_071, base vocero_071_e2e, .env.e2e-071 con 27 variables`,
     después `.env.e2e-071:1`, `.env.e2e-071-sin-llave:0` y
     `.env.e2e-071-sin-cerebro:1`, después `1`, el bucle no imprime nada, y
     la última línea da `0` (o nada, si esta carpeta no tiene `.env`).

     Esa última línea importa: `next dev` carga también el `.env` de la
     carpeta para las variables que **no** vengan en `--env-file`. Si ahí
     hubiera un `VITALES_TOKEN` o un `BRAIN_DISPATCH_URL` activos, las
     variantes «sin llave» y «sin cerebro» los recibirían sin que nadie lo
     note. Si no sale `0`, comenta esas líneas en ese `.env` mientras dure
     la 071.
  6. **Base nueva** (se repite en Q05 y Q06; la app debe estar parada):
     ```bash
     E=.env.e2e-071
     node --env-file=$E --input-type=module -e '
     import postgres from "postgres";
     const u = new URL(process.env.DATABASE_URL); const b = u.pathname.slice(1);
     if (!/^vocero_071_/.test(b)) throw new Error("solo bases vocero_071_*");
     u.pathname = "/postgres";
     const sql = postgres(u.toString(), { max: 1, onnotice: () => {} });
     await sql.unsafe(`DROP DATABASE IF EXISTS ${b}`); await sql.unsafe(`CREATE DATABASE ${b}`); await sql.end();
     console.log("base nueva", b);' \
     && node --env-file=$E node_modules/drizzle-kit/bin.cjs migrate 2>&1 | grep -o "migrations applied successfully"
     ```
     → `base nueva vocero_071_e2e` y `migrations applied successfully`.
  7. `pnpm typecheck && pnpm lint && pnpm test` → salida 0; el resumen de
     vitest dice `256 passed` en archivos y `4098 passed` en pruebas. Con la
     app parada, `pnpm build` → salida 0. Si los números no son esos, la
     rama base cambió: anota los nuevos aquí y sigue.
  8. **Arrancar la app** (se repite en cada `Q` con app; `E` es el archivo
     de entorno que pida la tarea):
     ```bash
     E=.env.e2e-071
     test "$(lsof -tiTCP:3280 -sTCP:LISTEN | wc -l | tr -d ' ')" = 0 && echo "3280 libre"
     node --env-file=$E node_modules/next/dist/bin/next dev -p 3280 > scratch/app-071.log 2>&1 &
     for i in $(seq 1 90); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 http://localhost:3280/api/health); [ "$c" = "200" ] && break; sleep 2; done; echo "health=$c"
     ```
     → `3280 libre` y `health=200`. **Si no dice `3280 libre`, no sigas ni
     mates nada.** Si tu consola no conserva los procesos lanzados con `&`
     de un comando al siguiente, lanza la línea de `next dev` con la
     ejecución en segundo plano de tu herramienta.
  9. **Parar la app** (al final de cada `Q` con app):
     `lsof -tiTCP:3280 -sTCP:LISTEN | xargs kill; sleep 3; lsof -tiTCP:3280 -sTCP:LISTEN | wc -l`
     → `0`.
  10. Línea base de las regresiones: `e2e-selftest` (es `pnpm test:e2e`: la
      bandeja, el despacho, el proxy de la IA y el trabajo por hilo) y
      `e2e-revisar-meta` (074). **Cada uno sobre una base nueva**: primero
      con `g=selftest` y después con `g=revisar-meta`, haz el paso 6, el
      paso 8, este bloque y el paso 9.
      ```bash
      g=selftest   # la segunda vez: g=revisar-meta
      export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
      node --env-file=.env.e2e-071 scripts/e2e-$g.mjs > scratch/q01-$g.log 2>&1; echo "$g exit=$?"
      { tail -1 scratch/q01-$g.log; grep "FAIL" scratch/q01-$g.log; } > scratch/071-base-$g.txt; cat scratch/071-base-$g.txt
      ```
      → el 27 de diciembre, en `590bc39`: `selftest exit=0` y
      `===== 298/298 checks OK, 0 fallos =====`; `revisar-meta exit=0` y
      `TODO VERDE — 34/34 comprobaciones`. Ninguna línea `FAIL`.

      Los dos entran con la cuenta `e2e@vocero.test`, la misma de los
      guiones de la 071 (un guion con otra cuenta no podría registrarse: el
      registro se cierra tras la primera organización). Si aquí, todavía
      sin la 071, alguno sale distinto, **no pares**:
      `scratch/071-base-<guion>.txt` guarda lo que salió y Q06 compara
      contra eso. Anótalo también en este archivo. Termina con la app
      parada (paso 9) y una base nueva (paso 6): los guiones de la 071 no
      deben heredar conversaciones de estos dos.
  11. `git status --short` → vacío.

- [ ] **O01** [P] [US1] · Inventario de Kuma y del servidor de Coolify. *Necesita: —*
  1. En Kuma: versión, lista de monitores y notificaciones (Telegram).
  2. **Exporta un respaldo de Kuma** (Ajustes → Copia de seguridad, o copia
     del volumen `uptime-kuma`) y guárdalo fuera del servidor.
  3. En Coolify, confirma dónde corre cada cosa. El 4 de diciembre, Kuma
     (`jllqj2981nfmhqt428rl9aou`) y las tres instancias estaban en
     `sramzz-ubuntu-8gb-nbg1-1`, y el servidor `localhost`
     (`xs8kkgwc800g0o4gkkcwsc4g`) no corría nada. **No se volvió a comprobar
     el 26 de diciembre**: compruébalo ahora.
  4. En el servidor `localhost`: CPU, RAM y disco libres. Kuma pide unos
     256 MB de RAM y algo de disco.
  - **Evidencia**: nota en `specs/071-chequeo-vital/seguimiento-oral-10.md`,
    sección «Inventario», sin secretos.

---

## Fase 1 · Cimientos (bloquea a las historias)

- [ ] **T01** [P] · Variables de entorno. *Necesita: Q01* [AC1]
  - **Archivos**: `src/lib/env.ts`, `.env.example`,
    `docker-compose.coolify.yml`, `docker-compose.yml`,
    `tests/unit/vitales-env.test.ts` (nuevo).
  - **Qué hacer**
    1. En `envSchema` (`src/lib/env.ts`), debajo de la línea
       `BOT_API_KEY: z.string().optional(),`, añade, todas
       `z.string().optional()`: `VITALES_TOKEN`, `VITALES_PUSH_URL`,
       `VITALES_MIN_ENTRANTES_24H`, `VITALES_E2E_ESPERA_MS` y
       `VITALES_E2E_SONDA_MS`. Encima de cada una, un comentario de 1 a 3
       líneas con el texto de la tabla «Variables de entorno nuevas» del
       [contrato](contracts/vitales.md).
    2. En `.env.example`, dentro de «Operación (opcional)», un bloque
       «Chequeo vital (071)» con las tres primeras **comentadas**
       (`# VITALES_TOKEN=`) y su guía. `VITALES_TOKEN` se genera con
       `openssl rand -hex 24`. Las dos `VITALES_E2E_*` no van aquí.
    3. En `docker-compose.coolify.yml`, en `services.app.environment`,
       debajo de la línea `PROFESIONALES: ${PROFESIONALES:-}`:
       ```yaml
       VITALES_TOKEN: ${VITALES_TOKEN:-}
       VITALES_PUSH_URL: ${VITALES_PUSH_URL:-}
       VITALES_MIN_ENTRANTES_24H: ${VITALES_MIN_ENTRANTES_24H:-}
       ```
       **Sin esto, lo que se ponga en Coolify no llega al contenedor.**
    4. Las mismas tres líneas en `docker-compose.yml`, debajo de su línea
       `PROFESIONALES: ${PROFESIONALES:-}`.
    5. **No añadas ninguna `VITALES_*` activa a un `.env`.** La regla general
       de credenciales pide un marcador `REEMPLAZA_…`, pero aquí la llave es
       la bandera: un `VITALES_TOKEN=REEMPLAZA_…` de 16 caracteres o más
       **enciende el módulo con una llave adivinable**. Si quieres dejar
       constancia en tu `.env` local, que sea con las líneas comentadas,
       como en `.env.example`.
  - **Prueba** `tests/unit/vitales-env.test.ts` (lee los archivos con
    `readFileSync`, como `tests/unit/manifests-plataformas.test.ts`):
    - `071 el esquema acepta el entorno sin ninguna variable VITALES`
      («no regresión»)
    - `071 el esquema acepta las cinco variables VITALES`
    - `071 docker-compose.coolify.yml pasa las tres variables al contenedor`
    - `071 docker-compose.yml pasa las tres variables al contenedor`
    - `071 .env.example documenta las tres variables y ninguna E2E`
  - **Hecho cuando**: `tests/unit/doctor.test.ts`, `init-env.test.ts` y
    `manifests-plataformas.test.ts` siguen verdes sin tocarlos.
  - **Commit**: `feat(071): variables de entorno del chequeo vital`

- [ ] **T02** [P] · Umbrales y tipos. *Necesita: Q01*
  - **Archivos**: `src/server/vitales/umbrales.ts`,
    `src/server/vitales/tipos.ts`, `tests/unit/vitales-umbrales.test.ts`.
  - **Qué hacer**
    1. En `tipos.ts`, copia los tipos de
       [data-model.md § Tipos compartidos](data-model.md#tipos-compartidos-srcservervitalestiposts).
    2. En `umbrales.ts`, exporta las constantes de
       [research.md R12](research.md#r12--umbrales-y-pruebas-sin-esperas-reales).
    3. Exporta `umbrales(env = process.env)`, que devuelve
       `{ esperaHumanaMs, despachoAtascadoMs, sondaTimeoutMs }`.
       - Si `isMockEnabled()` (de `src/lib/env.ts`) es verdadero y
         `VITALES_E2E_ESPERA_MS` es un entero mayor que 0, ese número
         reemplaza `esperaHumanaMs` y `despachoAtascadoMs`.
       - Igual con `VITALES_E2E_SONDA_MS` para `sondaTimeoutMs`.
       - En cualquier otro caso, las constantes.
    4. Exporta `minimoEntrantes(env = process.env)`. Lee
       `VITALES_MIN_ENTRANTES_24H`: por omisión 1, 0 permitido. Vacío, con
       solo espacios, negativo o que no es un entero vale 1. **Ojo**:
       `Number("")` es 0, y el `docker-compose` manda la variable vacía
       cuando no se define. Comprueba el vacío antes de convertir.
  - **Prueba** `tests/unit/vitales-umbrales.test.ts`. `isMockEnabled()` lee
    `process.env` (`WA_MOCK_ENABLED` y `NODE_ENV`), no el parámetro `env`:
    usa `vi.stubEnv("WA_MOCK_ENABLED", "true")` y `vi.unstubAllEnvs()`.
    - `071 con los mocks apagados los atajos E2E se ignoran`
    - `071 con los mocks encendidos los atajos E2E se aplican`
    - `071 un atajo que no es un número se ignora`
    - `071 minimoEntrantes: sin definir, vacío, negativo o texto valen 1`
    - `071 minimoEntrantes: 0 apaga y 5 es 5`
  - **Commit**: `feat(071): umbrales y tipos del chequeo vital`

- [ ] **T03** [P] · Llave y bandera. *Necesita: Q01* [AC1, AC2]
  - **Archivos**: `src/server/vitales/flag.ts`,
    `src/server/vitales/llave.ts`, `tests/unit/vitales-flag.test.ts`.
  - **Por qué dos archivos**: `src/server/health.ts` va a importar la
    bandera (T05), y hoy solo importa analizadores de banderas sin
    dependencias. `apiError` (`src/lib/api.ts`) trae consigo la sesión y
    Better Auth: si la bandera viviera junto a él, `/api/health` cargaría
    toda la autenticación. Es la misma separación de
    `src/server/agenda/flag.ts`.
  - **Qué hacer** (lee antes `requireBotKey`, `llaveDe` y `validBotKey` en
    `src/server/bot/auth.ts`: es el mismo patrón)
    1. En `flag.ts`, **sin ningún `import`**:
       `vitalesEnabled(env: { VITALES_TOKEN?: string } = process.env): boolean`.
       Es verdadero si `VITALES_TOKEN` existe y mide 16 caracteres o más.
    2. En `llave.ts`, `requireVitalesToken(req: Request): Response | null`:
       - módulo apagado (`!vitalesEnabled()`) →
         `apiError(404, "not_found", "No encontrado")`. Es un 404 como el de
         la agenda, pero con el cuerpo JSON del contrato;
       - llave ausente o incorrecta → cuenta el fallo con
         ``checkRateLimit(`vitales-fail:${ip}`, { windowMs: 60_000, max: 30 })``
         (`ip` sale de `clientIp(req.headers)`) y responde
         `apiError(401, "unauthorized", "No autorizado")`, o
         `apiError(429, "rate_limited", "Demasiados intentos fallidos")` si
         `allowed` es `false`;
       - llave correcta → `null`.
    3. La llave se lee de `X-API-Key` o de `Authorization: Bearer …`. Copia
       `llaveDe()`: en `bot/auth.ts` no está exportada.
    4. Se compara con `timingSafeEqual` sobre dos `Buffer` del mismo largo,
       como `validBotKey`.
  - **Prueba** `tests/unit/vitales-flag.test.ts`, un solo archivo para los
    dos módulos (llama `resetRateLimit()` de `@/lib/rate-limit` en
    `beforeEach`):
    - `071 sin VITALES_TOKEN la ruta responde 404`
    - `071 una llave de menos de 16 caracteres apaga el módulo`
    - `071 sin cabecera responde 401`
    - `071 una llave equivocada responde 401`
    - `071 entra con Bearer y con X-API-Key`
    - `071 31 fallos desde la misma IP responden 429`
    - `071 la respuesta nunca lleva la llave`
  - **Commit**: `feat(071): llave y bandera de /api/vitales`

- [ ] **T04** [P] · La organización vigilada. *Necesita: Q01*
  - **Archivos**: `src/server/vitales/organizacion.ts`,
    `tests/unit/vitales-organizacion.test.ts`.
  - **Qué hacer**: `organizacionVigilada(): Promise<{ id: string } | null>`.
    1. `const id = await resolveInstanceOrg()` (`src/server/bot/auth.ts`).
       Es la misma organización en la que escribe el cerebro (R4).
    2. Si es `null`, o si `getCredentialsByOrg(id)`
       (`src/server/whatsapp/credentials.ts`) es `null`, devuelve `null`:
       sin WhatsApp conectado.
    3. Si no, devuelve `{ id }`. No leas nada más de la organización:
       ninguna señal usa su nombre ni su `slug`.
  - **Prueba** `tests/unit/vitales-organizacion.test.ts`, con los dos
    módulos simulados:
    - `071 sin organización devuelve null`
    - `071 sin WhatsApp conectado devuelve null`
    - `071 con las dos devuelve el id`
  - **Commit**: `feat(071): la organización que vigila el chequeo`

- [ ] **T05** · Ruta de las señales y `features.vitales`. *Necesita: T02, T03* [AC1, AC2]
  - **Archivos**: `src/app/api/vitales/[senal]/route.ts`,
    `src/server/vitales/entrada.ts`, `src/server/vitales/agente.ts`,
    `src/server/vitales/esperando.ts` (los tres provisionales),
    `src/server/health.ts`, `tests/unit/vitales-ruta.test.ts`,
    `tests/unit/health.test.ts`,
    `tests/unit/profesionales-rutas-rol.test.ts`,
    `scripts/lib/profesionales-rutas.mjs`.
  - **Qué hacer**
    1. Crea los tres módulos con un evaluador provisional cada uno
       (`evaluarEntrada`, `evaluarAgente`, `evaluarEsperando`). Cada uno
       devuelve un `ResultadoSenal` con `ok: true`, `aplica: false`,
       `motivo: "pendiente de implementar"`, `conteos: {}`,
       `revisadoEn: new Date().toISOString()` y su `senal`. T07, T08 y T15
       los reemplazan.
    2. La ruta, con `export const dynamic = "force-dynamic"`. En Next 15
       `params` es una promesa (mira `src/app/api/contacts/[id]/route.ts`):
       ```ts
       type Params = { params: Promise<{ senal: string }> };
       export async function GET(req: Request, ctx: Params) { … }
       ```
       1. `const bloqueo = requireVitalesToken(req); if (bloqueo) return bloqueo;`
       2. `const { senal } = await ctx.params;` y búscala en el mapa
          `{ entrada: evaluarEntrada, agente: evaluarAgente, esperando: evaluarEsperando }`
          con `Object.hasOwn(mapa, senal)`: un `mapa[senal]` a secas
          encontraría `constructor` o `toString`. Si no está,
          `apiError(404, "not_found", "No encontrado")`.
       3. Responde con
          `Response.json(resultado, { status: resultado.ok ? 200 : 503, headers: { "cache-control": "no-store" } })`.
       4. Si el evaluador lanza, responde 503 con
          `{ ok: false, senal, motivo: "no se pudo revisar", aplica: true, conteos: {}, revisadoEn }`
          y `console.error` sin datos.

       La ruta solo exporta `GET`. Otro método responde 405: lo da Next
       antes de llegar al código, con el módulo encendido o apagado.
    3. En `src/server/health.ts`:
       - añade `vitales: boolean` a `HealthFeatures`, con su comentario
         («071 — Chequeo vital: existe con `VITALES_TOKEN`»);
       - añade `VITALES_TOKEN?: string` a `FlagEnv`;
       - en `healthFeatures(env)`, `vitales: vitalesEnabled(env)`,
         importado de `@/server/vitales/flag` (no de `llave`).
    4. **Los permisos por rol.** `tests/unit/profesionales-rutas-rol.test.ts`
       (075) recorre `src/app/api` y exige que cada ruta esté en las listas
       de permisos por rol, salvo las carpetas de su `FUERA`
       (`dev`, `bot`, `webhooks`, `auth`): las que no entran con la sesión.
       `/api/vitales/*` tampoco entra con la sesión, entra con su llave.
       Añade `"vitales"` a ese `FUERA` y dilo en el comentario de cabecera
       de `scripts/lib/profesionales-rutas.mjs`. **Sin esto, esa prueba se
       pone roja en cuanto existe la ruta.**
  - **Prueba**
    - `tests/unit/vitales-ruta.test.ts`, con los evaluadores simulados
      (patrón de `tests/unit/apariencia-route.test.ts`):
      - `071 sin llave la señal responde 401`
      - `071 una señal desconocida responde 404`
      - `071 una señal sana responde 200`
      - `071 una señal en rojo responde 503 con el mismo cuerpo`
      - `071 un evaluador que lanza responde 503 no se pudo revisar`
      - `071 toda respuesta lleva cache-control no-store`
    - En `tests/unit/health.test.ts`, tres `toEqual` de `healthFeatures(…)`
      comparan el objeto entero: añade `vitales: false` a cada uno. El caso
      «200 con la forma completa» usa `toMatchObject` y no lo necesita. Y
      dos casos nuevos:
      - `071 features.vitales es true con una llave de 16 o más`
      - `071 features.vitales es false sin la llave`
    - Los únicos cambios permitidos en pruebas existentes son esos tres
      `vitales: false` y el `"vitales"` de `FUERA`.
  - **Commit**: `feat(071): ruta de las señales y features.vitales`

- [ ] **Q02** · Verificar la fase 1. *Necesita: T01–T05*
  1. `pnpm typecheck && pnpm lint` → salida 0.
  2. ```bash
     for f in env umbrales flag organizacion ruta; do pnpm test tests/unit/vitales-$f.test.ts 2>&1 | grep -E "Tests +[0-9]+ passed" || echo "ROJO $f"; done
     for f in health profesionales-rutas-rol; do pnpm test tests/unit/$f.test.ts 2>&1 | grep -E "Tests +[0-9]+ passed" || echo "ROJO $f"; done
     ```
     → siete líneas `Tests N passed`, ningún `ROJO`.
  3. Cada nombre de la trazabilidad existe tal cual:
     ```bash
     grep -c 'it("071 ' tests/unit/vitales-env.test.ts tests/unit/vitales-umbrales.test.ts tests/unit/vitales-flag.test.ts tests/unit/vitales-organizacion.test.ts tests/unit/vitales-ruta.test.ts
     grep -c '"071 features.vitales' tests/unit/health.test.ts
     ```
     → `5`, `5`, `7`, `3`, `6` y `2`.
  4. Las variables llegan al contenedor:
     `grep -c 'VITALES_' docker-compose.coolify.yml docker-compose.yml` →
     `3` y `3`.
  5. La ruta no puede filtrar la llave:
     `grep -n "VITALES_TOKEN" src/app/api/vitales -r` → sin salida (la
     ruta solo llama a `requireVitalesToken`).
  6. `/api/health` no carga la autenticación:
     `grep -c "^import" src/server/vitales/flag.ts` → `0`, y
     `grep -c "vitales/llave" src/server/health.ts` → `0`.
  7. `pnpm test` → salida 0, con 261 archivos.

---

## Fase 2 · US1 — Vocero caído o inalcanzable (P1, sin código)

**Objetivo**: protegerse ya de la falla más simple, antes de que exista una
línea de código de la 071. Todo es del dueño.

- [ ] **O02** [US1] · Mudar Kuma al servidor de Coolify. *Necesita: O01*
  1. En Coolify, crea un servicio Uptime Kuma en el servidor `localhost`.
     Usa la misma versión que el actual, para que el respaldo sea
     compatible.
  2. Restaura el respaldo de O01. Si fue una copia de volumen, restaura el
     volumen.
  3. Comprueba que están todos los monitores y que una notificación de
     prueba llega a Telegram.
  4. Mueve el dominio de Kuma al servicio nuevo. Deja el viejo **detenido,
     no borrado**, durante una semana.
  - **Hecho cuando**: Kuma responde en su dominio desde el servidor
    `localhost`, con los monitores de antes.

- [ ] **O03** [US1] · Monitores «Alcanzable». *Necesita: O02*
  - Tipo HTTP(s), contra la **URL pública** `https://<dominio>/api/health`.
  - Intervalo de 60 s, 2 reintentos con 30 s entre ellos.
  - Código aceptado: 200-299.
  - Nombres: «Oral 10 · Alcanzable» y «Staging · Alcanzable».
  - Telegram encendido en Oral 10 y apagado en Staging.
  - **Tejas Trading está detenida en Coolify desde el 4 de diciembre.** No
    le crees monitor mientras siga así: estaría siempre en rojo. Se hace en
    O10, cuando vuelva a arrancar.

- [ ] **O04** [US1] · Probar el aviso en vivo. *Necesita: O03* [SC-001, SC-005]
  1. Confirma en Coolify que el servicio Kuma está en el servidor
     `localhost` y **no** en `sramzz-ubuntu-8gb-nbg1-1` (SC-005).
  2. Enciende por un momento el Telegram del monitor de Staging.
  3. Detén Staging desde Coolify y toma la hora.
  4. Llega el Telegram «Staging · Alcanzable» caído **en 3 minutos o menos**
     (SC-001). Anota cuánto tardó.
  5. Vuelve a arrancar Staging: llega el aviso de recuperación.
  6. Apaga otra vez el Telegram de Staging.
  - **Evidencia**: hora de la caída y hora del aviso, en
    `seguimiento-oral-10.md`, sección «Alcanzable».

---

## Fase 3 · US2 — El agente no contesta o hay clientes esperando (P1)

- [ ] **T06** [P] [US2] · Registro de llamadas a la IA. *Necesita: T02* [AC4]
  - **Archivos**: `src/server/vitales/registro-ia.ts`,
    `src/server/bot/llm-proxy.ts`, `tests/unit/vitales-registro-ia.test.ts`,
    `tests/unit/bot-llm-proxy.test.ts`.
  - **Qué hacer**
    1. En `registro-ia.ts`:
       - un anillo en `globalThis.__voceroRegistroIa` con un máximo de 200
         elementos `{ en: number; ok: boolean }`;
       - `registrarLlamadaIa(ok: boolean, en = Date.now()): void`, que
         **nunca lanza** (su cuerpo va en `try {} catch {}`);
       - `resumenIa(ahora: number, ventanaMs: number): { exitos: number; fallos: number }`;
       - `reiniciarRegistroIa()`, solo para pruebas.
    2. En `pensarPorElCerebro` (`llm-proxy.ts`), anota **una vez por
       llamada**, sin cambiar ninguna respuesta:
       - en la rama `if (!r.ok)` (402 `sin_credencial`), antes del
         `return`: `registrarLlamadaIa(false)`;
       - después de `const cuerpo = await res.text();`:
         `registrarLlamadaIa(res.ok)`. `res.ok` es del proveedor (2xx). No
         uses el `ok: true` del resultado del proxy: ese va también con un
         401 o un 402 del proveedor;
       - en el `catch` (504): `registrarLlamadaIa(false)`.
  - **Prueba**
    - `tests/unit/vitales-registro-ia.test.ts`:
      - `071 la llamada 201 expulsa a la primera`
      - `071 la ventana descarta lo viejo`
      - `071 un anillo vacío resume cero y cero`
      - `071 registrar nunca lanza`
    - En `tests/unit/bot-llm-proxy.test.ts`, casos nuevos (las respuestas
      que ya comprueba el archivo no cambian):
      - `071 un 200 del proveedor se anota como éxito`
      - `071 un 401 del proveedor se anota como fallo`
      - `071 sin credencial se anota como fallo`
      - `071 un proveedor que no contesta se anota como fallo`
      - `071 cada llamada se anota una sola vez`
  - **Commit**: `feat(071): registro en memoria de las llamadas a la IA`

- [ ] **T07** [US2] · Señal Agente. *Necesita: T04, T05, T06* [AC4, AC14]
  - **Archivos**: `src/server/vitales/agente.ts`,
    `tests/unit/vitales-agente.test.ts`.
  - **Qué hacer** (lee [research.md R6](research.md#r6--agente-cuatro-causas-una-sola-señal))
    1. **La regla.** `reglaAgente(input, ahora: Date): ResultadoSenal` es
       pura. `input`:
       - `despacho: boolean`;
       - `organizacion: { encendido: boolean } | null`;
       - `cerebro: { reachable: boolean; problem?: string } | null`;
       - `despachos: { entregados: number; caducados: number }`;
       - `ia: { exitos: number; fallos: number }`.

       Devuelve:
       - sin despacho → `ok: true`, `aplica: false`, «no aplica: bandeja
         manual»;
       - sin organización → `ok: true`, `aplica: false`, «no aplica: sin
         WhatsApp conectado»;
       - si no, junta los motivos de cada causa que falla, separados por
         « · », en este orden:
         - «el Agente está apagado» si `encendido` es `false`;
         - «el cerebro no responde (<problem>)» si `cerebro` es `null` o
           `reachable` es `false` (sin `problem`, «sin detalle»);
         - «el cerebro rechaza los mensajes (N en 15 min)» si
           `caducados ≥ 1 && entregados === 0`;
         - «la IA del cerebro falla (N errores en 15 min)» si
           `fallos ≥ IA_FALLOS_MIN && exitos === 0`.
       - Sin motivos → `ok: true`, «sin novedades».
       - `conteos`: `agenteApagado` (0 o 1), `despachosRechazados` (es
         `caducados`) y `fallosIa` (es `ia.fallos`). Los dos números van
         tal cual, salte o no su causa: el guion los lee (`A4.4`).
    2. **La lectura.** `evaluarAgente(ahora = new Date())`:
       1. `despachoActivo()` (`src/server/brains/config.ts`). Si es `false`,
          llama la regla con `despacho: false` y no leas nada más.
       2. `organizacionVigilada()`.
       3. `schema.agentProfile.enabled` de esa organización, con `scoped()`.
          Sin fila, `encendido: false`.
       4. `getBrainHealth(urlSaludCerebro()!)` (`src/server/bot/status.ts`,
          con su caché de 15 s).
       5. Cuenta los `dispatch` de esa organización con
          `updated_at ≥ ahora − AGENTE_VENTANA_MS` y
          `status in ('entregado','caducado_a_humano')`, unidos a
          `conversation` con `is_test = false`, agrupados por `status`.
       6. `resumenIa(ahora.getTime(), AGENTE_VENTANA_MS)`.
       7. Llama `reglaAgente`.
    3. Reemplaza el evaluador provisional de T05.
  - **Prueba** `tests/unit/vitales-agente.test.ts`, solo de `reglaAgente`:
    - `071 agente no aplica sin despacho`
    - `071 agente no aplica sin WhatsApp conectado`
    - `071 agente sano dice sin novedades`
    - `071 agente en rojo con el interruptor apagado`
    - `071 agente en rojo si el cerebro no responde`
    - `071 agente en rojo si el cerebro rechaza los despachos`
    - `071 agente en rojo si la IA falla tres veces sin un éxito`
    - `071 dos causas salen juntas separadas por un punto medio`
    - `071 dos caducados y un entregado no ponen rojo`
    - `071 dos fallos de IA no bastan y tres con un éxito tampoco`
  - **Commit**: `feat(071): señal Agente`

- [ ] **T08** [P] [US2] · Señal Clientes esperando. *Necesita: T04, T05* [AC5, AC6, AC7, AC14]
  - **Archivos**: `src/server/vitales/esperando.ts`,
    `tests/unit/vitales-esperando.test.ts`.
  - **Qué hacer** (lee [research.md R8](research.md#r8--clientes-esperando))
    1. **La regla.** `reglaEsperando({ despacho, hayOrganizacion, sinRespuestaHumana, despachosAtascados }, ahora)`
       es pura.
       - Sin despacho → «no aplica: bandeja manual».
       - Sin organización → «no aplica: sin WhatsApp conectado».
       - Rojo si alguno de los dos conteos es mayor que 0. El motivo dice,
         por ejemplo, «2 clientes sin respuesta de una persona · 1 mensaje
         atascado», con singular y plural correctos.
       - `conteos`: `sinRespuestaHumana` y `despachosAtascados`.
    2. **La lectura.** `evaluarEsperando(ahora = new Date())`, con la
       organización de `organizacionVigilada()` y con `scoped()`:
       - **sinRespuestaHumana**: conversaciones con `is_test = false`,
         `handoff_reason = 'error'`,
         `handoff_at ≤ ahora − umbrales().esperaHumanaMs`,
         `last_inbound_at ≥ ahora − VENTANA_24H_MS` y **ningún** mensaje de
         una persona después del traspaso:
         ```sql
         NOT EXISTS (
           SELECT 1 FROM message m
           WHERE m.organization_id = c.organization_id
             AND m.conversation_id = c.id
             AND m.direction = 'out'
             AND m.ai_generated = false
             AND m.origin <> 'automatico'
             AND m.status <> 'failed'
             AND m.created_at > c.handoff_at
         )
         ```
         Con Drizzle, usa `notExists(...)`, y su subconsulta también con
         `.where(scoped(schema.message.organizationId, org.id, …))`. Es la
         definición de «contestó una persona» de
         `src/server/trabajo/esperas.ts` (`src/server/brains/deliver.ts` usa
         la misma, sin el filtro de `failed`): un recordatorio o aviso
         automático (070) no le contesta a nadie, y un envío fallido
         tampoco. Las fechas, como dice la regla 11.
       - **despachosAtascados**: `dispatch` con
         `status in ('pendiente','en_vuelo')` y
         `first_message_at ≤ ahora − umbrales().despachoAtascadoMs`, unidos
         a `conversation` con `is_test = false`.
    3. Reemplaza el evaluador provisional de T05.
  - **Prueba** `tests/unit/vitales-esperando.test.ts`, de `reglaEsperando`:
    - `071 esperando no aplica sin despacho`
    - `071 esperando no aplica sin WhatsApp conectado`
    - `071 esperando sano dice sin novedades`
    - `071 esperando en rojo si nadie contestó tras el traspaso por error`
    - `071 esperando en rojo con un despacho atascado`
    - `071 el motivo junta los dos conteos`
    - `071 el motivo usa singular y plural`
  - **Commit**: `feat(071): señal Clientes esperando`

- [ ] **Q03** · Verificar la fase 3. *Necesita: T06, T07, T08, Q02*
  1. `pnpm typecheck && pnpm lint` → salida 0.
  2. ```bash
     for f in registro-ia agente esperando; do pnpm test tests/unit/vitales-$f.test.ts 2>&1 | grep -E "Tests +[0-9]+ passed" || echo "ROJO $f"; done
     pnpm test tests/unit/bot-llm-proxy.test.ts 2>&1 | grep -E "Tests +[0-9]+ passed"
     grep -c 'it("071 ' tests/unit/vitales-registro-ia.test.ts tests/unit/vitales-agente.test.ts tests/unit/vitales-esperando.test.ts tests/unit/bot-llm-proxy.test.ts
     ```
     → cuatro `Tests N passed`, ningún `ROJO`, y `4`, `10`, `7` y `5`.
  3. El proxy no cambió su contrato:
     ```bash
     git diff $(cat scratch/071-base.txt) -- src/server/bot/llm-proxy.ts | grep '^[-+][^-+]' | grep -v '^[-+] *\(//\|/\*\|\*\)' | grep -c 'return'
     ```
     → `0`: ningún `return` añadido ni quitado (los comentarios no
     cuentan).
  4. Toda lectura va acotada:
     ```bash
     grep -c "\.where(scoped(" src/server/vitales/agente.ts src/server/vitales/esperando.ts
     grep -n "\.where(" src/server/vitales/agente.ts src/server/vitales/esperando.ts | grep -v "scoped(" | wc -l
     ```
     → cada archivo con 1 o más, y `0` en la segunda.
  5. La definición de «persona» es la del repo:
     `grep -c "automatico" src/server/vitales/esperando.ts` → `1` o más, y
     `grep -c "origin <> 'ai'" src/server/vitales/esperando.ts` → `0`.
  6. `pnpm test` → salida 0, con 264 archivos.

---

## Fase 4 · US3 — El chequeo programado (P1)

- [ ] **T09** [P] [US3] · Comprobación WhatsApp. *Necesita: T02* [AC9, AC13]
  - **Archivos**: `src/server/vitales/whatsapp.ts`,
    `tests/unit/vitales-whatsapp.test.ts`.
  - **Qué hacer**: `comprobarWhatsApp(org: { id: string }): Promise<Comprobacion>`,
    con nombre «WhatsApp» (lee
    [research.md R9](research.md#r9--whatsapp-en-el-chequeo-programado-sobre-la-074)).
    No escribas ninguna lectura nueva de Meta: todas existen.
    1. `getCredentialsByOrg(org.id)`. Sin credenciales → `no_aplica` «sin
       WhatsApp conectado».
    2. `creds.status === "reconnect_required"` → `falla` «WhatsApp pide
       reconectar».
    3. `testConnection(creds.phoneNumberId, creds.token)`
       (`src/server/whatsapp/connect.ts`):
       - `invalid_token` → `falla` «el token no es válido o expiró»;
       - `meta_unavailable` → espera 2 s y reintenta **una** vez. Si
         persiste → `falla` «Meta no responde»;
       - `meta_error` → `falla` «Meta rechazó la consulta del número». No
         copies el `message` que devuelve.
    4. `revisarConexionMeta({ organizationId: org.id, creds, cuentaExtra: null })`
       (`src/server/whatsapp/revisar-meta.ts`) y lee `veredicto.entrantes`:

       | `entrantes.tipo` | Resultado |
       |---|---|
       | `ok` | `ok` «token válido; los mensajes del número llegan a esta instancia» |
       | `otro_destino`, y `numero.override` se leyó y es de tipo `otro` | `falla` «el número envía sus mensajes a otro servicio (<host>)» |
       | `otro_destino` en cualquier otro caso (lo decide la cuenta) | `no_aplica` «la cuenta envía sus mensajes a otro servicio (<host>)» |
       | `sin_suscripcion` | `falla` «ninguna app está suscrita: Meta no avisa de los mensajes nuevos» |
       | `sin_ruta` | `falla` «no hay ruta hacia esta instancia: pulsa Registrar en Meta en Ajustes → WhatsApp» |
       | `desconocido` | espera 2 s y repite el paso 4 **una** vez. Si sigue → `falla` «no se pudo leer en Meta por dónde llegan los mensajes» |

    - El tiempo de espera entre intentos llega por un segundo parámetro
      opcional (`opciones = { esperaMs: 2000 }`), para que la prueba pase 0.
    - Ningún motivo lleva el token ni una URL: solo el host que ya da el
      veredicto.
  - **Prueba** `tests/unit/vitales-whatsapp.test.ts`, con
    `@/server/whatsapp/credentials`, `@/server/whatsapp/connect` y
    `@/server/whatsapp/revisar-meta` simulados:
    - `071 whatsapp no aplica sin credenciales`
    - `071 whatsapp falla si pide reconectar`
    - `071 whatsapp falla con un token inválido`
    - `071 whatsapp reintenta una vez si Meta no responde`
    - `071 whatsapp falla si Meta sigue sin responder`
    - `071 whatsapp sano dice que los mensajes llegan a esta instancia`
    - `071 whatsapp falla si el número apunta a otro servicio`
    - `071 whatsapp no aplica si la cuenta enruta a otro servicio`
    - `071 whatsapp falla sin suscripción y sin ruta`
    - `071 whatsapp repite la lectura si el veredicto es desconocido`
    - `071 ningún motivo lleva el token`
  - **Commit**: `feat(071): comprobación de WhatsApp sobre la revisión de Meta`

- [ ] **T10** [P] [US3] · Comprobación de tráfico. *Necesita: T02, T04* [AC7]
  - **Archivos**: `src/server/vitales/trafico.ts`,
    `tests/unit/vitales-trafico.test.ts`.
  - **Qué hacer**
    1. `reglaTrafico(cuenta: number, minimo: number): Comprobacion` es pura,
       con nombre «Tráfico»:
       - `minimo === 0` → `no_aplica` «comprobación apagada»;
       - `cuenta < minimo` → `falla` «N mensajes de clientes en 24 h (mínimo
         M)»;
       - si no → `ok` «N mensajes de clientes en 24 h». Con N = 1, «1
         mensaje de clientes en 24 h».
    2. `comprobarTrafico(org, ahora = new Date())`: cuenta los `message` con
       `direction = 'in'` y `created_at ≥ ahora − VENTANA_24H_MS`, unidos a
       `conversation` con `is_test = false` y `channel = 'whatsapp'`, todo
       con `scoped()`. **No** excluyas conversaciones traspasadas ni
       contactos «sin agente» (AC7). Luego
       `reglaTrafico(cuenta, minimoEntrantes())`.
  - **Prueba** `tests/unit/vitales-trafico.test.ts`, de `reglaTrafico`:
    - `071 tráfico apagado con mínimo 0`
    - `071 tráfico falla con 0 de 1`
    - `071 tráfico pasa con 1 de 1 y con 14 de 1`
    - `071 tráfico falla con 3 de 5`
  - **Commit**: `feat(071): comprobación de tráfico`

- [ ] **T11** [P] [US3] · Prueba con el cerebro, parte 1: preparar y limpiar. *Necesita: T02, T04* [AC10]
  - **Archivos**: `src/server/vitales/sonda.ts`.
  - **Qué hacer** (lee [research.md R10](research.md#r10--la-conversación-de-prueba)
    y, en `src/server/lab/runner.ts`, las funciones `upsertTestContact`,
    `runConversation` y `olvidar`: se copian, no se importan ni se tocan. Al
    copiar una consulta, déjala con `.where(scoped(` en una línea, regla 3)
    1. `export const TELEFONO_SONDA = "5210000007100"` y
       `export const TEXTO_SONDA = "Hola, ¿siguen atendiendo hoy?"`.
    2. `contactoDeSonda(orgId)`: el mismo upsert que `upsertTestContact`,
       con `onConflictDoNothing` sobre
       `[organizationId, channel, waIdentity]`, `phone` y `waIdentity`
       iguales a `TELEFONO_SONDA`, nombre «Chequeo vital» y
       `archivedAt: new Date()`. Devuelve el id.
    3. `limpiarSondasAnteriores(org, contactId)`:
       - busca con `scoped()` las conversaciones `is_test = true` de ese
         contacto;
       - por cada una, manda el aviso de olvido igual que `olvidar()`
         (`avisarOlvido(construirEventoOlvido({ … }))`, con
         `eventId: newId("olvido")`) y **después** borra la conversación.
         Sus mensajes, despachos, notas y registros de envío caen en
         cascada; una cita de prueba se queda sin conversación (`set null`);
       - un fallo del aviso **no** detiene el borrado: se registra con
         `console.error` sin datos.
    4. `crearSonda(org)`: crea la conversación (`isTest: true`,
       `aiEnabled: true`) y el mensaje entrante (`direction: "in"`,
       `type: "text"`, `status: "delivered"`, `waTimestamp`), igual que
       `runConversation`, y actualiza `lastInboundAt` y `lastMessageAt`.
       Devuelve `{ conversationId, messageId, desde }`.
  - **Prueba**: no tiene nada puro. El borrado y la creación los comprueban
    T17 (`A10.2`, `A10.4`) y Q05. Para cerrar esta tarea basta
    `pnpm typecheck && pnpm lint && pnpm test`.
  - **Commit**: `feat(071): la conversación de prueba se crea y se limpia`

- [ ] **T12** [US3] · Prueba con el cerebro, parte 2: el turno y su veredicto. *Necesita: T11* [AC9, AC13, AC14]
  - **Archivos**: `src/server/vitales/sonda.ts`,
    `tests/unit/vitales-sonda.test.ts`.
  - **Qué hacer**
    1. **La regla.** `veredictoSonda(estado): "seguir" | Comprobacion` es
       pura. `estado`:
       - `respuesta: boolean` (hay un saliente posterior al entrante);
       - `traspaso: string | null` (el `handoffReason` si hay traspaso);
       - `despacho: "pendiente" | "en_vuelo" | "entregado" | "caducado_a_humano" | "descartado" | null`;
       - `transcurridoMs: number` y `limiteMs: number`.

       Devuelve una `Comprobacion` con nombre «Prueba con el cerebro»,
       **en este orden** (la primera fila que se cumple decide):

       | Si… | Resultado |
       |---|---|
       | `respuesta` | `ok` «el cerebro contestó» |
       | `despacho === "caducado_a_humano"` | `falla` «el cerebro no aceptó el mensaje» |
       | `traspaso === "error"` | `falla` «el cerebro recibió el mensaje y se rindió» |
       | `traspaso` con cualquier otro motivo | `ok` «el cerebro traspasó la conversación» |
       | `transcurridoMs ≥ limiteMs` y `despacho === "entregado"` | `falla` «recibió el mensaje y no contestó en N s» |
       | `transcurridoMs ≥ limiteMs` | `falla` «el mensaje no llegó al cerebro en N s» |
       | nada de lo anterior | `"seguir"` |

       El orden importa: cuando el despacho caduca, Vocero mismo deja un
       traspaso con motivo `error` (`pasarAHumano` en
       `src/server/dispatch/outbox.ts`). Si el traspaso se mirara antes,
       un cerebro caído saldría en verde. A diferencia del Laboratorio,
       aquí **el silencio es una falla**.
    2. **La función.** `probarCerebro(org): Promise<Comprobacion>`:
       1. Sin `despachoActivo()` → `no_aplica` «bandeja manual».
       2. `agentProfile.enabled` apagado → `falla` «el Agente está apagado»,
          sin despachar.
       3. `limpiarSondasAnteriores`, luego `crearSonda`, luego
          `encolarDespacho({ organizationId, conversationId, messageIds: [messageId], inmediato: true })`,
          `iniciarWorker()` y `programarTanda(notBefore)`, como
          `turnoPorDespacho` en `runner.ts`.
       4. Cada 500 ms lee el saliente posterior a `desde`, `handoffAt` y
          `handoffReason` de la conversación, y el `status` del último
          `dispatch`. Llama `veredictoSonda` con
          `limiteMs: umbrales().sondaTimeoutMs` hasta que deje de decir
          `seguir`.
       5. Si el veredicto es `falla`, repite **una vez** el paso 3 completo
          (AC13) y devuelve el segundo resultado.
  - **Prueba** `tests/unit/vitales-sonda.test.ts`, de `veredictoSonda`:
    - `071 la prueba pasa si el cerebro contestó`
    - `071 la prueba falla si el despacho caducó aunque haya traspaso`
    - `071 la prueba falla si el cerebro traspasó por error`
    - `071 la prueba pasa si el cerebro traspasó por otro motivo`
    - `071 la prueba falla si recibió y calló hasta el límite`
    - `071 la prueba falla si el mensaje nunca llegó`
    - `071 un milisegundo antes del límite sigue esperando`

    Y de `probarCerebro`, con `@/server/dispatch/outbox`,
    `@/server/dispatch/worker`, `@/server/brains/config`,
    `@/server/brains/deliver` y la base simulados:
    - `071 la prueba no aplica sin despacho`
    - `071 la prueba falla sin despachar si el Agente está apagado`
    - `071 la prueba se repite una vez si falla`
  - **Commit**: `feat(071): el turno de la prueba con el cerebro y su veredicto`

- [ ] **T13** [US3] · Orquestador y ruta del chequeo. *Necesita: T07, T08, T09, T10, T12* [AC8, AC9, AC12]
  - **Archivos**: `src/server/vitales/chequeo.ts`,
    `src/app/api/vitales/chequeo/route.ts`,
    `tests/unit/vitales-chequeo.test.ts`,
    `tests/unit/vitales-chequeo-ruta.test.ts`.
  - **Qué hacer**
    1. `ejecutarChequeo(ahora = new Date()): Promise<ResultadoChequeo>`:
       - **Candado.** Si `globalThis.__voceroVitalesEnCurso` está puesto,
         lanza `ChequeoEnCursoError` (exportada). Si no, lo pone y lo quita
         en `finally`.
       - Con la organización de `organizacionVigilada()`, **en serie**:
         `probarCerebro`, `comprobarWhatsApp` y `comprobarTrafico`. Sin
         organización, las tres son `no_aplica` «sin WhatsApp conectado».
       - Después, `evaluarEntrada`, `evaluarAgente` y `evaluarEsperando`,
         convertidas a `Comprobacion` con los nombres «Entrada», «Agente» y
         «Clientes esperando»: `aplica: false` → `no_aplica`; si no,
         `ok` → `ok`, y lo demás → `falla`.
       - Si una comprobación lanza, se convierte en `falla` «no se pudo
         revisar» y las demás siguen.
       - `ok` de la raíz: ninguna comprobación en `falla`.
       - **El resumen** (función pura y exportada
         `armarResumen(comprobaciones)`):
         - sin fallas, «todo bien (N comprobaciones)», con N el total;
         - si no, las fallas como «Nombre: motivo», separadas por « · »,
           con un máximo de 200 caracteres. Si se corta, termina en «…».
    2. La ruta `POST`, con `export const dynamic = "force-dynamic"` y
       `export const maxDuration = 300`:
       - `requireVitalesToken`;
       - `ejecutarChequeo()` → 200 con el JSON y `cache-control: no-store`;
       - `ChequeoEnCursoError` →
         `apiError(409, "en_curso", "Ya hay un chequeo en curso")`;
       - cualquier otro error → `apiError(500, "internal", "Error interno")`,
         sin detalles.
  - **Prueba**
    - `tests/unit/vitales-chequeo.test.ts`, con los módulos simulados:
      - `071 el resumen de un chequeo sano dice todo bien`
      - `071 el resumen nombra cada falla`
      - `071 un resumen de más de 200 caracteres se corta con puntos suspensivos`
      - `071 una comprobación que lanza se vuelve falla y las demás siguen`
      - `071 sin organización las tres comprobaciones no aplican`
      - `071 no aplica no tumba el ok`
      - `071 dos chequeos a la vez: el segundo lanza ChequeoEnCursoError`
      - `071 tras un error el candado queda libre`
    - `tests/unit/vitales-chequeo-ruta.test.ts`:
      - `071 el chequeo sin llave responde 401`
      - `071 el chequeo responde 200 con el resultado`
      - `071 un chequeo en curso responde 409 en_curso`
      - `071 un error inesperado responde 500 sin detalles`
  - **Commit**: `feat(071): orquestador y ruta del chequeo programado`

- [ ] **T14** [P] [US3] · El script de la tarea y Docker. *Necesita: T02 (el contrato); se prueba en vivo en T18* [AC8, AC9, AC11]
  - **Archivos**: `scripts/vitales/lib.mjs`, `scripts/vitales/ejecutar.mjs`,
    `Dockerfile`, `tests/unit/vitales-script.test.ts`.
  - **Qué hacer** (lee [research.md R13](research.md#r13--el-script-de-la-tarea-y-el-envío-a-kuma)
    y la tabla «Salida del script» del [contrato](contracts/vitales.md))
    1. En `lib.mjs`, funciones puras y exportadas, sin dependencias:
       - `armarUrlPush(base, ok, resumen)`: si `base` no está definida,
         está vacía o solo tiene espacios, devuelve `null` (no hay nada que
         enviar). Si no, usa `new URL(base)` y `searchParams.set` para
         `status` (`up` o `down`), `msg` (cortado a 200 caracteres) y `ping`
         (vacío), y devuelve la URL como texto.
       - `lineas(resultado)`: una línea por comprobación,
         `✓ Nombre — motivo`, con `✗` para `falla` y `–` para `no_aplica`.
       - `codigoDeSalida(resultado, envioOk)`: 0 solo si `resultado.ok` y
         el envío no falló. `envioOk` es `true` cuando no había nada que
         enviar.
       - `hostDe(url)`: solo el host. Con una URL inválida, «URL inválida».
    2. `ejecutar.mjs`:
       - lee `VITALES_TOKEN`, `VITALES_PUSH_URL` y `PORT`. Una variable
         vacía o con solo espacios cuenta como no definida;
       - sin token: imprime
         `Chequeo vital no configurado: falta VITALES_TOKEN` y sale con 1,
         sin llamar a nada;
       - `POST http://127.0.0.1:${PORT ?? 3000}/api/vitales/chequeo` con
         `Authorization: Bearer` y `AbortSignal.timeout(280_000)`. El
         `fetch` de Node se rinde solo a los 300 s sin cabeceras: por eso
         280;
       - con 200, imprime las líneas;
       - con 409, imprime `– Ya hay un chequeo en curso`, no envía nada y
         sale con 1;
       - si la app no contesta, o contesta otra cosa, el veredicto es
         *down* con «Vocero no responde al chequeo»;
       - si `armarUrlPush` no devuelve `null`, envía esa URL con
         `AbortSignal.timeout(10_000)` y un reintento. Si falla dos veces,
         imprime `✗ No se pudo avisar a Kuma (<host>)`;
       - sale con `process.exit(codigo)`.
       - **Nunca** imprime la URL de *Push* completa ni el token: solo
         `hostDe(url)`.
    3. En el `Dockerfile`, en la etapa `coolify`, debajo de la línea
       `COPY --chown=vocero:vocero scripts/copias/ ./copias/`:
       `COPY --chown=vocero:vocero scripts/vitales/ ./vitales/`.
  - **Prueba** `tests/unit/vitales-script.test.ts`, importando
    `../../scripts/vitales/lib.mjs` como hace
    `tests/unit/copias-retencion.test.ts`:
    - `071 armarUrlPush reemplaza status y msg que ya venían en la URL`
    - `071 armarUrlPush codifica tildes y el punto medio`
    - `071 armarUrlPush corta el mensaje a 200 caracteres`
    - `071 cada estado tiene su símbolo`
    - `071 el script sale con 0 cuando todo pasa`:
      `codigoDeSalida({ ok: true }, true)` es 0
    - `071 el script sale con 1 si algo falla`:
      `codigoDeSalida({ ok: false }, true)` es 1
    - `071 un Kuma que no contesta da salida 1`:
      `codigoDeSalida({ ok: true }, false)` es 1
    - `071 sin VITALES_PUSH_URL no se envía nada`: `armarUrlPush` devuelve
      `null` con `undefined`, con `""` y con `"  "`
    - `071 hostDe no deja pasar la ruta ni la query`
    - `071 el Dockerfile copia scripts/vitales en la etapa coolify`
      (lee el `Dockerfile` y comprueba que la línea está entre
      `FROM runner AS coolify` y `FROM runner AS imagen`)
  - **Commit**: `feat(071): script de la tarea programada`

---

## Fase 5 · US4 — Entrada atascada (P2)

- [ ] **T15** [P] [US4] · Señal Entrada. *Necesita: T04, T05* [AC3]
  - **Archivos**: `src/server/vitales/entrada.ts`,
    `tests/unit/vitales-entrada.test.ts`.
  - **Qué hacer** (lee [research.md R5](research.md#r5--entrada))
    1. **La regla.** `reglaEntrada({ hayOrganizacion, agotados24h, pendientesViejos }, ahora)`
       es pura.
       - Sin organización → `aplica: false`, «no aplica: sin WhatsApp
         conectado».
       - Rojo si alguno es mayor que 0. El motivo dice, por ejemplo, «1
         evento entrante sin procesar (24 h) · 2 esperando hace más de 15
         min». Dice «entrante» y no «de WhatsApp» porque la consulta no
         filtra por `fuente`: también cuenta los canales opcionales.
       - `conteos`: `agotados24h` y `pendientesViejos`.
    2. **La lectura.** `evaluarEntrada(ahora = new Date())`, con la
       organización de `organizacionVigilada()` y `scoped()` sobre
       `schema.webhookEvent`:
       - `status = 'agotado' AND updated_at ≥ ahora − VENTANA_24H_MS`;
       - `status IN ('pendiente','en_proceso') AND created_at ≤ ahora − ENTRADA_PENDIENTE_MS`.
    3. Reemplaza el evaluador provisional de T05.
  - **Prueba** `tests/unit/vitales-entrada.test.ts`, de `reglaEntrada`:
    - `071 entrada no aplica sin WhatsApp conectado`
    - `071 entrada sana dice sin novedades`
    - `071 entrada en rojo con un agotado reciente`
    - `071 entrada en rojo con un pendiente viejo`
    - `071 el motivo de entrada junta los dos conteos con singular y plural`
  - **Commit**: `feat(071): señal Entrada`

- [ ] **Q04** · Verificar las fases 4 y 5. *Necesita: T09–T15, Q03*
  1. `pnpm typecheck && pnpm lint` → salida 0.
  2. ```bash
     for f in whatsapp trafico sonda chequeo chequeo-ruta script entrada; do pnpm test tests/unit/vitales-$f.test.ts 2>&1 | grep -E "Tests +[0-9]+ passed" || echo "ROJO $f"; done
     grep -c 'it("071 ' tests/unit/vitales-whatsapp.test.ts tests/unit/vitales-trafico.test.ts tests/unit/vitales-sonda.test.ts tests/unit/vitales-chequeo.test.ts tests/unit/vitales-chequeo-ruta.test.ts tests/unit/vitales-script.test.ts tests/unit/vitales-entrada.test.ts
     ```
     → siete `Tests N passed`, ningún `ROJO`, y `11`, `4`, `10`, `8`, `4`,
     `10` y `5`.
  3. Nada de lo prohibido cambió:
     ```bash
     git diff --stat $(cat scratch/071-base.txt) -- src/server/lab/runner.ts src/server/inbox/eliminar.ts src/server/whatsapp/connect.ts src/server/whatsapp/revisar-meta.ts src/lib/revisar-meta.ts src/server/dispatch | wc -l
     ```
     → `0`.
  4. Ninguna escritura en Meta:
     `grep -rn 'method: "POST"\|method: "DELETE"' src/server/vitales | wc -l`
     → `0`.
  5. Toda lectura va acotada:
     `grep -n "\.where(" src/server/vitales/*.ts | grep -v "scoped(" | wc -l`
     → `0`.
  6. El script no trae dependencias:
     `grep -n "^import" scripts/vitales/ejecutar.mjs scripts/vitales/lib.mjs | grep -v '"./lib.mjs"\|"node:' | wc -l`
     → `0`.
  7. La imagen lleva el script (si `docker info` responde; si no, anótalo:
     lo comprueba O06):
     ```bash
     docker build --target coolify -t vocero-071 . > scratch/q04-docker.log 2>&1; echo "build=$?"
     docker run --rm --entrypoint ls vocero-071 -l /app/vitales | awk 'NR>1{print $3, $NF}'
     ```
     → `build=0`, y `vocero ejecutar.mjs` y `vocero lib.mjs`.
  8. Con la app parada, `pnpm build` → salida 0. `pnpm test` → salida 0,
     con 271 archivos.

---

## Fase 6 · Guiones E2E [todos los criterios]

Tres tareas escriben dos guiones: `scripts/e2e-vitales.mjs` y
`scripts/e2e-vitales-apagado.mjs`. Usan el cerebro falso de
`scripts/lib/cerebro-falso.mjs` y los atajos de abajo, que se escriben
**dentro de cada guion**: no se importan de otro guion.

> **No tomes `scripts/e2e-despacho.mjs` como modelo.** Es anterior a la 072 y
> nunca toma los hilos: hoy sus respuestas de operador reciben un 403. El
> guion vigente es `scripts/e2e-selftest.mjs` (`pnpm test:e2e`). De
> `e2e-despacho.mjs` solo sirve la forma de iniciar y esperar una corrida del
> Laboratorio (su sección «033»).

### Atajos comunes

Cópialos tal cual al principio de los dos guiones:

```js
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import postgres from "postgres";
import { apagarAgente, encenderAgente, levantarCerebroFalso, urlDelDespacho } from "./lib/cerebro-falso.mjs";

const BASE = process.env.APP_BASE_URL;
const BOT_KEY = process.env.BOT_API_KEY;
const LLAVE = process.env.VITALES_TOKEN;
const ESPERA = Number(process.env.VITALES_E2E_ESPERA_MS ?? 5000);
const SONDA = Number(process.env.VITALES_E2E_SONDA_MS ?? 8000);
const RUN = String(Date.now() % 1_000_000).padStart(6, "0");
const PN = "PN-071";
const WABA = "WABA-071";
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });

let cookie = "";
let total = 0;
let fallos = 0;
let nMensaje = 0;

function ok(nombre, cond, extra = "") {
  total++;
  if (cond) console.log(`  OK  ${nombre}`);
  else {
    fallos++;
    console.log(`  FAIL ${nombre}${extra ? ` — ${extra}` : ""}`);
  }
}

async function api(ruta, opts = {}) {
  const res = await fetch(`${BASE}${ruta}`, {
    ...opts,
    headers: {
      "content-type": "application/json",
      origin: BASE, // Better Auth valida Origin en sus rutas
      ...(cookie ? { cookie } : {}),
      ...(opts.headers ?? {}),
    },
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  if (setCookie.length) cookie = setCookie.map((c) => c.split(";")[0]).join("; ");
  let json = null;
  try {
    json = await res.clone().json();
  } catch {}
  return { res, json };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Espera a que algo ocurra. Devuelve el valor de `cond`, o `null` si se acabó el tiempo. */
async function hasta(cond, ms = 15000, paso = 300) {
  const fin = Date.now() + ms;
  for (;;) {
    const v = await cond();
    if (v) return v;
    if (Date.now() > fin) return null;
    await sleep(paso);
  }
}

const telefono = (n) => `52155${RUN}${String(n).padStart(2, "0")}`;
const nombreDe = (n) => `Cliente 071 ${RUN}-${n}`;
const conversaciones = async () => (await api("/api/conversations")).json?.conversations ?? [];
const convDe = (n, ms) => hasta(async () => (await conversaciones()).find((c) => c.contact.name === nombreDe(n)), ms);

/** Un WhatsApp entrante del cliente `n`. Cada caso usa un `n` distinto. */
async function entranteWa(n, text = "Hola, quiero información") {
  nMensaje++;
  return api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: JSON.stringify({
      phoneNumberId: PN,
      from: telefono(n),
      name: nombreDe(n),
      text,
      waMessageId: `wamid.071.${RUN}.${nMensaje}`,
    }),
  });
}

/** 072 — solo quien tiene el hilo puede escribir en él. Tomarlo puede chocar con el reparto (409): se repite. */
async function asumir(conversationId) {
  let r;
  for (let intento = 0; intento < 8; intento++) {
    const hilo = (await conversaciones()).find((c) => c.id === conversationId);
    r = await api(`/api/conversations/${conversationId}/trabajo`, {
      method: "POST",
      body: JSON.stringify({ accion: "asumir", version: hilo?.trabajo?.version ?? 0 }),
    });
    if (r.res.status !== 409) break;
    await sleep(300);
  }
  return r;
}

async function responderComoOperador(conversationId, text) {
  await asumir(conversationId);
  return api(`/api/conversations/${conversationId}/messages`, { method: "POST", body: JSON.stringify({ text }) });
}

/** Ningún despacho vivo: el turno anterior ya terminó y no se cuela en el caso siguiente. */
const sinDespachosVivos = (ms = 30000) =>
  hasta(async () => {
    const [f] = await sql`select count(*)::int as n from dispatch where status in ('pendiente','en_vuelo')`;
    return f.n === 0;
  }, ms);
```

Y al final de cada guion:

```js
console.log(`\n${total - fallos}/${total} comprobaciones OK`);
await sql.end();
process.exit(fallos ? 1 : 0);
```

### Reglas de los dos guiones

- **Leen del entorno** `APP_BASE_URL`, `BOT_API_KEY`, `VITALES_TOKEN`,
  `DATABASE_URL`, `VITALES_E2E_ESPERA_MS` y `VITALES_E2E_SONDA_MS`. Ninguno
  lleva un puerto escrito.
- **Cada comprobación empieza por su etiqueta**:
  `ok("A4.1 el interruptor apagado pone Agente en 503", …)`.
- **Entran con la cuenta `e2e@vocero.test`**, contraseña `password-e2e-123`:
  `POST /api/auth/sign-up/email` con `{ email, password, name }` y, si no
  responde 2xx (la cuenta ya existe), `POST /api/auth/sign-in/email` con
  `{ email, password }`.
- **WhatsApp**: `PUT /api/settings/whatsapp` con
  `{ wabaId: "WABA-071", phoneNumberId: "PN-071", token: "tok-071" }`.
  **Primero** `DELETE /api/dev/wa-mock/outbox` y **después** la conexión: ese
  `DELETE` borra todo el estado del mock, también el webhook del número.
- **El operador toma el hilo antes de escribir** (072): usa siempre
  `responderComoOperador`. Un `POST …/messages` sin tomar el hilo responde
  403.
- **Un `n` distinto por caso** en `entranteWa(n)` y `convDe(n)`. El contacto
  de la prueba es `5210000007100`: no lo uses para nada más.
- **SQL solo para lo que la tarea dice**, con el `sql` de los atajos. Las
  fechas, siempre `(now() at time zone 'utc')`.
- **Se pueden repetir**: cada guion corre en verde dos veces seguidas sobre
  la misma base. Por eso empiezan por el «punto de partida» de T16 y ninguna
  comprobación espera un conteo absoluto: compara el antes y el después.
- **Un caso no empieza con el turno anterior a medias**: tras cada entrante
  que el cerebro contesta, `await sinDespachosVivos()`.
- **Al terminar** (en `finally`, y cada paso en su propio `try`, para que un
  fallo no impida los demás): `responder = "todas"`, `modo = "ok"`,
  `salud = "ok"`, `lentoMs = 3000`; `DELETE /api/settings/ai`;
  `update meta_credentials set status = 'connected'`;
  `delete from webhook_event where id like 'wh_071_%'`; Meta como al
  principio (`sembrar({ overridesDeNumero: { "PN-071": null }, suscripciones: { "WABA-071": { overrideCallbackUri: null } } })`
  y `POST /api/settings/webhook`); el interruptor del Agente **apagado**
  (`apagarAgente(api)`); `await cerebro.apagar()`.
- **No llames a `GET /api/dev/wa-mock/webhooks`**: su respuesta lleva el
  token de verificación del webhook y acabaría en el registro.

El cerebro falso se levanta con
`const cerebro = await levantarCerebroFalso({ base: BASE, botKey: BOT_KEY, url: urlDelDespacho() })`
y se controla desde el guion, mientras la app corre:

| Campo | Valores | Efecto |
|---|---|---|
| `cerebro.estado.modo` | `"ok"`, `"500"`, `"422"`, `"lento"`, `"colgado"` (son **textos**) | cómo acusa el despacho |
| `cerebro.estado.lentoMs` | número (3000 por omisión) | cuánto tarda en acusar con `"lento"` |
| `cerebro.estado.salud` | `"ok"`, `"503"`, `"colgada"` | qué dice su `/health` |
| `cerebro.estado.responder` | `"todas"`, `"prueba"`, `"ninguna"` | a qué conversaciones contesta |
| `cerebro.estado.recibidos` | arreglo | lo que le llegó |

**Por qué `"422"` y no `"500"` en los casos de rechazo.** Un 500 se
reintenta: 3 intentos con esperas de 1 s y 4 s que solo recoge el barrido de
2 s, así que el despacho caduca entre 7 y 9 s después, justo alrededor del
límite de 8 s de la prueba. Un 422 no se reintenta
(`clasificarRespuesta` en `src/server/brains/contract.ts`): el despacho
caduca al primer intento y el traspaso por `error` queda puesto de
inmediato. Los guiones usan `"422"` para que el resultado no dependa del
reloj.

- [ ] **T16** · Guion principal, parte 1: preparación y señales. *Necesita: Q04* [AC2–AC7]
  - **Archivos**: `scripts/e2e-vitales.mjs` (nuevo).
  - **Atajos propios**:
    - `senal(nombre, llave = LLAVE)`: `GET /api/vitales/<nombre>` con
      `Authorization: Bearer` (sin cabecera si `llave` es `null`); devuelve
      `{ status, json, texto }`.
    - `esperarSenal(nombre, cond, ms = 20000)`: sondea con `hasta` hasta
      que `cond(json, status)` sea verdadero; devuelve el último
      `{ status, json }` o `null`.
    - `envejecerDespachos()`:
      ```js
      await sql`update dispatch set updated_at = (now() at time zone 'utc') - interval '16 minutes'
                where status in ('entregado','caducado_a_humano','descartado')`;
      ```
  - **Comprobaciones, en este orden**
    1. **Preparación.** Registro o inicio de sesión, WhatsApp y cerebro
       falso con `responder: "todas"`. Después, el **punto de partida**: lo
       que dejó una corrida anterior no puede colorear esta.
       - `A0.0` `await sinDespachosVivos()` devuelve verdadero.
       - `envejecerDespachos()`.
       - ```js
         await sql`update conversation set last_inbound_at = (now() at time zone 'utc') - interval '25 hours'
                   where is_test = false and handoff_reason = 'error'`;
         await sql`update webhook_event set updated_at = (now() at time zone 'utc') - interval '25 hours'
                   where status = 'agotado'`;
         ```
       - `encenderAgente(api)`.

       Lo único que no se puede reiniciar es el registro de llamadas a la
       IA, que vive en la memoria de la app: de eso se ocupa `A4.4`.
    2. **Protección (AC2).**
       - `A2.1` sin cabecera → 401.
       - `A2.2` con la llave `x` → 401.
       - `A2.3` `/api/vitales/otra` con la llave buena → 404.
       - `A2.4` `GET /api/health` → `features.vitales === true`.
       - `A2.5` el texto de las tres señales no contiene el valor de
         `VITALES_TOKEN` ni la cadena `521` seguida de 10 dígitos.
    3. **Todo sano.** `A0.1` las tres señales responden 200 con
       `aplica: true`.
    4. **Agente (AC4).** Hasta `A4.4` **no mandes ningún entrante con
       `modo = "ok"`**: una respuesta buena de la IA apagaría `A4.4`.
       - `A4.1` `apagarAgente(api)` → `agente` 503 y el motivo contiene «el
         Agente está apagado». `encenderAgente(api)` → 200.
       - `A4.2` `cerebro.estado.salud = "503"` → en 20 s o menos (la caché
         del `/health` dura 15 s) `agente` 503 y el motivo contiene «el
         cerebro no responde». De vuelta a `"ok"` → 200.
       - `A4.3` `envejecerDespachos()`, `cerebro.estado.modo = "422"` y
         `entranteWa(1)` → `agente` 503 y el motivo contiene «el cerebro
         rechaza los mensajes». Guarda esa conversación (`convDe(1)`): la
         usa el paso 5. Vuelve a `modo = "ok"`.
       - `A4.4` IA sin saldo. `PUT /api/settings/ai` con
         `{ provider: "openai_compatible", baseUrl: "<APP_BASE_URL>/api/dev/ai-mock", model: "mock/agente", token: "tok-071-<RUN>-sin-saldo" }`
         (el preset de OpenRouter apunta al OpenRouter real: no lo uses). El
         ai-mock responde 402 a una llave que termina en `-sin-saldo`
         (`src/server/dev/ai-mock.ts`). Con `modo = "ok"` y
         `responder = "todas"`, manda 3 entrantes (`n` = 2, 3 y 4), **uno a
         la vez**, con `await sinDespachosVivos()` entre uno y otro. El
         cerebro falso contesta un eco cuando no puede pensar: los
         despachos se entregan igual. Espera a que
         `conteos.fallosIa ≥ 3`. Entonces:
         - si en 5 s el motivo de `agente` contiene «la IA del cerebro
           falla» → `ok("A4.4 tres fallos de IA sin un éxito ponen Agente en 503", status === 503)`;
         - si no lo contiene, es que hay un éxito de IA de otra corrida en
           los últimos 15 minutos (la regla pide cero éxitos):
           `ok("A4.4 (saltada: hay éxitos de IA recientes)", true)`. Q05
           exige que en la primera vuelta **no** se salte.

         Después, **siempre**: `DELETE /api/settings/ai` (la IA vuelve a la
         del entorno, que es el ai-mock con una llave buena),
         `entranteWa(5)`, `await sinDespachosVivos()` y
         `A4.5` `agente` vuelve a 200: un éxito de IA apaga la causa.
    5. **El agente se rindió (AC6).**
       - Primero limpia: `responderComoOperador(<conversación de A4.3>, "Ya te atiendo")`.
         Esa conversación quedó traspasada por `error`. Después toma la
         base del caso: `base = conteos.sinRespuestaHumana` de `esperando`.
       - `modo = "422"`, `entranteWa(6)` y espera a que `convDe(6)` traiga
         `handoffReason === "error"`.
       - `A6.1` justo entonces, antes de que pase `ESPERA`, el conteo sigue
         en `base`: todavía hay tiempo de contestar.
       - `A6.2` en `ESPERA + 10000` ms o menos → `esperando` 503 con el
         conteo en `base + 1`.
       - `A6.3` `responderComoOperador(<esa conversación>, "Hola, soy del equipo")`
         → el conteo vuelve a `base`. Tomar el hilo no cambia el motivo del
         traspaso: sigue siendo `error`. Guarda el mensaje del operador:
         ```js
         const [m] = await sql`select id, status from message
           where conversation_id = ${conv.id} and direction = 'out' and ai_generated = false
           order by created_at desc limit 1`;
         ```
       - `A6.4` `update message set origin = 'automatico' where id = ${m.id}`
         → el conteo sube a `base + 1` (un envío automático no le contesta
         a nadie). Devuélvelo a `'operator'` → vuelve a `base`.
       - `A6.5` `update message set status = 'failed' where id = ${m.id}` →
         `base + 1`. Devuélvelo a `m.status` → `base`.
       - `A6.6` déjalo otra vez en `'automatico'` (`base + 1`) y mueve
         `last_inbound_at` de la conversación a
         `(now() at time zone 'utc') - interval '25 hours'` → `base`:
         pasadas 24 h ya no suena. Devuelve el mensaje a `'operator'`.
       - Vuelve a `modo = "ok"`.
    6. **Despacho atascado y silencio (AC5).**
       - `A5.1` `modo = "lento"` con `lentoMs = 10000` y `entranteWa(7)` →
         antes de que el cerebro acuse, `esperando` 503 con
         `conteos.despachosAtascados ≥ 1`. (La entrega se corta a los 20 s:
         10 s caben.)
       - `A5.2` cuando el despacho se entrega (`sinDespachosVivos()`) →
         `despachosAtascados` vuelve a 0. `modo = "ok"`, `lentoMs = 3000`.
       - `A5.3` `responder = "ninguna"` y `entranteWa(8, "gracias")`: el
         despacho se entrega y nadie contesta. Tras `ESPERA + 2000` ms,
         `sinRespuestaHumana` no subió. Vuelve a `responder = "todas"`.
    7. **Lo que nunca cuenta (AC7).**
       - `A7.1` `entranteWa(9, "quiero un asesor")`: el cerebro falso
         traspasa con motivo `cliente`. Tras `ESPERA + 2000` ms,
         `sinRespuestaHumana` no subió.
       - `A7.2` un contacto «sin agente». **Antes** de que exista su
         conversación, créalo en pausa:
         `POST /api/contacts/import` con
         `{ contacts: [{ name: nombreDe(10), phone: telefono(10) }], aiPaused: true }`.
         Después `entranteWa(10)` y, tras `ESPERA + 2000` ms: ni
         `sinRespuestaHumana` ni `despachosAtascados` subieron, y
         `cerebro.estado.recibidos.length` no cambió.
    8. **Entrada (AC3).** `WEBHOOK_RETRY_FAST=1` ya está en el entorno. El
       contador de `POST /api/dev/webhook-fallo` es **global**: mientras
       esté armado no puede entrar ningún otro evento, así que cada caso
       empieza con `await sinDespachosVivos()` y manda un solo entrante.
       - `A3.1` `POST /api/dev/webhook-fallo` con `{ "veces": 6 }` y
         `entranteWa(11)` → `entrada` 503 con `conteos.agotados24h` uno más
         que antes.
       - `A3.2` `POST /api/settings/webhook/eventos` con
         `{ "accion": "reintentar" }` → el conteo vuelve al de antes. Espera
         a que el evento recuperado termine su turno: `convDe(11)` existe y
         `sinDespachosVivos()`.
       - `A3.3` otro agotado igual (`entranteWa(12)`), y por SQL
         `update webhook_event set updated_at = (now() at time zone 'utc') - interval '25 hours' where status = 'agotado'`
         → `entrada` 200: un agotado viejo ya no colorea. Después
         reinténtalo y espera su turno, como en `A3.2`.
       - `A3.4` un pendiente viejo. Por SQL, inserta una fila de
         `webhook_event` copiando una existente, con
         ``id = `wh_071_${RUN}` ``, otra `huella` (es única),
         `status = 'pendiente'`, `created_at` de hace 20 minutos y
         `not_before` un día adelante, para que el barrido no la tome (lee
         `webhookEvent` en `src/lib/db/schema.ts` para las columnas
         obligatorias) → `conteos.pendientesViejos` uno más que antes.
         Borra la fila → vuelve al de antes.
  - **Hecho cuando**: con la app arrancada (Q01, paso 8),
    `node --env-file=.env.e2e-071 scripts/e2e-vitales.mjs` termina en
    `N/N comprobaciones OK` y salida 0, y lo mismo una segunda vez seguida.
  - **Commit**: `test(071): guion E2E de las señales`

- [ ] **T17** · Guion principal, parte 2: el chequeo. *Necesita: T16* [AC7–AC10, AC12, AC13]
  - **Archivos**: `scripts/e2e-vitales.mjs`.
  - **Atajos propios**:
    - `chequeo()`: `POST /api/vitales/chequeo` con la llave; devuelve
      `{ status, json }` y guarda el texto de cada respuesta en un arreglo
      (lo usa `W6`).
    - `linea(json, nombre)`: la comprobación con ese nombre.
    - `sembrar(body)`: `POST /api/dev/wa-mock/revisar` (mira
      `scripts/e2e-revisar-meta.mjs`).
    - `restaurarMeta()`:
      `sembrar({ overridesDeNumero: { "PN-071": null }, suscripciones: { "WABA-071": { overrideCallbackUri: null } } })`
      y `POST /api/settings/webhook`.
    - `pruebas()`: los despachos de `cerebro.estado.recibidos` con
      `evento.conversation.test === true` y sin `evento.type`.
  - **Comprobaciones, a continuación de las de T16**
    1. **Sano (AC8).** Con `responder = "todas"`:
       - `A8.1` `chequeo()` → 200, `ok: true`, 6 comprobaciones con los
         nombres del [contrato](contracts/vitales.md) y `resumen` igual a
         «todo bien (6 comprobaciones)». Si alguna sale en `falla` aquí, es
         que un paso de T16 no dejó las cosas como las encontró: arregla
         ese paso, no este.
       - `A8.2` «Prueba con el cerebro» es `ok` «el cerebro contestó» y el
         chequeo tardó menos de 60 s (`fin − inicio`).
    2. **Aislamiento (AC10).**
       - `A10.1` `GET /api/dev/wa-mock/outbox` no tiene ningún envío a
         `5210000007100` **ni** a `520000007100` (al enviar, el `521` se
         normaliza a `52`: `normalizeMx` en `src/lib/meta/client.ts`).
       - `A10.2` por SQL, hay **una** conversación `is_test` del contacto
         con `wa_identity = '5210000007100'`.
       - `A10.3` `GET /api/contacts?q=Chequeo` no trae ningún contacto
         «Chequeo vital» (está archivado, y la lista no muestra archivados).
       - `A10.4` un segundo `chequeo()`: sigue habiendo **una** conversación
         de prueba, con otro id, y el cerebro recibió un aviso
         `conversation.deleted` con el id de la anterior.
    3. **Tráfico (AC7).**
       - `A7.3` el número del motivo de «Tráfico» es igual al que da la
         misma cuenta por SQL (entrantes de 24 h, conversaciones que no son
         de prueba, canal `whatsapp`).
       - `A7.4` tras `entranteWa(13)`, `sinDespachosVivos()` y otro
         `chequeo()`, el número sube en 1: la conversación de prueba no
         cuenta, y el entrante real sí.
    4. **El cerebro falla (AC9, AC13).**
       - `A9.1` `responder = "ninguna"` → `ok: false`, «Prueba con el
         cerebro» `falla` «recibió el mensaje y no contestó en 8 s» y el
         `resumen` la nombra.
       - `A13.1` en ese chequeo el cerebro recibió despachos de **dos**
         conversaciones de prueba distintas: la prueba y su reintento.
       - `A9.2` `responder = "todas"` y `modo = "422"`. Toma antes los
         `conteos` de `agente` y `esperando`. `chequeo()` → `falla` «el
         cerebro no aceptó el mensaje». Tras `ESPERA + 2000` ms, los
         `conteos` de las dos señales **no subieron**: los despachos y los
         traspasos de una conversación de prueba no cuentan (AC7).
       - `A9.3` `modo = "ok"` y `apagarAgente(api)` → `falla` «el Agente
         está apagado» y `pruebas().length` no cambió. Enciéndelo.
    5. **Concurrencia (AC12).**
       - `A12.1` dos `chequeo()` a la vez (`Promise.all`) → un 200 y un 409
         con `error.code === "en_curso"`.
       - `A12.2` en ese par, `pruebas().length` subió en 1, no en 2.
       - `A12.3` con una corrida del Laboratorio en marcha
         (`POST /api/lab/runs`, sin cuerpo; devuelve `runId`), `chequeo()`
         → 200 con «Prueba con el cerebro» `ok`. Después sondea
         `GET /api/lab/runs/<runId>` cada 2 s, **hasta 600 s**, hasta que
         `run.status` deje de ser `running`: termina en `done`.
    6. **WhatsApp.** Tras cada caso, `restaurarMeta()`.
       - `W1` `ok` «token válido; los mensajes del número llegan a esta
         instancia».
       - `W2` `sembrar({ overridesDeNumero: { "PN-071": "https://otro.ejemplo/hook/x" } })`
         → `falla` y el motivo contiene «otro.ejemplo» y **no** contiene
         `/hook/x`.
       - `W3` número sin override y la cuenta hacia otro sitio:
         `sembrar({ overridesDeNumero: { "PN-071": null }, suscripciones: { "WABA-071": { overrideCallbackUri: "https://agencia.ejemplo/hook" } } })`
         → `no_aplica` con «agencia.ejemplo».
       - `W4` `sembrar({ overridesDeNumero: { "PN-071": null }, suscripciones: { "WABA-071": null } })`
         → `falla` «ninguna app está suscrita…».
       - `W5` por SQL, `update meta_credentials set status = 'reconnect_required'`
         → `falla` «WhatsApp pide reconectar». Devuélvelo a `'connected'`.
       - `W6` el texto de todos los chequeos del guion no contiene
         `tok-071`.
       - `W7` tras el último `restaurarMeta()`, «WhatsApp» vuelve a `ok`.
  - **Hecho cuando**: el guion completo termina en verde **dos veces
    seguidas** sobre la misma base.
  - **Commit**: `test(071): guion E2E del chequeo programado`

- [ ] **T18** · El script en vivo, el guion «apagado» y los comandos. *Necesita: T14, T17* [AC1, AC8, AC9, AC11, AC12, AC14]
  - **Archivos**: `scripts/e2e-vitales.mjs`,
    `scripts/e2e-vitales-apagado.mjs` (nuevo), `tests/e2e/us-vitales.md`
    (nuevo), `package.json`.
  - **Qué hacer**
    1. **En `e2e-vitales.mjs`, al final**, el script de la tarea. Levanta un
       Kuma falso en el propio guion (`createServer(...).listen(0)`, que
       guarda cada `req.url` y responde 200) y corre el script como proceso
       hijo con el atajo `correrScript(cambios)`:
       ```js
       const env = { ...process.env, PORT: new URL(BASE).port, VITALES_PUSH_URL: urlKuma, ...cambios };
       for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
       const hijo = spawn(process.execPath, ["scripts/vitales/ejecutar.mjs"], { env });
       ```
       Devuelve `{ codigo, salida }` (stdout y stderr juntos). `urlKuma` es
       `http://127.0.0.1:<puerto>/api/push/kuma-secreto?status=up&msg=OK&ping=`.
       Para quitar una variable, pásala como `undefined`
       (`correrScript({ VITALES_PUSH_URL: undefined })`). Un «puerto
       cerrado» se consigue abriendo un servidor en `listen(0)`, leyendo su
       puerto y cerrándolo.
       - `S1` todo sano → el Kuma falso recibe `status=up` y un `msg` que
         empieza por «todo bien»; salida 0; 6 líneas con `✓` o `–`.
       - `S2` `responder = "ninguna"` → `status=down` y un `msg` que
         contiene «Prueba con el cerebro»; salida 1. Vuelve a `"todas"`.
       - `S3` sin `VITALES_PUSH_URL` → el Kuma falso no recibe nada; salida
         0 con todo sano.
       - `S4` sin `VITALES_TOKEN` → imprime «no configurado», salida 1 y la
         app no recibe ningún chequeo (`pruebas().length` no cambia).
       - `S5` con `PORT` en un puerto cerrado → `status=down` con «Vocero no
         responde al chequeo»; salida 1.
       - `S6` con `VITALES_PUSH_URL` en un puerto cerrado → imprime «No se
         pudo avisar a Kuma (127.0.0.1:<puerto>)», salida 1, en menos de
         30 s, y la salida **no** contiene `kuma-secreto`.
       - `S7` con un chequeo en marcha: pon `responder = "ninguna"` (ese
         chequeo dura unos 16 s), lanza `chequeo()` **sin** `await`, espera
         1 s y corre el script → imprime «Ya hay un chequeo en curso», sale
         con 1 y el Kuma falso no recibe nada. Espera a que el chequeo
         lanzado termine y vuelve a `responder = "todas"`.
    2. **`e2e-vitales-apagado.mjs <sin-llave|sin-cerebro>`**: no levanta
       cerebro. Entra y conecta WhatsApp igual que el otro.
       - `sin-llave` (app arrancada con `.env.e2e-071-sin-llave`):
         - `A1.1` `/api/vitales/agente` con cualquier llave → 404.
         - `A1.2` `POST /api/vitales/chequeo` → 404.
         - `A1.3` `features.vitales === false`.
         - `A1.4` `ejecutar.mjs` sin `VITALES_TOKEN` → «no configurado» y
           salida 1.
       - `sin-cerebro` (app arrancada con `.env.e2e-071-sin-cerebro`):
         - `A14.1` `agente` y `esperando` → 200 con `aplica: false` y un
           motivo que contiene «bandeja manual».
         - `A14.2` el chequeo → «Prueba con el cerebro» `no_aplica`.
         - `A14.3` `entrada` sigue aplicando: 200 con `aplica: true`.
    3. **`package.json`**, junto a los demás `test:e2e:*`:
       ```json
       "test:e2e:vitales": "node --env-file=.env scripts/e2e-vitales.mjs",
       "test:e2e:vitales-apagado": "node --env-file=.env scripts/e2e-vitales-apagado.mjs",
       ```
    4. **`tests/e2e/us-vitales.md`**: los mismos pasos en palabras, con sus
       etiquetas, como los demás `us-*.md`.
  - **Commit**: `test(071): el script en vivo y el guion con el módulo apagado`

- [ ] **Q05** · Los guiones en vivo. *Necesita: T16, T17, T18*
  Cada vuelta del guion principal tarda varios minutos. **El equipo tiene
  que seguir despierto**: un portátil con batería se duerme con la tapa
  cerrada aunque uses `caffeinate`, y el guion se queda a medias sin fallar.
  1. Base nueva (Q01, paso 6) y app arrancada con `E=.env.e2e-071` (paso 8).
  2. ```bash
     for i in 1 2; do node --env-file=.env.e2e-071 scripts/e2e-vitales.mjs > scratch/q05-vitales-$i.log 2>&1; echo "vuelta $i exit=$?"; tail -1 scratch/q05-vitales-$i.log; done
     cat scratch/q05-vitales-1.log scratch/q05-vitales-2.log | grep -c "FAIL"
     ```
     → dos `exit=0`, dos líneas `N/N comprobaciones OK` con el mismo `N`, y
     `0`.
  3. Cada etiqueta de la [trazabilidad](#trazabilidad) corrió:
     ```bash
     for e in A0.0 A0.1 A2.1 A2.2 A2.3 A2.4 A2.5 A3.1 A3.2 A3.3 A3.4 A4.1 A4.2 A4.3 A4.4 A4.5 A5.1 A5.2 A5.3 A6.1 A6.2 A6.3 A6.4 A6.5 A6.6 A7.1 A7.2 A7.3 A7.4 A8.1 A8.2 A9.1 A9.2 A9.3 A10.1 A10.2 A10.3 A10.4 A12.1 A12.2 A12.3 A13.1 W1 W2 W3 W4 W5 W6 W7 S1 S2 S3 S4 S5 S6 S7; do grep -q "OK  $e " scratch/q05-vitales-1.log || echo "falta $e"; done
     grep -c "A4.4 (saltada" scratch/q05-vitales-1.log
     ```
     → ningún `falta`, y `0`: en la primera vuelta `A4.4` corrió de verdad.
     En la segunda puede salir como «saltada».
  4. El registro de la app no lleva la llave:
     ```bash
     node --env-file=.env.e2e-071 -e 'const t=require("fs").readFileSync("scratch/app-071.log","utf8"); console.log(t.includes(process.env.VITALES_TOKEN) ? "LLAVE EN EL REGISTRO" : "limpio")'
     ```
     → `limpio`.
  5. Para la app (paso 9). Arráncala con `E=.env.e2e-071-sin-llave` y:
     ```bash
     node --env-file=.env.e2e-071-sin-llave scripts/e2e-vitales-apagado.mjs sin-llave > scratch/q05-sin-llave.log 2>&1; echo "exit=$?"; tail -1 scratch/q05-sin-llave.log
     for e in A1.1 A1.2 A1.3 A1.4; do grep -q "OK  $e " scratch/q05-sin-llave.log || echo "falta $e"; done
     ```
     → `exit=0`, `N/N comprobaciones OK` y ningún `falta`. Para la app.
  6. Arráncala con `E=.env.e2e-071-sin-cerebro` y:
     ```bash
     node --env-file=.env.e2e-071-sin-cerebro scripts/e2e-vitales-apagado.mjs sin-cerebro > scratch/q05-sin-cerebro.log 2>&1; echo "exit=$?"; tail -1 scratch/q05-sin-cerebro.log
     for e in A14.1 A14.2 A14.3; do grep -q "OK  $e " scratch/q05-sin-cerebro.log || echo "falta $e"; done
     ```
     → `exit=0`, `N/N comprobaciones OK` y ningún `falta`. Para la app.
  7. `git status --short` → vacío.

---

## Fase 7 · Cierre

- [ ] **T19** [P] · Guía de operación, mapas y changelog. *Necesita: Q05*
  - **Archivos**: `docs/chequeo-vital.md` (nuevo),
    `docs/coolify-self-hosting.md`, `AGENTS.md`, `CLAUDE.md`,
    `CHANGELOG.md`, `specs/README.md`.
  - **Qué hacer**
    1. `docs/chequeo-vital.md`, una guía para quien opera, sin código:
       1. Qué vigila cada monitor: la tabla de señales de la spec.
       2. Variables por instancia, y cómo generar y rotar `VITALES_TOKEN`
          (se cambia en Coolify **y** en los monitores de Kuma).
       3. Los monitores de Kuma con su configuración exacta: tipo, URL
          pública, cabecera `{"Authorization": "Bearer …"}` en «Headers»,
          intervalo de 60 s para Alcanzable y 120 s para las señales, 2
          reintentos, *Push* con latido de 9 h (32 400 s), nombres
          «Instancia · Señal», Telegram sí o no.
       4. La tarea programada de Coolify: contenedor `app`, comando
          `su-exec vocero node /app/vitales/ejecutar.mjs`, cron
          `0 4,12,18,22 * * *` en UTC o `0 7,13,17,23 * * *` en Bogotá,
          plazo de 600 s.
       5. Qué hacer cuando suena cada monitor: el primer paso y dónde
          mirar. Para «WhatsApp», la tarjeta «Revisar la conexión con Meta»
          de Ajustes → WhatsApp (074) dice lo mismo con más detalle.
       6. Pausar un monitor cuando el Agente se apaga a propósito (D10).
       7. El hueco aceptado: si cae el servidor de Coolify (D8).
    2. En `docs/coolify-self-hosting.md`, un párrafo que enlace la guía.
    3. En `AGENTS.md`, una fila `vitales/` en la tabla de `src/server/`
       (junto a `recordatorios/`), y en `CLAUDE.md` una fila «El chequeo
       vital y lo que lee Uptime Kuma» en el mapa del código.
    4. En `CHANGELOG.md`, la entrada de la 071 en «Sin publicar».
    5. En `specs/README.md`, la fila de la 071: «Construida y verificada en
       local; falta la puesta en marcha (O05 a O10)».
  - **Commit**: `docs(071): guía de operación, mapas del código y changelog`

- [ ] **Q06** · Verificación final. *Necesita: T19*
  1. `pnpm typecheck && pnpm lint && pnpm test` → salida 0, con 271
     archivos. Con la app parada, `pnpm build` → salida 0.
  2. Cada nombre de prueba de la [trazabilidad](#trazabilidad) existe:
     ```bash
     grep -o '`071 [^`]*`' specs/071-chequeo-vital/tasks.md | tr -d '`' | sort -u > scratch/q06-nombres.txt
     while read -r n; do grep -rqF "\"$n\"" tests/unit || echo "falta: $n"; done < scratch/q06-nombres.txt
     ```
     → sin salida.
  3. Q05 entera otra vez, sobre una base nueva → igual que entonces.
  4. Regresiones, como en Q01 (paso 10): primero con `g=selftest` y
     después con `g=revisar-meta`, cada uno con base nueva (paso 6), app
     arrancada (paso 8), este bloque y app parada (paso 9).
     ```bash
     g=selftest   # la segunda vez: g=revisar-meta
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     node --env-file=.env.e2e-071 scripts/e2e-$g.mjs > scratch/q06-$g.log 2>&1; echo "$g exit=$?"
     { tail -1 scratch/q06-$g.log; grep "FAIL" scratch/q06-$g.log; } | diff - scratch/071-base-$g.txt && echo "igual que la línea base"
     ```
     → las dos veces, `exit=0` e `igual que la línea base`: no rompimos el
     proxy de la IA, el despacho, el trabajo por hilo ni la revisión de
     Meta. Si la línea base de Q01 ya traía un `FAIL`, lo que se exige es
     que no haya ninguno nuevo.
  5. Los documentos enlazan a algo que existe:
     `test -f docs/chequeo-vital.md && grep -c "chequeo-vital.md" docs/coolify-self-hosting.md`
     → `1` o más.
  6. Ningún secreto en lo que se va a unir:
     ```bash
     git diff $(cat scratch/071-base.txt) --stat | tail -1
     git diff $(cat scratch/071-base.txt) | grep -c "^+.*\(BETTER_AUTH_SECRET\|ENCRYPTION_KEY\|VITALES_TOKEN\)=[A-Za-z0-9+/]\{16,\}"
     ```
     → el resumen de archivos, y `0`.
  7. Marca las casillas `T` y `Q` de este archivo y pon al día la línea de
     estado de arriba y la de [spec.md](spec.md). Un commit:
     `docs(071): casillas y estado`.

---

## Fase 8 · En vivo: Staging, luego Oral 10

Todo es del dueño, o del agente `deploy-ops` con su permiso escrito. Lo que
hay que saber antes:

- **Qué rama alimenta a quién.** Oral 10 despliega `codex/coolify-deploy`.
  Staging despliega `main`, y está parado para pruebas: nadie lo usa.
- **El despliegue es manual** en Coolify. Empujar una rama no despliega
  nada.
- **Las variables de Coolify solo llegan al contenedor porque T01 las puso
  en `docker-compose.coolify.yml`.**
- **En Coolify, toda instancia trae su Nea** (`docker-compose.coolify.yml`
  fija `BRAIN_DISPATCH_URL`). «Sin cerebro» (D10) solo pasa en instalaciones
  con `docker compose` propio.
- **El token de Coolify que usan los agentes no lee los registros ni la
  salida de las tareas programadas.** Lo que haya que leer ahí lo lee el
  dueño en la pantalla de Coolify; lo demás se comprueba desde fuera
  (`/api/health`, las señales y Kuma).
- **Oral 10 todavía tiene datos de prueba y no atiende pacientes reales.**
  Por eso la prueba con Nea de verdad se puede hacer ahí sin riesgo.

- [ ] **O05** · Unir la rama. *Necesita: Q06 y la aprobación escrita del dueño.*
  1. Une `071-chequeo-vital` a `codex/coolify-deploy` con un commit de
     unión. La 071 no trae migración: no hay números que renumerar.
  2. `pnpm typecheck && pnpm lint && pnpm test` sobre el resultado.
  3. Empuja `codex/coolify-deploy` a los dos remotos (`vocero` y `origin`),
     y lleva `main` al mismo commit, como se dejó el 26 de diciembre. Esto
     lo decide el dueño: es código, no documentos.

- [ ] **O06** · Ensayo en Staging. *Necesita: O05, O03*
  - Staging sirve para ensayar **la tubería**: el despliegue, las
    variables, la tarea programada y el *Push*. Si Staging no tiene WhatsApp
    conectado, las señales dirán «no aplica: sin WhatsApp conectado» y la
    prueba con Nea no correrá: es lo esperado, y esa parte se ve en O07.
  1. En Kuma, crea el monitor *Push* «Staging · Chequeo programado» (latido
     de 9 h, sin Telegram) y copia su URL.
  2. En Coolify, variables de runtime de Staging: `VITALES_TOKEN` (generado
     con `openssl rand -hex 24`) y `VITALES_PUSH_URL`.
  3. Despliega Staging y confirma el commit:
     `curl -s https://<staging>/api/health` → `commitVerified: true`, el
     commit de O05 y `features.vitales: true`.
  4. Desde fuera, con la llave:
     `curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer <llave>" https://<staging>/api/vitales/agente`
     → `200` o `503`; sin llave → `401`.
  5. Crea la tarea programada según `docs/chequeo-vital.md` y córrela a
     mano. En Kuma, «Staging · Chequeo programado» recibe un latido con su
     mensaje. Si Staging tiene WhatsApp conectado, la línea «Prueba con el
     cerebro» debe ser `ok`: si dice «no contestó», revisa si
     `ALLOWED_WA_IDS` de su Nea excluye el `5210000007100`.
  6. Crea los monitores HTTP «Staging · Entrada», «· Agente» y «· Clientes
     esperando», sin Telegram.
  7. Espera a la siguiente hora programada (07, 13, 17 o 23 h de Bogotá).
     Llega el *Push* antes de 5 minutos (SC-003).
  - **Evidencia**: horas y mensajes de Kuma en `seguimiento-oral-10.md`,
    sección «Staging».

- [ ] **O07** · Llevarlo a Oral 10. *Necesita: O06 y la aprobación del dueño.*
  1. **Antes de desplegar**, ejecuta las dos copias de Oral 10 a demanda,
     **una después de la otra**: PostgreSQL (`gydyauiw45koteovgk78he22`) y,
     cuando termine, media (`6dmefrx6bmjeg6s9cwqddhh3`).
  2. En Ajustes → WhatsApp de Oral 10, pulsa «Revisar la conexión con Meta»
     (074). Debe decir «Los mensajes de este número llegan a este CRM». Si
     dice otra cosa, arréglalo antes: la comprobación WhatsApp del chequeo
     dirá lo mismo.
  3. Monitor *Push* «Oral 10 · Chequeo programado» en Kuma, variables de
     runtime en Coolify (`VITALES_TOKEN` propio, distinto del de Staging, y
     `VITALES_PUSH_URL`) y despliegue manual. Confirma el commit y
     `features.vitales: true` en `/api/health`.
  4. Tarea programada y los tres monitores HTTP, **con Telegram**.
  5. Corre la tarea a mano. En Kuma llega *up*. **La línea «Prueba con el
     cerebro» es `ok`**: Nea de verdad contestó a la prueba. Si dice «no
     contestó», revisa `ALLOWED_WA_IDS`.
  6. En la bandeja de Oral 10 no aparece «Chequeo vital», y no salió ningún
     WhatsApp hacia el `5210000007100` (SC-006).
  7. Apaga el interruptor del Agente → «Oral 10 · Agente» rojo y Telegram
     en **5 minutos o menos** (SC-002). Enciéndelo → verde.
  - **Evidencia**: en `seguimiento-oral-10.md`, sección «Oral 10».

- [ ] **O08** · El primer día de Oral 10. *Necesita: O07* [SC-003]
  - Las cuatro ejecuciones del día (07, 13, 17 y 23 h) llegan a Kuma *up*.
  - Las tres señales en verde durante el día.
  - Por cada aviso: hora, monitor, motivo, si fue real y qué se hizo.
  - **Evidencia**: tabla del día en `seguimiento-oral-10.md`.

- [ ] **O09** · Una semana mirando falsas alarmas. *Necesita: O08* [SC-004]
  - Durante 7 días, registra en `seguimiento-oral-10.md` cada aviso de Kuma
    con: hora, monitor, motivo, ¿real o falso?, causa.
  - Cada **falsa alarma** abre una tarea nueva con lo observado. La 071 no
    se da por cerrada con una falsa alarma sin resolver.
  - «Clientes esperando» sigue sonando hasta 24 h cuando alguien cierra con
    «Finalizar» un hilo traspasado por error sin escribirle al cliente. Es
    lo decidido, **no una falsa alarma**
    ([research.md R17](research.md#r17--segunda-pasada-contra-el-código-27-de-diciembre)).
    Si pasa, anótalo como aviso real y di cómo se apagó: un mensaje de una
    persona, una plantilla enviada a mano o devolver el hilo a la IA.
  - Al terminar, resume: avisos reales, avisos falsos y tiempo medio hasta
    el aviso.

- [ ] **O10** · Tejas Trading. *Necesita: O09, y que Tejas vuelva a arrancar.*
  - Tejas está detenida desde el 4 de diciembre. Mientras siga así, esta
    tarea no aplica.
  - Cuando arranque: lo mismo que O07, con su propio `VITALES_TOKEN`.
  - Si su tráfico es bajo, pon `VITALES_MIN_ENTRANTES_24H=0`.
  - Tejas no tiene copias programadas: antes de desplegar, saca un volcado a
    mano.

---

## Estrategia de entrega

1. **Primero lo que no necesita código (US1).** Con O01 a O04, el dueño ya
   recibe un Telegram si una instancia se cae, y Kuma deja de compartir
   servidor con las apps. Se puede hacer **hoy**.
2. **Luego el código, de una vez** (fases 1 a 7): son 19 tareas pequeñas y
   no hay migración.
3. **El hito final es O09**: una semana de Oral 10 sin falsas alarmas.

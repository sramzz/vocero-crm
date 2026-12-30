# Tareas 077 — Correcciones del piloto de Oral 10

[Spec](spec.md) · [Plan, firmas y guion](plan.md) ·
[Contrato](contracts/correcciones-piloto.md) · [Encargo Nea](nea.md)

> **Estado (30 de diciembre de 2026): en producción en Oral 10 (`18b5660`, Nea `2.1.0-fork.5`); falta la prueba en vivo del dueño (O05).**
> Son **22 `T`, 7 `Q` y 5 `O`**. Las construyen y verifican agentes, sin una
> persona en el bucle: ninguna `Q` pide mirar la pantalla. Cada criterio de
> la spec tiene una prueba unitaria con nombre o una comprobación de guion
> con etiqueta ([Trazabilidad](#trazabilidad)).
>
> **Números de la Q07**: 258 archivos y 4150 pruebas unitarias (antes, 256 y
> 4098); `e2e-correcciones-piloto` 27/27, dos veces seguidas; `e2e-pwa` 37/37,
> con X1; `e2e-avisos-y-conexion` 24/24; `e2e-profesionales-cerebro`
> 28/28, dos veces; `e2e-profesionales-gestion` 75/75;
> `e2e-profesionales-sin-bandera` 79/79.
>
> **«Por comprobar» de [plan § 13](plan.md#13-riesgos-y-por-comprobar)**:
>
> - **1 y 2: el diseño no servía; se construyó el plan B.** El `POST` del
>   cliente de Better Auth responde 415 en Next (nota en
>   [plan § 6.2](plan.md#62-el-cambio)). Con el plan B, las dos filas `S2` están
>   en verde.
> - **3: confirmado.** `useSession()` en toda la app no rompe los avisos, la
>   banda ni los borradores.
> - **4: confirmado.** `page.clock` mueve el reloj del vigilante; las dos filas
>   `X4 tras 80 s…` están en verde.
> - **5, 6 y 7: sin comprobar aquí.** Son de producción o de Nea (O01, O02).
>
> **Lo que se hizo distinto de estas tareas**:
>
> - Hay tres commits de más: el del plan B (`fix(077): la sesión la renueva el
>   GET…`), el que hace que el guion resista una conexión cortada sin dejar la
>   cookie en su salida, y `fix(077): al volver la red siempre hay puesta al
>   día…` (nota en [plan § 7.3](plan.md#73-useevents); lo encontró
>   `e2e-avisos-y-conexion` en la Q07). Por el primero, el paso 4 de la Q04 da `0` en
>   `deferSessionRefresh: true` y `0` en `api.getSession(` fuera de
>   `session.ts`, y `sesion.test.ts` tiene 10 casos.
> - `e2e-borradores` **ya fallaba antes de la 077**: la caja de texto solo
>   aparece con el chat tomado, y ese guion no lo toma. Sigue igual (no es de
>   esta spec). Para no perder la cobertura se corrió una copia que primero toma
>   los dos chats: 21/21, antes y después. Por lo mismo, la sección
>   `borrador` del guion nuevo toma el chat.
> - Los guiones `avisos-y-conexion`, `pwa` y `borradores` no leen
>   `PLAYWRIGHT_CHROMIUM_EXECUTABLE`: `scratch/regresion-077.sh` los corre con un
>   preámbulo que lo pone.
> - `sesion` y `conexion` corren a la vez, al final del guion.
> - El `CHANGELOG` ya usaba «Nuevo» y «Arreglado»: las entradas van ahí, y no en
>   «Añadido» y «Corregido».
> - `grep -c '"077 '` da 3 en `profesionales-ofertas.test.ts`: dos casos y el
>   título de su grupo.

## Cómo leer esta lista

- **T·· = desarrollo. Q·· = verificación. O·· = operación** (el dueño, o el
  agente `deploy-ops` con su aprobación escrita). Cada `T` está cubierta por
  una `Q`. Quien hace una `T` no marca su `Q`.
- **«Necesita»**: lo que debe estar hecho antes de empezar. No hay ciclos.
- **[P]**: se puede **escribir** a la vez que las demás [P]; dos tareas [P]
  nunca tocan el mismo archivo. Ninguna tarea que arranca la app es [P]: el
  puerto 3260 y la base de pruebas son uno solo.
- **Entre corchetes**, los criterios de la [spec](spec.md#historias-y-criterios).
- **Dónde se trabaja**: en la rama `077-correcciones-piloto-oral10`, que
  crea quien orquesta desde `codex/coolify-deploy`. Sin ramas por tarea, sin
  PR, **sin `push`** (el `push` es de la O02).
- **Ritual de cada `T`**:
  1. Escribe primero la prueba y córrela: debe fallar. Guarda esa salida.
  2. Escribe el código hasta que pase.
  3. `pnpm typecheck && pnpm lint && pnpm test` en verde.
  4. **Un commit** con el mensaje exacto de la tarea, que termina con una
     línea en blanco y la línea `Co-Authored-By` de tu sesión. Solo los
     archivos de la tarea (`git add <archivos>`, nunca `git add -A`).
  5. Si no se pudo cerrar, no hagas commit: deja escrito qué falló.
- **Ritual de cada `Q`**: corre los comandos en orden. Cada uno dice qué
  debe salir. Si algo sale distinto, la `Q` está en rojo: anota el comando y
  su salida, y la `T` vuelve a quien la hizo.
- **Un archivo de pruebas suelto**: `pnpm test tests/unit/<archivo>.test.ts`,
  **sin `--`**.
- **`pnpm build` y `next dev` comparten `.next/`**: corre `pnpm build` con la
  app parada.
- **Un guion que falla al iniciar sesión con 429** chocó con el límite de
  inicios (10 cada 10 minutos por IP, en memoria): reinicia la app y repite.
- **Las corridas largas se cuelgan si el equipo duerme.** Antes de Q01, Q06
  y Q07: `pmset -g batt | head -1` → debe decir `AC Power`.

### Reglas para todas las tareas

1. **No inventes firmas.** Nombres de funciones, tipos, textos y códigos de
   error están en [plan.md](plan.md) y en el
   [contrato](contracts/correcciones-piloto.md). Cópialos de ahí.
2. **Anclas, no números de línea.** Busca el código con `grep -n`.
3. **Las pruebas unitarias no usan Postgres.** Cada archivo ya trae sus
   simulacros: úsalos tal cual.
4. **Nombres de casos.** Los de la [trazabilidad](#trazabilidad) se llaman
   **exactamente** así: la Q07 los busca con `grep -F`.
5. **Sin migración.** Si descubres que necesitas una, **para y avisa**: no
   elijas número (la 078 usa la 0049 y la 079 la 0050).
6. **No toques**: `scripts/lib/profesionales-e2e.mjs`,
   `src/server/agenda/availability.ts`, `src/app/api/bot/availability/route.ts`,
   `src/lib/db/schema.ts`, nada de `drizzle/`, y nada del repositorio de Nea.
7. **Secretos**: nunca imprimas valores de `.env` ni de `.env.e2e-075`, ni
   una cookie, ni `BOT_API_KEY`. `.env*`, `scratch/`, `.tmp/` y
   `.dev-media/` están en `.gitignore`: nunca los añadas a un commit.
8. **El repositorio es público.** Nada de nombres de personas reales ni
   mensajes reales en el código, las pruebas o los documentos. Los datos de
   prueba son los de `DATOS` en `scripts/lib/profesionales-e2e.mjs`.
9. **Textos en pantalla**: en español, de «tú», copiados del plan.
10. **Un «por comprobar» que resulta falso** ([plan § 13](plan.md#13-riesgos-y-por-comprobar)):
    para y avisa antes de cambiar de plan.

## Entorno de pruebas

Es el de la 075: app en `http://localhost:3260`, base `vocero_075_e2e`, rol
`vocero_e2e_075`, archivo `.env.e2e-075` con secretos nuevos (no copia
ningún valor de `.env`). `guardias()` de la biblioteca exige ese nombre de
base, y por eso no hay un entorno propio de la 077.

- En esta copia **no existen** `.env.e2e-075` ni los ayudantes
  `scratch/*-075.*` (comprobado el 29 de diciembre): Q01 los crea.
- **El puerto 3260 y la base se comparten** con la 075 y con las specs
  078–080. Antes de arrancar: `lsof -tiTCP:3260 -sTCP:LISTEN | wc -l` → `0`.
  Si no, **no mates nada**: espera o avisa.
- Chromium de Playwright: `chromium-1248` y `chromium_headless_shell-1248`
  están en `~/Library/Caches/ms-playwright/`.

| Fase | App y base |
|---|---|
| 0 (Q01) | sí: línea base |
| 1 a 4 (T01–T15, Q02–Q05) | **no**: pruebas unitarias |
| 5 (T16–T20, Q06) | sí |
| 6 (Q07) | sí: todo junto y las regresiones |
| 7 (O01–O05) | Oral 10 |

## Orden y paralelismo

```text
Q01 ─┬─ T01 [P] ─ T02 ─┐
     ├─ T03 [P] ───────┴─ T04 ─ Q02 ─────────────────────┐
     ├─ T05 [P] ─ Q03 ───────────────────────────────────┤
     ├─ T06 [P] ─ T07 ─ T08 ─ T09 ─ T10 ─ Q04 ───────────┤
     ├─ T11 [P] ─ T12 ─ T13 (T06) ─ T14 ─┐               │
     └─ T15 [P] ─────────────────────────┴─ Q05 ─────────┤
                                                         │
Q02 ─ T16 ─ T17 (Q03) ─ T18 (Q04) ─ T19 (Q05) ─┐         │
Q05 ─ T20 ─────────────────────────────────────┴─ Q06 ─ T21 ─ Q07 ─ T22 ─ O02 ─ O04 ─ O05
O01 (el primer día, en paralelo) ───────────────────────────────────────────────┘
O03 (cuando el dueño quiera)
```

- **Tras Q01, a la vez:** T01, T03, T05, T06, T11, T15 (archivos distintos).
- T02 y T04 tocan `docs/openapi.json`: van en fila (T01 → T02 → T04).
- T06 a T10 comparten `tests/unit/sesion.test.ts`: en fila.
- T11 a T14 comparten `tests/unit/tiempo-real.test.ts` o
  `avisos-sistema.test.ts`: en fila.
- T16 a T19 escriben el mismo guion: en fila.

## Trazabilidad

Cada criterio → la prueba unitaria (archivo · nombre del caso) → la
comprobación del guion (sección · etiqueta) → las tareas. Los guiones:
`scripts/e2e-correcciones-piloto.mjs` salvo X1, que vive en
`scripts/e2e-pwa.mjs`.

| Criterio | Prueba unitaria | Guion | Tareas |
|---|---|---|---|
| A1 | `profesionales-contexto.test.ts` · `077 A1 cada servicio dice su especialidad, o null`<br>`profesionales-contexto.test.ts` · `077 A1 A2 el OpenAPI declara especialidad y ofertaVigente` | `cerebro` · `A1 cada servicio del contexto trae especialidad` | T01, T02, T16 |
| A2 | `profesionales-contexto.test.ts` · `077 A2 ofertaVigenteDe: el servicio de las horas ofrecidas`<br>· `077 A2 ofertaVigenteDe: null sin horas, sin servicio, con el servicio inactivo o con horas pasadas`<br>· `077 A2 el contexto trae ofertaVigente cuando recibe la conversación`<br>· `077 A2 sin conversación, o si la oferta no se puede leer, la llave falta` | `cerebro` · `A2 sin horas ofrecidas ofertaVigente es null`<br>`cerebro` · `A2 tras ofrecer Diseño de sonrisa el contexto lo dice`<br>`cerebro` · `A2 después de reservar ofertaVigente vuelve a null` | T02, T16 |
| A3 | `profesionales-ofertas.test.ts` · `077 A3 esDeOtroServicio: solo con los dos ids y distintos`<br>`profesionales-reserva.test.ts` · `077 A3 un servicio distinto del de la oferta no reserva: servicio_distinto`<br>`profesionales-bot-bookings.test.ts` · `077 A3 la ruta pasa servicioId como servicioEsperado, y nada más del cuerpo`<br>· `077 A3 servicio_distinto responde 409 con las horas ofrecidas`<br>· `077 A3 A4 el OpenAPI declara servicioId al reservar y servicio_distinto` | `cerebro` · `A3 reservar con otro servicio responde 409 servicio_distinto`<br>`cerebro` · `A3 el 409 no crea cita ni cambia la oferta`<br>`cerebro` · `A3 un servicioId inventado también es 409 servicio_distinto` | T03, T04, T16 |
| A4 | `profesionales-ofertas.test.ts` · `077 A4 leerServicioEsperado: vacío, espacios o lo que no es texto cuenta como ausente`<br>`profesionales-reserva.test.ts` · `077 A4 con el mismo servicio, o sin decirlo, reserva como hoy`<br>· `077 A4 si la oferta no recuerda servicio, no se compara`<br>`profesionales-bot-bookings.test.ts` · `077 A4 un servicioId que no es texto llega como null y no es un 422` | `cerebro` · `A4 con el mismo servicio reserva y la cita queda con ese tipo`<br>`cerebro` · `A4 sin servicioId reserva como hoy`<br>`cerebro` · `A4 un servicioId vacío cuenta como ausente` | T03, T04, T16 |
| A5 | `profesionales-contexto.test.ts` · `077 A5 con el modo apagado no hay ofertaVigente ni se lee la oferta`<br>`profesionales-reserva.test.ts` · `077 A5 con el modo apagado el servicio esperado se ignora` | `cerebro` · `A5 con el interruptor apagado el contexto no trae ofertaVigente ni especialidad`<br>`cerebro` · `A5 con el interruptor apagado servicioId se ignora`<br>regresión: `e2e-profesionales-sin-bandera` | T02, T03, T16 |
| B1 | `filtros-bandeja.test.ts` · `077 B1 el texto bajo «Sin asignar» dice qué muestra` | `bandeja` · `B1 bajo «Sin asignar» se lee qué muestra` | T05, T17 |
| B2 | `filtros-bandeja.test.ts` · `077 B2 qué entra en «Sin asignar»` | — (regla pura) | T05 |
| X1 | `pwa.test.ts` · `077 X1 la página sin conexión reintenta sola` | `e2e-pwa` · `X1 al volver la red la página se recarga sola, sin tocar nada (20 s)` | T15, T20 |
| X2 | `avisos-sistema.test.ts` · `077 X2 bandaVisible: sin red se ve ya; con red, a los 4 s`<br>· `077 X2 la banda siempre trae «Reintentar ahora»` | `conexion` · `X2 con «Sin internet» la banda trae «Reintentar ahora»`<br>`conexion` · `X2 el botón quita la banda si el tiempo real funciona` | T11, T14, T19 |
| X3 | `avisos-sistema.test.ts` · `077 X3 bandaVisible: sin caída no hay banda, diga lo que diga el navegador`<br>`tiempo-real.test.ts` · `077 X3 X4 el servidor manda TRAMA_LATIDO` | `conexion` · `X3 la banda se va sola aunque el navegador siga diciendo que no hay red (30 s)` | T11, T12, T13, T19 |
| X4 | `tiempo-real.test.ts` · `077 X4 canalMudo: 70 s sin señal, ni uno menos`<br>· `077 X4 el latido es comentario y evento a la vez`<br>· `077 X4 X5 useEvents vigila el silencio y sondea el 401` | `conexion` · `X4 el latido llega a la página como evento ping (35 s)`<br>`conexion` · `X4 tras 80 s sin señales la página abre otra conexión y relee la lista`<br>`conexion` · `X4 la conexión nueva queda abierta y sin banda` | T11, T12, T13, T19 |
| X5 | `tiempo-real.test.ts` · `077 X5 estadoDelCanal: devuelve el estado y cierra; sin respuesta, null`<br>`sesion.test.ts` · `077 X5 salirPorSesionVencida navega a /login una sola vez, y nunca desde /login`<br>· `077 X5 un 401 de la bandeja sale a iniciar sesión` | `sesion` · `X5 con la sesión vencida la página lleva sola a iniciar sesión (90 s)` | T06, T09, T11, T13, T18 |
| X6 | — (ya existe: `borradores.test.ts`) | `borrador` · `X6 lo escrito a medias sigue ahí después de recargar` | T17 |
| S1 | `sesion.test.ts` · `077 S1 la sesión dura 30 días y se renueva como mucho una vez al día` | `sesion` · `S1 la cookie y la sesión duran 30 días` | T07, T18 |
| S2 | `sesion.test.ts` · `077 S2 el navegador pregunta por la sesión cada hora y al volver a la ventana` | `sesion` · `S2 una lectura del servidor no alarga la sesión`<br>`sesion` · `S2 al cargar la app el navegador renueva la sesión y recibe la cookie` | T07, T08, T18 |
| S3 | `sesion.test.ts` · `077 S3 marcar, saber y olvidar que hubo una sesión`<br>· `077 S3 S4 el aviso sale solo si hubo sesión y ya no hay`<br>· `077 S3 la pantalla de inicio muestra el aviso con lo que dice el servidor` | `sesion` · `S3 si la sesión ya no vale, la pantalla de inicio lo dice` | T06, T10, T18 |
| S4 | `sesion.test.ts` · `077 S4 un almacén que lanza no rompe nada`<br>· `077 S4 cerrar sesión olvida la marca` | `sesion` · `S4 un navegador que nunca entró no ve el aviso`<br>`sesion` · `S4 después de «Cerrar sesión» no hay aviso` | T06, T09, T18 |
| U1 | — (dato del negocio) | O03, paso 4 (`GET /api/agent/profile`) | O03 |
| N1–N8 | las de [nea.md](nea.md), en el repositorio de Nea | O05 (en vivo) | O01, O04, O05 |

Regresiones que deben seguir como en la línea base de Q01:
`e2e-avisos-y-conexion`, `e2e-pwa`, `e2e-borradores`,
`e2e-profesionales-cerebro` (dos veces), `e2e-profesionales-gestion` y
`e2e-profesionales-sin-bandera`.

## Lo que no cubre ninguna prueba automática

Lo de [plan § 15](plan.md#15-lo-que-ninguna-prueba-automática-cubre): que
el modelo de verdad elija bien el servicio y respete el trato (O05), un
corte de red real en el equipo del dueño, los 30 días de verdad, y cómo se
ven el aviso, la banda y la página sin conexión.

---

## Fase 0 · Entorno

- [x] **Q01** · Entorno de verificación y línea base. *Necesita: —*
  1. `git branch --show-current` → `077-correcciones-piloto-oral10`.
     `git status --short` → vacío. `git rev-parse HEAD > scratch/077-base.txt`
     (crea `scratch/` si falta: `mkdir -p scratch .tmp`).
  2. `test -d node_modules || pnpm install --frozen-lockfile` → sale 0.
  3. `pg_isready -h 127.0.0.1 -p 5432` → `127.0.0.1:5432 - accepting connections`.
     `pmset -g batt | head -1` → contiene `AC Power`.
     `lsof -tiTCP:3260 -sTCP:LISTEN | wc -l` → `0`.
  4. **El entorno de la 075.** Si `.env.e2e-075` no existe, sigue **al pie de
     la letra** los pasos 4, 5 y 6 de la Q01 de
     [075/tasks.md](../075-agenda-por-profesional/tasks.md) (crean
     `scratch/preparar-e2e-075.mjs`, `.env.e2e-075` y los ayudantes
     `url-075.sh`, `base-075.sh`, `app-075.sh`, `parar-075.sh`,
     `correr-075.sh`). Si ya existe, no lo regeneres. Después:
     `grep -c "" .env.e2e-075` → `24`;
     `grep -c "^PROFESIONALES=on$" .env.e2e-075` → `1`;
     `git check-ignore -q .env.e2e-075 && echo ignorado` → `ignorado`.
  5. Crea `scratch/regresion-077.sh`:

     ```bash
     #!/bin/sh
     # Uso: sh scratch/regresion-077.sh <prefijo>   (q01, q07)
     # Corre los guiones de regresión, cada grupo sobre su base nueva.
     # Deja scratch/<prefijo>-<guion>.log y scratch/<prefijo>-<guion>.fallos
     cd "$(dirname "$0")/.." || exit 1
     export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
     P="$1"; mkdir -p .tmp
     [ "$(lsof -tiTCP:3260 -sTCP:LISTEN | wc -l | tr -d ' ')" = 0 ] || { echo "el puerto 3260 está ocupado: no sigo"; exit 1; }
     anotar() { # <nombre> <salida del guion> <log>
       echo "$1 exit=$2 $(tail -1 "$3")"
       grep -E "^  (FAIL|FALLA)" "$3" | sort > "scratch/$P-$1.fallos"
     }
     # 1. Los tres guiones de antes de la 075: cada uno sobre una base sin organización.
     for G in avisos-y-conexion pwa borradores; do
       B=vocero_075_r_$(echo $G | tr - _)
       sh scratch/base-075.sh $B > /dev/null
       sh scratch/app-075.sh scratch/app-$P-$G.log $B > /dev/null
       node --env-file=.env.e2e-075 scripts/e2e-$G.mjs > scratch/$P-$G.log 2>&1
       anotar $G $? scratch/$P-$G.log
       sh scratch/parar-075.sh > /dev/null; sleep 2
     done
     # 2. El cerebro de la 075, dos veces sobre la misma base.
     sh scratch/base-075.sh > /dev/null
     sh scratch/app-075.sh scratch/app-$P-cerebro.log > /dev/null
     for n in 1 2; do
       node --env-file=.env.e2e-075 scripts/e2e-profesionales-cerebro.mjs > scratch/$P-cerebro-$n.log 2>&1
       anotar cerebro-$n $? scratch/$P-cerebro-$n.log
     done
     sh scratch/parar-075.sh > /dev/null; sleep 2
     # 3. Gestión y, sobre SU base, la bandera apagada.
     sh scratch/base-075.sh > /dev/null
     sh scratch/app-075.sh scratch/app-$P-gestion.log > /dev/null
     node --env-file=.env.e2e-075 scripts/e2e-profesionales-gestion.mjs > scratch/$P-gestion.log 2>&1
     anotar gestion $? scratch/$P-gestion.log
     sh scratch/parar-075.sh > /dev/null; sleep 2
     sh scratch/app-075.sh scratch/app-$P-sin.log vocero_075_e2e PROFESIONALES=off > /dev/null
     node --env-file=.env.e2e-075 scripts/e2e-profesionales-sin-bandera.mjs > scratch/$P-sin-bandera.log 2>&1
     anotar sin-bandera $? scratch/$P-sin-bandera.log
     sh scratch/parar-075.sh > /dev/null
     ```

  6. Gate, con la app parada:
     `pnpm typecheck && pnpm lint && pnpm test > scratch/q01-test.log 2>&1; echo "exit=$?"; grep -E "Test Files|Tests " scratch/q01-test.log`
     → `exit=0`; anota los dos números (archivos y pruebas).
     `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0`.
  7. **Línea base**: `sh scratch/regresion-077.sh q01 | tee scratch/q01-regresion.txt`
     → siete líneas (`avisos-y-conexion`, `pwa`, `borradores`, `cerebro-1`,
     `cerebro-2`, `gestion`, `sin-bandera`), cada una con su `exit=` y su
     total. Lo esperado es `exit=0` en las siete. Si alguna no lo está,
     **no la arregles**: sus fallos quedan en `scratch/q01-<guion>.fallos` y
     la Q07 compara contra eso.
  8. `grep -c "OK  una navegación sin red muestra «Sin conexión»" scratch/q01-pwa.log`
     → `1`. Si es `0`, el service worker no corre en este entorno y X1 no se
     puede comprobar con `e2e-pwa`: **para y avisa** antes de la T20.
  9. `lsof -tiTCP:3260 -sTCP:LISTEN | wc -l` → `0`.

---

## Fase 1 · El tipo de cita en el CRM [A1–A5]

Diseño: [plan § 4](plan.md#4-el-tipo-de-cita-en-el-crm-a1a5) y
[§ 9](plan.md#9-el-contrato-y-docsopenapijson).

- [x] **T01** [P] · La especialidad de cada servicio. *Necesita: Q01* [A1]
  - **Archivos**: `src/server/agenda/profesionales/contexto.ts`,
    `tests/unit/profesionales-contexto.test.ts`, `docs/openapi.json`.
  - **Qué hacer**: [plan § 4.1](plan.md#41-especialidad-en-cada-servicio-a1).
    En `docs/openapi.json`, `components.schemas.ServicioEnContexto`: la
    propiedad `especialidad` y `"especialidad"` en `required`
    ([plan § 9](plan.md#9-el-contrato-y-docsopenapijson), primera fila).
  - **Prueba primero**:
    1. Caso nuevo `077 A1 cada servicio dice su especialidad, o null`, junto
       a los demás de `catalogoParaCerebro`:
       `h.servicios = [servicio("sv_v"), servicio("sv_d", { especialidad: { id: "esp_s", nombre: "Diseño de sonrisa" } })]`;
       `catalogoParaCerebro("org_1", "ct_1")` → `servicios[0].especialidad`
       es `null` y `servicios[1].especialidad` es
       `{ id: "esp_s", name: "Diseño de sonrisa" }`.
    2. El caso que hoy compara los servicios con `toEqual` y sus llaves
       exactas (búscalo: `grep -n "toEqual" tests/unit/profesionales-contexto.test.ts`)
       gana `especialidad: null` en lo esperado.
    3. El caso
       `AgendaEnContexto y ServicioEnContexto tienen las llaves que arma catalogoParaCerebro`
       no se toca: pasa solo cuando el código y el OpenAPI tienen las mismas
       llaves.
  - **Hecho cuando**: `pnpm test tests/unit/profesionales-contexto.test.ts`
    y `pnpm test tests/unit/openapi.test.ts` pasan.
  - **Commit**: `feat(077): cada servicio del contexto dice su especialidad`

- [x] **T02** · La oferta vigente en el contexto. *Necesita: T01* [A2, A5]
  - **Archivos**: `src/server/agenda/profesionales/contexto.ts`,
    `src/server/agenda/context.ts`, `src/app/api/bot/context/route.ts`,
    `tests/unit/profesionales-contexto.test.ts`, `docs/openapi.json`.
  - **Qué hacer**: [plan § 4.2](plan.md#42-ofertavigente-a2-a5), con esas
    firmas. En `docs/openapi.json`,
    `components.schemas.Contexto.properties.booking.properties.ofertaVigente`
    (plan § 9, segunda fila). No toques la línea
    `...(booking ? { booking } : {})` de la ruta.
  - **Prueba primero** (mismo archivo de pruebas):
    - Añade a `h` (el `vi.hoisted` de arriba): `ofertas: [] as unknown[]` y
      `ofertaFalla: false`; y este simulacro junto a los demás:

      ```ts
      vi.mock("@/server/agenda/offers", async (importOriginal) => ({
        ...(await importOriginal<typeof import("@/server/agenda/offers")>()),
        getOffers: async () => {
          h.pidioOfertas++;
          if (h.ofertaFalla) throw new Error("sin base");
          return h.ofertas;
        },
      }));
      ```

      (con `pidioOfertas: 0` en `h`). En el `beforeEach` del bloque del modo
      encendido: `h.ofertas = []; h.ofertaFalla = false; h.pidioOfertas = 0; h.modo = true;`.
    - `AHORA` es la constante del archivo; una hora futura:
      `const FUTURA = "2026-12-22T15:00:00.000Z"`; una pasada:
      `"2026-12-01T15:00:00.000Z"`. (Comprueba con
      `grep -n "const AHORA" tests/unit/profesionales-contexto.test.ts` que
      `AHORA` queda entre las dos; si no, ajusta las fechas.)
    1. `077 A2 ofertaVigenteDe: el servicio de las horas ofrecidas` →
       con `[{ startUtc: FUTURA, servicioId: "sv_d" }]` y servicios
       `[{ id: "sv_d", name: "Diseño", durationMinutes: 60, … }]` devuelve
       `{ servicio: { id: "sv_d", name: "Diseño", durationMinutes: 60 } }`
       (con `toEqual`: ni una llave más).
    2. `077 A2 ofertaVigenteDe: null sin horas, sin servicio, con el servicio inactivo o con horas pasadas`
       → `null` para: `[]`; una hora sin `servicioId`; una hora con
       `servicioId: "sv_x"` que no está en `servicios`; una hora pasada con
       `servicioId: "sv_d"`.
    3. `077 A2 el contexto trae ofertaVigente cuando recibe la conversación`
       → `h.ofertas = [{ startUtc: FUTURA, label: "x", servicioId: "sv_v" }]`;
       `citasParaContexto("org_1", "ct_1", AHORA, "cv_1")` →
       `ofertaVigente` es `{ servicio: { id: "sv_v", name: "Valoración", durationMinutes: 30 } }`;
       con `h.ofertas = []` → `ofertaVigente === null` y
       `"ofertaVigente" in r` es `true`.
    4. `077 A2 sin conversación, o si la oferta no se puede leer, la llave falta`
       → `citasParaContexto("org_1", "ct_1", AHORA)` no tiene la propiedad y
       `h.pidioOfertas === 0`; con `h.ofertaFalla = true` y la conversación,
       tampoco la tiene, `r.next.id === "bk_1"` (el resto del bloque sigue)
       y se llamó a `console.error` (espíalo como hace el caso
       `si el catálogo no se puede leer…`).
    5. `077 A5 con el modo apagado no hay ofertaVigente ni se lee la oferta`
       → `h.modo = false`; con la conversación:
       `Object.keys(r).sort()` es
       `["lastClosed", "next", "timezone", "unresolved"]` y
       `h.pidioOfertas === 0`.
    6. `077 A1 A2 el OpenAPI declara especialidad y ofertaVigente`, en el
       bloque `el OpenAPI describe lo que devuelve el contexto`:
       `esquemas.ServicioEnContexto.properties` tiene `especialidad`;
       `booking.properties` tiene `ofertaVigente`.
  - **Hecho cuando**: los seis pasan; los casos `R3 …` y `075 N1 …` del
    archivo siguen pasando **sin tocarlos**.
  - **Commit**: `feat(077): el contexto dice de qué servicio es la oferta vigente`

- [x] **T03** [P] · La guarda en el dominio. *Necesita: Q01* [A3, A4, A5]
  - **Archivos**: `src/server/agenda/offers.ts`,
    `src/server/agenda/service.ts`, `src/server/agenda/http.ts`,
    `tests/unit/profesionales-ofertas.test.ts`,
    `tests/unit/profesionales-reserva.test.ts`.
  - **Qué hacer**: [plan § 4.3](plan.md#43-la-guarda-al-reservar-a3a5),
    hasta `http.ts` incluido (la ruta es la T04).
  - **Prueba primero**:
    - `profesionales-ofertas.test.ts` (importa las dos funciones nuevas):
      1. `077 A3 esDeOtroServicio: solo con los dos ids y distintos` →
         `({ servicioId: "sv_a" }, "sv_b")` → `true`;
         `({ servicioId: "sv_a" }, "sv_a")`, `({ servicioId: "sv_a" }, null)`,
         `({ servicioId: null }, "sv_b")` y `({}, "sv_b")` → `false`.
      2. `077 A4 leerServicioEsperado: vacío, espacios o lo que no es texto cuenta como ausente`
         → `"sv_a"` → `"sv_a"`; `"  sv_a "` → `"sv_a"`; `""`, `"   "`,
         `null`, `undefined`, `42`, `{}`, `["sv_a"]` → `null`.
    - `profesionales-reserva.test.ts`, dentro de
      `createSessionBooking — el modo por profesional`, con los ayudantes
      del archivo (`ofrecida`, `agendar`, `falla`, `insertada`):
      3. `077 A3 un servicio distinto del de la oferta no reserva: servicio_distinto`
         → `falsa.con(schema.offeredSlot, [ofrecida()])` (la oferta es de
         `sv_val`);
         `const error = await falla(agendar({ source: "ai", requireOffer: true, servicioEsperado: "sv_dis" }))`
         → `error.code === "servicio_distinto"`,
         `error.message === MENSAJE_SERVICIO_DISTINTO` (impórtalo),
         `error.slots` tiene 1 hora, `falsa.de(schema.booking, "insert")`
         está vacío y `h.llamadasHueco` está vacío (ni se buscó el hueco).
         Que la oferta no se borra lo afirma el guion (fila
         `A3 el 409 no crea cita ni cambia la oferta`).
      4. `077 A4 con el mismo servicio, o sin decirlo, reserva como hoy` →
         con `servicioEsperado: "sv_val"`, `insertada()` tiene
         `servicioId: "sv_val"`; repite sin `servicioEsperado` (prepara
         otra vez el `beforeEach` o usa dos `it` hermanos si el estado no se
         puede reutilizar: entonces el segundo se llama igual con « (sin decirlo)»
         al final y la trazabilidad sigue encontrando el primero).
      5. `077 A4 si la oferta no recuerda servicio, no se compara` →
         `ofrecida({ servicioId: null, profesionalId: null })` y
         `servicioEsperado: "sv_dis"` → no lanza `servicio_distinto`
         (`insertada()` existe).
      6. `077 A5 con el modo apagado el servicio esperado se ignora` →
         `h.ajustes = { ...ajustes, agendarPorProfesional: false }` (como en
         el bloque `con el modo apagado es la agenda de hoy`; copia su
         preparación), una oferta y `servicioEsperado: "sv_dis"` → no lanza
         `servicio_distinto`.
  - **Hecho cuando**: los dos archivos pasan y `pnpm typecheck` pasa (el
    `switch` de `bookingErrorStatus` es exhaustivo).
  - **Commit**: `feat(077): reservar no acepta un servicio distinto del ofrecido`

- [x] **T04** · `servicioId` en `POST /api/bot/bookings`. *Necesita: T02, T03* [A3, A4]
  - **Archivos**: `src/app/api/bot/bookings/route.ts`,
    `tests/unit/profesionales-bot-bookings.test.ts`, `docs/openapi.json`,
    `scripts/e2e-profesionales-cerebro.mjs`,
    `specs/075-agenda-por-profesional/tasks.md`.
  - **Qué hacer**:
    1. La ruta: [plan § 4.3](plan.md#43-la-guarda-al-reservar-a3a5), último
       bloque.
    2. `docs/openapi.json`: las filas tercera, cuarta y quinta de
       [plan § 9](plan.md#9-el-contrato-y-docsopenapijson).
    3. `scripts/e2e-profesionales-cerebro.mjs`: en la llamada que alimenta
       la fila `R1 un agendaId en el cuerpo se ignora`, quita
       `servicioId: srv.ortodoncia` del cuerpo
       ([plan § 4.5](plan.md#45-el-guion-de-la-075-que-cambia)). Nada más.
    4. La prueba `075 R1 servicioId y agendaId del cuerpo se ignoran` pasa
       a llamarse
       `075 R1 agendaId, profesionalId y sedeId del cuerpo se ignoran`;
       cambia el nombre también en las dos menciones de
       `specs/075-agenda-por-profesional/tasks.md`
       (`grep -n "servicioId y agendaId del cuerpo se ignoran" specs/075-agenda-por-profesional/tasks.md`).
  - **Prueba primero** (`profesionales-bot-bookings.test.ts`):
    1. La prueba renombrada conserva su cuerpo: la llamada **no** tiene las
       propiedades `servicioId`, `agendaId`, `profesionalId` ni `sedeId`.
    2. `077 A3 la ruta pasa servicioId como servicioEsperado, y nada más del cuerpo`
       → `llamar(POST, cuerpo({ servicioId: "sv_endo", agendaId: "pr_gomez" }))`
       → `201`; `h.creaciones[0].servicioEsperado === "sv_endo"`; sin
       `servicioId` en el cuerpo, `servicioEsperado === null`; al mover
       (`PATCH`) con `servicioId`, `Object.keys(h.movimientos[0]).sort()`
       sigue siendo `["conversationId", "organizationId", "startUtc"]`.
    3. `077 A3 servicio_distinto responde 409 con las horas ofrecidas` →
       `h.fallo = () => new BookingError("servicio_distinto", "x", [oferta("2026-12-22T16:00:00.000Z", "pr_ruiz", "sede_pob")])`
       → `409`, `json.error.code === "servicio_distinto"`, `json.slots[0]`
       tiene `startUtc`, `label`, `agenda` y `lugar`, y **no** tiene
       `servicioId` ni `profesionalId` (mismo patrón que
       `075 R1 slot_taken: las alternativas llevan agenda y lugar…`).
    4. `077 A4 un servicioId que no es texto llega como null y no es un 422`
       → para cada uno de `42`, `null`, `""`, `"   "`, `{ a: 1 }`:
       `llamar(POST, cuerpo({ servicioId: v }))` → `201` y
       `servicioEsperado === null`.
    5. `077 A3 A4 el OpenAPI declara servicioId al reservar y servicio_distinto`
       → lee `docs/openapi.json`: el esquema del cuerpo de
       `POST /api/bot/bookings` tiene la propiedad `servicioId` y **no** la
       tiene en `required`; `components.responses.ConflictoDeAgenda.description`
       contiene `servicio_distinto`; la descripción de la operación ya no
       contiene «`servicioId` o `agendaId` en el cuerpo se ignora».
  - **Hecho cuando**: `pnpm test tests/unit/profesionales-bot-bookings.test.ts`
    y `pnpm test tests/unit/openapi.test.ts` pasan;
    `node --check scripts/e2e-profesionales-cerebro.mjs` sale 0.
  - **Commit**: `feat(077): servicioId opcional en POST /api/bot/bookings`

- [x] **Q02** · Verificar la fase 1. *Necesita: T01–T04*
  1. ```bash
     for m in "feat(077): cada servicio del contexto dice su especialidad" \
       "feat(077): el contexto dice de qué servicio es la oferta vigente" \
       "feat(077): reservar no acepta un servicio distinto del ofrecido" \
       "feat(077): servicioId opcional en POST /api/bot/bookings"; do
       git log --format=%s "$(cat scratch/077-base.txt)"..HEAD | grep -qxF "$m" || echo "falta: $m"
     done
     ```
     → no imprime nada.
  2. ```bash
     pnpm test tests/unit/profesionales-contexto.test.ts && pnpm test tests/unit/profesionales-ofertas.test.ts \
       && pnpm test tests/unit/profesionales-reserva.test.ts && pnpm test tests/unit/profesionales-bot-bookings.test.ts \
       && pnpm test tests/unit/openapi.test.ts && pnpm test tests/unit/agenda-context.test.ts
     ```
     → salida 0; ningún `skipped` ni `todo`.
  3. `grep -c '"077 ' tests/unit/profesionales-contexto.test.ts` → `7`;
     `…/profesionales-ofertas.test.ts` → `2`;
     `…/profesionales-reserva.test.ts` → `4` o `5` (ver T03, caso 4);
     `…/profesionales-bot-bookings.test.ts` → `4`.
  4. ```bash
     node -e '
     const d=require("./docs/openapi.json"), s=d.components.schemas;
     const e=s.ServicioEnContexto, b=s.Contexto.properties.booking.properties;
     const p=d.paths["/api/bot/bookings"].post, c=p.requestBody.content["application/json"].schema;
     const mal=[];
     if(!e.properties.especialidad||!e.required.includes("especialidad")) mal.push("especialidad");
     if(!b.ofertaVigente) mal.push("ofertaVigente");
     if(!c.properties.servicioId||(c.required||[]).includes("servicioId")) mal.push("servicioId");
     if(!d.components.responses.ConflictoDeAgenda.description.includes("servicio_distinto")) mal.push("409");
     if(p.description.includes("`servicioId` o `agendaId` en el cuerpo se ignora")) mal.push("descripcion");
     if(mal.length){console.log("mal:",mal.join(","));process.exit(1)} console.log("openapi ok")'
     ```
     → `openapi ok`.
  5. `grep -c "servicioId: srv.ortodoncia" scripts/e2e-profesionales-cerebro.mjs`
     → `0`.
     `grep -cF '...(booking ? { booking } : {})' src/app/api/bot/context/route.ts`
     → `1`.
  6. `git diff "$(cat scratch/077-base.txt)"..HEAD --stat -- drizzle src/lib/db/schema.ts src/app/api/bot/availability scripts/lib`
     → vacío.
  7. `pnpm typecheck && pnpm lint && pnpm test` → salida 0.

---

## Fase 2 · La bandeja [B1, B2]

- [x] **T05** [P] · La regla de «Sin asignar», pura y con su tabla. *Necesita: Q01* [B1, B2]
  - **Archivos**: `src/lib/filtros-bandeja.ts`,
    `src/components/inbox/conversation-list.tsx`,
    `tests/unit/filtros-bandeja.test.ts`.
  - **Qué hacer**: [plan § 5](plan.md#5-la-bandeja-b1-b2).
    1. Mueve `conLaIa`, `estaAbierta` y `sinResponsable` a
       `src/lib/filtros-bandeja.ts` **copiando el cuerpo tal cual**, con el
       tipo `ConTrabajo` del plan; añade `enColaSinAsignar`.
    2. En `conversation-list.tsx`: borra las tres funciones, impórtalas, y
       donde se calcula `sinAsignar` usa
       `enSede.filter((c) => enColaSinAsignar(c, puedeRecepcion))`.
    3. Los dos textos del plan.
  - **Prueba primero** (`tests/unit/filtros-bandeja.test.ts`):
    1. `077 B2 qué entra en «Sin asignar»`, con `it.each` (el título lleva
       `: %s` detrás). Base de cada caso:
       `{ tramo: { sedeId: "sd_1", phoneNumberId: null }, soloHistorial: false, trabajo: null, aiEnabled: true, handoffAt: null, lastMessageAt: "2026-12-28T10:00:00.000Z" }`
       y `puedeRecepcion = false`. Una fila por línea de la tabla del
       plan § 5, con lo que cambia y lo esperado:

       | Caso | Cambia | Entra |
       |---|---|---|
       | la atiende la IA | — | sí |
       | en cola sin persona | `trabajo: { estado: "cola", propio: false }` | sí |
       | en espera sin persona | `trabajo: { estado: "espera", propio: false }` | sí |
       | en atención | `trabajo: { estado: "atencion", propio: false }` | no |
       | con responsable | `trabajo: { estado: "cola", propio: false, responsable: "u_1" }` | no |
       | propia | `trabajo: { estado: "cola", propio: true }` | no |
       | finalizada, IA apagada | `trabajo: { estado: "finalizado", propio: false }, aiEnabled: false` | no |
       | finalizada y traspasada | `trabajo: { estado: "finalizado", propio: false }, handoffAt: "2026-12-28T09:00:00.000Z"` | no |
       | finalizada, la IA la retomó | `trabajo: { estado: "finalizado", propio: false }` | sí |
       | sin tramo | `tramo: null` | no |
       | solo historial | `soloHistorial: true` | no |
       | sin mensajes | `lastMessageAt: null` | no |
       | en Recepción sin permiso | `tramo: { sedeId: null, phoneNumberId: "pn_1" }` | no |
       | en Recepción con permiso | lo mismo, y `puedeRecepcion = true` | sí |

       **Si una fila no da lo esperado, el error está en la tabla, no en el
       código**: las funciones se movieron sin cambios. Corrige la fila
       aquí y en el plan, y anótalo.
    2. `077 B1 el texto bajo «Sin asignar» dice qué muestra` → lee
       `src/components/inbox/conversation-list.tsx`: contiene
       «Conversaciones abiertas sin una persona asignada. Incluye las que atiende la IA; no las finalizadas.»
       y «No hay conversaciones abiertas sin una persona asignada.»; no
       contiene «sin responsable humano» ni `function sinResponsable`.
  - **Hecho cuando**: `pnpm test tests/unit/filtros-bandeja.test.ts` pasa y
    `pnpm typecheck` pasa.
  - **Commit**: `refactor(077): la regla de «Sin asignar» es pura, con su tabla, y el texto dice qué muestra`

- [x] **Q03** · Verificar la fase 2. *Necesita: T05*
  1. `git log --format=%s "$(cat scratch/077-base.txt)"..HEAD | grep -cxF "refactor(077): la regla de «Sin asignar» es pura, con su tabla, y el texto dice qué muestra"` → `1`.
  2. `pnpm test tests/unit/filtros-bandeja.test.ts` → salida 0, con 14
     casos de la tabla (B2) y 1 del texto (B1).
  3. `grep -c "function conLaIa\|function estaAbierta\|function sinResponsable" src/components/inbox/conversation-list.tsx` → `0`;
     `grep -c "export function" src/lib/filtros-bandeja.ts` → `6`.
  4. Las condiciones no cambiaron:
     `git diff "$(cat scratch/077-base.txt)"..HEAD -- src/components/inbox/conversation-list.tsx | grep -c "^-.*trabajo?.estado !== \"atencion\""`
     → `1`, y `grep -c 'trabajo?.estado !== "atencion"' src/lib/filtros-bandeja.ts` → `1`.
  5. `pnpm typecheck && pnpm lint` → salida 0.

---

## Fase 3 · La sesión [S1–S4]

Diseño: [plan § 6](plan.md#6-la-sesión-s1s4).

- [x] **T06** [P] · Lo puro de la sesión. *Necesita: Q01* [S3, S4, X5]
  - **Archivos**: `src/lib/sesion.ts` (nuevo), `tests/unit/sesion.test.ts`
    (nuevo).
  - **Qué hacer**: el archivo de [plan § 6.2](plan.md#62-el-cambio), con
    esas exportaciones. Los tres envoltorios (`marcarSesionPrevia`,
    `olvidarSesionPrevia`, `huboSesionPrevia`) usan `localStorage` dentro de
    un `try`: nunca lanzan. Estilo: `src/lib/borradores.ts`.
  - **Prueba primero** (almacén de memoria como el `memoria()` de
    `tests/unit/borradores.test.ts`):
    1. `077 S3 marcar, saber y olvidar que hubo una sesión` → vacío:
       `huboEn` es `false`; tras `marcarEn`: `true` y la llave es
       `CLAVE_SESION_PREVIA`; tras `olvidarEn`: `false`.
    2. `077 S3 S4 el aviso sale solo si hubo sesión y ya no hay` →
       `debeAvisarExpirada` es `true` solo con
       `{ hubo: true, haySesion: false }`; `false` en las otras tres.
    3. `077 S4 un almacén que lanza no rompe nada` → con un almacén cuyos
       tres métodos lanzan: `marcarEn` y `olvidarEn` no lanzan y `huboEn`
       devuelve `false`. Y sin `localStorage` global (`vi.stubGlobal("localStorage", undefined)`),
       `huboSesionPrevia()` devuelve `false` sin lanzar.
    4. `077 X5 salirPorSesionVencida navega a /login una sola vez, y nunca desde /login`
       → con `vi.resetModules()` y un `window` de mentira
       (`vi.stubGlobal("window", { location: { pathname: "/pipeline", assign } })`,
       `assign = vi.fn()`), importa el módulo de nuevo y llama dos veces:
       `assign` se llamó **una** vez, con `"/login"`. Con
       `pathname: "/login"` (módulo recién importado): cero veces.
       `vi.unstubAllGlobals()` en un `afterEach`.
  - **Hecho cuando**: `pnpm test tests/unit/sesion.test.ts` pasa con 4
    casos, y `grep -nE 'from "(@/server|@/components|node:)' src/lib/sesion.ts`
    no devuelve nada.
  - **Commit**: `feat(077): duración de la sesión y marca de sesión previa`

- [x] **T07** · La sesión dura 30 días. *Necesita: T06* [S1, S2]
  - **Archivos**: `src/lib/auth/index.ts`, `tests/unit/sesion.test.ts`.
  - **Qué hacer**: el bloque `session: { … }` de
    [plan § 6.2](plan.md#62-el-cambio) dentro de `betterAuth({ … })`, con
    las constantes importadas de `@/lib/sesion`.
  - **Prueba primero**:
    `077 S1 la sesión dura 30 días y se renueva como mucho una vez al día` →
    `SESION_DURA_S === 2_592_000`, `SESION_RENUEVA_CADA_S === 86_400`,
    `SESION_REVISAR_CADA_S === 3_600`; y `src/lib/auth/index.ts` (leído con
    `readFileSync`) contiene `expiresIn: SESION_DURA_S`,
    `updateAge: SESION_RENUEVA_CADA_S` y `deferSessionRefresh: true`.
  - **Hecho cuando**: el caso pasa y `pnpm typecheck` pasa (si TypeScript no
    conoce `deferSessionRefresh`, **para y avisa**: la versión de Better
    Auth no es la comprobada, 1.6.23).
  - **Commit**: `feat(077): la sesión dura 30 días y la renueva el navegador`

- [x] **T08** · La app mantiene la sesión. *Necesita: T07* [S2, S3, X5]
  - **Archivos**: `src/lib/auth/client.ts`,
    `src/components/mantener-sesion.tsx` (nuevo),
    `src/components/app-shell.tsx`, `tests/unit/sesion.test.ts`.
  - **Qué hacer**: [plan § 6.2](plan.md#62-el-cambio): `sessionOptions` en
    el cliente; el componente tal cual; y `<MantenerSesion />` en
    `app-shell.tsx`, en la línea anterior a `<BandaSinConexion />`.
  - **Prueba primero**:
    `077 S2 el navegador pregunta por la sesión cada hora y al volver a la ventana`
    → `src/lib/auth/client.ts` contiene
    `refetchInterval: SESION_REVISAR_CADA_S` y `refetchOnWindowFocus: true`;
    `src/components/app-shell.tsx` contiene `<MantenerSesion />`;
    `src/components/mantener-sesion.tsx` contiene `useSession()`,
    `marcarSesionPrevia()` y `salirPorSesionVencida()`.
  - **Hecho cuando**: el caso pasa; `pnpm typecheck && pnpm lint` pasan.
  - **Commit**: `feat(077): la app mantiene la sesión y sale sola cuando vence`

- [x] **T09** · Cerrar sesión y el 401 de la bandeja. *Necesita: T08* [S4, X5]
  - **Archivos**: `src/components/app-nav.tsx`,
    `src/components/inbox/inbox-client.tsx`, `tests/unit/sesion.test.ts`.
  - **Qué hacer**: en `salir()` de `app-nav.tsx`, `olvidarSesionPrevia();`
    en la línea siguiente a `limpiarBorradores();`. En
    `refetchConversations` de `inbox-client.tsx`, `salirPorSesionVencida();`
    como última línea del `if (res?.status === 401 && …) { … }`.
  - **Prueba primero**:
    1. `077 S4 cerrar sesión olvida la marca` → `app-nav.tsx` contiene
       `olvidarSesionPrevia()`.
    2. `077 X5 un 401 de la bandeja sale a iniciar sesión` →
       `inbox-client.tsx` contiene `salirPorSesionVencida()`.
  - **Hecho cuando**: los dos pasan; `pnpm typecheck && pnpm lint` pasan.
  - **Commit**: `feat(077): cerrar sesión olvida la marca y un 401 de la bandeja sale a iniciar sesión`

- [x] **T10** · La pantalla de inicio. *Necesita: T09* [S3, S4]
  - **Archivos**: `src/app/(auth)/login/page.tsx`,
    `src/app/(auth)/login/login-form.tsx`, `tests/unit/sesion.test.ts`.
  - **Qué hacer**: [plan § 6.2](plan.md#62-el-cambio), «La pantalla de
    inicio». El `<p role="status">` va dentro de `<CardContent>`, antes del
    `<form>`.
  - **Prueba primero**:
    `077 S3 la pantalla de inicio muestra el aviso con lo que dice el servidor`
    → `page.tsx` contiene `getSessionOrNull()` y `haySesion=`;
    `login-form.tsx` contiene `debeAvisarExpirada(`, `huboSesionPrevia()`,
    `TEXTO_SESION_EXPIRADA` y `role="status"`; y
    `TEXTO_SESION_EXPIRADA === "Tu sesión expiró, vuelve a iniciar sesión."`.
  - **Hecho cuando**: el caso pasa; `pnpm typecheck && pnpm lint` pasan.
  - **Commit**: `feat(077): la pantalla de inicio dice que la sesión expiró`

- [x] **Q04** · Verificar la fase 3. *Necesita: T06–T10*
  1. Los cinco commits (mismo bucle que Q02, paso 1, con los mensajes de
     T06 a T10) → no imprime nada.
  2. `pnpm test tests/unit/sesion.test.ts` → salida 0;
     `grep -c '"077 ' tests/unit/sesion.test.ts` → `9`.
  3. `pnpm test tests/unit/borradores.test.ts && pnpm test tests/unit/acceso-sesion-equipo.test.ts`
     → salida 0.
  4. `grep -c "deferSessionRefresh: true" src/lib/auth/index.ts` → `1`.
     `grep -rn "api.getSession(" src | grep -vc "^src/lib/auth/session.ts"`
     → `1` (la de `src/app/(app)/layout.tsx`, que ya existía: lee la sesión
     y no depende de que la lectura la renueve). Si hay más, anótalas.
  5. `pnpm typecheck && pnpm lint && pnpm test` → salida 0.

---

## Fase 4 · La conexión [X1–X5]

Diseño: [plan § 7](plan.md#7-la-conexión-x1x6).

- [x] **T11** [P] · Lo puro del tiempo real y de la banda. *Necesita: Q01* [X2, X3, X4, X5]
  - **Archivos**: `src/lib/tiempo-real.ts` (nuevo),
    `src/lib/avisos-sistema.ts`, `tests/unit/tiempo-real.test.ts` (nuevo),
    `tests/unit/avisos-sistema.test.ts`.
  - **Qué hacer**: [plan § 7.1](plan.md#71-lo-puro).
  - **Prueba primero**:
    - `tiempo-real.test.ts`:
      1. `077 X4 canalMudo: 70 s sin señal, ni uno menos` →
         `canalMudo(0, 69_999)` es `false`; `canalMudo(0, 70_000)` es
         `true`; `canalMudo(1000, 5000, 3000)` es `true`.
      2. `077 X4 el latido es comentario y evento a la vez` →
         `TRAMA_LATIDO === ": ping\nevent: ping\ndata: {}\n\n"`;
         `LATIDO_MS === 25_000`; `LATIDO_MS * 2 < SILENCIO_MAX_MS`;
         `REVISAR_CADA_MS <= 10_000`.
      3. `077 X5 estadoDelCanal: devuelve el estado y cierra; sin respuesta, null`
         → con un `fetch` de mentira que guarda `init.signal` y devuelve
         `{ status: 401 }`: el resultado es `401`, la URL pedida es
         `"/api/events"` y `signal.aborted` es `true` al terminar; con uno
         que lanza: `null`.
    - `avisos-sistema.test.ts`:
      4. `077 X3 bandaVisible: sin caída no hay banda, diga lo que diga el navegador`
         → `{ caidaDesde: null, enLinea: false, ahora: 10_000 }` → `false`;
         con `enLinea: true` → `false`.
      5. `077 X2 bandaVisible: sin red se ve ya; con red, a los 4 s` →
         `{ caidaDesde: 1000, enLinea: false, ahora: 1000 }` → `true`;
         `{ caidaDesde: 1000, enLinea: true, ahora: 4999 }` → `false`;
         `{ caidaDesde: 1000, enLinea: true, ahora: 5000 }` → `true`.
  - **Hecho cuando**: los dos archivos pasan y
    `grep -c "^import" src/lib/tiempo-real.ts` → `0`.
  - **Commit**: `feat(077): lo puro del latido, el silencio y la banda`

- [x] **T12** · El latido como evento. *Necesita: T11* [X3, X4]
  - **Archivos**: `src/app/api/events/route.ts`,
    `specs/001-vocero-core/contracts/sse.md`,
    `tests/unit/tiempo-real.test.ts`.
  - **Qué hacer**: [plan § 7.2](plan.md#72-el-latido-como-evento). En
    `sse.md`, la línea «Heartbeat» pasa a decir que es el comentario
    `: ping` **y** un evento `ping` con `data: {}`, cada ~25 s, y enlaza
    [el contrato de la 077, § 3](contracts/correcciones-piloto.md#3-get-apievents--el-latido-también-es-un-evento).
  - **Prueba primero**: `077 X3 X4 el servidor manda TRAMA_LATIDO` →
    `src/app/api/events/route.ts` contiene `send(TRAMA_LATIDO)` y
    `LATIDO_MS`, y no contiene `HEARTBEAT_MS` ni la cadena `` `: ping\n\n` ``.
  - **Hecho cuando**: el caso pasa; `pnpm typecheck` pasa.
  - **Commit**: `feat(077): el latido del tiempo real también es un evento`

- [x] **T13** · `useEvents` vigila el silencio y el 401. *Necesita: T12, T06* [X3, X4, X5]
  - **Archivos**: `src/components/use-events.ts`,
    `tests/unit/tiempo-real.test.ts`.
  - **Qué hacer**: los seis puntos de [plan § 7.3](plan.md#73-useevents),
    en ese orden. No cambies `reabrirSiHaceFalta`, `alVolverAlFrente` ni
    `sinRed`.
  - **Prueba primero**:
    `077 X4 X5 useEvents vigila el silencio y sondea el 401` →
    `src/components/use-events.ts` contiene `canalMudo(`,
    `estadoDelCanal(`, `salirPorSesionVencida(`,
    `addEventListener("ping"`, `REVISAR_CADA_MS` y `clearInterval(vigia)`.
    (El comportamiento lo prueba el guion: T19.)
  - **Hecho cuando**: el caso pasa; `pnpm typecheck && pnpm lint` pasan
    (ojo con `react-hooks/exhaustive-deps`: todo vive dentro del mismo
    `useEffect` de hoy, con `[]`).
  - **Commit**: `feat(077): el tiempo real vigila el silencio y sale con 401`

- [x] **T14** · La banda. *Necesita: T13* [X2, X3]
  - **Archivos**: `src/components/banda-sin-conexion.tsx`,
    `tests/unit/avisos-sistema.test.ts`.
  - **Qué hacer**: [plan § 7.4](plan.md#74-la-banda). Actualiza el
    comentario del componente (ya no es «en cuanto el navegador pierde la
    red» a secas).
  - **Prueba primero**: `077 X2 la banda siempre trae «Reintentar ahora»` →
    el archivo contiene `bandaVisible(` y `Reintentar ahora`, y no contiene
    `{enLinea && (` ni `sinTiempoReal`.
  - **Hecho cuando**: el caso pasa; `pnpm typecheck && pnpm lint` pasan.
  - **Commit**: `feat(077): la banda sigue al tiempo real y siempre trae Reintentar`

- [x] **T15** [P] · La página «Sin conexión» reintenta sola. *Necesita: Q01* [X1]
  - **Archivos**: `public/sw.js`, `tests/unit/pwa.test.ts`.
  - **Qué hacer**: [plan § 7.5](plan.md#75-la-página-sin-conexión), tal
    cual. Actualiza el comentario de cabecera del archivo («Hace cuatro
    cosas» → añade que la página reintenta sola). Añade al `<style>` una
    regla para `#estado` (`font-size: .875rem; margin: 1rem 0 0;`).
  - **Prueba primero**: `077 X1 la página sin conexión reintenta sola`, en
    el bloque `el service worker no guarda nada` (usa su variable `codigo`):
    casa con `/fetch\("\/api\/health"/`, `/location\.reload\(\)/`,
    `/addEventListener\("online", probar\)/` y
    `/setInterval\(probar, 5000\)/`; y el código sigue teniendo **una** sola plantilla (la página no cerró
    la suya por accidente): `codigo.split("\u0060").length === 3`.
  - **Hecho cuando**: `pnpm test tests/unit/pwa.test.ts` pasa entero (los
    tres casos de hoy incluidos) y `node --check public/sw.js` sale 0.
  - **Commit**: `feat(077): la página sin conexión reintenta sola`

- [x] **Q05** · Verificar la fase 4. *Necesita: T11–T15*
  1. Los cinco commits (bucle de Q02, paso 1, con los mensajes de T11 a
     T15) → no imprime nada.
  2. `pnpm test tests/unit/tiempo-real.test.ts && pnpm test tests/unit/avisos-sistema.test.ts && pnpm test tests/unit/pwa.test.ts`
     → salida 0. `grep -c '"077 ' tests/unit/tiempo-real.test.ts` → `5`;
     `…/avisos-sistema.test.ts` → `3`; `…/pwa.test.ts` → `1`.
  3. `node --check public/sw.js; echo $?` → `0`.
     `grep -cE "caches\.|cache\.put|indexedDB|localStorage" public/sw.js` → `0`.
  4. `grep -c "^import" src/lib/tiempo-real.ts` → `0`.
  5. `pnpm typecheck && pnpm lint && pnpm test` → salida 0.
     Con la app parada: `pnpm build > /dev/null 2>&1; echo "build=$?"` →
     `build=0`.

---

## Fase 5 · Los guiones E2E [todos]

Diseño y etiquetas: [plan § 11](plan.md#11-el-guion-e2e). Reglas:
[075/e2e.md § 1](../075-agenda-por-profesional/e2e.md#1-reglas-de-todos-los-guiones).
Las etiquetas del plan se copian **letra por letra**: la Q06 las busca.

Para probar una sección mientras la escribes (no es la `Q`):

```bash
sh scratch/base-075.sh && sh scratch/app-075.sh scratch/app-t.log
export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
SECCIONES=cerebro node --env-file=.env.e2e-075 scripts/e2e-correcciones-piloto.mjs
sh scratch/parar-075.sh
```

- [x] **T16** · El guion: esqueleto y sección `cerebro`. *Necesita: Q02* [A1–A5]
  - **Archivos**: `scripts/e2e-correcciones-piloto.mjs` (nuevo),
    `package.json`.
  - **Qué hacer**:
    1. Copia el esqueleto de `scripts/e2e-profesionales-cerebro.mjs`: la
       cabecera (adaptada), los `import` de la biblioteca, `codigo`,
       `visto`, `contexto`, `pedirHoras`, `reservar`, `horasDe`,
       `filaDeCita`, `citasDe`, el mapa `SECCION`, `main()` y el cierre.
       `const SECCIONES = ["cerebro", "bandeja", "borrador", "sesion", "conexion"];`.
       Las secciones que aún no existen **no** se listan hasta su tarea.
    2. `seccionCerebro()`: `limpiarEstado()`, `encenderModo()`, pacientes
       0 a 3, y las doce filas de
       [plan § 11.1](plan.md#111-cerebro) en ese orden. La hora que se usa
       es la primera de cada respuesta de `pedirHoras`; si no hay horas, la
       fila falla con «sin horas» en el `extra`. El interruptor se apaga
       para las dos filas `A5` y se vuelve a encender con `encenderModo()`
       en un `finally`, seguido de `limpiarEstado()`.
    3. `package.json`, junto a los demás:
       `"test:e2e:correcciones-piloto": "node --env-file=.env scripts/e2e-correcciones-piloto.mjs"`.
  - **Hecho cuando**: `node --check scripts/e2e-correcciones-piloto.mjs`
    sale 0 y, con la app arriba (bloque de arriba), `SECCIONES=cerebro`
    termina en `12/12 comprobaciones OK` dos veces seguidas.
  - **Commit**: `test(077): guion E2E, sección cerebro`

- [x] **T17** · Secciones `bandeja` y `borrador`. *Necesita: T16, Q03* [B1, X6]
  - **Archivos**: `scripts/e2e-correcciones-piloto.mjs`.
  - **Qué hacer**: [plan § 11.2 y § 11.3](plan.md#112-bandeja). Las páginas
    se abren con `goto(..., { waitUntil: "domcontentloaded" })` y
    `waitForLoadState("load")`; **nunca `networkidle`**. Cada página se
    cierra en un `finally`. En `borrador`, espera la caja con
    `caja.waitFor({ timeout: 60000 })` (la primera carga de `/inbox` en
    `next dev` compila).
  - **Hecho cuando**: `SECCIONES=bandeja,borrador` termina en
    `2/2 comprobaciones OK` dos veces seguidas.
  - **Commit**: `test(077): guion E2E, secciones bandeja y borrador`

- [x] **T18** · Sección `sesion`. *Necesita: T17, Q04* [S1–S4, X5]
  - **Archivos**: `scripts/e2e-correcciones-piloto.mjs`.
  - **Qué hacer**: [plan § 11.4](plan.md#114-sesion), las siete filas en
    ese orden. Detalles:
    - Una función `entrar(page)`: `goto /login`, `getByLabel("Correo")`,
      `getByLabel("Contraseña")`, botón «Entrar», y espera a que la URL
      deje de contener `/login` (60 s).
    - `const tokenDe = async (ctx) => { … }` devuelve el token o lanza;
      **no lo imprimas** ni lo pongas en el `extra` de un `ok(`.
    - «A 30 días ± 1 hora»:
      `Math.abs(fecha - (Date.now() + 30 * 86_400_000)) < 3_600_000`.
    - En `S2 al cargar la app…`, el `waitForResponse` se registra **antes**
      del `reload` (aquí la carga es justo lo que dispara la petición); el
      predicado: `r.url().endsWith("/api/auth/get-session") && r.request().method() === "POST"`,
      con 60 s. La cabecera sale de `(await r.allHeaders())["set-cookie"]`;
      en el `extra` solo `"con set-cookie"` o `"sin set-cookie"`.
    - En `X5`, tras el `DELETE` no se llama a nada de la página: solo
      `until(() => page.url().includes("/login"), 90000)`.
    - El contexto se cierra en un `finally`.
  - **Hecho cuando**: `SECCIONES=sesion` termina en `7/7 comprobaciones OK`
    dos veces seguidas. Si una de las dos filas `S2` falla, lee
    [plan § 13](plan.md#13-riesgos-y-por-comprobar), puntos 1 y 2: **para y
    avisa**.
  - **Commit**: `test(077): guion E2E, sección sesion`

- [x] **T19** · Sección `conexion`. *Necesita: T18, Q05* [X2, X3, X4]
  - **Archivos**: `scripts/e2e-correcciones-piloto.mjs`.
  - **Qué hacer**: [plan § 11.5](plan.md#115-conexion), las seis filas en
    ese orden. El contexto es uno nuevo con la sesión del propietario
    (`nuevaSesion(78, PROPIETARIO)`), con su `addInitScript` y
    `page.clock.install()` antes del `goto`. Se cierra en un `finally`.
  - **Hecho cuando**: `SECCIONES=conexion` termina en
    `6/6 comprobaciones OK` dos veces seguidas, y el guion entero en
    `27/27 comprobaciones OK`.
  - **Commit**: `test(077): guion E2E, sección conexion`

- [x] **T20** · X1 en el guion de la app instalable. *Necesita: Q05* [X1]
  - **Archivos**: `scripts/e2e-pwa.mjs`, `tests/e2e/us-pwa.md`.
  - **Qué hacer**: [plan § 11.6](plan.md#116-x1-en-scriptse2e-pwamjs). La
    espera es un bucle propio (el guion no tiene `until`): hasta 40 vueltas
    de 500 ms comprobando `page.url().includes("/pipeline")` y que el
    cuerpo no contiene «Sin conexión». En `tests/e2e/us-pwa.md`, sube el
    número de comprobaciones al que imprima la última línea del guion y
    añade una línea sobre X1.
  - **Hecho cuando**: sobre una base nueva
    (`sh scratch/base-075.sh vocero_075_r_pwa && sh scratch/app-075.sh scratch/app-t20.log vocero_075_r_pwa`),
    `node --env-file=.env.e2e-075 scripts/e2e-pwa.mjs` imprime
    `OK  X1 al volver la red la página se recarga sola, sin tocar nada (20 s)`
    y no tiene más líneas `FALLA` que `scratch/q01-pwa.fallos`. Para la app.
  - **Commit**: `test(077): la página sin conexión vuelve sola, en el guion de la app instalable`

- [x] **Q06** · El guion en vivo. *Necesita: T16–T20*
  1. `pmset -g batt | head -1` → `AC Power`.
     `lsof -tiTCP:3260 -sTCP:LISTEN | wc -l` → `0`.
  2. ```bash
     sh scratch/base-075.sh && sh scratch/app-075.sh scratch/app-q06.log
     sh scratch/correr-075.sh e2e-correcciones-piloto q06
     sh scratch/parar-075.sh
     ```
     → `base nueva vocero_075_e2e`, `migrations applied successfully`,
     `health=200`, `q06 corrida 1 exit=0 fallos=0`,
     `q06 corrida 2 exit=0 fallos=0` y `0`.
  3. `tail -1 scratch/q06-1.log scratch/q06-2.log` → las dos dicen
     `27/27 comprobaciones OK`.
  4. Cada etiqueta de la [trazabilidad](#trazabilidad) está en verde en las
     dos corridas:

     ```bash
     for e in "A1 cada servicio del contexto trae especialidad" \
       "A2 sin horas ofrecidas ofertaVigente es null" \
       "A2 tras ofrecer Diseño de sonrisa el contexto lo dice" \
       "A3 reservar con otro servicio responde 409 servicio_distinto" \
       "A3 el 409 no crea cita ni cambia la oferta" \
       "A3 un servicioId inventado también es 409 servicio_distinto" \
       "A4 con el mismo servicio reserva y la cita queda con ese tipo" \
       "A2 después de reservar ofertaVigente vuelve a null" \
       "A4 sin servicioId reserva como hoy" \
       "A4 un servicioId vacío cuenta como ausente" \
       "A5 con el interruptor apagado el contexto no trae ofertaVigente ni especialidad" \
       "A5 con el interruptor apagado servicioId se ignora" \
       "B1 bajo «Sin asignar» se lee qué muestra" \
       "X6 lo escrito a medias sigue ahí después de recargar" \
       "S4 un navegador que nunca entró no ve el aviso" \
       "S1 la cookie y la sesión duran 30 días" \
       "S2 una lectura del servidor no alarga la sesión" \
       "S2 al cargar la app el navegador renueva la sesión y recibe la cookie" \
       "S3 si la sesión ya no vale, la pantalla de inicio lo dice" \
       "X5 con la sesión vencida la página lleva sola a iniciar sesión (90 s)" \
       "S4 después de «Cerrar sesión» no hay aviso" \
       "X4 el latido llega a la página como evento ping (35 s)" \
       "X2 con «Sin internet» la banda trae «Reintentar ahora»" \
       "X2 el botón quita la banda si el tiempo real funciona" \
       "X3 la banda se va sola aunque el navegador siga diciendo que no hay red (30 s)" \
       "X4 tras 80 s sin señales la página abre otra conexión y relee la lista" \
       "X4 la conexión nueva queda abierta y sin banda"; do
       for n in 1 2; do grep -qF "  OK  $e" scratch/q06-$n.log || echo "falta en la corrida $n: $e"; done
     done
     ```
     → no imprime nada.
  5. Sin secretos en los logs:
     `grep -ciE "session_token=|x-api-key|BOT_API_KEY=" scratch/q06-1.log scratch/q06-2.log`
     → `0` en los dos.
  6. Ni un 500 en la app:
     `grep -cE " 500 in |Unhandled" scratch/app-q06.log` → `0`.

---

## Fase 6 · Cierre

- [x] **T21** [P] · Guion en prosa, changelog y enmiendas. *Necesita: Q06*
  - **Archivos**: `tests/e2e/us-correcciones-piloto.md` (nuevo),
    `CHANGELOG.md`,
    `specs/075-agenda-por-profesional/contracts/agenda-profesionales.md`.
  - **Qué hacer**:
    1. `tests/e2e/us-correcciones-piloto.md`: mismo formato que
       `tests/e2e/us-borradores.md` (la nota «Automatizado en
       `scripts/e2e-correcciones-piloto.mjs` (27 comprobaciones)…», cómo se
       corre con `.env.e2e-075`, y las cinco secciones con lo que afirma
       cada una, en prosa).
    2. `CHANGELOG.md`, bajo «Sin publicar»: una entrada «Corregido» con
       cinco líneas (el tipo de cita al reservar; el texto de «Sin
       asignar»; la sesión de 30 días que se renueva y el aviso al expirar;
       la reconexión; el latido `ping`), y una «Añadido» con las dos llaves
       del contexto y `servicioId`. Sin nombres de clientes.
    3. El contrato de la 075: en § 1.1, una línea que dice que desde la 077
       cada servicio trae `especialidad` y `booking` trae `ofertaVigente`,
       con enlace a `../../077-correcciones-piloto-oral10/contracts/correcciones-piloto.md`;
       en § 1.3, la frase que dice que `servicioId` «se ignora» pasa a
       decir que `agendaId` se ignora y que `servicioId` se comprueba
       (`409 servicio_distinto`), con el mismo enlace.
  - **Hecho cuando**:
    `grep -c "servicio_distinto" specs/075-agenda-por-profesional/contracts/agenda-profesionales.md`
    → `1` o más; `grep -c "077" CHANGELOG.md` → `1` o más.
  - **Commit**: `docs(077): guion en prosa, changelog y enmiendas a los contratos`

- [x] **Q07** · Verificación final. *Necesita: T21*
  1. `pmset -g batt | head -1` → `AC Power`. `git status --short` → vacío.
  2. Los 21 commits de T01 a T21 están (bucle de Q02, paso 1, con todos los
     mensajes) → no imprime nada.
  3. Gate, con la app parada:
     `pnpm typecheck && pnpm lint && pnpm test > scratch/q07-test.log 2>&1; echo "exit=$?"; grep -E "Test Files|Tests " scratch/q07-test.log`
     → `exit=0`; los archivos de prueba son los de Q01 **más 2**
     (`sesion`, `tiempo-real`); las pruebas, las de Q01 más 37 o más.
     `pnpm build > /dev/null 2>&1; echo "build=$?"` → `build=0`.
  4. Cada caso con nombre de la [trazabilidad](#trazabilidad) existe:

     ```bash
     grep -oE '`077 [A-Z][0-9][^`]*`' specs/077-correcciones-piloto-oral10/tasks.md | tr -d '`' | sort -u > scratch/q07-casos.txt
     while IFS= read -r c; do grep -rqF "$c" tests/unit || echo "falta: $c"; done < scratch/q07-casos.txt
     wc -l < scratch/q07-casos.txt
     ```
     → ningún `falta:`; el número es `37`.
  5. El guion de la 077, dos veces sobre una base nueva: los pasos 2 a 6
     de la Q06, con el prefijo `q07`.
  6. Las regresiones:
     `sh scratch/regresion-077.sh q07 | tee scratch/q07-regresion.txt` →
     siete líneas. Para cada guion, ningún fallo que no estuviera en la
     línea base:

     ```bash
     for g in avisos-y-conexion pwa borradores cerebro-1 cerebro-2 gestion sin-bandera; do
       comm -13 scratch/q01-$g.fallos scratch/q07-$g.fallos | sed "s/^/nuevo en $g: /"
     done
     ```
     → no imprime nada. Y
     `grep -c "OK  X1 al volver la red la página se recarga sola" scratch/q07-pwa.log`
     → `1`.
  7. Nada fuera de sitio:
     `git diff "$(cat scratch/077-base.txt)"..HEAD --stat -- drizzle src/lib/db scripts/lib src/app/api/bot/availability src/server/agenda/availability.ts integraciones`
     → vacío.
  8. El nombre del cliente no entra en el código:
     `git diff "$(cat scratch/077-base.txt)"..HEAD -- src tests scripts docs public | grep -ciE "^\+.*oral ?10"`
     → `0`. Los únicos nombres de persona en pruebas y guiones son los de
     `DATOS` (Ruiz, Gómez, Pérez) y «Paciente <corrida>».
  9. `lsof -tiTCP:3260 -sTCP:LISTEN | wc -l` → `0`.

- [x] **T22** · Casillas y estado. *Necesita: Q07*
  - **Archivos**: `specs/077-correcciones-piloto-oral10/tasks.md`,
    `specs/077-correcciones-piloto-oral10/spec.md`.
  - **Qué hacer**: marca las casillas hechas; en la nota de estado de este
    archivo, los números reales de Q07 (archivos y pruebas unitarias, las
    comprobaciones de cada guion); en `spec.md`, **Estado** pasa a
    «construido y verificado; falta la salida a Oral 10 (O01–O05)». Anota
    también qué «por comprobar» de [plan § 13](plan.md#13-riesgos-y-por-comprobar)
    quedó confirmado.
  - **Commit**: `docs(077): tareas y estado al día`

---

## Fase 7 · Salida a Oral 10

**Las hace el dueño, o el agente `deploy-ops` con su aprobación escrita en
cada paso. Ningún agente hace `push`, une ramas ni despliega por su cuenta.**

- [x] **O01** [P] · El encargo de Nea. *Necesita: la aprobación del dueño.*
  > **Hecho el 30 de diciembre de 2026.** Lo hizo un agente en el proyecto de Nea: PR #6 (N1–N8) y PR #7 (`pypdf` 7.4.2, que corregía la auditoría de dependencias en rojo), los dos unidos a `main` del fork con sus cuatro comprobaciones en verde. Versión `v2.1.0-fork.5`, commit `dd3c7d5`. Sin probar: nada con un modelo real ni contra un CRM real con la 077.
  1. Un agente en el proyecto Nea (`sramzz/nea-agent`) recibe
     [nea.md](nea.md) y el [contrato](contracts/correcciones-piloto.md).
     Nea no se edita desde este repositorio. Puede empezar el primer día:
     trabaja contra el contrato escrito y contra un CRM sin la 077.
  2. Si las specs 078–080 traen encargo para Nea, van en **la misma
     versión**.
  3. Antes de construir N1, si se puede: los registros de Nea de las dos
     conversaciones del caso (ver nea.md, «Antes de empezar»).
  4. Informa con: PR, etiqueta y digest de la imagen (se espera
     `2.1.0-fork.5`), y la prueba de cada punto N1–N8.

- [x] **O02** · Unir, respaldar y desplegar el CRM. *Necesita: T22 y la aprobación escrita del dueño.*
  > **Hecho el 30 de diciembre de 2026.** Rama unida a `codex/coolify-deploy` tras repetir el orquestador la compuerta (258 archivos, 4150 pruebas) y los guiones `e2e-correcciones-piloto` (27/27, dos veces) y `e2e-profesionales-cerebro` (28/28, dos veces). Copias de la base y de los archivos en `success` (06:49 UTC), una después de la otra. Despliegue `ywbk7c04n0efpel71j5kdrnj` terminado; `/api/health` 200 tres veces con `commit 18b5660`, `commitVerified: true`. Sin mirar: los registros del arranque (el token no los lee) y las filas de `session` de producción.
  1. Une `077-correcciones-piloto-oral10` a `codex/coolify-deploy`. No hay
     migración. Conflictos posibles si la 078, la 079 o la 080 ya entraron:
     `docs/openapi.json`, `src/server/agenda/service.ts`,
     `src/server/agenda/profesionales/contexto.ts`, `CHANGELOG.md`,
     `package.json` — en todos, «las dos cosas»
     ([plan § 12](plan.md#12-convivencia-con-las-otras-specs)). Tras unir:
     `pnpm typecheck && pnpm lint && pnpm test` en verde.
  2. `git push` de `codex/coolify-deploy` a los **dos** remotos (`vocero` y
     `origin`). Sin `--force`.
  3. Con `deploy-ops`: copia de seguridad de la base de Oral 10; despliegue
     manual en Coolify.
  4. Sin manos, con `deploy-ops`:
     - `GET https://<dominio de Oral 10>/api/health` → 200.
     - `curl -sN --max-time 40 -H "cookie: <la sesión del dueño>" https://<dominio>/api/events | grep -c "^event: ping"`
       → `1` o más (el latido llega como evento a través del proxy). La
       cookie no se imprime ni se guarda.
     - Con la sesión del dueño: `GET /api/agent/profile` → 200 (la sesión
       de antes del despliegue sigue valiendo).
     - Solo lectura, si `deploy-ops` puede leer la base:
       `SELECT created_at, expires_at, updated_at FROM session ORDER BY created_at DESC LIMIT 5`
       → anótalo ([plan § 13](plan.md#13-riesgos-y-por-comprobar), punto 6);
       tras abrir la app el dueño, su fila pasa a expirar a 30 días.
  5. Si algo falla: `deploy-ops` vuelve a la imagen anterior y avisa.

- [x] **O03** · El texto del trato en el perfil. *Necesita: la aprobación del dueño.* [U1]
  > **Hecho el 30 de diciembre de 2026.** Con la sesión del dueño. `tone` quedó en 412 caracteres y contiene «señal inequívoca»; `instructions` contiene «No cuentan» y ya no «aunque sea una vez»; el resto de los dos textos, igual. Se conservaron «Los ejemplos con tú… se adaptan igual» y «Nunca mezcles tú y usted». La copia de antes quedó fuera del repositorio.
  1. Con la sesión del dueño: `GET /api/agent/profile` → guarda `tone` e
     `instructions` en un archivo fuera del repositorio (la copia para
     volver atrás).
  2. Arma los textos nuevos con [plan § 8](plan.md#8-el-texto-del-perfil-u1):
     en `tone`, sustituye la frase del trato; en `instructions`, sustituye
     el párrafo que empieza por «Trato:». Comprueba que `tone` tiene 500
     caracteres o menos; si no cabe, **para**: el dueño decide qué recortar.
  3. `PUT /api/agent/profile` con `{ "tone": "…", "instructions": "…" }` →
     200.
  4. `GET /api/agent/profile` → `tone` contiene «señal inequívoca»,
     `instructions` contiene «No cuentan» y ya no contiene «aunque sea una
     vez».
  5. **Vuelta atrás**: `PUT` con la copia del paso 1.

- [x] **O04** · La versión nueva de Nea. *Necesita: O01, O02 y la aprobación escrita del dueño.*
  > **Hecho el 30 de diciembre de 2026.** Commit `18b5660` (`2.1.0-fork.5@sha256:252929a3…`, el digest comprobado en el registro), desplegado junto con la O02. Con la sesión del dueño, `GET /api/agent/brain-status`: versión `2.1.0-fork.5`, commit `dd3c7d5`, alcanzable, despacho activo.
  1. En `integraciones/nea/Dockerfile`, la línea `FROM` pasa a la etiqueta y
     el digest que informó la O01
     (`FROM ghcr.io/sramzz/nea-agent:<etiqueta>@sha256:<digest>`). Un commit
     propio: `chore(nea): imagen <etiqueta> (077)`. `push` a los dos remotos.
  2. Con `deploy-ops`: despliegue manual; `/api/health` → 200; en los
     registros del CRM, `[boot] despacho al cerebro activo`.
  3. **Vuelta atrás**: la línea `FROM` anterior
     (`2.1.0-fork.4@sha256:23cd869a…`, ver `git log -p integraciones/nea/Dockerfile`)
     y redesplegar.

- [ ] **O05** · La prueba en vivo de lo que falló. *Necesita: O02, O03, O04.* **Solo el dueño**, por WhatsApp, desde un número propio.
  1. **El especialista.** Pide una cita «con el especialista en implantes»
     (con tus palabras). Debe pasar: el agente nombra el tipo de cita al
     ofrecer horarios; pregunta **una** vez si confirma, y en ese mismo
     mensaje avisa de los recordatorios; la confirmación nombra el tipo de
     cita. En Citas, la cita tiene **ese** tipo y su duración.
  2. **La valoración.** En otra conversación, pide «una valoración
     general». Lo mismo: se ofrece, se confirma y queda guardada como la
     valoración (el tipo por defecto).
  3. **Otro día.** En una de las dos, antes de confirmar, pide «¿y otro
     día?». Los horarios nuevos siguen siendo del mismo tipo de cita.
  4. **El trato.** En una conversación, contesta con una sola palabra
     ambigua (por ejemplo «su»): el agente sigue de tú. En otra, escribe
     «¿me puede agendar…?»: el agente pasa a usted y **todo** el mensaje,
     confirmación incluida, queda sin mezcla.
  5. Cancela desde el panel las citas de prueba.
  6. Si algo no sale así: anota la hora y la frase (sin nombres) para el
     proyecto Nea. El CRM ya no guarda un tipo distinto del que el agente
     dice reservar: si el agente se equivoca al reservar, la persona recibe
     horarios nuevos en vez de una cita mal guardada.

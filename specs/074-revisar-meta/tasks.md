# Tareas 074 — Revisar la conexión con Meta

[Spec](spec.md) · [Plan](plan.md)

> **Estado (19 dic 2026): hecha.** Unida en `codex/coolify-deploy` y desplegada en Oral 10 el 11 de diciembre. Casillas marcadas el 19 de diciembre tras comprobar que los archivos, las pruebas, el guion E2E y los commits de cada tarea existen.

## Cómo leer esta lista

- **T·· = desarrollo. Q·· = verificación.** Cada `T` tiene su `Q`. Quien
  programa corre su `Q` como autocomprobación. Otra persona la repite antes
  de dar la tarea por buena.
- **«Necesita»**: las tareas que deben estar verificadas antes de empezar.
- **[P]**: se puede hacer en paralelo con otra [P] de la misma fase.
- **Trabajo**: todo en el worktree `/Users/sramzzs4d/Projects-sramzz/self-vocero-074`,
  rama `074-revisar-meta`. Un commit por tarea, en español:
  `feat(074): …`, `test(074): …`, `docs(074): …`. Sin `push`.
- **Los documentos ya están en su commit** (`docs(074): spec, plan y tareas`).
  Si una tarea obliga a corregir el plan, corrígelo en el commit de esa tarea
  y dilo en el mensaje.
- **Reglas que no se discuten** (`CLAUDE.md` y `AGENTS.md`):
  - toda consulta pasa por `scoped()`;
  - **ningún secreto** en logs, respuestas ni salida de consola: ni el token,
    ni el verify token, ni URLs de webhook, ni los valores de `.env` o
    `.env.e2e-074`;
  - el mock vive tras `mockGuard()`;
  - no se editan las pruebas existentes para que pasen.
- **Ninguna llamada nueva a Meta escribe** (spec D1). Si te ves escribiendo
  `method: "POST"` en `src/server/whatsapp/revisar-meta.ts`, para.
- **Un archivo de pruebas suelto** se corre así: `pnpm test tests/unit/<archivo>.test.ts`,
  **sin `--`**. Con `--`, pnpm 11 se lo pasa a vitest y vitest corre todo.
- **El límite de la ruta**: 6 revisiones por minuto por organización, en
  memoria. Si una comprobación a mano o un guion recibe 429, espera 60 s o
  reinicia `next dev`.
- **Si un guion E2E falla en el login con 429**, es el límite de inicios de
  sesión (10 cada 10 minutos por IP). Reinicia `next dev` y vuelve a
  correrlo.

---

## Fase 0 · Preparación

- [x] **T00** · Entorno del worktree. *Necesita: —*
  1. `cd /Users/sramzzs4d/Projects-sramzz/self-vocero-074 && pnpm install --frozen-lockfile`.
  2. Crea `.env.e2e-074` como dice el [plan, § Entorno local](plan.md#entorno-local-para-la-e2e).
     Lee `../self-vocero/.env` sin imprimir sus valores; por ejemplo, con un
     script que copie las líneas que hacen falta.
  3. Crea la base `vocero_074` y migra. Si la base ya existe, no la borres:
     migra encima.
  4. Línea base, **antes de tocar nada**: `pnpm typecheck && pnpm lint && pnpm test`.
     Anota cuántas pruebas pasan.
  5. Arranca la app en el puerto 3274, como dice el plan.
  - Esta tarea no deja commit.
- [x] **Q00**
  1. `git status` no muestra `.env.e2e-074`.
  2. La línea base está en verde. Si no, para y avisa.
  3. `curl -s http://localhost:3274/api/health` responde.

## Fase 1 · Cimientos

- [x] **T01** [P] · Tiempo máximo en `graphRequest`. *Necesita: Q00*
  - **Archivo**: `src/lib/meta/client.ts`, como el
    [plan, § graphRequest](plan.md#graphrequest).
  - **Qué hacer**:
    1. Añade `timeoutMs?: number` a `opts`, con una línea de comentario en
       español.
    2. Si viene, `fetch` recibe `signal: AbortSignal.timeout(opts.timeoutMs)`
       con un spread condicional. Si no viene, el `init` de `fetch` **no
       lleva** la clave `signal`.
    3. Envuelve `await res.text()` en su propio `try`/`catch`, que lanza
       `MetaApiError` con `status: 0`. Hoy está fuera del `try` y un cuerpo
       colgado escaparía como otro tipo de error.
  - **Prueba unitaria**: `tests/unit/graph-timeout.test.ts`, con los **tres**
    casos del plan.
- [x] **Q01**
  1. `pnpm test tests/unit/graph-timeout.test.ts` en verde: 3 pruebas.
  2. `pnpm test` completo en verde: nadie más cambió de comportamiento.
- [x] **T02** [P] · Lo puro. *Necesita: Q00*
  - **Archivo**: `src/lib/revisar-meta.ts`, nuevo, con todo lo de
    [«Tipos»](plan.md#tipos-srclibrevisar-metats) y
    [«Lo puro»](plan.md#lo-puro-srclibrevisar-metats), incluidas las
    subsecciones «Los veredictos», «Textos» e «informeEnTexto».
  - Ningún import de `@/server/*`, `node:*`, `@/lib/db` ni `@/lib/env`.
  - Los veredictos siguen los **pasos numerados** del plan, en ese orden. No
    los reordenes: el orden es la regla.
  - **Prueba unitaria**: `tests/unit/revisar-meta.test.ts`, con todos los
    casos del plan: una prueba por paso numerado de cada veredicto, más la de
    la cuenta `extra`. Importa `sameWebhookPath` y `hostOf` de
    `@/server/whatsapp/connect` para `clasificarRuta`: **T02 necesita
    exportarlas**. Haz ese cambio de `connect.ts` aquí (añade `export` a las
    tres funciones y nada más) y T03 ya lo encuentra hecho.
- [x] **Q02**
  1. `pnpm test tests/unit/revisar-meta.test.ts` en verde.
  2. Comprueba que el archivo no importa nada de servidor:
     `grep -n "from \"@/server\|from \"node:\|@/lib/db\|@/lib/env" src/lib/revisar-meta.ts`
     no devuelve nada.
  3. Compara `TEXTOS` con la tabla del plan, letra por letra, comillas «»
     incluidas.
  4. `git diff src/server/whatsapp/connect.ts` muestra solo tres `export`
     añadidos.

## Fase 2 · Servidor y ruta

- [x] **T03** · El servidor. *Necesita: Q01, Q02*
  - **Archivo**: `src/server/whatsapp/revisar-meta.ts`, nuevo:
    `revisarConexionMeta` y `describirErrorDeMeta`, como el
    [plan](plan.md#el-servidor-srcserverwhatsapprevisar-metats).
  - **Detalles que importan**:
    - `Credentials` se importa con `import type`.
    - `Promise.all` sobre **todas** las lecturas de Meta: número y cada
      cuenta. La de la base puede ir en el mismo `Promise.all`, pero **sin**
      `leer()`: si falla, la ruta da 500 (spec D6).
    - Cada lectura de Meta, dentro de `leer()`. Ninguna puede rechazar el
      `Promise.all`.
    - La llamada de `new_name_status,new_display_name` es best-effort. Si
      falla, no marca la sección `nombre` como fallida.
    - La paginación de plantillas copia el bucle de `syncTemplates`
      (`src/server/whatsapp/templates.ts`, líneas ~306–326): `paging.next`,
      `after`, cursor repetido y tope de 100 páginas. Pide
      `fields=name,language,status&limit=100`.
    - `MetaApiError` con `subcode === 2388339` en plantillas →
      `{ ok: true, valor: { tipo: "no_guarda" } }`.
    - `describirErrorDeMeta` evalúa su tabla en el orden del plan.
  - **Prueba unitaria**: `tests/unit/revisar-meta-servidor.test.ts`, con los
    casos del plan. El `fetch` falso responde **por URL**, no por orden, y
    mira `new_name_status` antes que `name_status`.
- [x] **Q03**
  1. `pnpm test tests/unit/revisar-meta-servidor.test.ts` en verde.
  2. `grep -n "method\|console\." src/server/whatsapp/revisar-meta.ts` no
     devuelve nada.
  3. `pnpm test tests/unit/cuenta-de-mensajes.test.ts` sigue en verde.
- [x] **T04** · La ruta. *Necesita: Q03*
  - **Archivo**: `src/app/api/settings/whatsapp/revisar/route.ts`, nuevo,
    con el [contrato del plan](plan.md#contrato-de-la-ruta) y su orden de
    comprobaciones: 403, 422, 429, 409.
  - **Imports**:
    - `withAuth` y `apiError`, de `@/lib/api`;
    - `checkRateLimit`, de `@/lib/rate-limit`;
    - `getCredentialsByOrg`, de `@/server/whatsapp/credentials`;
    - `revisarConexionMeta`, de `@/server/whatsapp/revisar-meta`.
  - **Prueba unitaria**: `tests/unit/revisar-meta-ruta.test.ts`, con los
    seis casos del plan. El mock de `@/lib/auth/session` exporta también la
    clase `UnauthorizedError`, y `beforeEach` llama a `resetRateLimit()`.
- [x] **Q04**
  1. `pnpm test tests/unit/revisar-meta-ruta.test.ts` en verde.
  2. Con la app de T00 corriendo, sin sesión:
     `curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3274/api/settings/whatsapp/revisar`
     → `401`.

## Fase 3 · El mock

- [x] **T05** · El wa-mock sabe contestar y dejarse sembrar. *Necesita: Q00*
  - **Archivos**:
    - `src/server/dev/wa-mock-state.ts`;
    - `src/app/api/dev/wa-mock/graph/[...path]/route.ts`;
    - `src/app/api/dev/wa-mock/revisar/route.ts`, nuevo.

    Todo como el [plan, § El wa-mock](plan.md#el-wa-mock).
  - **Orden en el GET de Graph**:
    - lo de `fallan`/`colgadas` va justo después de
      `if (token.endsWith("-invalid"))`;
    - los cuatro manejadores nuevos van entre el bloque de
      `webhook_configuration` y el de `paid_messaging_account_id`, **en el
      orden del plan**: `health_status`, `new_name_status`, `name_status`,
      `currency`.
  - **Plantillas por cuenta**: una variable local `lista` y sus **tres**
    usos. `state.templates` no se reasigna nunca.
  - **`salud`** guarda solo el valor de `health_status` (lo de dentro). El
    manejador lo envuelve en `{ id, health_status: … }`.
  - **El `POST` de siembra**: los registros se mezclan por clave (`null`
    borra la clave), los arreglos se reemplazan. `POST` y `DELETE` responden
    `{ ok: true }`.
  - Añade los seis campos nuevos también al bloque `??=` de
    `getWaMockState()`, como los demás. Un `next dev` que ya estaba corriendo
    los necesita.
- [x] **Q05**
  1. Con la app corriendo:
     1. `curl -s -X POST http://localhost:3274/api/dev/wa-mock/revisar -H 'content-type: application/json' -d '{"nombres":{"PN-x":{"name_status":"DECLINED"}}}'`
        → `{"ok":true}`.
     2. `curl -s "http://localhost:3274/api/dev/wa-mock/graph/v25.0/PN-x?fields=verified_name,name_status,quality_rating,account_mode"`
        trae `"name_status":"DECLINED"`.
     3. `curl -s "http://localhost:3274/api/dev/wa-mock/graph/v25.0/PN-x?fields=new_name_status,new_display_name"`
        **no** trae `verified_name`. Si lo trae, el orden está mal.
  2. `curl -s "http://localhost:3274/api/dev/wa-mock/graph/v25.0/123?fields=name,currency"`
     trae `currency`. **No** trae «Página de prueba Vocero». Si la trae, el
     orden está mal.
  3. `curl -s "http://localhost:3274/api/dev/wa-mock/graph/v25.0/123?fields=health_status"`
     trae `"health_status":{"can_send_message":"AVAILABLE"}`.
  4. Siembra `{"plantillasPorCuenta":{"123":[]}}` y pide
     `GET …/graph/v25.0/123/message_templates?limit=100`: `data` vacío. Pide
     lo mismo con `456`: lista todas.
  5. `curl -s -X DELETE http://localhost:3274/api/dev/wa-mock/revisar`
     → `{"ok":true}`, y el paso 1.2 vuelve a dar `APPROVED`.
  6. Regresión, cada uno con código 0:
     - `node --env-file=.env.e2e-074 scripts/e2e-cuenta-de-mensajes.mjs`;
     - `node --env-file=.env.e2e-074 scripts/e2e-templates-sync.mjs`;
     - `node --env-file=.env.e2e-074 scripts/e2e-recuperar-webhook.mjs`.

## Fase 4 · La pantalla

- [x] **T06** · La tarjeta. *Necesita: Q04, Q05*
  - **Archivos**:
    - `src/components/settings/revisar-meta-card.tsx`, nuevo, como el
      [plan, § La tarjeta](plan.md#la-tarjeta-revisar-meta-cardtsx);
    - `src/components/settings/whatsapp-wizard.tsx`: **solo dos líneas**,
      el `import { RevisarMetaCard } from "./revisar-meta-card";` junto al de
      `EntregasCard`, y el montaje del plan
      (`{connection && webhook && <RevisarMetaCard />}`, con su comentario)
      entre el bloque de `WebhookCard` y el de `EntregasCard`.
  - **No revisa al montarse.** Ningún `useEffect` llama a la ruta.
  - **Textos y etiquetas**: siempre de `TEXTOS` y de las etiquetas de
    `src/lib/revisar-meta.ts`.
  - **Accesibilidad**: cada bloque es `<section aria-label="…">` con el
    título exacto del bloque. El botón queda deshabilitado mientras revisa.
    El error se pinta con `role="alert"`.
- [x] **Q06**
  1. `pnpm typecheck && pnpm lint` en verde.
  2. En el navegador, con la sesión iniciada, en
     `http://localhost:3274/settings/whatsapp`:
     1. guarda una conexión de prueba y siembra el caso de Oral 10 con los
        pasos 1.2 a 1.4 de la E2E del plan;
     2. abre la pestaña Red: al cargar la página **no** hay ninguna petición
        a `/api/settings/whatsapp/revisar`;
     3. la tarjeta aparece debajo de «Webhook de WhatsApp»;
     4. «Revisar ahora» pinta los cuatro bloques;
     5. «Copiar informe» copia texto.

     Haz una captura de pantalla como evidencia.
  3. Tema oscuro y celular, con la ventana a 390 px de ancho: se lee y nada
     se sale de la tarjeta.
  - No corras `pnpm build` con `next dev` encendido: comparten `.next/`. El
    `build` lo corre Q08.

## Fase 5 · E2E y cierre

- [x] **T07** · Guion E2E. *Necesita: Q05, Q06*
  - **Archivos**:
    - `scripts/e2e-revisar-meta.mjs`, con los 9 pasos del
      [plan](plan.md#e2e-scriptse2e-revisar-metamjs), en ese orden. El
      límite de 6 por minuto depende de él;
    - `tests/e2e/us-revisar-meta.md`, el guion humano;
    - `package.json`:
      `"test:e2e:revisar-meta": "node --env-file=.env scripts/e2e-revisar-meta.mjs"`,
      junto a los demás `test:e2e:*`.
  - **Lo que más fácil se equivoca**:
    - todo lo lento (navegador, login, conexión, plantilla, siembra, abrir
      la página) va **antes** de la revisión 1. Después, `t0`;
    - el login del navegador va con
      `ctx.request.post(\`${BASE}/api/auth/sign-in/email\`, { headers: { origin: BASE }, data: { email, password } })`,
      con la misma `x-forwarded-for` en `extraHTTPHeaders`;
    - la conexión se guarda con `messagingAccountId: ""`;
    - la cuenta `extra`: comprueba que su `faltan` **no incluye**
      `aviso_074_<stamp>`. No compruebes que esté vacía;
    - las fotos de AC13 son dos: `/api/dev/wa-mock/webhooks` y las
      plantillas de `EXTRA`;
    - **nunca** pases a `ok()` como detalle la foto de webhooks ni el JSON
      del diagnóstico: llevan secretos. Las comprobaciones con el verify
      token se escriben `VERIFY && !texto.includes(VERIFY)`;
    - en el navegador, cada frase se busca dentro de su
      `getByRole("region", { name: … })`. Nada de `waitForTimeout`.
- [x] **Q07**
  1. `PLAYWRIGHT_CHROMIUM_EXECUTABLE=<ruta del plan> node --env-file=.env.e2e-074 scripts/e2e-revisar-meta.mjs`
     → código 0, todo en ✓. Pega la salida. Comprueba a ojo que la salida no
     trae ninguna URL `/api/webhooks/`.
  2. Espera **60 s** y córrelo una segunda vez: sigue en verde. Comprueba
     que la limpieza funciona y que los IDs con `stamp` no chocan.
  3. Repite las tres regresiones de Q05.6.
- [x] **T08** · Documentación. *Necesita: Q07*
  1. En `CHANGELOG.md`, «Sin publicar» → «Nuevo»: «**Revisar la conexión
     con Meta** (spec 074)», con lo que ve quien administra. Usa el tono de
     las entradas vecinas.
  2. En `specs/README.md`, una fila para la 074, carril «Ligero», con el
     mismo formato que la fila de la 069.
  3. El mapa del código, en dos archivos:
     - `CLAUDE.md`: en la fila «El canal WhatsApp (Graph API)» de la tabla
       del mapa, añade al final de la segunda columna
       ` · diagnóstico de solo lectura: src/server/whatsapp/revisar-meta.ts + src/lib/revisar-meta.ts`;
     - `AGENTS.md`: en la fila que empieza con `` | `whatsapp/` | ``
       (cerca de la línea 105), añade «, diagnóstico de solo lectura» a la
       segunda columna y `revisar-meta.ts` a la lista de la tercera.
- [x] **Q08**
  1. Para `next dev`. Puerta completa: `pnpm typecheck && pnpm lint && pnpm build && pnpm test`
     en verde. El número de pruebas es la línea base más las nuevas.
  2. `git log --oneline codex/coolify-deploy..074-revisar-meta`: el commit de
     documentos y un commit por tarea con código. `git status` limpio.
  3. No borres `vocero_074`: la usa la verificación independiente.

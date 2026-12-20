# Tareas 073 — Plantillas al día

[Spec](spec.md) · [Plan](plan.md)

> **Estado (19 dic 2026): hecha.** Unida en `codex/coolify-deploy` y desplegada en Oral 10 el 11 de diciembre. Casillas marcadas el 19 de diciembre tras comprobar que los archivos, las 13 pruebas, el guion E2E y los commits de cada tarea existen.

## Cómo leer esta lista

- **T·· = desarrollo. Q·· = verificación.** Cada `T` tiene su `Q`. Quien
  programa corre su `Q` como autocomprobación. Otra persona la repite antes
  de dar la tarea por buena.
- **«Necesita»**: las tareas que deben estar verificadas antes de empezar.
- **Trabajo**: todo en el worktree `/Users/sramzzs4d/Projects-sramzz/self-vocero-073`,
  rama `073-plantillas-al-dia`. Un commit por tarea, en español, con el
  formato de la casa: `feat(073): …`, `test(073): …`, `docs(073): …`. Sin
  `push`.
- **Los documentos ya están en su commit** (`docs(073): spec, plan y tareas`).
  Si una tarea obliga a corregir el plan, corrígelo en el commit de esa tarea
  y dilo en el mensaje.
- **Reglas que no se discuten** (`CLAUDE.md` y `AGENTS.md`):
  - toda consulta pasa por `scoped()`;
  - no se escriben secretos en logs ni en la salida. Tampoco los valores de
    `.env` ni de `.env.e2e-073`;
  - los mocks viven tras `mockGuard()`;
  - no se editan las pruebas existentes para que pasen.
- **Un archivo de pruebas suelto** se corre así: `pnpm test tests/unit/<archivo>.test.ts`,
  **sin `--`**. Con `--`, pnpm 11 se lo pasa a vitest y vitest corre todo.
- **Si un guion E2E falla en el login con 429**, es el límite de inicios de
  sesión (10 cada 10 minutos por IP), que vive en memoria. Reinicia `next dev`
  y vuelve a correrlo.

---

## Fase 0 · Preparación

- [x] **T00** · Entorno del worktree. *Necesita: —*
  1. `cd /Users/sramzzs4d/Projects-sramzz/self-vocero-073 && pnpm install --frozen-lockfile`.
  2. Crea `.env.e2e-073` como dice [plan.md § Entorno local](plan.md#entorno-local-para-la-e2e).
     Lee `../self-vocero/.env` sin imprimir sus valores; por ejemplo, con un
     script que copie las líneas que hacen falta.
  3. Crea la base `vocero_073` con las credenciales del `DATABASE_URL` y
     migra: `DATABASE_URL=… pnpm db:migrate`. Debe terminar sin error. Si la
     base ya existe, no la borres: migra encima.
  4. Corre `pnpm typecheck && pnpm lint && pnpm test` **antes de tocar
     nada**. Guarda el número de pruebas que pasan. Es la línea base.
  5. Arranca la app como dice el plan, en el puerto 3273, y deja que
     responda `http://localhost:3273/api/health`.
  - Esta tarea no deja commit.
- [x] **Q00**
  1. `git status` no muestra `.env.e2e-073`: está ignorado.
  2. La línea base está en verde. Si no lo está, para y avisa. No es tarea de
     la 073 arreglarla.
  3. `curl -s http://localhost:3273/api/health` responde.

## Fase 1 · El servidor

- [x] **T01** · La regla y el sync. *Necesita: Q00*
  - **Archivo**: `src/server/whatsapp/templates.ts`.
  - **Qué hacer**:
    1. Debajo de `importableTemplate`, añade `cuerpoDeMeta`, `CambioDeSync` y
       `cambiosDeSync`, exportadas y tal cual las da el plan, con su
       comentario en español. Usa los `countVariables` y
       `validateBodyVariables` que el archivo ya importa de `@/lib/templates`.
       No crees otro regex.
    2. Renombra el cuerpo de `syncTemplates` (empieza en la línea ~298) a
       `export async function syncTemplatesDetalle(organizationId: string): Promise<ResultadoSync>`.
       Exporta `type ResultadoSync`.
    3. Antes del bucle, crea `textos` y el `Set` `tocadas`, como dice el plan.
    4. Cambia la búsqueda del `match`: primero por ID, después por `name` +
       `language`; si la fila ya está en `tocadas`, `continue`. El código está
       en el plan.
    5. En la rama que **casa** con una fila, reemplaza la comparación y el
       `update` por el bloque del plan: `tocadas.add(match.id)` **antes** de
       `cambiosDeSync`, después el `update` con `...cambio.set` y el
       `textos.push`. La rama de importación (sin `match`) no cambia.
    6. Devuelve `{ updated, textos }`.
    7. Debajo, deja `export async function syncTemplates(organizationId: string): Promise<number>`
       como envoltorio que devuelve `.updated`. Conserva el comentario
       original de `syncTemplates` y añade una línea que explique por qué
       existe el envoltorio.
  - **Prueba unitaria**: `tests/unit/plantillas-al-dia.test.ts`, nuevo, con
    los **13 casos** de la tabla del plan.
    - Copia de `tests/unit/cuenta-de-mensajes.test.ts` **solo** las líneas
      1–83 (cabecera, `env`, `creds`, los `vi.mock` y la base falsa `db`),
      97–99 (`fetchMock` y `respond`) y 111–134 (`beforeEach` y
      `afterEach`). Ajusta el comentario de cabecera a la 073.
    - No copies `URL_PROPIA`, `RUTA_PROPIA`, `G`, `metaError`, `call` ni los
      imports de `connect` y `credentials`: sin uso, `pnpm lint` falla.
    - Importa solo `{ cambiosDeSync, cuerpoDeMeta, syncTemplates, syncTemplatesDetalle }`
      de `@/server/whatsapp/templates`.
    - Cada fila de `db.local` lleva `id`, `name`, `language`, `status`,
      `category`, `body`, `waTemplateId` y `rejectionReason`. La excepción es
      el caso «fila sin `body`», que lo omite a propósito.
    - Para Meta, usa `respond({ data: [...] })` con los `components` como los
      manda Meta: `[{ type: "BODY", text: "…" }]`. Una sola llamada a
      `respond` basta: sin `paging.next`, el sync no pide otra página.
- [x] **Q01**
  1. `pnpm test tests/unit/plantillas-al-dia.test.ts`: los 13 casos en verde.
  2. `pnpm test tests/unit/cuenta-de-mensajes.test.ts tests/unit/templates.test.ts`
     en verde, y `git diff --stat` **no** muestra esos dos archivos (AC6).
  3. `git diff src/server/whatsapp/templates.ts` cambia solo esto:
     - las funciones y tipos nuevos;
     - el nombre y el retorno del sync;
     - la búsqueda del `match` y la rama del `match`;
     - el envoltorio.

     `importableTemplate`, `createTemplate`, `sendTemplate` y
     `applyTemplateStatusEvent` quedan intactas.
  4. `pnpm typecheck && pnpm lint` en verde.

## Fase 2 · La ruta y la pantalla

- [x] **T02** · `POST /api/templates/sync` responde `textos`. *Necesita: Q01*
  - **Archivo**: `src/app/api/templates/sync/route.ts`.
  - **Qué hacer**:
    1. Importa `syncTemplatesDetalle` en lugar de `syncTemplates`.
    2. Responde `Response.json({ ok: true, updated, textos })`.
    3. Lo demás queda igual: el permiso `negocio.configurar`, los 403 y los
       errores de `TemplateError`.
- [x] **T03** · Ajustes → Plantillas. *Necesita: Q01*
  - **Archivo**: `src/components/settings/templates-client.tsx`.
  - **Qué hacer**: los seis puntos de «La pantalla» del plan.
    - Mensaje de una plantilla: `«${name}» (${language})`.
    - Aviso de variables: `«${name}» (${language}) pasó de ${variablesAntes} a ${variablesAhora} variables: revisa Ajustes → Agenda → Recordatorios y avisos`.
    - La línea `if (!silent || data.updated > 0) void refetch();` (~144) se
      queda igual.
    - El `useEffect` del sync silencioso (~156–158) no cambia.
- [x] **Q02-03**
  1. `pnpm typecheck && pnpm lint` en verde.
  2. Con la app de T00 corriendo y una sesión iniciada en el navegador,
     `http://localhost:3273/settings/templates` muestra el botón
     «Actualizar desde Meta». Al pasar el ratón, sale el `title` nuevo.
  3. En la pestaña Red del navegador, el `POST /api/templates/sync` del
     montaje responde con `textos` como arreglo.
  - No corras `pnpm build` con `next dev` encendido: comparten `.next/`. El
    `build` lo corre Q06.

## Fase 3 · El mock y la E2E

- [x] **T04** · El texto se puede cambiar «en Meta». *Necesita: Q00*
  - **Archivo**: `src/app/api/dev/wa-mock/template-status/route.ts`, como
    dice el plan.
  - El campo nuevo se lee como `body.data.body`: `body` ya es el nombre del
    resultado de `parseBody`.
  - `components` se castea a `{ type?: string; text?: string }[] | undefined`
    antes del `find`.
  - El cambio de texto va dentro del `if (tpl) { … }` y **antes** de la rama
    `notify === false`. Así se aplica también cuando no se entrega el
    webhook.
  - `event` sigue siendo obligatorio. No lo hagas opcional.
- [x] **Q04**
  1. Con la app corriendo y la conexión guardada:
     1. crea una plantilla con `POST /api/templates`;
     2. llama a `POST /api/dev/wa-mock/template-status` con
        `{ wabaId, name, language: "es", event: "APPROVED", notify: false, body: "Nuevo {{1}}" }`;
     3. llama a `GET http://localhost:3273/api/dev/wa-mock/graph/v25.0/<wabaId>/message_templates?limit=100`.

     El `components` de esa plantilla trae «Nuevo {{1}}».
  2. Sin `body`, el endpoint se comporta como antes. Lo comprueban los
     guiones de regresión de Q05.
- [x] **T05** · Guion E2E. *Necesita: Q02-03, Q04*
  - **Archivos**:
    - `scripts/e2e-plantillas-al-dia.mjs`, con los 7 pasos del plan;
    - `tests/e2e/us-plantillas-al-dia.md`, el guion humano con los mismos
      pasos y lo esperado;
    - `package.json`, con el script
      `"test:e2e:plantillas-al-dia": "node --env-file=.env scripts/e2e-plantillas-al-dia.mjs"`,
      junto a los demás `test:e2e:*`.
  - **Antes de los pasos**:
    - `DELETE /api/dev/wa-mock/outbox` deja el mock limpio;
    - cada `fetch` lleva `x-forwarded-for`, con una IP sacada de
      `Date.now()`, como dice el plan. El contexto del navegador usa la
      misma, en `extraHTTPHeaders`.
  - **Toda llamada a `template-status`** lleva `event: "APPROVED"` y
    `notify: false`. Las que cambian el texto llevan además `body`.
  - **El paso 3** comprueba que `textos` **no trae** `aviso_073_<stamp>`. No
    compruebes que esté vacío.
  - **El paso del navegador (7)**, en este orden:
    1. inicia sesión con
       `ctx.request.post(\`${BASE}/api/auth/sign-in/email\`, { headers: { origin: BASE }, data: { email, password } })`,
       así la cookie queda en el contexto;
    2. abre la pantalla, espera a ver el cuerpo de dos variables y después
       `page.waitForLoadState("networkidle")`;
    3. **recién entonces** cambia el texto a tres variables en el mock;
    4. pulsa el botón y espera con `page.getByText(/regex/)` los dos textos
       del plan. Nada de `waitForTimeout`;
    5. no uses `getByText("aviso_073_<stamp>")` a secas: aparece en tres
       sitios y Playwright lanza error en modo estricto.
- [x] **Q05**
  1. `PLAYWRIGHT_CHROMIUM_EXECUTABLE=<ruta del plan> node --env-file=.env.e2e-073 scripts/e2e-plantillas-al-dia.mjs`
     termina con código 0 y todas las comprobaciones en ✓. Pega la salida.
  2. Córrelo **una segunda vez**: también en verde. Así se comprueba que no
     depende del estado de la corrida anterior.
  3. Regresión, cada uno con código 0:
     - `node --env-file=.env.e2e-073 scripts/e2e-templates-sync.mjs`;
     - `node --env-file=.env.e2e-073 scripts/e2e-templates-multivar.mjs`;
     - `node --env-file=.env.e2e-073 scripts/e2e-cuenta-de-mensajes.mjs`;
     - `PLAYWRIGHT_CHROMIUM_EXECUTABLE=<ruta> node --env-file=.env.e2e-073 scripts/e2e-recordatorios.mjs`.
       Entra en la regresión porque su tarjeta llama a la misma ruta de sync
       y lee las plantillas. Si necesita algo del entorno que no está en
       `.env.e2e-073`, lo dice su cabecera: añádelo y anótalo en el mensaje
       del commit.

## Fase 4 · Cierre

- [x] **T06** · Documentación. *Necesita: Q05*
  1. En `CHANGELOG.md`, «Sin publicar» → «Nuevo»: un punto «**Plantillas al día**
     (spec 073)», con lo que ve quien administra. Usa el tono de las entradas
     vecinas.
  2. En `specs/README.md`, una fila en la tabla para la 073, carril
     «Ligero», con el mismo formato que la fila de la 069.
- [x] **Q06**
  1. Para `next dev`. Puerta completa: `pnpm typecheck && pnpm lint && pnpm build && pnpm test`
     en verde. El número de pruebas es la línea base de Q00 **más** las 13
     nuevas.
  2. `git log --oneline codex/coolify-deploy..073-plantillas-al-dia` lista el
     commit de documentos y un commit por tarea con código. `git status` está
     limpio.
  3. No borres la base `vocero_073`: la usa la verificación independiente.

# 076 — Entorno de prueba y datos

Para las tareas de [tasks.md](tasks.md). Todo es local: nada de esto toca
WhatsApp real ni Oral 10. **La verificación la hacen los guiones**; este
archivo dice cómo se monta el entorno, qué datos usan y cómo mirar algo a
mano cuando un guion falla. Nada de lo de abajo sustituye a una `Q`.

## 1. El entorno

Lo monta **Q01** ([tasks.md, fase 0](tasks.md#fase-0--entorno)), con comandos
y su salida esperada. En resumen:

| Qué | Valor |
|---|---|
| Postgres | el de Homebrew en `127.0.0.1:5432` (datos en `tmp/vocero-postgres` del checkout principal) |
| Rol propio | `vocero_e2e_076`, con `CREATEDB` y clave nueva (nunca la de `.env`) |
| Bases | `vocero_076_e2e` (guiones de la 076 y regresiones) y `vocero_076_kb` (`e2e-kb-editar`, que pide una base sin organización) |
| Archivos de entorno | `.env.e2e-076` y `.env.e2e-076-kb` (23 variables, secretos generados al crearlos; ignorados por git) |
| App | `http://localhost:3270`, con `WA_MOCK_ENABLED=true` y los mocks de Meta y de la IA |
| Adjuntos | `MEDIA_DIR=./.dev-media/e2e-076` (ignorado por git) |
| Navegador | `PLAYWRIGHT_CHROMIUM_EXECUTABLE` del Chromium en caché y `PLAYWRIGHT_BROWSERS_PATH=scratch/pw-browsers` para los guiones de la 042 (Q01, paso 10) |

Los tres comandos que se repiten (en Q01, con su salida esperada):

- **Base nueva** (Q01, paso 6): borra y crea **solo** una base
  `vocero_076_*` y aplica las migraciones. Con la app parada.
- **Arrancar la app** (Q01, paso 8): solo si el puerto 3270 está libre. Si
  no lo está, otra tarea o agente lo usa: no lo mates.
- **Parar la app** (Q01, paso 9).

Esta feature **no tiene bandera**: no hay que añadir ninguna variable.

Las columnas de fecha guardan la hora en UTC, sin zona. Si escribes una fecha
a mano, usa `(now() at time zone 'utc')`, no `now()` (los guiones abren su
conexión con `TimeZone: "UTC"`).

El Postgres de esta máquina usa el locale `C`: `lower('DISEÑO')` da
`diseÑo`. Por eso las pruebas de nombres repetidos solo cambian letras sin
acento (plan § 6, «Pendiente del dueño», punto 4).

## 2. Los datos de los guiones

Los definen [plan § 12](plan.md#12-guiones-e2e) y los guiones mismos. No hay
que cargar nada a mano: cada guion entra, conecta el wa-mock, crea lo suyo y
lo limpia.

| Qué | Valor |
|---|---|
| Propietario | `e2e@vocero.test` (la cuenta de `e2e-meta-lenta`; se registra en una base sin organización, o entra si ya existe) |
| Operador | `operador076@vocero.test`, contraseña `password-e2e-076` (lo crea el guion de la pantalla con `POST /api/settings/team`; un 409 quiere decir que ya existía) |
| WhatsApp (wa-mock) | WABA `WABA-076-BANCO`, número `PN-076-BANCO`, token `tok-076-banco` |
| Clientes | un teléfono por persona y por corrida: `57300` + 5 dígitos de la corrida + 2 de la persona |
| Álbumes del guion por API | «Diseño de sonrisa» (4 imágenes: «Caso 1», «Caso 2», «Caso 3» y una sin pie), «La clínica» (1, «Recepción»), «Ortodoncia» (vacío), «Muchas» (10) |
| Imágenes | el PNG de 1×1 (70 bytes) de abajo, cabeceras mínimas de JPEG y WebP, un HTML que dice ser PNG y un PNG de 5 MB + 1 byte |

El PNG de 1×1, en base64:

```text
iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==
```

## 3. Correr los guiones

Con la app arrancada sobre `vocero_076_e2e`:

```bash
export PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell
node --env-file=.env.e2e-076 scripts/e2e-banco-imagenes.mjs
node --env-file=.env.e2e-076 scripts/e2e-banco-imagenes-pantalla.mjs
```

Cada uno termina con `N/N comprobaciones OK` y sale con 0, o imprime cada
`FAIL` con su detalle y sale con 1. Se pueden correr dos veces seguidas
sobre la misma base. Q07, Q08 y Q09 dicen qué debe salir exactamente.

Los `pnpm test:e2e:banco-imagenes*` (T31) usan `.env`, no `.env.e2e-076`:
son para quien tenga su `.env` apuntando a una app local con los mocks.

## 4. Mirar a mano cuando un guion falla

Para depurar, nunca para verificar. Ninguno de estos comandos imprime la
llave del cerebro ni otro secreto.

Lo que ve el cerebro:

```bash
node --env-file=.env.e2e-076 -e '
fetch(process.env.APP_BASE_URL + "/api/bot/profile", { headers: { "x-api-key": process.env.BOT_API_KEY } })
  .then((r) => r.json())
  .then((j) => console.log(JSON.stringify({ tools: j.profile?.tools, imagenes: j.imagenes ?? null }, null, 2)))'
```

Pedir imágenes como el cerebro (cambia `CV` y `ALB` por ids reales; las
conversaciones y los álbumes salen de las consultas de abajo):

```bash
CV=cv_… ALB=alb_… node --env-file=.env.e2e-076 -e '
fetch(process.env.APP_BASE_URL + "/api/bot/images", {
  method: "POST",
  headers: { "x-api-key": process.env.BOT_API_KEY, "content-type": "application/json" },
  body: JSON.stringify({ conversationId: process.env.CV, albumId: process.env.ALB, cantidad: 1 }),
}).then(async (r) => console.log(r.status, JSON.stringify(await r.json())))'
```

Lo que salió hacia «WhatsApp» y lo que se subió:

```bash
curl -s http://localhost:3270/api/dev/wa-mock/outbox | node -e '
let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
  const { outbox, uploads } = JSON.parse(s);
  console.log(outbox.filter((m) => m.type === "image").slice(-5).map((m) => ({ to: m.to, pie: m.body?.image?.caption ?? null })));
  console.log(uploads.slice(-5));
});'
```

Álbumes, conversaciones y envíos en la base:

```bash
node --env-file=.env.e2e-076 --input-type=module -e '
import postgres from "postgres";
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
console.table(await sql`SELECT id, nombre, activo, (SELECT count(*)::int FROM imagen_banco i WHERE i.album_id = a.id) AS imagenes FROM album_imagenes a ORDER BY orden`);
console.table(await sql`SELECT c.id, ct.name, c.ai_enabled, c.handoff_at IS NOT NULL AS tomada, c.is_test FROM conversation c JOIN contact ct ON ct.id = c.contact_id ORDER BY c.created_at DESC LIMIT 5`);
console.table(await sql`SELECT conversation_id, imagen_id, created_at FROM imagen_envio ORDER BY created_at DESC LIMIT 10`);
await sql.end();'
```

Los archivos del banco y las copias de cada envío quedan en
`.dev-media/e2e-076/<id de la organización>/<id>`. El registro de la app,
en `scratch/app-076.log` (busca `[076]`).

## 5. Limpiar

La «base nueva» de Q01 (paso 6) deja la base como recién migrada. Los
archivos de `.dev-media/e2e-076/` y los registros de `scratch/` no estorban
a ninguna corrida y git los ignora.

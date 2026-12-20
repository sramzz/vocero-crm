# 076 — Entorno de prueba

Para las tareas `Q` de [tasks.md](tasks.md). Todo es local: nada de esto toca
WhatsApp real ni Oral 10.

## 1. Entorno local

Parte de la configuración estándar de los guiones, escrita arriba de
`scripts/lib/cerebro-falso.mjs`. Cópiala en un archivo **`.env.e2e-076`** y haz
estos cambios (el puerto de la app **no** se cambia: sigue en 3260, porque los
mocks y el inicio de sesión dependen de él):

1. En `DATABASE_URL`, la base se llama **`vocero_076_e2e`**. Créala vacía:
   `PGPASSWORD=postgres createdb -h localhost -p 5433 -U postgres vocero_076_e2e`
2. **Secretos nuevos, nunca copiados de `.env`.** Genera cada uno:

```bash
echo "BETTER_AUTH_SECRET=$(openssl rand -hex 32)"
echo "ENCRYPTION_KEY=$(openssl rand -base64 32)"
echo "META_WEBHOOK_VERIFY_TOKEN=$(openssl rand -hex 16)"
echo "BOT_API_KEY=$(openssl rand -hex 16)"
```

3. `MEDIA_DIR=./.dev-media/e2e-076` (dentro de `.dev-media/`, que Git ya
   ignora), para poder mirar qué archivos se crean.

Esta feature **no tiene bandera**: no hay que añadir ninguna variable.

Como usa el mismo puerto que el entorno de la 075, no se pueden tener las dos
apps arrancadas a la vez en la misma máquina.

Migra y arranca. `pnpm db:migrate` lee `.env`, así que pásale la base a mano:

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5433/vocero_076_e2e pnpm db:migrate
node --env-file=.env.e2e-076 node_modules/next/dist/bin/next dev -p 3260
```

Comprueba que las tablas existen:

```bash
export PGPASSWORD=postgres
psql -h localhost -p 5433 -U postgres vocero_076_e2e -Atc \
  "select table_name from information_schema.tables where table_name in ('album_imagenes','imagen_banco','imagen_envio') order by 1"
# → album_imagenes
# → imagen_banco
# → imagen_envio
```

Las columnas de fecha guardan la hora en UTC, sin zona. Si escribes una fecha
con `psql`, usa `(now() at time zone 'utc')`, no `now()`.

Los guiones con navegador necesitan `PLAYWRIGHT_CHROMIUM_EXECUTABLE` apuntando
al Chromium en caché (pregunta al equipo la ruta en tu máquina).

## 2. Datos de prueba (los mismos para todos)

Regístrate en `http://localhost:3260`: es la única organización, **«Clínica
Prueba»**. Conecta WhatsApp en Ajustes → WhatsApp con la cuenta (WABA)
`WABA-076`, el número `PN-076-1` y el token `tok-076`. El wa-mock guarda su
estado en memoria: **tras reiniciar la app, vuelve a guardar la conexión**.

| Qué | Valores |
|---|---|
| Álbum 1 | **Diseño de sonrisa** · Cuándo: «Cuando pregunten por resultados o por el antes y después» · 4 imágenes, con pies «Caso 1», «Caso 2», «Caso 3» y la cuarta sin pie |
| Álbum 2 | **La clínica** · sin «Cuándo» · 1 imagen, pie «Recepción» |
| Álbum 3 | **Ortodoncia** · vacío |
| Cuentas | propietario (la del registro) · `operador076@prueba.test` (Operador): créala en Ajustes → Equipo → «Crear cuenta de equipo», con una sede (un operador necesita exactamente una) |
| Teléfonos de clientes | `573000007601` a `573000007609` |

Imágenes de ejemplo. Cuatro archivos válidos y dos que deben rechazarse:

```bash
mkdir -p /tmp/img076 && cd /tmp/img076
# PNG válido de 1×1 (70 bytes); cópialo con cuatro nombres
echo 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' | base64 -d > caso1.png
cp caso1.png caso2.png; cp caso1.png caso3.png; cp caso1.png caso4.png
# No es una imagen, aunque se llame .png
echo '<html><script>alert(1)</script></html>' > falsa.png
# Más de 5 MB (empieza como PNG para que falle por tamaño, no por formato)
(head -c 8 caso1.png; head -c 5300000 /dev/zero) > grande.png
```

Para la revisión visual (Q04) hacen falta además dos o tres fotos reales tuyas
en JPEG: una miniatura de 1×1 no dice nada del diseño. Van en un álbum aparte
(«Revisión visual») que se borra al terminar.

## 3. Con sesión, por `curl`

Inicia sesión y guarda la cookie **fuera del repositorio**:

```bash
B=http://localhost:3260
C=/tmp/cookies076.txt
curl -s -c $C -H "origin: $B" -H 'content-type: application/json' \
  -d '{"email":"<tu correo>","password":"<tu contraseña>"}' \
  $B/api/auth/sign-in/email > /dev/null

# Crear un álbum
curl -s -b $C -H 'content-type: application/json' \
  -d '{"nombre":"Diseño de sonrisa","cuando":"Cuando pregunten por resultados o por el antes y después"}' \
  $B/api/agent/imagenes/albumes | jq .
ALB=<el id alb_… de la respuesta>

# Subir una imagen (cuerpo crudo)
curl -s -b $C -H 'content-type: image/png' \
  --data-binary @/tmp/img076/caso1.png \
  "$B/api/agent/imagenes/albumes/$ALB/imagenes?autorizo=1" | jq .

# Listar
curl -s -b $C $B/api/agent/imagenes | jq '.albumes[] | {nombre, n: (.imagenes | length)}'
```

Los archivos quedan en `MEDIA_DIR/<id de la organización>/<id de la imagen>`.

## 4. Como el cerebro, a mano

Hace falta una conversación con la IA activa. Deja entrar un WhatsApp por el
wa-mock (mira cómo lo hace `scripts/e2e-etapa.mjs` con
`POST /api/dev/wa-mock/inbound`) y enciende en Agente el interruptor «Enviar
imágenes». **No tomes esa conversación** desde la bandeja: tomarla pausa la IA
y el envío respondería `ai_paused`.

```bash
K=<tu BOT_API_KEY>
B=http://localhost:3260
CV=$(psql -h localhost -p 5433 -U postgres vocero_076_e2e -Atc "select id from conversation where is_test = false and ai_enabled and handoff_at is null order by created_at desc limit 1")

# Lo que ve el cerebro
curl -s -H "X-API-Key: $K" $B/api/bot/profile | jq '{tools: .profile.tools, imagenes}'

# Pedir dos imágenes
curl -s -H "X-API-Key: $K" -H 'content-type: application/json' \
  -d "{\"conversationId\":\"$CV\",\"albumId\":\"$ALB\",\"cantidad\":2}" \
  $B/api/bot/images | jq .

# Lo que salió hacia «WhatsApp» (el wa-mock)
curl -s $B/api/dev/wa-mock/outbox | jq '.outbox[-2:]'
```

## 5. Los guiones

Los guiones automáticos **no** se corren contra la base de las pruebas a mano:
inician sesión con su propia cuenta (`e2e@vocero.test`), que solo pueden crear
en una base sin organización, y guardan su propia conexión de WhatsApp. Cada
uno va contra una base recién migrada:

```bash
export PGPASSWORD=postgres
U=postgresql://postgres:postgres@localhost:5433

# Base para el guion de esta feature y dos regresiones que comparten cuenta
createdb -h localhost -p 5433 -U postgres vocero_076_guiones
DATABASE_URL=$U/vocero_076_guiones pnpm db:migrate
# Detén la app y arráncala contra esa base (una variable ya definida gana al archivo)
DATABASE_URL=$U/vocero_076_guiones node --env-file=.env.e2e-076 node_modules/next/dist/bin/next dev -p 3260

# En otra terminal
DATABASE_URL=$U/vocero_076_guiones node --env-file=.env.e2e-076 scripts/e2e-banco-imagenes.mjs
DATABASE_URL=$U/vocero_076_guiones node --env-file=.env.e2e-076 scripts/e2e-etapa.mjs
DATABASE_URL=$U/vocero_076_guiones node --env-file=.env.e2e-076 scripts/e2e-imagenes.mjs
```

`scripts/e2e-kb-editar.mjs` usa otra cuenta y pide una base sin organización:
repite lo mismo con una base `vocero_076_kb`.

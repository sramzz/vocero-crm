# 075 — Guía rápida: probar la agenda por profesional en local

[Spec](spec.md) · [Plan](plan.md) ·
[Contrato](contracts/agenda-profesionales.md) · [Tareas](tasks.md)

Para quien programa y para quien verifica. Todo corre con mocks: ningún paso
toca WhatsApp real ni gasta IA.

## 1. Entorno local

Parte de la configuración estándar de los guiones, escrita arriba de
`scripts/lib/cerebro-falso.mjs`. Cópiala en un archivo **`.env.e2e-075`** y haz
estos cambios:

1. En `DATABASE_URL`, la base se llama **`vocero_075_e2e`**. Créala vacía:
   `createdb -h localhost -p 5433 -U postgres vocero_075_e2e`
2. Añade al final:

```bash
AGENDA=on
PROFESIONALES=on
GOOGLE_CAL_BASE_URL=http://localhost:3260/api/dev/google-mock
GOOGLE_OAUTH_BASE_URL=http://localhost:3260/api/dev/google-mock
```

3. **Secretos nuevos, nunca copiados de `.env`.** Genera cada uno:

```bash
echo "BETTER_AUTH_SECRET=$(openssl rand -hex 32)"
echo "ENCRYPTION_KEY=$(openssl rand -base64 32)"
echo "META_WEBHOOK_VERIFY_TOKEN=$(openssl rand -hex 16)"
echo "BOT_API_KEY=$(openssl rand -hex 16)"
```

Migra y arranca. `pnpm db:migrate` lee `.env`, así que pásale la base a mano:

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5433/vocero_075_e2e pnpm db:migrate
node --env-file=.env.e2e-075 node_modules/next/dist/bin/next dev -p 3260
```

Comprueba:

```bash
curl -s http://localhost:3260/api/health | jq .features
# → "agenda": true, "profesionales": true
```

Y que la base tiene las dos restricciones (si no, el interruptor no enciende):

```bash
psql -h localhost -p 5433 -U postgres vocero_075_e2e -Atc \
  "select conname from pg_constraint where conname like 'booking_%_sin_cruce_ex' order by 1"
# → booking_profesional_sin_cruce_ex
# → booking_sala_sin_cruce_ex
```

Los guiones con navegador necesitan `PLAYWRIGHT_CHROMIUM_EXECUTABLE` apuntando
al Chromium en caché (pregunta al equipo la ruta en tu máquina).

## 2. Datos de prueba (los mismos para todos)

Regístrate en `http://localhost:3260`: es la única organización, **«Clínica
Prueba»**. Conecta WhatsApp en Ajustes → WhatsApp con la cuenta (WABA)
`WABA-075`, el número `PN-075-1` y el token `tok-075`.
El wa-mock guarda su estado en memoria: **tras reiniciar la app, vuelve a
guardar la conexión**.

Ajustes → Agenda: zona `America/Bogota`, lunes a sábado 08:00–18:00, aviso
mínimo 0 horas, hasta 14 días, **«Duración de la cita»: 30** y **«Respiro
entre citas»: 10**. (Con «Agendar por doctor» encendido esos dos campos pasan
a llamarse «Cada cuánto empieza una cita» y «Limpieza tras cada cita».)

| Qué | Valores |
|---|---|
| Sedes | **Poblado** (la predeterminada; dirección «Cra 43A # 1-50, Medellín», Maps `https://maps.app.goo.gl/prueba-poblado`) · **Laureles** («Cq 73 # 39-20, Medellín», `https://maps.app.goo.gl/prueba-laureles`) |
| Especialidades | Odontología general · Endodoncia · Diseño de sonrisa · Ortodoncia |
| Dra. Ruiz (orden 1) | Odontología general, Diseño de sonrisa. Lun–Vie 08:00–12:00 y 14:00–18:00, Poblado |
| Dr. Gómez (orden 2) | Endodoncia, Diseño de sonrisa. Lun, Mié, Vie 08:00–13:00 Poblado · Mar, Jue 09:00–17:00 Laureles (Jue: solo Endodoncia) |
| Dra. Pérez (orden 3) | Ortodoncia. Sáb 08:00–12:00, Poblado |
| Salas | Consultorio 1 (orden 1) y Consultorio 2 (orden 2), Poblado, sin equipamiento, limpieza la del negocio · Consultorio L1, Laureles, equipamiento «Rayos X panorámico», limpieza propia 5 min |
| Servicios | **Valoración** 30 min, cualquier profesional, por defecto, agente sí · **Diseño de sonrisa** 60 min, especialidad Diseño de sonrisa, agente sí · **Ortodoncia** 60 min, especialidad Ortodoncia, agente sí · **Endodoncia** 90 min, especialidad Endodoncia, **solo personal** · **Radiografía** 15 min, cualquier profesional, exige «Rayos X panorámico», agente sí |
| Cuentas | propietario (la del registro) · `supervisor075@prueba.test` (Supervisor, sede Poblado) · `operador075@prueba.test` (Operador, sede Poblado) · `ruiz075@prueba.test` (Profesional, vinculada a Dra. Ruiz) |
| Teléfonos de clientes | `573000007501` a `573000007509` |

Vocabulario: «Clínica» (Doctor, Consultorio, Tipo de cita).

Al final, enciende **Ajustes → Agenda → «Agendar por doctor»**.

## 3. Como el cerebro, a mano

```bash
K=<tu BOT_API_KEY>
B=http://localhost:3260
CV=$(psql -h localhost -p 5433 -U postgres vocero_075_e2e -Atc "select id from conversation order by created_at desc limit 1")

# Qué hay para agendar
curl -s -H "X-API-Key: $K" "$B/api/bot/context?conversationId=$CV" | jq '.booking | {agendas, servicios, agendaHabitual}'

# Horas de la valoración (sin servicioId)
curl -s -H "X-API-Key: $K" "$B/api/bot/availability?conversationId=$CV" | jq '.slots[0], .query'

# Horas de un servicio, con un profesional pedido
curl -s -H "X-API-Key: $K" "$B/api/bot/availability?conversationId=$CV&servicioId=<srv_…>&agendaId=<prof_…>" | jq '.slots | length, .[0]'

# Reservar la primera hora ofrecida (201)
S=$(curl -s -H "X-API-Key: $K" "$B/api/bot/availability?conversationId=$CV" | jq -r '.slots[0].startUtc')
curl -s -o /dev/stdout -w " → HTTP %{http_code}\n" -H "X-API-Key: $K" -H "content-type: application/json" \
  -d "{\"conversationId\":\"$CV\",\"startUtc\":\"$S\"}" "$B/api/bot/bookings"
```

## 4. La carrera (regla M5)

Necesita la ruta de horas del cerebro ya adaptada (tarea T37). Dos
conversaciones distintas (`CV1`, `CV2`), cada una con sus horas pedidas (para
que la hora esté ofrecida en las dos), el mismo servicio, y **una sola sala
libre** a esa hora (desactiva el Consultorio 2 o llénalo antes):

```bash
S=<una hora que las dos tengan ofrecida>
for CV in $CV1 $CV2; do
  curl -s -o /dev/null -w "%{http_code}\n" -H "X-API-Key: $K" -H "content-type: application/json" \
    -d "{\"conversationId\":\"$CV\",\"startUtc\":\"$S\"}" "$B/api/bot/bookings" &
done; wait
# → una línea 201 y una línea 409, en cualquier orden
```

Y en la base, una sola cita a esa hora en esa sala:

```bash
psql -h localhost -p 5433 -U postgres vocero_075_e2e -Atc \
  "select count(*) from booking where sala_id is not null and scheduled_at = '$S' and status = 'agendada'"
# → 1
```

## 5. Con la bandera apagada

Para la app, quita `PROFESIONALES=on` de `.env.e2e-075`, arranca y comprueba:

```bash
curl -s http://localhost:3260/api/health | jq .features.profesionales                      # false
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3260/api/agenda/profesionales   # 401 (sin sesión)
curl -s -o /dev/null -w "%{http_code}\n" -b cookies.txt http://localhost:3260/api/agenda/profesionales   # 404 (con sesión)
```

`cookies.txt` es la cookie de una sesión iniciada (expórtala del navegador o
inicia sesión con `curl -c cookies.txt`).

La agenda de siempre debe seguir igual. Los guiones que ya existen crean su
propia cuenta y abren la base directamente, así que cada uno necesita una
base **nueva** y la app arrancada contra **esa** base:

```bash
cp .env.e2e-075 .env.e2e-075-legacy      # y cambia DATABASE_URL a …/vocero_075_legacy_e2e
createdb -h localhost -p 5433 -U postgres vocero_075_legacy_e2e
DATABASE_URL=postgresql://postgres:postgres@localhost:5433/vocero_075_legacy_e2e pnpm db:migrate
# para la app y arráncala con el archivo nuevo
node --env-file=.env.e2e-075-legacy node_modules/next/dist/bin/next dev -p 3260
node --env-file=.env.e2e-075-legacy scripts/e2e-calendario.mjs
```

Para el siguiente guion (`e2e-recordatorios.mjs`), otra base nueva y otro
reinicio.

## 6. Los guiones de esta feature

```bash
node --env-file=.env.e2e-075 scripts/e2e-profesionales.mjs               # con PROFESIONALES=on
node --env-file=.env.e2e-075 scripts/e2e-profesionales-sin-bandera.mjs   # con la app arrancada SIN la bandera
```

Los dos piden una base **nueva y vacía** (crean su cuenta y sus datos) y la
app arrancada contra ella, como en el § 5: copia el archivo de entorno, cambia
`DATABASE_URL`, migra y reinicia. No los corras sobre la base donde cargaste a
mano los datos del § 2.

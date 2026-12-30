# E2E — Agenda por profesional (075)

Guion de comportamiento observable de la agenda por profesional: doctores,
consultorios y tipos de cita, el interruptor «Agendar por doctor», la cuenta del
doctor y todo lo que debe seguir igual con la bandera o el interruptor
apagados. Son **siete guiones** (`scripts/e2e-profesionales*.mjs`); aquí se
dice cuál corre cuándo, con qué base y en qué orden. Cada fila de cada guion
—su etiqueta, cómo se hace y qué se espera— está en
[e2e.md](../../specs/075-agenda-por-profesional/e2e.md); este documento no
repite esas tablas.

Los guiones se corren a mano, **uno detrás de otro** (comparten la app, el
puerto 3260 y la base). Cada uno sale con código distinto de cero si algo falla
y su última línea es `N/N comprobaciones OK`.

## Preparación común

**Requisitos**: la app en `http://localhost:3260` con `AGENDA=on`,
`PROFESIONALES=on`, `WA_MOCK_ENABLED=true`, `META_GRAPH_BASE_URL` → wa-mock,
`OPENROUTER_BASE_URL` → ai-mock (como en
[la guía rápida de la 001](../../specs/001-vocero-core/quickstart.md)),
`BOT_API_KEY` (para el cerebro) y `BRAIN_DISPATCH_URL` apuntando a un puerto
donde no hay nada. Postgres local con la extensión `btree_gist` disponible.
El navegador del arnés corre en `Asia/Tokyo` y el negocio en
`America/Bogota`: lo que se pinta tiene que salir en la hora del NEGOCIO.

**El archivo de entorno.** Los guiones se corren con
`node --env-file=.env.e2e-075 scripts/<guion>.mjs`. Ese archivo (no se
versiona) lo escribes tú con **secretos nuevos**: `BETTER_AUTH_SECRET`,
`ENCRYPTION_KEY` (32 bytes en base64), `META_WEBHOOK_VERIFY_TOKEN` y
`BOT_API_KEY` se generan para la ocasión (por ejemplo con
`openssl rand -base64 32`) y **nunca se copian del `.env` de una instancia
real**. Tampoco pegues el archivo en un chat ni en un log: el token del
webhook aparece en las trazas de `next dev`. Los `pnpm test:e2e:profesionales*`
de `package.json` leen el `.env` de la instancia; para estos guiones usa el
comando `node --env-file=.env.e2e-075 …` de cada sección.

**La base.** Cada guion exige que `DATABASE_URL` termine en
`/vocero_<NNN>_e2e` (tres cifras: el número de la spec que lo corre; el de
migración, en `_migracion`) y se niega a tocar otra. Y exige **una sola organización**: el cerebro elige el negocio con
`resolveInstanceOrg`, que toma una fila sin orden, así que con dos el guion
falla con «base compartida: usa una base nueva». Una base nueva es: borrar la
base, crearla vacía y aplicar las migraciones (`pnpm db:migrate`, que es
`drizzle-kit migrate`, con `DATABASE_URL` apuntando a ella).

**Cada guion pide una base nueva.** Los guiones no asumen el estado inicial y
se pueden repetir (corren dos veces seguidas sobre la misma base y las dos
salen verdes), pero **entre un guion y el siguiente** la base debe ser nueva:
cada uno deja cuentas, citas canceladas y ajustes que el otro no espera. La
excepción es la pareja de abajo (gestión → bandera apagada).

**Reiniciar la app.** `next dev` se reinicia solo al llegar al 80 % de su
memoria; si lo hace con una página a medio cargar, esa página se queda sin sus
datos y un guion falla sin que haya un error real. Por eso **la app se reinicia
antes de cada guion**, y la de pantallas también **entre una corrida y otra**.
Además el servidor recuerda la organización que atiende el cerebro y cuenta las
altas de cuentas (10 cada 10 minutos): sin reiniciar, `/api/bot/*` responde 404
y las altas, 429 `rate_limit`.

**Dos corridas.** Cada guion se corre dos veces seguidas sobre la misma base y
las dos deben salir con `exit=0` y cero líneas `  FAIL`. Una línea `  SKIP`
tampoco vale: significa que algo que debía existir no existe.

**Chromium.** Los guiones con navegador (`pantallas`, `sin-bandera`) usan un
Chromium de Playwright ya descargado:
`PLAYWRIGHT_CHROMIUM_EXECUTABLE=<ruta al chrome-headless-shell>`.

**Secciones.** Todo guion acepta `SECCIONES=a,b` para correr solo esas (en el
orden del guion). Sin la variable corre todas; una sección que no existe es un
fallo. Con `CAPTURAS_DIR=<carpeta>` los guiones con navegador guardan una
captura por pantalla para revisarla a ojo.

## El orden

1. `e2e-profesionales-migracion` — sin app, base vacía propia.
2. Base nueva y app con la bandera encendida; `e2e-profesionales`,
   `e2e-profesionales-cerebro`, `e2e-profesionales-gestion` y
   `e2e-profesionales-cuenta`, **cada uno con la app reiniciada y sobre una base
   nueva**.
3. `e2e-profesionales-pantallas` (ver abajo cómo se corre entero).
4. `e2e-profesionales-sin-bandera`, con la app arrancada con
   `PROFESIONALES=off`.

El de la bandera apagada **no crea nada del catálogo**: usa las cuentas, la
organización y una cita por venir con doctor y consultorio que deja
`e2e-profesionales-gestion` al terminar de correr entera. Las demás secciones de
los otros guiones cancelan las citas por venir al empezar y al terminar, así que
la cita **solo sobrevive si el de la bandera apagada corre justo después de
gestión, sobre la misma base**. Si corres antes `cuenta` o `pantallas`, la cita
ya no está y el guion se detiene con un mensaje que lo dice. Cuando necesites
las dos cosas, corre gestión → bandera apagada sobre una base nueva y, aparte,
el resto sobre otra.

## `e2e-profesionales-migracion` — la migración (sin app)

Detalle: [e2e.md § 4.1](../../specs/075-agenda-por-profesional/e2e.md#41-scriptse2e-profesionales-migracionmjs--sin-app).

```bash
# base vacía, SIN migrar: el guion la migra él mismo, por etapas
DATABASE_URL=<…/vocero_075_migracion> node scripts/e2e-profesionales-migracion.mjs
```

**Qué prepara**: nada; migra hasta la migración anterior a la 075, inserta
citas «de antes», migra con la carpeta entera y comprueba que `btree_gist` y las
dos restricciones de exclusión existen y que impiden dos citas cruzadas de un
mismo doctor o consultorio. **Base**: `vocero_075_migracion`, vacía y **sin
tablas**; se recrea cada vez. No lleva secciones.

## `e2e-profesionales` — catálogo, horario, modo y motor

Detalle: [e2e.md § 4.2](../../specs/075-agenda-por-profesional/e2e.md#42-scriptse2e-profesionalesmjs--catálogo-horario-modo-motor).

```bash
node --env-file=.env.e2e-075 scripts/e2e-profesionales.mjs
```

**Qué prepara**: el propietario y WhatsApp contra el wa-mock (`prepararBase`),
el catálogo de la clínica de prueba —sedes Poblado y Laureles, especialidades,
tipos de cita, consultorios y tres doctores— y las cuentas de un supervisor y un
operador. **Base**: nueva (`vocero_075_e2e`). **Secciones**: `catalogo`,
`horario`, `modo`, `motor`, `carrera`, `laboratorio`, `agendar`.

## `e2e-profesionales-cerebro` — lo que lee y reserva el cerebro

Detalle: [e2e.md § 4.3](../../specs/075-agenda-por-profesional/e2e.md#43-scriptse2e-profesionales-cerebromjs--la-superficie-del-cerebro).

```bash
node --env-file=.env.e2e-075 scripts/e2e-profesionales-cerebro.mjs
```

**Qué prepara**: lo mismo que el anterior, y conduce `/api/bot/*` con
`X-API-Key` (la llave nunca se imprime). **Base**: nueva. **Secciones**:
`cerebro`, `carrera-cerebro`.

## `e2e-profesionales-gestion` — permisos, avisos, solicitudes y bajas

Detalle: [e2e.md § 4.4](../../specs/075-agenda-por-profesional/e2e.md#44-scriptse2e-profesionales-gestionmjs--permisos-avisos-solicitudes).

```bash
node --env-file=.env.e2e-075 scripts/e2e-profesionales-gestion.mjs
```

**Qué prepara**: el catálogo, las cuentas de un supervisor de Poblado, otro de
Laureles, un operador y la doctora Ruiz, plantillas de aviso aprobadas en el
wa-mock y pacientes con sus citas. **Base**: nueva. **Secciones**: `permisos`,
`avisos`, `solicitud`, `pendientes`, `baja`. Cuando corren todas deja al final
una cita por venir con doctor y consultorio, para el guion de la bandera
apagada (la fila `A4 queda una cita…` lo comprueba).

## `e2e-profesionales-cuenta` — la cuenta del doctor

Detalle: [e2e.md § 4.5](../../specs/075-agenda-por-profesional/e2e.md#45-scriptse2e-profesionales-cuentamjs--la-cuenta-del-doctor).

```bash
node --env-file=.env.e2e-075 scripts/e2e-profesionales-cuenta.mjs
```

**Qué prepara**: el catálogo y la cuenta del doctor (rol `profesional`)
vinculada a la doctora Ruiz; cada petición se hace con la sesión del doctor.
**Base**: nueva. **Secciones**: `api`, `sse`, `reparto`, `marcar`,
`horario-propio`. Comprueba además que ninguna respuesta del doctor lleve un
teléfono, un id de conversación ni el nombre de un paciente ajeno.

## `e2e-profesionales-pantallas` — lo que se ve (Playwright)

Detalle: [e2e.md § 4.6](../../specs/075-agenda-por-profesional/e2e.md#46-scriptse2e-profesionales-pantallasmjs--playwright).

```bash
node --env-file=.env.e2e-075 scripts/e2e-profesionales-pantallas.mjs   # una corrida
```

**Qué prepara**: el catálogo, las cuentas de supervisor, operador y doctor, y
por API los datos de cada pantalla; el navegador solo se usa para lo que se
ve. **Base**: nueva. **Secciones**: `ajustes`, `horario`, `agendar`, `citas`,
`detalle`, `ficha`, `pendientes`, `doctor`.

**Cómo se corre entero.** Son más de cien comprobaciones con un navegador y
`next dev` no aguanta una corrida y pico sin reiniciarse; si se reinicia en
medio, una página se queda sin sus datos y un fallo parece real. Por eso se
hacen **dos corridas sobre la misma base reiniciando la app entre una y otra**
(y se asegura que no haya otra app en el puerto 3260):

```sh
export PLAYWRIGHT_CHROMIUM_EXECUTABLE=<ruta al chrome-headless-shell>
for n in 1 2; do
  # parar cualquier app que escuche en :3260, esperar 2 s,
  # arrancar la app con la bandera encendida sobre la base de los guiones
  # y esperar a que GET /api/health responda 200
  node --env-file=.env.e2e-075 scripts/e2e-profesionales-pantallas.mjs > pantallas-$n.log 2>&1
  echo "corrida $n exit=$? fallos=$(grep -c '  FAIL' pantallas-$n.log)"
  # parar la app
done
```

Las dos corridas tienen que dar `exit=0 fallos=0`. En el repositorio del
equipo ese bucle vive en `scratch/pantallas-075.sh` (no se versiona), que
además cuenta los `SKIP`, los reinicios de `next dev` y los `500` de la
bitácora de la app; con `SECCIONES=<nombre>` corre solo una sección.

## `e2e-profesionales-sin-bandera` — nada cambia si el módulo está apagado

Detalle: [e2e.md § 4.7](../../specs/075-agenda-por-profesional/e2e.md#47-scriptse2e-profesionales-sin-banderamjs--la-bandera-apagada).

```bash
# la app, con la bandera apagada y sobre la base que dejó gestión:
PROFESIONALES=off  <arrancar la app como siempre>
node --env-file=.env.e2e-075 scripts/e2e-profesionales-sin-bandera.mjs   # MODO=bandera (por defecto)

# la app con las dos banderas encendidas y el interruptor apagado:
MODO=interruptor node --env-file=.env.e2e-075 scripts/e2e-profesionales-sin-bandera.mjs
```

**Qué prepara**: nada del catálogo. Usa las cuentas, la organización y la cita
con doctor y consultorio que dejó `e2e-profesionales-gestion`; lo que cambia lo
deshace en un `finally` (la cita vuelve a su hora y estado; en `MODO=interruptor`
el interruptor queda como estaba). **Base**: la de gestión, **la misma**, justo
después de ella. **Secciones**: `rutas`, `llaves`, `pantallas`, `citas`,
`equipo`.

Los dos modos son **dos corridas distintas** del mismo guion y cada una vale
dos veces seguidas:

- **`MODO=bandera`**: lo que comprueba es que, con la bandera apagada, todas las
  rutas nuevas piden sesión (401) y luego no existen (404), cada respuesta de
  las rutas de siempre trae **exactamente** sus llaves de antes (más las cinco
  neutras que el contrato admite en las citas), las pantallas no muestran nada
  nuevo ni piden nada a `/api/agenda/`, y una cita creada con doctor y
  consultorio se sigue leyendo, moviendo y cancelando.
- **`MODO=interruptor`**: lo mismo con las dos banderas encendidas y el
  interruptor «Agendar por doctor» apagado. El guion lo apaga al empezar y lo
  deja como estaba al terminar. Las filas que no tienen sentido ahí (las de «la
  ruta no existe» y las del rol Profesional rechazado) se imprimen como
  `  NO APLICA <fila> — <porqué>` y se cuentan en una línea final; nunca como un
  `SKIP` mudo. **No se cuentan como fallos ni como saltos.**

La lista de rutas nuevas **sale del disco** (recorre `src/app/api`), no de una
lista escrita a mano, así que una ruta nueva sin su guardia de la bandera pone el
guion en rojo sin que nadie lo edite.

## Las dos cosas que casi nadie recuerda

1. **El de la bandera apagada necesita a gestión justo antes** sobre la misma
   base (ver «El orden»). Si no, se detiene con
   «faltan las cuentas del equipo … corre antes e2e-profesionales-gestion» o con
   «no hay una cita por venir con doctor y consultorio: corre antes e2e-profesionales-gestion».
2. **Los guiones no deben depender de la hora ni del día en que se corren**:
   `LUN` es el próximo lunes estrictamente después de hoy en Bogotá y todo lo
   demás se calcula desde ahí (`scripts/lib/profesionales-fechas.mjs`). Un fallo
   que solo pasa un día de la semana es un guion roto, no mala suerte.

## Lo que ningún guion afirma

Si se **ve bien** (contraste en oscuro, proporciones, que el texto suene
natural), el comportamiento con el WhatsApp y el Nea reales y la base de
producción. Eso queda para quien opera la clínica; está en
[tasks.md](../../specs/075-agenda-por-profesional/tasks.md#lo-que-queda-para-el-dueño).

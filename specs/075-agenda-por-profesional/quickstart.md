# 075 — Guía rápida: probar la agenda por profesional en local

[Spec](spec.md) · [Plan](plan.md) ·
[Contrato](contracts/agenda-profesionales.md) · [Tareas](tasks.md) ·
[Guiones E2E](e2e.md)

Para quien programa y para quien verifica. Todo corre con mocks: ningún paso
toca WhatsApp real ni gasta IA.

## 1. Entorno local

La receta está en [tasks.md, Q01](tasks.md#fase-0--entorno-y-preparación) y
es la misma que se probó en la 072, con nombres propios:

- Postgres 16 local en `127.0.0.1:5432` (`pg_isready -h 127.0.0.1 -p 5432`).
  **No** `localhost:5433` con `postgres:postgres`: ese puerto no responde en
  esta máquina, aunque lo diga la cabecera de `scripts/lib/cerebro-falso.mjs`.
- `scratch/preparar-e2e-075.mjs` lee el `DATABASE_URL` del `.env` de la copia
  principal **solo en memoria**, crea el rol `vocero_e2e_075` (con `CREATEDB`
  y clave nueva) y la base `vocero_075_e2e`, y escribe `.env.e2e-075`
  (modo 600) con secretos nuevos, `AGENDA=on`, `PROFESIONALES=on` y los
  mocks. Nunca copia valores de `.env`.
- Los ayudantes de Q01 (`scratch/base-075.sh`, `app-075.sh`, `parar-075.sh`,
  `correr-075.sh`, `regresion-075.sh`) crean bases nuevas, arrancan la app en
  `http://localhost:3260` y corren los guiones dos veces.

Comprobación rápida, con la app arrancada:

```bash
node -e 'fetch("http://localhost:3260/api/health").then(r=>r.json()).then(j=>console.log(j.features.agenda, j.features.profesionales))'
# → true true
```

Las dos restricciones de la base las comprueba el guion de la migración
(`scripts/e2e-profesionales-migracion.mjs`, etiqueta
`R2 existen las dos restricciones de cruce`).

Los guiones con navegador necesitan
`PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell`.

## 2. Datos de prueba (los mismos para todos)

Los guiones los cargan solos, por API y sin depender de lo que haya
(`prepararBase()` y compañía, [e2e.md § 3](e2e.md#3-datos-la-clínica-de-prueba));
esta tabla es su fuente. A mano, solo para mirar: regístrate en
`http://localhost:3260`: es la única organización, **«Clínica Prueba»**. Conecta WhatsApp en Ajustes → WhatsApp con la cuenta (WABA)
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

## 3. Como el cerebro

Lo hace `scripts/e2e-profesionales-cerebro.mjs` ([e2e.md § 4.3](e2e.md#43-scriptse2e-profesionales-cerebromjs--la-superficie-del-cerebro)):
contexto, horas con y sin `servicioId` y `agendaId`, reservar, mover y los
`motivoVacio`. Todas las llamadas llevan la cabecera `X-API-Key` con el
`BOT_API_KEY` de `.env.e2e-075`, que nunca se imprime.

## 4. La carrera (regla M5)

La hacen dos secciones: `carrera` de `scripts/e2e-profesionales.mjs` (diez
rondas por `POST /api/bookings`) y `carrera-cerebro` de
`scripts/e2e-profesionales-cerebro.mjs` (cinco rondas por
`POST /api/bot/bookings`). En cada ronda: una sola sala libre, dos reservas a
la vez con `Promise.all`, y se exige un `201`, un `409 slot_taken` con
alternativas y una sola cita en la base.

## 5. Con la bandera apagada

`scripts/e2e-profesionales-sin-bandera.mjs`, con la app arrancada **sobre la
misma base** y la bandera apagada por el entorno del proceso:

```bash
sh scratch/app-075.sh scratch/app-sin.log vocero_075_e2e PROFESIONALES=off
sh scratch/correr-075.sh e2e-profesionales-sin-bandera sin-bandera
```

La agenda de siempre la prueban los guiones de antes (`e2e-calendario`,
`e2e-citas-meet`, `e2e-recordatorios`, `e2e-bajas`, `e2e-selftest`): cada uno
crea su propia cuenta, así que cada uno corre sobre **su** base nueva
(`sh scratch/regresion-075.sh <prefijo>`), y su lista de `FAIL` se compara
con la línea base que tomó Q01.

## 6. Los guiones de esta feature

| Guion | Qué prueba | Base |
|---|---|---|
| `e2e-profesionales-migracion.mjs` | migración sobre datos de antes y las restricciones | `vocero_075_migracion`, vacía, sin app |
| `e2e-profesionales.mjs` | catálogo, horario, modo, motor, carrera, Laboratorio, agendar | `vocero_075_e2e` |
| `e2e-profesionales-cerebro.mjs` | la superficie del cerebro | `vocero_075_e2e` |
| `e2e-profesionales-gestion.mjs` | permisos, avisos, solicitudes, pendientes, baja | `vocero_075_e2e` |
| `e2e-profesionales-cuenta.mjs` | la cuenta del doctor (API, eventos, reparto) | `vocero_075_e2e` |
| `e2e-profesionales-pantallas.mjs` | todas las pantallas, con Playwright | `vocero_075_e2e` |
| `e2e-profesionales-sin-bandera.mjs` | la bandera apagada | `vocero_075_e2e`, app sin la bandera |

Todos corren dos veces seguidas sobre la misma base y salen verdes las dos
(no asumen el estado inicial). Uno detrás de otro, nunca a la vez: comparten
puerto y base. Diseño completo, con cada etiqueta: [e2e.md](e2e.md).

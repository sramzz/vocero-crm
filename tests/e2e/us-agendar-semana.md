# E2E — Agendar desde la semana (080)

Guion de comportamiento observable de la vista Semana de Citas con la agenda por
doctor encendida: qué dice cada cita, el foco en un doctor o un consultorio, sus
horas libres, el panel «Agendar cita», «Buscar hueco» y quién puede qué. Cada fila
—su etiqueta, cómo se hace y qué se espera— está en
[e2e.md](../../specs/080-agendar-desde-la-semana/e2e.md); este documento no repite
esas tablas.

## Cómo se corre

El entorno es el de la 075: la preparación (app en `:3260` con los mocks, base
`vocero_075_e2e`, archivo `.env.e2e-075` con secretos **nuevos**) está en
[us-profesionales.md](us-profesionales.md#preparación-común). Los guiones van uno
detrás de otro, cada uno con la app recién arrancada (los inicios de sesión se
limitan a 10 cada 10 minutos), y salen con código distinto de cero si algo falla.

```bash
# La API: permisos, consultorio pedido, opciones, ocupación, mensajes, gestión, huecos e interruptor
node --env-file=.env.e2e-075 scripts/e2e-agendar-semana.mjs
# Las pantallas (necesita un navegador de Playwright; PLAYWRIGHT_CHROMIUM_EXECUTABLE si no está el suyo)
node --env-file=.env.e2e-075 scripts/e2e-agendar-semana-pantallas.mjs
# Con la bandera apagada (app con PROFESIONALES=off) y con el interruptor apagado (MODO=interruptor):
# antes, una corrida entera de e2e-profesionales-gestion.mjs sobre la misma base
SECCIONES=semana node --env-file=.env.e2e-075 scripts/e2e-profesionales-sin-bandera.mjs
```

`SECCIONES=a,b` corre solo esas; `CAPTURAS_DIR=<carpeta>` guarda capturas de las
pantallas.

## Las historias

- **V · Ver la semana.** Recepción abre Citas en Semana. Cada cita dice persona,
  tipo, doctor y consultorio, y su nombre accesible lo dice todo aunque el bloque
  sea angosto. Toca a la doctora en la lista: sus citas quedan al frente, las demás
  pasan a la tira y los días dicen cuánto le queda libre. Esc vuelve a toda la
  semana. En 390 px la lista es un selector.
- **L · Franjas libres.** Con el foco puesto, lo libre son botones. Una cita de un
  doctor compartido en una sede que recepción no ve no se dibuja, pero esa hora no
  sale libre. Tocar una franja abre el panel a esa hora; una hora que ya pasó avisa
  y no abre nada.
- **G · El panel.** Busca a una persona o la crea con su teléfono; elige tipo,
  doctor y consultorio, cada uno con su motivo si no se puede; el bloque fantasma
  enseña dónde va a quedar. Al guardar, la cita está en la rejilla y en el
  consultorio elegido. Si alguien ganó la hora mientras tanto, no se crea nada y el
  panel dice por qué.
- **M · Mensajes.** Agendar no envía nada. Sin chat, el panel lo dice; con chat, la
  cita queda unida a él. Cuando la persona escribe después, sus citas por venir se
  unen al chat nuevo.
- **H · Buscar hueco.** Elige un tipo, filtra por jornada y toca una hora: el panel
  abre con todo puesto. Sin huecos, busca en la semana siguiente.
- **P · Quién puede.** Propietario, supervisor y operador agendan (los dos últimos,
  en sus sedes); el `admin` y la cuenta del doctor, no. Recepción lee todas las
  citas de sus sedes sin que se le abra el contacto ni el chat, y gestiona las que
  no tienen chat. El `403` dice a quién acudir en cada caso.
- **X · Teclado y temas.** Todo el recorrido se hace con teclado, los nombres
  accesibles se leen completos, y en tema oscuro y a 390 px nada se desborda.
- **Apagado.** Con la bandera o el interruptor apagados, la Semana es la de
  siempre, las dos rutas nuevas dan `404` y `salaId` se ignora.

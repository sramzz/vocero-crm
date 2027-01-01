# Guiones E2E 081 — Ajustes del piloto, segunda ronda

[Spec](spec.md) · [Plan](plan.md) · [Contrato](contracts/ajustes-piloto.md) · [Tareas](tasks.md)

Qué afirma cada guion, etiqueta por etiqueta. Las `T` que escriben guiones
copian de aquí las etiquetas **tal cual**; la `Q` final de cada entrega las
busca con `grep -F`.

Hay **un guion por entrega**, para que la verificación de la Entrega 1 no
dependa de código de la Entrega 2:

| Entrega | Guion | Secciones | Etiquetas |
|---|---|---|---|
| 1 | `scripts/e2e-ajustes-piloto.mjs` | `horario`, `plantilla`, `acento` | 29 + 11 + 11 = 51 |
| 2 | `scripts/e2e-quien-atiende.mjs` | `atiende`, `cerebro` | 29 + 6 = 35 |

## 1. Reglas

Valen las doce reglas de
[e2e.md § 1 de la 075](../075-agenda-por-profesional/e2e.md#1-reglas-de-todos-los-guiones)
sin cambios. Las que más se olvidan:

- **Etiqueta = criterio + frase** (`ok("H1 Editar horario semanal abre la hoja sin cambiar de ruta", cond, extra)`).
  Los ids son los de la [spec](spec.md#historias-y-criterios): `H1`…`H11`,
  `P1`…`P9`, `M1`…`M6` (Entrega 1); `A1`…`A15`, `X1`…`X4` (Entrega 2). `A0`
  es la preparación de la sección `atiende`. No se repiten dentro de un guion.
- **Sale distinto de cero si algo falla**; una excepción también.
- **Cada guion corre dos veces seguidas sobre la misma base** y las dos salen
  verdes: nombres con `CORRIDA`; nunca se cuentan absolutos, se compara antes
  y después.
- **Nunca `networkidle`**: cada página se abre con `visitar(page, ruta)`
  (copia la función de `scripts/e2e-disponibilidad-pantallas.mjs`; usa
  `conReintento` y `until` de la biblioteca).
- **`waitForResponse` se registra después del `goto` y antes del clic.**
- **Condiciones, no esperas**: `until(fn, ms)`. `sleep` solo para afirmar que
  algo **no** pasa, con la ventana en la etiqueta.
- **`// [ya pasa]`** en las comprobaciones que protegen algo que hoy ya
  funciona.
- **Sin secretos en el log**: ni `BOT_API_KEY`, ni cookies, ni valores de
  `.env.e2e-075`.

Propias de la 081:

- **La hoja** es `page.getByRole("dialog", { name: "Horario de la semana" })`.
  Se monta antes de que el editor termine de cargar: «la hoja está lista»
  es **el diálogo y, dentro, el botón «Guardar» visibles**. El ayudante:

  ```js
  async function hojaLista(page) {
    const hoja = page.getByRole("dialog", { name: "Horario de la semana" });
    await hoja.getByRole("button", { name: "Guardar", exact: true }).waitFor({ timeout: 90000 });
    return hoja;
  }
  ```

- **Un doctor en el panel** es `page.locator('button[data-profesional="<id>"]')`
  (se ve desde 800 px de ancho); el elegido tiene `aria-pressed="true"`.
- **El diálogo de Contactos** es `page.getByRole("dialog", { name: "Escribir primero" })`.
  Se abre con el botón «Escribir primero» **de la fila de la persona** (el
  botón y el diálogo se llaman igual: el botón se busca dentro de la fila).
- **Lo que va a salir** se lee del globo, `[data-vista-previa]`, no de la
  sección «Así lo leerá la persona» (que incluye su título).
- **«No recargó»**: antes del clic, `await page.evaluate(() => { window.__081 = 1; })`;
  después, `window.__081 === 1` y `new URL(page.url()).pathname` igual.
- **«Sin desplazamiento horizontal»**:
  `document.documentElement.scrollWidth <= document.documentElement.clientWidth`.
- **Personas y teléfonos**: cada sección tiene su prefijo, para que ningún
  teléfono se repita en una corrida completa ni entre los dos guiones (un
  teléfono repetido da `409`):

  ```js
  const SECCION = { plantilla: 1, atiende: 2, cerebro: 3 };
  const telefono = (seccion, n) => `5730${SECCION[seccion]}${CORRIDA}${String(n).padStart(2, "0")}`; // 13 dígitos
  async function persona(seccion, n, nombre = `Persona ${CORRIDA}-${SECCION[seccion]}${String(n).padStart(2, "0")}`) {
    const r = await api("/api/contacts", { method: "POST", body: { name: nombre, phone: telefono(seccion, n) } });
    if (r.status !== 201) throw new Error(`no se creó ${nombre}: ${r.status}`);
    return { id: r.json.contact.id, telefono: telefono(seccion, n), nombre };
  }
  ```

  (`POST /api/contacts` responde `201 { contact }`; es el mismo patrón de
  `scripts/e2e-agendar-semana.mjs`.) La persona nace en la sede
  predeterminada: `SUP` se crea con **todas** las sedes para verla y `REC`,
  con esa sola (un operador lleva exactamente una sede; con dos, `422`).
  Ningún nombre ni número real.
- **Plantillas**: se crean con `crearPlantilla(nombre, cuerpo)` y se aprueban
  con `aprobar(nombre)` (`scripts/lib/profesionales-e2e.mjs`). Cuerpos:
  - `saludo`: `"Hola {{1}}, te escribimos de la clínica.\nTu cita es el {{2}} a las {{3}}."`
  - `sin_saludo`: `"Recordatorio: {{1}} tiene cita pendiente."`
- **Lo que cada guion deja como estaba** (en un `finally`): el color de
  acento en `#0d5bff` y los doctores activos como estaban (Entrega 1); el
  interruptor del Agente apagado y el cerebro falso cerrado (Entrega 2).

## 2. Entorno y bibliotecas

El de la 075:

| Cosa | Valor |
|---|---|
| App | `http://localhost:3260`, `next dev`, con `AGENDA=on`, `PROFESIONALES=on` y los mocks |
| Base | `vocero_075_e2e`, **recién creada** por `scratch/base-075.sh` antes de cada `Q` (`guardias()` acepta cualquier base local llamada `vocero_<NNN>_e2e`; aquí se usa la de la 075) |
| Entorno | `.env.e2e-075`, con **secretos nuevos** (lo crea `scratch/preparar-e2e-075.mjs`; no copia ningún valor de `.env`) |
| Ayudantes | `scratch/base-075.sh`, `app-075.sh`, `parar-075.sh`, `url-075.sh`, `correr-075.sh` y `preparar-e2e-075.mjs` **no están en el repositorio** (`scratch/` está ignorado): la Q01 los crea copiándolos de la [Q01 de la 075](../075-agenda-por-profesional/tasks.md#fase-0--entorno-y-preparación), pasos 4 y 6 |
| Cerebro | `BRAIN_DISPATCH_URL=http://127.0.0.1:3261/vocero/dispatch` y `BOT_API_KEY` ya están en `.env.e2e-075`: `despachoActivo()` es `true` |
| Navegador | `PLAYWRIGHT_CHROMIUM_EXECUTABLE=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell` |
| Cómo se corre | `node --env-file=.env.e2e-075 scripts/<guion>.mjs`, uno detrás de otro, nunca dos a la vez; app recién levantada antes de cada guion |

Bibliotecas:

- `scripts/lib/profesionales-e2e.mjs`: `BASE`, `CORRIDA`, `PN`, `ok`,
  `omitir`, `until`, `sleep`, `resumen`, `conReintento`, `secciones`,
  `guardias`, `sql`, `navegador`, `api` (devuelve `{ status, json }`; `body`
  es un objeto), `cerebro` (como `api`, pero con la llave del cerebro y sin
  sesión), `asumir(conversationId, sesion)`, `crearPlantilla`, `aprobar`,
  `outbox`, `cuentaDeEquipo(email, rol, sedeIds)` (roles que acepta el
  equipo: `supervisor`, `member`, `profesional`; **no existe `admin`**), `C`,
  `prepararBase`, `prepararCatalogo`, `prepararHorarios`, `encenderModo`,
  `limpiarEstado`.
- `scripts/lib/cerebro-falso.mjs` (solo Entrega 2):
  `levantarCerebroFalso({ base: BASE, botKey: process.env.BOT_API_KEY, responder: "ninguna" })`.
  Sus `encenderAgente` y `apagarAgente` **no sirven** con el `api` de la 075
  (esperan `{ res, json }` y `body` en texto). El guion trae el suyo:

  ```js
  async function agente(enabled) {
    const fin = Date.now() + 25000;
    for (;;) {
      const r = await api("/api/agent/profile", { method: "PUT", body: { enabled } });
      if (r.status !== 409 || !enabled || Date.now() > fin) return r;
      await sleep(1000); // el /health del cerebro se guarda 15 s
    }
  }
  ```

## 3. Datos

Los dos guiones empiezan como `scripts/e2e-disponibilidad-pantallas.mjs`:
`guardias({ profesionales: true })`, `prepararBase()`, `prepararCatalogo()`,
`prepararHorarios()`, `encenderModo()`. Después, lo propio:

| Dato | Guion | Cómo | Para qué |
|---|---|---|---|
| `DOC` | 1 | `C.prof.ruiz` (atiende de lunes a viernes en dos turnos; el sábado está libre y el negocio abre de 08:00 a 18:00; el domingo el negocio cierra) | `horario` |
| `OTRO` | 1 | `C.prof.gomez` | `H5 cambiar de doctor…`, `H9 al elegir otro…` |
| Horario limpio | 1 | Al empezar la sección: `GET /api/agenda/profesionales/DOC/franjas`; si trae franjas de `sat` o `sun`, `PUT` con la lista sin ellas (cuerpo del contrato de la 075, § 2.3) → `200` | Que la segunda corrida empiece igual que la primera |
| `INACTIVO` | 1 | `POST /api/agenda/profesionales { nombre: "Doctor inactivo ${CORRIDA}", especialidadIds: [<una de C.esp>] }` → `201 { profesional }`; después `PATCH /api/agenda/profesionales/{id} { activo: false }` → `200` | `H9` |
| `saludo`, `sin_saludo` | 1 y 2 | Las dos plantillas de § 1, aprobadas (cada guion crea las suyas; el nombre lleva `CORRIDA`) | `plantilla`, `atiende`, `cerebro` |
| `persona(seccion, n)` | 1 y 2 | § 1 | Una persona por caso |
| `sinNombre` | 1 | `persona("plantilla", 9, telefono("plantilla", 9))` (el nombre es el número) | `P7` |
| `SUP` | 1 y 2 | `cuentaDeEquipo("sup081-${CORRIDA}@prueba.test", "supervisor", [todas las sedes de C.sedes])` | `M3`, `M6` (no es el propietario); `A8`, `A9` (otra persona que toma) |
| `REC` | 2 | `cuentaDeEquipo("rec081-${CORRIDA}@prueba.test", "member", [C.sedes.poblado])` (la predeterminada: un operador lleva exactamente una) | `A11` (recepción) |
| Ventana vieja | 2 | `update conversation set last_inbound_at = now() - interval '2 days' where id = …` con `sql` | Cerrar la ventana de una conversación que ya recibió un mensaje |
| Entrante | 2 | `POST /api/dev/wa-mock/inbound { phoneNumberId: PN, from, name, text, waMessageId }` con `timeout: 180000` (como `pacienteNuevo`) | La respuesta de la persona |

Lecturas de comprobación (con `sql`, siempre filtrando por
`organization_id = C.organizationId`):

- **Atención**: `select ai_enabled, handoff_at from conversation where id = …`.
- **Trabajo**: `select estado, member_id from trabajo_conversacion where conversation_id = …`.
  «Sin responsable» = no hay fila, o `estado = 'finalizado'` y `member_id is null`.
- **Mensaje**: `select origin, author_user_id, text from message where id = …`.

## 4. Guiones

### 4.1 Entrega 1 — `scripts/e2e-ajustes-piloto.mjs` (nuevo)

`package.json`: `"test:e2e:ajustes-piloto": "node --env-file=.env scripts/e2e-ajustes-piloto.mjs"`.
Secciones (`SECCIONES=horario,plantilla,acento`; sin la variable, todas).

**La Entrega 2 no cambia este guion.** Sobre una base nueva el interruptor
del Agente está apagado: cuando exista «Quién atiende», la opción elegida al
abrir será «Yo» y enviar hará lo mismo que hoy. Por eso la sección
`plantilla` no toca el interruptor ni elige opción.

#### Sección `horario`

Como propietario, en 1440 × 900 salvo donde se diga.

| Etiqueta | Qué se hace y qué se afirma |
|---|---|
| `H1 Editar horario semanal abre la hoja sin cambiar de ruta` | En `/bookings/disponibilidad?profesional=DOC`, clic en el botón «Editar horario semanal». `hojaLista(page)`; `pathname` sigue siendo `/bookings/disponibilidad`; no recargó |
| `H1 en 1280 px la hoja y el calendario se ven a la vez` | Con la ventana en 1280 × 800: hay tres meses (`[data-mes]`) y el borde derecho de cada uno (`boundingBox().x + width`) queda a la izquierda del borde izquierdo del diálogo (`boundingBox().x`); no hay desplazamiento horizontal |
| `H1 en 1024 px la hoja va encima sin desplazamiento horizontal` | En 1024 × 768: el diálogo es visible, mide 460 px de ancho (± 1) y no hay desplazamiento horizontal |
| `H2 la hoja tiene los controles del editor` | Dentro del diálogo existen: el `select` «Copiar horario de…», el campo «Lunes, franja 1: inicio», el botón «+ otra franja del lunes», el botón «Copiar el lunes a…» y «Guardar» |
| `H2 la hoja muestra un solo título` | `hoja.getByRole("heading", { name: "Horario de la semana", exact: true })` cuenta `1` |
| `H2 Solo algunos muestra los tipos del doctor en la hoja` | En «Lunes, franja 1: Atiende» se elige «Solo algunos…»: aparece al menos una casilla (`checkbox`) dentro del grupo «Lunes, franja 1». Después se vuelve a «Todo» (no se guarda) |
| `H3 guardar actualiza Cada semana sin recargar` | «+ otra franja del sábado»; «Sábado, franja 1: inicio» = `08:00`, «…: fin» = `12:00`; «Guardar» → aparece «Horario guardado.»; la región «Cada semana» del panel (`getByRole("region", { name: "Cada semana", exact: true })`) tiene una fila (`li`) más que antes de guardar; no recargó |
| `H3 el horario quedó guardado` | `GET /api/agenda/profesionales/DOC/franjas` trae una franja `sat` de `08:00` a `12:00` |
| `H2 una franja fuera del horario de atención avisa en la hoja` | «+ otra franja del domingo», `09:00`–`10:00`, «Guardar» → dentro del diálogo aparece «Hay horas fuera del horario de atención: no se ofrecerán.» |
| `H2 Quitar franja quita la fila y se guarda` | «Quitar franja 1 del domingo» → el campo «Domingo, franja 1: inicio» ya no existe; «Guardar» → `GET …/franjas` no trae ninguna franja `sun` y el aviso de fuera de horario ya no está |
| `H5 sin cambios la hoja cierra sin preguntar` | Con la hoja lista y sin tocar nada, «Cerrar» → el diálogo desaparece y no aparece «Tienes cambios sin guardar…» |
| `H5 cerrar con cambios pregunta antes de descartar` | Se abre la hoja, se cambia «Lunes, franja 1: fin», «Cerrar» → aparece «Tienes cambios sin guardar en el horario de la semana.» y la hoja sigue abierta |
| `H5 Seguir editando conserva el cambio` | «Seguir editando» → el campo conserva el valor cambiado |
| `H5 Esc con cambios pregunta y no cierra la hoja` | `Escape` → vuelve a aparecer la pregunta y sigue visible 1 s después; la hoja sigue abierta. Un segundo `Escape` cierra la pregunta, no la hoja |
| `H5 cambiar de doctor con cambios pregunta` | Clic en el botón de `OTRO` en el panel → la pregunta; el doctor elegido no cambió (el botón de `DOC` sigue con `aria-pressed="true"`). «Seguir editando» |
| `H5 Agregar con cambios pregunta` | Clic en «Agregar» → la pregunta; no se abrió el formulario de fechas. «Seguir editando» |
| `H5 Descartar cambios cierra la hoja y no guarda` | «Cerrar» y «Descartar cambios» → la hoja se cierra; `GET …/franjas` trae la hora de fin de antes |
| `H6 la hoja no lista ausencias ni tiene Agregar ausencia` | Dentro del diálogo no hay encabezado «No atiende», ni texto «Ausencias por venir», ni enlace «Agregar ausencia» |
| `H6 accion=no-atiende sigue abriendo el formulario` | `// [ya pasa]` `/bookings/disponibilidad?profesional=DOC&accion=no-atiende` abre el formulario de fechas en «No atiende» |
| `H7 la dirección vieja del editor redirige a la hoja` | `visitar(page, "/settings/profesionales/DOC")` → la dirección final es `/bookings/disponibilidad` con `profesional=DOC` y `accion=semana`, y `hojaLista(page)` |
| `H7 un doctor que no existe sigue dando 404` | `// [ya pasa]` `/settings/profesionales/prof_no_existe` responde 404 |
| `H7 quien no es doctor va a Doctores desde la dirección de la cuenta` | `// [ya pasa]` Como propietario, `/bookings/disponibilidad/semana` termina en `/settings/profesionales` |
| `H8 la fila de Doctores enlaza a Disponibilidad` | En `/settings/profesionales`, la fila de `DOC` tiene un enlace «Disponibilidad» con `href` `/bookings/disponibilidad?profesional=DOC`, y ninguno llamado «Horario» |
| `H9 un doctor inactivo se abre por enlace con su aviso` | `/bookings/disponibilidad?profesional=INACTIVO` muestra «Inactivo: no se ofrece hasta que lo actives.» y el panel tiene un botón para `INACTIVO` cuyo texto contiene « · inactivo» |
| `H9 el horario de un doctor inactivo se puede guardar` | Se abre la hoja, «+ otra franja del lunes», `09:00`–`10:00`, «Guardar» → «Horario guardado.» |
| `H9 al elegir otro doctor el inactivo sale de la lista` | Clic en el botón de `DOC` → el panel ya no tiene botón para `INACTIVO` (cuenta `0`) |
| `H9 sin doctores activos, el inactivo se abre igual` | Dentro de un `try`/`finally`: `PATCH … { activo: false }` a los tres doctores de `C.prof`; `/bookings/disponibilidad?profesional=INACTIVO` muestra el aviso de inactivo y **no** el texto «Sin doctores» (ni la palabra del negocio que lo sustituya). En el `finally`: `PATCH … { activo: true }` a los tres |
| `H10 en 390 px la hoja ocupa la pantalla` | En 390 × 844, con `hojaLista(page)` de `DOC`: la caja del diálogo mide 390 de ancho y empieza en `y = 0`; no hay desplazamiento horizontal |
| `H10 en 390 px Guardar queda a la vista` | El botón «Guardar» está dentro de la ventana (`boundingBox().y + height <= 844`) sin desplazar |

`H3` (confirmación con citas fuera), `H4` y la mitad de `H7` (la cuenta del
doctor) las cubren las filas de [§ 4.3](#43-guiones-existentes-entrega-1).
`H11` la cubren los guiones sin bandera y `MODO=interruptor`, sin cambios
([§ 4.4](#44-regresión)).

#### Sección `plantilla`

Como propietario, en Contactos (`/contacts`).

| Etiqueta | Qué se hace y qué se afirma |
|---|---|
| `P9 la frase de arriba vale para cualquier persona` | Con `persona("plantilla", 0)`: el diálogo contiene «No te ha escrito en las últimas 24 h: para escribirle hay que usar una plantilla aprobada.» y no contiene «Nunca te ha escrito» |
| `P1 la vista previa muestra el texto con sus saltos de línea` | Se elige `saludo`: existe la región «Así lo leerá la persona», y el `innerText` de `[data-vista-previa]` tiene «te escribimos de la clínica.» y «Tu cita es el» separados por `\n` |
| `P2 el nombre de la persona viene puesto` | El campo «Nombre de la persona» vale `Persona` (el primer nombre) y el `innerText` de `[data-vista-previa]` empieza por «Hola Persona,» |
| `P3 los otros huecos se llaman Dato N y dicen dónde van` | Existen los campos «Dato 2» y «Dato 3»; en el diálogo se lee «Va después de “Tu cita es el”» y «Va después de “a las”» |
| `P5 con un hueco vacío el botón dice qué falta` | Sin escribir más: hay un botón deshabilitado con el texto «Falta: Dato 2, Dato 3»; `[data-vista-previa]` tiene dos marcas `[data-falta]` |
| `P4 escribir cambia la vista previa` | Se escribe `lunes` en «Dato 2» → `[data-vista-previa]` contiene «Tu cita es el lunes» y queda una sola marca `[data-falta]`; no salió ninguna petición `POST` (se cuentan con `page.on("request")`) |
| `P6 la nota de encabezado, pie y botones está` | El diálogo contiene «Si la plantilla tiene encabezado, pie o botones en Meta, también le llegan.» |
| `P1 lo enviado es lo que mostró la vista previa` | Se completa «Dato 3» con `10:00`; se lee el `innerText` de `[data-vista-previa]`; se envía («Iniciar conversación»): el `text` del último mensaje saliente de esa persona (por `sql`) es igual a lo leído |
| `P3 sin saludo todos los huecos son Dato N` | Con `persona("plantilla", 1)` y `sin_saludo`: existe «Dato 1», no existe «Nombre de la persona», y la pista es «Va antes de “tiene cita pendiente”» (los dos puntos cortan el tramo) |
| `P7 un contacto sin nombre deja el campo vacío` | Con `sinNombre` y `saludo`: «Nombre de la persona» está vacío y el botón empieza por «Falta: Nombre de la persona» |
| `P8 la Bandeja usa el mismo formulario` | En `/inbox?contact=<persona 0>` (su conversación quedó con el propietario y la ventana cerrada): bajo «Plantilla aprobada», al elegir `saludo`, existen «Nombre de la persona» con `Persona` y la región «Así lo leerá la persona»; no existe «Quién atiende la respuesta»; y, bajando por la zona que se desplaza, el botón de enviar queda dentro de la tarjeta del chat (que recorta lo que sobra) |

#### Sección `acento`

| Etiqueta | Qué se hace y qué se afirma |
|---|---|
| `M1 el propietario ve Color de acento en Apariencia` | En `/settings/appearance`: existe la tarjeta con encabezado «Color de acento», los cinco colores («Azul Vocero», «Azul acero», «Grafito», «Verde apagado», «Ciruela»), «Personalizado», la región «Muestra del color» (`getByRole("region", …)`) y el botón «Guardar color» |
| `M2 guardar el color cambia el acento de la app` | Se elige «Ciruela», «Guardar color» → «Color guardado ✓»; `GET /api/settings/branding` trae ese hex; tras `visitar(page, "/contacts")`, `getComputedStyle(document.documentElement).getPropertyValue("--accent")` es distinto del leído al principio |
| `M2 guardar el color conserva nombre, moneda y favicon` | `branding.name`, `branding.currency` y `branding.favicon` iguales a los leídos antes |
| `M2 la pantalla de entrada usa el color nuevo` | En un contexto de navegador **sin sesión**: `--accent` de `/login` después de guardar es distinto del leído (también sin sesión) antes de guardar |
| `M5 cambiar a otro tema claro conserva el acento` | `// [ya pasa]` Con un tema claro puesto («Vocero»), se elige otro claro («Papel»; el localizador se copia de `scripts/e2e-apariencia.mjs`) → `--accent` no cambia y `GET` trae el mismo hex. Al final se vuelve a «Vocero» |
| `M4 Marca ya no tiene el selector y enlaza a Apariencia` | En `/settings/branding`: `getByText("Color de acento", { exact: true })` cuenta `0`; no existe «Personalizado» ni «Botón de ejemplo»; la descripción de la tarjeta no dice «tu color»; existe «El color de acento ahora se cambia en Apariencia.» con un enlace a `/settings/appearance` |
| `M4 guardar el nombre en Marca conserva el color` | «Guardar marca» sin cambiar nada → «Marca guardada ✓»; `GET` trae el mismo `accent` |
| `M2 un cuerpo vacío da 422` | `PUT /api/settings/branding {}` → `422` |
| `M2 el cuerpo completo sigue valiendo` | `// [ya pasa]` `PUT { name, accent, currency }` con los valores actuales → `200` |
| `M3 quien no es propietario no ve la tarjeta y lee la frase` | Como `SUP`, en `/settings/appearance`: no existe «Guardar color»; existe «El color de acento es el mismo para todo el equipo: lo elige el propietario.» |
| `M6 un supervisor recibe 403 al guardar el color` | `// [ya pasa]` Como `SUP`, `PUT { accent: "#112233" }` → `403`; el `GET` no cambió |

Al terminar (en el `finally`): `PUT { accent: "#0d5bff" }` como propietario.

### 4.2 Entrega 2 — `scripts/e2e-quien-atiende.mjs` (nuevo)

`package.json`: `"test:e2e:quien-atiende": "node --env-file=.env scripts/e2e-quien-atiende.mjs"`.
Secciones (`SECCIONES=atiende,cerebro`; sin la variable, las dos).

El guion levanta el cerebro falso (`responder: "ninguna"`) una vez, antes de
las secciones, y lo cierra en el `finally`, donde también hace
`agente(false)`. Cada sección enciende el agente al empezar.

#### Sección `atiende`

`p(n)` es `persona("atiende", n)`. Todo por la API salvo las filas marcadas
**(pantalla)**. El orden importa: varias filas reutilizan la conversación de
una anterior.

| Etiqueta | Qué se hace y qué se afirma |
|---|---|
| `A0 el agente se pudo encender` | `agente(true)` → `200`. Si falla, el resto de la sección se omite con `omitir(...)` |
| `A1 el GET dice que Agente es la opción por defecto` | `GET /api/contacts/<p1>/start-conversation` → `200`, `situacion: "nueva"`, `opciones.agente.disponible: true`, `predeterminada: "agente"` |
| `A1 el formulario pregunta quién atiende con Agente elegido` | (pantalla) En el diálogo de `p1`: el grupo «Quién atiende la respuesta» tiene los radios «Agente» (marcado) y «Yo» |
| `A2 con Agente el formulario se queda en Contactos y enlaza la conversación` | (pantalla) Se completa `saludo` y se envía: aparece «Enviado. El agente contestará cuando la persona responda.» y el enlace «Ver conversación»; `pathname` sigue siendo `/contacts` |
| `A2 la conversación queda sin responsable y con la IA encendida` | Atención: `ai_enabled = true`, `handoff_at is null`. Trabajo: sin responsable |
| `A2 la plantilla salió por WhatsApp` | `outbox()` tiene una entrada más que antes, de tipo plantilla, para ese teléfono |
| `A2 el mensaje guarda quién lo envió` | Mensaje: `origin = 'template'` y `author_user_id` no nulo |
| `A2 la Bandeja la muestra En atención con IA` | (pantalla) Clic en «Ver conversación» → en `/inbox` se ve el texto «En atención con IA» en esa conversación |
| `A3 la respuesta de la persona llega al cerebro` | Entrante de `p1` con `Sí, por favor (${CORRIDA})` → `until`: `estado.recibidos` del cerebro falso tiene un despacho con ese `conversation.id` |
| `A3 la respuesta no entra a la cola de personas (5 s)` | `sleep(5000)`; Trabajo: sin fila con `estado = 'cola'` |
| `A4 con Yo la conversación queda con quien envió y la IA apagada` | `POST … { atiende: "yo" }` para `p2` → `200`, `atiende: "yo"`; Trabajo: `estado = 'atencion'` y `member_id` del propietario; Atención: `ai_enabled = false` o `handoff_at` no nulo |
| `A4 con Yo la app va a la Bandeja` | (pantalla) Con `p3`, se elige «Yo» y se envía → `pathname` termina en `/inbox` |
| `A12 sin atiende la ruta se comporta como hoy` | `// [ya pasa]` `POST` sin `atiende` para `p4` → `200`; Trabajo: `atencion` con el propietario |
| `A6 una conversación propia vuelve al agente` | Sobre la de `p4` (propia, ventana cerrada): `GET` → `situacion: "propia"`; `POST { atiende: "agente" }` → `200`, `atiende: "agente"`, sin `aviso`; Trabajo: sin responsable; Atención: `ai_enabled = true`, `handoff_at is null` |
| `A6 el formulario avisa cuando la conversación sigue contigo (respuesta simulada)` | (pantalla) En el diálogo de `p2` (propia): `page.route` responde al `POST` de `start-conversation` con `200 { messageId: "msg_x", conversationId: <la de p2>, atiende: "yo", aviso: "no_se_devolvio" }`; se elige «Agente» y se envía → aparece «Enviado, pero la conversación sigue contigo: devuélvela al agente desde la Bandeja.» y `pathname` sigue en `/contacts`. Después, `page.unroute`. (El servidor de este caso se prueba en la unitaria `081 A6 si no se puede devolver…`: no se provoca de forma fiable desde fuera) |
| `A7 una conversación en pausa sin responsable enciende la IA` | Sobre la de `p1`: ventana vieja; `update conversation set ai_enabled = false` con `sql`; `GET` → `situacion: "en_pausa"`; `POST { atiende: "agente" }` → `200`; Atención: `ai_enabled = true` |
| `A10 con la ventana abierta el POST responde 409` | `// [ya pasa]` Entrante de `p5` (crea su conversación con la ventana abierta): `POST` → `409 window_open`; `outbox()` no creció |
| `A10 el GET dice que la ventana está abierta` | `GET` de `p5` → `ventanaAbierta: true` y las dos opciones no disponibles con `ventana_abierta` |
| `A10 el formulario lo dice al abrir` | (pantalla) El diálogo de `p5` muestra «Esta persona te escribió hace menos de 24 h…» y no tiene ni el `select` «Plantilla para iniciar» ni botón de enviar |
| `A9 si la atención cambia con el formulario abierto, no se envía y lo dice` | (pantalla) `p6`: primero, por la API, `POST { atiende: "agente" }` (queda `con_agente`). Se abre su diálogo y se completa `saludo`. Entonces `SUP` la toma (`asumir(conversationId, SUP.sesion)`). Se envía → aparece «Cambió la atención de esta conversación. Vuelve a abrir el formulario.»; `outbox()` no creció; y, al releer, el diálogo muestra «La lleva otra persona del equipo.» |
| `A8 si la lleva otra persona no se puede con ninguna opción` | Como propietario, sobre `p6` (la lleva `SUP`): `GET` → `situacion: "de_otra_persona"`, las dos opciones con `la_lleva_otra_persona`; `POST { atiende: "yo" }` → `403`; `outbox()` no creció |
| `A11 recepción no puede abrir una conversación nueva` | Con la sesión de `REC`: `GET` de `p7` → `200`, `situacion: "nueva"`, las dos opciones con `sin_permiso`, `predeterminada: null`; `POST { atiende: "agente" }` → `403`; no hay conversación para `p7` (por `sql`) |
| `A5 con el agente apagado, Agente no está disponible y Yo es la opción por defecto` | `agente(false)`; `GET` de `p8` → `opciones.agente` `{ disponible: false, motivo: "agente_apagado" }`, `predeterminada: "yo"` |
| `A5 pedir Agente con el agente apagado da 409` | `POST { atiende: "agente" }` → `409 agente_no_disponible`; `outbox()` no creció; no se creó conversación para `p8` |
| `A5 el formulario muestra el motivo y elige Yo` | (pantalla) En el diálogo de `p8`: el radio «Agente» está deshabilitado, se lee «El agente está apagado.» y «Yo» está marcado |
| `A8 en la cola, Agente no está disponible y Yo sí` | Con el agente apagado, entrante de `p9` (cae en la cola), ventana vieja; `agente(true)` (con él apagado el motivo sería `agente_apagado`, que va antes en el contrato § 2.1): `GET` → `situacion: "en_cola"`, `agente.motivo: "espera_a_una_persona"`, `yo.disponible: true` |
| `A4 Yo toma una conversación de la cola y envía` | `POST { atiende: "yo" }` para `p9` → `200`; Trabajo: `atencion` con el propietario; `outbox()` creció en uno (K4) |
| `A5 con la persona en pausa el motivo es contacto_en_pausa` | Con el agente encendido, `update contact set ai_paused = true` para `p10` con `sql`; `GET` → `agente.motivo: "contacto_en_pausa"` |
| `A13 una plantilla desde la Bandeja no cambia quién atiende` | `// [ya pasa]` `POST /api/conversations/<la de p2>/messages/template` → `2xx`; Trabajo sigue en `atencion` con el propietario |

`A14` y `A15` se comprueban en pruebas unitarias
([tasks.md · Trazabilidad](tasks.md#trazabilidad)): el wa-mock no rechaza
plantillas a pedido. El `403` del `GET` para la cuenta del doctor lo
comprueba `scripts/e2e-profesionales-cuenta.mjs` (su fila
`P1 todas las rutas GET cerradas al rol responden 403`) por la fila nueva de
`scripts/lib/profesionales-rutas.mjs`.

#### Sección `cerebro`

`c(n)` es `persona("cerebro", n)`. Las llamadas a `/api/bot/*` van con
`cerebro(...)`. El contexto se pide con
`` cerebro(`/api/bot/context?conversationId=${id}`) `` y el agente contesta
con `cerebro("/api/bot/messages", { method: "POST", body: { conversationId, text } })`
(responde `200 { messageId }` y guarda el mensaje con `origin: "ai"`; exige
ventana abierta y la IA encendida en la conversación).

| Etiqueta | Qué se hace y qué se afirma |
|---|---|
| `X2 sin plantillas el campo no viene` | Entrante de `c1` (crea su conversación). Contexto: `"plantillasEnviadas" in json.conversation` es `false` |
| `X1 el contexto trae la plantilla enviada` | `c2`: `POST start-conversation { atiende: "agente" }` con `saludo` y `["Ana", "lunes", "10:00"]`; contexto → `conversation.plantillasEnviadas` tiene 1 elemento con `at` en ISO |
| `X1 el texto es el rellenado` | Ese elemento tiene `texto` que contiene «Hola Ana,» y «el lunes a las 10:00», y no contiene `{{` |
| `X1 después de responder la persona, la plantilla sigue en el contexto` | Entrante de `c2`; contexto → el campo sigue con 1 elemento |
| `X2 cuando el agente contesta, la plantilla sigue en el contexto` | El agente contesta en la de `c2` (`POST /api/bot/messages` → `200`); contexto → el campo sigue con la misma lista |
| `X4 el resto del contexto no cambió` | Las llaves de `json.conversation` de `c2` (con el campo), quitando `plantillasEnviadas`, son las mismas que las de `c1` |

`X3` y los topes (3 elementos, 30 días, 1024 caracteres) van en pruebas
unitarias.

### 4.3 Guiones existentes (Entrega 1)

Las etiquetas que se **renombran** conservan su criterio de la 075 o la 078
(esos guiones son de esas specs). Lo demás de cada guion no se toca.

**`scripts/e2e-profesionales-pantallas.mjs`**

| Qué | Antes | Ahora |
|---|---|---|
| Ayudante `abrirEditor(page, id)` | Visita `/settings/profesionales/{id}` y espera el encabezado «No atiende» (que solo existía con el editor ya cargado) | Visita la misma dirección (redirige) y espera el botón «Guardar» **dentro** del diálogo «Horario de la semana» (el diálogo se monta antes de que el editor cargue) |
| Ayudante `nuevaAusencia` | Clic en el enlace «Agregar ausencia» del editor | Visita `/bookings/disponibilidad?profesional={id}&accion=no-atiende` y sigue igual desde el formulario |
| `D3 No atiende crea una ausencia y Quitar la borra` | Busca la ausencia en la lista del editor (texto «10:00 a 12:00») y la quita ahí | Misma etiqueta. Busca la entrada en la sección «No atiende» **del panel** de «Disponibilidad» (`li[data-entrada]` con el motivo; las horas se leen «10:00–12:00», con raya) y la quita con su «Quitar» |
| `D3 una ausencia de varios días se guarda de una vez` | Espera 3 filas en el editor y las quita una a una | Misma etiqueta. El panel la muestra como **una** entrada agrupada; se comprueba con `GET /api/agenda/disponibilidad` que hay 3 ausencias con el mismo `serieId`, y se quita desde el panel (abre el formulario de la serie) |
| `D3 una ausencia que pisa citas avisa cuántas caen` | Entra por el enlace del editor | Misma etiqueta, entrando con `nuevaAusencia` nuevo |
| `D1 el editor cabe en 390 px` | Mide la página del editor | Misma etiqueta. `abrirEditor` ya espera la hoja cargada; mide sin desplazamiento horizontal |
| `P3 Mi disponibilidad es el editor de su horario` | Clic en el **enlace** «Editar horario semanal», espera la ruta `/bookings/disponibilidad/semana` y un `h1` «Horario de la semana» | Se renombra a `P3 Mi disponibilidad abre la hoja de su horario`: clic en el **botón** «Editar horario semanal» → el diálogo con su botón «Guardar»; `pathname` sigue siendo `/bookings/disponibilidad`; el campo «Lunes, franja 2: inicio» existe; el título se cuenta sin `level: 1` (ahora es el `h2` de la hoja) |
| `S2 la doctora retira su solicitud desde el editor`, `S5 el contador baja al retirar la solicitud` | `visitar(doctora, "/bookings/disponibilidad/semana")` y espera el botón «Retirar solicitud» | **Sin cambios**: la dirección redirige y la hoja tiene el mismo botón |
| Las demás filas que usan `abrirEditor` (entre ellas `D2 Solo algunos se guarda y se conserva al recargar` y `D4 una franja fuera del horario avisa`) | — | Sin cambios: los controles se llaman igual, ahora dentro de la hoja |

**`scripts/e2e-disponibilidad-pantallas.mjs`**

| Etiqueta de hoy | Ahora |
|---|---|
| `L5 cada semana es de solo lectura y enlaza al editor` | `L5 cada semana es de solo lectura y abre la hoja del horario`: «Cada semana» no tiene campos; tiene el **botón** «Editar horario semanal»; al pulsarlo aparece el diálogo «Horario de la semana» |
| `L5 la cuenta del doctor edita su semana en su propia ruta` (hace clic en un enlace y espera `` `${VISTA}/semana` `` y un encabezado) | `L5 la cuenta del doctor edita su semana en la hoja`: como la cuenta del doctor, el **botón** abre el diálogo y `pathname` sigue siendo `VISTA` |
| `U4 el editor semanal enlaza a la vista en No atiende` | `U4 el editor semanal ya no lista ausencias`: en el diálogo no hay «Agregar ausencia»; `?accion=no-atiende` abre el formulario |
| `L5 sin horario semanal lo dice`, `U4 el diálogo Bloquear de Citas sigue igual`, `X1 …`, `X2 …`, `L9 …` | Sin cambios |

**`scripts/lib/profesionales-rutas.mjs`** — es de la **Entrega 2**: una fila
nueva en `RUTAS_ROL_PROFESIONAL` (llaves sin método),
`"/api/contacts/[id]/start-conversation": "403"`.

### 4.4 Regresión

La Q final de cada entrega corre, cada guion sobre base nueva y con la app
recién levantada:

| Guion | Entorno | Qué protege | Entrega 1 | Entrega 2 |
|---|---|---|---|---|
| `e2e-ajustes-piloto.mjs` (dos veces seguidas) | 075 | H, P, M | sí | sí (la sección `plantilla` con el formulario ya ampliado) |
| `e2e-quien-atiende.mjs` (dos veces seguidas) | 075 | A, X | — | sí |
| `e2e-profesionales-pantallas.mjs` | 075 | El editor en la hoja (§ 4.3) | sí | — |
| `e2e-disponibilidad-pantallas.mjs`, `e2e-disponibilidad.mjs` | 075 | «Disponibilidad» | sí | — |
| `e2e-profesionales-cuenta.mjs` | 075 | La cuenta del doctor; en la Entrega 2, la fila nueva de rutas | sí | sí |
| `e2e-profesionales-gestion.mjs` y después `MODO=interruptor … e2e-profesionales-sin-bandera.mjs` | 075, misma base | R3 con el interruptor apagado | sí | sí |
| `e2e-disponibilidad-sin-bandera.mjs`, `e2e-profesionales-sin-bandera.mjs` | 075 con `PROFESIONALES=off` | Las tres direcciones dan 404 sin bandera (`H11`) | sí | — |
| `e2e-agendar-semana.mjs` | 075 | `start-conversation` sin `atiende` (M4 de la 080) | sí | sí |
| `e2e-profesionales-cerebro.mjs` | 075 | El contexto del cerebro | — | sí |
| `e2e-tipos-de-cita-pantallas.mjs` | 079 (`.env.e2e-079`, puerto 3290) | «Atiende» por franja a través de la redirección (ES6) | sí, si ese entorno existe | — |
| `e2e-apariencia.mjs`, `e2e-favicon.mjs` | 075, **cada uno sobre base nueva** (crean su propio propietario, y el registro se cierra en cuanto existe una organización) | La marca y Apariencia, sin cambios | sí | — |
| `e2e-alta-manual.mjs`, `e2e-cuenta-de-mensajes.mjs` | 075, cada uno sobre base nueva (igual) | Escribir primero, sin cambios | sí | sí |

Se comparan con la línea base de la primera `Q` de cada entrega: ningún
`FAIL` que no estuviera.

## 5. Textos de pantalla

Los textos nuevos, exactos. Los del editor del horario no cambian y no se
repiten aquí.

| Entrega | Dónde | Texto |
|---|---|---|
| 1 | Hoja, título | Horario de la semana |
| 1 | Botón del panel | Editar horario semanal |
| 1 | Diálogo de cambios, nombre | Cambios sin guardar |
| 1 | Diálogo de cambios, texto | Tienes cambios sin guardar en el horario de la semana. |
| 1 | Diálogo de cambios, botones | Seguir editando · Descartar cambios |
| 1 | Doctor inactivo, aviso | Inactivo: no se ofrece hasta que lo actives. |
| 1 | Doctor inactivo, en la lista | `<nombre> · inactivo` |
| 1 | Fila de Doctores | Disponibilidad |
| 1 | Formulario de Contactos, frase de arriba | No te ha escrito en las últimas 24 h: para escribirle hay que usar una plantilla aprobada. |
| 1 | Formulario de Contactos, sin plantillas | WhatsApp solo permite escribirle con una **plantilla aprobada**, y todavía no tienes ninguna. |
| 1 | Campo del nombre | Nombre de la persona |
| 1 | Otros campos | Dato 2, Dato 3… |
| 1 | Pistas | Va después de “…” · Va antes de “…” |
| 1 | Vista previa, título | Así lo leerá la persona |
| 1 | Vista previa, nota | Se muestra el texto del mensaje. Si la plantilla tiene encabezado, pie o botones en Meta, también le llegan. |
| 1 | Botón con huecos vacíos | Falta: Dato 2, Dato 3 |
| 1 | Tarjeta de Apariencia | Color de acento |
| 1 | Muestra (nombre de la región) | Muestra del color |
| 1 | Muestra | Botón de ejemplo · Enlace de ejemplo |
| 1 | Botón y confirmación | Guardar color · Color guardado ✓ |
| 1 | «Tema», propietario | …El color de acento, abajo, se mantiene en todos los temas. |
| 1 | «Tema», los demás | …El color de acento es el mismo para todo el equipo: lo elige el propietario. |
| 1 | Marca, descripción de la tarjeta | Este CRM es tuyo: ponle el nombre de tu negocio. Se refleja en toda la interfaz y en la pantalla de inicio de sesión. |
| 1 | Marca | El color de acento ahora se cambia en Apariencia. |
| 2 | Pregunta | Quién atiende la respuesta |
| 2 | Opciones | Agente · Yo |
| 2 | Motivos | No hay un agente conectado. · El agente está apagado. · El agente está en pausa para esta persona. · Esta conversación espera a una persona: tómala en la Bandeja. · La lleva otra persona del equipo. · Una persona que pueda asignar debe abrir la conversación |
| 2 | Ventana abierta | Esta persona te escribió hace menos de 24 h: puedes responderle directo desde la Bandeja, sin plantilla |
| 2 | Tras enviar con «Agente» | Enviado. El agente contestará cuando la persona responda. |
| 2 | Enlace | Ver conversación |
| 2 | Tras enviar sin poder devolver | Enviado, pero la conversación sigue contigo: devuélvela al agente desde la Bandeja. |
| 2 | La atención cambió | Cambió la atención de esta conversación. Vuelve a abrir el formulario. |
| 2 | No se pudo leer la situación | No se pudo cargar. Vuelve a abrir el formulario. |

«Doctor» en esta tabla es la palabra del negocio: en el código sale de
`useVocabulario()` (`profesional`), no se escribe a mano.

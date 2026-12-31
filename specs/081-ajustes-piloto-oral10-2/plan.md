# Plan 081 — Ajustes del piloto de Oral 10, segunda ronda

[Spec](spec.md) · [Contrato](contracts/ajustes-piloto.md) · [Tareas](tasks.md) · [Guiones E2E](e2e.md) · [Encargo para Nea](nea.md)

Todo lo que este plan cita del código se abrió el 31 de diciembre de 2026 en
`codex/coolify-deploy`, commit `23a23f9`, y ese mismo día lo contrastaron dos
revisores independientes; sus correcciones ya están aplicadas aquí. Lo que
sigue sin poderse comprobar desde este repositorio está en
[§ 11](#11-lo-que-no-se-verificó).

## 1. Resumen técnico

| Entrega | Pieza | Dónde | Qué |
|---|---|---|---|
| 1 | La hoja | `src/components/agenda/disponibilidad/hoja.tsx` (nuevo; sale de `formulario-fechas.tsx`) | El marco lateral que hoy es privado (`Marco`), exportado como `Hoja` con dos tamaños: `normal` (el de hoy) y `amplio` |
| 1 | El editor en la hoja | `src/components/agenda/horario-profesional.tsx` | Dos props nuevas (`onGuardado`, `onSucio`); sin la sección «No atiende»; con su propia zona de desplazamiento; los controles y sus nombres no cambian |
| 1 | Cambios sin guardar | `src/lib/copiar-horario.ts` | `hayCambiosDeHorario(original, actual)`, pura |
| 1 | Abrir y cerrar | `src/components/agenda/disponibilidad/disponibilidad-client.tsx`, `panel-profesionales.tsx` | Estado `semana`, guarda de cambios sin guardar, doctor inactivo, `?accion=semana` |
| 1 | Redirecciones | `src/app/(app)/settings/profesionales/[id]/page.tsx`, `src/app/(app)/bookings/disponibilidad/semana/page.tsx`, `…/disponibilidad/page.tsx` | Las dos páginas viejas redirigen; la de «Disponibilidad» lee `accion=semana` |
| 1 | Lectura | `src/lib/calendario-disponibilidad.ts`, `src/server/agenda/profesionales/horario-http.ts`, `fechas.ts` | `rutaDeLaSemana`; `buscarProfesional` trae `activo`; `editarSemanal` cambia de valor |
| 1 | Atajo | `src/components/agenda/profesionales-client.tsx` | «Horario» → «Disponibilidad» |
| 1 | Campos de plantilla | `src/lib/templates.ts` | `camposDePlantilla`, `valoresIniciales`, `vistaPrevia`, `faltantes`: puras |
| 1 | Formulario de plantilla | `src/components/plantilla-campos.tsx` (nuevo) | Campos con nombre + «Así lo leerá la persona». Lo usan Contactos y la Bandeja |
| 1 | Acento | `src/components/settings/acento-card.tsx` (nuevo), `apariencia-client.tsx`, `branding-client.tsx`, `src/app/api/settings/branding/route.ts`, `src/app/(app)/settings/appearance/page.tsx` | La tarjeta se muda; la ruta acepta cambios parciales |
| 2 | Quién atiende | `src/lib/iniciar-conversacion.ts` (nuevo, puro) + `src/server/inbox/iniciar-conversacion.ts` (nuevo) | La decisión y el ejecutor; la ruta queda delgada |
| 2 | Ruta | `src/app/api/contacts/[id]/start-conversation/route.ts` | `GET` nuevo; `POST` con `atiende` y `situacion` |
| 2 | Autor del mensaje | `src/server/whatsapp/templates.ts` | `sendTemplate` acepta `authorUserId` opcional |
| 2 | El formulario pregunta | `src/components/contacts/start-conversation.tsx`, `contacts-client.tsx` | «Quién atiende la respuesta», encima de lo que dejó la Entrega 1 |
| 2 | Lo que ve el cerebro | `src/lib/plantillas-enviadas.ts` (nuevo, puro) + `src/server/inbox/plantillas-enviadas.ts` (nuevo) + `src/app/api/bot/context/route.ts` + `docs/openapi.json` | `conversation.plantillasEnviadas` |

Sin migración, sin variables de entorno nuevas, sin dependencias nuevas.

## 2. Entregas y convivencia

**Entrega 1** (`081-ajustes-piloto-oral10-2`): H, P y M. Se construye, se
verifica, se fusiona y se despliega sola. `git diff` de esa rama no toca
`src/app/api/contacts/**`, `src/app/api/bot/**`, `docs/openapi.json`,
`src/server/whatsapp/templates.ts` ni `src/server/inbox/**`.

**Entrega 2** (`081b-quien-atiende`): A y X. Parte de `codex/coolify-deploy`
cuando la Entrega 1 ya está fusionada ahí. Se construye y se verifica, pero
**no se fusiona ni se despliega** hasta que exista una versión de Nea que lea
`plantillasEnviadas` ([nea.md](nea.md)). El despliegue es: CRM primero,
imagen de Nea después (etiqueta y digest en `integraciones/nea/Dockerfile`,
commit y `push` propios), como hizo la 077.

Lo único que las dos entregas tocan en común es
`src/components/contacts/start-conversation.tsx` y `contacts-client.tsx`: la
Entrega 1 los deja preparados (§ 4.3) y la Entrega 2 **añade** sin reescribir
(§ 6.3).

Con las otras specs:

- **075.** Sus criterios D1–D4 y P3 describen el editor en página propia. La
  081 conserva el componente y todo lo que hace, y cambia dónde se dibuja.
  Las rutas de API del horario (`/api/agenda/profesionales/{id}/franjas`,
  `/api/agenda/solicitudes/{id}`, `/api/agenda/ausencias/{id}`) no cambian.
- **078.** «Disponibilidad» gana una segunda hoja. La hoja de «Agregar»
  (`FormularioFechas`) no cambia de comportamiento; solo su marco pasa a un
  archivo compartido.
- **079.** «Atiende» por franja (`servicioIds` de cada franja) vive dentro
  del editor y viaja con él. Su guion `e2e-tipos-de-cita-pantallas.mjs` entra
  por la dirección vieja y sigue pasando por la redirección.
- **080.** No se toca nada de la semana por recurso ni del panel «Agendar
  cita». `e2e-agendar-semana.mjs` (M4) llama a `start-conversation` sin
  `atiende`: sigue recibiendo el comportamiento de hoy (K8).
- **036 (cerebro).** Solo se añade un campo opcional al contexto.

## 3. H · El horario en Disponibilidad — Entrega 1

### 3.1 La hoja compartida

`Marco` (privado en `formulario-fechas.tsx`) pasa a
`src/components/agenda/disponibilidad/hoja.tsx` como:

```ts
export function Hoja(props: {
  titulo: string;
  subtitulo: string;
  onCerrar: () => void;
  tamano?: "normal" | "amplio"; // por defecto "normal"
  children: React.ReactNode;
}): JSX.Element
```

Lo que no depende del tamaño es lo de hoy: `<aside role="dialog"
aria-modal="false" aria-label={titulo} tabIndex={-1}>`, el foco al abrir, la
cabecera con `h2` (título), el subtítulo y el botón «Cerrar».

- `normal`: la cadena de clases de hoy, **carácter por carácter** (la hoja de
  «Agregar» no cambia).
- `amplio`: esta cadena, completa (no lleva **ninguna** clase `lg:`; las de
  `normal` —`lg:static lg:z-auto lg:w-[360px] lg:shrink-0 lg:shadow-none`—
  le ganarían al ancho de 460 px y le quitarían la sombra entre 1024 y 1279):

  ```text
  fixed inset-0 z-50 flex flex-col bg-popover pb-[env(safe-area-inset-bottom)] shadow-pop focus:outline-none min-[800px]:left-auto min-[800px]:w-[460px] min-[800px]:border-l xl:static xl:z-auto xl:min-h-0 xl:shrink-0 xl:shadow-none
  ```

  | Ancho de la ventana | Cómo se ve |
  |---|---|
  | < 800 px | Pantalla completa |
  | 800–1279 px | 460 px encima del borde derecho, de arriba abajo, con sombra |
  | ≥ 1280 px | Columna fija de 460 px al lado del calendario |

`Hoja` pone a sus hijos directamente en la columna flex, sin zona de
desplazamiento: **cada contenido trae la suya** (`FormularioFechas` ya la
trae: `min-h-0 flex-1 … overflow-y-auto p-4`; el editor la gana en § 3.2).

`formulario-fechas.tsx` importa `Hoja` y deja de definir `Marco`. Sus
exportaciones (`aperturaDelDia`, `camposNuevos`, `FormularioFechas`, `RUTA`,
`Apertura`, `Hecho`) no cambian.

Por qué 1280 px: el menú lateral mide 76 px desde `lg`
(`src/components/app-nav.tsx`, `w-[76px]`), el marco de la app añade su hueco
y su relleno (`app-shell.tsx`, `lg:gap-[var(--hueco)] lg:p-[var(--hueco)]`,
12 px en densidad normal) y el panel de doctores mide 270. Con la hoja de 460
px fija, a los tres meses les quedan unos 438 px en una ventana de 1280 y
unos 598 en una de 1440. Es más de lo que tienen hoy en el caso más apretado
que ya existe (la hoja de «Agregar», de 360 px, fija desde 1024: unos 282 px).
El guion mide que no haya desplazamiento horizontal en 390, 1024, 1280 y 1440
px ([e2e.md](e2e.md), `H1` y `H10`).

### 3.2 El editor dentro de la hoja

Después de la 081, `HorarioProfesional` solo se dibuja dentro de la hoja
(las dos páginas que lo usaban redirigen, § 3.6). Por eso no hay un modo
«página» y un modo «hoja»: el componente pasa a ser el contenido de la hoja.

```ts
export function HorarioProfesional(props: {
  profesionalId: string;
  onGuardado?: () => void;            // tras 200, 202 y «Retirar solicitud»
  onSucio?: (sucio: boolean) => void; // cada vez que cambia «hay cambios sin guardar»
}): JSX.Element
```

**Distribución.** La raíz, que hoy es `<div className="space-y-4">`, pasa a:

```tsx
<div className="flex min-h-0 flex-1 flex-col">
  <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
    {/* todo lo de hoy menos la fila de «Guardar» */}
  </div>
  <div className="border-t px-4 py-3">
    {/* el error o el aviso de guardado, y «Guardar» */}
  </div>
</div>
```

Así «Guardar» queda siempre a la vista y lo demás desplaza. Los dos retornos
tempranos («Cargando…» y el de error con «Reintentar») llevan `p-4`.

**El título.** El `h4` «Horario de la semana» (`id="horario-semana"`) se
**quita**: el título visible es el `h2` de la hoja. El `fieldset` que hoy
dice `aria-labelledby="horario-semana"` pasa a
`aria-label="Horario de la semana"`. (Dejar el `h4` con `sr-only` no sirve:
Playwright lo cuenta como visible y habría dos títulos.)

**Cada día** deja la rejilla de dos columnas: la clase
`grid gap-2 py-3 sm:grid-cols-[7rem_minmax(0,1fr)]` pasa a `grid gap-2 py-3`
(el nombre del día arriba, las franjas debajo). `sm:` mira el ancho de la
ventana, no el de la hoja, y en 460 px no cabe.

**Se quita la sección «No atiende»** entera: el `h4`, la lista «Ausencias
por venir», los botones «Quitar» y el enlace «Agregar ausencia». El tipo
`Horario` conserva `ausencias` (la ruta no cambia); el componente deja de
usarlo. `Horario.profesional` pasa a `{ id; nombre; activo: boolean }`.

**`onGuardado?.()`** se llama después de: el `PUT` real con `200`, el `PUT`
real con `202`, y el `PATCH … { accion: "retirar" }` con éxito.

**`onSucio`.** La referencia contra la que se compara son las franjas **ya
filtradas** que `cargar()` pone en pantalla: en `cargar()`, junto a
`setFilas(conClaves(soloDeLaLista(h.json.franjas, suyos)))`, se guarda esa
misma lista filtrada (sin las claves) en un estado `cargadas`. `cargar()` se
vuelve a llamar tras un `200`, un `202` y «Retirar solicitud», así que la
referencia se pone al día sola. Un `useEffect` llama
`onSucio?.(hayCambiosDeHorario(cargadas, filas))`. (Si se comparara con
`horario.franjas` sin filtrar, un doctor con un tipo desactivado abriría con
«cambios» sin haber tocado nada.)

**No cambian** (los guiones dependen de ellos): `aria-label` «Copiar horario
de…», los grupos `role="group"` por día («Lunes») y por franja («Lunes,
franja 1»), las etiquetas «Lunes, franja 1: inicio | fin | sede | Atiende»,
«Quitar franja 1 del lunes», «+ otra franja del lunes», el botón de texto
«Copiar a…» (su nombre accesible es «Copiar el lunes a…»), «Guardar», los
textos del diálogo de confirmación y los avisos.

### 3.3 Cambios sin guardar

En `src/lib/copiar-horario.ts`:

```ts
/** `true` si las dos listas no describen el mismo horario. No importa el orden. */
export function hayCambiosDeHorario(original: FranjaDto[], actual: FranjaDto[]): boolean
```

`FranjaDto` (`src/lib/agenda-profesionales.ts`) es
`{ dia, inicio, fin, sedeId, servicioIds: string[] | null }`. La clave de
cada franja es `dia|inicio|fin|sedeId|<atiende>`, donde `<atiende>` es
`"todo"` si `servicioIds` es `null`, y los ids ordenados y unidos con `,` si
es una lista. **Solo `null` es «Todo»**: una lista vacía (`[]`) es «Solo
algunos…» sin nada marcado, y **es distinta** de `null`. Se comparan las dos
listas de claves ordenadas.

(`servicioIdsAtendidos` es otra cosa: la lista de tipos que atiende el
doctor, que viene en la respuesta del horario entero.)

En `DisponibilidadClient`:

- Estado nuevo `semana: { abierta: boolean; sucia: boolean }` y
  `porConfirmar: (() => void) | null` (la acción que quedó esperando).
- `intentar(accion)`: si `semana.abierta && semana.sucia`, guarda `accion` en
  `porConfirmar` y muestra el diálogo; si no, la ejecuta.
- Pasan por `intentar`: cerrar la hoja, `elegir(id)` (cambiar de doctor),
  `agregar` y cualquier `abrir(...)` de la hoja de fechas, y Esc.
- El diálogo usa `Dialogo` de `src/components/agenda/catalogo-ui.tsx`
  (`nombre="Cambios sin guardar"`), con el texto «Tienes cambios sin guardar
  en el horario de la semana.» y los botones «Seguir editando» (cierra el
  diálogo) y «Descartar cambios» (ejecuta `porConfirmar`).
- **Esc.** El `useEffect` que hoy cierra el formulario con Esc:
  1. no hace nada si hay un `dialog[open]` en el documento
     (`document.querySelector("dialog[open]")`): Esc cierra primero el
     diálogo nativo que esté encima;
  2. si va a abrir la pregunta de cambios sin guardar, llama antes
     `e.preventDefault()`: `Dialogo` abre con `showModal()`, y sin eso la
     misma pulsación podría cerrarlo en cuanto se abre.
- Las dos hojas no conviven: abrir la de fechas cierra la del horario (con
  `intentar`) y abrir la del horario cierra la de fechas (`cerrar()`).
- La hoja lleva `key={elegido}`: cambiar de doctor la monta de nuevo.
- Al cerrar la pestaña con cambios sin guardar no se pregunta (igual que el
  editor de hoy).

### 3.4 Abrir la hoja

- `PanelProfesionales` cambia la prop `editarSemanal: string | null` por
  `onEditarSemanal: (() => void) | null`. En `CadaSemana`, el `Link` pasa a
  `<button type="button">` con el mismo texto («Editar horario semanal») y
  las mismas clases.
- **El botón existe una sola vez.** Por debajo de 800 px el panel solo
  esconde la lista de doctores (`ul … hidden … min-[800px]:block`); «Cada
  semana» sigue a la vista, debajo del calendario. No se duplica el botón en
  la cabecera del teléfono (dos botones con el mismo nombre romperían los
  localizadores estrictos de los guiones).
- `DisponibilidadClient` recibe `abrirSemana: boolean` (de la página:
  `params.accion === "semana"`) y abre la hoja **una vez**, cuando llegan los
  datos del doctor elegido (mismo patrón que `porAbrir` para
  `abrirNoAtiende`).
- La hoja:

  ```tsx
  <Hoja titulo="Horario de la semana" subtitulo={deElegido.profesional.nombre} tamano="amplio" onCerrar={…}>
    <HorarioProfesional key={elegido} profesionalId={elegido} onGuardado={recargar} onSucio={…} />
  </Hoja>
  ```

- La hoja se monta enseguida y el editor muestra «Cargando…» hasta que llega
  su lectura: quien espere «la hoja lista» (un guion) espera el botón
  «Guardar» dentro del diálogo, no solo el diálogo.
- `recargar()` vuelve a leer la lista y los datos: «Cada semana» y el
  calendario se ponen al día sin recargar la página (H3).
- El relleno inferior que hoy se pone con el formulario abierto en teléfono
  (`max-[799px]:pb-[65dvh]`) no aplica a la hoja amplia: cubre toda la
  pantalla.

### 3.5 Doctor inactivo

- `buscarProfesional` (`horario-http.ts`) añade `activo` a su `select` y a su
  tipo de retorno: `{ id, nombre, activo }`. Lo usan `leerDisponibilidad` y la
  ruta de franjas; las dos lo devuelven tal cual dentro de `profesional`.
- Los tres tipos que describen a ese doctor ganan `activo: boolean`:
  `DisponibilidadDto.profesional` (`fechas.ts`), `Disponibilidad.profesional`
  (`disponibilidad-client.tsx`) y `Horario.profesional`
  (`horario-profesional.tsx`).
- `cargarLista` hoy descarta al elegido si no está en la lista
  (`lista.some(id === previo) ? previo : primero`). Cambio: **si el elegido
  vino de la dirección** (`profesionalInicial`) se conserva aunque no esté en
  la lista; solo se cae al primero (o a `null` si la lista está vacía) cuando
  `cargarDatos` responde `404` o `403` para él.
- **El estado vacío.** Hoy `lista?.length === 0` dibuja «Sin doctores» en vez
  del panel y el calendario. Pasa a `lista?.length === 0 && elegido === null`:
  con la lista vacía pero un doctor (inactivo) elegido, se dibuja su
  calendario.
- Con `deElegido.profesional.activo === false`:
  - encima del calendario, el aviso «Inactivo: no se ofrece hasta que lo
    actives.» (`role="status"`);
  - la lista que se le pasa al panel y al selector del teléfono lleva una
    entrada más para él, al final, con el nombre seguido de « · inactivo»
    (`especialidades: ""`, `diasSemana` calculado de su `semanal`,
    `fechasFuturas: 0`, `puedo: deElegido.puedo`). Con `diasSemana: []` el
    panel diría «Sin horario» de alguien que sí lo tiene.
- Al elegir otro doctor, la entrada desaparece (ya no es el elegido).

### 3.6 Redirecciones y atajo

La dirección sale de una sola función, pura, en
`src/lib/calendario-disponibilidad.ts`:

```ts
/** La dirección que abre la hoja «Horario de la semana». Sin doctor, la del propio (cuenta del doctor). */
export function rutaDeLaSemana(profesionalId?: string): string
// rutaDeLaSemana("prof_1") → "/bookings/disponibilidad?profesional=prof_1&accion=semana"
// rutaDeLaSemana()         → "/bookings/disponibilidad?accion=semana"
```

La usan las dos páginas que redirigen y `leerDisponibilidad` (`fechas.ts`),
donde `editarSemanal` pasa a `rutaDeLaSemana(profesionalId)` para los dos
valores de `puedo`.

`src/app/(app)/settings/profesionales/[id]/page.tsx` conserva sus cuatro
guardas en el orden de hoy y termina en `redirect(rutaDeLaSemana(id))`. Su
función se llama hoy `HorarioProfesionalPage`; se queda con ese nombre.

`src/app/(app)/bookings/disponibilidad/semana/page.tsx` conserva
`notFound()` sin bandera, `/login` sin sesión y `/settings/profesionales`
para quien no es cuenta de doctor, y termina en
`redirect(rutaDeLaSemana())`. Ya no necesita `perfilDelActor` ni
`CuentaSinVincular`: la página de destino los resuelve.

Las dos páginas **siguen en disco**, así que los guiones que comprueban que
dan 404 sin bandera (`e2e-disponibilidad-sin-bandera.mjs`,
`e2e-profesionales-sin-bandera.mjs`) no cambian.

`profesionales-client.tsx`: el enlace de la fila pasa de «Horario» →
`/settings/profesionales/{id}` a «Disponibilidad» →
`/bookings/disponibilidad?profesional={id}` (sin `accion`: el atajo lleva a
la pantalla, no a la hoja).

## 4. P · La vista previa de la plantilla — Entrega 1

### 4.1 Reglas puras (`src/lib/templates.ts`)

```ts
export type CampoDePlantilla = {
  n: number;            // el número del hueco: 1, 2…
  esNombre: boolean;
  etiqueta: string;     // «Nombre de la persona» o «Dato 2»
  pista: string | null; // «Va después de “…”», «Va antes de “…”» o null
};
export function camposDePlantilla(body: string): CampoDePlantilla[];
export function valoresIniciales(campos: CampoDePlantilla[], nombreContacto: string | null): string[];
export type TrozoDeVista = { tipo: "texto"; texto: string } | { tipo: "valor"; n: number; texto: string } | { tipo: "falta"; n: number; etiqueta: string };
export function vistaPrevia(body: string, valores: string[], campos: CampoDePlantilla[]): TrozoDeVista[];
export function faltantes(campos: CampoDePlantilla[], valores: string[]): CampoDePlantilla[];
```

- **Cuántos campos**: uno por número distinto, de 1 a `countVariables(body)`
  (la función que ya existe en ese archivo). Un número repetido en el texto
  es un solo campo.
- **`esNombre`**: solo puede serlo **un** campo, el de número más bajo cuyo
  hueco va justo después de una palabra de saludo, permitiendo entre los dos
  solo espacios, comas, `¡` o `*`. Palabras (sin distinguir mayúsculas ni
  tildes): `hola`, `buenas`, `buenos días`, `buenas tardes`, `buenas noches`,
  `estimado`, `estimada`, `apreciado`, `apreciada`, `querido`, `querida`,
  `señor`, `señora`, `sr.`, `sra.`, `don`, `doña`, `hi`, `hello`, `dear`.
- **`etiqueta`**: «Nombre de la persona» si `esNombre`; si no, `Dato ${n}`.
- **`pista`** (solo para los que no son nombre): las palabras pegadas al
  hueco dentro de su **tramo**. El tramo va desde el corte anterior hasta el
  corte siguiente; un corte es `.`, `!`, `?`, `:`, un salto de línea u
  **otro hueco**. Si hay palabras antes del hueco en su tramo, «Va después
  de “<las últimas 4, como mucho>”»; si no las hay pero sí después, «Va
  antes de “<las primeras 4, como mucho>”»; si no hay ninguna, `null`. Las
  palabras se copian como están en el texto, sin la puntuación de los
  extremos. Ejemplo: en «Tu cita es el {{2}} a las {{3}}.», el 2 «Va después
  de “Tu cita es el”» y el 3 «Va después de “a las”»; en «Recordatorio:
  {{1}} tiene cita pendiente.», el 1 «Va antes de “tiene cita pendiente”».
- **`valoresIniciales`**: una cadena por campo; `primerNombre(nombreContacto)`
  (de `src/lib/respuestas-rapidas.ts`) para el campo `esNombre`, `""` para el
  resto. `primerNombre` ya devuelve `""` si el nombre no tiene letras.
- **`vistaPrevia`**: parte el texto en trozos; cada `{{n}}` es `valor` (con
  el valor recortado) si lo hay, o `falta` (con la etiqueta del campo) si
  está vacío. El texto conserva sus saltos de línea.
- **`faltantes`**: los campos cuyo valor, recortado, está vacío.

`renderBody` (ya existe) sigue siendo lo que arma el texto real al enviar; la
vista previa no lo sustituye.

### 4.2 El componente (`src/components/plantilla-campos.tsx`)

```tsx
export function PlantillaCampos(props: {
  body: string;
  valores: string[];
  onValores: (valores: string[]) => void;
}): JSX.Element
```

Controlado: quien lo usa guarda `valores` (y los reinicia con
`valoresIniciales` al cambiar de plantilla). Por eso no recibe el nombre del
contacto: solo lo necesita quien calcula los valores iniciales. Dibuja:

1. Un campo por `CampoDePlantilla`: `<label>` visible con la etiqueta,
   `<input>` con `aria-label` igual a la etiqueta, y la pista debajo en texto
   pequeño.
2. La vista previa: `<section aria-label="Así lo leerá la persona">` con el
   título visible y, dentro, **el globo** del mensaje:
   `<div data-vista-previa className="… whitespace-pre-wrap">`. El globo
   contiene solo el texto del mensaje: los `valor` en negrita y los `falta`
   como una marca con borde punteado (`data-falta="<n>"`) y la etiqueta
   dentro. Quien quiera leer «lo que va a salir» lee `[data-vista-previa]`,
   no la sección (que incluye el título).
3. La nota: «Se muestra el texto del mensaje. Si la plantilla tiene
   encabezado, pie o botones en Meta, también le llegan.»

El botón de enviar es de quien lo usa. Con `faltantes(...).length > 0` va
deshabilitado y su texto es `Falta: ${etiquetas.join(", ")}`.

### 4.3 Quién lo usa

**Contactos** — `src/components/contacts/start-conversation.tsx`. Deja su
`countVariables` local y sus campos «Valor de la variable N»; recibe además
`nombreContacto` (de `contacts-client.tsx`: `nombreContacto={escribiendo.name}`;
ahí el contacto abierto se llama `escribiendo`). El cuerpo del formulario
queda en este orden, que la Entrega 2 respeta:

1. la frase de arriba;
2. el `select` «Plantilla para iniciar»;
3. `PlantillaCampos`;
4. *(hueco para la Entrega 2: «Quién atiende la respuesta»)*;
5. el error, si lo hay, y el botón «Iniciar conversación» (o «Falta: …»).

En la Entrega 1 el `POST` sigue enviando `{ templateId, variables }` y
`onStarted(conversationId)` no cambia: la app va a la Bandeja como hoy.

Textos que cambian en la Entrega 1 (P9), porque el formulario también sirve
para personas con una conversación vieja:

| Estado | Hoy | Entrega 1 |
|---|---|---|
| Frase de arriba | «Nunca te ha escrito: para iniciar hay que usar una plantilla aprobada.» | «No te ha escrito en las últimas 24 h: para escribirle hay que usar una plantilla aprobada.» |
| Sin plantillas aprobadas | «Esta persona nunca te ha escrito, así que WhatsApp solo permite contactarla con una **plantilla aprobada**, y todavía no tienes ninguna.» | «WhatsApp solo permite escribirle con una **plantilla aprobada**, y todavía no tienes ninguna.» (el botón «Ir a plantillas» no cambia) |
| La persona escribió hace menos de 24 h | Se descubre al enviar: el `409 window_open` muestra su mensaje | Igual (la Entrega 2 lo muestra al abrir, § 6.3) |

**Bandeja** — `src/components/inbox/template-sender.tsx`. Recibe
`nombreContacto` de `composer.tsx` (`conversation.contact.name`), sustituye
sus campos «Valor de {{N}}» por `PlantillaCampos` y aplica la misma regla al
botón «Enviar plantilla». La ruta que llama y lo que envía no cambian (D7).

## 5. M · El acento en Apariencia — Entrega 1

- `PUT /api/settings/branding`: `putSchema` pasa a
  `z.object({ name, accent, currency }).partial().refine(al menos uno)`, y lo
  que se guarda es `{ ...actual, ...body.data, favicon: actual.favicon }`.
  El `403` va antes, como hoy.
- `src/components/settings/acento-card.tsx` (`AcentoCard`): recibe
  `inicial: string` (el hex guardado). Lleva de `branding-client.tsx` los
  colores (`ACCENT_PRESETS`), «Personalizado» (`input type="color"`), y una
  copia del ayudante `accentVars`. Muestra, dentro de
  `<section aria-label="Muestra del color">` (una `section` con nombre es una
  región; un `div` con `aria-label` no lo es) y con las variables del acento
  elegido: un botón «Botón de ejemplo», un enlace «Enlace de ejemplo» y una
  fila de menú seleccionada (`navItemClass(true)`). No cambia el resto de la
  página hasta guardar. «Guardar color» → `PUT /api/settings/branding { accent }`
  → «Color guardado ✓» y `router.refresh()`.
- `src/app/(app)/settings/appearance/page.tsx` pasa dos props más a
  `AparienciaClient`. `session` puede ser `null` en esa página, así que:
  `puedeMarca={session?.politica["marca.editar"] === "organizacion"}` y
  `acento={(await getBranding(session?.organizationId)).accent}`.
- `apariencia-client.tsx`: con `puedeMarca`, dibuja `AcentoCard` debajo de la
  tarjeta «Tema». La descripción de «Tema» termina en «El color de acento,
  abajo, se mantiene en todos los temas.» para el propietario y en «El color
  de acento es el mismo para todo el equipo: lo elige el propietario.» para
  los demás (sustituye a «El acento de tu marca se queda en todos.», que hoy
  está partida en dos líneas del archivo).
- `branding-client.tsx`:
  - sale el bloque «Color de acento» (los colores y «Personalizado»);
  - el `PUT` envía `{ name, currency }`;
  - de la vista previa sale la mitad derecha («Botón de ejemplo»); **se
    queda** la mitad del logo (`BrandLogo`, el nombre y la fila «Bandeja»),
    que sigue usando `accentVars` y el color. El estado `accent` **se
    queda**: se sigue llenando con el `GET` que el componente hace al
    montarse; lo que desaparece es lo que lo cambiaba (`setAccent` desde los
    colores). «Marca guardada ✓» sigue usando el color para su texto;
  - la descripción de la tarjeta pasa de «…ponle el nombre de tu negocio y
    tu color. Se reflejan…» a «Este CRM es tuyo: ponle el nombre de tu
    negocio. Se refleja en toda la interfaz y en la pantalla de inicio de
    sesión.»;
  - entra la línea «El color de acento ahora se cambia en Apariencia.» con
    un `Link` a `/settings/appearance`.
- `src/lib/temas.ts` y `src/lib/branding.ts` no se tocan.
  `accentCssVariables` ya emite una variante del acento para los temas
  oscuros: por eso `--accent` cambia entre un tema claro y uno oscuro aunque
  el color guardado sea el mismo (M5 compara dos temas claros).

## 6. A · Quién atiende — Entrega 2

### 6.1 La decisión, pura (`src/lib/iniciar-conversacion.ts`)

```ts
export type SituacionDeInicio = "nueva" | "con_agente" | "en_pausa" | "propia" | "en_cola" | "de_otra_persona";
export const SITUACIONES_DE_INICIO: readonly SituacionDeInicio[]; // para el esquema de la ruta
export type MotivoDeInicio = "ventana_abierta" | "la_lleva_otra_persona" | "sin_permiso" | "sin_agente" | "agente_apagado" | "contacto_en_pausa" | "espera_a_una_persona";
export type EntradaDeInicio = {
  ventanaAbierta: boolean;
  conversacion: null | { aiEnabled: boolean; handoffAt: Date | null; trabajo: null | { estado: "cola" | "atencion" | "espera" | "finalizado"; memberId: string | null } };
  actorMemberId: string;
  puedeAsignar: boolean;
  agente: { despacho: boolean; encendido: boolean; contactoEnPausa: boolean };
};
export type OpcionDeInicio = { disponible: boolean; motivo: MotivoDeInicio | null };
export type DecisionDeInicio = {
  ventanaAbierta: boolean;
  situacion: SituacionDeInicio;
  opciones: { agente: OpcionDeInicio; yo: OpcionDeInicio };
  predeterminada: "agente" | "yo" | null;
};
export function decidirInicio(entrada: EntradaDeInicio): DecisionDeInicio;
export const TEXTO_DE_MOTIVO: Record<MotivoDeInicio, string>;
```

Las tablas de `situacion` y `motivo` son las del
[contrato § 2.1](contracts/ajustes-piloto.md#2-escribir-primero--entrega-2),
en ese orden. Vive en `src/lib/` porque el formulario importa
`TEXTO_DE_MOTIVO` y los tipos.

### 6.2 El ejecutor (`src/server/inbox/iniciar-conversacion.ts`)

```ts
/** Interna: lo que necesita el ejecutor además de la decisión. */
type Situacion = {
  decision: DecisionDeInicio;
  conversacion: { id: string; version: number } | null; // version: la del trabajo, 0 si no hay
};
async function leerSituacion(actor: SessionContext, contactId: string): Promise<Situacion | "not_found" | "no_identity">;

/** Lo que expone el `GET`: solo la decisión. */
export async function leerInicio(actor: SessionContext, contactId: string): Promise<DecisionDeInicio | "not_found" | "no_identity">;

export async function iniciarConversacion(actor: SessionContext, entrada: {
  contactId: string; templateId: string; variables?: string[];
  atiende: "agente" | "yo"; situacion?: SituacionDeInicio; tramoId?: string;
}): Promise<
  | { ok: true; messageId: string; conversationId: string; atiende: "agente" | "yo"; aviso?: "no_se_devolvio" }
  | { ok: false; estado: 403 | 404 | 409 | 422; code: string; message: string }
>;
```

Qué lee `leerSituacion` (todo con `scoped()`):

- el contacto, con
  `getContactById(org, id, contactoVisible(actor, id))` (`@/server/contacts`
  y `@/server/inbox/acceso-tramos`) — la misma llamada de la ruta de hoy;
  sin contacto → `"not_found"`; sin `phone` ni `waIdentity` →
  `"no_identity"`;
- su conversación real (`isTest = false`): `id`, `lastInboundAt`,
  `aiEnabled`, `handoffAt`; la ventana, con `isWindowOpen` como hace hoy la
  ruta;
- el trabajo de esa conversación, con
  `leerTrabajo(organizationId, conversationId, db?)`
  (`src/server/trabajo/estado.ts`; el tercer argumento acepta una
  transacción);
- `despachoActivo()` (`src/server/brains/config.ts`),
  `schema.agentProfile.enabled` (una lectura con `scoped()`, como la de
  `src/server/inbox/ingest.ts`) y `contact.aiPaused`;
- `puedeAsignar = Boolean(actor.politica["trabajo.asignar"])`.

Qué hace `iniciarConversacion`, paso a paso:

1. `leerSituacion`. Si `entrada.situacion` viene y no es
   `decision.situacion` → `409 atencion_cambio` (K13). Si la opción pedida no
   está disponible → el error del
   [contrato § 2.2](contracts/ajustes-piloto.md#2-escribir-primero--entrega-2)
   (`403 forbidden`, `409 window_open`, `409 agente_no_disponible`).
2. Según `atiende` y `situacion`:

   | Caso | Pasos |
   |---|---|
   | `yo` + `nueva` | Lo de hoy, con las mismas llamadas y en el mismo orden: `getOrCreateConversation`, `operarTrabajo(actor, id, { accion: "asumir", version: 0 })` (si no es `ok` → `409 estado_incompatible`, «No se pudo asumir la conversación»), `escribirEnHilo({ …, actor }, () => sendTemplate(…))` |
   | `yo` + `con_agente` / `en_pausa` / `en_cola` | `operarTrabajo(actor, id, { accion: "asumir", version })`; si responde `forbidden` → `403 forbidden`; cualquier otro resultado que no sea `ok` → `409 atencion_cambio`. Después `escribirEnHilo` con `actor` |
   | `yo` + `propia` | `escribirEnHilo` con `actor` |
   | `agente` + `nueva` | `getOrCreateConversation`; `escribirEnHilo` **sin** `actor` y, dentro, los pasos del punto 3 |
   | `agente` + `con_agente` | `escribirEnHilo` sin `actor` y, dentro, los pasos del punto 3 |
   | `agente` + `en_pausa` | Igual y, **después** de que `sendTemplate` devuelva, con `escrituraActual()!.tx`: `update conversation set aiEnabled = true, handoffAt = null, handoffReason = null, updatedAt = now` (los tres campos que pone `devolver_ia` en `operar.ts`) |
   | `agente` + `propia` | `escribirEnHilo` con `actor` (es el responsable) y `sendTemplate`; después, **fuera**, `operarTrabajo(actor, id, { accion: "devolver_ia", version })`, releyendo la versión con `leerTrabajo` y repitiendo hasta 3 veces si da `version_obsoleta`. Si no queda `ok`: se devuelve `atiende: "yo"` y `aviso: "no_se_devolvio"`; también si la base falla en ese paso: la plantilla ya salió, y un error haría que se enviara otra vez |

   Con `yo`, tomar la conversación va **antes** de enviar: `escribirEnHilo`
   con `actor` exige que el actor ya sea el responsable. Si después el envío
   falla, la conversación queda tomada (A15). No hay vuelta atrás: es lo que
   pasa hoy con una conversación nueva.

3. **Dentro de `escribirEnHilo` sin `actor`** (los tres casos de `agente`
   que no son `propia`), en este orden:
   1. **El tramo.** `escribirEnHilo` sin `actor` no comprueba que quien envía
      vea el tramo vigente (con `actor` sí lo hace). Se repite aquí la misma
      comprobación: si `escrituraActual()!.tramo` existe y
      `actor.politica["tramo.leer"] !== "organizacion"`, se busca el tramo
      con `tramoVisible(actor, tramo.id, true)` usando la transacción; si no
      es visible → `404 not_found`, «Conversación no encontrada».
   2. **La situación.** Se vuelve a leer la conversación y el trabajo
      (`leerTrabajo(org, id, tx)`), se pasa por `decidirInicio` y, si ya no
      es la que se calculó fuera → `409 atencion_cambio`. En el caso `nueva`
      la conversación se acaba de crear, así que dentro del candado lo
      esperado es `con_agente`. Con la misma lectura se mira si «Agente»
      sigue disponible: si la persona escribió entretanto → `409
      window_open`; si apagaron el agente → `409 agente_no_disponible`.
   3. `sendTemplate({ …, authorUserId: actor.userId })`.
   4. Solo en `en_pausa`: el `update` de la tabla de arriba.
   5. `publicarEnHilo(organizationId, { type: "conversation.updated", data: { conversation: { id } } })`
      (`src/server/inbox/escritura-hilo.ts`): el evento sale **después** de
      confirmar la transacción, y es el mismo que publica `operarTrabajo`.
      Sin él, una Bandeja abierta no se enteraría de que el agente volvió a
      estar encendido.
4. `sendTemplate` gana `authorUserId?: string`: el mensaje guarda
   `input.authorUserId ?? escrituraActual()?.actor?.userId`.
5. Los errores de `sendTemplate` (`TemplateError`, `SendError`) y de
   `escribirEnHilo` (`EscrituraHiloError`) **se propagan**: la ruta los
   traduce con el mismo bloque `catch` de hoy (`errorEscrituraHilo`,
   `templateErrorStatus`, `SendError` → `409`). Los errores propios del
   ejecutor (los puntos 1, 3.1 y 3.2) no son excepciones: vuelven como
   `{ ok: false, … }`; dentro del candado se lanza una clase propia que la
   función atrapa fuera.

La ruta queda así (la forma de `withAuth` y de `params` es la que ya usa ese
archivo: `withAuth(async (session, req: Request, ctx: Params) => { const { id } = await ctx.params; … })`):

- `GET`: `const cerrada = noParaProfesional(session); if (cerrada) return cerrada;`
  → `leerInicio` → `404 not_found` / `422 no_identity` / `200` con la decisión.
- `POST`: `parseBody` con `atiende: z.enum(["agente", "yo"]).optional()`
  (sin él vale `"yo"`; `.default("yo")` no cabe en el tipo de `parseBody`)
  y `situacion: z.enum(SITUACIONES_DE_INICIO).optional()` →
  `iniciarConversacion` → la respuesta del contrato. **Sin**
  `noParaProfesional`: la cuenta de un doctor sigue recibiendo el `404` de
  hoy (no ve ningún contacto). Ese `404` va **antes** que el `422` de un
  cuerpo que no vale, como hoy: `e2e-profesionales-cuenta.mjs` llama al
  `POST` con `{}` y solo acepta `403` o `404`. Por eso, si `parseBody`
  falla, la ruta pregunta primero a `leerInicio` si el contacto se ve.

### 6.3 El formulario

`start-conversation.tsx` ya quedó ordenado en la Entrega 1 (§ 4.3). La
Entrega 2 añade, sin reescribir lo demás:

- Al montarse pide `GET /api/contacts/{id}/start-conversation` junto con
  `/api/templates`. Mientras falte cualquiera de los dos: «Cargando…».
- Qué se dibuja, por orden de prioridad:

  | Estado | Qué muestra |
  |---|---|
  | `ventanaAbierta` | Solo el texto de `ventana_abierta` y el enlace «Ver conversación» (`/inbox?contact=<id>`). Ni plantillas ni botón |
  | Las dos opciones no disponibles por el mismo motivo (`sin_permiso`, `la_lleva_otra_persona`) | Solo ese texto |
  | No hay plantillas aprobadas | El estado «sin plantillas» de § 4.3, con «Ir a plantillas» |
  | Lo demás | El formulario: frase de arriba, plantilla, `PlantillaCampos`, **el bloque nuevo**, botón |
  | El `GET` falla (red, `5xx`) | «No se pudo cargar. Vuelve a abrir el formulario.» |

- La frase de arriba es la de la Entrega 1 en todas las situaciones (vale
  para `nueva`, `con_agente`, `en_pausa`, `propia` y `en_cola`: en ninguna
  la persona ha escrito en las últimas 24 h).
- El bloque nuevo, en el hueco 4 de § 4.3: `<fieldset>` con `<legend>`
  «Quién atiende la respuesta» y dos `<input type="radio" name="atiende">`:
  «Agente» y «Yo». La elegida al abrir es `predeterminada`. Una opción no
  disponible va `disabled` y con su texto de motivo debajo
  (`TEXTO_DE_MOTIVO`).
- Al enviar manda `atiende` y `situacion` (la que devolvió el `GET`). Si el
  envío falla, **por lo que sea**, muestra el mensaje del servidor y vuelve
  a pedir el `GET`: un rechazo de Meta deja creada la conversación (de
  `nueva` pasa a `con_agente`, o a `propia` con «Yo»), y reintentar con la
  situación vieja daría `409 atencion_cambio` sin que nadie la hubiera
  tocado. Se conserva la opción elegida si sigue disponible; si ese segundo
  `GET` falla, el formulario se queda con lo escrito.
- `onStarted(conversationId, atiende, aviso)` (los dos argumentos nuevos son
  opcionales; `contacts-client.tsx` decide):
  - `atiende === "yo"` y sin aviso → `router.push('/inbox?contact=<id>')`,
    como hoy;
  - `atiende === "agente"` → se queda en Contactos; el diálogo muestra
    «Enviado. El agente contestará cuando la persona responda.» y el enlace
    «Ver conversación» (`/inbox?contact=<id>`);
  - `aviso === "no_se_devolvio"` → «Enviado, pero la conversación sigue
    contigo: devuélvela al agente desde la Bandeja.» y el mismo enlace.

## 7. X · Lo que ve el cerebro — Entrega 2

La regla es la del
[contrato § 3](contracts/ajustes-piloto.md#3-contexto-del-cerebro--entrega-2):
**como mucho 3; nunca de hace más de 30 días; solo las posteriores al último
mensaje del agente; la más vieja primero.**

Dos archivos: la regla, pura, y la lectura.

`src/lib/plantillas-enviadas.ts`:

```ts
export type MensajeSaliente = { createdAt: Date; text: string | null; origin: string; status: string };
export const MAX_PLANTILLAS_EN_CONTEXTO = 3;
export const DIAS_DE_PLANTILLAS = 30;
export const MAX_TEXTO_DE_PLANTILLA = 1024;
/** Qué plantillas ve el cerebro: contrato § 3. */
export function resumirPlantillas(mensajes: MensajeSaliente[], ultimoDelAgente: Date | null, ahora: Date): { at: string; texto: string }[];
```

Se queda con los mensajes que cumplen **todo**: `origin = "template"`,
`status ≠ "failed"`, `text` no vacío, `createdAt > ahora − 30 días`, y
`createdAt > ultimoDelAgente` cuando no es `null`. De esos toma los 3 más
recientes y los devuelve del más viejo al más nuevo, con `texto` cortado a
1024.

`src/server/inbox/plantillas-enviadas.ts`:

```ts
export async function plantillasEnviadas(organizationId: string, conversationId: string, ahora?: Date): Promise<{ at: string; texto: string }[]>;
```

Dos lecturas con `scoped()` sobre `schema.message`: la fecha del último
mensaje con `origin = "ai"` de la conversación; y hasta 20 mensajes
`direction = "out"`, `origin = "template"` de los últimos 30 días, los más
recientes primero. El resultado pasa por `resumirPlantillas`.

`src/app/api/bot/context/route.ts` la llama **después** de sus lecturas de
hoy y añade el campo solo si la lista no está vacía:

```ts
...(plantillas.length ? { plantillasEnviadas: plantillas } : {}),
```

Solo **una** prueba que ya existe carga esa ruta:
`tests/unit/bot-context-recordatorios.test.ts`, que simula la base **en
cola** (`dbState.queue.shift()`); una lectura nueva le desordenaría la cola.
Por eso la función vive en su módulo y esa prueba la simula con
`vi.mock("@/server/inbox/plantillas-enviadas", () => ({ plantillasEnviadas: async () => [] }))`.
(`profesionales-contexto.test.ts` solo lee el texto fuente de la ruta;
`bot-context-bsuid` y `agenda-context` no la cargan: no se tocan.)

`docs/openapi.json`: el esquema `conversation` de `/api/bot/context` gana
`plantillasEnviadas` (array de `{ at: string (date-time), texto: string }`),
no requerido, con la regla del contrato § 3 en su descripción.

## 8. Permisos y R3

| Qué | Entrega | Quién, hoy | Con la 081 |
|---|---|---|---|
| Editar el horario de un doctor | 1 | `puedeEditarHorario`: quien configura (`directo`) o el propio doctor (`propio`) | Igual: la hoja usa las mismas rutas |
| Abrir «Disponibilidad» | 1 | Quien configura el catálogo o la cuenta del doctor | Igual |
| Cambiar el acento | 1 | `marca.editar` (propietario) | Igual |
| Escribir primero | 2 | `trabajo.asignar` (propietario y supervisor), o llevar la conversación | Igual, más K4 (tomar una que nadie lleva exige `trabajo.asignar`). Recepción sigue sin poder (D6) |
| `GET start-conversation` | 2 | — | Equipo; exactamente `403` para la cuenta del doctor |
| `POST start-conversation`, cuenta del doctor | 2 | `404` (no ve contactos) | Igual |

R3: la tabla de [spec § Reglas](spec.md#reglas). Ni `PlantillaCampos`, ni
`start-conversation.tsx`, ni `template-sender.tsx`, ni `AcentoCard` importan
nada de `src/components/agenda/` ni piden `/api/agenda/*`. La Q final de
cada entrega lo comprueba con `grep` y con el guion `MODO=interruptor`.

## 9. Guiones existentes que cambian

Solo estos. Las etiquetas nuevas están en
[e2e.md § 4.3](e2e.md#43-guiones-existentes-entrega-1).

| Entrega | Guion | Qué cambia | Por qué |
|---|---|---|---|
| 1 | `scripts/e2e-profesionales-pantallas.mjs` | El ayudante `abrirEditor` espera el diálogo «Horario de la semana» **y** su botón «Guardar», en vez del encabezado «No atiende»; `nuevaAusencia` entra por `?accion=no-atiende`; se reescriben las dos filas «D3 …» de crear y quitar ausencias contra el panel; «D1 el editor cabe en 390 px» mide la hoja; «P3 Mi disponibilidad es el editor de su horario» comprueba la hoja | El editor ya no es una página ni lista ausencias |
| 1 | `scripts/e2e-disponibilidad-pantallas.mjs` | «L5 cada semana es de solo lectura y enlaza al editor», «L5 la cuenta del doctor edita su semana en su propia ruta» y «U4 el editor semanal enlaza a la vista en No atiende» | El enlace es un botón que abre la hoja; no hay «Agregar ausencia» en el editor |
| 2 | `scripts/lib/profesionales-rutas.mjs` | Una fila en `RUTAS_ROL_PROFESIONAL` (las llaves de ese mapa no llevan método): `"/api/contacts/[id]/start-conversation": "403"`, junto a `"/api/contacts/[id]"` | Ruta `GET` nueva. La fila del `POST`, en `MUTACIONES_ROL_PROFESIONAL`, no se toca |

**No cambian** y deben seguir en verde: `e2e-disponibilidad-pantallas.mjs`
X1 y X2 y `e2e-tipos-de-cita-pantallas.mjs` ES6 (entran por la dirección
vieja; la redirección abre la hoja y los controles se llaman igual), los dos
`…-sin-bandera.mjs`, `e2e-alta-manual.mjs`, `e2e-cuenta-de-mensajes.mjs`,
`e2e-agendar-semana.mjs`, `e2e-apariencia.mjs`, `e2e-favicon.mjs`,
`e2e-pwa.mjs`, `e2e-monto-pipeline.mjs` y `screenshots.mjs` (envían el cuerpo
completo de la marca, que sigue valiendo). `scripts/e2e-panel-contacto.mjs`
nombra «Valor de Alergia»: es la ficha del contacto, no una plantilla; no
tiene que ver.

## 10. Riesgos

| Riesgo | Qué lo contiene |
|---|---|
| La hoja amplia tapa el calendario entre 800 y 1279 px | Es `aria-modal="false"` y se cierra con Esc o «Cerrar»; H1 solo promete el calendario al lado desde 1280 px |
| Un guion viejo depende del encabezado «No atiende» del editor | § 9 los lista; la Q de la fase 1 corre los dos guiones de pantallas enteros |
| Enviar sin `actor` salta comprobaciones de `escribirEnHilo` | § 6.2, punto 3: el tramo y la situación se comprueban dentro del candado; pruebas `081 A9 si la situación cambió dentro del candado no se envía` y `081 A2 sin responsable se comprueba que quien envía ve el tramo` |
| Con «Yo», un rechazo de Meta deja la conversación tomada | Es el comportamiento de hoy para una conversación nueva; escrito como A15, con prueba unitaria |
| «Agente» por defecto con un cerebro que no lee el campo | D5: la Entrega 2 no se despliega sin la versión de Nea (O04 de [tasks.md](tasks.md)) |
| El saludo se reconoce mal y pone un nombre donde no va | Solo se rellena el primer hueco tras un saludo; el campo se ve y se edita antes de enviar; la vista previa lo muestra |
| El `PUT` parcial de la marca borra un campo | Se mezcla con lo guardado; prueba «solo el color conserva nombre y moneda» |
| La Entrega 2 reescribe el formulario de la Entrega 1 | § 4.3 fija el orden y deja el hueco; la Q07 vuelve a correr la sección `plantilla` de la Entrega 1 |

## 11. Lo que no se verificó

- **Cómo se reparte el calendario de tres meses** cuando la hoja amplia va
  fija a su lado (§ 3.1): los anchos del menú, del marco y del panel sí se
  leyeron; el resultado se mide en el guion, no a ojo.
- **Si la misma pulsación de Esc cierra el diálogo que acaba de abrir**
  (§ 3.3): se pide `preventDefault()` por precaución; lo decide la fila
  `H5 Esc con cambios pregunta y no cierra la hoja`.
- **Cada cuánto la sede de un contacto y la de su tramo vigente son
  distintas**: no se midió. Con la comprobación de § 6.2 (punto 3.1) deja de
  importar.
- **Qué hace la versión de Nea desplegada (`2.1.0-fork.5`)** con un campo
  que no conoce: el clon local es más viejo y no se actualiza desde este
  proyecto. Por eso X va en la Entrega 2 y sale con la versión nueva de Nea.
- **El comportamiento del modelo** con el campo nuevo: no se puede probar
  desde el CRM.

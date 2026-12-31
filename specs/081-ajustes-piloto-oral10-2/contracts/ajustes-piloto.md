# Contrato 081 — Ajustes del piloto, segunda ronda

[Spec](../spec.md) · [Plan](../plan.md) · [Tareas](../tasks.md) · [Guiones E2E](../e2e.md)

Cuatro rutas cambian. Todo lo que se añade es **aditivo**: quien hoy llama a
estas rutas sigue recibiendo lo mismo si no usa lo nuevo.

| Sección | Entrega |
|---|---|
| § 1 Disponibilidad | 1 |
| § 2 Escribir primero | 2 |
| § 3 Contexto del cerebro | 2 |
| § 4 Marca | 1 |

Los errores tienen la forma de siempre:
`{ "error": { "code": "<código>", "message": "<texto>" } }`.

## 1. Disponibilidad — Entrega 1

`GET /api/agenda/disponibilidad?profesionalId=…&from=…&to=…` (contrato de la
078, § 2.2). Dos cambios en la respuesta `200`:

| Campo | Antes | Ahora |
|---|---|---|
| `profesional` | `{ id, nombre }` | `{ id, nombre, activo }` — `activo: boolean` |
| `editarSemanal` | `/settings/profesionales/{id}` para quien configura; `/bookings/disponibilidad/semana` para la cuenta del doctor | Siempre `/bookings/disponibilidad?profesional={id}&accion=semana` |

`editarSemanal` se conserva por compatibilidad; la pantalla ya no navega a
él (abre la hoja). Sirve como enlace directo a la hoja.

`GET /api/agenda/profesionales/{id}/franjas` devuelve también
`profesional.activo`, porque devuelve tal cual lo que lee
`buscarProfesional`. Nada más cambia en esa ruta ni en su `PUT`.

`GET /api/agenda/disponibilidad/profesionales` (la lista del panel) **no
cambia**: sigue devolviendo solo doctores activos.

### 1.1 Páginas

| Dirección | Antes | Ahora |
|---|---|---|
| `/bookings/disponibilidad` | Acepta `?profesional=` y `?accion=no-atiende` | Además `?accion=semana`: abre la hoja «Horario de la semana» del doctor elegido |
| `/settings/profesionales/{id}` | El editor para quien configura | Redirige a `/bookings/disponibilidad?profesional={id}&accion=semana`. Antes de redirigir conserva sus guardas, en este orden: sin bandera → 404; sin sesión → `/login`; sin permiso para configurar → `/settings`; doctor inexistente → 404 |
| `/bookings/disponibilidad/semana` | El editor para la cuenta del doctor | Redirige a `/bookings/disponibilidad?accion=semana`. Antes: sin bandera → 404; sin sesión → `/login`; quien no es cuenta de doctor → `/settings/profesionales` (como hoy) |

## 2. Escribir primero — Entrega 2

### 2.1 `GET /api/contacts/{id}/start-conversation` (nueva)

Dice qué puede hacer quien abre el formulario. No envía ni cambia nada.

**Quién.** Sesión del equipo. La cuenta de un doctor recibe exactamente
`403`: la primera línea del handler es `noParaProfesional(session)`. La ruta
va en `RUTAS_ROL_PROFESIONAL` de `scripts/lib/profesionales-rutas.mjs`, con
la llave **sin método**: `"/api/contacts/[id]/start-conversation": "403"`.
Un contacto que el actor no ve da `404`, igual que el `POST`.

**`200`**

```json
{
  "ventanaAbierta": false,
  "situacion": "nueva",
  "opciones": {
    "agente": { "disponible": true, "motivo": null },
    "yo": { "disponible": true, "motivo": null }
  },
  "predeterminada": "agente"
}
```

| Campo | Valores | Qué es |
|---|---|---|
| `ventanaAbierta` | `boolean` | La persona escribió hace menos de 24 h en su conversación real. Con `true`, las dos opciones vienen con `disponible: false` y motivo `ventana_abierta` |
| `situacion` | ver tabla siguiente | Cómo está hoy la conversación real (no de prueba) de la persona |
| `opciones.agente`, `opciones.yo` | `{ disponible, motivo }` | `motivo` es `null` cuando `disponible` es `true` |
| `predeterminada` | `"agente"`, `"yo"` o `null` | `"agente"` si está disponible; si no, `"yo"` si está disponible; si no, `null` |

**`situacion`** — se decide en este orden:

| Valor | Cuándo |
|---|---|
| `nueva` | La persona no tiene conversación real |
| `propia` | Tiene trabajo sin finalizar y lo lleva quien pregunta |
| `de_otra_persona` | Tiene trabajo sin finalizar y lo lleva otro miembro |
| `en_cola` | Tiene trabajo sin finalizar y nadie lo lleva (espera a una persona) |
| `con_agente` | Sin trabajo (o finalizado), con `aiEnabled` y sin `handoffAt` |
| `en_pausa` | Sin trabajo (o finalizado), con el agente apagado en ella |

**`motivo`** — el primero que aplique, en este orden:

| Opción | Motivo | Cuándo | Texto en pantalla |
|---|---|---|---|
| las dos | `ventana_abierta` | `ventanaAbierta` | «Esta persona te escribió hace menos de 24 h: puedes responderle directo desde la Bandeja, sin plantilla» |
| las dos | `la_lleva_otra_persona` | `situacion = de_otra_persona` | «La lleva otra persona del equipo.» |
| las dos | `sin_permiso` | `situacion ≠ propia` y quien pregunta no tiene `trabajo.asignar` en ningún ámbito | «Una persona que pueda asignar debe abrir la conversación» |
| `agente` | `sin_agente` | No hay cerebro configurado (`despachoActivo()` es `false`) | «No hay un agente conectado.» |
| `agente` | `agente_apagado` | El interruptor del Agente está apagado | «El agente está apagado.» |
| `agente` | `contacto_en_pausa` | `contact.aiPaused` | «El agente está en pausa para esta persona.» |
| `agente` | `espera_a_una_persona` | `situacion = en_cola` | «Esta conversación espera a una persona: tómala en la Bandeja.» |

Con `situacion = en_cola`, «Yo» está disponible (tomarla de la cola es lo que
ya se hace en la Bandeja).

### 2.2 `POST /api/contacts/{id}/start-conversation`

**Cuerpo**

```json
{ "templateId": "tpl_…", "variables": ["Ana", "lunes"], "atiende": "agente", "situacion": "nueva" }
```

| Campo | | |
|---|---|---|
| `templateId`, `variables` | como hoy | |
| `atiende` | opcional: `"agente"` o `"yo"` | **Si no viene, vale `"yo"`**: el comportamiento de hoy |
| `situacion` | opcional: uno de los seis valores de § 2.1 | La situación que vio el formulario. Si viene y ya no es la que el servidor calcula, no se envía: `409 atencion_cambio`. Si no viene, no se compara |

**Qué hace**, según `atiende` y la situación (la misma tabla de § 2.1,
recalculada dentro del `POST`; nunca se confía en lo que vio el formulario):

| `atiende` | Situación | Qué pasa |
|---|---|---|
| `yo` | `nueva` | Como hoy: crea la conversación, la toma (`asumir`) y envía |
| `yo` | `con_agente`, `en_pausa`, `en_cola` | La toma (`asumir`) y envía. **Nuevo**: hoy daba `403` |
| `yo` | `propia` | Envía. Como hoy |
| `agente` | `nueva` | Crea la conversación y envía **sin tomarla**. No se crea trabajo; `aiEnabled` queda como nace (`true`) |
| `agente` | `con_agente` | Envía. Nada más cambia |
| `agente` | `en_pausa` | Envía y enciende el agente en la conversación (`aiEnabled: true`, `handoffAt: null`, `handoffReason: null`) |
| `agente` | `propia` | Envía como responsable y después la devuelve al agente (`devolver_ia`) |
| cualquiera | opción no disponible | No envía. Error de la tabla de abajo |

**Si el envío falla** (Meta rechaza la plantilla, la plantilla no está
aprobada…):

- Con `agente`, y con `yo` sobre una conversación `propia`: la atención queda
  como estaba (el cambio de atención va **después** de enviar).
- Con `yo` sobre `nueva`, `con_agente`, `en_pausa` o `en_cola`: la
  conversación **queda tomada** por quien envió. El CRM tiene que tomarla
  antes de poder enviar, y esa toma no se deshace. Es lo que pasa hoy con
  una conversación nueva.

El mensaje guarda como autor (`authorUserId`) a quien envió, en todos los
casos. En los casos de `agente` sin responsable, el servidor comprueba dentro
del candado de la conversación que quien envía ve el tramo vigente (la misma
comprobación que hace hoy el envío con responsable).

**`200`**

```json
{ "messageId": "msg_…", "conversationId": "cv_…", "atiende": "agente" }
```

| Campo | | |
|---|---|---|
| `messageId`, `conversationId` | como hoy | |
| `atiende` | `"agente"` o `"yo"` | Quién quedó atendiendo **de verdad** |
| `aviso` | opcional: `"no_se_devolvio"` | Solo con `atiende` pedido `"agente"` sobre una conversación `propia`: la plantilla salió pero no se pudo devolver al agente. Viene con `atiende: "yo"` |

**Errores**

| Estado | `code` | Cuándo | `message` |
|---|---|---|---|
| 404 | `not_found` | Contacto que no existe o que el actor no ve (también la cuenta de un doctor, como hoy); o, con `agente`, el tramo vigente no es visible para quien envía | «Contacto no encontrado» / «Conversación no encontrada» |
| 422 | `no_identity` | La persona no tiene identidad de WhatsApp | como hoy |
| 422 | `invalid_body` | `atiende` o `situacion` con otro valor | como los demás errores de validación (`parseBody`). Los dos `404`/`422` de arriba van antes, como hoy |
| 409 | `window_open` | La ventana de 24 h está abierta | como hoy |
| 403 | `forbidden` | Motivo `sin_permiso` o `la_lleva_otra_persona`; o `asumir` respondió `forbidden` | «Una persona que pueda asignar debe abrir la conversación» / «La lleva otra persona del equipo.» |
| 409 | `agente_no_disponible` | `atiende: "agente"` y la opción no está disponible por `sin_agente`, `agente_apagado`, `contacto_en_pausa` o `espera_a_una_persona` | el texto del motivo (§ 2.1) |
| 409 | `atencion_cambio` | `situacion` no coincide con la recalculada; o la situación cambió entre el cálculo y el candado; o, sobre una conversación que ya existía, `asumir` no respondió `ok` ni `forbidden` | «Cambió la atención de esta conversación. Vuelve a abrir el formulario.» |
| 409 | `estado_incompatible` | `yo` + `nueva` y `asumir` no respondió `ok` | «No se pudo asumir la conversación» (como hoy) |

Los errores del envío de la plantilla **no cambian** y son los de hoy:
`TemplateError` → `409 not_connected`, `409 reconnect_required`,
`422 invalid` (por ejemplo «Solo se pueden enviar plantillas aprobadas»),
`404 not_found`, `422 meta_error`, `503 meta_unavailable`; `SendError` →
`409` con su código (por ejemplo `sandbox_violation`); y los de
`escribirEnHilo` (`409 tramo_cambiado`, `403 forbidden`…).

## 3. Contexto del cerebro — Entrega 2

`GET /api/bot/context` — un campo opcional más dentro de `conversation`:

```json
{
  "conversation": {
    "id": "cv_…",
    "aiEnabled": true,
    "handoffAt": null,
    "windowOpen": true,
    "windowRemainingMs": 86000000,
    "plantillasEnviadas": [
      { "at": "2027-01-04T15:02:11.000Z", "texto": "Hola Ana, te escribimos de la clínica para…" }
    ]
  }
}
```

**La regla, una sola** (la misma en la [spec](../spec.md), el
[plan](../plan.md) y [nea.md](../nea.md)): **como mucho 3; nunca de hace más
de 30 días; solo las posteriores al último mensaje del agente; la más vieja
primero.**

| Detalle | |
|---|---|
| Qué entra | Mensajes salientes de esa conversación con `origin = "template"` cuyo envío no falló (`status ≠ "failed"`) y con texto |
| Qué no entra | Recordatorios y avisos automáticos (`origin = "automatico"`), y cualquier otro mensaje |
| «Posteriores al último mensaje del agente» | Con fecha mayor que la del último mensaje con `origin = "ai"` de la conversación. Si el agente nunca ha escrito ahí, esta condición no descarta nada |
| «Nunca de hace más de 30 días» | Se aplica **siempre**, haya o no mensajes del agente |
| «Como mucho 3» | Las 3 más recientes de las que cumplen lo anterior |
| `texto` | El texto ya rellenado, como lo guardó el CRM, cortado a 1024 caracteres |
| `at` | ISO 8601, la hora de creación del mensaje |
| Ausencia | Si no hay ninguna, **el campo no viene** (no `[]`, no `null`) |

`docs/openapi.json` lo documenta en el esquema de `conversation` de esa ruta,
como opcional.

## 4. Marca — Entrega 1

`PUT /api/settings/branding`

| | Antes | Ahora |
|---|---|---|
| Cuerpo | `{ name, accent, currency }`, los tres obligatorios | Los tres **opcionales**; al menos uno. Lo que no viene se conserva |
| Vacío (`{}`) | `422` `invalid_body` (faltan campos) | `422` `invalid_body` |
| Permiso | Solo el propietario (`403` «Solo el propietario puede cambiar la marca») | Igual |
| Favicon | Se conserva | Igual |
| Respuesta | `{ "ok": true }` | Igual |

El `GET` no cambia. Validaciones de cada campo (largo del nombre, hex del
color, código de moneda): las de hoy.

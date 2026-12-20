# 073 — Plantillas al día: el texto que Meta aprobó llega al CRM

**Rama**: `073-plantillas-al-dia` (sale de `codex/coolify-deploy` y vuelve a ella)

**Creada**: 2026-12-11

**Estado**: hecha. Unida en `codex/coolify-deploy` y desplegada en Oral 10 el 2026-12-11.

**Input**: el caso real de Oral 10 (2026-12-08 a 2026-12-11).

- Los avisos de cita fallaban con `#132001`. Las plantillas vivían en una
  Cuenta de mensajes que Meta no usaba para enviar.
- El dueño creó las tres plantillas otra vez, a mano, en la cuenta correcta
  del Administrador de WhatsApp. Esta vez les dio otro formato: un salto de
  línea doble después de «Hola {{1}},».
- Desde entonces los avisos llegan con el texto nuevo, pero el CRM sigue
  mostrando el viejo: en Ajustes → Plantillas y en la vista previa de Ajustes →
  Agenda → «Recordatorios y avisos».
- «Sincronizar» no lo arregla, porque hoy solo copia de Meta el **estado** y
  la **categoría**.
- La única salida fue un `UPDATE` a mano en la base de producción.

**Carril**: ligero (Principio VI). No hay migración. El contrato publicado
(`docs/openapi.json`) no cambia. `POST /api/templates/sync` es una ruta
interna de la pantalla y su respuesta solo **gana** un campo.

## Qué pasa hoy

`syncTemplates` (`src/server/whatsapp/templates.ts`) hace dos cosas con cada
plantilla que Meta devuelve:

- **Si casa con una fila del CRM** (por `wa_template_id`, o por `name` +
  `language`), actualiza `status`, `category`, `rejection_reason` y
  `wa_template_id`. Con `wa_template_id` hay una trampa: solo lo llena si
  estaba vacío (`match.waTemplateId ?? remote.id`). **Nunca toca `body`.**
- **Si no casa con ninguna**, la importa como fila nueva, con cuerpo, si
  `importableTemplate` dice que Vocero sabe enviarla.

Además:

- solo escribe si cambió el estado o la categoría;
- devuelve un número: filas actualizadas más filas importadas.

## Por qué importa

1. **La vista previa miente.** Recordatorios y avisos muestra
   `template.body`. Quien revisa el aviso antes de encender los recordatorios
   ve un texto que el paciente no recibe.
2. **El número de variables puede cambiar en Meta.** `sendTemplate` cuenta
   las variables en el `body` del CRM y manda exactamente ese número de
   parámetros. Supongamos que alguien edita la plantilla en Meta y pasa de 3 a
   4 variables. Entonces:
   - el CRM sigue mandando 3 y Meta rechaza cada envío con `#132000`;
   - con el cuerpo al día, Recordatorios ya avisa solo: «Faltan variables por
     asignar» (`revisarPlantilla` en `src/lib/recordatorios.ts`) y no manda
     nada a medias.
3. **El `wa_template_id` queda viejo.** Si la plantilla se recrea en otra
   cuenta, como en Oral 10, la fila conserva el ID de la cuenta anterior. Una
   fila que casó por `name` + `language` tiene que tomar el ID que Meta da hoy.

## Decisiones

**D1 — Meta manda sobre el texto, igual que sobre el estado y la categoría.**

- Al sincronizar, una fila que casa con una plantilla de Meta toma su texto:
  el `text` del componente `BODY`.
- Hay dos excepciones, y en las dos el `body` del CRM se queda como está:
  - Meta no trae componente `BODY`, o lo trae sin texto;
  - el texto de Meta no pasa `validateBodyVariables` (`src/lib/templates.ts`).
    Un cuerpo que Vocero no sabría enviar no reemplaza a uno que sí.
- Se copia **con cualquier estado** (aprobada, pendiente o rechazada). Es lo
  que Meta tiene, y el estado ya viaja con él: una pendiente no se puede
  enviar (`sendTemplate` exige `approved`).
- Se copia **tal cual**, con sus saltos de línea y espacios. No se recorta.

**D2 — El `wa_template_id` sigue a Meta.**

Si la fila casó por `name` + `language` y Meta trae un `id` distinto del
guardado, la fila toma el de Meta. Si casó por `id`, ya es el mismo.

**D3 — Se escribe solo si algo cambió.**

La fila se actualiza si cambió cualquiera de estos campos:

- `status`
- `category`
- `body`
- `wa_template_id`

Sincronizar otra vez sin cambios en Meta no escribe nada y responde
`updated: 0`.

Además, **cada fila se escribe como mucho una vez por sincronización**. Si
dos plantillas de Meta casan con la misma fila, gana la primera y la segunda
se ignora. En Meta real no pasa: una cuenta no tiene dos plantillas con el
mismo `name` + `language`. Pasa en el wa-mock, que no separa cuentas. Sin
esta regla, con D2 la fila cambiaría de ID en cada sync y `updated` nunca
llegaría a 0.

El motivo de rechazo se conserva:

- si la fila queda `rejected` y Meta no manda `rejected_reason`, se queda el
  que ya tenía, que pudo llegar por el webhook;
- con cualquier otro estado, se borra.

Hoy se escribe `remote.rejected_reason ?? null` en cada actualización. Con
la 073 se escribe más seguido (cambios de solo texto o de solo ID), así que
sin esta regla se perdería.

**D4 — La respuesta dice qué textos cambiaron.**

`POST /api/templates/sync` responde `{ ok, updated, textos }`, donde `textos`
es la lista de plantillas cuyo cuerpo cambió:

```ts
textos: {
  name: string;
  language: string;
  variablesAntes: number;
  variablesAhora: number;
}[];
```

`updated` sigue contando lo mismo que hoy, más las filas que solo cambiaron
de texto o de ID. Así un cliente que solo lee `updated` sigue funcionando.

**D5 — La pantalla lo dice.**

En Ajustes → Plantillas, el botón hoy se llama «Actualizar estado» (su
`title`: «Consulta a Meta el estado de revisión») y muestra «N plantilla(s)
actualizada(s)». Como ahora también trae el texto, cambia:

- la etiqueta pasa a **«Actualizar desde Meta»**;
- el `title` pasa a «Trae de Meta el estado y el texto de cada plantilla».

Desde la 073, el mensaje también:

- nombra las plantillas que cambiaron de texto: «Texto nuevo de Meta:
  «cita_cancelada» (es)…»;
- si alguna cambió su número de variables, avisa en ámbar:
  ««cita_cancelada» (es) pasó de 3 a 4 variables: revisa Ajustes → Agenda →
  Recordatorios y avisos».

La sincronización silenciosa al abrir la pantalla no muestra mensajes, como
hoy. Sí recarga la lista cuando algo cambió, así que el texto nuevo aparece
solo.

**D6 — Nada más cambia.**

Siguen igual:

- la importación de plantillas nuevas (`importableTemplate`);
- la paginación;
- la cuenta que se lee (`cuentaDePlantillas`);
- los errores tipados (`TemplateError`);
- el evento `message_template_status_update` (`applyTemplateStatusEvent`).

La tarjeta de Recordatorios no se toca: su validación de variables ya
existe.

## Criterios de aceptación

- **AC1**: una fila con `body` «Hola {{1}}, tu cita…». Meta tiene la misma
  plantilla, mismo `name` + `language`, aprobada, con cuerpo «Hola {{1}},\n\nTu
  cita…». Al sincronizar:
  - la fila queda con el cuerpo de Meta, byte a byte;
  - `updated` cuenta 1;
  - `textos` trae `{ name, language, variablesAntes: 1, variablesAhora: 1 }`.
- **AC2**: mismo caso, pero Meta trae `{{1}}`…`{{4}}` y la fila tenía 3.
  - `textos` trae `variablesAntes: 3, variablesAhora: 4`;
  - Ajustes → Plantillas muestra el aviso ámbar de D5;
  - Recordatorios y avisos muestra «Faltan variables por asignar en la
    plantilla «…»» para el tipo que la usa.
- **AC3**: Meta trae un `BODY` con variables que no pasan
  `validateBodyVariables`, como `{{1}}` y `{{3}}` sin `{{2}}`, o no trae
  `BODY`. El `body` de la fila no cambia y no aparece en `textos`.
- **AC4**: la fila tenía `wa_template_id = "viejo"`; Meta trae la misma
  plantilla (`name` + `language`) con `id = "nuevo"`. La fila queda con
  `"nuevo"`, aunque el estado, la categoría y el texto sean iguales.
- **AC5**: sincronizar dos veces seguidas sin cambios en Meta. La segunda vez
  responde `updated: 0`, `textos: []` y no hace ningún `UPDATE`.
- **AC6**: no cambia lo que no tocamos:
  - las plantillas que Meta trae y el CRM no tenía se importan como hoy;
  - las pruebas de `tests/unit/cuenta-de-mensajes.test.ts` y
    `tests/unit/templates.test.ts` siguen en verde sin editarlas.
- **AC7** (de punta a punta, con el wa-mock):
  1. se crea una plantilla desde el CRM;
  2. se aprueba en el mock;
  3. se cambia su texto en el «panel de Meta» del mock;
  4. se pulsa «Actualizar desde Meta» en Ajustes → Plantillas.

  Resultado: la lista y la vista previa de Recordatorios muestran el texto
  nuevo.

## Fuera de alcance

- **El evento `message_template_components_update` de Meta**, que avisaría
  del cambio al instante. En modo agencia no llega a esta instancia, así que
  la vía universal sigue siendo el pull.
- **Editar el texto de una plantilla desde el CRM.** Meta lo permite con
  límites (una vez al día, diez al mes) y es otra feature.
- **Borrar del CRM las plantillas que ya no existen en Meta.** Hoy tampoco se
  hace.

## Éxito

- Tras editar una plantilla en el Administrador de WhatsApp, abrir Ajustes →
  Plantillas basta para que el CRM muestre el texto que reciben los
  pacientes. No hace falta tocar la base de datos.
- Si la edición cambió el número de variables, quien administra se entera
  antes del siguiente envío, no por un `#132000` en el log.

# Guion E2E — 073: Plantillas al día, el texto que Meta aprobó llega al CRM

> Automatizado en `scripts/e2e-plantillas-al-dia.mjs` (27 comprobaciones):
> `pnpm test:e2e:plantillas-al-dia` con la app viva, el wa-mock encendido y
> `AGENDA=on` (la vista previa de Recordatorios existe solo con la agenda).
> Reproduce el caso de Oral 10: una plantilla editada en el Administrador de
> WhatsApp seguía mostrándose con el texto viejo en el CRM.

El «panel de Meta» es el wa-mock: `POST /api/dev/wa-mock/template-status` con
`event`, `notify: false` y, para editar el texto, `body`. Sin `notify`, el
webhook no llega: es el modo agencia, donde el único camino es el pull de
`POST /api/templates/sync`.

## Preparación

1. Vaciar el wa-mock (`DELETE /api/dev/wa-mock/outbox`) y guardar la conexión
   de WhatsApp.
   ✅ La conexión se guarda.

## El texto sigue a Meta

2. Crear la plantilla «Hola {{1}}, tu cita quedó cancelada.», aprobarla en el
   mock y sincronizar.
   ✅ La fila queda aprobada. `textos` NO nombra la plantilla: cambió el
   estado, no el texto.
3. En el mock, cambiar el texto a «Hola {{1}},⏎⏎Tu cita quedó cancelada.» y
   sincronizar (AC1).
   ✅ `textos` trae la plantilla con 1 → 1 variables. `GET /api/templates` y
   `plantillas[].body` de `GET /api/calendar/recordatorios` (la vista previa)
   traen el cuerpo de Meta, byte a byte, con sus saltos de línea.
4. Sincronizar otra vez sin tocar el mock (AC5).
   ✅ `updated: 0` y `textos: []`.
5. Cambiar el texto a dos variables y sincronizar.
   ✅ `textos` dice 1 → 2; el CRM guarda el cuerpo de dos variables.

## Camino infeliz

6. En el mock, poner un texto con la numeración rota («Hola {{1}} y {{3}}») y
   sincronizar (AC3).
   ✅ La plantilla no sale en `textos` y el cuerpo del CRM no cambia. Un
   cuerpo que Vocero no sabría enviar no reemplaza a uno que sí.

## En la pantalla

7. Iniciar sesión en el navegador y abrir Ajustes → Plantillas. Dejar que
   termine la sincronización silenciosa del montaje.
   ✅ La lista muestra el cuerpo de dos variables. El botón se llama
   «Actualizar desde Meta» y su `title` es «Trae de Meta el estado y el texto
   de cada plantilla»; ya no hay «Actualizar estado».
8. En el mock, cambiar el texto a tres variables y pulsar «Actualizar desde
   Meta» (AC2).
   ✅ El mensaje dice «Texto nuevo de Meta: «…» (es)». Un aviso ámbar dice
   ««…» (es) pasó de 2 a 3 variables: revisa Ajustes → Agenda → Recordatorios
   y avisos». La lista muestra el cuerpo de tres variables, sin recargar.

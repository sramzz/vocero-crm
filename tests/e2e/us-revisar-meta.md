# Guion E2E — 074: revisar la conexión con Meta

> Automatizado en `scripts/e2e-revisar-meta.mjs` (34 comprobaciones):
> `pnpm test:e2e:revisar-meta` con la app viva y el wa-mock encendido. Hace
> falta Chromium (`PLAYWRIGHT_CHROMIUM_EXECUTABLE`). La ruta admite 6
> revisiones por minuto por organización y el guion hace 7: entre dos
> corridas, esperar 60 s.
> Spec y plan: `specs/074-revisar-meta/`.

Reproduce el caso de Oral 10 de antes del arreglo. El wa-mock se siembra con
`POST /api/dev/wa-mock/revisar`: la cuenta del WABA ID sin plantillas y
bloqueada por el método de pago (`141006`), una cuenta ajena («extra») con todas
las plantillas, el número `LIMITED` con el nombre `DECLINED`.

## La revisión

1. Abrir Ajustes → WhatsApp con la conexión guardada.
   ✅ La tarjeta «Revisar la conexión con Meta» está debajo de «Webhook de
   WhatsApp». Al abrir la pantalla **no** hay ninguna petición a
   `/api/settings/whatsapp/revisar`.
2. Escribir el ID de la cuenta extra en «Otra cuenta (opcional)» y pulsar
   «Revisar ahora».
   ✅ Cuatro bloques en una sola revisión:
   - «Mensajes que entran»: llegan a este CRM (verde);
   - «Envíos»: Meta bloquea los mensajes que inicia el negocio, con el error
     `141006` y su explicación en español junto al texto de Meta (rojo), y el
     `138024` solo en la línea de «Llamadas»;
   - «Plantillas»: a la cuenta del WABA ID le falta la plantilla del CRM, a la
     extra no (ámbar);
   - «Nombre para mostrar»: «Rechazado» y cómo resolverlo.
3. Pulsar «Copiar informe».
   ✅ El portapapeles trae el informe en texto plano, con «Otra cuenta», sin
   `http`, sin `/api/webhooks/` y sin el verify token.

## Nada cambia en Meta ni se filtra un secreto

4. Antes y después de la primera revisión, el estado del wa-mock es idéntico:
   suscripciones y overrides (`GET /api/dev/wa-mock/webhooks`) y plantillas de la
   cuenta extra.
5. La respuesta de la ruta no contiene `/api/webhooks/` ni el verify token.

## Los veredictos que cambian

6. El número manda a otro host (`https://otro.ejemplo/hook/SECRETO123`).
   ✅ `otro_destino` con solo el host `otro.ejemplo`; ni el secreto ni la ruta
   aparecen en la respuesta.
7. Sin override y sin apps suscritas en la cuenta del WABA ID.
   ✅ `sin_suscripcion`.

## Camino infeliz

8. Una cuenta responde 500.
   ✅ La ruta responde 200; las cuatro lecturas de esa cuenta traen su error y
   la salud del número se lee igual.
9. Meta se cuelga con el número.
   ✅ La ruta responde 200 en menos de 12 s; override, salud y nombre dicen
   «Meta no respondió.».
10. La 7.ª revisión en un minuto.
    ✅ 429 «Espera un minuto antes de volver a revisar».

Sin conexión guardada (409), con el token vencido (409 `reconnect_required`) y
sin permiso (403) se cubren en `tests/unit/revisar-meta-ruta.test.ts`.

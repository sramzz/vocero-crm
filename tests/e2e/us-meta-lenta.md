# Guion E2E — 072: la bandeja cuando Meta no contesta

> Automatizado en `scripts/e2e-meta-lenta.mjs` (15 comprobaciones). Con la app
> viva y el wa-mock encendido:
> `node --env-file=.env.e2e-072 scripts/e2e-meta-lenta.mjs`. Hace falta
> Chromium (`PLAYWRIGHT_CHROMIUM_EXECUTABLE`). Se puede repetir sobre la misma
> base: si una corrida anterior dejó el hilo de Lina tomado, el guion lo
> devuelve a la IA antes de empezar. Tarda cerca de dos minutos: cada envío
> colgado espera el límite de 15 s de Meta.
> Spec y plan: `specs/072-robustez-post-070/` (criterio M3).

## Qué prueba

Un Meta que no contesta no deja a la persona de la bandeja esperando sin
respuesta ni deja el hilo tomado. El wa-mock se siembra con
`POST /api/dev/wa-mock/revisar` y `{ "colgadas": ["PN-072-LENTA"] }`: ese
número tarda 20 s en contestar —más que el límite de 15 s del CRM—, y lo hace
también con los envíos y con «escribiendo…», no solo con las lecturas. Los
envíos quedan anotados en el outbox del mock antes de esperar: «salió, pero la
respuesta se perdió».

## Qué necesita

- App local con `WA_MOCK_ENABLED=true`, `META_GRAPH_BASE_URL` → wa-mock y
  `BOT_API_KEY`; base local migrada.
- Un propietario (`e2e@vocero.test`; el guion lo registra o inicia sesión) con
  WhatsApp conectado al número `PN-072-LENTA`.
- Lina Lenta (`573000720011`) escribe por el wa-mock: es el hilo de la prueba.

## «Escribiendo…» con Meta colgado (M3.4)

0. Antes, con Meta respondiendo, el bot pide `POST /api/bot/typing`.
   ✅ Responde 200 `{ ok: true }`. Sirve además para que `next dev` compile la
   ruta: el paso 1 mide la espera a Meta, no la compilación.
1. Con el número colgado, y antes de tomar el hilo, el bot pide
   `POST /api/bot/typing`.
   ✅ Responde 200 `{ ok: false, reason: "meta_error" }` en menos de 7 s (el
   límite de «escribiendo…» es de 5 s, porque es cortesía).

## Enviar desde la bandeja (M3.1, M3.2)

2. El propietario toma el hilo. Con Meta respondiendo, un envío sale en menos
   de 5 s (control).
3. Con Meta colgado, se mandan dos envíos a la vez.
   ✅ El primero que termina responde 503 `meta_unavailable` con el mensaje
   «Meta no respondió a tiempo. Pudo haber salido: revisa la conversación antes
   de reenviar.», en menos de 20 s.
   ✅ El hilo queda libre: el segundo también termina (503), en menos de 40 s.
   ✅ Los dos mensajes llegaron al outbox del mock: pudieron haber salido, y
   por eso el aviso pide revisar antes de reenviar.

## En la pantalla (M3.3)

4. Con Meta todavía colgado, en la bandeja se escribe una respuesta y se pulsa
   «Enviar».
   ✅ El compositor muestra el aviso en un `role="alert"`.

## Cuando Meta vuelve (M3.2)

5. Se quita el cuelgue y se envía otro mensaje.
   ✅ Sale en menos de 5 s (200) y queda una sola vez en el outbox.

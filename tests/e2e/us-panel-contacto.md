# Guion E2E — 072: la ficha atada al contacto

> Automatizado en `scripts/e2e-panel-contacto.mjs`. Con la app viva y el
> wa-mock encendido:
> `node --env-file=.env.e2e-072 scripts/e2e-panel-contacto.mjs`. Hace falta
> Chromium (`PLAYWRIGHT_CHROMIUM_EXECUTABLE`). Se puede repetir sobre la misma
> base: antes de empezar, el guion devuelve las fichas de Ana y de Beto a como
> se siembran. Tarda cerca de un minuto.
> Spec y plan: `specs/072-robustez-post-070/` (criterios P1 y P2).

## Qué prueba

Al pasar de un contacto a otro, la ficha de la pantalla (la del panel de la
bandeja y la del cajón del trato) es siempre la del contacto a la vista: no
enseña ni guarda la del anterior, y si no se pudo leer, lo dice. Las notas del
panel avisan cuando no se guardan.

Los dos contactos comparten la clave `alergia` en su ficha, así un borrador o
una lectura que se filtrara de uno al otro se vería.

## Qué necesita

- App local con `WA_MOCK_ENABLED=true`, `META_GRAPH_BASE_URL` → wa-mock; base
  local migrada.
- Un propietario (`e2e@vocero.test`; el guion lo registra o inicia sesión) con
  WhatsApp conectado al número `PN-072-PANEL`.
- Ana Panel (`573000720001`, ficha `alergia: penicilina`) y Beto Panel
  (`573000720002`, ficha `alergia: ninguna`, `presupuesto: 200`) escriben por
  el wa-mock. Cada uno nace con su trato.

## Cargando y borrador (P1.1, P1.2)

1. En la bandeja, con el panel de Ana a la vista, se empieza a editar su
   «Alergia» (`amoxicilina`, sin confirmar). Se pasa a Beto con su lectura
   retenida.
   ✅ P1.1 · La ficha dice «Cargando la ficha…», sin datos de Ana y sin botón
   «Agregar».
2. Se suelta la lectura de Beto.
   ✅ P1.2 · El borrador de Ana no pasa a Beto, no sale ningún `PATCH` de
   ficha y las fichas guardadas de los dos siguen como estaban.

## Lectura tardía (P1.3)

3. Con Beto a la vista, se pasa a Ana (lectura retenida) y se vuelve a Beto;
   luego se suelta la de Ana.
   ✅ P1.3 · La ficha de Beto sigue siendo la suya (`ninguna`), sin
   `penicilina`.

## Lectura que falla (P2.1, panel)

4. La lectura de Ana responde 500 y se pasa a su hilo.
   ✅ P2.1 · La ficha dice «No pudimos leer la ficha. Recarga la página para
   verla y editarla.», sin «Todavía vacía» y sin «Agregar».

## Notas que no se guardan (P2.2)

5. Se escribe una nota en el panel de Ana y el `PATCH` falla con 500.
   ✅ P2.2 · El motivo sale en un `role="alert"`.
6. Se quita el fallo y se guarda otra vez.
   ✅ P2.2 · La respuesta es 200, el aviso desaparece y la nota queda guardada.

## El cajón del trato (P1.4, P2.1)

7. En el tablero (`/pipeline`) se abre el trato de Ana; con la lectura de Beto
   retenida, se abre el de Beto con el teclado (el cajón abierto tapa el
   tablero).
   ✅ P1.4 · El cajón de Beto dice «Cargando la ficha…», sin `penicilina` y sin
   botón «Agregar».
8. La lectura de Ana responde 500 y se vuelve a abrir su trato.
   ✅ P2.1 · El cajón dice «No pudimos leer la ficha. Recarga la página para
   verla y editarla.»

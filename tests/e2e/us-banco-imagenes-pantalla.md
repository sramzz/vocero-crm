# Guion E2E — 076: el banco de imágenes en la pantalla Agente

> Automatizado en `scripts/e2e-banco-imagenes-pantalla.mjs` (40 comprobaciones:
> 5 de preparación y 35 de las cuatro secciones). Con la app viva y el wa-mock
> encendido:
> `node --env-file=.env.e2e-076 scripts/e2e-banco-imagenes-pantalla.mjs`. Hace
> falta Chromium (`PLAYWRIGHT_CHROMIUM_EXECUTABLE`). Se puede repetir sobre la
> misma base: cada corrida usa teléfonos nuevos, borra los álbumes al empezar
> y deja el wa-mock como estaba. El operador de la prueba
> (`operador076@vocero.test`) se crea la primera vez y se reutiliza.
> Spec y plan: `specs/076-banco-de-imagenes/` (criterios B, E4, E5.4, P7 y P8;
> plan § 12.3).

## Qué prueba

Lo que haría una persona con el navegador en `/agent` y en la bandeja. Cada
cosa se encuentra por su rol y su nombre accesible (plan § 8, «Anclas para el
guion de la pantalla»), no por su aspecto. Las confirmaciones son
`window.confirm`: el guion responde cada una y comprueba su texto.

## Qué necesita

- App local con `WA_MOCK_ENABLED=true`, `META_GRAPH_BASE_URL` → wa-mock,
  `BOT_API_KEY` y `MEDIA_DIR`; base local migrada.
- Un propietario (`e2e@vocero.test`; el guion lo registra o inicia sesión) con
  WhatsApp conectado al número `PN-076-BANCO` y el interruptor del Agente
  apagado.

## Secciones

1. **Álbumes** (B1.1, B1.2, B6.1, B6.3, P7.1, P7.2, P8.1, P8.2): la sección
   vacía, crear, nombre repetido, Esc y el foco, editar, pausar y reanudar, el
   operador sin pantalla ni rutas, y borrar un álbum con su confirmación.
2. **Subida** (B2.1, B2.2, B2.4, B2.5, B2.6, B3.1, P8.4, P8.5): sin la casilla
   no se sube ni arrastrando; con ella, varias a la vez (las rechazadas dicen
   por qué), arrastrar a la tarjeta, el tope de 30, la ayuda de formatos y las
   miniaturas desde el CRM.
3. **Pie, orden y borrar** (B4.1, B5.1, B6.2, E5.4, P8.6, P8.7): el pie se
   guarda al salir del campo o con Enter, el orden se conserva al recargar, la
   confirmación de borrar una imagen, la herramienta «Enviar imágenes» y el
   ancho a 390 px.
4. **El hilo** (E4.1, B6.2): la imagen que envió el agente se ve en la bandeja,
   con su pie y la marca de la IA, y sigue viéndose si se borra del banco.

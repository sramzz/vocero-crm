# Guion E2E — 076: el banco de imágenes, por API

> Automatizado en `scripts/e2e-banco-imagenes.mjs` (89 comprobaciones: 5 de
> preparación y 84 de las seis secciones). Con la app viva y el wa-mock
> encendido:
> `node --env-file=.env.e2e-076 scripts/e2e-banco-imagenes.mjs`. No necesita
> navegador. Se puede repetir sobre la misma base: cada corrida usa teléfonos
> nuevos, borra los álbumes al empezar y deja el wa-mock, la herramienta y la
> base como estaban.
> Spec y plan: `specs/076-banco-de-imagenes/` (criterios B, E, N y R; plan § 12.2).

## Qué prueba

El guion hace de propietario (con sesión) y de cerebro (con la llave de
`/api/bot/*`, sin sesión). Lo que sale a WhatsApp se lee en el outbox del
wa-mock; lo que queda en la bandeja, en `/api/conversations/{id}/messages`.

## Qué necesita

- App local con `WA_MOCK_ENABLED=true`, `META_GRAPH_BASE_URL` → wa-mock,
  `BOT_API_KEY` y `MEDIA_DIR`; base local migrada.
- Un propietario (`e2e@vocero.test`; el guion lo registra o inicia sesión) con
  WhatsApp conectado al número `PN-076-BANCO` y el interruptor del Agente
  apagado (así el CRM no despacha a ningún cerebro).

## Secciones

1. **El banco por API** (B1.1–B1.3, B2.3, B2.4, B2.6, B3.1, B3.2, B4.1, B5.1,
   B6.1–B6.3, R2.1, R3.1, R3.2, R6.1): crear, validar, repetir nombres, tope de
   20 álbumes y de 30 imágenes, formatos por sus bytes, tamaño, la casilla de
   permiso, dónde vive el archivo, el binario con sus cabeceras, pies, orden,
   pausar y borrar.
2. **El perfil y la herramienta** (E5.1–E5.3, N1.1, N1.2, R2.2): el bloque
   `imagenes` del perfil del cerebro solo está con la herramienta encendida y
   con álbumes activos que tengan imágenes; sin enlaces ni rutas.
3. **El envío** (E1.1, E1.2, E2.1–E2.3, E3.1, E3.2, E4.1, N2.1, N2.2, B4.2,
   B5.2, B6.1, R2.2): `POST /api/bot/images` sale en orden y con su pie, no
   repite, respeta el tope de 10 cada 24 h y devuelve los errores del contrato.
4. **Las guardas** (E4.2, E6.1–E6.4): hilo tomado (también con un álbum que no
   existe: la guarda va antes de buscarlo), conversación de prueba con la IA en
   pausa, ventana de 24 h cerrada, canal sin adjuntos y conversación de prueba.
5. **Cuando algo falla** (N2.3, N2.4): archivo perdido y Meta que no contesta.
6. **Otra organización** (R5.1): lo de otra organización no se ve ni se toca
   (su imagen tiene archivo en el disco: el 404 es por la organización).

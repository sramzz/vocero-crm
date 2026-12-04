# E2E — Editar en Agente → Knowledge base (069 · B01–B04)

Guion de comportamiento observable. Automatizado en
`scripts/e2e-kb-editar.mjs`: con la app viva y los mocks encendidos,
`pnpm test:e2e:kb-editar` lo conduce con Playwright y sale distinto de cero si
algo falla.

**Preparación**: app en `localhost` con `WA_MOCK_ENABLED=true`, la BD migrada y
`BOT_API_KEY`. El guion crea (o reutiliza) un propietario y un operador, vacía
el conocimiento de su organización y siembra la P/R «¿Abren?» → «A las 9»
seguida del bloque «Horario de prueba».

## B01 — El PATCH valida por tipo

1. Una P/R con `content`, con la pregunta vacía o con el cuerpo vacío: **422**.
2. Un bloque con `question` o con el texto vacío: **422**. Una entrada
   inexistente: **404**. Ningún rechazo escribe.
3. Cambiar solo la respuesta de una P/R conserva pregunta, id y tipo.

## B02 — Editar y cancelar

1. En Agente → Knowledge base, «Editar» aparece junto a la papelera de cada
   entrada. El editor de P/R precarga pregunta y respuesta.
2. Cambiar solo la pregunta y Guardar: tras recargar, la pregunta es la nueva,
   la respuesta la original, el id y el orden los mismos. La red muestra un
   único PATCH (ni DELETE ni POST).
3. Cancelar otra edición conserva el texto y no hace ninguna petición de
   escritura.

## B03 — Fallo recuperable

1. Con el PATCH abortado en el navegador, Guardar un bloque muestra el error
   dentro del editor y conserva el texto escrito; la fila no cambió.
2. Al volver la red, Guardar actualiza la misma fila (sin duplicados).

## B04 — El cerebro y los permisos

1. `GET /api/bot/profile` (con la llave del cerebro) trae en `kb` la pregunta
   nueva una sola vez y «A las 9» antes del bloque. El contador de caracteres
   de la pantalla sube tras recargar.
2. Un operador: su PATCH a `/api/kb/{id}` es **403**, su lectura es 403 y la
   pantalla Agente no le ofrece «Editar».

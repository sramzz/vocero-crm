# Guion E2E — Correcciones del piloto (077)

> Automatizado en `scripts/e2e-correcciones-piloto.mjs` (27 comprobaciones:
> API del cerebro, SQL y Playwright). Spec:
> 077, en `specs/`. La página «Sin conexión» que vuelve sola (X1) se prueba en
> `scripts/e2e-pwa.mjs` ([us-pwa.md](us-pwa.md)).

## Por qué

En la primera semana de un piloto aparecieron cinco fallos: el agente reservaba
un tipo de cita que no era, «Sin asignar» no explicaba qué mostraba, la sesión
se cerraba sola con la app en uso, la pantalla de inicio no decía por qué, y
una conexión caída no volvía sin recargar a mano.

## Cómo se corre

Con la app viva en el puerto 3260, los mocks encendidos, `AGENDA=on` y
`PROFESIONALES=on`, sobre una base de pruebas migrada:

```bash
node --env-file=.env.e2e-075 scripts/e2e-correcciones-piloto.mjs
```

`SECCIONES=cerebro,sesion` corre solo esas. Se puede repetir sobre la misma
base. `PLAYWRIGHT_CHROMIUM_EXECUTABLE` sirve para usar un Chromium ya
descargado. Las secciones `sesion` y `conexion` corren a la vez y al final:
casi todo su tiempo es esperar al servidor.

## Camino verificado

1. **`cerebro` (A1–A5).** El contexto dice la especialidad de cada servicio y,
   después de ofrecer horas de «Diseño de sonrisa», que la oferta vigente es de
   ese servicio; sin horas ofrecidas, `null`.
   ✅ Reservar diciendo otro servicio, o uno inventado → `409 servicio_distinto`,
   sin crear la cita y sin tocar la oferta.
   ✅ Con el mismo servicio, sin decirlo o con el campo vacío, reserva como
   siempre y la cita queda con el tipo ofrecido.
   ✅ Con el interruptor «Agendar por doctor» apagado no hay llaves nuevas y el
   `servicioId` se ignora.
2. **`bandeja` (B1).** Al elegir «Sin asignar» se lee debajo qué muestra.
3. **`borrador` (X6).** Con el chat tomado, lo escrito a medias sigue ahí
   después de recargar la página.
4. **`sesion` (S1–S4, X5).** Un navegador que nunca entró no ve ningún aviso. Al
   entrar, la cookie y la fila de la base vencen a 30 días.
   ✅ Con la sesión a 20 días de vencer, una lectura del servidor no la toca, y
   al abrir la app el navegador la renueva y recibe la cookie nueva.
   ✅ Si la sesión deja de existir, al recargar la pantalla de inicio dice «Tu
   sesión expiró, vuelve a iniciar sesión.», y una página abierta llega ahí sola.
   ✅ Después de «Cerrar sesión» no hay aviso.
5. **`conexion` (X2–X4).** El latido llega a la página como evento `ping`.
   ✅ Si el navegador dice que no hay red, la banda «Sin internet» trae
   «Reintentar ahora»; con el tiempo real vivo, el botón la quita, y si nadie lo
   toca se va sola con el siguiente latido.
   ✅ Tras 80 s sin ninguna señal (con el reloj de la página adelantado) se abre
   otra conexión, se relee la lista y no queda banda.

## Lo que no cubre

- **Un corte de red de verdad** y **los 30 días de verdad**: el corte se simula
  en el navegador y la fecha se cambia en la base.
- **Que el modelo elija bien el tipo de cita**: aquí el cerebro es un guion.

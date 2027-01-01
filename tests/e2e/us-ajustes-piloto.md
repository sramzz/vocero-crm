# E2E — Segunda ronda de ajustes del piloto (081)

Guion de comportamiento observable de los ajustes que salieron de la revisión
del dueño. Aquí se cuenta qué historia recorre cada sección. Cada fila —su
etiqueta, cómo se hace y qué se espera— está en
[e2e.md](../../specs/081-ajustes-piloto-oral10-2/e2e.md); este documento no
repite esas tablas.

La preparación —el archivo de entorno con secretos nuevos, la base
`vocero_075_e2e`, una base nueva para cada guion, reiniciar la app antes de cada
uno— es la de [us-profesionales.md](us-profesionales.md#preparación-común). El
guion se corre **dos veces seguidas** sobre la misma base y las dos salen verdes.
Con `SECCIONES=a,b` corre solo esas secciones y con `CAPTURAS_DIR=<carpeta>`
guarda capturas para revisarlas a ojo.

## Entrega 1 — `scripts/e2e-ajustes-piloto.mjs`

App con `AGENDA=on`, `PROFESIONALES=on` y los mocks. Atajo:
`pnpm test:e2e:ajustes-piloto`.

| Sección | Historia |
|---|---|
| `horario` | «Editar horario semanal» abre la hoja «Horario de la semana» dentro de «Disponibilidad», sin cambiar de página; guardar repinta el calendario; cerrar, cambiar de doctor o abrir otro formulario con cambios sin guardar pregunta antes. Las dos direcciones viejas y la fila de Doctores llevan ahí, un doctor inactivo se abre por enlace, y en 390 px la hoja ocupa la pantalla. |
| `plantilla` | Al escribir primero desde Contactos, el nombre de la persona viene puesto, los demás huecos se llaman «Dato N» con una pista, y «Así lo leerá la persona» muestra el mensaje que va a salir: lo enviado es exactamente eso. Con un hueco vacío no se envía y el botón dice cuál falta. La Bandeja usa el mismo formulario y se llega a su botón. |
| `acento` | El propietario cambia el color de acento en Apariencia y lo toma toda la app y la pantalla de entrada, sin perder el nombre, la moneda ni el logo. Marca enlaza a Apariencia. Los demás no ven la tarjeta y la API les responde 403. |

Deja el color de acento en el de fábrica y los doctores activos como estaban.

Los guiones que ya entraban al editor del horario
(`scripts/e2e-profesionales-pantallas.mjs` y
`scripts/e2e-disponibilidad-pantallas.mjs`) lo hacen ahora por la hoja. Que las
direcciones viejas sigan respondiendo 404 sin la bandera lo comprueba
`scripts/e2e-disponibilidad-sin-bandera.mjs`.

## Entrega 2 — `scripts/e2e-quien-atiende.mjs`

La misma app. Atajo: `pnpm test:e2e:quien-atiende`. El guion levanta su propio
cerebro falso en el puerto de `BRAIN_DISPATCH_URL` (3261), que tiene que estar
libre: recibe los despachos y no contesta.

| Sección | Historia |
|---|---|
| `atiende` | Al escribir primero desde Contactos se elige quién atiende la respuesta. Con «Agente», que viene elegido, la plantilla sale sin que nadie tome la conversación, el formulario se queda en Contactos y la respuesta de la persona le llega al cerebro. Con «Yo», la conversación queda con quien envió y la app va a la Bandeja. Una conversación propia o en pausa vuelve al agente. Lo que no se puede elegir sale deshabilitado con su motivo (agente apagado, persona en pausa, en la cola, la lleva otra persona, sin permiso, ventana abierta), y si la atención cambia con el formulario abierto no se envía nada. |
| `cerebro` | El contexto del cerebro trae la plantilla enviada, ya rellenada, también después de que el agente contesta; sin plantillas el campo no viene y el resto no cambia. |

Deja el interruptor del Agente apagado y cierra el cerebro falso. Lo que pasa
cuando Meta rechaza la plantilla (`A14`, `A15`) lo comprueban las pruebas
unitarias `ajustes-piloto-iniciar`: el wa-mock no la rechaza a pedido.

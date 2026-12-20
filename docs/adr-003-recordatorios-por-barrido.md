# ADR-003 — Los recordatorios de cita se derivan por barrido, no se programan

**Estado**: aceptado · **Fecha**: 2026-12-04 · **Feature**:
[`070-recordatorios-de-cita`](../specs/070-recordatorios-de-cita/spec.md)

## Contexto

Vocero debe mandar por WhatsApp N recordatorios configurables antes de cada
cita (por defecto 1 semana, 1 día y 1 hora). La cita cambia: se agenda desde
Citas o desde Nea, se mueve, se cancela, se reintenta su sincronización con
Calendar. La configuración también cambia. El envío es un efecto externo (la
API de Meta) que no se puede deshacer ni deduplicar del lado de Meta: la API de
envío no acepta una llave de idempotencia.

Las preguntas son dos: **dónde vive la verdad de «qué recordatorio toca»** y
**cómo se garantiza que no salga uno equivocado o repetido**.

## Decisión

1. **Los recordatorios son datos derivados, no datos propios.** Lo que toca
   mandar es una función determinista de la cita (la fuente de verdad), la
   configuración y el reloj. No se guarda una agenda de envíos pendientes; solo
   se guarda el **registro de lo que ya se intentó** (una fila por envío, con
   clave única `(cita, minutos antes, horario de la cita)`).
2. **Un barrido in-process cada 5 minutos** evalúa esa función sobre las citas
   próximas (consulta por el índice existente `booking_org_when_idx`) y envía
   lo vencido. Mismo patrón que los workers que ya corren (despacho cada 2 s,
   webhooks cada 10 s, reparto cada 30 s).
3. **Reclamar antes de enviar.** Cada envío primero inserta su fila de registro
   (la clave única impide un segundo reclamo, aunque corran dos procesos);
   luego, bajo el candado de la cita, re-verifica que siga `agendada` y con el
   mismo horario; solo entonces llama a Meta. Cancelar y mover toman el mismo
   candado, así que se serializan con el envío.
4. **Como máximo una vez.** Si Meta no responde tras aceptar la petición, el
   envío queda «incierto» y no se reintenta. Solo se reintenta en el siguiente
   barrido un error que prueba que la petición nunca llegó a Meta (WhatsApp sin
   conectar, credencial vencida); un error de red o un 5xx no lo prueba, así
   que cuenta como «incierto». El id del registro
   viaja en `biz_opaque_callback_data`, que Meta devuelve en los webhooks de
   estado: si después llega un estado con ese id, el «incierto» pasa a
   «enviado» solo, o a «fallido» si el estado es un rechazo. Desde la 072, una
   llamada a Meta que no contesta en 15 s cuenta como `incierto`
   (`meta_unavailable`), y ese barrido no reclama más recordatorios de la
   organización.
5. **Un rechazo que llega después se deriva al leer.** Que Meta acepte la
   petición no prueba que el mensaje llegue: varios fallos (131042, un problema
   de pago; 131026, no entregable) se avisan más tarde, con un estado `failed`.
   La fila «enviado» no se reescribe ni se reintenta —sigue siendo como máximo
   una vez—: el detalle de la cita, el contexto del cerebro y la repetición de
   un aviso miran el mensaje del hilo enlazado y, si falló, la leen como
   «fallido» (`meta_error`). Un `failed` sobre una fila aún abierta
   («incierto» o «enviando») sí la cierra como «fallido»; si el envío anota
   «enviado» justo después, el motivo `meta_error` que quedó en la fila basta
   para leerla fallida. Límites aceptados: una fila conciliada a «enviado» sin
   mensaje enlazado no puede mostrar un fallo posterior, y un `failed` que
   llega en el instante mismo en que el envío confirma (espera su candado y
   luego ve «enviado») se pierde. Cerrarlos pediría reescribir filas «enviado»
   o reintentar el webhook; no compensa para una ventana de milisegundos.

## Por qué (principios de *Designing Data-Intensive Applications*)

Kleppmann y Riccomini no tratan recordatorios de citas; estos son sus
principios generales aplicados a este caso. Las referencias de capítulo son de
la 1.ª edición (Kleppmann, 2017); la numeración de la 2.ª edición (Kleppmann y
Riccomini, O'Reilly, 2026) no la pudimos confirmar, pero los temas siguen ahí.

- **Sistemas de registro vs. datos derivados** (introducción de la parte III).
  La cita es el sistema de registro; «qué recordatorio toca» es derivado. Si
  se deriva siempre de la fuente, cambiar la configuración o mover la cita
  queda reflejado sin migrar nada: el barrido simplemente recalcula.
- **El problema de las escrituras dobles** (cap. 11, *Keeping Systems in
  Sync*). El enfoque B (insertar filas pendientes al agendar) obliga a cada
  camino que escribe una cita —personal, Nea, reintentos, sincronización— a
  mantener también la agenda de envíos. Es la misma familia de problema que el
  libro describe con las escrituras dobles: basta que un camino lo olvide, o
  que dos corran a la vez, para que lo derivado diverja en silencio. Con A hay
  una sola pieza que deriva.
- **Puntualidad vs. integridad** (cap. 12, *Timeliness and Integrity*). El
  libro distingue la falta de puntualidad (se arregla esperando) de la
  violación de integridad (no se arregla sola), y sostiene que la integridad
  importa mucho más. Aquí: llegar 5 minutos tarde es puntualidad relajada a
  propósito; mandar uno para una cita cancelada o repetirlo es integridad, y
  eso sí se protege con candado, re-verificación y clave única.
- **Efectos externos y el argumento extremo a extremo** (cap. 11, *Exactly-once
  semantics* / *Idempotence*; cap. 12, *The End-to-End Argument for
  Databases*, *Operation identifiers*). «Exactamente una vez» con un sistema
  externo solo se logra si el identificador de la operación viaja hasta el
  final y el receptor deduplica. Meta no lo permite, así que hay que elegir
  entre *al menos una vez* (posibles duplicados) y *como máximo una vez*
  (posible omisión). Elegimos como máximo una vez: los demás recordatorios
  cubren la omisión; un duplicado no tiene arreglo.
- **Relojes poco fiables y pausas del proceso** (cap. 8, *Unreliable Clocks*,
  *Process Pauses*, *Fencing tokens*). Entre «leí que la cita sigue en pie» y
  «llamé a Meta» el proceso puede pausarse (GC, red lenta) mientras alguien
  cancela. Por eso la re-verificación se hace bajo el candado de la cita y no
  antes. Y el reloj solo decide la **puntualidad**, nunca la integridad: «ya
  venció» lo decide el reloj de la app (un desfase de segundos solo adelanta o
  atrasa un envío), mientras que «no repetir» y «no mandar para una cita
  cancelada» los garantizan la clave única y el candado, que no dependen de
  ningún reloj. La clave única hace además de protección extra: aunque un
  lease expire y otro proceso despierte, el segundo reclamo choca.

## Consecuencias

- Un recordatorio puede llegar hasta 5 minutos tarde. El mensaje lleva la hora
  exacta de la cita, así que no confunde.
- Coste: 288 consultas indexadas al día que casi siempre devuelven nada (≈0,5 %
  más de lo que ya hacen los workers existentes).
- El estado de los recordatorios de una cita se calcula al mostrarlo (registro
  + función), no se lee de una tabla de pendientes.
- Encender o cambiar la configuración no genera ráfagas: solo son elegibles los
  envíos posteriores al momento desde el que rige la configuración y al momento
  en que la cita recibió su horario actual.
- Un envío «incierto» se muestra al personal; no se repite solo. Durante una
  caída de Meta se pierden los recordatorios de esa ventana (los siguientes de
  la misma cita sí salen). Si algún día el cliente de Meta distingue «no se
  pudo conectar» (la petición no salió) de «se perdió la respuesta», el primer
  caso puede pasar a reintentarse sin romper la regla.

## Mejora recomendada a futuro: derivar como flujo, conservar el barrido como reconciliación

Para una sola clínica el barrido es el diseño correcto. Si Vocero llega a
muchos negocios con miles de citas próximas, o se necesita puntualidad al
segundo, la evolución que se sigue de los mismos principios es:

1. **Capturar los cambios en la fuente.** Cada escritura de cita o de
   configuración emite un evento en la misma transacción (outbox transaccional
   —el CRM ya tiene uno en `src/server/dispatch/outbox.ts`—) o se lee del log
   de Postgres por replicación lógica (*change data capture*, cap. 11).
2. **Un único consumidor mantiene la vista derivada** «próximo envío» (una fila
   por recordatorio pendiente con su `vence_at`, indexada). Difiere del
   enfoque B en lo esencial: no la escribe cada camino de la app, la deriva un
   solo proceso a partir de un log ordenado, y es determinista, así que se
   puede **reconstruir desde cero** cuando cambie la regla (reprocesamiento,
   cap. 11–12).
3. **Despertar a la hora exacta.** El emisor duerme hasta el `vence_at` más
   próximo y `LISTEN/NOTIFY` de Postgres lo despierta antes si un cambio
   adelanta el siguiente. Cero trabajo en reposo, puntualidad al segundo.
4. **Conservar el barrido como reconciliación** a baja frecuencia (p. ej. cada
   hora), comparando la vista con la fuente: las notificaciones se pierden y
   los consumidores fallan; un proceso de reconciliación periódico es lo que
   hace que lo derivado converja de todos modos.
5. **Idempotencia extremo a extremo** si Meta llega a aceptar una llave de
   idempotencia: enviar la clave `(cita, minutos, horario)` como identificador
   de operación permitiría reintentar tras una respuesta perdida sin duplicar,
   y desaparecería el estado «incierto».

**Cuándo adoptarla**: cuando el barrido tarde más de ~100 ms de forma
sostenida, cuando una instancia sirva a muchos negocios (Vocero Cloud), o
cuando el negocio pida recordatorios con precisión de minutos. Hasta entonces,
añade piezas (consumidor, vista, notificaciones) que hoy no compran nada.

## Alternativas descartadas

- **B — programar filas al agendar**: ver «escrituras dobles» arriba.
- **Temporizador exacto al próximo envío sin log de cambios**: cada camino que
  escribe citas tendría que rearmarlo; trae de vuelta el problema de B para
  ahorrar milisegundos.
- **Que el cerebro (Nea) los mande**: el CRM debe funcionar sin cerebro, las
  citas del personal también necesitan recordatorios y el token de WhatsApp
  no sale del CRM.
- **Cola externa o cron del sistema**: la constitución prohíbe dependencias
  externas en el núcleo y el trabajo en segundo plano es in-process.

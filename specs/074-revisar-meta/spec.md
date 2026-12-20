# 074 — Revisar la conexión con Meta

**Rama**: `074-revisar-meta` (sale de `codex/coolify-deploy` y vuelve a ella)

**Creada**: 2026-12-11

**Estado**: hecha. Unida en `codex/coolify-deploy` y desplegada en Oral 10 el 2026-12-11.

**Input**: el caso real de Oral 10 (2026-12-08 a 2026-12-11).

Cancelar una cita decía «no pudimos avisarle: Meta lo rechazó». Encontrar la
causa llevó tres días y seis scripts pegados a mano en la terminal del
contenedor de producción. Cada script leía la credencial, descifraba el token
en memoria y le preguntaba a Graph una cosa:

1. **Por dónde entran los mensajes**: qué app está suscrita a cada cuenta y a
   qué URL manda, y si el número tiene override.
2. **Si se puede enviar**: el `health_status` de la cuenta de la WABA decía
   `BLOCKED` con `141006`, un error del método de pago, y el del número decía
   `LIMITED` por el nombre para mostrar.
3. **Dónde están las plantillas**: la cuenta que Meta usaba para enviar tenía
   0 plantillas. Las tres del CRM vivían en otra Cuenta de mensajes, la de un
   socio anterior que el dueño no reconocía.
4. **El nombre para mostrar**: `DECLINED`.

Con esas cuatro respuestas en pantalla, el diagnóstico habría tomado
minutos. El dueño lo pidió así: «es útil, lo necesitaría sin copiar y pegar».

**Carril**: ligero (Principio VI).

- No hay migración y no cambia el contrato publicado (`docs/openapi.json`).
- La ruta nueva es interna de la pantalla.
- `graphRequest` gana un parámetro opcional que no cambia a nadie que no lo
  use.

## Qué es

Una tarjeta nueva en Ajustes → WhatsApp: **«Revisar la conexión con Meta»**.

- Con un botón, le pregunta a Meta, **sin cambiar nada**, las cuatro cosas de
  arriba.
- Pinta las respuestas en cuatro bloques, cada uno con un veredicto en
  palabras.
- Admite, opcionalmente, el ID de **otra cuenta** para revisarla también: la
  que se quiere quitar, como la del socio anterior de Oral 10.
- Tiene «Copiar informe» para pegar el resultado en un chat de soporte, sin
  secretos.

## Decisiones

**D1 — Solo lectura.**

- Ninguna llamada de la 074 es un `POST` ni un `DELETE` a Meta.
- No escribe en la base.
- Usa el token guardado, descifrado en el servidor como siempre
  (`getCredentialsByOrg`).

**D2 — Nada secreto sale del servidor.**

- Las URLs de webhook llevan el verify token en la ruta. Ni la API ni el
  informe las devuelven: cada URL se clasifica en tres casos:

  | Caso | Qué devuelve |
  |---|---|
  | Es la de esta instancia: misma **ruta** que `webhookPath("wa")`; el dominio puede cambiar | `este_crm` |
  | Es de otro sitio | `otro`, solo con el **host** |
  | No hay | `ninguna` |

- El token nunca viaja, ni completo ni en parte.
- Los mensajes de error de Meta sí viajan (`error.message`,
  `error_description`, `possible_solution`): no llevan secretos y son lo útil
  del diagnóstico.

**D3 — Qué se revisa.**

| Bloque | Qué se le pregunta a Meta |
|---|---|
| **Mensajes que entran** | Por cada cuenta, `GET {cuenta}/subscribed_apps` → apps suscritas y su `override_callback_uri`. Del número, `GET {número}?fields=webhook_configuration` → `phone_number` (override del número) |
| **Envíos** | `GET {id}?fields=health_status` del número y de cada cuenta → `can_send_message`, los `errors` y los `additional_info` de cada entidad |
| **Plantillas** | Por cada cuenta, `GET {cuenta}/message_templates?fields=name,language,status&limit=100`, con paginación → cuántas aprobadas tiene y **cuáles de las aprobadas del CRM le faltan** (mismo `name` + `language`). Si responde `#100/2388339`, la cuenta no guarda plantillas |
| **Nombre para mostrar** | `GET {número}?fields=verified_name,name_status,quality_rating,account_mode` y, aparte y best-effort, `?fields=new_name_status,new_display_name` |
| (encabezado de cada cuenta) | `GET {cuenta}?fields=name,currency` |

Las cuentas que se revisan:

- **la del WABA ID** (`waba_id`), papel `whatsapp`;
- **la Cuenta de mensajes**, si está guardada y es distinta, papel `mensajes`;
- **la extra**, si quien administra escribió un ID distinto de las dos
  anteriores, papel `extra`.

Todos los campos de la tabla ya se pidieron a Meta real durante el caso de
Oral 10. Respondieron con la forma que describe el [plan](plan.md), salvo dos
que no se llegaron a probar: `new_name_status` y `new_display_name`. Por eso
van en su propia llamada, y si fallan se omiten sin error.

**D4 — Los veredictos.** Son funciones puras con prueba unitaria. La cuenta
`extra` se muestra, pero **no cuenta** para ningún veredicto: se revisa
justamente para saber si se puede quitar.

**Mensajes que entran (`entrantes`)**, en este orden:

| Si… | Veredicto |
|---|---|
| no se pudo leer el override del número | `desconocido` |
| ninguna cuenta (whatsapp/mensajes) tiene apps suscritas y ninguna lectura falló | `sin_suscripcion`: Meta no le avisa a ninguna app; no llega nada |
| el override del número es `este_crm` | `ok` |
| el override del número es `otro` | `otro_destino` (con el host) |
| sin override de número: alguna suscripción con override `este_crm` | `ok` |
| sin override de número: alguna con override `otro` | `otro_destino` |
| sin override de número: alguna lectura de suscripciones falló | `desconocido` |
| todo lo demás | `sin_ruta`: depende de la URL del panel de la app; se sugiere «Registrar en Meta» |

**Envíos (`envios`)**: se mira el `can_send_message` del número y de las
cuentas que cuentan, en este orden:

| Si… | Veredicto |
|---|---|
| alguno es `BLOCKED` | `bloqueado` |
| alguno es `LIMITED` | `limitado` |
| alguna de esas lecturas falló, o alguna no trae `can_send_message` | `desconocido` |
| todo lo demás (todos `AVAILABLE`) | `ok` |

Un `BLOCKED` leído pesa más que una lectura fallida: ya se sabe que no se
puede enviar.

**Plantillas (`plantillas`)**, entre las cuentas que cuentan:

| Si… | Veredicto |
|---|---|
| alguna lectura falló, salvo la que responde 2388339 | `desconocido` |
| alguna cuenta que **sí** guarda plantillas no tiene alguna aprobada del CRM | `faltan`: si Meta busca en esa cuenta, ese envío falla con `#132001` |
| ninguna cuenta guarda plantillas, todas responden 2388339 | `desconocido` |
| todo lo demás | `ok` |

**D5 — Los errores de llamadas no ensucian.**

- Los `errors` con códigos `138024` y `138025` (SIP de llamadas) no afectan a
  los mensajes. Se listan aparte, en una sola línea apagada: «Llamadas por SIP
  sin configurar (no afecta los mensajes)».
- El código `141006` lleva una explicación en español: «Hay un problema con el
  método de pago de esta cuenta: agrégalo o cámbialo en el Administrador de
  WhatsApp → Configuración de pago». Va además del texto de Meta.
- Es un diccionario pequeño y extensible: no se inventan explicaciones para
  códigos que no vimos.

**D6 — Nunca se cuelga ni tumba la pantalla.**

- Cada llamada a Graph tiene un tiempo máximo de 8 s. `graphRequest` gana
  `timeoutMs?`, opcional, y sin él se comporta como hoy.
- Las llamadas de bloques distintos van en paralelo.
- Una llamada que falla deja **su** sección con `error`: «Meta no respondió»,
  «El token no tiene permiso sobre esta cuenta» o el mensaje de Meta. Las
  demás se pintan igual.
- La ruta responde 200 aunque fallen todas.
- La lectura de la base (las plantillas aprobadas del CRM) no es una llamada a
  Meta. Si falla, la ruta responde 500, como cualquier otra ruta del CRM.

**D7 — Quién y cuántas veces.**

- **Permiso**: el mismo que ver el webhook (`canales.leer` ===
  `organizacion`). Si no, 403.
- **Sin conexión guardada**: 409 `sin_conexion`.
- **Con `reconnect_required`**: 409 `reconnect_required`, «El token expiró:
  reconecta el número».
- **Límite**: 6 revisiones por minuto por organización (`checkRateLimit`). Si
  se pasa, 429 «Espera un minuto antes de volver a revisar».

**D8 — La pantalla.**

**Dónde va**: debajo de la tarjeta «Webhook de WhatsApp» y encima de
«Entregas», en `whatsapp-wizard.tsx`. Solo se pinta si hay conexión y si
quien mira puede ver el webhook (`canales.leer`): las mismas condiciones que
la tarjeta del webhook.

**No revisa sola al abrir la pantalla.** Cada revisión hace al menos 16 llamadas
a Meta y cuenta para el límite de D7: solo se revisa al pulsar el botón.

**Encabezado**:

- título «Revisar la conexión con Meta»;
- descripción: «Pregunta a Meta, sin cambiar nada, por dónde llegan los
  mensajes, si se puede enviar, si están las plantillas y cómo va el nombre
  para mostrar»;
- campo opcional «Otra cuenta (opcional)», con el placeholder «ID de otra
  Cuenta de mensajes» y solo dígitos;
- botón **«Revisar ahora»**, que mientras trabaja dice «Revisando…».

**Resultado**, en cuatro bloques. Cada uno lleva:

- un ícono y un color por veredicto, con los tokens del repo:
  - éxito: `text-success`, `bg-success-tint`;
  - aviso: `text-warning-text`, `bg-warning-tint`;
  - peligro: `text-danger-text`, `bg-danger-tint`;
- una frase de veredicto;
- el detalle.

Y debajo de los bloques:

- «Revisado a las HH:MM»;
- el botón «Copiar informe».

Los textos de cada veredicto y de los estados de Meta están en el
[plan](plan.md#textos).

**D9 — El informe copiable.**

- Lo arma una función pura que recibe el diagnóstico y devuelve texto plano
  en español: los cuatro bloques con sus veredictos y detalles, los IDs de
  las cuentas y la hora.
- No tiene URLs ni tokens porque la respuesta tampoco los trae (D2). Una
  prueba lo comprueba igual.

## Criterios de aceptación

- **AC1**: el número con override `este_crm` y la cuenta `whatsapp` con la
  app suscrita. «Mensajes que entran» dice `ok`.
- **AC2**: ninguna cuenta con apps suscritas. Dice `sin_suscripcion`, en
  rojo.
- **AC3**: el override del número apunta a otro host. Dice `otro_destino` y
  muestra solo el host. La respuesta JSON completa no contiene el verify
  token ni la ruta `/api/webhooks/`.
- **AC4**: la cuenta `whatsapp` con `health_status` `BLOCKED` y error
  `141006`. «Envíos» dice `bloqueado` y muestra la explicación en español
  junto al texto de Meta.
- **AC5**: el número `LIMITED`, con el `additional_info` del nombre para
  mostrar y un error `138024`. Muestra:
  - `limitado`;
  - el aviso de `additional_info`;
  - el `138024` solo en la línea de «Llamadas».
- **AC6**: el CRM tiene aprobadas `a (es)` y `b (es)`; la cuenta `whatsapp`
  tiene solo `a (es)`. «Plantillas» dice `faltan` y nombra `b (es)`.
- **AC7**: la cuenta `whatsapp` responde `2388339` a las plantillas y la de
  `mensajes` las tiene todas. «Plantillas» dice `ok`, y la de `whatsapp`
  aparece como «No guarda plantillas».
- **AC8**: con «Otra cuenta» llena, aparece una tercera cuenta marcada
  «extra», con sus suscripciones, salud y plantillas. Los veredictos son los
  mismos que sin ella.
- **AC9**: el número con `name_status: DECLINED`. «Nombre para mostrar» dice
  «Rechazado» y cómo resolverlo: Administrador de WhatsApp → Números de
  teléfono → Perfil.
- **AC10**: Meta no responde a una de las llamadas, porque se cuelga o da 500.
  - Esa sección muestra su error.
  - Las demás se pintan.
  - La ruta responde 200 en menos de ~10 s.
- **AC11**: los permisos y límites:
  - sin conexión → 409;
  - un miembro sin `canales.leer` → 403;
  - la 7.ª revisión en un minuto → 429.
- **AC12**: «Copiar informe» copia texto sin `/api/webhooks/` y sin el
  verify token. En el caso sembrado de la E2E tampoco lleva `http`. En
  general sí puede llevarlo: un mensaje de Meta puede traer un enlace a su
  documentación, y eso no es secreto.
- **AC13**: «Revisar ahora» no cambia nada en Meta. Antes y después de
  revisar, el estado del wa-mock es idéntico:
  - las suscripciones y overrides (`GET /api/dev/wa-mock/webhooks`);
  - las plantillas de la cuenta `whatsapp` y de la extra (`GET …/message_templates`
    de cada una).
- **AC14** (de punta a punta, con el wa-mock y el navegador): un caso
  sembrado reproduce el Oral 10 de antes del arreglo:
  - la cuenta `whatsapp` sin plantillas y `BLOCKED` con `141006`;
  - la extra con todas las plantillas;
  - el número `LIMITED` y `DECLINED`.

  La tarjeta lo muestra todo en una sola revisión.

## Fuera de alcance

- **Arreglar desde la tarjeta.** Nada de pagar, crear plantillas, quitar
  socios o cambiar el nombre. La tarjeta dice qué pasa y dónde se arregla. El
  único arreglo que ya existe, «Registrar en Meta», sigue en su tarjeta.
- **Descubrir todas las Cuentas de mensajes enlazadas al número.** Meta no lo
  documenta. Por eso existe el campo «Otra cuenta».
- **Saber con certeza en qué cuenta busca Meta las plantillas.** En Oral 10
  fue la del WABA ID, pero no está documentado. Por eso el veredicto avisa de
  cualquier cuenta a la que le falten (D4).
- **Revisar Instagram, Messenger o TikTok.**

## Éxito

- Ante «Meta lo rechazó», quien administra pulsa un botón y en menos de 10 s
  ve la causa, o al menos en cuál de los cuatro bloques está. No hace falta
  terminal ni scripts.
- Antes de quitar una cuenta (la extra), ve si algo depende de ella.

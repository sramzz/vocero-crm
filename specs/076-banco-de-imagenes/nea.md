# 076 — Encargo para el proyecto Nea

Este archivo es el objetivo de un agente que trabaja **en el repositorio de
Nea** (`sramzz/nea-agent`), no en el del CRM. Va junto con el encargo de la
[075](../075-agenda-por-profesional/nea.md): una sola versión de Nea con los
dos cambios.

## Qué hay de nuevo en el CRM

El negocio puede subir imágenes agrupadas en álbumes y encender una
herramienta, «Enviar imágenes». El contrato completo está en
[contracts/banco-imagenes.md § 1](contracts/banco-imagenes.md#1-superficie-del-cerebro-apibot).
Resumen:

- `GET /api/bot/profile` puede traer `profile.tools` con `"imagenes"` y un
  bloque `imagenes: { maxPorEnvio, albumes: [{ id, nombre, cuando, cantidad }] }`.
- `POST /api/bot/images` con `{ conversationId, albumId, cantidad }` hace que
  **el CRM** envíe las imágenes. Responde qué salió (`enviadas[].pie`), cuántas
  nuevas quedan (`restantes`) y, si ya las mandó todas, `motivo: "sin_nuevas"`.

Nea no ve las imágenes ni recibe enlaces: solo nombres, textos y pies.

## Qué debe hacer Nea

1. **Herramienta nueva**, genérica (por ejemplo `enviar_imagenes`), con dos
   parámetros: `albumId` y `cantidad` (1 a `maxPorEnvio`). Solo existe para el
   modelo cuando `tools` incluye `"imagenes"` **y** `imagenes.albumes` no está
   vacío. Si falta cualquiera de las dos cosas, Nea se comporta como hoy.
2. **Lo que el modelo sabe**: la lista de álbumes con `nombre`, `cuando` y
   `cantidad`. Elige el álbum por lo que el cliente pide; nunca inventa un
   `albumId`.
3. **Cuándo usarla**: cuando el cliente pide fotos, ejemplos o resultados, o
   cuando el `cuando` del álbum lo indica. No manda imágenes sin que vengan al
   caso.
4. **Después de enviar**: una línea breve de texto que acompaña («Te envío dos
   ejemplos»), sin describir lo que no ve. Puede apoyarse en los `pie`
   devueltos. Si `restantes > 0`, puede ofrecer más.
5. **`motivo: "sin_nuevas"`**: le dice al cliente que ya le envió las que
   tiene, y que están más arriba en el chat.
6. **Errores**: cada `code` de la tabla del contrato trae un `message` pensado
   para el modelo. `limite_imagenes`, `album_vacio` y `canal_sin_imagenes` se
   explican al cliente con palabras propias y se sigue con texto.
   `herramienta_apagada` y `album_no_encontrado`: releer el perfil y no
   insistir. Un fallo de esta herramienta **nunca** tumba el turno.
7. **Sin vocabulario de un sector.** Nada de «pacientes», «sonrisas» ni
   «tratamientos» en el código o en los prompts de Nea: los nombres vienen del
   CRM.

## Tiempos y respuestas dudosas

Comprobado en el CRM el 20 de diciembre ([contrato](contracts/banco-imagenes.md#12-post-apibotimages),
«Cuando Meta no contesta»). Los puntos 2 a 4 los decidió ese día la revisión
del diseño y el dueño los confirma; Nea trabaja contra ellos:

1. **La llamada puede tardar.** Lo normal es menos de un segundo. Si Meta va
   lenta, cada imagen puede esperar hasta 75 s (60 s la subida y 15 s el
   envío), y con tres imágenes la respuesta puede tardar unos 3 min 45 s.
   La espera de Nea tiene que caber en su turno (el despacho corta cada
   turno a los 240 s) y dejar margen para el texto final, así que Nea puede
   cortar antes de que el CRM termine. Si corta, no sabe qué salió: que no
   vuelva a pedir imágenes en ese turno y cierre con un texto que no afirme
   que llegaron ni que no. *(Corregido el 22 de diciembre: antes pedía «al
   menos cuatro minutos», que no cabe en el turno de Nea.)*
2. **Tras un fallo, el CRM no sigue.** Si WhatsApp no contesta o falla con
   una imagen, el CRM no intenta las que faltaban de esa petición: siguen
   en `restantes`, no en `fallidas`.
3. **Un 502 `meta_unavailable` puede querer decir que la imagen sí llegó.**
   El CRM la anota como enviada (cuenta para el tope y no se repite). Que
   Nea no la vuelva a pedir en el mismo turno y siga con texto, sin afirmar
   que llegó ni que no.
4. **Si una imagen ya salió, la respuesta es 200**, aunque después una
   persona tome la conversación o WhatsApp falle: `enviadas` dice lo que
   salió y `fallidas` lo que no. `409 ai_paused` llega solo si no salió
   ninguna: la conversación ya es de una persona, que Nea no insista.

## Lo que no cambia

- Nea no descarga, no sube y no genera imágenes.
- El resto del contrato `/api/bot/*`.
- Un CRM que no conoce esta función no manda `imagenes`: Nea no debe fallar.

## Pruebas que se esperan

- Con `tools` sin `"imagenes"`: la herramienta no se ofrece al modelo.
- Con la herramienta y un álbum: ante «¿tienes fotos?», Nea llama a
  `POST /api/bot/images` con un `albumId` de la lista.
- `sin_nuevas`, `limite_imagenes` y un 502: el turno termina con un mensaje de
  texto razonable.
- Un 200 con una en `enviadas` y `fallidas: 1`: Nea acompaña la que salió y
  sigue con texto.

## Al terminar, informa

- Enlace al PR y etiqueta de la imagen publicada.
- Qué se probó y qué no.
- Cualquier cosa del contrato que haya resultado ambigua.

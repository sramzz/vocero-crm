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

## Al terminar, informa

- Enlace al PR y etiqueta de la imagen publicada.
- Qué se probó y qué no.
- Cualquier cosa del contrato que haya resultado ambigua.

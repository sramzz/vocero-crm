# 076 — Contrato: banco de imágenes

Spec: [../spec.md](../spec.md) · Plan: [../plan.md](../plan.md)

Los errores usan la forma de siempre (`apiError`):
`{ "error": { "code": "…", "message": "…" } }`.

## 1. Superficie del cerebro (`/api/bot/*`)

Autenticación: la llave del cerebro (`X-API-Key` o `Authorization: Bearer`),
como el resto de `/api/bot/*`. Sin llave: 401.

### 1.1 `GET /api/bot/profile` — bloque nuevo `imagenes`

Aditivo. **Falta** cuando la herramienta `imagenes` está apagada, cuando no hay
ningún álbum activo con imágenes, o si el CRM no pudo leerlos.

```json
{
  "profile": { "name": "…", "tools": ["ficha", "agendar", "imagenes", "escalar"] },
  "kb": "…",
  "imagenes": {
    "maxPorEnvio": 3,
    "albumes": [
      { "id": "alb_a1", "nombre": "Diseño de sonrisa", "cuando": "Cuando pregunten por resultados o por el antes y después", "cantidad": 8 },
      { "id": "alb_b2", "nombre": "La clínica", "cuando": null, "cantidad": 4 }
    ]
  }
}
```

- `albumes`: solo los activos con al menos una imagen, en el orden en que se
  crearon.
- `cantidad`: cuántas imágenes tiene el álbum (no cuántas quedan por enviar a
  una conversación concreta).
- `profile.tools` incluye `"imagenes"` cuando el negocio la encendió. Es **optativa**: un perfil con `tools` sin configurar no la trae. («Cargar
  el rol» en la pantalla Agente enciende todas las herramientas, también
  esta.)

### 1.2 `POST /api/bot/images`

Cuerpo:

```json
{ "conversationId": "cv_…", "albumId": "alb_a1", "cantidad": 2 }
```

| Campo | Tipo | Regla |
|---|---|---|
| `conversationId` | string | obligatorio |
| `albumId` | string | obligatorio; un `id` de `imagenes.albumes` |
| `cantidad` | entero | opcional, de 1 a 3; por defecto 1 |

Respuesta `200`:

```json
{
  "enviadas": [
    { "imagenId": "img_x1", "messageId": "msg_…", "pie": "8 carillas, 2 semanas" },
    { "imagenId": "img_x2", "messageId": "msg_…", "pie": null }
  ],
  "fallidas": 0,
  "restantes": 6,
  "motivo": null
}
```

- `enviadas`: las que salieron, en el orden en que llegan al cliente. `pie` es
  el texto que el cliente lee bajo cada una.
- `restantes`: cuántas imágenes de ese álbum quedan que esa conversación no ha
  recibido en los últimos 30 días.
- `motivo: "sin_nuevas"` con `enviadas: []`: esa conversación ya recibió todas
  las del álbum. No es un error.
- `fallidas`: cuántas de las elegidas no salieron: su archivo ya no está en
  el CRM, o WhatsApp falló (o una persona tomó la conversación) después de
  que alguna sí saliera. Con `enviadas: []`, `fallidas > 0` y
  `motivo: null`, ninguna salió por un problema del CRM: el cerebro sigue
  con texto.
- **En cuanto sale una imagen, la respuesta es 200**, con lo que salió y lo
  que no. Tras el primer fallo de WhatsApp o de la conversación, el CRM deja
  de enviar: las elegidas que faltan no se intentan, no cuentan en
  `fallidas` y siguen en `restantes`. La que quedó en duda porque Meta no
  contestó a tiempo cuenta en `fallidas`, pero no en `restantes`: cuenta
  como recibida (ver abajo).
- Se envían menos de las pedidas si quedan menos nuevas o si el tope diario no
  deja más.

En una conversación de prueba (`is_test`) no se envía nada a WhatsApp: cada
imagen queda en el hilo como una línea de texto («🖼 Imagen del álbum «…»: …»)
y la respuesta es la misma.

Errores:

| HTTP | `code` | Cuándo | Qué hace el cerebro |
|---|---|---|---|
| 401 | `unauthorized` | sin llave o llave incorrecta | — |
| 429 | `rate_limited` | demasiadas peticiones con esa llave | espera y reintenta |
| 404 | `not_found` | la conversación no existe | — |
| 404 | `album_no_encontrado` | el álbum no existe o está en pausa | vuelve a leer el perfil; no inventa ids |
| 409 | `ai_paused` | una persona tomó la conversación antes de que saliera ninguna imagen | no insiste |
| 409 | `herramienta_apagada` | «Enviar imágenes» está apagada | no ofrece imágenes |
| 409 | `album_vacio` | el álbum no tiene imágenes | dice que no tiene fotos de eso |
| 409 | `canal_sin_imagenes` | el canal de esa conversación no admite adjuntos | lo dice con sus palabras |
| 409 | `limite_imagenes` | ya se enviaron 10 a esa conversación en 24 h | lo dice y ofrece seguir con texto |
| 409 | `window_closed` | la ventana de 24 h está cerrada | — |
| 409 | `message_limit` | el canal no admite más mensajes hasta que el cliente escriba | — |
| 409 | `sandbox_violation` | la guarda del Laboratorio impidió un envío real | — |
| 409 | `no_org` | la instancia aún no tiene organización | — |
| 422 | `invalid_body` | cuerpo mal formado | corrige y reintenta una vez |
| 502 | el de `SendError` (`meta_error`, `upload_failed`, `not_connected`, `reconnect_required`, `meta_unavailable`) | WhatsApp no aceptó la primera imagen, o no contestó a tiempo (ver abajo) | sigue con texto |

El `message` de cada error está escrito para que un modelo lo entienda y se
corrija en el mismo turno.

**Cuando Meta no contesta** (comprobado el 20 de diciembre contra el código
de la 072; [plan § 6](../plan.md#cuando-meta-no-contesta-072)). Cada imagen
espera hasta 60 s la subida a Meta y hasta 15 s el envío:

| Dónde | Respuesta si es la primera imagen | Si ya salió alguna |
|---|---|---|
| La subida no termina | 502 `upload_failed` («No se pudo subir el adjunto a WhatsApp»). La imagen no salió. | 200, `fallidas` + 1 |
| El envío no contesta | 502 `meta_unavailable`, `message` «Meta no respondió a tiempo. Pudo haber salido: revisa la conversación antes de reenviar.» | 200, `fallidas` + 1 |

En los dos casos el CRM deja de enviar: no intenta las imágenes que
faltaban de esa petición.

**Un 502 `meta_unavailable` con ese `message` quiere decir que la imagen pudo
haber salido: no la vuelvas a pedir en este turno.** El CRM la anota como
enviada (cuenta para el tope de 10 y no se repite en 30 días), aunque no
aparezca en `enviadas` y, si ya había salido otra, cuente en `fallidas`.

Lo normal es que la ruta conteste en menos de un segundo. En el peor caso
(tres imágenes lentas pero aceptadas: 3 × 75 s) tarda unos 3 min 45 s, más
lo que espere si alguien está enviando un adjunto en esa conversación. Un
cliente que quiera la respuesta completa necesita esperar unos 4 minutos; uno
cuyo turno dura menos (el de Nea se corta a los 240 s) puede cortar antes:
entonces no sabe qué salió y no vuelve a pedir imágenes en ese turno.

> Decidido el 20 de diciembre, a confirmar por el dueño
> ([plan § 6](../plan.md#cuando-meta-no-contesta-072)): la imagen en duda se
> anota, tras un tiempo agotado no se intenta nada más, y en cuanto sale
> una imagen la respuesta es 200.

## 2. Rutas de sesión (`/api/agent/imagenes`)

Todas exigen sesión (`withAuth`: sin sesión, 401) y
`politica["agente.conocimiento.editar"] === "organizacion"` (si no, 403
`forbidden`). Un `id` de otra organización: 404.

```ts
type ImagenDto = { id: string; pie: string | null; mimeType: "image/jpeg" | "image/png" | "image/webp"; fileSize: number; orden: number; createdAt: string };
type AlbumDto = { id: string; nombre: string; cuando: string | null; activo: boolean; orden: number; imagenes: ImagenDto[] };
```

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/agent/imagenes` | — | `200 { "albumes": AlbumDto[], "limites": { "albumes": 20, "imagenesPorAlbum": 30, "maxBytes": 5242880 } }` |
| `POST /api/agent/imagenes/albumes` | `{ "nombre", "cuando"?: string \| null }` | `201 { "album": AlbumDto }` · `409 duplicado` · `409 limite` · `422 invalid_body` |
| `PATCH /api/agent/imagenes/albumes/{id}` | cualquiera de `nombre`, `cuando`, `activo` | `200 { "album": AlbumDto }` · `404` · `409 duplicado` · `422 invalid_body` |
| `DELETE /api/agent/imagenes/albumes/{id}` | — | `200 { "ok": true }` · `404` |
| `POST /api/agent/imagenes/albumes/{id}/imagenes?autorizo=1` | el archivo, **crudo**, con su `content-type` | `201 { "imagen": ImagenDto }` · ver abajo |
| `PATCH /api/agent/imagenes/{imagenId}` | `{ "pie"?: string \| null, "mover"?: "arriba" \| "abajo" }` | `200 { "imagen": ImagenDto }` · `404` · `422 invalid_body` |
| `DELETE /api/agent/imagenes/{imagenId}` | — | `200 { "ok": true }` · `404` |
| `GET /api/agent/imagenes/{imagenId}/archivo` | — | el binario · `404` (no existe, es de otra organización o su archivo se perdió) · `500` (el almacenamiento falló al leerlo) |

Reglas de texto: `nombre` de 1 a 60 caracteres, sin espacios al inicio ni al
final; `cuando` y `pie` hasta 300; una cadena vacía se guarda como `null`.

Subir una imagen — errores:

| HTTP | `code` | Cuándo |
|---|---|---|
| 422 | `sin_autorizacion` | falta `?autorizo=1` |
| 422 | `vacio` | el cuerpo llegó vacío |
| 413 | `tamano` | más de 5 MB |
| 422 | `formato` | los bytes no son JPEG, PNG ni WebP (se ignora el `content-type` declarado) |
| 404 | `not_found` | el álbum no existe |
| 409 | `limite` | el álbum ya tiene 30 |

`GET …/archivo` responde con las cabeceras de `mediaResponseHeaders`
(`content-type` real, `nosniff`, `content-security-policy` con `sandbox`),
cambiando `cache-control` a `private, max-age=3600`.

## 3. Lo que cambia en rutas que ya existen

- `GET /api/agent/profile`: `profile.tools` puede traer `"imagenes"`.
  `PUT` del perfil la acepta en `tools` (sale de `CLAVES_HERRAMIENTA`,
  no hay que tocar la ruta).
- `docs/openapi.json`: ruta `/api/bot/images`, clave `imagenes` en el `enum`
  de herramientas y propiedad `imagenes` en el esquema `Perfil`.

## 4. Variables de entorno

Ninguna nueva.

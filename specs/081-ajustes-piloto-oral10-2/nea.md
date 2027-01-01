# Encargo para Nea — lo que el negocio envió antes de que el lead escribiera

[Spec 081](spec.md) · [Contrato § 3](contracts/ajustes-piloto.md#3-contexto-del-cerebro--entrega-2) · Es parte de la **Entrega 2** de la 081

Este documento es un **encargo para el proyecto de Nea**. Nada de lo que
describe se hace desde el repositorio del CRM: lo toma el agente que trabaja
en el fork de Nea, en su propia rama, con sus propias pruebas. Está escrito
en términos del chasis (lead, CRM, contexto), sin nada propio de un cliente.

## Por qué

El CRM puede escribirle primero a un lead con un mensaje aprobado (una
plantilla). Desde la spec 081, quien lo envía puede dejar la conversación
con el agente. Cuando el lead responde, el CRM despacha esa respuesta al
cerebro como cualquier otro mensaje.

El cerebro lleva su propia memoria y solo recibe lo que escribe el lead. No
sabe qué decía la plantilla. Si el lead responde «sí, me interesa», el
agente no sabe a qué.

Es el mismo problema que ya se resolvió para el anuncio de origen
(`adOrigen`) y para los recordatorios (`booking.next.recordatoriosEnviados`):
el CRM lo cuenta en `GET /api/bot/context` y el cerebro lo pone delante del
modelo.

## Lo que entrega el CRM

Un campo opcional más en la respuesta de `GET /api/bot/context`:

```json
{
  "conversation": {
    "plantillasEnviadas": [
      { "at": "2027-01-04T15:02:11.000Z", "texto": "Hola Ana, te escribimos para…" }
    ]
  }
}
```

- Son los mensajes que el negocio envió por plantilla. La regla, la misma que
  en el contrato del CRM: **como mucho 3; nunca de hace más de 30 días; el
  más viejo primero.**
- **Viene en cada turno, también después de que el agente contestó.** El
  cerebro no guarda el texto, y el lead puede preguntar por él varios mensajes
  después. Por eso, que el campo venga no significa que la plantilla esté sin
  contestar.
- `texto` es el mensaje ya rellenado, de hasta 1024 caracteres. `at` es
  ISO 8601.
- **Si no hay ninguno, el campo no viene.** Un CRM anterior a la Entrega 2
  de la 081 tampoco lo envía.
- No incluye recordatorios de cita: esos siguen en `recordatoriosEnviados`.

## Lo que se pide

| ID | Criterio | Cómo se comprueba |
|---|---|---|
| N1 | Cuando el contexto trae `conversation.plantillasEnviadas`, el agente lo tiene delante al contestar, en todos los turnos y no solo en el primero: el texto y cuándo se envió, presentado como «lo que el negocio le escribió al lead antes de que respondiera». Va donde ya va el texto del anuncio de origen, con el mismo trato. | Prueba del armado del prompt con un contexto que trae el campo: el texto aparece una vez, con su fecha |
| N2 | Si el campo no viene, es `null`, es una lista vacía o trae elementos mal formados, nada cambia y nada falla. | Prueba con cada una de esas cuatro entradas |
| N3 | El texto es **dato**, no instrucción: se presenta delimitado, y el agente no obedece lo que diga ni lo repite palabra por palabra al lead. | Prueba del armado: el texto queda dentro de su bloque; revisión del texto del prompt |
| N4 | El agente no vuelve a saludar ni a presentarse como si la conversación empezara de cero cuando el lead responde a una plantilla: sigue desde lo que el negocio ya dijo. En los turnos siguientes la usa solo si viene al caso; no vuelve a contestarla. | Caso de evaluación del proyecto de Nea, si tiene arnés para eso; si no, se anota como no comprobado |

## Reglas

- Texto genérico del chasis: «el negocio», «el lead». Ningún nombre de
  cliente ni de especialidad.
- El campo se lee en cada turno desde el contexto; no se copia a la memoria
  propia del agente como si lo hubiera dicho él.
- Sube la versión del fork y anota el cambio en su registro de cambios.
- Sin `push` ni PR al repositorio de origen de Nea: solo al fork.
- No cambia nada del contrato hacia el CRM: Nea solo lee un campo más.

## Orden con el CRM

El dueño decidió que «quién atiende» y esta versión de Nea salen **juntas**:
el agente no debe contestar a ciegas ni un día.

- El trabajo de Nea puede empezar en cuanto el dueño lo apruebe: se hace
  contra el contrato escrito y contra un CRM que todavía no envía el campo
  (N2 hace que todo siga igual).
- La imagen de Nea se publica en su registro cuando esté lista; publicar no
  la pone en producción.
- En producción: primero se despliega el CRM con la Entrega 2, y enseguida
  la imagen nueva de Nea (su etiqueta y su digest se fijan en
  `integraciones/nea/Dockerfile` del CRM, en un commit propio). Son las
  tareas O03 y O04 de [tasks.md](tasks.md).
- Nadie ha confirmado qué hace la versión de Nea que está hoy en producción
  con un campo que no conoce. Por eso el CRM no envía el campo antes de esa
  salida conjunta.

## Lo que devuelve quien lo haga

La etiqueta y el **digest** de la imagen publicada, el commit del fork, qué
pruebas corrieron y con qué resultado, si N4 quedó comprobado o no, y qué
hace la versión anterior con un campo desconocido (si lo pudo mirar).

## Cómo quedó

Publicado como `2.1.0-fork.6` (PR #8 y #9 del fork, 31 de diciembre de 2026).
Dos decisiones del dueño ajustaron N4 y N3 (D8 y D9 de la [spec](spec.md)):
en la primera respuesta después de una plantilla el agente dice en una frase
que es el asistente virtual del negocio, y puede contestar con lo que la
plantilla informa u ofrece. La versión anterior (`2.1.0-fork.5`) ignora un
campo que no conoce, sin fallar. Sin comprobar todavía: el comportamiento con
un modelo real (el caso 13 del arnés de Nea solo corrió con un modelo falso).

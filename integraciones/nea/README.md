# Nea en Oral 10

El Compose de Coolify (`docker-compose.coolify.yml`, servicio `nea`) construye
esta carpeta: una imagen del fork [`sramzz/nea-agent`](https://github.com/sramzz/nea-agent),
fijada por digest y usada tal cual, sin parches al construir. La imagen es
pública en GHCR, así que el servidor la baja sin credenciales.

Lo que el fork agrega sobre `kevinrivm/nea-agent` vive en su código y sus
pruebas, no aquí (ver su `CHANGELOG.md`):

- **Horario del equipo en el traspaso** (068). Con `routing.staffOpen: false`,
  la herramienta `handoff` devuelve cuándo vuelve el equipo y la despedida lo
  dice antes del traspaso. Hasta Nea 2.0.2 lo aplicaba aquí
  `aplicar-horario.py` al construir; hoy es `tests/test_horario_vocero.py`
  en el fork.
- **Recordatorios de cita** (070, N1 y N2): avisa de los recordatorios al
  proponer la cita y entiende a quien contesta uno. Solo con
  `agenda.recordatorios.activos: true` en el perfil; apagados, no dice nada.
- **Confirmación de la cita** (2.1.0-fork.2): la línea fija con el día y la
  hora va primero y es la que manda; lo que el agente añade (dirección, enlace
  de Google Maps, qué traer) ahora la sigue en vez de perderse. Nada de lo que
  se conserva puede repetir la confirmación ni nombrar otro día u hora.
- **Sin horarios inventados** (2.1.0-fork.2): para un día fuera de la ventana
  de agenda, Nea le pide a la agenda los últimos días que sí tienen horarios y
  ofrece solo esos, o dice hasta cuándo se puede agendar. Una respuesta que
  ofrece un día y una hora que la agenda nunca devolvió vuelve al modelo para
  que la corrija; si insiste, el paciente recibe un «alguien te ayuda» corto y
  la conversación pasa al equipo.
- **La cita que movió el equipo** (2.1.0-fork.3): el día y la hora que manda el
  CRM valen sobre lo que Nea confirmó antes. Si una respuesta da la cita
  vigente con otro día u otra hora, también al traspasar, el modelo la corrige
  una vez; si insiste, esa frase se quita y el resto sale.
- **Servicio, quién atiende y lugar** (2.1.0-fork.4, spec 075): con
  «Agendar por doctor» encendido, Nea elige el tipo de cita de la lista del
  CRM, dice con quién es cada hora y confirma con la sede, su dirección y el
  enlace del mapa; un tipo de cita que solo agenda el equipo pasa a una
  persona. Con el interruptor apagado no cambia nada.
- **Enviar imágenes** (2.1.0-fork.4, spec 076): con la herramienta «Enviar
  imágenes» encendida en Agente, Nea le pide al CRM que mande fotos de un
  álbum. Si no sabe si llegaron, dice que lo intentó, no que las mandó.
- **El enlace de la reunión sale una sola vez** (2.1.0-fork.4).
- **Reserva el tipo de cita que dijo** (2.1.0-fork.5, spec 077): el modelo ve
  cada identificador junto a su nombre, Nea nombra el tipo de cita al ofrecer
  horas y al confirmar, y le dice al CRM qué reserva; si no coincide con lo
  ofrecido, el CRM no crea la cita y Nea vuelve a consultar.
- **Una sola pregunta para confirmar** (2.1.0-fork.5): el aviso de los
  recordatorios sale con la primera propuesta de horas.
- **Textos fijos sin trato** (2.1.0-fork.5): la confirmación, el aviso de
  recordatorios y el paso al equipo ya no dicen «tú» ni «usted».
- **`pypdf` 7.4.2** (2.1.0-fork.5): corrige una vulnerabilidad del lector de PDF.
- **Sabe qué le escribió el negocio** (2.1.0-fork.6, spec 081): cuando el CRM
  le escribe primero a una persona con una plantilla y deja la conversación
  con el agente, Nea lee ese texto en cada turno (`conversation.plantillasEnviadas`
  del contexto) y contesta desde ahí. En su primera respuesta dice en una
  frase que es el asistente virtual del negocio, sin saludar desde cero. Con
  un CRM que no envía el campo no cambia nada.

El trato (tú o usted) y las palabras que el negocio no usa los pone el tono y
las instrucciones del perfil del agente en el CRM, no la imagen.

## Actualizar la imagen

1. Publica el tag en el fork y toma su digest
   (`docker buildx imagetools inspect ghcr.io/sramzz/nea-agent:<tag>`).
2. Cambia la línea `FROM` por `ghcr.io/sramzz/nea-agent:<tag>@sha256:<digest>`.
3. Antes de desplegar, saca una copia de la base: Nea guarda sus tablas en el
   esquema `nea` de la misma base.
4. Tras desplegar, comprueba en vivo agendar, mover y el traspaso fuera de
   horario, y vuelve a correr el guion de roles y sedes de Vocero.

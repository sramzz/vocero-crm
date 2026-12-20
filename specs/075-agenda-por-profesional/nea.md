# Encargo para el proyecto Nea — profesional, servicio y lugar

[Spec 075](spec.md) · [Contrato](contracts/agenda-profesionales.md)

Este archivo es un **encargo para otro repositorio** (`sramzz/nea-agent`). Nada
de lo que dice se implementa desde Vocero. Se pega como objetivo en una sesión
del proyecto Nea.

**Decisión de diseño**: Nea sigue siendo de propósito general. No se crea un
fork para clínicas. Nea aprende tres ideas neutras —quién atiende, qué se
agenda y dónde— y todo lo específico de un negocio llega como **dato** del
CRM. Ningún texto de Nea debe decir «doctor», «paciente», «consultorio» ni
«clínica».

## Objetivo

Que Nea pueda agendar en un CRM que tiene varios profesionales y varios
servicios, sin dejar de funcionar contra un CRM que no los tiene.

## Lo que el CRM entrega (todo opcional: puede no venir)

1. `GET /api/bot/context` → `booking.agendas`: `[{ id, name, description }]`.
   Nea ya lo lee.
2. `GET /api/bot/context` → `booking.servicios`:
   `[{ id, name, description, durationMinutes, bookable, default }]`. **Nuevo.**
3. `GET /api/bot/context` → `booking.agendaHabitual`: `{ id, name } | null`.
   **Nuevo.**
4. `GET /api/bot/availability` acepta `servicioId`, `agendaId` y
   `cualquierProfesional`. Cada hora puede traer `agenda: { id, name }` y
   `lugar: { name, address, mapsUrl }`. `query.motivoVacio` explica una lista
   vacía. **Nuevo.**
5. Al reservar o mover, la respuesta puede traer `agenda`, `servicio` y
   `lugar`. **Nuevo.**

La petición de reservar **no cambia**: `conversationId` y `startUtc`.

## Cambios, por orden

1. **Cliente del CRM** (`app/crm.py`, `consultar_huecos`): ya recibe
   `agenda_id` pero no lo envía. Envíalo como `agendaId`. Añade `servicio_id`
   → `servicioId` y `cualquier_profesional` → `cualquierProfesional=true`.
   Un parámetro en `None` no se envía.
2. **Herramienta de consultar horarios** (`app/tools.py`): acepta `servicio_id`
   y `cualquier_profesional` (opcionales). Solo se describen al modelo cuando
   el contexto trae `booking.servicios`; si no, la herramienta queda como hoy.
3. **Texto de cada hora**: hoy añade « con {agenda.name}». Añade también el
   lugar **solo si las horas ofrecidas no son todas del mismo lugar**:
   « en {lugar.name}».
4. **Contexto para el modelo**: cuando venga `booking.servicios`, una sección
   corta con la lista (nombre, descripción, duración) y estas reglas, escritas
   en términos neutros:
   - elige el servicio de la lista que corresponde a lo que la persona pide;
   - si no está claro, usa el marcado como predeterminado;
   - un servicio con `bookable: false` no se agenda: pasa la conversación al
     equipo;
   - si la persona pide a alguien por su nombre, usa su `id` de
     `booking.agendas` como `agenda_id`;
   - si la persona dice que quiere algo antes y no le importa quién, repite la
     consulta con `cualquier_profesional`.
5. **`query.motivoVacio`**: `servicio_solo_personal` → traspaso;
   `profesional_no_apto` → dilo y ofrece sin `agenda_id`; `servicio_invalido`
   → vuelve a leer el contexto, no inventes un id.
6. **Confirmación**: si la respuesta de reservar trae `lugar`, la confirmación
   dice el nombre del lugar y su dirección, y comparte `mapsUrl` si existe. Si
   trae `agenda`, dice con quién es.

## Reglas

- **Genérico**: «persona», «quien atiende», «servicio», «lugar». Nunca
  vocabulario de un sector.
- **Aditivo**: contra un CRM que no manda nada de lo nuevo, el comportamiento
  es idéntico al de hoy. Pruébalo.
- **Pequeño**: sin herramientas nuevas; solo parámetros opcionales en la que
  ya existe.
- **Sin inventar**: un `servicioId` o `agendaId` solo sale de las listas del
  contexto.

## Hecho cuando

- Pruebas unitarias del cliente y de la herramienta: con y sin los campos
  nuevos.
- Una conversación de prueba contra el CRM local con la 075 encendida:
  1. «quiero una cita» → ofrece horas de la valoración y dice con quién;
  2. «quiero con {nombre}» → todas las horas son de esa persona;
  3. pide un servicio con `bookable: false` → traspasa sin ofrecer horas;
  4. confirma → el mensaje trae lugar, dirección y enlace.
- La misma conversación contra un CRM **sin** la 075: agenda como hoy.
- Imagen publicada con etiqueta nueva; el número de versión va en la O-tarea
  de Vocero que cambia la imagen de Oral 10.

## Fuera de este encargo

- Que Nea escriba por iniciativa propia para avisar de un cambio de cita: el
  despacho del CRM solo le entrega mensajes entrantes.
- Cancelar citas.

Compartir imágenes es otro encargo, que va **en la misma versión** de Nea:
[../076-banco-de-imagenes/nea.md](../076-banco-de-imagenes/nea.md).

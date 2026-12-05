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

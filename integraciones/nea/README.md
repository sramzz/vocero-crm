# Horario de atención en Nea

El Compose de Coolify construye esta imagen sobre Nea 2.0.2. La integración lleva `routing` de `GET /api/bot/context` a la herramienta `handoff`. La herramienta devuelve cuándo vuelve el equipo, en la zona del destino. Nea redacta una despedida acorde con la conversación y la envía por Vocero antes del traspaso. El CRM solo añade su aviso si el último saliente de IA del turno omitió la frase de apertura vigente.

Para validar la integración, clona `kevinrivm/nea-agent` en el tag `v2.0.2`, instala `requirements-dev.txt` en un entorno virtual y ejecuta desde la raíz de esa copia:

```sh
python /ruta/a/self-vocero/integraciones/nea/aplicar-horario.py app
cp /ruta/a/self-vocero/integraciones/nea/test_horario.py tests/test_horario_vocero.py
python -m pytest tests/test_horario_vocero.py tests/test_turn.py
```

Al actualizar la imagen base, vuelve a comprobar estas pruebas y el guion de roles y sedes de Vocero. Si cambia la implementación de Nea donde se aplica la integración, la construcción se detiene antes de crear un contenedor.

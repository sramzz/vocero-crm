# Copias de seguridad con Coolify

El horario se edita en **Coolify → aplicación → Scheduled Tasks**. La tarea corre en el contenedor `app` existente. El dump de PostgreSQL se hace con Vocero y Nea funcionando. El bucket de media y el de copias requieren tokens de objetos distintos y limitados a su bucket.

## Programar PostgreSQL

1. Instala la revisión que incluye el target `coolify` de `docker-compose.coolify.yml`. Añade las variables de ejecución `COPIAS_BUCKET_ENDPOINT`, `COPIAS_BUCKET_NAME`, `COPIAS_BUCKET_REGION`, `COPIAS_BUCKET_KEY_ID` y `COPIAS_BUCKET_SECRET`. Para R2 usa el endpoint S3 de cuenta y región `auto`. Guarda los secretos en Coolify.
2. Crea una tarea en la aplicación. Elige el contenedor `app` y un plazo compatible con el tamaño de la base. El horario predeterminado es a las 01:00, 09:00 y 17:00 de Bogotá. Usa `0 6,14,22 * * *` si el servidor de Coolify está en UTC o `0 1,9,17 * * *` si está en America/Bogota. Ejecuta:

   ```sh
   su-exec vocero flock -n /data/.vocero-copias.lock node /app/copias/ejecutar.mjs postgres
   ```

3. Prueba **Execute now**. El resultado muestra un ID y una huella. Verifica `postgres/ID/vocero.dump` y `postgres/ID/manifiesto.json` en R2. Un conjunto se considera publicado cuando ya aparece el manifiesto. Para activar la retención tras cada copia exitosa, configura `COPIAS_POSTGRES_RETENCION_HORAS` como variable de ejecución. Con `24`, se retiran los objetos de copias anteriores bajo `postgres/` después de publicar y verificar un reemplazo, si ya alcanzaron las 24 horas. Conserva la regla de cargas multipart incompletas y evita una regla de expiración independiente en ese prefijo si necesitas proteger la última copia durante un fallo.

## Restaurar PostgreSQL

Descarga el dump y su manifiesto por HTTPS con un token autorizado. Comprueba el origen, la revisión, el tamaño y SHA-256. Comprueba también la huella de los 32 bytes decodificados de la clave de cifrado que conservas fuera de R2. Prepara PostgreSQL 16 con una base nueva y vacía, un volumen nuevo y un bucket de media de prueba. Puede ser un Compose desechable en tu equipo o una instancia separada de Coolify con un UUID distinto. Deshabilita mensajería y webhooks reales antes de arrancar Vocero. Restaura en una transacción:

```sh
pg_restore --exit-on-error --single-transaction --no-owner --no-acl --dbname=BASE_DE_PRUEBA vocero.dump
```

Para recuperar los binarios, descarga `medios/ID/medios.tar.gz` y su manifiesto con el mismo procedimiento. Comprueba ambos archivos y extrae el tar en un directorio desechable. Copia el contenido de `bucket/` al bucket de prueba conservando las claves y el de `local/` al directorio de media del volumen de prueba. Conserva la `ENCRYPTION_KEY` original y los demás secretos fuera del bucket. Arranca la revisión del manifiesto contra el destino aislado con esa clave. Inicia sesión, comprueba datos y descifrado, y vuelve a abrir los enlaces de adjuntos originales usando el dominio del destino. Registra los dos IDs de copia y el resultado.

## Proteger y trasladar media

La tarea de PostgreSQL guarda referencias. La operación `medios-proteger` copia el bucket de media y el directorio local en un archivo aparte dentro del prefijo `medios/`. Ejecuta los comandos desde el terminal del contenedor `app` en Coolify, sustituyendo el argumento:

```sh
su-exec vocero flock -n /data/.vocero-copias.lock node /app/copias/ejecutar.mjs medios-inventario
su-exec vocero flock -n /data/.vocero-copias.lock node /app/copias/ejecutar.mjs medios-proteger
su-exec vocero flock -n /data/.vocero-copias.lock node /app/copias/ejecutar.mjs medios-copiar
```

Pon la instancia en una ventana sin nuevos cambios de media antes de proteger y trasladar. Configura el modo bucket, restringe el ingreso y espera que terminen los trabajos pendientes. Mantén el contenedor de operaciones disponible. Verifica la huella de `medios.tar.gz`, extrae el archivo en un directorio desechable y abre muestras de `bucket/` y `local/`. Comprueba en Vocero que los adjuntos originales funcionan. Con ese ID verificado, autoriza la limpieza:

```sh
su-exec vocero flock -n /data/.vocero-copias.lock node /app/copias/ejecutar.mjs medios-limpiar ID --confirm ID
```

El comando verifica el archivo protegido y los bytes remotos antes de limpiar. Conserva el volumen para archivos de contingencia. Repite el inventario y abre otra vez los adjuntos al terminar. Programa la protección de media por separado si corresponde y revisa el espacio temporal necesario.

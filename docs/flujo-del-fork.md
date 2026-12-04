# Desarrollo y despliegue del fork

El repositorio que usa Coolify es [sramzz/vocero-crm](https://github.com/sramzz/vocero-crm). En la copia local `self-vocero`, el remoto `vocero` apunta al fork y `main` sigue `vocero/main`. El remoto `origin` apunta a la copia secundaria, [sramzz/self-vocero](https://github.com/sramzz/self-vocero). Ejecuta `git remote -v` para comprobar los destinos.

| Entorno | Rama | Recurso |
| --- | --- | --- |
| Desarrollo local | `codex/coolify-deploy` para Oral 10 durante el prelanzamiento. Rama de trabajo desde `main` para el flujo habitual. | [localhost:3000](http://localhost:3000) |
| Staging | `main` | Coolify → RankingRebels → staging → Vocero CRM - Staging · [vocero-staging.sramzz.com](https://vocero-staging.sramzz.com) |
| Producción | `codex/coolify-deploy` | Coolify → RankingRebels → production · [Oral10](https://vocero-crm.rankingrebels.com) (recurso **Vocero CRM**) y [Tejas Trading](https://crm-tejastrading.rankingrebels.com) |

## Oral 10 antes del lanzamiento

Mientras Oral 10 esté en pruebas internas y sin clientes, trabaja desde `codex/coolify-deploy` y usa su instancia de producción en Coolify para el E2E con WhatsApp, Nea y Google Calendar/Meet. Staging es opcional para estos cambios. Al abrir a clientes, vuelve al flujo habitual de promoción desde staging.

1. Cambia a `codex/coolify-deploy` y actualízala con `git pull --ff-only vocero codex/coolify-deploy`. Desarrolla y prueba en local con datos de prueba. Antes de subir, ejecuta `pnpm typecheck && pnpm lint && pnpm test && pnpm build` y el guion E2E relevante con mocks.
2. Verifica los respaldos de Oral 10 según la [guía de copias y restauración](copias-de-seguridad.md). Comprueba en Coolify que Tejas Trading despliega manualmente, porque lee la misma rama. Sube el commit verificado con `git push vocero codex/coolify-deploy`.
3. Despliega el recurso **Vocero CRM** en **RankingRebels → production**. Comprueba el SHA en `/api/health` y prueba el recorrido afectado con cuentas y contactos de prueba. Anota el SHA y el resultado del recorrido. La promoción a Tejas Trading se decide por separado.
4. Cuando se valide el cambio en Oral 10, incorpora el commit a `main` por avance rápido si las ramas lo permiten o mediante un PR si divergen. Así el siguiente ciclo parte de una base común.

## Desarrollo local en el flujo habitual

```bash
git switch main
git pull --ff-only vocero main
git switch -c feat/mi-cambio
pnpm install --frozen-lockfile
```

Usa Node 22 como en el [Dockerfile](../Dockerfile). En una copia nueva, ejecuta `pnpm init-env`, configura `APP_BASE_URL=http://localhost:3000` y cambia el host de `DATABASE_URL` de `postgres` a `127.0.0.1`, conservando la contraseña generada. Inicia PostgreSQL 16 con `docker compose -f docker-compose.dev.yml up -d postgres`. Si esta copia ya tiene el clúster local de Homebrew en `tmp/vocero-postgres`, inicia ese clúster con `pg_ctl -D tmp/vocero-postgres -l tmp/vocero-postgres.log -w start` usando el `pg_ctl` de PostgreSQL 16. Usa un solo servidor en el puerto 5432.

Ejecuta `pnpm db:migrate`, `pnpm doctor` y `pnpm dev --hostname localhost`. Comprueba que `/api/health` devuelve `ok: true`. Usa datos de prueba y activa `AGENDA=on` en el `.env` local si el cambio lo requiere.

Antes de abrir el PR, ejecuta `pnpm typecheck && pnpm lint && pnpm test && pnpm build` y verifica el flujo que cambiaste. Sube tu rama con `git push -u vocero feat/mi-cambio` y abre el PR contra `main` en el fork.

## Staging

Después del merge, despliega manualmente **Vocero CRM - Staging**. Usa `/docker-compose.coolify.yml`, PostgreSQL y almacenamiento propios, credenciales separadas y datos de prueba. Confirma en el historial de Coolify el SHA desplegado, revisa que `/api/health` responda HTTP 200 con `ok: true` y `mediaWritable: true`, y prueba la funcionalidad nueva. Registra el SHA que pasó las pruebas.

## Producción

1. Cuando el responsable apruebe la versión, verifica el último dump de PostgreSQL, la copia de media y la disponibilidad de los secretos de esa instancia, en especial `ENCRYPTION_KEY`. Sigue la [guía de copias y restauración](copias-de-seguridad.md).
2. Avanza `codex/coolify-deploy` al SHA exacto aprobado en staging. Usa avance rápido para conservar ese SHA. Si las ramas divergen, integra primero los cambios de la rama de producción en `main` mediante un PR y valida en staging el nuevo SHA.
3. Despliega manualmente en Coolify la instancia aprobada. Comprueba el SHA que devuelve su `/api/health`, que conserva sus volúmenes y que funciona el flujo afectado. Oral10 y Tejas Trading comparten rama. Cada una tiene su propio despliegue, base, secretos y banderas.
4. Vocero aplica las migraciones al arrancar. Si hay que volver a una versión anterior, comprueba su compatibilidad con la base migrada. Revertir la imagen por sí solo deja las migraciones aplicadas.

Consulta los dos SHA de GitHub con `git ls-remote --heads vocero main codex/coolify-deploy`. Después de promover el último `main`, ambas ramas deben mostrar el mismo SHA. Consulta `/api/health` de cada instancia para saber qué versión está ejecutando.

Si actualizas la copia secundaria, avanza `origin/main` al mismo commit mediante un push normal. GitHub contiene el código y los guiones de operación. Coolify y R2 conservan la configuración y los datos de cada instancia. La [guía de instalación en Coolify](coolify-self-hosting.md) explica cómo crear recursos y diagnosticar el despliegue.

# Configurar guardado permanente de KAVORA en Render Free

KAVORA utiliza Upstash Redis (NoSQL, no PostgreSQL) para conservar los datos entre reinicios.

1. Crea una cuenta gratuita en https://upstash.com/ y crea una base de datos Redis.
2. En la página de la base de datos, copia `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` (credenciales REST, no TCP).
3. En Render, abre el Web Service de KAVORA → Environment.
4. Añade `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN`. Opcional: `KAVORA_REDIS_PREFIX=kavora`.
5. Guarda y espera el redeploy.
6. Visita `https://TU-SERVICIO.onrender.com/health`. Debe aparecer `"persistence":"upstash-redis-snapshot"`.

No publiques el token ni lo pongas en GitHub. Configura Redis antes de crear cuentas o comprar artículos. Si `/health` muestra `local-sqlite-ephemeral`, el guardado permanente todavía no está activo.

Nota técnica: SQLite se conserva como motor embebido temporal para no reescribir todas las operaciones actuales; Redis es el almacenamiento externo permanente NoSQL. No se crea ni se necesita un servidor SQL. Los archivos individuales subidos al sistema de blobs tienen un límite de 5 MB.

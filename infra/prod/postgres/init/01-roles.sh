#!/usr/bin/env bash
# PostgreSQL rollari va ruxsatlari (least privilege).
# - Birinchi ishga tushishda docker-entrypoint avtomatik bajaradi.
# - Idempotent: parollarni almashtirish yoki ruxsatlarni tiklash uchun qayta ishga tushirish mumkin:
#     docker compose exec postgres bash /docker-entrypoint-initdb.d/01-roles.sh
set -euo pipefail

SECRETS_DIR="${SECRETS_DIR:-/run/secrets}"
DB_NAME="${POSTGRES_DB:-zornavo}"

read_secret() {
  local f="${SECRETS_DIR}/$1"
  if [[ ! -s "$f" ]]; then
    echo "01-roles.sh: secret '$1' topilmadi yoki bo'sh" >&2
    exit 1
  fi
  tr -d '\r\n' <"$f"
}

psql -v ON_ERROR_STOP=1 --no-psqlrc --username "${POSTGRES_USER:-postgres}" --dbname "$DB_NAME" \
  -v db_name="$DB_NAME" \
  -v migrator_pw="$(read_secret pg_migrator_password)" \
  -v app_pw="$(read_secret pg_app_password)" \
  -v readonly_pw="$(read_secret pg_readonly_password)" \
  -v backup_pw="$(read_secret pg_backup_password)" \
  -v exporter_pw="$(read_secret pg_exporter_password)" \
  -v pgbouncer_pw="$(read_secret pg_pgbouncer_auth_password)" <<'SQL'
\set QUIET on

-- 1. Rollar (mavjud bo'lmasa yaratiladi)
SELECT format('CREATE ROLE %I LOGIN', r)
FROM unnest(ARRAY['zornavo_migrator','zornavo_app','zornavo_readonly','zornavo_backup',
                  'zornavo_exporter','pgbouncer_auth']) AS r
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r)
\gexec

ALTER ROLE zornavo_migrator WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'migrator_pw';
ALTER ROLE zornavo_app      WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'app_pw';
ALTER ROLE zornavo_readonly WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'readonly_pw';
ALTER ROLE zornavo_backup   WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'backup_pw';
ALTER ROLE zornavo_exporter WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'exporter_pw';
ALTER ROLE pgbouncer_auth   WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'pgbouncer_pw';

-- Sessiya cheklovlari: ilova so'rovlari cheksiz osilib qolmasin.
ALTER ROLE zornavo_app      SET statement_timeout = '30s';
ALTER ROLE zornavo_app      SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE zornavo_readonly SET statement_timeout = '5min';
ALTER ROLE zornavo_readonly SET default_transaction_read_only = on;
ALTER ROLE zornavo_migrator SET lock_timeout = '15s';
ALTER ROLE zornavo_migrator SET statement_timeout = '0';

-- 2. Baza va sxema egasi — migrator. PUBLIC'dan ortiqcha huquqlar olinadi.
SELECT format('ALTER DATABASE %I OWNER TO zornavo_migrator', :'db_name') \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'db_name') \gexec
SELECT format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO zornavo_app, zornavo_readonly, zornavo_backup, zornavo_exporter, pgbouncer_auth', :'db_name') \gexec
SELECT format('GRANT CONNECT, CREATE, TEMPORARY ON DATABASE %I TO zornavo_migrator', :'db_name') \gexec

ALTER SCHEMA public OWNER TO zornavo_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO zornavo_app, zornavo_readonly;

-- 3. Mavjud obyektlarga ruxsat (qayta ishga tushirilganda ham to'g'ri bo'lishi uchun)
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO zornavo_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO zornavo_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO zornavo_app;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO zornavo_readonly;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO zornavo_readonly;

-- 4. Kelajakdagi obyektlar (migrator yaratadigan jadvallar) uchun avtomatik ruxsat
ALTER DEFAULT PRIVILEGES FOR ROLE zornavo_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO zornavo_app;
ALTER DEFAULT PRIVILEGES FOR ROLE zornavo_migrator IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO zornavo_app;
ALTER DEFAULT PRIVILEGES FOR ROLE zornavo_migrator IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO zornavo_app;
ALTER DEFAULT PRIVILEGES FOR ROLE zornavo_migrator IN SCHEMA public
  GRANT SELECT ON TABLES TO zornavo_readonly;
ALTER DEFAULT PRIVILEGES FOR ROLE zornavo_migrator IN SCHEMA public
  GRANT SELECT ON SEQUENCES TO zornavo_readonly;

-- 5. Monitoring va backup
GRANT pg_monitor TO zornavo_exporter;
GRANT pg_monitor TO zornavo_backup;
-- Haftalik mantiqiy dump (logical-dump.sh, pg_dump) uchun barcha jadvallarni o'qish (yozish huquqi yo'q).
GRANT pg_read_all_data TO zornavo_backup;
GRANT EXECUTE ON FUNCTION pg_backup_start(text, boolean) TO zornavo_backup;
GRANT EXECUTE ON FUNCTION pg_backup_stop(boolean) TO zornavo_backup;
GRANT EXECUTE ON FUNCTION pg_switch_wal() TO zornavo_backup;
GRANT EXECUTE ON FUNCTION pg_create_restore_point(text) TO zornavo_backup;
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

-- 6. PgBouncer auth_query: faqat superuser bo'lmagan va login huquqli rollar uchun xesh qaytaradi.
CREATE SCHEMA IF NOT EXISTS pgbouncer AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA pgbouncer FROM PUBLIC;
GRANT USAGE ON SCHEMA pgbouncer TO pgbouncer_auth;
CREATE OR REPLACE FUNCTION pgbouncer.get_auth(p_usename text)
RETURNS TABLE (usename name, passwd text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $fn$
  SELECT s.usename, s.passwd
  FROM pg_catalog.pg_shadow s
  WHERE s.usename = p_usename
    AND NOT s.usesuper
    AND s.usename NOT IN ('pgbouncer_auth', 'zornavo_backup');
$fn$;
REVOKE ALL ON FUNCTION pgbouncer.get_auth(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pgbouncer.get_auth(text) TO pgbouncer_auth;
SQL

echo "01-roles.sh: rollar va ruxsatlar tayyor (${DB_NAME})"

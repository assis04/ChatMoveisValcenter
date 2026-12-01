#!/usr/bin/env bash
# Prepara o groups_db no Postgres da VPS: banco, role groups_app, migracao e a
# GROUPS_DB_URL (sops + apps/web/.env.production). Nao reinicia nada.
# Idempotente: se a GROUPS_DB_URL ja existe, NAO troca a senha.
# A senha nunca e impressa; vai pro Postgres por stdin.
set -euo pipefail
umask 077

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE="$ROOT/apps/web/.env.production"
ENC_FILE="$ROOT/secrets/web.enc.yaml"
SQL_FILE="$ROOT/infra/groups-db/0001_group_templates.sql"
PG=chatcenter_postgres

psql_admin() { # psql_admin <banco>  (SQL por stdin)
  docker exec -i "$PG" sh -c 'exec psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$1"' sh "$1"
}

for f in "$ENV_FILE" "$ENC_FILE" "$SQL_FILE"; do
  [ -f "$f" ] || { echo "FALTA o arquivo $f - nada foi alterado"; exit 1; }
done
command -v sops >/dev/null || { echo "sops nao encontrado - nada foi alterado"; exit 1; }
sops -d "$ENC_FILE" >/dev/null || { echo "sops nao abre $ENC_FILE - nada foi alterado"; exit 1; }

psql_admin postgres <<'SQL'
SELECT 'CREATE ROLE groups_app' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'groups_app') \gexec
ALTER ROLE groups_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 10;
SELECT 'CREATE DATABASE groups_db' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'groups_db') \gexec
REVOKE ALL ON DATABASE groups_db FROM PUBLIC;
GRANT CONNECT ON DATABASE groups_db TO groups_app;
SQL
echo "banco e role: OK"

psql_admin groups_db < "$SQL_FILE"
echo "migracao: OK"

if grep -q '^GROUPS_DB_URL=.' "$ENV_FILE"; then
  echo "GROUPS_DB_URL ja existe: senha mantida"
else
  PW="$(openssl rand -hex 24)"
  URL="postgres://groups_app:${PW}@postgres:5432/groups_db"
  psql_admin postgres <<SQL
ALTER ROLE groups_app PASSWORD '${PW}';
SQL
  sops --set "[\"GROUPS_DB_URL\"] \"${URL}\"" "$ENC_FILE"
  # Garante quebra de linha no fim antes de acrescentar.
  [ -z "$(tail -c1 "$ENV_FILE")" ] || echo >> "$ENV_FILE"
  printf 'GROUPS_DB_URL=%s\n' "$URL" >> "$ENV_FILE"
  unset PW URL
  echo "GROUPS_DB_URL gravada: OK"
fi

[ "$(sops -d --extract '["GROUPS_DB_URL"]' "$ENC_FILE" | tr -d '\n' | sha256sum)" = \
  "$(grep '^GROUPS_DB_URL=' "$ENV_FILE" | head -1 | cut -d= -f2- | tr -d '\n' | sha256sum)" ] \
  && echo "segredo do sops confere com o .env: OK" \
  || { echo "ATENCAO: sops e .env.production NAO conferem"; exit 1; }
grep -q 'GROUPS_DB_URL: ENC\[' "$ENC_FILE" && echo "criptografado no repositorio: OK" \
  || { echo "ATENCAO: GROUPS_DB_URL nao esta criptografada - NAO faca commit"; exit 1; }
echo "SETUP_OK"

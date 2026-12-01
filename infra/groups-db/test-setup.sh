#!/usr/bin/env bash
# So para o CI: roda o setup.sh de verdade contra um Postgres, com `docker` e
# `sops` simulados. Espera PGPASSWORD e um Postgres em localhost:5432.
set -euo pipefail
cd "$(dirname "$0")/../.."

[ -n "${CI:-}" ] || { echo "este teste sobrescreve arquivos: so roda no CI"; exit 1; }

BIN="$(mktemp -d)"
cat > "$BIN/docker" <<'STUB'
#!/usr/bin/env bash
# docker exec -i chatcenter_postgres <comando...>
shift 3
export POSTGRES_USER=postgres PGHOST=localhost
exec "$@"
STUB
cat > "$BIN/sops" <<'STUB'
#!/usr/bin/env bash
STORE="${SOPS_STUB_STORE:?}"
case "$1" in
  --set) printf '%s' "$2" | sed -E 's/^\["GROUPS_DB_URL"\] "(.*)"$/\1/' > "$STORE"
         echo 'GROUPS_DB_URL: ENC[stub]' >> "$3" ;;
  -d) if [ "$2" = "--extract" ]; then cat "$STORE"; else echo ok; fi ;;
  *) exit 9 ;;
esac
STUB
chmod +x "$BIN/docker" "$BIN/sops"
export PATH="$BIN:$PATH" SOPS_STUB_STORE="$BIN/store"

ENV_FILE=apps/web/.env.production
printf 'EXISTENTE=1' > "$ENV_FILE" # sem quebra de linha no fim, de proposito

OUT="$(bash infra/groups-db/setup.sh)"
echo "$OUT"
grep -q '^SETUP_OK$' <<< "$OUT"
grep -qx 'EXISTENTE=1' "$ENV_FILE"
[ "$(grep -c '^GROUPS_DB_URL=' "$ENV_FILE")" = 1 ]

URL="$(grep '^GROUPS_DB_URL=' "$ENV_FILE" | cut -d= -f2-)"
PW="$(sed -E 's#.*groups_app:([^@]+)@.*#\1#' <<< "$URL")"
[ "${#PW}" = 48 ]
! grep -q "$PW" <<< "$OUT" || { echo "FALHOU: a senha apareceu na saida"; exit 1; }

PGPASSWORD="$PW" psql -h localhost -U groups_app -d groups_db -tAc 'select count(*) from group_templates'

echo "== segunda vez: nao pode trocar a senha"
bash infra/groups-db/setup.sh | grep 'senha mantida'
[ "$(grep -c '^GROUPS_DB_URL=' "$ENV_FILE")" = 1 ]
PGPASSWORD="$PW" psql -h localhost -U groups_app -d groups_db -tAc 'select 1' > /dev/null

echo "== outra role nao entra no groups_db"
psql -h localhost -U postgres -q -c "create role outro login password 'outro'"
if PGPASSWORD=outro psql -h localhost -U outro -d groups_db -c 'select 1' 2> /dev/null; then
  echo "FALHOU: outra role entrou no groups_db"; exit 1
fi

# Deixa so a linha do banco para o passo seguinte do CI.
printf 'GROUPS_DB_URL=%s\n' "$URL" > "$ENV_FILE"
echo "TEST_SETUP_OK"

#!/usr/bin/env bash
# Start a fixture-only PostgreSQL cluster and run a command in its environment.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
state=${SHUTTLE_LOCAL_STATE:-/workspace/.shuttle-local}
port=55432
if [[ "$(node -p 'process.versions.node.split(".")[0]')" != 22 ]]; then
  pinned=/workspace/.shuttle-tools/node22/node-v22.23.5-linux-x64/bin
  [[ -x "$pinned/node" ]] || { echo 'Select Node 22 first.' >&2; exit 1; }
  export PATH="$pinned:$PATH"
fi
pg_root=/workspace/.meridian-setup/pg/usr
if [[ -x "$pg_root/lib/postgresql/17/bin/initdb" ]]; then
  export PATH="$pg_root/lib/postgresql/17/bin:$PATH"
  export LD_LIBRARY_PATH="$pg_root/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
else
  export PATH="$(pg_config --bindir):$PATH"
fi
for key in "${!RAILWAY_@}" "${!SHOPIFY_@}" "${!ETSY_@}" "${!META_@}" "${!GEMINI_@}" "${!JUDGEME_@}"; do unset "$key"; done
unset PGSERVICE PGSERVICEFILE PGOPTIONS
mkdir -p "$state" "$state/socket"
[[ -f "$state/db-password" ]] || openssl rand -hex 32 > "$state/db-password"
if [[ ! -f "$state/db/PG_VERSION" ]]; then
  initdb -D "$state/db" --username=shuttle --pwfile="$state/db-password" --auth-local=trust --auth-host=scram-sha-256 --no-locale -E UTF8 >/dev/null
fi
if [[ ! -s "$state/db/server.crt" ]]; then
  openssl req -x509 -newkey rsa:3072 -noenc -keyout "$state/db/server.key" -out "$state/db/server.crt" -days 365 -subj '/CN=localhost' -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' >/dev/null 2>&1
  chmod 600 "$state/db/server.key"
fi
export PGHOST="$state/socket" PGPORT="$port" PGUSER=shuttle PGDATABASE=postgres
if ! pg_isready -q; then
  pg_ctl -D "$state/db" -l "$state/postgres.log" -o "-h 127.0.0.1 -p $port -k $state/socket -c ssl=on" -w start >/dev/null
fi
[[ "$(psql -AtX -c 'show data_directory')" == "$state/db" ]] || { echo 'Unexpected database cluster' >&2; exit 1; }
if [[ "$(psql -AtX -c "select count(*) from pg_database where datname='shuttle_dev'")" != 1 ]]; then createdb shuttle_dev; fi
export DATABASE_URL="postgresql://shuttle:$(cat "$state/db-password")@127.0.0.1:$port/shuttle_dev?sslmode=require&sslaccept=strict&sslcert=$state/db/server.crt"
export DISABLE_SCHEDULER=true SHUTTLE_FIXTURES=true SHUTTLE_LOCAL_STATE="$state"
export PORT=${SHUTTLE_LOCAL_PORT:-5317} HOST=127.0.0.1
export ORIGIN="http://localhost:$PORT" PUBLIC_APP_URL="http://localhost:$PORT"
export npm_config_cache="$state/npm-cache"
[[ -s "$state/login-password" ]] || openssl rand -hex 18 > "$state/login-password"
[[ -s "$state/session-secret" ]] || openssl rand -hex 32 > "$state/session-secret"
export ADMIN_USERNAME=shuttle-local SESSION_SECRET="$(cat "$state/session-secret")"
if [[ -d node_modules/bcryptjs ]]; then
  [[ -s "$state/login-hash" ]] || node -e 'const f=require("node:fs"); f.writeFileSync(process.argv[2],require("bcryptjs").hashSync(f.readFileSync(process.argv[1],"utf8").trim(),10),{mode:0o600})' "$state/login-password" "$state/login-hash"
  export ADMIN_PASSWORD_HASH="$(cat "$state/login-hash")"
else
  unset ADMIN_PASSWORD_HASH
fi
if (( $# == 0 )); then set -- npm run dev -- --host 127.0.0.1 --port "$PORT" --strictPort; fi
exec "$@"

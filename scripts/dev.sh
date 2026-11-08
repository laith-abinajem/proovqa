#!/usr/bin/env bash
# One command for local development:
#   docker stack -> wait for Postgres -> migrations -> browsers -> API + dashboard, the worker, and the website
# The API and the scan worker run as two processes, each restarted after a crash, so a scan that
# breaks the browser can never leave the dashboard or the scanner down.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)'; then
  echo "Proov needs Node 20 or newer (this shell has $(node -v)) — e.g. nvm use 22" >&2
  exit 1
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "• created .env from .env.example"
fi

echo "• starting docker stack (postgres, storage, mailpit)…"
docker compose up -d postgres storage mailpit

echo -n "• waiting for postgres"
for _ in $(seq 1 60); do
  if docker exec proov_postgres pg_isready -U proov >/dev/null 2>&1; then echo " ✓"; break; fi
  echo -n "."; sleep 1
done

set -a; . ./.env; set +a

# The S3 gateway answers only after its master and volume servers are up; starting the API
# earlier made the first screenshot requests fail.
echo -n "• waiting for storage"
for _ in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "${S3_ENDPOINT:-http://localhost:9102}/" || true)
  if [ "$code" != "000" ]; then echo " ✓"; break; fi
  echo -n "."; sleep 1
done

echo "• applying database migrations…"
pnpm --filter @proov/db db:migrate

# Always asked: Playwright downloads only what this version is missing (a folder named "chromium"
# from an older version is not the one it needs).
echo "• checking the browsers for the checks (Chromium; WebKit = Safari's engine; Firefox)…"
pnpm --filter @proov/browser install-browser

echo "• building the dashboard…"
pnpm --filter @proov/web build >/dev/null

# Runs a command again 2 s after it stops on its own (a crash); Ctrl+C stops everything.
supervise() {
  local name=$1
  shift
  while true; do
    "$@" && return 0
    echo "• ${name} stopped (exit $?) — starting it again in 2 s" >&2
    sleep 2
  done
}
trap 'trap - INT TERM; kill 0' INT TERM

echo "• starting API + dashboard on http://localhost:${API_PORT:-3001}, the scan worker, and the website on http://localhost:${SITE_PORT:-3003}"
EMBEDDED_WORKER=false supervise "API" pnpm --filter @proov/api start &
supervise "worker" pnpm --filter @proov/worker start &
supervise "website" pnpm --filter @proov/marketing start &
wait

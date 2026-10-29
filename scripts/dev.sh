#!/usr/bin/env bash
# One command for local development:
#   docker stack -> wait for Postgres -> migrations -> Chromium -> API + dashboard (+ worker)
set -euo pipefail
cd "$(dirname "$0")/.."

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

if [ ! -d "${HOME}/.cache/ms-playwright" ] || ! ls "${HOME}/.cache/ms-playwright" | grep -q chromium || ! ls "${HOME}/.cache/ms-playwright" | grep -q firefox || ! ls "${HOME}/.cache/ms-playwright" | grep -q webkit; then
  echo "• installing the browsers for the checks (Chromium; WebKit = Safari's engine; Firefox)…"
  pnpm --filter @proov/browser install-browser
fi

echo "• building the dashboard…"
pnpm --filter @proov/web build >/dev/null

echo "• starting API + dashboard on http://localhost:${API_PORT:-3001}"
exec pnpm --filter @proov/api start

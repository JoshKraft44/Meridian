#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
bash bin/shuttle-local.sh npm ci --include=dev --no-audit --no-fund
bash bin/shuttle-local.sh npm exec -- prisma generate
bash bin/shuttle-local.sh npm exec -- prisma db push --skip-generate
bash bin/shuttle-local.sh npm run check
bash bin/shuttle-local.sh npm run build

#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

node -e 'if (Number(process.versions.node.split(".")[0]) < 22) throw new Error("Node 22 or newer is required")'
export DISABLE_SCHEDULER=true
npm ci --include=dev
npx prisma generate
npm run check
npm run build

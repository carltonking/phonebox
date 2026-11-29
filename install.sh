#!/usr/bin/env bash
# Install and start Phonebox agent dashboard.
# Usage: ./install.sh            start in this window
#        ./install.sh --login    start now, and again whenever you log in
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 20 or newer is required."
  echo "Install it from https://nodejs.org (the LTS button) and run this again."
  exit 1
fi

major="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$major" -lt 20 ]; then
  echo "Node.js 20 or newer is required. This machine has $(node -v)."
  exit 1
fi

echo "Installing Phonebox (agent dashboard)…"
npm install
node scripts/icon.mjs >/dev/null
npm run build
node node_modules/tsx/dist/cli.mjs scripts/install-claude-hooks.ts

if [ "${1:-}" = "--login" ]; then
  node scripts/login-item.mjs install
  exit 0
fi

echo
echo "Starting Phonebox. Leave this window open."
exec npm start

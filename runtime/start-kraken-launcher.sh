#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  Kraken Launcher needs Node.js 20 or newer to run locally."
  echo "  Download it free from https://nodejs.org/ and run this script again."
  echo ""
  exit 1
fi

exec node launcher-server.mjs "$@"

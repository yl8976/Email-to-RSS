#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
if [[ -e wrangler.toml || -e wrangler.json || -e wrangler.jsonc ]]; then
  echo "Found an existing Worker config. For updates, use npm ci and npm run deploy. Setup only runs on a fresh clone." >&2
  exit 1
fi
node -e 'if (Number(process.versions.node.split(".")[0]) < 24) throw Error("Use Node.js 24 or newer.")'
npm ci
npx wrangler whoami --json >/dev/null
read -r -p "Domain for the new installation, e.g. news.example.org: " domain
node scripts/install.mjs "$domain"

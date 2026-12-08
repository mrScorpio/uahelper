#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
frontend_dir="$(cd -- "$script_dir/../frontend" && pwd)"

cd "$frontend_dir"
export API_BACKEND_URL="${API_BACKEND_URL:-http://localhost:22222}"
if [[ ! -d node_modules ]]; then
  npm install
fi
npm run dev

#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"
PORT="${PORT:-3000}"
OUTPUT_DIR="$PROJECT_DIR/dist"
DEPLOYMENT_FILE="/home/runner/work/_temp/omgithub-web/deployment-output.json"

# Install and build only when this project declares a Node build.
if [[ -f "$PROJECT_DIR/package.json" ]]; then
  if [[ -f "$PROJECT_DIR/package-lock.json" ]]; then
    /usr/bin/time -p npm ci
  elif [[ -f "$PROJECT_DIR/yarn.lock" ]] && command -v yarn >/dev/null 2>&1; then
    /usr/bin/time -p yarn install --frozen-lockfile
  elif [[ -f "$PROJECT_DIR/pnpm-lock.yaml" ]] && command -v pnpm >/dev/null 2>&1; then
    /usr/bin/time -p pnpm install --frozen-lockfile
  else
    /usr/bin/time -p npm install
  fi
  if node -e "const p=require('./package.json');process.exit(p.scripts&&p.scripts.build?0:1)"; then
    /usr/bin/time -p npm run build
  fi
fi

# Build the provided static entry point into the self-contained deployment directory.
if [[ ! -f "$PROJECT_DIR/package.json" && -f "$PROJECT_DIR/index.html" ]]; then
  /usr/bin/time -p mkdir -p "$OUTPUT_DIR"
  /usr/bin/time -p cp "$PROJECT_DIR/index.html" "$OUTPUT_DIR/index.html"
fi
if [[ ! -f "$OUTPUT_DIR/index.html" ]]; then
  echo "No built static index.html found in $OUTPUT_DIR" >&2
  exit 1
fi

/usr/bin/time -p mkdir -p "$(dirname "$DEPLOYMENT_FILE")"
/usr/bin/time -p node -e 'const fs=require("node:fs");fs.writeFileSync(process.argv[1],JSON.stringify({project:process.argv[2],directory:process.argv[3]},null,2)+"\n")' "$DEPLOYMENT_FILE" "$PROJECT_DIR" "$OUTPUT_DIR"
echo "Serving $OUTPUT_DIR on 0.0.0.0:$PORT"
exec /usr/bin/time -p python3 -m http.server "$PORT" --bind 0.0.0.0 --directory "$OUTPUT_DIR"

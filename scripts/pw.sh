#!/bin/bash
# Runs the repo's Playwright suite (or part of it) from a worktree on a port of your choice, so parallel runs never
# fight over the repo's fixed port 5173. Usage: pw.sh <worktree> <port> [playwright test args...]
# Git Bash prints /c/Users/...; Node on Windows needs C:/Users/..., which pwd -W gives. Other shells have no -W.
root="$(cd "$1" && { pwd -W 2>/dev/null || pwd; })" || exit 1; port="$2"; shift 2
if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then echo "pw.sh: port $port is busy"; exit 1; fi
cfg="$root/apps/web/.audit/pw.port.config.ts"; mkdir -p "$(dirname "$cfg")"
cat > "$cfg" <<EOF
import base from '../playwright.config';
const url = 'http://localhost:$port' + new URL(base.use!.baseURL!).pathname;
export default {
  ...base,
  testDir: '$root/apps/web/e2e',
  outputDir: '$root/apps/web/.audit/test-results',
  use: { ...base.use, baseURL: url, proxy: { ...base.use!.proxy!, server: 'http://localhost:$port' } },
  webServer: { ...base.webServer, cwd: '$root/apps/web', command: 'pnpm exec vite --port $port --strictPort', url },
};
EOF
cd "$root/apps/web" && CI=1 timeout 900 pnpm exec playwright test --config .audit/pw.port.config.ts --reporter=list "$@"

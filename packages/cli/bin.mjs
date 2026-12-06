#!/usr/bin/env node
// The Lecture Pipeline imports Markdown prompts (`?raw`) and JSON, which plain Node cannot load, so Vite loads it.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const env = join(import.meta.dirname, '..', '..', '.env');
if (existsSync(env)) process.loadEnvFile(env);

const vite = await createServer({
  configFile: false,
  root: import.meta.dirname,
  appType: 'custom',
  logLevel: 'error',
  server: { middlewareMode: true, ws: false },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { main } = await vite.ssrLoadModule('/src/main.ts');
  process.exitCode = await main(process.argv.slice(2), process.env);
} finally {
  await vite.close();
}

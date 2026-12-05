import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JobFile } from '@synapse/pipelines';
import { it } from 'vitest';
import { claimTable } from './run.ts';

// No model calls: JOB=jobs/heme-metabolism.job.json pnpm --filter @synapse/evals claims
const here = dirname(fileURLToPath(import.meta.url));

it('lists the Claims of a Job file, for writing seeded errors', () => {
  if (!process.env.JOB) throw new Error('Name a Job file under evals/: JOB=jobs/heme-metabolism.job.json pnpm --filter @synapse/evals claims');
  const path = resolve(here, process.env.JOB);
  const file = JobFile.parse(JSON.parse(readFileSync(path, 'utf8')));
  const out = path.replace(/(\.job)?\.json$/, '.claims.md');
  writeFileSync(out, claimTable(file.job));
  console.log(`Claims written to ${out}`);
});

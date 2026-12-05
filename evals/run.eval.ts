import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GatewayError, PRESETS, createGateway } from '@synapse/ai';
import { JobFile, LectureJob } from '@synapse/pipelines';
import { it } from 'vitest';
import { connectionsFromEnv, runLectureSet, runSeededSet, writtenBy } from './run.ts';
import { lectureScorecard, seededScorecard } from './score.ts';
import { EvalSet } from './sets.ts';

// Live and paid: SET=cvs-ep1 PRESET=balanced pnpm --filter @synapse/evals eval (evals/README.md).
const here = dirname(fileURLToPath(import.meta.url));
const json = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

it('runs one eval set against one Preset and writes its scorecard', async () => {
  const name = process.env.SET;
  if (!name) throw new Error('Name a set from evals/sets: SET=cvs-ep1 PRESET=balanced pnpm --filter @synapse/evals eval');
  const preset = PRESETS.find((p) => p.id === (process.env.PRESET ?? 'balanced'));
  if (!preset) throw new Error(`No Preset ${process.env.PRESET}. Pick one of: ${PRESETS.map((p) => p.id).join(', ')}.`);
  const env = join(here, '..', '.env');
  if (existsSync(env)) process.loadEnvFile(env);
  const connections = connectionsFromEnv(process.env);
  const set = EvalSet.parse(json(join(here, 'sets', `${name}.json`)));
  const date = new Date().toISOString().slice(0, 10);

  const run = async (): Promise<string> => {
    if (set.kind === 'lecture') {
      // Saved after every window, so a run that stops resumes instead of paying for the transcript again.
      const resume = join(here, '.runs', `${name}-${preset.id}.json`);
      mkdirSync(dirname(resume), { recursive: true });
      const saved = existsSync(resume) ? LectureJob.parse(json(resume)) : undefined;
      const result = await runLectureSet(set, createGateway({ connections, roles: preset.roles, fallbacks: preset.fallbacks }), {
        ...(saved ? { saved } : {}),
        save: async (job) => writeFileSync(resume, JSON.stringify(job)),
        progress: (text) => console.log(text),
      });
      return lectureScorecard(set, { preset: preset.name, models: result.models, date, tokens: result.tokens }, result.score);
    }
    const file = JobFile.parse(json(join(here, set.jobFile)));
    const runs = await runSeededSet(set, file, preset, (roles) => createGateway({ connections, roles, fallbacks: preset.fallbacks }));
    return seededScorecard(set, { preset: preset.name, writtenBy: writtenBy(file.job), date }, runs);
  };

  const card = await run().catch((error: unknown) => {
    // The gateway's message names the Studio's AI connections screen; an eval reads its keys from .env.
    if (error instanceof GatewayError && error.problem === 'missing-key') {
      throw new Error(`${error.message} For evals, put the key in .env (bash scripts/wizard-keys.sh writes it).`);
    }
    throw error;
  });
  const out = join(here, 'results', `${date}-${name}-${preset.id}.md`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, card);
  console.log(`Scorecard written to ${out}`);
});

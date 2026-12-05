import { defineConfig } from 'vitest/config';

// Live runs and the claim list, started by hand only (evals/README.md). CI never runs these: a live run costs money.
export default defineConfig({ test: { include: ['*.eval.ts'], testTimeout: 4 * 3_600_000 } });

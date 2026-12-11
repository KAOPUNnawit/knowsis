import type { GenerateRequest } from '@knowsis/ai';
import { expect } from 'vitest';

/** The rule as a writer reads it, spelled out here so that a prompt that loses it fails a test. */
export const RULE_AS_WRITTEN = 'One fact per line: never put " · " between facts. Write a product or a compound unit with × or an unspaced dot, as in "HR × SV" or "mg·kg⁻¹".';

/** Every request a gateway got for these tasks carried the rule in its system prompt, and at least one was made. */
export function expectRule(calls: GenerateRequest<unknown>[], ...tasks: string[]) {
  for (const task of tasks) {
    const sent = calls.filter((c) => c.task === task);
    expect(sent.length, `no ${task} request was made`).toBeGreaterThan(0);
    for (const call of sent) expect(call.system, `${task} system prompt`).toContain(RULE_AS_WRITTEN);
  }
}

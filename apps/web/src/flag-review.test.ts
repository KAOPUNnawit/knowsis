import type { Flag } from '@knowsis/core';
import type { CheckedVerdict } from '@knowsis/factcheck';
import { describe, expect, it, vi } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import FlagReview from './components/FlagReview.vue';

vi.mock('./jobs.ts', () => ({ fileUrl: async () => undefined }));
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });

const claim = { id: 't1.s1.b2', text: 'Lead inhibits ALA dehydratase.', citations: [], outsideKnowledge: false };
const flag: Flag = { id: 'flag-t1.s1.b2', origin: 'verifier', severity: 'high', kind: 'uncertain', message: 'Topic 1: ...', claimId: claim.id };

/** The decision panel of the Review screen for one verifier Flag, as the browser first shows it. */
const panel = (verdict: CheckedVerdict) =>
  renderToString(
    createSSRApp({
      render: () =>
        h(FlagReview, {
          flags: [flag], reviews: [], verdicts: [verdict], claims: new Map([[claim.id, { claim, label: 'Topic 1' }]]),
          rawText: () => undefined, where: () => 'Topic 1', cited: () => undefined, decide: async () => {}, editHint: '', noun: 'handout',
          selected: flag.id,
        }),
    }),
  );

describe('the Review panel of a verifier Flag (#181)', () => {
  it('names the model that checked the Claim blind', async () => {
    const html = await panel({ claimId: claim.id, verdict: 'uncertain', model: 'google:gemini-4-carbon', rationale: 'The slide is blurred.', quote: null, fix: null });
    expect(html).toContain('Verifier · Gemini 4 Carbon');
    expect(html).toContain('Checked blind');
  });

  it('says that no model checked a Claim no model of another family could check', async () => {
    const html = await panel({ claimId: claim.id, verdict: 'uncertain', model: 'none', rationale: 'No model from another family could check this; a person must.', quote: null, fix: null });
    expect(html).toContain('Not checked by any model');
    expect(html).toContain('No model from another family could check this; a person must.');
    expect(html).not.toContain('Verifier ·');
    expect(html).not.toContain('Checked blind');
  });

  it('says that no model checked a Claim the verifier returned no Verdict for, though asked twice (#245)', async () => {
    const html = await panel({ claimId: claim.id, verdict: 'uncertain', model: 'google:gemini-4-carbon', rationale: 'The verifier returned no verdict for this claim.', quote: null, fix: null });
    expect(html).toContain('Not checked by any model');
    expect(html).toContain('The verifier returned no verdict for this claim.');
    expect(html).not.toContain('Verifier ·');
    expect(html).not.toContain('Checked blind');
  });
});

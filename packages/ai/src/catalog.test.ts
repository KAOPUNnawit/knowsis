import { describe, expect, it } from 'vitest';
import { MODELS, listCost } from './catalog.ts';

const priced = MODELS.filter((m) => m.price && m.provider !== 'local' && m.provider !== 'companion');
const [a, b] = [priced[0]!, priced[1]!];
const line = (m: { provider: string; id: string }, input: number, output: number) => ({ model: `${m.provider}:${m.id}`, tokens: { input, output } });

describe('the list cost of a Job log', () => {
  it('adds each priced call at the catalog price per million tokens', () => {
    const { usd, unpriced } = listCost([line(a, 1_000_000, 500_000), line(b, 200_000, 100_000)]);
    expect(usd).toBeCloseTo(a.price![0] + a.price![1] / 2 + (b.price![0] * 0.2 + b.price![1] * 0.1));
    expect(unpriced).toEqual([]);
  });

  it('costs nothing for a model on the computer or the Companion', () => {
    expect(listCost([{ model: 'local:llama3', tokens: { input: 5_000_000, output: 5_000_000 } }, { model: 'companion:whisper', tokens: { input: 1, output: 1 } }])).toEqual({ usd: 0, unpriced: [] });
  });

  it('names a model with no price once and adds nothing for it', () => {
    const mystery = { model: 'openai:no-such-model', tokens: { input: 1000, output: 1000 } };
    expect(listCost([mystery, mystery, line(a, 1_000_000, 0)])).toEqual({ usd: a.price![0], unpriced: ['openai:no-such-model'] });
  });

  it('skips lines without tokens', () => {
    expect(listCost([{ model: `${a.provider}:${a.id}` }, {}])).toEqual({ usd: 0, unpriced: [] });
  });
});

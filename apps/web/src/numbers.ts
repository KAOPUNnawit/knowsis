import type { jobNumbers } from '@knowsis/pipelines';

/** The one line a finished Job shows: what it took, in the words of the issue. */
export function numbersLine({ ms, checked, flags, cost }: ReturnType<typeof jobNumbers>): string {
  const price = cost.usd < 0.01 ? 'under $0.01' : `about $${cost.usd.toFixed(2)}`;
  return [
    ms === undefined ? undefined : ms < 60_000 ? 'Made in under a minute' : `Made in ${Math.round(ms / 60_000)} min`,
    checked === undefined ? undefined : `${checked} ${checked === 1 ? 'claim' : 'claims'} checked`,
    flags === 0 ? 'no Flags' : `${flags} ${flags === 1 ? 'Flag' : 'Flags'}`,
    cost.unpriced.length ? `cost unknown for ${cost.unpriced.join(', ')}` : cost.usd === 0 ? 'no model cost' : `${price} at list prices`,
  ]
    .filter(Boolean)
    .join(' · ');
}

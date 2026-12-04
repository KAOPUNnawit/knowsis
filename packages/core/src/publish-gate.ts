import type { Flag, Review } from './schemas.ts';

export type GateResult = { ok: true } | { ok: false; blocking: Flag[] };

/** The Publish gate (ADR 0004): nothing is published while a high-severity Flag has no Review. */
export function checkPublishGate(flags: readonly Flag[], reviews: readonly Review[]): GateResult {
  const reviewed = new Set(reviews.map((review) => review.flagId));
  const blocking = flags.filter((flag) => flag.severity === 'high' && !reviewed.has(flag.id));
  return blocking.length === 0 ? { ok: true } : { ok: false, blocking };
}

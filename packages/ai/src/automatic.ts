import { Role } from '@knowsis/core';
import { type ModelChoice, type ModelInfo, PRESETS, type ProviderId, type Roles, canRead, familyOf } from './catalog.ts';

/** ADR 0004: shown when the verifier shares the writer's family. */
export const SAME_FAMILY_WARNING = 'Checks use the same family as the writer. Add a second key for a stronger check.';

type Check = { sameFamily: false } | { sameFamily: true; warning: string };

/** Automatic's answer. A Role nothing connected can fill is named in `missing`, never defaulted. */
export type Automatic = Check &
  ({ complete: true; roles: Roles } | { complete: false; roles: Partial<Roles>; missing: readonly [Role, ...Role[]] });

/** Claude, then GPT, then Gemini, then what runs on the computer. A Record, so a new provider must be ranked. */
const RANK: Record<ProviderId, number> = { anthropic: 0, openai: 1, google: 2, local: 3, companion: 4, openrouter: 5 };

/** What a model must read to fill a Role. */
const NEEDS: Partial<Record<Role, ModelInfo['inputs'][number]>> = { transcriber: 'audio', vision: 'image' };

// The Presets are the source of truth for which model of a provider fills a Role. Balanced comes first
// so a person gets the everyday model, and the rest follow in file order.
const ORDERED_PRESETS = [...PRESETS].sort((a, b) => Number(b.id === 'balanced') - Number(a.id === 'balanced'));

function presetChoice(role: Role, provider: ProviderId): ModelChoice | undefined {
  return ORDERED_PRESETS.flatMap((p) => [p.roles[role], p.fallbacks[role]]).find((c) => c?.provider === provider);
}

/** A provider's model for a Role: the Presets' pick, else its writer, if it can do what the Role needs. */
function candidate(role: Role, provider: ProviderId): ModelChoice | undefined {
  const choice = presetChoice(role, provider) ?? presetChoice('writer', provider);
  const need = NEEDS[role];
  return choice && (!need || canRead(choice, need)) ? choice : undefined;
}

export function automaticRoles(connected: ReadonlySet<ProviderId>): Automatic {
  const ranked = [...connected].sort((a, b) => RANK[a] - RANK[b]);
  const options = (role: Role) => ranked.flatMap((p) => candidate(role, p) ?? []);

  const roles: Partial<Roles> = {};
  for (const role of Role.options) {
    const pick = options(role)[0];
    if (pick) roles[role] = pick;
  }
  const writer = roles.writer;
  const other = writer && options('verifier').find((c) => familyOf(c) !== familyOf(writer));
  if (other) roles.verifier = other;

  const missing = Role.options.filter((role) => !roles[role]);
  const check: Check =
    writer && roles.verifier && familyOf(writer) === familyOf(roles.verifier)
      ? { sameFamily: true, warning: SAME_FAMILY_WARNING }
      : { sameFamily: false };
  const [first, ...rest] = missing;
  return first ? { ...check, complete: false, roles, missing: [first, ...rest] } : { ...check, complete: true, roles: roles as Roles };
}

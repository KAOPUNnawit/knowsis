import { Role } from '@knowsis/core';
import { type ProviderId, type Roles } from './catalog.ts';

/** ADR 0004: shown when the verifier shares the writer's family. */
export const SAME_FAMILY_WARNING = 'Checks use the same family as the writer. Add a second key for a stronger check.';

type Check = { sameFamily: false } | { sameFamily: true; warning: string };

/** Automatic's answer. A Role nothing connected can fill is named in `missing`, never defaulted. */
export type Automatic = Check &
  ({ complete: true; roles: Roles } | { complete: false; roles: Partial<Roles>; missing: readonly [Role, ...Role[]] });

export function automaticRoles(_connected: ReadonlySet<ProviderId>): Automatic {
  const [first, ...rest] = Role.options;
  return { sameFamily: false, complete: false, roles: {}, missing: [first, ...rest] };
}

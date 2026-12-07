import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

// Files whose names start with _ are not Vercel Functions, so this one is shared by the functions beside it.

/** Who a session belongs to. Judges are the only role for now; Docchula members come later (docs/plans). */
export type Session = { role: 'judge'; exp: number };

const NAME = 'knowsis_session';
const HOURS = 12;
// Only Knowsis's own functions read the cookie, and pages never can.
const ATTRIBUTES = 'Path=/api; HttpOnly; Secure; SameSite=Lax';

const mac = (payload: string, secret: string) => createHmac('sha256', secret).update(payload).digest('base64url');
const digest = (text: string) => createHash('sha256').update(text).digest();

/** Compares two strings in constant time, whatever their lengths. */
export const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/** A Set-Cookie value that holds the role and an expiry 12 hours out, signed with the secret. */
export function issue(role: Session['role'], secret: string): string {
  const payload = Buffer.from(JSON.stringify({ role, exp: Date.now() + HOURS * 3_600_000 })).toString('base64url');
  return `${NAME}=${payload}.${mac(payload, secret)}; ${ATTRIBUTES}; Max-Age=${HOURS * 3600}`;
}

export const CLEARED = `${NAME}=; ${ATTRIBUTES}; Max-Age=0`;

/** The request's session, when its cookie carries a valid signature and has not expired. */
export function sessionOf(request: Request, secret: string | undefined): Session | undefined {
  const cookie = request.headers.get('cookie')?.split(/;\s*/).find((c) => c.startsWith(`${NAME}=`));
  const [payload, signature] = cookie?.slice(NAME.length + 1).split('.') ?? [];
  if (!secret || !payload || !signature || !same(signature, mac(payload, secret))) return undefined;
  // The signature proves Knowsis wrote this payload, so its shape is known.
  const session = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Session;
  return session.exp > Date.now() ? session : undefined;
}

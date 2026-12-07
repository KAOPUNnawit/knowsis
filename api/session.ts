import { CLEARED, issue, same, sessionOf } from './_session.js';

/** Signs a judge in with the access code the owner hands out (env JUDGE_CODE). */
export async function POST(request: Request): Promise<Response> {
  const { JUDGE_CODE, SESSION_SECRET } = process.env;
  if (!JUDGE_CODE || !SESSION_SECRET) return Response.json({ error: 'Judge mode is not set up on this site.' }, { status: 503 });
  const { code } = ((await request.json().catch(() => null)) ?? {}) as { code?: unknown };
  if (typeof code !== 'string' || !same(code.trim(), JUDGE_CODE.trim())) {
    return Response.json({ error: 'That judge code is not right.' }, { status: 401 });
  }
  return Response.json({ role: 'judge' }, { headers: { 'set-cookie': issue('judge', SESSION_SECRET) } });
}

/** The session's role, or 401. The Studio also learns from this that judge mode exists here. */
export async function GET(request: Request): Promise<Response> {
  const session = sessionOf(request, process.env.SESSION_SECRET);
  return session ? Response.json({ role: session.role }) : Response.json({ error: 'Not signed in.' }, { status: 401 });
}

export function DELETE(): Response {
  return new Response(null, { status: 204, headers: { 'set-cookie': CLEARED } });
}

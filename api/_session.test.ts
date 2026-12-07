import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DELETE, GET, POST } from './session.js';

const SESSION_URL = 'https://knowsis.vercel.app/api/session';
const signIn = (code: unknown) => POST(new Request(SESSION_URL, { method: 'POST', body: JSON.stringify({ code }) }));
const ask = (cookie?: string) => GET(new Request(SESSION_URL, cookie ? { headers: { cookie } } : {}));
/** The cookie a browser would send back: the name=value part of Set-Cookie. */
const cookieOf = (response: Response) => response.headers.get('set-cookie')?.split(';')[0] ?? '';

beforeEach(() => {
  vi.stubEnv('JUDGE_CODE', 'pitch-2026');
  vi.stubEnv('SESSION_SECRET', 'a-long-random-secret');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('judge session', () => {
  it('signs in with the judge code and answers the role for the next 12 hours', async () => {
    const response = await signIn('pitch-2026');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ role: 'judge' });
    const setCookie = response.headers.get('set-cookie') ?? '';
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/api', 'Max-Age=43200']) expect(setCookie).toContain(part);

    const answer = await ask(cookieOf(response));
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ role: 'judge' });
  });

  it('refuses a wrong code and sets no cookie', async () => {
    for (const code of ['pitch-2025', '', 'pitch-2026x', 42]) {
      const response = await signIn(code);
      expect(response.status).toBe(401);
      expect(response.headers.get('set-cookie')).toBeNull();
    }
  });

  it('answers 401 without a cookie, after 12 hours, and for a cookie someone changed', async () => {
    vi.useFakeTimers();
    const cookie = cookieOf(await signIn('pitch-2026'));
    const [name, value] = cookie.split('=') as [string, string];
    const [payload, mac] = value.split('.') as [string, string];
    const longer = Buffer.from(JSON.stringify({ role: 'judge', exp: Date.now() + 365 * 86_400_000 })).toString('base64url');

    expect((await ask()).status).toBe(401);
    expect((await ask(`${name}=${longer}.${mac}`)).status).toBe(401);
    expect((await ask(`${name}=${payload}.${mac.slice(0, -2)}xx`)).status).toBe(401);
    expect((await ask(`${name}=${payload}`)).status).toBe(401);
    vi.stubEnv('SESSION_SECRET', 'another-secret');
    expect((await ask(cookie)).status).toBe(401);
    vi.stubEnv('SESSION_SECRET', 'a-long-random-secret');

    vi.advanceTimersByTime(12 * 3_600_000 - 1);
    expect((await ask(cookie)).status).toBe(200);
    vi.advanceTimersByTime(1);
    expect((await ask(cookie)).status).toBe(401);
  });

  it('signs out by clearing the cookie', async () => {
    const response = DELETE();
    expect(response.status).toBe(204);
    expect(response.headers.get('set-cookie')).toMatch(/^knowsis_session=;.*Max-Age=0/);
  });

  it('refuses to sign anyone in while the code or the secret is not set', async () => {
    vi.stubEnv('SESSION_SECRET', '');
    expect((await signIn('pitch-2026')).status).toBe(503);
    vi.stubEnv('SESSION_SECRET', 'a-long-random-secret');
    vi.stubEnv('JUDGE_CODE', '');
    expect((await signIn('')).status).toBe(503);
  });
});

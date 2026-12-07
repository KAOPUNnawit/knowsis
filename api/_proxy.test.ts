import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as anthropic } from './anthropic/messages.js';
import { POST as gemini } from './gemini.js';
import { POST as signIn } from './session.js';

const SITE = 'https://knowsis.vercel.app';
const OWNER = { anthropic: 'sk-ant-owner-1111', google: 'AIza-owner-2222' };
const PROMPT = 'Slides 1–3 of a lecture on heme';

type Sent = { url: string; headers: Record<string, string>; body: string };
let sent: Sent[];
let reply: () => Response;
let logged: string[];

beforeEach(() => {
  vi.stubEnv('JUDGE_CODE', 'pitch-2026');
  vi.stubEnv('SESSION_SECRET', 'a-long-random-secret');
  vi.stubEnv('ANTHROPIC_API_KEY', OWNER.anthropic);
  vi.stubEnv('GEMINI_API_KEY', OWNER.google);
  sent = [];
  reply = () => Response.json({ ok: true });
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    sent.push({ url: input, headers: Object.fromEntries(new Headers(init.headers).entries()), body: String(init.body) });
    return reply();
  });
  logged = [];
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => void logged.push(args.join(' ')));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function judgeCookie() {
  const response = await signIn(new Request(`${SITE}/api/session`, { method: 'POST', body: JSON.stringify({ code: 'pitch-2026' }) }));
  return response.headers.get('set-cookie')!.split(';')[0]!;
}

/** What the AI SDK sends from the browser in judge mode, plus what any browser adds. */
const browserHeaders = (cookie: string | undefined, key: Record<string, string>) => ({
  ...(cookie ? { cookie } : {}),
  origin: SITE,
  'content-type': 'application/json',
  'user-agent': 'Mozilla/5.0',
  ...key,
});

async function toClaude(model: string, cookie?: string) {
  const headers = { ...browserHeaders(cookie, { 'x-api-key': 'hosted' }), 'anthropic-version': '2023-06-01', 'anthropic-beta': 'server-side-fallback-2026-07-01' };
  const body = JSON.stringify({ model, messages: [{ role: 'user', content: PROMPT }] });
  return anthropic(new Request(`${SITE}/api/anthropic/messages`, { method: 'POST', headers, body }));
}

async function toGemini(path: string, cookie?: string) {
  const body = JSON.stringify({ contents: [{ role: 'user', parts: [{ text: PROMPT }] }] });
  return gemini(new Request(`${SITE}/api/gemini/${path}`, { method: 'POST', headers: browserHeaders(cookie, { 'x-goog-api-key': 'hosted' }), body }));
}

describe('Claude proxy', () => {
  it('answers 401 without a judge session and sends nothing on', async () => {
    expect((await toClaude('claude-sonnet-5-5')).status).toBe(401);
    expect((await toClaude('claude-sonnet-5-5', 'knowsis_session=forged.value')).status).toBe(401);
    expect(sent).toHaveLength(0);
  });

  it('answers 400 for a model outside the judge Preset and sends nothing on', async () => {
    const response = await toClaude('claude-opus-5-5', await judgeCookie());
    expect(response.status).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it('sends a new request with Knowsis’s key and only the headers Anthropic needs', async () => {
    const response = await toClaude('claude-sonnet-5-5', await judgeCookie());

    expect(response.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe('https://api.anthropic.com/v1/messages');
    expect(sent[0]!.headers).toEqual({
      'x-api-key': OWNER.anthropic,
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'server-side-fallback-2026-07-01',
      'content-type': 'application/json',
    });
    expect(JSON.parse(sent[0]!.body)).toEqual({ model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: PROMPT }] });
  });

  it('streams the reply back with its status, and logs role, model, status and time but never the body', async () => {
    reply = () =>
      new Response(new Blob(['event: message_start\n\n', 'data: {"type":"message_stop"}\n\n']).stream(), {
        status: 529,
        headers: { 'content-type': 'text/event-stream', 'set-cookie': 'upstream=1', 'retry-after': '7' },
      });
    const response = await toClaude('claude-haiku-5-5', await judgeCookie());

    expect(response.status).toBe(529);
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    expect(response.headers.get('retry-after')).toBe('7');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await response.text()).toBe('event: message_start\n\ndata: {"type":"message_stop"}\n\n');
    expect(logged).toHaveLength(1);
    expect(JSON.parse(logged[0]!)).toMatchObject({ role: 'judge', model: 'claude-haiku-5-5', status: 529, ms: expect.any(Number) });
    expect(logged[0]).not.toContain(PROMPT);
    expect(logged[0]).not.toContain(OWNER.anthropic);
  });

  it('sends Anthropic the model it checked, even when the body names two', async () => {
    const body = '{"model":"claude-opus-5-5","max_tokens":10,"model":"claude-sonnet-5-5"}';
    const headers = { cookie: await judgeCookie(), 'content-type': 'application/json' };
    await anthropic(new Request(`${SITE}/api/anthropic/messages`, { method: 'POST', headers, body }));
    expect(sent.map((s) => s.body)).toEqual(['{"model":"claude-sonnet-5-5","max_tokens":10}']);
  });

  it('says plainly when the owner has not added a key yet', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    const response = await toClaude('claude-sonnet-5-5', await judgeCookie());
    expect(response.status).toBe(503);
    expect(sent).toHaveLength(0);
  });
});

describe('Gemini proxy', () => {
  it('answers 401 without a judge session, and 400 for another model or path', async () => {
    expect((await toGemini('models/gemini-4-hydrogen:generateContent')).status).toBe(401);
    const cookie = await judgeCookie();
    expect((await toGemini('models/gemini-4-carbon:generateContent', cookie)).status).toBe(400);
    expect((await toGemini('files', cookie)).status).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it('sends a new request with Knowsis’s key, for plain and streamed answers', async () => {
    const cookie = await judgeCookie();
    await toGemini('models/gemini-4-hydrogen:generateContent', cookie);
    await toGemini('models/gemini-3.5-flash-lite:streamGenerateContent', cookie);

    expect(sent.map((s) => s.url)).toEqual([
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse',
    ]);
    for (const s of sent) expect(s.headers).toEqual({ 'x-goog-api-key': OWNER.google, 'content-type': 'application/json' });
    expect(JSON.parse(sent[0]!.body).contents[0].parts[0].text).toBe(PROMPT);
  });

  it('reads the path from the rewrite’s query as well', async () => {
    const response = await gemini(
      new Request(`${SITE}/api/gemini?path=${encodeURIComponent('models/gemini-4-neon:generateContent')}`, {
        method: 'POST',
        headers: browserHeaders(await judgeCookie(), {}),
        body: '{}',
      }),
    );
    expect(response.status).toBe(200);
    expect(sent[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent');
  });
});

it('runs every model of the Balanced Preset, the one judge mode uses', async () => {
  const presets = JSON.parse(readFileSync(new URL('../packages/ai/src/presets.json', import.meta.url), 'utf8')) as Array<{
    id: string;
    roles: Record<string, { provider: string; model: string }>;
    fallbacks: Record<string, { provider: string; model: string }>;
  }>;
  const balanced = presets.find((p) => p.id === 'balanced')!;
  const cookie = await judgeCookie();
  for (const { provider, model } of [...Object.values(balanced.roles), ...Object.values(balanced.fallbacks)]) {
    const response = provider === 'anthropic' ? await toClaude(model, cookie) : await toGemini(`models/${model}:generateContent`, cookie);
    expect(response.status, `${provider} ${model}`).toBe(200);
  }
});

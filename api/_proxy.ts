import { sessionOf } from './_session.js';

/** What judge mode may spend Knowsis's keys on: the models of the Balanced Preset and its fallbacks. */
const PROVIDERS = {
  anthropic: { env: 'ANTHROPIC_API_KEY', header: 'x-api-key', models: ['claude-sonnet-5-5', 'claude-haiku-5-5'] },
  google: { env: 'GEMINI_API_KEY', header: 'x-goog-api-key', models: ['gemini-4-hydrogen', 'gemini-4-neon', 'gemini-3.5-flash-lite'] },
} as const;
export const JUDGE_MODELS = { anthropic: PROVIDERS.anthropic.models, google: PROVIDERS.google.models };

// The only browser headers a provider needs. The Origin, the cookie and the browser's placeholder key stay behind.
const PASSED = ['content-type', 'anthropic-version', 'anthropic-beta'];
const RETURNED = ['content-type', 'retry-after'];

const refuse = (status: number, message: string) => Response.json({ error: { message } }, { status });

/**
 * Sends a judge's model request on as a new request with Knowsis's key, and streams the reply back. Anthropic asks a
 * server that passes on a browser's call to build a new request: a forwarded Origin marks it as a browser's.
 */
export async function relay(
  request: Request,
  upstream: { provider: keyof typeof PROVIDERS; model: string | undefined; url: string; body: string },
): Promise<Response> {
  const started = Date.now();
  const session = sessionOf(request, process.env.SESSION_SECRET);
  if (!session) return refuse(401, 'Judge mode has ended on this device. Enter the judge code again in AI connections.');
  const { env, header, models } = PROVIDERS[upstream.provider];
  const { model, url, body } = upstream;
  if (!model || !(models as readonly string[]).includes(model)) return refuse(400, `Judge mode does not run ${model ?? 'that model'}.`);
  const key = process.env[env];
  if (!key) return refuse(503, 'Judge mode is not set up for this provider yet.');

  const headers = new Headers({ [header]: key });
  for (const name of PASSED) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const reply = await fetch(url, { method: 'POST', headers, body }).catch(() => undefined);
  // Never the body: it holds the person's lecture.
  console.log(JSON.stringify({ role: session.role, model, status: reply?.status ?? 'unreachable', ms: Date.now() - started }));
  if (!reply) return refuse(502, 'Knowsis could not reach the provider. Try again in a minute.');
  const returned = new Headers();
  for (const name of RETURNED) {
    const value = reply.headers.get(name);
    if (value) returned.set(name, value);
  }
  return new Response(reply.body, { status: reply.status, headers: returned });
}

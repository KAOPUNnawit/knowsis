import { relay } from './_proxy.js';

// The AI SDK's Google provider, with its baseURL at /api/gemini, calls these two methods for text; vercel.json rewrites
// every /api/gemini/* path here and also passes the path in ?path=.
const METHOD = /models\/([\w.-]+):(generateContent|streamGenerateContent)\b/;

/** Gemini's generateContent API for judge mode. */
export async function POST(request: Request): Promise<Response> {
  const address = new URL(request.url);
  let path = '';
  try {
    path = decodeURIComponent(`${address.pathname}?${address.searchParams.get('path') ?? ''}`);
  } catch {
    // A malformed address names no model, so the allowlist refuses it.
  }
  const parsed = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  // Tools (search grounding is billed per prompt), cached content and a model named in the body reach past the model
  // the path names; the Studio sends none of them.
  const beyond = !parsed || ['tools', 'toolConfig', 'cachedContent', 'model'].some((key) => key in parsed);
  const [, named, method] = METHOD.exec(path) ?? [];
  const model = beyond ? undefined : named;
  const query = method === 'streamGenerateContent' ? '?alt=sse' : '';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${named}:${method}${query}`;
  return relay(request, { provider: 'google', model, url, body: JSON.stringify(parsed) });
}

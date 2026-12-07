import { relay } from './_proxy.js';

// The AI SDK's Google provider, with its baseURL at /api/gemini, calls these two methods for text; vercel.json rewrites
// every /api/gemini/* path here and also passes the path in ?path=.
const METHOD = /models\/([\w.-]+):(generateContent|streamGenerateContent)\b/;

/** Gemini's generateContent API for judge mode. */
export async function POST(request: Request): Promise<Response> {
  const [, model, method] = METHOD.exec(decodeURIComponent(request.url)) ?? [];
  const query = method === 'streamGenerateContent' ? '?alt=sse' : '';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:${method}${query}`;
  return relay(request, { provider: 'google', model, url, body: await request.text() });
}

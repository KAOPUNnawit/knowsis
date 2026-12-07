import { relay } from '../_proxy.js';

/** Claude's Messages API for judge mode, where the AI SDK's baseURL is /api/anthropic. */
export async function POST(request: Request): Promise<Response> {
  const parsed = (await request.json().catch(() => null)) as { model?: unknown } | null;
  const model = typeof parsed?.model === 'string' ? parsed.model : undefined;
  // The parsed body goes on, not the raw text, so Anthropic reads the model the allowlist checked.
  return relay(request, { provider: 'anthropic', model, url: 'https://api.anthropic.com/v1/messages', body: JSON.stringify(parsed) });
}

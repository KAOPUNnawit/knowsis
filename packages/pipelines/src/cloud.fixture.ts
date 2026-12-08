import { type Gateway, PRESETS, createGateway } from '@knowsis/ai';

export const GOOGLE = 'generativelanguage.googleapis.com';
// Replies as each provider's API sends them, so the real gateway picks every model and falls back on a refusal.
const claudeSays = (data: unknown) => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: JSON.stringify(data) }],
  stop_reason: 'end_turn', stop_details: null, usage: { input_tokens: 10, output_tokens: 5 },
});
const claudeRefuses = { ...claudeSays(''), content: [], stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'bio', explanation: 'Declined.' } };
const geminiSays = (data: unknown) => ({
  candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(data) }] }, finishReason: 'STOP' }],
  usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
});

/** Whether a request body is the verifier's: the fact-check's rules open with "You check". */
export const checking = (body: string) => body.includes('You check');
/** The Claim ids a verifier request names. */
export const claimsIn = (body: string) => [...body.matchAll(/- claim ([\w.-]+)/g)].map((m) => m[1]!);
/** A verifier's answer that supports every Claim it was sent. */
export const supportedIn = (body: string) => ({ verdicts: claimsIn(body).map((claim) => ({ claim, verdict: 'supported', rationale: 'The page states it.', quote: null, fix: null })) });

/**
 * The real gateway with the Best Preset (Claude writes, Gemini checks) over a fake `fetch`: Claude declines each request
 * `declines` picks, so Gemini, the writer's fallback, answers it; every other request gets `reply(body)`. `sent` lists
 * each request as its host and body.
 */
export function bestCloud(reply: (body: string) => unknown, declines: (body: string) => boolean = () => false): { gateway: Gateway; sent: Array<{ host: string; body: string }> } {
  const best = PRESETS.find((p) => p.id === 'best')!;
  const sent: Array<{ host: string; body: string }> = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const host = new URL(input instanceof Request ? input.url : String(input)).host;
    const body = String(init?.body);
    sent.push({ host, body });
    const answer = host === GOOGLE ? geminiSays(reply(body)) : declines(body) ? claudeRefuses : claudeSays(reply(body));
    return new Response(JSON.stringify(answer), { headers: { 'content-type': 'application/json' } });
  };
  const gateway = createGateway({ connections: { anthropic: { apiKey: 'sk-ant-test' }, google: { apiKey: 'AIza-test' } }, roles: best.roles, fallbacks: best.fallbacks, fetch });
  return { gateway, sent };
}

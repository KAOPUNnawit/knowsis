import { generateText } from 'ai';
import type { Connections, ProviderId } from './catalog.ts';
import { GatewayError, type Problem, explain, languageModel, ollamaContext, widenContext } from './gateway.ts';

export type ConnectionTest =
  | { ok: true; model: string; ms: number; models?: string[] }
  | { ok: false; problem: Problem; message: string; models?: string[] };

// The cheapest current model per provider, so a test costs a fraction of a cent.
const PROBE_MODEL = {
  anthropic: 'claude-haiku-5-5',
  google: 'gemini-3.5-flash-lite',
  openai: 'gpt-6-luna',
  openrouter: 'openai/gpt-6-luna',
} as const;

/** The ChatGPT plan is not tested with a request: its sign-in is the Companion's, and a test would spend the plan. */
export type TestableProvider = Exclude<ProviderId, 'companion' | 'chatgpt'>;

/** Sends one tiny request through a Connection and reports which model answered, or why it failed. */
export async function testConnection(
  provider: TestableProvider,
  connections: Connections,
  options: { fetch?: typeof globalThis.fetch; prefer?: string } = {},
): Promise<ConnectionTest> {
  const started = Date.now();
  let model: string;
  let models: string[] | undefined;
  if (provider === 'local') {
    const listed = await listLocalModels(connections, options.fetch);
    if (!listed.ok) return listed;
    models = listed.models;
    model = options.prefer && models.includes(options.prefer) ? options.prefer : models[0]!;
  } else {
    model = PROBE_MODEL[provider];
  }
  const choice = { provider, model };
  try {
    const result = await generateText({
      model: languageModel(choice, connections, options.fetch),
      prompt: 'Reply with the single word OK.',
      maxOutputTokens: 64,
      maxRetries: 0,
    });
    const context = provider === 'local' ? await ollamaContext(connections.local!.baseURL, model, options.fetch) : undefined;
    if (context && context < MIN_CONTEXT) {
      return { ok: false, problem: 'small-context', message: `${model} answered, but Ollama reads only ${context.toLocaleString('en')} tokens at a time, too few for a lecture. ${widenContext(context)}`, ...(models ? { models } : {}) };
    }
    return { ok: true, model: result.response.modelId || model, ms: Date.now() - started, ...(models ? { models } : {}) };
  } catch (error) {
    const { problem, message } = explain(error, choice);
    return { ok: false, problem, message };
  }
}

// What widenContext asks for: the text of a long lecture runs past 16,000 tokens.
const MIN_CONTEXT = 32_768;

async function listLocalModels(
  connections: Connections,
  fetch: typeof globalThis.fetch = globalThis.fetch,
): Promise<{ ok: true; models: string[] } | { ok: false; problem: Problem; message: string }> {
  const baseURL = connections.local?.baseURL;
  if (!baseURL) return { ok: false, problem: 'missing-key', message: 'Enter the address of your model server first.' };
  try {
    const response = await fetch(`${baseURL.replace(/\/+$/, '')}/models`);
    if (!response.ok) throw new Error(String(response.status));
    const body = (await response.json()) as { data?: Array<{ id?: unknown }> };
    const models = (body.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === 'string');
    if (models.length === 0) {
      return {
        ok: false,
        problem: 'no-model',
        message: 'The server is running but has no models yet. In a terminal, run: ollama pull gpt-oss:20b',
      };
    }
    return { ok: true, models };
  } catch (error) {
    const { problem, message } = explain(error instanceof GatewayError ? error : new TypeError('fetch failed'), {
      provider: 'local',
      model: '',
    });
    return { ok: false, problem, message };
  }
}

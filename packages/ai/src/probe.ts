import { generateText } from 'ai';
import type { Connections, ProviderId } from './catalog.ts';
import { GatewayError, type Problem, WIDEN_CONTEXT, explain, languageModel } from './gateway.ts';

export type ConnectionTest =
  | { ok: true; model: string; ms: number; models?: string[] }
  | { ok: false; problem: Problem; message: string };

// The cheapest current model per provider, so a test costs a fraction of a cent.
const PROBE_MODEL = {
  anthropic: 'claude-haiku-5-5',
  google: 'gemini-3.5-flash-lite',
  openai: 'gpt-6-luna',
  openrouter: 'openai/gpt-6-luna',
} as const;

export type TestableProvider = Exclude<ProviderId, 'companion'>;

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
      return { ok: false, problem: 'small-context', message: `${model} answered, but Ollama reads only ${context.toLocaleString('en')} tokens at a time, too few for a lecture. ${WIDEN_CONTEXT}` };
    }
    return { ok: true, model: result.response.modelId || model, ms: Date.now() - started, ...(models ? { models } : {}) };
  } catch (error) {
    const { problem, message } = explain(error, choice);
    return { ok: false, problem, message };
  }
}

// A lecture's plan with its rules, or a topic's pages, run past 8,000 tokens.
const MIN_CONTEXT = 16_384;

/** How many tokens Ollama reads at a time with the model it has just loaded. Other servers do not say, and refuse a prompt too long for them. */
async function ollamaContext(baseURL: string, model: string, fetch: typeof globalThis.fetch = globalThis.fetch): Promise<number | undefined> {
  try {
    const { models } = (await (await fetch(new URL('/api/ps', baseURL))).json()) as { models: Array<{ name: string; context_length?: number }> };
    return models.find((m) => m.name === model)?.context_length;
  } catch {
    return undefined;
  }
}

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

import { generateText } from 'ai';
import { type Connections, PRESETS, type ProviderId } from './catalog.ts';
import { type Problem, explain, languageModel, ollamaContext, widenContext, widerContext } from './gateway.ts';

export type ConnectionTest =
  | { ok: true; model: string; ms: number; models?: string[] }
  | { ok: false; problem: Problem; message: string; models?: string[]; context?: number };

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
      return { ok: false, problem: 'small-context', message: `${model} answered, but Ollama reads only ${context.toLocaleString('en')} tokens at a time, too few for a lecture. ${widenContext(context)}`, context, ...(models ? { models } : {}) };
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
  const url = `${baseURL.replace(/\/+$/, '')}/models`;
  const refuses = {
    ok: false as const,
    problem: 'not-allowed' as const,
    message: "A model server is running at that address, but it does not let this page talk to it. For Ollama, add this page's address to OLLAMA_ORIGINS and start Ollama again.",
  };
  try {
    const response = await fetch(url);
    // Ollama answers 403 to a page whose address OLLAMA_ORIGINS does not name.
    if (response.status === 403) return refuses;
    if (!response.ok) throw new Error(String(response.status));
    const body = (await response.json()) as { data?: Array<{ id?: unknown }> };
    const models = (body.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === 'string');
    if (models.length === 0) {
      return { ok: false, problem: 'no-model', message: 'The server is running but has no models yet. Download one, then test again.' };
    }
    return { ok: true, models };
  } catch {
    // A browser hides a refusal as a failed request. A request that asks to read nothing is answered by any server
    // that is up, so it tells a server that refuses this page from an address where nothing listens.
    if (await fetch(url, { mode: 'no-cors' }).then(() => true, () => false)) return refuses;
    return {
      ok: false,
      problem: 'not-running',
      message: 'No model server answered at that address. Install Ollama and start it, or start the server you use. If your browser asks whether this page may reach your local network, allow it.',
    };
  }
}

export interface SetupStep {
  text: string;
  link?: { href: string; text: string };
  /** Lines to copy: commands for a terminal, and on Linux the lines to add to the file the first one opens. */
  commands: string[];
}

const SETTERS = {
  windows: { set: (name: string, value: string) => `setx ${name} "${value}"`, how: 'run in PowerShell, then quit Ollama from the taskbar and start it again' },
  mac: { set: (name: string, value: string) => `launchctl setenv ${name} "${value}"`, how: 'run in Terminal, then quit Ollama and open it again' },
  linux: { set: (name: string, value: string) => `Environment="${name}=${value}"`, how: 'run the first line, add the next ones under [Service] in the file it opens, save, then run the last line' },
};
export type System = keyof typeof SETTERS;

/**
 * What a computer still needs before the Fully local Preset runs on it with Ollama, read from the local Connection's
 * last test: Ollama itself, the Preset's models the server lacks, and Ollama's two settings. Empty when nothing is
 * missing, and for a failure these steps would not fix.
 */
export function localSetup(test: ConnectionTest, page: { origin: string; system: System }): SetupStep[] {
  const nothing = !test.ok && test.problem === 'not-running';
  const refused = !test.ok && test.problem === 'not-allowed';
  const small = !test.ok && test.problem === 'small-context';
  if (!test.ok && !nothing && !refused && !small && test.problem !== 'no-model') return [];
  const steps: SetupStep[] = [];
  if (nothing) steps.push({ text: 'Install Ollama and start it.', link: { href: 'https://ollama.com/download', text: 'Download Ollama' }, commands: [] });
  if (!refused) {
    const wanted = new Map<string, string[]>();
    for (const [role, choice] of Object.entries(PRESETS.find((p) => p.id === 'local')!.roles)) {
      if (choice.provider === 'local') wanted.set(choice.model, [...(wanted.get(choice.model) ?? []), role]);
    }
    const missing = [...wanted].filter(([model]) => !test.models?.includes(model));
    if (missing.length) {
      steps.push({
        text: `Download the models the Fully local Preset uses: ${missing.map(([model, roles]) => `${model} (${roles.join(', ')})`).join('; ')}.`,
        commands: missing.map(([model]) => `ollama pull ${model}`),
      });
    }
  }
  // Ollama answers a page on this computer without being told to.
  const loopback = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(page.origin);
  const settings: Array<[string, string]> = [
    ...(refused || (nothing && !loopback) ? [['OLLAMA_ORIGINS', page.origin] as [string, string]] : []),
    ...(nothing || refused || small ? [['OLLAMA_CONTEXT_LENGTH', String(widerContext(test.ok ? 0 : test.context))] as [string, string]] : []),
  ];
  if (settings.length) {
    const { set, how } = SETTERS[page.system];
    const lines = settings.map(([name, value]) => set(name, value));
    steps.push({
      text: `Let this page talk to Ollama, and give Ollama room for a whole lecture: ${how}.`,
      commands: page.system === 'linux' ? ['sudo systemctl edit ollama.service', ...lines, 'sudo systemctl daemon-reload && sudo systemctl restart ollama'] : lines,
    });
  }
  return steps;
}

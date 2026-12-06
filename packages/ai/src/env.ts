import type { Connections, ProviderId } from './catalog.ts';

const KEYS = { anthropic: 'ANTHROPIC_API_KEY', google: 'GEMINI_API_KEY', openai: 'OPENAI_API_KEY', openrouter: 'OPENROUTER_API_KEY' } as const;

/** The Connections a script uses: keys and the local server address from the environment, named as in .env.example. */
export function connectionsFromEnv(env: Record<string, string | undefined>): Connections {
  const connections: Connections = {};
  for (const [provider, name] of Object.entries(KEYS) as Array<[keyof typeof KEYS, string]>) {
    const apiKey = env[name]?.trim();
    if (apiKey) connections[provider] = { apiKey };
  }
  // Ollama's OpenAI-compatible API lives under /v1; .env.example names the server's root.
  const local = env.OLLAMA_BASE_URL?.trim().replace(/\/+$/, '');
  if (local) connections.local = { baseURL: local.endsWith('/v1') ? local : `${local}/v1` };
  return connections;
}

/** The environment variable that holds a provider's key, or the local server's address. */
export const envName = (provider: ProviderId): string | undefined => (provider === 'local' ? 'OLLAMA_BASE_URL' : KEYS[provider as keyof typeof KEYS]);

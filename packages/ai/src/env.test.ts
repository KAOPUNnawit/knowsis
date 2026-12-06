import { describe, expect, it } from 'vitest';
import { connectionsFromEnv, envName } from './env.ts';

describe('connections from the environment', () => {
  it('takes the keys that are set and points Ollama at its OpenAI-compatible API', () => {
    expect(connectionsFromEnv({ ANTHROPIC_API_KEY: ' sk-ant ', GEMINI_API_KEY: '', OLLAMA_BASE_URL: 'http://localhost:11434/' })).toEqual({
      anthropic: { apiKey: 'sk-ant' },
      local: { baseURL: 'http://localhost:11434/v1' },
    });
    expect(connectionsFromEnv({ OLLAMA_BASE_URL: 'http://pc.local:11434/v1' }).local).toEqual({ baseURL: 'http://pc.local:11434/v1' });
  });

  it('names the variable that holds each provider’s key', () => {
    expect(['google', 'anthropic', 'local', 'companion'].map((p) => envName(p as never))).toEqual(['GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'OLLAMA_BASE_URL', undefined]);
  });
});

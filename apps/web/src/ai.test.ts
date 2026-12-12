import { expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

// ai.ts keeps the Connections and choices in localStorage, which Node does not have.
const stored = new Map<string, string>([['synapse.connections', JSON.stringify({ chatgpt: { baseURL: 'http://127.0.0.1:8780/chatgpt/v1' } })]]);
vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) });
const { ai } = await import('./ai.ts');

it('never keeps the ChatGPT plan’s Connection or its models, which are read from the Companion again', async () => {
  expect(ai.connections).not.toHaveProperty('chatgpt');
  Object.assign(ai.connections, { openai: { apiKey: 'sk-test' }, chatgpt: { baseURL: 'http://127.0.0.1:8780/chatgpt/v1' } });
  Object.assign(ai.choices, { localModels: ['gemma3:12b'], planModels: ['gpt-6-luna'] });
  await nextTick();
  expect(JSON.parse(stored.get('synapse.connections')!)).toEqual({ openai: { apiKey: 'sk-test' } });
  const choices = JSON.parse(stored.get('synapse.ai')!) as Record<string, unknown>;
  expect(choices).toMatchObject({ localModels: ['gemma3:12b'] });
  expect(choices).not.toHaveProperty('planModels');
});

it('can write once a connected model fills the writer Role, which a model server that listed no model does not (#431)', async () => {
  const { canWrite } = await import('./ai.ts');
  const only = (connections: object, choices: Partial<typeof ai.choices> = {}) => {
    for (const provider of Object.keys(ai.connections)) delete ai.connections[provider as keyof typeof ai.connections];
    Object.assign(ai.connections, connections);
    Object.assign(ai.choices, { preset: 'automatic', overrides: {}, localModels: [], planModels: [], ...choices });
    return canWrite.value;
  };
  const LOCAL = { local: { baseURL: 'http://localhost:11434/v1' } };
  const PLAN = { chatgpt: { baseURL: 'http://127.0.0.1:8780/chatgpt/v1' } };
  expect(only({})).toBe(false);
  // A named Preset names a writer, and nothing is connected to run it.
  expect(only({}, { preset: 'balanced' })).toBe(false);
  // Saved before its test, which found no model server.
  expect(only(LOCAL)).toBe(false);
  expect(only(LOCAL, { localModels: ['gpt-oss:20b'] })).toBe(true);
  expect(only(PLAN, { planModels: ['a-model-of-tomorrow'] })).toBe(false);
  expect(only(PLAN, { planModels: ['gpt-6-luna'] })).toBe(true);
  // A key is a Connection whatever its last test said, as Home's Ready and the sidebar read it.
  expect(only({ anthropic: { apiKey: 'sk-ant-test' } })).toBe(true);
});

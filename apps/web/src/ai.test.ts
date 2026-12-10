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

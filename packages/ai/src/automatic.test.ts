import { Role } from '@knowsis/core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MODELS, type ModelInfo, PRESETS, ProviderId, type Roles, familyOf, findModel } from './catalog.ts';
import { SAME_FAMILY_WARNING, automaticRoles } from './automatic.ts';
import { createGateway } from './gateway.ts';

type Provider = ProviderId;
/** Every catalogued local model, as a server that has pulled them all lists them. */
const LOCAL = MODELS.filter((m) => m.provider === 'local').map((m) => m.id);
const auto = (connected: ReadonlySet<Provider>) => automaticRoles(connected, { localModels: LOCAL });

/** What a Role needs, read from the catalog: the transcriber hears audio, vision and the verifier read images, the Companion only transcribes. */
const fits = (m: ModelInfo, role: Role) =>
  role === 'transcriber' ? m.inputs.includes('audio') : m.provider !== 'companion' && ((role !== 'vision' && role !== 'verifier') || m.inputs.includes('image'));
/** The catalogued models the connected providers offer for a Role. */
const offered = (connected: ReadonlySet<Provider>, role: Role) => MODELS.filter((m) => connected.has(m.provider) && fits(m, role));

/** Every subset of the provider list, the empty set included. */
function subsets(providers: readonly Provider[]): Set<Provider>[] {
  return providers.reduce<Set<Provider>[]>((all, p) => all.flatMap((s) => [s, new Set([...s, p])]), [new Set()]);
}
const COMBINATIONS = subsets(ProviderId.options);
const name = (s: ReadonlySet<Provider>) => `{${[...s].join(', ') || 'nothing'}}`;
const choose = (...p: Provider[]) => auto(new Set(p));
const model = (a: ReturnType<typeof choose>, role: Role) => a.roles[role]?.model;
const missing = (a: ReturnType<typeof choose>) => (a.complete ? [] : a.missing);

describe('automaticRoles: every combination of connected providers', () => {
  it('covers 2^n combinations of the provider list', () => {
    expect(COMBINATIONS).toHaveLength(2 ** ProviderId.options.length);
  });

  it.each(COMBINATIONS.map((s) => [name(s), s] as const))('%s: every chosen model is connected, catalogued and fit for its Role', (_n, connected) => {
    const { roles } = auto(connected);
    for (const role of Role.options) {
      const choice = roles[role];
      if (!choice) continue;
      expect(connected.has(choice.provider), role).toBe(true);
      expect(findModel(choice), role).toBeDefined();
      expect(fits(findModel(choice)!, role), role).toBe(true);
    }
  });

  it.each(COMBINATIONS.map((s) => [name(s), s] as const))('%s: a Role is missing only when no connected provider offers a model for it, named once in Role order', (_n, connected) => {
    const result = auto(connected);
    const unfillable = Role.options.filter((r) => offered(connected, r).length === 0);
    expect(new Set(Role.options.filter((r) => !result.roles[r]))).toEqual(new Set(unfillable));
    expect(missing(result)).toEqual(unfillable);
    expect(result.complete).toBe(unfillable.length === 0);
  });

  it.each(COMBINATIONS.map((s) => [name(s), s] as const))('%s: the result survives a JSON round trip, as the Studio stores it', (_n, connected) => {
    const result = auto(connected);
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });

  it.each(COMBINATIONS.map((s) => [name(s), s] as const))('%s: writer and planner take Claude, then GPT, then Gemini, then the computer; a direct key before OpenRouter', (_n, connected) => {
    const result = auto(connected);
    const offers = offered(connected, 'writer');
    const top = ['claude', 'gpt', 'gemini'].find((f) => offers.some((m) => m.family === f));
    for (const role of ['writer', 'planner'] as const) {
      const choice = result.roles[role];
      if (!offers.length) expect(choice).toBeUndefined();
      else if (!top) expect(choice?.provider).toBe('local');
      else {
        expect(familyOf(choice!)).toBe(top);
        const direct = offers.some((m) => m.family === top && m.provider !== 'openrouter');
        expect(choice!.provider === 'openrouter').toBe(!direct);
      }
    }
  });

  it.each(COMBINATIONS.map((s) => [name(s), s] as const))('%s: the verifier is another family whenever one is offered, else the warning', (_n, connected) => {
    const result = auto(connected);
    const { writer, verifier } = result.roles;
    const another = !!writer && offered(connected, 'verifier').some((m) => m.family !== familyOf(writer));
    if (another) expect(familyOf(verifier!)).not.toBe(familyOf(writer!));
    expect(result.sameFamily).toBe(!!writer && !another);
    if (result.sameFamily) expect(result.warning).toBe(SAME_FAMILY_WARNING);
    else expect('warning' in result).toBe(false);
  });

  it.each(COMBINATIONS.map((s) => [name(s), s] as const))('%s: each Role falls back to another family whenever one is offered', (_n, connected) => {
    const { roles, fallbacks } = auto(connected);
    for (const role of Role.options) {
      // The verifier's fallback is never the writer's family either (ADR 0004), and the gateway calls no Companion model.
      const avoid = new Set([roles[role], role === 'verifier' ? roles.writer : undefined].flatMap((c) => (c ? [familyOf(c)] : [])));
      const others = roles[role] ? offered(connected, role).filter((m) => m.provider !== 'companion' && !avoid.has(m.family)) : [];
      const fallback = fallbacks[role];
      expect(!!fallback, role).toBe(others.length > 0);
      if (!fallback) continue;
      expect(others.some((m) => m.provider === fallback.provider && m.id === fallback.model), role).toBe(true);
    }
  });

  it.each(COMBINATIONS.map((s) => [name(s), s] as const))("%s: the verifier's fallback is not a writing fallback's family while a family outside the writing Roles and their fallbacks is offered", (_n, connected) => {
    const { roles, fallbacks } = auto(connected);
    const writing = [fallbacks.planner, fallbacks.writer].flatMap((c) => (c ? [familyOf(c)] : []));
    const taken = new Set([roles.verifier, roles.writer, roles.planner].flatMap((c) => (c ? [familyOf(c)] : [])).concat(writing));
    if (!offered(connected, 'verifier').some((m) => m.provider !== 'companion' && !taken.has(m.family))) return;
    expect(writing).not.toContain(familyOf(fallbacks.verifier!));
  });

  it.each(COMBINATIONS.map((s) => [name(s), s] as const))('%s: the transcriber is Gemini, else the Companion', (_n, connected) => {
    const { transcriber } = auto(connected).roles;
    if (connected.has('google')) expect(transcriber?.provider).toBe('google');
    else if (connected.has('companion')) expect(transcriber?.provider).toBe('companion');
    else expect(transcriber).toBeUndefined();
  });
});

describe('automaticRoles: named cases', () => {
  it('nothing connected: every Role is missing', () => {
    const r = choose();
    expect(r.complete).toBe(false);
    expect(r.roles).toEqual({});
    expect(missing(r)).toEqual(Role.options);
  });

  it('Claude only: Claude writes and checks, with the warning; nothing hears audio', () => {
    const r = choose('anthropic');
    expect(model(r, 'writer')).toBe('claude-sonnet-5-5');
    expect(model(r, 'fast')).toBe('claude-haiku-5-5');
    expect(model(r, 'verifier')).toBe('claude-sonnet-5-5');
    expect(r.sameFamily).toBe(true);
    expect(r.roles.transcriber).toBeUndefined();
    expect(missing(r)).toEqual(['transcriber']);
  });

  it('Claude and Gemini: Gemini checks, no warning, Gemini transcribes', () => {
    const r = choose('anthropic', 'google');
    expect(model(r, 'writer')).toBe('claude-sonnet-5-5');
    expect(model(r, 'verifier')).toBe('gemini-4-hydrogen');
    expect(model(r, 'transcriber')).toBe('gemini-4-hydrogen');
    expect(r.sameFamily).toBe(false);
    expect(r.complete).toBe(true);
  });

  it('Claude and Gemini: Gemini answers what Claude refuses, as in Balanced; the verifier has no fallback', () => {
    const r = choose('anthropic', 'google');
    expect(r.fallbacks.writer).toEqual({ provider: 'google', model: 'gemini-4-neon' });
    expect(r.fallbacks.planner).toEqual({ provider: 'google', model: 'gemini-4-neon' });
    expect(r.fallbacks.verifier).toBeUndefined();
  });

  it('Claude, GPT and Gemini: the verifier falls back to the third family', () => {
    const r = choose('anthropic', 'openai', 'google');
    expect(familyOf(r.fallbacks.verifier!)).toBe('gemini');
  });

  it('OpenRouter alone, or Claude, GPT and Gemini: GPT checks, so Gemini writes what Claude refuses', () => {
    for (const r of [choose('openrouter'), choose('anthropic', 'openai', 'google')]) {
      expect(familyOf(r.roles.verifier!)).toBe('gpt');
      expect(familyOf(r.fallbacks.writer!)).toBe('gemini');
      expect(familyOf(r.fallbacks.planner!)).toBe('gemini');
    }
  });

  it('OpenRouter and a model on your computer: Gemini writes what Claude refuses, so the verifier falls back to gemma, not Gemini', () => {
    const r = choose('openrouter', 'local');
    expect(familyOf(r.fallbacks.writer!)).toBe('gemini');
    expect(r.fallbacks.verifier).toEqual({ provider: 'local', model: 'gemma4:12b' });
  });

  it('Claude only: nothing to fall back to', () => {
    expect(choose('anthropic').fallbacks).toEqual({});
  });

  it('Claude and GPT: GPT checks Claude', () => {
    const r = choose('anthropic', 'openai');
    expect(r.roles.verifier?.provider).toBe('openai');
    expect(r.sameFamily).toBe(false);
  });

  it('GPT and Gemini: GPT writes, Gemini checks', () => {
    const r = choose('openai', 'google');
    expect(model(r, 'writer')).toBe('gpt-6.2-sol');
    expect(model(r, 'verifier')).toBe('gemini-4-hydrogen');
  });

  it('Gemini only: Gemini writes and checks, with the warning', () => {
    const r = choose('google');
    expect(model(r, 'writer')).toBe('gemini-4-neon');
    expect(r.sameFamily).toBe(true);
    expect(r.complete).toBe(true);
  });

  it('the Companion alone only transcribes', () => {
    const r = choose('companion');
    expect(model(r, 'transcriber')).toBe('whisper-large-v3');
    expect(missing(r)).toEqual(['planner', 'writer', 'verifier', 'vision', 'coder', 'fast']);
  });

  it('a model on your computer alone: open models of two families, no warning, no transcriber', () => {
    const r = choose('local');
    expect(model(r, 'writer')).toBe('gpt-oss:20b');
    expect(model(r, 'verifier')).toBe('gemma4:12b');
    expect(r.sameFamily).toBe(false);
    expect(missing(r)).toEqual(['transcriber']);
  });

  it('OpenRouter alone: Claude writes and GPT checks through it; nothing hears audio', () => {
    const r = choose('openrouter');
    expect(r.roles.writer).toEqual({ provider: 'openrouter', model: 'anthropic/claude-sonnet-5.5' });
    expect(r.roles.verifier).toEqual({ provider: 'openrouter', model: 'openai/gpt-6.2-sol' });
    expect(r.sameFamily).toBe(false);
    expect(missing(r)).toEqual(['transcriber']);
  });

  it('Claude and OpenRouter: the Anthropic key writes, GPT through OpenRouter checks, no warning', () => {
    const r = choose('anthropic', 'openrouter');
    expect(r.roles.writer).toEqual({ provider: 'anthropic', model: 'claude-sonnet-5-5' });
    expect(r.roles.verifier).toEqual({ provider: 'openrouter', model: 'openai/gpt-6.2-sol' });
    expect(r.sameFamily).toBe(false);
  });

  it('Gemini and OpenRouter: Claude through OpenRouter writes, another family checks, Gemini transcribes', () => {
    const r = choose('google', 'openrouter');
    expect(r.roles.writer).toEqual({ provider: 'openrouter', model: 'anthropic/claude-sonnet-5.5' });
    expect(familyOf(r.roles.verifier!)).not.toBe('claude');
    expect(model(r, 'transcriber')).toBe('gemini-4-hydrogen');
    expect(r.sameFamily).toBe(false);
    expect(r.complete).toBe(true);
  });

  it('GPT and OpenRouter: Claude through OpenRouter writes, the OpenAI key checks', () => {
    const r = choose('openai', 'openrouter');
    expect(r.roles.writer).toEqual({ provider: 'openrouter', model: 'anthropic/claude-sonnet-5.5' });
    expect(r.roles.verifier).toMatchObject({ provider: 'openai', model: 'gpt-6.2-sol' });
    expect(r.sameFamily).toBe(false);
  });

  it('every provider: cloud preference wins, the check is another family', () => {
    const r = auto(new Set(ProviderId.options));
    expect(r.roles.writer?.provider).toBe('anthropic');
    expect(r.roles.verifier?.provider).toBe('openai');
    expect(r.complete).toBe(true);
  });
});

describe('automaticRoles: a model on your computer only when the server has it', () => {
  const named = (a: ReturnType<typeof choose>) => [...Object.values(a.roles), ...Object.values(a.fallbacks)];
  const lists: Array<[string, readonly string[] | undefined]> = [
    ['no list', undefined],
    ['an empty list', []],
    ...LOCAL.map((id): [string, string[]] => [id, [id]]),
    ['untagged and uncatalogued names', ['gemma4', 'gemma4:latest', 'llama3.2:3b']],
  ];

  it.each(lists)('%s: no combination names a local model outside the list', (_n, localModels) => {
    for (const connected of COMBINATIONS) {
      const result = automaticRoles(connected, localModels ? { localModels } : {});
      for (const c of named(result).filter((c) => c.provider === 'local')) expect(localModels ?? [], name(connected)).toContain(c.model);
    }
  });

  it.each(lists)('%s: in every combination each Role and each fallback reads what its Role needs', (_n, localModels) => {
    for (const connected of COMBINATIONS) {
      const { roles, fallbacks } = automaticRoles(connected, localModels ? { localModels } : {});
      for (const role of Role.options) for (const c of [roles[role], fallbacks[role]]) if (c) expect(fits(findModel(c)!, role), `${name(connected)} ${role}`).toBe(true);
    }
  });

  const cloud = ['anthropic', 'google', 'openai'] as const;
  const withGptOss = cloud.flatMap((p) => [[p, new Set<Provider>([p, 'local'])], [p, new Set<Provider>([p, 'local', 'companion'])]] as const);
  it.each(withGptOss.map(([p, s]) => [name(s), p, s] as const))('%s and a server with only gpt-oss: gpt-oss reads no images, so %s checks itself, with the warning', (_n, provider, connected) => {
    const r = automaticRoles(connected, { localModels: ['gpt-oss:20b'] });
    expect(r.roles.writer?.provider).toBe(provider);
    expect(r.roles.verifier?.provider).toBe(provider);
    expect(r.sameFamily).toBe(true);
    if (r.sameFamily) expect(r.warning).toBe(SAME_FAMILY_WARNING);
    expect(new Set(named(r).filter((c) => c.provider === 'local').map((c) => c.model))).toEqual(new Set(['gpt-oss:20b']));
  });

  it('a server with only gpt-oss alone: gpt-oss writes, and the verifier is missing', () => {
    const r = automaticRoles(new Set(['local']), { localModels: ['gpt-oss:20b'] });
    expect(r.roles.writer).toEqual({ provider: 'local', model: 'gpt-oss:20b' });
    expect(r.roles.verifier).toBeUndefined();
    expect(missing(r)).toEqual(['verifier', 'transcriber', 'vision']);
  });

  it('Claude and a server with no models: Claude checks itself, with the warning', () => {
    const r = automaticRoles(new Set(['anthropic', 'local']), { localModels: [] });
    expect(r.roles.verifier?.provider).toBe('anthropic');
    expect(r.sameFamily).toBe(true);
    if (r.sameFamily) expect(r.warning).toBe(SAME_FAMILY_WARNING);
  });

  it('a server with the three catalogued models gives the Fully local Preset; the transcriber needs the Companion', () => {
    const { transcriber, ...rest } = PRESETS.find((p) => p.id === 'local')!.roles;
    expect(choose('local').roles).toEqual(rest);
    expect(choose('local', 'companion').roles).toEqual({ ...rest, transcriber });
  });
});

describe('automaticRoles: the result drives the gateway as it is', () => {
  const Topic = z.object({ title: z.string() });
  const ask = (role: Role) => ({ role, task: 'test', schema: Topic, system: 'Plan the topic.', content: [{ type: 'text' as const, text: 'Slides 1–3' }] });
  const claudeRefusal = { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [], stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'bio', explanation: 'Declined.' }, usage: { input_tokens: 10, output_tokens: 5 } };
  const geminiAnswer = { candidates: [{ content: { role: 'model', parts: [{ text: '{"title":"Heme"}' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 } };

  it('Claude and Gemini: a request Claude refuses is answered by the fallback, and the verifier is Gemini', async () => {
    const r = choose('anthropic', 'google');
    if (!r.complete) throw new Error('expected every Role filled');
    const hosts: string[] = [];
    const fetch = (async (input: RequestInfo | URL) => {
      const host = new URL(input instanceof Request ? input.url : String(input)).host;
      hosts.push(host);
      return new Response(JSON.stringify(host === 'api.anthropic.com' ? claudeRefusal : geminiAnswer), { headers: { 'content-type': 'application/json' } });
    }) as typeof globalThis.fetch;
    const gateway = createGateway({ connections: { anthropic: { apiKey: 'sk-ant-test' }, google: { apiKey: 'AIza-test' } }, roles: r.roles, fallbacks: r.fallbacks, fetch });

    const written = await gateway.generate(ask('writer'));
    expect(written.data).toEqual({ title: 'Heme' });
    expect(written.model).toEqual(r.fallbacks.writer);
    expect(written.fellBack).toEqual({ from: r.roles.writer, by: 'knowsis' });
    expect(hosts).toEqual(['api.anthropic.com', 'generativelanguage.googleapis.com']);

    expect((await gateway.generate(ask('verifier'))).model).toEqual(r.roles.verifier);
    expect(hosts.at(-1)).toBe('generativelanguage.googleapis.com');
  });

  const HOSTS: Record<string, Provider> = { 'api.anthropic.com': 'anthropic', 'generativelanguage.googleapis.com': 'google', 'api.openai.com': 'openai', 'openrouter.ai': 'openrouter', 'localhost:11434': 'local' };
  const text = '{"title":"Heme"}';
  /** A provider's answer, or its refusal, in the shape of its own API. */
  function reply(provider: Provider, refuse: boolean): unknown {
    if (provider === 'anthropic') return { id: 'm', type: 'message', role: 'assistant', model: 'm', content: refuse ? [] : [{ type: 'text', text }], stop_reason: refuse ? 'refusal' : 'end_turn', stop_details: refuse ? { type: 'refusal', category: 'bio', explanation: 'Declined.' } : null, usage: { input_tokens: 10, output_tokens: 5 } };
    if (provider === 'google') return { candidates: [{ content: { role: 'model', parts: refuse ? [] : [{ text }] }, finishReason: refuse ? 'SAFETY' : 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 } };
    if (provider === 'openai') return { id: 'r', object: 'response', created_at: 1, model: 'm', status: refuse ? 'incomplete' : 'completed', ...(refuse ? { incomplete_details: { reason: 'content_filter' } } : {}), output: refuse ? [] : [{ type: 'message', id: 'm1', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] }], usage: { input_tokens: 5, output_tokens: 1, total_tokens: 6 } };
    return { id: 'c', object: 'chat.completion', created: 1, model: 'm', choices: [{ index: 0, message: { role: 'assistant', content: refuse ? null : text }, finish_reason: refuse ? 'content_filter' : 'stop' }], usage: { prompt_tokens: 500, completion_tokens: 1, total_tokens: 501 } };
  }

  /** Asks the writing Role, then the verifier; the refusing Role's model declines. Returns the families that answered. */
  async function answeredBy(connected: ReadonlySet<Provider>, writes: 'planner' | 'writer', refuser: Role) {
    const r = auto(connected);
    let refuse = false;
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    const fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const provider = HOSTS[url.host]!;
      // Ollama's own endpoints: no model loaded, so no context to measure a prompt against.
      if (provider === 'local' && url.pathname.startsWith('/api/')) return json({ models: [] });
      const body = reply(provider, refuse);
      refuse = false;
      return json(body);
    }) as typeof globalThis.fetch;
    const connections = Object.fromEntries([...connected].flatMap((p) => (p === 'companion' ? [] : [[p, p === 'local' ? { baseURL: 'http://localhost:11434/v1' } : { apiKey: 'test' }]])));
    const gateway = createGateway({ connections, roles: r.roles as Roles, fallbacks: r.fallbacks, fetch });
    const family = async (role: Role) => {
      refuse = role === refuser;
      return familyOf((await gateway.generate(ask(role))).model);
    };
    return { wrote: await family(writes), checked: await family('verifier') };
  }

  /** How many families the connected providers offer to write, read from the catalog. */
  const families = (connected: ReadonlySet<Provider>) => new Set(offered(connected, 'writer').map((m) => m.family)).size;
  /** How many families offered can check, outside the writer's, read from the catalog. */
  const checkers = (connected: ReadonlySet<Provider>) => {
    const writer = auto(connected).roles.writer;
    return new Set(offered(connected, 'verifier').map((m) => m.family).filter((f) => !writer || f !== familyOf(writer))).size;
  };
  const refusals = COMBINATIONS.filter((s) => families(s) > 0).flatMap((s) => (['planner', 'writer', 'verifier'] as const).map((refuser) => [name(s), refuser, s] as const));

  it.each(refusals)('%s, the %s refuses: another family answers, and checks come from a family that did not write whenever three are offered', async (_n, refuser, connected) => {
    const n = families(connected);
    const outcome = answeredBy(connected, refuser === 'planner' ? 'planner' : 'writer', refuser);
    // A fallback is another family than its Role's; the verifier's is never the writer's either, so it needs two families that check.
    if (refuser === 'verifier' ? checkers(connected) < 2 : n < 2) return expect(outcome).rejects.toMatchObject({ problem: 'refused' });
    const { wrote, checked } = await outcome;
    expect(wrote !== checked).toBe(n >= 3);
  });
});

describe('automaticRoles: the ChatGPT plan', () => {
  const openai = (role: Role) => MODELS.find((m) => m.provider === 'openai' && fits(m, role));
  const listed = MODELS.filter((m) => m.provider === 'openai').map((m) => m.id);
  const named = (a: ReturnType<typeof automaticRoles>) => [...Object.values(a.roles), ...Object.values(a.fallbacks)];

  it('fills a Role only with a model the plan listed, and names none before it has listed any', () => {
    expect(named(automaticRoles(new Set<Provider>(['chatgpt'])))).toEqual([]);
    const one = automaticRoles(new Set<Provider>(['chatgpt']), { planModels: ['gpt-6-luna', 'a-model-of-tomorrow'] });
    expect(one.roles.writer).toEqual({ provider: 'chatgpt', model: 'gpt-6-luna' });
    for (const choice of named(one)) expect(choice).toMatchObject({ provider: 'chatgpt', model: 'gpt-6-luna' });
  });

  it('fills what an OpenAI key would, and nothing the plan cannot do', () => {
    const plan = automaticRoles(new Set<Provider>(['chatgpt']), { planModels: listed });
    for (const role of Role.options) expect(Boolean(plan.roles[role]), role).toBe(Boolean(openai(role)));
    expect(plan).toMatchObject({ sameFamily: true });
  });

  it('keeps a key before the plan, and checks with another family when one is connected', () => {
    const both = automaticRoles(new Set<Provider>(['openai', 'chatgpt']), { planModels: listed });
    expect(both.roles.writer?.provider).toBe('openai');
    const withClaude = automaticRoles(new Set<Provider>(['anthropic', 'chatgpt']), { planModels: listed });
    expect(familyOf(withClaude.roles.writer!)).toBe('claude');
    expect(withClaude.roles.verifier).toMatchObject({ provider: 'chatgpt' });
    expect(withClaude.sameFamily).toBe(false);
  });
});

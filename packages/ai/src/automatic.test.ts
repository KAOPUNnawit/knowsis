import { Role } from '@knowsis/core';
import { describe, expect, it } from 'vitest';
import { ProviderId, canRead, familyOf, findModel } from './catalog.ts';
import { SAME_FAMILY_WARNING, automaticRoles } from './automatic.ts';

type Provider = ProviderId;

/** Every subset of the provider list, the empty set included. */
function subsets(providers: readonly Provider[]): Set<Provider>[] {
  return providers.reduce<Set<Provider>[]>((all, p) => all.flatMap((s) => [s, new Set([...s, p])]), [new Set()]);
}
const COMBINATIONS = subsets(ProviderId.options);
const name = (s: ReadonlySet<Provider>) => `{${[...s].join(', ') || 'nothing'}}`;
const choose = (...p: Provider[]) => automaticRoles(new Set(p));
const model = (a: ReturnType<typeof choose>, role: Role) => a.roles[role]?.model;
const missing = (a: ReturnType<typeof choose>) => (a.complete ? new Set() : a.missing);

describe('automaticRoles: every combination of connected providers', () => {
  it('covers 2^n combinations of the provider list', () => {
    expect(COMBINATIONS).toHaveLength(2 ** ProviderId.options.length);
  });

  it.each(COMBINATIONS.map((s) => [name(s), s] as const))('%s: chosen models are connected and in the catalog', (_n, connected) => {
    for (const choice of Object.values(automaticRoles(connected).roles)) {
      expect(connected.has(choice.provider)).toBe(true);
      expect(findModel(choice)).toBeDefined();
    }
  });

  it.each(COMBINATIONS.map((s) => [name(s), s] as const))('%s: missing names each unfilled Role once, and the warning matches the families', (_n, connected) => {
    const result = automaticRoles(connected);
    const unfilled = Role.options.filter((r) => !result.roles[r]);
    expect(result.complete).toBe(unfilled.length === 0);
    expect(missing(result)).toEqual(new Set(unfilled));
    const { writer, verifier } = result.roles;
    const same = !!writer && !!verifier && familyOf(writer) === familyOf(verifier);
    expect(result.sameFamily).toBe(same);
    if (result.sameFamily) expect(result.warning).toBe(SAME_FAMILY_WARNING);
    else expect('warning' in result).toBe(false);
  });

  it.each(COMBINATIONS.map((s) => [name(s), s] as const))('%s: writer, planner and verifier follow the rule', (_n, connected) => {
    const result = automaticRoles(connected);
    const preferred = (['anthropic', 'openai', 'google'] as const).find((p) => connected.has(p));
    if (preferred) {
      expect(result.roles.writer?.provider).toBe(preferred);
      expect(result.roles.planner?.provider).toBe(preferred);
    }
    // A provider alone shows which families it can offer; two families together must give a cross-family check.
    const families = new Set(
      [...connected].flatMap((p) => {
        const alone = automaticRoles(new Set([p])).roles;
        return [alone.writer, alone.verifier].flatMap((c) => (c ? [familyOf(c)] : []));
      }),
    );
    const { writer, verifier } = result.roles;
    if (families.size >= 2 && writer && verifier) expect(familyOf(verifier)).not.toBe(familyOf(writer));
    if (connected.size === 0) expect(verifier).toBeUndefined();
  });

  it.each(COMBINATIONS.map((s) => [name(s), s] as const))('%s: transcriber is Gemini or the Companion, vision can read images', (_n, connected) => {
    const { transcriber, vision } = automaticRoles(connected).roles;
    if (connected.has('google')) expect(transcriber?.provider).toBe('google');
    else if (connected.has('companion')) expect(transcriber?.provider).toBe('companion');
    else expect(transcriber).toBeUndefined();
    if (transcriber) expect(canRead(transcriber, 'audio')).toBe(true);
    if (connected.has('anthropic') || connected.has('openai') || connected.has('google')) expect(vision).toBeDefined();
    if (vision) expect(canRead(vision, 'image')).toBe(true);
  });
});

describe('automaticRoles: named cases', () => {
  it('nothing connected: every Role is missing', () => {
    const r = choose();
    expect(r.complete).toBe(false);
    expect(r.roles).toEqual({});
    expect(missing(r)).toEqual(new Set(Role.options));
  });

  it('Claude only: Claude writes and checks, with the warning; nothing hears audio', () => {
    const r = choose('anthropic');
    expect(model(r, 'writer')).toBe('claude-sonnet-5-5');
    expect(model(r, 'fast')).toBe('claude-haiku-5-5');
    expect(model(r, 'verifier')).toBe('claude-sonnet-5-5');
    expect(r.sameFamily).toBe(true);
    expect(r.roles.transcriber).toBeUndefined();
    expect(missing(r)).toEqual(new Set(['transcriber']));
  });

  it('Claude and Gemini: Gemini checks, no warning, Gemini transcribes', () => {
    const r = choose('anthropic', 'google');
    expect(model(r, 'writer')).toBe('claude-sonnet-5-5');
    expect(model(r, 'verifier')).toBe('gemini-4-hydrogen');
    expect(model(r, 'transcriber')).toBe('gemini-4-hydrogen');
    expect(r.sameFamily).toBe(false);
    expect(r.complete).toBe(true);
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
    expect(missing(r)).toEqual(new Set(['planner', 'writer', 'verifier', 'vision', 'coder', 'fast']));
  });

  it('a model on your computer alone: open models of two families, no warning, no transcriber', () => {
    const r = choose('local');
    expect(model(r, 'writer')).toBe('gpt-oss:20b');
    expect(model(r, 'verifier')).toBe('gemma4:12b');
    expect(r.sameFamily).toBe(false);
    expect(missing(r)).toEqual(new Set(['transcriber']));
  });

  it('every provider: cloud preference wins, the check is another family', () => {
    const r = automaticRoles(new Set(ProviderId.options));
    expect(r.roles.writer?.provider).toBe('anthropic');
    expect(r.roles.verifier?.provider).toBe('openai');
    expect(r.complete).toBe(true);
  });
});

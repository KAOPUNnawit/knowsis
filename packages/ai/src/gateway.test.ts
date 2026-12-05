import { describe, expect, it } from 'vitest';
import { PRESETS, type Roles, familyOf, familyWarning } from './catalog.ts';

const best = PRESETS.find((p) => p.id === 'best')!;

describe('Presets', () => {
  it('every Preset fills every Role with a catalogued model', () => {
    const roles = ['planner', 'writer', 'verifier', 'transcriber', 'vision', 'coder', 'fast'];
    for (const preset of PRESETS) {
      expect(Object.keys(preset.roles).sort()).toEqual([...roles].sort());
      for (const choice of [...Object.values(preset.roles), ...Object.values(preset.fallbacks)]) {
        expect(familyOf(choice), `${preset.id}: ${choice.model}`).not.toBe('unknown');
      }
    }
  });

  it('pairs the writer and verifier from different families in every built-in Preset', () => {
    for (const preset of PRESETS) expect(familyWarning(preset.roles), preset.id).toBeUndefined();
  });

  it('warns when the writer and verifier share a family', () => {
    const roles: Roles = { ...best.roles, verifier: { provider: 'anthropic', model: 'claude-sonnet-5-5' } };
    expect(familyWarning(roles)).toMatch(/same model family/);
  });

  it('gives a family to model ids it has never seen', () => {
    expect(familyOf({ provider: 'local', model: 'qwen3.7:14b' })).toBe('qwen');
    expect(familyOf({ provider: 'openrouter', model: 'google/gemma-5-9b-it' })).toBe('gemma');
    expect(familyOf({ provider: 'local', model: 'gpt-oss:120b' })).toBe('gpt-oss');
  });
});


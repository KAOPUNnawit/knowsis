import type { Gateway } from '@synapse/ai';
import { Connections, ModelChoice, PRESETS, type Preset, type Roles, findModel } from '@synapse/ai/catalog';
import { Role } from '@synapse/core';
import { computed, reactive, toRaw, watch } from 'vue';
import { z } from 'zod';

// Everything here stays in this browser's storage. Keys leave the device only inside requests to their own provider.
const Choices = z.object({
  preset: z.string().default('best'),
  overrides: z.partialRecord(Role, ModelChoice).default({}),
  localModels: z.array(z.string()).default([]),
});
type Choices = z.infer<typeof Choices>;

function load<T>(key: string, schema: z.ZodType<T>, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return schema.parse(JSON.parse(raw));
  } catch {
    // Unreadable or outdated settings: start clean rather than break the app.
  }
  return fallback;
}

export const ai = reactive({
  connections: load<Connections>('synapse.connections', Connections, {}),
  choices: load<Choices>('synapse.ai', Choices, Choices.parse({})),
});

watch(() => ai.connections, (value) => localStorage.setItem('synapse.connections', JSON.stringify(value)), { deep: true });
watch(() => ai.choices, (value) => localStorage.setItem('synapse.ai', JSON.stringify(value)), { deep: true });

export const preset = computed<Preset>(() => PRESETS.find((p) => p.id === ai.choices.preset) ?? PRESETS[0]!);
export const roles = computed<Roles>(() => ({ ...preset.value.roles, ...ai.choices.overrides }));
export const anyConnection = computed(() => Object.values(ai.connections).some(Boolean));

/** A Verdict's "provider:model" as the catalog names it. */
export function modelLabel(model: string | undefined): string | undefined {
  const [provider, ...rest] = (model ?? '').split(':');
  const id = rest.join(':');
  return provider && id ? (findModel({ provider: provider as never, model: id })?.label ?? id) : undefined;
}

export function choosePreset(id: string) {
  ai.choices.preset = id;
  ai.choices.overrides = {};
}

/** A gateway for one Job, built from the current Connections and Roles. Loads the AI SDK on first use. */
export async function gateway(): Promise<Gateway> {
  const { createGateway } = await import('@synapse/ai');
  return createGateway({
    connections: structuredClone(toRaw(ai.connections)),
    roles: JSON.parse(JSON.stringify(roles.value)) as Roles,
    fallbacks: preset.value.fallbacks,
  });
}

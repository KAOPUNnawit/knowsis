<script setup lang="ts">
import { ref } from 'vue';
import { errorText } from '../errors.ts';

// Built from scripts/samples by its build script; every statement on them is listed in scripts/samples/FACTS.md.
const SAMPLES = [
  { label: 'Biology', file: 'cellular-respiration.pdf', title: 'Sample · Cellular respiration' },
  { label: 'Medicine', file: 'cardiac-cycle.pdf', title: 'Sample · The cardiac cycle' },
  { label: 'Physics', file: 'laws-of-motion.pdf', title: 'Sample · Forces and the laws of motion' },
] as const;

defineProps<{ disabled: boolean }>();
const emit = defineEmits<{ pick: [file: File, title: string] }>();
const loading = ref(false);
const error = ref<string>();

async function choose(sample: (typeof SAMPLES)[number]) {
  loading.value = true;
  error.value = undefined;
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}samples/${sample.file}`);
    if (!response.ok) throw new Error(`The ${sample.label} sample did not load (HTTP ${response.status}).`);
    emit('pick', new File([await response.blob()], sample.file, { type: 'application/pdf' }), sample.title);
  } catch (e) {
    error.value = errorText(e, 'Loading the sample');
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <p class="samples muted">
    No slides at hand? Try a sample:
    <span class="picks">
      <template v-for="(sample, i) in SAMPLES" :key="sample.file">
        <template v-if="i"> · </template><button type="button" :disabled="disabled || loading" @click="choose(sample)">{{ sample.label }}</button>
      </template>
    </span>
  </p>
  <p v-if="error" class="samples err" role="alert">{{ error }}</p>
</template>

<style scoped>
.samples { font-size: 14px; }
.err { color: var(--bad); }
.picks { white-space: nowrap; }
/* The padding widens the tap target; the negative margin keeps it out of the line height. */
button { margin: -10px 0; padding: 10px 2px; border: 0; background: none; color: var(--accent); font: inherit; font-weight: 600; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
button:disabled { opacity: 0.5; cursor: not-allowed; }
</style>

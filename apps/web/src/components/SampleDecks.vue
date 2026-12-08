<script setup lang="ts">
import { ref } from 'vue';
import { errorText } from '../errors.ts';
import { SAMPLES, type Sample, loadSample } from '../samples.ts';

defineProps<{ disabled: boolean }>();
const emit = defineEmits<{ pick: [file: File, title: string] }>();
const loading = ref(false);
const error = ref<string>();

async function choose(sample: Sample) {
  loading.value = true;
  error.value = undefined;
  try {
    emit('pick', await loadSample(sample), sample.title);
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

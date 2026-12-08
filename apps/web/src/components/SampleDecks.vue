<script setup lang="ts">
import { SAMPLES, type Sample } from '../samples.ts';

defineProps<{ disabled: boolean }>();
// The screen loads the sample as its run's first step, so a screen opened meanwhile finds it and takes no second sample.
defineEmits<{ pick: [sample: Sample] }>();
</script>

<template>
  <p class="samples muted">
    No slides at hand? Try a sample:
    <span class="picks">
      <template v-for="(sample, i) in SAMPLES" :key="sample.file">
        <template v-if="i"> · </template><button type="button" :disabled="disabled" @click="$emit('pick', sample)">{{ sample.label }}</button>
      </template>
    </span>
  </p>
</template>

<style scoped>
.samples { font-size: 14px; }
.picks { white-space: nowrap; }
/* The padding widens the tap target; the negative margin keeps it out of the line height. */
button { margin: -10px 0; padding: 10px 2px; border: 0; background: none; color: var(--accent); font: inherit; font-weight: 600; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
button:disabled { opacity: 0.5; cursor: not-allowed; }
</style>

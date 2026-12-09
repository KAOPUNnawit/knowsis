<script setup lang="ts">
import { HOW } from '../how.ts';

// Open on a screen that holds no Job; closed, but still there, when the person starts another.
defineProps<{ pillar: keyof typeof HOW; open: boolean }>();
</script>

<template>
  <details class="how" :open="open">
    <summary>How this works</summary>
    <ol>
      <li v-for="step in HOW[pillar]" :key="step.title"><b>{{ step.title }}</b> {{ step.text }}</li>
    </ol>
  </details>
</template>

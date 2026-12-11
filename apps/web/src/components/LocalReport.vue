<script setup lang="ts">
import type { SetupStep } from '@knowsis/ai';

// What the local test said, and what this computer still needs (#402). The AI connections card and the connect
// dialog's local step show the same.
defineProps<{ report: string | undefined; setup: { title: string; steps: SetupStep[] } | undefined }>();
</script>

<template>
  <div class="local-report">
    <span v-if="report" class="meta" role="status">{{ report }}</span>
    <div v-if="setup" class="setup">
      <span>{{ setup.title }}</span>
      <ol>
        <li v-for="step in setup.steps" :key="step.text">
          {{ step.text }}
          <a v-if="step.link" :href="step.link.href" target="_blank" rel="noopener">{{ step.link.text }}</a>
          <code v-for="line in step.commands" :key="line" class="mono">{{ line }}</code>
        </li>
      </ol>
      <span>Then press Save and test again.</span>
    </div>
  </div>
</template>

<style scoped>
/* The lines stand in the card's own column, as if the wrapper were not there. */
.local-report { display: contents; }
.meta { font-size: 13.5px; color: var(--ink-2); }
.setup { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; font-size: 13.5px; }
.setup ol { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; }
.setup code { display: block; margin-top: 4px; padding: 6px 10px; background: var(--inset); border-radius: 6px; overflow-wrap: anywhere; user-select: all; }
</style>

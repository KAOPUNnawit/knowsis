<script setup lang="ts">
import type { SetupStep } from '@knowsis/ai';
import { pullAll, pullLine, pulls } from '../pulls.ts';

// What the local test said, and what this computer still needs (#402). The AI connections card and the connect
// dialog's local step show the same. A model Ollama lacks downloads from here, so no terminal is needed.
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
          <button v-if="step.pull" class="btn pull" type="button" :disabled="Boolean(pulls.model)" @click="pullAll(step.pull)">
            Download {{ step.pull.length === 1 ? step.pull[0] : `all ${step.pull.length}` }} in Knowsis
          </button>
        </li>
      </ol>
      <span>Then press Save and test again.</span>
    </div>
    <!-- Not a live region: its line changes with every tenth of a gigabyte. The test that follows the download says how it went. -->
    <div v-if="pulls.model" class="pulling">
      <span><span class="pulse" aria-hidden="true"></span>{{ pullLine() }}{{ pulls.left.length ? `, then ${pulls.left.length} more` : '' }}</span>
      <div class="bar" role="progressbar" :aria-label="pullLine()" :aria-valuenow="pulls.total ? Math.round((pulls.done / pulls.total) * 100) : 0" aria-valuemin="0" aria-valuemax="100">
        <i :style="{ width: `${pulls.total ? Math.round((pulls.done / pulls.total) * 100) : 0}%` }"></i>
      </div>
    </div>
    <span v-if="pulls.error" class="meta" role="alert">{{ pulls.error }}</span>
  </div>
</template>

<style scoped>
/* The lines stand in the card's own column, as if the wrapper were not there. */
.local-report { display: contents; }
.meta { font-size: 13.5px; color: var(--ink-2); }
.setup { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; font-size: 13.5px; }
.setup ol { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; }
.setup code { display: block; margin-top: 4px; padding: 6px 10px; background: var(--inset); border-radius: 6px; overflow-wrap: anywhere; user-select: all; }
.pull { display: block; margin-top: 8px; }
.pulling { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; font-size: 13.5px; overflow-wrap: anywhere; }
</style>

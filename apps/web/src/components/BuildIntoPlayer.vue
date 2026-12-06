<script setup lang="ts">
import starter from '../../../../packages/lecture-kit/examples/html/index.html?raw';

// For a player developer: how to show this lecture in their own video player with the Lecture Kit.
defineEmits<{ download: [] }>();
const KIT = 'https://github.com/KAOPUNnawit/knowsis/tree/main/packages/lecture-kit';
const STARTERS = { 'Plain HTML': 'html', Vue: 'vue', Angular: 'angular' };
</script>

<template>
  <div class="pad kit">
    <p>The Lecture Kit shows this lecture’s transcript, chapters, summary and quiz beside your own video player. Pressing a line or an explanation plays that moment.</p>
    <ol class="steps">
      <li>Get the kit and build it, as <a :href="KIT" target="_blank" rel="noopener">its README</a> shows.</li>
      <li>Put this lecture in place of <code>examples/html/lecture.json</code>. <button class="btn" type="button" @click="$emit('download')">Download lecture.json</button></li>
      <li>
        Run one of the starters, then build on it:
        <template v-for="(folder, name, i) in STARTERS" :key="folder">{{ i ? ', ' : '' }}<a :href="`${KIT}/examples/${folder}`" target="_blank" rel="noopener">{{ name }}</a></template>.
      </li>
    </ol>
    <h3>The plain HTML starter</h3>
    <pre tabindex="0"><code>{{ starter }}</code></pre>
  </div>
</template>

<style scoped>
.kit { display: flex; flex-direction: column; gap: 10px; min-width: 0; min-height: 0; overflow: auto; }
.steps { margin: 0; padding-left: 20px; list-style: decimal; }
.steps li { margin-bottom: 10px; }
pre { flex: none; margin: 0; padding: 12px; overflow-x: auto; border: 1px solid var(--rule); border-radius: 8px; font: 12.5px/1.5 var(--f-mono); }
</style>

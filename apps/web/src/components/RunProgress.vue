<script setup lang="ts">
// One panel for every screen that makes material, whichever way the AI is connected: the step in flight, a light that
// blinks while the run goes on, as one model call can take minutes on a computer's own models, and how far the run is
// through its whole Job.
defineProps<{ step: string; fraction: number }>();
</script>

<template>
  <section class="sheet pad now" aria-live="polite">
    <h2><span class="pulse" aria-hidden="true"></span>{{ step }}</h2>
    <div class="bar" role="progressbar" :aria-valuenow="Math.round(fraction * 100)" aria-valuemin="0" aria-valuemax="100">
      <i :style="{ width: `${Math.round(fraction * 100)}%` }"></i>
    </div>
  </section>
</template>

<style scoped>
.now { display: flex; flex-direction: column; gap: 12px; }
</style>

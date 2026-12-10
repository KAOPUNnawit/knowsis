<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';

// A mistyped link, or one from before a screen was renamed. The address stays as typed, and the screen names it.
const route = useRoute();
// The router holds the address percent-encoded; a Thai or spaced address is shown as the person typed it. A broken
// code stays as it is.
const address = computed(() => {
  try {
    return `#${decodeURI(route.fullPath)}`;
  } catch {
    return `#${route.fullPath}`;
  }
});
</script>

<template>
  <header class="head">
    <div>
      <h1>No screen at this address</h1>
      <p class="lede">
        Knowsis has no screen at <code class="mono">{{ address }}</code>. The link may be mistyped, or it may come from an
        older version of the Studio.
      </p>
    </div>
  </header>
  <p><RouterLink class="btn btn-primary" to="/">Go to Home</RouterLink></p>
</template>

<style scoped>
code { overflow-wrap: anywhere; color: var(--ink); }
</style>

<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';

// A mistyped link, or one from before a screen was renamed. The address stays as typed, and the screen names it.
const route = useRoute();
const address = computed(() => `#${route.fullPath}`);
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

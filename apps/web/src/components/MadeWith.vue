<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { GALLERY, type Kind } from '../gallery.ts';
import ExampleCard from './ExampleCard.vue';

// A feature's start screen shows up to three finished examples of its kind from data/gallery.json, and nothing when the Gallery has none.
const props = defineProps<{ kind: Kind }>();
const examples = computed(() => GALLERY.examples.filter((e) => e.kind === props.kind).slice(0, 3));
</script>

<template>
  <section v-if="examples.length" class="section" :aria-labelledby="`made-${kind}-h`">
    <div class="section-h">
      <h2 :id="`made-${kind}-h`">Made with this</h2>
      <RouterLink class="btn" to="/gallery">See all in the Gallery</RouterLink>
    </div>
    <ul class="shots">
      <li v-for="e in examples" :key="e.id"><ExampleCard :example="e" /></li>
    </ul>
  </section>
</template>

<style scoped>
.section-h { align-items: center; }
</style>

<script setup lang="ts">
import { computed } from 'vue';
import { GALLERY, type Kind } from '../gallery.ts';
import ExampleCard from './ExampleCard.vue';

// A feature's start screen shows the finished examples of its kind, or kinds, from data/gallery.json, and nothing when there is none.
const props = defineProps<{ kind: Kind | Kind[] }>();
const kinds = computed(() => [props.kind].flat());
const examples = computed(() => GALLERY.examples.filter((e) => kinds.value.includes(e.kind)));
</script>

<template>
  <section v-if="examples.length" class="section" :aria-labelledby="`made-${kinds[0]}-h`">
    <h2 :id="`made-${kinds[0]}-h`">Made with this</h2>
    <ul class="shots">
      <li v-for="e in examples" :key="e.id"><ExampleCard :example="e" /></li>
    </ul>
  </section>
</template>

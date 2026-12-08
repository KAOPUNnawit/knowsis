<script setup lang="ts">
import { type Gallery, KINDS } from '../gallery.ts';

// A finished example from data/gallery.json: its picture, kind, title and one line, as one link to the live site.
defineProps<{ example: Gallery['examples'][number] }>();
const base = import.meta.env.BASE_URL;
</script>

<template>
  <a class="shot" :href="example.url" target="_blank" rel="noopener">
    <img :src="`${base}gallery/${example.id}.jpg`" alt="" width="640" height="400" loading="lazy" />
    <span class="tag">{{ KINDS[example.kind].one }}</span>
    <h3>{{ example.title }}</h3>
    <p>{{ example.line }}</p>
    <span class="sr">(opens in a new tab)</span>
  </a>
</template>

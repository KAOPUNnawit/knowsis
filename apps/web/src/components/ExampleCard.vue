<script setup lang="ts">
import { type Gallery, KINDS } from '../gallery.ts';

// A finished example from data/gallery.json: its picture, kind, title and one line, as one link to the live site.
// Under a subject heading the title is one level down, so the screen's outline stays in order.
defineProps<{ example: Gallery['examples'][number]; level?: 3 | 4 }>();
const base = import.meta.env.BASE_URL;
</script>

<template>
  <a class="shot" :href="example.url" target="_blank" rel="noopener">
    <img :src="`${base}gallery/${example.id}.jpg`" alt="" width="640" height="400" loading="lazy" />
    <span class="tag">{{ KINDS[example.kind].one }}</span>
    <component :is="`h${level ?? 3}`" class="title">{{ example.title }}</component>
    <p>{{ example.line }}</p>
    <span class="sr">(opens in a new tab)</span>
  </a>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { GALLERY, KINDS, type Kind } from '../gallery.ts';

// A collection is shown once the owner has given its Drive folder; the page never has a dead button.
const collections = GALLERY.collections.filter((c) => c.url);
const kinds = (Object.keys(KINDS) as Kind[]).filter((k) => GALLERY.examples.some((e) => e.kind === k));
const kind = ref<Kind>();
const shown = computed(() => GALLERY.examples.filter((e) => !kind.value || e.kind === kind.value));
</script>

<template>
  <header class="head">
    <div>
      <h1>Gallery</h1>
      <p class="lede">Finished material to open right now, before you make your own. Everything here opens in a new tab.</p>
    </div>
  </header>

  <section v-if="collections.length" class="section" aria-labelledby="collections-h">
    <h2 id="collections-h">Collections on Google Drive</h2>
    <div class="leaves">
      <a v-for="c in collections" :key="c.id" class="leaf" :href="c.url!" target="_blank" rel="noopener">
        <div class="body">
          <span class="code">Google Drive</span>
          <h3>{{ c.title }}</h3>
          <span class="muted">{{ c.holds }}</span>
          <span class="sr">(opens in a new tab)</span>
        </div>
        <span class="margin" aria-hidden="true"></span>
      </a>
    </div>
  </section>

  <section class="section" aria-labelledby="examples-h">
    <div class="section-h">
      <h2 id="examples-h">Interactive examples</h2>
      <div class="seg" role="group" aria-label="Kind of material">
        <button type="button" :aria-pressed="!kind" @click="kind = undefined">All</button>
        <button v-for="k in kinds" :key="k" type="button" :aria-pressed="kind === k" @click="kind = k">{{ KINDS[k].many }}</button>
      </div>
    </div>
    <p class="muted">Made by Knowsis’s author with the prompts and Engines the Studio runs.</p>
    <ul class="shots">
      <li v-for="e in shown" :key="e.id">
        <a class="shot" :href="e.url" target="_blank" rel="noopener">
          <img :src="`${base}gallery/${e.id}.jpg`" alt="" width="640" height="400" loading="lazy" />
          <span class="tag">{{ KINDS[e.kind].one }}</span>
          <h3>{{ e.title }}</h3>
          <p>{{ e.line }}</p>
          <span class="sr">(opens in a new tab)</span>
        </a>
      </li>
    </ul>
  </section>
</template>

<script lang="ts">
const base = import.meta.env.BASE_URL;
</script>

<style scoped>
/* A collection holds two lines, so its leaf is shorter than a course's. */
.leaf { min-height: 116px; }
.leaf .muted { font-size: 13.5px; }
/* The five filter buttons stay on one line on a phone. */
@media (max-width: 420px) { .seg button { min-width: 44px; padding: 0 9px; } }
</style>

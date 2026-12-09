<script setup lang="ts">
import { GALLERY } from '../gallery.ts';

// The two folders MDCU students use, on Google Drive, which they already know. A folder is shown once it has an address.
const doors = GALLERY.collections.filter((c) => c.url);
const ACCENT = ['cvs', 'ns'];
</script>

<template>
  <header class="head">
    <div>
      <h1>For MDCU</h1>
      <p class="lede">The finished material, on Google Drive. If Drive asks, sign in with your Docchula account.</p>
    </div>
  </header>

  <ul class="pillars doors">
    <li v-for="(c, i) in doors" :key="c.id">
      <a class="pillar door" :data-subject="ACCENT[i % ACCENT.length]" :href="c.url!" target="_blank" rel="noopener">
        <span class="eyebrow" lang="th">{{ c.when }}</span>
        <h2>{{ c.title }}</h2>
        <span class="muted">{{ c.holds }}</span>
        <span class="btn btn-primary go" aria-hidden="true">Open in Google Drive</span>
        <span class="sr">Google Drive (opens in a new tab)</span>
      </a>
    </li>
  </ul>
</template>

<style scoped>
/* Two doors, each the whole card: large enough to be the only thing the screen asks. */
.doors { grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); }
.door { height: 100%; min-height: 220px; padding: 22px 22px 24px; color: var(--ink); text-decoration: none; }
.door:hover { border-color: var(--ink-2); border-top-color: var(--accent); }
/* The Thai line is set in the body face, which has Thai letters; the mono face of an eyebrow has none. */
.door .eyebrow { color: var(--accent); font: 600 15px/1.5 var(--f-body); letter-spacing: 0; text-transform: none; }
.door h2 { font-size: clamp(24px, 3.2vw, 30px); line-height: 1.15; }
.door .muted { flex: 1; }
.door .go { align-self: flex-start; margin-top: 10px; }
</style>

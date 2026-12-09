<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { PROMAX } from '../brand.ts';
import { HOW, START } from '../how.ts';

const PILLARS = [
  { id: 'lecture', name: 'Lecture', to: '/lecture', link: 'Open Lecture' },
  { id: 'deck', name: 'Peer Tutoring Studio', to: '/tutoring', link: 'Open Peer Tutoring Studio' },
  { id: 'handout', name: PROMAX, to: '/handout', link: `Open ${PROMAX}` },
] as const;
</script>

<template>
  <header class="head">
    <div>
      <h1>Guide</h1>
      <p class="lede">Five steps from nothing to a finished handout, then how each of the three pillars works.</p>
    </div>
  </header>

  <section class="section" aria-labelledby="start-h">
    <h2 id="start-h">Start here</h2>
    <ol class="sheet pad steps">
      <li v-for="step in START" :key="step.title">
        <b>{{ step.title }}</b>
        <span>{{ step.text }}</span>
        <RouterLink :to="step.to">{{ step.link }}</RouterLink>
      </li>
    </ol>
  </section>

  <section class="section" aria-labelledby="pillars-h">
    <h2 id="pillars-h">How each pillar works</h2>
    <section v-for="p in PILLARS" :key="p.id" class="sheet pad" :aria-labelledby="`how-${p.id}`">
      <h3 :id="`how-${p.id}`">{{ p.name }}</h3>
      <ul class="steps">
        <li v-for="step in HOW[p.id]" :key="step.title"><b>{{ step.title }}</b> <span>{{ step.text }}</span></li>
      </ul>
      <RouterLink :to="p.to">{{ p.link }}</RouterLink>
    </section>
  </section>
</template>

<style scoped>
.steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 12px; max-width: 72ch; color: var(--ink-2); overflow-wrap: anywhere; }
.steps b { display: block; color: var(--ink); }
.steps li > a { display: block; margin-top: 4px; }
section.sheet { margin-top: 12px; }
</style>

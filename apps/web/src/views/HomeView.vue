<script setup lang="ts">
import { describeChoice } from '@knowsis/ai/catalog';
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import ExampleCard from '../components/ExampleCard.vue';
import PillarArt from '../components/PillarArt.vue';
import { anyConnection, roles } from '../ai.ts';
import { GALLERY, KINDS, type Kind } from '../gallery.ts';
import type { AnyJob } from '../job-zip.ts';
import { JOB_KIND, JOB_SCREEN, jobTitle, listAllJobs } from '../jobs.ts';
import { judging } from '../judge.ts';

const example = (kind: Kind) => GALLERY.examples.find((e) => e.kind === kind);
// The three pillars, in the README's order. Each accent is one of the handout template's subject colours.
const PILLARS = [
  { id: 'lecture', accent: 'resp', to: '/lecture', name: 'Lecture', from: 'From a lecture video', gets: 'Captions, chapters, a summary, and a quiz that jumps to the moment each idea was taught.', example: undefined },
  { id: 'deck', accent: 'ns', to: '/tutoring', name: 'Peer Tutoring Studio', from: 'From handouts and past papers', gets: 'A student deck, a tutor deck and print-ready PDFs, built around the questions the exam asks.', example: example('deck') },
  { id: 'handout', accent: 'cvs', to: '/handout', name: 'Handout ProMax', from: 'From a lecture PDF', gets: 'A GoodNotes-ready handout: cited bullets, terms to tape over, diagrams and past-paper items.', example: example('handout') },
] as const;
const TOOLS = [
  { to: '/case', name: 'Case presentation', line: 'An interactive case deck with a tutor view.' },
  { to: '/spot', name: 'Spot test', line: 'A printable spot test from an answer key.' },
  { to: '/playground', name: 'Playground', line: 'A game or study tool from an idea in plain words.' },
];
// One finished example of each kind; the Gallery has the rest.
const shots = (Object.keys(KINDS) as Kind[]).flatMap((kind) => example(kind) ?? []);

const recent = ref<AnyJob[]>([]);
onMounted(async () => (recent.value = (await listAllJobs()).slice(0, 3)));
</script>

<template>
  <header class="hero">
    <p class="eyebrow">Knowsis Studio</p>
    <h1>What do you want to make today?</h1>
    <p class="lede">Start from your own lecture. Every fact cites its slide, a second AI checks it, and nothing is shared until you approve it.</p>
    <p class="status" role="status">
      <template v-if="judging"><span class="v v-ok">Judge mode</span><span>The AI runs on Knowsis’s account. Pick a pillar and use a sample.</span></template>
      <template v-else-if="anyConnection"><span class="v v-ok">Ready</span><span>{{ describeChoice(roles.writer) }} writes, {{ describeChoice(roles.verifier) }} checks.</span></template>
      <template v-else><span class="v v-warn">First step</span><span>No AI is connected yet. <RouterLink to="/connections">Connect an AI</RouterLink> with a key or a local model.</span></template>
    </p>
  </header>

  <section aria-labelledby="pillars-h">
    <h2 id="pillars-h" class="sr">The three pillars</h2>
    <ul class="pillars">
      <li v-for="p in PILLARS" :key="p.id" class="pillar" :data-subject="p.accent">
        <PillarArt :pillar="p.id" />
        <p class="eyebrow">{{ p.from }}</p>
        <h3>{{ p.name }}</h3>
        <p class="muted">{{ p.gets }}</p>
        <div class="actions">
          <RouterLink class="btn btn-primary" :to="p.to" :aria-label="`Start ${p.name}`">Start</RouterLink>
          <a v-if="p.example" class="btn" :href="p.example.url" target="_blank" rel="noopener">See an example<span class="sr"> of {{ p.name }}: {{ p.example.title }} (opens in a new tab)</span></a>
        </div>
      </li>
    </ul>
  </section>

  <section class="section" aria-labelledby="tools-h">
    <h2 id="tools-h">More tools</h2>
    <div class="sheet rows">
      <RouterLink v-for="t in TOOLS" :key="t.to" class="row tool" :to="t.to">
        <b>{{ t.name }}</b><span class="meta">{{ t.line }}</span>
      </RouterLink>
    </div>
  </section>

  <section v-if="recent.length" class="section" aria-labelledby="continue-h">
    <h2 id="continue-h">Continue</h2>
    <div class="sheet rows">
      <div v-for="job in recent" :key="job.id" class="row">
        <div class="what"><b>{{ jobTitle(job) }}</b><span class="meta">{{ JOB_KIND[job.kind] }}</span></div>
        <RouterLink class="btn" :to="{ path: JOB_SCREEN[job.kind], query: { job: job.id } }" :aria-label="`Open ${jobTitle(job)}`">Open</RouterLink>
      </div>
    </div>
  </section>

  <section class="section" aria-labelledby="examples-h">
    <div class="section-h">
      <h2 id="examples-h">Finished examples</h2>
      <RouterLink to="/gallery">See all {{ GALLERY.examples.length }} in the Gallery</RouterLink>
    </div>
    <ul class="shots">
      <li v-for="e in shots" :key="e.id">
        <ExampleCard :example="e" />
      </li>
    </ul>
  </section>
</template>

<style scoped>
/* One example of each kind sits on one line where the screen is wide enough. */
.shots { grid-template-columns: repeat(auto-fit, minmax(204px, 1fr)); }
</style>

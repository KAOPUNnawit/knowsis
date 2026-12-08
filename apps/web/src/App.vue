<script setup lang="ts">
import { describeChoice } from '@knowsis/ai/catalog';
import { nextTick, ref, watch } from 'vue';
import { RouterLink, RouterView, START_LOCATION, useRoute, useRouter } from 'vue-router';
import { anyConnection, preset, roles } from './ai.ts';
import { detectCompanion, local } from './companion.ts';
import { checkJudge, judging } from './judge.ts';

void detectCompanion();
void checkJudge();

// Flags still waiting for a Review across saved handouts, refreshed on every screen change.
const route = useRoute();
const waiting = ref(0);
// On a phone the sidebar is a bar with a Menu button. The menu closes when a link is chosen, on Escape, on a tap on the
// screen below, when focus moves on to that screen, and when the browser goes back or forward. The first screen
// finishing its load does not close it, so a menu opened meanwhile stays open.
const menuOpen = ref(false);
const menuButton = ref<HTMLButtonElement>();
const screen = ref<HTMLElement>();
function onKey(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  menuOpen.value = false;
  menuButton.value?.focus();
}
// Escape closes the menu wherever the focus is, so the key is heard on the page while the menu is open.
watch(menuOpen, (open) => (open ? document.addEventListener('keydown', onKey) : document.removeEventListener('keydown', onKey)));
async function closeOnLink(event: MouseEvent) {
  if (!menuOpen.value || !(event.target as Element).closest('a')) return;
  menuOpen.value = false;
  // The chosen link is hidden with the menu; the focus goes on to the screen, not back to the top of the page.
  await nextTick();
  screen.value?.focus({ preventScroll: true });
}
function closeOnLeaving(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && !(event.currentTarget as Element).contains(event.relatedTarget)) menuOpen.value = false;
}
useRouter().afterEach((_to, from) => {
  if (from !== START_LOCATION) menuOpen.value = false;
});
watch(
  () => route.fullPath,
  async () => {
    const { listJobs } = await import('./jobs.ts');
    const jobs = await listJobs();
    waiting.value = jobs.reduce((n, j) => n + j.flags.filter((f) => !j.reviews.some((r) => r.flagId === f.id)).length, 0);
  },
  { immediate: true },
);

const main = [
  { to: '/', label: 'Home' },
  { to: '/library', label: 'Library' },
  { to: '/lecture', label: 'Lecture' },
  { to: '/tutoring', label: 'Peer Tutoring Studio' },
  { to: '/handout', label: 'Handout ProMax' },
  { to: '/case', label: 'Case presentation' },
  { to: '/spot', label: 'Spot test' },
  { to: '/playground', label: 'Playground' },
  { to: '/review', label: 'Review' },
  { to: '/gallery', label: 'Gallery' },
];
</script>

<template>
  <div class="app">
    <aside class="side" aria-label="Knowsis" @click="closeOnLink" @focusout="closeOnLeaving">
      <div class="brand">
        <svg width="24" height="24" viewBox="36 21 88 88" fill="currentColor" aria-hidden="true">
          <path d="M39,33.9 C52,32.4 64,35 73.2,40.2 C66.2,44.6 63,49.8 63,56 C63,63.6 66.6,70.6 73,76 L73,82.9 C65,78.4 52,76.3 39,76.9 Z M121,33.9 C108,32.4 96,35 86.8,40.2 C93.8,44.6 97,49.8 97,56 C97,63.6 93.4,70.6 87,76 L87,82.9 C95,78.4 108,76.3 121,76.9 Z M80,37.6 C80.6,48 83.4,54.4 92.6,55.6 C83.4,56.8 80.6,63 80,72.6 C79.4,63 76.6,56.8 67.4,55.6 C76.6,54.4 79.4,48 80,37.6 Z M54.6,88.3 Q80,92.2 105.4,88.3 Q80,101.7 54.6,88.3 Z" />
        </svg>
        Knowsis
        <button ref="menuButton" class="btn menu" type="button" :aria-expanded="menuOpen" aria-controls="side-menu" @click="menuOpen = !menuOpen">Menu</button>
      </div>
      <div id="side-menu" class="side-menu" :class="{ open: menuOpen }">
        <RouterLink class="btn btn-primary" to="/handout">New material</RouterLink>
        <nav class="nav" aria-label="Main">
          <RouterLink v-for="item in main" :key="item.to" :to="item.to">
            {{ item.label }}<span v-if="item.to === '/review' && waiting" class="count">{{ waiting }}</span>
          </RouterLink>
        </nav>
        <div class="model">
          <template v-if="anyConnection">
            <span class="eyebrow">Preset · {{ preset.name }}</span>
            <span>{{ describeChoice(roles.writer) }} writes</span>
            <span>{{ describeChoice(roles.verifier) }} checks</span>
          </template>
          <template v-else>
            <span class="eyebrow">No AI connected yet</span>
            <span>Add a key or a local model to start.</span>
          </template>
          <span v-if="judging" class="mode on" role="status">Judge mode: AI runs on Knowsis’s account</span>
          <span v-else class="mode" :class="{ on: local.version }">{{ local.version ? `Knowsis Local · Companion ${local.version}` : 'Knowsis Web' }}</span>
          <RouterLink to="/connections">AI connections</RouterLink>
        </div>
      </div>
    </aside>
    <main ref="screen" class="main" tabindex="-1" @click="menuOpen = false">
      <div class="wrap">
        <!-- The Review screen loads its handout once, so another handout mounts it again. -->
        <RouterView :key="route.name === 'review' ? route.fullPath : ''" />
      </div>
    </main>
  </div>
</template>

<style scoped>
.mode { margin-top: 6px; font: 500 11.5px var(--f-mono); letter-spacing: 0.04em; color: var(--ink-2); }
.mode.on { color: var(--ok); }
</style>

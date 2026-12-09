<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, ref, shallowRef, watch } from 'vue';
import { RouterLink, RouterView, START_LOCATION, useRoute, useRouter } from 'vue-router';
import { anyConnection, doing, preset } from './ai.ts';
import { detectCompanion, local } from './companion.ts';
import { checkJudge, judging } from './judge.ts';
import { MARK } from './mark.ts';
// The history is not what a first screen waits for, so its code loads beside it.
const RecentJobs = defineAsyncComponent(() => import('./components/RecentJobs.vue'));

void detectCompanion();
void checkJudge();

// Flags still waiting for a Review across saved handouts, counted again on every screen change and every Job this tab stores.
const route = useRoute();
const waiting = ref(0);
// On a phone the sidebar is a bar with a Menu button. The menu closes when a link is chosen, on Escape, on a tap on the
// screen below, when focus moves on to that screen, and when the browser goes back or forward. The first screen
// finishing its load does not close it, so a menu opened meanwhile stays open.
const menuOpen = ref(false);
const reopened = ref(0);
// A screen opened again is a new mount at the address in view, where the router's scroll rule keeps the place.
function reopen() {
  reopened.value++;
  scrollTo(0, 0);
}
const menuButton = ref<HTMLButtonElement>();
const screen = ref<HTMLElement>();
function onKey(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  menuOpen.value = false;
  menuButton.value?.focus();
}
// Escape closes the menu wherever the focus is, so the key is heard on the page while the menu is open.
watch(menuOpen, (open) => (open ? document.addEventListener('keydown', onKey) : document.removeEventListener('keydown', onKey)));
// Heard before the link itself hears the click: a screen already loaded opens at once, and that closes the menu first.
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
// The Jobs' code stays out of the first download, so its count of stores is watched once it has loaded.
const jobStore = shallowRef<typeof import('./jobs.ts')>();
void import('./jobs.ts').then((store) => (jobStore.value = store));
watch([() => route.fullPath, () => jobStore.value?.stored.value], async () => {
  const saved = (await jobStore.value?.listJobs()) ?? [];
  waiting.value = saved.reduce((n, j) => n + j.flags.filter((f) => !j.reviews.some((r) => r.flagId === f.id)).length, 0);
});

// A save the Jobs' code refused because another tab deleted the Job; the line goes when the address changes.
const refused = computed(() => jobStore.value?.deleted.value !== undefined);
watch(() => route.fullPath, () => jobStore.value && (jobStore.value.deleted.value = undefined));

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
  { to: '/misc', label: 'Miscellaneous' },
];
</script>

<template>
  <div class="app">
    <aside class="side" aria-label="Knowsis" @click.capture="closeOnLink" @focusout="closeOnLeaving">
      <div class="brand">
        <!-- eslint-disable-next-line vue/no-v-html -- the shapes come from our own favicon.svg -->
        <svg width="24" height="24" :viewBox="MARK.viewBox" fill="currentColor" aria-hidden="true" v-html="MARK.shapes" />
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
        <RecentJobs @reopen="reopen" />
        <div class="model">
          <template v-if="anyConnection">
            <span class="eyebrow">Preset · {{ preset.name }}</span>
            <span>{{ doing('writer') }}</span>
            <span>{{ doing('verifier') }}</span>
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
        <!-- A screen loads its Job once, so another Job in the address mounts it again, and so does a Recent row whose
             Job the address already names while the screen shows another. -->
        <RouterView :key="`${String(route.query.job ?? '')} ${reopened}`" />
        <!-- Last in the screen, so it holds to the bottom of the window however far the screen is scrolled. -->
        <p v-if="refused" class="toast" role="alert">
          {{ jobStore?.DELETED }}
          <RouterLink class="btn" to="/library">Open the Library</RouterLink>
        </p>
      </div>
    </main>
  </div>
</template>

<style scoped>
.mode { margin-top: 6px; font: 500 11.5px var(--f-mono); letter-spacing: 0.04em; color: var(--ink-2); }
.mode.on { color: var(--ok); }
</style>

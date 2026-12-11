<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { current, live } from '../handout-live.ts';
import { JOB_KIND, jobTitle, jobTo, listAllJobs, shown, stored } from '../jobs.ts';
import { type AnyJob } from '../job-zip.ts';
import { tabRuns } from '../runs.ts';
import { askToNotify, canNotify, permission } from '../notify.ts';
import { jobStatus, statusWords } from '../status.ts';

const LIMIT = 5;
// The button goes once the browser has an answer; the keyboard's place moves to the link above it, not to the top of the page.
// A screen reader hears the answer once, from a line that stays once it is there: the line a person sees comes and goes
// with each Job. It is not on the page before the press, so a screen's own status line stays the only one.
const guide = ref<{ $el: HTMLElement }>();
const TOLD = 'You will be told when it finishes';
const said = ref('');
async function ask() {
  await askToNotify();
  if (permission.value === 'default') return;
  guide.value?.$el.focus();
  if (permission.value === 'granted') said.value = TOLD;
}
const route = useRoute();
const router = useRouter();
const emit = defineEmits<{ reopen: [] }>();
/**
 * Heard before the link itself hears the click. The row of the Job on screen goes nowhere: its address may differ from
 * the one in view, and going there would load the screen again. Any other row whose address is the one in view asks the
 * screen to open its Job again, as the router does nothing for it. A click that opens the link elsewhere is left alone.
 */
function reopen(event: MouseEvent, row: { open: boolean; to: { path: string; query: { job: string } } }) {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  if (row.open) event.preventDefault();
  else if (router.resolve(row.to).fullPath === route.fullPath) emit('reopen');
}
const jobs = ref<AnyJob[]>([]);

// The saved Jobs are read again when this tab stores one and when the screen changes, which is when another tab's work shows.
let reads = 0;
watch(
  [() => route.fullPath, stored],
  async () => {
    const read = ++reads;
    const all = (await listAllJobs()).slice(0, LIMIT);
    if (read === reads) jobs.value = all;
  },
  { immediate: true },
);

// A handout mid-run shows the Job the runner has, as the Library does; the row follows the run without a new read.
const rows = computed(() =>
  jobs.value.map((saved) => {
    const job = saved.kind === 'handout' ? current(saved) : saved;
    const run = saved.kind === 'handout' ? live[saved.id] : tabRuns[saved.id];
    // Mid-run the runner's Job is ahead of the one saved, whose Stages are read again only after its save.
    const state = jobStatus(run?.step !== undefined && run.job ? (run.job as AnyJob) : job, run);
    const status = statusWords(state);
    const title = jobTitle(job);
    return { id: saved.id, open: shown.value === saved.id, to: jobTo(saved), title, running: state.state === 'running', ...status, name: `${title}, ${JOB_KIND[saved.kind]}, ${status.words}` };
  }),
);
</script>

<template>
  <div class="recent">
    <nav v-if="rows.length" class="nav" aria-label="Recent">
      <!-- The router calls every Job of a screen its current page, as it leaves the address's ?job out; only the Job the screen shows is. -->
      <RouterLink v-for="row in rows" :key="row.id" :to="row.to" :aria-label="row.name" :aria-current="row.open ? 'page' : undefined" @click.capture="reopen($event, row)">
        <span class="title">{{ row.title }}</span>
        <span v-if="row.running" class="live" aria-hidden="true" />
        <span v-else-if="row.note" class="note" :class="row.tone">{{ row.note }}</span>
      </RouterLink>
    </nav>
    <!-- The Library is not in the menu: this opens it, to export, import, delete or put back a Job, also when there is none yet. -->
    <RouterLink class="all" to="/library">All Jobs</RouterLink>
    <RouterLink ref="guide" class="all" to="/guide">Guide</RouterLink>
    <template v-if="canNotify && rows.some((row) => row.running)">
      <button v-if="permission === 'default'" class="all" type="button" @click="ask">Tell me when it finishes</button>
      <p v-else-if="permission === 'granted'" class="all" aria-hidden="true">{{ TOLD }}</p>
    </template>
    <p v-if="said" class="sr" role="status">{{ said }}</p>
  </div>
</template>

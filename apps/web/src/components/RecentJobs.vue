<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { current, live } from '../handouts.ts';
import { JOB_KIND, JOB_SCREEN, jobTitle, listAllJobs, shown, stored } from '../jobs.ts';
import { type AnyJob } from '../job-zip.ts';
import { tabRuns } from '../runs.ts';
import { type JobStatus, jobStatus } from '../status.ts';

const LIMIT = 5;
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

/** What a row says at its right end, how that reads, and what a screen reader says of the Job. A running Job gets the dot. */
function show(status: JobStatus): { note?: string; tone?: string; words: string } {
  switch (status.state) {
    case 'running':
      return { words: status.fraction === undefined ? 'running' : `running, ${Math.round(status.fraction * 100)} percent` };
    case 'stopped':
      return { note: 'Stopped', tone: 'bad', words: `Stopped: ${status.reason}` };
    case 'waiting':
      return { note: 'Approve plan', tone: 'warn', words: 'Approve plan' };
    case 'review':
      return { note: `Review ${status.open}`, tone: 'warn', words: `Review ${status.open} open ${status.open === 1 ? 'Flag' : 'Flags'}` };
    case 'paused':
      return { note: `${status.done} of ${status.of}`, words: `${status.done} of ${status.of} Stages done` };
    case 'done':
      return { words: 'done' };
  }
}

// A handout mid-run shows the Job the runner has, as the Library does; the row follows the run without a new read.
const rows = computed(() =>
  jobs.value.map((saved) => {
    const job = saved.kind === 'handout' ? current(saved) : saved;
    const state = jobStatus(job, saved.kind === 'handout' ? live[saved.id] : tabRuns[saved.id]);
    const status = show(state);
    const title = jobTitle(job);
    return { id: saved.id, open: shown.value === saved.id, to: { path: JOB_SCREEN[saved.kind], query: { job: saved.id } }, title, running: state.state === 'running', ...status, name: `${title}, ${JOB_KIND[saved.kind]}, ${status.words}` };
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
    <RouterLink class="all" to="/guide">Guide</RouterLink>
  </div>
</template>

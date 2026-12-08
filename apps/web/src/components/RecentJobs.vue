<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { current, live, turns } from '../handouts.ts';
import { JOB_KIND, JOB_SCREEN, jobTitle, listAllJobs } from '../jobs.ts';
import { type AnyJob } from '../job-zip.ts';
import { tabRuns } from '../runs.ts';
import { type JobStatus, jobStatus } from '../status.ts';

const LIMIT = 5;
const route = useRoute();
const jobs = ref<AnyJob[]>([]);

// The saved Jobs are read again when the screen changes, when the handout runner ends a turn, and when a run starts or ends.
const runningIds = computed(() =>
  [...Object.keys(tabRuns), ...Object.keys(live).filter((id) => live[id]!.step !== undefined)].sort().join(),
);
let reads = 0;
watch(
  [() => route.fullPath, turns, runningIds],
  async () => {
    const read = ++reads;
    const all = (await listAllJobs()).slice(0, LIMIT);
    if (read === reads) jobs.value = all;
  },
  { immediate: true },
);

/** What the chip says, how it looks, and what a screen reader says of it. */
function show(status: JobStatus): { chip: string; tone: string; words: string } {
  switch (status.state) {
    case 'running': {
      if (status.fraction === undefined) return { chip: 'Running', tone: 'tag', words: 'running' };
      const percent = Math.round(status.fraction * 100);
      return { chip: `Running ${percent}%`, tone: 'tag', words: `running, ${percent} percent` };
    }
    case 'stopped':
      return { chip: 'Stopped', tone: 'v-bad', words: `stopped, ${status.reason}` };
    case 'waiting':
      return { chip: 'Approve plan', tone: 'v-warn', words: 'waiting for you to approve the topic plan' };
    case 'review':
      return { chip: `Review ${status.open}`, tone: 'v-warn', words: `${status.open} ${status.open === 1 ? 'Flag' : 'Flags'} to review` };
    case 'paused':
      return { chip: `${status.done} of ${status.of} done`, tone: 'tag', words: `paused, ${status.done} of ${status.of} Stages done` };
    case 'done':
      return { chip: 'Done', tone: 'v-ok', words: 'done' };
  }
}

// A handout mid-run shows the Job the runner has, as the Library does; the chip follows the run without a new read.
const rows = computed(() =>
  jobs.value.map((saved) => {
    const job = saved.kind === 'handout' ? current(saved) : saved;
    const status = show(jobStatus(job, saved.kind === 'handout' ? live[saved.id] : tabRuns[saved.id]));
    const title = jobTitle(job);
    const open = route.path === JOB_SCREEN[saved.kind] && route.query.job === saved.id;
    return { id: saved.id, open, to: { path: JOB_SCREEN[saved.kind], query: { job: saved.id } }, title, kind: JOB_KIND[saved.kind], ...status, name: `${title}, ${JOB_KIND[saved.kind]}, ${status.words}` };
  }),
);
</script>

<template>
  <div v-if="rows.length" class="recent">
    <p id="recent-h" class="nav-label">Recent</p>
    <nav class="nav" aria-labelledby="recent-h">
      <!-- The router calls every Job of a screen its current page, as it leaves the address's ?job out; only the open Job is. -->
      <RouterLink v-for="row in rows" :key="row.id" :to="row.to" :aria-label="row.name" :aria-current="row.open ? 'page' : undefined">
        <span class="what">
          <span class="title">{{ row.title }}</span>
          <span class="kind">{{ row.kind }}<span class="tag" :class="row.tone">{{ row.chip }}</span></span>
        </span>
      </RouterLink>
    </nav>
  </div>
</template>

<script setup lang="ts">
import { DECK_STAGES, LECTURE_STAGES, STAGES } from '@synapse/pipelines';
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { download } from '../files.ts';
import { exportJob, importJob, listAllJobs } from '../jobs.ts';
import { type AnyJob, zipName } from '../job-zip.ts';

// Phase 0 shell: the courses come from the real MDCU material this project started from.
const courses = [
  { code: 'CVS I', subject: 'cvs', name: 'Cardiovascular System I', items: ['Peer tutoring deck: 54 concept cards, 223 questions', 'Tutoring video CVS EP.1'] },
  { code: 'RS I', subject: 'resp', name: 'Respiratory System I', items: ['Peer tutoring deck', 'Case: idiopathic pulmonary fibrosis', 'Game: PFT Labyrinth Escape'] },
  { code: 'NS I', subject: 'ns', name: 'Nervous System I', items: ['Peer tutoring deck', 'Spot trainer: 96 structures in 7 labs'] },
  { code: 'GI I', subject: 'gi', name: 'Alimentary System I', items: ['19 follow-along handouts', 'Interactive study pages'] },
];

const KIND = { handout: 'Handout', deck: 'Deck', lecture: 'Lecture' } as const;
const SCREEN = { handout: '/handout', deck: '/tutoring', lecture: '/lecture' } as const;
const STAGE_COUNT = { handout: STAGES.length, deck: DECK_STAGES.length, lecture: LECTURE_STAGES.length } as const;

const jobs = ref<AnyJob[]>([]);
const notice = ref<{ text: string; failed: boolean }>();

onMounted(async () => {
  jobs.value = await listAllJobs();
});

const title = (job: AnyJob) => (job.kind === 'deck' ? job.course : job.title);
const progress = (job: AnyJob) => {
  const flags = job.kind === 'handout' && job.flags.length ? ` · ${job.reviews.length} of ${job.flags.length} flags reviewed` : '';
  return `${KIND[job.kind]} · ${job.done.length} of ${STAGE_COUNT[job.kind]} Stages done${flags}`;
};

async function exportZip(job: AnyJob) {
  notice.value = undefined;
  try {
    download(zipName(job), await exportJob(job));
  } catch (e) {
    notice.value = { text: e instanceof Error ? e.message : String(e), failed: true };
  }
}

async function importZip(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const kept = await importJob(file, (job) =>
      confirm(`This browser already has the ${KIND[job.kind].toLowerCase()} "${title(job)}". Replace it with the one in the ZIP? Its Stage, flags and reviews are replaced too.`),
    );
    notice.value = { text: kept ? `Imported the ${KIND[kept.kind].toLowerCase()} "${title(kept)}".` : 'Nothing was imported.', failed: false };
    jobs.value = await listAllJobs();
  } catch (e) {
    notice.value = { text: e instanceof Error ? e.message : String(e), failed: true };
  }
}
</script>

<template>
  <header class="head">
    <div>
      <p class="eyebrow">Library · preview build</p>
      <h1>Library</h1>
      <p class="lede">
        Every handout, deck, lecture and game built for your courses, and what still needs a person's review before
        classmates see it. This preview shows the layout; the pipelines arrive with the Phase 1 tickets.
      </p>
    </div>
  </header>

  <section class="section" aria-labelledby="jobs-h">
    <div class="section-h">
      <h2 id="jobs-h">Your Jobs</h2>
      <label class="btn">Import ZIP<input class="sr" type="file" accept=".zip,application/zip" @change="importZip" /></label>
    </div>
    <p v-if="notice" class="inset" :class="{ err: notice.failed }" :role="notice.failed ? 'alert' : 'status'">{{ notice.text }}</p>
    <div class="sheet rows">
      <div v-for="job in jobs" :key="job.id" class="row">
        <div class="what">
          <b>{{ title(job) }}</b>
          <span class="meta">{{ progress(job) }}</span>
        </div>
        <RouterLink class="btn btn-quiet" :to="{ path: SCREEN[job.kind], query: { job: job.id } }">Open</RouterLink>
        <button class="btn" type="button" :aria-label="`Export ZIP of ${title(job)}`" @click="exportZip(job)">Export ZIP</button>
      </div>
      <p v-if="!jobs.length" class="row muted">No Jobs in this browser yet. Start one from New material, or import a ZIP made on another computer.</p>
    </div>
  </section>

  <section class="section" aria-labelledby="courses-h">
    <div class="section-h">
      <h2 id="courses-h">Courses</h2>
      <span class="muted">Year 1 · MDCU</span>
    </div>
    <div class="leaves">
      <article v-for="course in courses" :key="course.code" class="leaf" :data-subject="course.subject">
        <div class="body">
          <span class="code">{{ course.code }}</span>
          <h3>{{ course.name }}</h3>
          <ul>
            <li v-for="line in course.items" :key="line">{{ line }}</li>
          </ul>
        </div>
        <span class="margin" aria-hidden="true"></span>
      </article>
    </div>
  </section>
</template>

<style scoped>
.err { color: var(--bad); }
label.btn { position: relative; }
</style>

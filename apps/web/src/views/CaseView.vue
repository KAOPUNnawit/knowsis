<script setup lang="ts">
import { checkPublishGate } from '@knowsis/core';
import { CASE_STAGES, type CaseJob, type CaseStage, type LectureSource, newCaseJob, nextCaseStage, runCase } from '@knowsis/pipelines';
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { gateway } from '../ai.ts';
import { caseUrl } from '../cases.ts';
import { errorText } from '../errors.ts';
import { fileBytes, listCases, opened, putFile, saveCase } from '../jobs.ts';
import { renderPdf } from '../pdf.ts';

const STAGE_TEXT: Record<CaseStage, [string, string]> = {
  web: ['Web sources', 'Open credible guidelines and review pages'],
  plan: ['Slide plan', 'Structure the talk, sections and timing'],
  flow: ['Mechanism flowchart', 'Build the cause-and-effect boxes from cited pages'],
  slides: ['Slides', 'Write each interactive slide with citations'],
  factcheck: ['Fact-check', 'Check every claim blind against its cited pages'],
};

const route = useRoute();
const job = ref<CaseJob>();
const starting = ref(false);
const files = ref<File[]>([]);
const course = ref('');
const caseText = ref('');
const minutes = ref<string | number>('');
const busy = ref<string>();
const progress = ref(0);
const error = ref<string>();
const running = computed(() => Boolean(busy.value));
const next = computed(() => (job.value ? nextCaseStage(job.value) : undefined));
const writtenSlides = computed(() => (job.value?.slides ?? []).filter(Boolean).length);
const openFlags = computed(() => job.value?.flags.filter((f) => !job.value!.reviews.some((r) => r.flagId === f.id)).length ?? 0);
const publishLock = computed(() => {
  const current = job.value;
  if (!current?.done.includes('factcheck')) return 'Publishing waits for the fact-check.';
  const gate = checkPublishGate(current.flags, current.reviews);
  return gate.ok ? '' : `Publishing stays locked until ${gate.blocking.length === 1 ? 'the high-severity flag is' : `${gate.blocking.length} high-severity flags are`} approved, edited or rejected.`;
});

onMounted(async () => {
  job.value = opened(await listCases(), route.query.job);
});

const stageClass = (stage: CaseStage) => (job.value?.done.includes(stage) ? 'step done' : running.value && next.value === stage ? 'step now' : 'step');

function stageNote(stage: CaseStage): string {
  const c = job.value;
  if (!c?.done.includes(stage)) return running.value && next.value === stage && busy.value ? busy.value : STAGE_TEXT[stage][1];
  if (stage === 'web') return c.opened.length ? `${c.opened.length} web page${c.opened.length === 1 ? '' : 's'} opened` : 'Course files only';
  if (stage === 'plan') return `${c.plan?.slides.length ?? 0} slides, ${c.plan?.sections.length ?? 0} sections`;
  if (stage === 'flow') return `${Object.keys(c.flow?.flow.nodes ?? {}).length} boxes, ${c.flow?.flow.edges.length ?? 0} arrows`;
  if (stage === 'slides') return `${writtenSlides.value} slides`;
  const high = c.flags.filter((f) => f.severity === 'high').length;
  return `${c.flags.length} flag${c.flags.length === 1 ? '' : 's'}, ${high} high`;
}

const pick = (event: Event) => {
  files.value = [...((event.target as HTMLInputElement).files ?? [])].filter((f) => f.type === 'application/pdf');
};

async function start() {
  if (!files.value.length || !course.value.trim() || !caseText.value.trim()) return;
  error.value = undefined;
  const id = `c-${Date.now().toString(36)}`;
  try {
    const sources: LectureSource[] = [];
    for (const [n, file] of files.value.entries()) {
      const sourceId = `f${n + 1}`;
      busy.value = `Reading ${file.name}`;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const pages = await renderPdf(bytes, (done, total) => {
        busy.value = `Rendering ${file.name}: page ${done} of ${total}`;
        progress.value = done / total;
      });
      await putFile(`pdf:${id}:${sourceId}`, bytes);
      for (const p of pages) {
        await putFile(`full:${id}:${sourceId}:${p.info.page}`, p.full);
        await putFile(`view:${id}:${sourceId}:${p.info.page}`, p.view);
      }
      sources.push({ id: sourceId, name: file.name, pageCount: pages.length, pages: pages.map((p) => p.info) });
    }
    const mins = Number(minutes.value);
    const parsedMinutes = String(minutes.value).trim() && Number.isFinite(mins) && mins > 0 ? mins : undefined;
    job.value = newCaseJob(id, sources, { course: course.value.trim(), text: caseText.value.trim(), ...(parsedMinutes ? { minutes: parsedMinutes } : {}) });
    starting.value = false;
    files.value = [];
    await saveCase(job.value);
    await run();
  } catch (e) {
    error.value = errorText(e, 'Building the case');
    busy.value = undefined;
  }
}

async function run() {
  const current = job.value;
  if (!current) return;
  error.value = undefined;
  const id = current.id;
  try {
    busy.value = 'Starting…';
    job.value = await runCase(current, {
      gateway: await gateway(),
      pdf: (s) => fileBytes(`pdf:${id}:${s}`),
      image: (s, p, size = 'view') => fileBytes(`${size}:${id}:${s}:${p}`),
      save: async (j) => {
        job.value = j;
        await saveCase(j);
      },
      progress: (text, fraction) => {
        busy.value = text;
        progress.value = fraction;
      },
    });
  } catch (e) {
    error.value = errorText(e, 'Running the case');
  } finally {
    busy.value = undefined;
  }
}

const preview = (view: 'student' | 'tutor') => job.value && window.open(caseUrl(job.value, view), '_blank');
</script>

<template>
  <header class="head">
    <div>
      <p class="crumbs"><span>Case presentation</span></p>
      <h1>{{ job?.plan?.title ?? 'Case presentation' }}</h1>
      <p class="lede">Turn a case and your course files into an interactive slide deck with a tutor view, per-slide QR codes and a checked sources list.</p>
    </div>
    <div class="actions">
      <button v-if="job?.done.includes('slides')" class="btn" type="button" @click="preview('student')">Preview student deck</button>
      <button v-if="job?.done.includes('slides')" class="btn" type="button" @click="preview('tutor')">Preview tutor view</button>
      <RouterLink v-if="job?.done.includes('factcheck') && job.flags.length" class="btn" :to="{ path: '/case/review', query: { job: job.id } }">
        {{ openFlags ? `Review ${openFlags} flag${openFlags === 1 ? '' : 's'}` : 'See the Review' }}
      </RouterLink>
      <button v-if="job && next && !running" class="btn btn-primary" type="button" @click="run">Continue: {{ STAGE_TEXT[next][0] }}</button>
      <button v-if="job && !starting" class="btn" type="button" :disabled="running" @click="starting = true">New case</button>
    </div>
  </header>

  <p v-if="job?.done.includes('factcheck') && publishLock" class="inset lock" role="status">{{ publishLock }}</p>

  <section v-if="!job || starting" class="sheet pad start" aria-labelledby="case-start-h">
    <h2 id="case-start-h">Start from your case and course files</h2>
    <p class="muted">Each PDF is drawn in this browser. The files stay on this device; personal details are never entered here.</p>
    <label class="field"><span>Course or activity</span><input v-model="course" class="select" placeholder="CVS I · Case 4" :disabled="running" /></label>
    <label class="field"><span>Case text (verbatim)</span><textarea v-model="caseText" class="select area" rows="4" placeholder="Paste the case exactly as assigned" :disabled="running"></textarea></label>
    <label class="field"><span>Course files (PDF)</span><input type="file" multiple accept="application/pdf" :disabled="running" @change="pick" /></label>
    <span v-if="files.length" class="meta">{{ files.length }} file{{ files.length === 1 ? '' : 's' }} chosen</span>
    <label class="field"><span>Target duration in minutes (optional)</span><input v-model="minutes" class="select" type="number" min="1" step="0.5" placeholder="e.g. 5" :disabled="running" /></label>
    <div class="actions">
      <button class="btn btn-primary" type="button" :disabled="!files.length || !course.trim() || !caseText.trim() || running" @click="start">Build the case</button>
      <button v-if="job" class="btn btn-quiet" type="button" @click="starting = false">Cancel</button>
    </div>
  </section>

  <p v-if="error" class="inset err" role="alert">{{ error }}</p>

  <div v-if="job" class="cols">
    <section class="col-narrow sheet" aria-labelledby="case-stages-h">
      <h2 id="case-stages-h" class="pad stages-h">Stages</h2>
      <ol class="steps">
        <li v-for="(stage, i) in CASE_STAGES" :key="stage" :class="stageClass(stage)">
          <span class="dot">{{ i + 1 }}</span><span class="t">{{ STAGE_TEXT[stage][0] }}</span><span class="d">{{ stageNote(stage) }}</span>
        </li>
      </ol>
    </section>

    <div class="col-wide">
      <section v-if="busy" class="sheet pad now" aria-live="polite">
        <h2>{{ busy }}</h2>
        <div class="bar" role="progressbar" :aria-valuenow="Math.round(progress * 100)" aria-valuemin="0" aria-valuemax="100"><i :style="{ width: `${Math.round(progress * 100)}%` }"></i></div>
      </section>

      <section class="section" aria-labelledby="case-files-h">
        <div class="section-h"><h2 id="case-files-h">Sources</h2><span class="muted">{{ job.course }}</span></div>
        <div class="sheet rows">
          <div v-for="source in job.sources" :key="source.id" class="row"><div class="what"><b>{{ source.name }}</b><span class="meta">{{ source.pageCount }} pages</span></div></div>
          <div v-for="page in job.opened" :key="page.url" class="row"><div class="what"><b>{{ page.title || page.url }}</b><span class="meta">Opened web page · {{ page.url }}</span></div></div>
        </div>
      </section>

      <section v-if="job.plan" class="section" aria-labelledby="case-plan-h">
        <div class="section-h"><h2 id="case-plan-h">Slide plan</h2><span class="muted">{{ job.plan.slides.length }} slides</span></div>
        <div class="sheet scroll">
          <table class="table">
            <thead><tr><th scope="col">ID</th><th scope="col">Tag</th><th scope="col">Kind</th><th scope="col">Time</th><th scope="col">State</th></tr></thead>
            <tbody>
              <tr v-for="(slide, i) in job.plan.slides" :key="slide.id">
                <td class="mono num">{{ slide.id }}</td>
                <td><b>{{ slide.tag }}</b><br /><span class="muted small">{{ slide.idea }}</span></td>
                <td>{{ slide.kind }}<template v-if="slide.bonus"> · bonus</template></td>
                <td class="mono num">{{ slide.t }}s</td>
                <td>{{ job.slides[i] ? 'Written' : 'Pending' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="job.issues.length" class="section" aria-labelledby="case-issues-h">
        <div class="section-h"><h2 id="case-issues-h">Checks still failing</h2><span class="muted">After two repair rounds</span></div>
        <ul class="sheet pad issues">
          <li v-for="(issue, i) in job.issues" :key="i">{{ issue.slide === 'flow' ? 'Flowchart' : `Slide ${issue.slide}` }}: {{ issue.message }}</li>
        </ul>
      </section>
    </div>
  </div>
</template>

<style scoped>
.start { display: flex; flex-direction: column; gap: 12px; margin-bottom: 20px; }
.field { display: flex; flex-direction: column; gap: 6px; }
.area { font: inherit; line-height: 1.5; padding: 10px; }
.small { font-size: 13px; }
.lock { color: var(--warn); }
.issues { margin: 0; padding-left: 36px; display: flex; flex-direction: column; gap: 6px; }
</style>

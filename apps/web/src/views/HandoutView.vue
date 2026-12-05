<script setup lang="ts">
import {
  type HandoutJob,
  type LectureSource,
  type PaperFile,
  paperKind,
  paperYear,
  STAGES,
  type Stage,
  type Subject,
  SUBJECTS,
  handoutHtml,
  newHandoutJob,
  nextStage,
  rangeLabel,
  runHandout,
} from '@synapse/pipelines';
import { checkPublishGate } from '@synapse/core';
import { factcheckReport } from '@synapse/factcheck';
import { computed, onMounted, ref } from 'vue';
import { gateway, preset } from '../ai.ts';
import { DRAMAS } from '../dramas.ts';
import { fileBytes, fileUrl, listJobs, putFile, saveJob } from '../jobs.ts';
import { fitPreview } from '../files.ts';
import { measureHandout } from '../measure.ts';
import { renderPdf } from '../pdf.ts';

const SUBJECT_NAMES: Record<Subject, string> = {
  cvs: 'Cardiovascular, hematology',
  gi: 'Gastrointestinal, hepatobiliary',
  resp: 'Respiratory',
  ns: 'Nervous system, special senses',
  renal: 'Renal, acid-base',
  endo: 'Endocrine, metabolism, biochemistry',
  msk: 'Musculoskeletal, dermatology',
  repro: 'Reproductive, embryology',
  immuno: 'Immunology, microbiology',
};

const STAGE_TEXT: Record<Stage, [string, string]> = {
  inventory: ['Inventory and numbering', 'Printed slide numbers read from page images'],
  plan: ['Topic plan', 'Topics in the lecturer’s order, skipped pages with reasons'],
  papers: ['Past-paper pool', 'Items on this lecture, repeats merged across years'],
  pages: ['Pages', 'Cited bullets, tape targets, items and a hook'],
  build: ['Build and check', 'Page fit, diagrams and equations'],
  factcheck: ['Fact-check', 'A model from another family checks every claim blind'],
  review: ['Review', 'You approve, edit or reject each flag'],
  export: ['Export', 'GoodNotes PDF and study page'],
};

const job = ref<HandoutJob>();
const subject = ref<Subject | ''>('');
const starting = ref(false);
const lecture = ref<File>();
const paperFiles = ref<File[]>([]);
const busy = ref<string>();
const progress = ref(0);
const error = ref<string>();

const running = computed(() => Boolean(busy.value));
const next = computed(() => (job.value ? nextStage(job.value) : undefined));

onMounted(async () => {
  job.value = (await listJobs())[0];
});

function stageClass(stage: Stage) {
  if (job.value?.done.includes(stage)) return 'step done';
  if (running.value && next.value === stage) return 'step now';
  return 'step';
}

function stageNote(stage: Stage): string {
  const j = job.value;
  if (j?.done.includes('inventory') && stage === 'inventory' && j.numbering) {
    return j.numbering.source === 'slides' ? 'Numbered by the printed slide numbers' : 'Numbered by PDF page (the slides print none)';
  }
  if (j?.done.includes('plan') && stage === 'plan' && j.plan) {
    return `${j.plan.topics.length} topics; ${j.plan.skipped.length} pages skipped`;
  }
  if (j?.done.includes('papers') && stage === 'papers' && j.paperReport) {
    if (!j.papers.length) return 'No past papers given; every topic gets Check items';
    return `${j.pool.length} items kept, ${j.paperReport.merged} merged across years`;
  }
  if (j?.done.includes('pages') && stage === 'pages') {
    return `${j.pages.filter(Boolean).length} topic pages, ${j.summaries.length} summary, ${j.hooks.length} hooks`;
  }
  if (j?.done.includes('factcheck') && stage === 'factcheck') {
    const r = factcheckReport(j.verdicts, j.flags, j.reviews);
    return `${r.checked} claims checked; ${r.flags} Flags to review`;
  }
  if (j?.done.includes('build') && stage === 'build') {
    const long = issuesFor('build').length;
    return long ? `${long} problems left to review` : 'Every page fits A4';
  }
  return STAGE_TEXT[stage][1];
}

function pickLecture(event: Event) {
  lecture.value = (event.target as HTMLInputElement).files?.[0];
}

function pickPapers(event: Event) {
  const picked = [...((event.target as HTMLInputElement).files ?? [])].filter((f) => !f.name.startsWith('.'));
  paperFiles.value = [...paperFiles.value, ...picked];
}

/** Draws each past-paper file's pages and reads its text; files of other types are kept so the report can name them. */
async function readPapers(id: string): Promise<PaperFile[]> {
  const papers: PaperFile[] = [];
  for (const [i, file] of paperFiles.value.entries()) {
    const fileId = `p${i + 1}`;
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath?.replace(/\/[^/]*$/, '') ?? '';
    const base = { id: fileId, name: file.name, path, year: paperYear(file.name, path), kind: paperKind(file.name) };
    busy.value = `Reading past paper ${i + 1} of ${paperFiles.value.length}: ${file.name}`;
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      const pages = await renderPdf(new Uint8Array(await file.arrayBuffer()), () => {});
      for (const p of pages) await putFile(`paper:${id}:${fileId}:${p.info.page}`, p.view);
      papers.push({ ...base, pages: pages.map((p) => ({ page: p.info.page, text: p.info.text })) });
    } else if (file.type.startsWith('image/')) {
      await putFile(`paper:${id}:${fileId}:1`, file);
      papers.push({ ...base, pages: [{ page: 1, text: '' }] });
    } else {
      papers.push({ ...base, pages: [] });
    }
  }
  return papers;
}

async function start() {
  const file = lecture.value;
  if (!file) return;
  error.value = undefined;
  const id = `h-${Date.now().toString(36)}`;
  try {
    busy.value = `Reading ${file.name}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pages = await renderPdf(bytes, (done, total) => {
      busy.value = `Rendering page ${done} of ${total}`;
      progress.value = done / total;
    });
    await putFile(`pdf:${id}`, new Blob([bytes], { type: 'application/pdf' }));
    for (const p of pages) {
      await putFile(`full:${id}:${p.info.page}`, p.full);
      await putFile(`view:${id}:${p.info.page}`, p.view);
    }
    const papers = await readPapers(id);
    const source: LectureSource = { id, name: file.name, pageCount: pages.length, pages: pages.map((p) => p.info) };
    job.value = newHandoutJob(id, source, { ...(subject.value ? { subject: subject.value } : {}), papers });
    starting.value = false;
    lecture.value = undefined;
    paperFiles.value = [];
    await saveJob(job.value);
    await run();
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
    busy.value = undefined;
  }
}

async function run() {
  const current = job.value;
  if (!current) return;
  error.value = undefined;
  try {
    const id = current.id;
    const urls = await pageUrls(current);
    const deps = {
      gateway: await gateway(),
      pdf: () => fileBytes(`pdf:${id}`),
      image: (page: number, size: 'view' | 'full' = 'view') => fileBytes(`${size}:${id}:${page}`),
      dramas: DRAMAS,
      paperImage: (fileId: string, page: number) => fileBytes(`paper:${id}:${fileId}:${page}`),
      measure: (html: string) => measureHandout(html),
      imageUrl: (page: number) => urls.get(page),
      progress: (text: string, fraction: number) => {
        busy.value = text;
        progress.value = fraction;
      },
      save: async (j: HandoutJob) => {
        job.value = j;
        await saveJob(j);
        announce();
      },
    };
    announce();
    job.value = await runHandout(current, deps);
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    busy.value = undefined;
  }
}

function announce() {
  const j = job.value;
  const stage = j ? nextStage(j) : undefined;
  if (j && stage === 'pages' && j.plan) {
    const written = j.pages.filter(Boolean).length;
    const total = j.plan.topics.length;
    busy.value = written < total ? `Writing topic ${written + 1} of ${total}: ${j.plan.topics[written]!.title}` : 'Writing the summary pages and hooks…';
    progress.value = written / total;
    return;
  }
  busy.value = stage ? `${STAGE_TEXT[stage][0]}…` : undefined;
  progress.value = j ? j.done.length / STAGES.length : 0;
}

/** Blob URLs for the 1600 px page images, made once per run so the preview and the fit check share them. */
const urlCache = new Map<string, Map<number, string>>();
async function pageUrls(j: HandoutJob): Promise<Map<number, string>> {
  const cached = urlCache.get(j.id);
  if (cached) return cached;
  const urls = new Map<number, string>();
  for (const p of j.source.pages) {
    const url = await fileUrl(`full:${j.id}:${p.page}`);
    if (url) urls.set(p.page, url);
  }
  urlCache.set(j.id, urls);
  return urls;
}

const preview = ref<string>();
const frame = ref<HTMLIFrameElement>();
async function showPreview() {
  if (!job.value) return;
  const urls = await pageUrls(job.value);
  preview.value = handoutHtml(job.value, (page) => urls.get(page));
}
function printHandout() {
  frame.value?.contentWindow?.print();
}
const built = computed(() => job.value?.done.includes('build') ?? false);
const gateOpen = computed(() => (job.value ? checkPublishGate(job.value.flags, job.value.reviews).ok : false));
const report = computed(() => (job.value?.done.includes('factcheck') ? factcheckReport(job.value.verdicts, job.value.flags, job.value.reviews) : undefined));
const issuesFor = (stage: Stage) => job.value?.issues.filter((i) => i.stage === stage) ?? [];

const numberingLine = computed(() => {
  const n = job.value?.numbering;
  if (!n) return undefined;
  if (n.source === 'pages') return 'The slides print no numbers, so the handout uses PDF page numbers.';
  const missing = n.unreadable.length ? ` PDF page ${n.unreadable.join(', ')} printed no readable number and keeps its PDF page number.` : '';
  return `Printed slide numbers, read from the page images.${missing}`;
});
</script>

<template>
  <div :data-subject="job?.subject" class="handout">
    <header class="head">
      <div>
        <p class="crumbs"><span>Handout Pro Max</span><template v-if="job"><span>/</span><span>{{ job.title }}</span></template></p>
        <h1>{{ job ? job.title : 'Handout Pro Max' }}</h1>
        <p class="lede">
          <template v-if="job">{{ job.source.pageCount }} pages, {{ preset.name }} preset. </template>
          Every bullet cites its slide; nothing is published until a person has reviewed the flags.
        </p>
      </div>
      <div class="actions">
        <button v-if="job && next && !running" class="btn btn-primary" type="button" @click="run">
          Continue: {{ STAGE_TEXT[next][0] }}
        </button>
        <RouterLink v-if="report && report.flags" class="btn" :to="{ path: '/review', query: { job: job!.id } }">Review {{ report.open }} flags</RouterLink>
        <button v-if="built && !preview" class="btn" type="button" @click="showPreview">Preview pages</button>
        <button v-if="preview" class="btn" type="button" :disabled="!gateOpen" :title="gateOpen ? '' : 'Review the high-severity flags first'" @click="printHandout">Print to PDF</button>
        <button v-if="job && !starting" class="btn" type="button" :disabled="running" @click="starting = true">New handout</button>
      </div>
    </header>

    <section v-if="!job || starting" class="sheet pad start" aria-labelledby="start-h">
      <h2 id="start-h">Start from a lecture PDF</h2>
      <p class="muted">
        Synapse draws each page in this browser, reads the printed slide numbers, and plans one topic per handout page in
        the lecturer’s order. The PDF and its pages stay on this device; only the models in your Preset see them.
      </p>
      <label class="field">
        <span>Lecture PDF</span>
        <input type="file" accept="application/pdf" :disabled="running" @change="pickLecture" />
      </label>
      <div class="field">
        <span id="papers-l">Past papers and answer keys (optional)</span>
        <p class="muted small">PDFs or photos. Choose files, or a course folder from the AC drive so its MDCU year folders give each paper its year.</p>
        <div class="actions">
          <label class="btn">Choose files<input class="sr" type="file" multiple accept="application/pdf,image/*" aria-describedby="papers-l" :disabled="running" @change="pickPapers" /></label>
          <label class="btn">Choose a folder<input class="sr" type="file" webkitdirectory aria-describedby="papers-l" :disabled="running" @change="pickPapers" /></label>
        </div>
        <span v-if="paperFiles.length" class="meta">{{ paperFiles.length }} file{{ paperFiles.length === 1 ? '' : 's' }} chosen</span>
      </div>
      <label class="field">
        <span>Subject block (sets the accent colour)</span>
        <select v-model="subject" class="select">
          <option value="">General or mixed</option>
          <option v-for="s in SUBJECTS" :key="s" :value="s">{{ SUBJECT_NAMES[s] }}</option>
        </select>
      </label>
      <div class="actions">
        <button class="btn btn-primary" type="button" :disabled="!lecture || running" @click="start">Start the handout</button>
        <button v-if="job" class="btn btn-quiet" type="button" @click="starting = false">Cancel</button>
      </div>
    </section>

    <p v-if="error" class="inset err" role="alert">{{ error }}</p>

    <div v-if="job" class="cols">
      <section class="col-narrow sheet" aria-labelledby="stages-h">
        <h2 id="stages-h" class="pad stages-h">Stages</h2>
        <ol class="steps">
          <li v-for="(stage, i) in STAGES" :key="stage" :class="stageClass(stage)">
            <span class="dot">{{ i + 1 }}</span><span class="t">{{ STAGE_TEXT[stage][0] }}</span><span class="d">{{ stageNote(stage) }}</span>
          </li>
        </ol>
      </section>

      <div class="col-wide">
        <section v-if="busy" class="sheet pad now" aria-live="polite">
          <h2>{{ busy }}</h2>
          <div class="bar" role="progressbar" :aria-valuenow="Math.round(progress * 100)" aria-valuemin="0" aria-valuemax="100">
            <i :style="{ width: `${Math.round(progress * 100)}%` }"></i>
          </div>
        </section>

        <section class="section" aria-labelledby="source-h">
          <div class="section-h"><h2 id="source-h">Source</h2><span class="muted">Stage 1</span></div>
          <div class="sheet rows">
            <div class="row">
              <div class="what">
                <b>{{ job.source.name }}</b>
                <span class="meta">{{ job.source.pageCount }} pages · lecture handout</span>
                <span v-if="numberingLine" class="meta">{{ numberingLine }}</span>
              </div>
              <span v-if="job.numbering" class="tag">{{ job.numbering.source === 'slides' ? 'Slides' : 'Pages' }}</span>
            </div>
          </div>
        </section>

        <section v-if="job.plan && job.numbering" class="section" aria-labelledby="plan-h">
          <div class="section-h"><h2 id="plan-h">Topic plan</h2><span class="muted">In the lecturer’s order</span></div>
          <div class="sheet scroll">
            <table class="table">
              <thead>
                <tr><th scope="col">#</th><th scope="col">Topic</th><th scope="col">{{ job.numbering.source === 'slides' ? 'Slides' : 'Pages' }}</th><th scope="col">AC items</th><th scope="col">Diagram</th><th scope="col">Page</th></tr>
              </thead>
              <tbody>
                <tr v-for="(topic, i) in job.plan.topics" :key="i" :class="{ now: running && next === 'pages' && !job.pages[i] && job.pages.findIndex((p) => !p) === i }">
                  <td class="mono num">{{ i + 1 }}</td>
                  <td>{{ topic.title }}</td>
                  <td class="mono num">{{ rangeLabel(job.numbering, topic.from, topic.to) }}</td>
                  <td class="num">{{ job.pool.filter((p) => p.topic === i + 1).length }}</td>
                  <td :class="{ muted: !job.pages[i]?.diagram }">{{ job.pages[i]?.diagram ? 'Mermaid' : 'None' }}</td>
                  <td>
                    <span v-if="job.pages[i] && issuesFor('pages').some((x) => x.topic === i + 1)" class="v v-warn">Check</span>
                    <span v-else-if="job.pages[i]" class="v v-ok">Written</span>
                    <span v-else class="tag">Waiting</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="job.plan.skipped.length" class="muted small">
            Skipped:
            <template v-for="(s, i) in job.plan.skipped" :key="s.page">
              <span class="mono">{{ rangeLabel(job.numbering, s.page) }}</span> ({{ s.reason }})<template v-if="i < job.plan.skipped.length - 1">; </template>
            </template>
          </p>
        </section>

        <section v-if="job.paperReport && job.papers.length" class="section" aria-labelledby="papers-h">
          <div class="section-h"><h2 id="papers-h">Past papers</h2><span class="muted">Items kept word for word, every year listed</span></div>
          <div class="sheet rows">
            <div v-for="r in job.paperReport.read" :key="r.file" class="row">
              <div class="what"><b>{{ r.file }}</b><span class="meta">{{ r.year }} · {{ r.kind === 'key' ? 'answer key' : 'past paper' }} · {{ r.kept }} item{{ r.kept === 1 ? '' : 's' }} on this lecture</span></div>
              <span class="tag">Read</span>
            </div>
            <div v-for="r in job.paperReport.skipped" :key="r.file" class="row">
              <div class="what"><b>{{ r.file }}</b><span class="meta">{{ r.reason }}</span></div>
              <span class="tag">Skipped</span>
            </div>
          </div>
          <p v-if="job.paperReport.dropped.length" class="muted small">
            Left out: <template v-for="(d, i) in job.paperReport.dropped" :key="i">{{ d.file }} item {{ d.number }} ({{ d.reason }})<template v-if="i < job.paperReport.dropped.length - 1">; </template></template>
          </p>
        </section>

        <section v-if="job.numbering" class="section" aria-labelledby="checks-h">
          <div class="section-h"><h2 id="checks-h">Checks so far</h2><span class="muted">Run by code, before any AI review</span></div>
          <div class="sheet rows">
            <div class="row">
              <span :class="job.numbering.doubts.length ? 'v v-warn' : 'v v-ok'">{{ job.numbering.doubts.length ? 'Check' : 'Pass' }}</span>
              <div class="what">
                <b>Slide numbers</b>
                <span v-if="!job.numbering.doubts.length" class="meta">Read from the page images, never guessed; gaps from hidden slides kept</span>
                <span v-for="d in job.numbering.doubts" :key="d" class="meta">{{ d }}</span>
              </div>
            </div>
            <div v-if="job.plan" class="row">
              <span :class="issuesFor('plan').length ? 'v v-bad' : 'v v-ok'">{{ issuesFor('plan').length ? 'Fail' : 'Pass' }}</span>
              <div class="what">
                <b>Topic plan</b>
                <span v-if="!issuesFor('plan').length" class="meta">Every page sits in exactly one topic or the skip list, in the lecture’s order</span>
                <span v-for="p in issuesFor('plan')" :key="p.message" class="meta">{{ p.message }}</span>
              </div>
            </div>
            <div v-if="job.done.includes('pages')" class="row">
              <span :class="issuesFor('pages').length ? 'v v-warn' : 'v v-ok'">{{ issuesFor('pages').length ? 'Check' : 'Pass' }}</span>
              <div class="what">
                <b>Bullets and citations</b>
                <span v-if="!issuesFor('pages').length" class="meta">Every bullet cites a page inside its topic; tape targets, markup and doses follow the handout rules</span>
                <span v-for="p in issuesFor('pages')" :key="p.message" class="meta">Topic {{ p.topic }}: {{ p.message }}</span>
              </div>
            </div>
            <div v-if="job.done.includes('pages')" class="row">
              <span :class="job.hooks.length ? 'v v-ok' : 'tag'">{{ job.hooks.length ? 'Pass' : 'None' }}</span>
              <div class="what">
                <b>Hooks</b>
                <span class="meta">{{ job.hooks.length ? job.hooks.map((h) => `${h.row.id} on topic ${h.topic}`).join('; ') + ', each a row of the drama list' : 'No drama list episode matches a topic of this lecture' }}</span>
              </div>
            </div>
            <div v-if="report" class="row">
              <span :class="report.openHigh ? 'v v-bad' : report.open ? 'v v-warn' : 'v v-ok'">{{ report.openHigh ? 'Review' : report.open ? 'Check' : 'Pass' }}</span>
              <div class="what">
                <b>Fact-check</b>
                <span class="meta">
                  {{ report.checked }} claims checked blind by {{ report.model || 'the verifier' }}: {{ report.supported }} supported,
                  {{ report.contradicted }} contradicted, {{ report.unsupported + report.uncertain }} unsupported or uncertain.
                </span>
                <span class="meta">{{ report.flags }} Flags, {{ report.open }} still to review ({{ report.openHigh }} high).</span>
              </div>
            </div>
            <div v-if="built" class="row">
              <span :class="issuesFor('build').length ? 'v v-warn' : 'v v-ok'">{{ issuesFor('build').length ? 'Check' : 'Pass' }}</span>
              <div class="what">
                <b>Page fit</b>
                <span v-if="!issuesFor('build').length" class="meta">Every page fits A4; diagrams and equations rendered</span>
                <span v-for="p in issuesFor('build')" :key="p.message" class="meta">{{ p.message }}</span>
                <span v-for="e in job.log.filter((x) => x.stage === 'build' && x.kind === 'note')" :key="e.message" class="meta">{{ e.message }}</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>

    <section v-if="preview" class="section" aria-labelledby="preview-h">
      <div class="section-h"><h2 id="preview-h">Pages</h2><span class="muted">The A4 handout as it prints; use Print to PDF for GoodNotes</span></div>
      <iframe ref="frame" class="preview" title="Handout preview" :srcdoc="preview" @load="fitPreview(frame)"></iframe>
    </section>
  </div>
</template>

<style scoped>
.handout { display: flex; flex-direction: column; gap: 32px; }
.start { display: flex; flex-direction: column; gap: 12px; max-width: 72ch; }
.field { display: flex; flex-direction: column; gap: 6px; font-weight: 600; font-size: 14px; }
.field .select { max-width: 360px; font-weight: 400; }
.stages-h { padding-bottom: 4px; }
.now { display: flex; flex-direction: column; gap: 12px; }
.err { color: var(--bad); }
.small { font-size: 13.5px; }
.preview { width: 100%; height: 80vh; border: 1px solid var(--rule); border-radius: 10px; background: #ddd; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
label.btn { position: relative; }
</style>

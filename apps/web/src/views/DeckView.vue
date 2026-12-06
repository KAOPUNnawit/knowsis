<script setup lang="ts">
import { checkPublishGate } from '@knowsis/core';
import type { DeckPdfKind } from '@knowsis/engines';
import { DECK_STAGES, type DeckJob, type DeckStage, type LectureSource, newDeckJob, nextDeckStage, runDeck } from '@knowsis/pipelines';
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { gateway } from '../ai.ts';
import { deckPdfHtml, deckUrl } from '../decks.ts';
import { printDeckPdf } from '../files.ts';
import { fileBytes, listDecks, opened, putFile, saveDeck } from '../jobs.ts';
import { pickedPapers, readPaperFiles } from '../papers.ts';
import { renderPdf } from '../pdf.ts';

const STAGE_TEXT: Record<DeckStage, [string, string]> = {
  plan: ['Section plan', 'One section per lecture and per lab'],
  cards: ['Concept cards', 'Short cards with whole slides and 3–8 blanks'],
  papers: ['Past papers', 'Items placed after the card they test'],
  answers: ['Answers', 'Key, handout, textbook, else uncertain'],
  layers: ['Thai and tutor layers', 'Key points, explanations, SAY lines, tutor notes'],
  factcheck: ['Fact-check', 'Every line checked blind against its slides'],
};

const route = useRoute();
const job = ref<DeckJob>();
const starting = ref(false);
const files = ref<File[]>([]);
const paperFiles = ref<File[]>([]);
const course = ref('');
const brand = ref('Peer support');
const busy = ref<string>();
const progress = ref(0);
const error = ref<string>();
const running = computed(() => Boolean(busy.value));
const printing = ref(false);
const next = computed(() => (job.value ? nextDeckStage(job.value) : undefined));
const cardCount = computed(() => (job.value?.cards ?? []).reduce((n, c) => n + (c?.length ?? 0), 0));
const openFlags = computed(() => job.value?.flags.filter((f) => !job.value!.reviews.some((r) => r.flagId === f.id)).length ?? 0);
/** The PDFs print once the fact-check is done and every high-severity flag has a decision, the same gate as publishing. */
const printLock = computed(() => {
  const current = job.value;
  if (!current?.done.includes('factcheck')) return 'Printing waits for the fact-check.';
  const gate = checkPublishGate(current.flags, current.reviews);
  return gate.ok ? '' : `Printing stays locked until ${gate.blocking.length === 1 ? 'the high-severity flag is' : `${gate.blocking.length} high-severity flags are`} approved, edited or rejected.`;
});
/** How many past-paper items sit after a card of each section; the pool numbers cards in deck order. */
const questionsPerSection = computed(() => {
  const current = job.value;
  if (!current) return [];
  const sectionOf = current.cards.flatMap((cards, i) => (cards ?? []).map(() => i));
  return current.cards.map((_, i) => current.pool.filter((item) => sectionOf[item.topic - 1] === i).length);
});

onMounted(async () => {
  job.value = opened(await listDecks(), route.query.job);
});

function stageClass(stage: DeckStage) {
  if (job.value?.done.includes(stage)) return 'step done';
  if (running.value && next.value === stage) return 'step now';
  return 'step';
}

function stageNote(stage: DeckStage): string {
  const current = job.value;
  if (current?.done.includes(stage)) {
    if (stage === 'plan') return `${current.plan?.sections.length ?? 0} sections`;
    if (stage === 'cards') return `${cardCount.value} cards`;
    if (stage === 'papers') return current.papers.length ? `${current.pool.length} items from ${current.paperReport?.read.length ?? 0} files` : 'No past papers given';
    if (stage === 'answers') {
      const lines = current.answers.flatMap((a) => a ?? []);
      const unsure = lines.filter((a) => a.basis === 'uncertain').length;
      return `${lines.length - unsure} answered${unsure ? `, ${unsure} uncertain` : ''}`;
    }
    if (stage === 'layers') {
      const videos = current.videoPlan?.videos.length ?? 0;
      return `${videos} video${videos === 1 ? '' : 's'} planned`;
    }
    const high = current.flags.filter((f) => f.severity === 'high').length;
    return `${current.flags.length} flag${current.flags.length === 1 ? '' : 's'}, ${high} high`;
  }
  return running.value && next.value === stage && busy.value ? busy.value : STAGE_TEXT[stage][1];
}

const pickPapers = (event: Event) => {
  paperFiles.value = [...paperFiles.value, ...pickedPapers(event)];
};

const pick = (event: Event) => {
  files.value = [...((event.target as HTMLInputElement).files ?? [])].filter((f) => f.type === 'application/pdf');
};

async function start() {
  if (!files.value.length || !course.value.trim()) return;
  error.value = undefined;
  const id = `d-${Date.now().toString(36)}`;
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
      await putFile(`pdf:${id}:${sourceId}`, new Blob([bytes], { type: 'application/pdf' }));
      for (const p of pages) {
        await putFile(`full:${id}:${sourceId}:${p.info.page}`, p.full);
        await putFile(`view:${id}:${sourceId}:${p.info.page}`, p.view);
      }
      sources.push({ id: sourceId, name: file.name, pageCount: pages.length, pages: pages.map((p) => p.info) });
    }
    const papers = await readPaperFiles(id, paperFiles.value, (text) => (busy.value = text));
    job.value = newDeckJob(id, sources, { course: course.value.trim(), brand: brand.value.trim() || 'Peer support', papers });
    starting.value = false;
    files.value = [];
    paperFiles.value = [];
    await saveDeck(job.value);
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
  const id = current.id;
  try {
    busy.value = 'Starting…';
    job.value = await runDeck(current, {
      gateway: await gateway(),
      pdf: (s) => fileBytes(`pdf:${id}:${s}`),
      image: (s, p, size = 'view') => fileBytes(`${size}:${id}:${s}:${p}`),
      paperImage: (fileId, page) => fileBytes(`paper:${id}:${fileId}:${page}`),
      save: async (j) => {
        job.value = j;
        await saveDeck(j);
      },
      progress: (text, fraction) => {
        busy.value = text;
        progress.value = fraction;
      },
    });
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    busy.value = undefined;
  }
}

/** One PDF at a time: a second click while the first is being laid out would open a second print dialog. */
async function printPdf(kind: DeckPdfKind) {
  if (!job.value || printLock.value || printing.value) return;
  printing.value = true;
  error.value = undefined;
  try {
    await printDeckPdf(await deckPdfHtml(job.value, kind));
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    printing.value = false;
  }
}

async function preview(view: 'student' | 'tutor') {
  if (job.value) window.open(await deckUrl(job.value, view), '_blank');
}
</script>

<template>
  <header class="head">
    <div>
      <p class="crumbs"><span>Peer Tutoring Studio</span></p>
      <h1>Deck builder</h1>
      <p class="lede">Lecture handouts and lab manuals become a question-first deck: short concept cards built on whole slides, with cloze blanks on the ideas the exam tests.</p>
    </div>
    <div class="actions">
      <button v-if="job?.done.includes('cards')" class="btn btn-primary" type="button" @click="preview('student')">Preview student deck</button>
      <button v-if="job?.done.includes('cards')" class="btn" type="button" @click="preview('tutor')">Preview tutor deck</button>
      <button v-if="job?.done.includes('cards')" class="btn" type="button" :disabled="Boolean(printLock) || running || printing" :title="printLock" @click="printPdf('ac')">Print AC-based learning PDF</button>
      <button v-if="job?.done.includes('cards')" class="btn" type="button" :disabled="Boolean(printLock) || running || printing" :title="printLock" @click="printPdf('tutor')">Print Tutor PDF</button>
      <RouterLink v-if="job?.done.includes('factcheck') && job.flags.length" class="btn" :to="{ path: '/tutoring/review', query: { deck: job.id } }">
        {{ openFlags ? `Review ${openFlags} flag${openFlags === 1 ? '' : 's'}` : 'See the Review' }}
      </RouterLink>
      <button v-if="job && next && !running" class="btn btn-primary" type="button" @click="run">Continue: {{ STAGE_TEXT[next][0] }}</button>
      <button v-if="job && !starting" class="btn" type="button" :disabled="running" @click="starting = true">New deck</button>
    </div>
  </header>

  <section v-if="!job || starting" class="sheet pad start" aria-labelledby="deck-start-h">
    <h2 id="deck-start-h">Start from your course files</h2>
    <p class="muted">Each PDF is drawn in this browser. The files and their pages stay on this device; only the models in your Preset see them.</p>
    <label class="field">
      <span>Course or block</span>
      <input v-model="course" class="select" placeholder="CVS I · Regulation and labs" :disabled="running" />
    </label>
    <label class="field">
      <span>Branding line</span>
      <input v-model="brand" class="select" :disabled="running" />
    </label>
    <label class="field">
      <span>Lecture handouts and lab manuals (PDF)</span>
      <input type="file" multiple accept="application/pdf" :disabled="running" @change="pick" />
    </label>
    <span v-if="files.length" class="meta">{{ files.length }} file{{ files.length === 1 ? '' : 's' }} chosen</span>
    <div class="field">
      <span id="deck-papers-l">Past papers and answer keys (optional)</span>
      <p class="muted small">PDFs or photos. Choose files, or a course folder from the AC drive so its MDCU year folders give each paper its year.</p>
      <div class="actions">
        <label class="btn">Choose files<input class="sr" type="file" multiple accept="application/pdf,image/*" aria-describedby="deck-papers-l" :disabled="running" @change="pickPapers" /></label>
        <label class="btn">Choose a folder<input class="sr" type="file" webkitdirectory aria-describedby="deck-papers-l" :disabled="running" @change="pickPapers" /></label>
      </div>
      <span v-if="paperFiles.length" class="meta">{{ paperFiles.length }} past-paper file{{ paperFiles.length === 1 ? '' : 's' }} chosen</span>
    </div>
    <div class="actions">
      <button class="btn btn-primary" type="button" :disabled="!files.length || !course.trim() || running" @click="start">Build the deck</button>
      <button v-if="job" class="btn btn-quiet" type="button" @click="starting = false">Cancel</button>
    </div>
  </section>

  <p v-if="error" class="inset err" role="alert">{{ error }}</p>

  <div v-if="job" class="cols">
    <section class="col-narrow sheet" aria-labelledby="deck-stages-h">
      <h2 id="deck-stages-h" class="pad stages-h">Stages</h2>
      <ol class="steps">
        <li v-for="(stage, i) in DECK_STAGES" :key="stage" :class="stageClass(stage)">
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

      <section class="section" aria-labelledby="deck-files-h">
        <div class="section-h"><h2 id="deck-files-h">Files</h2><span class="muted">{{ job.course }}</span></div>
        <div class="sheet rows">
          <div v-for="source in job.sources" :key="source.id" class="row">
            <div class="what"><b>{{ source.name }}</b><span class="meta">{{ source.pageCount }} pages</span></div>
          </div>
        </div>
      </section>

      <section v-if="job.plan" class="section" aria-labelledby="deck-plan-h">
        <div class="section-h"><h2 id="deck-plan-h">Section plan</h2><span class="muted">One per lecture and per lab</span></div>
        <div class="sheet scroll">
          <table class="table">
            <thead>
              <tr><th scope="col">ID</th><th scope="col">Section</th><th scope="col">Kind</th><th scope="col">File and pages</th><th scope="col">Cards</th><th scope="col">AC items</th></tr>
            </thead>
            <tbody>
              <tr v-for="(section, i) in job.plan.sections" :key="section.id">
                <td class="mono num">{{ section.id }}</td>
                <td><b>{{ section.short }}</b><br /><span class="muted small">{{ section.title }}</span></td>
                <td>{{ section.kind }}</td>
                <td class="small">{{ job.sources.find((s) => s.id === section.source)?.name }}, p. {{ section.from }}–{{ section.to }}</td>
                <td class="mono num">{{ job.cards[i]?.length ?? '–' }}</td>
                <td class="mono num">{{ job.done.includes('papers') ? questionsPerSection[i] : '–' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="job.paperReport && job.papers.length" class="section" aria-labelledby="deck-papers-h">
        <div class="section-h"><h2 id="deck-papers-h">Past papers</h2><span class="muted">{{ job.pool.length }} item{{ job.pool.length === 1 ? '' : 's' }}, {{ job.paperReport.merged }} repeat{{ job.paperReport.merged === 1 ? '' : 's' }} merged</span></div>
        <div class="sheet rows">
          <div v-for="r in job.paperReport.read" :key="r.file" class="row">
            <div class="what"><b>{{ r.file }}</b><span class="meta">{{ r.year }} · {{ r.kind === 'key' ? 'answer key' : 'paper' }} · {{ r.kept }} item{{ r.kept === 1 ? '' : 's' }} kept</span></div>
          </div>
          <div v-for="s in job.paperReport.skipped" :key="s.file" class="row">
            <div class="what"><b>{{ s.file }}</b><span class="meta">Skipped: {{ s.reason }}</span></div>
          </div>
        </div>
        <ul v-if="job.paperReport.dropped.length" class="muted small dropped">
          <li v-for="d in job.paperReport.dropped" :key="`${d.file}-${d.number}`">{{ d.file }}, item {{ d.number }}: left out because {{ d.reason }}.</li>
        </ul>
      </section>

      <section v-if="job.issues.length" class="section" aria-labelledby="deck-issues-h">
        <div class="section-h"><h2 id="deck-issues-h">Checks still failing</h2><span class="muted">After two repair rounds</span></div>
        <ul class="sheet pad issues">
          <li v-for="(issue, i) in job.issues" :key="i">{{ issue.section ? `Section ${issue.section}: ` : '' }}{{ issue.message }}</li>
        </ul>
      </section>
    </div>
  </div>
</template>

<style scoped>
.start { display: flex; flex-direction: column; gap: 12px; margin-bottom: 20px; }
.field { display: flex; flex-direction: column; gap: 6px; }
.small { font-size: 13px; }
.issues { margin: 0; padding-left: 36px; display: flex; flex-direction: column; gap: 6px; }
.dropped { margin: 8px 0 0; padding-left: 20px; overflow-wrap: anywhere; }
</style>

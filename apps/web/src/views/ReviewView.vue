<script setup lang="ts">
import { describeChoice, findModel } from '@synapse/ai/catalog';
import { ankiFile } from '@synapse/engines';
import { type Flag, type Review, checkPublishGate } from '@synapse/core';
import {
  type HandoutJob,
  applyReview,
  handoutAnki,
  handoutQuestionBank,
  handoutHtml,
  jobClaims,
  pageOfClaim,
  rangeLabel,
  rawTextAt,
  reviewReport,
} from '@synapse/pipelines';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { roles } from '../ai.ts';
import { download, fileStem, fitPreview, jobFile, printDocument, studyPage } from '../files.ts';
import { sendToAnki } from '../anki.ts';
import { fileBytes, fileUrl, listJobs, loadJob, saveJob } from '../jobs.ts';
import { githubLogin, pagesUrl, publishToPages, publishing, siteZip } from '../publish.ts';

const route = useRoute();
const job = ref<HandoutJob>();
const selected = ref<string>();
const editing = ref(false);
const draft = ref('');
const busy = ref<string>();
const reviewer = ref(localStorage.getItem('synapse.reviewer') ?? '');
watch(reviewer, (name) => localStorage.setItem('synapse.reviewer', name));

const SEVERITY = { high: 0, medium: 1, low: 2 } as const;
const KIND_LABEL: Partial<Record<Flag['kind'], string>> = { 'answer-uncertain': 'Answer uncertain' };
const kindLabel = (kind: Flag['kind']) => KIND_LABEL[kind] ?? kind[0]!.toUpperCase() + kind.slice(1).replace(/[_-]/g, ' ');
const verdictClass = (flag: Flag) => (flag.severity === 'high' ? 'v v-bad' : flag.severity === 'medium' ? 'v v-warn' : 'tag');
const sevStyle = (flag: Flag) => (flag.severity === 'high' ? 'var(--bad)' : flag.severity === 'medium' ? 'var(--warn)' : 'var(--ink-2)');

onMounted(async () => {
  const id = typeof route.query.job === 'string' ? route.query.job : undefined;
  job.value = id ? await loadJob(id) : (await listJobs()).find((j) => j.flags.length > 0);
  selected.value = flags.value.find((f) => !reviewOf(f))?.id ?? flags.value[0]?.id;
  addEventListener('keydown', onKey);
});
onBeforeUnmount(() => removeEventListener('keydown', onKey));

const flags = computed(() =>
  [...(job.value?.flags ?? [])].sort((a, b) => Number(Boolean(reviewOf(a))) - Number(Boolean(reviewOf(b))) || SEVERITY[a.severity] - SEVERITY[b.severity]),
);
const reviewOf = (flag: Flag) => job.value?.reviews.find((r) => r.flagId === flag.id);
const flag = computed(() => flags.value.find((f) => f.id === selected.value));
const claims = computed(() => (job.value ? new Map(jobClaims(job.value).map((c) => [c.claim.id, c])) : new Map()));
const claim = computed(() => (flag.value?.claimId ? claims.value.get(flag.value.claimId) : undefined));
const verdict = computed(() => job.value?.verdicts.find((v) => v.claimId === flag.value?.claimId));
const gate = computed(() => (job.value ? checkPublishGate(job.value.flags, job.value.reviews) : { ok: false as const, blocking: [] }));
const open = computed(() => (job.value ? job.value.flags.filter((f) => !reviewOf(f)).length : 0));
const lockReason = computed(() =>
  gate.value.ok ? '' : `Publishing stays locked until ${gate.value.blocking.length === 1 ? 'the high-severity flag is' : `${gate.value.blocking.length} high-severity flags are`} approved, edited or rejected.`,
);

const citedPage = computed(() => {
  const loc = flag.value?.locator ?? claim.value?.claim.citations[0]?.locator;
  return loc?.kind === 'page' ? loc.page : undefined;
});
const pageImage = ref<string>();
watch(citedPage, async (page) => {
  pageImage.value = page && job.value ? await fileUrl(`full:${job.value.id}:${page}`) : undefined;
}, { immediate: true });

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const markup = (text: string) => escapeHtml(text).replace(/\[\[(.+?)\]\]/g, '<span class="k">$1</span>').replace(/⟨[^⟩]+⟩/g, '<span class="enz">$&</span>');

/** The cited page's text layer with the verifier's quote highlighted. */
const evidenceHtml = computed(() => {
  if (!citedPage.value || !job.value) return '';
  const text = job.value.source.pages[citedPage.value - 1]?.text ?? '';
  const quote = verdict.value?.quote?.trim();
  const safe = escapeHtml(text);
  if (!quote) return safe;
  const at = text.toLowerCase().indexOf(quote.toLowerCase());
  return at < 0 ? safe : `${escapeHtml(text.slice(0, at))}<span class="hl">${escapeHtml(text.slice(at, at + quote.length))}</span>${escapeHtml(text.slice(at + quote.length))}`;
});

const verifierName = computed(() => {
  const [provider, ...rest] = (verdict.value?.model ?? '').split(':');
  const model = rest.join(':');
  return provider && model ? (findModel({ provider: provider as never, model })?.label ?? model) : 'Code checks';
});

const where = (f: Flag) => {
  const at = pageOfClaim(job.value!, f.claimId);
  const c = f.claimId ? claims.value.get(f.claimId) : undefined;
  const page = f.locator?.kind === 'page' ? f.locator.page : c?.claim.citations[0]?.locator.kind === 'page' ? (c.claim.citations[0].locator as { page: number }).page : undefined;
  const label = page && job.value?.numbering ? `cites ${rangeLabel(job.value.numbering, page)}` : c ? c.label : 'code check';
  return at !== undefined ? `Page ${at + 1} · ${label}` : label;
};

async function decide(decision: 'approve' | 'reject' | 'edit') {
  const current = job.value;
  const f = flag.value;
  if (!current || !f) return;
  const name = reviewer.value.trim() || 'Reviewer';
  const at = new Date().toISOString();
  const review: Review =
    decision === 'edit' ? { flagId: f.id, decision, editedText: draft.value.trim(), reviewer: name, at } : { flagId: f.id, decision, reviewer: name, at };
  if (decision === 'edit' && !draft.value.trim()) return;
  job.value = applyReview(current, review);
  editing.value = false;
  await saveJob(job.value);
  await renderPreview();
  goNext();
}

function startEdit() {
  if (!flag.value) return;
  draft.value = flag.value.suggestion ?? (flag.value.claimId && job.value ? rawTextAt(job.value, flag.value.claimId) : '') ?? '';
  editing.value = true;
  nextTick(() => document.querySelector<HTMLTextAreaElement>('#edit-text')?.focus());
}

function goNext() {
  const list = flags.value;
  const i = list.findIndex((f) => f.id === selected.value);
  const after = [...list.slice(i + 1), ...list.slice(0, i)].find((f) => !reviewOf(f));
  selected.value = (after ?? list[(i + 1) % list.length])?.id;
}

function onKey(event: KeyboardEvent) {
  if (dialog.value?.open || ankiDialog.value?.open) return;
  const target = event.target as HTMLElement;
  if (target.closest('input, textarea, select') || event.metaKey || event.ctrlKey || event.altKey) {
    if (editing.value && event.key === 'Escape') editing.value = false;
    return;
  }
  const key = event.key.toLowerCase();
  if (key === 'a') decide('approve');
  else if (key === 'e') startEdit();
  else if (key === 'r') decide('reject');
  else if (key === 'j') goNext();
  else return;
  event.preventDefault();
}

// The handout re-renders after every decision, scrolled to the page the Flag sits on.
const preview = ref<string>();
const frame = ref<HTMLIFrameElement>();
async function renderPreview() {
  if (!job.value) return;
  const urls = new Map<number, string>();
  for (const p of job.value.source.pages) {
    const url = await fileUrl(`full:${job.value.id}:${p.page}`);
    if (url) urls.set(p.page, url);
  }
  preview.value = handoutHtml(job.value, (page) => urls.get(page));
}
function scrollPreview() {
  fitPreview(frame.value);
  const at = pageOfClaim(job.value!, flag.value?.claimId);
  const page = frame.value?.contentDocument?.querySelectorAll('section.page')[at ?? 0];
  page?.scrollIntoView({ block: 'start' });
}
watch(job, (j) => j && !preview.value && renderPreview(), { immediate: true });
watch(selected, scrollPreview);

const models = () => ({ writer: describeChoice(roles.value.writer), verifier: verifierName.value });

function downloadReport() {
  if (!job.value) return;
  download(`${fileStem(job.value)}-fact-check.md`, reviewReport(job.value, models()), 'text/markdown');
}

async function downloadJobFile() {
  if (!job.value) return;
  download(`${fileStem(job.value)}.job.json`, await jobFile(job.value), 'application/json');
}

async function exportPdf() {
  if (!job.value || !gate.value.ok || !preview.value) return;
  await printDocument(preview.value);
}

const dialog = ref<HTMLDialogElement>();
const repo = ref('');
const drive = ref('');
const allowed = ref(false);
const publishError = ref<string>();
const stillBuilding = ref(false);

function openPublish() {
  const current = job.value;
  if (!current || !gate.value.ok) return;
  // One repository per subject block, like gi-1-handouts; a handout published before keeps its repository.
  repo.value = current.published ? (new URL(current.published.url).pathname.split('/')[1] ?? '') : `${current.subject ?? 'lecture'}-handouts`;
  drive.value = current.published?.drive ?? '';
  allowed.value = false;
  publishError.value = undefined;
  dialog.value?.showModal();
}

const siteFiles = async (current: HandoutJob) => {
  const stem = fileStem(current);
  return [
    { path: `${stem}-handout.html`, content: await studyPage(current) },
    { path: `${stem}-fact-check.md`, content: reviewReport(current, models()) },
  ];
};
const exported = (current: HandoutJob): HandoutJob => ({ ...current, done: [...new Set([...current.done, 'export' as const])] });

async function publishPages() {
  const current = job.value;
  if (!current || !gate.value.ok || !allowed.value || !repo.value) return;
  publishError.value = undefined;
  try {
    busy.value = 'Signing in to GitHub…';
    const owner = await githubLogin(publishing.token);
    const published = { url: pagesUrl(owner, repo.value, `${fileStem(current)}-handout.html`), ...(drive.value ? { drive: drive.value } : {}), at: new Date().toISOString() };
    // The cover's QR codes point at the page's own address, so it is fixed before the page is built.
    const next: HandoutJob = { ...current, published };
    busy.value = 'Building the study page…';
    const status = await publishToPages(publishing.token, { owner, repo: repo.value, files: await siteFiles(next) }, (text) => (busy.value = text));
    stillBuilding.value = status === 'building';
    job.value = exported(next);
    await saveJob(job.value);
    await renderPreview();
  } catch (error) {
    publishError.value = error instanceof Error ? error.message : String(error);
  } finally {
    busy.value = undefined;
  }
}

// The Anki deck is a personal export: open Flags only warn, as docs/PLAN.md sets for personal exports.
const ankiDialog = ref<HTMLDialogElement>();
const deckName = ref('');
const ankiBusy = ref<string>();
const ankiDone = ref<string>();
const ankiError = ref<string>();

function openAnki() {
  if (!job.value) return;
  deckName.value = job.value.plan?.lecture?.title ?? job.value.title;
  ankiDone.value = undefined;
  ankiError.value = undefined;
  bankNote.value = undefined;
  ankiDialog.value?.showModal();
}

function downloadAnki() {
  if (job.value) download(`${fileStem(job.value)}-anki.txt`, ankiFile(handoutAnki(job.value)), 'text/plain');
}

const bankNote = ref<string>();
function downloadBank() {
  if (!job.value) return;
  const bank = handoutQuestionBank(job.value);
  download(`${fileStem(job.value)}-question-bank.csv`, bank.csv, 'text/csv');
  const left = bank.skipped.map((s) => `“${s.stem}” (${s.reason})`).join('; ');
  bankNote.value = `${bank.rows} question${bank.rows === 1 ? '' : 's'} saved.${left ? ` Left out: ${left}.` : ''}`;
}

async function sendAnki() {
  const current = job.value;
  if (!current || !deckName.value) return;
  ankiError.value = undefined;
  try {
    const { added, refused } = await sendToAnki(deckName.value, handoutAnki(current, { images: true }), (page) => fileBytes(`full:${current.id}:${page}`), (text) => (ankiBusy.value = text));
    ankiDone.value = `Added ${added} notes to “${deckName.value}”.${refused.length ? ` Anki already had ${refused.join(', ')}, so it kept its own.` : ''}`;
  } catch (error) {
    ankiError.value = error instanceof Error ? error.message : String(error);
  } finally {
    ankiBusy.value = undefined;
  }
}

async function downloadZip() {
  const current = job.value;
  if (!current || !gate.value.ok) return;
  busy.value = 'Building the study page…';
  try {
    download(`${fileStem(current)}-handout.zip`, new Blob([siteZip(await siteFiles(current)).slice()], { type: 'application/zip' }));
    job.value = exported(current);
    await saveJob(job.value);
  } finally {
    busy.value = undefined;
  }
}
</script>

<template>
  <template v-if="job">
    <header class="head" :data-subject="job.subject">
      <div>
        <p class="crumbs"><RouterLink to="/handout">Handout Pro Max</RouterLink><span>/</span><span>Review</span></p>
        <h1>{{ job.plan?.lecture?.title ?? job.title }}</h1>
        <p class="lede">
          {{ job.flags.length }} flags, {{ open }} still to review.
          <template v-if="!gate.ok">{{ lockReason }}</template>
          <template v-else>Every high-severity flag has a decision; the handout can be exported and published.</template>
        </p>
        <p v-if="job.published" class="lede" role="status">
          Published at <a :href="job.published.url" target="_blank" rel="noopener">{{ job.published.url }}</a><template v-if="stillBuilding">; GitHub Pages is still building, so the link works in a few minutes</template>.
        </p>
      </div>
      <div class="actions">
        <button class="btn btn-quiet" type="button" title="This handout's data and page images in one file, for the evals harness" @click="downloadJobFile">Job file</button>
        <button class="btn" type="button" @click="downloadReport">Download report</button>
        <button class="btn" type="button" @click="openAnki">Exports</button>
        <button class="btn" type="button" :disabled="!gate.ok" :title="lockReason" @click="exportPdf">Print to PDF</button>
        <button class="btn btn-primary" type="button" :disabled="!gate.ok || Boolean(busy)" :title="lockReason" @click="openPublish">{{ busy ?? 'Publish' }}</button>
      </div>
    </header>
    <p v-if="!gate.ok" class="inset lock" role="status">{{ lockReason }}</p>

    <div v-if="flags.length" class="cols" :data-subject="job.subject">
      <section class="col-narrow stack" aria-labelledby="flags-h">
        <h2 id="flags-h">Flags</h2>
        <div class="flags">
          <button v-for="f in flags" :key="f.id" class="flag" type="button" :aria-pressed="f.id === selected" :class="{ done: reviewOf(f) }" @click="selected = f.id">
            <span class="top">
              <span class="sev" :style="{ color: sevStyle(f) }">{{ f.severity }}</span>
              <span v-if="reviewOf(f)" class="v v-ok">{{ reviewOf(f)!.decision === 'approve' ? 'Approved' : reviewOf(f)!.decision === 'edit' ? 'Edited' : 'Rejected' }}</span>
              <span v-else :class="verdictClass(f)">{{ kindLabel(f.kind) }}</span>
            </span>
            <span>{{ f.claimId && claims.get(f.claimId) ? claims.get(f.claimId)!.claim.text : f.message }}</span>
            <span class="mono muted small">{{ where(f) }}</span>
          </button>
        </div>
        <label class="field">
          <span class="label">Your name, for the review log</span>
          <input v-model="reviewer" class="select" type="text" autocomplete="name" placeholder="Reviewer" />
        </label>
      </section>

      <div v-if="flag" class="col-wide">
        <section class="sheet pad stack" aria-labelledby="claim-h">
          <div class="section-h">
            <h2 id="claim-h">{{ claim ? `Claim · ${claim.label}` : 'Code check' }}</h2>
            <span class="tags"><span class="sev" :style="{ color: sevStyle(flag) }">{{ flag.severity }}</span><span :class="verdictClass(flag)">{{ kindLabel(flag.kind) }}</span></span>
          </div>
          <p class="claim" v-html="markup(claim ? (rawTextAt(job, claim.claim.id) ?? claim.claim.text) : flag.message)"></p>
          <p class="mono muted small">{{ where(flag) }}<template v-if="claim?.claim.outsideKnowledge"> · outside knowledge</template></p>
        </section>

        <div class="cols">
          <figure v-if="citedPage" class="col-wide evidence">
            <figcaption class="label">Cited source · {{ job.numbering ? rangeLabel(job.numbering, citedPage) : `page ${citedPage}` }}</figcaption>
            <img v-if="pageImage" :src="pageImage" :alt="`Lecture page ${citedPage}`" class="page-img" />
            <p v-if="evidenceHtml" class="small text-layer" v-html="evidenceHtml"></p>
          </figure>
          <section class="col-narrow inset stack" aria-labelledby="ver-h">
            <h3 id="ver-h" class="label">{{ verdict ? `Verifier · ${verifierName}` : 'Code check' }}</h3>
            <p>{{ verdict?.rationale ?? flag.message }}</p>
            <p v-if="verdict" class="muted small">Checked blind: the verifier saw only this claim and the pages it cites, not the writer’s instructions or notes.</p>
          </section>
        </div>

        <section class="sheet pad stack" aria-labelledby="fix-h">
          <h2 id="fix-h">{{ flag.suggestion ? 'Suggested fix' : 'Decision' }}</h2>
          <p v-if="flag.suggestion && !editing" class="claim" v-html="markup(flag.suggestion)"></p>
          <p v-else-if="!editing" class="muted">No fix suggested. Approve the text as it stands, edit it, or reject the flag.</p>
          <div v-if="editing" class="stack">
            <label class="label" for="edit-text">Your wording (wrap a tape target in [[ ]])</label>
            <textarea id="edit-text" v-model="draft" class="select edit" rows="3" @keydown.enter.meta.prevent="decide('edit')"></textarea>
            <div class="actions">
              <button class="btn btn-primary" type="button" :disabled="!draft.trim()" @click="decide('edit')">Save edit</button>
              <button class="btn" type="button" @click="editing = false">Cancel</button>
            </div>
          </div>
          <div v-else class="actions">
            <button class="btn btn-primary" type="button" @click="decide('approve')">{{ flag.suggestion ? 'Approve fix' : 'Approve as is' }}</button>
            <button class="btn" type="button" @click="startEdit">Edit</button>
            <button class="btn" type="button" @click="decide('reject')">Reject flag</button>
          </div>
          <p class="muted small">Keys: <kbd>A</kbd> approve · <kbd>E</kbd> edit · <kbd>R</kbd> reject · <kbd>J</kbd> next flag. Every decision is logged with the handout.</p>
        </section>

        <section v-if="preview" class="section" aria-labelledby="page-h">
          <div class="section-h"><h2 id="page-h">The page</h2><span class="muted">Re-rendered after every decision</span></div>
          <iframe ref="frame" class="preview" title="Handout page" :srcdoc="preview" @load="scrollPreview"></iframe>
        </section>
      </div>
    </div>
    <p v-else class="sheet pad">This handout has no flags. Its fact-check found nothing to review.</p>

    <dialog ref="ankiDialog" class="sheet pad publish" aria-labelledby="exports-h">
      <div class="stack">
        <h2 id="exports-h">Exports</h2>
        <h3>Anki deck</h3>
        <p class="muted small">One cloze note per topic in slide order. The clozes are the handout’s tape targets; the back holds its m.), x.), [USMLE] and episode lines. The summary pages come last.</p>
        <p v-if="!gate.ok" class="inset lock" role="status">{{ lockReason }} Until then, cards can carry the errors those flags point at.</p>
        <label class="field">Anki deck name
          <input v-model.trim="deckName" class="select" required />
        </label>
        <div class="actions">
          <button class="btn btn-primary" type="button" :disabled="!deckName || Boolean(ankiBusy)" @click="sendAnki">{{ ankiBusy ?? 'Send to Anki' }}</button>
          <button class="btn" type="button" @click="downloadAnki">Download for import (.txt)</button>
          <button class="btn btn-quiet" type="button" @click="ankiDialog?.close()">Close</button>
        </div>
        <p class="muted small">Send to Anki needs Anki open with the AnkiConnect add-on, and adds each slide image. The file imports as note type Cloze, columns Text, Back Extra and Tags, with HTML allowed, and has no images.</p>
        <p v-if="ankiDone" role="status">{{ ankiDone }}</p>
        <p v-if="ankiError" class="inset lock" role="alert">{{ ankiError }}</p>
        <h3>Question bank</h3>
        <p class="muted small">The AC and Check items with two to four options, in the sheet the Anatomy Zombie Quiz loads: Category, Text, Choice1 to Choice4, CorrectIndex, ImageId and Explanation.</p>
        <div class="actions">
          <button class="btn" type="button" @click="downloadBank">Download question bank (.csv)</button>
        </div>
        <p v-if="bankNote" class="small" role="status">{{ bankNote }}</p>
      </div>
    </dialog>

    <dialog ref="dialog" class="sheet pad publish" aria-labelledby="publish-h">
      <div class="stack">
        <h2 id="publish-h">Publish this handout</h2>
        <form v-if="publishing.token" class="stack" @submit.prevent="publishPages">
          <h3>GitHub Pages</h3>
          <label class="field">Repository for this subject block
            <input v-model.trim="repo" class="select mono" required pattern="[A-Za-z0-9._\-]+" spellcheck="false" />
          </label>
          <label class="field">Google Drive folder of the block (optional)
            <input v-model.trim="drive" class="select" type="url" placeholder="https://drive.google.com/drive/folders/…" />
          </label>
          <p class="muted small">The cover gets a QR code for the published page{{ drive ? ' and one for the Drive folder' : '' }}.</p>
          <label class="check">
            <input v-model="allowed" type="checkbox" />
            <span>These pages show the lecturer’s slides from {{ job.source.name }}. I have permission to put them on a public website.</span>
          </label>
          <button class="btn btn-primary" type="submit" :disabled="!allowed || !repo || Boolean(busy)">{{ busy ?? 'Publish to GitHub Pages' }}</button>
        </form>
        <p v-else class="inset">To publish a link, add a GitHub token in <RouterLink to="/connections">AI connections</RouterLink>.</p>
        <p v-if="publishError" class="inset lock" role="alert">{{ publishError }}</p>
        <h3>Or download</h3>
        <p class="muted small">The study page, the fact-check report and the steps to publish them yourself, in one ZIP.</p>
        <div class="actions">
          <button class="btn" type="button" :disabled="Boolean(busy)" @click="downloadZip">Download ZIP</button>
          <button class="btn btn-quiet" type="button" @click="dialog?.close()">Close</button>
        </div>
      </div>
    </dialog>
  </template>
  <section v-else class="sheet pad stack">
    <h1>Review</h1>
    <p class="muted">No handout is waiting for review. Flags appear here after a handout’s fact-check.</p>
    <RouterLink class="btn" to="/handout">Go to Handout Pro Max</RouterLink>
  </section>
</template>

<style scoped>
.stack { display: flex; flex-direction: column; gap: 10px; }
.small { font-size: 12.5px; }
.claim { font-size: 17px; }
.lock { color: var(--warn); }
.flag.done { opacity: 0.72; }
.evidence { margin: 0; display: flex; flex-direction: column; gap: 8px; }
.page-img { width: 100%; height: auto; border: 1px solid var(--rule); border-radius: 4px; background: #fff; }
.text-layer { margin: 0; color: var(--ink-2); max-height: 9em; overflow: auto; }
.edit { width: 100%; min-height: 88px; padding: 10px; font: inherit; line-height: 1.5; }
.field { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
.publish { width: min(560px, calc(100vw - 32px)); border: 1px solid var(--rule); }
.publish::backdrop { background: rgb(15 20 30 / 0.35); }
.check { display: flex; gap: 10px; align-items: flex-start; line-height: 1.45; }
.check input { margin-top: 4px; }
.preview { width: 100%; height: 70vh; border: 1px solid var(--rule); border-radius: 10px; background: #ddd; }
.sev { text-transform: uppercase; }
</style>

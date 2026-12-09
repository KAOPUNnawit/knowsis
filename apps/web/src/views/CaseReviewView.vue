<script setup lang="ts">
import { type Flag, type Review, checkPublishGate } from '@knowsis/core';
import { type CaseJob, applyCaseReview, caseClaims, caseRawText } from '@knowsis/pipelines';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import FlagReview, { type ReviewedClaim } from '../components/FlagReview.vue';
import { caseUrl } from '../cases.ts';
import { listCases, updateJob } from '../jobs.ts';

const route = useRoute();
const job = ref<CaseJob>();
const selected = ref<string>();
const previewUrl = ref<string>();

onMounted(async () => {
  const cases = await listCases();
  job.value = cases.find((c) => c.id === route.query.job) ?? cases.find((c) => c.flags.length > 0);
  renderPreview();
});
onBeforeUnmount(() => previewUrl.value && URL.revokeObjectURL(previewUrl.value));

const claims = computed(() => new Map<string, ReviewedClaim>(job.value ? caseClaims(job.value).map((c) => [c.claim.id, c]) : []));
const gate = computed(() => (job.value ? checkPublishGate(job.value.flags, job.value.reviews) : { ok: false as const, blocking: [] }));
const open = computed(() => job.value?.flags.filter((f) => !job.value!.reviews.some((r) => r.flagId === f.id)).length ?? 0);
const lockReason = computed(() =>
  gate.value.ok ? '' : `Publishing stays locked until ${gate.value.blocking.length === 1 ? 'the high-severity flag is' : `${gate.value.blocking.length} high-severity flags are`} approved, edited or rejected.`,
);

const cited = (f: Flag, c: ReviewedClaim | undefined) => {
  const cur = job.value;
  const loc = f.locator ?? c?.claim.citations[0]?.locator;
  if (!cur || !loc) return undefined;
  if (loc.kind === 'page') {
    const src = cur.sources.find((s) => s.id === loc.sourceId);
    return src ? { key: `full:${cur.id}:${src.id}:${loc.page}`, text: src.pages[loc.page - 1]?.text ?? '', label: `${src.name}, p. ${loc.page}`, alt: `Page ${loc.page} of ${src.name}` } : undefined;
  }
  if (loc.kind === 'slide' && loc.sourceId === 'case') return { key: '', text: cur.text, label: 'The case', alt: '' };
  const web = loc.kind === 'slide' ? cur.opened.find((o) => o.url === loc.sourceId) : undefined;
  return web ? { key: '', text: web.text, label: web.title || web.url, alt: '' } : undefined;
};
const where = (f: Flag) => (f.claimId && claims.value.get(f.claimId)?.label) || 'code check';

async function decide(review: Review) {
  if (!job.value) return;
  job.value = applyCaseReview(job.value, review);
  await updateJob(job.value);
  renderPreview();
}

function renderPreview() {
  if (!job.value?.plan) return;
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value);
  previewUrl.value = caseUrl(job.value, 'tutor');
}

const slideOf = (claimId: string | undefined) => {
  const head = claimId?.split('.')[0];
  return !head || head === 'cover' || head === 'flow' ? 'start' : head;
};
const previewAt = computed(() => previewUrl.value && `${previewUrl.value}#${slideOf(job.value?.flags.find((f) => f.id === selected.value)?.claimId)}`);
</script>

<template>
  <template v-if="job">
    <header class="head">
      <div>
        <p class="crumbs"><RouterLink :to="{ path: '/case', query: { job: job.id } }">Case presentation</RouterLink><span>/</span><span>Review</span></p>
        <h1>{{ job.plan?.title ?? job.course }}</h1>
        <p class="lede">
          {{ job.flags.length }} flag{{ job.flags.length === 1 ? '' : 's' }}, {{ open }} still to review.
          <template v-if="gate.ok">Every high-severity flag has a decision, so the case can be published.</template>
        </p>
      </div>
    </header>
    <p v-if="!gate.ok" class="inset lock" role="status">{{ lockReason }}</p>

    <FlagReview v-if="job.flags.length" v-model:selected="selected" :flags="job.flags" :reviews="job.reviews" :verdicts="job.verdicts" :claims="claims" :raw-text="(id) => caseRawText(job!, id)" :where="where" :cited="cited" :decide="decide" edit-hint="keep blanks in {{ }} and bold in <b> </b>" noun="case">
      <section v-if="previewAt" class="section" aria-labelledby="case-preview-h">
        <div class="section-h"><h2 id="case-preview-h">The tutor view</h2><span class="muted">Re-rendered after every decision</span></div>
        <iframe class="preview" title="Tutor view" :src="previewAt"></iframe>
      </section>
    </FlagReview>
    <p v-else class="sheet pad">This case has no flags. Its fact-check found nothing to review.</p>
  </template>
  <section v-else class="sheet pad">
    <h1>Review</h1>
    <p class="muted">No case is waiting for review. Flags appear here after a case’s fact-check.</p>
    <RouterLink class="btn" to="/case">Go to Case presentation</RouterLink>
  </section>
</template>

<style scoped>
.lock { color: var(--warn); }
.preview { width: 100%; height: 70vh; border: 1px solid var(--rule); border-radius: 10px; background: #fff; }
</style>

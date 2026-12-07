<script setup lang="ts">
import type { Flag, Review } from '@knowsis/core';
import { type SpotJob, applySpotReview, spotClaims, spotRawText } from '@knowsis/pipelines';
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import FlagReview, { type ReviewedClaim } from '../components/FlagReview.vue';
import { listSpots, saveSpot } from '../jobs.ts';
import { spotPrintLock } from '../spots.ts';

const route = useRoute();
const job = ref<SpotJob>();
const selected = ref<string>();

onMounted(async () => {
  const spots = await listSpots();
  job.value = spots.find((s) => s.id === route.query.job) ?? spots.find((s) => s.flags.length > 0);
});

const FIXED = 'The PDF prints this map or table as the writer made it. Your decision is logged, but an edit changes nothing on the page.';
const claims = computed(() => new Map<string, ReviewedClaim>(job.value ? spotClaims(job.value).map(({ claim, label, writable }) => [claim.id, { claim, label, ...(writable ? {} : { note: FIXED }) }]) : []));
const lock = computed(() => (job.value ? spotPrintLock(job.value) : ''));
const open = computed(() => job.value?.flags.filter((f) => !job.value!.reviews.some((r) => r.flagId === f.id)).length ?? 0);

// A Flag shows the handout page it cites, else its station's picture; a station left out has none.
const cited = (f: Flag, c: ReviewedClaim | undefined) => {
  const current = job.value!;
  const loc = f.locator ?? c?.claim.citations[0]?.locator;
  const source = loc?.kind === 'page' ? current.sources.find((s) => s.id === loc.sourceId) : undefined;
  if (loc?.kind === 'page' && source) return { key: `full:${current.id}:${source.id}:${loc.page}`, text: source.pages[loc.page - 1]?.text ?? '', label: `${source.name}, p. ${loc.page}`, alt: `Page ${loc.page} of ${source.name}` };
  const station = current.stations.find((s) => s.number === Number(/^(?:s|flag-(?:key|rule)-)(\d+)/.exec(f.claimId ?? f.id)?.[1]));
  return station && { key: `photo:${current.id}:${station.page}`, text: '', label: `Station ${station.number}, the key's picture`, alt: `The picture of station ${station.number}` };
};
const where = (f: Flag) => (f.claimId && claims.value.get(f.claimId)?.label) || 'code check';

async function decide(review: Review) {
  if (!job.value) return;
  job.value = applySpotReview(job.value, review);
  await saveSpot(job.value);
}
</script>

<template>
  <template v-if="job">
    <header class="head">
      <div>
        <p class="crumbs"><RouterLink :to="{ path: '/spot', query: { job: job.id } }">Spot test</RouterLink><span>/</span><span>Review</span></p>
        <h1>{{ job.title }}</h1>
        <p class="lede">
          {{ job.flags.length }} flag{{ job.flags.length === 1 ? '' : 's' }}, {{ open }} still to review.
          <template v-if="!lock">Every high-severity flag has a decision, so the PDF can be printed.</template>
        </p>
      </div>
    </header>
    <p v-if="lock" class="inset lock" role="status">{{ lock }}</p>

    <FlagReview v-if="job.flags.length" v-model:selected="selected" :flags="job.flags" :reviews="job.reviews" :verdicts="job.verdicts" :claims="claims" :raw-text="(id) => spotRawText(job!, id)" :where="where" :cited="cited" :decide="decide" edit-hint="write the explanation, or for a doubt about the key the note printed under its answer" noun="spot test" />
    <p v-else class="sheet pad">This spot test has no flags. Its fact-check found nothing to review.</p>
  </template>
  <section v-else class="sheet pad">
    <h1>Review</h1>
    <p class="muted">No spot test is waiting for review. Flags appear here after a spot test's fact-check.</p>
    <RouterLink class="btn" to="/spot">Go to Spot test</RouterLink>
  </section>
</template>

<style scoped>
.lock { color: var(--warn); }
</style>

<script setup lang="ts">
import { type Flag, type Review, checkPublishGate } from '@knowsis/core';
import { type DeckJob, applyDeckReview, deckClaims, deckRawText } from '@knowsis/pipelines';
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import FlagReview, { type ReviewedClaim } from '../components/FlagReview.vue';
import { deckUrl } from '../decks.ts';
import { listDecks, updateJob } from '../jobs.ts';

const route = useRoute();
const job = ref<DeckJob>();
const selected = ref<string>();
const deckPage = ref<string>();

onMounted(async () => {
  const decks = await listDecks();
  job.value = decks.find((d) => d.id === route.query.deck) ?? decks.find((d) => d.flags.length > 0);
  await renderDeck();
});

const claims = computed(() => new Map<string, ReviewedClaim>(job.value ? deckClaims(job.value).map((c) => [c.claim.id, c]) : []));
const gate = computed(() => (job.value ? checkPublishGate(job.value.flags, job.value.reviews) : { ok: false as const, blocking: [] }));
const open = computed(() => job.value?.flags.filter((f) => !job.value!.reviews.some((r) => r.flagId === f.id)).length ?? 0);
const lockReason = computed(() =>
  gate.value.ok ? '' : `Publishing stays locked until ${gate.value.blocking.length === 1 ? 'the high-severity flag is' : `${gate.value.blocking.length} high-severity flags are`} approved, edited or rejected.`,
);

const cited = (f: Flag, c: ReviewedClaim | undefined) => {
  const loc = f.locator ?? c?.claim.citations[0]?.locator;
  const source = loc?.kind === 'page' ? job.value?.sources.find((s) => s.id === loc.sourceId) : undefined;
  if (loc?.kind !== 'page' || !source) return undefined;
  return { key: `full:${job.value!.id}:${source.id}:${loc.page}`, text: source.pages[loc.page - 1]?.text ?? '', label: `${source.name}, p. ${loc.page}`, alt: `Page ${loc.page} of ${source.name}` };
};
const where = (f: Flag) => (f.claimId && claims.value.get(f.claimId)?.label) || 'code check';

async function decide(review: Review) {
  if (!job.value) return;
  job.value = applyDeckReview(job.value, review);
  await updateJob(job.value);
  await renderDeck();
}

// The tutor deck re-renders after every decision, open on the card, question or section intro the Flag sits on.
async function renderDeck() {
  if (!job.value) return;
  if (deckPage.value) URL.revokeObjectURL(deckPage.value);
  deckPage.value = await deckUrl(job.value, 'tutor');
}
const itemOf = (claimId: string | undefined) => {
  const head = claimId?.split('.')[0];
  return head && job.value?.plan?.sections.some((s) => s.id === head) ? `sec-${head}` : head;
};
const deckAt = computed(() => deckPage.value && `${deckPage.value}#${itemOf(job.value?.flags.find((f) => f.id === selected.value)?.claimId) ?? 'start'}`);
</script>

<template>
  <template v-if="job">
    <header class="head">
      <div>
        <p class="crumbs"><RouterLink :to="{ path: '/tutoring', query: { job: job.id } }">Peer Tutoring Studio</RouterLink><span>/</span><span>Review</span></p>
        <h1>{{ job.course }}</h1>
        <p class="lede">
          {{ job.flags.length }} flag{{ job.flags.length === 1 ? '' : 's' }}, {{ open }} still to review.
          <template v-if="gate.ok">Every high-severity flag has a decision, so the deck can be published.</template>
        </p>
      </div>
    </header>
    <p v-if="!gate.ok" class="inset lock" role="status">{{ lockReason }}</p>

    <FlagReview
      v-if="job.flags.length"
      v-model:selected="selected"
      :flags="job.flags"
      :reviews="job.reviews"
      :verdicts="job.verdicts"
      :claims="claims"
      :raw-text="(id) => deckRawText(job!, id)"
      :where="where"
      :cited="cited"
      :decide="decide"
      edit-hint="keep each blank in {{ }}"
      noun="deck"
    >
      <section v-if="deckAt" class="section" aria-labelledby="deck-h">
        <div class="section-h"><h2 id="deck-h">The tutor deck</h2><span class="muted">Re-rendered after every decision</span></div>
        <iframe class="preview" title="Tutor deck" :src="deckAt"></iframe>
      </section>
    </FlagReview>
    <p v-else class="sheet pad">This deck has no flags. Its fact-check found nothing to review.</p>
  </template>
  <section v-else class="sheet pad">
    <h1>Review</h1>
    <p class="muted">No deck is waiting for review. Flags appear here after a deck’s fact-check.</p>
    <RouterLink class="btn" to="/tutoring">Go to the Peer Tutoring Studio</RouterLink>
  </section>
</template>

<style scoped>
.lock { color: var(--warn); }
.preview { width: 100%; height: 70vh; border: 1px solid var(--rule); border-radius: 10px; background: #fff; }
</style>

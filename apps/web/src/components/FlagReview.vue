<script setup lang="ts">
import type { Claim, Flag, Review } from '@knowsis/core';
import { type CheckedVerdict, noModelChecked } from '@knowsis/factcheck';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { modelLabel } from '../ai.ts';
import { fileUrl } from '../jobs.ts';

export interface ReviewedClaim { claim: Claim; label: string; note?: string }
/** The page a Flag cites: the stored image's key, its text layer, and how the screen names it. */
export interface CitedPage { key: string; text: string; label: string; alt: string }

/** The flag list and the decision panel of a Review screen; the handout and the deck each say where a Claim lives. */
const props = defineProps<{
  flags: Flag[];
  reviews: Review[];
  verdicts: CheckedVerdict[];
  claims: Map<string, ReviewedClaim>;
  rawText: (claimId: string) => string | undefined;
  where: (flag: Flag) => string;
  cited: (flag: Flag, claim: ReviewedClaim | undefined) => CitedPage | undefined;
  /** Records the decision; the next open Flag is selected once it resolves. When it throws, the Flag stays open with the error shown. */
  decide: (review: Review) => Promise<void>;
  /** What the edit box keeps, as in "wrap a tape target in [[ ]]". */
  editHint: string;
  noun: string;
}>();
const selected = defineModel<string | undefined>('selected');

const editing = ref(false);
const refused = ref('');
// What was typed for one Flag must never be saved to another.
watch(selected, () => {
  refused.value = '';
  editing.value = false;
});
const draft = ref('');
const reviewer = ref(localStorage.getItem('synapse.reviewer') ?? '');
watch(reviewer, (name) => localStorage.setItem('synapse.reviewer', name));

const SEVERITY = { high: 0, medium: 1, low: 2 } as const;
const KIND_LABEL: Partial<Record<Flag['kind'], string>> = { 'answer-uncertain': 'Answer uncertain' };
const kindLabel = (kind: Flag['kind']) => KIND_LABEL[kind] ?? kind[0]!.toUpperCase() + kind.slice(1).replace(/[_-]/g, ' ');
const verdictClass = (flag: Flag) => (flag.severity === 'high' ? 'v v-bad' : flag.severity === 'medium' ? 'v v-warn' : 'tag');
const sevStyle = (flag: Flag) => (flag.severity === 'high' ? 'var(--bad)' : flag.severity === 'medium' ? 'var(--warn)' : 'var(--ink-2)');

const reviewOf = (flag: Flag) => props.reviews.find((r) => r.flagId === flag.id);
const flags = computed(() =>
  [...props.flags].sort((a, b) => Number(Boolean(reviewOf(a))) - Number(Boolean(reviewOf(b))) || SEVERITY[a.severity] - SEVERITY[b.severity]),
);
const flag = computed(() => flags.value.find((f) => f.id === selected.value));
const claim = computed(() => (flag.value?.claimId ? props.claims.get(flag.value.claimId) : undefined));
// A Flag a code check raised gives its own reason, even when the verifier also judged the Claim.
const verdict = computed(() => (flag.value?.origin === 'verifier' ? props.verdicts.find((v) => v.claimId === flag.value?.claimId) : undefined));
const verifierName = computed(() => modelLabel(verdict.value?.model) ?? 'Code checks');
// A stand-in for a Claim no model of another family than its writers' could check is no model's judgement.
const checkedBlind = computed(() => !!verdict.value && !noModelChecked(verdict.value));

onMounted(() => {
  selected.value ??= flags.value.find((f) => !reviewOf(f))?.id ?? flags.value[0]?.id;
  addEventListener('keydown', onKey);
});
onBeforeUnmount(() => removeEventListener('keydown', onKey));

const page = computed(() => (flag.value ? props.cited(flag.value, claim.value) : undefined));
const pageImage = ref<string>();
watch(() => page.value?.key, async (key) => {
  pageImage.value = key ? await fileUrl(key) : undefined;
}, { immediate: true });

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** A handout's [[tape targets]] and a deck's {{blanks}} show as targets; a deck's <b>, <i>, <sub> and <sup> marks stay marks. */
const markup = (text: string) =>
  escapeHtml(text)
    .replace(/\[\[(.+?)\]\]|\{\{(.+?)\}\}/g, (_, tape, blank) => `<span class="k">${tape ?? blank}</span>`)
    .replace(/⟨[^⟩]+⟩/g, '<span class="enz">$&</span>')
    .replace(/&lt;(\/?)(b|i|sub|sup)&gt;/g, '<$1$2>');

/** The cited page's text layer with the verifier's quote highlighted. */
const evidenceHtml = computed(() => {
  const text = page.value?.text;
  if (!text) return '';
  const quote = verdict.value?.quote?.trim();
  const safe = escapeHtml(text);
  if (!quote) return safe;
  const at = text.toLowerCase().indexOf(quote.toLowerCase());
  return at < 0 ? safe : `${escapeHtml(text.slice(0, at))}<span class="hl">${escapeHtml(text.slice(at, at + quote.length))}</span>${escapeHtml(text.slice(at + quote.length))}`;
});

async function decide(decision: 'approve' | 'reject' | 'edit') {
  const f = flag.value;
  if (!f || (decision === 'edit' && !draft.value.trim())) return;
  const name = reviewer.value.trim() || 'Reviewer';
  const at = new Date().toISOString();
  const review: Review =
    decision === 'edit' ? { flagId: f.id, decision, editedText: draft.value.trim(), reviewer: name, at } : { flagId: f.id, decision, reviewer: name, at };
  try {
    await props.decide(review);
  } catch (e) {
    refused.value = e instanceof Error ? e.message : String(e);
    return;
  }
  refused.value = '';
  editing.value = false;
  goNext();
}

function startEdit() {
  if (!flag.value) return;
  draft.value = flag.value.suggestion ?? (flag.value.claimId ? props.rawText(flag.value.claimId) : '') ?? '';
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
  if (document.querySelector('dialog[open]')) return;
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
</script>

<template>
  <div class="cols">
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
        <p class="claim" v-html="markup(claim ? (rawText(claim.claim.id) ?? claim.claim.text) : flag.message)"></p>
        <p class="mono muted small">{{ where(flag) }}<template v-if="claim?.claim.outsideKnowledge"> · outside knowledge</template></p>
      </section>

      <div class="cols">
        <figure v-if="page" class="col-wide evidence">
          <figcaption class="label">Cited source · {{ page.label }}</figcaption>
          <img v-if="pageImage" :src="pageImage" :alt="page.alt" class="page-img" />
          <p v-if="evidenceHtml" class="small text-layer" v-html="evidenceHtml"></p>
        </figure>
        <section class="col-narrow inset stack" aria-labelledby="ver-h">
          <h3 id="ver-h" class="label">{{ !verdict ? 'Code check' : checkedBlind ? `Verifier · ${verifierName}` : 'Not checked by any model' }}</h3>
          <p>{{ verdict?.rationale ?? flag.message }}</p>
          <p v-if="verdict?.fix && !flag.suggestion">Suggested wording: <span v-html="markup(verdict.fix)"></span></p>
          <p v-if="checkedBlind" class="muted small">Checked blind: the verifier saw only this claim and the pages it cites, not the writer’s instructions or notes.</p>
        </section>
      </div>

      <section class="sheet pad stack" aria-labelledby="fix-h">
        <h2 id="fix-h">{{ flag.suggestion ? 'Suggested fix' : 'Decision' }}</h2>
        <p v-if="flag.suggestion && !editing" class="claim" v-html="markup(flag.suggestion)"></p>
        <p v-else-if="!editing" class="muted">No fix suggested. Approve the text as it stands, edit it, or reject the flag.</p>
        <p v-if="claim?.note" class="inset" role="note">{{ claim.note }}</p>
        <div v-if="editing" class="stack">
          <label class="label" for="edit-text">Your wording ({{ editHint }})</label>
          <textarea id="edit-text" v-model="draft" class="select edit" rows="3" @keydown.enter.meta.prevent="decide('edit')" @keydown.enter.ctrl.prevent="decide('edit')"></textarea>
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
        <p v-if="refused" class="inset err" role="alert">{{ refused }}</p>
        <p class="muted small">Keys: <kbd>A</kbd> approve · <kbd>E</kbd> edit · <kbd>R</kbd> reject · <kbd>J</kbd> next flag. Every decision is logged with the {{ noun }}.</p>
      </section>

      <slot :flag="flag" />
    </div>
  </div>
</template>

<style scoped>
.stack { display: flex; flex-direction: column; gap: 10px; }
.small { font-size: 12.5px; }
.claim { font-size: 17px; white-space: pre-wrap; }
.flag.done { opacity: 0.72; }
.evidence { margin: 0; display: flex; flex-direction: column; gap: 8px; }
.page-img { width: 100%; height: auto; border: 1px solid var(--rule); border-radius: 4px; background: #fff; }
.text-layer { margin: 0; color: var(--ink-2); max-height: 9em; overflow: auto; }
.edit { width: 100%; min-height: 88px; padding: 10px; font: inherit; line-height: 1.5; }
.field { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
.sev { text-transform: uppercase; }
.err { color: var(--bad); }
</style>

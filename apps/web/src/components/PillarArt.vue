<script setup lang="ts">
// What each pillar makes, drawn in the design system's own line and colour. Decoration: the card's words say the same.
defineProps<{ pillar: 'lecture' | 'deck' | 'handout' }>();
</script>

<template>
  <svg class="art" viewBox="0 0 320 150" aria-hidden="true">
    <!-- Lecture: the player with two flagged moments on its timeline, and the transcript with one line flagged. -->
    <g v-if="pillar === 'lecture'">
      <rect class="screen" x="22" y="18" width="158" height="92" rx="5" />
      <circle class="on-screen" cx="101" cy="64" r="15" />
      <path class="on-screen fill" d="M96,56 L109,64 L96,72 Z" />
      <rect class="track" x="22" y="121" width="158" height="4" rx="2" />
      <rect class="accent" x="22" y="121" width="70" height="4" rx="2" />
      <rect class="warn" x="62" y="116" width="3" height="14" rx="1" />
      <rect class="warn" x="128" y="116" width="3" height="14" rx="1" />
      <rect class="paper" x="196" y="18" width="104" height="114" rx="5" />
      <rect class="warn-soft" x="201" y="62" width="94" height="22" rx="3" />
      <g v-for="y in [32, 50, 68, 78, 96, 114]" :key="y">
        <rect v-if="y !== 78" class="mute" :x="206" :y="y - 2" width="16" height="4" rx="2" />
        <rect :class="y === 68 || y === 78 ? 'warn' : 'line'" :x="230" :y="y - 2" :width="y % 3 ? 58 : 44" height="4" rx="2" />
      </g>
    </g>

    <!-- Peer Tutoring Studio: a card of the deck with a cloze blank, and a past-paper question with its answer marked. -->
    <g v-else-if="pillar === 'deck'">
      <rect class="paper" x="44" y="12" width="212" height="118" rx="5" transform="rotate(-3 150 71)" />
      <rect class="paper" x="54" y="20" width="212" height="118" rx="5" />
      <rect class="accent" x="70" y="36" width="76" height="7" rx="2" />
      <rect class="line" x="70" y="56" width="42" height="4" rx="2" />
      <rect class="accent-soft" x="118" y="49" width="54" height="16" rx="3" />
      <rect class="accent" x="118" y="63" width="54" height="2" />
      <rect class="line" x="178" y="56" width="62" height="4" rx="2" />
      <rect class="line" x="70" y="74" width="120" height="4" rx="2" />
      <g v-for="(y, i) in [92, 106, 120]" :key="y">
        <circle :class="i === 1 ? 'ok' : 'ring'" cx="76" :cy="y" r="5" />
        <rect :class="i === 1 ? 'ok' : 'line'" x="88" :y="y - 2" :width="[86, 64, 100][i]" height="4" rx="2" />
      </g>
      <path class="tick" d="M73.5,106 L75.4,108 L78.8,104" />
    </g>

    <!-- Handout ProMax: a lecture slide becomes an A4 page with its bullets, a taped term and a past-paper item. -->
    <g v-else>
      <rect class="paper" x="22" y="44" width="104" height="64" rx="3" />
      <rect class="ink" x="32" y="55" width="50" height="6" rx="2" />
      <rect v-for="(y, i) in [70, 80, 90]" :key="y" class="line" x="32" :y="y" :width="[72, 58, 66][i]" height="4" rx="2" />
      <path class="arrow" d="M138,76 H170 M162,69 L170,76 L162,83" />
      <rect class="paper" x="186" y="10" width="100" height="130" />
      <rect class="accent" x="186" y="10" width="100" height="5" />
      <path class="margin" d="M262,15 V140" />
      <g v-for="y in [26, 38, 50, 62, 74, 86, 98, 110, 122, 134]" :key="y">
        <circle class="hole" cx="270" :cy="y" r="1" />
        <circle class="hole" cx="278" :cy="y" r="1" />
      </g>
      <rect class="accent" x="196" y="26" width="44" height="6" rx="2" />
      <rect class="line" x="196" y="42" width="56" height="4" rx="2" />
      <rect class="warn-soft" x="194" y="51" width="34" height="12" rx="2" />
      <rect class="ink" x="198" y="55" width="26" height="4" rx="2" />
      <rect class="line" x="232" y="55" width="20" height="4" rx="2" />
      <rect class="line" x="196" y="70" width="48" height="4" rx="2" />
      <rect class="box" x="196" y="86" width="56" height="42" rx="3" />
      <rect class="mute" x="202" y="93" width="18" height="4" rx="2" />
      <rect class="line" x="202" y="104" width="42" height="4" rx="2" />
      <rect class="ok" x="202" y="115" width="30" height="4" rx="2" />
    </g>
  </svg>
</template>

<style scoped>
/* The height is capped for the one-column layout, where a card is wide. */
.art { display: block; width: 100%; height: auto; max-height: 190px; border-radius: 6px; background: var(--inset); }
.paper { fill: var(--sheet); stroke: var(--rule-2); }
.screen { fill: #1b2230; }
.on-screen { fill: none; stroke: #e8ecf2; stroke-width: 1.5; stroke-linejoin: round; }
.on-screen.fill { fill: #e8ecf2; }
.track, .line { fill: var(--rule-2); }
.mute { fill: var(--rule); }
.ink { fill: var(--ink); }
.accent { fill: var(--accent); }
.accent-soft { fill: var(--accent-soft); }
.warn { fill: var(--warn); }
.warn-soft { fill: var(--warn-soft); }
.ok { fill: var(--ok); }
.ring { fill: var(--sheet); stroke: var(--rule-2); stroke-width: 1.5; }
.tick { fill: none; stroke: #ffffff; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.arrow { fill: none; stroke: var(--ink-2); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.margin { stroke: var(--rule); }
.hole { fill: var(--rule-2); }
.box { fill: var(--accent-soft); stroke: var(--rule); }
</style>

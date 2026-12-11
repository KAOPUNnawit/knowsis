<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import type { Halt } from '../runs.ts';

// Pause and Stop for a running Job or batch, and Continue for one that is not running. The parent halts the run. While
// it ends, the button pressed says so; once it has ended, the line says how, and the keyboard goes to Continue, to the
// row that holds the buttons, or to that line.
const props = defineProps<{
  /** What the buttons act on, for their names: "Pause CVS I". */
  name: string;
  /** This tab's turn: whether it runs, and the halt pressed, which is ending while it runs and once it has ended is how it ended. */
  turn: { running: boolean; why?: Halt | undefined };
  /** Shown when the Job can be continued here: the Stage it takes up, or '' to name none. */
  next?: string | undefined;
  stopped?: boolean | undefined;
  /** Offers Stop alone, for work that cannot be taken up again where it halted. */
  stopOnly?: boolean;
  /** What the line says once a halt has ended a turn that is not a run of a Job's Stages: a batch's, a check's. */
  says?: Record<Halt, string> | undefined;
}>();
const emit = defineEmits<{ pause: []; stop: []; continue: [] }>();

const SAID: Record<Halt, string> = { pause: 'Paused. Continue takes it up at the Stage it was in.', stop: 'Stopped. Nothing continues it until you start it again.' };
const said = computed(() => (!props.turn.running && props.turn.why ? (props.says ?? SAID)[props.turn.why] : ''));
const root = ref<HTMLElement>();
const again = ref<HTMLButtonElement>();
const told = ref<HTMLElement>();
let pressed = false;

function halt(why: Halt) {
  // A Stop can follow a Pause that is still ending; nothing follows a Stop.
  if (props.turn.why === 'stop' || props.turn.why === why) return;
  pressed = true;
  if (why === 'pause') emit('pause');
  else emit('stop');
}
watch(
  () => props.turn.running,
  async (running) => {
    if (running || !pressed) return;
    pressed = false;
    await nextTick();
    (again.value ?? root.value?.closest<HTMLElement>('.row[tabindex="-1"]') ?? told.value)?.focus();
  },
);
</script>

<template>
  <span ref="root" class="run">
    <template v-if="turn.running">
      <button v-if="!stopOnly" class="btn" type="button" :aria-label="`${turn.why === 'pause' ? 'Pausing' : 'Pause'} ${name}`" :aria-disabled="Boolean(turn.why)" @click="halt('pause')">{{ turn.why === 'pause' ? 'Pausing…' : 'Pause' }}</button>
      <button class="btn btn-quiet" type="button" :aria-label="`${turn.why === 'stop' ? 'Stopping' : 'Stop'} ${name}`" :aria-disabled="turn.why === 'stop'" @click="halt('stop')">{{ turn.why === 'stop' ? 'Stopping…' : 'Stop' }}</button>
    </template>
    <template v-else-if="next !== undefined">
      <span v-if="stopped" class="tag">Stopped by you</span>
      <button ref="again" class="btn btn-primary" type="button" @click="emit('continue')">{{ stopped ? 'Start again' : 'Continue' }}{{ next ? `: ${next}` : '' }}</button>
    </template>
    <!-- Only there once a halt has ended the turn, as the Studio's other status lines, so one screen holds few. -->
    <span v-if="said" ref="told" class="said muted" role="status" tabindex="-1">{{ said }}</span>
  </span>
</template>

<style scoped>
.run { display: contents; }
.said { align-self: center; font-size: 13.5px; }
</style>

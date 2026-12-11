<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';

// Pause and Stop for a running Job or batch, and Continue for one that is not running. The parent halts the run; this
// says so, and once the run has ended puts the keyboard on Continue, or on the row that holds the buttons.
const props = defineProps<{
  /** What the buttons act on, for their names: "Pause CVS I". */
  name: string;
  running: boolean;
  /** Shown when the Job can be continued here: the Stage it takes up, or '' to name none. */
  next?: string | undefined;
  stopped?: boolean | undefined;
  /** Offers Stop alone, for work that cannot be taken up again where it halted. */
  stopOnly?: boolean;
}>();
const emit = defineEmits<{ pause: []; stop: []; continue: [] }>();

const SAID = { pause: 'Paused. Continue takes it up at the Stage it was in.', stop: 'Stopped. Nothing continues it until you start it again.' };
const said = ref('');
const root = ref<HTMLElement>();
const again = ref<HTMLButtonElement>();
let halted = false;

function halt(why: 'pause' | 'stop') {
  halted = true;
  said.value = SAID[why];
  if (why === 'pause') emit('pause');
  else emit('stop');
}
function start() {
  said.value = '';
  emit('continue');
}
watch(
  () => props.running,
  async (running) => {
    if (running || !halted) return;
    halted = false;
    await nextTick();
    (again.value ?? root.value?.closest<HTMLElement>('[tabindex="-1"]'))?.focus();
  },
);
</script>

<template>
  <span ref="root" class="run">
    <template v-if="running">
      <button v-if="!stopOnly" class="btn" type="button" :aria-label="`Pause ${name}`" @click="halt('pause')">Pause</button>
      <button class="btn btn-quiet" type="button" :aria-label="`Stop ${name}`" @click="halt('stop')">Stop</button>
    </template>
    <template v-else-if="next !== undefined">
      <span v-if="stopped" class="tag">Stopped by you</span>
      <button ref="again" class="btn btn-primary" type="button" @click="start">{{ stopped ? 'Start again' : 'Continue' }}{{ next ? `: ${next}` : '' }}</button>
    </template>
    <!-- Only there once it has something to say, as the Studio's other status lines, so one screen holds few. -->
    <span v-if="said" class="sr" role="status">{{ said }}</span>
  </span>
</template>

<style scoped>
.run { display: contents; }
</style>

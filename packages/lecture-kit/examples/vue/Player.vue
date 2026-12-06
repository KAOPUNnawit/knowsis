<script setup lang="ts">
import { type LectureFormat, type LecturePlayer, videoJsPlayer } from '@knowsis/lecture-kit';
import videojs from 'video.js';
import 'video.js/dist/video-js.css';
import { onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from 'vue';

const props = defineProps<{ src: string; type: string; lecture: LectureFormat }>();
const playerEl = useTemplateRef('playerEl');
// Shallow, because neither the player nor the lecture should become a deep Vue proxy.
const player = shallowRef<LecturePlayer>();
let video: ReturnType<typeof videojs>;

onMounted(() => {
  video = videojs(playerEl.value!, { controls: true, fluid: true, sources: [{ src: props.src, type: props.type }] });
  player.value = videoJsPlayer(video);
});
onBeforeUnmount(() => video.dispose());
</script>

<template>
  <div><video ref="playerEl" class="video-js" playsinline></video></div>
  <h2>Chapters</h2>
  <knowsis-chapters :lecture="lecture" :player="player" />
  <h2>Summary</h2>
  <knowsis-summary :lecture="lecture" :player="player" />
  <h2>Quiz</h2>
  <knowsis-quiz :lecture="lecture" :player="player" />
  <h2>Transcript</h2>
  <knowsis-transcript :lecture="lecture" :player="player" />
</template>

<!-- Not scoped: the components draw their own elements, which a scoped style does not reach. -->
<style>
body { max-width: 720px; margin: 24px auto; padding: 0 16px; font: 16px/1.5 system-ui, sans-serif; }
ol, ul { padding: 0; list-style: none; }
li button { display: block; width: 100%; padding: 8px; border: 0; background: none; font: inherit; text-align: start; cursor: pointer; }
li button[aria-current] { background: #d9ece8; }
li button[data-answer=right] { background: #cfeacb; }
li button[data-answer=wrong] { background: #f6d5d0; }
</style>

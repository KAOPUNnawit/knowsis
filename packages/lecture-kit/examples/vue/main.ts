import { createApp } from 'vue';
import lecture from '../html/lecture.json';
import Player from './Player.vue';

// Put your lecture's video and its Lecture Format file here.
createApp(Player, { src: 'lecture.mp4', type: 'video/mp4', lecture }).mount('#app');

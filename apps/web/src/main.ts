import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router.ts';
import './gallery.ts';
import './styles/fonts.css';
import './styles/knowsis.css';

createApp(App).use(router).mount('#app');

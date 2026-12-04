import { createRouter, createWebHashHistory } from 'vue-router';
import LibraryView from './views/LibraryView.vue';
import PlaceholderView from './views/PlaceholderView.vue';

// Hash routes so the static build works on GitHub Pages without a server rewrite.
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'library', component: LibraryView },
    {
      path: '/lecture',
      component: PlaceholderView,
      props: { title: 'Lecture', screen: 'Lecture', note: 'Paste a lecture link or file; captions, chapters, quiz and flags.' },
    },
    {
      path: '/tutoring',
      component: PlaceholderView,
      props: { title: 'Peer Tutoring Studio', note: 'Tutoring-video fact-check and the deck builder arrive in Phase 2.' },
    },
    {
      path: '/handout',
      component: PlaceholderView,
      props: { title: 'Handout Pro Max', screen: 'Handout', note: 'Lecture PDF and past papers in; a checked GoodNotes handout out.' },
    },
    {
      path: '/playground',
      component: PlaceholderView,
      props: { title: 'Playground', note: 'An idea in plain English, published to GitHub Pages. Phase 2.' },
    },
    {
      path: '/review',
      component: PlaceholderView,
      props: { title: 'Review', screen: 'Review', note: 'Every Flag beside its cited slide, with the verifier’s Verdict.' },
    },
    {
      path: '/connections',
      component: PlaceholderView,
      props: { title: 'AI connections', screen: 'Connections', note: 'Presets, Roles and Connections; keys stay on this device.' },
    },
  ],
});

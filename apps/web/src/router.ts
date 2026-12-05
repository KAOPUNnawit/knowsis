import { createRouter, createWebHashHistory } from 'vue-router';
import LibraryView from './views/LibraryView.vue';
import PlaceholderView from './views/PlaceholderView.vue';

// Hash routes so the static build works on GitHub Pages without a server rewrite.
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'library', component: LibraryView },
    { path: '/lecture', name: 'lecture', component: () => import('./views/LectureView.vue') },
    { path: '/tutoring', name: 'tutoring', component: () => import('./views/DeckView.vue') },
    { path: '/tutoring/review', name: 'deck-review', component: () => import('./views/DeckReviewView.vue') },
    { path: '/handout', name: 'handout', component: () => import('./views/HandoutView.vue') },
    {
      path: '/playground',
      component: PlaceholderView,
      props: { title: 'Playground', note: 'An idea in plain English, published to GitHub Pages. Phase 2.' },
    },
    { path: '/review', name: 'review', component: () => import('./views/ReviewView.vue') },
    { path: '/connections', name: 'connections', component: () => import('./views/ConnectionsView.vue') },
  ],
});

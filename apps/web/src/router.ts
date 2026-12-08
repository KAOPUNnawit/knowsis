import { createRouter, createWebHashHistory } from 'vue-router';

// Hash routes so the static build works on GitHub Pages without a server rewrite.
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('./views/HomeView.vue') },
    { path: '/library', name: 'library', component: () => import('./views/LibraryView.vue') },
    { path: '/lecture', name: 'lecture', component: () => import('./views/LectureView.vue') },
    { path: '/tutoring', name: 'tutoring', component: () => import('./views/DeckView.vue') },
    { path: '/tutoring/review', name: 'deck-review', component: () => import('./views/DeckReviewView.vue') },
    { path: '/handout', name: 'handout', component: () => import('./views/HandoutView.vue') },
    { path: '/case', name: 'case', component: () => import('./views/CaseView.vue') },
    { path: '/case/review', name: 'case-review', component: () => import('./views/CaseReviewView.vue') },
    { path: '/spot', name: 'spot', component: () => import('./views/SpotView.vue') },
    { path: '/spot/review', name: 'spot-review', component: () => import('./views/SpotReviewView.vue') },
    { path: '/playground', name: 'playground', component: () => import('./views/PlaygroundView.vue') },
    { path: '/gallery', name: 'gallery', component: () => import('./views/GalleryView.vue') },
    { path: '/review', name: 'review', component: () => import('./views/ReviewView.vue') },
    { path: '/connections', name: 'connections', component: () => import('./views/ConnectionsView.vue') },
  ],
});

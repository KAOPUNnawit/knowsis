import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

// Vercel serves the Studio at its domain's root; GitHub Pages and the dev server serve it under /knowsis/.
export default defineConfig({
  base: process.env.VERCEL ? '/' : '/knowsis/',
  plugins: [vue()],
  // The Playwright specs in e2e/ are not unit tests.
  test: { include: ['src/**/*.test.ts'] },
});

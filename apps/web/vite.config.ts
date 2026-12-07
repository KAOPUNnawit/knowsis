import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

// Vercel serves the Studio at its domain's root; the dev server and the Playwright specs use /knowsis/.
export default defineConfig({
  base: process.env.VERCEL ? '/' : '/knowsis/',
  plugins: [vue()],
  // The Playwright specs in e2e/ are not unit tests.
  test: { include: ['src/**/*.test.ts'] },
});

import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

// Served from GitHub Pages at https://kaopunnawit.github.io/knowsis/
export default defineConfig({
  base: '/knowsis/',
  plugins: [vue()],
  // The Playwright specs in e2e/ are not unit tests.
  test: { include: ['src/**/*.test.ts'] },
});

import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

// Served from GitHub Pages at https://kaopunnawit.github.io/synapse/
export default defineConfig({
  base: '/synapse/',
  plugins: [vue()],
});

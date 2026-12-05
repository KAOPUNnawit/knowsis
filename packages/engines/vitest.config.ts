import { defineConfig } from 'vitest/config';

// The deck Engine's stylesheets are imported with ?raw; vitest empties every CSS import unless it is asked not to.
export default defineConfig({ test: { css: { include: [/\.css\?raw$/] } } });

import { defineConfig } from 'vite';
import { buildStamp } from './tools/kit/stamp.ts';

// `base` is relative so the built site works from any sub-path
// (GitHub Pages project sites, file://, a nested static host, ...).
export default defineConfig({
  base: './',
  // The commit and time shown on the menu, so it is obvious which build a
  // phone is actually running after a deploy.
  define: buildStamp(),
  build: {
    target: 'es2022',
  },
});

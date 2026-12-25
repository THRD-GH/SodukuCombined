import { defineConfig } from 'vite';
import { page } from './tools/kit/page.ts';
import { buildStamp } from './tools/kit/stamp.ts';

// `base` is relative so the built site works from any sub-path
// (GitHub Pages project sites, file://, a nested static host, ...).
export default defineConfig({
  base: './',
  // The commit and time shown on the menu, so it is obvious which build a
  // phone is actually running after a deploy.
  define: buildStamp(),
  // The title, line and picture a shared link shows, and the script that gives
  // the page the colours it had last before anything is drawn.
  plugins: [page({ slug: 'sudoku', prefix: 'sv', app: 'sudoku-variants' })],
  build: {
    target: 'es2022',
  },
});

/** Writes dist/sw.js after a build. How it works is in tools/kit/service-worker.ts. */
import { writeServiceWorker } from './kit/service-worker.ts';

writeServiceWorker({ prefix: 'sv' });

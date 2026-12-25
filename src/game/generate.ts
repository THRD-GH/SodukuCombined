import { makingWith } from '../kit/making.ts';
import { generatePuzzle } from '../core/generator.ts';
import { formatPuzzleId } from '../core/types.ts';
import type { Puzzle, PuzzleId } from '../core/types.ts';
import { cachePuzzle, cachedPuzzle } from './storage.ts';

/**
 * Making a puzzle is milliseconds at the easy levels and can run to half a
 * minute on the heavy variant stacks, so it happens in a worker. The line that
 * starts the worker has to stand here, because that is where Vite looks for it.
 */
export const { getPuzzle, prepare, callOff } = makingWith<PuzzleId, Puzzle>({
  start: () => new Worker(new URL('../worker/generate.worker.ts', import.meta.url), { type: 'module' }),
  name: formatPuzzleId,
  find: cachedPuzzle,
  keep: cachePuzzle,
  make: (id) => generatePuzzle(id.variants, id.level, id.number),
});

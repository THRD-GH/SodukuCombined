import { answerWith } from '../kit/making.ts';
import { generatePuzzle } from '../core/generator.ts';
import type { PuzzleId } from '../core/types.ts';

answerWith((id: PuzzleId) => generatePuzzle(id.variants, id.level, id.number));

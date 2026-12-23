/**
 * Game state checks: node tools/state-test.ts
 *
 * The rules that are easy to break from the outside and impossible to see in a
 * screenshot — what a restart leaves behind, what the hint has to say about a
 * board with a mistake on it, what a finish stores.
 */
import { generatePuzzle } from '../src/core/generator.ts';
import { Game } from '../src/game/state.ts';
import { loadHistory, markFinished } from '../src/game/storage.ts';
import { NO_VARIANTS } from '../src/core/types.ts';
import type { History } from '../src/game/storage.ts';

let failures = 0;
const ok = (what: string, pass: boolean): void => {
  if (!pass) failures++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}`);
};

const puzzle = generatePuzzle({ ...NO_VARIANTS }, 1, 1);
const id = { variants: { ...NO_VARIANTS }, level: 1 as const, number: 1 };
const firstEmpty = puzzle.givens.findIndex((d) => d === 0);

// ---------------------------------------------------------------- restart
const game = new Game(id, puzzle);
game.forceDigit(firstEmpty, puzzle.solution[firstEmpty], { tidyCandidates: false } as never);
game.elapsedMs = 90_000;
game.hints = 2;
game.checks = 3;
game.completed = true;
game.restart();

ok('restart empties the board', game.values.every((v, i) => v === puzzle.givens[i]));
ok('restart clears the clock, hints and checks', game.elapsedMs === 0 && game.hints === 0 && game.checks === 0);
ok('restart leaves the puzzle unfinished', !game.completed);
ok('restart cannot be undone', !game.canUndo() && !game.canRedo());
game.undo();
ok('undo after a restart brings nothing back', game.values.every((v, i) => v === puzzle.givens[i]));

// ------------------------------------------------------------------- hint
const wrongGame = new Game(id, puzzle);
const wrongDigit = (puzzle.solution[firstEmpty] % 9) + 1;
wrongGame.forceDigit(firstEmpty, wrongDigit, { tidyCandidates: false } as never);
ok('a wrong entry is counted', wrongGame.wrongCount() === 1);

// ---------------------------------------------------------------- history
let history: History = {};
history = markFinished(history, id, 0, 0, 0, 1000);
ok('a solve in no time stores no best time', history['S1-1'].bestMs === undefined);
ok('and the puzzle is still solved', history['S1-1'].finished);
history = markFinished(history, id, 42_000, 0, 0, 2000);
ok('the next solve sets the time', history['S1-1'].bestMs === 42_000);

ok('loadHistory reads an empty store', Object.keys(loadHistory()).length === 0);

console.log(failures === 0 ? '\nAll good.' : `\n${failures} failed.`);
process.exit(failures === 0 ? 0 : 1);

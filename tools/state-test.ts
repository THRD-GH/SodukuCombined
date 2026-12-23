/**
 * Game state checks: node tools/state-test.ts
 *
 * The rules that are easy to break from the outside and impossible to see in a
 * screenshot — what a restart leaves behind, what the hint has to say about a
 * board with a mistake on it, what a finish stores.
 */
import { generatePuzzle } from '../src/core/generator.ts';
import { Game } from '../src/game/state.ts';
import { importBackup, loadHistory, loadSettings, markFinished, saveSettings } from '../src/game/storage.ts';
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

// ------------------------------------------------------- the side of the board
/*
 * Two settings where there was one, so the checks are about who keeps their
 * keypad where. A store in memory stands in for the browser's.
 */
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  key: (i: number) => [...store.keys()][i] ?? null,
  clear: () => store.clear(),
  get length() {
    return store.size;
  },
};

const fresh = (): void => store.clear();
const side = (): string => loadSettings().landscapeSide;

fresh();
ok('a device with nothing on it starts on the right', side() === 'right');

fresh();
store.set('sv:v1:save:S1-7', JSON.stringify({ id, puzzle, values: [], pencils: [] }));
ok('a parked game and no settings keeps the left', side() === 'left');

fresh();
store.set('sv:v1:history', JSON.stringify({ 'S1-7': { finished: true, released: false } }));
ok('history and no settings keeps the left', side() === 'left');

fresh();
store.set('sv:v1:settings', JSON.stringify({ keypadSide: 'left' }));
ok('settings from the live version keep their side (left)', side() === 'left');

fresh();
store.set('sv:v1:settings', JSON.stringify({ keypadSide: 'right' }));
ok('settings from the live version keep their side (right)', side() === 'right');

fresh();
importBackup({ app: 'sudoku-variants', history: {}, saves: [], settings: { keypadSide: 'right' } });
ok(
  'an older backup stores nothing about the new side',
  JSON.parse(store.get('sv:v1:settings') ?? '{}').landscapeSide === undefined,
);
ok('and is read as the side it was played on', side() === 'right');

fresh();
ok('a new player starts on the right', side() === 'right');
store.set('sv:v1:save:S1-9', JSON.stringify({ id, puzzle, values: [], pencils: [] }));
ok('and parking a game does not move the keypad', side() === 'right');

fresh();
saveSettings({ ...loadSettings(), keypadSide: 'right', landscapeSide: 'left' });
ok('a side chosen by hand is kept', side() === 'left');

console.log(failures === 0 ? '\nAll good.' : `\n${failures} failed.`);
process.exit(failures === 0 ? 0 : 1);

/**
 * Game state checks: node tools/state-test.ts
 *
 * The rules that are easy to break from the outside and impossible to see in a
 * screenshot — what a restart leaves behind, what the hint has to say about a
 * board with a mistake on it, what a finish stores.
 */
import { generatePuzzle } from '../src/core/generator.ts';
import { Game } from '../src/game/state.ts';
import {
  importBackup,
  loadHistory,
  loadSaveFor,
  loadSettings,
  markFinished,
  saveClock,
  saveGame,
  saveSettings,
} from '../src/game/storage.ts';
import { NO_VARIANTS } from '../src/core/types.ts';
import type { History, SavedGame } from '../src/game/storage.ts';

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

// -------------------------------------------------- the clock of a left game
/*
 * Leaving a puzzle used to put it down with the time of its last save, so a
 * game studied for ten minutes and left came back at the time of its last
 * move. Only the clock may be written, and only over the same position.
 */
const grid = (): number[] => Array.from({ length: 81 }, () => 0);
const parked = (over: Partial<SavedGame> = {}): SavedGame => ({
  id,
  puzzle,
  values: grid(),
  pencils: grid(),
  elapsedMs: 3_000,
  hints: 0,
  checks: 0,
  ...over,
});

fresh();
saveGame(parked());
saveClock({ id, values: grid(), pencils: grid(), elapsedMs: 12_000 });
ok('leaving brings the stored clock up to where it stands', loadSaveFor(id)?.elapsedMs === 12_000);

fresh();
saveGame(parked({ elapsedMs: 12_000, hints: 2, checks: 1, past: [grid()] }));
saveClock({ id, values: grid(), pencils: grid(), elapsedMs: 30_000 });
const kept = loadSaveFor(id);
ok(
  'and nothing else about the game',
  kept?.hints === 2 && kept.checks === 1 && kept.past?.length === 1,
);

fresh();
saveGame(parked({ elapsedMs: 60_000 }));
saveClock({ id, values: grid(), pencils: grid(), elapsedMs: 9_000 });
ok('an older clock is not written over a newer one', loadSaveFor(id)?.elapsedMs === 60_000);

fresh();
saveClock({ id, values: grid(), pencils: grid(), elapsedMs: 9_000 });
ok('a puzzle with nothing stored stays that way', loadSaveFor(id) === null);

fresh();
const mine = grid();
mine[0] = 5;
saveGame(parked({ values: mine, elapsedMs: 3_000 }));
saveClock({ id, values: grid(), pencils: grid(), elapsedMs: 40_000 });
ok(
  'a tab with older entries changes nothing',
  loadSaveFor(id)?.elapsedMs === 3_000 && loadSaveFor(id)?.values[0] === 5,
);

fresh();
const marks = grid();
marks[3] = 1 << 4;
saveGame(parked({ pencils: marks }));
saveClock({ id, values: grid(), pencils: grid(), elapsedMs: 40_000 });
ok('and nor does one with older marks', loadSaveFor(id)?.elapsedMs === 3_000);

fresh();
saveGame(parked());
const before = loadSaveFor(id)?.savedAt ?? 0;
saveClock({ id, values: grid(), pencils: grid(), elapsedMs: 12_000 });
ok(
  'a game only looked at moves to the top of the unfinished list',
  (loadSaveFor(id)?.savedAt ?? 0) >= before,
);

console.log(failures === 0 ? '\nAll good.' : `\n${failures} failed.`);
process.exit(failures === 0 ? 0 : 1);

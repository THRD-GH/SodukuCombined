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
  clearSaveFor,
  discardGame,
  discardWords,
  importBackup,
  loadHistory,
  loadSaveFor,
  loadSettings,
  markFinished,
  markStarted,
  loadDays,
  rememberDay,
  releasePuzzle,
  replaceDays,
  reviseHistory,
  saveClock,
  saveGame,
  saveHistory,
  saveKeyFor,
  saveSettings,
  storedMark,
  streak,
  totalStats,
  unplayedNumbers,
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

/*
 * What a hint says has to be on the board the player is looking at. The walk
 * over whole puzzles is tools/hint-test.ts; this is the one case that broke,
 * kept here because it is the first puzzle anybody plays.
 */
const first = new Game(id, puzzle).hint();
ok('the first puzzle gives a hint', first !== null && first.kind === 'step');
if (first !== null && first.kind === 'step') {
  const { cell, digit, steps } = first.hint;
  const step = first.hint.first;
  const can = (c: number, d: number): boolean =>
    puzzle.givens[c] === 0 && game.geometry.peers[c].every((p) => puzzle.givens[p] !== d);
  const homes = step.units.flatMap((u) => game.geometry.units[u]).filter((c) => can(c, digit));
  const left = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => can(cell, d));
  ok('it names the digit of the solution', digit === puzzle.solution[cell]);
  ok('it rests on the board alone', steps === 1);
  ok('the reason is about the cell it answers', step.cells[0] === cell && step.digits[0] === digit);
  ok(
    'and the board shows what it says',
    step.technique === 'naked single' ? left.length === 1 : homes.length === 1 && homes[0] === cell,
  );
}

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
/** Set while a check is about a browser whose storage has no room left. */
let full = false;
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (full) throw new Error('QuotaExceededError');
    store.set(k, String(v));
  },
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

// ------------------------------------------------ the same game open twice
//
// Two copies of the game, each holding a list in memory that was read when it
// started. Whatever one of them records, the other must not wipe.

fresh();
const second = { ...id, number: 2 };
// The older copy read the list when only the first puzzle was in it.
saveHistory(markStarted({}, id));
const stale: History = loadHistory();
// The newer copy finishes another puzzle, with its time.
reviseHistory((history) => markFinished(history, second, 42_000, 0, 0, 5_000));
// And now the older copy starts something of its own.
const after = reviseHistory((history) => markStarted(history, { ...id, number: 3 }));
ok(
  'a puzzle solved in one copy survives the other starting another',
  after['S1-2']?.finished === true && after['S1-2']?.bestMs === 42_000,
);
ok('and the older copy still has its own', after['S1-1'] !== undefined && after['S1-3'] !== undefined);
ok('the list in storage is the one that was handed back', JSON.stringify(loadHistory()) === JSON.stringify(after));
ok('the stale list in memory was never written', stale['S1-2'] === undefined);

fresh();
saveHistory(markStarted({}, id));
reviseHistory((history) => markFinished(history, id, 7_000, 1, 1, 5_000));
const released = reviseHistory((history) => releasePuzzle(history, id));
ok(
  'putting a puzzle back keeps what the other copy recorded about it',
  released['S1-1']?.released === true && released['S1-1']?.bestMs === 7_000,
);

fresh();
ok('a game is stamped with the time it was written', saveGame(parked(), 1_000).at === 1_000);
ok('and that is the stamp it carries', loadSaveFor(id)?.savedAt === 1_000);
ok('and the key it is written under is the one a window listens for', saveKeyFor(id) === 'sv:v1:save:S1-1');

fresh();
saveGame(parked({ elapsedMs: 3_000 }), 1_000);
ok(
  'a copy that only sat there is told the stamp its time was written under',
  saveClock({ id, values: grid(), pencils: grid(), elapsedMs: 12_000 }, 2_000) === 2_000,
);
ok('and the stamp moves with it', loadSaveFor(id)?.savedAt === 2_000);
ok(
  'and nothing where it did not write',
  saveClock({ id, values: grid(), pencils: grid(), elapsedMs: 4_000 }, 3_000) === null,
);
ok('leaving the stamp where it was', loadSaveFor(id)?.savedAt === 2_000);

fresh();
const theirs = grid();
theirs[0] = 5;
saveGame(parked({ values: theirs }), 1_000);
ok(
  'a copy with an older position writes nothing at all',
  saveClock({ id, values: grid(), pencils: grid(), elapsedMs: 99_000 }, 2_000) === null,
);
ok('so its stamp still points at a game it has not read', loadSaveFor(id)?.savedAt === 1_000);


// ------------------------------------------- a stamp counts only if it was written

fresh();
saveGame(parked({ elapsedMs: 3_000 }), 1_000);
full = true;
ok('a game that could not be written has no stamp', saveGame(parked({ elapsedMs: 5_000 }), 2_000).at === null);
ok(
  'and nor has a clock that could not be written',
  saveClock({ id, values: grid(), pencils: grid(), elapsedMs: 9_000 }, 3_000) === null,
);
full = false;
ok('what is stored is still the copy from before', loadSaveFor(id)?.savedAt === 1_000);

// --------------------------------------- what the main page was drawn from

fresh();
const empty = storedMark();
saveGame(parked(), 1_000);
const one = storedMark();
ok('a parked game changes what the main page was drawn from', one !== empty);
ok('and reading it again says the same', storedMark() === one);
saveGame(parked({ elapsedMs: 9_000 }), 2_000);
ok('so does playing on in it', storedMark() !== one);
const played = storedMark();
reviseHistory((history) => markFinished(history, second, 1_000, 0, 0, 5_000));
ok('and so does a puzzle solved elsewhere', storedMark() !== played);


// --------------------------------------------- throwing a game away, and the pool
/*
 * Four rules about what is stored that the four games have settled on
 * together. None of them can be seen in a screenshot, and every one of them
 * was broken here.
 */
{
  const solved = { variants: { ...NO_VARIANTS }, level: 1 as const, number: 7 };
  let kept: History = markFinished({}, solved, 42_000, 2, 1, 5000);
  saveHistory(kept);
  saveGame(parked({ id: solved }), 6000);
  kept = reviseHistory((h) => discardGame(h, solved));

  ok('throwing a game away keeps the best time', kept['S1-7'].bestMs === 42_000);
  ok('and leaves the puzzle solved', kept['S1-7'].finished);
  ok('and takes the stored game', loadSaveFor(solved) === null);
  ok(
    'and does not put the puzzle back in the pool',
    kept['S1-7'].released !== true && !unplayedNumbers(kept, solved.variants, 1, 9).includes(7),
  );
  ok('and the question says so', /Your best time stays/.test(discardWords(kept, solved)));

  /* A puzzle never solved has nothing to keep, so it is unplayed again. */
  const never = { variants: { ...NO_VARIANTS }, level: 1 as const, number: 9 };
  let gone: History = markStarted({}, never);
  saveHistory(gone);
  saveGame(parked({ id: never }), 6000);
  ok('the question for a puzzle never solved says the pool', /back in the pool as unplayed/.test(discardWords(gone, never)));
  gone = reviseHistory((h) => discardGame(h, never));
  ok('and throwing that game away leaves no record', gone['S1-9'] === undefined);
  ok('so it is dealt again', unplayedNumbers(gone, never.variants, 1, 9).includes(9));

  const fresh = { variants: { ...NO_VARIANTS }, level: 1 as const, number: 8 };
  saveGame(parked({ id: fresh }), 7000);
  ok(
    'a puzzle with a game stored is not dealt as a new one',
    !unplayedNumbers(loadHistory(), fresh.variants, 1, 9).includes(8),
  );
  const back = reviseHistory((h) => releasePuzzle(markStarted(h, fresh), fresh));
  ok(
    'not even once it has been put back in the pool',
    back['S1-8'].released && !unplayedNumbers(back, fresh.variants, 1, 9).includes(8),
  );
  clearSaveFor(fresh);
  ok(
    'and it is dealt again once that game has gone',
    unplayedNumbers(loadHistory(), fresh.variants, 1, 9).includes(8),
  );
}

// --------------------------------------------------- the totals of hints and checks
{
  const twice = { variants: { ...NO_VARIANTS }, level: 2 as const, number: 3 };
  let h: History = markFinished({}, twice, 90_000, 4, 2, 1000);
  h = markFinished(h, twice, 60_000, 0, 0, 2000);
  ok('a faster round with no help keeps the earlier help in the totals', totalStats(h, 2000).hints === 4);
  h = markFinished(h, twice, 120_000, 3, 1, 3000);
  ok('and a slower round with help adds to them', totalStats(h, 3000).hints === 7 && totalStats(h, 3000).checks === 3);
  ok('while the row still shows the best round', h['S2-3'].hints === 0 && h['S2-3'].bestMs === 60_000);
}

// ------------------------------------------------------------------ the streak
/*
 * The streak used to be counted from the history, which keeps one date for
 * each puzzle: the day of its best time. Three days running on the same puzzle,
 * never faster, counted as none at all.
 */
{
  const day = 86_400_000;
  const now = Date.parse('2026-12-25T20:00:00Z');
  replaceDays([]);
  saveHistory({});
  rememberDay(now - 2 * day);
  rememberDay(now - day);
  rememberDay(now);
  ok('three days running are a streak of three', streak(now) === 3);
  ok('and the same day twice is still one day', loadDays().length === 3);
  replaceDays([]);
  rememberDay(now - 3 * day);
  rememberDay(now - day);
  ok('a day missed breaks it', streak(now) === 1);
  replaceDays([]);
  rememberDay(now - day);
  ok('and an evening habit is not broken all morning', streak(now) === 1);
}

// ------------------------------------------------------- what a backup brings
/*
 * One game that cannot be opened must not keep the others out, and must not
 * come in either: a save without its puzzle looked whole, came back from
 * Import, and then opened nothing at all.
 */
{
  const ok81 = (n: number): SavedGame => parked({ id: { ...id, number: n } });
  const brought = importBackup({
    app: 'sudoku-variants',
    version: 1,
    history: { 'S1-21': { finished: true, released: false, bestMs: 1000 } },
    saves: [
      ok81(21),
      { ...ok81(22), puzzle: null },
      { ...ok81(23), pencils: [1, 2, 3] },
      { ...ok81(24), puzzle: { ...puzzle, solution: [] } },
      ok81(25),
    ],
  });
  ok('the two whole games come in', brought.saves === 2);
  ok('and the three that cannot be opened are counted', brought.dropped === 3);
  ok('the puzzle of one of them is nowhere', loadSaveFor({ ...id, number: 22 }) === null);
  ok('and the one with no solution either', loadSaveFor({ ...id, number: 24 }) === null);
  ok('while a whole one is there', loadSaveFor({ ...id, number: 25 }) !== null);
}

console.log(failures === 0 ? '\nAll good.' : `\n${failures} failed.`);
process.exit(failures === 0 ? 0 : 1);

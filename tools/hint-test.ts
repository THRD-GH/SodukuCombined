/**
 * Hint checks: node tools/hint-test.ts
 *
 * Puzzles played with nothing but hints, one mix and level at a time, and
 * every reason read back against the board of that moment. A hint that says
 * "only one digit is left in it" about a cell showing two is the fault this
 * is here to catch, and it is invisible in a screenshot.
 *
 * Takes a minute or so: the puzzles are generated, not stored.
 */
import { buildGeometry } from '../src/core/geometry.ts';
import { generatePuzzle } from '../src/core/generator.ts';
import { Game } from '../src/game/state.ts';
import { parseVariantCode } from '../src/core/types.ts';
import { hintText } from '../src/ui/hint-text.ts';
import type { HintStep } from '../src/core/hint.ts';
import type { Level } from '../src/core/types.ts';

let failures = 0;
const ok = (what: string, pass: boolean): void => {
  if (!pass) failures++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}`);
};
const cellName = (c: number): string => `R${Math.floor(c / 9) + 1}C${(c % 9) + 1}`;

/** Whether a reason can be seen on this board, with nothing worked out before it. */
function trueOn(board: number[], units: number[][], peers: number[][], step: HintStep): boolean {
  const { technique, units: inside, clears, cells, digits } = step;
  const can = (c: number, d: number): boolean => board[c] === 0 && peers[c].every((p) => board[p] !== d);
  const places = (unit: number, d: number): number[] => units[unit].filter((c) => can(c, d));
  const within = (some: number[], all: number[]): boolean => some.every((c) => all.includes(c));
  const only = (c: number): number[] => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => can(c, d));
  switch (technique) {
    case 'hidden single':
      return places(inside[0], digits[0]).join() === cells.join();
    case 'naked single':
      return only(cells[0]).join() === digits.join();
    case 'locked candidates':
      return places(inside[0], digits[0]).length > 0 && within(places(inside[0], digits[0]), units[clears[0]]);
    case 'naked subset':
    case 'naked quad':
      return cells.length === digits.length && cells.every((c) => within(only(c), digits));
    case 'hidden subset':
    case 'hidden quad':
      return cells.length === digits.length && digits.every((d) => within(places(inside[0], d), cells));
    case 'x-wing':
    case 'swordfish':
    case 'jellyfish':
      return inside.every((unit) => within(places(unit, digits[0]), clears.flatMap((u) => units[u])));
  }
}

/** Every mix the belts are worth walking on, with the level to walk it at. */
const WALKS: [code: string, level: Level, number: number][] = [
  ['S', 1, 1],
  ['S', 2, 1],
  ['S', 3, 1],
  ['S', 4, 1],
  ['S', 5, 1],
  ['S', 6, 1],
  ['X', 3, 2],
  ['J', 3, 2],
  ['H', 3, 2],
  ['C', 3, 2],
  ['P', 3, 2],
  ['X', 6, 1],
  ['J', 6, 1],
  ['XJHC', 2, 1],
  ['XPJHC', 2, 1],
];

const seen = new Set<string>();
let hints = 0;
let beyond = 0;
let wrongDigit = 0;
let notOnTheBoard = 0;
let stuck = 0;
let worst = '';

for (const [code, level, number] of WALKS) {
  const variants = parseVariantCode(code);
  const puzzle = generatePuzzle(variants, level, number);
  const geom = buildGeometry(puzzle.variants, puzzle.boxes, puzzle.colours);
  const game = new Game({ variants, level, number }, puzzle);
  let turn = 0;
  for (; turn < 90 && !game.isSolved(); turn++) {
    const board = [...game.values];
    const offer = game.hint();
    const at = `${code}${level}-${number} hint ${turn + 1}`;
    if (offer === null) {
      stuck++;
      worst = `${at}: no hint on an unfinished board`;
      break;
    }
    hints++;
    const answer = offer.kind === 'step' ? offer.hint : offer;
    if (puzzle.solution[answer.cell] !== answer.digit || board[answer.cell] !== 0) {
      wrongDigit++;
      worst = `${at}: ${cellName(answer.cell)} is not ${answer.digit}`;
    }
    if (offer.kind === 'beyond') {
      beyond++;
      seen.add('beyond a reason');
    } else {
      const { first, steps } = offer.hint;
      seen.add(first.technique);
      if (!trueOn(board, geom.units, geom.peers, first)) {
        notOnTheBoard++;
        worst = `${at}: ${hintText(offer, geom.names).why}`;
      }
      // One step and the reason is the whole answer, so it must name it.
      if (steps === 1 && (first.cells[0] !== answer.cell || first.digits[0] !== answer.digit)) {
        notOnTheBoard++;
        worst = `${at}: one step, but the reason is about ${cellName(first.cells[0])}`;
      }
    }
    game.forceDigit(answer.cell, answer.digit, { tidyCandidates: false } as never);
  }
  if (!game.isSolved() && stuck === 0) {
    stuck++;
    worst = `${code}${level}-${number}: ${turn} hints and still unfinished`;
  }
}

console.log(`${WALKS.length} puzzles, ${hints} hints, ${beyond} of them beyond a reason`);
ok('every hint names the digit of the solution', wrongDigit === 0);
ok('every reason can be seen on the board of that moment', notOnTheBoard === 0);
ok('hints alone finish every puzzle', stuck === 0);
ok('and the easy techniques all turn up', ['naked single', 'hidden single', 'locked candidates'].every((t) => seen.has(t)));
if (worst !== '') console.log(`   worst: ${worst}`);
console.log(`   techniques: ${[...seen].sort().join(', ')}`);

console.log(failures === 0 ? '\nAll good.' : `\n${failures} failed.`);
process.exit(failures === 0 ? 0 : 1);

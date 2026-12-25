/**
 * Per-puzzle geometry. The classic game's rows, columns and boxes are fixed,
 * but every variant here changes exactly that: jigsaw reshapes the boxes, X
 * adds the two diagonals, hyper adds four windows, colour adds nine colour
 * groups. So the units are data built once per puzzle, and everything —
 * solver, generator, board highlighting, clash checks — works off them.
 */

import { CELLS, classicBoxes, colOf, rowOf } from './grid.ts';
import type { Variants } from './types.ts';

export interface Geometry {
  variants: Variants;
  /** Region id 0..8 per cell — classic or jigsaw boxes. */
  boxes: number[];
  /** Colour id 0..8 per cell, when the colour variant is on. */
  colours: number[] | null;
  /** Every all-different unit: 9 rows, 9 cols, 9 boxes, then the extras. */
  units: number[][];
  /** Units each cell belongs to, as indices into `units`. */
  unitsOf: number[][];
  /** Cells sharing at least one unit with cell i. */
  peers: number[][];
  /**
   * Ordered unit pairs that overlap in 2+ cells, for locked candidates: a
   * digit confined to the overlap of `a` cannot appear in the rest of `b`.
   */
  overlaps: { a: number; b: number; shared: number[] }[];
  /** What to call each unit in a hint: "row 4", "the main diagonal". */
  names: string[];
  /** Units in the order they read most easily, regions before lines. */
  readOrder: number[];
  /** The rows and the columns, the two sets a fish is read across. */
  lines: [number[], number[]];
}

/** The four hyper windows: 3x3 boxes at rows/cols 2-4 and 6-8 (1-based). */
export function windowCells(): number[][] {
  const windows: number[][] = [];
  for (const r0 of [1, 5]) {
    for (const c0 of [1, 5]) {
      const cells: number[] = [];
      for (let r = r0; r < r0 + 3; r++) for (let c = c0; c < c0 + 3; c++) cells.push(r * 9 + c);
      windows.push(cells);
    }
  }
  return windows;
}

/** Main diagonal (R1C1..R9C9), then the anti-diagonal (R1C9..R9C1). */
export function diagonalCells(): number[][] {
  const main: number[] = [];
  const anti: number[] = [];
  for (let i = 0; i < 9; i++) {
    main.push(i * 9 + i);
    anti.push(i * 9 + (8 - i));
  }
  return [main, anti];
}

/**
 * The percent sign, drawn in units: the anti-diagonal is its slash and two
 * windows are its circles — the top-left and bottom-right of the hyper set.
 */
export function percentUnits(): { slash: number[]; windows: number[][] } {
  const windows = windowCells();
  return { slash: diagonalCells()[1], windows: [windows[0], windows[3]] };
}

/** The four hyper windows, in the order windowCells() builds them. */
const WINDOW_NAMES = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

const groupsFromMap = (map: number[]): number[][] => {
  const groups: number[][] = Array.from({ length: 9 }, () => []);
  for (let i = 0; i < CELLS; i++) groups[map[i]].push(i);
  return groups;
};

export function buildGeometry(
  variants: Variants,
  boxes: number[] = classicBoxes(),
  colours: number[] | null = null,
): Geometry {
  const units: number[][] = [];
  /*
   * Names are built alongside the units, in step with them, so that a hint
   * naming "the top-left window" cannot drift from the group it marks.
   */
  const names: string[] = [];
  const add = (cells: number[], name: string): void => {
    units.push(cells);
    names.push(name);
  };
  const addAll = (groups: number[][], naming: (n: number) => string): void => {
    groups.forEach((cells, n) => {
      add(cells, naming(n));
    });
  };

  for (let r = 0; r < 9; r++) add(Array.from({ length: 9 }, (_, c) => r * 9 + c), `row ${r + 1}`);
  for (let c = 0; c < 9; c++) add(Array.from({ length: 9 }, (_, r) => r * 9 + c), `column ${c + 1}`);
  addAll(groupsFromMap(boxes), (n) => `${variants.jigsaw ? 'region' : 'box'} ${n + 1}`);
  if (variants.x) addAll(diagonalCells(), (n) => (n === 0 ? 'the main diagonal' : 'the anti-diagonal'));
  if (variants.hyper) addAll(windowCells(), (n) => `the ${WINDOW_NAMES[n]} window`);
  /*
   * Percent shares its pieces with X (the anti-diagonal) and hyper (two of
   * the four windows), so with those also on it only adds what is not
   * already there — a duplicated unit would double every overlap pair for
   * no new constraint.
   */
  if (variants.percent) {
    const { slash, windows } = percentUnits();
    if (!variants.x) add(slash, 'the anti-diagonal');
    if (!variants.hyper) {
      add(windows[0], 'the top-left window');
      add(windows[1], 'the bottom-right window');
    }
  }
  if (variants.colour && colours) addAll(groupsFromMap(colours), (n) => `colour group ${n + 1}`);

  const unitsOf: number[][] = Array.from({ length: CELLS }, () => []);
  units.forEach((unit, u) => unit.forEach((cell) => unitsOf[cell].push(u)));

  const peers: number[][] = [];
  for (let i = 0; i < CELLS; i++) {
    const seen = new Set<number>();
    for (const u of unitsOf[i]) for (const j of units[u]) if (j !== i) seen.add(j);
    peers.push([...seen]);
  }

  /*
   * Overlap pairs power the generalised locked-candidates rule. Classic
   * pointing/claiming is the box/line case; with variants on, the same
   * reasoning runs between a diagonal and a box, a window and a row, a colour
   * group and anything it meets twice. Membership bitmasks would be faster to
   * build, but this runs once per puzzle over at most 38 units.
   */
  const overlaps: Geometry['overlaps'] = [];
  for (let a = 0; a < units.length; a++) {
    const inA = new Set(units[a]);
    for (let b = 0; b < units.length; b++) {
      if (a === b) continue;
      const shared = units[b].filter((c) => inA.has(c));
      if (shared.length >= 2 && shared.length < units[b].length) {
        overlaps.push({ a, b, shared });
      }
    }
  }

  /*
   * A digit missing from a region is the easiest thing to see on a board, a
   * line next, and the variant groups last, so that is the order a hint looks
   * for one in when several would do.
   */
  const readOrder = [
    ...Array.from({ length: 9 }, (_, n) => 18 + n),
    ...Array.from({ length: 18 }, (_, n) => n),
    ...Array.from({ length: units.length - 27 }, (_, n) => 27 + n),
  ];
  const lines: [number[], number[]] = [
    Array.from({ length: 9 }, (_, n) => n),
    Array.from({ length: 9 }, (_, n) => 9 + n),
  ];

  return {
    variants,
    boxes,
    colours: variants.colour ? colours : null,
    units,
    unitsOf,
    peers,
    overlaps,
    names,
    readOrder,
    lines,
  };
}

/** True when `map` is a valid 9-region map: ids 0..8, nine cells each. */
export function validRegionMap(map: number[] | null | undefined): map is number[] {
  if (!map || map.length !== CELLS) return false;
  const counts = new Array<number>(9).fill(0);
  for (const id of map) {
    if (!Number.isInteger(id) || id < 0 || id > 8) return false;
    counts[id]++;
  }
  return counts.every((n) => n === 9);
}

/** Row/col cell name, for labels: "R4C2". */
export const cellName = (index: number): string => `R${rowOf(index) + 1}C${colOf(index) + 1}`;

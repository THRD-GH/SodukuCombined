/**
 * What a hint says: one cell the board settles, and why.
 *
 * Every step here is a single deduction that can be followed on the board as it
 * stands, or after the steps it rests on, and each one knows which those are. So
 * a hint can take the shortest way to a cell and then explain a step that is
 * there to be seen now, rather than one resting on work nobody has done.
 *
 * Reading the answer out of a solver cannot do that: a solver reports the cells
 * a technique changed, so a cell already down to one candidate changes nothing
 * and is passed over for one further on, whose answer needs placements the
 * player has not made.
 *
 * Nothing here knows this game's rules. The groups, who sees whom, where they
 * overlap and what to call them are all passed in, so another game can use the
 * same file.
 */

export type HintTechnique =
  | 'hidden single'
  | 'naked single'
  | 'locked candidates'
  | 'naked subset'
  | 'hidden subset'
  | 'naked quad'
  | 'hidden quad'
  | 'x-wing'
  | 'swordfish'
  | 'jellyfish';

export interface HintStep {
  technique: HintTechnique;
  /** The groups it is read in. Two or more for a fish, none for a naked single. */
  units: number[];
  /** The groups its digits are cleared from. None where it answers a cell. */
  clears: number[];
  cells: number[];
  digits: number[];
}

export interface Hint {
  /** The cell that is settled, and its digit. */
  cell: number;
  digit: number;
  /** How many deductions lead to it, the last one included. */
  steps: number;
  /** The first of them, which rests on the board alone. With one step it is the whole reason. */
  first: HintStep;
}

/** Everything about the board's shape that a hint needs, and nothing of its rules. */
export interface HintGeometry {
  /** Every group that holds 1 to 9 once: rows, columns, regions and whatever else is in play. */
  units: number[][];
  /** The cells each cell shares a group with. */
  peers: number[][];
  /** Ordered pairs of groups sharing two or more cells, for locked candidates. */
  overlaps: { a: number; b: number; shared: number[] }[];
  /** The two sets of lines a fish is read across: rows against columns. */
  lines: [number[], number[]];
  /** The groups in the order they are easiest to read, where several would do. */
  order: number[];
}

/** A step with the numbers of every step it rests on, its own included. */
interface Known extends HintStep {
  rests: Set<number>;
}

/** A digit in a cell. */
type Mark = [cell: number, digit: number];

const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const ALL = 0b111111111;
const bit = (digit: number): number => 1 << (digit - 1);
const popcount = (mask: number): number => {
  let n = 0;
  while (mask) {
    mask &= mask - 1;
    n++;
  }
  return n;
};
const digitsOf = (mask: number): number[] => DIGITS.filter((d) => (mask & bit(d)) !== 0);

/** Easiest first, for picking between steps that would both do. */
const RANK: HintTechnique[] = [
  'hidden single',
  'naked single',
  'locked candidates',
  'naked subset',
  'hidden subset',
  'naked quad',
  'hidden quad',
  'x-wing',
  'swordfish',
  'jellyfish',
];

/** Every group of `size` out of `from`, in order. */
function* groupsOf<T>(from: T[], size: number): Generator<T[]> {
  const pick = function* (start: number, chosen: T[]): Generator<T[]> {
    if (chosen.length === size) {
      yield chosen;
      return;
    }
    for (let i = start; i < from.length; i++) yield* pick(i + 1, [...chosen, from[i]]);
  };
  yield* pick(0, []);
}

/** Those digits in the cells of `cells` that are not among `inside`. */
const outside = (cells: number[], inside: number[], digits: number[]): Mark[] =>
  cells.filter((c) => !inside.includes(c)).flatMap((c) => digits.map((d): Mark => [c, d]));

/**
 * The cell the board settles with the least work, and the first step on the way
 * to it. `board` holds the digit of each cell, 0 where it is empty. Null when
 * nothing here settles a cell: the position needs more than these techniques.
 */
export function findHint(board: number[], geom: HintGeometry): Hint | null {
  const { units, peers, overlaps, lines, order } = geom;
  const cells = board.length;

  /** What each cell can still take, from the entries alone to begin with. */
  const cand = new Uint16Array(cells);
  for (let i = 0; i < cells; i++) {
    if (board[i] !== 0) continue;
    let mask = ALL;
    for (const p of peers[i]) if (board[p] !== 0) mask &= ~bit(board[p]);
    cand[i] = mask;
  }

  /** The board with everything worked out so far. */
  const known = [...board];
  const steps: Known[] = [];
  const goals: { cell: number; digit: number; by: Known }[] = [];
  /** The step that ruled a digit out of a cell. None where the entries do. */
  const ruledBy = new Map<number, Known>();
  const at = (cell: number, digit: number): number => cell * 9 + digit - 1;

  const can = (cell: number, digit: number): boolean =>
    known[cell] === 0 && (cand[cell] & bit(digit)) !== 0;
  const open = (unit: number): number[] => units[unit].filter((c) => known[c] === 0);
  const places = (unit: number, digit: number): number[] =>
    units[unit].filter((c) => can(c, digit));
  const placed = (unit: number, digit: number): boolean =>
    units[unit].some((c) => known[c] === digit);

  /** A step that holds because those digits are ruled out. */
  const resting = (step: HintStep, on: Mark[]): Known => {
    const rests = new Set<number>();
    for (const [cell, digit] of on) {
      for (const n of ruledBy.get(at(cell, digit))?.rests ?? []) rests.add(n);
    }
    return { ...step, rests };
  };

  const take = (step: Known, rulesOut: Mark[]): void => {
    step.rests.add(steps.length);
    steps.push(step);
    for (const [cell, digit] of rulesOut) {
      if (board[cell] !== 0 || !(cand[cell] & bit(digit))) continue;
      cand[cell] &= ~bit(digit);
      ruledBy.set(at(cell, digit), step);
    }
  };

  /** Every cell that is settled, each by its shortest reason, until no more come. */
  const singles = (): void => {
    for (;;) {
      const found = new Map<number, Known>();
      const offer = (step: Known): void => {
        const other = found.get(step.cells[0]);
        if (other === undefined || step.rests.size < other.rests.size) found.set(step.cells[0], step);
      };
      for (const unit of order) {
        for (const d of DIGITS) {
          if (placed(unit, d)) continue;
          const where = places(unit, d);
          if (where.length !== 1) continue;
          offer(
            resting(
              { technique: 'hidden single', units: [unit], clears: [], cells: where, digits: [d] },
              outside(units[unit], where, [d]),
            ),
          );
        }
      }
      for (let c = 0; c < cells; c++) {
        if (known[c] !== 0 || popcount(cand[c]) !== 1) continue;
        offer(
          resting(
            { technique: 'naked single', units: [], clears: [], cells: [c], digits: digitsOf(cand[c]) },
            digitsOf(ALL & ~cand[c]).map((d): Mark => [c, d]),
          ),
        );
      }
      if (found.size === 0) return;
      for (const [cell, step] of found) {
        const digit = step.digits[0];
        known[cell] = digit;
        goals.push({ cell, digit, by: step });
        take(step, [
          ...DIGITS.filter((d) => d !== digit).map((d): Mark => [cell, d]),
          ...peers[cell].map((p): Mark => [p, digit]),
        ]);
      }
    }
  };

  /** Take a pattern if it rules anything out that is not out already. */
  const pattern = (step: HintStep, on: Mark[], rulesOut: Mark[]): boolean => {
    const news = rulesOut.filter(([cell, digit]) => can(cell, digit));
    if (news.length === 0) return false;
    take(resting(step, on), news);
    return true;
  };

  /**
   * A digit that can only go where two groups overlap leaves the rest of the
   * other group. Classic pointing and claiming is the box and line case; with
   * variants on, the same reasoning runs between a diagonal and a region, a
   * window and a row, a colour group and whatever it meets twice.
   */
  const locked = (): boolean => {
    let any = false;
    for (const { a, b, shared } of overlaps) {
      for (const d of DIGITS) {
        if (placed(a, d)) continue;
        const where = places(a, d);
        if (where.length === 0 || !where.every((c) => shared.includes(c))) continue;
        const step: HintStep = {
          technique: 'locked candidates',
          units: [a],
          clears: [b],
          cells: where,
          digits: [d],
        };
        if (pattern(step, outside(units[a], where, [d]), outside(units[b], where, [d]))) any = true;
      }
    }
    return any;
  };

  /** Cells in one group sharing only as many candidates between them as there are cells. */
  const nakedSubset = (size: number): boolean => {
    let any = false;
    for (let unit = 0; unit < units.length; unit++) {
      const free = open(unit);
      if (free.length <= size) continue;
      for (const group of groupsOf(free, size)) {
        const mask = group.reduce((all, c) => all | cand[c], 0);
        if (popcount(mask) !== size) continue;
        const digits = digitsOf(mask);
        const step: HintStep = {
          technique: size === 4 ? 'naked quad' : 'naked subset',
          units: [unit],
          clears: [unit],
          cells: group,
          digits,
        };
        const on = group.flatMap((c) => digitsOf(ALL & ~mask).map((d): Mark => [c, d]));
        if (pattern(step, on, outside(units[unit], group, digits))) any = true;
      }
    }
    return any;
  };

  /** Digits in one group that can only go in as few cells as there are digits. */
  const hiddenSubset = (size: number): boolean => {
    let any = false;
    for (let unit = 0; unit < units.length; unit++) {
      const free = open(unit);
      if (free.length <= size) continue;
      const missing = DIGITS.filter((d) => !placed(unit, d) && places(unit, d).length > 0);
      for (const digits of groupsOf(missing, size)) {
        const group = free.filter((c) => digits.some((d) => can(c, d)));
        if (group.length !== size) continue;
        const others = DIGITS.filter((d) => !digits.includes(d));
        const step: HintStep = {
          technique: size === 4 ? 'hidden quad' : 'hidden subset',
          units: [unit],
          clears: [],
          cells: group,
          digits,
        };
        const rulesOut = group.flatMap((c) => others.map((d): Mark => [c, d]));
        if (pattern(step, outside(units[unit], group, digits), rulesOut)) any = true;
      }
    }
    return any;
  };

  /**
   * A digit held to the same few cross lines across as many lines: the fish.
   * Two lines is an X-wing, three a swordfish, four a jellyfish.
   */
  const fish = (size: number): boolean => {
    let any = false;
    const named: HintTechnique = size === 2 ? 'x-wing' : size === 3 ? 'swordfish' : 'jellyfish';
    for (const [bases, covers] of [lines, [lines[1], lines[0]]] as [number[], number[]][]) {
      const coverOf = new Map<number, number>();
      for (const unit of covers) for (const c of units[unit]) coverOf.set(c, unit);
      for (const d of DIGITS) {
        const usable = bases.filter((unit) => {
          if (placed(unit, d)) return false;
          const n = places(unit, d).length;
          return n >= 2 && n <= size;
        });
        if (usable.length < size) continue;
        for (const group of groupsOf(usable, size)) {
          const spots = group.flatMap((unit) => places(unit, d));
          const cover = new Set(spots.map((c) => coverOf.get(c) as number));
          if (cover.size !== size) continue;
          const step: HintStep = {
            technique: named,
            units: group,
            clears: [...cover],
            cells: spots,
            digits: [d],
          };
          const on = group.flatMap((unit) => outside(units[unit], spots, [d]));
          const rulesOut = [...cover].flatMap((unit) => outside(units[unit], spots, [d]));
          if (pattern(step, on, rulesOut)) any = true;
        }
      }
    }
    return any;
  };

  /** The settled cell with the shortest way to it, and the step that opens it. */
  const nearest = (): Hint | null => {
    const [goal] = [...goals].sort((a, b) => a.by.rests.size - b.by.rests.size);
    if (goal === undefined) return null;
    const [first] = [...goal.by.rests]
      .map((n) => steps[n])
      .filter((step) => step.rests.size === 1)
      .sort((a, b) => RANK.indexOf(a.technique) - RANK.indexOf(b.technique));
    return { cell: goal.cell, digit: goal.digit, steps: goal.by.rests.size, first };
  };

  // The harder techniques come in only where the easier ones settle nothing.
  const harder = [
    locked,
    () => nakedSubset(2),
    () => hiddenSubset(2),
    () => nakedSubset(3),
    () => hiddenSubset(3),
    () => nakedSubset(4),
    () => hiddenSubset(4),
    () => fish(2),
    () => fish(3),
    () => fish(4),
  ];
  for (;;) {
    singles();
    const found = nearest();
    if (found !== null) return found;
    if (!harder.some((run) => run())) return null;
  }
}

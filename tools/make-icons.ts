/**
 * Draws the app icons and writes them as PNGs.
 *
 *   node tools/make-icons.ts
 */
import { type Canvas, type Colour, FIGURES, writeAppIcons } from './kit/app-icons.ts';

/* The house palette: paper, ink rules, and two of the variant washes — the
   site's blue, and the coral that marks Sudoku Variants on dandoku.com. */
const PAPER: Colour = [255, 253, 250, 255];
const INK: Colour = [23, 39, 61, 255];
const RULE: Colour = [160, 166, 172, 255];
const BLUE: Colour = [57, 121, 168, 110];
const CORAL: Colour = [240, 105, 81, 120];

/**
 * The icon: a corner of a variants board. Paper stock, a hairline between
 * the cells and heavy ink at the frame, and the one thing that says variants
 * rather than plain sudoku — the X diagonal drawn corner to corner, its two
 * cells washed in two different rule colours, because the game is rules
 * mixed together. A given 5 sits in a clean cell off the diagonal.
 *
 * Two cells across rather than three, as in the sibling games: at 48px — the
 * size in a task bar, and the one that decides whether an icon works — a 3x3
 * put five things on screen and none of them could be read.
 */
function draw(canvas: Canvas, side: number, margin: number): void {
  const grid = side - margin * 2;
  const cell = grid / 2;
  const middle = margin + cell;
  const frame = side * 0.03;
  const hair = side * 0.012;

  // The diagonal's two cells, each in its own rule colour.
  canvas.rect(margin, margin, cell, cell, BLUE);
  canvas.rect(middle, middle, cell, cell, CORAL);

  canvas.rect(middle - hair / 2, margin, hair, grid, RULE);
  canvas.rect(margin, middle - hair / 2, grid, hair, RULE);

  // The X diagonal, stopped short of the frame so the corner stays crisp.
  const cut = frame * 1.4;
  canvas.line(margin + cut, margin + cut, margin + grid - cut, margin + grid - cut, side * 0.028, INK);

  // A given digit, off the diagonal.
  const h = cell * 0.56;
  const w = h * 0.62;
  canvas.strokes(FIGURES[5], middle + (cell - w) / 2, margin + (cell - h) / 2, w, h, side * 0.042, INK);

  canvas.frame(margin, margin, grid, frame, INK);
}

writeAppIcons({ background: PAPER, draw });

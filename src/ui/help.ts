import { el } from '../kit/dom.ts';
import { openOverlay } from '../kit/panels.ts';
import { openTutorial } from './tutorial.ts';
import { openTechniqueGuide } from './technique-guide.ts';
import { openVariantGuide } from './variant-guide.ts';

const SECTIONS: [string, string[]][] = [
  [
    'Rules',
    [
      'Normal sudoku rules: 1 to 9 once per row, column and region.',
      'The given digits are printed in; they cannot be changed.',
      'Variants add extra groups that must also hold 1 to 9 each, on top of the normal rules.',
    ],
  ],
  [
    'Variants',
    [
      'X: both main diagonals hold 1 to 9. They are drawn as lines across the board.',
      'Percent: the % shape. The anti-diagonal and two shaded windows each hold 1 to 9.',
      'Jigsaw: the nine 3×3 boxes are replaced by nine irregular regions, traced by the thick borders.',
      'Hyper: four extra shaded 3×3 boxes, at rows and columns 2 to 4 and 6 to 8, each hold 1 to 9.',
      'Colour: the cells are painted in nine colours, and each colour holds 1 to 9.',
      'Any mix of variants can be on at once; every rule in play applies together. The peer highlight always shows exactly what the selected cell can see.',
    ],
  ],
  [
    'Entering digits',
    [
      'Tap a cell to select it; tap it again to put it down.',
      'Two input styles live in Settings. Gestures, the default, works as described below. Classic adds a NOTES switch to the keypad: lit, taps write pencil marks; unlit, taps write answers. Holding a digit does the opposite of the switch.',
      'Tap the keypad to put a digit in that cell. Two or more digits in a cell are candidates (pencil marks).',
      'Tap a candidate again to take it out.',
      'Hold a keypad digit, or double-tap it, to force it in as the answer, clearing any candidates.',
      'Forcing an answer that way also strikes that digit from the pencil marks of everything the cell sees, diagonals, windows and colour groups included when they are in play. A plain tap never does. One undo takes back the answer and those candidates together. Turn it off with “Tidy candidates”.',
      'Hold CLEAR, or double-tap it, to empty a cell. Holding the cell itself empties it too.',
      'Tap a digit key with no cell selected to light up every placed copy of that digit, and tap it again to clear. The title bar names the variant rules in play.',
    ],
  ],
  [
    'Buttons',
    [
      'Check: marks the entries that disagree with the solution.',
      'Hint: explains the next logical step, and offers to make it.',
      'Compute Candidates: pencils in every candidate the rules still allow.',
      'Restart: clears the grid and starts the same puzzle again.',
      'New: leaves for a fresh puzzle at the same level and variants.',
      'Undo and redo are the two arrow buttons. Undo winds back move by move, as far as the starting grid. Redo goes forward again, until you make a new move, which abandons it.',
      'Pause: stops the clock.',
      'The white box is the clock. Tap it to hide or show the time; it keeps running.',
      'Settings offers a background behind every screen: dojo-themed patterns, or a photo of your own, which stays on your device, with a dim slider to keep it quiet.',
      'Finished board, on the main page: the puzzle you have just solved, to look at again. A press beside the box closes the box and leaves the board. It stands there until another puzzle is on the screen, and it is not kept when the game is closed.',
    ],
  ],
  [
    'Keyboard',
    [
      'Arrow keys move, 1 to 9 enter a digit, Shift+digit forces an answer.',
      'Backspace clears, Z or Ctrl+Z undoes, Y or Shift+Z redoes, H hints, C checks, M fills marks, Escape pauses.',
      'With Hint set to need a hold, the key for it is Shift+H.',
    ],
  ],
  [
    'Pausing',
    [
      'Press Pause on the bar, or Escape, or Pause in the menu behind the three lines.',
      'Hold the pause screen to continue, or press Escape.',
      'The game also pauses when you switch away from the tab.',
    ],
  ],
  [
    'Levels and puzzle numbers',
    [
      'Six ranks, White belt through to 1st Dan, the same ladder as every DanDoku game. Every variant mix has its own pool of numbered puzzles at each rank.',
      'Tap Play Random for a puzzle you have not played, or Play # to choose a number. Holding Play Random opens the same list.',
      'Puzzle S3-10 is plain sudoku, X3-10 has the diagonals on, XJ3-10 adds jigsaw, and so on. The same id always builds the same puzzle on every device.',
      'Each pool keeps separate history. Only unplayed puzzles are offered, and a puzzle with a game stored is never one of them. To put a puzzle back in, tap its pink row in Stats and answer the question, or hold the row to do it at once.',
    ],
  ],
  [
    'Stats',
    [
      'The totals and unfinished list cover everything; the per-level rows show the pool for the variant mix currently chosen on the menu.',
      'Each row shows your best time, the date you set it, and the hints and checks it took.',
      'Pink rows are used up; green rows have been put back into the pool. A row with a game stored opens that game instead, by a tap or by a hold.',
      '“Unfinished games” lists every puzzle you started and never solved, with the one you touched most recently at the top. Hold one to pick it up, exactly where you left it. Throwing a game away takes that game and nothing else: a puzzle you had solved before keeps its best time and its place out of the pool, and one you had never solved is unplayed again and back in its pool.',
    ],
  ],
];

/*
 * The three guides, at the top of Help rather than on the bar.
 *
 * All three are reading, which is what somebody who opens Help has come for,
 * and putting them here leaves the bar to the four things you reach for in
 * the middle of a game. They open over this panel, so closing one comes back
 * here rather than to the menu.
 */
const GUIDES: [string, () => void][] = [
  ['Walkthrough', openTutorial],
  ['Variant guide', openVariantGuide],
  ['Technique guide', openTechniqueGuide],
];

export function openHelp(): void {
  openOverlay((close) => {
    const panel = el('div', { class: 'panel' }, el('h2', {}, 'How to play'));
    const guides = el('div', { class: 'tabs help-guides' });
    for (const [label, open] of GUIDES) {
      const button = el('button', { class: 'btn', type: 'button' }, label);
      button.addEventListener('click', open);
      guides.append(button);
    }
    panel.append(guides);
    for (const [title, lines] of SECTIONS) {
      panel.append(el('h3', {}, title));
      const ul = el('ul', { style: 'margin: 0; padding-left: 18px' });
      for (const line of lines) ul.append(el('li', {}, line));
      panel.append(ul);
    }
    const done = el('button', { class: 'btn primary' }, 'Close');
    done.addEventListener('click', close);
    panel.append(el('div', { class: 'panel-footer' }, done));
    return panel;
  });
}

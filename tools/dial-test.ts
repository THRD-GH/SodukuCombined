/**
 * Difficulty dial checks: node tools/dial-test.ts
 *
 * Where on the dial a press counts, which is the one rule behind a tap that is
 * this game's own: everything else about a press belongs to the kit. `stopFor`
 * is kept apart from the drawing so it can be read here without a browser.
 *
 * A press used to be clamped into the sweep wherever it landed, so the middle
 * of the knob set Blue belt, and a few pixels either side of straight down —
 * where the dial has a gap and nothing is drawn — set White belt or Black belt.
 */
import { stopFor } from '../src/ui/dial.ts';

let failures = 0;
const ok = (what: string, pass: boolean): void => {
  if (!pass) failures++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}`);
};

/** A point `r` from the middle of the dial's 100 by 100 box, `deg` clockwise from 12 o'clock. */
const at = (r: number, deg: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [50 + r * Math.sin(a), 50 - r * Math.cos(a)];
};

// ----------------------------------------------------- presses that answer
ok('the first stop answers', stopFor(...at(32, -120)) === 1);
ok('and the last', stopFor(...at(32, 120)) === 6);
ok('and the one straight up is the nearer of the middle two', stopFor(...at(32, 0)) === 4);
ok('a press on a number answers too', stopFor(...at(44, -72)) === 2);
ok('a press between two stops goes to the nearer', stopFor(...at(32, -60)) === 2);
ok('half a stop past the end still means the end', stopFor(...at(32, -140)) === 1);

// ------------------------------------------------- presses that are not its
ok('the middle of the knob is no angle at all', stopFor(50, 50) === null);
ok('nor is a press just off it', stopFor(...at(6, 90)) === null);
ok('straight down is the gap, not the first stop', stopFor(...at(24, 180)) === null);
ok('a hair left of straight down neither', stopFor(...at(24, -175)) === null);
ok('nor a hair right of it', stopFor(...at(24, 175)) === null);
ok('a corner of its box is not the dial', stopFor(6, 94) === null);
ok('nor the other corner', stopFor(94, 94) === null);
ok('nor anything beyond the numbers', stopFor(...at(58, 0)) === null);

console.log(failures === 0 ? '\nAll good.' : `\n${failures} failed.`);
process.exit(failures === 0 ? 0 : 1);

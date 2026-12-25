/**
 * What a hint says out loud. Every sentence names the place it is read in —
 * "in row 4", "in the main diagonal", "in colour group 3" — because a reason
 * the player cannot go and look at is no reason at all.
 */
import type { Hint, HintStep } from '../core/hint.ts';
import type { HintOffer } from '../game/state.ts';
// The names of the techniques are the ones the technique guide uses, so a
// hint and the page that teaches it cannot drift apart.
import { cellName, describeTechnique } from './explain.ts';

const list = (parts: (string | number)[], last: 'and' | 'or'): string =>
  parts.length < 2
    ? String(parts[0] ?? '')
    : `${parts.slice(0, -1).join(', ')} ${last} ${parts[parts.length - 1]}`;

/** "an 8", "a 5" — the article English wants in front of the digit. */
const one = (digit: number): string => (digit === 8 ? 'an 8' : `a ${digit}`);

/** What the player can go and see for themselves, in the groups it is read in. */
function reason(step: HintStep, names: string[]): string {
  const { units, clears, cells, digits } = step;
  const [digit] = digits;
  const where = cellName(cells[0]);
  const marked = list(cells.map(cellName), 'and');
  const inside = list(units.map((u) => names[u]), 'and');
  const out = list(clears.map((u) => names[u]), 'and');
  switch (step.technique) {
    case 'hidden single':
      return `In ${inside} only ${where} can still take ${one(digit)}, so that is where it goes.`;
    case 'naked single':
      return `${where} can only be ${digit}: every other digit is already placed in something that cell can see.`;
    case 'locked candidates':
      return `In ${inside} the ${digit} can only go in the cells it shares with ${out}, so no other cell of ${out} can take ${one(digit)}.`;
    case 'naked subset':
    case 'naked quad':
      return `In ${inside}, ${marked} can only be ${list(digits, 'or')} between them, so no other cell of ${inside} can take those digits.`;
    case 'hidden subset':
    case 'hidden quad':
      return `In ${inside} the digits ${list(digits, 'and')} can only go on ${marked}, so nothing else fits in those cells.`;
    case 'x-wing':
    case 'swordfish':
    case 'jellyfish':
      return `In ${inside} the ${digit} can only go on ${marked}, which lie in ${out}, so no other cell of ${out} can take ${one(digit)}.`;
  }
}

/** The answer a hint gives, and the way to see it. */
export function hintText(offer: HintOffer, names: string[]): { title: string; answer: string; why: string } {
  /*
   * Nothing a hint can point at settles a cell, so the wings and the chains are
   * what is left. Which of them it is goes unnamed on purpose: that would mean
   * reading it out of the solver, which is where the hints went wrong before.
   */
  if (offer.kind === 'beyond') {
    return {
      title: 'More than a hint can show',
      answer: `${cellName(offer.cell)} must be ${offer.digit}.`,
      why:
        'Nothing that can be pointed at on the board settles a cell here. From this position it takes one of the wings or the chains, which rest on more cells than a hint can mark and on cases you have to run through yourself. They are all in the technique guide, under Help.',
    };
  }
  const { cell, digit, steps, first }: Hint = offer.hint;
  const answer = [`${cellName(cell)} must be ${digit}.`];
  if (steps > 1) answer.push(`It takes ${steps} steps to get there.`);
  const why = reason(first, names);
  return {
    title: describeTechnique(first.technique),
    answer: answer.join(' '),
    why: steps > 1 ? `First: ${why}` : why,
  };
}

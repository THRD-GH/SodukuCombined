import { LEVEL_NAMES } from '../core/generator.ts';
import { type PuzzleId, variantLabel } from '../core/types.ts';

/**
 * Gives a list of parked games two lines a row as soon as one of them is too
 * long for one, so that the rows of a list always look alike. The class does
 * nothing but that; how the two lines are laid out is in style.css.
 *
 * How long a row is depends on the mixture of rules, the clock and the phone's
 * own letters, so it is measured and not guessed from the width of the screen.
 *
 * `beside` is something as wide as the list whose own size does not change with
 * the rows: watching the list itself would set the watch off again each time.
 * Call what comes back when the rows have been drawn anew.
 */
export function fitRows(list: HTMLElement, beside: HTMLElement): () => void {
  const fit = (): void => {
    list.classList.remove('two-lines');
    const short = [...list.querySelectorAll('.what')].some((what) => what.scrollWidth > what.clientWidth);
    list.classList.toggle('two-lines', short);
  };
  // Also when it first comes on the page, or out of hiding.
  new ResizeObserver(fit).observe(beside);
  return fit;
}

/**
 * "Yellow belt · X · Jigsaw", which may end a line after a dot and nowhere
 * else. A mixture goes without the word Sudoku here: every game in the list is
 * one, and with it the longest mixtures did not fit a phone.
 */
export const kindOf = (id: PuzzleId): string =>
  [LEVEL_NAMES[id.level], ...variantLabel(id.variants).replace(/(.) Sudoku$/, '$1').split(' · ')]
    .map((part) => part.replaceAll(' ', '\u00A0'))
    .join('\u00A0· ');

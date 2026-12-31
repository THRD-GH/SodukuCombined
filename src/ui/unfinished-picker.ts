import { formatPuzzleId } from '../core/types.ts';
import type { PuzzleId } from '../core/types.ts';
import { allSaves, discardGame, discardWords, reviseHistory } from '../game/storage.ts';
import type { SavedGame } from '../game/storage.ts';
import type { AppContext } from './app-context.ts';
import { el } from '../kit/dom.ts';
import { openOverlay } from '../kit/panels.ts';
import { type UnfinishedGame, unfinishedGames } from '../kit/unfinished.ts';
import { fitRows, kindOf } from './fit-rows.ts';

/** Throw away the game in progress. The puzzle keeps what it has earned. */
export function forget(ctx: AppContext, id: PuzzleId): void {
  ctx.history = reviseHistory((history) => discardGame(history, id));
}

/**
 * Every parked game, newest first, whatever its level or rules. The main page
 * and Stats show the same list and differ in the last column only: `last` says
 * what is in it. `gone` is told how many are left when one has been thrown
 * away, and `leave` is called before one is opened.
 */
export function parkedGames(
  ctx: AppContext,
  last: (saved: SavedGame) => Pick<UnfinishedGame, 'elapsedMs' | 'done'>,
  gone: (left: number) => void,
  leave = (): void => {},
): HTMLElement {
  const view = unfinishedGames(
    () =>
      allSaves().map((saved) => ({
        name: formatPuzzleId(saved.id),
        what: kindOf(saved.id),
        savedAt: saved.savedAt,
        ...last(saved),
        resume: () => {
          leave();
          ctx.playPuzzle(saved.id);
        },
        question: discardWords(ctx.history, saved.id),
        discard: () => forget(ctx, saved.id),
      })),
    (left) => {
      fit();
      gone(left);
    },
  );
  const fit = fitRows(view.querySelector('.unfinished-picker')!, view.querySelector('.summary')!);
  return view;
}

/** Pick up or discard any parked game without going through Stats. */
export function openUnfinishedPicker(ctx: AppContext, onChanged: () => void): void {
  openOverlay((close) => {
    const done = el('button', { class: 'btn wide' }, 'Close');
    done.addEventListener('click', close);
    const gone = (left: number): void => {
      onChanged();
      if (left === 0) close();
    };
    return el(
      'div',
      { class: 'panel unfinished' },
      el('h2', {}, 'Unfinished games'),
      parkedGames(ctx, ({ elapsedMs }) => ({ elapsedMs }), gone, close),
      el('div', { class: 'panel-footer' }, done),
    );
  });
}

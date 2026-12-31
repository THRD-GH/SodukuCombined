import { formatPuzzleId } from '../core/types.ts';
import { allSaves, discardGame, discardWords, reviseHistory } from '../game/storage.ts';
import type { SavedGame } from '../game/storage.ts';
import type { AppContext } from './app-context.ts';
import { el } from '../kit/dom.ts';
import { openOverlay } from '../kit/panels.ts';
import { type UnfinishedGame, unfinishedGames } from '../kit/unfinished.ts';
import { fitRows, kindOf } from './fit-rows.ts';

/**
 * Every parked game, newest first, whatever its level or rules. The main page
 * and Stats show the same ones and differ in the last column only: `last` says
 * what is in it. `leave` is called before one is opened.
 */
export const parkedGames =
  (ctx: AppContext, last: (saved: SavedGame) => Pick<UnfinishedGame, 'elapsedMs' | 'done'>, leave = (): void => {}) =>
  (): UnfinishedGame[] =>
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
      discard: () => {
        ctx.history = reviseHistory((history) => discardGame(history, saved.id));
      },
    }));

/** The list of them. `gone` is told how many are left when one has been thrown away. */
export function parkedList(games: () => UnfinishedGame[], gone: (left: number) => void): HTMLElement {
  const view = unfinishedGames(games, (left) => {
    fit();
    gone(left);
  });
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
      parkedList(parkedGames(ctx, ({ elapsedMs }) => ({ elapsedMs }), close), gone),
      el('div', { class: 'panel-footer' }, done),
    );
  });
}

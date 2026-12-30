import { LEVELS, LEVEL_NAMES } from '../core/generator.ts';
import type { Level, PuzzleId } from '../core/types.ts';
import { formatPuzzleId, variantLabel } from '../core/types.ts';
import {
  discardGame,
  discardWords,
  loadSaveFor,
  levelStats,
  releasePuzzle,
  resetPool,
  reviseHistory,
  totalStats,
  unfinishedGames,
} from '../game/storage.ts';
import { clear, el, formatDate, formatTime, timeAgo } from '../kit/dom.ts';
import { confirmDialog, toast } from '../kit/panels.ts';
import { binIcon, caretIcon } from './icons.ts';
import { bindTap } from '../kit/taps.ts';
import { fitRows, kindOf } from './fit-rows.ts';
import type { AppContext } from './app-context.ts';

/**
 * Personal history. The totals and the unfinished list run across every
 * variant mix; the per-level rows below show the pool for the variants
 * currently chosen on the menu. Pink rows are used up, green rows have been
 * put back — tap a pink row to put it back.
 */
export function buildStats(ctx: AppContext, initial: Level, from: PuzzleId | null = null): HTMLElement {
  const screen = el('div', { class: 'screen' });
  let level = initial;
  const variants = { ...ctx.settings.variants };

  /**
   * Back to the puzzle this was opened from, or to the menu. The app decides
   * which, since the board that was open may be a finished one it is keeping
   * rather than a game in storage, and opening the puzzle again would deal it
   * afresh.
   */
  const leave = (): void => ctx.leaveStats();

  const back = el('button', {
    class: 'iconbtn',
    'aria-label': from === null ? 'Back' : `Back to ${formatPuzzleId(from)}`,
  });
  back.append(el('i'), el('i'), el('i'));
  back.addEventListener('click', leave);

  /*
   * Both halves of the screen are on show at once: the unfinished games and
   * the per-level history. They answer different questions — "what did I leave
   * lying around" and "how far through this pool am I" — and having to close
   * one to read the other made comparing them impossible. The unfinished list
   * still folds away, because it is the part that can run long, but folding it
   * no longer reveals anything: the level stats are always below it.
   */
  let showUnfinished = true;
  const unfinishedTab = el('button', { class: 'btn wide' });
  const unfinishedSummary = el('p', { class: 'summary' });
  const unfinishedRows = el('div', {});
  const fitUnfinished = fitRows(unfinishedRows, unfinishedSummary);
  const levelTabs = el('div', { class: 'tabs' });
  const summary = el('p', { class: 'summary' });
  const rows = el('div', {});
  const totals = el('div', { class: 'totals' });

  /**
   * The running totals across everything played. The per-pool line below is
   * about one slice; this is the answer to "how am I doing", which is what
   * anyone opens a stats screen for.
   */
  const drawTotals = (): void => {
    clear(totals);
    const t = totalStats(ctx.history);
    if (t.played === 0) return;

    const tile = (value: string, label: string): HTMLElement =>
      el('div', { class: 'tile' }, el('b', {}, value), el('small', {}, label));

    totals.append(
      tile(String(t.finished), `solved of ${t.played}`),
      tile(t.averageMs === null ? '—' : formatTime(t.averageMs), 'average'),
      tile(
        t.best === null ? '—' : formatTime(t.best.ms),
        t.best === null ? 'best' : `best · ${t.best.id}`,
      ),
      tile(String(t.streak), 'day streak'),
      tile(String(t.hints), t.hints === 1 ? 'hint' : 'hints'),
      tile(String(t.checks), t.checks === 1 ? 'check' : 'checks'),
    );

    // Where the solving has actually happened, at a glance.
    const spread = LEVELS.map((l) => `${LEVEL_NAMES[l]} ${t.byLevel[l]}`).join(' · ');
    totals.append(el('p', { class: 'spread' }, spread));
  };

  /** Every parked game, whatever its level or variants. */
  const drawUnfinished = (): void => {
    /*
     * The saved games themselves, newest first and read exactly as the main
     * page reads them. The two lists used to be drawn from different places
     * and disagreed about what was lying around half done.
     */
    const games = unfinishedGames();
    unfinishedSummary.textContent =
      games.length === 0
        ? 'No unfinished games.'
        : `${games.length} unfinished ${games.length === 1 ? 'game' : 'games'}. Tap one to pick it up.`;

    clear(unfinishedRows);
    for (const { id, savedAt, hints, checks } of games) {
      const touched = savedAt === 0 ? undefined : savedAt;
      const row = el(
        'button',
        { class: 'statrow open', 'aria-label': `Resume ${formatPuzzleId(id)}` },
        el('span', {}, formatPuzzleId(id)),
        el('span', { class: 'when what' }, kindOf(id)),
        el(
          'span',
          {
            // Bold: this is the column the list is scanned by.
            class: 'when since',
            // The exact date is a hover away, for when "3 weeks ago" is not enough.
            title: touched === undefined ? undefined : formatDate(touched),
          },
          touched === undefined ? '' : timeAgo(touched),
        ),
        el('span', { class: 'when' }, `${hints}h ${checks}c`),
        el('span', { class: 'hold' }, 'open'),
      );
      /*
       * A tap opens it, the same as the list on the main page. It used to ask
       * for a hold, against a stray tap while scrolling past the reset
       * crosses, and the two lists then said different things about the same
       * row. A hold still opens it, for the fingers that learnt the old way.
       */
      bindTap(row, {
        onTap: () => ctx.playPuzzle(id),
        onLong: () => ctx.playPuzzle(id),
      });

      const drop = el(
        'button',
        {
          class: 'rowx',
          'aria-label': `Throw away the game on ${formatPuzzleId(id)}`,
          title: 'Throw this game away',
        },
        binIcon(),
      );
      drop.addEventListener('click', () =>
        confirmDialog(
          discardWords(ctx.history, id),
          () => {
            forget(id);
            draw();
            toast(`The game on ${formatPuzzleId(id)} was thrown away`);
          },
          'Throw away',
        ),
      );

      unfinishedRows.append(el('div', { class: 'unfinished-row' }, row, drop));
    }
    fitUnfinished();
  };

  /** Throw away the game in progress. The puzzle keeps what it has earned. */
  const forget = (id: PuzzleId): void => {
    ctx.history = reviseHistory((history) => discardGame(history, id));
  };

  const draw = (): void => {
    drawTotals();

    const unfinishedCount = unfinishedGames().length;
    clear(unfinishedTab);
    unfinishedTab.append(caretIcon(showUnfinished), `Unfinished games (${unfinishedCount})`);
    unfinishedTab.classList.toggle('primary', showUnfinished);
    unfinishedSummary.hidden = !showUnfinished;
    unfinishedRows.hidden = !showUnfinished;
    resetAll.hidden = !showUnfinished || unfinishedCount === 0;
    drawUnfinished();

    clear(levelTabs);
    for (const l of LEVELS) {
      const b = el('button', { class: `btn ${l === level ? 'on' : ''}`.trim() }, String(l));
      b.addEventListener('click', () => {
        level = l;
        draw();
      });
      levelTabs.append(b);
    }

    const size = ctx.poolSize;
    const stat = levelStats(ctx.history, variants, level, size);
    summary.textContent =
      `${LEVEL_NAMES[level]} · ${variantLabel(variants)}: ` +
      `${stat.played} of ${size} played, ${stat.finished} finished` +
      (stat.averageMs === null ? '' : `, average ${formatTime(stat.averageMs)}`);

    clear(rows);
    let any = false;
    for (let n = 1; n <= size; n++) {
      const id: PuzzleId = { variants, level, number: n };
      const rec = ctx.history[formatPuzzleId(id)];
      if (!rec) continue;
      any = true;

      // A puzzle with a game stored is not a result to be put back: that game
      // is what the player meant, and the row opens it.
      const parked = loadSaveFor(id) !== null;

      const release = (): void => {
        ctx.history = reviseHistory((history) => releasePuzzle(history, id));
        draw();
        toast(`${formatPuzzleId(id)} put back in the pool`);
      };

      const row = el(
        'button',
        {
          class: `statrow ${rec.released ? 'released' : 'locked'}`,
          'aria-label': parked
            ? `Open the game on ${formatPuzzleId(id)}`
            : rec.released
              ? `${formatPuzzleId(id)}, already put back`
              : `Put ${formatPuzzleId(id)} back in the pool`,
        },
        el(
          'span',
          {},
          formatPuzzleId(id),
          rec.bestAt !== undefined
            ? el('span', { class: 'when' }, ` · ${formatDate(rec.bestAt)}`)
            : el('span', { class: 'when' }, ' · unfinished'),
        ),
        el('span', {}, rec.bestMs === undefined ? '—' : formatTime(rec.bestMs)),
        el('span', { class: 'when' }, `${rec.hints ?? 0}h`),
        el('span', { class: 'when' }, `${rec.checks ?? 0}c`),
      );

      /*
       * A tap asks before it puts one back, where the hold simply did it. The hold
       * was the only way in, so a keyboard and a screen reader could not
       * release a puzzle at all; the question is what replaces the deliberate
       * gesture. A hold still does it at once.
       */
      const open = (): void => ctx.playPuzzle(id);
      bindTap(row, {
        onTap: () => {
          if (parked) {
            open();
            return;
          }
          if (rec.released) {
            toast('Already put back. Tap the level to play.');
            return;
          }
          confirmDialog(`Put ${formatPuzzleId(id)} back in the pool?`, release, 'Put it back');
        },
        onLong: () => {
          if (parked) open();
          else if (!rec.released) release();
        },
      });
      rows.append(row);
    }

    if (!any) rows.append(el('p', { class: 'summary' }, 'Nothing played in this pool yet.'));
  };

  const reset = el('button', { class: 'btn wide' }, 'Reset this pool');
  reset.addEventListener('click', () =>
    confirmDialog(
      `Clear all history for ${variantLabel(variants)} level ${level}? Every puzzle becomes playable again. Unfinished games are kept.`,
      () => {
        ctx.history = reviseHistory((history) =>
          resetPool(history, variants, level, ctx.poolSize),
        );
        draw();
        toast('Reset');
      },
      'Reset',
    ),
  );

  const resetAll = el('button', { class: 'btn wide' }, 'Reset all unfinished');
  resetAll.addEventListener('click', () => {
    const games = unfinishedGames();
    if (games.length === 0) {
      toast('Nothing to reset');
      return;
    }
    confirmDialog(
      `Throw away all ${games.length} unfinished games? Their progress goes. Best times stay, and the puzzles you had not solved go back into their pools.`,
      () => {
        for (const { id } of games) forget(id);
        draw();
        toast(`${games.length} games reset`);
      },
      'Reset all',
    );
  });

  const done = el(
    'button',
    { class: 'btn wide' },
    from === null ? 'Back to levels' : `Back to ${formatPuzzleId(from)}`,
  );
  done.addEventListener('click', leave);

  unfinishedTab.addEventListener('click', () => {
    showUnfinished = !showUnfinished;
    draw();
  });

  draw();
  screen.append(
    el('div', { class: 'titlebar' }, back, el('span', { class: 'id' }, 'STATS')),
    totals,
    unfinishedTab,
    unfinishedSummary,
    unfinishedRows,
    resetAll,
    el('p', { class: 'section-label' }, `${variantLabel(variants)} · by level`),
    levelTabs,
    summary,
    rows,
    el('div', { class: 'actions', style: 'margin-top: 10px' }, reset, done),
  );
  return screen;
}

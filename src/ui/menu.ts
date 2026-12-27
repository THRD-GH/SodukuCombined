import { LEVEL_NAMES, LEVEL_RANKS, LEVEL_WORDS } from '../core/generator.ts';
import type { Level, Variants } from '../core/types.ts';
import { NO_VARIANTS, VARIANT_NAMES, formatPuzzleId, variantLabel } from '../core/types.ts';
import { boardPreview } from './preview.ts';
import { buildLevelDial } from './dial.ts';
import { allSaves, levelStats, saveSettings, unplayedNumbers } from '../game/storage.ts';
import { buildStamp, clear, el, formatTime } from '../kit/dom.ts';
import { openOverlay, toast } from '../kit/panels.ts';
import { helpIcon, settingsIcon, statsIcon } from './icons.ts';
import { themeToggle } from './theme-toggle.ts';
import { bindTap } from '../kit/taps.ts';
import { belt, pips } from './stars.ts';
import type { AppContext } from './app-context.ts';
import { LEVEL_LEADS, openLevelInfo } from './level-info.ts';
import { openUnfinishedPicker } from './unfinished-picker.ts';

/**
 * The menu: pick a variant combination, then a level. The four variant chips
 * toggle freely — any mix is a playable pool with its own numbering, history
 * and stats, which is the whole point of the game. The chosen mix is kept in
 * settings so the menu opens where you left it.
 */
export function buildMenu(ctx: AppContext): HTMLElement {
  // 'menu' marks the screen that re-lays-out two-up in landscape.
  const screen = el('div', { class: 'screen menu' });

  /*
   * The bar carries what used to be behind the three lines: the theme, stats,
   * help and settings, one tap each. Four buttons are few enough to sit on the
   * bar, and a menu over them would only add a tap to every one. The moon goes
   * first because it is the one worth reaching without opening Settings, since
   * the light in the room changes while a game is open. The guides are not up
   * here: they are reading, and they live at the top of Help.
   *
   * The bar inside a puzzle keeps its three lines, where the board wants the
   * room and the same four are in the menu behind them.
   */
  const barButton = (label: string, glyph: SVGSVGElement, run: () => void): HTMLElement => {
    const button = el('button', { class: 'icon-button', type: 'button', 'aria-label': label, title: label });
    button.append(glyph);
    button.addEventListener('click', run);
    return button;
  };

  screen.append(
    el(
      'div',
      { class: 'titlebar' },
      el('span', { class: 'id' }, 'SUDOKU'),
      el(
        'div',
        { class: 'titlebar-actions' },
        themeToggle(ctx),
        barButton('Stats', statsIcon(), () => ctx.goStats(ctx.settings.level)),
        barButton('How to play', helpIcon(), () => ctx.openHelp()),
        barButton('Settings', settingsIcon(), () => ctx.openSettings()),
      ),
    ),
    el(
      'div',
      { class: 'hero' },
      el('p', { class: 'kicker' }, 'DanDoku · Sudoku'),
      el('h1', {}, 'Pick your puzzle.'),
      el('p', {}, 'Mix the rules, set your belt.'),
    ),
  );

  // ----------------------------------------------------------- game picker
  /*
   * Options down the left, the board they add up to on the right. Standard
   * is the empty mix — picking it clears the others — and every other
   * option toggles into the combination; the preview redraws the exact
   * board the current selection produces.
   */
  const previewBox = el('div', { class: 'game-preview' });
  const comboLabel = el('p', { class: 'combo-label' });
  const optionCol = el('div', { class: 'voptions', role: 'group', 'aria-label': 'Game type' });

  const describe: Record<keyof Variants, string> = {
    x: 'both main diagonals hold 1 to 9',
    percent: 'the % shape, with the anti-diagonal and two windows holding 1 to 9',
    jigsaw: 'irregular regions replace the boxes',
    hyper: 'four extra windows hold 1 to 9',
    colour: 'nine colour groups hold 1 to 9',
  };

  const isStandard = (): boolean => Object.values(ctx.settings.variants).every((on) => !on);

  /**
   * How much game the mix is, one to five stars — a rules-complexity read,
   * not the level ladder: every rule in play is one more thing each cell
   * answers to. Colour counts double for its nine scattered groups.
   */
  const comboStars = (v: Variants): number => {
    const load =
      (v.x ? 1 : 0) + (v.percent ? 1 : 0) + (v.jigsaw ? 1 : 0) + (v.hyper ? 1 : 0) + (v.colour ? 2 : 0);
    return Math.min(5, 1 + load);
  };

  const redrawPreview = (): void => {
    clear(previewBox);
    previewBox.append(boardPreview(ctx.settings.variants));
    clear(comboLabel);
    comboLabel.append(
      el('span', {}, variantLabel(ctx.settings.variants)),
      pips(comboStars(ctx.settings.variants), 11),
    );
  };

  const syncs: (() => void)[] = [];
  const changed = (): void => {
    saveSettings(ctx.settings);
    for (const sync of syncs) sync();
    redrawPreview();
    redrawPlay();
  };

  const option = (
    label: string,
    title: string,
    isOn: () => boolean,
    toggle: () => void,
  ): HTMLButtonElement => {
    // The whole row is the button; the switch beside the label shows state.
    const knob = el('span', { class: 'switch', 'aria-hidden': 'true' });
    const btn = el(
      'button',
      { class: 'vopt', role: 'switch', title, 'aria-label': `${label}: ${title}` },
      el('span', {}, label),
      knob,
    );
    syncs.push(() => {
      btn.classList.toggle('on', isOn());
      knob.classList.toggle('on', isOn());
      btn.setAttribute('aria-checked', String(isOn()));
    });
    btn.addEventListener('click', () => {
      toggle();
      changed();
    });
    return btn;
  };

  optionCol.append(
    option('Standard', 'plain sudoku, which clears the other options', isStandard, () => {
      ctx.settings.variants = { ...NO_VARIANTS };
    }),
  );
  for (const key of Object.keys(VARIANT_NAMES) as (keyof Variants)[]) {
    optionCol.append(
      option(VARIANT_NAMES[key], describe[key], () => ctx.settings.variants[key], () => {
        ctx.settings.variants[key] = !ctx.settings.variants[key];
      }),
    );
  }

  screen.append(
    el(
      'div',
      { class: 'picker-row' },
      optionCol,
      el('div', { class: 'picker-preview' }, previewBox, comboLabel),
    ),
  );

  // ------------------------------------------------------- difficulty + play
  /*
   * The difficulty is a dial on the left, its name and stars underneath;
   * Play and the puzzle-number picker sit on the right and always act on
   * whatever the dial and the variant switches currently say.
   */
  const dialLabel = el('button', {
    class: 'dial-label',
    title: 'What this level involves',
    'aria-label': 'Explain this level',
  });
  dialLabel.addEventListener('click', () => openLevelInfo(ctx.settings.level));

  const playBtn = el(
    'button',
    { class: 'source new play-big' },
    el('span', { class: 'source-name' }, 'Play Random'),
  );
  const pickBtn = el(
    'button',
    { class: 'source new play-big' },
    el('span', { class: 'source-name' }, 'Play #'),
  );
  const rankLine = el('p', { class: 'rank-line' });
  const levelLead = el('p', { class: 'level-lead' });
  const poolLeft = el('p', { class: 'pool-left' });
  pickBtn.addEventListener('click', () =>
    openPicker(ctx, { ...ctx.settings.variants }, ctx.settings.level),
  );
  bindTap(playBtn, {
    onTap: () => ctx.playRandom({ ...ctx.settings.variants }, ctx.settings.level),
    onLong: () => openPicker(ctx, { ...ctx.settings.variants }, ctx.settings.level),
  });

  const redrawPlay = (): void => {
    const level = ctx.settings.level;
    const variants = { ...ctx.settings.variants };
    clear(dialLabel);
    dialLabel.append(
      belt(level, 13),
      el('span', { class: 'name' }, LEVEL_NAMES[level]),
      el('span', { class: 'level-info-badge', 'aria-hidden': 'true' }, '?'),
    );
    rankLine.textContent = `${LEVEL_RANKS[level]} · ${LEVEL_WORDS[level]}`;
    levelLead.textContent = LEVEL_LEADS[level];
    const left = unplayedNumbers(ctx.history, variants, level, ctx.poolSize).length;
    const stat = levelStats(ctx.history, variants, level, ctx.poolSize);
    poolLeft.textContent =
      `${left} of ${ctx.poolSize} games remaining` +
      (stat.averageMs === null ? '' : ` · avg ${formatTime(stat.averageMs)}`);
  };

  const dial = buildLevelDial(ctx.settings.level, (level) => {
    ctx.settings.level = level;
    saveSettings(ctx.settings);
    redrawPlay();
  });

  screen.append(
    el(
      'div',
      { class: 'level-row' },
      el('div', { class: 'dial-col' }, el('p', { class: 'col-title' }, 'Difficulty'), dial.root),
      el('div', { class: 'level-desc' }, dialLabel, rankLine, levelLead, poolLeft),
      el('div', { class: 'play-col' }, playBtn, pickBtn),
    ),
  );

  for (const sync of syncs) sync();
  redrawPreview();
  redrawPlay();

  // ---------------------------------------------------------------- resume
  const resumeBtn = el('button', { class: 'btn primary wide' });
  /*
   * The board of the last puzzle finished stands beside Resume, in the plain
   * style: it is a second look at something already done, where Resume is a
   * game waiting to be played. It is there only while the app is still holding
   * that board, so it comes and goes with the win rather than with storage.
   */
  const finishedBtn = el('button', { class: 'btn wide' }, 'Finished board');
  finishedBtn.addEventListener('click', () => ctx.showFinished());
  const resumeActions = el('div', { class: 'actions' }, resumeBtn, finishedBtn);
  const refreshResume = (): void => {
    const saves = allSaves();
    const kept = ctx.finishedBoard;
    resumeBtn.hidden = saves.length === 0;
    finishedBtn.hidden = kept === null;
    resumeActions.hidden = saves.length === 0 && kept === null;
    // Both there is the ordinary case after a win, so the row shares its width
    // between them; one alone takes the row as Resume always has.
    resumeActions.classList.toggle('pair', saves.length > 0 && kept !== null);
    if (kept !== null) {
      // Which board, for a screen reader: on screen the row it sits in and the
      // board behind it say it plainly enough without the number.
      finishedBtn.setAttribute('aria-label', `Finished board ${formatPuzzleId(kept.id)}`);
    }
    resumeBtn.textContent =
      saves.length === 1
        ? `Resume ${formatPuzzleId(saves[0].id)}`
        : `${saves.length} unfinished games`;
  };
  resumeBtn.addEventListener('click', () => {
    const saves = allSaves();
    if (saves.length === 1) ctx.playPuzzle(saves[0].id);
    else if (saves.length > 1) openUnfinishedPicker(ctx, refreshResume);
  });
  refreshResume();
  screen.append(resumeActions);

  screen.append(el('p', { class: 'build-stamp' }, buildStamp()));
  return screen;
}

/** Puzzle numbers per range tab. */
const RANGE_SIZE = 100;

/**
 * The list of puzzle numbers not yet played in this pool, in ranges so the
 * panel is not a wall of buttons, with a box for going straight to a number.
 */
export function openPicker(ctx: AppContext, variants: Variants, level: Level): void {
  const size = ctx.poolSize;
  const available = new Set(unplayedNumbers(ctx.history, variants, level, size));

  openOverlay((close) => {
    const play = (n: number): void => {
      close();
      ctx.playPuzzle({ variants, level, number: n });
    };

    const ranges: { from: number; to: number; free: number }[] = [];
    for (let from = 1; from <= size; from += RANGE_SIZE) {
      const to = Math.min(from + RANGE_SIZE - 1, size);
      let free = 0;
      for (let n = from; n <= to; n++) if (available.has(n)) free++;
      ranges.push({ from, to, free });
    }
    // Open on the first range that still has something to play.
    let current = Math.max(0, ranges.findIndex((r) => r.free > 0));

    const tabs = el('div', { class: 'picker-ranges' });
    const grid = el('div', { class: 'picker' });
    const summary = el('p', { class: 'summary' });

    const draw = (): void => {
      clear(tabs);
      if (ranges.length > 1) {
        for (const [i, range] of ranges.entries()) {
          const tab = el(
            'button',
            { class: `btn ${i === current ? 'on' : ''}`.trim(), disabled: range.free === 0 },
            `${range.from}–${range.to}`,
          );
          tab.addEventListener('click', () => {
            current = i;
            draw();
          });
          tabs.append(tab);
        }
      }

      const range = ranges[current];
      clear(grid);
      let shown = 0;
      for (let n = range.from; n <= range.to; n++) {
        if (!available.has(n)) continue;
        shown++;
        const b = el('button', { class: 'btn' }, formatPuzzleId({ variants, level, number: n }));
        b.addEventListener('click', () => play(n));
        grid.append(b);
      }
      if (shown === 0) {
        grid.append(
          el('p', { class: 'summary' }, 'Nothing left here. Put some back in Stats, or try another range.'),
        );
      }

      summary.textContent =
        available.size === 0
          ? 'Every puzzle here has been played. Put some back in Stats.'
          : `${available.size} of ${size} available` +
            (ranges.length > 1 ? ` · showing ${range.from}–${range.to}` : '');
    };

    // Straight to a number, for when you already know which one you want.
    const jump = el('input', {
      type: 'number',
      min: 1,
      max: size,
      inputmode: 'numeric',
      placeholder: 'no.',
      'aria-label': 'Go to puzzle number',
    });
    const go = el('button', { class: 'btn' }, 'Go');
    const goTo = (): void => {
      const n = Number(jump.value);
      if (!Number.isInteger(n) || n < 1 || n > size) {
        toast(`Pick a number between 1 and ${size}`);
        return;
      }
      if (!available.has(n)) {
        toast(`${formatPuzzleId({ variants, level, number: n })} has been played. Put it back in Stats.`);
        return;
      }
      play(n);
    };
    go.addEventListener('click', goTo);
    jump.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') goTo();
    });

    const cancel = el('button', { class: 'btn wide' }, 'Cancel');
    cancel.addEventListener('click', close);

    draw();
    return el(
      'div',
      { class: 'panel' },
      el('h2', {}, `${variantLabel(variants)} · ${LEVEL_NAMES[level]} · ${LEVEL_RANKS[level]}`),
      el('div', { class: 'picker-jump' }, el('label', {}, 'Go to'), jump, go),
      tabs,
      summary,
      grid,
      el('div', { class: 'panel-footer' }, cancel),
    );
  });
}

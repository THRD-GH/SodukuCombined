import { colOf, rowOf } from '../core/grid.ts';
import { LEVEL_NAMES } from '../core/generator.ts';
import type { Level, PuzzleId } from '../core/types.ts';
import { formatPuzzleId, variantLabel } from '../core/types.ts';
import { Game } from '../game/state.ts';
import {
  SAVES_KEPT,
  clearSaveFor,
  puzzleLink,
  loadSaveFor,
  markFinished,
  rememberDay,
  markStarted,
  reviseHistory,
  saveClock,
  saveGame,
  saveSettings,
} from '../game/storage.ts';
import { fireworks } from '../kit/fireworks.ts';
import { keepScreenAwake } from '../kit/wakelock.ts';
import { Board } from './board.ts';
import { clear, el, formatTime } from '../kit/dom.ts';
import { keepClear } from '../kit/keep-clear.ts';
import { confirmDialog, openOverlay, toast } from '../kit/panels.ts';
import { cellName, describeTechnique } from './explain.ts';
import { hintText } from './hint-text.ts';
import { clockIcon } from '../kit/icons.ts';
import { pencilIcon, redoArrow, undoArrow } from './icons.ts';
import { digitKey } from '../kit/keys.ts';
import { bindTap } from '../kit/taps.ts';
import type { AppContext } from './app-context.ts';
import { openActionMenu } from './action-menu.ts';

const CLEAR_KEY = 0;

export class PlayScreen {
  readonly root: HTMLDivElement;
  private ctx: AppContext;
  private game: Game;
  private board: Board;

  private idLabel = el('span', { class: 'id' });
  private candidateLine = el('span', { class: 'candidates' });
  private timerBox = el('div', { class: 'timer' }, '00:00');
  private undoBtn = el('button', { class: 'btn icon', 'aria-label': 'Undo', title: 'Undo' });
  private redoBtn = el('button', { class: 'btn icon', 'aria-label': 'Redo', title: 'Redo' });
  private keys = new Map<number, HTMLButtonElement>();
  /** Undo and redo share a cell; built here so the controls can place them. */
  private undoPair = el('div', { class: 'undo-pair' });
  private titlebar = el('div', { class: 'titlebar with-clock' });
  private pauseBtn = el('button', { class: 'pause-btn', 'aria-label': 'Pause', title: 'Pause' });

  /** Stops a show still going when the panel or the whole screen goes. */
  private stopFireworks: (() => void) | null = null;

  /** Classic input style only: whether a tap writes a note or the answer. */
  private notesMode = false;
  private notesBtn = el(
    'button',
    { class: 'key clear notes-key', 'aria-label': 'Notes mode', title: 'Notes: taps write pencil marks' },
    pencilIcon(15),
    el('span', {}, 'NOTES'),
  );

  private ticker: number | undefined;
  private lastTick = 0;
  private paused = false;
  private pauseNode: HTMLElement | null = null;
  private saveTimer: number | undefined;

  /**
   * When the stored game this copy last read or wrote was written, and whether
   * anything has been entered here since. Together they say what this copy may
   * put down: a copy that has changed nothing has nothing to say about the
   * position, and writing its board over a copy that has been played in since
   * would take those entries away.
   *
   * Zero means this copy has never read or written a stored game, which is a
   * puzzle opened fresh rather than resumed.
   */
  private seenAt: number;
  private changed = false;

  /**
   * Numpad taps kept briefly so a double-click can roll them back. The cell is
   * recorded too: the same digit tapped into a different cell moments earlier
   * is a separate move and must not be undone.
   */
  private recentTaps: { digit: number; cell: number; at: number }[] = [];

  constructor(ctx: AppContext, game: Game, seenAt = 0) {
    this.ctx = ctx;
    this.game = game;
    this.seenAt = seenAt;
    this.board = new Board(game, ctx.settings);
    // 'play' marks the one screen that re-lays-out side by side in landscape.
    this.root = el('div', { class: 'screen play' });
    this.build();

    // A game picked up again comes back with its mistakes marked, as it was
    // left. They used to appear only after the next entry.
    this.flagAsYouGo();
    this.render();
    this.start();
  }

  // ---------------------------------------------------------------- building

  private build(): void {
    const menuBtn = el('button', { class: 'iconbtn', 'aria-label': 'Menu' });
    menuBtn.append(el('i'), el('i'), el('i'));
    menuBtn.addEventListener('click', () => this.openMenu());

    this.idLabel.textContent = formatPuzzleId(this.game.id);
    // The rules in play, said openly — it used to echo the selected cell's
    // candidates, which the cell already shows. Resuming an old save, this
    // line is what tells you which game you are in.
    this.candidateLine.textContent = variantLabel(this.game.puzzle.variants);

    // The clock lives in the title bar at every size — it is read, not
    // pressed, and a bar is where a clock reads well.
    this.titlebar.append(menuBtn, this.idLabel, this.candidateLine, this.timerBox);
    this.root.append(this.titlebar, this.board.root, this.buildControls());

    bindTap(
      this.board.root,
      {
        onTap: (i) => {
          // Tapping the selected cell again puts it down — which is also
          // the way back to the keypad's digit highlight, since that only
          // works with no cell in hand.
          this.game.selected = i === this.game.selected ? -1 : i;
          // Selecting a cell hands the same-digit highlight back to it.
          this.board.focusDigit(0);
          this.render();
        },
        /*
         * Long-press clears the cell — the deliberate gesture means the
         * deliberate act here, as it does on the keypad. It used to pause,
         * a habit inherited from the killer game, where a thumb resting on
         * the board mid-think kept blanking the puzzle.
         */
        onLong: (i) => this.longClearCell(i),
        onDouble: () => undefined,
        // A hurried tap that lands half in the next cell still means "select",
        // and the cursor moves on touch-down so a cancelled pointer — the
        // browser guessing at a scroll — cannot swallow the move.
        forgiveDrift: true,
        tapOnDown: true,
      },
      (node) => this.board.indexOf(node),
    );
  }

  private buildControls(): HTMLElement {
    // A phone-keypad 3x3 block; everything else stacks beside it. Which side
    // each ends up on is the Keypad side setting, applied in CSS.
    const numpad = el('div', { class: 'numpad' });
    for (let d = 1; d <= 9; d++) {
      const key = el('button', { class: 'key', 'data-key': d }, String(d));
      // The remaining-count badge is decoration; on its own it would be read
      // out as part of the key's name ("5 4"). render() names the key instead.
      key.append(el('span', { class: 'count', 'aria-hidden': 'true' }));
      this.keys.set(d, key);
      numpad.append(key);
    }

    const clearKey = el('button', { class: 'key clear', 'data-key': 'clear' }, 'CLEAR');
    this.keys.set(CLEAR_KEY, clearKey);

    const keyIndex = (node: Element): number => {
      const key = node.closest<HTMLElement>('[data-key]');
      if (key === null) return -1;
      const raw = key.dataset.key;
      return raw === 'clear' ? CLEAR_KEY : Number(raw);
    };

    this.pauseBtn.append(el('i'), el('i'));
    this.pauseBtn.addEventListener('click', () => this.pause());

    /*
     * Two columns (in source order — with the keypad set to the right they
     * are drawn the other way round):
     *   keypad          | Check    New
     *                   | Hint     Restart
     *   CLEAR undo/redo | Compute  pause
     */
    const controls = el(
      'div',
      { class: 'controls' },
      el(
        'div',
        { class: 'controls-left' },
        numpad,
        el('div', { class: 'under-keys' }, clearKey, this.notesBtn, this.undoPair),
      ),
      el('div', { class: 'controls-right' }, this.buildActions()),
    );

    bindTap(
      numpad,
      {
        onTap: (k) => this.tapDigit(k),
        onLong: (k) => this.forceDigit(k),
        onDouble: (k) => this.doubleDigit(k),
        /*
         * Typed on in a hurry, so nothing scrolls from the keys, a finger may
         * slide as it lifts, and the digit counts as the other thumb comes
         * down: it goes into the cell that was picked when it was typed. The
         * buttons beside the keypad stay as they are, because in a very low
         * window the page has to scroll and that is where a finger pulls it.
         */
        quick: true,
      },
      keyIndex,
    );

    // CLEAR sits in the bottom row, so it carries its own gestures.
    bindTap(clearKey, {
      onTap: () => this.tapClear(),
      onLong: () => this.doClear(),
      onDouble: () => this.doClear(),
      quick: true,
    });

    // A finger that slides as it lifts makes no click, so NOTES listens for a
    // tap like the keys around it rather than for a click.
    bindTap(this.notesBtn, { onTap: () => this.toggleNotes(), quick: true });

    bindTap(this.timerBox, {
      onTap: () => {
        this.ctx.settings.showTimer = !this.ctx.settings.showTimer;
        saveSettings(this.ctx.settings);
        this.updateTimer();
      },
    });

    return controls;
  }

  private buildActions(): HTMLElement {
    const check = el('button', { class: 'btn aid' }, 'Check');
    check.addEventListener('click', () => this.doCheck());

    const hint = el('button', { class: 'btn aid' }, 'Hint');
    // These can be set to long-click only, to stop stray taps spoiling a run.
    bindTap(hint, {
      onTap: () => (this.ctx.settings.hintNeedsLongClick ? this.nag('Hint') : this.doHint()),
      onLong: () => this.doHint(),
      /*
       * A hold means a hold, and two quick taps are two taps. While the hold
       * was only asked for when the setting is off, two hurried taps took two
       * hints and then a third for the hold they looked like.
       */
      doubleTap: false,
    });

    this.undoBtn.append(undoArrow());
    this.redoBtn.append(redoArrow());
    /*
     * Both taps of a double tap have already undone a move by the time it is
     * counted, so a third for the hold took back three moves where two were
     * wanted. Holding still works: it is only the quick pair that no longer
     * stands in for it. And both are quick, because they are reached between
     * digits.
     */
    bindTap(this.undoBtn, {
      onTap: () => (this.ctx.settings.undoNeedsLongClick ? this.nag('Undo') : this.doUndo()),
      onLong: () => this.doUndo(),
      doubleTap: false,
      quick: true,
    });
    bindTap(this.redoBtn, {
      onTap: () => (this.ctx.settings.undoNeedsLongClick ? this.nag('Redo') : this.doRedo()),
      onLong: () => this.doRedo(),
      doubleTap: false,
      quick: true,
    });
    this.undoPair.append(this.undoBtn, this.redoBtn);

    /*
     * Fill every justifiable candidate — the variant units make hand-marking
     * slow, so the aid earns a button rather than a menu line.
     *
     * The soft hyphen is the only place in the game that needs one: this is
     * the longest label on the narrowest control, and on a phone whose letters
     * are wider than ours "Candidates" is wider than its column on its own. A
     * soft hyphen is nothing at all until that happens, and then it is a
     * hyphen where a hyphen belongs rather than a word stopped mid-letter.
     */
    const compute = el('button', { class: 'btn aid' }, 'Compute Candi\u00ADdates');
    compute.addEventListener('click', () => this.doFillCandidates());

    const restart = el('button', { class: 'btn session' }, 'Restart');
    restart.addEventListener('click', () =>
      confirmDialog('Clear every entry and start this puzzle again?', () => this.doRestart(), 'Restart'),
    );

    const next = el('button', { class: 'btn session' }, 'New');
    next.addEventListener('click', () =>
      confirmDialog('Leave this puzzle and start a new one?', () => {
        this.stop();
        this.ctx.playRandom(this.game.id.variants, this.game.puzzle.difficulty as Level);
      }, 'New puzzle'),
    );

    // Filled column by column: Check/Hint/Compute, then New/Restart/pause.
    return el('div', { class: 'actions' }, check, hint, compute, next, restart, this.pauseBtn);
  }

  // ------------------------------------------------------------------ input

  private nag(what: string): void {
    toast(`Hold ${what} to use it.`);
  }

  /** Long-press on the board: select the cell and empty it. */
  private longClearCell(index: number): void {
    if (index < 0) return;
    this.game.selected = index;
    this.board.focusDigit(0);
    if (this.game.isGiven(index)) {
      this.render();
      return;
    }
    this.game.clearCell(index);
    this.afterMove();
  }

  private get classic(): boolean {
    return this.ctx.settings.inputStyle === 'classic';
  }

  private toggleNotes(): void {
    this.notesMode = !this.notesMode;
    this.render();
  }

  /** Classic style: a tap obeys the NOTES switch. */
  private classicTap(digit: number, notes: boolean): void {
    const sel = this.game.selected;
    if (notes) {
      this.game.toggleNote(sel, digit);
    } else if (this.game.values[sel] === digit) {
      // Tapping the digit already written toggles it back out.
      this.game.clearCell(sel);
    } else {
      this.game.forceDigit(sel, digit, this.ctx.settings);
    }
    this.afterMove();
  }

  private tapDigit(digit: number): void {
    if (this.game.selected < 0) {
      // No cell in hand: light up every placed copy of the digit instead.
      this.board.focusDigit(digit);
      this.render();
      return;
    }
    if (this.game.isGiven(this.game.selected)) {
      toast('That cell is a given clue');
      return;
    }
    if (this.classic) {
      this.classicTap(digit, this.notesMode);
      return;
    }
    this.recentTaps.push({ digit, cell: this.game.selected, at: performance.now() });
    // Only the last couple matter, and a game runs to hundreds of taps.
    if (this.recentTaps.length > 4) this.recentTaps.shift();
    this.game.tapDigit(this.game.selected, digit, this.ctx.settings);
    this.afterMove();
  }

  /**
   * A double-click has already delivered its taps, so roll those back before
   * forcing the entry — otherwise the toggling would fight the force.
   */
  private doubleDigit(digit: number): void {
    // The rollback below undoes gesture-style taps; classic taps are final.
    if (this.classic) return;
    const now = performance.now();
    const cell = this.game.selected;
    let rollback = 0;
    for (let i = this.recentTaps.length - 1; i >= 0; i--) {
      const tap = this.recentTaps[i];
      if (tap.digit !== digit || tap.cell !== cell || now - tap.at > 600) break;
      rollback++;
    }

    /*
     * Both taps have to have gone into this cell. Typing the same digit into
     * two cells in quick succession is two taps on one key, which is a
     * double-click as far as the key is concerned — but it is plainly not one
     * gesture, and forcing the second entry would strip candidates across the
     * grid on the strength of a misread. Leave it as the tap it was.
     */
    if (rollback < 2) return;

    for (let i = 0; i < rollback; i++) this.game.undo();
    this.recentTaps.length = 0;
    this.forceDigit(digit);
  }

  private forceDigit(digit: number): void {
    if (this.game.selected < 0) {
      this.board.focusDigit(digit);
      this.render();
      return;
    }
    if (this.game.isGiven(this.game.selected)) {
      toast('That cell is a given clue');
      return;
    }
    if (this.classic) {
      // The deliberate gesture does the opposite of the NOTES switch, so
      // the other kind of mark is always one hold away.
      this.classicTap(digit, !this.notesMode);
      return;
    }
    const tidied = this.game.forceDigit(this.game.selected, digit, this.ctx.settings);
    if (tidied > 0) toast(`Removed ${digit} from ${tidied} cell${tidied === 1 ? '' : 's'}`);
    this.afterMove();
  }

  private tapClear(): void {
    if (this.ctx.settings.clearNeedsLongClick) {
      toast('Hold CLEAR, or double-tap it, to empty a cell');
      return;
    }
    this.doClear();
  }

  private doClear(): void {
    if (this.game.selected < 0) return;
    this.game.clearCell(this.game.selected);
    this.afterMove();
  }

  /**
   * Start this puzzle again, whether it is half played or already solved.
   *
   * After a win the screen is a finished one: the clock stopped, the save
   * cleared, the fireworks possibly still going. All of that has to be put
   * back or the restarted puzzle runs with a dead clock, saves nothing, and
   * records a best time of 00:00 the moment it is solved again. The save is
   * written here and not in 400 ms, because restarting and leaving at once is
   * exactly the case that used to bring the old entries back.
   */
  private doRestart(): void {
    this.stopFireworks?.();
    this.stopFireworks = null;
    // There is no finished board any more: this is the same board, empty.
    if (this.ctx.finishedBoard === this.game) this.ctx.finishedBoard = null;
    this.game.restart();
    this.board.spotlight([]);
    this.board.focusDigit(0);
    this.recentTaps.length = 0;
    this.render();
    this.start();
    this.scheduleSave();
    this.flushSave();
  }

  private doCheck(): void {
    const wrong = this.game.check();
    this.render();
    this.scheduleSave();
    if (wrong === 0) {
      toast('No mistakes so far');
      return;
    }
    // Knowing a digit is wrong is only half of it — everything built on top of
    // it is suspect too, and undoing by hand means guessing how far back to go.
    this.offerRewind(`${wrong} wrong ${wrong === 1 ? 'entry' : 'entries'}`);
  }

  /** Offer to wind the board back to before the first wrong entry. */
  private offerRewind(title: string): void {
    if (!this.game.canUndo()) {
      toast(`${title}: no history to wind back`);
      return;
    }
    openOverlay((close) => {
      const rewind = el('button', { class: 'btn primary' }, 'Rewind');
      rewind.addEventListener('click', () => {
        close();
        this.doRewind();
      });
      const stay = el('button', { class: 'btn' }, 'Leave it');
      stay.addEventListener('click', close);
      return el(
        'div',
        { class: 'panel' },
        el('h2', {}, title),
        el(
          'p',
          {},
          'Rewind takes the board back to the last position where everything was still right, ' +
            'undoing whatever was built on the mistake. Redo puts it all back if you change your mind.',
        ),
        el('div', { class: 'panel-footer two' }, stay, rewind),
      );
    });
  }

  private doRewind(): void {
    const steps = this.game.rewindToLastCorrect();
    this.board.spotlight([]);
    this.recentTaps.length = 0;
    this.render();
    this.scheduleSave();
    toast(
      steps === 0
        ? 'Nothing wrong to wind back'
        : `Wound back ${steps} move${steps === 1 ? '' : 's'}`,
    );
  }

  /**
   * Explains the next step rather than silently filling a digit: which
   * technique applies, where, and what it gives you. Filling is offered
   * second, so a hint can teach instead of just advancing the grid.
   */
  private doHint(): void {
    /*
     * A wrong digit on the board poisons everything that follows from it. The
     * solver reasons from the entries, so with a mistake among them it will
     * name a cell and a digit with every appearance of certainty and be wrong
     * — on 4 boards in 46 tried. The mistake is the thing worth saying.
     */
    const wrong = this.game.wrongCount();
    if (wrong > 0) {
      toast(
        wrong === 1
          ? 'One entry is wrong. Check shows which one.'
          : `${wrong} entries are wrong. Check shows which ones.`,
      );
      return;
    }

    const offer = this.game.hint();
    if (offer === null) {
      // Nothing left to deduce: either it is finished, or plain logic has run
      // out on a board that is right as far as it goes.
      toast(this.game.isSolved() ? 'Solved' : 'No further step from plain logic here');
      return;
    }
    const answer = offer.kind === 'step' ? offer.hint : offer;
    const { title, answer: says, why } = hintText(offer, this.game.geometry.names);

    /*
     * The cells the reason speaks of, and the one it settles. A fish names
     * eight cells or more, so the list in the panel is capped; the board
     * marks them all.
     */
    const marks = [
      ...new Set([answer.cell, ...(offer.kind === 'step' ? offer.hint.first.cells : [])]),
    ];
    this.board.spotlight(marks);
    this.render();
    const focus = marks.slice(0, 12);
    const extra = marks.length - focus.length;
    let panel!: HTMLElement;
    let letGo = (): void => undefined;

    openOverlay((close) => {
      const fill = el('button', { class: 'btn primary' }, 'Fill it in');
      fill.addEventListener('click', () => {
        close();
        this.board.spotlight([]);
        this.game.hints++;
        this.game.forceDigit(answer.cell, answer.digit, this.ctx.settings);
        this.game.selected = answer.cell;
        this.afterMove();
      });
      const dismiss = el('button', { class: 'btn' }, 'Just show me');
      dismiss.addEventListener('click', () => {
        close();
        this.game.selected = answer.cell;
        this.render();
      });
      panel = el(
        'div',
        { class: 'panel hint' },
        el('h2', {}, title),
        el('p', { class: 'summary' }, says),
        el('p', {}, why),
        el(
          'p',
          { class: 'summary' },
          `Highlighted: ${focus.map(cellName).join(', ')}${extra > 0 ? ` and ${extra} more` : ''}`,
        ),
        el('div', { class: 'panel-footer two' }, dismiss, fill),
      );
      return panel;
    }, { overlayClass: 'hint-sheet', onClosed: () => letGo() });
    // Not on the cells it is about, whatever the window does while it is open.
    letGo = keepClear(panel.parentElement as HTMLElement, panel, {
      board: this.board.root,
      buttons: this.root.querySelector('.controls') as HTMLElement,
      spots: this.board.nodesOf(focus),
      widest: 480,
    });
  }

  /**
   * A link to this exact puzzle. Nothing of the grid travels — the id
   * reproduces it, so the link stays short and works on any device.
   */
  private shareLink(): void {
    const link = puzzleLink(this.game.id);
    const share = navigator.share?.bind(navigator);
    if (share) {
      void share({
        title: `${variantLabel(this.game.puzzle.variants)} ${formatPuzzleId(this.game.id)}`,
        url: link,
      }).catch(() => undefined);
      return;
    }
    void navigator.clipboard
      ?.writeText(link)
      .then(() => toast('Link copied'))
      .catch(() => this.showLink(link));
  }

  /** Fallback when neither sharing nor the clipboard is available. */
  private showLink(link: string): void {
    openOverlay((close) => {
      const field = el('input', { type: 'text', value: link, readonly: true, class: 'link-box' });
      const done = el('button', { class: 'btn wide' }, 'Close');
      done.addEventListener('click', close);
      queueMicrotask(() => field.select());
      return el(
        'div',
        { class: 'panel' },
        el('h2', {}, `Puzzle ${formatPuzzleId(this.game.id)}`),
        field,
        el('div', { class: 'panel-footer' }, done),
      );
    });
  }

  private doFillCandidates(): void {
    const filled = this.game.fillAllCandidates();
    if (filled === -1) {
      toast('The grid contradicts itself, so an entry must be wrong. Try Check.');
      return;
    }
    toast(filled > 0 ? `Pencilled ${filled} cells` : 'Candidates already up to date');
    this.render();
    this.scheduleSave();
  }

  /**
   * Flagged as you go, for a relaxed game. Check stays the deliberate, counted
   * version for anyone who would rather find their own mistakes.
   *
   * Wherever the board changes, because the flags belong to the board as it
   * stands: set only after a move forward, they stayed on cells that undo had
   * emptied and missed a mistake that redo put back.
   */
  private flagAsYouGo(): void {
    if (this.ctx.settings.instantCheck) this.game.flagMistakes();
  }

  private doUndo(): void {
    // A solved puzzle is done with. Winding it back would clear `completed`,
    // which puts the save back and offers the puzzle under Resume while the
    // history still has it finished.
    if (this.game.completed) return;
    if (!this.game.undo()) {
      toast('Nothing to undo');
      return;
    }
    this.board.spotlight([]);
    this.recentTaps.length = 0;
    this.flagAsYouGo();
    this.render();
    this.scheduleSave();
  }

  private doRedo(): void {
    if (this.game.completed) return;
    if (!this.game.redo()) {
      toast('Nothing to redo');
      return;
    }
    this.board.spotlight([]);
    this.recentTaps.length = 0;
    this.flagAsYouGo();
    this.render();
    this.scheduleSave();
    if (!this.game.completed && this.game.isSolved()) this.win();
  }

  // --------------------------------------------------------------- lifecycle

  private afterMove(): void {
    // A hint's spotlight describes a position; any change to the board
    // outdates it. Undo and redo below do the same.
    this.board.spotlight([]);
    this.flagAsYouGo();
    this.render();
    this.scheduleSave();
    if (!this.game.completed && this.game.isSolved()) this.win();
  }

  private win(): void {
    this.game.completed = true;
    /*
     * The clock stops; the screen must not. Letting the lock go here starts the
     * phone's idle timeout at the exact moment a panel appears that is meant to
     * be read — and a phone that has dimmed does not simply come back on a
     * touch: the touch that wakes it is spent waking it, and never reaches the
     * button under the finger. Held until the panel goes.
     */
    this.stop({ awake: this.ctx.settings.keepAwake });
    const ms = this.game.elapsedMs;
    const now = Date.now();
    // Before the history, which a better time would move the date in: today is
    // a day with a puzzle solved whether or not it was the fastest one.
    rememberDay(now);
    this.ctx.history = reviseHistory((history) =>
      markFinished(history, this.game.id, ms, this.game.hints, this.game.checks, now),
    );
    clearSaveFor(this.game.id);
    // Kept to be looked at again, in memory and nowhere else, until another
    // puzzle is on the screen. The grid you have just finished is worth more
    // than one glance, and a stray press on Menu used to cost it for good.
    this.ctx.finishedBoard = this.game;
    this.render();

    let panel: HTMLElement | null = null;
    openOverlay((close) => {
      const again = el('button', { class: 'btn primary' }, 'Next puzzle');
      again.addEventListener('click', () => {
        close();
        this.ctx.playRandom(this.game.id.variants, this.game.puzzle.difficulty as Level);
      });
      const menu = el('button', { class: 'btn' }, 'Main menu');
      menu.addEventListener('click', () => {
        close();
        this.ctx.goMenu();
      });
      panel = el(
        'div',
        { class: 'panel won' },
        el('h2', {}, `${variantLabel(this.game.puzzle.variants)} ${formatPuzzleId(this.game.id)} solved`),
        el('div', { class: 'time' }, formatTime(ms)),
        el(
          'p',
          { class: 'summary' },
          `${LEVEL_NAMES[this.game.puzzle.difficulty as Level]} · ` +
            `${this.game.hints} hint${this.game.hints === 1 ? '' : 's'}, ` +
            `${this.game.checks} check${this.game.checks === 1 ? '' : 's'}`,
        ),
        this.techniqueReport(),
        el('div', { class: 'actions' }, menu, again),
      );
      // Low on the screen and over a clear backdrop: the grid you have just
      // finished is worth a look, and dimming it to announce that you finished
      // it hides the one thing you want to see.
      return panel;
    }, {
      overlayClass: 'bottom-sheet undimmed',
      // The box opens the moment the last digit lands, so a tap beside it waits
      // rather than closing it unread. Main menu and Next puzzle answer the
      // first press, as they always have: the second of two taps on the last
      // digit is swallowed by the kit, which counts the screen as changed when
      // a panel opens.
      readFirst: true,
      // Whichever way it went — a button, the backdrop, the back gesture — the
      // reading is over. A puzzle started from here takes the lock back.
      onClosed: () => {
        keepScreenAwake(false);
        this.stopFireworks?.();
        this.stopFireworks = null;
      },
    });

    /*
     * The show stands on the Solved panel: the dojo along its top edge, the
     * fireworks above it over the board you have just finished. Only ever here,
     * where a puzzle has just been solved — opening a solved one again goes
     * nowhere near this. A device that asks for less motion gets none, which
     * the kit's own file sees to.
     */
    if (panel) this.stopFireworks = fireworks({ above: panel });
  }

  /**
   * What the puzzle actually asked of you. The solver already knows which
   * techniques the grid needs — it is worked out for every hint — and naming
   * the hardest one is how a level stops being a number and starts meaning
   * something.
   */
  private techniqueReport(): HTMLElement | null {
    const trace = this.game.solveTrace();
    if (trace.length === 0) return null;

    const hardest = trace[0];
    // Everything at the top difficulty, not just the first: two techniques of
    // equal standing both deserve the credit.
    const peers = trace.filter((t) => t.difficulty === hardest.difficulty);
    const names = peers.map((t) => describeTechnique(t.technique).toLowerCase());
    const steps = peers.reduce((n, t) => n + t.count, 0);

    return el(
      'p',
      { class: 'summary techniques' },
      `Hardest step: ${names.join(' and ')}, needed ${steps} time${steps === 1 ? '' : 's'}, ` +
        `out of ${trace.reduce((n, t) => n + t.count, 0)} deductions in all.`,
    );
  }

  private scheduleSave(): void {
    this.changed = true;
    if (this.saveTimer !== undefined) return;
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = undefined;
      this.writeSave();
    }, 400);
  }

  /**
   * Write a waiting save now. The page can go without warning — a phone
   * reclaiming a backgrounded app, the reload offered when a new version
   * lands, a closed tab — and the last move must not be sitting in a timer
   * when it does.
   */
  flushSave({ park = false } = {}): void {
    if (this.saveTimer !== undefined) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }
    this.writeSave(park);
  }

  /**
   * `park` is the pause, which puts an untouched puzzle down for the first
   * time, so that a game picked up and left standing keeps its place in the
   * unfinished list. Every other way out writes only the clock of a board
   * nothing has been entered on: a puzzle merely opened and left again takes
   * no number out of the pool.
   */
  private writeSave(park = false): void {
    // A finished puzzle keeps no save; the win cleared it deliberately.
    if (this.game.completed) return;
    const now = Date.now();

    if (!this.changed) {
      /*
       * Nothing has been entered here since this copy last read or wrote the
       * game, so only the clock can have moved on. Leaving used to put the
       * puzzle down with the time it had at the last write, so a game left a
       * few minutes later came back short; and writing the whole board would
       * take away whatever another copy has entered meanwhile, since
       * `saveClock` writes the time only over the same position and only when
       * it is higher.
       */
      const first = park && this.seenAt === 0 && loadSaveFor(this.game.id) === null;
      if (!first) {
        const at = saveClock(this.game, now);
        if (at !== null) this.seenAt = at;
        return;
      }
      /*
       * A pause, and nothing of this puzzle is stored at all, by this copy or
       * any other: putting the opening position down takes nothing away.
       */
    }

    /*
     * The puzzle enters the history with its first save, not when it opens.
     * Opening one and leaving without an entry used to take the number out of
     * the pool for good and leave a row in the unfinished list with nothing
     * behind it.
     */
    if (this.ctx.history[formatPuzzleId(this.game.id)] === undefined) {
      this.ctx.history = reviseHistory((history) => markStarted(history, this.game.id));
    }

    const written = saveGame({
      id: this.game.id,
      puzzle: this.game.puzzle,
      values: this.game.values,
      pencils: this.game.pencils,
      elapsedMs: this.game.elapsedMs,
      hints: this.game.hints,
      checks: this.game.checks,
      // Undo and redo travel with the save; only finishing throws them away.
      ...this.game.exportHistory(),
    }, now);
    /*
     * Only a stamp that was really written is noted. Storage can be full, and
     * a copy that took the new stamp anyway would read the older game it had
     * failed to replace as one from another copy and put it over this board.
     */
    if (written.at !== null) {
      this.seenAt = written.at;
      this.changed = false;
    }
    const dropped = written.dropped;
    if (dropped.length > 0) {
      toast(
        `Only ${SAVES_KEPT} unfinished games are kept. The oldest, ${dropped.join(' and ')}, was removed.`,
        // A game of theirs is gone: long enough to read which one.
        6000,
      );
    }
  }

  /**
   * Take in the game as another copy left it, before anybody can go on playing
   * in this one: the installed app beside a forgotten browser tab, or two
   * windows side by side. Called when the page is shown again and when the
   * stored game changes under it.
   *
   * It reads and never writes. A copy that answered by writing would set the
   * other copy off in the same way, and the two would answer each other for
   * ever.
   */
  catchUp(): void {
    // A finished board takes nothing in and writes nothing.
    if (this.game.completed) return;
    const saved = loadSaveFor(this.game.id);
    /*
     * Solved or thrown away in the other copy. The board stays as it is, and
     * nothing is written until something is entered here: a board written back
     * now would put a finished puzzle under the unfinished games again.
     */
    if (saved === null) return;
    const at = saved.savedAt ?? 0;
    // This copy's own last word, still standing.
    if (at === this.seenAt) return;
    // A change of its own that is not written yet wins, and is written.
    if (this.changed) {
      this.flushSave();
      return;
    }
    this.seenAt = at;

    const same = (a: number[], b: number[]): boolean => a.every((v, i) => v === b[i]);
    if (same(saved.values, this.game.values) && same(saved.pencils, this.game.pencils)) {
      // The same position: only the clock, and only if it has gone further.
      if (saved.elapsedMs > this.game.elapsedMs) {
        this.game.elapsedMs = saved.elapsedMs;
        this.updateTimer();
      }
      return;
    }

    // Board, marks, time, hints, checks and undo, as resuming it would.
    this.game.adopt(saved);
    this.board.spotlight([]);
    this.recentTaps.length = 0;
    this.render();
  }

  start(): void {
    this.lastTick = performance.now();
    /*
     * A board kept from a win is there to be looked at: its clock stopped
     * where the puzzle was solved, and nothing on it asks for the screen to be
     * held awake. A live win keeps the lock a while longer, but that is the
     * panel's doing, in `win` below.
     */
    if (this.game.completed) return;
    if (this.ticker === undefined) {
      this.ticker = window.setInterval(() => this.tick(), 250);
    }
    // Studying a grid looks like idling to a phone, which then dims and locks.
    keepScreenAwake(this.ctx.settings.keepAwake);
  }

  /**
   * Stops the clock, and lets the screen go with it — unless the caller still
   * has something on screen worth reading, which the win panel does.
   */
  stop({ awake = false } = {}): void {
    if (this.ticker !== undefined) {
      clearInterval(this.ticker);
      this.ticker = undefined;
    }
    if (!awake) keepScreenAwake(false);
  }

  private tick(): void {
    const now = performance.now();
    if (!this.paused && !this.game.completed) {
      this.game.elapsedMs += now - this.lastTick;
      this.updateTimer();
    }
    this.lastTick = now;
  }

  /** Pause on demand, and whenever the tab goes to the background. */
  pause(): void {
    if (this.paused || this.game.completed) return;
    this.paused = true;
    /*
     * Written now, not in four hundred milliseconds. A phone stops a page as
     * soon as another is in front of it, and the timer went with it: it ran on
     * when the page was shown again, perhaps a day later, and put the entries
     * it was holding over whatever had been played in the other copy since.
     */
    this.flushSave();
    // Put down mid-puzzle: let the screen behave normally again.
    keepScreenAwake(false);

    const node = el(
      'div',
      { class: 'paused' },
      el(
        'div',
        {},
        el('h2', {}, 'PAUSED'),
        el('p', {}, 'Hold to continue, or press Escape.'),
      ),
    );
    this.pauseNode = node;
    bindTap(node, { onTap: () => toast('Hold to continue'), onLong: () => this.resume() });
    document.body.append(node);
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.lastTick = performance.now();
    keepScreenAwake(this.ctx.settings.keepAwake);
    this.pauseNode?.remove();
    this.pauseNode = null;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /** A board that has been solved: on screen to be read, not played. */
  get isFinished(): boolean {
    return this.game.completed;
  }

  /** Which puzzle is open, so a change to its stored game can be spotted. */
  get puzzleId(): PuzzleId {
    return this.game.id;
  }

  destroy(): void {
    this.stopFireworks?.();
    this.stopFireworks = null;
    this.stop();
    this.pauseNode?.remove();
    // Leaving the screen is as final as closing the page, for this game.
    this.flushSave();
  }

  // ---------------------------------------------------------------- rendering

  private updateTimer(): void {
    if (this.ctx.settings.showTimer) {
      this.timerBox.textContent = formatTime(this.game.elapsedMs);
      return;
    }
    // A clock face rather than blanked-out digits, so the box still says what
    // it is. Only built once, not on every tick.
    if (!this.timerBox.querySelector('svg')) {
      clear(this.timerBox);
      this.timerBox.append(clockIcon(21));
    }
  }

  render(): void {
    this.board.render();
    this.updateTimer();
    // Dead once the puzzle is solved, and shown to be: the guards in doUndo
    // and doRedo would otherwise leave two buttons that answer to nothing.
    this.undoBtn.disabled = this.game.completed || !this.game.canUndo();
    this.redoBtn.disabled = this.game.completed || !this.game.canRedo();

    // The NOTES switch belongs to the classic style; gestures never see it.
    this.notesBtn.hidden = !this.classic;
    if (!this.classic) this.notesMode = false;
    this.notesBtn.classList.toggle('on', this.notesMode);
    this.notesBtn.setAttribute('aria-pressed', String(this.notesMode));

    for (let d = 1; d <= 9; d++) {
      const key = this.keys.get(d);
      if (!key) continue;
      const used = this.game.countOf(d);
      const left = 9 - used;
      key.classList.toggle('done', used >= 9);
      const badge = key.querySelector('.count');
      if (badge) badge.textContent = used >= 9 ? '' : String(left);
      key.setAttribute('aria-label', left > 0 ? `Digit ${d}, ${left} left` : `Digit ${d}, all placed`);
    }

  }

  // ------------------------------------------------------------------- menus

  private openMenu(): void {
    openActionMenu('Menu', [
      { label: 'Rewind to before a mistake', run: () => {
        if (this.game.wrongCount() === 0) toast('Nothing wrong on the board');
        else this.offerRewind('Rewind');
      } },
      { label: 'Share this puzzle', run: () => this.shareLink() },
      { label: 'Pause', run: () => this.pause() },
      { label: 'Settings', run: () => this.ctx.openSettings() },
      {
        label: 'Stats',
        // With the puzzle, so that leaving Stats comes back to it.
        run: () => this.ctx.goStats(this.game.puzzle.difficulty as Level, this.game.id),
      },
      { label: 'Help', run: () => this.ctx.openHelp() },
      { label: 'Main menu', run: () => { this.stop(); this.ctx.goMenu(); } },
    ]);
  }

  // ---------------------------------------------------------------- keyboard

  handleKey(e: KeyboardEvent): void {
    if (document.querySelector('.overlay')) return;
    if (this.paused) {
      if (e.key === 'Escape') this.resume();
      return;
    }

    const sel = this.game.selected;
    // Compared in lower case throughout, so Caps Lock changes nothing.
    const letter = e.key.toLowerCase();

    /*
     * A key held with Ctrl, Cmd or Alt belongs to the browser, not to us.
     * Ctrl+C is copy, and it used to spend one of the puzzle's checks. Undo
     * and redo are the exception: every program on the machine has them here.
     */
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if (e.altKey) return;
      if (letter === 'z') {
        if (e.shiftKey) this.doRedo();
        else this.doUndo();
        e.preventDefault();
      } else if (letter === 'y') {
        this.doRedo();
        e.preventDefault();
      }
      return;
    }

    /*
     * Which digit a key stands for, and whether Shift is held with it, are the
     * kit's to say: the character a key produces with Shift depends on the
     * country, and on the number pad Windows hides the Shift altogether and
     * sends an arrow instead. Both are the same question in every game.
     */
    const pressed = digitKey(e);
    if (pressed !== null) {
      // A key held down repeats; one press is one move.
      if (e.repeat) return;
      if (pressed.shift) this.forceDigit(pressed.digit);
      else this.tapDigit(pressed.digit);
      e.preventDefault();
      return;
    }

    switch (letter) {
      case 'z':
      case 'u':
        if (e.shiftKey) this.doRedo();
        else this.doUndo();
        return;
      case 'y':
        this.doRedo();
        return;
      case 'h':
        if (e.repeat) return;
        // The guard the Hint button has, on the key as well: with the hold
        // setting on, the plain key says how to ask rather than asking.
        if (this.ctx.settings.hintNeedsLongClick && !e.shiftKey) toast('Hint needs Shift+H.');
        else this.doHint();
        return;
      case 'c':
        if (e.repeat) return;
        this.doCheck();
        return;
      case 'm':
        this.doFillCandidates();
        return;
      case 'n':
        if (this.classic) this.toggleNotes();
        return;
      default:
        break;
    }

    switch (e.key) {
      case 'Backspace':
      case 'Delete':
      case '0':
        this.doClear();
        break;
      case 'ArrowUp':
      case 'ArrowDown':
      case 'ArrowLeft':
      case 'ArrowRight': {
        const r = sel < 0 ? 0 : rowOf(sel);
        const c = sel < 0 ? 0 : colOf(sel);
        const dr = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        const dc = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
        const nr = Math.min(8, Math.max(0, r + dr));
        const nc = Math.min(8, Math.max(0, c + dc));
        this.game.selected = sel < 0 ? 0 : nr * 9 + nc;
        this.render();
        e.preventDefault();
        break;
      }
      case 'Escape':
        this.pause();
        break;
      default:
        break;
    }
  }
}

import './kit/updates.css';
import './style.css';
import './styles/responsive.css';
import type { Level, PuzzleId, Variants } from './core/types.ts';
import { formatPuzzleId, parseVariantCode, variantCode, variantLabel } from './core/types.ts';
import { callOff, getPuzzle, prepare } from './game/generate.ts';
import { registerServiceWorker } from './kit/updates.ts';
import { keepScreenAwake } from './kit/wakelock.ts';
import { applyBackground } from './game/backgrounds.ts';
import type { Relocation } from './game/relocate.ts';
import { leaveIfOldAddress, takeDelivery } from './game/relocate.ts';
import { Game } from './game/state.ts';
import {
  POOL_SIZE,
  clearPuzzleLink,
  exportBackup,
  linkedPuzzle,
  loadHistory,
  loadSaveFor,
  loadSettings,
  mergeBackup,
  saveKeyFor,
  saveSettings,
  storedMark,
  unplayedNumbers,
} from './game/storage.ts';
import type { History, SavedGame, Settings, Theme } from './game/storage.ts';
import { clear, el, many } from './kit/dom.ts';
import { showTheme, start } from './kit/page.ts';
import { askToKeep, whenNotStored } from './kit/stored.ts';
import { buildMenu } from './ui/menu.ts';
import { paintThemeToggles } from './ui/theme-toggle.ts';
import { openHelp } from './ui/help.ts';
import {
  closeTopOverlay,
  onOverlayClose,
  onOverlayOpen,
  openOverlay,
  overlaysOpen,
  toast,
} from './ui/overlay.ts';
import { PlayScreen } from './ui/play.ts';
import { expectSecondTap } from './ui/pointer.ts';
import { openSettings } from './ui/settings.ts';
import { buildStats } from './ui/stats.ts';
import type { AppContext } from './ui/app-context.ts';
import { openFirstGameTutorial } from './ui/tutorial.ts';

/**
 * The browser chrome colour for each theme: the page's own background, so the
 * bar above the game is the same colour as the game. These were a shade off
 * in day and night, which on a phone shows as a seam across the top.
 * Kept in step with --bg in style.css.
 */
const THEME_COLOUR: Record<Theme, string> = {
  night: '#111c2b',
  day: '#f4efe5',
  contrast: '#000000',
};

class App implements AppContext {
  settings: Settings = loadSettings();
  history: History = loadHistory();
  readonly poolSize = POOL_SIZE;

  private root: HTMLElement;
  private play: PlayScreen | null = null;

  /**
   * The board of the last puzzle that was finished, kept so it can be looked
   * at again. Until now the finished grid went the moment anything else was on
   * the screen: from the box to Stats and back gave an empty board with the
   * clock at zero, and from the main page there was no way back to it at all.
   *
   * Memory only. The saves, the history, Stats, the backup and the links are
   * untouched by it, and loading the page afresh loses it.
   */
  finishedBoard: Game | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.applyTheme();
    this.applyKeypadSide();
    applyBackground(this.settings);

    this.guardBackButton();
    document.addEventListener('keydown', (e) => this.play?.handleKey(e));
    /*
     * A page the phone has put behind another is stopped where it stands, and
     * a save still waiting in a timer is stopped with it: it ran on when the
     * page came back, perhaps a day later, and wrote entries that were already
     * old over newer ones. Nothing that writes is left waiting here.
     *
     * Coming back is the other half: another copy of the game may have been
     * played in meanwhile, and this one takes it in before the player can go
     * on in a board that is behind. The pause screen stays up while it does.
     */
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.play?.pause();
        this.play?.flushSave();
        return;
      }
      this.play?.catchUp();
      this.redrawMenu();
    });
    window.addEventListener('pageshow', () => {
      this.play?.catchUp();
      this.redrawMenu();
    });
    /*
     * And two windows side by side, where neither is ever hidden: the browser
     * tells the other windows itself when a key changes, and this game's own
     * save is the one worth listening for.
     */
    window.addEventListener('storage', (e) => {
      if (e.key === null) return;
      const open = this.play;
      if (open !== null && e.key === saveKeyFor(open.puzzleId)) open.catchUp();
      this.redrawMenu();
    });
    /*
     * The page can go without warning — a phone reclaiming a backgrounded
     * app, the reload offered when a new version lands, a tab closed
     * mid-puzzle — and the last move must not be sitting in a save timer
     * when it does. `pagehide` is the one event a phone reliably sends.
     */
    window.addEventListener('pagehide', () => this.play?.flushSave());

    /*
     * ?v=S / ?v=XJ preselects a variant mix — it is how the dandoku.com
     * cards can offer "Classic Sudoku" and "Sudoku Variants" as different
     * doors into the same app.
     */
    const askedMix = new URLSearchParams(window.location.search).get('v');
    if (askedMix !== null) {
      const mix = parseVariantCode(askedMix.trim().toUpperCase());
      if (mix !== null) {
        this.settings.variants = mix;
        saveSettings(this.settings);
      }
    }

    // A shared link names a puzzle outright; honour it instead of the menu.
    const linked = linkedPuzzle();
    clearPuzzleLink();

    if (linked === null) this.goMenu();
    else {
      this.goMenu();
      this.playPuzzle(linked);
    }
  }

  /**
   * Installed as a PWA there is no browser chrome, so the phone's back gesture
   * is the only back there is — and by default it leaves the app entirely,
   * mid-puzzle. One history entry is kept while anything other than the bare
   * menu is on screen, and going back spends it: the top panel closes, or the
   * menu comes back. Only from the bare menu does back leave.
   *
   * "While", not "since": the entry is let go the moment it stops being wanted,
   * however that happened. A panel closed by its own Back button used to leave
   * the entry standing, and the press that should have left the app was spent
   * redrawing the menu over itself — no visible answer to the press, so it read
   * as the app refusing to close until you pressed again.
   */
  private guarded = false;

  /**
   * A back() this app asked for itself, to spend the entry it was holding. The
   * popstate it causes is not somebody pressing back, and must not be read as
   * one.
   */
  private spending = false;

  /** The bare menu wants no entry; every other screen does. */
  private onMenu = false;

  private guardBackButton(): void {
    onOverlayOpen(() => this.armBack());
    onOverlayClose(() => this.syncGuard());
    window.addEventListener('popstate', () => {
      // Our own doing, and already acted on before it was asked for.
      if (this.spending) {
        this.spending = false;
        return;
      }
      if (closeTopOverlay()) {
        // The panel took the press. Whether another entry is wanted for what is
        // underneath depends on what that is, and the close hook has just asked.
        this.guarded = false;
        return;
      }
      if (!this.guarded) return;
      // The press spent the entry; the menu wants none, so nothing to settle.
      this.guarded = false;
      this.leaveStats();
    });
  }

  private armBack(): void {
    if (this.guarded) return;
    // Whatever became of the last back() we asked for, this is a fresh entry
    // and the next popstate belongs to whoever presses back — a browser that
    // quietly refused that back cannot leave the flag standing and swallow it.
    this.spending = false;
    history.pushState({ sv: 'back' }, '');
    this.guarded = true;
  }

  private guardWanted(): boolean {
    return !this.onMenu || overlaysOpen() > 0;
  }

  /**
   * Match the entry we hold to the screen, once the dust has settled.
   *
   * Deferred by a microtask because closing a panel is so often the first half
   * of going somewhere: the picker closes and then opens a puzzle, the win
   * panel closes and then deals the next one. Judged at the moment of the close
   * every one of those would spend the entry and immediately push another —
   * and since back() only takes effect on the next turn of the loop, the pop
   * would land on the entry we had just pushed and quietly take it away.
   */
  private syncQueued = false;
  private syncGuard(): void {
    if (this.syncQueued) return;
    this.syncQueued = true;
    queueMicrotask(() => {
      this.syncQueued = false;
      if (this.guardWanted()) this.armBack();
      else if (this.guarded) {
        this.guarded = false;
        this.spending = true;
        history.back();
      }
    });
  }

  /**
   * The one way the theme changes, whether from the moon on the bar or the
   * Theme row in Settings. So the dark theme the moon returns to is remembered
   * however it was chosen, every toggle on screen is repainted even when what
   * changed it was the panel sitting over it, and the choice is marked as a
   * choice: without `themeChosen`, `loadSettings` reads a stored theme as
   * nothing but an old default and hands back Day at the next visit.
   */
  setTheme(theme: Theme): void {
    this.settings.theme = theme;
    if (theme !== 'day') this.settings.darkTheme = theme;
    this.settings.themeChosen = true;
    saveSettings(this.settings);
    this.applyTheme();
    paintThemeToggles(this.settings);
  }

  applyTheme(): void {
    showTheme(this.settings.theme, THEME_COLOUR[this.settings.theme]);
  }

  /** Only worth holding while a puzzle is open and running. */
  applyWakeLock(): void {
    const playing = this.play !== null && !this.play.isPaused && !this.play.isFinished;
    keepScreenAwake(this.settings.keepAwake && playing);
  }

  /** The chosen background sits behind every screen. */
  applyBackground(): void {
    applyBackground(this.settings);
  }

  /**
   * Both keypad settings, read off the root so no screen has to be rebuilt:
   * `keypad` is which way round the numbers and the tools are under the board,
   * `beside` is the side of the board the keypad stands on when it is next to
   * it.
   */
  applyKeypadSide(): void {
    document.documentElement.dataset.keypad = this.settings.keypadSide;
    document.documentElement.dataset.beside = this.settings.landscapeSide;
  }

  /**
   * What the main page on screen was drawn from, so that a change made in
   * another copy of the game can be spotted.
   */
  private menuMark = '';

  /**
   * The main page again, where the games behind it are no longer the ones it
   * was drawn from. A page left open went on offering "Resume S1-89" for a
   * puzzle that had been solved in another copy, and pressing it did nothing.
   *
   * Only the bare page: a panel over it owns the screen, and the wait while a
   * puzzle is being made is such a panel. The board kept from a win is held in
   * memory, so it comes back with the page. A page somebody has scrolled stays
   * where they left it.
   */
  private redrawMenu(): void {
    if (!this.onMenu || overlaysOpen() > 0) return;
    const mark = storedMark();
    if (mark === this.menuMark) return;
    this.menuMark = mark;
    const down = window.scrollY;
    this.history = loadHistory();
    this.mount(buildMenu(this));
    window.scrollTo(0, down);
  }

  /** Storage was replaced underneath us (an import); start again from it. */
  reload(): void {
    // The games in storage have just been replaced, so the board kept from a
    // win belongs to a history that is no longer there.
    this.finishedBoard = null;
    this.settings = loadSettings();
    this.history = loadHistory();
    this.applyTheme();
    this.applyKeypadSide();
    applyBackground(this.settings);
    this.goMenu();
  }

  refreshBoard(): void {
    this.play?.render();
  }

  private mount(node: HTMLElement): void {
    this.play?.destroy();
    this.play = null;
    clear(this.root);
    this.root.append(node);
  }

  /*
   * The menu is mounted here and now, whoever asked for it, and the entry is
   * settled afterwards. Waiting for a popstate to do the mounting made the
   * button only as reliable as the back() underneath it — and a browser that
   * declines to go back, as an installed PWA sitting on its first entry does,
   * leaves the button looking dead with nothing to show for the press.
   */
  goMenu(): void {
    // Before the page is built, not as it is mounted: the menu reads the
    // saved games while it is being built, and the puzzle's last move is
    // still sitting in its save timer until the screen is destroyed. Leaving
    // within that moment showed a main page with no Resume button for a game
    // that was in storage all along.
    this.play?.flushSave();
    // And then from storage, not from memory: another copy of the game may
    // have finished a puzzle or started one since this one read the list.
    this.history = loadHistory();
    this.menuMark = storedMark();
    const cameHere = !this.onMenu;
    this.onMenu = true;
    this.statsFrom = null;
    this.mount(buildMenu(this));
    this.syncGuard();
    /*
     * A finger that tapped twice left the puzzle, the win box or Stats with the
     * first tap: the second must not deal a puzzle here, which would cost the
     * kept board as well. Not when the page is only drawn again under an open
     * panel or for a change in another copy, or two quick taps on the same
     * switch would count as one.
     */
    if (cameHere) expectSecondTap();
  }

  /**
   * Where Stats was opened from, so that leaving it goes back there.
   *
   * Opened from the menu it is null and Back means the menu, as it always
   * did. Opened from a puzzle, Back used to drop the player on the menu with
   * the puzzle they were in the middle of two taps away.
   */
  private statsFrom: PuzzleId | null = null;

  goStats(level: Level, from?: PuzzleId): void {
    // Stats reads the same list as the menu, and in the same breath.
    this.play?.flushSave();
    this.history = loadHistory();
    this.onMenu = false;
    this.statsFrom = from ?? null;
    this.armBack();
    this.mount(buildStats(this, level, this.statsFrom));
    // Stats always takes the place of another page: the menu or a puzzle.
    expectSecondTap();
  }

  /**
   * Out of Stats, whether by the arrow, the button at its foot or the
   * browser's own Back.
   */
  leaveStats(): void {
    const back = this.statsFrom;
    if (back === null) {
      this.goMenu();
      return;
    }
    this.statsFrom = null;
    // A finished puzzle has no save to open, so asking for it again would
    // deal it afresh. The board that was finished is kept, and goes back up
    // as it stood.
    const kept = this.finishedBoard;
    if (kept !== null && formatPuzzleId(kept.id) === formatPuzzleId(back)) {
      this.startGame(kept);
      return;
    }
    this.playPuzzle(back);
  }

  /** The kept board again, from the button on the main page. */
  showFinished(): void {
    if (this.finishedBoard !== null) this.startGame(this.finishedBoard);
  }

  openHelp(): void {
    openHelp();
  }

  openSettings(): void {
    openSettings(this);
  }

  /**
   * The puzzle prepared while the last one was being played, where it still
   * stands, and a fresh pick where it does not.
   *
   * One number, chosen once. The preparing used to take the lowest unplayed
   * number and the dealing to take one at random, so the puzzle made in
   * advance was almost never the one dealt and the wait came back every time.
   */
  private nextUp: PuzzleId | null = null;

  private pickNext(variants: Variants, level: Level): PuzzleId | null {
    // From storage as well: a puzzle another copy of the game has played
    // since would otherwise be dealt again over that copy's result.
    this.history = loadHistory();
    const pool = unplayedNumbers(this.history, variants, level, this.poolSize);
    if (pool.length === 0) return null;
    const ready = this.nextUp;
    if (
      ready !== null &&
      ready.level === level &&
      variantCode(ready.variants) === variantCode(variants) &&
      pool.includes(ready.number)
    ) {
      return ready;
    }
    return { variants, level, number: pool[Math.floor(Math.random() * pool.length)] };
  }

  /** Choose the one after this, and make it while this one is being played. */
  private prepareNext(id: PuzzleId): void {
    const pool = unplayedNumbers(this.history, id.variants, id.level, this.poolSize).filter(
      (n) => n !== id.number,
    );
    if (pool.length === 0) {
      this.nextUp = null;
      return;
    }
    this.nextUp = {
      variants: id.variants,
      level: id.level,
      number: pool[Math.floor(Math.random() * pool.length)],
    };
    void prepare(this.nextUp);
  }

  playRandom(variants: Variants, level: Level): void {
    const id = this.pickNext(variants, level);
    if (id === null) {
      toast('Every puzzle in this pool has been played. Put some back in Stats.');
      return;
    }
    this.nextUp = null;
    this.playPuzzle(id);
  }

  playPuzzle(id: PuzzleId): void {
    // Every puzzle keeps its own save, so opening one you have played before
    // carries on from where you left it. Restart is there for starting over.
    const saved = loadSaveFor(id);
    if (saved) {
      this.resume(saved);
      return;
    }

    /*
     * A puzzle on the higher belts takes seconds to make, and the wait used to
     * be a panel with no way out: the browser's own Back left the menu on
     * screen and then opened the puzzle anyway, over whatever the player had
     * gone to instead. Cancel, the backdrop, Escape and Back all call it off,
     * and a puzzle nobody is waiting for is dropped when it arrives.
     */
    const close = openOverlay(
      (dismiss) => {
        const cancel = el('button', { class: 'btn wide' }, 'Cancel');
        cancel.addEventListener('click', dismiss);
        return el(
          'div',
          { class: 'panel won' },
          el('div', { class: 'spinner' }),
          el('h2', {}, `Loading ${variantLabel(id.variants)} ${formatPuzzleId(id)}`),
          el('p', { class: 'summary' }, 'Making the puzzle. This can take a while on the higher belts.'),
          el('div', { class: 'panel-footer' }, cancel),
        );
      },
      { onClosed: () => callOff() },
    );

    void getPuzzle(id)
      .then((puzzle) => {
        // Null where the player gave up waiting: the panel has gone already.
        if (puzzle === null) return;
        close();
        this.startGame(new Game(id, puzzle));
        this.prepareNext(id);
      })
      .catch((err: unknown) => {
        close();
        toast(err instanceof Error ? err.message : 'Could not load that puzzle');
      });
  }

  private resume(saved: SavedGame): void {
    const game = new Game(saved.id, saved.puzzle, {
      values: saved.values,
      pencils: saved.pencils,
    });
    game.elapsedMs = saved.elapsedMs;
    game.hints = saved.hints;
    game.checks = saved.checks;
    game.importHistory({ past: saved.past, future: saved.future });
    // Which copy of the stored game this one started from, so that a newer one
    // written by another window can be told apart from its own writing.
    this.startGame(game, saved.savedAt ?? 0);
  }

  private startGame(game: Game, seenAt = 0): void {
    /*
     * The kept board goes when the next puzzle stands on the screen, not when
     * one is asked for: a puzzle called off with Cancel while it was being
     * made would otherwise cost the board for nothing. Showing the kept board
     * again comes through here too, which is why it is only let go for some
     * other game.
     */
    if (game !== this.finishedBoard) this.finishedBoard = null;
    this.onMenu = false;
    this.statsFrom = null;
    this.armBack();
    this.play?.destroy();
    clear(this.root);
    const screen = new PlayScreen(this, game, seenAt);
    this.play = screen;
    this.root.append(screen.root);
    // The board is under the finger now, wherever the tap that asked for it was.
    expectSecondTap();
    // Nobody needs the first-game walkthrough over a puzzle already solved.
    if (!game.completed) openFirstGameTutorial();
  }
}

/**
 * This game grew up at its own GitHub Pages address and lives at dandoku.com
 * now, so the old address sends players on, carrying whatever they have:
 * storage is kept per address, so a bare redirect would strand every
 * unfinished game at an address they could no longer reach. Nothing is
 * deleted there, and what arrives here is merged rather than imposed, so
 * arriving a second time with older games cannot undo newer progress.
 */
const MOVED: Relocation = {
  from: 'thrd-gh.github.io',
  to: 'https://dandoku.com/sudoku/',
  pack: exportBackup,
  arrive: (carried) => {
    delivered = describe(mergeBackup(carried));
  },
  onBadLink: (message) => {
    delivered = message;
  },
};

/** Held until the app is built, since a toast needs a page to sit on. */
let delivered = '';

function describe(brought: { history: number; saves: number; settings: boolean }): string {
  const { history, saves, settings } = brought;
  const came = 'over from the old address';
  if (saves > 0 && history > 0) {
    return `Brought ${many(saves, 'unfinished game')} and ${many(history, 'puzzle')} of history ${came}.`;
  }
  if (saves > 0) return `Brought ${many(saves, 'unfinished game')} ${came}.`;
  if (history > 0) return `Brought ${many(history, 'puzzle')} of history ${came}.`;
  if (settings) return `Your settings came ${came}.`;
  return '';
}

async function boot(): Promise<void> {
  const host = document.querySelector<HTMLElement>('#app');
  if (host === null) return;

  // A browser that will not store anything lets the game play on, and says so
  // rather than losing the player's puzzle without a word. Asked once at the
  // start: the browser decides by itself, and may say yes next month.
  whenNotStored((words) => toast(words, 8000));
  askToKeep();

  // Before the app is built, because the app reads storage as it is built and
  // the menu would otherwise be drawn from what was here without them.
  await takeDelivery(MOVED);

  /*
   * And then, if this is the old address, on to the new one — settled before
   * the game is built rather than after it. The game pushes a history entry of
   * its own the moment it opens a puzzle from ?p=, and a replace after that
   * would replace that entry instead of the one the player arrived on, leaving
   * the old address in the history for Back to land on and be sent forward
   * from again. On any other host this answers at once, so nothing waits; on
   * the old address the wait is bounded and an address that cannot be reached
   * leaves the game to open as usual.
   */
  if ((await leaveIfOldAddress(MOVED)) === 'leaving') return;

  start(() => new App(host));
  if (delivered !== '') toast(delivered);
}

void boot();

registerServiceWorker({ later: 'btn', reload: 'btn primary' });

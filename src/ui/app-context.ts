import type { Level, PuzzleId, Variants } from '../core/types.ts';
import type { Game } from '../game/state.ts';
import type { History, Settings } from '../game/storage.ts';
import type { Theme } from '../kit/theme.ts';

/** What the screens are allowed to ask of the app shell. */
export interface AppContext {
  settings: Settings;
  history: History;
  /** Puzzles per pool the pickers offer. Generation itself is unlimited. */
  poolSize: number;
  applyTheme(): void;
  /** The one way the theme changes, from the moon on the bar or from Settings. */
  setTheme(theme: Theme): void;
  /** Re-apply the side the keypad sits on. */
  applyKeypadSide(): void;
  /** Take or drop the screen wake lock, after the setting changes. */
  applyWakeLock(): void;
  /** Re-apply the chosen background after the setting changes. */
  applyBackground(): void;
  /** Re-read storage and return to the menu, after an import replaces it. */
  reload(): void;
  /** Repaint the board in place, e.g. after a highlighting setting changes. */
  refreshBoard(): void;
  /**
   * The board of the last puzzle that was finished, kept in memory until
   * another puzzle is on the screen, so the main page can offer it again.
   * Nothing of it is stored; loading the page afresh loses it.
   */
  finishedBoard: Game | null;
  /** Put the kept finished board back on the screen. */
  showFinished(): void;
  goMenu(): void;
  /** `from` is the puzzle it was opened from, so Back can return to it. */
  goStats(level: Level, from?: PuzzleId): void;
  /** Back out of Stats, to wherever it was opened from. */
  leaveStats(): void;
  openHelp(): void;
  openSettings(): void;
  playPuzzle(id: PuzzleId): void;
  playRandom(variants: Variants, level: Level): void;
}

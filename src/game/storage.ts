import { daysWith } from '../kit/days.ts';
import { read, write } from '../kit/stored.ts';
import { CELLS } from '../core/grid.ts';
import type { Level, Puzzle, PuzzleId, Variants } from '../core/types.ts';
import { NO_VARIANTS, formatPuzzleId, parsePuzzleId } from '../core/types.ts';

export { parsePuzzleId };

const KEY = {
  settings: 'sv:v1:settings',
  history: 'sv:v1:history',
  cache: 'sv:v1:cache',
  /** Which side a device that has never saved settings started on. */
  firstSide: 'sv:v1:first-side',
  /** The newest `savedAt` ever taken in from a link. See `mergeBackup`. */
  carried: 'sv:v1:carried',
} as const;

/**
 * The days a puzzle was finished on, which is what the streak counts. They are
 * a list of their own because the history keeps one date for each puzzle, that
 * of its best time: a better time moves that date and leaves a hole, and a
 * slower one is not a day at all.
 */
export const { loadDays, rememberDay, streak, replaceDays, addDays } = daysWith('sv:v1:days', () =>
  Object.values(loadHistory()).flatMap(({ finished, bestAt }) => (finished && bestAt ? [bestAt] : [])),
);

/** How many puzzles each variant/level pool offers. Generation is unlimited;
 *  this just bounds the picker list so "unplayed puzzles" stays meaningful. */
export const POOL_SIZE = 500;

export type Theme = 'night' | 'day' | 'contrast';

/** The themes the moon on the bar can swap day against. */
export type DarkTheme = Exclude<Theme, 'day'>;

/** A side of the board, or of the controls. */
export type KeypadSide = 'left' | 'right';

/**
 * How the keypad writes into a cell. 'gesture' is the original scheme: a tap
 * toggles candidates and the deliberate gestures write the answer. 'classic'
 * is the style most sudoku apps use: a NOTES switch chooses what a tap means.
 */
export type InputStyle = 'gesture' | 'classic';

export interface Settings {
  /** When on, a tapped digit is always a candidate — entries need a long-click. */
  allowSingleCandidates: boolean;
  /** Which of the two keypad schemes is in force. */
  inputStyle: InputStyle;
  /** Which palette to draw. 'contrast' is the accessible high-contrast one. */
  theme: Theme;
  /**
   * True once the theme was picked by hand in Settings. Without it a stored
   * theme is just whatever the default happened to be when settings were
   * first saved, and does not outrank a changed default.
   */
  themeChosen: boolean;
  /**
   * Which dark theme the moon on the bar goes back to, so a player who chose
   * High contrast is given High contrast and not Night.
   */
  darkTheme: DarkTheme;
  /**
   * Which way round the numbers and the tools are where the two stand side by
   * side, which is under the board. Beside the board the numbers are above the
   * tools whatever this says.
   */
  keypadSide: KeypadSide;
  /**
   * The side of the board the whole keypad stands on when it is beside it: a
   * phone held sideways, and a window too low for the buttons underneath.
   */
  landscapeSide: KeypadSide;
  /** Tint every cell that shares a unit with the selected one. */
  highlightPeers: boolean;
  /** Tint other cells holding the same digit as the selected one. */
  highlightSameDigit: boolean;
  /** Forcing an answer strikes that digit from the candidates of its peers. */
  autoRemoveCandidates: boolean;
  /** Flag a wrong entry the moment it is made, without waiting for Check. */
  instantCheck: boolean;
  /** Hold a wake lock while a puzzle is open, so the screen stops dimming. */
  keepAwake: boolean;
  hintNeedsLongClick: boolean;
  undoNeedsLongClick: boolean;
  clearNeedsLongClick: boolean;
  showTimer: boolean;
  /** The variant toggles as last left on the menu. */
  variants: Variants;
  /** The difficulty dial as last left on the menu. */
  level: Level;
  /** What sits behind the play screen: 'none', a preset id, or 'custom'. */
  background: string;
  /** How far the background is faded towards the page colour, 0..1. */
  backgroundDim: number;
}

export const DEFAULT_SETTINGS: Settings = {
  allowSingleCandidates: false,
  inputStyle: 'gesture',
  theme: 'day',
  themeChosen: false,
  darkTheme: 'night',
  keypadSide: 'left',
  landscapeSide: 'right',
  highlightPeers: true,
  highlightSameDigit: true,
  autoRemoveCandidates: true,
  instantCheck: false,
  keepAwake: true,
  hintNeedsLongClick: false,
  undoNeedsLongClick: false,
  clearNeedsLongClick: true,
  showTimer: true,
  variants: { ...NO_VARIANTS },
  level: 1,
  background: 'none',
  backgroundDim: 0.55,
};

export interface PuzzleRecord {
  finished: boolean;
  /** Playable again even though it has been started. */
  released: boolean;
  /** When it was first opened, so unfinished games can be listed newest first. */
  startedAt?: number;
  bestMs?: number;
  bestAt?: number;
  /** The help in the round that set the best time, which the rows in Stats show. */
  hints?: number;
  checks?: number;
  /** The help over every round that was solved, which the totals in Stats add up. */
  allHints?: number;
  allChecks?: number;
}

export type History = Record<string, PuzzleRecord>;

export interface SavedGame {
  id: PuzzleId;
  puzzle: Puzzle;
  values: number[];
  pencils: number[];
  elapsedMs: number;
  hints: number;
  checks: number;
  /** Undo and redo stacks, so they survive putting the puzzle down. */
  past?: number[][];
  future?: number[][];
  /** When it was last written, so the newest can be resumed and the oldest dropped. */
  savedAt?: number;
}

/**
 * The side of the board for a device that has never saved any settings.
 *
 * A new player gets the right, as the other three games do. Someone who has
 * played here already has had the keypad on the left all along and keeps it:
 * the setting is new, their habits are not. Asked once and written down, or a
 * new player would turn into an old one with the first game they put away.
 */
function firstSide(): KeypadSide {
  const known = read<KeypadSide | null>(KEY.firstSide, null);
  if (known !== null) return known;
  const played =
    Object.keys(read<History>(KEY.history, {})).length > 0 || saveKeys().length > 0;
  const side: KeypadSide = played ? 'left' : DEFAULT_SETTINGS.landscapeSide;
  write(KEY.firstSide, side);
  return side;
}

/**
 * Settings out of a backup, whole. One made before the side of the board was a
 * setting of its own says nothing about it, and must go on saying nothing:
 * loadSettings then takes it from the keypad side, which is where it stood.
 */
function settingsFrom(sent: Partial<Settings>): Partial<Settings> {
  const { landscapeSide: _unset, ...rest } = DEFAULT_SETTINGS;
  return { ...rest, ...sent };
}

export const loadSettings = (): Settings => {
  const kept = read<Partial<Settings> | null>(KEY.settings, null);
  const stored = kept ?? {};
  const level: Level =
    typeof stored.level === 'number' && stored.level >= 1 && stored.level <= 6
      ? (Math.round(stored.level) as Level)
      : DEFAULT_SETTINGS.level;
  const theme = stored.themeChosen ? (stored.theme ?? DEFAULT_SETTINGS.theme) : DEFAULT_SETTINGS.theme;
  /*
   * The dark theme the moon goes back to.
   *
   * A dark theme in use always counts, whatever is stored beside it. Anyone
   * playing in High contrast before this setting existed has none of their
   * own, and a backup or a game carried from the old address is worse than
   * that: both are read as `{ ...DEFAULT_SETTINGS, ...theirs }`, so the store
   * ends up claiming Night beside a player sitting in High contrast. Reading
   * the theme itself answers all three.
   */
  const darkTheme: DarkTheme =
    theme !== 'day' ? theme : stored.darkTheme === 'contrast' ? 'contrast' : DEFAULT_SETTINGS.darkTheme;
  /*
   * One setting used to say both things, so nobody's keypad changes sides by
   * itself: a store that knows only the keypad side puts the board on that
   * side, and a device with no store at all is asked once, above.
   */
  const landscapeSide: KeypadSide =
    stored.landscapeSide ??
    (kept === null ? firstSide() : (stored.keypadSide ?? DEFAULT_SETTINGS.keypadSide));
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    landscapeSide,
    variants: { ...NO_VARIANTS, ...(stored.variants ?? {}) },
    level,
    inputStyle: stored.inputStyle === 'classic' ? 'classic' : 'gesture',
    background: typeof stored.background === 'string' ? stored.background : 'none',
    backgroundDim:
      typeof stored.backgroundDim === 'number'
        ? Math.min(1, Math.max(0, stored.backgroundDim))
        : DEFAULT_SETTINGS.backgroundDim,
    // A theme nobody picked is not a preference — early storage carries the
    // old night default baked in, and the default is day now.
    theme,
    darkTheme,
  };
};
export const saveSettings = (s: Settings): void => {
  write(KEY.settings, s);
};

/**
 * What the one-tap toggle does next: day from either dark theme, and back to
 * the dark one last in use. Here rather than in the button, because it is a
 * rule about the setting and sits beside the setting it reads.
 */
export const nextTheme = (settings: Pick<Settings, 'theme' | 'darkTheme'>): Theme =>
  settings.theme === 'day' ? settings.darkTheme : 'day';

/** A value that can be read as a history record without throwing. */
const isRecord = (value: unknown): value is PuzzleRecord =>
  typeof value === 'object' && value !== null;

/**
 * Only the records the game can actually read.
 *
 * A record that is not an object — a null, a number, a line of text — can only
 * come from a damaged backup or a hand-made link, and `isLocked` reaches
 * straight for `.released` on whatever it finds. Stored once, that throws on
 * every later read of the history, which blanks the page on launch and keeps
 * blanking it. So it is dropped on the way in and again on the way out, which
 * also heals a copy that took one in before this check existed.
 */
function onlyRecords(stored: unknown): History {
  if (typeof stored !== 'object' || stored === null) return {};
  const history = stored as History;
  const bad = Object.keys(history).filter((id) => !isRecord(history[id]));
  const clean = bad.length === 0 ? history : { ...history };
  for (const id of bad) delete clean[id];
  // And a best time of 00:00 stored by an older version, where a restart left
  // the clock standing. The puzzle stays solved; the next solve sets the time.
  for (const [id, rec] of Object.entries(clean)) {
    if (rec.bestMs === 0) clean[id] = { ...rec, bestMs: undefined, bestAt: undefined };
  }
  return clean;
}

export const loadHistory = (): History => onlyRecords(read<unknown>(KEY.history, {}));
export const saveHistory = (h: History): void => {
  write(KEY.history, h);
};

/**
 * The one way the list of puzzles is changed: read it from storage, change
 * the record this is about, write it, and hand back what was written.
 *
 * Writing the whole list from memory was how a second copy of the game lost
 * what the first had done. The list is read once when the game starts, so a
 * puzzle solved in one window, with its time, disappeared from Stats the
 * moment the other window started another. Only restoring a backup writes a
 * list of its own.
 */
export function reviseHistory(change: (history: History) => History): History {
  const written = change(loadHistory());
  saveHistory(written);
  return written;
}

/**
 * Games are saved one key per puzzle, so every unfinished game keeps its own
 * grid and undo history.
 */
const savePrefix = 'sv:v1:save:';
/** Also what a `storage` event is matched against, to spot the same game in another window. */
export const saveKeyFor = (id: PuzzleId): string => savePrefix + formatPuzzleId(id);

/** Parked games kept before the oldest is dropped. A few kB each. */
const MAX_SAVES = 30;

function saveKeys(): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key !== null && key.startsWith(savePrefix)) keys.push(key);
  }
  return keys;
}

export function loadSaveFor(id: PuzzleId): SavedGame | null {
  return read<SavedGame | null>(saveKeyFor(id), null);
}

/** The most recently played game, for the menu's Resume button. */
export function latestSave(): SavedGame | null {
  let best: SavedGame | null = null;
  for (const key of saveKeys()) {
    const saved = read<SavedGame | null>(key, null);
    if (saved === null) continue;
    if (best === null || (saved.savedAt ?? 0) > (best.savedAt ?? 0)) best = saved;
  }
  return best;
}

/**
 * Writes the game: the stamp it carries now, or null where nothing could be
 * written, and which parked games had to go to make room.
 *
 * The oldest used to be dropped without a word, so a game somebody had left
 * half done simply was not there the next time they looked for it. The caller
 * tells them.
 */
export function saveGame(
  game: SavedGame,
  now = Date.now(),
): { at: number | null; dropped: string[] } {
  const at = write(saveKeyFor(game.id), { ...game, savedAt: now }) ? now : null;

  const keys = saveKeys();
  if (keys.length <= MAX_SAVES) return { at, dropped: [] };
  const byAge = keys
    .map((key) => ({ key, at: read<SavedGame | null>(key, null)?.savedAt ?? 0 }))
    .sort((a, b) => a.at - b.at);
  const dropped: string[] = [];
  for (const stale of byAge.slice(0, keys.length - MAX_SAVES)) {
    localStorage.removeItem(stale.key);
    dropped.push(stale.key.slice(savePrefix.length));
  }
  return { at, dropped };
}

/**
 * The clock of a stored game, brought up to where it stands. Nothing but the
 * clock is written, and only over the position it belongs to: a second tab that
 * was left open must not put its older entries, or its time, over newer ones.
 * A puzzle with nothing stored stays that way, whether it was never started,
 * has been solved, or was removed somewhere else. Hands back the stamp the
 * stored game carries now, or null where nothing was written, so the caller
 * knows whether what is stored is still the copy it last read.
 */
export function saveClock(
  game: Pick<SavedGame, 'id' | 'values' | 'pencils' | 'elapsedMs'>,
  now = Date.now(),
): number | null {
  const saved = loadSaveFor(game.id);
  if (saved === null || saved.elapsedMs >= game.elapsedMs) return null;
  const same = (a: number[], b: number[]): boolean => a.every((v, i) => v === b[i]);
  if (!same(saved.values, game.values) || !same(saved.pencils, game.pencils)) return null;
  return write(saveKeyFor(game.id), { ...saved, elapsedMs: game.elapsedMs, savedAt: now })
    ? now
    : null;
}

/**
 * What the main page was drawn from: every parked game with the stamp it
 * carries, and the list of puzzles as it stands. A main page left open while
 * the game is played in another copy went on offering a puzzle that had been
 * solved there, and pressing it did nothing.
 */
export function storedMark(): string {
  const saves = saveKeys()
    .map((key) => `${key}@${read<SavedGame | null>(key, null)?.savedAt ?? 0}`)
    .sort();
  return `${localStorage.getItem(KEY.history) ?? ''}|${saves.join(',')}`;
}

/** How many parked games are kept, for the message when one has to go. */
export const SAVES_KEPT = MAX_SAVES;

export const clearSaveFor = (id: PuzzleId): void => localStorage.removeItem(saveKeyFor(id));

/** Every parked game, newest first — used by Resume and the export. */
export function allSaves(): SavedGame[] {
  return saveKeys()
    .map((key) => read<SavedGame | null>(key, null))
    .filter((g): g is SavedGame => g !== null)
    .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
}

/** True if the puzzle has been started and not released for replay. */
export function isLocked(history: History, id: PuzzleId): boolean {
  const rec = history[formatPuzzleId(id)];
  return rec !== undefined && !rec.released;
}

/**
 * The numbers in a pool that can be dealt as a new puzzle.
 *
 * A puzzle with a game stored is never one of them, whatever its record says.
 * A puzzle put back in the pool and then left half done was dealt again as
 * new, and opened on the board the player had left, clock and all.
 */
export function unplayedNumbers(
  history: History,
  variants: Variants,
  level: Level,
  poolSize: number,
): number[] {
  const parked = new Set(saveKeys().map((key) => key.slice(savePrefix.length)));
  const out: number[] = [];
  for (let n = 1; n <= poolSize; n++) {
    const id = { variants, level, number: n };
    if (isLocked(history, id) || parked.has(formatPuzzleId(id))) continue;
    out.push(n);
  }
  return out;
}

export interface LevelStats {
  played: number;
  finished: number;
  averageMs: number | null;
}

export function levelStats(
  history: History,
  variants: Variants,
  level: Level,
  poolSize: number,
): LevelStats {
  let played = 0;
  let finished = 0;
  let total = 0;
  for (let n = 1; n <= poolSize; n++) {
    const rec = history[formatPuzzleId({ variants, level, number: n })];
    if (!rec) continue;
    played++;
    if (rec.finished && rec.bestMs !== undefined) {
      finished++;
      total += rec.bestMs;
    }
  }
  return { played, finished, averageMs: finished > 0 ? Math.round(total / finished) : null };
}

export interface TotalStats {
  played: number;
  finished: number;
  averageMs: number | null;
  best: { id: string; ms: number } | null;
  hints: number;
  checks: number;
  /** Days in a row, up to today, with at least one puzzle finished. */
  streak: number;
  /** Puzzles finished per level, indexed 1-6, across every variant pool. */
  byLevel: number[];
}

/**
 * Everything played, across every level and variant pool. The per-pool
 * figures are already on the screen; this answers "how am I doing overall".
 */
export function totalStats(history: History, now = Date.now()): TotalStats {
  const out: TotalStats = {
    played: 0,
    finished: 0,
    averageMs: null,
    best: null,
    hints: 0,
    checks: 0,
    streak: 0,
    byLevel: new Array<number>(7).fill(0),
  };

  let total = 0;

  for (const [key, rec] of Object.entries(history)) {
    out.played++;
    /*
     * Every round that was solved, not only the best one. The figures used to
     * come from `hints` and `checks`, which belong to the round that set the
     * best time, so a puzzle solved again with help added nothing and a
     * puzzle solved faster without it took the earlier counts away again.
     */
    out.hints += rec.allHints ?? rec.hints ?? 0;
    out.checks += rec.allChecks ?? rec.checks ?? 0;
    if (!rec.finished || rec.bestMs === undefined) continue;
    out.finished++;
    total += rec.bestMs;
    const level = parsePuzzleId(key)?.level;
    if (level !== undefined) out.byLevel[level]++;
    if (out.best === null || rec.bestMs < out.best.ms) out.best = { id: key, ms: rec.bestMs };
  }

  out.averageMs = out.finished > 0 ? Math.round(total / out.finished) : null;
  out.streak = streak(now);
  return out;
}

/** Mark a puzzle as started, so it drops out of the unplayed list. */
export function markStarted(history: History, id: PuzzleId, now = Date.now()): History {
  const key = formatPuzzleId(id);
  if (!history[key]) history[key] = { finished: false, released: false, startedAt: now };
  else history[key] = { ...history[key], released: false, startedAt: history[key].startedAt ?? now };
  return history;
}

export interface Backup {
  app: 'sudoku-variants';
  version: 1;
  exportedAt: string;
  settings: Settings;
  history: History;
  saves: SavedGame[];
  /** The days a puzzle was finished on, which the streak is counted from. */
  days: number[];
}

/** Everything worth keeping, in one object. */
export function exportBackup(): Backup {
  return {
    app: 'sudoku-variants',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: loadSettings(),
    history: loadHistory(),
    saves: allSaves(),
    days: loadDays(),
  };
}

/**
 * Restore a backup, replacing what is here. Validated before anything is
 * written, so a wrong file cannot leave storage half-overwritten.
 */
export function importBackup(raw: unknown): { history: number; saves: number; dropped: number } {
  const data = asBackup(raw);
  const saves = data.saves ?? [];

  for (const key of saveKeys()) localStorage.removeItem(key);
  write(KEY.history, data.history);
  if (data.settings) write(KEY.settings, settingsFrom(data.settings));
  for (const game of saves) write(saveKeyFor(game.id), game);
  replaceDays(data.days);

  return {
    history: Object.keys(data.history as History).length,
    saves: saves.length,
    dropped: data.dropped ?? 0,
  };
}

/**
 * A link to one puzzle. Puzzles are fully determined by their id, so the id
 * is the whole payload — no grid needs encoding.
 */
export function puzzleLink(id: PuzzleId): string {
  const url = new URL(window.location.href);
  url.search = `?p=${formatPuzzleId(id)}`;
  url.hash = '';
  return url.toString();
}

/** The puzzle named in ?p=, if the address bar carries one. */
export function linkedPuzzle(): PuzzleId | null {
  const asked = new URLSearchParams(window.location.search).get('p');
  return asked === null ? null : parsePuzzleId(asked.trim().toUpperCase());
}

/** Drop ?p= and ?v= once acted on, so a refresh does not reapply them. */
export function clearPuzzleLink(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('p') && !url.searchParams.has('v')) return;
  url.search = '';
  window.history.replaceState(null, '', url.toString());
}

export interface UnfinishedGame {
  id: PuzzleId;
  /** When it was last put down, which is what the list is read by. */
  savedAt: number;
  elapsedMs: number;
  hints: number;
  checks: number;
}

/**
 * Every parked game, newest first, across all pools.
 *
 * The saved games are the list, wherever it is shown. Reading it from the
 * history instead meant two answers to one question: the history remembers a
 * puzzle that was opened and left without a single entry, and forgets one
 * whose pool has been reset, so the main page and Stats disagreed about what
 * was lying around half done.
 */
export function unfinishedGames(): UnfinishedGame[] {
  return allSaves().map((game) => ({
    id: game.id,
    savedAt: game.savedAt ?? 0,
    elapsedMs: game.elapsedMs,
    hints: game.hints,
    checks: game.checks,
  }));
}

/**
 * Record a finish, keeping the best time and the help that went with it, and
 * adding this round's help to the sums the totals in Stats are read from.
 */
export function markFinished(
  history: History,
  id: PuzzleId,
  ms: number,
  hints: number,
  checks: number,
  now: number,
): History {
  const key = formatPuzzleId(id);
  const rec = history[key] ?? { finished: false, released: false };
  /*
   * A solve in no time at all is not a time. It meant a restarted puzzle whose
   * clock had never been started, and the 00:00 it stored could never be
   * beaten: every later solve was slower, so the puzzle kept a best time it
   * had never been played in.
   */
  const faster = ms > 0 && (rec.bestMs === undefined || ms < rec.bestMs);
  const sums = {
    allHints: (rec.allHints ?? rec.hints ?? 0) + hints,
    allChecks: (rec.allChecks ?? rec.checks ?? 0) + checks,
  };
  if (faster) {
    history[key] = { ...rec, ...sums, finished: true, released: false, bestMs: ms, bestAt: now, hints, checks };
  } else {
    history[key] = { ...rec, ...sums, finished: true, released: false };
  }
  return history;
}

/**
 * Throw away the game in progress, and nothing else that the puzzle has earned.
 * A puzzle solved before is still solved, with its best time and the help it
 * was solved with, and is not dealt again as a new one until the player puts it
 * back in Stats. A puzzle that was never solved has nothing to keep, so its
 * record goes and it is unplayed again.
 *
 * It used to delete the record either way, which threw away a best time with
 * it and put a solved puzzle back in the pool unasked.
 */
export function discardGame(history: History, id: PuzzleId): History {
  clearSaveFor(id);
  const key = formatPuzzleId(id);
  if (history[key]?.finished !== true) delete history[key];
  return history;
}

/** What throwing that game away would leave behind, for the question that asks. */
export function discardKeeps(history: History, id: PuzzleId): 'best time' | 'solved' | 'nothing' {
  const rec = history[formatPuzzleId(id)];
  if (rec?.finished !== true) return 'nothing';
  return rec.bestMs === undefined ? 'solved' : 'best time';
}

/** The question for it, which has to say which of the two it is. */
export function discardWords(history: History, id: PuzzleId): string {
  const keeps = discardKeeps(history, id);
  const after =
    keeps === 'best time'
      ? 'Its progress goes. Your best time stays.'
      : keeps === 'solved'
        ? 'Its progress goes. It stays among the puzzles you have solved.'
        : 'Its progress goes, and it is back in the pool as unplayed.';
  return `Throw away the game on ${formatPuzzleId(id)}? ${after}`;
}

export function releasePuzzle(history: History, id: PuzzleId): History {
  const key = formatPuzzleId(id);
  if (history[key]) history[key] = { ...history[key], released: true };
  return history;
}

/**
 * Clear a pool's results. A game still in progress is not a result, so the
 * puzzles with a parked game keep their place: they stay in the unfinished
 * list and can be picked up where they were left.
 */
export function resetPool(
  history: History,
  variants: Variants,
  level: Level,
  poolSize: number,
): History {
  const parked = new Set(saveKeys().map((key) => key.slice(savePrefix.length)));
  for (let n = 1; n <= poolSize; n++) {
    const key = formatPuzzleId({ variants, level, number: n });
    if (parked.has(key)) continue;
    delete history[key];
  }
  return history;
}

/** Generated puzzles are deterministic but slow to rebuild, so keep recent ones. */
const CACHE_LIMIT = 40;
type Cache = Record<string, Puzzle>;

export function cachedPuzzle(id: PuzzleId): Puzzle | null {
  return read<Cache>(KEY.cache, {})[formatPuzzleId(id)] ?? null;
}

export function cachePuzzle(id: PuzzleId, puzzle: Puzzle): void {
  const cache = read<Cache>(KEY.cache, {});
  const keys = Object.keys(cache);
  if (keys.length >= CACHE_LIMIT) delete cache[keys[0]];
  cache[formatPuzzleId(id)] = puzzle;
  write(KEY.cache, cache);
}

/**
 * The checks `importBackup` has always made, in one place, so that a backup
 * arriving by either road has to be the same thing to be let in.
 */
function asBackup(raw: unknown): Partial<Backup> & { dropped?: number } {
  const data = raw as Partial<Backup> | null;
  if (!data || !isRecord(data.history)) {
    throw new Error('That backup is damaged.');
  }
  /*
   * One saved game that cannot be read is left out and the rest comes in. The
   * copy a player saves from a game that will not start may well have one, and
   * refusing the whole file would lose them a history for the sake of a board.
   * An id that cannot be written as a puzzle key cannot be stored or read back
   * either, and asking it for its variants would throw first, telling the
   * player nothing but "Cannot read properties of undefined".
   */
  const offered = Array.isArray(data.saves) ? data.saves : [];
  const saves = offered.filter(isWhole);
  // Whichever road a backup came by, only readable records go in.
  return { ...data, history: onlyRecords(data.history), saves, dropped: offered.length - saves.length };
}

/**
 * Whether a saved game has everything it takes to open one. A board of 81
 * numbers each: what the player has written, their pencil marks, and the
 * puzzle's own givens and solution. A game stored without its puzzle came
 * back from Import looking whole and then could not be opened at all.
 */
function isWhole(game: SavedGame | null): game is SavedGame {
  const board = (cells: unknown): boolean =>
    Array.isArray(cells) && cells.length === CELLS && cells.every((cell) => Number.isInteger(cell));
  return (
    game !== null &&
    typeof game === 'object' &&
    game.id !== undefined &&
    puzzleKey(game.id) !== null &&
    board(game.values) &&
    board(game.pencils) &&
    board(game.puzzle?.givens) &&
    board(game.puzzle.solution)
  );
}

/** The storage key for an id, or null if it is not an id this game can write. */
function puzzleKey(id: PuzzleId): string | null {
  const candidate = id as Partial<PuzzleId> | null;
  if (!isRecord(candidate)) return null;
  if (!isRecord(candidate.variants)) return null;
  if (typeof candidate.level !== 'number' || typeof candidate.number !== 'number') return null;
  const key = formatPuzzleId(candidate as PuzzleId);
  // Round-tripped, so a level or number outside the ladder is caught too.
  return parsePuzzleId(key) === null ? null : key;
}

/** Of two records for one puzzle, the one that is further on. */
function further(mine: PuzzleRecord, theirs: PuzzleRecord): PuzzleRecord {
  // The help is counted over every round, so of two counts the larger is the
  // one that has seen more of them, whichever record wins on time.
  const sums = {
    allHints: Math.max(mine.allHints ?? mine.hints ?? 0, theirs.allHints ?? theirs.hints ?? 0),
    allChecks: Math.max(mine.allChecks ?? mine.checks ?? 0, theirs.allChecks ?? theirs.checks ?? 0),
  };
  const best = (): PuzzleRecord => {
    if (mine.finished !== theirs.finished) return mine.finished ? mine : theirs;
    if (mine.bestMs === undefined) return theirs.bestMs === undefined ? mine : theirs;
    if (theirs.bestMs === undefined) return mine;
    return theirs.bestMs < mine.bestMs ? theirs : mine;
  };
  return { ...best(), ...sums };
}

/**
 * Take a backup in beside what is already here, keeping whichever is further
 * on, puzzle by puzzle.
 *
 * `importBackup` replaces, which is what restoring from a file means: the
 * player chose that file and that moment. A backup that arrives in a link is
 * a different matter, because it can arrive again long afterwards, carrying
 * games from an address that stopped being the newest one the first time it
 * came. So nothing here is dropped and nothing is overwritten blind. A
 * finished puzzle outranks an unfinished one, the better time wins between
 * two finished ones, and a parked game is replaced only by a copy saved later
 * than it. Whether a puzzle has been put back in the pool stays as this
 * device has it, and settings are taken only by a device that has never saved
 * any of its own, so that a second arrival cannot undo what was changed here
 * after the first.
 */
export function mergeBackup(raw: unknown): { history: number; saves: number; settings: boolean } {
  const data = asBackup(raw);
  const theirHistory = (data.history ?? {}) as History;
  const theirSaves = (Array.isArray(data.saves) ? data.saves : []) as SavedGame[];

  const history = loadHistory();
  let improved = 0;
  for (const [id, theirs] of Object.entries(theirHistory)) {
    const mine = history[id];
    if (mine === undefined) {
      history[id] = theirs;
      improved += 1;
      continue;
    }
    // Whether a puzzle is back in the pool is this device's own business, not
    // a thing to be improved on. Taking the old address's flag as well put a
    // replayed puzzle back in the pool on every single visit, and announced
    // it each time, because starting it again here clears the flag and the
    // next arrival set it once more.
    const winner = further(mine, theirs);
    const better = winner.finished !== mine.finished || winner.bestMs !== mine.bestMs;
    history[id] = { ...winner, released: mine.released };
    if (better) improved += 1;
  }
  if (improved > 0) write(KEY.history, history);

  /*
   * A parked game that has already been taken in once must not come back.
   * Finishing a game here clears its save, and so does discarding one, so by
   * the next visit to the old address there is nothing of ours left for its
   * stale copy to lose to, and it would be written again: a puzzle finished
   * here would reappear under Resume, every single time a copy still
   * installed at the old address was opened. So the newest `savedAt` ever
   * seen in a link is remembered, and anything no newer than that has had
   * its turn. A game genuinely played on at the old address is saved later
   * than the mark, so it still arrives.
   */
  const mark = read<number>(KEY.carried, 0);
  let brought = 0;
  for (const game of theirSaves) {
    const at = game.savedAt ?? 0;
    if (mark > 0 && at <= mark) continue;
    const mine = loadSaveFor(game.id);
    if (mine !== null && (mine.savedAt ?? 0) >= at) continue;
    // And for anyone who moved before that mark was kept, or who finished the
    // puzzle here before the first link ever arrived: there is no save of ours
    // left to lose to, so the record has to speak for it. A puzzle finished
    // here does not come back half-done unless it was played on since.
    const record = history[formatPuzzleId(game.id)];
    if (mine === null && record?.finished && at <= (record.bestAt ?? 0)) continue;
    write(saveKeyFor(game.id), game);
    brought += 1;
  }
  // Everything in this link has now had its turn, taken or not: one that lost
  // to a newer copy here must not win later by that copy being cleared.
  const seen = theirSaves.reduce((top, game) => Math.max(top, game.savedAt ?? 0), mark);
  if (seen > mark) write(KEY.carried, seen);

  // The newest are kept, from whichever address they came.
  const keys = saveKeys();
  if (keys.length > MAX_SAVES) {
    const byAge = keys
      .map((key) => ({ key, at: read<SavedGame | null>(key, null)?.savedAt ?? 0 }))
      .sort((a, b) => a.at - b.at);
    for (const stale of byAge.slice(0, keys.length - MAX_SAVES)) localStorage.removeItem(stale.key);
  }

  // Days are never taken away by a link, only added to: a device that solved
  // nothing today has nothing to say about today.
  addDays(data.days);

  const fresh = localStorage.getItem(KEY.settings) === null;
  if (fresh && data.settings) write(KEY.settings, settingsFrom(data.settings));

  return { history: improved, saves: brought, settings: fresh && Boolean(data.settings) };
}

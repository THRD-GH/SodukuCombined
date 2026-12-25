export interface TapOptions {
  onTap?: (index: number) => void;
  /** Long-press. Double-click is treated as the same gesture. */
  onLong?: (index: number) => void;
  /** Fired on double-click when a tap has already been delivered for it. */
  onDouble?: (index: number) => void;
  longMs?: number;
  /**
   * Deliver a tap even when the finger slid between pressing and lifting.
   *
   * Right for the grid, where a hurried tap that drifts a few pixels into the
   * next cell is still plainly a tap and dropping it silently loses the move.
   * Wrong for buttons, where sliding off is how you take an action back.
   */
  forgiveDrift?: boolean;
  /**
   * Fire the tap the moment the finger lands, rather than when it lifts.
   *
   * For the grid, where the tap only moves the cursor: nothing is committed, so
   * there is nothing to want back, and waiting for the lift is where selections
   * get lost. A pointer can be cancelled between down and up — the browser
   * deciding a slight movement was a scroll is enough — and a cancelled pointer
   * sends no pointerup at all, so the tap simply never arrives and the next
   * digit lands in the previous cell. Pressing cannot be taken away.
   *
   * Wrong for the keypad, where a tap enters a digit and lifting elsewhere is
   * the way out of a mistake.
   */
  tapOnDown?: boolean;
  /**
   * Whether two quick taps count as the deliberate gesture. On by default.
   *
   * Off for a tool that has been set to need a hold: the hold is there to stop
   * a stray press spending a hint, and a double tap walked straight past it,
   * carrying out the action and showing the reminder not to at the same time.
   * Given as a function because the setting can be changed from the panel over
   * the puzzle, long after the control was bound.
   */
  doubleTap?: boolean | (() => boolean);
}

const DEFAULT_LONG_MS = 450;

/**
 * The browser sends its click straight after the finger lifts. One that comes
 * later than this, or with no finger before it, is a press of another kind.
 */
const CLICK_AFTER_POINTER_MS = 1000;

/**
 * Where the finger last landed, anywhere in the app.
 *
 * A panel that opens under the finger needs to know what the finger was doing a
 * moment ago, so it can tell the tail of that gesture from a fresh tap on
 * itself — see the guard in overlay.ts.
 */
let lastDown: { x: number; y: number; at: number } | null = null;

/** When a finger or a mouse last touched anything on the page. */
let lastPointer = -Infinity;
/** The control whose press has been dealt with, until the next press. */
let dealtWith: HTMLElement | null = null;

/** The control each press began on, by pointer, so that a second finger does not cancel the first. */
const startedOn = new Map<number, HTMLElement>();

/** This press is dealt with: the click that follows it goes nowhere outside `node`. */
export const takePress = (node: HTMLElement): void => {
  dealtWith = node;
};

const early = { capture: true, passive: true };
window.addEventListener(
  'pointerdown',
  (e) => {
    lastDown = { x: e.clientX, y: e.clientY, at: performance.now() };
    lastPointer = performance.now();
    dealtWith = null;
    startedOn.delete(e.pointerId);
  },
  early,
);
window.addEventListener(
  'pointerup',
  () => {
    lastPointer = performance.now();
  },
  early,
);

/*
 * A finger is forgotten once it is up and the control it began on has had its
 * turn. Not in the early listener above: the control's own handler reads this
 * on the way up, and runs after it. A touch gets a new pointerId every time, so
 * nothing was ever deleted and the map held on to a button of every screen the
 * player had been on.
 */
const forgetFinger = (e: PointerEvent): void => {
  startedOn.delete(e.pointerId);
};
window.addEventListener('pointerup', forgetFinger);
window.addEventListener('pointercancel', forgetFinger);

/** How many fingers are still being held. Only the checks ask. */
export const fingersHeld = (): number => startedOn.size;

export const lastPress = (): { x: number; y: number; at: number } | null => lastDown;

/** A second tap this soon after the page has changed, and this near to the first, belongs to the first. */
const SECOND_TAP_MS = 400;
const SECOND_TAP_PX = 48;

/** The press that changed the page, for as long as its second half may still come. */
let spent: { x: number; y: number; until: number } | null = null;
/** Not on the page, so a press dealt with by it has no click anywhere. */
const nowhere = document.createElement('i');

/**
 * Call it when a new page stands, or when a panel has been closed by one of its
 * own buttons. A finger that taps twice by habit changed the page with the
 * first tap, and the second lands on whatever is in that place now: Main menu
 * in the win box dealt another puzzle, and Done in Settings opened the
 * unfinished game behind it. If a key brought the page up, there is no second
 * tap to wait for.
 */
export const expectSecondTap = (): void => {
  const now = performance.now();
  spent =
    lastDown !== null && now - lastPointer < CLICK_AFTER_POINTER_MS
      ? { x: lastDown.x, y: lastDown.y, until: now + SECOND_TAP_MS }
      : null;
};

// Registered after the listener above, which clears `dealtWith`. The time is
// when the finger went down: a slow phone delivers it only once the page stands.
window.addEventListener(
  'pointerdown',
  (e) => {
    if (spent === null || e.timeStamp > spent.until) return;
    if (Math.hypot(e.clientX - spent.x, e.clientY - spent.y) > SECOND_TAP_PX) return;
    e.stopImmediatePropagation();
    dealtWith = nowhere;
  },
  early,
);

/** A finger's or a mouse's click. A key and a screen reader send 0 for `detail`. */
const fromPointer = (e: MouseEvent): boolean =>
  e.detail !== 0 && performance.now() - lastPointer < CLICK_AFTER_POINTER_MS;

/*
 * bindTap acts as the finger lifts, and the browser's click comes after that,
 * to whatever is under the finger by then. If the tap has opened a puzzle or a
 * panel, that is a button nobody has pressed: tapping a game in Stats pressed
 * Hint, Check or Undo wherever one of them came up under the finger. The click
 * stops here.
 */
window.addEventListener(
  'click',
  (e) => {
    if (dealtWith === null || !fromPointer(e) || dealtWith.contains(e.target as Node)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  },
  true,
);

/** How stale the first of two taps may be and still count as a double-click. */
const DOUBLE_WINDOW_MS = 900;

/**
 * Two taps this close together are a double-click, whatever the browser thinks.
 *
 * `dblclick` alone is not dependable: it fires on the second, fourth, sixth
 * click of a run, so one stray tap somewhere else mid-flow puts the count out
 * of phase and the next deliberate double-click arrives as two singles — the
 * digit toggles a pencil mark instead of being written in.
 */
const DOUBLE_TAP_MS = 400;

/**
 * Binds the tap / long-press / double-click gesture trio used by the game.
 *
 * A tap fires immediately — waiting to see whether a double-click follows would
 * make every digit entry feel laggy. So on a double-click the caller gets
 * `onDouble` *after* having already had `onTap`, and is expected to undo the
 * tap before applying the stronger action.
 */
export function bindTap(target: HTMLElement, opts: TapOptions, indexOf?: (e: Event) => number): void {
  const longMs = opts.longMs ?? DEFAULT_LONG_MS;
  /** One finger on this control: where it went down, its hold, and whether another has joined it since. */
  interface Press {
    index: number;
    timer: number | undefined;
    long: boolean;
    joined: boolean;
  }
  /*
   * A press for each finger, by pointerId. With one press for the whole
   * control, two thumbs typing 2 and 7 lost the 2: the second finger took the
   * place of the first, and the first came up with the second one's index and
   * the second one's hold.
   */
  const presses = new Map<number, Press>();
  /**
   * The last two taps. A double-click only counts when both of them hit the
   * same target: browsers fire dblclick for two quick clicks on *different*
   * elements too, and treating that as a force would swallow one of two digits
   * typed in a hurry.
   */
  const recentTaps: { index: number; at: number }[] = [];

  const index = (e: Event): number => (indexOf ? indexOf(e) : 0);

  const doubleAllowed = (): boolean => {
    const asked = opts.doubleTap;
    if (asked === undefined) return true;
    return typeof asked === 'function' ? asked() : asked;
  };

  /** This finger's hold is over; the press itself stands until it lifts. */
  const endHold = (press: Press | undefined): void => {
    if (press?.timer !== undefined) {
      clearTimeout(press.timer);
      press.timer = undefined;
    }
  };

  const forget = (id: number): void => {
    endHold(presses.get(id));
    presses.delete(id);
  };

  target.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    startedOn.set(e.pointerId, target);
    forget(e.pointerId);
    const at = index(e);
    const press: Press = { index: at, timer: undefined, long: false, joined: false };
    // A second finger still ends the hold of the first, and the first writes
    // nothing when it lifts: a thumb resting on a key must not type a digit,
    // and one resting on the board must not clear a cell.
    if (at >= 0) for (const other of presses.values()) other.joined = true;
    presses.set(e.pointerId, press);
    if (at < 0) return;
    press.timer = window.setTimeout(() => {
      press.long = true;
      press.timer = undefined;
      if (!press.joined) opts.onLong?.(at);
    }, longMs);
    if (opts.tapOnDown) opts.onTap?.(at);
  });

  target.addEventListener('pointerup', (e) => {
    // Only a press that began here. A press that begins beside an open panel
    // ends on whatever the panel was covering, and a tool used once remembers
    // its last index, so without this it would act on that stale value.
    if (startedOn.get(e.pointerId) !== target) return;
    const press = presses.get(e.pointerId);
    if (press === undefined) return;
    presses.delete(e.pointerId);
    // This press is ours, so the click the browser makes of it goes no
    // further than this control.
    dealtWith = target;
    endHold(press);
    if (press.long) {
      // Swallow the click that follows a long-press, and the gesture with it.
      e.preventDefault();
      recentTaps.length = 0;
      return;
    }

    const lifted = index(e);
    // Where the finger came up, or where it went down if it came up somewhere
    // that means nothing — off the grid, or on the gap between two keys.
    const i = lifted >= 0 ? lifted : press.index;
    if (i < 0) return;
    if (i !== press.index && !opts.forgiveDrift) return;

    // Already delivered on the way down. Landing somewhere else on the way up
    // still counts, so the cursor follows a finger that slid, unless another
    // finger has landed since: a first finger that drifts onto the cell the
    // second one has just picked would put that cell down again.
    if (opts.tapOnDown) {
      if (i !== press.index && !press.joined) opts.onTap?.(i);
      return;
    }

    const previous = recentTaps[recentTaps.length - 1];
    const isDouble =
      previous !== undefined &&
      previous.index === i &&
      performance.now() - previous.at < DOUBLE_TAP_MS;

    recentTaps.push({ index: i, at: performance.now() });
    if (recentTaps.length > 2) recentTaps.shift();
    opts.onTap?.(i);

    // The caller has now had both taps, and rolls the pair back before applying
    // the stronger action — see doubleDigit.
    if (isDouble) {
      recentTaps.length = 0;
      if (doubleAllowed()) (opts.onDouble ?? opts.onLong)?.(i);
    }
  });

  // A pointer the browser took away is no press at all; a finger that leaves
  // the control gives up its hold but still counts as a tap when it lifts.
  target.addEventListener('pointercancel', (e) => forget(e.pointerId));
  target.addEventListener('pointerleave', (e) => endHold(presses.get(e.pointerId)));

  /*
   * Kept as a second route in, for a double-click slower than DOUBLE_TAP_MS
   * that the browser still counts as one. Firing above clears the tap record,
   * so the two paths can never both act on the same pair.
   */
  target.addEventListener('dblclick', (e) => {
    const i = index(e);
    if (i < 0) return;
    e.preventDefault();

    const sameTargetTwice =
      recentTaps.length === 2 &&
      recentTaps[0].index === i &&
      recentTaps[1].index === i &&
      performance.now() - recentTaps[0].at < DOUBLE_WINDOW_MS;
    if (!sameTargetTwice) return;

    recentTaps.length = 0;
    if (doubleAllowed()) (opts.onDouble ?? opts.onLong)?.(i);
  });

  /*
   * A press with no finger or mouse behind it: Enter or Space on a focused
   * button, or a screen reader's press. The browser sends a click for those
   * and no pointer events at all, so nothing above hears them, and every
   * control built this way — the keypad, CLEAR, Hint, undo, redo, Play Random
   * — was dead to a keyboard. The click that follows a finger or a mouse has
   * been dealt with already and is left alone.
   */
  target.addEventListener('click', (e) => {
    if (fromPointer(e)) return;
    const i = index(e);
    if (i >= 0) opts.onTap?.(i);
  });

  // A long-press on touch would otherwise raise the text-selection menu.
  target.addEventListener('contextmenu', (e) => e.preventDefault());
}

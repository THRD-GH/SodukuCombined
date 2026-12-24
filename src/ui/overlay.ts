import { el } from '../kit/dom.ts';
import { expectSecondTap, lastPress, takePress } from './pointer.ts';

/**
 * Opens a modal panel. `build` receives a close callback so the content can
 * dismiss itself; clicking the backdrop or pressing Escape also closes.
 */
/** Open panels, innermost last, so the back button can close the top one. */
const stack: { close: () => void }[] = [];

/** Told when a panel opens, so the app shell can arm the back button. */
let onOpen: (() => void) | null = null;
export const onOverlayOpen = (fn: () => void): void => {
  onOpen = fn;
};

/** And when one closes, so it can let the entry go again. */
let onClose: (() => void) | null = null;
export const onOverlayClose = (fn: () => void): void => {
  onClose = fn;
};

/** How many panels are open, innermost included. */
export const overlaysOpen = (): number => stack.length;

/** Close the innermost open panel. True if there was one. */
export function closeTopOverlay(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

/**
 * How long a panel watches for the tail of the gesture that opened it.
 *
 * A panel usually appears because of a tap, and it appears *under the finger
 * that made it*. Finishing a puzzle with a double-press is the plain case: the
 * first press completes the grid and the win panel opens, and the second press
 * — already on its way — lands on whichever button has just moved into that
 * spot. On a phone that is Main menu, Next puzzle, or the backdrop, none of
 * which the player asked for, and the win screen is gone before it was read.
 *
 * Matched to the double-tap window in pointer.ts: within it, a second tap
 * belongs to the gesture that just happened, not to what is now on screen.
 */
const TAP_GUARD_MS = 400;

/**
 * And how far from that gesture a press still counts as part of it.
 *
 * Time alone is not enough to tell the two apart, and guessing by time alone
 * meant a deliberate tap made straight after a win — the eager ones, taken
 * before the panel has settled — was thrown away with the stray one, leaving a
 * panel that ignored the first press and answered the second.
 *
 * The stray press is the second half of a double-press: same finger, same key,
 * a few pixels at most from the first. A press anywhere else is somebody
 * reading the panel and choosing, however quickly they did it.
 */
const STRAY_RADIUS_PX = 48;

/** Everything inside a panel that Tab can reach, in the order it reaches them. */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
  'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Ids for headings that have none, so a panel can be named by its own title. */
let headingSeq = 0;

export function openOverlay(
  build: (close: () => void) => HTMLElement,
  opts: {
    dismissable?: boolean;
    overlayClass?: string;
    /** Run once this panel has gone, however it went. */
    onClosed?: () => void;
    /**
     * Not to be closed unread: for its first moment on screen a tap beside it
     * and Escape do nothing. Its buttons answer at once all the same.
     */
    readFirst?: boolean;
  } = {},
): () => void {
  const dismissable = opts.dismissable ?? true;
  const backdrop = el('div', {
    class: `overlay${opts.overlayClass ? ` ${opts.overlayClass}` : ''}`,
  });

  /*
   * The gesture that brought this panel up, and how long it has to finish
   * arriving. A press is taken away only if it lands where that gesture was;
   * everything else reaches the panel at once, however soon after it opened.
   */
  const opened = performance.now();
  const origin = lastPress();
  let guarded = true;
  let pressedHere = false;

  const belongsToOpeningGesture = (e: PointerEvent): boolean => {
    if (origin === null) return false;
    // The panel was opened by something other than a tap — a keystroke, or the
    // last move of a puzzle typed in. Nothing is in flight to swallow.
    if (opened - origin.at > TAP_GUARD_MS) return false;
    return Math.hypot(e.clientX - origin.x, e.clientY - origin.y) <= STRAY_RADIUS_PX;
  };

  /*
   * Swallowed on the way down, before it reaches a button or the backdrop's own
   * dismissal — and the click the browser makes of it afterwards is swallowed
   * too, since preventDefault on a pointer event is not everywhere enough to
   * stop it.
   */
  backdrop.addEventListener(
    'pointerdown',
    (e) => {
      // Judged press by press for as long as the window lasts, rather than
      // spent on the first one: a nervous triple-press puts three of them on
      // the panel, and all three belong to the gesture, not to the panel.
      pressedHere = true;
      if (!guarded) return;
      // A panel that must be read keeps only the ground beside it: with two
      // thumbs the second tap can be anywhere, and a tap there would close the
      // panel unread. Its own buttons answer at once, since somebody who
      // presses one of those has chosen it.
      const tooSoon = opts.readFirst === true && e.target === backdrop;
      if (!tooSoon && !belongsToOpeningGesture(e)) return;
      e.preventDefault();
      // Immediate: a press that lands on the backdrop has the backdrop's own
      // dismissal listener waiting on the very same node, which plain
      // stopPropagation does nothing about.
      e.stopImmediatePropagation();
      const eatClick = (click: MouseEvent): void => {
        // Enter and a screen reader's press belong to no finger.
        if (click.detail === 0) return;
        click.preventDefault();
        click.stopPropagation();
        done();
      };
      // Until the next press, not for a time: the finger may stay down for longer.
      const done = (): void => {
        window.removeEventListener('click', eatClick, true);
        window.removeEventListener('pointerdown', done, true);
      };
      window.addEventListener('click', eatClick, true);
      window.addEventListener('pointerdown', done, true);
    },
    true,
  );

  /*
   * A finger's click comes after it has lifted, and lands on whatever is there
   * by then: a panel opened as the finger lifted would have the button under it
   * pressed. A click with no press in the panel before it is that one. Enter
   * and a screen reader's press have no pointer either, and say so in `detail`.
   */
  backdrop.addEventListener(
    'click',
    (e) => {
      if (!guarded || pressedHere || e.detail === 0) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );

  /** Where the keyboard was before this panel took it. */
  const returnFocusTo = document.activeElement as HTMLElement | null;

  const entry = { close: (): void => undefined };
  const close = (): void => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey, true);
    const at = stack.indexOf(entry);
    if (at < 0) return;
    stack.splice(at, 1);
    // Back where it came from: the button that opened the panel, or the panel
    // underneath when one opened over another.
    if (returnFocusTo?.isConnected) returnFocusTo.focus({ preventScroll: true });
    opts.onClosed?.();
    onClose?.();
  };
  entry.close = close;
  stack.push(entry);
  onOpen?.();

  const onKey = (e: KeyboardEvent): void => {
    /*
     * Only the panel on top answers, and it answers alone.
     *
     * Every open panel has one of these listeners on the document itself, and
     * on one node they all run whatever propagation is stopped — so a guide
     * opened over Help took one Escape and closed both. The back button has
     * always closed one panel at a time; this is Escape doing the same.
     */
    if (stack[stack.length - 1] !== entry) return;

    /*
     * Tab stays inside the panel. Outside it are the board and the whole menu
     * behind this one, which cannot be used while it is open and should not
     * collect the cursor on the way past.
     */
    if (e.key === 'Tab') {
      const stops = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (node) => node.offsetParent !== null,
      );
      const here = document.activeElement;
      if (stops.length === 0) {
        e.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = stops[0];
      const last = stops[stops.length - 1];
      const outside = here === null || here === panel || !panel.contains(here);
      if (e.shiftKey && (outside || here === first)) {
        e.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!e.shiftKey && (outside || here === last)) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
      return;
    }

    if (e.key !== 'Escape' || !dismissable || (guarded && opts.readFirst)) return;
    e.stopImmediatePropagation();
    close();
  };

  const panel = build(close);
  /*
   * A dialog, named by its own heading where it has one, so a screen reader
   * says what has opened instead of "dialog".
   */
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  const heading = panel.querySelector('h2');
  if (heading !== null) {
    if (heading.id === '') heading.id = `panel-title-${++headingSeq}`;
    panel.setAttribute('aria-labelledby', heading.id);
  }
  /*
   * One of its own buttons has closed it, and a second tap of that finger would
   * press whatever was behind it: Done in Settings opened the unfinished game
   * under it. Not a tap beside the panel, which never reaches here: that one is
   * meant, and the next tap there answers at once.
   */
  panel.addEventListener('click', () => {
    if (!panel.isConnected) expectSecondTap();
  });
  // The panel itself takes the keyboard, not its first button: the Enter that
  // opened it is often still on its way, and would press whatever had focus.
  panel.tabIndex = -1;
  backdrop.append(panel);
  if (dismissable) {
    // No guard check here: a press belonging to the gesture that opened this
    // panel never gets this far, and anything that does is a deliberate tap
    // outside it — which means what it means, however soon it came.
    backdrop.addEventListener('pointerdown', (e) => {
      if (e.target !== backdrop) return;
      // The finger is still down. Its click comes once the panel is gone, and
      // would press whatever lies there on the page behind: closing Help with
      // a tap beside it could open Settings.
      takePress(backdrop);
      close();
    });
  }
  document.addEventListener('keydown', onKey, true);
  document.body.append(backdrop);
  // Counted from the first frame that shows the panel. Laying it out can take a
  // good part of that time on a phone, and the finger does not wait for it.
  requestAnimationFrame(() => {
    window.setTimeout(() => {
      guarded = false;
    }, TAP_GUARD_MS);
  });
  panel.focus({ preventScroll: true });
  return close;
}

let toastTimer: number | undefined;

/** How long a toast stays. Long enough to read a short line. */
const TOAST_MS = 2200;

/**
 * A line at the foot of the screen.
 *
 * `ms` is for the few messages that tell the player something was lost, where
 * 2.2 seconds is not long enough to take it in.
 */
export function toast(message: string, ms = TOAST_MS): void {
  document.querySelector('.toast')?.remove();
  // A status region, so the message is spoken as well as shown.
  const node = el('div', { class: 'toast', role: 'status', 'aria-live': 'polite' }, message);
  document.body.append(node);
  if (toastTimer !== undefined) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => node.remove(), ms);
}

/** Yes/no panel used for the destructive actions (restart, reset a level). */
export function confirmDialog(message: string, onYes: () => void, yesLabel = 'Yes'): void {
  openOverlay((close) => {
    const cancel = el('button', { class: 'btn' }, 'Cancel');
    const yes = el('button', { class: 'btn primary' }, yesLabel);
    cancel.addEventListener('click', close);
    yes.addEventListener('click', () => {
      close();
      onYes();
    });
    return el(
      'div',
      { class: 'panel' },
      el('p', {}, message),
      el(
        'div',
        { class: 'actions', style: 'grid-template-columns: 1fr 1fr; margin-top: 12px' },
        cancel,
        yes,
      ),
    );
  });
}

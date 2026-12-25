/**
 * The tap gestures, finger by finger: node tools/pointer-test.ts
 *
 * Two thumbs on the keypad used to lose a digit, because bindTap remembered
 * one press for the whole control. These are the rules that cannot be seen in
 * a screenshot: whose tap it is, whose hold it is, and what a thumb that only
 * rests on a key is allowed to do.
 */

interface Handler {
  (e: Record<string, unknown>): void;
}

/**
 * A standing-in element: listeners by type, and a way to fire them. Capture and
 * bubble are kept apart, because that is the difference between hearing a press
 * before the control does and hearing it after, and the game relies on both.
 */
class FakeNode {
  readonly handlers = new Map<string, { fn: Handler; capture: boolean }[]>();
  addEventListener(type: string, fn: Handler, opts?: boolean | { capture?: boolean }): void {
    const capture = typeof opts === 'boolean' ? opts : (opts?.capture ?? false);
    const list = this.handlers.get(type) ?? [];
    list.push({ fn, capture });
    this.handlers.set(type, list);
  }
  fire(type: string, event: Record<string, unknown> = {}, phase: 'capture' | 'bubble' | 'both' = 'both'): void {
    for (const { fn, capture } of this.handlers.get(type) ?? []) {
      if (phase === 'both' || (phase === 'capture') === capture) fn(event);
    }
  }
}

const windowNode = new FakeNode();
const documentNode = new FakeNode();
(globalThis as Record<string, unknown>).window = {
  addEventListener: (t: string, fn: Handler, opts?: boolean | { capture?: boolean }) =>
    windowNode.addEventListener(t, fn, opts),
  setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
  clearTimeout: (id: number) => clearTimeout(id),
};
(globalThis as Record<string, unknown>).document = {
  addEventListener: (t: string, fn: Handler, opts?: boolean | { capture?: boolean }) =>
    documentNode.addEventListener(t, fn, opts),
  // Only ever used as a marker that is on no page, so a bare object will do.
  createElement: () => ({ contains: () => false }),
};

const { bindTap, expectSecondTap, fingersHeld } = await import('../src/ui/pointer.ts');
const { stopFor } = await import('../src/ui/dial.ts');

let failures = 0;
const ok = (what: string, pass: boolean, note = ''): void => {
  if (!pass) failures++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}${note ? ` -- ${note}` : ''}`);
};

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const LONG_MS = 40;

interface Control {
  node: FakeNode;
  taps: number[];
  longs: number[];
  doubles: number[];
  down: (id: number, index: number) => void;
  up: (id: number, index?: number) => void;
  cancel: (id: number) => void;
  leave: (id: number) => void;
}

/** A control bound the way the game binds one, with its calls written down. */
const control = (opts: Record<string, unknown> = {}): Control => {
  const node = new FakeNode();
  const taps: number[] = [];
  const longs: number[] = [];
  const doubles: number[] = [];
  bindTap(
    node as never,
    {
      onTap: (i) => void taps.push(i),
      onLong: (i) => void longs.push(i),
      onDouble: (i) => void doubles.push(i),
      longMs: LONG_MS,
      ...opts,
    },
    (e) => (e as unknown as { index: number }).index,
  );
  // The window hears every press first, as it does in a browser.
  const event = (id: number, index: number): Record<string, unknown> => ({
    pointerId: id,
    index,
    button: 0,
    pointerType: 'touch',
    clientX: 0,
    clientY: 0,
    preventDefault: () => undefined,
    stopImmediatePropagation: () => undefined,
  });
  return {
    node,
    taps,
    longs,
    doubles,
    down: (id, index) => {
      windowNode.fire('pointerdown', event(id, index), 'capture');
      node.fire('pointerdown', event(id, index));
      windowNode.fire('pointerdown', event(id, index), 'bubble');
    },
    up: (id, index) => {
      windowNode.fire('pointerup', event(id, index ?? -1), 'capture');
      node.fire('pointerup', event(id, index ?? -1));
      windowNode.fire('pointerup', event(id, index ?? -1), 'bubble');
    },
    cancel: (id) => node.fire('pointercancel', event(id, -1)),
    leave: (id) => node.fire('pointerleave', event(id, -1)),
  };
};

// ------------------------------------------------------- forgetting a finger
/*
 * A touch gets a new pointerId every time, so a control remembered by its id
 * was never forgotten: one button of every screen the player had been on was
 * held on to, and the page behind it with it.
 */
{
  const key = control();
  ok('nothing is held before a finger lands', fingersHeld() === 0);
  key.down(1, 3);
  key.down(2, 7);
  ok('two fingers down, two held', fingersHeld() === 2);
  key.up(1, 3);
  ok('one lifts, one left', fingersHeld() === 1);
  key.up(2, 7);
  ok('both up and nothing is held', fingersHeld() === 0);
  key.down(3, 1);
  windowNode.fire('pointercancel', { pointerId: 3 }, 'bubble');
  ok('a finger the browser took away is forgotten as well', fingersHeld() === 0);
}

// ------------------------------------------------ two thumbs on the keypad
{
  const k = control();
  k.down(1, 2);
  k.down(2, 7); // the second thumb lands before the first has lifted
  k.up(1, 2);
  k.up(2, 7);
  ok('two thumbs enter both digits, in the order they lift', k.taps.join() === '2,7', `taps ${k.taps.join()}`);
}
{
  const k = control();
  k.down(1, 2);
  k.down(2, 7);
  k.up(2, 7);
  k.up(1, 2);
  ok('and the other way round when the second lifts first', k.taps.join() === '7,2', `taps ${k.taps.join()}`);
}

// ------------------------------------------ a thumb that only rests on a key
{
  const k = control();
  k.down(1, 4);
  k.down(2, 9);
  k.up(2, 9);
  await sleep(LONG_MS * 3);
  k.up(1, 4);
  ok('a resting thumb asks for nothing when its time is up', k.longs.length === 0, `holds ${k.longs.join()}`);
  ok('and writes nothing when it lifts', k.taps.join() === '9', `taps ${k.taps.join()}`);
}

// --------------------------------------------- the second finger's own hold
{
  const k = control();
  k.down(1, 4);
  k.down(2, 9);
  await sleep(LONG_MS * 3);
  ok('the hold of the second finger still works', k.longs.join() === '9', `holds ${k.longs.join()}`);
  k.up(2, 9);
  k.up(1, 4);
  ok('and neither finger taps after it', k.taps.length === 0, `taps ${k.taps.join()}`);
}

// ----------------------------------------------------------- one finger alone
{
  const k = control();
  k.down(1, 5);
  k.up(1, 5);
  ok('one finger: a tap is a tap', k.taps.join() === '5' && k.longs.length === 0, `taps ${k.taps.join()}`);
}
{
  const k = control();
  k.down(1, 6);
  await sleep(LONG_MS * 3);
  k.up(1, 6);
  ok('one finger: a hold is a hold', k.longs.join() === '6' && k.taps.length === 0, `holds ${k.longs.join()}`);
}
{
  const k = control();
  k.down(1, 1);
  k.up(1, 1);
  k.down(1, 1);
  k.up(1, 1);
  ok('one finger: two quick taps are the deliberate gesture', k.doubles.join() === '1', `doubles ${k.doubles.join()}`);
}
{
  const k = control();
  k.down(1, 3);
  k.up(1, -1); // lifted on the gap between two keys
  ok('one finger: a tap that lifts on a gap counts where it went down', k.taps.join() === '3', `taps ${k.taps.join()}`);
}
{
  const k = control();
  k.down(1, 3);
  k.up(1, 8); // slid onto the next key
  ok('one finger: a tap that slides to another key is dropped', k.taps.length === 0, `taps ${k.taps.join()}`);
}
{
  const k = control({ forgiveDrift: true });
  k.down(1, 3);
  k.up(1, 8);
  ok('unless the control forgives drift', k.taps.join() === '8', `taps ${k.taps.join()}`);
}

// -------------------------------------------- a press the browser takes away
{
  const k = control();
  k.down(1, 8);
  k.cancel(1);
  await sleep(LONG_MS * 3);
  k.up(1, 8);
  ok('a cancelled press is forgotten', k.taps.length === 0 && k.longs.length === 0, `taps ${k.taps.join()}`);
}
{
  const k = control();
  k.down(1, 8);
  k.leave(1);
  await sleep(LONG_MS * 3);
  k.up(1, 8);
  ok('a finger that leaves gives up its hold, not its tap', k.taps.join() === '8' && k.longs.length === 0, `taps ${k.taps.join()}`);
}
{
  const k = control();
  k.down(1, 4);
  k.down(2, 9);
  k.leave(2);
  k.up(1, 4);
  k.up(2, 9);
  ok(
    'and takes no other finger\u2019s press with it',
    k.longs.length === 0 && k.taps.join() === '4,9',
    `taps ${k.taps.join()}, holds ${k.longs.join()}`,
  );
}

// ------------------------------------------------- two fingers on the board
{
  const b = control({ tapOnDown: true, forgiveDrift: true });
  b.down(1, 10);
  b.down(2, 20);
  ok('the board picks the cell pressed last', b.taps.join() === '10,20', `taps ${b.taps.join()}`);
  b.up(1, 10);
  b.up(2, 20);
  ok('and lifting the first does not pick it again', b.taps.join() === '10,20', `taps ${b.taps.join()}`);
}
{
  const b = control({ tapOnDown: true, forgiveDrift: true });
  b.down(1, 10);
  b.up(1, 14); // the finger slid two cells on
  ok('a finger that slides on the board takes the cursor with it', b.taps.join() === '10,14', `taps ${b.taps.join()}`);
}
{
  const b = control({ tapOnDown: true, forgiveDrift: true });
  b.down(1, 10);
  b.down(2, 11);
  b.up(1, 11); // the first finger drifted onto the cell the second one picked
  b.up(2, 11);
  ok(
    'a finger drifting onto the cell another has picked does not put it down',
    b.taps.join() === '10,11',
    `taps ${b.taps.join()}`,
  );
}

/*
 * A second tap that belongs to the first. The window listeners are the ones
 * under test here, so the presses are fired at the window itself: a press that
 * is taken away is one whose `stopImmediatePropagation` was called.
 */
{
  /** A press at the window, which says afterwards whether it was taken away. */
  const press = (x: number, y: number, at = performance.now()): boolean => {
    let taken = false;
    windowNode.fire('pointerdown', {
      pointerId: 1,
      clientX: x,
      clientY: y,
      timeStamp: at,
      stopImmediatePropagation: () => {
        taken = true;
      },
    });
    return taken;
  };

  press(100, 200);
  expectSecondTap();
  ok('the second tap of a pair is taken away', press(100, 200));

  press(100, 200);
  expectSecondTap();
  ok('a press in another place answers at once', !press(100, 260));

  press(100, 200);
  expectSecondTap();
  ok(
    'and so does one in the same place later on',
    !press(100, 200, performance.now() + 450),
  );

  // Judged press by press for as long as the window lasts, as a panel judges
  // them: all of a nervous triple-press belong to the gesture, not to the page.
  press(100, 200);
  expectSecondTap();
  press(100, 200);
  ok('a third press of the same flurry goes as well', press(100, 200));

  // A page brought up by a key or a screen reader, with no finger on it for a
  // while: there is no second half of a tap on the way to wait for.
  await new Promise((r) => setTimeout(r, 1100));
  expectSecondTap();
  ok('a page that no finger asked for takes nothing away', !press(100, 200));
}


/*
 * The difficulty dial, in its own 100 by 100 box. A press used to be clamped
 * into the sweep wherever it landed, so the middle of the knob set Blue belt
 * and a few pixels either side of the bottom set White belt or Black belt.
 */
{
  /** A point `r` from the middle, `deg` clockwise from 12 o'clock. */
  const at = (r: number, deg: number): [number, number] => {
    const a = (deg * Math.PI) / 180;
    return [50 + r * Math.sin(a), 50 - r * Math.cos(a)];
  };

  ok('the first stop answers', stopFor(...at(32, -120)) === 1);
  ok('and the last', stopFor(...at(32, 120)) === 6);
  ok('and the one straight up is the nearer of the middle two', stopFor(...at(32, 0)) === 4);
  ok('a press on a number answers too', stopFor(...at(44, -72)) === 2);
  ok('a press between two stops goes to the nearer', stopFor(...at(32, -60)) === 2);
  ok('half a stop past the end still means the end', stopFor(...at(32, -140)) === 1);

  ok('the middle of the knob is no angle at all', stopFor(50, 50) === null);
  ok('nor is a press just off it', stopFor(...at(6, 90)) === null);
  ok('straight down is the gap, not the first stop', stopFor(...at(24, 180)) === null);
  ok('a hair left of straight down neither', stopFor(...at(24, -175)) === null);
  ok('nor a hair right of it', stopFor(...at(24, 175)) === null);
  ok('a corner of its box is not the dial', stopFor(6, 94) === null);
  ok('nor the other corner', stopFor(94, 94) === null);
  ok('nor anything beyond the numbers', stopFor(...at(58, 0)) === null);
}


console.log(failures === 0 ? '\nAll good.' : `\n${failures} failed.`);
process.exit(failures === 0 ? 0 : 1);

/**
 * Moving a game to its new address, and taking the player's games with it.
 *
 * A DanDoku game is served from two places: its own GitHub Pages address,
 * which is where it grew up, and dandoku.com, which is where the collection
 * lives now. When the old address is retired it should not simply stop: the
 * links people saved, and the app they installed from it, have to keep
 * working. So the old address sends them on.
 *
 * What a browser keeps is kept per address, so the history, the settings and
 * the unfinished games at the old address are invisible to the new one, and
 * redirecting alone would strand them. They therefore travel in the link: the
 * old copy packs everything it holds into the fragment, the part after the
 * `#`, which a browser never sends to the server. The copy at the other end
 * reads it as it starts, merges it in and empties the link.
 *
 * Nothing is deleted at the old address. A player who never arrives, or who
 * arrives offline, still has everything where they left it.
 *
 * This module is meant to be lifted into the other games: it imports nothing
 * from the app around it. Give it the host to leave, the address to go to,
 * and two functions, one that hands over what this device holds and one that
 * takes delivery.
 */

export interface Relocation {
  /** Leave only when served from this host, exactly. */
  from: string;
  /** Where the game lives now, ending in a slash. */
  to: string;
  /** Everything this device holds, as something JSON can write. */
  pack: () => unknown;
  /** Take delivery. The app decides what merging means. */
  arrive: (carried: unknown) => void;
  /** Told when a link was carrying something that could not be read. */
  onBadLink?: (message: string) => void;
}

/** What a visit turned out to be. */
export type Outcome =
  /** Not the old address: nothing to do. */
  | 'stayed'
  /** The link was carrying games, and they were handed over. */
  | 'arrived'
  /** On the way to the new address; this page is going. */
  | 'leaving'
  /** The old address, but the new one did not answer. Play on here. */
  | 'unreachable';

/** The fragment key the games travel under, shared by the whole collection. */
const KEY = 'games';
const PLAIN = '1';
const SQUEEZED = '1z';

/**
 * A link long enough to be refused somewhere between here and the address
 * bar. Nothing a player can hold comes close: a full history and thirty
 * part-finished grids squeeze to a few tens of thousands of characters. It is
 * here so that the day something does, the games stay put instead of being
 * sent to an address that was quietly cut in half.
 */
const MAX_LINK = 200_000;

/** How long the new address is given to answer before we carry on without it. */
const RING_TIME = 4_000;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  // In chunks: the argument list of one call is not a place for a whole save.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  // URL-safe and unpadded, so that nothing on the way rewrites it.
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Gzip, where the browser has it. Everything since 2023 does. */
const canSqueeze = (): boolean =>
  typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

async function squeeze(bytes: Uint8Array): Promise<Uint8Array> {
  const piped = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(piped).arrayBuffer());
}

async function unsqueeze(bytes: Uint8Array): Promise<Uint8Array> {
  const piped = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(piped).arrayBuffer());
}

/** Everything this device holds, as the text that travels in a link. */
export async function pack(games: unknown): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(games));
  if (!canSqueeze()) return `${PLAIN}.${toBase64(json)}`;
  return `${SQUEEZED}.${toBase64(await squeeze(json))}`;
}

/** And back again. Anything that is not one of ours is refused by name. */
export async function unpack(payload: string): Promise<unknown> {
  const dot = payload.indexOf('.');
  const format = dot < 0 ? '' : payload.slice(0, dot);
  if (format !== PLAIN && format !== SQUEEZED) {
    throw new Error('That link does not carry saved games.');
  }

  let bytes: Uint8Array;
  try {
    bytes = fromBase64(payload.slice(dot + 1));
    if (format === SQUEEZED) bytes = await unsqueeze(bytes);
  } catch {
    throw new Error('That link is damaged, so the games in it could not be read.');
  }

  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    throw new Error('That link is damaged, so the games in it could not be read.');
  }
}

/**
 * The address as it was when the page opened.
 *
 * Taken as this module is loaded, which is before the game is built, because
 * the game reads `?v=` and `?p=` out of the address and then tidies them away.
 * By the time there is anything to send on, the query that chose the puzzle is
 * no longer in `window.location`, so what the player actually opened has to be
 * kept here or it cannot travel with them.
 */
const OPENED_AT = {
  search: window.location.search,
  hash: window.location.hash,
};

/** What this link is carrying, if it is carrying anything. */
function payloadInHash(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get(KEY);
}

/**
 * Emptied before the games are read out, so that a refresh cannot bring the
 * same ones in twice and they are not left sitting in the address bar.
 */
function clearPayload(): void {
  const url = new URL(window.location.href);
  const rest = new URLSearchParams(url.hash.replace(/^#/, ''));
  if (!rest.has(KEY)) return;
  rest.delete(KEY);
  const left = rest.toString();
  url.hash = left ? `#${left}` : '';
  window.history.replaceState(null, '', url.toString());
}

/**
 * The new address, carrying the games and whatever the old link already
 * carried. The query is what chooses the puzzle and the variants, so it goes
 * over untouched; anything already in the fragment is kept beside the games.
 */
function onwardLink(to: string, payload: string): string {
  const there = new URL(to);
  there.search = OPENED_AT.search;
  const fragment = new URLSearchParams(OPENED_AT.hash.replace(/^#/, ''));
  if (payload === '') fragment.delete(KEY);
  else fragment.set(KEY, payload);
  const left = fragment.toString();
  there.hash = left === '' ? '' : `#${left}`;
  return there.toString();
}

/**
 * Whether the new address is there to be moved to.
 *
 * Asked before leaving, because an address being right does not mean the game
 * is at it, and because a player may be offline with the app installed from
 * the old address. Either way the page at the other end could not load, so
 * this one stays put and is playable. Both copies answer with
 * `Access-Control-Allow-Origin`, so the answer can be read from here.
 */
async function answers(to: string): Promise<boolean> {
  try {
    const reply = await fetch(to, {
      method: 'HEAD',
      cache: 'no-store',
      // Bounded, because the game waits on this answer before it opens. A
      // network that refuses outright fails at once, but one that accepts the
      // connection and then says nothing, as a hotel portal does, would
      // otherwise hold the game shut for as long as it felt like.
      signal: AbortSignal.timeout(RING_TIME),
    });
    return reply.ok;
  } catch {
    return false;
  }
}

/**
 * Take delivery of anything this link was carrying. Synchronous as far as the
 * app is concerned: it has to finish before the game reads its own storage,
 * or the games would arrive after the menu had already been drawn from what
 * was there before.
 */
export async function takeDelivery(plan: Relocation): Promise<boolean> {
  const carried = payloadInHash(window.location.hash);
  if (carried === null) return false;
  clearPayload();

  try {
    plan.arrive(await unpack(carried));
    return true;
  } catch (error) {
    plan.onBadLink?.(
      error instanceof Error ? error.message : 'That link does not carry saved games.',
    );
    return false;
  }
}

/**
 * Leave for the new address, games and all, if this is the old one.
 *
 * `location.replace`, not an assignment: the old address should not sit in
 * the history for Back to bounce off. That only holds if the game has not
 * pushed a history entry of its own first, which it does the moment it opens
 * a puzzle, so this has to be settled before the game is built rather than
 * alongside it. The wait is bounded, and an address that cannot be reached
 * leaves the game to open where it stands.
 */
export async function leaveIfOldAddress(plan: Relocation): Promise<Outcome> {
  if (window.location.hostname !== plan.from) return 'stayed';
  if (!(await answers(plan.to))) return 'unreachable';

  let link: string;
  try {
    link = onwardLink(plan.to, await pack(plan.pack()));
  } catch {
    // Whatever went wrong packing, the move itself still matters more than
    // the luggage: go, and leave the games where they are.
    link = onwardLink(plan.to, '');
  }
  if (link.length > MAX_LINK) link = onwardLink(plan.to, '');

  window.location.replace(link);
  return 'leaving';
}

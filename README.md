# Sudoku Variants

A web sudoku where the variants mix freely: **X** (diagonals), **Jigsaw**
(irregular regions), **Hyper** (four extra windows) and **Colour** (nine
colour groups) can be toggled in any combination, from plain sudoku to all
four at once. Compact touch-first control scheme, a six-star level ladder,
and numbered-puzzle history per variant mix.

Vite + TypeScript, no runtime dependencies. `npm run dev`, `npm run build`.

## Puzzles

Every puzzle is generated locally, on a worker, and proven to have exactly one
solution. Ids are deterministic: `S3-10` (plain, level 3, puzzle 10), `X3-10`,
`XJHC6-1` — the same id builds the same grid on every device, so puzzles can
be shared as links.

Difficulty is measured, not asserted: the generator digs clues out under a
technique cap and rates each grid by the hardest step a solver is forced to
take (singles → locked candidates → subsets → x-wing → guesswork). The engine
works on per-puzzle *units* — rows, columns, regions, diagonals, windows,
colour groups — so every technique automatically speaks every variant.

Jigsaw regions are carved with 180° rotational symmetry; measured on the
X + Jigsaw + Hyper stack, random asymmetric carves admitted a solution 0/30
times while symmetric ones manage roughly 1 in 10, which retries absorb.
Colour classes are dealt from the solution (one cell of each digit per class),
so a colour layout can never fail to exist.

## Installing

It is a PWA: installable from the browser, and it runs offline. The service
worker precaches the app shell; puzzles are generated locally and work offline
from the start.

A new version is picked up on its own, and `Check for updates` under Settings /
Game asks the site at once for the player who would rather not wait. It says
what came of it and restarts the game if there is a new version; an unfinished
puzzle is safe, because it is stored as the page goes.

`npm run build` regenerates `dist/sw.js` from the actual build output, so the
precache list always matches the hashed filenames. `npm run icons` redraws the
app icons.

### Shared code: `tools/kit/` and `src/kit/`

Code the four DanDoku games share comes from
[dandoku-kit](https://github.com/THRD-GH/dandoku-kit): the build's own files in
`tools/kit/`, and in `src/kit/` the ones the game ships. **Do not edit anything
in either folder**: every build starts with `node tools/kit/kit.ts check`,
which compares those files against the hashes in `kit.lock.json` and stops the
build if one has been touched. Change the kit in its own repo, release a
version, then take it here with `node tools/kit/kit.ts take <version>`. What
each file does is the kit's README to say; `kit.lock.json` says which version
and which files this game holds. Anything this game needs that the kit does not
do belongs in a file of its own, outside both folders.

## Where the game lives

The game is served from dandoku.com/sudoku/ and from its own GitHub Pages
address, which it grew up at. The old address redirects to the new one, and
because a browser keeps saved games per address, a bare redirect would strand
every unfinished game at an address nobody could reach again. So the games
travel in the link: the old copy packs what it holds into the fragment, the new
one merges it in and empties the link. Nothing is deleted at the old address,
and merging keeps whichever copy of a puzzle is further on, so arriving a
second time with older games cannot undo newer progress.

The copy at the old address is not rebuilt with the game any more: since the
only page anyone reaches there is the one that passes them on, which does not
change, `.github/workflows/deploy.yml` is started by hand alone. dandoku.com is
built and published by the site's own repository.

`src/game/relocate.ts` is written to be lifted into the other DanDoku games,
which face the same move: it imports nothing from the app around it and is
given the host to leave, the address to go to, and a pair of functions that
hand over and take delivery of the games.

## Controls

The cell holds a *set* of digits: one digit displays as an answer, two or more
display as pencil marks. That single idea explains the whole keypad.

| Gesture | Effect |
| --- | --- |
| Tap a keypad digit | Toggle that digit in the selected cell |
| Hold a digit, or double-tap it | Force it in as the answer, tidying peer candidates |
| Hold CLEAR, or double-tap it | Empty the cell |
| Hold any cell | Empty it |

Keyboard: arrows move, 1 to 9 enter, Shift+digit forces, Z or Ctrl+Z undo,
Y or Shift+Z redo, H hint, C check, M fills marks, Escape pauses. Ctrl, Cmd and
Alt otherwise belong to the browser.

## The tests

```bash
npm test
```

The state, hint and dial checks below, and the quick half of the smoke test.
About a minute. `.github/workflows/test.yml` runs it on GitHub, along with the
shared script that plays each game at three sizes.

## Engine smoke test

```bash
node tools/smoke.ts
```

Generates a spread of puzzles across variant combinations and levels and
checks the invariants: valid layouts, unique solution, solution satisfies
every unit, deterministic rebuild. `--quick` leaves out the Black belt and the
heaviest mixes, which is where the minute and a half goes.

## Game state checks

```bash
node tools/state-test.ts
```

The rules that no screenshot would show: what a restart leaves behind, what a
finish stores, what counts as a wrong entry. Runs in a second.

## Hint checks

```bash
node tools/hint-test.ts
```

Fifteen puzzles played with nothing but hints, across the mixes and the belts,
with every reason read back against the board of that moment. A hint that says
"only one digit is left in it" about a cell showing two is the fault this
catches, and no screenshot would show it. Ten seconds.

## The rules behind a tap

Which press a click belongs to, what a second tap after a page has come up
does, and what the browser's Back button means are the kit's rules now, in
`src/kit/taps.ts`, `panels.ts` and `back.ts`. They are checked in the kit's own
repo, and the shared script plays this build through them:

```bash
node ../dandoku-kit/tests/play.ts dist
```

The one rule of its own left here is the difficulty dial, which has a check
of its own:

```bash
node tools/dial-test.ts
```

`stopFor` in `src/ui/dial.ts` says which stop a press means, and is kept apart
from the drawing so it can be read without a browser. The six stops answer, so
does half a stop of grace at each end of the sweep, and the hub, the gap at the
bottom where nothing is drawn, and the corners of its box are not the dial's.
Instant.

import * as backgrounds from '../game/backgrounds.ts';
import { exportBackup, importBackup, saveSettings } from '../game/storage.ts';
import type { InputStyle, KeypadSide, Settings } from '../game/storage.ts';
import { el } from '../kit/dom.ts';
import { openOverlay } from '../kit/panels.ts';
import { backgroundRow, buttons, choice, dataRow, sections, settingRow, switchRow, updateRow } from '../kit/settings.ts';
import { THEMES } from '../kit/theme.ts';
import type { AppContext } from './app-context.ts';

/** The settings that are on or off. */
type BooleanSetting = {
  [K in keyof Settings]: Settings[K] extends boolean ? K : never;
}[keyof Settings];

const INPUT_STYLES: { value: InputStyle; label: string }[] = [
  { value: 'gesture', label: 'Gestures' },
  { value: 'classic', label: 'Classic' },
];

/** Which side of the board the keypad stands on, beside it. */
const BOARD_SIDES: { value: KeypadSide; label: string }[] = [
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
];

/** Which way round the numbers and the tools are, under the board. */
const NUMBER_SIDES: { value: KeypadSide; label: string }[] = [
  { value: 'left', label: 'Numbers left' },
  { value: 'right', label: 'Numbers right' },
];

/**
 * Two sections, because one list had outgrown a phone: Game for how the puzzle
 * behaves and how you write into it, Display for how it looks and what the
 * device does.
 */
export function openSettings(ctx: AppContext): void {
  const { settings } = ctx;

  const flip = (key: BooleanSetting): void => {
    settings[key] = !settings[key];
    saveSettings(settings);
    if (key === 'keepAwake') ctx.applyWakeLock();
    // The board reads settings live, so it just needs a repaint.
    ctx.refreshBoard();
  };

  const toggle = (key: BooleanSetting, title: string, detail: string): HTMLElement =>
    switchRow(title, detail, () => settings[key], () => flip(key));

  /** One question, a button for each answer, any number of them on at once. */
  const group = (title: string, detail: string | null, answers: [BooleanSetting, string][]): HTMLElement =>
    settingRow(title, detail, buttons(answers.map(([key, label]) => ({ label, on: () => settings[key], press: () => flip(key) }))));

  const side = (key: 'landscapeSide' | 'keypadSide', title: string, detail: string, sides: typeof BOARD_SIDES): HTMLElement =>
    settingRow(
      title,
      detail,
      choice(sides, () => settings[key], (value) => {
        settings[key] = value;
        saveSettings(settings);
        ctx.applyKeypadSide();
      }),
    );

  openOverlay((close) => {
    const rows = sections({
      Game: [
        settingRow(
          'Input style',
          'Gestures: a tap pencils a candidate in, and holding a digit answers the cell. Classic: a NOTES switch on the keypad says which a tap does.',
          choice(INPUT_STYLES, () => settings.inputStyle, (style) => {
            settings.inputStyle = style;
            saveSettings(settings);
            // The play screen shows or hides its NOTES switch off this.
            ctx.refreshBoard();
          }),
        ),
        toggle('allowSingleCandidates', 'Allow single candidates', 'A single digit you tap in stays a pencil mark.'),
        toggle('autoRemoveCandidates', 'Tidy candidates', 'Holding a digit in as the answer removes it from the cells it rules out.'),
        toggle('instantCheck', 'Flag mistakes as you go', 'Marks a wrong entry at once, without pressing Check.'),
        group('Needs a hold', 'So a stray tap does nothing.', [
          ['clearNeedsLongClick', 'Clear'],
          ['hintNeedsLongClick', 'Hint'],
          ['undoNeedsLongClick', 'Undo'],
        ]),
        dataRow({
          app: 'sudoku-variants',
          name: 'Sudoku Variants',
          make: exportBackup,
          restore: importBackup,
          restored: () => {
            close();
            ctx.reload();
          },
        }),
        updateRow(),
      ],
      Display: [
        // Through the app, as the moon on the bar is: it marks the choice as a
        // choice, and remembers which dark theme to come back to.
        settingRow('Theme', null, choice(THEMES, () => settings.theme, (theme) => ctx.setTheme(theme))),
        backgroundRow(settings, backgrounds, () => {
          saveSettings(settings);
          ctx.applyBackground();
        }),
        /*
         * Two rows, each with one job. The keypad stands beside the board on a
         * phone held sideways and in a window too low for it to go underneath;
         * under the board the numbers and the tools stand side by side, and
         * that is the only place the second row shows.
         */
        side('landscapeSide', 'Keypad side in landscape', 'When the keypad is beside the board.', BOARD_SIDES),
        side('keypadSide', 'Keypad orientation', 'When the keypad is under the board.', NUMBER_SIDES),
        group('Highlight', null, [
          ['highlightPeers', 'What the cell sees'],
          ['highlightSameDigit', 'Same digit'],
        ]),
        toggle('showTimer', 'Show the timer', 'The clock keeps running either way.'),
        toggle('keepAwake', 'Keep the screen awake', 'While a puzzle is open.'),
      ],
    });

    const done = el('button', { class: 'btn primary' }, 'Done');
    done.addEventListener('click', close);
    return el('div', { class: 'panel' }, el('h2', {}, 'Settings'), rows, el('div', { class: 'panel-footer' }, done));
  });
}

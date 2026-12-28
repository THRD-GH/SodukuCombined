import { exportBackup, importBackup, saveSettings } from '../game/storage.ts';
import { openBackup, saveFile } from '../kit/stored.ts';
import { BACKGROUNDS, customPhoto, forgetPhoto, keepPhoto } from '../game/backgrounds.ts';
import type { InputStyle, KeypadSide, Settings, Theme } from '../game/storage.ts';
import { buildStamp, clear, el, many } from '../kit/dom.ts';
import { confirmDialog, openOverlay, toast } from '../kit/panels.ts';
import { askForUpdate } from '../kit/updates.ts';
import type { AppContext } from './app-context.ts';

/** Only the on/off settings belong on this screen. */
type BooleanSetting = {
  [K in keyof Settings]: Settings[K] extends boolean ? K : never;
}[keyof Settings];

interface Toggle {
  key: BooleanSetting;
  title: string;
  detail: string;
}

const TOGGLES: Toggle[] = [
  {
    key: 'allowSingleCandidates',
    title: 'Allow single candidates',
    detail: 'A single digit you tap in stays a pencil mark.',
  },
  {
    key: 'autoRemoveCandidates',
    title: 'Tidy candidates',
    detail: 'Holding a digit in as the answer removes it from the cells it rules out.',
  },
  {
    key: 'instantCheck',
    title: 'Flag mistakes as you go',
    detail: 'Marks a wrong entry at once, without pressing Check.',
  },
  {
    key: 'showTimer',
    title: 'Show the timer',
    detail: 'The clock keeps running either way.',
  },
  {
    key: 'keepAwake',
    title: 'Keep the screen awake',
    detail: 'While a puzzle is open.',
  },
];

/**
 * The settings that read as one question with several answers, each its own
 * switch: three buttons rather than three rows of their own. They were five
 * rows of small print saying much the same thing, which is what made this
 * screen longer than a phone.
 */
interface Group {
  title: string;
  /** Nothing where the name says it already. */
  detail: string | null;
  buttons: { key: BooleanSetting; label: string }[];
}

const GROUPS: Record<'holds' | 'highlight', Group> = {
  holds: {
    title: 'Needs a hold',
    detail: 'So a stray tap does nothing.',
    buttons: [
      { key: 'clearNeedsLongClick', label: 'Clear' },
      { key: 'hintNeedsLongClick', label: 'Hint' },
      { key: 'undoNeedsLongClick', label: 'Undo' },
    ],
  },
  highlight: {
    title: 'Highlight',
    detail: null,
    buttons: [
      { key: 'highlightPeers', label: 'What the cell sees' },
      { key: 'highlightSameDigit', label: 'Same digit' },
    ],
  },
};

const THEMES: { value: Theme; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'night', label: 'Night' },
  { value: 'contrast', label: 'High contrast' },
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

const INPUT_STYLES: { value: InputStyle; label: string }[] = [
  { value: 'gesture', label: 'Gestures' },
  { value: 'classic', label: 'Classic' },
];

/**
 * A row of buttons where exactly one is on — used for the settings that are a
 * choice rather than a switch.
 */
function picker<T extends string>(
  options: { value: T; label: string }[],
  current: () => T,
  choose: (value: T) => void,
): HTMLElement {
  const tabs = el('div', { class: 'tabs' });
  const draw = (): void => {
    clear(tabs);
    for (const option of options) {
      const on = current() === option.value;
      const button = el(
        'button',
        { class: `btn ${on ? 'on' : ''}`.trim(), 'aria-pressed': String(on) },
        option.label,
      );
      button.addEventListener('click', () => {
        choose(option.value);
        draw();
      });
      tabs.append(button);
    }
  };
  draw();
  return tabs;
}

/** A labelled row whose control sits underneath rather than beside it. */
const stacked = (title: string, detail: string | null, control: HTMLElement): HTMLElement =>
  el(
    'div',
    { class: 'setting stacked' },
    el('span', { class: 'label' }, title, detail === null ? null : el('small', {}, detail)),
    control,
  );

/**
 * Thumbnails for the backgrounds: none, the drawn presets, and the player's
 * own photo — which reads "Upload" until there is one.
 */
function backgroundPicker(ctx: AppContext): HTMLElement {
  const grid = el('div', { class: 'bg-grid', role: 'group', 'aria-label': 'Board background' });
  const file = el('input', { type: 'file', accept: 'image/*' });
  file.hidden = true;

  const choose = (id: string): void => {
    ctx.settings.background = id;
    saveSettings(ctx.settings);
    ctx.applyBackground();
    draw();
  };

  const thumb = (id: string, label: string, image: string | null): HTMLButtonElement => {
    const on = ctx.settings.background === id;
    const b = el(
      'button',
      { class: `bg-thumb ${on ? 'on' : ''}`.trim(), 'aria-pressed': String(on) },
      el('span', {}, label),
    );
    if (image !== null) b.style.backgroundImage = `url("${image}")`;
    return b;
  };

  const draw = (): void => {
    clear(grid);
    const none = thumb('none', 'None', null);
    none.addEventListener('click', () => choose('none'));
    grid.append(none);
    for (const preset of BACKGROUNDS) {
      const b = thumb(preset.id, preset.name, preset.image);
      b.addEventListener('click', () => choose(preset.id));
      grid.append(b);
    }
    const custom = customPhoto();
    const own = thumb('custom', custom === null ? 'Upload…' : 'Your photo', custom);
    own.addEventListener('click', () => (custom === null ? file.click() : choose('custom')));
    grid.append(own);
  };

  file.addEventListener('change', () => {
    const chosen = file.files?.[0];
    file.value = '';
    if (!chosen) return;
    void keepPhoto(chosen)
      .then((ok) => {
        if (!ok) {
          toast('Could not keep that photo. Storage is full or private.');
          return;
        }
        choose('custom');
        toast('Your photo is the background');
      })
      .catch(() => toast('Could not read that image'));
  });

  const upload = el('button', { class: 'btn' }, 'Upload a photo');
  upload.addEventListener('click', () => file.click());
  const remove = el('button', { class: 'btn' }, 'Remove photo');
  remove.addEventListener('click', () => {
    forgetPhoto();
    if (ctx.settings.background === 'custom') choose('none');
    else draw();
  });

  // How far the picture fades into the page colour.
  const dim = el('input', {
    type: 'range',
    min: 0,
    max: 100,
    value: Math.round(ctx.settings.backgroundDim * 100),
    'aria-label': 'Background dim',
  });
  const dimOut = el('output', {}, `${Math.round(ctx.settings.backgroundDim * 100)}%`);
  dim.addEventListener('input', () => {
    ctx.settings.backgroundDim = Number(dim.value) / 100;
    dimOut.textContent = `${dim.value}%`;
    saveSettings(ctx.settings);
    ctx.applyBackground();
  });

  draw();
  return el(
    'div',
    {},
    grid,
    el('label', { class: 'bg-dim' }, 'Dim', dim, dimOut),
    el('div', { class: 'tabs', style: 'margin-top: 8px' }, upload, remove, file),
  );
}

export function openSettings(ctx: AppContext): void {
  openOverlay((close) => {
    /*
     * Two sections, because one list had outgrown a phone: Game for how the
     * puzzle behaves and how you write into it, Display for how it looks and
     * what the device does. The rows are built once and re-homed on switch,
     * so a half-flipped toggle keeps its state when you change tabs.
     */
    const themeRow = stacked(
      'Theme',
      null,
      // Through the app, as the moon on the bar is: it marks the choice as a
      // choice, remembers which dark theme to come back to, and repaints the
      // moon sitting on the bar under this panel.
      picker(THEMES, () => ctx.settings.theme, (theme) => ctx.setTheme(theme)),
    );
    const inputRow = stacked(
      'Input style',
      'Gestures: a tap pencils a candidate in, and holding a digit answers the cell. Classic: a NOTES switch on the keypad says which a tap does.',
      picker(
        INPUT_STYLES,
        () => ctx.settings.inputStyle,
        (style) => {
          ctx.settings.inputStyle = style;
          saveSettings(ctx.settings);
          // The play screen shows or hides its NOTES switch off this.
          ctx.refreshBoard();
        },
      ),
    );
    const backgroundRow = stacked(
      'Background',
      'Behind every screen. Your own photo stays on this device.',
      backgroundPicker(ctx),
    );
    /*
     * Two rows, each with one job. The keypad stands beside the board on a
     * phone held sideways and in a window too low for it to go underneath;
     * under the board the numbers and the tools stand side by side, and that
     * is the only place the second row shows.
     */
    const sideRow = (
      title: string,
      detail: string,
      sides: { value: KeypadSide; label: string }[],
      key: 'landscapeSide' | 'keypadSide',
    ): HTMLElement =>
      stacked(
        title,
        detail,
        picker(
          sides,
          () => ctx.settings[key],
          (side) => {
            ctx.settings[key] = side;
            saveSettings(ctx.settings);
            ctx.applyKeypadSide();
          },
        ),
      );
    const boardSideRow = sideRow(
      'Keypad side in landscape',
      'When the keypad is beside the board.',
      BOARD_SIDES,
      'landscapeSide',
    );
    const keypadRow = sideRow(
      'Keypad orientation',
      'When the keypad is under the board.',
      NUMBER_SIDES,
      'keypadSide',
    );

    /*
     * A real button with a switch role, not a clickable box: these rows were
     * plain divs, which a keyboard could not reach and a screen reader read as
     * nothing at all. Kakuro's row, so the two games answer alike.
     */
    const toggleRow = (toggle: Toggle): HTMLElement => {
      const knob = el('span', { class: 'switch', 'aria-hidden': 'true' });
      const row = el(
        'button',
        { class: 'setting', type: 'button', role: 'switch' },
        el('span', { class: 'label' }, toggle.title, el('small', {}, toggle.detail)),
        knob,
      );
      const paint = (): void => {
        const on = ctx.settings[toggle.key];
        knob.classList.toggle('on', on);
        row.setAttribute('aria-checked', String(on));
      };
      row.addEventListener('click', () => {
        ctx.settings[toggle.key] = !ctx.settings[toggle.key];
        saveSettings(ctx.settings);
        paint();
        if (toggle.key === 'keepAwake') ctx.applyWakeLock();
        // The board reads settings live, so it just needs a repaint.
        ctx.refreshBoard();
      });
      paint();
      return row;
    };

    /** One question, a button for each answer, any number of them on at once. */
    const groupRow = (group: Group): HTMLElement => {
      const tabs = el('div', { class: 'tabs' });
      for (const { key, label } of group.buttons) {
        const button = el('button', { class: 'btn', type: 'button' }, label);
        const paint = (): void => {
          const on = ctx.settings[key];
          button.classList.toggle('on', on);
          button.setAttribute('aria-pressed', String(on));
        };
        button.addEventListener('click', () => {
          ctx.settings[key] = !ctx.settings[key];
          saveSettings(ctx.settings);
          paint();
          ctx.refreshBoard();
        });
        paint();
        tabs.append(button);
      }
      return stacked(group.title, group.detail, tabs);
    };
    const rows = (keys: BooleanSetting[]): HTMLElement[] =>
      keys.map((key) => {
        const toggle = TOGGLES.find((t) => t.key === key);
        if (!toggle) throw new Error(`no such setting: ${key}`);
        return toggleRow(toggle);
      });

    /*
     * Everything lives in localStorage, which a browser can clear without
     * warning. A file you keep is the only real protection for a long history.
     * At the end of Game, where the other DanDoku games keep it: it was under
     * both tabs here, which is one more thing to read twice.
     */
    const save = el('button', { class: 'btn' }, 'Export data');
    save.addEventListener('click', () => {
      saveFile('sudoku-variants-backup.json', exportBackup());
      toast('Backup downloaded');
    });

    const file = el('input', { type: 'file', accept: 'application/json,.json' });
    file.hidden = true;
    file.addEventListener('change', () => {
      const chosen = file.files?.[0];
      file.value = '';
      if (!chosen) return;
      void openBackup(chosen, 'sudoku-variants', 'Sudoku Variants', importBackup)
        .then((counts) => {
          close();
          ctx.reload();
          const left = counts.dropped === 0 ? '' : `, leaving out ${many(counts.dropped, 'game')} that could not be read`;
          toast(`Restored ${many(counts.history, 'puzzle')} and ${many(counts.saves, 'game')}${left}`);
        })
        .catch((err: unknown) => {
          toast(err instanceof Error ? err.message : 'Could not read that file');
        });
    });

    const load = el('button', { class: 'btn' }, 'Import data');
    load.addEventListener('click', () =>
      confirmDialog(
        'Replace your history and saved games with a backup file?',
        () => file.click(),
        'Choose file',
      ),
    );

    const dataRow = stacked(
      'Your data',
      'History, settings and unfinished games as a file you keep.',
      el('div', { class: 'tabs' }, save, load, file),
    );

    // The game carries its own copy and updates itself when the site has a new
    // one, so this is for the player who would rather ask than wait.
    const update = el('button', { class: 'btn' }, 'Check for updates');
    update.addEventListener('click', () => void askForUpdate(update, toast));

    const updateRow = stacked(
      'This app',
      `${buildStamp()}. This asks the site now, and restarts the app if there is a new version.`,
      el('div', { class: 'tabs' }, update),
    );

    const gameRows: HTMLElement[] = [
      inputRow,
      ...rows(['allowSingleCandidates', 'autoRemoveCandidates', 'instantCheck']),
      groupRow(GROUPS.holds),
      dataRow,
      updateRow,
    ];
    const displayRows: HTMLElement[] = [
      themeRow,
      backgroundRow,
      boardSideRow,
      keypadRow,
      groupRow(GROUPS.highlight),
      ...rows(['showTimer', 'keepAwake']),
    ];

    let section: 'game' | 'display' = 'game';
    const body = el('div', {});
    const drawBody = (): void => {
      clear(body);
      body.append(...(section === 'game' ? gameRows : displayRows));
    };
    const sectionTabs = picker(
      [
        { value: 'game', label: 'Game' },
        { value: 'display', label: 'Display' },
      ],
      () => section,
      (value) => {
        section = value;
        drawBody();
      },
    );
    drawBody();

    const done = el('button', { class: 'btn primary' }, 'Done');
    done.addEventListener('click', close);

    return el(
      'div',
      { class: 'panel' },
      el('h2', {}, 'Settings'),
      el('div', { class: 'section-tabs' }, sectionTabs),
      body,
      el('div', { class: 'panel-footer' }, done),
    );
  });
}

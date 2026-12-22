import { nextTheme } from '../game/storage.ts';
import type { Settings, Theme } from '../game/storage.ts';
import type { AppContext } from './app-context.ts';
import { clear, el } from '../kit/dom.ts';
import { moonIcon, sunIcon } from './icons.ts';

/**
 * A moon on the bar: one tap between day and dark, from the main page.
 *
 * The theme is the setting most likely to be wanted while playing, since the
 * room goes dark around a game that is already open, and it was three taps
 * down a panel that covers the screen while you choose.
 *
 * Three themes still share one button. It swaps day against whichever *dark*
 * theme is in use, so a player who chose High contrast is given day and then
 * High contrast back, rather than being moved to Night by a tap that said
 * nothing about it. That rule is `nextTheme`, in storage beside the setting it
 * reads.
 *
 * The icon is the theme you will get, not the one you are in: a moon in
 * daylight, a sun in the dark. Drawn, as every other icon here is, because as
 * characters the two arrive as coloured emoji on some phones and as a box on
 * others.
 *
 * This is kakuro's button, copied so that the games work alike.
 */

const LABEL: Record<Theme, string> = {
  day: 'Switch to day',
  night: 'Switch to night',
  contrast: 'Switch to high contrast',
};

function paint(button: HTMLElement, settings: Settings): void {
  const next = nextTheme(settings);
  clear(button);
  button.append(next === 'day' ? sunIcon() : moonIcon());
  button.setAttribute('aria-label', LABEL[next]);
  button.setAttribute('title', LABEL[next]);
}

export function themeToggle(ctx: AppContext): HTMLElement {
  const button = el('button', { class: 'icon-button theme-toggle', type: 'button' });
  paint(button, ctx.settings);
  button.addEventListener('click', () => ctx.setTheme(nextTheme(ctx.settings)));
  return button;
}

/**
 * Repaint every toggle in the document, after the theme has changed anywhere.
 * The Theme row in Settings sits over a bar that still has one of these on it,
 * and a moon over a dark page would be a button lying about what it does.
 */
export function paintThemeToggles(settings: Settings): void {
  for (const button of document.querySelectorAll<HTMLElement>('.theme-toggle')) paint(button, settings);
}

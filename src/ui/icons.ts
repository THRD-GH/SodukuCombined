import { type Shape, icon, line } from '../kit/icons.ts';

/**
 * The drawings that only this game has. All the others come from kit/icons.ts,
 * and these are drawn with the same pen, on the same grid of 16.
 */

/** A pencil, for the classic style's NOTES switch: at a slant, with a nib line across it. */
export const pencilIcon = (size = 15): SVGSVGElement =>
  icon(size, line('M2.667 13.333 3.667 9.667 10.667 2.667 13.333 5.333 6.333 12.333Z', 1.333), line('M9 4.333 11.667 7', 1.333));

const arrow = (...paths: string[]): SVGSVGElement => icon(19, ...paths.map((d): Shape => line(d, 1.533)));

/** Undo: a hooked arc pointing back on itself. */
export const undoArrow = (): SVGSVGElement =>
  arrow('M4.667 6H10a3.333 3.333 0 0 1 0 6.667H6.667', 'M7.333 3.333 4.667 6 7.333 8.667');

/** Redo: the same the other way about, so the two are unmistakably a pair. */
export const redoArrow = (): SVGSVGElement =>
  arrow('M11.333 6H6a3.333 3.333 0 0 0 0 6.667H9.333', 'M8.667 3.333 11.333 6 8.667 8.667');

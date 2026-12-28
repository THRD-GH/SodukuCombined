const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * The checkerboard that stands for transparency everywhere it is drawn — a
 * bordered square with alternate cells filled, so it reads as "what shows
 * through" rather than as any particular colour.
 */
export function transparencyIcon(size = 15): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');

  const cell = 3;
  const origin = 2;
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      if ((row + col) % 2 !== 0) continue;
      const square = document.createElementNS(SVG_NS, 'rect');
      square.setAttribute('x', String(origin + col * cell));
      square.setAttribute('y', String(origin + row * cell));
      square.setAttribute('width', String(cell));
      square.setAttribute('height', String(cell));
      square.setAttribute('fill', 'currentColor');
      square.setAttribute('opacity', '0.75');
      svg.append(square);
    }
  }

  const frame = document.createElementNS(SVG_NS, 'rect');
  frame.setAttribute('x', '1.5');
  frame.setAttribute('y', '1.5');
  frame.setAttribute('width', '13');
  frame.setAttribute('height', '13');
  frame.setAttribute('rx', '2');
  frame.setAttribute('fill', 'none');
  frame.setAttribute('stroke', 'currentColor');
  frame.setAttribute('stroke-width', '1.3');
  svg.append(frame);

  return svg;
}

/** A pencil, for the classic style's NOTES switch. */
export function pencilIcon(size = 15): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');

  const group = document.createElementNS(SVG_NS, 'g');
  group.setAttribute('fill', 'none');
  group.setAttribute('stroke', 'currentColor');
  group.setAttribute('stroke-width', '2');
  group.setAttribute('stroke-linecap', 'round');
  group.setAttribute('stroke-linejoin', 'round');

  // Body at a slant, tip towards the lower left, a nib line across it.
  const body = document.createElementNS(SVG_NS, 'path');
  body.setAttribute('d', 'M4 20 L5.5 14.5 L16 4 L20 8 L9.5 18.5 Z');
  const nib = document.createElementNS(SVG_NS, 'path');
  nib.setAttribute('d', 'M13.5 6.5 L17.5 10.5');

  group.append(body, nib);
  svg.append(group);
  return svg;
}

/** A clock face, shown in place of the time when the clock is hidden. */
export function clockIcon(size = 20): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');

  const group = document.createElementNS(SVG_NS, 'g');
  group.setAttribute('fill', 'none');
  group.setAttribute('stroke', 'currentColor');
  group.setAttribute('stroke-width', '2');
  group.setAttribute('stroke-linecap', 'round');
  group.setAttribute('stroke-linejoin', 'round');

  const face = document.createElementNS(SVG_NS, 'circle');
  face.setAttribute('cx', '12');
  face.setAttribute('cy', '13');
  face.setAttribute('r', '8');

  // Hands at roughly ten past two, which reads as a clock at any size.
  const hands = document.createElementNS(SVG_NS, 'path');
  hands.setAttribute('d', 'M12 8.5V13h3.5');

  // A small crown, so it is a stopwatch rather than a plain circle.
  const crown = document.createElementNS(SVG_NS, 'path');
  crown.setAttribute('d', 'M9.5 2.5h5');

  group.append(face, hands, crown);
  svg.append(group);
  return svg;
}

/**
 * The undo arrow: a hooked arc pointing back on itself. `mirrored` flips it
 * horizontally for redo, so the pair is unmistakably the same gesture in
 * opposite directions.
 */
export function undoArrow(mirrored = false): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '19');
  svg.setAttribute('height', '19');
  svg.setAttribute('aria-hidden', 'true');

  const group = document.createElementNS(SVG_NS, 'g');
  if (mirrored) group.setAttribute('transform', 'translate(24,0) scale(-1,1)');
  group.setAttribute('fill', 'none');
  group.setAttribute('stroke', 'currentColor');
  group.setAttribute('stroke-width', '2.3');
  group.setAttribute('stroke-linecap', 'round');
  group.setAttribute('stroke-linejoin', 'round');

  const arc = document.createElementNS(SVG_NS, 'path');
  arc.setAttribute('d', 'M7 9h8a5 5 0 0 1 0 10h-5');

  const head = document.createElementNS(SVG_NS, 'polyline');
  head.setAttribute('points', '11,5 7,9 11,13');

  group.append(arc, head);
  svg.append(group);
  return svg;
}

/**
 * A waste bin, for the control that throws a parked game away. A cross reads
 * as "close" or "dismiss" more than it reads as "delete", and this sits beside
 * a row that opens the puzzle — the two need to be unmistakable.
 */
export function binIcon(size = 17): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.9');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const add = (d: string): void => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  };

  // Lid, with the handle above it, then the tapering body and two ribs.
  add('M4 7h16');
  add('M10 4h4');
  add('M6.5 7l1 12.2a1.8 1.8 0 0 0 1.8 1.8h5.4a1.8 1.8 0 0 0 1.8-1.8L17.5 7');
  add('M10.2 10.6v6.6');
  add('M13.8 10.6v6.6');

  return svg;
}

/* ------------------------------------------------------------- the title bar
 *
 * The four buttons at the end of the bar, copied from kakuro so that the
 * DanDoku games carry the same shapes. They are drawn rather than typed
 * because as characters a cog and a moon arrive as coloured emoji on some
 * phones and as a box on others. Everything below this line is kakuro's code:
 * change it there as well as here, or the family drifts apart again.
 */

const NS = SVG_NS;

function icon(...parts: [string, Record<string, string>][]): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const [tag, attrs] of parts) {
    const node = document.createElementNS(NS, tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    svg.append(node);
  }
  return svg;
}

/** Stroked outline: the curves and arrowheads. */
const line = {
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': '1.6',
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
};

/**
 * A crescent: the dark themes.
 *
 * Two discs of the same radius, one bitten out of the other, worked out rather
 * than eyeballed — a disc at (8, 7.9) and the bite at (11.4, 4.5), both r=5.4,
 * which draws between 2.6 and 13.1 across and 2.8 and 13.3 down: the box the
 * chart and the cog beside it keep to.
 */
export const moonIcon = (): SVGSVGElement =>
  icon(['path', { ...line, d: 'M6.28 2.78A5.4 5.4 0 1 0 13.12 9.62A5.4 5.4 0 0 1 6.28 2.78Z' }]);

/** The sun: day. A disc and eight rays, each as short as the gap it stands off. */
export const sunIcon = (): SVGSVGElement =>
  icon(
    ['circle', { ...line, cx: '8', cy: '8', r: '3.1' }],
    [
      'path',
      {
        ...line,
        d: 'M8 1.4v1.5M8 13.1v1.5M1.4 8h1.5M13.1 8h1.5M3.35 3.35l1.05 1.05M11.6 11.6l1.05 1.05M12.65 3.35l-1.05 1.05M4.4 11.6l-1.05 1.05',
      },
    ],
  );

/**
 * The triangle in front of a list that folds away: down when it is open, right
 * when it is shut.
 *
 * Drawn rather than typed, like the cog and the moon, but for a second reason:
 * the triangle characters are not in the game's own letters, so Windows went
 * through every font on the machine to find one, and Stats opened up to eight
 * tenths of a second late the first time after a start.
 */
export const caretIcon = (open: boolean): SVGSVGElement => {
  const svg = icon(['path', { fill: 'currentColor', d: open ? 'M3.6 6.2h8.8L8 11.2z' : 'M6.2 3.6 11.2 8l-5 4.4z' }]);
  svg.setAttribute('class', 'caret');
  return svg;
};

/** Stats: a chart of three bars, rising, on its baseline. */
export const statsIcon = (): SVGSVGElement =>
  icon(['path', { ...line, d: 'M2.5 14h11M4.5 11.5V9M8 11.5V5.5M11.5 11.5V2.5' }]);

/** How to play: a question mark in a ring. */
export const helpIcon = (): SVGSVGElement =>
  icon(
    ['circle', { ...line, cx: '8', cy: '8', r: '6.4' }],
    ['path', { ...line, d: 'M6.1 6.2a1.95 1.95 0 1 1 2.75 1.78c-.55.25-.85.7-.85 1.3v.45' }],
    ['circle', { cx: '8', cy: '11.6', r: '0.95', fill: 'currentColor' }],
  );

/**
 * A cog of eight teeth, worked out rather than typed: as the ⚙ character
 * several phones drew it as a coloured emoji, and others as a speck.
 */
const COG = ((): string => {
  const teeth = 8;
  const outer = 6.9;
  const inner = 5.1;
  const half = Math.PI / teeth;
  const points: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const at = (i * 2 * Math.PI) / teeth - Math.PI / 2;
    const corners: [number, number][] = [
      [inner, -half * 0.62],
      [outer, -half * 0.36],
      [outer, half * 0.36],
      [inner, half * 0.62],
    ];
    for (const [radius, offset] of corners) {
      points.push(`${(8 + radius * Math.cos(at + offset)).toFixed(2)} ${(8 + radius * Math.sin(at + offset)).toFixed(2)}`);
    }
  }
  return `M${points.join('L')}Z`;
})();

/** Settings. */
export const settingsIcon = (): SVGSVGElement =>
  icon(
    ['path', { ...line, 'stroke-width': '1.4', d: COG }],
    ['circle', { ...line, 'stroke-width': '1.4', cx: '8', cy: '8', r: '2.1' }],
  );

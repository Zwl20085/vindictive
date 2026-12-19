/**
 * Vindictive's own icon set: simple geometric line drawings on a 20 x 20 grid,
 * 1.5 px stroke, square caps and mitred joins. Rendered as inline SVG, 16 or 20 px. No icon
 * dependency, no emoji, no unicode glyphs. See docs/DESIGN.md.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Path data per icon; every entry is stroked, none filled unless it starts with `F:`. */
const ICONS = {
  today: ['M4 5.5h12v10.5H4z', 'M4 8.5h12', 'M7 3.5v3M13 3.5v3', 'F:M10 10.5a1.75 1.75 0 1 1 0 3.5a1.75 1.75 0 1 1 0-3.5z'],
  upcoming: ['M4 5.5h12v10.5H4z', 'M4 8.5h12', 'M7 3.5v3M13 3.5v3', 'M8 12.25h4.5M11 10.5l1.75 1.75L11 14'],
  inbox: ['M3.5 11l2-6.5h9l2 6.5v4.5h-13z', 'M3.5 11h4l1 2h3l1-2h4'],
  pin: ['M8 3.5h4l-.5 4.5l2.5 2.5v1H6v-1L8.5 8z', 'M10 11.5v5'],
  completed: ['M10 3.5a6.5 6.5 0 1 1 0 13a6.5 6.5 0 1 1 0-13z', 'M7 10.25l2 2l4-4.25'],
  board: ['M3.5 4h4v12h-4zM8 4h4v8H8zM12.5 4h4v10h-4z'],
  calendar: ['M3.5 5h13v11h-13z', 'M3.5 8h13', 'M7 3v3.5M13 3v3.5', 'M6.5 10.5h1M9.5 10.5h1M12.5 10.5h1M6.5 13h1M9.5 13h1'],
  tag: ['M3.5 3.5h6l7 7l-6 6l-7-7z', 'F:M7 6a1 1 0 1 1 0 2a1 1 0 1 1 0-2z'],
  settings: ['M4 6h12M4 10h12M4 14h12', 'F:M7.5 4.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 1 1 0-3z', 'F:M12.5 8.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 1 1 0-3z', 'F:M9 12.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 1 1 0-3z'],
  search: ['M9 4a5 5 0 1 1 0 10a5 5 0 1 1 0-10z', 'M12.75 12.75l3.75 3.75'],
  filter: ['M3.5 5h13M6 10h8M8.5 15h3'],
  plus: ['M10 4v12M4 10h12'],
  flag: ['M5.5 16.5v-13', 'M5.5 4h9l-2 3.5l2 3.5h-9'],
  clock: ['M10 3.5a6.5 6.5 0 1 1 0 13a6.5 6.5 0 1 1 0-13z', 'M10 6.5V10l2.5 1.5'],
  bell: ['M5.5 13.5V9a4.5 4.5 0 0 1 9 0v4.5l1.5 1.5h-12z', 'M8.5 16.5h3'],
  location: ['M10 17s-5-4.75-5-8.5a5 5 0 0 1 10 0c0 3.75-5 8.5-5 8.5z', 'M10 6.75a1.75 1.75 0 1 1 0 3.5a1.75 1.75 0 1 1 0-3.5z'],
  repeat: ['M4.5 9V7.5a2 2 0 0 1 2-2h9l-2-2', 'M15.5 11v1.5a2 2 0 0 1-2 2h-9l2 2'],
  chevronLeft: ['M12 5l-5 5l5 5'],
  chevronRight: ['M8 5l5 5l-5 5'],
  chevronDown: ['M5 8l5 5l5-5'],
  close: ['M5.5 5.5l9 9M14.5 5.5l-9 9'],
  trash: ['M4 6h12', 'M8 6V4h4v2', 'M5.5 6l.75 10.5h7.5L14.5 6', 'M8.5 9v4.5M11.5 9v4.5'],
  more: ['F:M4.5 8.75a1.25 1.25 0 1 1 0 2.5a1.25 1.25 0 1 1 0-2.5z', 'F:M10 8.75a1.25 1.25 0 1 1 0 2.5a1.25 1.25 0 1 1 0-2.5z', 'F:M15.5 8.75a1.25 1.25 0 1 1 0 2.5a1.25 1.25 0 1 1 0-2.5z'],
  edit: ['M4 16l.75-3.25L13 4.5l2.5 2.5l-8.25 8.25z', 'M11.5 6l2.5 2.5'],
  snooze: ['M14.5 12.5A6 6 0 0 1 7.5 5.5a6 6 0 1 0 7 7z'],
  undo: ['M7 5L4 8l3 3', 'M4 8h7.5a4.5 4.5 0 0 1 0 9H8'],
  check: ['M4.5 10.5l3.5 3.5l7.5-8'],
  note: ['M5 3.5h7l3 3v10H5z', 'M12 3.5v3h3', 'M7.5 10h5M7.5 13h5'],
  reading: ['M3.5 5c2.5-1 4.5-1 6.5.5v11c-2-1.5-4-1.5-6.5-.5z', 'M16.5 5c-2.5-1-4.5-1-6.5.5v11c2-1.5 4-1.5 6.5-.5z'],
  deadline: ['M6 3.5h8M6 16.5h8', 'M7 3.5c0 3.5 6 3.5 6 6.5s-6 3-6 6.5', 'M13 3.5c0 3.5-6 3.5-6 6.5'],
  event: ['M3.5 5h13v11h-13z', 'M3.5 8h13', 'M7 3v3.5M13 3v3.5', 'M7 12.5l2 1.5l4-3.5'],
  task: ['M4 4h12v12H4z', 'M7 10.25l2 2l4-4.25'],
  external: ['M11.5 4H16v4.5', 'M16 4l-6.5 6.5', 'M14 11.5V16H4V6h4.5'],
  folder: ['M3.5 5.5h5l1.5 1.5h6.5v8.5h-13z'],
  sidebar: ['M3.5 4.5h13v11h-13z', 'M8 4.5v11'],
  alert: ['M10 3.5l7 12.5H3z', 'M10 8.5v3.5', 'F:M10 13.25a.9.9 0 1 1 0 1.8a.9.9 0 1 1 0-1.8z'],
  keyboard: ['M3 6h14v8.5H3z', 'M6 9h1M9.5 9h1M13 9h1M7 11.75h6'],
  grip: ['F:M7.5 5a1 1 0 1 1 0 2a1 1 0 1 1 0-2zM12.5 5a1 1 0 1 1 0 2a1 1 0 1 1 0-2zM7.5 9a1 1 0 1 1 0 2a1 1 0 1 1 0-2zM12.5 9a1 1 0 1 1 0 2a1 1 0 1 1 0-2zM7.5 13a1 1 0 1 1 0 2a1 1 0 1 1 0-2zM12.5 13a1 1 0 1 1 0 2a1 1 0 1 1 0-2z'],
  sun: ['M10 6.5a3.5 3.5 0 1 1 0 7a3.5 3.5 0 1 1 0-7z', 'M10 2.5v1.75M10 15.75v1.75M2.5 10h1.75M15.75 10h1.75M4.7 4.7l1.25 1.25M14.05 14.05l1.25 1.25M4.7 15.3l1.25-1.25M14.05 5.95l1.25-1.25'],
  moon: ['M15 12.5A6 6 0 0 1 7.5 5a6 6 0 1 0 7.5 7.5z'],
  cloud: ['M6 15.5a3.5 3.5 0 0 1-.25-7A4.5 4.5 0 0 1 14.5 8a3.75 3.75 0 0 1 0 7.5z'],
  partly: ['M7 3.5v1.25M3.5 7h1.25M4.5 4.5l.9.9M10 5.4a3 3 0 0 0-4.6 3.5', 'M7.5 16a3 3 0 0 1-.2-6a3.9 3.9 0 0 1 7.45-.6A3.25 3.25 0 0 1 14.5 16z'],
  rain: ['M6 12.5a3.5 3.5 0 0 1-.25-7A4.5 4.5 0 0 1 14.5 5a3.75 3.75 0 0 1 0 7.5z', 'M7 15l-.75 2M10.5 15l-.75 2M14 15l-.75 2'],
  snow: ['M6 12.5a3.5 3.5 0 0 1-.25-7A4.5 4.5 0 0 1 14.5 5a3.75 3.75 0 0 1 0 7.5z', 'F:M7 15a.8.8 0 1 1 0 1.6a.8.8 0 1 1 0-1.6zM10.5 15.5a.8.8 0 1 1 0 1.6a.8.8 0 1 1 0-1.6zM14 15a.8.8 0 1 1 0 1.6a.8.8 0 1 1 0-1.6z'],
  storm: ['M6 12.5a3.5 3.5 0 0 1-.25-7A4.5 4.5 0 0 1 14.5 5a3.75 3.75 0 0 1 0 7.5z', 'M10.5 12l-1.5 2.5h2.5l-1.5 2.5'],
  fog: ['M4 7.5h12M3 10.5h14M5 13.5h10'],
  menu: ['M4 6h12M4 10h12M4 14h12'],
  arrowRight: ['M4 10h12M11.5 5.5L16 10l-4.5 4.5'],
  stage: ['M3.5 5.5h4M3.5 10h8M3.5 14.5h13'],
  score: ['M4 4h5v5H4z', 'M11 4h5v5h-5z', 'M4 11h5v5H4z', 'F:M10.25 10.25h6.5v6.5h-6.5z'],
  restore: ['M4.5 10a5.5 5.5 0 1 0 1.6-3.9', 'M4.5 3.5v3h3'],
} as const satisfies Record<string, readonly string[]>;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

/** An inline SVG icon, `size` 16 or 20 px; decorative (`aria-hidden`) — label the control instead. */
export function icon(name: IconName, size: 16 | 20 = 16): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', `icon icon-${name}`);
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of ICONS[name]) {
    const path = document.createElementNS(SVG_NS, 'path');
    const filled = d.startsWith('F:');
    path.setAttribute('d', filled ? d.slice(2) : d);
    path.setAttribute('fill', filled ? 'currentColor' : 'none');
    path.setAttribute('stroke', filled ? 'none' : 'currentColor');
    if (!filled) {
      path.setAttribute('stroke-width', '1.5');
      path.setAttribute('stroke-linecap', 'square');
      path.setAttribute('stroke-linejoin', 'miter');
    }
    svg.append(path);
  }
  return svg;
}

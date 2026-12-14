// Original, local-only line drawings; no external icon fonts or remotely loaded images.
const drawings = {
  calendar: 'M4 6h16v15H4z M8 3v5m8-5v5M4 11h16M8 15h2m4 0h2m-8 3h2',
  news: 'M8 5H5v16h14V5h-3M9 3h6v4H9z M8 11h8m-8 4h8m-8 3h5',
  book: 'M3 5q5-1 9 2 4-3 9-2v13q-5-1-9 2-4-3-9-2z M12 7v13',
  card: 'M3 5h18v14H3z M3 9h18 M6 15h4m6-1h2',
  office: 'M3 21h18M5 21V4h9v17m0-11h5v11M8 8h.5m2 0h.5M8 12h.5m2 0h.5M8 16h3v5m5.5-7h.1',
  file: 'M6 3h8l4 4v14H6z M14 3v5h4m-9 5h6m-6 3h4',
  wallet: 'M3 7h17v12H3z M4 7l12-4 1 4m-2 4h5v4h-5z',
  finance: 'M3 10l9-7 9 7M5 9v11h14V9M9 9l3 4 3-4m-3 4v4m-3-4h6m-6 2h6',
  course: 'M2 8l10-5 10 5-10 5z M6 11v5q6 4 12 0v-5m3-2v6',
  board: 'M3 4h18v13H3zM9 20h6m-3-3v3m-6-8 3-3 3 2 5-4',
  hall: 'M3 9l9-6 9 6H3zm2 2v7m4-7v7m6-7v7m4-7v7M3 21h18',
  ball: 'M12 3a9 9 0 1 1-.01 0z M4 10q6 1 9 10m-1-17q-1 8 8 12M5 17l13-11',
  vpn: 'M12 3l8 3v5q-1 6-8 10-7-4-8-10V6z M9 12l2 2 4-5',
  lab: 'M9 3h6m-5 1v6l-6 9q0 2 2 2h12q2 0 2-2l-6-9V4m-7 11h10',
  mail: 'M3 6h18v13H3z M3 7l9 7 9-7',
  grid: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
  search: 'M10 3a7 7 0 1 0 0 14a7 7 0 1 0 0-14m5 12 6 6',
  moon: 'M20.5 14a9 9 0 0 1-10.7-11 9 9 0 1 0 10.7 11z',
  sun: 'M12 7a5 5 0 1 0 .01 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1m0-14-1 1M6 18l-1 1',
  profile: 'M12 3a4 4 0 1 0 .01 0M4 21c0-10 16-10 16 0',
  settings: 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M9 4a2 2 0 1 0 .01 0M15 10a2 2 0 1 0 .01 0M9 16a2 2 0 1 0 .01 0',
  grades: 'M5 3h14v18H5zM8 7h8m-8 4h3m-3 4h2m2-1 2 2 3-4',
  next: 'M9 5l7 7-7 7',
  globe: 'M12 3a9 9 0 1 0 .01 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
  code: 'M7 7l-5 5 5 5m10-10 5 5-5 5m-3-13-4 16',
  case: 'M3 7h18v13H3zM9 7V4h6v3M3 11q9 4 18 0m-9 2v2',
  note: 'M5 3h14v12l-6 6H5z M13 21v-6h6M8 7h8M8 11h5',
  school: 'M3 10l9-7 9 7M5 9v11h14V9M12 10a2 2 0 1 0 .01 0M10 20v-3h4v3',
  people: 'M9 4a3 3 0 1 0 .01 0M3 19c0-9 12-9 12 0M16 5a3 3 0 0 1 0 6m1 3q4 0 4 5',
  heart: 'M12 21C-6 9 7-1 12 7c5-8 18 2 0 14z',
};
export type CampusIcon = keyof typeof drawings;
export function campusIcon(kind: CampusIcon): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({
    viewBox: '0 0 24 24', width: '24', height: '24', fill: 'none',
    stroke: 'currentColor', 'stroke-width': '1.75', 'stroke-linejoin': 'round',
    'stroke-linecap': 'round', 'aria-hidden': 'true', focusable: 'false',
  })) svg.setAttribute(key, value);
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', drawings[kind]);
  svg.append(path);
  return svg;
}

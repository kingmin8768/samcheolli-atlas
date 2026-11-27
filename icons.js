"use strict";
const glyphs = {
  map: '<path d="m3 5 6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15"/>',
  chart: '<path d="M3 3v17h18M7 16v-4m5 4V8m5 8V5"/>',
  council:
    '<circle cx="12" cy="7" r="3"/><path d="M6 20v-3a6 6 0 0 1 12 0v3ZM17 5a3 3 0 0 1 1 6m1 2a5 5 0 0 1 3 5M7 5a3 3 0 0 0-1 6m-1 2a5 5 0 0 0-3 5"/>',
  book: '<path d="M12 5c-3-2-6-2-10-1v15c4-1 7-1 10 1 3-2 6-2 10-1V4c-4-1-7-1-10 1Zm0 0v15"/>',
  mountain: '<path d="m2 19 7-13 5 8 3-5 5 10ZM6 12l3 1 2-3"/>',
  people:
    '<circle cx="10" cy="8" r="3"/><path d="M3 20v-2a7 7 0 0 1 14 0v2zM16 5a3 3 0 0 1 1 6m1 3q4 1 4 6"/>',
  gold: '<ellipse cx="12" cy="7" rx="8" ry="4"/><path d="M4 7v4c0 5 16 5 16 0V7M4 11v5c0 5 16 5 16 0v-5"/>',
  factory: '<path d="M2 20V9l6 4V9l6 4 1-10h4l2 17zM6 16h1m3 0h1m4 0h1"/>',
  culture: '<path d="m2 8 10-5 10 5ZM3 20h18M5 17h14M6 10v7m4-7v7m4-7v7m4-7v7"/>',
  layers: '<path d="m2 8 10-5 10 5-10 5Zm0 4 10 5 10-5M2 16l10 5 10-5"/>',
  fit: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
  search: '<circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/>',
  flag: '<path d="M5 21V3m0 1c4-3 8 3 14 0v10c-6 3-10-3-14 0"/>',
  mouse: '<rect x="6" y="2" width="12" height="20" rx="6"/><path d="M12 5v4"/>',
  tree: '<path d="m12 2-6 8h3l-5 7h6v4h4v-4h6l-5-7h3Z"/>',
  bolt: '<path d="M14 2 4 14h7l-1 8L21 9h-8Z"/>',
  grain:
    '<path d="m4 21 14-15M8 17q-6-1-4-7 5 0 5 6m3-4q-4-2-2-7 4 1 4 5m0 1q6-4 8 0-2 5-9 4m3-7q0-6 5-6 1 4-4 7"/>',
  pin: '<path d="M19 9c0 5-7 12-7 12S5 14 5 9a7 7 0 1 1 14 0Z"/><circle cx="12" cy="9" r="2"/>',
  arrow: '<path d="M3 12h17m-6-6 6 6-6 6"/>',
  star: '<path d="m12 2 2.7 6.3 6.8 1-5 4.6 1.4 7-5.9-3.6-5.9 3.6 1.4-7-5-4.6 6.8-1Z"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m16 7-2 7-6 3 2-7Z"/>',
  science: '<path d="M9 3h6M10 3v5.5L4.5 18.5A2 2 0 0 0 6.3 21h11.4a2 2 0 0 0 1.8-2.5L14 8.5V3M7 15h10"/>',
  heart: '<path d="M12 20s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9Z"/>',
  train: '<rect x="6" y="3" width="12" height="14" rx="3"/><path d="M6 11h12M9 17l-2 4m10-4 2 4M9 14h.01M15 14h.01"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z"/>',
  compare: '<path d="M10 4H4v16h6M14 4h6v16h-6M12 2v20"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V6Z"/>',
  crown: '<path d="m3 18 2-10 4.5 4L12 5l2.5 7L19 8l2 10ZM4 20h16"/>',
  download: '<path d="M12 3v12m-5-4 5 5 5-5M4 20h16"/>',
  spark: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
};
function icon(name) {
  return (
    '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
    (glyphs[name] || glyphs.layers) +
    "</svg>"
  );
}
document.querySelectorAll("[data-icon]").forEach((el) => (el.innerHTML = icon(el.dataset.icon)));

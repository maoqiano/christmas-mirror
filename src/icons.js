const lines = {
  volume: 'M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8 M19 5q7 7 0 14',
  mute: 'M3 9h4l5-4v14l-5-4H3z M16 10l5 5m0-5-5 5',
  hand: 'M7 13V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7q0 7-7 7-3 0-5-3l-4-6q-1-4 2-2l2 2Z',
  pen: 'm4 16 12-12q2-2 4 0t0 4L8 20l-5 1z M14 6l4 4',
  reset: 'M4 10a8.4 8.4 0 1 1 1 7M4 4v6h6',
  video: 'M3 6h12v12H3z M15 10l6-3v10l-6-3z',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  heart: 'M12 21C1 13 1 9 3 6Q7 1 12 6Q17 1 21 6C23 9 23 13 12 21Z',
  tree: 'M12 2 6 9h3l-5 5h4l-5 5h18l-5-5h4l-5-5h3Z M12 19v3',
  photo: 'M3 4h18v16H3Z M3 17l6-6 5 5 3-3 4 4 M17 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  star: 'M10 4q0 8 8 9-8 1-8 9-1-8-8-9 7-1 8-9 M18 2v6m-3-3h6',
  camera: 'M3 7h5l2-3h4l2 3h5v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  exit: 'M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  close: 'M5 5l14 14M19 5 5 19',
  rotate: 'M5 10a7 7 0 1 1 5 9M5 5v5h5',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15 M10 10v7m4-7v7',
};
export function icon(el, name) {
  el.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.65" aria-hidden="true"><path d="' +
    lines[name] +
    '"/></svg>';
}
document.querySelectorAll('[data-icon]').forEach((el) => icon(el, el.dataset.icon));

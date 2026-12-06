// Photo mode: hides every overlay (header buttons, Displays list, tour bar, phone bar, minimap, status pills, labels and tags)
// and the on-ground guides (ring, arrows, path stops), so a clean frame of any stone can be captured. Off by default.
// Turn on: ?photo=1 in the link, the Photo button in the header (desktop), or the P key. Turn off: P or Esc, or drop ?photo.
// Pure logic only (main.js does the DOM and the 3D guides), so the rules can be tested in node.

/** Element ids hidden while photo mode is on (style.css hides each one under html.photo). */
export const PHOTO_HIDE = ['bar', 'menu', 'tour', 'mapbox', 'navbar', 'status', 'tilestatus', 'labels'];

/** ?photo=1, ?photo=true, ?photo=on or a bare ?photo turns it on; anything else (or no parameter) leaves it off. */
export function photoFromQuery(q) {
  if (!q || typeof q.has !== 'function' || !q.has('photo')) return false;
  const v = String(q.get('photo') ?? '').trim().toLowerCase();
  return v === '' || v === '1' || v === 'true' || v === 'on';
}

/** Key press -> 'toggle' (P), 'exit' (Esc, only while on) or null. Ignores Alt / Ctrl / Meta, like the other viewer keys. */
export function photoKey(e, on) {
  if (!e || e.altKey || e.ctrlKey || e.metaKey) return null;
  if (e.key === 'p' || e.key === 'P') return 'toggle';
  if (e.key === 'Escape' && on) return 'exit';
  return null;
}

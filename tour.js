// Guided tour + minimap logic (issue: clearer navigation). Pure functions, no three.js and no DOM, so tests/tour.test.mjs runs them in node.
// Coordinates here are Blender metres ([x east, y north]), the same as showroom.json. main.js converts camera state to that before calling in.

export const AUTO_S = 8;          // Auto: seconds on each display before the tour moves to the next one
export const NEAR_STOP_M = 12;    // Street View caption names the nearest path stop within this distance
export const MAP_PICK_PX = 12;    // a minimap tap within this many px of a display opens it; otherwise the nearest stand point

// Tour order: `tour` in showroom.json when it is an array (unknown and repeated ids dropped), else the displays[] order.
export function tourOrder(data) {
  const ids = new Set((data?.displays ?? []).map((d) => d.id));
  const t = Array.isArray(data?.tour) ? [...new Set(data.tour.filter((id) => typeof id === 'string' && ids.has(id)))] : [];
  return t.length ? t : (data?.displays ?? []).map((d) => d.id);
}

// Next / Prev: wraps at both ends; with nothing open, Next starts at the first stop and Prev at the last.
export function stepIndex(order, current, k) {
  const N = order.length; if (!N) return null;
  const i = current === null || current === undefined ? -1 : order.indexOf(current);
  return order[i < 0 ? (k > 0 ? 0 : N - 1) : (((i + k) % N) + N) % N];
}

// Auto-advance clock. Counts only while a display is on screen and no fade is running, so a hidden tab or a long fade never skips a stop.
export function autoTick(state, dt, { viewing, fading }) {
  if (!state.on || !viewing || fading) return { ...state, due: false };
  const t = state.t + dt;
  return t >= AUTO_S ? { on: true, t: 0, due: true } : { on: true, t, due: false };
}

// Nearest path stop (a `markers` row) to a point, within maxM metres. Returns the marker row or null.
export function nearestStop(p, markers, nodes, maxM = NEAR_STOP_M) {
  let best = null, bd = maxM;
  for (const m of markers ?? []) { const n = nodes?.[m?.node]; if (!n) continue; const d = Math.hypot(n[0] - p[0], n[1] - p[1]); if (d <= bd) { bd = d; best = m; } }
  return best;
}

// What the tour bar says: which kind of thing you are on, so a path stop and a display never read the same.
// mode: 'overview' | 'nav' | 'viewing' | other (walk hook). Returns { kind, step, title, sub }.
export function caption({ mode, active, order, byId, near }) {
  if (mode === 'viewing' && active && byId?.[active]) {
    const d = byId[active], n = order.indexOf(active);
    return { kind: 'display', step: n >= 0 ? `${n + 1} / ${order.length}` : '', title: d.title ?? d.label ?? active, sub: d.design ?? '' };
  }
  if (mode === 'nav') return { kind: 'walk', step: 'Walking', title: near ? `Near ${near.title}` : 'Garden paths', sub: 'Tap an arrow or a path stop to move' };
  return { kind: 'overview', step: `${order.length} displays`, title: 'Garden overview', sub: 'Guide me starts the tour' };
}

// Minimap frame: fits every stand point and display in a size x size square (north up), with pad px of margin.
export function mapFrame(data, size, pad = 10) {
  const pts = [...Object.values(data?.nodes ?? {}), ...(data?.displays ?? []).map((d) => d.position)].filter((p) => Array.isArray(p) && p.length >= 2);
  if (!pts.length) return null;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const w = Math.max(x1 - x0, 1), h = Math.max(y1 - y0, 1), s = (size - 2 * pad) / Math.max(w, h);
  const ox = pad + (size - 2 * pad - w * s) / 2, oy = pad + (size - 2 * pad - h * s) / 2;
  return {
    size, scale: s,
    toMap: (p) => [ox + (p[0] - x0) * s, oy + (y1 - p[1]) * s],
    fromMap: (q) => [x0 + (q[0] - ox) / s, y1 - (q[1] - oy) / s],
  };
}

// Minimap heading: compass bearing in radians (0 = north, + = clockwise / east) from a Blender-plane direction [dx, dy].
export const bearing = (dx, dy) => Math.atan2(dx, dy);

// A tap on the minimap at map px q: the display drawn within MAP_PICK_PX, else the nearest stand point. null when off the map.
export function pickOnMap(frame, q, data) {
  if (!frame || q[0] < 0 || q[1] < 0 || q[0] > frame.size || q[1] > frame.size) return null;
  let best = null, bd = MAP_PICK_PX;
  for (const d of data?.displays ?? []) { const m = frame.toMap(d.position), dd = Math.hypot(m[0] - q[0], m[1] - q[1]); if (dd <= bd) { bd = dd; best = d.id; } }
  if (best) return { kind: 'display', id: best };
  const w = frame.fromMap(q); let bn = null, bnd = Infinity;
  for (const [id, n] of Object.entries(data?.nodes ?? {})) { const dd = Math.hypot(n[0] - w[0], n[1] - w[1]); if (dd < bnd) { bnd = dd; bn = id; } }
  return bn ? { kind: 'node', id: bn } : null;
}

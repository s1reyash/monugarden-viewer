// Street View node graph validation (issue #20, AC 2). Pure Node, no dependencies. Used by tests/graph.test.mjs (CI unit-tests job).
//   node viewer/tools/validate_graph.mjs            -> checks both scenes, prints the result, exit 1 on any error
// Graph shape (showroom.json): `nodes` maps a non-empty string id to [x, y] or [x, y, z] (Blender metres);
// `edges` items are [a, b] (two-way link) or {"from": a, "to": b, "oneWay": true} (explicit one-way link a -> b).
// Rules: 6 (issue #21) optional markers [{ node, title }] reference existing nodes, no repeats, no teleportDots; 1 unique non-empty string ids; 2 no orphans (every node has a link, unless listed in opts.allowOrphans);
// 3 every link two-way ([a, b]) or explicit one-way; 4 every endpoint exists; 5 walk mask (when a mask is given):
// every node and every edge (sampled every 5 cm) on cell value 1 with the committed clearance (build_graph.py:
// CLEAR 0.30 m, CLEAR_IN 0.10 m north of y 21.2 = conservatory); plus: entryNode exists and reaches every node
// (directed, so one-way links count only one way), and every display viewNode exists. Optional `shops` rows (the walk-in
// Gift Shop and Accessories lodges) are checked too, and their `walk` floor boxes count as walkable for rule 5.
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { shopRowProblems } from './shop_rows.mjs';

export const VIEWER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// committed clearance rules, mirrored from tools/build_graph.py (CLEAR, CLEAR_IN, the y > 21.2 conservatory test, 5 cm sampling)
export const RULES = { clear: 0.30, clearIn: 0.10, insideY: 21.2, step: 0.05 };

// ---------- .npy reader (uint8, C order; versions 1-3) ----------
export function parseNpy(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8[0] !== 0x93 || String.fromCharCode(...u8.subarray(1, 6)) !== 'NUMPY') throw new Error('not a .npy file');
  const major = u8[6], dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const hl = major === 1 ? dv.getUint16(8, true) : dv.getUint32(8, true), h0 = major === 1 ? 10 : 12;
  const header = new TextDecoder('latin1').decode(u8.subarray(h0, h0 + hl));
  const descr = /'descr':\s*'([^']+)'/.exec(header)?.[1], fortran = /'fortran_order':\s*(True|False)/.exec(header)?.[1];
  const shape = /'shape':\s*\(([^)]*)\)/.exec(header)?.[1].split(',').map((s) => s.trim()).filter(Boolean).map(Number);
  if (!['|u1', '<u1', 'u1', '|b1'].includes(descr)) throw new Error(`unsupported dtype ${descr}`);
  if (fortran !== 'False') throw new Error('fortran_order arrays are not supported');
  if (!shape || shape.length !== 2) throw new Error('expected a 2-D mask');
  const data = u8.subarray(h0 + hl, h0 + hl + shape[0] * shape[1]);
  if (data.length !== shape[0] * shape[1]) throw new Error('truncated .npy data');
  return { shape, data };
}

// mask: { x0, y0, res, ny, nx, data } ; cell value 0 lawn/bed, 1 walkable, 2 obstacle (tools/walk_mask.py)
export function loadMask(dir) {
  const meta = JSON.parse(readFileSync(path.join(dir, 'walkmask.json'), 'utf8'));
  const { shape, data } = parseNpy(readFileSync(path.join(dir, 'walkmask.npy')));
  if (meta.ny !== undefined && (shape[0] !== meta.ny || shape[1] !== meta.nx)) throw new Error(`mask shape ${shape} != walkmask.json ny/nx ${meta.ny}/${meta.nx}`);
  return { x0: meta.x0, y0: meta.y0, res: meta.res, ny: shape[0], nx: shape[1], data };
}

// cell index exactly like build_graph.py cell(): int() truncates toward zero; out of the grid = (0, 0)
function cellAt(m, x, y) {
  const i = Math.trunc((x - m.x0) / m.res), j = Math.trunc((y - m.y0) / m.res);
  if (!(j >= 0 && j < m.ny && i >= 0 && i < m.nx)) return null;
  return { i, j, v: m.data[j * m.nx + i] };
}
// metres from cell (j, i) to the nearest obstacle cell (value 2), centre to centre, like
// ndimage.distance_transform_edt(M != 2) * res; only searched up to `limit` m (returns Infinity beyond)
function obstacleDist(m, j, i, limit) {
  const r = Math.ceil(limit / m.res) + 1; let best = Infinity;
  for (let dj = -r; dj <= r; dj++) { const jj = j + dj; if (jj < 0 || jj >= m.ny) continue;
    for (let di = -r; di <= r; di++) { const ii = i + di; if (ii < 0 || ii >= m.nx) continue;
      if (m.data[jj * m.nx + ii] === 2) { const d = Math.hypot(dj, di) * m.res; if (d < best) best = d; } } }
  return best;
}

// ---------- duplicate keys (JSON.parse silently keeps the last one, so ids are checked on the raw text) ----------
export function duplicateKeys(text) {
  JSON.parse(text);   // syntax errors throw here
  let i = 0; const out = [];
  const ws = () => { while (i < text.length && ' \t\n\r'.includes(text[i])) i++; };
  const str = () => { let j = i + 1; while (text[j] !== '"') { if (text[j] === '\\') j++; j++; }
    const s = JSON.parse(text.slice(i, j + 1)); i = j + 1; return s; };
  const val = (p) => { ws(); const c = text[i];
    if (c === '{') { i++; ws(); if (text[i] === '}') { i++; return; } const seen = new Set();
      for (;;) { ws(); const k = str(); if (seen.has(k)) out.push({ path: p.join('.'), key: k }); seen.add(k); ws(); i++; val([...p, k]); ws();
        if (text[i++] === ',') continue; return; } }
    if (c === '[') { i++; ws(); if (text[i] === ']') { i++; return; } let n = 0;
      for (;;) { val([...p, n++]); ws(); if (text[i++] === ',') continue; return; } }
    if (c === '"') { str(); return; }
    while (i < text.length && !',]} \t\n\r'.includes(text[i])) i++; };
  val([]); return out;
}

// edge item -> { from, to, oneWay } or null (malformed)
export function parseEdge(e) {
  if (Array.isArray(e)) return e.length === 2 ? { from: e[0], to: e[1], oneWay: false } : null;
  if (e && typeof e === 'object' && e.oneWay === true) return { from: e.from, to: e.to, oneWay: true };
  return null;
}

/** Validate one showroom.json object. opts: { mask, rules, allowOrphans: [ids], rawText (for duplicate ids), label }.
 *  Returns { errors: [string], stats }. */
export function validateGraph(D, opts = {}) {
  const errors = [], R = { ...RULES, ...(opts.rules || {}) }, allow = new Set(opts.allowOrphans || []), tag = opts.label ? `[${opts.label}] ` : '';
  const err = (s) => errors.push(tag + s);
  const nodes = D?.nodes;
  if (!nodes || typeof nodes !== 'object' || Array.isArray(nodes)) { err('nodes must be an object id -> [x, y(, z)]'); return { errors, stats: {} }; }
  if (!Array.isArray(D.edges)) { err('edges must be an array'); return { errors, stats: {} }; }
  // rule 1: unique, non-empty string ids; valid stand points
  if (opts.rawText) for (const d of duplicateKeys(opts.rawText)) if (d.path === 'nodes') err(`rule 1: duplicate node id ${JSON.stringify(d.key)}`);
  const ids = Object.keys(nodes);
  for (const id of ids) {
    if (typeof id !== 'string' || id.trim() === '') err(`rule 1: node id must be a non-empty string (got ${JSON.stringify(id)})`);
    const p = nodes[id];
    if (!Array.isArray(p) || (p.length !== 2 && p.length !== 3) || !p.every(Number.isFinite)) err(`node ${JSON.stringify(id)}: stand point must be [x, y] or [x, y, z] numbers`);
  }
  const has = (id) => typeof id === 'string' && Object.hasOwn(nodes, id);
  // rules 3 and 4: link shape and endpoints
  const out = new Map(ids.map((id) => [id, new Set()])), deg = new Map(ids.map((id) => [id, 0])), links = [];
  D.edges.forEach((e, k) => {
    const L = parseEdge(e);
    if (!L) { err(`rule 3: edge #${k} ${JSON.stringify(e)} is neither a two-way [a, b] pair nor an explicit {"from","to","oneWay":true} link`); return; }
    let ok = true;
    for (const end of [L.from, L.to]) if (!has(end)) { err(`rule 4: edge #${k} ${JSON.stringify(e)} endpoint ${JSON.stringify(end)} is not a node`); ok = false; }
    if (ok && L.from === L.to) { err(`rule 3: edge #${k} links ${JSON.stringify(L.from)} to itself`); ok = false; }
    if (!ok) return;
    out.get(L.from).add(L.to); if (!L.oneWay) out.get(L.to).add(L.from);
    deg.set(L.from, deg.get(L.from) + 1); deg.set(L.to, deg.get(L.to) + 1); links.push({ ...L, k });
  });
  // rule 2: orphans
  for (const id of ids) if (deg.get(id) === 0 && !allow.has(id)) err(`rule 2: node ${JSON.stringify(id)} is an orphan (no link)`);
  // reachability from entryNode (directed) + display view nodes
  const entry = D.entryNode; let reached = new Set();
  if (!has(entry)) err(`entryNode ${JSON.stringify(entry)} is not a node`);
  else {
    reached = new Set([entry]); const st = [entry];
    while (st.length) for (const n of out.get(st.pop())) if (!reached.has(n)) { reached.add(n); st.push(n); }
    for (const id of ids) if (!reached.has(id) && !allow.has(id)) err(`connectivity: node ${JSON.stringify(id)} is not reachable from entryNode ${JSON.stringify(entry)}`);
  }
  for (const d of Array.isArray(D.displays) ? D.displays : []) if (d && d.viewNode !== undefined && !has(d.viewNode)) err(`display ${JSON.stringify(d.id)}: viewNode ${JSON.stringify(d.viewNode)} is not a node`);
  // rule 6 (issue #21): optional `markers` = [{ node, title }] -> ids of existing nodes only; a marker is a view of the graph, never a second hop list
  if (D.teleportDots !== undefined) err('rule 6: teleportDots is retired: markers are node ids in `markers`');
  if (D.markers !== undefined) {
    if (!Array.isArray(D.markers)) err('rule 6: markers must be an array of { node, title }');
    else { const seen = new Set(); D.markers.forEach((m, k) => {
      if (!m || typeof m !== 'object' || Array.isArray(m)) { err(`rule 6: marker #${k} must be an object { node, title }`); return; }
      if (!has(m.node)) err(`rule 6: marker #${k} node ${JSON.stringify(m.node)} is not a node`);
      else if (seen.has(m.node)) err(`rule 6: marker #${k} repeats node ${JSON.stringify(m.node)}`); else seen.add(m.node);
      if (typeof m.title !== 'string' || m.title.trim() === '') err(`rule 6: marker #${k} needs a non-empty title`);
    }); }
  }
  // shops (the walk-in Gift Shop and Accessories lodges, viewer/shops3d.js): rows are checked here; each row's `walk`
  // boxes [xMin, xMax, yMin, yMax] are floors the mask does not know about (built after the mask was baked)
  const shopRects = [];
  if (D.shops !== undefined) {
    if (!Array.isArray(D.shops)) err('shops: must be an array of rows');
    else { const seen = new Set(), owned = new Set(); D.shops.forEach((r, k) => {
      for (const p of shopRowProblems(r, nodes)) err(`shops #${k} ${JSON.stringify(r?.id)}: ${p}`);
      if (r && typeof r.id === 'string') { if (seen.has(r.id)) err(`shops #${k}: repeats id ${JSON.stringify(r.id)}`); seen.add(r.id); }
      for (const n of Array.isArray(r?.nodes) ? r.nodes : []) if (owned.has(n) && r.nodes.indexOf(n) !== 0) err(`shops #${k}: node ${JSON.stringify(n)} belongs to another shop`); else owned.add(n);
      if (Array.isArray(r?.walk)) for (const w of r.walk) if (Array.isArray(w) && w.length === 4 && w.every(Number.isFinite)) shopRects.push(w);
    }); }
  }
  const onShopFloor = (x, y) => shopRects.some((w) => x >= w[0] && x <= w[1] && y >= w[2] && y <= w[3]);
  // rule 5: walk mask (a point on a shop floor box may also be off the mask or on lawn, never on an obstacle)
  let maskStats = null;
  if (opts.mask) {
    const m = opts.mask; let worstNode = Infinity, worstEdge = Infinity;
    const clearFor = (y) => (y > R.insideY ? R.clearIn : R.clear);
    for (const id of ids) { const p = nodes[id]; if (!Array.isArray(p) || !p.every(Number.isFinite)) continue;
      const c = cellAt(m, p[0], p[1]), shop = onShopFloor(p[0], p[1]);
      if (!c && !shop) { err(`rule 5: node ${JSON.stringify(id)} [${p[0]}, ${p[1]}] is outside the walk mask`); continue; }
      if (c && c.v !== 1 && !(shop && c.v === 0)) { err(`rule 5: node ${JSON.stringify(id)} [${p[0]}, ${p[1]}] is on mask cell value ${c.v} (needs 1 = walkable)`); continue; }
      if (!c) continue;
      const need = clearFor(p[1]), d = obstacleDist(m, c.j, c.i, need); worstNode = Math.min(worstNode, d);
      if (d < need) err(`rule 5: node ${JSON.stringify(id)} is ${d.toFixed(2)} m from an obstacle (needs ${need} m)`); }
    for (const L of links) { const a = nodes[L.from], b = nodes[L.to];
      const need = a[1] > R.insideY && b[1] > R.insideY ? R.clearIn : R.clear;   // build_graph.py seg_ok(): CLEAR_IN only when both ends are inside
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.trunc(len / R.step)); let w = Infinity, bad = null;
      for (let s = 0; s <= n; s++) { const t = s / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, c = cellAt(m, x, y), shop = onShopFloor(x, y);
        if (shop ? c && c.v === 2 : !c || c.v !== 1) { bad = `leaves the walkable mask at t=${t.toFixed(2)} (cell ${c ? c.v : 'outside'})`; break; }
        if (c) w = Math.min(w, obstacleDist(m, c.j, c.i, need)); }
      if (!bad && w < need) bad = `passes ${w.toFixed(2)} m from an obstacle (needs ${need} m)`;
      if (bad) err(`rule 5: edge #${L.k} ${L.from} -> ${L.to} ${bad}`); else worstEdge = Math.min(worstEdge, w); }
    maskStats = { worstNodeClearance: worstNode, worstEdgeClearance: worstEdge };
  }
  return { errors, stats: { nodes: ids.length, edges: D.edges.length, oneWay: links.filter((l) => l.oneWay).length, reachable: reached.size, mask: !!opts.mask, ...maskStats } };
}

// the two committed scenes. estate: tools/walkmask.* ; rosary: its own mask only if one is committed (none today -> connectivity fallback)
export const SCENES = [
  { label: 'estate', file: 'data/showroom.json', maskDir: 'tools' },
  { label: 'rosary', file: 'scenes/rosary/data/showroom.json', maskDir: 'scenes/rosary/tools' },
];
export function validateScene(s, root = VIEWER) {
  const text = readFileSync(path.join(root, s.file), 'utf8'), dir = path.join(root, s.maskDir);
  const mask = existsSync(path.join(dir, 'walkmask.npy')) && existsSync(path.join(dir, 'walkmask.json')) ? loadMask(dir) : null;
  return { ...validateGraph(JSON.parse(text), { rawText: text, mask, label: s.label }), maskUsed: mask ? path.relative(root, dir) + '/walkmask.npy' : null };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let bad = 0;
  for (const s of SCENES) {
    const r = validateScene(s); bad += r.errors.length;
    console.log(`${s.label}: ${r.errors.length ? 'FAIL' : 'OK'}`, JSON.stringify({ ...r.stats, maskUsed: r.maskUsed ?? 'none (connectivity fallback)' }));
    for (const e of r.errors) console.log('  ' + e);
  }
  process.exit(bad ? 1 : 0);
}

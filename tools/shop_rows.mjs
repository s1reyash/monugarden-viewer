// Checks one `shops` row of data/showroom.json (the walk-in Gift Shop and Accessories lodges, viewer/shops3d.js). Pure Node; used by validate_graph.mjs.
/** Returns a list of problems (empty when the row is good). `nodes` is the scene's node map. */
export function shopRowProblems(row, nodes) {
  const out = [], ok2 = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
  if (!row || typeof row !== 'object') return ['not an object'];
  if (typeof row.id !== 'string' || !/^[a-z0-9_]{1,40}$/.test(row.id)) out.push('id');
  if (row.store !== 'shop' && row.store !== 'acc') out.push('store must be "shop" or "acc"');
  if (typeof row.title !== 'string' || !row.title.trim()) out.push('title');
  if (!ok2(row.center)) out.push('center');
  if (!ok2(row.front) || Math.abs(Math.hypot(row.front[0], row.front[1]) - 1) > 1e-6) out.push('front must be a unit vector');
  if (!Array.isArray(row.nodes) || !row.nodes.length || !row.nodes.every((n) => typeof n === 'string' && Object.hasOwn(nodes || {}, n))) out.push('nodes must be existing node ids');
  else if (!row.nodes.includes(row.inside)) out.push('inside must be one of its nodes');
  if (!Array.isArray(row.walk) || !row.walk.every((r) => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite) && r[0] < r[1] && r[2] < r[3])) out.push('walk must be [xMin, xMax, yMin, yMax] boxes');
  return out;
}

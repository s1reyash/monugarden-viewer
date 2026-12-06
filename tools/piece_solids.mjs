// Stone solids (polygons in stone inches) of every upright in data/showroom.json for tools/make_display_ground.py:
//   cd viewer && node tools/piece_solids.mjs > /tmp/piece_solids.json
import { readFileSync } from 'node:fs';
import { uprightSolids } from '../upright.js';
const rows = JSON.parse(readFileSync(new URL('../data/showroom.json', import.meta.url))).displays;
const out = {};
for (const d of rows) if (d.build?.kind === 'upright') out[d.id] = uprightSolids(d.build);
console.log(JSON.stringify(out));

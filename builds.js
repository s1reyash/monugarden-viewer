// Real displays built in the viewer from a shop drawing (replacing a placeholder stone in the garden bake).
// A display row in data/showroom.json with a `build` object is drawn here instead of its old placeholder:
//   build: { kind: 'cruz', dir: 'assets/displays/cruz/', clear: [xMin, xMax, yMin, yMax], ground: [xMin, xMax, yMin, yMax] }   (Blender metres)
//   * the old placeholder is removed from the old garden model (its blenderObject) and cut out of the baked tiles (`clear` box);
//   * `ground` is a patch of the tile's ground bake with the old footprint and shadow painted out and the new stone's shadow in
//     (tools/make_cruz_ground.py). It shows once that tile is in (or straight away when tiles are off).
// Units inside a build: inches (x right as you face it, y up, z toward the front), scaled to metres on the group.
import * as THREE from 'three';
import { CRUZ, IN, dieOutline, inset } from './cruz.js';
import { rockBand, dieGeometry, vaseGeometry, ptpmBase, buildUpright, uprightFiles } from './stone.js';
export { rockBand, dieGeometry, vaseGeometry, ptpmBase };

const K_GROUND = 6.0;   // tile ground bakes are drawn as bake x K (tiles.js); the patch must match
const lin = (v) => new THREE.Color().setRGB(v, v, v, THREE.LinearSRGBColorSpace);

// Black polished granite; the face and back etch (light pixels of the art) are matte and have no clear coat.
function stoneMaterials(T) {
  const pol = new THREE.MeshPhysicalMaterial({ color: lin(0.008), roughness: 0.06, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.04, envMapIntensity: 1.25, name: 'cruz_polished' });
  const etched = (back) => {
    const m = new THREE.MeshPhysicalMaterial({ map: T.face, color: lin(0.85), roughness: 0.06, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.04, envMapIntensity: 1.25, name: back ? 'cruz_back' : 'cruz_face' });
    m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + (back
        // back: only the cross outline is etched ("outline cross on front and back"), everything else polished black
        ? `diffuseColor.rgb *= step(abs(vMapUv.x - 0.5), ${(3 / CRUZ.die.w).toFixed(4)}) * step(${(20.3 / CRUZ.die.top).toFixed(4)}, vMapUv.y);` : '')
        + '\nfloat etch = smoothstep(0.012, 0.15, dot(diffuseColor.rgb, vec3(0.3333)));')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.8, etch);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n material.clearcoat *= 1.0 - etch;\n#endif'); };
    m.customProgramCacheKey = () => (back ? 'cruz-back' : 'cruz-face');
    return m;
  };
  return { pol, face: etched(false), back: etched(true),
    rock: new THREE.MeshStandardMaterial({ map: T.rock, color: lin(0.9), roughness: 0.88, envMapIntensity: 0.5, name: 'cruz_rock' }),
    hole: new THREE.MeshStandardMaterial({ color: lin(0.004), roughness: 1, name: 'cruz_vase_hole' }),
    flowers: new THREE.MeshStandardMaterial({ map: T.flowers, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, envMapIntensity: 0.6, name: 'cruz_flowers' }) };
}

// The CRUZ companion upright: base 72 x 14 x 8 (polished top and 2" margin, rock pitch below), 56 x 8 die to 28" (serpentine,
// raised tablet, cut cross) centred on it, two 9" tapered vases, silk flowers from the rendering.
export function buildCruz(T) {
  const M = stoneMaterials(T), g = new THREE.Group(); g.name = 'BUILD_cruz';
  const Bs = CRUZ.base, V = CRUZ.vase;
  const add = (geo, mat, name) => { const m = new THREE.Mesh(geo, mat); m.name = name; g.add(m); return m; };
  add(ptpmBase(Bs.w, Bs.d, Bs.h, Bs.margin, { bulge: 0.4 }), [M.pol, M.rock], 'cruz_base');   // one block: polished top and margin, rock pitch below
  add(dieGeometry().translate(0, Bs.h, 0), [M.face, M.back, M.pol], 'cruz_die');
  const cardW = 8.2, cardH = 9.3;
  for (const sx of [-1, 1]) {
    const x = sx * V.x;
    add(vaseGeometry().translate(x, Bs.h, 0), M.pol, 'cruz_vase');
    add(new THREE.PlaneGeometry(V.top - 0.9, V.top - 0.9).rotateX(-Math.PI / 2).translate(x, Bs.h + V.h + 0.01, 0), M.hole, 'cruz_vase_hole');
    // two crossed cards; left vase = left half of the flower sheet, right vase = right half (bottom 140 of 256 rows)
    const u0 = sx < 0 ? 0 : 0.5, card = new THREE.PlaneGeometry(cardW, cardH);
    const uv = card.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * 0.5, uv.getY(i) * (140 / 256));
    card.translate(0, cardH / 2, 0);
    const two = [card, card.clone().rotateY(Math.PI / 2)];
    for (const c of two) add(c.translate(x, Bs.h + V.h - 0.6, 0), M.flowers, 'cruz_flowers');
  }
  g.scale.setScalar(IN);
  return { group: g, polished: [M.pol, M.face, M.back] };
}

// Kinds of real display. files(b): texture name -> url; keep: pictures not halved on phones (a face is the display itself;
// its lettering would blur at half size). The swatches (granite, rock) are fine at half size.
const CRUZ_KIND = { build: (T) => buildCruz(T), files: (b) => ({ face: b.dir + 'face.webp', rock: b.dir + 'rock.webp', flowers: b.dir + 'flowers.webp' }), keep: ['face'] };
const UPRIGHT_KIND = { build: (T, b, d) => buildUpright(b, T, 'BUILD_' + d.id), files: uprightFiles, keep: ['front', 'back'] };
const kindOf = (b) => (b?.kind === 'cruz' ? CRUZ_KIND : b?.kind === 'upright' ? UPRIGHT_KIND : null);

// main.js hook. ctx: { scene, legacyRoot (old garden model), displays, tex(url, srgb, rep, half), lite, tilesOn }.
// Returns { clear: [box...], polished: [{ x, y, mats }], patches: [{ bounds, mesh, img: Promise<image|null> }] } for tiles.js.
export function addBuilds(ctx) {
  const out = { clear: [], drop: [], polished: [], patches: [], built: [] };
  for (const d of ctx.displays) {
    const b = d.build, K = kindOf(b); if (!K) continue;
    try {
      const T = {};
      for (const [k, url] of Object.entries(K.files(b))) T[k] = ctx.tex(url, true, false, !K.keep?.includes(k));
      const { group, polished } = K.build(T, b, d);
      group.position.set(d.position[0], d.position[2] ?? 0, -d.position[1]); group.rotation.y = THREE.MathUtils.degToRad(d.rotZdeg ?? 0);
      group.traverse((o) => { if (o.isMesh) { o.castShadow = !ctx.lite; o.receiveShadow = !ctx.lite; } });
      ctx.scene.add(group);
      // the old placeholder: out of the old garden model now, out of each baked tile as it loads (`clear`)
      const old = d.blenderObject && ctx.legacyRoot?.getObjectByName(d.blenderObject);
      if (old) { old.removeFromParent(); old.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }   // materials are shared with other stones
      if (Array.isArray(b.clear)) out.clear.push(b.clear);
      if (Array.isArray(b.dropNodes)) out.drop.push(...b.dropNodes);   // a lidar scan baked into a tile as its own node (tiles.js dropNodes)
      out.polished.push({ x: d.position[0], y: d.position[1], mats: polished });
      if (Array.isArray(b.ground)) {
        const [x0, x1, y0, y1] = b.ground, t = ctx.tex(b.dir + 'ground.webp', true, false, true);
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color().setScalar(K_GROUND),
          transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
        mesh.rotation.x = -Math.PI / 2; mesh.position.set((x0 + x1) / 2, 0.003, -(y0 + y1) / 2); mesh.renderOrder = 1; mesh.name = 'BUILD_ground_' + d.id;
        mesh.visible = !ctx.tilesOn;   // made to sit on the tile's ground bake: with tiles, it shows when that tile does
        ctx.scene.add(mesh);
        out.patches.push({ bounds: b.ground, mesh, tex: t });
      }
      out.built.push(d.id);
    } catch (e) { console.error('builds: failed', d.id, e?.message || e); }
  }
  return out;
}

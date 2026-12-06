# Estate Garden Showroom: interactive viewer (rev10 preview)

A static, self-contained web viewer: three.js r170 is vendored in `vendor/`, so it needs no build step and no CDN.
It opens on the aerial overview. Navigation on the ground works like Google Street View, on the fixed node graph in
`showroom.json` (`nodes` + `edges`):

* **Drop in:** in the overview, a drag still orbits the garden. A click or tap on the ground fades into Street View at
  the graph node nearest to that point (camera at eye height 1.6 m, facing the way you looked).
* **Look:** drag (phone: swipe) to look around 360° from where you stand. The camera stays on the node: there is no
  pan, no auto-rotate and no free fly. The mouse wheel zooms the field of view (55° to 30°).
* **Hop:** a click or tap on the ground hops to **one** linked node: the one whose direction best matches the point
  under the pointer (within 90°; no link that way = no hop). The hop is a straight 0.4 s glide along that edge and keeps
  your heading (no route, no look-ahead turn). With "reduce motion" it is a direct cut. A new pick during a glide wins.
  A press that moves 8 px or more is a look, not a hop.
* **Cursor:** a white ring with an arrow lies on the ground at the node the next click will hop to (in the overview: the
  node you would drop in at). Over a display's label it turns into a gold disc under that display (engage, not hop), and the label gets a gold ring too (the stone often hides the disc).
* **Arrows (Street View):** one white arrow lies on the ground for each link of the node you stand at, pointing along that
  link. A click or tap on an arrow hops that way with the same hop as above (same glide, same "reduce motion" cut, same
  last-pick-wins rule). Arrows are hidden in the overview, while engaged on a display, and during a glide (the new set
  shows on arrival). They only draw the graph's links: no link, no arrow. Every arrow has a 44 x 44 px tap box.
* **Path stops (markers):** a sparse set of round floor markers (dark green disc, cream ring) shows entries and garden sections. In Street View a
  tap on a marker is **one hop toward it**: the marker's node when it is a linked neighbour, otherwise the next node on the
  shortest graph path (it never fades straight to a far marker). In the overview, or while engaged, a tap on a marker drops
  into Street View at that node. A marker never starts an engage. Markers fade with distance (full to 20 m, gone at 40 m
  in Street View; always shown in the overview), hide within 4 m of the engaged display, and hide near a hotspot label.
  The disc is 0.25 m wide-radius at rest (0.03 m above the path) and grows only as far as needed to stay 14 px across
  (cap 0.45 m; the overview uses a larger cap so the markers can be seen from the air). Tap box: 44 x 44 px.
* **Phone:** a swipe (8 px or more) always looks, also over an arrow or marker. Pinch with two fingers zooms the field of view
  (55° to 30°, same as the wheel) without moving you. On arrival the view tilts down just enough that the next arrow and
  the ring clear the Prev / Displays / Next bar and the header, and (portrait) turns toward the next link if it would be off
  the picture. The bars let taps through between their buttons. Every phone button is at least 44 x 44 px. `?guides` outlines
  the arrow and marker tap boxes.
* **Keys in Street View:** ↑ hops to the link most in line with your view, ↓ to the one behind you, ← / → to the nearest
  link on that side (nothing if there is none). A / D turn left / right, W / S look up / down.

**Two kinds of marker, never alike:** a **display** is a gold headstone tag (the label carries a small gold headstone and a
headstone pin hangs under it; no pulse). A **path stop** is a green ring flat on the walkway. The Displays panel and the
minimap use the same two shapes as a legend.

**Displays (engage, unchanged):** clicking a display's hotspot marker, or picking it from the **Displays** list, fades
the screen out (0.35 s), puts the camera at that stone's view pose (eye height 1.6 m, aimed at the stone), and fades back
in (0.35 s). There is no camera travel and no extra overlay. From there you can drag to orbit around the stone and scroll
or pinch to zoom. A hotspot click always wins over a ground hop, an arrow and a floor marker nearby.

**Back:** if you started viewing displays from a Street View node, the button reads **Back** and fades you back to that
same node, looking the same way, ready to hop and look. Otherwise (you came from the overview or a `?d=` link) it reads
**Back to overview** and returns to the overview. In Street View it also returns to the overview.

* **Next ▶ / ◀ Prev** (tour bar on desktop, bottom bar on phones) step through the displays in order and wrap
  at the ends, from any mode. The **→ / ←** arrow keys do the same in the overview and while viewing a display (in
  Street View they hop). From the overview or Street View, Next opens the first display and Prev the last. The status
  line shows `title · design · n / N`. Keys are ignored with Alt, Ctrl or Meta held, or while typing in a form field.
* **Order:** `tour` in showroom.json when it is an array (unknown and duplicate ids are dropped), otherwise the
  `displays[]` order. Neither scene has a `tour` yet.
* **Deep link:** `?d=<id>` opens directly at that display (for example `?d=garcia`, or `?scene=rosary&d=f234_psalm23`).
  The id must match `[a-z0-9_]{1,64}` and exist in the scene, otherwise the viewer opens the overview and drops `d` from
  the URL. Every jump updates `d` with `history.replaceState` (no new history entries; `scene`, `walk` and other
  parameters stay), and the overview removes it.
* **Photo mode (off by default):** hides every overlay (header and its buttons, Displays list and credits, tour bar, phone
  bar, minimap, status pills, every label and tag) and the ground ring, arrows and path stops, so only the 3D view is left
  for a clean picture of any stone. Turn it on with `?photo=1` in the link (also `?photo`, `true`, `on`; it combines with
  `?d=`, for example `?d=mercer&photo=1` opens the Cruz stone clean), the **📷 Photo** button in the header (desktop only) or the **P** key. **P** or **Esc**
  turns it off; on a touch screen (phone, tablet) a small, faint **✕ Exit photo** button sits in the top-right corner, shown only in photo mode.
  Photo mode never writes `photo=1` into the address (a copied link does not carry it); turning it off drops a `?photo` the page was opened with.
  Dragging to look and zoom still works. Logic: `photo.js`; hidden ids: `PHOTO_HIDE` (style.css hides each one under `html.photo`).
* **Phones (width 700 px or less):** a bottom bar with the tour caption over ◀ · Auto · Displays · Walk · ▶ (44 px tap targets, safe-area aware).
  The Displays menu starts closed and closes after a pick. A tap hops (or drops in from the overview), a swipe looks
  (one-finger drag orbits while viewing a display), pinch zooms while viewing; there is no swipe-to-next.
* **Reduced motion:** with the system setting "reduce motion", jumps, drop-ins and hops are a direct cut with no fade or glide.
* **`?walk=1`** (hidden developer hook, no UI) keeps the old rev11 tour: the camera flies down to the gate and walks the
  garden paths (Dijkstra route) to the display. Street View is off in that mode. The default navigation never routes.

**rev10** adds the walled **South Court** (y −46…−14, entered through a new south gate) with 11 more displays, a tiered
stone fountain, a raised reflecting pool, parterre beds and lawns, plus ambient sound and subtle wildlife (`extras.js`):
* **Water:** pool, fountain basins and bird-bath water use a moving double normal map (clearcoat reflections). The fountain's falling sheets scroll a streak texture, and about 700 droplet particles fall off both bowl rims and the top jet.
* **Sound:** looping birdsong and a light breeze everywhere, plus fountain water as positional audio at the fountain, so it gets louder as the view gets closer to it. Sound starts on the first click, tap or key press (browser autoplay rules). The header button mutes and unmutes it, and the setting is remembered. Sources and licences are listed in [AUDIO_CREDITS.md](AUDIO_CREDITS.md) and in the Displays panel. Add `?nosound` to the URL to disable it.
* **Wildlife:** 6 butterflies (two textured quads each) appear one at a time near the flower beds for about 20 s, then leave for 25–70 s. A low-poly white dove crosses the sky every 40–90 s, and about half the time it lands on a wall cap, a gate pier or the fountain rim for a few seconds.

## Guided tour bar and minimap
* **Tour bar** (desktop: bottom left; phones: the bottom bar). The caption always says what you are on: a gold headstone
  with `3 / 22` and the display's name and design while viewing a display, a green ring with `Walking` and the nearest
  path stop (within 12 m) on the paths, or `Garden overview`. Buttons: **◀ / ▶** step the tour (same order and wrap as
  before), **Guide me** opens the first display, **Auto** moves to the next display every 8 s (from the overview it starts
  at the first; it stops when you drag, scroll, press Walk or Back, or go to the overview; a fade holds its clock),
  **Walk** leaves the tour and stands you on the paths (from a display: at its view point facing the stone; otherwise at
  the garden entry), **Labels** hides the family names and keeps the headstone tags (names still show on hover and for the
  open display; remembered in this browser). Phones get ◀ · Auto · Displays · Walk · ▶ and no Labels button.
* **Minimap** (desktop: bottom right, 180 px; phones: top right, 104 px; hidden on very short landscape phones). North up,
  drawn from `showroom.json` only: paths (the graph's links), path stops, displays, the open display ringed in gold, and a
  blue arrow with a view cone for where you stand and which way you face. Tap a display to view it; tap anywhere else to
  stand at the nearest point on the paths. It is a plain 2D canvas: the static plan is drawn once and only the arrow is
  redrawn when it moves, so it adds no GPU textures (phone image-memory budget unchanged).
* Logic lives in `tour.js` (pure: no three.js, no DOM), tested by `tests/tour.test.mjs`.

## Run locally
Browsers block `fetch()` from `file://`, so serve the folder over HTTP:

```
python3 -m http.server 8080    # then open http://localhost:8080/
```

## Files
| path | what |
|---|---|
| `index.html`, `style.css`, `main.js` | viewer (Street View nav: drop in, hop, look, ground cursor; hotspots, list menu, fade engage, tour bar, minimap, deep links, orbit; hidden `?walk=1` walk) |
| `tour.js` | tour order, Next/Prev wrap, Auto clock, caption, minimap frame and tap picking (pure functions) |
| `tools/validate_graph.mjs` | node graph checks for both scenes (run in CI by `tests/graph.test.mjs`; `node tools/validate_graph.mjs` by hand) |
| `extras.js` | rev10: animated water and droplets, ambient and positional audio with mute, butterflies and dove |
| `assets/audio/*.mp3` | 3 mono 64 kbps loops (birds 60 s, fountain 45 s, breeze 40 s), seamless crossfade, about 1.1 MB total |
| `data/showroom.json` | **displays and path graph.** Edit this file to swap in Nick's picks (see below) |
| `assets/garden_web.glb` | 3D garden: walls, caps, hedges, edging, topiary, arbor, conservatory and interior planting, all 22 displays, the fountain, the reflecting pool (meshopt-compressed) |
| `assets/ground_bake.jpg` | Cycles top-down render of lawn, paths, beds, flowers and gravel aprons, with real sun and tree shadows baked in |
| `assets/horizon_pano.jpg` | Cycles 360° render of everything beyond about 150 m: ridges, tree belts, sky, clouds and aerial perspective |
| `assets/env_1k.hdr` | 1k copy of the CC0 Poly Haven HDRI used in Cycles, for reflections and ambient light |
| `assets/trees/*.png`, `assets/trees.json` | Cycles-rendered tree billboards (legacy fallback) and their instance positions |
| `tiles.js`, `assets/tiles/` | estate only: the garden as 8 baked tiles, 11 tree imposters, `SHA256SUMS` (see Tiles) |
| `shops3d.js`, `tools/shop_rows.mjs` | estate only: the walk-in Gift Shop and Accessories lodges (built in code, no downloads) and the checks for their `shops` rows (see below) |
| `builds.js`, `cruz.js`, `stone.js`, `upright.js`, `assets/displays/*/`, `assets/granite/*/` | estate only: real displays built from a shop drawing in place of a placeholder stone (see Real displays); `stone.js` draws any `upright` build from inches, `upright.js` is its numbers |
| `tools/make_cruz_assets.py`, `tools/make_cruz_ground.py` | CRUZ face / rock / flower pictures from the rendering, and its ground patch from the E1 bake |
| `tools/tiles_check.py` | headless checks for tiles: device rule, bytes, failures, load order, memory, speed, parity (see Tiles) |
| `assets/hedge_tile.jpg` (crop of `hedge_side.jpg`), `assets/lawn_tile.jpg`, `assets/tex/` | hedge, lawn and CC0 brick, sandstone and terracotta textures |
| `tools/` | regeneration scripts (run against `../estate_garden_showroom_rev10.blend`) |

## data/showroom.json
* Coordinates are **Blender world metres, Z up**: +X east, +Y north toward the conservatory. The viewer converts them to three.js as `(x, z, -y)`.
* `displays[]`, one entry per stone:
  * `id`, `label` (family), `title` (hotspot text; for South Court displays it is "Design – FAMILY"), `design`, `court`
  * `position`, `rotZdeg`
  * `front`: unit vector the inscription faces
  * `hotspot`: marker position
  * `lookAt`: orbit target
  * `viewNode`: the graph node of the view pose: the camera stands there at `eyeHeight` (the walk also ends there)
  * optional `build` (real displays, see below): `{ kind, dir, clear, ground }`
  * optional `view` (additive override, used only when the default pose clips a wall): `pos` `[x, y]` or `[x, y, z]`
    (Blender metres; z defaults to `eyeHeight`) replaces the `viewNode` position, and `minDist` / `maxDist` (m) and
    `minAzimuth` / `maxAzimuth` (degrees, three.js OrbitControls azimuth) replace the orbit limits. No display has one yet.
* optional `markers` (issue #21, additive): `[{ "node": "<existing node id>", "title": "Garden gate" }, ...]`. Each row marks one
  existing node with a floor marker; the viewer draws them from this list only (no ids or coordinates in `main.js`), so a new
  node (for example `gift_shop_door` later) gets a marker by adding one row. A bad row (unknown id, repeat, not an object) is
  skipped with one console warning and the page keeps working. CI (`validate_graph.mjs` rule 6, `tests/markers.test.mjs`)
  fails a committed bad row. Keep markers sparse (neighbouring markers about 8 to 12 m apart), off display `viewNode`s and
  3 m or more from a display's `position` / `hotspot`. There is no `teleportDots` list: markers are not a second hop graph.
* optional `tour`: an array of display ids for the Next/Prev order (see above). Not present yet.
* optional `shops` (estate): one row per store building, `{ id, store ("shop" | "acc"), title, center: [x, y], front: [fx, fy],
  nodes, inside, walk, shadowStopY }`. `nodes` are the crossing on the path (may be shared) then the door, in, mid, left and
  right stand points in that order (`shops3d.js` `STANDS`); `inside` is where the shop button drops you; `walk` are the floor
  boxes (`walkRects(row)`) that count as walkable for rule 5, so the lodge floor and its apron need no mask cells; `shadowStopY`
  stops the lodge shadow short of the garden wall. The viewer keeps a row's nodes shut (no hops, no map dots) until that
  store's catalog says it is on. `tools/shop_rows.mjs` checks each row; `tests/shops3d.test.mjs` checks the rows match the lodge plan.
* `nodes` maps a unique id to `[x, y]` on the ground (eye height is added in the viewer) or `[x, y, z]` (z = camera
  height). These are the Street View stand points. The viewer has no node names or coordinates of its own, so new
  nodes (for example later shop doors) hop like any other node.
* `edges` lists the hops. `[a, b]` is a two-way link. `{"from": "a", "to": "b", "oneWay": true}` is a one-way link
  (a to b only; no data uses it yet). `?walk=1` also routes over this graph (Dijkstra, fillets of 0.7 m or less).
* `entryNode` is the South Court gate (`sgate`). Every node must be reachable from it. With `?walk=1`, walks from the overview start there.
* **CI check** (`tests/graph.test.mjs` with `tools/validate_graph.mjs`, both scenes): unique non-empty ids, no orphan
  nodes, every link two-way or explicit one-way, every endpoint exists, every node reachable from `entryNode`, every
  display `viewNode` exists, and (estate) every node and edge on walkable mask cells (value 1) with the clearance below.
  The rosary scene has no committed walk mask, so it gets the reachability check only.

**Swapping a display for one of Nick's picks:**
1. Replace the stone in the .blend at the same spot.
2. Re-export with `tools/export_web_glb.py`.
3. Edit `label` and `design` in the JSON.

If a stone moves:
1. Update `position` and `rotZdeg`.
2. Run `python3 tools/build_graph.py`. It re-validates every edge, adds new nodes and edges, and writes `tools/graph_debug.png`.
   It keeps the committed `displays` rows byte-for-byte, existing node coordinates and existing edges (a committed edge
   that now fails the mask is reported, not dropped). Move a view node by hand in the JSON, or use `--fresh` to rebuild everything.

**Path safety:** every edge is sampled every 5 cm against `tools/walkmask.npy`, a top-down raycast of the rev10 .blend at 0.1 m cells (x −17…17, y −52…34). An edge must stay on paths, plaza, forecourt, gravel aprons or the conservatory floor, and keep at least 0.30 m from any stone, planter, wall or hedge footprint (0.10 m inside the conservatory, where plant footprints are generous leaf bounding boxes). Edges that fail are dropped. All nodes must be reachable from the gate; `build_graph.py` prints any that are not.

## Tiles (estate garden, issue #32)
The estate loads the legacy garden first (`garden_web.glb`, `ground_bake.jpg`; still pinned), then draws 8 baked tiles on top
(`E0 E1 E2 E3 W0 W1 W2 W3`, Cycles lightmaps, near-camera 3D grass, reflection probes) and 11 tree imposters (8-view atlases).
A tile that has not arrived, or failed, leaves the legacy garden showing. The two scan displays (angel wing, Horn upright) are inside
tiles W2 and E2; the displays have no `model` field and `scan_angel_wing_web.glb` / `upright_19412_rev2_web.glb` are not loaded
(the files and their CI pins stay). The conservatory (`garcia`, `thompson`) is outside every tile and stays legacy.
Rosary never loads tiles.

* **Files:** `assets/tiles/index.json` (tile list, `core` boxes, byte sums, imposter list); per tile `tile.glb` (meshopt), `tile.json`, WebP textures
  `env_combined`, `ground`, `mon_albedo`, `mon_irr` (full size and `_lo` half size; E2 and W2 add one scan lightmap); `imp_*.webp` imposter atlases.
  All URLs are relative to the page (`assets/tiles/...`) and all sit behind sign-in.
* **Device rule** (checked once at start, never switches): the phone set (`_lo`) is used when the pointer is coarse, the window is 700 px wide or less,
  Save-Data is on, `navigator.deviceMemory` is 4 or less, or the URL has `?tiles=lo`. Otherwise the desktop set. A device requests only its own set.
* **Flags:** `?tiles=off` (legacy garden only), `?tiles=lo`, `?tiles=hi`, `?nograss`, `?noprobe`, `?agx` (AgX tone mapping on the estate instead of ACES).
* **Look (estate only):** ACES tone mapping, exposure 0.62, light fog, sun `directionBlender` `[0.8365, 0.2241, -0.5]`, `bake_meta.json` `hdriRotZdeg` -194.0.
  The tiles are baked with this sun. Rosary keeps AgX, exposure 1.0, no fog.
* **Order:** the loading screen closes when the legacy garden is ready (it must close in 30 s or less on Fast 4G); the one tile nearest the start camera (or the `?d=` display) loads next and the other tiles stream one at a time, always the one nearest
  the current camera or the display you just went to. A small status line shows `Improving quality… n / 8`. Any failed file logs one `console.error` and is skipped.
* **Old garden under the tiles:** inside a loaded tile the old garden is clipped (`main.js` hands `setupTiles` the ground, lawn ring and garden GLB as `legacy`;
  `extras.js` water, butterflies and dove are never clipped). A legacy mesh that the loaded tiles cover completely is removed and its geometry, materials and
  textures freed (`window.__tiles.legacyFreed`); partly covered meshes, the conservatory, the outer walls and the water stay. The old files are still downloaded:
  the first view and everything outside the tiles come from them.
* **Fountain water in the tiles:** the bake holds the fountain's falling-water sheets and jet as solid surfaces, baked near black. `extras.js` draws that
  water live (marked `userData.liveSheet`), so each tile's env material skips a pixel that is near black (`SHEET_DARK`), upright, and on the wall of a
  live sheet within its height (`cutBakedSheets` in `tiles.js`). Without it the fountain tiers showed as black drums. Lit stone in the same place stays.
* **Phones (the `_lo` set):** 1x resolution, no edge smoothing (antialias off), no live shadows (the tiles carry baked light). Pictures are redrawn at half width and height as they load
  (`halfImage` in `tiles.js`): the scans inside the tile models, the tree-card atlases, the sky, the old ground bake and the `assets/tex/*` material textures.
  That is a quarter of the memory each (about 630 MB down to about 320 MB on the `viewer.memory()` estimate); the files and the download are unchanged.
  The tiles' own `_lo` pictures and the old garden's 512 px textures stay as they are. Desktop and rosary are unchanged.
* **Pins:** CI pins `viewer/assets/tiles/SHA256SUMS` (`816ff94c2c2b07e4bacfee1d337385c534632cfa7e066250985ffc088185147f`) and then runs
  `sha256sum -c assets/tiles/SHA256SUMS` over all 96 files. `tests/tiles.test.mjs` proves the manifest, `index.json` and the `tile.json` files agree.
  Do not re-commit changed tile files: each copy adds up to 31 MB to git history. No Git LFS.
* **Checks:** `python3 tools/tiles_check.py OUTDIR smoke|device|failure|order|geom|rosary|parity|links|warm|memory|frames|net` (Playwright; `CHROME=` picks the browser, `--gl gpu`).

## Real displays (`builds.js`)
The stones in the garden are placeholders. A display row with a `build` object is drawn by `builds.js` from its shop drawing instead.
The first one is **CRUZ** (row id `mercer`, South Court, just inside the gate on the right, facing west into the sun), in place of the
MERCER serpentine placeholder. The id stays `mercer`, so `?d=mercer`, the view node and the tour order are unchanged.

* **Shape** (`cruz.js`, inches, from the shop drawing): base 72 x 14 x 8 as one block (`ptpmBase`): polished top and a 2" polished margin polished into the rock pitch below it, one outer face, no lip; die 56 x 8,
  28" to the top of the cross, serpentine shoulders (16.97") and a 22.06" tablet stepped up 2.82", cross cut from the same stone; two 9" square
  tapered vases (4" to 5") on the base ends, silk flowers. The curves and the cross are traced from the to-scale front rendering (11.625 px per inch).
  Top Black, polished five sides (P5), as the drawing says.
* **Pictures** (`assets/displays/cruz/`, 218 KB): `face.webp` 1024 x 512 is the die front from the rendering, background taken out, nothing added;
  the etched parts are matte and the black is polished (one shader tweak, no second texture). The back shows only the white cross outline
  (drawing: "outline cross on front and back"), from the same picture. `rock.webp` is the rendering's rock-pitch band, `flowers.webp` its two bouquets.
* **The old stone goes:** `builds.js` removes the placeholder node (`blenderObject`) from the old garden model, and `tiles.js` (`cutBoxes`) drops
  the placeholder's triangles from each tile as it loads (only `PM_*` monument triangles whose centre is inside `build.clear` and below 3 m).
* **Ground:** the E1 ground bake still holds the old stone's black footprint and its long shadow. `ground.webp` is a patch of that bake on the same
  pixel grid with both painted out from unshadowed gravel and lawn, and the new stone's shadow put in (same sun, same shadow strength as the bake).
  It sits 3 mm over the ground, fades in at its edges and shows when tile E1 does; the near grass takes its colours from it too.
* **Light:** the stone is lit live (sun, sky, HDRI), like the old garden's stones, with live shadows on desktop and none on phones. On desktop it
  also takes tile E1's reflection probe.
* **Phones:** rock, flowers and ground patch at half size; the face stays full size so the lettering stays sharp. About 3.5 MB of GPU memory
  on phones and 5.7 MB on desktop; about 6,200 triangles in, 5,800 placeholder triangles out.
* **Regenerate** (from `viewer/`):
  ```
  node -e "import('./cruz.js').then(m => console.log(JSON.stringify(m.dieOutline(0.25))))" > /tmp/cruz_outline.json
  python3 tools/make_cruz_assets.py RENDER_FRONT.png /tmp/cruz_outline.json assets/displays/cruz
  python3 tools/make_cruz_ground.py assets/tiles/E1/ground.webp /tmp/cruz_outline.json assets/displays/cruz   # prints build.ground
  ```
  `tools/build_graph.py` rebuilds display rows from the .blend; after a `--fresh` run, put the `build` object, `topZ`, `hotspot` and `lookAt` back.
* **Tests:** `tests/tiles.test.mjs` c1 to c5 (drawing sizes, the row and its boxes, the pictures, the built stone, the tile hooks).


### Uprights from data (`stone.js`, `upright.js`)
Besides CRUZ, a `build` of `"kind": "upright"` is drawn from numbers alone (die outline: horseshoe, serpentine or flat; rock-pitch or PTPM base;
tapered or round vases; two etch pictures), with the TMS granite swatches tiled by position at true 12 in scale, mirrored at the seams, never stretched.
Rows `angel_wing_scan` (Horseshoe upright with vases, Georgia Grey) and `upright_19412` (Bahama Blue serpentine companion) are these; they replaced the two lidar
scans (`build.dropNodes` removes the scan node from the W2 / E2 tile model, `tiles.js` `dropNodes`; the tile files are untouched). Swapping a piece is images + dimensions:
see **`docs/ADDING-A-PIECE.md`** (this folder) (slots, face-picture files, ground patch tool, the list of placeholders still to build). Tests: `tests/pieces.test.mjs`.

## Regenerate
```
B=/workspace/tools/blender-5.2.0-linux-x64/blender; REV9=../estate_garden_showroom_rev10.blend   # (variable name kept)
$B -b $REV9 -P tools/walk_mask.py -- tools/walkmask                 # mask + display dims + sun
python3 tools/build_graph.py                                       # data/showroom.json
$B -b $REV9 -P tools/bake_web.py -- assets env,hedge,trees,pano,ground 32
$B -b $REV9 -P tools/export_web_glb.py -- /tmp/web_raw.glb          # then the gltf-transform chain below
npx @gltf-transform/cli@4 resize --width 512 --height 512 | dedup | (../scripts/v8/fix_glb_texcoord.py) | prune | weld | simplify --ratio 0.5 --error 0.0005 | meshopt
python3 tools/make_lawn_tile.py                                    # lawn tile from the ground bake
python3 tools/capture.py tools/shots garcia                         # headless Chromium check + screenshots (fade jump)
```

## Headless checks (`tools/capture.py`)
Serves `viewer/` itself on a local port (no sign-in gate) and drives headless Chromium with SwiftShader (default) or the GPU (`--gl gpu`).
`CHROME=/usr/bin/google-chrome` selects the browser binary. Every page load prints the WebGL renderer string.
Fade times (AC 1, AC 6) are measured from `#fade` opacity sampled on every animation frame. When the median frame interval is over 50 ms (typical for SwiftShader), they are reported as "not measurable (slow renderer)", and the static check (`0.35s` / `fadeMs 350`) is the pass criterion. Use `--gl gpu` for measured times.
```
python3 tools/capture.py OUT [display_id] [scene]                   # overview, timed fade jump, arrived screenshot
python3 tools/capture.py OUT garcia --mode walk                     # ?walk=1: overview, mid-route and arrival, as in rev11
python3 tools/capture.py OUT --mode nav                             # Street View pass (estate + rosary): OUT/nav_summary.json + PNGs
python3 tools/capture.py OUT --mode markers                         # arrows + markers + phone polish (issue #21): OUT/markers_summary.json + mk_*.png
python3 tools/capture.py OUT kurz estate --mode markers --viewport mobile --gl gpu   # one scene on a phone (also: AC A ring at 360x780, 390x844, 390x985, 430x932; AC B button sizes; AC C pinch)
python3 tools/capture.py OUT "" rosary --mode nav --viewport mobile # one scene, 390x844 touch
python3 tools/capture.py OUT --mode nav --size 1280x800             # viewport size override (keeps the device type)
python3 tools/capture.py OUT --viewport mobile                      # 390x844 touch phone (default desktop 1280x720)
python3 tools/capture.py OUT --d garcia                             # deep link ?d=garcia
python3 tools/capture.py OUT --plan                                 # issue #13 test plan, estate + rosary; OUT/plan_summary.json
python3 tools/capture.py OUT "" rosary --plan                       # test plan for one scene only
python3 tools/capture.py OUT --only timing --gl gpu                 # desktop timing checks only (AC 1, 2, 3, 6, 7), hardware WebGL
```

## Mapping the same data to Unreal later
The walk described here mirrors the web viewer's `?walk=1` mode; a fade between view poses (`viewNode` at eye height, `lookAt`) maps to a camera cut with a fade in UMG or Sequencer.
* **Units and axes:** Blender metres (Z up, right-handed) to Unreal centimetres (Z up, left-handed): `UE = (x*100, -y*100, z*100)`, and yaw `UE_yaw = -rotZdeg`. If the FBX or glTF import is set to "convert scene", check one stone first, because the importer may already flip Y.
* **Displays:** import `displays[]` as a **DataTable** with a row struct holding `Id`, `Label`, `Design`, `Location`, `Yaw`, `LookAt` and `ViewNode`. A `BP_DisplayHotspot` actor per row carries a `WidgetComponent` (the label pill) and a sphere collision for clicks or gaze. Its `OnClicked` calls `BP_ShowroomPawn.WalkTo(Id)`.
* **Paths:** import `nodes` and `edges` into a `BP_PathGraph` actor holding a `TMap<FName, FVector>` and an adjacency list. Run Dijkstra in Blueprint or C++, then build a `USplineComponent` through the route points, with tangents and fillets like the web version. The pawn advances along the spline at 220 cm/s with ease in and out. Its camera looks ahead along the spline and blends to `LookAt` over the last 5 m.
* **Arrival:** switch to a `SpringArm` orbit pawn targeting `LookAt`, with arm length 100–700 cm and pitch clamped above the ground. A "Back to overview" UMG button blends to the overview CineCamera with `SetViewTargetWithBlend`.
* **Alternatives:** NavMesh with `FindPathToLocationSynchronously` restricted by NavArea modifiers on the paths, or one Sequencer shot per display. The JSON graph keeps behaviour identical to the web viewer, so it is the recommended route.
* Nick's existing fly-through (`CAM_aerial_overview`, frames 1–217) is untouched and can become the Unreal "Overview" sequence.

## Scenes
* The default scene (no `scene` parameter) is the estate garden, loaded from `assets/` and `data/` as described above.
* `?scene=rosary` loads the St. Francis Rosary Garden from `scenes/rosary/` (its own `assets/` and `data/showroom.json`, same schema).
* Unknown or empty `scene` values fall back to the estate garden.
* Extras (water, audio, wildlife from `extras.js`) run only in the estate scene.

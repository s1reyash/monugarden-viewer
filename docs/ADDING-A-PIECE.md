# Adding or swapping a showroom piece (images + dimensions)

The estate garden at `/viewer` shows real monuments built in the browser from **inches**. A piece is one row of
`viewer/data/showroom.json` (the *slot*) plus a `build` object (the *piece*). To swap a piece you change numbers and drop in pictures; no code.

All sizes are **W x D x H** (width left to right, depth front to back, height bottom to top), in inches, as the shop drawing reads.

## How a slot works

* A **slot** is a row in `showroom.json` `displays`: `id` (never changes, it is the deep link `?d=<id>`), `position` and `rotZdeg`
  (where it stands and which way its front faces, Blender metres), `viewNode` / `hotspot` / `lookAt` (camera), `topZ` (height in metres).
  The id stays when the piece changes, so links, the tour and the walk graph keep working.
* A **piece** is the row's `build` object. `viewer/builds.js` builds it at load (`addBuilds`); `viewer/stone.js` draws an `upright` build;
  `viewer/upright.js` holds the numbers (outlines, checks, file names) that the tests and tools also read.
* What the slot held before is removed in one of two ways:
  * a **lidar scan** is its own node in the tile model: list it in `build.dropNodes` (`"T_W2_angel_wing_scan"`); `tiles.js` removes it when the tile loads
    and never fetches its lightmap. (Slots `angel_wing_scan` and `upright_19412` were these.)
  * a **baked placeholder** (the `MON_*` stones, rows without a `build`) is part of the tile's monument mesh: give the build a `clear` box
    (`[xMin, xMax, yMin, yMax]` in Blender metres, take the stone's `bbox` from `viewer/tools/walkmask_displays.json`, a little wider) and `tiles.js` cuts those triangles out.
* The ground in the tile bake still shows the old stone's footprint and shadow. A **ground patch** (`build.ground` + `<dir>/ground.webp`) paints that out and lays the
  new stone's shadow. `viewer/tools/make_display_ground.py` makes it (below).

## Swap a piece: the steps

1. **Granite.** `build.granite` names a folder `viewer/assets/granite/<name>/` with `polish.webp`, `frost.webp`, `rough.webp`: the TMS swatches
   (12 in squares; polish = polished stone, frost = the etch, rough = rock pitch). They tile at true 12 in scale and are never stretched.
   To add one: save the three swatches as square WebP (768 to 1024 px, quality 80) in a new folder. Present: `georgia_grey`, `bahama_blue`.
2. **Shape.** Edit `build`:

   ```json
   "build": {
     "kind": "upright", "dir": "assets/displays/<piece>/", "granite": "georgia_grey",
     "die":  { "w": 22, "d": 6, "h": 24, "top": { "shape": "horseshoe", "spring": 25 } },
     "base": { "w": 36, "d": 12, "h": 6, "finish": "rockpitch" },
     "foundation": { "w": 42, "d": 18, "h": 4 },
     "vases": [ { "shape": "tapered", "x": -14.5, "bottom": 4, "top": 5, "h": 9 }, { "shape": "tapered", "x": 14.5, "bottom": 4, "top": 5, "h": 9 } ],
     "front": "front.webp", "back": "back.webp",
     "dropNodes": ["T_W2_angel_wing_scan"], "ground": [xMin, xMax, yMin, yMax]
   }
   ```

   * `die.top.shape`: `horseshoe` (round head of radius w/2, legs `spring` degrees narrower), `serpentine` (`end` = height at the ends, `flat` = crest width) or `flat`.
   * `base.finish`: `rockpitch` (pitched on all four sides, sawn top) or `ptpm` (polished top and `margin` inches of polished band over the pitch, one block).
   * `vases`: `tapered` (square, `bottom` and `top` widths) or `round` (`w`); `x` is the centre from the middle of the stone (negative = left as you face it).
   * `foundation` is below ground: not drawn, only checked (it must cover the base).
   * The build is checked on load and in `tests/pieces.test.mjs` (die on the base, vases on the base and clear of the die). Names, `topZ`
     (base + die height in metres), `hotspot` (topZ + 0.55) and `lookAt` in the row are updated by hand.
3. **Face pictures** (the etching). Each face has a named slot in the piece's folder:
   * `viewer/assets/displays/<piece>/front.webp` and `back.webp`, set by `build.front` / `build.back` (omit the key for plain polished granite on that face).
   * The picture is the **die's face, edge to edge** (aspect = die w : h, so 22 x 24 gives 1024 x 1117 and 48 x 28 gives 1536 x 896; the back is viewed from behind, so it is drawn
     the right way round, not mirrored). Anything outside the die outline is ignored.
   * `"mode": "art"` (default): black and white; white = etched (frost swatch, matt), black = polished. Use this for laser art and lettering.
     `"mode": "render"`: the picture's own colours are used as the face (like the CRUZ rendering). Write `"front": { "file": "front.webp", "mode": "render" }`.
   * The pictures in the repo now are **placeholders** drawn by `viewer/tools/make_piece_art.py` (a cowboy on a horse and a rocking-R brand for the horseshoe;
     cross, flowers and the sample wording for the Bahama Blue piece). Replace the files with the real artwork, same names and sizes, nothing else changes.
     Lettering is Modified Roman, ALL CAPS, months like "JUNE".
4. **Ground patch.** From `viewer/`: `node tools/piece_solids.mjs > /tmp/piece_solids.json`, then
   `python3 tools/make_display_ground.py <id> assets/tiles/<tile>/ground.webp /tmp/piece_solids.json assets/displays/<piece>` (needs numpy, scipy, Pillow).
   Add the piece's entry to `tools/display_ground.json` first (tile extents, patch box, the gravel circle, the old scan's height, `oldShadow`). It prints the `ground` bounds for the row.
   Re-run it whenever the base size or position changes. It never edits the tile files (CI pins their hashes).
5. **Test and look.** `node --test tests/*.test.mjs`, then open the Vercel preview, `/viewer/?d=<id>`.

## The slots and what is still a placeholder

| Slot | State |
| --- | --- |
| `mercer` (CRUZ) | built (kind `cruz`, `builds.js`) |
| `angel_wing_scan` (W2) | built: Horseshoe upright with vases, Georgia Grey (swapped from the lidar scan; placeholder etching) |
| `upright_19412` (E2) | built: Bahama Blue serpentine companion, order 19069 (swapped from the lidar scan; placeholder etching and sample wording) |
| `kurz`, `anderson`, `smith`, `miller`, `johnson`, `williams`, `davis`, `wilson`, `brown` | baked placeholders (`MON_*` in tiles), still to build |
| `garcia`, `thompson` | baked placeholders inside the lodge (`inside`), still to build |
| `whitfield`, `foster`, `bennett`, `hayes`, `reynolds`, `coleman`, `sullivan`, `parker`, `harrington`, `callahan` | baked placeholders in the South Court (`court`), still to build |

The shop lodges (gift shop, accessories) are separate (`shops3d.js`) and untouched by this.

## Notes

* A die with a serpentine or horseshoe top is one extruded outline with a 0.12" polished bevel; the faces and the edges are separate materials, so the etching never wraps the edge.
* Phones get half-size swatches and ground patch; the face pictures stay full size (lettering).
* To change the placeholder art: edit and run `MODIFIED_ROMAN_TTF=<font.ttf> python3 viewer/tools/make_piece_art.py <out dir>`.

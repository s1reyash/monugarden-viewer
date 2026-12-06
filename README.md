# MonuGarden Viewer

A walk-through 3D memorial garden that runs in any web browser: drop in from the air, walk the paths Street View style, and stop at each monument to look it over. It's the engine behind [MonuGardens](https://monugarden.com), the online display gardens that monument companies and funeral homes put on their websites.

![The estate garden from the overview](docs/img/overview.jpg)

- **No build step, no CDN.** Plain JavaScript modules, with three.js r170 included in `vendor/`.
- **Real monuments from inches.** A display is a row in `data/showroom.json`: give it the shop drawing's sizes and face pictures, and the stone is built in the browser. See [docs/ADDING-A-PIECE.md](docs/ADDING-A-PIECE.md).
- **Phone first.** Swipe to look, tap to walk, pinch to zoom, with 44 px tap targets throughout.

## Run it

```
python3 -m http.server 8080     # from this folder, then open http://localhost:8080/
```

Any static file server works. Useful links: `?d=<display id>` opens on one stone, and `?photo=1` hides the controls so you can take a clean picture.

## Test it

Needs Node 22. Nothing to install.

```
node --test tests/*.test.mjs
```

## What's in here

| Path | What it is |
|---|---|
| `main.js` | the viewer: overview, Street View walking, displays, tour, minimap |
| `tour.js`, `photo.js`, `cruz.js`, `upright.js` | pure logic (no three.js, no page), which the tests drive |
| `stone.js`, `builds.js` | builds monuments from inches |
| `tiles.js` | streams the garden in baked tiles |
| `data/showroom.json` | the displays, the walking graph and the path stops |
| `scenes/rosary/` | a second, smaller garden |
| `tools/` | Python and Node scripts for baking, walk masks and graph checks |
| `docs/VIEWER.md` | every detail of how the viewer behaves |

`giftshop.js` and `embed-cta.js` only switch on when a MonuGardens server answers. Run on their own, they stay off.

## Contributing

Bug reports, phone testing and code are all welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), or pick up an issue labeled `good first issue`.

## License

- **Code** (`*.js`, `*.mjs`, `*.py`, `*.html`, `*.css`, `tests/`, `tools/`) is under the [Functional Source License 1.1](LICENSE) (FSL-1.1-ALv2). You can use it, change it, learn from it, and build your own things with it. The one thing you can't do is offer it as a commercial product or service that competes with MonuGardens. **Each version becomes Apache 2.0, fully open source, two years after it's released.**
- **The garden and monument art** (the 3D models, textures, photos and baked tiles in `assets/` and `scenes/*/assets/`) is © Nick Kurz, all rights reserved. You may run it locally to develop and test the viewer, but not host it or use it in your own product. Bring your own garden. See [ASSETS.md](ASSETS.md).
- The ambient audio has its own licenses ([AUDIO_CREDITS.md](AUDIO_CREDITS.md)), and three.js is MIT (`vendor/three/LICENSE`).
- "MonuGarden", "MonuGardens" and the MonuCore name are trademarks and aren't licensed to you. Forks are welcome under a different name.

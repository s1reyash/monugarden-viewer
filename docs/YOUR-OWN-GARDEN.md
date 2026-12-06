# Bring Your Own Garden

The garden art in this repository is all rights reserved (see [ASSETS.md](../ASSETS.md)), but the viewer engine can load any scene you provide.

## Smallest Working Garden

1. **Ground model**: export a single GLB (for example `assets/ground.glb`) containing your terrain or courtyard.
2. **Walk graph (`showroom.json`)**: define at least three reachable nodes (`entry`, `mid`, `view_01`), two-way edges between them, and one display pointing at `view_01`:

```json
{
  "entryNode": "entry",
  "nodes": [
    { "id": "entry", "x": 0, "y": 1.6, "z": 6 },
    { "id": "mid", "x": 0, "y": 1.6, "z": 3 },
    { "id": "view_01", "x": 0, "y": 1.6, "z": 0 }
  ],
  "edges": [
    ["entry", "mid"],
    ["mid", "view_01"]
  ],
  "displays": [
    {
      "id": "sample_01",
      "title": "Sample Display",
      "viewNode": "view_01"
    }
  ]
}
```

## Validate the Graph

Run the graph validator against your scene:

```bash
node tools/validate_graph.mjs data/showroom.json
```

It checks that node IDs are unique, every edge references existing nodes, and every `display.viewNode` is reachable from `entryNode`.

## Preview Locally

Serve the repository root with any static HTTP server (for example `python3 -m http.server 8080`) and open `http://localhost:8080`.

#!/usr/bin/env python3
"""Headless checks for the baked-tile garden (issue #32). Needs Playwright for Python and a Chrome/Chromium.
usage: python3 tools/tiles_check.py OUTDIR CASE [--gl swiftshader|gpu]      CHROME=/path/to/chrome selects the browser
CASE: smoke | device | bytes | failure | order | memory | net | warm | rosary | links | parity
Serves viewer/ on localhost (no sign-in gate; the gate has its own tests), counts the body bytes it sends per request,
and writes OUTDIR/<case>.json plus screenshots. Bytes are response bodies before compression."""
import sys, os, json, time, threading, http.server, functools, argparse, statistics, re
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser(); ap.add_argument("outdir"); ap.add_argument("case"); ap.add_argument("--gl", choices=["swiftshader", "gpu"], default="swiftshader")
ap.add_argument("--root", default=None, help="serve another viewer folder (a `main` checkout) for parity runs")
ARGS = ap.parse_args(); os.makedirs(ARGS.outdir, exist_ok=True)
ROOT = ARGS.root or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

REQ = []   # {path, bytes, status, t}
class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header("Cache-Control", "private, no-cache")
        if getattr(self, "_etag", None) and self._code == 200: self.send_header("ETag", self._etag)
        super().end_headers()   # what the gate sends on every authed response
    def send_response(self, code, message=None):
        self._code = code; super().send_response(code, message)
    def copyfile(self, src, dst):
        n = 0
        while True:
            b = src.read(65536)
            if not b: break
            dst.write(b); n += len(b)
        REQ.append({"path": self.path, "bytes": n, "status": self._code, "t": time.time()})
    def do_GET(self):   # ETag + 304 like the real host (the gate sends no-cache, so the browser revalidates and gets a 304)
        f = self.translate_path(self.path.split("?")[0])
        if os.path.isfile(f):
            st = os.stat(f); et = '"%x-%x"' % (int(st.st_mtime), st.st_size)
            if self.headers.get("If-None-Match") == et:
                self._code = 304; self.send_response(304); self.send_header("ETag", et); self.end_headers(); return
            self._etag = et
        super().do_GET()
def serve(root):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=root))
    threading.Thread(target=srv.serve_forever, daemon=True).start(); return srv.server_address[1]
PORT = serve(ROOT)
URL = f"http://127.0.0.1:{PORT}/index.html"
TILES = re.compile(r"/assets/tiles/")
FULLTEX = re.compile(r"/(env_combined|ground|mon_albedo|mon_irr|irr_[a-z0-9_]+)\.webp$")
LO = re.compile(r"_lo\.webp$")
IDS = None

def launch(p):
    chrome = os.environ.get("CHROME") or None
    if ARGS.gl == "gpu":
        a = (["--use-angle=metal"] if sys.platform == "darwin" else ["--use-gl=angle"]) + ["--ignore-gpu-blocklist"]
        return p.chromium.launch(executable_path=chrome, args=a, **({} if chrome else {"channel": "chromium"}))
    return p.chromium.launch(executable_path=chrome, args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])

def new_ctx(b, phone=False, w=1280, h=720, init=None, **kw):
    o = dict(viewport={"width": 390 if phone else w, "height": 844 if phone else h}, **kw)
    if phone: o.update(is_mobile=True, has_touch=True, device_scale_factor=2)
    c = b.new_context(**o)
    if init: c.add_init_script(init)
    return c

def watch(pg, log):
    pg.on("console", lambda m: log.append({"type": m.type, "text": m.text[:300]}) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: log.append({"type": "pageerror", "text": str(e)[:300]}))

def total(since=0): return sum(r["bytes"] for r in REQ[since:])

def load(pg, q="", timeout=180):
    """Open the viewer; returns {readyBytes, readyMs}. Poll window.__ready from here so the byte count is taken when it flips."""
    t0 = time.time(); n0 = len(REQ)
    pg.goto(URL + ("?" + q if q else ""), wait_until="commit")
    ready = None
    while time.time() - t0 < timeout:
        try:
            if pg.evaluate("window.__ready === true"): ready = {"readyBytes": total(n0), "readyMs": round((time.time() - t0) * 1000)}; break
        except Exception: pass
        time.sleep(0.05)
    return ready or {"readyBytes": None, "readyMs": None}, n0

def settle(pg, n0, cap=150):
    """Wait until all tiles are settled and the byte count has been still for 4 s (imposters done)."""
    t0 = time.time(); last = total(n0); still = time.time()
    while time.time() - t0 < cap:
        time.sleep(0.5)
        s = pg.evaluate("window.__tiles ? window.__tiles.settled : -1"); cur = total(n0)
        if cur != last: last, still = cur, time.time()
        if (s >= 8 or s == -1) and time.time() - still > 4: break
    return {"settledMs": round((time.time() - t0) * 1000), "totalBytes": total(n0)}

def summarize(n0):
    rs = REQ[n0:]; t = [r for r in rs if TILES.search(r["path"])]
    return {"requests": len(rs), "tileFiles": len(t), "tileBytes": sum(r["bytes"] for r in t if not re.search(r"/imp_", r["path"])),
      "impBytes": sum(r["bytes"] for r in t if re.search(r"/imp_", r["path"])), "impFiles": len([r for r in t if "/imp_" in r["path"]]),
      "loReq": len([r for r in t if LO.search(r["path"])]), "fullTexReq": len([r for r in t if FULLTEX.search(r["path"]) and not LO.search(r["path"])]),
      "scanGlbReq": len([r for r in rs if re.search(r"scan_angel_wing_web|upright_19412_rev2_web", r["path"])]), "treePng": len([r for r in rs if re.search(r"/assets/trees?/|tree_.*\.png", r["path"])]),
      "largestTile": max([r["bytes"] for r in t] or [0]), "tilePaths": [r["path"].split("?")[0] for r in t]}

def info(pg): return pg.evaluate("""() => ({ mode: window.__tiles && window.__tiles.mode, tiles: window.__tiles && window.__tiles.loaded, settled: window.__tiles && window.__tiles.settled,
   failed: window.__tiles && window.__tiles.failed, order: window.__tiles && window.__tiles.order, tm: window.viewer ? 0 : 0 })""")

def out(name, data):
    json.dump(data, open(os.path.join(ARGS.outdir, name + ".json"), "w"), indent=1); print(json.dumps(data, indent=1)[:6000])

def case_smoke(b):
    c = new_ctx(b); pg = c.new_page(); log = []; watch(pg, log)
    r, n0 = load(pg, "debug&manual"); s = settle(pg, n0)
    pg.evaluate("window.viewer.renderOnce()"); pg.screenshot(path=os.path.join(ARGS.outdir, "smoke_overview.png"))
    out("smoke", {**r, **s, **summarize(n0), "info": info(pg), "console": log})

BAD = lambda log: [l for l in log if l["type"] in ("error", "pageerror") and "404" not in l["text"]]   # the known favicon.ico 404 is the only allowed resource error
CASES = [  # AC 11: name, kwargs for the context, init script, query, expected set
    ("desktop 1280x720", dict(), None, "", "hi"),
    ("touch phone 390x844", dict(phone=True), None, "", "lo"),
    ("desktop 600 px wide", dict(w=600, h=720), None, "", "lo"),
    ("desktop Save-Data", dict(), "Object.defineProperty(navigator,'connection',{get:()=>({saveData:true})})", "", "lo"),
    ("desktop deviceMemory 4", dict(), "Object.defineProperty(navigator,'deviceMemory',{get:()=>4})", "", "lo"),
    ("desktop ?tiles=lo", dict(), None, "tiles=lo", "lo"),
    ("phone ?tiles=hi", dict(phone=True), None, "tiles=hi", "hi"),
    ("desktop ?tiles=off", dict(), None, "tiles=off", "off"),
]
CAP = {"hi": dict(tile=25_800_000, imp=2_400_000, ready=24_500_000, total=45_000_000), "lo": dict(tile=14_100_000, imp=2_400_000, ready=23_000_000, total=33_500_000)}

def case_device(b):
    res = []
    for name, kw, init, q, want in CASES:
        c = new_ctx(b, init=init, **kw); pg = c.new_page(); log = []; watch(pg, log)
        r, n0 = load(pg, "debug&manual" + ("&" + q if q else "")); s = settle(pg, n0, cap=120); sm = summarize(n0); i = info(pg)
        mode = i["mode"] or "off"
        ok = mode == want and (want != "hi" or sm["loReq"] == 0) and (want != "lo" or sm["fullTexReq"] == 0) and (want != "off" or sm["tileFiles"] == 0) and not BAD(log)
        row = {"case": name, "want": want, "mode": mode, "ok": ok, "loReq": sm["loReq"], "fullTexReq": sm["fullTexReq"], "tileFiles": sm["tileFiles"], **r, **s,
               "tileBytes": sm["tileBytes"], "impBytes": sm["impBytes"], "largest": sm["largestTile"], "scanGlbReq": sm["scanGlbReq"], "treePng": sm["treePng"], "bad": BAD(log)}
        if want in CAP and name in ("desktop 1280x720", "touch phone 390x844"):
            cp = CAP[want]; row["budgets"] = {"tileSet": [sm["tileBytes"] + 0, cp["tile"]], "imposters": [sm["impBytes"], cp["imp"]], "ready": [r["readyBytes"], cp["ready"]], "total": [s["totalBytes"], cp["total"]], "largest": [sm["largestTile"], 3_500_000]}
            row["budgetsOk"] = all(v[0] is not None and v[0] <= v[1] for v in row["budgets"].values())
        res.append(row); c.close(); print(name, "->", mode, "ok" if ok else "FAIL", flush=True)
    out("device", {"cases": res, "allOk": all(r["ok"] for r in res)})
case_bytes = case_device

def goto_pose(pg, pid):
    pg.evaluate("(id) => { const v = window.viewer; v.setFadeMs(0); if (id === 'overview') v.goOverview(); else v.goTo(id); }", pid)
    pg.wait_for_function("() => !window.viewer.fading && !window.viewer.fadePending", timeout=30000); pg.wait_for_timeout(300)
    return pg.evaluate("""() => { const v = window.viewer; v.renderOnce(); const c = v.camera.position, t = v.controls.target, L = {};
      for (const e of document.querySelectorAll('.hot')) { if (e.classList.contains('hidden')) continue; const r = e.getBoundingClientRect(); L[e.dataset.id] = [r.x + r.width / 2, r.y + r.height / 2]; }
      return { cam: [c.x, c.y, c.z], target: [t.x, t.y, t.z], labels: L }; }""")

POSES = ["overview", "harrington", "mercer", "angel_wing_scan", "upright_19412", "garcia"]
def sobel_corr(pa, pb):
    import numpy as np
    from PIL import Image
    def edge(p):
        g = np.asarray(Image.open(p).convert("L").resize((320, 180), Image.LANCZOS), dtype=np.float64)
        gx = g[1:-1, 2:] - g[1:-1, :-2] + 2 * (g[2:, 2:] - g[2:, :-2]) + (g[:-2, 2:] - g[:-2, :-2]); gy = g[2:, 1:-1] - g[:-2, 1:-1] + 2 * (g[2:, 2:] - g[:-2, 2:]) + (g[2:, :-2] - g[:-2, :-2])
        return np.hypot(gx, gy).ravel()
    a, b2 = edge(pa), edge(pb); return float(np.corrcoef(a, b2)[0, 1])

def settle_tiles(pg, cap=150):
    t0 = time.time()
    while time.time() - t0 < cap:
        if pg.evaluate("window.__tiles ? window.__tiles.settled >= 8 : true"): break
        time.sleep(0.5)
    pg.wait_for_timeout(2500)   # imposters, probes (rendered next frame)

def shoot(pg, path):
    pg.evaluate("window.viewer.renderOnce()"); pg.screenshot(path=path)

def case_parity(b):
    main_port = serve(os.environ.get("MAIN_VIEWER", ""))
    builds = [("main", f"http://127.0.0.1:{main_port}/index.html", "debug&manual&nograss"), ("off", URL, "debug&manual&nograss&tiles=off"), ("tiles", URL, "debug&manual&nograss")]
    result = {"poses": POSES, "viewports": {}}
    for vp, kw in (("desktop", dict()), ("phone", dict(phone=True))):
        data = {}
        for bname, base, q in builds:
            c = new_ctx(b, **kw); pg = c.new_page(); log = []; watch(pg, log)
            pg.goto(base + "?" + q); pg.wait_for_function("window.__ready === true", timeout=180000)
            if bname == "tiles": settle_tiles(pg)
            for pid in POSES:
                d = goto_pose(pg, pid); shoot(pg, os.path.join(ARGS.outdir, f"par_{vp}_{bname}_{pid}.png")); data[(bname, pid)] = d
            c.close(); print(vp, bname, "done", flush=True)
        rows = []
        for pid in POSES:
            m = data[("main", pid)]
            row = {"pose": pid}
            for bname in ("off", "tiles"):
                d = data[(bname, pid)]
                row[bname + "_cam_dev"] = max(abs(x - y) for x, y in zip(d["cam"] + d["target"], m["cam"] + m["target"]))
                shared = [k for k in m["labels"] if k in d["labels"]]
                row[bname + "_label_dev_px"] = max([abs(m["labels"][k][0] - d["labels"][k][0]) + 0 for k in shared] + [abs(m["labels"][k][1] - d["labels"][k][1]) for k in shared] + [0])
                row[bname + "_labels_same_set"] = sorted(m["labels"]) == sorted(d["labels"])
            row["edge_corr_tiles_vs_main"] = sobel_corr(os.path.join(ARGS.outdir, f"par_{vp}_main_{pid}.png"), os.path.join(ARGS.outdir, f"par_{vp}_tiles_{pid}.png"))
            row["edge_corr_off_vs_main"] = sobel_corr(os.path.join(ARGS.outdir, f"par_{vp}_main_{pid}.png"), os.path.join(ARGS.outdir, f"par_{vp}_off_{pid}.png"))
            rows.append(row)
        result["viewports"][vp] = rows
    out("parity", result)

def case_rosary(b):
    main_port = serve(os.environ.get("MAIN_VIEWER", "")); res = {}
    for key, q in (("rosary", "scene=rosary"), ("estate", ""), ("bad", "scene=zzz")):
        c = new_ctx(b); pg = c.new_page(); log = []; watch(pg, log); r, n0 = load(pg, "debug&manual" + ("&" + q if q else "")); pg.wait_for_timeout(2500)
        sm = summarize(n0); res[key] = {**r, "tileRequests": sm["tileFiles"], "tilesJs": len([x for x in REQ[n0:] if x["path"].startswith("/tiles.js")]), "look": pg.evaluate("window.viewer.look()"), "bad": BAD(log)}; c.close()
    corr = []
    for pid in ("overview", "g600_luminous"):
        shots = []
        for tag, base in (("main", f"http://127.0.0.1:{main_port}/index.html"), ("pr", URL)):
            c = new_ctx(b); pg = c.new_page(); pg.goto(base + "?scene=rosary&debug&manual"); pg.wait_for_function("window.__ready === true", timeout=180000); pg.wait_for_timeout(1500)
            goto_pose(pg, pid); p = os.path.join(ARGS.outdir, f"ros_{tag}_{pid}.png"); shoot(pg, p); shots.append(p); c.close()
        corr.append({"pose": pid, "edge_corr": sobel_corr(*shots), "pixel_corr": pix_corr(*shots)})
    res["rosary_vs_main"] = corr; out("rosary", res)

def pix_corr(pa, pb):
    import numpy as np
    from PIL import Image
    a, b2 = (np.asarray(Image.open(p).convert("L").resize((320, 180), Image.LANCZOS), dtype=np.float64).ravel() for p in (pa, pb)); return float(np.corrcoef(a, b2)[0, 1])

def case_links(b):
    ids = json.load(open(os.path.join(ROOT, "data", "showroom.json")))["displays"]; rows = []
    c = new_ctx(b); 
    for d in ids:
        pg = c.new_page(); log = []; watch(pg, log); r, n0 = load(pg, f"debug&manual&tiles=lo&d={d['id']}"); pg.wait_for_timeout(1500)
        act = pg.evaluate("window.viewer.active"); pg.evaluate("window.viewer.setFadeMs(0); window.viewer.goOverview()"); pg.wait_for_timeout(300)
        rows.append({"id": d["id"], "ready": r["readyMs"] is not None, "active": act, "bad": BAD(log), "mode": pg.evaluate("window.viewer.mode")}); pg.close(); print(d["id"], act, flush=True)
    out("links", {"rows": rows, "ok": all(x["ready"] and x["active"] == x["id"] and not x["bad"] and x["mode"] == "overview" for x in rows)})

def case_failure(b):
    # the tile started first is the one nearest the overview camera (E2); E0 / W2 / an imposter / index.json are blocked in turn
    scen = [("index.json blocked", "**/assets/tiles/index.json", "abort"), ("E0/tile.glb blocked", "**/assets/tiles/E0/tile.glb", "abort"),
            ("W2/tile.json 404", "**/assets/tiles/W2/tile.json", "404"), ("imposter fir_a_LOD1 blocked", "**/assets/tiles/imp_LIB_fir_a_LOD1.webp", "abort"),
            ("E2/tile.glb blocked (first tile)", "**/assets/tiles/E2/tile.glb", "abort")]
    rows = []
    for name, pat, how in scen:
        c = new_ctx(b); pg = c.new_page(); log = []; watch(pg, log)
        pg.route(pat, (lambda r: r.abort()) if how == "abort" else (lambda r: r.fulfill(status=404, body="no")))
        r, n0 = load(pg, "debug&manual"); settle(pg, n0, cap=90)
        nav = pg.evaluate("""() => { const v = window.viewer; v.setFadeMs(0); v.goTo('kurz'); return v.active; }"""); pg.wait_for_timeout(600)
        mine = [l for l in log if l["text"].startswith("tiles:")]; res_err = [l for l in log if l["type"] == "error" and "Failed to load resource" in l["text"] and "404" not in l["text"] or ("404" in l["text"] and name.startswith("W2"))]
        other = [l for l in log if l["type"] in ("error", "pageerror") and not l["text"].startswith("tiles:") and "Failed to load resource" not in l["text"]]
        trees = [x["path"] for x in REQ[n0:] if "/assets/trees/LIB_fir_a_LOD1" in x["path"]]
        rows.append({"case": name, "ready": r["readyMs"] is not None, "navActive": nav, "tilesErrors": [l["text"] for l in mine], "oneLine": len(mine) == 1, "uncaught": other, "settled": pg.evaluate("window.__tiles ? [window.__tiles.settled, window.__tiles.failed] : null"), "legacyTreePng": len(trees)})
        c.close(); print(name, "ready" if r["readyMs"] else "NOT READY", len(mine), flush=True)
    out("failure", {"rows": rows, "ok": all(x["ready"] and x["navActive"] == "kurz" and x["oneLine"] and not x["uncaught"] for x in rows)})

def case_order(b):
    rows = []
    for name, q, act in (("?d=anderson (tile W3) first", "d=anderson", None), ("goTo davis (W3) after start", "", "goTo:davis"), ("dropTo node near W3 after start", "", "goTo:anderson")):
        c = new_ctx(b); pg = c.new_page(); r, n0 = load(pg, "debug&manual&tiles=lo" + ("&" + q if q else ""))
        before = None
        if act: before = pg.evaluate("window.__tiles.order.length"); pg.evaluate("(id) => { window.viewer.setFadeMs(0); window.viewer.goTo(id); }", act.split(":")[1])
        settle_tiles(pg, cap=120); order = pg.evaluate("window.__tiles.order")
        rows.append({"case": name, "order": order, "firstIsW3": order[0] == "W3" if not act else None, "w3Index": order.index("W3"), "startedBefore": before, "nextAfterCall": (order.index("W3") <= before + 1) if act else None}); c.close(); print(name, order, flush=True)
    out("order", {"rows": rows})

def frames(pg, n):
    return pg.evaluate("""(n) => new Promise((res) => { const d = []; let last = performance.now(); const f = (t) => { d.push(t - last); last = t; if (d.length < n) requestAnimationFrame(f); else res(d); }; requestAnimationFrame(f); })""", n)

def case_memory(b):
    rows = []; N = int(os.environ.get("FR_N", "300"))
    MQ = os.environ.get("MEM_Q", "")
    for name, kw, q in (("phone", dict(phone=True), "debug" + MQ), ("desktop", dict(), "debug" + MQ)):
        c = new_ctx(b, **kw); pg = c.new_page(); cdp = c.new_cdp_session(pg); cdp.send("Performance.enable")
        r, n0 = load(pg, q); settle(pg, n0, cap=150); pg.wait_for_timeout(1500)
        m = pg.evaluate("window.viewer.memory()"); heap = [x["value"] for x in cdp.send("Performance.getMetrics")["metrics"] if x["name"] == "JSHeapUsedSize"][0]
        rows.append({"viewport": name, **m, "jsHeapMB": heap / 1048576, "capDecodedMB": 400 if name == "phone" else 900, "capHeapMB": 150 if name == "phone" else None}); c.close(); print(rows[-1], flush=True)
    out("memory", {"rows": rows})

def case_frames(b):
    N = int(os.environ.get("FR_N", "300")); rows = []
    for pose in ("overview", "upright_19412"):
        med = {}
        for tag, q in (("tiles", "debug"), ("off", "debug&tiles=off")):
            c = new_ctx(b, phone=True); pg = c.new_page(); cdp = c.new_cdp_session(pg); r, n0 = load(pg, q)
            if tag == "tiles": settle(pg, n0, cap=150)
            cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
            pg.evaluate("(id) => { window.viewer.setFadeMs(0); id === 'overview' ? window.viewer.goOverview() : window.viewer.goTo(id); }", pose); pg.wait_for_timeout(1500)
            d = frames(pg, N); med[tag] = statistics.median(d); c.close()
        rows.append({"pose": pose, "median_tiles_ms": med["tiles"], "median_off_ms": med["off"], "ratio": med["tiles"] / med["off"], "ok": med["tiles"] <= 1.5 * med["off"]}); print(rows[-1], flush=True)
    out("frames_" + ARGS.gl, {"gl": ARGS.gl, "frames": N, "cpuThrottle": 4, "rows": rows})

def case_net(b):
    rows = []
    for name, kw in (("desktop", dict()), ("phone", dict(phone=True))):
        c = new_ctx(b, **kw); pg = c.new_page(); log = []; watch(pg, log); cdp = c.new_cdp_session(pg)
        cdp.send("Network.enable"); cdp.send("Network.emulateNetworkConditions", {"offline": False, "downloadThroughput": 9_000_000 / 8, "uploadThroughput": 9_000_000 / 8, "latency": 170})
        t0 = time.time(); pg.goto(URL + "?debug", wait_until="commit"); texts = []; ready_t = None
        while time.time() - t0 < 120:
            try:
                st = pg.evaluate("({ t: document.getElementById('loadtxt') && document.getElementById('loadtxt').textContent, ready: window.__ready === true })")
            except Exception: time.sleep(0.2); continue
            if not texts or texts[-1][1] != st["t"]: texts.append((time.time() - t0, st["t"]))
            if st["ready"]: ready_t = time.time() - t0; break
            time.sleep(0.2)
        gaps = [texts[i + 1][0] - texts[i][0] for i in range(len(texts) - 1)] + ([ready_t - texts[-1][0]] if ready_t and texts else [])
        stds, statuses = [], []
        for k in range(20):
            t1 = time.time()
            stds.append(pg.evaluate("""() => { const c = document.querySelector('#app canvas'); const o = document.createElement('canvas'); o.width = 64; o.height = 36; const x = o.getContext('2d'); x.drawImage(c, 0, 0, 64, 36);
              const d = x.getImageData(0, 0, 64, 36).data, L = []; for (let i = 0; i < d.length; i += 4) L.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]); const m = L.reduce((a, b2) => a + b2, 0) / L.length; return Math.sqrt(L.reduce((a, b2) => a + (b2 - m) ** 2, 0) / L.length); }"""))
            statuses.append(pg.evaluate("(document.getElementById('tilestatus') || {}).textContent || ''")); time.sleep(max(0, 1 - (time.time() - t1)))
        end = None; t2 = time.time(); seen88 = None; gone = None
        while time.time() - t2 < 120:
            s = pg.evaluate("({ t: (document.getElementById('tilestatus') || {}).textContent || '', on: !!document.getElementById('tilestatus') && document.getElementById('tilestatus').classList.contains('on') })")
            if seen88 is None and "8 / 8" in s["t"]: seen88 = time.time() - t0
            if seen88 is not None and not s["on"]: gone = time.time() - t0; break
            time.sleep(0.25)
        rows.append({"viewport": name, "loadScreenSec": ready_t, "progressTextChanges": len(texts), "maxGapSec": max(gaps) if gaps else None, "minCanvasStd": min(stds), "stds": [round(x, 1) for x in stds], "statusSamples": sorted(set(statuses)),
                     "status88AtSec": seen88, "statusGoneAtSec": gone, "goneAfter88Sec": (gone - seen88) if gone and seen88 else None, "bad": BAD(log)}); c.close(); print(rows[-1], flush=True)
    out("net", {"rows": rows})

def case_warm(b):
    c = new_ctx(b); pg = c.new_page(); r, n0 = load(pg, "debug&manual"); s = settle(pg, n0, cap=150)
    n1 = len(REQ); pg.reload(wait_until="commit"); t0 = time.time()
    while time.time() - t0 < 120 and not pg.evaluate("window.__ready === true"): time.sleep(0.1)
    settle_tiles(pg); pg.wait_for_timeout(3000); rs = REQ[n1:]
    out("warm", {"firstLoadBytes": s["totalBytes"], "secondLoadBodyBytes": sum(x["bytes"] for x in rs), "tileFilesBodyBytes": [x["path"] for x in rs if x["bytes"] > 100_000 and TILES.search(x["path"])], "requestsWithBody": len(rs)})

def case_geom(b):   # AC 6 raycasts, AC 8 seam shots, AC 7 conservatory
    c = new_ctx(b); pg = c.new_page(); log = []; watch(pg, log); pg.goto(URL + "?debug&manual&nograss" + os.environ.get("GEOM_Q", "")); pg.wait_for_function("window.__ready === true", timeout=180000); settle_tiles(pg)
    rows = pg.evaluate("""async () => { const THREE = await import('./vendor/three/three.module.js'); const v = window.viewer, out = [];
      for (const d of v.DATA.displays) { const n = v.DATA.nodes[d.viewNode], c = new THREE.Vector3(n[0], (n[2] ?? v.DATA.eyeHeight), -n[1]), l = d.lookAt, t = new THREE.Vector3(l[0], l[2] ?? 0, -l[1]);
        const rc = new THREE.Raycaster(c, t.clone().sub(c).normalize(), 0, c.distanceTo(t) + 0.5); const hits = rc.intersectObjects(v.scene.children, true).filter((h) => h.object.isMesh && h.object.visible);
        out.push({ id: d.id, hit: hits.length > 0, first: hits[0] && hits[0].object.name || hits[0] && hits[0].object.parent && hits[0].object.parent.name || null, dist: hits[0] && +hits[0].distance.toFixed(2), want: +c.distanceTo(t).toFixed(2) }); }
      return out; }""")
    seams = [("seam_x0_y22", 0, -22), ("seam_x8_y30", 8, -30), ("seam_x-8_y14", -8, -14.45), ("seam_x8_y3", 8, 3)]
    for nm, x, yb in seams:
        pg.evaluate("""([x, z]) => { const v = window.viewer; v.goOverview(); v.camera.position.set(x + 9, 7, z + 11); v.controls.target.set(x, 0, z); v.controls.update(); v.renderOnce(); }""", [x, -yb])
        pg.wait_for_timeout(400); shoot(pg, os.path.join(ARGS.outdir, nm + ".png"))
    out("geom", {"displays": len(rows), "allHit": all(r["hit"] for r in rows), "rows": rows, "console": BAD(log)})

with sync_playwright() as p:
    b = launch(p); print("browser", b.version, "| gl", ARGS.gl, flush=True)
    globals()["case_" + ARGS.case](b)
    b.close()

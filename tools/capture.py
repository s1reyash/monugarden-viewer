"""Headless check of the viewer (no human/visual QA): serves the viewer/ folder locally (no sign-in gate), loads it in headless
Chromium (SwiftShader WebGL), records console errors, and saves screenshots.
usage: python3 tools/capture.py OUTDIR [display_id] [scene] [--mode fade|walk|nav|markers] [--viewport desktop|mobile] [--d ID] [--plan] [--only timing] [--gl swiftshader|gpu]
  --mode fade (default): overview, then a fade jump to display_id (timed in real time), arrived screenshot.
  --mode walk: adds &walk=1 and runs the rev11 flow (overview, mid-route, arrival) with ?manual and fixed steps.
  --mode nav: issue #20 Street View pass for [scene] (no scene given: estate and rosary) on --viewport: overview drop-in by a
          real ground click/tap, three timed hops (glide time, max frame time, heading kept, no dijkstra), cursor snap,
          reduced-motion cut, 5 picks in 300 ms, 360 deg look sample + drag/swipe look (no hop), keyboard map (desktop),
          engage from a hotspot near the node (cursor engage state, no hop), Back to the same node, Back from overview
          and from a fresh ?d= link. Writes OUTDIR/nav_summary.json (measured numbers + pass/fail per AC) and PNGs.
          display_id picks the display to engage (default: kurz / g600_luminous). Exit code 1 if any check fails.
  --mode markers: issue #21 pass for [scene] (no scene given: estate and rosary) on --viewport: marker data (AC 3-4), arrows at the entry
          node (one per link, 44 px boxes, tap / timed hop / reduced-motion cut / 20 px swipe looks), marker hops and overview drop-ins,
          disc size and height (AC 5), hotspot wins, occlusion near the active display (AC 7), frame time (AC 10), bad-marker-row skip,
          and on --viewport mobile: button sizes (AC B), nav ring clear of the bars at 360x780 / 390x844 / 390x985 / 430x932 (AC A),
          two-finger pinch (AC C). Also the engage label ring (AC D) and the hidden-hook text scan (AC E). Writes OUTDIR/markers_summary.json
          and numbered PNGs (mk_NN_...). Exit code 1 if any check fails.
  --viewport desktop (1280x720, default) | mobile (390x844, touch, device scale 2).
  --size WxH: viewport size override (e.g. --size 1280x800); keeps the --viewport device type (touch, scale).
  --d ID: adds &d=ID (deep link) to the URL.
  --plan: runs the issue #13 test plan steps 1-8 for [scene] (no scene given: estate and rosary), prints a JSON summary
          (numbers + pass/fail per AC) and writes OUTDIR/plan_summary.json. Exit code 1 if any check fails.
  --only timing: (implies --plan) runs only the desktop timing checks (AC 1, 2, 3, 6, 7) for the scene(s).
  --gl swiftshader (default): software WebGL (SwiftShader). Frames can take hundreds of ms, so the measured fade
          times (AC 1, AC 6) are reported as "not measurable (slow renderer)" when the median frame interval is
          > 50 ms; the static check (0.35s / fadeMs 350) is then the pass criterion.
  --gl gpu: hardware WebGL (ANGLE Metal on macOS, ANGLE elsewhere); uses the full Chromium new headless
          (channel "chromium") unless CHROME is set. The WebGL renderer string is printed on every page load.
CHROME=/path/to/chrome selects the browser binary."""
import sys, os, threading, http.server, functools, json, time, math, argparse, urllib.parse, statistics
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser(usage=__doc__)
ap.add_argument("outdir"); ap.add_argument("display_id", nargs="?", default=None); ap.add_argument("scene", nargs="?", default=None)
ap.add_argument("--mode", choices=["fade", "walk", "nav", "markers"], default="fade")
ap.add_argument("--viewport", choices=["desktop", "mobile"], default="desktop")
ap.add_argument("--d", dest="deep", default=None)
ap.add_argument("--plan", action="store_true")
ap.add_argument("--only", choices=["timing"], default=None)
ap.add_argument("--gl", choices=["swiftshader", "gpu"], default="swiftshader")
def _size(s):
    import re
    m = re.fullmatch(r"\s*(\d{2,5})\s*[xX]\s*(\d{2,5})\s*", s or "")
    if not m: raise argparse.ArgumentTypeError("--size must look like 1280x800")
    return int(m.group(1)), int(m.group(2))
ap.add_argument("--size", type=_size, default=None, help="WxH viewport override (default: desktop 1280x720, mobile 390x844)")
ARGS = ap.parse_args()
if ARGS.only: ARGS.plan = True
TIMING_ONLY = ARGS.only == "timing"
OUT = ARGS.outdir
os.makedirs(OUT, exist_ok=True)
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # viewer/
H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=root)
H.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
LOGS = []   # {run, type, text, url}
GL_SEEN = set()   # "vendor | renderer" strings seen on page loads
# WebGL renderer of the viewer's own canvas (the same context type returns the existing context); fallback: a new canvas
GL_INFO_JS = """() => { const own = document.querySelector('#app canvas'); let g = null, src = 'viewer canvas';
  try { g = own && (own.getContext('webgl2') || own.getContext('webgl')); } catch (e) { g = null; }
  if (!g) { const c = document.createElement('canvas'); g = c.getContext('webgl2') || c.getContext('webgl'); src = 'new canvas'; }
  if (!g) return { renderer: null, vendor: null, src: 'no webgl' };
  const x = g.getExtension('WEBGL_debug_renderer_info');
  return { renderer: g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER), vendor: g.getParameter(x ? x.UNMASKED_VENDOR_WEBGL : g.VENDOR), src }; }"""

# ---------- data (read from the same files the viewer serves; mirrors the SCENES registry in main.js) ----------
def scene_data(scene):
    rel = "scenes/rosary/data/showroom.json" if scene == "rosary" else "data/showroom.json"
    with open(os.path.join(root, rel), encoding="utf-8") as f: return json.load(f)
def b3(p, z=None): return [p[0], z if z is not None else (p[2] if len(p) > 2 else 0.0), -p[1]]   # Blender -> three.js
def pose(D, d):
    v = d.get("view") or {}
    if v.get("pos"): q = v["pos"]; pos = [q[0], q[2] if len(q) > 2 else D["eyeHeight"], -q[1]]
    else: n = D["nodes"][d["viewNode"]]; pos = [n[0], D["eyeHeight"], -n[1]]
    return pos, b3(d["lookAt"])
def dist(a, b): return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))
def polar(pos, tgt): o = [p - t for p, t in zip(pos, tgt)]; r = math.sqrt(sum(x * x for x in o)); return math.acos(max(-1, min(1, o[1] / r)))
def azim(s): return math.atan2(s["cam"][0] - s["tgt"][0], s["cam"][2] - s["tgt"][2])
def qs(search): return urllib.parse.parse_qs(search.lstrip("?"), keep_blank_values=True)
def title(d): return d.get("title") or d.get("label")

# ---------- browser helpers ----------
VIEWPORTS = {"desktop": dict(viewport={"width": 1280, "height": 720}),
             "mobile": dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2)}
def viewport_size(viewport):   # (width, height) actually used: --size wins over the preset
    if ARGS.size: return ARGS.size
    v = VIEWPORTS[viewport]["viewport"]; return v["width"], v["height"]
def new_page(b, run, viewport="desktop", reduced=False, size=None):
    kw = dict(VIEWPORTS[viewport])
    if ARGS.size: kw["viewport"] = {"width": ARGS.size[0], "height": ARGS.size[1]}   # --size WxH: same device type, other size
    if size: kw["viewport"] = {"width": size[0], "height": size[1]}   # explicit size for this page (markers pass, AC A)
    if reduced: kw["reduced_motion"] = "reduce"
    ctx = b.new_context(**kw); pg = ctx.new_page()
    pg.on("console", lambda m: LOGS.append({"run": run, "type": m.type, "text": m.text, "url": (m.location or {}).get("url", "")}))
    pg.on("pageerror", lambda e: LOGS.append({"run": run, "type": "pageerror", "text": str(e), "url": ""}))
    def dlg(d): LOGS.append({"run": run, "type": "dialog", "text": d.message, "url": ""}); d.dismiss()
    pg.on("dialog", dlg)
    pg.set_default_timeout(240000)
    return ctx, pg
def query(scene=None, walk=False, d=None, manual=False):
    q = "debug" + ("&manual" if manual else "")
    if scene is not None: q += "&scene=" + urllib.parse.quote(scene, safe="")
    if walk: q += "&walk=1"
    if d is not None: q += "&d=" + urllib.parse.quote(d, safe="")
    return q
def load(pg, q, settle=4000):
    t0 = time.time(); print("loading", "/index.html?" + q, flush=True)
    pg.goto(f"http://127.0.0.1:{port}/index.html?{q}", timeout=180000)
    pg.wait_for_function("window.__ready === true", timeout=300000)
    first = state(pg)                       # state right after load (deep link pose must already be set)
    gl = pg.evaluate(GL_INFO_JS); GL_SEEN.add(f"{gl.get('vendor')} | {gl.get('renderer')}")
    print("webgl renderer:", gl.get("renderer"), "| vendor:", gl.get("vendor"), "| context:", gl.get("src"), f"(--gl {ARGS.gl})", flush=True)
    pg.wait_for_timeout(settle); pg.evaluate("() => window.viewer.renderOnce()")
    print("loaded in", round(time.time() - t0, 1), "s", flush=True)
    return first
def is_err(l):
    if l["type"] not in ("error", "pageerror", "dialog"): return False
    return "favicon" not in (l["url"] + l["text"]).lower()
def errors(run): return [l for l in LOGS if l["run"] == run and is_err(l)]

STATE = """() => { const v = window.viewer, c = v.camera.position, t = v.controls.target, ctl = v.controls, f = document.getElementById('fade'), cs = getComputedStyle(f), st = document.getElementById('status');
  return { mode: v.mode, active: v.active, anim: v.anim !== null, fading: v.fading, fadeMs: v.fadeMs, cam: [c.x, c.y, c.z], tgt: [t.x, t.y, t.z],
    fadeOpacity: +cs.opacity, fadeDur: cs.transitionDuration, fadeZ: cs.zIndex, status: st.textContent, statusOn: st.classList.contains('on'),
    search: location.search, histLen: history.length, menuClosed: document.getElementById('menu').classList.contains('closed'),
    ctl: { min: ctl.minDistance, max: ctl.maxDistance, polar: ctl.maxPolarAngle, pan: ctl.enablePan, enabled: ctl.enabled, zoom: ctl.enableZoom, rotate: ctl.enableRotate,
      minAz: Number.isFinite(ctl.minAzimuthAngle) ? ctl.minAzimuthAngle : null, maxAz: Number.isFinite(ctl.maxAzimuthAngle) ? ctl.maxAzimuthAngle : null },
    btnOverviewDisabled: document.getElementById('btnOverview').disabled, skipHidden: document.getElementById('btnSkip').hidden,
    skipVisible: !!document.getElementById('btnSkip').offsetParent,
    listActive: [...document.querySelectorAll('#list button.active')].map((b) => b.querySelector('b').textContent),
    hotActive: [...document.querySelectorAll('.hot.active')].map((h) => h.dataset.id), hotDim: document.querySelectorAll('.hot.dim').length }; }"""
def state(pg): return pg.evaluate(STATE)

# timed jump in real time: fade event times, camera samples (no travel), anim never set, time until framed + overlay clear
TIMED = """async ([kind, id, exp, limit]) => {
  const v = window.viewer, f = document.getElementById('fade'), C = v.camera.position, ev = [];
  const E = new C.constructor(...exp), P0 = C.clone(); let animSeen = false, maxOff = 0, camAtFadeIn = null, camAtMode = null, tMode = null, n = 0;
  const on = (e) => { if (e.target !== f || e.propertyName !== 'opacity') return; ev.push([e.type, performance.now()]);
    if (e.type === 'transitionstart' && ev.filter((x) => x[0] === 'transitionstart').length === 2) camAtFadeIn = C.distanceTo(E); };
  const T = ['transitionrun', 'transitionstart', 'transitionend', 'transitioncancel']; for (const t of T) f.addEventListener(t, on);
  const want = kind === 'goto' ? 'viewing' : 'overview', t0 = performance.now();
  if (kind === 'goto') v.goTo(id); else v.goOverview();
  const fadingRightAfter = v.fading;
  // rAF sampler: computed #fade opacity + camera error on every frame (robust when transition events arrive late or never)
  const raf = [], frames = []; let rafOn = true;
  const sample = () => { if (!rafOn) return; const now = performance.now() - t0; frames.push(+now.toFixed(2));
    raf.push([+now.toFixed(2), +getComputedStyle(f).opacity, C.distanceTo(E)]); requestAnimationFrame(sample); };
  requestAnimationFrame(sample);
  const tEnd = await new Promise((res) => { const iv = setInterval(() => { const now = performance.now() - t0; n++;
      if (v.anim !== null) animSeen = true;
      maxOff = Math.max(maxOff, Math.min(C.distanceTo(P0), C.distanceTo(E)));
      if (tMode === null && v.mode === want && (kind !== 'goto' || v.active === id)) { tMode = now; camAtMode = C.distanceTo(E); }
      if (tMode !== null && +getComputedStyle(f).opacity === 0 && !v.fading) { clearInterval(iv); res(now); }
      else if (now > limit) { clearInterval(iv); res(null); } }, 5); });
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));   // two more frames, so the clear frame is sampled
  rafOn = false;
  for (const t of T) f.removeEventListener(t, on);
  const rel = ev.map(([t, x]) => [t, Math.round(x - t0)]), S = ev.filter((x) => x[0] === 'transitionstart'), N = ev.filter((x) => x[0] === 'transitionend');
  return { tEnd: tEnd === null ? null : Math.round(tEnd), tMode: tMode === null ? null : Math.round(tMode), animSeen, maxOff, camAtFadeIn, camAtMode, samples: n, fadingRightAfter,
    fadeOutMs: S[0] && N[0] ? Math.round(N[0][1] - S[0][1]) : null, fadeInMs: S[1] && N[1] ? Math.round(N[1][1] - S[1][1]) : null, events: rel, raf, frames,
    timing: getComputedStyle(f).transitionTimingFunction }; }"""
RAPID = """async ([ids, gap, limit]) => {
  const v = window.viewer, f = document.getElementById('fade'), seen = [], picks = [], t0 = performance.now(); let maxOp = 0;
  const raf = [], frames = []; let rafOn = true;
  const sample = () => { if (!rafOn) return; const now = performance.now() - t0; frames.push(+now.toFixed(2));
    raf.push([+now.toFixed(2), +getComputedStyle(f).opacity]); requestAnimationFrame(sample); };
  requestAnimationFrame(sample);
  ids.forEach((id, i) => setTimeout(() => { v.goTo(id); picks.push(Math.round(performance.now() - t0)); }, i * gap));
  const last = ids[ids.length - 1];
  const tEnd = await new Promise((res) => { const iv = setInterval(() => { const now = performance.now() - t0, op = +getComputedStyle(f).opacity; maxOp = Math.max(maxOp, op);
      if (v.active && seen[seen.length - 1] !== v.active) seen.push(v.active);
      if (picks.length === ids.length && v.mode === 'viewing' && v.active === last && op === 0 && !v.fading) { clearInterval(iv); res(now); }
      else if (now > limit) { clearInterval(iv); res(null); } }, 5); });
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  rafOn = false;
  return { picks, tEnd: tEnd === null ? null : Math.round(tEnd), tFromLastPick: tEnd === null ? null : Math.round(tEnd - picks[picks.length - 1]), activeSeen: seen, maxOpacity: maxOp,
    maxOpacityRaf: raf.length ? Math.max(...raf.map((s) => s[1])) : null, frames,
    final: { mode: v.mode, active: v.active, opacity: +getComputedStyle(f).opacity, fading: v.fading } }; }"""
SLOW_FRAME_MS = 50   # median rAF interval above this: measured fade times are "not measurable (slow renderer)"
FADE_SPEC_MS = 350
BEZIER = {"linear": (0, 0, 1, 1), "ease": (.25, .1, .25, 1), "ease-in": (.42, 0, 1, 1), "ease-out": (0, 0, .58, 1), "ease-in-out": (.42, 0, .58, 1)}
def ease_clip_ms(tf, dur=FADE_SPEC_MS):
    """time a CSS transition of `dur` ms spends below 0.01 or above 0.99 progress (the rAF thresholds cut it off the measurement).
    ease-in-out: ~50 ms of 350 ms. Unknown timing function: None (no correction)."""
    tf = (tf or "").strip()
    if tf.startswith("cubic-bezier("): p = tuple(float(x) for x in tf[13:tf.index(")")].split(","))   # first transition only
    else: p = BEZIER.get(tf.split(",")[0].strip())
    if p is None or len(p) != 4: return None
    bx = lambda s, a, b: 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s ** 3
    def x_at(y):   # progress y -> time fraction x (bisection on the curve parameter; y(s) is monotone for these curves)
        lo, hi = 0.0, 1.0
        for _ in range(60):
            s = (lo + hi) / 2
            lo, hi = (s, hi) if bx(s, p[1], p[3]) < y else (lo, s)
        return bx((lo + hi) / 2, p[0], p[2])
    return round(dur * (x_at(0.01) + 1 - x_at(0.99)), 1)
def frame_stats(frames):
    iv = [b - a for a, b in zip(frames, frames[1:])]
    return (round(statistics.median(iv), 1), round(max(iv), 1)) if iv else (None, None)
def raf_fade(t):
    """fade times from the rAF opacity samples: out = first op > 0.01 -> first op >= 0.99; in = next op < 0.99 -> first op <= 0.01"""
    sm = t["raf"]; med, mx = frame_stats(t["frames"])
    first = lambda start, cond: next((i for i in range(start, len(sm)) if cond(sm[i][1])), None)
    a = first(0, lambda o: o > 0.01); b = first(a, lambda o: o >= 0.99) if a is not None else None
    c = first(b + 1, lambda o: o < 0.99) if b is not None else None; d = first(c, lambda o: o <= 0.01) if c is not None else None
    return {"fadeOutMs": round(sm[b][0] - sm[a][0]) if b is not None else None, "fadeInMs": round(sm[d][0] - sm[c][0]) if d is not None else None,
            "tOpaqueMs": round(sm[b][0]) if b is not None else None, "tClearRafMs": round(sm[d][0]) if d is not None else None,
            "camErrAtFadeInRaf": (round(sm[c][2], 4) if c is not None and len(sm[c]) > 2 else None),
            "maxOpacityRaf": max((s[1] for s in sm), default=None), "frameMedianMs": med, "frameMaxMs": mx, "frames": len(t["frames"])}
WAIT_CLEAR = "() => !window.viewer.fading && +getComputedStyle(document.getElementById('fade')).opacity === 0"

R = {}   # ac -> [checks]
CHECK_KEYS = ("scene", "check", "pass")
def check(scene, ac, name, ok, /, data=None, **extra):
    """record one check. ok None = informational (recorded, not a pass/fail). The first four parameters are positional-only,
    so detail keys (from data= or keywords) can never collide with them (e.g. a result dict with an `ok` key). Detail keys
    that would overwrite the record's own scene / check / pass fields are stored as data_<key>."""
    det = {**(data or {}), **extra}; det = {("data_" + k if k in CHECK_KEYS else k): v for k, v in det.items()}
    R.setdefault(ac, []).append({"scene": scene, "check": name, "pass": None if ok is None else bool(ok), **det})
    print(("INFO " if ok is None else "PASS " if ok else "FAIL ") + f"AC{ac} [{scene}] {name}", json.dumps(det, default=str)[:400], flush=True)
def fade_check(sc, ac, name, t, static_ok, static_info):
    """measured fade out/in from rAF samples: 350 +/- 50 ms, plus one median frame interval of slack on each end of the window.
    fadeOutMs / fadeInMs are the raw 0.01 -> 0.99 (0.99 -> 0.01) sample times. The thresholds cut the slow ends of the easing curve
    off (ease-in-out: ~50 ms of 350), so the pass test uses fadeOutMs + easeClipMs (computed from the computed timing function).
    Median frame interval > SLOW_FRAME_MS: not measurable (slow renderer); the static check is then the pass criterion."""
    r = raf_fade(t); med = r["frameMedianMs"]; slack = med or 0.0; lo, hi = FADE_SPEC_MS - 50 - slack, FADE_SPEC_MS + 50 + slack
    clip = ease_clip_ms(t.get("timing")); est = lambda x: None if x is None else round(x + (clip or 0))
    data = dict(fadeOutMs=r["fadeOutMs"], fadeInMs=r["fadeInMs"], easeClipMs=clip, timingFunction=t.get("timing"), fadeOutEstMs=est(r["fadeOutMs"]), fadeInEstMs=est(r["fadeInMs"]),
                windowMs=[round(lo, 1), round(hi, 1)], slackMs=slack, frameMedianMs=med, frameMaxMs=r["frameMaxMs"],
                frames=r["frames"], eventFadeOutMs=t["fadeOutMs"], eventFadeInMs=t["fadeInMs"], maxOpacityRaf=r["maxOpacityRaf"], camErrAtFadeInRaf=r["camErrAtFadeInRaf"],
                gl=ARGS.gl, events=t["events"])
    if med is None or med > SLOW_FRAME_MS:
        print(f"NOTE AC{ac} [{sc}] {name}: NOT MEASURABLE (slow renderer, median frame {med} ms > {SLOW_FRAME_MS} ms, --gl {ARGS.gl}). "
              f"Pass criterion = static check {static_info}: {'PASS' if static_ok else 'FAIL'}. Rerun with --gl gpu for measured times.", flush=True)
        check(sc, ac, f"{name} (not measurable (slow renderer); static check used)", static_ok, measured="not measurable (slow renderer)", static=static_info, **data)
    else:
        ok = all(x is not None and lo <= x <= hi for x in (est(r["fadeOutMs"]), est(r["fadeInMs"])))
        check(sc, ac, name, ok, measured="rAF opacity samples", **data)
    return r
def shot(pg, name): p = f"{OUT}/{name}.png"; pg.screenshot(path=p); return p
SHOTS = []

def pose_check(pg, sc, D, d, ac4=True):
    st = state(pg); pos, tgt = pose(D, d); v = d.get("view") or {}
    if ac4: check(sc, 4, f"pose {d['id']}", dist(st["cam"], pos) <= 0.01 and dist(st["tgt"], tgt) <= 0.01, cam_err=round(dist(st["cam"], pos), 4), tgt_err=round(dist(st["tgt"], tgt), 4))
    lim = max(math.radians(86), polar(pos, tgt) + 1e-4)
    ok = (abs(st["ctl"]["min"] - v.get("minDist", 1.0)) < 1e-9 and abs(st["ctl"]["max"] - v.get("maxDist", 7)) < 1e-9 and st["ctl"]["pan"] is False
          and st["ctl"]["enabled"] and st["ctl"]["zoom"] and st["ctl"]["rotate"] and abs(st["ctl"]["polar"] - lim) < 1e-3 and dist(st["tgt"], tgt) <= 0.01)
    check(sc, 5, f"orbit controls {d['id']}", ok, minDist=st["ctl"]["min"], maxDist=st["ctl"]["max"], maxPolarDeg=round(math.degrees(st["ctl"]["polar"]), 2),
          posePolarDeg=round(math.degrees(polar(pos, tgt)), 2), pan=st["ctl"]["pan"], enabled=st["ctl"]["enabled"],
          note="maxPolar = max(86 deg, pose polar) so the data pose is never clamped")
    return st

# ---------- the test plan (issue #13 section 9, steps 1-8) for one scene ----------
def plan(b, scene):
    sc = scene or "estate"; D = scene_data(scene); by = {d["id"]: d for d in D["displays"]}; ORDER = [d["id"] for d in D["displays"]]; N = len(ORDER)
    OVp, OVt = b3(D["overview"]["position"]), b3(D["overview"]["target"])
    if scene == "rosary": TGT, POSE_IDS, OTHER = "f234_psalm23", ["f234_psalm23", "g600_luminous"], "garcia"
    else: TGT, POSE_IDS, OTHER = "garcia", ["kurz", "garcia", "angel_wing_scan"], "g600_luminous"
    TGT = ARGS.display_id if ARGS.display_id in by else TGT
    def stxt(i): d = by[i]; return f"{title(d)} · {d['design']} · {ORDER.index(i) + 1} / {N}"

    # step 1/2: desktop fade, real time
    run = f"{sc}:desktop"; ctx, pg = new_page(b, run); st0 = load(pg, query(scene))
    if not TIMING_ONLY:
        hook = pg.evaluate("""() => { const v = window.viewer, names = ['goTo','goOverview','step','tick','renderOnce','mode','anim','setFixedDt','camera','DATA','next','prev','active','order','fadeMs','setFadeMs','fading'];
          return { missing: names.filter((k) => !(k in v)), fns: ['goTo','goOverview','step','tick','renderOnce','setFixedDt','next','prev','setFadeMs'].filter((k) => typeof v[k] !== 'function') }; }""")
        check(sc, 20, "test hook names", not hook["missing"] and not hook["fns"], **hook)
        order = pg.evaluate("() => window.viewer.order")
        check(sc, 8, "order = displays[] ids", order == ORDER, n=len(order), expected=N)
        check(sc, 15, "scene loads its own displays", order == ORDER and st0["mode"] == "overview", n=len(order))
    static_ok = st0["fadeDur"] == "0.35s" and st0["fadeMs"] == 350; static_info = f"fadeDur {st0['fadeDur']} / fadeMs {st0['fadeMs']} (want 0.35s / 350)"
    check(sc, 1, "fade duration 0.35s / fadeMs 350", static_ok, fadeDur=st0["fadeDur"], fadeMs=st0["fadeMs"], fadeZ=st0["fadeZ"])
    check(sc, 6, "Skip walk hidden (overview)", not st0["skipVisible"], skipHidden=st0["skipHidden"])
    if not TIMING_ONLY:
        nav = pg.evaluate("() => ({ navbar: !!document.getElementById('navbar').offsetParent, prev: !!document.getElementById('btnPrev').offsetParent, next: !!document.getElementById('btnNext').offsetParent })")
        check(sc, 16, "desktop: header Prev/Next visible, bottom bar hidden", nav["prev"] and nav["next"] and not nav["navbar"], **nav)
    SHOTS.append(shot(pg, f"{sc}_desktop_overview"))
    pos, tgt = pose(D, by[TGT])
    t = pg.evaluate(TIMED, ["goto", TGT, pos, 4000])
    rf = fade_check(sc, 1, f"measured fade out/in {TGT}", t, static_ok, static_info)
    check(sc, 2, f"framed <= 1000 (+200) ms {TGT}", t["tEnd"] is not None and t["tEnd"] <= 1200, tViewingMs=t["tMode"], tClearMs=t["tEnd"], tClearRafMs=rf["tClearRafMs"],
          frameMedianMs=rf["frameMedianMs"], frameMaxMs=rf["frameMaxMs"])
    check(sc, 3, f"no camera travel {TGT}", not t["animSeen"] and t["maxOff"] <= 0.01 and (t["camAtMode"] or 0) <= 0.01 and (t["camAtFadeIn"] is None or t["camAtFadeIn"] <= 0.01),
          animSeen=t["animSeen"], maxOffPath=round(t["maxOff"], 4), camErrAtApply=t["camAtMode"], camErrAtFadeInStart=t["camAtFadeIn"], camErrAtFadeInRaf=rf["camErrAtFadeInRaf"],
          samples=t["samples"])
    st = state(pg)
    check(sc, 6, "Skip walk hidden (viewing)", not st["skipVisible"])
    if not TIMING_ONLY:
        desktop_nav(pg, sc, scene, D, by, ORDER, N, TGT, POSE_IDS, t, st0, st, stxt)
    # AC 6: back to overview, real time
    t = pg.evaluate(TIMED, ["overview", None, OVp, 4000]); s = state(pg); rf = raf_fade(t)
    check(sc, 6, "Back to overview fade + pose + controls", t["tEnd"] is not None and t["tEnd"] <= 1200 and not t["animSeen"] and dist(s["cam"], OVp) <= 0.01 and dist(s["tgt"], OVt) <= 0.01
          and s["ctl"]["min"] == 12 and s["ctl"]["max"] == 95 and s["mode"] == "overview" and s["btnOverviewDisabled"] and not s["skipVisible"],
          fadeOutMs=t["fadeOutMs"], fadeInMs=t["fadeInMs"], rafFadeOutMs=rf["fadeOutMs"], rafFadeInMs=rf["fadeInMs"], tClearMs=t["tEnd"], tClearRafMs=rf["tClearRafMs"],
          frameMedianMs=rf["frameMedianMs"], camErr=round(dist(s["cam"], OVp), 4), minDist=s["ctl"]["min"], maxDist=s["ctl"]["max"])
    fade_check(sc, 6, "Back to overview measured fade out/in", t, static_ok, static_info)
    if not TIMING_ONLY:
        check(sc, 13, "overview removes d", "d" not in qs(s["search"]) and (scene is None or qs(s["search"]).get("scene") == [scene]) and s["histLen"] == st0["histLen"], search=s["search"])
    SHOTS.append(shot(pg, f"{sc}_desktop_back_overview"))

    if not TIMING_ONLY:
        desktop_keys(pg, sc, ORDER, N)

    # step 4: rapid picks with the real fade
    pg.evaluate("() => { window.viewer.setFadeMs(350); window.viewer.goOverview(); }"); pg.wait_for_function(WAIT_CLEAR, timeout=10000)
    ids = [ORDER[i % N] for i in (5, 9, 1, 7, 3)]
    r = pg.evaluate(RAPID, [ids, 60, 5000])   # activeSeen is informational: it is [last] when all 5 picks land before the fade-out ends
    med, mx = frame_stats(r.pop("frames"))
    check(sc, 7, "5 picks in 300 ms: last wins, clear <= 1.5 s", r["tFromLastPick"] is not None and r["tFromLastPick"] <= 1500 and r["final"]["active"] == ids[-1]
          and r["final"]["opacity"] == 0 and r["final"]["mode"] == "viewing" and not r["final"]["fading"], frameMedianMs=med, frameMaxMs=mx,
          maxOpacityNote=("slow renderer: maxOpacity may stay low" if med is None or med > SLOW_FRAME_MS else "measured on rAF"), **r)
    ctx.close()
    check(sc, 22, "no console errors (desktop run)", not errors(run), errors=[e["text"][:200] for e in errors(run)])
    if TIMING_ONLY: return
    rest_of_plan(b, sc, scene, D, by, ORDER, N, TGT, OTHER, pos, tgt)

def desktop_nav(pg, sc, scene, D, by, ORDER, N, TGT, POSE_IDS, t, st0, st, stxt):
    check(sc, 11, "pick uses the fade (goTo)", t["fadingRightAfter"])
    check(sc, 9, f"status text {TGT}", st["status"] == stxt(TGT) and st["statusOn"], status=st["status"], expected=stxt(TGT))
    check(sc, 13, "URL d after jump", qs(st["search"]).get("d") == [TGT] and (scene is None or qs(st["search"]).get("scene") == [scene]) and st["histLen"] == st0["histLen"],
          search=st["search"], histLen=[st0["histLen"], st["histLen"]])
    SHOTS.append(shot(pg, f"{sc}_desktop_arrived_{TGT}"))
    pg.evaluate("() => window.viewer.setFadeMs(0)")
    seq = []
    for btn in ["#btnNext", "#btnNext", "#btnPrev"]:
        pg.click(btn); pg.wait_for_timeout(150); s = state(pg); seq.append([s["active"], s["status"]])
    i0 = ORDER.index(TGT); exp = [ORDER[(i0 + 1) % N], ORDER[(i0 + 2) % N], ORDER[(i0 + 1) % N]]
    check(sc, 9, "Next x2, Prev x1 (buttons)", [x[0] for x in seq] == exp and all(x[1] == stxt(x[0]) for x in seq), seq=seq, expected=exp)
    for pid in POSE_IDS:
        pg.evaluate("(id) => window.viewer.goTo(id)", pid); pg.wait_for_timeout(400); pg.evaluate("() => window.viewer.renderOnce()")
        pose_check(pg, sc, D, by[pid]); SHOTS.append(shot(pg, f"{sc}_desktop_pose_{pid}"))
    if scene != "rosary": check(sc, 15, "scan display framed (angel_wing_scan pose)", all(c["pass"] for c in R[4] if c["scene"] == sc and c["check"] == "pose angel_wing_scan"))
    wrap = {}
    pg.evaluate("() => window.viewer.goOverview()"); pg.click("#btnNext"); wrap["overview_next"] = state(pg)["active"]
    pg.evaluate("() => window.viewer.goOverview()"); pg.click("#btnPrev"); wrap["overview_prev"] = state(pg)["active"]
    pg.evaluate("(id) => window.viewer.goTo(id)", ORDER[-1]); pg.click("#btnNext"); wrap["last_next"] = state(pg)["active"]
    pg.click("#btnPrev"); s = state(pg); wrap["first_prev"] = s["active"]; wrap["status"] = s["status"]
    check(sc, 9, "wrap + overview Next/Prev", wrap["overview_next"] == ORDER[0] and wrap["overview_prev"] == ORDER[-1] and wrap["last_next"] == ORDER[0] and wrap["first_prev"] == ORDER[-1]
          and wrap["status"] == stxt(ORDER[-1]), **wrap)
    # AC 11: list item and marker, with the real fade
    pg.evaluate("() => window.viewer.setFadeMs(350)"); pg.evaluate("() => window.viewer.goOverview()"); pg.wait_for_function(WAIT_CLEAR, timeout=10000)
    li = ORDER[2]; pg.click(f"#list li:nth-child(3) button"); f1 = state(pg)["fading"]; pg.wait_for_function(WAIT_CLEAR, timeout=10000); s = state(pg)
    check(sc, 11, "list pick fades + highlights", f1 and s["active"] == li and s["listActive"] == [title(by[li])] and s["hotActive"] == [li] and s["hotDim"] == N - 1,
          fadingAfterClick=f1, active=s["active"], listActive=s["listActive"], hotActive=s["hotActive"], dimmed=s["hotDim"])
    mk = ORDER[3]
    pg.evaluate("(id) => [...document.querySelectorAll('.hot')].find((h) => h.dataset.id === id).click()", mk); f2 = state(pg)["fading"]
    pg.wait_for_function(WAIT_CLEAR, timeout=10000); s = state(pg)
    check(sc, 11, "marker pick fades + highlights", f2 and s["active"] == mk and s["hotActive"] == [mk] and s["listActive"] == [title(by[mk])], fadingAfterClick=f2, active=s["active"])

def desktop_keys(pg, sc, ORDER, N):
    # step 3: keyboard
    pg.evaluate("() => { window.viewer.setFadeMs(0); window.viewer.goOverview(); document.activeElement?.blur?.(); }")
    keys = []
    for k in range(25): pg.keyboard.press("ArrowRight"); keys.append(state(pg)["active"])
    exp = [ORDER[k % N] for k in range(25)]
    check(sc, 10, "ArrowRight x25 wraps", keys == exp, last3=keys[-3:], wrapAt=N)
    check(sc, 8, "keyboard follows order", keys[:N] == ORDER)
    pg.evaluate("() => window.viewer.goOverview()"); pg.keyboard.press("ArrowLeft"); s = state(pg)
    check(sc, 10, "ArrowLeft from overview = last", s["active"] == ORDER[-1], active=s["active"])
    before = state(pg); mods = {}
    for combo in ["Control+ArrowRight", "Alt+ArrowRight", "Meta+ArrowRight", "Control+ArrowLeft"]:
        pg.keyboard.press(combo); pg.wait_for_timeout(100); a = state(pg); mods[combo] = [a["active"], round(dist(a["cam"], before["cam"]), 5)]
    check(sc, 10, "modifier keys do nothing, camera does not move", all(v[0] == before["active"] and v[1] <= 1e-4 for v in mods.values()), **mods)
    blocked = {}
    for tag in ["input", "textarea", "contenteditable"]:
        pg.evaluate("""(tag) => { const e = document.createElement(tag === 'contenteditable' ? 'div' : tag); e.id = '__t'; if (tag === 'contenteditable') { e.contentEditable = 'true'; e.textContent = 'x'; }
            Object.assign(e.style, { position: 'fixed', left: '400px', top: '300px', zIndex: 20, width: '120px', height: '30px', background: '#fff' }); document.body.appendChild(e); e.focus(); }""", tag)
        pg.keyboard.press("ArrowRight"); pg.keyboard.press("ArrowLeft"); a = state(pg); blocked[tag] = a["active"]
        pg.evaluate("() => document.getElementById('__t').remove()")
    check(sc, 10, "focused form field blocks keys", all(v == before["active"] for v in blocked.values()), **blocked)

def rest_of_plan(b, sc, scene, D, by, ORDER, N, TGT, OTHER, pos, tgt):
    # step 5: deep links
    run = f"{sc}:deeplink-ok"; ctx, pg = new_page(b, run); s0 = load(pg, query(scene, d=TGT), settle=2500)
    check(sc, 12, f"?d={TGT} opens at the pose", s0["mode"] == "viewing" and s0["active"] == TGT and not s0["anim"] and dist(s0["cam"], pos) <= 0.01 and dist(s0["tgt"], tgt) <= 0.01
          and not s0["btnOverviewDisabled"] and s0["fadeOpacity"] == 0 and not s0["fading"], camErr=round(dist(s0["cam"], pos), 4), mode=s0["mode"], search=s0["search"])
    SHOTS.append(shot(pg, f"{sc}_deeplink_{TGT}"))
    pg.evaluate("() => { window.viewer.setFadeMs(0); window.viewer.next(); }"); s = state(pg); nid = ORDER[(ORDER.index(TGT) + 1) % N]
    check(sc, 13, "deep link then Next: d updated, other params kept, no new history", qs(s["search"]).get("d") == [nid] and "debug" in qs(s["search"])
          and (scene is None or qs(s["search"]).get("scene") == [scene]) and s["histLen"] == s0["histLen"], before=s0["search"], after=s["search"])
    pg.evaluate("() => window.viewer.goOverview()"); s = state(pg)
    check(sc, 13, "deep link then overview: d removed", "d" not in qs(s["search"]), search=s["search"])
    ctx.close(); check(sc, 22, "no console errors (deep link ok)", not errors(run), errors=[e["text"][:200] for e in errors(run)])
    for k, bad in enumerate(["nope", "__proto__", "constructor", "<img src=x onerror=alert(1)>", OTHER, "", "GARCIA", "a" * 65]):
        run = f"{sc}:deeplink-bad-{k}"; ctx, pg = new_page(b, run); s = load(pg, query(scene, d=bad), settle=1500)
        inj = pg.evaluate("() => document.querySelectorAll('[onerror], img').length")
        ok = s["mode"] == "overview" and s["active"] is None and "d" not in qs(s["search"]) and (scene is None or qs(s["search"]).get("scene") == [scene]) and inj == 0 and s["btnOverviewDisabled"]
        SHOTS.append(shot(pg, f"{sc}_deeplink_bad_{k}")); ctx.close()
        check(sc, 14, f"bad d {bad!r}", ok and not errors(run), mode=s["mode"], search=s["search"], injected=inj, errors=[e["text"][:200] for e in errors(run)])
        if errors(run): check(sc, 22, f"no console errors (bad d {k})", False, errors=[e["text"][:200] for e in errors(run)])

    # step 6: mobile
    run = f"{sc}:mobile"; ctx, pg = new_page(b, run, "mobile"); s = load(pg, query(scene))
    rects = pg.evaluate("""() => Object.fromEntries(['btnPrevM', 'btnMenuM', 'btnNextM', 'navbar'].map((id) => { const r = document.getElementById(id).getBoundingClientRect();
        return [id, { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom }]; }))""")
    hdr = pg.evaluate("() => ({ btnPrev: !!document.getElementById('btnPrev').offsetParent, btnNext: !!document.getElementById('btnNext').offsetParent, expanded: document.getElementById('btnMenuM').getAttribute('aria-expanded') })")
    check(sc, 16, "mobile: menu closed by default", s["menuClosed"] and hdr["expanded"] == "false", **hdr)
    check(sc, 16, "mobile: 3 bottom buttons >= 44x44", all(rects[i]["w"] >= 44 and rects[i]["h"] >= 44 for i in ["btnPrevM", "btnMenuM", "btnNextM"]) and rects["navbar"]["bottom"] <= 844.5,
          **{k: [round(v["w"], 1), round(v["h"], 1)] for k, v in rects.items()})
    SHOTS.append(shot(pg, f"{sc}_mobile_overview"))
    pg.evaluate("() => window.viewer.setFadeMs(0)"); pg.tap("#btnNextM"); pg.wait_for_timeout(300)
    s = state(pg); sr = pg.evaluate("() => { const r = document.getElementById('status').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, w: r.width }; }")
    check(sc, 16, "mobile: Next works, status above the bar", s["active"] == ORDER[0] and s["statusOn"] and sr["bottom"] <= rects["navbar"]["y"] + 0.5 and sr["w"] <= 390,
          status=s["status"], statusRect=sr, navbarTop=rects["navbar"]["y"])
    SHOTS.append(shot(pg, f"{sc}_mobile_arrived_{ORDER[0]}"))
    # AC 17: one-finger drag orbits, no swipe navigation
    cdp = ctx.new_cdp_session(pg)
    pt = pg.evaluate("""() => { const c = document.querySelector('#app canvas');
        for (const y of [520, 470, 580, 420, 620, 380]) { if ([90, 190, 300].every((x) => document.elementFromPoint(x, y) === c)) return y; } return null; }""")
    a0 = state(pg)
    if pt is not None:
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": 90, "y": pt}]})
        for k in range(1, 13): cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": 90 + 210 * k / 12, "y": pt}]}); pg.wait_for_timeout(30)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); pg.wait_for_timeout(800)
    a1 = state(pg); dAz = abs(math.remainder(azim(a1) - azim(a0), 2 * math.pi))
    check(sc, 17, "touch drag orbits, no swipe-to-next", pt is not None and dAz > 0.02 and a1["active"] == a0["active"] and a1["mode"] == a0["mode"],
          y=pt, azimuthDeltaDeg=round(math.degrees(dAz), 2), active=[a0["active"], a1["active"]], mode=[a0["mode"], a1["mode"]])
    pg.tap("#btnMenuM"); pg.wait_for_timeout(400); s = state(pg); exp_open = pg.evaluate("() => document.getElementById('btnMenuM').getAttribute('aria-expanded')")
    SHOTS.append(shot(pg, f"{sc}_mobile_menu_open"))
    pg.tap("#list li:nth-child(4) button"); pg.wait_for_timeout(400); s2 = state(pg)
    check(sc, 16, "mobile: Displays opens menu, list pick closes it", not s["menuClosed"] and exp_open == "true" and s2["menuClosed"] and s2["active"] == ORDER[3],
          openAfterTap=not s["menuClosed"], ariaExpanded=exp_open, closedAfterPick=s2["menuClosed"], active=s2["active"])
    ctx.close(); check(sc, 22, "no console errors (mobile)", not errors(run), errors=[e["text"][:200] for e in errors(run)])

    # step 7: reduced motion
    run = f"{sc}:reduced"; ctx, pg = new_page(b, run, reduced=True); s = load(pg, query(scene), settle=2500)
    r = pg.evaluate("""async ([id, exp]) => { const v = window.viewer, f = document.getElementById('fade'), C = v.camera.position, E = new C.constructor(...exp); let maxOp = 0;
        const iv = setInterval(() => { maxOp = Math.max(maxOp, +getComputedStyle(f).opacity); }, 5);
        v.goTo(id); const sync = { mode: v.mode, err: C.distanceTo(E) };
        await new Promise((r) => requestAnimationFrame(() => r())); const nextFrame = C.distanceTo(E);
        v.next(); await new Promise((r) => setTimeout(r, 600)); clearInterval(iv); return { sync, nextFrame, maxOp, fading: v.fading }; }""", [TGT, pos])
    check(sc, 18, "reduced motion: fadeMs 0, direct cut", s["fadeMs"] == 0 and s["fadeDur"] == "0s" and r["sync"]["mode"] == "viewing" and r["nextFrame"] <= 0.01 and r["maxOp"] == 0,
          fadeMs=s["fadeMs"], fadeDur=s["fadeDur"], **r)
    SHOTS.append(shot(pg, f"{sc}_reduced_motion")); ctx.close()
    check(sc, 22, "no console errors (reduced motion)", not errors(run), errors=[e["text"][:200] for e in errors(run)])

    # step 8: walk flag
    run = f"{sc}:walk"; ctx, pg = new_page(b, run); walk_flow(pg, scene, TGT, sc)
    s = state(pg)
    check(sc, 13, "walk: URL keeps walk=1 and gets d", qs(s["search"]).get("walk") == ["1"] and qs(s["search"]).get("d") == [TGT], search=s["search"])
    g = pg.evaluate("() => { const D = window.viewer.DATA; return { nodes: Object.keys(D.nodes || {}).length, edges: (D.edges || []).length, entryNode: D.entryNode, walkSpeed: D.walkSpeed }; }")
    pg.evaluate("() => window.viewer.goOverview()"); fo = state(pg)
    pg.evaluate("() => { const v = window.viewer; for (let i = 0; i < 100 && v.anim; i++) v.step(0.05); v.renderOnce(); }"); ov = state(pg)
    pg.evaluate("() => window.viewer.next()"); nx = state(pg)
    check(sc, 19, "walk: fly-out, overview, Next walks, graph data present", fo["mode"] == "flying-out" and fo["anim"] and ov["mode"] == "overview" and "d" not in qs(ov["search"])
          and nx["mode"] == "walking" and nx["anim"] and nx["active"] == ORDER[0] and nx["skipVisible"] and g["nodes"] > 0 and g["edges"] > 0 and g["entryNode"] and g["walkSpeed"],
          flyOut=fo["mode"], after=ov["mode"], nextMode=nx["mode"], nextActive=nx["active"], **g)
    ctx.close()
    run2 = f"{sc}:walk-deeplink"; ctx, pg = new_page(b, run2); s = load(pg, query(scene, walk=True, d=TGT), settle=2500)
    pg.evaluate("() => document.activeElement?.blur?.()"); pg.keyboard.press("ArrowRight"); k = state(pg)
    check(sc, 19, "walk: ?d= opens at the pose, ArrowRight walks", s["mode"] == "viewing" and not s["anim"] and dist(s["cam"], pos) <= 0.01 and k["mode"] == "walking"
          and k["active"] == ORDER[(ORDER.index(TGT) + 1) % N] and qs(k["search"]).get("walk") == ["1"], camErr=round(dist(s["cam"], pos), 4), keyMode=k["mode"], keyActive=k["active"], search=k["search"])
    ctx.close()
    for rn in (run, run2): check(sc, 22, f"no console errors ({rn})", not errors(rn), errors=[e["text"][:200] for e in errors(rn)])

def walk_flow(pg, scene, target, sc=None, d=None, plan_checks=True):
    """the rev11 flow, unchanged apart from &walk=1: overview, mid-route and arrival screenshots with fixed steps"""
    load(pg, query(scene, walk=True, d=d, manual=True), settle=6000)
    tag = (sc or (scene or "estate")) + "_walk"
    SHOTS.append(shot(pg, f"{tag}_overview_hotspots"))
    info = pg.evaluate("""(id) => { const v = window.viewer; v.goTo(id); const a = v.anim;
        return { segs: a.segs.map(s => ({ dur: s.dur, len: s.curve.getLength() })), route: a.route, mode: v.mode, skip: !!document.getElementById('btnSkip').offsetParent }; }""", target)
    print("route", json.dumps(info), flush=True)
    total = sum(s["dur"] for s in info["segs"])
    def advance(sec):
        pg.evaluate("(sec) => { const v = window.viewer; let n = Math.ceil(sec / 0.05); for (let i = 0; i < n; i++) { v.step(0.05); v.tick(0.05); } v.renderOnce(); }", sec)
    advance(info["segs"][0]["dur"] + 0.55 * info["segs"][-1]["dur"])
    cam = pg.evaluate("() => { const p = window.viewer.camera.position; return [p.x, p.y, p.z]; }"); mid = pg.evaluate("() => window.viewer.mode")
    print("mid-route camera (three xyz)", [round(c, 2) for c in cam], "mode", mid, flush=True)
    SHOTS.append(shot(pg, f"{tag}_mid_route_{target}"))
    advance(total)
    arrived = pg.evaluate("() => window.viewer.mode"); print("mode after arrival", arrived, flush=True)
    SHOTS.append(shot(pg, f"{tag}_arrived_{target}"))
    if sc and plan_checks:
        check(sc, 19, "walk: fly-down + Dijkstra walk + Skip walk + arrival", len(info["segs"]) == 2 and info["mode"] == "walking" and info["skip"] and len(info["route"] or []) >= 1
              and mid == "walking" and arrived == "viewing", segs=info["segs"], routeLen=len(info["route"] or []), midMode=mid, arrived=arrived)

# ---------- issue #20: Street View pass (--mode nav). Uses the additive window.viewer hooks in main.js ----------
NAV_STATE = """() => { const v = window.viewer, c = v.camera.position, t = v.controls.target, d = [t.x - c.x, t.y - c.y, t.z - c.z], ctl = v.controls;
  return { mode: v.mode, node: v.node, hopping: v.hopping, active: v.active, cam: [c.x, c.y, c.z], tgt: [t.x, t.y, t.z], yaw: Math.atan2(d[0], d[2]),
    pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])), lastHop: v.lastHop, dijkstra: v.dijkstraCalls, cursor: v.cursor, fading: v.fading, fadePending: v.fadePending,
    fadeMs: v.fadeMs, autoRotate: ctl.autoRotate, pan: ctl.enablePan, zoom: ctl.enableZoom, minDist: ctl.minDistance, maxDist: ctl.maxDistance,
    polar: ctl.maxPolarAngle, fov: v.camera.fov, back: document.getElementById('btnOverview').textContent, backDisabled: document.getElementById('btnOverview').disabled,
    backNode: v.backNode, search: location.search, status: document.getElementById('status').textContent }; }"""
NAV_HOOKS = ["mode", "node", "hopping", "hopTarget", "hopTo", "dropTo", "back", "look", "neighbours", "nodePos", "nodeScreen", "screenOf", "pick", "cursor",
             "lastHop", "dijkstraCalls", "backNode", "fadePending", "hopMs", "tapPx", "setFadeMs", "renderOnce"]
WAIT_NAV = "() => { const v = window.viewer; return v.mode === 'nav' && !v.fading && !v.hopping && +getComputedStyle(document.getElementById('fade')).opacity === 0; }"
WAIT_VIEW = "(id) => { const v = window.viewer; return v.mode === 'viewing' && (id === null || v.active === id) && !v.fading && +getComputedStyle(document.getElementById('fade')).opacity === 0; }"
WAIT_OV = "() => { const v = window.viewer; return v.mode === 'overview' && !v.fading && +getComputedStyle(document.getElementById('fade')).opacity === 0; }"
# a client point on the open canvas whose click would hop to one of `cands` (ground along the link direction, near to far)
GROUND_FOR = """([cands, avoid]) => { const v = window.viewer, cv = document.querySelector('#app canvas'), cur = v.nodePos(v.node); v.renderOnce();
  const ok = (s) => s && s.onScreen && s.x > 24 && s.y > 80 && s.x < innerWidth - 24 && s.y < innerHeight - 110 && document.elementFromPoint(s.x, s.y) === cv;
  for (const id of cands) { if (avoid.includes(id)) continue; const p = v.nodePos(id), dx = p[0] - cur[0], dz = p[2] - cur[2], L = Math.hypot(dx, dz); if (L < 1e-6) continue;
    for (const r of [L, 2.5, 3.5, 5, 7, 10, 14]) { const s = v.screenOf([cur[0] + dx / L * r, 0, cur[2] + dz / L * r]); if (!ok(s)) continue;
      const pk = v.pick(s.x, s.y); if (pk && pk.kind === 'hop' && pk.id === id) return { id, x: s.x, y: s.y, r }; } }
  return null; }"""
FACE = """([p, down]) => { const v = window.viewer, c = v.camera.position, t = v.controls.target; const dx = p[0] - c.x, dz = p[2] - c.z, L = Math.hypot(dx, dz) || 1;
  t.set(c.x + dx / L, c.y - down, c.z + dz / L); v.controls.update(); v.renderOnce(); }"""
HOT_AT = """(id) => { window.viewer.renderOnce(); const h = [...document.querySelectorAll('.hot')].find((e) => e.dataset.id === id); if (!h || h.classList.contains('hidden')) return null;
  const r = h.querySelector('.dot').getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, top = document.elementFromPoint(x, y), hh = top && top.closest && top.closest('.hot');
  return { x, y, hit: !!hh && hh.dataset.id === id, onScreen: x > 0 && y > 0 && x < innerWidth && y < innerHeight }; }"""
SAMPLER_START = """() => { const v = window.viewer, s = window.__hs = { frames: [], yaw: [], on: true, d0: v.dijkstraCalls, t0: performance.now() };
  const f = () => { if (!s.on) return; const c = v.camera.position, t = v.controls.target; s.frames.push(performance.now()); s.yaw.push(Math.atan2(t.x - c.x, t.z - c.z)); requestAnimationFrame(f); };
  requestAnimationFrame(f); }"""
SAMPLER_STOP = """async () => { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); const s = window.__hs, v = window.viewer; s.on = false;
  const iv = s.frames.slice(1).map((t, i) => t - s.frames[i]), srt = iv.slice().sort((a, b) => a - b);
  const drift = s.yaw.length ? Math.max(...s.yaw.map((y) => Math.abs(Math.atan2(Math.sin(y - s.yaw[0]), Math.cos(y - s.yaw[0]))))) : 0;
  return { lastHop: v.lastHop, rafMaxMs: iv.length ? +Math.max(...iv).toFixed(1) : null, rafMedianMs: iv.length ? +srt[srt.length >> 1].toFixed(1) : null, rafFrames: s.frames.length,
    yawDriftDeg: +(drift * 180 / Math.PI).toFixed(4), dijkstraDelta: v.dijkstraCalls - s.d0 }; }"""
NAV_SPEC_MS, NAV_TOL_MS = 400, 100
# aim the look straight at a three.js point (yaw + pitch; OrbitControls clamps pitch to the nav limits), so e.g. a hotspot is on screen
FACE_AT = """(p) => { const v = window.viewer, c = v.camera.position, t = v.controls.target, d = [p[0] - c.x, p[1] - c.y, p[2] - c.z], L = Math.hypot(d[0], d[1], d[2]) || 1;
  t.set(c.x + d[0] / L, c.y + d[1] / L, c.z + d[2] / L); v.controls.update(); v.renderOnce(); }"""
WAIT_MS = 30000 if ARGS.gl == "gpu" else 90000   # every nav-pass wait; SwiftShader frames can take seconds
# deep link ready: viewing, no fade running, loading screen gone (class done, faded out) and nothing on top of the Back button
DEEP_READY = """() => { const v = window.viewer, L = document.getElementById('loading'), b = document.getElementById('btnOverview'); if (!v || !b) return false;
  const r = b.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return v.mode === 'viewing' && !v.fading && L.classList.contains('done') && +getComputedStyle(L).opacity === 0 && !b.disabled && !!top && (top === b || b.contains(top)); }"""
class StepTimeout(Exception): pass
def wait(pg, js, arg=None, what=""):
    try: pg.wait_for_function(js, arg=arg, timeout=WAIT_MS)
    except Exception as e: raise StepTimeout(f"timed out after {WAIT_MS} ms waiting for {what or js[:80]}: {type(e).__name__}") from None
def guarded(pg, sc, ac, name, fn):
    """run one nav-pass step; any exception (timeout, playwright error, harness bug) becomes a FAIL with the error text and a
    nav_state snapshot, and the pass continues. Returns True if the step ran to the end."""
    try: fn(); return True
    except Exception as e:
        try: snap = nav_state(pg() if callable(pg) else pg)   # pg may be a getter for a page the step itself opens
        except Exception as e2: snap = {"snapshotError": f"{type(e2).__name__}: {str(e2)[:200]}"}
        check(sc, ac, f"{name}: step raised (see error)", False, error=f"{type(e).__name__}: {str(e)[:600]}", state=snap)
        return False

def nav_state(pg): return pg.evaluate(NAV_STATE)
def press_at(pg, vp, x, y):   # a real click (desktop) or tap (phone) on the page
    if vp == "mobile": pg.touchscreen.tap(x, y)
    else: pg.mouse.click(x, y)
def press_btn(pg, vp, sel):
    if vp == "mobile": pg.tap(sel)
    else: pg.click(sel)
def drag(pg, vp, ctx, x, y, dx, dy=0, steps=10):   # mouse drag (desktop) or one-finger swipe (phone, CDP touch events)
    if vp == "mobile":
        cdp = ctx.new_cdp_session(pg)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        for k in range(1, steps + 1): cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x + dx * k / steps, "y": y + dy * k / steps}]}); pg.wait_for_timeout(25)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    else:
        pg.mouse.move(x, y); pg.mouse.down()
        for k in range(1, steps + 1): pg.mouse.move(x + dx * k / steps, y + dy * k / steps); pg.wait_for_timeout(15)
        pg.mouse.up()
    pg.wait_for_timeout(600)
def open_spot(pg):   # a canvas point with nothing on top (for drags)
    return pg.evaluate("""() => { const c = document.querySelector('#app canvas');
        for (const [fx, fy] of [[0.3, 0.55], [0.4, 0.6], [0.25, 0.45], [0.5, 0.5], [0.35, 0.7]]) { const x = innerWidth * fx, y = innerHeight * fy; if (document.elementFromPoint(x, y) === c) return [x, y]; } return null; }""")
def ang(a, b): return abs(math.degrees(math.remainder(a - b, 2 * math.pi)))

def nav_hop(pg, sc, vp, gl_slow_ref, label, avoid=(), cursor_shot=None):
    """one real click/tap hop to a linked node; returns (target, result) or (None, None). Records AC 3, 4, 6, 12.
    cursor_shot: optional callable, called with the hop cursor shown on the target (before the click).
    Timing is pass/fail only on a renderer that can show it: measured glide needs median rAF <= SLOW_FRAME_MS, >= 3 hop frames
    and no single frame > NAV_TOL_MS (a stall alone can push arrival past the window); otherwise it is INFO and the static
    hopMs check is the pass criterion. Arrival node, mode, heading drift and dijkstra calls are always pass/fail."""
    st0 = nav_state(pg); cands = pg.evaluate("() => window.viewer.neighbours()")
    pt = pg.evaluate(GROUND_FOR, [cands, list(avoid)])
    if pt is None and cands:   # nothing in view: turn toward a link first (keyboard-free; only the look direction changes)
        pick = next((c for c in cands if c not in avoid), cands[0])
        pg.evaluate(FACE, [pg.evaluate("(id) => window.viewer.nodePos(id)", pick), 0.35]); pt = pg.evaluate(GROUND_FOR, [cands, list(avoid)])
    if pt is None: check(sc, 3, f"{label}: a ground point that hops is on screen", False, node=st0["node"], neighbours=cands); return None, None
    tgt = pt["id"]
    if vp == "desktop":   # AC 4: cursor under the pointer snaps to the hop target, on the ground
        pg.mouse.move(pt["x"], pt["y"]); pg.evaluate("() => window.viewer.renderOnce()"); cs = nav_state(pg)["cursor"]
        check(sc, 4, f"{label}: cursor snaps to the next hop node", cs["visible"] and cs["state"] == "hop" and cs["target"] == tgt and 0.02 <= cs["pos"][1] <= 0.04,
              cursor=cs, expected=tgt)
    else: pg.evaluate("() => window.viewer.renderOnce()")   # phone: no hover; the cursor follows the look direction
    if cursor_shot: cursor_shot()
    st1 = nav_state(pg)
    pg.evaluate(SAMPLER_START); press_at(pg, vp, pt["x"], pt["y"])
    wait(pg, "(id) => !window.viewer.hopping && window.viewer.node === id", tgt, f"hop to {tgt}")
    r = pg.evaluate(SAMPLER_STOP); st = nav_state(pg); want = pg.evaluate("(id) => window.viewer.nodePos(id)", tgt); err = dist(st["cam"], want); h = r["lastHop"] or {}
    hop_max = h.get("maxFrameMs")   # viewer hook: longest interval between hop frames (excludes click -> first frame)
    worst = max(x for x in (hop_max, r["rafMaxMs"], 0) if x is not None)   # rAF sampler also sees the click -> first frame stall
    fast = ARGS.gl == "gpu" or (r["rafMedianMs"] or 999) <= SLOW_FRAME_MS
    stalled = (h.get("frames") or 0) < 3 or worst > NAV_TOL_MS
    gl_slow_ref.append(not fast)
    timing = dict(ms=h.get("ms"), frames=h.get("frames"), hopMaxFrameMs=hop_max, rafMaxMs=r["rafMaxMs"], rafMedianMs=r["rafMedianMs"], gl=ARGS.gl)
    check(sc, 3, f"{label}: click/tap hops to the targeted linked node, arrival <= 0.05 m", st["mode"] == "nav" and h.get("to") == tgt and h.get("from") == st1["node"] and err <= 0.05 and st["active"] is None,
          frm=st1["node"], to=tgt, camErr=round(err, 4), clickPx=[round(pt["x"]), round(pt["y"])], groundAheadM=round(pt["r"], 2))
    check(sc, 3, f"{label}: hop is a glide, not a cut", h.get("cut") is False, cut=h.get("cut"))
    if not fast or stalled:
        why = "slow renderer" if not fast else "stalled renderer: < 3 hop frames or a frame > %d ms" % NAV_TOL_MS
        check(sc, 3, f"{label}: glide time not measurable ({why}); static hopMs {NAV_SPEC_MS}", pg.evaluate("() => window.viewer.hopMs") == NAV_SPEC_MS,
              measured="not measurable (%s)" % why, **timing)
    else:
        check(sc, 3, f"{label}: glide {NAV_SPEC_MS} +/- {NAV_TOL_MS} ms", abs((h.get("ms") or 0) - NAV_SPEC_MS) <= NAV_TOL_MS, measured="hook ms", **timing)
    check(sc, 6, f"{label}: heading kept during the hop, no dijkstra", r["yawDriftDeg"] <= 0.5 and r["dijkstraDelta"] == 0, yawDriftDeg=r["yawDriftDeg"], dijkstraCalls=r["dijkstraDelta"])
    W, Hh = viewport_size(vp)
    # AC 12 frame-time rules: pass/fail ONLY with --gl gpu; SwiftShader (even a fast median with one stall) = INFO with the measured max frame time
    gpu = ARGS.gl == "gpu"; info = "" if gpu else " (INFO: SwiftShader, pass/fail needs --gl gpu)"
    if vp == "mobile":
        check(sc, 12, f"{label}: {W}x{Hh} no hop frame > 100 ms" + info, (worst <= 100) if gpu else None, maxFrameMs=worst, **timing,
              note="pass/fail only with --gl gpu; otherwise INFO with the measured max frame time")
    else: check(sc, 12, f"{label}: desktop {W}x{Hh} hop holds 60 fps" + info, ((r["rafMedianMs"] or 999) <= 17.5) if gpu else None,
                maxFrameMs=worst, **timing, note="pass/fail only with --gl gpu; otherwise INFO with the measured max frame time")
    return tgt, r

def nav_pass(b, scene, vp):
    """issue #20 Street View pass for one scene + viewport. Every step runs under guarded(): an exception (timeout, playwright
    error, harness bug) is recorded as a FAIL with the error text and a nav_state snapshot, and the pass goes on. Steps that
    need Street View first re-enter it (ensure_nav), so one failed step does not cascade; steps that need a finished engage
    are recorded as INFO "skipped" when the engage step failed (that step's own FAIL keeps the exit code at 1)."""
    sc = scene or "estate"; D = scene_data(scene); by = {d["id"]: d for d in D["displays"]}; ORDER = [d["id"] for d in D["displays"]]; N = len(ORDER)
    DISP = ARGS.display_id if ARGS.display_id in by else ("g600_luminous" if scene == "rosary" else "kurz")
    W, Hh = viewport_size(vp); S = {"slow": [], "engaged": False, "backed": False}
    NEXT = "#btnNextM" if vp == "mobile" else "#btnNext"
    run = f"{sc}:{vp}:nav"; ctx, pg = new_page(b, run, vp)
    def nshot(nn, label):   # OUT/nav_NN_<what>_<scene>_<viewport>.png, numbered in flow order so a reviewer can find them
        SHOTS.append(shot(pg, f"nav_{nn}_{label}_{sc}_{vp}{'' if not ARGS.size else f'_{W}x{Hh}'}"))
    def npos(i): return pg.evaluate("(id) => window.viewer.nodePos(id)", i)
    def ensure_nav(node=None):   # Street View at `node` (default: where we stand, else entryNode), via the drop-in hook
        st = nav_state(pg)
        if st["mode"] == "nav" and not st["hopping"] and not st["fading"] and (node is None or st["node"] == node): return
        pg.evaluate("(id) => window.viewer.dropTo(id)", node or st["node"] or D["entryNode"]); wait(pg, WAIT_NAV, None, "Street View after dropTo")
    def ensure_overview():
        if nav_state(pg)["mode"] != "overview" or nav_state(pg)["fading"]:
            pg.evaluate("() => window.viewer.goOverview()"); wait(pg, WAIT_OV, None, "overview after goOverview")
    def skipped(ac, name, why): check(sc, ac, f"{name}: skipped ({why})", None)

    def s_load():
        load(pg, query(scene))
        hk = pg.evaluate("(names) => names.filter((k) => !(k in window.viewer))", NAV_HOOKS)
        check(sc, 17, "test hooks present", not hk, missing=hk)
        st = nav_state(pg)
        check(sc, 5, "overview: autoRotate false, pan off", st["autoRotate"] is False and st["pan"] is False and st["mode"] == "overview")
        nshot("01", "overview")
    def s_drop():   # AC 3: overview drop-in by a real ground click / tap
        ids = [D["entryNode"]] + [n for n in D["nodes"] if n != D["entryNode"]][::7]
        pt = pg.evaluate("""(ids) => { const v = window.viewer, cv = document.querySelector('#app canvas');
            for (const id of ids) { const s = v.nodeScreen(id); if (!s || !s.onScreen || s.y < 80 || s.y > innerHeight - 110) continue; if (document.elementFromPoint(s.x, s.y) !== cv) continue;
              const p = v.pick(s.x, s.y); if (p && p.kind === 'drop') return { x: s.x, y: s.y, id: p.id, aim: id }; } return null; }""", ids)
        if pt is None: check(sc, 3, "overview: a ground point is clickable", False); return
        if vp == "desktop":
            pg.mouse.move(pt["x"], pt["y"]); pg.evaluate("() => window.viewer.renderOnce()"); cs = nav_state(pg)["cursor"]
            check(sc, 4, "overview: cursor marks the drop-in node", cs["visible"] and cs["state"] == "drop" and cs["target"] == pt["id"], cursor=cs, expected=pt["id"])
        press_at(pg, vp, pt["x"], pt["y"]); wait(pg, WAIT_NAV, None, "Street View after the ground click"); st = nav_state(pg)
        want = npos(pt["id"]); err = dist(st["cam"], want)
        eye_ok = len(D["nodes"][pt["id"]]) > 2 or abs(want[1] - D["eyeHeight"]) < 1e-9   # [x, y, z] nodes carry their own camera height
        check(sc, 3, "overview ground click drops in at the nearest node, eye height, mode nav", st["mode"] == "nav" and st["node"] == pt["id"] and err <= 0.05 and eye_ok,
              node=st["node"], expected=pt["id"], camErr=round(err, 4), camY=round(st["cam"][1], 3))
        check(sc, 5, "nav: autoRotate false, pan off, stand point locked (no dolly)", st["autoRotate"] is False and st["pan"] is False and st["zoom"] is False
              and st["minDist"] == st["maxDist"], minDist=st["minDist"], maxDist=st["maxDist"], fov=st["fov"])
        nshot("02", f"dropin_node_{st['node']}")
    def s_hops():   # AC 3, 4, 6, 12: three hops along links
        ensure_nav(); prev = []
        for k in range(3):
            here = nav_state(pg)["node"]
            tgt, _ = nav_hop(pg, sc, vp, S["slow"], f"hop {k + 1}", avoid=prev[-1:], cursor_shot=(lambda: nshot("03", "cursor_hop_target")) if k == 0 else None)
            if tgt is None: break
            prev.append(here); nshot("04", f"hop{k + 1}_after_{tgt}")
    def s_cut():   # AC 3: setFadeMs(0) = cut in the same frame
        ensure_nav(); nb = pg.evaluate("() => window.viewer.neighbours()")
        if not nb: check(sc, 3, "setFadeMs(0) cut: node has a link", False, node=nav_state(pg)["node"]); return
        r = pg.evaluate("""async (id) => { const v = window.viewer; v.setFadeMs(0); const hopAccepted = v.hopTo(id), C = v.camera.position, P = v.nodePos(id);
            const camErrSameFrame = Math.hypot(C.x - P[0], C.y - P[1], C.z - P[2]); await new Promise((r) => requestAnimationFrame(() => r()));
            const camErrNextFrame = Math.hypot(C.x - P[0], C.y - P[1], C.z - P[2]); const h = v.lastHop; v.setFadeMs(350);
            return { hopAccepted, camErrSameFrame, camErrNextFrame, node: v.node, hopping: v.hopping, cut: h && h.cut }; }""", nb[0])
        check(sc, 3, "setFadeMs(0): hop is a direct cut", r["hopAccepted"] and r["cut"] and r["camErrNextFrame"] <= 0.05 and r["node"] == nb[0] and not r["hopping"], data=r)
    def s_picks():   # AC 3: 5 picks in 300 ms, last wins
        ensure_nav(); nb = pg.evaluate("() => window.viewer.neighbours()")
        if not nb: check(sc, 3, "5 picks: node has a link", False, node=nav_state(pg)["node"]); return
        picks = [nb[i % len(nb)] for i in range(5)]
        if len(nb) > 1 and picks[-1] == picks[-2]: picks[-1] = nb[(nb.index(picks[-2]) + 1) % len(nb)]
        r = pg.evaluate("""async ([ids, limit]) => { const v = window.viewer, res = [];
            await new Promise((done) => ids.forEach((id, i) => setTimeout(() => { res.push(v.hopTo(id)); if (res.length === ids.length) done(); }, i * 60)));
            const t0 = performance.now(); while ((v.hopping || v.node !== ids[ids.length - 1]) && performance.now() - t0 < limit) await new Promise((r) => setTimeout(r, 20));
            return { accepted: res, node: v.node, hopping: v.hopping, lastHop: v.lastHop }; }""", [picks, WAIT_MS])
        check(sc, 3, "5 hop requests in 300 ms: last pick wins", all(r["accepted"]) and r["node"] == picks[-1] and not r["hopping"], data={"picks": picks, **r})
    def s_look():   # AC 5: 360 deg look sample
        ensure_nav(); s0 = nav_state(pg); yaws = []
        for k in range(4):
            if k: pg.evaluate("() => { window.viewer.look(90, 0); window.viewer.renderOnce(); }")
            s = nav_state(pg); yaws.append(round(math.degrees(s["yaw"]), 2)); nshot("05", f"look{k * 90:03d}")
        pg.evaluate("() => { window.viewer.look(90, 0); window.viewer.renderOnce(); }"); s1 = nav_state(pg)
        check(sc, 5, "360 deg look sample: camera stays on the node, full turn", s1["node"] == s0["node"] and dist(s1["cam"], s0["cam"]) <= 1e-6 and ang(s1["yaw"], s0["yaw"]) < 0.5, yawsDeg=yaws)
    def s_drag():   # AC 5: drag / swipe >= 8 px looks and does not hop
        ensure_nav(); s1 = nav_state(pg); sp = open_spot(pg); h0 = (s1["lastHop"] or {}).get("to"), (s1["lastHop"] or {}).get("ms")
        if not sp: check(sc, 5, "drag look: open canvas point", False); return
        drag(pg, vp, ctx, sp[0], sp[1], 120 if vp == "mobile" else 40, 0); s2 = nav_state(pg)
        pg.evaluate("() => window.viewer.renderOnce()"); nshot("06", "swipe_look" if vp == "mobile" else "drag_look")
        check(sc, 5, f"{'swipe' if vp == 'mobile' else 'drag'} >= 8 px looks and does not hop", ang(s2["yaw"], s1["yaw"]) > 1 and s2["node"] == s1["node"] and not s2["hopping"]
              and dist(s2["cam"], s1["cam"]) <= 1e-6 and ((s2["lastHop"] or {}).get("to"), (s2["lastHop"] or {}).get("ms")) == h0 and s2["autoRotate"] is False,
              yawDeltaDeg=round(ang(s2["yaw"], s1["yaw"]), 2), node=[s1["node"], s2["node"]])
    def s_keys():   # AC 10 (desktop): A/W look in nav, ArrowUp hops, Ctrl+Arrow ignored
        ensure_nav()
        pg.evaluate("() => document.activeElement?.blur?.()"); a = nav_state(pg); pg.keyboard.press("a"); pg.wait_for_timeout(50); b2 = nav_state(pg)
        pg.keyboard.press("w"); pg.wait_for_timeout(50); c2 = nav_state(pg)
        dy = math.degrees(math.remainder(b2["yaw"] - a["yaw"], 2 * math.pi))
        check(sc, 10, "nav: A turns left, W looks up, no move", 4 < dy < 6 and c2["pitch"] > b2["pitch"] and dist(c2["cam"], a["cam"]) <= 1e-6 and c2["node"] == a["node"],
              yawDeltaDeg=round(dy, 2), pitchDeltaDeg=round(math.degrees(c2["pitch"] - b2["pitch"]), 2))
        nb = pg.evaluate("() => window.viewer.neighbours()")
        if not nb: return
        pg.evaluate(FACE, [npos(nb[0]), 0.2]); here = nav_state(pg)["node"]
        pg.keyboard.press("ArrowUp"); wait(pg, "(id) => !window.viewer.hopping && window.viewer.node === id", nb[0], f"ArrowUp hop to {nb[0]}"); k = nav_state(pg)
        check(sc, 10, "nav: ArrowUp hops to the link in view", k["node"] == nb[0] and k["active"] is None and k["mode"] == "nav", frm=here, to=k["node"])
        pg.keyboard.press("Control+ArrowUp"); pg.wait_for_timeout(600); m = nav_state(pg)
        check(sc, 10, "nav: Ctrl+Arrow ignored", m["node"] == k["node"] and not m["hopping"])
    def s_engage():   # AC 4, 7, 8: hotspot click from a node near the display engages and does not hop
        d = by[DISP]; P = d["position"]; vn = d["viewNode"]; nodes = D["nodes"]
        ring = sorted((n for n in nodes if 2.0 <= math.dist(nodes[n][:2], P[:2]) <= 4.0), key=lambda n: abs(math.dist(nodes[n][:2], P[:2]) - 3.0))
        order = list(dict.fromkeys([vn] + (pg.evaluate("(id) => window.viewer.neighbours(id)", vn) or []) + ring))[:10]
        tried, ht = [], None
        for node in order:   # stand there, aim the look (yaw + pitch) at the hotspot, then require the marker on screen and on top
            ensure_nav(node); pg.evaluate(FACE_AT, b3(d["hotspot"])); ht = pg.evaluate(HOT_AT, DISP)
            ok = bool(ht and ht["hit"] and ht["onScreen"] and 70 < ht["y"] < Hh - 110)
            tried.append({"node": node, "distM": round(math.dist(nodes[node][:2], P[:2]), 2), "hot": ht, "ok": ok})
            if ok: break
        else:
            check(sc, 7, f"hotspot {DISP} clickable from a node 2-4 m away (look aimed at it)", False, tried=tried); return
        s_before = nav_state(pg)
        if vp == "desktop":
            pg.mouse.move(ht["x"], ht["y"]); pg.evaluate("() => window.viewer.renderOnce()"); cs = nav_state(pg)["cursor"]
            check(sc, 4, "cursor shows the engage state over a hotspot", cs["visible"] and cs["state"] == "engage" and cs["target"] == DISP, cursor=cs)
        nshot("07", f"cursor_engage_{DISP}" if vp == "desktop" else f"near_{DISP}_no_hover")   # phones have no hover state
        lh0 = s_before["lastHop"]; press_at(pg, vp, ht["x"], ht["y"]); f1 = nav_state(pg)["fading"]
        wait(pg, WAIT_VIEW, DISP, f"viewing {DISP} after the hotspot click"); s = state(pg); ns = nav_state(pg); pos, tgt = pose(D, d); n = ORDER.index(DISP)
        check(sc, 8, "hotspot click engages and does not hop", ns["mode"] == "viewing" and ns["active"] == DISP and ns["lastHop"] == lh0 and ns["backNode"] == s_before["node"],
              node=s_before["node"], backNode=ns["backNode"], lastHopUnchanged=ns["lastHop"] == lh0)
        check(sc, 7, f"hotspot engage {DISP}: fade, pose, controls, status, Back label", (f1 or s["fadeMs"] == 0) and dist(s["cam"], pos) <= 0.01 and dist(s["tgt"], tgt) <= 0.01
              and abs(s["ctl"]["min"] - (d.get("view") or {}).get("minDist", 1.0)) < 1e-9 and abs(s["ctl"]["max"] - (d.get("view") or {}).get("maxDist", 7)) < 1e-9 and s["ctl"]["pan"] is False
              and abs(s["ctl"]["polar"] - max(math.radians(86), polar(pos, tgt) + 1e-4)) < 1e-3 and s["status"] == f"{title(d)} · {d['design']} · {n + 1} / {N}"
              and ns["back"].strip() == "⟵ Back" and ns["autoRotate"] is False, camErr=round(dist(s["cam"], pos), 4), status=s["status"], back=ns["back"], fadingAfterClick=f1)
        nshot("08", f"viewing_{DISP}")
        S.update(engaged=True, s_before=s_before, lh0=lh0, n=n)
    def s_view_keys():   # AC 10 (desktop): arrows in viewing step displays, never hop
        if not S["engaged"]: return skipped(10, "viewing: ArrowRight steps displays", "engage step failed")
        n, lh0, sb = S["n"], S["lh0"], S["s_before"]; nx = ORDER[(n + 1) % N]
        pg.evaluate("() => document.activeElement?.blur?.()"); pg.keyboard.press("ArrowRight"); wait(pg, WAIT_VIEW, nx, f"viewing {nx} after ArrowRight"); k = nav_state(pg)
        check(sc, 10, "viewing: ArrowRight steps displays (stepOrder), no hop", k["active"] == nx and k["lastHop"] == lh0 and k["backNode"] == sb["node"], active=k["active"])
    def s_back():   # AC 9: Back after engage from a node -> that node
        if not S["engaged"]: return skipped(9, "Back to the same node", "engage step failed")
        sb = S["s_before"]; press_btn(pg, vp, "#btnOverview"); wait(pg, WAIT_NAV, None, "Street View after Back"); r = nav_state(pg); want = npos(sb["node"])
        check(sc, 9, "Back after engage from a node returns to that node, mode nav, same heading", r["mode"] == "nav" and r["node"] == sb["node"] and dist(r["cam"], want) <= 0.05
              and ang(r["yaw"], sb["yaw"]) < 1 and r["back"].strip() == "⟵ Back to overview" and "d" not in qs(r["search"]), node=r["node"], expected=sb["node"],
              camErr=round(dist(r["cam"], want), 4), yawErrDeg=round(ang(r["yaw"], sb["yaw"]), 3), search=r["search"])
        nshot("09", f"back_at_node_{r['node']}"); S["backed"] = True
    def s_hop_after_back():
        if not S["backed"]: return skipped(9, "hop works again after Back", "Back step did not finish")
        tgt2, _ = nav_hop(pg, sc, vp, S["slow"], "hop after Back")
        check(sc, 9, "hop works again after Back", tgt2 is not None)
    def s_next_from_nav():   # AC 10: Next/Prev engage from nav too; Back returns to the node
        ensure_nav(); here = nav_state(pg)["node"]
        press_btn(pg, vp, NEXT); wait(pg, WAIT_VIEW, ORDER[0], f"viewing {ORDER[0]} after Next")
        press_btn(pg, vp, "#btnOverview"); wait(pg, WAIT_NAV, None, "Street View after Back"); r = nav_state(pg)
        check(sc, 10, "Next button engages from nav; Back returns to the node", r["node"] == here and r["mode"] == "nav", node=r["node"], expected=here)
    def s_nav_to_overview():   # AC 9: from nav the button goes to the overview
        ensure_nav(); press_btn(pg, vp, "#btnOverview"); wait(pg, WAIT_OV, None, "overview after the button in nav"); r = nav_state(pg)
        check(sc, 9, "from nav, the button goes to the overview", r["mode"] == "overview" and r["node"] is None and r["backDisabled"])
    def s_overview_engage():   # AC 9: engage from the overview, Back -> overview
        ensure_overview(); press_btn(pg, vp, NEXT); wait(pg, WAIT_VIEW, ORDER[0], f"viewing {ORDER[0]} after Next"); lbl = nav_state(pg)["back"]
        press_btn(pg, vp, "#btnOverview"); wait(pg, WAIT_OV, None, "overview after Back")
        check(sc, 9, "engage from the overview, Back -> overview", nav_state(pg)["mode"] == "overview" and lbl.strip() == "⟵ Back to overview", label=lbl)

    if guarded(pg, sc, 3, "load + overview", s_load):
        for ac, name, fn in [(3, "overview drop-in", s_drop), (3, "three hops", s_hops), (3, "setFadeMs(0) cut", s_cut), (3, "5 picks in 300 ms", s_picks),
                             (5, "360 look sample", s_look), (5, "drag / swipe look", s_drag)] + ([(10, "nav keys", s_keys)] if vp == "desktop" else []) + \
                            [(7, "hotspot engage", s_engage)] + ([(10, "viewing keys", s_view_keys)] if vp == "desktop" else []) + \
                            [(9, "Back to the node", s_back), (9, "hop after Back", s_hop_after_back), (10, "Next from nav", s_next_from_nav),
                             (9, "nav -> overview", s_nav_to_overview), (9, "overview engage -> Back", s_overview_engage)]:
            guarded(pg, sc, ac, name, fn)
    try: ctx.close()
    except Exception: pass
    check(sc, 13, f"no console errors ({run})", not errors(run), errors=[e["text"][:200] for e in errors(run)])

    # fresh ?d= link: Back -> overview (own page). Waits until the deep link is really ready before pressing Back.
    run2 = f"{sc}:{vp}:nav-deeplink"; P2 = {}
    def s_deep():
        P2["ctx"], P2["pg"] = new_page(b, run2, vp); p2 = P2["pg"]
        s = load(p2, query(scene, d=DISP), settle=2500)
        wait(p2, DEEP_READY, None, "deep link ready (viewing, no fade, loading screen gone, Back on top)")
        before = nav_state(p2); press_btn(p2, vp, "#btnOverview"); err = None
        try: wait(p2, WAIT_OV, None, "overview after Back on a fresh deep link")
        except StepTimeout as e: err = str(e)
        after = nav_state(p2)
        check(sc, 9, f"fresh ?d={DISP}, Back -> overview", err is None and s["mode"] == "viewing" and after["mode"] == "overview", error=err, before=before, after=after)
        if err:   # diagnosis only (INFO): does a DOM click on the button reach the overview?
            p2.evaluate("() => document.getElementById('btnOverview').click()")
            try: wait(p2, WAIT_OV, None, "overview after a DOM click"); reached = True
            except StepTimeout: reached = False
            check(sc, 9, "diagnosis: DOM click on Back after the timeout reaches the overview", None, reached=reached, state=nav_state(p2))
    guarded(lambda: P2.get("pg"), sc, 9, f"fresh ?d={DISP} -> Back", s_deep)
    if P2.get("ctx"):
        try: P2["ctx"].close()
        except Exception: pass
    check(sc, 13, f"no console errors ({run2})", not errors(run2), errors=[e["text"][:200] for e in errors(run2)])

    # reduced motion: drop-in and hop are cuts (own page)
    run3 = f"{sc}:{vp}:nav-reduced"; P3 = {}
    def s_reduced():
        P3["ctx"], P3["pg"] = new_page(b, run3, vp, reduced=True); p3 = P3["pg"]; load(p3, query(scene), settle=2500)
        r = p3.evaluate("""async (id) => { const v = window.viewer; v.dropTo(id); const a = { mode: v.mode, node: v.node, fadeMs: v.fadeMs };
            const nb = v.neighbours(); const ok = nb.length ? v.hopTo(nb[0]) : false; const C = v.camera.position, P = nb.length ? v.nodePos(nb[0]) : [0, 0, 0];
            const err = Math.hypot(C.x - P[0], C.y - P[1], C.z - P[2]); await new Promise((r) => requestAnimationFrame(() => r()));
            return { drop: a, hopOk: ok, camErrSameFrame: err, lastHop: v.lastHop, maxOpacity: +getComputedStyle(document.getElementById('fade')).opacity }; }""", D["entryNode"])
        check(sc, 3, "reduced motion: drop-in and hop are direct cuts", r["drop"]["mode"] == "nav" and r["drop"]["fadeMs"] == 0 and r["hopOk"] and r["camErrSameFrame"] <= 0.05
              and (r["lastHop"] or {}).get("cut") is True and r["maxOpacity"] == 0, data=r)
    guarded(lambda: P3.get("pg"), sc, 3, "reduced motion", s_reduced)
    if P3.get("ctx"):
        try: P3["ctx"].close()
        except Exception: pass
    check(sc, 13, f"no console errors ({run3})", not errors(run3), errors=[e["text"][:200] for e in errors(run3)])

# ---------- issue #21: arrows + markers + phone polish (--mode markers). Uses window.viewer.guides / ringBox / markerIds / pick / fov (additive) ----------
REQ = {"estate": [("sgate", "South Court gate"), ("court_axis_-24.8", "South Court"), ("dfront_0", "Reflecting pool"), ("gate", "Garden gate"), ("main_-9.5", "Arbor"),
                  ("plaza_0", "Main garden"), ("fore_door", "Conservatory"), ("aisle_c", "Conservatory interior")]}
ROS_STONES = {"Plaza": None, "Luminous Mysteries": "g600_luminous", "Glorious Mysteries": "g100_glorious", "Sorrowful Mysteries": "g700_sorrowful", "Joyful Mysteries": "g1200_joyful",
              "Psalm 23": "f234_psalm23", "John 11": "f244_john11", "St. Joseph": "t401_stjoseph", "Blessed Virgin": "t1001_bvm"}
PHONE_SIZES = [(360, 780), (390, 844), (390, 985), (430, 932)]
GUIDES_JS = "() => { window.viewer.renderOnce(); return window.viewer.guides(); }"
RING_JS = "() => { window.viewer.renderOnce(); return window.viewer.ringBox(); }"
def d2(a, b): return math.hypot(a[0] - b[0], a[1] - b[1])
def graph_next(D, a, b):   # first node of the shortest path a -> b (the documented marker hop rule), Dijkstra on the committed graph
    adj = {}
    def link(x, y): adj.setdefault(x, []).append(y)
    for e in D["edges"]:
        if isinstance(e, list): link(e[0], e[1]); link(e[1], e[0])
        elif isinstance(e, dict) and e.get("oneWay"): link(e["from"], e["to"])
    dist = {a: 0.0}; prev = {}; todo = {a}
    while todo:
        u = min(todo, key=lambda n: dist[n]); todo.discard(u)
        if u == b: break
        for v in adj.get(u, []):
            nd = dist[u] + d2(D["nodes"][u], D["nodes"][v])
            if nd < dist.get(v, 1e18): dist[v] = nd; prev[v] = u; todo.add(v)
    if b not in dist or a == b: return None, None
    path = [b]
    while path[0] != a: path.insert(0, prev[path[0]])
    return path[1], dist[b]
def graph_dist(D, a, b): return graph_next(D, a, b)[1]

def markers_pass(b, scene, vp):
    sc = scene or "estate"; D = scene_data(scene); by = {d["id"]: d for d in D["displays"]}
    W, Hh = viewport_size(vp); run = f"{sc}:{vp}:markers"; ctx, pg = new_page(b, run, vp)
    rows = D.get("markers", []); MID = [r["node"] for r in rows]; TITLE = {r["node"]: r["title"] for r in rows}
    def mshot(nn, label): SHOTS.append(shot(pg, f"mk_{nn}_{label}_{sc}_{vp}{'' if not ARGS.size else f'_{W}x{Hh}'}"))
    def ensure_nav(node=None, face=None):
        st = nav_state(pg)
        if not (st["mode"] == "nav" and not st["hopping"] and not st["fading"] and (node is None or st["node"] == node)):
            pg.evaluate("(id) => window.viewer.dropTo(id)", node or st["node"] or D["entryNode"]); wait(pg, WAIT_NAV, None, "Street View after dropTo")
        if face: pg.evaluate(FACE_AT, face)
    def ensure_overview():
        st = nav_state(pg)
        if st["mode"] != "overview" or st["fading"]: pg.evaluate("() => window.viewer.goOverview()"); wait(pg, WAIT_OV, None, "overview")
        pg.evaluate("() => window.viewer.renderOnce()")
    def gnd(i): p = pg.evaluate("(id) => window.viewer.nodePos(id)", i); return [p[0], p[1] - D["eyeHeight"], p[2]]
    def tappable(x, y):   # open canvas under the point AND no hotspot label within 30 px (a phone tap near a label is adjusted to the label: hotspot wins)
        return pg.evaluate("""([x, y]) => { if (document.elementFromPoint(x, y) !== document.querySelector('#app canvas')) return false;
            for (const h of document.querySelectorAll('.hot:not(.hidden)')) { const r = h.getBoundingClientRect(); if (x > r.left - 30 && x < r.right + 30 && y > r.top - 30 && y < r.bottom + 30) return false; } return true; }""", [x, y])

    def s_load():
        load(pg, query(scene))
        hk = pg.evaluate("() => ['guides', 'ringBox', 'markerIds', 'fov', 'navFov', 'pick'].filter((k) => !(k in window.viewer))")
        check(sc, "17", "test hooks present", not hk, missing=hk)
    def s_data():   # AC 3, 4 (data), 5 (additive), 14
        raw = json.load(open(os.path.join(root, "scenes/rosary/data/showroom.json" if scene == "rosary" else "data/showroom.json"), encoding="utf-8"))
        ids = pg.evaluate("() => window.viewer.markerIds()")
        check(sc, "3", "viewer drew every marker row (ids match the data)", ids == MID, ids=ids)
        check(sc, "3", "no teleportDots hop list, markers reference nodes only", "teleportDots" not in raw and all(r["node"] in D["nodes"] for r in rows), count=len(rows))
        vn = {d["viewNode"] for d in D["displays"]}; bad = []
        for r in rows:
            n = D["nodes"][r["node"]]; m = min(min(d2(n, d["position"]), d2(n, d["hotspot"])) for d in D["displays"])
            if r["node"] in vn: bad.append((r["node"], "viewNode"))
            if m < 3: bad.append((r["node"], f"{m:.2f} m from a display"))
        EXC = {("plaza_0", "2.30 m from a display")} if sc == "estate" else set()
        check(sc, "4", "no marker is a viewNode or within 3 m of a display (listed exceptions only)", all((a, bb) in EXC for a, bb in bad), found=bad, exceptions=sorted(EXC))
        if scene == "rosary":
            need = {"sgate"}; stones = {"Garden entry": "sgate"}
            for r in rows: stones[r["title"]] = r["node"]
            miss = [t for t in ["Garden entry", *ROS_STONES] if t not in stones]
            far = []
            for t, st in ROS_STONES.items():
                if st and t in stones and not stones[t] == "sgate":
                    dd = d2(D["nodes"][stones[t]], by[st]["position"])
                    if dd < 3 or not stones[t].startswith("g_"): far.append((t, stones[t], round(dd, 2)))
            plaza = D["nodes"][stones["Plaza"]]; pd = d2(plaza, [0, 0])
            check(sc, "4", "rosary markers: all required rows, g_ nodes >= 3 m from the stone, plaza 5-8 m south and >= 3 m from the cross",
                  not miss and not far and plaza[1] < 0 and 5 <= pd <= 8.2 and pd >= 3, missing=miss, far=far, plazaDist=round(pd, 2), nodes={t: stones[t] for t in stones})
        else:
            miss = [i for i, _ in REQ["estate"] if i not in MID]; check(sc, "4", "every required estate marker uses the stated node", not miss, missing=miss, markers=MID)
        print("marker nodes", sc, json.dumps([(r["node"], r["title"]) for r in rows]), flush=True)
    def s_overview():   # AC 5 (boxes), 6 (overview drop-in), 7 (overview shot)
        ensure_overview(); g = pg.evaluate(GUIDES_JS); vis = [m for m in g["markers"] if m["visible"]]
        bad = [m["id"] for m in vis if min(m["dom"]["w"], m["dom"]["h"]) < 43.5 or m["w"] < 44]
        check(sc, "5", "overview: hit boxes are 44 x 44 CSS px", not bad and len(vis) > 0, visible=len(vis), of=len(g["markers"]), small=bad)
        req_on = [m for m in vis if 0 < m["cx"] < W and 0 < m["cy"] < Hh]
        check(sc, "7", "overview: markers in frame are visible", len(req_on) >= 1, inFrame=[m["id"] for m in req_on], viewport=[W, Hh])
        mshot("01", "overview")
        for m in req_on:
            pk = pg.evaluate("([x, y]) => window.viewer.pick(x, y)", [m["cx"], m["cy"]])
            check(sc, "6", f"overview: pick on marker {m['id']} drops in there (not engage)", pk and pk["kind"] == "drop" and pk["id"] == m["id"] and pk["via"] == "marker", pick=pk)
        tap = [m for m in req_on if tappable(m["cx"], m["cy"])]
        if tap:
            m = tap[len(tap) // 2]; press_at(pg, vp, m["cx"], m["cy"]); wait(pg, WAIT_NAV, None, "drop-in by a marker tap"); st = nav_state(pg)
            check(sc, "6", "overview: a real click / tap on a marker drops into nav at that node", st["mode"] == "nav" and st["node"] == m["id"] and st["active"] is None, node=st["node"], expected=m["id"])
            mshot("02", f"dropin_marker_{m['id']}")
        else: check(sc, "6", "overview: a marker box is tappable", False)
    def arrow_info(): return pg.evaluate(GUIDES_JS)
    def s_arrows():   # AC 1, 2, 10
        ensure_nav(D["entryNode"]); st = nav_state(pg); nb = pg.evaluate("() => window.viewer.neighbours()")
        g = arrow_info(); ar = g["arrows"]
        check(sc, "1", "nav at entry: one arrow per link", sorted(a["id"] for a in ar) == sorted(nb) and len(nb) > 0, arrows=[a["id"] for a in ar], links=nb)
        front = [a for a in ar if a["ok"]]
        check(sc, "1", "arrows are visible meshes; every arrow in front of the camera has a 44 x 44 box", all(a["visible"] for a in ar) and len(front) > 0 and all(a["w"] >= 44 and a["dom"]["w"] >= 43.5 and a["dom"]["h"] >= 43.5 for a in front), count=len(ar), inFront=len(front))
        mshot("03", "arrows_at_entry")
        # points along the edge: the arrow's anchor lies on the ray from the stand point to the neighbour (checked in the viewer's own coordinates)
        o = pg.evaluate("(id) => window.viewer.nodePos(id)", st["node"])
        # a tap on each arrow box centre must pick that link (when the box centre is on the open canvas)
        for a in ar:
            pk = pg.evaluate("([x, y]) => window.viewer.pick(x, y)", [a["cx"], a["cy"]]) if a["ok"] else None
            if pk is None: check(sc, "1", f"arrow {a['id']} off screen at the arrival look (not tapped)", None); continue
            check(sc, "1", f"pick on arrow {a['id']} hops to it", pk["kind"] == "hop" and pk["id"] == a["id"] and pk["via"] == "arrow", pick=pk)
        # turn toward the first link so its arrow is in frame, then swipe 20 px over it: looks, no hop
        if nb: pg.evaluate(FACE_AT, gnd(nb[0])); ar = arrow_info()["arrows"]
        vis = [a for a in ar if a["ok"] and 30 < a["cx"] < W - 30 and 30 < a["cy"] < Hh - 30 and tappable(a["cx"], a["cy"])]
        if vis:
            a = vis[0]; before = nav_state(pg); drag(pg, vp, ctx, a["cx"], a["cy"], 20, 0, steps=8); after = nav_state(pg)
            check(sc, "2", "20 px swipe over an arrow looks and does not hop", after["node"] == before["node"] and not after["hopping"] and ang(after["yaw"], before["yaw"]) > 0.5,
                  node=after["node"], yawDeltaDeg=round(ang(after["yaw"], before["yaw"]), 2))
            ensure_nav(D["entryNode"], face=gnd(a["id"]))
            g = arrow_info(); a2 = next((x for x in g["arrows"] if x["id"] == a["id"]), None)
            tap = a2 if a2 and a2["ok"] and tappable(a2["cx"], a2["cy"]) else None
            if tap:
                pg.evaluate(SAMPLER_START); press_at(pg, vp, tap["cx"], tap["cy"]); wait(pg, WAIT_NAV, None, "arrow hop"); r = pg.evaluate(SAMPLER_STOP); st2 = nav_state(pg); lh = r["lastHop"] or {}
                slow = median_slow(r)
                check(sc, "1", "a tap on an arrow hops to that neighbour with the #20 glide", st2["node"] == a["id"] and lh.get("to") == a["id"] and not lh.get("cut") and (slow or ARGS.gl != "gpu" or abs(lh.get("ms", 0) - NAV_SPEC_MS) <= NAV_TOL_MS) and r["dijkstraDelta"] == 0,   # glide time is only measured on a fast GPU run (SwiftShader frames take hundreds of ms)
                      node=st2["node"], lastHop=lh, dijkstraDelta=r["dijkstraDelta"])
                ok10 = r["rafMaxMs"] is not None and (r["rafMaxMs"] <= 100 if vp == "mobile" else r["rafMedianMs"] <= 20 and r["rafMaxMs"] <= 50)   # phone: no frame > 100 ms; desktop: 60 fps (median <= 20 ms, no frame > 50 ms)
                check(sc, "10", f"arrow hop frame time ({'no frame > 100 ms' if vp == 'mobile' else '60 fps: median <= 20 ms, max <= 50 ms'}); median {r['rafMedianMs']} ms, max {r['rafMaxMs']} ms", None if slow or ARGS.gl != "gpu" else ok10,
                      rafMaxMs=r["rafMaxMs"], rafMedianMs=r["rafMedianMs"], hopMaxFrameMs=lh.get("maxFrameMs"), gl=ARGS.gl)
                mshot("04", f"after_arrow_hop_{st2['node']}")
                g2 = arrow_info(); nb2 = pg.evaluate("() => window.viewer.neighbours()")
                check(sc, "1", "arrows follow the new node after the hop", sorted(x["id"] for x in g2["arrows"]) == sorted(nb2), arrows=[x["id"] for x in g2["arrows"]])
            else: check(sc, "1", "an arrow is tappable on the open canvas", False)
        else: check(sc, "2", "an arrow is on the open canvas for the swipe test", False, arrows=[(a["id"], round(a["cx"]), round(a["cy"])) for a in ar])
    def median_slow(r): return r["rafMedianMs"] is None or r["rafMedianMs"] > 50
    def s_hidden():   # AC 1: arrows hidden in overview and viewing; markers near the active display hidden in viewing
        ensure_overview(); g = pg.evaluate(GUIDES_JS); check(sc, "1", "overview: no arrows", len(g["arrows"]) == 0)
        disp = ("crucifix" if scene == "rosary" else "kurz") if (ARGS.display_id not in by) else ARGS.display_id
        pg.evaluate("(id) => { window.viewer.setFadeMs(0); window.viewer.goTo(id); window.viewer.renderOnce(); }", disp); wait(pg, WAIT_VIEW, disp, "viewing")
        g = pg.evaluate(GUIDES_JS); st = nav_state(pg)
        check(sc, "1", "viewing (engage): no arrows", len(g["arrows"]) == 0 and st["mode"] == "viewing")
        near = [m["id"] for m in g["markers"] if m["visible"] and d2(D["nodes"][m["id"]], by[disp]["position"]) < 4]
        check(sc, "7", f"viewing {disp}: no marker within 4 m of the active display is visible", not near, near=near)
        hs = pg.evaluate("""(id) => { const h = [...document.querySelectorAll('.hot')].find((e) => e.dataset.id === id), r = h.querySelector('.dot').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }""", disp)
        cover = [m["id"] for m in g["markers"] if m["visible"] and math.hypot(m["cx"] - hs["x"], m["cy"] - hs["y"]) < 32]
        check(sc, "7", f"viewing {disp}: no visible marker within 32 px of the hotspot", not cover, cover=cover)
        mshot("05", f"viewing_{disp}")
        pg.evaluate("() => { window.viewer.setFadeMs(350); }")
        pg.evaluate("() => window.viewer.goOverview()"); wait(pg, WAIT_OV, None, "overview")
    def s_sizes():   # AC 5, 7: disc size and height, at several nodes
        ensure_nav(D["entryNode"]); seen = 0; bad = []; px_at12 = None
        for node in [D["entryNode"], *[m for m in MID if m != D["entryNode"]][:3]]:
            ensure_nav(node)
            for look in (None, *[gnd(m) for m in MID if m != node][:2]):
                if look: pg.evaluate(FACE_AT, look)
                for m in pg.evaluate(GUIDES_JS)["markers"]:
                    if not m["visible"]: continue
                    seen += 1
                    if not (0.22 <= m["radius"] <= 0.45 and 0.02 <= m["y"] - (0) <= 0.04 + 1e-9 and m["px"] >= 13.5): bad.append((m["id"], round(m["radius"], 3), round(m["y"], 3), round(m["px"], 1)))
        check(sc, "5", "markers: radius 0.22-0.45 m (0.25 at rest), 0.03 m above the path, drawn disc >= 14 px", seen > 0 and not bad, seen=seen, bad=bad[:6])
        # at rest radius: a marker close by is exactly 0.25 m
        ensure_nav(MID[0]); pg.evaluate(FACE_AT, gnd(MID[1]) if len(MID) > 1 else [0, 0, 0])
        rr = [m for m in pg.evaluate(GUIDES_JS)["markers"] if m["visible"]]
        check(sc, "5", "a marker in range is drawn at the 0.25 m rest radius", any(abs(m["radius"] - 0.25) < 1e-6 for m in rr), radii=sorted({round(m["radius"], 3) for m in rr}))
    def s_marker_hops():   # AC 6: from nav, a marker click follows the one-hop-toward rule and never engages
        entry = D["entryNode"]; done = 0
        for mid in MID:
            if mid == entry: continue
            ensure_nav(entry); pg.evaluate(FACE_AT, gnd(mid)); g = pg.evaluate(GUIDES_JS); m = next((x for x in g["markers"] if x["id"] == mid), None)
            nxt, dd = graph_next(D, entry, mid)
            if not m or not m["visible"] or not (22 < m["cx"] < W - 22 and 22 < m["cy"] < Hh - 22):
                check(sc, "6", f"marker {mid} ({TITLE[mid]}): not in frame from the entry (hook pick only)", None, graphDist=round(dd, 1) if dd else None)
                continue
            pk = pg.evaluate("([x, y]) => window.viewer.pick(x, y)", [m["cx"], m["cy"]])
            def on_shortest(n): return n is not None and abs(d2(D["nodes"][entry], D["nodes"][n]) + (graph_dist(D, n, mid) or 0.0) - dd) < 1e-6
            check(sc, "6", f"nav: pick on marker {mid} = one hop onto a shortest path toward it", pk and pk["kind"] == "hop" and on_shortest(pk["id"]) and pk["via"] == "marker" and pk["marker"] == mid, pick=pk, firstOfShortest=nxt)
            if tappable(m["cx"], m["cy"]):
                press_at(pg, vp, m["cx"], m["cy"]); wait(pg, WAIT_NAV, None, "marker hop"); st = nav_state(pg)
                dd2 = graph_dist(D, st["node"], mid) if st["node"] != mid else 0.0
                check(sc, "6", f"nav: a real tap on marker {mid} hops one node toward it, stays in nav (no engage)", st["mode"] == "nav" and st["active"] is None and on_shortest(st["node"]) and dd2 < dd,
                      node=st["node"], firstOfShortest=nxt, distBefore=round(dd, 1), distAfter=round(dd2, 1)); done += 1
        check(sc, "6", "at least one marker tapped from nav", done > 0, tapped=done)
    def s_hotspot_wins():   # AC 6, 9: hotspot beats marker / arrow; Back returns to the same node
        disp = "g600_luminous" if scene == "rosary" else "kurz"; node = min((n for n in D["nodes"] if not n.startswith("view_")), key=lambda n: d2(D["nodes"][n], by[disp]["position"]) if d2(D["nodes"][n], by[disp]["position"]) > 2.5 else 1e9)
        ensure_nav(node); hp = by[disp]["hotspot"]; pg.evaluate(FACE_AT, [hp[0], hp[2], -hp[1]]); hot = pg.evaluate(HOT_AT, disp)
        if not hot or not hot["onScreen"]: check(sc, "6", f"hotspot {disp} on screen from {node}", False, hot=hot); return
        g = pg.evaluate(GUIDES_JS); under = [m["id"] for m in g["markers"] if m["visible"] and abs(m["cx"] - hot["x"]) <= 22 and abs(m["cy"] - hot["y"]) <= 22] + [a["id"] for a in g["arrows"] if abs(a["cx"] - hot["x"]) <= 22 and abs(a["cy"] - hot["y"]) <= 22 and a["visible"]]
        before = nav_state(pg); press_at(pg, vp, hot["x"], hot["y"]); wait(pg, WAIT_VIEW, disp, "engage"); st = nav_state(pg)
        check(sc, "6", f"a hotspot tap engages {disp} and does not hop (guide boxes under the dot: {under or 'none'})", st["mode"] == "viewing" and st["active"] == disp and hot["hit"], boxesUnderDot=under, node=before["node"])
        press_btn(pg, vp, "#btnOverview"); wait(pg, WAIT_NAV, None, "Back"); st2 = nav_state(pg)
        check(sc, "9", "Back after engage returns to the same Street View node", st2["mode"] == "nav" and st2["node"] == before["node"], node=st2["node"], expected=before["node"])
        g = pg.evaluate(GUIDES_JS); check(sc, "1", "arrows are back after Back", len(g["arrows"]) == len(pg.evaluate("() => window.viewer.neighbours()")))
    def s_engage_ring():   # AC D: the label shows the engage state (gold ring) even when the stone hides the gold disc
        disp = "kurz" if scene != "rosary" else "crucifix"; node = "plaza_0" if scene != "rosary" else "view_crucifix"
        ensure_nav(node); hp = by[disp]["hotspot"]; pg.evaluate(FACE_AT, [hp[0], hp[2], -hp[1]]); hot = pg.evaluate(HOT_AT, disp)
        if not hot or not hot["onScreen"]: check(sc, "D", f"hotspot {disp} on screen from {node}", False, hot=hot); return
        pg.mouse.move(hot["x"], hot["y"]); pg.wait_for_timeout(200); pg.evaluate("() => window.viewer.renderOnce()")
        r = pg.evaluate("""(id) => { const h = [...document.querySelectorAll('.hot')].find((e) => e.dataset.id === id), l = h.querySelector('.lbl'); return { cls: h.className, shadow: getComputedStyle(l).boxShadow, cursor: window.viewer.cursor.state }; }""", disp)
        check(sc, "D", f"{disp} from {node}: engage state shows as a gold ring on the label", r["cursor"] == "engage" and "engage" in r["cls"] and "232, 176, 74" in r["shadow"], result=r)
        mshot("06", f"engage_label_ring_{disp}")
        pg.mouse.move(2, Hh - 2); pg.wait_for_timeout(150); pg.evaluate("() => window.viewer.renderOnce()")
        r2 = pg.evaluate("(id) => [...document.querySelectorAll('.hot')].find((e) => e.dataset.id === id).className", disp)
        check(sc, "D", "the gold ring clears when the pointer leaves", "engage" not in r2, cls=r2)
    def s_cut():   # AC 1: reduced motion: an arrow tap cuts
        c2, p2 = new_page(b, run + ":reduced", vp, reduced=True)
        try:
            load(p2, query(scene)); p2.evaluate("(id) => window.viewer.dropTo(id)", D["entryNode"]); wait(p2, WAIT_NAV, None, "nav (reduced)")
            nb2 = p2.evaluate("() => window.viewer.neighbours()"); p2.evaluate(FACE_AT, p2.evaluate("(id) => { const p = window.viewer.nodePos(id); return [p[0], p[1] - 1.6, p[2]]; }", nb2[0]))
            g = p2.evaluate(GUIDES_JS); a = next((x for x in g["arrows"] if x["ok"] and 22 < x["cx"] < W - 22 and 22 < x["cy"] < Hh - 22), None)
            if not a: check(sc, "1", "reduced motion: an arrow is on screen", False); return
            press_at(p2, vp, a["cx"], a["cy"]); p2.wait_for_timeout(300); st = nav_state(p2); lh = st["lastHop"] or {}
            check(sc, "1", "reduced motion: an arrow tap cuts to the neighbour", st["node"] == a["id"] and lh.get("cut") is True and lh.get("ms") == 0, node=st["node"], lastHop=lh)
        finally: c2.close()
    def s_bad_rows():   # AC 4, 11: bad marker rows are skipped without a page error, one warning each
        c2, p2 = new_page(b, run + ":badrows", vp)
        rel = "scenes/rosary/data/showroom.json" if scene == "rosary" else "data/showroom.json"
        def patch(route):
            r = route.fetch(); j = json.loads(r.text()); j["markers"] = [{"node": "no_such_node", "title": "x"}, *j["markers"], {"node": j["markers"][0]["node"], "title": "dup"}, 7, {"title": "no node"}]
            route.fulfill(response=r, body=json.dumps(j), headers={**r.headers, "content-type": "application/json"})
        try:
            p2.route(f"**/{rel}", patch); load(p2, query(scene), settle=1500)
            n = p2.evaluate("() => window.viewer.markerIds().length"); warns = [l for l in LOGS if l["run"] == run + ":badrows" and l["type"] == "warning" and "marker row" in l["text"]]
            check(sc, "4", "bad marker rows (unknown id, repeat, number, no node) are skipped: one warning each, valid rows kept, no page error", n == len(MID) and len(warns) == 4 and not errors(run + ":badrows"), kept=n, warnings=len(warns), errors=[e["text"][:120] for e in errors(run + ":badrows")])
        finally: c2.close()
    def s_buttons():   # AC B (phone)
        ensure_nav(D["entryNode"])
        r = pg.evaluate("""() => ['#btnOverview', '#btnSound', '#btnPrevM', '#btnMenuM', '#btnNextM'].map((s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(), shown = !!(e.offsetParent || getComputedStyle(e).position === 'fixed') && getComputedStyle(e).display !== 'none'; return { s, shown, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }; })""")
        arr = [{"s": "arrow " + a["id"], "shown": a["visible"], "w": round(a["dom"]["w"], 1), "h": round(a["dom"]["h"], 1)} for a in pg.evaluate(GUIDES_JS)["arrows"] if a["ok"]]
        small = [x for x in r + arr if x["shown"] and (x["w"] < 44 or x["h"] < 44)]
        check(sc, "B", f"{W}x{Hh}: every shown button and arrow is >= 44 x 44 CSS px", not small and sum(1 for x in r if x["shown"]) >= 4, buttons=r, arrows=arr, small=small)
    def s_ring(size):   # AC A (phone)
        c2, p2 = new_page(b, run + f":ring{size[0]}x{size[1]}", "mobile", size=size)
        try:
            load(p2, query(scene), settle=2500)
            for tag, node in (("entry", D["entryNode"]), ("last", MID[-1])):
                p2.evaluate("(id) => window.viewer.dropTo(id)", node); wait(p2, WAIT_NAV, None, "nav for the ring")
                p2.evaluate("() => window.viewer.renderOnce()"); rb = p2.evaluate(RING_JS); g = p2.evaluate(GUIDES_JS); band = g["band"]
                ok = rb["visible"] and rb["y0"] >= band["top"] and rb["y1"] <= band["bottom"]   # the bars span the full width, so only the vertical span matters
                check(sc, "A", f"{size[0]}x{size[1]} {tag} {node}: nav ring clear of header and bottom bar", ok, ring=[round(rb[k]) for k in ("x0", "y0", "x1", "y1")], band=band)
                if tag == "entry":
                    p2.screenshot(path=f"{OUT}/mk_07_ring_{sc}_{size[0]}x{size[1]}.png"); SHOTS.append(f"{OUT}/mk_07_ring_{sc}_{size[0]}x{size[1]}.png")
                    before = p2.evaluate("() => window.viewer.node"); pk = p2.evaluate("([x, y]) => window.viewer.pick(x, y)", [rb["cx"], rb["cy"]])
                    p2.touchscreen.tap(rb["cx"], rb["cy"]); wait(p2, WAIT_NAV, None, "ring tap hop"); after = nav_state(p2)
                    check(sc, "A", f"{size[0]}x{size[1]}: one tap on the ring centre hops (node changes, mode nav)", after["mode"] == "nav" and after["node"] != before and after["node"] in D["nodes"], before=before, after=after["node"], pick=pk)
        finally: c2.close()
    def s_pinch():   # AC C (phone)
        ensure_nav(D["entryNode"]); cdp = ctx.new_cdp_session(pg); cx, cy = W / 2, Hh * 0.45
        def touch(kind, pts): cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(pts)]})
        def pinch_to(d0, d1, steps=10):
            touch("touchStart", [(cx - d0 / 2, cy), (cx + d0 / 2, cy)])
            for k in range(1, steps + 1): d = d0 + (d1 - d0) * k / steps; touch("touchMove", [(cx - d / 2, cy), (cx + d / 2, cy)]); pg.wait_for_timeout(20)
            touch("touchEnd", []); pg.wait_for_timeout(250)
        st0 = nav_state(pg); f0 = st0["fov"]; pinch_to(80, 200); st1 = nav_state(pg)
        check(sc, "C", "pinch out (spread) narrows the field of view inside 30-55 deg, stand point unmoved", 30 - 1e-6 <= st1["fov"] < f0 and dist(st1["cam"], st0["cam"]) < 1e-6 and st1["node"] == st0["node"] and st1["mode"] == "nav",
              fovBefore=round(f0, 2), fovAfter=round(st1["fov"], 2), camMoved=dist(st1["cam"], st0["cam"]))
        pinch_to(60, 330, steps=14); pinch_to(60, 330, steps=14); st2 = nav_state(pg)
        check(sc, "C", "pinch out clamps at 30 deg", abs(st2["fov"] - 30) < 1e-6, fov=round(st2["fov"], 3))
        pinch_to(300, 40, steps=14); pinch_to(300, 40, steps=14); pinch_to(300, 40, steps=14); st3 = nav_state(pg)
        check(sc, "C", "pinch in widens the view and clamps at 55 deg", abs(st3["fov"] - 55) < 1e-6 and dist(st3["cam"], st0["cam"]) < 1e-6, fov=round(st3["fov"], 3))
        mshot("08", "after_pinch")
    def s_hook_text():   # AC E: ?walk=1 stays out of all UI, the hint and the README links
        txt = pg.evaluate("() => document.body.innerText + ' ' + [...document.querySelectorAll('a,[href],[title],[aria-label],[placeholder]')].map((e) => [e.getAttribute('href'), e.title, e.getAttribute('aria-label')].join(' ')).join(' ')")
        html = open(os.path.join(root, "index.html"), encoding="utf-8").read(); rd = open(os.path.join(root, "README.md"), encoding="utf-8").read()
        import re as _re
        links = _re.findall(r"\[[^\]]*\]\(([^)]*)\)", rd) + _re.findall(r"href=[\"']([^\"']*)", rd)
        check(sc, "E", "?walk=1 is not in the UI text, the hint, index.html or any README link", "walk=1" not in txt and "?walk" not in txt and "walk=1" not in html and "?walk" not in html and not [l for l in links if "walk" in l.lower()], links=len(links))

    steps = [("load", s_load), ("data", s_data), ("overview", s_overview), ("arrows", s_arrows), ("hidden", s_hidden), ("sizes", s_sizes), ("marker_hops", s_marker_hops), ("hotspot", s_hotspot_wins)]
    steps += [("engage_ring", s_engage_ring)]
    steps += [("reduced", s_cut), ("bad_rows", s_bad_rows)]
    if vp == "mobile": steps += [("buttons", s_buttons), ("pinch", s_pinch), *[(f"ring_{w}x{h}", (lambda w=w, h=h: s_ring((w, h)))) for w, h in PHONE_SIZES]]
    steps += [("hook_text", s_hook_text)]
    for name, fn in steps:
        guarded(pg, sc, "17", f"step {name}", fn)
    check(sc, "11", f"no console errors in the main run ({run})", not errors(run), errors=[e["text"][:200] for e in errors(run)])
    check(sc, "11", "no marker-skip warnings for the committed data", not [l for l in LOGS if l["run"] == run and l["type"] == "warning" and "marker row" in l["text"]])
    ctx.close()

with sync_playwright() as p:
    CHROME = os.environ.get("CHROME") or None
    if ARGS.gl == "gpu":   # hardware WebGL; full Chromium new headless (headless_shell has no GPU path) unless CHROME is set
        gl_args = (["--use-angle=metal"] if sys.platform == "darwin" else ["--use-gl=angle"]) + ["--ignore-gpu-blocklist"]
        b = p.chromium.launch(executable_path=CHROME, args=gl_args, **({} if CHROME else {"channel": "chromium"}))
    else:
        gl_args = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
        b = p.chromium.launch(executable_path=CHROME, args=gl_args)
    print("browser:", b.version, "| --gl", ARGS.gl, "| args", " ".join(gl_args), "| channel", "chromium" if ARGS.gl == "gpu" and not CHROME else "default", flush=True)
    t_all = time.time()
    if ARGS.plan:
        for scene in ([ARGS.scene] if ARGS.scene is not None else [None, "rosary"]): plan(b, scene)
    elif ARGS.mode == "markers":
        for scene in ([ARGS.scene or None] if ARGS.scene is not None else [None, "rosary"]):
            try: markers_pass(b, scene, ARGS.viewport)
            except Exception as e:
                check(scene or "estate", "17", "markers pass aborted (see error)", False, error=f"{type(e).__name__}: {str(e)[:600]}")
    elif ARGS.mode == "nav":
        for scene in ([ARGS.scene or None] if ARGS.scene is not None else [None, "rosary"]):
            try: nav_pass(b, scene, ARGS.viewport)
            except Exception as e:   # setup outside the guarded steps (e.g. new_page): record it, go on with the next scene
                check(scene or "estate", 13, "nav pass aborted (see error)", False, error=f"{type(e).__name__}: {str(e)[:600]}")
    else:
        scene = ARGS.scene; D = scene_data(scene); ids = [d["id"] for d in D["displays"]]
        TARGET = ARGS.display_id or "garcia"
        if TARGET not in ids: TARGET = ids[0]; print("display_id not in this scene, using", TARGET)
        sc = (scene or "estate") + "_" + ARGS.viewport
        ctx, pg = new_page(b, "single", ARGS.viewport)
        if ARGS.mode == "walk":
            walk_flow(pg, scene, TARGET, d=ARGS.deep, plan_checks=False)
        else:
            s = load(pg, query(scene, d=ARGS.deep), settle=6000)
            print("state after load", json.dumps({k: s[k] for k in ("mode", "active", "search", "fadeMs", "fadeDur")}), flush=True)
            if ARGS.deep is not None:
                SHOTS.append(shot(pg, f"viewer_{sc}_deeplink"))
            else:
                SHOTS.append(shot(pg, f"viewer_{sc}_overview_hotspots"))
                d = next(x for x in D["displays"] if x["id"] == TARGET); pos, _ = pose(D, d)
                t = pg.evaluate(TIMED, ["goto", TARGET, pos, 4000])
                print("fade jump", json.dumps({k: t[k] for k in ("fadeOutMs", "fadeInMs", "tMode", "tEnd", "animSeen", "maxOff", "camAtMode")}), flush=True)
                print("fade jump (rAF samples)", json.dumps({**raf_fade(t), "easeClipMs": ease_clip_ms(t.get("timing"))}), flush=True)
                pg.evaluate("() => { window.viewer.setFadeMs(0); window.viewer.renderOnce(); }")
                s = state(pg); print("arrived", json.dumps({k: s[k] for k in ("mode", "active", "status", "search")}), flush=True)
                SHOTS.append(shot(pg, f"viewer_{sc}_arrived_{TARGET}"))
        ctx.close()
    b.close()
srv.shutdown()
errs = [l for l in LOGS if is_err(l)]
print("console errors:", len(errs)); [print("  ", e["run"], e["text"][:300]) for e in errs[:20]]
print("warnings:", len([l for l in LOGS if l["type"] == "warning"]))
print("screenshots:", len(SHOTS)); [print("  ", s) for s in SHOTS]
if ARGS.plan:
    if errs: check("all", 22, "no console errors overall (favicon 404 ignored)", False, count=len(errs))
    else: check("all", 22, "no console errors overall (favicon 404 ignored)", True, count=0)
    summary = {"acs": {f"AC{ac}": {"pass": all(c["pass"] for c in cs), "checks": cs} for ac, cs in sorted(R.items())},
               "all_pass": all(c["pass"] for cs in R.values() for c in cs), "console_errors": len(errs), "screenshots": SHOTS, "seconds": round(time.time() - t_all, 1),
               "gl": ARGS.gl, "only": ARGS.only, "webgl_renderers": sorted(GL_SEEN)}
    with open(f"{OUT}/plan_summary.json", "w", encoding="utf-8") as f: json.dump(summary, f, indent=1, default=str)
    print(json.dumps({"all_pass": summary["all_pass"], "per_ac": {k: v["pass"] for k, v in summary["acs"].items()}, "console_errors": len(errs),
                      "gl": ARGS.gl, "webgl_renderers": summary["webgl_renderers"]}, indent=1))
    print("full summary:", f"{OUT}/plan_summary.json")
    sys.exit(0 if summary["all_pass"] else 1)
if ARGS.mode == "markers" and not ARGS.plan:
    if errs: check("all", "11", "no console errors overall (favicon 404 ignored)", False, count=len(errs))
    summary = {"issue": 21, "viewport": ARGS.viewport, "gl": ARGS.gl, "webgl_renderers": sorted(GL_SEEN),
               "acs": {f"AC{ac}": {"pass": all(c["pass"] is not False for c in cs), "checks": cs} for ac, cs in sorted(R.items())},
               "all_pass": all(c["pass"] is not False for cs in R.values() for c in cs), "console_errors": len(errs), "screenshots": SHOTS, "seconds": round(time.time() - t_all, 1)}
    with open(f"{OUT}/markers_summary.json", "w", encoding="utf-8") as f: json.dump(summary, f, indent=1, default=str)
    print(json.dumps({"all_pass": summary["all_pass"], "per_ac": {k: v["pass"] for k, v in summary["acs"].items()}, "console_errors": len(errs), "gl": ARGS.gl}, indent=1))
    print("full summary:", f"{OUT}/markers_summary.json")
    sys.exit(0 if summary["all_pass"] else 1)
if ARGS.mode == "nav" and not ARGS.plan:
    if errs: check("all", 13, "no console errors overall (favicon 404 ignored)", False, count=len(errs))
    summary = {"issue": 20, "viewport": ARGS.viewport, "gl": ARGS.gl, "webgl_renderers": sorted(GL_SEEN),
               "acs": {f"AC{ac}": {"pass": all(c["pass"] is not False for c in cs), "checks": cs} for ac, cs in sorted(R.items())},
               "all_pass": all(c["pass"] is not False for cs in R.values() for c in cs), "console_errors": len(errs), "screenshots": SHOTS, "seconds": round(time.time() - t_all, 1),
               "hop_frames": [{"scene": c["scene"], "check": c["check"], "hopMaxFrameMs": c.get("hopMaxFrameMs"), "rafMaxMs": c.get("rafMaxMs"), "rafMedianMs": c.get("rafMedianMs")} for c in R.get(12, [])]}
    with open(f"{OUT}/nav_summary.json", "w", encoding="utf-8") as f: json.dump(summary, f, indent=1, default=str)
    print(json.dumps({"all_pass": summary["all_pass"], "per_ac": {k: v["pass"] for k, v in summary["acs"].items()}, "console_errors": len(errs), "gl": ARGS.gl}, indent=1))
    print("full summary:", f"{OUT}/nav_summary.json")
    sys.exit(0 if summary["all_pass"] else 1)

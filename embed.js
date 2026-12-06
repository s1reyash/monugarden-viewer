/* MonuGarden embed loader: https://monugarden.com/embed.js
 *
 * One line on the organization's page:
 *   <script src="https://monugarden.com/embed.js" data-org="mg_xxxxxxxxxxxx" async></script>
 * The garden appears where the line sits. To place it somewhere else, put
 *   <div data-monugarden="mg_xxxxxxxxxxxx"></div>
 * where it should go and the script line anywhere on the page (one script line serves any number of gardens).
 *
 * Optional attributes (on the script or the div):
 *   data-height  CSS height, e.g. "640px" (default: 16:9, at least 420px, at most 85% of the screen)
 *   data-load    "visible" (start when scrolled into view) or "tap" (start on a tap). Default: visible on
 *                computers, tap on phones, on Save-Data and on low-memory devices.
 *   data-display open on one display, e.g. "mercer"
 *   data-scene   "rosary" for the rosary garden
 *   data-sound   "off" keeps the garden silent
 *
 * Speed: this file is small and does no work until the garden is near the screen. Until then the host page
 * shows only a picture. The 3D garden runs in its own frame from monugarden.com, so it never blocks the
 * host page, and on phones nothing heavy loads until the visitor taps.
 */
(function () {
  'use strict';
  var me = document.currentScript;
  var base;
  try { base = new URL(me && me.src ? me.src : 'https://monugarden.com/embed.js').origin; } catch (e) { base = 'https://monugarden.com'; }
  var ID = /^mg_[a-z0-9]{12,32}$/;
  var DISPLAY = /^[a-z0-9_]{1,64}$/;

  function css() {
    if (document.getElementById('mg-embed-css')) return;
    var s = document.createElement('style');
    s.id = 'mg-embed-css';
    s.textContent =
      '.mg-embed{position:relative;width:100%;aspect-ratio:16/9;min-height:420px;max-height:85vh;border-radius:14px;overflow:hidden;background:#dfe7e2 center/cover no-repeat;box-shadow:0 6px 24px rgba(0,0,0,.18)}' +
      '.mg-embed iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block}' +
      '.mg-embed .mg-go{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;width:100%;border:0;cursor:pointer;color:#fff;font:600 17px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;background:linear-gradient(rgba(15,26,20,.05),rgba(15,26,20,.55));text-shadow:0 1px 4px rgba(0,0,0,.6)}' +
      '.mg-embed .mg-go span{display:inline-flex;align-items:center;gap:10px;padding:13px 22px;border-radius:999px;background:#e8b04a;color:#16301f;text-shadow:none;box-shadow:0 4px 16px rgba(0,0,0,.3)}' +
      '.mg-embed .mg-go small{font-weight:400;font-size:13px;opacity:.9}' +
      '.mg-embed .mg-go:focus-visible span{outline:3px solid #fff;outline-offset:3px}';
    (document.head || document.documentElement).appendChild(s);
  }

  function lowEnd() {
    var c = navigator.connection;
    if (c && c.saveData) return true;
    if (navigator.deviceMemory && navigator.deviceMemory <= 4) return true;
    var coarse = window.matchMedia && matchMedia('(hover: none), (pointer: coarse)').matches;
    return coarse || window.innerWidth <= 700;
  }

  function attr(a, b, name) {
    return (a && a.getAttribute(name)) || (b && b.getAttribute(name)) || '';
  }

  // The cover picture loads only when the garden is near the screen, at the size the box needs.
  function poster(box) {
    var set = function () {
      var w = (box.clientWidth || 800) * (window.devicePixelRatio || 1);
      box.style.backgroundImage = 'url("' + base + '/get-started/media/garden-walk-golden-' + (w > 900 ? '1200' : '800') + '.webp")';
    };
    if (!('IntersectionObserver' in window)) return set();
    var io = new IntersectionObserver(function (es) {
      for (var i = 0; i < es.length; i++) if (es[i].isIntersecting) { io.disconnect(); set(); return; }
    }, { rootMargin: '600px 0px' });
    io.observe(box);
  }

  function mount(box, org, opts) {
    if (box.getAttribute('data-mg-ready')) return;
    box.setAttribute('data-mg-ready', '1');
    css();
    box.classList.add('mg-embed');
    if (opts.height) { box.style.aspectRatio = 'auto'; box.style.minHeight = '0'; box.style.maxHeight = 'none'; box.style.height = opts.height; }
    poster(box);

    var q = 'org=' + encodeURIComponent(org);
    if (DISPLAY.test(opts.display)) q += '&d=' + encodeURIComponent(opts.display);
    if (opts.scene === 'rosary') q += '&scene=rosary';
    if (opts.sound === 'off') q += '&nosound';
    var src = base + '/embed/v/?' + q;

    var go = document.createElement('button');
    go.type = 'button';
    go.className = 'mg-go';
    go.setAttribute('aria-label', 'Open the 3D memorial garden');
    var pill = document.createElement('span');
    pill.textContent = '▶  Walk the memorial garden';
    var note = document.createElement('small');
    note.textContent = 'Interactive 3D garden';
    go.appendChild(pill);
    go.appendChild(note);
    box.appendChild(go);

    var started = false;
    function start() {
      if (started) return;
      started = true;
      var f = document.createElement('iframe');
      f.src = src;
      f.title = 'Interactive memorial garden';
      f.setAttribute('allow', 'fullscreen; autoplay');
      f.setAttribute('allowfullscreen', '');
      f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      box.appendChild(f);
      f.addEventListener('load', function () { if (go.parentNode) go.parentNode.removeChild(go); });
      go.setAttribute('aria-hidden', 'true');
      go.tabIndex = -1;
    }
    go.addEventListener('click', start);

    var mode = opts.load === 'tap' || opts.load === 'visible' ? opts.load : lowEnd() ? 'tap' : 'visible';
    if (mode === 'tap' || !('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (es) {
      for (var i = 0; i < es.length; i++) if (es[i].isIntersecting) { io.disconnect(); start(); return; }
    }, { rootMargin: '200px 0px' });
    io.observe(box);
  }

  function optsFrom(a, b) {
    return { height: attr(a, b, 'data-height'), load: attr(a, b, 'data-load'), display: attr(a, b, 'data-display'), scene: attr(a, b, 'data-scene'), sound: attr(a, b, 'data-sound') };
  }

  function run() {
    var boxes = document.querySelectorAll('[data-monugarden]');
    for (var i = 0; i < boxes.length; i++) {
      var id = boxes[i].getAttribute('data-monugarden');
      if (ID.test(id)) mount(boxes[i], id, optsFrom(boxes[i], null));
    }
    var org = me && me.getAttribute('data-org');
    // the garden goes where the script line sits (not in <head>; use the div form there)
    if (org && ID.test(org) && me.parentNode && me.parentNode !== document.head && !me.getAttribute('data-mg-done')) {
      me.setAttribute('data-mg-done', '1');
      var box = document.createElement('div');
      me.parentNode.insertBefore(box, me);
      mount(box, org, optsFrom(me, null));
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();

// Gift Shop in the garden: a "Gift shop" button in the header (on phones, at the top of the Displays menu) and a shop panel over the garden.
// Loaded by main.js only after the garden is on screen, and only when /api/shop/catalog says the shop is on
// (MG_SHOP_MODE browse, preview or test). Works the same in the embedded garden (/embed/v/?org=...).
// The Accessory store (/api/shop/accessories, MG_ACCESSORY_MODE preview) uses the same panel with ACCESSORIES
// options: its own button and dialog, demo prices, never a cart or checkout.
// In the estate garden each store is also a walk-in building (shops3d.js): main.js passes hooks.go, so the button walks
// you in, and calls the returned showItem(id) when an item on a shelf is tapped (a small card: name, price, note and,
// in preview, the Grand Opening note). The list panel is still one tap away ("See all items", or the button once inside).
//   browse:  items with "See it on The Monument Store" links, no prices, no cart.
//   preview: demo. Items with prices; tapping one says purchasing opens after the Grand Opening in January. No cart, no checkout.
//   test:    prices, a cart and Stripe TEST checkout in a new tab (Stripe pages can't run inside a frame).
// Prices always come from the server (catalog and checkout); this page sends only product ids and quantities.
// All text is set with textContent (no HTML from data). No pictures load from other sites.

const SVG = 'http://www.w3.org/2000/svg';
const el = (tag, props = {}, kids = []) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') n.textContent = v;
    else if (k === 'class') n.className = v;
    else if (k in n && typeof v !== 'string') n[k] = v;
    else n.setAttribute(k, v);
  }
  for (const c of kids) if (c) n.append(c);
  return n;
};

// one simple line drawing per category (made here; no product photos)
const ICONS = {
  flowers: 'M24 30v12M24 36c-5 0-8-3-9-6 4 0 7 2 9 6zm0 0c5 0 8-3 9-6-4 0-7 2-9 6zM24 30c-5 0-8-4-8-10 3 1 5 3 6 5 0-4 1-7 2-9 1 2 2 5 2 9 1-2 3-4 6-5 0 6-3 10-8 10z',
  medallions: 'M24 8a16 16 0 1 0 0 32a16 16 0 1 0 0-32zm0 4a12 12 0 1 1 0 24a12 12 0 1 1 0-24zM24 15v18M18 21h12',
  ceramic_photos: 'M24 7c9 0 14 8 14 17s-5 17-14 17-14-8-14-17S15 7 24 7zm0 4c-6 0-10 6-10 13s4 13 10 13 10-6 10-13-4-13-10-13zM24 18a4 4 0 1 1 0 8a4 4 0 1 1 0-8zM17 33c2-4 4-5 7-5s5 1 7 5',
  metalcraft: 'M17 8h14M19 8c0 6-4 8-4 15 0 6 4 9 4 13h10c0-4 4-7 4-13 0-7-4-9-4-15M17 40h14M19 36h10',
  urns: 'M20 7h8v4h-8zM18 11h12M17 11c-4 4-6 9-6 14 0 7 5 11 7 12h12c2-1 7-5 7-12 0-5-2-10-6-14M18 37v4h12v-4',
  // accessory store
  care: 'M14 22h12v18H14zM17 22v-6h6v6M18 16v-4h4M30 26h6M30 30h7M30 34h6M28 26l-2 2M28 34l-2-2',
  lights: 'M24 6c-3 4-4 6-4 8a4 4 0 0 0 8 0c0-2-1-4-4-8zM18 20h12v14H18zM16 34h16M24 34v8M20 42h8M14 14l3 2M34 14l-3 2',
  vase_fittings: 'M17 10h14l-3 26h-8zM16 10h16M21 36v4h6v-4M24 6v4M20 18h8',
  seasonal: 'M14 8v34M14 10h20l-5 6 5 6H14M24 34c3-2 6-2 8 0M28 30v6',
  keepsakes: 'M24 40C13 32 8 26 8 19a8 8 0 0 1 16-3 8 8 0 0 1 16 3c0 7-5 13-16 21zM24 22v8M20 26h8',
};
const icon = (cat) => {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 48 48'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'ic');
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', ICONS[cat] || ICONS.medallions); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '2'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
  s.append(p); return s;
};

/** Pure: cents -> "$1,234.50". */
export function money(cents) {
  return '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Pure: a TMS link is used only when it is https://www.themonumentstore.com/products/... (else no link). */
export function safeTmsUrl(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && x.host === 'www.themonumentstore.com' && x.pathname.startsWith('/products/') ? x.href : ''; } catch { return ''; }
}

/** Pure: cart Map(id -> qty) -> { items: [{id, qty}], count, cents } using catalog prices (display only). */
export function cartSummary(cart, products) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const items = []; let count = 0, cents = 0;
  for (const [id, qty] of cart) {
    const p = byId.get(id); if (!p || !(qty > 0)) continue;
    items.push({ id, qty }); count += qty; cents += (p.cents || 0) * qty;
  }
  return { items, count, cents };
}

const CSS = `
#menuShop{display:none}
#menuShop h2{margin:0 0 6px;font-size:15px}
#menuShop .row{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}
#menuShop .btn{flex:1 1 140px;min-height:44px;background:#16301f;color:#fff;box-shadow:none}
@media (max-width:700px){#bar .shopBtn{display:none}#menuShop{display:block}}
.mgshop{border:0;border-radius:18px;padding:0;width:min(760px,calc(100vw - 24px));height:min(680px,calc(100dvh - 24px));overflow:hidden;box-shadow:0 12px 40px #0006;color:#16301f;background:#fbfaf6;font:15px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif}
.mgshop[open]{display:flex;flex-direction:column}
.mgshop::backdrop{background:#0b120e99}
.mgshop .hd{padding:16px 18px 10px;border-bottom:1px solid #e3e8e4;flex:none}
.mgshop h2{margin:0 44px 2px 0;font-size:20px;letter-spacing:.2px}
.mgshop .sub{margin:0;font-size:13px;color:#4a5a50}
.mgshop .badge{display:inline-block;margin:6px 0 0;padding:2px 9px;border-radius:999px;background:#16301f;color:#f3efe2;font-size:11.5px;font-weight:600;letter-spacing:.3px}
.mgshop .x{position:absolute;top:10px;right:10px;min-width:40px;min-height:40px;padding:0;box-shadow:none}
.mgshop .tabs{display:flex;gap:6px;overflow-x:auto;padding:10px 18px 2px;flex:none;scrollbar-width:none}
.mgshop .tabs::-webkit-scrollbar{display:none}
.mgshop .tab{flex:none;border:1px solid #c9d3cc;background:#fff;color:#16301f;border-radius:999px;padding:7px 13px;font:600 13px system-ui,sans-serif;cursor:pointer;min-height:36px}
.mgshop .tab[aria-pressed=true]{background:#16301f;border-color:#16301f;color:#fff}
.mgshop .body{flex:1;overflow:auto;padding:10px 18px 14px;-webkit-overflow-scrolling:touch}
.mgshop .blurb{margin:2px 0 10px;font-size:13px;color:#4a5a50}
.mgshop .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;list-style:none;margin:0;padding:0}
.mgshop .card{display:flex;flex-direction:column;background:#fff;border:1px solid #e3e8e4;border-radius:14px;padding:12px;gap:6px;min-width:0}
.mgshop .art{height:74px;border-radius:10px;display:flex;align-items:center;justify-content:center;color:#16301f;background:linear-gradient(135deg,#f3ecd8,#e7efe9)}
.mgshop .ic{width:44px;height:44px}
.mgshop .card b{font-size:14.5px;line-height:1.25}
.mgshop .card small{font-size:12.5px;color:#4a5a50}
.mgshop .meta{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto;padding-top:4px}
.mgshop .price{font-weight:700;font-size:15px}
.mgshop .add{min-height:40px;padding:8px 16px}
.mgshop .qty{display:flex;align-items:center;gap:4px}
.mgshop .qty button{width:36px;height:36px;border-radius:50%;border:1px solid #c9d3cc;background:#fff;color:#16301f;font:700 17px system-ui,sans-serif;cursor:pointer;padding:0}
.mgshop .qty span{min-width:22px;text-align:center;font-weight:700}
.mgshop a.tms{font-size:13px;font-weight:600;color:#16301f}
.mgshop .more{margin:12px 0 0;font-size:13px}
.mgshop .ft{flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 18px calc(12px + env(safe-area-inset-bottom));border-top:1px solid #e3e8e4;background:#fff}
.mgshop .ft .sum{font-size:14px}.mgshop .ft .sum b{font-size:16px}
.mgshop .ft small{display:block;font-size:12px;color:#4a5a50}
.mgshop .ft .btn{min-height:46px;padding:10px 22px;font-size:15px}
.mgshop .msg{font-size:13px;margin:0;color:#a02b1c}.mgshop .msg.ok{color:#16301f}.mgshop .msg:empty{display:none}
.mgshop .btn.ask{background:#e8b04a;color:#16301f}
.mgshop :focus-visible{outline:2px solid #e8b04a;outline-offset:2px}
@media (max-width:700px){.mgshop{width:100vw;max-width:100vw;height:100dvh;max-height:100dvh;border-radius:0}.mgshop .grid{grid-template-columns:1fr 1fr;gap:8px}.mgshop .card{padding:10px}.mgshop .art{height:58px}.mgshop .ic{width:36px;height:36px}.mgshop .meta{flex-wrap:wrap}}
@media (max-width:360px){.mgshop .grid{grid-template-columns:1fr}}
.photo .shopBtn{display:none}
.mgshop .card.soonable{cursor:pointer}
.mgshop .soon{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:16px;background:#0b120e8c;z-index:2}
.mgshop .soon[hidden]{display:none}
.mgshop .soon .box{width:min(360px,100%);background:#fbfaf6;border-radius:16px;padding:20px 18px 16px;box-shadow:0 10px 30px #0005;text-align:center}
.mgshop .soon h3{margin:0 0 6px;font-size:18px}.mgshop .soon p{margin:6px 0;font-size:14.5px}.mgshop .soon .item{color:#4a5a50;font-size:13.5px}
.mgshop .soon .row{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;align-items:center;margin-top:14px}
.mgshop .soon .row .btn{min-height:44px;padding:9px 24px}
.mgitem{border:0;border-radius:18px;padding:0;width:min(380px,calc(100vw - 24px));box-shadow:0 12px 40px #0006;color:#16301f;background:#fbfaf6;font:15px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif}
.mgitem::backdrop{background:#0b120e66}
.mgitem .in{position:relative;padding:18px 18px calc(16px + env(safe-area-inset-bottom))}
.mgitem .x{position:absolute;top:8px;right:8px;min-width:40px;min-height:40px;padding:0;box-shadow:none}
.mgitem .kicker{margin:0 44px 4px 0;font-size:12px;font-weight:600;letter-spacing:.4px;text-transform:uppercase;color:#4a5a50}
.mgitem h3{margin:0 44px 2px 0;font-size:19px;line-height:1.25}
.mgitem .price{margin:4px 0 0;font-size:17px;font-weight:700}
.mgitem .note{margin:6px 0 0;font-size:14px;color:#4a5a50}
.mgitem .soonbox{margin:14px 0 0;padding:12px 14px;border-radius:12px;background:#f3ecd8}
.mgitem .soonbox b{display:block;font-size:15px}.mgitem .soonbox p{margin:4px 0 0;font-size:14px}
.mgitem .row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:14px}
.mgitem .row .btn{min-height:44px;padding:9px 20px}
.mgitem .btn.ask{background:#e8b04a;color:#16301f}
.mgitem a.tms{font-size:13px;font-weight:600;color:#16301f}
.mgitem :focus-visible{outline:2px solid #e8b04a;outline-offset:2px}
.photo .mgitem{display:none}
`;

// What makes each store's panel its own (button, dialog ids, words). The gift shop is the default.
export const GIFT_SHOP = {
  key: 'shop', full: '🎁 Gift shop', name: 'Gift Shop',
  tip: 'Gift Shop: flowers, medallions, ceramic photos, metalcraft and urns',
  sub: 'Flowers, medallions, ceramic photos, metalcraft and urns for the memorial.',
};
export const ACCESSORIES = {
  key: 'acc', full: '🕯️ Accessories', name: 'Accessories', demoOnly: true,
  tip: 'Accessories: wall and upright vases, memorial lights, keepsakes, flags and fittings, and more urns',
  sub: 'Wall and upright vases, memorial lights, keepsakes, flags and fittings, and more urns.',
};

/** Called by main.js with a catalog (/api/shop/catalog or /api/shop/accessories), the page's query and the store's options.
 *  hooks.go(): walk into the store's building; returns false when there is none or you are already inside (then the list opens).
 *  Returns { showItem(id), openList() } for the building's shelves, or null when the store is not set up. */
export function setupShop(cat, Q, opt = GIFT_SHOP, hooks = {}) {
  const K = opt.key;
  if (!cat || !Array.isArray(cat.products) || !Array.isArray(cat.categories) || document.getElementById(K + 'Btn')) return;
  if (opt.demoOnly && cat.mode !== 'preview') return;   // the accessory store is a demo: prices and the January note only
  const priced = cat.mode === 'test' || cat.mode === 'preview';
  const checkout = cat.mode === 'test';
  const preview = priced && !checkout;   // demo: prices, and a tap explains when buying opens
  const SOON = 'Purchasing opens after our Grand Opening in January.';
  const org = Q.get('org') || '';
  if (!document.getElementById('shopCss')) document.head.append(el('style', { id: 'shopCss', text: CSS }));

  const btn = el('button', { id: K + 'Btn', class: 'btn ghost shopBtn', type: 'button', title: opt.tip, 'aria-haspopup': 'dialog' },
    [el('span', { class: 'full', text: opt.full })]);
  const actions = document.querySelector('#bar .actions');
  if (!actions) return;
  actions.insertBefore(btn, document.getElementById('btnSound') || null);
  // phones: the header is too narrow for the shop buttons, so they live at the top of the Displays menu instead
  const menu = document.getElementById('menu');
  let menuShop = document.getElementById('menuShop');
  if (menu && !menuShop) {
    menuShop = el('div', { id: 'menuShop' }, [el('h2', { text: 'Shop' }), el('div', { class: 'row' })]);
    menu.prepend(menuShop);
  }
  const mbtn = menuShop ? el('button', { id: K + 'MenuBtn', class: 'btn', type: 'button', text: opt.full, 'aria-haspopup': 'dialog' }) : null;
  if (mbtn) menuShop.querySelector('.row').append(mbtn);

  const cart = new Map();
  let tab = 'all';
  const close = el('button', { class: 'btn ghost x', type: 'button', 'aria-label': 'Close ' + opt.name, text: '✕' });
  const head = el('div', { class: 'hd' }, [
    el('h2', { id: K + 'Title', text: cat.name || opt.name }),
    el('p', { class: 'sub', text: opt.sub }),
    checkout ? el('span', { class: 'badge', text: 'TEST MODE · test cards only, no real money' })
      : preview ? el('span', { class: 'badge', text: SOON }) : null,
  ]);
  const tabs = el('div', { class: 'tabs', role: 'toolbar', 'aria-label': 'Categories' });
  const body = el('div', { class: 'body' });
  const msg = el('p', { class: 'msg', role: 'status' });
  const sum = el('div', { class: 'sum' });
  const go = el('button', { class: 'btn ask', type: 'button', text: 'Checkout' });
  const foot = checkout ? el('div', { class: 'ft' }, [el('div', {}, [sum, msg]), go]) : null;
  // preview: the "Coming in January" popup over the shop (one, reused for every item)
  const soonItem = el('p', { class: 'item' });
  const soonLink = el('a', { class: 'tms', target: '_blank', rel: 'noopener', text: 'See it on The Monument Store ↗' });
  const soonOk = el('button', { class: 'btn ask', type: 'button', text: 'OK' });
  const soonBox = el('div', { class: 'box', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': K + 'SoonTitle', 'aria-describedby': K + 'SoonText' }, [
    el('h3', { id: K + 'SoonTitle', text: 'Coming in January' }), el('p', { id: K + 'SoonText', text: SOON }), soonItem,
    el('div', { class: 'row' }, [soonOk, soonLink]),
  ]);
  const soon = el('div', { class: 'soon', hidden: true }, [soonBox]);
  let soonFrom = null;
  const closeSoon = () => { if (soon.hidden) return; soon.hidden = true; if (soonFrom && soonFrom.isConnected) soonFrom.focus(); soonFrom = null; };
  const openSoon = (p, from) => {
    soonItem.textContent = p.name + ' · ' + money(p.cents);
    const href = safeTmsUrl(p.tmsUrl);
    if (href) { soonLink.href = href; soonLink.hidden = false; } else { soonLink.removeAttribute('href'); soonLink.hidden = true; }
    soonFrom = from || null; soon.hidden = false; soonOk.focus();
  };
  soonOk.onclick = closeSoon;
  soon.addEventListener('click', (e) => { if (e.target === soon) closeSoon(); });
  const dlg = el('dialog', { id: K + 'Dlg', class: 'mgshop', 'aria-labelledby': K + 'Title' }, [close, head, tabs, body, foot, preview ? soon : null]);
  document.body.append(dlg);
  dlg.addEventListener('keydown', (e) => e.stopPropagation());   // arrows / P / W A S D stay in the shop, not the garden
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('cancel', (e) => { if (!soon.hidden) { e.preventDefault(); closeSoon(); } });   // Esc closes the popup first
  dlg.addEventListener('close', () => { soon.hidden = true; soonFrom = null; });
  close.onclick = () => dlg.close();

  const tabBtns = [['all', 'All'], ...cat.categories.map((c) => [c.id, c.name])].map(([id, name]) => {
    const b = el('button', { class: 'tab', type: 'button', text: name, 'aria-pressed': String(id === tab) });
    b.onclick = () => { tab = id; for (const x of tabBtns) x.b.setAttribute('aria-pressed', String(x.id === id)); render(); body.scrollTop = 0; };
    tabs.append(b); return { id, b };
  });

  function qtyControl(p) {
    const q = cart.get(p.id) || 0;
    if (!q) {
      const add = el('button', { class: 'btn ask add', type: 'button', text: 'Add', 'aria-label': 'Add ' + p.name + ' to your order' });
      add.onclick = () => { cart.set(p.id, 1); update(p.id); };
      return add;
    }
    const minus = el('button', { type: 'button', text: '−', 'aria-label': 'One less ' + p.name });
    const plus = el('button', { type: 'button', text: '+', 'aria-label': 'One more ' + p.name, disabled: q >= cat.maxQty });
    minus.onclick = () => { if (q <= 1) cart.delete(p.id); else cart.set(p.id, q - 1); update(p.id); };
    plus.onclick = () => { cart.set(p.id, Math.min(cat.maxQty, q + 1)); update(p.id); };
    return el('div', { class: 'qty' }, [minus, el('span', { text: String(q), 'aria-label': q + ' in your order' }), plus]);
  }

  const cards = new Map();
  function card(p) {
    const meta = el('div', { class: 'meta' });
    const c = el('li', { class: 'card' }, [el('div', { class: 'art' }, [icon(p.category)]), el('b', { text: p.name }), p.note ? el('small', { text: p.note }) : null, meta]);
    const fill = () => {
      if (checkout) meta.replaceChildren(el('span', { class: 'price', text: money(p.cents) }), qtyControl(p));
      else if (preview) {
        const buy = el('button', { class: 'btn ask add', type: 'button', text: 'Buy', 'aria-label': 'Buy ' + p.name + ' (opens a note about when buying opens)' });
        buy.onclick = (e) => { e.stopPropagation(); openSoon(p, buy); };
        meta.replaceChildren(el('span', { class: 'price', text: money(p.cents) }), buy);
      } else {
        const href = safeTmsUrl(p.tmsUrl);
        const link = href ? el('a', { class: 'tms', href, target: '_blank', rel: 'noopener', text: 'See it on The Monument Store ↗', 'aria-label': 'See ' + p.name + ' on The Monument Store (opens in a new tab)' }) : el('small', { text: 'Not available' });
        meta.replaceChildren(link);
      }
    };
    if (preview) { c.classList.add('soonable'); c.addEventListener('click', () => openSoon(p, c.querySelector('button'))); }
    fill(); cards.set(p.id, fill);
    return c;
  }

  function render() {
    const c = tab === 'all' ? null : cat.categories.find((x) => x.id === tab);
    const list = cat.products.filter((p) => !c || p.category === c.id);
    const kids = [];
    if (c && c.blurb) kids.push(el('p', { class: 'blurb', text: c.blurb }));
    kids.push(el('ul', { class: 'grid' }, list.map(card)));
    const more = c ? safeTmsUrl(c.tmsUrl) : '';
    if (more) kids.push(el('p', { class: 'more' }, [el('a', { class: 'tms', href: more, target: '_blank', rel: 'noopener', text: 'See every ' + c.name.toLowerCase() + ' on The Monument Store ↗' })]));
    body.replaceChildren(...kids);
  }

  function update(id) {
    if (id && cards.has(id)) cards.get(id)();
    if (!checkout) return;
    const s = cartSummary(cart, cat.products);
    sum.replaceChildren(el('b', { text: s.count ? s.count + (s.count === 1 ? ' item · ' : ' items · ') + money(s.cents) : 'Your order is empty' }),
      el('small', { text: 'Ships within the US. No sales tax.' }));
    go.disabled = !s.count;
    btn.querySelector('.full').textContent = s.count ? opt.full + ' (' + s.count + ')' : opt.full;
    if (mbtn) mbtn.textContent = btn.querySelector('.full').textContent;
    msg.textContent = ''; msg.className = 'msg';
  }

  go.onclick = async () => {
    const s = cartSummary(cart, cat.products);
    if (!s.count) return;
    if (s.items.length > cat.maxLines) { msg.textContent = 'Please keep it to ' + cat.maxLines + ' different items per order.'; return; }
    // open the tab now (inside the tap) so pop-up blockers allow it; point it at Stripe once the session exists
    let w = null;
    try { w = window.open('', '_blank'); if (w) w.opener = null; } catch { w = null; }
    go.disabled = true; go.textContent = 'Opening…'; msg.textContent = ''; msg.className = 'msg';
    let url = '', status = 0;
    try {
      const d = new URLSearchParams(location.search).get('d') || '';
      let host = '';
      try { const r0 = new URL(document.referrer); host = r0.protocol === 'https:' ? r0.origin : ''; } catch { host = ''; }
      const r = await fetch('/api/shop/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'omit',
        body: JSON.stringify({ items: s.items, org, display_id: /^[a-z0-9_]{1,64}$/.test(d) ? d : '', host_origin: org ? host : '' }) });
      status = r.status;
      if (r.ok) { const j = await r.json(); url = typeof j.url === 'string' && j.url.startsWith('https://checkout.stripe.com/') ? j.url : ''; }
    } catch { status = 0; }
    go.disabled = false; go.textContent = 'Checkout';
    if (url) {
      if (w && !w.closed) { w.location.replace(url); msg.className = 'msg ok'; msg.textContent = 'Checkout opened in a new tab.'; }
      else {   // the tab was blocked: give a link to tap instead
        msg.className = 'msg ok';
        msg.replaceChildren(el('a', { class: 'tms', href: url, target: '_blank', rel: 'noopener', text: 'Open secure checkout ↗' }));
      }
      return;
    }
    if (w && !w.closed) w.close();
    msg.textContent = status === 429 ? 'Too many tries from here. Please wait a few minutes.'
      : status === 400 ? 'Something in your order changed. Please reload the page and try again.'
      : 'Checkout is not available just now. Please try again in a moment.';
  };

  const open = () => { if (item.open) item.close(); if (!body.childElementCount) render(); update(); if (!dlg.open) dlg.showModal(); close.focus(); };
  const visit = () => { if (!(typeof hooks.go === 'function' && hooks.go())) open(); };   // the building first, the list when you are already in it
  btn.onclick = visit;
  if (mbtn) mbtn.onclick = () => {   // close the Displays menu (as main.js's setMenu(false) does), then go to the shop
    menu.classList.add('closed');
    for (const id of ['btnMenu', 'btnMenuM']) { const b = document.getElementById(id); if (b) b.setAttribute('aria-expanded', 'false'); }
    visit();
  };

  // one item from a shelf in the building: a small card (name, price, note; preview: the Grand Opening note; test: add to the order)
  const itemX = el('button', { class: 'btn ghost x', type: 'button', 'aria-label': 'Close', text: '✕' });
  const itemKick = el('p', { class: 'kicker' }), itemName = el('h3', { id: K + 'ItemTitle' }), itemPrice = el('p', { class: 'price' }), itemNote = el('p', { class: 'note' });
  const itemSoon = el('div', { class: 'soonbox' }, [el('b', { text: 'Coming in January' }), el('p', { text: SOON })]);
  const itemRow = el('div', { class: 'row' });
  const item = el('dialog', { id: K + 'Item', class: 'mgitem', 'aria-labelledby': K + 'ItemTitle' },
    [el('div', { class: 'in' }, [itemX, itemKick, itemName, itemPrice, itemNote, preview ? itemSoon : null, itemRow])]);
  document.body.append(item);
  item.addEventListener('keydown', (e) => e.stopPropagation());   // keys stay in the card, not the garden
  item.addEventListener('click', (e) => { if (e.target === item) item.close(); });
  itemX.onclick = () => item.close();
  const showItem = (id) => {
    const p = cat.products.find((x) => x.id === id); if (!p) return false;
    const c = cat.categories.find((x) => x.id === p.category);
    itemKick.textContent = (cat.name || opt.name) + (c ? ' · ' + c.name : '');
    itemName.textContent = p.name; itemNote.textContent = p.note || ''; itemNote.hidden = !p.note;
    itemPrice.textContent = priced ? money(p.cents) : ''; itemPrice.hidden = !priced;
    const kids = [];
    if (checkout) { const add = el('button', { class: 'btn ask', type: 'button', text: 'Add to order' });
      add.onclick = () => { cart.set(p.id, Math.min(cat.maxQty || 1, (cart.get(p.id) || 0) + 1)); item.close(); update(p.id); open(); }; kids.push(add); }
    else if (preview) { const ok = el('button', { class: 'btn ask', type: 'button', text: 'OK' }); ok.onclick = () => item.close(); kids.push(ok); }
    const all = el('button', { class: 'btn ghost', type: 'button', text: 'See all items' }); all.onclick = () => { item.close(); open(); }; kids.push(all);
    const href = safeTmsUrl(p.tmsUrl);
    if (href) kids.push(el('a', { class: 'tms', href, target: '_blank', rel: 'noopener', text: 'See it on The Monument Store ↗', 'aria-label': 'See ' + p.name + ' on The Monument Store (opens in a new tab)' }));
    itemRow.replaceChildren(...kids);
    if (dlg.open) dlg.close();
    if (!item.open) item.showModal();
    (kids[0] || itemX).focus();
    return true;
  };
  update();
  return { showItem, openList: open };
}

// Embedded garden (/embed/v/?org=<id>): the organization's name in the header, a full-screen button and,
// when the organization takes inquiries, an "Ask" button with a short question form.
// Loaded by main.js only when the page has ?org= (the normal viewer never loads this file).
// Every lead goes to /api/embed/lead with the signed token from /api/embed/config; the server decides
// which organization gets it (never this page). All text is set with textContent (no HTML from data).

const $ = (id) => document.getElementById(id);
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

/** Pure: the button label for the current view (?d= is kept in the address by main.js). */
export function askLabel(displayId, titles) {
  if (!displayId) return { full: 'Ask a question', short: 'Ask' };
  const t = titles && titles[displayId];
  return { full: t ? 'Ask about this stone' : 'Ask about this display', short: 'Ask' };
}

/** Pure: the family name part of a display title ("Custom Serpentine Companion – CRUZ" -> "CRUZ"). */
export function shortTitle(title) {
  if (typeof title !== 'string' || !title) return '';
  const parts = title.split(/\s[–—-]\s/);
  return parts[parts.length - 1].trim();
}

/** Pure: the host site's origin from document.referrer (https only), else ''. */
export function hostOrigin(referrer) {
  try { const u = new URL(referrer); return u.protocol === 'https:' ? u.origin : ''; } catch { return ''; }
}

function currentDisplay() {
  const d = new URLSearchParams(location.search).get('d');
  return d && /^[a-z0-9_]{1,64}$/.test(d) ? d : '';
}

export async function setupEmbed(Q) {
  const root = document.documentElement;
  root.classList.add('embed');
  const org = Q.get('org') || '';
  let cfg = null;
  try {
    const r = await fetch('/api/embed/config?org=' + encodeURIComponent(org), { credentials: 'omit', cache: 'no-store' });
    if (r.ok) cfg = await r.json();
  } catch { /* offline: the garden still works, without the Ask button */ }
  if (!cfg || !cfg.org) return;

  // header: the organization's name
  const title = document.querySelector('#bar .title');
  if (title) title.replaceChildren(document.createTextNode(cfg.org.name + ' '), el('span', { text: 'Memorial garden' }));
  document.title = cfg.org.name + ' · Memorial garden';

  const actions = document.querySelector('#bar .actions');
  if (actions && document.fullscreenEnabled) {
    const fs = el('button', { id: 'btnFull', class: 'btn ghost', type: 'button', title: 'Full screen', 'aria-label': 'Full screen', text: '⛶' });
    fs.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()).catch(() => {});
    actions.append(fs);
  }
  if (!cfg.leads || !cfg.token || !actions) return;

  // display titles, for the button and the form (same file main.js loads, so it comes from the cache)
  const scene = Q.get('scene') === 'rosary' ? 'rosary' : '';
  let titles = {};
  try {
    const data = await (await fetch((scene ? 'scenes/rosary/' : '') + 'data/showroom.json')).json();
    for (const d of data.displays || []) titles[d.id] = d.title || d.label || d.id;
  } catch { titles = {}; }

  const ask = el('button', { id: 'btnAsk', class: 'btn ask', type: 'button' }, [el('span', { class: 'full' }), el('span', { class: 'short' })]);
  actions.prepend(ask);
  let shown = null;
  const relabel = () => {
    const d = currentDisplay();
    if (d === shown) return;
    shown = d;
    const l = askLabel(d, titles);
    ask.querySelector('.full').textContent = l.full; ask.querySelector('.short').textContent = l.short;
    ask.title = d && titles[d] ? 'Ask ' + cfg.org.name + ' about ' + shortTitle(titles[d]) : 'Ask ' + cfg.org.name + ' a question';
  };
  relabel();
  setInterval(relabel, 600);   // main.js keeps ?d= current with replaceState (no event), so check it lightly

  // the form
  const field = (label, input, hint) => el('label', { class: 'f' }, [el('span', { text: label }), input, hint ? el('small', { text: hint }) : null]);
  const iName = el('input', { name: 'name', autocomplete: 'name', required: true, maxlength: '120' });
  const iEmail = el('input', { name: 'email', type: 'email', autocomplete: 'email', maxlength: '254', inputmode: 'email' });
  const iPhone = el('input', { name: 'phone', type: 'tel', autocomplete: 'tel', maxlength: '40', inputmode: 'tel' });
  const iPref = el('select', { name: 'contact_pref' }, [
    el('option', { value: '', text: 'Either is fine' }), el('option', { value: 'email', text: 'Email' }),
    el('option', { value: 'phone', text: 'Phone call' }), el('option', { value: 'text', text: 'Text message' })]);
  const iMsg = el('textarea', { name: 'message', rows: '4', maxlength: '2000' });
  const trap = el('input', { name: 'company_fax', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true', class: 'hp' });
  const about = el('p', { class: 'about' });
  const err = el('p', { class: 'err', role: 'alert' });
  const send = el('button', { class: 'btn ask', type: 'submit', text: 'Send' });
  const close = el('button', { class: 'btn ghost x', type: 'button', 'aria-label': 'Close', text: '✕' });
  const form = el('form', { method: 'dialog', novalidate: true }, [
    el('h2', { text: 'Ask ' + cfg.org.name }), about,
    field('Your name', iName), field('Email', iEmail), field('Phone', iPhone, 'Email or phone, whichever you prefer.'),
    field('Best way to reach you', iPref), field('Your question', iMsg), trap, err,
    el('div', { class: 'row' }, [send]),
    el('p', { class: 'fine', text: 'Your question goes to ' + cfg.org.name + '. MonuGardens keeps a copy so we can help if anything goes wrong.' }),
  ]);
  const done = el('div', { class: 'done', hidden: true });
  const dlg = el('dialog', { id: 'askDlg', 'aria-label': 'Ask ' + cfg.org.name }, [close, form, done]);
  document.body.append(dlg);
  close.onclick = () => dlg.close();
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });   // tap outside the card closes it

  let about0 = { id: '', title: '' };
  ask.onclick = () => {
    const d = currentDisplay();
    about0 = { id: d, title: d ? titles[d] || '' : '' };
    about.textContent = about0.title ? 'About: ' + about0.title : 'About the memorial garden';
    if (!iMsg.value || iMsg.dataset.auto === '1') {
      iMsg.value = about0.title ? 'I would like to know more about the ' + shortTitle(about0.title) + ' memorial.' : '';
      iMsg.dataset.auto = '1';
    }
    err.textContent = ''; form.hidden = false; done.hidden = true; send.disabled = false;
    dlg.showModal();
    (iName.value ? iMsg : iName).focus();
  };
  iMsg.addEventListener('input', () => { iMsg.dataset.auto = '0'; });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    if (!iName.value.trim()) { err.textContent = 'Please add your name.'; iName.focus(); return; }
    if (!iEmail.value.trim() && !iPhone.value.trim()) { err.textContent = 'Please add an email or a phone number so they can reach you.'; iEmail.focus(); return; }
    send.disabled = true; send.textContent = 'Sending…';
    const body = { token: cfg.token, name: iName.value, email: iEmail.value, phone: iPhone.value, contact_pref: iPref.value, message: iMsg.value,
      display_id: about0.id, display_title: about0.title, scene, host_origin: hostOrigin(document.referrer), company_fax: trap.value };
    let status = 0;
    try {
      const r = await fetch('/api/embed/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit' });
      status = r.status;
      if (r.ok) {
        form.hidden = true; done.hidden = false;
        done.replaceChildren(el('h2', { text: 'Thank you, ' + iName.value.trim().split(/\s+/)[0] + '.' }),
          el('p', { text: cfg.org.name + ' has your question and will be in touch.' }),
          el('div', { class: 'row' }, [Object.assign(el('button', { class: 'btn ask', type: 'button', text: 'Back to the garden' }), { onclick: () => dlg.close() })]));
        iMsg.value = ''; iMsg.dataset.auto = '1';
        return;
      }
    } catch { status = 0; }
    send.disabled = false; send.textContent = 'Send';
    err.textContent = status === 429 ? 'Too many messages from here. Please try again in a few minutes.'
      : status === 400 ? 'Please check your email and phone number.'
      : status === 403 ? 'This page has been open a long time. Please reload it and try again.'
      : 'We could not send that just now. Please try again in a moment.';
  });
}

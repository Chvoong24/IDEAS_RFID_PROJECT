/* Podium (public) screens. Shows only what the public may see: issue summaries, no names or IDs. */
(function () {
  const h = MS.h, D = MS.domain, V = MS.views = {};
  const go = p => MS.app.go(p);

  V.ago = function (iso) {
    const s = Math.max(0, (Date.now() - new Date(iso)) / 1000);
    if (s < 90) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    const d = Math.round(s / 86400); return d === 1 ? 'yesterday' : d + ' days ago';
  };
  V.count = (n, word, plural) => n + ' ' + (n === 1 ? word : (plural || word + 's'));
  const initials = name => name.split(/\s+/).filter(w => /^[A-Za-z0-9]/.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  // Station symbol, or a plain hexagon with initials when the station has no symbol yet.
  V.symbol = function (st, cls) {
    cls = cls || 'r-sym';
    if (st && st.symbol) return h('img', { class: cls, src: D.symbolUrl(st), alt: '' });
    if (st && st.general) return h('img', { class: cls, src: MS.asset('brand/ideas-lab-logo.png'), alt: '' });   // General: the lab's own logo
    const el = h('span', { class: cls + ' r-sym--blank', 'aria-hidden': 'true' }, st ? initials(st.name) : '?');
    if (st && st.color) el.style.setProperty('--accent', st.color);
    return el;
  };
  // Category symbol (square), or a plain square with initials.
  V.catSymbol = function (cat, cls) {
    cls = cls || 'r-cat';
    if (cat && cat.symbol) return h('img', { class: cls, src: D.categorySymbolUrl(cat), alt: '' });
    return h('span', { class: cls + ' r-cat--blank', 'aria-hidden': 'true' }, cat ? initials(cat.name) : '•');
  };
  V.placeIcon = (cls) => h('span', { class: (cls || 'r-sym') + ' r-place-icon', 'aria-hidden': 'true' });
  // ---------- staff notes on public pages ----------
  V.day = ymd => { const d = new Date(ymd + 'T12:00:00'); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); };
  const staffOn = () => !!MS.auth.session;
  V.notesBox = function (notes, opts = {}) {
    if (!notes.length) return null;
    return h('section', { class: 'r-notes', 'aria-label': 'Notes from staff' }, notes.map(n => h('div', { class: 'r-note' + (n.audience === 'staff' ? ' r-note--staff' : '') },
      n.fromStation ? h('div', { class: 'r-note-from' }, 'Station note · ' + ((D.station(n.fromStation) || {}).name || '')) : null,
      h('p', { class: 'r-note-text' }, n.text),
      h('div', { class: 'r-note-meta' }, 'Posted ' + V.day(n.ts.slice(0, 10)),
        opts.staff ? [' by ' + n.by, ' · ', n.expires ? 'shown until ' + V.day(n.expires) : 'no end date'] : null,
        n.audience === 'staff' ? [' ', h('span', { class: 'k-chip' }, 'Staff only')] : null,
        opts.staff && MS.staff && MS.staff.noteEditor ? [' ', h('button', { class: 'k-link', onclick: () => MS.staff.noteEditor(n) }, 'Edit')] : null))));
  };
  V.addNote = target => staffOn() && MS.staff && MS.staff.noteEditor
    ? h('p', { class: 'r-addnote' }, h('button', { class: 'k-link', onclick: () => MS.staff.noteEditor({ target }) }, '+ Add a note here')) : null;
  const notesHere = target => [V.notesBox(D.notesOn(target, staffOn()), { staff: staffOn() }), V.addNote(target)];

  V.back = (href, label) => h('a', { class: 'k-link r-back', href: '#' + href }, '‹ ' + label);
  V.notFound = () => h('div', { class: 'k-stack' }, h('h1', {}, 'Not found'), h('p', {}, 'That page does not exist.'), h('a', { class: 'k-btn', href: '#/' }, 'Start over'));

  function trouble(n) {
    return n ? h('span', { class: 'k-chip k-chip--reported' }, '⚠ ' + n + ' need' + (n === 1 ? 's' : '') + ' attention')
             : h('span', { class: 'k-chip k-chip--operational' }, '✓ All good');
  }
  const accent = (el, color) => { if (color) el.style.setProperty('--accent', color); return el; };
  const placeRoute = p => '/p/' + encodeURIComponent(p.id);
  const placeSub = p => p.type === 'location' ? (D.placeRoom(p) || 'Storage') : p.type === 'room' ? 'Room' : p.type === 'station' ? 'At the station' : 'Other place';

  // ---------- 1. Start screen ----------
  // ---------- 1. Home: action buttons, then one card per station (announcements + next workshops) ----------
  // Text colour that reads on a given background (black on light colours, white on dark).
  V.textOn = hex => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return '#fff';
    const n = parseInt(m[1], 16), lin = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    const L = 0.2126 * lin(n >> 16 & 255) + 0.7152 * lin(n >> 8 & 255) + 0.0722 * lin(n & 255);
    return (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? '#111' : '#fff';   // whichever contrasts more
  };
  const svgIcon = d => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>');
  const ICONS = {
    warn: '<path d="M12 3 2 21h20L12 3z" stroke="#fff"/><path d="M12 10v5M12 18h.01" stroke="#fff"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="2" stroke="#1d2733"/><path d="M3 10h18M8 3v4M16 3v4" stroke="#1d2733"/><path d="M8 14h3v3H8z" stroke="#1d2733"/>',
    clock: '<circle cx="12" cy="12" r="9" stroke="#1d2733"/><path d="M12 7v5l3 2" stroke="#1d2733"/>',
    person: '<circle cx="12" cy="8" r="4" stroke="#1d2733"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6" stroke="#1d2733"/>',
    box: '<path d="M3 7l9-4 9 4-9 4-9-4z" stroke="#1d2733"/><path d="M3 7v10l9 4 9-4V7M12 11v10" stroke="#1d2733"/>',
    chat: '<path d="M4 5h16v11H9l-5 4V5z" stroke="#1d2733"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4 2.5-2.5z" stroke="#1d2733"/>'
  };
  const actionBtn = (href, icon, label, cls, id) => h('a', { class: 'r-plain r-action' + (cls ? ' ' + cls : ''), href, id },
    h('img', { class: 'r-action-icon', src: svgIcon(ICONS[icon]), alt: '' }), h('span', {}, label));
  const tf = iso => new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  // Upcoming sessions at a station (any workshop there that this person may see), soonest first.
  V.stationSessions = stId => {
    if (!D.calOn()) return [];
    const now = new Date().toISOString(), ws = D.workshops().filter(w => D.workshopVisible(w) && (w.stationId === stId || w.itemIds.some(i => (D.item(i) || {}).stationId === stId)));
    return ws.flatMap(w => D.sessionsOf(w).filter(x => x.start > now).map(x => ({ w, x }))).sort((a, b) => a.x.start.localeCompare(b.x.start));
  };
  const sessionLine = ({ w, x }, withName) => {
    const full = x.limit && x.booked >= x.limit;
    const spots = x.limit ? (full ? 'full' : (x.limit - x.booked) + ' of ' + x.limit + ' spots left') : '';
    const body = [h('strong', {}, tf(x.start)), withName ? h('span', { class: 'r-wl-name' }, w.name) : null, spots ? h('span', { class: 'r-wl-spots' + (full ? ' r-wl-full' : '') }, spots) : null];
    return full ? h('div', { class: 'r-wl r-wl--full' }, body) : h('a', { class: 'r-plain r-wl', href: D.signupUrl(w, x), target: '_blank', rel: 'noopener noreferrer', title: 'Sign up on Calendly' }, body);
  };
  // Banner background: the station's Banner Color if set, else its colour 20 points lighter (HSL), capped at 90%.
  V.bannerColor = st => {
    if (st.bannerColor && /^#?[0-9a-f]{6}$/i.test(st.bannerColor)) return '#' + st.bannerColor.replace('#', '');
    const m = /^#?([0-9a-f]{6})$/i.exec(String(st.color || '').trim()); if (!m) return '#d9dce0';
    const n = parseInt(m[1], 16); let r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let hh = 0, ss = 0, l = (mx + mn) / 2;
    if (mx !== mn) { const d = mx - mn; ss = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh /= 6; }
    l = Math.min(0.9, Math.max(l, l + 0.2));
    const q = l < 0.5 ? l * (1 + ss) : l + ss - l * ss, p = 2 * l - q;
    const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    const hx = v => ('0' + Math.round(v * 255).toString(16)).slice(-2);
    return '#' + (ss === 0 ? hx(l) + hx(l) + hx(l) : hx(f(hh + 1 / 3)) + hx(f(hh)) + hx(f(hh - 1 / 3)));
  };
  // The station's machines for the banner: main (station-centered) machines, not support units like chillers.
  const bannerMachines = stId => {
    const eq = D.itemsAtStation(stId).filter(i => i.kind === 'equipment' && !i.linkedTo);
    const main = eq.filter(i => i.stationCentered);
    const list = (main.length ? main : eq).slice().sort((a, b) => (a.sheetOrder || 0) - (b.sheetOrder || 0) || a.name.localeCompare(b.name));
    // Banner shows each make and model (Brand + Model columns), with a count when there's more than one.
    // No brand or model → the Common Name, then the machine's own name.
    const types = [];
    list.forEach(m => { const t = ([m.brand, m.model].filter(Boolean).join(' ') || m.commonName || m.name.replace(/\s*#?\d+$/, '')).trim(),
      hit = types.find(x => x.type.toLowerCase() === t.toLowerCase());
      if (hit) hit.n++; else types.push({ type: t, n: 1 }); });
    return types.map(x => ({ name: (x.n > 1 ? x.type + '\u00a0(×' + x.n + ')' : x.type).replace(/-/g, '\u2011') }));
  };
  // Expand/collapse a whole row of cards (every card on the same line of the same grid opens together).
  function toggleRow(ev) {
    const card = ev.currentTarget.closest('.r-stcard'), top = card.getBoundingClientRect().top, open = !card.classList.contains('r-open');
    [...card.parentElement.children].filter(c => c.classList.contains('r-stcard') && Math.abs(c.getBoundingClientRect().top - top) < 4).forEach(c => {
      c.classList.toggle('r-open', open);
      c.querySelectorAll('.r-expand').forEach(b => { b.setAttribute('aria-expanded', String(open)); b.lastChild.textContent = open ? 'Click to collapse' : 'Click to expand'; });
    });
  }
  const expander = () => h('button', { type: 'button', class: 'r-expand', 'aria-expanded': 'false', onclick: toggleRow }, h('span', { class: 'r-tri', 'aria-hidden': 'true' }), h('span', {}, 'Click to expand'));
  // A preview box: one line when closed (same height for every card), the full preview when the row is open.
  // On a card that is always open (one-machine page), there's no expander and the full preview shows.
  const previewBox = (title, compact, full, last, always, extra) => h('div', { class: 'r-stcard-box' + (last ? ' r-stcard-box--last' : '') + (full ? ' r-has-full' : '') },
    h('div', { class: 'r-boxhead' }, h('h3', {}, title), extra || null, full && !always ? expander() : null),
    h('div', { class: 'r-box-compact' }, compact), full ? h('div', { class: 'r-box-full' }, full) : null);
  V.previewBox = previewBox;

  // ---------- Cards: a coloured banner (name | symbol | details) and preview boxes. Used on every page. ----------
  const longName = (name, n = 9) => Math.max(...String(name).split(/\s+/).map(w => w.length)) > n;
  // o = { id, href, onclick, name, label, sym, right, bg, accent, boxes: [{ title, compact, full, extra }], open, cls }
  V.card = function (o) {
    const bg = o.bg || '#d9dce0', tag = o.href ? 'a' : o.onclick ? 'button' : 'div';
    const banner = h(tag, { class: 'r-plain r-banner' + (tag === 'div' ? ' r-banner--static' : ''), href: o.href, type: tag === 'button' ? 'button' : undefined, onclick: o.onclick, 'aria-label': o.label },
      h(o.open ? 'h1' : 'span', { class: 'r-banner-name' + (longName(o.name) ? ' r-banner-name--long' : '') + (longName(o.name, 12) ? ' r-banner-name--xlong' : '') + (o.aka ? ' r-aka' : ''), title: o.aka || null },
        o.name, o.aka && o.open ? h('small', { class: 'r-banner-aka' }, o.aka.toLowerCase()) : null),
      h('span', { class: 'r-banner-sym' }, o.sym || null),
      h('span', { class: 'r-banner-eq' }, o.right || null));
    banner.style.setProperty('--banner', bg); banner.style.setProperty('--banner-fg', V.textOn(bg));
    if (o.accent) banner.style.setProperty('--accent', o.accent);
    const n = o.boxes.length;
    const card = h('article', { class: 'r-stcard' + (o.open ? ' r-open r-stcard--static' : '') + (o.cls ? ' ' + o.cls : ''), id: o.id },
      banner, o.boxes.map((b, i) => previewBox(b.title, b.compact, b.full, i === n - 1, o.open, b.extra)));
    if (o.foot && card.lastElementChild !== banner) card.lastElementChild.append(o.foot);   // e.g. "View MSDS", bottom right
    card.style.gridRow = 'span ' + (n + 1);
    return card;
  };
  V.cardGrid = (cards, cls) => h('div', { class: 'r-cards' + (cls ? ' ' + cls : '') }, cards);
  V.panel = (title, sub, body, id) => h('section', { class: 'r-home-panel r-panel', id },
    title ? h('div', { class: 'r-home-head' }, h('h2', {}, title), sub ? h('p', {}, sub) : null) : null, body);
  // A hexagon outline in a colour, blank inside (a machine photo goes in later), or with a number in it.
  const SVGNS = 'http://www.w3.org/2000/svg';
  let hexN = 0;
  V.hex = function (color, opts = {}) {
    const svg = document.createElementNS(SVGNS, 'svg'), mk = (t, a) => { const e = document.createElementNS(SVGNS, t); Object.entries(a).forEach(([k, v]) => e.setAttribute(k, v)); return e; };
    svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('class', 'r-sym r-sym--banner r-hex' + (opts.cls ? ' ' + opts.cls : '')); svg.setAttribute('aria-hidden', 'true');
    const pts = '27,9 73,9 96,50 73,91 27,91 4,50';
    if (opts.photo) {
      const id = 'hexclip' + (++hexN), cp = mk('clipPath', { id }); cp.appendChild(mk('polygon', { points: pts })); svg.appendChild(cp);
      svg.appendChild(mk('polygon', { points: pts, fill: '#fff' }));
      svg.appendChild(mk('image', { href: opts.photo, x: 4, y: 9, width: 92, height: 82, preserveAspectRatio: 'xMidYMid slice', 'clip-path': 'url(#' + id + ')' }));
      svg.appendChild(mk('polygon', { points: pts, fill: 'none', stroke: color || '#8a8f98', 'stroke-width': 7, 'stroke-linejoin': 'round' }));
    } else svg.appendChild(mk('polygon', { points: pts, fill: '#fff', stroke: color || '#8a8f98', 'stroke-width': 7, 'stroke-linejoin': 'round' }));
    if (opts.text != null) { const t = mk('text', { x: 50, y: 52, 'text-anchor': 'middle', 'dominant-baseline': 'middle', class: 'r-hex-text' }); t.textContent = String(opts.text); svg.appendChild(t); }
    return svg;
  };
  // Lines inside a box. one() = the single line shown when closed; list() = up to max lines, then "+N more".
  const lineEl = (x, cls) => {
    const tag = x.href ? 'a' : x.onclick ? 'button' : 'div';
    return h(tag, Object.assign({ class: 'r-plain r-line' + (cls ? ' ' + cls : '') + (x.cls ? ' ' + x.cls : ''), href: x.href, type: tag === 'button' ? 'button' : undefined, onclick: x.onclick,
      target: x.newTab ? '_blank' : undefined, rel: x.newTab ? 'noopener noreferrer' : undefined }, x.attrs || {}),
      x.chip ? [].concat(x.chip).filter(Boolean).map(n => n.cloneNode(true)) : null, h('span', { class: 'r-line-text' }, x.strong ? h('strong', {}, x.strong) : null, x.strong && x.text ? ' ' : null, x.text || null),
      x.sub ? h('span', { class: 'r-line-sub' }, x.sub) : null);
  };
  V.boxOf = function (title, lines, o = {}) {
    if (!lines.length) return { title, extra: o.extra, compact: o.empty || h('p', { class: 'r-none' }, o.none || 'Nothing here'), full: null };
    const max = o.max || 3, rest = lines.length - max;
    return { title, extra: o.extra, compact: lineEl(lines[0], 'r-line--one'),
      full: [lines.slice(0, max).map(x => lineEl(x)), rest > 0 ? (o.moreHref ? h('a', { class: 'r-plain r-more', href: o.moreHref }, '+' + rest + ' more')
        : h('span', { class: 'r-more' }, '+' + rest + ' more')) : null] };
  };

  // No upcoming sessions: link to the station's workshop on Calendly (named after the station / no prerequisite first),
  // or to the main Calendly page; plain "None scheduled" only when there's no link at all.
  function noSessions(st) {
    const all = D.workshops().filter(w => w.link), here = all.filter(w => w.stationId === st.id && D.workshopVisible(w));
    const named = w => w.name.toLowerCase().startsWith(st.name.toLowerCase());   // "Manual Machining Cert" beats "Machine Milling Certification"
    const pick = here.find(w => !w.requires && named(w)) || here.find(w => !w.requires) || here[0];
    const root = !pick && all.length ? (all[0].link.match(/^https:\/\/calendly\.com\/[^/?#]+/) || [])[0] : '';
    const url = pick ? D.signupUrl(pick) : root;
    return url ? h('a', { class: 'r-plain r-signup', href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Sign up for a workshop here')
      : h('p', { class: 'r-none' }, 'None scheduled');
  }
  // Right-hand column of a station banner: EQUIPMENT, two makes/models, "Plus N more", and an issue count.
  V.stationRight = st => {
    const machines = bannerMachines(st.id), issues = D.troubleCount(D.itemsAtStation(st.id));
    return [machines.length ? [h('span', { class: 'r-banner-eqhead' }, 'Equipment'),
      machines.slice(0, 2).map(m => h('span', { class: 'r-banner-mach' }, m.name)),
      machines.length > 2 ? h('span', { class: 'r-banner-more' }, 'Plus ' + (machines.length - 2) + ' more') : null] : null,
      issues ? h('span', { class: 'r-banner-issue' }, '⚠ ' + V.count(issues, 'issue')) : null];
  };
  V.stationCardOf = (st, o) => V.card(Object.assign({ id: 'card-' + st.id, name: st.name, sym: V.symbol(st, 'r-sym r-sym--banner'),
    right: V.stationRight(st), bg: V.bannerColor(st), accent: st.color }, o));
  function stationCard(st) {
    const notes = D.notesOn('station:' + st.id, staffOn()), sess = V.stationSessions(st.id);
    const more = (n, label) => n > 0 ? h('a', { class: 'r-plain r-more', href: '#/s/' + st.id }, '+' + n + ' more ' + label) : null;
    const annFull = notes.length ? [notes.slice(0, 2).map(n => h('a', { class: 'r-plain r-ann' + (n.audience === 'staff' ? ' r-ann--staff' : ''), href: '#/s/' + st.id }, h('span', { class: 'r-ann-text' }, n.text))),
      more(notes.length - 2, notes.length - 2 === 1 ? 'announcement' : 'announcements')] : null;
    const annCompact = notes.length ? h('a', { class: 'r-plain r-one r-one--ann', href: '#/s/' + st.id }, notes[0].text) : h('p', { class: 'r-none' }, 'No announcements');
    const wsFull = sess.length ? [sess.slice(0, 2).map(sx => sessionLine(sx, true)), more(sess.length - 2, sess.length - 2 === 1 ? 'session' : 'sessions')] : null;
    const first = sess[0], wsCompact = first ? h(first.x.limit && first.x.booked >= first.x.limit ? 'span' : 'a',
      { class: 'r-plain r-one r-one--ws', href: D.signupUrl(first.w, first.x), target: '_blank', rel: 'noopener noreferrer' },
      h('strong', {}, tf(first.x.start)), h('span', { class: 'r-one-rest' }, ' · ' + first.w.name)) : noSessions(st);
    return V.stationCardOf(st, { href: '#/s/' + st.id, label: st.name + ' station', cls: D.calOn() ? '' : 'r-stcard--nows',
      boxes: [{ title: 'Announcements', compact: annCompact, full: annFull }].concat(D.calOn() ? [{ title: 'Next workshops', compact: wsCompact, full: wsFull }] : []) });
  }

  // ---------- MSDS (safety data sheets) ----------
  // Each sheet is a row on the Asset List's MSDS tab (SD-001, Name, Link); an item's MSDS column links one or more.
  // Everyone can view them. Admins signed in with their own account can link / unlink them from any card.
  V.canEditMsds = () => MS.mode === 'google' && !!MS.auth.session && !MS.auth.session.viaPin && ['admin', 'owner'].includes(MS.auth.session.role) && !!(MS.api && MS.api.setMsds);
  const sdLink = (sd, label, cls) => /^https:\/\//i.test(sd.link || '')
    ? h('a', { class: 'r-plain ' + (cls || 'r-msds-a'), href: sd.link, target: '_blank', rel: 'noopener noreferrer', onclick: e => e.stopPropagation() }, label || sd.name)
    : h('span', { class: (cls || '') + ' r-msds-nolink', title: 'No link yet (add one on the MSDS tab)' }, label === 'View MSDS' ? 'MSDS: no link yet' : (label || sd.name).replace(/ ›$/, '') + ' (no link yet)');
  V.msdsLinks = list => h('ul', { class: 'r-flat r-msds-links' }, list.map(sd => h('li', {}, sdLink(sd, sd.name + ' ›'), sd.manufacturer ? h('small', { class: 'k-muted' }, ' · ' + sd.manufacturer) : null)));
  // Several sheets on one item: a small window listing them.
  V.msdsChooser = function (it) {
    MS.modal((box, close) => {
      window.addEventListener('hashchange', close, { once: true });
      MS.append(box, [h('h2', {}, 'Safety data sheets'), h('p', { class: 'k-muted' }, it.name), V.msdsLinks(D.msdsOf(it)),
        h('div', { class: 'k-row' }, h('button', { type: 'button', class: 'k-btn k-btn--secondary', onclick: close }, 'Close'))]);
    });
  };
  // Admins: tick the sheets that go with this item. Saved into the item's MSDS column on the Asset List.
  V.msdsPicker = function (it) {
    MS.modal((box, close) => {
      window.addEventListener('hashchange', close, { once: true });
      const all = D.msdsAll().slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
      const on = new Set(it.msds || []), err = h('div', { class: 'k-err', role: 'alert' });
      const rows = all.map(sd => h('label', { class: 'r-msds-pick', 'data-search': [sd.id, sd.name, sd.manufacturer || ''].join(' ').toLowerCase() },
        h('input', { type: 'checkbox', value: sd.id, checked: on.has(sd.id) || null }),
        h('span', {}, h('strong', {}, sd.name), h('small', { class: 'k-muted' }, ' ' + [sd.id, sd.manufacturer].filter(Boolean).join(' · ')))));
      const find = h('input', { type: 'search', class: 'r-tc-search', placeholder: 'Search safety data sheets', 'aria-label': 'Search safety data sheets',
        oninput: e => { const w = e.target.value.toLowerCase().split(/\s+/).filter(Boolean); rows.forEach(r => { r.hidden = !w.every(x => r.dataset.search.includes(x)); }); } });
      const save = h('button', { type: 'button', class: 'k-btn', onclick: async () => {
        const ids = rows.map(r => r.querySelector('input')).filter(x => x.checked).map(x => x.value);
        save.disabled = true; err.textContent = '';
        try { await MS.api.setMsds(it.id, ids); close(); MS.toast && MS.toast(ids.length ? 'Safety data sheet' + (ids.length > 1 ? 's' : '') + ' linked.' : 'Safety data sheet removed.'); MS.app.render(true); }
        catch (e) { err.textContent = 'Not saved: ' + (e.message || e); save.disabled = false; }
      } }, 'Save');
      MS.append(box, [h('h2', {}, 'Safety data sheets for ' + it.name),
        all.length ? [h('p', { class: 'k-muted' }, 'Tick every sheet that goes with it. This updates its MSDS column on the Asset List.'), find,
          h('div', { class: 'r-msds-picklist' }, rows)]
          : h('p', {}, 'The MSDS tab of the Asset List has no sheets yet. Add a row there (Name and Link) first.'),
        err, h('div', { class: 'k-row' }, all.length ? save : null, h('button', { type: 'button', class: 'k-btn k-btn--secondary', onclick: close }, 'Cancel'))]);
    });
  };
  // Small text at the bottom right of a card: "View MSDS" (and, for admins, "Edit" / "+ Link MSDS").
  V.msdsFoot = function (it) {
    const list = D.msdsOf(it), edit = V.canEditMsds();
    if (!list.length && !edit) return null;
    const stop = fn => e => { e.preventDefault(); e.stopPropagation(); fn(); };
    const view = !list.length ? null : list.length === 1 ? sdLink(list[0], 'View MSDS', 'r-msds-view')
      : h('button', { type: 'button', class: 'r-plain r-msds-view', onclick: stop(() => V.msdsChooser(it)) }, 'View MSDS (' + list.length + ')');
    if (view && list.length === 1) view.setAttribute('aria-label', 'View the safety data sheet for ' + it.name);
    const ed = edit ? h('button', { type: 'button', class: 'r-plain r-msds-edit', 'aria-label': (list.length ? 'Change' : 'Link') + ' safety data sheets for ' + it.name,
      onclick: stop(() => V.msdsPicker(it)) }, list.length ? 'Edit' : '+ Link MSDS') : null;
    return h('div', { class: 'r-msds-foot' }, view, view && ed ? h('span', { class: 'r-msds-sep', 'aria-hidden': 'true' }, '·') : null, ed);
  };
  // Home page, at the bottom: the way in to every safety data sheet.
  V.msdsHome = function () {
    const n = D.msdsAll().length;
    if (!n && !V.canEditMsds()) return null;
    return h('a', { class: 'r-plain r-home-panel r-msds-home', href: '#/msds', id: 'act-msds' },
      h('span', { class: 'r-msds-icon', 'aria-hidden': 'true' }, '!'),
      h('span', { class: 'r-msds-home-text' }, h('strong', {}, 'Safety data sheets (MSDS)'),
        h('span', {}, 'Hazards, safe handling and first aid for the materials and chemicals in the lab.')),
      h('span', { class: 'r-msds-home-go' }, (n ? 'View all ' + n : 'View') + ' ›'));
  };
  // #/msds: every sheet, in a grid, station by station. A sheet used at several stations appears under each of them.
  let msdsQuery = '';
  V.msdsPage = function () {
    const groups = D.msdsByStation();
    const tile = ({ sd, items }) => {
      const used = items.map(i => i.name), hay = [sd.id, sd.name, sd.manufacturer || ''].concat(used).join(' ').toLowerCase();
      const ok = /^https:\/\//i.test(sd.link || '');
      return h(ok ? 'a' : 'div', { class: 'r-plain r-msds-tile' + (ok ? '' : ' r-msds-tile--nolink'), href: ok ? sd.link : undefined, target: ok ? '_blank' : undefined,
          rel: ok ? 'noopener noreferrer' : undefined, 'data-search': hay, 'aria-label': ok ? 'Open the safety data sheet: ' + sd.name : undefined },
        h('span', { class: 'r-msds-doc', 'aria-hidden': 'true' }, 'SDS'),
        h('span', { class: 'r-msds-tile-text' }, h('strong', { class: 'r-msds-name' }, sd.name),
          sd.manufacturer ? h('small', { class: 'r-msds-maker' }, sd.manufacturer) : null,
          used.length ? h('small', { class: 'r-msds-used' }, 'Used with: ' + used.join(', ')) : null,
          h('small', { class: 'r-msds-open' }, ok ? 'Open sheet ›' : 'No link yet')));
    };
    const sections = groups.map(([st, list]) => h('section', { class: 'r-home-panel r-panel r-msds-sec', id: 'msds-' + (st ? st.id : 'lab') },
      h('div', { class: 'r-home-head' }, h('h2', {}, h('span', { class: 'r-catpanel' }, st ? V.symbol(st, 'r-sym r-msds-st') : V.labLogo(false), st ? st.name : 'Lab-wide')),
        h('p', {}, V.count(list.length, 'sheet'))),
      h('div', { class: 'r-msds-grid' }, list.map(tile))));
    const none = h('p', { class: 'r-tc-none', hidden: true }, 'No safety data sheet matches.');
    const apply = () => {
      const w = msdsQuery.toLowerCase().split(/\s+/).filter(Boolean);
      sections.forEach(sec => { let n = 0; sec.querySelectorAll('.r-msds-tile').forEach(t => { t.hidden = !w.every(x => t.dataset.search.includes(x)); if (!t.hidden) n++; });
        sec.hidden = !n; sec.querySelector('.r-home-head p').textContent = V.count(n, 'sheet'); });
      none.hidden = !sections.length || sections.some(x => !x.hidden);
    };
    const search = h('input', { type: 'search', id: 'msds-search', class: 'r-tc-search', placeholder: 'Search by material, maker or item', 'aria-label': 'Search safety data sheets',
      value: msdsQuery, oninput: e => { msdsQuery = e.target.value; apply(); } });
    const page = h('div', { class: 'r-wide' }, V.back('/', 'All stations'),
      h('h1', {}, 'Safety data sheets'),
      h('p', { class: 'k-lead' }, 'Hazards, safe handling, storage and first aid for each material. Tap a sheet to open it. In an emergency, tell staff right away.'),
      groups.length ? h('div', { class: 'r-tc-bar' }, search) : null, none,
      groups.length ? sections : h('p', {}, V.canEditMsds() ? 'No sheets yet. Add rows to the MSDS tab of the Asset List (Name and Link), then link them to items with "+ Link MSDS" on any card.' : 'No safety data sheets have been added yet.'));
    apply();
    return page;
  };

  // ---------- Item cards (machines, accessories, tools, consumables): announcements, open reports, recently closed ----------
  const reportLine = (r, when) => ({ strong: D.REPORT_TYPES[r.type].short + ':', text: r.summary || D.REPORT_TYPES[r.type].label, sub: when });
  V.itemSym = it => {
    const st = it.stationId && D.station(it.stationId), cat = D.category(it.categoryId);
    if ((it.kind === 'tool' || it.kind === 'consumable') && cat && cat.symbol) return V.catSymbol(cat, 'r-cat r-sym--banner r-cat--banner');
    const color = (it.kind === 'tool' || it.kind === 'consumable') && cat && safeColor(cat.color) ? cat.color : st ? st.color : '#8a8f98';
    return V.photoSpot(it.id, { cls: 'r-photo--hex', label: it.name, render: url => V.hex(color, { photo: url || it.photoUrl }) });
  };
  V.itemCard = function (it, o = {}) {
    const st = it.stationId && D.station(it.stationId), cat = D.category(it.categoryId);
    // Equipment-level announcements: a preview on the station page's card, all of them on the item's own page.
    // The item's page also lists its stations' announcements in a box of their own.
    const notes = D.notesOn(it.id, staffOn()), open = D.publicOpenFor(it.id), closed = D.publicClosedFor(it.id);
    const stNotes = o.open ? D.notesForItem(it, staffOn()).filter(n => n.fromStation) : [];
    const make = [it.brand, it.model].filter(Boolean).join(' ') || (it.commonName && it.commonName !== it.name ? it.commonName : '') || (cat ? cat.name : '');
    const right = [h('span', { class: 'r-banner-eqhead' }, D.KINDS[it.kind].label), make ? h('span', { class: 'r-banner-mach' }, make.replace(/-/g, '‑')) : null,
      h('span', { class: 'r-banner-chips' }, MS.chip(D.effectiveStatus(it)), it.damaged ? MS.chip('damaged') : null)];
    const report = o.open ? () => { const t = document.getElementById('r-report-types'); if (t) t.scrollIntoView({ behavior: 'smooth' }); } : () => go('/i/' + it.id);
    const ann = V.boxOf(it.kind === 'equipment' ? 'Machine announcements' : 'Announcements',
      notes.map(n => ({ text: n.text, cls: 'r-line--ann' + (n.audience === 'staff' ? ' r-line--staff' : ''), href: o.open ? undefined : '#/i/' + it.id,
        sub: o.open ? 'Posted ' + V.day(n.ts.slice(0, 10)) : undefined,
        onclick: o.open && staffOn() && MS.staff && MS.staff.noteEditor ? () => MS.staff.noteEditor(n) : undefined })),
      { none: 'No announcements', max: o.open ? 99 : 3, moreHref: '#/i/' + it.id, extra: o.open ? V.addNote(it.id) : null });
    const openBox = V.boxOf('Open reports', open.map(r => Object.assign(reportLine(r, V.ago(r.ts)), { cls: 'r-line--open', href: o.open ? undefined : '#/i/' + it.id })),
      { empty: h('button', { type: 'button', class: 'r-plain r-signup', onclick: report }, 'Click here to report'), max: o.open ? 99 : 3, moreHref: '#/i/' + it.id });
    const closedBox = V.boxOf('Recently closed reports', closed.map(r => Object.assign(reportLine(r, (r.status === 'wont_fix' ? "Won't fix · " : 'Fixed · ') + V.ago(D.closedAt(r))), { cls: 'r-line--closed' })),
      { none: 'None in the past week', max: o.open ? 99 : 3, moreHref: '#/i/' + it.id });
    // Banner: the station's colour; items at a station with no colour of its own (General) take their use-category's.
    const bg = st && (st.color || st.bannerColor) ? V.bannerColor(st) : cat && safeColor(cat.color) ? V.bannerColor({ color: cat.color }) : '#e3e5e8';
    return V.card({ id: 'card-' + it.id, name: it.name, aka: D.alsoCalled(it), label: it.name + (D.alsoCalled(it) ? ', ' + D.alsoCalled(it).toLowerCase() : '') + ' (' + D.KINDS[it.kind].label.toLowerCase() + ')', href: o.open ? undefined : '#/i/' + it.id,
      sym: [V.itemSym(it), (it.kind === 'tool' || it.kind === 'consumable') && ['low', 'out'].includes(D.effectiveStatus(it)) ? mark(D.effectiveStatus(it), it.kind === 'consumable') : null],
      right, bg, accent: st && st.color, boxes: [ann].concat(stNotes.length ? [V.boxOf('Station announcements', stNotes.map(n => ({ text: n.text, cls: 'r-line--ann' + (n.audience === 'staff' ? ' r-line--staff' : ''),
        sub: ((D.station(n.fromStation) || {}).name || '') + ' · Posted ' + V.day(n.ts.slice(0, 10)), href: '#/s/' + n.fromStation })), { max: 99 })] : [], [openBox, closedBox]), open: o.open, cls: 'r-itemcard r-itemcard--' + it.kind, foot: V.msdsFoot(it) });
  };

  V.stations = function () {
    const google = MS.mode === 'google';
    const anyWs = D.calOn() && D.workshops().some(D.workshopVisible), sched = (D.all.schedule || []).length;
    const places = D.places();
    return h('div', { class: 'r-homepage' },
      h('nav', { class: 'r-actions', 'aria-label': 'Main actions' },
        actionBtn('#/incident', 'warn', 'File an incident report here', 'r-action--incident', 'incident-link'),
        anyWs ? actionBtn('#/workshops', 'cal', 'Sign up for workshops', '', 'act-workshops') : null,
        sched ? actionBtn('#/schedule', 'clock', 'IDEAS Lab schedule', '', 'act-schedule') : null,
        actionBtn('#/tc', 'wrench', 'Missing or broken tool, out of material', '', 'act-general'),
        actionBtn('#/places', 'box', 'Storage locations', '', 'act-places'),
        staffOn() && D.activeStations().some(s => s.staffOnly) ? actionBtn('#/inhouse', 'box', 'In-House tools/consumables', '', 'act-inhouse') : null),
      V.labBanner(true),
      h('div', { class: 'r-home-panel' },
        h('div', { class: 'r-home-head' }, h('h1', {}, 'Station updates and reporting'),
          h('p', {}, 'Tap a station for updates, to report an issue' + (anyWs ? ', or to sign up for workshops.' : '.'))),
        h('div', { class: 'r-cards' }, D.homeStations().map(stationCard)),
        places.length ? h('p', { class: 'r-home-foot' }, h('a', { class: 'r-plain', href: '#/places' }, 'Storage locations ›')) : null),
      V.msdsHome());
  };

  // All workshops, station by station (the "Sign up for workshops" button on the home page): the same station cards as the
  // home page, but each card holds only that station's workshops (no announcements), so they are shorter.
  V.workshopsPage = function () {
    const back = V.back('/', 'Home');
    if (!D.calOn()) return h('div', { class: 'k-stack' }, back, h('h1', {}, 'Workshops'), h('p', { class: 'k-banner' }, 'Workshop sign-ups are not available right now.'));
    const ws = D.workshops().filter(D.workshopVisible), now = new Date().toISOString(), seen = new Set();
    const wsBlock = w => {
      const sess = D.sessionsOf(w).filter(x => x.start > now).slice(0, 3), lead = w.leadsTo && D.badge(w.leadsTo), req = w.requires && D.badge(w.requires);
      return h('div', { class: 'r-wsc', id: 'ws-' + w.id },
        h('div', { class: 'r-wsc-head' }, lead && D.badgeImg(lead) ? h('img', { class: 'r-wsc-badge', src: D.badgeImg(lead), alt: '' }) : null,
          h('div', {}, h('strong', { class: 'r-wsc-name' }, w.name),
            req ? h('span', { class: 'r-wsc-req' }, 'Requires ', h('a', { href: '#/b/' + req.id }, req.name)) : null)),
        sess.length ? sess.map(x => sessionLine({ w, x })) : h('p', { class: 'r-none' }, D.cal.error || 'No sessions scheduled yet.'),
        h('a', { class: 'r-plain r-signup', href: D.signupUrl(w), target: '_blank', rel: 'noopener noreferrer' }, sess.length ? 'All times on Calendly' : 'Sign up for a workshop here'));
    };
    const cards = [];
    D.activeStations().slice().sort((a, b) => (a.order || 0) - (b.order || 0)).forEach(st => {
      const here = ws.filter(w => w.stationId === st.id); here.forEach(w => seen.add(w.id));
      if (here.length) cards.push(V.stationCardOf(st, { href: '#/s/' + st.id, label: st.name + ' station', cls: 'r-stcard--ws',
        boxes: [{ title: here.length === 1 ? 'Workshop' : 'Workshops', compact: here.map(wsBlock) }] }));
    });
    const rest = ws.filter(w => !seen.has(w.id));
    if (rest.length) cards.push(V.card({ id: 'card-ws-other', name: 'Other workshops', sym: V.labLogo(false), cls: 'r-stcard--ws',
      boxes: [{ title: 'Workshops', compact: rest.map(wsBlock) }] }));
    return h('div', { class: 'r-wide' }, back,
      V.panel('Sign up for workshops', 'Tap a time to sign up. Calendly opens in a new tab' + (D.profile && MS.me && !MS.me.needsId ? ', with your name and email filled in.' : '.'),
        cards.length ? V.cardGrid(cards) : h('p', { class: 'r-home-foot' }, 'No workshops are listed yet.'), 'ws-page'));
  };

  // IDEAS Lab schedule (from the Schedule tab of the Asset List: Day, Hours, Notes).
  V.schedulePage = function () {
    const rows = D.all.schedule || [], sem = D.currentSemester ? D.currentSemester() : null;
    return h('div', { class: 'k-stack' }, V.back('/', 'Home'), h('h1', {}, 'IDEAS Lab schedule'),
      sem ? h('p', { class: 'k-lead' }, sem.name) : null,
      rows.length ? h('div', { class: 'k-tablewrap' }, h('table', { class: 'k-table r-sched' },
        h('thead', {}, h('tr', {}, ['Day', 'Hours', 'Notes'].map(t => h('th', {}, t)))),
        h('tbody', {}, rows.map(r => h('tr', {}, h('th', { scope: 'row' }, r.day || ''), h('td', {}, r.hours || '—'), h('td', {}, r.notes || ''))))))
        : h('p', {}, 'The schedule has not been posted yet.'));
  };

  // ---------- 2. Station: main machines first, then everything else at the station ----------
  function section(title, items, opts) {
    if (!items.length) return null;
    opts = opts || {};
    return h('section', { class: 'r-section' }, title ? h('h2', {}, title, h('span', { class: 'k-sub' }, ' · ' + items.length)) : null,
      h('div', { class: 'k-grid' + (opts.main ? ' r-grid--main' : '') }, items.map(i => itemTile(i, opts))));
  }
  // The QR codes on the stations open this page. One tap picks a machine or what kind of report it is.
  let lastList = null;   // the list page the student came from, so Back returns there
  // Station header: the station's banner with its announcements (always open).
  V.stationHead = function (st, title) {
    const notes = D.notesOn('station:' + st.id, staffOn());
    const box = V.boxOf('Station announcements', notes.map(n => ({ text: n.text, cls: 'r-line--ann' + (n.audience === 'staff' ? ' r-line--staff' : ''),
      sub: 'Posted ' + V.day(n.ts.slice(0, 10)), onclick: staffOn() && MS.staff && MS.staff.noteEditor ? () => MS.staff.noteEditor(n) : undefined })),
      { none: 'No announcements', max: 99, extra: V.addNote('station:' + st.id) });
    return V.cardGrid([V.stationCardOf(st, { name: title || st.name, boxes: [box], open: true, cls: 'r-stcard--head' })], 'r-cards--single');
  };
  const reportBtn = (label, icon, onclick, cls, sub) => h('button', { type: 'button', class: 'r-plain r-action' + (cls ? ' ' + cls : ''), onclick },
    h('img', { class: 'r-action-icon', src: svgIcon(ICONS[icon]), alt: '' }), h('span', {}, label, sub ? h('small', { class: 'r-action-sub' }, sub) : null));
  // ---------- Photos (machines, tools, consumables, storage locations) ----------
  // A photo spot shows the picture set for `target` (item ID, or place:LOC-xxx), loaded when it scrolls into view, or a
  // placeholder. Staff signed in with their own account can tap it to take / choose a picture (phones open the camera).
  const photoCache = new Map(), photoWant = new Map();
  let photoTimer = null;
  V.canSetPhoto = () => MS.mode === 'google' && !!MS.auth.session && !MS.auth.session.viaPin && !!(MS.api && MS.api.setPhoto);
  const hasPhoto = target => !!(D.all.photos && D.all.photos[target]);
  const photoKey = target => target + '@' + (D.all.photos || {})[target];
  function askPhotos() {   // one server call for every spot that came into view at about the same time
    photoTimer = null;
    const batch = [...photoWant.keys()].slice(0, 40), waiting = batch.map(t => [t, photoWant.get(t)]);
    batch.forEach(t => photoWant.delete(t));
    if (!batch.length || !MS.api || !MS.api.photos) return;
    MS.api.photos(batch).then(map => waiting.forEach(([t, cbs]) => { const url = map[t] || ''; photoCache.set(photoKey(t), url); cbs.forEach(cb => cb(url)); }))
      .catch(() => waiting.forEach(([, cbs]) => cbs.forEach(cb => cb(''))));
    if (photoWant.size) photoTimer = setTimeout(askPhotos, 60);
  }
  const loadPhoto = (target, cb) => {
    const k = photoKey(target); if (photoCache.has(k)) return cb(photoCache.get(k));
    if (!photoWant.has(target)) photoWant.set(target, []); photoWant.get(target).push(cb);
    if (!photoTimer) photoTimer = setTimeout(askPhotos, 60);
  };
  // o.render(url|'') -> the element to show (a circle by default); o.label = what the picture is of.
  // Staff: tapping a photo spot opens a small window with "Take a photo" (camera, the same capture input the report form
  // uses) and "Choose from your photos" (library / files), plus "Remove photo" when there is one. Each choice is a native
  // <label> for its own file input, which phones honour inside Google's page frame.
  V.photoMenu = function (target, label, done) {
    MS.modal((box, close) => {
      const pick = capture => {
        const input = h('input', { type: 'file', accept: 'image/*', class: 'r-photo-input', capture: capture ? 'environment' : null,
          onchange: e => { const f = e.target.files && e.target.files[0]; close(); if (f) done(f); } });
        return h('label', { class: 'k-btn r-photo-choice' + (capture ? '' : ' k-btn--secondary') }, capture ? '📷 Take a photo' : '🖼 Choose from your photos', input);
      };
      MS.append(box, [h('h2', {}, (hasPhoto(target) ? 'Change the photo of ' : 'Add a photo of ') + (label || 'this')),
        h('div', { class: 'r-photo-choices' }, pick(true), pick(false)),
        hasPhoto(target) ? h('button', { type: 'button', class: 'k-link r-btn-danger', onclick: () => { close(); done(null); } }, 'Remove photo') : null,
        h('div', { class: 'k-row' }, h('button', { type: 'button', class: 'k-btn k-btn--secondary', onclick: close }, 'Cancel'))]);
    });
  };
  V.photoSpot = function (target, o = {}) {
    const render = o.render || (url => url ? h('img', { class: 'r-photo-img', src: url, alt: o.label ? 'Photo: ' + o.label : '' }) : h('span', { class: 'r-photo-empty', 'aria-hidden': 'true' }));
    const editable = V.canSetPhoto();
    const badge = editable ? h('span', { class: 'r-photo-edit', 'aria-hidden': 'true' }, '📷') : null;
    const save = async file => {
      spot.classList.add('r-photo--busy');
      try {
        const url = file ? await V.shrinkPhoto(file, 900) : '';
        await MS.api.setPhoto(target, url); photoCache.set(photoKey(target), url); show(url);
        MS.toast && MS.toast(url ? 'Photo saved.' : 'Photo removed.');
      } catch (err) { alert('The photo was not saved: ' + err.message); }
      finally { spot.classList.remove('r-photo--busy'); }
    };
    const open = e => { e.preventDefault(); e.stopPropagation(); V.photoMenu(target, o.label, save); };   // never follow a link / open the card's window
    const spot = h('span', { class: 'r-photo ' + (o.cls || 'r-photo--circle') + (editable ? ' r-photo--editable' : ''),
      role: editable ? 'button' : null, tabindex: editable ? '0' : null,
      'aria-label': editable ? (hasPhoto(target) ? 'Change' : 'Add') + ' the photo of ' + (o.label || 'this') : null,
      title: editable ? (hasPhoto(target) ? 'Tap to change the photo' : 'Tap to add a photo') : null,
      onclick: editable ? open : null,
      onkeydown: editable ? e => { if (e.key === 'Enter' || e.key === ' ') open(e); } : null }, render(''), badge);
    const show = url => { spot.replaceChildren(render(url)); if (badge) spot.append(badge); };
    if (hasPhoto(target)) {
      const go = () => loadPhoto(target, url => { if (url) show(url); });
      if ('IntersectionObserver' in window) { const io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '200px' }); requestAnimationFrame(() => io.observe(spot)); }
      else go();
    }
    return spot;
  };

  // Inventory level as a square, the level written across its diagonal, coloured to match (Excess / Sufficient / Low / Out).
  V.levelSquare = st => h('span', { class: 'r-level-sq r-level-sq--' + st, role: 'img', 'aria-label': 'Level: ' + (MS.STATUS_LABEL[st] || st) },
    h('span', { class: 'r-level-sq-text' }, MS.STATUS_LABEL[st] || st));
  // Tool / consumable card for the use-category rows. Banner: name | Tool or Consumable, station(s), location(s) | level square.
  // Below it: the newest announcement in small italics (only if there is one; gone when it ends), then open reports.
  V.stockCard = function (it) {
    const st = it.stationId && D.station(it.stationId), cat = D.category(it.categoryId), status = D.effectiveStatus(it);
    const stations = D.stationsOf(it).map(x => (D.station(x) || {}).name).filter(Boolean).join(', ');
    const placeList = D.placesOf(it), places = placeList.map(p => p.name).join(', '), kind = (D.KINDS[it.kind] || { label: '' }).label;
    const bg = st && (st.color || st.bannerColor) ? V.bannerColor(st) : cat && safeColor(cat.color) ? V.bannerColor({ color: cat.color }) : '#e3e5e8';
    const choose = () => V.reportChooser(it);
    const placeLinks = placeList.map((p, i) => [i ? ', ' : '', h('a', { class: 'r-stock-loclink', href: '#/p/' + encodeURIComponent(p.id), onclick: e => e.stopPropagation() }, p.name)]);
    const banner = h('div', { class: 'r-plain r-banner r-banner--stock', role: 'button', tabindex: '0', onclick: choose,
        onkeydown: e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); choose(); } },
        'aria-label': it.name + ' (' + kind.toLowerCase() + (stations ? ', ' + stations : '') + ', ' + (MS.STATUS_LABEL[status] || status) + ')' },
      V.photoSpot(it.id, { label: it.name, cls: 'r-photo--circle r-photo--card' }),
      h('span', { class: 'r-banner-name' + (longName(it.name) ? ' r-banner-name--long' : '') + (D.alsoCalled(it) ? ' r-aka' : ''), title: D.alsoCalled(it) || null }, it.name),
      h('span', { class: 'r-stock-facts' }, h('span', { class: 'r-stock-kind' }, kind), stations ? h('span', { class: 'r-stock-st' }, stations) : null,
        places ? h('span', { class: 'r-stock-loc' }, placeLinks) : null, it.damaged ? MS.chip('damaged') : null),
      V.levelSquare(status));
    banner.style.setProperty('--banner', bg); banner.style.setProperty('--banner-fg', V.textOn(bg));
    const notes = D.notesOn(it.id, staffOn()), open = D.publicOpenFor(it.id);
    const ann = notes.length ? h('button', { type: 'button', class: 'r-plain r-stock-ann', onclick: choose },
      h('em', {}, notes[0].text), notes.length > 1 ? h('span', { class: 'r-stock-more' }, ' +' + (notes.length - 1) + ' more') : null) : null;
    const ob = V.boxOf('Open reports', open.map(r => Object.assign(reportLine(r, V.ago(r.ts)), { cls: 'r-line--open', onclick: choose })),
      { empty: h('button', { type: 'button', class: 'r-plain r-signup', onclick: choose }, 'Click here to report'), max: 3, moreHref: null });
    const hay = [it.name].concat(it.altNames || [], stations, places, it.categoryName || '', kind).join(' ').toLowerCase();
    const more = h('div', { class: 'r-stock-x', hidden: true }, V.stockDetails(it, notes));
    const toggle = h('button', { type: 'button', class: 'r-plain r-stock-toggle', 'aria-expanded': 'false', onclick: () => {
      const open = more.hidden; more.hidden = !open; toggle.setAttribute('aria-expanded', String(open)); toggle.textContent = open ? 'Show less ▴' : 'Expand ▾'; } }, 'Expand ▾');
    return h('article', { class: 'r-stcard r-stockcard r-itemcard r-itemcard--' + it.kind, id: 'card-' + it.id, 'data-search': hay, 'data-kind': it.kind },
      banner, ann, previewBox(ob.title, ob.compact, ob.full, false, false, ob.extra), more,
      h('div', { class: 'r-stock-foot' }, toggle, V.msdsFoot(it, true)));
  };
  // The expanded part of a card (and the top of its report window): every announcement, how it is counted, other names,
  // how to use it (Proper Use links; placeholder until there are some), and for staff the purchase link ([link] column).
  // "Proper Use" links (sheet column), or a placeholder until there are some.
  V.useLinks = function (it) {
    const links = (it.useLinks || []).filter(u => /^https:\/\//i.test(u));
    return links.length ? h('ul', { class: 'r-flat r-uselinks' }, links.map((u, i) => h('li', {}, h('a', { href: u, target: '_blank', rel: 'noopener' }, links.length > 1 ? 'Video / guide ' + (i + 1) : 'Video / guide'))))
      : h('p', { class: 'r-flat k-muted' }, 'Videos and guides coming soon.');
  };
  V.stockDetails = function (it, notes) {
    notes = notes || D.notesOn(it.id, staffOn());
    const lv = it.levels || {}, rules = [['excess', lv.excess], ['sufficient', lv.sufficient], ['low', lv.low]].filter(r => r[1]);
    const sec = (title, body) => h('div', { class: 'r-stock-sec' }, h('h4', {}, title), body);
    return [
      notes.length > 1 ? sec('Announcements', notes.map(n => h('p', { class: 'r-flat' }, h('em', {}, n.text)))) : null,
      rules.length ? sec('How we count it', h('p', { class: 'r-flat' }, rules.map(([k, t], i) => [i ? ' · ' : '', h('span', { class: 'r-level r-level--' + k }, MS.STATUS_LABEL[k] + ': ' + t)]))) : null,
      D.alsoCalled(it) ? sec('Other names', h('p', { class: 'r-flat' }, (it.altNames || []).join(', '))) : null,
      sec('How to use it', V.useLinks(it)),
      staffOn() ? sec('Staff', /^https?:\/\//i.test(it.link || '')
        ? h('a', { class: 'k-btn k-btn--secondary r-buy', href: it.link, target: '_blank', rel: 'noopener' }, 'Purchase more ›')
        : h('p', { class: 'r-flat k-muted r-buy' }, 'Purchase more: no link yet (add one in the sheet\'s [link] column).')) : null,
    ];
  };
  // One sliding row of cards (‹ ›) with a heading.
  V.stockRow = function (title, items, id) {
    const slider = h('div', { class: 'r-slider', tabindex: '0', 'aria-label': (typeof title === 'string' ? title : 'Items') }, items.map(V.stockCard));
    const btn = dir => h('button', { type: 'button', class: 'r-slide r-slide--' + (dir > 0 ? 'next' : 'prev'), 'aria-label': dir > 0 ? 'Show more' : 'Show previous',
      onclick: () => slider.scrollBy({ left: dir * Math.max(200, slider.clientWidth * 0.85), behavior: 'smooth' }) }, dir > 0 ? '›' : '‹');
    const prev = btn(-1), next = btn(1);
    const sync = () => { const max = slider.scrollWidth - slider.clientWidth - 2; prev.hidden = slider.scrollLeft <= 2; next.hidden = slider.scrollLeft >= max; };
    slider.addEventListener('scroll', sync, { passive: true }); requestAnimationFrame(sync); setTimeout(sync, 300);
    return h('section', { class: 'r-home-panel r-panel r-catrow', id }, h('div', { class: 'r-home-head' }, h('h2', {}, title), h('p', {}, V.count(items.length, 'item'))),
      h('div', { class: 'r-slider-wrap' }, prev, slider, next));
  };
  // One row per Use-Category: the category's symbol once, in the row heading; its items slide sideways (‹ ›).
  V.useCategoryRows = list => D.byUseCategory(list).map(([cat, items]) => {
    const slider = h('div', { class: 'r-slider', tabindex: '0', 'aria-label': (cat ? cat.name : 'No use-category') + ' items' }, items.map(V.stockCard));
    const btn = dir => h('button', { type: 'button', class: 'r-slide r-slide--' + (dir > 0 ? 'next' : 'prev'), 'aria-label': dir > 0 ? 'Show more' : 'Show previous',
      onclick: () => slider.scrollBy({ left: dir * Math.max(200, slider.clientWidth * 0.85), behavior: 'smooth' }) }, dir > 0 ? '›' : '‹');
    const prev = btn(-1), next = btn(1), wrap = h('div', { class: 'r-slider-wrap' }, prev, slider, next);
    const sync = () => { const max = slider.scrollWidth - slider.clientWidth - 2;
      prev.hidden = slider.scrollLeft <= 2; next.hidden = slider.scrollLeft >= max; };
    slider.addEventListener('scroll', sync, { passive: true }); requestAnimationFrame(sync); setTimeout(sync, 300);
    return h('section', { class: 'r-home-panel r-panel r-catrow' },
      h('div', { class: 'r-home-head' }, h('h2', {}, h('span', { class: 'r-catpanel' }, cat && cat.symbol ? V.catSymbol(cat, 'r-cat') : null, cat ? cat.name : 'No use-category')),
        h('p', {}, V.count(items.length, 'item'))), wrap);
  });
  V.useCategoryPanels = V.useCategoryRows;
  // Tools and Consumables (#/tc, the home page's "Missing or broken tool" button): every tool and consumable in the lab,
  // one sliding row per Use-Category, with search. Tools and consumables have no page of their own: tapping one opens
  // V.reportChooser, and the report is attached to it.
  let tcQuery = '', tcKind = '';
  V.stockPage = function (kind) {
    lastList = '/tc';
    if (kind !== undefined) tcKind = kind;
    const list = D.activeItems().filter(i => i.kind === 'tool' || i.kind === 'consumable');
    const rows = V.useCategoryRows(list), none = h('p', { class: 'r-tc-none', hidden: true }, 'Nothing matches. Try another word, or report it below.');
    const apply = () => {
      const words = tcQuery.toLowerCase().split(/\s+/).filter(Boolean);
      rows.forEach(row => {
        let shown = 0;
        row.querySelectorAll('.r-stockcard').forEach(c => {
          const ok = (!tcKind || c.dataset.kind === tcKind) && words.every(w => c.dataset.search.includes(w));
          c.hidden = !ok; if (ok) shown++;
        });
        row.hidden = !shown;
        const cnt = row.querySelector('.r-home-head p'); if (cnt) cnt.textContent = V.count(shown, 'item');
        const sl = row.querySelector('.r-slider'); if (sl) { sl.scrollLeft = 0; sl.dispatchEvent(new Event('scroll')); }
      });
      none.hidden = rows.some(r => !r.hidden);
      chips.forEach(c => c.setAttribute('aria-pressed', String(c.dataset.k === tcKind)));
    };
    const search = h('input', { type: 'search', id: 'tc-search', class: 'r-tc-search', placeholder: 'Search tools and consumables (name, station, location…)',
      'aria-label': 'Search tools and consumables', value: tcQuery, oninput: e => { tcQuery = e.target.value; apply(); } });
    const chip = (k, label) => h('button', { type: 'button', class: 'r-tc-chip', 'data-k': k, onclick: () => { tcKind = k; apply(); } }, label);
    const chips = [chip('', 'All'), chip('tool', 'Tools'), chip('consumable', 'Consumables')];
    const page = h('div', { class: 'r-wide' },
      V.back('/', 'All stations'),
      h('h1', {}, 'Tools and Consumables'),
      h('p', { class: 'k-lead' }, 'Tap the one that is missing, broken, or running low. Slide each row sideways to see more.'),
      h('div', { class: 'r-tc-bar' }, search, h('div', { class: 'r-tc-chips', role: 'group', 'aria-label': 'Show' }, chips)),
      none, rows,
      h('h2', { class: 'r-subhead' }, 'Something not listed?'),
      h('div', { class: 'k-row' }, ['problem', 'request', 'comment'].map(t => typeButton(t, 'general'))));
    apply();
    return page;
  };
  V.allStock = kind => V.stockPage(kind);
  // In-House tools and consumables (staff only): the In-House station's items in a plain top-to-bottom grid.
  V.inHouse = function () {
    lastList = '/inhouse';
    if (!staffOn()) return V.notFound();
    const sts = D.activeStations().filter(s => s.staffOnly), items = D.activeItems().filter(i => (i.kind === 'tool' || i.kind === 'consumable') && D.stationsOf(i).some(x => sts.some(s => s.id === x)));
    return h('div', { class: 'r-wide' },
      V.back('/', 'All stations'),
      h('h1', {}, 'In-House tools and consumables'),
      h('p', { class: 'k-lead' }, 'Staff only. ' + (items.length ? 'Tap one to report on it.' : 'Nothing is listed at an In-House station yet.')),
      h('div', { class: 'r-cards r-cards--stock' }, items.slice().sort(D.rowOrder).map(V.stockCard)));
  };
  // Report about one tool / consumable: what it is, its level rules, announcements and open reports, then the report choices.
  let chooserClose = null;
  V.reportChooser = function (it) {
    if (chooserClose) chooserClose();   // only one report window at a time
    MS.modal((box, close) => {
      chooserClose = () => { chooserClose = null; close(); };
      window.addEventListener('hashchange', close, { once: true });   // leaving the page closes it
      const stations = D.stationsOf(it).map(x => (D.station(x) || {}).name).filter(Boolean).join(', ');
      const places = D.placesOf(it).map(p => p.name).join(', '), status = D.effectiveStatus(it);
      const lv = it.levels || {}, rules = [['excess', lv.excess], ['sufficient', lv.sufficient], ['low', lv.low]].filter(r => r[1]);
      const notes = D.notesOn(it.id, staffOn()), open = D.publicOpenFor(it.id);
      box.classList.add('r-chooser');
      MS.append(box, [
        h('div', { class: 'r-chooser-head' }, h('div', {}, h('h2', { id: 'rc-title' }, it.name), D.alsoCalled(it) ? h('p', { class: 'k-muted r-flat' }, D.alsoCalled(it)) : null,
          h('p', { class: 'r-flat' }, [(D.KINDS[it.kind] || {}).label, stations, places ? 'Kept at: ' + places : ''].filter(Boolean).join(' · '))), V.levelSquare(status)),
        it.damaged ? h('p', {}, MS.chip('damaged'), ' One is reported damaged.') : null,
        rules.length ? h('p', { class: 'r-levels' }, h('strong', {}, 'How we count it: '),
          rules.map(([k, t], i) => [i ? ' · ' : '', h('span', { class: 'r-level r-level--' + k }, MS.STATUS_LABEL[k] + ': ' + t)])) : null,
        notes.length ? h('div', { class: 'r-chooser-sec' }, h('h3', {}, 'Announcements'), notes.map(n => h('p', { class: 'r-stock-ann r-flat' }, h('em', {}, n.text)))) : null,
        open.length ? h('div', { class: 'r-chooser-sec' }, h('h3', {}, 'Already reported'),
          open.map(r => h('p', { class: 'r-flat' }, h('strong', {}, D.REPORT_TYPES[r.type].short + ': '), r.summary || D.REPORT_TYPES[r.type].label, h('small', { class: 'k-muted' }, ' · ' + V.ago(r.ts))))) : null,
        (it.useLinks || []).length ? h('div', { class: 'r-chooser-sec' }, h('h3', {}, 'How to use it'), V.useLinks(it)) : null,
        D.msdsOf(it).length ? h('div', { class: 'r-chooser-sec' }, h('h3', {}, 'Safety data (MSDS)'), V.msdsLinks(D.msdsOf(it))) : null,
        h('h3', { id: 'r-report-types' }, 'What would you like to tell us?'),
        h('div', { class: 'r-types' }, D.typesFor(it).map(t => { const b = typeButton(t, it.id, true, it); b.addEventListener('click', close); return b; })),
        h('div', { class: 'k-row' }, h('button', { type: 'button', class: 'k-btn k-btn--secondary', onclick: close }, 'Cancel'))]);
    });
  };
  V.station = function (id) {
    if (id === 'general') { const g = D.generalStation(); if (!g) return V.general(); id = g.id; }
    lastList = '/s/' + id;
    const st = D.station(id); if (!st) return V.notFound();
    const items = D.itemsAtStation(id), eq = items.filter(i => i.kind === 'equipment');
    const ord = (a, b) => (b.stationCentered ? 1 : 0) - (a.stationCentered ? 1 : 0) || (a.sheetOrder || 0) - (b.sheetOrder || 0);
    const gear = items.filter(i => i.kind === 'tool'), cons = items.filter(i => i.kind === 'consumable');
    const issues = list => { const n = D.troubleCount(list); return n ? '⚠ ' + n + ' need' + (n === 1 ? 's' : '') + ' attention' : '✓ All good'; };
    return h('div', { class: 'r-wide' },
      V.back('/', 'All stations'),
      V.stationHead(st),
      gear.length + cons.length ? V.stockRow('Tools and consumables at this station', gear.concat(cons).sort(D.rowOrder), 'st-stock') : null,
      eq.length ? V.panel(eq.length === 1 ? 'Machine' : 'Machines', 'Tap a machine to report on it.', V.cardGrid(eq.slice().sort(ord).map(i => V.itemCard(i))), 'st-machines') : null,
      h('h2', { class: 'r-subhead' }, eq.length ? 'Or report something else' : 'What would you like to report?'),
      h('nav', { class: 'r-actions r-actions--station', 'aria-label': 'Other reports' },
        D.commonAtStation(id).map(cr => reportBtn(cr.label, 'wrench', () => go('/new/problem/station:' + id + '/' + cr.id), 'r-action--common', cr.hint)),
        gear.length ? reportBtn('Report missing or broken tool', 'wrench', () => go('/s/' + id + '/tools'), '', issues(gear)) : null,
        cons.length ? reportBtn('Report low consumable', 'box', () => go('/s/' + id + '/supplies'), '', issues(cons)) : null,
        reportBtn('Other', 'chat', () => go('/s/' + id + '/other'), '', 'A problem, request or comment'),
        reportBtn('Incident', 'warn', () => go('/incident/s/' + id), 'r-action--incident', 'Someone got hurt, or nearly did')),
      V.badgeStrip(D.badgesAtStation(id), 'Badges for this station'),
      V.workshopsBox(D.workshopsFor({ stationId: id }), 'Workshops at this station'));
  };
  // Sub-pages reached from the station page.
  V.stationPart = function (id, part) {
    lastList = '/s/' + id + '/' + part;
    const st = D.station(id); if (!st) return V.notFound();
    const items = D.itemsAtStation(id);
    // Full tools / consumables pages: grouped by Use-Category.
    const page = (title, lead, list, empty) => h('div', { class: 'r-wide' }, V.back('/s/' + id, st.name), V.stationHead(st),
      h('h2', { class: 'r-subhead' }, title), list.length ? h('p', { class: 'k-lead' }, lead) : h('p', {}, empty),
      V.useCategoryPanels(list), notListed(id));
    if (part === 'tools' || part === 'accessories') {   // "accessories" = older links
      return page('Tools', 'Tap the one that is missing or broken.', items.filter(i => i.kind === 'tool'), 'No tools are listed for this station.');
    }
    if (part === 'supplies') {
      return page('Consumables', 'Tap the one that is running low or out.', items.filter(i => i.kind === 'consumable'), 'No consumables are listed for this station.');
    }
    if (part === 'other') {
      return h('div', { class: 'r-wide' }, V.back('/s/' + id, st.name), V.stationHead(st), h('h2', { class: 'r-subhead' }, 'What would you like to tell us?'),
        h('div', { class: 'r-types' }, ['problem', 'request', 'comment'].map(t => typeButton(t, 'station:' + id, true))));
    }
    return V.notFound();
  };
  const notListed = id => [h('h2', {}, 'Not listed here?'),
    h('div', { class: 'k-row' }, ['problem', 'request', 'comment'].map(t => typeButton(t, 'station:' + id)))];
  // General Tools and Consumables (only used when the Stations tab has no "General" station): items not given a
  // station or a place, grouped by Use-Category. Tools are square tiles, consumables round ones.
  V.GENERAL_TITLE = 'General Tools and Consumables';
  V.general = function () {
    lastList = '/s/general';
    const items = D.generalItems(), tc = items.filter(i => i.kind === 'tool' || i.kind === 'consumable');
    const others = items.filter(i => !(i.kind === 'tool' || i.kind === 'consumable'));
    const abc = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    return h('div', { class: 'r-wide' },
      V.back('/', 'All stations'),
      h('div', { class: 'r-head' }, V.symbol(null, 'r-sym r-sym--big'), h('h1', {}, V.GENERAL_TITLE)),
      tc.length ? h('p', { class: 'k-lead' }, 'Tap the one that is missing, broken or running low.') : null,
      V.useCategoryPanels(tc),
      others.length ? V.panel('Other items', null, V.cardGrid(others.slice().sort(abc).map(i => V.itemCard(i)))) : null,
      h('h2', { class: 'r-subhead' }, 'Something not listed?'),
      h('div', { class: 'k-row' }, D.TYPES_FOR.general.map(t => typeButton(t, 'general'))));
  };
  // Border = the category's colour (Categories tab, Color column). Running low: amber slash. Out / missing: crimson X.
  const safeColor = c => /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '';
  const SVG = 'http://www.w3.org/2000/svg';
  function mark(kind, round) {
    const svg = document.createElementNS(SVG, 'svg'), a = round ? 22 : 12, b = 100 - a;
    svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('class', 'r-mark r-mark--' + kind); svg.setAttribute('aria-hidden', 'true');
    const line = (x1, y1, x2, y2) => { const l = document.createElementNS(SVG, 'line');
      [['x1', x1], ['y1', y1], ['x2', x2], ['y2', y2]].forEach(([k, v]) => l.setAttribute(k, v)); svg.appendChild(l); };
    line(a, b, b, a); if (kind === 'out') line(a, a, b, b);
    return svg;
  }
  function shapeTile(it) {
    const open = D.publicOpenFor(it.id).length, kind = it.kind === 'tool' ? 'tool' : 'consumable', st = D.effectiveStatus(it);
    const color = safeColor((D.category(it.categoryId) || {}).color);
    const el = h('button', { class: 'r-shape r-shape--' + kind, onclick: () => go('/i/' + it.id),
      'aria-label': it.name + ' (' + D.KINDS[it.kind].label.toLowerCase() + ', ' + (MS.STATUS_LABEL[st] || st) + ')' },
      h('span', { class: 'r-shape-name' }, it.name),
      h('span', {}, MS.chip(st), it.damaged ? [' ', MS.chip('damaged')] : null),
      open ? h('small', { class: 'r-open' }, V.count(open, 'open report')) : null,
      st === 'low' ? mark('low', kind === 'consumable') : st === 'out' ? mark('out', kind === 'consumable') : null);
    if (color) el.style.setProperty('--cat', color);
    return el;
  }

  // ---------- 3. Storage locations: every storage spot in the lab, one row each, with what is kept there ----------
  // Rows: the Locations tab in sheet order (empty ones too), then rooms / stations / other places that hold items.
  // Each row: a photo circle (staff tap to set it), the name, its room and the Locations tab's Description, then the cards.
  const placeInfo = p => {
    const l = p.type === 'location' ? (D.all.locations || []).find(x => x.id === p.id) : null, f = (l && l.fields) || {};
    return { room: l ? l.room || '' : '', desc: f.Description || f.description || '' };
  };
  const placeHead = (p, big) => {
    const st = p.type === 'station' && D.station(p.id), info = placeInfo(p);
    const pic = p.type === 'location' ? V.photoSpot('place:' + p.id, { label: p.name, cls: 'r-photo--circle r-photo--place' + (big ? ' r-photo--big' : '') })
      : st ? V.symbol(st, 'r-sym r-photo--place') : h('span', { class: 'r-photo r-photo--circle r-photo--place' }, h('span', { class: 'r-photo-empty', 'aria-hidden': 'true' }));
    return h('div', { class: 'r-placehead' }, pic, h('div', { class: 'r-placehead-text' },
      big ? h('h1', {}, p.name) : h('h2', {}, h('a', { class: 'r-plain', href: '#/p/' + encodeURIComponent(p.id) }, p.name)),
      h('p', { class: 'r-flat r-place-sub' }, [p.type === 'location' ? 'Storage location' : placeSub(p), info.room ? 'Room: ' + info.room : ''].filter(Boolean).join(' · ')),
      info.desc ? h('p', { class: 'r-flat r-place-desc' }, info.desc) : staffOn() ? h('p', { class: 'r-flat k-muted r-place-desc' }, 'No description yet (Locations tab, Description column).') : null));
  };
  V.storagePlaces = function () {
    const locs = (D.all.locations || []).filter(l => l.name).map(l => ({ type: 'location', id: l.id, name: l.name }));
    return locs.concat(D.places().filter(p => p.type !== 'location'));
  };
  V.places = function () {
    lastList = '/places';
    return h('div', { class: 'r-wide' },
      V.back('/', 'All stations'),
      h('h1', {}, 'Storage locations'),
      h('p', { class: 'k-lead' }, 'Where things are kept. Slide a row sideways to see everything stored there; tap one to report on it.'),
      V.storagePlaces().map(p => {
        const items = D.placeItems(p.id).filter(i => i.kind === 'tool' || i.kind === 'consumable').sort(D.rowOrder);
        const slider = items.length ? V.stockRow(p.name, items).querySelector('.r-slider-wrap') : h('p', { class: 'r-place-empty' }, 'Nothing is listed here yet.');
        return h('section', { class: 'r-home-panel r-panel r-catrow r-placerow', id: 'place-' + p.id.replace(/[^A-Za-z0-9_-]/g, '_') },
          h('div', { class: 'r-home-head' }, placeHead(p), h('p', {}, V.count(items.length, 'item'))), slider);
      }));
  };
  V.place = function (placeId) {
    lastList = '/p/' + encodeURIComponent(placeId);
    const p = V.storagePlaces().find(x => x.id === placeId); if (!p) return V.notFound();
    const items = D.placeItems(placeId).filter(i => i.kind === 'tool' || i.kind === 'consumable').sort(D.rowOrder);
    return h('div', { class: 'r-wide' },
      V.back('/places', 'Storage locations'),
      placeHead(p, true),
      notesHere('place:' + placeId),
      items.length ? h('div', { class: 'r-cards r-cards--stock' }, items.map(V.stockCard)) : h('p', {}, 'Nothing is listed here yet.'),
      h('h2', { class: 'r-subhead' }, 'Something not listed?'),
      h('div', { class: 'k-row' }, ['request', 'comment'].map(t => typeButton(t, 'general'))));
  };

  function itemTile(it, opts) {
    opts = opts || {};
    const open = D.publicOpenFor(it.id).length, notes = D.notes(it);
    const sub = it.kind === 'equipment'
      ? [it.commonName && it.commonName !== it.name.replace(/ #\d+$/, '') ? it.commonName : '', it.model].filter(Boolean).join(' · ')
      : (D.KINDS[it.kind] || { label: '' }).label + (opts.showCat !== false && it.categoryName ? ' · ' + it.categoryName : '');
    const st = it.stationId && D.station(it.stationId);
    return accent(h('button', { class: 'k-tile' + (opts.main ? ' r-tile--main' : ''), onclick: () => go('/i/' + it.id) },
      (it.kind === 'tool' || it.kind === 'consumable') && D.category(it.categoryId) && D.category(it.categoryId).symbol ? V.catSymbol(D.category(it.categoryId)) : null,
      h('span', {}, h('span', { class: 'k-name' + (D.alsoCalled(it) ? ' r-aka' : ''), title: D.alsoCalled(it) || null }, it.name), sub ? h('small', {}, sub) : null, h('br'),
        MS.chip(D.effectiveStatus(it)), it.damaged ? [' ', MS.chip('damaged')] : null,
        notes.length && !it.damaged ? h('small', { class: 'r-open' }, ' ' + notes[0]) : null,
        open ? h('small', { class: 'r-open' }, ' ' + V.count(open, 'open report')) : null)), st && st.color);
  }

  // ---------- 4. Item page ----------
  V.item = function (id) {
    const it = D.item(id); if (!it || it.retired) return V.notFound();
    if (it.kind === 'tool' || it.kind === 'consumable') { const pg = V.stockPage(); setTimeout(() => V.reportChooser(it), 0); return pg; }
    const allPage = { '/tools': 'All tools', '/consumables': 'All consumables' }[lastList];
    const open = D.publicOpenFor(it.id), home = allPage ? { route: lastList, name: allPage } : D.homeOf(it, lastList), homes = D.homesOf(it), notes = D.notes(it), cat = D.category(it.categoryId);
    const homeSt = (home.route.match(/^\/s\/(ST-[^/]+)/) || [])[1] || it.stationId;
    const head = homeSt ? V.symbol(D.station(homeSt), 'r-sym r-sym--big') : cat && cat.symbol ? V.catSymbol(cat, 'r-cat r-cat--big') : V.symbol(null, 'r-sym r-sym--big');
    const facts = [
      it.kind === 'equipment' ? (it.location ? 'Kept at: ' + it.location + (it.subloc ? ' (' + it.subloc + ')' : '') : '')
        : (it.places && it.places.length ? 'Kept at: ' + it.places.join(', ') : '')].filter(Boolean);
    const lv = it.levels || {}, rules = [['excess', lv.excess], ['sufficient', lv.sufficient], ['low', lv.low]].filter(r => r[1]);
    const needs = it.kind === 'equipment' ? D.toolsNeededBy(it) : [];
    const exp = it.kind === 'consumable' ? D.expiryState(it) : null;
    return h('div', { class: 'r-wide r-itempage' },
      V.back(home.route, home.name),
      V.cardGrid([V.itemCard(it, { open: true })], 'r-cards--single'),
      notes.length ? h('p', { class: 'k-muted' }, notes.join(' · ')) : null,
      facts.length ? h('p', { class: 'k-muted' }, facts.join(' · ')) : null,
      V.useAloneLine(it),
      it.kind === 'equipment' ? V.workshopsBox(D.workshopsFor({ itemId: it.id }), 'Workshops for this machine') : null,
      (() => { const other = homes.filter(x => x.route !== home.route && x.route.startsWith('/s/ST-'));
        return other.length ? h('p', { class: 'k-muted' }, 'Also at: ' + other.map(x => x.name.replace(/ (tools & accessories|tools|consumables)$/, '')).join(', ')) : null; })(),
      rules.length ? h('div', { class: 'k-card r-levels' }, h('strong', {}, 'How we count it: '),
        rules.map(([k, t, lab], i) => [i ? ' · ' : '', h('span', { class: 'r-level r-level--' + k }, (lab || MS.STATUS_LABEL[k]) + ': ' + t)])) : null,
      needs.length ? h('div', { class: 'k-card r-levels' }, h('strong', {}, 'Needs: '),
        needs.map((a, i) => [i ? ' · ' : '', a.name + ' ', MS.chip(a.status), a.damaged ? [' ', MS.chip('damaged')] : null])) : null,
      exp && exp.state !== 'ok' ? h('p', { class: 'k-banner' + (exp.state === 'expired' ? ' k-banner--bad' : '') },
        exp.state === 'expired' ? 'Past its expiry date (' + it.expires + ').' : 'Expires ' + it.expires + '.') : null,
      h('h2', { id: 'r-report-types' }, 'What would you like to tell us?'),
      h('div', { class: 'r-types' },
        D.commonFor(it).map(cr => h('button', { class: 'k-btn r-typebtn r-typebtn--common', onclick: () => go('/new/problem/' + it.id + '/' + cr.id) },
          h('span', { class: 'r-typebtn-label' }, cr.label), cr.hint ? h('small', {}, cr.hint) : null)),
        D.typesFor(it).map(t => typeButton(t, it.id, true, it))));
  };

  // A big type button can show the item's own rule ("Low when: fewer than 5").
  function typeButton(type, target, big, it) {
    const T = D.REPORT_TYPES[type];
    let help = T.help, label = T.label;
    const lv = it && it.levels && it.levels[type === 'out' ? 'out' : type];
    if (lv) help = (MS.STATUS_LABEL[type] || T.short) + ' means: ' + lv;
    const cls = (big ? 'k-btn r-typebtn' : 'k-btn k-btn--secondary') + (type === 'incident' ? ' k-btn--danger' : '');
    const onclick = type === 'incident' ? () => go('/incident/i/' + encodeURIComponent(target)) : () => go('/new/' + type + '/' + encodeURIComponent(target));
    return h('button', { class: cls, onclick }, big ? [h('span', { class: 'r-typebtn-label' }, label), help ? h('small', {}, help) : null] : T.short);
  }

  // ---------- 5. Report form ----------
  const QUICK = ['missing', 'damaged', 'tooldamaged', 'low', 'out']; // summary optional: the type says it all
  V.form = function (type, target, commonId) {
    const T = D.REPORT_TYPES[type]; if (!T || type === 'incident') return V.notFound();
    let it = null, stationId = null;
    if (target.startsWith('station:')) { stationId = target.slice(8); if (!D.station(stationId)) return V.notFound(); }
    else if (target !== 'general') { it = D.item(target); if (!it || it.retired) return V.notFound(); }
    if (!D.typesFor(it).includes(type)) return V.notFound();
    let cr = null;
    if (commonId) { try { cr = D.checkCommon(commonId, type, it, stationId); } catch (e) { return V.notFound(); } }
    const where = it ? it.name : (stationId ? D.station(stationId).name + ' (station)' : 'General');
    const listPage = lastList && (lastList === '/tc' || lastList === '/inhouse' || lastList.startsWith('/s/') || lastList.startsWith('/p/')) ? lastList : '/tc';
    const backHref = it ? (it.kind === 'tool' || it.kind === 'consumable' ? listPage : '/i/' + it.id) : stationId ? '/s/' + stationId : '/';
    const quick = QUICK.includes(type) || !!cr;
    const flagged = cr && cr.on === 'station' ? cr.itemIds.map(D.item).filter(x => x && !x.retired) : [];
    // Google version: people signed in on their own phone are recorded by email; only the shared podium asks for an ID.
    const needsId = MS.mode !== 'google' || !MS.me || MS.me.needsId;
    let photo = null;

    const summary = h('input', { class: 'k-input', id: 'f-summary', maxlength: '120', autocomplete: 'off',
      placeholder: quick ? 'Add a word or two if you like' : 'For example: ' + example(type, it) });
    const details = h('textarea', { class: 'k-input', id: 'f-details', maxlength: '2000' });
    const rid = h('input', { class: 'k-input', id: 'f-id', autocomplete: 'off', inputmode: 'text', maxlength: '32', spellcheck: 'false',
      onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); summary.value || quick ? submit() : summary.focus(); } } });
    const anon = h('input', { type: 'checkbox', id: 'f-anon' });
    const err = h('div', { class: 'k-err', role: 'alert' });
    const preview = h('div', { class: 'r-photo-preview' });
    const fileIn = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'r-hidden', id: 'f-photo',
      onchange: async () => {
        const f = fileIn.files[0]; if (!f) return;
        try { photo = await V.shrinkPhoto(f); preview.replaceChildren(h('img', { class: 'k-photo', src: photo, alt: 'Your photo' }),
          h('button', { class: 'k-link', type: 'button', onclick: () => { photo = null; fileIn.value = ''; preview.replaceChildren(); } }, 'Remove photo')); }
        catch (e) { preview.replaceChildren(h('p', { class: 'k-err' }, 'That photo could not be used.')); }
      } });
    const send = h('button', { class: 'k-btn', type: 'submit' }, 'Send report');

    async function submit(e) {
      if (e) e.preventDefault();
      err.textContent = '';
      const s = summary.value.trim(), idv = rid.value.trim();
      if (!s && !quick) { err.textContent = 'Please say briefly what is going on.'; summary.focus(); return; }
      const sw = needsId && D.swipeActive && D.swipeActive();   // swiped a lab card at the podium: tied to that person
      if (needsId && !sw && !V.validId(idv)) { err.textContent = MS.config.idHelp; rid.focus(); return; }
      send.disabled = true;
      try {
        const sum = cr ? (s ? cr.label + ': ' + s : cr.label).slice(0, 120) : s || (quick ? T.label : '');
        const r = await D.createReport({ type, itemId: it && it.id, stationId, summary: sum, details: details.value,
          photo, reporterId: needsId && !sw ? idv : '', swipe: sw ? sw.id : undefined, anonymous: anon.checked, commonId: cr ? cr.id : undefined });
        go('/thanks/' + r.ref);
      } catch (ex) { send.disabled = false; err.textContent = 'Could not save: ' + (ex.message || ex); }
    }
    const rule = it && it.levels && it.levels[type] ? h('p', { class: 'k-banner' }, MS.STATUS_LABEL[type] + ' means: ' + it.levels[type]) : null;
    return h('form', { class: 'r-form', onsubmit: submit, novalidate: true },
      V.back(backHref, it && (it.kind === 'tool' || it.kind === 'consumable') ? (backHref === '/tc' ? 'Tools and Consumables' : 'Back to the list') : where),
      h('h1', {}, cr ? cr.label : T.label), h('p', { class: 'k-lead' }, 'About: ', h('strong', {}, where)), rule,
      cr && cr.hint ? h('p', { class: 'k-muted' }, cr.hint) : null,
      flagged.length ? h('p', { class: 'k-banner' }, 'Sending this marks ' + (flagged.length === 1 ? flagged[0].name : 'these machines') + ' as Reported until staff check'
        + (flagged.length === 1 ? ' it' : ' them') + (flagged.length > 1 ? ': ' + flagged.map(x => x.name).join(', ') : '') + '.') : null,
      h('div', { class: 'k-field' }, h('label', { for: 'f-summary' }, quick ? 'Anything to add? (optional)' : 'What is going on?'), summary),
      h('div', { class: 'k-field' }, h('label', { for: 'f-details' }, 'More details (optional)'), details),
      h('div', { class: 'k-field' }, h('label', {}, 'Photo (optional)'),
        h('label', { class: 'k-btn k-btn--secondary', for: 'f-photo' }, '📷 Take or choose a photo'), fileIn, preview),
      needsId ? V.whoBlock(rid)
        : h('p', { class: 'k-muted r-asme' }, 'Reporting as ', h('strong', {}, MS.me.email), '. Staff use it only to follow up with you.'),
      h('label', { class: 'k-check' }, anon, 'Hide my identity'),
      h('p', { class: 'k-hint r-anonhint' }, MS.mode === 'google'
        ? 'If checked, staff see "Anonymous" instead of your ' + (needsId ? 'ID' : 'name') + '. It is still kept on file; only an Admin can look it up, and every look is recorded.'
        : 'If checked, your ID is not shown to anyone at the lab or in exports. It is still kept on file, and only a senior administrator can look it up.'),
      err,
      h('div', { class: 'k-row' }, send, h('a', { class: 'k-btn k-btn--secondary', href: '#' + backHref }, 'Cancel')));
  };
  // Podium report forms: "Your ID number", or, once someone has swiped their lab card, who the report is tied to.
  // Redraws itself when a card is swiped while the form is open (the typed report stays).
  V.whoBlock = function (rid) {
    const wrap = h('div', { class: 'r-who-block' });
    const draw = () => {
      if (!wrap.isConnected && wrap.dataset.drawn) { document.removeEventListener('ms-swipe', draw); return; }
      wrap.dataset.drawn = '1';
      const sw = D.swipeActive && D.swipeActive();
      wrap.replaceChildren(sw
        ? h('p', { class: 'k-muted r-asme', id: 'f-swiped' }, 'Reporting as ', h('strong', {}, sw.name), ' (lab card). Staff use it only to follow up with you. ',
          h('button', { class: 'k-link', type: 'button', onclick: () => { D.swipe = null; draw(); } }, 'Not you?'))
        : h('div', { class: 'k-field' }, h('label', { for: rid.id }, 'Your ID number'), rid,
          h('span', { class: 'k-hint' }, MS.mode === 'google' ? 'Swipe your lab card, or type your ID number. Staff use it only to follow up with you.' : 'Type it or scan your card. Staff use it only to follow up with you.')));
    };
    draw(); document.addEventListener('ms-swipe', draw);
    return wrap;
  };
  function example(type, it) {
    if (type === 'request') return 'Could we get more 3 mm plywood?';
    if (type === 'comment') return 'The new layout works well';
    return it && it.kind === 'equipment' ? 'Will not turn on' : 'What happened';
  }
  // ID format is not decided yet: accept 3-32 letters/digits (a scanner just types into the field).
  V.validId = v => /^[A-Za-z0-9-]{3,32}$/.test(v);

  V.shrinkPhoto = function (file, maxPx) {
    const max = maxPx || MS.config.photoMaxPx, q = MS.config.photoQuality;
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', q));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('bad image')); };
      img.src = url;
    });
  };

  // ---------- Incident report ----------
  // from: '' (main page: pick the stations), 's/<stationId>' (that station is filled in and the question skipped),
  // or 'i/<itemId>' (that machine and its station are filled in).
  V.incident = function (from) {
    let fixedStation = null, fixedItem = null;
    if (from && from.startsWith('s/')) { fixedStation = D.station(from.slice(2)); if (!fixedStation) return V.notFound(); }
    if (from && from.startsWith('i/')) { fixedItem = D.item(decodeURIComponent(from.slice(2))); if (!fixedItem) return V.notFound(); fixedStation = fixedItem.stationId ? D.station(fixedItem.stationId) : null; }
    const backHref = fixedItem ? '/i/' + fixedItem.id : fixedStation ? '/s/' + fixedStation.id : '/';
    const needsId = MS.mode !== 'google' || !MS.me || MS.me.needsId;
    const err = h('div', { class: 'k-err', role: 'alert' });
    const radios = (name, opts) => h('div', { class: 'r-radios', role: 'radiogroup' }, opts.map((o, i) =>
      h('label', { class: 'k-check' }, h('input', { type: 'radio', name, value: o, id: name + '-' + i }), o)));
    const picked = name => { const x = document.querySelector('input[name="' + name + '"]:checked'); return x ? x.value : ''; };
    const field = (label, el, hint) => h('div', { class: 'k-field' }, h('label', {}, label), el, hint ? h('span', { class: 'k-hint' }, hint) : null);
    const pad = n => String(n).padStart(2, '0'), d = new Date();
    const when = h('input', { class: 'k-input', type: 'datetime-local', id: 'in-when', value: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) });
    // stations: skipped when we came from a station; otherwise tick any number (or "not at a station")
    const stationBoxes = fixedStation ? null : h('div', { class: 'r-stationpick' },
      D.activeStations().map(st => h('label', { class: 'k-check' }, h('input', { type: 'checkbox', name: 'in-st', value: st.id, onchange: drawMachines }), st.name)),
      h('label', { class: 'k-check' }, h('input', { type: 'checkbox', name: 'in-st', value: 'none', id: 'in-st-none', onchange: drawMachines }), 'Not at a station'));
    const stationIds = () => fixedStation ? [fixedStation.id] : [...document.querySelectorAll('input[name="in-st"]:checked')].map(x => x.value).filter(v => v !== 'none');
    const machinesBox = h('div', { class: 'r-stationpick' });
    function drawMachines() {
      const chosen = new Set([...document.querySelectorAll('input[name="in-m"]:checked')].map(x => x.value));
      if (fixedItem) chosen.add(fixedItem.name);
      const eq = stationIds().flatMap(id => D.itemsAtStation(id).filter(i => i.kind === 'equipment' && !i.retired));
      machinesBox.replaceChildren(...(eq.length ? eq.map(i => h('label', { class: 'k-check' }, h('input', { type: 'checkbox', name: 'in-m', value: i.name, checked: chosen.has(i.name) }), i.name))
        : [h('span', { class: 'k-muted' }, fixedStation || stationIds().length ? 'No machines listed for this station.' : 'Choose a station above to list its machines.')]));
    }
    const hurtWrap = h('div', { class: 'k-stack r-hurt', hidden: true });
    const hurt = radios('in-hurt', D.INCIDENT_HURT);
    hurt.addEventListener('change', () => { hurtWrap.hidden = picked('in-hurt') !== 'Yes'; });
    const who = h('input', { class: 'k-input', id: 'in-who', maxlength: '100' }), injury = h('input', { class: 'k-input', id: 'in-injury', maxlength: '200', placeholder: 'e.g. small cut on left hand, minor burn' });
    MS.append(hurtWrap, [field('Who was hurt? (name, optional)', who), field('What was the injury?', injury),
      field('Was first aid given?', radios('in-aid', D.INCIDENT_FIRSTAID)), field('Any further care?', radios('in-care', D.INCIDENT_CARE))]);
    const what = h('textarea', { class: 'k-input', id: 'in-what', maxlength: '1500', rows: '5', placeholder: 'What were you doing, and what happened?' });
    const witnesses = h('input', { class: 'k-input', id: 'in-witnesses', maxlength: '200' });
    const after = h('textarea', { class: 'k-input', id: 'in-after', maxlength: '500', rows: '2', placeholder: 'e.g. machine turned off, area cleaned up, staff told' });
    const rid = h('input', { class: 'k-input', id: 'in-id', autocomplete: 'off', maxlength: '32', spellcheck: 'false' });
    const anon = h('input', { type: 'checkbox', id: 'in-anon' });
    let photo = null;
    const preview = h('div', { class: 'r-photo-preview' });
    const fileIn = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'r-hidden', id: 'in-photo', onchange: async () => {
      const f = fileIn.files[0]; if (!f) return;
      try { photo = await V.shrinkPhoto(f); preview.replaceChildren(h('img', { class: 'k-photo', src: photo, alt: 'Your photo' }),
        h('button', { class: 'k-link', type: 'button', onclick: () => { photo = null; fileIn.value = ''; preview.replaceChildren(); } }, 'Remove photo')); }
      catch (e) { preview.replaceChildren(h('p', { class: 'k-err' }, 'That photo could not be used.')); } } });
    const send = h('button', { class: 'k-btn k-btn--danger', type: 'submit', id: 'in-send' }, 'Send incident report');
    async function submit(e) {
      e.preventDefault(); err.textContent = '';
      const a = { when: when.value, stationIds: stationIds(), machines: [...document.querySelectorAll('input[name="in-m"]:checked')].map(x => x.value),
        kind: picked('in-kind'), hurt: picked('in-hurt'), who: who.value.trim(), injury: injury.value.trim(), firstAid: picked('in-aid'), care: picked('in-care'),
        what: what.value.trim(), witnesses: witnesses.value.trim(), after: after.value.trim() };
      const fail = (m, el) => { err.textContent = m; if (el) el.scrollIntoView({ block: 'center' }); };
      if (!fixedStation && !document.querySelector('input[name="in-st"]:checked')) return fail('Which station was in use? Tick one or more, or "Not at a station".', stationBoxes);
      if (!a.kind) return fail('Choose what kind of incident it was.');
      if (!a.hurt) return fail('Say whether anyone was hurt.');
      if (!a.what) return fail('Please describe what happened.', what);
      const sw = needsId && D.swipeActive && D.swipeActive();
      if (needsId && !sw && !V.validId(rid.value.trim())) return fail(MS.config.idHelp, rid);
      send.disabled = true;
      try {
        const r = await D.createReport({ type: 'incident', stationId: a.stationIds.join(','), summary: (a.kind + (a.hurt === 'Yes' ? ' (someone hurt)' : '') + ': ' + a.what).slice(0, 120),
          details: D.incidentDetails(a), photo, reporterId: needsId && !sw ? rid.value.trim() : '', swipe: sw ? sw.id : undefined, anonymous: anon.checked });
        go('/thanks/' + r.ref);
      } catch (ex) { send.disabled = false; fail('Could not save: ' + (ex.message || ex)); }
    }
    setTimeout(drawMachines, 0);
    return h('form', { class: 'r-form r-incident', onsubmit: submit, novalidate: true },
      V.back(backHref, fixedItem ? fixedItem.name : fixedStation ? fixedStation.name : 'All stations'),
      h('h1', {}, 'Incident report'),
      h('div', { class: 'k-banner k-banner--bad' }, h('strong', {}, 'If anyone is hurt or in danger, get help first. '),
        'Call 911 for a life-threatening emergency, or Wesleyan Public Safety at ', h('a', { href: 'tel:8606853333' }, '860-685-3333'), ' (x3333 on a campus phone). Then tell a staff member.'),
      fixedStation ? h('p', { class: 'k-lead' }, 'Station: ', h('strong', {}, fixedStation.name)) : field('Which station was in use at the time? (tick all that apply)', stationBoxes),
      field('When did it happen?', when),
      field('Machine(s) involved (optional)', machinesBox),
      field('What kind of incident?', radios('in-kind', D.INCIDENT_KINDS)),
      field('Was anyone hurt?', hurt), hurtWrap,
      field('What happened?', what),
      field('Who else was there? (optional)', witnesses, 'Names of anyone who saw it or was involved.'),
      field('What was done afterward? (optional)', after),
      h('div', { class: 'k-field' }, h('label', {}, 'Photo (optional)'), h('label', { class: 'k-btn k-btn--secondary', for: 'in-photo' }, '📷 Take or choose a photo'), fileIn, preview),
      needsId ? V.whoBlock(rid)
        : h('p', { class: 'k-muted r-asme' }, 'Reporting as ', h('strong', {}, MS.me.email), '. Staff use it only to follow up with you.'),
      h('label', { class: 'k-check' }, anon, 'Hide my identity'),
      h('p', { class: 'k-hint r-anonhint' }, MS.mode === 'google'
        ? 'If checked, staff see "Anonymous" instead of your ' + (needsId ? 'ID' : 'name') + '. It is still kept on file; only an Admin can look it up, and every look is recorded.'
        : 'If checked, your ID is not shown to anyone at the lab or in exports. It is still kept on file, and only a senior administrator can look it up.'),
      err, h('div', { class: 'k-row' }, send, h('a', { class: 'k-btn k-btn--secondary', href: '#' + backHref }, 'Cancel')));
  };

  // ---------- 6. Thanks (auto-closes) ----------
  // ---------- Badges ----------
  const fmtDay = ymd => ymd ? V.day(String(ymd).slice(0, 10)) : '';
  V.badgeCard = function (b, opts = {}) {
    const earned = opts.earned, a = opts.award;
    return h('a', { class: 'r-badge' + (earned ? ' r-badge--earned' : '') + (opts.faded ? ' r-badge--faded' : ''), href: '#/b/' + b.id },
      D.badgeImg(b) ? h('img', { src: D.badgeImg(b), alt: '' }) : h('span', { class: 'r-badge-blank', 'aria-hidden': 'true' }),
      h('span', { class: 'r-badge-name' }, b.name),
      opts.sub ? h('small', {}, opts.sub)
        : a ? h('small', {}, a.status === 'expired' ? 'Expired ' + fmtDay(a.expires) : 'Since ' + fmtDay(a.awarded) + (a.expires ? ' · until ' + fmtDay(a.expires) : '')) : null);
  };
  // Workshops list with upcoming times (from Calendly). Nothing at all when Calendly is disconnected or there are none.
  const timeFmt = iso => new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  V.workshopsBox = function (list, title, opts = {}) {
    if (!D.calOn() || !list.length) return null;
    const err = D.cal.error;
    return h('section', { class: 'r-workshops', 'data-ws': list.map(w => w.id).join(',') }, h('h2', {}, title),
      list.map(w => {
        const sess = D.sessionsOf(w).slice(0, 4), lead = w.leadsTo && D.badge(w.leadsTo), req = w.requires && D.badge(w.requires);
        const open = sess.filter(x => !x.limit || x.booked < x.limit);
        return h('div', { class: 'k-card r-ws', id: 'ws-' + w.id },
          h('div', { class: 'r-ws-top' }, lead && D.badgeImg(lead) ? h('img', { class: 'r-ws-badge', src: D.badgeImg(lead), alt: '' }) : null,
            h('div', {}, h('h3', {}, w.name),
              h('p', { class: 'k-muted r-flat' }, [w.stationId && D.station(w.stationId) ? D.station(w.stationId).name : '',
                w.itemIds.length ? w.itemIds.map(D.item).filter(Boolean).map(x => x.name).join(', ') : ''].filter(Boolean).join(' · ')),
              lead ? h('p', { class: 'r-flat' }, 'Leads to: ', h('a', { href: '#/b/' + lead.id }, lead.name)) : null,
              req ? h('p', { class: 'r-flat k-muted' }, 'Requires: ', h('a', { href: '#/b/' + req.id }, req.name)) : null,
              opts.why && req ? h('p', { class: 'r-flat k-muted' }, 'You hold ' + req.name + ', so you are ready for this.') : null)),
          w.description ? h('p', {}, w.description) : null,
          sess.length ? h('ul', { class: 'r-ws-times' }, sess.map(x => h('li', {},
            h('span', {}, timeFmt(x.start)),
            x.limit ? h('span', { class: 'k-muted' }, x.booked >= x.limit ? ' · full' : ' · ' + V.count(x.limit - x.booked, 'spot') + ' left') : null,
            x.limit && x.booked >= x.limit ? null : h('a', { class: 'k-btn k-btn--small', href: D.signupUrl(w, x), target: '_blank', rel: 'noopener noreferrer' }, 'Sign up'))))
            : h('p', { class: 'k-muted' }, err ? err : 'No sessions scheduled in the next few weeks.'),
          h('p', { class: 'r-flat' }, h('a', { href: D.signupUrl(w), target: '_blank', rel: 'noopener noreferrer', class: 'k-link' }, sess.length && !open.length ? 'See other times on Calendly' : 'All times on Calendly'),
            h('span', { class: 'k-muted' }, ' (opens Calendly' + (D.profile && MS.me && !MS.me.needsId ? ' with your name and email filled in' : '') + ')')));
      }));
  };
  V.badgeStrip = function (list, title) {
    if (!list.length) return null;
    const mine = D.myActive();
    return h('section', { class: 'r-section' }, h('h2', {}, title),
      h('div', { class: 'r-badges' }, list.map(b => {
        const hd = D.holders(b.id);
        return V.badgeCard(b, { earned: mine.has(b.id), sub: MS.mode !== 'google' ? D.tierLabel(b) : (mine.has(b.id) ? '✓ You hold this · ' : '') + V.count(hd.count, 'holder') });
      })));
  };
  V.useAloneLine = function (it) {
    if (it.kind !== 'equipment') return null;
    const need = D.useAloneBadges(it); if (!need.length) return null;
    const first = need[0], mine = D.myActive(), has = need.some(b => mine.has(b.id));
    return h('p', { class: 'r-usealone' + (has ? ' r-usealone--ok' : '') },
      'To use on your own: ', h('a', { href: '#/b/' + first.id }, first.name), need.length > 1 ? ' or higher' : '',
      D.profilesOn() ? h('strong', {}, has ? ' · ✓ You hold this' : ' · You don\'t hold this yet') : null);
  };
  V.myBadges = function () {
    const mine = D.myActive(), list = D.badges();
    const awards = (D.myAwards || []).filter(a => a.status === 'active' || a.status === 'expired');
    const latest = new Map(); awards.forEach(a => latest.set(a.badgeId, a));
    const held = [...latest.values()].map(a => [D.badge(a.badgeId), a]).filter(([b]) => b);
    const others = list.filter(b => !mine.has(b.id));
    const groups = new Map();
    others.forEach(b => { const k = b.stationIds[0] || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b); });
    return h('section', { class: 'r-section' }, h('h2', {}, 'Badges'),
      held.length ? h('div', { class: 'r-badges' }, held.map(([b, a]) => V.badgeCard(b, { earned: a.status === 'active', faded: a.status !== 'active', award: a })))
        : h('p', { class: 'k-muted' }, 'No badges yet. Staff award them after an orientation or workshop.'),
      others.length ? h('details', { class: 'r-earn' }, h('summary', {}, 'Badges you can earn (' + others.length + ')'),
        [...groups].map(([stId, bs]) => [h('h3', {}, stId ? ((D.station(stId) || {}).name || '') : 'Lab-wide'),
          h('div', { class: 'r-badges' }, bs.map(b => V.badgeCard(b, { faded: true, sub: D.tierLabel(b) })))])) : null);
  };
  V.badgePage = function (id) {
    const b = D.badge(id); if (!b) return V.notFound();
    const hd = D.holders(b.id), a = D.myAward(b.id), staff = !!MS.auth.session && MS.mode === 'google';
    const exp = b.expires === 'graduation' ? 'Expires at graduation.' : /^\d+m$/.test(b.expires) ? 'Expires ' + parseInt(b.expires, 10) + ' months after it is awarded.' : '';
    const holderBox = h('div', {});
    if (staff && MS.staff && MS.staff.badgeHolders) MS.staff.badgeHolders(b, holderBox);
    return h('div', { class: 'r-badgepage' },
      V.back(b.stationIds.length ? '/s/' + b.stationIds[0] : (D.profilesOn() ? '/profile' : '/'), b.stationIds.length ? (D.station(b.stationIds[0]) || {}).name : 'Back'),
      h('div', { class: 'r-badgehead' }, D.badgeImg(b) ? h('img', { src: D.badgeImg(b), alt: '' }) : null,
        h('div', {}, h('h1', {}, b.name), h('p', { class: 'k-muted' }, D.tierLabel(b) +
          (b.stationIds.length ? ' · ' + b.stationIds.map(x => (D.station(x) || {}).name).join(', ') : '')))),
      D.profilesOn() ? h('p', { class: 'r-usealone' + (a && a.status === 'active' ? ' r-usealone--ok' : '') },
        a && a.status === 'active' ? '✓ You hold this badge, since ' + fmtDay(a.awarded) + (a.expires ? ' (until ' + fmtDay(a.expires) + ')' : '') + '.'
          : a && a.status === 'expired' ? 'Your badge expired on ' + fmtDay(a.expires) + '. Ask staff to renew it.'
          : 'You don\'t hold this badge yet.') : null,
      b.description ? h('p', { class: 'r-badgedesc' }, b.description) : null,
      b.certifies.length ? [h('h2', {}, 'This badge certifies that you know'), h('ul', {}, b.certifies.map(x => h('li', {}, x)))] : null,
      b.requires.length ? h('p', {}, h('strong', {}, 'Before this badge: '), b.requires.map((r, i) => [i ? ', ' : '', D.badge(r) ? h('a', { href: '#/b/' + r }, D.badge(r).name) : r])) : null,
      exp ? h('p', { class: 'k-muted' }, exp) : null,
      b.itemIds.length ? h('p', { class: 'k-muted' }, 'Covers: ' + b.itemIds.map(D.item).filter(Boolean).map(x => x.name).join(', ')) : null,
      V.workshopsBox(D.workshopsFor({ badgeId: b.id }), 'Workshops for this badge'),
      h('h2', {}, 'Who holds it'),
      staff ? holderBox : h('p', {}, hd.count ? V.count(hd.count, 'person', 'people') + (hd.names.length ? ': ' + hd.names.join(', ') : '') : 'Nobody yet.'));
  };

  // ---------- Printable badge card (front + back, wallet size; print, cut, fold or laminate) ----------
  const fullDay = ymd => new Date(String(ymd).slice(0, 10) + 'T12:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  V.cardSheet = function (p, awards) {
    const logo = (document.querySelector('.r-logo') || {}).src || '';
    const act = awards.filter(a => a.status === 'active'), seen = new Set();
    const held = act.slice().reverse().filter(a => !seen.has(a.badgeId) && seen.add(a.badgeId)).map(a => [D.badge(a.badgeId), a]).filter(([b]) => b)
      .sort((x, y) => D.badges().indexOf(x[0]) - D.badges().indexOf(y[0]));
    const sub = [p.affiliation, D.standingLabel(D.standing(p.classYear))].filter(Boolean).join(' · ');
    return h('div', { class: 'r-cardsheet' },
      h('div', { class: 'r-card r-card--front' },
        h('div', { class: 'r-card-top' }, logo ? h('img', { src: logo, alt: '' }) : null, h('div', {}, h('strong', {}, 'IDEAS Lab'), h('span', {}, 'Wesleyan University'))),
        h('div', { class: 'r-card-name' }, p.name || p.email, p.pronouns ? h('small', {}, ' (' + p.pronouns + ')') : null),
        h('div', { class: 'r-card-sub' }, sub),
        h('div', { class: 'r-card-foot' }, V.count(held.length, 'badge') + ' · printed ' + fullDay(D.today()), h('br'), 'Badges can change: staff can confirm current status.')),
      h('div', { class: 'r-card r-card--back' },
        held.length ? h('div', { class: 'r-card-badges' }, held.map(([b, a]) => h('div', { class: 'r-card-badge' },
          D.badgeImg(b) ? h('img', { src: D.badgeImg(b), alt: '' }) : null, h('span', {}, b.name), h('small', {}, a.expires ? 'until ' + fullDay(a.expires) : 'since ' + fullDay(a.awarded)))))
          : h('p', { class: 'r-card-none' }, 'No badges yet.')));
  };
  V.cardPage = function (p, awards, backHref, backLabel) {
    return h('div', {},
      h('div', { class: 'r-noprint' }, V.back(backHref, backLabel), h('h1', {}, 'Badge card'),
        h('p', { class: 'k-muted' }, 'Prints the front and back side by side at wallet size. Cut along the outlines, then fold or laminate them back to back.'),
        h('p', {}, h('button', { class: 'k-btn', onclick: () => window.print() }, 'Print card'))),
      V.cardSheet(p, awards));
  };
  V.myCard = function () {
    if (!D.profilesOn() || !D.profile) return V.notFound();
    return V.cardPage(D.profile, D.myAwards || [], '/profile', 'My profile');
  };

  // ---------- Profiles (Google version) ----------
  // The profile questions, shared by the phone profile form and first-time card setup at the podium.
  // p = existing profile (or null / prefill); o.podium = the shorter podium version (no "taken before").
  V.profileFields = function (p, o = {}) {
    const courses = D.all.courses || [], pre = o.prefix || 'pf';
    const taken = new Set((p && p.coursesTaken) || []), current = new Set(o.rolling ? [] : ((p && p.coursesCurrent) || []));
    if (o.rolling && p) (p.coursesCurrent || []).forEach(c => taken.add(c));
    const teaching = new Set(o.rolling ? [] : ((p && p.teaching) || []));
    const field = (id, label, input, hint) => h('div', { class: 'k-field', id: pre + '-' + id + '-wrap' }, h('label', { for: pre + '-' + id }, label), input, hint ? h('span', { class: 'k-hint' }, hint) : null);
    const text = (id, value, attrs = {}) => { const el = h('input', Object.assign({ class: 'k-input', id: pre + '-' + id, type: 'text' }, attrs)); el.value = value || ''; return el; };
    const first = text('first', p && p.firstName, { autocomplete: 'given-name', maxlength: '50' });
    const last = text('last', p && p.lastName, { autocomplete: 'family-name', maxlength: '50' });
    const pref = text('preferred', p && p.preferred, { maxlength: '80', placeholder: 'e.g. Bill, Will' });
    const pron = text('pronouns', p && p.pronouns, { list: pre + '-pron-list', maxlength: '40', placeholder: 'e.g. she/her, he/him, they/them' });
    const curStanding = p ? D.standing(p.classYear) : '';
    const year = h('select', { class: 'k-input', id: pre + '-year' }, h('option', { value: '' }, 'Prefer not to say'),
      D.STANDINGS.concat('Graduate').map(x => h('option', { value: x, selected: curStanding === x }, D.standingLabel(x))));
    const major = text('major', p && p.major, { maxlength: '150' });
    const sid = text('sid', p && p.studentId, { maxlength: '20', autocomplete: 'off' });
    const thesis = h('input', { type: 'checkbox', id: pre + '-thesis', checked: !!(p && p.thesis) });
    const knownDept = p && D.DEPARTMENTS.includes(p.department), deptOther = text('dept-other', p && p.department && !knownDept ? p.department : '', { maxlength: '80', placeholder: 'Your department' });
    const dept = h('select', { class: 'k-input', id: pre + '-dept', onchange: show }, h('option', { value: '' }, 'Choose…'),
      D.DEPARTMENTS.concat('Other').map(x => h('option', { value: x, selected: knownDept ? p.department === x : (x === 'Other' && !!(p && p.department)) }, x === 'Other' ? 'Other (write it in)' : x)));
    const otherCourses = text('othercourses', p && p.otherCourses, { maxlength: '200', placeholder: 'e.g. ARST 245 Sculpture' });
    const aff0 = p && p.affiliation ? (p.affiliation === 'Other' ? 'Not affiliated' : p.affiliation) : (o.podium ? '' : 'Student');
    const affWrap = h('fieldset', { class: 'k-field r-aff' }, h('legend', {}, 'I am'),
      D.AFFILIATIONS.map(a => h('label', { class: 'k-check' }, h('input', { type: 'radio', name: pre + '-aff', value: a, checked: aff0 === a, onchange: show }), D.affLabel(a))));
    const box = (set, name) => h('div', { class: 'r-courselist' }, courses.map(c => h('label', { class: 'k-check' },
      h('input', { type: 'checkbox', value: c.id, name: pre + '-' + name, checked: set.has(c.id) }), D.courseLabel(c.id))));
    const sem = D.currentSemester(), semTxt = sem ? ' (' + sem.name + ')' : '';
    const hideBadges = h('input', { type: 'checkbox', id: pre + '-hide', checked: !!(p && p.hideFromBadges) });
    const W = {
      year: field('year', 'Year (optional)', year, 'Moves up by itself at the end of each spring semester.'),
      major: field('major', 'Major(s) / Minor(s) (optional)', major),
      sid: field('sid', 'Student ID (optional)', sid, 'Only you and the lab\'s admins can see this.'),
      thesis: h('label', { class: 'k-check', id: pre + '-thesis-wrap' }, thesis, 'I\'m working on a thesis'),
      cur: courses.length ? h('fieldset', { class: 'k-field', id: pre + '-cur-wrap' }, h('legend', {}, 'IDEAS/CoDES courses I\'m taking now' + semTxt), box(current, 'cur')) : h('span'),
      teach: courses.length ? h('fieldset', { class: 'k-field', id: pre + '-teach-wrap' }, h('legend', {}, 'Courses I\'m teaching' + semTxt), box(teaching, 'teach')) : h('span'),
      other: field('othercourses', 'A course that isn\'t listed? (optional)', otherCourses, 'Write it in. Staff will add it to the list.'),
      taken: courses.length && !o.podium ? h('fieldset', { class: 'k-field', id: pre + '-taken-wrap' }, h('legend', {}, 'IDEAS/CoDES courses I\'ve taken before'), box(taken, 'taken')) : h('span'),
      dept: h('div', { id: pre + '-dept-wrap' }, field('dept', 'Department', dept), field('dept-other', 'Which department?', deptOther)),
    };
    const affNow = () => (affWrap.querySelector('input:checked') || {}).value || '';
    function show() {
      const a = affNow(), st = a === 'Student', fac = a === 'Faculty';
      W.year.hidden = W.sid.hidden = W.thesis.hidden = W.cur.hidden = W.taken.hidden = !st;
      W.teach.hidden = !fac; W.other.hidden = !(st || fac); W.major.hidden = !(st || fac);
      W.dept.hidden = a !== 'Staff'; W.dept.querySelector('#' + pre + '-dept-other-wrap').hidden = dept.value !== 'Other';
      W.major.querySelector('label').textContent = st ? 'Major(s) / Minor(s) (optional)' : 'Department (optional)';
      major.placeholder = st ? 'e.g. Physics major, Studio Art minor' : '';
    }
    const picked = n => [...document.querySelectorAll('input[name="' + pre + '-' + n + '"]:checked')].map(x => x.value);
    const nodes = [
      h('div', { class: 'r-namepair' }, field('first', 'First name (as on Wesleyan records)', first), field('last', 'Last name', last)),
      field('preferred', 'Preferred name(s) (optional)', pref, 'What you like to be called. Separate more than one with commas.'),
      field('pronouns', 'Pronouns (optional)', pron),
      h('datalist', { id: pre + '-pron-list' }, ['she/her', 'he/him', 'they/them', 'she/they', 'he/they'].map(x => h('option', { value: x }))),
      affWrap, W.year, W.major, W.dept, W.thesis, W.cur, W.teach, W.other, W.sid, W.taken,
      h('label', { class: 'k-check r-hidebadges' }, hideBadges, 'Hide my name on badge pages (lab staff can still see it)')];
    setTimeout(show, 0);
    return {
      nodes, show, first, last, affNow,
      values: () => ({ firstName: first.value, lastName: last.value, preferred: pref.value, pronouns: pron.value, affiliation: affNow(),
        standing: year.value, major: major.value, studentId: sid.value, thesis: thesis.checked, department: dept.value, departmentOther: deptOther.value,
        coursesCurrent: picked('cur'), coursesTaken: picked('taken'), teaching: picked('teach'), otherCourses: otherCourses.value, hideFromBadges: hideBadges.checked }),
    };
  };
  // mode: 'setup' (first visit, or first visit of a new semester; then on to the page they opened) or 'edit'.
  V.profileEdit = function (mode) {
    if (!D.profilesOn()) return V.notFound();
    const p = D.profile, need = D.profileNeeded(), sem = D.currentSemester();
    const setup = mode === 'setup' && need;
    // New semester: last term's current courses move to "taken", and current starts empty.
    const f = V.profileFields(p, { rolling: need === 'semester' });
    const err = h('div', { class: 'k-err', role: 'alert' });
    const save = h('button', { class: 'k-btn', onclick: async () => {
      save.disabled = true; err.textContent = '';
      try {
        await D.saveProfile(f.values());
        const next = setup ? (MS.app.profileNext || '/') : '/profile'; MS.app.profileNext = null; go(next);
      } catch (e) { err.textContent = e.message; save.disabled = false; }
    } }, setup ? 'Save and continue' : 'Save');
    return h('div', { class: 'r-profileform' },
      setup ? null : V.back('/profile', 'My profile'),
      h('h1', {}, need === 'new' ? 'Create your profile' : need === 'semester' ? 'Update your profile for ' + sem.name : 'Edit your profile'),
      setup ? h('p', { class: 'k-lead' }, need === 'new' ? 'One time only, takes about a minute. Then you\'ll go straight to the page you opened.'
        : 'Please check this is still right for ' + sem.name + ' (especially your current courses). Then you\'ll go straight to the page you opened.') : null,
      h('p', { class: 'k-muted' }, 'Signed in as ' + MS.me.email),
      f.nodes, err, h('div', { class: 'k-row' }, save, setup ? null : h('a', { class: 'k-link', href: '#/profile' }, 'Cancel')));
  };
  V.profile = function () {
    if (!D.profilesOn()) return V.notFound();
    const p = D.profile; if (!p) return V.profileEdit('setup');
    const sem = D.currentSemester(), list = ids => ids.map(D.courseLabel).filter(Boolean);
    const row = (label, value) => value ? h('div', { class: 'r-prow' }, h('dt', {}, label), h('dd', {}, value)) : null;
    const cur = list(p.coursesCurrent), past = list(p.coursesTaken), teach = list(p.teaching || []), st = !p.affiliation || p.affiliation === 'Student';
    return h('div', {},
      V.back('/', 'All stations'),
      h('h1', {}, p.name, p.pronouns ? h('span', { class: 'k-sub' }, ' (' + p.pronouns + ')') : null),
      h('p', { class: 'k-muted' }, [D.affLabel(p.affiliation), D.standingLabel(D.standing(p.classYear)), p.major, p.department].filter(Boolean).join(' · ')),
      h('dl', { class: 'r-plist' },
        row('Goes by', p.preferred),
        row('Email', p.email),
        row('Student ID', p.studentId ? p.studentId + ' (only you and admins see this)' : ''),
        st ? row('Taking now' + (sem ? ' (' + sem.name + ')' : ''), cur.length ? cur.join(', ') : 'None') : null,
        p.affiliation === 'Faculty' ? row('Teaching' + (sem ? ' (' + sem.name + ')' : ''), teach.length ? teach.join(', ') : 'None') : null,
        row('Also', p.otherCourses),
        st ? row('Taken before', past.length ? past.join(', ') : 'None') : null,
        row('Thesis', p.thesis ? 'Yes' : '')),
      h('p', { class: 'k-row' }, h('a', { class: 'k-btn k-btn--secondary', href: '#/profile/edit' }, 'Edit profile'),
        h('a', { class: 'k-btn k-btn--secondary', href: '#/card' }, 'Print my badge card')),
      V.myBadges(),
      V.workshopsBox(D.suggestedWorkshops(), 'Suggested workshops for you', { why: true }),
      h('section', { class: 'r-danger' }, h('h2', {}, 'Delete my profile'),
        h('p', { class: 'k-muted' }, 'Removes your name, pronouns, year, major, student ID and courses, and unlinks your lab card. Your badges stay on the lab\'s records, so they\'re still there if you make a new profile later.'),
        h('button', { class: 'k-btn k-btn--secondary r-btn-danger', id: 'pf-delete', onclick: () => MS.modal((box, close) => {
          const msg = h('p', { role: 'status', class: 'k-muted' });
          const yes = h('button', { class: 'k-btn r-btn-danger', id: 'pf-delete-yes', onclick: async () => {
            yes.disabled = true; msg.textContent = 'Deleting…';
            try { await D.deleteProfile(); close(); MS.app.profileDeleted = true; MS.app.go('/profile/deleted'); }
            catch (e) { msg.textContent = e.message; yes.disabled = false; } } }, 'Delete my profile');
          MS.append(box, [h('h2', {}, 'Delete your profile?'), h('p', {}, 'Your profile details are deleted for good. Your badges stay on record. You can make a new profile any time.'),
            h('div', { class: 'k-row' }, yes, h('button', { class: 'k-link', onclick: close }, 'Cancel')), msg]);
        }) }, 'Delete my profile…')));
  };
  V.profileDeleted = () => h('div', { class: 'k-card k-stack' }, h('h1', {}, 'Your profile is deleted'),
    h('p', { class: 'k-lead' }, 'Your badges are still on the lab\'s records. You can keep reporting problems, and you\'ll be asked to make a new profile the next time you visit.'),
    h('p', {}, h('a', { class: 'k-btn', href: '#/' }, 'Back to the stations')));

  // Another profile has your name but a different email. Ask: merge (keep both / one email), or "that's not me".
  V.sameName = function () {
    const list = D.sameName || [], o = list[0], next = () => MS.app.go(MS.app.profileNext && MS.app.profileNext !== '/profile/same-name' ? MS.app.profileNext : '/');
    if (!o) { setTimeout(next, 0); return h('p', {}, 'Nothing to check.'); }
    const msg = h('p', { role: 'status', class: 'k-muted' });
    const answer = (a, done) => async ev => {
      box.querySelectorAll('button').forEach(b => { b.disabled = true; }); msg.textContent = 'Saving…';
      try { await D.answerSameName(o.email, a); if (done) { box.replaceChildren(h('h1', {}, 'Done'), h('p', { class: 'k-lead' }, done), h('button', { class: 'k-btn', onclick: () => MS.app.go('/') }, 'OK')); return; }
        if ((D.sameName || []).length) MS.app.render(); else next(); }
      catch (e) { msg.textContent = e.message; box.querySelectorAll('button').forEach(b => { b.disabled = false; }); }
    };
    const box = h('div', { class: 'k-card k-stack r-samename' },
      h('h1', {}, 'Is this also you?'),
      h('p', { class: 'k-lead' }, 'There is another profile named ', h('strong', {}, o.name), ' with the email ', h('code', {}, o.email), '.'),
      h('p', {}, 'If you have two Wesleyan accounts, we can put them together, so your courses and badges are in one place. ' +
        'You are signed in as ', h('strong', {}, MS.me.email), '.'),
      h('div', { class: 'k-stack r-samename-btns' },
        h('button', { class: 'k-btn', id: 'sn-both', onclick: answer('both') }, 'Yes, that\'s me. Merge, and keep both emails'),
        h('button', { class: 'k-btn k-btn--secondary', id: 'sn-this', onclick: answer('this') }, 'Yes, that\'s me. Merge, and use only ' + MS.me.email),
        h('button', { class: 'k-btn k-btn--secondary', id: 'sn-other', onclick: answer('other', 'Your profiles are merged under ' + o.email + '. Sign in with that account from now on.') }, 'Yes, that\'s me. Merge, and use only ' + o.email),
        h('button', { class: 'k-btn k-btn--secondary', id: 'sn-notme', onclick: answer('not_me') }, 'No, that\'s not me')),
      h('p', {}, h('button', { class: 'k-link', id: 'sn-later', onclick: () => { MS.app.sameNameLater = true; next(); } }, 'Ask me later')), msg);
    return h('div', {}, box);
  };


  // ---------- Lab cards (Google version, podium) ----------
  // Welcome pop-up (after a card swipe at the podium, or when someone opens the app signed in): name, pronouns, badges,
  // then announcements by level: Main Lab and Room 13 in full (with their logos); station-level ones as one-line previews
  // (3, then "+ N more"); equipment-level ones folded away ("Expand to view"). Station and equipment lines carry the
  // station's logo and are written in the station's colour (darkened when needed so it reads on white).
  V.labLogo = room13 => h('img', { class: 'r-ann-logo', alt: '', src: MS.asset(room13 ? 'brand/room13-logo.png' : 'brand/ideas-lab-logo.png') });
  V.annLogo = n => { const lv = D.noteLevel(n); if (lv === 'lab' || lv === 'room13') return V.labLogo(lv === 'room13');
    const st = D.noteStation(n); return st ? V.symbol(st, 'r-ann-logo') : V.labLogo(n.target.startsWith('place:') && /\broom\s*13(?!\d)/i.test(n.name)); };
  V.WELCOME_SECONDS = 60;
  V.welcome = function (person, o = {}) {
    document.querySelectorAll('.r-welcome-back').forEach(x => x.remove());
    clearTimeout(V.welcome.t);
    // Closing shrinks the pop-up into the header's Announcements button (so people know where to find it again).
    // Links inside close it without the animation, since the page changes anyway.
    let closing = false;
    const close = (anim) => {
      if (closing) return; closing = true; clearTimeout(V.welcome.t); MS.escStack = MS.escStack.filter(f => f !== escClose);
      const btn = document.getElementById('r-ann-link'), done = () => back.remove();
      const still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (anim !== true || !btn || btn.hidden || !panel.animate) return done();
      const a = panel.getBoundingClientRect(), b = btn.getBoundingClientRect();
      if (still) { back.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 }).onfinish = done; return; }
      const dx = (b.left + b.width / 2) - (a.left + a.width / 2), dy = (b.top + b.height / 2) - (a.top + a.height / 2), sc = Math.max(0.04, b.width / a.width);
      panel.style.transformOrigin = 'center center';
      back.animate([{ backgroundColor: 'rgba(0,0,0,.45)' }, { backgroundColor: 'rgba(0,0,0,0)' }], { duration: 550, easing: 'ease-out', fill: 'forwards' });
      panel.animate([{ transform: 'none', opacity: 1, borderRadius: '12px' },
        { transform: `translate(${dx}px, ${dy}px) scale(${sc})`, opacity: 0.2, borderRadius: '40px' }],
        { duration: 550, easing: 'cubic-bezier(.55,0,.75,.3)', fill: 'forwards' }).onfinish = () => {
        done(); btn.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.15)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
      };
    };
    const g = D.announcementGroups();
    // Station and equipment lines are grouped by station (the station with the newest post first; newest first within it).
    // Only a group's first line shows the logo; the rest are indented under it. Station lines say the station's name once;
    // equipment lines always say which machine.
    const grouped = list => {
      const keyOf = n => { const st = D.noteStation(n); return st ? 'st:' + st.id : n.target; }, groups = new Map();
      list.forEach(n => { const k = keyOf(n); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(n); });
      const out = []; groups.forEach(ns => ns.forEach((n, j) => out.push({ n, first: j === 0 }))); return out;
    };
    const line = (x, i, eq) => {
      const n = x.n, st = D.noteStation(n), col = st ? D.readableColor(st.color) : '';
      const label = eq ? n.name : (x.first ? (st ? st.name : n.name) : '');
      return h('li', { class: 'r-welcome-ann r-welcome-ann--one' + (x.first ? ' r-welcome-ann--first' : '') },
        h('a', { href: '#' + n.route, onclick: () => close(), style: col ? 'color:' + col : null }, h('span', { class: 'r-welcome-num' }, (i + 1) + '.'),
          x.first ? V.annLogo(n) : h('span', { class: 'r-ann-logo r-ann-indent', 'aria-hidden': 'true' }),
          h('span', { class: 'r-welcome-txt' }, label ? h('strong', {}, label + ': ') : null, n.text)));
    };
    const plain = (n, i) => h('li', { class: 'r-welcome-ann' }, h('a', { href: '#' + n.route, onclick: () => close() },
      h('span', { class: 'r-welcome-num' }, (i + 1) + '.'), h('span', { class: 'r-welcome-txt' }, n.text)));
    const none = () => h('p', { class: 'k-muted' }, 'None right now.');
    const head = (txt, logo) => h('h2', { class: 'r-welcome-h' }, logo || null, txt);
    const stLines = grouped(g.station), eqLines = grouped(g.equipment);
    const stRest = stLines.length > 3 ? h('li', { class: 'r-welcome-ann r-welcome-ann--more' }, h('span', { class: 'r-welcome-num' }, '4.'), h('button', { class: 'k-link', id: 'wl-more', onclick: () => {
      stRest.replaceWith(...stLines.slice(3).map((x, i) => line(x, i + 3))); } }, '+ ' + (stLines.length - 3) + ' more (expand to view)')) : null;
    const panel = h('div', { class: 'k-card r-welcome', role: 'dialog', 'aria-label': 'Welcome', id: 'wl-panel' },
      h('button', { class: 'r-welcome-x', 'aria-label': 'Close', onclick: () => close(true) }, '×'),
      person ? [h('h1', {}, 'Welcome, ', h('span', { id: 'wl-name' }, person.name), person.pronouns ? h('span', { class: 'k-sub' }, ' (' + person.pronouns + ')') : null),
        person.badges.length ? h('div', { class: 'r-welcome-badges' }, person.badges.map(b => h('span', { class: 'k-chip' }, b)))
          : h('p', { class: 'k-muted' }, 'No badges yet. Ask staff about a lab orientation.')]
        : h('h1', {}, 'Announcements'),
      head('Main Lab', V.labLogo(false)),
      g.lab.length ? h('ol', { class: 'r-welcome-anns', id: 'wl-lab' }, g.lab.map(plain)) : none(),
      g.room13.length ? [head('Room 13', V.labLogo(true)), h('ol', { class: 'r-welcome-anns', id: 'wl-room13' }, g.room13.map(plain))] : null,
      head('Station-level'),
      stLines.length ? h('ol', { class: 'r-welcome-anns', id: 'wl-station' }, stLines.slice(0, 3).map((x, i) => line(x, i)), stRest) : none(),
      eqLines.length ? h('details', { class: 'r-welcome-eq', id: 'wl-equipment' },
        h('summary', {}, h('h2', { class: 'r-welcome-h' }, 'Equipment-level: ', h('span', { class: 'r-welcome-expand' }, 'Expand to view (' + eqLines.length + ')'))),
        h('ol', { class: 'r-welcome-anns' }, eqLines.map((x, i) => line(x, i, true))))
        : [head('Equipment-level'), none()],
      o.swipe ? h('p', { class: 'k-hint' }, 'Reports you send from the podium in the next few minutes are tied to you (unless you tick "Hide my identity").') : null,
      h('div', { class: 'k-row' }, h('button', { class: 'k-btn', onclick: () => close(true) }, 'OK')));
    const back = h('div', { class: 'r-welcome-back', onclick: e => { if (e.target === back) close(true); } }, panel);
    const escClose = () => close(true);
    document.body.append(back); MS.escStack.push(escClose);
    if (o.swipe) V.welcome.t = setTimeout(() => close(true), V.WELCOME_SECONDS * 1000);
  };
  // Lab-wide announcements strip: Main Lab ones everywhere; Room 13 ones on the home page and on pages for Room 13 machines
  // and stations that have a Room 13 machine (room13 = true).
  V.labBanner = function (room13) {
    const ed = staffOn() && MS.staff && MS.staff.noteEditor;
    const lab = D.notesOn('lab', staffOn()), r13 = room13 ? D.notesOn('room13', staffOn()) : [];
    if (!lab.length && !r13.length && !ed) return null;
    const li = (n, r) => h('li', { class: n.audience === 'staff' ? 'r-line--staff' : '' }, V.labLogo(r),
      ed ? h('button', { class: 'r-plain', onclick: () => MS.staff.noteEditor(n) }, n.text) : h('span', {}, n.text));
    return h('section', { class: 'r-labanns', id: 'lab-anns', 'aria-label': 'Lab announcements' },
      h('h2', {}, 'Lab announcements'),
      lab.length || r13.length ? h('ul', {}, lab.map(n => li(n, false)), r13.map(n => li(n, true))) : h('p', { class: 'k-muted' }, 'None right now.'),
      ed ? V.addNote('lab') : null);   // one button; the note window's "About" list has Main Lab and Room 13
  };
  V.swipeMsg = function (text, bad) {   // short message over the page (reading the card, errors)
    document.querySelectorAll('.r-swipemsg').forEach(x => x.remove());
    const el = h('div', { class: 'r-swipemsg' + (bad ? ' r-swipemsg--bad' : ''), role: 'status' }, text);
    document.body.append(el); if (bad) setTimeout(() => el.remove(), 6000);
    return el;
  };

  // First-time setup at the podium, after an unknown card is swiped. Step 1 email, step 2 the profile questions.
  V.cardSetup = function () {
    const ticket = MS.app.cardTicket;
    if (!ticket) return h('div', { class: 'k-card k-stack' }, h('h1', {}, 'Set up your lab card'), h('p', { class: 'k-lead' }, 'Swipe your card on the reader to start.'),
      h('a', { class: 'k-btn k-btn--secondary', href: '#/' }, 'Back'));
    const wrap = h('div', { class: 'r-cardsetup' }), err = h('div', { class: 'k-err', role: 'alert' });
    const email = h('input', { class: 'k-input', id: 'cs-email', type: 'email', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'you@wesleyan.edu' });
    const cancel = h('a', { class: 'k-btn k-btn--secondary', href: '#/', onclick: () => { MS.app.cardTicket = null; } }, 'Cancel');
    const finish = (title, ...body) => { MS.app.cardTicket = null; wrap.replaceChildren(h('div', { class: 'k-card k-stack r-cardsetup-done', id: 'cs-done' }, h('h1', {}, title), ...body,
      h('a', { class: 'k-btn', href: '#/' }, 'Done'))); setTimeout(() => { if (location.hash === '#/card-setup') go('/'); }, 45000); };
    function step1() {
      const next = h('button', { class: 'k-btn', type: 'submit', id: 'cs-next' }, 'Next');
      wrap.replaceChildren(h('form', { class: 'k-card k-stack', onsubmit: async e => {
        e.preventDefault(); err.textContent = ''; const v = email.value.trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v)) { err.textContent = 'Enter your email address.'; email.focus(); return; }
        next.disabled = true;
        try { step2(v, await D.cardPrefill(ticket, v)); } catch (ex) { err.textContent = ex.message; next.disabled = false; }
      } },
        h('h1', {}, 'Welcome! Let\'s set up your card'),
        h('p', { class: 'k-lead' }, 'This card isn\'t linked to anyone yet. It takes about a minute, and you only do it once.'),
        h('div', { class: 'k-field' }, h('label', { for: 'cs-email' }, 'Your email'), email,
          h('span', { class: 'k-hint' }, 'Use your @wesleyan.edu email. We\'ll send a link to it to finish. Not at Wesleyan? Use any email; a staff member will approve it.')),
        err, h('div', { class: 'k-row' }, next, cancel)));
      setTimeout(() => email.focus(), 0);
    }
    function step2(addr, pre) {
      const wes = /@wesleyan\.edu$/.test(addr);
      const f = V.profileFields(pre && pre.known ? { firstName: pre.firstName, lastName: pre.lastName, affiliation: '' } : (wes ? null : { affiliation: 'Not affiliated' }), { podium: true, prefix: 'cs' });
      const send = h('button', { class: 'k-btn', id: 'cs-send' }, 'Finish');
      const submit = async () => {
        err.textContent = ''; send.disabled = true;
        const v = Object.assign(f.values(), { email: addr });
        if (!v.affiliation) { err.textContent = 'Choose student, faculty, staff, or not affiliated with Wesleyan.'; send.disabled = false; return; }
        try {
          const r = await D.cardSetup(ticket, v);
          if (r.needPin) return approve(v);
          if (r.pending) return finish('Check your email', h('p', { class: 'k-lead' }, 'We sent a link to ', h('strong', {}, r.email), '.'),
            h('p', {}, 'Open it on your phone or computer while signed in with that Wesleyan account. That links your card. Then swipe your card here again.'),
            h('p', { class: 'k-muted' }, 'The link works for 48 hours.'));
          if (r.done) finish('You\'re all set, ' + r.name + '!', h('p', { class: 'k-lead' }, 'Your card is linked. Swipe it again to sign in.'));
        } catch (ex) { err.textContent = ex.message; send.disabled = false; }
      };
      // Not affiliated with Wesleyan: a staff member approves with the podium PIN, then the card is linked right away.
      const approve = v => {
        const pin = h('input', { class: 'k-input r-pin', id: 'cs-pin', type: 'password', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
        const ok = h('button', { class: 'k-btn', type: 'submit', id: 'cs-approve' }, 'Approve');
        const perr = h('div', { class: 'k-err', role: 'alert' });
        wrap.replaceChildren(h('form', { class: 'k-card k-stack', onsubmit: async e => {
          e.preventDefault(); ok.disabled = true; perr.textContent = '';
          const r = await MS.auth.unlock(pin.value); pin.value = '';
          if (!r.ok) { perr.textContent = r.message; ok.disabled = false; return; }
          try { const x = await D.cardSetup(ticket, v); MS.auth.lock();
            if (x.done) finish('You\'re all set, ' + x.name + '!', h('p', { class: 'k-lead' }, 'Your card is linked. Swipe it again to sign in.'));
            else { perr.textContent = 'That did not work. Try again.'; ok.disabled = false; } }
          catch (ex) { MS.auth.lock(); perr.textContent = ex.message; ok.disabled = false; }
        } }, h('h1', {}, 'A staff member needs to approve this'),
          h('p', { class: 'k-lead' }, 'Cards for people outside Wesleyan are approved by lab staff. Please ask someone working in the lab.'),
          h('p', {}, 'Setting up: ', h('strong', {}, (v.firstName + ' ' + v.lastName).trim()), ' · ', addr),
          h('div', { class: 'k-field' }, h('label', { for: 'cs-pin' }, 'Staff: PIN followed by your initials'), pin), perr, h('div', { class: 'k-row' }, ok, cancel)));
        setTimeout(() => pin.focus(), 0);
      };
      wrap.replaceChildren(h('div', { class: 'k-card r-profileform' },
        h('h1', {}, 'About you'), h('p', { class: 'k-muted' }, 'Email: ' + addr + ' · ', h('button', { class: 'k-link', onclick: step1 }, 'change')),
        pre && pre.known ? h('p', { class: 'k-banner' }, 'We found you on the lab\'s list. Check your name, and fill in the rest.') : null,
        f.nodes, err, h('div', { class: 'k-row' }, send, cancel)));
      send.onclick = submit;
      wrap.addEventListener('change', () => { err.textContent = ''; });
    }
    step1();
    return wrap;
  };

  // The link from the card setup email, opened on the person's own phone or computer.
  V.cardConfirm = function (raw) {
    const box = h('div', { class: 'k-card k-stack', id: 'cc-box' }, h('h1', {}, 'Linking your card…'), h('p', { class: 'k-muted' }, 'One moment.'));
    if (!MS.me || !MS.me.email || MS.me.isPodium) {
      box.replaceChildren(h('h1', {}, 'Open this on your own device'), h('p', {}, 'This link has to be opened on your own phone or computer, signed in with your Wesleyan account.'));
      return box;
    }
    // the page can draw more than once (startup, a refresh): ask the server once per link
    if (!MS.app.cardConfirming || MS.app.cardConfirming.raw !== raw) MS.app.cardConfirming = { raw, p: D.cardConfirm(raw) };
    MS.app.cardConfirming.p.then(x => {
      MS.app.cardConfirmed = raw;
      box.replaceChildren(h('h1', {}, x.already ? 'Your card is already linked' : 'Your card is linked!'),
        h('p', { class: 'k-lead' }, 'Swipe it at the IDEAS Lab podium any time to sign in. Your profile is saved, too.'),
        h('div', { class: 'k-row' }, h('a', { class: 'k-btn', href: '#/profile' }, 'See my profile'), h('a', { class: 'k-btn k-btn--secondary', href: '#/' }, 'Go to the lab app')));
    }).catch(e => box.replaceChildren(h('h1', {}, 'That didn\'t work'), h('p', { class: 'k-banner k-banner--bad' }, e.message),
      h('a', { class: 'k-btn k-btn--secondary', href: '#/' }, 'Go to the lab app')));
    return box;
  };

  V.thanks = function (ref) {
    let left = MS.config.confirmSeconds;
    const count = h('span', {}, String(left));
    const t = setInterval(() => {
      if (!location.hash.startsWith('#/thanks/')) return clearInterval(t);
      left -= 1; count.textContent = String(left);
      if (left <= 0) { clearInterval(t); go('/'); }
    }, 1000);
    return h('div', { class: 'r-thanks' },
      h('div', { class: 'r-thanks-mark', 'aria-hidden': 'true' }, '✓'),
      h('h1', {}, 'Thank you!'),
      h('p', { class: 'k-lead' }, 'Your report was saved. Reference: ', h('strong', { class: 'r-ref' }, ref)),
      h('p', { class: 'k-muted' }, 'This screen closes in ', count, ' seconds.'),
      h('a', { class: 'k-btn', href: '#/' }, 'Done'));
  };
})();

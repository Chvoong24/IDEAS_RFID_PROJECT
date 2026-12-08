/* App shell: startup, hash router, idle timers. Screens live in views-public.js and views-staff.js. */
(function () {
  const h = MS.h, cfg = MS.config;
  const main = () => document.getElementById('r-main');
  const A = MS.app = {};

  // ---- routes ----
  // #/                          stations
  // #/s/<stationId|general>     station: machines, then tools / supplies / other / incident (general = the General station)
  // #/s/<id>/tools|supplies|other   the station's sub-pages, grouped by Use-Category ("accessories" still works)
  // #/places, #/p/<placeId>     Tools & Supplies: where it is kept -> category -> item
  // #/tc                        Tools and Consumables: every tool and consumable, by Use-Category, with search (#/tools, #/consumables = pre-filtered)
  // #/msds                      Safety data sheets (MSDS), station by station
  // #/i/<itemId>                item page
  // #/new/<type>/<target>[/CR-01]  report form (target = item id, station:<id>, or general; CR- = a common report)
  // #/thanks/<ref>
  // #/b/<badgeId>               a badge: what it covers, what you learn, who holds it
  // #/card-setup (podium: first-time card setup), #/card-confirm/<code> (the link in the setup email)
  // #/profile, #/profile/edit, #/profile/setup   (Google version: your own profile; setup = first visit / new semester)
  // #/staff, #/staff/dashboard, #/staff/inbox, #/staff/r/<id>, #/staff/items, #/staff/data
  const ROUTES = [
    [/^\/?$/, () => MS.views.stations()],
    [/^\/s\/([^/]+)$/, m => MS.views.station(m[1])],
    [/^\/s\/([^/]+)\/(tools|accessories|supplies|other)$/, m => MS.views.stationPart(m[1], m[2])],
    [/^\/places$/, () => MS.views.places()],
    [/^\/tc$/, () => MS.views.stockPage()],
    [/^\/inhouse$/, () => MS.views.inHouse()],
    [/^\/msds$/, () => MS.views.msdsPage()],
    [/^\/tools$/, () => MS.views.stockPage('tool')],
    [/^\/consumables$/, () => MS.views.stockPage('consumable')],
    [/^\/p\/(.+)$/, m => MS.views.place(m[1])],
    [/^\/i\/([^/]+)$/, m => MS.views.item(m[1])],
    [/^\/new\/([a-z]+)\/([^/]+)(?:\/(CR-\d+))?$/, m => MS.views.form(m[1], m[2], m[3])],
    [/^\/incident(?:\/((?:s|i)\/.+))?$/, m => MS.views.incident(m[1] || '')],
    [/^\/workshops$/, () => MS.views.workshopsPage()],
    [/^\/schedule$/, () => MS.views.schedulePage()],
    [/^\/thanks\/([A-Z0-9]+)$/, m => MS.views.thanks(m[1])],
    [/^\/b\/(BG-\d+)$/, m => MS.views.badgePage(m[1])],
    [/^\/card$/, () => MS.views.myCard()],
    [/^\/card-setup$/, () => MS.views.cardSetup()],
    [/^\/card-confirm\/([0-9a-f]{64})$/, m => MS.views.cardConfirm(m[1])],
    [/^\/profile$/, () => MS.views.profile()],
    [/^\/profile\/same-name$/, () => MS.views.sameName()],
    [/^\/profile\/deleted$/, () => MS.views.profileDeleted()],
    [/^\/profile\/(edit|setup)$/, m => MS.views.profileEdit(m[1])],
    [/^\/staff$/, () => MS.staff.pin()],
    [/^\/staff\/(dashboard|inbox|items|maintenance|workshops|people|award|notes|data)$/, m => MS.staff.guard(() => MS.staff[m[1]]())],
    [/^\/staff\/person\/(.+)$/, m => MS.staff.guard(() => MS.staff.person(m[1]))],
    [/^\/staff\/card\/(.+)$/, m => MS.staff.guard(() => MS.staff.card(m[1]))],
    [/^\/staff\/r\/([^/]+)$/, m => MS.staff.guard(() => MS.staff.report(m[1]))],
  ];
  A.go = path => { if (location.hash === '#' + path) A.render(); else location.hash = path; };
  A.isStaffRoute = () => location.hash.startsWith('#/staff');

  A.render = function (keepScroll) {
    const path = decodeURIComponent(location.hash.replace(/^#/, '')) || '/';
    // Google version: no profile yet, or not updated since this semester started -> the profile form first,
    // then on to the page they opened (e.g. the station they scanned).
    if (MS.domain.profileNeeded && MS.domain.profileNeeded() && !A.profileDeleted && !path.startsWith('/profile/setup') && !path.startsWith('/thanks') && !path.startsWith('/card-confirm')) {
      A.profileNext = path; location.replace('#/profile/setup'); return;
    }
    // Another profile has the same name (different email): ask once per visit whether it's them.
    if (MS.domain.sameName && MS.domain.sameName.length && !A.sameNameLater && !/^\/(profile|thanks|staff|new|card-confirm)/.test(path)) {
      A.profileNext = path; location.replace('#/profile/same-name'); return;
    }
    let node = null;
    try {
      for (const [re, fn] of ROUTES) { const m = path.match(re); if (m) { node = fn(m); break; } }
      if (!node) node = MS.views.notFound();
    } catch (e) { console.error(e); node = h('div', { class: 'k-banner k-banner--bad' }, 'Something went wrong: ' + (e.message || e)); }
    // Google version: browsing pages (not forms or staff screens) re-check the sheet if the copy is over 30 s old.
    if (MS.mode === 'google' && MS.domain.refreshIfStale && !/^\/(new|thanks|staff)/.test(path)) {
      const here = location.hash;
      MS.domain.refreshIfStale(30000).then(ch => { if (ch && location.hash === here) A.render(true); }).catch(() => {});
    }
    // Lab-level announcements at the top of the other browsing pages (home places them itself)
    if (/^\/(s|i|p)\/|^\/(places|workshops|schedule)$/.test(path) && MS.views.labBanner) {
      const D = MS.domain, m = /^\/(s|i|p)\/([^/]+)/.exec(path), id = m ? decodeURIComponent(m[2]) : '';
      const r13 = !!m && (m[1] === 's' ? D.stationHasRoom13(id) : m[1] === 'i' ? D.inRoom13(D.item(id)) : /\broom\s*13(?!\d)/i.test(((D.places().find(p => p.id === id) || {}).name || '') + ' ' + D.placeRoom(D.places().find(p => p.id === id))));
      const lb = MS.views.labBanner(r13); if (lb) node = h('div', {}, lb, node);
    }
    // Report forms and profile editing: an × at the top right and Escape leave the page (asking first if anything changed).
    MS.pageEscape = null;
    if (/^\/(new\/|incident|profile\/edit$)/.test(path)) {
      let dirty = false; const form = node;
      form.addEventListener('input', () => { dirty = true; }); form.addEventListener('change', () => { dirty = true; });
      const cancel = [...form.querySelectorAll('a')].find(a => a.textContent.trim() === 'Cancel');
      const leave = () => { if (cancel) location.hash = cancel.getAttribute('href'); else A.go('/'); };
      const tryLeave = () => {
        if (!dirty) return leave();
        const save = [...form.querySelectorAll('button.k-btn')].find(b => /^(send|save|submit|post)/i.test(b.textContent.trim()) && !b.disabled);
        MS.confirmLeave({ saveLabel: save && save.textContent, onSave: save ? () => save.click() : null, onDiscard: leave });
      };
      MS.pageEscape = tryLeave;
      node = h('div', { class: 'r-formwrap' }, h('button', { class: 'r-form-x', type: 'button', id: 'form-x', 'aria-label': 'Close', title: 'Close (Esc)', onclick: tryLeave }, '×'), node);
    }
    const el = main(), y = window.scrollY; el.replaceChildren(node); el.focus({ preventScroll: true }); window.scrollTo(0, keepScroll === true ? y : 0);
    A.renderStaffBar();
    A.signInWelcome(path);
  };

  // Someone opening the app with their own account gets the welcome pop-up: once a day on this device
  // (or once per visit if the browser won't remember), not on forms, profile or staff screens.
  A.signInWelcome = function (path) {
    const D = MS.domain, me = MS.me || {};
    if (MS.mode !== 'google' || A.welcomed || window.MS_NO_WELCOME || !me.email || me.isPodium || !D.profile || /^\/(profile|thanks|staff|new|incident|card)/.test(path)) return;
    A.welcomed = true;
    const key = 'ms-welcome:' + me.email, today = D.today();
    try { if (localStorage.getItem(key) === today) return; localStorage.setItem(key, today); } catch (e) { /* no storage: once per visit */ }
    const names = {}; D.badges().forEach(b => { names[b.id] = b.name; });
    const badges = [...new Set((D.myAwards || []).filter(a => a.status === 'active').map(a => names[a.badgeId] || a.badgeId))].sort();
    MS.views.welcome({ name: D.preferredName(D.profile) || me.email.split('@')[0], pronouns: D.profile.pronouns || '', badges });
  };

  A.renderStaffBar = function () {
    const bar = document.getElementById('r-staffbar'), link = document.getElementById('r-staff-link');
    const s = MS.auth.session, staff = A.isStaffRoute() && s;
    const me = MS.me || {};
    link.hidden = !!staff || (MS.mode === 'google' && !me.staff && !me.isPodium);   // Google: only staff and the podium see "Staff"
    // Announcements button (Google version, not on staff screens): reopens the welcome pop-up's announcements.
    const al = document.getElementById('r-ann-link');
    if (al) {
      al.hidden = MS.mode !== 'google' || !!staff || !MS.domain.announcementGroups;
      if (!al.hidden) {
        // A quiet line under the label (not a red bubble): it's information, nothing to clear or answer.
        const g = MS.domain.announcementGroups(), n = g.lab.length + g.room13.length + g.station.length + g.equipment.length;
        al.querySelector('.r-ann-sub').textContent = n ? 'Tap to view ' + n + ' current' : 'None right now';
        al.querySelector('.r-ann-short').textContent = n ? n + ' posted' : 'None';   // phones: icon + this
        al.setAttribute('aria-label', 'Announcements' + (n ? ' (' + n + ')' : ''));
        al.onclick = () => MS.views.welcome(null);
      }
    }
    const pl = document.getElementById('r-profile-link');
    if (pl) pl.hidden = !(MS.domain.profilesOn && MS.domain.profilesOn()) || location.hash.startsWith('#/profile');
    bar.replaceChildren();
    if (!staff) return;
    const cur = location.hash;
    const tab = (href, label) => h('a', { class: 'k-tab r-navtab', href, 'aria-current': cur.startsWith(href) ? 'page' : false }, label);
    bar.append(tab('#/staff/dashboard', 'Dashboard'), tab('#/staff/inbox', 'Inbox'), tab('#/staff/items', 'Items'), MS.mode === 'google' ? tab('#/staff/maintenance', 'Maintenance') : '', MS.mode === 'google' && MS.domain.calOn() ? tab('#/staff/workshops', 'Workshops') : '', MS.mode === 'google' ? tab('#/staff/people', 'People') : '', tab('#/staff/notes', 'Notes'), tab('#/staff/data', 'Data'),
      h('span', { class: 'k-muted r-who' }, 'Signed in: ' + s.name),
      MS.mode === 'google' && !s.viaPin
        ? h('button', { class: 'k-btn k-btn--small', onclick: () => A.go('/') }, 'Back to podium')
        : h('button', { class: 'k-btn k-btn--small', onclick: () => { MS.auth.lock(); A.go('/'); } }, 'Lock'));
  };

  // ---- idle timers: podium returns home, staff area locks ----
  let last = Date.now();
  ['pointerdown', 'keydown', 'input', 'scroll', 'touchstart'].forEach(ev => document.addEventListener(ev, () => { last = Date.now(); }, { passive: true, capture: true }));
  A.poke = () => { last = Date.now(); };
  setInterval(() => {
    const idle = (Date.now() - last) / 1000;
    if (MS.auth.session && (MS.mode !== 'google' || MS.auth.session.viaPin) && idle > cfg.idleStaffSeconds) { MS.auth.lock(); document.querySelectorAll('.k-modal-back').forEach(m => m.remove()); A.go('/'); return; }
    if (!A.isStaffRoute() && idle > cfg.idlePodiumSeconds && location.hash !== '#/' && location.hash !== '' && !location.hash.startsWith('#/thanks')) {
      document.querySelectorAll('.k-modal-back').forEach(m => m.remove()); A.cardTicket = null; if (MS.domain.swipe) MS.domain.swipe = null; A.go('/');
    }
  }, 5000);

  // ---- lab card reader (podium, Google version) ----
  // A USB card reader acts like a keyboard: it "types" the card number very fast, then Enter. Keys less than
  // SWIPE_GAP ms apart are collected; Enter after at least 6 of them is a swipe (and is taken back out of any box it typed into).
  const SWIPE_GAP = 50;
  let sbuf = '', slast = 0;
  A.swipeOn = () => MS.mode === 'google' && !!(MS.me && MS.me.isPodium) && !A.isStaffRoute();
  document.addEventListener('keydown', e => {
    if (!A.swipeOn()) return;
    const now = Date.now(), gap = now - slast; slast = now;
    if (e.key === 'Enter') {
      const card = sbuf; sbuf = '';
      if (card.length >= 6 && gap < SWIPE_GAP * 3) {
        e.preventDefault(); e.stopPropagation();
        const el = document.activeElement;
        if (el && 'value' in el && typeof el.value === 'string' && el.value.endsWith(card)) el.value = el.value.slice(0, -card.length);
        A.swipe(card);
      }
      return;
    }
    if (e.key.length !== 1 || !/[0-9A-Za-z]/.test(e.key)) { sbuf = ''; return; }
    sbuf = gap < SWIPE_GAP ? sbuf + e.key : e.key;
  }, true);
  A.swipe = async function (card) {
    const msg = MS.views.swipeMsg('Reading your card…');
    try {
      const x = await MS.domain.cardSwipe(card); msg.remove();
      if (x.known) { MS.views.welcome(x.person, { swipe: true }); document.dispatchEvent(new Event('ms-swipe')); }
      else { A.cardTicket = x.ticket; if (location.hash === '#/card-setup') A.render(); else A.go('/card-setup'); }
    } catch (e) { msg.remove(); MS.views.swipeMsg(e.message || String(e), true); }
  };

  // ---- startup ----
  async function start() {
    try {
      await MS.store.persist();
      await MS.domain.seedIfEmpty();
      await MS.domain.load();
      if (MS.startRoute) { const r = await MS.startRoute(); if (r) location.replace('#' + r); }
      MS.backup.lastAt = (await MS.store.getMeta('lastBackupAt')) || null;
    } catch (e) {
      main().replaceChildren(h('div', { class: 'k-banner k-banner--bad' },
        MS.mode === 'google' ? 'The app could not load: ' + (e.message || e)
          : 'The app could not open its storage: ' + (e.message || e) + '. Close other copies of this app and reload. If this keeps happening, tell a staff member.'));
      return;
    }
    window.addEventListener('hashchange', A.render);
    A.render();
  }
  start();
})();

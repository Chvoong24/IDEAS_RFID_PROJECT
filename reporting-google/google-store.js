/* Google-hosted version: replaces the tablet's storage, PIN check and backups with calls to the Apps Script server
   (Server.gs). Loaded after domain.js, before the screens. The rules for what the public may see, who is staff, and how
   statuses change are enforced on the server; the same rules in domain.js only decide what to draw. */
(function () {
  if (!(window.google && google.script && google.script.run)) return;
  MS.mode = 'google';
  const D = MS.domain;
  let token = '', lastFetch = 0;

  // Calls a server function. If Google's list of callable functions is missing it, go through msApi (the first
  // function in the file), which runs the same api_ function on the server.
  const call = (fn, ...args) => new Promise((res, rej) => {
    const r = google.script.run.withSuccessHandler(res)
      .withFailureHandler(e => rej(e instanceof Error ? e : new Error((e && e.message) || String(e))));
    if (typeof r[fn] === 'function') return r[fn](...args);
    if (typeof r.msApi === 'function') return r.msApi(fn, args);
    rej(new Error('The web app is running an older copy of the script (no ' + fn + '). Paste the newest Makerspace.gs, then Deploy > Manage deployments > Edit > New version.'));
  });

  function apply(st) {
    D.all = { stations: st.stations, categories: st.categories, items: st.items, locations: st.locations, reports: st.reports, commonReports: st.commonReports || [], notes: st.notes || [],
      courses: st.courses || [], semesters: st.semesters || [], badges: st.badges || [], schedule: st.schedule || [], photos: st.photos || {}, msds: st.msds || [] };
    D.maint = st.maintenance || null;
    D.cal = st.calendly || null;
    D.profile = st.profile || null; D.sameName = st.sameName || []; D.myAwards = st.myAwards || []; D.badgeHolders = st.badgeHolders || {};
    MS.me = st.me; MS.sheetWarnings = st.warnings || []; MS.links = st.settings || {};
    MS.config.expiryWarnDays = (st.settings && st.settings.expiryWarnDays) || MS.config.expiryWarnDays;
    const me = st.me || {};
    MS.auth.session = me.staff ? { name: me.name || me.email, by: me.by, viaPin: !!me.viaPin, role: me.role } : null;
    if (!me.viaPin) token = '';
    lastFetch = Date.now();
  }

  D.load = async () => { apply(await call('api_getState', token)); return D.all; };
  D.seedIfEmpty = async () => false;
  D.refreshIfStale = async ms => { if (Date.now() - lastFetch < ms) return false; await D.load(); return true; };
  D.createReport = async input => { const r = await call('api_createReport', input, token); apply(r.state); return { id: r.id, ref: r.ref }; };
  D.updateReport = async (r, by, change) => { const x = await call('api_updateReport', r.id, change, token); apply(x.state); return x.changed; };
  D.setStatus = async (it, status, by, note) => { const x = await call('api_setStatus', it.id, status, note || '', token); apply(x.state); return x.changed; };
  D.setDamaged = async (it, on, by, note) => { const x = await call('api_setDamaged', it.id, !!on, note || '', token); apply(x.state); return x.changed; };
  D.setExpires = async (it, value) => { const x = await call('api_setExpires', it.id, value || '', token); apply(x.state); return x.changed; };
  D.saveNote = async (input, by) => { D.checkNote(input); const x = await call('api_saveNote', input, token); apply(x.state); };
  D.removeNote = async id => { const x = await call('api_removeNote', id, token); apply(x.state); };
  D.answerSameName = async (email, answer) => { const x = await call('api_profileSameName', { email, answer }, token); apply(x.state); };
  D.deleteProfile = async () => { const x = await call('api_deleteProfile', token); apply(x.state); };
  D.saveProfile = async input => { const x = await call('api_saveProfile', input, token); apply(x.state); };
  D.people = () => call('api_people', token);
  // Lab cards (podium). D.swipe = the person who last swiped in (reports are tied to them) until it runs out.
  D.swipe = null;
  D.cardSwipe = async card => { const x = await call('api_cardSwipe', card, token);
    D.swipe = x.known ? Object.assign({ id: x.swipe, until: Date.now() + 9 * 60e3 }, x.person) : null; return x; };
  D.swipeActive = () => D.swipe && D.swipe.until > Date.now() ? D.swipe : null;
  D.cardPrefill = (ticket, email) => call('api_cardPrefill', ticket, email);
  D.cardSetup = (ticket, input) => call('api_cardSetup', ticket, input, token);
  D.cardConfirm = async raw => { const x = await call('api_cardConfirm', raw, token); apply(x.state); return x; };
  // -> { needsConfirm, missing } when prerequisites are missing (call again with confirm: true), else { ok }
  D.awardBadge = async input => { const x = await call('api_awardBadge', input, token); if (x.state) apply(x.state); return x; };
  D.awardBatch = async input => { const x = await call('api_awardBatch', input, token); if (x.state) apply(x.state); return x; };
  D.completeTask = async input => { const x = await call('api_completeTask', input, token); apply(x.state); return x; };
  D.setInitials = async v => { const x = await call('api_setInitials', v, token); apply(x.state); return x; };
  D.workshopInvitees = id => call('api_workshopInvitees', id, token);
  D.calendlyDisconnect = async () => { const x = await call('api_calendlyDisconnect', token); apply(x.state); return x; };
  D.undoTask = async id => { const x = await call('api_undoTask', id, token); apply(x.state); return x; };
  D.importAwards = async rows => { const x = await call('api_importAwards', rows, token); apply(x.state); return x.result; };
  D.revokeAward = async (id, note) => { const x = await call('api_revokeAward', id, note || '', token); apply(x.state); return x; };
  D.clearFlagged = async r => { const x = await call('api_clearFlagged', r.id, token); apply(x.state); return x.result; };
  D.applyAssetList = async () => { throw new Error('The Google version reads the Asset List directly; no file is needed.'); };

  MS.store = { DATA: [], persist: async () => false, getMeta: async () => undefined, setMeta: async () => {} };
  MS.backup = { lastError: '', lastAt: null, schedule() {}, folderSupported: () => false };
  MS.auth = {
    session: null,
    async unlock(entry) {
      try { const r = await call('api_staffPin', entry); if (r.ok) { token = r.token || ''; apply(r.state); } return r; }
      catch (e) { return { ok: false, message: e.message }; }
    },
    lock() { if (token) call('api_lockStaff', token).catch(() => {}); token = ''; if (MS.auth.session && MS.auth.session.viaPin) MS.auth.session = null; },
    by() { return MS.auth.session ? MS.auth.session.by : 'unknown'; },
    lockedForSeconds() { return 0; },
  };
  MS.api = {
    photo: id => call('api_getPhoto', id, token),
    photos: targets => call('api_photos', targets, token),
    setMsds: async (itemId, ids) => { const x = await call('api_setMsds', itemId, ids, token); apply(x.state); return x; },
    setPhoto: async (target, dataUrl) => { const x = await call('api_setPhoto', target, dataUrl, token); apply(x.state); return x; },
    reveal: id => call('api_reveal', id, token),
    refresh: async () => { apply(await call('api_refresh', token)); },
  };
  // QR codes link to ...exec?s=ST-01 (a station) or ?i=EQ-0016 (an item); ?incident opens the incident form;
  // ?r=<report id> (in incident emails) opens that report in the staff area; ?cardconfirm=<code> (card setup email) links a card
  MS.startRoute = () => new Promise(res => {
    try {
      google.script.url.getLocation(loc => {
        const p = (loc && loc.parameter) || {}, ok = v => /^[A-Za-z]{2,3}-\d{1,4}$/.test(v || '');
        const rid = /^[0-9a-f-]{36}$/i.test(p.r || '') ? p.r.toLowerCase() : '';
        if (/^[0-9a-f]{64}$/i.test(p.cardconfirm || '')) return res('/card-confirm/' + p.cardconfirm.toLowerCase());
        res(ok(p.s) ? '/s/' + p.s.toUpperCase() : ok(p.i) ? '/i/' + p.i.toUpperCase() : rid ? '/staff/r/' + rid : 'incident' in p ? '/incident' : '');
      });
    } catch (e) { res(''); }
  });
})();

/* Business rules. No screens in here. */
(function () {
  const S = { all: { stations: [], categories: [], items: [], locations: [], reports: [] } };
  MS.domain = S;

  // Four kinds of item (station-centered equipment is equipment with stationCentered = true).
  // Statuses are listed good -> worst; a report can only move an item toward the worse end.
  S.KINDS = {
    equipment:  { label: 'Equipment',  plural: 'Equipment',   statuses: ['operational', 'reported', 'out_of_service', 'missing'], good: ['operational'] },
    tool:       { label: 'Tool',       plural: 'Tools',       statuses: ['excess', 'sufficient', 'low', 'out'], good: ['excess', 'sufficient'], levels: true },
    consumable: { label: 'Consumable', plural: 'Consumables', statuses: ['excess', 'sufficient', 'low', 'out'], good: ['excess', 'sufficient'], levels: true },
  };
  S.KIND_ORDER = ['equipment', 'tool', 'consumable'];
  S.defaultStatus = kind => (S.KINDS[kind].levels ? 'sufficient' : S.KINDS[kind].statuses[0]);

  // Report types. "sets" = status the report raises the item to; "flag" = a separate flag it turns on.
  S.REPORT_TYPES = {
    problem:  { label: 'Something is broken', short: 'Problem', help: 'It is not working right, or looks unsafe to use.', sets: 'reported' },
    missing:  { label: 'It is missing', short: 'Missing', help: 'Not where it is supposed to be.', sets: 'missing' },
    damaged:  { label: 'It is damaged', short: 'Damaged', help: 'Broken, bent, dull or worn out.', sets: 'damaged' },
    tooldamaged: { label: 'One is damaged', short: 'Damaged', help: 'Broken, bent, dull or worn out.', flag: 'damaged' },
    low:      { label: 'Running low', short: 'Low', help: 'Still some left, but not much.', sets: 'low' },
    out:      { label: 'None left', short: 'Out', help: 'All gone, or none where it should be.', sets: 'out' },
    request:  { label: 'Make a request', short: 'Request', help: 'Ask for a material, a tool, or training.' },
    comment:  { label: 'Leave a comment', short: 'Comment', help: 'Feedback or a note for the staff.' },
    incident: { label: 'Incident (injury / near miss)', short: 'Incident', help: 'Someone got hurt, or nearly did' },
  };
  S.TYPES_FOR = {
    equipment: ['problem', 'missing', 'request', 'comment', 'incident'],
    tool: ['low', 'out', 'tooldamaged', 'request', 'comment'],
    consumable: ['low', 'out', 'request', 'comment'],
    general: ['problem', 'request', 'comment', 'incident'],
  };
  // The report choices for one item. "Running low" is offered unless the item's levels are written out and Low is left
  // blank (crucial one-of-a-kind things go straight to "None left").
  S.typesFor = function (it) {
    if (!it) return S.TYPES_FOR.general;
    const lv = it.levels || {}, anyLv = Object.values(lv).some(Boolean);
    return (S.TYPES_FOR[it.kind] || S.TYPES_FOR.general).filter(t => t !== 'low' || !anyLv || !!lv.low);
  };
  S.alsoCalled = it => it && it.altNames && it.altNames.length ? 'Also called ' + it.altNames.join(', ') : '';
  // Incident report questions (the lab's paper/Google Form, plus which stations were in use). Answers are saved as
  // "Question: answer" lines in the report's Details, so they read well in the Reports spreadsheet too.
  S.INCIDENT_KINDS = ['Injury', 'Near miss (no one hurt)', 'Damage to equipment or the space', 'Fire, smoke or burning', 'Other'];
  S.INCIDENT_HURT = ['Yes', 'No', 'Not sure'];
  S.INCIDENT_FIRSTAID = ['Yes', 'No', 'Not needed'];
  S.INCIDENT_CARE = ['None', 'Went to Davison Health Center', 'Public Safety called', '911 called'];
  S.incidentDetails = function (a) {
    const st = (a.stationIds || []).map(id => (S.station(id) || {}).name).filter(Boolean);
    const lines = [['When', a.when ? a.when.replace('T', ' ') : ''], ['Stations in use', st.length ? st.join(', ') : 'Not at a station'],
      ['Machines involved', (a.machines || []).join(', ')], ['What kind of incident', a.kind], ['Was anyone hurt', a.hurt]];
    if (a.hurt === 'Yes') lines.push(['Who was hurt', a.who], ['Injury', a.injury], ['First aid given', a.firstAid], ['Further care', a.care]);
    lines.push(['What happened', a.what], ['Others present / witnesses', a.witnesses], ['What was done afterward', a.after]);
    return lines.filter(l => l[1]).map(l => l[0] + ': ' + l[1]).join('\n');
  };
  // Reports the public may see a summary of (to avoid duplicates). Requests/comments stay private.
  S.ISSUE_TYPES = ['problem', 'missing', 'damaged', 'tooldamaged', 'low', 'out'];

  S.load = async function () {
    const [stations, categories, items, locations, reports] = await Promise.all(MS.store.DATA.map(n => MS.store.getAll(n)));
    stations.sort((a, b) => a.order - b.order);
    categories.sort((a, b) => a.order - b.order);
    items.sort((a, b) => (a.sheetOrder || 0) - (b.sheetOrder || 0));
    S.all = { stations, categories, items, locations, reports, commonReports: (await MS.store.getMeta('commonReports')) || [],
      badges: (await MS.store.getMeta('badges')) || [], msds: (await MS.store.getMeta('msds')) || [],
      notes: (await MS.store.getMeta('notes')) || [] };
    return S.all;
  };
  S.seedIfEmpty = async function () {
    if (await MS.store.getMeta('seeded')) return false;
    await S.applyAssetList(MS.seed, 'setup');
    await MS.store.setMeta('seeded', MS.seed.publishedAt);
    return true;
  };

  S.station = id => S.all.stations.find(s => s.id === id);
  S.category = id => S.all.categories.find(c => c.id === id);
  S.item = id => S.all.items.find(i => i.id === id);
  S.report = id => S.all.reports.find(r => r.id === id);
  // Common Reports (sheet tab): ready-made problems for a station page, or for some machines.
  const commons = () => S.all.commonReports || [];
  S.common = id => commons().find(c => c.id === id);
  S.commonFor = it => it && it.kind === 'equipment' ? commons().filter(c => c.on === 'machine' && c.itemIds.includes(it.id)) : [];
  S.commonAtStation = stId => commons().filter(c => c.on === 'station' && c.stationId === stId);
  // ---------- Profiles (Google version: each person's own Wesleyan sign-in) ----------
  S.AFFILIATIONS = ['Student', 'Faculty', 'Staff', 'Not affiliated'];
  S.AFF_LABELS = { Student: 'Student', Faculty: 'Wesleyan faculty', Staff: 'Wesleyan staff', 'Not affiliated': 'Not affiliated with Wesleyan' };
  S.affLabel = a => S.AFF_LABELS[a === 'Other' ? 'Not affiliated' : a] || a || '';
  S.DEPARTMENTS = ['CoDES', 'CiS', 'Physics', 'Studio'];
  S.preferredName = p => p ? ((p.preferred || '').split(',')[0].trim() || p.firstName || p.name || '') : '';
  // Announcement levels: lab (the whole lab), station (a station or a location), equipment (one machine or item).
  // Levels: Main Lab ('lab'), Room 13 ('room13'), station (a station or a location), equipment (one machine or item).
  S.noteLevel = n => n.target === 'lab' ? 'lab' : n.target === 'room13' ? 'room13' : /^(station|place):/.test(n.target) ? 'station' : 'equipment';
  // Room 13: anything whose location (Current Loc, Loc 1-3, or the Room of a listed location) says "Room 13" (13A, 13B... count).
  const R13 = /\broom\s*13(?!\d)/i;
  S.inRoom13 = it => {
    if (!it) return false;
    const txt = [it.location, it.subloc].concat(it.places || []).filter(Boolean);
    return txt.some(t => R13.test(t) || (S.all.locations || []).some(l => l.name && l.name.toLowerCase() === String(t).toLowerCase() && R13.test((l.room || '') + ' ' + l.name)));
  };
  S.stationHasRoom13 = stId => S.activeItems().some(i => S.stationsOf(i).includes(stId) && S.inRoom13(i));
  // Text colour for a station's announcements: its symbol colour, darkened until it reads well on white (contrast >= 4.5).
  S.readableColor = function (hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return '';
    const rgb = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255);
    const lum = c => { const f = v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    // Lower the lightness (keeping hue and saturation, so yellows become gold rather than grey-olive) until it reads on white.
    const mx = Math.max(...rgb), mn = Math.min(...rgb); let l = (mx + mn) / 2; const d = mx - mn;
    const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    let hue = d === 0 ? 0 : mx === rgb[0] ? ((rgb[1] - rgb[2]) / d + 6) % 6 : mx === rgb[1] ? (rgb[2] - rgb[0]) / d + 2 : (rgb[0] - rgb[1]) / d + 4;
    const toRgb = L => { const c = (1 - Math.abs(2 * L - 1)) * sat, x = c * (1 - Math.abs(hue % 2 - 1)), m0 = L - c / 2;
      const [r, g, b] = hue < 1 ? [c, x, 0] : hue < 2 ? [x, c, 0] : hue < 3 ? [0, c, x] : hue < 4 ? [0, x, c] : hue < 5 ? [x, 0, c] : [c, 0, x]; return [r + m0, g + m0, b + m0]; };
    // Greyish colours (little saturation) read as "faded/disabled" at the minimum, so they are taken darker (contrast 7).
    const need = sat < 0.15 ? 7 : 4.5;
    let out = rgb;
    if (1.05 / (lum(rgb) + 0.05) < need) { while (l > 0 && 1.05 / (lum(out = toRgb(l)) + 0.05) < need) l -= 0.01; }
    return '#' + out.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
  };

  // The station an announcement belongs to (for its logo and colour): the station itself, or the item's first station.
  S.noteStation = n => {
    if (n.target.startsWith('station:')) return S.station(n.target.slice(8)) || null;
    const it = S.item(n.target); const id = it ? S.stationsOf(it)[0] : null; return id ? S.station(id) : null;
  };
  // Everything showing now for everyone, newest first, split by level (the welcome pop-up). name = what it's about.
  S.announcementGroups = function () {
    const out = { lab: [], room13: [], station: [], equipment: [] };
    (S.all.notes || []).filter(n => S.noteActive(n) && n.audience !== 'staff').sort((a, b) => b.ts.localeCompare(a.ts)).forEach(n => {
      const t = S.noteTarget(n.target); if (!t) return;
      out[S.noteLevel(n)].push(Object.assign({ name: t.label.replace(/ \([^)]*\)$/, ''), route: t.route }, n));
    });
    return out;
  };
  // The semester we are in, or the last one that started (between semesters); null if none has started yet.
  S.currentSemester = () => { let cur = null; (S.all.semesters || []).forEach(x => { if (x.start <= S.today()) cur = x; }); return cur; };
  S.course = id => (S.all.courses || []).find(c => c.id === id);
  S.courseLabel = id => { const c = S.course(id); return c ? (c.code && c.name !== c.code ? c.code + ' · ' + c.name : c.name) : null; };
  // Year in school: stored as a graduation year so it moves up when the spring semester ends (its End date on the
  // Semesters tab, else May 31). Same rule as the server.
  S.STANDINGS = ['Freshman', 'Sophomore', 'Junior', 'Senior'];
  S.schoolYearEnd = (today = S.today()) => {
    const y = +today.slice(0, 4); let roll = y + '-05-31';
    (S.all.semesters || []).forEach(x => { if (/spring/i.test(x.name) && x.end.slice(0, 4) === String(y)) roll = x.end; });
    return today > roll ? y + 1 : y;
  };
  // '' (not given), 'Graduate', one of STANDINGS, or 'Graduated'
  S.standing = (classYear, today) => {
    if (!classYear) return '';
    if (classYear === 'Grad') return 'Graduate';
    const left = +classYear - S.schoolYearEnd(today);
    return left < 0 ? 'Graduated' : S.STANDINGS[Math.max(0, 3 - left)];
  };
  S.standingLabel = st => st === 'Graduate' ? 'Graduate student' : st;
  S.profilesOn = () => MS.mode === 'google' && !!(MS.me && MS.me.email) && !MS.me.isPodium;
  // 'new' = no profile yet; 'semester' = made before the current semester started; '' = fine.
  S.profileNeeded = () => {
    if (!S.profilesOn()) return '';
    const p = S.profile, cur = S.currentSemester();
    return !p ? 'new' : (cur && p.confirmedFor !== cur.id ? 'semester' : '');
  };

  // ---------- Badges (definitions from the Badges tab; awards only in the Google version) ----------
  S.badges = () => S.all.badges || [];
  S.badge = id => S.badges().find(b => b.id === id);
  S.badgeImg = b => b && b.image ? MS.asset('symbols/badges/' + b.image) : '';
  S.badgesAtStation = stId => S.badges().filter(b => b.stationIds.includes(stId));
  S.badgesLabWide = () => S.badges().filter(b => !b.stationIds.length);
  // My current badges (active, not expired)
  S.myActive = () => new Set((S.myAwards || []).filter(a => a.status === 'active').map(a => a.badgeId));
  S.myAward = id => (S.myAwards || []).filter(a => a.badgeId === id && a.status !== 'renewed').slice(-1)[0] || null;
  S.holders = id => (S.badgeHolders || {})[id] || { count: 0, names: [] };
  // Badges that let you use this machine without supervision, lowest tier first.
  S.useAloneBadges = it => S.badges().filter(b => b.useAlone && b.itemIds.includes(it.id)).sort((a, b) => (a.tier || 0) - (b.tier || 0));
  S.canAward = id => !!(MS.me && MS.me.canAward && MS.me.canAward.includes(id));
  S.tierLabel = b => b.tier === null || b.tier === undefined ? 'Orientation' : 'Tier ' + b.tier + (b.useAlone ? ' · use on your own' : ' · supervised use');

  // ---------- Staff notes ----------
  // A note sits on a station ("station:ST-01"), an item ("EQ-0016") or a place ("place:LOC-003"). It shows until the end
  // of its Expires day ("" = doesn't expire). Audience "staff" = staff screens only.
  const pad = n => String(n).padStart(2, '0');
  S.today = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  S.inDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return S.today(d); };
  S.NOTE_DAYS = 7;
  // ---------- Workshops (Calendly; D.cal is null when Calendly is disconnected, which hides everything) ----------
  S.calOn = () => !!(S.cal && S.cal.on);
  S.workshops = () => (S.cal && S.cal.workshops) || [];
  S.workshop = id => S.workshops().find(w => w.id === id);
  S.sessionsOf = w => ((S.cal && S.cal.sessions) || []).filter(x => x.workshopId === w.id).sort((a, b) => a.start.localeCompare(b.start));
  const knowsMe = () => MS.mode === 'google' && MS.me && !MS.me.needsId && !MS.me.viaPin;
  const staffView = () => !!(MS.auth && MS.auth.session);
  // A workshop that requires a badge is shown only to people who hold it (staff, and the shared podium, see all).
  S.workshopVisible = w => !w.requires || staffView() || !knowsMe() || S.myActive().has(w.requires);
  S.workshopsFor = ({ stationId, itemId, badgeId }) => S.workshops().filter(w =>
    (badgeId ? w.leadsTo === badgeId : itemId ? w.itemIds.includes(itemId) : w.stationId === stationId) && S.workshopVisible(w));
  // Next workshops for me: ones I'm ready for (have what they require) that lead to a badge I don't hold yet.
  S.suggestedWorkshops = () => { const mine = S.myActive(); return S.workshops().filter(w => w.leadsTo && !mine.has(w.leadsTo) && (!w.requires || mine.has(w.requires))); };
  // The Calendly page for a workshop (opened on a session's day), with name and email filled in when we know them.
  S.signupUrl = (w, sess) => {
    const q = [], p = S.profile, me = MS.me || {};
    if (knowsMe() && p) { if (p.name) q.push('name=' + encodeURIComponent(p.name)); if (me.email) q.push('email=' + encodeURIComponent(me.email)); }
    if (sess) { const d = new Date(sess.start), ymd = S.today(d); q.push('month=' + ymd.slice(0, 7), 'date=' + ymd); }
    return w.link + (q.length ? '?' + q.join('&') : '');
  };
  // ---------- Maintenance (Google version: D.maint = { tasks, log, assign, staff }) ----------
  // Each frequency has periods. A check is done if ticked during the current period; overdue if the current period's
  // due date has passed, or the previous period went by without a tick; "due soon" near the due date.
  S.MAINT_FREQ = { continuous: 'Continuous', weekly: 'Weekly', monthly: 'Monthly', semesterly: 'Semesterly', yearly: 'Yearly' };
  const addDays = (ymd, n) => { const d = new Date(ymd + 'T12:00:00'); d.setDate(d.getDate() + n); return S.today(d); };
  S.addDays = addDays;
  const fallStart = y => { const f = (S.all.semesters || []).find(x => /fall/i.test(x.name) && x.start.slice(0, 4) === String(y)); return f ? f.start : y + '-09-01'; };
  S.maintPeriod = function (freq, ymd) {
    if (freq === 'weekly') { const dow = new Date(ymd + 'T12:00:00').getDay(), start = addDays(ymd, -((dow + 6) % 7)); return { start, due: addDays(start, 6), next: addDays(start, 7), soon: addDays(start, 4) }; }
    if (freq === 'monthly') {
      const start = ymd.slice(0, 8) + '01', d = new Date(start + 'T12:00:00'); d.setMonth(d.getMonth() + 1);
      const next = S.today(d), due = addDays(next, -1); return { start, due, next, soon: addDays(due, -6) };
    }
    if (freq === 'semesterly') {
      const sems = (S.all.semesters || []).slice().sort((a, b) => a.start.localeCompare(b.start));
      let i = -1; sems.forEach((x, k) => { if (x.start <= ymd) i = k; });
      if (i >= 0) { const x = sems[i], next = sems[i + 1] ? sems[i + 1].start : addDays(x.end, 1) > ymd ? addDays(x.end, 1) : addDays(ymd, 1); return { start: x.start, due: x.end, next, soon: addDays(x.end, -13), name: x.name }; }
      const y = ymd.slice(0, 4), first = ymd.slice(5) < '07-01';
      const start = first ? y + '-01-01' : y + '-07-01', due = first ? y + '-05-31' : y + '-12-31';
      return { start, due, next: first ? y + '-07-01' : (+y + 1) + '-01-01', soon: addDays(due, -13) };
    }
    if (freq === 'yearly') {
      const y = +ymd.slice(0, 4), start = ymd >= fallStart(y) ? fallStart(y) : fallStart(y - 1), next = ymd >= fallStart(y) ? fallStart(y + 1) : fallStart(y);
      const due = addDays(next, -1); return { start, due, next, soon: addDays(due, -29) };
    }
    return null;
  };
  const lastDone = (taskId, itemId) => {
    let last = null; ((S.maint && S.maint.log) || []).forEach(e => { if (e.status !== 'undone' && e.taskId === taskId && e.itemId === (itemId || '') && (!last || e.ts > last.ts)) last = e; });
    return last;
  };
  S.maintStatus = function (task, itemId, today = S.today()) {
    const last = lastDone(task.id, itemId), lastDay = last ? S.today(new Date(last.ts)) : '';
    if (task.frequency === 'continuous') return { state: 'any', last };
    const cur = S.maintPeriod(task.frequency, today), prev = S.maintPeriod(task.frequency, addDays(cur.start, -1));
    if (last && lastDay >= cur.start) return { state: 'done', due: cur.due, nextDue: S.maintPeriod(task.frequency, cur.next).due, last };
    if (today > cur.due || (last && lastDay < prev.start)) return { state: 'overdue', due: today > cur.due ? cur.due : prev.due, last };
    return { state: today >= cur.soon ? 'soon' : 'upcoming', due: cur.due, last };
  };
  S.staffByEmail = email => ((S.maint && S.maint.staff) || []).find(p => p.email === email) || null;
  S.myInitials = () => {
    const me = MS.me || {}, p = me.email && S.staffByEmail(me.email);
    return me.viaPin ? String((MS.auth.session && MS.auth.session.by) || '').toUpperCase() : p ? p.initials : '';
  };
  // One entry per thing to tick: a task with machines listed is one check per machine.
  S.maintChecks = function () {
    if (!S.maint) return [];
    const mine = S.myInitials(), out = [];
    (S.maint.tasks || []).forEach(t => (t.itemIds.length ? t.itemIds : ['']).forEach(iid => {
      const assignees = (S.maint.assign[t.id + '|' + iid] || []).map(e => S.staffByEmail(e)).filter(Boolean);
      const it = iid ? S.item(iid) : null;
      out.push({ key: t.id + '|' + iid, task: t, itemId: iid, item: it, stationId: t.stationId || (it && it.stationId) || null, assignees,
        mine: assignees.some(p => (MS.me && p.email === MS.me.email && !MS.me.viaPin) || (mine && p.initials === mine)), status: S.maintStatus(t, iid) });
    }));
    return out;
  };
  S.maintHistory = (taskId, itemId) => ((S.maint && S.maint.log) || []).filter(e => e.taskId === taskId && e.itemId === (itemId || '')).sort((a, b) => b.ts.localeCompare(a.ts));
  S.noteActive = n => !n.removed && (!n.expires || n.expires >= S.today());
  const allNotes = () => S.all.notes || [];
  S.notesOn = (target, staff) => allNotes().filter(n => n.target === target && S.noteActive(n) && (staff || n.audience !== 'staff'))
    .sort((a, b) => b.ts.localeCompare(a.ts));
  // Notes shown on an item page: its own, then each of its stations' notes.
  S.notesForItem = (it, staff) => S.notesOn(it.id, staff).concat(...S.stationsOf(it).map(x => S.notesOn('station:' + x, staff).map(n => Object.assign({ fromStation: x }, n))));
  S.noteTarget = function (target) {   // { label, route } or null if it no longer exists
    if (target === 'lab') return { label: 'Main Lab', route: '/' };
    if (target === 'room13') return { label: 'Room 13', route: '/' };
    if (target.startsWith('station:')) { const st = S.station(target.slice(8)); return st ? { label: st.name + ' (station)', route: '/s/' + st.id } : null; }
    if (target.startsWith('place:')) {
      const id = target.slice(6), p = S.places().find(x => x.id === id) || S.all.locations.find(l => l.id === id);
      return p ? { label: p.name + ' (location)', route: '/p/' + encodeURIComponent(id) } : null;
    }
    const it = S.item(target); return it ? { label: it.name + ' (' + (S.KINDS[it.kind] ? S.KINDS[it.kind].label.toLowerCase() : it.kind) + ')', route: '/i/' + it.id } : null;
  };
  S.checkNote = function (input) {
    const text = String(input.text || '').trim(), expires = String(input.expires || '').trim();
    if (!text) throw new Error('Write the note first.');
    if (text.length > 1000) throw new Error('Keep notes under 1000 characters.');
    if (!S.noteTarget(String(input.target || ''))) throw new Error('Pick what the note is about.');
    if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) throw new Error('Expiry must be a date, or choose "Doesn\'t expire".');
    return { target: input.target, text, expires, audience: input.audience === 'staff' ? 'staff' : 'everyone' };
  };
  S.saveNote = async function (input, by) {
    const v = S.checkNote(input), now = new Date().toISOString(), list = allNotes().slice();
    if (input.id) {
      const n = list.find(x => x.id === input.id); if (!n) throw new Error('That note no longer exists.');
      Object.assign(n, v, { updated: now, updatedBy: by });
    } else list.push(Object.assign({ id: 'N-' + MS.uid().slice(0, 8), ts: now, by, removed: false }, v));
    S.all.notes = list; await MS.store.setMeta('notes', list);
  };
  S.removeNote = async function (id, by) {
    const n = allNotes().find(x => x.id === id); if (!n) return;
    Object.assign(n, { removed: true, updated: new Date().toISOString(), updatedBy: by });
    await MS.store.setMeta('notes', S.all.notes);
  };

  // A report is "about" an item if it names it, or if it is a station-wide report that flagged it.
  S.reportTouches = (r, itemId) => r.itemId === itemId || (r.flagged || []).includes(itemId);
  S.activeStations = () => S.all.stations.filter(s => !s.retired);
  // Home grid: stations with a number in the Stations tab's "#" column, in that order (all of them if none are numbered).
  S.homeStations = () => S.activeStations().filter(s => s.home !== false && !s.general && !s.staffOnly).sort((a, b) => (a.order || 0) - (b.order || 0));
  S.activeItems = () => S.all.items.filter(i => !i.retired);
  S.symbolUrl = st => st && st.symbol ? MS.asset('symbols/stations/' + st.symbol) : '';
  S.categorySymbolUrl = c => c && c.symbol ? MS.asset('symbols/types/' + c.symbol) : '';

  // ---- where items live on the podium ----
  // An item can be at several stations and kept in several places (tools/consumables: comma lists in the sheet).
  S.stationsOf = i => (i.stationIds && i.stationIds.length) ? i.stationIds : (i.stationId ? [i.stationId] : []);
  S.placesOf = i => (i.placeList && i.placeList.length) ? i.placeList : (i.place && !i.stationId ? [i.place] : []);
  S.itemsAtStation = stId => S.activeItems().filter(i => S.stationsOf(i).includes(stId));
  S.generalItems = () => S.activeItems().filter(i => !S.stationsOf(i).length && !S.placesOf(i).length);
  // The station named "General" (Stations tab): home of every item with no other station. null if the sheet has none.
  S.generalStation = () => S.activeStations().find(s => s.general) || null;
  // Use-Categories (the sheet's "Use-Categories" tab): tools and consumables are grouped by them on every list page.
  // Returns [[category or null, items], ...] in the tab's order, "no use-category" last, A-Z inside each group.
  // An item with several use-categories is listed under each of them.
  S.categoriesOf = i => ((i.categoryIds && i.categoryIds.length) ? i.categoryIds : (i.categoryId ? [i.categoryId] : [])).filter(k => S.category(k));
  S.byUseCategory = function (list) {
    const groups = new Map(), add = (k, i) => { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); };
    list.forEach(i => { const ks = S.categoriesOf(i); if (ks.length) ks.forEach(k => add(k, i)); else add('', i); });
    const ord = k => (S.category(k) || { order: 1e6 }).order;
    return [...groups.keys()].sort((a, b) => ord(a) - ord(b)).map(k => [S.category(k) || null, groups.get(k).slice().sort(S.rowOrder)]);
  };
  // Order inside a use-category row: General first, then stations in the home-page order, staff-only ones (In-House)
  // last; A-Z inside each. An item at several stations sits with the earliest of them.
  S.stationRank = id => {
    const st = S.station(id); if (!st) return 1e7;
    if (st.general) return -1;
    if (st.staffOnly) return 1e6 + (st.order || 0);
    return (st.home === false ? 1e5 : 0) + (st.order || 0);
  };
  S.rowOrder = (a, b) => {
    const r = i => Math.min(1e7, ...S.stationsOf(i).map(S.stationRank));
    return r(a) - r(b) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  };
  // ---- MSDS (safety data sheets): the MSDS tab, and the items whose MSDS column links them ----
  S.msdsAll = () => S.all.msds || [];
  S.msdsById = id => S.msdsAll().find(d => d.id === id) || null;
  S.msdsOf = it => ((it && it.msds) || []).map(S.msdsById).filter(Boolean);
  S.msdsItems = id => S.activeItems().filter(i => (i.msds || []).includes(id)).sort(S.rowOrder);
  // Station by station (General first, then the home-page order, staff-only last). A sheet used at several stations is
  // listed under each, with the items there that use it; a sheet no item links yet, or only items with no station, is
  // listed under General (or "Lab-wide" when there is no General station).
  S.msdsByStation = function () {
    const groups = new Map(), add = (key, sd, it) => {
      if (!groups.has(key)) groups.set(key, new Map());
      const g = groups.get(key); if (!g.has(sd.id)) g.set(sd.id, { sd, items: [] });
      if (it && !g.get(sd.id).items.includes(it)) g.get(sd.id).items.push(it);
    };
    const gen = S.generalStation(), home = gen ? gen.id : '';
    S.msdsAll().forEach(sd => {
      const its = S.msdsItems(sd.id);
      if (!its.length) return add(home, sd, null);
      its.forEach(it => { const sts = S.stationsOf(it).filter(x => S.station(x)); (sts.length ? sts : [home]).forEach(x => add(x, sd, it)); });
    });
    const rank = k => k ? S.stationRank(k) : -2, byName = (a, b) => a.sd.name.localeCompare(b.sd.name, undefined, { numeric: true, sensitivity: 'base' });
    return [...groups.keys()].sort((a, b) => rank(a) - rank(b)).map(k => [k ? S.station(k) : null, [...groups.get(k).values()].sort(byName)]);
  };
  S.placeItems = placeId => S.activeItems().filter(i => S.placesOf(i).some(p => p.id === placeId));
  // Tools & supplies are grouped by where they are kept: storage spots (sheet order), then rooms, stations, other.
  S.places = function () {
    const map = new Map();
    S.activeItems().forEach(i => S.placesOf(i).forEach(p => { if (!map.has(p.id)) map.set(p.id, Object.assign({}, p)); }));
    const rank = p => p.type === 'location' ? S.all.locations.findIndex(l => l.id === p.id)
      : p.type === 'room' ? 1000 : p.type === 'station' ? 2000 + ((S.station(p.id) || {}).order || 0) : 3000;
    return [...map.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  };
  S.placeRoom = p => { if (!p || p.type !== 'location') return ''; const l = S.all.locations.find(x => x.id === p.id); return l ? l.room : ''; };
  // Every page an item is listed on (stations first, then places). homeOf = the first, or `prefer` if it is one of them.
  S.homesOf = it => {
    const sub = { tool: '/tools', consumable: '/supplies' }[it.kind] || '';
    const subName = { tool: ' tools', consumable: ' consumables' }[it.kind] || '';
    const out = S.stationsOf(it).map(x => ({ route: '/s/' + x + sub, name: ((S.station(x) || {}).name || 'Station') + subName }))
      .concat(S.placesOf(it).map(p => ({ route: '/p/' + encodeURIComponent(p.id), name: p.name })));
    return out.length ? out : [{ route: '/s/general', name: 'General Tools and Consumables' }];
  };
  S.homeOf = (it, prefer) => { const hs = S.homesOf(it); return hs.find(x => x.route === prefer) || hs[0]; };

  // ---- status ----
  const isGoodStatus = it => !S.KINDS[it.kind] || S.KINDS[it.kind].good.includes(it.status);
  const badSupports = it => S.all.items.filter(s => s.linkedTo === it.id && !s.retired && s.kind === 'equipment' && s.status !== 'operational');
  // Tools a machine needs ("Required For" on the Tools tab) that are out or damaged.
  S.toolsNeededBy = it => S.all.items.filter(a => a.kind === 'tool' && !a.retired && (a.requiredFor || []).includes(it.id));
  const badTools = it => S.toolsNeededBy(it).filter(a => a.status === 'out' || a.damaged);
  // Equipment is only as available as the equipment linked to it (a laser needs its chiller).
  S.effectiveStatus = function (it) {
    if (it.kind !== 'equipment' || it.status !== 'operational') return it.status;
    const bad = badSupports(it);
    if (!bad.length) return 'operational';
    return bad.some(s => s.status === 'out_of_service' || s.status === 'missing') ? 'out_of_service' : 'reported';
  };
  // Short explanations shown next to the status (never change the status itself).
  S.notes = function (it) {
    const out = [];
    if (it.kind === 'equipment') {
      const sup = badSupports(it);
      if (sup.length && it.status === 'operational') out.push('Affected by: ' + sup.map(s => s.name).join(', '));
      badTools(it).forEach(a => out.push((a.status === 'out' ? 'Missing tool: ' : 'Damaged tool: ') + a.name));
    }
    if (it.kind === 'tool' && it.damaged) out.push('Damaged reported');
    return out;
  };
  S.statusNote = it => S.notes(it).join(' · ');
  S.isGood = it => S.effectiveStatus(it) === it.status && isGoodStatus(it) && !(it.kind === 'tool' && it.damaged) && !S.notes(it).length;
  S.troubleCount = items => items.filter(i => !S.isGood(i)).length;

  // ---- expiry (consumables) ----
  S.daysUntil = iso => Math.ceil((new Date(iso + 'T23:59:59') - Date.now()) / 86400000);
  S.expiryState = function (it) {
    if (!it.expires || it.expires === 'N/A') return null;
    const d = S.daysUntil(it.expires);
    return d < 0 ? { state: 'expired', days: d } : d <= MS.config.expiryWarnDays ? { state: 'soon', days: d } : { state: 'ok', days: d };
  };

  // ---- changes ----
  async function saveItem(it) { it.updatedAt = new Date().toISOString(); await MS.store.put('items', it); MS.backup.schedule(); }
  const hist = (it, e) => { it.statusHistory = it.statusHistory || []; it.statusHistory.push(Object.assign({ id: MS.uid(), ts: new Date().toISOString() }, e)); };

  S.setStatus = async function (it, status, by, note) {
    if (it.status === status) return false;
    if (!S.KINDS[it.kind].statuses.includes(status)) throw new Error('Status "' + status + '" does not apply to ' + it.kind);
    hist(it, { by, from: it.status, to: status, note: note || '' });
    it.status = status;
    await saveItem(it);
    return true;
  };
  S.setDamaged = async function (it, on, by, note) {
    if (!!it.damaged === !!on) return false;
    hist(it, { by, flag: 'damaged', on: !!on, note: note || '' });
    it.damaged = !!on;
    await saveItem(it);
    return true;
  };
  // Expiry can be set on the tablet or in the sheet; the most recent change wins (see applyAssetList).
  S.setExpires = async function (it, value, by) {
    value = (value || '').trim();
    if (/^n\/?a$/i.test(value)) value = 'N/A';
    if (value && value !== 'N/A' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use a date or N/A.');
    if ((it.expires || '') === value) return false;
    hist(it, { by, field: 'expires', fromValue: it.expires || '', toValue: value, note: '' });
    it.expires = value;
    await saveItem(it);
    return true;
  };

  const OPEN = ['open', 'in_progress'];
  S.isOpen = r => OPEN.includes(r.status);
  // What reporters may see about other people's reports: issues only, summary only, no names or IDs.
  S.publicOpenFor = itemId => S.all.reports
    .filter(r => S.reportTouches(r, itemId) && S.isOpen(r) && S.ISSUE_TYPES.includes(r.type))
    .sort((a, b) => b.ts.localeCompare(a.ts));

  // Issues closed (resolved / won't fix) in the past week, newest first. Closed time = last status change, else Updated.
  S.closedAt = r => { const h = (r.history || []).filter(e => e.kind === 'status').map(e => e.ts).sort(); return h[h.length - 1] || r.updated || r.updatedAt || r.ts; };
  S.publicClosedFor = (itemId, days = 7) => { const cut = new Date(Date.now() - days * 864e5).toISOString();
    return S.all.reports.filter(r => S.reportTouches(r, itemId) && !S.isOpen(r) && S.ISSUE_TYPES.includes(r.type) && S.closedAt(r) >= cut)
      .sort((a, b) => S.closedAt(b).localeCompare(S.closedAt(a))); };

  S.createReport = async function (input) {
    const now = new Date().toISOString();
    let id = MS.uid(), ref = id.replace(/-/g, '').slice(0, 6).toUpperCase();
    while (S.all.reports.some(r => r.ref === ref)) { id = MS.uid(); ref = id.replace(/-/g, '').slice(0, 6).toUpperCase(); }
    const it = input.itemId ? S.item(input.itemId) : null;
    if (it && !S.typesFor(it).includes(input.type)) throw new Error('That kind of report does not apply here.');
    const cr = input.commonId ? S.checkCommon(input.commonId, input.type, it, input.stationId) : null;
    const r = {
      id, ref, ts: now, type: input.type,
      itemId: it ? it.id : null, itemKind: it ? it.kind : null,
      stationId: it ? (it.stationId || null) : (input.stationId || null),
      summary: (input.summary || '').trim(), details: (input.details || '').trim(),
      photo: input.photo || null,
      // Anonymous = hidden from the public and normal staff, but the ID is kept so a higher-level admin can recover it.
      anonymous: !!input.anonymous, reporterId: (input.reporterId || '').trim() || null,
      status: 'open',
      history: [{ id: MS.uid(), ts: now, by: 'podium', kind: 'created', text: '' }],
      commonId: cr ? cr.id : null,
      flagged: cr && cr.on === 'station' ? cr.itemIds.filter(x => S.item(x) && !S.item(x).retired) : [],
    };
    await MS.store.put('reports', r);
    S.all.reports.push(r);
    // Issue reports change the item right away (never toward "better"). Only staff set it back.
    const T = S.REPORT_TYPES[r.type], why = (T && T.short) + ' reported at podium (' + r.ref + ')';
    if (it && T && T.sets) {
      const order = S.KINDS[it.kind].statuses;
      if (order.includes(T.sets) && order.indexOf(T.sets) > order.indexOf(it.status)) await S.setStatus(it, T.sets, 'system', why);
    }
    if (it && T && T.flag === 'damaged') await S.setDamaged(it, true, 'system', why);
    for (const x of r.flagged) {   // a station-wide common report flags its machines
      const m = S.item(x);
      if (m && m.status === 'operational') await S.setStatus(m, 'reported', 'system', 'Station report: ' + r.summary + ' (' + r.ref + ')');
    }
    MS.backup.schedule();
    return r;
  };

  // A common report must be a Problem, and must belong where it is sent from.
  S.checkCommon = function (cid, type, it, stationId) {
    const cr = S.common(cid);
    if (!cr || type !== 'problem') throw new Error('That report is no longer offered here. Please go back and try again.');
    if (cr.on === 'machine' ? !(it && cr.itemIds.includes(it.id)) : (it || stationId !== cr.stationId))
      throw new Error('That report is no longer offered here. Please go back and try again.');
    return cr;
  };

  // Station-wide report fixed: set its flagged machines back to Operational in one go. A machine is left alone if staff
  // changed it to something else (e.g. Out of service) or if it has another open problem report of its own.
  S.clearFlagged = async function (r, by) {
    const out = { cleared: [], kept: [] };
    for (const x of r.flagged || []) {
      const m = S.item(x); if (!m) continue;
      const other = S.all.reports.some(o => o.id !== r.id && S.isOpen(o) && S.ISSUE_TYPES.includes(o.type) && S.reportTouches(o, x));
      if (m.status !== 'reported') out.kept.push({ name: m.name, why: m.status === 'operational' ? 'already Operational' : 'it is ' + (MS.STATUS_LABEL[m.status] || m.status) });
      else if (other) out.kept.push({ name: m.name, why: 'it has its own open report' });
      else { await S.setStatus(m, 'operational', by, 'Cleared with station report ' + r.ref); out.cleared.push(m.name); }
    }
    return out;
  };

  S.updateReport = async function (r, by, change) {
    const ts = new Date().toISOString();
    if (change.status && change.status !== r.status) {
      r.history.push({ id: MS.uid(), ts, by, kind: 'status', from: r.status, to: change.status, text: change.text || '' });
      r.status = change.status;
    } else if (change.text) {
      r.history.push({ id: MS.uid(), ts, by, kind: 'note', text: change.text });
    } else return false;
    await MS.store.put('reports', r);
    MS.backup.schedule();
    return true;
  };

  // ---- Asset list from the Google Sheet (podium-data/asset-list.json, format v2) ----
  const SHEET_FIELDS = ['kind', 'name', 'sheetName', 'commonName', 'brand', 'model', 'notes', 'link', 'location', 'subloc',
    'places', 'overflowLoc', 'deepStorageLoc', 'stationId', 'stationName', 'categoryId', 'categoryIds', 'categoryName', 'place', 'fields',
    'stationCentered', 'linkedTo', 'requiredFor', 'levels', 'stationTied', 'useLinks', 'link', 'sheetOrder', 'stationIds', 'placeList', 'altNames', 'msds'];
  const DEFAULTS = { altNames: [], msds: [], useLinks: [], link: '', places: [], categoryIds: [], requiredFor: [], fields: {}, levels: null, place: null, stationId: null, categoryId: null,
    stationCentered: false, stationTied: false, sheetOrder: 0, stationIds: [], placeList: [] };
  // One normal form for every value, so an unchanged row never counts as "changed".
  const sheetValue = (nu, f) => {
    const v = nu[f];
    if (v == null || v === '') return f in DEFAULTS ? DEFAULTS[f] : '';
    return v;
  };
  S.validateAssetList = function (d) {
    if (!d || d.format !== 'makerspace-asset-list') throw new Error('That file is not an asset list from the sheet.');
    if (d.version !== 2) throw new Error(d.version < 2 ? 'That asset list is from an older Publish script. Update the script in the sheet and publish again.'
      : 'That asset list is from a newer Publish script than this app understands.');
    for (const k of ['stations', 'categories', 'items', 'locations']) if (!Array.isArray(d[k])) throw new Error('Asset list is missing "' + k + '".');
    for (const it of d.items) if (!it.id || !S.KINDS[it.kind]) throw new Error('Asset list has an item without a valid ID or kind.');
    return d;
  };
  // The sheet decides what items ARE; the app keeps status, flags and history. Removed rows are retired, never deleted.
  S.applyAssetList = async function (list, by) {
    S.validateAssetList(list);
    const now = new Date().toISOString(), sum = { added: 0, updated: 0, retired: 0, restored: 0, unchanged: 0 };
    list.items.forEach((it, i) => { it.sheetOrder = i + 1; });
    const incoming = new Map(list.items.map(i => [i.id, i]));
    const items = S.all.items.map(x => x);
    for (const old of items) {
      const nu = incoming.get(old.id);
      if (!nu) {
        if (!old.retired) { old.retired = true; old.retiredReason = 'Removed from the sheet'; old.updatedAt = now; sum.retired++; }
        continue;
      }
      incoming.delete(old.id);
      let changed = false;
      for (const f of SHEET_FIELDS) {
        const v = sheetValue(nu, f);
        if (JSON.stringify(old[f]) !== JSON.stringify(v)) { old[f] = v; if (f !== 'sheetOrder') changed = true; }
      }
      // Expiry: a date changed in the sheet since we last looked wins; otherwise keep the tablet's value.
      const sheetExp = nu.expires || '';
      if ((old.sheetExpires || '') !== sheetExp) { old.sheetExpires = sheetExp; if ((old.expires || '') !== sheetExp) { old.expires = sheetExp; } changed = true; }
      if (old.retired && old.retiredReason === 'Removed from the sheet') { old.retired = false; old.retiredReason = ''; sum.restored++; changed = true; }
      if (S.KINDS[old.kind] && !S.KINDS[old.kind].statuses.includes(old.status)) { old.status = S.defaultStatus(old.kind); changed = true; }
      if (changed) { old.updatedAt = now; sum.updated++; } else sum.unchanged++;
    }
    for (const nu of incoming.values()) {
      const it = { id: nu.id };
      for (const f of SHEET_FIELDS) it[f] = sheetValue(nu, f);
      Object.assign(it, { expires: nu.expires || '', sheetExpires: nu.expires || '', status: S.defaultStatus(nu.kind), damaged: false,
        statusHistory: [], retired: false, retiredReason: '', createdAt: now, updatedAt: now });
      items.push(it); sum.added++;
    }
    // stations/categories: sheet order wins; ones no longer listed are kept (old reports point at them) but retired
    const keep = (incomingList, current, map) => {
      const ids = new Set(incomingList.map(x => x.id));
      return incomingList.map(map).concat(current.filter(x => !ids.has(x.id)).map(x => Object.assign({}, x, { retired: true, order: 9999 })));
    };
    const stations = keep(list.stations, S.all.stations, s => ({ id: s.id, name: s.name, order: s.order, home: s.home !== false, symbol: s.symbol || '', color: s.color || '', bannerColor: s.bannerColor || '', staffOnly: !!s.staffOnly, general: !!s.general, retired: false }));
    const categories = keep(list.categories, S.all.categories, c => ({ id: c.id, name: c.name, order: c.order, symbol: c.symbol || '', color: c.color || '', retired: false }));
    await MS.store.replaceAll({ stations, categories, items, locations: list.locations }, ['stations', 'categories', 'items', 'locations']);
    await MS.store.setMeta('commonReports', list.commonReports || []);
    await MS.store.setMeta('badges', list.badges || []);
    await MS.store.setMeta('msds', list.msds || []);
    await MS.store.setMeta('assetList', { publishedAt: list.publishedAt, appliedAt: now, by, warnings: list.warnings || [], summary: sum });
    await S.load();
    MS.backup.schedule();
    return sum;
  };
})();

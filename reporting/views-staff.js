/* Staff area (behind the PIN). Anonymous reports always show as "Anonymous"; their ID is never displayed here. */
(function () {
  const h = MS.h, D = MS.domain, V = MS.views, St = MS.staff = {};
  const go = p => MS.app.go(p);
  const by = () => MS.auth.by();
  const REPORT_STATUSES = ['open', 'in_progress', 'resolved', 'wont_fix'];
  const filters = { status: 'open', type: '', station: '', kind: '' };   // kept while the app is open
  const itemFilters = { station: '', kind: '', attention: false, retired: false };

  St.guard = fn => (MS.auth.session ? fn() : (setTimeout(() => go('/staff'), 0), h('p', {}, 'Locked.')));

  const itemLabel = r => { const it = r.itemId && D.item(r.itemId); return it ? it.name : r.itemName ? r.itemName + ' (removed)' : '(general)'; };
  const stationLabel = id => { const n = String(id || '').split(',').map(x => D.station(x)).filter(Boolean).map(s => s.name); return n.length ? n.join(', ') : 'General'; };
  const sel = (id, value, options, onchange) => h('select', { class: 'k-input', id, onchange },
    options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));

  // PIN screen
  St.pin = function () {
    if (MS.auth.session) { setTimeout(() => go('/staff/dashboard'), 0); return h('p', {}, 'Opening…'); }
    if (MS.mode === 'google' && MS.me && !MS.me.isPodium) return h('div', { class: 'k-card r-pinform' }, h('h1', {}, 'Staff'),
      h('p', {}, 'You are signed in as ', h('strong', {}, MS.me.email || 'an unknown account'), ', which is not on the staff list.'),
      h('p', { class: 'k-muted' }, 'Ask the lab Owner to add you to the Staff tab of the Makerspace Reports spreadsheet.'),
      h('a', { class: 'k-btn k-btn--secondary', href: '#/' }, 'Back to podium'));
    const input = h('input', { class: 'k-input r-pin', id: 'pin', type: 'password', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
    const msg = h('div', { class: 'k-err', role: 'alert' });
    const btn = h('button', { class: 'k-btn', type: 'submit' }, 'Unlock');
    async function submit(e) {
      e.preventDefault(); btn.disabled = true; msg.textContent = '';
      const r = await MS.auth.unlock(input.value);
      input.value = '';
      if (r.ok) go('/staff/dashboard'); else { msg.textContent = r.message; btn.disabled = false; input.focus(); }
    }
    const wait = MS.auth.lockedForSeconds();
    if (wait) msg.textContent = 'Too many tries. Wait ' + wait + ' seconds.';
    return h('form', { class: 'r-pinform k-card', onsubmit: submit },
      h('h1', {}, 'Staff'),
      h('div', { class: 'k-field' }, h('label', { for: 'pin' }, 'PIN followed by your initials'), input,
        h('span', { class: 'k-hint' }, 'Example: the lab PIN, then "js" for John Smith.')),
      msg, h('div', { class: 'k-row' }, btn, h('a', { class: 'k-btn k-btn--secondary', href: '#/' }, 'Back to podium')));
  };

  // Inbox
  St.inbox = function () {
    const list = D.all.reports.filter(r =>
      (filters.status === 'all' || (filters.status === 'open' ? D.isOpen(r) : !D.isOpen(r))) &&
      (!filters.type || r.type === filters.type) && (!filters.kind || (r.itemKind || 'general') === filters.kind) &&
      (!filters.station || (r.stationId || 'general').split(',').includes(filters.station))
    ).sort((a, b) => b.ts.localeCompare(a.ts));
    const rerender = () => MS.app.render();
    const tab = (v, l) => h('button', { class: 'k-tab', 'aria-pressed': String(filters.status === v), onclick: () => { filters.status = v; rerender(); } }, l);
    const openN = D.all.reports.filter(D.isOpen).length;
    return h('div', {},
      h('h1', {}, 'Reports ', h('span', { class: 'k-sub' }, '(' + openN + ' open)')),
      lastBackupBanner(),
      h('div', { class: 'k-tabs' }, tab('open', 'Open'), tab('closed', 'Resolved / won\'t fix'), tab('all', 'All')),
      h('div', { class: 'r-filters' },
        h('label', {}, 'Type', sel('flt-type', filters.type, [['', 'Any type']].concat(Object.keys(D.REPORT_TYPES).filter(t => t).map(t => [t, D.REPORT_TYPES[t].short])), e => { filters.type = e.target.value; rerender(); })),
        h('label', {}, 'Kind', sel('flt-kind', filters.kind, [['', 'Any kind']].concat(D.KIND_ORDER.map(k => [k, D.KINDS[k].label])).concat([['general', 'General']]), e => { filters.kind = e.target.value; rerender(); })),
        h('label', {}, 'Station', sel('flt-station', filters.station, [['', 'Any station']].concat(D.all.stations.map(s => [s.id, s.name])).concat([['general', 'General']]), e => { filters.station = e.target.value; rerender(); }))),
      list.length ? h('table', { class: 'k-table r-inbox' },
        h('thead', {}, h('tr', {}, ['Ref', 'Type', 'About', 'Summary', 'When', 'Status'].map(t => h('th', {}, t)))),
        h('tbody', {}, list.map(r => h('tr', { class: 'r-rowlink', tabindex: '0', onclick: () => go('/staff/r/' + r.id), onkeydown: e => { if (e.key === 'Enter') go('/staff/r/' + r.id); } },
          h('td', {}, h('code', {}, r.ref)), h('td', {}, D.REPORT_TYPES[r.type] ? D.REPORT_TYPES[r.type].short : r.type),
          h('td', {}, itemLabel(r), h('br'), h('small', { class: 'k-muted' }, r.itemId && D.item(r.itemId) ? homeLabel(D.item(r.itemId)) : stationLabel(r.stationId))),
          h('td', {}, r.summary, r.photo || r.hasPhoto ? ' 📷' : ''), h('td', {}, V.ago(r.ts)), h('td', {}, MS.chip(r.status))))))
        : h('p', { class: 'k-muted r-empty' }, 'No reports match.'));
  };

  function lastBackupBanner() {
    if (MS.backup.lastError) return h('p', { class: 'k-banner k-banner--bad' }, MS.backup.lastError, ' ', h('a', { href: '#/staff/data' }, 'Fix it'));
    return null;
  }

  // ---- shared bits for items ----
  const stOrder = i => { const s = i.stationId && D.station(i.stationId); return s ? s.order : i.place ? 5000 : 10000; };
  const homeLabel = i => D.stationsOf(i).map(stationLabel).concat(D.placesOf(i).map(p => p.name)).join(', ') || 'General';
  const sevSort = kind => (a, b) => D.KINDS[kind].statuses.indexOf(D.effectiveStatus(b)) - D.KINDS[kind].statuses.indexOf(D.effectiveStatus(a)) || stOrder(a) - stOrder(b);
  const histText = e => e.flag ? 'Damaged flag ' + (e.on ? 'on' : 'cleared')
    : e.field === 'expires' ? 'Expiry ' + (e.fromValue || '(none)') + ' → ' + (e.toValue || '(none)')
    : MS.STATUS_LABEL[e.from] + ' → ' + MS.STATUS_LABEL[e.to];
  const ruleFor = i => i.levels && i.levels[i.status] ? h('div', { class: 'k-muted' }, MS.STATUS_LABEL[i.status] + ' means: ' + i.levels[i.status]) : null;

  // Dashboard: everything that needs attention, by kind
  // ---------- Dashboard: one card per kind of thing needing attention, then maintenance by station ----------
  const latestOpenFor = it => D.all.reports.filter(r => D.reportTouches(r, it.id) && D.isOpen(r)).sort((a, b) => b.ts.localeCompare(a.ts))[0];
  const itemLine = (i, extra) => { const r = latestOpenFor(i);
    const rule = i.levels && i.levels[i.status] ? MS.STATUS_LABEL[i.status] + ' means: ' + i.levels[i.status] : '';
    return { chip: [MS.chip(D.effectiveStatus(i)), i.damaged ? MS.chip('damaged') : null], text: i.name, onclick: () => statusModal(i), attrs: { 'data-item': i.id },
      cls: ['out', 'out_of_service', 'missing'].includes(D.effectiveStatus(i)) ? 'r-line--bad' : 'r-line--warn',
      sub: [homeLabel(i), D.statusNote(i), rule, r ? D.REPORT_TYPES[r.type].short + ': ' + r.summary + ' (' + V.ago(r.ts) + ')' : '', extra ? extra(i) : ''].filter(Boolean).join(' · ') }; };
  // A summary card: a hexagon with the count (red if any, green if none) and one box listing the most urgent.
  const sumCard = (id, title, about, lines, o = {}) => V.card({ id, name: title,
    sym: V.hex(lines.length ? '#c8102e' : '#3d8b4f', { text: o.count != null ? o.count : lines.length }),
    right: [h('span', { class: 'r-banner-mach r-banner-about' }, about)], bg: lines.length ? '#f7d9dd' : '#d9eedf',
    boxes: [V.boxOf(o.boxTitle || 'Most urgent', lines, { none: '✓ Nothing here right now', max: 8, moreHref: o.more, extra: o.extra })] });
  St.dashboard = function () {
    const active = D.activeItems();
    const eq = active.filter(i => i.kind === 'equipment' && !D.isGood(i)).sort(sevSort('equipment'));
    const tools = active.filter(i => i.kind === 'tool' && (['low', 'out'].includes(i.status) || i.damaged)).sort(sevSort('tool'));
    const cons = active.filter(i => i.kind === 'consumable' && ['low', 'out'].includes(i.status)).sort(sevSort('consumable'));
    const expiring = active.filter(i => i.kind === 'consumable' && D.expiryState(i) && D.expiryState(i).state !== 'ok')
      .sort((a, b) => D.expiryState(a).days - D.expiryState(b).days);
    const incidents = D.all.reports.filter(r => r.type === 'incident').sort((a, b) => b.ts.localeCompare(a.ts)), openInc = incidents.filter(D.isOpen);
    const openAll = D.all.reports.filter(D.isOpen).sort((a, b) => b.ts.localeCompare(a.ts));
    const notes = (D.all.notes || []).filter(D.noteActive).sort((a, b) => b.ts.localeCompare(a.ts));
    const expText = i => { const e = D.expiryState(i); return e.state === 'expired' ? 'Expired ' + i.expires : 'Expires ' + i.expires + ' (in ' + V.count(e.days, 'day') + ')'; };
    const repLine = r => ({ chip: MS.chip(r.status), text: r.summary || D.REPORT_TYPES[r.type].label, href: '#/staff/r/' + r.id, cls: r.type === 'incident' ? 'r-line--bad' : 'r-line--warn',
      sub: [D.REPORT_TYPES[r.type].short, itemLabel(r), stationLabel(r.stationId), V.ago(r.ts)].join(' · ') });
    const newNote = h('button', { type: 'button', class: 'k-link r-addnote', onclick: () => St.noteEditor({}) }, '+ New note');
    const mtList = MS.mode === 'google' && D.maint && D.maint.tasks.length ? D.maintChecks() : [];
    return h('div', { class: 'r-wide' },
      h('h1', {}, 'Dashboard'),
      lastBackupBanner(),
      V.panel('Needs attention', 'Tap a line to set its status or open the report.', V.cardGrid([
        V.card({ id: 'dash-notes', name: 'Announcements', sym: V.hex('#2f6db5', { text: notes.length }), bg: '#dbe7f6',
          right: [h('span', { class: 'r-banner-mach r-banner-about' }, 'Notes showing now')],
          boxes: [V.boxOf('Showing now', notes.map(n => { const t = D.noteTarget(n.target);
            return { text: n.text, cls: 'r-line--ann' + (n.audience === 'staff' ? ' r-line--staff' : ''), onclick: () => St.noteEditor(n),
              sub: (t ? t.label : n.target) + ' · ' + (n.expires ? 'until ' + V.day(n.expires) : 'no end date') }; }),
            { none: 'No notes are showing', max: 8, moreHref: '#/staff/notes', extra: newNote })] }),
        sumCard('dash-open', 'Open reports', 'All open reports, newest first', openAll.map(repLine), { more: '#/staff/inbox' }),
        sumCard('dash-eq', 'Machines needing attention', 'Reported, out of service, missing, or missing a tool it needs', eq.map(i => itemLine(i)), { more: '#/staff/items' }),
        sumCard('dash-tools', 'Tools low', 'Low, out or damaged', tools.map(i => itemLine(i, x => x.requiredFor && x.requiredFor.length ? 'Needed for: ' + x.requiredFor.map(y => (D.item(y) || { name: y }).name).join(', ') : '')), { more: '#/staff/items' }),
        sumCard('dash-cons', 'Consumables low', 'Low or out', cons.map(i => itemLine(i)), { more: '#/staff/items' }),
        sumCard('dash-exp', 'Expiring soon', 'Expired, or expiring within ' + MS.config.expiryWarnDays + ' days', expiring.map(i => Object.assign(itemLine(i, expText), { cls: D.expiryState(i).state === 'expired' ? 'r-line--bad' : 'r-line--warn' })), { more: '#/staff/items' }),
        sumCard('dash-inc', 'Incident reports', 'Open incidents (newest first)', openInc.map(repLine), { more: '#/staff/inbox', boxTitle: 'Open incidents' })
      ], 'r-cards--dash')),
      mtList.length ? V.panel('Maintenance', 'Tap a task to tick it done.', maintCards(mtList, { max: 8, more: '#/staff/maintenance' }), 'dash-mt') : null);
  };

  // Station-wide report: the machines it flagged, and one button to set them all back.
  let clearMsg = null;   // { reportId, el } survives the re-render after clearing
  function flaggedBox(r) {
    const ms = r.flagged.map(D.item).filter(Boolean), stillReported = ms.filter(m => m.status === 'reported');
    const out = clearMsg && clearMsg.reportId === r.id ? clearMsg.el : h('div', { role: 'status' });
    const btn = h('button', { class: 'k-btn k-btn--small', onclick: async () => {
      btn.disabled = true; btn.textContent = 'Working…';
      try {
        const x = await D.clearFlagged(r, MS.auth.by());
        const el = h('div', { class: 'k-banner k-banner--ok', role: 'status' },
          x.cleared.length ? 'Set back to Operational: ' + x.cleared.join(', ') + '.' : 'Nothing needed changing.',
          x.kept.length ? h('div', {}, 'Left as is: ' + x.kept.map(k => k.name + ' (' + k.why + ')').join(', ') + '.') : null);
        clearMsg = { reportId: r.id, el }; MS.app.render();
      } catch (e) { out.className = 'k-banner k-banner--bad'; out.textContent = e.message; btn.disabled = false; btn.textContent = 'Set them all back to Operational'; }
    } }, 'Set them all back to Operational');
    return h('div', { class: 'k-stack r-flagged' },
      h('div', {}, h('strong', {}, 'Flagged as Reported: '), ms.map((m, i) => [i ? ', ' : '', m.name, ' ', MS.chip(D.effectiveStatus(m))])),
      stillReported.length ? h('div', {}, btn, h('div', { class: 'k-hint' }, 'Once the problem is fixed. Machines with their own open report, or that you set to Out of service, are left as they are.')) : null,
      out);
  }

  // Report detail
  St.report = function (id) {
    const r = D.report(id); if (!r) return V.notFound();
    const it = r.itemId && D.item(r.itemId);
    const statusSel = sel('rs', r.status, REPORT_STATUSES.map(s => [s, MS.STATUS_LABEL[s]]));
    const note = h('textarea', { class: 'k-input', id: 'rn', maxlength: '2000', placeholder: 'What was done, or a note for the team' });
    const itemSel = it ? sel('is', it.status, D.KINDS[it.kind].statuses.map(s => [s, MS.STATUS_LABEL[s]])) : null;
    const dmg = it && it.kind === 'tool' ? h('input', { type: 'checkbox', id: 'idmg', checked: !!it.damaged }) : null;
    const msg = h('div', { role: 'status' });
    async function save() {
      const text = note.value.trim(), status = statusSel.value, why = (text || 'Updated from report') + ' (' + r.ref + ')';
      const changed = await D.updateReport(r, by(), { status, text });
      let itemChanged = false;
      if (it && itemSel.value !== it.status) itemChanged = await D.setStatus(it, itemSel.value, by(), why);
      if (dmg) itemChanged = (await D.setDamaged(it, dmg.checked, by(), why)) || itemChanged;
      if (!changed && !itemChanged) { msg.className = 'k-banner'; msg.textContent = 'Nothing to save: change the status or write a note.'; return; }
      MS.app.render();
    }
    // Anonymous: never shown here. In the Google version an Admin or the Owner can look it up; each look is recorded.
    const canReveal = MS.mode === 'google' && MS.auth.session && !MS.auth.session.viaPin && ['admin', 'owner'].includes(MS.auth.session.role);
    const revealOut = h('span', {});
    const who = r.anonymous ? h('span', {}, h('strong', {}, 'Anonymous'), h('span', { class: 'k-muted' }, ' (the reporter asked to hide their identity) '),
        canReveal ? h('button', { class: 'k-link', onclick: async ev => { ev.target.disabled = true;
          try { const x = await MS.api.reveal(r.id); revealOut.replaceChildren(' → ', h('code', {}, [x.email, x.reporterId].filter(Boolean).join(' · ') || 'not given'), h('span', { class: 'k-muted' }, ' (this look was recorded)')); ev.target.remove(); }
          catch (e) { revealOut.textContent = ' ' + e.message; ev.target.disabled = false; } } }, 'Show who (Admin)') : null, revealOut)
      : (r.reporterEmail || r.reporterId ? h('code', {}, [r.reporterEmail, r.reporterId].filter(Boolean).join(' · ')) : h('span', { class: 'k-muted' }, 'not given'));
    const photoBox = h('div', {});
    if (r.photo) photoBox.append(h('img', { class: 'k-photo', src: r.photo, alt: 'Photo from the reporter' }));
    else if (r.hasPhoto) photoBox.append(h('button', { class: 'k-btn k-btn--secondary k-btn--small', onclick: async ev => {
      ev.target.disabled = true; ev.target.textContent = 'Loading photo…';
      try { const src = await MS.api.photo(r.id); photoBox.replaceChildren(src ? h('img', { class: 'k-photo', src, alt: 'Photo from the reporter' }) : h('span', { class: 'k-muted' }, 'Photo not found.')); }
      catch (e) { photoBox.replaceChildren(h('span', { class: 'k-err' }, e.message)); } } }, '📷 Show photo'));
    return h('div', {},
      V.back('/staff/inbox', 'Inbox'),
      h('h1', {}, (D.REPORT_TYPES[r.type] || { short: r.type }).short + ': ' + (r.summary || '(no summary)')),
      h('div', { class: 'k-row' }, MS.chip(r.status), h('span', { class: 'k-muted' }, 'Ref ' + r.ref + ' · ' + MS.fmtDate(r.ts))),
      h('div', { class: 'r-detail' },
        h('section', { class: 'k-card k-stack' },
          r.type === 'incident' ? h('div', {}, h('strong', {}, 'Station(s): '), r.stationId ? stationLabel(r.stationId) : 'Not at a station') : h('div', {}, h('strong', {}, 'About: '), it ? [it.name, ' ', MS.chip(D.effectiveStatus(it)), it.damaged ? [' ', MS.chip('damaged')] : null, ' · ', homeLabel(it)] : ['(general) · ', stationLabel(r.stationId)]),
          it && D.statusNote(it) ? h('div', { class: 'k-muted' }, D.statusNote(it)) : null,
          (r.flagged || []).length ? flaggedBox(r) : null,
          h('div', {}, h('strong', {}, 'Reporter: '), who),
          r.details ? h('div', {}, h('strong', {}, 'Details'), h('p', { class: 'r-pre' }, r.details)) : null,
          photoBox),
        h('section', { class: 'k-card' },
          h('h2', {}, 'Update'),
          h('div', { class: 'k-field' }, h('label', { for: 'rs' }, 'Report status'), statusSel),
          it ? h('div', { class: 'k-field' }, h('label', { for: 'is' }, (D.KINDS[it.kind].levels ? 'Level' : 'Item status') + ' (' + it.name + ')'), itemSel,
            h('span', { class: 'k-hint' }, 'Nothing clears on its own: set this back when it is fixed or restocked.')) : null,
          dmg ? h('label', { class: 'k-check' }, dmg, 'Damaged (leave ticked until it is fixed or replaced)') : null,
          h('div', { class: 'k-field' }, h('label', { for: 'rn' }, 'Note'), note),
          msg, h('button', { class: 'k-btn', onclick: save }, 'Save'))),
      h('h2', {}, 'History'),
      h('ul', { class: 'k-timeline k-card' }, r.history.slice().reverse().map(e => h('li', {},
        h('strong', {}, MS.fmtDate(e.ts)), ' · ', e.by, ' · ',
        e.kind === 'created' ? 'Report created' : e.kind === 'status' ? MS.STATUS_LABEL[e.from] + ' → ' + MS.STATUS_LABEL[e.to] : 'Note',
        e.text ? h('div', { class: 'r-pre' }, e.text) : null))));
  };

  // ---------- Maintenance: station boards, tick done (notes + initials), undo ----------
  const MT_LABEL = { overdue: 'Overdue', soon: 'Due soon', upcoming: 'Due', done: 'Done', any: 'Continuous' };
  const mtChip = st => h('span', { class: 'r-mt r-mt--' + st.state }, MT_LABEL[st.state] +
    (st.state === 'overdue' || st.state === 'soon' || st.state === 'upcoming' ? ' ' + fmtD(st.due) : st.state === 'done' && st.nextDue ? ' · next by ' + fmtD(st.nextDue) : ''));
  const mtName = c => c.task.task + (c.item ? ' — ' + c.item.name : '');
  const mtLast = e => e ? [fmtD(S10(e.ts)), ' · ', h('strong', {}, e.initials), e.notes ? h('span', { class: 'k-muted' }, ' · ' + e.notes) : null] : h('span', { class: 'k-muted' }, 'Never');
  const S10 = ts => D.today(new Date(ts));
  St.tickModal = function (c, after) {
    MS.modal((box, close) => {
      const notes = h('textarea', { class: 'k-input', id: 'mt-notes', rows: '3', maxlength: '500', placeholder: 'Optional, e.g. replaced the filter, low on cleaner' });
      const ini = h('input', { class: 'k-input r-ini', id: 'mt-ini', maxlength: '4', minlength: '2', autocomplete: 'off', value: D.myInitials() });
      const err = h('div', { class: 'k-err', role: 'alert' });
      const save = h('button', { class: 'k-btn', id: 'mt-save', onclick: async () => {
        err.textContent = ''; save.disabled = true;
        try { await D.completeTask({ taskId: c.task.id, itemId: c.itemId, initials: ini.value, notes: notes.value }); close(); after ? after() : MS.app.render(); }
        catch (e) { err.textContent = e.message; save.disabled = false; }
      } }, 'Mark done');
      MS.append(box, [h('h2', {}, mtName(c)),
        h('p', { class: 'k-muted' }, D.MAINT_FREQ[c.task.frequency] + (c.stationId ? ' · ' + stationLabel(c.stationId) : '')),
        c.task.instructions ? h('p', { class: 'r-pre k-banner' }, c.task.instructions) : null,
        h('div', { class: 'k-field' }, h('label', { for: 'mt-notes' }, 'Notes (optional)'), notes),
        h('div', { class: 'k-field' }, h('label', { for: 'mt-ini' }, 'Your initials'), ini,
          h('span', { class: 'k-hint' }, 'Must match your initials on the Staff tab' + (MS.me && MS.me.viaPin ? '; the check is recorded under that person.' : '.'))),
        err, h('div', { class: 'k-row' }, save, h('button', { class: 'k-link', onclick: close }, 'Cancel'))]);
      (ini.value ? notes : ini).focus();
    });
  };
  const canUndo = e => {
    const s = MS.auth.session || {}, admin = ['admin', 'owner'].includes(s.role) && !s.viaPin;
    const mine = MS.me && MS.me.viaPin ? e.initials === D.myInitials() : MS.me && e.email === MS.me.email;
    return e.status !== 'undone' && (admin || (mine && Date.now() - new Date(e.ts).getTime() < 10 * 60 * 1000));
  };
  function checkRow(c) {
    const hist = D.maintHistory(c.task.id, c.itemId);
    return h('tr', { class: 'r-mtrow r-mtrow--' + c.status.state, 'data-key': c.key },
      h('td', {}, h('strong', {}, mtName(c)), c.task.instructions ? h('div', { class: 'k-muted r-mt-instr' }, c.task.instructions) : null),
      h('td', {}, D.MAINT_FREQ[c.task.frequency]), h('td', {}, mtChip(c.status)), h('td', {}, mtLast(c.status.last),
        hist.length ? h('details', {}, h('summary', {}, 'History (' + hist.length + ')'), h('ul', { class: 'r-mt-hist' }, hist.slice(0, 12).map(e => h('li', { class: e.status === 'undone' ? 'r-skip' : '' },
          MS.fmtDate(e.ts), ' · ', e.initials, e.notes ? ' · ' + e.notes : '', e.status === 'undone' ? ' (undone)' : '',
          canUndo(e) ? h('button', { class: 'k-link', onclick: async ev => { ev.target.disabled = true; try { await D.undoTask(e.id); MS.app.render(); } catch (x) { alertBox(x.message); ev.target.disabled = false; } } }, ' Undo') : null)))) : null),
      h('td', {}, c.assignees.length ? c.assignees.map(p => p.initials).join(', ') : h('span', { class: 'k-muted' }, '—')),
      h('td', {}, h('button', { class: 'k-btn k-btn--small', 'data-tick': c.key, onclick: () => St.tickModal(c) }, c.status.state === 'done' ? 'Tick again' : 'Tick done')));
  }
  const alertBox = m => MS.modal((box, close) => MS.append(box, [h('p', {}, m), h('button', { class: 'k-btn', onclick: close }, 'OK')]));
  const MT_ORDER = { overdue: 0, soon: 1, upcoming: 2, any: 3, done: 4 };
  const mtSort = (a, b) => MT_ORDER[a.status.state] - MT_ORDER[b.status.state] || (a.status.due || '').localeCompare(b.status.due || '') || mtName(a).localeCompare(mtName(b));
  // The whole-lab board uses the IDEAS Lab logo (the one already in the page header).
  const labLogo = () => { const l = document.querySelector('.r-logo'); return l ? h('img', { class: 'r-mt-sym', src: l.src, alt: '' }) : V.symbol(null, 'r-mt-sym'); };
  // Your initials (own account): shown on the Maintenance page with a Change link. 2-4 letters; taken ones refused.
  St.initialsModal = function () {
    MS.modal((box, close) => {
      const inp = h('input', { class: 'k-input r-ini', id: 'in-ini', maxlength: '4', autocomplete: 'off', value: D.myInitials() });
      const err = h('div', { class: 'k-err', role: 'alert' });
      const save = h('button', { class: 'k-btn', id: 'in-ini-save', onclick: async () => {
        err.textContent = ''; save.disabled = true;
        try { await D.setInitials(inp.value); close(); MS.app.render(); } catch (e) { err.textContent = e.message; save.disabled = false; }
      } }, 'Save');
      MS.append(box, [h('h2', {}, 'Your initials'),
        h('p', { class: 'k-muted' }, '2 to 4 letters. If someone else already has yours, add a middle initial (e.g. BDP).'),
        h('div', { class: 'k-field' }, h('label', { for: 'in-ini' }, 'Initials'), inp), err,
        h('div', { class: 'k-row' }, save, h('button', { class: 'k-link', onclick: close }, 'Cancel'))]);
      inp.focus(); inp.select();
    });
  };
  function initialsBar() {
    const staff = (D.maint && D.maint.staff) || [], by = {};
    staff.forEach(p => { (by[p.initials] = by[p.initials] || []).push(p); });
    const dupes = Object.keys(by).filter(k => by[k].length > 1);
    const mine = D.myInitials(), own = MS.me && !MS.me.viaPin;
    const clash = own && mine && by[mine] && by[mine].length > 1;
    const admin = ['admin', 'owner'].includes((MS.auth.session || {}).role);
    return [own ? h('p', { class: 'k-muted', id: 'mt-myini' }, 'Your initials: ', h('strong', {}, mine || '—'), ' · ',
        h('button', { class: 'k-link', id: 'mt-ini-change', onclick: St.initialsModal }, 'Change my initials')) : null,
      clash ? h('p', { class: 'k-banner k-banner--warn', id: 'mt-ini-clash' }, 'Someone else also has the initials ' + mine + '. Change yours to 3-4 letters before ticking tasks.') : null,
      admin && dupes.length ? h('p', { class: 'k-banner k-banner--warn', id: 'mt-dupes' }, 'Shared initials on the Staff tab: ',
        dupes.map(k => k + ' (' + by[k].map(p => p.name).join(', ') + ')').join('; '), '. Those people can\'t tick tasks until each has their own.') : null];
  }
  let mtView = null;   // 'mine' or 'all', kept while the app is open
  // Maintenance cards, one per station: Overdue & due soon | Coming up | Done recently.
  function histModal(c) {
    MS.modal((box, close) => {
      const hist = D.maintHistory(c.task.id, c.itemId);
      MS.append(box, [h('h2', {}, mtName(c)), h('p', { class: 'k-muted' }, D.MAINT_FREQ[c.task.frequency] + ' · ', mtChip(c.status)),
        c.task.instructions ? h('p', { class: 'r-pre k-banner' }, c.task.instructions) : null,
        hist.length ? h('ul', { class: 'r-mt-hist' }, hist.slice(0, 12).map(e => h('li', { class: e.status === 'undone' ? 'r-skip' : '' },
          MS.fmtDate(e.ts), ' · ', e.initials, e.notes ? ' · ' + e.notes : '', e.status === 'undone' ? ' (undone)' : '',
          canUndo(e) ? h('button', { class: 'k-link', onclick: async ev => { ev.target.disabled = true; try { await D.undoTask(e.id); close(); MS.app.render(); } catch (x) { alertBox(x.message); ev.target.disabled = false; } } }, ' Undo') : null)))
          : h('p', { class: 'k-muted' }, 'Never done.'),
        h('div', { class: 'k-row' }, h('button', { class: 'k-btn', onclick: () => { close(); St.tickModal(c); } }, 'Tick again'), h('button', { class: 'k-link', onclick: close }, 'Close'))]);
    });
  }
  const who = c => [c.assignees.map(p => p.initials).join(', '), c.mine ? 'yours' : ''].filter(Boolean).join(' · ');
  function maintCards(list, o = {}) {
    const groups = {};
    list.forEach(c => { const k = c.stationId || ''; (groups[k] = groups[k] || []).push(c); });
    const keys = Object.keys(groups).sort((a, b) => (a ? (D.station(a) || {}).order || 0 : 1e9) - (b ? (D.station(b) || {}).order || 0 : 1e9));
    return V.cardGrid(keys.map(k => {
      const cs = groups[k].slice().sort(mtSort), st = k && D.station(k);
      const due = cs.filter(c => c.status.state === 'overdue' || c.status.state === 'soon').sort((a, b) => (b.mine - a.mine) || mtSort(a, b));
      const later = cs.filter(c => c.status.state === 'upcoming' || c.status.state === 'any');
      const done = cs.filter(c => c.status.state === 'done').sort((a, b) => ((b.status.last || {}).ts || '').localeCompare((a.status.last || {}).ts || ''));
      const tick = c => ({ chip: mtChip(c.status), text: mtName(c), sub: [who(c), c.status.last ? 'last done ' + fmtD(S10(c.status.last.ts)) + ' · ' + c.status.last.initials + (c.status.last.notes ? ' · ' + c.status.last.notes : '') : ''].filter(Boolean).join(' · '), onclick: () => St.tickModal(c), cls: c.status.state === 'overdue' ? 'r-line--bad' : c.status.state === 'soon' ? 'r-line--warn' : 'r-line--mt', attrs: { 'data-tick': c.key, 'data-key': c.key } });
      const box = (title, lines, none) => V.boxOf(title, lines, { none, max: o.max || 999, moreHref: o.more });
      const nOver = due.filter(c => c.status.state === 'overdue').length;
      const right = [h('span', { class: 'r-banner-eqhead' }, 'Maintenance'), h('span', { class: 'r-banner-mach' }, V.count(cs.length, 'task')),
        nOver ? h('span', { class: 'r-banner-issue' }, nOver + ' overdue') : due.length ? h('span', { class: 'r-banner-issue r-banner-issue--soon' }, due.length + ' due soon') : null];
      const boxes = [box('Overdue & due soon', due.map(tick), '✓ Nothing overdue'), box('Coming up', later.map(tick), 'Nothing else coming up'),
        box('Done recently', done.map(c => ({ chip: mtChip(c.status), text: mtName(c), cls: 'r-line--ok', onclick: () => histModal(c), attrs: { 'data-done': c.key, 'data-key': c.key },
          sub: c.status.last ? fmtD(S10(c.status.last.ts)) + ' · ' + c.status.last.initials + (c.status.last.notes ? ' · ' + c.status.last.notes : '') : '' })), 'Nothing done this period')];
      return st ? V.stationCardOf(st, { id: 'mt-' + k, right, boxes, href: undefined })
        : V.card({ id: 'mt-general', name: 'General / whole lab', sym: labLogoBanner(), right, bg: '#e3e5e8', boxes });
    }), 'r-cards--maint');
  }
  const labLogoBanner = () => { const l = document.querySelector('.r-logo'); return l ? h('img', { class: 'r-sym r-sym--banner r-sym--lab', src: l.src, alt: '' }) : V.hex('#8a8f98'); };
  St.maintenance = function () {
    if (MS.mode !== 'google') return h('p', {}, 'Maintenance schedules are part of the online version.');
    const all = D.maintChecks();
    if (!all.length) return h('div', {}, h('h1', {}, 'Maintenance'), h('p', { class: 'k-banner' }, 'No maintenance tasks yet. Add them on the Maintenance tab of the Asset List (Task, Station, Machines, Frequency, Assigned To, Instructions).'));
    const anyMine = all.some(c => c.mine);
    if (!mtView) mtView = anyMine ? 'mine' : 'all';
    const list = all.filter(c => mtView === 'all' || c.mine);
    const n = st => list.filter(c => c.status.state === st).length;
    const toggle = (v, label) => h('button', { class: 'k-btn k-btn--small' + (mtView === v ? '' : ' k-btn--secondary'), id: 'mt-view-' + v, onclick: () => { mtView = v; MS.app.render(); } }, label);
    return h('div', { class: 'r-wide' }, h('h1', {}, 'Maintenance'), initialsBar(),
      h('div', { class: 'k-row' }, toggle('mine', 'My tasks'), toggle('all', 'Everyone'),
        h('span', { class: 'k-muted', id: 'mt-summary' }, n('overdue') + ' overdue · ' + n('soon') + ' due soon · ' + n('done') + ' done this period')),
      mtView === 'mine' && !list.length ? h('p', { class: 'k-banner' }, 'Nothing is assigned to you. Admins assign tasks with the "Assigned To" cell on the Maintenance tab, or the "Maintains" cell on the Staff tab.') : null,
      list.length ? V.panel(mtView === 'mine' ? 'My tasks' : 'Everyone\'s tasks', 'Tap a task to tick it done; tap a done one for its history.', maintCards(list)) : null);
  };

  // ---------- Workshops (Calendly): upcoming sessions, who signed up, award the badge to attendees ----------
  St.workshops = function () {
    if (!D.calOn()) return h('div', {}, h('h1', {}, 'Workshops'), h('p', { class: 'k-banner' }, 'Calendly is disconnected. An Admin can connect it from the Asset List: Makerspace > Connect Calendly.'));
    const admin = ['admin', 'owner'].includes((MS.auth.session || {}).role) && !(MS.me && MS.me.viaPin);
    const ws = D.workshops(), noStation = ws.filter(w => !w.stationId);
    const sess = (D.cal.sessions || []).slice().sort((a, b) => a.start.localeCompare(b.start));
    const tf = iso => new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const yes = v => v === null ? '—' : v ? '✓' : '✗';
    function showPeople(x, box, btn) {
      btn.disabled = true; box.replaceChildren(h('p', { class: 'k-muted' }, 'Asking Calendly…'));
      D.workshopInvitees(x.id).then(r => {
        const w = D.workshop(r.workshopId) || {}, lead = w.leadsTo && D.badge(w.leadsTo), req = w.requires && D.badge(w.requires);
        const toAward = r.people.filter(p => p.hasLeadsTo === false).map(p => p.email);
        box.replaceChildren(r.people.length ? h('table', { class: 'k-table r-ws-people' },
          h('thead', {}, h('tr', {}, ['Name', 'Email', 'Profile', req ? 'Has ' + req.name : null, lead ? 'Already has ' + lead.name : null].filter(Boolean).map(t => h('th', {}, t)))),
          h('tbody', {}, r.people.map(p => h('tr', {}, h('td', {}, p.name || '—'), h('td', {}, p.email), h('td', {}, p.hasProfile ? '✓' : 'none yet'),
            req ? h('td', { class: p.hasRequired ? '' : 'r-ws-miss' }, yes(p.hasRequired)) : null, lead ? h('td', {}, yes(p.hasLeadsTo)) : null))))
          : h('p', { class: 'k-muted' }, 'Nobody has signed up yet.'),
          lead && toAward.length ? h('button', { class: 'k-btn k-btn--small', onclick: () => { awardPreset = { badgeIds: [lead.id], emails: toAward }; MS.app.go('/staff/award'); } },
            'Award ' + lead.name + ' to ' + V.count(toAward.length, 'attendee') + '…') : null);
      }).catch(e => box.replaceChildren(h('p', { class: 'k-err' }, e.message))).finally(() => { btn.disabled = false; });
    }
    return h('div', { class: 'k-stack' }, h('h1', {}, 'Workshops'),
      D.cal.error ? h('p', { class: 'k-banner k-banner--bad' }, 'Calendly: ' + D.cal.error) : null,
      noStation.length ? h('p', { class: 'k-banner k-banner--warn' }, 'Not shown to students until they have a Station on the Workshops tab: ', noStation.map(w => w.name).join(', ')) : null,
      h('p', { class: 'k-muted' }, 'Sessions in the next ' + 60 + ' days from Calendly (refreshed every few minutes). Sign-ups are read from Calendly only when you open them.'),
      sess.length ? sess.map(x => {
        const w = D.workshop(x.workshopId) || { name: '?' }, box = h('div', {});
        const btn = h('button', { class: 'k-btn k-btn--small k-btn--secondary', 'data-sess': x.id, onclick: () => showPeople(x, box, btn) }, 'Who signed up');
        return h('section', { class: 'k-card r-ws-sess' }, h('div', { class: 'k-row' },
          h('strong', {}, tf(x.start)), h('span', {}, w.name), h('span', { class: 'k-muted' }, w.stationId ? stationLabel(w.stationId) : 'no station'),
          h('span', { class: 'k-muted' }, x.booked + (x.limit ? ' / ' + x.limit : '') + ' signed up'), btn), box);
      }) : h('p', {}, 'No upcoming sessions.'),
      admin ? h('section', { class: 'k-card k-stack' }, h('h2', {}, 'Disconnect'),
        h('p', {}, 'Stops all contact with Calendly right away and hides every workshop button. The token is deleted; reconnecting needs a new one from the Asset List menu.'),
        h('button', { class: 'k-btn k-btn--danger', id: 'cal-off', onclick: () => MS.modal((box, close) => MS.append(box, [h('h2', {}, 'Disconnect Calendly?'),
          h('p', {}, 'Workshop buttons disappear for everyone and the stored token is deleted.'),
          h('div', { class: 'k-row' }, h('button', { class: 'k-btn k-btn--danger', id: 'cal-off-yes', onclick: async () => { try { await D.calendlyDisconnect(); close(); MS.app.render(); } catch (e) { alertBox(e.message); } } }, 'Disconnect'),
            h('button', { class: 'k-link', onclick: close }, 'Cancel'))])) }, 'Disconnect Calendly')) : null);
  };

  // Items: quick status changes (what items ARE is edited in the sheet)
  St.items = function () {
    const rerender = () => MS.app.render();
    const list = D.all.items.filter(i =>
      (itemFilters.retired || !i.retired) && (!itemFilters.kind || i.kind === itemFilters.kind) &&
      (!itemFilters.station || (D.stationsOf(i).length ? D.stationsOf(i) : ['general']).includes(itemFilters.station)) && (!itemFilters.attention || !D.isGood(i)))
      .sort((a, b) => stOrder(a) - stOrder(b) || (a.sheetOrder || 0) - (b.sheetOrder || 0));
    const groups = new Map();
    list.forEach(i => { const ks = D.stationsOf(i).length ? D.stationsOf(i) : ['general']; ks.forEach(k => { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }); });
    const keys = [...groups.keys()].sort((a, b) => (a === 'general' ? 1e9 : (D.station(a) || {}).order || 0) - (b === 'general' ? 1e9 : (D.station(b) || {}).order || 0));
    const line = i => ({ chip: [MS.chip(D.effectiveStatus(i)), i.damaged ? MS.chip('damaged') : null], text: i.name,
      cls: i.retired ? 'r-line--staff' : D.isGood(i) ? 'r-line--ok' : 'r-line--warn', onclick: i.retired ? undefined : () => statusModal(i), attrs: { 'data-item': i.id },
      sub: [i.id, D.KINDS[i.kind].label + (i.stationCentered ? ' · main machine' : '') + (i.categoryName ? ' · ' + i.categoryName : ''), D.placesOf(i).map(p => p.name).join(', '),
        D.statusNote(i), i.kind === 'consumable' && i.expires ? 'Expires: ' + i.expires : '', i.retired ? 'retired (' + (i.retiredReason || '') + ')' : ''].filter(Boolean).join(' · ') });
    const box = (title, xs) => V.boxOf(title, xs.map(line), { none: 'None', max: 999 });
    const cards = keys.map(k => {
      const xs = groups.get(k), st = k !== 'general' && D.station(k), bad = xs.filter(i => !i.retired && !D.isGood(i)).length;
      const boxes = [box('Machines', xs.filter(i => i.kind === 'equipment')), box('Tools', xs.filter(i => i.kind === 'tool')),
        box('Consumables', xs.filter(i => i.kind === 'consumable'))];
      const right = [h('span', { class: 'r-banner-eqhead' }, 'Items'), h('span', { class: 'r-banner-mach' }, V.count(xs.length, 'item')),
        bad ? h('span', { class: 'r-banner-issue' }, '⚠ ' + bad + ' need' + (bad === 1 ? 's' : '') + ' attention') : null];
      return st ? V.stationCardOf(st, { id: 'items-' + k, right, boxes })
        : V.card({ id: 'items-general', name: 'Not at a station', sym: V.hex('#6b7178'), right, bg: '#e3e5e8', boxes });
    });
    return h('div', { class: 'r-wide' },
      h('h1', {}, 'Items'),
      h('p', { class: 'k-lead' }, 'Names, stations, use-categories and locations come from the Asset List sheet. Change them there, then use Data > Update from sheet. Tap an item to set its status or add a note.'),
      h('div', { class: 'r-filters' },
        h('label', {}, 'Kind', sel('if-kind', itemFilters.kind, [['', 'All kinds']].concat(D.KIND_ORDER.map(k => [k, D.KINDS[k].plural])), e => { itemFilters.kind = e.target.value; rerender(); })),
        h('label', {}, 'Station', sel('if-station', itemFilters.station, [['', 'All stations']].concat(D.activeStations().map(s => [s.id, s.name])).concat([['general', 'Not at a station']]), e => { itemFilters.station = e.target.value; rerender(); })),
        h('label', { class: 'k-check' }, h('input', { type: 'checkbox', checked: itemFilters.attention, onchange: e => { itemFilters.attention = e.target.checked; rerender(); } }), 'Needs attention only'),
        h('label', { class: 'k-check' }, h('input', { type: 'checkbox', checked: itemFilters.retired, onchange: e => { itemFilters.retired = e.target.checked; rerender(); } }), 'Show retired')),
      cards.length ? V.panel('By station', V.count(list.length, 'item'), V.cardGrid(cards)) : h('p', { class: 'k-muted' }, 'Nothing matches these filters.'));
  };
  function statusModal(it) {
    MS.modal((box, close) => {
      const done = () => { close(); MS.app.render(); };
      const note = h('input', { class: 'k-input', id: 'sm-note', maxlength: '300', placeholder: 'Optional note, e.g. "restocked"' });
      const lv = it.levels || {};
      const err = h('div', { class: 'k-err', role: 'alert' });
      const exp = it.kind === 'consumable' ? h('input', { class: 'k-input', id: 'sm-exp', value: it.expires || '', placeholder: 'YYYY-MM-DD or N/A', maxlength: '10' }) : null;
      MS.append(box, [h('h2', {}, it.name), h('p', { class: 'k-muted' }, h('code', {}, it.id), ' · Now: ', MS.chip(it.status), it.damaged ? [' ', MS.chip('damaged')] : null),
        h('div', { class: 'k-field' }, h('label', { for: 'sm-note' }, 'Note'), note),
        h('div', { class: 'k-row' }, D.KINDS[it.kind].statuses.map(s => h('button', { class: 'k-btn' + (s === it.status ? ' k-btn--secondary' : ''), disabled: s === it.status,
          title: lv[s] || '', onclick: async () => { await D.setStatus(it, s, by(), note.value.trim()); done(); } },
          MS.STATUS_ICON[s] + ' ' + MS.STATUS_LABEL[s], lv[s] ? h('small', { class: 'r-btnrule' }, lv[s]) : null))),
        it.kind === 'tool' ? h('p', {}, h('button', { class: 'k-btn k-btn--secondary', onclick: async () => { await D.setDamaged(it, !it.damaged, by(), note.value.trim()); done(); } },
          it.damaged ? 'Clear "damaged" (fixed or replaced)' : 'Mark as damaged')) : null,
        exp ? h('div', { class: 'k-field' }, h('label', { for: 'sm-exp' }, 'Expiry date of the current batch'), h('div', { class: 'k-row' }, exp,
          h('button', { class: 'k-btn k-btn--secondary', onclick: async () => { try { await D.setExpires(it, exp.value, by()); done(); } catch (e) { err.textContent = e.message; } } }, 'Save date')),
          h('span', { class: 'k-hint' }, 'A date like 2027-03-31, or N/A. If the date is later changed in the sheet, the sheet wins.')) : null,
        err,
        h('p', {}, h('button', { class: 'k-link', onclick: () => { close(); St.noteEditor({ target: it.id }); } }, 'Add a note about this'), ' · ',
          h('button', { class: 'k-link', onclick: close }, 'Cancel')),
        it.statusHistory && it.statusHistory.length ? [h('h2', {}, 'Recent changes'), h('ul', { class: 'k-timeline' },
          it.statusHistory.slice(-6).reverse().map(e => h('li', {}, MS.fmtDate(e.ts) + ' · ' + e.by + ' · ' + histText(e) + (e.note ? ' · ' + e.note : ''))))] : null]);
    });
  }

  // ---------- People (Google version): everyone's profile. Student IDs come only to Admins and the Owner. ----------
  let peopleCache = null;
  const upToDate = p => { const sem = D.currentSemester(); return !sem || p.confirmedFor === sem.id; };
  const courseList = ids => (ids || []).map(id => { const c = D.course(id); return c ? (c.code || c.name) : null; }).filter(Boolean).join(', ');
  function loadPeople(box, draw) {
    box.replaceChildren(h('p', { class: 'k-muted' }, 'Loading…'));
    D.people().then(list => { peopleCache = list; draw(); }).catch(e => box.replaceChildren(h('p', { class: 'k-banner k-banner--bad' }, e.message)));
  }
  St.people = function () {
    if (MS.mode !== 'google') return h('p', {}, 'Profiles are part of the online version.');
    const box = h('div', {}), q = h('input', { class: 'k-input', type: 'search', id: 'pp-q', placeholder: 'Search by name, email, major, course' + '…', oninput: () => draw() });
    const showGrads = h('input', { type: 'checkbox', id: 'pp-grads', onchange: () => draw() }), gradLabel = h('label', { class: 'k-check', hidden: true }, showGrads, h('span', {}, 'Show graduated'));
    function draw() {
      const list = (peopleCache || []).slice().sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      const t = q.value.trim().toLowerCase(), grads = list.filter(p => p.graduated).length;
      const shown = showGrads.checked || t ? list : list.filter(p => !p.graduated);
      gradLabel.lastChild.textContent = 'Show graduated (' + grads + ')'; gradLabel.hidden = !grads;
      const hit = !t ? shown : shown.filter(p => [p.name, p.preferred, p.email, p.major, p.department, p.studentId, D.affLabel(p.affiliation), D.standing(p.classYear), courseList(p.coursesCurrent), courseList(p.coursesTaken)]
        .some(v => String(v || '').toLowerCase().includes(t)));
      const ids = list.some(p => 'studentId' in p);
      const same = list.filter(p => p.sameName).length;
      // Courses people wrote in (not on the Courses tab yet), with how many wrote each
      const written = new Map(); list.forEach(p => String(p.otherCourses || '').split(/[,;]/).map(x => x.trim()).filter(Boolean).forEach(c => {
        const k = c.toLowerCase(); const w = written.get(k) || { name: c, who: [] }; w.who.push(p.name || p.email); written.set(k, w); }));
      box.replaceChildren(h('p', { class: 'k-muted' }, V.count(hit.length, 'person', 'people') + (t ? ' match' : '')),
        same ? h('p', { class: 'k-banner', id: 'pp-same' }, '⚑ ' + same + ' people share a name with another profile (marked below). Each will be asked "Is this also you?" the next time they sign in. ' +
          'Merges happen when they say yes; you get an email afterwards to check.') : null,
        written.size && !t ? h('details', { class: 'k-card r-newcourses', id: 'pp-newcourses' }, h('summary', {}, 'New course names (' + written.size + ')'),
          h('p', { class: 'k-muted' }, 'Courses people wrote in because they weren\'t on the list. Add the real ones to the Courses tab of the Asset List.'),
          h('ul', {}, [...written.values()].sort((a, b) => b.who.length - a.who.length || a.name.localeCompare(b.name))
            .map(w => h('li', {}, h('strong', {}, w.name), h('span', { class: 'k-muted' }, ' · ' + w.who.join(', ')))))) : null,
        hit.length ? h('div', { class: 'k-tablewrap' }, h('table', { class: 'k-table' },
          h('thead', {}, h('tr', {}, ['Name', 'Email', 'Affiliation', 'Major(s) / Minor(s) / Dept', 'Taking now', 'Badges', 'Last seen', 'Profile'].concat(ids ? ['Student ID'] : []).map(x => h('th', {}, x)))),
          h('tbody', {}, hit.map(p => h('tr', {},
            h('td', {}, h('a', { href: '#/staff/person/' + encodeURIComponent(p.email) }, p.name || p.email), p.pronouns ? h('span', { class: 'k-muted' }, ' (' + p.pronouns + ')') : null,
              p.graduated ? h('span', { class: 'k-chip r-samechip r-gradchip' }, 'Graduated ' + p.classYear) : null,
              p.graduated && p.staffRole ? h('span', { class: 'k-chip k-chip--warn r-samechip', title: 'Remove them from the Staff tab if they no longer work in the lab.' }, '⚠ Still on the Staff tab (' + p.staffRole + ')') : null,
              p.sameName ? h('span', { class: 'k-chip k-chip--warn r-samechip', title: 'Same name as ' + p.sameName.join(', ') + '. They will be asked next time they sign in.' }, '⚑ Same name as ' + p.sameName.join(', ')) : null),
            h('td', {}, p.email, (p.otherEmails || []).length ? h('div', { class: 'k-muted' }, 'also ' + p.otherEmails.join(', ')) : null), h('td', {}, [D.affLabel(p.affiliation), D.standingLabel(D.standing(p.classYear))].filter(Boolean).join(' · ')), h('td', {}, p.major || p.department || ''),
            h('td', {}, courseList(p.affiliation === 'Faculty' ? p.teaching : p.coursesCurrent)), h('td', {}, String((p.awards || []).filter(a => a.status === 'active').length)),
            h('td', {}, p.lastSeen ? V.day(p.lastSeen.slice(0, 10)) : h('span', { class: 'k-muted' }, p.card ? 'Not yet' : 'No card')),
            h('td', {}, p.noProfile ? h('span', { class: 'k-muted' }, 'No profile yet') : upToDate(p) ? 'Up to date' : h('span', { class: 'k-muted' }, 'Needs update')),
            ids ? h('td', {}, p.studentId || '') : null))))) : null);
    }
    if (peopleCache) draw(); else loadPeople(box, draw);
    return h('div', {}, h('h1', {}, 'People'),
      h('p', { class: 'k-lead' }, 'Everyone who has made a profile or holds a badge. Open a person to award, renew or revoke badges. "Last seen" is the last time they swiped their lab card at the podium.'),
      h('div', { class: 'k-row' }, q, gradLabel, h('button', { class: 'k-btn k-btn--secondary k-btn--small', onclick: () => loadPeople(box, draw) }, 'Refresh'),
        awardable().length ? h('button', { class: 'k-btn k-btn--small', onclick: () => St.awardModal('', '', () => loadPeople(box, draw)) }, '+ Award one person') : null,
        awardable().length ? h('a', { class: 'k-btn k-btn--small', id: 'pp-batch', href: '#/staff/award' }, '+ Award to a group') : null), box);
  };
  // ---------- Badges: awarding (Admins/Owner any badge; Managers their "Trainer For" stations) ----------
  const fmtD = ymd => ymd ? V.day(String(ymd).slice(0, 10)) : '';
  const awardable = () => D.badges().filter(b => D.canAward(b.id));
  const STATUS_TXT = { active: 'Active', expired: 'Expired', revoked: 'Revoked', renewed: 'Renewed (replaced)' };
  // Award (or renew) a badge. Missing prerequisites: show them and ask before awarding anyway.
  St.awardModal = function (email, badgeId, after) {
    const list = awardable();
    MS.modal((box, close) => {
      const err = h('div', { class: 'k-err', role: 'alert' }), warn = h('div', {});
      const who = h('input', { class: 'k-input', id: 'aw-email', type: 'email', placeholder: 'name@wesleyan.edu', value: email || '' });
      const sel = h('select', { class: 'k-input', id: 'aw-badge' }, h('option', { value: '' }, 'Choose a badge…'),
        list.map(b => h('option', { value: b.id, selected: b.id === badgeId }, b.name)));
      const note = h('input', { class: 'k-input', id: 'aw-note', maxlength: '300', placeholder: 'e.g. Workshop 11/20' });
      const go = async confirm => {
        err.textContent = ''; btn.disabled = true;
        try {
          const x = await D.awardBadge({ email: who.value, badgeId: sel.value, note: note.value, confirm });
          if (x.needsConfirm) {
            warn.replaceChildren(h('div', { class: 'k-banner k-banner--warn' }, h('strong', {}, 'Missing before this badge: '), x.missing.join(', '), '. ',
              h('button', { class: 'k-btn k-btn--small', onclick: () => go(true) }, 'Award anyway')));
            btn.disabled = false; return;
          }
          close(); after && after();
        } catch (e) { err.textContent = e.message; btn.disabled = false; }
      };
      const btn = h('button', { class: 'k-btn', onclick: () => go(false) }, 'Award badge');
      MS.append(box, [h('h2', {}, 'Award a badge'),
        list.length ? null : h('p', { class: 'k-banner k-banner--warn' }, 'You are not set up to award any badges. Admins can list stations in your "Trainer For" cell on the Staff tab.'),
        h('div', { class: 'k-field' }, h('label', { for: 'aw-email' }, 'Person (Wesleyan email)'), who),
        h('div', { class: 'k-field' }, h('label', { for: 'aw-badge' }, 'Badge'), sel),
        h('div', { class: 'k-field' }, h('label', { for: 'aw-note' }, 'Note (optional)'), note),
        warn, err, h('div', { class: 'k-row' }, btn, h('button', { class: 'k-link', onclick: close }, 'Cancel'))]);
      (email ? sel : who).focus();
    });
  };
  function revokeModal(a, after) {
    MS.modal((box, close) => {
      const why = h('input', { class: 'k-input', id: 'rv-why', maxlength: '200' }), err = h('div', { class: 'k-err', role: 'alert' });
      MS.append(box, [h('h2', {}, 'Revoke ' + ((D.badge(a.badgeId) || {}).name || a.badgeId) + '?'),
        h('div', { class: 'k-field' }, h('label', { for: 'rv-why' }, 'Reason (kept with the record)'), why), err,
        h('div', { class: 'k-row' }, h('button', { class: 'k-btn k-btn--danger', onclick: async () => {
          try { await D.revokeAward(a.id, why.value); close(); after && after(); } catch (e) { err.textContent = e.message; }
        } }, 'Revoke'), h('button', { class: 'k-link', onclick: close }, 'Cancel'))]);
    });
  }
  function awardsBox(p, redraw) {
    const awards = (p.awards || []).slice().reverse();
    const current = awards.filter(a => a.status === 'active' || a.status === 'expired');
    const seen = new Set(), shown = current.filter(a => !seen.has(a.badgeId) && seen.add(a.badgeId));
    const refresh = () => { peopleCache = null; redraw(); };
    return h('div', {},
      h('div', { class: 'k-row' }, h('h2', {}, 'Badges'), awardable().length ? h('button', { class: 'k-btn k-btn--small', onclick: () => St.awardModal(p.email, '', refresh) }, '+ Award a badge') : null,
        p.noProfile ? null : h('a', { class: 'k-btn k-btn--small k-btn--secondary', href: '#/staff/card/' + encodeURIComponent(p.email) }, 'Print badge card')),
      shown.length ? h('div', { class: 'r-badges' }, shown.map(a => {
        const b = D.badge(a.badgeId);
        return h('div', { class: 'r-awardcard' }, b ? V.badgeCard(b, { earned: a.status === 'active', faded: a.status !== 'active', award: a }) : h('span', {}, a.badgeId),
          h('small', {}, 'by ' + a.byName), D.canAward(a.badgeId) ? h('div', { class: 'k-row' },
            h('button', { class: 'k-link', onclick: () => St.awardModal(p.email, a.badgeId, refresh) }, 'Renew'),
            a.status === 'active' ? h('button', { class: 'k-link', onclick: () => revokeModal(a, refresh) }, 'Revoke') : null) : null);
      })) : h('p', { class: 'k-muted' }, 'No badges yet.'),
      awards.length ? h('details', {}, h('summary', {}, 'Badge history (' + awards.length + ')'),
        h('table', { class: 'k-table' }, h('tbody', {}, awards.map(a => h('tr', {},
          h('td', {}, (D.badge(a.badgeId) || {}).name || a.badgeId), h('td', {}, STATUS_TXT[a.status] || a.status),
          h('td', {}, fmtD(a.awarded) + (a.expires ? ' → ' + fmtD(a.expires) : '')), h('td', {}, a.byName), h('td', {}, a.note)))))) : null);
  }
  // Award badges to a group at once: pick badges, pick people (by course, search, select all, or pasted emails),
  // preview what will happen, then award. Single awards stay on each person's page.
  let batchMsg = '', awardPreset = null;   // awardPreset: { badgeIds, emails } from the Workshops page   // the last result, so it survives the page redrawing after the save
  St.award = function () {
    if (MS.mode !== 'google') return h('p', {}, 'Badges are part of the online version.');
    const list = awardable(), chosenB = new Set(), chosenP = new Set(), preset = awardPreset; awardPreset = null;
    if (preset) preset.badgeIds.forEach(id => { if (list.some(b => b.id === id)) chosenB.add(id); });
    const out = h('div', { id: 'ab-out', role: 'status' }), peopleBox = h('div', {}), countLine = h('p', { class: 'k-muted', id: 'ab-count' });
    const q = h('input', { class: 'k-input', type: 'search', id: 'ab-q', placeholder: 'Search name, email, major…', oninput: () => drawPeople() });
    const courses = D.all.courses || [];
    const courseSel = h('select', { class: 'k-input', id: 'ab-course', onchange: () => drawPeople() }, h('option', { value: '' }, 'Everyone'),
      courses.map(c => h('option', { value: c.id }, 'Taking ' + (c.code ? c.code + ' · ' : '') + c.name)));
    const paste = h('textarea', { class: 'k-input', id: 'ab-paste', rows: '3', placeholder: 'Or paste emails, one per line or separated by commas', oninput: () => count() });
    const note = h('input', { class: 'k-input', id: 'ab-note', maxlength: '300', placeholder: 'e.g. Laser workshop 11/20' });
    const renew = h('input', { type: 'checkbox', id: 'ab-renew' }), noPre = h('input', { type: 'checkbox', id: 'ab-nopre' });
    const pasted = () => paste.value.split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(x => /@/.test(x));
    const emails = () => [...new Set([...chosenP, ...pasted()])];
    const shown = () => {
      const t = q.value.trim().toLowerCase(), c = courseSel.value;
      return (peopleCache || []).filter(p => !c || (p.coursesCurrent || []).includes(c))
        .filter(p => !t || [p.name, p.email, p.major, p.affiliation].some(v => String(v || '').toLowerCase().includes(t)))
        .sort((a, b) => (a.lastName || a.name || a.email).localeCompare(b.lastName || b.name || b.email));
    };
    const holds = (p, id) => (p.awards || []).some(a => a.badgeId === id && a.status === 'active');
    function count() { countLine.textContent = V.count(chosenB.size, 'badge') + ' × ' + V.count(emails().length, 'person', 'people') + ' chosen'; if (out.querySelector('#ab-preview')) out.replaceChildren(); }
    function drawPeople() {
      const rows = shown();
      peopleBox.replaceChildren(
        h('div', { class: 'k-row' }, h('button', { class: 'k-btn k-btn--small k-btn--secondary', id: 'ab-all', onclick: () => { rows.forEach(p => chosenP.add(p.email)); drawPeople(); } }, 'Select all ' + rows.length + ' shown'),
          h('button', { class: 'k-link', onclick: () => { chosenP.clear(); drawPeople(); } }, 'Clear')),
        rows.length ? h('div', { class: 'k-tablewrap r-pickpeople' }, h('table', { class: 'k-table' }, h('tbody', {}, rows.map(p => h('tr', {},
          h('td', {}, h('input', { type: 'checkbox', id: 'ab-p-' + p.email, 'data-email': p.email, checked: chosenP.has(p.email), onchange: e => { e.target.checked ? chosenP.add(p.email) : chosenP.delete(p.email); count(); } })),
          h('td', {}, h('label', { for: 'ab-p-' + p.email }, p.name || p.email)), h('td', { class: 'k-muted' }, p.email),
          h('td', {}, courseList(p.coursesCurrent)),
          h('td', {}, [...chosenB].filter(id => holds(p, id)).map(id => (D.badge(id) || {}).name).join(', ') ? h('small', { class: 'k-muted' }, 'has ' + [...chosenB].filter(id => holds(p, id)).map(id => (D.badge(id) || {}).name).join(', ')) : null)))))) :
          h('p', { class: 'k-muted' }, 'Nobody matches.'));
      count();
    }
    const groups = {};
    list.forEach(b => { const k = b.stationIds.length ? stationLabel(b.stationIds[0]) : 'General'; (groups[k] = groups[k] || []).push(b); });
    const badgePick = h('div', { class: 'r-badgepick' }, Object.keys(groups).sort().map(k => h('fieldset', { class: 'r-badgegroup' }, h('legend', {}, k),
      groups[k].map(b => h('label', { class: 'r-check' }, h('input', { type: 'checkbox', id: 'ab-b-' + b.id, value: b.id, checked: chosenB.has(b.id), onchange: e => { e.target.checked ? chosenB.add(b.id) : chosenB.delete(b.id); drawPeople(); } }), ' ', b.name)))));
    const ACT = { award: 'Will get it', renew: 'Renewed', held: 'Already has it (skipped)', missing: 'Missing a prerequisite (skipped)' };
    async function run(confirm, btn) {
      const input = { emails: emails(), badgeIds: [...chosenB], note: note.value, renew: renew.checked, withoutPrereqs: noPre.checked, confirm };
      if (!input.badgeIds.length || !input.emails.length) { out.className = 'k-banner k-banner--bad'; out.textContent = 'Choose at least one badge and one person.'; return; }
      btn.disabled = true; out.className = 'k-banner'; out.textContent = confirm ? 'Awarding…' : 'Checking…';
      try {
        const x = await D.awardBatch(input);
        if (confirm) {
          peopleCache = null; chosenP.clear(); paste.value = '';
          batchMsg = 'Awarded ' + V.count(x.result.added, 'badge') + '.' +
            (x.result.counts.held ? ' ' + x.result.counts.held + ' skipped (already held).' : '') + (x.result.counts.missing ? ' ' + x.result.counts.missing + ' skipped (missing a prerequisite).' : '');
          const o = document.getElementById('ab-out') || out; o.className = 'k-banner k-banner--ok'; o.textContent = batchMsg;
          loadPeople(peopleBox, drawPeople); return;
        }
        const c = x.counts, n = c.award + c.renew, byPerson = {};
        x.preview.forEach(r => { (byPerson[r.email] = byPerson[r.email] || []).push(r); });
        const who = e => { const p = (peopleCache || []).find(y => y.email === e); return p && p.name ? p.name : e; };
        out.className = ''; out.replaceChildren(); MS.append(out, [h('div', { class: 'k-card k-stack', id: 'ab-preview' },
          h('h3', {}, 'Preview: nothing is saved yet'),
          h('p', {}, [c.award ? c.award + ' new' : '', c.renew ? c.renew + ' renewed' : '', c.held ? c.held + ' already held (skipped)' : '', c.missing ? c.missing + ' missing a prerequisite (skipped)' : ''].filter(Boolean).join(' · ') || 'Nothing to do.'),
          h('div', { class: 'k-tablewrap r-preview' }, h('table', { class: 'k-table' }, h('thead', {}, h('tr', {}, ['Person', 'Badge', 'Result'].map(t => h('th', {}, t)))),
            h('tbody', {}, Object.keys(byPerson).map(e => byPerson[e].map((r, i) => h('tr', { class: r.action === 'award' || r.action === 'renew' ? '' : 'r-skip' },
              h('td', {}, i ? '' : who(e)), h('td', {}, (D.badge(r.badgeId) || {}).name || r.badgeId),
              h('td', {}, ACT[r.action] + (r.missing.length ? ' (needs ' + r.missing.join(', ') + ')' : ''))))).flat()))),
          n ? h('button', { class: 'k-btn', id: 'ab-confirm', onclick: ev => run(true, ev.target) }, 'Award ' + V.count(n, 'badge')) : null)]);
      } catch (e) { out.className = 'k-banner k-banner--bad'; out.textContent = e.message; }
      btn.disabled = false;
    }
    if (peopleCache) drawPeople(); else loadPeople(peopleBox, drawPeople);
    if (batchMsg) { out.className = 'k-banner k-banner--ok'; out.textContent = batchMsg; batchMsg = ''; }
    if (preset) paste.value = preset.emails.join('\n');
    return h('div', { class: 'k-stack' }, h('h1', {}, 'Award badges'),
      h('p', { class: 'k-lead' }, 'Give one or more badges to a group, such as everyone in a workshop. To award one person, open them on the People tab instead.'),
      list.length ? null : h('p', { class: 'k-banner k-banner--warn' }, 'You are not set up to award any badges. Admins can list stations in your "Trainer For" cell on the Staff tab.'),
      h('section', { class: 'k-card k-stack' }, h('h2', {}, '1. Badges'), h('p', { class: 'k-muted' }, 'Lower tiers are awarded first, so a Tier 0 and Tier 1 chosen together both go through.'), badgePick),
      h('section', { class: 'k-card k-stack' }, h('h2', {}, '2. People'), h('div', { class: 'k-row' }, courseSel, q), peopleBox, paste),
      h('section', { class: 'k-card k-stack' }, h('h2', {}, '3. Check and award'),
        h('div', { class: 'k-field' }, h('label', { for: 'ab-note' }, 'Note (optional, kept with each award)'), note),
        h('label', { class: 'r-check' }, renew, ' Renew for people who already have it (restarts its expiry)'),
        h('label', { class: 'r-check' }, noPre, ' Award even if a prerequisite is missing (the award notes what was missing)'),
        countLine, h('button', { class: 'k-btn', id: 'ab-preview-btn', onclick: ev => run(false, ev.target) }, 'Preview'), out));
  };
  // Badge page, staff view: everyone who holds it, with dates; expiring within 30 days flagged.
  St.badgeHolders = function (b, box) {
    const draw = () => {
      const soon = D.inDays(30), rows = [];
      (peopleCache || []).forEach(p => (p.awards || []).forEach(a => { if (a.badgeId === b.id && a.status === 'active') rows.push([p, a]); }));
      rows.sort((x, y) => (x[0].name || x[0].email).localeCompare(y[0].name || y[0].email));
      box.replaceChildren(
        D.canAward(b.id) ? h('p', {}, h('button', { class: 'k-btn k-btn--small', onclick: () => St.awardModal('', b.id, () => { peopleCache = null; St.badgeHolders(b, box); }) }, '+ Award this badge')) : null,
        rows.length ? h('table', { class: 'k-table' }, h('thead', {}, h('tr', {}, ['Name', 'Email', 'Since', 'Until', 'Awarded by'].map(x => h('th', {}, x)))),
          h('tbody', {}, rows.map(([p, a]) => h('tr', {},
            h('td', {}, h('a', { href: '#/staff/person/' + encodeURIComponent(p.email) }, p.name || p.email)), h('td', {}, p.email),
            h('td', {}, fmtD(a.awarded)), h('td', {}, a.expires ? [fmtD(a.expires), a.expires <= soon ? h('strong', {}, ' · ends soon') : null] : '—'),
            h('td', {}, a.byName))))) : h('p', {}, 'Nobody holds this badge yet.'));
    };
    if (peopleCache) draw(); else loadPeople(box, draw);
  };

  St.card = function (email) {
    const box = h('div', {});
    const draw = () => {
      const p = (peopleCache || []).find(x => x.email === email);
      box.replaceChildren(p ? V.cardPage(p, p.awards || [], '/staff/person/' + encodeURIComponent(email), p.name || email) : h('p', {}, 'No profile for ' + email + '.'));
    };
    if (peopleCache) draw(); else loadPeople(box, draw);
    return box;
  };
  St.person = function (email) {
    if (MS.mode !== 'google') return V.notFound();
    const box = h('div', {});
    function draw() {
      const p = (peopleCache || []).find(x => x.email === email) || { email, noProfile: true, awards: [] };
      if (p.noProfile) { box.replaceChildren(h('h1', {}, email), h('p', { class: 'k-muted' }, 'No profile yet: they haven\'t signed in to the app.'), awardsBox(p, () => loadPeople(box, draw))); return; }
      const row = (label, value) => h('div', { class: 'r-prow' }, h('dt', {}, label), h('dd', {}, value || '—'));
      const sem = D.currentSemester();
      box.replaceChildren(
        h('h1', {}, p.name || p.email, p.pronouns ? h('span', { class: 'k-sub' }, ' (' + p.pronouns + ')') : null),
        h('dl', { class: 'r-plist' },
          row('Email', p.email), p.preferred ? row('Goes by', p.preferred) : null, row('Affiliation', [D.affLabel(p.affiliation), D.standingLabel(D.standing(p.classYear))].filter(Boolean).join(' · ')),
          row(p.affiliation === 'Student' ? 'Major(s) / Minor(s)' : 'Department', p.major || p.department),
          'studentId' in p ? row('Student ID', p.studentId) : null,
          p.affiliation === 'Faculty' ? row('Teaching', courseList(p.teaching)) : row('Taking now', courseList(p.coursesCurrent)),
          p.affiliation === 'Faculty' ? null : row('Taken before', courseList(p.coursesTaken)),
          p.otherCourses ? row('Courses written in', p.otherCourses) : null, p.thesis ? row('Thesis', 'Yes') : null,
          row('Lab card', p.card ? 'Linked' + (p.cardLast4 ? ' (ends ' + p.cardLast4 + ')' : '') : 'Not set up'),
          row('Visits', p.visits ? p.visits + (p.visits === 1 ? ' swipe' : ' swipes') + ' · last seen ' + V.day(p.lastSeen.slice(0, 10)) : 'None yet'),
          row('Profile', (upToDate(p) ? 'Up to date' : 'Not updated yet') + (sem ? ' for ' + sem.name : '') + ' · last saved ' + V.day(String(p.updated || p.created).slice(0, 10)))),
        awardsBox(p, () => loadPeople(box, draw)));
    }
    if (peopleCache) draw(); else loadPeople(box, draw);
    return h('div', {}, V.back('/staff/people', 'People'), box);
  };

  // ---------- Notes: posted on a station, item or location, with an end date ----------
  // Everything a note can be about, grouped for the picker.
  function noteTargets() {
    const grp = (label, list) => ({ label, list });
    const items = kind => D.activeItems().filter(i => i.kind === kind).sort((a, b) => stOrder(a) - stOrder(b) || a.name.localeCompare(b.name))
      .map(i => ['' + i.id, i.name + (D.stationsOf(i).length ? ' · ' + D.stationsOf(i).map(stationLabel).join(', ') : '')]);
    const places = new Map();
    D.all.locations.forEach(l => places.set(l.id, l.name));
    D.places().forEach(p => { if (p.type !== 'station' && !places.has(p.id)) places.set(p.id, p.name); });
    return [grp('Lab-wide', [['lab', 'Main Lab (top of every page)'], ['room13', 'Room 13 (home page, and Room 13 machines and stations)']]), grp('Stations', D.activeStations().map(st => ['station:' + st.id, st.name])),
      grp('Machines', items('equipment')), grp('Tools', items('tool')), grp('Consumables', items('consumable')),
      grp('Locations', [...places].map(([id, name]) => ['place:' + id, name]))].filter(g => g.list.length);
  }
  St.noteEditor = function (note) {
    const editing = !!note.id;
    MS.modal((box, close) => {
      const err = h('div', { class: 'k-err', role: 'alert' });
      const target = h('select', { class: 'k-input', id: 'nt-target' }, h('option', { value: '' }, 'Choose…'),
        noteTargets().map(g => h('optgroup', { label: g.label }, g.list.map(([v, l]) => h('option', { value: v, selected: v === note.target }, l)))));
      const text = h('textarea', { class: 'k-input', id: 'nt-text', rows: '4', maxlength: '1000', placeholder: 'e.g. New policy: book the lasers in advance.' });
      text.value = note.text || '';
      const exp = h('input', { class: 'k-input', id: 'nt-exp', type: 'date', min: D.today(), value: editing ? (note.expires || '') : D.inDays(D.NOTE_DAYS) });
      const never = h('input', { type: 'checkbox', id: 'nt-never', checked: editing && !note.expires, onchange: () => { exp.disabled = never.checked; } });
      exp.disabled = never.checked;
      const aud = v => h('label', { class: 'k-check' }, h('input', { type: 'radio', name: 'nt-aud', value: v, checked: (note.audience || 'everyone') === v }),
        v === 'staff' ? 'Staff only' : 'Everyone (shown to students)');
      const save = h('button', { class: 'k-btn', onclick: async () => {
        save.disabled = true; err.textContent = '';
        try {
          if (!never.checked && !exp.value) throw new Error('Pick an end date, or tick "Doesn\'t expire".');
          await D.saveNote({ id: note.id, target: target.value, text: text.value, expires: never.checked ? '' : exp.value,
            audience: box.querySelector('input[name="nt-aud"]:checked').value }, by());
          close(); MS.app.render();
        } catch (e) { err.textContent = e.message; save.disabled = false; }
      } }, editing ? 'Save changes' : 'Post note');
      MS.append(box, [h('h2', {}, editing ? 'Edit note' : 'New note'),
        h('div', { class: 'k-field' }, h('label', { for: 'nt-target' }, 'About'), target),
        h('div', { class: 'k-field' }, h('label', { for: 'nt-text' }, 'Note'), text),
        h('div', { class: 'k-field' }, h('label', { for: 'nt-exp' }, 'Show until (end of that day)'), h('div', { class: 'k-row' }, exp, h('label', { class: 'k-check' }, never, 'Doesn\'t expire')),
          h('span', { class: 'k-hint' }, 'Starts at one week from today.')),
        h('fieldset', { class: 'k-field' }, h('legend', {}, 'Who sees this'), aud('everyone'), aud('staff')),
        err,
        h('div', { class: 'k-row' }, save,
          editing && !note.removed ? h('button', { class: 'k-btn k-btn--secondary', onclick: async () => { await D.removeNote(note.id, by()); close(); MS.app.render(); } }, 'Remove now') : null,
          h('button', { class: 'k-link', onclick: close }, 'Cancel'))]);
      (editing ? text : target).focus();
    });
  };
  const noteRow = n => {
    const t = D.noteTarget(n.target);
    return h('li', { class: 'k-card r-noterow' },
      h('div', {}, h('strong', {}, t ? h('a', { href: '#' + t.route }, t.label) : n.target + ' (no longer in the sheet)'),
        n.audience === 'staff' ? [' ', h('span', { class: 'k-chip' }, 'Staff only')] : null),
      h('p', { class: 'r-note-text' }, n.text),
      h('div', { class: 'k-muted' }, 'Posted ' + V.day(n.ts.slice(0, 10)) + ' by ' + n.by + ' · ',
        n.removed ? 'removed' + (n.updatedBy ? ' by ' + n.updatedBy : '') : n.expires ? (D.noteActive(n) ? 'shown until ' : 'ended ') + V.day(n.expires) : 'no end date',
        n.updated && !n.removed ? ' · edited' : null, ' ',
        h('button', { class: 'k-link', onclick: () => St.noteEditor(n) }, n.removed || !D.noteActive(n) ? 'Edit / repost' : 'Edit')));
  };
  St.notes = function () {
    const all = (D.all.notes || []).slice().sort((a, b) => b.ts.localeCompare(a.ts));
    const live = all.filter(D.noteActive), old = all.filter(n => !D.noteActive(n));
    const nLine = n => { const t = D.noteTarget(n.target);
      return { text: n.text, cls: 'r-line--ann' + (n.audience === 'staff' ? ' r-line--staff' : ''), onclick: () => St.noteEditor(n), attrs: { 'data-note': n.id },
        sub: [t ? t.label : n.target + ' (no longer in the sheet)', n.audience === 'staff' ? 'Staff only' : '', 'Posted ' + V.day(n.ts.slice(0, 10)) + ' by ' + n.by,
          n.expires ? 'until ' + V.day(n.expires) : 'no end date', n.updated ? 'edited' : ''].filter(Boolean).join(' · ') }; };
    const stOf = n => { const m = /^station:(.+)$/.exec(n.target); if (m) return m[1]; const it = D.item(n.target); return it && D.stationsOf(it)[0] || ''; };
    const add = target => h('button', { type: 'button', class: 'k-link r-addnote', onclick: () => St.noteEditor({ target }) }, '+ Add');
    const home = D.homeStations(), stations = home.concat(D.activeStations().filter(st => !home.includes(st) && live.some(n => stOf(n) === st.id)));
    const cards = stations.map(st => {
      const mine = live.filter(n => stOf(n) === st.id);
      return V.stationCardOf(st, { id: 'notes-' + st.id,
        right: [h('span', { class: 'r-banner-eqhead' }, 'Notes'), h('span', { class: 'r-banner-mach' }, mine.length + ' showing')],
        boxes: [V.boxOf('Station notes', mine.filter(n => n.target === 'station:' + st.id).map(nLine), { none: 'None', max: 999, extra: add('station:' + st.id) }),
          V.boxOf('Machine & item notes', mine.filter(n => n.target !== 'station:' + st.id).map(nLine), { none: 'None', max: 999 })] });
    });
    const other = live.filter(n => !stOf(n));
    cards.unshift(V.card({ id: 'notes-general', name: 'Main Lab, Room 13 & places', sym: V.hex('#6b7178'), bg: '#e3e5e8',
      right: [h('span', { class: 'r-banner-eqhead' }, 'Notes'), h('span', { class: 'r-banner-mach' }, other.length + ' showing')],
      boxes: [V.boxOf('Main Lab', other.filter(n => n.target === 'lab').map(nLine), { none: 'None', max: 999, extra: add('lab') }),
        V.boxOf('Room 13', other.filter(n => n.target === 'room13').map(nLine), { none: 'None', max: 999, extra: add('room13') }),
        V.boxOf('Places', other.filter(n => /^place:/.test(n.target)).map(nLine), { none: 'None', max: 999 }),
        V.boxOf('Items not at a station', other.filter(n => n.target !== 'lab' && n.target !== 'room13' && !/^place:/.test(n.target)).map(nLine), { none: 'None', max: 999 })] }));
    return h('div', { class: 'r-wide' },
      h('h1', {}, 'Notes'),
      h('p', { class: 'k-lead' }, 'Levels: Main Lab (top of every page), Room 13 (home page and Room 13 machines and stations), station (the station page and its box on the home page) and machine or item (that machine\'s box). Station notes also show on that station\'s machines and supplies. Tap a note to edit it.'),
      h('p', {}, h('button', { class: 'k-btn', onclick: () => St.noteEditor({}) }, '+ New note')),
      V.panel('Showing now · ' + live.length, null, V.cardGrid(cards)),
      old.length ? h('details', {}, h('summary', {}, 'Ended or removed (' + old.length + ')'), h('ul', { class: 'k-stack r-plain' }, old.map(noteRow))) : null);
  };

  // Data: backup folder, update from sheet, exports, restore
  // Google version: there is nothing to back up or import; the data lives in Google Sheets.
  // ---------- Moodle import (Admins and the Owner, Google version) ----------
  // Moodle's download is a CSV (or save the Excel one as CSV). Columns are guessed from the header row and can be
  // changed; Moodle badge names are matched to the Badges tab and can be changed; nothing is saved until "Import".
  St.parseCsv = function (text) {
    text = String(text).replace(/^\uFEFF/, '');
    const delim = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(x => x.trim()));
  };
  // Moodle dates look like "Monday, 4 March 2024, 10:15 AM", "4/03/24" or "2024-03-04".
  St.parseDate = function (v) {
    v = String(v || '').trim(); if (!v || /^(never|-|n\/a)$/i.test(v)) return '';
    if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
    if (/^\d{9,10}$/.test(v)) { const d = new Date(+v * 1000); return D.today(d); }   // Unix time
    const t = v.replace(/^[A-Za-z]+,\s*/, '').replace(/,\s*\d{1,2}:\d{2}.*$/, '');
    const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0'); }   // US month/day
    const d = new Date(t); return isNaN(d) ? null : D.today(d);
  };
  const normBadge = s => String(s || '').toLowerCase().replace(/printers/g, 'printer').replace(/woodworking/g, 'woodwork').replace(/\btier\b/g, '').replace(/[^a-z0-9]/g, '');
  St.matchBadge = name => { const k = normBadge(name); return D.badges().find(b => normBadge(b.name) === k) || null; };
  const guessCol = (head, tests) => { for (const t of tests) { const i = head.findIndex(h => t.test(h)); if (i >= 0) return i; } return -1; };
  St.moodleImport = function () {
    const box = h('div', { class: 'r-import' }), out = h('div', { role: 'status' });
    let table = null, cols = {}, map = {};
    const file = h('input', { type: 'file', id: 'mi-file', accept: '.csv,text/csv', onchange: async () => {
      out.textContent = ''; out.className = '';
      const f = file.files[0]; if (!f) return;
      table = St.parseCsv(await f.text());
      if (table.length < 2) { out.className = 'k-banner k-banner--bad'; out.textContent = 'That file has no rows. Save Moodle\'s download as CSV and try again.'; return; }
      const head = table[0].map(x => x.trim().toLowerCase());
      cols = { email: guessCol(head, [/e-?mail/]), badge: guessCol(head, [/^badge( name)?$/, /badge/]),
        awarded: guessCol(head, [/issued|awarded|date earned|date received/, /^date/]), expires: guessCol(head, [/expir/]),
        name: guessCol(head, [/full ?name|^name$|recipient/]) };
      map = {};
      draw();
    } });
    function rowsOut() {
      return table.slice(1).map((r, i) => {
        const get = k => cols[k] >= 0 ? String(r[cols[k]] || '').trim() : '';
        const mb = get('badge'), bid = map[mb] !== undefined ? map[mb] : ((St.matchBadge(mb) || {}).id || '');
        return { line: i + 2, email: get('email').toLowerCase(), moodle: mb, badgeId: bid, awarded: St.parseDate(get('awarded')), expires: St.parseDate(get('expires')) || '', name: get('name') };
      });
    }
    function draw() {
      if (!table) return;
      const head = table[0], rows = rowsOut();
      const pick = (k, label) => h('label', { class: 'r-pick' }, label, h('select', { class: 'k-input', id: 'mi-col-' + k, onchange: e => { cols[k] = +e.target.value; draw(); } },
        h('option', { value: '-1' }, '(none)'), head.map((x, i) => h('option', { value: String(i), selected: cols[k] === i }, x || 'Column ' + (i + 1)))));
      const names = [...new Set(rows.map(r => r.moodle).filter(Boolean))].sort();
      const ok = r => /@/.test(r.email) && r.badgeId && r.awarded;
      const good = rows.filter(ok);
      box.replaceChildren(); MS.append(box, [
        h('h3', {}, '1. Which column is which'),
        h('div', { class: 'r-picks' }, pick('email', 'Email'), pick('badge', 'Badge name'), pick('awarded', 'Date issued'), pick('expires', 'Expiry (optional)'), pick('name', 'Full name (optional)')),
        h('h3', {}, '2. Moodle badge names → badges here'),
        names.length ? h('table', { class: 'k-table' }, h('tbody', {}, names.map(n => h('tr', {}, h('td', {}, n), h('td', {}, V.count(rows.filter(r => r.moodle === n).length, 'row')),
          h('td', {}, h('select', { class: 'k-input', 'data-moodle': n, onchange: e => { map[n] = e.target.value; draw(); } },
            h('option', { value: '' }, 'Skip these'), D.badges().map(b => h('option', { value: b.id, selected: (map[n] !== undefined ? map[n] : (St.matchBadge(n) || {}).id) === b.id }, b.name)))))))) : h('p', { class: 'k-muted' }, 'Pick the badge-name column above.'),
        h('h3', {}, '3. Check, then import'),
        h('p', { id: 'mi-summary' }, V.count(rows.length, 'row') + ' in the file · ' + good.length + ' ready · ' + (rows.length - good.length) + ' will be skipped (no email, badge skipped, or date not understood). People who already have a badge on the same or a later date are skipped too.'),
        h('div', { class: 'k-tablewrap r-preview' }, h('table', { class: 'k-table' },
          h('thead', {}, h('tr', {}, ['Line', 'Email', 'Moodle badge', 'Badge here', 'Issued', 'Expires', ''].map(x => h('th', {}, x)))),
          h('tbody', {}, rows.slice(0, 200).map(r => h('tr', { class: ok(r) ? '' : 'r-skip' }, h('td', {}, String(r.line)), h('td', {}, r.email), h('td', {}, r.moodle),
            h('td', {}, (D.badge(r.badgeId) || {}).name || '—'), h('td', {}, r.awarded === null ? '?' : r.awarded || '—'), h('td', {}, r.expires || ''),
            h('td', {}, ok(r) ? '' : !/@/.test(r.email) ? 'no email' : !r.badgeId ? 'badge skipped' : 'date?')))))),
        rows.length > 200 ? h('p', { class: 'k-muted' }, 'Showing the first 200 rows.') : null,
        h('div', { class: 'k-row' }, h('button', { class: 'k-btn', id: 'mi-go', disabled: !good.length, onclick: async ev => {
          ev.target.disabled = true; out.className = 'k-banner'; out.textContent = 'Importing…';
          try {
            const res = await D.importAwards(good.map(r => ({ email: r.email, badgeId: r.badgeId, awarded: r.awarded, expires: r.expires, name: r.name })));
            out.className = 'k-banner k-banner--ok';
            out.textContent = 'Imported ' + V.count(res.added, 'badge award') + '. Skipped ' + (res.skipped.length + rows.length - good.length) +
              (res.skipped.length ? ' (' + res.skipped.filter(x => x.why === 'already recorded').length + ' already recorded).' : '.');
            table = null; box.replaceChildren(); file.value = '';
          } catch (e) { out.className = 'k-banner k-banner--bad'; out.textContent = e.message; ev.target.disabled = false; }
        } }, 'Import ' + V.count(good.length, 'award')))]);
    }
    return h('section', { class: 'k-card k-stack' }, h('h2', {}, 'Import badges from Moodle'),
      h('p', { class: 'k-muted' }, 'One-time move of badges already awarded in Moodle. In Moodle, download the badge recipients report as CSV (an Excel download can be saved as CSV), then choose it here. You\'ll see a preview first; nothing is saved until you press Import. People are matched by email, so their profile and badges join up when they sign in.'),
      h('div', { class: 'k-field' }, h('label', { for: 'mi-file' }, 'Moodle CSV file'), file), box, out);
  };

  St.dataGoogle = function () {
    const me = MS.me || {}, L = MS.links || {}, out = h('div', { role: 'status' });
    const roleName = { manager: 'Manager', admin: 'Admin', owner: 'Owner' }[me.role] || 'Staff';
    return h('div', {},
      h('h1', {}, 'Data'), out,
      h('section', { class: 'k-card k-stack' }, h('h2', {}, 'You'),
        h('p', {}, me.viaPin ? ['Podium staff session (initials ', h('strong', {}, me.by), '). It locks after 5 idle minutes.']
          : ['Signed in as ', h('strong', {}, me.email), ' · ', roleName, '.'])),
      h('section', { class: 'k-card k-stack' }, h('h2', {}, 'Where the data lives'),
        h('p', { class: 'k-muted' }, 'What items are comes from the Asset List sheet (changes show up here within 2 minutes). Reports, statuses and all history are kept in the private "Makerspace Reports" spreadsheet; nothing is ever deleted.'),
        h('div', { class: 'k-row' },
          L.assetUrl ? h('a', { class: 'k-btn k-btn--secondary', href: L.assetUrl, target: '_blank', rel: 'noopener' }, 'Open the Asset List') : null,
          L.reportsUrl ? h('a', { class: 'k-btn k-btn--secondary', href: L.reportsUrl, target: '_blank', rel: 'noopener' }, 'Open Makerspace Reports') : null,
          h('button', { class: 'k-btn', onclick: async ev => { ev.target.disabled = true; try { await MS.api.refresh(); out.className = 'k-banner k-banner--ok'; out.textContent = 'Read the Asset List again.'; setTimeout(() => MS.app.render(), 1200); } catch (e) { out.className = 'k-banner k-banner--bad'; out.textContent = e.message; ev.target.disabled = false; } } }, 'Refresh from the sheet now')),
        !L.reportsUrl ? h('p', { class: 'k-hint' }, 'Managers see everything through these screens; the Reports spreadsheet itself is for Admins and the Owner.') : null),
      ['admin', 'owner'].includes(me.role) && !me.viaPin ? St.moodleImport() : null,
      (MS.sheetWarnings || []).length ? h('section', { class: 'k-card k-stack' }, h('h2', {}, 'Notes from the Asset List'),
        h('ul', {}, MS.sheetWarnings.map(w => h('li', {}, w)))) : null,
      h('p', { class: 'k-muted' }, MS.config.appName + ' ' + MS.config.appVersion + ' (Google)'));
  };

  St.data = function () {
    if (MS.mode === 'google') return St.dataGoogle();
    const box = h('div', {}, h('h1', {}, 'Data'), h('p', { class: 'k-muted' }, 'Loading…'));
    (async () => {
      const name = await MS.backup.folderName(), perm = name ? await MS.backup.permission(false) : 'none';
      const asset = await MS.store.getMeta('assetList'), lastAt = await MS.store.getMeta('lastBackupAt');
      const out = h('div', { role: 'status', class: 'r-dataout' });
      const show = (text, kind) => { out.className = 'k-banner' + (kind ? ' k-banner--' + kind : ''); out.textContent = text; };
      const run = fn => async () => { try { await fn(); } catch (e) { if (e && e.name === 'AbortError') return; show(e.message || String(e), 'bad'); } };

      const applyList = async (list, source) => {
        const s = await D.applyAssetList(list, by());
        show(`Updated from ${source}: ${s.added} added, ${s.updated} changed, ${s.retired} retired, ${s.restored} restored, ${s.unchanged} unchanged.`, 'ok');
        setTimeout(() => MS.app.render(), 2500);
      };
      const pickFile = (accept, fn) => { const i = h('input', { type: 'file', accept, class: 'r-hidden' }); i.onchange = run(async () => { const f = i.files[0]; if (f) await fn(await f.text(), f.name); }); document.body.append(i); i.click(); setTimeout(() => i.remove(), 60000); };

      box.replaceChildren(
        h('h1', {}, 'Data'), out,
        h('section', { class: 'k-card k-stack' },
          h('h2', {}, 'Backup folder'),
          !MS.backup.folderSupported() ? h('p', { class: 'k-banner k-banner--bad' }, 'This browser cannot save to a folder. Use Edge or Chrome on Windows, or use the export buttons below.') : null,
          h('p', {}, name ? ['Folder: ', h('strong', {}, name), ' · ', perm === 'granted' ? '✓ connected' : '⚠ needs permission'] : 'No folder chosen yet. Choose the "podium-data" folder inside the Google Drive folder.'),
          h('p', { class: 'k-muted' }, 'Last backup: ' + (lastAt ? MS.fmtDate(lastAt) : 'never') + '. Saves automatically about ' + MS.config.autoBackupDelaySeconds + ' seconds after each change.'),
          MS.backup.lastError ? h('p', { class: 'k-banner k-banner--bad' }, MS.backup.lastError) : null,
          h('div', { class: 'k-row' },
            h('button', { class: 'k-btn', disabled: !MS.backup.folderSupported(), onclick: run(async () => { const n = await MS.backup.chooseFolder(); show('Saving to "' + n + '". A backup was written now.', 'ok'); setTimeout(() => MS.app.render(), 1500); }) }, name ? 'Change folder' : 'Choose folder'),
            name && perm !== 'granted' ? h('button', { class: 'k-btn k-btn--secondary', onclick: run(async () => { const p = await MS.backup.permission(true); if (p === 'granted') { await MS.backup.writeNow(true); MS.app.render(); } else show('Permission was not given.', 'bad'); }) }, 'Reconnect') : null,
            name ? h('button', { class: 'k-btn k-btn--secondary', onclick: run(async () => { (await MS.backup.writeNow(true)) ? show('Backup written.', 'ok') : show(MS.backup.lastError, 'bad'); }) }, 'Back up now') : null)),
        h('section', { class: 'k-card k-stack' },
          h('h2', {}, 'Update from sheet'),
          h('p', { class: 'k-muted' }, 'In the Asset List sheet use Makerspace > Publish to podium. When Google Drive has synced, tap the button. Statuses and reports are kept; rows removed from the sheet are retired, never deleted.'),
          asset ? h('p', {}, 'Current list published ' + MS.fmtDate(asset.publishedAt) + ', applied ' + MS.fmtDate(asset.appliedAt) + ' by ' + asset.by + '.') : null,
          asset && asset.warnings && asset.warnings.length ? h('details', {}, h('summary', {}, asset.warnings.length + ' note(s) from the sheet'), h('ul', {}, asset.warnings.map(w => h('li', {}, w)))) : null,
          h('div', { class: 'k-row' },
            h('button', { class: 'k-btn', disabled: !name, onclick: run(async () => applyList(await MS.backup.readAssetListFromFolder(), 'the sheet')) }, 'Update from sheet'),
            h('button', { class: 'k-btn k-btn--secondary', onclick: () => pickFile('.json,application/json', async t => applyList(MS.backup.parseAssetList(t), 'file')) }, 'Pick asset-list.json…'))),
        h('section', { class: 'k-card k-stack' },
          h('h2', {}, 'Export'),
          h('p', { class: 'k-muted' }, 'The CSV is for spreadsheets and never includes anonymous IDs. The full backup (JSON) does include all IDs: store it like any file with student information.'),
          h('div', { class: 'k-row' },
            h('button', { class: 'k-btn k-btn--secondary', onclick: () => MS.backup.downloadCsv() }, 'Download reports (CSV)'),
            h('button', { class: 'k-btn k-btn--secondary', onclick: () => MS.backup.downloadJson() }, 'Download full backup (JSON)'))),
        h('section', { class: 'k-card k-stack' },
          h('h2', {}, 'Restore from a backup'),
          h('p', { class: 'k-muted' }, 'Replaces everything on this tablet with the backup file (for example reporting-latest.json).'),
          h('button', { class: 'k-btn k-btn--danger', onclick: () => pickFile('.json,application/json', async (t, fname) => {
            const d = MS.backup.parseAndValidate(t);
            MS.modal((mb, close) => mb.append(h('h2', {}, 'Restore?'),
              h('p', {}, `"${fname}" from ${d.exportedAt ? MS.fmtDate(d.exportedAt) : 'unknown date'}: ${d.reports.length} reports, ${d.items.length} items. Everything currently on this tablet will be replaced.`),
              h('div', { class: 'k-row' },
                h('button', { class: 'k-btn k-btn--danger', onclick: run(async () => { await MS.backup.restore(d); close(); show('Restored.', 'ok'); }) }, 'Replace everything'),
                h('button', { class: 'k-btn k-btn--secondary', onclick: close }, 'Cancel'))));
          }) }, 'Restore…')),
        h('p', { class: 'k-muted' }, MS.config.appName + ' ' + MS.config.appVersion));
    })();
    return box;
  };
})();

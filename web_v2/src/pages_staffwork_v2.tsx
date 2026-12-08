// Staff screens ported from v1 views-staff.js: Dashboard, Items, Maintenance, People (and awarding badges),
// Workshops (who's coming), Notes and Data (exports, backups, imports).
import React, { useEffect, useState } from 'react';
import type { Item, Note, Person, Report } from './types_v2';
import { api } from './api_v2';
import { KIND_LABEL, MAINT_FREQ, STATUS_LABEL, ago, count, day, isAdmin, isStaff, standingLabel, tierLabel, ymd } from './domain_v2';
import { Card, CardGrid, Chip, Err, Hex, Line, Modal, NotFound, Panel, go, useApp } from './ui_v2';
import { NoteEditor, StaffItemTools, StaffNav, StatusButtons } from './pages_staff_v2';

const fmtDay = (d?: string) => d ? day(String(d).slice(0, 10)) : '';
const ISSUE_LEVELS = ['reported', 'out_of_service', 'missing', 'low', 'out'];

// ---------- Dashboard: one card per kind of thing that needs attention ----------
function SumCard({ id, title, about, lines, more, boxTitle, extra }: { id: string; title: string; about: string; lines: Line[]; more?: string; boxTitle?: string; extra?: React.ReactNode }) {
  return <Card id={id} name={title} sym={<Hex color={lines.length ? '#c8102e' : '#3d8b4f'} text={lines.length} />} bg={lines.length ? '#f7d9dd' : '#d9eedf'}
    right={<span className="r-banner-mach r-banner-about">{about}</span>}
    boxes={[{ title: boxTitle || 'Most urgent', lines, none: '✓ Nothing here right now', max: 8, moreHref: more, extra }]} />;
}
export function Dashboard() {
  const { s, lab } = useApp(), [item, setItem] = useState<Item | null>(null), [note, setNote] = useState<Note | null | 'new'>(null);
  if (!isStaff(s)) return <NotFound />;
  const where = (i: Item) => i.stationIds.map(x => lab.station(x)?.name).filter(Boolean).join(', ') || 'General';
  const latestOpen = (i: Item) => s.reports.filter(r => lab.reportTouches(r, i.id) && lab.isOpen(r)).sort((a, b) => b.ts.localeCompare(a.ts))[0];
  const itemLine = (i: Item, extra = ''): Line => { const r = latestOpen(i);
    return { text: <><Chip status={i.view.level} />{i.state.damaged && <Chip status="damaged" />} {i.name}</>, onClick: () => setItem(i),
      cls: ['out', 'out_of_service', 'missing'].includes(i.view.level) ? 'r-line--bad' : 'r-line--warn',
      sub: [where(i), i.view.line, ...i.view.flags, r ? s.reportTypes[r.type]?.short + ': ' + r.summary + ' (' + ago(r.ts) + ')' : '', extra].filter(Boolean).join(' · ') }; };
  const repLine = (r: Report): Line => ({ text: <><Chip status={r.status} /> {r.summary || s.reportTypes[r.type]?.label}</>, href: '#/reports/' + r.id,
    cls: r.type === 'incident' ? 'r-line--bad' : 'r-line--warn',
    sub: [s.reportTypes[r.type]?.short, lab.item(r.itemId)?.name || lab.station(r.stationId)?.name || 'General', ago(r.ts)].join(' · ') });
  const machines = s.items.filter(i => i.kind === 'machine' && (i.view.level !== 'operational' || i.view.flags.length));
  const tools = s.items.filter(i => i.level === 'tool' && (ISSUE_LEVELS.includes(i.view.level) || i.state.damaged || i.view.flags.some(f => /missing|broken/i.test(f))));
  const cons = s.items.filter(i => i.level === 'consumable' && ['low', 'out'].includes(i.view.level));
  const expiring = s.items.filter(i => lab.expiryState(i) && lab.expiryState(i)!.state !== 'ok').sort((a, b) => lab.expiryState(a)!.days - lab.expiryState(b)!.days);
  const openAll = s.reports.filter(lab.isOpen).sort((a, b) => b.ts.localeCompare(a.ts));
  const incidents = openAll.filter(r => r.type === 'incident');
  const notes = s.notes.slice().sort((a, b) => b.ts.localeCompare(a.ts));
  const checks = lab.maintChecks().filter(c => c.status.state === 'overdue' || c.status.state === 'soon');
  return (
    <div className="r-wide">
      <StaffNav />
      <h1>Dashboard</h1>
      <Panel title="Needs attention" sub="Tap a line to set its status or open the report.">
        <CardGrid cls="r-cards--dash">
          <Card id="dash-notes" name="Announcements" sym={<Hex color="#2f6db5" text={notes.length} />} bg="#dbe7f6" right={<span className="r-banner-mach r-banner-about">Showing now</span>}
            boxes={[{ title: 'Showing now', lines: notes.map(n => ({ text: n.text, cls: 'r-line--ann' + (n.audience === 'staff' ? ' r-line--staff' : ''), onClick: () => setNote(n),
              sub: (lab.noteTarget(n.target)?.label || n.target) + ' · ' + (n.expires ? 'until ' + fmtDay(n.expires) : 'no end date') })), none: 'No announcements are showing', max: 8,
              moreHref: '#/staff/notes', extra: <button type="button" className="k-link r-addnote" onClick={() => setNote('new')}>+ New</button> }]} />
          <SumCard id="dash-open" title="Open reports" about="All open reports, newest first" lines={openAll.map(repLine)} more="#/reports" />
          <SumCard id="dash-eq" title="Machines needing attention" about="Reported, out of service, missing, or something it needs is down" lines={machines.map(i => itemLine(i))} more="#/staff/items" />
          <SumCard id="dash-tools" title="Tools" about="Missing, broken, low or damaged" lines={tools.map(i => itemLine(i))} more="#/staff/items" />
          <SumCard id="dash-cons" title="Consumables low" about="Low or out" lines={cons.map(i => itemLine(i))} more="#/staff/items" />
          <SumCard id="dash-exp" title="Expiring soon" about={'Expired, or expiring within ' + s.settings.expiryWarnDays + ' days'}
            lines={expiring.map(i => ({ ...itemLine(i, lab.expiryState(i)!.state === 'expired' ? 'Expired ' + i.expires : 'Expires ' + i.expires), cls: lab.expiryState(i)!.state === 'expired' ? 'r-line--bad' : 'r-line--warn' }))} />
          <SumCard id="dash-inc" title="Incident reports" about="Open incidents (newest first)" lines={incidents.map(repLine)} more="#/reports" boxTitle="Open incidents" />
          {s.maintenance && s.maintenance.tasks.length > 0 && <SumCard id="dash-mt" title="Maintenance" about="Overdue or due soon" more="#/staff/maintenance"
            lines={checks.map(c => ({ text: c.task.task + (c.item ? ' · ' + c.item.name : ''), href: '#/staff/maintenance', cls: c.status.state === 'overdue' ? 'r-line--bad' : 'r-line--warn',
              sub: (c.status.state === 'overdue' ? 'Overdue since ' : 'Due ') + fmtDay(c.status.due) + (c.mine ? ' · yours' : '') }))} />}
        </CardGrid>
      </Panel>
      {item && <ItemModal it={item} onClose={() => setItem(null)} />}
      {note && <NoteEditor note={note === 'new' ? null : note} target="lab" onClose={() => setNote(null)} />}
    </div>
  );
}
function ItemModal({ it, onClose }: { it: Item; onClose: () => void }) {
  const { s, lab } = useApp(), cur = lab.item(it.id) || it;
  const open = s.reports.filter(r => lab.reportTouches(r, it.id) && lab.isOpen(r));
  return <Modal onClose={onClose} label={cur.name}>
    <h2>{cur.name}</h2>
    <p className="k-muted">{KIND_LABEL[cur.kind]} · {cur.stationIds.map(x => lab.station(x)?.name).join(', ') || 'General'} · {cur.view.line}</p>
    {cur.levels[cur.state.status as 'low'] && <p className="k-muted">{STATUS_LABEL[cur.state.status]} means: {cur.levels[cur.state.status as 'low']}</p>}
    <StatusButtons it={cur} />
    <StaffItemTools it={cur} />
    {open.length > 0 && <><h3>Open reports</h3><ul className="r-flat">{open.map(r => <li key={r.id}><a href={'#/reports/' + r.id}>{s.reportTypes[r.type]?.short}: {r.summary}</a> <small className="k-muted">{ago(r.ts)}</small></li>)}</ul></>}
    <p><a href={'#/i/' + cur.id}>Open its page ›</a></p>
  </Modal>;
}

// ---------- Items: everything, worst first, with a filter ----------
export function StaffItems() {
  const { s, lab } = useApp(), [q, setQ] = useState(''), [only, setOnly] = useState('issues'), [item, setItem] = useState<Item | null>(null);
  if (!isStaff(s)) return <NotFound />;
  const bad = (i: Item) => ISSUE_LEVELS.includes(i.view.level) || i.state.damaged || i.view.flags.length > 0 || i.view.level === 'unknown';
  const sev = (i: Item) => ['out', 'out_of_service', 'missing'].includes(i.view.level) ? 0 : ISSUE_LEVELS.includes(i.view.level) ? 1 : bad(i) ? 2 : 3;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = s.items.filter(i => (only === 'all' || bad(i)) && words.every(w => (i.name + ' ' + i.id + ' ' + KIND_LABEL[i.kind]).toLowerCase().includes(w)))
    .sort((a, b) => sev(a) - sev(b) || lab.rowOrder(a, b));
  return <div className="r-wide"><StaffNav /><h1>Items</h1>
    <div className="k-row r-adminbar">
      <div className="k-tabs" role="tablist">{[['issues', 'Needs attention'], ['all', 'All']].map(([k, l]) =>
        <button key={k} type="button" role="tab" aria-selected={only === k} className="k-tab" onClick={() => setOnly(k)}>{l}</button>)}</div>
      <input className="k-input" type="search" aria-label="Search items" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} />
    </div>
    <table className="k-table r-admintable"><thead><tr><th>Item</th><th>Kind</th><th>Where</th><th>State</th></tr></thead>
      <tbody>{list.map(i => <tr key={i.id} className="r-rowlink" onClick={() => setItem(i)}>
        <td><button type="button" className="r-plain k-link">{i.name}</button></td><td>{KIND_LABEL[i.kind]}</td>
        <td>{i.stationIds.map(x => lab.station(x)?.name).join(', ') || 'General'}</td>
        <td><Chip status={i.view.level} />{i.state.damaged && <Chip status="damaged" />} <small>{[i.view.line, ...i.view.flags].join(' · ')}</small></td></tr>)}</tbody></table>
    {item && <ItemModal it={item} onClose={() => setItem(null)} />}
  </div>;
}

// ---------- Maintenance ----------
export function Maintenance() {
  const { s, lab, reload, toast } = useApp(), [tick, setTick] = useState<ReturnType<typeof lab.maintChecks>[0] | null>(null);
  const [hist, setHist] = useState<string>(''), [mineOnly, setMineOnly] = useState(false), [iniOpen, setIniOpen] = useState(false);
  if (!isStaff(s) || !s.maintenance) return <NotFound />;
  const checks = lab.maintChecks().filter(c => !mineOnly || c.mine);
  const order: Record<string, number> = { overdue: 0, soon: 1, any: 2, upcoming: 3, done: 4 };
  const byStation = new Map<string, typeof checks>();
  checks.sort((a, b) => order[a.status.state] - order[b.status.state]).forEach(c => { const k = c.stationId || ''; if (!byStation.has(k)) byStation.set(k, []); byStation.get(k)!.push(c); });
  const label: Record<string, string> = { overdue: 'Overdue', soon: 'Due soon', upcoming: 'Upcoming', done: 'Done', any: 'Any time' };
  return <div className="r-wide"><StaffNav /><h1>Maintenance</h1>
    <div className="k-row r-adminbar">
      <span>Your initials: <strong>{lab.myInitials() || '—'}</strong></span>
      {!s.me.viaPin && <button className="k-link" onClick={() => setIniOpen(true)}>Change my initials</button>}
      <label className="k-check"><input type="checkbox" checked={mineOnly} onChange={e => setMineOnly(e.target.checked)} />Only mine</label>
    </div>
    {[...byStation].map(([st, list]) => <section key={st} className="k-card r-maintsec"><h2>{lab.station(st)?.name || 'Lab-wide'}</h2>
      <table className="k-table r-maint"><tbody>{list.map(c => <React.Fragment key={c.key}><tr className={'r-maint--' + c.status.state}>
        <td><strong>{c.task.task}</strong>{c.item && ' · ' + c.item.name}<br /><small className="k-muted">{MAINT_FREQ[c.task.frequency]}{c.assignees.length ? ' · ' + c.assignees.map(p => p.initials).join(', ') : ''}{c.task.instructions ? ' · ' + c.task.instructions : ''}</small></td>
        <td><span className={'k-chip k-chip--' + (c.status.state === 'overdue' ? 'out' : c.status.state === 'soon' ? 'low' : c.status.state === 'done' ? 'sufficient' : 'neutral')}>{label[c.status.state]}</span>
          {c.status.due && c.status.state !== 'done' && <small> {fmtDay(c.status.due)}</small>}
          {c.status.last && <><br /><small className="k-muted">Last: {fmtDay(c.status.last.ts)} by {c.status.last.initials}</small></>}</td>
        <td className="k-row"><button className="k-btn k-btn--small" onClick={() => setTick(c)}>Tick done</button>
          <button className="k-link" onClick={() => setHist(hist === c.key ? '' : c.key)}>History</button></td></tr>
        {hist === c.key && <tr><td colSpan={3}><ul className="r-flat">{lab.maintHistory(c.task.id, c.itemId).slice(0, 12).map(e => <li key={e.id}>
          {new Date(e.ts).toLocaleString()} · {e.initials}{e.notes ? ' · ' + e.notes : ''}{e.status === 'undone' ? ' (undone)' : <> · <button className="k-link" onClick={async () => {
            try { await api.taskUndo(e.id); await reload(); toast('Undone.'); } catch (x) { toast((x as Error).message); } }}>Undo</button></>}</li>)}</ul></td></tr>}
      </React.Fragment>)}</tbody></table></section>)}
    {tick && <TickModal c={tick} onClose={() => setTick(null)} />}
    {iniOpen && <InitialsModal onClose={() => setIniOpen(false)} />}
  </div>;
}
function TickModal({ c, onClose }: { c: { task: { id: string; task: string }; itemId: string; item: Item | null }; onClose: () => void }) {
  const { lab, reload, toast } = useApp(), [ini, setIni] = useState(lab.myInitials()), [notes, setNotes] = useState(''), [err, setErr] = useState('');
  return <Modal onClose={onClose} label="Tick done"><form className="k-stack" onSubmit={async e => {
    e.preventDefault(); setErr('');
    try { await api.taskDone({ taskId: c.task.id, itemId: c.itemId, initials: ini, notes }); await reload(); toast('Ticked.'); onClose(); } catch (x) { setErr((x as Error).message); } }}>
    <h2>{c.task.task}{c.item ? ' · ' + c.item.name : ''}</h2>
    <div className="k-field"><label htmlFor="mt-ini">Your initials</label><input className="k-input" id="mt-ini" maxLength={4} value={ini} onChange={e => setIni(e.target.value.toUpperCase())} /></div>
    <div className="k-field"><label htmlFor="mt-notes">Notes (optional)</label><input className="k-input" id="mt-notes" value={notes} onChange={e => setNotes(e.target.value)} /></div>
    <Err msg={err} /><div className="k-row"><button className="k-btn" type="submit">Done</button><button type="button" className="k-btn k-btn--secondary" onClick={onClose}>Cancel</button></div>
  </form></Modal>;
}
function InitialsModal({ onClose }: { onClose: () => void }) {
  const { lab, reload, toast } = useApp(), [ini, setIni] = useState(lab.myInitials()), [err, setErr] = useState('');
  return <Modal onClose={onClose} cls="k-modal--small" label="My initials"><form className="k-stack" onSubmit={async e => {
    e.preventDefault(); setErr(''); try { await api.setInitials(ini); await reload(); toast('Initials saved.'); onClose(); } catch (x) { setErr((x as Error).message); } }}>
    <h2>My initials</h2><p className="k-hint">2 to 4 letters. Add a middle initial if someone else has yours.</p>
    <input className="k-input" aria-label="Initials" maxLength={4} value={ini} onChange={e => setIni(e.target.value.toUpperCase())} />
    <Err msg={err} /><div className="k-row"><button className="k-btn" type="submit">Save</button><button type="button" className="k-btn k-btn--secondary" onClick={onClose}>Cancel</button></div>
  </form></Modal>;
}

// ---------- People ----------
export function People() {
  const { s, lab } = useApp(), [list, setList] = useState<Person[] | null>(null), [q, setQ] = useState(''), [err, setErr] = useState('');
  useEffect(() => { api.people().then(setList).catch(e => setErr(e.message)); }, [s]);
  if (!isStaff(s) || s.me.viaPin) return <NotFound />;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (list || []).filter(p => words.every(w => [p.name, p.email, p.affiliation, p.major, ...(p.awards || []).map(a => lab.badge(a.badgeId)?.name || '')].join(' ').toLowerCase().includes(w)));
  return <div className="r-wide"><StaffNav /><h1>People</h1>
    <div className="k-row r-adminbar"><input className="k-input" type="search" aria-label="Search people" placeholder="Search names, emails, badges" value={q} onChange={e => setQ(e.target.value)} />
      <a className="k-btn" href="#/staff/award">Award badges to a group</a></div>
    <Err msg={err} />
    {!list ? <p className="k-muted">Loading…</p> : <table className="k-table r-admintable"><thead><tr><th>Name</th><th>About</th><th>Badges</th><th>Last swipe</th></tr></thead>
      <tbody>{shown.map(p => <tr key={p.email} className="r-rowlink" onClick={() => go('/staff/people/' + encodeURIComponent(p.email))}>
        <td><a href={'#/staff/people/' + encodeURIComponent(p.email)}>{p.name || p.email}</a>{p.sameName && <span className="k-chip k-chip--low">same name</span>}<br /><small className="k-muted">{p.email}</small></td>
        <td>{p.noProfile ? <span className="k-muted">No profile yet</span> : [p.affiliation, standingLabel(p.standing || ''), p.staffRole].filter(Boolean).join(' · ')}</td>
        <td>{count(p.awards.filter(a => a.status === 'active').length, 'badge')}</td><td>{p.lastSeen ? ago(p.lastSeen) : ''}</td></tr>)}</tbody></table>}
  </div>;
}
export function PersonPage({ email }: { email: string }) {
  const { s, lab, toast } = useApp(), [list, setList] = useState<Person[] | null>(null), [award, setAward] = useState(false), [revoke, setRevoke] = useState<string>('');
  const load = () => api.people().then(setList);
  useEffect(() => { load(); }, [email]);
  if (!isStaff(s) || s.me.viaPin) return <NotFound />;
  if (!list) return <p className="k-muted">Loading…</p>;
  const p = list.find(x => x.email === email);
  if (!p) return <NotFound />;
  const Row = ({ l, v }: { l: string; v?: React.ReactNode }) => v ? <><dt>{l}</dt><dd>{v}</dd></> : null;
  return <div className="r-wide"><StaffNav /><a className="k-link r-back" href="#/staff/people">‹ People</a>
    <h1>{p.name || p.email}{p.pronouns && <span className="k-sub"> ({p.pronouns})</span>}</h1>
    <dl className="r-facts">
      <Row l="Email" v={p.email} /><Row l="Other emails" v={(p.otherEmails || []).join(', ')} />
      <Row l="About" v={[p.affiliation, standingLabel(p.standing || ''), p.major, p.department].filter(Boolean).join(' · ')} />
      <Row l="Student ID" v={p.studentId} /><Row l="Taking now" v={(p.coursesCurrent || []).map(lab.courseLabel).join(', ')} />
      <Row l="Taken before" v={(p.coursesTaken || []).map(lab.courseLabel).join(', ')} /><Row l="Staff role" v={p.staffRole} />
      <Row l="Lab card" v={p.card ? 'Linked' + (p.cardLast4 ? ' (ends ' + p.cardLast4 + ')' : '') : ''} />
      <Row l="Card swipes" v={p.visits ? count(p.visits, 'visit') + ', last ' + ago(p.lastSeen || '') : ''} />
      <Row l="Same name as" v={(p.sameName || []).join(', ')} />
    </dl>
    <h2>Badges</h2>
    {p.awards.length ? <table className="k-table"><tbody>{p.awards.slice().reverse().map(a => <tr key={a.id}>
      <td><a href={'#/b/' + a.badgeId}>{lab.badge(a.badgeId)?.name || a.badgeId}</a></td><td><span className={'k-chip k-chip--' + (a.status === 'active' ? 'sufficient' : a.status === 'expired' ? 'low' : 'neutral')}>{a.status[0].toUpperCase() + a.status.slice(1)}</span></td>
      <td>{fmtDay(a.awarded)}{a.expires ? ' → ' + fmtDay(a.expires) : ''}<br /><small className="k-muted">by {a.byName}{a.note ? ' · ' + a.note : ''}</small></td>
      <td>{a.status === 'active' && lab.canAward(a.badgeId) && <button className="k-link" onClick={() => setRevoke(a.id)}>Revoke</button>}</td></tr>)}</tbody></table>
      : <p className="k-muted">No badges yet.</p>}
    {s.me.canAward.length > 0 && <p><button className="k-btn" onClick={() => setAward(true)}>Award a badge</button></p>}
    {award && <AwardModal email={p.email} onClose={() => { setAward(false); load(); }} />}
    {revoke && <RevokeModal id={revoke} onClose={() => { setRevoke(''); load(); toast('Revoked.'); }} />}
  </div>;
}
function AwardModal({ email, onClose }: { email: string; onClose: () => void }) {
  const { s, lab, reload, toast } = useApp(), [badge, setBadge] = useState(s.me.canAward[0] || ''), [note, setNote] = useState(''), [missing, setMissing] = useState<string[]>([]), [err, setErr] = useState('');
  const go2 = async (confirm: boolean) => {
    setErr('');
    try { const r = await api.award({ email, badgeId: badge, note, confirm });
      if (r.needsConfirm) { setMissing(r.missing || []); return; } await reload(); toast('Badge awarded.'); onClose(); } catch (e) { setErr((e as Error).message); }
  };
  return <Modal onClose={onClose} label="Award a badge"><div className="k-stack">
    <h2>Award a badge</h2><p className="k-muted">{email}</p>
    <select className="k-input" aria-label="Badge" value={badge} onChange={e => { setBadge(e.target.value); setMissing([]); }}>
      {s.me.canAward.map(id => <option key={id} value={id}>{lab.badge(id)?.name} ({tierLabel(lab.badge(id)!)})</option>)}</select>
    <input className="k-input" aria-label="Note" placeholder="Note (optional)" value={note} onChange={e => setNote(e.target.value)} />
    {missing.length > 0 && <p className="k-banner">They don't hold {missing.join(', ')} yet. Award anyway? (The award will note it.)</p>}
    <Err msg={err} />
    <div className="k-row"><button className="k-btn" onClick={() => go2(missing.length > 0)}>{missing.length ? 'Award anyway' : 'Award'}</button>
      <button className="k-btn k-btn--secondary" onClick={onClose}>Cancel</button></div></div></Modal>;
}
function RevokeModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { reload } = useApp(), [note, setNote] = useState(''), [err, setErr] = useState('');
  return <Modal onClose={onClose} cls="k-modal--small" label="Revoke"><div className="k-stack"><h2>Revoke this badge?</h2>
    <input className="k-input" aria-label="Why" placeholder="Why (kept with the award)" value={note} onChange={e => setNote(e.target.value)} />
    <Err msg={err} /><div className="k-row"><button className="k-btn k-btn--danger" onClick={async () => { try { await api.revoke(id, note); await reload(); onClose(); } catch (e) { setErr((e as Error).message); } }}>Revoke</button>
      <button className="k-btn k-btn--secondary" onClick={onClose}>Cancel</button></div></div></Modal>;
}
// Award one or more badges to a group at once: a preview first, then confirm.
export function AwardBatch() {
  const { s, lab, reload, toast } = useApp(), [emails, setEmails] = useState(''), [badges, setBadges] = useState<string[]>([]), [note, setNote] = useState('');
  const [renew, setRenew] = useState(false), [without, setWithout] = useState(false), [pv, setPv] = useState<any>(null), [err, setErr] = useState('');
  if (!isStaff(s) || s.me.viaPin) return <NotFound />;
  const list = emails.split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
  const input = (confirm: boolean) => ({ emails: list, badgeIds: badges, note, renew, withoutPrereqs: without, confirm });
  return <div className="r-wide"><StaffNav /><a className="k-link r-back" href="#/staff/people">‹ People</a><h1>Award badges to a group</h1>
    <div className="k-field"><label htmlFor="ab-emails">Emails (one per line, or separated by commas)</label>
      <textarea className="k-input" id="ab-emails" rows={5} value={emails} onChange={e => { setEmails(e.target.value); setPv(null); }} /></div>
    <fieldset className="k-field r-multi"><legend>Badges</legend><div className="r-multi-list">{s.me.canAward.map(id => <label key={id} className="k-check">
      <input type="checkbox" checked={badges.includes(id)} onChange={e => { setBadges(e.target.checked ? [...badges, id] : badges.filter(x => x !== id)); setPv(null); }} />{lab.badge(id)?.name}</label>)}</div></fieldset>
    <input className="k-input" aria-label="Note" placeholder="Note (optional), e.g. Laser workshop, Dec 8" value={note} onChange={e => setNote(e.target.value)} />
    <label className="k-check"><input type="checkbox" checked={renew} onChange={e => { setRenew(e.target.checked); setPv(null); }} />Renew badges people already hold</label>
    <label className="k-check"><input type="checkbox" checked={without} onChange={e => { setWithout(e.target.checked); setPv(null); }} />Award even if a prerequisite is missing</label>
    <p className="k-muted">{count(badges.length, 'badge')} × {count(list.length, 'person', 'people')}</p>
    <Err msg={err} />
    <div className="k-row"><button className="k-btn k-btn--secondary" onClick={async () => { setErr(''); try { setPv(await api.awardBatch(input(false))); } catch (e) { setErr((e as Error).message); } }}>Preview</button>
      {pv && <button className="k-btn" onClick={async () => { setErr(''); try { const r = await api.awardBatch(input(true)); await reload(); toast(count(r.result.added, 'award') + ' saved.'); setPv(null); setEmails(''); } catch (e) { setErr((e as Error).message); } }}>
        Award {pv.counts.award + pv.counts.renew}</button>}</div>
    {pv && <><p>{pv.counts.award} new · {pv.counts.renew} renewed · {pv.counts.held} already held · {pv.counts.missing} missing a prerequisite</p>
      <table className="k-table"><tbody>{pv.preview.map((x: any, i: number) => <tr key={i}><td>{x.email}</td><td>{lab.badge(x.badgeId)?.name}</td>
        <td>{{ award: 'Award', renew: 'Renew', held: 'Already holds it', missing: 'Missing: ' + x.missing.join(', ') }[x.action as 'award']}</td></tr>)}</tbody></table></>}
  </div>;
}

// ---------- Workshops: who signed up ----------
export function StaffWorkshops() {
  const { s, lab } = useApp(), [open, setOpen] = useState(''), [people, setPeople] = useState<any[] | null>(null), [err, setErr] = useState('');
  if (!isStaff(s) || !lab.calOn()) return <NotFound />;
  const sessions = (s.calendly?.sessions || []).slice().sort((a, b) => a.start.localeCompare(b.start));
  return <div className="r-wide"><StaffNav /><h1>Workshops</h1>
    {s.calendly?.error && <p className="k-banner k-banner--bad">{s.calendly.error}</p>}
    {!sessions.length && <p className="k-muted">No sessions in the next {60} days.</p>}
    <table className="k-table"><tbody>{sessions.map(x => { const w = lab.workshop(x.workshopId)!;
      return <React.Fragment key={x.id}><tr><td><strong>{w.name}</strong><br /><small className="k-muted">{new Date(x.start).toLocaleString()}</small></td>
        <td>{x.booked}{x.limit ? ' of ' + x.limit : ''} signed up</td>
        <td><button className="k-link" onClick={async () => { if (open === x.id) { setOpen(''); return; } setOpen(x.id); setPeople(null); setErr('');
          try { setPeople((await api.workshopPeople(x.id)).people); } catch (e) { setErr((e as Error).message); } }}>{open === x.id ? 'Hide' : "Who's coming"}</button></td></tr>
        {open === x.id && <tr><td colSpan={3}>{err ? <Err msg={err} /> : !people ? 'Loading…' : !people.length ? 'Nobody yet.' :
          <ul className="r-flat">{people.map(p => <li key={p.email}>{p.name} <small className="k-muted">{p.email}</small>
            {p.hasRequired === false && <span className="k-chip k-chip--out">missing {lab.badge(w.requires)?.name}</span>}
            {p.hasLeadsTo && <span className="k-chip k-chip--sufficient">already holds {lab.badge(w.leadsTo)?.name}</span>}
            {!p.hasProfile && <span className="k-chip k-chip--neutral">no profile</span>}</li>)}</ul>}</td></tr>}</React.Fragment>; })}</tbody></table>
  </div>;
}

// ---------- Notes: every announcement ----------
export function StaffNotes() {
  const { s, lab } = useApp(), [edit, setEdit] = useState<Note | null | 'new'>(null);
  if (!isStaff(s)) return <NotFound />;
  const notes = s.notes.slice().sort((a, b) => b.ts.localeCompare(a.ts));
  return <div className="r-wide"><StaffNav /><h1>Announcements</h1>
    <p><button className="k-btn" onClick={() => setEdit('new')}>+ New announcement</button></p>
    <table className="k-table"><tbody>{notes.map(n => <tr key={n.id} className="r-rowlink" onClick={() => setEdit(n)}>
      <td>{n.text}{n.audience === 'staff' && <span className="k-chip k-chip--neutral">staff only</span>}</td><td>{lab.noteTarget(n.target)?.label || n.target}</td>
      <td>{n.expires ? 'until ' + fmtDay(n.expires) : 'no end date'}<br /><small className="k-muted">{ago(n.ts)}{n.by ? ' · ' + n.by : ''}</small></td></tr>)}</tbody></table>
    {edit && <NoteEditor note={edit === 'new' ? null : edit} target="lab" onClose={() => setEdit(null)} />}
  </div>;
}

// ---------- Data: exports, backups, imports ----------
export function DataPage() {
  const { s, reload, toast } = useApp(), admin = isAdmin(s);
  const [backs, setBacks] = useState<Awaited<ReturnType<typeof api.backups>>>([]), [err, setErr] = useState('');
  const [csv, setCsv] = useState(''), [skip, setSkip] = useState(''), [pv, setPv] = useState<any>(null), [awCsv, setAwCsv] = useState(''), [awRes, setAwRes] = useState<any>(null);
  useEffect(() => { if (admin) api.backups().then(setBacks).catch(() => {}); }, [admin]);
  if (!isStaff(s)) return <NotFound />;
  const pick = (set: (t: string) => void) => (e: { target: HTMLInputElement }) => { const f = e.target.files?.[0]; if (f) f.text().then(set); };
  return <div className="r-wide"><StaffNav /><h1>Data</h1>
    <section className="k-card k-stack"><h2>You</h2><p>{s.me.viaPin ? <>Podium staff session (initials <strong>{s.me.initials}</strong>). It locks after 5 idle minutes.</>
      : <>Signed in as <strong>{s.me.email}</strong> · {s.me.role}.</>}</p></section>
    <section className="k-card k-stack"><h2>Export (CSV)</h2>
      <p className="k-muted">For spreadsheets. Never includes who sent an anonymous report.</p>
      <div className="k-row">
        <a className="k-btn k-btn--secondary" href="/api/export/reports.csv">Reports</a>
        <a className="k-btn k-btn--secondary" href="/api/export/items.csv">Items and their state</a>
        <a className="k-btn k-btn--secondary" href="/api/export/maintenance.csv">Maintenance log</a>
        {admin && <a className="k-btn k-btn--secondary" href="/api/export/awards.csv">Badge awards</a>}
      </div></section>
    {admin && <section className="k-card k-stack"><h2>Backups</h2>
      <p className="k-muted">A copy of the whole database and the photos on the Pi (the nightly job makes one too; the newest 30 are kept). A backup holds student information: store any download like that.</p>
      <div className="k-row"><button className="k-btn" onClick={async () => { setErr(''); try { const b = await api.backupNow(); toast('Backup made: ' + b.file); setBacks(await api.backups()); } catch (e) { setErr((e as Error).message); } }}>Back up now</button></div>
      {backs.length > 0 && <ul className="r-flat">{backs.slice(0, 8).map(b => <li key={b.file}>{new Date(b.ts).toLocaleString()} · {Math.round(b.bytes / 1024)} KB · {b.by}
        {b.kept && <> · <a href={'/api/admin/backups/' + encodeURIComponent(b.file)}>Download</a></>}</li>)}</ul>}</section>}
    {admin && <section className="k-card k-stack"><h2>Import participants (Moodle CSV)</h2>
      <p className="k-muted">Matched by email, so running it again with a newer file only adds what's new. You see what would change before anything is saved.</p>
      <input type="file" accept=".csv,text/csv" aria-label="Moodle CSV" onChange={pick(t => { setCsv(t); setPv(null); })} />
      {csv && <button className="k-btn k-btn--secondary" onClick={async () => { setErr(''); try { setPv((await api.importParticipants(csv, false, skip)).result); } catch (e) { setErr((e as Error).message); } }}>Check the file</button>}
      {pv && <div className="k-stack"><ImportSummary r={pv} />
        <input className="k-input" aria-label="Emails to leave out" placeholder="Emails to leave out (comma-separated)" value={skip} onChange={e => setSkip(e.target.value)} />
        <button className="k-btn" onClick={async () => { setErr(''); try { const r = (await api.importParticipants(csv, true, skip)).result; await reload(); toast('Imported ' + r.people + ' people.'); setPv(null); setCsv(''); } catch (e) { setErr((e as Error).message); } }}>Import</button></div>}
    </section>}
    {admin && <section className="k-card k-stack"><h2>Import past badge awards (CSV)</h2>
      <p className="k-muted">Columns: Email, Badge (its ID or name), Awarded (YYYY-MM-DD), and optionally Expires and Name. Rows already recorded are skipped.</p>
      <input type="file" accept=".csv,text/csv" aria-label="Awards CSV" onChange={pick(t => { setAwCsv(t); setAwRes(null); })} />
      {awCsv && <button className="k-btn" onClick={async () => { setErr(''); try { setAwRes((await api.importAwards(awCsv)).result); await reload(); } catch (e) { setErr((e as Error).message); } }}>Import awards</button>}
      {awRes && <p>{awRes.added} added{awRes.skipped.length ? ', ' + awRes.skipped.length + ' skipped (' + awRes.skipped.slice(0, 5).map((x: any) => 'row ' + x.row + ': ' + x.why).join('; ') + ')' : ''}.</p>}
    </section>}
    <Err msg={err} />
  </div>;
}
function ImportSummary({ r }: { r: any }) {
  return <ul>
    <li>{r.people} people: {r.newProfiles} new profiles, {r.updatedProfiles} to update.</li>
    <li>{r.courses.length} courses ({r.newCourses.length} new{r.newCourses.length ? ': ' + r.newCourses.join(', ') : ''}). Courses before {r.nowTerm} go under Courses Taken; {r.current} people have a course this term.</li>
    <li>{r.patronBadge ? `${r.badges} "${r.patronBadge}" badges for Patrons (${r.patrons} Patrons; the rest already hold it).` : 'The Patron badge (BG-01) is not active, so no badges.'}</li>
    <li>{r.staff.length ? 'New staff: ' + r.staff.join(', ') : 'No one new on staff.'}</li>
    {r.sameName.length > 0 && <li>Same name, different emails (check by hand): {r.sameName.join('; ')}</li>}
    {r.notWesleyan.length > 0 && <li>Not a Wesleyan email: {r.notWesleyan.join(', ')}</li>}
  </ul>;
}
export { ymd };

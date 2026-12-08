// Staff pages and pop-ups (replaces apps/reporting/views-staff.js and auth.js): signing in, the reports queue,
// announcements, setting levels and "Count it", linking MSDS.
import React, { useEffect, useRef, useState } from 'react';
import type { AttachStatus, Item, Note, Report } from './types_v2';
import { api } from './api_v2';
import { KIND_LABEL, STATUS_LABEL, ago, isAdmin, isStaff } from './domain_v2';
import { Back, Chip, Err, Modal, NotFound, go, useApp } from './ui_v2';

// ---------- signing in ----------
declare global { interface Window { google?: any } }
function GoogleButton() {
  const { s, reload } = useApp(), box = useRef<HTMLDivElement>(null), [err, setErr] = useState('');
  useEffect(() => {
    if (!s.googleClientId) return;
    const start = () => {
      window.google.accounts.id.initialize({ client_id: s.googleClientId, hd: 'wesleyan.edu', ux_mode: 'popup',
        callback: async (r: { credential: string }) => {
          try { await api.google(r.credential); await reload(); go('/'); } catch (e) { setErr((e as Error).message); }
        } });
      window.google.accounts.id.renderButton(box.current, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill' });
    };
    if (window.google?.accounts) { start(); return; }
    const tag = document.createElement('script');
    tag.src = 'https://accounts.google.com/gsi/client'; tag.async = true; tag.onload = start;
    tag.onerror = () => setErr('Could not reach Google. Check the internet connection and try again.');
    document.head.appendChild(tag);
  }, [s.googleClientId]);
  if (!s.googleClientId) return <p className="k-muted">Google sign-in is not set up on this server yet (MS_GOOGLE_CLIENT_ID).</p>;
  return <><div ref={box} className="r-gbtn" /><Err msg={err} /></>;
}
function DevLogin() {
  const { reload } = useApp(), [email, setEmail] = useState(''), [err, setErr] = useState('');
  return (
    <form className="k-card k-stack r-devlogin" onSubmit={async e => { e.preventDefault(); setErr('');
      try { await api.devLogin(email.trim()); await reload(); go('/'); } catch (ex) { setErr((ex as Error).message); } }}>
      <h2>Test sign-in</h2>
      <p className="k-hint">Only on a test server (MS_DEV_LOGIN=1). Type any @wesleyan.edu address.</p>
      <input className="k-input" type="email" aria-label="Email" placeholder="someone@wesleyan.edu" value={email} onChange={e => setEmail(e.target.value)} />
      <Err msg={err} />
      <button className="k-btn" type="submit">Sign in</button>
    </form>
  );
}
function PodiumLogin() {
  const { reload } = useApp(), [pin, setPin] = useState(''), [initials, setInitials] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  return (
    <form className="k-card k-stack r-pinlogin" onSubmit={async e => { e.preventDefault(); setErr(''); setBusy(true);
      try { await api.pin(pin, initials); setPin(''); await reload(); go('/reports'); } catch (ex) { setErr((ex as Error).message); setBusy(false); } }}>
      <h2>Podium (staff)</h2>
      <p className="k-hint">On the lab's podium computer: the staff PIN and your initials. Signs out after 5 minutes without use.</p>
      <div className="k-field"><label htmlFor="pin-in">Staff PIN</label>
        <input className="k-input" id="pin-in" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={e => setPin(e.target.value)} /></div>
      <div className="k-field"><label htmlFor="pin-initials">Your initials</label>
        <input className="k-input" id="pin-initials" maxLength={4} autoComplete="off" value={initials} onChange={e => setInitials(e.target.value.toUpperCase())} /></div>
      <Err msg={err} />
      <button className="k-btn" type="submit" disabled={busy}>Sign in</button>
    </form>
  );
}
export function SignIn() {
  const { s, reload } = useApp();
  if (s.me.email || s.me.viaPin) {
    return (
      <div className="k-card k-stack">
        <h1>Signed in</h1>
        <p>{s.me.viaPin ? 'Podium (' + s.me.initials + ')' : s.me.email} · {STATUS_ROLE[s.me.role || 'student']}</p>
        <div className="k-row"><button type="button" className="k-btn" onClick={async () => { await api.logout(); await reload(); go('/'); }}>Sign out</button>
          <a className="k-btn k-btn--secondary" href="#/">All stations</a></div>
      </div>
    );
  }
  return (
    <div className="r-signin k-stack">
      <h1>Sign in</h1>
      <p className="k-lead">Use your Wesleyan Google account. Students don't need to sign in to report, but signing in lets staff follow up with you.</p>
      <GoogleButton />
      {s.devLogin && <DevLogin />}
      <PodiumLogin />
    </div>
  );
}
const STATUS_ROLE: Record<string, string> = { student: 'Student', manager: 'Lab manager', admin: 'Admin', owner: 'Owner' };

// ---------- announcements ----------
export const NoteButton = ({ onClick }: { onClick: () => void }) =>
  <button type="button" className="r-plain r-addnote" onClick={onClick}>+ Add</button>;
export function NoteEditor({ note, target, onClose }: { note: Note | null; target: string; onClose: () => void }) {
  const { reload, toast } = useApp();
  const [text, setText] = useState(note?.text || ''), [expires, setExpires] = useState(note?.expires || ''), [audience, setAudience] = useState(note?.audience || 'everyone');
  const [err, setErr] = useState('');
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    try { await api.saveNote({ id: note?.id, target: note?.target || target, text, expires, audience }); await reload(); toast('Announcement saved.'); onClose(); }
    catch (ex) { setErr((ex as Error).message); }
  };
  return (
    <Modal onClose={onClose} label="Announcement">
      <form className="k-stack" onSubmit={save}>
        <h2>{note ? 'Edit announcement' : 'New announcement'}</h2>
        <div className="k-field"><label htmlFor="n-text">Announcement</label>
          <textarea className="k-input" id="n-text" maxLength={1000} value={text} onChange={e => setText(e.target.value)} /></div>
        <div className="k-field"><label htmlFor="n-exp">Ends on (optional)</label>
          <input className="k-input" id="n-exp" type="date" value={expires} onChange={e => setExpires(e.target.value)} /></div>
        <label className="k-check"><input type="checkbox" checked={audience === 'staff'} onChange={e => setAudience(e.target.checked ? 'staff' : 'everyone')} />Staff only</label>
        <Err msg={err} />
        <div className="k-row">
          <button className="k-btn" type="submit">Save</button>
          {note && <button type="button" className="k-btn k-btn--danger" onClick={async () => { await api.removeNote(note.id); await reload(); toast('Announcement removed.'); onClose(); }}>Remove</button>}
          <button type="button" className="k-btn k-btn--secondary" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------- levels ----------
export function StatusButtons({ it }: { it: Item }) {
  const { reload, toast } = useApp(), [err, setErr] = useState('');
  const list = it.kind === 'machine' ? ['operational', 'reported', 'out_of_service', 'missing']
    : ['supply', 'material', 'collection'].includes(it.kind) ? ['excess', 'sufficient', 'low', 'out'] : [];
  if (!list.length) return null;
  return (
    <div className="r-statusbtns">
      <div className="k-row" role="group" aria-label="Set the status">
        {list.map(st => <button key={st} type="button" aria-pressed={it.state.status === st}
          className={'k-btn k-btn--small' + (it.state.status === st ? '' : ' k-btn--secondary')}
          onClick={async () => { setErr(''); try { await api.setStatus(it.id, st); await reload(); toast(it.name + ': ' + STATUS_LABEL[st]); } catch (e) { setErr((e as Error).message); } }}>
          {STATUS_LABEL[st]}</button>)}
      </div>
      <Err msg={err} />
    </div>
  );
}

// ---------- "Count it" (counted tools, sets, attachments) ----------
export function CountIt({ it, onClose }: { it: Item; onClose: () => void }) {
  const { lab, reload, toast } = useApp(), st = it.state;
  const [n, setN] = useState({ inService: st.inService ?? '', inStorage: st.inStorage ?? '', missing: st.missing ?? '', broken: st.broken ?? '' } as Record<string, string | number>);
  const [miss, setMiss] = useState<string[]>(st.missingPieces);
  const [att, setAtt] = useState<Record<string, AttachStatus>>(() => Object.fromEntries(it.linkedTo.map(m => [m, st.attachments[m] || 'present'])));
  const [damaged, setDamaged] = useState(st.damaged), [note, setNote] = useState(''), [err, setErr] = useState('');
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    try {
      await api.count(it.id, it.kind === 'counted' ? { ...n, damaged, note } : it.kind === 'set' ? { missingPieces: miss, damaged, note } : { attachments: att, damaged, note });
      await reload(); toast(it.name + ' counted.'); onClose();
    } catch (ex) { setErr((ex as Error).message); }
  };
  const field = (k: string, label: string) => (
    <div className="k-field r-countfield" key={k}><label htmlFor={'c-' + k}>{label}</label>
      <input className="k-input" id={'c-' + k} type="number" min={0} inputMode="numeric" value={n[k]} onChange={e => setN({ ...n, [k]: e.target.value })} /></div>);
  return (
    <Modal onClose={onClose} label={'Count ' + it.name}>
      <form className="k-stack" onSubmit={save}>
        <h2>Count: {it.name}</h2>
        <p className="k-muted r-flat">{KIND_LABEL[it.kind]}{st.countedAt ? ' · last counted ' + ago(st.countedAt) + (st.countedBy ? ' by ' + st.countedBy : '') : ' · not counted yet'}</p>
        {it.kind === 'counted' && <>
          {it.owned != null && <p className="r-flat">We should have <strong>{it.owned}</strong>.</p>}
          <div className="r-countgrid">{field('inService', 'In service')}{field('inStorage', 'In storage')}{field('missing', 'Missing')}{field('broken', 'Broken')}</div>
        </>}
        {it.kind === 'set' && <fieldset className="k-field r-pieces"><legend>Tick what is missing</legend>
          {it.pieces.length ? it.pieces.map(p => <label key={p} className="k-check"><input type="checkbox" checked={miss.includes(p)}
            onChange={e => setMiss(e.target.checked ? [...miss, p] : miss.filter(x => x !== p))} />{p}</label>)
            : <p className="k-muted">No pieces are listed for this set yet (an admin adds them in the item editor).</p>}</fieldset>}
        {it.kind === 'attachment' && <fieldset className="k-field"><legend>On each machine</legend>
          {it.linkedTo.map(m => <div key={m} className="r-attrow"><span>{lab.item(m)?.name || m}</span>
            <select className="k-input" aria-label={'Status on ' + (lab.item(m)?.name || m)} value={att[m]} onChange={e => setAtt({ ...att, [m]: e.target.value as AttachStatus })}>
              {(['present', 'missing', 'broken'] as const).map(x => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}</select></div>)}
          {!it.linkedTo.length && <p className="k-muted">Not linked to a machine yet.</p>}</fieldset>}
        <label className="k-check"><input type="checkbox" checked={damaged} onChange={e => setDamaged(e.target.checked)} />One is damaged</label>
        <div className="k-field"><label htmlFor="c-note">Note (optional)</label><input className="k-input" id="c-note" value={note} onChange={e => setNote(e.target.value)} /></div>
        <Err msg={err} />
        <div className="k-row"><button className="k-btn" type="submit">Save count</button><button type="button" className="k-btn k-btn--secondary" onClick={onClose}>Cancel</button></div>
      </form>
    </Modal>
  );
}

// ---------- MSDS picker (admins) ----------
export function MsdsPicker({ it, onClose }: { it: Item; onClose: () => void }) {
  const { s, reload, toast } = useApp(), [pick, setPick] = useState<string[]>(it.msds), [err, setErr] = useState('');
  return (
    <Modal onClose={onClose} label="Link safety data sheets">
      <div className="k-stack r-msds-pick">
        <h2>Safety data sheets</h2><p className="k-muted r-flat">{it.name}</p>
        {!s.msds.length && <p>No sheets yet. Add them under Admin › MSDS.</p>}
        <div className="r-msds-picklist">{s.msds.map(sd => <label key={sd.id} className="k-check">
          <input type="checkbox" checked={pick.includes(sd.id)} onChange={e => setPick(e.target.checked ? [...pick, sd.id] : pick.filter(x => x !== sd.id))} />
          {sd.id} · {sd.name}{sd.manufacturer && <small className="k-muted"> · {sd.manufacturer}</small>}</label>)}</div>
        <Err msg={err} />
        <div className="k-row">
          <button type="button" className="k-btn" onClick={async () => { setErr('');
            try { await api.saveItem({ ...itemInput(it), msds: pick }); await reload(); toast('Safety data sheets saved.'); onClose(); } catch (e) { setErr((e as Error).message); } }}>Save</button>
          <button type="button" className="k-btn k-btn--secondary" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </Modal>
  );
}
// The fields save_item expects, from an item as /api/state sends it (admins get every field).
export const itemInput = (it: Item) => ({
  id: it.id, kind: it.kind, name: it.name, brand: it.brand, model: it.model, commonName: it.commonName, currentLocation: it.currentLocation,
  notes: it.notes || '', purchaseLink: it.purchaseLink || '', materialFamily: it.materialFamily, size: it.size, expires: it.expires,
  stationCentered: it.stationCentered, altNames: it.altNames, useLinks: it.useLinks, levels: it.levels, needed: it.needed, owned: it.owned, pieces: it.pieces,
  stationIds: it.stationIds, categoryIds: it.categoryIds, locationIds: it.locationIds, linkedTo: it.linkedTo, safeFor: it.safeFor, msds: it.msds,
});

// ---------- reports queue ----------
const STATUSES = ['open', 'in_progress', 'resolved', 'wont_fix'] as const;
let reportsFilter = 'active';
export function Reports() {
  const { s, lab } = useApp(), [f, setF] = useState(reportsFilter), [q, setQ] = useState('');
  if (!isStaff(s)) return <NotFound />;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = s.reports.filter(r => f === 'all' || (f === 'active' ? lab.isOpen(r) : !lab.isOpen(r)))
    .filter(r => { const hay = [r.ref, r.summary, r.details || '', lab.item(r.itemId)?.name || '', lab.station(r.stationId)?.name || '', s.reportTypes[r.type]?.short || ''].join(' ').toLowerCase();
      return words.every(w => hay.includes(w)); })
    .sort((a, b) => b.ts.localeCompare(a.ts));
  return (
    <div className="r-wide">
      <StaffNav />
      <h1>Reports <span className="k-sub">({s.reports.filter(lab.isOpen).length} open)</span></h1>
      <div className="k-row r-reportfilters">
        <div className="k-tabs" role="tablist">{[['active', 'Open'], ['closed', 'Closed'], ['all', 'All']].map(([k, l]) =>
          <button key={k} type="button" role="tab" aria-selected={f === k} className="k-tab" onClick={() => { setF(k); reportsFilter = k; }}>{l}</button>)}</div>
        <input className="k-input" type="search" aria-label="Search reports" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      {!list.length ? <p className="k-muted">No reports here.</p> :
        <table className="k-table r-reports">
          <thead><tr><th>When</th><th>What</th><th>About</th><th>Status</th></tr></thead>
          <tbody>{list.map(r => <tr key={r.id} onClick={() => go('/reports/' + r.id)} className="r-rowlink">
            <td>{ago(r.ts)}</td>
            <td><a href={'#/reports/' + r.id}><strong>{s.reportTypes[r.type]?.short}</strong>{r.summary ? ': ' + r.summary : ''}</a></td>
            <td>{lab.item(r.itemId)?.name || (r.stationIds.length ? r.stationIds.map(x => lab.station(x)?.name).join(', ') : lab.station(r.stationId)?.name) || 'General'}</td>
            <td><Chip status={r.status} /></td></tr>)}</tbody>
        </table>}
    </div>
  );
}
export function ReportDetail({ id }: { id: string }) {
  const { s, lab, reload, toast } = useApp(), r = s.reports.find(x => x.id === id), [text, setText] = useState(''), [err, setErr] = useState('');
  const [who, setWho] = useState(''), [flagMsg, setFlagMsg] = useState<React.ReactNode>(null);
  if (!isStaff(s) || !r) return <NotFound />;
  const it = lab.item(r.itemId), st = lab.station(r.stationId);
  const change = async (c: { status?: string; text?: string }) => {
    setErr(''); try { await api.updateReport(r.id, c); setText(''); await reload(); toast('Saved.'); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="r-wide r-reportpage">
      <StaffNav />
      <Back href="/reports" label="Reports" />
      <h1>{s.reportTypes[r.type]?.label}</h1>
      <p className="k-lead">{r.summary}</p>
      <dl className="r-facts">
        <dt>About</dt><dd>{it ? <a href={'#/i/' + it.id}>{it.name}</a> : r.stationIds.length ? r.stationIds.map(x => lab.station(x)?.name).join(', ')
          : st ? <a href={'#/s/' + st.id}>{st.name}</a> : 'General'}</dd>
        <dt>Reported</dt><dd>{new Date(r.ts).toLocaleString()} · ref {r.ref}</dd>
        <dt>By</dt><dd>{r.anonymous ? <>Anonymous{isAdmin(s) && (who ? <> · <strong>{who}</strong> (this look is recorded)</> : <> · <button className="k-link" id="rep-reveal" onClick={async () => {
          try { const x = await api.reveal(r.id); setWho(x.email || 'ID ' + x.reporterId); reload(); } catch (e) { setErr((e as Error).message); } }}>Show who sent it</button></>)}</>
          : r.reporter || (r.reporterId ? 'ID ' + r.reporterId : 'Not signed in')}</dd>
        <dt>Status</dt><dd><Chip status={r.status} /></dd>
      </dl>
      {r.details && <div className="k-card"><p className="r-flat r-prewrap">{r.details}</p></div>}
      {r.flagged.length > 0 && <div className="k-stack r-flagged">
        <div><strong>Flagged as Reported: </strong>{r.flagged.map((x, i) => { const m = lab.item(x); return m ? <React.Fragment key={x}>{i ? ', ' : ''}{m.name} <Chip status={m.view.level} /></React.Fragment> : null; })}</div>
        {r.flagged.some(x => lab.item(x)?.state.status === 'reported') && <div><button className="k-btn k-btn--small" onClick={async () => {
          try { const x = await api.clearFlagged(r.id); await reload();
            setFlagMsg(<div className="k-banner k-banner--ok" role="status">{x.cleared.length ? 'Set back to Operational: ' + x.cleared.join(', ') + '.' : 'Nothing needed changing.'}
              {x.kept.length > 0 && <div>Left as is: {x.kept.map(k => k.name + ' (' + k.why + ')').join(', ')}.</div>}</div>); } catch (e) { setErr((e as Error).message); } }}>Set them all back to Operational</button>
          <div className="k-hint">Once the problem is fixed. Machines with their own open report, or that you set to Out of service, are left as they are.</div></div>}
        {flagMsg}</div>}
      {r.hasPhoto && <img className="k-photo" src={'/api/reports/' + r.id + '/photo'} alt="Photo with the report" />}
      <div className="k-row" role="group" aria-label="Change status">
        {STATUSES.map(x => <button key={x} type="button" aria-pressed={r.status === x} className={'k-btn k-btn--small' + (r.status === x ? '' : ' k-btn--secondary')}
          onClick={() => change({ status: x })}>{STATUS_LABEL[x]}</button>)}
      </div>
      <form className="k-stack r-addcomment" onSubmit={e => { e.preventDefault(); if (text.trim()) change({ text }); }}>
        <label htmlFor="rep-note">Add a staff note</label>
        <textarea className="k-input" id="rep-note" value={text} onChange={e => setText(e.target.value)} />
        <button className="k-btn" type="submit">Add note</button>
      </form>
      <Err msg={err} />
      {(r.history || []).length > 0 && <><h2>History</h2>
        <ol className="k-timeline">{r.history!.map((h, i) => <li key={i}><small className="k-muted">{new Date(h.ts).toLocaleString()} · {h.by}</small><br />
          {h.kind === 'status' ? <>Status: {STATUS_LABEL[h.from] || h.from} → {STATUS_LABEL[h.to] || h.to}{h.text ? ' · ' + h.text : ''}</> : h.kind === 'created' ? 'Report sent'
            : h.kind === 'revealed' ? 'Identity viewed' : h.text}</li>)}</ol></>}
    </div>
  );
}

// The top bar's links: staff get "Staff"; people signed in with their own account get their profile.
export function StaffLinks() {
  const { s, lab } = useApp();
  const open = s.reports.filter(r => r.status === 'open').length;
  return <>
    {lab.profilesOn() && <a className="r-plain r-action r-action--head" id="r-profile-link" href="#/profile"><span>Your profile and badges</span></a>}
    {isStaff(s) && <a className="k-btn k-btn--secondary k-btn--small" id="r-staffbtn" href="#/staff">Staff{open ? ' (' + open + ')' : ''}</a>}
  </>;
}
// Tabs across the top of every staff screen.
export function StaffNav() {
  const { s, lab } = useApp(), here = location.hash;
  const tab = (href: string, label: string) => <a key={href} className="k-tab r-navtab" href={'#' + href}
    aria-current={here === '#' + href || (href !== '/staff' && here.startsWith('#' + href + '/')) ? 'page' : undefined}>{label}</a>;
  return <nav className="k-tabs r-staffnav" aria-label="Staff">
    {tab('/staff', 'Dashboard')}{tab('/reports', 'Reports')}{tab('/staff/items', 'Items')}
    {s.maintenance && s.maintenance.tasks.length > 0 && tab('/staff/maintenance', 'Maintenance')}
    {lab.calOn() && tab('/staff/workshops', 'Workshops')}
    {!s.me.viaPin && tab('/staff/people', 'People')}
    {tab('/staff/notes', 'Notes')}{tab('/staff/data', 'Data')}
    {isAdmin(s) && tab('/admin', 'Admin')}
  </nav>;
}

// Staff controls on an item's report window / page: damaged flag, expiry date, history.
export function StaffItemTools({ it }: { it: Item }) {
  const { lab, reload, toast } = useApp(), [exp, setExp] = useState(it.expires), [hist, setHist] = useState<Awaited<ReturnType<typeof api.itemHistory>> | null>(null), [err, setErr] = useState('');
  const run = (f: () => Promise<unknown>, msg: string) => async () => { setErr(''); try { await f(); await reload(); toast(msg); } catch (e) { setErr((e as Error).message); } };
  return <div className="k-stack r-itemtools">
    {it.level === 'tool' && <label className="k-check"><input type="checkbox" checked={it.state.damaged}
      onChange={e => run(() => api.setDamaged(it.id, e.target.checked), e.target.checked ? 'Marked damaged.' : 'Damaged flag cleared.')()} />One is damaged</label>}
    {it.level === 'consumable' && <div className="k-row"><label htmlFor={'exp-' + it.id}>Expires</label>
      <input className="k-input" id={'exp-' + it.id} placeholder="YYYY-MM-DD or N/A" value={exp} onChange={e => setExp(e.target.value)} style={{ maxWidth: '12rem' }} />
      <button type="button" className="k-btn k-btn--small k-btn--secondary" onClick={run(() => api.setExpires(it.id, exp), 'Expiry saved.')}>Save</button>
      {lab.expiryState(it)?.state === 'soon' && <span className="k-chip k-chip--low">Expiring soon</span>}</div>}
    <button type="button" className="k-link" onClick={async () => setHist(hist ? null : await api.itemHistory(it.id))}>{hist ? 'Hide history' : 'History'}</button>
    {hist && (hist.length ? <ul className="r-flat r-hist">{hist.map((h, i) => <li key={i}><small className="k-muted">{new Date(h.ts).toLocaleString()} · {h.by}</small> {h.change}: {h.old || '—'} → {h.new || '—'}{h.note ? ' · ' + h.note : ''}</li>)}</ul>
      : <p className="k-muted">No changes yet.</p>)}
    <Err msg={err} />
  </div>;
}
export type { Report };

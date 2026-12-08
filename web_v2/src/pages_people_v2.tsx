// People pages (ported from v1 views-public.js): profiles, badges, workshops, the lab schedule, the welcome
// pop-up, and lab cards at the podium (first-time setup, and the emailed confirm link).
import React, { useEffect, useState } from 'react';
import type { Badge, MyAward, Profile, Workshop } from './types_v2';
import { api } from './api_v2';
import { AFFILIATIONS, AFF_LABEL, DEPARTMENTS, STANDINGS, assetUrl, badgeImg, count, day, isStaff, preferredName, readableColor, standingLabel, tierLabel, ymd } from './domain_v2';
import { Back, Err, Modal, NotFound, go, useApp } from './ui_v2';

const fmtDay = (d?: string) => d ? day(String(d).slice(0, 10)) : '';
const timeFmt = (iso: string) => new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// ---------- badges ----------
export function BadgeCard({ b, earned, faded, award, sub }: { b: Badge; earned?: boolean; faded?: boolean; award?: MyAward; sub?: string }) {
  return (
    <a className={'r-badge' + (earned ? ' r-badge--earned' : '') + (faded ? ' r-badge--faded' : '')} href={'#/b/' + b.id}>
      {badgeImg(b) ? <img src={badgeImg(b)} alt="" /> : <span className="r-badge-blank" aria-hidden="true" />}
      <span className="r-badge-name">{b.name}</span>
      {sub ? <small>{sub}</small> : award ? <small>{award.status === 'expired' ? 'Expired ' + fmtDay(award.expires) : 'Since ' + fmtDay(award.awarded) + (award.expires ? ' · until ' + fmtDay(award.expires) : '')}</small> : null}
    </a>
  );
}
export function BadgeStrip({ list, title }: { list: Badge[]; title: string }) {
  const { lab } = useApp();
  if (!list.length) return null;
  const mine = lab.myActive();
  return <section className="r-section"><h2>{title}</h2>
    <div className="r-badges">{list.map(b => <BadgeCard key={b.id} b={b} earned={mine.has(b.id)} sub={(mine.has(b.id) ? '✓ You hold this · ' : '') + count(lab.holders(b.id).count, 'holder')} />)}</div>
  </section>;
}
export function UseAloneLine({ itemId }: { itemId: string }) {
  const { lab } = useApp(), it = lab.item(itemId);
  if (!it || it.kind !== 'machine') return null;
  const need = lab.useAloneBadges(it);
  if (!need.length) return null;
  const has = need.some(b => lab.myActive().has(b.id));
  return <p className={'r-usealone' + (has ? ' r-usealone--ok' : '')}>To use on your own: <a href={'#/b/' + need[0].id}>{need[0].name}</a>{need.length > 1 ? ' or higher' : ''}
    {lab.profilesOn() && <strong>{has ? ' · ✓ You hold this' : " · You don't hold this yet"}</strong>}</p>;
}
function MyBadges() {
  const { s, lab } = useApp(), mine = lab.myActive();
  const latest = new Map<string, MyAward>();
  s.myAwards.filter(a => a.status === 'active' || a.status === 'expired').forEach(a => latest.set(a.badgeId, a));
  const held = [...latest.values()].map(a => [lab.badge(a.badgeId), a] as const).filter(([b]) => b);
  const groups = new Map<string, Badge[]>();
  s.badges.filter(b => !mine.has(b.id)).forEach(b => { const k = b.stationIds[0] || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(b); });
  const others = [...groups.values()].flat().length;
  return <section className="r-section"><h2>Badges</h2>
    {held.length ? <div className="r-badges">{held.map(([b, a]) => <BadgeCard key={b!.id} b={b!} earned={a.status === 'active'} faded={a.status !== 'active'} award={a} />)}</div>
      : <p className="k-muted">No badges yet. Staff award them after an orientation or workshop.</p>}
    {others > 0 && <details className="r-earn"><summary>Badges you can earn ({others})</summary>
      {[...groups].map(([stId, bs]) => <React.Fragment key={stId}><h3>{stId ? lab.station(stId)?.name : 'Lab-wide'}</h3>
        <div className="r-badges">{bs.map(b => <BadgeCard key={b.id} b={b} faded sub={tierLabel(b)} />)}</div></React.Fragment>)}</details>}
  </section>;
}
export function BadgePage({ id }: { id: string }) {
  const { s, lab } = useApp(), b = lab.badge(id);
  if (!b) return <NotFound />;
  const hd = lab.holders(b.id), a = lab.myAward(b.id);
  const exp = b.expires === 'graduation' ? 'Expires at graduation.' : /^\d+m$/.test(b.expires) ? 'Expires ' + parseInt(b.expires, 10) + ' months after it is awarded.' : '';
  const st0 = lab.station(b.stationIds[0]);
  return (
    <div className="r-badgepage">
      <Back href={st0 ? '/s/' + st0.id : lab.profilesOn() ? '/profile' : '/'} label={st0 ? st0.name : 'Back'} />
      <div className="r-badgehead">{badgeImg(b) && <img src={badgeImg(b)} alt="" />}
        <div><h1>{b.name}</h1><p className="k-muted">{tierLabel(b)}{b.stationIds.length ? ' · ' + b.stationIds.map(x => lab.station(x)?.name).join(', ') : ''}</p></div></div>
      {lab.profilesOn() && <p className={'r-usealone' + (a && a.status === 'active' ? ' r-usealone--ok' : '')}>
        {a && a.status === 'active' ? '✓ You hold this badge, since ' + fmtDay(a.awarded) + (a.expires ? ' (until ' + fmtDay(a.expires) + ')' : '') + '.'
          : a && a.status === 'expired' ? 'Your badge expired on ' + fmtDay(a.expires) + '. Ask staff to renew it.' : "You don't hold this badge yet."}</p>}
      {b.description && <p className="r-badgedesc">{b.description}</p>}
      {b.certifies.length > 0 && <><h2>This badge certifies that you know</h2><ul>{b.certifies.map(x => <li key={x}>{x}</li>)}</ul></>}
      {b.requires.length > 0 && <p><strong>Before this badge: </strong>{b.requires.map((r, i) => <React.Fragment key={r}>{i ? ', ' : ''}<a href={'#/b/' + r}>{lab.badge(r)?.name || r}</a></React.Fragment>)}</p>}
      {exp && <p className="k-muted">{exp}</p>}
      {b.itemIds.length > 0 && <p className="k-muted">Covers: {b.itemIds.map(x => lab.item(x)?.name).filter(Boolean).join(', ')}</p>}
      <WorkshopsBox list={lab.workshopsFor({ badgeId: b.id })} title="Workshops for this badge" />
      <h2>Who holds it</h2>
      {isStaff(s) && !s.me.viaPin ? <HoldersForStaff badge={b} /> : <p>{hd.count ? count(hd.count, 'person', 'people') + (hd.names.length ? ': ' + hd.names.join(', ') : '') : 'Nobody yet.'}</p>}
    </div>
  );
}
function HoldersForStaff({ badge }: { badge: Badge }) {
  const [people, setPeople] = useState<Awaited<ReturnType<typeof api.people>> | null>(null);
  useEffect(() => { api.people().then(setPeople).catch(() => setPeople([])); }, [badge.id]);
  if (!people) return <p className="k-muted">Loading…</p>;
  const holders = people.filter(p => p.awards.some(a => a.badgeId === badge.id && a.status === 'active'));
  if (!holders.length) return <p>Nobody yet.</p>;
  return <ul className="r-holders">{holders.map(p => { const a = p.awards.filter(x => x.badgeId === badge.id && x.status === 'active').slice(-1)[0];
    return <li key={p.email}><a href={'#/staff/people/' + encodeURIComponent(p.email)}>{p.name || p.email}</a> <small className="k-muted">since {fmtDay(a.awarded)}{a.expires ? ' · until ' + fmtDay(a.expires) : ''}</small></li>; })}</ul>;
}

// ---------- workshops (Calendly) ----------
export function WorkshopsBox({ list, title, why }: { list: Workshop[]; title: string; why?: boolean }) {
  const { s, lab } = useApp();
  if (!lab.calOn() || !list.length) return null;
  const err = s.calendly?.error;
  return (
    <section className="r-workshops"><h2>{title}</h2>
      {list.map(w => {
        const sess = lab.sessionsOf(w).slice(0, 4), lead = lab.badge(w.leadsTo), req = lab.badge(w.requires);
        const open = sess.filter(x => !x.limit || x.booked < x.limit);
        return (
          <div className="k-card r-ws" id={'ws-' + w.id} key={w.id}>
            <div className="r-ws-top">{lead && badgeImg(lead) && <img className="r-ws-badge" src={badgeImg(lead)} alt="" />}
              <div><h3>{w.name}</h3>
                <p className="k-muted r-flat">{[lab.station(w.stationId)?.name || '', w.itemIds.map(x => lab.item(x)?.name).filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</p>
                {lead && <p className="r-flat">Leads to: <a href={'#/b/' + lead.id}>{lead.name}</a></p>}
                {req && <p className="r-flat k-muted">Requires: <a href={'#/b/' + req.id}>{req.name}</a></p>}
                {why && req && <p className="r-flat k-muted">You hold {req.name}, so you are ready for this.</p>}
              </div></div>
            {w.description && <p>{w.description}</p>}
            {sess.length ? <ul className="r-ws-times">{sess.map(x => <li key={x.id}><span>{timeFmt(x.start)}</span>
              {x.limit > 0 && <span className="k-muted">{x.booked >= x.limit ? ' · full' : ' · ' + count(x.limit - x.booked, 'spot') + ' left'}</span>}
              {!(x.limit && x.booked >= x.limit) && <a className="k-btn k-btn--small" href={lab.signupUrl(w, x)} target="_blank" rel="noopener noreferrer">Sign up</a>}</li>)}</ul>
              : <p className="k-muted">{err || 'No sessions scheduled in the next few weeks.'}</p>}
            <p className="r-flat"><a className="k-link" href={lab.signupUrl(w)} target="_blank" rel="noopener noreferrer">{sess.length && !open.length ? 'See other times on Calendly' : 'All times on Calendly'}</a>
              <span className="k-muted"> (opens Calendly{s.profile && lab.knowsMe() ? ' with your name and email filled in' : ''})</span></p>
          </div>
        );
      })}
    </section>
  );
}
export function WorkshopsPage() {
  const { s, lab } = useApp();
  if (!lab.calOn()) return <NotFound />;
  const byStation = new Map<string, Workshop[]>();
  lab.workshops().filter(lab.workshopVisible).forEach(w => { const k = w.stationId || ''; if (!byStation.has(k)) byStation.set(k, []); byStation.get(k)!.push(w); });
  return <div className="r-wide"><Back href="/" label="All stations" /><h1>Workshops</h1>
    <p className="k-lead">Sign up for a workshop to earn the badge for a station. Times come from the lab's Calendly.</p>
    {s.profile && <WorkshopsBox list={lab.suggestedWorkshops()} title="Suggested for you" why />}
    {[...byStation].map(([st, list]) => <WorkshopsBox key={st} list={list} title={lab.station(st)?.name || 'Lab-wide'} />)}</div>;
}
export function SchedulePage() {
  const { s } = useApp();
  return <div className="r-wide"><Back href="/" label="All stations" /><h1>IDEAS Lab schedule</h1>
    {s.schedule.length ? <table className="k-table r-schedule"><tbody>{s.schedule.map(r => <tr key={r.id}><th>{r.day}</th><td>{r.hours}</td><td className="k-muted">{r.notes}</td></tr>)}</tbody></table>
      : <p className="k-muted">No schedule posted yet.</p>}</div>;
}

// ---------- profiles ----------
export interface ProfileForm {
  firstName: string; lastName: string; preferred: string; pronouns: string; affiliation: string; standing: string; major: string; studentId: string;
  thesis: boolean; department: string; departmentOther: string; coursesCurrent: string[]; coursesTaken: string[]; teaching: string[]; otherCourses: string; hideFromBadges: boolean;
}
export function formFrom(p: Partial<Profile> | null, rolling = false, podium = false): ProfileForm {
  const taken = new Set(p?.coursesTaken || []);
  if (rolling) (p?.coursesCurrent || []).forEach(c => taken.add(c));
  const knownDept = !!p?.department && DEPARTMENTS.includes(p.department);
  return { firstName: p?.firstName || '', lastName: p?.lastName || '', preferred: p?.preferred || '', pronouns: p?.pronouns || '',
    affiliation: p?.affiliation ? (p.affiliation === 'Other' ? 'Not affiliated' : p.affiliation) : podium ? '' : 'Student',
    standing: p?.standing && p.standing !== 'Graduated' ? p.standing : '', major: p?.major || '', studentId: p?.studentId || '', thesis: !!p?.thesis,
    department: knownDept ? p!.department! : p?.department ? 'Other' : '', departmentOther: knownDept ? '' : p?.department || '',
    coursesCurrent: rolling ? [] : p?.coursesCurrent || [], coursesTaken: [...taken], teaching: rolling ? [] : p?.teaching || [],
    otherCourses: p?.otherCourses || '', hideFromBadges: !!p?.hideFromBadges };
}
export function ProfileFields({ f, set, podium, prefix = 'pf' }: { f: ProfileForm; set: (f: ProfileForm) => void; podium?: boolean; prefix?: string }) {
  const { s, lab } = useApp();
  const sem = lab.currentSemester(), semTxt = sem ? ' (' + sem.name + ')' : '';
  const st = f.affiliation === 'Student', fac = f.affiliation === 'Faculty';
  const field = (k: keyof ProfileForm, label: string, o: { hint?: string; placeholder?: string; max?: number; auto?: string } = {}) => (
    <div className="k-field"><label htmlFor={prefix + '-' + k}>{label}</label>
      <input className="k-input" id={prefix + '-' + k} maxLength={o.max || 80} placeholder={o.placeholder} autoComplete={o.auto || 'off'}
        value={f[k] as string} onChange={e => set({ ...f, [k]: e.target.value })} />{o.hint && <span className="k-hint">{o.hint}</span>}</div>);
  const box = (k: 'coursesCurrent' | 'coursesTaken' | 'teaching', legend: string) => s.courses.length ? (
    <fieldset className="k-field"><legend>{legend}</legend><div className="r-courselist">{s.courses.map(c => <label key={c.id} className="k-check">
      <input type="checkbox" name={prefix + '-' + k} value={c.id} checked={f[k].includes(c.id)}
        onChange={e => set({ ...f, [k]: e.target.checked ? [...f[k], c.id] : f[k].filter(x => x !== c.id) })} />{lab.courseLabel(c.id)}</label>)}</div></fieldset>) : null;
  return <>
    <div className="r-namepair">{field('firstName', 'First name (as on Wesleyan records)', { max: 50, auto: 'given-name' })}{field('lastName', 'Last name', { max: 50, auto: 'family-name' })}</div>
    {field('preferred', 'Preferred name(s) (optional)', { hint: 'What you like to be called. Separate more than one with commas.', placeholder: 'e.g. Bill, Will' })}
    {field('pronouns', 'Pronouns (optional)', { max: 40, placeholder: 'e.g. she/her, he/him, they/them' })}
    <fieldset className="k-field r-aff"><legend>I am</legend>{AFFILIATIONS.map(a => <label key={a} className="k-check">
      <input type="radio" name={prefix + '-aff'} value={a} checked={f.affiliation === a} onChange={() => set({ ...f, affiliation: a })} />{AFF_LABEL[a]}</label>)}</fieldset>
    {st && <div className="k-field"><label htmlFor={prefix + '-year'}>Year (optional)</label>
      <select className="k-input" id={prefix + '-year'} value={f.standing} onChange={e => set({ ...f, standing: e.target.value })}>
        <option value="">Prefer not to say</option>{[...STANDINGS, 'Graduate'].map(x => <option key={x} value={x}>{standingLabel(x)}</option>)}</select>
      <span className="k-hint">Moves up by itself at the end of each spring semester.</span></div>}
    {(st || fac) && field('major', st ? 'Major(s) / Minor(s) (optional)' : 'Department (optional)', { max: 150, placeholder: st ? 'e.g. Physics major, Studio Art minor' : '' })}
    {f.affiliation === 'Staff' && <><div className="k-field"><label htmlFor={prefix + '-dept'}>Department</label>
      <select className="k-input" id={prefix + '-dept'} value={f.department} onChange={e => set({ ...f, department: e.target.value })}>
        <option value="">Choose…</option>{[...DEPARTMENTS, 'Other'].map(x => <option key={x} value={x}>{x === 'Other' ? 'Other (write it in)' : x}</option>)}</select></div>
      {f.department === 'Other' && field('departmentOther', 'Which department?')}</>}
    {st && <label className="k-check"><input type="checkbox" checked={f.thesis} onChange={e => set({ ...f, thesis: e.target.checked })} />I'm working on a thesis</label>}
    {st && box('coursesCurrent', "IDEAS/CoDES courses I'm taking now" + semTxt)}
    {fac && box('teaching', "Courses I'm teaching" + semTxt)}
    {(st || fac) && field('otherCourses', "A course that isn't listed? (optional)", { max: 200, hint: 'Write it in. Staff will add it to the list.', placeholder: 'e.g. ARST 245 Sculpture' })}
    {st && field('studentId', 'Student ID (optional)', { max: 20, hint: "Only you and the lab's admins can see this." })}
    {st && !podium && box('coursesTaken', "IDEAS/CoDES courses I've taken before")}
    <label className="k-check r-hidebadges"><input type="checkbox" checked={f.hideFromBadges} onChange={e => set({ ...f, hideFromBadges: e.target.checked })} />Hide my name on badge pages (lab staff can still see it)</label>
  </>;
}
let profileNext = '/';
export const setProfileNext = (p: string) => { profileNext = p; };
export function ProfileEdit({ setup }: { setup?: boolean }) {
  const { s, lab, reload } = useApp(), need = lab.profileNeeded(), sem = lab.currentSemester();
  const [f, setF] = useState(() => formFrom(s.profile, need === 'semester')), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  if (!lab.profilesOn()) return <NotFound />;
  const save = async () => {
    setBusy(true); setErr('');
    try { await api.saveProfile({ ...f }); await reload(); go(setup && need ? profileNext : '/profile'); profileNext = '/'; }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <div className="r-profileform">
      {!setup && <Back href="/profile" label="My profile" />}
      <h1>{need === 'new' ? 'Create your profile' : need === 'semester' ? 'Update your profile for ' + sem!.name : 'Edit your profile'}</h1>
      {setup && need && <p className="k-lead">{need === 'new' ? "One time only, takes about a minute. Then you'll go straight to the page you opened."
        : `Please check this is still right for ${sem!.name} (especially your current courses). Then you'll go straight to the page you opened.`}</p>}
      <p className="k-muted">Signed in as {s.me.email}</p>
      <ProfileFields f={f} set={setF} />
      <Err msg={err} />
      <div className="k-row"><button className="k-btn" disabled={busy} onClick={save}>{setup && need ? 'Save and continue' : 'Save'}</button>
        {!setup && <a className="k-link" href="#/profile">Cancel</a>}</div>
    </div>
  );
}
export function ProfilePage() {
  const { s, lab, reload } = useApp(), [confirm, setConfirm] = useState(false), [msg, setMsg] = useState('');
  if (!lab.profilesOn()) return <NotFound />;
  const p = s.profile;
  if (!p) return <ProfileEdit setup />;
  const sem = lab.currentSemester(), list = (ids: string[]) => ids.map(lab.courseLabel).filter(Boolean) as string[];
  const st = !p.affiliation || p.affiliation === 'Student';
  const Row = ({ label, value }: { label: string; value?: string }) => value ? <div className="r-prow"><dt>{label}</dt><dd>{value}</dd></div> : null;
  return (
    <div>
      <Back href="/" label="All stations" />
      <h1>{p.name}{p.pronouns && <span className="k-sub"> ({p.pronouns})</span>}</h1>
      <p className="k-muted">{[AFF_LABEL[p.affiliation] || p.affiliation, standingLabel(p.standing), p.major, p.department].filter(Boolean).join(' · ')}</p>
      <dl className="r-plist">
        <Row label="Goes by" value={p.preferred} /><Row label="Email" value={p.email} />
        <Row label="Student ID" value={p.studentId ? p.studentId + ' (only you and admins see this)' : ''} />
        {st && <Row label={'Taking now' + (sem ? ' (' + sem.name + ')' : '')} value={list(p.coursesCurrent).join(', ') || 'None'} />}
        {p.affiliation === 'Faculty' && <Row label={'Teaching' + (sem ? ' (' + sem.name + ')' : '')} value={list(p.teaching).join(', ') || 'None'} />}
        <Row label="Also" value={p.otherCourses} />
        {st && <Row label="Taken before" value={list(p.coursesTaken).join(', ') || 'None'} />}
        <Row label="Thesis" value={p.thesis ? 'Yes' : ''} />
      </dl>
      <p className="k-row"><a className="k-btn k-btn--secondary" href="#/profile/edit">Edit profile</a><a className="k-btn k-btn--secondary" href="#/card">Print my badge card</a></p>
      <MyBadges />
      <WorkshopsBox list={lab.suggestedWorkshops()} title="Suggested workshops for you" why />
      <section className="r-danger"><h2>Delete my profile</h2>
        <p className="k-muted">Removes your name, pronouns, year, major, student ID and courses, and unlinks your lab card. Your badges stay on the lab's records, so they're still there if you make a new profile later.</p>
        <button className="k-btn k-btn--secondary r-btn-danger" id="pf-delete" onClick={() => setConfirm(true)}>Delete my profile…</button></section>
      {confirm && <Modal onClose={() => setConfirm(false)} cls="k-modal--small" label="Delete your profile?">
        <h2>Delete your profile?</h2><p>Your profile details are deleted for good. Your badges stay on record. You can make a new profile any time.</p>
        <div className="k-row"><button className="k-btn r-btn-danger" id="pf-delete-yes" onClick={async () => {
          setMsg('Deleting…'); try { await api.deleteProfile(); await reload(); go('/profile/deleted'); } catch (e) { setMsg((e as Error).message); } }}>Delete my profile</button>
          <button className="k-link" onClick={() => setConfirm(false)}>Cancel</button></div><p role="status" className="k-muted">{msg}</p></Modal>}
    </div>
  );
}
export const ProfileDeleted = () => <div className="k-card k-stack"><h1>Your profile is deleted</h1>
  <p className="k-lead">Your badges are still on the lab's records. You can keep reporting problems, and you'll be asked to make a new profile the next time you visit.</p>
  <p><a className="k-btn" href="#/">Back to the stations</a></p></div>;
export function SameName({ onLater }: { onLater: () => void }) {
  const { s, reload } = useApp(), o = s.sameName[0], [msg, setMsg] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState('');
  useEffect(() => { if (!o && !done) go(profileNext); }, [o]);
  if (done) return <div className="k-card k-stack"><h1>Done</h1><p className="k-lead">{done}</p><button className="k-btn" onClick={() => go('/')}>OK</button></div>;
  if (!o) return <p>Nothing to check.</p>;
  const answer = (a: string, after?: string) => async () => {
    setBusy(true); setMsg('Saving…');
    try { await api.sameName(o.email, a); await reload(); setMsg(''); setBusy(false); if (after) setDone(after); } catch (e) { setMsg((e as Error).message); setBusy(false); }
  };
  return (
    <div className="k-card k-stack r-samename">
      <h1>Is this also you?</h1>
      <p className="k-lead">There is another profile named <strong>{o.name}</strong> with the email <code>{o.email}</code>.</p>
      <p>If you have two Wesleyan accounts, we can put them together, so your courses and badges are in one place. You are signed in as <strong>{s.me.email}</strong>.</p>
      <div className="k-stack r-samename-btns">
        <button className="k-btn" id="sn-both" disabled={busy} onClick={answer('both')}>Yes, that's me. Merge, and keep both emails</button>
        <button className="k-btn k-btn--secondary" id="sn-this" disabled={busy} onClick={answer('this')}>Yes, that's me. Merge, and use only {s.me.email}</button>
        <button className="k-btn k-btn--secondary" id="sn-other" disabled={busy} onClick={answer('other', `Your profiles are merged under ${o.email}. Sign in with that account from now on.`)}>Yes, that's me. Merge, and use only {o.email}</button>
        <button className="k-btn k-btn--secondary" id="sn-notme" disabled={busy} onClick={answer('not_me')}>No, that's not me</button>
      </div>
      <p><button className="k-link" id="sn-later" onClick={() => { onLater(); go(profileNext); }}>Ask me later</button></p>
      <p role="status" className="k-muted">{msg}</p>
    </div>
  );
}

// ---------- printable badge card (wallet size, front + back) ----------
export function BadgeCardPrint() {
  const { s, lab } = useApp(), p = s.profile;
  if (!lab.profilesOn() || !p) return <NotFound />;
  const seen = new Set<string>();
  const held = s.myAwards.filter(a => a.status === 'active').slice().reverse().filter(a => !seen.has(a.badgeId) && !!seen.add(a.badgeId))
    .map(a => [lab.badge(a.badgeId), a] as const).filter(([b]) => b).sort((x, y) => s.badges.indexOf(x[0]!) - s.badges.indexOf(y[0]!));
  const full = (d: string) => new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  return (
    <div>
      <div className="r-noprint"><Back href="/profile" label="My profile" /><h1>Badge card</h1>
        <p className="k-muted">Prints the front and back side by side at wallet size. Cut along the outlines, then fold or laminate them back to back.</p>
        <p><button className="k-btn" onClick={() => window.print()}>Print card</button></p></div>
      <div className="r-cardsheet">
        <div className="r-card r-card--front">
          <div className="r-card-top"><img src={assetUrl('brand/ideas-lab-logo.png')} alt="" /><div><strong>IDEAS Lab</strong><span>Wesleyan University</span></div></div>
          <div className="r-card-name">{p.name || p.email}{p.pronouns && <small> ({p.pronouns})</small>}</div>
          <div className="r-card-sub">{[p.affiliation, standingLabel(p.standing)].filter(Boolean).join(' · ')}</div>
          <div className="r-card-foot">{count(held.length, 'badge')} · printed {full(ymd())}<br />Badges can change: staff can confirm current status.</div>
        </div>
        <div className="r-card r-card--back">{held.length ? <div className="r-card-badges">{held.map(([b, a]) => <div className="r-card-badge" key={b!.id}>
          {badgeImg(b) && <img src={badgeImg(b)} alt="" />}<span>{b!.name}</span><small>{a.expires ? 'until ' + full(a.expires) : 'since ' + full(a.awarded)}</small></div>)}</div>
          : <p className="r-card-none">No badges yet.</p>}</div>
      </div>
    </div>
  );
}

// ---------- welcome pop-up (after a card swipe, or once a day when someone opens the app signed in) ----------
export function Welcome({ person, swipe, onClose }: { person: { name: string; pronouns: string; badges: string[] } | null; swipe?: boolean; onClose: () => void }) {
  const { lab } = useApp(), g = lab.announcementGroups(), [more, setMore] = useState(false);
  useEffect(() => { if (!swipe) return; const t = setTimeout(onClose, 60000); return () => clearTimeout(t); }, []);
  const grouped = (list: typeof g.station) => {
    const groups = new Map<string, typeof list>();
    list.forEach(n => { const st = lab.noteStation(n), k = st ? 'st:' + st.id : n.target; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(n); });
    return [...groups.values()].flatMap(ns => ns.map((n, j) => ({ n, first: j === 0 })));
  };
  const line = (x: { n: typeof g.station[0]; first: boolean }, i: number, eq?: boolean) => {
    const st = lab.noteStation(x.n), col = st ? readableColor(st.color) : '', label = eq ? x.n.name : x.first ? (st ? st.name : x.n.name) : '';
    return <li key={x.n.id} className={'r-welcome-ann r-welcome-ann--one' + (x.first ? ' r-welcome-ann--first' : '')}>
      <a href={'#' + x.n.route} onClick={onClose} style={col ? { color: col } : undefined}><span className="r-welcome-num">{i + 1}.</span>
        {x.first && st?.symbol ? <img className="r-ann-logo" alt="" src={assetUrl('symbols/stations/' + st.symbol)} /> : <span className="r-ann-logo r-ann-indent" aria-hidden="true" />}
        <span className="r-welcome-txt">{label && <strong>{label}: </strong>}{x.n.text}</span></a></li>;
  };
  const plain = (n: typeof g.lab[0], i: number) => <li key={n.id} className="r-welcome-ann"><a href={'#' + n.route} onClick={onClose}><span className="r-welcome-num">{i + 1}.</span><span className="r-welcome-txt">{n.text}</span></a></li>;
  const none = <p className="k-muted">None right now.</p>;
  const st = grouped(g.station), eq = grouped(g.equipment);
  return (
    <div className="r-welcome-back" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="k-card r-welcome" role="dialog" aria-label="Welcome" id="wl-panel">
        <button className="r-welcome-x" aria-label="Close" onClick={onClose}>×</button>
        {person ? <><h1>Welcome, <span id="wl-name">{person.name}</span>{person.pronouns && <span className="k-sub"> ({person.pronouns})</span>}</h1>
          {person.badges.length ? <div className="r-welcome-badges">{person.badges.map(b => <span key={b} className="k-chip">{b}</span>)}</div>
            : <p className="k-muted">No badges yet. Ask staff about a lab orientation.</p>}</> : <h1>Announcements</h1>}
        <h2 className="r-welcome-h"><img className="r-ann-logo" alt="" src={assetUrl('brand/ideas-lab-logo.png')} />Main Lab</h2>
        {g.lab.length ? <ol className="r-welcome-anns" id="wl-lab">{g.lab.map(plain)}</ol> : none}
        {g.room13.length > 0 && <><h2 className="r-welcome-h"><img className="r-ann-logo" alt="" src={assetUrl('brand/room13-logo.png')} />Room 13</h2>
          <ol className="r-welcome-anns" id="wl-room13">{g.room13.map(plain)}</ol></>}
        <h2 className="r-welcome-h">Station-level</h2>
        {st.length ? <ol className="r-welcome-anns" id="wl-station">{(more ? st : st.slice(0, 3)).map((x, i) => line(x, i))}
          {!more && st.length > 3 && <li className="r-welcome-ann r-welcome-ann--more"><span className="r-welcome-num">4.</span>
            <button className="k-link" id="wl-more" onClick={() => setMore(true)}>+ {st.length - 3} more (expand to view)</button></li>}</ol> : none}
        {eq.length ? <details className="r-welcome-eq" id="wl-equipment"><summary><h2 className="r-welcome-h">Equipment-level: <span className="r-welcome-expand">Expand to view ({eq.length})</span></h2></summary>
          <ol className="r-welcome-anns">{eq.map((x, i) => line(x, i, true))}</ol></details> : <><h2 className="r-welcome-h">Equipment-level</h2>{none}</>}
        {swipe && <p className="k-hint">Reports you send from the podium in the next few minutes are tied to you (unless you tick "Hide my identity").</p>}
        <div className="k-row"><button className="k-btn" onClick={onClose}>OK</button></div>
      </div>
    </div>
  );
}
export { preferredName };

// ---------- lab cards at the podium ----------
let cardTicket = '';
export const setCardTicket = (t: string) => { cardTicket = t; };
export function CardSetup() {
  const { reload } = useApp();
  const [step, setStep] = useState<'email' | 'about' | 'pin' | 'done'>('email'), [email, setEmail] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const [f, setF] = useState<ProfileForm>(formFrom(null, false, true)), [known, setKnown] = useState(false), [done, setDone] = useState<React.ReactNode>(null);
  const [pin, setPin] = useState(''), [initials, setInitials] = useState('');
  useEffect(() => { if (step !== 'done') return; const t = setTimeout(() => { if (location.hash === '#/card-setup') go('/'); }, 45000); return () => clearTimeout(t); }, [step]);
  if (!cardTicket && step !== 'done') return <div className="k-card k-stack"><h1>Set up your lab card</h1><p className="k-lead">Swipe your card on the reader to start.</p>
    <a className="k-btn k-btn--secondary" href="#/">Back</a></div>;
  const cancel = <a className="k-btn k-btn--secondary" href="#/" onClick={() => { cardTicket = ''; }}>Cancel</a>;
  const finish = (node: React.ReactNode) => { cardTicket = ''; setDone(node); setStep('done'); };
  const submit = async () => {
    setErr(''); setBusy(true);
    if (!f.affiliation) { setErr('Choose student, faculty, staff, or not affiliated with Wesleyan.'); setBusy(false); return; }
    try {
      const r = await api.cardSetup(cardTicket, { ...f, email });
      if (r.needPin) { setStep('pin'); setBusy(false); return; }
      if (r.pending) finish(<><h1>Check your email</h1><p className="k-lead">We sent a link to <strong>{r.email}</strong>.</p>
        <p>Open it on your phone or computer while signed in with that Wesleyan account. That links your card. Then swipe your card here again.</p>
        <p className="k-muted">The link works for 48 hours.</p></>);
      if (r.done) finish(<><h1>You're all set, {r.name}!</h1><p className="k-lead">Your card is linked. Swipe it again to sign in.</p></>);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  if (step === 'done') return <div className="k-card k-stack r-cardsetup-done" id="cs-done">{done}<a className="k-btn" href="#/">Done</a></div>;
  if (step === 'email') return (
    <form className="k-card k-stack" onSubmit={async e => {
      e.preventDefault(); setErr(''); const v = email.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v)) { setErr('Enter your email address.'); return; }
      setBusy(true);
      try { const pre = await api.cardPrefill(cardTicket, v); setEmail(v); setKnown(pre.known);
        setF(pre.known ? { ...formFrom({ firstName: pre.firstName, lastName: pre.lastName }, false, true), affiliation: '' } : v.endsWith('@wesleyan.edu') ? formFrom(null, false, true) : { ...formFrom(null, false, true), affiliation: 'Not affiliated' });
        setStep('about'); } catch (ex) { setErr((ex as Error).message); } setBusy(false);
    }}>
      <h1>Welcome! Let's set up your card</h1>
      <p className="k-lead">This card isn't linked to anyone yet. It takes about a minute, and you only do it once.</p>
      <div className="k-field"><label htmlFor="cs-email">Your email</label>
        <input className="k-input" id="cs-email" type="email" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="you@wesleyan.edu" value={email} onChange={e => setEmail(e.target.value)} />
        <span className="k-hint">Use your @wesleyan.edu email. We'll send a link to it to finish. Not at Wesleyan? Use any email; a staff member will approve it.</span></div>
      <Err msg={err} /><div className="k-row"><button className="k-btn" type="submit" id="cs-next" disabled={busy}>Next</button>{cancel}</div>
    </form>);
  if (step === 'pin') return (
    <form className="k-card k-stack" onSubmit={async e => {
      e.preventDefault(); setErr(''); setBusy(true);
      try { await api.pin(pin, initials); setPin(''); const x = await api.cardSetup(cardTicket, { ...f, email }); await api.logout(); await reload();
        if (x.done) finish(<><h1>You're all set, {x.name}!</h1><p className="k-lead">Your card is linked. Swipe it again to sign in.</p></>); else { setErr('That did not work. Try again.'); setBusy(false); } }
      catch (ex) { setErr((ex as Error).message); setBusy(false); }
    }}>
      <h1>A staff member needs to approve this</h1>
      <p className="k-lead">Cards for people outside Wesleyan are approved by lab staff. Please ask someone working in the lab.</p>
      <p>Setting up: <strong>{(f.firstName + ' ' + f.lastName).trim()}</strong> · {email}</p>
      <div className="k-field"><label htmlFor="cs-pin">Staff PIN</label><input className="k-input r-pin" id="cs-pin" type="password" autoComplete="off" value={pin} onChange={e => setPin(e.target.value)} /></div>
      <div className="k-field"><label htmlFor="cs-ini">Staff initials</label><input className="k-input" id="cs-ini" maxLength={4} value={initials} onChange={e => setInitials(e.target.value.toUpperCase())} /></div>
      <Err msg={err} /><div className="k-row"><button className="k-btn" type="submit" id="cs-approve" disabled={busy}>Approve</button>{cancel}</div>
    </form>);
  return (
    <div className="k-card r-profileform">
      <h1>About you</h1><p className="k-muted">Email: {email} · <button className="k-link" onClick={() => setStep('email')}>change</button></p>
      {known && <p className="k-banner">We found you on the lab's list. Check your name, and fill in the rest.</p>}
      <ProfileFields f={f} set={x => { setErr(''); setF(x); }} podium prefix="cs" />
      <Err msg={err} /><div className="k-row"><button className="k-btn" id="cs-send" disabled={busy} onClick={submit}>Finish</button>{cancel}</div>
    </div>
  );
}
const confirming = new Map<string, Promise<{ ok: boolean; already?: boolean }>>();
export function CardConfirm({ token }: { token: string }) {
  const { s, reload } = useApp(), [res, setRes] = useState<{ ok?: boolean; already?: boolean; error?: string } | null>(null);
  const mine = !!s.me.email && !s.me.isPodium && !s.me.viaPin;
  useEffect(() => {
    if (!mine) return;
    if (!confirming.has(token)) confirming.set(token, api.cardConfirm(token));
    confirming.get(token)!.then(x => { setRes(x); reload(); }).catch(e => setRes({ error: (e as Error).message }));
  }, [token, mine]);
  if (!mine) return <div className="k-card k-stack" id="cc-box"><h1>Open this on your own device</h1>
    <p>This link has to be opened on your own phone or computer, signed in with your Wesleyan account.</p><a className="k-btn" href="#/signin">Sign in</a></div>;
  if (!res) return <div className="k-card k-stack" id="cc-box"><h1>Linking your card…</h1><p className="k-muted">One moment.</p></div>;
  if (res.error) return <div className="k-card k-stack" id="cc-box"><h1>That didn't work</h1><p className="k-banner k-banner--bad">{res.error}</p><a className="k-btn k-btn--secondary" href="#/">Go to the lab app</a></div>;
  return <div className="k-card k-stack" id="cc-box"><h1>{res.already ? 'Your card is already linked' : 'Your card is linked!'}</h1>
    <p className="k-lead">Swipe it at the IDEAS Lab podium any time to sign in. Your profile is saved, too.</p>
    <div className="k-row"><a className="k-btn" href="#/profile">See my profile</a><a className="k-btn k-btn--secondary" href="#/">Go to the lab app</a></div></div>;
}

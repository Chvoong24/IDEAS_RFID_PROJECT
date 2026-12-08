// Pages everyone sees (replaces apps/reporting/views-public.js): home, stations, machines, tools & consumables,
// storage locations, MSDS, the report window and the report form.
import React, { useEffect, useMemo, useState } from 'react';
import type { Item, Msds, Note, Report, Station } from './types_v2';
import { api } from './api_v2';
import { KIND_LABEL, STATUS_LABEL, ago, assetUrl, bannerColor, canSetPhoto, count, day, isAdmin, isStaff, swipeActive } from './domain_v2';
import { Back, Box, Card, CardGrid, CatSymbol, Chip, Err, Hex, LevelSquare, Line, Modal, NotFound, Panel, PhotoSpot, Slider, Symbol, go, itemBg, shrinkPhoto, useApp } from './ui_v2';
import { CountIt, MsdsPicker, NoteButton, NoteEditor, StaffItemTools, StatusButtons } from './pages_staff_v2';
import { BadgeStrip, UseAloneLine, WorkshopsBox } from './pages_people_v2';

const reportLine = (s: ReturnType<typeof useApp>['s'], r: Report, sub: string): Line =>
  ({ strong: (s.reportTypes[r.type]?.short || r.type) + ':', text: r.summary || s.reportTypes[r.type]?.label, sub });

// Which list page the person came from, so Back and Cancel return there.
let lastList = '/tc';

// ---------- announcements box ----------
function noteLines(notes: Note[], staff: boolean, edit: (n: Note) => void, href?: string): Line[] {
  return notes.map(n => ({ text: n.text, cls: 'r-line--ann' + (n.audience === 'staff' ? ' r-line--staff' : ''), href,
    sub: href ? undefined : 'Posted ' + day(n.ts), onClick: !href && staff ? () => edit(n) : undefined }));
}

// ---------- MSDS ----------
function SdLink({ sd, cls = 'r-msds-a', label }: { sd: Msds; cls?: string; label?: string }) {
  if (!sd.url) return <span className={'r-msds-nolink ' + cls}>{label || sd.name}</span>;
  return <a className={'r-plain ' + cls} href={sd.url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}>{label || sd.name}</a>;
}
export function MsdsFoot({ it, small }: { it: Item; small?: boolean }) {
  const { s, lab } = useApp(), [pick, setPick] = useState(false), [choose, setChoose] = useState(false);
  const list = lab.msdsOf(it), admin = isAdmin(s);
  if (!list.length && !admin) return null;
  return (
    <div className={'r-msds-foot' + (small ? ' r-msds-foot--small' : '')}>
      {admin && <button type="button" className="r-plain r-msds-edit" onClick={e => { e.stopPropagation(); setPick(true); }}>{list.length ? 'Edit MSDS' : '+ MSDS'}</button>}
      {list.length === 1 && <SdLink sd={list[0]} cls="r-msds-view" label="View MSDS" />}
      {list.length > 1 && <button type="button" className="r-plain r-msds-view" onClick={e => { e.stopPropagation(); setChoose(true); }}>View MSDS ({list.length})</button>}
      {choose && <Modal onClose={() => setChoose(false)} cls="k-modal--small" label="Safety data sheets">
        <h2>Safety data sheets</h2><p className="k-muted">{it.name}</p>
        <ul className="r-flat r-msds-links">{list.map(sd => <li key={sd.id}><SdLink sd={sd} label={sd.name + ' ›'} />{sd.manufacturer && <small className="k-muted"> · {sd.manufacturer}</small>}</li>)}</ul>
      </Modal>}
      {pick && <MsdsPicker it={it} onClose={() => setPick(false)} />}
    </div>
  );
}
function MsdsHome() {
  const { s } = useApp();
  if (!s.msds.length) return null;
  return (
    <a className="r-plain r-home-panel r-msds-home" href="#/msds" id="act-msds">
      <span className="r-msds-icon" aria-hidden="true">!</span>
      <span className="r-msds-home-text"><strong>Safety data sheets (MSDS)</strong><span>Hazards, safe handling and first aid for the materials and chemicals in the lab.</span></span>
      <span className="r-msds-home-go">View all {s.msds.length} ›</span>
    </a>
  );
}
export function MsdsPage() {
  const { lab } = useApp();
  return (
    <div className="r-wide">
      <Back href="/" label="All stations" />
      <h1>Safety data sheets (MSDS)</h1>
      <p className="k-lead">Every safety data sheet in the lab, by station. A sheet used at more than one station is listed under each of them.</p>
      {lab.msdsByStation().map(([st, rows]) => (
        <section key={st?.id || 'none'} className="r-home-panel r-panel r-msds-sec">
          <div className="r-home-head"><h2 className="r-msds-st">{st && <Symbol st={st} cls="r-sym r-sym--small" />}{st ? st.name : 'Not linked to an item yet'}</h2><p>{count(rows.length, 'sheet')}</p></div>
          <div className="r-msds-grid">
            {rows.map(({ sd, items }) => (
              <div key={sd.id} className={'r-msds-tile' + (sd.url ? '' : ' r-msds-tile--nolink')}>
                <span className="r-msds-doc" aria-hidden="true">PDF</span>
                <span className="r-msds-tile-text">
                  <SdLink sd={sd} cls="r-msds-name" />
                  {sd.manufacturer && <span className="r-msds-maker">{sd.manufacturer}</span>}
                  {items.length > 0 && <span className="r-msds-used">Used for: {items.map(i => i.name).join(', ')}</span>}
                </span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

// ---------- home ----------
function Action({ href, label, cls = '', id }: { href: string; label: string; cls?: string; id?: string }) {
  return <a className={'r-plain r-action ' + cls} href={href} id={id}><span>{label}</span></a>;
}
export function LabBanner({ room13 = true }: { room13?: boolean }) {
  const { lab, s } = useApp(), [edit, setEdit] = useState<Note | null | 'new'>(null), staff = isStaff(s);
  const main = lab.notesOn('lab'), r13 = room13 ? lab.notesOn('room13') : [];
  if (!main.length && !r13.length && !staff) return null;
  const li = (n: Note, r: boolean) => <li key={n.id} className={n.audience === 'staff' ? 'r-line--staff' : ''}>
    <img className="r-ann-logo" alt="" src={assetUrl(r ? 'brand/room13-logo.png' : 'brand/ideas-lab-logo.png')} />
    {staff ? <button className="r-plain" onClick={() => setEdit(n)}>{n.text}</button> : <span>{n.text}</span>}</li>;
  return (
    <section className="r-labanns" id="lab-anns" aria-label="Lab announcements">
      <h2>Lab announcements</h2>
      {main.length || r13.length ? <ul>{main.map(n => li(n, false))}{r13.map(n => li(n, true))}</ul> : <p className="k-muted">None right now.</p>}
      {staff && <NoteButton onClick={() => setEdit('new')} />}
      {edit && <NoteEditor note={edit === 'new' ? null : edit} target="lab" onClose={() => setEdit(null)} />}
    </section>
  );
}
function stationRight(lab: ReturnType<typeof useApp>['lab'], st: Station) {
  const eq = lab.itemsAtStation(st.id).filter(i => i.kind === 'machine');
  const main = eq.filter(i => i.stationCentered), list = (main.length ? main : eq).slice().sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  const types: { type: string; n: number }[] = [];
  list.forEach(m => {
    const t = ([m.brand, m.model].filter(Boolean).join(' ') || m.commonName || m.name.replace(/\s*#?\d+$/, '')).trim();
    const hit = types.find(x => x.type.toLowerCase() === t.toLowerCase()); if (hit) hit.n++; else types.push({ type: t, n: 1 });
  });
  const names = types.map(x => (x.n > 1 ? x.type + ' (×' + x.n + ')' : x.type).replace(/-/g, '‑'));
  const issues = lab.troubleCount(lab.itemsAtStation(st.id));
  return <>
    {names.length > 0 && <><span className="r-banner-eqhead">Equipment</span>
      {names.slice(0, 2).map(n => <span key={n} className="r-banner-mach">{n}</span>)}
      {names.length > 2 && <span className="r-banner-more">Plus {names.length - 2} more</span>}</>}
    {issues > 0 && <span className="r-banner-issue">⚠ {count(issues, 'issue')}</span>}
  </>;
}
function StationCard({ st, open, boxes, href }: { st: Station; open?: boolean; boxes: Box[]; href?: string }) {
  const { lab } = useApp();
  return <Card id={'card-' + st.id} name={st.name} sym={<Symbol st={st} cls="r-sym r-sym--banner" />} right={stationRight(lab, st)}
    bg={bannerColor(st)} accent={st.color} href={href} label={st.name + ' station'} open={open} boxes={boxes} cls={open ? 'r-stcard--head r-stcard--nows' : 'r-stcard--nows'} />;
}
export function Home() {
  const { s, lab } = useApp(), staff = isStaff(s);
  return (
    <div className="r-homepage">
      <nav className="r-actions" aria-label="Main actions">
        <Action href="#/incident" label="File an incident report here" cls="r-action--incident" id="incident-link" />
        {lab.calOn() && lab.workshops().some(lab.workshopVisible) && <Action href="#/workshops" label="Sign up for workshops" id="act-workshops" />}
        {s.schedule.length > 0 && <Action href="#/schedule" label="IDEAS Lab schedule" id="act-schedule" />}
        <Action href="#/tc" label="Missing or broken tool, out of material" id="act-general" />
        <Action href="#/places" label="Storage locations" id="act-places" />
        {staff && s.stations.some(x => x.staffOnly) && <Action href="#/inhouse" label="In-House tools/consumables" id="act-inhouse" />}
      </nav>
      <LabBanner />
      <div className="r-home-panel">
        <div className="r-home-head"><h1>Station updates and reporting</h1><p>Tap a station for updates or to report an issue.</p></div>
        <div className="r-cards">
          {lab.homeStations().map(st => {
            const notes = lab.notesOn('station:' + st.id);
            return <StationCard key={st.id} st={st} href={'#/s/' + st.id}
              boxes={[{ title: 'Announcements', lines: noteLines(notes, false, () => {}, '#/s/' + st.id), none: 'No announcements', max: 2, moreHref: '#/s/' + st.id }]} />;
          })}
        </div>
        {s.locations.length > 0 && <p className="r-home-foot"><a className="r-plain" href="#/places">Storage locations ›</a></p>}
      </div>
      <MsdsHome />
    </div>
  );
}

// ---------- station ----------
function StationHead({ st }: { st: Station }) {
  const { s, lab } = useApp(), [edit, setEdit] = useState<Note | null | 'new'>(null), staff = isStaff(s);
  return <>
    <CardGrid cls="r-cards--single">
      <StationCard st={st} open boxes={[{ title: 'Station announcements', lines: noteLines(lab.notesOn('station:' + st.id), staff, setEdit), none: 'No announcements', max: 99,
        extra: staff ? <NoteButton onClick={() => setEdit('new')} /> : undefined }]} />
    </CardGrid>
    {edit && <NoteEditor note={edit === 'new' ? null : edit} target={'station:' + st.id} onClose={() => setEdit(null)} />}
  </>;
}
export function StationPage({ id }: { id: string }) {
  const { lab } = useApp();
  const st = id === 'general' ? lab.generalStation() : lab.station(id);
  if (!st) return <NotFound />;
  lastList = '/s/' + st.id;
  const items = lab.itemsAtStation(st.id), eq = items.filter(i => i.kind === 'machine')
    .sort((a, b) => (b.stationCentered ? 1 : 0) - (a.stationCentered ? 1 : 0) || a.sort - b.sort);
  const stock = items.filter(i => i.level !== 'equipment' && i.kind !== 'attachment').sort(lab.rowOrder);
  return (
    <div className="r-wide">
      <Back href="/" label="All stations" />
      <StationHead st={st} />
      {stock.length > 0 && <section className="r-home-panel r-panel r-catrow" id="st-stock">
        <div className="r-home-head"><h2>Tools and consumables at this station</h2><p>{count(stock.length, 'item')}</p></div>
        <Slider label="Tools and consumables">{stock.map(i => <StockCard key={i.id} it={i} />)}</Slider>
      </section>}
      {eq.length > 0 && <Panel title={eq.length === 1 ? 'Machine' : 'Machines'} sub="Tap a machine to report on it." id="st-machines">
        <CardGrid>{eq.map(i => <MachineCard key={i.id} it={i} />)}</CardGrid>
      </Panel>}
      <h2 className="r-subhead">{eq.length ? 'Or report something else' : 'What would you like to report?'}</h2>
      <nav className="r-actions r-actions--station" aria-label="Other reports">
        {lab.commonAtStation(st.id).map(cr => <button key={cr.id} type="button" className="r-plain r-action r-action--common"
          onClick={() => go('/new/problem/station:' + st.id + '/' + cr.id)}><span>{cr.label}{cr.hint && <small className="r-action-sub">{cr.hint}</small>}</span></button>)}
        {['problem', 'request', 'comment'].map(t => <TypeButton key={t} type={t} target={'station:' + st.id} />)}
        <a className="k-btn k-btn--danger" href={'#/incident/s/' + st.id}>Incident (someone got hurt, or nearly did)</a>
      </nav>
      <BadgeStrip list={lab.badgesAtStation(st.id)} title="Badges for this station" />
      <WorkshopsBox list={lab.workshopsFor({ stationId: st.id })} title="Workshops at this station" />
    </div>
  );
}

// ---------- machines (and their attachments) ----------
function ItemSym({ it }: { it: Item }) {
  const { s, lab } = useApp(), cat = lab.category(it.categoryIds[0]), st = lab.station(it.stationIds[0]);
  if (it.level !== 'equipment' && cat?.symbol) return <CatSymbol cat={cat} cls="r-cat r-sym--banner r-cat--banner" />;
  const color = it.level !== 'equipment' && cat?.color ? cat.color : st ? st.color : '#8a8f98';
  return <PhotoSpot target={it.id} label={it.name} cls="r-photo--hex" canSet={canSetPhoto(s)} onSet={async d => { await api.setPhoto(it.id, d); }}
    render={url => <Hex color={color} photo={url} />} />;
}
export function MachineCard({ it, open }: { it: Item; open?: boolean }) {
  const { s, lab } = useApp(), staff = isStaff(s), [edit, setEdit] = useState<Note | null | 'new'>(null);
  const make = [it.brand, it.model].filter(Boolean).join(' ') || (it.commonName && it.commonName !== it.name ? it.commonName : '');
  const openR = lab.publicOpenFor(it.id), closed = lab.publicClosedFor(it.id), href = open ? undefined : '#/i/' + it.id;
  const report = () => open ? document.getElementById('r-report-types')?.scrollIntoView({ behavior: 'smooth' }) : go('/i/' + it.id);
  const aka = it.altNames.join(', ');
  const boxes: Box[] = [
    { title: 'Machine announcements', lines: noteLines(lab.notesOn(it.id), staff, setEdit, href), none: 'No announcements', max: open ? 99 : 3, moreHref: href,
      extra: open && staff ? <NoteButton onClick={() => setEdit('new')} /> : undefined },
    { title: 'Open reports', lines: openR.map(r => ({ ...reportLine(s, r, ago(r.ts)), cls: 'r-line--open', href })), max: open ? 99 : 3, moreHref: href,
      empty: <button type="button" className="r-plain r-signup" onClick={report}>Click here to report</button> },
    { title: 'Recently closed reports', lines: closed.map(r => ({ ...reportLine(s, r, (r.status === 'wont_fix' ? "Won't fix · " : 'Fixed · ') + ago(r.updated)), cls: 'r-line--closed' })),
      none: 'None in the past week', max: open ? 99 : 3, moreHref: href },
  ];
  return <>
    <Card id={'card-' + it.id} name={it.name} aka={aka || undefined} href={href} label={it.name + ' (machine)'} open={open}
      sym={<ItemSym it={it} />} bg={itemBg(lab, it)} accent={lab.station(it.stationIds[0])?.color}
      right={<><span className="r-banner-eqhead">{KIND_LABEL[it.kind]}</span>{make && <span className="r-banner-mach">{make.replace(/-/g, '‑')}</span>}
        <span className="r-banner-chips"><Chip status={it.view.level} />{it.state.damaged && <Chip status="damaged" />}</span>
        {it.view.flags.map(f => <span key={f} className="r-banner-issue">⚠ {f}</span>)}</>}
      boxes={boxes} cls={'r-itemcard r-itemcard--' + it.kind} foot={<MsdsFoot it={it} />} />
    {edit && <NoteEditor note={edit === 'new' ? null : edit} target={it.id} onClose={() => setEdit(null)} />}
  </>;
}
export function ItemPage({ id }: { id: string }) {
  const { s, lab } = useApp(), it = lab.item(id), [chooser, setChooser] = useState(true);
  if (!it) return <NotFound />;
  if (it.kind !== 'machine') {   // tools / consumables / attachments have no page of their own: the list with the report window open
    return <>{<TcPage />}{chooser && <ReportChooser it={it} onClose={() => { setChooser(false); go(lastList); }} />}</>;
  }
  const st = lab.station(it.stationIds[0]), atts = lab.attachmentsOf(it), supports = lab.supportsOf(it);
  return (
    <div className="r-wide r-itempage">
      <Back href={st ? '/s/' + st.id : '/'} label={st ? st.name : 'All stations'} />
      <CardGrid cls="r-cards--single"><MachineCard it={it} open /></CardGrid>
      {it.currentLocation && <p className="k-muted">Kept at: {it.currentLocation}</p>}
      {it.stationIds.length > 1 && <p className="k-muted">Also at: {it.stationIds.slice(1).map(x => lab.station(x)?.name).filter(Boolean).join(', ')}</p>}
      {atts.length > 0 && <div className="k-card r-levels" id="r-attachments"><strong>Attachments: </strong>
        {atts.map((a, i) => { const st2 = a.state.attachments[it.id] || 'present';
          return <React.Fragment key={a.id}>{i ? ' · ' : ''}<button type="button" className="r-plain r-attach" onClick={() => go('/i/' + a.id)}>{a.name}</button> <Chip status={st2} /></React.Fragment>; })}
      </div>}
      {supports.length > 0 && <div className="k-card r-levels"><strong>Needs: </strong>
        {supports.map((a, i) => <React.Fragment key={a.id}>{i ? ' · ' : ''}{a.name} <Chip status={a.view.level} /></React.Fragment>)}
      </div>}
      <UseAloneLine itemId={it.id} />
      {isStaff(s) && <StatusButtons it={it} />}
      <WorkshopsBox list={lab.workshopsFor({ itemId: it.id })} title="Workshops for this machine" />
      <h2 id="r-report-types">What would you like to tell us?</h2>
      <div className="r-types">
        {lab.commonFor(it).map(cr => <button key={cr.id} className="k-btn r-typebtn r-typebtn--common" onClick={() => go('/new/problem/' + it.id + '/' + cr.id)}>
          <span className="r-typebtn-label">{cr.label}</span>{cr.hint && <small>{cr.hint}</small>}</button>)}
        {lab.typesFor(it).map(t => <TypeButton key={t} type={t} target={it.id} big />)}
        <a className="k-btn r-typebtn k-btn--danger" href={'#/incident/i/' + it.id}><span className="r-typebtn-label">Incident</span><small>Someone got hurt, or nearly did</small></a>
      </div>
    </div>
  );
}

// ---------- tools & consumables ----------
function stockAria(lab: ReturnType<typeof useApp>['lab'], it: Item) {
  const stations = it.stationIds.map(x => lab.station(x)?.name).filter(Boolean).join(', ');
  return it.name + ' (' + KIND_LABEL[it.kind].toLowerCase() + (stations ? ', ' + stations : '') + ', ' + (STATUS_LABEL[it.view.level] || it.view.level) + ')';
}
export function StockCard({ it, stationId }: { it: Item; stationId?: string }) {
  const { s, lab } = useApp(), [open, setOpen] = useState(false), [more, setMore] = useState(false);
  const stations = it.stationIds.map(x => lab.station(x)?.name).filter(Boolean).join(', ');
  const places = it.locationIds.map(x => lab.location(x)).filter(Boolean);
  const notes = lab.notesOn(it.id), openR = lab.publicOpenFor(it.id), bg = itemBg(lab, it);
  const choose = () => setOpen(true);
  const unsafe = stationId && lab.notSafeAt(it, stationId);
  const safe = it.kind === 'material' && it.safeFor.length ? it.safeFor.map(x => lab.station(x)?.name).filter(Boolean).join(', ') : '';
  return (
    <article className={'r-stcard r-stockcard r-itemcard r-itemcard--' + it.kind} id={'card-' + it.id} data-kind={it.kind}>
      <div className="r-plain r-banner r-banner--stock" role="button" tabIndex={0} onClick={choose} aria-label={stockAria(lab, it)}
        onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); choose(); } }}
        style={{ '--banner': bg, '--banner-fg': '#111' } as React.CSSProperties}>
        <PhotoSpot target={it.id} label={it.name} cls="r-photo--circle r-photo--card" canSet={canSetPhoto(s)} onSet={async d => { await api.setPhoto(it.id, d); }} />
        <span className={'r-banner-name' + (it.altNames.length ? ' r-aka' : '')} title={it.altNames.join(', ') || undefined}>{it.name}</span>
        <span className="r-stock-facts">
          <span className="r-stock-kind">{KIND_LABEL[it.kind]}{it.size && it.kind === 'material' ? ' · ' + it.size : ''}</span>
          {stations && <span className="r-stock-st">{stations}</span>}
          {places.length > 0 && <span className="r-stock-loc">{places.map((p, i) => <React.Fragment key={p!.id}>{i ? ', ' : ''}
            <a className="r-stock-loclink" href={'#/p/' + encodeURIComponent(p!.id)} onClick={e => e.stopPropagation()}>{p!.name}</a></React.Fragment>)}</span>}
          {it.view.line && <span className="r-stock-line">{it.view.line}</span>}
          {it.state.damaged && <Chip status="damaged" />}
        </span>
        <LevelSquare level={it.view.level} />
      </div>
      {unsafe && <p className="r-unsafe">Not safe for {lab.station(stationId!)?.name}</p>}
      {it.view.flags.length > 0 && <p className="r-stock-flags">{it.view.flags.join(' · ')}</p>}
      {notes.length > 0 && <button type="button" className="r-plain r-stock-ann" onClick={choose}><em>{notes[0].text}</em>
        {notes.length > 1 && <span className="r-stock-more"> +{notes.length - 1} more</span>}</button>}
      <div className="r-stcard-box r-has-full">
        <div className="r-boxhead"><h3>Open reports</h3></div>
        <div className="r-box-compact">{openR.length
          ? <button type="button" className="r-plain r-line r-line--one r-line--open" onClick={choose}><span className="r-line-text"><strong>{s.reportTypes[openR[0].type]?.short}:</strong> {openR[0].summary}</span><span className="r-line-sub">{ago(openR[0].ts)}</span></button>
          : <button type="button" className="r-plain r-signup" onClick={choose}>Click here to report</button>}</div>
      </div>
      {more && <div className="r-stock-x"><StockDetails it={it} notes={notes} safe={safe} /></div>}
      <div className="r-stock-foot">
        <button type="button" className="r-plain r-stock-toggle" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Show less ▴' : 'Expand ▾'}</button>
        <MsdsFoot it={it} small />
      </div>
      {open && <ReportChooser it={it} onClose={() => setOpen(false)} />}
    </article>
  );
}
function Rules({ it }: { it: Item }) {
  const rules = (['excess', 'sufficient', 'low'] as const).filter(k => it.levels[k]);
  if (!rules.length) return null;
  return <>{rules.map((k, i) => <React.Fragment key={k}>{i ? ' · ' : ''}<span className={'r-level r-level--' + k}>{STATUS_LABEL[k]}: {it.levels[k]}</span></React.Fragment>)}</>;
}
function UseLinks({ it }: { it: Item }) {
  const links = it.useLinks.filter(u => /^https:\/\//i.test(u));
  if (!links.length) return <p className="r-flat k-muted">Videos and guides coming soon.</p>;
  return <ul className="r-flat r-uselinks">{links.map((u, i) => <li key={u}><a href={u} target="_blank" rel="noopener">{links.length > 1 ? 'Video / guide ' + (i + 1) : 'Video / guide'}</a></li>)}</ul>;
}
function StockDetails({ it, notes, safe }: { it: Item; notes: Note[]; safe: string }) {
  const { s } = useApp();
  const Sec = ({ title, children }: { title: string; children: React.ReactNode }) => <div className="r-stock-sec"><h4>{title}</h4>{children}</div>;
  return <>
    {notes.length > 1 && <Sec title="Announcements">{notes.map(n => <p key={n.id} className="r-flat"><em>{n.text}</em></p>)}</Sec>}
    {(it.levels.excess || it.levels.sufficient || it.levels.low) && <Sec title="How we count it"><p className="r-flat"><Rules it={it} /></p></Sec>}
    {it.kind === 'set' && it.pieces.length > 0 && <Sec title="Pieces"><p className="r-flat">{it.pieces.join(', ')}</p></Sec>}
    {safe && <Sec title="Safe for"><p className="r-flat">{safe}</p></Sec>}
    {it.altNames.length > 0 && <Sec title="Other names"><p className="r-flat">{it.altNames.join(', ')}</p></Sec>}
    <Sec title="How to use it"><UseLinks it={it} /></Sec>
    {isStaff(s) && <Sec title="Staff">{/^https?:\/\//i.test(it.purchaseLink || '')
      ? <a className="k-btn k-btn--secondary r-buy" href={it.purchaseLink} target="_blank" rel="noopener">Purchase more ›</a>
      : <p className="r-flat k-muted r-buy">Purchase more: no link yet (add one in the item editor).</p>}</Sec>}
  </>;
}

function filterItems(list: Item[], q: string, kind: string, lab: ReturnType<typeof useApp>['lab']) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter(i => {
    if (kind && i.kind !== kind) return false;
    const hay = [i.name, ...i.altNames, i.materialFamily, i.size, KIND_LABEL[i.kind], ...i.stationIds.map(x => lab.station(x)?.name || ''),
      ...i.locationIds.map(x => lab.location(x)?.name || ''), ...i.categoryIds.map(x => lab.category(x)?.name || '')].join(' ').toLowerCase();
    return words.every(w => hay.includes(w));
  });
}
let tcQuery = '', tcKind = '';
export function TcPage() {
  const { lab } = useApp();
  lastList = '/tc';
  const [q, setQ] = useState(tcQuery), [kind, setKind] = useState(tcKind);
  const all = useMemo(() => lab.stock().filter(i => i.stationIds.every(x => !lab.station(x)?.staffOnly) || !i.stationIds.length), [lab]);
  const list = filterItems(all, q, kind, lab);
  const kinds = Array.from(new Set<string>(all.map((i: Item) => i.kind)));
  const families = lab.materialFamilies(list), rows = lab.byUseCategory(list);
  return (
    <div className="r-wide">
      <Back href="/" label="All stations" />
      <h1>Tools and consumables</h1>
      <p className="k-lead">Find it, then tap it to report it missing, broken or running low.</p>
      <div className="r-tc-bar">
        <input className="r-tc-search" type="search" placeholder="Search by name, station or place" aria-label="Search" value={q}
          onChange={e => { setQ(e.target.value); tcQuery = e.target.value; }} />
        <div className="k-row r-tc-chips">
          {['', ...kinds].map(k => <button key={k || 'all'} type="button" className={'k-chip r-kindchip' + (kind === k ? ' r-kindchip--on' : '')} aria-pressed={kind === k}
            onClick={() => { setKind(k); tcKind = k; }}>{k ? KIND_LABEL[k as Item['kind']] : 'All'}</button>)}
        </div>
      </div>
      {!list.length && <p className="r-tc-none">Nothing matches. Try another word, or report it below.</p>}
      {rows.map(([cat, items]) => (
        <section key={cat?.id || 'none'} className="r-home-panel r-panel r-catrow">
          <div className="r-home-head"><h2><span className="r-catpanel">{cat && <CatSymbol cat={cat} />}{cat ? cat.name : 'No use-category'}</span></h2><p>{count(items.length, 'item')}</p></div>
          <Slider label={(cat ? cat.name : 'No use-category') + ' items'}>{items.map(i => <StockCard key={i.id} it={i} />)}</Slider>
        </section>
      ))}
      {families.length > 0 && <h2 className="r-subhead">Materials</h2>}
      {families.map(([fam, items]) => (
        <section key={fam} className="r-home-panel r-panel r-catrow r-family">
          <div className="r-home-head"><h2>{fam}</h2><p>{count(items.length, 'size')}</p></div>
          <Slider label={fam + ' sizes'}>{items.map(i => <StockCard key={i.id} it={i} />)}</Slider>
        </section>
      ))}
      <h2 className="r-subhead">Something not listed?</h2>
      <div className="k-row"><TypeButton type="request" target="general" /><TypeButton type="comment" target="general" /></div>
    </div>
  );
}
export function InHouse() {
  const { s, lab } = useApp();
  if (!isStaff(s)) return <NotFound />;
  lastList = '/inhouse';
  const sts = s.stations.filter(x => x.staffOnly);
  const items = lab.stock().filter(i => i.stationIds.some(x => sts.some(st => st.id === x))).sort(lab.rowOrder);
  return (
    <div className="r-wide">
      <Back href="/" label="All stations" />
      <h1>In-House tools and consumables</h1>
      <p className="k-lead">Staff only. {items.length ? 'Tap one to report on it.' : 'Nothing is listed at an In-House station yet.'}</p>
      <div className="r-cards r-cards--stock">{items.map(i => <StockCard key={i.id} it={i} />)}</div>
    </div>
  );
}

// ---------- storage locations ----------
function PlaceHead({ id, big }: { id: string; big?: boolean }) {
  const { s, lab } = useApp(), p = lab.location(id)!;
  return (
    <div className="r-placehead">
      <PhotoSpot target={'place:' + p.id} label={p.name} cls={'r-photo--circle r-photo--place' + (big ? ' r-photo--big' : '')} canSet={canSetPhoto(s)}
        onSet={async d => { await api.setPhoto('place:' + p.id, d); }} />
      <div className="r-placehead-text">
        {big ? <h1>{p.name}</h1> : <h2><a className="r-plain" href={'#/p/' + encodeURIComponent(p.id)}>{p.name}</a></h2>}
        <p className="r-flat r-place-sub">{['Storage location', p.room ? 'Room: ' + p.room : ''].filter(Boolean).join(' · ')}</p>
        {p.description ? <p className="r-flat r-place-desc">{p.description}</p> : isStaff(s) ? <p className="r-flat k-muted r-place-desc">No description yet.</p> : null}
      </div>
    </div>
  );
}
export function Places() {
  const { s, lab } = useApp();
  lastList = '/places';
  return (
    <div className="r-wide">
      <Back href="/" label="All stations" />
      <h1>Storage locations</h1>
      <p className="k-lead">Where things are kept. Slide a row sideways to see everything stored there; tap one to report on it.</p>
      {s.locations.map(p => {
        const items = lab.itemsAtPlace(p.id).filter(i => i.level !== 'equipment');
        return <section key={p.id} className="r-home-panel r-panel r-catrow r-placerow" id={'place-' + p.id}>
          <div className="r-home-head"><PlaceHead id={p.id} /><p>{count(items.length, 'item')}</p></div>
          {items.length ? <Slider label={p.name}>{items.map(i => <StockCard key={i.id} it={i} />)}</Slider> : <p className="r-place-empty">Nothing is listed here yet.</p>}
        </section>;
      })}
    </div>
  );
}
export function Place({ id }: { id: string }) {
  const { lab } = useApp(), p = lab.location(id);
  if (!p) return <NotFound />;
  lastList = '/p/' + encodeURIComponent(id);
  const items = lab.itemsAtPlace(p.id).filter(i => i.level !== 'equipment');
  return (
    <div className="r-wide">
      <Back href="/places" label="Storage locations" />
      <PlaceHead id={p.id} big />
      {lab.notesOn('place:' + p.id).map(n => <p key={n.id} className="k-banner">{n.text}</p>)}
      {items.length ? <div className="r-cards r-cards--stock">{items.map(i => <StockCard key={i.id} it={i} />)}</div> : <p>Nothing is listed here yet.</p>}
      <h2 className="r-subhead">Something not listed?</h2>
      <div className="k-row"><TypeButton type="request" target="general" /><TypeButton type="comment" target="general" /></div>
    </div>
  );
}

// ---------- reporting ----------
function TypeButton({ type, target, big }: { type: string; target: string; big?: boolean }) {
  const { s, lab } = useApp(), T = s.reportTypes[type];
  if (!T) return null;
  const it = lab.item(target), rule = it && (it.levels as Record<string, string>)[type];
  const help = rule ? (STATUS_LABEL[type] || T.short) + ' means: ' + rule : '';
  const cls = (big ? 'k-btn r-typebtn' : 'k-btn k-btn--secondary') + (type === 'incident' ? ' k-btn--danger' : '');
  return <button type="button" className={cls} onClick={() => go('/new/' + type + '/' + encodeURIComponent(target))}>
    {big ? <><span className="r-typebtn-label">{T.label}</span>{help && <small>{help}</small>}</> : T.label}</button>;
}

// The report window for a tool / consumable / attachment: what it is, how it's counted, what's already reported, then the choices.
export function ReportChooser({ it, onClose }: { it: Item; onClose: () => void }) {
  const { s, lab } = useApp(), [count, setCount] = useState(false);
  const stations = it.stationIds.map(x => lab.station(x)?.name).filter(Boolean).join(', ');
  const places = it.locationIds.map(x => lab.location(x)?.name).filter(Boolean).join(', ');
  const notes = lab.notesOn(it.id), openR = lab.publicOpenFor(it.id), sds = lab.msdsOf(it);
  const machines = it.kind === 'attachment' ? it.linkedTo.map(lab.item).filter((x): x is Item => !!x) : [];
  if (count) return <CountIt it={it} onClose={() => { setCount(false); onClose(); }} />;
  return (
    <Modal onClose={onClose} cls="r-chooser" label={it.name}>
      <div className="r-chooser-head">
        <div><h2 id="rc-title">{it.name}</h2>
          {it.altNames.length > 0 && <p className="k-muted r-flat">{it.altNames.join(', ')}</p>}
          <p className="r-flat">{[KIND_LABEL[it.kind], it.size, stations, places ? 'Kept at: ' + places : ''].filter(Boolean).join(' · ')}</p>
          {it.view.line && <p className="r-flat"><strong>{it.view.line}</strong></p>}
        </div>
        <LevelSquare level={it.view.level} />
      </div>
      {it.state.damaged && <p><Chip status="damaged" /> One is reported damaged.</p>}
      {it.view.flags.length > 0 && <p className="k-banner">{it.view.flags.join(' · ')}</p>}
      {(it.levels.excess || it.levels.sufficient || it.levels.low) && <p className="r-levels"><strong>How we count it: </strong><Rules it={it} /></p>}
      {machines.length > 0 && <div className="r-chooser-sec"><h3>Fits</h3>
        <p className="r-flat">{machines.map((m, i) => <React.Fragment key={m.id}>{i ? ' · ' : ''}<a href={'#/i/' + m.id}>{m.name}</a> <Chip status={it.state.attachments[m.id] || 'present'} /></React.Fragment>)}</p></div>}
      {it.kind === 'material' && it.safeFor.length > 0 && <div className="r-chooser-sec"><h3>Safe for</h3><p className="r-flat">{it.safeFor.map(x => lab.station(x)?.name).filter(Boolean).join(', ')}</p></div>}
      {notes.length > 0 && <div className="r-chooser-sec"><h3>Announcements</h3>{notes.map(n => <p key={n.id} className="r-stock-ann r-flat"><em>{n.text}</em></p>)}</div>}
      {openR.length > 0 && <div className="r-chooser-sec"><h3>Already reported</h3>
        {openR.map(r => <p key={r.id} className="r-flat"><strong>{s.reportTypes[r.type]?.short}: </strong>{r.summary || s.reportTypes[r.type]?.label}<small className="k-muted"> · {ago(r.ts)}</small></p>)}</div>}
      {it.useLinks.length > 0 && <div className="r-chooser-sec"><h3>How to use it</h3><UseLinks it={it} /></div>}
      {sds.length > 0 && <div className="r-chooser-sec"><h3>Safety data (MSDS)</h3>
        <ul className="r-flat r-msds-links">{sds.map(sd => <li key={sd.id}><SdLink sd={sd} label={sd.name + ' ›'} /></li>)}</ul></div>}
      <h3 id="r-report-types">What would you like to tell us?</h3>
      <div className="r-types">{lab.typesFor(it).map(t => <TypeButton key={t} type={t} target={it.id} big />)}</div>
      {isStaff(s) && (['counted', 'set', 'attachment'].includes(it.kind)
        ? <div className="r-chooser-sec r-staffbox"><h3>Staff</h3><button type="button" className="k-btn" onClick={() => setCount(true)}>Count it</button><StaffItemTools it={it} /></div>
        : <div className="r-chooser-sec r-staffbox"><h3>Staff: set the level</h3><StatusButtons it={it} /><StaffItemTools it={it} /></div>)}
      {lab.expiryState(it) && lab.expiryState(it)!.state !== 'ok' && <p className={'k-banner' + (lab.expiryState(it)!.state === 'expired' ? ' k-banner--bad' : '')}>
        {lab.expiryState(it)!.state === 'expired' ? 'Past its expiry date (' + it.expires + ').' : 'Expires ' + it.expires + '.'}</p>}
      <div className="k-row"><button type="button" className="k-btn k-btn--secondary" onClick={onClose}>Cancel</button></div>
    </Modal>
  );
}

const QUICK = ['missing', 'damaged', 'low', 'out', 'pieces'];
const ID_HELP = 'Please enter your ID number (3 to 32 letters or digits), or sign in.';
// Who is reporting: signed-in people by their account; the podium / not signed in by an ID number, or a recent card swipe.
function WhoBlock({ rid, setRid }: { rid: string; setRid: (v: string) => void }) {
  const { s } = useApp(), sw = swipeActive();
  if (!s.me.needsId) return <p className="k-muted r-asme">Reporting as <strong>{s.me.email || 'podium staff (' + s.me.initials + ')'}</strong>. Staff use it only to follow up with you.</p>;
  if (sw) return <p className="k-banner r-asme">Reporting as <strong>{sw.name}</strong> (you swiped your card).</p>;
  return <div className="k-field"><label htmlFor="f-id">Your Wesleyan ID number</label>
    <input className="k-input" id="f-id" autoComplete="off" maxLength={32} spellCheck={false} value={rid} onChange={e => setRid(e.target.value)} />
    <span className="k-hint">{s.me.isPodium ? 'Or swipe your lab card.' : <>Or <a href="#/signin">sign in</a> with your Wesleyan account.</>}</span></div>;
}   // summary optional: the type says it all
export function ReportForm({ type, target, commonId }: { type: string; target: string; commonId?: string }) {
  const { s, lab, reload } = useApp();
  const T = s.reportTypes[type];
  const [summary, setSummary] = useState(''), [details, setDetails] = useState(''), [anon, setAnon] = useState(false);
  const [pieces, setPieces] = useState<string[]>([]), [photo, setPhoto] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const [rid, setRid] = useState('');
  const cr = commonId ? lab.common(commonId) : null;
  let it: Item | null = null, stationId: string | null = null;
  if (target.startsWith('station:')) stationId = target.slice(8);
  else if (target !== 'general') it = lab.item(target);
  if (!T || (target !== 'general' && !it && !(stationId && lab.station(stationId))) || !lab.typesFor(it).includes(type) || (commonId && !cr)) return <NotFound />;
  const flagged = cr && cr.on === 'station' ? cr.itemIds.map(lab.item).filter(Boolean) as Item[] : [];
  const sw = swipeActive();
  const where = it ? it.name : stationId ? lab.station(stationId)!.name + ' (station)' : 'General';
  const back = it ? (it.kind === 'machine' ? '/i/' + it.id : lastList) : stationId ? '/s/' + stationId : '/';
  const quick = QUICK.includes(type) || !!cr, rule = it && (it.levels as Record<string, string>)[type];
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    if (!quick && !summary.trim() && !details.trim()) { setErr('Please say briefly what is going on.'); return; }
    if (type === 'pieces' && !pieces.length) { setErr('Tick the pieces that are missing.'); return; }
    if (s.me.needsId && !sw && !/^[A-Za-z0-9-]{3,32}$/.test(rid.trim())) { setErr(ID_HELP); return; }
    setBusy(true);
    try {
      const r = await api.report({ type, itemId: it?.id, stationId, summary: summary.trim() || (quick && type !== 'pieces' && !cr ? T.label : ''), details, photo: photo || undefined,
        anonymous: anon, pieces, commonId: cr?.id, reporterId: s.me.needsId && !sw ? rid.trim() : undefined, swipe: sw ? sw.id : undefined });
      await reload(); go('/thanks/' + r.ref);
    } catch (ex) { setErr((ex as Error).message); setBusy(false); }
  }
  return (
    <form className="r-form" onSubmit={submit} noValidate>
      <Back href={back} label={it && it.kind !== 'machine' ? 'Back to the list' : where} />
      <h1>{cr ? cr.label : T.label}</h1>
      <p className="k-lead">About: <strong>{where}</strong></p>
      {cr?.hint && <p className="k-muted">{cr.hint}</p>}
      {flagged.length > 0 && <p className="k-banner">Sending this marks {flagged.length === 1 ? flagged[0].name : 'these machines'} as Reported until staff check
        {flagged.length === 1 ? ' it' : ' them'}{flagged.length > 1 ? ': ' + flagged.map(x => x.name).join(', ') : ''}.</p>}
      {rule && <p className="k-banner">{STATUS_LABEL[type]} means: {rule}</p>}
      {type === 'incident' && <p className="k-banner k-banner--bad">Call 911 for a life-threatening emergency, or Wesleyan Public Safety at <a href="tel:8606853333">860-685-3333</a> (x3333 on a campus phone). Then tell a staff member.</p>}
      {type === 'pieces' && it && <fieldset className="k-field r-pieces"><legend>Which pieces are missing?</legend>
        {it.pieces.map(p => <label key={p} className="k-check"><input type="checkbox" checked={pieces.includes(p)}
          onChange={e => setPieces(e.target.checked ? [...pieces, p] : pieces.filter(x => x !== p))} />{p}</label>)}</fieldset>}
      <div className="k-field"><label htmlFor="f-summary">{quick ? 'Anything to add? (optional)' : 'What is going on?'}</label>
        <input className="k-input" id="f-summary" maxLength={120} autoComplete="off" value={summary} onChange={e => setSummary(e.target.value)} /></div>
      <div className="k-field"><label htmlFor="f-details">More details (optional)</label>
        <textarea className="k-input" id="f-details" maxLength={2000} value={details} onChange={e => setDetails(e.target.value)} /></div>
      <div className="k-field"><label>Photo (optional)</label>
        <label className="k-btn k-btn--secondary" htmlFor="f-photo">📷 Take or choose a photo</label>
        <input type="file" accept="image/*" capture="environment" className="r-hidden" id="f-photo"
          onChange={async e => { const f = e.target.files?.[0]; if (!f) return; try { setPhoto(await shrinkPhoto(f)); } catch { setErr('That photo could not be used.'); } }} />
        {photo && <div className="r-photo-preview"><img className="k-photo" src={photo} alt="Your photo" />
          <button className="k-link" type="button" onClick={() => setPhoto('')}>Remove photo</button></div>}
      </div>
      <WhoBlock rid={rid} setRid={setRid} />
      <label className="k-check"><input type="checkbox" checked={anon} onChange={e => setAnon(e.target.checked)} />Hide my identity</label>
      <p className="k-hint r-anonhint">If checked, staff see "Anonymous" instead of your {s.me.needsId ? 'ID' : 'name'}. It is still kept on file; only an Admin can look it up, and every look is recorded.</p>
      <Err msg={err} />
      <div className="k-row"><button className="k-btn" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
        <a className="k-btn k-btn--secondary" href={'#' + back}>Cancel</a></div>
    </form>
  );
}
export function Thanks({ refCode }: { refCode: string }) {
  const { s } = useApp(), [left, setLeft] = useState(20);
  useEffect(() => {
    if (!s.me.isPodium) return;
    const t = setInterval(() => setLeft(x => { if (x <= 1) { clearInterval(t); go('/'); } return x - 1; }), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="r-thanks">
      <div className="r-thanks-mark" aria-hidden="true">✓</div>
      <h1>Thank you!</h1>
      <p className="k-lead">Your report was saved. Reference: <strong className="r-ref">{refCode}</strong></p>
      {s.me.isPodium && <p className="k-muted">This screen closes in {left} seconds.</p>}
      <div className="k-row"><a className="k-btn" href="#/">Done</a><a className="k-btn k-btn--secondary" href={'#' + lastList}>Back to the list</a></div>
    </div>
  );
}

// ---------- incident report ----------
const INCIDENT_KINDS = ['Injury', 'Near miss (no one hurt)', 'Damage to equipment or the space', 'Fire, smoke or burning', 'Other'];
const INCIDENT_HURT = ['Yes', 'No', 'Not sure'], INCIDENT_FIRSTAID = ['Yes', 'No', 'Not needed'];
const INCIDENT_CARE = ['None', 'Went to Davison Health Center', 'Public Safety called', '911 called'];
// (outside the form, so inputs keep their focus while typing)
const Field = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) =>
  <div className="k-field"><label>{label}</label>{children}{hint && <span className="k-hint">{hint}</span>}</div>;
export function IncidentForm({ from }: { from: string }) {
  const { s, lab, reload } = useApp();
  const fixedItem = from.startsWith('i/') ? lab.item(from.slice(2)) : null;
  const fixedStation = from.startsWith('s/') ? lab.station(from.slice(2)) : fixedItem ? lab.station(fixedItem.stationIds[0]) : null;
  const pad = (n: number) => String(n).padStart(2, '0'), d = new Date();
  const [a, setA] = useState({ when: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()),
    stations: [] as string[], notAtStation: false, machines: fixedItem ? [fixedItem.name] : [] as string[], kind: '', hurt: '', who: '', injury: '', firstAid: '', care: '',
    what: '', witnesses: '', after: '' });
  const [rid, setRid] = useState(''), [anon, setAnon] = useState(false), [photo, setPhoto] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  if ((from.startsWith('s/') && !fixedStation) || (from.startsWith('i/') && !fixedItem)) return <NotFound />;
  const set = (k: string, v: unknown) => setA({ ...a, [k]: v });
  const stationIds = fixedStation ? [fixedStation.id] : a.stations;
  const machines = stationIds.flatMap(id => lab.itemsAtStation(id).filter(i => i.kind === 'machine'));
  const back = fixedItem ? '/i/' + fixedItem.id : fixedStation ? '/s/' + fixedStation.id : '/';
  const radios = (k: string, opts: string[]) => <div className="r-radios" role="radiogroup">{opts.map((o, i) => <label key={o} className="k-check">
    <input type="radio" name={'in-' + k} id={'in-' + k + '-' + i} checked={(a as any)[k] === o} onChange={() => set(k, o)} />{o}</label>)}</div>;
  const sw = swipeActive();
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    if (!fixedStation && !a.stations.length && !a.notAtStation) return setErr('Which station was in use? Tick one or more, or "Not at a station".');
    if (!a.kind) return setErr('Choose what kind of incident it was.');
    if (!a.hurt) return setErr('Say whether anyone was hurt.');
    if (!a.what.trim()) return setErr('Please describe what happened.');
    if (s.me.needsId && !sw && !/^[A-Za-z0-9-]{3,32}$/.test(rid.trim())) return setErr(ID_HELP);
    const names = stationIds.map(x => lab.station(x)?.name).filter(Boolean);
    const lines: [string, string][] = [['When', a.when.replace('T', ' ')], ['Stations in use', names.join(', ') || 'Not at a station'], ['Machines involved', a.machines.join(', ')],
      ['What kind of incident', a.kind], ['Was anyone hurt', a.hurt]];
    if (a.hurt === 'Yes') lines.push(['Who was hurt', a.who], ['Injury', a.injury], ['First aid given', a.firstAid], ['Further care', a.care]);
    lines.push(['What happened', a.what], ['Who else was there', a.witnesses], ['What was done afterward', a.after]);
    setBusy(true);
    try {
      const r = await api.report({ type: 'incident', stationIds, summary: (a.kind + (a.hurt === 'Yes' ? ' (someone hurt)' : '') + ': ' + a.what).slice(0, 120),
        details: lines.filter(x => x[1]).map(x => x[0] + ': ' + x[1]).join('\n'), photo: photo || undefined, anonymous: anon,
        reporterId: s.me.needsId && !sw ? rid.trim() : undefined, swipe: sw ? sw.id : undefined });
      await reload(); go('/thanks/' + r.ref);
    } catch (ex) { setErr((ex as Error).message); setBusy(false); }
  }
  return (
    <form className="r-form r-incident" onSubmit={submit} noValidate>
      <Back href={back} label={fixedItem ? fixedItem.name : fixedStation ? fixedStation.name : 'All stations'} />
      <h1>Incident report</h1>
      <div className="k-banner k-banner--bad"><strong>If anyone is hurt or in danger, get help first. </strong>
        Call 911 for a life-threatening emergency, or Wesleyan Public Safety at <a href="tel:8606853333">860-685-3333</a> (x3333 on a campus phone). Then tell a staff member.</div>
      {fixedStation ? <p className="k-lead">Station: <strong>{fixedStation.name}</strong></p> :
        <Field label="Which station was in use at the time? (tick all that apply)"><div className="r-stationpick">
          {s.stations.filter(x => !x.general).map(st => <label key={st.id} className="k-check"><input type="checkbox" checked={a.stations.includes(st.id)}
            onChange={e => set('stations', e.target.checked ? [...a.stations, st.id] : a.stations.filter(x => x !== st.id))} />{st.name}</label>)}
          <label className="k-check"><input type="checkbox" id="in-st-none" checked={a.notAtStation} onChange={e => set('notAtStation', e.target.checked)} />Not at a station</label></div></Field>}
      <Field label="When did it happen?"><input className="k-input" type="datetime-local" id="in-when" value={a.when} onChange={e => set('when', e.target.value)} /></Field>
      <Field label="Machine(s) involved (optional)"><div className="r-stationpick">{machines.length ? machines.map(m => <label key={m.id} className="k-check">
        <input type="checkbox" checked={a.machines.includes(m.name)} onChange={e => set('machines', e.target.checked ? [...a.machines, m.name] : a.machines.filter(x => x !== m.name))} />{m.name}</label>)
        : <span className="k-muted">{stationIds.length ? 'No machines listed for this station.' : 'Choose a station above to list its machines.'}</span>}</div></Field>
      <Field label="What kind of incident?">{radios('kind', INCIDENT_KINDS)}</Field>
      <Field label="Was anyone hurt?">{radios('hurt', INCIDENT_HURT)}</Field>
      {a.hurt === 'Yes' && <div className="k-stack r-hurt">
        <Field label="Who was hurt? (name, optional)"><input className="k-input" id="in-who" maxLength={100} value={a.who} onChange={e => set('who', e.target.value)} /></Field>
        <Field label="What was the injury?"><input className="k-input" id="in-injury" maxLength={200} placeholder="e.g. small cut on left hand, minor burn" value={a.injury} onChange={e => set('injury', e.target.value)} /></Field>
        <Field label="Was first aid given?">{radios('firstAid', INCIDENT_FIRSTAID)}</Field>
        <Field label="Any further care?">{radios('care', INCIDENT_CARE)}</Field></div>}
      <Field label="What happened?"><textarea className="k-input" id="in-what" maxLength={1500} rows={5} placeholder="What were you doing, and what happened?" value={a.what} onChange={e => set('what', e.target.value)} /></Field>
      <Field label="Who else was there? (optional)" hint="Names of anyone who saw it or was involved."><input className="k-input" id="in-witnesses" maxLength={200} value={a.witnesses} onChange={e => set('witnesses', e.target.value)} /></Field>
      <Field label="What was done afterward? (optional)"><textarea className="k-input" id="in-after" maxLength={500} rows={2} placeholder="e.g. machine turned off, area cleaned up, staff told" value={a.after} onChange={e => set('after', e.target.value)} /></Field>
      <div className="k-field"><label>Photo (optional)</label><label className="k-btn k-btn--secondary" htmlFor="in-photo">📷 Take or choose a photo</label>
        <input type="file" accept="image/*" capture="environment" className="r-hidden" id="in-photo"
          onChange={async e => { const f = e.target.files?.[0]; if (!f) return; try { setPhoto(await shrinkPhoto(f)); } catch { setErr('That photo could not be used.'); } }} />
        {photo && <div className="r-photo-preview"><img className="k-photo" src={photo} alt="Your photo" /><button className="k-link" type="button" onClick={() => setPhoto('')}>Remove photo</button></div>}</div>
      <WhoBlock rid={rid} setRid={setRid} />
      <label className="k-check"><input type="checkbox" id="in-anon" checked={anon} onChange={e => setAnon(e.target.checked)} />Hide my identity</label>
      <p className="k-hint r-anonhint">If checked, staff see "Anonymous" instead of your {s.me.needsId ? 'ID' : 'name'}. It is still kept on file; only an Admin can look it up, and every look is recorded.</p>
      <Err msg={err} />
      <div className="k-row"><button className="k-btn k-btn--danger" type="submit" id="in-send" disabled={busy}>Send incident report</button><a className="k-btn k-btn--secondary" href={'#' + back}>Cancel</a></div>
    </form>
  );
}

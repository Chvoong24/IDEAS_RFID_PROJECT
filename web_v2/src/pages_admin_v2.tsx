// Admin pages (new in v2: SQLite is the source, so the lists are edited here instead of in the Asset List sheet).
// Admins signed in with their own Google account only (not the podium PIN).
import React, { useEffect, useState } from 'react';
import type { Item, Kind } from './types_v2';
import { api } from './api_v2';
import { KIND_LABEL, LEVEL_LABEL, isAdmin } from './domain_v2';
import { Err, Modal, NotFound, useApp } from './ui_v2';
import { StaffNav, itemInput } from './pages_staff_v2';

const TABS = [['items', 'Items'], ['stations', 'Stations'], ['categories', 'Use-categories'], ['locations', 'Storage locations'],
  ['msds', 'MSDS'], ['badges', 'Badges'], ['workshops', 'Workshops'], ['maintenance_tasks', 'Maintenance'], ['common_reports', 'Common reports'],
  ['courses', 'Courses'], ['semesters', 'Semesters'], ['schedule', 'Schedule'], ['users', 'People'], ['podium', 'Podium'], ['retired', 'Retired']] as const;
type ListTable = 'stations' | 'categories' | 'locations' | 'msds' | 'badges' | 'workshops' | 'maintenance_tasks' | 'common_reports' | 'courses' | 'semesters' | 'schedule';
const KINDS_BY_LEVEL: Record<string, Kind[]> = { equipment: ['machine'], tool: ['counted', 'attachment', 'set', 'collection'], consumable: ['supply', 'material'] };
const KIND_HELP: Record<Kind, string> = {
  machine: 'A machine with its own card and status.',
  attachment: 'Goes on a machine (chuck, lens, nozzle). Shown on the machine and as its own card.',
  counted: 'Several identical tools. Staff count how many are in service, in storage, missing or broken.',
  set: 'One kit with named pieces (a socket set). Reports tick the missing pieces.',
  collection: 'A bin of similar small things (drill bits). Low / Out like a supply.',
  supply: 'Used up and re-bought (glue, sandpaper). Excess / Sufficient / Low / Out.',
  material: 'Stock in sizes (1/8" acrylic). One row per size, grouped by family, with the stations it is safe for.',
};

export function Admin({ tab }: { tab: string }) {
  const { s } = useApp();
  if (!isAdmin(s)) return <NotFound />;
  const t = TABS.some(x => x[0] === tab) ? tab : 'items';
  return (
    <div className="r-wide r-admin">
      <StaffNav />
      <h1>Admin</h1>
      <nav className="k-tabs" aria-label="Admin sections">{TABS.map(([k, l]) =>
        <a key={k} className="k-tab" aria-current={t === k ? 'page' : undefined} href={'#/admin/' + k}>{l}</a>)}</nav>
      {t === 'items' && <ItemsAdmin />}
      {t in LIST_FIELDS && <ListAdmin key={t} table={t as ListTable} />}
      {t === 'users' && <UsersAdmin />}
      {t === 'podium' && <><PinAdmin /><PodiumAdmin /><SettingsAdmin /></>}
      {t === 'retired' && <RetiredAdmin />}
    </div>
  );
}

// ---------- items ----------
function ItemsAdmin() {
  const { s, lab } = useApp(), [q, setQ] = useState(''), [level, setLevel] = useState('equipment'), [edit, setEdit] = useState<Item | 'new' | null>(null);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = s.items.filter(i => i.level === level && words.every(w => [i.id, i.name, KIND_LABEL[i.kind], ...i.altNames].join(' ').toLowerCase().includes(w))).sort(lab.rowOrder);
  return <>
    <div className="k-row r-adminbar">
      <div className="k-tabs" role="tablist">{Object.entries(LEVEL_LABEL).map(([k, l]) =>
        <button key={k} type="button" role="tab" aria-selected={level === k} className="k-tab" onClick={() => setLevel(k)}>{l}</button>)}</div>
      <input className="k-input" type="search" placeholder="Search" aria-label="Search items" value={q} onChange={e => setQ(e.target.value)} />
      <button type="button" className="k-btn" onClick={() => setEdit('new')}>+ New {LEVEL_LABEL[level as keyof typeof LEVEL_LABEL].toLowerCase()}</button>
    </div>
    <table className="k-table r-admintable">
      <thead><tr><th>ID</th><th>Name</th><th>Kind</th><th>Stations</th><th>Kept at</th></tr></thead>
      <tbody>{list.map(i => <tr key={i.id} className="r-rowlink" onClick={() => setEdit(i)}>
        <td>{i.id}</td><td><button type="button" className="r-plain k-link">{i.name}</button></td><td>{KIND_LABEL[i.kind]}</td>
        <td>{i.stationIds.map(x => lab.station(x)?.name).join(', ')}</td><td>{i.locationIds.map(x => lab.location(x)?.name).join(', ') || i.currentLocation}</td></tr>)}</tbody>
    </table>
    {edit && <ItemEditor it={edit === 'new' ? null : edit} level={level} onClose={() => setEdit(null)} />}
  </>;
}

const lines = (v: string) => v.split('\n').map(x => x.trim()).filter(Boolean);
function Multi({ label, options, value, onChange }: { label: string; options: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="k-field r-multi"><legend>{label}</legend>
      <div className="r-multi-list">{options.map(o => <label key={o.id} className="k-check">
        <input type="checkbox" checked={value.includes(o.id)} onChange={e => onChange(e.target.checked ? [...value, o.id] : value.filter(x => x !== o.id))} />{o.name}</label>)}</div>
    </fieldset>
  );
}
function ItemEditor({ it, level, onClose }: { it: Item | null; level: string; onClose: () => void }) {
  const { s, lab, reload, toast } = useApp();
  const blank = { id: undefined, kind: KINDS_BY_LEVEL[level][0], name: '', brand: '', model: '', commonName: '', currentLocation: '', notes: '', purchaseLink: '',
    materialFamily: '', size: '', expires: '', stationCentered: false, altNames: [], useLinks: [], levels: { excess: '', sufficient: '', low: '' },
    needed: null, owned: null, pieces: [], stationIds: [], categoryIds: [], locationIds: [], linkedTo: [], safeFor: [], msds: [] };
  const [f, setF] = useState<any>(it ? itemInput(it) : blank), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setF({ ...f, [k]: v });
  const lv = it ? it.level : level, kind: Kind = f.kind;
  const stations = s.stations.map(x => ({ id: x.id, name: x.name })), machines = s.items.filter(x => x.kind === 'machine').map(x => ({ id: x.id, name: x.name }));
  const text = (k: string, label: string, o: { hint?: string; type?: string } = {}) => (
    <div className="k-field"><label htmlFor={'ie-' + k}>{label}</label>
      <input className="k-input" id={'ie-' + k} type={o.type || 'text'} value={f[k] ?? ''} onChange={e => set(k, e.target.value)} />
      {o.hint && <p className="k-hint">{o.hint}</p>}</div>);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { const r = await api.saveItem(f); await reload(); toast('Saved ' + (f.name || r.id) + '.'); onClose(); }
    catch (ex) { setErr((ex as Error).message); setBusy(false); }
  };
  return (
    <Modal onClose={onClose} cls="r-editor" label="Item">
      <form className="k-stack" onSubmit={save}>
        <h2>{it ? it.id + ' · ' + it.name : 'New ' + LEVEL_LABEL[lv as keyof typeof LEVEL_LABEL].toLowerCase()}</h2>
        <div className="k-field"><label htmlFor="ie-kind">Kind</label>
          <select className="k-input" id="ie-kind" value={kind} onChange={e => set('kind', e.target.value)}>
            {KINDS_BY_LEVEL[lv].map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select>
          <p className="k-hint">{KIND_HELP[kind]}</p></div>
        {text('name', 'Name')}
        <div className="k-field"><label htmlFor="ie-alt">Other names (one per line)</label>
          <textarea className="k-input" id="ie-alt" rows={2} value={f.altNames.join('\n')} onChange={e => set('altNames', lines(e.target.value))} /></div>
        {lv === 'equipment' && <>{text('brand', 'Brand')}{text('model', 'Model')}{text('commonName', 'Common name')}
          <label className="k-check"><input type="checkbox" checked={f.stationCentered} onChange={e => set('stationCentered', e.target.checked)} />Main machine of its station (shown on the station banner)</label></>}
        {kind === 'material' && <>{text('materialFamily', 'Material family', { hint: 'e.g. Acrylic (cast). Sizes of the same family are grouped together.' })}{text('size', 'Size', { hint: 'e.g. 1/8" × 12" × 24"' })}</>}
        {kind === 'counted' && text('owned', 'How many we should have', { type: 'number' })}
        {kind === 'attachment' && text('needed', 'How many each machine needs', { type: 'number' })}
        {kind === 'set' && <div className="k-field"><label htmlFor="ie-pieces">Pieces (one per line)</label>
          <textarea className="k-input" id="ie-pieces" rows={4} value={f.pieces.join('\n')} onChange={e => set('pieces', lines(e.target.value))} /></div>}
        {['supply', 'material', 'collection'].includes(kind) && <fieldset className="k-field"><legend>How we count it</legend>
          {(['excess', 'sufficient', 'low'] as const).map(k => <div key={k} className="k-field"><label htmlFor={'ie-lv-' + k}>{k[0].toUpperCase() + k.slice(1)} when</label>
            <input className="k-input" id={'ie-lv-' + k} value={f.levels[k]} onChange={e => set('levels', { ...f.levels, [k]: e.target.value })} /></div>)}</fieldset>}
        {lv === 'consumable' && text('expires', 'Expires', { hint: 'A date (YYYY-MM-DD), N/A, or empty.' })}
        <Multi label="Stations" options={stations} value={f.stationIds} onChange={v => set('stationIds', v)} />
        {lv !== 'equipment' && <Multi label="Use-categories" options={s.categories} value={f.categoryIds} onChange={v => set('categoryIds', v)} />}
        <Multi label="Storage locations" options={s.locations} value={f.locationIds} onChange={v => set('locationIds', v)} />
        {lv === 'equipment' && text('currentLocation', 'Where it sits (free text)')}
        {(kind === 'attachment' || lv === 'equipment') && <Multi label={kind === 'attachment' ? 'Fits these machines' : 'Supports these machines (chillers, pumps…)'}
          options={machines.filter(m => m.id !== it?.id)} value={f.linkedTo} onChange={v => set('linkedTo', v)} />}
        {kind === 'material' && <Multi label="Safe for (stations)" options={stations} value={f.safeFor} onChange={v => set('safeFor', v)} />}
        <Multi label="Safety data sheets (MSDS)" options={s.msds.map(x => ({ id: x.id, name: x.id + ' · ' + x.name }))} value={f.msds} onChange={v => set('msds', v)} />
        <div className="k-field"><label htmlFor="ie-use">How-to links (one https:// link per line)</label>
          <textarea className="k-input" id="ie-use" rows={2} value={f.useLinks.join('\n')} onChange={e => set('useLinks', lines(e.target.value))} /></div>
        {text('purchaseLink', 'Purchase link (staff only)')}
        <div className="k-field"><label htmlFor="ie-notes">Staff notes</label>
          <textarea className="k-input" id="ie-notes" rows={2} value={f.notes} onChange={e => set('notes', e.target.value)} /></div>
        <Err msg={err} />
        <div className="k-row">
          <button className="k-btn" type="submit" disabled={busy}>Save</button>
          {it && <button type="button" className="k-btn k-btn--danger" onClick={async () => {
            if (!confirm('Retire ' + it.name + '? It disappears from the app; its reports stay.')) return;
            try { await api.retire('items', it.id); await reload(); toast(it.name + ' retired.'); onClose(); } catch (ex) { setErr((ex as Error).message); } }}>Retire</button>}
          <button type="button" className="k-btn k-btn--secondary" onClick={onClose}>Cancel</button>
        </div>
        {it && lab.publicOpenFor(it.id).length > 0 && <p className="k-hint">{lab.publicOpenFor(it.id).length} open report(s) on this item.</p>}
      </form>
    </Modal>
  );
}

// ---------- stations / use-categories / locations / MSDS ----------
type Field = { k: string; label: string; type?: 'text' | 'number' | 'check' | 'color' | 'date' | 'lines' | 'long' | 'station' | 'stations' | 'machines' | 'badge' | 'badges' | 'select';
  hint?: string; options?: [string, string][]; show?: (r: Record<string, any>) => string };
const LIST_FIELDS: Record<string, Field[]> = {
  stations: [{ k: 'name', label: 'Name' }, { k: 'order', label: 'Home page order', type: 'number', hint: 'Empty = not on the home page.' },
    { k: 'symbol', label: 'Symbol file', hint: 'A file in Branding + Graphics/Station Symbols, e.g. Equipment - Laser Cutter.png' },
    { k: 'color', label: 'Colour', type: 'color' }, { k: 'bannerColor', label: 'Banner colour (optional)', type: 'color' },
    { k: 'staffOnly', label: 'Staff only (In-House)', type: 'check' }, { k: 'general', label: 'General (items with no station go here)', type: 'check' }],
  categories: [{ k: 'name', label: 'Name' }, { k: 'order', label: 'Order', type: 'number' },
    { k: 'symbol', label: 'Symbol file', hint: 'A file in Branding + Graphics/Tool Symbols/Logos' }, { k: 'color', label: 'Colour', type: 'color' }],
  locations: [{ k: 'name', label: 'Name' }, { k: 'room', label: 'Room' }, { k: 'description', label: 'Description' }, { k: 'order', label: 'Order', type: 'number' }],
  msds: [{ k: 'name', label: 'Name' }, { k: 'manufacturer', label: 'Manufacturer' },
    { k: 'file', label: 'PDF file name', hint: 'A PDF in the MSDS folder on the Pi, e.g. Resin (Clear V5).pdf' },
    { k: 'link', label: 'Or a link', hint: 'https:// (used when there is no PDF file)' }, { k: 'notes', label: 'Notes' }],
  badges: [{ k: 'name', label: 'Badge' }, { k: 'tier', label: 'Tier', type: 'select', options: [['', 'Orientation'], ['0', 'Tier 0'], ['1', 'Tier 1'], ['2', 'Tier 2']], show: r => r.tier == null ? 'Orientation' : 'Tier ' + r.tier },
    { k: 'stationIds', label: 'Stations', type: 'stations' }, { k: 'itemIds', label: 'Machines (none ticked = every machine at its stations)', type: 'machines' },
    { k: 'useAlone', label: 'Holders may use these machines on their own', type: 'check' }, { k: 'requires', label: 'Requires', type: 'badges' },
    { k: 'expires', label: 'Expires', hint: 'Blank = never; "12 months", "2 years" or "Graduation".', show: r => r.expires === 'graduation' ? 'Graduation' : r.expires ? parseInt(r.expires, 10) + ' months' : '' },
    { k: 'image', label: 'Image file', hint: 'A file in Branding + Graphics/Badges' }, { k: 'description', label: 'Description', type: 'long' },
    { k: 'certifies', label: 'Certifies (one skill per line)', type: 'lines' }, { k: 'order', label: 'Order', type: 'number' }],
  workshops: [{ k: 'name', label: 'Workshop' }, { k: 'link', label: 'Calendly link', hint: 'https://calendly.com/…' }, { k: 'stationId', label: 'Station', type: 'station' },
    { k: 'itemIds', label: 'Machines', type: 'machines' }, { k: 'leadsTo', label: 'Leads to (badge)', type: 'badge' }, { k: 'requires', label: 'Requires (badge)', type: 'badge' },
    { k: 'description', label: 'Description', type: 'long' }],
  maintenance_tasks: [{ k: 'task', label: 'Task' }, { k: 'frequency', label: 'Frequency', type: 'select', options: [['continuous', 'Continuous'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['semesterly', 'Semesterly'], ['yearly', 'Yearly']] },
    { k: 'stationId', label: 'Station', type: 'station' }, { k: 'itemIds', label: 'Machines (each is its own check)', type: 'machines' },
    { k: 'assignedTo', label: 'Assigned to (names, initials or emails, one per line)', type: 'lines', hint: 'Blank = whoever Maintains its station or machine (Admin > People).' },
    { k: 'instructions', label: 'Instructions', type: 'long' }],
  common_reports: [{ k: 'label', label: 'Report' }, { k: 'hint', label: 'Hint' },
    { k: 'on', label: 'Shows on', type: 'select', options: [['machine', 'The machines (their report buttons)'], ['station', 'The station page (marks its machines Reported)']] },
    { k: 'stationId', label: 'Station', type: 'station' }, { k: 'itemIds', label: 'Machines (none ticked = every machine at the station)', type: 'machines' }, { k: 'order', label: 'Order', type: 'number' }],
  courses: [{ k: 'code', label: 'Code' }, { k: 'name', label: 'Course name' }],
  semesters: [{ k: 'name', label: 'Semester', hint: 'e.g. Fall 2026' }, { k: 'start', label: 'Start', type: 'date' }, { k: 'end', label: 'End', type: 'date' }],
  schedule: [{ k: 'day', label: 'Day(s)' }, { k: 'hours', label: 'Hours' }, { k: 'notes', label: 'Notes' }, { k: 'order', label: 'Order', type: 'number' }],
};
const ROWS: Record<string, (s: any) => any[]> = {
  badges: s => s.badges, workshops: s => s.calendly ? s.calendly.workshops : [], maintenance_tasks: s => s.maintenance ? s.maintenance.tasks : [],
  common_reports: s => s.commonReports, courses: s => s.courses, semesters: s => s.semesters, schedule: s => s.schedule,
};
function ListAdmin({ table }: { table: ListTable }) {
  const { s, lab, reload, toast } = useApp(), [edit, setEdit] = useState<Record<string, any> | null>(null);
  const rows: Record<string, any>[] = ROWS[table] ? ROWS[table](s) : s[table as 'stations'] as any;
  const fields = LIST_FIELDS[table];
  return <>
    <div className="k-row r-adminbar"><button type="button" className="k-btn" onClick={() => setEdit({})}>+ Add</button>
      {table === 'workshops' && (lab.calOn() ? <button type="button" className="k-btn k-btn--secondary" onClick={async () => {
        try { const r = await api.calRefresh(); await reload(); toast(`Calendly: ${r.types} event types, ${r.added} added, ${r.updated} updated.`); } catch (e) { toast((e as Error).message); } }}>Update from Calendly</button>
        : <span className="k-hint">Calendly is not connected on the Pi (MS_CALENDLY_TOKEN), so workshops are hidden in the app.</span>)}
      {table === 'maintenance_tasks' && !s.maintenance && <span className="k-hint">Maintenance shows for staff only.</span>}</div>
    <table className="k-table r-admintable">
      <thead><tr><th>ID</th>{fields.slice(0, 3).map(f => <th key={f.k}>{f.label}</th>)}</tr></thead>
      <tbody>{rows.map(r => <tr key={r.id} className="r-rowlink" onClick={() => setEdit(r)}><td>{r.id}</td>
        {fields.slice(0, 3).map(f => <td key={f.k}>{cellText(f, r, lab)}</td>)}</tr>)}</tbody>
    </table>
    {edit && <ListEditor table={table} row={edit} fields={fields} onClose={() => setEdit(null)} />}
  </>;
}
function cellText(f: Field, r: Record<string, any>, lab: ReturnType<typeof useApp>['lab']): string {
  const v = r[f.k];
  if (f.show) return f.show(r);
  if (f.type === 'check') return v ? 'Yes' : '';
  if (f.type === 'station') return lab.station(v)?.name || '';
  if (f.type === 'badge') return lab.badge(v)?.name || '';
  if (f.type === 'stations') return (v || []).map((x: string) => lab.station(x)?.name).join(', ');
  if (f.type === 'machines') return (v || []).map((x: string) => lab.item(x)?.name).join(', ');
  if (f.type === 'badges') return (v || []).map((x: string) => lab.badge(x)?.name).join(', ');
  if (f.type === 'select') return (f.options || []).find(o => o[0] === String(v ?? ''))?.[1] || String(v ?? '');
  return Array.isArray(v) ? v.join(', ') : String(v ?? '');
}
function FieldInput({ x, f, setF }: { x: Field; f: Record<string, any>; setF: (v: Record<string, any>) => void }) {
  const { s } = useApp(), id = 'le-' + x.k, v = f[x.k], set = (val: unknown) => setF({ ...f, [x.k]: val });
  const multi = (opts: { id: string; name: string }[]) => <Multi label={x.label} options={opts} value={v || []} onChange={set} />;
  if (x.type === 'check') return <label className="k-check"><input type="checkbox" checked={!!v} onChange={e => set(e.target.checked)} />{x.label}</label>;
  if (x.type === 'stations') return multi(s.stations);
  if (x.type === 'machines') return multi(s.items.filter(i => i.kind === 'machine' && (!f.stationId || i.stationIds.includes(f.stationId)) && (!(f.stationIds || []).length || i.stationIds.some(y => f.stationIds.includes(y)))));
  if (x.type === 'badges') return multi(s.badges.filter(b => b.id !== f.id));
  const input = x.type === 'station' || x.type === 'badge' || x.type === 'select'
    ? <select className="k-input" id={id} value={v ?? ''} onChange={e => set(e.target.value || null)}>
      {x.type !== 'select' && <option value="">(none)</option>}
      {(x.type === 'station' ? s.stations.map(o => [o.id, o.name]) : x.type === 'badge' ? s.badges.map(o => [o.id, o.name]) : x.options || []).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
    : x.type === 'long' || x.type === 'lines'
      ? <textarea className="k-input" id={id} rows={3} value={x.type === 'lines' ? (v || []).join('\n') : v ?? ''} onChange={e => set(x.type === 'lines' ? e.target.value.split('\n') : e.target.value)} />
      : <div className="k-row"><input className="k-input" id={id} type={x.type === 'number' ? 'number' : x.type === 'date' ? 'date' : 'text'} value={v ?? ''} onChange={e => set(e.target.value)} />
        {x.type === 'color' && <input type="color" aria-label={x.label + ' picker'} value={/^#[0-9a-f]{6}$/i.test(v || '') ? v : '#000000'} onChange={e => set(e.target.value)} />}</div>;
  return <div className="k-field"><label htmlFor={id}>{x.label}</label>{input}{x.hint && <p className="k-hint">{x.hint}</p>}</div>;
}
function ListEditor({ table, row, fields, onClose }: { table: string; row: Record<string, any>; fields: Field[]; onClose: () => void }) {
  const { reload, toast } = useApp(), [err, setErr] = useState('');
  const [f, setF] = useState<Record<string, any>>(() => {
    const out = { ...row };
    if (table === 'badges' && out.expires) out.expires = out.expires === 'graduation' ? 'Graduation' : parseInt(out.expires, 10) + ' months';
    if (table === 'maintenance_tasks' && !out.frequency) out.frequency = 'weekly';
    if (table === 'common_reports' && !out.on) out.on = 'machine';
    return out;
  });
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    const out = { ...f };
    fields.filter(x => x.type === 'lines').forEach(x => { out[x.k] = (out[x.k] || []).map((y: string) => y.trim()).filter(Boolean); });
    try { await api.saveList(table, out); await reload(); toast('Saved.'); onClose(); } catch (ex) { setErr((ex as Error).message); }
  };
  return (
    <Modal onClose={onClose} label="Edit">
      <form className="k-stack" onSubmit={save}>
        <h2>{row.id ? row.id + ' · ' + (row.name || row.task || row.label || row.day || '') : 'Add'}</h2>
        {fields.map(x => <FieldInput key={x.k} x={x} f={f} setF={setF} />)}
        <Err msg={err} />
        <div className="k-row">
          <button className="k-btn" type="submit">Save</button>
          {row.id && <button type="button" className="k-btn k-btn--danger" onClick={async () => {
            if (!confirm('Retire ' + (row.name || row.task || row.label || row.day || row.id) + '? It can be brought back under Admin > Retired.')) return;
            try { await api.retire(table, row.id); await reload(); toast('Retired.'); onClose(); } catch (ex) { setErr((ex as Error).message); } }}>Retire</button>}
          <button type="button" className="k-btn k-btn--secondary" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------- people ----------
function UsersAdmin() {
  const { s, lab, toast } = useApp(), [users, setUsers] = useState<Awaited<ReturnType<typeof api.users>>>([]), [err, setErr] = useState('');
  const [duties, setDuties] = useState<Awaited<ReturnType<typeof api.users>>[0] | null>(null);
  const [email, setEmail] = useState(''), [role, setRole] = useState('manager'), [initials, setInitials] = useState('');
  const load = () => api.users().then(setUsers).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  const save = async (input: Record<string, unknown>) => { setErr(''); try { await api.saveUser(input); toast('Saved.'); load(); } catch (e) { setErr((e as Error).message); } };
  const roles = s.me.role === 'owner' ? ['student', 'manager', 'admin'] : ['student', 'manager'];
  return <>
    <p className="k-hint">Everyone who signs in with a Wesleyan account is a Student. Lab managers see reports and set levels; Admins also edit the lists. Only the Owner (set on the server) makes Admins.</p>
    <form className="k-row r-adduser" onSubmit={e => { e.preventDefault(); save({ email, role, initials }).then(() => { setEmail(''); setInitials(''); }); }}>
      <input className="k-input" type="email" placeholder="name@wesleyan.edu" aria-label="Email" value={email} onChange={e => setEmail(e.target.value)} />
      <input className="k-input r-initials" placeholder="Initials" aria-label="Initials" maxLength={4} value={initials} onChange={e => setInitials(e.target.value.toUpperCase())} />
      <select className="k-input" aria-label="Role" value={role} onChange={e => setRole(e.target.value)}>{roles.map(r => <option key={r} value={r}>{r}</option>)}</select>
      <button className="k-btn" type="submit">Add / change</button>
    </form>
    <Err msg={err} />
    <table className="k-table r-admintable">
      <thead><tr><th>Email</th><th>Name</th><th>Initials</th><th>Role</th><th>Last seen</th></tr></thead>
      <tbody>{users.map(u => <tr key={u.email}><td>{u.email}</td><td>{u.name}</td><td>{u.initials}</td>
        <td>{u.role === 'owner' || u.email === s.me.email ? u.role
          : <select className="k-input" aria-label={'Role for ' + u.email} value={u.role} onChange={e => save({ email: u.email, role: e.target.value })}>
            {(roles.includes(u.role) ? roles : [u.role, ...roles]).map(r => <option key={r} value={r}>{r}</option>)}</select>}
          {u.role !== 'student' && u.email !== s.me.email && u.role !== 'owner' && <><br /><button className="k-link" onClick={() => setDuties(u)}>Trainer for / maintains</button></>}
          {(u.trainer_for.length > 0 || u.maintains.length > 0) && <><br /><small className="k-muted">{[u.trainer_for.length ? 'Trains: ' + u.trainer_for.map(x => lab.station(x)?.name).join(', ') : '',
            u.maintains.length ? 'Maintains: ' + u.maintains.map(x => lab.station(x)?.name || lab.item(x)?.name).join(', ') : ''].filter(Boolean).join(' · ')}</small></>}</td>
        <td>{u.last_seen ? new Date(u.last_seen).toLocaleDateString() : ''}</td></tr>)}</tbody>
    </table>
    {duties && <Modal onClose={() => setDuties(null)} label="Duties"><div className="k-stack"><h2>{duties.name || duties.email}</h2>
      <Multi label="Trainer for (may award these stations' badges)" options={s.stations} value={duties.trainer_for} onChange={v => setDuties({ ...duties, trainer_for: v })} />
      <Multi label="Maintains (maintenance tasks for these stations / machines)" options={[...s.stations, ...s.items.filter(i => i.kind === 'machine')]} value={duties.maintains} onChange={v => setDuties({ ...duties, maintains: v })} />
      <div className="k-row"><button className="k-btn" onClick={async () => { await save({ email: duties.email, role: duties.role, trainerFor: duties.trainer_for, maintains: duties.maintains }); setDuties(null); }}>Save</button>
        <button className="k-btn k-btn--secondary" onClick={() => setDuties(null)}>Cancel</button></div></div></Modal>}
  </>;
}

// ---------- podium PIN ----------
function PinAdmin() {
  const { toast } = useApp(), [pin, setPin] = useState(''), [again, setAgain] = useState(''), [err, setErr] = useState('');
  return (
    <form className="k-card k-stack r-pinadmin" onSubmit={async e => {
      e.preventDefault(); setErr('');
      if (pin !== again) { setErr('The two PINs do not match.'); return; }
      try { await api.setPin(pin); setPin(''); setAgain(''); toast('Podium PIN changed.'); } catch (ex) { setErr((ex as Error).message); } }}>
      <h2>Podium PIN</h2>
      <p className="k-hint">Staff type this on the lab's podium computer with their initials. 6 to 12 digits. It is stored only as a hash and is never shown again.</p>
      <div className="k-field"><label htmlFor="pa-1">New PIN</label><input className="k-input" id="pa-1" type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={e => setPin(e.target.value)} /></div>
      <div className="k-field"><label htmlFor="pa-2">Type it again</label><input className="k-input" id="pa-2" type="password" inputMode="numeric" autoComplete="new-password" value={again} onChange={e => setAgain(e.target.value)} /></div>
      <Err msg={err} />
      <button className="k-btn" type="submit">Change PIN</button>
    </form>
  );
}

// ---------- podium computers, incident email, retired ----------
function PodiumAdmin() {
  const { s, toast, reload } = useApp(), [list, setList] = useState<Awaited<ReturnType<typeof api.podiums>>>([]), [name, setName] = useState('Podium');
  const load = () => api.podiums().then(setList).catch(() => {});
  useEffect(() => { load(); }, []);
  return <section className="k-card k-stack"><h2>Podium computers</h2>
    <p className="k-hint">The podium is the lab computer with the card reader. Card swipes and the staff PIN work only there, and reports from it ask for an ID number or a swipe.
      To set one up: sign in there as an Admin, open this page, press the button, then sign out. That browser stays the podium until you remove it below.</p>
    <p>This browser: <strong>{s.me.isPodium ? 'is a podium' : 'is not a podium'}</strong></p>
    {!s.me.isPodium && <div className="k-row"><input className="k-input" aria-label="Podium name" value={name} onChange={e => setName(e.target.value)} style={{ maxWidth: '16rem' }} />
      <button className="k-btn" onClick={async () => { await api.makePodium(name); await reload(); load(); toast('This browser is now a podium. Sign out when you are done.'); }}>Make this browser a podium</button></div>}
    {list.length > 0 && <ul className="r-flat">{list.map(p => <li key={p.id}>{p.name} · {new Date(p.created).toLocaleDateString()} · {p.by}{p.revoked ? ' (removed)'
      : <> · <button className="k-link" onClick={async () => { await api.revokePodium(p.id); load(); reload(); }}>Remove</button></>}</li>)}</ul>}
  </section>;
}
function SettingsAdmin() {
  const { s, toast, reload } = useApp(), [mail, setMail] = useState(s.settings.incidentEmail), [err, setErr] = useState('');
  return <section className="k-card k-stack"><h2>Incident emails</h2>
    <p className="k-hint">Who is emailed about each new incident report (no details: only where, and a link). Blank = the Owner. {s.settings.mailOn ? '' : 'Email is not switched on yet on the Pi (MS_SMTP_USER / MS_SMTP_PASSWORD).'}</p>
    <input className="k-input" aria-label="Incident email addresses" placeholder="safety@wesleyan.edu, someone@wesleyan.edu" value={mail} onChange={e => setMail(e.target.value)} />
    <Err msg={err} /><div className="k-row"><button className="k-btn" onClick={async () => { setErr(''); try { await api.saveSettings({ incidentEmail: mail }); await reload(); toast('Saved.'); } catch (e) { setErr((e as Error).message); } }}>Save</button></div>
  </section>;
}
const RETIRED_NAMES: Record<string, string> = { items: 'Items', stations: 'Stations', categories: 'Use-categories', locations: 'Storage locations', msds: 'MSDS',
  badges: 'Badges', workshops: 'Workshops', maintenance_tasks: 'Maintenance tasks', common_reports: 'Common reports', courses: 'Courses', semesters: 'Semesters', schedule: 'Schedule' };
function RetiredAdmin() {
  const { reload, toast } = useApp(), [r, setR] = useState<Awaited<ReturnType<typeof api.retired>> | null>(null);
  const load = () => api.retired().then(setR);
  useEffect(() => { load(); }, []);
  if (!r) return <p className="k-muted">Loading…</p>;
  const any = Object.values(r).some(l => l.length);
  return <div className="k-stack"><p className="k-hint">Retired things are hidden from the app but keep their history. Bring one back to show it again.</p>
    {!any && <p className="k-muted">Nothing is retired.</p>}
    {Object.entries(r).filter(([, l]) => l.length).map(([t, l]) => <section key={t}><h3>{RETIRED_NAMES[t] || t}</h3><ul className="r-flat">{l.map(x => <li key={x.id}>{x.id} · {x.name}
      {' '}<button className="k-link" onClick={async () => { await api.retire(t, x.id, false); await reload(); load(); toast('Brought back.'); }}>Bring back</button></li>)}</ul></section>)}
  </div>;
}

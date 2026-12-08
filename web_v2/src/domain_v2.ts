// Business rules for the screens (replaces apps/reporting/domain.js). Pure functions over the State from the API;
// the server already works out each item's level/line/flags (item.view), so this file mostly groups and orders things.
import type { Badge, Item, Kind, Note, Report, State, Station, Category, Msds, Workshop, Session, Profile, MaintTask, MaintLog } from './types_v2';
import { ASSET_ALIAS } from './asset_alias_v2.gen';

export const KIND_LABEL: Record<Kind, string> = {
  machine: 'Machine', attachment: 'Attachment', counted: 'Tool', set: 'Set', collection: 'Collection', supply: 'Supply', material: 'Material',
};
export const LEVEL_LABEL = { equipment: 'Equipment', tool: 'Tool', consumable: 'Consumable' } as const;
export const STATUS_LABEL: Record<string, string> = {
  operational: 'Operational', reported: 'Reported', out_of_service: 'Out of service', missing: 'Missing', excess: 'Excess',
  sufficient: 'Sufficient', low: 'Low', out: 'Out', unknown: 'Not counted', open: 'Open', in_progress: 'In progress', resolved: 'Resolved',
  wont_fix: "Won't fix", present: 'Present', broken: 'Broken', damaged: 'Damaged',
};
export const STATUS_ICON: Record<string, string> = {
  operational: '✓', reported: '⚠', out_of_service: '✕', missing: '✕', excess: '▲', sufficient: '✓', low: '⚠', out: '✕', unknown: '?',
  open: '●', in_progress: '◐', resolved: '✓', wont_fix: '–', present: '✓', broken: '✕', damaged: '⚠',
};
const ISSUE_TYPES = ['problem', 'missing', 'damaged', 'pieces', 'low', 'out'];

export const isStaff = (s: State) => ['manager', 'admin', 'owner'].includes(s.me.role || '');
export const isAdmin = (s: State) => ['admin', 'owner'].includes(s.me.role || '') && !s.me.viaPin;
export const canSetPhoto = (s: State) => isStaff(s) && !s.me.viaPin;

// ---------- graphics (copied from LAB OPERATIONS/Branding + Graphics into dist/assets by the build) ----------
export function assetUrl(key: string): string {
  const k = ASSET_ALIAS[key] || key;
  const m = k.match(/^symbols\/(stations|types|badges)\/(.+)$/);
  if (m) return '/assets/' + m[1] + '/' + encodeURIComponent(m[2]);
  return '/assets/' + k;   // brand/ideas-lab-logo.png, brand/room13-logo.png
}
export const symbolUrl = (st?: Station | null) => st && st.symbol ? assetUrl('symbols/stations/' + st.symbol) : '';
export const categorySymbolUrl = (c?: Category | null) => c && c.symbol ? assetUrl('symbols/types/' + c.symbol) : '';

// ---------- lookups ----------
export class Lab {
  constructor(public s: State) {}
  station = (id?: string | null) => this.s.stations.find(x => x.id === id) || null;
  category = (id?: string | null) => this.s.categories.find(x => x.id === id) || null;
  location = (id?: string | null) => this.s.locations.find(x => x.id === id) || null;
  item = (id?: string | null) => this.s.items.find(x => x.id === id) || null;
  msds = (id: string) => this.s.msds.find(x => x.id === id) || null;

  generalStation = () => this.s.stations.find(x => x.general) || null;
  homeStations = () => this.s.stations.filter(x => x.order != null && !x.general && !x.staffOnly);
  stationsOf = (i: Item) => i.stationIds;
  categoriesOf = (i: Item) => i.categoryIds.filter(k => this.category(k));
  itemsAtStation = (stId: string) => this.s.items.filter(i => i.stationIds.includes(stId) || (!i.stationIds.length && this.generalStation()?.id === stId));
  itemsAtPlace = (locId: string) => this.s.items.filter(i => i.locationIds.includes(locId)).sort(this.rowOrder);
  stock = () => this.s.items.filter(i => i.level !== 'equipment');
  machines = () => this.s.items.filter(i => i.kind === 'machine');

  // General first, then stations in home order, staff-only (In-House) last; A-Z inside.
  stationRank = (id: string) => {
    const st = this.station(id); if (!st) return 1e7;
    if (st.general) return -1;
    if (st.staffOnly) return 1e6 + (st.order || 0);
    return (st.order == null ? 1e5 : 0) + (st.order || 0);
  };
  rowOrder = (a: Item, b: Item) => {
    const r = (i: Item) => Math.min(1e7, ...(i.stationIds.length ? i.stationIds : [this.generalStation()?.id || '']).map(this.stationRank));
    return r(a) - r(b) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  };
  // One row per Use-Category (tab order, "no use-category" last). Materials are grouped by family instead.
  byUseCategory = (list: Item[]): [Category | null, Item[]][] => {
    const groups = new Map<string, Item[]>();
    const add = (k: string, i: Item) => { if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(i); };
    list.filter(i => i.kind !== 'material').forEach(i => { const ks = this.categoriesOf(i); if (ks.length) ks.forEach(k => add(k, i)); else add('', i); });
    const ord = (k: string) => this.category(k)?.order ?? 1e6;
    return [...groups.keys()].sort((a, b) => ord(a) - ord(b)).map(k => [this.category(k), groups.get(k)!.slice().sort(this.rowOrder)]);
  };
  materialFamilies = (list: Item[]): [string, Item[]][] => {
    const groups = new Map<string, Item[]>();
    list.filter(i => i.kind === 'material').forEach(i => { const f = i.materialFamily || i.name; if (!groups.has(f)) groups.set(f, []); groups.get(f)!.push(i); });
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([f, l]) => [f, l.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))]);
  };
  // Materials: is it safe at this station? (no Safe For list = not decided yet -> don't warn)
  notSafeAt = (i: Item, stId: string) => i.kind === 'material' && i.safeFor.length > 0 && !i.safeFor.includes(stId);
  attachmentsOf = (machine: Item) => this.s.items.filter(a => a.kind === 'attachment' && a.linkedTo.includes(machine.id));
  supportsOf = (machine: Item) => this.s.items.filter(x => x.linkedTo.includes(machine.id) && x.kind !== 'attachment');

  // ---------- announcements ----------
  notesOn = (target: string): Note[] => this.s.notes.filter(n => n.target === target);
  labNotes = () => this.s.notes.filter(n => n.target === 'lab' || n.target === 'room13');

  // ---------- reports ----------
  isOpen = (r: Report) => r.status === 'open' || r.status === 'in_progress';
  publicOpenFor = (itemId: string) => this.s.reports.filter(r => r.itemId === itemId && this.isOpen(r) && ISSUE_TYPES.includes(r.type));
  publicClosedFor = (itemId: string) => {
    const cut = new Date(Date.now() - this.s.publicClosedDays * 864e5).toISOString();
    return this.s.reports.filter(r => r.itemId === itemId && !this.isOpen(r) && ISSUE_TYPES.includes(r.type) && r.updated >= cut);
  };
  typesFor = (i?: Item | null) => {
    if (!i) return this.s.typesFor.general;
    const lv = i.levels, any = !!(lv.excess || lv.sufficient || lv.low);
    return (this.s.typesFor[i.kind] || this.s.typesFor.general).filter(t => t !== 'low' || !any || !!lv.low);
  };
  troubleCount = (list: Item[]) => list.filter(i => !['operational', 'excess', 'sufficient', 'unknown'].includes(i.view.level) || i.view.flags.some(f => / missing| broken|Affected/.test(f))).length;

  // ---------- MSDS ----------
  msdsOf = (i: Item): Msds[] => i.msds.map(this.msds).filter((x): x is Msds => !!x);
  msdsByStation = (): [Station | null, { sd: Msds; items: Item[] }[]][] => {
    const groups = new Map<string, Map<string, { sd: Msds; items: Item[] }>>();
    const add = (key: string, sd: Msds, it: Item | null) => {
      if (!groups.has(key)) groups.set(key, new Map());
      const g = groups.get(key)!; if (!g.has(sd.id)) g.set(sd.id, { sd, items: [] });
      if (it && !g.get(sd.id)!.items.includes(it)) g.get(sd.id)!.items.push(it);
    };
    const home = this.generalStation()?.id || '';
    this.s.msds.forEach(sd => {
      const its = this.s.items.filter(i => i.msds.includes(sd.id)).sort(this.rowOrder);
      if (!its.length) return add(home, sd, null);
      its.forEach(it => (it.stationIds.length ? it.stationIds : [home]).forEach(x => add(x, sd, it)));
    });
    const rank = (k: string) => k ? this.stationRank(k) : -2;
    return [...groups.keys()].sort((a, b) => rank(a) - rank(b)).map(k => [this.station(k), [...groups.get(k)!.values()].sort((a, b) => a.sd.name.localeCompare(b.sd.name))]);
  };
  photo = (target: string) => this.s.photos[target] ? '/photos/' + target + '?v=' + encodeURIComponent(this.s.photos[target]) : '';

  // ---------- common reports ----------
  commonFor = (it: Item) => it.kind === 'machine' ? this.s.commonReports.filter(c => c.on === 'machine' && c.itemIds.includes(it.id)) : [];
  commonAtStation = (stId: string) => this.s.commonReports.filter(c => c.on === 'station' && c.stationId === stId);
  common = (id: string) => this.s.commonReports.find(c => c.id === id) || null;
  reportTouches = (r: Report, itemId: string) => r.itemId === itemId || (r.flagged || []).includes(itemId);

  // ---------- badges ----------
  badge = (id?: string | null) => this.s.badges.find(b => b.id === id) || null;
  myActive = () => new Set(this.s.myAwards.filter(a => a.status === 'active').map(a => a.badgeId));
  myAward = (id: string) => this.s.myAwards.filter(a => a.badgeId === id && a.status !== 'renewed').slice(-1)[0] || null;
  holders = (id: string) => this.s.badgeHolders[id] || { count: 0, names: [] };
  badgesAtStation = (stId: string) => this.s.badges.filter(b => b.stationIds.includes(stId));
  useAloneBadges = (it: Item) => this.s.badges.filter(b => b.useAlone && b.itemIds.includes(it.id)).sort((a, b) => (a.tier || 0) - (b.tier || 0));
  canAward = (id: string) => this.s.me.canAward.includes(id);

  // ---------- workshops (Calendly; calendly is null when it isn't connected, which hides them) ----------
  calOn = () => !!(this.s.calendly && this.s.calendly.on);
  workshops = (): Workshop[] => (this.s.calendly && this.s.calendly.workshops) || [];
  workshop = (id: string) => this.workshops().find(w => w.id === id) || null;
  sessionsOf = (w: Workshop): Session[] => ((this.s.calendly && this.s.calendly.sessions) || []).filter(x => x.workshopId === w.id).sort((a, b) => a.start.localeCompare(b.start));
  knowsMe = () => !!this.s.me.email && !this.s.me.needsId && !this.s.me.viaPin;
  // a workshop that requires a badge shows only to people who hold it (staff and the podium see all)
  workshopVisible = (w: Workshop) => !w.requires || isStaff(this.s) || !this.knowsMe() || this.myActive().has(w.requires);
  workshopsFor = (o: { stationId?: string; itemId?: string; badgeId?: string }) => this.workshops().filter(w =>
    (o.badgeId ? w.leadsTo === o.badgeId : o.itemId ? w.itemIds.includes(o.itemId) : w.stationId === o.stationId) && this.workshopVisible(w));
  suggestedWorkshops = () => { const mine = this.myActive(); return this.workshops().filter(w => w.leadsTo && !mine.has(w.leadsTo) && (!w.requires || mine.has(w.requires))); };
  signupUrl = (w: Workshop, sess?: Session) => {
    const q: string[] = [], p = this.s.profile;
    if (this.knowsMe() && p) { if (p.name) q.push('name=' + encodeURIComponent(p.name)); if (this.s.me.email) q.push('email=' + encodeURIComponent(this.s.me.email)); }
    if (sess) { const d = ymd(new Date(sess.start)); q.push('month=' + d.slice(0, 7), 'date=' + d); }
    return w.link + (q.length ? '?' + q.join('&') : '');
  };

  // ---------- profiles ----------
  course = (id: string) => this.s.courses.find(c => c.id === id) || null;
  courseLabel = (id: string) => { const c = this.course(id); return c ? (c.code && c.name !== c.code ? c.code + ' · ' + c.name : c.name) : null; };
  currentSemester = () => { let cur: State['semesters'][0] | null = null; for (const x of this.s.semesters) if (x.start <= ymd()) cur = x; return cur; };
  profilesOn = () => !!this.s.me.email && !this.s.me.viaPin && !this.s.me.isPodium;
  // 'new' = no profile yet; 'semester' = last confirmed before the current semester started; '' = fine
  profileNeeded = (): '' | 'new' | 'semester' => {
    if (!this.profilesOn()) return '';
    const p = this.s.profile, cur = this.currentSemester();
    return !p ? 'new' : cur && p.confirmedFor !== cur.id ? 'semester' : '';
  };

  // ---------- announcements ----------
  noteTarget = (target: string): { label: string; route: string } | null => {
    if (target === 'lab') return { label: 'Main Lab', route: '/' };
    if (target === 'room13') return { label: 'Room 13', route: '/' };
    if (target.startsWith('station:')) { const st = this.station(target.slice(8)); return st ? { label: st.name + ' (station)', route: '/s/' + st.id } : null; }
    if (target.startsWith('place:')) { const l = this.location(target.slice(6)); return l ? { label: l.name + ' (location)', route: '/p/' + l.id } : null; }
    const it = this.item(target); return it ? { label: it.name + ' (' + KIND_LABEL[it.kind].toLowerCase() + ')', route: '/i/' + it.id } : null;
  };
  noteStation = (n: Note) => {
    if (n.target.startsWith('station:')) return this.station(n.target.slice(8));
    const it = this.item(n.target); return it ? this.station(it.stationIds[0]) : null;
  };
  noteLevel = (n: Note) => n.target === 'lab' ? 'lab' : n.target === 'room13' ? 'room13' : /^(station|place):/.test(n.target) ? 'station' : 'equipment';
  announcementGroups = () => {
    const out: Record<'lab' | 'room13' | 'station' | 'equipment', (Note & { name: string; route: string })[]> = { lab: [], room13: [], station: [], equipment: [] };
    this.s.notes.filter(n => n.audience !== 'staff').forEach(n => {
      const t = this.noteTarget(n.target); if (!t) return;
      out[this.noteLevel(n) as 'lab'].push({ ...n, name: t.label.replace(/ \([^)]*\)$/, ''), route: t.route });
    });
    return out;
  };

  // ---------- maintenance ----------
  staffByEmail = (email: string) => (this.s.maintenance?.staff || []).find(p => p.email === email) || null;
  myInitials = () => this.s.me.viaPin ? (this.s.me.initials || '').toUpperCase() : (this.s.me.email && this.staffByEmail(this.s.me.email)?.initials) || '';
  lastDone = (taskId: string, itemId: string) => {
    let last: MaintLog | null = null;
    for (const e of this.s.maintenance?.log || []) if (e.status !== 'undone' && e.taskId === taskId && e.itemId === (itemId || '') && (!last || e.ts > last.ts)) last = e;
    return last;
  };
  maintPeriod = (freq: string, day: string) => maintPeriod(freq, day, this.s.semesters);
  maintStatus = (task: MaintTask, itemId: string, day = ymd()) => {
    const last = this.lastDone(task.id, itemId), lastDay = last ? ymd(new Date(last.ts)) : '';
    if (task.frequency === 'continuous') return { state: 'any', last, due: '' };
    const cur = this.maintPeriod(task.frequency, day)!, prev = this.maintPeriod(task.frequency, addDays(cur.start, -1))!;
    if (last && lastDay >= cur.start) return { state: 'done', due: cur.due, last };
    if (day > cur.due || (last && lastDay < prev.start)) return { state: 'overdue', due: day > cur.due ? cur.due : prev.due, last };
    return { state: day >= cur.soon ? 'soon' : 'upcoming', due: cur.due, last };
  };
  maintChecks = () => {
    const m = this.s.maintenance; if (!m) return [];
    const mine = this.myInitials();
    return m.tasks.flatMap(t => (t.itemIds.length ? t.itemIds : ['']).map(iid => {
      const assignees = (m.assign[t.id + '|' + iid] || []).map(this.staffByEmail).filter(Boolean) as { email: string; name: string; initials: string }[];
      const it = iid ? this.item(iid) : null;
      return { key: t.id + '|' + iid, task: t, itemId: iid, item: it, stationId: t.stationId || (it && it.stationIds[0]) || null, assignees,
        mine: assignees.some(p => (this.s.me.email && p.email === this.s.me.email && !this.s.me.viaPin) || (!!mine && p.initials === mine)), status: this.maintStatus(t, iid) };
    }));
  };
  maintHistory = (taskId: string, itemId: string) => (this.s.maintenance?.log || []).filter(e => e.taskId === taskId && e.itemId === (itemId || '')).sort((a, b) => b.ts.localeCompare(a.ts));

  // ---------- expiry ----------
  expiryState = (it: Item) => {
    if (!it.expires || it.expires === 'N/A' || !/^\d{4}-\d{2}-\d{2}$/.test(it.expires)) return null;
    const days = Math.round((new Date(it.expires + 'T12:00:00').getTime() - new Date(ymd() + 'T12:00:00').getTime()) / 864e5);
    return { days, state: days < 0 ? 'expired' : days <= this.s.settings.expiryWarnDays ? 'soon' : 'ok' };
  };
}

// ---------- dates ----------
const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const addDays = (day: string, n: number) => { const d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
export const MAINT_FREQ: Record<string, string> = { continuous: 'Continuous', weekly: 'Weekly', monthly: 'Monthly', semesterly: 'Semesterly', yearly: 'Yearly' };
// Each frequency has periods: a check is done if ticked in the current one; overdue if its due date passed, or the last one
// went by without a tick; "due soon" near the due date. (Same rules as v1.)
export function maintPeriod(freq: string, day: string, sems: State['semesters']) {
  if (freq === 'weekly') { const dow = new Date(day + 'T12:00:00').getDay(), start = addDays(day, -((dow + 6) % 7)); return { start, due: addDays(start, 6), next: addDays(start, 7), soon: addDays(start, 4) }; }
  if (freq === 'monthly') { const start = day.slice(0, 8) + '01', d = new Date(start + 'T12:00:00'); d.setMonth(d.getMonth() + 1); const next = ymd(d), due = addDays(next, -1); return { start, due, next, soon: addDays(due, -6) }; }
  if (freq === 'semesterly') {
    const list = sems.slice().sort((a, b) => a.start.localeCompare(b.start)); let i = -1; list.forEach((x, k) => { if (x.start <= day) i = k; });
    if (i >= 0) { const x = list[i], next = list[i + 1] ? list[i + 1].start : addDays(x.end, 1) > day ? addDays(x.end, 1) : addDays(day, 1); return { start: x.start, due: x.end, next, soon: addDays(x.end, -13) }; }
    const y = day.slice(0, 4), first = day.slice(5) < '07-01', start = first ? y + '-01-01' : y + '-07-01', due = first ? y + '-05-31' : y + '-12-31';
    return { start, due, next: first ? y + '-07-01' : (+y + 1) + '-01-01', soon: addDays(due, -13) };
  }
  if (freq === 'yearly') {
    const fall = (y: number) => { const f = sems.find(x => /fall/i.test(x.name) && x.start.slice(0, 4) === String(y)); return f ? f.start : y + '-09-01'; };
    const y = +day.slice(0, 4), start = day >= fall(y) ? fall(y) : fall(y - 1), next = day >= fall(y) ? fall(y + 1) : fall(y), due = addDays(next, -1);
    return { start, due, next, soon: addDays(due, -29) };
  }
  return null;
}

// ---------- profiles ----------
export const AFFILIATIONS = ['Student', 'Faculty', 'Staff', 'Not affiliated'];
export const AFF_LABEL: Record<string, string> = { Student: 'Student', Faculty: 'Wesleyan faculty', Staff: 'Wesleyan staff', 'Not affiliated': 'Not affiliated with Wesleyan' };
export const STANDINGS = ['Freshman', 'Sophomore', 'Junior', 'Senior'];
export const DEPARTMENTS = ['CoDES', 'CiS', 'Physics', 'Studio'];
export const standingLabel = (st: string) => st === 'Graduate' ? 'Graduate student' : st;
export const preferredName = (p?: Profile | null) => p ? ((p.preferred || '').split(',')[0].trim() || p.firstName || p.name || '') : '';
export const tierLabel = (b: Badge) => b.tier === null || b.tier === undefined ? 'Orientation' : 'Tier ' + b.tier + (b.useAlone ? ' · use on your own' : ' · supervised use');
export const badgeImg = (b?: Badge | null) => b && b.image ? assetUrl('symbols/badges/' + b.image) : '';
// Text colour for a station's announcements: its colour, darkened until it reads on white (contrast 4.5, greys 7).
export function readableColor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return '';
  const rgb = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255);
  const lum = (c: number[]) => { const f = (v: number) => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const mx = Math.max(...rgb), mn = Math.min(...rgb); let l = (mx + mn) / 2; const d = mx - mn;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const hue = d === 0 ? 0 : mx === rgb[0] ? ((rgb[1] - rgb[2]) / d + 6) % 6 : mx === rgb[1] ? (rgb[2] - rgb[0]) / d + 2 : (rgb[0] - rgb[1]) / d + 4;
  const toRgb = (L: number) => { const c = (1 - Math.abs(2 * L - 1)) * sat, x = c * (1 - Math.abs(hue % 2 - 1)), m0 = L - c / 2;
    const [r, g, b] = hue < 1 ? [c, x, 0] : hue < 2 ? [x, c, 0] : hue < 3 ? [0, c, x] : hue < 4 ? [0, x, c] : hue < 5 ? [x, 0, c] : [c, 0, x]; return [r + m0, g + m0, b + m0]; };
  const need = sat < 0.15 ? 7 : 4.5;
  let out = rgb;
  if (1.05 / (lum(rgb) + 0.05) < need) { while (l > 0 && 1.05 / (lum(out = toRgb(l)) + 0.05) < need) l -= 0.01; }
  return '#' + out.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
}

// ---------- the podium: a card swiped in the last few minutes ties reports to that person ----------
export const swipe: { id: string; name: string; until: number } = { id: '', name: '', until: 0 };
export const swipeActive = () => swipe.id && Date.now() < swipe.until ? swipe : null;

// ---------- colours ----------
export function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return '#fff';
  const n = parseInt(m[1], 16), lin = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const L = 0.2126 * lin(n >> 16 & 255) + 0.7152 * lin(n >> 8 & 255) + 0.0722 * lin(n & 255);
  return (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? '#111' : '#fff';
}
// Banner background: the station's Banner Color if set, else its colour 20 points lighter (HSL), capped at 90%.
export function bannerColor(st: { color?: string; bannerColor?: string }): string {
  if (st.bannerColor && /^#?[0-9a-f]{6}$/i.test(st.bannerColor)) return '#' + st.bannerColor.replace('#', '');
  const m = /^#?([0-9a-f]{6})$/i.exec(String(st.color || '').trim()); if (!m) return '#d9dce0';
  const n = parseInt(m[1], 16); const r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let hh = 0, ss = 0, l = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; ss = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh /= 6; }
  l = Math.min(0.9, Math.max(l, l + 0.2));
  const q = l < 0.5 ? l * (1 + ss) : l + ss - l * ss, p = 2 * l - q;
  const f = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  const hx = (v: number) => ('0' + Math.round(v * 255).toString(16)).slice(-2);
  return '#' + (ss === 0 ? hx(l) + hx(l) + hx(l) : hx(f(hh + 1 / 3)) + hx(f(hh)) + hx(f(hh - 1 / 3)));
}

// ---------- small text helpers ----------
export const count = (n: number, word: string, plural?: string) => n + ' ' + (n === 1 ? word : (plural || word + 's'));
export function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 90) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  const d = Math.round(s / 86400); return d === 1 ? 'yesterday' : d + ' days ago';
}
export const day = (ymd: string) => new Date(ymd.slice(0, 10) + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
export const initials = (name: string) => name.split(/\s+/).filter(w => /^[A-Za-z0-9]/.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase();

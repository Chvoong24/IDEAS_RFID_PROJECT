// Shared building blocks (replaces the card / box / hex / modal helpers in kit.js and views-public.js).
// Class names match the current app so app_v2.css (the old CSS) styles them the same way.
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Item, Station, Category, State } from './types_v2';
import { Lab, STATUS_ICON, STATUS_LABEL, bannerColor, symbolUrl, categorySymbolUrl, textOn } from './domain_v2';

// ---------- app context: the state, the Lab helpers, reload, and a toast ----------
export interface AppCtx { s: State; lab: Lab; reload: () => Promise<void>; toast: (msg: string) => void; go: (path: string) => void }
export const Ctx = createContext<AppCtx>(null as unknown as AppCtx);
export const useApp = () => useContext(Ctx);

export const go = (path: string) => { location.hash = '#' + path; };

export function Chip({ status }: { status: string }) {
  return <span className={'k-chip k-chip--' + status}>{(STATUS_ICON[status] || '') + ' ' + (STATUS_LABEL[status] || status)}</span>;
}
export const Back = ({ href, label }: { href: string; label: string }) => <a className="k-link r-back" href={'#' + href}>‹ {label}</a>;
export const NotFound = () => (
  <div className="k-stack"><h1>Not found</h1><p>That page does not exist.</p><a className="k-btn" href="#/">Start over</a></div>
);

export function Symbol({ st, cls = 'r-sym' }: { st: Station | null; cls?: string }) {
  const url = symbolUrl(st);
  if (url) return <img className={cls} src={url} alt="" />;
  return <span className={cls + ' r-sym--none'} aria-hidden="true" style={st?.color ? { borderColor: st.color } : undefined} />;
}
export function CatSymbol({ cat, cls = 'r-cat' }: { cat: Category | null; cls?: string }) {
  const url = categorySymbolUrl(cat);
  return url ? <img className={cls} src={url} alt="" /> : null;
}

// A hexagon outline in a colour, white inside, or with the item's photo clipped into it.
let hexN = 0;
export function Hex({ color, photo, text, cls = '' }: { color?: string; photo?: string; text?: string | number; cls?: string }) {
  const [id] = useState(() => 'hexclip' + (++hexN));
  const pts = '27,9 73,9 96,50 73,91 27,91 4,50', stroke = color || '#8a8f98';
  return (
    <svg viewBox="0 0 100 100" className={'r-sym r-sym--banner r-hex ' + cls} aria-hidden="true">
      {photo ? <>
        <clipPath id={id}><polygon points={pts} /></clipPath>
        <polygon points={pts} fill="#fff" />
        <image href={photo} x={4} y={9} width={92} height={82} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${id})`} />
        <polygon points={pts} fill="none" stroke={stroke} strokeWidth={7} strokeLinejoin="round" />
      </> : <polygon points={pts} fill="#fff" stroke={stroke} strokeWidth={7} strokeLinejoin="round" />}
      {text != null && <text x={50} y={52} textAnchor="middle" dominantBaseline="middle" className="r-hex-text">{String(text)}</text>}
    </svg>
  );
}

// Inventory level as a square with the word across its diagonal.
export const LevelSquare = ({ level }: { level: string }) => (
  <span className={'r-level-sq r-level-sq--' + level} role="img" aria-label={level === 'unknown' ? 'Not counted yet' : 'Level: ' + (STATUS_LABEL[level] || level)}>
    <span className="r-level-sq-text">{level === 'unknown' ? '?' : STATUS_LABEL[level] || level}</span>
  </span>
);

// ---------- cards: a coloured banner (name | symbol | details) and preview boxes ----------
export interface Line { text: React.ReactNode; strong?: string; sub?: string; cls?: string; href?: string; onClick?: () => void }
export interface Box { title: string; lines: Line[]; none?: string; empty?: React.ReactNode; max?: number; moreHref?: string; extra?: React.ReactNode }

function LineEl({ x, one }: { x: Line; one?: boolean }) {
  const cls = 'r-plain r-line' + (one ? ' r-line--one' : '') + (x.cls ? ' ' + x.cls : '');
  const body = <>
    <span className="r-line-text">{x.strong && <strong>{x.strong}</strong>}{x.strong && x.text ? ' ' : null}{x.text}</span>
    {x.sub && <span className="r-line-sub">{x.sub}</span>}
  </>;
  if (x.href) return <a className={cls} href={x.href}>{body}</a>;
  if (x.onClick) return <button type="button" className={cls} onClick={x.onClick}>{body}</button>;
  return <div className={cls}>{body}</div>;
}

function PreviewBox({ b, last, always, onToggle, open }: { b: Box; last: boolean; always: boolean; onToggle: () => void; open: boolean }) {
  const max = b.max || 3, rest = b.lines.length - max, hasFull = b.lines.length > 0;
  return (
    <div className={'r-stcard-box' + (last ? ' r-stcard-box--last' : '') + (hasFull ? ' r-has-full' : '')}>
      <div className="r-boxhead">
        <h3>{b.title}</h3>{b.extra}
        {hasFull && !always && (
          <button type="button" className="r-expand" aria-expanded={open} onClick={onToggle}>
            <span className="r-tri" aria-hidden="true" /><span>{open ? 'Click to collapse' : 'Click to expand'}</span>
          </button>
        )}
      </div>
      <div className="r-box-compact">{hasFull ? <LineEl x={b.lines[0]} one /> : (b.empty || <p className="r-none">{b.none || 'Nothing here'}</p>)}</div>
      {hasFull && <div className="r-box-full">
        {b.lines.slice(0, max).map((x, i) => <LineEl key={i} x={x} />)}
        {rest > 0 && (b.moreHref ? <a className="r-plain r-more" href={b.moreHref}>+{rest} more</a> : <span className="r-more">+{rest} more</span>)}
      </div>}
    </div>
  );
}

const longName = (name: string, n = 9) => Math.max(...String(name).split(/\s+/).map(w => w.length)) > n;

export interface CardProps {
  id?: string; href?: string; onClick?: () => void; name: string; aka?: string; label?: string;
  sym?: React.ReactNode; right?: React.ReactNode; bg?: string; accent?: string; boxes: Box[]; open?: boolean; cls?: string; foot?: React.ReactNode;
}
export function Card(o: CardProps) {
  const [expanded, setExpanded] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const bg = o.bg || '#d9dce0';
  const style = { '--banner': bg, '--banner-fg': textOn(bg), ...(o.accent ? { '--accent': o.accent } : {}) } as React.CSSProperties;
  const nameCls = 'r-banner-name' + (longName(o.name) ? ' r-banner-name--long' : '') + (longName(o.name, 12) ? ' r-banner-name--xlong' : '') + (o.aka ? ' r-aka' : '');
  const inner = <>
    {React.createElement(o.open ? 'h1' : 'span', { className: nameCls, title: o.aka || undefined }, o.name, o.aka && o.open ? <small className="r-banner-aka">{o.aka.toLowerCase()}</small> : null)}
    <span className="r-banner-sym">{o.sym}</span>
    <span className="r-banner-eq">{o.right}</span>
  </>;
  const banner = o.href ? <a className="r-plain r-banner" href={o.href} aria-label={o.label} style={style}>{inner}</a>
    : o.onClick ? <button type="button" className="r-plain r-banner" onClick={o.onClick} aria-label={o.label} style={style}>{inner}</button>
    : <div className="r-plain r-banner r-banner--static" style={style}>{inner}</div>;
  // Expanding one card opens every card on the same row of the grid (as before).
  const toggle = () => {
    const el = ref.current; if (!el || !el.parentElement) { setExpanded(x => !x); return; }
    const top = el.getBoundingClientRect().top, next = !expanded;
    [...el.parentElement.children].forEach(c => {
      if (c !== el && c.classList.contains('r-stcard') && Math.abs(c.getBoundingClientRect().top - top) < 4) c.dispatchEvent(new CustomEvent('r-row-toggle', { detail: next }));
    });
    setExpanded(next);
  };
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const f = (e: Event) => setExpanded((e as CustomEvent).detail);
    el.addEventListener('r-row-toggle', f); return () => el.removeEventListener('r-row-toggle', f);
  }, []);
  const n = o.boxes.length;
  return (
    <article ref={ref} id={o.id} style={{ gridRow: 'span ' + (n + 1) }}
      className={'r-stcard' + (o.open || expanded ? ' r-open' : '') + (o.open ? ' r-stcard--static' : '') + (o.cls ? ' ' + o.cls : '')}>
      {banner}
      {o.boxes.map((b, i) => <React.Fragment key={i}>
        <PreviewBox b={b} last={i === n - 1} always={!!o.open} open={expanded} onToggle={toggle} />
        {i === n - 1 && o.foot}
      </React.Fragment>)}
    </article>
  );
}
export const CardGrid = ({ children, cls = '' }: { children: React.ReactNode; cls?: string }) => <div className={'r-cards ' + cls}>{children}</div>;
export const Panel = ({ title, sub, id, children }: { title?: React.ReactNode; sub?: string; id?: string; children: React.ReactNode }) => (
  <section className="r-home-panel r-panel" id={id}>
    {title && <div className="r-home-head"><h2>{title}</h2>{sub && <p>{sub}</p>}</div>}
    {children}
  </section>
);

// ---------- a sliding row of cards (‹ ›) ----------
export function Slider({ label, children }: { label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: true });
  const sync = () => { const s = ref.current; if (!s) return; const max = s.scrollWidth - s.clientWidth - 2; setEdge({ start: s.scrollLeft <= 2, end: s.scrollLeft >= max }); };
  useEffect(() => { sync(); const t = setTimeout(sync, 300); window.addEventListener('resize', sync); return () => { clearTimeout(t); window.removeEventListener('resize', sync); }; });
  const move = (dir: number) => { const s = ref.current; if (s) s.scrollBy({ left: dir * Math.max(200, s.clientWidth * 0.85), behavior: 'smooth' }); };
  return (
    <div className="r-slider-wrap">
      <button type="button" className="r-slide r-slide--prev" aria-label="Show previous" hidden={edge.start} onClick={() => move(-1)}>‹</button>
      <div className="r-slider" tabIndex={0} aria-label={label} ref={ref} onScroll={sync}>{children}</div>
      <button type="button" className="r-slide r-slide--next" aria-label="Show more" hidden={edge.end} onClick={() => move(1)}>›</button>
    </div>
  );
}

// ---------- pop-up window ----------
export function Modal({ onClose, children, cls = '', label }: { onClose: () => void; children: React.ReactNode; cls?: string; label?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    document.addEventListener('keydown', key); window.addEventListener('hashchange', onClose);
    const f = box.current?.querySelector<HTMLElement>('input:not([type=checkbox]):not([type=file]), select, textarea'); (f || box.current)?.focus({ preventScroll: !f }); if (!f && box.current) box.current.scrollTop = 0;
    document.body.classList.add('k-noscroll');
    return () => { document.removeEventListener('keydown', key); window.removeEventListener('hashchange', onClose); document.body.classList.remove('k-noscroll'); prev?.focus?.(); };
  }, []);
  // Drawn at the end of <body> (as before), so the card it was opened from doesn't style it.
  return createPortal(
    <div className="k-modal-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={'k-modal ' + cls} role="dialog" aria-modal="true" aria-label={label} ref={box} tabIndex={-1}>
        <button type="button" className="k-modal-x" aria-label="Close" onClick={onClose}>×</button>{children}</div>
    </div>, document.body);
}

// ---------- photos: the picture for an item / place, or a placeholder; staff on their own account can set it ----------
export function shrinkPhoto(file: File, maxPx = 1600): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, maxPx / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That photo could not be read.')); };
    img.src = url;
  });
}
export function PhotoSpot({ target, label, cls, render, canSet, onSet }: {
  target: string; label: string; cls: string; render?: (url: string) => React.ReactNode; canSet: boolean; onSet: (dataUrl: string) => Promise<void>;
}) {
  const { lab, toast } = useApp();
  const url = lab.photo(target), input = useRef<HTMLInputElement>(null);
  const shown = render ? render(url) : url ? <img src={url} alt={label} loading="lazy" /> : <span className="r-photo-empty" aria-hidden="true" />;
  if (!canSet) return <span className={'r-photo ' + cls}>{shown}</span>;
  return (
    <span className={'r-photo r-photo--editable ' + cls}>
      <button type="button" className="r-plain r-photo-btn" aria-label={'Set the photo for ' + label}
        onClick={e => { e.stopPropagation(); input.current?.click(); }}>{shown}</button>
      <input ref={input} type="file" accept="image/*" capture="environment" className="r-hidden" onClick={e => e.stopPropagation()}
        onChange={async e => {
          const f = e.target.files?.[0]; if (!f) return;
          try { await onSet(await shrinkPhoto(f, 1200)); toast('Photo saved.'); } catch (ex) { toast((ex as Error).message); }
          e.target.value = '';
        }} />
    </span>
  );
}

// Banner colour for an item: its first station's, else its use-category's.
export function itemBg(lab: Lab, it: Item): string {
  const st = lab.station(it.stationIds[0]), cat = lab.category(it.categoryIds[0]);
  if (st && (st.color || st.bannerColor)) return bannerColor(st);
  if (cat && /^#[0-9a-f]{6}$/i.test(cat.color)) return bannerColor({ color: cat.color });
  return '#e3e5e8';
}

// Errors from the API, shown under a form.
export const Err = ({ msg }: { msg: string }) => <div className="k-err" role="alert">{msg}</div>;

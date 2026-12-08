// The app shell: loads /api/state, keeps it in context, routes on the URL hash (#/s/ST-03, #/i/EQ-0001, …).
// Also: the profile check on first visit, the daily welcome pop-up, and at the podium the card reader and the idle timer.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { State } from './types_v2';
import { api, ApiError } from './api_v2';
import { Lab, assetUrl, swipe, ymd } from './domain_v2';
import { Ctx, NotFound, go } from './ui_v2';
import { Home, IncidentForm, InHouse, ItemPage, LabBanner, MsdsPage, Place, Places, ReportForm, StationPage, TcPage, Thanks } from './pages_public_v2';
import { ReportDetail, Reports, SignIn, StaffLinks } from './pages_staff_v2';
import { AwardBatch, Dashboard, DataPage, Maintenance, People, PersonPage, StaffItems, StaffNotes, StaffWorkshops } from './pages_staffwork_v2';
import { Admin } from './pages_admin_v2';
import { BadgeCardPrint, BadgePage, CardConfirm, CardSetup, ProfileDeleted, ProfileEdit, ProfilePage, SameName, SchedulePage, Welcome, WorkshopsPage,
  preferredName, setCardTicket, setProfileNext } from './pages_people_v2';

const useHash = () => {
  const [h, setH] = useState(() => location.hash.replace(/^#/, '') || '/');
  useEffect(() => {
    const f = () => { setH(location.hash.replace(/^#/, '') || '/'); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f);
  }, []);
  return h;
};

function route(path: string, laterSameName: () => void): React.ReactNode {
  const p = path.split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);
  switch (p[0] || '') {
    case '': return <Home />;
    case 's': return <StationPage key={p[1]} id={p[1] || ''} />;
    case 'i': return <ItemPage key={p[1]} id={p[1] || ''} />;
    case 'tc': return <TcPage />;
    case 'inhouse': return <InHouse />;
    case 'places': return <Places />;
    case 'p': return <Place id={p[1] || ''} />;
    case 'msds': return <MsdsPage />;
    case 'new': return <ReportForm key={path} type={p[1] || ''} target={p[2] || 'general'} commonId={p[3]} />;
    case 'incident': return <IncidentForm key={path} from={p.slice(1).join('/')} />;
    case 'thanks': return <Thanks refCode={p[1] || ''} />;
    case 'b': return <BadgePage id={p[1] || ''} />;
    case 'workshops': return <WorkshopsPage />;
    case 'schedule': return <SchedulePage />;
    case 'profile': return p[1] === 'edit' ? <ProfileEdit /> : p[1] === 'setup' ? <ProfileEdit setup /> : p[1] === 'deleted' ? <ProfileDeleted />
      : p[1] === 'same-name' ? <SameName onLater={laterSameName} /> : <ProfilePage />;
    case 'card': return <BadgeCardPrint />;
    case 'card-setup': return <CardSetup />;
    case 'card-confirm': return <CardConfirm token={p[1] || ''} />;
    case 'signin': return <SignIn />;
    case 'reports': return p[1] ? <ReportDetail id={p[1]} /> : <Reports />;
    case 'staff':
      switch (p[1] || '') {
        case '': return <Dashboard />;
        case 'items': return <StaffItems />;
        case 'maintenance': return <Maintenance />;
        case 'people': return p[2] ? <PersonPage email={p[2]} /> : <People />;
        case 'award': return <AwardBatch />;
        case 'workshops': return <StaffWorkshops />;
        case 'notes': return <StaffNotes />;
        case 'data': return <DataPage />;
        default: return <NotFound />;
      }
    case 'admin': return <Admin tab={p[1] || 'items'} />;
    default: return <NotFound />;
  }
}

export function App() {
  const [s, setS] = useState<State | null>(null), [err, setErr] = useState(''), [toastMsg, setToast] = useState('');
  const [welcome, setWelcome] = useState<{ person: { name: string; pronouns: string; badges: string[] } | null; swipe?: boolean } | null>(null);
  const [swipeMsg, setSwipeMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const sameLater = useRef(false), welcomed = useRef(false);
  const path = useHash();
  const reload = useCallback(async () => {
    try { setS(await api.state()); setErr(''); } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  // Refresh every minute while the page is visible, so the podium and phones see new reports.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') reload(); }, 60000);
    return () => clearInterval(t);
  }, [reload]);
  const toast = useCallback((m: string) => { setToast(m); setTimeout(() => setToast(x => x === m ? '' : x), 3500); }, []);
  const ctx = useMemo(() => s && { s, lab: new Lab(s), reload, toast, go }, [s, reload, toast]);
  // A podium session that timed out comes back as 401 on the next change; reload to show the signed-out state.
  useEffect(() => {
    const f = (e: PromiseRejectionEvent) => { if (e.reason instanceof ApiError && e.reason.status === 401) reload(); };
    window.addEventListener('unhandledrejection', f); return () => window.removeEventListener('unhandledrejection', f);
  }, [reload]);

  // First visit (or a new semester): make / check the profile, then on to the page they opened. Same-name check after.
  useEffect(() => {
    if (!ctx) return;
    // (same places as v1: everywhere but the profile form itself, Thanks, the card-confirm link, and signing in/out)
    if (ctx.lab.profileNeeded() && !/^\/(profile\/(setup|deleted)|thanks|card-confirm|signin)/.test(path)) { setProfileNext(path); location.replace('#/profile/setup'); return; }
    if (ctx.s.sameName.length && !sameLater.current && !/^\/(profile|thanks|staff|reports|admin|new|incident|card-confirm|signin)/.test(path)) {
      setProfileNext(path); location.replace('#/profile/same-name'); return; }
    // the welcome pop-up: once a day on this device for people with a profile, not on forms or staff screens
    if (!welcomed.current && ctx.s.profile && ctx.lab.profilesOn() && !/^\/(profile|thanks|staff|reports|admin|new|incident|card)/.test(path)) {
      welcomed.current = true;
      const key = 'ms-welcome:' + ctx.s.me.email;
      let seen = false;
      try { seen = localStorage.getItem(key) === ymd(); localStorage.setItem(key, ymd()); } catch { /* no storage: once per visit */ }
      if (!seen) {
        const names = new Map(ctx.s.badges.map(b => [b.id, b.name]));
        setWelcome({ person: { name: preferredName(ctx.s.profile) || (ctx.s.me.email || '').split('@')[0], pronouns: ctx.s.profile.pronouns,
          badges: [...new Set(ctx.s.myAwards.filter(a => a.status === 'active').map(a => names.get(a.badgeId) || a.badgeId))].sort() } });
      }
    }
  }, [ctx, path]);

  // ---- the podium: card reader and idle timer ----
  const podium = !!s?.me.isPodium;
  useEffect(() => {
    if (!podium) return;
    // A USB card reader "types" the number very fast, then Enter. Keys < 50 ms apart are collected; Enter after 6+ is a swipe.
    let buf = '', last = 0;
    const onKey = (e: KeyboardEvent) => {
      if (/^#\/(staff|reports|admin)/.test(location.hash)) return;
      const now = Date.now(), gap = now - last; last = now;
      if (e.key === 'Enter') {
        const card = buf; buf = '';
        if (card.length >= 6 && gap < 150) {
          e.preventDefault(); e.stopPropagation();
          const el = document.activeElement as HTMLInputElement | null;
          if (el && typeof el.value === 'string' && el.value.endsWith(card)) el.value = el.value.slice(0, -card.length);
          doSwipe(card);
        }
        return;
      }
      if (e.key.length !== 1 || !/[0-9A-Za-z]/.test(e.key)) { buf = ''; return; }
      buf = gap < 50 ? buf + e.key : e.key;
    };
    const doSwipe = async (card: string) => {
      setSwipeMsg({ text: 'Reading your card…' });
      try {
        const x = await api.cardSwipe(card); setSwipeMsg(null);
        if (x.known && x.person) { Object.assign(swipe, { id: x.swipe, name: x.person.name, until: Date.now() + 10 * 60e3 }); setWelcome({ person: x.person, swipe: true }); }
        else if (x.ticket) { setCardTicket(x.ticket); go('/card-setup'); }
      } catch (e) { setSwipeMsg({ text: (e as Error).message, bad: true }); setTimeout(() => setSwipeMsg(null), 6000); }
    };
    // back to the home page after 2 idle minutes (not on staff screens); the swipe is forgotten
    let idle = Date.now();
    const poke = () => { idle = Date.now(); };
    const evs = ['pointerdown', 'keydown', 'input', 'scroll', 'touchstart'];
    evs.forEach(ev => document.addEventListener(ev, poke, { passive: true, capture: true }));
    document.addEventListener('keydown', onKey, true);
    const t = setInterval(() => {
      if (Date.now() - idle > 120000 && !/^#\/(staff|reports|admin)/.test(location.hash) && location.hash !== '#/' && location.hash !== '' && !location.hash.startsWith('#/thanks')) {
        swipe.id = ''; setCardTicket(''); setWelcome(null); go('/');
      }
    }, 5000);
    return () => { document.removeEventListener('keydown', onKey, true); evs.forEach(ev => document.removeEventListener(ev, poke, true)); clearInterval(t); };
  }, [podium]);

  if (!ctx) {
    return <main className="k-wrap">{err ? <div className="k-banner k-banner--bad">Could not load the lab: {err} <button className="k-btn k-btn--small" onClick={reload}>Try again</button></div>
      : <p className="k-muted">Starting…</p>}</main>;
  }
  const me = ctx.s.me;
  const banner = /^\/(s|i|p)\/|^\/(places|workshops|schedule)$/.test(path);
  return (
    <Ctx.Provider value={ctx}>
      <header className="k-appbar">
        <div className="k-wrap">
          <a className="k-title r-home" href="#/"><img className="r-logo" src={assetUrl('brand/ideas-lab-logo.png')} alt="" />IDEAS Lab <span className="k-sub">Reporting</span></a>
          <span className="k-row r-staffbar"><StaffLinks /></span>
          <button type="button" className="r-plain r-action r-action--head" id="r-ann-link" onClick={() => setWelcome({ person: null })}>
            <span className="r-ann-text"><span className="r-ann-label">Announcements</span></span></button>
          <a className="k-btn k-btn--secondary k-btn--small" href="#/signin" id="r-staff-link">
            {me.viaPin ? 'Podium (' + me.initials + ')' : me.email ? me.email.split('@')[0] : me.isPodium ? 'Staff' : 'Sign in'}</a>
        </div>
      </header>
      <main id="r-main" className="k-wrap" tabIndex={-1}>
        {err && <p className="k-banner k-banner--bad">{err}</p>}
        {banner && <LabBanner room13={false} />}
        {route(path, () => { sameLater.current = true; })}
      </main>
      {welcome && <Welcome person={welcome.person} swipe={welcome.swipe} onClose={() => setWelcome(null)} />}
      {swipeMsg && <div className={'r-swipemsg' + (swipeMsg.bad ? ' r-swipemsg--bad' : '')} role="status">{swipeMsg.text}</div>}
      {toastMsg && <div className="r-toast" role="status">{toastMsg}</div>}
    </Ctx.Provider>
  );
}

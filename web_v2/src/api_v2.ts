// Talking to the Pi's API (replaces apps/reporting-google/google-store.js). Same origin, so the session cookie goes along.
import type { Person, State } from './types_v2';

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function call<T = { ok: boolean }>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method, credentials: 'same-origin',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: any = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) throw new ApiError((data && data.error) || 'Something went wrong (' + res.status + '). Please try again.', res.status);
  return data as T;
}

export const api = {
  state: () => call<State>('GET', '/api/state'),
  // signing in
  google: (credential: string) => call('POST', '/api/auth/google', { credential }),
  devLogin: (email: string) => call('POST', '/api/auth/dev', { email }),
  pin: (pin: string, initials: string) => call('POST', '/api/auth/pin', { pin, initials }),
  logout: () => call('POST', '/api/auth/logout', {}),
  // reports
  report: (input: Record<string, unknown>) => call<{ ok: boolean; id: string; ref: string }>('POST', '/api/reports', input),
  updateReport: (id: string, change: { status?: string; text?: string }) => call('PATCH', '/api/reports/' + id, change),
  // staff
  setStatus: (itemId: string, status: string, note = '') => call('POST', `/api/items/${itemId}/status`, { status, note }),
  count: (itemId: string, input: Record<string, unknown>) => call('POST', `/api/items/${itemId}/count`, input),
  saveNote: (input: Record<string, unknown>) => call<{ ok: boolean; id: string }>('POST', '/api/notes', input),
  removeNote: (id: string) => call('DELETE', '/api/notes/' + id),
  setPhoto: (target: string, dataUrl: string) => call('PUT', '/api/photos/' + target, { dataUrl }),
  // admin
  saveItem: (input: Record<string, unknown>) => call<{ ok: boolean; id: string }>('POST', '/api/admin/items', input),
  saveList: (table: string, input: Record<string, unknown>) => call<{ ok: boolean; id: string }>('POST', '/api/admin/' + table, input),
  retire: (table: string, id: string, retired = true) => call('POST', `/api/admin/${table}/${id}/retire`, { retired }),
  users: () => call<{ email: string; name: string; role: string; initials: string; last_seen: string; trainer_for: string[]; maintains: string[] }[]>('GET', '/api/admin/users'),
  saveUser: (input: Record<string, unknown>) => call('POST', '/api/admin/users', input),
  setPin: (pin: string) => call('POST', '/api/admin/pin', { pin }),
  // staff extras
  reveal: (id: string) => call<{ ok: boolean; email: string; reporterId: string }>('POST', `/api/reports/${id}/reveal`, {}),
  clearFlagged: (id: string) => call<{ ok: boolean; cleared: string[]; kept: { name: string; why: string }[] }>('POST', `/api/reports/${id}/clear-flagged`, {}),
  setDamaged: (itemId: string, on: boolean, note = '') => call('POST', `/api/items/${itemId}/damaged`, { on, note }),
  setExpires: (itemId: string, value: string) => call('POST', `/api/items/${itemId}/expires`, { value }),
  itemHistory: (itemId: string) => call<{ ts: string; by: string; change: string; old: string; new: string; note: string }[]>('GET', `/api/items/${itemId}/history`),
  // profiles
  saveProfile: (input: Record<string, unknown>) => call('POST', '/api/profile', input),
  sameName: (email: string, answer: string) => call('POST', '/api/profile/same-name', { email, answer }),
  deleteProfile: () => call('DELETE', '/api/profile'),
  // cards
  cardSwipe: (card: string) => call<{ ok: boolean; known: boolean; ticket?: string; swipe?: string; person?: { name: string; fullName: string; pronouns: string; badges: string[]; profile: boolean } }>('POST', '/api/cards/swipe', { card }),
  cardPrefill: (ticket: string, email: string) => call<{ ok: boolean; known: boolean; firstName?: string; lastName?: string }>('POST', '/api/cards/prefill', { ticket, email }),
  cardSetup: (ticket: string, profile: Record<string, unknown>) => call<{ ok: boolean; needPin?: boolean; pending?: boolean; done?: boolean; email?: string; name?: string }>('POST', '/api/cards/setup', { ticket, profile }),
  cardConfirm: (token: string) => call<{ ok: boolean; already?: boolean }>('POST', '/api/cards/confirm', { token }),
  // badges
  award: (input: Record<string, unknown>) => call<{ ok: boolean; needsConfirm?: boolean; missing?: string[] }>('POST', '/api/awards', input),
  awardBatch: (input: Record<string, unknown>) => call<any>('POST', '/api/awards/batch', input),
  revoke: (id: string, note: string) => call('POST', `/api/awards/${id}/revoke`, { note }),
  importAwards: (csv: string) => call<{ ok: boolean; result: { added: number; skipped: { row: number; email: string; why: string }[] } }>('POST', '/api/awards/import', { csv }),
  people: () => call<Person[]>('GET', '/api/people'),
  // workshops, maintenance
  workshopPeople: (sessionId: string) => call<{ people: { name: string; email: string; hasProfile: boolean; hasRequired: boolean | null; hasLeadsTo: boolean | null }[] }>('GET', `/api/workshops/${sessionId}/people`),
  calRefresh: () => call<{ ok: boolean; types: number; added: number; updated: number }>('POST', '/api/admin/calendly/refresh', {}),
  taskDone: (input: Record<string, unknown>) => call('POST', '/api/maintenance/done', input),
  taskUndo: (logId: string) => call('POST', `/api/maintenance/${logId}/undo`, {}),
  setInitials: (initials: string) => call('POST', '/api/me/initials', { initials }),
  // data
  backups: () => call<{ ts: string; file: string; by: string; bytes: number; kept: boolean }[]>('GET', '/api/admin/backups'),
  backupNow: () => call<{ ok: boolean; file: string; bytes: number }>('POST', '/api/admin/backups', {}),
  importParticipants: (csv: string, apply: boolean, skip = '') => call<{ ok: boolean; result: any }>('POST', '/api/admin/import/participants', { csv, apply, skip }),
  retired: () => call<Record<string, { id: string; name: string }[]>>('GET', '/api/admin/retired'),
  saveSettings: (input: Record<string, unknown>) => call('POST', '/api/admin/settings', input),
  podiums: () => call<{ id: string; name: string; created: string; by: string; revoked: boolean }[]>('GET', '/api/admin/podium'),
  makePodium: (name: string) => call('POST', '/api/admin/podium', { name }),
  revokePodium: (id: string) => call('POST', `/api/admin/podium/${id}/revoke`, {}),
};

export const photoUrl = (target: string, version?: string) => version ? '/photos/' + target + '?v=' + encodeURIComponent(version) : '';

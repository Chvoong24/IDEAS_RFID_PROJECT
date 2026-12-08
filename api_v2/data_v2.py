"""Data: CSV exports, backups, and imports (Moodle participants CSV, past badge awards).
Exports never include who sent an anonymous report, and are spreadsheet-safe (no formulas)."""
import csv
import io
import re
import shutil
import sqlite3
import uuid

from db_v2 import jdump, jload, now, today, tx
from people_v2 import EMAIL_RE, Forbidden, Invalid, awards, find_profile, is_admin, load_badges, norm_email, semesters, current_semester


def _rows(conn, sql, *args):
    return [dict(r) for r in conn.execute(sql, args)]


def _cell(v):
    s = '' if v is None else str(v)
    return "'" + s if re.match(r'^[=+\-@\t\r]', s) else s   # text starting with = + - @ would run as a formula


def _csv(head, rows):
    out = io.StringIO()
    w = csv.writer(out, lineterminator='\r\n')
    w.writerow(head)
    for r in rows:
        w.writerow([_cell(x) for x in r])
    return '﻿' + out.getvalue()


# ---------- exports ----------
def export_reports(conn):
    st = {r['id']: r['name'] for r in _rows(conn, 'SELECT id, name FROM stations')}
    it = {r['id']: (r['name'], r['kind']) for r in _rows(conn, 'SELECT id, name, kind FROM items')}
    rows = []
    for r in _rows(conn, 'SELECT * FROM reports ORDER BY ts'):
        name, kind = it.get(r['item_id'], ('(general)', ''))
        stations = ', '.join(st.get(x, x) for x in (jload(r['station_ids'], []) or ([r['station_id']] if r['station_id'] else []))) or '(general)'
        who = '(anonymous)' if r['anonymous'] else (r['reporter_email'] or r['reporter_id'])
        rows.append([r['ref'], r['ts'], r['type'], kind, stations, name, r['item_id'] or '', r['summary'], r['details'], r['status'],
                     who, 'yes' if r['anonymous'] else 'no', 'yes' if r['photo_file'] else 'no', r['updated']])
    return _csv(['ref', 'created', 'type', 'item_kind', 'station', 'item', 'item_id', 'summary', 'details', 'status', 'reporter', 'anonymous', 'has_photo', 'last_update'], rows)


def export_awards(conn):
    badges = {b['id']: b['name'] for b in load_badges(conn, True)}
    names = {}
    for p in _rows(conn, 'SELECT email, other_emails, first_name, last_name FROM profiles'):
        for e in [p['email']] + jload(p['other_emails'], []):
            names[e] = (p['first_name'] + ' ' + p['last_name']).strip()
    return _csv(['email', 'name', 'badge_id', 'badge', 'awarded', 'expires', 'status', 'by', 'note'],
                [[a['email'], names.get(a['email'], ''), a['badgeId'], badges.get(a['badgeId'], a['badgeId']), a['awarded'], a['expires'],
                  a['status'], a['byName'], a['note']] for a in awards(conn)])


def export_items(conn):
    from domain_v2 import load_items, view_of
    items = load_items(conn, include_retired=True)
    by_id = {i['id']: i for i in items}
    st = {r['id']: r['name'] for r in _rows(conn, 'SELECT id, name FROM stations')}
    return _csv(['id', 'name', 'level', 'kind', 'stations', 'status', 'line', 'damaged', 'counted_at', 'retired'],
                [[i['id'], i['name'], i['level'], i['kind'], ', '.join(st.get(x, x) for x in i['stationIds']), view_of(i, by_id)['level'],
                  view_of(i, by_id)['line'], 'yes' if i['state']['damaged'] else '', i['state']['countedAt'], 'yes' if i['retired'] else '']
                 for i in items])


def export_maintenance(conn):
    tasks = {r['id']: r['task'] for r in _rows(conn, 'SELECT id, task FROM maintenance_tasks')}
    items = {r['id']: r['name'] for r in _rows(conn, 'SELECT id, name FROM items')}
    return _csv(['time', 'task_id', 'task', 'machine', 'initials', 'notes', 'status'],
                [[r['ts'], r['task_id'], tasks.get(r['task_id'], ''), items.get(r['item_id'], ''), r['initials'], r['notes'], r['status']]
                 for r in _rows(conn, 'SELECT * FROM maintenance_log ORDER BY ts')])


EXPORTS = {'reports': export_reports, 'awards': export_awards, 'items': export_items, 'maintenance': export_maintenance}


# ---------- backups ----------
def backup(conn, cfg, by):
    """A consistent copy of the whole database (SQLite's own backup, safe while the app runs) plus the photos,
    in BACKUP_DIR. Keeps the newest 30."""
    cfg.BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = now().replace(':', '').replace('.', '')[:17]
    dest = cfg.BACKUP_DIR / f'makerspace-{stamp}.db'
    out = sqlite3.connect(str(dest))
    try:
        conn.backup(out)
    finally:
        out.close()
    if cfg.PHOTO_DIR.exists():
        shutil.copytree(cfg.PHOTO_DIR, cfg.BACKUP_DIR / 'photos', dirs_exist_ok=True)
    size = dest.stat().st_size
    conn.execute('INSERT INTO backups (ts, file, by, bytes) VALUES (?,?,?,?)', (now(), dest.name, by, size))
    for old in sorted(cfg.BACKUP_DIR.glob('makerspace-*.db'))[:-30]:
        old.unlink()
    return {'file': dest.name, 'bytes': size}


def backups(conn, cfg):
    files = {f.name for f in cfg.BACKUP_DIR.glob('makerspace-*.db')} if cfg.BACKUP_DIR.exists() else set()
    return [dict(r, kept=r['file'] in files) for r in _rows(conn, 'SELECT * FROM backups ORDER BY ts DESC LIMIT 30')]


# ---------- import: Moodle participants CSV ----------
IMPORT_GROUPS = {'patron': re.compile(r'^patron$', re.I), 'core': re.compile(r'^ideas core$', re.I), 'monitor': re.compile(r'^ideas studio monitors?$', re.I)}
PATRON_BADGE = 'BG-01'


def _sem_token(t):
    m = re.fullmatch(r'(Fa|Sp|Su|Wi)_?(\d{4})', t or '', re.I)
    if not m:
        return None
    term = m.group(1)[0].upper() + m.group(1)[1].lower()
    return {'term': term, 'year': int(m.group(2)), 'key': f"{m.group(2)}-{ {'Wi': 0, 'Sp': 1, 'Su': 2, 'Fa': 3}[term] }"}


def parse_course_group(g):
    """One Moodle group -> {code, sem, instructors} for a course, or None."""
    m = re.match(r'^Course\s+((?:Fa|Sp|Su|Wi)_\d{4})\s+(.+)$', g, re.I) or None
    sem = rest = None
    if m:
        sem, rest = _sem_token(m.group(1)), m.group(2)
    else:
        m = re.match(r'^(.+?)\s*\(((?:Fa|Sp|Su|Wi)_\d{4})\)$', g, re.I)
        if m:
            sem, rest = _sem_token(m.group(2)), m.group(1)
        else:
            m = re.match(r'^WesMass\s+((?:Fa|Sp|Su|Wi)_\d{4})\s*(.*)$', g, re.I)
            if m:
                return {'code': 'WesMass', 'sem': _sem_token(m.group(1)), 'instructors': m.group(2).split()[-1:]}
    if not sem or not rest:
        return None
    rest = re.sub(r'\s+', ' ', re.sub(r'\b(?:Fa|Sp|Su|Wi)_\d{4}\b', ' ', rest)).strip()
    tail = re.search(r"\s*\(?([A-Z][A-Za-z'-]+(?:/[A-Z][A-Za-z'-]+)*)\)?$", rest)
    num = re.match(r'^((?:[A-Z]{2,5}\s+)?\d{3}[A-Z]?)(?:-\w+)?\b', rest)
    if num:
        ins = tail.group(1).split('/') if tail and tail.start() >= len(num.group(0)) else []
        return {'code': num.group(1), 'sem': sem, 'instructors': ins}
    ins = []
    if tail and tail.start() > 0:
        ins, rest = tail.group(1).split('/'), rest[:tail.start()].strip()
    return {'code': rest, 'sem': sem, 'instructors': ins} if rest else None


def _now_term(conn):
    cur = current_semester(conn)
    m = cur and re.search(r'(fall|spring|summer|winter)\D*(\d{4})', cur['name'], re.I)
    if m:
        return _sem_token(m.group(1)[:2] + '_' + m.group(2))
    d = today()
    mo = int(d[5:7])
    return _sem_token(('Sp' if mo <= 5 else 'Su' if mo <= 8 else 'Fa') + '_' + d[:4])


def import_participants(conn, me, text, apply=False, skip=''):
    """Reads a Moodle participants export and works out what would change; writes only with apply=True.
    Profiles are matched by email, so re-running with a newer file only adds what is new."""
    if not is_admin(me):
        raise Forbidden('Only Admins and the Owner can import participants.')
    rows = list(csv.reader(io.StringIO(str(text or '').lstrip('﻿'))))
    rows = [r for r in rows if any(c.strip() for c in r)]
    if len(rows) < 2:
        raise Invalid('That file has no participants in it.')
    head = [h.strip().lower() for h in rows[0]]
    col = lambda rx: next((i for i, h in enumerate(head) if re.search(rx, h)), -1)
    cF, cL, cE, cG = col(r'^first'), col(r'^(last|surname)'), col(r'e-?mail'), col(r'^groups?$')
    if cE < 0 or cF < 0:
        raise Invalid('This does not look like a Moodle participants file: it needs "First name", "Last name" and "Email address" columns.')
    skipped = {norm_email(e) for e in re.split(r'[\s,;]+', skip or '') if e}
    nowt = _now_term(conn)
    people, seen = [], set()
    out = {'people': 0, 'newProfiles': 0, 'updatedProfiles': 0, 'courses': [], 'newCourses': [], 'badges': 0, 'staff': [], 'skipped': [],
           'notWesleyan': [], 'sameName': [], 'current': 0, 'past': 0}
    for r in rows[1:]:
        r = r + [''] * (len(head) - len(r))
        email = norm_email(r[cE])
        if not email or email in seen:
            continue
        seen.add(email)
        if email in skipped:
            out['skipped'].append(email)
            continue
        p = {'email': email, 'first': r[cF].strip()[:50], 'last': r[cL].strip()[:50] if cL >= 0 else '', 'courses': [], 'patron': False, 'core': False, 'monitor': False}
        for g in [x.strip() for x in (r[cG].split(',') if cG >= 0 else []) if x.strip()]:
            if IMPORT_GROUPS['patron'].search(g):
                p['patron'] = True
            elif IMPORT_GROUPS['core'].search(g):
                p['core'] = True
            elif IMPORT_GROUPS['monitor'].search(g):
                p['monitor'] = True
            else:
                c = parse_course_group(g)
                if c:
                    p['courses'].append(c)
        if not email.endswith('@wesleyan.edu'):
            out['notWesleyan'].append(email)
        people.append(p)
    by_name = {}
    for p in people:
        by_name.setdefault((p['first'] + ' ' + p['last']).lower(), []).append(p['email'])
    out['sameName'] = [' / '.join(v) for v in by_name.values() if len(v) > 1]
    instructors = {n.lower() for p in people for c in p['courses'] for n in c['instructors']}
    code_to_id = {r['code'].lower(): r['id'] for r in _rows(conn, 'SELECT id, code FROM courses') if r['code']}
    from db_v2 import next_id
    ts, stamp = now(), now()
    if apply:
        conn.execute('BEGIN IMMEDIATE')
    try:
        for p in people:
            for c in p['courses']:
                k = c['code'].lower()
                if k not in code_to_id:
                    cid = next_id(conn, 'courses') if apply else f'(new {len(out["newCourses"]) + 1})'
                    code_to_id[k] = cid
                    out['newCourses'].append(f"{c['code']} ({cid})")
                    if apply:
                        conn.execute('INSERT INTO courses (id, code, name) VALUES (?,?,?)', (cid, c['code'], c['code']))
                c['id'] = code_to_id[k]
                if c['code'] not in out['courses']:
                    out['courses'].append(c['code'])
        for p in people:
            out['people'] += 1
            taken, cur = [], []
            for c in p['courses']:
                lst = cur if c['sem'] and c['sem']['key'] >= nowt['key'] else taken
                if c['id'] not in lst:
                    lst.append(c['id'])
            out['current'] += bool(cur)
            out['past'] += bool(taken)
            aff = ('Faculty' if p['last'].lower() in instructors else 'Staff') if p['core'] else \
                ('Student' if (p['courses'] or p['monitor']) and p['last'].lower() not in instructors else '')
            row = find_profile(conn, p['email'])
            if not row:
                out['newProfiles'] += 1
                if apply:
                    conn.execute('INSERT INTO profiles (email, first_name, last_name, affiliation, courses_taken, courses_current, created) VALUES (?,?,?,?,?,?,?)',
                                 (p['email'], p['first'], p['last'], aff, jdump(taken), jdump(cur), stamp))
                continue
            old_t, old_c = jload(row['courses_taken'], []), jload(row['courses_current'], [])
            new_c = [x for x in old_c if x in cur or x not in taken]
            for x in old_c:
                if x not in new_c and x not in old_t:
                    old_t.append(x)
            old_t += [x for x in taken if x not in old_t]
            new_c += [x for x in cur if x not in new_c]
            v = {'courses_taken': jdump(old_t), 'courses_current': jdump(new_c)}
            if not row['first_name']:
                v.update(first_name=p['first'], last_name=p['last'])
            if not row['affiliation'] and aff:
                v['affiliation'] = aff
            if any(str(row[k]) != str(x) for k, x in v.items()):
                out['updatedProfiles'] += 1
                if apply:
                    conn.execute('UPDATE profiles SET ' + ', '.join(f'{k} = ?' for k in v) + ' WHERE email = ?', (*v.values(), row['email']))
        badge = next((b for b in load_badges(conn) if b['id'] == PATRON_BADGE), None)
        out['patronBadge'] = badge['name'] if badge else ''
        patrons = [p for p in people if p['patron']]
        out['patrons'] = len(patrons)
        if badge:
            held = {(a['email'], a['badgeId']) for a in awards(conn) if a['status'] == 'active'}
            for p in patrons:
                if (p['email'], badge['id']) in held:
                    continue
                out['badges'] += 1
                if apply:
                    conn.execute("INSERT INTO awards (id, email, badge_id, awarded, by, status, note, updated, updated_by) VALUES (?,?,?,?,?, 'active', ?,?,?)",
                                 ('AW-' + uuid.uuid4().hex[:8], p['email'], badge['id'], today(), me['email'], 'Imported from Moodle (Patron)', ts, me['email']))
        on_staff = {r['email'] for r in _rows(conn, "SELECT email FROM users WHERE role != 'student'")}
        for p in people:
            role = 'admin' if p['core'] else 'manager' if p['monitor'] else ''
            if not role or p['email'] in on_staff:
                continue
            out['staff'].append(f"{(p['first'] + ' ' + p['last']).strip()} ({'Admin' if role == 'admin' else 'Manager'})")
            if apply:
                conn.execute('INSERT INTO users (email, name, role, created) VALUES (?,?,?,?) ON CONFLICT(email) DO UPDATE SET role = excluded.role',
                             (p['email'], (p['first'] + ' ' + p['last']).strip(), role, ts))
        if apply:
            conn.execute('COMMIT')
    except Exception:
        if apply:
            conn.execute('ROLLBACK')
        raise
    out['nowTerm'] = {'Fa': 'Fall', 'Sp': 'Spring', 'Su': 'Summer', 'Wi': 'Winter'}[nowt['term']] + ' ' + str(nowt['year'])
    return out


def parse_awards_csv(text):
    """A CSV with email, badge (ID or name), awarded date, optional expires and name -> rows for people_v2.import_awards."""
    rows = list(csv.DictReader(io.StringIO(str(text or '').lstrip('﻿'))))
    norm = lambda k: re.sub(r'[^a-z]', '', k.lower())
    out = []
    for r in rows:
        r = {norm(k or ''): (v or '').strip() for k, v in r.items()}
        out.append({'email': r.get('email') or r.get('emailaddress', ''), 'badge': r.get('badgeid') or r.get('badge', ''),
                    'awarded': r.get('awarded') or r.get('date') or r.get('dateissued', ''), 'expires': r.get('expires', ''), 'name': r.get('name', '')})
    return out

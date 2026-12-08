"""Lab lists that were other Asset List tabs, and what staff do with them: Common Reports, Courses, Semesters,
Badges (definitions), Workshops (Calendly), the lab Schedule and Maintenance tasks. Ported from v1."""
import base64
import json
import re
import time
import uuid

import requests

from db_v2 import eph_get, eph_put, jdump, jload, next_id, now, today, tx
from people_v2 import Forbidden, Invalid, awards, by_label, find_profile, is_admin, is_staff, load_badges

FREQUENCIES = ['continuous', 'weekly', 'monthly', 'semesterly', 'yearly']
CAL_API = 'https://api.calendly.com'


def _rows(conn, sql, *args):
    return [dict(r) for r in conn.execute(sql, args)]


def _exists(conn, table, rid):
    return rid and conn.execute(f'SELECT 1 FROM {table} WHERE id = ?', (rid,)).fetchone()


# ---------- reading the lists ----------
def common_reports(conn):
    items = {}
    for r in conn.execute('SELECT cr_id, item_id FROM common_report_items'):
        items.setdefault(r[0], []).append(r[1])
    return [{'id': c['id'], 'label': c['label'], 'hint': c['hint'], 'on': c['shows_on'], 'stationId': c['station_id'],
             'itemIds': items.get(c['id'], []), 'order': c['ord']}
            for c in _rows(conn, 'SELECT * FROM common_reports WHERE retired = 0 ORDER BY ord, id')]


def courses(conn):
    return _rows(conn, 'SELECT id, code, name FROM courses WHERE retired = 0 ORDER BY code, name')


def schedule(conn):
    return _rows(conn, 'SELECT id, day, hours, notes, ord AS "order" FROM schedule WHERE retired = 0 ORDER BY ord, id')


def workshops(conn):
    items = {}
    for r in conn.execute('SELECT workshop_id, item_id FROM workshop_items'):
        items.setdefault(r[0], []).append(r[1])
    return [{'id': w['id'], 'name': w['name'], 'link': w['link'], 'eventType': w['calendly_id'], 'stationId': w['station_id'],
             'leadsTo': w['leads_to'], 'requires': w['requires'], 'description': w['description'], 'itemIds': items.get(w['id'], [])}
            for w in _rows(conn, 'SELECT * FROM workshops WHERE retired = 0 ORDER BY id')]


def maintenance_tasks(conn):
    items = {}
    for r in conn.execute('SELECT task_id, item_id FROM maintenance_task_items'):
        items.setdefault(r[0], []).append(r[1])
    return [{'id': t['id'], 'task': t['task'], 'stationId': t['station_id'], 'frequency': t['frequency'],
             'assignedTo': jload(t['assigned_to'], []), 'instructions': t['instructions'], 'itemIds': items.get(t['id'], [])}
            for t in _rows(conn, 'SELECT * FROM maintenance_tasks WHERE retired = 0 ORDER BY id')]


# ---------- maintenance ----------
def _norm(v):
    return re.sub(r'[^a-z0-9]', '', str(v or '').lower())


def staff_dir(conn):
    out = []
    for r in _rows(conn, "SELECT * FROM users WHERE role IN ('manager', 'admin', 'owner') ORDER BY name, email"):
        plain = re.sub(r'\s*\(.*?\)\s*', ' ', r['name']).strip()
        ini = r['initials'] or ''.join(w[0] for w in plain.split() if w) or r['email'][:2]
        out.append({'email': r['email'], 'name': r['name'] or r['email'], 'plainName': plain, 'role': r['role'], 'initials': ini.upper(),
                    'typed': bool(r['initials']), 'maintains': jload(r['maintains'], [])})
    return out


def maintenance_state(conn):
    """Tasks, the log (latest per check plus recent history), who looks after each check, and the staff list."""
    dirs, tasks = staff_dir(conn), maintenance_tasks(conn)
    log = [{'id': r['id'], 'ts': r['ts'], 'taskId': r['task_id'], 'itemId': r['item_id'], 'initials': r['initials'], 'email': r['email'],
            'notes': r['notes'], 'status': r['status'], 'updatedBy': r['updated_by']}
           for r in _rows(conn, 'SELECT * FROM maintenance_log ORDER BY ts')]
    if len(log) > 600:
        latest = {}
        for e in log:
            if e['status'] != 'undone':
                latest[(e['taskId'], e['itemId'])] = e['id']
        keep = set(latest.values())
        log = [e for i, e in enumerate(log) if e['id'] in keep or i >= len(log) - 400]
    items = {r['id']: r for r in _rows(conn, 'SELECT id, name, common_name FROM items')}
    assign = {}
    for t in tasks:
        for iid in t['itemIds'] or ['']:
            who = []
            if t['assignedTo']:
                for tok in t['assignedTo']:
                    k = _norm(tok)
                    for p in dirs:
                        if k in (_norm(p['email']), _norm(p['name']), _norm(p['plainName']), _norm(p['initials'])) and p['email'] not in who:
                            who.append(p['email'])
            else:
                for p in dirs:
                    if (t['stationId'] and t['stationId'] in p['maintains']) or (iid and iid in p['maintains']):
                        who.append(p['email'])
            assign[t['id'] + '|' + iid] = who
    return {'tasks': tasks, 'log': log, 'assign': assign,
            'staff': [{'email': p['email'], 'name': p['name'], 'initials': p['initials']} for p in dirs]}


def complete_task(conn, me, inp):
    """Tick a check done. Initials must be your own (on the podium PIN: match exactly one staff member)."""
    task = next((t for t in maintenance_tasks(conn) if t['id'] == str(inp.get('taskId', ''))), None)
    if not task:
        raise Invalid('That task is no longer on the list.')
    item_id = str(inp.get('itemId') or '')
    if (item_id not in task['itemIds']) if task['itemIds'] else item_id:
        raise Invalid('That machine is not part of this task.')
    ini = re.sub(r'[^A-Z]', '', str(inp.get('initials', '')).upper())
    if not ini:
        raise Invalid('Enter your initials.')
    dirs = staff_dir(conn)
    hits = [p for p in dirs if p['initials'] == ini]
    shared = lambda lst: ', '.join(p['plainName'] or p['email'] for p in lst)
    if me.get('viaPin'):
        if not hits:
            raise Invalid(f'No staff member has the initials {ini}. Ask an Admin to set them under Admin > People.')
        if len(hits) > 1:
            raise Invalid(f'{ini} is shared by {shared(hits)}, so it can\'t say who you are. Each of you can set 3-4 letter initials on the Maintenance page, signed in on your own account.')
        who = hits[0]
    else:
        who = next((p for p in dirs if p['email'] == me.get('email')), None)
        if not who:
            raise Invalid('Your account is not a staff account.')
        if who['initials'] != ini:
            raise Invalid(f"Those are not your initials. You are listed as {who['initials']}. Use \"Change my initials\" on the Maintenance page to set them.")
        if len(hits) > 1:
            raise Invalid(f"Your initials {ini} are also used by {shared([p for p in hits if p is not who])}. Use \"Change my initials\" to add a middle initial.")
    ts = now()
    conn.execute('INSERT INTO maintenance_log (id, ts, task_id, item_id, station_id, initials, email, notes, status, updated, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
                 ('MX-' + uuid.uuid4().hex[:8], ts, task['id'], item_id, task['stationId'] or '', ini, who['email'],
                  str(inp.get('notes', ''))[:500], 'done', ts, ini))


def set_initials(conn, me, value):
    if me.get('viaPin') or not me.get('email'):
        raise Forbidden('Set your initials signed in on your own account, not the podium.')
    ini = str(value or '').strip().upper()
    if not re.fullmatch(r'[A-Z]{2,4}', ini):
        raise Invalid('Initials are 2 to 4 letters, e.g. BP or BDP.')
    taken = [p for p in staff_dir(conn) if p['initials'] == ini and p['email'] != me['email']]
    if taken:
        raise Invalid('Initials already taken by ' + ', '.join(p['plainName'] or p['email'] for p in taken) + '. Add a middle initial (3-4 letters).')
    conn.execute('UPDATE users SET initials = ? WHERE email = ?', (ini, me['email']))


def undo_task(conn, me, log_id):
    """The person who ticked it (within 10 minutes), or an Admin any time. The row stays, marked undone."""
    r = conn.execute('SELECT * FROM maintenance_log WHERE id = ?', (log_id,)).fetchone()
    if not r or r['status'] == 'undone':
        raise Invalid('That check is not on the log.')
    mine = r['initials'].upper() == str(me.get('initials', '')).upper() if me.get('viaPin') else r['email'] == me.get('email')
    import datetime
    ticked = datetime.datetime.fromisoformat(r['ts'].replace('Z', '+00:00'))
    fresh = (datetime.datetime.now(datetime.timezone.utc) - ticked).total_seconds() < 600
    if not is_admin(me) and not (mine and fresh):
        raise Forbidden('Only the person who ticked it (within 10 minutes) or an Admin can undo this.')
    conn.execute("UPDATE maintenance_log SET status = 'undone', updated = ?, updated_by = ? WHERE id = ?", (now(), by_label(me), log_id))


# ---------- Calendly ----------
def _cal_get(cfg, path):
    url = path if path.startswith(CAL_API + '/') else CAL_API + path
    r = requests.get(url, headers={'Authorization': 'Bearer ' + cfg.CALENDLY_TOKEN}, timeout=15)
    if r.status_code == 401:
        raise Invalid('Calendly refused the token (revoked or copied incompletely). Put a new one in MS_CALENDLY_TOKEN on the Pi.')
    if r.status_code == 403:
        raise Invalid('Calendly says the token may not read ' + path.split('?')[0] + '. Make one with the scopes event_types:read and scheduled_events:read.')
    if r.status_code >= 300:
        raise Invalid(f'Calendly answered with error {r.status_code}.')
    return r.json()


def _cal_all(cfg, path):
    out, nxt = [], path
    for _ in range(10):
        if not nxt:
            break
        j = _cal_get(cfg, nxt)
        out += j.get('collection') or []
        nxt = (j.get('pagination') or {}).get('next_page')
    return out


def cal_user(cfg):
    """The Calendly user the token belongs to (read from the token itself; Calendly still checks it on every call)."""
    parts = str(cfg.CALENDLY_TOKEN).split('.')
    if len(parts) == 3:
        try:
            j = json.loads(base64.urlsafe_b64decode(parts[1] + '=' * (-len(parts[1]) % 4)))
            if re.fullmatch(r'[A-Za-z0-9-]{6,64}', j.get('user_uuid', '')):
                return CAL_API + '/users/' + j['user_uuid']
        except ValueError:
            pass
    return _cal_get(cfg, '/users/me')['resource']['uri']


def cal_on(cfg):
    return bool(cfg.CALENDLY_TOKEN)


def cal_sessions(conn, cfg, fetch=None):
    """Upcoming sessions of the lab's workshops (cached 5 minutes): times and how full they are, nothing else."""
    hit = eph_get(conn, 'cal:sessions')
    if hit is not None:
        return hit
    by_type = {w['eventType']: w['id'] for w in workshops(conn) if w['eventType']}
    if fetch:
        evs = fetch()
    else:
        start = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
        end = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() + cfg.CAL_DAYS * 86400))
        evs = _cal_all(cfg, f'/scheduled_events?user={requests.utils.quote(cal_user(cfg))}&status=active&sort=start_time:asc&count=100'
                            f'&min_start_time={start}&max_start_time={end}')
    out = [{'id': e['uri'].rsplit('/', 1)[-1], 'workshopId': by_type[e['event_type']], 'start': e['start_time'], 'end': e['end_time'],
            'booked': (e.get('invitees_counter') or {}).get('active', 0), 'limit': (e.get('invitees_counter') or {}).get('limit', 0)}
           for e in evs if e.get('event_type') in by_type]
    eph_put(conn, 'cal:sessions', out, cfg.CAL_CACHE_SECONDS)
    return out


def cal_state(conn, cfg, me, fetch=None):
    """What the page gets: None when Calendly is off (workshops hidden). Errors are shown to staff only."""
    if not cal_on(cfg) and not fetch:
        return None
    out = {'on': True, 'sessions': [], 'error': '', 'workshops': workshops(conn)}
    if not is_staff(me):
        for w in out['workshops']:
            w.pop('eventType', None)
    try:
        out['sessions'] = cal_sessions(conn, cfg, fetch)
    except (Invalid, requests.RequestException, KeyError, ValueError) as e:
        out['error'] = str(e) if is_staff(me) else 'Workshop times are not available right now.'
    return out


def cal_refresh(conn, cfg):
    """Fill / update the Workshops list from the Calendly event types. Names and links come from Calendly; Station,
    Machines, Leads To, Requires and Description are the lab's and are never overwritten."""
    types = [t for t in _cal_all(cfg, '/event_types?user=' + requests.utils.quote(cal_user(cfg)) + '&count=100') if t.get('active', True)]
    added = updated = 0
    with tx(conn):
        for t in types:
            row = conn.execute('SELECT * FROM workshops WHERE calendly_id = ?', (t['uri'],)).fetchone()
            if row:
                if row['name'] != t['name'] or row['link'] != t['scheduling_url']:
                    conn.execute('UPDATE workshops SET name = ?, link = ? WHERE id = ?', (t['name'], t['scheduling_url'], row['id']))
                    updated += 1
            else:
                conn.execute('INSERT INTO workshops (id, name, link, calendly_id) VALUES (?,?,?,?)', (next_id(conn, 'workshops'), t['name'], t['scheduling_url'], t['uri']))
                added += 1
    conn.execute("DELETE FROM ephemeral WHERE key = 'cal:sessions'")
    return {'types': len(types), 'added': added, 'updated': updated}


def workshop_invitees(conn, cfg, me, session_id, fetch=None):
    """Staff: who signed up for one session, with whether each holds the required badge and the one it leads to."""
    if not is_staff(me):
        raise Forbidden('Staff only.')
    if not re.fullmatch(r'[A-Za-z0-9-]{1,64}', str(session_id)):
        raise Invalid('Unknown session.')
    sess = next((x for x in cal_sessions(conn, cfg) if x['id'] == session_id), None)
    if not sess:
        raise Invalid('That session is not one of the lab workshops.')
    ws = next((w for w in workshops(conn) if w['id'] == sess['workshopId']), None)
    held = {(a['email'], a['badgeId']) for a in awards(conn) if a['status'] == 'active'}
    raw = fetch() if fetch else _cal_all(cfg, f'/scheduled_events/{session_id}/invitees?status=active&count=100')
    out = []
    for i in raw:
        e = str(i.get('email', '')).lower()
        p = find_profile(conn, e)
        out.append({'name': (p['first_name'] + ' ' + p['last_name']).strip() if p else str(i.get('name', '')), 'email': e, 'hasProfile': bool(p),
                    'hasRequired': (e, ws['requires']) in held if ws and ws['requires'] else None,
                    'hasLeadsTo': (e, ws['leadsTo']) in held if ws and ws['leadsTo'] else None})
    return {'session': sess, 'workshopId': ws['id'] if ws else '', 'people': out}


# ---------- admin: saving these lists ----------
def _clean_ids(conn, table, ids):
    out = []
    for x in ids or []:
        if not _exists(conn, table, x):
            raise Invalid(f'"{x}" does not exist.')
        if x not in out:
            out.append(x)
    return out


def _upsert(conn, table, rid, vals):
    if rid:
        if not _exists(conn, table, rid):
            raise Invalid('That no longer exists.')
        conn.execute(f'UPDATE {table} SET ' + ', '.join(f'{k} = ?' for k in vals) + ' WHERE id = ?', (*vals.values(), rid))
        return rid
    rid = next_id(conn, table)
    conn.execute(f'INSERT INTO {table} (id, ' + ', '.join(vals) + ') VALUES (?' + ', ?' * len(vals) + ')', (rid, *vals.values()))
    return rid


def _links(conn, table, key, rid, col, ids):
    conn.execute(f'DELETE FROM {table} WHERE {key} = ?', (rid,))
    for x in ids:
        conn.execute(f'INSERT INTO {table} ({key}, {col}) VALUES (?, ?)', (rid, x))


def _s(inp, k, n=500):
    return str(inp.get(k) or '').strip()[:n]


def save_list(conn, table, inp):
    """Admin edits of the lists that used to be other Asset List tabs. Returns the row's ID."""
    rid = inp.get('id') or None
    with tx(conn):
        if table == 'common_reports':
            on = 'station' if inp.get('on') == 'station' else 'machine'
            st = inp.get('stationId') or None
            if st and not _exists(conn, 'stations', st):
                raise Invalid('Pick a station.')
            if on == 'station' and not st:
                raise Invalid('A report shown on the station page needs its station.')
            if not _s(inp, 'label'):
                raise Invalid('Write the report text.')
            items = _clean_ids(conn, 'items', inp.get('itemIds'))
            if on == 'machine' and not items:
                items = [r['item_id'] for r in conn.execute("SELECT s.item_id FROM item_stations s JOIN items i ON i.id = s.item_id WHERE s.station_id = ? AND i.kind = 'machine' AND i.retired = 0", (st,))] if st else []
                if not items:
                    raise Invalid('Pick the machines it shows on.')
            rid = _upsert(conn, table, rid, {'label': _s(inp, 'label', 120), 'hint': _s(inp, 'hint', 200), 'shows_on': on, 'station_id': st, 'ord': int(inp.get('order') or 0)})
            _links(conn, 'common_report_items', 'cr_id', rid, 'item_id', items)
        elif table == 'courses':
            if not (_s(inp, 'code') or _s(inp, 'name')):
                raise Invalid('Give the course a code or a name.')
            rid = _upsert(conn, table, rid, {'code': _s(inp, 'code', 40), 'name': _s(inp, 'name', 150) or _s(inp, 'code', 40)})
        elif table == 'semesters':
            start, end = _s(inp, 'start', 10), _s(inp, 'end', 10)
            if not _s(inp, 'name'):
                raise Invalid('Name the semester, e.g. Fall 2026.')
            if not (re.fullmatch(r'\d{4}-\d{2}-\d{2}', start) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', end)) or end < start:
                raise Invalid('Give a start and an end date (end after start).')
            rid = _upsert(conn, table, rid, {'name': _s(inp, 'name', 60), 'start': start, 'end': end})
        elif table == 'schedule':
            if not (_s(inp, 'day') or _s(inp, 'hours') or _s(inp, 'notes')):
                raise Invalid('Fill in the day, hours or notes.')
            rid = _upsert(conn, table, rid, {'day': _s(inp, 'day', 60), 'hours': _s(inp, 'hours', 100), 'notes': _s(inp, 'notes', 300), 'ord': int(inp.get('order') or 0)})
        elif table == 'badges':
            if not _s(inp, 'name'):
                raise Invalid('Name the badge.')
            ex = _s(inp, 'expires', 20).lower()
            m = re.fullmatch(r'(\d+)\s*(m|months?|y|years?)', ex)
            ex = (str(int(m.group(1)) * (12 if m.group(2).startswith('y') else 1)) + 'm') if m else 'graduation' if ex.startswith('grad') else ''
            tier = inp.get('tier')
            tier = int(tier) if str(tier).strip().isdigit() else None
            sts, its = _clean_ids(conn, 'stations', inp.get('stationIds')), _clean_ids(conn, 'items', inp.get('itemIds'))
            req = _clean_ids(conn, 'badges', inp.get('requires'))
            rid = _upsert(conn, table, rid, {'name': _s(inp, 'name', 100), 'tier': tier, 'use_alone': 1 if inp.get('useAlone') else 0, 'image': _s(inp, 'image', 200),
                                             'description': _s(inp, 'description', 2000), 'expires': ex, 'ord': int(inp.get('order') or 0),
                                             'certifies': jdump([str(x).strip()[:200] for x in inp.get('certifies') or [] if str(x).strip()])})
            if rid in req:
                raise Invalid('A badge cannot require itself.')
            if not its and sts:   # blank Machines = every machine at its stations (not support units)
                its = [r[0] for r in conn.execute("SELECT s.item_id FROM item_stations s JOIN items i ON i.id = s.item_id WHERE i.kind = 'machine' AND i.retired = 0 "
                                                   "AND s.station_id IN (%s) AND NOT EXISTS (SELECT 1 FROM item_links l JOIN items t ON t.id = l.target_id WHERE l.item_id = i.id AND t.kind = 'machine')"
                                                   % ','.join('?' * len(sts)), sts)]
            _links(conn, 'badge_stations', 'badge_id', rid, 'station_id', sts)
            _links(conn, 'badge_items', 'badge_id', rid, 'item_id', its)
            _links(conn, 'badge_requires', 'badge_id', rid, 'requires_id', req)
        elif table == 'workshops':
            link = _s(inp, 'link', 300).split('?')[0]
            if not _s(inp, 'name') or not link.startswith('https://calendly.com/'):
                raise Invalid('A workshop needs a name and a https://calendly.com/ link.')
            st, lead, req = inp.get('stationId') or None, inp.get('leadsTo') or None, inp.get('requires') or None
            for t, x in (('stations', st), ('badges', lead), ('badges', req)):
                if x and not _exists(conn, t, x):
                    raise Invalid(f'"{x}" does not exist.')
            vals = {'name': _s(inp, 'name', 150), 'link': link, 'station_id': st, 'leads_to': lead, 'requires': req, 'description': _s(inp, 'description', 2000)}
            if 'eventType' in inp:
                vals['calendly_id'] = _s(inp, 'eventType', 200)
            rid = _upsert(conn, table, rid, vals)
            _links(conn, 'workshop_items', 'workshop_id', rid, 'item_id', _clean_ids(conn, 'items', inp.get('itemIds')))
        elif table == 'maintenance_tasks':
            freq = str(inp.get('frequency', '')).lower()
            if freq not in FREQUENCIES:
                raise Invalid('Frequency: Continuous, Weekly, Monthly, Semesterly or Yearly.')
            if not _s(inp, 'task'):
                raise Invalid('Write the task.')
            st = inp.get('stationId') or None
            if st and not _exists(conn, 'stations', st):
                raise Invalid('Pick a station.')
            its = _clean_ids(conn, 'items', inp.get('itemIds'))
            if not st and its:
                r = conn.execute('SELECT station_id FROM item_stations WHERE item_id = ? ORDER BY ord LIMIT 1', (its[0],)).fetchone()
                st = r[0] if r else None
            rid = _upsert(conn, table, rid, {'task': _s(inp, 'task', 200), 'station_id': st, 'frequency': freq, 'instructions': _s(inp, 'instructions', 2000),
                                             'assigned_to': jdump([str(x).strip()[:100] for x in inp.get('assignedTo') or [] if str(x).strip()])})
            _links(conn, 'maintenance_task_items', 'task_id', rid, 'item_id', its)
        else:
            raise Invalid('Unknown list.')
    return rid


LIST_TABLES = ('common_reports', 'courses', 'semesters', 'schedule', 'badges', 'workshops', 'maintenance_tasks')

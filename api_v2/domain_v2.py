"""Business rules for v2: item kinds, what a report does, what each person may see, and the edits staff/admins make.
No Flask in here (server_v2.py is the web layer), so these functions are easy to test and to reuse in scripts."""
import base64
import re
import uuid

from db_v2 import bump, jdump, jload, next_id, now, today, tx

# ---------- kinds ----------
KINDS = {
    'equipment': ['machine'],
    'tool': ['attachment', 'counted', 'set', 'collection'],
    'consumable': ['supply', 'material'],
}
LEVEL_OF = {k: lvl for lvl, ks in KINDS.items() for k in ks}
MACHINE_STATUSES = ['operational', 'reported', 'out_of_service', 'missing']      # good -> worst
STOCK_STATUSES = ['excess', 'sufficient', 'low', 'out']                          # good -> worst
ATTACH_STATUSES = ['present', 'missing', 'broken']

REPORT_TYPES = {
    'problem':  {'label': 'Something is broken', 'short': 'Problem'},
    'missing':  {'label': 'It is missing', 'short': 'Missing'},
    'damaged':  {'label': 'It is damaged', 'short': 'Damaged'},
    'pieces':   {'label': 'Pieces are missing', 'short': 'Pieces missing'},
    'low':      {'label': 'Running low', 'short': 'Low'},
    'out':      {'label': 'None left', 'short': 'Out'},
    'request':  {'label': 'Make a request', 'short': 'Request'},
    'comment':  {'label': 'Leave a comment', 'short': 'Comment'},
    'incident': {'label': 'Incident (injury / near miss)', 'short': 'Incident'},
}
TYPES_FOR = {
    'machine':    ['problem', 'missing', 'request', 'comment', 'incident'],
    'attachment': ['missing', 'damaged', 'request', 'comment'],
    'counted':    ['missing', 'damaged', 'request', 'comment'],
    'set':        ['pieces', 'damaged', 'request', 'comment'],
    'collection': ['missing', 'damaged', 'request', 'comment'],
    'supply':     ['low', 'out', 'request', 'comment'],
    'material':   ['low', 'out', 'request', 'comment'],
    None:         ['problem', 'request', 'comment', 'incident'],      # station-wide / general
}
ISSUE_TYPES = {'problem', 'missing', 'damaged', 'pieces', 'low', 'out'}   # the public may see a summary of these
# What a report changes straight away (only ever toward "worse"). Counted tools, sets and attachments are changed by
# staff only ("Count it"), so their reports stay open reports.
REPORT_SETS = {('machine', 'problem'): 'reported', ('machine', 'missing'): 'missing',
               ('supply', 'low'): 'low', ('supply', 'out'): 'out', ('material', 'low'): 'low', ('material', 'out'): 'out',
               ('collection', 'missing'): 'low'}


class Invalid(Exception):
    status = 400


class NotFound(Exception):
    status = 404


class Forbidden(Exception):
    status = 403


def default_status(kind):
    return 'operational' if kind == 'machine' else 'sufficient'


def num(v):
    try:
        return int(float(str(v).strip()))
    except (TypeError, ValueError):
        return None


# ---------- reading ----------
def _rows(conn, sql, *args):
    return [dict(r) for r in conn.execute(sql, args)]


def _multi(conn, table, col, order=True):
    out = {}
    for r in conn.execute(f'SELECT item_id, {col} FROM {table}' + (' ORDER BY ord' if order else '')):
        out.setdefault(r['item_id'], []).append(r[col])
    return out


def load_items(conn, include_retired=False):
    items = _rows(conn, 'SELECT * FROM items' + ('' if include_retired else ' WHERE retired = 0') + ' ORDER BY sort, id')
    st, cat, loc = _multi(conn, 'item_stations', 'station_id'), _multi(conn, 'item_categories', 'category_id'), _multi(conn, 'item_locations', 'location_id')
    links, safe, sds = _multi(conn, 'item_links', 'target_id', False), _multi(conn, 'item_safe_for', 'station_id', False), _multi(conn, 'item_msds', 'msds_id', False)
    states = {r['item_id']: r for r in _rows(conn, 'SELECT * FROM item_state')}
    att = {}
    for r in _rows(conn, 'SELECT * FROM attachment_state'):
        att.setdefault(r['item_id'], {})[r['machine_id']] = r['status']
    out = []
    for it in items:
        s = states.get(it['id']) or {}
        out.append({
            'id': it['id'], 'level': it['level'], 'kind': it['kind'], 'name': it['name'],
            'altNames': jload(it['alt_names'], []), 'brand': it['brand'], 'model': it['model'], 'commonName': it['common_name'],
            'stationCentered': bool(it['station_centered']), 'currentLocation': it['current_location'], 'notes': it['notes'],
            'purchaseLink': it['purchase_link'], 'useLinks': jload(it['use_links'], []),
            'levels': {'excess': it['level_excess'], 'sufficient': it['level_sufficient'], 'low': it['level_low']},
            'needed': it['needed'], 'owned': it['owned'], 'pieces': jload(it['pieces'], []),
            'materialFamily': it['material_family'], 'size': it['size'], 'expires': it['expires'], 'sort': it['sort'],
            'retired': bool(it['retired']),
            'stationIds': st.get(it['id'], []), 'categoryIds': cat.get(it['id'], []), 'locationIds': loc.get(it['id'], []),
            'linkedTo': links.get(it['id'], []), 'safeFor': safe.get(it['id'], []), 'msds': sds.get(it['id'], []),
            'state': {
                'status': s.get('status') or default_status(it['kind']), 'damaged': bool(s.get('damaged')),
                'inService': s.get('in_service'), 'inStorage': s.get('in_storage'), 'missing': s.get('missing'), 'broken': s.get('broken'),
                'missingPieces': jload(s.get('missing_pieces'), []), 'countedAt': s.get('counted_at', ''), 'countedBy': s.get('counted_by', ''),
                'attachments': att.get(it['id'], {}),
            },
        })
    return out


def view_of(it, by_id):
    """What the app shows for an item's state: a level for the coloured square, one line of text, and flags."""
    k, s, lv = it['kind'], it['state'], it['levels']
    flags = []
    if k == 'machine':
        level = s['status']
        # a machine is only as available as what is linked to it (laser -> its chiller), and its attachments
        sup = [x for x in by_id.values() if x['kind'] == 'machine' and it['id'] in x['linkedTo'] and not x['retired']
               and x['state']['status'] != 'operational']
        if sup and level == 'operational':
            level = 'out_of_service' if any(x['state']['status'] in ('out_of_service', 'missing') for x in sup) else 'reported'
            flags.append('Affected by: ' + ', '.join(x['name'] for x in sup))
        for a in by_id.values():
            if a['kind'] == 'attachment' and not a['retired'] and it['id'] in a['linkedTo']:
                st = a['state']['attachments'].get(it['id'], 'present')
                if st != 'present':
                    flags.append(a['name'] + (' missing' if st == 'missing' else ' broken'))
        line = {'operational': 'Operational', 'reported': 'Reported', 'out_of_service': 'Out of service', 'missing': 'Missing'}[level]
        return {'level': level, 'line': line, 'flags': flags}
    if k == 'counted':
        n = s['inService']
        if n is None:
            return {'level': 'unknown', 'line': 'Not counted yet', 'flags': ['Damaged reported'] if s['damaged'] else []}
        low, suf, exc = num(lv['low']), num(lv['sufficient']), num(lv['excess'])
        level = 'out' if n <= 0 else 'low' if low is not None and n <= low else 'excess' if exc is not None and n >= exc else 'sufficient'
        target = suf or it['owned']
        line = f'{n} of {target} out' if target else f'{n} out'
        extra = [f"{s['inStorage']} in storage" if s['inStorage'] else '', f"{s['missing']} missing" if s['missing'] else '',
                 f"{s['broken']} broken" if s['broken'] else '']
        return {'level': level, 'line': line, 'flags': [x for x in extra if x]}
    if k == 'set':
        miss = [p for p in s['missingPieces'] if p]
        total = len(it['pieces'])
        level = 'sufficient' if not miss else ('out' if total and len(miss) >= total else 'low')
        return {'level': level, 'line': 'Complete' if not miss else 'Missing: ' + ', '.join(miss), 'flags': ['Damaged reported'] if s['damaged'] else []}
    if k == 'attachment':
        machines = [m for m in it['linkedTo'] if m in by_id]
        bad = {m: s['attachments'].get(m, 'present') for m in machines if s['attachments'].get(m, 'present') != 'present'}
        if not machines:
            return {'level': 'unknown', 'line': 'Not linked to a machine yet', 'flags': []}
        ok = len(machines) - len(bad)
        level = 'sufficient' if not bad else ('out' if ok == 0 else 'low')
        line = ('Present' if len(machines) == 1 else f'{ok} of {len(machines)} present') if not bad or len(machines) > 1 else \
            ('Missing' if list(bad.values())[0] == 'missing' else 'Broken')
        flags = [f"{by_id[m]['name']}: {st}" for m, st in bad.items()] if len(machines) > 1 else []
        return {'level': level, 'line': line, 'flags': flags}
    # supply, material, collection
    names = {'excess': 'Excess', 'sufficient': 'Sufficient', 'low': 'Low', 'out': 'Out'}
    return {'level': s['status'], 'line': names.get(s['status'], s['status']), 'flags': []}


def visible_station_ids(conn, me_is_staff):
    rows = _rows(conn, 'SELECT id, staff_only FROM stations WHERE retired = 0')
    return {r['id'] for r in rows if me_is_staff or not r['staff_only']}


def build_state(conn, me, cfg):
    """Everything the app needs, filtered for this person."""
    staff = me.get('role') in ('manager', 'admin', 'owner')
    stations = _rows(conn, 'SELECT * FROM stations WHERE retired = 0 ORDER BY (ord IS NULL), ord, id')
    if not staff:
        stations = [s for s in stations if not s['staff_only']]
    shown_st = {s['id'] for s in stations}
    items = load_items(conn)
    by_id = {i['id']: i for i in items}
    hidden = set() if staff else {i['id'] for i in items if i['stationIds'] and not any(x in shown_st for x in i['stationIds'])}
    out_items = []
    for it in items:
        if it['id'] in hidden:
            continue
        it = dict(it, view=view_of(it, by_id))
        it['stationIds'] = [x for x in it['stationIds'] if x in shown_st]
        it['safeFor'] = [x for x in it['safeFor'] if x in shown_st or staff]
        if not staff:
            it.pop('purchaseLink', None)
            it.pop('notes', None)
        out_items.append(it)
    # reports: the public sees open/recent issue summaries only (no names, no details); staff see everything except
    # anonymous reporters, which stay hidden from everyone in the app.
    reps = _rows(conn, 'SELECT * FROM reports ORDER BY ts DESC LIMIT 2000')
    reports = []
    for r in reps:
        if r['item_id'] in hidden:
            continue
        base = {'id': r['id'], 'ref': r['ref'], 'ts': r['ts'], 'type': r['type'], 'itemId': r['item_id'], 'stationId': r['station_id'],
                'stationIds': jload(r['station_ids'], []), 'summary': r['summary'], 'status': r['status'], 'updated': r['updated'],
                'flagged': jload(r['flagged'], []), 'commonId': r['common_id']}
        if not staff and r['type'] in ISSUE_TYPES and any(x in hidden for x in base['flagged']):
            base['flagged'] = [x for x in base['flagged'] if x not in hidden]
        if staff:
            base.update(details=r['details'], anonymous=bool(r['anonymous']), hasPhoto=bool(r['photo_file']),
                        reporter='' if r['anonymous'] else r['reporter_email'], reporterId='' if r['anonymous'] else r['reporter_id'])
            reports.append(base)
        elif r['type'] in ISSUE_TYPES:
            reports.append(base)
    if staff:
        hist = {}
        for h in _rows(conn, 'SELECT * FROM report_history ORDER BY ts'):
            hist.setdefault(h['report_id'], []).append({'ts': h['ts'], 'by': h['by'], 'kind': h['kind'], 'from': h['old'], 'to': h['new'], 'text': h['text']})
        for r in reports:
            r['history'] = hist.get(r['id'], [])
    notes = [n for n in _rows(conn, "SELECT * FROM notes WHERE removed = 0 AND (expires = '' OR expires >= ?) ORDER BY ts DESC", today())
             if staff or n['audience'] == 'everyone']
    notes = [{'id': n['id'], 'target': n['target'], 'text': n['text'], 'expires': n['expires'], 'audience': n['audience'],
              'ts': n['ts'], **({'by': n['by']} if staff else {})} for n in notes
             if not (n['target'] in hidden or (n['target'].startswith('station:') and n['target'][8:] not in shown_st))]
    msds = _rows(conn, 'SELECT id, name, manufacturer, link, file, notes FROM msds WHERE retired = 0 ORDER BY id')
    shown_items = {i['id'] for i in out_items}
    if not staff:   # a sheet linked only from hidden (In-House) items stays hidden
        used = _multi(conn, 'item_msds', 'msds_id', False)
        users_of = {}
        for iid, ids in used.items():
            for d in ids:
                users_of.setdefault(d, []).append(iid)
        msds = [d for d in msds if not users_of.get(d['id']) or any(i in shown_items for i in users_of[d['id']])]
    for d in msds:
        d['url'] = d['link'] if d['link'].startswith('https://') else ('/msds/' + d['file'] if d['file'] else '')
    photos = {r['target']: r['updated'] for r in _rows(conn, 'SELECT target, updated FROM photos')}
    import lab_v2 as lab
    import people_v2 as people
    sems = people.semesters(conn)
    badges = people.load_badges(conn)
    mine, holders = people.badge_info(conn, me)
    profile, same = None, []
    if me.get('email') and not me.get('viaPin') and not me.get('isPodium'):
        row = people.find_profile(conn, me['email'])
        if row:
            profile, same = people.profile_out(row, sems, True), people.my_dupes(conn, me['email'])
    me_out = {k: me.get(k) for k in ('email', 'name', 'role', 'viaPin', 'initials')}
    me_out.update(isPodium=bool(me.get('isPodium')), needsId=needs_id(me),
                  canAward=[b['id'] for b in badges if people.can_award(conn, me, b)] if staff else [])
    from db_v2 import get_setting
    import mail_v2 as mail
    return {
        'me': me_out,
        'profile': profile, 'sameName': same, 'courses': lab.courses(conn), 'semesters': sems,
        'badges': badges, 'myAwards': mine, 'badgeHolders': holders,
        'commonReports': [c for c in lab.common_reports(conn) if staff or not c['stationId'] or c['stationId'] in shown_st],
        'schedule': lab.schedule(conn), 'calendly': lab.cal_state(conn, cfg, me, getattr(cfg, 'CAL_FETCH', None)),
        'maintenance': lab.maintenance_state(conn) if staff else None,
        'settings': {'expiryWarnDays': cfg.EXPIRY_WARN_DAYS, 'mailOn': mail.enabled(cfg),
                     'incidentEmail': get_setting(conn, 'incident_email') if me.get('role') in ('admin', 'owner') and not me.get('viaPin') else ''},
        'stations': [{'id': s['id'], 'name': s['name'], 'order': s['ord'], 'symbol': s['symbol'], 'color': s['color'],
                      'bannerColor': s['banner_color'], 'staffOnly': bool(s['staff_only']), 'general': bool(s['is_general'])} for s in stations],
        'categories': [{'id': c['id'], 'name': c['name'], 'order': c['ord'], 'symbol': c['symbol'], 'color': c['color']}
                       for c in _rows(conn, 'SELECT * FROM categories WHERE retired = 0 ORDER BY ord, id')],
        'locations': [{'id': l['id'], 'name': l['name'], 'room': l['room'], 'description': l['description'], 'order': l['ord']}
                      for l in _rows(conn, 'SELECT * FROM locations WHERE retired = 0 ORDER BY ord, id')],
        'items': out_items, 'reports': reports, 'notes': notes, 'msds': msds, 'photos': photos,
        'reportTypes': REPORT_TYPES, 'typesFor': {k or 'general': v for k, v in TYPES_FOR.items()},
        'publicClosedDays': cfg.PUBLIC_CLOSED_DAYS, 'googleClientId': cfg.GOOGLE_CLIENT_ID, 'devLogin': cfg.DEV_LOGIN,
    }


# ---------- reports ----------
def _hist(conn, item_id, by, change, old='', new='', note=''):
    conn.execute('INSERT INTO item_history (ts, item_id, by, change, old, new, note) VALUES (?,?,?,?,?,?,?)',
                 (now(), item_id, by, change, str(old), str(new), note))


def _ensure_state(conn, it):
    conn.execute('INSERT OR IGNORE INTO item_state (item_id, status, updated) VALUES (?,?,?)', (it['id'], default_status(it['kind']), now()))


def item_row(conn, item_id):
    r = conn.execute('SELECT * FROM items WHERE id = ? AND retired = 0', (item_id,)).fetchone()
    if not r:
        raise NotFound('That item no longer exists.')
    return dict(r)


def save_data_url(data_url, folder, name, max_bytes):
    m = re.match(r'^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$', data_url or '')
    if not m:
        raise Invalid('That photo could not be read. Please try another one.')
    raw = base64.b64decode(m.group(2))
    if len(raw) > max_bytes:
        raise Invalid('That photo is too large.')
    folder.mkdir(parents=True, exist_ok=True)
    fn = name + '.' + ('jpg' if m.group(1) == 'jpeg' else m.group(1))
    (folder / fn).write_bytes(raw)
    return fn


def needs_id(me):
    """Reports from the podium or from someone not signed in need an ID number (or a card swipe at the podium)."""
    return bool(me.get('isPodium') or not (me.get('email') or me.get('viaPin')))


def create_report(conn, cfg, me, inp):
    import people_v2 as people
    typ = str(inp.get('type', ''))
    if typ not in REPORT_TYPES:
        raise Invalid('Pick what kind of report this is.')
    item_id, station_id = inp.get('itemId') or None, inp.get('stationId') or None
    it = item_row(conn, item_id) if item_id else None
    if it:
        if typ not in TYPES_FOR[it['kind']]:
            raise Invalid('That kind of report does not apply here.')
        lv = it['level_low'] or it['level_sufficient'] or it['level_excess']
        if typ == 'low' and lv and not it['level_low']:
            raise Invalid('That kind of report does not apply here.')
    elif typ not in TYPES_FOR[None]:
        raise Invalid('That kind of report needs an item.')
    station_ids = []
    if typ == 'incident':   # any number of stations (or none), only real ones
        raw = inp.get('stationIds') if isinstance(inp.get('stationIds'), list) else ([station_id] if station_id else [])
        station_ids = [x for x in dict.fromkeys(str(x) for x in raw) if conn.execute('SELECT 1 FROM stations WHERE id = ?', (x,)).fetchone()]
        station_id = station_ids[0] if station_ids else None
    elif station_id and not conn.execute('SELECT 1 FROM stations WHERE id = ? AND retired = 0', (station_id,)).fetchone():
        raise Invalid('That station no longer exists.')
    summary, details = str(inp.get('summary', '')).strip()[:200], str(inp.get('details', '')).strip()[:4000]
    if typ == 'pieces':
        pieces = [p for p in inp.get('pieces') or [] if p in jload(it['pieces'], [])]
        if not pieces:
            raise Invalid('Tick the pieces that are missing.')
        summary = summary or 'Missing: ' + ', '.join(pieces)
    # A Common Report must be a Problem and belong where it was sent from; a station-wide one flags its machines.
    cr, flagged = None, []
    if inp.get('commonId'):
        import lab_v2 as lab
        cr = next((c for c in lab.common_reports(conn) if c['id'] == str(inp['commonId'])), None)
        fits = cr and typ == 'problem' and ((it is not None and it['id'] in cr['itemIds']) if cr['on'] == 'machine' else (not it and cr['stationId'] == station_id))
        if not fits:
            raise Invalid('That report is no longer offered here. Please go back and try again.')
        summary = (cr['label'] + (': ' + summary if summary and summary != cr['label'] else ''))[:200]
        flagged = cr['itemIds'] if cr['on'] == 'station' else []
    if typ in ('problem', 'request', 'comment', 'incident') and not (summary or details):
        raise Invalid('Please say what happened.')
    # Who: signed-in people by their account; the podium / not signed in by an ID number, or a card swiped in the last 10 minutes.
    reporter_id, swiped = '', ''
    if needs_id(me):
        swiped = people.swipe_who(conn, inp.get('swipe')) if me.get('isPodium') else ''
        if not swiped:
            reporter_id = str(inp.get('reporterId', '')).strip()
            if not re.fullmatch(r'[A-Za-z0-9-]{3,32}', reporter_id):
                raise Invalid('Please enter your ID number (3 to 32 letters or digits)' + (', or swipe your card.' if me.get('isPodium') else ', or sign in.'))
    staff = me.get('role') in ('manager', 'admin', 'owner')
    if not staff and typ != 'incident':   # at most N reports an hour per person; incidents are never refused
        key = 'rl:' + (('em:' + (swiped or me.get('email'))) if (swiped or me.get('email')) else 'id:' + reporter_id.lower())
        if not bump(conn, key, 3600, cfg.REPORTS_PER_HOUR):
            raise Invalid(f'You have sent {cfg.REPORTS_PER_HOUR} reports in the last hour, the most allowed. Please wait a while, or tell a staff member in person.')
    rid = uuid.uuid4().hex
    ref = rid[:6].upper()
    while conn.execute('SELECT 1 FROM reports WHERE ref = ?', (ref,)).fetchone():
        rid = uuid.uuid4().hex
        ref = rid[:6].upper()
    ts = now()
    photo = save_data_url(inp['photo'], cfg.PHOTO_DIR / 'reports', rid, cfg.MAX_PHOTO_BYTES) if inp.get('photo') else ''
    with tx(conn):
        if not station_id and it:
            first = conn.execute('SELECT station_id FROM item_stations WHERE item_id = ? ORDER BY ord LIMIT 1', (it['id'],)).fetchone()
            station_id = first['station_id'] if first else None
        conn.execute('INSERT INTO reports (id, ref, ts, type, item_id, station_id, station_ids, summary, details, photo_file, anonymous, reporter_email, '
                     'reporter_id, common_id, flagged, status, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                     (rid, ref, ts, typ, it['id'] if it else None, station_id, jdump(station_ids), summary, details, photo,
                      1 if inp.get('anonymous') else 0, swiped or me.get('email') or '', reporter_id, cr['id'] if cr else '', jdump(flagged), 'open', ts))
        conn.execute('INSERT INTO report_history (report_id, ts, by, kind) VALUES (?,?,?,?)',
                     (rid, ts, 'podium' if me.get('isPodium') else (me.get('email') or 'reporter'), 'created'))
        sets = it and REPORT_SETS.get((it['kind'], typ))
        if sets:
            _ensure_state(conn, it)
            cur = conn.execute('SELECT status FROM item_state WHERE item_id = ?', (it['id'],)).fetchone()['status']
            order = MACHINE_STATUSES if it['kind'] == 'machine' else STOCK_STATUSES
            if order.index(sets) > order.index(cur):    # only ever toward worse; staff set it back
                conn.execute('UPDATE item_state SET status = ?, updated = ? WHERE item_id = ?', (sets, ts, it['id']))
                _hist(conn, it['id'], 'system', 'status', cur, sets, REPORT_TYPES[typ]['short'] + ' reported (' + ref + ')')
        if it and typ == 'damaged':
            _ensure_state(conn, it)
            conn.execute('UPDATE item_state SET damaged = 1, updated = ? WHERE item_id = ?', (ts, it['id']))
            _hist(conn, it['id'], 'system', 'damaged', '0', '1', 'Damaged reported (' + ref + ')')
        for x in flagged:   # a station-wide common report marks its machines Reported
            m = item_row(conn, x)
            _ensure_state(conn, m)
            if conn.execute('SELECT status FROM item_state WHERE item_id = ?', (x,)).fetchone()['status'] == 'operational':
                conn.execute("UPDATE item_state SET status = 'reported', updated = ? WHERE item_id = ?", (ts, x))
                _hist(conn, x, 'system', 'status', 'operational', 'reported', f'Station report: {summary} ({ref})')
    if typ == 'incident':
        _incident_email(conn, cfg, rid, ref, station_ids)
    return {'id': rid, 'ref': ref}


def _incident_email(conn, cfg, rid, ref, station_ids):
    """Tells the incident contacts (setting incident_email, else the Owner) that there is a new incident. For privacy the
    email has no details, injury or reporter: only the reference, where, and a link (sign-in needed)."""
    import mail_v2 as mail
    import people_v2 as people
    from db_v2 import get_setting
    to = [e for e in re.split(r'[\s,;]+', get_setting(conn, 'incident_email')) if e] or people.owner_emails(conn, cfg)
    if not to or not mail.enabled(cfg) or not bump(conn, 'mail:incident', 3600, cfg.INCIDENT_MAILS_PER_HOUR):
        return
    names = {r['id']: r['name'] for r in _rows(conn, 'SELECT id, name FROM stations')}
    where = ', '.join(names.get(x, x) for x in station_ids) or 'Not at a station'
    mail.send(cfg, to, f'IDEAS Lab: new incident report ({ref})',
              f'A new incident report was filed (ref {ref}, station: {where}).\n\nFor privacy, the details are only in the app. '
              f'Open it (Wesleyan sign-in needed):\n{cfg.PUBLIC_URL}/#/reports/{rid}')


def reveal(conn, me, rid):
    """Anonymous reports: only an Admin / the Owner on their own account may see who sent one; every look is recorded."""
    if me.get('viaPin') or me.get('role') not in ('admin', 'owner'):
        raise Forbidden('Only an Admin or the Owner can see who sent an anonymous report.')
    r = conn.execute('SELECT reporter_email, reporter_id FROM reports WHERE id = ?', (rid,)).fetchone()
    if not r:
        raise NotFound('Report not found.')
    conn.execute("INSERT INTO report_history (report_id, ts, by, kind, text) VALUES (?,?,?, 'revealed', 'Identity viewed')", (rid, now(), me['email']))
    return {'email': r['reporter_email'], 'reporterId': r['reporter_id']}


def clear_flagged(conn, me, rid):
    """A station-wide report's machines back to Operational, except ones with their own open report or set Out of service."""
    r = conn.execute('SELECT * FROM reports WHERE id = ?', (rid,)).fetchone()
    if not r:
        raise NotFound('Report not found.')
    by, ts, cleared, kept = me_label(me), now(), [], []
    with tx(conn):
        for x in jload(r['flagged'], []):
            m = conn.execute('SELECT i.name, s.status FROM items i LEFT JOIN item_state s ON s.item_id = i.id WHERE i.id = ?', (x,)).fetchone()
            if not m:
                continue
            own = conn.execute("SELECT 1 FROM reports WHERE item_id = ? AND status IN ('open', 'in_progress') AND id != ?", (x, rid)).fetchone()
            if m['status'] != 'reported':
                if m['status'] and m['status'] != 'operational':
                    kept.append({'name': m['name'], 'why': STATUS_NAMES.get(m['status'], m['status'])})
                continue
            if own:
                kept.append({'name': m['name'], 'why': 'has its own open report'})
                continue
            conn.execute("UPDATE item_state SET status = 'operational', updated = ? WHERE item_id = ?", (ts, x))
            _hist(conn, x, by, 'status', 'reported', 'operational', 'Station report ' + r['ref'] + ' cleared')
            cleared.append(m['name'])
    return {'cleared': cleared, 'kept': kept}


STATUS_NAMES = {'operational': 'Operational', 'reported': 'Reported', 'out_of_service': 'Out of service', 'missing': 'Missing'}


def set_damaged(conn, me, item_id, on, note=''):
    it = item_row(conn, item_id)
    with tx(conn):
        _ensure_state(conn, it)
        cur = conn.execute('SELECT damaged FROM item_state WHERE item_id = ?', (item_id,)).fetchone()['damaged']
        if bool(cur) != bool(on):
            conn.execute('UPDATE item_state SET damaged = ?, updated = ? WHERE item_id = ?', (1 if on else 0, now(), item_id))
            _hist(conn, item_id, me_label(me), 'damaged', str(cur), '1' if on else '0', str(note)[:300])


def set_expires(conn, me, item_id, value):
    it = item_row(conn, item_id)
    if it['level'] != 'consumable':
        raise Invalid('Only consumables have an expiry date.')
    value = str(value or '').strip()
    if re.fullmatch(r'n/?a', value, re.I):
        value = 'N/A'
    if value and value != 'N/A' and not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
        raise Invalid('Use a date or N/A.')
    if value != it['expires']:
        with tx(conn):
            conn.execute('UPDATE items SET expires = ?, updated = ? WHERE id = ?', (value, now(), item_id))
            _hist(conn, item_id, me_label(me), 'expires', it['expires'], value)


def update_report(conn, me, rid, change):
    r = conn.execute('SELECT * FROM reports WHERE id = ?', (rid,)).fetchone()
    if not r:
        raise NotFound('That report no longer exists.')
    status, text, ts, by = change.get('status'), str(change.get('text', '')).strip()[:2000], now(), me_label(me)
    with tx(conn):
        if status and status != r['status']:
            if status not in ('open', 'in_progress', 'resolved', 'wont_fix'):
                raise Invalid('Unknown status.')
            conn.execute('UPDATE reports SET status = ?, updated = ? WHERE id = ?', (status, ts, rid))
            conn.execute('INSERT INTO report_history (report_id, ts, by, kind, old, new, text) VALUES (?,?,?,?,?,?,?)', (rid, ts, by, 'status', r['status'], status, text))
        elif text:
            conn.execute('INSERT INTO report_history (report_id, ts, by, kind, text) VALUES (?,?,?,?,?)', (rid, ts, by, 'note', text))
            conn.execute('UPDATE reports SET updated = ? WHERE id = ?', (ts, rid))
        else:
            raise Invalid('Nothing to change.')


def me_label(me):
    return ((me.get('initials') or '') + ' (podium PIN)') if me.get('viaPin') else (me.get('email') or 'podium')


# ---------- staff changes to live state ----------
def set_status(conn, me, item_id, status, note=''):
    it = item_row(conn, item_id)
    allowed = MACHINE_STATUSES if it['kind'] == 'machine' else STOCK_STATUSES if it['kind'] in ('supply', 'material', 'collection') else []
    if status not in allowed:
        raise Invalid('That status does not apply to this item.')
    with tx(conn):
        _ensure_state(conn, it)
        cur = conn.execute('SELECT status FROM item_state WHERE item_id = ?', (item_id,)).fetchone()['status']
        if cur != status:
            conn.execute('UPDATE item_state SET status = ?, updated = ? WHERE item_id = ?', (status, now(), item_id))
            _hist(conn, item_id, me_label(me), 'status', cur, status, note)


def count_item(conn, me, item_id, inp):
    """Staff "Count it": counted tools (in service / storage / missing / broken), sets (missing pieces),
    attachments (present / missing / broken for each linked machine)."""
    it = item_row(conn, item_id)
    by, ts = me_label(me), now()
    with tx(conn):
        _ensure_state(conn, it)
        if it['kind'] == 'counted':
            vals = {}
            for k, col in (('inService', 'in_service'), ('inStorage', 'in_storage'), ('missing', 'missing'), ('broken', 'broken')):
                v = inp.get(k)
                v = 0 if v in (None, '') else num(v)
                if v is None or v < 0 or v > 100000:
                    raise Invalid('Counts must be whole numbers, 0 or more.')
                vals[col] = v
            conn.execute('UPDATE item_state SET in_service=?, in_storage=?, missing=?, broken=?, counted_at=?, counted_by=?, updated=? WHERE item_id=?',
                         (vals['in_service'], vals['in_storage'], vals['missing'], vals['broken'], ts, by, ts, item_id))
            _hist(conn, item_id, by, 'count', '', jdump(vals), str(inp.get('note', ''))[:500])
        elif it['kind'] == 'set':
            pieces = jload(it['pieces'], [])
            miss = [p for p in inp.get('missingPieces') or [] if p in pieces]
            conn.execute('UPDATE item_state SET missing_pieces=?, counted_at=?, counted_by=?, updated=? WHERE item_id=?', (jdump(miss), ts, by, ts, item_id))
            _hist(conn, item_id, by, 'pieces', '', ', '.join(miss) or 'complete', str(inp.get('note', ''))[:500])
        elif it['kind'] == 'attachment':
            machines = [r['target_id'] for r in conn.execute('SELECT target_id FROM item_links WHERE item_id = ?', (item_id,))]
            for m, st in (inp.get('attachments') or {}).items():
                if m not in machines or st not in ATTACH_STATUSES:
                    raise Invalid('Pick present, missing or broken for each machine.')
                conn.execute('INSERT INTO attachment_state (item_id, machine_id, status, updated, updated_by) VALUES (?,?,?,?,?) '
                             'ON CONFLICT(item_id, machine_id) DO UPDATE SET status=excluded.status, updated=excluded.updated, updated_by=excluded.updated_by',
                             (item_id, m, st, ts, by))
                _hist(conn, item_id, by, 'attachment', m, st)
            conn.execute('UPDATE item_state SET counted_at=?, counted_by=?, updated=? WHERE item_id=?', (ts, by, ts, item_id))
        else:
            raise Invalid('Use the level buttons for this item.')
        if 'damaged' in inp:
            conn.execute('UPDATE item_state SET damaged = ? WHERE item_id = ?', (1 if inp['damaged'] else 0, item_id))


# ---------- announcements ----------
def save_note(conn, me, inp):
    text, expires, target = str(inp.get('text', '')).strip(), str(inp.get('expires', '')).strip(), str(inp.get('target', ''))
    if not text:
        raise Invalid('Write the announcement first.')
    if len(text) > 1000:
        raise Invalid('Keep announcements under 1000 characters.')
    if expires and not re.match(r'^\d{4}-\d{2}-\d{2}$', expires):
        raise Invalid('Expiry must be a date, or leave it empty.')
    ok = target in ('lab', 'room13') or \
        (target.startswith('station:') and conn.execute('SELECT 1 FROM stations WHERE id=?', (target[8:],)).fetchone()) or \
        (target.startswith('place:') and conn.execute('SELECT 1 FROM locations WHERE id=?', (target[6:],)).fetchone()) or \
        conn.execute('SELECT 1 FROM items WHERE id=?', (target,)).fetchone()
    if not ok:
        raise Invalid('Pick what the announcement is about.')
    audience = 'staff' if inp.get('audience') == 'staff' else 'everyone'
    by, ts = me_label(me), now()
    if inp.get('id'):
        if not conn.execute('SELECT 1 FROM notes WHERE id = ?', (inp['id'],)).fetchone():
            raise NotFound('That announcement no longer exists.')
        conn.execute('UPDATE notes SET target=?, text=?, expires=?, audience=?, updated=?, updated_by=? WHERE id=?',
                     (target, text, expires, audience, ts, by, inp['id']))
        return inp['id']
    nid = 'N-' + uuid.uuid4().hex[:8]
    conn.execute('INSERT INTO notes (id, target, text, expires, audience, ts, by) VALUES (?,?,?,?,?,?,?)', (nid, target, text, expires, audience, ts, by))
    return nid


def remove_note(conn, me, nid):
    conn.execute('UPDATE notes SET removed = 1, updated = ?, updated_by = ? WHERE id = ?', (now(), me_label(me), nid))


# ---------- admin: editing what the lab has ----------
SIMPLE_TABLES = {
    'stations': {'name': str, 'ord': 'int', 'symbol': str, 'color': str, 'banner_color': str, 'staff_only': bool, 'is_general': bool},
    'categories': {'name': str, 'ord': 'int', 'symbol': str, 'color': str},
    'locations': {'name': str, 'room': str, 'description': str, 'ord': 'int'},
    'msds': {'name': str, 'manufacturer': str, 'link': str, 'file': str, 'notes': str},
}
CAMEL = {'banner_color': 'bannerColor', 'staff_only': 'staffOnly', 'is_general': 'general', 'ord': 'order'}


def _clean(v, typ):
    if typ is bool:
        return 1 if v in (True, 1, '1', 'true', 'TRUE', 'yes') else 0
    if typ == 'int':
        return None if v in (None, '') else num(v)
    return str(v or '').strip()[:500]


def save_simple(conn, table, inp):
    spec = SIMPLE_TABLES.get(table)
    if not spec:
        raise NotFound('Unknown list.')
    vals = {col: _clean(inp.get(CAMEL.get(col, col), inp.get(col)), typ) for col, typ in spec.items()}
    if not vals['name']:
        raise Invalid('Give it a name.')
    if table == 'msds' and vals['link'] and not vals['link'].startswith('https://'):
        raise Invalid('The link must start with https:// (or leave it empty and give the PDF file name).')
    if table == 'msds' and ('/' in vals['file'] or '\\' in vals['file'] or (vals['file'] and not vals['file'].lower().endswith('.pdf'))):
        raise Invalid('File must be a PDF file name in the MSDS folder, e.g. Resin (Clear V5).pdf')
    rid = inp.get('id')
    with tx(conn):
        if rid:
            if not conn.execute(f'SELECT 1 FROM {table} WHERE id = ?', (rid,)).fetchone():
                raise NotFound('That no longer exists.')
            conn.execute(f'UPDATE {table} SET ' + ', '.join(f'{c} = ?' for c in vals) + ' WHERE id = ?', (*vals.values(), rid))
        else:
            rid = next_id(conn, table)
            conn.execute(f'INSERT INTO {table} (id, ' + ', '.join(vals) + ') VALUES (?' + ', ?' * len(vals) + ')', (rid, *vals.values()))
    return rid


def retire(conn, table, rid, on=True):
    from lab_v2 import LIST_TABLES
    if table not in ('items', *SIMPLE_TABLES, *LIST_TABLES):
        raise NotFound('Unknown list.')
    if not conn.execute(f'SELECT 1 FROM {table} WHERE id = ?', (rid,)).fetchone():
        raise NotFound('That no longer exists.')
    conn.execute(f'UPDATE {table} SET retired = ? WHERE id = ?', (1 if on else 0, rid))


ITEM_COLS = {'name': 'name', 'brand': 'brand', 'model': 'model', 'commonName': 'common_name', 'currentLocation': 'current_location',
             'notes': 'notes', 'purchaseLink': 'purchase_link', 'materialFamily': 'material_family', 'size': 'size', 'expires': 'expires'}


def save_item(conn, me, inp):
    """Admins: create or edit a machine / tool / consumable with its stations, categories, locations, links, MSDS."""
    kind = str(inp.get('kind', ''))
    level = LEVEL_OF.get(kind)
    if not level:
        raise Invalid('Pick the kind of item.')
    vals = {col: str(inp.get(k) or '').strip()[:1000] for k, col in ITEM_COLS.items()}
    if not vals['name']:
        raise Invalid('Give the item a name.')
    if vals['purchase_link'] and not re.match(r'^https?://', vals['purchase_link']):
        raise Invalid('The purchase link must start with http:// or https://')
    if vals['expires'] and vals['expires'] != 'N/A' and not re.match(r'^\d{4}-\d{2}-\d{2}$', vals['expires']):
        raise Invalid('Expires must be a date, N/A, or empty.')
    lv = inp.get('levels') or {}
    vals.update(level=level, kind=kind, station_centered=1 if inp.get('stationCentered') else 0,
                alt_names=jdump([str(x).strip() for x in inp.get('altNames') or [] if str(x).strip()]),
                use_links=jdump([u for u in (str(x).strip() for x in inp.get('useLinks') or []) if u.startswith('https://')]),
                level_excess=str(lv.get('excess') or '').strip(), level_sufficient=str(lv.get('sufficient') or '').strip(), level_low=str(lv.get('low') or '').strip(),
                needed=num(inp.get('needed')) if kind == 'attachment' else None,
                owned=num(inp.get('owned')) if kind == 'counted' else None,
                pieces=jdump([str(p).strip() for p in inp.get('pieces') or [] if str(p).strip()] if kind == 'set' else []))
    if level != 'consumable':
        vals['expires'] = ''
    if kind != 'material':
        vals['material_family'] = vals['size'] = ''
    rel = {
        'item_stations': ('station_id', inp.get('stationIds') or [], 'stations'),
        'item_categories': ('category_id', inp.get('categoryIds') or [] if level != 'equipment' else [], 'categories'),
        'item_locations': ('location_id', inp.get('locationIds') or [], 'locations'),
        'item_links': ('target_id', inp.get('linkedTo') or [], 'items'),
        'item_safe_for': ('station_id', inp.get('safeFor') or [] if kind == 'material' else [], 'stations'),
        'item_msds': ('msds_id', inp.get('msds') or [], 'msds'),
    }
    for table, (col, ids, ref) in rel.items():
        for x in ids:
            if not conn.execute(f'SELECT 1 FROM {ref} WHERE id = ?', (x,)).fetchone():
                raise Invalid(f'"{x}" does not exist.')
    if kind == 'attachment':
        for m in rel['item_links'][1]:
            if LEVEL_OF.get(conn.execute('SELECT kind FROM items WHERE id = ?', (m,)).fetchone()['kind']) != 'equipment':
                raise Invalid('An attachment links to machines (EQ- IDs).')
    rid, ts = inp.get('id'), now()
    with tx(conn):
        if rid:
            old = conn.execute('SELECT level FROM items WHERE id = ?', (rid,)).fetchone()
            if not old:
                raise NotFound('That item no longer exists.')
            if old['level'] != level:
                raise Invalid('An item cannot move between Equipment, Tools and Consumables; add a new one instead.')
            conn.execute('UPDATE items SET ' + ', '.join(f'{c} = ?' for c in vals) + ', updated = ? WHERE id = ?', (*vals.values(), ts, rid))
        else:
            rid = next_id(conn, level)
            sort = (conn.execute('SELECT MAX(sort) FROM items').fetchone()[0] or 0) + 1
            conn.execute('INSERT INTO items (id, sort, ' + ', '.join(vals) + ') VALUES (?, ?' + ', ?' * len(vals) + ')', (rid, sort, *vals.values()))
        for table, (col, ids, _) in rel.items():
            conn.execute(f'DELETE FROM {table} WHERE item_id = ?', (rid,))
            for i, x in enumerate(dict.fromkeys(ids)):
                if table in ('item_stations', 'item_categories', 'item_locations'):
                    conn.execute(f'INSERT INTO {table} (item_id, {col}, ord) VALUES (?,?,?)', (rid, x, i))
                else:
                    conn.execute(f'INSERT INTO {table} (item_id, {col}) VALUES (?,?)', (rid, x))
        conn.execute('INSERT OR IGNORE INTO item_state (item_id, status, updated) VALUES (?,?,?)', (rid, default_status(kind), ts))
        _hist(conn, rid, me_label(me), 'edit', '', '', 'saved by admin')
    return rid

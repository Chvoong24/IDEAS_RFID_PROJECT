"""People: profiles, the same-name check, badges and awards, lab cards and the staff People directory.
Ported from v1 (apps/reporting-google/Server.gs): same rules, SQLite instead of the Reports spreadsheet."""
import datetime
import hashlib
import hmac
import re
import secrets
import uuid

import mail_v2 as mail
from db_v2 import eph_del, eph_get, eph_put, bump, jdump, jload, now, today, tx

AFFILIATIONS = ['Student', 'Faculty', 'Staff', 'Not affiliated']
STANDINGS = ['Freshman', 'Sophomore', 'Junior', 'Senior']
DEPARTMENTS = ['CoDES', 'CiS', 'Physics', 'Studio']
EMAIL_RE = re.compile(r'^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$')


class Invalid(Exception):
    status = 400


class Forbidden(Exception):
    status = 403


def _rows(conn, sql, *args):
    return [dict(r) for r in conn.execute(sql, args)]


def norm_email(v):
    return re.sub(r'\s+', '', str(v or '').strip()).lower().removeprefix('mailto:')


def mask(email):
    u, _, d = str(email).partition('@')
    return (u[:2] + '•••' + u[-2:] if len(u) > 4 else u[:1] + '•••') + '@' + d


def by_label(me):
    return ((me.get('initials') or '') + ' (podium PIN)') if me.get('viaPin') else (me.get('email') or 'podium')


def is_staff(me):
    return me.get('role') in ('manager', 'admin', 'owner')


def is_admin(me):
    return me.get('role') in ('admin', 'owner') and not me.get('viaPin')


def own_account(me):
    if not me.get('email') or me.get('viaPin'):
        raise Forbidden('Sign in with your own Wesleyan account.')


# ---------- semesters, courses, standing ----------
def semesters(conn):
    return _rows(conn, 'SELECT id, name, start, end FROM semesters WHERE retired = 0 ORDER BY start')


def current_semester(conn, day=None):
    day, cur = day or today(), None
    for s in semesters(conn):
        if s['start'] <= day:
            cur = s
    return cur


def school_year_end(sems, day):
    y = int(day[:4])
    roll = f'{y}-05-31'
    for s in sems:
        if re.search('spring', s['name'], re.I) and s['end'][:4] == str(y):
            roll = s['end']
    return y + 1 if day > roll else y


def standing(class_year, sems, day=None):
    day = day or today()
    if not class_year:
        return ''
    if class_year == 'Grad':
        return 'Graduate'
    try:
        left = int(class_year) - school_year_end(sems, day)
    except ValueError:
        return ''
    return 'Graduated' if left < 0 else STANDINGS[max(0, 3 - left)]


def graduation_day(class_year, sems):
    if not re.fullmatch(r'\d{4}', str(class_year or '')):
        return ''
    end = f'{class_year}-05-31'
    for s in sems:
        if re.search('spring', s['name'], re.I) and s['end'][:4] == class_year:
            end = s['end']
    return end


# ---------- profiles ----------
def find_profile(conn, email):
    """The profile for this sign-in email: its own row, or the row that lists it under Other Emails."""
    email = norm_email(email)
    if not email:
        return None
    r = conn.execute('SELECT * FROM profiles WHERE email = ?', (email,)).fetchone()
    if r:
        return dict(r)
    for r in _rows(conn, "SELECT * FROM profiles WHERE other_emails LIKE ?", '%' + email + '%'):
        if email in jload(r['other_emails'], []):
            return r
    return None


def emails_of(row):
    return [row['email']] + jload(row['other_emails'], [])


def alias_map(conn):
    m = {}
    for r in _rows(conn, 'SELECT email, other_emails FROM profiles'):
        for e in jload(r['other_emails'], []):
            m[e] = r['email']
    return m


def profile_out(row, sems, with_id=False):
    o = {'email': row['email'], 'firstName': row['first_name'], 'lastName': row['last_name'],
         'name': (row['first_name'] + ' ' + row['last_name']).strip(), 'preferred': row['preferred'], 'pronouns': row['pronouns'],
         'affiliation': row['affiliation'], 'classYear': row['class_year'], 'standing': standing(row['class_year'], sems),
         'major': row['major'], 'coursesTaken': jload(row['courses_taken'], []), 'coursesCurrent': jload(row['courses_current'], []),
         'teaching': jload(row['teaching'], []), 'otherCourses': row['other_courses'], 'thesis': bool(row['thesis']),
         'department': row['department'], 'otherEmails': jload(row['other_emails'], []), 'hideFromBadges': bool(row['hide_from_badges']),
         'confirmedFor': row['confirmed_for'], 'created': row['created'], 'updated': row['updated']}
    o['graduated'] = o['standing'] == 'Graduated'
    if with_id:
        o['studentId'] = row['student_id']
    return o


def profile_values(conn, inp):
    """Checked profile values from a form (phone or podium card setup). Raises Invalid with a plain reason."""
    s = lambda k, n=200: str(inp.get(k) or '').strip()[:n]
    first, last, aff, sid = s('firstName', 60), s('lastName', 60), s('affiliation'), s('studentId', 30)
    if aff == 'Other':
        aff = 'Not affiliated'
    if not first:
        raise Invalid('Enter your first name as it is on Wesleyan records.')
    if len(first) > 50 or len(last) > 50:
        raise Invalid('Keep names under 50 characters.')
    if aff not in AFFILIATIONS:
        raise Invalid('Choose student, faculty, staff or not affiliated with Wesleyan.')
    sems, st, year = semesters(conn), s('standing'), ''
    if aff == 'Student' and st:
        if st == 'Graduate':
            year = 'Grad'
        elif st in STANDINGS:
            year = str(school_year_end(sems, today()) + 3 - STANDINGS.index(st))
        else:
            raise Invalid('Choose your year, or leave it blank.')
    if sid and not re.fullmatch(r'[A-Za-z0-9-]{3,20}', sid):
        raise Invalid('Student ID: letters and numbers only.')
    known = {r['id'] for r in _rows(conn, 'SELECT id FROM courses WHERE retired = 0')}

    def courses(v):
        return list(dict.fromkeys(str(x) for x in (v if isinstance(v, list) else []) if str(x) in known))
    dept = s('department', 80)
    if aff == 'Staff' and dept == 'Other':
        dept = s('departmentOther', 80)
    cur = current_semester(conn)
    return {'first_name': first, 'last_name': last, 'preferred': s('preferred', 80), 'pronouns': s('pronouns', 40), 'affiliation': aff,
            'class_year': year if aff == 'Student' else '', 'major': s('major', 150) if aff in ('Student', 'Faculty') else '',
            'student_id': sid if aff == 'Student' else '',
            'courses_taken': jdump(courses(inp.get('coursesTaken'))),
            'courses_current': jdump(courses(inp.get('coursesCurrent')) if aff == 'Student' else []),
            'thesis': 1 if aff == 'Student' and inp.get('thesis') else 0, 'department': dept if aff == 'Staff' else '',
            'teaching': jdump(courses(inp.get('teaching')) if aff == 'Faculty' else []),
            'other_courses': re.sub(r'\s+', ' ', s('otherCourses')) if aff in ('Student', 'Faculty') else '',
            'confirmed_for': cur['id'] if cur else '', 'updated': now(), 'hide_from_badges': 1 if inp.get('hideFromBadges') else 0}


def upsert_profile(conn, email, vals, blanks_keep=False):
    """Create or update the profile for email (or the profile it belongs to). Returns the main email."""
    found = find_profile(conn, email)
    if found:
        if blanks_keep:
            vals = {k: v for k, v in vals.items() if (v not in ('', '[]', 0) or k == 'hide_from_badges')}
        if vals:
            conn.execute('UPDATE profiles SET ' + ', '.join(f'{k} = ?' for k in vals) + ' WHERE email = ?', (*vals.values(), found['email']))
        return found['email']
    vals = dict(vals, email=norm_email(email), created=now())
    conn.execute('INSERT INTO profiles (' + ', '.join(vals) + ') VALUES (' + ', '.join('?' * len(vals)) + ')', tuple(vals.values()))
    return vals['email']


def save_profile(conn, me, inp):
    own_account(me)
    vals = profile_values(conn, inp)
    with tx(conn):
        upsert_profile(conn, me['email'], vals)


# Same name, different email: ask the person (answers kept, so nobody is asked twice).
def _name_key(r):
    return re.sub(r'\s+', ' ', (r['first_name'] + ' ' + r['last_name']).lower()).strip()


def dupe_pairs(conn):
    done = {tuple(sorted((r['email'], r['other_email']))) for r in _rows(conn, 'SELECT email, other_email FROM profile_links')}
    by_name, out = {}, []
    for r in _rows(conn, 'SELECT email, first_name, last_name FROM profiles'):
        k = _name_key(r)
        if ' ' in k:
            by_name.setdefault(k, []).append({'email': r['email'], 'name': (r['first_name'] + ' ' + r['last_name']).strip()})
    for g in by_name.values():
        for i in range(len(g)):
            for j in range(i + 1, len(g)):
                if tuple(sorted((g[i]['email'], g[j]['email']))) not in done:
                    out.append((g[i], g[j]))
    return out


def my_dupes(conn, email):
    row = find_profile(conn, email)
    if not row:
        return []
    mine = row['email']
    return [{'name': (p[1] if p[0]['email'] == mine else p[0])['name'], 'email': mask((p[1] if p[0]['email'] == mine else p[0])['email'])}
            for p in dupe_pairs(conn) if mine in (p[0]['email'], p[1]['email'])]


def _merge_rows(rows):
    """Several profile rows for one person -> one: newest non-blank value per field, earliest created, lists combined."""
    rows = sorted(rows, key=lambda r: r['updated'] or r['created'])
    out = {}
    for r in rows:
        for k, v in r.items():
            if v not in ('', None, '[]') or k not in out:
                out[k] = v
    out['created'] = min(r['created'] for r in rows)
    for k in ('courses_taken', 'other_emails'):
        out[k] = jdump(list(dict.fromkeys(x for r in rows for x in jload(r[k], []))))
    return out


def answer_same_name(conn, cfg, me, inp):
    own_account(me)
    answer = str(inp.get('answer', ''))
    if answer not in ('both', 'this', 'other', 'not_me'):
        raise Invalid('Choose an answer.')
    with tx(conn):
        mine_row = find_profile(conn, me['email'])
        if not mine_row:
            raise Invalid('Make your profile first.')
        mine, pick = mine_row['email'], None
        for p in dupe_pairs(conn):
            if mine in (p[0]['email'], p[1]['email']):
                o = p[1] if p[0]['email'] == mine else p[0]
                if mask(o['email']) == str(inp.get('email', '')):
                    pick = o
        if not pick:
            raise Invalid('That profile has already been sorted out. Reload the page.')
        other = pick['email']
        conn.execute('INSERT INTO profile_links (id, ts, email, other_email, answer, kept, name) VALUES (?,?,?,?,?,?,?)',
                     ('PL-' + uuid.uuid4().hex[:8], now(), mine, other, 'not me' if answer == 'not_me' else 'merged',
                      {'both': 'both', 'this': mine, 'other': other}.get(answer, ''), pick['name']))
        if answer == 'not_me':
            return
        keep = other if answer == 'other' else mine
        drop = mine if keep == other else other
        pair = _rows(conn, 'SELECT * FROM profiles WHERE email IN (?, ?)', mine, other)
        merged = _merge_rows(pair)
        extra = jload(merged['other_emails'], [])
        if answer == 'both' and drop not in extra:
            extra.append(drop)
        merged['email'] = keep
        merged['other_emails'] = jdump([e for e in extra if e != keep and (answer == 'both' or e != drop)])
        conn.execute('DELETE FROM profiles WHERE email IN (?, ?)', (mine, other))
        conn.execute('INSERT INTO profiles (' + ', '.join(merged) + ') VALUES (' + ', '.join('?' * len(merged)) + ')', tuple(merged.values()))
        if answer != 'both':   # badges and cards move to the email that's kept
            conn.execute('UPDATE awards SET email = ? WHERE email = ?', (keep, drop))
            conn.execute('UPDATE cards SET email = ? WHERE email = ?', (keep, drop))
    owners = owner_emails(conn, cfg)
    if owners and bump(conn, 'mail:merge', 3600, 20):
        mail.send(cfg, owners, f"IDEAS Lab: two profiles merged ({pick['name']})",
                  f"{pick['name']}, signed in as {me['email']}, said the profile for {other} is also them, and the two were merged.\n\n"
                  + ('Both emails now open the same profile.' if answer == 'both' else f'Kept only {keep}; badges from {drop} were moved to it.')
                  + f"\n\nNothing to do if that is right. If not, check People in the staff area: {cfg.PUBLIC_URL}/#/staff/people")


def delete_profile(conn, me):
    """Removes the person's profile (all their emails) and unlinks their card. Badges stay on the lab's records."""
    own_account(me)
    with tx(conn):
        row = find_profile(conn, me['email'])
        if not row:
            return
        conn.execute('DELETE FROM profiles WHERE email = ?', (row['email'],))
        for e in emails_of(row):
            conn.execute("UPDATE cards SET status = 'removed', replaced = ? WHERE status = 'active' AND email = ?", (now(), e))
        conn.execute('INSERT INTO profile_links (id, ts, email, answer, name) VALUES (?,?,?,?,?)',
                     ('PL-' + uuid.uuid4().hex[:8], now(), row['email'], 'deleted profile', (row['first_name'] + ' ' + row['last_name']).strip()))


def owner_emails(conn, cfg):
    out = [r['email'] for r in _rows(conn, "SELECT email FROM users WHERE role = 'owner'")]
    if cfg.OWNER_EMAIL and cfg.OWNER_EMAIL not in out:
        out.append(cfg.OWNER_EMAIL)
    return out


# ---------- badges ----------
def load_badges(conn, include_retired=False):
    rows = _rows(conn, 'SELECT * FROM badges' + ('' if include_retired else ' WHERE retired = 0') + ' ORDER BY ord, id')
    st, it, rq = {}, {}, {}
    for r in conn.execute('SELECT badge_id, station_id FROM badge_stations'):
        st.setdefault(r[0], []).append(r[1])
    for r in conn.execute('SELECT badge_id, item_id FROM badge_items'):
        it.setdefault(r[0], []).append(r[1])
    for r in conn.execute('SELECT badge_id, requires_id FROM badge_requires'):
        rq.setdefault(r[0], []).append(r[1])
    return [{'id': b['id'], 'name': b['name'], 'tier': b['tier'], 'useAlone': bool(b['use_alone']), 'image': b['image'],
             'description': b['description'], 'certifies': jload(b['certifies'], []), 'expires': b['expires'], 'order': b['ord'],
             'retired': bool(b['retired']), 'stationIds': st.get(b['id'], []), 'itemIds': it.get(b['id'], []), 'requires': rq.get(b['id'], [])}
            for b in rows]


def awards(conn):
    """Every award with its current status (active / expired / revoked / renewed), oldest first."""
    t, names = today(), {r['email']: r['name'] for r in _rows(conn, 'SELECT email, name FROM users')}
    out = []
    for r in _rows(conn, 'SELECT * FROM awards ORDER BY awarded, updated'):
        st = r['status']
        if st == 'active' and r['expires'] and r['expires'] < t:
            st = 'expired'
        out.append({'id': r['id'], 'email': r['email'], 'badgeId': r['badge_id'], 'awarded': r['awarded'], 'by': r['by'],
                    'byName': names.get(r['by']) or r['by'], 'expires': r['expires'], 'status': st, 'note': r['note']})
    return out


def badge_info(conn, me):
    """Your own awards, and for each badge how many hold it and their first names (people can hide their name)."""
    all_aw = awards(conn)
    see_all = is_staff(me) and not me.get('viaPin')
    first, my_emails = {}, [me.get('email')] if me.get('email') else []
    for r in _rows(conn, 'SELECT email, other_emails, first_name, hide_from_badges FROM profiles'):
        es = [r['email']] + jload(r['other_emails'], [])
        for e in es:
            first[e] = '' if (r['hide_from_badges'] and not see_all) else r['first_name']
        if me.get('email') in es:
            my_emails = es
    mine, holders = [], {}
    for a in all_aw:
        if a['email'] in my_emails and not me.get('isPodium'):
            mine.append({k: a[k] for k in ('id', 'badgeId', 'awarded', 'byName', 'expires', 'status')})
        if a['status'] != 'active':
            continue
        h = holders.setdefault(a['badgeId'], {'count': 0, 'names': []})
        h['count'] += 1
        if first.get(a['email']):
            h['names'].append(first[a['email']])
    for h in holders.values():
        h['names'].sort()
    return mine, holders


def can_award(conn, me, badge):
    """Admins / the Owner on their own account: any badge. Managers: badges of stations in their Trainer For list."""
    if not badge or not is_staff(me) or me.get('viaPin'):
        return False
    if is_admin(me):
        return True
    if me.get('role') != 'manager' or not badge['stationIds']:
        return False
    row = conn.execute('SELECT trainer_for FROM users WHERE email = ?', (me['email'],)).fetchone()
    return any(x in jload(row['trainer_for'] if row else '[]', []) for x in badge['stationIds'])


def award_expiry(badge, awarded, prof, sems):
    m = re.fullmatch(r'(\d+)m', badge['expires'] or '')
    if m:
        d = datetime.date.fromisoformat(awarded)
        months = d.month - 1 + int(m.group(1))
        y, mo = d.year + months // 12, months % 12 + 1
        day = min(d.day, [31, 29 if y % 4 == 0 and (y % 100 or y % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1])
        return datetime.date(y, mo, day).isoformat()
    if badge['expires'] == 'graduation' and prof:
        return graduation_day(prof['class_year'], sems)
    return ''


def _badge(conn, bid):
    for b in load_badges(conn):
        if b['id'] == bid:
            return b
    return None


def award_badge(conn, me, inp):
    email, badge = norm_email(inp.get('email')), _badge(conn, str(inp.get('badgeId', '')))
    if not EMAIL_RE.match(email):
        raise Invalid("Enter the person's email address.")
    if not badge:
        raise Invalid('That badge is not active.')
    if not can_award(conn, me, badge):
        raise Forbidden(f"You are not set up to award {badge['name']}. An admin can add its station to your Trainer For list.")
    held = {a['badgeId'] for a in awards(conn) if a['email'] == email and a['status'] == 'active'}
    names = {b['id']: b['name'] for b in load_badges(conn)}
    missing = [names.get(r, r) for r in badge['requires'] if r not in held]
    if missing and not inp.get('confirm'):
        return {'needsConfirm': True, 'missing': missing}
    _write_awards(conn, me, [(email, badge, 'award', missing)], str(inp.get('note', '')))
    return {}


def _write_awards(conn, me, plan, note, on=None, imported=False):
    on, ts, by, sems = on or today(), now(), by_label(me), semesters(conn)
    with tx(conn):
        for email, badge, _act, missing in plan:
            conn.execute("UPDATE awards SET status = 'renewed', updated = ?, updated_by = ? WHERE email = ? AND badge_id = ? AND status = 'active'",
                         (ts, by, email, badge['id']))
            prof = find_profile(conn, email)
            text = note[:300] + ((' ' if note else '') + '[awarded without: ' + ', '.join(missing) + ']' if missing else '')
            conn.execute('INSERT INTO awards (id, email, badge_id, awarded, by, expires, status, note, updated, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
                         ('AW-' + uuid.uuid4().hex[:8], email, badge['id'], on, by, award_expiry(badge, on, prof, sems), 'active', text, ts, by))


def award_batch(conn, me, inp):
    """Several badges to several people. Without confirm: a preview only. Prerequisites first, so one awarded in the
    same batch counts. Holders are skipped unless renew; people missing a prerequisite unless withoutPrereqs."""
    by_id = {b['id']: b for b in load_badges(conn)}
    badges, emails = [], []
    for bid in inp.get('badgeIds') or []:
        b = by_id.get(str(bid))
        if not b:
            raise Invalid('A chosen badge is not active.')
        if not can_award(conn, me, b):
            raise Forbidden(f"You are not set up to award {b['name']}.")
        if b not in badges:
            badges.append(b)
    for e in inp.get('emails') or []:
        e = norm_email(e)
        if not EMAIL_RE.match(e):
            raise Invalid(f'"{e}" is not an email address.')
        if e not in emails:
            emails.append(e)
    if not badges:
        raise Invalid('Choose at least one badge.')
    if not emails:
        raise Invalid('Choose at least one person.')
    if len(badges) * len(emails) > 2000:
        raise Invalid('That is more than 2000 awards at once. Split it into smaller groups.')
    order, seen = [], set()

    def visit(b):
        if b['id'] in seen:
            return
        seen.add(b['id'])
        for r in b['requires']:
            for x in badges:
                if x['id'] == r:
                    visit(x)
        order.append(b)
    for b in badges:
        visit(b)
    held = {(a['email'], a['badgeId']) for a in awards(conn) if a['status'] == 'active'}
    plan, counts = [], {'award': 0, 'renew': 0, 'held': 0, 'missing': 0}
    for e in emails:
        for b in order:
            missing = [by_id[r]['name'] if r in by_id else r for r in b['requires'] if (e, r) not in held]
            act = ('renew' if inp.get('renew') else 'held') if (e, b['id']) in held else ('missing' if missing and not inp.get('withoutPrereqs') else 'award')
            counts[act] += 1
            plan.append({'email': e, 'badgeId': b['id'], 'action': act, 'missing': missing})
            if act in ('award', 'renew'):
                held.add((e, b['id']))
    if not inp.get('confirm'):
        return {'preview': plan, 'counts': counts}
    go = [(x['email'], by_id[x['badgeId']], x['action'], x['missing'] if x['action'] == 'award' else []) for x in plan if x['action'] in ('award', 'renew')]
    if go:
        _write_awards(conn, me, go, str(inp.get('note', '')))
    return {'result': {'added': len(go), 'counts': counts}}


def revoke_award(conn, me, award_id, note):
    r = conn.execute('SELECT * FROM awards WHERE id = ?', (award_id,)).fetchone()
    if not r:
        raise Invalid('That award no longer exists.')
    if not can_award(conn, me, _badge(conn, r['badge_id'])):
        raise Forbidden('You are not set up to change this badge.')
    conn.execute("UPDATE awards SET status = 'revoked', note = ?, updated = ?, updated_by = ? WHERE id = ?",
                 ((r['note'] + ' | ' if r['note'] else '') + 'Revoked: ' + str(note or '')[:200], now(), by_label(me), award_id))


def import_awards(conn, me, rows):
    """Past awards (e.g. from Moodle). Admins only. rows: [{email, badgeId, awarded, expires?, name?}].
    Skips rows already recorded (same person + badge, same or later date)."""
    if not is_admin(me):
        raise Forbidden('Only Admins and the Owner can import badges.')
    if not isinstance(rows, list) or not rows:
        raise Invalid('Nothing to import.')
    if len(rows) > 3000:
        raise Invalid('Import at most 3000 rows at a time.')
    by_id, sems, ts, by = {b['id']: b for b in load_badges(conn)}, semesters(conn), now(), by_label(me)
    latest, skipped, add = {}, [], {}
    for r in _rows(conn, "SELECT email, badge_id, awarded FROM awards WHERE status != 'revoked'"):
        k = (r['email'], r['badge_id'])
        latest[k] = max(latest.get(k, ''), r['awarded'])
    for i, x in enumerate(rows):
        email, b = norm_email(x.get('email')), by_id.get(str(x.get('badgeId', '')))
        on, ex = str(x.get('awarded', '')), str(x.get('expires', '') or '')
        if not EMAIL_RE.match(email):
            skipped.append({'row': i + 1, 'email': email, 'why': 'no valid email'}); continue
        if not b:
            skipped.append({'row': i + 1, 'email': email, 'why': 'badge not active'}); continue
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', on):
            skipped.append({'row': i + 1, 'email': email, 'why': 'no valid date'}); continue
        k = (email, b['id'])
        if latest.get(k, '') >= on:
            skipped.append({'row': i + 1, 'email': email, 'why': 'already recorded'}); continue
        latest[k] = on
        add[k] = (email, b, on, ex if re.fullmatch(r'\d{4}-\d{2}-\d{2}', ex) else '', str(x.get('name', ''))[:80])
    with tx(conn):
        for (email, bid), (_, b, on, ex, name) in add.items():
            conn.execute("UPDATE awards SET status = 'renewed', updated = ?, updated_by = ? WHERE email = ? AND badge_id = ? AND status = 'active' AND awarded < ?",
                         (ts, by, email, bid, on))
            conn.execute('INSERT INTO awards (id, email, badge_id, awarded, by, expires, status, note, updated, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
                         ('AW-' + uuid.uuid4().hex[:8], email, bid, on, by, ex or award_expiry(b, on, find_profile(conn, email), sems), 'active',
                          'Imported' + (f' ({name})' if name else ''), ts, by))
    return {'added': len(add), 'skipped': skipped}


def renewal_reminders(conn, cfg):
    """Daily: anyone whose badge expires within REMIND_DAYS gets one email; the Owner gets the list."""
    t = today()
    until = (datetime.date.today() + datetime.timedelta(days=cfg.REMIND_DAYS)).isoformat()
    badges = {b['id']: b for b in load_badges(conn, True)}
    ws = {}
    for w in _rows(conn, 'SELECT leads_to, link FROM workshops WHERE retired = 0 AND leads_to IS NOT NULL'):
        ws.setdefault(w['leads_to'], w['link'])
    names = {}
    for r in _rows(conn, 'SELECT email, other_emails, first_name FROM profiles'):
        for e in [r['email']] + jload(r['other_emails'], []):
            names[e] = r['first_name']
    due, sent = [], 0
    for r in _rows(conn, "SELECT * FROM awards WHERE status = 'active' AND expires != '' AND expires >= ? AND expires <= ? AND reminded = ''", t, until):
        b = badges.get(r['badge_id']) or {'name': r['badge_id']}
        due.append(f"{names.get(r['email']) or r['email']} ({r['email']}): {b['name']}, expires {r['expires']}")
        link = ws.get(r['badge_id'])
        ok = mail.send(cfg, r['email'], f"IDEAS Lab: your {b['name']} badge expires {r['expires']}",
                       f"Hi{' ' + names[r['email']] if names.get(r['email']) else ''},\n\nYour \"{b['name']}\" badge for the IDEAS Lab expires on {r['expires']}. "
                       f"To keep using that equipment, renew it before then{': sign up here ' + link if link else ' (ask lab staff how)'}.\n\nIDEAS Lab")
        if ok:
            sent += 1
            conn.execute('UPDATE awards SET reminded = ? WHERE id = ?', (now(), r['id']))
    if due:
        mail.send(cfg, owner_emails(conn, cfg), f"IDEAS Lab: {len(due)} badge{'' if len(due) == 1 else 's'} expiring soon",
                  f'These badges expire within {cfg.REMIND_DAYS} days; each person was emailed a reminder:\n\n' + '\n'.join(due))
    return {'sent': sent, 'due': due}


# ---------- staff: the People directory ----------
def people(conn, me):
    """Everyone's profile and awards (people awarded a badge before making a profile too). Student IDs and the last
    4 digits of cards: Admins on their own account only."""
    ids, sems = is_admin(me), semesters(conn)
    by_email, out = {}, []
    for r in _rows(conn, 'SELECT * FROM profiles ORDER BY last_name, first_name'):
        p = profile_out(r, sems, ids)
        p['awards'] = []
        by_email[p['email']] = p
        out.append(p)
    alias = alias_map(conn)
    for a in awards(conn):
        p = by_email.get(alias.get(a['email'], a['email']))
        if not p:
            p = by_email[a['email']] = {'email': a['email'], 'name': '', 'firstName': '', 'noProfile': True, 'awards': []}
            out.append(p)
        p['awards'].append(a)
    for u in _rows(conn, "SELECT email, role FROM users WHERE role != 'student'"):
        if u['email'] in by_email:
            by_email[u['email']]['staffRole'] = u['role']
    for v in _rows(conn, 'SELECT email, COUNT(*) n, MAX(ts) last FROM visits GROUP BY email'):
        p = by_email.get(alias.get(v['email'], v['email']))
        if p:
            p['visits'], p['lastSeen'] = p.get('visits', 0) + v['n'], max(p.get('lastSeen', ''), v['last'])
    for c in _rows(conn, "SELECT email, last4 FROM cards WHERE status = 'active'"):
        p = by_email.get(alias.get(c['email'], c['email']))
        if p:
            p['card'] = True
            if ids:
                p['cardLast4'] = c['last4']
    for a, b in dupe_pairs(conn):
        for x, y in ((a, b), (b, a)):
            if x['email'] in by_email:
                by_email[x['email']].setdefault('sameName', []).append(y['email'])
    return out


# ---------- lab cards (swiped at the podium) ----------
def card_secret(cfg):
    f = cfg.DATA_DIR / 'card_secret'
    if not f.exists():
        cfg.DATA_DIR.mkdir(parents=True, exist_ok=True)
        f.write_text(secrets.token_hex(32))
        try:
            f.chmod(0o600)
        except OSError:
            pass
    return f.read_text().strip()


def card_norm(card):
    c = re.sub(r'[^0-9A-Za-z]', '', str(card or ''))
    if not 4 <= len(c) <= 40:
        raise Invalid('That card could not be read. Try again.')
    return c.upper()


def card_hash(cfg, card):
    return hmac.new(card_secret(cfg).encode(), card.encode(), hashlib.sha256).hexdigest()


def token_hash(t):
    return hashlib.sha256(('cardconfirm:' + str(t)).encode()).hexdigest()


def _need_podium(me):
    if not me.get('isPodium') and not is_staff(me):
        raise Forbidden('Cards are swiped at the lab podium.')


def link_card(conn, h, last4, email, by):
    ts = now()
    conn.execute("UPDATE cards SET status = 'replaced', replaced = ? WHERE status = 'active' AND (card_hash = ? OR email = ?)", (ts, h, email))
    conn.execute("INSERT INTO cards (card_hash, last4, email, linked, status, by) VALUES (?,?,?,?, 'active', ?)", (h, last4, email, ts, by or ''))


def card_swipe(conn, cfg, me, card):
    """A known card logs a visit and returns the welcome; an unknown one returns a ticket for first-time setup."""
    _need_podium(me)
    c = card_norm(card)
    h = card_hash(cfg, c)
    row = conn.execute("SELECT * FROM cards WHERE card_hash = ? AND status = 'active'", (h,)).fetchone()
    if not row:
        ticket = secrets.token_urlsafe(18)
        eph_put(conn, 'cardset:' + ticket, {'hash': h, 'last4': c[-4:]}, 1800)
        return {'known': False, 'ticket': ticket}
    email = row['email']
    p = find_profile(conn, email)
    conn.execute('INSERT INTO visits (ts, email) VALUES (?,?)', (now(), email))
    es = emails_of(p) if p else [email]
    names = {b['id']: b['name'] for b in load_badges(conn, True)}
    held = sorted({names.get(a['badgeId'], a['badgeId']) for a in awards(conn) if a['status'] == 'active' and a['email'] in es})
    swipe = secrets.token_urlsafe(18)
    eph_put(conn, 'swipe:' + swipe, {'email': email}, cfg.SWIPE_SECONDS)
    first = p['first_name'] if p else ''
    pref = (p['preferred'].split(',')[0].strip() if p else '')
    return {'known': True, 'swipe': swipe, 'person': {'name': pref or first or email.split('@')[0],
            'fullName': (first + ' ' + (p['last_name'] if p else '')).strip(), 'pronouns': p['pronouns'] if p else '', 'badges': held, 'profile': bool(p)}}


def swipe_who(conn, swipe):
    v = eph_get(conn, 'swipe:' + str(swipe or '')) if swipe else None
    return (v or {}).get('email', '')


def card_prefill(conn, me, ticket, email):
    """Podium setup form: the name on record for a Wesleyan email we know (3 lookups per swipe at most)."""
    _need_podium(me)
    if not eph_get(conn, 'cardset:' + str(ticket)):
        raise Invalid('That took too long. Swipe your card again.')
    if not bump(conn, 'cardpre:' + str(ticket), 1800, 3):
        return {'known': False}
    e = norm_email(email)
    p = find_profile(conn, e) if e.endswith('@wesleyan.edu') else None
    return {'known': True, 'firstName': p['first_name'], 'lastName': p['last_name']} if p else {'known': False}


def card_setup(conn, cfg, me, ticket, inp):
    """First swipe: Wesleyan people get an email link to confirm on their own account; people not affiliated with
    Wesleyan are approved on the spot by staff (podium PIN)."""
    _need_podium(me)
    tk = eph_get(conn, 'cardset:' + str(ticket))
    if not tk:
        raise Invalid('That took too long. Swipe your card again.')
    email, vals = norm_email(inp.get('email')), profile_values(conn, inp)
    if not EMAIL_RE.match(email):
        raise Invalid('Enter your email address.')
    wes = email.endswith('@' + cfg.ALLOWED_DOMAIN)
    if vals['affiliation'] != 'Not affiliated' and not wes:
        raise Invalid(f'Use your @{cfg.ALLOWED_DOMAIN} email. (Not affiliated with Wesleyan? Choose that instead.)')
    name = vals['preferred'].split(',')[0].strip() or vals['first_name']
    if not wes or vals['affiliation'] == 'Not affiliated':
        if not is_staff(me):
            return {'needPin': True}
        with tx(conn):
            main = upsert_profile(conn, email, vals, blanks_keep=True)
            link_card(conn, tk['hash'], tk['last4'], main, by_label(me))
        eph_del(conn, 'cardset:' + str(ticket))
        return {'done': True, 'name': name}
    if not mail.enabled(cfg):
        raise Invalid('Card setup emails are not switched on yet. Ask a staff member to finish it.')
    if not bump(conn, 'mail:cardsetup', 3600, 60):
        raise Invalid('Too many setup emails this hour. Ask a staff member, or try again later.')
    raw = secrets.token_urlsafe(32)
    with tx(conn):
        conn.execute("UPDATE card_setups SET status = 'replaced' WHERE status = 'pending' AND email = ?", (email,))
        conn.execute("INSERT INTO card_setups (id, ts, card_hash, last4, email, data, token_hash, status) VALUES (?,?,?,?,?,?,?, 'pending')",
                     ('CU-' + uuid.uuid4().hex[:8], now(), tk['hash'], tk['last4'], email, jdump(vals), token_hash(raw)))
    eph_del(conn, 'cardset:' + str(ticket))
    mail.send(cfg, email, 'IDEAS Lab: finish setting up your card',
              f'Hi {name},\n\nTo finish linking your card to the IDEAS Lab, open this link on your phone or computer (signed in with {email}):\n\n'
              f'{cfg.PUBLIC_URL}/#/card-confirm/{raw}\n\nThe link works for {cfg.CARD_CONFIRM_HOURS} hours. If you did not just swipe a card at the '
              'IDEAS Lab podium, ignore this email; nothing will be linked.\n\nIDEAS Lab')
    return {'pending': True, 'email': mask(email)}


def card_confirm(conn, cfg, me, raw):
    """The emailed link, opened signed in as that email: saves the profile and links the card."""
    if not me.get('email') or me.get('viaPin') or me.get('isPodium'):
        raise Forbidden('Open this link on your own phone or computer, signed in with your Wesleyan account.')
    with tx(conn):
        row = conn.execute('SELECT * FROM card_setups WHERE token_hash = ?', (token_hash(raw),)).fetchone()
        if not row:
            raise Invalid('That link is not valid.')
        if row['status'] == 'confirmed':
            return {'ok': True, 'already': True}
        if row['status'] != 'pending':
            raise Invalid('That link was replaced by a newer one. Use the latest email, or swipe your card again.')
        age = datetime.datetime.now(datetime.timezone.utc) - datetime.datetime.fromisoformat(row['ts'].replace('Z', '+00:00'))
        if age.total_seconds() > cfg.CARD_CONFIRM_HOURS * 3600:
            conn.execute("UPDATE card_setups SET status = 'expired' WHERE id = ?", (row['id'],))
            raise Invalid('That link has expired. Swipe your card at the podium again.')
        mine = find_profile(conn, me['email'])
        if not (me['email'] == row['email'] or (mine and row['email'] in emails_of(mine))):
            raise Forbidden(f"This link is for {mask(row['email'])}, but you are signed in as {me['email']}. Sign in with that account and open the link again.")
        main = upsert_profile(conn, row['email'], jload(row['data'], {}), blanks_keep=True)
        link_card(conn, row['card_hash'], row['last4'], main, me['email'])
        conn.execute("UPDATE card_setups SET status = 'confirmed', confirmed = ? WHERE id = ?", (now(), row['id']))
    return {'ok': True}

"""IDEAS Lab Reporting v2 - the web API (Flask), run on the Raspberry Pi.

Replaces apps/reporting-google/Server.gs. It serves the JSON API under /api, the built React app (apps/web_v2/dist),
station/item photos and MSDS PDFs.

Run for development:   MS_DEV_LOGIN=1 python apps/api_v2/server_v2.py
Run on the Pi:         gunicorn -w 2 -b 127.0.0.1:8000 'server_v2:create_app()'   (see apps/api_v2/README_v2.md)
"""
import pathlib
import secrets
import sys
import time

import hashlib

from flask import Flask, Response, abort, g, jsonify, request, send_from_directory, session

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import auth_v2 as auth          # noqa: E402
import data_v2 as data          # noqa: E402
import db_v2 as db              # noqa: E402
import domain_v2 as dom         # noqa: E402
import lab_v2 as lab            # noqa: E402
import people_v2 as people      # noqa: E402
from config_v2 import Config    # noqa: E402


def _secret_key(cfg):
    """A random key made on first run and kept in the data folder (never in the repo). Signs the session cookie."""
    f = cfg.DATA_DIR / 'session_secret'
    if not f.exists():
        cfg.DATA_DIR.mkdir(parents=True, exist_ok=True)
        f.write_text(secrets.token_hex(32))
        try:
            f.chmod(0o600)
        except OSError:
            pass
    return f.read_text().strip()


def create_app(cfg=None, google_fetch=None):
    cfg = cfg or Config()
    app = Flask(__name__, static_folder=None)
    app.config.update(SECRET_KEY=_secret_key(cfg), SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE='Lax',
                      SESSION_COOKIE_SECURE=not (cfg.DEV_LOGIN or cfg.TESTING), MAX_CONTENT_LENGTH=12 * 1024 * 1024,
                      PERMANENT_SESSION_LIFETIME=60 * 60 * 24 * 30)
    app.ms = cfg
    conn0 = db.connect(cfg.DB_PATH)
    db.init_db(conn0)
    conn0.close()

    # ---------- per request ----------
    def conn():
        if 'db' not in g:
            g.db = db.connect(cfg.DB_PATH)
        return g.db

    @app.teardown_appcontext
    def _close(_):
        c = g.pop('db', None)
        if c:
            c.close()

    def me():
        """The person asking: {} when nobody is signed in (the podium before a PIN)."""
        if 'me' in g:
            return g.me
        m = {}
        if session.get('via_pin'):
            if time.time() - session.get('seen', 0) > cfg.PIN_IDLE_SECONDS:
                session.clear()
            else:
                session['seen'] = time.time()
                m = {'role': 'manager', 'viaPin': True, 'initials': session.get('initials', ''), 'email': ''}
        elif session.get('email'):
            row = conn().execute('SELECT * FROM users WHERE email = ?', (session['email'],)).fetchone()
            if row:
                m = {'email': row['email'], 'name': row['name'], 'role': row['role'], 'initials': row['initials'], 'viaPin': False}
            else:
                session.clear()
        tok = request.cookies.get('ms_podium')
        if tok and conn().execute('SELECT 1 FROM podium_devices WHERE token_hash = ? AND revoked = 0', (podium_hash(tok),)).fetchone():
            m = dict(m, isPodium=True)
        g.me = m
        return m

    def podium_hash(tok):
        return hashlib.sha256(('podium:' + tok).encode()).hexdigest()

    def body():
        data = request.get_json(silent=True)
        return data if isinstance(data, dict) else {}

    def ok(**extra):
        return jsonify({'ok': True, **extra})

    @app.errorhandler(auth.AuthError)
    @app.errorhandler(auth.Forbidden)
    @app.errorhandler(dom.Invalid)
    @app.errorhandler(dom.NotFound)
    @app.errorhandler(dom.Forbidden)
    @app.errorhandler(people.Invalid)
    @app.errorhandler(people.Forbidden)
    def _err(e):
        return jsonify(ok=False, error=str(e)), e.status

    @app.after_request
    def _headers(resp):
        resp.headers.setdefault('X-Content-Type-Options', 'nosniff')
        resp.headers.setdefault('Referrer-Policy', 'same-origin')
        if request.path.startswith('/api/'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    def staff(own=False):
        auth.require(me(), 'manager', own)

    def admin():
        auth.require(me(), 'admin', own_account=True)

    # ---------- signing in ----------
    def sign_in(email, name):
        c, now = conn(), db.now()
        row = c.execute('SELECT role FROM users WHERE email = ?', (email,)).fetchone()
        role = 'owner' if cfg.OWNER_EMAIL and email == cfg.OWNER_EMAIL else (row['role'] if row else 'student')
        c.execute('INSERT INTO users (email, name, role, created, last_seen) VALUES (?,?,?,?,?) '
                  'ON CONFLICT(email) DO UPDATE SET name = CASE WHEN length(excluded.name) > 0 THEN excluded.name ELSE users.name END, '
                  'role = excluded.role, last_seen = excluded.last_seen', (email, name, role, now, now))
        session.clear()
        session.permanent = True
        session['email'] = email
        g.pop('me', None)

    @app.post('/api/auth/google')
    def auth_google():
        info = auth.verify_google_token(body().get('credential', ''), cfg.GOOGLE_CLIENT_ID, cfg.ALLOWED_DOMAIN, google_fetch)
        sign_in(info['email'], info['name'])
        return ok(me=me())

    @app.post('/api/auth/dev')
    def auth_dev():
        """Local testing only (MS_DEV_LOGIN=1): sign in as any @<domain> address without Google."""
        if not cfg.DEV_LOGIN:
            abort(404)
        email = str(body().get('email', '')).strip().lower()
        if not email.endswith('@' + cfg.ALLOWED_DOMAIN):
            raise auth.AuthError('Use an @' + cfg.ALLOWED_DOMAIN + ' address.')
        sign_in(email, body().get('name', ''))
        return ok(me=me())

    @app.post('/api/auth/pin')
    def auth_pin():
        b = body()
        stored = db.get_setting(conn(), 'podium_pin')
        initials = str(b.get('initials', '')).strip().upper()
        if not stored:
            raise auth.AuthError('The podium PIN has not been set yet (an admin sets it in Admin > Podium PIN).')
        if not (1 <= len(initials) <= 4 and initials.isalpha()):
            raise dom.Invalid('Type your initials (letters only).')
        if not me().get('isPodium') and not cfg.TESTING:
            raise auth.Forbidden('The staff PIN works on the lab podium only. Staff sign in with their own Wesleyan account elsewhere.')
        c = conn()
        if db.eph_get(c, 'pinlock'):
            raise auth.AuthError('Too many tries. Wait a minute.')
        time.sleep(0.3)   # slows down guessing
        if not auth.check_pin(str(b.get('pin', '')), stored):
            if not db.bump(c, 'pinfail', 600, 4):
                db.eph_put(c, 'pinlock', 1, 60)
                db.eph_del(c, 'pinfail')
                raise auth.AuthError('Too many tries. Wait 60 seconds.')
            raise auth.AuthError('Wrong PIN.')
        db.eph_del(c, 'pinfail')
        session.clear()
        session.update(via_pin=True, initials=initials, seen=time.time())
        g.pop('me', None)
        return ok(me=me())

    @app.post('/api/auth/logout')
    def logout():
        session.clear()
        return ok()

    # ---------- reading ----------
    @app.get('/api/state')
    def state():
        return jsonify(dom.build_state(conn(), me(), cfg))

    @app.get('/api/me')
    def who():
        return jsonify(me())

    # ---------- reports ----------
    @app.post('/api/reports')
    def new_report():
        return ok(**dom.create_report(conn(), cfg, me(), body()))

    @app.patch('/api/reports/<rid>')
    def change_report(rid):
        staff()
        dom.update_report(conn(), me(), rid, body())
        return ok()

    @app.get('/api/reports/<rid>/photo')
    def report_photo(rid):
        staff()
        r = conn().execute('SELECT photo_file FROM reports WHERE id = ?', (rid,)).fetchone()
        if not r or not r['photo_file']:
            abort(404)
        return send_from_directory(cfg.PHOTO_DIR / 'reports', r['photo_file'], max_age=0)

    # ---------- staff: live state ----------
    @app.post('/api/items/<iid>/status')
    def item_status(iid):
        staff()
        b = body()
        dom.set_status(conn(), me(), iid, b.get('status'), str(b.get('note', ''))[:500])
        return ok()

    @app.post('/api/items/<iid>/count')
    def item_count(iid):
        staff()
        dom.count_item(conn(), me(), iid, body())
        return ok()

    # ---------- announcements ----------
    @app.post('/api/notes')
    def note_save():
        staff()
        return ok(id=dom.save_note(conn(), me(), body()))

    @app.delete('/api/notes/<nid>')
    def note_remove(nid):
        staff()
        dom.remove_note(conn(), me(), nid)
        return ok()

    # ---------- photos (stations, locations, items) ----------
    def photo_target_ok(t):
        c = conn()
        if t.startswith('station:'):
            return c.execute('SELECT 1 FROM stations WHERE id = ?', (t[8:],)).fetchone()
        if t.startswith('place:'):
            return c.execute('SELECT 1 FROM locations WHERE id = ?', (t[6:],)).fetchone()
        return c.execute('SELECT 1 FROM items WHERE id = ?', (t,)).fetchone()

    @app.put('/api/photos/<path:target>')
    def photo_set(target):
        staff(own=True)
        if not photo_target_ok(target):
            raise dom.NotFound('That no longer exists.')
        c, safe = conn(), target.replace(':', '_').replace('/', '_')
        data = body().get('dataUrl', '')
        old = c.execute('SELECT file FROM photos WHERE target = ?', (target,)).fetchone()
        if not data:
            c.execute('DELETE FROM photos WHERE target = ?', (target,))
        else:
            fn = dom.save_data_url(data, cfg.PHOTO_DIR / 'items', safe + '-' + secrets.token_hex(4), cfg.MAX_PHOTO_BYTES)
            c.execute('INSERT INTO photos (target, file, updated, updated_by) VALUES (?,?,?,?) ON CONFLICT(target) DO UPDATE SET '
                      'file = excluded.file, updated = excluded.updated, updated_by = excluded.updated_by', (target, fn, db.now(), me()['email']))
        if old:
            (cfg.PHOTO_DIR / 'items' / old['file']).unlink(missing_ok=True)
        return ok()

    @app.get('/photos/<path:target>')
    def photo_get(target):
        r = conn().execute('SELECT file FROM photos WHERE target = ?', (target,)).fetchone()
        if not r:
            abort(404)
        return send_from_directory(cfg.PHOTO_DIR / 'items', r['file'], max_age=3600)

    @app.get('/msds/<path:name>')
    def msds_file(name):
        if not conn().execute('SELECT 1 FROM msds WHERE file = ? AND retired = 0', (name,)).fetchone():
            abort(404)
        return send_from_directory(cfg.MSDS_DIR, name, mimetype='application/pdf', max_age=3600)


    # ---------- reports: staff extras ----------
    @app.post('/api/reports/<rid>/reveal')
    def report_reveal(rid):
        staff()
        return ok(**dom.reveal(conn(), me(), rid))

    @app.post('/api/reports/<rid>/clear-flagged')
    def report_clear(rid):
        staff()
        return ok(**dom.clear_flagged(conn(), me(), rid))

    @app.post('/api/items/<iid>/damaged')
    def item_damaged(iid):
        staff()
        b = body()
        dom.set_damaged(conn(), me(), iid, bool(b.get('on')), str(b.get('note', '')))
        return ok()

    @app.post('/api/items/<iid>/expires')
    def item_expires(iid):
        staff()
        dom.set_expires(conn(), me(), iid, body().get('value'))
        return ok()

    @app.get('/api/items/<iid>/history')
    def item_history(iid):
        staff()
        return jsonify([dict(r) for r in conn().execute('SELECT ts, by, change, old, new, note FROM item_history WHERE item_id = ? ORDER BY id DESC LIMIT 50', (iid,))])

    # ---------- profiles ----------
    @app.post('/api/profile')
    def profile_save():
        people.save_profile(conn(), me(), body())
        return ok()

    @app.post('/api/profile/same-name')
    def profile_same():
        people.answer_same_name(conn(), cfg, me(), body())
        return ok()

    @app.delete('/api/profile')
    def profile_delete():
        people.delete_profile(conn(), me())
        return ok()

    # ---------- lab cards (podium) ----------
    @app.post('/api/cards/swipe')
    def card_swipe():
        return ok(**people.card_swipe(conn(), cfg, me(), body().get('card')))

    @app.post('/api/cards/prefill')
    def card_prefill():
        b = body()
        return ok(**people.card_prefill(conn(), me(), b.get('ticket'), b.get('email')))

    @app.post('/api/cards/setup')
    def card_setup():
        b = body()
        return ok(**people.card_setup(conn(), cfg, me(), b.get('ticket'), b.get('profile') or {}))

    @app.post('/api/cards/confirm')
    def card_confirm():
        return ok(**people.card_confirm(conn(), cfg, me(), body().get('token')))

    # ---------- badges ----------
    @app.post('/api/awards')
    def award():
        staff()
        return ok(**people.award_badge(conn(), me(), body()))

    @app.post('/api/awards/batch')
    def award_batch():
        staff()
        return ok(**people.award_batch(conn(), me(), body()))

    @app.post('/api/awards/<aid>/revoke')
    def award_revoke(aid):
        staff()
        people.revoke_award(conn(), me(), aid, body().get('note', ''))
        return ok()

    @app.post('/api/awards/import')
    def award_import():
        admin()
        b = body()
        rows = b.get('rows')
        if rows is None and b.get('csv'):
            byname = {x['name'].lower(): x['id'] for x in people.load_badges(conn())}
            rows = [dict(r, badgeId=r['badge'] if r['badge'].upper().startswith('BG-') else byname.get(r['badge'].lower(), r['badge']))
                    for r in data.parse_awards_csv(b['csv'])]
        return ok(result=people.import_awards(conn(), me(), rows))

    @app.get('/api/people')
    def people_list():
        staff()
        return jsonify(people.people(conn(), me()))

    # ---------- workshops (Calendly) ----------
    @app.get('/api/workshops/<sid>/people')
    def workshop_people(sid):
        staff()
        return jsonify(lab.workshop_invitees(conn(), cfg, me(), sid, getattr(cfg, 'CAL_INVITEES', None)))

    @app.post('/api/admin/calendly/refresh')
    def cal_refresh():
        admin()
        if not lab.cal_on(cfg):
            raise dom.Invalid('Calendly is not connected (MS_CALENDLY_TOKEN is not set on the Pi).')
        return ok(**lab.cal_refresh(conn(), cfg))

    # ---------- maintenance ----------
    @app.post('/api/maintenance/done')
    def maint_done():
        staff()
        lab.complete_task(conn(), me(), body())
        return ok()

    @app.post('/api/maintenance/<lid>/undo')
    def maint_undo(lid):
        staff()
        lab.undo_task(conn(), me(), lid)
        return ok()

    @app.post('/api/me/initials')
    def my_initials():
        staff()
        lab.set_initials(conn(), me(), body().get('initials'))
        return ok()

    # ---------- data ----------
    @app.get('/api/export/<what>.csv')
    def export(what):
        staff()
        if what not in data.EXPORTS:
            abort(404)
        if what == 'awards' and not people.is_admin(me()):
            raise auth.Forbidden('Admins only.')
        text = data.EXPORTS[what](conn())
        return Response(text, mimetype='text/csv', headers={'Content-Disposition': f'attachment; filename="{what}-{db.today()}.csv"'})

    @app.get('/api/admin/backups')
    def backup_list():
        admin()
        return jsonify(data.backups(conn(), cfg))

    @app.post('/api/admin/backups')
    def backup_now():
        admin()
        return ok(**data.backup(conn(), cfg, me()['email']))

    @app.get('/api/admin/backups/<name>')
    def backup_get(name):
        admin()
        if not conn().execute('SELECT 1 FROM backups WHERE file = ?', (name,)).fetchone():
            abort(404)
        return send_from_directory(cfg.BACKUP_DIR, name, as_attachment=True, max_age=0)

    @app.post('/api/admin/import/participants')
    def import_participants():
        admin()
        b = body()
        return ok(result=data.import_participants(conn(), me(), b.get('csv', ''), bool(b.get('apply')), str(b.get('skip', ''))))

    @app.get('/api/admin/retired')
    def retired_list():
        admin()
        c, out = conn(), {}
        for t in ('items', 'stations', 'categories', 'locations', 'msds', *lab.LIST_TABLES):
            name = {'maintenance_tasks': 'task', 'common_reports': 'label'}.get(t, 'name')
            cols = 'day AS name' if t == 'schedule' else f'{name} AS name'
            out[t] = [dict(r) for r in c.execute(f'SELECT id, {cols} FROM {t} WHERE retired = 1 ORDER BY id')]
        return jsonify(out)

    @app.post('/api/admin/settings')
    def admin_settings():
        admin()
        b = body()
        if 'incidentEmail' in b:
            v = ', '.join(e for e in (x.strip() for x in str(b['incidentEmail']).replace(';', ',').split(',')) if e)
            if v and not all(people.EMAIL_RE.match(e) for e in v.split(', ')):
                raise dom.Invalid('Incident email: email addresses separated by commas.')
            db.set_setting(conn(), 'incident_email', v)
        return ok()

    # ---------- podium computers ----------
    @app.post('/api/admin/podium')
    def podium_make():
        admin()
        tok = secrets.token_urlsafe(32)
        name = str(body().get('name') or 'Podium')[:60]
        conn().execute('INSERT INTO podium_devices (token_hash, name, created, by) VALUES (?,?,?,?)', (podium_hash(tok), name, db.now(), me()['email']))
        resp = ok()
        resp.set_cookie('ms_podium', tok, max_age=60 * 60 * 24 * 3650, httponly=True, samesite='Lax', secure=not (cfg.DEV_LOGIN or cfg.TESTING))
        return resp

    @app.get('/api/admin/podium')
    def podium_list():
        admin()
        return jsonify([{'id': r['token_hash'][:12], 'name': r['name'], 'created': r['created'], 'by': r['by'], 'revoked': bool(r['revoked'])}
                        for r in conn().execute('SELECT * FROM podium_devices ORDER BY created DESC')])

    @app.post('/api/admin/podium/<pid>/revoke')
    def podium_revoke(pid):
        admin()
        conn().execute('UPDATE podium_devices SET revoked = 1 WHERE substr(token_hash, 1, 12) = ?', (pid,))
        return ok()

    # ---------- admin ----------
    @app.post('/api/admin/items')
    def admin_item():
        admin()
        return ok(id=dom.save_item(conn(), me(), body()))

    @app.post('/api/admin/<table>')
    def admin_simple(table):
        admin()
        if table in lab.LIST_TABLES:
            return ok(id=lab.save_list(conn(), table, body()))
        return ok(id=dom.save_simple(conn(), table, body()))

    @app.post('/api/admin/<table>/<rid>/retire')
    def admin_retire(table, rid):
        admin()
        dom.retire(conn(), table, rid, body().get('retired', True) is not False)
        return ok()

    @app.get('/api/admin/users')
    def users_list():
        admin()
        return jsonify([dict(dict(r), trainer_for=db.jload(r['trainer_for'], []), maintains=db.jload(r['maintains'], []))
                        for r in conn().execute('SELECT email, name, role, initials, last_seen, trainer_for, maintains FROM users ORDER BY role DESC, email')])

    @app.post('/api/admin/users')
    def users_save():
        admin()
        b, c = body(), conn()
        email, role = str(b.get('email', '')).strip().lower(), b.get('role')
        if not email.endswith('@' + cfg.ALLOWED_DOMAIN):
            raise dom.Invalid('Use an @' + cfg.ALLOWED_DOMAIN + ' address.')
        if role not in auth.ROLES or role == 'owner' or (role == 'admin' and me()['role'] != 'owner'):
            raise auth.Forbidden('Only the Owner can make Admins, and the Owner is set on the server.')
        if email == cfg.OWNER_EMAIL or email == me()['email']:
            raise dom.Invalid('You cannot change that account here.')
        c.execute('INSERT INTO users (email, name, role, initials, created) VALUES (?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET '
                  'role = excluded.role, initials = CASE WHEN length(excluded.initials) > 0 THEN excluded.initials ELSE users.initials END, '
                  'name = CASE WHEN length(excluded.name) > 0 THEN excluded.name ELSE users.name END',
                  (email, str(b.get('name', ''))[:100], role, str(b.get('initials', '')).upper()[:4], db.now()))
        # Trainer For (stations whose badges a manager may award) and Maintains (stations / machines they look after)
        for key, col, tables in (('trainerFor', 'trainer_for', ('stations',)), ('maintains', 'maintains', ('stations', 'items'))):
            if key in b:
                ids = [x for x in (b.get(key) or []) if any(c.execute(f'SELECT 1 FROM {t} WHERE id = ?', (x,)).fetchone() for t in tables)]
                c.execute(f'UPDATE users SET {col} = ? WHERE email = ?', (db.jdump(ids), email))
        return ok()

    @app.post('/api/admin/pin')
    def set_pin():
        admin()
        pin = body().get('pin')
        if not auth.valid_new_pin(pin):
            raise dom.Invalid('The PIN must be 6 to 12 digits.')
        db.set_setting(conn(), 'podium_pin', auth.hash_pin(pin))
        return ok()

    # ---------- the React app ----------
    @app.get('/')
    @app.get('/<path:p>')
    def web(p='index.html'):
        if p.startswith('api/'):
            abort(404)
        f = cfg.WEB_DIR / p
        if not f.is_file():
            p = 'index.html'
        if not (cfg.WEB_DIR / p).is_file():
            return 'The front end has not been built yet (python tools/build_web_v2.py).', 503
        return send_from_directory(cfg.WEB_DIR, p, max_age=0 if p == 'index.html' else 3600)

    return app


if __name__ == '__main__':
    create_app().run(host='127.0.0.1', port=8000, debug=False)

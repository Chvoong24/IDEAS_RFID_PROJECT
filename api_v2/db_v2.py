"""SQLite helpers: one connection per request, the schema, IDs and small conversions."""
import datetime
import json
import pathlib
import re
import sqlite3

SCHEMA = pathlib.Path(__file__).resolve().parent / 'schema_v2.sql'
SCHEMA_VERSION = 2

# ID prefixes and widths (same as the sheet): EQ-0001, ST-01, LOC-001, SD-001 ...
PREFIX = {
    'equipment': ('EQ-', 4), 'tool': ('TL-', 4), 'consumable': ('CS-', 4),
    'stations': ('ST-', 2), 'categories': ('CT-', 2), 'locations': ('LOC-', 3), 'msds': ('SD-', 3),
    'common_reports': ('CR-', 2), 'courses': ('CO-', 2), 'semesters': ('SM-', 2), 'badges': ('BG-', 2),
    'workshops': ('WS-', 2), 'schedule': ('SC-', 2), 'maintenance_tasks': ('MT-', 2),
}


def now():
    return datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%f')[:-3] + 'Z'


def today():
    return datetime.date.today().isoformat()


def connect(path):
    path = pathlib.Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=10, isolation_level=None)   # autocommit; use `with tx(conn)` for groups
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA foreign_keys = ON')
    conn.execute('PRAGMA journal_mode = WAL')     # readers don't block the writer (podium + phones at once)
    conn.execute('PRAGMA busy_timeout = 5000')
    return conn


class tx:
    """with tx(conn): ...  -> one transaction (all or nothing)."""
    def __init__(self, conn):
        self.conn = conn

    def __enter__(self):
        self.conn.execute('BEGIN IMMEDIATE')
        return self.conn

    def __exit__(self, kind, *_):
        self.conn.execute('ROLLBACK' if kind else 'COMMIT')
        return False


# Columns added after version 1 (a database made by an earlier v2 gets them on start-up).
ADDED_COLUMNS = {
    'reports': {'reporter_id': "TEXT NOT NULL DEFAULT ''", 'common_id': "TEXT NOT NULL DEFAULT ''", 'flagged': "TEXT NOT NULL DEFAULT '[]'",
                'station_ids': "TEXT NOT NULL DEFAULT '[]'"},
    'users': {'trainer_for': "TEXT NOT NULL DEFAULT '[]'", 'maintains': "TEXT NOT NULL DEFAULT '[]'"},
}


def init_db(conn):
    conn.executescript(SCHEMA.read_text(encoding='utf-8'))
    for table, cols in ADDED_COLUMNS.items():
        have = {r[1] for r in conn.execute(f'PRAGMA table_info({table})')}
        for col, decl in cols.items():
            if col not in have:
                conn.execute(f'ALTER TABLE {table} ADD COLUMN {col} {decl}')
    conn.execute(f'PRAGMA user_version = {SCHEMA_VERSION}')


def next_id(conn, kind):
    """The next free ID for a table or item level, e.g. next_id(conn, 'tool') -> 'TL-0081'."""
    prefix, width = PREFIX[kind]
    table = 'items' if kind in ('equipment', 'tool', 'consumable') else kind
    best = 0
    for (rid,) in conn.execute(f'SELECT id FROM {table} WHERE id LIKE ?', (prefix + '%',)):
        m = re.match(re.escape(prefix) + r'(\d+)$', rid)
        if m:
            best = max(best, int(m.group(1)))
    return prefix + str(best + 1).zfill(width)


def jload(s, default=None):
    try:
        v = json.loads(s) if s else default
    except ValueError:
        v = default
    return default if v is None else v


def jdump(v):
    return json.dumps(v, ensure_ascii=False)


def get_setting(conn, key, default=''):
    row = conn.execute('SELECT value FROM settings WHERE key = ?', (key,)).fetchone()
    return row['value'] if row else default


def set_setting(conn, key, value):
    conn.execute('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', (key, value))


# ---------- short-lived values (swipes, card tickets, counters) ----------
def eph_get(conn, key):
    import time
    row = conn.execute('SELECT value, expires FROM ephemeral WHERE key = ?', (key,)).fetchone()
    if not row or row['expires'] < time.time():
        return None
    return jload(row['value'])


def eph_put(conn, key, value, seconds):
    import time
    conn.execute('INSERT INTO ephemeral (key, value, expires) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, expires=excluded.expires',
                 (key, jdump(value), time.time() + seconds))
    if hash(key) % 50 == 0:
        conn.execute('DELETE FROM ephemeral WHERE expires < ?', (time.time(),))


def eph_del(conn, key):
    conn.execute('DELETE FROM ephemeral WHERE key = ?', (key,))


def bump(conn, key, seconds, limit):
    """Count one event under key within a window. Returns False (and counts nothing) once `limit` is reached."""
    import time
    times = [t for t in (eph_get(conn, key) or []) if t > time.time() - seconds]
    if len(times) >= limit:
        return False
    times.append(time.time())
    eph_put(conn, key, times, seconds)
    return True

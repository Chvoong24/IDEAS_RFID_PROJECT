-- IDEAS Lab Reporting v2: the SQLite database (lives on the Raspberry Pi).
-- SQLite is the source of truth: the Asset List sheet is imported once (tools/import_sheet_v2.py), then admins edit
-- items in the app. Live state (counts, statuses, reports) is kept apart from what an item IS.
PRAGMA foreign_keys = ON;

-- ---------- What the lab has ----------
CREATE TABLE IF NOT EXISTS stations (
  id           TEXT PRIMARY KEY,            -- ST-01
  name         TEXT NOT NULL,
  ord          INTEGER,                     -- home-page order ("#" column); NULL = not on the home grid
  symbol       TEXT NOT NULL DEFAULT '',    -- file in Branding + Graphics/Station Symbols
  color        TEXT NOT NULL DEFAULT '',
  banner_color TEXT NOT NULL DEFAULT '',
  staff_only   INTEGER NOT NULL DEFAULT 0,  -- In-House: hidden from students
  is_general   INTEGER NOT NULL DEFAULT 0,  -- "General": home of items with no station
  retired      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS categories (     -- Use-Categories: what a tool/consumable DOES
  id      TEXT PRIMARY KEY,                 -- CT-01
  name    TEXT NOT NULL,
  ord     INTEGER NOT NULL DEFAULT 0,
  symbol  TEXT NOT NULL DEFAULT '',         -- file in Branding + Graphics/Tool Symbols/Logos
  color   TEXT NOT NULL DEFAULT '',
  retired INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS locations (      -- storage locations
  id          TEXT PRIMARY KEY,             -- LOC-001
  name        TEXT NOT NULL,
  room        TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',     -- where it actually is in the space
  ord         INTEGER NOT NULL DEFAULT 0,
  retired     INTEGER NOT NULL DEFAULT 0
);

-- level: equipment | tool | consumable (the three tabs)
-- kind:  equipment -> machine
--        tool      -> attachment | counted | set | collection
--        consumable-> supply | material
CREATE TABLE IF NOT EXISTS items (
  id               TEXT PRIMARY KEY,        -- EQ-0001 / TL-0001 / CS-0001
  level            TEXT NOT NULL CHECK (level IN ('equipment', 'tool', 'consumable')),
  kind             TEXT NOT NULL CHECK (kind IN ('machine', 'attachment', 'counted', 'set', 'collection', 'supply', 'material')),
  name             TEXT NOT NULL,
  alt_names        TEXT NOT NULL DEFAULT '[]',   -- JSON list
  brand            TEXT NOT NULL DEFAULT '',
  model            TEXT NOT NULL DEFAULT '',
  common_name      TEXT NOT NULL DEFAULT '',
  station_centered INTEGER NOT NULL DEFAULT 0,   -- machines: the station's main machine(s)
  current_location TEXT NOT NULL DEFAULT '',     -- machines: free text
  notes            TEXT NOT NULL DEFAULT '',     -- staff notes about the item (not announcements)
  purchase_link    TEXT NOT NULL DEFAULT '',     -- staff only
  use_links        TEXT NOT NULL DEFAULT '[]',   -- JSON list of https links ("Proper Use")
  level_excess     TEXT NOT NULL DEFAULT '',     -- "How we count it" thresholds (text or numbers)
  level_sufficient TEXT NOT NULL DEFAULT '',
  level_low        TEXT NOT NULL DEFAULT '',
  needed           INTEGER,                      -- attachment: how many each linked machine needs (NULL = 1)
  owned            INTEGER,                      -- counted: how many the lab owns
  pieces           TEXT NOT NULL DEFAULT '[]',   -- set: JSON list of piece names
  material_family  TEXT NOT NULL DEFAULT '',     -- material: rows with the same family are grouped
  size             TEXT NOT NULL DEFAULT '',     -- material: this row's size / thickness
  expires          TEXT NOT NULL DEFAULT '',     -- consumables: YYYY-MM-DD, 'N/A' or ''
  sort             INTEGER NOT NULL DEFAULT 0,   -- sheet order
  retired          INTEGER NOT NULL DEFAULT 0,   -- never deleted: retired items keep their history
  created          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE TABLE IF NOT EXISTS item_stations   (item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE, station_id TEXT NOT NULL REFERENCES stations(id), ord INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (item_id, station_id));
CREATE TABLE IF NOT EXISTS item_categories (item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE, category_id TEXT NOT NULL REFERENCES categories(id), ord INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (item_id, category_id));
CREATE TABLE IF NOT EXISTS item_locations  (item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE, location_id TEXT NOT NULL REFERENCES locations(id), ord INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (item_id, location_id));
-- Linked To: attachment -> its machine(s); supply -> the tool or machine it serves; machine -> the machine it supports (chiller -> laser)
CREATE TABLE IF NOT EXISTS item_links      (item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE, target_id TEXT NOT NULL REFERENCES items(id), PRIMARY KEY (item_id, target_id));
-- Safe For (materials): the stations it may be used at
CREATE TABLE IF NOT EXISTS item_safe_for   (item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE, station_id TEXT NOT NULL REFERENCES stations(id), PRIMARY KEY (item_id, station_id));

CREATE TABLE IF NOT EXISTS msds (           -- safety data sheets
  id           TEXT PRIMARY KEY,            -- SD-001
  name         TEXT NOT NULL,
  manufacturer TEXT NOT NULL DEFAULT '',
  link         TEXT NOT NULL DEFAULT '',    -- https link, or
  file         TEXT NOT NULL DEFAULT '',    -- a PDF in the MSDS folder (served at /msds/<file>)
  notes        TEXT NOT NULL DEFAULT '',
  retired      INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS item_msds (item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE, msds_id TEXT NOT NULL REFERENCES msds(id), PRIMARY KEY (item_id, msds_id));

-- ---------- What is true right now (changed by reports and staff) ----------
CREATE TABLE IF NOT EXISTS item_state (
  item_id        TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  status         TEXT NOT NULL,             -- machine: operational|reported|out_of_service|missing; supply/material/collection: excess|sufficient|low|out
  damaged        INTEGER NOT NULL DEFAULT 0,
  in_service     INTEGER,                   -- counted tools (staff "Count it" only)
  in_storage     INTEGER,
  missing        INTEGER,
  broken         INTEGER,
  missing_pieces TEXT NOT NULL DEFAULT '[]',-- sets (JSON list)
  counted_at     TEXT NOT NULL DEFAULT '',
  counted_by     TEXT NOT NULL DEFAULT '',
  updated        TEXT NOT NULL DEFAULT ''
);
-- Attachments: one status per linked machine (present | missing | broken)
CREATE TABLE IF NOT EXISTS attachment_state (
  item_id    TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  machine_id TEXT NOT NULL REFERENCES items(id),
  status     TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'missing', 'broken')),
  updated    TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (item_id, machine_id)
);
CREATE TABLE IF NOT EXISTS item_history (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  ts      TEXT NOT NULL,
  item_id TEXT NOT NULL,
  by      TEXT NOT NULL,
  change  TEXT NOT NULL,                    -- status | damaged | count | pieces | attachment | edit | expires
  old     TEXT NOT NULL DEFAULT '',
  new     TEXT NOT NULL DEFAULT '',
  note    TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS reports (
  id             TEXT PRIMARY KEY,
  ref            TEXT NOT NULL UNIQUE,      -- short code shown to the reporter
  ts             TEXT NOT NULL,
  type           TEXT NOT NULL,
  item_id        TEXT REFERENCES items(id),
  station_id     TEXT REFERENCES stations(id),
  summary        TEXT NOT NULL DEFAULT '',
  details        TEXT NOT NULL DEFAULT '',
  photo_file     TEXT NOT NULL DEFAULT '',
  anonymous      INTEGER NOT NULL DEFAULT 0, -- hidden from the public and from managers; never in exports
  reporter_email TEXT NOT NULL DEFAULT '',
  reporter_id    TEXT NOT NULL DEFAULT '',  -- ID number typed at the podium / without signing in
  common_id      TEXT NOT NULL DEFAULT '',  -- a Common Report (CR-xx) it was made from
  flagged        TEXT NOT NULL DEFAULT '[]',-- station-wide common report: machines it marked Reported (JSON)
  station_ids    TEXT NOT NULL DEFAULT '[]',-- incidents: every station ticked (JSON); station_id holds the first
  status         TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'wont_fix')),
  updated        TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS report_history (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  ts        TEXT NOT NULL,
  by        TEXT NOT NULL,
  kind      TEXT NOT NULL,                  -- created | status | note | revealed
  old       TEXT NOT NULL DEFAULT '',
  new       TEXT NOT NULL DEFAULT '',
  text      TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS notes (          -- announcements
  id         TEXT PRIMARY KEY,
  target     TEXT NOT NULL,                 -- 'lab' | 'room13' | 'station:ST-01' | 'place:LOC-001' | an item ID
  text       TEXT NOT NULL,
  expires    TEXT NOT NULL DEFAULT '',      -- shown until the end of this day; '' = no end
  audience   TEXT NOT NULL DEFAULT 'everyone' CHECK (audience IN ('everyone', 'staff')),
  ts         TEXT NOT NULL,
  by         TEXT NOT NULL,
  removed    INTEGER NOT NULL DEFAULT 0,
  updated    TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS photos (          -- station / location / item photos (files in the photos folder)
  target     TEXT PRIMARY KEY,
  file       TEXT NOT NULL,
  updated    TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

-- ---------- People ----------
CREATE TABLE IF NOT EXISTS users (
  email    TEXT PRIMARY KEY,                -- Wesleyan Google account
  name     TEXT NOT NULL DEFAULT '',
  role     TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'manager', 'admin', 'owner')),
  initials TEXT NOT NULL DEFAULT '',
  trainer_for TEXT NOT NULL DEFAULT '[]',   -- managers: station IDs whose badges they may award (JSON)
  maintains   TEXT NOT NULL DEFAULT '[]',   -- station / machine IDs they look after (maintenance; JSON)
  created  TEXT NOT NULL,
  last_seen TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);   -- e.g. the podium PIN hash

-- ---------- Lab lists that were other Asset List tabs (edited in Admin) ----------
CREATE TABLE IF NOT EXISTS common_reports (  -- ready-made problems for a station page or some machines
  id         TEXT PRIMARY KEY,               -- CR-01
  label      TEXT NOT NULL,
  hint       TEXT NOT NULL DEFAULT '',
  shows_on   TEXT NOT NULL DEFAULT 'machine' CHECK (shows_on IN ('machine', 'station')),
  station_id TEXT REFERENCES stations(id),
  ord        INTEGER NOT NULL DEFAULT 0,
  retired    INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS common_report_items (cr_id TEXT NOT NULL REFERENCES common_reports(id) ON DELETE CASCADE, item_id TEXT NOT NULL REFERENCES items(id), PRIMARY KEY (cr_id, item_id));

CREATE TABLE IF NOT EXISTS courses (id TEXT PRIMARY KEY, code TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, retired INTEGER NOT NULL DEFAULT 0);   -- CO-01
CREATE TABLE IF NOT EXISTS semesters (id TEXT PRIMARY KEY, name TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, retired INTEGER NOT NULL DEFAULT 0);  -- SM-01

CREATE TABLE IF NOT EXISTS badges (
  id          TEXT PRIMARY KEY,              -- BG-01
  name        TEXT NOT NULL,
  tier        INTEGER,                       -- NULL = orientation; 0, 1, 2
  use_alone   INTEGER NOT NULL DEFAULT 0,    -- holders may use the machines unsupervised
  image       TEXT NOT NULL DEFAULT '',      -- file in Branding + Graphics/Badges
  description TEXT NOT NULL DEFAULT '',
  certifies   TEXT NOT NULL DEFAULT '[]',    -- JSON list of skills
  expires     TEXT NOT NULL DEFAULT '',      -- '' | '12m' | 'graduation'
  ord         INTEGER NOT NULL DEFAULT 0,
  retired     INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS badge_stations (badge_id TEXT NOT NULL REFERENCES badges(id) ON DELETE CASCADE, station_id TEXT NOT NULL REFERENCES stations(id), PRIMARY KEY (badge_id, station_id));
CREATE TABLE IF NOT EXISTS badge_items    (badge_id TEXT NOT NULL REFERENCES badges(id) ON DELETE CASCADE, item_id TEXT NOT NULL REFERENCES items(id), PRIMARY KEY (badge_id, item_id));
CREATE TABLE IF NOT EXISTS badge_requires (badge_id TEXT NOT NULL REFERENCES badges(id) ON DELETE CASCADE, requires_id TEXT NOT NULL REFERENCES badges(id), PRIMARY KEY (badge_id, requires_id));

CREATE TABLE IF NOT EXISTS workshops (       -- Calendly event types, with what they lead to
  id          TEXT PRIMARY KEY,              -- WS-01
  name        TEXT NOT NULL,
  link        TEXT NOT NULL,                 -- https://calendly.com/...
  calendly_id TEXT NOT NULL DEFAULT '',      -- event type URI
  station_id  TEXT REFERENCES stations(id),
  leads_to    TEXT REFERENCES badges(id),
  requires    TEXT REFERENCES badges(id),
  description TEXT NOT NULL DEFAULT '',
  retired     INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS workshop_items (workshop_id TEXT NOT NULL REFERENCES workshops(id) ON DELETE CASCADE, item_id TEXT NOT NULL REFERENCES items(id), PRIMARY KEY (workshop_id, item_id));

CREATE TABLE IF NOT EXISTS schedule (id TEXT PRIMARY KEY, day TEXT NOT NULL DEFAULT '', hours TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', ord INTEGER NOT NULL DEFAULT 0, retired INTEGER NOT NULL DEFAULT 0);  -- SC-01

CREATE TABLE IF NOT EXISTS maintenance_tasks (
  id           TEXT PRIMARY KEY,             -- MT-01
  task         TEXT NOT NULL,
  station_id   TEXT REFERENCES stations(id),
  frequency    TEXT NOT NULL CHECK (frequency IN ('continuous', 'weekly', 'monthly', 'semesterly', 'yearly')),
  assigned_to  TEXT NOT NULL DEFAULT '[]',   -- emails / names / initials (JSON); empty = whoever maintains it
  instructions TEXT NOT NULL DEFAULT '',
  retired      INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS maintenance_task_items (task_id TEXT NOT NULL REFERENCES maintenance_tasks(id) ON DELETE CASCADE, item_id TEXT NOT NULL REFERENCES items(id), PRIMARY KEY (task_id, item_id));
CREATE TABLE IF NOT EXISTS maintenance_log (
  id         TEXT PRIMARY KEY,
  ts         TEXT NOT NULL,
  task_id    TEXT NOT NULL,
  item_id    TEXT NOT NULL DEFAULT '',
  station_id TEXT NOT NULL DEFAULT '',
  initials   TEXT NOT NULL,
  email      TEXT NOT NULL DEFAULT '',
  notes      TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('done', 'undone')),
  updated    TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT ''
);

-- ---------- People: profiles, badges, lab cards ----------
CREATE TABLE IF NOT EXISTS profiles (
  email           TEXT PRIMARY KEY,          -- main sign-in email
  first_name      TEXT NOT NULL DEFAULT '',
  last_name       TEXT NOT NULL DEFAULT '',
  preferred       TEXT NOT NULL DEFAULT '',
  pronouns        TEXT NOT NULL DEFAULT '',
  affiliation     TEXT NOT NULL DEFAULT '',  -- Student | Faculty | Staff | Not affiliated
  class_year      TEXT NOT NULL DEFAULT '',  -- graduation year, or 'Grad'
  major           TEXT NOT NULL DEFAULT '',
  student_id      TEXT NOT NULL DEFAULT '',  -- the person and Admins only
  courses_taken   TEXT NOT NULL DEFAULT '[]',
  courses_current TEXT NOT NULL DEFAULT '[]',
  teaching        TEXT NOT NULL DEFAULT '[]',
  other_courses   TEXT NOT NULL DEFAULT '',
  thesis          INTEGER NOT NULL DEFAULT 0,
  department      TEXT NOT NULL DEFAULT '',
  other_emails    TEXT NOT NULL DEFAULT '[]',-- more sign-in emails that open this profile
  hide_from_badges INTEGER NOT NULL DEFAULT 0,
  confirmed_for   TEXT NOT NULL DEFAULT '',  -- semester ID last confirmed
  created         TEXT NOT NULL,
  updated         TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS profile_links (id TEXT PRIMARY KEY, ts TEXT NOT NULL, email TEXT NOT NULL, other_email TEXT NOT NULL DEFAULT '', answer TEXT NOT NULL, kept TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '');

CREATE TABLE IF NOT EXISTS awards (
  id         TEXT PRIMARY KEY,               -- AW-xxxxxxxx
  email      TEXT NOT NULL,
  badge_id   TEXT NOT NULL,
  awarded    TEXT NOT NULL,                  -- YYYY-MM-DD
  by         TEXT NOT NULL DEFAULT '',
  expires    TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'renewed')),
  note       TEXT NOT NULL DEFAULT '',
  updated    TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  reminded   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS awards_email ON awards(email);

-- Lab cards: the card number is never stored, only a keyed hash; the last 4 digits are shown to Admins only.
CREATE TABLE IF NOT EXISTS cards (card_hash TEXT NOT NULL, last4 TEXT NOT NULL DEFAULT '', email TEXT NOT NULL, linked TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', by TEXT NOT NULL DEFAULT '', replaced TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS card_setups (id TEXT PRIMARY KEY, ts TEXT NOT NULL, card_hash TEXT NOT NULL, last4 TEXT NOT NULL, email TEXT NOT NULL, data TEXT NOT NULL, token_hash TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', confirmed TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS visits (ts TEXT NOT NULL, email TEXT NOT NULL);
-- Short-lived things (swipes, card tickets, rate limits): key -> JSON + expiry
CREATE TABLE IF NOT EXISTS ephemeral (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires REAL NOT NULL);
-- Podium computers: an admin marks a browser as the podium (a long-lived cookie; only its hash is kept)
CREATE TABLE IF NOT EXISTS podium_devices (token_hash TEXT PRIMARY KEY, name TEXT NOT NULL, created TEXT NOT NULL, by TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS backups (ts TEXT NOT NULL, file TEXT NOT NULL, by TEXT NOT NULL, bytes INTEGER NOT NULL DEFAULT 0);

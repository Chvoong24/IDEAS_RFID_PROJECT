# IDEAS Lab Reporting v2 (Raspberry Pi)

The v2 app runs entirely on a Raspberry Pi in the lab:

| Part | What it is | Where |
|---|---|---|
| Database | SQLite (one file) | `MS_DATA_DIR/makerspace_v2.db` |
| API | Python, Flask | `apps/api_v2/` |
| Front end | React + TypeScript, built with esbuild | `apps/web_v2/` → `apps/web_v2/dist` |

The v1 files (Google Apps Script, `apps/reporting/`, `kit/`) are untouched and still work. The v2 files sit beside them with `_v2` in their names.

**SQLite is the source of truth.** The Asset List spreadsheet is imported once (below); after that, items, stations, use-categories, storage locations and MSDS are edited in the app under **Admin**.

## What's in v2

Everything v1 does, on the Pi:
- **Pages:** home, stations, machines (attachments, the units each machine needs), Tools & Consumables (search, Kind filters, Materials by family with "Not safe for …"), storage locations, MSDS, the lab schedule.
- **Reporting:** report types that change by Kind, Common Reports, the full incident form, photos, and "Hide my identity".
  - People who aren't signed in, and the podium, give an ID number or swipe a card.
  - At most 30 reports an hour per person; incident reports are never refused.
- **People:** Wesleyan Google sign-in; profiles (made on the first visit and checked again each semester), the same-name check, deleting a profile, the daily welcome pop-up, and a printable badge card.
- **Badges:** badge pages, My badges, awarding one person or a group, prerequisites, revoking, expiry (months or graduation), renewal reminder emails, and importing past awards.
- **Workshops:** Calendly sessions on station, machine, badge and profile pages; the staff "Who's coming" list.
- **Podium:** the card reader, first-time card setup (Wesleyan people confirm by an emailed link; staff approve visitors with the PIN), the staff PIN with a lockout after 5 wrong tries, and a return to the home page after 2 idle minutes.
- **Staff:** Dashboard, Reports, Items, Maintenance (tick, undo, history, your initials), People, Workshops, Announcements, and Data (CSV exports, backups, imports).
  - Only an Admin can see who sent an anonymous report, and every look is recorded.
- **Admin:** edit items, stations, use-categories, locations, MSDS, badges, workshops, maintenance tasks, common reports, courses, semesters and the schedule. Also: people (roles, Trainer For, Maintains), the podium computers and PIN, incident email addresses, and bringing retired things back.

**Not built yet** (new, not in v1): the Bits tab with the owner's naming schema, guest access with orientation and waiver, and the staff "Today" page.

## 1. Set up the Pi (once)

Raspberry Pi OS (64-bit), with Python 3.11 or newer and Node 20 or newer.

```bash
sudo apt update && sudo apt install -y python3-venv nodejs npm
cd ~/makerspace-suite                  # copy the makerspace-suite folder here
python3 -m venv .venv
.venv/bin/pip install -r apps/api_v2/requirements_v2.txt
cd apps/web_v2 && npm install && cd ../..
```

## 2. Make a Google sign-in client (once)

1. Go to https://console.cloud.google.com/ and pick (or make) a project owned by the lab's Wesleyan account.
2. **APIs & Services → OAuth consent screen**: User type **Internal** (Wesleyan accounts only). App name "IDEAS Lab Reporting".
3. **Credentials → Create credentials → OAuth client ID → Web application**.
   - Authorized JavaScript origins: the Pi's address, e.g. `https://ideaslab.example.wesleyan.edu` (must be HTTPS; `http://localhost:8000` also works for testing).
4. Copy the **Client ID** (ends in `.apps.googleusercontent.com`). It is not a secret, but keep it in the service file, not in the repo.

The server checks each sign-in with Google, and only accepts verified `@wesleyan.edu` accounts.

## 3. Import the Asset List (once)

Download the Asset List as an .xlsx (File → Download → Microsoft Excel) onto the Pi, then:

```bash
export MS_DATA_DIR=/srv/makerspace                # where the database, photos and MSDS PDFs live
sudo mkdir -p $MS_DATA_DIR/msds && sudo chown $USER $MS_DATA_DIR -R
.venv/bin/python tools/import_sheet_v2.py "Asset List.xlsx" --db $MS_DATA_DIR/makerspace_v2.db
```

Copy the MSDS PDFs (LAB OPERATIONS/Safety/MSDS) into `$MS_DATA_DIR/msds/`. An MSDS row whose Link is a PDF file name is served from there.

Running the import again updates what's there; `--force` replaces the item lists completely (reports, announcements, photos and people are never touched). Delete the downloaded .xlsx afterwards; the Asset List stays private.

## 4. Build the front end

```bash
MS_LABOPS="/path/to/LAB OPERATIONS" .venv/bin/python tools/build_web_v2.py
```

This copies the station / tool / badge symbols and the logos from `LAB OPERATIONS/Branding + Graphics` into `apps/web_v2/dist/assets`, and bundles the app. Run it again after changing anything in `apps/web_v2/src` or the graphics.

## 5. Run it as a service

`/etc/systemd/system/makerspace.service`:

```ini
[Unit]
Description=IDEAS Lab Reporting v2
After=network.target

[Service]
User=pi
WorkingDirectory=/home/pi/makerspace-suite/apps/api_v2
Environment=MS_DATA_DIR=/srv/makerspace
Environment=MS_PUBLIC_URL=https://ideaslab.example.wesleyan.edu
Environment=MS_GOOGLE_CLIENT_ID=PASTE-THE-CLIENT-ID
Environment=MS_OWNER_EMAIL=PASTE-THE-OWNER-EMAIL
EnvironmentFile=/etc/makerspace/secrets.env
ExecStart=/home/pi/makerspace-suite/.venv/bin/gunicorn -w 2 -b 127.0.0.1:8000 'server_v2:create_app()'
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

The secrets go in their own file that only root can read (never in the code folder or Google Drive):

```bash
sudo mkdir -p /etc/makerspace && sudo nano /etc/makerspace/secrets.env
sudo chmod 600 /etc/makerspace/secrets.env
```

```ini
# /etc/makerspace/secrets.env
MS_SMTP_USER=the-lab-gmail-address
MS_SMTP_PASSWORD=the-16-letter-app-password
MS_CALENDLY_TOKEN=the-calendly-personal-access-token
```

- **Gmail app password:** sign in to the lab's Gmail account, turn on 2-Step Verification, then Google Account → Security → App passwords → make one called "IDEAS Lab Pi". Email (incident alerts, badge reminders, card-setup links) stays off until both lines are set.
- **Calendly token:** Calendly → Integrations → API and webhooks → Personal access token, with the scopes `event_types:read` and `scheduled_events:read`. Leave it out and workshops are simply hidden. Then **Admin → Workshops → Update from Calendly** fills the list; add each workshop's station, machines and badges there.

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now makerspace
```

Put a web server with HTTPS in front of it (Google sign-in and the secure session cookie need HTTPS). With Caddy, `/etc/caddy/Caddyfile`:

```
ideaslab.example.wesleyan.edu {
    reverse_proxy 127.0.0.1:8000
}
```

Ask Wesleyan ITS for a hostname that points at the Pi; Caddy gets the certificate by itself.

**Never** set `MS_DEV_LOGIN=1` on the Pi: it lets anyone sign in as any address. It is for testing on your own computer only.

## 6. First sign-in

1. Sign in with the Owner account (`MS_OWNER_EMAIL`), and make your profile.
2. **Admin → Podium**: set the staff PIN (6–12 digits; stored only as a hash), and the incident email addresses.
3. On the podium computer: sign in as an Admin, **Admin → Podium → Make this browser a podium**, then sign out. Card swipes and the PIN work only there.
4. **Admin → People**: add lab managers (and, as Owner, Admins); set each one's Trainer For (whose badges they award) and Maintains (their maintenance tasks).

## 7. Bring over v1's records (once, optional)

The private "Makerspace Reports" spreadsheet holds v1's reports, profiles, badge awards, staff, announcements and maintenance log. The owner downloads it (File → Download → Microsoft Excel) onto the Pi, then:

```bash
.venv/bin/python tools/import_reports_v2.py "Makerspace Reports.xlsx" --db $MS_DATA_DIR/makerspace_v2.db
rm "Makerspace Reports.xlsx"      # it holds student information
```

Run it after the Asset List import. It's safe to run twice. Two things don't come across: lab cards (each person swipes once to link theirs again) and report photos (they stay in Google Drive).

## 8. Nightly jobs

A backup, plus badge renewal reminder emails, once a day. `crontab -e` as the app's user:

```
10 3 * * *  cd /home/pi/makerspace-suite && set -a && . /etc/makerspace/app.env && .venv/bin/python tools/nightly_v2.py
```

(`/etc/makerspace/app.env` holds the same `MS_*` lines as the service, secrets included; `chmod 600` it too.)

## Backups

Everything is in `MS_DATA_DIR`. The nightly job and **Staff → Data → Back up now** copy the database and photos to `MS_DATA_DIR/backups` (the newest 30 are kept). Copy that folder off the Pi now and then, e.g. to a USB drive. A backup holds student information.

## Developing on your own computer

```bash
export MS_DATA_DIR=/tmp/ms MS_DEV_LOGIN=1 MS_OWNER_EMAIL=you@wesleyan.edu
python tools/import_sheet_v2.py tests/fixtures/asset-list-v2.xlsx --db /tmp/ms/makerspace_v2.db   # made-up data
python tools/build_web_v2.py --watch &         # rebuilds on every change
python apps/api_v2/server_v2.py                # http://127.0.0.1:8000, "Test sign-in" on the Sign in page
```

Tests:

```bash
python -m pytest tests/test_api_v2.py tests/test_people_v2.py -q    # API, importers, people, badges, cards…
python tools/build_web_v2.py && python -m pytest tests/test_web_v2.py -q   # browser tests (Playwright)
cd apps/web_v2 && npx tsc --noEmit -p .                # TypeScript check (needs npm install)
```

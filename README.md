# IDEAS Lab Hub

A website for the Wesleyan IDEAS lab: one place to sign in, keep a profile, find training, see your badges, report problems, and look up machines, tools, and safety data.

## Purpose

Lab access is currently scattered across in-person visits, email, Calendly, and Moodle. Training is effectively gated behind Moodle: the Calendly link for badge training lives on the lab's Moodle page, which only students enrolled in a lab course can see.

This site removes that barrier. Anyone with a Wesleyan account can sign in and reach everything directly.

Scope decisions (December 13, 2026):

- **Calendly stays** as the booking engine; the site is the front door to it.
- **Moodle is fully replaced** after a one-time migration of existing people, courses, and roles.
- **Training content is reading material**, not tracked completion. Training itself happens through workshops, badges, and classes.
- **Courses award badges on the honor system**: students self-report IDEAS courses, and some courses award badges automatically (planned).
- **Faculty and Staff affiliations require admin approval.**
- **Card swipes at the podium give a podium-only identity**; full sign-in happens only on personal devices.

## Features

"Built" means the code exists; it has not been exercised by an automated test suite. Details, code locations, and open questions are in [`docs/FEATURES.md`](docs/FEATURES.md).

| Feature | Status |
| --- | --- |
| Wesleyan Google sign-in; staff PIN sign-in at the podium | Built |
| Profiles, re-confirmed each semester, with duplicate detection | Built |
| Self-reported courses on profiles | Built |
| Badges: tiers, prerequisites, expiry, trainer awards, revocation | Built |
| Workshops from Calendly, with "suggested for you" and prefilled booking | Built |
| Inventory: stations, machines, tools, consumables, places, safety data sheets | Built |
| Problem reports and incident reports, with photos and optional anonymity | Built |
| Staff triage and item status, counts, damage, expiry | Built |
| Announcements targeted at the lab, a room, station, place, or item | Built |
| Weekly lab schedule | Built |
| RFID card reader at the podium, card setup and visit logging | Built |
| Maintenance task tracking | Built |
| Administration, CSV export, backups | Built |
| Moodle participant import | Legacy (one-time migration) |
| Course → badge awards and Faculty/Staff approval | Planned ([spec](docs/specs/course-badges.md)) |
| Policy, contacts, equipment guides, "who can help", general calendar | Gap (Moodle has these; the site does not yet) |

## Plan

The full sequence is in [`docs/ROADMAP.md`](docs/ROADMAP.md); current progress is in [`docs/STATE.md`](docs/STATE.md).

1. **Reproducible local development** (in progress). Vite, proxies, typecheck, and build work. Still to do: confirm automatic browser refresh in a normal session, repeat setup from a clean environment, and check the production build served by Flask.
2. **One account per person.** Remove alias emails left by the same-name merge. This must land before the course-badge sync.
3. **Course → badge awards.** Finish the implementation plan for the approved spec, starting with a pytest harness.
4. **Recovery and security baseline.** Include the card secret and safety PDFs in backups, verify a restore, and review role and podium boundaries.
5. **Moodle replacement gaps.** Design the podium-only identity, then staff-edited pages (policy, contacts, reading) and the structured gaps one at a time.

Known bugs (not yet fixed): badge-expiry reminder emails never send because `people_v2.renewal_reminders` has no caller, and the 503 page points to a build script that does not exist.

## Getting started

Requires Python 3.11+ and Node `^20.19.0 || >=22.12.0`. Full setup, environment variables, and production notes are in [`api_v2/README_v2.md`](api_v2/README_v2.md).

```sh
# One-time setup, from the repository root
python3 -m venv .venv
.venv/bin/python -m pip install -r api_v2/requirements_v2.txt
(cd web_v2 && npm ci)

# Terminal 1: Flask API on port 8000, with isolated dev data and integrations off
MS_DATA_DIR="$PWD/api_v2/data/development" MS_DEV_LOGIN=1 \
MS_PUBLIC_URL=http://127.0.0.1:5173 MS_CALENDLY_TOKEN='' \
MS_SMTP_USER='' MS_SMTP_PASSWORD='' \
.venv/bin/python api_v2/server_v2.py

# Terminal 2: Vite dev server on port 5173
cd web_v2 && npm run dev
```

Open http://127.0.0.1:5173/. Check the frontend with `npm run typecheck` and `npm run build` from `web_v2/`. There is no test suite yet.

## Repository layout

| Path | Contents |
| --- | --- |
| `api_v2/` | Flask API, SQLite schema, Google, Calendly, and SMTP integrations |
| `web_v2/` | React and TypeScript client, built with Vite |
| `reporting-google/` | Older Google Apps Script version; not needed for v2 |
| `docs/` | Architecture, features, requirements, roadmap, state, ADRs, and specs |

Stack: React 19, TypeScript, Vite, Python Flask, SQLite. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for how the pieces fit together.

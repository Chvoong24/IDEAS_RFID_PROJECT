# System Architecture

Baseline: source inspection and limited development checks on December 8, 2026. This describes the working tree, not a verified deployment.

## System overview

The application supports lab inventory, issue and incident reporting, people, badges, card registration/check-in, maintenance, workshops, announcements, and administration. v2 is a single Flask application serving a React client and backed by SQLite. Internal Python modules separate responsibilities but share database connections and tables.

The older implementation used plain JavaScript and IndexedDB, with a Google adapter and Apps Script backend for Sheets/Drive. Original browser files are now deleted in the working tree; the Google files remain. Feature parity and live deployment status are unknown.

## Technology stack

| Layer | Implementation |
| --- | --- |
| UI | React 19, TypeScript strict checking, CSS |
| Development/build | Vite 8, React plugin 6, npm lockfile |
| API | Python, Flask; Gunicorn declared for deployment |
| Persistence | SQLite through Python sqlite3; no ORM |
| HTTP integration | requests |
| Spreadsheet support | openpyxl declared |
| Testing | pytest and Playwright declared; suite files absent |
| External systems | Google identity, Calendly, SMTP; older Sheets/Drive integration |

See `web_v2/package.json` and `api_v2/requirements_v2.txt` for declared dependency ranges. Python dependencies are not locked.

## Context and boundaries

```mermaid
flowchart TD
    Browser[React browser client] --> Vite[Vite development server]
    Vite -->|API and file proxy| Flask[Flask routes and sessions]
    Flask --> Domain[Inventory and reporting]
    Flask --> People[Profiles badges cards]
    Flask --> Lab[Maintenance and workshops]
    Flask --> Data[Import export backup]
    Domain --> DB[(SQLite)]
    People --> DB
    Lab --> DB
    Data --> DB
    Domain --> Files[(Photos and PDFs)]
    People --> Secrets[Card hash secret]
    Flask --> Google[Google identity]
    Lab --> Calendly
    People --> SMTP
    Domain --> SMTP
```

In production the browser reaches Flask through an intended HTTPS reverse proxy; Flask serves `web_v2/dist/` directly. Vite is development-only.

## Entry points and modules

| File / symbol | Responsibility |
| --- | --- |
| `web_v2/index.html` | Vite HTML entry |
| `web_v2/src/main_v2.tsx` | React root |
| `web_v2/src/App_v2.tsx` | Hash routing, snapshot state, profile gates, podium behavior |
| `web_v2/src/api_v2.ts` | Same-origin JSON request wrapper |
| `web_v2/src/domain_v2.ts` | Derived lookups/grouping over state; asset URLs |
| `web_v2/src/ui_v2.tsx` | Context and shared UI components |
| `web_v2/src/pages_*_v2.tsx` | Public, staff, people, administration screens |
| `api_v2/server_v2.py:create_app` | Flask initialization, session checks, routes, static files |
| `api_v2/domain_v2.py` | Inventory state, reports, announcements, snapshot assembly |
| `api_v2/people_v2.py` | Profiles, duplicate resolution, badges, cards, visits |
| `api_v2/lab_v2.py` | Maintenance, Calendly, administrative lists |
| `api_v2/data_v2.py` | CSV export/import and backup |
| `api_v2/auth_v2.py` | Google token verification, role checks, PIN hashing |
| `api_v2/db_v2.py` | Connections, transactions, schema initialization, temporary state |
| `api_v2/mail_v2.py` | Synchronous SMTP delivery |
| `reporting-google/Server.gs:doGet` | Older Apps Script entry |

## Representative execution paths

### Initial load and updates

`main_v2.tsx` mounts `App`. `api.state()` requests `GET /api/state`. Flask resolves the session identity, then `domain_v2.build_state()` assembles a role-filtered snapshot. React stores it and supplies it through Context. The `Lab` class derives screen groupings. Visible pages reload state every 60 seconds; relevant mutations also trigger reloads. There is no application-data push channel. Vite's WebSocket is only for development refresh.

### Report submission

The public form calls `api.report()` → `POST /api/reports` → `domain_v2.create_report()`. The domain validates type, target and reporter identification, applies rate limits, optionally saves a photo, then transactionally writes report/history and relevant item-state changes. Reports can worsen status automatically; staff restore status. Incident email is attempted after the transaction. The response returns an ID/reference; the UI reloads state and navigates to Thanks.

Photo writes and email delivery are outside the SQLite transaction and are not atomic with it.

### Cards

`App_v2.tsx` recognizes rapid keyboard input from a USB reader. `people_v2.card_swipe()` normalizes the identifier, computes an HMAC using a persistent secret, and searches active card associations. Known cards record visits and issue short-lived swipe tokens. Unknown cards receive setup tickets. Wesleyan registration uses emailed confirmation tied to a signed-in account; visitors require staff approval. Hardware compatibility remains untested.

### Authentication and authorization

Google credentials are verified server-side. Session cookies identify users; current roles are read from SQLite. Roles include student, manager, admin, and owner. Podium devices have a separate cookie/database registration. A PIN grants a restricted manager session, not a personal account. Some operations require both role and personal-account authentication. UI visibility is not the security boundary.

Anonymous reports retain identity internally. The reveal operation requires an admin/owner personal account and records access.

## Data and state ownership

Catalog data includes stations, items, categories, locations, safety sheets, and relationship tables. Operational data includes item state/history, reports/history, notes, and maintenance logs. People data includes users, profiles, awards, cards, setups, and visits. Settings and ephemeral values also live in SQLite.

| State | Owner |
| --- | --- |
| Durable business records | SQLite |
| UI snapshot and form state | React memory |
| Daily welcome suppression | Browser localStorage |
| Login session | Signed browser cookie plus database user lookup |
| Podium registration | Cookie plus database device record |
| Temporary swipes/tickets/counters/cache | SQLite ephemeral table |
| Photos, PDFs, secrets | Filesystem |

## Concurrency and failure handling

Connections are request-scoped and closed on teardown. SQLite uses WAL and a busy timeout. Autocommit is enabled; grouped operations use `tx`, which executes `BEGIN IMMEDIATE` and commits or rolls back. This still allows only one database writer at a time.

Known domain/authentication errors become JSON error responses. The frontend raises `ApiError` for non-success responses. Calendly failures return degraded workshop state, but synchronous requests can delay the overall snapshot. SMTP failures are logged and return false; no durable retry queue exists.

## Build and verification

Vite bundles the React app into `web_v2/dist`. Development proxies backend requests and uses polling to detect edits. Its HTML transform relaxes the development CSP for refresh; production retains the original script policy. See ADR-0002 and `api_v2/README_v2.md`.

Typecheck and production build passed during this session. API proxy/login/logout smoke checks passed. Full browser refresh verification was inconclusive. No recovered automated test suite exists.

## Risks and technical debt

- Missing original importers, nightly-job scripts, fixtures, and test files referenced by the former README.
- Backups include database/photos but omit card/session secrets and MSDS PDFs. Losing the card secret breaks recognition of existing card hashes.
- Photo backups share a directory instead of forming complete per-backup snapshots.
- Synchronous external calls can delay requests; failed email is not retried durably.
- Full snapshots couple unrelated screens and work; report selection is capped at 2,000 newest records, potentially excluding old unresolved reports.
- Rate-limit counters use separate reads/writes and may lose increments under concurrency; not reproduced.
- Schema initialization supports selected added columns rather than an ordered migration history.
- Python/TypeScript contracts are maintained manually, with some broad types.
- Shared base styles were newly authored because originals were missing; visual and accessibility parity is unverified.
- Graphics and asset aliases are incomplete.

## Proposed improvements

First stabilize a reproducible workflow and test one report submission path. Then address recovery completeness and authorization regressions. Consider smaller state endpoints, durable email delivery, and migration tooling only when requirements justify them. These are proposals, not approved implementation work.

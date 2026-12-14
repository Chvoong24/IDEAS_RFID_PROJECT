# IDEAS Lab v2: development and operations

Updated December 8, 2026. This README describes the current checkout. The previous README referenced a larger makerspace-suite layout and scripts not present here; those commands are not supported by this checkout.

## Components

- `api_v2/`: Python Flask API with SQLite and local files.
- `web_v2/`: React/TypeScript frontend, developed and built with Vite.
- `reporting-google/`: older Google Apps Script implementation, not required for v2 startup.

Architecture: `../docs/ARCHITECTURE.md`. Current verification: `../docs/STATE.md`.

## Prerequisites

Python 3.11 or newer is the historical documented baseline; Python 3.12 was used for limited checks. Node must satisfy `^20.19.0 || >=22.12.0` as declared in package.json. Have npm and Python venv/pip available.

Dependency installation commands below are for the developer to run in an approved environment. They do not authorize future agents to add dependencies without approval.

## One-time setup

From the repository root:

```sh
cd "/Users/chris/Desktop/IDEAS Work/IDEAS_RFID_PROJECT"
python3 -m venv .venv
.venv/bin/python -m pip install -r api_v2/requirements_v2.txt
cd web_v2
npm ci
```

The frontend has a lockfile. Python requirements currently use ranges. The repository has no root ignore file covering `.venv`; do not stage virtual environments. Backend `api_v2/data/` and frontend `node_modules/`/`dist/` are already ignored locally by their respective ignore files.

## Start development: two terminals

Terminal 1, repository root:

```sh
cd "/Users/chris/Desktop/IDEAS Work/IDEAS_RFID_PROJECT"
MS_DATA_DIR="$PWD/api_v2/data/development" MS_DEV_LOGIN=1 MS_PUBLIC_URL=http://127.0.0.1:5173 MS_CALENDLY_TOKEN='' MS_SMTP_USER='' MS_SMTP_PASSWORD='' PYTHONDONTWRITEBYTECODE=1 .venv/bin/python api_v2/server_v2.py
```

This creates an isolated local database and disables Calendly/email for this command. Use development login with a Wesleyan-format email. To exercise owner operations, additionally set `MS_OWNER_EMAIL` to the same development email before starting. Do not use real production data for smoke tests.

Terminal 2:

```sh
cd "/Users/chris/Desktop/IDEAS Work/IDEAS_RFID_PROJECT/web_v2"
npm run dev
```

Open `http://127.0.0.1:5173/`. Vite forwards `/api`, `/photos`, and `/msds` to Flask on port 8000. `npm run watch` is an alias for the same server. Stop each process with Ctrl+C in its terminal. If a port is occupied, identify the existing process rather than killing unrelated work.

React refresh is configured; a successful end-to-end browser edit check remains outstanding. Polling is enabled because native watching missed changes in the agent environment. Flask does not automatically reload Python changes with this command; restart the backend after editing Python.

## Verify and build

From `web_v2/`:

```sh
npm run typecheck
npm run build
```

Build output is `web_v2/dist/`. With Flask running, open `http://127.0.0.1:8000/` to check the built application. Rebuild after frontend changes when testing this production-style path. The development CSP changes are not applied to build output.

There is no configured lint script and no test suite in this checkout. pytest and Playwright are declared dependencies, but formerly documented tests and fixtures are missing. Do not substitute “build passed” for behavioral tests.

## Graphics and styles

Original graphics are pending. Vite's conventional `web_v2/public/assets/` location can hold files referenced as `/assets/...` when supplied. The current `src/asset_alias_v2.ts` map is explicitly empty; populate it when real naming requirements are known. Broken or missing images are expected until then.

`src/styles/reporting.css` was recovered from Git. `tokens.css` and `components.css` are newly authored shared baseline styles. Review their visual/accessibility behavior; they are not exact copies of the original kit.

## Configuration and integrations

See `config_v2.py` for the source of truth. Important environment settings:

| Variable | Purpose |
| --- | --- |
| MS_DATA_DIR | Database, photos, secrets; default api_v2/data |
| MS_DB | Optional database path override |
| MS_WEB_DIR | Optional built frontend directory override |
| MS_MSDS_DIR | Safety PDF directory |
| MS_PUBLIC_URL | Base URL for links in emails |
| MS_GOOGLE_CLIENT_ID | Google sign-in client ID |
| MS_ALLOWED_DOMAIN | Allowed sign-in domain; default wesleyan.edu |
| MS_OWNER_EMAIL | Owner account on sign-in |
| MS_DEV_LOGIN | Enables unrestricted development sign-in within the configured domain |
| MS_SMTP_USER / MS_SMTP_PASSWORD | Enable SMTP email |
| MS_SMTP_HOST / MS_SMTP_PORT | SMTP endpoint |
| MS_CALENDLY_TOKEN | Enables Calendly integration |
| MS_BACKUP_DIR | Backup output directory |

Production must leave MS_DEV_LOGIN disabled. Production sessions require HTTPS. Keep credentials outside the repository. Configuring a real Google client, Calendly token, SMTP account, and hardware reader needs separate verification.

## Production direction, not a verified deployment recipe

The earlier README targeted Raspberry Pi OS, Gunicorn, and an HTTPS reverse proxy. Flask can serve the built client and API together. An intended Gunicorn invocation from api_v2 is:

```sh
../.venv/bin/gunicorn -w 2 -b 127.0.0.1:8000 'server_v2:create_app()'
```

This command has not been deployment-tested here. Agree configuration, service ownership, HTTPS, data paths, secrets, backup/restore, and monitoring before deployment. No production deployment has been performed in this session.

## Missing tooling and recovery limitations

The checkout does not contain the previously referenced asset spreadsheet importer, legacy report importer, nightly job, or tests/fixtures. App-level CSV imports and backup code exist; they do not replace all missing tools. Do not claim automatic nightly backups or reminder scheduling is installed.

Current backups copy database and photos but not card_secret, session_secret, or MSDS PDFs. Retaining card_secret is essential to recognize existing cards after restoration. A complete recovery procedure is not verified; see ADR-0003.

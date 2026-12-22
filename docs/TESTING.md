# Testing Plan

Created December 14, 2026. This is the living test pipeline: each level runs closer to the real lab environment than the one before. Update the status table and case lists whenever tests are added, a level changes, or a decision below is settled.

## Running the tests

From `api_v2/`, using the project virtual environment (not miniforge or system Python):

```sh
../.venv/bin/python -m pytest tests
```

Running pytest as `python -m pytest` from `api_v2/` puts that folder on the import path, which the bare imports (`import people_v2`) need.

## Rules for every test

- Always pass `DATA_DIR=tmp_path` to `Config`. The default is `api_v2/data`, and both `create_app` (`session_secret`) and `people_v2.card_secret` write secret files there.
- Use `Config(TESTING=True)`: email goes to `cfg.OUTBOX` instead of SMTP, and the staff PIN login skips the podium check.
- Fake people only. Never use real student data or real card UIDs.
- A failing test that describes agreed behavior stays failing until the code is fixed; do not weaken it.

## Status

| Level | Scope | Status |
| --- | --- | --- |
| 1 | Pure functions | Started: `parse_course_group` tests pass (December 22, 2026) |
| 2 | Business logic on a real SQLite file | Not started (import cases 8–9 were written at level 3 instead) |
| 3 | HTTP through Flask's test client | Started: harness fixtures, `test_roles_sign_in`, and the Moodle import tests pass; the retired-course bug is an `xfail` (December 22, 2026) |
| 4 | Several entrances, one database | Not started; blocked in part on the entrance decision below |
| 5 | Production-like local server (Gunicorn, built frontend, Playwright) | Not started |
| 6 | Hardware demo, one entrance | Not started |
| 7 | Staging on the real host | Not started; host not chosen |

Tests follow `docs/specs/core-plan.md` (rewritten and approved December 22, 2026). Backend tasks are test-first: harness (Task 1), admin-only grants (Task 2), partial profiles (Task 3), tests for built features (Task 5: swipe, setup, lost card, Moodle import, roles, viewing, Calendly), setup against Moodle data (Task 6), duty shifts (Task 7, acceptance list in `docs/specs/duty-shifts.md`), ID photo (Task 9, `docs/specs/id-photo.md`), coordinator presence (Task 10). Every task follows the plan's "Security rules": each route is tested for anonymous, student, manager, admin/owner, and the PIN session. Frontend tasks (4, 8, 10) have no test runner and are checked with typecheck, build, and a Playwright smoke.

Current files (updated December 22, 2026):

- `tests/conftest.py`: fixtures `app` (temp `DATA_DIR`, `TESTING`, `DEV_LOGIN`, owner `owner@wesleyan.edu`), `conn` (closed after the test), and `client_as(email, role)` (upserts the role in `users`, signs in through `POST /api/auth/dev` on a new test client, asserts 200). `seed` is not written yet.
- `tests/test_harness.py`:
  - `test_roles_sign_in`: passes. The manager assertion is the one that checks `client_as`; student is the default role and the owner is forced by `OWNER_EMAIL`. Verified by breaking the role write: only the manager assertion failed.
  - `test_seed_manager_trains_one_station`: red (fixture `seed` not found). It requests `/api/me`, but `canAward` is in `/api/state` → `me`. Its expectation `['BG-01']` is obsolete since admin-only grants (December 22): the manager half becomes `[]` in Task 2, and the owner half moves to Task 1.
- `tests/test_import.py` (December 22, core-plan Task 5):
  - Four level-1 tests of `parse_course_group`: full dict for one course, `Lee/Park` → `['Lee', 'Park']`, section suffix dropped, `None` for `patron` / `''` / no semester token.
  - `PARTICIPANTS_CSV`: Ada (ENGR 101 `Fa_2024`, IDEA 170 `Fa_2099`) and Grace (`patron`). The years are chosen so past vs current does not depend on today's date: with no semesters in the database, `_now_term` falls back to today.
  - Level-3 import tests through `POST /api/admin/import/participants`: preview writes nothing; apply creates `CO-01`/`CO-02` and Ada's `courses_taken`/`courses_current` and `Student` affiliation; a second apply reports no new or updated profiles or courses and leaves 2 + 2 rows; a manager gets 403 and nothing is written.
  - `test_profile_save_keeps_retired_course`: `xfail(strict=True)` for the bug in case 9 below. Checked with `--runxfail`: it fails on `[] == ['CO-01']` after a 200 save, so it fails because of the bug, not the setup. When the "one course list" fix lands it becomes `XPASS(strict)`; remove the mark then.
  - The patron badge grant is not tested yet: a fresh database has no `BG-01`, so `badges` is 0. It needs `seed` (Task 1).
- Verified December 22: `9 passed, 1 xfailed, 1 error` (the error is the missing `seed` fixture).
- `tests/test_awards.py` and `pytest.ini` (repository root) are still empty (pytest already uses the empty `pytest.ini` as its config file).

## Level 1: Pure functions

No database; runs in milliseconds.

- `data_v2.parse_course_group` (written December 22, `tests/test_import.py`): Moodle groups `Course <Fa|Sp>_<year> <COURSE CODE> <professor>` → `{code, sem, instructors}`; `patron`, empty, and groups without a semester token → `None`; a section suffix (`-01`) is dropped from the code.
- `people_v2.card_norm`: strips separators, uppercases, rejects lengths outside 4–40 with `Invalid`.
- `people_v2.card_hash`: the same card and secret give the same hash; different `DATA_DIR`s give different hashes (this is why losing `card_secret` orphans every linked card).
- Optional: `standing`, `graduation_day`.

## Level 2: Business logic on a real SQLite file

Fixture: `db.connect(tmp_path / 'test.db')` then `db.init_db(conn)`, plus `Config(TESTING=True, DATA_DIR=tmp_path)`. Pass callers as plain dicts, for example `{'isPodium': True}` or `{}`.

1. An unknown card returns `known: False` with a setup ticket.
2. A swipe from a caller who is neither a podium nor staff raises `Forbidden`.
3. `link_card` then a swipe returns `known: True` and adds exactly one `visits` row.
4. Linking a new card for the same email marks the old one `replaced`; the old card becomes unknown.
5. `swipe_who` returns the email for a valid swipe token and `''` for a missing one.
6. `card_setup` with a Wesleyan email puts one confirm email in `cfg.OUTBOX`.
7. `card_confirm`: the right user links the card; a different user gets `Forbidden`; reusing the link returns `already: True`; a link older than `CARD_CONFIRM_HOURS` expires (change `card_setups.ts` in the test).
8. `data_v2.import_participants` with a fake CSV (First name, Last name, Email address, Groups): preview (`apply=False`) writes nothing; apply creates profiles and courses, current vs previous by semester; re-running changes nothing; a non-admin gets `Forbidden`. Written December 22 at level 3 (`tests/test_import.py`).
9. **Known bug, written red on purpose:** an imported retired course in `courses_taken` survives the person's own profile save. Today `profile_values` drops it (`known` at `people_v2.py:165`, filter at `:168`). Written December 22 as an `xfail(strict=True)`; reproduced by execution. Fixed by the "one course list" task before core-plan Task 6.

## Level 3: HTTP through Flask's test client

Fixture: `create_app(Config(TESTING=True, DEV_LOGIN=True, DATA_DIR=tmp_path, OWNER_EMAIL='owner@wesleyan.edu'))`.

Admin client: sign in through `POST /api/auth/dev` as the owner. Kiosk client: the admin client calls `POST /api/admin/podium`, which sets `ms_podium` on the admin client; copy that cookie into a separate `app.test_client()` (check the `get_cookie`/`set_cookie` signatures against the installed Werkzeug).

1. The full first-time flow: swipe, setup, confirm on the student's own client, swipe again → known.
2. After `/api/admin/podium/<pid>/revoke`, the kiosk's next swipe returns 403.
3. Error responses: status codes and JSON shape.
4. Manager access (revised December 22, core-plan Tasks 2–3): a manager gets 403 on every grant, batch grant, and revoke, even for a Trainer For station; `GET /api/people` returns only the partial-profile key set to a manager (no `studentId`, other emails, visits, cards, award history, courses); students get 403 and the PIN session gets 403; managers still see workshop bookers. Badge pages hide `hide_from_badges` names from managers. Admin client: full payload, all allowed.
5. Duty shifts (core-plan Task 7): the acceptance list in `docs/specs/duty-shifts.md`, including a late-evening swipe whose UTC date is the next day.
6. ID photo (core-plan Task 9): the acceptance list in `docs/specs/id-photo.md`; the upstream fetch is a monkeypatched fake, never the network.
7. Coordinator presence (core-plan Task 10): `coordinatorIn` in the swipe response follows the coordinator's visits today; only admins change `lab_coordinator`.

## Level 4: Several entrances, one database

1. Two kiosk clients (Entrance A, Entrance B) on one app: a card set up at A is recognized at B, and visit counts are correct across both.
2. Concurrent writes: several threads, each with its own `db.connect` on the same file, swipe at once. Assert the exact `visits` count and no `database is locked` error (exercises WAL mode and the connection timeout in `db_v2.connect`).
3. Which entrance: a test asserting each visit records its entrance. Expected to fail until the decision below is made and implemented.

## Level 5: Production-like local server

`npm run build` in `web_v2/`, then Gunicorn with 2 workers (command in `api_v2/README_v2.md`), a throwaway `MS_DATA_DIR`, and `MS_DEV_LOGIN=1`. Two workers means two processes sharing one SQLite file, as in production. A Python Playwright script registers a podium, types a card UID into the swipe field and presses Enter, which is what the USB reader does.

## Level 6: Hardware demo, one entrance

A written manual checklist with the real reader: new card, known card, replaced card, two quick swipes, reader unplugged and plugged back in.

For a second device as Entrance B: Flask listens only on `127.0.0.1` by default, and cookies require HTTPS whenever both `DEV_LOGIN` and `TESTING` are off.

## Level 7: Staging on the real host

Same host and setup as production: HTTPS, the real Google client ID, `MS_DEV_LOGIN` off, test data only. Run a backup-and-restore drill (backups currently omit `card_secret`; see `docs/STATE.md`). Pilot one entrance before installing the rest.

## Open decisions

- **Entrance on visits.** `visits` stores only `(ts, email)` and `card_swipe` ignores the podium, so the system cannot tell which entrance someone used. Needs a decision and spec before Level 4 case 3 can pass.
- **Production host.** Pi or campus server vs. a VPS with a persistent disk. SQLite stays viable on either; Vercel functions cannot hold it. Blocks Level 7.

# Core Implementation Plan

Approved December 22, 2026. Replaces the December 14 plan (its Tasks 1–3 are folded in below; its Tasks 4–6 are deferred, see the end).

> **Execution.** Each task names who writes it. **Chris** tasks: Chris writes the code with Claude's help (explanation, file:line pointers, one clearly marked worked example per new pattern, review). **Claude** tasks: Claude writes, Chris reviews. Tests come first where a test runner exists (backend). Commits only with Chris's approval.

**Goal:** Ship the core features below, each tested and with its access rules enforced on the server.

**Core features (Chris, December 22, 2026):** swipe-in at the podium (reader or typed); SSO sign-in with first-time and lost-card setup (preferred name, pronouns, ID number); monitors on duty and swiping out; setup checked against imported Moodle data; ID photo from the Wesleyan source; badges granted by admins only and viewable by users; Moodle migration and hand-added badges and previous courses; users view their profile and badges; roles assigned by admin; the announcement popup and header button; workshops through Calendly.

**Not core (deferred):** the daily email, badge-expiry reminders, and everything on the "Future" list. See `docs/FEATURES.md`.

**Architecture:** No new technology. One new table (`shifts`, Task 7). Role gates and field filtering in `server_v2.py` / `people_v2.py`; the photo is fetched by the server so the ID number never reaches a browser that should not see it. Specs: `docs/specs/manager-access.md` (revision note), `docs/specs/duty-shifts.md`, `docs/specs/id-photo.md`.

**Tech stack:** Flask, SQLite, pytest 9.2.0 (project `.venv`), React 19 + TypeScript.

## Global constraints

- Run tests from `api_v2/`: `../.venv/bin/python -m pytest tests`. Frontend checks from `web_v2/`: `npm run typecheck`, `npm run build`, then a Playwright smoke at `http://127.0.0.1:5173`.
- Every test app uses `Config(TESTING=True, DEV_LOGIN=True, DATA_DIR=tmp_path, OWNER_EMAIL='owner@wesleyan.edu')`. Never the default `api_v2/data`.
- Fake people only (`@wesleyan.edu` test addresses, made-up ID numbers and card UIDs).
- New columns or tables go in both `schema_v2.sql` and `db_v2` (`ADDED_COLUMNS` for columns); `SCHEMA_VERSION` 2 → 3 once, in Task 7.
- No new dependencies. No lint is configured.
- Keep `docs/TESTING.md` current as tests land.

## Security rules (tested, not assumed)

1. Every route that changes data or returns people data has a test for each role: anonymous, student, manager, admin/owner, and the podium PIN session.
2. Admin-only means `admin()` / `is_admin` (own account; a PIN session is never admin).
3. `student_id` reaches only the person and admins. No response sent to a manager or the podium contains it.
4. Managers see a partial profile only: name, preferred name, pronouns, photo, affiliation, class year, current badges. Never the email address, ID number, visits, cards, award history, or courses.
5. The podium never receives previous courses or any profile field beyond today's swipe welcome.
6. "Today" is the lab's local date (the server's local time), not the UTC date in `ts` columns.

---

### Task 1: Finish the pytest harness — Chris

**Files:** `api_v2/tests/conftest.py`, `api_v2/tests/test_harness.py`, `pytest.ini`

- [x] `app`, `conn`, `client_as` fixtures and `test_roles_sign_in` (December 15; committed in `70f8e4c`).
- [ ] Fix `test_seed_manager_trains_one_station` (`test_harness.py:9-11`): it reads `canAward` from `/api/me`, but it lives in `/api/state` → `me` (`domain_v2.py:246`).
- [ ] Rewrite the seed test for admin-only grants: manager `canAward == []`; owner `canAward` contains `BG-01` and `BG-02`. It is red until Task 2 for the manager half; split it so Task 1 ends green (owner half here, manager half in Task 2).
- [ ] Write `seed(conn)`: stations `ST-01`, `ST-02`; badges `BG-01`, `BG-02`; `badge_stations` `BG-01`→`ST-01`, `BG-02`→`ST-02`; user `mgr@wesleyan.edu`, role `manager`, `trainer_for = '["ST-01"]'` (kept so Task 2 proves Trainer For no longer grants).
- [ ] `pytest.ini`: `[pytest]`. Full suite green. Update `docs/TESTING.md`. Commit (with approval).

### Task 2: Only admins grant badges — Chris

**Files:** `api_v2/people_v2.py:369-378` (`can_award`), `api_v2/tests/test_awards_access.py`

- Rule: `can_award` is true only for `is_admin(me)` on an existing badge. `users.trainer_for` and its admin editor stay, unused for grants, so trainer grants can return later.
- [ ] Tests first: manager (with Trainer For `ST-01`) → 403 on `POST /api/awards` for `BG-01`, on `POST /api/awards/batch`, and on `POST /api/awards/<aid>/revoke`; PIN session → 403; owner → 200 and the award is saved / revoked; manager `canAward == []`.
- [ ] Revoke route: `admin()` gate (`server_v2.py`, `award_revoke`).
- [ ] Implement, full suite green, update `docs/TESTING.md`, commit (with approval).

### Task 3: Partial profiles for managers, backend — Chris

**Files:** `api_v2/people_v2.py:564` (`people`), `:129-140` (`profile_out`), `:346` (`badge_info`), `api_v2/server_v2.py` (`people_list`), `api_v2/tests/test_manager_access.py`

- Rule: `GET /api/people` stays staff-only. Admins get today's full payload. Managers get, per person, only the fields in Security rule 4. **Managers never see email addresses** (Chris, December 22), so person pages and the photo route need a key that is not the email; choose it at the start of this task (for example an opaque per-profile ID). Award-only people (`noProfile`) are left out for managers. `badge_info` shows hidden names only to `is_admin(me)`.
- [ ] Tests first: manager response has no `studentId`, `otherEmails`, `visits`, `lastSeen`, card fields, award history, or course fields (assert on the exact key set); student → 403; anonymous → 401; PIN session → 403; owner → full payload including `studentId`; hidden-name test from `badge_info` (manager `[]`, owner `['Hana']`); workshop bookers still visible to managers (`GET /api/workshops/<sid>/people` not 403).
- [ ] Implement, full suite green, update `docs/TESTING.md`, commit (with approval).

### Task 4: Partial profiles, frontend — Claude

**Files:** `web_v2/src/pages_staffwork_v2.tsx` (`People`, `PersonPage`, `AwardModal`, `RevokeModal`, `AwardBatch`), `web_v2/src/pages_people_v2.tsx` (`HoldersForStaff`), `web_v2/src/pages_staff_v2.tsx` (`StaffNav`), `web_v2/src/types_v2.ts`

- [ ] Managers: People tab and person pages render the partial view; no grant, batch, or revoke controls. Admins: unchanged.
- [ ] `npm run typecheck`, `npm run build`.
- [ ] Playwright smoke: as a manager, the `/api/people` response in the network log has no hidden field and no award controls appear; as owner, everything works.
- [ ] Commit (with approval).

### Task 5: Tests for features already built — Chris (Claude helps with fixtures)

**Files:** `api_v2/tests/test_cards.py`, `test_import.py`, `test_admin_roles.py`, `test_views.py`

Level 2–3 cases (details in `docs/TESTING.md`):
- [ ] Swipe-in: unknown card → `known: False` + ticket; known card → `known: True` and one `visits` row; a caller that is neither podium nor staff → 403.
- [ ] First-time setup: Wesleyan email → one confirm email in `cfg.OUTBOX`; right user confirms → card linked; other user → 403; reuse → `already: True`; expired link refused.
- [ ] Lost card: a new card for the same email marks the old one `replaced`; the old card becomes unknown.
- [x] Course groups (level 1, done December 22, `test_import.py`): `data_v2.parse_course_group` on the Moodle format `Course <Fa|Sp>_<year> <COURSE CODE> <professor>`; `patron`, empty, and malformed groups give `None`.
- [x] (Done December 22, level 3, `test_import.py`; patron badge grant untested until `seed`.) Moodle import (CSV columns First name, Last name, Email address, Groups): a fake CSV creates profiles and courses, splits current and previous by semester; a preview (`apply=False`) writes nothing; re-running it changes nothing; only admins may call it.
- [x] (Pinned December 22 as `test_profile_save_keeps_retired_course`, `xfail(strict=True)`; reproduced by execution.) **Known bug to pin (December 22):** the import writes courses straight into `profiles` (retired ones included), but `profile_values` keeps only non-retired courses (`people_v2.py:167`), so a person's first profile save silently drops imported retired courses. Chris confirmed the import contains retired courses, so this test is written red and the deferred "one course list" task returns before Task 6.
- [ ] Award import and hand-adding: `import_awards` saves rows; an admin can add a person's previous courses (verify the path exists; if not, record a gap and ask Chris).
- [ ] Roles: only admins change `users.role`; a manager or student → 403.
- [ ] Viewing: a student sees their own profile and badges (`/api/state`) and gets 403 for `GET /api/people`.
- [ ] Calendly: with no token, workshops are hidden and no network call is made.
- [ ] Update `docs/TESTING.md`, commit (with approval).

### Task 6: First-time setup checked against Moodle data — Chris

**Files:** `api_v2/people_v2.py:669-678` (`card_prefill`), `card_setup`, `card_confirm`; profile setup screen

- [ ] Read first: what `card_setup` / `card_confirm` and the profile gate do when a profile already exists from the import (not verified). Write down the current behavior before changing anything.
- Rule: the podium may show only the name on record (today's `card_prefill`, rate-limited to 3 lookups per swipe). Imported previous courses, preferred name, and pronouns appear only on the person's own signed-in account, where they confirm or correct them. The ID number is entered by the person on their own account.
- [ ] Tests: podium prefill response contains only `known`, `firstName`, `lastName`; after confirm, the signed-in person's profile shows the imported courses; the ID number saved on their own account is visible to them and admins only.
- [ ] Implement what is missing, full suite green, update `docs/TESTING.md`, commit (with approval).

### Task 7: On duty and swiping out, backend — Chris

Spec: `docs/specs/duty-shifts.md`.

- [ ] Tests first (the spec's acceptance list), including the local-date rule and every role.
- [ ] `shifts` table, `SCHEMA_VERSION` 3, duty route, swipe-out in `card_swipe`, stale-shift closing, admin shift list.
- [ ] Full suite green, update `docs/TESTING.md`, commit (with approval).

### Task 8: On duty, frontend — Claude

- [ ] On-duty switch in the manager's own dashboard/profile (disabled with a reason when they have not swiped in today); "Remember to swipe out at the podium" banner while on duty; podium message when a swipe ends a shift; admin shift list with "no swipe-out" marked.
- [ ] `npm run typecheck`, `npm run build`, Playwright smoke. Commit (with approval).

### Task 9: ID photo through the server — Chris writes the access check and tests; Claude the rest

Spec: `docs/specs/id-photo.md`.

- [ ] Tests first (the spec's acceptance list), with the upstream fetch replaced by a fake in tests.
- [ ] Route, config, fetch, frontend `<img>` with an initials fallback. Full suite green, typecheck, build, smoke. Commit (with approval).

### Task 10: Announcement popup — Claude

**Files:** `web_v2/src/App_v2.tsx:95-104` (daily welcome), its welcome component, `api_v2/people_v2.py:640-661` (`card_swipe` response), settings editor

- Personal devices: the daily welcome gets an overlay listing current lab-wide and Room 13 announcements the viewer may see (audience and expiry as `LabBanner` applies them). The header "Announcements" button is unchanged.
- Podium: no announcements. After a swipe, the welcome shows whether the lab coordinator is in: a `lab_coordinator` setting (an email chosen by an admin through `POST /api/admin/settings`, `server_v2.py:451`; check that it accepts a new key) and a visit by that person today (local date). Not set → nothing shown. The response carries only a yes/no, never the coordinator's visit times.
- [ ] Backend test (Chris, small): swipe response has `coordinatorIn` true after the coordinator swiped today, false otherwise, absent when the setting is empty; only admins change the setting.
- [ ] Frontend, typecheck, build, Playwright smoke. Commit (with approval).

---

## Deferred tasks (from the December 14 plan)

Kept for later; not core.

- **`first_awarded`:** `awards.first_awarded TEXT NOT NULL DEFAULT ''`; a new chain sets it to `awarded`, a renewal copies it from the active row it replaces, after a revoke a new chain starts; `init_db` backfills empty values. Would bump `SCHEMA_VERSION` 3 → 4.
- **One course list:** retired courses allowed in `courses_taken`, only active ones in `courses_current`, for every affiliation; `teaching` removed from code (column stays). Returns early if Task 5 finds imported retired courses.
- **Roster grant in `AwardBatch`:** admin picks a course; profiles with it in `courses_current`, not Faculty, not `noProfile`, fill the emails box.

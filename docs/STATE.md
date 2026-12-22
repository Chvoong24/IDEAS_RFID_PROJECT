# Current Project State

Last documented: December 22, 2026 (America/New_York).

## Milestone: Moodle import tests (December 22, 2026, ninth session)

Core-plan Task 5 started. `api_v2/tests/test_import.py` holds four level-1 tests of `data_v2.parse_course_group` and level-3 tests of `POST /api/admin/import/participants`: a preview writes nothing; apply creates profiles and courses and splits past from current by semester; a second apply changes nothing; a manager gets 403 and nothing is written. The retired-course bug is now confirmed by execution, not only source inspection: after an admin retires an imported course, the person's own profile save returns 200 and empties `courses_taken`. It is pinned as `test_profile_save_keeps_retired_course` with `xfail(strict=True)` (Chris accepted the recommendation; known-bug tests use this mark). The patron badge grant is untested until `seed` exists. Suite from `api_v2/`: `9 passed, 1 xfailed, 1 error` (missing `seed`). No application source changed. Details: `docs/TESTING.md`, "Current files".

## Pivot to core features (December 22, 2026)

Chris narrowed the work to a core feature list and approved a rewritten `docs/specs/core-plan.md` (ten tasks). Decisions: only admins grant badges for now (Trainer For data kept); managers see partial profiles (revises December 14); monitors go on duty after a podium swipe and end it by swipe or profile switch, forgotten shifts close as "no swipe-out" (`docs/specs/duty-shifts.md`); ID photos are fetched by the server, never stored, blocked on Wesleyan IT access (`docs/specs/id-photo.md`); announcements overlay the daily welcome pop-up; the podium shows whether the admin-chosen lab coordinator swiped in today. The daily email, badge-expiry reminders, `first_awarded`, one course list, roster grant, and QR claim are deferred (`docs/FEATURES.md`, "Future"). Ownership is mixed per task: Chris writes backend rules and tests with Claude's help; Claude writes frontend tasks for Chris to review.

Later the same day: managers never see email addresses (every account has one email), so manager views need a non-email person key (Task 3). Chris confirmed the Moodle import contains retired courses; source inspection found that `profile_values` (`people_v2.py:167`) drops them on the person's first profile save, so "one course list" returns before Task 6 and the bug is pinned by a red test in Task 5. Chris chose to start Task 5 (tests for built features) next, beginning with `data_v2.parse_course_group`; Task 1's `seed` is still open. No source code changed.

## Product scope (December 13, 2026)

`docs/FEATURES.md` maps each feature to its routes, functions, tables, and screens, with status and the scope decisions: Calendly stays as booking engine; Moodle is fully replaced after a one-time migration; training content is reading only; badges are granted manually, by roster batch or workshop QR (planned, not built; replaced the honor-system course awards on December 14). Its gap table lists Moodle content with no site equivalent and its open questions list undecided behavior.

## Testing (December 14, 2026)

The test pipeline, its per-level status, and its open decisions are in `docs/TESTING.md`. Run tests with the project venv: `../.venv/bin/python -m pytest tests` from `api_v2/`.

December 15: Chris wrote the first pytest harness (`app`, `conn`, `client_as`) and `test_roles_sign_in`, which passes. The `seed` fixture's test is written and red; `seed` itself is next. The harness and first test were committed in `70f8e4c`. December 22, end of day: `9 passed, 1 xfailed, 1 error` after the import tests (see the milestone above).

## Architecture decisions (December 13, 2026)

- The stack stays as is (Flask, SQLite, one `/api/state` snapshot, React); planned features fit it without new technology.
- Workshop badge grants and Faculty/Staff affiliation approval are designed in `docs/specs/course-badges.md` (not implemented; revised December 14, see its revision note).
- Faculty power is `users.role = admin`, granted when an admin approves the Faculty claim; the self-selected affiliation grants nothing.
- A card swipe gives a podium-only identity; full sign-in happens only on personal devices.
- Chris verified the USB reader reads UIDs from real Wesleyan student IDs.

## Course-badges redesign (December 14, 2026)

Chris dropped automatic course → badge awards; the December 13 sync decisions are void. Badges are granted manually: a workshop grant fills `AwardBatch` from the roster of a course's `courses_current`, and a workshop QR claim (10-minute window, 30-second rotating code, drawn with `segno`) lets attendees grant themselves the workshop's badge. Sections are separate course rows. Retired courses stay in `courses_taken`. Retiring a badge never revokes awards. One account per person is still wanted but is no longer a prerequisite. The full list is the revision note at the top of `docs/specs/course-badges.md`.

Also settled: `first_awarded` is kept; `profile_values` gains a `stored` parameter; the roster picker is admin only. Remaining open items are in `.claude/handoff.md`.

## Manager access (December 14, 2026; revised December 22, see above)

Managers are student workers and lose access to people data: profiles, visits, cards, and award records become admin only, and so does revoking. Trainers (Trainer For) still grant their own badges; workshop bookers stay visible to managers. Phase 1 is ready to plan; phase 2 (trainer revocation requests, "today in the lab") is deferred. Spec: `docs/specs/manager-access.md`.

## Focus (December 14, 2026)

Chris asked to stop refining details and move to testing and programming. Deferred design work stays recorded in the specs and is not pursued until the core plans are written and under test.

## Previous milestone (December 8, 2026)

Establishing reproducible local v2 development with automatic browser updates. Chris approved Vite and its React integration, recovery of reporting CSS, and creation of missing shared styles. Documentation population was explicitly requested after the implementation session was interrupted.

## Implemented in the working tree

- `web_v2/package.json`: Vite dev/build/watch scripts, React plugin, Node engine requirement; direct esbuild dependency removed.
- `web_v2/package-lock.json`: frontend dependency lockfile.
- `web_v2/index.html`: source entry replacing index_v2.html.
- `web_v2/vite.config.mjs`: localhost server, fixed port 5173, backend proxies, development CSP adjustment, polling at 300 ms.
- `web_v2/src/asset_alias_v2.ts`: explicit empty map until assets are supplied; domain import updated.
- `web_v2/src/styles/reporting.css`: recovered from the tracked original reporting stylesheet.
- `web_v2/src/styles/tokens.css` and `components.css`: newly authored baseline styles, not recovered originals.
- `web_v2/src/app_v2.css`: imports the local style files.

Original reporting directory deletions and desktop.ini deletion were already user changes. Do not revert them. No commits, pushes, or deployments were performed.

## Verification evidence

| Check | Result |
| --- | --- |
| npm install | Completed; npm reported zero vulnerabilities at that time |
| npm run typecheck | Passed during the session |
| npm run build | Passed during the session; generated dist/index.html and bundled assets |
| API through Vite | GET /api/state returned 200 |
| Development login/cookies/logout | Passed a disposable-data HTTP smoke check |
| Production CSP | Earlier generated HTML retained script policy and excluded development WebSocket additions |
| Mobile home width | Limited browser check found no horizontal overflow at 390 px |
| Native file watching | Did not detect edits in the agent environment |
| Explicit polling | Separate local server check detected change and served updated source |
| Browser hot refresh without reload | Inconclusive: repeated automation checks timed out or reset |
| Full test suite | Not run; referenced test files are absent |
| Latest repeat build/browser check before interruption | Final outputs were not collected; do not describe this repeat as passing |

A local standalone Chrome launch also failed under the execution environment. Avoid repeating long browser checks without first establishing a reliable test session.

## Runtime and environment notes

The agent installed Flask/requests and later Playwright into a scratch virtual environment under the chat's `work/` directory. This is not a repository development environment. Disposable API data also lived there. Do not rely on those paths for normal startup; use README setup.

Flask was started on port 8000 and may still be running after interruption. Temporary Vite servers on ports 5173/5174 were used; their presence must be checked before restarting. Do not kill unknown processes. Browser test state is disposable, not production data.

The temporary homepage text “refresh check” was removed; the last source inspection showed the original heading. Graphics remain missing. Native watcher limitations may be specific to the agent environment; polling has a CPU cost.

## Known gaps

No original importer, nightly script, fixture, or automated test suite was found. Backend dependencies are not locked. Existing runtime behavior, deployed version, hardware compatibility, restore procedure, and complete accessibility are unverified.

Bugs found by source inspection (not fixed):

- `people_v2.renewal_reminders` has no caller, so badge-expiry reminder emails never send.
- The 503 message in the `server_v2.py` catch-all route points to `tools/build_web_v2.py`, which does not exist; the build is `npm run build` in `web_v2/`.
- The card secret (`DATA_DIR/card_secret`) is not included in backups; losing it makes every linked card unrecognizable.

## Decisions and next step

See ADR-0001 (observed architecture), ADR-0002 (accepted Vite workflow), ADR-0003 (proposed recovery boundary).

Still open from December 8: Chris starts the two servers using README commands, edits a small visible React text value, and confirms automatic browser update. Then agree the report-submission test slice. Do not expand scope or refactor automatically.

Next from December 13: an implementation plan for `docs/specs/course-badges.md`, starting with a pytest harness and splitting the transaction out of `_write_awards`. Then design the podium-only identity, the card-secret backup, and the remaining gaps one at a time.

Next, updated December 22 (end of day): Task 5 card tests (swipe, setup/confirm, lost card), starting by reading what `card_setup` / `card_confirm` do with an imported profile; Task 1 (fix `test_harness.py`, write `seed`) is still open. See `.claude/handoff.md`. The December 14 six-task plan is superseded.

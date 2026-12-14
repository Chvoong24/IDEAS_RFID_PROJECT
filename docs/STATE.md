# Current Project State

Last documented: December 13, 2026 (America/New_York).

## Product scope (December 13, 2026)

`docs/FEATURES.md` maps each feature to its routes, functions, tables, and screens, with status and the scope decisions: Calendly stays as booking engine; Moodle is fully replaced after a one-time migration; training content is reading only; self-reported courses will award badges on an honor system (planned, not built). Its gap table lists Moodle content with no site equivalent and its open questions list undecided behavior.

## Architecture decisions (December 13, 2026)

- The stack stays as is (Flask, SQLite, one `/api/state` snapshot, React); planned features fit it without new technology.
- Course → badge awards and Faculty/Staff affiliation approval are designed in `docs/specs/course-badges.md` (approved, not implemented).
- Faculty power is `users.role = admin`, granted when an admin approves the Faculty claim; the self-selected affiliation grants nothing.
- A card swipe gives a podium-only identity; full sign-in happens only on personal devices.
- Chris verified the USB reader reads UIDs from real Wesleyan student IDs.

## Course-badges plan decisions (December 13, 2026, fourth session)

Planning the implementation surfaced conflicts with the approved spec; Chris decided:

- A trainer's revocation sticks: the sync does not re-award a badge whose latest award was revoked by anyone other than the sync (`updated_by = 'course sync'` marks the sync's own revocations).
- Retiring a badge never revokes anyone's award; retired badges are simply not newly awarded.
- One account per person: alias emails (`other_emails`, created by the same-name merge) will be removed in a separate spec that must be done before the course-badge sync is built.
- Course → badge mappings keep their history by semester; a student gets the badges a course mapped to in the semester they took it. Open: when a mapping change starts, unknown semesters, and where per-course semesters are stored.

Remaining open items and the draft plan outline are in `.claude/handoff.md`. The plan is saved to `docs/specs/course-badges-plan.md` once D1–D5 are settled.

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

Next, updated at the end of the fourth session on December 13: finish settling the plan's conflicts (mapping history details, then D3–D5) in mentorship style, then revise the spec and save the plan. A one-account spec is now a prerequisite for the course-badge sync.

# Engineering Learning Journal

## December 8, 2026 — architecture and development workflow

### Work discussed

Mapped the repository, traced report submission and card handling, identified state ownership, and began a Vite-based local workflow. Chris chose automatic browser refresh, approved its dependencies, and authorized creation of missing shared styles.

### Concepts introduced

- A modular monolith: one deployed backend with internal responsibility boundaries.
- Browser snapshot state versus authoritative database state.
- Development proxying: the browser calls its own origin while Vite forwards API requests to Flask.
- Hot module replacement versus a complete document reload.
- Database transactions do not automatically include filesystem writes or external email delivery.
- A card hash depends on a persistent secret; database backup alone is insufficient for recovery.
- Server-side authorization is separate from hiding controls in the UI.
- Source inspection, smoke checks, and full behavioral verification provide different levels of evidence.

These topics were discussed; this entry does not assert Chris has mastered them.

### Decisions made by Chris

Use automatic browser updates; approve Vite/React development dependencies; defer graphics; recover the tracked reporting stylesheet; create missing shared styles; populate project documentation for continuity.

### Problems and evidence

The old README referenced missing build/test/import/nightly scripts. v2 also imported CSS from deleted or unavailable directories. The workflow now uses local shared styles and Vite, but the missing test/import/nightly capabilities remain unresolved.

Browser refresh checks repeatedly failed to produce reliable evidence. A separate server check showed native watching missed an edit while explicit polling detected it. Polling was configured, but successful end-to-end browser refresh still needs confirmation.

### Process lesson

Repeated automation retries consumed time and credits. Future work should use a bounded verification plan, report the limitation early, and invite a simple user-run check when it is more reliable. Avoid turning a small collaborative slice into extended autonomous troubleshooting.

### Questions to revisit

Can Chris explain the report's path through the form, API wrapper, route, domain transaction, and snapshot reload? Which state belongs in React versus SQLite? Which card and backup files must survive a machine replacement? When would a separate state endpoint or durable mail queue be justified?

### Suggested next learning exercise

Trace one report submission together. Before changing code, identify the inputs, permission checks, transaction boundary, resulting rows, and UI refresh. Then design a small test for one important failure case.

## December 14–15, 2026 — first pytest harness (core-plan Task 1)

### Work done

Chris wrote `api_v2/tests/conftest.py` (`app`, `conn`, `client_as`) and `test_roles_sign_in` test-first, watched it fail for the right reason, made it pass, then broke the role write on purpose to confirm the test catches it. Chris then wrote the red test for `seed`.

### Concepts introduced

- A relevant test pins a behavior someone relies on; choose cases that can actually fail. Of owner/manager/student, only the manager case tests `client_as` (student is the default, owner is forced).
- pytest: `test_` functions, fixtures requested by parameter name, one instance per test, `yield` for teardown, factory fixtures (return the inner function, not a call to it), `ERROR` (fixture setup broke) vs `FAILED` (test assert was false).
- sqlite3: `execute(sql, values_tuple)` with `?` placeholders filled by position; why not to paste values into SQL; autocommit in `db_v2.connect`; `ON CONFLICT ... DO UPDATE` changes only the named columns; foreign keys decide insert order.
- Flask test client: one client = one cookie jar = one signed-in browser; `.post(json=...)`, `.status_code`, `.json` (a property).
- Python details that kept recurring: a name vs. a call (`close` vs `close()`, `_make` vs `_make()`); a string literal vs. a variable (`'email'` vs `email`); dict key vs. value; indentation decides which function a line belongs to; a function without `return` returns `None`.
- Finding APIs without being told: copy patterns from the project's own code first (`sign_in`, `server_v2.py:122-128`), then official docs for the installed versions, then `dir()` / `help()` and the REPL.

### Process lesson

Showing reference snippets with placeholder values (`'/some/url'`) led to them being pasted literally. Mark illustrative code clearly, prefer the project's own lines as examples, and explain the logic in plain English before syntax. Chris knows Python basics; new framework pieces need explaining the first time they appear.

### Questions to revisit

Why does `seed` need stations and badges inserted before `badge_stations`? Why does `client_as`'s `ON CONFLICT` keep a seeded `trainer_for`? What would make `test_seed_manager_trains_one_station` pass for the wrong reason?

## December 22, 2026 — pivot to core features

### Work done

Chris narrowed the scope to a core feature list and settled the open design questions one at a time (admin-only grants, partial manager profiles without emails, duty shifts, server-fetched ID photos, coordinator presence on the podium). The result is the rewritten `docs/specs/core-plan.md`. No code was written.

### Concepts introduced

- Server-side enforcement: an access rule is only real if the server applies it; hiding a screen is not security. Hence one test per role for every route.
- Why the ID photo is fetched by the server: a URL containing the ID number would leak it to every viewer's browser.
- Characterization tests: tests for code that already exists should pass on the first run; a failure means either the prediction or the code is wrong, and that is worked out before anything changes.
- Level-1 tests: a pure function (input → output, no database) needs no fixtures (`parse_course_group` is the first).
- Reading code for data flow found a bug before any test ran: two paths write the same column with different rules (import keeps retired courses, `profile_values` drops them).

### Questions to revisit

What does `parse_course_group` return for a section like `ENGR 101-01`, and is that what the lab wants? Why does "today" need the lab's local date when `ts` is stored in UTC?

## December 22, 2026 (later) — Moodle import tests (core-plan Task 5)

### Work done

`api_v2/tests/test_import.py`: four `parse_course_group` tests, the import preview / apply / rerun / admin-only tests, and the retired-course bug as an expected failure. Chris wrote the admin-only test; Claude finished the others at Chris's request after explaining each part.

### Concepts introduced

- Split one behavior per test so the failing test's name says what broke; compare a whole dict with `==` when the full shape matters.
- `x is None`, not `x == None`; `dict.get(key)` returns `None` for a missing key, so leaving `'apply'` out of the JSON means `apply=False`.
- Test data that does not depend on today's date (`Fa_2024` always past, `Fa_2099` always current).
- `sqlite3.Row` rows read by column name; `ORDER BY` for a stable order; `('x',)` is a 1-tuple, `('x')` is a string; JSON columns need `json.loads`.
- Check the database, not only the function's own report: a bug could report 0 changes and still insert a row.
- Test isolation: every test gets its own `tmp_path`, so its database starts empty; nothing carries over from another test.
- A refusal test must hit the real route; a wrong URL can return an error that makes the test pass for the wrong reason.
- `@pytest.mark.xfail(strict=True, reason=...)` for a known bug; check with `--runxfail` that it fails on the bug, not on the setup; `strict` turns an unexpected pass into a failure so the mark gets removed.

### Process lesson

Predict-the-result drills slowed Chris down; a finished file skipped the learning. What worked: small parts, the concept explained with the project's code, one marked worked example per new API, then Chris writes (or asks Claude to finish).

### Questions to revisit

Why does the rerun test check the row counts as well as `newProfiles`? What would `test_import_is_admin_only` prove if the URL were wrong? Why is the first apply in the rerun test only checked for status 200?

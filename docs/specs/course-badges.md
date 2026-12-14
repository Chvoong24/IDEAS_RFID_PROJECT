# Spec: Course → badge awards and affiliation approval

Status: approved design, December 13, 2026. Not implemented. Line references are to the working tree on that date.

> **Revisions in progress (December 13, 2026, plan session).** Chris has decided the following. The rest of this document has not been rewritten yet, so where they disagree, these take precedence:
> - Sync step 3 does not re-award a badge whose latest award was revoked by anyone other than the sync. The sync marks its own revocations with `updated_by = 'course sync'`.
> - Retiring a badge never revokes awards. Step 4 revokes a course award only when no listed course maps to the badge, whether or not the badge is retired.
> - "Mapping changes: applied immediately to every affected profile" is replaced: mappings keep their history by semester, and a course grants the badges it mapped to in the semester the person took it. The details are still open (see `.claude/handoff.md`).
> - One account per person is a prerequisite (separate spec); the sync assumes a single email per profile.

## Goal

Students and faculty list IDEAS courses on their profile; the badges those courses map to are awarded and revoked automatically (honor system). Faculty and Staff affiliations stop being self-asserted: an admin approves each one, and approved faculty get admin power.

## Decisions

| Topic | Decision |
| --- | --- |
| Mapping | Admins link courses to badges in the course editor |
| When a course awards | Listed under "taking now", "taken before", or (approved faculty) "teaching" / "taught before" |
| Course removed | Badges that course awarded are revoked, unless another listed course maps to the same badge |
| Semester rollover | Badges kept: "taking now" → "taken before", "teaching" → "taught before" |
| Trainer award of a badge held through a course | Renews it; the new award is not course-sourced, so removing the course no longer revokes it |
| Prerequisites | Not enforced for course awards; missing ones are noted on the award, as batch awards do |
| Expiry | A course award can expire; profile saves do not renew it. Renewal is a trainer's job |
| Mapping changes | Applied immediately to every affected profile |
| Moodle import | Sync runs after import, so migrated courses award badges |
| Award dates | `first_awarded` (start of the chain) and `awarded` (latest award or renewal) |
| Faculty permissions | Power comes from `users.role = admin`; "Faculty" is the displayed title from the affiliation |
| Faculty / Staff approval | Every claim needs individual admin approval |
| Approving Faculty | Also sets `role = admin` (deliberate exception to owner-only admin grants, `server_v2.py:517`) |
| Approving Staff | Verified title only; no role change. Lab staff roles stay with manager / Trainer For |
| Pending claim | Shown as "Faculty (pending)" / "Staff (pending)"; teaching courses award nothing until approved |
| Rejected claim | Person is sent back through the profile gate to choose an affiliation again |
| Leaving Faculty after approval | Admin role is not removed automatically; demotion stays an explicit admin action |
| Existing Faculty / Staff profiles at release | Set to pending for one-time review; existing roles untouched |

Rejected alternatives: deriving badge holdings from courses at read time (second source of truth for badge checks, expiry, exports, podium); a separate `faculty` role (duplicates every admin check); a `renews` chain link on awards (more history than needed).

## Data model

All additions are new tables (`CREATE TABLE IF NOT EXISTS`) or columns via `ADDED_COLUMNS` (`api_v2/db_v2.py:54`).

- `course_badges(course_id → courses.id, badge_id → badges.id, PRIMARY KEY (course_id, badge_id))`
- `awards.source_course TEXT NOT NULL DEFAULT ''` — course that created the award; empty for trainer, batch and imported awards.
- `awards.first_awarded TEXT NOT NULL DEFAULT ''` — set to `awarded` on a new award, copied from the replaced row on renewal. Existing rows: backfill to `awarded`.
- `profiles.courses_taught TEXT NOT NULL DEFAULT '[]'` — "taught before".
- `profiles.affiliation_status TEXT NOT NULL DEFAULT ''` — `'' | pending | approved | rejected`; empty for Student and Not affiliated.
- `profiles.affiliation_by`, `profiles.affiliation_at` — who decided, and when.

## Behavior

### Course-badge sync

One idempotent function in `people_v2.py` (working name `sync_course_badges(conn, email)`), called inside an existing transaction:

1. Wanted courses = `courses_current ∪ courses_taken`, plus `teaching ∪ courses_taught` if the affiliation is Faculty and approved.
2. Wanted badges = active badges mapped from wanted courses (`course_badges`), each with one source course.
3. For each wanted badge with no active award (expired awards count as held): insert an award with `source_course` set, prerequisites noted if missing.
4. For each active award with a non-empty `source_course` whose badge is not wanted: revoke it with a note naming the course.

Callers: `save_profile`, the course-mapping save in `save_list` (affected profiles only), affiliation approval and rejection, and the Moodle participant import.

**Prerequisite fix:** `_write_awards` opens its own `tx` (`people_v2.py:420`), and `tx` always runs `BEGIN IMMEDIATE` (`db_v2.py:45`), so it cannot run inside `save_profile`'s transaction (`people_v2.py:201`). Split the insert loop into a function that runs inside the caller's transaction; `_write_awards` keeps its transaction around it.

### Renewal

`_write_awards` already marks the active row `renewed` before inserting (`people_v2.py:422`). It must carry the replaced row's `first_awarded` into the new row and leave `source_course` empty for trainer awards.

### Rollover

Rollover is done by the browser when pre-filling the profile form (`web_v2/src/pages_people_v2.tsx:152`). Change it so `teaching` moves into `coursesTaught` instead of being cleared. The server cannot distinguish a rollover from a removal; badge retention depends on this pre-fill.

### Affiliation approval

- `profile_values` (`people_v2.py:143`): saving Faculty or Staff when the stored affiliation differs, or the stored status is not approved, sets status `pending`. Student and Not affiliated clear the status.
- Admin-only endpoint to approve or reject one profile, recording `affiliation_by` and `affiliation_at`. Approving Faculty sets `users.role = 'admin'` unless the user is already admin or owner. Then run the sync.
- Rejected profiles make `Lab.profileNeeded` true so the profile gate asks again.
- Admin queue of pending claims on the `People` page (`pages_staffwork_v2.tsx`).

### Profile form

- "Taught before" course picker for Faculty, beside "Courses I'm teaching".
- Courses that award badges show: "Adding this awards {badges}. Removing the course will remove the badge."
- Pending affiliations show "(pending)".

### Admin course editor

The course branch of `save_list` (`lab_v2.py:339`) accepts `badgeIds`, writes `course_badges` with the existing `_links` helper, then syncs affected profiles in the same transaction.

## Tests

pytest against a temporary SQLite database, calling domain functions directly. No test suite exists yet; setting one up is the first increment.

Sync:
- Adding a mapped course awards its badge with `source_course` and `first_awarded`.
- Running the sync twice changes nothing.
- Removing the course revokes the course award.
- A badge mapped from two listed courses survives removal of one.
- Rollover-shaped input (course moved from current to taken) keeps the badge.
- A trainer award after a course award is not revoked when the course is removed, and keeps `first_awarded`.
- An expired course award is not re-awarded.
- Missing prerequisites are noted, not blocking.
- Retired badges are not awarded.
- Teaching courses award only after Faculty approval.

Approval:
- Saving Faculty or Staff sets pending; Student does not.
- Approving Faculty grants admin; approving Staff does not change the role.
- Only admins can approve; rejection triggers the profile gate.
- Changing a mapping syncs existing profiles.

Frontend: `npm run typecheck`, plus a manual or Playwright check of the warning text and the rollover pre-fill.

## Out of scope

Podium-only swipe identity, card-secret backup, content pages, "who can help", calendar, and renewal reminder scheduling. Each needs its own discussion.

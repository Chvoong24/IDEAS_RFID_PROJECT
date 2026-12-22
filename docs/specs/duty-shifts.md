# Spec: On duty and swiping out

Status: approved design, December 22, 2026. Not implemented. Core-plan Tasks 7–8.

## Goal

Monitors (managers) who are running the lab mark themselves on duty and must end their shift, so admins know who was responsible and when. Students are never asked to swipe out.

## Decisions (Chris)

| Topic | Decision |
| --- | --- |
| Who goes on duty | Managers; admins and the owner may too. Never a podium PIN session |
| Going on duty | A switch in the person's own dashboard/profile. Allowed only after a podium swipe that day |
| Ending a shift | Either a podium swipe while on duty, or switching off in the profile |
| Reminder | While on duty, their dashboard shows "Remember to swipe out at the podium" |
| Forgotten swipe-out | The shift closes at the end of its day, marked "no swipe-out" for admins |
| Who sees shifts | Admins see every shift. A manager sees only their own on-duty state |
| Records | Kept, in a new `shifts` table (not new columns on `visits`) |

## Data

```sql
CREATE TABLE IF NOT EXISTS shifts (
  id       TEXT PRIMARY KEY,
  email    TEXT NOT NULL,
  started  TEXT NOT NULL,                 -- db.now(), UTC
  ended    TEXT NOT NULL DEFAULT '',      -- '' while open
  ended_by TEXT NOT NULL DEFAULT '' CHECK (ended_by IN ('', 'swipe', 'profile', 'auto'))
);
CREATE UNIQUE INDEX IF NOT EXISTS shifts_one_open ON shifts(email) WHERE ended = '';
```

The partial unique index makes "at most one open shift per person" a database rule, not just a code rule. `SCHEMA_VERSION` 2 → 3.

## Behavior

- **"Today"** is the lab's local date. `visits.ts` and `shifts.started` are UTC (`db_v2.now()`), while `db_v2.today()` is the server's local date, so a comparison has to convert (for example SQLite `date(ts, 'localtime')`; verify on the installed SQLite). A swipe at 9 pm Eastern is stored with the next day's UTC date; that case gets a test.
- **Going on duty:** `POST /api/me/duty {'on': true}` on the person's own account (`staff()` gate, not `viaPin`). Refused with a clear message if they have no visit today. Already on duty → no second shift.
- **Ending:** `POST /api/me/duty {'on': false}` sets `ended_by = 'profile'`. In `card_swipe`, a known card whose person has an open shift ends it with `ended_by = 'swipe'` (the visit is still recorded) and the response says the shift ended, so the podium can say so.
- **Stale shifts:** before any shift is read or written, open shifts whose local start date is before today are closed with `ended` = the end of that day and `ended_by = 'auto'`. No scheduler is needed.
- **State:** `/api/state` `me` gains `onDuty` (boolean) and whether they swiped in today, for staff only.
- **Admin list:** `GET /api/admin/shifts` (admin only): email, name, started, ended, `ended_by`, newest first. "No swipe-out" = `auto`.

## Acceptance tests (Task 7)

1. A manager with no visit today cannot go on duty; after a swipe they can.
2. A swipe late in the local evening (next day in UTC) counts as today.
3. Going on duty twice leaves one open shift.
4. A podium swipe by an on-duty manager ends the shift with `swipe` and still records a visit; a student's swipe never touches `shifts`.
5. Switching off ends the shift with `profile`.
6. An open shift from yesterday is closed as `auto` the next time shifts are read.
7. Student → 403 on `POST /api/me/duty`; PIN session → 403; anonymous → 401.
8. `GET /api/admin/shifts`: manager → 403, admin → 200 with every shift.

## Out of scope (Future list)

Users seeing who is on duty, notifications for students without orientation, rooms per terminal, an in/out option for everyone.

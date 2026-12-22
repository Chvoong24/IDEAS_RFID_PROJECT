# Feature Map

Drafted December 13, 2026 from source inspection (LSP symbols, route decorators, schema). Nothing here was exercised at runtime; "Built" means the code exists, not that it was tested.

## Product intent

Lab access today is scattered across in-person visits, email, Calendly, and Moodle, and training is gated behind Moodle: the Calendly link for badge training lives on the lab's Moodle page, which only students who took a class can see. The site removes that barrier. Anyone with a Wesleyan account can sign in, make a profile, and find training schedules, their badges, incident reporting, machines, and tools in one place.

Decisions (December 13, 2026):

- **Calendly stays** as the booking engine; the site is the front door to it.
- **Moodle is fully replaced** after a one-time migration of existing people, courses, and roles.
- **Training content is reading**, not tracked completion. Training happens through workshops, badges, and classes. Subject to change.
- **Badges are granted manually, never by courses.** After a workshop, the admin grants the badge to a course roster (batch), or attendees claim it from a short-lived QR code. Decided December 14, 2026; replaces the honor-system course awards. Designed in `docs/specs/course-badges.md`.
- **Faculty and Staff affiliations need admin approval.** Approved faculty get `role = admin`; approved staff get a verified title only.
- **Managers (student workers) see no people data** beyond workshop bookers and, later, who swiped in today. Only admins see profiles, visits, cards, and award records, and only admins revoke. Trainers keep granting their own badges. Decided December 14, 2026; designed in `docs/specs/manager-access.md`. Revised December 22 (below).
- **Card swipes give a podium-only identity.** Full sign-in happens only on personal devices. The reader works with real Wesleyan student IDs (verified by Chris).

Decisions (December 22, 2026; core plan `docs/specs/core-plan.md`):

- **Core first.** Only the core features are built now; everything else is in "Future (deferred)" below.
- **Only admins grant badges, for now.** Trainer For data stays, unused for grants.
- **Managers see partial profiles** (name, preferred name, pronouns, photo, affiliation, class year, current badges). This revises the December 14 "no people data" decision; see the revision note in `docs/specs/manager-access.md`.
- **Monitors go on duty and swipe out.** `docs/specs/duty-shifts.md`.
- **ID photos are fetched by the server, never stored.** Blocked on server access from Wesleyan IT. `docs/specs/id-photo.md`.
- **Lab coordinator presence on the podium.** An admin-chosen `lab_coordinator` setting; the podium welcome shows whether that person swiped in today.

## Where things live

- Routes: all in `api_v2/server_v2.py`, inside `create_app`.
- Schema: `api_v2/schema_v2.sql`.
- Frontend state: one `/api/state` payload built by `domain_v2.build_state`; screen logic in the `Lab` class in `web_v2/src/domain_v2.ts`; routing and app-wide effects in `web_v2/src/App_v2.tsx`.
- Roles (access): `users.role` is `student | manager | admin | owner`. Affiliation (identity): `profiles.affiliation` is `Student | Faculty | Staff | Not affiliated`. Faculty is an affiliation with a "teaching" course list, not an access role.

## Status key

**Built** · **Partial** (data or pieces exist, the user-facing piece does not) · **Planned** (agreed, not built) · **Gap** (Moodle provides it today; nothing in the site yet) · **Legacy** (migration or v1 support only)

## Features

### Sign-in and accounts: Built

Any verified `@wesleyan.edu` Google account gets a `student` user on first sign-in; no Moodle or class prerequisite. Podium staff sign in with a PIN.

- Backend: `sign_in`, `auth_google`, `auth_dev` (local only, `MS_DEV_LOGIN`), `auth_pin` in `server_v2.py`; `auth_v2.verify_google_token`
- Routes: `POST /api/auth/google|dev|pin|logout`, `GET /api/me`
- Tables: `users`
- Screens: `SignIn` (`pages_staff_v2.tsx`)

### Profiles: Built

Made on first visit and re-confirmed each semester; at a new semester, "taking now" courses roll into "taken before". Includes a same-name duplicate check and profile deletion.

- Backend: `people_v2.save_profile`, `profile_values`, `answer_same_name`, `dupe_pairs`, `delete_profile`
- Routes: `POST /api/profile`, `POST /api/profile/same-name`, `DELETE /api/profile`
- Tables: `profiles`, `profile_links`
- Screens: `ProfileEdit`, `ProfileFields`, `ProfilePage`, `SameName`, `Welcome` (`pages_people_v2.tsx`); the profile gate is the first `useEffect` after the 401 handler in `App_v2.tsx`, driven by `Lab.profileNeeded`

### Courses on profiles: Built (self-reported)

Students tick IDEAS/CoDES courses they are taking now and have taken before; faculty tick courses they teach. Choices come from the admin-managed course list. Course membership does not gate anything.

Planned (December 14, 2026): one list for everyone, "now" (active courses) and "before" (all IDEAS courses, including retired); the faculty `teaching` field is dropped. See the revision note in `docs/specs/course-badges.md`. Deferred December 22, 2026 (listed at the end of `docs/specs/core-plan.md`).

- Backend: `profile_values` (validates against `courses`), `lab_v2.courses`
- Tables: `courses`, `semesters`, `profiles.courses_taken|courses_current|teaching`
- Screens: course pickers in `ProfileFields` (`pages_people_v2.tsx`)

### Workshop badge grants: Planned

Two manual grant paths, both building on `people_v2.award_batch`: (1) the admin picks a course in `AwardBatch` and its `courses_current` roster fills the emails list; (2) a workshop QR code, open 10 minutes, rotating every 30 seconds, that grants its badge to whoever scans it (claim held 1 hour for sign-in). Courses never award or revoke badges. Details in the revision note of `docs/specs/course-badges.md`. The roster fill (admin only, Faculty excluded) and the QR claim are deferred (December 22, 2026; not core).

### Manager access: Planned (core)

Revised December 22, 2026: managers see partial profiles (no ID number, emails beyond the main one, visits, cards, award history, or courses); only admins grant and revoke badges; hidden badge-holder names only for admins. Core-plan Tasks 2–4. Phase 2 (trainer revocation requests, "today in the lab") is deferred. Details in `docs/specs/manager-access.md`.

### On duty and swiping out: Planned (core)

Managers switch "on duty" in their own profile after a podium swipe that day; a podium swipe or the switch ends the shift; a forgotten shift closes at the end of the day as "no swipe-out". Admins see all shifts. New `shifts` table. Core-plan Tasks 7–8; `docs/specs/duty-shifts.md`.

### ID photo: Planned (core, blocked)

The server fetches the Wesleyan ID photo from the profile's ID number on request; visible to the person, managers, and admins; never stored. Blocked on server access from Wesleyan IT; built against a dummy link first. Core-plan Task 9; `docs/specs/id-photo.md`.

### Badges and training: Built

Badge definitions with tiers, prerequisites, expiry (months or graduation), and "use alone". Trainers award to one person or a batch; admins revoke and import past awards. Planned (core-plan Task 2): only admins grant. Badge pages show holder counts and first names (people can hide theirs).

- Backend: `people_v2.award_badge`, `award_batch`, `revoke_award`, `import_awards`, `can_award`, `award_expiry`, `badge_info`, `load_badges`
- Routes: `POST /api/awards`, `/api/awards/batch`, `/api/awards/<aid>/revoke`, `/api/awards/import`
- Tables: `badges`, `badge_requires`, `badge_stations`, `badge_items`, `awards`
- Screens: `BadgePage`, `MyBadges`, `BadgeCard`, `BadgeCardPrint` (`pages_people_v2.tsx`); `AwardBatch`, `PersonPage` (`pages_staffwork_v2.tsx`)

### Workshops: Built (Calendly-backed)

Upcoming sessions and how full they are, read from Calendly and cached. Workshops link to the badge they lead to and the badge they require; "Suggested for you" lists workshops for badges the person lacks. Booking happens on Calendly, prefilled with name and email. Hidden entirely when no Calendly token is set.

- Backend: `lab_v2.cal_state`, `cal_sessions`, `cal_refresh`, `workshop_invitees`, `workshops`
- Routes: `GET /api/workshops/<sid>/people` (staff), `POST /api/admin/calendly/refresh`
- Tables: `workshops` (`leads_to`, `requires`), `workshop_items`
- Screens: `WorkshopsPage`, `WorkshopsBox` (`pages_people_v2.tsx`); `StaffWorkshops` (`pages_staffwork_v2.tsx`); `Lab.suggestedWorkshops`, `Lab.signupUrl`

### Inventory browsing and safety data: Built

Stations, machines, tools and consumables, storage places, and safety data sheets (MSDS). Materials show where they are not safe to use.

- Backend: `domain_v2.build_state`, `load_items`, `view_of`
- Routes: `GET /api/state`, `GET /msds/<name>`
- Tables: `stations`, `items` and its link tables, `item_state`, `msds`, `item_msds`, `item_safe_for`
- Screens: `Home`, `StationPage`, `ItemPage`, `TcPage`, `InHouse`, `Places`, `Place`, `MsdsPage` (`pages_public_v2.tsx`)

### Reports and incidents: Built

Anyone can report a problem with an item or file a full incident report, with a photo and optional anonymity. Incidents email the configured addresses. Replaces "in person or by email".

- Backend: `domain_v2.create_report`, `_incident_email`, `save_data_url`
- Routes: `POST /api/reports`, `GET /api/reports/<rid>/photo`
- Tables: `reports`, `report_history`, `common_reports`, `photos`
- Screens: `ReportChooser`, `ReportForm`, `IncidentForm`, `Thanks` (`pages_public_v2.tsx`)

### Triage and item state (staff): Built

- Backend: `update_report`, `set_status`, `count_item`, `set_damaged`, `set_expires`, `reveal` (admin only, logged), `clear_flagged`
- Routes: `POST /api/items/<iid>/status|count|damaged|expires`, `GET /api/items/<iid>/history`, `POST /api/reports/<rid>/reveal|clear-flagged`
- Tables: `item_state`, `item_history`, `reports`, `report_history`
- Screens: `Reports`, `ReportDetail`, `StatusButtons`, `CountIt` (`pages_staff_v2.tsx`); `Dashboard`, `StaffItems` (`pages_staffwork_v2.tsx`)

### Announcements: Built

Notes aimed at the lab, a room, a station, a place, or an item, for everyone or staff only, with optional expiry.

- Backend: `domain_v2.save_note`, `remove_note`
- Routes: `POST /api/notes`, `DELETE /api/notes/<nid>`
- Tables: `notes`
- Screens: `LabBanner` (`pages_public_v2.tsx`); `NoteEditor` (`pages_staff_v2.tsx`); `StaffNotes` (`pages_staffwork_v2.tsx`); header "Announcements" button in `App_v2.tsx`

Planned (core-plan Task 10): current lab-wide and Room 13 announcements as an overlay on the daily welcome pop-up (today the pop-up shows only name, pronouns, and badges, `App_v2.tsx:95-104`). The podium shows no announcements; its swipe welcome shows whether the lab coordinator swiped in today.

### Lab schedule: Built (weekly hours only)

A day / hours / notes table. Whether this covers Moodle's "semester schedule" is unconfirmed.

- Backend: `lab_v2.schedule`; edited through the generic admin list editor
- Tables: `schedule`
- Screens: `SchedulePage` (`pages_people_v2.tsx`)

### Cards and podium: Built

A USB card reader at the podium identifies people; first-time card setup is confirmed by emailed link (Wesleyan) or staff PIN (visitors). The podium returns home after 2 idle minutes.

- Backend: `people_v2.card_swipe`, `card_prefill`, `card_setup`, `card_confirm`
- Routes: `POST /api/cards/swipe|prefill|setup|confirm`, `/api/admin/podium*`, `/api/admin/pin`
- Tables: `cards`, `card_setups`, `visits`, `podium_devices`
- Screens: `CardSetup`, `CardConfirm` (`pages_people_v2.tsx`); reader and idle timer in the podium `useEffect` in `App_v2.tsx`

### Maintenance: Built

- Backend: `lab_v2.maintenance_state`, `complete_task`, `undo_task`, `set_initials`
- Routes: `POST /api/maintenance/done`, `/api/maintenance/<lid>/undo`, `/api/me/initials`
- Tables: `maintenance_tasks`, `maintenance_task_items`, `maintenance_log`
- Screens: `Maintenance` (`pages_staffwork_v2.tsx`)

### Administration and data: Built

Editing of items, stations, badges, workshops, courses, semesters, schedule, and other lists; users and roles (Trainer For, Maintains); settings; retired records; CSV exports; backups.

- Backend: `domain_v2.save_item`, `save_simple`, `retire`; `lab_v2.save_list`; `data_v2.export_*`, `backup`, `backups`
- Routes: `/api/admin/*`, `GET /api/export/<what>.csv`, `GET /api/people`
- Screens: `Admin` and its sub-editors (`pages_admin_v2.tsx`); `DataPage`, `People` (`pages_staffwork_v2.tsx`)

### Moodle participant import: Legacy

One-time migration. Creates or updates profiles by email, records courses from Moodle groups, sets staff roles from patron/core/monitor groups, and awards the Patron badge to the patron group. Re-runnable, but after migration it has no ongoing role.

CSV columns: First name, Last name, Email address, Groups. Course groups look like `Course Fa_2024 ENGR 101 Smith` (Chris, December 22); the file includes retired, current, and previous courses.

- Backend: `data_v2.import_participants`, `parse_course_group`
- Routes: `POST /api/admin/import/participants`
- Screens: import in `DataPage` (`pages_staffwork_v2.tsx`)

## Future (deferred, December 22, 2026)

Not core. Decided so far:

- **Daily email** to the lab coordinator (Ben) at 7 am: new incident and problem reports from the last day, later report tracking and announcements. Skipped on empty days. An anonymous reporter is never named. Badge-expiry reminders (`renewal_reminders`) run from the same daily job. Recipient is a setting, not a hard-coded address. Likely a systemd timer on the host. To revisit with Chris.
- From the December 14 plan: `first_awarded`, one course list for everyone, the roster grant, and the workshop QR claim.

Chris's Future list, not yet designed: lab-, equipment-, and tool-level announcements with logos; weekly announcement digest and a queued message to all users; monitor notifications when a user without orientation signs in (and a note to that user with the Calendly link); monitors seeing who is in today with profiles and photos (conflicts with the partial-profile rule unless revisited); users seeing who is on duty; machine sorting; station profiles and item cards with how-to video links; Discourse integration; embedded FLAG pages; "change photo" (upload or podium); more first-time setup questions; badging allowance granted to managers by admin (Trainer For already holds this data); a room for each terminal; an in/out option for everyone, out by end of day; reports to managers and admins, including professors getting student logging reports.

## Gaps: Moodle content with no site equivalent

| Moodle today | Site today | Kind |
| --- | --- | --- |
| Policy sheet | Nothing | Staff-edited page |
| Lab coordinator and contact info | Only incident email settings | Staff-edited page |
| Safety and training reading | MSDS, badge descriptions, "not safe for" | Staff-edited pages |
| Reading material for equipment | No manual or guide field on items | Staff-edited content per item |
| Skills and which monitors have them | Badge pages list holders' first names; nothing marks staff or answers "who can help with X" | Structured feature |
| General calendar | Weekly hours and Calendly sessions only | Structured feature |
| Semester schedule | Possibly covered by `schedule` | Needs confirming |

## Known issues

- Imported retired courses are lost on the person's first profile save: the import writes them into `profiles.courses_taken` (`data_v2.py:236`), but `profile_values` keeps only non-retired courses (`people_v2.py:167`). Found by source inspection December 22, then reproduced and pinned the same day by `tests/test_import.py::test_profile_save_keeps_retired_course` (`xfail(strict=True)`); fixed by "one course list".

- Badge-expiry reminder emails never send: `people_v2.renewal_reminders` has no caller. The README's former nightly job (`tools/nightly_v2.py`) is not in this checkout.
- The 503 message in `server_v2.py` (catch-all route) tells people to run `tools/build_web_v2.py`, which does not exist; the build is `npm run build` in `web_v2/`.

## Open questions

- Does "semester schedule" mean weekly open hours (built) or term dates and events (not built)?
- "Who can help": should the directory list staff only (monitors) or any badge holder who opts in?

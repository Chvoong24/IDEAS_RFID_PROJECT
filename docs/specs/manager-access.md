# Spec: Manager access

Status: approved design (phase 1), December 14, 2026. Not implemented. Line references are to the working tree on that date.

> **Revised December 22, 2026 (core plan).** Where they disagree, these take precedence over the body below:
> - **Managers see partial profiles.** The People tab and person pages stay for managers, showing only name, preferred name, pronouns, photo (`docs/specs/id-photo.md`), affiliation, class year, and current badges. Never the ID number, other emails, visits, cards, award history, or courses. Admins see everything. `GET /api/people` stays a staff route and filters fields by role.
> - **Only admins grant badges, for now.** `can_award` is admin only; Trainer For no longer grants but its data and editor stay so trainer grants can return. The "Award badges" tab for trainers is dropped. Revoking stays admin only.
> - **Managers never see email addresses** (December 22). Person pages and photos need a non-email key, chosen in core-plan Task 3. Every account has one email (Chris).
> - Unchanged: hidden badge-holder names only for admins; workshop bookers visible to managers; PIN sessions see no people data.
> - Phase 2 "today in the lab" and the Future-list item "monitors see who's in, with profiles and photos" are not core.

## Goal

Managers are student workers. For safety and privacy they keep the lab-operations screens but lose access to other people's data. They can see who swiped into the lab today and who booked a workshop, and nothing more about people. Only admins (faculty are given the `admin` role) and the owner see profiles, visit history, cards, and award records. Managers grant only the badges they are trainers for. This policy may change later.

## Decisions (Chris)

| Topic | Decision |
| --- | --- |
| Who is "faculty" for access | The `admin` role. The `Faculty` affiliation (`people_v2.py:13`) is self-reported and never grants access |
| Managers keep | Reports, items and item status, notes, maintenance, places, inventory data exports (`reports`, `items`, `maintenance`) |
| Managers lose | The staff People directory and person pages, other people's visit history and cards, badge-holder lists beyond the public view |
| Badge grants | Admins: any badge. Managers: only badges of stations on their Trainer For list. This is today's `can_award` (`people_v2.py:369-378`), already enforced on grant, batch grant, and revoke (`:407`, `:439`, `:490`) |
| Revoking | Admin only. Trainers file a revocation request that admins review (phase 2) |
| Workshop bookers | Managers may still see the list for a session (`GET /api/workshops/<sid>/people`). The list is fetched from Calendly but shown on this site |
| New for managers | A "today in the lab" view: who swiped in today (phase 2) |

## Current manager access to people data (verified)

The `staff()` gate (`server_v2.py:115`) and `is_staff` (`people_v2.py:43-44`) admit `manager`, `admin`, and `owner`.

| Surface | Where | Change |
| --- | --- | --- |
| All profiles, awards, visit counts, last seen, card status, staff roles | `GET /api/people` `server_v2.py:370` → `people()` `people_v2.py:564` | Admin only (`admin()` gate) |
| People tab and person pages | `StaffNav` `pages_staff_v2.tsx:309` | Show for `isAdmin` only |
| Badge holders with links to person pages | `HoldersForStaff` `pages_people_v2.tsx:76,80-88` (calls `api.people()`) | Admin only; managers see the public holder count and names |
| Names hidden with `hide_from_badges` | `badge_info` `people_v2.py:346` (`see_all`) | `is_admin` instead of `is_staff` |
| Grant, batch grant, revoke | `server_v2.py:343,348,353`; `can_award` `people_v2.py:369-378` | Backend unchanged. `AwardModal` and `RevokeModal` (`pages_staffwork_v2.tsx:206,223`) are only reachable from `PersonPage` (`:175`), which becomes admin only; trainers keep `AwardBatch`. Revoke route becomes admin only |
| Workshop bookers | `server_v2.py:376`, `workshop_invitees` `lab_v2.py:265` | Unchanged |
| Awards CSV | `server_v2.py:413` | Already admin only |
| Revealing an anonymous reporter | `pages_staff_v2.tsx:258` | Already admin only |

## Phases

**Phase 1 (core, ready to plan):** the access restrictions in the table above. Admin-only `GET /api/people`, People tab, person pages, and `HoldersForStaff`; `badge_info` `see_all` becomes `is_admin`; `POST /api/awards/<aid>/revoke` becomes admin only. Trainers keep grant and batch grant. No new tables or screens.

**Phase 2 (planned, design deferred):**

1. **Revocation requests.** A trainer files a revocation request for a badge they train; admins review it and revoke or decline. Until this exists, trainers ask an admin directly. To design: storage (not the `reports` table, `schema_v2.sql:122`, which every manager can read); how the trainer identifies the person; how admins are notified (`mail_v2`, a tab count, or both); whether the trainer sees the outcome.
2. **"Today in the lab".** Who swiped in today. To design: row contents (name, swipe time, badges held), people without a profile, where "today" starts (lab time zone), and whether podium PIN sessions see it. No endpoint exists; visits are only written, through `POST /api/cards/swipe` (`server_v2.py:324`).

**Unchanged unless revisited:** at the podium, a manager can register a card for someone outside Wesleyan without the PIN (`people_v2.py:696`). That is an action, not a view of people data.

## Out of scope

Badge-holder visibility for students, the course-badges roster picker (follows from this spec: it reads all profiles, so it is admin only), and one account per person.

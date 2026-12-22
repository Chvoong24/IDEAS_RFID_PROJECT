# Spec: ID photo

Status: approved design, December 22, 2026. Not implemented. Core-plan Task 9.

## Goal

Profiles show the person's Wesleyan ID photo, looked up from their ID number, without storing photos and without sending ID numbers to anyone who should not have them.

## Decisions (Chris)

| Topic | Decision |
| --- | --- |
| Storage | None. Fetched when needed |
| Who sees a photo | The person, managers, admins |
| Where it is fetched | By our server, never by the viewer's browser from the Wesleyan link |
| Source link | Requires a Wesleyan login. The real format is not needed yet; build against a dummy link |

Rejected: the browser loading the Wesleyan link directly. It would work for anyone signed in to Wesleyan, but every viewer's browser would receive the student's ID number in the URL and its history, breaking the rule that the ID number reaches only the person and admins.

## Blocker

Our server has no Wesleyan login, so it cannot fetch real photos until Wesleyan IT provides server access (service account, API key, or similar). Until then the route behaves as "no photo".

## Behavior

- **Config:** `ID_PHOTO_URL`, a URL template with `{id}` (environment variable; empty by default). Any credential Wesleyan IT provides goes in the service settings, never in the repository (same rule as the SMTP password, `config_v2.py`).
- **Route:** `GET /api/people/<key>/photo`, where `<key>` is the non-email person key chosen in core-plan Task 3 (managers never see email addresses). Allowed: the person themselves (own account), managers, admins. The podium PIN session and students viewing others → 403; anonymous → 401.
- The server reads `profiles.student_id` (stored only for the Student affiliation, up to 30 characters, `people_v2.py:146,175`), and uses it only if it is digits only; otherwise "no photo". The ID number never appears in the response, headers, or logs.
- Upstream fetch: short timeout, size limit, and the response must be an image content type; otherwise "no photo".
- "No photo" (no ID, not configured, upstream failure) → 404; the frontend shows initials. Upstream failures are logged (status only, no ID number); they are not hidden.
- Successful responses: the image bytes, its image content type, `Cache-Control: no-store`.

## Acceptance tests (Task 9)

Tests replace the upstream fetch with a fake (monkeypatch); no network.

1. Person, manager, admin → 200 with the image and `Cache-Control: no-store`.
2. Student viewing someone else → 403; PIN session → 403; anonymous → 401.
3. No ID number, a non-digit ID, or an empty `ID_PHOTO_URL` → 404 and the fake is never called.
4. Upstream error, timeout, or non-image response → 404.
5. The ID number does not appear in any response body or header, including errors.

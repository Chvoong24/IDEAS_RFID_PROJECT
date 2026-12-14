# Requirements

Status: initial baseline, December 8, 2026. Existing behavior is evidence, not automatic product approval.

## Confirmed user objectives

- Understand the system well enough to design, implement, debug, and maintain functionality personally.
- Work collaboratively in small, reviewable increments.
- Establish a local v2 workflow with automatic browser updates.
- Defer original graphics until they can be supplied.
- Reuse recoverable reporting styles and create the missing shared styles.
- Preserve ownership of implementation and require explicit approval for changes.

The repository describes a lab website replacing Calendly/Moodle workflows. Exact replacement requirements remain unresolved.

## Candidate functional requirements derived from source

| ID | Candidate requirement | Evidence / limit |
| --- | --- | --- |
| FR-001 | Browse stations, equipment, tools, supplies, locations, safety information | Public pages and inventory domain |
| FR-002 | Submit issue/incident reports with identification and optional photos | Report routes and create_report |
| FR-003 | Let staff triage reports and update inventory state | Staff pages and mutation routes |
| FR-004 | Support Wesleyan sign-in and role-based permissions | auth_v2 and server session handling |
| FR-005 | Maintain profiles and training badge awards | people_v2; acceptance policies need review |
| FR-006 | Register cards and record lab visits | Keyboard-reader path; hardware untested |
| FR-007 | Track maintenance completion and undo/history | lab_v2 |
| FR-008 | Display Calendly workshops and staff attendance information | Integration currently retained |
| FR-009 | Manage catalog data, announcements, staff assignments, and podiums | Admin/staff routes |
| FR-010 | Import participant CSVs, export records, and make backups | data_v2; recovery incomplete |
| FR-011 | Restrict disclosure of anonymous reporter identity and audit reveals | reveal function |

## Nonfunctional requirements to agree

- Reliability: define acceptable data loss and recovery time; verify restoration on a fresh machine.
- Security/privacy: define student data access, retention, anonymous-report wording, and audit requirements.
- Performance: establish expected concurrent phones/podiums, dataset size, and acceptable response times.
- Accessibility: establish keyboard, screen-reader, contrast, and touch-target acceptance checks.
- Maintainability: documented startup commands, meaningful regression tests, manageable module boundaries.
- Operations: determine host, HTTPS, backups, monitoring, and ownership of external credentials.

## Current constraints

The implementation uses SQLite and local file storage. The README historically targeted a Raspberry Pi, but production topology is unverified. The original import/build/nightly scripts and tests are absent. Original graphics remain unavailable. No new dependency, destructive action, or deployment is authorized by this document.

## Development workflow acceptance criteria

1. A clean environment can install declared dependencies and start Flask and Vite.
2. The app loads at port 5173 and accesses Flask through the development proxy.
3. Editing a React component updates the open page automatically; verify state preservation where supported.
4. Typechecking and production bundling have clear commands.
5. Production output does not include development-only CSP relaxations.
6. Development data is isolated from production data and integrations are explicitly configured.
7. Missing images are documented without invented content.

Criteria 2, 4, and 5 received limited passing checks. Criteria 1 and 3 require a fresh repeatable verification. This is not full application acceptance.

## Out of scope for the current slice

Production deployment, RFID hardware changes, new lab features, broad refactoring, replacing Calendly/Moodle, full data migration, and redesign of existing pages.

## Unresolved questions

Which workflows replace Calendly/Moodle versus integrate with them? Which generation is deployed? Where are authoritative asset/participant inputs? What are badge prerequisite, guest orientation, waiver, and retention policies? How should backups be restored and tested? What is the minimum first usable lab release?

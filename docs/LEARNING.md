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

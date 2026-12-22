# Development Roadmap

Updated December 8, 2026. This is a proposed sequence, not blanket implementation authorization.

> **December 22, 2026:** current work follows `docs/specs/core-plan.md` (core features, test-first). The milestones below predate it and are kept for reference.

## Milestone 1: Reproducible local v2 development — in progress

Completed: Vite/React integration, proxy configuration, standard HTML entry, dependency lockfile, explicit empty asset alias map, recovered reporting CSS, newly authored shared styles, passing typecheck/build and limited API smoke checks.

Remaining:

- Verify automatic React refresh in a normal user-run browser/editor session. Server-side polling detected changes; browser preservation checks were inconclusive.
- Repeat setup from a clean environment using the documented commands.
- Check production output served by Flask, including file routes.
- Confirm acceptable visual baseline and keyboard behavior.
- Supply original graphics later and populate aliases deliberately.

Exit: startup, refresh, API proxy, typecheck, and build are independently reproducible.

## Milestone 2: One understood and tested vertical feature

Trace report submission from form to route to transaction and back to the UI. Chris leads core implementation and test design.

Proposed checks: valid submission/history/status change; invalid target/type; access restrictions; anonymous identity visibility; rate-limit behavior and incident exemption. Add one browser smoke test after stable startup. Do not recreate an imagined missing test suite.

Exit: a representative workflow has agreed acceptance criteria and meaningful repeatable checks.

## Milestone 3: Recovery and security baseline

Agree backup contents and restore procedure, including card secret and PDFs. Exercise restoration with disposable data. Review role/podium boundaries and email failure behavior. Decide whether an ordered migration approach is needed.

Exit: recovery and permission expectations are documented and verified against agreed tests.

## Milestone 4: Product scope and next feature

Clarify Calendly/Moodle replacement scope, intended deployment, guests/waivers, badge policies, and missing import tooling. Choose a small feature that Chris can implement end to end. Use ADRs only for consequential choices.

## Deferred improvements

Smaller snapshot endpoints, background email delivery, expanded automation/CI, broader UI audits, and performance work remain proposals. Prioritize them using measured failures or confirmed requirements.

# ADR-0003: Define a complete recovery boundary

Status: Proposed; no recovery implementation authorized by this record.
Date: December 8, 2026.

## Context

The current backup function copies SQLite and photos. Card recognition depends on card_secret, which is omitted. MSDS PDFs and session_secret are also omitted. Photo copies are shared between database snapshots. A backup operation therefore does not establish complete restoration capability.

## Alternatives

1. Keep database/photo backups and document manual recovery of other files: small code change, but operationally fragile.
2. Define a complete versioned recovery bundle and test restoration: clearer recovery guarantees, with additional implementation and secret-handling requirements.

## Proposed direction

Agree required recovery contents, data-loss tolerance, retention, and secure storage before implementing. Include the persistent card secret or explicitly accept card re-registration. Decide how sessions should behave after restoration. Include PDFs or a verified reproducible source. Coordinate photo/database snapshots and test a fresh-machine restore with disposable data.

## Consequences

Recovery bundles contain sensitive data and secrets and need controlled access. A successful backup must be distinguished from a verified restore. Off-device copies and ownership need explicit agreement.

## Open questions

Who performs restoration? Where are copies stored? How frequently? What recovery time and data loss are acceptable? Which configuration/credentials are restored versus rotated?

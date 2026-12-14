# ADR-0001: Existing Flask, React, and SQLite architecture

Status: Observed baseline; historical rationale and long-term acceptance are unconfirmed.
Date: December 8, 2026.

## Context

The checkout contains a v2 lab application and older Google-backed code. We need an accurate map before making changes. The original author’s decision process is not available.

## Observed choice

A React/TypeScript browser client communicates with one Flask application. Python modules share SQLite and local files. Production static files are served by Flask. Google identity, Calendly, and SMTP remain external integrations.

## Alternatives considered

No historical alternatives are documented. Separate services, a hosted database, or retaining Google Sheets would be possible future options, not choices evaluated or rejected in this session.

## Consequences

The deployment has relatively few moving parts, direct SQL is inspectable, and local operations are straightforward. Shared tables and broad snapshot assembly couple modules. SQLite serializes writes, and the host’s filesystem/secrets are part of recovery.

## Reconsideration criteria

Measured concurrency problems, hosting requirements, operational burden, or confirmed product requirements may justify reconsideration. Do not replace the architecture speculatively.

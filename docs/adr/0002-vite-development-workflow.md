# ADR-0002: Vite for local React development

Status: Accepted for the first development-workflow slice; end-to-end refresh verification remains open.
Date: December 8, 2026.

## Context

The referenced esbuild wrapper was absent. Chris explicitly prioritized automatic browser updates and approved Vite and its React integration.

## Alternatives considered

1. Reconstruct esbuild watch and manually refresh: fewer development-server concepts, but does not meet the stated refresh preference.
2. Use Vite with a separate Flask process: automatic updates and an established React integration, with another server and proxy configuration to maintain.

## Decision

Use Vite at 127.0.0.1:5173 and Flask at 127.0.0.1:8000. Proxy /api, /photos, and /msds without rewriting their paths. Keep production serving through Flask using web_v2/dist. Use the standard index.html entry and a frontend lockfile.

## Implementation details and consequences

The development HTML transform allows the inline refresh preamble and local WebSocket; the production policy retains its existing restrictions. Port 5173 is fixed to match that configuration. Polling at 300 ms is configured because native file watching failed in the agent environment; polling adds CPU work. That detail may be revisited after ordinary editor-based testing.

Graphics are deferred. The explicit empty alias map uses supplied keys directly. The tracked reporting CSS was recovered; missing base styles were newly authored with user approval. They do not establish visual parity with the original kit.

## Validation

Typecheck/build and limited API proxy/authentication checks passed. A polling server check detected source changes. A stable browser edit-to-refresh/state-preservation test remains outstanding.

## Reconsideration criteria

Revisit polling if native watching works in the normal environment. Revisit the proxy/CSP configuration if ports or remote development requirements change. Do not introduce a second production application server merely because Vite is used for development.

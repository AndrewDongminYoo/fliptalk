# Performance Strategy

## Hot paths

- Translation/check and message save; conversation history list, search, detail, and history statistics; account-session resolution shared by authenticated requests.
- Express API is shared by web and mobile clients; PostgreSQL access uses Drizzle.

## Large / growing tables

- Messages, conversations, and auth_sessions grow with usage. Actual row counts and query plans are unavailable; do not assume production sizes.
- Conversations cap messages at 500; history uses cursor pagination. The history statistics endpoint calculates exact aggregates over all owned conversations/messages.

## Dismissed categories

- (None recorded.)

## Scan context

- Task 103: no prior strategy, seeded performance issues, or last-scan commit was available. Reviewed current paths and recent mobile/shared-library changes as the baseline.
- Logs are available from deployment; workflows were not started. No recurring slow user-path handler timing was present in the captured logs. The sole 631 ms sample was a health-check request, with adjacent health checks at 40–42 ms; database execution and application changes are prohibited during scans.

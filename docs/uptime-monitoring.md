# Uptime monitoring

## Which endpoint to monitor

From the move to Fly.io and Neon (see `docs/plans/2026-12-08-azure-translator-and-fly-migration.md`), the external monitor and the Fly health check use the liveness endpoint:

`GET https://flip-talk.donminzzi.kr/api/livez`

- `200 {"status":"ok"}` while the process runs. It does not query the database.
- Neon Free suspends compute when idle and has a monthly compute allowance. A database probe every 180 seconds keeps the compute awake all month, so `/api/healthz` is no longer the monitored path.

The Better Stack monitor below was changed to this URL, with a longer check interval, on 2026-12-08. The settings table below still shows its 2026-12-05 values.

## Database readiness endpoint

`GET https://flip-talk.donminzzi.kr/api/healthz`

- `200 {"status":"ok"}` only after PostgreSQL answers `SELECT 1`.
- `503 {"status":"unavailable"}` on database failure or a three-second timeout
  (including waiting for a pooled connection).
- Responses use `Cache-Control: no-store` and never expose database errors.
- No account or guest cookie is needed or created. The general API request limit
  still applies.
- Concurrent probes share unfinished database work, including after a timeout,
  so repeated checks cannot fill the pool's waiting queue.
- This checks API/database readiness, not translation provider availability or Google sign-in.

Changes in a task branch do **not** update the published endpoint until the
changes reach the main app and its next release.

## External monitor setup

Better Stack monitor **5359456**, named **Flip Talk API and database**, is active
in the owner's connected account. Open the
[monitoring dashboard](https://uptime.betterstack.com/) to view it.

On 2026-12-05 the connected account's pricing API confirmed 10 included monitors;
there was one existing monitor before this one was created. No paid plan,
responder, or add-on was purchased. Do not enable paid features without the
owner's approval.

Saved settings:

| Setting                     | Value                                        |
| --------------------------- | -------------------------------------------- |
| URL                         | `https://flip-talk.donminzzi.kr/api/healthz` |
| Method                      | GET                                          |
| Healthy response            | Exactly HTTP 200                             |
| Check interval              | 180 seconds                                  |
| Request timeout             | 10 seconds                                   |
| Failure confirmation        | 60 seconds                                   |
| Recovery period             | 60 seconds                                   |
| Notifications               | Email to the owner; recovery notices enabled |
| SMS / phone / paid features | Disabled                                     |
| Redirects / cookies         | Disabled                                     |
| TLS certificate validation  | Enabled                                      |
| Check regions               | Europe, US, Asia, Australia                  |

Email notifications are enabled with immediate team notification (`team_wait=0`)
and no escalation policy override. The connected team had exactly one member,
the owner, when verified. Recheck routing if other members join.

Use the published custom domain, not a temporary workspace preview URL. The
deployment was confirmed public during setup, so external requests require no
access token. The monitor must run outside this app: an in-process timer cannot
report that its own server is down.

## Activation verification

- Better Stack reported the monitor **up** after its first external check at
  `2026-12-05T03:56:42Z`, with an effective check interval of 180 seconds.
- A clearly labeled manual test incident exercised the same email-only team
  routing. Better Stack's incident timeline recorded **Sent an email** to the
  owner. Inbox receipt was not independently verified.
- The test incident was resolved immediately afterward. The production server
  and database were not interrupted.
- The published endpoint still uses the previously released implementation
  until this branch's readiness change is included in a release. The external
  monitor is already checking the API; database-failure detection requires
  that release. No deployment was performed during setup.

After the readiness change is released, request the URL and confirm HTTP 200,
`Cache-Control: no-store`, and `{"status":"ok"}`. If notification routing changes,
repeat a labeled email-only test and resolve it; do not stop the production
server or database to test alerts.

The repository tests cover database success, failure, timeout, concurrent probe
coalescing, recovery, and invalid cookies. Run:

```sh
pnpm --filter @workspace/api-server test
```

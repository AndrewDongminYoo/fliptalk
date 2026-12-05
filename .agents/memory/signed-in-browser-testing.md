---
name: Signed-in browser testing without Google
description: How to get a signed-in browser session for UI tests when Google sign-in is not configured in dev.
---

Insert a throwaway user (use a distinct issuer such as `e2e-test`) plus auth_sessions rows whose token_hash is sha256(token) in base64url, then have the browser tester set `__Host-ft_auth=<token>; Secure; Path=/` via document.cookie on the https dev domain. The server accepts it like a real sign-in cookie. Delete the e2e users afterwards (sessions/conversations cascade).

**Why:** Google credentials are absent in dev, and the browser tester cannot reach a localhost fake OIDC provider, so the OAuth flow itself cannot be driven.

**How to apply:** Any browser check of signed-in UI (account page, account history). Seed a second session row for the same user to stand in for "another device" and check it with curl.

**Playwright in this repl:** Playwright's own browser download is absent; Node Playwright tests must point at the system Chromium.

**Run button gotcha:** registering the first validation check auto-created a `Project` run-button workflow that ran only the check; make sure `Project` starts the app workflows instead.

**Scroll-position tests:** Playwright's locator `.click()` can scroll the page before clicking, so the position the app saves differs from the one the test measured. Click by `boundingBox()` coordinates with `page.mouse.click` when the test asserts scroll restoration.

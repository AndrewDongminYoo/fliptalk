---
name: Conversation ownership pitfalls
description: Non-obvious rules for guest/account conversation ownership (the model itself is in replit.md)
---

- Issue the guest cookie ONLY when a conversation is created for a cookie-less visitor. The frontend fires several requests concurrently on first visit; setting it everywhere gives each a different id and orphans the new conversation.
- A bad/expired account cookie must 401 on owned-data routes, never fall back to guest; and on the client a failed session lookup must stay "unknown", never "guest" — the cookie may still be valid, so a guest-labelled screen would show/write account data.

**Why:** both were real bugs/review findings (orphaned conversations; account/guest confusion on shared devices).
**How to apply:** any new owned-data endpoint or client code that derives identity.

- The first session lookup carries the remembered conversation (resolved server-side under the same identity it reports). The client still discards it unless the identity stored in the browser matches the confirmed one — don't replace this with a separate parallel GET, which could resolve under a different cookie than the session answer.
- Any first-load shortcut that creates a conversation must run only on the conversation screen: the session lookup also runs on history/account, and creating there pollutes history, stats and the seeded history test totals. Never create on an expired account cookie.

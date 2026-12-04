---
name: Conversation ownership model
description: How conversation data is scoped per visitor without user accounts
---

Conversations belong to an anonymous device-session id carried in a signed HttpOnly cookie (signed with SESSION_SECRET). Every conversation query must filter by the owner; cross-owner access returns 404. Legacy rows with no owner are intentionally unreachable.
The cookie is issued ONLY when a conversation is created for a cookie-less visitor; other cookie-less requests get a throwaway id that owns nothing. Never set it from every endpoint: the frontend fires several requests concurrently on first visit, and each would set a different id, orphaning the new conversation.
**Why:** security fix for unauthenticated global read/write/delete; the app has no login flow and the fix was meant to avoid adding one.
**How to apply:** any new endpoint that creates owned data must persist the owner cookie; read/modify endpoints must scope by the request's owner id.

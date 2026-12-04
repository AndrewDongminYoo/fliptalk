---
name: Search indexing boundaries
description: Why public product documents and private interactive history have different indexing and verification requirements.
---

Keep the product explanation independent of device sessions and API initialization. Search visibility improvements must not require opening a conversation or exposing conversation content.

**Why:** The translator initializes an anonymous conversation before its interactive interface is ready. Crawlers may not execute JavaScript or reach the API; public copy must remain readable in those conditions.

**How to apply:** Verify crawler-visible content and HTTP status codes against the built production document server, not just Vite's development fallback. Keep history out of public sitemaps and return non-indexable documents for private history routes.

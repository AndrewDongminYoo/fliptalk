---
name: First-load latency budget
description: Why serial requests and uncompressed bytes dominate first-load time on the published site, and how to measure it.
---

Each request to the published site costs 0.25–1.4 s from the client (random spread, even for static API responses), while the server itself answers in milliseconds. The hosting proxy does not compress responses, so the document server must serve the build-time Brotli/gzip copies itself. Verified 2026-12-05 on the published site: the proxy passes the server's `content-encoding: br`/`gzip` through unchanged (main script 592 kB → 163 kB).

**Why:** A "several seconds" loading screen came from ~5 serial round trips plus an uncompressed ~590 kB script, not from slow server code. Locally the same flow is usable in under 0.5 s, so local runs hide the problem.

**How to apply:** Before adding a request that the first screen waits on, start it in parallel or seed the cache from a response already in hand. Keep the session lookup blocking (see conversation ownership). Measure with the first-load script in the face-translate scripts folder against the published URL, not just localhost. Autoscale goes idle after 15 min; the first request after idle pays the instance start.

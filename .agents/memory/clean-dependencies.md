---
name: Clean dependency verification
description: Why local builds alone cannot prove dependency completeness after a rebase.
---

Verify newly imported packages against the consuming workspace's manifest and lockfile after syncing with main.

**Why:** Dependency cleanup on main left old package links in local node_modules. Incremental builds passed despite a newly imported package being absent from the merged manifest.

**How to apply:** When dependency declarations change during a sync, validate an isolated workspace copy with a frozen-lockfile installation and build. Preserve the workspace directory structure so shared TypeScript configuration resolves.

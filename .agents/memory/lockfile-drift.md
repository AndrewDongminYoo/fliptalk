---
name: Lockfile drift from external commits
description: Recurring post-merge failure where pnpm-lock.yaml loses the mockup-sandbox zod catalog specifier.
---

Lockfile edits pushed from outside Replit (GitHub commits by the user) have twice left pnpm-lock.yaml recording mockup-sandbox `zod` as `^4.6.6` while its package.json says `catalog:`. The post-merge script's `pnpm install --frozen-lockfile` then fails.

**Why:** The external tooling regenerates the lockfile differently from the workspace's pnpm (10.26.x). This happened in December 2026, once after a GitHub commit that dropped ajv peer deps and once after a commit that added the trunk launcher.

**How to apply:** If post-merge fails with ERR_PNPM_OUTDATED_LOCKFILE, run `pnpm install --no-frozen-lockfile`, confirm `--frozen-lockfile` passes, then rerun post-merge setup. Keep the frozen flag in the script so real mismatches stay visible.

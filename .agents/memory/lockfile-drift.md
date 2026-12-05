---
name: Lockfile drift and pnpm versions
description: Why pnpm-lock.yaml kept flipping between pnpm 10 and 12, and how the workspace pnpm 12 is provided.
---

pnpm 10 (Nix default) and pnpm 12 (the user's local machine) wrote the `zod` `catalog:` specifier differently while a `"zod@^4"` override existed, so each side's lockfile broke the other's `--frozen-lockfile` install. The override was removed in December 2026; since then both versions produce an identical lockfile.

The workspace uses pnpm 12 via `npm i -g pnpm@<ver>` into `.config/npm/node_global`, which comes before Nix pnpm on PATH. That install is git-ignored, so task agents and deployment may still run pnpm 10.

**Why:** The pnpm 12 native binary (@pnpm/exe) cannot run on NixOS (ENOEXEC), so a `packageManager` field makes pnpm 10's auto-switch fail. The self-install also runs inside the workspace and rewrites pnpm-workspace.yaml: it once deleted the minimumReleaseAge security block.

**How to apply:**

- Never add `packageManager` to package.json.
- Do not re-add overrides for direct catalog deps.
- After any lockfile change, check that both `pnpm install --frozen-lockfile` and the Nix pnpm 10 `install --frozen-lockfile --lockfile-only` pass.

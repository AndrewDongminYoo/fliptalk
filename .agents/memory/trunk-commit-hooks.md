---
name: Trunk commit hooks in captured shells
description: Running the existing Git hooks without a controlling terminal.
---

Keep Trunk hooks enabled when committing from the captured shell. Redirect the
commit's stdin, stdout, and stderr to avoid a false terminal detection:
`git commit ... </dev/null >/tmp/commit.log 2>&1`. Read the log and preserve the
commit command's exit status.

**Why:** The shell tool can expose a terminal-like stderr without a usable
`/dev/tty`; Trunk's hook then fails before checking the staged changes.

**How to apply:** If an otherwise ordinary commit fails with `/dev/tty: No such
device or address`, use redirection rather than disabling or bypassing hooks.

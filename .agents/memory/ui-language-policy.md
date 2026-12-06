---
name: UI language coverage
description: Agreed support scope for selectable translation languages and unused catalogs.
---

Every selectable translation language must have its own complete half-panel UI labels; do not prioritize only the most-used languages. Chinese scripts need separate catalogs, and Arabic panels use RTL.

**Why:** The user chose full coverage of the selectable language list and removal of unused Vietnamese labels.

**How to apply:** When adding a selectable language or a label, include its full UI translation and direction handling. Do not retain catalogs for unavailable languages speculatively.

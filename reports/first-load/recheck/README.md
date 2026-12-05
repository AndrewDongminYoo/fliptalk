# Published first-load recheck

Target: <https://flip-talk.donminzzi.kr/>

## Result: passed

The published main bundle is now `assets/index-BweILkbp.js`, replacing
`assets/index-ClqZA7OL.js` from the earlier measurement.

- All five new-visitor waterfalls show a single `/api/auth/session` and no
  `/api/conversations` creation request before the screen appears.
- A supplemental browser request listener confirms the new-visitor method is
  **POST /api/auth/session**, with zero **POST /api/conversations**.
- All five returning-visitor waterfalls also show one session request and no
  conversation creation request. The method listener confirms that returning
  visitors use **GET /api/auth/session**, not POST, because they already have
  a conversation.
- The initial supplemental assertion incorrectly expected POST for returning
  visitors too. It was corrected to distinguish new and returning visits, and
  the method check passed for both. The five-run timing measurements were not
  rerun or selected based on their results.
- Some runs include a background **GET /api/conversations/:id** near or after
  rendering. This is not a conversation-creation request.
- No application code or deployment settings were changed.

## Measurements

Chromium, 402 × 874 viewport, no artificial network throttling. New visitors
use five fresh browser profiles. Returning visitors use five separate profiles,
each warmed by an initial visit before the measured navigation. These are not
controlled post-idle cold-start measurements.

| Metric (ms)                  | New visitor                  | Returning visitor            |
| ---------------------------- | ---------------------------- | ---------------------------- |
| Script-reported usable times | 3298, 4205, 3589, 3279, 2084 | 1182, 1553, 1198, 1571, 1589 |
| Median usable                | 3298                         | 1553                         |
| Mean usable                  | 3291                         | 1418.6                       |
| Page-clock screen appearance | 2817, 3827, 3385, 2790, 1679 | 969, 1202, 984, 1307, 1570   |
| Median screen appearance     | 2817                         | 1202                         |
| Mean screen appearance       | 2899.6                       | 1206.4                       |

The previous deployment's median screen appearance was 3358 ms for new visitors
and 1580 ms for returning visitors. These runs are subject to network variation,
so the timing difference is observational, not a controlled performance claim.
The removed serial conversation-creation request is directly confirmed.

The script's usable time includes browser automation polling overhead.
Page-clock screen appearance comes from its DOM observer and better isolates
when the input is mounted; it does not measure a subsequent paint.

Example new-visitor waterfall (run 1, page clock):

| Request                       | Start → end (ms) |
| ----------------------------- | ---------------- |
| Main JavaScript               | 458 → 2439       |
| Session bootstrap             | 2521 → 2800      |
| Screen appeared               | 2817             |
| Background conversation fetch | 2817 → 3065      |

The old serial sequence was script → session → conversation creation → screen.
The new sequence is script → session bootstrap → screen.

## Reproduce

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=$(command -v chromium) \
  node artifacts/face-translate/scripts/measure-first-load.mjs \
  https://flip-talk.donminzzi.kr/ --runs=5

PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=$(command -v chromium) \
  node artifacts/face-translate/scripts/measure-first-load.mjs \
  https://flip-talk.donminzzi.kr/ --runs=5 --returning
```

Raw outputs are retained alongside this report:

- `new-visitor.txt`
- `returning-visitor.txt`
- `request-method-check.txt`

This confirms the single-request bootstrap only. It does not resolve the broader
cold-start or always-on hosting questions in GitHub issue #3, which stays open.

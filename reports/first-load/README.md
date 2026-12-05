# Published first-load verification

Latest result: [the published recheck passed](recheck/README.md).
The measurements below describe the earlier deployment, before that publish.

Target: <https://flip-talk.donminzzi.kr/>

## Result: blocked pending a newer publish

The published site does **not** meet the acceptance criteria yet. It still
serves `assets/index-ClqZA7OL.js`, the same main bundle identified in the
previous published-site measurement on GitHub issue #3.

- New visitors: all five waterfalls contain `/api/auth/session` followed by
  `/api/conversations` before the conversation screen appears.
- A supplemental browser request listener confirms these are
  **GET /api/auth/session** and **POST /api/conversations**, respectively,
  rather than the required single **POST /api/auth/session**.
- Returning visitors: all five measured navigations contain one
  `/api/auth/session` and no `/api/conversations` creation request. The
  supplemental method check confirms that session lookup is still **GET**.
- No application changes or deployment were performed.

## Measurements

Chromium, 402 × 874 viewport, no artificial network throttling. Five fresh
profiles for new visitors; five separately warmed profiles for returning
visitors. These are not controlled post-idle cold-start measurements.

| Metric (ms)                  | New visitor                  | Returning visitor            |
| ---------------------------- | ---------------------------- | ---------------------------- |
| Script-reported usable times | 5277, 3273, 3577, 3667, 3767 | 1604, 2280, 1280, 2270, 1571 |
| Median usable                | 3667                         | 1604                         |
| Mean usable                  | 3912.2                       | 1801                         |
| Page-clock screen appearance | 5188, 2965, 3533, 3243, 3358 | 1580, 1911, 979, 1961, 1256  |
| Median screen appearance     | 3358                         | 1580                         |
| Mean screen appearance       | 3657.4                       | 1537.4                       |

The script's usable time includes browser automation polling overhead.
Page-clock screen appearance is recorded by its DOM observer. Do not interpret
the new-versus-returning difference as an optimization improvement: the two
modes have different browser caches and cookies.

Example new-visitor waterfall (run 1, page clock):

| Request               | Start → end (ms) |
| --------------------- | ---------------- |
| Main JavaScript       | 933 → 2411       |
| Session lookup        | 2489 → 3812      |
| Conversation creation | 3818 → 5169      |
| Screen appeared       | 5188             |

## Reproduce

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=$(command -v chromium) \
  node artifacts/face-translate/scripts/measure-first-load.mjs \
  https://flip-talk.donminzzi.kr/ --runs=5

PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=$(command -v chromium) \
  node artifacts/face-translate/scripts/measure-first-load.mjs \
  https://flip-talk.donminzzi.kr/ --runs=5 --returning
```

Raw output is retained alongside this report:

- `new-visitor.txt`
- `returning-visitor.txt`
- `request-method-check.txt`

Next step: after the updated session-bootstrap implementation is published,
repeat both five-run commands and verify the actual HTTP methods. Keep this
verification open until new visits show one POST session bootstrap and zero
POST conversation creations before the screen appears.

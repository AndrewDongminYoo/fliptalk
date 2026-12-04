# SEO Strategy

## In scope

- Public entry route `/` of 마주보기 번역 (face-to-face translator), including metadata, sharing, crawler-readable product explanation, and source-detectable WCAG 2.2 A/AA accessibility of the public translation interface.

## Out of scope

- Device-private conversation history (`/history`, `/history/:id`) as search landing pages; never expose conversation content to crawlers.
- API endpoints, shared unused component templates, and the internal Canvas/mockup sandbox (`/__mockup`).

## Target audience

- Primarily Korean-speaking users who want two people to communicate across languages using one shared device.

## Primary topics

- Face-to-face translation, split-screen translator, live DeepL translation, speech input.

## Rendering and crawler assumptions

- Vite/React client-rendered app with Wouter routes; no server-rendering or prerendering configured.
- The public entry page should be findable and shareable; Google may render JavaScript, while social/AI crawlers generally need initial HTML.
- No source evidence of an intent to block AI crawlers. A single public utility page does not require a content-site llms.txt or a multi-page content sitemap.

## Dismissed categories

- None.

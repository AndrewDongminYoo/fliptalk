# SEO Strategy

## In scope

- Public entry route `/` of 마주보기 번역 (face-to-face translator), including metadata, sharing, crawler-readable product explanation, and source-detectable WCAG 2.2 A/AA accessibility of the public translation interface.
- Public static legal documents `/privacy` and `/terms`, linked from the homepage. Only `/privacy` is in the sitemap and indexable.
- `/terms` is a draft that is not reviewed yet. It carries `noindex, follow` and stays out of the sitemap until the review is complete.

## Out of scope

- Device-private conversation history (`/history`, `/history/:id`) and account management (`/account`) as search landing pages; never expose conversation or account content to crawlers.
- API endpoints, native mobile app, shared unused component templates, and the internal Canvas/mockup sandbox (`/__mockup`).

## Target audience

- Primarily Korean-speaking users who want two people to communicate across languages using one shared device.

## Primary topics

- Face-to-face translation, split-screen translator, machine translation (Azure AI Translator) with back-translation review, speech input, speaker-approved messages.

## Rendering and crawler assumptions

- Vite/React client-rendered interactive app with Wouter routes. The initial HTML now includes a static Korean product guide and WebApplication JSON-LD outside the React root; no session-specific data belongs in that guide.
- Production uses the route-aware Node document server in `artifacts/face-translate/server.mjs`; legal pages are standalone static HTML. Private app routes receive noindex metadata and unmatched routes receive HTTP 404.
- Canonical origin is `https://flip-talk.donminzzi.kr`, per the owner's documented decision. Production redirects other known deployment domains when AUTH_PUBLIC_ORIGIN is configured.
- The public entry page should be findable and shareable; Google may render JavaScript, while social/AI crawlers generally need initial HTML.
- No source evidence of an intent to block AI crawlers. A public utility with ancillary legal documents does not require a content-site llms.txt.

## Dismissed categories

- None.

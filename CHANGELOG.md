# Changelog

All notable changes to HISTORYVERSE are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- `pnpm article:load <file> --media` records the Wikimedia Commons pictures an article names, with their licences, and attaches them to the draft. An editor still approves each one
- Three pictures in the Buganda draft: the engraving of Mwanga II, a 2019 photograph of Muwenda Mutebi II and the United Nations map of Uganda

### Changed

- Buganda article draft, after the owner's review: one 1900 agreement instead of two, a more precise land division, Ganda tradition's own account of Kimera, "royal fleet of canoes" instead of "outrigger canoes", and a more careful wording of the rivalry with Bunyoro. Added the Uganda Martyrs (1885–1887), the 1894 protectorate and Mwanga II's 1897 war and exile, with seven new sources. The land division now follows the text of the 1900 agreement itself. It was approved by the owner on 1 January 2027

### Removed

- The portraits of Muteesa I and Muteesa II from the Buganda draft: their origin and rights are not clear enough

## [0.15.0] - 2026-12-31: Milestone 15, Testing, Optimization, Launch

### Added

- Analytics (`/admin/analytics`): page views, referring sites, searches, searches without results, questions asked and server errors, as daily totals. No cookies, no visitor identifiers and no outside service. `ANALYTICS_PROVIDER=none` turns it off
- For search engines: sitemap, robots file, canonical addresses, structured data for articles and documentaries, and a share image. A site without https tells search engines not to index it
- Pages for monarchs, presidents, civilizations, events and stories, plus About and Privacy
- Readers can download everything stored about them and delete their account
- Content security policy and stricter response headers
- Error pages with an error number that matches the server's log
- `Dockerfile` and `docker-compose.production.yml`: the whole platform on one server with automatic https, background worker, scheduler and nightly backups
- `pnpm backup` and `pnpm restore`. Restoring refuses a database that is not empty and a copy whose checksum is wrong
- Accessibility tests of every public page, light and dark, and every Studio page

### Changed

- Homepage topic cards link to their article once it is published
- "Popular searches" are ranked by real searches; until there are enough, they are labelled as suggestions
- The audit log no longer stores email addresses, network addresses or browser names for sign-ups and sign-ins
- `/api/health` also reports the job queue
- Better Auth 1.7.32 and React 19.3.1, with security updates for indirect dependencies

### Fixed

- Rate limits could be avoided by sending a made-up `X-Forwarded-For` header. Set `TRUSTED_PROXIES` when several proxies are used
- Skipped heading levels and buttons whose accessible name differed from their visible text

## [0.14.0] - 2026-12-31: Milestone 14, AI Assistant and Global Features

### Added

- Ask History (`/ask-history`): answers only from published articles and verified facts. Without a language model it quotes the matching passages word for word, with their sources. With one, it writes a short answer in which every sentence names its passages; sentences with a number or name the passages do not contain are removed. If nothing covers the question, it says so
- Today in History (`/today-in-history` and the homepage): verified events whose exact day is known, for today or any day
- Your library (`/bookmarks`): saved articles, private collections, followed topics, and a reading history that is off until the reader turns it on
- Collections (`/collections`): an editor can make their own collections public
- Notifications (`/notifications`): a new article in a followed topic, and the outcome of an error report. In the app only; no email
- Quiz (`/quiz`): questions built from verified dates, with the source shown after each answer
- Listen: articles read aloud by the browser's own voice, with pause, stop and speed
- Menus and buttons in French, Spanish, Arabic, Portuguese, Swahili, German, Chinese and Hindi, translated by AI and marked as unchecked. Articles stay in English
- `ASSISTANT_DAILY_BUDGET_USD` (default 0): a paid model is never called for readers' questions without it
- Prices for Claude Opus 5.6 and Claude Sonnet 5.6

### Changed

- The full menu shows from 1280 px; narrower screens use the menu button, so that every language fits

### Fixed

- "Recently Published Stories" on the homepage lists published articles; it always said that nothing was published
- Links to a section of an article scroll to it when opened from another page
- "Not found" inside the public pages no longer shows the header and footer twice

## [0.13.0] - 2026-12-30: Milestone 13, Maps, Timelines and Family Trees

### Added

- Timeline (`/timeline`): events, reigns, states and lives on a zoomable drawing and in a list by century. Filter by era or kind; `?about=<slug>` shows one state's timeline
- Historical map (`/map`) with MapLibre: places, states and events, a year slider and era buttons, and licensed historical extents. Works without any map service, on bundled Natural Earth outlines (public domain); `MAP_STYLE_URL` can add a richer base map
- Rulers and family trees (`/family-trees`): the verified holders of each office and their families. People with no verified link stay in separate groups, tentative links are dashed, and every link is also written out in words with its source
- Timeline Manager (`/admin/timelines`): dates, reigns, family links, places and borders to check. Researchers add sourced facts; editors verify them, with a certainty
- Border files: GeoJSON areas with a named dataset, attribution, period and a licence that allows publication, approved by an editor before they are drawn
- Dates can be typed as the source gives them ("c. 1500", "18 October 1884", "14th century", "500 BCE"); anything unreadable is refused, never guessed
- Published articles link to their subject's timeline, map position and family tree

### Changed

- One rule for all three pages: a fact is public only when an editor has verified the claim that states it and the claim cites a source
- People who may be living are left out unless they hold a verified office assigned to a state; the tree says how many are not shown
- Imported reigns and family links now point to the claim that states them. Run the import again to link records imported earlier

## [0.12.0] - 2026-12-30: Milestone 12, YouTube Integration

### Added

- YouTube Studio (`/admin/youtube`): a Super Administrator connects the official channel through Google's consent screen. Tokens are encrypted at rest (AES-256-GCM, keys derived from `AUTH_SECRET`); disconnecting revokes them at Google
- Private uploads (`YOUTUBE_UPLOAD` job): resumable, read from storage in parts, continuing where YouTube says it stopped. Every upload is sent as private; if YouTube ever reports otherwise it is put back at once
- Metadata from the film itself: title, description (opening, article link, chapters, AI disclosure, narration note, image and music credits, sources), tags and chapters, within YouTube's documented limits
- YouTube's altered-content disclosure, always on when a film contains AI reconstructions
- Captions, the chosen thumbnail and an optional playlist are added after the upload; a failure of one is reported and never undoes the upload
- Approved release (`PUBLISH` job): an administrator confirms having watched the private video, then publishes now, unlisted, or at a set time that YouTube itself honours. Every check runs again when the job runs. "Make private again" takes a video down at once
- Released documentaries play on their article, on `/documentaries` and on the homepage. Nothing loads from YouTube until the reader presses play
- `POST /api/cron/publish` also reads back videos that are processing or scheduled; live YouTube test on the Integrations page
- Each render keeps its own manifest; `pnpm job:run <id>` runs one queued job without a worker
- `YOUTUBE_CATEGORY_ID`, `YOUTUBE_PLAYLIST_ID`

### Changed

- Only administrators start renders, as the role table always said (`documentary:render`); editors still review renders and make thumbnails
- Cancelling or retrying a job needs the same permission as starting it

### Fixed

- Signing in works in builds made without `AUTH_SECRET` (CI, container images). Before, such a build stored "signed out" in the profile and Studio pages, so nobody could open them. GitHub's CI had been failing on this since Milestone 3
- Rendered films use standard HD colour (BT.709, limited range, tagged) whatever the source pictures were, with FFmpeg 6 and 8 alike

## [0.11.0] - 2026-11-12: Milestone 11, Documentary Video Production

### Added

- Video rendering (pipeline step 8): a `RENDER` job turns an approved script into an MP4 with FFmpeg on the worker (free, local):
  - each picture fits whole over a blurred copy of itself (portraits and maps are never cropped), with a slow camera move, fades, on-screen text and its credit line;
  - AI reconstructions carry the label "AI-Generated Historical Reconstruction — Not an Authentic Photograph" burned into the picture;
  - narration scene by scene, an optional licensed music bed underneath, loudness normalised to −14 LUFS;
  - 16:9 1920×1080 and 9:16 1080×1920, H.264 + AAC, `+faststart`;
  - every picture is checked again when the render runs (approved, not deleted, publishable); a render whose script was replaced is refused.
- Captions from the narration actually spoken: SRT and WebVTT files with every render, at most two lines of 42 characters, timed across each scene's audio; burned into the picture for 9:16
- Source and licence manifest saved with each render: pictures (kind, source, licence, attribution, scenes), narration voices and their licences, music, the sources cited, whether it contains AI reconstructions or a synthetic voice
- Music library (`/admin/video-editor`): WAV/MP3 tracks under a licence that allows publication only, with attribution and duration
- Thumbnail generator: 1280×720 JPEG from an approved picture and a headline; thumbnails from AI reconstructions carry the reconstruction label; choose one per documentary (`/admin/thumbnails`)
- Video section on the documentary page: render form, render history with a player (captions track), MP4 and caption downloads, thumbnails, the manifest
- Staff-only `/video/[id]`, `/video-assets/[id]` and `/thumbnails/[id]`, streamed in byte ranges (large files are never loaded whole)
- Storage drivers read byte ranges (`size`, `getRange`) for local files and S3
- Project page steps 8–9; FFmpeg connection test on the Integrations page (filters and font)
- `FFPROBE_PATH`, `VIDEO_FONT_PATH`

### Changed

- `/audio/[id]` streams ranges from storage instead of loading the whole file
- Remotion stays a mandatory integration in the registry, not built: its licence needs a paid company licence for larger organisations, so it awaits the owner's decision (FFmpeg renders meanwhile)
- CI installs FFmpeg and the DejaVu fonts

## [0.10.0] - 2026-11-12: Milestone 10, Documentary Scripts and Narration

### Added

- Documentary Script Studio (`/admin/scripts`):
  - builds a script from an article's reviewed text in documentary order (hook, background, origins, key developments, important figures, turning points from cited key dates, consequences, significance, conclusion);
  - every scene keeps its paragraph's citations, and nothing is written by AI;
  - parts of the structure with no material are left out.
- Scene planner (`/admin/documentaries/[id]`): narration, visual description, on-screen text, duration, images (approved and publishable only) and citations (the article's own only); reorder, add and remove scenes
- Script review: submit, approve (editors; the article must be published, and every scene needs narration, a citation and an image), send back with a note, revise as a new version; superseded versions are kept
- Narration:
  - engines: eSpeak NG and Piper (free, local), OpenAI and ElevenLabs (paid, stock voices only, a price per million characters required);
  - a `NARRATION` job narrates approved scripts, scene by scene, with a pronunciation guide;
  - scene durations follow the audio, and costs are recorded as each scene is spoken.
- Recorded narration upload (WAV/MP3) with the speaker's consent to publication recorded on the take
- Every take records its voice licence; earlier takes are kept as history (one current take per scene, enforced by the database)
- Voiceover Studio (`/admin/voiceovers`), staff-only `/audio/[id]` with byte ranges, live speech-engine test on the Integrations page
- Project page steps 5–7; paid narration is approved there like images and drafts

### Changed

- Studio editing forms keep what was typed when an action fails (React 19 otherwise resets them)
- Jobs can belong to no project (free steps); paid steps still require a project budget
- CI installs eSpeak NG for the narration integration tests

## [0.9.0] - 2026-11-12: Milestone 9, Image and AI Reconstruction Studio

### Added

- Archival media discovery (pipeline step 3): a job searches Wikimedia Commons (and the Library of Congress when enabled) for the project's subject, recording each image with the licence and rights wording its archive states
- Selecting a discovered image requires confirming the licence on the source page. The image then enters the media library unclassified and pending, linked to the subject, with who checked the licence. Rejecting needs a reason
- AI Image Studio (`/admin/ai-images`):
  - each reconstruction prompt must link at least one source and say what it supports;
  - it must state what rests on evidence and what is interpretation;
  - a starting prompt is built from the subject, with placeholders that must be filled from the sources.
- Image generation (`IMAGE_GENERATION` job):
  - adapters for OpenAI, any OpenAI-compatible server, and Stability AI;
  - a per-image price (`IMAGE_USD_PER_IMAGE`) is required, and administrators approve spending within the budgets;
  - each image is stored as `AI_RECONSTRUCTION`, with variations recorded and the cost recorded.
- Upload an image made with another tool as a reconstruction (labelled identically; no generator or spending needed)
- Editor review of reconstructions: approval requires a description, and the alt text always starts with "AI reconstruction:"
- Approved reconstructions can be attached to articles; their label cannot be changed in the editor
- S3-compatible storage driver (`STORAGE_DRIVER=s3`) with signed URLs, tested against a local S3 server (s3rver)
- Media library shows who checked each licence; approving an upload records the editor's check
- `IMAGE_MODEL`, `IMAGE_USD_PER_IMAGE`; `IMAGE_PROVIDER=openai-compatible`

### Changed

- Publishing never approves an AI reconstruction in bulk: an unreviewed reconstruction stays hidden
- An image generator without a per-image price counts as not configured

## [0.8.0] - 2026-11-12: Milestone 8, AI Historical Research Engine

### Added

- Generate History Project (`/admin/projects/new`) and the research overview (`/admin/research`)
- Job system: Redis + BullMQ queue with the database row as the source of truth. It supports progress, cancellation, retries (transient errors only), recovery after restarts, and `pnpm worker`
- Research step from free sources:
  - finds the subject on Wikidata (with alternatives shown) and imports it;
  - reads Wikipedia by section and searches Open Library (and, optionally, the Library of Congress);
  - writes a report of dates and differing accounts.
- Source-set review: accept or reject each candidate (a reason is required to reject), then approve the set, which locks it
- Grounded AI article draft:
  - uses only accepted evidence;
  - every sentence must cite an existing excerpt, and unsupported sentences are removed and listed;
  - a key date is kept only if its year appears in the cited excerpt;
  - copied passages are flagged;
  - the result is saved as an unreviewed AI draft.
- Language-model adapters: Anthropic (official SDK), Ollama, OpenAI and any OpenAI-compatible server
- Cost controls:
  - estimates are made before any paid call;
  - an administrator approves each paid job within the project budget and `AI_MONTHLY_BUDGET_USD`;
  - actual spend is recorded even when a job fails.
- Live connection test for Redis; `pnpm project:create`; `QUEUE_PREFIX`, `AI_INPUT_USD_PER_MTOK`, `AI_OUTPUT_USD_PER_MTOK`
- Recorded API responses for research tests (`tests/fixtures/research`)

### Changed

- A paid language model with no known price counts as not configured, so spending can never be estimated as zero by accident
- CI runs a Redis service

## [0.7.0] - 2026-11-12: Milestone 7, Administrator CMS

### Added

- Editorial workflow: draft → research review → editorial approval → published, with submit, approve, request-changes and unpublish decisions, reviewer notes and an audit entry for each
- Studio article editor (`/admin/articles/new`, `/admin/articles/[id]/edit`): sources, citation insertion, sections, key dates, linked entities, images and categories. Drafts round-trip unchanged through the editable format
- Entity managers for countries, people, kingdoms, civilizations and events, with claim verification (verifying requires a cited source) and import by Wikidata id
- Media library: upload (type checked from file bytes, 10 MB cap, duplicate detection), classification, licence and alt text, editor approval, and download of imported Commons files
- References manager: correct a source once and every citation follows, including on published pages
- Editorial review queue and reader error reports ("Spotted an error? Report it" on published articles)
- Publishing calendar with scheduled publication: the editor's approval is given at scheduling; `POST /api/cron/publish` (needs `CRON_SECRET`) or "Publish due articles now" runs it
- Categories manager (nesting, loop prevention, stable addresses, delete only when unused)
- Users and roles page for Super Administrators
- Integrations page with live, free, read-only connection tests (PostgreSQL, auth, storage, Wikidata, Wikipedia, Wikimedia Commons)
- Settings and audit log page
- `CRON_SECRET` environment variable

### Changed

- Publishing now requires editorial approval and a citation in every factual section
- Creating an article in the Studio refuses an address that is already taken instead of overwriting that draft
- The access-denied page distinguishes "no Studio access" from "not this page"
- Server Actions accept bodies up to 11 MB, for image uploads

## [0.6.0] - 2026-11-11: Milestone 6, Historical Search Engine

### Added

- PostgreSQL search index of published articles (weighted full-text, unaccent, trigram), kept in sync with publishing
- `/search` with snippets, filters, facets, year questions, typo tolerance and related searches
- `/explore` browse page; homepage continent cards and popular searches now link to real pages
- `/api/search/suggest` autocomplete with rate limiting, and an accessible search combobox
- `pnpm search:reindex`

### Changed

- The homepage search box now runs real searches
- Search filter rows scroll sideways on phones; the browser's built-in clear button is hidden so it no longer overlaps the search button

## [0.5.0] - 2026-11-11: Milestone 5, Historical Article System

### Added

- Article data files with strict validation; `pnpm article:load`
- Editorial preview and publish/unpublish workflow in the Studio (`/admin/articles`)
- Public kingdom, country and people pages with citations, key dates, galleries, references and reader tools
- Proxy slug check that returns real HTTP 404s for unknown or unpublished articles
- Local media storage, `pnpm media:fetch`, and a permission-checked `/media/[id]` route
- The first article draft: _The Complete History of the Buganda Kingdom_
- Integration and end-to-end tests for loading, publishing, visibility and media licensing

### Changed

- Integration test files each start from an empty database
- `MediaFrame` labels modern photographs, diagrams and unclassified images correctly

## [0.4.0] - 2026-11-10: Milestone 4, Historical Data Integration

### Added

- Rate-limited, retrying HTTP client for knowledge sources
- Wikidata, Wikipedia and Wikimedia Commons adapters; Commons licence mapping
- Wikidata importer with provenance, idempotency and overwrite protection; `pnpm ingest:wikidata`
- Starter dataset (Uganda and the Buganda Kingdom), imported live
- `/admin/imports` Studio page
- `UNCLASSIFIED` media kind for imported images awaiting editorial classification

## [0.3.0] - 2026-11-10: Milestone 3, Database and Authentication

### Added

- PostgreSQL schema (Prisma 7, 60 models) with migrations, integrity constraints and triggers, and reference-data seed
- Better Auth authentication: sign-up, sign-in, sign-out, profile editing, password change, optional Google sign-in
- Role and permission system, server-side session data-access layer, `proxy.ts` route gate
- AI Studio shell and overview at `/admin`; account menu in the header
- Append-only audit log; `pnpm admin:create` and `pnpm user:role` operator scripts
- Database readiness in `/api/health`
- Integration test suite against real PostgreSQL; auth and access-control e2e tests
- `docker-compose.yml` (PostgreSQL with pgvector, Redis); CI database service

### Changed

- TypeScript target raised to ES2022
- Authentication library is Better Auth instead of Auth.js (recommended by the Auth.js project for new work)

### Fixed

- Emails with surrounding spaces or capitals were rejected by form validation

## [0.2.1] - 2026-11-10: Milestone 2 revision, "Neon bento" redesign

### Changed

- New Gen-Z visual identity (owner request): violet, lime, hot pink and cyan on near-black, rounded bento layouts, Bricolage Grotesque and JetBrains Mono, floating pill navigation, gradient topic plates, sticker status tags, a giant gradient footer wordmark
- The AI-reconstruction label colour is now amber, distinct from the brand violet
- On phones, the search button shows an arrow (its accessible name is still "search") so the placeholder has room

### Added

- `Marquee` topic ticker (decorative, static under reduced motion), `lime` button and badge variants, `text-gradient` and `bg-grid` utilities

## [0.2.0] - 2026-11-10: Milestone 2, Homepage and Design System

### Added

- Public layout (`src/app/(public)`): sticky header, primary navigation, mobile drawer with search, footer with editorial notice and build status
- Cinematic homepage with hero, search box and all 15 specified sections
- Navigation availability system: unimplemented routes render as labelled, unavailable items instead of dead links
- Homepage curation (`src/content/homepage.ts`) restricted to names and regions, enforced by tests
- Components: `Section`, `TopicRail`, `TopicPlate`, `StatusPill`, `EmptyState`, `FeaturedStories`, `TodayInHistory`, `ExploreWorld`, `EraTimeline`, `ContinentGrid`, `TechGrid`, `PopularSearches`, `Graticule`, `Wordmark`, `Sheet`, `MediaFrame`, Motion `Reveal` and `MotionProvider`
- World era definitions (`src/lib/history/eras.ts`)
- axe-core accessibility tests in both themes, plus keyboard, skip-link, 320 px overflow and mobile-menu e2e tests

### Changed

- Light theme `--gold`, `--bronze` and `--reconstruction` darkened for WCAG AA text contrast
- The milestone tracker moved from the homepage to the footer status line and `ROADMAP.md`

## [0.1.0] - 2026-11-10: Milestone 1, Project Foundation

### Added

- Next.js 16 application with TypeScript, Tailwind CSS 4 and shadcn/ui primitives (button, badge, card, input, separator)
- HISTORYVERSE design tokens (dark and light themes), Cormorant Garamond and Inter typography, theme toggle, skip link
- Foundation landing page with a milestone tracker, a custom 404 page and the `GET /api/health` probe
- Server environment validation (`src/server/env.ts`) with per-variable fault isolation
- Integration registry and status resolver (`src/server/integrations`)
- Provider contracts (`src/server/providers/contracts.ts`)
- Historical date engine (`src/lib/history/dates.ts`)
- Structured logger with secret redaction
- Baseline security headers
- Vitest unit and component tests, Playwright end-to-end tests, ESLint, Prettier, a GitHub Actions CI workflow
- Documentation set and `.env.example`

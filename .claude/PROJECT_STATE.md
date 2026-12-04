# Project State

_Maintained by the Team Lead. Updated after every milestone. Read this first in every new session._

## Active Goals
1. **Duolingo-style friends app (current).** Make Karteikasten feel like Duolingo for flashcard learners, with a private, Instagram-style friends layer. New users see nobody until they add each other as friends.
2. **JSM HQ workspace (parked).** Spec drafted, QA FAIL. Resume only if the owner asks.

## Task Board

### Done
- F1 Spec `.claude/specs/friends-duolingo-design.md` (3 QA rounds + final patch, 115 checklist items). Defaults for OQ1-OQ5 assumed (share cards self-score only, admin view unchanged, per-user Telegram reminder unchanged, study_clubs drop, legacy shadows restyle later).
- Phase 1 backend `backend/src/friends/` (28 endpoints, 9 tables, schema v24): QA PASS after one fix round (shadow-request oracle in `declined/allow` closed). 6 stale `server.test.ts` expectations (word count 859 -> 984) fixed.
- Phase 2 first build: friends UI (`/friends`, `/friends/add`, `/u/[username]`, `/invite`, `/me/settings`, proxy, headers, 135 UZ strings, QR encoder). Friends sits next to the old Class tab.

- Phase 2 fix round (a11y/spec MAJORs) done, committed 7560e7a.
- **Class-hide (privacy):** students/guests no longer see other users. `/api/class|cheers|study` 404 for non-admins, `cheers: []` kept in /api/state for old clients, Class tab/leaderboard/cheer UI removed, copy neutralised. Switch `STUDENT_CLASS_VISIBLE` (backend/src/common/student-class.guard.ts + src/lib/student-class.ts). QA: no leak; 1 MAJOR (old-client compat) fixed. Commit 54de5b3.
- **Deployed to production 2026-12-04:** main 56db25e (friends layer + class-hide), web+API READY on Vercel; guest smoke checks OK. Owner approved the merge.

### In Progress
- (none)

### In QA
- (none)

### Todo
- Signed-in smoke test on production (two accounts, >=24h old, verified email) + set INVITE_SECRET on german-api
- Phase 3: Learn path, XP, levels, hearts, streak rewards, XP/feed event producers, 4-tab nav (Learn/Practice/Friends/Me), /me profile, achievements, desktop rail, undo for decline/cancel
- Phase 4 (DESTRUCTIVE, needs owner OK + DB backup first): remove class/cheers/study code and tables, auto-join, Telegram link-ups; README rewrite
- Staging deploy and checks on Vercel/Supabase (needs `INVITE_SECRET`, `API_URL`, `APP_URL`, `CRON_SECRET`)

## Architecture & Design Decisions
- Frontend: Next.js 16.4.6 (cacheComponents) + React 19 (`src/`). API: NestJS 12 ESM (`backend/`), deployed on Vercel.
- UI specs live in `.claude/specs/`.
- **Owner decisions:** friends by unique `@username` search or a reusable personal invite link/QR, inviter accepts every request; class concept removed for students; XP + levels, learning path, friends-only weekly league (no tiers), streak + soft hearts that never block learning; guests keep progress in the browser and friends need an account; week/streak/hearts on Asia/Tashkent time.
- **Privacy:** nothing about any user is visible to a non-friend. The only discovery paths are exact-username search and the invite link. `/u/:username` is friends-only and returns an identical 404 for everyone else (checked by the Next proxy before streaming; Next 16.4.6 ignores a status on `rewrite()`, so the proxy returns a direct 404 Response).
- Accepted residual: someone who guesses an exact username can learn the account exists, even if set to "No one".
- Invite code = HMAC(INVITE_SECRET, userId:nonce); DB keeps only nonce + SHA-256. INVITE_SECRET is mandatory in production.
- Hidden ("shadow") requests carry a reason; `allow` only lifts decline-bar shadows.

## Latest QA Notes
- **Phase 2 QA: FAIL, 0 BLOCKER, 5 MAJOR.** Privacy all PASS under real HTTP (proxy 404 byte-identical, fail-closed, headers, invite cookie, shadow requests). MAJORs: focus ring invisible on mark-filled tab in dark; destructive button text 2.2:1 in dark; sheets don't return focus; `@username` clipped at 390px; OG tags on private pages. Fix round running.
- Phase 1 QA: PASS (after MAJOR fix). Open: schema v24 applied (covers earlier v23 draft); real Postgres lock concurrency unproven on pglite; verify on staging Supabase.
- Known unverified: Vercel header precedence on static pages, production Secure cookie, iOS Safari, 200/400% zoom.
- Pre-existing and out of scope: lint error `src/components/wf/Crossword.tsx:35`, warning `src/app/actions/auth.ts:46`; `src/app/apple-icon.png` deleted in the working tree (ask owner).

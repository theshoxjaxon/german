# Karteikasten: Path, XP and a private friends layer (UI/UX spec)

Severity words used below: BLOCKER / MAJOR / MINOR / NIT (qa-reviewer scale).
Extends `/Users/shohjahon/Documents/Projects/german/src/app/globals.css` (existing tokens `--bg --surface --line --ink --ink-inv --mark --flame --good --again --focus`; Literata for display, Atkinson Hyperlegible for UI). Existing classes `.btn .panel .chip .tab .icon-btn .vhead .page` are reused. No new font family.

Conventions: every on-screen string is referenced by a copy key in backticks and its exact EN/UZ text lives only in section 11. Every number, rule and limit is stated once, in the section named for it; other places point to it.

## 1. Intent and owner decisions

Make daily study feel like a game with friends: a path to follow, XP, hearts and a streak to feel progress, and a small private circle to share it with.

It is NOT: a social network (no public profiles, browse, follower counts, comments, photos, DMs); a punishing game (hearts never block anything); a class tool for students.

Owner decisions (final):

| Id | Decision | Where specified |
|---|---|---|
| A | One reusable personal invite link/QR per user; opening it never creates a friendship; the visitor taps Add friend, which creates a request the inviter must accept | 7.2, 7.5 |
| B | Class tab, class API, members[]/cheers[] payload, auto-join, old cheers, "Let's study together" groups and chat: removed for all students, server-side too | 2.3 |
| C | League = friends-only weekly XP ranking, no tiers, no promotion/demotion; fixed Asia/Tashkent week | 5.6, 6.4 |
| D | Guests study with progress in localStorage; friends/league/profile need an account; progress migrates at sign-up | 3 |
| E | Hearts stay soft: never block learning | 6.3 |

**P0 (privacy, stated once):** until two users are accepted friends, neither appears to the other in any list, feed, league, count, suggestion or "people also" surface, except received request rows (5.7). Discovery paths are exactly two: exact `@username` search and the personal invite link/QR. There is no third path (see the `/u/:username` rule in 5.8).

## 2. IA, routes and removals

### 2.1 Routes

| Name | Route | Notes |
|---|---|---|
| Learn | `/:course` (`/german`, `/english`) | existing course route; renders the path. Guests allowed |
| Lesson | `/:course/lesson/:lessonId` | full screen, no tab bar. Guests allowed |
| Complete | `/:course/lesson/:lessonId/done` | full screen |
| Practice | `/:course/practice` | existing review, Words, Tests, Grammar as segments. Guests allowed |
| Friends | `/friends` (Feed), `/friends/league`, `/friends/people` | account required |
| Add | `/friends/add` | account required |
| Friend profile | `/u/:username` | friends only, see 5.8 and 2.6 |
| Me | `/me`, `/me/settings` | account required |
| Invite entry | `/invite/:code` | Route Handler: sets cookie, answers 307 to `/invite` (2.6) |
| Invite landing | `/invite` | public, neutral, see 7.5 |
| Course link | `/c/:slug` | existing route (`src/app/c/[slug]/route.ts`) keeps working: enrols the user in the course as today (course enrolment is unchanged) and redirects 308 to `/:course` |
| Old study link | `/lets-study-together` | 301 to `/german` (a fixed target, because a 301 is cached and must not depend on the user); the `#study` fragment is dropped; the handler no longer calls the API |
| Share card | `/s/:id` | unchanged, see OQ1 |

Reconciliation with existing routes: `/learn` and `/app` redirect (308) to `/:course` of the user's last course (default `/german`). `/german` and `/english` stay public and indexable (existing SEO metadata and JSON-LD untouched); a logged-out visitor lands in guest mode on the path. Existing links to `/german` and `/english` keep working. `/classic`, `/account`, `/login`, `/signup`, `/admin/*` are unchanged. A course id may never equal any of: `friends, me, u, invite, learn, app, practice, s, c, classic, account, login, signup, admin, lets-study-together, confirm-email, forgot-password, reset-password, api`.

### 2.2 Navigation

Mobile (<720px): bottom tab bar, 4 tabs, replacing the current 5 (Study/Words/Tests/Class/Progress).

| Tab | Label key | Contains |
|---|---|---|
| 1 | `tab.learn` | path |
| 2 | `tab.practice` | review, Words, Tests, Grammar (segmented control) |
| 3 | `tab.friends` | feed, league, list. Badge = number of unresolved incoming real requests, shown as the number up to 99, then "99+"; accessible name `tab.friends.badge` carries the exact number; no badge at 0 |
| 4 | `tab.me` | profile, progress (old Progress tab content moves here), settings |

Tablet 720-1023px: same tabs, content column max 620px centred (existing `.page`). Desktop >=1024px: tab bar becomes a left rail 88px wide (icon + label); Friends gets two columns (feed 620px, league/requests 320px sticky, 32px gap). DOM tab order: Learn, Practice, Friends, Me. Lesson and Complete hide the tab bar; a Close button (X, 44px, `aria.close`) is their first focusable element. The active tab uses the pill in section 9.

### 2.3 Removal inventory (students; server-side and UI)

Every path below was checked to exist before this spec was written. After the removal each "delete" path must be gone and each "stays" path must still exist (checklist 49).

| Item | Where | Action |
|---|---|---|
| Class tab and screens | `src/components/ClassView.tsx`; every component reading `members`/`cheers`; `LOCKED.class` entry in `src/components/GuestViews.tsx` | delete; the guest gate (3) replaces the locked-class view |
| Class client state | `src/lib/client/store.ts` (`classData`, `classStatus`, the class loader, `cheers`, `classLesson`) | delete these fields and the loader |
| Class API | `backend/src/classroom/` (`class.controller.ts`, `classroom.module.ts`, `classroom.repository.ts`); entry in `backend/src/app.module.ts` | delete the module; routes return 404 |
| Class lesson in the state payload | `backend/src/state/state.controller.ts` (`classLesson`, `cheers`, lines ~46 and ~58); `ClassData`, `ClassMember`, `Cheer`, `CheerKind`, `CHEERS`, `isClassMember`, `Me.inClass` in `src/lib/types.ts` | remove the keys and types; the payload must contain no `members`, `cheers`, `classLesson` |
| Auto-join to class | `backend/src/auth/session.service.ts` (~line 106: `courses.joinCourse(...)` then `inClass: true`) | keep course enrolment (`joinCourse`); delete `inClass: true` and any class-listing side effect; sign-up creates no class state |
| `inClass` mapping | `backend/src/users/users.repository.ts` (`m.on_board` select and `inClass: r.on_board === true`, ~lines 27, 43) | delete |
| Old cheers | `backend/src/cheers/` (controller, module, repository); `CheerSheet` in `src/components/AccountSheets.tsx` and its use in `src/components/KarteikastenApp.tsx` (~line 302) | delete module and component; the old `cheers` table drops last (12.4) |
| "Let's study together" server | `backend/src/study/` (controller, module, service) | delete |
| "Let's study together" client | `src/components/study/StudyTogether.tsx`, `src/lib/client/study.ts`, `src/lib/study/types.ts`, `src/app/admin/study/page.tsx`, `src/components/admin/AdminStudy.tsx` | delete |
| Study cron | `backend/src/cron/cron.controller.ts`: delete ONLY the `study` handler (`GET /api/cron/study`) and the `StudyService` injection; `GET /api/cron/daily` (Telegram reminders), the `CRON_SECRET` check and `cron.module.ts` STAY. `backend/vercel.json` (not a root file): remove only the `/api/cron/study` entry; the daily entry stays | edit; `/api/cron/study` returns 404 |
| Short link | `src/app/lets-study-together/route.ts` | rewrite as the 301 in 2.1 |
| Admin: class and study | `backend/src/admin/admin.controller.ts` (`setClass`, the `study` route, `classroom.adminStats`, `classroom.analytics`); `src/components/admin/AdminDashboard.tsx` (`ClassLessonPanel`), `src/components/admin/AnalyticsView.tsx`, `src/lib/admin-types.ts` (`classLesson`), `src/lib/analytics.ts` | delete class-lesson, set-class, cheer and study parts. Whether the rest of the teacher dashboards survive is OQ2; if they do, `adminStats`/`analytics` queries move from `classroom.repository.ts` to `backend/src/admin/admin.service.ts` without `classLesson`, `inClass` or cheers |
| `Course.currentLesson` and class ordering | `src/lib/courses.ts` (`currentLesson`), `backend/src/courses/courses.repository.ts`, `src/lib/queue.ts` (`classLesson` input, `orderNewWords`), `src/components/StudyView.tsx` and `src/components/wf/Wordfield.tsx` (class chips, "Only {lesson}") | removed for students. What replaces it: new words come in deck order, carved into lessons per 5.1; no "class lesson" first. `currentLesson`/`class_lesson` is kept only for admin and only if OQ2 keeps admin tooling |
| Telegram channel | `backend/src/telegram/channel.service.ts` (reads `course.currentLesson`, ~line 99); `reminders.service.ts` (passes `classLesson`, ~line 162) | the ONLY change is removing the class-lesson dependency: the channel draws from all nouns of the course (existing no-repeat rule) and the reminder passes no `classLesson`. The channel already mentions no users, and the per-user reminder is unchanged (OQ3) |
| Metrica goals | `src/lib/client/metrica.ts` (`study_start`, `study_together_signup` and every class/cheer goal) | delete these goals; new friend surfaces are excluded per 2.5 |
| Uzbek strings | `src/lib/i18n-uz.ts` (class and cheer entries, e.g. "Cheer {name}", "Cheers from your classmates") | delete class strings. Decision: the new `cheer` keeps the existing `dalda` vocabulary (`cheer` = "Dalda berish", `cheered` = "Dalda berildi") so old and new Uzbek agree; native review still flagged in 11 |
| Tests and fixtures | `backend/src/testing/testkit.ts`, `backend/test/api.e2e.test.ts` (cron study asserts at ~lines 133-134 become a 404 assert), `backend/src/server.test.ts` (`inClass`, `classLesson`, study tables at ~lines 115, 384, 507, 533, 542, 548, 570, 595) | update |
| Database | no "classroom table" exists. Class membership is `course_members.on_board` (plus `role`), shared with course enrolment. `course_members` and its `role` column STAY; `on_board` is dropped or ignored; enrolment is unchanged. Also drop: `study_signups`, `study_runs`, `study_groups`, `study_members`, `study_messages`, `study_blocks`, `study_reports`, the old `cheers` table, the settings row `class_lesson`, `courses.current_lesson` (only if OQ2 does not keep admin). `study_clubs` and `study_club_rsvps` (teacher-planned speaking sessions): see OQ4 | one migration, bump schema version, order in 12.4 |
| Docs | `README.md` sections "Let's study together", "Daily quiz channel", "Roles and privacy", "What the admin numbers mean", "Architecture", "Analytics"; the intro bullet about study together; the `study_together_signup` row of the goals table (~line 252); the `APP_TIMEZONE` row (~line 310); the `CRON_SECRET` row (~line 311) and deploy text (~line 505), which now say CRON_SECRET protects `/api/cron/daily` only and STAYS; the API table row for `GET /api/cron/study` (~line 455) and any class/cheer/study rows next to it (~line 456); `backend/README.md` (~line 126 and the folder list at ~lines 13-14); `backend/.env.example` (~line 50 comment) | rewrite or delete; in the sections "Search engines (SEO)" and "Yandex Metrica" add the new exclusions from 2.5 |
| Share cards | `backend/src/shares`, `src/app/s/[id]/page.tsx` | unchanged pending OQ1 |

### 2.4 Notifications

v1 has NO push, Telegram or email notifications for requests, accepts or cheers. The only signal is the in-app Friends tab badge (incoming requests). Cheers create a feed entry, not a badge. Telegram and email never mention friends, requests or cheers.

### 2.5 Third-party leakage and caching (all friend surfaces)

How each rule is implemented in Next 16 is in 2.6.

| Rule | Applies to |
|---|---|
| Excluded from Yandex Metrica (no hits, no goals, no `document.referrer`/title sent; Webvisor stays off) | `/invite`, `/invite/*`, `/u/*`, `/friends/*`, `/me/*`, plus the existing exclusions (`/admin`, `/account`, password pages) |
| `robots.txt` Disallow and `X-Robots-Tag: noindex, nofollow` + `<meta name="robots">`; absent from sitemap | same list |
| `Referrer-Policy: no-referrer` (overrides the site-wide `strict-origin-when-cross-origin`) | same list |
| `Cache-Control: private, no-store` | same list and every friends/league/invite/search/availability API response |
| No Open Graph, Twitter or JSON-LD data | `/invite*`, `/u/*`, `/friends/*`, `/me/*` |

### 2.6 Next 16 implementation constraints (project uses `cacheComponents`)

Checked against `node_modules/next/dist/docs` (proxy.md, headers.md) and the current `next.config.ts` and `src/proxy.ts`.

1. API access. The browser reaches the API only through the same-origin rewrite in `next.config.ts` (`/api/:path*` to `${API_URL}/api/:path*`), so `kk_session` and `kk_invite` stay on the site domain and no CORS exists. Server code (proxy, Route Handlers, Server Actions) calls `API_URL` directly and forwards the visitor's `Cookie` header.
2. Real statuses. Anything that needs a status code before streaming (redirects, the 404) is decided in `src/proxy.ts` or a Route Handler, never with `redirect()` or `notFound()` from a page or layout, because those can run after headers are sent. Redirects use `NextResponse.redirect(url, status)` with an explicit status: 307 for state-dependent redirects (login, invite), 308 for permanent route moves (`/learn`, `/app`, `/c/:slug`), 301 only for `/lets-study-together`. A bare `NextResponse.redirect(url)` is not used.
3. `src/proxy.ts` today matches only `/admin/:path*` and `/account` and always appends `?next=<pathname>`. Change: the matcher also covers `/friends/:path*`, `/me/:path*` and `/u/:path*`. Without a `kk_session` cookie: for `/u/*` answer 307 to `/login` with no query string at all (the username never enters the URL, history or logs); for `/friends/*`, `/me/*`, `/admin/*` and `/account` keep `?next=<pathname>` (these paths carry no username). The proxy is only a fast first check; the API verifies every call.
4. `/u/:username` with a session cookie. The proxy decides before anything renders: it calls `GET /api/friends/me` and `GET /api/friends/people/:username` on `API_URL` with the cookie forwarded (2 s timeout). If the username equals the viewer's own, answer 307 to `/me` (assumes `GET /me` returns the viewer's own username; if it does not, that one read-only field is added there). A 200 from `people/:username` (an accepted friend) continues with `NextResponse.next()`. Every other outcome (404, 403 `username.gate`, any error or timeout) is `NextResponse.rewrite(new URL('/u/not-found', req.url), { status: 404 })`. `/u/not-found` is a fixed static page (`notfound.title`, `notfound.back`); it cannot clash with a username because usernames have no hyphen. The proxy waits so the total time is at least 300 ms (7.4). The wire status is a real 404, the body and headers are identical in every non-friend case, and no profile data is fetched for non-friends. If a rewrite status is not honoured by the installed Next version, the fallback is a direct `new NextResponse(<same fixed HTML>, { status: 404, headers })`.
5. `/invite/:code` is a Route Handler (`src/app/invite/[code]/route.ts`, GET) and nothing else. For any code, valid or not, it makes no API call and does the same work: it sets cookie `kk_invite` (value = the code cut to 64 characters, `httpOnly`, `secure`, `sameSite=lax`, `path=/`, `maxAge` 24 hours) and answers `NextResponse.redirect(new URL('/invite', req.url), 307)`. A bad code and a good code produce byte-identical responses, so the route is not an oracle. `/invite` is a request-time page (it reads `cookies()`; wrap it in Suspense) and renders the same neutral landing for a bad or good cookie. Validity is checked only by the API `POST /api/friends/invite/resolve`, called server-side (the cookie is httpOnly, so browser code cannot read it) by a Server Action when a logged-in visitor taps `invite.add`, at request time and never on page load. The Action deletes the cookie after the request is sent or after `invite.notNow`.
6. Headers. `next.config.ts` has one entry `source: "/:path*"` with `Referrer-Policy: strict-origin-when-cross-origin`. When two entries set the same key the LAST one wins (headers.md), so the friend entries are appended after it, in this order, one per source `/invite`, `/invite/:path*`, `/u/:path*`, `/friends/:path*`, `/me/:path*`: `Referrer-Policy: no-referrer`, `Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow`. The proxy's own redirect and 404 responses set the same three headers from one shared constant, so they do not depend on config headers. API responses set `Cache-Control: private, no-store` in the API and pass through the rewrite unchanged.
7. Robots. `src/app/robots.ts` lists Disallow for `/invite`, `/u/`, `/friends/`, `/me/`; the sitemap omits them; the layouts of those routes export `metadata.robots = { index: false, follow: false }` and no Open Graph, Twitter or JSON-LD.
8. Caching. Every route above reads cookies or the session, so it is request-time; reads sit under Suspense. No `use cache` anywhere on friend, invite or profile data.

## 3. Guests, accounts and migration

Guest = not logged in. Guests have the path, lessons, Practice, XP, hearts and streak, stored in `localStorage` on the device. Account-only routes are Friends, Add, Me and `/u/*`. For a guest, the Friends and Me tabs open in place one gate block (`guest.gate.title`, `guest.gate.body`, primary `guest.gate.create`, secondary `guest.gate.login`). A guest who opens `/u/*` directly is redirected (307, by the proxy, 2.6) to `/login` with no username and no `next` value in the target. After a guest's first lesson, Complete shows a row `guest.savePrompt` with a text button `guest.gate.create` and `prompt.notNow` (hidden 14 days after Not now).

Migration at sign-up (email or Google), new account:
1. The client sends the guest review log (card id, day, first grade) and completed lesson ids.
2. The server recomputes XP, streak days and path progress from that log with the rules in 6.1 and 6.4; client-sent XP totals are ignored. Hearts are not imported (start at 5).
3. The server accepts log entries only for days up to and including today (Tashkent) and no older than 14 days before today. Entries dated in the future or older than the 14-day lookback are dropped. Migrated XP per day is capped at 300 (6.1).
4. Local data is deleted only after the server confirms.

Guest signs in to an EXISTING account: server wins. The server state is never overwritten. Sheet `migrate.title` with `migrate.merge` (primary) and `migrate.skip`. Merge rule: XP = server XP + XP of guest review-day-card entries not already present (dedupe key: card id + Tashkent day, same date, lookback and cap rules as step 3); path = union of completed lessons; streak days = union; hearts = server value. Skip deletes the local guest data. Either choice ends with toast `migrate.done` or no toast.

Existing students (backfill, one-time, server-side). The old schema keeps only each card's last 30 answers (the JSON log in `cards.data`) plus per-day activity counts, so:
- XP = the sum over all retained answers by the first-grade-per-day rule (Good/Easy 10, Hard 5, Again 0, one grade per card per Tashkent day), plus, for every day that has an activity count but no retained answer, 5 XP per active card; each day capped at 300; no bonuses. Weekly XP for the current week uses the same sum. Long-time students may be undercounted; this is accepted.
- Streak: recomputed from days with at least one retained answer or a non-zero activity count.
- Path: a unit (Lektion or level) is "known" when at least 50% of its cards have been graded once. All lessons of known units are Done with 1 star and unlocked; the first lesson of the next unit is Current. Strict ordering applies only beyond that point.
- Username: one-time picker (7.1). It blocks nothing; it is required before using Friends. Google sign-up gets the same step.

## 4. Layout, spacing, type

Grid: mobile 4 columns, 16px margin, 12px gutter. Tablet 8 columns, 24px margin, 16px gutter. Desktop 12 columns, 32px margin, 24px gutter, content max 1040px (rail excluded).

Spacing tokens (px): `s1 4 / s2 8 / s3 12 / s4 16 / s5 24 / s6 32 / s7 48`. s2 inside chips and between icon and label; s3 between parts of a row; s4 panel padding and page margin; s5 between panels; s6 above page-title groups; s7 around empty-state blocks.

| Role | Font | Size/line | Weight |
|---|---|---|---|
| Page title | Literata | 30/33 | 700 |
| Section title | Literata | 20/26 | 700 |
| Big number | Literata, tabular-nums | 48/52 | 700 |
| Body | Atkinson | 16/24 | 400 |
| Label / button | Atkinson | 15/20 | 600 |
| Handle (`@name`) | Atkinson, tabular-nums | 14/20 | 600 |
| Caption, timestamps | Atkinson | 13/18 | 400, `--ink-3` |
| Eyebrow | Atkinson | 12/16, uppercase, 0.07em | 600 |

Minimum text size 12px (eyebrow only); other text at least 13px.

## 5. Screens

Primary rule: at most one filled primary button per view; zero is allowed. A "primary" is a button filled with `--ink` (label `--ink-inv`). Accept, Cheer in the feed, Copy link and every sheet-less row action are secondary (1px bordered, no fill).

### 5.1 Learn (path)

Top to bottom: sticky top bar (course chip left; right: streak, XP pill, hearts; each 44px hit area; XP pill per section 9) -> unit header panel (eyebrow = unit label from course data, title, `unit.words`) -> path -> next unit.

Carving rule (applies to Lektionen in German and levels in English alike; course data supplies the unit label, "Lektion 3" or "Level A1"): a unit's words in their existing deck order are split into lessons of 8 new words; if the last lesson would hold fewer than 4, it merges into the previous one (max 11). A unit with fewer than 4 words in total is one lesson of those words. A lesson session = its new words + up to `min(4, 12 - n)` due cards from completed lessons (oldest due first), so a session has at most 12 cards.

Relationship to SM-2: lesson cards are the normal SM-2 cards. Grading in a lesson schedules them exactly like Practice; there is no second schedule. Only the FIRST grade a card gets in a session is sent to SM-2. An Again card is re-queued once at the end of the session; its second answer is shown but is not sent to SM-2 and earns no XP.

Stars (per lesson, from the best completed attempt): share of cards whose first grade was Good or Easy; >=90% = 3, >=70% = 2, otherwise 1.

Due (Done node): the node shows `node.due` ({n} = number of that lesson's cards whose SM-2 due date is today or earlier, Tashkent day) under the stars. The marker is a neutral outlined clock icon in `--ink-2` plus the text; never red.

Node states (64px circle, 1px `--ink` border, 3-column zigzag offsets 0, +48, 0, -48px, 24px vertical gap, 2px dashed `--line-strong` connector hidden from AT):

| State | Visual | Text beneath |
|---|---|---|
| Locked | `--surface-2`, lock icon in `--ink-2`, `aria-disabled` | none |
| Current | `--mark` fill, 1px `--ink` border, lesson number in `--on-mark` | `node.start` chip |
| Done | `--good` 15% tint, check icon | `node.stars`; if due, `node.due` |

Behaviour: strict order for new users (finishing node N unlocks N+1; existing users per section 3). The one primary on Learn is `node.start` on the Current node (44px min, 56px at >=1024px). Tapping a Done node opens a sheet: `sheet.best`, primary `sheet.review` (only when due > 0) else `sheet.again`. Course switch is a sheet list `course.switch.title`; each course has its own path; XP total spans courses.

States: loading = unit header skeleton (2 bars) + 5 circle skeletons; empty = `path.empty` + secondary `btn.openPractice`; error = `path.error` in `--again` + `generic.retry`; offline = banner `offline` (cached path, answers queue). Skeletons do not shimmer under reduced motion. A dismissible row `username.row` (7.1) may sit above the unit header.

### 5.2 Lesson

Full screen. Header: Close, `SessionProgress`, hearts. Body: the existing flashcard and Again/Hard/Good/Easy grade grid, unchanged.
- `SessionProgress`: one segment per DISTINCT card in the session (new words plus due cards), 8px tall; unfilled segments use the track style in section 9; a segment fills (`--mark`, 1px `--ink` border) when its card gets its first grade. A re-queued Again card re-uses its own segment and does not add one. Text `session.progress` ("Card {n} of {N}") sits above the bar in `--ink`: N = distinct cards, n = distinct cards first-graded plus one (the card on screen), never above N.
- XP and hearts: per 6.1 and 6.3.
- Close opens ConfirmSheet: `lesson.leave.title`, `lesson.leave.body`, `lesson.keep` (primary), `lesson.leave` (secondary). Leaving loses nothing; graded cards keep their scheduling.
- States: loading = card skeleton; save failure = toast `lesson.saveError` (answer queued, card advances); no cards = the Current node on Learn is disabled with caption `lesson.noCards`, and a lesson with no cards cannot be opened by URL (redirect to Learn); offline banner `offline`.

### 5.3 Lesson complete

Full screen, left-aligned. Order: eyebrow `complete.eyebrow`; title = lesson name; stars row; three bordered rows (`complete.xp` with the big-number style and a 4px `--mark` underline + 1px `--ink` border, `complete.accuracy`, `complete.time`); reward lines (only those earned: `reward.lesson`, `reward.perfect`, `reward.streak` when today's streak hits a milestone from 6.4, `reward.unit`); `xp.capped` when the daily cap was hit; streak row (`streak.day` if this lesson made today's first graded card, else `streak.safe`); `level.up` row only on level-up; friends row; first-time prompt.
- Friends row: `friends.today` shown only when count >= 1. Count rule in 12.3. Names are never listed.
- First-time prompt (account, 0 friends): `prompt.addFriend` with text buttons `zero.primary` and `prompt.notNow` (hidden 14 days after Not now).
- Primary: `complete.continue` (returns to Learn with the next node focused). No share button.
- Celebration (flat shapes only, see 5.11).

### 5.4 Practice

Existing review, Words, Tests and Grammar as a 4-segment control (`seg.review`, `seg.words`, `seg.tests`, `seg.grammar`, role `tablist`). No redesign beyond tokens; XP and hearts per section 6. Practice is where hearts refill (6.3).

### 5.5 Friends home

Account required; username required (7.1; without one the whole tab shows `username.gate` with a primary button labelled `username.title`).

Zero block (used by every 0-friends variant below): one left-aligned block, no segments, no hero card:
eyebrow `zero.eyebrow`; title `zero.title` (Literata 24); body `zero.body`; primary `zero.primary` (to Add); secondary `zero.secondary`; panel `zero.how` with rows `zero.how1`..`zero.how3`; own mini-card (name, avatar, `@username`, streak) titled `zero.yourCard` with caption `zero.private`. This is the only zero-friend empty block; there is no separate league empty state.

0 friends, three variants (the tab badge per 2.2 applies in all of them):
- 0 friends, no requests: the zero block as written, `zero.primary` is the one filled primary.
- 0 friends WITH incoming requests (n > 0): above the zero block a Received group, heading `requests.received`, then up to 5 `RequestRow`s (display name, avatar, `@username`, caption `request.viaSearch` or `request.viaLink`) each with secondary-outlined `request.accept`, text `request.decline` and overflow `aria.more` with `menu.block`, exactly as in 5.7. If more than 5 are waiting, a bordered row `requests.banner` below the 5th opens `/friends/add#requests`. While any incoming request is waiting, `zero.primary` is demoted to a secondary (1px bordered, no fill), so the view has no filled primary; Accept is the action to take. Once the last request is resolved, `zero.primary` returns to filled. After Accept the person becomes a friend and the view switches to the >= 1 friend layout with toast `friend.now`. States: loading 3 row skeletons above the zero block; error `requests.error` + `generic.retry` in place of the group (the zero block still renders); at the incoming cap `requests.full` above the group; at 100 friends cannot occur here.
- 0 friends with only SENT requests (no incoming): the zero block with `zero.primary` filled, and below the `zero.how` panel a Sent group, heading `requests.sent`, with `RequestRow`s (name and avatar only, no `@username`, text `request.cancel`). Sent rows never raise the badge.
- Direct navigation to `/friends/league` or `/friends/people` with 0 friends renders the same variant as `/friends` (the URL is kept, no redirect): the same zero block, no segments, no empty league and no empty list.

With >= 1 friend: segments (role `tablist`) `seg.feed` | `seg.league` | `seg.people`; header right: Add icon button (44px, `aria.add`) to `/friends/add`. A bordered row `requests.banner` (when n > 0 unresolved incoming real requests; count only, no names) opens `/friends/add#requests`. When the incoming cap (6.5) is reached the Requests group on Add shows `requests.full`.

Feed:
- Item: avatar 40, line 1 event text, line 2 caption timestamp, right: secondary `cheer` button (44px). Event types: `feed.lesson`, `feed.lessons` (collapsed: max 1 item per friend per type per day), `feed.streak` (milestones 7, 30, 100 only; the 3-day milestone is a Complete banner for the user alone, 6.4), `feed.level`, plus received `feed.cheered` / `feed.cheeredN` (collapsed to one entry per day).
- Cheer: one cheer per friend per day; a fixed kudos, no text. Button becomes `cheered` (`aria-pressed=true`, `--mark` fill + 1px `--ink` border, label `--on-mark`). Tapping `cheered` removes the cheer until the next 00:00 Asia/Tashkent (toast `cheer.removed`); removal frees the daily quota and deletes the received-cheer entry, so remove-and-repeat never creates extra feed entries. Undo per 8.2. Limit in 6.5, copy `cheer.limit`.
- Order newest first; cursor pagination, 20 per page, `feed.loadMore` button (no infinite scroll). Only events created after the friendship start are shown; events older than 30 days are dropped (12.2).
- States: loading = 4 row skeletons; empty = `feed.empty`; error = `feed.error` + `generic.retry`.

People: list of friends (`FriendRow`), each a link to the profile showing display name and `@username`, overflow (`aria.more`) Mute. Empty cannot occur (0 friends uses the block above). Loading 5 skeletons; error `people.error` + retry.

### 5.6 League

Friends-only weekly XP ranking. No tiers, no promotion, no demotion.
- Week: Monday 00:00:00 to Sunday 23:59:59 Asia/Tashkent (`APP_TIMEZONE`) for everyone; the same zone defines streak days and the hearts reset (6.3, 6.4). Users abroad follow Tashkent; accepted.
- Participants: me + accepted friends with Show me in weekly league ON (default on). If I turn it off I still see friends' league but am not listed to them (my row stays visible to me, caption `league.hiddenSelf`).
- Order: weekly XP descending. Ties share a rank (1, 1, 3); within a tie sort by display name A-Z, then user id. At 0 XP everyone ties and the rank column shows "-".
- List: rank (tabular-nums, 24px column), avatar 40, name, weekly XP right-aligned. My row has a 2px `--ink` left border and the text `league.you`. Show the top 30; my row is always shown (pinned below the 30 with its true rank).
- Header: `league.ends` (time left in the compact form "2d 4h", or "5h 10m" under 24 hours, computed server-side) and exactly one winner line, chosen in this order: (1) top weekly XP > 0: `league.leading`; (2) else `league.none`. There is no "last week" line in v1 (it would need stored weekly winners).
- 1 friend: two rows, normal. All friends hidden: only my row and `league.alone`. Caption `league.note` under the header.
- Loading: 5 skeleton rows. Error: `league.error` + `generic.retry`.

### 5.7 Add friends

One scrolling page: Search, Invite, Requests (`id="requests"`). Primary on this page: the Search button only.
1. Search: label `search.label`, prefix "@", placeholder `search.placeholder`, autocapitalize off, 16px text, 44px high, `--control-border`. Submit via Enter or `search.btn`. Exact match only (case-insensitive). Result row: avatar + name + `request.add` and nothing else. Results by relation: none -> `request.add`; pending-out -> `request.requested` (disabled) + `request.cancel`; pending-in -> `request.accept`; friend -> text `people.label`, no button; self -> `search.self`; cancelled by me within the last 24 hours -> `request.add` disabled with caption `request.waitCancel`.
   - Identical `search.none`: no match, a user set to "No one", unknown, reserved, and a person I blocked (I know I blocked them; no one else sees this).
   - A person who blocked me, or a removed friend, appears as a normal result. In the blocker case the request is stored only as a shadow (7.2); the blocked person sees `request.requested` like any pending request. Why: it keeps Block and Remove indistinguishable in search, so block gives no extra signal.
   - Invalid: inline `username.invalid` (after blur, `role=alert`). Limited: `search.limit`, button disabled. Account not eligible (6.5): `search.locked`.
2. Invite: read-only field `invite.link.label` with the single reusable link `karteikasten.app/invite/<code>`; `invite.copy` (secondary), `invite.share` (native share where available), `invite.showQr` (sheet with 240px QR, black on a white tile with 16px quiet zone, link text caption, same in dark theme). Overflow (`aria.more`) `invite.reset` opens ConfirmSheet `invite.reset.title` / `invite.reset.body` (destructive; the old link dies, a new one is created). Caption `invite.privacy`. Copy success toast `invite.copied`.
3. Requests: groups `requests.received` and `requests.sent`. `RequestRow`: avatar, display name, caption `request.viaSearch` or `request.viaLink`.
   - Received row also shows `@username` (so two people called "Ali" can be told apart) and has: secondary `request.accept`, text `request.decline`, overflow (`aria.more`) with `menu.block` (pending -> blocked; opens the block ConfirmSheet of F6). Trade-off stated: the sender chose to send the request, so showing the receiver their `@username` is the sender's own disclosure.
   - Sent row: name and avatar only (no `@username`); text `request.cancel`.
   - Empty group: `request.none`. At the incoming cap: `requests.full` above the received group. Loading skeleton rows; error `requests.error` + `generic.retry`. When Accept fails because the receiver has 100 friends: `friends.full`, Accept disabled.

### 5.8 Profiles

Friend profile `/u/:username` (viewer is an accepted friend): avatar 72, display name (Literata 24), `@handle`, `profile.since`; stat row (`stat.level`, `stat.xp`, `stat.streak`, `stat.weekly`) limited by the table in 7.3; achievements (read-only); the one primary `cheer` (one per friend per day); overflow (44px, `aria.more`): `menu.mute`/`menu.unmute`, `menu.remove`, `menu.block`. No request row can appear on a friend profile, so Cheer is always the sole primary.

`/u/:username` rule: for anyone who is NOT an accepted friend of the viewer (non-friend, pending either way, blocked either way, removed, unknown, deleted, a former username, unverifiable) the route returns the SAME not-found screen: a real HTTP 404 decided before streaming (2.6 item 4), identical body (`notfound.title`, `notfound.back`), identical headers, response time held per 7.4. Guests are redirected per section 3. The viewer's own username answers 307 to `/me`. A pending person is visible only inside their request row on Add (5.7).

My profile (`/me`): header (name, avatar, `@username`, level, total XP, weekly XP, streak), `XpBar`, streak calendar (last 5 weeks; one dot per day; the whole calendar has the text alternative `me.calendar.alt`, each dot `me.calendar.on` or `me.calendar.off`), achievements grid (heading `me.achievements`), section heading `me.progress` for the moved Progress content, link `settings.title`. Edit (`me.edit`): display name (`me.name`), avatar colour (`me.avatar`, `--av-0..7`, initial on flat colour, white text), username (`username.label`, 7.1) with `generic.save`. States: loading skeleton; error `profile.error` + retry.

Achievements (locked = requirement shown as text in `--ink-2` on `--surface-2`, no opacity): `ach.lesson`, `ach.streak3`, `ach.streak7`, `ach.streak30`, `ach.level5`, `ach.level10`, `ach.unit1`, `ach.friend1`, `ach.cards100`.

### 5.9 Settings (`/me/settings`)

Headings `settings.title`, then `settings.privacy`. Rows are 44px, labels from keys; one source of truth for effects is table 7.3.

| Setting | Options | Default |
|---|---|---|
| `set.find` | `set.find.all` / `set.find.none`; hint `set.find.hint.all` or `set.find.hint.none` | Everyone |
| `set.hide` (hint `set.hide.hint`) | on/off | off |
| `set.league` (hint `set.league.hint`) | on/off | on |
| `set.muted` | list with `unmute`; mute hides that friend's feed events from my feed only; they are not told | empty (`list.empty`) |
| `set.blocked` | list with `unblock`; unblocking restores nothing | empty (`list.empty`) |
| `set.declined` (hint `set.declined.hint`) | list of people I declined whose re-request bar is still active, each with name, `@username` and `declined.allow`; Allow clears the bar (7.2) | empty (`list.empty`) |

### 5.10 Hearts display

Top bar icon + number, `aria.hearts`. Rules in 6.3. At 0 hearts the top bar caption is `hearts.zero`.

### 5.11 Celebration (flat, restrained)

| Moment | Shape and motion (max 400ms, transform/opacity only) |
|---|---|
| Lesson complete | 3 flat star glyphs (1px `--ink` outline; earned = `--mark` fill) appear one after another, 80ms stagger, scale .9 to 1 |
| Level up | 48px square tile, `--mark` fill + 1px `--ink` border, shows the level number in `--on-mark`, rises 8px with fade; the `XpBar` fill grows to full once |
| Streak | flame icon scales 1 to 1.15 to 1 once while the day number counts up |

No confetti, emoji, sound or looping animation. Under `prefers-reduced-motion: reduce` every item appears in its final state immediately; the text rows carry the same information.

### 5.12 Voice guide

1. Short and warm: every UI sentence is 15 words or fewer in both languages.
2. Praise effort, not perfection ("Nice work", never "Perfect" unless it was).
3. Never shame: a broken streak says `streak.new`, not "you lost".
4. Always name the next step on empty and error screens.
5. Plain words; at most one exclamation mark per screen; no emoji.

## 6. Game rules

### 6.1 XP

XP is earned only from the FIRST grade a card gets per Tashkent day. Re-queued answers, replays of the same card the same day, and Practice repeats of a card already graded today earn 0.

| Source | XP |
|---|---|
| Good or Easy (first grade of the card today) | 10 |
| Hard | 5 |
| Again | 0 |
| Lesson complete (first completion of that lesson each day) | +10 |
| Perfect lesson (same day rule; every card's first grade is Good or Easy, no Again, no Hard) | +5 |
| Streak, level-up, unit-complete rewards | 0 (banner/achievement only) |

Replaying a Done node and Practice use the same card rule, so farming a finished lesson pays nothing after the first grade of each card that day. Daily cap: 300 XP per Tashkent day across all sources; beyond it XP earned is 0 and the Complete screen shows `xp.capped`. The cap never affects streak, hearts or learning. XP is never removed. Hearts count has no effect on XP.

### 6.2 Levels

XP needed to go from level N to N+1 is 100 x N. Cumulative XP to reach level L is 50 x L x (L - 1). Total XP spans courses. The curve is not raised: level 10 (4,500 XP) is reachable in about 15 days at the 300 XP cap, which is accepted; levels continue past 10 by the same formula.

| Level | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Cumulative XP | 0 | 100 | 300 | 600 | 1000 | 1500 | 2100 | 2800 | 3600 | 4500 |

`XpBar` text uses `xp.bar` (e.g. at 420 total XP: "120 of 300 XP to level 4").

### 6.3 Hearts

5 hearts. A card whose FIRST grade in the session is Again costs 1 heart (Hard does not; re-queued answers do not). Hearts at 0 never block, hide or disable any card, lesson, review or XP; only the caption `hearts.zero` appears. Refill: +1 heart per 5 cards first-graded Good or Easy in Practice (max 5); all hearts reset to 5 at 00:00 Asia/Tashkent. No purchases, timers or "out of hearts" modal. Guests: stored in `localStorage` with the same rules.

### 6.4 Streak

A Tashkent calendar day counts when at least one card received a first grade (any grade) that day, in a lesson or Practice. A missed day resets the streak to 0 (displayed as 0 from the first missed day; message `streak.new`). No streak freeze in v1. Milestones: 3, 7, 30 and 100 days show the banner `reward.streak` on Complete; of these only 7, 30 and 100 create a feed event for friends.

### 6.5 Limits and caps

| Limit | Value | Over-limit behaviour |
|---|---|---|
| Friends | 100 | `friends.full`; Accept disabled; Add not offered |
| Pending incoming (real requests) | 200; the oldest expire at 30 days | beyond 200, new requests are stored as shadow requests (7.2); the receiver sees `requests.full` |
| Pending outgoing | 20 (declined-but-unexpired count) | `request.pendingLimit` |
| New requests per day | 20 | `request.limit` |
| Re-requests to the same person | 3 per 30 days | silent shadow request |
| After I Cancel a request | 24 hours before asking the same person again | Add disabled with caption `request.waitCancel` |
| After a decline (per ordered pair, lifetime count) | 1st decline: 30 days; 2nd: 180 days; 3rd and later: permanent | silent shadow request; lifted by the receiver (Settings `declined.allow`) or by the receiver sending a request first |
| Requests through one invite link | 10 per hour and 30 per day, counting every Add attempt | beyond it the visitor sees the normal sent state and nothing reaches the inviter (shadow) |
| Cheers per day | 20 current cheers | `cheer.limit` |
| Search per account | 30/hour | `search.limit` |
| Search per IP | 100/hour free; from the 101st to 300/hour an invisible proof-of-work challenge is solved by the client, no prompt (fall back to a CAPTCHA if it fails); beyond 300/hour | `search.limit` for that IP only |
| Search per network (ASN) | counted only to raise the proof-of-work difficulty; never blocks anyone. There is no global cap, because a global cap would let one attacker lock everyone out | none |
| Username availability checks (sign-up picker and first-username) | per account 10/hour, per IP 20/hour (challenge from the 11th), per device cookie 10/hour | `search.limit` |
| Username availability checks (any later change) | same eligibility and limits as search | `username.locked` / `search.limit` |
| Search and availability eligibility | email verified (Google counts) AND account older than 24h | `search.locked` (search) / `username.locked` (username change) |
| Sending a request through an invite link (invite Add) | email verified AND account older than 24h | `request.verify` (unverified) / `invite.wait` (under 24h) |
| Sending a request through search | the search eligibility row above (search itself is the gate) | `search.locked` |
| Display name changes | 3/day | `generic.error` |

## 7. Privacy, requests and flows

### 7.1 Usernames and display names

- Username: ASCII letters, digits, underscore; 3-20 chars; must start with a letter; no trailing underscore, no `__`; stored lowercase for uniqueness, displayed as typed. Case-insensitive unique.
- Reserved (whole-value matching only, never substrings; so Umar, Muhammad and Mehmet pass):
  - Usernames: rejected only when the whole lowercase username equals one of: `admin, administrator, karteikasten, support, help, staff, teacher, moderator, system, official, root, null, me, u, c, s, friends, invite, learn, app, practice, api, settings, login, signup, account, classic, german, english`, or one of the impersonation names `security, team, owner, mod, telegram, google, anonymous, deleted, unknown, everyone`. `admin1` and `karteikasten_fan` are allowed.
  - Display names: rejected only when the whole name, after NFKC, case and diacritic folding and collapsing spaces, equals a reserved word above or one of `karteikasten team, karteikasten support, support team, admin team`. "Admin Karimov" and "Umar" pass.
- Homoglyphs: ASCII-only blocks Unicode lookalikes; ASCII lookalikes (l/1, O/0) are allowed and accepted as a risk.
- Change: free first set; later once per 30 days (`username.changeLimit`). The old username stays reserved to its former owner for 90 days, resolves to nothing, and is not searchable. A deleted account's username is reserved 90 days, then released.
- No suggestions of any kind are offered when a name is taken.
- Display name: 1-30 chars after trimming and collapsing whitespace; Unicode letters (Latin, Cyrillic, Uzbek apostrophes), digits, space and `. - ' _`; no `@`, URLs, control, zero-width or bidi characters; not a whole-name reserved match (above). Names need not be unique. Limit in 6.5. There is deliberately no check against other users' `@username` values, because such a check would let anyone test whether a username exists.
- ACCEPTED RESIDUAL (impersonation): a user can set a display name that looks like someone else's. This is mitigated only by showing `@username` on received requests and on friend rows (`FriendRow`, 5.5), so the receiver can tell people apart before accepting.
- One-time picker: existing students and Google sign-ups get the same step as email sign-ups (after account creation, after daily goal): `username.title`, `username.body`, field `username.label`, `username.save` (primary), `username.later`. Later hides it for 7 days (a dismissible row `username.row` on Learn); Learn, Practice and Me never wait for it. Friends is gated until set (`username.gate`). Availability checks in the picker use the stricter limits in 6.5.

### 7.2 Friend request state machine (per ordered pair A -> B)

| State | Enter | A sees | B sees | Exit |
|---|---|---|---|---|
| none | initial | Add | Add | A Add -> pending |
| pending | A taps Add (search or invite) | `request.requested`, `request.cancel` | row in Received (name, avatar, `@username`), badge +1 | B Accept -> accepted; B Decline -> declined; B Block (row overflow) -> blocked; A Cancel -> cancelled; 30 days -> expired |
| accepted | B Accept | friend | friend | either Remove -> none; Block -> blocked |
| declined | B Decline | still `request.requested` (silent) until expiry | row removed (Undo 8.2) | the bar in 6.5 applies; counts toward A's outgoing cap until the original 30 days end |
| cancelled | A Cancel | Add disabled 24h (`request.waitCancel`), then Add | row removed; if open, `request.unavailable` | A re-request after 24h (max 3 per 30 days) |
| expired | 30 days since send | row gone, Add again | row gone, badge and caps recounted | A re-request |
| blocked | Block by either side | if A is blocked: Add shows `request.requested` (shadow) | nothing | Unblock -> none; no restore |

- Crossing: if A->B is a real pending request and B taps Add on A, both become accepted at once; both see toast `friend.now`. If A->B is a shadow request (blocked, over-cap, cooldown, throttle), B's Add creates a normal pending request B->A and does NOT auto-accept; A is told nothing beyond seeing that request in A's own Received list; A's shadow request is discarded. If B has an active decline bar on A, B sending first lifts it.
- Shadow request: stored only on the sender's side; counts toward the sender's caps; shows in Sent as `request.requested`; expires after 30 days. The target never sees anything.
- Equalised responses: every handler named in 7.4 returns the same status, body and headers, with the same lookups and timing, whether the request is real or shadow.
- "Who can find me = No one": hides me from search only. An invite-link Add creates a normal request.
- Remove friend: both lose the friendship; each side's friend list loses the other; no notification; no cooldown for a new request. Feed items from and about the other person, and cheers between them, disappear from both feeds. A new or renewed friendship shows only events created after its acceptance time. The removed person remains findable by exact search like anyone else.
- Block: removes friendship and pending requests both ways, deletes feed items and cheers between the two, hides both ways. The blocked person sees: friend gone; in search a normal result whose Add silently produces a shadow request; `/u/:username` the generic not-found. No different copy, no notification. Accepted residual: a blocked person can only infer the block from never being accepted, which looks the same as being ignored.
- Account deleted: rows vanish from every feed, league, list and request group; league recomputed; invite link dies; username reserved 90 days; no notification; `/u/:username` is the generic not-found.

### 7.3 Visibility table (single source)

| Field | Self | Accepted friend | Pending: receiver sees | Pending: sender sees | Exact-search hit | Blocked / stranger / other | Controlled by |
|---|---|---|---|---|---|---|---|
| Display name | yes | yes | yes | yes | yes | no | find setting for search |
| Avatar | yes | yes | yes | yes | yes | no | find setting for search |
| `@username` | yes | yes | yes (the sender chose to send; lets two same-named people be told apart) | no | only what the searcher typed | no | |
| Friends since | yes | yes | no | no | no | no | |
| Level, total XP | yes | yes | no | no | no | no | always visible to friends |
| Achievements | yes | yes | no | no | no | no | always visible to friends |
| Current streak | yes | yes unless Hide | no | no | no | no | `set.hide` |
| Feed events and the "friends practised today" count | yes | yes unless Hide; viewer may Mute | no | no | no | no | `set.hide`; mute is viewer-only |
| Weekly XP, league row | yes | yes unless League off | no | no | no | no | `set.league` |
| Friends list | yes | no | no | no | no | no | never shared |
| Course, words learned, accuracy, last active | yes | no | no | no | no | no | never shared |
| Email, teacher, class | yes | no | no | no | no | no | never shared |

Exposure to a stranger who types an exact username (name + avatar) is the only stranger exposure and is disclosed in `set.find.hint.all`.

### 7.4 Search, availability and request-handler oracle rules

- Response shape: every non-findable search case (nonexistent, "No one", reserved, a person I blocked) returns the identical `{ found: false }` with `search.none`.
- Equalised handlers: search, username availability, request send, invite Add, accept, decline and cancel (and `/u/*`, 5.8) run the same lookups regardless of outcome and hold the response to a minimum of 300 ms. Request send and invite Add return byte-identical status, body and headers for a real request and for every shadow case. Accept, decline and cancel of a request that is unknown, already decided or never stored (a shadow) return the identical `request.unavailable` result. Cancel of a shadow request returns exactly what cancel of a real request returns.
- Availability: checked only on submit of the username form (no live typeahead), with the limits and eligibility in 6.5. It answers `username.taken` for every existing, reserved, cooling-down and "No one" username identically.
- ACCEPTED RESIDUAL (stated explicitly): anyone who guesses an exact username can learn that an account with that name exists, because availability says taken, including when that user chose "No one". Users set to "No one" are protected only from search discovery, not from name-guessing. This is disclosed in `set.find.hint.none`. Mitigations: availability and search are gated by verified email and a 24-hour-old account, the per-account, per-IP and per-device limits in 6.5, no typeahead and no suggestions.

### 7.5 Invite link and landing

- One reusable link per user. Code: >= 128 bits from a CSPRNG (22 base64url chars), stored only as a SHA-256 hash, compared in constant time. The user can reset it; reset kills the old code at once and also clears that link's throttle counters.
- Opening `/invite/:code` never creates a friendship. The Next Route Handler `/invite/[code]` (2.6 item 5) always sets the HttpOnly, Secure, SameSite=Lax cookie `kk_invite` (24 hours) and answers 307 to `/invite`, whether the code is valid or not, so the code leaves the URL (history, referrers, logs) and the route reveals nothing. The cookie survives sign-up, OAuth and email verification in the same browser; sessionStorage is not used. Validity is checked only by the API `POST /api/friends/invite/resolve`, called server-side when a logged-in visitor taps `invite.add`; only then does the visitor learn the outcome (`invite.sent`, `invite.self`, `invite.already`, `invite.bad`, per the edge cases below). The cookie is cleared when the request is sent or the visitor taps `invite.notNow`. After 24 hours, or in a browser that never opened the link (for example the email-verification link is opened in another browser), `/invite` has no cookie and shows `invite.bad`; the visitor opens the link again. The server never stores the pairing of visitor and inviter before Add.
- Headers on both routes per 2.5 and 2.6, plus no OG/unfurl data; chat unfurlers receive the same neutral page.
- Logged-out landing: `invite.title`, `invite.body`, course picker (`invite.course`, radios `invite.course.de` and `invite.course.en`, default German), primary `invite.signup`, secondary `invite.login`. No inviter name, username or avatar. The page is identical for a good and a bad code.
- Logged-in visitor: same neutral page; primary `invite.add`, secondary `invite.notNow`. Add friend requires a verified email and an account at least 24 hours old (6.5); an unverified visitor sees `request.verify`, a newer account sees `invite.wait`. After Add friend creates the request, the page shows `invite.sent` with the inviter's name and avatar. The inviter then sees the request in Received with `request.viaLink` and accepts, declines or blocks it (7.2).
- Throttle: per link, 10 requests per hour and 30 per day (6.5). Beyond it Add shows the normal `invite.sent` to the visitor and nothing is stored for the inviter (shadow).
- Inviter signals: only the Friends banner `requests.banner` (count of real pending requests, no names, no separate "not shown" count, which would leak), the received rows, and `requests.full` at the 200 cap. `invite.reset` is the remedy against spam.
- Edge cases (all shown after the visitor taps `invite.add`): own link -> `invite.self`, no request; already friends -> `invite.already`; pending already -> `invite.sent`; blocked either way or over-cap -> `invite.sent` (shadow request); verification missing -> `request.verify`; under 24 hours -> `invite.wait`; reset, unknown, expired-cookie or malformed code -> `invite.bad`.

### 7.6 Flows

| # | Flow | Happy path | Failures |
|---|---|---|---|
| F1 | First run | land as guest or sign up -> course -> goal -> username step | username invalid `username.invalid`; taken `username.taken`; network `username.error` |
| F2 | Add by username | Add -> search -> exact result -> `request.add` -> `request.requested` | per 5.7 results; limits per 6.5 |
| F3 | Accept | badge -> Requests (or the Received group on the 0-friends Friends tab, 5.5) -> `request.accept` -> toast `friend.now` -> row moves to Friends | cancelled meanwhile: toast `request.unavailable`, row removed; at 100 friends: `friends.full`; network: `request.acceptError` |
| F4 | Invite | per 7.5 | per 7.5 |
| F5 | Remove friend | menu -> ConfirmSheet `remove.title`, `remove.body`, `remove.btn`, `cancel` -> toast `toast.removed` | network `generic.error`; no Undo |
| F6 | Block (from a friend, profile or a pending row) | menu -> ConfirmSheet `block.title`, `block.body`, `block.btn`, `cancel` -> toast `toast.blocked` | network `generic.error`; no Undo; reversible in Settings, restores nothing |
| F7 | Decline / Cancel | tap -> inline row `request.declined` or `request.cancelled` + `undo` (8.2) | |
| F8 | Cheer | tap -> pressed -> toast with `undo` (8.2) | `cheer.limit` |

## 8. Components

### 8.1 Elevation and tokens

Flat elevation only for NEW components: cards, rows, panels, ConfirmSheet, QrSheet and menus have no shadow; sheets and menus use a 1px `--line-strong` border plus a scrim (`rgba(19,26,35,.5)` light, `rgba(0,0,0,.6)` dark).

Legacy elevation, restyle later (OQ5): the existing flashcard `.card`, the existing `BottomSheet` (`--shadow-pop`), the existing toast, and the `.today` card where it still renders keep their current look in v1. New sheets do not reuse `BottomSheet`'s shadow. The toast keeps its current elevation and gains a 1px `--line-strong` border; it sits 16px above the tab bar (above the safe area), max-width 480px, left-aligned to the content column. `--shadow-card` and `--shadow-pop` are not used by any new component.

### 8.2 Undo behaviour

Decline, Cancel request and Cheer apply immediately and are reversible for 30 seconds of idle time: the timer pauses while the pointer is over or focus is inside the undo control, and restarts on leave. Decline and Cancel show an inline replacement row (not a floating toast) with `undo` and a dismiss control (`undo.dismiss`); the row stays until the window ends or the user leaves the page. Cheer shows a toast (`role=status`) with `undo` and a close button (`aria.close`); Cheer can also be removed by tapping `cheered` until the next 00:00 Asia/Tashkent (5.5). Other toasts last 6 seconds, pause on hover/focus and have a close button (`aria.close`). Remove friend, Block and Reset link have no Undo.

### 8.3 Component table

| Component | Props | Notes |
|---|---|---|
| `PathNode` | `lessonId, number, status(locked/current/done), stars, dueCount, onStart` | 64px; accessible names `node.aria.*` |
| `UnitHeader` | `eyebrow, title, wordCount` | |
| `TopStats` | `streak, xp, hearts, maxHearts` | 3 items, 44px each |
| `HeartMeter` | `hearts, max` | `role=img`, `aria.hearts` |
| `XpBar` | `current, target, level` | `role=progressbar`, text `xp.bar` below the bar in `--ink`; unfilled track and fill per section 9 |
| `SessionProgress` | `distinctTotal, distinctGraded` | `role=progressbar`, text `session.progress`; behaviour per 5.2 |
| `StatRow` | `label, value` | |
| `RewardBanner` | `kind, text` | `role=status` |
| `FeedItem` | `person{id,name,avatarColor,initial}, type, text, at, cheered, onCheer` | |
| `CheerButton` | `cheered, onToggle, disabled` | `aria-pressed`; cheered label `--on-mark` |
| `LeagueRow` | `rank, person, weeklyXp, isMe` | |
| `LeagueHeader` | `endsAt, leaderLine` | no tier |
| `FriendRow` | `person{id,name,username,avatarColor,initial}, streak?, onOpen, onMute` | shows `@username`; `streak` omitted when hidden |
| `UserSearch` | `value, status(idle/loading/found/none/invalid/limited/locked/error), result` | |
| `SearchResult` | `name, avatarColor, relation(none/pending-out/pending-in/friend/self/cooldown), onAdd, onCancel, onAccept` | |
| `RequestRow` | `person{id,name,username?,avatarColor,initial}, direction(in/out), via(search/link), state(idle/busy/declined/cancelled/error), onAccept, onDecline, onCancel, onBlock, onUndo` | `username` only when direction=in |
| `InviteCard` | `url, onCopy, onShare, onShowQr, onReset` | |
| `QrSheet` | `url, onClose` | |
| `ProfileHeader` | `name, handle, avatarColor, initial, level, totalXp, weeklyXp, streak, since?, achievements[], isSelf` | no tier; hidden fields omitted, not blanked |
| `AchievementTile` | `title, requirement, earned` | |
| `PrivacyToggle` | `label, hint, checked, onChange` | `role=switch`; off: track `--surface` with 1px `--control-border`, label `switch.off` in `--ink-2`; on: track `--mark` with 1px `--ink` border, label `switch.on` in `--on-mark`; thumb `--surface` with 1px `--ink` |
| `ConfirmSheet` | `title, body, confirmLabel, cancelLabel, destructive, busy, onConfirm, onCancel` | focus trapped, Escape = cancel, focus returns to trigger |
| `Toast` | `text, undoLabel?, onUndo?, onDismiss` | timers per 8.2; look per 8.1 |
| `Skeleton` | `variant(row/circle/bar)` | |
| `EmptyState` | `eyebrow, title, body, primary?, secondary?` | left-aligned, no icon bubble |

### 8.4 State rules (every interactive component)

| State | Visual |
|---|---|
| Default | Fields, switches, checkboxes and segmented controls: 1px `--control-border`. Buttons and sheets: 1px `--line-strong` |
| Hover (pointer) | background `--surface-2`; primary opacity .9 |
| Focus-visible | 2px `--focus` outline, 2px offset |
| Active | `transform: scale(.985)`, background `--surface-3` |
| Disabled | `disabled` or `aria-disabled`, `cursor: not-allowed`. No opacity on the control: fill `--surface-2`, border `--line-strong`, label and icon `--ink-2` (at least 4.5:1 on `--surface-2`). The disabled state or its reason is also written as text (the label itself, e.g. `request.requested`, or a caption such as `request.waitCancel`), never conveyed by dimming alone |
| Loading | button keeps width, label becomes "...", `aria-busy=true`; lists use `Skeleton` |
| Empty | `EmptyState` with the key named in the screen section |
| Error | `--again` text with icon and `generic.retry`; inline errors `role=alert` |

Contrast of borders: text buttons and sheet borders on `--line-strong` are identified by their visible text, so they are exempt from the 3:1 non-text rule; any control whose only boundary is a border uses `--control-border` (3:1 or better on every surface it sits on, section 9).

Motion: max 400ms, ease-out, transform/opacity only; `prefers-reduced-motion: reduce` removes node pulse, count-up, heart scale, stagger and celebration motion.

## 9. Color tokens

Existing tokens keep their names. NEW = not in `globals.css` today; CHANGED = existing token with a new value. Primary button in both themes = fill `--ink`, label `--ink-inv` (`--ink-inv` already exists: #ffffff light, #0e1319 dark).

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | #e8ecf1 | #0e1319 | page |
| `--surface` | #ffffff | #161d26 | panels, rows |
| `--surface-2` | #f4f6f9 | #1b232e | hover, skeleton base, unfilled progress track, disabled and locked fill |
| `--surface-3` | #e5e9ef | #252f3c | skeleton shimmer, pressed |
| `--line` | #d5dbe3 | #283240 | decorative dividers |
| `--line-strong` | #b4bdc9 | #3b4757 | button borders, sheet borders |
| `--ink` | #131a23 | #e9eef4 | text, primary fill, borders on mark shapes |
| `--ink-inv` | #ffffff | #0e1319 | label on primary fill |
| `--ink-2` | #465163 | #adb8c6 | secondary text, disabled and locked text |
| `--ink-3` CHANGED (was #657184 / #8a97a8) | #5a6577 | #94a0b1 | captions AND `--control-border` |
| `--control-border` NEW | = `--ink-3` | = `--ink-3` | input, search, switch track, checkbox, segmented outline, unfilled progress track (1px; 2px on focus) |
| `--mark` (the one accent) | #ffd447 | #f0c53e | XP, Current node, progress fills, active tab pill, level tile |
| `--on-mark` NEW | #131a23 | #131a23 | every glyph or text drawn on a `--mark` fill, in both themes |
| `--flame` | #c2560c | #ff9d4d | streak ICON only (graphic) |
| `--flame-text` NEW | #a84a08 | #ff9d4d | streak numbers and text |
| `--good` | #146c3e | #66d698 | completed, correct |
| `--again` | #b3261e | #ff9288 | errors, destructive |
| `--focus` | #1f56b3 | #f0c53e | focus ring |

Rules:
- `--mark` is a graphic colour (about 1.2-1.4:1 on light surfaces). Every mark-filled indicator carries a 1px `--ink` border and a text value. Text or glyphs on a `--mark` fill are always `--on-mark` (#131a23), never `--ink` (which is light in dark theme). Applies to: Current node number, level-up tile number, `cheered` label, active tab pill icon, XP pill text, `switch.on` label, and any label that sits on a progress fill. `XpBar` and `SessionProgress` texts sit outside the fill on the surface in `--ink`.
- XP pill (top bar, 5.1): height 32px inside a 44px hit area, horizontal padding 12px (`s3`), fully rounded ends, fill `--mark`, 1px `--ink` border, text = the XP number plus the label "XP" in Atkinson 15/20 600 tabular-nums, colour `--on-mark`. Hover, focus, active per 8.4 (hover fill stays `--mark`; a 1px `--ink` outline thickens to 2px).
- Active tab pill (bottom bar and desktop rail, 2.2): pill 56px wide x 32px high, fully rounded ends, fill `--mark`, 1px `--ink` border, icon 24px in `--on-mark`, sitting behind the icon; the label below stays outside the pill in `--ink` (Atkinson 13/18 600). Inactive tabs: no pill, icon and label `--ink-2`. The badge sits outside the pill at its top right, `--ink` fill with `--ink-inv` number, 1px `--surface` ring. On the rail the pill is 32px high, 56px wide, left-aligned with the icon column.
- Unfilled progress track (`XpBar`, `SessionProgress`): fill `--surface-2` with a 1px `--control-border` border, so the track boundary is at least 3:1 against `--bg` and `--surface`. The filled part is `--mark` with a 1px `--ink` border.
- Text allowed on: `--ink` on every surface; `--ink-2` on every surface (also disabled and locked text, with no opacity applied); `--ink-3` on `--bg`, `--surface`, `--surface-2`, `--surface-3`; `--flame-text` on `--bg`, `--surface`, `--surface-2`, `--surface-3`; `--good` and `--again` on `--surface` and their own 15% tints; `--on-mark` on `--mark`. `--flame` is never used for text. `--control-border` must reach 3:1 against every surface it sits on. Values are confirmed with a contrast tool (checklist 91).
- No gradients, glow, blur or shadows on new components (8.1). Avatars: initial on flat `--av-0..7`, 40px list / 72px profile, white text; each of the eight colours must give white text at least 4.5:1.

## 10. Accessibility

- Text 4.5:1 (3:1 at 24px+ bold); UI components whose boundary is a border use `--control-border` at 3:1; text buttons and sheet borders on `--line-strong` are identified by their text (8.4); verified with a tool in both themes. Text that carries meaning is never dimmed with opacity (8.4).
- Links in running text are underlined; "You", stars, due counts and states are text, not colour only.
- Targets at least 44x44 CSS px with 8px between adjacent targets; tab bar items min-height 54px.
- Focus ring 2px `--focus`, 2px offset on every focusable element including filled buttons.
- Path: `<ol aria-label>`; each node a `<li>` with a button or `aria-disabled` button named by `node.aria.*`; tab order = list order; locked nodes stay in the tab order; first focusable item `path.skip` moves focus to the Current node.
- Segmented controls `role=tablist` with arrow keys; sheets trap focus, return it to the trigger, Escape closes.
- Live regions: toasts `role=status`; errors `role=alert`; badge count in the tab's accessible name.
- Layout holds at 200% zoom and at 400% zoom (a 1280px window at 400% = 320 CSS px) with no horizontal scroll. Respect `prefers-reduced-motion` and `prefers-color-scheme`.
- Add page keyboard order: title, search field, Search, invite field, Copy, Share, Show QR, overflow, request rows (name, Accept, Decline, overflow).

## 11. Copy (EN / UZ, Latin script)

i18n mapping: the app's i18n keys are the English strings themselves (`src/lib/i18n-uz.ts`, entries sorted, checked by `src/lib/i18n.test.ts`). The dot-keys in this spec are documentation ids only. The build adds each EN string below as the key, with its UZ string as the value; placeholders such as `{n}` keep their names.

Uzbek follows the app's convention (see `src/lib/i18n-uz.ts`): U+02BB `ʻ` for `oʻ`/`gʻ`, U+02BC `ʼ` for the tutuq (`maʼno`). Uzbek strings never attach a suffix to a placeholder: a placeholder is always followed by a space, punctuation or a separate word. Plural forms: the ids `friends.today` and `requests.banner` resolve to `.one` when n = 1 and `.other` otherwise; UZ keeps the same two keys with the same wording. Flagged for native review before release: `cheer` (Dalda berish), `seg.feed` (Lenta), `aria.hearts`/`hearts.zero` (Yuraklar). All other UZ strings also need a native read (MINOR if wording only).

| Key | EN | UZ |
|---|---|---|
| tab.learn | Learn | Oʻrganish |
| tab.practice | Practice | Mashq |
| tab.friends | Friends | Doʻstlar |
| tab.me | Me | Men |
| tab.friends.badge | Friends. Requests: {n} | Doʻstlar. Soʻrovlar: {n} |
| seg.review | Review | Takrorlash |
| seg.words | Words | Soʻzlar |
| seg.tests | Tests | Testlar |
| seg.grammar | Grammar | Grammatika |
| seg.feed | Feed | Lenta |
| seg.league | League | Liga |
| seg.people | Friends | Doʻstlar |
| aria.close | Close | Yopish |
| aria.add | Add friends | Doʻst qoʻshish |
| aria.more | More actions | Yana amallar |
| aria.hearts | Hearts: {n} of {max} | Yuraklar: {n} / {max} |
| unit.words | {n} words | Soʻzlar: {n} |
| course.switch.title | Choose a course | Kursni tanlang |
| path.skip | Skip to current lesson | Joriy darsga oʻtish |
| path.error | We couldn't load your path. | Yoʻlingizni yuklab boʻlmadi. |
| path.empty | Lessons for this course are on the way. | Bu kurs darslari tez orada qoʻshiladi. |
| btn.openPractice | Open Practice | Mashqni ochish |
| node.start | Start | Boshlash |
| node.stars | {n}/3 | {n}/3 |
| node.due | {n} due | Takrorlash kerak: {n} |
| node.aria.current | {lesson}, current, start | {lesson}, joriy, boshlash |
| node.aria.locked | {lesson}, locked. Finish first: {prev} | {lesson}, yopiq. Avval tugating: {prev} |
| node.aria.done | {lesson}, completed, {n} of 3 stars | {lesson}, tugallangan, yulduz: {n} / 3 |
| sheet.best | Best: {n}/3 stars | Eng yaxshi natija: {n}/3 yulduz |
| sheet.review | Review due cards: {n} | Takrorlash kerak kartalar: {n} |
| sheet.again | Practice again | Yana mashq qilish |
| offline | You're offline. Progress saves when you're back. | Internet yoʻq. Aloqa tiklanganda natijalar saqlanadi. |
| session.progress | Card {n} of {N} | Karta: {n} / {N} |
| lesson.leave.title | Leave lesson? | Darsdan chiqasizmi? |
| lesson.leave.body | Your answers so far are saved. | Hozirgacha berilgan javoblar saqlandi. |
| lesson.keep | Keep going | Davom etish |
| lesson.leave | Leave | Chiqish |
| lesson.saveError | Couldn't save that answer. It will retry. | Javobni saqlab boʻlmadi. Qayta uriniladi. |
| lesson.noCards | No cards in this lesson yet. | Bu darsda hali kartalar yoʻq. |
| hearts.zero | Hearts refill as you practise. | Yuraklar mashq qilganingiz sari toʻladi. |
| complete.eyebrow | Lesson complete | Dars tugadi |
| complete.xp | XP earned | Olingan XP |
| complete.accuracy | Accuracy | Aniqlik |
| complete.time | Time | Vaqt |
| complete.continue | Continue | Davom etish |
| reward.lesson | Lesson complete +{n} XP | Dars tugadi +{n} XP |
| reward.perfect | Perfect lesson +{n} XP | Aʼlo dars +{n} XP |
| reward.streak | {n}-day streak. Keep it going. | Seriya: {n} kun. Davom eting. |
| reward.unit | {unit} complete | Tugadi: {unit} |
| xp.capped | Daily XP limit reached. Your streak still counts. | Kunlik XP chegarasiga yetdingiz. Seriyangiz hisoblanadi. |
| xp.bar | {cur} of {need} XP to level {next} | Daraja {next} uchun: {cur} / {need} XP |
| streak.day | Day {n} streak | Seriya kuni: {n} |
| streak.safe | Streak safe for today | Bugungi seriya saqlandi |
| streak.new | A new streak starts today. | Yangi seriya bugun boshlanadi. |
| level.up | Level {n} reached | Yangi daraja: {n} |
| friends.today.one | 1 friend practised today | Bugun 1 doʻstingiz mashq qildi |
| friends.today.other | {n} friends practised today | Bugun {n} doʻstingiz mashq qildi |
| prompt.addFriend | Add a friend to keep each other going. | Bir-biringizni ruhlantirish uchun doʻst qoʻshing. |
| prompt.notNow | Not now | Hozir emas |
| guest.savePrompt | Make an account to keep your progress and add friends. | Natijalaringizni saqlash va doʻst qoʻshish uchun hisob yarating. |
| guest.gate.title | Friends need an account | Doʻstlar uchun hisob kerak |
| guest.gate.body | Make an account to add friends, join the weekly league and keep your progress. | Doʻst qoʻshish, haftalik ligada qatnashish va natijalarni saqlash uchun hisob yarating. |
| guest.gate.create | Create account | Hisob yaratish |
| guest.gate.login | Log in | Kirish |
| migrate.title | Add this device's progress? | Bu qurilmadagi natijalar qoʻshilsinmi? |
| migrate.merge | Merge | Qoʻshish |
| migrate.skip | Skip | Oʻtkazib yuborish |
| migrate.done | Progress added | Natijalar qoʻshildi |
| zero.eyebrow | Friends | Doʻstlar |
| zero.title | Study is easier with someone | Birga oʻrganish osonroq |
| zero.body | Add a friend to see each other's streaks and run a weekly league. Only people you accept can see your streak and XP in the app. Result cards you share are public. | Doʻst qoʻshing: bir-biringizning seriyangiz va haftalik ligani koʻrasiz. Ilovada seriyangiz va XPingizni faqat siz qabul qilgan odamlar koʻradi. Ulashgan natija kartalaringiz ochiq. |
| zero.primary | Add a friend | Doʻst qoʻshish |
| zero.secondary | Share my invite link | Taklif havolamni ulashish |
| zero.how | How it works | Bu qanday ishlaydi |
| zero.how1 | 1. Find a friend by @username or share your link. | 1. Doʻstingizni @username boʻyicha toping yoki havolangizni yuboring. |
| zero.how2 | 2. They accept. | 2. U qabul qiladi. |
| zero.how3 | 3. You'll see each other's streaks and weekly XP. | 3. Bir-biringizning seriyangiz va haftalik XPni koʻrasiz. |
| zero.yourCard | Your profile | Profilingiz |
| zero.private | Only you can see this card. | Bu kartani faqat siz koʻrasiz. |
| username.title | Pick a username | Foydalanuvchi nomini tanlang |
| username.label | Username | Foydalanuvchi nomi |
| username.row | Pick a username so friends can find you. | Doʻstlar topishi uchun foydalanuvchi nomini tanlang. |
| username.body | Friends use it to find you. You can change it once every 30 days. | Doʻstlar sizni shu nom bilan topadi. Uni 30 kunda bir marta oʻzgartirish mumkin. |
| username.save | Save | Saqlash |
| username.later | Later | Keyinroq |
| username.gate | Pick a username to use Friends. | Doʻstlardan foydalanish uchun foydalanuvchi nomini tanlang. |
| username.invalid | Usernames use 3-20 letters, numbers and underscores, and start with a letter. | Foydalanuvchi nomi 3-20 ta harf, raqam yoki pastki chiziqdan iborat boʻlib, harf bilan boshlanishi kerak. |
| username.taken | That username is taken. Try another. | Bu foydalanuvchi nomi band. Boshqasini tanlang. |
| username.locked | Changing your username needs a verified email and an account 24 hours old. | Foydalanuvchi nomini oʻzgartirish uchun email tasdiqlangan va hisob 24 soatlik boʻlishi kerak. |
| username.changeLimit | You can change your username again on {date}. | Foydalanuvchi nomini yana oʻzgartirish mumkin: {date}. |
| username.error | Couldn't save. Try again. | Saqlab boʻlmadi. Qayta urinib koʻring. |
| generic.retry | Try again | Qayta urinish |
| generic.error | Something went wrong. Try again. | Xatolik yuz berdi. Qayta urinib koʻring. |
| generic.save | Save | Saqlash |
| cancel | Cancel | Bekor qilish |
| undo | Undo | Qaytarish |
| undo.dismiss | Dismiss | Yopish |
| switch.on | On | Yoqilgan |
| switch.off | Off | Oʻchiq |
| list.empty | Nobody here. | Bu yerda hech kim yoʻq. |
| requests.banner.one | 1 person asked to be your friend | 1 kishi doʻst boʻlishni soʻradi |
| requests.banner.other | {n} people asked to be your friend | {n} kishi doʻst boʻlishni soʻradi |
| requests.full | You have a lot of requests. Decline some to see new ones. | Soʻrovlaringiz juda koʻp. Yangilarini koʻrish uchun baʼzilarini rad eting. |
| people.label | Friends | Doʻstlar |
| people.error | We couldn't load your friends. | Doʻstlaringizni yuklab boʻlmadi. |
| feed.lesson | {name} finished {lesson} | {name} dars tugatdi: {lesson} |
| feed.lessons | {name} finished {n} lessons | {name} {n} ta dars tugatdi |
| feed.streak | {name} reached a {n}-day streak | {name} {n} kunlik seriyaga yetdi |
| feed.level | {name} reached level {n} | {name} yangi darajaga chiqdi: {n} |
| feed.cheered | {name} cheered you | {name} sizga dalda berdi |
| feed.cheeredN | {n} friends cheered you | {n} doʻstingiz sizga dalda berdi |
| feed.empty | Quiet today. Be the first to finish a lesson. | Bugun jimjit. Birinchi boʻlib darsni tugating. |
| feed.error | We couldn't load the feed. | Lentani yuklab boʻlmadi. |
| feed.loadMore | Load more | Yana yuklash |
| cheer | Cheer | Dalda berish |
| cheered | Cheered | Dalda berildi |
| cheer.removed | Cheer removed | Dalda bekor qilindi |
| cheer.limit | You've cheered a lot today. Try again tomorrow. | Bugun juda koʻp dalda berdingiz. Ertaga urinib koʻring. |
| league.ends | Ends in {time} | Tugashiga: {time} |
| league.leading | Leading this week: {name}, {xp} XP | Bu hafta yetakchi: {name}, {xp} XP |
| league.none | No winner yet this week. | Bu hafta hali gʻolib yoʻq. |
| league.you | You | Siz |
| league.alone | Your friends have hidden themselves from this week's league. | Doʻstlaringiz bu haftagi ligada koʻrinmaydi. |
| league.hiddenSelf | You're hidden from your friends' league. | Siz doʻstlaringiz ligasida koʻrinmaysiz. |
| league.note | Only friends you accepted are here. | Bu yerda faqat siz qabul qilgan doʻstlar bor. |
| league.error | We couldn't load the league. | Ligani yuklab boʻlmadi. |
| search.label | Find by username | Foydalanuvchi nomi boʻyicha qidirish |
| search.placeholder | username | foydalanuvchi_nomi |
| search.btn | Search | Qidirish |
| search.none | No one has that username. Check the spelling. | Bunday foydalanuvchi nomi topilmadi. Imloni tekshiring. |
| search.self | That's you. | Bu sizsiz. |
| search.limit | Too many tries. Try again in an hour. | Juda koʻp urinish. Bir soatdan keyin urinib koʻring. |
| search.locked | Search opens once your account is 24 hours old and your email is verified. | Qidiruv hisobingiz 24 soatlik boʻlib, emailingiz tasdiqlangach ochiladi. |
| request.add | Add | Qoʻshish |
| request.requested | Requested | Soʻrov yuborildi |
| request.cancel | Cancel request | Soʻrovni bekor qilish |
| request.waitCancel | You can ask this person again in 24 hours. | Bu odamga 24 soatdan keyin yana soʻrov yuborishingiz mumkin. |
| request.accept | Accept | Qabul qilish |
| request.decline | Decline | Rad etish |
| request.declined | Request declined | Soʻrov rad etildi |
| request.cancelled | Request cancelled | Soʻrov bekor qilindi |
| request.none | No requests right now. | Hozircha soʻrovlar yoʻq. |
| request.viaSearch | Found you by username | Sizni foydalanuvchi nomi bilan topdi |
| request.viaLink | Used your invite link | Taklif havolangizdan foydalandi |
| request.unavailable | This request is no longer available. | Bu soʻrov endi mavjud emas. |
| request.verify | Verify your email to add friends. | Doʻst qoʻshish uchun emailni tasdiqlang. |
| request.limit | You've sent a lot of requests today. Try again tomorrow. | Bugun juda koʻp soʻrov yubordingiz. Ertaga urinib koʻring. |
| request.pendingLimit | You have 20 requests waiting. Cancel one to send another. | 20 ta soʻrovingiz kutmoqda. Yangisini yuborish uchun birini bekor qiling. |
| friends.full | You have 100 friends, the limit. Remove one to add or accept more. | 100 doʻst chegarasiga yetdingiz. Yangisini qoʻshish yoki qabul qilish uchun birini oʻchiring. |
| request.acceptError | Couldn't accept. Try again. | Qabul qilib boʻlmadi. Qayta urinib koʻring. |
| requests.received | Received | Kelgan |
| requests.sent | Sent | Yuborilgan |
| requests.error | We couldn't load requests. | Soʻrovlarni yuklab boʻlmadi. |
| friend.now | You and {name} are now friends | Siz va {name} endi doʻstsiz |
| invite.link.label | Your invite link | Taklif havolangiz |
| invite.copy | Copy link | Havolani nusxalash |
| invite.share | Share | Ulashish |
| invite.showQr | Show QR | QR kodni koʻrsatish |
| invite.reset | Reset link | Havolani yangilash |
| invite.reset.title | Reset your invite link? | Taklif havolasi yangilansinmi? |
| invite.reset.body | The old link and QR stop working. | Eski havola va QR kod ishlamay qoladi. |
| invite.privacy | Anyone with this link can send you a request. You choose who to accept. | Bu havola bor har kim sizga soʻrov yubora oladi. Kimni qabul qilishni oʻzingiz tanlaysiz. |
| invite.copied | Link copied | Havola nusxalandi |
| invite.title | Someone invited you to Karteikasten | Sizni Karteikastenga taklif qilishdi |
| invite.body | Pick a course to start. After you sign in you can choose to add them as a friend. | Boshlash uchun kursni tanlang. Kirganingizdan keyin uni doʻst sifatida qoʻshishni oʻzingiz hal qilasiz. |
| invite.course | Pick a course | Kursni tanlang |
| invite.course.de | German | Nemis tili |
| invite.course.en | English | Ingliz tili |
| invite.signup | Sign up | Roʻyxatdan oʻtish |
| invite.login | I have an account | Menda hisob bor |
| invite.add | Add friend | Doʻst qoʻshish |
| invite.notNow | Not now | Hozir emas |
| invite.sent | Request sent: {name}. They'll see it in their Friends tab. | Soʻrov yuborildi: {name}. U buni Doʻstlar boʻlimida koʻradi. |
| invite.wait | You can add friends 24 hours after signing up. Open this link again then. | Doʻst qoʻshish roʻyxatdan oʻtgandan 24 soat keyin mumkin. U paytda havolani qayta oching. |
| invite.self | This is your own link. Share it with a friend. | Bu sizning havolangiz. Uni doʻstingizga yuboring. |
| invite.already | You're already friends. | Siz allaqachon doʻstsiz. |
| invite.bad | This invite link no longer works. Ask your friend for a new one. | Bu taklif havolasi endi ishlamaydi. Doʻstingizdan yangisini soʻrang. |
| notfound.title | We couldn't find that page. | Bu sahifa topilmadi. |
| notfound.back | Back | Orqaga |
| profile.since | Friends since {date} | Doʻstlik boshlangan sana: {date} |
| profile.error | We couldn't load your profile. | Profilingizni yuklab boʻlmadi. |
| me.edit | Edit profile | Profilni tahrirlash |
| me.name | Display name | Koʻrinadigan ism |
| me.avatar | Avatar colour | Avatar rangi |
| me.progress | Progress | Natijalar |
| me.achievements | Achievements | Yutuqlar |
| me.calendar.alt | Streak calendar, last 5 weeks. Days practised: {n} | Seriya taqvimi, oxirgi 5 hafta. Mashq qilingan kunlar: {n} |
| me.calendar.on | {date}: practised | {date}: mashq qilingan |
| me.calendar.off | {date}: not practised | {date}: mashq qilinmagan |
| stat.level | Level | Daraja |
| stat.xp | Total XP | Jami XP |
| stat.streak | Streak | Seriya |
| stat.weekly | This week | Shu hafta |
| menu.mute | Mute | Ovozsiz qilish |
| menu.unmute | Unmute | Ovozini yoqish |
| menu.remove | Remove friend | Doʻstlikdan oʻchirish |
| menu.block | Block | Bloklash |
| remove.title | Remove {name}? | Oʻchirilsinmi: {name}? |
| remove.body | You'll stop seeing each other's activity. | Bir-biringizning faoliyatingizni koʻrmaysiz. |
| remove.btn | Remove | Oʻchirish |
| block.title | Block {name}? | Bloklansinmi: {name}? |
| block.body | They won't see your activity, and their requests won't reach you. You can unblock in Settings. | U faoliyatingizni koʻrmaydi va uning soʻrovlari sizga yetmaydi. Blokdan Sozlamalarda chiqarish mumkin. |
| block.btn | Block | Bloklash |
| toast.removed | {name} removed | Oʻchirildi: {name} |
| toast.blocked | {name} blocked | Bloklandi: {name} |
| ach.lesson | Finish your first lesson | Birinchi darsni tugating |
| ach.streak3 | Reach a 3-day streak | 3 kunlik seriyaga yeting |
| ach.streak7 | Reach a 7-day streak | 7 kunlik seriyaga yeting |
| ach.streak30 | Reach a 30-day streak | 30 kunlik seriyaga yeting |
| ach.level5 | Reach level 5 | 5-darajaga yeting |
| ach.level10 | Reach level 10 | 10-darajaga yeting |
| ach.unit1 | Complete your first unit | Birinchi boʻlimni tugating |
| ach.friend1 | Make your first friend | Birinchi doʻstingizni toping |
| ach.cards100 | Grade 100 cards | 100 ta kartani baholang |
| settings.title | Settings | Sozlamalar |
| settings.privacy | Privacy | Maxfiylik |
| set.find | Who can find me by username | Meni foydalanuvchi nomi bilan kim topa oladi |
| set.find.all | Everyone | Hamma |
| set.find.none | No one (invite link only) | Hech kim (faqat taklif havolasi) |
| set.find.hint.all | Anyone who knows your exact username can see your name and picture. | Aniq foydalanuvchi nomingizni biladigan har kim ismingiz va rasmingizni koʻra oladi. |
| set.find.hint.none | People can't find you in search. If someone guesses your exact username, they can still see it's taken. Your invite link still works. | Odamlar sizni qidiruvda topa olmaydi. Aniq nomingizni taxmin qilgan kishi uning bandligini bilishi mumkin. Taklif havolangiz ishlayveradi. |
| set.hide | Hide my activity from friends | Faoliyatimni doʻstlardan yashirish |
| set.hide.hint | Friends won't see your feed events or streak. Level, total XP and achievements stay visible to friends. Weekly XP shows in the league unless you turn that off. | Doʻstlar lentadagi voqealaringiz va seriyangizni koʻrmaydi. Daraja, jami XP va yutuqlar doʻstlarga koʻrinib turadi. Haftalik XP, ligani oʻchirmasangiz, ligada koʻrinadi. |
| set.league | Show me in weekly league | Meni haftalik ligada koʻrsatish |
| set.league.hint | Friends can see your weekly XP, so they can tell when you study. | Doʻstlar haftalik XPingizni koʻradi, shuning uchun qachon oʻqiganingizni bilishadi. |
| set.muted | Muted friends | Ovozsiz doʻstlar |
| set.blocked | Blocked people | Bloklangan odamlar |
| set.declined | Declined people | Rad etilgan odamlar |
| set.declined.hint | People you declined can't ask again until you allow them. | Rad etgan odamlaringiz siz ruxsat bermaguncha qayta soʻrov yubora olmaydi. |
| declined.allow | Allow requests | Soʻrovlarga ruxsat berish |
| unmute | Unmute | Ovozini yoqish |
| unblock | Unblock | Blokdan chiqarish |

## 12. Data and API requirements (behavioural)

Fields and behaviour only; names are descriptive, not schema code. All friend, league, invite, search and availability endpoints answer with the headers in 2.5 and are session-authenticated.

### 12.1 Records

| Record | Fields |
|---|---|
| Friendship | unordered user pair (unique), created time, accepted time, per-side mute flag (mute is viewer-only) |
| Friend request | ordered pair (sender, receiver), state (pending / accepted / declined / cancelled / expired), shadow flag, via (search / link), created time, decided time, expiry time (created + 30 days) |
| Pair memory | ordered pair (sender, receiver), decline count (lifetime), last decline time, last cancel time, "allowed" flag set by the receiver's Allow |
| Block | blocker, blocked, created time |
| User profile fields | username, lowercase username (unique), username changed time, find setting (all / none), hide activity, show in league, avatar colour (0-7), display name, display-name changes today, invite code hash, invite regenerated time |
| Username reservation | lowercase name, former owner, reserved until (90 days) |
| Invite throttle | link hash, counts per hour and per day, reset when the link is reset |
| Cheer (NEW table, separate from the old `cheers` table) | from user, to user, Tashkent day; one row per (from, to, day); deleting the row removes the cheer |
| Feed event | actor, type (lesson, lessons, streak, level, cheered), payload (lesson id or number), Tashkent day, created time, target user for cheered |
| XP per day | user, Tashkent day, XP total for the day (cap 300), updated time |
| Review log | user, card, Tashkent day, first grade, XP awarded, source (lesson / practice); unique per (user, card, day); this is the XP ledger |
| Lesson progress | user, course, lesson, best stars, days on which the +10 and +5 bonuses were paid |
| Hearts | user, hearts, day of last reset |

### 12.2 Feed events

Decision: events are written at event time (not computed on read) and retained 30 days; a daily purge deletes older rows. At read time the server filters by: friendship accepted before the event, actor's Hide off, viewer's Mute off, no block either way. Collapsing (one item per friend per type per day) happens at read time. Received cheers write a `cheered` event for the target; removing the cheer deletes it.

### 12.3 Derived numbers

- Weekly league: computed on read from the XP-per-day table for the current Tashkent week (no stored weekly counter), friends with League on plus me. Nothing about past weeks is stored or shown in v1.
- "Friends practised today" (Complete friends row): the count of accepted friends who have at least one review-log row for today, EXCLUDING friends with Hide my activity on and friends the viewer muted. No minimum threshold. Justification: the count only ever contains friends whose activity the viewer could already see in the feed, so it can neither reveal nor hint at a hidden friend (a hidden friend never changes the number); hiding the row below 2 would instead add noise and would hide a real, visible friend.
- Streak days: distinct Tashkent days in the review log plus backfilled days (section 3).

### 12.4 Migration order

1. Add new tables and columns (friendships, requests, pair memory, blocks, profile fields, reservations, throttle, cheers, feed events, XP per day, review log, lesson progress, hearts). Old tables untouched.
2. Backfill XP, streak and path progress per section 3 into the XP-per-day and review-log tables.
3. Username picker goes live (the Friends tab gate depends on it).
4. Remove the class UI and endpoints (2.3); the app runs on new tables only.
5. Drop the old tables and columns last (classroom columns, old `cheers`, study tables, `class_lesson`), after a one-time export backup of those tables is stored. Bump the schema version in this step.

## 13. Open questions (not decided by the owner; nothing above is designed around them)

| Id | Question | Recommended default |
|---|---|---|
| OQ1 | Share cards `/s/:id` (`backend/src/shares`, `src/app/s/[id]/page.tsx`) are public by design | keep as is; show the user's own score only, never friend, league or class data |
| OQ2 | Teacher/admin visibility of students (`backend/src/admin`) | unchanged for admins; students never see each other; class-lesson tooling is removed even if the rest stays |
| OQ3 | Per-user Telegram reminder (README "Telegram reminder") | unchanged |
| OQ4 | `study_clubs` and `study_club_rsvps` (teacher-planned speaking sessions) | drop with the other study tables, because the only page that manages them is deleted; keep them (with a trimmed admin page) only if the owner answers OQ2 with "keep teacher speaking clubs" |
| OQ5 | Restyle the legacy elevation (flashcard `.card`, `BottomSheet`, toast, `.today`) to flat | later release; not part of v1 |

## 14. Acceptance checklist (qa-reviewer)

115 items. Each item has an observable pass/fail and names its rule. Items 1-98 keep their numbers; items 99-115 were appended.

Privacy and discovery (BLOCKER unless noted)
1. A new account with 0 friends: every response of every friends, league, state and profile endpoint contains no other user's name, id, avatar or username, except received request rows (5.7) in `GET /requests` (P0, 5.5).
2. Exact `@username` search returns only name + avatar; prefix, substring and wildcard queries return `search.none` (5.7).
3. Search for a nonexistent user, a "No one" user, a reserved name and a user I blocked returns identical status, body and headers (diff empty) (7.4).
4. A person who blocked me and a removed friend appear in search as normal results; tapping Add shows `request.requested` and stores nothing for the target in the blocker case (5.7, 7.2).
5. Handler timing, tested with a stubbed clock and query counters rather than statistics: search, availability, request send, invite Add, accept, decline and cancel each hold the response to at least 300 ms and issue the same number of lookups for real and shadow cases (7.4).
6. Request send and invite Add return byte-identical status, body and headers for a real request and for each shadow case (blocked, over cap, cooldown, decline bar, invite throttle); cancel of a shadow equals cancel of a real request (7.4).
7. `/u/:username` for a non-friend, pending, blocked, removed, unknown, deleted and former username returns the same HTTP 404 body and headers; a friend returns the profile; a guest gets 307 to `/login` with no username and no query string in the `Location` (5.8, 3, 2.6).
8. A pending request shows the receiver name, avatar and `@username`, and the sender name and avatar only; `/u/` for the pending person is not-found (7.3).
9. The visibility in 7.3 matches the rendered profile and API payload for self, friend, pending, stranger, including Hide my activity (streak and feed hidden, level/XP/achievements shown) and League off (weekly XP and league row hidden).
10. "Who can find me = No one": search misses; invite-link Add still creates a request; `set.find.hint.none` states that a guessed exact username still shows as taken (7.4).
11. Availability: taken, reserved, cooling-down and "No one" names all return `username.taken` with identical shape; only on submit; a later username change by an account younger than 24 hours or unverified returns `username.locked`; the first-username picker works for a new account within its per-account, per-IP and per-device limits (6.5).
12. Search limits: the 31st account search in an hour returns `search.limit`; from the 101st per IP the client is asked for a proof-of-work and succeeds without a prompt; the 301st per IP returns `search.limit`; the configuration has no global counter and the ASN counter only changes challenge difficulty (6.5).
13. Unverified or under-24h accounts get `search.locked` for search; through an invite link, unverified senders get `request.verify` and accounts under 24h get `invite.wait` (6.5, 7.5).
14. Block: friendship and requests removed both ways, feed items and cheers between the two deleted, the blocked person gets no notification and not-found on `/u/` (7.2).
15. Account deletion: the person vanishes from feed, league, list and requests with no notification; username reserved 90 days; invite link returns `invite.bad` (7.2).
16. No push, Telegram or email is sent for requests, accepts or cheers (inspect outbound mail and Telegram logs) (2.4).

Request states
17. Pending, Accept, Decline, Cancel, expiry (30 days) and Block transitions match table 7.2 for what each side sees.
18. Decline windows with a fake clock: after the 1st decline a re-request within 30 days is a shadow (sender sees `request.requested`, receiver sees nothing) and after 30 days it is a real request; after the 2nd decline the bar is 180 days; after the 3rd it never lapses; Settings `declined.allow`, or the receiver sending first, lifts it (6.5).
19. After Cancel, Add is disabled with `request.waitCancel` for 24 hours and enabled after (6.5).
20. Crossing: A->B real pending and B taps Add end as accepted for both with toast `friend.now`; with A->B a shadow, B's Add creates a normal pending request to A, no friendship forms, A is not otherwise informed (7.2).
21. Expiry removes the row from both lists and decrements the badge and the outgoing/incoming counts (7.2).
22. Caps: 101st friend blocked with `friends.full`; 21st pending outgoing blocked with `request.pendingLimit`; 201st incoming stored only as a shadow and the receiver sees `requests.full`; 21st request in a day gives `request.limit`; 4th re-request in 30 days is a shadow (6.5).
23. Remove friend: no Undo, no notification, feed and cheers between the two vanish, a re-added friendship shows no events from before the new acceptance (7.2).
24. A pending incoming row has an overflow with Block; confirming moves pending to blocked, removes the row, and the sender still sees `request.requested` (5.7, 7.2).
25. Cheers: one per friend per day; the 21st current cheer in a day returns `cheer.limit`; tapping `cheered` removes the cheer and its feed entry, frees quota, and works until the next 00:00 Asia/Tashkent; remove-and-repeat produces at most one received entry per day (5.5, 6.5).

Invite
26. The code is >= 128 bits; the database stores only a hash; a one-character change of a valid code returns `invite.bad` after the visitor taps `invite.add` (7.5).
27. Opening `/invite/:code` creates no friendship and no request; the response is 307 to `/invite` with `Set-Cookie: kk_invite` (HttpOnly, Secure, SameSite=Lax, 24 hours); `/invite` shows no inviter name, username or avatar before Add friend (7.5, 2.6).
28. The cookie survives email sign-up, email verification in the same browser and Google OAuth (sessionStorage cleared between steps) and is cleared after the request is sent; after 24 hours, or in a second browser without the cookie, `/invite` shows `invite.bad` (7.5).
29. `/invite*` responses carry `Referrer-Policy: no-referrer`, `Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow`, no OG/Twitter tags, are in `robots.txt` Disallow, are not in the sitemap, and send no Yandex Metrica hit (2.5, 2.6).
30. After tapping `invite.add`, edge cases show the right copy: own link `invite.self`, already friends `invite.already`, regenerated or bad code `invite.bad`, blocked either way `invite.sent` (7.5).
31. After Add friend, the inviter sees the request in Received with `request.viaLink`; nothing becomes accepted until the inviter taps Accept (7.5).
32. Reset kills the old link immediately, creates a new one and clears the throttle counters (7.5).
33. Invite throttle: the 11th Add through one link in an hour and the 31st in a day show the visitor the normal `invite.sent` and store nothing for the inviter (6.5, 7.5).
34. The inviter's Friends tab shows `requests.banner` with a count only; no second "not shown" count exists in UI or API (7.5).
35. `/friends/*`, `/u/*`, `/me/*` and the friend APIs carry the same headers and exclusions as item 29 (2.5).

Usernames
36. Username rules: 2-char, 21-char, leading digit, `__`, trailing underscore and non-ASCII values are rejected with `username.invalid`; uniqueness is case-insensitive; no suggestions are shown when taken (7.1).
37. Reserved words match whole values only: `admin`, `Admin` and `karteikasten` are rejected as usernames; `admin1` and `karteikasten_fan` are accepted; display names `Umar`, `Muhammad`, `Mehmet` and `Admin Karimov` are accepted; display name `Admin` is rejected (7.1).
38. A second username change within 30 days is rejected with `username.changeLimit`; the old name stays unavailable to others for 90 days and `/u/oldname` is not-found (7.1).
39. Display names over 30 chars, with `@`, URLs or zero-width/bidi characters are rejected; the 4th display-name change in one day returns `generic.error` (7.1, 6.5).
40. Existing student and Google sign-up both get the picker; Later hides it 7 days and Learn/Practice/Me still work; Friends shows `username.gate` until set (7.1).

Removal inventory
41. Every class route returns 404; `classroom`, `cheers` and `study` modules are absent from `backend/src/app.module.ts` (2.3).
42. The state payload contains no `members`, `cheers` or `classLesson` keys; `ClassData`, `ClassMember`, `Cheer`, `CheerKind`, `CHEERS`, `isClassMember` and `Me.inClass` are not in `src/lib/types.ts` (2.3).
43. A new sign-up (email and Google) is enrolled in its course (`course_members` row) but gets no class state and no `inClass`; there is no Class tab at any breakpoint (2.3).
44. `GET /api/cron/study` returns 404; `backend/vercel.json` has no study entry and still has the daily entry; `GET /api/cron/daily` still works with `CRON_SECRET`; `src/app/admin/study` is gone (2.3).
45. `/lets-study-together` answers 301 to `/german`; `/c/german` still enrols and redirects 308 to `/german` (2.1).
46. `backend/src/telegram/channel.service.ts` and `reminders.service.ts` no longer read `currentLesson`/`classLesson`; the posted channel text contains no user, friend or classmate names (2.3).
47. README sections and rows listed in 2.3 are updated, and "Search engines (SEO)" and "Yandex Metrica" list the new exclusions (2.5).
48. Reserved course ids are rejected by the course-id check: `friends, me, u, invite, learn, app, practice, s, c, classic, account, login, signup, admin, lets-study-together, confirm-email, forgot-password, reset-password, api` (2.1).
49. After the removal, a search of the repository for each "delete" path in 2.3 finds nothing, and each "stays" path (`backend/src/cron/cron.controller.ts` with its `daily` handler, `backend/src/cron/cron.module.ts`, the `course_members` table, `CRON_SECRET` in the README and `.env.example`) still exists (2.3).

League, XP, levels, hearts, streak
50. League week runs Monday 00:00 to Sunday 23:59:59 Asia/Tashkent for two users whose devices are set to different time zones (5.6).
51. League contains only me and accepted friends with League on; order is weekly XP descending; ties share rank with name A-Z; all-zero shows rank "-"; the winner line is `league.leading` when top weekly XP > 0, otherwise `league.none`; no "last week" line and no `league.last` key exist (5.6).
52. 1 friend shows two rows; all friends hidden shows only my row and `league.alone`; 0 friends shows the zero block with no league segment (variants in 5.5); my row is pinned with true rank beyond 30 (5.5, 5.6).
53. No tier, promotion or demotion element exists in UI or API (C).
54. XP: Good/Easy 10, Hard 5, Again 0; the same card re-graded the same Tashkent day earns 0; a re-queued Again answer earns 0 and sends no second grade to SM-2 (6.1, 5.1).
55. Lesson complete +10 and Perfect +5 are paid once per lesson per day; Perfect requires every first grade Good or Easy; Complete shows only earned reward lines (6.1, 5.3).
56. Daily cap: after 300 XP the same day, further grades add 0 XP, `xp.capped` shows, streak and learning continue (6.1).
57. Level thresholds equal the table in 6.2 for levels 1-10; at 420 XP the bar reads "120 of 300 XP to level 4".
58. Hearts: first-grade Again costs 1; Hard costs 0; re-queued answers cost 0; at 0 hearts every card, lesson and review still works with unchanged XP (BLOCKER) and the caption `hearts.zero` shows; +1 per 5 Practice Good/Easy up to 5; reset to 5 at 00:00 Tashkent (6.3).
59. Streak: a day with one graded card counts; a missed Tashkent day resets to 0 and shows `streak.new`; Complete shows `reward.streak` at 3, 7, 30 and 100 days; a feed event is created only at 7, 30 and 100 (6.4).

Path and migration
60. Lessons carve per 5.1: a 19-word Lektion gives lessons of 8 and 11; a 3-word unit is one lesson; every session has at most 12 cards; English shows its level label.
61. Stars follow 90%/70%; Done nodes show `node.stars`, and `node.due` with a neutral outlined icon (no red) only when cards are due; in a grayscale screenshot the Done (check icon), Locked (lock icon) and Current (lesson number plus `node.start`) nodes are still told apart by their glyphs (5.1).
62. A card graded in a lesson does not appear due in Practice; Practice shows the same due count as the path (5.1).
63. A lesson with no cards shows the Current node disabled with `lesson.noCards` (5.2).
64. `SessionProgress` for a 10-card session with 2 Again answers keeps 10 segments; "Card n of 10" never exceeds 10; a re-queued card re-uses its segment (5.2).
65. Guest: path, lessons, Practice, XP, hearts work logged out with state in `localStorage`; Friends and Me show the gate; `/german` and `/english` keep their SEO metadata; `/learn` and `/app` return 308 to `/:course` (2.1, 3).
66. Guest sign-up: XP is recomputed server-side from the review log (a tampered client XP total is ignored); entries dated tomorrow are dropped; entries older than 14 days before today are dropped; a day above 300 XP is capped at 300; hearts reset to 5; local data deleted after confirmation (3).
67. Guest logs in to an existing account: server data is unchanged until `migrate.merge`; Merge dedupes by card + day and applies the same 14-day lookback; Skip deletes local data (3).
68. Existing-student backfill on a sample student whose cards hold 30 retained answers plus activity counts: XP equals the formula in section 3 (retained answers by first-grade rule, plus 5 XP per active card on days with counts only, each day capped at 300); known units' lessons are Done and unlocked; the first lesson of the next unit is Current.
69. Section 12 contains the record list (12.1), the feed-event decision "written at event time, 30-day retention" (12.2), the "friends practised today" rule (12.3) and the five numbered migration steps (12.4), and the migration files run in that order (12).

Screens and components
70. Mobile has exactly 4 tabs in the order Learn, Practice, Friends, Me; Lesson and Complete hide the tab bar (MAJOR) (2.2).
71. At >=1024px a left rail 88px wide; Friends has two columns, feed 620px and side column 320px sticky with a 32px gap (2.2).
72. The Friends tab badge equals the number of real pending incoming requests, shows "99+" above 99, is absent at 0, and its accessible name carries the exact number (2.2).
73. A script counting elements with a `--ink` background fill finds at most one per view: Learn (Start), Add (Search; Accept and Copy are outlined), Friend profile (Cheer), Friends 0-friends with no request (Add a friend; outlined while a request is waiting, 5.5), Complete (Continue) (5).
74. Complete friends row appears only for count >= 1 and excludes friends with Hide my activity on and friends I muted; names never listed (12.3).
75. Feed shows 20 items per page with `feed.loadMore`; max one item per friend per type per day; no event from before friendship start; an event 31 days old is not returned (5.5, 12.2).
76. Mute hides that friend's events from my feed only and does not notify them; Unmute restores them (5.9).
77. Undo with a fake clock: Decline, Cancel and Cheer stay undoable while the pointer is over or focus is inside the undo control; 30 s after the pointer and focus leave, Undo is gone and the action is final; Remove friend, Block and Reset link have no Undo (8.2).
78. Offline shows the `offline` banner and queues answers; leaving a lesson shows the sheet with `lesson.keep` and `lesson.leave`, and loses no graded answer (5.2).
79. The Add-a-friend prompt is dismissible with `prompt.notNow` and does not reappear for 14 days (5.3).
80. The QR sheet shows a 240px QR, black on a white tile with a 16px quiet zone, in light and dark theme, with the link text as caption (5.7).
81. The achievements grid lists the nine keys `ach.lesson`, `ach.streak3`, `ach.streak7`, `ach.streak30`, `ach.level5`, `ach.level10`, `ach.unit1`, `ach.friend1`, `ach.cards100`; locked ones show their requirement as text (5.8).
82. Settings defaults match 5.9 (find Everyone, hide off, league on, muted/blocked/declined empty with `list.empty`); `set.declined` lists a person with an active bar and `declined.allow` removes the bar (5.9, 6.5).

Copy and i18n
83. A script confirms every backticked key referenced in sections 2-10 and 12 exists in section 11 with both EN and UZ values (plural ids via `.one`/`.other`), and that no raw key renders in either UI language; each EN string is added to `src/lib/i18n-uz.ts` as the key and `src/lib/i18n.test.ts` passes (11).
84. No UZ value has a letter, hyphen or apostrophe directly after a placeholder (regex on `\}[\p{L}\-ʻʼ']`), and UZ uses `ʻ`/`ʼ`, never ASCII `'` inside Uzbek words (11).
85. Native-review flags in the section 11 header list exactly `cheer`, `seg.feed`, `aria.hearts`, `hearts.zero` (11).
86. Each privacy sentence matches its rule when checked by this lookup: `zero.body` says only accepted people see streak and XP (7.3) and that shared result cards are public (OQ1); `invite.privacy` says anyone with the link can send a request and the inviter chooses (7.5); `league.note` says only accepted friends are listed (5.6); `set.find.hint.all` says an exact username shows name and picture (7.3); `set.find.hint.none` says search misses and a guessed username still shows as taken (7.4); `set.hide.hint` names streak and feed as hidden and level, total XP and achievements as visible (7.3); `set.league.hint` says friends see weekly XP (7.3); `set.declined.hint` says declined people cannot ask again until allowed (6.5); `block.body` says no activity shown and requests do not arrive (7.2). A string that omits its listed claim fails.
87. A script over section 11 finds no emoji code point, at most one `!` per screen's strings, no sentence over 15 words in EN or UZ (this includes `username.locked`), and none of the words "lost", "failed" or "bad" in user-visible strings (5.12).

Visual and accessibility
88. New components have no `box-shadow`, `filter: blur`, `backdrop-filter`, gradient or text-shadow; sheets and menus use a 1px `--line-strong` border plus scrim; the legacy list in 8.1 (flashcard `.card`, `BottomSheet`, toast, `.today`) is unchanged and the toast has a 1px `--line-strong` border (8.1).
89. Every `--mark`-filled indicator has a 1px `--ink` border and a text value, and its text or glyph is #131a23 (`--on-mark`) in both themes: Current node number, level tile number, `cheered` label, active tab pill icon, XP pill text, `switch.on` label (9).
90. The unfilled `XpBar` and `SessionProgress` track has a 1px `--control-border` border and reaches 3:1 against `--bg` and `--surface` in both themes (9).
91. A contrast tool confirms in both themes: text 4.5:1 on each allowed surface per section 9 (`--ink-3`, `--flame-text` on `--bg`, `--surface-2`, `--surface-3`; `--ink-2` on `--surface-2` for disabled and locked text); `--on-mark` on `--mark` in light and dark; white on each `--av-0..7`; non-text 3:1 for `--control-border`, `--focus` and node borders; the primary label is `--ink-inv` on `--ink` (9, 10).
92. Buttons and sheets with only a `--line-strong` border carry a visible text label; every field, switch, checkbox and segmented control uses `--control-border` (8.4).
93. Computed style of `:focus-visible` on a filled primary and on a `--mark` control is `outline: 2px solid var(--focus)` with `outline-offset: 2px` in both themes; every interactive element measures at least 44x44 CSS px (10).
94. At 200% zoom and at 400% zoom (320 CSS px) there is no horizontal scroll (10).
95. `prefers-reduced-motion` disables node pulse, count-up, stagger, heart scale and celebration motion; values render in final state (8.4).
96. Every `EmptyState` has computed `text-align: left` and contains no emoji character, no `img` and no icon-in-circle element; every list that loads shows `Skeleton` elements while pending (8.3).
97. Path is an ordered list with the names in `node.aria.*`; locked nodes are `aria-disabled` and in tab order; `path.skip` moves focus to the Current node (10).
98. Links in running text have computed `text-decoration: underline`; Handle, XP and rank elements have `font-variant-numeric: tabular-nums` (4, 10).

Added in this round
99. Guest, first lesson: Complete shows `guest.savePrompt` with `guest.gate.create` and `prompt.notNow`; after Not now it is absent for 14 days (fake clock: present again on day 15) (3).
100. Tapping a Done node opens a sheet with `sheet.best`; the primary is `sheet.review` only when due > 0, otherwise `sheet.again`; focus is trapped and returns to the node on close (5.1).
101. The course chip opens a sheet titled `course.switch.title` listing every course; choosing one shows that course's own path; the XP in the top bar is the same total before and after (5.1).
102. States per 8.4 on Button, Search field, request and friend rows: hover sets background `--surface-2`; active applies `scale(.985)`; disabled has no `opacity` below 1 on any text, label colour `--ink-2`, and a written reason or label; loading keeps the button width and sets `aria-busy=true`; error shows `--again` text with `generic.retry` and `role=alert` (8.4).
103. Logged in, opening `/u/<own username>` (any letter case) answers 307 with `Location: /me` (5.8, 2.6).
104. On Lesson and Complete the first element in tab order is the Close button named `aria.close`, 44px (2.2).
105. Settings `set.declined`: heading and `set.declined.hint` text shown; a person with an active bar appears with name, `@username` and `declined.allow`; Allow removes the row and the bar; with none, `list.empty` shows (5.9).
106. 0 friends with an incoming request: the Received group appears above the zero block with name, avatar, `@username`, `request.accept` (outlined), `request.decline` and overflow; `zero.primary` is outlined, so no filled primary exists; after Accept the >= 1 friend layout shows with toast `friend.now` (5.5).
107. 0 friends with only a sent request: the zero block shows `zero.primary` filled, a Sent group below `zero.how` lists the request with `request.cancel` and no `@username`, and the badge is absent (5.5).
108. 0 friends, direct navigation to `/friends/league` and `/friends/people`: the page renders the zero block with no segments, no league and no list, and the URL is unchanged (5.5).
109. Proxy redirects: guest to `/u/anything` answers 307 to `/login` with no query; guest to `/friends`, `/me` answers 307 to `/login?next=<path>`; each response has an explicit status and no `next` ever contains a username (2.6).
110. `/invite/<valid>` and `/invite/<garbage>` return identical status 307, identical `Location: /invite` and identical `Set-Cookie` attributes (only the value differs), make no API call, and `/invite` renders the same neutral landing for both when logged out (2.6, 7.5).
111. Final response headers on `/u/*`, `/friends/*`, `/me/*`, `/invite` and `/invite/*` have `Referrer-Policy: no-referrer` (not the site-wide value), including on proxy redirect and 404 responses; a non-friend route such as `/german` still has `strict-origin-when-cross-origin` (2.5, 2.6).
112. `/u/<non-friend>` returns status 404 on the wire (`curl -I`) before any body is streamed, with the same body bytes as `/u/<unknown>` (5.8, 2.6).
113. XP pill and active tab pill match section 9: XP pill 32px high with `--mark` fill, 1px `--ink` border, `--on-mark` text; active tab pill 56x32px with `--mark` fill, 1px `--ink` border, `--on-mark` icon; inactive tabs have no pill (9).
114. Copy fixes: `streak.day` UZ has no character after `}` ; `set.hide.hint` contains "Level, total XP and achievements stay visible to friends"; `search.limit` contains "in an hour"; `username.locked` EN has at most 15 words; `league.last` appears nowhere in the spec or the code (11).
115. A display name equal to another user's `@username` is accepted and returns the same response as any other valid name; no response differs by whether that username exists (7.1).

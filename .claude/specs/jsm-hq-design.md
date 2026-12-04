# JSM HQ: UI/UX Spec

Status: design-first, no code yet. Author: ui-designer. Consumers: fullstack-dev (build), qa-reviewer (checklist in section 11).

---

## 1. Product intent

**Users:** one person, the owner. Single user, no roles, no payments, no multi-tenant.

**What it is:** the owner's workspace to see and steer a multi-agent engineering workflow. Team Lead (Claude, Engineering Manager) delegates to `ui-designer` (specs), `fullstack-dev` (code), `qa-reviewer` (audits). State lives in `.claude/PROJECT_STATE.md` and `.claude/specs/*`.

**Top 3 jobs to be done**

| # | Job | Success looks like |
|---|-----|--------------------|
| 1 | Decide: clear what is blocked on me (escalations, approvals, trade-offs) | Open app, first thing visible is the decision queue, resolved in under 3 interactions each |
| 2 | Know: what is being worked on, by whom, what QA found | Any task's owner, stage and latest QA verdict visible in one glance |
| 3 | Steer: give the Team Lead a goal or a correction | One persistent "Message Team Lead" entry, reachable from every view |

**Explicitly NOT**

- Not a code editor, IDE, terminal or diff viewer (links out to files by path:line only).
- Not a chat app. One composer to the Team Lead; no threads with subagents.
- Not a generic Kanban/Jira clone: no custom fields, swimlanes, sprints, estimates, assignees other than the three agents.
- Not analytics: no charts, velocity, burndown, KPI tiles.
- Not multi-user: no sharing, comments, mentions, roles.
- Not a flashcard app: it reuses tokens, not the Karteikasten look (no cards-with-shadow, no pill chips everywhere, no avatars colored per item).

---

## 2. Information architecture and navigation

### Primary nav (7 items, fixed order)

| Order | Label | Route | Badge |
|-------|-------|-------|-------|
| 1 | Today | `/` | count of open decisions (number, accent) |
| 2 | Board | `/board` | none |
| 3 | Agents | `/agents` | none (dot-less; running state shown inside view) |
| 4 | QA | `/qa` | count of FAIL reports not yet resolved (red text number) |
| 5 | Specs | `/specs` | none |
| 6 | Log | `/log` | none |
| 7 | Settings | `/settings` | none |

### Secondary nav
- Board: filter row (Stage is columns; filter by Agent, by Has-QA-FAIL, text search).
- QA: segmented filter All / FAIL / PASS; Specs: search + sort (Updated, Name); Log: segmented Decisions / Goals / QA notes / Architecture.
- Task detail, report detail, spec detail open in a **side panel** (desktop) or **full screen route** (mobile); each has its own URL (`/board/T-123`, `/qa/R-45`, `/specs/<slug>`).

### Global actions (top bar, right)
1. **Message Team Lead** (the single primary action of the app shell; solid accent button, label "Message Team Lead", shortcut `N`). Opens composer sheet (section 5.1).
2. Search / command palette trigger (ghost button, `/` or `Cmd+K`).
3. Sync indicator (text: "Synced 14:02" or "Stale since 13:10", button to refresh, `R`).

Per-view primary action rule: the view itself has **no** second filled button. In-view actions are secondary (outlined) or text links. Exception: a decision row's "Approve" is secondary-outlined until focused, see 6.

### Keyboard shortcuts

| Key | Action |
|-----|--------|
| `N` | Message Team Lead |
| `/` or `Cmd/Ctrl+K` | Search / command palette |
| `G` then `T/B/A/Q/S/L` | Go to Today/Board/Agents/QA/Specs/Log |
| `,` | Settings |
| `J` / `K` | Next / previous row or card in list |
| `Enter` | Open selected item in panel |
| `Esc` | Close panel / sheet / palette |
| `A` / `E` | On a focused decision: Approve / Escalate-or-comment |
| `R` | Refresh state |
| `?` | Shortcut help dialog |

Shortcuts are disabled while focus is in a text field. Single-key shortcuts can be turned off in Settings (WCAG 2.1.4).

### Mobile nav pattern
- Bottom tab bar, 5 slots: Today, Board, Agents, QA, More. "More" opens a sheet listing Specs, Log, Settings.
- Top bar on mobile: view title left, "Message Team Lead" as a 44px icon-plus-label button right (label hidden below 360px but `aria-label` kept; icon is functional: a compose pen).
- Panels become full-screen routes with a back button top-left.

---

## 3. Layout structure

### Breakpoints and grid

| Name | Width | Columns | Gutter | Margin | Shell |
|------|-------|---------|--------|--------|-------|
| Mobile | 0-639 | 4 | 16 | 16 | Top bar 56 + bottom tabs 56 (+ safe area) |
| Tablet | 640-1023 | 8 | 24 | 24 | Left rail 64 (icons + tiny labels) + content; panels overlay from right, 440 wide |
| Desktop | 1024-1439 | 12 | 24 | 32 | Left sidebar 232 + content; panel docks right 440 |
| Wide | 1440+ | 12 | 24 | 32 | Same; content max 1200, panel 480 |

- Page shell: sidebar (232) | main (fluid, max 1200 centered in remaining space, left-aligned content, not centered text) | optional detail panel (440/480).
- Top bar: 56 high, 1px bottom border. Holds page title (left), global actions (right).
- Reading text max width 68ch. Board columns min 260, max 340; four columns fill 12-col grid at 3 cols each on desktop.
- Panel behaviour: opening a panel never reflows the page behind on tablet (overlay + scrim `--scrim`); on desktop it docks and main content shrinks (Board columns scroll horizontally if under 4x260). One panel at a time. `Esc` and the close button close it; focus returns to the opener.
- Vertical rhythm: sections separated by 32 and a 1px rule; no card shadows anywhere.

---

## 4. Design tokens

### Spacing (4pt base)

| Token | px | Use |
|-------|----|-----|
| `--s-1` | 4 | icon-text gap, badge padding |
| `--s-2` | 8 | inline gaps, row inner vertical |
| `--s-3` | 12 | control padding, list row gap |
| `--s-4` | 16 | mobile margin, panel padding (mobile), section label gap |
| `--s-5` | 24 | gutter, panel padding (desktop), between blocks |
| `--s-6` | 32 | between sections, desktop margin |
| `--s-7` | 48 | page top spacing, large empty states |

Radius: 4 for inputs/buttons/rows, 0 for panels and table rules. No pill shapes except the count badge (999).

### Color tokens (neutral palette, one accent)

| Token | Light | Dark | Role |
|-------|-------|------|------|
| `--bg` | `#f6f5f2` | `#101113` | app background |
| `--surface` | `#ffffff` | `#17181b` | panels, rows, inputs |
| `--surface-2` | `#efeeea` | `#1e2024` | hover, table header, code |
| `--line` | `#dcdad4` | `#2b2d32` | 1px dividers/borders |
| `--line-strong` | `#b9b6ad` | `#43464d` | input borders, focus-neighbour |
| `--ink` | `#16181b` | `#ecece9` | primary text |
| `--ink-2` | `#474a50` | `#b3b5ba` | secondary text |
| `--ink-3` | `#62666e` | `#8e9097` | captions, meta (min 4.5:1 on surface and bg) |
| `--accent` | `#1f56b3` | `#8bb1ff` | primary button fill, links, focus ring, decision-needed marker, active nav indicator |
| `--accent-ink` | `#ffffff` | `#101113` | text on accent fill |
| `--scrim` | `rgba(12,16,22,.45)` | `rgba(0,0,0,.6)` | panel overlay |

Accent is reused from the existing `--focus`/`--easy` (`#1f56b3`, `#8bb1ff`) so the product family stays coherent. It is a flat color: no gradients, no glow.

### Status colors (only for verdict and severity; never for decoration)

| Token | Light | Dark | Used for |
|-------|-------|------|----------|
| `--fail` | `#b3261e` | `#ff9288` | FAIL verdict, Blocker, High severity |
| `--fail-soft` | `#fbe5e2` | `rgba(255,146,136,.15)` | FAIL row background strip only |
| `--pass` | `#146c3e` | `#66d698` | PASS verdict |
| `--pass-soft` | `#dff1e6` | `rgba(102,214,152,.15)` | PASS strip only |
| `--warn` | `#8a5300` | `#f2b85c` | Medium severity |
| Low / Info | `--ink-3` | `--ink-3` | Low severity: neutral, no color |

Rule: status is always text + color (e.g. "FAIL", "High"), never color alone. Task stage and agent identity use NO color (neutral text, position and label carry meaning).

### Typography (reuse repo fonts)

| Token | Family | Source |
|-------|--------|--------|
| `--font-display` | Literata, Georgia, serif | titles, section headings |
| `--font-ui` | Atkinson Hyperlegible, system-ui | body, controls |
| `--font-mono` | Atkinson Mono, ui-monospace | IDs, file:line, counts, timestamps |

| Role | Font | Size/line | Weight | Notes |
|------|------|-----------|--------|-------|
| Page title | display | 28/32 desktop, 24/28 mobile | 700 | letter-spacing -0.01em |
| Section heading | display | 20/26 | 700 | |
| Item title (task, spec) | ui | 16/22 | 700 | |
| Body | ui | 15/22 | 400 | |
| Label / control | ui | 14/20 | 700 | buttons, nav |
| Caption / meta | ui | 13/18 | 400 | `--ink-3` |
| Mono data | mono | 13/18 | 400 | tabular-nums; IDs, `src/x.ts:42`, times |
| Overline | ui | 12/16 | 700 | uppercase, +0.06em; column headers only |

Minimum text size 12 (overline only); body never below 15 on mobile.

### Borders, elevation
- All separation is a 1px `--line`. Inputs 1px `--line-strong`.
- No shadows, except none. Overlays (command palette, mobile sheet) use 1px `--line-strong` plus scrim.

### Motion
- Durations: 120ms (hover/press color), 180ms (panel slide 16px + fade), ease-out. Nothing loops except the skeleton.
- Skeleton: static `--surface-2` blocks with a 1.2s opacity pulse 1 to .6.
- `prefers-reduced-motion: reduce`: no slide, no pulse (static skeleton), instant state changes.
- No celebratory animations, no auto-scrolling, no count-up numbers.

---

## 5. Core views

Common state set for every view: **loading** (skeleton in the shape of the content, 3 rows/cards, `aria-busy`), **empty** (copy below), **error** (inline banner at top of content, 1px `--fail` left border 3px, retry text button), **stale** (banner "Showing data from 13:10. Refresh" in `--surface-2`, not red).

### 5.1 Message Team Lead (global composer, sheet)
Desktop: modal dialog 560 wide, right-aligned under the top bar; mobile: full-height sheet.
- Fields: "What do you want done?" textarea (min 4 rows, max 4000 chars, counter at 3500+), optional "Type" radio: Goal / Correction / Question (default Goal), optional "Related to" (task or spec picker).
- Actions: **Send to Team Lead** (primary, `Cmd/Ctrl+Enter`), Cancel (text).
- States: disabled send while empty; sending shows "Sending..." and disables fields; failure keeps text and shows error (section 7).

### 5.2 (a) Today (Overview)
Order is fixed; decisions first.

| Zone | Content | Layout (desktop) |
|------|---------|------------------|
| 1. Needs your decision | list of decision rows (max 5 shown, "See all N" link) | cols 1-12; rows separated by 1px rules |
| 2. In progress now | one row per In Progress task: ID, title, agent, elapsed | cols 1-7 |
| 3. Latest QA | last 3 reports: verdict, task, counts by severity, time | cols 8-12 |
| 4. Since you were last here | collapsed list of changes since last visit (see flow 5.6) | cols 1-12, collapsed by default unless away over 24h |

Decision row: overline type (Escalation / Approval / Trade-off), title (16 bold), one-line summary (ink-2, max 2 lines), asked-by agent + age (caption), actions: **Approve** and **Escalate / Reply** as outlined buttons, "Open" text link. Accent 3px left rule marks undecided. Mobile: actions stack full width, 44 high.
States: hover row `--surface-2`; focus ring on row and each button; active button `--surface-2` + 1px inset darker line; disabled (during submit) 50% ink, `aria-disabled`; loading skeleton 3 rows; empty (below); error per row ("Couldn't save your decision").

### 5.3 (b) Task Board
- 4 columns: Todo, In Progress, In QA, Done. Column header: overline label + mono count. Done shows last 10, link "Show all".
- Task card (row-like, 1px border, no shadow, 12 padding): mono ID, title (16 bold, max 2 lines), meta line: agent name, spec link icon-less text "spec", QA badge (PASS / FAIL text, only if exists).
- Filters: Agent select, "Has FAIL" toggle, search.
- Moving between stages is done by the Team Lead (source of truth is PROJECT_STATE). Owner can only: Open, change priority via "Reorder" (up/down buttons in detail, keyboard accessible), Block/Unblock with a reason. No drag-and-drop in v1 (so keyboard parity is trivial).
- Mobile: columns become a segmented control (4 tabs with counts) showing one column list at a time.
- **Task detail panel**: title (display 24), meta table (ID, stage, agent, created, updated), Goal link, Spec link, acceptance items as checklist (read-only), timeline (stage changes, reports, each 1 line with mono time), QA reports list, "Open decisions" if any.
- Empty column copy: "Nothing in {Stage}." Whole-board empty below.

### 5.4 (c) Agents
Four rows (Team Lead pinned first, then the three), a table on desktop, stacked blocks on mobile.

| Column | Content |
|--------|---------|
| Agent | name (bold), role in one line: "Engineering Manager, delegates and reports", "Writes specs", "Writes code", "Audits and issues PASS/FAIL" |
| Status | text: Working / Idle / Waiting on you (accent) / Unknown |
| Current task | ID + title link, or "None" |
| Last report | one line summary, relative time, link "Read full report" opens panel with the full report text in body style, max 68ch |

No avatars. State is never colored except "Waiting on you" (accent text). Empty: not applicable except last report: "No report yet."

### 5.5 (d) QA Reports
- List (left, cols 1-5) + detail (right, cols 6-12 on desktop; panel/route elsewhere).
- List row: verdict (text PASS/FAIL with status color), task ID + title, counts "2 High, 1 Medium, 3 Low" (mono), date. Filter segmented All/FAIL/PASS, task filter.
- Detail: verdict as page-level label with big display type (28, status color text + word, no icon bubble); summary; **Findings table** sorted by severity: Severity | Finding | `file:line` (mono, copy button, `aria-label="Copy src/x.ts:42"`) | Status (Open / Fixed in re-QA). Group header counts. 
- **History** tab: chronological runs per task: Run 1 FAIL, Run 2 FAIL, Run 3 PASS, each with finding delta ("3 fixed, 1 new").
- Primary action: none in this view (QA is read-only). Secondary: "Send back to Team Lead" (outlined) to comment on a finding.
- Empty (no findings on a PASS): "No findings. Verdict PASS."

### 5.6 (e) Specs library
- Table/list: Name (title + mono file `jsm-hq-design.md`), Task links, Updated, Status (Draft / Approved / Superseded, neutral text).
- Detail: rendered markdown, left outline (TOC, desktop only), reading width 68ch, tables scroll horizontally in own container. Header actions: "Approve spec" (only if Draft; outlined, never the app primary), "Hand off to fullstack-dev" (appears only after Approved, see flow 6.2).
- Search filters by name and content.

### 5.7 (f) Decisions and project log
Segmented: Decisions | Goals | QA notes | Architecture. Each is a reverse-chronological list parsed from the matching PROJECT_STATE section.
- Decisions: date (mono), title, outcome (Approved / Rejected / Escalated / Superseded), who decided (You / Team Lead), rationale (max 3 lines, expand).
- Read-only. Link "Open source section" shows the raw markdown block.
- Date grouping with sticky month headers (overline).

### 5.8 (g) Settings
Single column, max 640. Sections divided by 1px rules, no cards.

| Section | Controls |
|---------|----------|
| Appearance | Theme: System / Light / Dark (radio); reduce motion: follows OS (info text) |
| Keyboard | Single-key shortcuts on/off |
| Notifications | "Notify me when a decision is needed" (checkbox; delivery channel is an open question) |
| Data source | Read-only: shows current source ("PROJECT_STATE.md in repo") and last sync time; "Refresh now" |
| About | version, link to shortcuts help |

Save: immediate per control, with inline "Saved" caption for 2s (aria-live polite). No Save button.

---

## 6. User flows

### 6.1 Give a new goal to the Team Lead
1. Any view: `N` or top-bar button. 2. Type goal, Type=Goal, Send. 3. Sheet closes; toast-less confirmation: Today shows a row under "In progress now": "Goal received, Team Lead is planning" (state Pending until the Team Lead acknowledges).
4. Team Lead creates Todo tasks; they appear on Board; if scope is ambiguous a Decision row appears on Today ("Team Lead asks: ...").
- Failure: send fails -> text preserved, error banner in sheet with "Try again"; no acknowledgement in 60s -> row shows "Not yet acknowledged" with "Resend" text link. Empty text -> Send disabled with hint "Write at least 10 characters."

### 6.2 Spec to build handoff
1. ui-designer delivers spec -> appears in Specs as Draft, Today shows Approval decision "Spec ready: {name}".
2. Owner opens spec, reads, taps **Approve spec** (or Escalate/Reply with changes).
3. Approved -> task moves Todo to In Progress with fullstack-dev; spec shows "Handed to fullstack-dev, {time}".
- Failure: owner requests changes -> status Draft (revision requested), ui-designer row in Agents shows Working; approval conflict (spec updated after you opened it) -> banner "This spec changed since you opened it. Reload to review." and Approve disabled until reload.

### 6.3 QA FAIL -> fix -> re-QA
1. qa-reviewer issues FAIL. QA badge increments, Board card shows "FAIL", task moves to In Progress (fix) automatically via Team Lead; Today lists it only if a decision is needed (e.g. a High finding disputed).
2. fullstack-dev fixes; task goes to In QA; qa-reviewer re-runs; new run appears in History with delta.
3. PASS -> task Done.
- Failure: 3 consecutive FAILs on the same task -> auto-created Escalation decision "Task {ID} failed QA 3 times" with options Approve scope change / Reply with guidance. Finding disputed -> owner uses "Send back to Team Lead" with the finding attached.

### 6.4 Approve or escalate a trade-off
1. Decision row: title, 2 options (A/B) with one-line consequence each (cost, risk), Team Lead recommendation labelled "Recommended".
2. Owner picks **Approve** (accepts recommendation) or **Escalate / Reply** (free text, answer returned to the Team Lead).
3. Row collapses to "Decided: Approved, 14:02. Undo" for 10 s then moves to Log > Decisions.
- Failure: save fails -> row stays open with error "Couldn't save your decision. Nothing was changed."; Undo window lapsed -> reopen via Log (creates a new decision, not an edit).

### 6.5 Resume after a long break
1. Open app; if last visit over 24h, Today expands "Since you were last here" with a count-sorted list: decisions waiting (with age, oldest first), tasks completed, QA verdicts, new specs.
2. "Mark all as seen" text button collapses it. Decisions older than 3 days show age in `--warn`? No: age is plain text "5 days" in `--ink`, bold. 
- Failure: state source unreachable -> stale banner with the last synced time, read-only mode (decision buttons disabled with explanation "Reconnect to decide").

---

## 7. Copy (exact)

### Empty states (title in display 20, one sentence in ink-2, optional text action; left-aligned, no icon)

| Where | Title | Body | Action |
|-------|-------|------|--------|
| Today decisions | "Nothing needs you." | "The team has no open decisions. New ones appear here first." | none |
| Today in progress | "No tasks in progress." | "Message the Team Lead to start something." | "Message Team Lead" (text link) |
| Today latest QA | "No QA reports yet." | "Reports appear here after a task reaches QA." | none |
| Board (all empty) | "The board is empty." | "Give the Team Lead a goal and tasks will appear here." | "Message Team Lead" |
| Board column | "Nothing in {Stage}." | none | none |
| Board filter no match | "No tasks match these filters." | none | "Clear filters" |
| Agents last report | "No report yet." | none | none |
| QA list | "No QA reports yet." | "The qa-reviewer's verdicts will be listed here." | none |
| QA findings (PASS) | "No findings." | "Verdict PASS." | none |
| Specs | "No specs yet." | "Specs written by ui-designer are listed here." | none |
| Log section | "Nothing logged yet." | "Entries come from PROJECT_STATE.md." | none |
| Search | "No results for "{query}"." | "Check the spelling or try a shorter term." | none |

### Error states (banner or inline; plain, says what happened and what is safe)

| Where | Copy | Action |
|-------|------|--------|
| Load failed (view) | "Couldn't load {view}. Your data is unchanged." | "Try again" |
| Source unreachable | "Can't reach the project state. Showing data from {time}." | "Refresh" |
| Parse error | "PROJECT_STATE.md couldn't be read: {section} is malformed. Other sections are shown." | "Open source section" |
| Send to Team Lead failed | "Your message wasn't sent. Your text is still here." | "Try again" |
| Decision save failed | "Couldn't save your decision. Nothing was changed." | "Try again" |
| Spec changed | "This spec changed since you opened it. Reload to review." | "Reload spec" |
| Not found | "That item doesn't exist or was removed." | "Back to {parent}" |
| Copy failed | "Couldn't copy. Select the text instead." | none |
| Unacknowledged goal | "Not yet acknowledged by the Team Lead." | "Resend" |

Loading copy: skeleton only; screen reader text "Loading {view}".

---

## 8. Component hierarchy

```
AppShell
├─ SkipLink
├─ SideNav (desktop/tablet) | BottomTabs (mobile)
│  └─ NavItem
├─ TopBar
│  ├─ PageTitle
│  ├─ SyncStatus
│  ├─ SearchTrigger
│  └─ ComposeButton  (the single primary action)
├─ Main (router outlet)
│  ├─ TodayView: DecisionList > DecisionRow; ActiveTaskList > TaskRow; LatestQa > QaSummaryRow; SinceLastVisit
│  ├─ BoardView: FilterBar > (Select, Toggle, SearchField); Column > TaskCard; MobileStageTabs
│  ├─ AgentsView: AgentRow > (StatusText, TaskLink, ReportSnippet)
│  ├─ QaView: QaList > QaRow; QaDetail > (VerdictHeader, FindingsTable > FindingRow > FileRef, HistoryList)
│  ├─ SpecsView: SpecList > SpecRow; SpecReader > (Outline, Markdown)
│  ├─ LogView: SegmentedControl; LogEntry
│  └─ SettingsView: SettingSection > (RadioGroup, Checkbox, ReadOnlyField)
├─ DetailPanel (task | report | spec) > PanelHeader, PanelBody, CloseButton
├─ ComposerSheet
├─ CommandPalette
├─ ShortcutHelp (dialog)
└─ StateBanner (error / stale), EmptyState, Skeleton
```

### Component data and purpose

| Component | Purpose | Props / data |
|-----------|---------|--------------|
| `NavItem` | route link | `label, href, badge?: number, active` |
| `SyncStatus` | data freshness + refresh | `lastSyncedAt, status: ok/stale/error/syncing` |
| `ComposeButton` | open composer | none (global) |
| `DecisionRow` | one pending decision | `id, kind: escalation/approval/tradeoff, title, summary, askedBy: AgentId, createdAt, options?: {id,label,consequence,recommended}[], status: open/saving/decided/error` |
| `TaskRow` | compact task line | `id, title, agent, stage, startedAt` |
| `TaskCard` | board item | `id, title, agent, stage, specSlug?, qaVerdict?: PASS/FAIL, blocked?: boolean` |
| `QaSummaryRow` | report list line | `id, taskId, taskTitle, verdict, counts: {blocker,high,medium,low}, createdAt` |
| `FindingRow` | one finding | `severity, text, file, line, status: open/fixed` |
| `FileRef` | mono path:line + copy | `file, line` |
| `AgentRow` | agent summary | `agentId, role, status, currentTask?, lastReport?: {summary, at, id}` |
| `SpecRow` | spec list line | `slug, title, status, updatedAt, taskIds[]` |
| `LogEntry` | log item | `date, title, outcome?, decidedBy?, body` |
| `SegmentedControl` | switch sibling views | `options[], value` (radiogroup semantics) |
| `Button` | action | `variant: primary/secondary/text, loading, disabled` |
| `StateBanner` | error/stale | `tone: error/stale, message, actionLabel` |
| `EmptyState` | zero data | `title, body?, action?` |
| `Skeleton` | loading | `shape: row/card/block, count` |

### State matrix (every interactive atom/component)

| State | Visual rule |
|-------|-------------|
| Default | `--surface` bg, 1px `--line` border (rows: bottom rule only), ink text |
| Hover | bg `--surface-2`, 120ms; links underline; cursor pointer |
| Focus-visible | 2px `--accent` outline, 2px offset, never removed; inside panels offset 0 with inset ring |
| Active (pressed) | bg `--surface-2` darker by using `--line` as bg; no scale/translate; primary: fill at 85% darker |
| Disabled | 45% opacity text, no hover, `aria-disabled="true"` (stays focusable if it has an explanation tooltip text visible) |
| Loading | skeleton blocks for data; buttons show "Sending..." text and `aria-busy`, width unchanged |
| Empty | EmptyState per copy section |
| Error | StateBanner or inline line below the control with `--fail` text + `aria-describedby` |
| Selected | 3px `--accent` left rule or filled segmented option with `--ink` bg and `--surface` text |

Primary button: fill `--accent`, text `--accent-ink`, 44 high, 16 horizontal padding, radius 4. Secondary: transparent, 1px `--line-strong`, ink text. Text button: accent text, underline on hover.

---

## 9. Accessibility and responsive behaviour

- Contrast (AA): body ink on surface at least 12:1; `--ink-3` at least 4.5:1 on `--surface` and `--bg` in both themes; accent `#1f56b3` on white 7:1 and white on accent 7:1; dark accent `#8bb1ff` on `#17181b` at least 8:1. Status colors checked at 4.5:1 on their soft strip and on surface. QA to verify with a tool.
- Touch targets: min 44x44 for all buttons, nav items, tabs, row actions, copy buttons (hit area may exceed visual size).
- Focus order: skip link, top bar (compose last in DOM order but visually right; DOM order = title, search, sync, compose), nav, main content in visual reading order, panel when open (focus moves to panel heading; trapped in dialogs and sheets; returns to opener on close). On desktop, nav comes before main in DOM.
- Landmarks: `header`, `nav aria-label="Primary"`, `main`, `aside aria-label="Details"` for the panel. One `h1` per view.
- Board: columns are `section` with `aria-labelledby`; cards are links; counts read as "In QA, 2 tasks".
- Verdicts and severities are text, with a visible word; `FileRef` buttons carry full `aria-label`.
- Live regions: sync status and "Saved" use `aria-live="polite"`; errors use `role="alert"`.
- Skeleton regions `aria-busy="true"` with hidden "Loading {view}" text.
- Reduced motion, theme follows `prefers-color-scheme` with manual override; zoom to 200% and 400% reflow without horizontal scroll (except tables and board on desktop in their own scroll container, keyboard-focusable).
- Language `lang="en"`.

| Aspect | Mobile 0-639 | Tablet 640-1023 | Desktop 1024+ |
|--------|--------------|------------------|----------------|
| Nav | bottom tabs (5) | left rail 64 | sidebar 232 |
| Today | single column, decisions stacked | 2 cols for zones 2-3 | zones 2-3 side by side (7/5) |
| Board | stage tabs, one list | 2 columns visible, horizontal scroll | 4 columns |
| Agents | stacked blocks | table | table |
| QA | list then detail route | list + overlay panel | list + docked detail |
| Panels | full-screen route | overlay 440 | docked 440/480 |
| Composer | full-height sheet | modal 560 | modal 560 |

---

## 10. Data and platform notes

- The same UI model is used whichever the source: `Goal, Task, Agent, Report, QaRun, Finding, Decision, Spec`.
- Parsing PROJECT_STATE.md gives Goals, Tasks (4 stages), Decisions, QA notes. IDs not present in markdown (e.g. task IDs, finding IDs) are derived, see open questions.
- Owner-initiated writes (decisions, messages, Block/Unblock, reorder) must be delivered to the Team Lead; method undecided.

---

## 11. Acceptance checklist (qa-reviewer)

Tokens and style
1. All colors come from the tokens in section 4; light and dark hex values match exactly.
2. No gradients, glow, blur/backdrop-filter, or box-shadow anywhere (grep for `gradient`, `blur`, `box-shadow`).
3. Separation uses 1px borders; radius is 4 (or 999 only on the count badge).
4. Status colors appear only on PASS/FAIL words, severity labels, and the FAIL/PASS strips; stages and agents are uncolored.
5. Exactly one filled accent button exists in the shell ("Message Team Lead"); no view adds a second filled primary.
6. Fonts are Literata (titles), Atkinson Hyperlegible (UI), Atkinson Mono (IDs, file:line, times); sizes match the type table.
7. No emoji and no decorative icons; every icon has a function and an accessible name.

Navigation and layout
8. Primary nav items, order, routes and badges match section 2.
9. Shortcuts in section 2 work and are disabled in text inputs; single-key shortcuts can be turned off in Settings.
10. Breakpoints 640 / 1024 / 1440 behave per section 3 and the responsive table.
11. Mobile shows bottom tabs (Today, Board, Agents, QA, More) with panels as full-screen routes with a back button.
12. Panel opens on Enter, closes on Esc and close button, focus returns to the opener; only one panel at a time.
13. Detail items have deep-linkable URLs (`/board/T-123`, `/qa/R-45`, `/specs/<slug>`).

Views
14. Today lists decisions first, then In progress, Latest QA, Since last visit, in that order.
15. Decision rows show kind, title, summary, asker, age, and Approve / Escalate-Reply actions with 3px accent left rule while open.
16. Board has exactly 4 columns (Todo, In Progress, In QA, Done) with counts; mobile uses stage tabs; no drag-and-drop.
17. Task detail shows meta, spec link, acceptance checklist (read-only), timeline, QA reports.
18. Agents shows Team Lead + 3 agents with role, status text, current task, last report; no avatars.
19. QA detail shows verdict as text, findings sorted by severity with `file:line` in mono and a working copy button; History shows runs with finding delta.
20. Specs library shows status and renders markdown at max 68ch; Approve visible only for Draft; Hand off visible only after Approved.
21. Log has 4 segments (Decisions, Goals, QA notes, Architecture), reverse-chronological.
22. Settings controls save immediately with "Saved" announced politely; Data source is read-only.

Flows
23. New goal: send, pending acknowledgement row, and failure keeps text and shows exact error copy.
24. Spec handoff: approve moves the task to In Progress; stale-spec conflict disables Approve with the exact banner.
25. QA loop: FAIL badge on board card; History shows runs; 3rd consecutive FAIL creates an Escalation decision.
26. Decision: Approve/Escalate saves, shows "Decided" with 10s Undo, then moves to Log; save failure message matches the copy table.
27. Resume: after over 24h away, "Since you were last here" is expanded; unreachable source shows stale banner and disables decision buttons.

States and copy
28. Every component in the state matrix has default, hover, focus-visible, active, disabled, loading, empty, error as applicable and visible.
29. All empty and error copy matches section 7 character for character.
30. Skeletons match content shape and are static under `prefers-reduced-motion`.

Accessibility
31. Text contrast at least 4.5:1 (3:1 for 20px+ bold) in light and dark; focus ring at least 3:1.
32. Every interactive element has a 44x44 minimum hit area.
33. Focus is visible on every element; DOM order matches visual order; dialogs trap and restore focus.
34. Landmarks and one `h1` per view; skip link is first focusable element.
35. Status never relies on color alone; errors use `role="alert"`, sync/saved use `aria-live="polite"`.
36. UI reflows at 400% zoom; `prefers-reduced-motion` and `prefers-color-scheme` are honored.

---

## 12. Open questions and assumptions

| # | Item | Assumption in this spec |
|---|------|-------------------------|
| 1 | Platform | Responsive web app (Next.js 16 + React 19, matching repo); native/desktop shell undecided. Read `node_modules/next/dist/docs/` before building (AGENTS.md). |
| 2 | Data source | Undecided: read `.claude/PROJECT_STATE.md` and `.claude/specs/*` directly vs a database that mirrors them. UI assumes a Sync model with `lastSyncedAt` either way. |
| 3 | Write path | How owner decisions and messages reach the Team Lead (file append, API, queue) is undecided. UI assumes an acknowledgement signal exists; otherwise "Not yet acknowledged" shows forever. |
| 4 | Live agent status | Whether "Working / Idle" can be known (no agent runtime API assumed). Fallback: derive from In Progress tasks, else show "Unknown". |
| 5 | IDs | PROJECT_STATE has no formal task/finding IDs; assume the Team Lead adds `T-n` and QA adds `R-n`. |
| 6 | Structured decisions | Options/consequence/recommended need a convention in PROJECT_STATE (proposal: a fenced block per decision). Without it, decisions show title and body only. |
| 7 | QA parsing | Severity vocabulary assumed Blocker/High/Medium/Low and `file:line` format; confirm with qa-reviewer's output. |
| 8 | Auth | Single owner; local-only or a single secret/login is assumed; no accounts. |
| 9 | Notifications | Channel (browser push, email) undecided; Settings checkbox is a placeholder until decided. |
| 10 | Theme | Neutral palette is warmer than the flashcard app deliberately; accent is shared. Confirm whether the owner wants the same bluish neutrals. |
| 11 | Undo window | 10s chosen arbitrarily; adjust once write path latency is known. |

# LumiGap Project Workspace Visual Specification (`docs/design/PROJECT.md`)

> Module visual specification for LumiGap's **Project Workspace** (`/projects`, `/projects/:id?*`). Read [`DESIGN.md`](../../DESIGN.md) first for global brand tokens, accessibility, and governance. For human messaging surfaces inside projects, continue following [`CHAT.md`](CHAT.md) (Modern Hybrid Messaging).

---

## 1. Design Direction & Philosophy

LumiGap's Project Workspace adopts a **Minimal Productivity** aesthetic inspired by **Linear's March 12, 2026 UI Refresh** (see [`references/linear/README.md`](references/linear/README.md)), tailored for sustained academic research collaboration:

- **Structure should be felt, not seen:** Rely on typography, alignment, whitespace, and subtle surface contrast rather than wrapping every group in bordered cards or heavy shadows.
- **Content deserves more attention than chrome:** Global navigation, project sidebar, breadcrumbs, and toolbars recede visually so literature, evidence, research gaps, tasks, and manuscripts take center stage.
- **Consistency over decoration:** Every project tab shares the same neutral surfaces, typography scale, `6px–8px` control geometry, and `34px–36px` toolbar baseline. Zero decorative gradients, zero radial ambient blurs, zero glowing status dots.
- **Density without clutter:** Use horizontal and vertical space deliberately while keeping body text readable (`14px`) and Vietnamese diacritics cleanly rendered.

---

## 2. Scope

Applies to presentation and layout across all Project Workspace views:

- **Project List / Directory:** `/projects` (`ProjectsListPage`, `project-directory.css`)
- **Project Shell & Navigation:** `ProjectsWorkspacePage`, `ProjectDetailPage`, `ProjectSectionNav`, `AppSingleSidebar` (research mode), `project-browser.css`, `workspace-coordination.css`
- **Project Overview:** `WorkspaceOverviewPanel`, `WorkspaceOverviewWidgets`
- **Research Library & Screening:** `ResearchLiterature`, `ProjectLiteratureWorkspace`, `CollaborativeLibrary`, `project-literature.css`, `collaborative-library.css`, `project-research.css`
- **Research Gap Workspace:** `ProjectResearchWorkspace`, `ProjectGapDiscovery`, `ProjectGapResults`, `project-gap-discovery.css`
- **Task Board & Task List:** `WorkspaceTasksPanel`, `WorkspaceTaskBoard`, `research-tasks.css`
- **Members & Settings:** `ProjectTeamSettings`, `ProjectMembersTab`, `ProjectSettingsForm`, `ProjectSecurityPanel`, `ProjectLifecycleSection`
- **Guidance, Reviews, Manuscripts List & Academic Integrity:** Visual harmonization of typography, surfaces, dividers, tabs, and controls inside `mentor-access.css`, `mentor-research-guidance.css`, `project-contributions.css`, `research-plan.css`, and `manuscripts-panel` without altering academic workflows, rubrics, or focused editor/review shells.
- **Team Chat & Mentor Chat:** Use the shared [Modern Hybrid Messaging patterns](CHAT.md) within the Project Workspace shell.

**Strict boundary:** Visual changes only — never alter backend APIs, routes, permissions, query keys, mutation payloads, validation rules, or academic lifecycles.

---

## 3. Color & Surface Hierarchy

Scoped to `.projects-app-shell` / `.project-workspace` / `.projects-page` while keeping LumiGap's brand blue (`--primary`: `#2f6bd8` light / `#70a5ff` dark) strictly for primary actions, links, and focus rings.

| Surface Role | Scoped Variable | Light Value | Dark Value | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Main Content** | `--pw-content` | `#FFFFFF` (`0 0% 100%`) | `#191A1D` (`225 7% 11%`) | Primary working canvas (`project-browser-panel`, reading surfaces, tables, flat forms) |
| **Sidebar / Recessed** | `--pw-sidebar` | `#F7F7F8` (`240 6% 97%`) | `#141517` (`220 7% 8.5%`) | Global Navigation Rail, Project Navigation Sidebar, top bar, Kanban column tracks, subtle secondary wells |
| **Hover / Active Row** | `--pw-hover` | `#EEEEEF` (`240 4% 93%`) | `#25262A` (`228 6% 15.5%`) | Sidebar hover/selected item, table row hover, subtle control fill |
| **Selected Surface** | `--pw-selected` | `#EAEAEB` (`240 4% 92%`) | `#282A2F` (`223 8% 17%`) | Active sidebar row, active segmented control pill |
| **Hairline Border** | `--pw-border` | `#E5E5E7` (`240 5% 90%`) | `#303136` (`230 6% 20%`) | Pane dividers, section hairlines, card/input borders |
| **Strong Border** | `--pw-border-strong` | `#D4D4D8` (`240 5% 84%`) | `#3F4147` (`225 6% 26%`) | Control hover borders, focused input rims |
| **Primary Text** | `--pw-text` | `#252529` (`240 5% 15%`) | `#EEEEEF` (`240 4% 93%`) | Page titles, active nav labels, primary data |
| **Secondary / Muted** | `--pw-muted` | `#66666E` (`240 4% 42%`) | `#9496A1` (`231 6% 61%`) | Inactive nav items, section labels, metadata, timestamps |

**Surface inversion rule:** Main Content is always the cleanest, highest-priority plane (`#FFFFFF` light / `#191A1D` dark), while sidebars recede slightly (`#F7F7F8` light / `#141517` dark).

---

## 4. Typography

Inherits LumiGap's self-hosted fonts (`Inter`, `Inter Tight`, `Geist Mono`) — no new font dependencies.

| Role | Size | Weight | Line Height | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Page title** | `24px` (`1.5rem`) | `600` (`font-display`) | `1.25` (`-0.02em`) | Flat on canvas; never wrapped in a hero card |
| **Section heading** | `14px–16px` | `600` | `1.35` | Clean, scannable, optional muted subtitle |
| **Body & reading** | `14px` | `400` | `1.55` | Constrain prose to `65ch–72ch` |
| **Sidebar item** | `13.5px` | `500` (active `600`) | `1.35` | Single-line truncate with tooltip when collapsed |
| **Sidebar section label** | `11px` | `500` | `1.3` | Quiet muted text; no heavy uppercase boxes |
| **Buttons & controls** | `13px–13.5px` | `500` | `1.2` | Consistent baseline across toolbars |
| **Table content** | `13.5px` | `400–500` | `1.45` | `tabular-nums` for counts, dates, years |
| **Metadata / caption** | `12px` | `400–500` | `1.4` | Muted text, `tabular-nums` |
| **Icons** | `15px–17px` | `strokeWidth 1.75` | — | Uniform muted color unless semantically active |

---

## 5. Spacing & Geometry

- **Component gap:** `4px–8px`
- **Related controls:** `8px–12px`
- **Toolbar padding:** `10px–14px` vertical rhythm, control height `32px–36px`
- **Page padding:** `16px` mobile / `20px–24px` desktop (`padding: 18px 24px 36px`)
- **Section spacing:** `24px–28px`
- **Card / well padding:** `12px–16px`
- **Border radius:** `6px` for small controls/pills/chips, `8px` for buttons, inputs, sidebar rows, task cards, and panels (`10px–12px` max for Kanban columns and dialogs). Retire legacy `18px–22px` corners.

---

## 6. Project Shell & Navigation

Architecture remains strictly **Global Navigation Rail | Project Navigation | Main Content**:

- **Global Navigation Rail:** `60px` collapsed icon rail (`--app-sidebar-rail`), recessed `--pw-sidebar` surface, clean `1px` right hairline, no `backdrop-filter: blur(12px)` haze inside `.projects-app-shell`.
- **Project Navigation Sidebar:** `236px` desktop (`220px` at `900px–1279px`, collapses cleanly to `0px` with inline reopen button in `.project-detail-topbar`).
  - Neutral `--pw-sidebar` background flush beside the Global Rail.
  - Project Switcher sits compactly at the top (`min-height: 40px`, `8px` radius, neutral icon box without saturated tint).
  - Navigation rows: `32px–34px` height, `6px` radius, muted inactive text/icons, **neutral selected surface** (`--pw-selected` + `--pw-text` + crisp icon) instead of loud blue fills.
  - Count chips: quiet `tabular-nums` muted text/subtle pill (`11px`).
  - Section labels: quiet `11px` muted labels with clean top spacing instead of heavy border dividers between every group.
- **Topbar (Location Bar):** Compact single-row `.project-detail-topbar` (`min-height: 36px`) holding optional Sidebar Reopen button, `WorkspaceBreadcrumb`, and `QuickChatTrigger` on the right.

---

## 7. Page Headers & Toolbars

- **Flat headers:** Page titles sit directly on the `--pw-content` canvas (`24px`, `font-weight: 600`), accompanied by at most one concise subtitle line and a right-aligned primary action (`height: 34px–36px`, `border-radius: 7px`, flat `--primary` fill with zero sheen or heavy colored glow).
- **Compact view bars:** View switches (`Bảng | Danh sách`, library views, sub-tabs) use compact segmented tracks (`height: 32px–34px`, `--pw-sidebar` track, `--pw-content` active pill with `1px` hairline border, `6px` radius) or clean underline tabs (`border-bottom: 2px solid`).
- **One primary action per view:** Secondary controls use neutral outline or ghost variants.

---

## 8. Content Width Ownership & Layout Variants

### 8.1. Shell & Header Separation (Single Width Owner)
- **One Project Shell:** `Global Navigation Rail (60px) | Project Navigation Sidebar (236px / 220px / 0px) | Main Content (minmax(0, 1fr))`. Main Content MUST declare `min-width: 0` and NEVER use `w-screen` inside the nested workspace.
- **Workspace Header outside content width:** `.project-detail-topbar` (sidebar reopen button, `WorkspaceBreadcrumb`, `QuickChatTrigger`) spans `100%` of the Main Content region above `.project-content-frame`. Switching between `fluid`, `wide`, and `contained` tabs MUST NOT shift the horizontal position of the breadcrumb or Team Chat button.
- **Single page-level max-width owner:** Only `.project-content-frame[data-content-layout]` applies page-level `max-width` and centering (`margin-inline: auto`). Inner feature wrappers (`.project-team-settings`, `.coord-overview`, `.project-workspace-content`, etc.) MUST NOT apply competing page-level `max-width` or override centering with `margin: 0`. Local reading caps (`max-width: 65ch–72ch` on prose paragraphs or bounded empty states `max-width: 480px`) remain allowed.

### 8.2. Four Canonical Variants

| Variant | Attribute | Target Max Width | Alignment | Assigned Project Tabs |
| :--- | :--- | :--- | :--- | :--- |
| **Fluid** | `data-content-layout="fluid"` | `none` (`100%` with consistent shell gutters) | Full available width | Task Board & List (`tasks`), Research Library & Screening (`papers`), Messaging / Chat (`chat`, internal reading column `960px` per `CHAT.md`) |
| **Wide** | `data-content-layout="wide"` | `1360px` | Centered (`margin-inline: auto`) inside Main Content | Project Overview (`overview`), Research Gaps (`gaps`), Mentor Guidance (`support`), Manuscripts List (`manuscripts`), Reviews / Submissions List (`submissions`) |
| **Contained** | `data-content-layout="contained"` | `1080px` | Centered (`margin-inline: auto`) inside Main Content | Members & Settings (`members`), Research Plan / Project Introduction (`plan`), Academic Integrity & Contributions (`contributions`) |
| **Focused** | Dedicated shell | Full viewport | Specialized split/reader | Manuscript Editor, Formal Review Workspace, Document Reader |

### 8.3. Container-Aware Responsiveness
- Multi-column content grids inside `.project-content-frame` MUST respond to **available container inline size** via CSS `@container` (`container-type: inline-size`) rather than relying solely on viewport breakpoints (`xl:grid-cols-12`), because opening/collapsing the Project Sidebar (`236px`) or Quick Chat Dock (`390px`) changes the content region width independently of the viewport.

---

## 9. Module-Specific Visual Standards

### 9.1. Project Overview (`wide`, `max-width: 1360px` centered)
- Flat header on canvas (`24px` title + compact inline properties row: status dot+label, visibility, updated time, stage selector, primary CTA) — **no rounded-2xl hero card**, no duplicate `researchField` pill, no rainbow pastel icon tiles.
- Project title, research stages strip, main column, and secondary properties column align cleanly to the same centered `wide` content frame (`max-width: 1360px`).
- **Container-responsive 2-column grid (`.pw-overview-grid`):**
  - When container width `>= 920px`: `grid-template-columns: minmax(0, 1fr) minmax(280px, 340px); gap: 24px;` (main column flexes naturally; secondary column stays `280px–340px`).
  - Below `920px`: stacks cleanly to single column (`1fr`) so Quick Chat dock or tablet panes never crush the reading or properties columns.
- Never invent extra KPIs, decorative widgets, or sidebars just to fill space.

### 9.2. Research Library & Data Tables (`fluid`)
- Compact segmented mode switcher (`8px` radius, replacing oversized `9999px` pill bar), crisp underline filter tabs, `34px–36px` search & filter bar, flat hairline table/list rows (`44px–52px` comfortable density, `--pw-hover` row hover, zero box-in-box per-row shadows).
- Flat progress bar (solid semantic color, no neon glow shadow).
- Empty states remain bounded (`max-width: 520px`, centered) with their primary CTA positioned immediately adjacent to the empty message rather than stranded across a wide screen.

### 9.3. Research Gap Workspace (`wide`, `max-width: 1360px` centered)
- Neutral flat surfaces, hairline borders, `8px–10px` radii, responsive grid/list filling the `wide` frame cleanly without double-capped inner boxes.
- **Zero purple/pink gradients or glows** (replaces `#8b5cf6` / `#ec4899` gradients and `28px` purple shadows with calm `--primary` / semantic borders).
- Quiet inline navigation links and flat evidence callouts.

### 9.4. Kanban & Task List (`fluid`)
- Columns sit on recessed `--pw-sidebar` (`border: 1px solid var(--pw-border)`, `10px` radius, compact `30px` header with small status icon + `tabular-nums` count + `+` button).
- Task cards sit on `--pw-content` (`#FFFFFF` light / `#1E2025` dark), `8px` radius, `1px solid var(--pw-border)`, `0` heavy drop shadow, clean title (`13.5px`, `font-weight: 550`), compact priority icon + due date + assignee metadata.
- Local horizontal scrolling on `.task-board` only when columns exceed container width; cap ultra-wide single-column stretching via comfortable board grid constraints (`repeat(4, minmax(216px, 1fr))`, `max-width: 1680px` centered on ultra-wide `2560px` displays so cards never stretch past `~400px`).
- Filter popover anchored safely within panel bounds (`max-width: calc(100vw - 32px)`), zero clipped button text inside the `Done` column.

### 9.5. Members, Settings, Guidance & Academic Integrity
- **Members & Settings (`contained`, `max-width: 1080px` centered):** Centered cleanly inside Main Content (no left-pinned void, no nested `.project-team-settings` page cap overriding the shared frame). Flat Linear-style layout with neutral left sub-navigation (`--pw-selected` active item), clean list rows, consistent `36px` inputs / `8px` radii.
- **Guidance (`wide`), Manuscripts List (`wide`), Reviews/Submissions (`wide`), Research Plan & Academic Integrity (`contained`):** Preserve all rubrics, required fields, credit taxonomies, and workflows; align section headings (`22px–24px`), underline tabs (`36px–40px`), inputs (`36px`, `8px` radius), and semantic colors (`--primary`, `--border`, `--muted`).

---

## 10. Status Indicators & Badges

- Prefer **compact status icon / 6px solid dot + small text label** (`12px`, `font-weight: 500`) over multiple bright colored pills on one row.
- Never add glowing `box-shadow: 0 0 6px currentColor` halos or pulsing decorative dots (`animate-pulse`) on static statuses.
- Never hide critical academic statuses (overdue, blocked, pending review, read-only archive, ethics/integrity warnings).

---

## 11. Do's and Don'ts

- **Do** use `--pw-*` and LumiGap semantic HSL tokens (`bg-card`, `bg-muted`, `border-border`, `text-foreground`, `text-muted-foreground`) for full light/dark parity.
- **Do** keep `min-width: 0` / `min-height: 0` on flex/grid containers and preserve single scroll ownership (`.project-browser-panel` scrolls content; Kanban columns & chat feeds scroll internally).
- **Do** preserve `:focus-visible` rings (`2px solid hsl(var(--ring))`) and `@media (prefers-reduced-motion: reduce)`.
- **Don't** wrap entire pages in outer rounded cards or nest bordered boxes inside bordered cards.
- **Don't** add background gradients, `backdrop-filter: blur`, hover bounce (`translateY(-1px)` / `translateX(4px)`), or purple/indigo hex accents.
- **Don't** create parallel `LinearButton` / `LinearCard` component sets; style existing primitives and scoped workspace CSS cleanly.
- Follow [the chat specification](CHAT.md) for messaging panels.

---

## 12. Visual Acceptance Criteria

1. Sidebar (`#F7F7F8` light / `#141517` dark) is visibly calmer/recessed compared to Main Content (`#FFFFFF` light / `#191A1D` dark) in both light and dark modes.
2. **Balanced centering & width ownership:** `wide` (`1360px`) and `contained` (`1080px`) layouts are horizontally centered inside Main Content (`margin-left ≈ margin-right` within `±2px`), with zero left-pinned right-side voids at `1440px`, `1920px`, and `2560px`.
3. **Stable workspace header:** `.project-detail-topbar` breadcrumb and Team Chat button stay at the exact same horizontal coordinates when switching across Overview, Papers, Tasks, Chat, and Members.
4. **Overview grid:** Uses `wide` (`1360px` centered) with a container-aware 2-column grid (`1fr` + `280–340px`, `24px` gap) that never cramps when Quick Chat opens or stretches endlessly on `2560px`.
5. **Multi-viewport verification:** `1366×768`, `1440×900`, `1920×1080`, `2560×1440`, and Mobile (`390×844`) — both Sidebar Expanded and Collapsed, Light & Dark — render with zero horizontal overflow, zero unnecessary nested scrollbars, and intact Vietnamese diacritics.
6. Overview, Library, Gaps, Tasks (Board & List), Members, Settings, Contributions, and Chat preserve 100% of existing behavior, tests, and permissions.

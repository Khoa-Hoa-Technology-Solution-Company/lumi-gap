---
version: "alpha"
name: "LumiGap"
description: "Modern Academic Minimalism — visual identity, semantic tokens, layout architecture, and component standards for the LumiGap research collaboration workspace."
colors:
  primary: "#2f6bd8"
  primary-foreground: "#ffffff"
  primary-soft: "#e9f0fc"
  secondary: "#eff3f6"
  neutral: "#f6f8fa"
  background: "#f6f8fa"
  card: "#ffffff"
  surface-2: "#f7f9fc"
  muted: "#f1f5f8"
  foreground: "#0f1720"
  foreground-2: "#3b4754"
  muted-foreground: "#677283"
  border: "#e6eaef"
  border-strong: "#d5dce3"
  destructive: "#d33955"
  destructive-foreground: "#ffffff"
  success: "#11936e"
  warning: "#c4961c"
  info: "#2b8cc9"
  teal: "#1a9387"
  teal-soft: "#e6f5f3"
  dark:
    background: "#0b0e14"
    card: "#0f131a"
    surface-2: "#151a23"
    surface-3: "#1b222d"
    foreground: "#eff2f6"
    muted-foreground: "#95a1b2"
    primary: "#70a5ff"
    primary-foreground: "#0b0e14"
    border: "#212a36"
typography:
  page-title:
    fontFamily: "Inter Tight"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: -0.03em
  workspace-title:
    fontFamily: "Inter Tight"
    fontSize: 24px
    fontWeight: 650
    lineHeight: 1.25
    letterSpacing: -0.02em
  section-heading:
    fontFamily: "Inter Tight"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: -0.015em
  component-heading:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.55
  body-reading:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.65
  label:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 1.4
  metadata:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.4
  caption:
    fontFamily: "Inter"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 1.35
  mono:
    fontFamily: "Geist Mono"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.5
rounded:
  sm: 6px
  md: 8px
  lg: 12px
  xl: 14px
  2xl: 18px
  pill: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  base: 16px
  lg: 20px
  xl: 24px
  2xl: 32px
  3xl: 48px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.md}"
    height: 36px
  button-secondary:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.md}"
    height: 36px
  button-destructive:
    backgroundColor: "{colors.destructive}"
    textColor: "{colors.destructive-foreground}"
    rounded: "{rounded.md}"
    height: 36px
  input:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.md}"
    height: 36px
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    padding: 20px
  chat-message-row:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.md}"
    padding: 12px
  chat-composer:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    padding: 12px
---

# LumiGap Design System (`DESIGN.md`)

> Canonical frontend design standard for LumiGap (`apps/web`). Implementation source of truth for CSS variables and Tailwind utilities lives in `apps/web/src/theme/globals.css` and `apps/web/tailwind.config.js`. Module-specific patterns live under `docs/design/` (see `docs/design/README.md`).

---

## Overview

**Product identity:** LumiGap is a modern academic research and collaboration workspace built for student researchers, research teams, academic mentors, lecturers, and research administrators.

**Visual character:** Professional, calm, clear, trustworthy, research-focused, efficient, accessible, and modern ("Modern Academic Minimalism"). Interfaces are designed for sustained reading, evidence inspection, manuscript editing, peer review, and structured scholarly communication—never as a social media app, marketing landing page, or generic AI dashboard.

### Design Philosophy

1. **Research first:** Papers, evidence, manuscripts, review findings, and scholarly dialogue take center stage. Chrome stays quiet.
2. **Clarity over decoration:** Prefer typography, alignment, and crisp 1px borders over decorative gradients, glass blur, or ornamental cards.
3. **Consistency over novelty:** Reuse existing primitives (`apps/web/src/components/ui/*`) and established layout variants rather than inventing per-page styles.
4. **Progressive disclosure:** Surface primary actions and essential metadata immediately; tuck secondary options, filters, and history behind compact controls or expandable sections.
5. **One concept, one representation:** Never repeat the same title, breadcrumb, counter, or readiness indicator across multiple stacked bars.
6. **One issue, one record:** Feedback, review findings, and tasks link back to their canonical source rather than forcing users to re-enter the same text.
7. **Workflow-driven UI:** Every control maps to real backend workflows and persisted state—never fake metrics, mock statuses, or dead buttons.
8. **Permission-aware UI:** Never render actions, controls, or data outside the caller's effective access policy.

---

## Colors

LumiGap uses semantic HSL tokens defined in `apps/web/src/theme/globals.css` and exposed via `apps/web/tailwind.config.js`. Both light and dark themes are first-class (`next-themes` with `.dark` class on `<html>`).

### Core Semantic Palette

| Role | CSS Variable | Tailwind Token | Light (HSL / Hex) | Dark (HSL / Hex) | Intended Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Page canvas | `--background` / `--page` | `bg-background` / `bg-page` | `210 29% 97%` (`#f6f8fa`) | `218 27% 6%` (`#0b0e14`) | Application ground, calm workspace backdrop |
| Elevated surface | `--card` / `--content-bg` | `bg-card` | `0 0% 100%` (`#ffffff`) | `218 26% 8%` (`#0f131a`) | Primary content panels, cards, composers, dialogs |
| Secondary surface | `--surface-2` / `--muted` | `bg-surface-2` / `bg-muted` | `210 33% 98%` / `96%` | `219 26% 11%` (`#151a23`) | Sidebars, Kanban columns, subtle row hover, quiet banners |
| Tertiary surface | `--surface-3` / `--secondary` | `bg-surface-3` / `bg-secondary` | `206 26% 95%` (`#eff3f6`) | `217 26% 14%` (`#1b222d`) | Secondary buttons, inactive pills, avatar placeholders |
| Primary text | `--foreground` | `text-foreground` | `212 36% 9%` (`#0f1720`) | `210 31% 95%` (`#eff2f6`) | Headings, primary body copy, active labels |
| Secondary text | `--foreground-2` | `text-foreground-2` | `214 18% 28%` (`#3b4754`) | `213 20% 82%` (`#c7d0dc`) | Supporting descriptions, body on muted surfaces |
| Muted text | `--muted-foreground` | `text-muted-foreground` | `216 12% 46%` (`#677283`) | `214 16% 64%` (`#95a1b2`) | Timestamps, metadata, placeholders, helper hints |
| Hairline border | `--border` | `border-border` | `213 22% 92%` (`#e6eaef`) | `216 23% 17%` (`#212a36`) | Dividers, cards, inputs, panels |
| Strong border | `--border-strong` / `--input` | `border-border-strong` / `border-input` | `212 18% 86%` (`#d5dce3`) | `215 20% 23%` (`#2f3a47`) | Input hover borders, high-emphasis dividers |
| Brand primary | `--primary` / `--ring` | `bg-primary` / `text-primary` | `219 68% 52%` (`#2f6bd8`) | `218 100% 72%` (`#70a5ff`) | Primary CTA, active nav/tab, focus ring, selected state |
| Primary soft | `--primary-soft` / `--accent` | `bg-primary-soft` | `217 75% 95%` (`#e9f0fc`) | `218 50% 15%` (`#132139`) | Active sidebar row, soft badge fill, highlight tint |
| Destructive | `--destructive` | `bg-destructive` / `text-destructive` | `349 62% 52%` (`#d33955`) | `350 83% 64%` (`#f05872`) | Delete actions, validation errors, critical alerts |
| Success | `--success` | `text-success` | `163 79% 32%` (`#11936e`) | `160 61% 53%` (`#3dd2a0`) | Live connection, completed/confirmed state |
| Warning | `--warning` | `text-warning` | `44 75% 44%` (`#c4961c`) | `45 77% 60%` (`#e8c44a`) | Pending action, overdue warning, caution |
| Info | `--info` | `text-info` | `204 65% 48%` (`#2b8cc9`) | `205 82% 65%` (`#5db5f0`) | Informational notices |
| AI / Evidence accent | `--teal` / `--teal-soft` | `text-teal` / `bg-teal-soft` | `174 70% 34%` / `168 41% 93%` | `174 52% 54%` / `171 40% 10%` | AI assistant accents, grounded evidence badges |

### Color Rules

- **No purple:** `tailwind.config.js` intentionally remaps `indigo`, `violet`, `purple`, and `fuchsia` to the brand blue scale (`#2f6bd8`). Do not introduce purple hex values or gradients.
- **No hardcoded light-mode hex in components:** Always use semantic CSS variables (`hsl(var(--...))`) or Tailwind semantic classes (`bg-card`, `text-foreground`, `border-border`) so dark mode works automatically.
- **Restrained primary usage:** Reserve `primary` for the primary action in a view, active navigation/selection, links, and keyboard focus rings. Avoid flooding surfaces or chat bubbles with solid primary fill.
- **Never color-only status:** Always pair status colors with clear text labels or Lucide icons.

---

## Typography

Self-hosted via `@fontsource` (imported in `apps/web/src/main.tsx`):

- **UI & body (`--app-font`):** `"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`
- **Display & page titles (`--display-font`):** `"Inter Tight", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
- **Code, IDs, DOIs (`--mono-font`):** `"Geist Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`

### Type Hierarchy

| Role | Font | Size | Weight | Line Height | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Page title (`PageHeader`) | `font-display` | `26px` mobile / `32px` sm+ | `600` | `1.15` (`-0.03em`) | Top-level pages (Home, Search, Reports, Projects list) |
| Workspace heading | `font-display` | `22px–24px` | `650` | `1.25` (`-0.02em`) | Sub-workspace headers (Tasks, Discussions, Inbox) |
| Section heading | `font-display` | `16px–18px` | `600` | `1.35` | Section titles, dialog titles, card group headings |
| Component / column heading | `font-sans` | `14px–15px` | `600` | `1.4` | Kanban columns, chat headers, panel headings, task titles |
| Body / reading / chat | `font-sans` | `14px–15px` | `400` | `1.55–1.65` | Default prose, chat messages, abstracts, descriptions |
| Toolbar / controls / labels | `font-sans` | `13px–14px` | `500` | `1.4` | Buttons, inputs, form labels, navigation links |
| Metadata / timestamps | `font-sans` | `12px` | `400–500` | `1.4` | Dates, author roles, counts, secondary table columns |
| Micro caption | `font-sans` | `11px` | `500` | `1.35` | Compact badges, inline hover timestamps (`tabular-nums`) |

### Readability Rules

- Constrain sustained reading copy (abstracts, research plans, chat messages, review notes) to `64ch–75ch` so wide monitors never produce exhausting lines.
- Use `font-variant-numeric: tabular-nums` on timestamps, counters, scores, and table numbers.
- Keep mobile form inputs (`input`, `textarea`, `select`) at `>= 16px` (`1rem`) on `< 640px` viewports (already enforced in `globals.css`) to prevent iOS Safari auto-zoom.
- Verify Vietnamese diacritics (`ă, â, đ, ê, ô, ơ, ư` + stacked tone marks) at all heading and metadata sizes; avoid overly tight `line-height < 1.25` on Vietnamese headings or clipped `overflow: hidden` single lines.

---

## Layout

LumiGap uses a **4px / 8px spacing rhythm** (`4, 8, 12, 16, 20, 24, 32, 48px`) and **purpose-built workspace layout variants** rather than forcing one width across every screen.

### Spacing Conventions

| Context | Standard Value | Notes |
| :--- | :--- | :--- |
| Page padding (shell main) | `16px` mobile / `24px` desktop | Inside workspace shell; avoid double horizontal padding |
| Section vertical gap | `20px–24px` | Between major logical groups |
| Card padding | `16px–20px` (`p-4` / `p-5`) | Compact task/reference cards use `12px` |
| Toolbar controls | Height `34px–36px` (`h-9` / `sm:h-8`), gap `8px` | Align search inputs, filters, and buttons to one baseline |
| Form field spacing | `16px` between fields, `6px` label-to-control | Group related fields horizontally only when space permits |
| List / table density | Row height `44px–52px`, cell padding `10px 12px` | Comfortable scanning without wasted dead space |

### Application Shell & Content Layout Variants

1. **Global Application Shell (`MainLayout.tsx`):**
   - Left global navigation sidebar (`240px` expanded, `60px` icon rail when collapsed or automatically folded on pages with a dedicated secondary sidebar; drawer on `< 900px`) + sticky topbar (`--app-header-height: calc(3.25rem + 1px)`).
   - Project Workspace adds a flush contextual Project Navigation sidebar directly beside the Global Rail (`Global Rail | Project Nav | Main Content`). Collapsing Project Navigation hides it completely (`0px`, never spawning a second icon rail) with an inline reopen control.
   - **Workspace Header Ownership:** Workspace-level topbar (`.project-detail-topbar` holding breadcrumb and Team Chat trigger) sits **outside** page content width constraints so navigation and workspace actions keep a consistent horizontal position regardless of whether the active tab is `fluid`, `wide`, or `contained`.
   - **Single Width Ownership:** Exactly one container (`.project-content-frame[data-content-layout]`) owns page-level `max-width` and centering (`margin-inline: auto`). Inner feature roots must not stack conflicting page-level `max-width` values or left-pin centered variants with `margin: 0`.
2. **Fluid Workspace (`data-content-layout="fluid"`):**
   - Uses full available main-content width (`100%`) with consistent gutters for spatial tools and data-dense workflows: **Kanban Task Board / List**, **Research Papers / Library**, and **Messaging / Chat** (where human chat feeds apply an internal centered reading column `880px–1040px` inside the fluid pane; see `docs/design/CHAT.md`).
3. **Wide Workspace (`data-content-layout="wide"`):**
   - Target `max-width: 1360px`, **centered (`margin-inline: auto`) inside the available Main Content region**, for balanced multi-column workspaces: **Project Overview**, **Research Gaps**, **Mentor Guidance**, **Manuscripts List**, and **Reviews / Submissions List**.
4. **Contained Content (`data-content-layout="contained"`):**
   - Target `max-width: 1080px`, **centered (`margin-inline: auto`) inside the available Main Content region**, for reading and form-oriented workflows: **Members & Settings**, **Research Plan / Project Introduction**, and **Academic Integrity & Contributions**.
5. **Focused Workspace:**
   - Dedicated full-viewport shells without competing sidebars for **Manuscript Editor** (`/projects/:id/manuscripts/:id`), **Formal Review Workspace** (`review-workspace.tsx`), and **Document Reader**.

### Navigation Rules

- **Clear hierarchy:** Global navigation switches top-level domains; Project/Mentor contextual navigation switches workspace areas; in-page tabs switch closely related views of the same resource.
- **No duplicate headers or breadcrumbs:** Do not repeat project title, breadcrumb trail, or page heading in stacked chrome bars.
- **No nested competing tabs:** Avoid 3+ stacked tab rows; use a compact selector or progressive disclosure when sub-views exist.

---

## Elevation & Depth

LumiGap's current system is **flat-first** (`--glass-blur: 0px` in `globals.css`). Legacy `.glass*` utility classes remain in `tailwind.config.js` purely for backwards compatibility and now resolve to flat solid surfaces with hairline borders.

| Surface Level | Background | Border | Shadow | Examples |
| :--- | :--- | :--- | :--- | :--- |
| Level 0 — Canvas | `hsl(var(--background))` | none | none | App shell ground, Project Workspace backdrop |
| Level 1 — Recessed / Panel | `hsl(var(--surface-2))` / `hsl(var(--muted))` | `1px solid hsl(var(--border))` | none | Sidebars, Kanban columns, inbox list pane |
| Level 2 — Content Surface | `hsl(var(--card))` | `1px solid hsl(var(--border))` | `var(--shadow-glass)` (`0 1px 2px rgb(15 23 32 / 0.04)`) | Cards, task cards, chat composer, tables |
| Level 3 — Floating Overlay | `hsl(var(--popover))` | `1px solid hsl(var(--border))` | `var(--shadow-float)` | Dialogs, sheets, dropdown menus, tooltips, floating chat action bar |

- **Background restraint:** Project Workspace (`.projects-app-shell`) and Messaging surfaces use a calm neutral surface hierarchy without radial mist washes or `backdrop-filter` blur behind boards, tables, or message feeds. Navigation chrome (sidebars and top bars) sits on a slightly recessed neutral surface so the main working canvas stands out clearly (see `docs/design/PROJECT.md`).

---

## Shapes

Defined in `apps/web/tailwind.config.js` and `apps/web/src/theme/globals.css`:

| Token | Value | Usage |
| :--- | :--- | :--- |
| `rounded-sm` | `6px` | Inline chips, keyboard hints, compact action buttons |
| `rounded-md` | `8px` | Buttons, inputs, selects, sidebar rows, contextual chat controls |
| `rounded-lg` / `rounded-xl` | `12px` (`--radius: 0.75rem`) | Standard cards, chat composer shell, reference cards, Kanban columns |
| `rounded-2xl` | `14px` (`--radius-lg`) | Large containers, workspace panels |
| `rounded-3xl` | `18px` (`--radius-xl`) | Dialogs, modal sheets |
| `rounded-pill` / `rounded-full` | `9999px` | Avatars, status badges, unread pills, jump-to-latest pill |

Prefer moderate corners (`8px–12px`). Avoid over-rounded `22px–28px` legacy radii on new workspace controls.

---

## Motion & Micro-interaction

Tokens in `globals.css`:

- **Fast (`150ms`):** Hover fills, border highlights, focus transitions, floating action toolbar reveal.
- **Base (`200ms`):** Dialogs, popovers, dropdowns, drawer/dock slide transitions.
- **Slow (`300ms`):** Layout collapses (sidebar fold).
- **Easing:** `--ease-out-soft: cubic-bezier(0.2, 0.65, 0.3, 1)`.
- **Reduced motion:** Every transition/animation MUST respect `@media (prefers-reduced-motion: reduce)` (`motion-reduce:animate-none`, `transition: none`). Never animate layout properties that cause jitter on hover (e.g., shifting message height or translating cards under the cursor inside dense lists).

---

## Voice & Content Strategy

- **Scholarly & direct:** Concise, neutral, task-oriented UI copy in both Vietnamese (`vi`) and English (`en`) via `useI18n()`.
- **Forms & workflows:** One clear primary action per context; short labels; mark optional fields explicitly; keep advanced options collapsed; preserve user drafts on error and provide explicit retry without losing input.
- **Empty & error states:** Explain calmly what belongs in the space and offer at most one clear next action (or starter prompts in empty chat). Never show mock stats or misleading placeholder counts.

---

## Components

Reuse canonical shared primitives before creating new components:

| Component | Source Path | Standard Usage |
| :--- | :--- | :--- |
| `Button` | `apps/web/src/components/ui/button.tsx` | Primary (`default`), `outline`, `secondary`, `ghost`, `destructive`, `link`, `ai`; sizes `sm` (`32px`), `default` (`36px`), `lg` (`40px`), `icon` |
| `Input` | `apps/web/src/components/ui/input.tsx` | `h-9` desktop / `h-11` mobile, `rounded-md`, `border-border bg-card` |
| `Badge` | `apps/web/src/components/ui/badge.tsx` | Compact status/role pills (`default`, `secondary`, `soft`, `teal`, `apricot`, `sage`, `destructive`, `outline`) |
| `Card` | `apps/web/src/components/ui/card.tsx` | Flat bordered container (`rounded-xl border bg-card`, `p-5`) |
| `Dialog` / `Sheet` | `apps/web/src/components/ui/dialog.tsx`, `sheet.tsx` | Radix accessible modal & slide-over panels with focus trap & Escape close |
| `DropdownMenu` / `Tooltip` | `apps/web/src/components/ui/dropdown-menu.tsx`, `tooltip.tsx` | Contextual menus and concise icon tooltips |
| `Tabs` / `SegmentedControl` | `apps/web/src/components/ui/tabs.tsx`, `segmented-control.tsx` | View switching (tabs) vs. mode selection (segmented control) |
| `Table` | `apps/web/src/components/ui/table.tsx` | Structured tabular views |
| `Skeleton` / `PageSkeleton` | `apps/web/src/components/ui/skeleton.tsx`, `components/loading/` | Prefer skeletons matching real layout dimensions over spinners for list/feed loading |
| `PageHeader` | `apps/web/src/components/page-header.tsx` | Open-on-ground page heading (`eyebrow`, `title`, `description`/`lede`, `actions`, `facets`) |
| `WorkspaceBreadcrumb` | `apps/web/src/components/layout/workspace-breadcrumb.tsx` | Inline contextual breadcrumbs |
| `ConfirmationDialog` | `apps/web/src/components/confirmation-dialog.tsx` | Unsaved-changes & destructive confirmation |
| `ProjectChatMessage` / `ProjectChatComposer` | `apps/web/src/features/projects/components/project-chat-primitives.tsx` | Shared human message bubbles and floating composer (see `docs/design/CHAT.md`) |

**Known gaps in `components/ui/`:** There is currently no shared `Textarea`, `Select`, `Avatar`, `Checkbox`, `RadioGroup`, `Popover`, or `EmptyState` primitive in `apps/web/src/components/ui/`. Feature modules currently style native `<textarea>` / `<select>` and local avatar spans via feature CSS (`workspace-coordination.css`, `project-chat.css`, `mentor-chat-inbox.css`). When building new feature forms, match `Input`'s border, radius (`8px`), focus ring, and height tokens (`36px` single-line) rather than introducing ad-hoc styles.

---

## Do's and Don'ts

### Do

- **Do** reuse semantic CSS variables and `components/ui/*` primitives so light and dark themes remain consistent.
- **Do** choose the right layout variant (`fluid`, `contained`, `focused`) for each screen's workload.
- **Do** keep `min-width: 0` and `min-height: 0` on flex/grid containers and enforce single scroll ownership (no competing page + inner scrollbars).
- **Do** reveal secondary row/message actions on hover and `:focus-within` without shifting layout, while keeping touch targets accessible (`>= 36px–44px`) on coarse pointers.
- **Do** pair status color with text/icon and preserve drafts across network errors.

### Don't

- **Don't** add decorative dashboard stat cards, radial background gradients, heavy glassmorphism blur, neon glows, or excessive drop shadows to working views.
- **Don't** duplicate headers, breadcrumbs, project titles, sidebars, or messaging services.
- **Don't** nest cards inside cards unnecessarily or repeat the same badge/role chip on every row in a grouped list.
- **Don't** hardcode hex colors or light-only fills in components.
- **Don't** shrink body typography below `13.5px–14px` to cram dense content into one viewport.
- **Don't** render fake statistics, fake presence dots, fake typing indicators, fake reactions, or controls unsupported by real backend APIs/permissions.
- **Don't** install parallel UI frameworks or upgrade Tailwind/React/Radix just to copy an external template.

---

## Accessibility

Target **WCAG 2.2 AA** for all new and refactored interfaces (do not claim full app-wide certification without auditing every screen):

- **Contrast:** Body text `>= 4.5:1`, large text & UI controls `>= 3:1` in both light and dark modes.
- **Focus visibility:** Clear `:focus-visible` ring (`2px solid hsl(var(--ring))`) never obscured by sticky headers (`scroll-padding-top` configured in `lumi-surface.css`).
- **Accessible names:** Every icon-only button requires `aria-label`; regions (`role="log"`, `role="tablist"`, `role="dialog"`) have descriptive labels.
- **Keyboard operation:** Full Tab/Shift+Tab navigation, arrow keys for tabs, Escape to close dialogs/menus/pickers/reply bars, Enter/Shift+Enter + IME (`isComposing` / `keyCode === 229`) support in composers.
- **Touch & motion:** Minimum `40px–44px` interactive targets on touch/mobile; disable motion under `prefers-reduced-motion: reduce`.

---

## Responsive Behavior

Verify layouts across Desktop (`1920×1080`, `1440×900`), Laptop (`1366×768`, `1280×720`), Tablet (`~768px`), and Mobile (`~390px`), preferring **CSS container queries** (`container-type: inline-size`) where components sit inside resizable panes (e.g., Mentor Inbox, Quick Chat dock):

- Always guard flex/grid children with `min-width: 0` and `min-height: 0` and wrap long words/URLs (`overflow-wrap: anywhere` / `break-words`).
- Never trigger document-level horizontal overflow; contain wide tables or Kanban boards inside their own scroll region.
- Use `dvh` / flex column sizing so fixed bottom composers stay visible above mobile keyboards without double scrollbars.

---

## Design Audit Findings (Current State vs. Standard)

Audit conducted against `apps/web` (React `18.3.1`, TypeScript `5.7.0`, Tailwind CSS `3.4.17`, Vite `6.0.5`, Radix UI, Lucide `0.469.0`, TanStack Query `5.62.0`, Zustand `5.0.2`).

### A. Existing Accepted Patterns (Keep)

- Semantic HSL token architecture in `apps/web/src/theme/globals.css` + purple-free Tailwind palette remap in `apps/web/tailwind.config.js`.
- Self-hosted `Inter` + `Inter Tight` + `Geist Mono` typography.
- `MainLayout` collapsible Global Rail + flush Project Navigation sidebar + `fluid` / `contained` content layout variants in `project-detail.tsx`.
- `PageHeader`, `Button`, `Input`, `Badge`, `Card`, `Dialog`, `DropdownMenu`, `Skeleton` primitives.
- `useChatScroll` scroll-anchoring hook and shared `ProjectChatMessage` / `ProjectChatComposer` composition boundary.

### B. Existing Inconsistencies (Design Debt)

| Area | Current State in Source | Issue | Standard Direction |
| :--- | :--- | :--- | :--- |
| Legacy design doc | `docs/DESIGN_LANGUAGE.md` still specifies LumiGlass (`blur(24px)`, `Be Vietnam Pro`, `--primary: 211 100% 43%`) | Contradicts `globals.css` ("Modern Academic Minimalism", `Inter`, `--primary: 219 68% 52%`, `--glass-blur: 0px`) | Root `DESIGN.md` is now the canonical web standard; `docs/DESIGN_LANGUAGE.md` retains Flutter mobile tokens and redirects web readers here |
| Project width ownership (Pre-recovery) | `project-browser.css:17` forces `margin: 0`; `workspace-coordination.css:2214` caps `contained` to `1080px` without centering; `.project-detail-topbar` sits inside the capped wrapper; `.project-team-settings` re-caps to `1040px` | Overview & Members pin to the left leaving large empty voids on `1920px`/`2560px`; Team Chat header button jumps horizontally between tabs | Move `.project-detail-topbar` outside width constraints; center `wide` (`1360px`) & `contained` (`1080px`) via one `.project-content-frame` owner; remove nested `.project-team-settings` page cap |
| Overview container responsiveness (Pre-recovery) | `workspace-overview.tsx` uses viewport `xl:grid-cols-12` inside a narrow `1080px` left-pinned column | Main & secondary columns cramp when Quick Chat dock opens or on narrow laptops; does not react to container width | Switch Overview to `wide` (`1360px` centered) + `@container` grid (`minmax(0, 1fr) minmax(280px, 340px)`, `24px` gap) |
| Chat reading width (Pre-recovery) | `.project-chat-feed` and `.project-chat-compose` span `100%` of fluid conversation pane | On `1920px`/`2560px`, date dividers, messages, and composer stretch across `1600px–2200px` | Keep full-width header, align feed stream + composer to one centered reading column (`--chat-reading-width: 960px`, full-width on compact dock/mobile) |
| Missing shared primitives | No `Avatar`, `Textarea`, `Select`, or `EmptyState` in `components/ui/` | Feature CSS duplicates avatar circles and textarea chrome | Tracked for incremental extraction; Chat primitives unify chat avatars and composers first |

### C. Recommended Direction (Incremental)

- Apply `DESIGN.md` and `docs/design/CHAT.md` immediately to all Chat surfaces (Team Chat, Mentor Chat, Mentor Inbox, Quick Chat).
- Harmonize non-chat legacy CSS (`project-workspace.css` hardcoded hexes, `22px` toolbar radii, missing `components/ui` primitives) incrementally when those modules are actively worked on—do not perform speculative global token rewrites outside task scope.

---

## Documentation Governance

| Source | Responsibility |
| :--- | :--- |
| **Source code** (`apps/web/src/theme/globals.css`, `tailwind.config.js`, `components/ui/*`, APIs) | Runtime implementation truth for tokens, components, and API contracts |
| **`DESIGN.md`** (this file) | Canonical global visual identity, token usage, layout, component, accessibility, and anti-pattern rules |
| **Module docs** (`docs/design/PROJECT.md`, `docs/design/CHAT.md`, future `MANUSCRIPT.md`, `REVIEW.md`) | Specialized visual & interaction specs for complex surfaces |
| **Business specs** (`docs/superpowers/specs/*`, feature docs, backend services) | Authoritative business rules, permissions, validation, and state transitions |
| **`AGENTS.md`** | Context router telling AI agents which docs to read and how to verify changes |

**Conflict handling:** If `DESIGN.md` and existing code disagree, check whether it is legacy design debt or an intentional design update. Never copy inconsistencies into `DESIGN.md`, never silently rewrite unrelated modules, and never allow a design doc to override business rules or authorization checks.

---

## Design Verification

Before marking any UI change done, verify:

1. Visual hierarchy, typography, spacing, and semantic token usage (light and dark mode).
2. Responsive behavior across Desktop (`1440px` / `1280px`), Tablet (`768px`), and Mobile (`390px`) with zero unwanted horizontal overflow or nested scrollbars.
3. All states: populated data, empty state, loading skeleton, error + retry, read-only, long text/names/URLs, Vietnamese diacritics.
4. Keyboard navigation, focus visibility, accessible names, and permission boundaries.
5. Automated verification (`pnpm --filter web typecheck`, `lint`, `vitest`, `build`) plus real browser screenshots when tooling is available.

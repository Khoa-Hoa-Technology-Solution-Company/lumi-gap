# Reference: Control UI — Team Chat

- **Primary URL:** https://control-ui.dev/templates/team-chat
- **Repository:** https://github.com/damien-schneider/control-ui
- **Registry manifests inspected:**
  - `https://control-ui.dev/r/team-chat-block.json`
  - `https://control-ui.dev/r/core.json`
  - `https://control-ui.dev/r/chat-layout.json`
  - `https://control-ui.dev/r/chat-message.json`
  - `https://control-ui.dev/r/chat-composer.json`
  - `https://control-ui.dev/r/transcript-divider.json`
- **License:** MIT License (`Copyright (c) 2026 Damien Schneider`). Pattern port and visual structure adapted for LumiGap under MIT terms without copying upstream demo copy or runtime packages.
- **Captured:** 2026-12-05 (Playwright Chromium `1440×900`, `data-skin="linear"` neutral modern skin).

## Captured Visual References

1. [`desktop-reference.png`](desktop-reference.png) — Full Team Chat template showing calm conversation list sidebar, flat left-aligned message feed, full-width `TranscriptDivider`, continuation-row gutter timestamp (`4:03`) + hover row highlight, and top-right floating contextual action bar.
2. [`composer-reference.png`](composer-reference.png) — Close-up of flat continuation spacing and single-surface bordered composer shell with leading tool slot and primary send action.

## Technical Compatibility Analysis

LumiGap (`apps/web`) runs **React `18.3.1`**, **Tailwind CSS `3.4.17`**, **`tailwind-merge@^2.6.0`**, **Radix UI (`@radix-ui/react-*`)**, and **`lucide-react@^0.469.0`**.

Direct installation via `npx shadcn@latest add https://control-ui.dev/r/team-chat-block.json` is **intentionally not run** because upstream Control UI requires:

- Tailwind CSS v4 + `tailwind-merge@^3.7.1`
- `@base-ui/react@^1.9.0` (parallel primitive library conflicting with LumiGap's Radix UI stack)
- `lucide-react@^1.78.0`
- 7 `prosemirror-*` rich-text packages inside `chat-composer` (unnecessary weight for LumiGap's plain-text + structured research reference composer)

Instead, LumiGap ports the **visual architecture, flat message CSS recipes, spacing rhythm, hover toolbar mechanics, and stacked composer shell** directly into LumiGap's existing shared chat primitives (`apps/web/src/features/projects/components/project-chat-primitives.tsx` and `project-chat.css`) using LumiGap's semantic HSL tokens.

## Patterns Adopted vs. Omitted

| Pattern in Control UI Team Chat | LumiGap Decision |
| :--- | :--- |
| Flat left-aligned message rows (`data-layout="flat"`) with full-width subtle hover tint | **Adopted** for Team Chat, Mentor Chat, Mentor Inbox, and Quick Chat |
| `32px` avatar gutter + continuation spacer with hover-revealed `HH:mm` timestamp | **Adopted** |
| Floating top-right contextual action toolbar on hover / `:focus-within` / open menu (zero layout shift) | **Adopted** (Reply, Copy, Save research decision, Delete — strictly real supported actions) |
| Full-width hairline `TranscriptDivider` for date boundaries | **Adopted** |
| Stacked bordered composer shell (`card` bg, hairline border, primary focus ring, auto-growing textarea, bottom toolbar) | **Adopted** across both Team Chat and Mentor Chat |
| List-detail split layout for multi-conversation messaging | **Adopted** for Mentor Unified Inbox (`mentor-chat-inbox.tsx`) |
| Slack channel sidebar (`#general`, `#random`, `#support`) | **Omitted** — Project Workspace already owns Global Rail + Project Sidebar |
| Emoji reactions, online presence dots, typing indicators, inline edit, side thread pane | **Omitted** — not backed by LumiGap messaging APIs (no fake UI) |

# Linear UI Refresh — Visual Reference Notes

> Primary visual reference for LumiGap's **Project Workspace** visual refresh (`docs/design/PROJECT.md`). LumiGap retains its own academic research identity, primary brand blue (`#2f6bd8` / `#70a5ff`), domain workflows, and typography (`Inter`, `Inter Tight`, `Geist Mono`). Do not copy Linear's logo, brand assets, minified CSS, or product-specific issue tracker workflows.

## Official Sources Reviewed

1. **UI Refresh Changelog (March 12, 2026):** https://linear.app/changelog/2026-03-12-ui-refresh
2. **Behind the Latest Design Refresh ("A calmer interface for a product in motion"):** https://linear.app/now/behind-the-latest-design-refresh
3. **Linear Planning & Projects:** https://linear.app/plan
4. **Projects Documentation:** https://linear.app/docs/projects
5. **Display Options Documentation:** https://linear.app/docs/display-options
6. **How We Redesigned the Linear UI (2024 foundation):** https://linear.app/now/how-we-redesigned-the-linear-ui

## Captured Reference Screenshots

Captured directly from Linear's official public documentation and changelog on 2026-12-05 (1440×900):

- [`ui-refresh-changelog.png`](ui-refresh-changelog.png) — March 12, 2026 UI Refresh changelog preview showing calm dark surfaces, compact icon controls, and quiet property rows.
- [`behind-the-design-refresh.png`](behind-the-design-refresh.png) — Architectural framing diagram (`01: APP` → `02: LOCATION BAR` → `03: VIEW BAR` → `04: CONTENT`) illustrating layered chrome hierarchy.
- [`linear-plan.png`](linear-plan.png) — Project Overview presentation: compact top tab bar, flat document-first project title, inline muted property rows (`Properties`, `Labels`, `Resources`), and unboxed prose body.

## Key Visual Patterns Adopted for LumiGap Project Workspace

| Pattern from Linear UI Refresh | How LumiGap Adapts It |
| :--- | :--- |
| **Dimmer navigation sidebars** — chrome recedes so working content takes focus | Project Navigation sidebar & Global Rail sit on neutral recessed surfaces (`#F7F7F8` light / `#141517` dark), while Main Content sits on crisp primary surfaces (`#FFFFFF` light / `#191A1D` dark). |
| **Neutral, low-saturation grays** — warmer/cleaner neutral surfaces instead of blue-tinted slate | Replace legacy `#f8fafc`/`#0f172a`/`#e2e8f0` workspace hex overrides with scoped neutral surface tokens (`--pw-*`) while preserving LumiGap's brand blue strictly for primary CTAs, links, and focus rings. |
| **Structure should be felt, not seen** — fewer borders and nested cards | Replace card-in-card nesting, glowing status dots, and `18px–22px` radii with flat sections, `6px–8px` control radii, alignment, spacing, and hairline `1px` dividers. |
| **Consistent headers & compact view controls** (`Location Bar` → `View Bar` → `Content`) | Standardize `34px–36px` toolbar controls, compact segmented view switches, `24px` workspace page titles, and neutral selected states in sidebars (`#EEEEEF` light / `#25262A` dark) instead of loud colored pills. |
| **Quiet icons & restrained badges** | Use `16px–18px` Lucide icons without rainbow pastel icon boxes; communicate status with compact semantic icons and crisp text labels. |

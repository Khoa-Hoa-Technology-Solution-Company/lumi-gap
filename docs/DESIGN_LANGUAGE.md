# LumiGap — Design Language

> **Notice (Web vs. Mobile):** The canonical design system for the **web app (`apps/web`)** now lives in the root [`DESIGN.md`](../DESIGN.md) and [`docs/design/README.md`](design/README.md). Sections 1–10 below are retained as historical reference from the earlier LumiGlass phase (when the web app used `Be Vietnam Pro` and `backdrop-filter: blur(24px)`); actual web tokens in `apps/web/src/theme/globals.css` use "Modern Academic Minimalism" (`Inter` / `Inter Tight` / `Geist Mono`, flat surfaces) as documented in `DESIGN.md`. **Section 11 below remains the active token reference for the Flutter mobile app (`apps/flutter_mobile`).**

---

## 1. Brand & Mood

**Personality:** Serious · Trustworthy · Data-driven · Premium-academic
**Reference vibes:** Google Scholar (information density) + Notion (clarity) + Linear (polish) + Stripe Dashboard (data charts)
**Product screens:** Giữ mật độ thông tin và sự tập trung cho tìm kiếm, đọc tài liệu, dashboard và biểu mẫu.
**Homepage / landing:** Cho phép bố cục giàu chiều sâu, hình ảnh, kết nối bằng chứng và tương tác rõ ràng, dùng cùng nhận diện LumiGap. Academic không đồng nghĩa với thiết kế sơ sài hoặc giao diện cũ.
**Avoid:** Màu ngoài nhận diện · Gradient noise · Chuyển động làm gián đoạn việc đọc · Card grid lặp lại không có mục đích

**1-câu mô tả:**
> *"A research tool that respects researchers' time — dense information, calm aesthetics, and accessible in any lighting condition."*

---

## 2. Color Palette

Project hỗ trợ **cả light + dark mode** (toggle qua `next-themes`). Mỗi mode có 1 palette riêng nhưng cùng visual identity.

### 2.1. LumiGlass (web, từ 2026-11-28)

Web dùng ngôn ngữ **LumiGlass**, lấy cảm hứng từ Liquid Glass của iOS 26. Kế hoạch và lý do: [docs/design/liquid-glass-plan.md](design/liquid-glass-plan.md); concept chạy được: [docs/design/liquid-glass-concept.html](design/liquid-glass-concept.html).

**Nguyên tắc lớp:**
- **Lớp điều hướng = kính** (`glass`, `glass-strong`): header, sidebar, toast, segmented control.
- **Lớp nổi trên nội dung = kính gần đặc** (`glass-overlay`, `--overlay-bg` 97%/96%): dropdown, menu điện thoại, dialog, sheet. Một lớp kính nằm *trong* lớp kính khác (menu điện thoại trong header) không thể làm mờ trang phía sau, nên các lớp này phải gần đặc để chữ bên dưới không lộ ra. Menu điện thoại dùng nền đặc `bg-popover`, có lớp tối phía sau (bấm để đóng), Esc để đóng và khóa cuộn trang.
- **Lớp nội dung = gần đặc** (`glass-content`, `--content-bg`, độ đục 88%): card bài báo, bảng, editor, PDF, biểu đồ. Không đặt chữ dài trực tiếp lên kính.
- Nền app là **ambient wallpaper** (`components/layout/ambient-background.tsx`): vài quầng màu xanh, tím, ngọc chuyển động chậm, để kính có thứ phía sau mà làm mờ.
- Khi trình duyệt không hỗ trợ `backdrop-filter`, hoặc người dùng bật `prefers-reduced-transparency`, kính tự chuyển về nền đặc.

Token thật (`:root` trong `apps/web/src/theme/globals.css`, HSL của shadcn):

```
--background            222 33% 95%    xám lạnh rất nhạt (nằm dưới ambient)
--card / --popover      0 0% 100%
--foreground            222 47% 8%
--primary               211 100% 43%   xanh iOS đã làm đậm: chữ 5,1:1, chữ trắng trên nút 5,1:1 (AA)
--primary-foreground    0 0% 100%
--muted-foreground      218 14% 40%    6,0:1 trên --content-bg
--border / --input      220 20% 87% / 85%
--radius                1rem
--glass-bg              0 0% 100% / 0.58
--glass-bg-strong       0 0% 100% / 0.76
--glass-border          0 0% 100% / 0.72
--content-bg            0 0% 100% / 0.88
--glass-blur            24px (+ saturate 180%)
```

Không dùng lại `#0A84FF` gốc làm màu chữ hoặc nền nút: nó chỉ đạt khoảng 3,7:1.

### 2.2. Dark Mode

Token thật (`.dark` trong `globals.css`):

```
--background            225 38% 4%
--card                  224 26% 11%
--foreground            220 30% 97%
--primary               211 100% 62%   chữ xanh 6,4:1 trên --content-bg
--primary-foreground    222 47% 8%     chữ navy trên nút xanh: 6,6:1 (chữ trắng chỉ 3:1)
--muted-foreground      218 16% 68%
--glass-bg              226 24% 14% / 0.52
--glass-border          0 0% 100% / 0.12
--content-bg            224 26% 10% / 0.84
```

Vùng Community (`theme/lumi-surface.css`), Home (`--home-*`) và Projects (`--workspace-*`) không còn bảng màu riêng cho nền: các biến `--*-surface` trỏ về `--content-bg`, nền trang trong suốt, màu nhấn theo `--primary`.

### 2.3. Biểu đồ và badge điểm AI

Bảng màu biểu đồ (Recharts) và thang màu badge điểm AI không được định nghĩa thành token trong `globals.css`; màu nằm trong từng component. Bảng hex trước đây trong tài liệu này không khớp code nên đã bị gỡ. Khi thêm màu mới cho series hoặc badge, đặt thành token và ghi lại ở đây; luôn kèm số hoặc icon, không truyền đạt thông tin chỉ bằng màu.

---

## 3. Typography

### 3.1. Font Family

```
Web:        Be Vietnam Pro (self-hosted qua @fontsource/be-vietnam-pro, 400–800 + italic 400) — UI, tiêu đề, nội dung
Mobile:     Source Sans 3 (xem §11.2)
Mono:       system monospace stack (`ui-monospace, SFMono-Regular, Menlo, monospace`) — code, citation IDs, DOIs
```

Biến CSS: `--app-font`. `--forum-font` vẫn còn, là alias của `--app-font`. Be Vietnam Pro được chọn vì hình chữ gần SF Pro (SF Pro không được cấp phép cho web) và được thiết kế riêng cho dấu tiếng Việt. Tiêu đề dùng 700–800 với letter-spacing âm; nội dung dùng 400–500.

### 3.2. Type Scale

| Token | Size | Line height | Weight | Use case |
|---|---|---|---|---|
| `display`  | 48px | 56px | 700 | Hero titles (landing) |
| `h1`       | 36px | 40px | 700 | Page titles (Dashboard, Search) |
| `h2`       | 30px | 36px | 600 | Section titles |
| `h3`       | 24px | 32px | 600 | Card titles, paper titles in detail |
| `h4`       | 20px | 28px | 600 | Subsections |
| `body-lg`  | 18px | 28px | 400 | Paper abstracts (long reading) |
| `body`     | 16px | 24px | 400 | Default body text |
| `body-sm`  | 14px | 20px | 400 | Metadata, captions |
| `caption`  | 12px | 16px | 500 | Labels, badges, timestamps |
| `mono`     | 14px | 20px | 400 | DOIs, IDs, citation refs |

### 3.3. Reading Rules (Academic Specific)

- **Abstract text:** body-lg (18px) — readers will spend 30s-2min per abstract
- **Long article body** (AI report): body (16px) with 1.6 line-height
- **Max line length:** 75ch (prevents eye fatigue on 30+ page reports)
- **Vietnamese:** Be Vietnam Pro hỗ trợ đầy đủ — vẫn kiểm tra dấu và xuống dòng trong ảnh chụp thật

---

## 4. Spacing

Follow **8px grid** (Tailwind default). Each step doubles.

| Token | Value | Use case |
|---|---|---|
| `1`  | 4px  | Tight (icon-text gap, badge padding) |
| `2`  | 8px  | Close (button padding-y, list gap) |
| `3`  | 12px | Normal (input padding) |
| `4`  | 16px | Default (card padding, paragraph gap) |
| `6`  | 24px | Section (card-to-card, h-to-body) |
| `8`  | 32px | Page padding (container x-padding) |
| `12` | 48px | Hero section vertical |
| `16` | 64px | Major section break |

**Page container:**
- Desktop: `max-w-7xl` (1280px) + `px-8` (32px gutter)
- Tablet: `px-6` (24px gutter)
- Mobile: `px-4` (16px gutter)

---

## 5. Border Radius

```
sm     calc(var(--radius) - 6px) = 10px
md     calc(var(--radius) - 4px) = 12px   input
lg     var(--radius)             = 16px
xl     1.25rem                   = 20px
2xl    var(--radius-lg)          = 22px   card
3xl    var(--radius-xl)          = 28px   dialog, sheet, sidebar nổi
pill   9999px                             button, badge, header, segmented control
```

CSS riêng của từng feature theo cùng thang (codemod `apps/web/scripts/codemods/lumiglass-css.mjs`: 8→12, 10→14, 12→18, 14→20, 16→22px). Góc ≤ 7px giữ nguyên cho chip và code inline.

---

## 6. Shadows và độ sâu

Cả light và dark đều dùng shadow, vì kính cần độ sâu để tách khỏi nền. Bóng tối hơn ở dark mode.

```
shadow-glass   var(--shadow-glass)   card, header, menu đang nghỉ
shadow-float   var(--shadow-float)   dialog, sheet, dropdown, hover của card bài báo
```

Mặt kính có thêm viền sáng `inset 0 1px 0 hsl(var(--glass-highlight))` ở cạnh trên.

---

## 7. Component Patterns

### 7.1. Paper Card (Search Results)

```
┌─────────────────────────────────────────────────────────────┐
│  Title (h3, 24px, semibold, max 2 lines, ellipsis)          │
│  Authors · Journal · 2024                            [42] ★ │
│                                                              │
│  Abstract preview (body, 2 lines, line-clamp-2)...           │
│                                                              │
│  [LLM] [Education]   AI Score: 0.87 ●●●●●○         [Save] [→]│
└─────────────────────────────────────────────────────────────┘
```
- Card border 1px, rounded-lg
- Hover: subtle shadow-sm (light) / brighter border (dark)
- Click: → Paper Detail page

### 7.2. Trend Chart Card

```
┌─ Publications about "LLM in Education" ────────────────────┐
│                                                              │
│     [Line chart, X=year, Y=count, primary color]            │
│                                                              │
│  Total: 1,247 papers   ↑ 340% YoY                            │
└─────────────────────────────────────────────────────────────┘
```
- Chart: Recharts, no gridlines on light, soft on dark
- Axis labels: caption (12px) muted-foreground

### 7.3. AI Report Citation

Inline trong markdown:
```
"...recent LLMs show 45% improvement [1]. Vietnamese researchers..."
                                       ^
                            Hoverable footnote
                            Click → scroll to ref
```
- Citation `[1]` is mono font, primary color, underline on hover
- Footnote at bottom: links to paper in search

### 7.4. Empty States

```
┌─────────────────────────────────────────────────────────────┐
│                                                              │
│              📄 (lucide-react icon, 48px)                    │
│                                                              │
│           No papers found                                    │
│           Try adjusting your search filters                  │
│                                                              │
│                  [Clear filters]                             │
│                                                              │
└─────────────────────────────────────────────────────────────┘
```

### 7.5. Loading States

**KHÔNG dùng spinner** cho lists. Dùng skeleton:

```
┌─────────────────────────────────────────────────────────────┐
│  ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓                                  │
│  ▓▓▓▓▓ · ▓▓▓▓▓▓ · ▓▓▓▓                                     │
│  ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓                  │
└─────────────────────────────────────────────────────────────┘
```
- Pulse animation: 1.5s loop
- Match real layout dimensions

---

## 8. Animation Principles

Token: `--ease-spring: cubic-bezier(0.32, 0.72, 0, 1)`, `--dur-fast/base/slow/page` = 180/300/450/620ms (CSS) và `utils/motion.ts` (Web Animations API).

| Use case | Duration | Easing |
|---|---|---|
| Button press | 300ms | spring, `scale(0.96)` |
| Dialog open | 520ms | spring, nghiêng `rotateX(10°)` → 0 + scale 0.92 → 1 |
| Dropdown / menu | 300ms | spring, phóng ra từ nút (`zoom-in-90`) |
| Sheet | 450ms | spring, trượt vào |
| Chuyển trang | 560ms | spring; đi tới trang mới: trồi lên từ chiều sâu (`translateZ(-140px) rotateX(7°)` + blur); Back: lùi về từ phía trước. Forum dùng bản nhẹ, Projects không có animation |
| Settings đổi mục | 450ms | spring, `rotateY(-6°)` |
| Card tilt (`useTilt`) | theo chuột | tối đa 3–6°, chỉ chuột, trả về bằng spring |

**Luôn tôn trọng `prefers-reduced-motion`:** mọi animation ở trên đều tắt (`useReducedMotion`, `prefersReducedMotion()`, `motion-reduce:`).

**Tránh:**
- ❌ Parallax trang trí trong màn hình làm việc
- ❌ Carousel tự chạy (trừ homepage, theo quy tắc bên dưới)
- ❌ Animation chặn thao tác hoặc làm form remount

Homepage có thể dùng carousel tự lướt khi người dùng yêu cầu. Phải có nút dừng, dừng khi hover/focus, tôn trọng reduced motion và ngừng khi khu vực không được nhìn thấy. Hover, reveal và kết nối trực quan được phép nếu giúp khám phá nội dung.

### Homepage visual contract (2026-10-13)

- Dùng semantic tokens `--home-*` trong `apps/web/src/features/home/home.css` và font `--forum-font`. Nền trắng/xanh lạnh, chữ navy, accent xanh LumiGap. Không dùng nền kem, nâu hoặc bảng màu pastel riêng cho một section.
- Dùng ảnh tham khảo để hiểu bố cục, không sao chép nhận diện của website khác. Ý tưởng tiêu đề trung tâm với nội dung bao quanh phải được chuyển thành ngôn ngữ trực quan của LumiGap.
- Section câu hỏi cần thể hiện mối liên hệ giữa câu hỏi, chủ đề và bằng chứng: đường kết nối nhẹ, thẻ có phân cấp rõ, CTA nổi bật và chiều sâu có kiểm soát. Tránh các hộp nhỏ giống nhau rải trên một vùng trống lớn.
- Chữ display có thể lớn hơn type scale của dashboard. Chữ nội dung và câu hỏi vẫn dễ đọc; không dùng chữ metadata bé để thay cho nội dung chính.
- Hover/focus có thể làm thẻ nổi rõ và mở hướng khám phá. Không dùng chuyển động nền liên tục làm mất tập trung.
- Kiểm tra screenshot ở desktop, laptop nhỏ và điện thoại; không chồng nội dung trung tâm, không tràn ngang document. Mobile có thể đổi phần bao quanh thành một dải thẻ kéo ngang.

---

## 9. Iconography

**Library:** `lucide-react` (đã install). Stroke-based, consistent 24px default.

Common icons trong project:
```
Search          search
Paper           file-text
Author          user
Journal         book-open
Citation        quote
Bookmark        bookmark
Follow          bell
Trend up        trending-up
AI / sparkle    sparkles
Filter          sliders-horizontal
Theme toggle    sun / moon
Logout          log-out
```

Rule: **icon size = font size × 1**. body text 16px → icon 16px (h-4 w-4).

**Không dùng ký tự thay icon** (✕, ➔, ←, ↗, ⚙, 💡, 📄, ★, ↑/↓): luôn dùng icon `lucide-react` với `aria-hidden="true"`. Ngoại lệ là nội dung chứ không phải icon: emoji phản ứng của diễn đàn, gợi ý phím (`← / →`) và mũi tên dữ liệu "A → B". `<details>/<summary>` tự có chevron xoay theo theme (`globals.css`); bỏ bằng `data-marker="none"`.

### 9.1. Nút bấm theo theme

Nút chỉ dùng token theme, không tự đặt màu Tailwind (`bg-blue-600`, `bg-indigo-600`, gradient cyan/tím, `bg-slate-900`, `bg-foreground`...):
- Hành động chính: `<Button>` mặc định (`bg-primary text-primary-foreground`).
- Trạng thái chọn / nhấn nhẹ: `bg-primary/10 text-primary`, hover `bg-primary/15`.
- Hành động xóa / nguy hiểm: `variant="destructive"` hoặc `bg-destructive/10 text-destructive`.
- Màu ngữ nghĩa thành công / cảnh báo (emerald, amber) được giữ.
- Nút viết bằng CSS riêng của feature dùng `hsl(var(--primary))`, `hsl(var(--primary-foreground))`.

Codemod để đồng bộ lại khi có code mới: `node apps/web/scripts/codemods/lumiglass-buttons.mjs` (TSX) và `python apps/web/scripts/codemods/lumiglass-css-buttons.py` (CSS). Cả hai chạy lại nhiều lần vẫn cho cùng kết quả.

---

## 10. Accessibility Baseline

- **Contrast:** All text ≥ WCAG AA (4.5:1 for body, 3:1 for h1-h4)
- **Focus rings:** Visible 2px ring on `:focus-visible` (default shadcn)
- **Keyboard nav:** Tab order logical, escape closes modals
- **Screen reader:** All interactive elements have labels (icon-only buttons → `aria-label`)
- **Color reliance:** NEVER convey info by color alone — pair with icon/text (AI Score badge has color + number)

---

## 11. Mobile (Flutter)

Mobile client là Flutter (`apps/flutter_mobile`, Dart); app React Native/Expo cũ đã bị gỡ.

**Mobile không tự đồng bộ với web.** Token mobile là hằng số Dart, không đọc CSS variables. Bảng dưới được chọn theo màu web dùng nhiều nhất (chế độ sáng) và theo bộ `.lumi-surface` (chế độ tối), rồi được ghi tay vào code. Đổi màu hoặc cỡ chữ ở web không làm mobile đổi theo, và ngược lại: phải sửa cả hai nơi, và sửa luôn bảng này cùng test `test/theme_tokens_test.dart`.

- Team test trên Android (emulator hoặc thiết bị thật); khung thiết kế Pixel 6 (412×892dp). Code Flutter vẫn đa nền tảng.
- Touch target tối thiểu 48dp (Material 3).
- Giữ các nguyên tắc chung: skeleton thay spinner cho danh sách, không truyền đạt thông tin chỉ bằng màu, hỗ trợ light và dark, chịu được cỡ chữ hệ thống 1,3 ở bề rộng 320dp.
- Icon là **Lucide** (`lucide_icons_flutter`, cùng bộ `lucide-react` của web), gọi qua `LucideIcons.*`. Chỗ duy nhất Lucide không có (sao đánh giá tô đầy) nằm trong `LumiIcons` (`lib/core/widgets/lumi/lumi_icons.dart`) kèm lý do. Không dùng icon gợi "AI" (lấp lánh, đũa phép, robot, bộ não, tia sét).

### 11.1. Token màu mobile

Nguồn: `lib/core/theme/app_colors.dart` (hằng số), `lib/core/theme/lumi_colors.dart` (`context.lumi`), `lib/core/theme/app_theme.dart` (`ColorScheme` và theme component). Màn hình đọc màu qua `Theme.of(context).colorScheme` hoặc `context.lumi`, không viết hex trong màn hình.

| Token (`context.lumi`) | Ý nghĩa | Sáng | Tối |
|---|---|---|---|
| `background` | Nền trang | `#F5F7FB` | `#020817` |
| `surface` | Card, sheet, thanh tab | `#FFFFFF` | `#0F172A` |
| `surfaceMuted` | Chip, nền phụ, hàng xen kẽ | `#F1F5F9` | `#1E293B` |
| `line` | Viền, divider | `#E2E8F0` | `#1E293B` |
| `foreground` | Chữ chính | `#0F172A` | `#F1F5F9` |
| `foregroundSecondary` | Chữ phụ đậm (mô tả) | `#475569` | `#CBD5E1` |
| `muted` | Chữ mờ (metadata, thời gian) | `#5F6F85` | `#94A3B8` |
| `primary` | Nút chính, link, tab đang chọn | `#2563EB` | `#60A5FA` |
| `primaryPressed` | Trạng thái nhấn | `#1D4ED8` | `#93C5FD` |
| `onPrimary` | Chữ trên nền `primary` | `#FFFFFF` | `#020817` |
| `primarySoft` | Nền nhạt của chip và badge chính | `#EFF4FF` | `#172554` |
| `error` / `onError` | Lỗi / chữ trên nền lỗi | `#DC2626` / `#FFFFFF` | `#F87171` / `#020817` |
| `success` | Thành công | `#15803D` | `#4ADE80` |
| `warning` | Cảnh báo | `#B45309` | `#FBBF24` |
| `focus` | Viền focus (2px) | `#2563EB` | `#60A5FA` |

Quy tắc đi kèm:

- **Chữ mờ trên nền phụ:** từ B+ (`muted` #5F6F85), `muted` trên `surfaceMuted` đạt 4,68:1 ở chế độ sáng, nhưng vẫn ưu tiên `foregroundSecondary` hoặc `foreground` trên `surfaceMuted`. Chữ và spinner của nút bị khóa (nền `surfaceMuted`) dùng `foregroundSecondary`.
- Các cặp sau đều ≥ 4,5:1 ở cả hai chế độ và được test: `foreground`/`background`, `foreground`/`surface`, `muted`/`surface`, `muted`/`background`, `foregroundSecondary`/`surface`, `foregroundSecondary`/`surfaceMuted`, `onPrimary`/`primary`, `primary`/`primarySoft`, `error`/`surface`, `success`/`surface`, `warning`/`surface`, `onError`/`error`.
- **Thang bo góc (khoá):** 4 (khối nhỏ), 6 (chip, badge), 8 (card, nút, ô nhập, ô số liệu), 12 (bottom sheet, dialog, bong bóng chat), 999 (avatar, pill, nhãn ngày). 2 và 3 chỉ dùng cho thanh tiến độ hay tay kéo cao 4–6dp (bằng nửa chiều cao để bo tròn). Không đặt `shape` riêng cho dialog/sheet: theme đã có sẵn. Khoảng cách theo lưới 4/8, lề trang 16.
- **Màu biểu đồ:** `LumiChart.series` (`lib/core/theme/lumi_chart.dart`) là đúng bảng màu biểu đồ xu hướng của web (`apps/web/src/features/trends`): `#2563EB`, `#10B981`, `#F59E0B`, `#8B5CF6`, `#EC4899`, `#3B82F6`; lấy theo chỉ số bằng `LumiChart.seriesAt(i)`. Biểu đồ luôn có chú thích hoặc nhãn, không phân biệt chuỗi chỉ bằng màu. Đây là chỗ duy nhất được dùng nhiều màu ngoài màu chính.
- **Huy chương xếp hạng:** `LumiMedal.forRank(rank)` cho hạng 1–3 (vàng `#F59E0B`, bạc `#64748B`, đồng `#B45309`), chữ trên huy chương lấy từ `LumiMedal.onRank(rank)` và giữ nguyên ở cả sáng lẫn tối: chữ tối trên vàng (8,3:1), chữ trắng trên bạc (4,8:1) và đồng (5,0:1). Hạng khác dùng cặp `primary`/`primarySoft`. Số hạng luôn được viết ra cạnh màu.
- **Chữ trên nền nhạt:** trên `surfaceMuted` hay `primarySoft` dùng `foregroundSecondary`, không dùng `muted` (sát ngưỡng 4,5:1). Nhãn trạng thái dùng `LumiChip` (cặp màu đã test), không tự pha nền `màu.withValues(alpha: 0.1)` + chữ cùng màu (dưới 4,5:1).
- **Màu trạng thái chỉ dùng khi đúng nghĩa trạng thái:** `success`/`error`/`warning` không dùng làm màu trang trí cho icon section, nhãn chủ đề hay số đếm (những chỗ đó dùng `primary` hoặc `muted`). Ví dụ: hàng đợi có job lỗi hiện `error` dù không tồn đọng; lượt sync `succeeded` là `success`, `running` là `primary`.
- Chế độ sáng: card dùng elevation 0 và viền `line`. Chế độ tối không dùng bóng.
- **Thanh trạng thái:** `AppBarTheme.systemOverlayStyle` đặt theo theme (icon tối ở chế độ sáng, sáng ở chế độ tối). Từ B+ nền `AppBar` trong suốt để thấy ánh sáng của trang; vì `systemOverlayStyle` được đặt rõ nên Android không còn tự đoán màu icon từ nền (lỗi icon trắng trên trang sáng trước đây). `AppBar` tự đặt `systemOverlayStyle` khác thì phải giữ quy tắc trên.
- Thông báo trạng thái luôn có icon và chữ: thành công dùng `success`, lỗi dùng `error`, cảnh báo dùng `warning`, thông tin trung tính dùng `foregroundSecondary`.

### 11.2. Chữ mobile

Font **Source Sans 3**, đóng gói bản TTF tĩnh (400, 500, 600, 700, italic 400) trong `assets/fonts/` cùng giấy phép OFL. Thang chữ thu gọn so với web (web tính cho desktop), đọc qua `Theme.of(context).textTheme`:

| Vai trò Material | Dùng cho | Cỡ / dòng / độ đậm |
|---|---|---|
| `displaySmall` | Số nổi bật của một màn (`LumiHeroMetric`) — tối đa một lần/màn | 36 / 44 / 700 |
| `headlineMedium` | Lời chào Trang chủ | 28 / 36 / 700 |
| `headlineSmall` | Tiêu đề trang | 24 / 32 / 600 |
| `titleLarge` | Tiêu đề mục | 20 / 28 / 600 |
| `titleMedium` | Tiêu đề card, tiêu đề bài báo trong danh sách | 16 / 24 / 600 |
| `bodyLarge` | Nội dung mặc định | 16 / 24 / 400 |
| `bodyMedium` | Metadata, mô tả ngắn | 14 / 20 / 400 |
| `bodySmall` | Chú thích | 12 / 16 / 400 |
| `labelLarge` | Chữ trên nút | 14 / 20 / 600 |
| `labelMedium` | Badge, nhãn, thời gian | 12 / 16 / 500 |

Đoạn đọc dài (abstract, báo cáo) dùng `bodyLarge` với `height: 1.6`. Không chặn cỡ chữ hệ thống.

### 11.3. Component dùng chung (`lib/core/widgets/lumi/`)

Màn mới dựng từ các component này thay vì tự vẽ `Container` + `BoxDecoration`:

| Component | Dùng cho |
|---|---|
| `LumiCard` | Card viền `line`, bo 12, có `onTap` tuỳ chọn (ripple theo bo góc) — chỉ cho nội dung nổi bật |
| `LumiTextField`, `bareInputDecoration()` | Ô nhập có nhãn, lỗi dưới ô, hiện/ẩn mật khẩu; `bareInputDecoration` cho ô nằm sẵn trong một khung (tránh viền lồng viền) |
| `LumiChip` | Nhãn trạng thái/vai trò với `LumiChipTone` (primary, neutral, success, warning, error) |
| `LumiAvatar` | Avatar chữ cái đầu khi không có ảnh |
| `LumiListRow`, `LumiRowGroup` | Dạng danh sách của mọi màn: một card bo 12, các dòng ngăn bằng đường kẻ thụt 16 |
| `LumiSegmentedTabs` (`lumi_controls.dart`) | Lựa chọn chính của màn (2–4 mục): rãnh `surfaceMuted`, mục chọn là ô `surface` nổi; ô chạm cao 48 |
| `LumiFilterButton` | Nút 48×48 mở sheet bộ lọc; badge đếm bộ lọc đang bật, ẩn khi 0 |
| `LumiSearchButton` | Ô tìm kiếm 52dp mở màn Search |
| `LumiShortcutTile` | Lối tắt: ô icon 56 nền `primarySoft` + nhãn |
| `LumiSparkline` (`lumi_data.dart`) | Đường giá trị theo năm **thật**; dưới 3 điểm thì không vẽ |
| `LumiHeroMetric` | Nhãn nhỏ + số lớn (`displaySmall`, số dạng bảng) + đơn vị |
| `TrendVerdictPill` (`features/trends/components/trend_verdict.dart`) | Pill verdict: nền nhạt màu verdict, icon màu verdict, chữ màu `foreground` (đọc được ở sáng/tối) |
| `LumiSectionHeader` | Tiêu đề mục + hành động "Xem tất cả" |
| `LumiSkeleton`, `LumiPageSkeleton` | Chỗ chờ tải tĩnh theo hình nội dung (không shimmer); bản `Page` làm cả thân màn/tab |
| `LumiEmptyState`, `LumiErrorState` | Trạng thái rỗng (lý do + hành động) và lỗi (thông điệp dịch + Thử lại) |
| `LumiBrandLogo` | Logo LumiGap thật (bản sáng/tối từ `assets/branding/`) |
| `LumiPageScaffold` (`lumi_bplus.dart`) | `Scaffold` của mọi màn: nền trang với ánh sáng xanh/tím/bạc hà phía trên (`LumiAmbientGlow`), cùng tham số với `Scaffold`. Ánh sáng được đo trong `test/glow_contrast_test.dart`: dưới thanh tiêu đề 88dp chữ `muted` và `primary` vẫn ≥ 4,5:1, chữ `foregroundSecondary` ≥ 4,5:1 ở mọi điểm |
| `LumiHeroAppBar` | Tiêu đề lớn của tab gốc trên nền trang, dòng `LumiEyebrow` phía trên tuỳ chọn |
| `LumiGlass` | Kính mờ (trắng 76%, blur 20) chỉ cho thanh điều hướng, ô tìm kiếm, nút nổi và thanh hành động nổi; card luôn đặc |

**Đủ 4 trạng thái** cho mọi màn đọc dữ liệu: đang tải (skeleton; vòng xoay `AppLoading` chỉ dành cho việc đang chạy chưa có hình dạng kết quả, như xếp job hay LLM đang chạy), có dữ liệu, rỗng (nói vì sao và làm gì tiếp), lỗi (thông điệp từ `failureMessageKey(e)` trong `lib/core/errors/failure_message.dart`, không bao giờ hiện exception thô).

**Thao tác ghi:** khoá nút khi đang gửi (chống bấm hai lần), hỏi xác nhận trước thao tác mất dữ liệu hay quyền (`ConfirmDialog`, `isDestructive: true`), kiểm tra `mounted` sau mỗi `await`, gửi `newIdempotencyKey()` khi tạo mới, và luôn báo lỗi bằng SnackBar màu `error`.

**Giao diện ít chữ, rõ thứ bậc (TORI-69, mockup đã duyệt 2026-11-15):** nội dung trước, điều khiển thu gọn (ô tìm + một `LumiSegmentedTabs`, còn lại vào sheet qua `LumiFilterButton`); số liệu thành hình khi có dữ liệu thật (số lớn, `LumiSparkline`, pill verdict), luôn kèm chữ/dấu; mỗi dòng một chạm chính (mở chi tiết), hành động phụ trong chi tiết/sheet; bỏ tagline và câu giải thích, cần thì để sau icon (i); danh sách là `LumiRowGroup`; mục rỗng trên Trang chủ ẩn đi; lề màn 20, giữa mục 24–28; tiêu đề bài báo tối đa 2 dòng.

**Bố cục và lối vào (TORI-69, D10):** mỗi chức năng **một lối vào chính** — Trends/Gaps/Reports/Rankings ở hàng lối tắt Trang chủ; Bookmark và Bài của tôi ở Hồ sơ; Nộp bài trong Bài của tôi; Thông báo ở chuông. Ô số liệu không phải lối vào thứ hai. **Trang chủ** là phần của người dùng (việc cần làm, xu hướng, dự án, gợi ý, cộng đồng); **Khám phá** là phần khám phá chung (ô tìm, từ khoá mới nổi, bài mới) — hai tab không lặp nội dung. Một chức năng một tên ("Rankings", "Admin sync"). Màn trùng chức năng thì bỏ, link cũ chuyển hướng (`/keyword/:kw` → `/search?q=`). Mobile giữ việc xem nhanh / theo dõi / phản hồi nhanh; soạn thảo dài, cấu hình, quản trị ở web.

**Chữ phải đúng sự thật:** không nêu tên nhà cung cấp mô hình ("Gemini") hay thuật ngữ nội bộ ("RAG", "Workbench") trên giao diện — người dùng có thể dùng kết nối AI riêng, và việc tìm tài liệu là của hệ thống tìm kiếm, không phải mô hình. Nội dung do AI tạo vẫn ghi rõ "AI". Không câu cố định nào được trình bày như dữ liệu (nhật ký, số liệu, lý do). Nhãn trạng thái lấy đúng giá trị API (`paper_request_state.dart`, `notificationIcon`, `ReportState`), không đoán theo chuỗi con của chữ.

**Thao tác xoá trong danh sách:** nút có `tooltip` + hỏi xác nhận (nút xác nhận nói đúng việc: "Remove"), chặn bấm 2 lần, chỉ bỏ khỏi danh sách sau khi server xác nhận, lỗi thì báo và tải lại. Không vuốt-để-xoá (TalkBack không dùng được, dòng biến mất trước khi biết kết quả).

**Bộ lọc danh sách:** lựa chọn chính dùng `LumiSegmentedTabs` (trước đây `SegmentedButton`), không tự vẽ tab hay chip. Sheet bộ lọc sửa trên bản nháp và chỉ áp dụng khi bấm "Apply"; đóng cách khác thì không đổi gì. Ô tìm kiếm gửi sau khi ngừng gõ 350ms.

**Xu hướng:** nhãn, thứ tự và câu "tăng mạnh nhất" chỉ dựa vào `classification` của API (Rising/Stable/Declining/Insufficient data, kèm độ tin cậy và %/năm); growth và momentum là số mô tả, không bao giờ dùng để gắn nhãn hay xếp hạng. Không vẽ đường xu hướng cạnh chủ đề chưa có kết luận. Tab So sánh tra verdict theo tên trong danh sách tổng quan, không có thì ghi "chưa có kết luận", không mặc định "chưa đủ dữ liệu".

**Chuyển động (B+):** chỉ dùng khi nói lên điều gì đó (bấm vào đâu, cái gì đổi), ease-out `Cubic(0.23, 1, 0.32, 1)`: card bấm được co 0,97 trong 120ms (`LumiPressable`, nhả khi ngón tay bắt đầu cuộn); viên chọn tab trượt 280ms; lưu bài "bật" 220ms kèm rung nhẹ, chỉ khi người dùng vừa lưu (`LumiPop`); hàng của danh sách ngắn hiện lên 8px/260ms, cách nhau 40ms, tối đa 8, chỉ lần tải đầu (`LumiRise`, không dùng trong danh sách cuộn lười vì hàng dựng lại khi cuộn); chuyển trang và chuyển tab theo mặc định nền tảng. Tất cả tắt khi hệ thống yêu cầu giảm chuyển động. Skeleton đứng yên.

### 11.4. Điều hướng mobile

Năm tab trong thanh điều hướng nổi bằng kính (`LumiFloatingNavBar`), mỗi tab có icon Lucide và nhãn: Trang chủ, Khám phá, Dự án, Cộng đồng, Hồ sơ; tab đang mở là viên xanh có chữ. Thông báo là nút chuông trên AppBar của ba tab đầu (badge số chưa đọc, `9+` khi hơn 9), mở màn riêng ngoài thanh tab. Nút Back của Android ở tab khác Trang chủ thì về Trang chủ; ở Trang chủ thì thoát app.

### 11.5. Phạm vi hiện tại

- **Mọi màn đã theo token** (TORI-68): không còn `Color(0x…)` hay `fontSize:` nào ngoài `lib/core/theme/` (trước đó 542 và 317 chỗ). Màn hình đọc màu qua `context.lumi`, chữ qua `Theme.of(context).textTheme`; chỗ không có `Theme` (hàm tiện ích) dùng `context.type` (thang chữ không màu, `AppTypography.metrics`).
- **Test chặn:** `test/design_guard_test.dart` quét `lib/` (trừ `lib/core/theme/`) và báo `file:dòng` khi có: hex `Color(0x…)`, `Color.fromARGB/fromRGBO`, màu `Colors.<tên>` (trừ `transparent`), `fontSize:`, icon gợi AI (Material `auto_awesome`, `smart_toy`, `bolt`, `flash_on`, `magic_button`, `psychology`; Lucide `sparkle(s)`, `wand(Sparkles)`, `bot`, `brain`, `zap`), icon Material ngoài `LumiIcons`, bán kính ngoài thang ở 11.1 (kể cả hex xuống dòng `Color(
 0x…)`), file màn hình (`presentation/`, `components/`) quá 500 dòng, `TabBar` không cuộn (chữ tab bị cắt ở 320dp không phải lỗi overflow nên test layout không bắt), `AppLoading` ngoài danh sách cho phép. Ngoại lệ phải sửa luật trong test kèm lý do, không lách. Bảng token và thang chữ được khoá bằng `test/theme_tokens_test.dart`.
- **Test ma trận** `test/screen_matrix_test.dart`: mọi màn (có test bắt màn mới quên thêm) chạy với dữ liệu giả sáng/tối × en/vi × (412dp, 320dp cỡ chữ 1,3); không tràn, không exception, và **độ tương phản thực tế** của từng đoạn chữ với nền phía sau nó (`test/support/readable_text.dart`: dò nền trên cây render, trộn lớp bán trong suốt) đạt 4,5:1, chữ lớn và icon 3:1, chữ của control bị vô hiệu được miễn. Các tab Chi tiết dự án chạy cùng bộ đo trong `project_detail_screen_test.dart`.
- Mọi màn đã dịch được (xem 11.6).

### 11.6. Ngôn ngữ mobile (vi/en)

- Hai ngôn ngữ: Tiếng Việt và English. Mặc định theo ngôn ngữ ưu tiên đầu của điện thoại (vi thì vi, còn lại en) và đổi theo khi người dùng đổi ngôn ngữ điện thoại lúc app đang chạy; người dùng có thể chọn cố định ở Hồ sơ → Ngôn ngữ (lưu trong secure storage).
- **Thêm chuỗi:** viết chuỗi **tiếng Anh** làm khóa, `context.t('Save changes')`; có tham số thì `context.t('Hello, {{name}}', {'name': n})` (placeholder `{{name}}` giống web); số nhiều thì `context.plural(n, one: '{{count}} paper', other: '{{count}} papers')`. Rồi thêm bản dịch vào `lib/core/i18n/translations_vi.dart` (ưu tiên đúng câu web đã dùng cho cùng khóa để thuật ngữ hai bên thống nhất). Thiếu bản dịch thì app hiện tiếng Anh.
- Chuỗi nằm trong model, enum hay hằng (không có `BuildContext`) bọc bằng `tk('…')` để trả về khóa, rồi hiển thị bằng `context.t(giáTrị)`. Ngoài cây widget dùng `trNow`. Không dịch chữ do server trả.
- **Test chặn lỗi:** `test/i18n_test.dart` quét `lib/` và báo tên khóa + file khi (a) khóa không có bản dịch vi, (b) bản dịch thừa hoặc lệch placeholder, (c) có `Text('…')` hay `labelText`/`hintText`/`tooltip`/… viết thẳng. Chuỗi không cần dịch (tên riêng, ký hiệu) ghi `// i18n-ignore: <lý do>` ngay trên dòng đó.
- Ngày giờ: `relativeTime(time, locale)` và `formatShortDate(time, locale)` (`dd/MM/yyyy` ở vi, `Nov 9, 2026` ở en); không tự ghép chuỗi ngày trong widget.

---

## 12. Implementation Checklist

Trước khi build component mới, đối chiếu:

- [ ] Color tokens dùng từ CSS variables, KHÔNG hard-code hex
- [ ] Spacing dùng Tailwind classes (p-4, gap-6...), KHÔNG `style={{padding}}`
- [ ] Typography token (text-base, text-lg...), KHÔNG `style={{fontSize}}`
- [ ] Component dùng shadcn primitive nếu có (Button, Card, Input...)
- [ ] Test cả light + dark mode (`<html class="dark">`)
- [ ] Responsive (sm:, md:, lg: breakpoints)
- [ ] Có loading state (skeleton)
- [ ] Có empty state (cho lists)
- [ ] Có error state (cho async)
- [ ] Keyboard accessible

---

## 13. Tham Khảo Bên Ngoài (Inspirations)

| Aspect | Reference |
|---|---|
| Information density | Google Scholar, arXiv |
| Card design | Notion database views |
| Dark mode aesthetic | Linear, Vercel dashboard |
| Charts | Stripe Dashboard, Posthog |
| AI report layout | Notion AI, Perplexity answers |
| Search filters | Algolia, GitHub code search |

---

## 14. Source of Truth Cho Theme

CSS variables nằm trong:
```
apps/web/src/theme/globals.css                       (web — đã wire next-themes)
apps/flutter_mobile/lib/core/theme/app_colors.dart   (mobile Flutter: hằng số màu)
apps/flutter_mobile/lib/core/theme/app_theme.dart    (mobile Flutter: ColorScheme và theme component)
apps/flutter_mobile/lib/core/theme/lumi_chart.dart   (mobile Flutter: màu biểu đồ = web, màu huy chương)
```

Đổi màu web → sửa `globals.css`; component dùng token sẽ tự cập nhật. Mobile sửa riêng trong file Dart và không tự theo web (xem §11).

---

## 15. Decision Log

### Project workspace (2026-10-13)

- Danh sách dự án nằm bên trái để đổi dự án và mở nội dung ngay bên phải.
  `/projects` mở sẵn dự án cập nhật gần nhất chưa lưu trữ. Dùng tab ngang cho
  các mục của dự án; trên điện thoại hoặc vùng nội dung hẹp, dùng select có nhãn.
  Trên điện thoại, danh sách dự án cũng chuyển thành bộ chọn phía trên nội dung.
- Danh sách dự án trình bày tên, mục tiêu và thao tác mở dự án rõ ràng; số bài báo
  và thành viên là dữ liệu thực, không thêm biểu đồ hoặc số liệu trang trí.
- Tiêu đề dự án 36px desktop, 32px mobile; nội dung và thao tác chính 16–18px.
  Giữ Source Sans 3 và màu xanh/navy LumiGap, có light/dark cùng cấu trúc.
- Empty state phải có đường bắt đầu: tìm tài liệu, chọn bài đã lưu hoặc thêm DOI.
  Căn trái lời giới thiệu và nút tìm chính; bài đã lưu và DOI là hai hàng thao tác
  phụ có mô tả cụ thể. Tiêu chí sàng lọc và hướng dẫn nằm cạnh phần thêm tài liệu
  trên màn hình rộng, chuyển xuống dưới khi vùng nội dung hẹp.
- Literature dùng xanh cho tìm bài và DOI, cam dịu cho bài đã lưu và tiêu chí
  sàng lọc. Nhấn màu ở icon, thao tác và trạng thái hover/focus; tiêu đề navy,
  nội dung trung tính, nền trang trắng tinh. Không phủ màu rộng lên workspace.
- Bài báo trong dự án hiển thị thành các hàng rộng, không chia đôi danh sách
  và phần đọc. Toolbar chỉ giữ tìm kiếm và một bộ chọn trạng thái sàng lọc;
  mặc định xếp theo bài mới thêm. Số lượng chỉ xuất hiện ở dòng tóm tắt dưới
  tiêu đề, không lặp bằng thẻ thống kê, tab trạng thái hay thanh tiến độ.
  Không thêm bộ lọc nâng cao và bộ chọn sắp xếp nếu chưa được yêu cầu.
  Bấm vào bài mở cửa sổ đọc với tóm tắt, ghi chú và quyết định
  sàng lọc. Cửa sổ nền trắng tinh ở light mode, chữ nội dung 16–17px; phần đọc
  cuộn độc lập để thao tác sàng lọc luôn nhìn thấy. Checkbox chọn nhiều bài
  tách khỏi thao tác mở bài; đóng cửa sổ trả focus về hàng đã chọn hoặc ô tìm.
- Sidebar dự án ưu tiên ô tìm kiếm, sau đó là danh sách sắp theo cập nhật gần nhất.
  Chỉ giữ tiêu đề, nút Tạo, ô tìm và danh sách; không thêm bảng lọc quyền sở hữu,
  trạng thái hay sắp xếp trừ khi người dùng yêu cầu. Bỏ tham số lọc cũ trong URL
  để tránh ẩn dự án khi không còn điều khiển tương ứng. Tìm kiếm hỗ trợ nhiều từ
  không cần đúng thứ tự, khoảng trắng thừa hoặc dấu tiếng Việt. Giữ dự án và tab
  đang mở khi tìm hoặc xóa từ khóa. Số bài báo và thành viên ghi kèm danh từ.
- Giảm cảm giác cứng: bỏ nhãn Workspace và Research project lặp, icon có khung,
  đường kẻ dọc và footer đếm khi chưa lọc. Tab chọn dùng nền xám trung tính nhỏ;
  chỉ giữ đường phân cách giúp nhận biết navigation và tiêu chí sàng lọc.
- Navigation dự án chia hai nhóm có nhãn: Nghiên cứu theo thứ tự Tài liệu,
  Cơ hội nghiên cứu, Sản phẩm, Gửi bài; Cộng tác theo thứ tự Trò chuyện,
  Thành viên, Đóng góp, Hỗ trợ học thuật. Giữ từng mục mở bằng một lần bấm;
  dùng hai hàng gọn, chữ dễ đọc và gạch chân ở mục đang chọn. Trên điện thoại,
  bộ chọn trang giữ nguyên hai nhóm và thứ tự đó.
- Không bọc toàn bộ workspace trong khung bo tròn lớn. Dùng độ tương phản nền,
  đường phân cách và khoảng cách để tạo phân cấp, không làm giao diện nhạt và nhỏ.

| Date | Decision | Reason |
|---|---|---|
| 2026-05-25 | Dual-mode (light + dark) | Academic users đọc paper dài → cần light. Dark cho premium feel |
| 2026-05-25 | Inter làm primary font (đã thay) | Web dùng Be Vietnam Pro, mobile dùng Source Sans 3 (xem §3.1) |
| 2026-05-25 | `--radius: 0.75rem` (đã thay) | Hiện `--radius: 1rem` trong `globals.css` (LumiGlass, xem §5) |
| 2026-05-25 | Recharts cho charts | Already in package.json, React-friendly, theme-aware |
| 2026-05-25 | Skeleton thay vì spinner | List-heavy app, skeleton giảm perceived load time |
| 2026-11-28 | Web chuyển sang LumiGlass (kính kiểu iOS 26, Be Vietnam Pro, chuyển cảnh 3D) | Theo yêu cầu refactor UI; giữ chữ dài trên lớp nội dung gần đặc và đạt WCAG AA (xem §2.1, §8) |

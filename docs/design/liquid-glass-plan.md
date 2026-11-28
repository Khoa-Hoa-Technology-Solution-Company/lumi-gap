# Kế hoạch refactor UI: "LumiGlass" (phong cách iOS 26 Liquid Glass)

Concept chạy được: [liquid-glass-concept.html](liquid-glass-concept.html) (mở bằng trình duyệt).

## Trạng thái (2026-11-28)

Giai đoạn 0–7 đã triển khai. Các điểm lệch so với kế hoạch ban đầu:

- **Màu primary:** `#0A84FF` gốc không đạt WCAG AA (chữ 3,7:1). Light mode dùng `211 100% 43%`; dark mode dùng `211 100% 62%` kèm chữ navy trên nút. Chi tiết ở [DESIGN_LANGUAGE.md §2](../DESIGN_LANGUAGE.md).
- **Chuyển trang:** app dùng `BrowserRouter`, nên chỉ có hiệu ứng trang mới xuất hiện (có hướng, 3D). Hiệu ứng trang cũ rời đi cần chuyển sang `createBrowserRouter` cùng View Transitions; đó là thay đổi kiến trúc, nên để thành việc riêng.
- **Codemod:** `apps/web/scripts/codemods/lumiglass-surfaces.mjs` (class card, input và nền trang trong `.tsx`) và `lumiglass-css.mjs` (bo góc, nền trắng trong CSS của các feature). Cả hai chạy lại nhiều lần vẫn an toàn; nên chạy lại sau khi merge các nhánh UI khác.
- **Còn lại có chủ đích:** cặp nền lõm `bg-slate-50 dark:bg-slate-900` bên trong card; mobile Flutter (ngoài phạm vi).

## 1. Hiện trạng `apps/web`

- 712 file `.tsx`, khoảng 28.500 dòng CSS (riêng `theme/globals.css` có 1.450 dòng), khoảng 19.700 `className`.
- Tailwind **3**, React **18**, shadcn/ui trên Radix, `next-themes`, `tailwindcss-animate`.
- Font hiện tại: Source Sans 3. Bo góc `--radius: 0.5rem`.
- `RouteTransition` chỉ fade nhẹ 4px trong 180ms, và cố ý bỏ qua `/projects` cùng forum.

Kết luận: không thể sửa tay từng trang. Cách duy nhất khả thi là **đổi token và component gốc trước**, để phần lớn trang tự đổi theo, sau đó mới tinh chỉnh từng trang.

## 2. Chọn template / thư viện

| Lựa chọn | Ưu | Nhược với repo này |
|---|---|---|
| [Ein UI](https://ui.eindev.ir/) | Radix + shadcn registry, giống stack hiện tại | Cần Tailwind v4 |
| [liquidcn](https://github.com/nelsonmandeladev/liquidcn) | Tab bar có "lens" trượt, menu mọc ra từ nút giống iOS 26, không cần thư viện animation | Cần Tailwind v4, mới có ít component |
| [Liqui](https://liquidglassdesign.com/blog/liquid-glass-react-components) | 38 component, hợp với shadcn | Tailwind v4, nền Base UI (không phải Radix) |
| [SheenUI](https://lokendra-builds.github.io/sheenui/) | 86 component + chart, MIT | Cần **React 19.2** + Tailwind v4 |
| [liquid-glass-cli](https://github.com/aryankholqi/liquid-glass-cli) | Khúc xạ thật (SVG filter) | Chỉ chạy tốt trên Chromium, tốn GPU |

**Đề xuất:** tự dựng design system **LumiGlass** ngay trên Tailwind 3 + shadcn hiện có, **mượn pattern** (lens trượt, menu mọc ra từ nút, sheet nổi) từ liquidcn và Ein UI. Copy code mẫu chỉ sau khi đã kiểm tra license. Không nâng cấp Tailwind v4 / React 19 cùng đợt này: gộp hai việc lớn làm một khiến rủi ro nhân đôi. Có thể nâng cấp sau như một PR riêng.

Lý do: khúc xạ thật bằng SVG không chạy trên Safari/Firefox, nên bản nào cuối cùng cũng phải quay về `backdrop-filter: blur() saturate()`. Bản fallback đó chính là thứ concept đang dùng, và nó chạy được trên Tailwind 3.

## 3. Ngôn ngữ thiết kế

**Nguyên tắc lớp (theo hướng dẫn Liquid Glass của Apple):**
- *Lớp điều hướng = kính*: header, sidebar, tab bar, segmented control, dropdown, dialog/sheet, toast.
- *Lớp nội dung = gần đặc* (độ mờ đục 86%): card bài báo, bảng, editor, PDF, biểu đồ. Ứng dụng học thuật có nhiều chữ, đặt kính lên nội dung sẽ khó đọc.
- Nền có các "blob" màu chuyển động chậm để kính có thứ phía sau mà khúc xạ.

**Token mới** (thay cho phần `:root` / `.dark` trong `globals.css`):
- `--glass`, `--glass-strong`, `--glass-border`, `--content`, `--shadow-glass`
- Bo góc: `--r-md 16px`, `--r-lg 22px`, `--r-xl 28px`, `--r-pill`; nút và input dạng pill
- Motion: `--spring: cubic-bezier(.32,.72,0,1)`, thời lượng 250 / 450 / 620ms
- Màu nhấn: xanh hệ thống `#0A84FF` + tím `#5E5CE6`

**Font:** SF Pro **không được phép** dùng trên web (license của Apple chỉ cho nền tảng Apple). Đề xuất **Be Vietnam Pro**: hình chữ gần SF, được thiết kế riêng cho dấu tiếng Việt, đậm từ 400 đến 800. Tiêu đề dùng 800 với letter-spacing âm, nội dung 500. Self-host file woff2 trong `assets/fonts/`, giống cách đang làm với Source Sans 3. Phương án thay thế: Inter.

**Chuyển cảnh 3D:**
- Trang cũ lùi vào trong (`translateZ(-180px) rotateX(8deg) scale(.94)` + blur), trang mới lao ra từ phía trước, các khối con xuất hiện so le 60ms.
- Card nghiêng theo con trỏ (tối đa 6°), nút "phồng" khi nhấn, sheet mở bằng lò xo kèm nghiêng.
- Triển khai bằng **View Transitions API** (Chrome, Edge, Safari 18) và fallback Web Animations cho trình duyệt còn lại, mở rộng từ `RouteTransition` hiện có. Không thêm thư viện nặng.
- Giữ các ngoại lệ hiện có (projects, forum, form không remount) và tôn trọng `prefers-reduced-motion`.

## 4. Lộ trình (mỗi giai đoạn là một PR)

| # | Giai đoạn | Phạm vi | Kết quả |
|---|---|---|---|
| 0 | Concept + duyệt | File HTML này | Chốt màu, font, độ mờ, độ mạnh của chuyển động |
| 1 | Nền tảng | `theme/globals.css` (token), `tailwind.config` (radius, shadow, keyframes, plugin `glass`), font Be Vietnam Pro, nền blob | ~60% giao diện đổi theo mà chưa sửa trang nào |
| 2 | Component gốc | `components/ui/*`: button, card, input, dialog, sheet, dropdown, tooltip, badge, switch, table, sonner, skeleton; thêm `GlassSurface`, `SegmentedControl` | Mọi trang dùng shadcn tự đổi theo |
| 3 | Khung app | `MainLayout`, `AuthLayout`, `AdminLayout`, `app-single-sidebar`, `app-header.css`, `page-header` | Sidebar nổi, header pill |
| 4 | Chuyển cảnh | `route-transition.tsx`, `settings-panel-transition.tsx`, tilt hook, hook reduced-motion | Chuyển trang 3D |
| 5 | Trang trọng điểm | home, home-guest, login/register, dashboard, search, papers, trends, research gaps, reports | Hoàn thiện thị giác |
| 6 | Các trang còn lại | forum, communities, projects (cẩn thận với editor/Yjs), submissions, reviews, admin, profile | Đồng bộ toàn bộ |
| 7 | Dọn dẹp + QA | Xoá CSS cũ không còn dùng, test Playwright, kiểm tra tương phản WCAG AA, đo hiệu năng blur trên máy yếu | Sẵn sàng merge |

## 5. Rủi ro và cách xử lý

- **Hiệu năng `backdrop-filter`:** chỉ dùng cho lớp điều hướng, không đặt lên mỗi item trong list. Thêm cờ `html.reduce-transparency` để thay kính bằng nền đặc (tôn trọng `prefers-reduced-transparency`).
- **Độ tương phản chữ trên kính:** kiểm tra AA cả light lẫn dark. Nội dung dài luôn đặt trên lớp `--content`.
- **CSS cũ ghi đè:** 28k dòng CSS riêng có thể ghi đè token. Giai đoạn 1 cần audit `grep` các màu và radius hardcode.
- **Test hiện có:** một số test có thể chọn phần tử theo class. Chạy `pnpm test` và `pnpm test:e2e` sau mỗi giai đoạn.
- **Flutter mobile:** ngoài phạm vi kế hoạch này. Có thể dùng chung token màu, radius và font sau.

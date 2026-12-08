---
name: ui-feature
description: Xây màn hình/component giao diện Nifi Novel (Next.js 16 App Router, Server/Client Components, Cache Components, shadcn/ui, Tailwind 4, TanStack Query, messages/vi.json, a11y WCAG 2.2). Dùng cho mọi việc trong src/app (trừ api), src/components, src/features.
---

# Giao diện

Đọc trước: thiết kế `docs/design/06-giao-dien-component.txt` (grep `UI-xx` + §6.7 component dùng chung), hợp đồng API ở `src/lib/contracts/`,
docs Next bundled: `server-and-client-components.md`, `caching.md`, `guides/instant-navigation.md`, `guides/authentication-with-cache-components.md`.

## Quy tắc
1. Dùng component dùng chung trước khi tạo mới: `src/components/ui` (shadcn) và `src/components/common`
   (Toast/InlineAlert/Banner, FormField, ConfirmDialog, EmptyState/LoadingState/ErrorState). Không tạo biến thể trùng lặp.
2. Server Component mặc định; `"use client"` chỉ ở lá cần tương tác. Trang công khai cache được (`"use cache"` + `cacheTag`);
   phần cá nhân hóa (Đọc tiếp, trạng thái yêu thích) tải phía client sau khi trang hiển thị (§10.1).
3. Dữ liệu: đọc qua server (RSC) hoặc TanStack Query gọi `/api/v1`; ghi luôn qua `/api/v1` (không gọi Supabase ghi từ trình duyệt).
   Cập nhật lạc quan + hoàn tác khi lỗi; hiển thị thông điệp theo mã lỗi §12.1.
4. Chuỗi hiển thị nằm trong `messages/vi.json`. Ngày/số dùng `Intl` locale `vi-VN`.
5. Bảo mật: không `dangerouslySetInnerHTML` với nội dung truyện/bình luận/đầu ra AI; link người dùng `rel="nofollow ugc noopener noreferrer"`; GIF chỉ từ `media*.giphy.com`.
6. A11y: điều khiển bàn phím, focus rõ, nhãn cho nút icon, `aria-live` cho kết quả, tương phản ≥ 4.5:1, vùng chạm ≥ 24px, tôn trọng `prefers-reduced-motion`, đơn vị rem.
7. Hiệu năng: trang đọc chương < 150 KB JS gzip lần đầu; dynamic import cho emoji picker, GIF picker, TTS player; danh sách dài ảo hóa; `content-visibility: auto` cho đoạn văn.
8. Backend chưa sẵn sàng → dùng dữ liệu giả trong `src/features/<f>/__mocks__/` theo đúng type ở `src/lib/contracts`, đánh dấu `// TODO(mock)`.

## Kiểm tra
`pnpm lint && pnpm typecheck`; mở trang trong trình duyệt (dev server) kiểm tra không lỗi console, cả mobile 375px và desktop;
E2E Playwright cho luồng chính trong `tests/e2e/` (kèm axe-core khi đã cài).

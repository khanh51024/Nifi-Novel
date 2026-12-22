# Checklist phát hành (§11.4)

Trạng thái: ✅ đạt, có bằng chứng · 🟡 xong phần mã, còn chờ kiểm · 👤 cần người dùng làm trên cloud/thiết bị.
Bản nháp 2026-12-22 — chốt ở P6-05a, sau khi P6-03a, P6-04a, P6-04c vào main.

## 1. Kiểm được trong repo

| Hạng mục | Trạng thái | Bằng chứng |
|---|---|---|
| RLS mọi bảng `public`; anon/authenticated không ghi được, không EXECUTE `api.*` | ✅ | `supabase/tests/9x_security_catalog.test.sql`, `9x_security_idor.test.sql` — pgTAP 2580 đạt (2026-12-19) |
| Khóa bí mật không ra trình duyệt | ✅ | Không file `"use client"` nào import `@/server`; chỉ 5 biến `NEXT_PUBLIC_*` (Supabase URL + publishable key, site URL, GIPHY key, Turnstile site key); mọi module `src/server` có `server-only`, trừ `security/headers.ts` (chỉ chứa tên/giá trị header, `next.config.ts` cần import) |
| CSP chính thức + header §9.4 | ✅ | P6-02a; `tests/e2e/csp.spec.ts` 0 vi phạm trên chromium, mobile, webkit, firefox; quay lui: `CSP_REPORT_ONLY=1` |
| XSS: truyện, bình luận, thuật ngữ, đầu ra AI | ✅ | `tests/unit/security/xss-storage.test.ts`, `tests/e2e/security.spec.ts` |
| Chèn chỉ dẫn AI (prompt injection) | ✅ | `tests/unit/security/prompt-injection.test.ts`; thẻ dữ liệu ngẫu nhiên + Zod kiểm đầu ra |
| CSRF + xác thực mọi route ghi | ✅ | `tests/unit/security/csrf-routes.test.ts` (76 handler) |
| `/mod`, `/admin` từ chối phiên aal1 | ✅ | `tests/unit/security/proxy.test.ts` + pgTAP từng RPC |
| Giới hạn tần suất, hạn mức AI | ✅ | pgTAP + E2E (429); chi tiêu phía nhà cung cấp: mục 2 |
| Trang pháp lý + form yêu cầu gỡ | ✅ | `/dieu-khoan`, `/quyen-rieng-tu`, `/huong-dan-cong-dong`, `/ban-quyen`, `/ban-quyen/yeu-cau-go` |
| "Powered by GIPHY" | ✅ | `messages/vi.json` (bộ chọn GIF); khóa production: mục 2 |
| Chế độ bảo trì | ✅ | P6-08: banner + 503 cho thao tác ghi, thử thật trên local 2026-12-22 |
| Sao lưu + thử khôi phục | 🟡 | `scripts/ops/restore-check.sh` đạt cục bộ (81 bảng, 526 hàng); workflow chưa chạy trên cloud: mục 2 |
| Core Web Vitals | 🟡 | Đo lab ở P6-03a (`docs/perf/P6-03.md`) |
| Cảnh báo vận hành §11.3 | ✅ | P6-04a, P6-04c; thử thật trên local 2026-12-22: cảnh báo sinh ra, admin xác nhận, có audit log |
| Build khi DB chưa có truyện (lần triển khai đầu) | ✅ | `generateStaticParams` có tham số giữ chỗ; build và chạy thử trên DB rỗng 2026-12-22 |
| `sitemap.xml`, `robots.txt` §6.6 | 🟡 | P6-11 đang làm |
| `pnpm audit` mức cao, Next bản vá mới nhất | 🟡 **chặn phát hành** | `pnpm audit --prod` sạch (2026-12-22) nhưng Next đang 16.5.1; 16.5.2 vá 5 lỗ hổng mức cao, 3 mức trung bình (audit chưa có dữ liệu). Cần lên 16.5.3 cùng `eslint-config-next` |
| `/security-review` toàn bộ P6 (P6-01c) | 🟡 | Chạy sau khi mọi task P6 đã merge |

## 2. Người dùng làm trên cloud 👤

- [ ] Staging: dry-run rồi đẩy migration P5 (`20261219000001`, `02`, `04`–`07`; không có `03`) và P6 (`20261219000008`–`11`, thêm `12` sau P6-04a).
- [ ] Supabase → Security Advisor: không còn cảnh báo.
- [ ] Supabase Auth: bật **Confirm email**, **Secure email change**, **Secure password change** (cấu hình local đang tắt hai mục Confirm email và Secure password change cho tiện test).
- [ ] SMTP riêng + SPF, DKIM, DMARC; gửi thử email xác minh tới một địa chỉ bên ngoài. Kiểm mẫu email dùng `token_hash`.
- [ ] Google OAuth: redirect URL của staging và production.
- [ ] Vercel: `APP_ORIGIN`, `NEXT_PUBLIC_SITE_URL` là `https://…` (CSP dựa vào `APP_ORIGIN` để quyết định `upgrade-insecure-requests`).
- [ ] Vercel: `TURNSTILE_SECRET_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (`docs/turnstile.md`).
- [ ] Đặt giới hạn chi tiêu ở nhà cung cấp AI (Gemini, OpenRouter, Grok nếu dùng).
- [ ] Khóa GIPHY production.
- [ ] Sao lưu: environment `backup` + 2 secret + `BACKUP_ENABLED=true`, duyệt `actions/upload-artifact` (`docs/ops/backup-restore.md`); chạy tay một lần và xem bước thử khôi phục.
- [ ] CI: ba job **E2E** xanh trên GitHub Actions.

## 3. Nghe đọc (TTS) trên thiết bị thật 👤

Chạy trên **iOS Safari** và **Android Chrome** với một chương dài. Ghi: đạt / lỗi (mô tả ngắn).

| Bước | Mong đợi | iOS | Android |
|---|---|---|---|
| Mở trình phát, bấm phát | Có tiếng, câu đang đọc được tô sáng | | |
| Tạm dừng rồi phát tiếp | Đọc lại từ đầu câu đang dở | | |
| Câu trước / câu sau | Nhảy đúng câu | | |
| Đổi tốc độ, đổi giọng khi đang phát | Áp dụng ngay, không mất vị trí | | |
| Máy không có giọng tiếng Việt | Hiện hướng dẫn cài giọng | | |
| Khóa màn hình 30 giây rồi mở lại | Có thể bị dừng; mở lại thì tiếp tục từ câu đang đọc | | |
| Chuyển ứng dụng/tab rồi quay lại | Như trên | | |
| Điều khiển trên màn hình khóa / tai nghe | Phát, tạm dừng, câu trước/sau hoạt động | | |
| Để đọc liên tục 10 phút | Không tự dừng giữa chừng | | |
| Hết chương | Có bản dịch thì đọc tiếp; chưa có thì dừng và hỏi, không tự dịch | | |
| Hẹn giờ tắt | Dừng đúng giờ | | |

## 4. Quyết định đang chờ

- Gỡ `next-themes` khỏi `package.json` (không còn nơi nào import).
- Lighthouse CI hoặc Vercel Speed Insights để có số đo thật từ người dùng (cần thêm package).

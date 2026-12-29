# Checklist phát hành (§11.4)

Trạng thái: ✅ đạt, có bằng chứng · 🟡 xong phần mã, còn chờ kiểm · 👤 cần người dùng làm trên cloud/thiết bị.
Chốt phần trong repo ngày 2026-12-22 (P6-05a). Còn lại: mục 2 và 3 do người dùng làm.

## 1. Kiểm được trong repo

| Hạng mục | Trạng thái | Bằng chứng |
|---|---|---|
| RLS mọi bảng `public`; anon/authenticated không ghi được, không EXECUTE `api.*` | ✅ | `supabase/tests/9x_security_catalog.test.sql`, `9x_security_idor.test.sql` — pgTAP 2637 đạt (2026-12-22) |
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
| Core Web Vitals | ✅ | Đo lab, mô phỏng CPU chậm 4 lần (2026-12-22): LCP 1,4–1,6 s, CLS ≤ 0,001, INP trang đọc 88–104 ms (`docs/perf/P6-03.md`). Chưa có số đo từ người dùng thật |
| Cảnh báo vận hành §11.3 | ✅ | P6-04a, P6-04c; thử thật trên local 2026-12-22: cảnh báo sinh ra, admin xác nhận, có audit log |
| Build khi DB chưa có truyện (lần triển khai đầu) | ✅ | `generateStaticParams` có tham số giữ chỗ; build và chạy thử trên DB rỗng 2026-12-22 |
| `sitemap.xml`, `robots.txt` §6.6 | ✅ | P6-11: bản dịch AI chưa hiệu đính mang noindex và không vào sitemap; muốn mở thì đặt `SEO_INDEX_AI_TRANSLATIONS=true` rồi deploy lại |
| `pnpm audit` mức cao, Next bản vá mới nhất | ✅ | `pnpm audit --prod` sạch; Next 16.5.3 (2026-12-22), E2E đạt trên 3 trình duyệt |
| JS trang đọc ≤ 285.000 B gzip | ✅ | 268 KB sau P7-07 (2026-12-29; trước P6-03a: 390 KB). Ngưỡng cũ 320 KB, siết lại ở P7-07; CI kiểm ở job E2E chromium |
| Rà soát bảo mật toàn bộ P6 (P6-01c) | ✅ | Đọc mã server, API, proxy, CSP, migration `08`–`12`, workflow, P6-03b, P6-11: không thấy lỗ hổng; `pnpm audit` sạch cả gói dev (2026-12-22) |

## 2. Người dùng làm trên cloud 👤

Cách làm từng mục trên giao diện hiện tại: [`deploy.md`](deploy.md).

- [x] Staging: đã đẩy 16 migration `20261219000001`, `02`, `04`–`17` (2026-12-29), đủ 37 migration.
- [ ] Supabase → Data API → **Exposed schemas**: thêm `api`, không mở `private`. Staging đã mở (2026-12-29); production còn phải làm.
- [ ] Supabase: chỗ cho dự án production (2026-12-29: đã đủ 2 dự án miễn phí, phải tạm dừng một dự án hoặc nâng gói).
- [ ] Supabase → Security Advisor: không còn cảnh báo. Staging 2026-12-29, sau khi đẩy đủ migration: 0 lỗi, 0 cảnh báo; 1 gợi ý "RLS Enabled No Policy" ở `private.ops_alerts` là chủ ý (chỉ hàm `api.*` đọc bảng này). Production còn phải xem.
- [ ] Supabase Auth: bật **Confirm email**, **Secure email change**, **Secure password change** (cấu hình local đang tắt hai mục Confirm email và Secure password change cho tiện test). Staging 2026-12-29: chỉ còn **Secure password change** đang tắt.
- [ ] SMTP riêng + SPF, DKIM, DMARC; gửi thử email xác minh tới một địa chỉ bên ngoài. Kiểm mẫu email dùng `token_hash`.
- [ ] Google OAuth: redirect URL của staging và production.
- [ ] Vercel: `APP_ORIGIN`, `NEXT_PUBLIC_SITE_URL` là `https://…` (CSP dựa vào `APP_ORIGIN` để quyết định `upgrade-insecure-requests`).
- [ ] Vercel: `TURNSTILE_SECRET_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (`docs/turnstile.md`).
- [ ] Đặt giới hạn chi tiêu ở nhà cung cấp AI (Gemini, OpenRouter, Grok nếu dùng).
- [ ] Khóa GIPHY production.
- [ ] Vercel → Speed Insights: bật cho dự án (mã chỉ gửi số đo khi chạy trên Vercel). Nhắc việc đo tốc độ trong trang chính sách riêng tư.
- [ ] Sao lưu: environment `backup` + 2 secret + `BACKUP_ENABLED=true`, duyệt `actions/upload-artifact` (`docs/ops/backup-restore.md`); chạy tay một lần và xem bước thử khôi phục.
- [x] CI: mọi job xanh, gồm ba job E2E (#119, #120, #121 — #121 chạy trên Next 16.5.3; 2026-12-22).

## 3. Nghe đọc (TTS) trên thiết bị thật 👤

Đọc ngoại tuyến (P7-04), thử trên iPhone/Safari vì test tự động không chạy được service worker trên WebKit: lưu một chương → bật chế độ máy bay → mở lại web → đọc được chương → có mạng lại, tiến độ được gửi.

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

## 4. Quyết định đã chốt (2026-12-22)

- Đo tốc độ người dùng thật bằng Vercel Speed Insights. Địa chỉ gửi đi bị cắt query/hash; trang cá nhân, studio, kiểm duyệt, quản trị và đăng nhập không gửi.
- Ngân sách JS trang đọc: 320 KB gzip (P7-07 siết còn 285.000 B).
- Đọc danh sách thuật ngữ: người đã đăng nhập 90 lượt/phút theo tài khoản, khách 30 lượt/phút theo IP.

# STATUS — Nifi Novel

Giai đoạn hiện tại: **P7 — Lưu trữ, ngoại tuyến, dịch theo ý người đọc** · Cập nhật: 2026-12-29
Đang làm: không có; P7 đã xong phần mã (2026-12-29). Không chạy gate E2E cùng lúc agent đang chạy test; máy thiếu RAM thì chạy từng trình duyệt, 2 worker: `bash .agent-runs/gate/rerun-seq.sh <project> 2 <spec...>`.
Phần mã P6 đã xong; người dùng còn mục 2 (cloud) và mục 3 (TTS trên thiết bị thật) trong `docs/release-checklist.md`.
Máy thiếu RAM khi chạy E2E Firefox 3 worker → dùng --workers=2 cho firefox. Gate cục bộ: `bash .agent-runs/gate/full-gate.sh [perf]`.
Triển khai: `docs/deploy.md` (2026-12-29) — đề xuất Vercel lấy nhánh `production` làm web thật, `main` = staging, vì `main` nhận mã liên tục.
Staging (`nifi-novel`) 2026-12-29: đã đủ 37 migration, schema `api` đã mở, Security Advisor 0 lỗi/0 cảnh báo.
Câu hỏi chờ người dùng: đặt `TURNSTILE_SECRET_KEY` + `NEXT_PUBLIC_TURNSTILE_SITE_KEY` trên Vercel (`docs/turnstile.md`); cài đặt sao lưu (`docs/ops/backup-restore.md`).
`partialPrefetching`: đang bật, khuyến nghị giữ (người dùng chưa quyết). Đo xen kẽ 2 vòng 2026-12-25 (Pixel 7, CPU 4×, 4G): tắt thì HTML giảm 30–34% (nén: 25–33%, chương ngắn 24 → 18 KB) nhưng tốc độ chuyển trang không khác rõ, và trang chương tải trước thêm ~83 KB trong 3 giây đầu. Đo lại: `.agent-runs/perf/ppf.sh`.

<!-- END-SUMMARY -->

## Bảng task
Trạng thái: `todo` · `doing` · `review` · `done` · `blocked`

| ID | Owner | Trạng thái | Branch | Ghi chú |
|---|---|---|---|---|
| P0-01 | C+U | done | main | đã push lên github.com/khanh51024/Nifi-Novel |
| P0-02 | U | done | — | Docker Desktop + Supabase local chạy được |
| P0-03 | U | todo | — | tùy chọn |
| P1-01 | C | done | main | |
| P1-02 | X | done | main (e40f898) | local: 33 bảng RLS, 0 quyền ghi client, 58 hàm api definer; 7 cron chạy được. db lint: chỉ cảnh báo (assert_* STABLE gọi raise) |
| P1-03 | X | done | main | `pnpm db:test`: 1246 assertion, 33 bảng, 58 hàm api |
| P1-04 | X | done | main (b0dd70c) | 2 lượt; 32 test |
| P1-05 | X | done | main | CSP Report-Only; trước P6-02: style-src/upgrade-insecure-requests, render động route nonce |
| P1-06 | G | done | main (fddce10) | dọn sau: gỡ `next-themes` (không dùng); P6-02: hash CSP cho script theme inline; build tải font CJK đôi khi timeout (chạy lại) |
| P1-07 | X | done | main (368e1a5) | 59 test; cấu hình Supabase Auth (mẫu email token_hash, Turnstile, Google) làm ở P1-02/P1-11 |
| P1-08 | G | done | main (77e91c1) | E2E mock 12/12; orchestrator chạy luồng thật với Supabase local (sign-in/out, /me, MFA enroll, Origin 403, /mod aal1→MFA). Phát hiện lỗi seed UUID → sửa ở 1aef32b |
| P1-09 | G | done | main (6b4aa50) | route bản quyền là /ban-quyen (UI-31), không phải /chinh-sach-ban-quyen như task ghi nhầm |
| P1-10 | X | done | main | seed 6 truyện/18 chương/4 tài khoản (mật khẩu local trong scripts/seed/README.md) |
| P1-11 | C | done | main (dbc11bc) | CI xanh: app, audit, db (pgTAP), Dependabot |
| P2-00 | X | done | main | contract + fixture + stub; 92 test |
| P2-01 | X | done | main (b5c7677) | API đọc công khai, rate limit IP, 18+ trong SQL; orchestrator sửa keyset (15 chữ số) + nối cổng 18+ vào UI |
| P2-02 | X | done | main (1d398c8) | API cá nhân + seed E2E (p202-*); orchestrator thêm `connection()` cho phiên Supabase |
| P2-03 | G | done | main (8482a5c) | dep P2-00 · UI-01/02/03 (song song P2-01) |
| P2-04 | G | done | main | UI-04 + TOC theo khoảng + JSON-LD; slug lạ: 200+noindex (giới hạn cacheComponents); E2E dev nguội chập chờn |
| P2-05 | G | done | main | UI-05 trang đọc; segment `[chapter]` parse `chuong-n`; P6-02: hash CSP `READER_INIT_SCRIPT` |
| P2-06 | G | done | main | me/ (lịch sử, yêu thích, dấu trang, cài đặt đọc, 18+) + sync khách; E2E đổi sang seed thật (30/30) |
| P2-07 | X | done | main | `api.sync_history` + POST /me/history/sync (200 {synced}) |
| P2-09 | G | done | main | `/xep-hang` + header theo phiên; E2E_PROD toàn bộ 46/46 (chromium+mobile) |
| P2-08 | G | done | main | reading-flow E2E 4 project (khách + thành viên sync thật); orchestrator: cookie không Secure trên http://localhost, rate limit đăng nhập local 300 |
| P2-10 | X | done | main | E2E cả bộ 4 project 98 + 2 fixme (Firefox crash khi axe ở catalog/novel — P6); workers 3 + retry firefox 1 khi E2E_PROD |
| P3-00 | X | done | main | hợp đồng + mock stream NDJSON; 162 test; FE chuẩn hóa `voice` bằng `voiceSettingsSchema.parse` |
| P3-01 | X | done | main (3f2bcd6) | pgTAP 1407; mock `AI_MOCK` chỉ localhost; Grok hoãn; P3-02 sửa mock + báo hạn mức phút |
| P3-02 | X | done | main (merge codex/P3-02) | 2 vòng sửa (wrapper staff=false; `isSourceOutdated` qua `api.translation_freshness` service_role); pgTAP 1490; smoke AI_MOCK build+start: 401 khách, NDJSON meta/title/paragraph/done, lần 2 cached |
| P3-03 | X | done | main (merge codex/P3-03) | 1 vòng sửa (route `novels/[slug]/glossary`; migration 000004; quyền staff cần aal2 qua `p_staff_session`); pgTAP 1616; smoke build+start: đề xuất/duyệt/403 KD aal1/báo lỗi/sửa tay đạt |
| P3-04 | G | done | main (merge ag/P3-04-reader-translate) | 1 vòng sửa (nhãn `isSourceOutdated`, Idempotency-Key báo lỗi, E2E thật feedback); orchestrator E2E_PROD toàn bộ: 0 failed; WebKit library:498 axe chạm toast Sonner — chập chờn, P6 |
| P3-05 | G | done | main | E2E_PROD 109 + 2 fixme; WebKit reader:268 chập chờn (prefetch RSC hủy) — P6 lọc trong helper |
| P3-06 | C+U | done | main | gemini-3.5-flash-lite (2.5-flash/llama:free đã hỏng), OR gemma-4-31b:free; migration 000005; pgTAP 1616, unit 265; p75 đoạn đầu 7,8 s (chưa đạt 4 s) |
| P3-07 | G | done | main (merge ag/P3-07-studio-glossary) | vỏ studio tối thiểu + UI-17/UI-27, API thật; orchestrator E2E_PROD toàn bộ: 138 passed, 2 skipped, 0 flaky |
| P6-06 | C | done | main (merge codex/P6-06) | log `AI_PROVIDER_ERROR` {provider,model,statusCode,kind}; ≤3 model/nhà cung cấp, breaker theo provider:model, lỗi config = neutral; Gemma chỉ translate (textOnly); migration 20261215000001; unit 274, pgTAP PASS |
| P4-00 | X | done | main (merge codex/P4-00) | 284 test; orchestrator: datetime `{offset:true}`, `bannedUntil` nhận `'infinity'`; FE chuẩn hóa `notify` bằng `notificationPrefsSchema.parse` |
| P4-01 | X | done | main (merge codex/P4-01) | pgTAP 1666, unit 313, luồng thật AI_MOCK đạt; orchestrator: trả lời xếp cũ trước |
| P4-02 | G | done | main (merge ag/P4-02-comments-ui) | E2E_PROD 142 passed; lỗi còn lại: axe Firefox "Page crashed" + TTS mobile flaky có sẵn (P6); vòng sửa: lazy-load bình luận, target-size thanh công cụ; orchestrator: bucket `community`, E2E tắt Turnstile |
| P4-07 | X | done | main (merge codex/P4-07) | pgTAP 1711, unit 329, luồng thật đạt; orchestrator: avatarUrl công khai |
| P4-08 | G | done | main (merge ag/P4-08-notifications-ui) | E2E_PROD 152 passed; còn lại axe Firefox "Page crashed" (P6); orchestrator: lọc lỗi WebKit fetch bị hủy khi chuyển trang |
| P4-03 | X | done | main (merge codex/P4-03) | pgTAP 1865, unit 347, luồng /mod thật với TOTP aal2 đạt; orchestrator: fixture hash, unban body rỗng, vai trò trước aal2 |
| P4-04 | G | done | main (merge ag/P4-04-mod-ui) | E2E_PROD 160 passed (còn axe Firefox P6); luồng thật TOTP: duyệt/từ chối (thiếu lý do bị chặn)/ẩn bình luận/xác nhận báo cáo/cảnh cáo, 375px không tràn; orchestrator: seed bản sửa thiếu content_hash |
| P4-05 | X | done | main (merge codex/P4-05) | pgTAP 1926, unit 362, luồng thật đạt (401/400/lưu/sửa/danh sách/AI reject ẩn/xóa); vòng fix: kiểm tra bản cũ bodyHash+updatedAt cho rating |
| P4-06 | G | done | main (merge ag/P4-06-ratings-ui) | E2E_PROD 169 passed; còn axe Firefox + TTS tốc độ flaky (P6); vòng sửa: so tác giả theo uploader.id (orchestrator thêm id vào contract), stub ảnh nhãn dán local |
| P5-00 | X | done | main (merge codex/P5-00) | 377 test; orchestrator: `turnstileToken` cho phép rỗng (bỏ qua siteverify chỉ ở localhost), `messageKey` → `contentStatus.<CODE>`; trạng thái dùng enum `moderation_status` (có draft) |
| P5-01 | X | done | main (merge codex/P5-01, 1 vòng fix) | migration 20261219000001; pgTAP 2033 PASS, 397 unit, build, luồng thật seed-author (bìa→gửi→rút→gửi lại→ẩn→xóa; chặn reader/anon/.txt giả PNG); thêm GET /studio/novels/{id} + mã PENDING_REVIEW |
| P5-02 | X | done | main (merge codex/P5-02) | migration 20261219000002; pgTAP 2154 PASS, 413 unit, build; luồng thật: tạo/nhập .txt (BOM, non-UTF8 400)/sửa/sắp xếp/gửi/rút/xóa, cảnh báo trùng exact giữa 2 người đăng. Nit: tiêu đề mặc định "Chương N" không đổi khi sắp xếp; 409 truyện chưa gửi có thông điệp chung |
| P5-03 | X | done | main (merge codex/P5-03, 1 vòng fix) | AI Gateway nhận ảnh (chỉ Gemini vision), normalize sharp, GIPHY host-locked 5s/2MB, prompt thẻ ngẫu nhiên + OCR qua từ cấm, fail closed; 446 unit, build, E2E comments; fix: khóa chống lặp GIF theo id+editedAt+gif; moderateCover nối ở P5-04 |
| P5-04 | X | done | main (merge codex/P5-04) | claim snapshot ≤10 chương/lượt, record_auto_moderation kiểm contentHash+baseHash, nặng nhất thắng văn bản+bìa, fail closed; duyệt → chép covers-draft→covers + revalidate; explain_content_status 4 loại; preview /mod ký URL bìa; pgTAP 2217, unit 461, build; luồng thật AI_MOCK: tự duyệt (trust 2) bìa công khai, mock-reject/bìa đỏ → rejected + canAppeal, bản sửa vi phạm giữ bản cũ. Nit: chép bìa lỗi → bìa null, không thử lại |
| P5-05 | X | done | main (merge codex/P5-05) | Turnstile siteverify server (5s, hostname, thiếu khóa → fail closed trừ localhost), 5/email/ngày + 10/IP/giờ, URL phải cùng origin; handle_takedown bắt buộc aal2 (orchestrator sửa 2 lời gọi cũ 24_api_reports); GET/POST /me/author-request; pgTAP 2275, unit 484, build; luồng thật: 202 ×5 → 429, 400 thiếu cam kết/URL lạ, mod aal1 → MFA_REQUIRED, yêu cầu tác giả 201/409. Chưa thử Cloudflare thật (chờ khóa) |
| P5-06 | X | done | main (merge codex/P5-06) | API /admin users/roles/trust/author-requests/announcements/featured; RPC cũ chuyển private, bọc p5_assert_admin (aal2 + rate limit + audit); không gỡ admin cuối/tự gỡ; orchestrator sửa lời gọi cũ 20_api_accounts; pgTAP 2359, unit 493, build; luồng thật TOTP aal2: aal1 → MFA_REQUIRED, mod 403, duyệt tác giả, trust 0–3, cấp/gỡ vai trò, thông báo (public cập nhật), nổi bật |
| P5-07 | X | done | 2026-12-18 | migration 20261219000007 (allowlist khóa cấu hình, thể loại, nhãn dán WebP qua sharp, từ cấm, thống kê ≤90 ngày); orchestrator sửa CASE trong IF của api.set_config + gọi invalidateAiConfig khi ghi ai.*; pgTAP 2492, unit 517, luồng aal2 thật đạt. Còn mở: feature.maintenance/feature.giphy chưa được app đọc (P6) |
| P5-08 | G | done | main (merge ag/P5-08-studio-novels) | UI-13/UI-14/yêu cầu tác giả; E2E full 185 pass (Firefox axe crash = backlog P6), UI thật với API P5-01 đạt; orchestrator: acceptLabel cho FileDrop, sửa phụ đề studio; yêu cầu tác giả cần P5-05 |
| P5-09 | G | done | main (merge ag/P5-09-studio-chapters) | UI-15/UI-16; luồng thật: nhập .txt nhỏ/lớn, gửi hàng loạt, rút lại để sửa, tạo mới, sắp xếp bàn phím; E2E studio 18 pass. Orchestrator sửa BE: list chương limit tối đa 200 (trước bị 100), splitChapters không cắt nội dung > 100.000 (F14 2a: báo lỗi, chặn tạo) |
| P5-10 | G | done | 2026-12-18 | agy CLI, 1 vòng sửa · ModerationNotice (lazy content-status) + kháng nghị dùng chung, form gỡ bản quyền /ban-quyen/yeu-cau-go (Turnstile, 202/403/429); E2E 12/12 ×3 project, hồi quy chromium+mobile 119 đạt |
| P5-11 | G | done | 2026-12-18 | agy CLI · /mod/ban-quyen (lọc, chọn truyện, gỡ/bác bỏ có ghi chú) + preview truyện/chương (bìa nháp, chương gửi cùng, diff LCS theo đoạn); orchestrator đổi spec takedown sang seed-admin để không tranh factor TOTP với mod.spec; E2E 3 project 179 đạt (lỗi webkit có sẵn của P5-09 đã sửa: khóa ô nhập trình soạn chương tới khi hydrate) |
| P5-12 | G | done | 2026-12-18 | agy CLI · vỏ /admin (kiểm admin+aal2 ở layout và page), UI-20 người dùng/yêu cầu tác giả, UI-30 thông báo + truyện nổi bật; helper E2E staff-session (khóa theo email + lưu secret TOTP ở .playwright-auth/) cho mod/mod-takedown/admin-users, chạy lại không cần db:reset; E2E 3 project 189 đạt. Backlog P6: webkit chập chờn studio-glossary:140 (console 401), ModUserActionDialog thêm prop nextPath |
| P5-13 | G | done | 2026-12-18 | agy CLI · /admin/cau-hinh (AI & hạn mức theo schema, tính năng, thể loại, nhãn dán PNG/WebP, từ cấm), /admin/thong-ke (SVG + bảng số), ảnh nhãn dán thật trong bình luận (fallback tên); orchestrator: hợp đồng admin chung (genre id, sticker isActive, matchType, limitBytes), sửa selector + giới hạn lỗi console theo cặp URL/mã trong admin-config.spec; E2E 3 project 201 đạt |
| P6-07 | X | done | main (merge codex/P6-07) | migration 20261219000008 (api.create_comment chặn GIF khi feature.giphy=false); proxy 301 slug cũ (cache 5 phút, 300 ms, fail-open); 503 MAINTENANCE trừ /admin,/auth; seed Storage nhãn dán (config.jsonc); orchestrator thêm MAINTENANCE vào hợp đồng + vi.json; unit 532, pgTAP 2497, E2E_PROD 204 pass/12 skip, luồng thật đạt. Ghi chú: trang công khai trả Cache-Control no-store (có sẵn, xem P6-02a/P6-03a) |
| P6-09 | G | done | main (merge ag/P6-09) | data-hydrated reader, abort unread-count, helper dismissToasts/waitForOverlaysSettled; orchestrator: regex WebKit pageerror '/localhost:…', Firefox bỏ axe (20/20 crash trong AxeBuilder). E2E_PROD chromium+mobile+webkit 0 failed ×2; firefox 63/65 (2 lỗi spec → P6-01b) |
| P6-01a | X | done | main (merge codex/P6-01a) | 76 handler ghi quét CSRF/auth, XSS lưu trữ, prompt injection (thẻ ngẫu nhiên + log AI_INJECTION_SUSPECTED), IDOR+catalog pgTAP; sign-out không phiên → 401; migration 09 (xóa bình luận staff cần aal2), 10 (chữ ký glossary cũ staff=false), 11 (rating → pending khi kiểm duyệt lỗi). pgTAP 2580, unit 780, E2E_PROD 3 project 0 failed (4 webkit chập chờn khi chạy song song AG, --last-failed đạt) |
| P6-01b | G | done | main (merge ag/P6-01b) | security.spec.ts (XSS/javascript: ở bình luận, đánh giá, Studio, bản dịch AI; header §9.4) + 2 ca Firefox cũ; orchestrator: cho phép script khởi động Turbopack (chỉ có ở bản build). E2E_PROD 3 project: 207 đạt, 9 ca security lỗi vì script này → sửa, chạy lại đạt. Lưu ý: spec tạo truyện dùng hạn mức 5 truyện/ngày của seed-author → chạy lặp cần DB mới |
| P6-02a | X | done | main (merge codex/P6-02a) | CSP chính thức có nonce + strict-dynamic cho MỌI trang (script RSC nội tuyến không băm được), SRI sha256, `CSP_REPORT_ONLY=1` để quay lui; Zod jitless ở client, bỏ upgrade-insecure chỉ khi APP_ORIGIN là localhost. Đánh đổi: HTML công khai no-store, mất khung PPR tĩnh → P6-03a đo. Unit 808; E2E_PROD 3 project đạt (1 spec ghi cứng cổng 3000 → sửa, chạy lại đạt); firefox csp/security/reader/glossary 18/18 |
| P6-08 | G | done | main (merge ag/P6-08) | banner bảo trì trong AnnouncementBannerSlot (không thêm phần động), store cờ công khai (useSyncExternalStore, 60s), ẩn GIF theo cờ, toast MAINTENANCE, nextPath qua getSafeNextPath. Unit 780; E2E_PROD chromium 79 + mobile 74 + webkit 72 đạt, 0 lỗi; luồng thật: bật bảo trì → banner SSR + POST 503 → tắt lại |
| P6-04a | X | done | main (merge codex/P6-04a) | migration 20261219000012: ops_alerts + cron 15 phút (dung lượng DB, hạn mức dịch, hàng chờ thủ công, quá 48 giờ, đổi vai trò), im 24 giờ sau xác nhận; GET/PATCH /admin/alerts; log JSON `writeServerLog` (route theo nhóm, băm userId); pgTAP 2637, E2E 249, luồng thật đạt |
| P6-03a | G | done | main (merge ag/P6-03a) | JS trang đọc 390→350 KB gzip (**chưa đạt 150 KB**, nền chung 330 KB → P6-03b); LCP/INP/CLS lab đạt, có 1 lượt CLS 0,55 chưa tái hiện; dialog + bình luận tải chậm (orchestrator: giữ nguyên node section, tải khi bấm Tab); E2E 252 |
| P6-04c | G | done | main (merge ag/P6-04c) | Cảnh báo vận hành ở /admin/thong-ke + huy hiệu menu; orchestrator sửa lệch hydrate (React #418) do hai Suspense dùng chung cache; unit 821, E2E 3 project đạt, luồng thật đạt |
| P6-03b | G | done | main (merge ag/P6-03b) | JS gzip: trang chủ 330→276 KB, trang đọc 350→296 KB (**chưa đạt 150 KB**, chờ quyết định); CLS trang đọc 0,0775→0,0009; orchestrator sửa: toaster tải hỏng không làm sập trang, tên menu; kèm sửa hộp thoại thuật ngữ kẹt khi danh sách bị 429; unit 848, E2E 3 project đạt |
| P6-10 | C | done | main | backup + restore-check xong; CI #119 xanh cả 6 job lần đầu (E2E chromium 91, mobile 86, webkit 84, không chập chờn); workflow backup chờ người dùng đặt secret |
| P6-11 | X | done | main (merge codex/P6-11) | sitemap.xml theo từng truyện + robots.txt; bản dịch AI chưa hiệu đính: noindex và không vào sitemap (bật bằng `SEO_INDEX_AI_TRANSLATIONS`); sửa tsc incremental tràn bộ nhớ; E2E 263 trên Next 16.5.3 |
| P6-05a | C+U | review | main | phần trong repo xong (pgTAP 2637, audit sạch, rà soát bảo mật P6-01c); chờ người dùng: cloud + TTS iOS/Android |
| P7-00 | C | done | main | WebKit: 2 bài hỏng ở gate, chạy lại đạt (toast: lỗi bài test, đã sửa; admin-users: máy chủ ghi 200 nhưng UI không nhận phản hồi, KHÔNG tái hiện được 9/9, đã cho tải lại khi lỗi) · ngân sách JS 320 KB + kiểm trong CI; hạn mức đọc thuật ngữ 90/phút/tài khoản; Speed Insights chỉ bật trên Vercel, lọc URL riêng tư |
| P7-01 | X | done | main (merge codex/P7-01-storage) | migration 20261219000013: dọn bản dịch cũ >30 ngày (500/lượt), CSV 2.000 dòng/512 KB; pgTAP 2651; giữ pglz. Orchestrator: gộp helper `dismissToasts` (toast tải trễ làm test chập chờn). |
| P7-02 | X | done | main (merge codex/P7-02) | migration 20261219000014: hồ sơ + thuật ngữ riêng theo truyện (300 thuật ngữ, 100 truyện), RLS chính chủ, chống ghi đè theo version; pgTAP 2714. Gate lộ lỗi có sẵn: danh sách /admin/nguoi-dung giữ vai trò cũ khi đổi vai trò lúc kết quả tìm kiếm đang tải (chính là lỗi chưa rõ nguyên nhân ở P7-00) → đã sửa bằng `refreshAfterWrite`, có test |
| P7-03 | X | done | main (merge codex/P7-03-private-translation) | bản dịch riêng theo hồ sơ của người bấm dịch, 100 bản/người, giữ 30 ngày, trừ chung hạn mức ký tự; không ghi vào thuật ngữ chung. pgTAP 2.798, unit 907 |
| P7-04 | G | done | main (merge ag/P7-04-offline) | đọc khi mất mạng: service worker viết tay, lưu tối đa 200 chương/50 MB, hàng đợi tiến độ. Shell cache 12,8 → 2,1 MB; dải báo mất mạng nằm sẵn trong gói chính, chuỗi `/ngoai-tuyen` tách khỏi `core.json`. Trang đọc 319,5/320 KB (P7-05 giảm tiếp). Playwright WebKit không chạy được service worker → cần thử trên Safari thật |
| P7-05 | G | done | main (merge ag/P7-05) | chương 98.770 ký tự: HTML 1.735 → 989 KB; tách chương và đọc CSV chạy bằng Web Worker; unit 927, E2E 99/94/88 |
| P7-06a | X | done | main (merge codex/P7-06a) | `GET /api/v1/me/translation-quota`; pgTAP 2821, unit 916; E2E: 15 bài hết giờ khi máy tải nặng, chạy lại riêng đều qua |
| P7-06 | G | done | main (merge ag/P7-06) | giao diện thuật ngữ, ngữ cảnh, bản dịch riêng và `/me/ho-so-dich`; migration 20261219000017 (luôn xóa được hồ sơ của mình); pgTAP 2822, unit 927; E2E: bài hỏng ở gate chạy lại riêng đều qua |
| P7-07 | G | done | main (merge ag/P7-07) | trang đọc nhẹ khi mở cùng nhiều tab: CSS chặn 226 → 25 KB, JS chương 307 → 268 KB, để yên 0 hoạt ảnh; unit 932; E2E chạy lại riêng từng trình duyệt đều qua |
| P7-08 | C | done | main (merge claude/p7-small-fixes) | ba lỗi nhỏ: thuật ngữ mới không báo đỏ ngay; giữ "Bản của tôi" khi tải lại (chỉ lưu ID truyện, xóa khi đăng xuất); dòng thuật ngữ Studio vừa bị thay thế hết nút Sửa ngay; unit 937 |

## Nhật ký quyết định
- 2026-12-19: P6 lập kế hoạch (11 task: 4 X, 5 G, 2 C). Task con đánh số theo epic roadmap (P6-01a…); P6-06 đã dùng nên task dọn là P6-07…P6-10.
  Nới quyết định 2026-12-09: proxy được tra `novel_slug_history` cho riêng slug cũ (cache dương/âm 5 phút, timeout 300 ms, fail-open) để có 301 thật.
  Hiệu năng đo không thêm package (node:zlib + Playwright CDP); Lighthouse CI/Speed Insights chờ người dùng duyệt package.
- 2026-12-18: P5 lập kế hoạch (P5-00…P5-13, 8 X + 6 G), người dùng duyệt. Quản trị thực tế là UI-20/21/22/30 (roadmap ghi nhầm UI-20…24: UI-23 trang lỗi, UI-24 đã xong P3-07); thêm UI-27/UI-28. Duyệt cài `sharp`. Thêm P5-03 kiểm duyệt ảnh (bìa + GIF bình luận — trước đó bình luận chỉ GIF không qua AI); ảnh do AI tạo được phép nếu phù hợp. Turnstile: `TURNSTILE_SECRET_KEY` chỉ ở `.env.local`/Vercel; `docs/turnstile.md` chỉ ghi khóa thử công khai.
- 2026-12-17: P4 lập kế hoạch (P4-00…P4-08). Duyệt: cài `frimousse`; thêm endpoint `POST /mod/reports/{id}/decision`; aal2 kiểm cả trong RPC (`p_staff_session`). GIPHY gọi từ trình duyệt bằng `NEXT_PUBLIC_GIPHY_KEY` (CSP đã có `*.giphy.com`); không có khóa → ẩn tab GIF. Gom kiểm duyệt theo lô để P6.
- 2026-12-14: Antigravity từng mở nhầm thư mục chính và tạo `ag/P3-05-tts` ở đó → 4 commit orchestrator rơi vào branch AG; đã khôi phục bằng merge `43f779d` vào main. Antigravity CHỈ làm ở `D:\projects\nifinovel-ag`; orchestrator kiểm `git branch --show-current` = main trước mỗi commit.
- 2026-12-17: Repo đã link staging (`supabase/.temp/project-ref`); CLI v3 mặc định nhắm local → luôn dùng `--remote` (thay `--linked`, bị bỏ ở v4) và chạy `--dry-run` trước. CLI gắn nhãn project là "production".
- 2026-12-15: P3-06: model mẫu P3-01 đã bị nhà cung cấp gỡ → đổi qua `app_config` (không cần deploy). Đề xuất P6: log mã lỗi adapter, model dự phòng trong cùng nhà cung cấp. Bench: `scripts/ai-bench/`.
- 2026-12-14: P3 lập kế hoạch (P3-00…P3-07). Người dùng duyệt cài `opencc-js` (server-only, P3-02); hoãn adapter Grok (`@ai-sdk/xai` chưa cài). Test/E2E dùng mock adapter `AI_MOCK` chỉ bật khi `APP_ORIGIN` là localhost; khóa thật người dùng tự đặt `.env.local` (P3-06).
- 2026-12-09: Người dùng cho phép điều chỉnh bảng/hàm DB (migration mới, không sửa migration đã áp dụng) để hợp với web và mở rộng sau này; giữ RLS/`api.*`/pgTAP. Lỗi SQL gốc thiết kế (keyset numeric↔double, embed PostgREST mơ hồ) sửa bằng migration.
- 2026-12-09: Truyện 18+ ẩn khỏi mọi danh sách với khách và người chưa bật xem 18+; lọc trong SQL (`p_include_mature`), service nhận `opts.includeMature` (bổ sung P2-01). Trang truyện 18+ có cổng tuổi (khách → đăng nhập).
- 2026-12-09: Mục lục tải theo khoảng + content-visibility, không thư viện ảo hóa. Cache đọc công khai nằm ở service (P2-01), UI không bọc "use cache" thêm.
- 2026-12-08: Supabase cloud `bsqvzhyzduoobneuhosv` = staging. Chỉ đẩy migration lên sau khi local đạt; người dùng tự chạy lệnh link/đẩy schema và tự giữ khóa (agent không dùng secret thật).
- 2026-12-08: Mẫu email Supabase dùng `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=signup|recovery` → `/auth/confirm`; token khôi phục chuyển qua fragment của `/dat-lai-mat-khau`.
- 2026-12-08: Codex chỉ sửa file, `scripts/codex-task.sh` tự commit (sandbox Windows không ghi được `.git` của worktree).
- 2026-12-08: Cookie phiên HttpOnly theo §9.2 → Auth và dữ liệu cá nhân đi qua route server; client Supabase trình duyệt chỉ đọc công khai (ẩn danh). Áp dụng P1-04 (fix), P1-07, P1-08.
- 2026-12-08: `bannedUntil` — nguồn sự thật là `profiles.banned_until` kiểm tra trong mọi `api.*`; claim JWT chỉ để chặn sớm.
- 2026-12-08: Chọn workflow Claude (orchestrator) + Codex (backend, worktree `nifinovel-codex`) + Antigravity (frontend, worktree `nifinovel-ag`).
- 2026-12-09: Slug không tồn tại ngoài `generateStaticParams` trả 200 + `noindex` + giao diện 404 (App Shell của cacheComponents cam kết status trước); không tra DB trong `proxy.ts`.
- 2026-12-09: Cursor keyset: `sort_value` chuẩn hóa 15 chữ số có nghĩa trong SQL (float8→numeric) để round-trip qua jsonb/PostgREST/JSON chính xác.
- 2026-12-09: `codex-task.sh` đóng stdin (`</dev/null`) — chạy nền trước đó treo ở "Reading additional input from stdin".
- 2026-12-09: `createServerSupabaseClient` gọi `await connection()` sau `cookies()`: supabase-js đọc `Date.now()` khi nạp phiên, gây lỗi prerender Cache Components.
- 2026-12-09: Cookie phiên Secure ở production trừ khi `APP_ORIGIN` là `http://localhost|127.0.0.1` (bản build chạy E2E; WebKit bỏ cookie Secure qua http). Supabase local `sign_in_sign_ups` = 300.
- 2026-12-09: P2 đóng. E2E_PROD: 3 worker, firefox retry 1; slug cũ redirect bằng stream (200 + meta refresh) — cân nhắc 301 thật ở P6.
- 2026-12-09: E2E chuẩn chạy trên bản build: `E2E_PROD=1` (playwright webServer `pnpm build && next start`); dev server chỉ để phát triển.
- 2026-12-22: CSP nonce áp dụng cho cả trang công khai (§9.4 cho phép khi SRI/hash không bao được script) → HTML không cache CDN; cache dữ liệu vẫn ở tầng service (`use cache`). Emoji tiếp tục tải từ jsDelivr (connect-src).
- 2026-12-22: Thuật ngữ và ngữ cảnh dịch do người bấm dịch AI đặt (người dùng quyết), không phải chủ truyện. Bản dịch theo hồ sơ để ở bảng tách biệt, không thêm chủ sở hữu vào `chapter_translations`; trừ hạn mức của chính họ, có cờ tắt. Bản dịch chung vẫn là mặc định.

# Lộ trình phát triển (theo thiết kế §13.1) và phân công

Ký hiệu owner: **C** = Claude (orchestrator), **X** = Codex, **G** = Antigravity (Gemini), **U** = người dùng.
Effort Codex: (H) high, (M) medium, (L) low. Task Giai đoạn 1 đã có file chi tiết trong `tasks/`; giai đoạn sau dùng `/phase-plan Pn` để tạo.

## P0 — Chuẩn bị (trước khi viết mã)
| ID | Owner | Việc | Xong khi |
|---|---|---|---|
| P0-01 | C+U | Commit bộ cấu hình agent; tạo 2 worktree; trust project trong Codex | `git worktree list` có 3 thư mục; `codex` nhận `.codex/config.toml` |
| P0-02 | U | Cài Docker Desktop + Supabase CLI; tạo dự án Supabase dev (Singapore); lấy khóa Gemini/OpenRouter (đặt giới hạn chi tiêu); GIPHY beta key; Turnstile test key | `supabase --version`; khóa nằm trong `.env.local` (không commit) |
| P0-03 | U | (Nếu có) đặt các file `.sql` gốc của bản 6 vào `docs/design/sql/original/` | Agent dùng bản gốc thay vì bản trích PDF |

## P1 — Nền tảng → "Đăng nhập, phân quyền chạy được, có truyện mẫu"
| ID | Owner | Việc | Phụ thuộc |
|---|---|---|---|
| P1-01 | C | Cài dependency nền, `supabase init`, shadcn init, Vitest/Playwright config, `.env.example`, scripts | P0 |
| P1-02 | X (H) | Migration 0001–0006 từ Phụ lục B | P1-01 |
| P1-03 | X (H) | pgTAP: RLS, quyền ghi bị thu hồi, `api.*` thành công/bị từ chối (kịch bản §8.12) | P1-02 |
| P1-04 | X (M) | Nền server: Supabase clients, `getActor` (getClaims, aal2, banned), `withApi` + lỗi RFC 9457, contracts gốc, Vitest | P1-01 |
| P1-05 | X (H) | `proxy.ts`: refresh phiên, CSP nonce (Report-Only), header bảo mật, chặn aal1 ở `/mod` `/admin` | P1-04 |
| P1-06 | G | Design system §6.7: shadcn + `components/common` + `messages/vi.json` + layout khung, header/footer, skip link, font | P1-01 |
| P1-07 | X (M) | Auth phía server: callback OAuth, đăng xuất mọi thiết bị, MFA helpers, `/api/v1/me` | P1-04 |
| P1-08 | G | UI-06/07 đăng nhập/đăng ký/quên mật khẩu/MFA (Turnstile, Google) | P1-06, P1-07 (mock được) |
| P1-09 | G | Trang pháp lý UI-31, trang lỗi/not-found UI-25, trợ giúp tĩnh | P1-06 |
| P1-10 | X (L) | `supabase/seed.sql`: thể loại, truyện/chương/bình luận mẫu (EN, ZH, VI) | P1-02 |
| P1-11 | C | GitHub Actions: lint, typecheck, test, pgTAP (supabase start), `pnpm audit`, Dependabot | P1-03, P1-04 |

## P2 — Đọc truyện → "Người dùng đọc và khám phá được truyện mẫu"
| ID | Owner | Việc |
|---|---|---|
| P2-01 | X (M) | API đọc: tìm kiếm (§3.8.1, 60/phút, ≤200 ký tự), truyện, mục lục keyset, chương + trước/sau + bản dịch, thể loại, xếp hạng, tương tự, gợi ý |
| P2-02 | X (M) | API cá nhân: tiến độ đọc (15s + sendBeacon), yêu thích, dấu trang, cài đặt, đếm lượt xem |
| P2-03 | G | UI-01 trang chủ, UI-03 thể loại, UI-02 tìm kiếm & lọc |
| P2-04 | G | UI-04 trang truyện + mục lục ảo hóa, SEO/JSON-LD §6.6 |
| P2-05 | G | UI-05 trang đọc + tùy chỉnh hiển thị (Zustand/localStorage), dấu trang, content-visibility |
| P2-06 | G | Khu `me/`: lịch sử, UI-08 yêu thích, UI-09 dấu trang, UI-11 cài đặt (phần đọc) |
| P2-07 | X (L) | Đồng bộ lịch sử trình duyệt khi đăng nhập (§3.7.3) |
| P2-08 | G | E2E: tìm → đọc → tùy chỉnh → yêu thích → dấu trang (Chrome/Firefox/WebKit, mobile) |

## P3 — Dịch AI và giọng đọc → "Dịch và nghe song song, đoạn đầu hiện nhanh"
| ID | Owner | Việc |
|---|---|---|
| P3-00 | X (L) | Hợp đồng dịch/thuật ngữ/báo lỗi/VoiceSettings, fixture + mock stream NDJSON |
| P3-01 | X (H) | AI Gateway: ports/adapters Gemini/OpenRouter/Grok (AI SDK), allowlist model, circuit breaker, retry, `api.ai_reserve_capacity`, ghi `ai_usage` |
| P3-02 | X (H) | Pipeline dịch §4.2: chia đoạn, Aho-Corasick glossary, opencc, prompt `[[n]]`, hậu kiểm, khóa thuê, streaming, hạn mức ký tự, cache-aside, hủy khi rời trang |
| P3-03 | X (M) | API thuật ngữ (đề xuất/duyệt), báo lỗi dịch, sửa tay đoạn dịch (chạy bộ lọc) |
| P3-04 | G | UI dịch trong trang đọc (stream gom theo frame, nhãn "Bản dịch AI", song ngữ, trạng thái đang dịch) + báo lỗi một đoạn |
| P3-05 | G | Trình phát TTS (Web Speech API, Intl.Segmenter, đánh dấu câu, cài đặt giọng) §5 |
| P3-07 | G | Studio UI-17 thuật ngữ, UI-27 báo lỗi dịch (+ sửa tay đoạn) |
| P3-06 | C+U | Đo A.5: tỉ lệ ký tự/token, thời gian đoạn đầu, tuân thủ `[[n]]` theo model; đặt `ai.limits.*` |

## P4 — Cộng đồng và kiểm duyệt tối thiểu
| ID | Owner | Việc |
|---|---|---|
| P4-01 | X (M) | API bình luận/biểu cảm/nhãn dán/báo cáo + bộ lọc từ khóa + kiểm duyệt AI trong `after()` + thông báo |
| P4-02 | G | Component bình luận (frimousse, GIPHY, sticker, reaction, lạc quan), UI-10 thông báo |
| P4-03 | X (M) | API hàng chờ kiểm duyệt, xử lý báo cáo, ẩn/hiện, cảnh cáo, hạn chế (aal2) |
| P4-04 | G | UI-18 hàng chờ, UI-19 báo cáo |
| P4-05 | X+G | F17 đánh giá truyện (API + UI), bảng xếp hạng |

Lập kế hoạch 2026-12-17: thêm P4-00 (X, hợp đồng), tách P4-05 thành P4-05 (X, API) + P4-06 (G, UI), tách thông báo khỏi P4-01/P4-02
thành P4-07 (X, API) + P4-08 (G, UI-10). Bảng xếp hạng đã xong ở P2-09.

## P5 — Đăng truyện
| ID | Owner | Việc |
|---|---|---|
| P5-01 | X (M) | API studio: truyện, chương, nhập nhiều chương, bản sửa chờ duyệt, rút lại, sắp xếp; ảnh bìa (sharp, magic bytes, covers-draft) |
| P5-02 | X (H) | Kiểm duyệt AI cho truyện/chương, SimHash chống trùng, `explain_content_status` (F20), kháng nghị, gỡ bản quyền + Turnstile siteverify |
| P5-03 | G | UI-13…16 studio |
| P5-04 | G | Trang F20, kháng nghị, form gỡ bản quyền, yêu cầu làm tác giả |
| P5-05 | X+G | Quản trị UI-20…24 (người dùng, vai trò, cấu hình, thống kê) |

Lập kế hoạch 2026-12-18: tách thành P5-00 (X, hợp đồng), P5-01…P5-07 (X: truyện+bìa, chương, kiểm duyệt ảnh, kiểm duyệt AI+F20,
gỡ bản quyền+tác giả, quản trị A, quản trị B) và P5-08…P5-13 (G: UI-13/14, UI-15/16, F20+UI-27, UI-28+UI-18, UI-20/30, UI-21/22). Quản trị đúng là UI-20/21/22/30.

## P6 — Hoàn thiện → "Sẵn sàng phát hành"
| ID | Owner | Việc |
|---|---|---|
| P6-01 | X+C | Bộ test bảo mật: prompt injection, XSS, CSRF, IDOR; `/security-review` |
| P6-02 | X | Bật CSP chính thức; thử `experimental.sri` trang công khai |
| P6-03 | G+C | Hiệu năng: Lighthouse CI, ngân sách JS 150 KB trang đọc, Core Web Vitals |
| P6-04 | C | Giám sát, cảnh báo, backup `pg_dump` qua GitHub Actions + thử khôi phục |
| P6-05 | C+U | Checklist phát hành §11.4; kiểm thử TTS trên iOS/Android |

## P7 — Lưu trữ, ngoại tuyến, dịch theo ý người đọc
| ID | Owner | Việc |
|---|---|---|
| P7-00 | C | Ngân sách JS 320 KB + kiểm trong CI, hạn mức đọc thuật ngữ theo tài khoản, đo tốc độ người dùng thật (Speed Insights) |
| P7-01 | X | Dọn bản dịch cũ, nén, chỉ mục thừa; nhập thuật ngữ 2.000 dòng |
| P7-02 | X | Hồ sơ dịch theo từng truyện (thuật ngữ + ngữ cảnh) do người bấm dịch AI đặt |
| P7-03 | X | Dịch AI theo hồ sơ của người bấm dịch (bảng tách biệt, trừ hạn mức của người dùng, hết hạn 30 ngày) |
| P7-04 | G | Đọc khi mất mạng: service worker, lưu chương, gửi lại tiến độ |
| P7-05 | G | Chương rất dài, Web Worker cho file lớn (đo trước) |
| P7-06 | G | Giao diện cho P7-02/P7-03 |

Lập kế hoạch 2026-12-22 theo yêu cầu người dùng. Song song: P7-01→02→03 (X) cùng P7-04→05 (G), rồi P7-06.

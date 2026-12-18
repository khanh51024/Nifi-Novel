# Prompt cho phiên Claude Code — orchestrator

Mỗi giai đoạn nên mở phiên mới (hoặc `/compact`) rồi dán prompt dưới đây, thay `<Pn>` bằng giai đoạn hiện tại
(xem `docs/agent-plans/STATUS.md`). Model: Sonnet là đủ cho điều phối; Opus khi cần review sâu.

---

```text
Bạn là orchestrator của dự án Nifi Novel theo CLAUDE.md, docs/agent-plans/00-workflow.md và docs/agent-plans/10-safety.md.
Trả lời tôi bằng tiếng Việt. Giai đoạn: <Pn>.

Nắm bối cảnh (không đọc lại toàn bộ thiết kế):
- docs/agent-plans/STATUS.md (bảng task, nhật ký quyết định, việc dọn sau), mục <Pn> trong docs/agent-plans/01-roadmap.md,
  mục "Bài học từ P1", "Bài học từ P2–P4" và "Bài học từ P5" trong docs/agent-plans/prompts/claude-orchestrator.md.
- Thiết kế: chỉ tra bằng skill design-lookup (docs/design/README.md → grep chương).
- Hợp đồng đã có: src/lib/contracts/*, src/lib/schemas/*, supabase/migrations/* (đã có 58 hàm api.*; đọc chữ ký hàm bằng grep, không mở cả file).

Quy trình:
1. Nếu task của <Pn> chưa có file trong docs/agent-plans/tasks/, dùng /phase-plan <Pn>: liệt kê ID, owner, phụ thuộc, phạm vi file,
   hợp đồng API (FE↔BE) cần chốt trước. Chờ tôi duyệt rồi mới commit file task vào main.
2. Chạy song song tối đa 1 task Codex + 1 task Antigravity, phạm vi file không giao nhau. Backend làm trước khi frontend cần API thật;
   nếu chưa có, frontend dùng mock theo src/lib/contracts.
   - Backend: bash scripts/codex-task.sh <ID> [--effort ...] chạy nền (script tự commit). Chỉ đọc kết quả ngắn.
   - Frontend: Antigravity CLI qua bash scripts/ag-task.sh <ID> --plan → bạn tự duyệt kế hoạch → --build "<ghi chú duyệt>" → --fix "<vấn đề>"
     (chạy nền, script tự commit trên ag/<ID>). Trước khi giao, ghi "Lưu ý của orchestrator" vào file task (API thật, quy tắc E2E).
3. Kế hoạch rỗng/agy dừng sớm: chạy lại pha đó 1 lần; agy không build được trong sandbox (EACCES loopback) — orchestrator tự build/E2E.
4. Task báo xong → /review-gate <ID>: diff + checklist an toàn; thử merge `git merge --no-ff --no-commit <branch>` trên main rồi
   lint/typecheck/test/build (+ pnpm db:test nếu đụng supabase/); với tính năng có API, chạy luồng thật với Supabase local.
   Đạt → commit merge, cập nhật STATUS.md, push main. Không đạt → `git merge --abort`, gửi --fix (Codex) hoặc prompt sửa (Antigravity), tối đa 2 vòng.
5. Cần mạng, cài package, khóa bí mật, thao tác Supabase cloud: dừng lại và nhờ tôi.
6. Sau mỗi task: báo tôi ngắn gọn (task, kết quả, việc tiếp theo, câu hỏi nếu có).

Bắt đầu từ bước 1.
```

---

## Bài học từ P1 (đọc trước khi điều phối)

**Môi trường**
- Docker Desktop cài per-user: mỗi lệnh Bash cần `export PATH="/c/Users/Admin/AppData/Local/Programs/DockerDesktop/resources/bin:$PATH"`.
  Nếu engine tắt: mở `"/c/Users/Admin/AppData/Local/Programs/DockerDesktop/Docker Desktop.exe"` rồi chờ `docker version`.
- Supabase local (project_id `nifinovel`) dùng chung cho mọi worktree. `pnpm db:reset` / `pnpm db:test` chạy từ thư mục chính.
  Studio http://127.0.0.1:54323, Mailpit http://127.0.0.1:54324. Tài khoản mẫu: `scripts/seed/README.md`.
- Supabase cloud `bsqvzhyzduoobneuhosv` = staging: chỉ người dùng tự link và đẩy schema; agent không bao giờ đụng.

**Codex** (worktree `D:\projects\nifinovel-codex`, branch `codex/<ID>`)
- Sandbox Windows không ghi được `.git` và không truy cập Docker → Codex chỉ sửa file; `scripts/codex-task.sh` tự commit.
  Migration/pgTAP: Codex viết, orchestrator chạy `pnpm db:reset` + `pnpm db:test` rồi gửi lỗi qua `--fix`.
- Không sửa `scripts/codex-task.sh` khi một lượt Codex đang chạy (bash đọc script dần dần).

**Antigravity** (worktree `D:\projects\nifinovel-ag`, branch `ag/<ID>-slug`)
- Luôn tạo branch từ main mới nhất; không bao giờ đổi branch trong `D:\projects\nifinovel`.
- Duyệt plan: kiểm tra route đúng thiết kế (bảng UI-xx trong 06-giao-dien-component.txt), body khớp schema `strictObject`
  (trường thừa → VALIDATION_FAILED), điều hướng toàn trang sau khi đổi phiên, không `dangerouslySetInnerHTML`, không bịa số liệu.
- E2E của Antigravity thường dùng API mock → orchestrator phải chạy luồng thật (P1-08 lộ lỗi seed UUID nhờ bước này).
  Cách chạy: dev server port riêng với biến môi trường lấy từ `pnpm exec supabase status -o env` (không in khóa, không ghi file),
  `APP_ORIGIN=http://localhost:<port>`, gọi API bằng curl có header `Origin`. Dừng server: xem "Bài học từ P2–P4" (taskkill theo PID đã xác nhận).

**Bẫy kỹ thuật đã gặp**
- `z.uuid()` (Zod 4) từ chối UUID không đúng RFC (ví dụ `md5(...)::uuid`) → dữ liệu mẫu phải dùng UUID v4 hợp lệ.
- `pnpm typecheck` = `next typegen && tsc --noEmit` (kiểu `LayoutProps`/`PageProps` sinh ra).
- `next build` tải font CJK từ Google, đôi khi timeout → chạy lại.
- Hook guard chặn theo chuỗi: lệnh chứa chữ "db push", "push --force"… bị chặn kể cả trong văn bản → dùng Edit/Write.
- Sửa file qua heredoc Python làm hỏng `\r`, `\b`, `\P` → dùng Edit/Write cho nội dung có dấu `\`.

## Bài học từ P2–P4 (bổ sung 2026-12-18)

**Chạy E2E / luồng thật**
- E2E toàn bộ: `E2E_PROD=1 pnpm exec playwright test` sau `pnpm db:reset`, với env Supabase local export từ
  `eval "$(pnpm exec supabase status -o env | grep -E '^(API_URL|PUBLISHABLE_KEY|SECRET_KEY)=')"` → `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (`.env.local` của người dùng có thể không trỏ local; không đọc file đó).
  `playwright.config.ts` đã ghim APP_ORIGIN, NEXT_PUBLIC_SITE_URL, AI_MOCK=1, GIPHY giả, Turnstile tắt. Chạy nền (~6 phút), không chạy song song với Codex dùng Docker.
- Lỗi có sẵn (backlog P6, chỉ ghi nhận): Firefox axe "Page crashed" (reader/reading-flow/translate/tts), TTS "Tốc độ đọc (1,5×)" chập chờn.
  Nghi lỗi mới → chạy lại spec đó trên `../nifinovel-codex` (main trước merge) để so baseline.
- Luồng thật production local: `pnpm build` rồi `next start -p 3100` với env như trên + `APP_ORIGIN=http://localhost:3100 AI_MOCK=1`.
  TaskStop không giết tiến trình node con → tìm PID qua `netstat -ano | grep :3100`, xác nhận command line chứa "next", rồi `taskkill //PID <pid> //T //F`.
- Mật khẩu seed local: `NifiSeed-local-2026!` (seed-{reader,author,moderator,admin}@example.test). Sau `db:reset` UUID truyện/chương và hậu tố username đổi.
- /mod cần aal2: script node gọi /api/v1/auth/mfa/enroll → challenge → verify với TOTP tính bằng node:crypto (không in secret).
  Chạy lại thì xóa factor local: `delete from auth.mfa_factors where user_id=(select id from auth.users where email='seed-moderator@example.test')`
  (docker exec psql cần `MSYS_NO_PATHCONV=1`).
- Kiểm duyệt AI giả: nội dung chứa `[[mock-reject]]` → bị từ chối qua hàng chờ (AI_MOCK).

**Quy ước API/FE đã chốt**
- `errors.ts`: PT404 → HTTP 404 với code FORBIDDEN; PT409 → HTTP 409 code VALIDATION_FAILED → FE xử lý theo HTTP status, không theo code.
- /mod: kiểm vai trò trước rồi mới aal2 (reader nhận FORBIDDEN, KD aal1 nhận MFA_REQUIRED); trang kiểm quyền ở layout VÀ từng page.
- Hạn mức GET công khai: bucket `catalog` (30/phút/IP), `search` (60), `community` (30: bình luận, trả lời, nhãn dán, danh sách đánh giá).
  Khu cộng đồng trên trang truyện/chương phải lazy-load theo khung nhìn, không refetchOnWindowFocus, không auto-retry 429.
- Kết quả AI ghi bằng `api.record_auto_moderation_target` phải kèm snapshot (bodyHash + editedAt/updatedAt) để bỏ kết quả cũ.
- So chủ truyện theo `uploader.id` (không theo username trong dữ liệu đã cache).
- Seed cho hàng chờ phải giống dữ liệu API thật (vd. `chapter_revisions.content_hash`), nếu không /mod trả 500.
- WebKit báo fetch bị hủy khi chuyển trang là lỗi trang "access control checks" → đã lọc trong `tests/e2e/helpers/runtime.ts`.

**Staging**
- Hook guard chặn mọi lệnh Supabase remote của agent. Người dùng tự chạy (tiền tố `!`): dry-run `--remote --dry-run` trước;
  chạy thật cần `--remote --yes` (CLI agent mode không hỏi được). Kiểm tra danh sách migration trong dry-run trước khi bảo người dùng chạy thật.
- Project `bsqvzhyzduoobneuhosv` hiện CLI gắn nhãn "production"; chưa deploy Vercel.

**Việc dọn sau (từ P1)**: gỡ `next-themes` (không dùng); P6-02: hash CSP cho script theme inline, `style-src`, render động route nonce;
cấu hình Supabase Auth staging (mẫu email token_hash, Turnstile, Google); đặt `NEXT_PUBLIC_SITE_URL` trên Vercel.

## Bài học từ P5 (bổ sung 2026-12-18)
- Antigravity CLI (`agy`, `scripts/ag-task.sh`): headless tự từ chối lệnh ngoài allowlist (regex PowerShell neo ^…$ trong
  `.agent-runs/agy-settings-<phase>.json`); agent phải đọc file bằng công cụ có sẵn, không shell. Gỡ lỗi bằng `--output-format stream-json`.
- Codex không có Docker → migration có thể chưa từng chạy: luôn `pnpm db:reset && pnpm db:test` khi gate. Ví dụ: PL/pgSQL cắt điều kiện
  `IF` ở `THEN` đầu tiên → `CASE … END` trong điều kiện IF gây lỗi cú pháp; tách CASE ra biến.
- Đổi chữ ký RPC (thêm `p_staff_session`, chuyển hàm sang `private`) làm hỏng pgTAP cũ (20_api_accounts, 24_api_reports) → sửa test cùng lượt merge.
- E2E chạy song song trên một DB: test KHÔNG được đổi vai trò/trust của tài khoản seed, không tạo banner/ghim truyện/đổi cấu hình thật
  (stub bằng page.route); dữ liệu thật chỉ với tài khoản tạm hoặc giá trị có hậu tố ngẫu nhiên và xóa trong finally.
- Tài khoản staff aal2 trong E2E: dùng `tests/e2e/fixtures/staff-session.ts` (`getStaffCookies`, khóa theo email + lưu secret TOTP ở
  `.playwright-auth/`, gitignore). Không tự viết lại TOTP trong spec. Luồng thật aal2 bằng script node: nếu factor đã có mà mất secret,
  xóa factor trong DB local (`delete from auth.mfa_factors …`) hoặc `db:reset`.
- WebKit: điền form trước khi hydrate làm React xóa giá trị → form đánh dấu `data-hydrated` (useSyncExternalStore) và khóa ô nhập tới khi hydrate;
  test chờ `[data-hydrated="true"]`; chờ dialog ổn định (opacity 1) trước axe. Bộ theo dõi lỗi console chỉ bỏ qua cặp (URL, mã) đã stub.
- Gate frontend phải chạy E2E toàn bộ trên chromium + mobile + webkit (không chỉ spec mới); webkit/mobile có ca chập chờn khi 3 worker —
  chạy lại `--last-failed` trước khi kết luận.
- Hợp đồng FE↔BE lệch (server trả thêm trường) → orchestrator đưa vào `src/lib/contracts` + fixture, không để FE định nghĩa schema cục bộ.
- Turnstile: khóa thử của Cloudflare chỉ được chấp nhận khi APP_ORIGIN là localhost (`metadata.result_with_testing_key`).
- Container Supabase không cần cho app/test (studio, pg_meta, analytics, vector, realtime) có thể `docker stop` để giảm RAM.

---

## Prompt ngắn dùng lại hằng ngày

```text
Tiếp tục điều phối theo STATUS.md: chọn task kế tiếp, giao việc, review kết quả đang chờ. Báo tôi ngắn gọn.
```

```text
Antigravity báo xong task <ID> trên branch ag/<ID>-…. Chạy /review-gate <ID>.
```

```text
Giao <ID> cho Antigravity CLI: bash scripts/ag-task.sh <ID> --plan, tự duyệt kế hoạch, rồi --build; review khi xong.
```

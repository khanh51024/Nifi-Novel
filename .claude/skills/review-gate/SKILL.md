---
name: review-gate
description: Thẩm định kết quả của Codex hoặc Antigravity cho một task (diff, checklist kiến trúc và an toàn, chạy kiểm tra) trước khi merge vào main. Dùng sau mỗi lần agent báo xong.
argument-hint: <TASK_ID> [branch]
---

# Review gate

Mục tiêu: phát hiện lỗi nghiêm trọng với ít token nhất.

1. Xác định branch (`codex/<ID>-*` hoặc `ag/<ID>-*`). `git --no-pager diff --stat main...<branch>`.
2. Phạm vi: file đổi có nằm trong "Phạm vi file" của task không? Ngoài phạm vi → yêu cầu tách/hoàn tác.
3. Đọc diff theo mức rủi ro, chỉ file rủi ro cao đọc toàn bộ:
   - Cao: `supabase/migrations/**`, `src/server/auth/**`, `src/server/ai/**`, `src/app/api/**`, `proxy.ts`, `next.config.ts`, `package.json`.
   - Thấp (lướt hoặc chỉ xem stat): UI thuần, test, messages.
4. Checklist (đánh dấu từng mục, chỉ ghi mục KHÔNG đạt):
   - [ ] Ghi dữ liệu chỉ qua `/api/v1` → `api.*`; không grant ghi cho anon/authenticated; RLS bật cho bảng mới.
   - [ ] `api.*` security definer + `search_path=''` + kiểm tra actor/banned/rate limit; revoke/grant đúng.
   - [ ] `server-only` ở module bí mật/AI; không khóa bí mật trong `NEXT_PUBLIC_*` hay mã client.
   - [ ] Zod ở biên; userId từ JWT (`getClaims`), không từ body; lỗi RFC 9457 đúng mã §12.1.
   - [ ] Không `dangerouslySetInnerHTML` với nội dung người dùng/AI; prompt AI tách dữ liệu bằng thẻ, đầu ra được kiểm tra.
   - [ ] Không thêm dependency ngoài kế hoạch; không tắt lint/test; test có trường hợp bị từ chối.
   - [ ] Đúng thiết kế (đối chiếu mục ghi trong task bằng skill design-lookup, chỉ đoạn liên quan).
5. Chạy kiểm tra ngay trong worktree đang giữ branch (không `git switch` ở thư mục chính — branch đang được checkout ở worktree):
   `cd ../nifinovel-codex` (hoặc `../nifinovel-ag`) → skill `verify` (lint, typecheck, test liên quan; build nếu đụng route/config).
6. Kết luận:
   - Đạt: ở thư mục chính (đang `main`): `git merge --no-ff <branch> -m "merge(<ID>): <tóm tắt>"` (hỏi người dùng nếu đây là lần merge đầu tiên của phiên),
     chạy lại `pnpm lint && pnpm typecheck` trên main, cập nhật `STATUS.md` (1 dòng), đánh dấu task `done`.
   - Không đạt: liệt kê vấn đề cụ thể `file:dòng — vấn đề — cách sửa`, gửi lại bằng `/delegate-codex <ID> --fix ...` hoặc ghi vào file task cho Antigravity.
7. Có thể dùng thêm `/code-review medium` hoặc `/security-review` cho task rủi ro cao (migration RLS, auth, AI gateway) — không dùng cho UI thuần.

---
name: design-lookup
description: Tra cứu tài liệu thiết kế Nifi Novel (chức năng F01–F20, màn hình UI-xx, endpoint /api/v1, bảng/RPC/RLS, bảo mật, hạn mức) một cách tiết kiệm token. Dùng trước khi viết bất kỳ mã nào liên quan nghiệp vụ.
---

# Tra cứu thiết kế

Nguồn: `docs/design/` (text theo chương của `docs/Nifi-Novel-Thiet-ke-v6.pdf`). Chỉ mục: `docs/design/README.md`.

## Quy trình (đừng đọc cả file)
1. Xác định từ khóa: mã chức năng (`F12.`), mã màn hình (`UI-05`), endpoint (`/api/v1/comments`), tên bảng (`comments`), tên hàm (`api.create_comment`), mục (`8.8.2`).
2. Tìm vị trí:
   ```bash
   grep -n "F12\." docs/design/02-chuc-nang-use-case.txt
   grep -rn "create_comment" docs/design/ --include=*.txt --include=*.sql | head -20
   ```
3. Đọc đúng khoảng dòng (thường 40–150 dòng) quanh kết quả. Tiêu đề mục kế tiếp là điểm dừng.
4. Với mỗi chức năng, thường cần đối chiếu 3 nơi: đặc tả (ch.2) → API (ch.7) → DB/RPC/RLS (ch.8 + `sql/`). Bảo mật/hạn mức: ch.9 (9.7 rate limit). Mã lỗi: ch.12.1.
5. Bảng bị vỡ cột (dấu ` | `) khó hiểu → mở PDF đúng trang (cột "Trang PDF" trong README).

## Bản đồ nhanh
| Cần | Nơi |
|---|---|
| Thuật ngữ, trạng thái (`moderation_status`, `translation_status`, `trust_level`) | `01-gioi-thieu.txt` §1.3 |
| Quyền theo vai trò | `02-…` §2.1 |
| Cấu trúc thư mục, pattern | `03-…` §3.5, §3.6 |
| Luồng dịch, prompt, AI Gateway, hạn mức AI | `04-…`, `09-bao-mat.txt` §9.5 |
| Route của màn hình, component dùng chung | `06-…` §6.2, §6.7 |
| Endpoint + quyền + giới hạn | `07-api.txt` §7.2.x |
| DDL thật | `sql/B1…B6` (thứ tự chạy: 01,02,03,04,05,08_v6) |
| Checklist phát hành | `11-…` §11.4 |
| Việc còn mở trước khi code | `A-…` §A.5 |

Nếu thiết kế mâu thuẫn hoặc thiếu: không tự bịa — ghi vào mục "Câu hỏi" của task và chọn phương án an toàn nhất.

# Chỉ mục tài liệu thiết kế (bản text của `docs/Nifi-Novel-Thiet-ke-v6.pdf`)

> Nguồn sự thật là PDF. Các file ở đây được sinh bằng `bash scripts/extract-design.sh`.
> **Không đọc cả file lớn.** Dùng `grep -n "<mục>" docs/design/<file>` rồi chỉ đọc khoảng dòng cần.
> Bảng trong PDF được chuyển thành dòng có dấu ` | `; nếu một bảng khó đọc, mở PDF đúng trang.

| Chương | File | Trang PDF | Khi nào cần đọc |
|---|---|---|---|
| 1 Giới thiệu, thuật ngữ, quyết định chính | `01-gioi-thieu.txt` | 10–12 | Thuật ngữ chuẩn (novel/chapter/translation/revision…), trạng thái, quy ước |
| 2 Vai trò, F01–F20, use case | `02-chuc-nang-use-case.txt` | 13–37 | Làm một chức năng: grep `F0x.` |
| 3 Kiến trúc, pattern, luồng, thuật toán | `03-kien-truc-luong-thuat-toan.txt` | 38–51 | Cấu trúc thư mục (3.5), pattern (3.6), luồng (3.7), thuật toán (3.8) |
| 4 Dịch AI, thuật ngữ, tối ưu AI | `04-dich-ai-thuat-ngu.txt` | 52–57 | AI Gateway, prompt, hạn mức, glossary |
| 5 Web Speech API | `05-web-speech-tts.txt` | 58–59 | Trình phát TTS |
| 6 Giao diện, UI-01…UI-32, component | `06-giao-dien-component.txt` | 60–69 | Màn hình, route, component dùng chung (6.7) |
| 7 API `/api/v1` | `07-api.txt` | 70–77 | Endpoint, quyền, giới hạn (7.2.x), chi tiết (7.3), RPC (7.4) |
| 8 Cơ sở dữ liệu | `08-co-so-du-lieu.txt` | 78–120 | Bảng (8.4.x), index, trigger, RPC `api.*`, RLS (8.8), Storage, pg_cron, test |
| 9 Bảo mật | `09-bao-mat.txt` | 121–125 | OWASP, CSP/header, LLM, rate limit (9.7), quản lý khóa (9.8) |
| 10 Hiệu năng | `10-hieu-nang.txt` | 125–127 | Cache, giảm ghi, ngân sách JS |
| 11 Triển khai, vận hành | `11-trien-khai-van-hanh.txt` | 127–129 | Môi trường, log, checklist phát hành (11.4) |
| 12 Lỗi, kiểm thử, a11y, i18n | `12-chat-luong-loi-test-a11y-i18n.txt` | 129–132 | Mã lỗi + thông điệp, chiến lược test |
| 13 Lộ trình, chatbot | `13-lo-trinh-chatbot.txt` | 132–135 | 6 giai đoạn (13.1) |
| Phụ lục A Rà soát, việc còn lại | `A-ra-soat-viec-con-lai.txt` | 136–146 | A.5 việc phải làm trước/khi viết mã |
| Phụ lục B DDL đầy đủ | `sql/B1…B6_*.sql` | 146–200 | Nguồn cho `supabase/migrations` (thứ tự 01→05 rồi 08_v6) |
| Phụ lục C Tham khảo | `C-tai-lieu-tham-khao.txt` | 201+ | Link tài liệu chính thức |

## Tra cứu nhanh

```bash
grep -n "F12\."            docs/design/02-chuc-nang-use-case.txt   # đặc tả bình luận
grep -n "/api/v1/comments" docs/design/07-api.txt
grep -n "create_comment"   docs/design/sql/B4_04_api.sql
grep -n "^8\.4\.6"         docs/design/08-co-so-du-lieu.txt        # bảng bình luận
```

Ghi chú: SQL ở `sql/` là bản trích thô; dòng dài có thể bị ngắt. Nếu có bản `.sql` gốc
(thư mục `design/v6/sql/` nhắc trong Phụ lục B), đặt vào `docs/design/sql/original/` và ưu tiên dùng.

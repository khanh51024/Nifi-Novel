# Sao lưu và khôi phục DB (P6-10 / thiết kế §11.4)

## Tự động: `.github/workflows/backup.yml`
- Đặt lịch 02:23 giờ Việt Nam mỗi ngày (GitHub hay chạy trễ vài giờ) và chạy tay (`workflow_dispatch`).
- Dump 3 phần của DB cloud: `roles.sql` (vai trò), `schema.sql` (cấu trúc), `data.sql` (dữ liệu, COPY).
- **Tự thử khôi phục** mỗi lần: dựng Supabase local trong runner (migration của repo), nạp `data.sql`, so số hàng từng bảng với bản dump
  (`scripts/ops/restore-check.sh` với `DUMP_FILE`). Lệch → job đỏ.
- Mã hóa `tar.gz` bằng gpg AES256, lưu artifact `db-backup` 7 ngày. Không lưu bản chưa mã hóa.
  Repo công khai thì ai có tài khoản GitHub cũng tải được artifact này: `BACKUP_PASSPHRASE` phải dài và ngẫu nhiên (≥ 40 ký tự).
- Không gồm file Storage (ảnh bìa, nhãn dán, avatar) — xem "Giới hạn".

### Người dùng tự thiết lập (agent không làm)
1. GitHub → Settings → Environments → tạo `backup` (nên bật "Required reviewers" nếu muốn duyệt tay).
2. Thêm secret của environment:
   - `SUPABASE_DB_URL`: Supabase Dashboard → Connect → Session pooler (IPv4), dạng `postgresql://postgres.<ref>:<mật-khẩu>@<host>:5432/postgres`.
   - `BACKUP_PASSPHRASE`: chuỗi ngẫu nhiên dài; lưu bản sao ở trình quản lý mật khẩu (mất là không giải mã được).
3. Settings → Secrets and variables → Actions → Variables: thêm `BACKUP_ENABLED` = `true` (thiếu biến này workflow bỏ qua).
4. Duyệt dùng `actions/upload-artifact@v4` (action chính thức của GitHub). Chạy tay một lần (Actions → Backup → Run workflow), kiểm job xanh.
5. Điều kiện để bước thử khôi phục đạt: migration của nhánh main đã được đẩy lên DB cloud (schema cloud = schema repo).

## Kiểm cục bộ
```bash
bash scripts/ops/restore-check.sh          # dump DB local → reset (không seed) → khôi phục → so số hàng
bash scripts/ops/restore-check.sh --keep   # giữ thư mục tạm chứa data.sql
```
Script XÓA rồi nạp lại DB local. Nếu lỗi giữa chừng, script giữ bản dump và in đường dẫn; khôi phục thủ công như bước 3 dưới đây
hoặc `pnpm db:reset` để về seed. Kết quả 2026-12-19: 81 bảng, 526 hàng khớp.

## Khôi phục thật (sự cố)
1. Tải artifact `db-backup`, giải mã: `gpg --decrypt nifinovel-db-<stamp>.tar.gz.gpg > db.tar.gz && tar -xzf db.tar.gz`.
2. Chọn đích: dự án Supabase MỚI (khuyến nghị, không ghi đè bản đang lỗi) hoặc dự án cũ sau khi đã chụp bản hiện trạng.
3. Nạp theo hướng dẫn chính thức của Supabase (thứ tự roles → schema → data):
   ```bash
   psql --single-transaction --variable ON_ERROR_STOP=1 \
     --file roles.sql --file schema.sql \
     --command 'SET session_replication_role = replica' --file data.sql \
     --dbname "<chuỗi kết nối DB đích>"
   ```
4. Kiểm: `pnpm db:test` không chạy được trên cloud — thay bằng Security Advisor + đếm hàng các bảng chính; bật lại pg_cron (kiểm `cron.job`).
5. Cập nhật biến môi trường Vercel nếu đổi dự án; xoay khóa nếu sự cố liên quan lộ khóa.

## Giới hạn
- File Storage không được sao lưu bởi workflow này (Supabase không có pg_dump cho object). Bìa/nhãn dán có thể tải lại; nếu cần, thêm job
  đồng bộ bucket bằng S3 API (cần khóa S3 của Storage — người dùng quyết định).
- Gói Supabase miễn phí không có PITR; RPO = 24 giờ.
- Bản dump `--data-only` có cảnh báo khóa ngoại vòng (glossary_terms, comments, moderation_queue) — nạp với `session_replication_role = replica` nên không ảnh hưởng.

# Hướng dẫn lấy khóa AI (Gemini, OpenRouter) cho Nifi Novel

Dùng cho P3-06 (đo bằng khóa thật) và chạy thử dịch AI ở máy local. Cập nhật: 2026-12-14.
Các giới hạn miễn phí do nhà cung cấp quyết định và có thể đổi: luôn đối chiếu trang chính thức ghi ở từng mục.

## 0. Ứng dụng cần gì

| Biến trong `.env.local` | Nhà cung cấp | Vai trò | Model đang cấu hình (`app_config`) |
|---|---|---|---|
| `GOOGLE_GENERATIVE_AI_API_KEY` | Google Gemini | Chính | dịch: `gemini-2.5-flash`; kiểm duyệt/trích xuất: `gemini-2.5-flash-lite` |
| `OPENROUTER_API_KEY` | OpenRouter | Dự phòng | `meta-llama/llama-3.3-70b-instruct:free` |

- Khóa chỉ nằm ở máy chủ (`src/server/ai/registry.ts` đọc qua env). Không bao giờ đặt tên `NEXT_PUBLIC_*` cho khóa.
- Thiếu một khóa thì AI Gateway bỏ qua nhà cung cấp đó. Thiếu cả hai thì API dịch trả `AI_UNAVAILABLE`.
- Muốn dùng khóa thật thì **không đặt `AI_MOCK`** (nếu đặt, ở localhost ứng dụng dùng mock).

## 1. Gemini (Google AI Studio)

Tài liệu chính thức: https://aistudio.google.com/docs/api-key

1. Đăng nhập tài khoản Google, mở https://aistudio.google.com/apikey
2. Lần đầu: chấp nhận Điều khoản; AI Studio tự tạo một Google Cloud project mặc định và một khóa API.
   - Đã có Google Cloud project: vào **Dashboard › Projects › Import projects**, chọn project rồi **Import**,
     sau đó quay lại trang **API Keys › Create API key** và chọn project đó.
   - Project nhập từ Cloud có thể phải xác minh trước khi được dùng gói miễn phí.
3. Bấm **Copy** khóa. Chỉ dán vào `.env.local` (mục 3), không dán vào chat, issue hay commit.
4. Nên làm thêm (Google Cloud Console › APIs & Services › Credentials › chọn khóa):
   - **API restrictions** → chỉ cho phép *Generative Language API*.
   - Nếu bật billing: đặt **Budget alert** (Billing › Budgets & alerts), ví dụ 5 USD.
5. Gói miễn phí và trả phí:
   - Không bật billing → gói miễn phí, giới hạn theo model (RPM/RPD/TPM). Xem hạn mức thực tế của project ở mục
     **Usage / Rate limits** trong AI Studio.
   - Gói miễn phí: Google có thể dùng nội dung gửi lên để cải thiện sản phẩm (xem Điều khoản Gemini API).
     Chỉ dùng truyện seed hoặc truyện có quyền cho việc đo. Chạy thật cho người dùng nên dùng gói trả phí.
6. Bị lộ khóa: tạo khóa mới → cập nhật `.env.local` → xóa hoặc vô hiệu khóa cũ → kiểm tra mức dùng.

## 2. OpenRouter

Trang chính: https://openrouter.ai · Giới hạn: https://openrouter.ai/docs/api-reference/limits

1. Đăng ký hoặc đăng nhập tại https://openrouter.ai
2. Mở **Settings › Keys** (https://openrouter.ai/settings/keys) → **Create Key**:
   - Name: `nifinovel-local`.
   - **Credit limit**: đặt thấp (ví dụ `0` hoặc `1`) để khóa không tiêu tiền ngoài ý muốn. Model `:free` không trừ credit.
   - Bấm **Create** và copy khóa ngay (dạng `sk-or-v1-…`; chỉ hiện một lần).
3. **Settings › Privacy** (https://openrouter.ai/settings/privacy): một số model `:free` chỉ chạy được khi tài khoản cho phép
   nhà cung cấp miễn phí lưu hoặc huấn luyện trên prompt. Nếu gọi model `:free` bị lỗi 404 kiểu
   "No endpoints found matching your data policy", bật tùy chọn này (và chỉ gửi nội dung có quyền).
4. Giới hạn model `:free` (theo trang Limits tại thời điểm viết):
   - 20 request/phút.
   - 50 request/ngày nếu tổng credit đã mua < 10; từ 10 credit trở lên → 1.000 request/ngày.
   - Một chương dài có thể cần nhiều request (mỗi khối 600–3000 ký tự là một lượt gọi), nên 50/ngày chỉ đủ thử nghiệm.

## 3. Đặt khóa vào máy

1. Mở `.env.local` ở thư mục gốc của worktree đang chạy ứng dụng (hiện là `D:\projects\nifinovel-ag`,
   nơi đã có cấu hình Supabase local). File này đã nằm trong `.gitignore` (`.env*`), nên không bị commit.
2. Thêm hai dòng (thay giá trị thật, không có dấu cách quanh `=`, không thêm ngoặc kép):

   ```
   GOOGLE_GENERATIVE_AI_API_KEY=...khóa Gemini...
   OPENROUTER_API_KEY=...khóa OpenRouter...
   ```

3. Kiểm tra trong file **không** có dòng `AI_MOCK=` nếu muốn gọi model thật.
4. Khởi động lại `pnpm dev` (Next chỉ nạp env khi khởi động).
5. Thử: đăng nhập `seed-reader@example.test`, mở một chương truyện `p202-long-toc` chưa có bản dịch, bấm **Dịch sang tiếng Việt**.

## 4. Quy tắc an toàn (AGENTS.md)

- Agent (Claude/Codex/Antigravity) **không đọc, in hay sao chép** `.env.local`. Bạn tự đặt khóa rồi báo "đã đặt khóa".
- Mọi lần gọi mạng thật trong P3-06 đều hỏi bạn trước; script đo chỉ đọc khóa qua biến môi trường và không in khóa ra log.
- Test tự động (Vitest, Playwright) luôn dùng mock (`AI_MOCK=1` trong `playwright.config.ts`), không tốn hạn mức thật.

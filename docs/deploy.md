# Hướng dẫn triển khai Nifi Novel

Viết cho người tự thao tác trên trình duyệt. Tên menu và nút giữ nguyên tiếng Anh như trên trang, in **đậm**.
Đối chiếu giao diện ngày **2026-12-29**:

| Trang | Cách đối chiếu |
|---|---|
| Vercel, GitHub | Xem trực tiếp bảng điều khiển (trừ form thêm biến môi trường và form thêm tên miền: theo tài liệu) |
| Supabase (Authentication, Data API, Advisors), Cloudflare Turnstile | Xem trực tiếp bảng điều khiển |
| Supabase (form tạo dự án, API Keys, các ô SMTP), Google, Resend, OpenRouter, GIPHY | Theo tài liệu chính thức, chưa xem trực tiếp. Nhãn có thể lệch đôi chút |

Nhãn khác với tài liệu này thì tin theo trang thật, và tìm theo đường dẫn URL ghi kèm: URL ít đổi hơn nhãn.

**Mục lục:** [0. Tổng quan](#0-tổng-quan) · [1. Chuẩn bị](#1-chuẩn-bị) · [2. Supabase](#2-supabase-tạo-dự-án-và-cơ-sở-dữ-liệu) ·
[3. Turnstile](#3-cloudflare-turnstile) · [4. Email](#4-email-smtp) · [5. Google](#5-đăng-nhập-google) · [6. AI và GIPHY](#6-khóa-ai-và-giphy) ·
[7. Vercel](#7-vercel) · [8. Nối Auth với tên miền](#8-nối-supabase-auth-với-tên-miền) · [9. Admin đầu tiên](#9-tạo-quản-trị-viên-đầu-tiên) ·
[10. Kiểm tra](#10-kiểm-tra-sau-khi-triển-khai) · [11. Sao lưu](#11-sao-lưu-hằng-ngày) · [12. Ra bản mới](#12-ra-bản-mới) ·
[13. Sự cố và quay lui](#13-sự-cố-và-quay-lui) · [14. Lỗi thường gặp](#14-lỗi-thường-gặp) · [15. Nguồn](#15-nguồn)

---

## 0. Tổng quan

### Hai môi trường

| | Staging (thử) | Production (thật) |
|---|---|---|
| Nhánh Git | `main` | `production` |
| Vercel | môi trường **Preview** | môi trường **Production** |
| Supabase | dự án `nifi-novel` (đã có) | dự án mới, riêng, ví dụ `nifinovel-prod` |
| Địa chỉ ví dụ | `https://staging.example.com` | `https://example.com` |

**Vì sao production không dùng `main`?** Mã được đẩy lên `main` ngay sau mỗi task. Vercel mặc định lấy `main` làm production, nên mỗi lần đẩy
sẽ lên thẳng web thật, kể cả khi DB chưa có migration tương ứng. Dùng nhánh `production` riêng thì chỉ khi bạn chủ động ra bản mới, web thật mới đổi.

### Thứ tự làm

1. Chọn tên miền (mục 1).
2. Tạo dự án Supabase production, đẩy migration cho cả hai dự án (mục 2).
3. Lấy khóa Turnstile, SMTP, Google, AI, GIPHY (mục 3–6).
4. Đưa lên Vercel, đặt biến môi trường, gắn tên miền (mục 7).
5. Nối Supabase Auth với tên miền (mục 8), tạo admin (mục 9).
6. Kiểm tra (mục 10), bật sao lưu (mục 11).

Muốn thử nhanh trước: chỉ làm phần staging. Bỏ được SMTP, Google, GIPHY; khi đó email chỉ gửi được tới thành viên tổ chức Supabase của bạn,
nút Google không dùng được và tab GIF bị ẩn.

### Quy tắc về khóa bí mật

- Chỉ dán khóa vào ô nhập của Vercel, Supabase hoặc GitHub. Không ghi vào file sẽ commit, không gửi qua chat, kể cả cho agent.
- Repo GitHub đang **công khai**: khóa đã lỡ commit thì phải thu hồi và tạo khóa mới; xóa commit là không đủ.
- Staging và production dùng khóa khác nhau.

---

## 1. Chuẩn bị

### Tài khoản

| Dịch vụ | Dùng để | Gói miễn phí (2026-12) |
|---|---|---|
| [Vercel](https://vercel.com) | Chạy web | Hobby: 100 GB băng thông, 1 triệu lượt gọi hàm, 4 giờ Active CPU mỗi tháng, hàm chạy tối đa 300 giây |
| [Supabase](https://supabase.com) | DB, đăng nhập, ảnh | 2 dự án hoạt động, mỗi DB 500 MB, 1 GB file, 5 GB băng thông; dự án ít hoạt động khoảng 7 ngày sẽ bị tạm dừng |
| [Cloudflare](https://dash.cloudflare.com) | Chống bot (Turnstile) | Miễn phí |
| [Resend](https://resend.com) (hoặc SMTP khác) | Gửi email xác minh | 3.000 email/tháng, 100 email/ngày, 3 tên miền |
| [Google Cloud](https://console.cloud.google.com) | Đăng nhập Google | Miễn phí |
| [Google AI Studio](https://aistudio.google.com) | Dịch, kiểm duyệt (Gemini) | Có hạn mức miễn phí |
| [OpenRouter](https://openrouter.ai) | AI dự phòng | Model `:free`: 20 lượt/phút, 50 lượt/ngày (1.000/ngày nếu đã nạp đủ 10 credit) |
| [GIPHY Developers](https://developers.giphy.com) | GIF trong bình luận | Khóa beta 100 lượt/giờ |

Dự định đặt quảng cáo hoặc nhận tiền thì đọc Điều khoản của Vercel trước: gói Hobby vốn dành cho dự án cá nhân, phi thương mại.

### Tên miền

Chốt tên miền **trước khi bắt đầu**. Web chỉ chấp nhận thao tác ghi từ đúng một địa chỉ (`APP_ORIGIN`), và địa chỉ đó còn nằm trong cấu hình Supabase,
Google, Turnstile. Đổi sau này được, nhưng phải sửa cả bốn nơi rồi deploy lại (mục 12).

- Production: chọn một địa chỉ chính, ví dụ `https://example.com`; `www` chuyển hướng về đó.
- Staging: `https://staging.example.com`, hoặc tên miễn phí dạng `https://<tên>-staging.vercel.app`.
- Gửi email cho người dùng cần **tên miền của riêng bạn** vì phải thêm bản ghi DNS. Tên `vercel.app` không dùng để gửi email được.

### Máy của bạn

```bash
cd D:/projects/nifinovel
pnpm install
pnpm exec supabase --version     # 3.x
pnpm exec supabase login         # mở trình duyệt để đăng nhập
```

---

## 2. Supabase: tạo dự án và cơ sở dữ liệu

Dự án staging đã có, tên trên Supabase là **`nifi-novel`**. Nhãn **PRODUCTION** cạnh chữ `main` trên trang đó là tên nhánh DB của Supabase,
không có nghĩa đây là web thật. Các bước 2.1–2.4 làm cho **production**; mục 2.2 làm cho **cả hai**.

### 2.1. Tạo dự án production

> **Giới hạn:** một người chỉ có tối đa **2 dự án miễn phí đang hoạt động**, tính chung mọi tổ chức. Đủ 2 dự án thì trang báo
> **Unable to create project under Free Plan organization** và không cho tạo. Cách xử lý: tạm dừng một dự án không dùng
> (dữ liệu vẫn còn, nhưng ứng dụng dùng nó sẽ ngừng chạy), hoặc nâng tổ chức lên Pro (từ 25 USD/tháng). Khi chưa có dự án production,
> cứ làm phần staging trước.

1. Vào <https://supabase.com/dashboard/new/_>, chọn tổ chức.
2. Đặt tên, ví dụ `nifinovel-prod`.
3. Tạo **Database password** dài, ngẫu nhiên và lưu vào trình quản lý mật khẩu. Trang không hiện lại mật khẩu này.
4. Region: chọn vùng cụ thể **Southeast Asia (Singapore)** `ap-southeast-1`. Không chọn vùng chung **APAC** vì Supabase có thể đặt dự án ở nước khác.
5. Giữ **Data API** bật nếu trang có hỏi: web đọc dữ liệu qua đó.
6. Bấm **Create new project** và chờ sẵn sàng.

Mã dự án (`<ref>`) là chuỗi 20 ký tự trong URL: `supabase.com/dashboard/project/<ref>`.

### 2.2. Đẩy migration

> Các lệnh này do **bạn** chạy; agent bị chặn không được chạy. Luôn chạy `--dry-run` trước và đọc danh sách.

**Staging:**

```bash
pnpm exec supabase link <ref-staging>
pnpm exec supabase db push --remote --dry-run
```

Staging đã có đủ 37 migration (2026-12-29), nên dry-run chỉ được liệt kê các migration thêm sau ngày đó; không có gì mới thì không cần đẩy. Danh sách đúng thì đẩy:

```bash
pnpm exec supabase db push --remote --yes
```

**Production (DB trống):**

```bash
pnpm exec supabase link <ref-production>
pnpm exec supabase db push --remote --dry-run    # phải liệt kê đủ 37 migration, từ 20261208000001
pnpm exec supabase db push --remote --yes
pnpm exec supabase link <ref-staging>            # liên kết lại staging, tránh lần sau đẩy nhầm vào production
```

- **Không thêm `--include-seed`.** `seed.sql` chứa tài khoản thử có mật khẩu công khai trong repo.
- Danh sách khác số trên thì dừng lại, đừng dùng `--include-all` để ép. Xem trạng thái bằng `pnpm exec supabase migration list --remote`.
- Dùng `--remote`, không dùng `--linked` (đã lỗi thời, bị bỏ ở CLI v4). CLI có thể gắn nhãn "production" cho mọi dự án đang liên kết, kể cả staging;
  hãy nhìn `<ref>`, đừng nhìn nhãn.

### 2.3. Mở schema `api` — bắt buộc

Web gọi các hàm trong schema `api`. Dự án mới mặc định không mở schema này, và khi đó mọi thao tác ghi đều lỗi.

1. **Integrations → Data API → Settings** (`/project/<ref>/integrations/data_api/settings`).
2. Mở danh sách **Exposed schemas**, đánh dấu thêm `api`. Giữ `public` và `graphql_public`.
   **Không bao giờ** đánh dấu `private`: đó là dữ liệu nội bộ.
3. Lưu, tải lại trang và xem `api` còn dấu tích.

Ngay dưới có **Exposed tables**, **Exposed functions** và **Automatically expose new tables**: **không đụng vào**.
Các nút đó cấp thêm quyền trên bảng và hàm. Trang hiện "0 of … tables exposed" là bình thường: migration tự cấp quyền đọc theo từng bảng.

**Không** chạy đoạn SQL `GRANT ALL … TO anon, authenticated` mà tài liệu Supabase gợi ý ở bước này. Migration đã cấp đúng quyền; đoạn đó mở quyền ghi cho mọi người.

### 2.4. Kiểm tra DB

Mở **SQL Editor**, chạy từng câu:

```sql
select jobname, schedule, active from cron.job order by jobname;   -- 8 dòng, active = true
select id, public from storage.buckets order by id;                -- avatars, covers, covers-draft (false), stickers
select count(*) from public.genres;                                -- 16
select value from public.app_config where key = 'feature.maintenance';  -- false
```

Rồi mở **Advisors → Security Advisor** (`/project/<ref>/advisors/security`), bấm **Rerun linter**. Tab **Errors** phải là 0; cảnh báo ở **Warnings** chưa rõ thì hỏi trước khi sửa, có mục là cố ý.

### 2.5. Lấy URL và khóa

**Settings → API Keys** (`/project/<ref>/settings/api-keys/`), hoặc nút **Connect** trên đầu trang dự án (có URL và publishable key):

| Trên Supabase | Biến môi trường |
|---|---|
| Project URL `https://<ref>.supabase.co` | `NEXT_PUBLIC_SUPABASE_URL` |
| Publishable key (`sb_publishable_…`) | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |
| Secret key (`sb_secret_…`) | `SUPABASE_SECRET_KEY` — **bí mật**, bỏ qua được mọi lớp phân quyền |

Không dùng khóa cũ `anon` / `service_role`: Supabase đang ngừng hỗ trợ.

---

## 3. Cloudflare Turnstile

Làm hai lần: một widget cho staging, một cho production. Chi tiết và khóa thử: [`turnstile.md`](turnstile.md).

1. <https://dash.cloudflare.com> → **Application security** → **Turnstile** → **Add widget manually**. Không dùng **Set up with Spin**: nút đó để agent gắn mã, web đã có sẵn.
2. **Widget name**: ví dụ `nifinovel-prod`.
3. **Hostname Management** → **Hostnames**: thêm đúng tên miền, không có `https://`, ví dụ `example.com`.
4. **Widget Mode**: **Managed**.
5. **Skip future security rule challenges for verified visitors** (pre-clearance): để tắt. Bấm **Create**.
6. Chép **sitekey** → `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, **secret key** → `TURNSTILE_SECRET_KEY`.

Máy chủ so hostname trong kết quả Turnstile với `APP_ORIGIN`, và luôn từ chối khóa thử ngoài localhost.
**Chưa bật** CAPTCHA trong Supabase ở bước này; để đến mục 8.3.

---

## 4. Email (SMTP)

Dịch vụ email có sẵn của Supabase chỉ gửi cho thành viên tổ chức của bạn, 2 email mỗi giờ. Người dùng thật cần SMTP riêng.
Dự án Free tạo từ 2026-06-03 cũng phải có SMTP riêng mới sửa được mẫu email, mà web này **bắt buộc** sửa mẫu (mục 4.3).

### 4.1. Xác minh tên miền ở Resend

1. **Domains** (<https://resend.com/domains>) → **Add Domain**.
2. Nhập tên miền phụ chuyên gửi, ví dụ `mail.example.com`, để không ảnh hưởng email đang dùng ở tên miền chính.
3. Chọn vùng gần Việt Nam nhất.
4. Mở tab **Records**, chép từng bản ghi DKIM, SPF (loại `TXT`, `MX` hoặc `CNAME`) sang nơi quản lý DNS. Giá trị phải khớp từng ký tự.
   DNS ở Cloudflare thì đặt bản ghi `CNAME` ở chế độ **DNS only** (mây xám).
5. Chờ trạng thái đã xác minh: thường dưới 15 phút, tối đa 72 giờ. Quá 72 giờ thì bấm **Restart verification**.
6. Thêm bản ghi DMARC, bắt đầu ở mức chỉ theo dõi:
   `TXT` · tên `_dmarc` (trên tên miền gốc) · giá trị `v=DMARC1; p=none;`. Khi email đã ổn định thì nâng lên `p=quarantine`.
7. **Tắt click tracking và open tracking** của tên miền này. Theo dõi lượt bấm sẽ viết lại liên kết xác minh và có thể làm hỏng nó.
8. Tạo API key chỉ có quyền gửi email.

### 4.2. Nhập SMTP vào Supabase

**Authentication → Emails** → tab **SMTP Settings** (`/project/<ref>/auth/smtp`): bật **Enable custom SMTP**, điền rồi **Save changes**.

| Ô | Giá trị với Resend |
|---|---|
| Sender email | `no-reply@mail.example.com` |
| Sender name | `Nifi Novel` |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | API key của Resend |

Sau khi có SMTP riêng, mức mặc định là 30 email/giờ. Nâng ở **Authentication → Rate Limits** khi cần, nhưng đừng vượt hạn mức của nhà gửi (Resend Free: 100/ngày).

### 4.3. Sửa mẫu email — bắt buộc

**Authentication → Emails** → tab **Templates** (`/project/<ref>/auth/templates`). Trang còn hiện **Set up custom SMTP to edit templates**
thì chưa sửa được: làm xong 4.2 trước. Mẫu mặc định dùng `{{ .ConfirmationURL }}`, web này không nhận dạng đó.

**Confirm sign up** — Subject: `Xác minh email Nifi Novel`

```html
<h2>Xác minh email</h2>
<p>Bấm liên kết dưới đây để hoàn tất đăng ký tài khoản Nifi Novel.</p>
<p><a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=signup">Xác minh email</a></p>
<p>Nếu bạn không đăng ký, hãy bỏ qua email này.</p>
```

**Reset password** — Subject: `Đặt lại mật khẩu Nifi Novel`

```html
<h2>Đặt lại mật khẩu</h2>
<p>Bấm liên kết dưới đây để đặt mật khẩu mới.</p>
<p><a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery">Đặt lại mật khẩu</a></p>
<p>Nếu bạn không yêu cầu, hãy bỏ qua email này.</p>
```

Chỉ đổi phần chữ, giữ nguyên `href`. Các mẫu khác (Invite user, Magic link, Change email address) web chưa dùng.

---

## 5. Đăng nhập Google

Tạo một client cho staging và một cho production.

1. <https://console.cloud.google.com> → tạo hoặc chọn dự án → **Google Auth Platform**. Lần đầu, trang hỏi tên ứng dụng và email liên hệ.
2. **Branding**: tên `Nifi Novel`, trang chủ, chính sách riêng tư `https://example.com/quyen-rieng-tu`, điều khoản `https://example.com/dieu-khoan`,
   thêm tên miền vào danh sách được phép.
3. **Audience**: loại **External**.
4. **Data Access**: thêm `openid`, `userinfo.email`, `userinfo.profile`. Không xin thêm quyền nào khác, để khỏi phải qua kiểm duyệt quyền nhạy cảm.
5. **Clients** → **Create** → loại **Web application**:
   - **Authorized JavaScript origins**: `https://example.com`
   - **Authorized redirect URIs**: `https://<ref>.supabase.co/auth/v1/callback`, chép từ trang Google provider của Supabase. Đây là địa chỉ **Supabase**, không phải địa chỉ web.
6. Chép **Client ID** và **Client Secret**.
7. Supabase → **Authentication → Sign In / Providers** (`/project/<ref>/auth/providers`) → mục **Auth Providers** → **Google**: bật, dán hai giá trị, lưu.
8. Mở cho mọi người: Google Auth Platform → **Audience** → **Publish app** (chuyển từ **Testing** sang **In production**).

---

## 6. Khóa AI và GIPHY

### 6.1. Gemini (chính)

1. <https://aistudio.google.com/apikey> → **Create API key**. Khóa mới là loại *auth key*, chỉ dùng được cho Gemini API.
2. Đưa vào biến **`GOOGLE_GENERATIVE_AI_API_KEY`**. AI Studio gợi ý tên `GEMINI_API_KEY`, nhưng web **không đọc** tên đó.
3. Khóa vừa tạo mà báo `401` thì đợi khoảng một phút.
4. Nếu dùng gói trả tiền: **Set up billing** ở cột **Billing Tier**, rồi đặt trần ngay: trang **Spend** → **Monthly spend cap** → **Edit spend cap**.
   Số liệu trễ khoảng 10 phút nên có thể vượt trần một chút.

Cấu hình mặc định của web theo gói miễn phí (15 lượt/phút, 500 lượt/ngày). Lên gói trả tiền thì tăng tại `/admin/cau-hinh` → **AI & hạn mức** →
**Giới hạn lưu lượng & vận hành AI**, không cần deploy lại. Gói miễn phí có thể cho Google dùng dữ liệu gửi lên để cải thiện sản phẩm; hãy đọc điều khoản.

### 6.2. OpenRouter (dự phòng)

1. <https://openrouter.ai/settings/keys> → tạo khóa.
2. Đặt giới hạn credit cho khóa (kể cả khi chỉ dùng model `:free`), chọn chu kỳ đặt lại theo tháng.
3. Đưa vào `OPENROUTER_API_KEY`.

Không có khóa này web vẫn chạy, chỉ mất phần dự phòng khi Gemini lỗi. Grok chưa được hỗ trợ: `XAI_API_KEY` hiện không có tác dụng.

### 6.3. GIPHY (tùy chọn)

1. <https://developers.giphy.com/dashboard/> → **Create an API Key**, nền tảng Web.
2. Đưa vào `NEXT_PUBLIC_GIPHY_KEY`. Đây là khóa công khai, trình duyệt nhìn thấy được. Để trống thì tab GIF bị ẩn.
3. Khóa mới là *beta*: 100 lượt/giờ cho **toàn web**. Trước khi mở rộng, bấm **Upgrade to Production** và chờ duyệt; GIPHY có thể báo giá.

---

## 7. Vercel

### 7.1. Tạo nhánh production

```bash
git push origin main:refs/heads/production
```

### 7.2. Nhập dự án

1. Mở <https://vercel.com/new>, mục **Import Git Repository**.
2. Chọn tài khoản GitHub **đang sở hữu repo** ở danh sách bên trái ô tìm kiếm. Không thấy repo thì tài khoản GitHub nối với Vercel khác tài khoản sở hữu repo,
   hoặc ứng dụng Vercel chưa được cấp quyền: cài ứng dụng Vercel cho đúng tài khoản GitHub đó và chọn repo `Nifi-Novel`.
   Đừng dán URL repo vào ô **Enter a git repository URL…** để thay thế, vì có thể không có tự động deploy.
3. Bấm **Import** cạnh repo.
4. Kiểm tra trên trang cấu hình: **Framework Preset** là **Next.js**, thư mục gốc `./`, không sửa lệnh build. Vercel tự dùng pnpm.
5. Mở phần **Environment Variables**, nhập biến cho **Production** (bảng ở 7.3). Phải nhập trước khi deploy vì bước build có đọc DB.
6. Bấm **Deploy**. Lần này Vercel build từ `main`; bước 7.4 đổi nhánh sau.

### 7.3. Biến môi trường

Sửa sau này: dự án → **Environment Variables** ở thanh bên → thêm biến → **Save**. Có thể dán cả khối `.env` để thêm nhiều biến một lần.
Loại **Secret** không xem lại được sau khi lưu; **Config** thì xem được.

| Biến | Loại | Production | Preview, nhánh `main` (staging) |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Config | URL dự án production | URL dự án staging |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Config | khóa production | khóa staging |
| `SUPABASE_SECRET_KEY` | **Secret** | khóa production | khóa staging |
| `APP_ORIGIN` | Config | `https://example.com` | `https://staging.example.com` |
| `NEXT_PUBLIC_SITE_URL` | Config | như `APP_ORIGIN` | như `APP_ORIGIN` |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Config | widget production | widget staging |
| `TURNSTILE_SECRET_KEY` | **Secret** | widget production | widget staging |
| `GOOGLE_GENERATIVE_AI_API_KEY` | **Secret** | khóa production | khóa riêng |
| `OPENROUTER_API_KEY` | **Secret** | tùy chọn | tùy chọn |
| `NEXT_PUBLIC_GIPHY_KEY` | Config | tùy chọn | tùy chọn |
| `SEO_INDEX_AI_TRANSLATIONS` | Config | `false` | `false` |

- `APP_ORIGIN` chỉ gồm `https://` + tên miền: **không** có dấu `/` kèm đường dẫn, không có `www` nếu địa chỉ chính không có `www`.
  Thiếu hoặc sai thì đăng nhập và mọi thao tác ghi đều lỗi.
- Biến `NEXT_PUBLIC_*` được ghi cứng vào mã lúc build. **Đổi biến nào cũng phải deploy lại**: **Deployments** → **⋯** → **Redeploy**, bỏ chọn dùng lại Build Cache.
- **Không đặt** `AI_MOCK`, `VERCEL`. `CSP_REPORT_ONLY=1` chỉ dùng khi sự cố (mục 13).

### 7.4. Cài đặt dự án

Mở dự án → **Settings**:

| Trang | Làm gì |
|---|---|
| **Environments** → **Production** → **Branch Tracking** | Đổi `main` thành `production`, **Save**. Từ đây `main` thuộc Preview |
| **Functions** → **Function Region** → **Asia Pacific** | Chọn Singapore (`sin1`), bỏ `iad1` (Hobby chỉ một vùng), **Save**. Mặc định là Mỹ, xa DB nên mỗi trang chậm thêm nhiều |
| **Functions** → **Fluid Compute** | Giữ **Enabled** |
| **Build and Deployment** → Node.js Version | `22.x`, giống CI |
| **Build and Deployment** → **Ignored Build Step** | Lệnh tùy chỉnh bên dưới, để Dependabot không tạo bản build bằng khóa staging |
| **Deployment Protection** → **Vercel Authentication** | Giữ **Require Log In** với **Standard Protection**: staging chỉ người trong team Vercel xem được, tên miền production vẫn công khai |

```bash
[ "$VERCEL_GIT_COMMIT_REF" != "main" ] && [ "$VERCEL_GIT_COMMIT_REF" != "production" ]
```

(Lệnh trả về 0 thì Vercel **bỏ qua** build; khác 0 thì build.)

Thêm biến cột **Preview** ở bảng 7.3: khi thêm chọn **Preview** và giới hạn ở nhánh `main`. Cuối cùng deploy lại cả hai để nhận vùng và biến mới.

### 7.5. Tên miền

**Production**

1. Dự án → **Domains** ở thanh bên → **Add Existing** → nhập `example.com`. Vercel gợi ý thêm cả `www`: đồng ý, cho `www` chuyển hướng về `example.com`.
2. Trang hiện bản ghi DNS cần thêm: loại **A** cho tên miền gốc, **CNAME** cho tên miền phụ. **Chép đúng giá trị Vercel hiện** (mỗi dự án một giá trị riêng),
   không dùng giá trị trên các bài hướng dẫn cũ.
3. Thêm vào nơi quản lý DNS. Dùng Cloudflare thì để **DNS only**. Không cần đổi nameserver, tránh mất bản ghi email.
4. Chờ tên miền có dấu tích xanh; chứng chỉ HTTPS được cấp tự động.
5. Tên `….vercel.app` của production: mở **⋯** của nó và cho chuyển hướng về `example.com`. Người dùng vào bằng tên đó sẽ không đăng nhập được, vì `APP_ORIGIN` khác.

**Staging**: **Settings → Environments → Preview** → thêm `staging.example.com` cho nhánh `main`, rồi thêm bản ghi **CNAME** như trên.
Địa chỉ Preview tự sinh khác (có mã ngẫu nhiên) chỉ xem được, không đăng nhập hay ghi được. Đó là chủ ý.

Muốn thử staging trên điện thoại: đăng nhập Vercel trên trình duyệt điện thoại, hoặc tạo liên kết chia sẻ của Vercel cho bản deploy đó.

### 7.6. Speed Insights

Dự án → **Speed Insights** ở thanh bên; có nút bật thì bấm. Mã đã gắn sẵn và chỉ gửi số đo khi chạy trên Vercel. Hobby: 10.000 sự kiện mỗi 30 ngày.
Trước khi bật cho người dùng thật, bổ sung việc đo tốc độ vào trang `/quyen-rieng-tu` (hiện chưa nhắc tới).

---

## 8. Nối Supabase Auth với tên miền

Làm cho từng dự án Supabase, với tên miền tương ứng.

### 8.1. URL Configuration

**Authentication → URL Configuration** (`/project/<ref>/auth/url-configuration`):

- **Site URL**: `https://example.com`
- **Redirect URLs**, thêm:
  - `https://example.com/auth/confirm`
  - `https://example.com/auth/callback**`  (có `**` vì địa chỉ này kèm `?next=…`)

Dự án mới để sẵn **Site URL** là `http://localhost:3000`: phải đổi, rồi bấm **Save changes**.

Không thêm `localhost` vào dự án production.

### 8.2. Đăng ký và mật khẩu

**Authentication → Sign In / Providers** (`/project/<ref>/auth/providers`).

Khối **User Signups**, xong bấm **Save changes**:

| Mục | Đặt |
|---|---|
| **Allow new users to sign up** | bật |
| **Allow manual linking** | tắt |
| **Allow anonymous sign-ins** | tắt |
| **Confirm email** | bật |

Khối **Auth Providers** → **Email**, xong bấm **Save**:

| Mục | Đặt |
|---|---|
| **Enable email provider** | bật |
| **Secure email change** | bật |
| **Secure password change** | **bật** (mặc định đang tắt) |
| **Prevent use of leaked passwords** | bật nếu dùng gói Pro |
| Độ dài mật khẩu tối thiểu (kéo xuống dưới) | `8`, giống yêu cầu của web |

**Authentication → Multi-Factor** (`/project/<ref>/auth/mfa`): **TOTP (App Authenticator)** phải là **Enabled**. Tắt thì không ai vào được `/admin`, `/mod`.

### 8.3. CAPTCHA — bật sau cùng

Chỉ bật khi web đã deploy với đủ hai khóa Turnstile; bật sớm thì không ai đăng nhập được.

**Authentication → Attack Protection** (`/project/<ref>/auth/protection`) → khối **Bot and Abuse Protection** → bật **Enable Captcha protection** →
chọn **Cloudflare Turnstile** → dán secret key **của đúng widget môi trường đó** → **Save changes**.

---

## 9. Tạo quản trị viên đầu tiên

Web không có nút tạo admin đầu tiên; phải cấp bằng SQL một lần.

1. Đăng ký tài khoản trên web bằng email của bạn và bấm liên kết xác minh.
2. Supabase → **SQL Editor**, thay email rồi chạy:

   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'admin' from auth.users
   where email = 'ban@example.com' and email_confirmed_at is not null
   on conflict do nothing
   returning user_id, role;
   ```

   Phải trả về đúng 1 dòng. Không có dòng nào: email sai, chưa xác minh, hoặc đã là admin.
3. Trên web, mở `/me/bao-mat` → **Thiết lập ứng dụng xác thực (TOTP)** → quét mã QR → nhập mã 6 số → **Kích hoạt TOTP**.
   Lưu cả mã bí mật vào trình quản lý mật khẩu, phòng khi mất điện thoại.
4. Mở `/admin`. Trang hỏi mã thì nhập ở **Xác minh hai lớp (MFA)**.
5. Các vai trò sau cấp ở `/admin/nguoi-dung`. Nên có **admin thứ hai** để khỏi tự khóa mình ở ngoài.

Trang `/admin/thong-ke` sẽ hiện một cảnh báo thay đổi vai trò: đúng như thiết kế, xem rồi xác nhận.

---

## 10. Kiểm tra sau khi triển khai

Làm trên staging trước, đạt hết mới ra production.

| # | Thao tác | Kết quả đúng |
|---|---|---|
| 1 | Mở `/api/v1/health` | `{"ok":true}` |
| 2 | Mở trang chủ, F12 → **Console** | Không có lỗi CSP |
| 3 | Đăng ký bằng email **ngoài** tổ chức Supabase (ví dụ một Gmail khác) | Nhận email, không vào Spam; bấm liên kết thì xác minh xong |
| 4 | Quên mật khẩu → đặt mật khẩu mới | Đăng nhập được bằng mật khẩu mới |
| 5 | Đăng nhập Google | Quay về web, đã đăng nhập |
| 6 | Mở `/admin` khi chưa nhập mã TOTP | Bị yêu cầu xác thực hai lớp |
| 7 | Tạo truyện, tải bìa, thêm chương tiếng Anh, đăng | Bìa hiển thị; chương đọc được |
| 8 | Bấm dịch AI một chương | Chữ hiện dần; tải lại vẫn còn bản dịch |
| 9 | Bình luận, thêm GIF (nếu có khóa) | Hiện bình luận hoặc báo đang chờ duyệt |
| 10 | Gửi thử form `/ban-quyen/yeu-cau-go` | Báo đã nhận; thấy ở `/mod/ban-quyen` |
| 11 | `/admin/cau-hinh` → **Tính năng** → bật bảo trì rồi tắt | Có banner; đọc được, không ghi được |
| 12 | `/robots.txt`, `/sitemap.xml` | Địa chỉ đúng tên miền, không phải `localhost` |
| 13 | Vercel → **Deployments** → bản mới nhất | Hàm chạy ở Singapore (`sin1`) |

Nghe đọc và đọc ngoại tuyến trên điện thoại thật: làm theo [`release-checklist.md`](release-checklist.md) mục 3.
Nhãn dán bình luận: tải lên ở `/admin/cau-hinh` → **Nhãn dán**.

---

## 11. Sao lưu hằng ngày

Gói Free của Supabase không cho tải bản sao lưu, nên repo có sẵn workflow **Backup**. Chi tiết và cách khôi phục: [`ops/backup-restore.md`](ops/backup-restore.md).

1. Lấy chuỗi kết nối: Supabase production → **Connect** → **Session pooler** (cổng `5432`), thay `[YOUR-DATABASE-PASSWORD]`.
   Mật khẩu có ký tự `& # ? @ /` thì phải mã hóa dạng `%26`, `%23`… Không dùng cổng `6543` hay kết nối trực tiếp (chỉ có IPv6).
2. GitHub → repo → **Settings** → **Environments** → **New environment** → tên `backup` → **Configure environment**.
3. Ở **Environment secrets** → **Add environment secret**, thêm hai secret:
   - `SUPABASE_DB_URL`: chuỗi ở bước 1.
   - `BACKUP_PASSPHRASE`: chuỗi ngẫu nhiên ít nhất 40 ký tự, và lưu một bản ngoài GitHub. Mất chuỗi này là mất bản sao lưu.
4. **Settings** → **Secrets and variables** → **Actions** → tab **Variables** → **New repository variable**: `BACKUP_ENABLED` = `true`.
5. **Actions** → **Backup** → **Run workflow**. Job phải xanh, gồm cả bước thử khôi phục.

Cần biết:

- **Repo công khai nên ai có tài khoản GitHub cũng tải được file sao lưu.** File đã mã hóa AES-256, an toàn chỉ dựa vào `BACKUP_PASSPHRASE`: đừng đặt chuỗi ngắn hay dễ đoán.
  Bản sao lưu có email người dùng. Chuyển repo sang riêng tư thì gói GitHub Free không dùng được Environments, khi đó phải đổi cách đặt secret.
- Lịch đặt 02:23 nhưng GitHub hay chạy trễ: các ngày gần đây chạy từ khoảng 05:50 đến 09:30 sáng.
- Repo công khai không có hoạt động 60 ngày thì GitHub tự tắt lịch chạy.
- File giữ 7 ngày và **không gồm ảnh** trong Storage.

---

## 12. Ra bản mới

1. Mã đã ở `main`, workflow **CI** xanh cho đúng commit đó.
2. Có migration mới thì đẩy **staging** trước (mục 2.2), rồi kiểm tra trên staging.
3. Đẩy migration đó lên **production**. Luôn đẩy **DB trước, mã sau**.
4. Đưa mã lên production:

   ```bash
   git fetch origin
   git push origin origin/main:production
   ```

   Lệnh bị từ chối thì dừng và tìm hiểu, không dùng `--force`.
5. Vercel → **Deployments**: chờ **Ready**, rồi làm lại các dòng 1, 2, 3, 8 ở mục 10.

**Đổi tên miền** thì sửa đủ: Vercel (**Domains**, `APP_ORIGIN`, `NEXT_PUBLIC_SITE_URL`) → Supabase URL Configuration → Turnstile (widget → **Settings** → hostname → **Save**) →
Google (JavaScript origins, Branding) → **Redeploy**.

**Thay khóa bí mật**: tạo khóa mới → thay trên Vercel (và Supabase nếu là Turnstile) → **Redeploy** → kiểm tra → mới thu hồi khóa cũ.

### Theo dõi hằng tuần

| Xem ở đâu | Để ý |
|---|---|
| `/admin/thong-ke` → **Cảnh báo vận hành** | Dung lượng DB, ngân sách AI, hàng chờ kiểm duyệt, đổi vai trò |
| Vercel → trang chính của team → ô **Usage** | Active CPU (4 giờ/tháng), băng thông. Vượt mức thì Hobby có thể bị dừng tới 30 ngày |
| Vercel → **Logs** | Lỗi 5xx. Hobby chỉ giữ 1 giờ, nên xem ngay khi có sự cố |
| Supabase → **Advisors** | Cảnh báo mới về bảo mật, hiệu năng |
| GitHub → **Actions** | Backup, CI xanh |
| AI Studio → **Spend** | Chi phí Gemini |

---

## 13. Sự cố và quay lui

| Tình huống | Làm gì |
|---|---|
| Bản mới lỗi nặng | Vercel → **Overview** → **Instant Rollback** → chọn bản trước → **Continue** → **Confirm Rollback**. Hobby chỉ lùi được một bản |
| Cần khóa ghi tạm thời | `/admin/cau-hinh` → **Tính năng** → bật **Chế độ bảo trì toàn trang**. Người đọc vẫn đọc được |
| `/admin` không vào được mà cần bảo trì | SQL Editor: `update public.app_config set value = 'true' where key = 'feature.maintenance';` |
| CSP chặn nhầm sau khi cập nhật | Đặt `CSP_REPORT_ONLY=1`, **Redeploy**. Bỏ ngay khi sửa xong |
| AI tốn tiền bất thường | Giảm **Trần dịch toàn hệ thống (ký tự/ngày)** ở `/admin/cau-hinh` → **AI & hạn mức**, hoặc tắt khóa ở AI Studio. Đọc truyện không bị ảnh hưởng |
| Lộ khóa | Thu hồi khóa ở nhà cung cấp trước, rồi thay khóa mới như mục 12 |
| Hỏng dữ liệu | Bật bảo trì → khôi phục vào dự án Supabase **mới** theo [`ops/backup-restore.md`](ops/backup-restore.md) |

Lưu ý khi lùi bản:

- Vercel **tắt tự động đưa bản mới lên production** sau khi lùi. Sửa xong phải bấm **Manage** trên ô **Production Deployment**, chọn bản đúng → **Confirm**.
- Bản cũ dùng biến môi trường cũ của lúc nó được build.
- DB **không** lùi theo. Muốn sửa DB thì viết migration mới; không sửa hay xóa migration đã đẩy.

---

## 14. Lỗi thường gặp

| Triệu chứng | Nguyên nhân thường gặp |
|---|---|
| Build lỗi `Invalid public Supabase configuration` | Thiếu hai biến `NEXT_PUBLIC_SUPABASE_*` ở đúng môi trường (Production/Preview) |
| Build lỗi khi đọc DB | Chưa đẩy migration, hoặc dự án Supabase đang tạm dừng (vào dashboard để khôi phục) |
| Build lỗi tải Google Fonts | Lỗi mạng tạm thời: **Redeploy** |
| Đọc được nhưng mọi thao tác ghi báo lỗi quyền (403) | Đang mở bằng địa chỉ khác `APP_ORIGIN` (có `www`, tên `.vercel.app`) |
| Ghi báo lỗi 500 | Chưa mở schema `api` (2.3), thiếu `SUPABASE_SECRET_KEY`, hoặc `APP_ORIGIN` sai dạng |
| Đăng nhập luôn thất bại sau khi bật CAPTCHA | Secret trong Supabase không cùng widget với site key trên web, hoặc hostname chưa thêm vào widget |
| Form gỡ bản quyền luôn báo chưa xác minh | Dùng khóa thử trên web thật, hoặc hostname Turnstile khác `APP_ORIGIN` |
| Không nhận được email | Chưa có SMTP riêng; tên miền chưa xác minh; hết hạn mức giờ/ngày. Xem **Logs** của nhà gửi email và của Supabase Auth |
| Liên kết trong email mở về trang chủ, không xác minh | `/auth/confirm` chưa có trong **Redirect URLs** nên Supabase dùng **Site URL** thay thế |
| Liên kết trong email báo không hợp lệ hoặc hết hạn | Mẫu email chưa sửa (4.3), click tracking đang bật, hoặc liên kết đã dùng |
| Google báo `redirect_uri_mismatch` | Redirect URI ở Google phải là địa chỉ `…supabase.co/auth/v1/callback` |
| Google xong nhưng về trang chủ, chưa đăng nhập | Thiếu `/auth/callback**` trong **Redirect URLs** |
| Ảnh bìa không hiện | `NEXT_PUBLIC_SUPABASE_URL` lúc build khác dự án đang chứa ảnh: sửa rồi **Redeploy** |
| Dịch AI báo không khả dụng | Sai tên biến (`GEMINI_API_KEY` không có tác dụng), hết hạn mức, hoặc model bị nhà cung cấp gỡ: đổi ở `/admin/cau-hinh` |
| Đổi biến nhưng không có tác dụng | Chưa **Redeploy**, hoặc đặt nhầm môi trường |
| Trang nào cũng chậm khoảng 1 giây | Hàm đang chạy ở Mỹ (`iad1`) thay vì `sin1` (7.4) |

---

## 15. Nguồn

- Vercel: [Git](https://vercel.com/docs/git) · [Environment Variables](https://vercel.com/docs/environment-variables/managing-environment-variables) ·
  [Domains](https://vercel.com/docs/domains/working-with-domains/add-a-domain) · [Deployment Protection](https://vercel.com/docs/deployment-protection) ·
  [Instant Rollback](https://vercel.com/docs/instant-rollback) · [Hobby](https://vercel.com/docs/plans/hobby)
- Supabase: [Migration](https://supabase.com/docs/guides/deployment/database-migrations) · [CLI db push](https://supabase.com/docs/reference/cli/supabase-db-push) ·
  [Schema riêng](https://supabase.com/docs/guides/api/using-custom-schemas) · [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) ·
  [Mẫu email](https://supabase.com/docs/guides/auth/auth-email-templates) · [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) ·
  [Google](https://supabase.com/docs/guides/auth/social-login/auth-google) · [CAPTCHA](https://supabase.com/docs/guides/auth/auth-captcha) ·
  [Kết nối Postgres](https://supabase.com/docs/guides/database/connecting-to-postgres)
- [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/) · [Resend: thêm tên miền](https://resend.com/docs/dashboard/domains/add-a-domain) ·
  [Google: Audience](https://support.google.com/cloud/answer/15549945) · [Gemini API key](https://aistudio.google.com/docs/api-key) ·
  [Gemini billing](https://aistudio.google.com/docs/billing) · [OpenRouter limits](https://openrouter.ai/docs/api/reference/limits) ·
  [GIPHY](https://developers.giphy.com/docs/api/) · [GitHub Environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)

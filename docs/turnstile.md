# Cloudflare Turnstile — khóa và cách đặt

Dùng cho: form đăng ký/đăng nhập/quên mật khẩu (Supabase Auth captcha) và form yêu cầu gỡ bản quyền `/ban-quyen/yeu-cau-go`
(máy chủ tự gọi siteverify trước `api.create_takedown`, task P5-05).

## Biến môi trường

| Biến | Nơi dùng | Bí mật? |
|---|---|---|
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | widget trên trình duyệt | Không (công khai) |
| `TURNSTILE_SECRET_KEY` | `src/server/security/turnstile.ts` (siteverify) | **Có** — chỉ đặt trong `.env.local` / Vercel, không commit |

Khóa **thật** lấy ở Cloudflare Dashboard → Application security → Turnstile → Add widget manually (hostname: domain production + `localhost` nếu muốn thử thật).
Không ghi khóa thật vào file này hay bất kỳ file nào được commit. Muốn lưu bản ghi nhớ trong `docs/` thì dùng `docs/key.txt`
(đã nằm trong `.gitignore`; agent không đọc file đó).

## Khóa thử chính thức của Cloudflare (công khai, chỉ dùng local/test)

Nguồn: https://developers.cloudflare.com/turnstile/troubleshooting/testing/ (kiểm tra 2026-12-18)

| Site key | Hành vi |
|---|---|
| `1x00000000000000000000AA` | luôn thành công (hiện widget) |
| `2x00000000000000000000AB` | luôn thất bại (hiện widget) |
| `1x00000000000000000000BB` | luôn thành công (ẩn) |
| `2x00000000000000000000BB` | luôn thất bại (ẩn) |
| `3x00000000000000000000FF` | buộc thử thách tương tác |

| Secret key | Hành vi |
|---|---|
| `1x0000000000000000000000000000000AA` | siteverify luôn thành công |
| `2x0000000000000000000000000000000AA` | siteverify luôn thất bại |
| `3x0000000000000000000000000000000AA` | lỗi `timeout-or-duplicate` |

Site key thử sinh token giả `XXXX.DUMMY.TOKEN.XXXX`; secret thử chỉ nhận token giả này, secret thật thì từ chối nó.
Vì vậy local phải dùng **cặp** khóa thử, production dùng **cặp** khóa thật.

## Đặt cho local (người dùng tự sửa `.env.local`)

```
NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
```

- Supabase Auth local: captcha đang tắt (khối `captcha` bị chú thích trong `supabase/config.jsonc`) nên form đăng nhập không cần khóa thật.
- E2E (`playwright.config.ts`) tắt Turnstile; máy chủ chỉ bỏ qua siteverify khi `APP_ORIGIN` là localhost **và** `TURNSTILE_SECRET_KEY` trống.
  Ngoài localhost mà thiếu khóa → từ chối (fail closed).
- Khóa thử Cloudflare: siteverify trả `hostname: "example.com"` + `metadata.result_with_testing_key`; máy chủ chỉ chấp nhận khi
  `APP_ORIGIN` là localhost/127.0.0.1 (production luôn từ chối khóa thử). Đã thử thật 2026-12-18: secret `1x…AA` + token
  `XXXX.DUMMY.TOKEN.XXXX` → 202; secret `2x…AA`/`3x…AA` hoặc token rỗng → 403.

## Staging / production

Từng bước trên giao diện hiện tại: [`deploy.md`](deploy.md) mục 3, 7.3 và 8.3.

1. Tạo widget trên Cloudflare, lấy site key + secret key.
2. Vercel → Environment Variables: `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` (loại **Secret**), rồi deploy lại.
3. Sau khi web đã deploy với đủ hai khóa: Supabase Dashboard → Authentication → Attack Protection →
   **Enable Captcha protection** → Cloudflare Turnstile, cùng secret key → **Save changes**.

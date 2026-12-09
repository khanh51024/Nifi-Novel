const LOCAL_HTTP_ORIGIN = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/;

/**
 * Tùy chọn cookie phiên Supabase dùng chung cho proxy và server client.
 * Bản build chạy trên http://localhost (E2E_PROD, `next start`) không đặt Secure: WebKit không lưu cookie Secure qua http.
 * Mọi origin khác ở production (https thật) luôn Secure.
 */
export function sessionCookieOptions() {
  const localHttp = LOCAL_HTTP_ORIGIN.test(process.env.APP_ORIGIN ?? "");
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && !localHttp,
  } as const;
}

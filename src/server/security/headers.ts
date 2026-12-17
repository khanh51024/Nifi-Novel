// Shared by the proxy and the Next.js config loader. This module only uses public configuration.
export const cspReportOnlyHeader = "Content-Security-Policy-Report-Only";

export const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-Frame-Options", value: "DENY" },
];

export function contentSecurityPolicy(nonce?: string) {
  const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const origin = configuredUrl && URL.canParse(configuredUrl) ? new URL(configuredUrl).origin : "";
  const supabase = /^https?:\/\/[^\s;,]+$/.test(origin) ? ` ${origin}` : "";
  const nonceSource = nonce ? ` 'nonce-${nonce}'` : "";
  const strictDynamic = nonce ? " 'strict-dynamic'" : "";

  return [
    "default-src 'self'",
    `script-src 'self'${nonceSource}${strictDynamic} https://challenges.cloudflare.com`,
    `style-src 'self'${nonceSource}`,
    `img-src 'self' blob: data:${supabase} https://*.giphy.com`,
    "media-src 'self' https://*.giphy.com",
    // cdn.jsdelivr.net: dữ liệu emoji (emojibase-data) của bộ chọn frimousse (P4-02); P6-02 cân nhắc tự host qua `emojibaseUrl`.
    `connect-src 'self'${supabase} https://api.giphy.com https://cdn.jsdelivr.net`,
    "frame-src https://challenges.cloudflare.com",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

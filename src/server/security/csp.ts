import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { READER_INIT_SCRIPT, THEME_INIT_SCRIPT } from "@/lib/security/inline-scripts";
import { cspHeader, cspReportOnlyHeader } from "./headers";

const inlineScriptSources = [THEME_INIT_SCRIPT, READER_INIT_SCRIPT].map(
  (script) => `'sha256-${createHash("sha256").update(script).digest("base64")}'`,
).join(" ");

// Sonner and Radix Select inject these fixed stylesheets without a nonce.
const inlineStyleSources = [
  "'sha256-StEaX+se6YS7pqjzrzMIA0KaX9zF/8zAhvQXZAe5epY='",
  "'sha256-441zG27rExd4/il+NvIqyL8zFx5XmyNQtE381kSkUJk='",
  // UI libraries can attach an empty style element before filling it.
  "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='",
].join(" ");

const httpLoopbackOrigin = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\/?$/i;

function isHttpLoopbackOrigin(value: string | undefined) {
  return value !== undefined && httpLoopbackOrigin.test(value) && URL.canParse(value);
}

export function getCspResponseHeader() {
  return process.env.CSP_REPORT_ONLY === "1" ? cspReportOnlyHeader : cspHeader;
}

export function contentSecurityPolicy(nonce?: string) {
  const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const origin = configuredUrl && URL.canParse(configuredUrl) ? new URL(configuredUrl).origin : "";
  const supabase = /^https?:\/\/[^\s;,]+$/.test(origin) ? ` ${origin}` : "";
  const nonceSource = nonce ? ` 'nonce-${nonce}'` : "";
  const strictDynamic = nonce ? " 'strict-dynamic'" : "";
  const developmentEval = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";

  return [
    "default-src 'self'",
    `script-src 'self'${nonceSource}${strictDynamic}${developmentEval} ${inlineScriptSources} https://challenges.cloudflare.com`,
    `style-src 'self'${nonceSource} ${inlineStyleSources}`,
    // React and UI libraries render style attributes for layout and positioning.
    "style-src-attr 'unsafe-inline'",
    `img-src 'self' blob: data:${supabase} https://*.giphy.com`,
    "media-src 'self' https://*.giphy.com",
    // Frimousse loads Emojibase data from jsDelivr.
    `connect-src 'self'${supabase} https://api.giphy.com https://cdn.jsdelivr.net`,
    "frame-src https://challenges.cloudflare.com",
    "worker-src 'self'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // WebKit upgrades loopback script and font requests even on an HTTP document.
    ...(isHttpLoopbackOrigin(process.env.APP_ORIGIN) ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function createNoncePolicy() {
  const nonce = randomBytes(16).toString("base64");
  return { nonce, policy: contentSecurityPolicy(nonce) };
}

import type { NextConfig } from "next";
import {
  contentSecurityPolicy,
  cspReportOnlyHeader,
  securityHeaders,
} from "./src/server/security/headers";

// Public Storage buckets (covers, avatars) of the configured Supabase project only.
function supabaseImagePatterns(): NonNullable<NextConfig["images"]>["remotePatterns"] {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return [];
  const url = new URL(raw);
  return [{
    protocol: url.protocol === "http:" ? "http" : "https",
    hostname: url.hostname,
    port: url.port,
    pathname: "/storage/v1/object/public/**",
  }];
}

const nextConfig: NextConfig = {
  cacheComponents: true,
  images: {
    remotePatterns: supabaseImagePatterns(),
    // Local Supabase runs on 127.0.0.1; Next blocks private IPs by default.
    dangerouslyAllowLocalIP: process.env.NODE_ENV !== "production",
  },
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // The private and auth pages in the proxy matcher get a per-request policy.
        source: "/((?!(?:me|studio|mod|admin|dang-nhap|dang-ky|quen-mat-khau|dat-lai-mat-khau|xac-minh-mfa)(?:/|$)).*)",
        headers: [{ key: cspReportOnlyHeader, value: contentSecurityPolicy() }],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

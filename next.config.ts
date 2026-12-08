import type { NextConfig } from "next";
import {
  contentSecurityPolicy,
  cspReportOnlyHeader,
  securityHeaders,
} from "./src/server/security/headers";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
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

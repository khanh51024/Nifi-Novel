import type { MetadataRoute } from "next";
import { sitemapUrl } from "@/server/services/sitemap";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      disallow: [
        ...["me", "studio", "mod", "admin", "api"].flatMap((path) => [
          `/${path}$`, `/${path}/`, `/${path}?`,
        ]),
        "/tim-kiem?", "/tim-kiem/?",
      ],
    },
    sitemap: sitemapUrl("/sitemap.xml"),
  };
}

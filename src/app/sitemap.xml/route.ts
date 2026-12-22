import { connection } from "next/server";
import { getSitemap, getSitemapFiles, renderSitemap, renderSitemapIndex, xmlResponse } from "@/server/services/sitemap";

export async function GET(request: Request): Promise<Response> {
  await connection();
  const file = new URL(request.url).searchParams.get("file");
  if (file !== null) {
    const entries = await getSitemap(file);
    return entries ? xmlResponse(renderSitemap(entries)) : new Response(null, { status: 404 });
  }
  return xmlResponse(renderSitemapIndex(await getSitemapFiles()));
}

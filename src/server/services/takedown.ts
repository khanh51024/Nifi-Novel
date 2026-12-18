import "server-only";

import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { appOriginSchema } from "@/env";
import { novelSlugSchema, rankingTypeSchema } from "@/lib/contracts/catalog";
import { modTakedownSchema, takedownCreatedSchema } from "@/lib/contracts/takedown";
import { uuidSchema } from "@/lib/schemas/common";
import type { ModTakedownQuery, TakedownDecisionInput, TakedownInput } from "@/lib/schemas/takedown";
import type { Actor } from "@/server/auth/get-actor";
import { createPublicClient } from "@/server/db/public-client";
import { rpc } from "@/server/db/rpc";
import { getServiceClient } from "@/server/db/service-client";
import { ApiProblem } from "@/server/http/errors";
import { verifyTurnstile } from "@/server/security/turnstile";
import { CATALOG_CACHE_TAGS } from "./catalog";
import { decodeGlossaryCursor, pageByCreation, parseDatabaseResult } from "./glossary";

function clientIp(request: Request) {
  // Same forwarding-header convention as the public catalog limiter.
  const header = process.env.VERCEL === "1" ? "x-vercel-forwarded-for" : "x-forwarded-for";
  const ip = request.headers.get(header)?.split(",").at(-1)?.trim() ?? "";
  if (isIP(ip) === 4) return ip;
  if (isIP(ip) !== 6 || ip.includes("%")) return undefined;
  const normalized = new URL(`http://[${ip}]`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(normalized);
  if (!mapped) return normalized;
  const high = parseInt(mapped[1], 16);
  const low = parseInt(mapped[2], 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

export async function createTakedown(request: Request, input: TakedownInput) {
  const target = new URL(input.url);
  const origin = appOriginSchema.safeParse(
    process.env.APP_ORIGIN ?? (process.env.NODE_ENV === "development" ? "http://localhost:3000" : undefined),
  );
  if (!origin.success) throw new ApiProblem("INTERNAL");
  if (target.origin !== origin.data || target.username || target.password) {
    throw new ApiProblem("VALIDATION_FAILED");
  }
  const slug = novelSlugSchema.safeParse(/^\/truyen\/([^/]+)(?:\/chuong-[1-9]\d*)?\/?$/.exec(target.pathname)?.[1]);
  const ip = clientIp(request);
  if (!await verifyTurnstile(input.turnstileToken, ip)) throw new ApiProblem("FORBIDDEN");

  const client = getServiceClient();
  const { data: allowed, error: limitError } = await client.rpc("check_public_rate_limit", {
    p_bucket: "takedown",
    p_key_hash: createHash("sha256").update(ip ?? "unknown").digest("hex"),
    p_limit: 10,
    p_window: 3_600,
  });
  if (limitError) throw limitError;
  if (allowed === false) throw new ApiProblem("RATE_LIMITED", { retryAfter: 3_600 });
  if (allowed !== true) throw new ApiProblem("INTERNAL");

  const { data, error } = await client.rpc("create_takedown", {
    p_name: input.name, p_email: input.email.toLowerCase(), p_url: input.url,
    p_description: input.description, p_sworn: input.truthConfirmed,
    p_slug: slug.success ? slug.data : null,
  });
  if (error) throw error;
  return parseDatabaseResult(takedownCreatedSchema, { id: data });
}

export async function listModTakedowns(actor: Actor, query: ModTakedownQuery) {
  const after = decodeGlossaryCursor(query.cursor);
  const rows = parseDatabaseResult(z.array(modTakedownSchema), await rpc("list_mod_takedowns", {
    p_staff_session: actor.aal === "aal2", p_status: query.status ?? null,
    p_after_at: after?.createdAt ?? null, p_after_id: after?.id ?? null, p_limit: query.limit,
  }, actor));
  const page = pageByCreation(rows, query.limit);
  return {
    ...page,
    items: page.items.map((item) => {
      const handler = item.handledBy;
      if (!handler?.avatarUrl) return item;
      const { publicUrl } = createPublicClient().storage.from("avatars").getPublicUrl(handler.avatarUrl).data;
      return { ...item, handledBy: { ...handler, avatarUrl: publicUrl } };
    }),
  };
}

const removedNovelSchema = z.object({ novelId: uuidSchema, slug: novelSlugSchema });

export async function decideTakedown(actor: Actor, id: string, input: TakedownDecisionInput) {
  const data = await rpc("handle_takedown", {
    p_staff_session: actor.aal === "aal2", p_request: id, p_remove: input.remove,
    p_note: input.note, p_novel: input.novelId,
  }, actor);
  if (!input.remove) return;
  const { novelId, slug } = parseDatabaseResult(removedNovelSchema, data);
  const tags = [
    CATALOG_CACHE_TAGS.novel(novelId), CATALOG_CACHE_TAGS.novelSlug(slug), CATALOG_CACHE_TAGS.toc(novelId),
    CATALOG_CACHE_TAGS.genres, ...rankingTypeSchema.options.map(CATALOG_CACHE_TAGS.rankings),
  ];
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
}

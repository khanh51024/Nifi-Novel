import { after } from "next/server";
import {
  COMMENT_IDEMPOTENCY_HEADER, commentCreateInputSchema, commentIdempotencyKeySchema, commentListQuerySchema,
} from "@/lib/schemas/community";
import { getActor } from "@/server/auth/get-actor";
import { ApiProblem } from "@/server/http/errors";
import { enforcePublicRateLimit } from "@/server/http/rate-limit";
import { withApi } from "@/server/http/with-api";
import { moderateText } from "@/server/moderation/ai-moderate";
import { commentWriteResponse, createComment, listComments } from "@/server/services/community";
import { readJson, readListQuery } from "@/server/services/glossary";

export const GET = withApi(async (request) => {
  await enforcePublicRateLimit(request, "community");
  const query = commentListQuerySchema.parse(readListQuery(request));
  return Response.json(await listComments(query, await getActor()), {
    headers: { "Cache-Control": "private, no-store" },
  });
});

export const POST = withApi(async (request, { actor, requestId }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const key = commentIdempotencyKeySchema.parse(request.headers.get(COMMENT_IDEMPOTENCY_HEADER));
  const input = commentCreateInputSchema.parse(await readJson(request));
  return commentWriteResponse(requestId, async () => {
    const { comment, needsModeration } = await createComment(input, key, actor);
    const { id, body, gif, novelId, editedAt } = comment;
    if (body ? needsModeration : gif !== null) {
      const snapshot = { targetType: "comment" as const, targetId: id, text: body, editedAt };
      after(() => moderateText(gif ? { ...snapshot, gif, novelId } : snapshot));
    }
    return Response.json(comment, { status: 201 });
  });
}, { auth: true });

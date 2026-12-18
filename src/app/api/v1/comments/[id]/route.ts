import { after } from "next/server";
import { uuidSchema } from "@/lib/schemas/common";
import { commentEditInputSchema } from "@/lib/schemas/community";
import { ApiProblem } from "@/server/http/errors";
import { withApi } from "@/server/http/with-api";
import { moderateText } from "@/server/moderation/ai-moderate";
import { commentWriteResponse, deleteComment, editComment } from "@/server/services/community";
import { readJson } from "@/server/services/glossary";

type Route = { params: Promise<{ id: string }> };

export const PATCH = withApi<Route>(async (request, { actor, route, requestId }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const id = uuidSchema.parse((await route.params).id);
  const input = commentEditInputSchema.parse(await readJson(request));
  return commentWriteResponse(requestId, async () => {
    const comment = await editComment(id, input, actor);
    const { body, gif, novelId, editedAt } = comment;
    if (body || gif) {
      const snapshot = { targetType: "comment" as const, targetId: id, text: body, editedAt };
      after(() => moderateText(gif ? { ...snapshot, gif, novelId } : snapshot));
    }
    return Response.json(comment);
  });
}, { auth: true });

export const DELETE = withApi<Route>(async (_request, { actor, route }) => {
  if (!actor) throw new ApiProblem("UNAUTHENTICATED");
  const id = uuidSchema.parse((await route.params).id);
  await deleteComment(id, actor);
  return new Response(null, { status: 204 });
}, { auth: true });

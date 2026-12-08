import { withApi } from "@/server/http/with-api";

export const GET = withApi(() => Response.json({ ok: true }));

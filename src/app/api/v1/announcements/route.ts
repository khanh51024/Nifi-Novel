import { withApi } from "@/server/http/with-api";
import { listAnnouncements } from "@/server/services/notifications";

export const GET = withApi(async () => Response.json(await listAnnouncements()));

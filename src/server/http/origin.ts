import "server-only";

import { appOriginSchema } from "@/env";
import { ApiProblem } from "./errors";

const writeMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function isWriteMethod(method: string): boolean {
  return writeMethods.has(method);
}

export function assertSameOrigin(request: Request): void {
  const configured = process.env.APP_ORIGIN;
  const expected = appOriginSchema.safeParse(
    configured ?? (process.env.NODE_ENV === "development" ? "http://localhost:3000" : undefined),
  );
  if (!expected.success) throw new ApiProblem("INTERNAL");

  if (request.headers.get("origin") !== expected.data) throw new ApiProblem("FORBIDDEN");
}

import "server-only";

import { ZodError } from "zod";
import type { ApiError, ErrorCode } from "@/lib/contracts";

const problems = {
  UNAUTHENTICATED: [401, "Bạn cần đăng nhập để dùng chức năng này."],
  FORBIDDEN: [403, "Bạn không có quyền thực hiện thao tác này."],
  VALIDATION_FAILED: [400, "Một số thông tin chưa hợp lệ."],
  CONTENT_BLOCKED: [422, "Nội dung không phù hợp. Vui lòng chỉnh sửa rồi gửi lại."],
  RATE_LIMITED: [429, "Bạn thao tác hơi nhanh. Vui lòng thử lại sau."],
  QUOTA_EXCEEDED: [429, "Bạn đã dùng hết hạn mức hôm nay."],
  TRANSLATION_IN_PROGRESS: [409, "Chương đang được dịch, kết quả sẽ hiện ngay khi xong."],
  AI_UNAVAILABLE: [503, "Dịch vụ dịch đang bận. Vui lòng thử lại sau ít phút."],
  MAINTENANCE: [503, "Hệ thống đang bảo trì. Vui lòng thử lại sau."],
  INTERNAL: [500, "Đã có lỗi xảy ra. Vui lòng thử lại."],
  MFA_REQUIRED: [403, "Bạn cần xác thực hai lớp để thực hiện thao tác này.", "FORBIDDEN"],
  ACCOUNT_BANNED: [403, "Tài khoản đang bị khóa.", "FORBIDDEN"],
  NOT_FOUND: [404, "Không tìm thấy tài nguyên.", "FORBIDDEN"],
  CONFLICT: [409, "Dữ liệu bị trùng hoặc đã thay đổi.", "VALIDATION_FAILED"],
} as const satisfies Record<string, readonly [number, string, ErrorCode?]>;

type ProblemKind = Exclude<keyof typeof problems, "MAINTENANCE">;
type ProblemOptions = { detail?: string; retryAfter?: number; fields?: string[] };

export class ApiProblem extends Error {
  constructor(
    readonly kind: ProblemKind,
    readonly options: ProblemOptions = {},
  ) {
    super(problems[kind][1]);
    this.name = "ApiProblem";
  }
}

export function toApiProblem(error: unknown): ApiProblem {
  if (error instanceof ApiProblem) return error;
  if (error instanceof ZodError) return new ApiProblem("VALIDATION_FAILED");
  if (error === null || typeof error !== "object" || !("code" in error) || typeof error.code !== "string") {
    return new ApiProblem("INTERNAL");
  }

  switch (error.code) {
    case "PT429": {
      const details = "details" in error ? error.details : undefined;
      const seconds = typeof details === "string" && /^\d+$/.test(details) ? Number(details) : 0;
      const retryAfter = Number.isSafeInteger(seconds) && seconds > 0 ? seconds : 60;
      return new ApiProblem("RATE_LIMITED", { retryAfter });
    }
    case "23505":
    case "PT409":
      return new ApiProblem("CONFLICT");
    case "23514":
      return new ApiProblem("VALIDATION_FAILED");
    case "PT400":
      return new ApiProblem("VALIDATION_FAILED", "details" in error && error.details === "gif"
        ? { detail: "Tính năng gửi GIF đang tắt.", fields: ["gif"] }
        : {});
    case "42501":
    case "PT403":
      return new ApiProblem("FORBIDDEN");
    case "PT401":
      return new ApiProblem("UNAUTHENTICATED");
    case "P0002":
    case "PT404":
      return new ApiProblem("NOT_FOUND");
    case "PT422":
      return new ApiProblem("CONTENT_BLOCKED");
    case "PGRST116":
      // A singular query can fail for either zero rows or multiple rows.
      if ("details" in error && error.details === "The result contains 0 rows") {
        return new ApiProblem("NOT_FOUND");
      }
      return new ApiProblem("INTERNAL");
    default:
      return new ApiProblem(/^22[A-Z0-9]{3}$/.test(error.code) ? "VALIDATION_FAILED" : "INTERNAL");
  }
}

export function problemResponse(problem: ApiProblem, requestId: string): Response {
  return respondWithProblem(problem.kind, requestId, problem.options);
}

export function maintenanceProblemResponse(requestId: string): Response {
  return respondWithProblem("MAINTENANCE", requestId);
}

function respondWithProblem(kind: keyof typeof problems, requestId: string, options: ProblemOptions = {}): Response {
  const [status, title, code] = problems[kind];
  const type = `/errors/${kind.toLowerCase().replaceAll("_", "-")}`;
  const body: Omit<ApiError, "code"> & { code: ErrorCode | "MAINTENANCE"; fields?: string[] } = {
    type,
    title,
    status,
    code: code ?? kind as ErrorCode | "MAINTENANCE",
    detail: options.detail ?? title,
    requestId,
    ...(options.fields && { fields: options.fields }),
  };

  const headers = new Headers({
    "Content-Type": "application/problem+json",
    "Cache-Control": "private, no-store",
    "X-Request-Id": requestId,
  });
  if (options.retryAfter !== undefined) {
    headers.set("Retry-After", String(options.retryAfter));
  }
  return Response.json(body, { status, headers });
}

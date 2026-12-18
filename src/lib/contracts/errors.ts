export const errorCodes = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "VALIDATION_FAILED",
  "CONTENT_BLOCKED",
  "RATE_LIMITED",
  "QUOTA_EXCEEDED",
  "TRANSLATION_IN_PROGRESS",
  "AI_UNAVAILABLE",
  "MAINTENANCE",
  "INTERNAL",
  "PENDING_REVIEW",
] as const;

export type ErrorCode = (typeof errorCodes)[number];

export type ApiError = {
  type: string;
  title: string;
  status: number;
  code: ErrorCode;
  detail: string;
  requestId: string;
};

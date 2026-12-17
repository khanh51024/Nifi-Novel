export { errorCodes } from "./errors";
export type { ApiError, ErrorCode } from "./errors";
export * from "./catalog";
export * from "./library";
export * from "./translation";
export * from "./glossary";
export * from "./community";
export * from "./notifications";
export * from "./moderation";
export * from "./rating";
export * from "../schemas/community";
export * from "../schemas/notifications";
export * from "../schemas/moderation";
export * from "../schemas/rating";
export type { TermListQuery } from "../schemas/glossary";
export type { FeedbackListQuery } from "../schemas/translation";

export type Paginated<T> = {
  items: T[];
  nextCursor: string | null;
};

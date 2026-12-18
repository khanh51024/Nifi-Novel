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
export * from "./studio";
export * from "./content-status";
export * from "./takedown";
export * from "./admin";
export * from "../schemas/community";
export * from "../schemas/notifications";
export * from "../schemas/moderation";
export * from "../schemas/rating";
export * from "../schemas/studio";
export * from "../schemas/content-status";
export * from "../schemas/takedown";
export * from "../schemas/admin";
export type { TermListQuery } from "../schemas/glossary";
export type { FeedbackListQuery } from "../schemas/translation";

export type Paginated<T> = {
  items: T[];
  nextCursor: string | null;
};

export { errorCodes } from "./errors";
export type { ApiError, ErrorCode } from "./errors";
export * from "./catalog";
export * from "./library";

export type Paginated<T> = {
  items: T[];
  nextCursor: string | null;
};

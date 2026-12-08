export { errorCodes } from "./errors";
export type { ApiError, ErrorCode } from "./errors";

export type Paginated<T> = {
  items: T[];
  nextCursor: string | null;
};

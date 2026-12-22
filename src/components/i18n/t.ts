import type vi from "../../../messages/vi.json";
import coreMessages from "./generated/core.json";

type NestedKeyOf<ObjectType extends object> = {
  [Key in keyof ObjectType & (string | number)]: ObjectType[Key] extends object
    ? `${Key}` | `${Key}.${NestedKeyOf<ObjectType[Key]>}`
    : `${Key}`;
}[keyof ObjectType & (string | number)];

export type MessageKey = NestedKeyOf<typeof vi>;

type MessageTree = Record<string, unknown>;

function isRecord(value: unknown): value is MessageTree {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeTree(target: MessageTree, source: MessageTree): void {
  for (const [key, value] of Object.entries(source)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      continue;
    }
    if (isRecord(value)) {
      const existing = target[key];
      if (!isRecord(existing)) {
        const branch: MessageTree = Object.create(null) as MessageTree;
        mergeTree(branch, value);
        target[key] = branch;
      } else {
        mergeTree(existing, value);
      }
    } else if (typeof value === "string") {
      target[key] = value;
    }
  }
}

const messages: MessageTree = Object.create(null) as MessageTree;
const registeredBundles = new Set<string>();

/**
 * Đăng ký đồng bộ một gói từ điển khu riêng (idempotent theo `bundleId`).
 * Mỗi file dùng key của khu X phải import tĩnh `@/components/i18n/register-<X>`
 * để bảo đảm từ điển sẵn sàng trước khi code của file chạy trên cả SSR lẫn client.
 */
export function registerMessages(bundleId: string, bundle: MessageTree): void {
  if (registeredBundles.has(bundleId)) {
    return;
  }
  mergeTree(messages, bundle);
  registeredBundles.add(bundleId);
}

registerMessages("core", coreMessages as MessageTree);

function resolveMessage(path: string): string | undefined {
  const segments = path.split(".");
  let current: unknown = messages;

  for (let i = 0; i < segments.length; i += 1) {
    if (!current || typeof current !== "object") {
      return undefined;
    }
    const record = current as Record<string, unknown>;
    const segment = segments[i];
    if (segment in record) {
      current = record[segment];
      continue;
    }
    const remainder = segments.slice(i).join(".");
    if (remainder in record) {
      current = record[remainder];
      break;
    }
    return undefined;
  }

  return typeof current === "string" ? current : undefined;
}

export function t(
  key: MessageKey | (string & {}),
  params?: Record<string, string | number | undefined>,
): string {
  const template = resolveMessage(key);
  if (!template) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(`[i18n] Missing translation key: "${key}"`);
    }
    return key;
  }

  if (!params) {
    return template;
  }

  return template.replace(/\{(\w+)\}/g, (match, token: string) => {
    const value = params[token];
    return value === undefined ? match : String(value);
  });
}

const numberFormatCache = new Map<string, Intl.NumberFormat>();
const dateFormatCache = new Map<string, Intl.DateTimeFormat>();
const relativeFormat = new Intl.RelativeTimeFormat("vi-VN", {
  numeric: "auto",
});

export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  const key = options ? JSON.stringify(options) : "default";
  let formatter = numberFormatCache.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat("vi-VN", options);
    numberFormatCache.set(key, formatter);
  }
  return formatter.format(value);
}

export function formatDate(
  value: Date | string | number,
  options: Intl.DateTimeFormatOptions = {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  },
): string {
  const date = value instanceof Date ? value : new Date(value);
  const key = JSON.stringify(options);
  let formatter = dateFormatCache.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("vi-VN", options);
    dateFormatCache.set(key, formatter);
  }
  return formatter.format(date);
}

const RELATIVE_DIVISIONS: ReadonlyArray<{
  amount: number;
  unit: Intl.RelativeTimeFormatUnit;
}> = [
  { amount: 60, unit: "second" },
  { amount: 60, unit: "minute" },
  { amount: 24, unit: "hour" },
  { amount: 7, unit: "day" },
  { amount: 4.34524, unit: "week" },
  { amount: 12, unit: "month" },
  { amount: Number.POSITIVE_INFINITY, unit: "year" },
];

export function formatRelativeTime(
  value: Date | string | number,
  now: Date | number = Date.now(),
): string {
  const targetMs =
    value instanceof Date ? value.getTime() : new Date(value).getTime();
  const nowMs = now instanceof Date ? now.getTime() : now;
  let duration = (targetMs - nowMs) / 1000;

  for (const division of RELATIVE_DIVISIONS) {
    if (Math.abs(duration) < division.amount) {
      return relativeFormat.format(Math.round(duration), division.unit);
    }
    duration /= division.amount;
  }

  return formatDate(targetMs);
}

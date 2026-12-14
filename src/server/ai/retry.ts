import "server-only";

import { setTimeout as delay } from "node:timers/promises";
import { AiError, type AiProvider } from "./types";

export function throwIfAborted(signal?: AbortSignal, provider?: AiProvider): void {
  if (!signal?.aborted) return;
  throw signal.reason instanceof AiError && signal.reason.kind === "timeout"
    ? signal.reason
    : new AiError("aborted", provider);
}

// Race the signal even for operations (such as reading shared config) that cannot be canceled directly.
export async function abortable<T>(operation: PromiseLike<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return operation;
  let onAbort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => {
      try { throwIfAborted(signal); } catch (error) { reject(error); }
    };
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) onAbort();
  });
  try {
    return await Promise.race([aborted, operation]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

export function readRetryAfter(headers?: Record<string, string>): number | undefined {
  const value = Object.entries(headers ?? {}).find(([name]) => name.toLowerCase() === "retry-after")?.[1].trim();
  if (!value) return undefined;
  const ms = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : undefined;
}

export function retryDelay(attempt: number, random: () => number, retryAfterMs = 0): number {
  return Math.max(retryAfterMs, Math.floor(random() * 250 * 2 ** attempt));
}

export async function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  try {
    await delay(ms, undefined, { signal });
  } catch (error) {
    throwIfAborted(signal);
    throw error;
  }
}

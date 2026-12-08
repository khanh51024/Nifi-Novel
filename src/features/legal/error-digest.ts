export function extractErrorDigest(error: unknown): string | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof error.digest === "string"
  ) {
    const trimmed = error.digest.trim()
    return trimmed.length > 0 ? trimmed : undefined
  }
  return undefined
}

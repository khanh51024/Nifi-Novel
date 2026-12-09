// Local seed accounts for P2-08 (see scripts/seed/README.md).
export const SEED_LOCAL_PASSWORD = "NifiSeed-local-2026!"

export const READING_FLOW_ACCOUNTS = {
  chromium: "e2e-flow-chromium@example.test",
  firefox: "e2e-flow-firefox@example.test",
  webkit: "e2e-flow-webkit@example.test",
  mobile: "e2e-flow-mobile@example.test",
} as const

export type ReadingFlowProjectName = keyof typeof READING_FLOW_ACCOUNTS

// Registered by reader.spec.ts against the local Auth service.
export function readerProgressEmail(projectName: string) {
  return `e2e-reader-progress-${projectName}@example.test`
}

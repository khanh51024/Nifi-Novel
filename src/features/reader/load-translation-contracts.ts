"use client"

export type TranslationContractsModule =
  typeof import("@/lib/contracts/translation")

let cachedPromise: Promise<TranslationContractsModule> | null = null

export function loadTranslationContracts(): Promise<TranslationContractsModule> {
  if (!cachedPromise) {
    cachedPromise = import("@/lib/contracts/translation").catch((error) => {
      cachedPromise = null
      throw error
    })
  }
  return cachedPromise
}

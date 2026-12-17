"use client"

import * as React from "react"

export interface ChapterReportContextValue {
  chapterId: string
  chapterLabel: string
  returnTo: string
}

const ChapterReportContext =
  React.createContext<ChapterReportContextValue | null>(null)

export interface ChapterReportProviderProps extends ChapterReportContextValue {
  children: React.ReactNode
}

export function ChapterReportProvider({
  chapterId,
  chapterLabel,
  returnTo,
  children,
}: ChapterReportProviderProps) {
  const value = React.useMemo(
    () => ({ chapterId, chapterLabel, returnTo }),
    [chapterId, chapterLabel, returnTo]
  )

  return (
    <ChapterReportContext.Provider value={value}>
      {children}
    </ChapterReportContext.Provider>
  )
}

export function useOptionalChapterReportContext(): ChapterReportContextValue | null {
  return React.useContext(ChapterReportContext)
}

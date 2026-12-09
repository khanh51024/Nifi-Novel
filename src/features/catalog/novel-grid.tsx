import { cn } from "cn"

import { NovelCard, type NovelCardProps } from "@/features/catalog/novel-card"
import type { NovelCard as NovelCardData } from "@/lib/contracts/catalog"

export interface NovelGridProps {
  novels: readonly NovelCardData[]
  genreNames?: Readonly<Record<string, string>>
  cardVariant?: NovelCardProps["variant"]
  preloadFirstCount?: number
  className?: string
}

export function NovelGrid({
  novels,
  genreNames,
  cardVariant = "default",
  preloadFirstCount = 0,
  className,
}: NovelGridProps) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3",
        className
      )}
    >
      {novels.map((novel, index) => (
        <NovelCard
          key={novel.id}
          novel={novel}
          genreNames={genreNames}
          variant={cardVariant}
          preloadCover={index < preloadFirstCount}
        />
      ))}
    </div>
  )
}

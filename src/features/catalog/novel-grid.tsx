import { cn } from "cn"

import { NovelCard, type NovelCardProps } from "@/features/catalog/novel-card"
import type { NovelCard as NovelCardData } from "@/lib/contracts/catalog"

export interface NovelGridProps {
  novels: readonly NovelCardData[]
  genreNames?: Readonly<Record<string, string>>
  cardVariant?: NovelCardProps["variant"]
  ranked?: boolean
  preloadFirstCount?: number
  className?: string
}

export function NovelGrid({
  novels,
  genreNames,
  cardVariant = "default",
  ranked = false,
  preloadFirstCount = 0,
  className,
}: NovelGridProps) {
  const gridClassName = cn(
    "grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3",
    className
  )

  if (ranked) {
    return (
      <ol className={gridClassName}>
        {novels.map((novel, index) => (
          <li key={novel.id} className="min-w-0">
            <NovelCard
              novel={novel}
              genreNames={genreNames}
              variant={cardVariant}
              rank={index + 1}
              preloadCover={index < preloadFirstCount}
              className="h-full"
            />
          </li>
        ))}
      </ol>
    )
  }

  return (
    <div className={gridClassName}>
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

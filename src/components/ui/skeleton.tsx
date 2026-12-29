import { cn } from "cn"

function Skeleton({
  className,
  animated = true,
  ...props
}: React.ComponentProps<"div"> & { animated?: boolean }) {
  return (
    <div
      data-slot="skeleton"
      className={cn(animated && "animate-pulse", "rounded-md bg-muted", className)}
      {...props}
    />
  )
}

export { Skeleton }

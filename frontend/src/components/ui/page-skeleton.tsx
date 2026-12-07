// Shared loading skeletons. Every page that waits on the backend shows the
// shape of what is coming instead of a spinner or a line of text, so the
// window never looks frozen and the layout does not jump when data lands.

export function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-muted/60 ${className}`} />;
}

/** A page title plus its search box, for the top of a waiting page. */
export function PageHeaderSkeleton() {
  return (
    <div className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
      <div className="flex items-center gap-3">
        <SkeletonBlock className="h-9 w-9 rounded-xl" />
        <div className="space-y-2">
          <SkeletonBlock className="h-7 w-64" />
          <SkeletonBlock className="h-3.5 w-44" />
        </div>
      </div>
      <SkeletonBlock className="h-11 w-full rounded-lg sm:w-96" />
    </div>
  );
}

/** Table rows shaped like the real list. */
export function TableSkeleton({ columns = 5, rows = 10 }: { columns?: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, row) => (
        <tr key={row} className="border-b border-border/40">
          {Array.from({ length: columns }).map((_, column) => (
            <td key={column} className="px-3 py-4">
              <SkeletonBlock
                className={
                  column === 0
                    ? "h-4 w-24"
                    : column === columns - 1
                      ? "mx-auto h-8 w-8 rounded-md"
                      : "h-4 w-24"
                }
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

/** A grid of card-shaped results. */
export function CardListSkeleton({ cards = 4 }: { cards?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: cards }).map((_, i) => (
        <div key={i} className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between gap-3">
            <SkeletonBlock className="h-4 w-52" />
            <SkeletonBlock className="h-5 w-20 rounded-full" />
          </div>
          <SkeletonBlock className="mt-3 h-3 w-full max-w-xl" />
          <SkeletonBlock className="mt-2 h-3 w-40" />
        </div>
      ))}
    </div>
  );
}

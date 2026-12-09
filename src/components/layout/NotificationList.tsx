import { CircleAlert, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { NotificationList as ListState } from "@/hooks/useNotifications"
import { formatDateTime } from "@/lib/datetime"
import { notificationIcon, type NotificationItem } from "@/lib/notifications"

interface Props {
  list: ListState
  loadingMore: boolean
  actionError: string | null
  onRetry: () => void
  onLoadMore: () => void
  onOpen: (item: NotificationItem) => void
}

/** The panel body: loading, error, empty, the list, and Load more. */
export function NotificationList({ list, loadingMore, actionError, onRetry, onLoadMore, onOpen }: Props) {
  const { status, items, hasMore, message } = list
  const showSkeleton = items.length === 0 && (status === "loading" || status === "idle")

  return (
    <div className="flex flex-col gap-3 px-4 pb-4">
      {showSkeleton && (
        <ul className="flex flex-col gap-2" role="status" aria-label="Loading notifications">
          {[0, 1, 2].map((i) => (
            <li key={i} className="h-16 animate-pulse rounded-lg bg-muted" />
          ))}
        </ul>
      )}

      {status === "error" && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
          <span className="flex items-start gap-2">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>Couldn't load notifications. {message}</span>
          </span>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}

      {status === "ready" && items.length === 0 && (
        <p className="py-10 text-center text-sm text-muted-foreground">You're all caught up. No notifications yet.</p>
      )}

      {actionError && (
        <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{actionError}</span>
        </p>
      )}

      {items.length > 0 && (
        <ul className="flex flex-col gap-2">
          {items.map((n) => {
            const Icon = notificationIcon(n.type)
            const unread = n.readAt === null
            return (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => onOpen(n)}
                  className={`flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none ${
                    unread ? "border-primary/30 bg-primary/5" : ""
                  }`}
                >
                  <span
                    className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg ${
                      n.severity === "urgent" ? "bg-destructive/10 text-destructive" : "bg-accent text-accent-foreground"
                    }`}
                  >
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className={`text-sm ${unread ? "font-semibold" : "font-medium"}`}>
                        {unread && <span className="sr-only">Unread: </span>}
                        {n.title}
                      </span>
                      {unread && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-hidden />}
                    </span>
                    {n.body && <span className="mt-0.5 block text-sm break-words text-muted-foreground">{n.body}</span>}
                    <time dateTime={n.createdAt} className="mt-1 block text-xs text-muted-foreground">
                      {formatDateTime(n.createdAt)}
                    </time>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {hasMore && (
        <Button type="button" variant="outline" size="sm" className="self-center" onClick={onLoadMore} disabled={loadingMore}>
          {loadingMore && <Loader2 className="animate-spin" aria-hidden />}
          {loadingMore ? "Loading…" : "Load more"}
        </Button>
      )}
    </div>
  )
}

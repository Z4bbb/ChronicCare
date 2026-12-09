import { useState } from "react"
import { Bell } from "lucide-react"
import { useNavigate } from "react-router-dom"
import { useAuth } from "@/auth/useAuth"
import { NotificationList } from "@/components/layout/NotificationList"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useNotifications } from "@/hooks/useNotifications"
import { formatUnreadCount, notificationLink, type NotificationItem } from "@/lib/notifications"

/** The header bell. Renders nothing until a profile is loaded; each user gets a fresh instance. */
export function NotificationBell() {
  const { profile } = useAuth()
  if (!profile) return null
  return <BellForUser key={profile.id} userId={profile.id} />
}

function BellForUser({ userId }: { userId: string }) {
  const navigate = useNavigate()
  const { unread, list, loadingMore, actionError, reload, loadMore, markRead, markAllRead } = useNotifications(userId)
  const [open, setOpen] = useState(false)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) reload() // fresh list and count every time the panel opens
  }

  async function onOpen(item: NotificationItem) {
    const to = notificationLink(item)
    await markRead(item) // never throws; a failure just leaves it unread
    if (to) {
      setOpen(false)
      navigate(to)
    }
  }

  const count = unread ?? 0
  const hasUnreadInList = list.items.some((i) => i.readAt === null)

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="relative"
        onClick={() => onOpenChange(true)}
        aria-label={count > 0 ? `Notifications, ${count} unread` : "Notifications"}
      >
        <Bell />
        {count > 0 && (
          <span
            aria-hidden
            className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground ring-2 ring-background"
          >
            {formatUnreadCount(count)}
          </span>
        )}
      </Button>

      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right" className="overflow-y-auto data-[side=right]:sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Notifications</SheetTitle>
            <SheetDescription>Assignments and updates meant for you.</SheetDescription>
          </SheetHeader>
          <div className="flex justify-end px-4">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void markAllRead()}
              disabled={count === 0 && !hasUnreadInList}
            >
              Mark all as read
            </Button>
          </div>
          <NotificationList
            list={list}
            loadingMore={loadingMore}
            actionError={actionError}
            onRetry={reload}
            onLoadMore={loadMore}
            onOpen={(item) => void onOpen(item)}
          />
        </SheetContent>
      </Sheet>
    </>
  )
}

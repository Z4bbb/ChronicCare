import { useCallback, useEffect, useRef, useState } from "react"
import {
  fetchNotifications,
  fetchUnreadCount,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from "@/lib/notifications"

const COUNT_REFRESH_MS = 60_000

export interface NotificationList {
  status: "idle" | "loading" | "ready" | "error"
  items: NotificationItem[]
  hasMore: boolean
  message: string
}

const idle: NotificationList = { status: "idle", items: [], hasMore: false, message: "" }

/**
 * Unread count (refreshed about every 60 seconds while the tab is visible) plus the panel's list.
 * The list is only loaded when `reload` is called, which the panel does when it opens. Nothing is ever
 * marked as read implicitly. The bell mounts this with a key per user, so state never crosses accounts.
 */
export function useNotifications(userId: string) {
  const [unread, setUnread] = useState<number | null>(null)
  const [list, setList] = useState<NotificationList>(idle)
  const [loadingMore, setLoadingMore] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const requestRef = useRef(0) // a newer reload makes older responses stale
  const loadingMoreRef = useRef(false)
  const markAllRef = useRef(false)
  const markingRef = useRef(new Set<string>())

  const refreshCount = useCallback(() => {
    if (document.visibilityState !== "visible") return
    fetchUnreadCount(userId)
      .then(setUnread)
      .catch(() => undefined) // keep the last known count; the header must stay usable
  }, [userId])

  // Count: now, every minute while visible, and when the tab becomes visible again.
  useEffect(() => {
    refreshCount()
    const timer = window.setInterval(refreshCount, COUNT_REFRESH_MS)
    document.addEventListener("visibilitychange", refreshCount)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", refreshCount)
    }
  }, [refreshCount])

  /** Loads the first page again and refreshes the count. Called when the panel opens or on retry. */
  const reload = useCallback(() => {
    const request = ++requestRef.current
    setActionError(null)
    setList((l) => ({ ...l, status: "loading", message: "" }))
    refreshCount()
    fetchNotifications(userId)
      .then((page) => {
        if (request === requestRef.current) setList({ status: "ready", items: page.items, hasMore: page.hasMore, message: "" })
      })
      .catch((e: unknown) => {
        if (request === requestRef.current) {
          setList((l) => ({ ...l, status: "error", message: e instanceof Error ? e.message : "Something went wrong" }))
        }
      })
  }, [userId, refreshCount])

  const loadMore = useCallback(() => {
    const last = list.items[list.items.length - 1]
    if (!last || loadingMoreRef.current) return
    loadingMoreRef.current = true
    setLoadingMore(true)
    setActionError(null)
    const request = requestRef.current
    fetchNotifications(userId, { createdAt: last.createdAt, id: last.id })
      .then((page) => {
        if (request !== requestRef.current) return
        setList((l) => {
          const seen = new Set(l.items.map((i) => i.id))
          return { ...l, items: [...l.items, ...page.items.filter((i) => !seen.has(i.id))], hasMore: page.hasMore }
        })
      })
      .catch(() => setActionError("Couldn't load more notifications. Please try again."))
      .finally(() => {
        loadingMoreRef.current = false
        setLoadingMore(false)
      })
  }, [userId, list.items])

  /**
   * Marks one notification read. Resolves either way, so a failure never blocks navigation. The caller
   * passes the item it rendered; list updates below are functional, so no stale list is read here.
   */
  const markRead = useCallback(
    async (item: NotificationItem) => {
      const id = item.id
      if (item.readAt !== null || markingRef.current.has(id)) return
      markingRef.current.add(id)
      setActionError(null)
      try {
        await markNotificationRead(userId, id)
        const now = new Date().toISOString()
        setList((l) => ({ ...l, items: l.items.map((i) => (i.id === id && i.readAt === null ? { ...i, readAt: now } : i)) }))
        setUnread((n) => (n === null ? n : Math.max(0, n - 1)))
        refreshCount()
      } catch {
        setActionError("Couldn't mark the notification as read. Please try again.")
      } finally {
        markingRef.current.delete(id)
      }
    },
    [userId, refreshCount]
  )

  const markAllRead = useCallback(async () => {
    if (markAllRef.current) return
    markAllRef.current = true
    setActionError(null)
    try {
      await markAllNotificationsRead(userId)
      const now = new Date().toISOString()
      setList((l) => ({ ...l, items: l.items.map((i) => (i.readAt === null ? { ...i, readAt: now } : i)) }))
      setUnread(0)
      refreshCount()
    } catch {
      setActionError("Couldn't mark all notifications as read. Please try again.")
    } finally {
      markAllRef.current = false
    }
  }, [userId, refreshCount])

  return { unread, list, loadingMore, actionError, reload, loadMore, markRead, markAllRead }
}

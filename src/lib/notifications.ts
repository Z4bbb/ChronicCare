import { AlarmClock, Bell, CalendarClock, ClipboardClock, ClipboardList, TriangleAlert, type LucideIcon } from "lucide-react"
import { parseOpenId } from "@/lib/openParam"
import { supabase } from "@/lib/supabase"

export const NOTIFICATIONS_PAGE_SIZE = 20

export interface NotificationItem {
  id: string
  type: string
  title: string
  body: string | null
  severity: string
  entityType: string | null
  entityId: string | null
  /** timestamptz ISO string; null = unread */
  readAt: string | null
  createdAt: string
}

interface RawNotification {
  id: string
  type: string
  title: string
  body: string | null
  severity: string
  entity_type: string | null
  entity_id: string | null
  read_at: string | null
  created_at: string
}

const COLUMNS = "id, type, title, body, severity, entity_type, entity_id, read_at, created_at"

const toItem = (r: RawNotification): NotificationItem => ({
  id: r.id,
  type: r.type,
  title: r.title,
  body: r.body,
  severity: r.severity,
  entityType: r.entity_type,
  entityId: r.entity_id,
  readAt: r.read_at,
  createdAt: r.created_at,
})

const TIMESTAMP = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(.[0-9]{1,6})?(Z|[+-][0-9]{2}(:?[0-9]{2})?)$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * PostgREST or-filter for "strictly after this row" in (created_at DESC, id DESC) order. Both values come
 * from rows the database returned; they are validated anyway, so nothing else can reach the filter string.
 * The timestamp is double-quoted (PostgREST requires that for values containing : or +), and the client
 * URL-encodes the whole filter, so + and : arrive intact. The microsecond text is passed through unchanged;
 * converting through Date would drop precision and could repeat or skip rows.
 */
export function keysetFilter(createdAt: string, id: string): string {
  if (!TIMESTAMP.test(createdAt) || !UUID.test(id)) throw new Error("Invalid pagination cursor")
  return `created_at.lt."${createdAt}",and(created_at.eq."${createdAt}",id.lt.${id})`
}

export interface NotificationPage {
  items: NotificationItem[]
  hasMore: boolean
}

/**
 * One page of the signed-in user's notifications, newest first. The recipient filter is explicit, and
 * RLS only ever returns the user's own rows regardless. Paging is keyset-based (created_at, id), so a
 * notification arriving between two requests can't shift or repeat rows.
 */
export async function fetchNotifications(
  userId: string,
  before?: { createdAt: string; id: string }
): Promise<NotificationPage> {
  let query = supabase
    .from("notifications")
    .select(COLUMNS)
    .eq("recipient_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(NOTIFICATIONS_PAGE_SIZE + 1) // one extra row tells us whether there is another page

  if (before) {
    query = query.or(keysetFilter(before.createdAt, before.id))
  }

  const { data, error } = await query
  if (error) throw new Error(error.message)
  const rows = ((data ?? []) as unknown as RawNotification[]).map(toItem)
  return { items: rows.slice(0, NOTIFICATIONS_PAGE_SIZE), hasMore: rows.length > NOTIFICATIONS_PAGE_SIZE }
}

/** Head-only count of the user's unread notifications. */
export async function fetchUnreadCount(userId: string): Promise<number> {
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("recipient_id", userId)
    .is("read_at", null)
  if (error) throw new Error(error.message)
  if (count === null) throw new Error("Unread count unavailable")
  return count
}

/** Sets read_at on one of the user's own unread notifications. Already-read rows are left alone. */
export async function markNotificationRead(userId: string, id: string): Promise<void> {
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id)
    .eq("recipient_id", userId)
    .is("read_at", null)
  if (error) throw new Error(error.message)
}

/** Sets read_at on all of the user's unread notifications. */
export async function markAllNotificationsRead(userId: string): Promise<void> {
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("recipient_id", userId)
    .is("read_at", null)
  if (error) throw new Error(error.message)
}

/** The in-app destination for a notification, built from its type and id (no URLs are stored). */
export function notificationLink(n: Pick<NotificationItem, "entityType" | "entityId">): string | null {
  const id = parseOpenId(n.entityId)
  if (!id) return null
  if (n.entityType === "task") return `/tasks?open=${id}`
  if (n.entityType === "appointment") return `/appointments?open=${id}`
  return null
}

const icons: Record<string, LucideIcon> = {
  task_assigned: ClipboardList,
  appointment_assigned: CalendarClock,
  appointment_reminder: AlarmClock,
  task_due_soon: ClipboardClock,
  task_overdue: TriangleAlert,
}

export const notificationIcon = (type: string): LucideIcon => icons[type] ?? Bell

/** "99+" above 99, so the badge stays compact. */
export const formatUnreadCount = (count: number): string => (count > 99 ? "99+" : String(count))

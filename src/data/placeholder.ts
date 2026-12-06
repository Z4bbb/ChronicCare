// Placeholder data only. Replace with Supabase queries later.
import { Calendar, CheckSquare, TriangleAlert, Users, type LucideIcon } from "lucide-react"

export interface Metric {
  label: string
  value: string
  change: string
  trend: "up" | "down" | "neutral"
  icon: LucideIcon
  tone?: "default" | "danger"
}

export const metrics: Metric[] = [
  { label: "Total Patients", value: "1,284", change: "+3.2% vs last month", trend: "up", icon: Users },
  { label: "Upcoming Appointments", value: "86", change: "Next 7 days", trend: "neutral", icon: Calendar },
  { label: "Pending Tasks", value: "42", change: "-5 since yesterday", trend: "down", icon: CheckSquare },
  { label: "Overdue Items", value: "7", change: "Needs attention", trend: "up", icon: TriangleAlert, tone: "danger" },
]

export const appointmentActivity = [
  { day: "Mon", scheduled: 18, completed: 16 },
  { day: "Tue", scheduled: 22, completed: 20 },
  { day: "Wed", scheduled: 20, completed: 17 },
  { day: "Thu", scheduled: 25, completed: 22 },
  { day: "Fri", scheduled: 19, completed: 18 },
  { day: "Sat", scheduled: 8, completed: 7 },
  { day: "Sun", scheduled: 4, completed: 4 },
]

export const coordinators = [
  { name: "Maya Thompson", initials: "MT", patients: 48, capacity: 60 },
  { name: "Daniel Reyes", initials: "DR", patients: 55, capacity: 60 },
  { name: "Priya Shah", initials: "PS", patients: 39, capacity: 60 },
  { name: "Lucas Bennett", initials: "LB", patients: 58, capacity: 60 },
]

export type ActivityKind = "appointment" | "task" | "alert" | "patient"

export const recentActivity = [
  { id: 1, kind: "appointment" as ActivityKind, text: "Appointment completed for Eleanor Park", time: "12 min ago" },
  { id: 2, kind: "task" as ActivityKind, text: "Follow-up call assigned to Daniel Reyes", time: "1 hr ago" },
  { id: 3, kind: "alert" as ActivityKind, text: "Medication review overdue for Marcus Hill", time: "2 hr ago" },
  { id: 4, kind: "patient" as ActivityKind, text: "New patient enrolled: Sofia Alvarez", time: "4 hr ago" },
  { id: 5, kind: "task" as ActivityKind, text: "Care plan updated for James Okafor", time: "Yesterday" },
]

export const currentUser = {
  name: "Alex Morgan",
  role: "Operations Manager",
  initials: "AM",
}

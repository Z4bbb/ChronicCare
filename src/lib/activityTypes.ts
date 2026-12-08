import { Activity, Calendar, CheckSquare, ClipboardCheck, Phone, type LucideIcon } from "lucide-react"
import { humanize } from "@/lib/datetime"

const activityTypes: Record<string, { label: string; icon: LucideIcon }> = {
  appointment_scheduled: { label: "Appointment scheduled", icon: Calendar },
  engagement_review: { label: "Engagement review", icon: ClipboardCheck },
  patient_contact: { label: "Patient contact", icon: Phone },
  task_completed: { label: "Task completed", icon: CheckSquare },
}

/** Known types get a friendly label; unknown ones are humanised ("some_type" -> "Some type"). */
export function describeActivityType(type: string) {
  return activityTypes[type] ?? { label: humanize(type) || "Activity", icon: Activity }
}

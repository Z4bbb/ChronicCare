import {
  Activity,
  ArrowRightLeft,
  Calendar,
  CheckSquare,
  ClipboardCheck,
  Phone,
  UserMinus,
  UserPlus,
  type LucideIcon,
} from "lucide-react"
import { humanize } from "@/lib/datetime"

const activityTypes: Record<string, { label: string; icon: LucideIcon }> = {
  appointment_scheduled: { label: "Appointment scheduled", icon: Calendar },
  engagement_review: { label: "Engagement review", icon: ClipboardCheck },
  patient_contact: { label: "Patient contact", icon: Phone },
  task_completed: { label: "Task completed", icon: CheckSquare },
  coordinator_assigned: { label: "Coordinator assigned", icon: UserPlus },
  coordinator_reassigned: { label: "Coordinator reassigned", icon: ArrowRightLeft },
  coordinator_removed: { label: "Coordinator removed", icon: UserMinus },
}

/** Known types get a friendly label; unknown ones are humanised ("some_type" -> "Some type"). */
export function describeActivityType(type: string) {
  return activityTypes[type] ?? { label: humanize(type) || "Activity", icon: Activity }
}

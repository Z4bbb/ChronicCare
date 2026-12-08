import { Badge } from "@/components/ui/badge"
import { humanize } from "@/lib/datetime"

type Variant = "default" | "secondary" | "destructive" | "outline"

function Tag({ value, variants }: { value: string; variants: Record<string, Variant> }) {
  return <Badge variant={variants[value] ?? "outline"}>{humanize(value)}</Badge>
}

// Only values verified in the database get a dedicated style; anything else renders as a neutral outline badge.
export const PatientStatusBadge = ({ status }: { status: string }) => (
  <Tag value={status} variants={{ active: "default" }} />
)

export const AppointmentStatusBadge = ({ status }: { status: string }) => (
  <Tag value={status} variants={{ scheduled: "secondary", completed: "default", missed: "destructive", cancelled: "outline" }} />
)

export const TaskStatusBadge = ({ status }: { status: string }) => (
  <Tag value={status} variants={{ pending: "outline", in_progress: "secondary", completed: "default", cancelled: "outline" }} />
)

export const TaskPriorityBadge = ({ priority }: { priority: string }) => (
  <Tag value={priority} variants={{ low: "outline", medium: "secondary", high: "default", urgent: "destructive" }} />
)

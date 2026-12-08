import { useState } from "react"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { formatDateOrDateTime, formatDateTime } from "@/lib/datetime"
import { fetchTasks } from "@/lib/patientDetail"
import { TaskPriorityBadge, TaskStatusBadge } from "./badges"
import { HistorySection } from "./HistorySection"

export function TaskHistory({ patientId }: { patientId: string }) {
  const [page, setPage] = useState(0)
  const state = useAsyncResult(`${patientId}:${page}`, () => fetchTasks(patientId, page))
  return (
    <HistorySection
      title="Tasks"
      description="Latest due date first. Shows the tasks you have access to."
      state={state}
      emptyText="No tasks to show."
      onPageChange={setPage}
      getKey={(t) => t.id}
      renderItem={(t) => (
        <div className="flex flex-col gap-1">
          <div className="flex items-start justify-between gap-2">
            <p className="font-medium">{t.title}</p>
            <div className="flex shrink-0 gap-1">
              <TaskPriorityBadge priority={t.priority} />
              <TaskStatusBadge status={t.status} />
            </div>
          </div>
          {t.description?.trim() && <p className="text-sm whitespace-pre-line">{t.description.trim()}</p>}
          <p className="text-xs text-muted-foreground">
            {[
              `Due ${formatDateOrDateTime(t.dueDate) || "—"}`,
              t.completedAt && `Completed ${formatDateTime(t.completedAt)}`,
              t.assigneeName ?? "Assignee unavailable",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      )}
    />
  )
}

import { useState } from "react"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { describeActivityType } from "@/lib/activityTypes"
import { formatDateTime } from "@/lib/datetime"
import { fetchActivity } from "@/lib/patientDetail"
import { HistorySection } from "./HistorySection"

export function ActivityTimeline({ patientId }: { patientId: string }) {
  const [page, setPage] = useState(0)
  const state = useAsyncResult(`${patientId}:${page}`, () => fetchActivity(patientId, page))
  return (
    <HistorySection
      title="Activity"
      description="Newest first. Shows the activity you have access to."
      state={state}
      emptyText="No activity to show."
      onPageChange={setPage}
      getKey={(a) => a.id}
      renderItem={(a) => {
        const { label, icon: Icon } = describeActivityType(a.activityType)
        return (
          <div className="flex items-start gap-3">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Icon className="size-4" aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm">{a.description?.trim() || label}</p>
              <p className="text-xs text-muted-foreground">
                {[label, a.actorName && `by ${a.actorName}`, formatDateTime(a.createdAt) || "Time unknown"]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </div>
        )
      }}
    />
  )
}

import type { ReactNode } from "react"
import { CircleAlert } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { AsyncState } from "@/hooks/useAsyncResult"
import { HISTORY_PAGE_SIZE, type HistoryPage } from "@/lib/patientDetail"
import { PatientPagination } from "./PatientPagination"

interface Props<T> {
  title: string
  description: string
  state: AsyncState<HistoryPage<T>>
  emptyText: string
  onPageChange: (page: number) => void
  renderItem: (item: T) => ReactNode
  getKey: (item: T) => string
}

/** Card with its own loading / error / empty / paged-list states, so one failing query never affects the rest of the page. */
export function HistorySection<T>({ title, description, state, emptyText, onPageChange, renderItem, getKey }: Props<T>) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="px-0">
        {state.status === "loading" && (
          <ul className="divide-y" role="status" aria-label={`Loading ${title.toLowerCase()}`}>
            {[0, 1, 2].map((i) => (
              <li key={i} className="space-y-2 px-4 py-3">
                <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
                <div className="h-3 w-1/3 animate-pulse rounded bg-muted" />
              </li>
            ))}
          </ul>
        )}

        {state.status === "error" && (
          <p role="alert" className="flex items-start gap-2 px-4 text-sm text-destructive">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>Couldn't load {title.toLowerCase()}. {state.message}</span>
          </p>
        )}

        {state.status === "ready" && state.data.rows.length === 0 && (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">{emptyText}</p>
        )}

        {state.status === "ready" && state.data.rows.length > 0 && (
          <>
            <ul className="divide-y">
              {state.data.rows.map((item) => (
                <li key={getKey(item)} className="px-4 py-3">
                  {renderItem(item)}
                </li>
              ))}
            </ul>
            {state.data.total > HISTORY_PAGE_SIZE && (
              <PatientPagination
                page={state.data.page}
                total={state.data.total}
                pageSize={HISTORY_PAGE_SIZE}
                onPageChange={onPageChange}
              />
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

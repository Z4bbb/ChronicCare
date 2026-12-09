import type { ReactNode } from "react"
import { CircleAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { AsyncState } from "@/hooks/useAsyncResult"

interface Props<T> {
  title: string
  description?: ReactNode
  state: AsyncState<T>
  onRetry: () => void
  /** Rendered only once the data is ready, so no zero is ever shown while loading. */
  children: (data: T) => ReactNode
}

/** One independent report section: its own loading skeleton, error with retry, and content. */
export function ReportCard<T>({ title, description, state, onRetry, children }: Props<T>) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        {state.status === "loading" && (
          <div className="flex flex-col gap-3" role="status" aria-label={`Loading ${title}`}>
            <div className="h-8 w-24 animate-pulse rounded bg-muted" />
            <div className="h-3 w-full animate-pulse rounded bg-muted" />
            <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
          </div>
        )}

        {state.status === "error" && (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
            <span className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>Couldn't load this report. {state.message}</span>
            </span>
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              Try again
            </Button>
          </div>
        )}

        {state.status === "ready" && children(state.data)}
      </CardContent>
    </Card>
  )
}

import { useState } from "react"
import { CircleAlert, Loader2, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { AsyncState } from "@/hooks/useAsyncResult"
import type { Option } from "@/lib/patients"

interface Props {
  state: AsyncState<Option[]>
  selectedIds: string[]
  onChange: (ids: string[]) => void
  onRetry: () => void
}

/** Searchable checklist. A failed load is shown as an error, never as an empty list. */
export function ConditionPicker({ state, selectedIds, onChange, onRetry }: Props) {
  const [query, setQuery] = useState("")

  if (state.status === "loading") {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Loading conditions…
      </p>
    )
  }

  if (state.status === "error") {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
        <span className="flex items-start gap-2">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Couldn't load conditions. {state.message}
        </span>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </div>
    )
  }

  const options = state.data
  if (options.length === 0) {
    return <p className="text-sm text-muted-foreground">No conditions have been defined yet.</p>
  }

  const q = query.trim().toLowerCase()
  const visible = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options
  const selected = new Set(selectedIds)

  function toggle(id: string, checked: boolean) {
    onChange(checked ? [...selectedIds, id] : selectedIds.filter((s) => s !== id))
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search conditions"
          aria-label="Search conditions"
          className="pl-8"
        />
      </div>
      <ul className="max-h-56 divide-y overflow-y-auto rounded-lg border" aria-label="Medical conditions">
        {visible.length === 0 && (
          <li className="px-3 py-3 text-sm text-muted-foreground">No conditions match your search.</li>
        )}
        {visible.map((o) => (
          <li key={o.id}>
            <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-muted/40">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={selected.has(o.id)}
                onChange={(e) => toggle(o.id, e.target.checked)}
              />
              {o.label}
            </label>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {selectedIds.length === 0 ? "No conditions selected." : `${selectedIds.length} selected.`}
      </p>
    </div>
  )
}

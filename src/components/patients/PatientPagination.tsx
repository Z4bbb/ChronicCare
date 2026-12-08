import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PATIENTS_PAGE_SIZE } from "@/lib/patients"

interface Props {
  page: number
  total: number
  disabled?: boolean
  pageSize?: number
  onPageChange: (page: number) => void
}

export function PatientPagination({ page, total, disabled, pageSize = PATIENTS_PAGE_SIZE, onPageChange }: Props) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const from = total === 0 ? 0 : page * pageSize + 1
  const to = Math.min(total, (page + 1) * pageSize)
  return (
    <div className="flex items-center justify-between gap-2 border-t px-4 py-3 text-xs text-muted-foreground">
      <span aria-live="polite">
        {from}–{to} of {total} · Page {page + 1} of {pages}
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={disabled || page <= 0} onClick={() => onPageChange(page - 1)}>
          <ChevronLeft aria-hidden /> Previous
        </Button>
        <Button variant="outline" size="sm" disabled={disabled || page >= pages - 1} onClick={() => onPageChange(page + 1)}>
          Next <ChevronRight aria-hidden />
        </Button>
      </div>
    </div>
  )
}

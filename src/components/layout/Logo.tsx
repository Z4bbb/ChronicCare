import { HeartPulse } from "lucide-react"

export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <HeartPulse className="size-4.5" aria-hidden />
      </div>
      <span className="text-base font-semibold tracking-tight">ChronicCare</span>
    </div>
  )
}

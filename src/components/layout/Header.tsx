import { Menu, Search } from "lucide-react"
import { NotificationBell } from "@/components/layout/NotificationBell"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export function Header({ onMenuClick }: { onMenuClick: () => void }) {
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-background/90 px-4 backdrop-blur sm:px-6">
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        onClick={onMenuClick}
        aria-label="Open navigation"
      >
        <Menu />
      </Button>
      <div className="relative w-full max-w-sm">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input type="search" placeholder="Search patients, tasks…" aria-label="Search" className="bg-card pl-9" />
      </div>
      <div className="ml-auto">
        <NotificationBell />
      </div>
    </header>
  )
}

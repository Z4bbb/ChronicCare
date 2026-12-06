import { Separator } from "@/components/ui/separator"
import { Logo } from "./Logo"
import { SidebarNav } from "./SidebarNav"
import { UserProfile } from "./UserProfile"

export function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center px-5">
        <Logo />
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-2">
        <SidebarNav onNavigate={onNavigate} />
      </div>
      <Separator />
      <div className="p-3">
        <UserProfile />
      </div>
    </div>
  )
}

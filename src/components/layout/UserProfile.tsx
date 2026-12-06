import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { currentUser } from "@/data/placeholder"

export function UserProfile() {
  return (
    <div className="flex items-center gap-3 rounded-lg p-2">
      <Avatar>
        <AvatarFallback className="bg-accent text-accent-foreground text-xs font-medium">
          {currentUser.initials}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{currentUser.name}</p>
        <p className="truncate text-xs text-muted-foreground">{currentUser.role}</p>
      </div>
    </div>
  )
}

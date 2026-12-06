import { LogOut } from "lucide-react"
import { ROLE_LABELS } from "@/auth/roles"
import { useAuth } from "@/auth/useAuth"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("")
}

export function UserProfile() {
  const { profile, logout } = useAuth()
  if (!profile) return null

  return (
    <div className="flex items-center gap-3 rounded-lg p-2">
      <Avatar>
        <AvatarFallback className="bg-accent text-accent-foreground text-xs font-medium">
          {getInitials(profile.full_name)}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{profile.full_name}</p>
        <p className="truncate text-xs text-muted-foreground">{ROLE_LABELS[profile.role]}</p>
      </div>
      <Button variant="ghost" size="icon" onClick={() => void logout()} aria-label="Sign out" title="Sign out">
        <LogOut />
      </Button>
    </div>
  )
}

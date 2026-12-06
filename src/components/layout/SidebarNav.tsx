import { NavLink } from "react-router-dom"
import { cn } from "cn"
import { canAccess } from "@/auth/roles"
import { useAuth } from "@/auth/useAuth"
import { navItems } from "@/config/navigation"

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const { role } = useAuth()
  const visibleItems = navItems.filter((item) => canAccess(role, item.roles))

  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {visibleItems.map(({ label, to, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === "/"}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              isActive
                ? "bg-sidebar-accent text-sidebar-accent-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )
          }
        >
          {({ isActive }) => (
            <>
              <Icon className={cn("size-4.5", isActive && "text-primary")} aria-hidden />
              {label}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

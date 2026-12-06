import {
  Calendar,
  CheckSquare,
  FileBarChart,
  LayoutDashboard,
  Settings,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react"
import { MANAGEMENT_ROLES, type Role } from "@/auth/roles"

export interface NavItem {
  label: string
  to: string
  icon: LucideIcon
  /** Omit for all signed-in roles. */
  roles?: readonly Role[]
}

export const navItems: NavItem[] = [
  { label: "Overview", to: "/", icon: LayoutDashboard },
  { label: "Patients", to: "/patients", icon: Users },
  { label: "Appointments", to: "/appointments", icon: Calendar },
  { label: "Tasks", to: "/tasks", icon: CheckSquare },
  { label: "Employees", to: "/employees", icon: UserCog, roles: MANAGEMENT_ROLES },
  { label: "Reports", to: "/reports", icon: FileBarChart, roles: MANAGEMENT_ROLES },
  { label: "Settings", to: "/settings", icon: Settings, roles: MANAGEMENT_ROLES },
]

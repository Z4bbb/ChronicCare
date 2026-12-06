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

export interface NavItem {
  label: string
  to: string
  icon: LucideIcon
}

export const navItems: NavItem[] = [
  { label: "Overview", to: "/", icon: LayoutDashboard },
  { label: "Patients", to: "/patients", icon: Users },
  { label: "Appointments", to: "/appointments", icon: Calendar },
  { label: "Tasks", to: "/tasks", icon: CheckSquare },
  { label: "Employees", to: "/employees", icon: UserCog },
  { label: "Reports", to: "/reports", icon: FileBarChart },
  { label: "Settings", to: "/settings", icon: Settings },
]

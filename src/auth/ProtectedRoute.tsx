import type { ReactNode } from "react"
import { Navigate, Outlet, useLocation } from "react-router-dom"
import { Loader2 } from "lucide-react"
import Forbidden from "@/pages/Forbidden"
import { canAccess, type Role } from "./roles"
import { useAuth } from "./useAuth"

interface ProtectedRouteProps {
  /** If set, only these roles may view the route. Otherwise any signed-in user. */
  allowedRoles?: readonly Role[]
  /** Wrap a single element, or omit to render nested routes via <Outlet />. */
  children?: ReactNode
}

export function FullPageSpinner() {
  return (
    <div className="flex min-h-screen items-center justify-center" role="status" aria-label="Loading">
      <Loader2 className="size-6 animate-spin text-muted-foreground" />
    </div>
  )
}

export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const { profile, role, loading } = useAuth()
  const location = useLocation()

  if (loading) return <FullPageSpinner />
  if (!profile) return <Navigate to="/login" replace state={{ from: location }} />
  if (!canAccess(role, allowedRoles)) return <Forbidden />

  return children ?? <Outlet />
}

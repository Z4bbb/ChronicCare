// Role strings match the CHECK constraint on public.profiles.role exactly.
export const ROLES = ["owner", "manager", "employee"] as const
export type Role = (typeof ROLES)[number]

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value)
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  manager: "Manager",
  employee: "Employee",
}

/** Roles with access to management-only pages. */
export const MANAGEMENT_ROLES: readonly Role[] = ["owner", "manager"]

export function canAccess(role: Role | null, allowed?: readonly Role[]): boolean {
  if (!allowed) return role !== null
  return role !== null && allowed.includes(role)
}

/** Where a user lands after signing in. Same for every role until role dashboards exist. */
const LANDING_PATHS: Record<Role, string> = {
  owner: "/",
  manager: "/",
  employee: "/",
}

export function getLandingPath(role: Role): string {
  return LANDING_PATHS[role]
}

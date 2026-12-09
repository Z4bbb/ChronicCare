import type { ReactNode } from "react"
import { BrowserRouter, Route, Routes } from "react-router-dom"
import { AuthProvider } from "@/auth/AuthProvider"
import { MANAGEMENT_ROLES } from "@/auth/roles"
import { ProtectedRoute } from "@/auth/ProtectedRoute"
import { AppLayout } from "@/components/layout/AppLayout"
import { navItems } from "@/config/navigation"
import Appointments from "@/pages/Appointments"
import ComingSoon from "@/pages/ComingSoon"
import Employees from "@/pages/Employees"
import Login from "@/pages/Login"
import Overview from "@/pages/Overview"
import PatientDetail from "@/pages/PatientDetail"
import PatientRegister from "@/pages/PatientRegister"
import Patients from "@/pages/Patients"
import Reports from "@/pages/Reports"
import Settings from "@/pages/Settings"
import Tasks from "@/pages/Tasks"

// Built pages by route; anything not listed still shows the placeholder.
const pages: Record<string, ReactNode> = {
  "/patients": <Patients />,
  "/appointments": <Appointments />,
  "/tasks": <Tasks />,
  "/employees": <Employees />,
  "/settings": <Settings />,
  "/reports": <Reports />,
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route index element={<Overview />} />
              {/* Static segment: React Router ranks it above /patients/:id, so "new" is never read as an id. */}
              <Route
                path="/patients/new"
                element={
                  <ProtectedRoute allowedRoles={MANAGEMENT_ROLES}>
                    <PatientRegister />
                  </ProtectedRoute>
                }
              />
              {/* Any signed-in role; RLS decides which patients are visible. */}
              <Route path="/patients/:id" element={<PatientDetail />} />
              {navItems
                .filter((item) => item.to !== "/")
                .map((item) => (
                  <Route
                    key={item.to}
                    path={item.to}
                    element={
                      // Role restrictions come from config/navigation.ts (single source of truth).
                      <ProtectedRoute allowedRoles={item.roles}>
                        {pages[item.to] ?? <ComingSoon title={item.label} />}
                      </ProtectedRoute>
                    }
                  />
                ))}
              <Route path="*" element={<ComingSoon title="Page not found" />} />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}

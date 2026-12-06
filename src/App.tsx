import { BrowserRouter, Route, Routes } from "react-router-dom"
import { AuthProvider } from "@/auth/AuthProvider"
import { ProtectedRoute } from "@/auth/ProtectedRoute"
import { AppLayout } from "@/components/layout/AppLayout"
import { navItems } from "@/config/navigation"
import ComingSoon from "@/pages/ComingSoon"
import Login from "@/pages/Login"
import Overview from "@/pages/Overview"

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route index element={<Overview />} />
              {navItems
                .filter((item) => item.to !== "/")
                .map((item) => (
                  <Route
                    key={item.to}
                    path={item.to}
                    element={
                      // Role restrictions come from config/navigation.ts (single source of truth).
                      <ProtectedRoute allowedRoles={item.roles}>
                        <ComingSoon title={item.label} />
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

import { AppointmentActivity } from "@/components/dashboard/AppointmentActivity"
import { CoordinatorWorkload } from "@/components/dashboard/CoordinatorWorkload"
import { MetricCard } from "@/components/dashboard/MetricCard"
import { RecentActivity } from "@/components/dashboard/RecentActivity"
import { PageHeader } from "@/components/layout/PageHeader"
import { useAuth } from "@/auth/useAuth"
import { useDashboardMetrics } from "@/hooks/useDashboardMetrics"

export default function Overview() {
  const { profile, role } = useAuth()
  const metrics = useDashboardMetrics(role)
  const firstName = profile?.full_name.split(" ")[0]
  return (
    <>
      <PageHeader
        title="Overview"
        description={`Welcome back${firstName ? `, ${firstName}` : ""}. Here's what's happening across your care operations today.`}
      />
      <div className={`grid gap-4 sm:grid-cols-2 ${metrics.length === 4 ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
        {metrics.map((m) => (
          <MetricCard key={m.id} label={m.label} caption={m.caption} icon={m.icon} result={m.result} />
        ))}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3"><AppointmentActivity /></div>
        <div className="lg:col-span-2"><CoordinatorWorkload /></div>
      </div>
      <div className="mt-4">
        <RecentActivity />
      </div>
    </>
  )
}

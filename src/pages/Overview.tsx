import { AppointmentActivity } from "@/components/dashboard/AppointmentActivity"
import { CoordinatorWorkload } from "@/components/dashboard/CoordinatorWorkload"
import { MetricCard } from "@/components/dashboard/MetricCard"
import { RecentActivity } from "@/components/dashboard/RecentActivity"
import { PageHeader } from "@/components/layout/PageHeader"
import { currentUser, metrics } from "@/data/placeholder"

export default function Overview() {
  return (
    <>
      <PageHeader
        title="Overview"
        description={`Welcome back, ${currentUser.name.split(" ")[0]}. Here's what's happening across your care operations today.`}
      />
      <SupabaseConnectionTest />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((m) => (
          <MetricCard key={m.label} {...m} />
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

import { PageHeader } from "@/components/layout/PageHeader"
import { AccountSection } from "@/components/settings/AccountSection"
import { AppearanceSection } from "@/components/settings/AppearanceSection"
import { ProfileSection } from "@/components/settings/ProfileSection"
import { SystemSection } from "@/components/settings/SystemSection"

/** Personal settings, available to every signed-in role. Nothing here is system-wide or administrative. */
export default function Settings() {
  return (
    <>
      <PageHeader title="Settings" description="Your profile, appearance and account." />
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        <ProfileSection />
        <AppearanceSection />
        <AccountSection />
        <SystemSection />
      </div>
    </>
  )
}

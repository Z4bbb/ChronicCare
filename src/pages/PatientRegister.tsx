import { ArrowLeft } from "lucide-react"
import { Link } from "react-router-dom"
import { PageHeader } from "@/components/layout/PageHeader"
import { PatientRegistrationForm } from "@/components/patients/PatientRegistrationForm"

/** Owner/manager only: enforced by the route (ProtectedRoute) and again by the database function. */
export default function PatientRegister() {
  return (
    <>
      <Link to="/patients" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Back to patients
      </Link>
      <PageHeader title="Register patient" description="Add a new patient to ChronicCare." />
      <PatientRegistrationForm />
    </>
  )
}

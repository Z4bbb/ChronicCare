import { ShieldAlert } from "lucide-react"
import { Link } from "react-router-dom"
import { PageHeader } from "@/components/layout/PageHeader"
import { Card, CardContent } from "@/components/ui/card"

export default function Forbidden() {
  return (
    <>
      <PageHeader title="Access restricted" />
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <ShieldAlert className="size-8 text-muted-foreground" aria-hidden />
          <p className="text-sm text-muted-foreground">You don't have permission to view this page.</p>
          <Link to="/" className="text-sm font-medium text-primary hover:underline">
            Back to Overview
          </Link>
        </CardContent>
      </Card>
    </>
  )
}

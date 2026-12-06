import { Card, CardContent } from "@/components/ui/card"
import { PageHeader } from "@/components/layout/PageHeader"

export default function ComingSoon({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <Card>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          This page is not built yet.
        </CardContent>
      </Card>
    </>
  )
}

import { Fragment } from "react"
import Link from "next/link"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@workspace/ui/components/breadcrumb"

/** Where in the bucket this is: each folder on the way opens with a click. */
export function PathBar({
  root,
  path,
  href,
}: {
  root: string
  path: string
  href: (path: string) => string
}) {
  const parts = path.split("/").filter(Boolean)
  const steps = [
    { name: root, path: "" },
    ...parts.map((name, i) => ({
      name,
      path: `${parts.slice(0, i + 1).join("/")}/`,
    })),
  ]
  return (
    <Breadcrumb aria-label="Folder" className="min-w-0">
      <BreadcrumbList>
        {steps.map((step, i) => (
          <Fragment key={step.path}>
            {i > 0 && <BreadcrumbSeparator />}
            <BreadcrumbItem className="min-w-0">
              {i === steps.length - 1 ? (
                <BreadcrumbPage className="break-all">
                  {step.name}
                </BreadcrumbPage>
              ) : (
                <BreadcrumbLink
                  className="break-all"
                  render={<Link href={href(step.path)} />}
                >
                  {step.name}
                </BreadcrumbLink>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  )
}

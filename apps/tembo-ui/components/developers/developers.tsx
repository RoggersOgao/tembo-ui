"use client"

import { useMemo, type ReactNode } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { CircleAlert, KeyRound } from "lucide-react"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert"
import { Badge } from "@workspace/ui/components/badge"
import { buttonVariants } from "@workspace/ui/components/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import {
  Table,
  TableBody,
  TableCell,
  TableFrame,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"
import { CopyButton } from "@/components/common/copy-button"
import { LoadError } from "@/components/common/load-error"
import { PageHeader } from "@/components/layout/page-header"
import { PageSkeleton } from "@/components/layout/shell-skeleton"
import { useConnection } from "@/hooks/use-account"
import { useBuckets } from "@/hooks/use-buckets"
import {
  BROWSER,
  DOES_NOT_WORK,
  MORE,
  ENDPOINTS,
  ENV_FILE,
  ERRORS,
  FILE_TYPES,
  LANGUAGES,
  PLACEHOLDER,
  REST,
  STEPS,
  WORKS,
} from "@/lib/docs/examples"
import { patchParams } from "@/lib/url-params"
import { CodeBlock, CodeValues } from "./code-block"

const CONTENTS = [
  { id: "settings", title: "Connection settings" },
  ...STEPS.map(({ id, title }) => ({ id, title })),
  { id: "more", title: "Versions, public files, locks" },
  { id: "file-types", title: "Content types" },
  { id: "support", title: "What works" },
  { id: "errors", title: "Errors" },
  { id: "rest", title: "REST API" },
]

export function Developers({
  highlighted,
}: {
  highlighted: Record<string, string>
}) {
  const params = useSearchParams()
  const { data: connection, error, refetch } = useConnection()
  const { data: buckets } = useBuckets()

  const language =
    LANGUAGES.find((l) => l.id === params.get("lang")) ?? LANGUAGES[0]!
  const asked = params.get("bucket")
  const bucket =
    buckets?.find((b) => b.name === asked)?.name ??
    buckets?.[0]?.name ??
    PLACEHOLDER.bucket
  const values = useMemo(
    () =>
      connection && {
        highlighted,
        bucket,
        endpoint: connection.s3.endpoint,
        region: connection.s3.region,
        api: connection.apiUrl,
      },
    [highlighted, bucket, connection]
  )

  if (error && !connection)
    return (
      <LoadError
        title="The connection settings could not be loaded"
        error={error}
        onRetry={() => void refetch()}
      />
    )
  if (!connection || !values) return <PageSkeleton />

  return (
    <CodeValues value={values}>
      <PageHeader
        title="Developers"
        description="Store files from your own code. Tembo speaks S3, so any S3 client works with it."
      >
        <Link href="/access-keys" className={buttonVariants()}>
          <KeyRound aria-hidden="true" /> Get a key
        </Link>
      </PageHeader>

      <div className="gap-10 xl:grid xl:grid-cols-[minmax(0,1fr)_11rem]">
        <div className="flex min-w-0 flex-col gap-12">
          <Section
            id="settings"
            title="Connection settings"
            text="Create an access key, then put these four values where your program reads its environment."
          >
            {!connection.s3.enabled && (
              <Alert variant="destructive">
                <CircleAlert aria-hidden="true" />
                <AlertTitle>S3 keys are turned off on this server</AlertTitle>
                <AlertDescription>
                  New keys only work on the REST API. Whoever runs the server
                  can turn S3 on with TEMBO_CONTROL_TOKEN and S3_SECRETS_KEY.
                </AlertDescription>
              </Alert>
            )}
            <dl className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-3">
              <Setting name="Endpoint" value={connection.s3.endpoint} wide />
              <Setting name="Region" value={connection.s3.region} />
            </dl>
            <CodeBlock {...ENV_FILE} />
            <p className="text-sm text-muted-foreground">
              To try the examples, load the file in your terminal first:{" "}
              <Code>set -a; source .env; set +a</Code>. Never put the secret in
              a web page or a mobile app.
            </p>
          </Section>

          <Tabs
            value={language.id}
            onValueChange={(lang) => void patchParams({ lang: String(lang) })}
            className="min-w-0 gap-12"
          >
            <div className="sticky top-14 z-10 -mx-1 flex flex-wrap items-center justify-between gap-3 border-b bg-background px-1 py-3">
              <div className="max-w-full overflow-x-auto">
                <TabsList>
                  {LANGUAGES.map((l) => (
                    <TabsTrigger key={l.id} value={l.id} className="px-3">
                      {l.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </div>
              {!!buckets?.length && (
                <div className="flex items-center gap-2 text-sm">
                  <span id="docs-bucket" className="text-muted-foreground">
                    Bucket
                  </span>
                  <Select
                    value={bucket}
                    onValueChange={(name) => void patchParams({ bucket: name })}
                  >
                    <SelectTrigger
                      size="sm"
                      aria-labelledby="docs-bucket"
                      className="max-w-52 font-mono text-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {buckets.map((b) => (
                        <SelectItem key={b.id} value={b.name}>
                          {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            <TabsContent
              value={language.id}
              className="flex min-w-0 flex-col gap-12"
            >
              {STEPS.map((step) => {
                const example = language.examples[step.id]
                return (
                  <Section
                    key={step.id}
                    id={step.id}
                    title={step.title}
                    text={step.text}
                  >
                    {step.id === "connect" && (
                      <CodeBlock file="Install" code={language.install} />
                    )}
                    {step.id === "connect" && language.note && (
                      <p className="text-sm text-muted-foreground">
                        {language.note}
                      </p>
                    )}
                    {example ? (
                      <CodeBlock key={language.id} {...example} />
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        {language.label} cannot make these links. Use one of the
                        languages for this step.
                      </p>
                    )}
                    {step.id === "uploadLink" && (
                      <>
                        <CodeBlock {...(language.browser ?? BROWSER)} />
                        <p className="text-sm text-muted-foreground">
                          One link carries up to 64 MB. Send the same content
                          type the link was made with. The limits of the bucket
                          apply here too.
                        </p>
                      </>
                    )}
                  </Section>
                )
              })}
            </TabsContent>
          </Tabs>

          <Section
            id="more"
            title="Versions, public files, locks"
            text="With the Tembo SDK. Every other S3 client does the same with the S3 calls named under each."
          >
            {MORE.map(({ title, text, ...example }) => (
              <div key={title} className="flex min-w-0 flex-col gap-3">
                <div>
                  <h3 className="text-sm font-medium">{title}</h3>
                  <p className="mt-1 max-w-prose text-sm text-muted-foreground">
                    {text}
                  </p>
                </div>
                <CodeBlock {...example} />
              </div>
            ))}
          </Section>

          <Section
            id="file-types"
            title="Content types"
            text="Every kind of file can be stored. The content type you send is what browsers go by, and the examples work it out from the file name."
          >
            <Rows
              head={["Files", "Content type"]}
              rows={FILE_TYPES.map((t) => [
                t.kind,
                <Code key={t.kind}>{t.types}</Code>,
              ])}
            />
            <p className="text-sm text-muted-foreground">
              Large files go up in parts of 5 to 64 MB, up to 10,000 of them. An
              upload nobody finishes is cleared away after 7 days.
            </p>
          </Section>

          <Section
            id="support"
            title="What works"
            text="The parts of S3 that are here, and the ones that are not. Anything not offered answers with NotImplemented and changes nothing. Headers keep their S3 names, such as x-amz-meta-*, because that is what S3 clients send."
          >
            <div className="grid gap-6 sm:grid-cols-2">
              <List title="Works" items={WORKS} />
              <List title="Not offered" items={DOES_NOT_WORK} />
            </div>
          </Section>

          <Section
            id="errors"
            title="Errors"
            text="S3 clients show a code with each error. These are the ones you may meet."
          >
            <Rows
              head={["Code", "What it means"]}
              rows={ERRORS.map((e) => [
                <Code key={e.code}>{e.code}</Code>,
                e.why,
              ])}
            />
          </Section>

          <Section
            id="rest"
            title="REST API"
            text="What this dashboard uses, for things S3 has no word for, such as limits. It takes the token of an access key. For files, prefer S3."
          >
            <CodeBlock {...REST} />
            <Rows
              head={["Request", "What it does"]}
              rows={ENDPOINTS.map((e) => [
                <span key={e.path} className="flex items-center gap-2">
                  <Badge variant="secondary" className="w-16 font-mono">
                    {e.method}
                  </Badge>
                  <Code>{e.path}</Code>
                </span>,
                e.what,
              ])}
            />
            <p className="text-sm text-muted-foreground">
              Answers are JSON: <Code>{"{ success, message, data }"}</Code>.
              Buckets go by their ID here, and by their name in S3.
            </p>
          </Section>
        </div>

        <nav aria-label="On this page" className="hidden xl:block">
          <ul className="sticky top-20 flex flex-col gap-2 text-sm">
            {CONTENTS.map(({ id, title }) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className="text-muted-foreground hover:text-foreground"
                >
                  {title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </CodeValues>
  )
}

function Section({
  id,
  title,
  text,
  children,
}: {
  id: string
  title: string
  text: string
  children: ReactNode
}) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-4">
      <div>
        <h2
          id={id}
          className="scroll-mt-36 text-lg font-semibold tracking-tight"
        >
          {title}
        </h2>
        <p className="mt-1 max-w-prose text-sm text-muted-foreground">{text}</p>
      </div>
      {children}
    </section>
  )
}

function Setting({
  name,
  value,
  wide,
}: {
  name: string
  value: string
  wide?: boolean
}) {
  return (
    <div className={wide ? "bg-card p-3 sm:col-span-2" : "bg-card p-3"}>
      <dt className="text-xs text-muted-foreground">{name}</dt>
      <dd className="mt-1 flex items-center justify-between gap-2">
        <span className="min-w-0 truncate font-mono text-sm">{value}</span>
        <CopyButton
          text={value}
          iconOnly
          label={`Copy the ${name.toLowerCase()}`}
          variant="ghost"
          size="icon-sm"
        />
      </dd>
    </div>
  )
}

const Code = ({ children }: { children: ReactNode }) => (
  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs break-words">
    {children}
  </code>
)

function Rows({
  head,
  rows,
}: {
  head: readonly [string, string]
  rows: readonly (readonly [ReactNode, ReactNode])[]
}) {
  return (
    <TableFrame>
      <Table>
        <TableHeader>
          <TableRow>
            {head.map((h) => (
              <TableHead key={h}>{h}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(([first, second], i) => (
            <TableRow key={i}>
              <TableCell>{first}</TableCell>
              <TableCell className="min-w-56 whitespace-normal text-muted-foreground">
                {second}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableFrame>
  )
}

function List({ title, items }: { title: string; items: readonly string[] }) {
  return (
    <div>
      <h3 className="text-sm font-medium">{title}</h3>
      <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4 text-sm text-muted-foreground marker:text-border">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  )
}

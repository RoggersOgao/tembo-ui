"use client"

// The engine's limits: the defaults everyone gets, and the people (and public buckets) with their own. For the people
// who run the server; the server refuses anyone else.

import { useDeferredValue, useState, type ReactNode } from "react"
import { Search } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@workspace/ui/components/input-group"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { LoadError } from "@/components/common/load-error"
import { PageHeader } from "@/components/layout/page-header"
import { useLimits, usePeople } from "@/hooks/use-limits"
import type { Effective } from "@/lib/api/limits.api"
import { plural } from "@/lib/format"
import { GROUPS, nameOf, say, summary } from "./fields"
import { TenantEditor } from "./tenant-editor"

const PAGE = 25

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
      {rows.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="min-w-0 font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Defaults({ defaults }: { defaults: Effective }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Defaults</CardTitle>
        <CardDescription>
          What everyone gets who has no limits of their own. They are set where
          the engine starts (TEMBO_LIMIT_…), not here.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5 sm:grid-cols-3">
        {GROUPS.map((g) => (
          <div key={g.title} className="grid content-start gap-2">
            <h3 className="text-sm font-medium">{g.title}</h3>
            <Facts
              rows={g.fields.map((f) => [
                f.label,
                say(f, f.read(defaults), defaults),
              ])}
            />
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

/** Someone with no limits of their own yet: found by name or email. */
function AddPerson({ onPick }: { onPick: (id: string) => void }) {
  const [text, setText] = useState("")
  const search = useDeferredValue(text.trim())
  const people = usePeople(search)
  return (
    <div className="grid gap-2">
      <InputGroup>
        <InputGroupAddon>
          <Search aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          aria-label="Find a person by name or email"
          placeholder="Find a person by name or email"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </InputGroup>
      {search.length >= 2 &&
        (people.error ? (
          <p className="text-sm text-destructive">{people.error.message}</p>
        ) : people.data?.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nobody found.</p>
        ) : (
          <ul className="grid divide-y rounded-lg border text-sm">
            {people.data?.map((p) => (
              <li
                key={p.id}
                className="flex items-center justify-between gap-4 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {p.name || p.email || p.id}
                  </p>
                  {p.name && p.email && (
                    <p className="truncate text-muted-foreground">{p.email}</p>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setText("")
                    onPick(p.id)
                  }}
                >
                  Set limits
                </Button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  )
}

export function LimitsPage() {
  const [text, setText] = useState("")
  const search = useDeferredValue(text.trim())
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<string | null>(null)
  const limits = useLimits({ page, limit: PAGE, search })
  const data = limits.data
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1

  return (
    <>
      <PageHeader
        title="Limits"
        description="How much each person may store, and ask of the server at once."
      />
      {limits.error ? (
        <LoadError
          title="The limits could not be loaded"
          error={limits.error}
          onRetry={() => void limits.refetch()}
        />
      ) : !data ? (
        <div className="grid gap-6">
          <Skeleton className="h-56" />
          <Skeleton className="h-72" />
        </div>
      ) : !data.enabled ? (
        <Empty className="flex-none border border-dashed py-16">
          <EmptyHeader>
            <EmptyTitle>Limits are off</EmptyTitle>
            <EmptyDescription>
              The storage engine runs without limits, so nobody is held to a
              quota or a rate. {data.reason}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid gap-6">
          {data.defaults && <Defaults defaults={data.defaults} />}
          <Card>
            <CardHeader>
              <CardTitle>Own limits</CardTitle>
              <CardDescription>
                People, and public buckets’ visitors, with limits of their own.
                Storage counts against a bucket’s owner, whoever writes;
                requests against whoever signed them.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5">
              <AddPerson onPick={setOpen} />
              <InputGroup>
                <InputGroupAddon>
                  <Search aria-hidden="true" />
                </InputGroupAddon>
                <InputGroupInput
                  aria-label="Search the list"
                  placeholder="Search the people listed below"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value)
                    setPage(1)
                  }}
                />
              </InputGroup>
              {data.tenants.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {search
                    ? "Nobody with limits of their own matches."
                    : "Nobody has limits of their own: everyone gets the defaults."}
                </p>
              ) : (
                <ul className="grid divide-y text-sm">
                  {data.tenants.map((t) => {
                    const name = nameOf(t.tenant, t.who)
                    return (
                      <li
                        key={t.tenant}
                        className="flex items-center justify-between gap-4 py-2.5"
                      >
                        <div className="min-w-0">
                          <p
                            className={
                              t.who.kind === "unknown"
                                ? "font-mono break-all"
                                : "truncate font-medium"
                            }
                          >
                            {name.title}
                          </p>
                          <p className="truncate text-muted-foreground">
                            {summary(t.settings) || "No settings"}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setOpen(t.tenant)}
                        >
                          Edit
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              )}
              {data.total > PAGE && (
                <div className="flex items-center justify-between gap-4 text-sm">
                  <span className="text-muted-foreground">
                    {plural(data.total, "entry", "entries")} · page {page} of{" "}
                    {pages}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      Previous
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page >= pages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
      <TenantEditor tenant={open} onClose={() => setOpen(null)} />
    </>
  )
}

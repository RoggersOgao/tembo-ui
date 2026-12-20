// components/landing/product-demo.tsx
//
// The landing page's hero: the dashboard, small and working, as on the Intellisirn landing page. Its sidebar is the real
// one's entries, its buckets the real folder cards. Everything in it is sample data held in this file's state: nothing
// is uploaded, stored or sent anywhere. What is done in the floating panel shows in the dashboard, which is the point.

"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import {
  ArrowLeft,
  Bell,
  Boxes,
  Check,
  ChevronRight,
  Code2,
  Copy,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Film,
  History,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Lock,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  type LucideIcon,
} from "lucide-react"

import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"
import { cn } from "@workspace/ui/lib/utils"

import {
  AnimatedFolder,
  type SheetSpec,
} from "@/components/folders/animated-folder"
import { KeyArt, NodesArt } from "@/components/folders/folder-art"
import { Logo } from "@/components/layout/logo"
import { NAV, SETTINGS } from "@/components/layout/nav"
import { formatBytes, plural } from "@/lib/format"

// ============================================================================
// SAMPLE DATA
// ============================================================================

/** The sidebar entries that open something here. The rest of the real sidebar is shown, but only as a picture. */
const VIEWS = [
  "Overview",
  "Buckets",
  "Backups",
  "Recently deleted",
  "Access keys",
] as const
type View = (typeof VIEWS)[number]
const isView = (label: string): label is View =>
  (VIEWS as readonly string[]).includes(label)
const ICON_OF = new Map<string, LucideIcon>(NAV.map((i) => [i.label, i.icon]))

type Kind = "image" | "video" | "pdf" | "sheet" | "text" | "archive"
const KIND_ICON: Record<Kind, LucideIcon> = {
  image: ImageIcon,
  video: Film,
  pdf: FileText,
  sheet: FileSpreadsheet,
  text: FileText,
  archive: FileArchive,
}
const KIND_COLOR: Record<Kind, string> = {
  image: "#ec4899",
  video: "#8b5cf6",
  pdf: "#ef4444",
  sheet: "#10b981",
  text: "#3b82f6",
  archive: "#f97316",
}

interface DemoFile {
  name: string
  size: number
  kind: Kind
  when: string
}
interface DemoBucket {
  id: string
  name: string
  files: DemoFile[]
}
interface Deleted {
  bucket: string
  file: DemoFile
  when: string
}
interface Backup {
  id: number
  bucket: string
  when: string
  running?: boolean
}
interface Key {
  name: string
  detail: string
  status: "Active" | "Expired"
  /** Its secret, shown once: only for the key just made. */
  secret?: string
}

const MB = 1024 ** 2
const BUCKETS: DemoBucket[] = [
  {
    id: "bkt_8f3a2c71",
    name: "photos",
    files: [
      { name: "team-photo.jpg", size: 2.4 * MB, kind: "image", when: "Today" },
      {
        name: "office-party.mp4",
        size: 84 * MB,
        kind: "video",
        when: "Yesterday",
      },
      { name: "beach.jpg", size: 3.1 * MB, kind: "image", when: "Monday" },
      { name: "logo.png", size: 0.12 * MB, kind: "image", when: "Last week" },
    ],
  },
  {
    id: "bkt_41d9e0b5",
    name: "invoices",
    files: [
      {
        name: "invoice-2026-12.pdf",
        size: 0.22 * MB,
        kind: "pdf",
        when: "Today",
      },
      {
        name: "invoice-2026-11.pdf",
        size: 0.21 * MB,
        kind: "pdf",
        when: "Last month",
      },
      {
        name: "budget-2026.xlsx",
        size: 0.05 * MB,
        kind: "sheet",
        when: "Last month",
      },
    ],
  },
  {
    id: "bkt_c27b9d14",
    name: "website",
    files: [
      { name: "index.html", size: 0.006 * MB, kind: "text", when: "Yesterday" },
      { name: "styles.css", size: 0.014 * MB, kind: "text", when: "Yesterday" },
      { name: "404.html", size: 0.002 * MB, kind: "text", when: "Last week" },
    ],
  },
  {
    id: "bkt_5e60fa28",
    name: "db-backups",
    files: [
      {
        name: "app-2026-12-20.sql.gz",
        size: 1240 * MB,
        kind: "archive",
        when: "Today",
      },
    ],
  },
]

const DELETED: Deleted[] = [
  {
    bucket: "invoices",
    file: {
      name: "invoice-draft.pdf",
      size: 0.2 * MB,
      kind: "pdf",
      when: "Last week",
    },
    when: "2 hours ago",
  },
  {
    bucket: "photos",
    file: {
      name: "logo-old.svg",
      size: 0.03 * MB,
      kind: "image",
      when: "Last month",
    },
    when: "Yesterday",
  },
]

const BACKUPS: Backup[] = [
  { id: 1, bucket: "photos", when: "Today, 02:00" },
  { id: 2, bucket: "invoices", when: "Today, 02:00" },
  { id: 3, bucket: "db-backups", when: "Today, 02:00" },
  { id: 4, bucket: "photos", when: "Yesterday, 02:00" },
]

const KEYS: Key[] = [
  {
    name: "Website uploads",
    detail: "Reads and writes files",
    status: "Active",
  },
  { name: "Nightly export", detail: "Only reads", status: "Active" },
  { name: "Old laptop", detail: "Expired after 90 days", status: "Expired" },
]

/** What "Upload" sends, one after another. */
const SAMPLE_UPLOADS: Omit<DemoFile, "when">[] = [
  { name: "holiday.jpg", size: 4.2 * MB, kind: "image" },
  { name: "slides.pdf", size: 1.8 * MB, kind: "pdf" },
  { name: "notes.txt", size: 0.003 * MB, kind: "text" },
]

const SHARE_TIMES = [
  { label: "1 hour", seconds: 3600 },
  { label: "1 day", seconds: 86400 },
  { label: "3 days", seconds: 259200 },
  { label: "7 days", seconds: 604800 },
] as const

/** Each bucket's sheets: the drawings the real folders show when a bucket has no pictures. */
const SHEETS: readonly SheetSpec[] = [
  {
    label: "Files",
    icon: FileText,
    tint: "from-rose-50 to-white",
    closed: "-14%,6%,-5deg",
    open: "-62%,-58%,-10deg",
  },
  {
    label: "Versions",
    icon: History,
    tint: "from-slate-50 to-white",
    closed: "0%,0%,0deg",
    open: "0%,-82%,0deg",
    art: NodesArt,
    pattern: true,
  },
  {
    label: "Encryption",
    icon: Lock,
    tint: "from-sky-50 to-white",
    closed: "14%,8%,5deg",
    open: "62%,-58%,10deg",
    art: KeyArt,
  },
]

/** Room on the right for the floating panel. */
const BESIDE_PANEL = "lg:pr-[23rem] xl:pr-[28.5rem] min-[87.5rem]:pr-[33rem]"

const bytesOf = (b: DemoBucket) => b.files.reduce((n, f) => n + f.size, 0)

interface Upload {
  id: number
  bucket: string
  file: Omit<DemoFile, "when">
  progress: number
}

// ============================================================================
// THE FRAME
// ============================================================================

export function ProductDemo() {
  const [view, setView] = useState<View>("Buckets")
  const [buckets, setBuckets] = useState(BUCKETS)
  const [deleted, setDeleted] = useState(DELETED)
  const [openBucket, setOpenBucket] = useState<string | null>(null)
  const [share, setShare] = useState({
    bucket: "photos",
    file: "team-photo.jpg",
  })
  const [panel, setPanel] = useState("upload")
  const [uploaded, setUploaded] = useState(0)

  const addFile = (bucket: string, file: DemoFile) =>
    setBuckets((all) =>
      all.map((b) => {
        if (b.name !== bucket) return b
        // A second "holiday.jpg" becomes "holiday (2).jpg", as a file manager names it
        let name = file.name
        for (let n = 2; b.files.some((f) => f.name === name); n++)
          name = file.name.replace(/(\.[^.]+)?$/, ` (${n})$1`)
        return { ...b, files: [{ ...file, name }, ...b.files] }
      })
    )
  const remove = (bucket: string, file: DemoFile) => {
    setBuckets((all) =>
      all.map((b) =>
        b.name === bucket
          ? { ...b, files: b.files.filter((f) => f.name !== file.name) }
          : b
      )
    )
    setDeleted((all) => [{ bucket, file, when: "Just now" }, ...all])
  }
  const restore = (d: Deleted) => {
    setDeleted((all) => all.filter((x) => x !== d))
    addFile(d.bucket, d.file)
  }
  const shareFile = (bucket: string, file: string) => {
    setShare({ bucket, file })
    setPanel("share")
  }
  const openFiles = (bucket: string) => {
    setView("Buckets")
    setOpenBucket(bucket)
  }

  return (
    <div className="relative text-left">
      {/* the edges of two more windows behind this one */}
      <div
        aria-hidden="true"
        className="absolute inset-x-8 -top-4 h-10 rounded-t-2xl border border-b-0 border-border/40"
      />
      <div
        aria-hidden="true"
        className="absolute inset-x-4 -top-2 h-10 rounded-t-2xl border border-b-0 border-border/70"
      />

      <div className="relative isolate flex rounded-2xl border border-border bg-sidebar shadow-[var(--window-shadow)] lg:h-[48rem] min-[87.5rem]:h-[50rem]">
        <DemoSidebar
          view={view}
          onSelect={(v) => {
            setView(v)
            if (v === "Buckets") setOpenBucket(null)
          }}
        />

        <Tabs
          value={view}
          onValueChange={(v) => {
            setView(v as View)
            if (v === "Buckets") setOpenBucket(null)
          }}
          className="landing-raised m-1.5 min-w-0 flex-1 gap-0 overflow-hidden rounded-xl border border-border md:ml-0"
        >
          {/* The real header: search, uploads, notifications */}
          <div className="flex h-12 shrink-0 items-center gap-2 px-4 text-sm">
            <Logo className="h-5! w-7! md:hidden" />
            <span className="flex h-8 w-full max-w-64 items-center gap-2 rounded-lg border border-border px-2.5 text-[13px] text-muted-foreground">
              <Search aria-hidden="true" className="size-3.5" />
              Search files and buckets
              <kbd className="ml-auto hidden rounded border border-border px-1 font-mono text-[10px] sm:inline">
                ⌘K
              </kbd>
            </span>
            <span className="ml-auto flex items-center gap-3 text-muted-foreground">
              <Upload aria-hidden="true" className="size-4" />
              <Bell aria-hidden="true" className="size-4" />
              <span
                aria-hidden="true"
                className="grid size-6 place-items-center rounded-full bg-accent text-[10px] font-semibold text-foreground"
              >
                JM
              </span>
            </span>
          </div>

          <div className="shrink-0 [scrollbar-width:none] overflow-x-auto px-3 pb-3 md:hidden">
            <TabsList
              aria-label="Parts of the dashboard"
              className="h-auto! justify-start gap-1.5 bg-transparent p-0.5"
            >
              {VIEWS.map((v) => {
                const Icon = ICON_OF.get(v)
                return (
                  <TabsTrigger
                    key={v}
                    value={v}
                    className="h-8 flex-none border-border! px-3 text-[13px] data-active:border-foreground/25! data-active:bg-accent! data-active:text-foreground"
                  >
                    {Icon && <Icon aria-hidden="true" className="size-4" />}
                    {v}
                  </TabsTrigger>
                )
              })}
            </TabsList>
          </div>

          {/* From lg the panel floats over the right side; each view keeps clear of it with BESIDE_PANEL. */}
          <div className="min-h-[25rem] flex-1 border-t border-border lg:min-h-0 lg:overflow-y-auto">
            <TabsContent value="Overview">
              <OverviewView
                buckets={buckets}
                uploaded={uploaded}
                onOpen={openFiles}
              />
            </TabsContent>
            <TabsContent value="Buckets">
              {openBucket ? (
                <FilesView
                  bucket={buckets.find((b) => b.name === openBucket)!}
                  onBack={() => setOpenBucket(null)}
                  onShare={shareFile}
                  onDelete={remove}
                />
              ) : (
                <BucketsView buckets={buckets} onOpen={setOpenBucket} />
              )}
            </TabsContent>
            <TabsContent value="Backups">
              <BackupsView buckets={buckets} />
            </TabsContent>
            <TabsContent value="Recently deleted">
              <DeletedView deleted={deleted} onRestore={restore} />
            </TabsContent>
            <TabsContent value="Access keys">
              <KeysView />
            </TabsContent>
          </div>

          <div className="border-t border-border p-3 lg:absolute lg:top-28 lg:-right-5 lg:z-10 lg:w-[24rem] lg:border-0 lg:p-0 xl:w-[30rem] min-[87.5rem]:-right-8 min-[87.5rem]:w-[34.5rem]">
            <Panel
              tab={panel}
              onTab={setPanel}
              buckets={buckets}
              share={share}
              onUploaded={(bucket, file) => {
                addFile(bucket, { ...file, when: "Just now" })
                setUploaded((n) => n + file.size)
              }}
              onOpen={openFiles}
            />
          </div>
        </Tabs>

        {/* Its bottom, with the shadow below, fades into the page. Under the panel, which has a fade of its own. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-40 -bottom-24 z-[5] hidden h-80 bg-[linear-gradient(transparent,var(--page)_68%)] lg:block"
        />
        {/* The window melts into the page toward its bottom right corner. The panel floats above this, and clicks pass through. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-px hidden rounded-2xl bg-[linear-gradient(to_bottom_right,transparent_46%,var(--background)_82%)] lg:block"
        />
      </div>
    </div>
  )
}

/** The dashboard's own sidebar entries: an icon rail on tablets, full from xl. Phones use the tabs instead. */
function DemoSidebar({
  view,
  onSelect,
}: {
  view: View
  onSelect: (v: View) => void
}) {
  const row =
    "relative flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-[13px] font-medium max-xl:justify-center"
  const entries = [...NAV, SETTINGS]
  return (
    <nav
      aria-label="Dashboard preview"
      // Below the main section, so that section's shadow falls across it.
      className="relative -z-10 hidden w-14 shrink-0 flex-col overflow-hidden rounded-l-2xl [mask-image:linear-gradient(black_70%,transparent)] p-2 md:flex xl:w-56 min-[87.5rem]:w-64"
    >
      <div className="flex items-center gap-2.5 px-1 pt-1 pb-3 max-xl:justify-center">
        <Logo className="h-6! w-8!" />
        <p className="hidden text-[15px] font-semibold tracking-tight xl:block">
          Tembo
        </p>
      </div>
      <ul className="space-y-0.5">
        {entries.map(({ label, icon: Icon }) => {
          const active = label === view
          const inner = (
            <>
              <Icon aria-hidden="true" className="size-[18px] shrink-0" />
              <span className="truncate max-xl:sr-only">{label}</span>
            </>
          )
          return (
            <li key={label}>
              {isView(label) ? (
                <button
                  type="button"
                  title={label}
                  aria-current={active ? "page" : undefined}
                  onClick={() => onSelect(label)}
                  className={cn(
                    row,
                    "transition-colors outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring",
                    active && "bg-accent font-semibold"
                  )}
                >
                  {inner}
                </button>
              ) : (
                <span className={cn(row, "text-muted-foreground/70")}>
                  {inner}
                </span>
              )}
            </li>
          )
        })}
      </ul>
      <p className="mt-4 hidden border-t border-border/60 px-2 pt-3 pb-1.5 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase xl:block">
        Newest buckets
      </p>
      <ul className="hidden space-y-0.5 xl:block">
        {BUCKETS.map((b) => (
          <li key={b.id} className={cn(row, "text-muted-foreground")}>
            <Boxes aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">{b.name}</span>
          </li>
        ))}
      </ul>
    </nav>
  )
}

function ViewHeader({
  title,
  text,
  children,
}: {
  title: string
  text: string
  children?: ReactNode
}) {
  return (
    <header className="mb-5 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
        <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
          {text}
        </p>
      </div>
      {children}
    </header>
  )
}

const SMALL_BUTTON =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
const PRIMARY_BUTTON =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-60"

function FileIcon({ kind }: { kind: Kind }) {
  const Icon = KIND_ICON[kind]
  return (
    <Icon
      aria-hidden="true"
      className="size-4 shrink-0"
      style={{ color: KIND_COLOR[kind] }}
    />
  )
}

// ============================================================================
// OVERVIEW
// ============================================================================

/** The last 30 days, as a share of today: storage grows, with a dip where old files were cleared out. */
const HISTORY = [
  0.52, 0.53, 0.55, 0.55, 0.57, 0.6, 0.61, 0.61, 0.64, 0.66, 0.66, 0.68, 0.7,
  0.69, 0.62, 0.63, 0.66, 0.7, 0.72, 0.74, 0.75, 0.78, 0.8, 0.8, 0.83, 0.86,
  0.9, 0.93, 0.96, 1,
]

function OverviewView({
  buckets,
  uploaded,
  onOpen,
}: {
  buckets: DemoBucket[]
  uploaded: number
  onOpen: (bucket: string) => void
}) {
  const total = buckets.reduce((n, b) => n + bytesOf(b), 0)
  const files = buckets.reduce((n, b) => n + b.files.length, 0)
  const stats = [
    { label: "Storage used", value: formatBytes(total) },
    { label: "Files", value: String(files) },
    { label: "Buckets", value: String(buckets.length) },
    { label: "Uploaded this week", value: formatBytes(88 * MB + uploaded) },
  ]
  const largest = [...buckets].sort((a, b) => bytesOf(b) - bytesOf(a))
  // The chart: 30 days across 300, the top of the tallest day at 10
  const points = HISTORY.map(
    (share, i) => `${(i / (HISTORY.length - 1)) * 300},${90 - share * 80}`
  ).join(" ")
  return (
    <div className={cn("space-y-4 p-5", BESIDE_PANEL)}>
      <ViewHeader title="Overview" text="Everything you store, at a glance." />
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border">
        {stats.map((s) => (
          <div key={s.label} className="bg-card px-3.5 py-3">
            <dt className="text-xs text-muted-foreground">{s.label}</dt>
            <dd className="mt-0.5 text-lg font-semibold tracking-tight tabular-nums">
              {s.value}
            </dd>
          </div>
        ))}
      </dl>
      <section className="rounded-xl border border-border bg-card p-3.5">
        <h4 className="text-[13px] font-semibold">Storage over time</h4>
        <p className="text-[11px] text-muted-foreground">
          What all your buckets held each day, last 30 days
        </p>
        <svg
          viewBox="0 0 300 92"
          className="mt-3 h-24 w-full"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polygon
            points={`0,92 ${points} 300,92`}
            fill="var(--primary)"
            opacity="0.18"
          />
          <polyline
            points={points}
            fill="none"
            stroke="var(--primary)"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </section>
      <section className="rounded-xl border border-border bg-card p-3.5">
        <h4 className="mb-2 text-[13px] font-semibold">Largest buckets</h4>
        <ul className="-mx-1.5">
          {largest.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                onClick={() => onOpen(b.name)}
                className="block w-full rounded-lg px-1.5 py-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="mb-1.5 flex items-baseline justify-between gap-4 text-[13px]">
                  <span className="truncate font-medium">{b.name}</span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {plural(b.files.length, "file")}
                  </span>
                </span>
                <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full bg-primary"
                    style={{
                      width: `${Math.max(3, (bytesOf(b) / total) * 100)}%`,
                    }}
                  />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

// ============================================================================
// BUCKETS AND FILES
// ============================================================================

function BucketsView({
  buckets,
  onOpen,
}: {
  buckets: DemoBucket[]
  onOpen: (bucket: string) => void
}) {
  return (
    <div className={cn("p-5", BESIDE_PANEL)}>
      <ViewHeader
        title="Buckets"
        text="Each bucket holds files and folders, with limits of its own. Open one, or upload in the panel."
      />
      <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-2 min-[87.5rem]:grid-cols-3">
        {buckets.map((b) => (
          // The real folder links to the bucket's page; here it opens the bucket in this preview instead
          <li
            key={b.id}
            onClickCapture={(e) => {
              e.preventDefault()
              onOpen(b.name)
            }}
          >
            <AnimatedFolder
              title={b.name}
              subtitle={`Changed ${b.files[0]?.when.toLowerCase() ?? "today"}`}
              caption={formatBytes(bytesOf(b))}
              captionLabel={plural(b.files.length, "file")}
              href={`#${b.name}`}
              actions={null}
              sheets={SHEETS}
              badgeIcon={Boxes}
              seed={b.id}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}

function FilesView({
  bucket,
  onBack,
  onShare,
  onDelete,
}: {
  bucket: DemoBucket
  onBack: () => void
  onShare: (bucket: string, file: string) => void
  onDelete: (bucket: string, file: DemoFile) => void
}) {
  return (
    <div className={cn("p-5", BESIDE_PANEL)}>
      <nav
        aria-label="Where you are"
        className="mb-4 flex items-center gap-1.5 text-[13px] text-muted-foreground"
      >
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft aria-hidden="true" className="size-3.5" /> Buckets
        </button>
        <ChevronRight aria-hidden="true" className="size-3.5" />
        <span className="font-medium text-foreground">{bucket.name}</span>
      </nav>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {bucket.files.map((f) => (
          <li key={f.name} className="flex items-center gap-3 px-3.5 py-2.5">
            <FileIcon kind={f.kind} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">
                {f.name}
                {f.when === "Just now" && (
                  <span className="ml-2 rounded bg-primary/25 px-1.5 py-0.5 text-[10px]">
                    Just now
                  </span>
                )}
              </span>
              <span className="block text-xs text-muted-foreground">
                {formatBytes(f.size)} · {f.when}
              </span>
            </span>
            <button
              type="button"
              aria-label={`Share ${f.name}`}
              title="Share a link"
              onClick={() => onShare(bucket.name, f.name)}
              className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Link2 aria-hidden="true" className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label={`Delete ${f.name}`}
              title="Delete"
              onClick={() => onDelete(bucket.name, f)}
              className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
            </button>
          </li>
        ))}
        {bucket.files.length === 0 && (
          <li className="px-4 py-8 text-center text-[13px] text-muted-foreground">
            This bucket is empty. Upload in the panel.
          </li>
        )}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">
        Deleted files wait in Recently deleted, ready to come back.
      </p>
    </div>
  )
}

// ============================================================================
// BACKUPS, RECENTLY DELETED, ACCESS KEYS
// ============================================================================

function BackupsView({ buckets }: { buckets: DemoBucket[] }) {
  const [backups, setBackups] = useState(BACKUPS)
  const [restored, setRestored] = useState<number | null>(null)
  const next = useRef(BACKUPS.length + 1)
  // A backup "runs" for a moment, then is done
  useEffect(() => {
    if (!backups.some((b) => b.running)) return
    const t = setTimeout(
      () => setBackups((all) => all.map((b) => ({ ...b, running: false }))),
      1600
    )
    return () => clearTimeout(t)
  }, [backups])
  useEffect(() => {
    if (restored === null) return
    const t = setTimeout(() => setRestored(null), 1800)
    return () => clearTimeout(t)
  }, [restored])
  return (
    <div className={cn("p-5", BESIDE_PANEL)}>
      <ViewHeader
        title="Backups"
        text="Copies of every file in a bucket at one time. Put back what a bucket has lost, or all of it."
      >
        <button
          type="button"
          className={PRIMARY_BUTTON}
          disabled={backups.some((b) => b.running)}
          onClick={() =>
            setBackups((all) => [
              {
                id: next.current++,
                bucket: buckets[0]?.name ?? "photos",
                when: "Just now",
                running: true,
              },
              ...all,
            ])
          }
        >
          Back up now
        </button>
      </ViewHeader>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {backups.map((b) => (
          <li key={b.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <History
              aria-hidden="true"
              className="text-success size-4 shrink-0"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">
                {b.bucket}
              </span>
              <span className="block text-xs text-muted-foreground">
                Every file, {b.when.toLowerCase()}
              </span>
            </span>
            {b.running ? (
              <span className="text-xs text-muted-foreground">Running…</span>
            ) : restored === b.id ? (
              <span className="text-success inline-flex items-center gap-1 text-xs">
                <Check aria-hidden="true" className="size-3.5" /> Put back
              </span>
            ) : (
              <button
                type="button"
                className={SMALL_BUTTON}
                onClick={() => setRestored(b.id)}
              >
                <RotateCcw aria-hidden="true" className="size-3.5" /> Restore
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

function DeletedView({
  deleted,
  onRestore,
}: {
  deleted: Deleted[]
  onRestore: (d: Deleted) => void
}) {
  return (
    <div className={cn("p-5", BESIDE_PANEL)}>
      <ViewHeader
        title="Recently deleted"
        text="Deleted files a bucket still keeps, ready to come back. Delete one in a bucket, then bring it back here."
      />
      <ul className="divide-y divide-border rounded-xl border border-border">
        {deleted.map((d) => (
          <li
            key={`${d.bucket}/${d.file.name}/${d.when}`}
            className="flex items-center gap-3 px-3.5 py-2.5"
          >
            <FileIcon kind={d.file.kind} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">
                {d.file.name}
              </span>
              <span className="block text-xs text-muted-foreground">
                From {d.bucket} · deleted {d.when.toLowerCase()}
              </span>
            </span>
            <button
              type="button"
              className={SMALL_BUTTON}
              onClick={() => onRestore(d)}
            >
              <RotateCcw aria-hidden="true" className="size-3.5" /> Restore
            </button>
          </li>
        ))}
        {deleted.length === 0 && (
          <li className="px-4 py-8 text-center text-[13px] text-muted-foreground">
            Nothing deleted. Everything is where it was.
          </li>
        )}
      </ul>
    </div>
  )
}

function KeysView() {
  const [keys, setKeys] = useState(KEYS)
  const made = useRef(0)
  return (
    <div className={cn("p-5", BESIDE_PANEL)}>
      <ViewHeader
        title="Access keys"
        text="Let a script or an app use your storage without your password."
      >
        <button
          type="button"
          className={PRIMARY_BUTTON}
          onClick={() => {
            made.current++
            // A made-up secret, only for this preview
            const secret = `tmb_${Math.random().toString(36).slice(2, 10)}…`
            setKeys((all) => [
              {
                name: `New key ${made.current}`,
                detail: "Reads and writes files",
                status: "Active",
                secret,
              },
              ...all.map((k) => ({ ...k, secret: undefined })),
            ])
          }}
        >
          <KeyRound aria-hidden="true" className="size-3.5" /> Create key
        </button>
      </ViewHeader>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {keys.map((k) => (
          <li key={k.name} className="px-3.5 py-2.5">
            <div className="flex items-center gap-3">
              <KeyRound
                aria-hidden="true"
                className="size-4 shrink-0 text-[#f59e0b]"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">
                  {k.name}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {k.detail}
                </span>
              </span>
              <span
                className={cn(
                  "shrink-0 rounded-full border border-border px-2 py-0.5 text-[11px]",
                  k.status === "Active" ? "text-success" : "text-warning"
                )}
              >
                {k.status}
              </span>
            </div>
            {k.secret && (
              <p className="mt-2 rounded-md border border-dashed border-border px-2.5 py-1.5 font-mono text-xs">
                <span className="text-muted-foreground">
                  Secret, shown once:{" "}
                </span>
                {k.secret}
              </p>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

// ============================================================================
// THE FLOATING PANEL: UPLOAD, SHARE, CODE
// ============================================================================

function Panel({
  tab,
  onTab,
  buckets,
  share,
  onUploaded,
  onOpen,
}: {
  tab: string
  onTab: (tab: string) => void
  buckets: DemoBucket[]
  share: { bucket: string; file: string }
  onUploaded: (bucket: string, file: Omit<DemoFile, "when">) => void
  onOpen: (bucket: string) => void
}) {
  const trigger = "px-3 text-[13px] data-active:bg-accent!"
  return (
    <Tabs
      value={tab}
      onValueChange={(v) => onTab(String(v))}
      className="landing-floating relative gap-0 rounded-2xl border border-border bg-card"
    >
      <div className="flex items-center justify-between gap-2 px-2.5 py-2">
        <TabsList aria-label="Try it" className="h-8! bg-transparent p-0">
          <TabsTrigger value="upload" className={trigger}>
            <Upload aria-hidden="true" className="size-3.5" />
            Upload
          </TabsTrigger>
          <TabsTrigger value="share" className={trigger}>
            <Link2 aria-hidden="true" className="size-3.5" />
            Share
          </TabsTrigger>
          <TabsTrigger value="code" className={trigger}>
            <Code2 aria-hidden="true" className="size-3.5" />
            Code
          </TabsTrigger>
        </TabsList>
      </div>
      <div className="mx-1.5 mb-1.5 min-h-64 rounded-xl border border-border bg-background">
        <TabsContent value="upload" className="relative z-20 p-4 sm:p-5">
          <UploadPanel
            buckets={buckets}
            onUploaded={onUploaded}
            onOpen={onOpen}
          />
        </TabsContent>
        <TabsContent value="share" className="relative z-20 p-4 sm:p-5">
          <SharePanel share={share} />
        </TabsContent>
        <TabsContent
          value="code"
          className="relative z-20 overflow-x-auto p-4 sm:p-5"
        >
          <CodePanel />
        </TabsContent>
      </div>
      {/* Both backgrounds fall away toward the far corner. What is in the panel sits above the fade. Clicks pass through. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-px z-10 hidden rounded-2xl bg-[linear-gradient(to_bottom_right,transparent_38%,var(--page)_80%)] lg:block"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-px z-30 hidden rounded-2xl bg-[linear-gradient(to_bottom_right,transparent_60%,var(--page)_120%)] lg:block"
      />
    </Tabs>
  )
}

function UploadPanel({
  buckets,
  onUploaded,
  onOpen,
}: {
  buckets: DemoBucket[]
  onUploaded: (bucket: string, file: Omit<DemoFile, "when">) => void
  onOpen: (bucket: string) => void
}) {
  const [target, setTarget] = useState("photos")
  const [uploads, setUploads] = useState<Upload[]>([])
  const next = useRef(0)
  const busy = uploads.some((u) => u.progress < 100)

  // One file at a time moves along; a finished one lands in its bucket
  useEffect(() => {
    const current = uploads.find((u) => u.progress < 100)
    if (!current) return
    const t = setTimeout(() => {
      const progress = Math.min(
        100,
        current.progress + 8 + Math.round(Math.random() * 14)
      )
      setUploads((all) =>
        all.map((u) => (u.id === current.id ? { ...u, progress } : u))
      )
      if (progress === 100) onUploaded(current.bucket, current.file)
    }, 110)
    return () => clearTimeout(t)
  }, [uploads, onUploaded])

  const start = () =>
    setUploads(
      SAMPLE_UPLOADS.map((file) => ({
        id: next.current++,
        bucket: target,
        file,
        progress: 0,
      }))
    )

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-xs text-muted-foreground">Into</p>
        <div className="flex flex-wrap gap-1.5">
          {buckets.map((b) => (
            <button
              key={b.id}
              type="button"
              aria-pressed={target === b.name}
              disabled={busy}
              onClick={() => setTarget(b.name)}
              className={cn(
                "rounded-full border border-border px-3 py-1 text-xs transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                target === b.name &&
                  "border-foreground/40 bg-accent font-medium"
              )}
            >
              {b.name}
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        onClick={start}
        disabled={busy}
        className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-6 text-center transition-colors outline-none hover:border-foreground/40 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70"
      >
        <Upload aria-hidden="true" className="size-5 text-muted-foreground" />
        <span className="text-[13px] font-medium">
          {busy ? "Uploading…" : "Upload three sample files"}
        </span>
        <span className="text-xs text-muted-foreground">
          In the dashboard, drop files or whole folders anywhere
        </span>
      </button>
      {uploads.length > 0 && (
        <ul className="space-y-2.5" aria-live="polite">
          {uploads.map((u) => (
            <li key={u.id}>
              <span className="mb-1 flex items-center gap-2 text-[13px]">
                <FileIcon kind={u.file.kind} />
                <span className="min-w-0 flex-1 truncate">{u.file.name}</span>
                {u.progress === 100 ? (
                  <Check
                    aria-label="Uploaded"
                    className="text-success size-3.5"
                  />
                ) : (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {u.progress}%
                  </span>
                )}
              </span>
              <span className="block h-1 overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full bg-primary transition-[width] duration-100"
                  style={{ width: `${u.progress}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
      {uploads.length > 0 && !busy && (
        <button
          type="button"
          onClick={() => onOpen(uploads[0]!.bucket)}
          className="inline-flex items-center gap-1 text-[13px] font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          See them in {uploads[0]!.bucket}{" "}
          <ChevronRight aria-hidden="true" className="size-3.5" />
        </button>
      )}
    </div>
  )
}

function SharePanel({ share }: { share: { bucket: string; file: string } }) {
  const [seconds, setSeconds] = useState<number>(SHARE_TIMES[3].seconds)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(t)
  }, [copied])
  // A made-up link in the shape of a real one: it opens nothing
  const link = `https://s3.example.com/${share.bucket}/${encodeURIComponent(share.file)}?X-Amz-Expires=${seconds}&X-Amz-Signature=…`
  return (
    <div className="space-y-4">
      <p className="text-[13px]">
        <span className="text-muted-foreground">Share a link to </span>
        <span className="font-medium">{share.file}</span>
        <span className="text-muted-foreground"> in {share.bucket}</span>
      </p>
      <div>
        <p className="mb-2 text-xs text-muted-foreground">Works for</p>
        <div className="flex flex-wrap gap-1.5">
          {SHARE_TIMES.map((t) => (
            <button
              key={t.seconds}
              type="button"
              aria-pressed={seconds === t.seconds}
              onClick={() => setSeconds(t.seconds)}
              className={cn(
                "rounded-full border border-border px-3 py-1 text-xs transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                seconds === t.seconds &&
                  "border-foreground/40 bg-accent font-medium"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2 rounded-lg border border-border px-3 py-2">
        <code className="min-w-0 flex-1 truncate font-mono text-xs">
          {link}
        </code>
        <button
          type="button"
          aria-label={copied ? "Copied" : "Copy the link"}
          onClick={() => setCopied(true)}
          className="grid size-7 shrink-0 place-items-center rounded-md outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          {copied ? (
            <Check aria-hidden="true" className="text-success size-3.5" />
          ) : (
            <Copy aria-hidden="true" className="size-3.5" />
          )}
        </button>
      </div>
      <ul className="space-y-2.5 text-[13px] text-muted-foreground">
        {[
          "Anyone with the link can download it",
          "It stops working by itself",
          "No account or key needed to open it",
        ].map((t) => (
          <li key={t} className="flex gap-2">
            <Check
              aria-hidden="true"
              className="text-success mt-1 size-3.5 shrink-0"
            />
            {t}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        Pick another file with the link button next to it in a bucket.
      </p>
    </div>
  )
}

const CODE = `import { S3Client } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";

const storage = new S3Client({
  endpoint: process.env.TEMBO_ENDPOINT,
  region: process.env.TEMBO_REGION,
  forcePathStyle: true,
});

await new Upload({
  client: storage,
  params: { Bucket: "photos", Key: "holiday.jpg", Body: file },
}).done();`

function CodePanel() {
  return (
    <figure>
      <figcaption className="mb-3 flex items-center justify-between font-mono text-xs text-muted-foreground">
        upload.js
        <span className="font-sans">Any S3 client works</span>
      </figcaption>
      <pre className="font-mono text-xs leading-relaxed xl:text-[13px]">
        {CODE.split("\n").map((line, i) => (
          <span
            key={i}
            className={cn(
              "block",
              /^(import|const|await)/.test(line) && "text-foreground",
              /^\s/.test(line) && "text-muted-foreground"
            )}
          >
            {line || " "}
          </span>
        ))}
      </pre>
    </figure>
  )
}

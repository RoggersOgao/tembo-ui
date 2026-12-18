"use client"

// Uploading, in our own dialog: drop files and whole folders on it, or choose files. Before anything is sent it shows
// what will go where, and which files are already there. Those that are there just the same (same place, same size) are
// left out unless asked otherwise, so a folder that went up before sends only what is new or changed.
//
// There is no button to choose a folder: a browser's folder chooser always ends in the browser's own warning ("upload
// all files from …? Only do this if you trust the site"), which no page can change or skip. Dropping a folder reads
// it without asking.

import { useEffect, useRef, useState, type DragEvent } from "react"
import { FileUp, FolderUp, Loader2, Upload, X } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { cn } from "@workspace/ui/lib/utils"
import { sizesThere, splitByThere } from "@/lib/already-there"
import { fromPicker, type PickedFile } from "@/lib/dropped-files"
import { ReadingStatus, useDropReader } from "./reading-status"
import { sayFailed } from "@/lib/fail"
import { formatBytes, plural } from "@/lib/format"

export function UploadDialog({
  open,
  onClose,
  bucketId,
  where,
  prefix,
  existing,
  keepsVersions,
  onUpload,
}: {
  open: boolean
  onClose: () => void
  bucketId: string
  /** Where the files go, as people read it: "team-photos" or "holiday/". */
  where: string
  /** The open folder's key, put before each file's path. */
  prefix: string
  /** The files straight in the open folder, by key, with their sizes. */
  existing: ReadonlyMap<string, number>
  keepsVersions: boolean
  onUpload: (picked: PickedFile[]) => void
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-xl">
        {open && (
          <Chooser
            bucketId={bucketId}
            where={where}
            prefix={prefix}
            existing={existing}
            keepsVersions={keepsVersions}
            onUpload={onUpload}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function Chooser({
  bucketId,
  where,
  prefix,
  existing,
  keepsVersions,
  onUpload,
  onClose,
}: {
  bucketId: string
  where: string
  prefix: string
  existing: ReadonlyMap<string, number>
  keepsVersions: boolean
  onUpload: (picked: PickedFile[]) => void
  onClose: () => void
}) {
  const [picked, setPicked] = useState<PickedFile[]>([])
  const [over, setOver] = useState(false)
  const { read, readDrop } = useDropReader()
  const reading = read !== null
  const input = useRef<HTMLInputElement>(null)
  const [skip, setSkip] = useState(true)
  // What the bucket already has where these go, for the list it was found out for
  const [check, setCheck] = useState<{
    of: PickedFile[]
    there: ReadonlyMap<string, number>
    failed: boolean
  } | null>(null)
  useEffect(() => {
    if (!picked.length) return
    const stop = new AbortController()
    sizesThere(
      bucketId,
      prefix,
      picked.map((p) => p.path),
      existing,
      stop.signal
    ).then(
      (there) => setCheck({ of: picked, there, failed: false }),
      () => {
        // Not knowing is no reason to stop: everything goes up, as it would have
        if (!stop.signal.aborted)
          setCheck({ of: picked, there: new Map(), failed: true })
      }
    )
    return () => stop.abort()
  }, [picked, bucketId, prefix, existing])
  const there = check?.of === picked ? check.there : null
  const checkFailed = check?.of === picked && check.failed

  // Choosing again adds to what is there; the same path twice keeps the newer choice
  const add = (more: PickedFile[]) =>
    setPicked((before) => {
      const byPath = new Map(before.map((p) => [p.path, p]))
      for (const p of more) byPath.set(p.path, p)
      return [...byPath.values()]
    })

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    e.stopPropagation() // not the page's own drop as well
    setOver(false)
    readDrop(e.dataTransfer).then(add, () =>
      sayFailed("Could not read what you dropped", null)
    )
  }

  const bytes = picked.reduce((sum, p) => sum + p.file.size, 0)
  const checking = picked.length > 0 && there === null
  const { same, replacing } = splitByThere(picked, prefix, there ?? new Map())
  const sending = skip ? picked.length - same.length : picked.length
  const replaced = replacing.length + (skip ? 0 : same.length)
  // What was chosen, by what is at the top: a folder dropped whole shows as one line
  const groups = new Map<
    string,
    { files: number; bytes: number; folder: boolean }
  >()
  for (const p of picked) {
    const [top, ...rest] = p.path.split("/")
    const g = groups.get(top!) ?? {
      files: 0,
      bytes: 0,
      folder: rest.length > 0,
    }
    g.files++
    g.bytes += p.file.size
    groups.set(top!, g)
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Upload to {where}</DialogTitle>
        <DialogDescription>
          Drop files or whole folders below, or choose files from your computer.
        </DialogDescription>
      </DialogHeader>

      <div
        onDragEnter={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOver(true)
        }}
        onDragOver={(e) => {
          e.preventDefault()
          e.stopPropagation()
        }}
        onDragLeave={(e) => {
          // Only when leaving the zone itself, not one of its children
          if (!e.currentTarget.contains(e.relatedTarget as Node | null))
            setOver(false)
        }}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors",
          over ? "border-primary bg-primary/5" : "border-border bg-muted/40"
        )}
      >
        {read ? (
          <ReadingStatus read={read} />
        ) : (
          <>
            <span className="flex size-12 items-center justify-center rounded-full bg-background shadow-sm ring-1 ring-border">
              <FolderUp
                aria-hidden="true"
                className="size-5 text-muted-foreground"
              />
            </span>
            <div>
              <p className="font-medium">Drag files or folders here</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Folders keep everything inside them, with their own folders.
              </p>
            </div>
          </>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => input.current?.click()}
        >
          <FileUp aria-hidden="true" /> Choose files
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          aria-label="Choose files to upload"
          onChange={(e) => {
            add(fromPicker(e.target.files))
            // Choosing the same file again should count as a choice
            e.target.value = ""
          }}
        />
      </div>

      {picked.length > 0 && (
        <div className="grid gap-2">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <p className="font-medium">
              {plural(picked.length, "file")} · {formatBytes(bytes)}
            </p>
            <button
              type="button"
              onClick={() => setPicked([])}
              className="text-muted-foreground hover:text-foreground hover:underline"
            >
              Clear
            </button>
          </div>
          <ul className="max-h-48 divide-y overflow-auto rounded-xl border text-sm">
            {[...groups].map(([name, g]) => (
              <li key={name} className="flex items-center gap-3 px-3 py-2">
                {g.folder ? (
                  <FolderUp
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                ) : (
                  <FileUp
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                )}
                <span className="min-w-0 flex-1 truncate" title={name}>
                  {name}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {g.folder ? `${plural(g.files, "file")} · ` : ""}
                  {formatBytes(g.bytes)}
                </span>
                <button
                  type="button"
                  aria-label={`Leave out ${name}`}
                  onClick={() =>
                    setPicked((before) =>
                      before.filter(
                        (p) => p.path !== name && !p.path.startsWith(`${name}/`)
                      )
                    )
                  }
                  className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
          {checking && (
            <p
              role="status"
              className="flex items-center gap-2 text-sm text-muted-foreground"
            >
              <Loader2
                aria-hidden="true"
                className="size-4 animate-spin motion-reduce:animate-none"
              />
              Checking what is already in the bucket…
            </p>
          )}
          {checkFailed && (
            <p role="status" className="text-sm text-muted-foreground">
              Could not check what is already there: every file will be sent.
            </p>
          )}
          {!checking && same.length > 0 && (
            <label className="flex items-start gap-2.5 rounded-xl border bg-muted/40 px-3 py-2.5 text-sm">
              <Checkbox
                checked={skip}
                onCheckedChange={(v) => setSkip(!!v)}
                className="mt-0.5"
              />
              <span>
                <span className="font-medium">
                  Skip {plural(same.length, "file")} already there
                </span>
                <span className="block text-muted-foreground">
                  {same.length === picked.length
                    ? "All of them are in the bucket already, with the same name and size."
                    : "Same name, same place and same size: they went up before."}
                </span>
              </span>
            </label>
          )}
          {!checking && replaced > 0 && (
            <p role="status" className="text-sm text-muted-foreground">
              {replaced === 1
                ? "1 file here has the same name and will be replaced"
                : `${replaced} files here have the same names and will be replaced`}
              {keepsVersions ? "; the old ones are kept as versions." : "."}
            </p>
          )}
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={!picked.length || reading || checking || !sending}
          onClick={() => {
            const left = new Set(skip ? same : [])
            onUpload(picked.filter((p) => !left.has(p)))
            onClose()
          }}
        >
          <Upload aria-hidden="true" />{" "}
          {checking
            ? "Checking…"
            : picked.length && !sending
              ? "Nothing new to upload"
              : sending
                ? `Upload ${plural(sending, "file")}`
                : "Upload"}
        </Button>
      </DialogFooter>
    </>
  )
}

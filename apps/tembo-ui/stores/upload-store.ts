// The upload queue, kept like a browser keeps its downloads. It lives outside the pages, so moving around the dashboard
// does not stop an upload, and its list is kept in this browser (per account), so closing the tab loses nothing but
// access to the files themselves.
//
// An upload does not give up on a lost connection or a busy server: it waits and goes on, from the last piece the
// server has, until it is done, paused or cancelled. A small file goes up whole, in one request; a big one in pieces,
// a few at once. A folder is one entry, as a file manager shows it, with its files behind it. Every step costs the same
// however long the list is: tens of thousands of files is a folder like any other.
//
// A page cannot keep hold of files on the computer once it closes. Uploads still going then are paused. Resume asks for
// them again: in Chrome and Edge a dropped folder's permission is kept, so the browser only asks to allow it; elsewhere
// the folder is chosen again. Finished files are skipped, and half-sent ones go on from the pieces the server kept.
import { create } from "zustand"
import { ApiError, apiUrl, errorFrom, renewSession } from "@/lib/api/client"
import { storageApi } from "@/lib/api/storage.api"
import type { PickedFile } from "@/lib/dropped-files"
import { fromHandle } from "@/lib/dropped-files"
import { getQueryClient } from "@/lib/query-client"
import { bucketKeys, objectKeys, overviewKeys } from "@/lib/query-keys"

/** Files going up side by side. A browser opens six connections to one server: one is left for the pages. */
const FILES_AT_ONCE = 5
const PIECES_AT_ONCE = 3
/** Files up to this size go up whole, in one request; bigger ones in pieces that can be resumed. */
const WHOLE_UP_TO = 4 * 1024 * 1024
/** Small files go up together, this many at most and this much at most, in one request. */
const BATCH_FILES = 50
const BATCH_BYTES = 4 * 1024 * 1024
/** How often the list on screen catches up. Drawing on every event would cost more than the uploads, with thousands. */
const DRAW_EVERY_MS = 250
/** The longest wait between tries when the server cannot be reached. */
const LONGEST_WAIT_MS = 30_000

export type UploadStatus =
  | "waiting"
  | "uploading"
  | "finishing"
  | "done"
  | "failed"
  | "paused"
  | "cancelled"
export interface UploadItem {
  id: string
  bucketId: string
  bucketName: string
  key: string
  size: number
  sent: number
  status: UploadStatus
  addedAt: number
  /** The folder it came in, if any. */
  group?: string
  /** Why it failed, or what it is waiting for ("Connection lost: trying again in 8 s"). */
  note?: string
  /** The server's upload, for a file that goes in pieces: what a resume carries on with. */
  uploadId?: string
}
/** A folder that was dropped or chosen: where it went, and the way back to it on the computer where browsers allow. */
export interface UploadGroup {
  id: string
  bucketId: string
  bucketName: string
  /** The folder in the bucket it was dropped into ("" for the top). */
  base: string
  name: string
  addedAt: number
  handle?: FileSystemDirectoryHandle
}
export interface FolderEntry {
  kind: "folder"
  key: string
  group: UploadGroup
  status: UploadStatus
  files: number
  done: number
  failed: number
  paused: number
  /** Paused ones whose files this page still holds: they go on at once. */
  held: number
  busy: number
  size: number
  sent: number
  /** A file going up now, and what one is waiting for. */
  current?: string
  note?: string
}
export type UploadEntry =
  | FolderEntry
  | { kind: "file"; key: string; item: UploadItem }
export interface UploadTotals {
  busy: number
  failed: number
  paused: number
  size: number
  sent: number
  files: number
  done: number
}
/** What Resume did: went on, or needs the files chosen again (`folder`: as a folder). */
export type ResumeResult =
  | { ok: true; count: number }
  | { ok: false; folder: boolean }

interface UploadState {
  entries: UploadEntry[]
  totals: UploadTotals
  open: boolean
  setOpen: (open: boolean) => void
  /** Reads this account's list back, and the uploads left unfinished on the server. */
  load: (userId: string) => Promise<void>
  /**
   * Files to send into `base` of a bucket. A folder among them becomes one entry. A file that matches a paused or failed
   * upload (same bucket, place and size) carries on with it.
   */
  add: (
    bucket: { id: string; name: string },
    base: string,
    picked: PickedFile[]
  ) => void
  pause: (entry: string) => void
  resume: (entry: string) => Promise<ResumeResult>
  /** Paused uploads of an entry, given their files again. Returns how many matched. */
  resumeWith: (entry: string, picked: PickedFile[]) => number
  /** Stops it now. It stays on the list, as cancelled. */
  cancel: (entry: string) => void
  /** Takes it off the list (when nothing in it is going up). */
  remove: (entry: string) => void
  /** Takes the finished and cancelled ones off the list. */
  clear: () => void
  /** Empties the list: anything still going, paused or failed is cancelled first. */
  clearAll: () => void
}

/** What is not for display: the file, how to stop it. */
const jobs = new Map<string, { file: File; stop: AbortController }>()

export const isBusy = (i: UploadItem) =>
  i.status === "waiting" || i.status === "uploading" || i.status === "finishing"

/** Worth trying again: the server could not be reached, was busy, or failed for a moment. */
const passing = (error: unknown) => {
  const status = error instanceof ApiError ? error.status : 0
  return status === 0 || status === 408 || status === 429 || status >= 500
}

/** Waits `ms`, and then until the browser is online (at most `LONGEST_WAIT_MS` more); stops early when `signal` does. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    let longest: ReturnType<typeof setTimeout> | undefined
    const done = () => {
      clearTimeout(timer)
      clearTimeout(longest)
      window.removeEventListener("online", done)
      signal.removeEventListener("abort", done)
      resolve()
    }
    const timer = setTimeout(() => {
      if (navigator.onLine) return done()
      // Back online, or a try anyway: a browser can think it is offline when it is not (some VPNs)
      window.addEventListener("online", done, { once: true })
      longest = setTimeout(done, LONGEST_WAIT_MS)
    }, ms)
    signal.addEventListener("abort", done, { once: true })
  })
}

/** Runs `work` until it succeeds, or fails in a way trying again cannot change. */
export async function persist<T>(
  work: () => Promise<T>,
  signal: AbortSignal,
  waiting: (note: string | undefined) => void
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await work()
      if (attempt) waiting(undefined)
      return result
    } catch (error) {
      if (signal.aborted || !passing(error)) throw error
      const wait = Math.min(LONGEST_WAIT_MS, 1000 * 2 ** attempt)
      const busy = error instanceof ApiError && error.status === 429
      waiting(
        busy
          ? `Too many requests: trying again in ${Math.round(wait / 1000)} s`
          : navigator.onLine
            ? `Server not answering: trying again in ${Math.round(wait / 1000)} s`
            : "Offline: goes on when the connection is back"
      )
      await pause(wait, signal)
      if (signal.aborted) throw error
    }
  }
}

/** Reads a bucket's files and figures again a moment after the last upload into it, not after every one. */
const changed = new Set<string>()
let refreshTimer: ReturnType<typeof setTimeout> | undefined
export function refreshSoon(bucketId: string) {
  changed.add(bucketId)
  if (refreshTimer) return
  refreshTimer = setTimeout(() => {
    refreshTimer = undefined
    const client = getQueryClient()
    for (const id of changed)
      void client.invalidateQueries({ queryKey: objectKeys.bucket(id) })
    changed.clear()
    void client.invalidateQueries({ queryKey: bucketKeys.all })
    void client.invalidateQueries({ queryKey: overviewKeys.all })
  }, 1500)
}

// ── The list, kept in this browser ─────────────────────────────────────────────────────────────────────────────────
const ITEMS = "items"
const GROUPS = "groups"
function openList(userId: string): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null)
  return new Promise((resolve) => {
    const req = indexedDB.open(`tembo-uploads-${userId}`, 2)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(ITEMS))
        db.createObjectStore(ITEMS, { keyPath: "id" })
      if (!db.objectStoreNames.contains(GROUPS))
        db.createObjectStore(GROUPS, { keyPath: "id" })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null) // a private window may say no: the list then lasts as long as the page
  })
}
function readAll<T>(db: IDBDatabase, store: string): Promise<T[]> {
  return new Promise((resolve) => {
    const req = db.transaction(store).objectStore(store).getAll()
    req.onsuccess = () => resolve(req.result as T[])
    req.onerror = () => resolve([])
  })
}

const placeOf = (i: { bucketId: string; key: string; size: number }) =>
  `${i.bucketId}\n${i.key}\n${i.size}`
const folderOf = (g: { bucketId: string; base: string; name: string }) =>
  `${g.bucketId}\n${g.base}\n${g.name}`

type Permitted = FileSystemDirectoryHandle & {
  queryPermission?: (o: { mode: "read" }) => Promise<PermissionState>
  requestPermission?: (o: { mode: "read" }) => Promise<PermissionState>
}

export const useUploadStore = create<UploadState>()((set, get) => {
  // The live list. Changes land here at once, and reach the screen and the browser's storage in batches.
  const rows = new Map<string, UploadItem>()
  const groups = new Map<string, UploadGroup>()
  let order: string[] = [] // newest first
  const waiting: string[] = []
  let running = 0
  let db: IDBDatabase | null = null
  let loadedFor: string | null = null
  const dirty = new Set<string>()
  const dirtyGroups = new Set<string>()

  const save = () => {
    if (!db || (!dirty.size && !dirtyGroups.size)) return
    const tx = db.transaction([ITEMS, GROUPS], "readwrite")
    const items = tx.objectStore(ITEMS)
    for (const id of dirty) {
      const row = rows.get(id)
      if (row) items.put(row)
      else items.delete(id)
    }
    const folders = tx.objectStore(GROUPS)
    for (const id of dirtyGroups) {
      const g = groups.get(id)
      if (!g) folders.delete(id)
      else
        try {
          folders.put(g)
        } catch {
          folders.put({ ...g, handle: undefined }) // a browser that cannot keep the folder's handle
        }
    }
    dirty.clear()
    dirtyGroups.clear()
  }

  let drawTimer: ReturnType<typeof setTimeout> | undefined
  const draw = () => {
    clearTimeout(drawTimer)
    drawTimer = undefined
    const totals: UploadTotals = {
      busy: 0,
      failed: 0,
      paused: 0,
      size: 0,
      sent: 0,
      files: 0,
      done: 0,
    }
    const entries: UploadEntry[] = []
    const folders = new Map<string, FolderEntry>()
    for (const id of order) {
      const i = rows.get(id)!
      const sent = i.status === "done" ? i.size : i.sent
      if (i.status !== "cancelled") {
        totals.files++
        totals.size += i.size
        totals.sent += sent
      }
      if (isBusy(i)) totals.busy++
      else if (i.status === "failed") totals.failed++
      else if (i.status === "paused") totals.paused++
      else if (i.status === "done") totals.done++

      const group = i.group ? groups.get(i.group) : undefined
      if (!group) {
        entries.push({ kind: "file", key: `f:${i.id}`, item: i })
        continue
      }
      let f = folders.get(group.id)
      if (!f) {
        f = {
          kind: "folder",
          key: `g:${group.id}`,
          group,
          status: "done",
          files: 0,
          done: 0,
          failed: 0,
          paused: 0,
          held: 0,
          busy: 0,
          size: 0,
          sent: 0,
        }
        folders.set(group.id, f)
        entries.push(f)
      }
      if (i.status === "cancelled") continue
      f.files++
      f.size += i.size
      f.sent += sent
      if (i.status === "done") f.done++
      else if (i.status === "failed") f.failed++
      else if (i.status === "paused") {
        f.paused++
        if (jobs.has(i.id)) f.held++
      } else {
        f.busy++
        if (i.status === "uploading" && !f.current)
          f.current = i.key.slice(group.base.length + group.name.length + 1)
        if (i.note && !f.note) f.note = i.note
      }
    }
    for (const f of folders.values())
      f.status = f.busy
        ? "uploading"
        : f.paused
          ? "paused"
          : f.failed
            ? "failed"
            : f.files === 0
              ? "cancelled"
              : "done"
    set({ entries, totals })
    save()
  }
  const drawSoon = () => {
    drawTimer ??= setTimeout(draw, DRAW_EVERY_MS)
  }
  const patch = (id: string, change: Partial<UploadItem>) => {
    const row = rows.get(id)
    if (!row) return
    rows.set(id, { ...row, ...change })
    dirty.add(id)
    drawSoon()
  }
  /** The files of an entry. */
  const members = (entry: string): string[] => {
    if (entry.startsWith("f:"))
      return rows.has(entry.slice(2)) ? [entry.slice(2)] : []
    const group = entry.slice(2)
    return order.filter((id) => rows.get(id)!.group === group)
  }
  const drop = (ids: string[]) => {
    const gone = new Set(ids)
    for (const id of gone) {
      rows.delete(id)
      jobs.delete(id)
      dirty.add(id)
    }
    order = order.filter((id) => !gone.has(id))
    // A folder with nothing left in it goes too
    const used = new Set(order.map((id) => rows.get(id)!.group))
    for (const g of groups.keys())
      if (!used.has(g)) {
        groups.delete(g)
        dirtyGroups.add(g)
      }
    draw()
  }

  // Paused or cancelled while it waited: not to be started
  const startable = (id: string) =>
    rows.get(id)?.status === "waiting" && jobs.has(id)
  const small = (id: string) =>
    !rows.get(id)!.uploadId && jobs.get(id)!.file.size <= WHOLE_UP_TO

  const next = () => {
    while (running < FILES_AT_ONCE && waiting.length) {
      const id = waiting.shift()!
      if (!startable(id)) continue
      // Small files that follow it in the queue, into the same bucket, go with it
      const batch = [id]
      if (small(id)) {
        let bytes = jobs.get(id)!.file.size
        const bucket = rows.get(id)!.bucketId
        while (waiting.length && batch.length < BATCH_FILES) {
          const other = waiting[0]!
          if (!startable(other)) {
            waiting.shift()
            continue
          }
          const size = jobs.get(other)!.file.size
          if (
            !small(other) ||
            rows.get(other)!.bucketId !== bucket ||
            bytes + size > BATCH_BYTES
          )
            break
          batch.push(waiting.shift()!)
          bytes += size
        }
      }
      running++
      for (const b of batch) patch(b, { status: "uploading", note: undefined })
      void (batch.length > 1 ? runBatch(batch) : run(id)).finally(() => {
        running--
        next()
      })
    }
  }

  /** Small files in one request. One paused or cancelled meanwhile stops the request; the others go back in line. */
  const runBatch = async (ids: string[]) => {
    const ready: string[] = []
    await Promise.all(
      ids.map(async (id) => {
        try {
          await jobs.get(id)!.file.slice(0, 1).arrayBuffer()
          ready.push(id)
        } catch {
          patch(id, {
            status: "failed",
            note: "This file can no longer be read",
          })
        }
      })
    )
    if (!ready.length) return
    // Each file's stop as it is now: pausing puts a fresh one in its place
    const files = ready.map((id) => ({
      id,
      row: rows.get(id)!,
      job: jobs.get(id)!,
      stop: jobs.get(id)!.stop.signal,
    }))
    const signal = AbortSignal.any(files.map((f) => f.stop))
    const list = new TextEncoder().encode(
      JSON.stringify(
        files.map((f) => ({
          key: f.row.key,
          size: f.job.file.size,
          ...(f.job.file.type && { type: f.job.file.type }),
        }))
      )
    )
    const length = new Uint8Array(4)
    new DataView(length.buffer).setUint32(0, list.length)
    const body = new Blob([length, list, ...files.map((f) => f.job.file)])
    // Where each file starts in what is sent, to share out the progress
    const starts: number[] = []
    let at = 4 + list.length
    for (const f of files) {
      starts.push(at)
      at += f.job.file.size
    }
    const progress = (loaded: number) =>
      files.forEach((f, i) =>
        patch(f.id, {
          sent: Math.min(f.job.file.size, Math.max(0, loaded - starts[i]!)),
        })
      )
    const note = (n: string | undefined) =>
      files.forEach((f) => patch(f.id, { note: n }))
    try {
      const result = (await sendPiece(
        `/buckets/${files[0]!.row.bucketId}/files/batch`,
        body,
        signal,
        progress,
        note
      )) as {
        stored: { key: string }[]
        failed: { key: string; message: string }[]
      }
      const failed = new Map(result.failed.map((f) => [f.key, f.message]))
      for (const f of files) {
        const message = failed.get(f.row.key)
        if (message) patch(f.id, { status: "failed", note: message })
        else {
          jobs.delete(f.id)
          patch(f.id, {
            status: "done",
            sent: f.job.file.size,
            note: undefined,
          })
        }
      }
      refreshSoon(files[0]!.row.bucketId)
    } catch (error) {
      for (const f of files) {
        if (f.stop.aborted) continue // paused or cancelled: that has seen to it
        if (signal.aborted) {
          // Another in the batch was stopped: this one goes again
          patch(f.id, { status: "waiting", sent: 0, note: undefined })
          waiting.unshift(f.id)
        } else
          patch(f.id, {
            status: "failed",
            note: error instanceof Error ? error.message : "The upload stopped",
          })
      }
    }
  }
  const queue = (id: string, file: File) => {
    jobs.set(id, { file, stop: new AbortController() })
    patch(id, { status: "waiting", note: undefined })
    waiting.push(id)
  }

  const run = async (id: string) => {
    const job = jobs.get(id)
    const item = rows.get(id)
    if (!job || !item) return
    const { file, stop } = job
    const note = (n: string | undefined) => patch(id, { note: n })
    try {
      // The browser cannot read a folder, or a file that was moved since: find out before anything is sent
      await file
        .slice(0, 1)
        .arrayBuffer()
        .catch(() => {
          throw new ApiError("This file can no longer be read", 400)
        })

      if (file.size <= WHOLE_UP_TO && !item.uploadId) {
        const query = new URLSearchParams({
          key: item.key,
          ...(file.type && { type: file.type }),
        })
        await sendPiece(
          `/buckets/${item.bucketId}/files?${query}`,
          file,
          stop.signal,
          (bytes) => patch(id, { sent: bytes }),
          note
        )
      } else {
        let upload
        try {
          upload = item.uploadId
            ? await persist(
                () => storageApi.upload(item.uploadId!),
                stop.signal,
                note
              )
            : undefined
        } catch (error) {
          // The server let it go (a day without pieces): start it again
          if (!(error instanceof ApiError && error.status === 404)) throw error
        }
        if (!upload || upload.status !== "UPLOADING")
          upload = await persist(
            () =>
              storageApi.startUpload(item.bucketId, {
                key: item.key,
                size: file.size,
                contentType: file.type || undefined,
              }),
            stop.signal,
            note
          )
        patch(id, { uploadId: upload.id })
        if (stop.signal.aborted) return

        const { chunkSize } = upload
        const pieceOf = (n: number) =>
          file.slice((n - 1) * chunkSize, n * chunkSize)
        const sent = new Map(upload.received.map((n) => [n, pieceOf(n).size]))
        let total = [...sent.values()].reduce((a, b) => a + b, 0)
        const report = (n: number, bytes: number) => {
          total += bytes - (sent.get(n) ?? 0)
          sent.set(n, bytes)
          patch(id, { sent: total })
        }
        patch(id, { sent: total })

        const left = Array.from(
          { length: upload.totalChunks },
          (_, i) => i + 1
        ).filter((n) => !sent.has(n))
        const failed = new AbortController()
        const signal = AbortSignal.any([stop.signal, failed.signal])
        const uploadId = upload.id
        await Promise.all(
          Array.from({ length: PIECES_AT_ONCE }, async () => {
            for (let n = left.shift(); n !== undefined; n = left.shift()) {
              const number = n
              await sendPiece(
                `/uploads/${uploadId}/chunks/${number}`,
                pieceOf(number),
                signal,
                (bytes) => report(number, bytes),
                note
              )
            }
          })
        ).catch((error) => {
          failed.abort()
          throw error
        })

        patch(id, { status: "finishing", sent: file.size })
        await persist(
          () => storageApi.finishUpload(uploadId),
          stop.signal,
          note
        )
      }
      jobs.delete(id)
      patch(id, {
        status: "done",
        sent: file.size,
        note: undefined,
        uploadId: undefined,
      })
      refreshSoon(item.bucketId)
    } catch (error) {
      if (stop.signal.aborted) return // paused or cancelled: that has seen to it
      // An upload the server no longer holds (finished elsewhere, or let go): the next try starts anew
      if (
        error instanceof ApiError &&
        (error.status === 404 || error.status === 409)
      )
        patch(id, { uploadId: undefined })
      patch(id, {
        status: "failed",
        note: error instanceof Error ? error.message : "The upload stopped",
      })
    }
  }

  /** Files given again for the paused and failed ones of `ids`, matched by where they go and their size. */
  const rejoin = (ids: string[], picked: { file: File; key: string }[]) => {
    const open = new Map<string, string>()
    for (const id of ids) {
      const r = rows.get(id)!
      if (
        r.status === "paused" ||
        r.status === "failed" ||
        r.status === "cancelled"
      )
        open.set(placeOf(r), id)
    }
    let matched = 0
    for (const { file, key } of picked) {
      const r = rows.get(ids[0] ?? "")
      if (!r) break
      const place = placeOf({ bucketId: r.bucketId, key, size: file.size })
      const id = open.get(place)
      if (!id) continue
      open.delete(place)
      queue(id, file)
      matched++
    }
    draw()
    next()
    return matched
  }

  return {
    entries: [],
    totals: {
      busy: 0,
      failed: 0,
      paused: 0,
      size: 0,
      sent: 0,
      files: 0,
      done: 0,
    },
    open: false,
    setOpen: (open) => set({ open }),
    load: async (userId) => {
      if (loadedFor === userId) return
      loadedFor = userId
      db = await openList(userId)
      const [keptItems, keptGroups] = db
        ? await Promise.all([
            readAll<UploadItem>(db, ITEMS),
            readAll<UploadGroup>(db, GROUPS),
          ])
        : [[], []]
      for (const g of keptGroups) if (!groups.has(g.id)) groups.set(g.id, g)
      // Going up when the page closed: their files are gone with it
      const restored = keptItems
        .filter((i) => !rows.has(i.id))
        .map(
          (i): UploadItem =>
            isBusy(i) ? { ...i, status: "paused", note: undefined } : i
        )
        .sort((a, b) => b.addedAt - a.addedAt)
      for (const i of restored) {
        rows.set(i.id, i)
        dirty.add(i.id)
      }
      order = [...order, ...restored.map((i) => i.id)]
      draw()

      // Unfinished on the server and not on this list: started on another device, or before the list was kept
      const unfinished = await storageApi.unfinishedUploads().catch(() => [])
      const known = new Set(
        [...rows.values()].map((i) => i.uploadId).filter(Boolean)
      )
      const places = new Set(
        [...rows.values()].filter((i) => i.status !== "done").map(placeOf)
      )
      const more = unfinished
        .filter((u) => !known.has(u.id) && !places.has(placeOf(u)))
        .map(
          (u): UploadItem => ({
            id: crypto.randomUUID(),
            bucketId: u.bucketId,
            bucketName: u.bucketName,
            key: u.key,
            size: u.size,
            sent: u.receivedBytes,
            status: "paused",
            addedAt: Date.parse(u.startedAt),
            uploadId: u.id,
          })
        )
      if (more.length) {
        for (const i of more) {
          rows.set(i.id, i)
          dirty.add(i.id)
        }
        order = [...order, ...more.map((i) => i.id)]
        draw()
      }
    },
    add: (bucket, base, picked) => {
      // Paused, failed and cancelled ones, by place: the same file again carries on with its row and its pieces
      const open = new Map<string, string>()
      for (const id of order) {
        const r = rows.get(id)!
        if (
          r.status === "paused" ||
          r.status === "failed" ||
          r.status === "cancelled"
        )
          open.set(placeOf(r), id)
      }
      // A folder already on the list takes its files back: one entry, not two
      const folders = new Map<string, UploadGroup>()
      for (const g of groups.values()) folders.set(folderOf(g), g)
      const now = Date.now()
      const fresh: UploadItem[] = []
      let moved = false
      for (const { file, path, root } of picked) {
        const key = base + path
        const slash = path.indexOf("/")
        let group: UploadGroup | undefined
        if (slash > 0) {
          const name = path.slice(0, slash)
          const where = folderOf({ bucketId: bucket.id, base, name })
          group = folders.get(where)
          if (!group) {
            group = {
              id: crypto.randomUUID(),
              bucketId: bucket.id,
              bucketName: bucket.name,
              base,
              name,
              addedAt: now,
            }
            folders.set(where, group)
            groups.set(group.id, group)
            dirtyGroups.add(group.id)
          }
          if (root && group.handle !== root) {
            group.handle = root
            dirtyGroups.add(group.id)
          }
        }
        const place = placeOf({ bucketId: bucket.id, key, size: file.size })
        const match = open.get(place)
        if (match) {
          open.delete(place)
          queue(match, file)
          moved = true
          continue
        }
        const id = crypto.randomUUID()
        jobs.set(id, { file, stop: new AbortController() })
        fresh.push({
          id,
          bucketId: bucket.id,
          bucketName: bucket.name,
          key,
          size: file.size,
          sent: 0,
          status: "waiting",
          addedAt: now,
          group: group?.id,
        })
        waiting.push(id)
      }
      for (const i of fresh) {
        rows.set(i.id, i)
        dirty.add(i.id)
      }
      // New files first; a folder taken back comes to the top with them
      const top = new Set([...fresh.map((i) => i.id)])
      if (moved)
        for (const id of order)
          if (rows.get(id)!.status === "waiting") top.add(id)
      order = [...top, ...order.filter((id) => !top.has(id))]
      draw()
      next()
    },
    pause: (entry) => {
      for (const id of members(entry)) {
        const r = rows.get(id)!
        if (!isBusy(r)) continue
        const job = jobs.get(id)
        if (job) {
          job.stop.abort()
          job.stop = new AbortController()
        }
        patch(id, { status: "paused", note: undefined })
      }
      draw()
    },
    resume: async (entry) => {
      const ids = members(entry).filter((id) =>
        ["paused", "failed"].includes(rows.get(id)!.status)
      )
      let count = 0
      const missing: string[] = []
      for (const id of ids) {
        const job = jobs.get(id)
        if (job) {
          queue(id, job.file)
          count++
        } else missing.push(id)
      }
      draw()
      next()
      if (!missing.length) return { ok: true, count }
      const group = entry.startsWith("g:")
        ? groups.get(entry.slice(2))
        : undefined
      // Chrome and Edge: the folder dropped before, if the browser lets us read it again
      const handle = group?.handle as Permitted | undefined
      if (group && handle?.requestPermission) {
        try {
          const allowed =
            (await handle.queryPermission?.({ mode: "read" })) === "granted" ||
            (await handle.requestPermission({ mode: "read" })) === "granted"
          if (allowed) {
            const files = await fromHandle(handle)
            count += rejoin(
              missing,
              files.map(({ file, path }) => ({ file, key: group.base + path }))
            )
            return { ok: true, count }
          }
        } catch {
          // Moved or deleted on the computer: choose it again
        }
      }
      return { ok: false, folder: !!group }
    },
    resumeWith: (entry, picked) => {
      const ids = members(entry)
      const first = rows.get(ids[0] ?? "")
      if (!first) return 0
      if (entry.startsWith("g:")) {
        const group = groups.get(entry.slice(2))!
        return rejoin(
          ids,
          picked.map(({ file, path }) => ({ file, key: group.base + path }))
        )
      }
      // One file: by size, whatever its name is now
      const file = picked.find((p) => p.file.size === first.size)?.file
      return file ? rejoin(ids, [{ file, key: first.key }]) : 0
    },
    cancel: (entry) => {
      for (const id of members(entry)) {
        const r = rows.get(id)!
        if (r.status === "done" || r.status === "cancelled") continue
        jobs.get(id)?.stop.abort()
        jobs.delete(id)
        patch(id, { status: "cancelled", note: undefined, uploadId: undefined })
        // If this does not get through, the server clears the pieces away itself after a day
        if (r.uploadId)
          void storageApi.cancelUpload(r.uploadId).catch(() => undefined)
      }
      draw()
    },
    remove: (entry) => {
      const ids = members(entry)
      if (ids.some((id) => isBusy(rows.get(id)!))) return
      for (const id of ids) {
        const r = rows.get(id)!
        if (r.uploadId)
          void storageApi.cancelUpload(r.uploadId).catch(() => undefined)
      }
      drop(ids)
    },
    clearAll: () => {
      for (const e of get().entries) get().cancel(e.key)
      drop([...order])
    },
    clear: () => {
      // Whole entries only: a folder goes when everything in it is done or cancelled
      const gone: string[] = []
      for (const e of get().entries) {
        const ids = members(e.key)
        if (
          ids.every((id) =>
            ["done", "cancelled"].includes(rows.get(id)!.status)
          )
        )
          gone.push(...ids)
      }
      drop(gone)
    },
  }
})

/**
 * Sends one piece, or a small file whole, until it is in: a lost connection or a busy server is waited out. Progress
 * needs XMLHttpRequest: fetch does not report it.
 */
async function sendPiece(
  path: string,
  piece: Blob,
  signal: AbortSignal,
  onProgress: (bytes: number) => void,
  waiting: (note: string | undefined) => void
): Promise<unknown> {
  let renewed = false
  return persist(
    async () => {
      try {
        const data = await put(path, piece, signal, onProgress)
        onProgress(piece.size)
        return data
      } catch (error) {
        onProgress(0)
        // A session that only needed renewing: once, then straight on
        if (
          !renewed &&
          error instanceof ApiError &&
          error.status === 401 &&
          (await renewSession())
        ) {
          renewed = true
          const data = await put(path, piece, signal, onProgress)
          onProgress(piece.size)
          return data
        }
        throw error
      }
    },
    signal,
    waiting
  )
}

function put(
  path: string,
  piece: Blob,
  signal: AbortSignal,
  onProgress: (bytes: number) => void
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const abort = () => xhr.abort()
    xhr.open("PUT", apiUrl(path))
    xhr.setRequestHeader("Content-Type", "application/octet-stream")
    xhr.upload.onprogress = (e) => onProgress(e.loaded)
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        // What the server said back, for those that need it (a batch says which files it stored)
        try {
          return resolve(
            (JSON.parse(xhr.responseText) as { data?: unknown }).data
          )
        } catch {
          return resolve(undefined)
        }
      }
      let body: unknown = null
      try {
        body = JSON.parse(xhr.responseText)
      } catch {
        // Not from our API (a proxy's error page): the status says enough
      }
      reject(errorFrom(xhr.status, body))
    }
    xhr.onerror = () => reject(new ApiError("The connection was lost", 0))
    xhr.onabort = () => reject(new ApiError("Stopped", 0))
    xhr.onloadend = () => signal.removeEventListener("abort", abort)
    if (signal.aborted) return reject(new ApiError("Stopped", 0))
    signal.addEventListener("abort", abort, { once: true })
    xhr.send(piece)
  })
}

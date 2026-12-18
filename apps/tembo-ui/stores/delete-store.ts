// Deleting in the background, for what takes a while: a big folder, many files, a very large file. It is listed with
// the uploads in the top bar, a few hundred files at a time, and like them it waits out a lost connection. Nothing
// here needs the files on the computer, so one cut short by closing the page goes on by itself when it opens again.
import { create } from "zustand"
import { ApiError } from "@/lib/api/client"
import { storageApi } from "@/lib/api/storage.api"
import { persist, refreshSoon } from "@/stores/upload-store"

/** Files deleted per request. */
const BATCH = 500

export interface DeleteTask {
  id: string
  bucketId: string
  bucketName: string
  /** What people chose: "holiday photos" or "12 items". */
  label: string
  folder: boolean
  /** What was chosen, kept so a task cut short can start again. */
  keys: string[]
  folders: string[]
  /** Files found to delete (0 while folders are being read), and how many are gone. */
  total: number
  deleted: number
  refused: number
  status: "running" | "done" | "failed" | "cancelled"
  note?: string
  addedAt: number
}

interface DeleteState {
  tasks: DeleteTask[]
  load: (userId: string) => void
  start: (
    bucket: { id: string; name: string },
    chosen: {
      keys: string[]
      folders: string[]
      label: string
      folder: boolean
    }
  ) => void
  cancel: (id: string) => void
  remove: (id: string) => void
  clear: () => void
}

const stops = new Map<string, AbortController>()

export const useDeleteStore = create<DeleteState>()((set, get) => {
  let saveAs: string | null = null
  const save = () => {
    if (saveAs) localStorage.setItem(saveAs, JSON.stringify(get().tasks))
  }
  const patch = (id: string, change: Partial<DeleteTask>) => {
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...change } : t)),
    }))
    save()
  }

  const run = async (task: DeleteTask) => {
    const stop = new AbortController()
    stops.set(task.id, stop)
    const note = (n: string | undefined) => patch(task.id, { note: n })
    try {
      // Everything inside the folders, read from the server; deleting a file already gone does no harm
      const all = new Set(task.keys)
      for (const folder of task.folders) {
        all.add(folder) // the folder's own empty marker, if it has one
        let after: string | undefined
        do {
          const page = await persist(
            () => storageApi.sizes(task.bucketId, folder, after, stop.signal),
            stop.signal,
            note
          )
          if (stop.signal.aborted) return
          for (const [key] of page.files) all.add(key)
          after = page.next ?? undefined
          patch(task.id, { total: all.size })
        } while (after)
      }
      const keys = [...all]
      let deleted = 0
      let refused = 0
      patch(task.id, { total: keys.length, deleted: 0 })
      for (let i = 0; i < keys.length; i += BATCH) {
        if (stop.signal.aborted) return
        const batch = keys.slice(i, i + BATCH)
        const r = await persist(
          () =>
            storageApi.deleteObjects(task.bucketId, {
              keys: batch,
              folders: [],
            }),
          stop.signal,
          note
        )
        if (stop.signal.aborted) return // cancelled while this batch went: it is gone, the rest stays
        deleted += r.deleted
        refused += r.refused.length
        patch(task.id, {
          deleted,
          refused,
          note: refused
            ? `${refused} could not be deleted: ${r.refused[0]?.message ?? ""}`
            : undefined,
        })
        refreshSoon(task.bucketId)
      }
      if (!stop.signal.aborted)
        patch(task.id, { status: refused ? "failed" : "done" })
    } catch (error) {
      if (stop.signal.aborted) return
      patch(task.id, {
        status: "failed",
        note:
          error instanceof ApiError || error instanceof Error
            ? error.message
            : "Deleting stopped",
      })
    } finally {
      stops.delete(task.id)
      refreshSoon(task.bucketId)
    }
  }

  return {
    tasks: [],
    load: (userId) => {
      const key = `tembo-deletes-${userId}`
      if (saveAs === key) return
      saveAs = key
      let kept: DeleteTask[] = []
      try {
        kept = JSON.parse(localStorage.getItem(key) ?? "[]") as DeleteTask[]
      } catch {
        // a list that cannot be read is no list
      }
      set({ tasks: kept })
      // Cut short when the page closed: they go on
      for (const t of kept) if (t.status === "running") void run(t)
    },
    start: (bucket, chosen) => {
      const task: DeleteTask = {
        id: crypto.randomUUID(),
        bucketId: bucket.id,
        bucketName: bucket.name,
        ...chosen,
        total: chosen.folders.length ? 0 : chosen.keys.length,
        deleted: 0,
        refused: 0,
        status: "running",
        addedAt: Date.now(),
      }
      set((s) => ({ tasks: [task, ...s.tasks] }))
      save()
      void run(task)
    },
    cancel: (id) => {
      stops.get(id)?.abort()
      patch(id, { status: "cancelled", note: undefined })
    },
    remove: (id) => {
      set((s) => ({
        tasks: s.tasks.filter((t) => t.id !== id || t.status === "running"),
      }))
      save()
    },
    clear: () => {
      for (const t of get().tasks)
        if (t.status === "running") stops.get(t.id)?.abort()
      set({ tasks: [] })
      save()
    },
  }
})

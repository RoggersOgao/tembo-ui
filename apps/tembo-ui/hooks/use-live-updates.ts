"use client"

import { useEffect } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { io, type Socket } from "socket.io-client"
import { toast } from "@workspace/ui/components/toast"
import { accountApi } from "@/lib/api/account.api"
import {
  accountKeys,
  bucketKeys,
  objectKeys,
  overviewKeys,
} from "@/lib/query-keys"
import { formatNumber } from "@/lib/format"

const RETRY_MS = 15_000

/** Listens for changes made in another tab, by a script or by a background job, and reads what changed again. */
export function useLiveUpdates() {
  const client = useQueryClient()

  useEffect(() => {
    let socket: Socket | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    // A folder upload says "changed" for every file: read again once things settle, not thousands of times
    const pending = new Map<string, readonly unknown[]>()
    let refreshTimer: ReturnType<typeof setTimeout> | undefined
    const refresh = (...keys: (readonly unknown[])[]) => {
      keys.forEach((key) => pending.set(JSON.stringify(key), key))
      refreshTimer ??= setTimeout(() => {
        refreshTimer = undefined
        pending.forEach(
          (queryKey) => void client.invalidateQueries({ queryKey })
        )
        pending.clear()
      }, 1000)
    }
    const later = (run: () => void) => {
      clearTimeout(timer)
      if (!stopped) timer = setTimeout(run, RETRY_MS)
    }

    const start = async () => {
      let first: { ticket: string; url: string } | undefined
      try {
        first = await accountApi.socketTicket()
      } catch {
        return later(() => void start())
      }
      if (stopped) return
      let connectedBefore = false
      const live = io(first.url, {
        // A ticket is good for one connection, so a reconnect asks for another
        auth: (send) => {
          const ready = first
          first = undefined
          if (ready) return send({ ticket: ready.ticket })
          accountApi.socketTicket().then(
            ({ ticket }) => send({ ticket }),
            () => send({})
          )
        },
      })
      socket = live

      live.on("connect", () => {
        // Whatever was said while away was missed
        if (connectedBefore)
          refresh(
            bucketKeys.all,
            ["objects"],
            overviewKeys.all,
            accountKeys.notifications
          )
        connectedBefore = true
      })
      // Refused by the server: socket.io does not try again by itself then
      live.on("connect_error", () => {
        if (!live.active) later(() => live.connect())
      })
      live.on("bucket:changed", () => refresh(bucketKeys.all, overviewKeys.all))
      live.on("objects:changed", ({ bucketId }: { bucketId: string }) =>
        refresh(objectKeys.bucket(bucketId), overviewKeys.all)
      )
      live.on(
        "bucket:emptying",
        ({
          bucketId,
          deleted,
          locked,
          done,
          failed,
        }: {
          bucketId: string
          deleted: number
          locked?: number
          done: boolean
          failed?: boolean
        }) => {
          if (failed)
            toast.add({
              type: "error",
              title: "The bucket could not be emptied",
              description: "Some files may be left. Try again.",
            })
          else if (done && locked)
            toast.add({
              type: "info",
              title: "Some files are locked",
              description: `${formatNumber(deleted)} deleted, ${formatNumber(locked)} kept until their lock ends`,
            })
          else if (done)
            toast.add({
              type: "success",
              title: "Bucket emptied",
              description: `${formatNumber(deleted)} deleted`,
            })
          if (done || failed)
            refresh(
              objectKeys.bucket(bucketId),
              bucketKeys.all,
              overviewKeys.all
            )
        }
      )
      live.on(
        "notification",
        ({ title, message }: { title: string; message: string }) => {
          toast.add({ type: "info", title, description: message })
          refresh(accountKeys.notifications)
        }
      )
    }
    void start()

    return () => {
      stopped = true
      clearTimeout(timer)
      clearTimeout(refreshTimer)
      socket?.disconnect()
    }
  }, [client])
}

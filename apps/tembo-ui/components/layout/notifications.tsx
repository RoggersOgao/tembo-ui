"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Bell } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover"
import { useNotifications, useReadNotifications } from "@/hooks/use-account"
import { timeAgo } from "@/lib/format"
import type { Notification } from "@/lib/api/account.api"

export function Notifications() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const { data, isError } = useNotifications()
  const read = useReadNotifications()
  const unread = data?.unread ?? 0

  const choose = (n: Notification) => {
    if (!n.isRead) read.mutate(n.id)
    // Only ever a page of this dashboard
    if (n.actionUrl?.startsWith("/") && !n.actionUrl.startsWith("//")) {
      setOpen(false)
      router.push(n.actionUrl)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative"
            aria-label={
              unread ? `Notifications, ${unread} unread` : "Notifications"
            }
          >
            <Bell aria-hidden="true" />
            {unread > 0 && (
              <span className="absolute top-1 right-1 size-2 rounded-full bg-destructive ring-2 ring-background" />
            )}
          </Button>
        }
      />
      <PopoverContent
        align="end"
        className="w-[min(22rem,calc(100vw-2rem))] gap-0 p-0"
      >
        <div className="flex h-11 items-center justify-between border-b px-3">
          <p className="text-sm font-medium">Notifications</p>
          {unread > 0 && (
            <Button
              variant="ghost"
              size="sm"
              disabled={read.isPending}
              onClick={() => read.mutate("all")}
            >
              Mark all as read
            </Button>
          )}
        </div>
        {data?.items.length ? (
          <ul className="max-h-96 overflow-y-auto">
            {data.items.map((n) => (
              <li key={n.id} className="border-b last:border-0">
                <button
                  type="button"
                  onClick={() => choose(n)}
                  className="flex w-full gap-2.5 px-3 py-2.5 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                >
                  <span
                    aria-hidden="true"
                    className={`mt-1.5 size-2 shrink-0 rounded-full ${n.isRead ? "" : "bg-chart-storage"}`}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{n.title}</span>
                    <span className="block text-sm text-muted-foreground">
                      {n.message}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {timeAgo(n.createdAt)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">
            {isError
              ? "Notifications could not be loaded."
              : "Nothing new. We will tell you here when a bucket is nearly full."}
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}

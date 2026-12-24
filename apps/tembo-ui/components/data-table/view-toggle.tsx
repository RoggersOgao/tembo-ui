// components/data-table/view-toggle.tsx
//
// Folders or List: the one thing that differs between two views of the same projects (or flows). Remembers the
// choice per page, in the browser.

"use client"

import { useEffect, useState } from "react"
import { FolderClosed, List } from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"

export type ViewMode = "folders" | "list"

export function useViewMode(
  storageKey: string,
  initial: ViewMode = "folders"
): [ViewMode, (v: ViewMode) => void] {
  const [mode, setMode] = useState<ViewMode>(initial)
  // Read after mount, so the server and first client render agree.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read after mount, see above
      if (saved === "folders" || saved === "list") setMode(saved)
    } catch {
      /* storage blocked: keep the default */
    }
  }, [storageKey])
  const set = (v: ViewMode) => {
    setMode(v)
    try {
      localStorage.setItem(storageKey, v)
    } catch {
      /* ignore */
    }
  }
  return [mode, set]
}

export function ViewToggle({
  value,
  onChange,
  foldersLabel = "Folders",
  foldersIcon = FolderClosed,
}: {
  value: ViewMode
  onChange: (v: ViewMode) => void
  /** What the tiles are called where they are not folders (files: "Grid"). */
  foldersLabel?: string
  foldersIcon?: typeof List
}) {
  const item = (mode: ViewMode, label: string, Icon: typeof List) => (
    <button
      type="button"
      role="radio"
      aria-checked={value === mode}
      aria-label={label}
      title={label}
      onClick={() => onChange(mode)}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-sm transition-colors",
        value === mode
          ? "bg-background font-medium shadow-sm"
          : "text-muted-foreground hover:text-foreground"
      )}
    >
      <Icon aria-hidden="true" className="size-4" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
  return (
    <div
      role="radiogroup"
      aria-label="View"
      className="inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-1"
    >
      {item("folders", foldersLabel, foldersIcon)}
      {item("list", "List", List)}
    </div>
  )
}

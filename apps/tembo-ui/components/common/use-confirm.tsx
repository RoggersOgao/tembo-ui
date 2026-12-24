// components/common/use-confirm.tsx
"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"

export interface ConfirmOptions {
  title: string
  description: string
  /** What the button that goes ahead says, like "Revoke key". */
  action: string
  /** Red button, for something that takes access or data away. */
  destructive?: boolean
}

/**
 * Ask before doing something, in our own dialog instead of the browser's.
 *
 *   const [confirm, confirmDialog] = useConfirm();
 *   if (!(await confirm({ title, description, action }))) return;
 *
 * Render `confirmDialog` once in the component. `confirm` never changes, so it is safe in memoized columns.
 */
export function useConfirm() {
  const [open, setOpen] = useState(false)
  // Kept while the dialog closes, so its words do not vanish during the animation.
  const [options, setOptions] = useState<ConfirmOptions | null>(null)
  const answer = useRef<((ok: boolean) => void) | null>(null)

  const settle = useCallback((ok: boolean) => {
    answer.current?.(ok)
    answer.current = null
    setOpen(false)
  }, [])

  const confirm = useCallback((next: ConfirmOptions) => {
    answer.current?.(false)
    setOptions(next)
    setOpen(true)
    return new Promise<boolean>((resolve) => {
      answer.current = resolve
    })
  }, [])

  // Leaving the page is a no.
  useEffect(() => () => settle(false), [settle])

  const dialog = (
    <AlertDialog open={open} onOpenChange={(next) => !next && settle(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{options?.title}</AlertDialogTitle>
          <AlertDialogDescription>
            {options?.description}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant={options?.destructive ? "destructive" : "default"}
            onClick={() => settle(true)}
          >
            {options?.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )

  return [confirm, dialog] as const
}

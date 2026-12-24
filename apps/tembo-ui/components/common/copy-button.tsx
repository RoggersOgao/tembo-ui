"use client"

import { useEffect, useState, type ComponentProps } from "react"
import { Check, Copy } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { toast } from "@workspace/ui/components/toast"

export function CopyButton({
  text,
  label = "Copy",
  iconOnly,
  ...props
}: {
  text: string
  label?: string
  /** The label is then only read aloud. */ iconOnly?: boolean
} & Omit<ComponentProps<typeof Button>, "onClick" | "children">) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(t)
  }, [copied])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      toast.add({
        type: "error",
        title: "Could not copy",
        description: "Select the text and copy it yourself.",
      })
    }
  }
  return (
    <Button
      type="button"
      variant="outline"
      aria-label={iconOnly ? (copied ? "Copied" : label) : undefined}
      {...props}
      onClick={copy}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {!iconOnly && (copied ? "Copied" : label)}
    </Button>
  )
}

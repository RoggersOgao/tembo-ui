"use client"

import { createContext, useContext } from "react"
import { CopyButton } from "@/components/common/copy-button"
import { PLACEHOLDER } from "@/lib/docs/examples"

/** The coloured examples, and what to put in them in place of the placeholders. */
export interface CodeContext {
  highlighted: Record<string, string>
  endpoint: string
  region: string
  bucket: string
  api: string
}
export const CodeValues = createContext<CodeContext | null>(null)

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

export function CodeBlock({ file, code }: { file: string; code: string }) {
  const values = useContext(CodeValues)!
  const filled = (text: string, as: (value: string) => string = (v) => v) =>
    (["endpoint", "bucket", "api"] as const)
      .reduce(
        (t, name) => t.replaceAll(PLACEHOLDER[name], () => as(values[name])),
        text
      )
      .replaceAll(
        `TEMBO_REGION=${PLACEHOLDER.region}`,
        () => `TEMBO_REGION=${as(values.region)}`
      )

  return (
    <figure className="min-w-0 overflow-hidden rounded-lg border bg-card">
      <figcaption className="flex items-center justify-between gap-2 border-b bg-muted/50 py-1 pr-1 pl-3 font-mono text-xs text-muted-foreground">
        {file}
        <CopyButton text={filled(code)} variant="ghost" size="xs" />
      </figcaption>
      {/* Our own examples, coloured while building. The values put into them are escaped. */}
      <div
        className="code max-h-120 overflow-auto p-3 font-mono text-[13px] leading-relaxed"
        tabIndex={0}
        role="region"
        aria-label={`Code: ${file}`}
        dangerouslySetInnerHTML={{
          __html: filled(
            values.highlighted[code] ?? `<pre>${escape(code)}</pre>`,
            escape
          ),
        }}
      />
    </figure>
  )
}

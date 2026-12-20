// components/landing/steps.tsx
//
// "How it works": three cards, stepping down and up again, joined by moving dotted lines. As on the Intellisirn landing page.

import { Fragment } from "react"
import { Boxes, Check, FileText, KeyRound } from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"

import { DottedPath, row, Rows } from "./rows"

const STEPS = [
  {
    title: "Create a bucket.",
    text: "Sign up, then make a bucket for each thing you keep: photos, invoices, backups of your app.",
    art: (
      <Rows
        rows={[
          row(Boxes, "photos", "Your new bucket", "Ready", "good"),
          row(FileText, "Drop files on it", "Or a whole folder"),
        ]}
      />
    ),
  },
  {
    title: "Make an access key.",
    text: "One per script or app, with only what it needs. You see its secret once.",
    art: (
      <Rows
        rows={[
          row(
            KeyRound,
            "Website uploads",
            "Reads and writes files",
            "Created",
            "good"
          ),
          row(KeyRound, "Secret", "Shown once, so copy it"),
        ]}
      />
    ),
  },
  {
    title: "Point any S3 client at it.",
    text: "The AWS SDKs, rclone, the aws command: they all work with Tembo as they are.",
    art: (
      <div className="space-y-2 overflow-x-auto py-1 font-mono text-[13px] leading-6">
        <p className="whitespace-nowrap">
          <span className="text-muted-foreground select-none">$ </span>aws s3 cp
          ./photos s3://photos --recursive
        </p>
        {["Uploaded 128 files", "Ready to share"].map((done) => (
          <p
            key={done}
            className="flex items-center gap-2 text-muted-foreground"
          >
            <Check aria-hidden="true" className="text-success size-3.5" />{" "}
            {done}
          </p>
        ))}
      </div>
    ),
  },
]

export function Steps() {
  return (
    <ol className="flex flex-col lg:flex-row lg:items-start">
      {STEPS.map((s, i) => (
        <Fragment key={s.title}>
          <li
            className={cn(
              "flex min-w-0 flex-col rounded-3xl border border-border p-5 lg:flex-1 xl:p-7",
              i === 1 && "lg:mt-20"
            )}
          >
            <span className="font-mono text-xs text-muted-foreground">
              Step {i + 1}
            </span>
            <div className="mt-4 min-h-36 rounded-2xl border border-border bg-card p-3.5">
              {s.art}
            </div>
            <p className="mt-6 text-base leading-7 text-muted-foreground">
              <strong className="font-semibold text-foreground">
                {s.title}
              </strong>{" "}
              {s.text}
            </p>
          </li>
          {i < STEPS.length - 1 && (
            <li
              aria-hidden="true"
              className="shrink-0 self-center lg:self-start"
            >
              <svg
                viewBox="0 0 2 48"
                className="h-12 w-0.5 overflow-visible lg:hidden"
              >
                <DottedPath d="M1 0 V48" />
              </svg>
              {/* From the middle of one card's picture to the middle of the next, 5rem lower or higher. */}
              <svg
                viewBox="0 0 64 260"
                className="hidden h-[260px] w-12 overflow-visible lg:block xl:w-16"
                preserveAspectRatio="none"
              >
                <DottedPath
                  d={
                    i === 0
                      ? "M0 140 H12 Q32 140 32 160 V200 Q32 220 52 220 H64"
                      : "M0 220 H12 Q32 220 32 200 V160 Q32 140 52 140 H64"
                  }
                />
              </svg>
            </li>
          )}
        </Fragment>
      ))}
    </ol>
  )
}

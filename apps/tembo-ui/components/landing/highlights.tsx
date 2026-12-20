// components/landing/highlights.tsx
//
// Two cards with one big statement each, as on the Intellisirn landing page. Their colours are fixed: the same in light
// and dark mode. The second wears Tembo's green.

import Link from "next/link"
import {
  ArrowRight,
  Image as ImageIcon,
  Server,
  type LucideIcon,
} from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"

export function Highlights() {
  return (
    <div>
      <div className="relative">
        {/* the faint frame around the top left corner */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-3 rounded-[2rem] border border-muted-foreground/40 [mask-image:linear-gradient(to_bottom_right,black,transparent_45%)]"
        />
        <div className="relative grid gap-2 lg:grid-cols-3">
          <Statement
            icon={Server}
            name="Your own servers"
            detail="One command starts all of it"
            className="bg-[#f9f9f9] text-[#08090a] ring-1 ring-black/5 ring-inset lg:col-span-2"
            shape={<Circles />}
          >
            Your files stay on machines you run. Nobody else holds a copy.
          </Statement>
          <Statement
            icon={ImageIcon}
            name="Previews"
            detail="Pictures, videos, PDFs and text"
            className="bg-[#b6f23c] text-[#08090a]"
            shape={<Blocks />}
          >
            See what a folder holds before you open it.
          </Statement>
        </div>
      </div>
      <div className="mt-10 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 text-[15px] text-muted-foreground">
        <p>
          Also included:{" "}
          <strong className="font-medium text-foreground">
            an activity log, live server health and notifications
          </strong>{" "}
          for every bucket
        </p>
        <Link
          href="/signup"
          className="group flex items-center gap-2 rounded transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          Create an account
          <ArrowRight
            aria-hidden="true"
            className="size-4 transition-transform group-hover:translate-x-0.5"
          />
        </Link>
      </div>
    </div>
  )
}

function Statement(props: {
  icon: LucideIcon
  name: string
  detail: string
  className: string
  shape: React.ReactNode
  children: string
}) {
  const Icon = props.icon
  return (
    <article
      className={cn(
        "relative isolate flex min-h-80 flex-col justify-between gap-16 overflow-hidden rounded-3xl p-6 sm:p-8 lg:min-h-[30rem]",
        props.className
      )}
    >
      {props.shape}
      <h3 className="max-w-lg text-[1.75rem] leading-[1.15] font-medium tracking-[-0.03em] sm:text-4xl">
        {props.children}
      </h3>
      <div className="flex items-center gap-4">
        <Icon
          aria-hidden="true"
          className="size-9 shrink-0"
          strokeWidth={1.75}
        />
        <div className="border-l border-current/20 pl-4 text-[15px] leading-6">
          <p className="font-semibold">{props.name}</p>
          <p className="opacity-80">{props.detail}</p>
        </div>
      </div>
    </article>
  )
}

/** Circles within circles, running off the bottom right corner: the card's own colour, a shade deeper each time. */
function Circles() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 400 400"
      className="absolute -right-32 bottom-8 -z-10 size-64 sm:-right-16 sm:-bottom-28 sm:size-[26rem] lg:-right-10 lg:size-[34rem]"
    >
      <circle cx="200" cy="200" r="200" fill="#f4f5f5" />
      <circle cx="200" cy="200" r="150" fill="#eeefef" />
      <circle cx="200" cy="200" r="98" fill="#e7e9e9" />
    </svg>
  )
}

/** Blocks climbing to the right corner like steps, in lighter versions of the card's colour. */
function Blocks() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 300 300"
      className="absolute right-0 bottom-0 -z-10 size-56 sm:size-72 lg:size-80"
    >
      <rect x="200" y="0" width="100" height="100" fill="#d6f88f" />
      <rect x="200" y="100" width="100" height="100" fill="#cbf673" />
      <rect x="100" y="100" width="100" height="100" fill="#c1f45c" />
      <rect x="200" y="200" width="100" height="100" fill="#bcf34c" />
    </svg>
  )
}

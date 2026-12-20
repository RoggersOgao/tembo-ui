// components/landing/card-fan.tsx
//
// The landing page's stacks (the same as the Intellisirn landing page's): bordered cards fanned out behind one another to the left, fading as they recede and toward
// the bottom. Pressing a card behind, or "next" on the front one, brings another forward.

"use client"

import { useState, type ReactNode } from "react"
import { ChevronRight } from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"

/** How far each card behind leans to the left of the one in front, in degrees. */
const TILT = 4
/** How strongly each card shows, front to back. */
const FADE = [1, 0.85, 0.55]

export interface FanCard {
  name: string
  content: ReactNode
}

interface Props {
  label: string
  cards: readonly FanCard[]
  /** File names rather than titles. */
  code?: boolean
  /** Lays the cards down in perspective, floating in layers above one another. Otherwise they stand, fanned out. */
  flat?: boolean
  /** Sets the height. */
  className: string
}

/**
 * Cards lying down: around them, the perspective and the fades. Into the bottom right corner, out before the caption that
 * lies over the bottom, and softly at the sides.
 */
const LYING =
  "[perspective:3200px] [mask-composite:intersect] [mask-image:linear-gradient(to_bottom_right,black_55%,transparent_85%),linear-gradient(black_46%,transparent_74%),linear-gradient(to_right,transparent,black_8%,black_80%,transparent)] sm:[mask-image:linear-gradient(to_bottom_right,black_55%,transparent_85%),linear-gradient(black_60%,transparent_86%),linear-gradient(to_right,transparent,black_8%,black_80%,transparent)]"
/** The plane they lie on. */
const PLANE =
  "origin-center [transform:rotateX(42deg)_rotateZ(-20deg)] transform-3d"
/** One of them. */
const LYING_CARD =
  "shadow-[-14px_18px_30px_rgb(0_0_0/0.16)] dark:border-[#34373d] dark:bg-[#17181b] dark:shadow-[-14px_18px_34px_rgb(0_0_0/0.7)]"
/** Each card behind is a layer lower and `step` percent further to the left. All float above the plane: one below could not be pressed. */
const lying = (depth: number, count: number, step: number) =>
  `translate3d(${depth * -step}%, ${depth * -7}%, ${(count - depth) * 30}px)`

/** A stack that keeps its own place. */
export function CardFan(props: Props) {
  const [front, setFront] = useState(0)
  return <ControlledCardFan {...props} front={front} onFront={setFront} />
}

export function ControlledCardFan({
  label,
  cards,
  code,
  flat,
  className,
  front,
  onFront,
}: Props & { front: number; onFront: (i: number) => void }) {
  return (
    // Reaches out to the borders of the p-5 xl:p-7 box it is in, so shadows and tilted corners fade instead of being cut.
    <div
      role="group"
      aria-label={label}
      className={cn(
        "-mx-5 -mt-5 flex flex-col px-5 pt-5 xl:-mx-7 xl:-mt-7 xl:px-7 xl:pt-7",
        flat
          ? LYING
          : "[mask-image:linear-gradient(black_55%,transparent),linear-gradient(to_right,transparent,black_9%)] [mask-composite:intersect]",
        className
      )}
    >
      <div className={cn("relative flex-1", flat && PLANE)}>
        {cards.map((c, i) => {
          const depth = (i - front + cards.length) % cards.length
          const isFront = depth === 0
          const next = (i + 1) % cards.length
          return (
            <div
              key={c.name}
              className={cn(
                "absolute overflow-hidden rounded-2xl border border-border bg-card transition-all duration-300 ease-out hover:opacity-100! motion-reduce:transition-none",
                flat
                  ? cn(
                      "top-[14%] -right-[8%] left-[34%] flex h-[25rem] flex-col sm:-right-[6%] sm:left-[36%] sm:h-[30rem]",
                      LYING_CARD
                    )
                  : "top-6 right-1 bottom-0 left-7"
              )}
              style={{
                transform: flat
                  ? lying(depth, cards.length, 27)
                  : `translateX(${depth * -4}px) rotate(${depth * -TILT}deg)`,
                zIndex: cards.length - depth,
                opacity: flat ? 1 : FADE[depth],
              }}
            >
              {(isFront || flat) && (
                <div
                  inert={!isFront}
                  className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border pr-1.5 pl-3.5"
                >
                  <span
                    className={cn(
                      "truncate",
                      code ? "font-mono text-xs xl:text-[13px]" : "text-sm"
                    )}
                  >
                    {c.name}
                  </span>
                  <button
                    type="button"
                    aria-label={`Next: ${cards[next]!.name}`}
                    title={cards[next]!.name}
                    onClick={() => onFront(next)}
                    className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ChevronRight aria-hidden="true" className="size-3.5" />
                  </button>
                </div>
              )}
              {/* Long lines of code fade out at the edge, and scroll. */}
              {(isFront || flat) && (
                <div
                  inert={!isFront}
                  className={cn(
                    "animate-in p-3.5 duration-300 fade-in motion-reduce:animate-none",
                    flat &&
                      "min-h-0 flex-1 [&>ul]:flex [&>ul]:h-full [&>ul]:flex-col [&>ul>li]:flex-1",
                    flat && !code && "sm:[zoom:1.14] sm:px-5",
                    code &&
                      "[scrollbar-width:none] overflow-x-auto [mask-image:linear-gradient(to_right,black_88%,transparent)]"
                  )}
                >
                  {c.content}
                </div>
              )}
              {!isFront && (
                <button
                  type="button"
                  aria-label={c.name}
                  title={c.name}
                  onClick={() => onFront(i)}
                  // A veil in the page's color, so what is behind recedes without the cards showing through one another.
                  style={
                    flat
                      ? ({ "--veil": `${depth * 28}%` } as React.CSSProperties)
                      : undefined
                  }
                  className={cn(
                    "absolute inset-0 rounded-2xl transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    flat
                      ? "bg-[color-mix(in_srgb,var(--page)_var(--veil),transparent)] hover:bg-transparent"
                      : "hover:bg-accent"
                  )}
                />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

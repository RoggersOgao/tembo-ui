"use client"

// A circular progress ring whose filled part is a wave that travels while work is moving, as in Google's Material 3
// expressive indicators. It flattens into a plain arc when nothing moves (paused, done), and keeps still for people who
// ask for less motion.

import { useEffect, useRef, useState, type ReactNode } from "react"
import { cn } from "@workspace/ui/lib/utils"

const STEP = Math.PI / 90 // 2° per point
const GAP = 0.32 // radians between the filled part and the track, at each end

function wavyArc(
  c: number,
  r: number,
  amp: number,
  waves: number,
  sweep: number,
  phase: number
): string {
  if (sweep <= 0) return ""
  let d = ""
  for (let t = 0; ; t = Math.min(t + STEP, sweep)) {
    const radius = r + amp * Math.sin(waves * t + phase)
    const a = t - Math.PI / 2
    d += `${d ? "L" : "M"}${(c + radius * Math.cos(a)).toFixed(2)} ${(c + radius * Math.sin(a)).toFixed(2)}`
    if (t >= sweep) return d
  }
}

function arc(c: number, r: number, from: number, to: number): string {
  if (to - from <= 0.01) return ""
  const p = (t: number) =>
    `${(c + r * Math.cos(t - Math.PI / 2)).toFixed(2)} ${(c + r * Math.sin(t - Math.PI / 2)).toFixed(2)}`
  return `M${p(from)} A${r} ${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${p(to)}`
}

export function WavyProgress({
  value,
  moving,
  size = 32,
  label,
  className,
  indeterminate = false,
  children,
}: {
  /** 0 to 100. */
  value: number
  /** Whether work is going on: the wave travels, and stays a wave. */
  moving: boolean
  size?: number
  label?: string
  className?: string
  /** No end known yet: a part of the ring travels round and round. */
  indeterminate?: boolean
  /** Shown in the middle: an icon. */
  children?: ReactNode
}) {
  const [phase, setPhase] = useState(0)
  const frame = useRef(0)
  useEffect(() => {
    if (
      !moving ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return
    const start = performance.now()
    const tick = (now: number) => {
      setPhase(-((now - start) / 1400) * Math.PI * 2)
      frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame.current)
  }, [moving])

  // Small rings need a thicker line and fewer, deeper waves to read as waves at all
  const small = size < 48
  const stroke = small ? Math.max(2.5, size / 10) : size / 14
  const waves = small ? 7 : 11
  const depth = small ? Math.max(1.1, size / 28) : size / 44
  const c = size / 2
  const amp = moving ? depth : 0
  const r = c - stroke / 2 - depth
  const share = indeterminate ? 0.3 : Math.min(1, Math.max(0, value / 100))
  const sweep = share * Math.PI * 2
  const full = share >= 0.999
  // The track: the rest of the circle, with a gap on each side of the filled part
  const track = full
    ? ""
    : sweep > 0
      ? arc(c, r, sweep + GAP, Math.PI * 2 - GAP)
      : arc(c, r, 0, Math.PI * 2 - 0.001)

  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(value)}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center",
        className
      )}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        aria-hidden="true"
        className={cn(
          "absolute inset-0",
          indeterminate &&
            "animate-spin [animation-duration:1.4s] motion-reduce:animate-none"
        )}
      >
        {track && (
          <path
            d={track}
            fill="none"
            strokeWidth={stroke}
            strokeLinecap="round"
            className="stroke-muted-foreground/20"
          />
        )}
        {sweep > 0 && (
          <path
            d={wavyArc(c, r, amp, waves, sweep, phase)}
            fill="none"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-primary"
          />
        )}
      </svg>
      {children}
    </span>
  )
}

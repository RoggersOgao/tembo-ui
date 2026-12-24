"use client"

// The little drawings on the sheets of a folder. Shared, so a project and a flow read as one family.
import type { ReactNode } from "react"

const STROKE = "#6366f1" // indigo
const GUIDE = "#94a3b8" // slate

/** A Bézier curve through three anchor points, with the handles a pen tool shows. */
export const PenArt = (
  <svg viewBox="0 0 80 44" className="mt-2 w-full" aria-hidden="true">
    <path
      d="M6 34 C 22 4, 38 4, 52 24 S 70 36, 74 10"
      fill="none"
      stroke={STROKE}
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <path
      d="M6 34 L22 12 M52 24 L40 10 M52 24 L64 38"
      stroke={GUIDE}
      strokeWidth="0.8"
    />
    {[
      [6, 34],
      [52, 24],
      [74, 10],
    ].map(([x, y]) => (
      <rect
        key={`${x}${y}`}
        x={x! - 2.5}
        y={y! - 2.5}
        width="5"
        height="5"
        fill="white"
        stroke={STROKE}
        strokeWidth="1.2"
      />
    ))}
    {[
      [22, 12],
      [40, 10],
      [64, 38],
    ].map(([x, y]) => (
      <circle key={`${x}${y}`} cx={x} cy={y} r="1.8" fill={GUIDE} />
    ))}
  </svg>
)

/** Three steps joined by arrows, one branching: the shape of a flow. */
export const NodesArt = (
  <svg viewBox="0 0 80 44" className="mt-2 w-full" aria-hidden="true">
    <path
      d="M18 14 H34 M50 14 H62 M42 20 V32"
      stroke={GUIDE}
      strokeWidth="1.2"
      fill="none"
    />
    <path
      d="M60 11 l4 3 -4 3 M39 29 l3 4 3 -4"
      stroke={GUIDE}
      strokeWidth="1.2"
      fill="none"
    />
    <rect
      x="4"
      y="8"
      width="16"
      height="12"
      rx="3"
      fill="white"
      stroke={STROKE}
      strokeWidth="1.4"
    />
    <rect
      x="34"
      y="8"
      width="16"
      height="12"
      rx="3"
      fill="white"
      stroke={STROKE}
      strokeWidth="1.4"
    />
    <rect x="62" y="8" width="14" height="12" rx="3" fill={STROKE} />
    <rect
      x="34"
      y="32"
      width="16"
      height="10"
      rx="3"
      fill="white"
      stroke="#f59e0b"
      strokeWidth="1.4"
    />
  </svg>
)

/** A dashed selection box around a shape, with its corner handles and a pointer. */
export const SelectArt = (
  <svg viewBox="0 0 80 44" className="mt-2 w-full" aria-hidden="true">
    <rect
      x="14"
      y="8"
      width="44"
      height="28"
      rx="3"
      fill="none"
      stroke={STROKE}
      strokeWidth="1"
      strokeDasharray="3 2"
    />
    <circle
      cx="36"
      cy="22"
      r="9"
      fill="#e0e7ff"
      stroke={STROKE}
      strokeWidth="1.4"
    />
    {[
      [14, 8],
      [58, 8],
      [14, 36],
      [58, 36],
    ].map(([x, y]) => (
      <rect
        key={`${x}${y}`}
        x={x! - 2}
        y={y! - 2}
        width="4"
        height="4"
        fill="white"
        stroke={STROKE}
        strokeWidth="1"
      />
    ))}
    <path d="M56 26 l0 12 3-3 3 6 2-1 -3-6 4 0z" fill="#0f172a" />
  </svg>
)

/** Colour swatches and a tone slider: branding. */
export const PaletteArt: ReactNode = (
  <svg viewBox="0 0 80 44" className="mt-2 w-full" aria-hidden="true">
    {["#6366f1", "#10b981", "#f59e0b", "#f43f5e", "#0ea5e9"].map((c, i) => (
      <circle key={c} cx={10 + i * 15} cy="13" r="6" fill={c} />
    ))}
    <rect x="4" y="28" width="72" height="4" rx="2" fill="#e2e8f0" />
    <rect x="4" y="28" width="46" height="4" rx="2" fill={STROKE} />
    <circle
      cx="50"
      cy="30"
      r="4.5"
      fill="white"
      stroke={STROKE}
      strokeWidth="1.4"
    />
    <rect x="4" y="37" width="30" height="3" rx="1.5" fill="#e2e8f0" />
  </svg>
)

/** A key beside a masked secret: API keys. */
export const KeyArt: ReactNode = (
  <svg viewBox="0 0 80 44" className="mt-2 w-full" aria-hidden="true">
    <circle
      cx="16"
      cy="16"
      r="8"
      fill="none"
      stroke={STROKE}
      strokeWidth="1.8"
    />
    <circle cx="16" cy="16" r="2.5" fill={STROKE} />
    <path
      d="M24 16 H48 M40 16 v7 M47 16 v5"
      stroke={STROKE}
      strokeWidth="1.8"
      strokeLinecap="round"
      fill="none"
    />
    <rect
      x="4"
      y="31"
      width="72"
      height="9"
      rx="3"
      fill="white"
      stroke="#cbd5e1"
      strokeWidth="1"
    />
    {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
      <circle key={i} cx={11 + i * 5.5} cy="35.5" r="1.5" fill={GUIDE} />
    ))}
  </svg>
)

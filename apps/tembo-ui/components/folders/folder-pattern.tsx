"use client"

// The pattern on a folder's front: the generated artwork from the glass folder, painted once per recipe over a few
// frames and shared between folders that use the same one. It fades in when ready.

import { useEffect, useRef, useState } from "react"

import { ART_PRESETS, createArtJob, type ArtPreset } from "./glass-folder-cards"

const W = 280
const H = 200

const painted = new Map<string, Promise<HTMLCanvasElement>>()

function paint(art: ArtPreset, seed: number): Promise<HTMLCanvasElement> {
  const key = `${art}:${seed}`
  let p = painted.get(key)
  if (!p) {
    p = new Promise((resolve) => {
      const job = createArtJob(W, H, ART_PRESETS[art], seed)
      const tick = () => {
        const until = performance.now() + 6
        while (performance.now() < until) {
          if (job.step(4)) {
            const c = document.createElement("canvas")
            c.width = W
            c.height = H
            c.getContext("2d")?.putImageData(
              new ImageData(job.pixels as Uint8ClampedArray<ArrayBuffer>, W, H),
              0,
              0
            )
            resolve(c)
            return
          }
        }
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    painted.set(key, p)
  }
  return p
}

export function FolderPattern({
  art,
  seed,
  className,
}: {
  art: ArtPreset
  seed: number
  className?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  // Which artwork is on the canvas: shown once it is the one asked for
  const [painted, setPainted] = useState<string | null>(null)
  const ready = painted === `${art}:${seed}`

  useEffect(() => {
    // No canvas to paint on (tests, very old browsers): the folder is just plain.
    if (
      typeof ImageData === "undefined" ||
      typeof requestAnimationFrame === "undefined"
    )
      return
    let live = true
    void paint(art, seed).then((src) => {
      const c = ref.current
      if (!live || !c) return
      c.width = src.width
      c.height = src.height
      c.getContext("2d")?.drawImage(src, 0, 0)
      setPainted(`${art}:${seed}`)
    })
    return () => {
      live = false
    }
  }, [art, seed])

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      data-testid="folder-pattern"
      data-ready={ready || undefined}
      className={className}
      style={{ opacity: ready ? 1 : 0, transition: "opacity 700ms ease" }}
    />
  )
}

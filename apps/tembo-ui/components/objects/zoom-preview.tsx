"use client"

import { useEffect, useRef, useState } from "react"
import type OpenSeadragon from "openseadragon"
import { useZoom } from "@/hooks/use-objects"

/** Pictures this large are shown as Deep Zoom tiles; smaller ones load whole faster than their tiles would. */
export const ZOOM_FROM_BYTES = 2 * 1024 * 1024

/** Animated and vector pictures lose what they are as tiles. */
export const zoomable = (contentType: string, size: number) =>
  size >= ZOOM_FROM_BYTES && !/^image\/(gif|svg\+xml)$/i.test(contentType)

/**
 * A large picture, zoomed and panned by loading only the tiles in view. Until the tiles are there, and if the engine
 * cannot make them, the picture itself is shown.
 */
export function ZoomPreview({
  bucketId,
  objectKey,
  etag,
  src,
}: {
  bucketId: string
  objectKey: string
  etag: string
  src: string
}) {
  const zoom = useZoom(bucketId, objectKey, etag, true)
  const box = useRef<HTMLDivElement>(null)
  const viewer = useRef<OpenSeadragon.Viewer | null>(null)
  const [shown, setShown] = useState(false)
  const [failed, setFailed] = useState(false)
  const dzi = zoom.data?.dzi ?? null

  useEffect(() => {
    if (!dzi || !box.current) return
    let gone = false
    const element = box.current
    void import("openseadragon").then(({ default: OSD }) => {
      if (gone) return
      const before = viewer.current
      // A renewed address opens the same picture: keep the place the viewer was at
      const at = before
        ? {
            zoom: before.viewport.getZoom(),
            center: before.viewport.getCenter(),
          }
        : null
      before?.destroy()
      const next = OSD({
        element,
        tileSources: dzi,
        // Its zoom buttons are images it would fetch from a folder this app does not have; scroll, pinch and
        // double-click zoom, and the map in the corner moves
        showNavigationControl: false,
        showNavigator: true,
        navigatorPosition: "BOTTOM_RIGHT",
        visibilityRatio: 1,
        minZoomImageRatio: 0.8,
        maxZoomPixelRatio: 2,
        gestureSettingsMouse: { clickToZoom: false, dblClickToZoom: true },
        crossOriginPolicy: "Anonymous",
      })
      next.addOnceHandler("open", () => {
        if (at) {
          next.viewport.zoomTo(at.zoom, undefined, true)
          next.viewport.panTo(at.center, true)
        }
        setShown(true)
      })
      next.addOnceHandler("open-failed", () => setFailed(true))
      viewer.current = next
    })
    return () => {
      gone = true
    }
  }, [dzi])

  useEffect(
    () => () => {
      viewer.current?.destroy()
      viewer.current = null
    },
    []
  )

  const fallback = failed || zoom.isError || zoom.data === null
  return (
    <div className="absolute inset-0 p-4">
      {!fallback && (
        <div
          ref={box}
          className="size-full"
          aria-label="Zoomable picture: scroll or pinch to zoom, drag to move"
          style={{ visibility: shown ? "visible" : "hidden" }}
        />
      )}
      {(!shown || fallback) && (
        // Private and any size: the image optimizer can neither read nor help it
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          className="absolute inset-0 size-full object-contain p-4"
        />
      )}
    </div>
  )
}

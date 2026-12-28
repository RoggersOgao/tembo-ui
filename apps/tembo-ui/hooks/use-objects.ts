"use client"

import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { storageApi } from "@/lib/api/storage.api"
import { bucketKeys, objectKeys, overviewKeys } from "@/lib/query-keys"

/** What is in one folder, a thousand entries at a time. */
export const useObjects = (bucketId: string, prefix: string) =>
  useInfiniteQuery({
    queryKey: objectKeys.list(bucketId, prefix),
    queryFn: ({ pageParam, signal }) =>
      storageApi.objects(bucketId, { prefix, after: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next ?? undefined,
  })

export const useObjectDetails = (bucketId: string, key: string | null) =>
  useQuery({
    queryKey: objectKeys.detail(bucketId, key ?? ""),
    queryFn: ({ signal }) => storageApi.details(bucketId, key!, signal),
    enabled: !!key,
  })

/**
 * A video's stream: asked again every few seconds while it is being made, and again before its address expires, so
 * a viewer left open keeps playing.
 */
export const useStream = (bucketId: string, key: string, enabled: boolean) =>
  useQuery({
    queryKey: objectKeys.stream(bucketId, key),
    queryFn: ({ signal }) => storageApi.stream(bucketId, key, signal),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: (query) => {
      const stream = query.state.data
      if (stream?.state === "queued" || stream?.state === "encoding")
        return 4000
      if (stream?.state === "ready" && stream.expiresAt)
        return Math.max(
          60_000,
          Date.parse(stream.expiresAt) - Date.now() - 10 * 60_000
        )
      return false
    },
  })

/**
 * A picture's Deep Zoom address, for this version of it (by ETag), asked again ten minutes before it expires so a
 * viewer left open keeps loading tiles.
 */
/** What a video is (its length, for its tile), once per version: it never changes, so it is never asked again. */
export const useMedia = (
  bucketId: string,
  key: string,
  etag: string,
  enabled: boolean
) =>
  useQuery({
    queryKey: objectKeys.media(bucketId, key, etag),
    queryFn: ({ signal }) => storageApi.media(bucketId, key, etag, signal),
    enabled,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: 1,
    refetchOnWindowFocus: false,
  })

export const useZoom = (
  bucketId: string,
  key: string,
  etag: string,
  enabled: boolean
) =>
  useQuery({
    queryKey: objectKeys.zoom(bucketId, key, etag),
    queryFn: ({ signal }) => storageApi.zoom(bucketId, key, signal),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: (query) => {
      const zoom = query.state.data
      return zoom
        ? Math.max(
            60_000,
            Date.parse(zoom.expiresAt) - Date.now() - 10 * 60_000
          )
        : false
    },
  })

export const useVersions = (bucketId: string, key: string, enabled: boolean) =>
  useQuery({
    queryKey: objectKeys.versions(bucketId, key),
    queryFn: ({ signal }) => storageApi.versions(bucketId, key, signal),
    enabled,
  })

/** Files that were deleted and can be brought back. */
export const useDeletedFiles = (bucketId: string) =>
  useInfiniteQuery({
    queryKey: objectKeys.deleted(bucketId),
    queryFn: ({ pageParam, signal }) =>
      storageApi.deleted(bucketId, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next ?? undefined,
  })

const TEXT_BYTES = 100 * 1024
/** The beginning of a text file, for the preview. */
/**
 * An office document as a PDF, from the server. The first time it is converted, which can take a few seconds; it is
 * kept as a Blob so the page can show it and say when it could not be made.
 */
export const useDocumentPdf = (
  bucketId: string,
  key: string,
  etag: string,
  enabled: boolean
) =>
  useQuery({
    queryKey: [...objectKeys.text(bucketId, key), "pdf", etag],
    enabled,
    retry: false,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const response = await fetch(
        storageApi.documentUrl(bucketId, key, etag),
        {
          signal,
        }
      )
      if (!response.ok) throw new Error("This document could not be shown")
      return response.blob()
    },
  })

export const useObjectText = (
  bucketId: string,
  key: string,
  enabled: boolean
) =>
  useQuery({
    queryKey: objectKeys.text(bucketId, key),
    enabled,
    queryFn: async ({ signal }) => {
      const response = await fetch(
        storageApi.contentUrl(bucketId, key, { preview: true }),
        { signal, headers: { Range: `bytes=0-${TEXT_BYTES - 1}` } }
      )
      if (!response.ok) throw new Error("The preview could not be loaded")
      return response.text()
    },
  })

function useObjectChange<I, O>(
  bucketId: string,
  mutationFn: (input: I) => Promise<O>
) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: objectKeys.bucket(bucketId) })
      void client.invalidateQueries({ queryKey: bucketKeys.all })
      void client.invalidateQueries({ queryKey: overviewKeys.all })
    },
  })
}
export const useCreateFolder = (bucketId: string) =>
  useObjectChange(bucketId, (path: string) =>
    storageApi.createFolder(bucketId, path)
  )
export const useDeleteObjects = (bucketId: string) =>
  useObjectChange(bucketId, (input: { keys: string[]; folders: string[] }) =>
    storageApi.deleteObjects(bucketId, input)
  )

export const useMoveObjects = (bucketId: string) =>
  useObjectChange(
    bucketId,
    (input: { keys: string[]; folders: string[]; to: string }) =>
      storageApi.move(bucketId, input)
  )
export const useRenameFolder = (bucketId: string) =>
  useObjectChange(bucketId, (input: { folder: string; name: string }) =>
    storageApi.renameFolder(bucketId, input)
  )

export const useRestoreVersion = (bucketId: string) =>
  useObjectChange(bucketId, (input: { key: string; versionId: string }) =>
    storageApi.restore(bucketId, input)
  )
export const useEmptyDeleted = (bucketId: string) =>
  useObjectChange(bucketId, () => storageApi.emptyDeleted(bucketId))
export const usePurgeVersions = (bucketId: string) =>
  useObjectChange(bucketId, (input: { key: string; versionId?: string }) =>
    storageApi.purge(bucketId, input)
  )

export const useShareObject = (bucketId: string) =>
  useMutation({
    mutationFn: (input: { key: string; expiresIn: number }) =>
      storageApi.share(bucketId, input.key, input.expiresIn),
  })

/**
 * Saves a file. The browser downloads it by itself, with no chance to renew a session on the way, so the file is asked
 * about first: that renews the session if needed, and a file that is gone is an error here and not a saved error page.
 */
export async function downloadObject(
  bucketId: string,
  key: string,
  versionId?: string
): Promise<void> {
  await (versionId
    ? storageApi.versions(bucketId, key)
    : storageApi.details(bucketId, key))
  const link = document.createElement("a")
  link.href = storageApi.contentUrl(bucketId, key, { versionId })
  link.download = ""
  link.click()
}

export const useSetStorageClass = (bucketId: string) =>
  useObjectChange(bucketId, (input: { key: string; storageClass: string }) =>
    storageApi.setStorageClass(bucketId, input)
  )
export const useUnarchive = (bucketId: string) =>
  useObjectChange(bucketId, (input: { key: string; days: number }) =>
    storageApi.unarchive(bucketId, input)
  )
export const useRenameObject = (bucketId: string) =>
  useObjectChange(bucketId, (input: { key: string; to: string }) =>
    storageApi.rename(bucketId, input)
  )

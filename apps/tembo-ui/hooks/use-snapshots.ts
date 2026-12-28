"use client"

import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { ApiError, errorFrom, renewSession } from "@/lib/api/client"
import { snapshotsApi } from "@/lib/api/snapshots.api"
import { bucketKeys, objectKeys, snapshotKeys } from "@/lib/query-keys"

export const useSnapshots = (bucketId: string) =>
  useQuery({
    queryKey: snapshotKeys.overview(bucketId),
    queryFn: ({ signal }) => snapshotsApi.overview(bucketId, signal),
  })

/** One folder as a snapshot has it, a thousand entries at a time. */
export const useSnapshotFiles = (
  bucketId: string,
  snapshotId: string,
  prefix: string
) =>
  useInfiniteQuery({
    queryKey: snapshotKeys.files(bucketId, snapshotId, prefix),
    queryFn: ({ pageParam, signal }) =>
      snapshotsApi.files(
        bucketId,
        snapshotId,
        { prefix, after: pageParam },
        signal
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next ?? undefined,
    // A snapshot never changes
    staleTime: Infinity,
  })

/** Restores from or into the bucket; asked again every 2 seconds while one runs, to show its progress. */
export const useSnapshotRestores = (bucketId: string) => {
  const client = useQueryClient()
  return useQuery({
    queryKey: snapshotKeys.restores(bucketId),
    queryFn: async ({ signal }) => {
      const before = client.getQueryData<
        Awaited<ReturnType<typeof snapshotsApi.restores>>
      >(snapshotKeys.restores(bucketId))
      const now = await snapshotsApi.restores(bucketId, signal)
      // One just finished: the files it put back are shown
      const finished = now.filter(
        (r) =>
          r.state !== "running" &&
          before?.some((b) => b.id === r.id && b.state === "running")
      )
      for (const r of finished) {
        if (r.into.id) {
          void client.invalidateQueries({
            queryKey: objectKeys.bucket(r.into.id),
          })
          void client.invalidateQueries({
            queryKey: bucketKeys.detail(r.into.id),
          })
        }
        void client.invalidateQueries({
          queryKey: snapshotKeys.overview(bucketId),
        })
      }
      return now
    },
    refetchInterval: (query) =>
      query.state.data?.some((r) => r.state === "running") ? 2_000 : false,
  })
}

const useSnapshotChange = <I, O>(
  bucketId: string,
  run: (input: I) => Promise<O>
) => {
  const client = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: () =>
      void client.invalidateQueries({
        queryKey: snapshotKeys.overview(bucketId),
      }),
  })
}

export const useTakeSnapshot = (bucketId: string) =>
  useSnapshotChange(
    bucketId,
    (input: { name?: string; prefix?: string; expiresInDays?: number }) =>
      snapshotsApi.create(bucketId, input)
  )

export const useDeleteSnapshot = (bucketId: string) =>
  useSnapshotChange(bucketId, (snapshotId: string) =>
    snapshotsApi.remove(bucketId, snapshotId)
  )

export const useSetSnapshotSchedule = (bucketId: string) =>
  useSnapshotChange(
    bucketId,
    (input: {
      everySecs: number
      keep: number
      prefix?: string
      expiresInDays?: number | null
    }) => snapshotsApi.setSchedule(bucketId, input)
  )

export const useRemoveSnapshotSchedule = (bucketId: string) =>
  useSnapshotChange(bucketId, () => snapshotsApi.removeSchedule(bucketId))

export function useRestoreSnapshot(bucketId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({
      snapshotId,
      ...input
    }: {
      snapshotId: string
      key?: string
      prefix?: string
      targetBucketId?: string
      deleteExtra?: boolean
    }) => snapshotsApi.restore(bucketId, snapshotId, input),
    onSuccess: (_, input) => {
      const into = input.targetBucketId ?? bucketId
      void client.invalidateQueries({
        queryKey: snapshotKeys.restores(bucketId),
      })
      void client.invalidateQueries({ queryKey: objectKeys.bucket(into) })
      void client.invalidateQueries({ queryKey: bucketKeys.detail(into) })
    },
  })
}

export function useCancelRestore(bucketId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (restoreId: string) =>
      snapshotsApi.cancelRestore(bucketId, restoreId),
    onSuccess: () =>
      void client.invalidateQueries({
        queryKey: snapshotKeys.restores(bucketId),
      }),
  })
}

/**
 * Downloads a file as a snapshot has it. Its first byte is asked for first, so a refusal is told in the page
 * instead of opening as a page of its own.
 */
export async function downloadSnapshotFile(
  bucketId: string,
  snapshotId: string,
  key: string
): Promise<void> {
  const url = snapshotsApi.contentUrl(bucketId, snapshotId, key)
  const probe = () => fetch(url, { headers: { Range: "bytes=0-0" } })
  let answer = await probe().catch(() => null)
  if (answer?.status === 401 && (await renewSession())) answer = await probe()
  if (!answer)
    throw new ApiError(
      "You seem to be offline. Check your connection and try again.",
      0
    )
  // An empty file has no first byte: that is no reason to stop
  if (!answer.ok && answer.status !== 400)
    throw errorFrom(answer.status, await answer.json().catch(() => null))
  void answer.body?.cancel()
  const link = document.createElement("a")
  link.href = url
  link.download = ""
  link.click()
}

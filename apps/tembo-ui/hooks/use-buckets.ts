"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  storageApi,
  type Bucket,
  type SettingsChange,
} from "@/lib/api/storage.api"
import {
  bucketKeys,
  objectKeys,
  overviewKeys,
  serverKeys,
} from "@/lib/query-keys"

export const useOverview = () =>
  useQuery({
    queryKey: overviewKeys.all,
    queryFn: ({ signal }) => storageApi.overview(signal),
  })
export const useBuckets = () =>
  useQuery({
    queryKey: bucketKeys.list(),
    queryFn: ({ signal }) => storageApi.buckets(signal),
  })

export function useBucket(id: string) {
  const client = useQueryClient()
  return useQuery<Bucket>({
    queryKey: bucketKeys.detail(id),
    queryFn: ({ signal }) => storageApi.bucket(id, signal),
    // Coming from the list, the page has its figures at once
    placeholderData: () =>
      client
        .getQueryData<Bucket[]>(bucketKeys.list())
        ?.find((b) => b.id === id),
  })
}

/** After any change to buckets, what shows them is read again. */
function useBucketChange<I, O>(mutationFn: (input: I) => Promise<O>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: bucketKeys.all })
      void client.invalidateQueries({ queryKey: overviewKeys.all })
    },
  })
}

export const useCreateBucket = () => useBucketChange(storageApi.createBucket)
export const useUpdateBucket = (id: string) =>
  useBucketChange((input: { maxSizeGb?: number; objectLimit?: number }) =>
    storageApi.updateBucket(id, input)
  )
/**
 * What a bucket's folder, or a folder in it (`prefix`), shows: its newest files that have a picture and what it holds.
 * Asked again only when the bucket changes.
 */
export const useBucketPreviews = (
  id: string,
  changedAt: string,
  enabled = true,
  prefix = ""
) =>
  useQuery({
    queryKey: [...bucketKeys.previews(id, prefix), changedAt],
    queryFn: ({ signal }) => storageApi.previews(id, prefix, signal),
    enabled,
    staleTime: Infinity,
  })
export const useBucketSettings = (id: string) =>
  useQuery({
    queryKey: bucketKeys.settings(id),
    queryFn: ({ signal }) => storageApi.settings(id, signal),
  })
export function useChangeBucketSettings(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: SettingsChange) => storageApi.changeSettings(id, input),
    onSuccess: (settings) => {
      client.setQueryData(bucketKeys.settings(id), settings)
      // Whether a file is public is part of its details
      void client.invalidateQueries({ queryKey: objectKeys.bucket(id) })
    },
  })
}
export const useEmptyBucket = () => useBucketChange(storageApi.emptyBucket)

export function useDeleteBucket() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: storageApi.deleteBucket,
    onSuccess: ({ id }) => {
      // Not "invalidate": its own page may still be open and would ask for a bucket that is gone
      client.setQueryData<Bucket[]>(bucketKeys.list(), (list) =>
        list?.filter((b) => b.id !== id)
      )
      client.removeQueries({ queryKey: objectKeys.bucket(id) })
      void client.invalidateQueries({ queryKey: overviewKeys.all })
    },
  })
}

export const useKmsKeys = () =>
  useQuery({
    queryKey: serverKeys.kms,
    queryFn: ({ signal }) => storageApi.kmsKeys(signal),
  })
/** Live: asked again every 5 seconds while the page is open. */
export const useServerHealth = () =>
  useQuery({
    queryKey: serverKeys.health,
    queryFn: ({ signal }) => storageApi.serverHealth(signal),
    refetchInterval: 5_000,
  })
export const useStartIntegrityCheck = () =>
  useServerChange(serverKeys.health, () => storageApi.startIntegrityCheck())
export const useRemotes = () =>
  useQuery({
    queryKey: serverKeys.remotes,
    queryFn: ({ signal }) => storageApi.remotes(signal),
  })

function useServerChange<I, O>(
  key: readonly string[],
  mutationFn: (input: I) => Promise<O>
) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => void client.invalidateQueries({ queryKey: key }),
  })
}
export const useCreateKmsKey = () =>
  useServerChange(serverKeys.kms, storageApi.createKmsKey)
export const useEnableKmsKey = () =>
  useServerChange(serverKeys.kms, (input: { id: string; enabled: boolean }) =>
    storageApi.enableKmsKey(input.id, input.enabled)
  )
export const useAddRemote = () =>
  useServerChange(serverKeys.remotes, storageApi.addRemote)
export const useRemoveRemote = () =>
  useServerChange(serverKeys.remotes, storageApi.removeRemote)

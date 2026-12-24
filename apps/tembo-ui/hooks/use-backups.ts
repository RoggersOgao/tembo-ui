"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { storageApi } from "@/lib/api/storage.api"
import {
  backupKeys,
  bucketKeys,
  objectKeys,
  overviewKeys,
} from "@/lib/query-keys"

/** Backups, of one bucket or all; asked again every 2 seconds while one is being made, to show its progress. */
export const useBackups = (bucketId?: string) =>
  useQuery({
    queryKey: backupKeys.list(bucketId),
    queryFn: ({ signal }) => storageApi.backups(bucketId, signal),
    refetchInterval: (query) =>
      query.state.data?.some((b) => b.status === "running") ? 2_000 : false,
  })

export const useBackupFiles = (id: string | null) =>
  useQuery({
    queryKey: backupKeys.files(id ?? ""),
    queryFn: ({ signal }) => storageApi.backupFiles(id!, undefined, signal),
    enabled: !!id,
  })

export const useBackupSchedule = (bucketId: string) =>
  useQuery({
    queryKey: backupKeys.schedule(bucketId),
    queryFn: ({ signal }) => storageApi.backupSchedule(bucketId, signal),
  })

export function useCreateBackup() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: storageApi.createBackup,
    onSuccess: () =>
      void client.invalidateQueries({ queryKey: backupKeys.all }),
  })
}

export function useDeleteBackup() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: storageApi.deleteBackup,
    onSuccess: () =>
      void client.invalidateQueries({ queryKey: backupKeys.all }),
  })
}

export function useRestoreBackup() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      ...input
    }: {
      id: string
      mode: "missing" | "all"
      bucketId?: string
      keys?: string[]
    }) => storageApi.restoreBackup(id, input),
    onSuccess: (result) => {
      void client.invalidateQueries({
        queryKey: objectKeys.bucket(result.bucketId),
      })
      void client.invalidateQueries({ queryKey: bucketKeys.all })
      void client.invalidateQueries({ queryKey: overviewKeys.all })
    },
  })
}

export function useSetBackupSchedule(bucketId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { everyHours: number; keep: number }) =>
      storageApi.setBackupSchedule(bucketId, input),
    onSuccess: (schedule) =>
      client.setQueryData(backupKeys.schedule(bucketId), schedule),
  })
}

"use client"

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { auditApi, type AuditFilter } from "@/lib/api/audit.api"
import { auditKeys } from "@/lib/query-keys"

export const useAuditStatus = () =>
  useQuery({
    queryKey: auditKeys.status,
    queryFn: ({ signal }) => auditApi.status(signal),
    refetchInterval: 10_000,
  })

export const useAuditRecords = (
  filter: AuditFilter,
  cursor: string | undefined,
  enabled: boolean
) =>
  useQuery({
    queryKey: auditKeys.records({ ...filter, cursor }),
    queryFn: ({ signal }) => auditApi.records(filter, cursor, signal),
    placeholderData: keepPreviousData,
    enabled,
  })

export const useVerifyAudit = () =>
  useMutation({
    mutationFn: (input: {
      filter: Pick<AuditFilter, "from" | "to" | "tenant">
      cursor?: string
      publicKey?: string
    }) => auditApi.verify(input.filter, input.cursor, input.publicKey),
  })

export function useSetAuditRetention() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: auditApi.setRetention,
    onSuccess: () =>
      void client.invalidateQueries({ queryKey: auditKeys.status }),
  })
}

export const useLiveEvents = () =>
  useQuery({
    queryKey: auditKeys.live,
    queryFn: ({ signal }) => auditApi.live(signal),
    refetchInterval: 5_000,
  })

export const useEngineMetrics = () =>
  useQuery({
    queryKey: auditKeys.metrics,
    queryFn: ({ signal }) => auditApi.metrics(signal),
    refetchInterval: 15_000,
  })

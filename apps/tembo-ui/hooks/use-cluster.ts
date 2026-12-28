"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  clusterApi,
  type ClusterView,
  type MemberState,
} from "@/lib/api/cluster.api"
import { useIsAdmin } from "@/hooks/use-account"
import { clusterKeys } from "@/lib/query-keys"

/** While data moves, every 3 seconds; otherwise every 15. Only for the people who run the server. */
export const useCluster = () => {
  const admin = useIsAdmin()
  return useQuery({
    queryKey: clusterKeys.report,
    queryFn: ({ signal }) => clusterApi.report(signal),
    enabled: admin,
    refetchInterval: (q) => {
      const data = q.state.data
      if (data?.mode !== "cluster") return 60_000
      return data.placement.moving ||
        data.repair.sweepBacklog > 0 ||
        data.members.some((m) => m.state === "Draining")
        ? 3_000
        : 15_000
    },
  })
}

export const useErasure = (enabled: boolean) =>
  useQuery({
    queryKey: clusterKeys.erasure,
    queryFn: ({ signal }) => clusterApi.erasure(signal),
    enabled,
    refetchInterval: 15_000,
  })

/** Where one file is; asked only when the person asks. */
export const useLocateFile = (ask: { bucket: string; key: string } | null) =>
  useQuery({
    queryKey: clusterKeys.locate(ask?.bucket ?? "", ask?.key ?? ""),
    queryFn: ({ signal }) => clusterApi.locate(ask!.bucket, ask!.key, signal),
    enabled: ask !== null,
    retry: false,
  })

export function useSetMemberState() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { id: number; state: MemberState }) =>
      clusterApi.setMemberState(input.id, input.state),
    onSuccess: (report) => {
      client.setQueryData<ClusterView>(clusterKeys.report, report)
      void client.invalidateQueries({ queryKey: clusterKeys.all })
    },
  })
}

export function useRepairCluster() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => clusterApi.repair(),
    onSuccess: () =>
      void client.invalidateQueries({ queryKey: clusterKeys.report }),
  })
}

export function useSetBucketPolicy() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { bucket: string; policy: string | null }) =>
      input.policy === null
        ? clusterApi.clearBucketPolicy(input.bucket)
        : clusterApi.setBucketPolicy(input.bucket, input.policy),
    onSuccess: () =>
      void client.invalidateQueries({ queryKey: clusterKeys.erasure }),
  })
}

"use client"

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { limitsApi, type SettingField } from "@/lib/api/limits.api"
import { limitKeys } from "@/lib/query-keys"

export const useLimits = (params: {
  page: number
  limit: number
  search: string
}) =>
  useQuery({
    queryKey: limitKeys.list(params),
    queryFn: ({ signal }) => limitsApi.list(params, signal),
    placeholderData: keepPreviousData,
  })

export const useTenantLimits = (tenant: string | null) =>
  useQuery({
    queryKey: limitKeys.tenant(tenant ?? ""),
    queryFn: ({ signal }) => limitsApi.tenant(tenant!, signal),
    enabled: !!tenant,
  })

export const usePeople = (search: string) =>
  useQuery({
    queryKey: limitKeys.people(search),
    queryFn: ({ signal }) => limitsApi.people(search, signal),
    enabled: search.trim().length >= 2,
    placeholderData: keepPreviousData,
  })

/** The signed-in person's own quota and usage. */
export const useMyLimits = () =>
  useQuery({
    queryKey: limitKeys.mine,
    queryFn: ({ signal }) => limitsApi.mine(signal),
  })

function useLimitsChange<I, O>(mutationFn: (input: I) => Promise<O>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => void client.invalidateQueries({ queryKey: limitKeys.all }),
  })
}

export const useChangeLimits = () =>
  useLimitsChange(
    (input: {
      tenant: string
      changes: Partial<Record<SettingField, number | null>>
    }) => limitsApi.change(input.tenant, input.changes)
  )
export const useResetLimits = () =>
  useLimitsChange((tenant: string) => limitsApi.reset(tenant))

"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { accountApi, type ActivityQuery } from "@/lib/api/account.api";
import { accountKeys } from "@/lib/query-keys";

export const useMe = () => useQuery({ queryKey: accountKeys.me, queryFn: ({ signal }) => accountApi.me(signal), staleTime: 60_000 });
/** Whether the person runs this server. False until it is known, so nothing admin-only flashes up first. */
export const useIsAdmin = () => useMe().data?.admin === true;

export const useAccessKeys = () => useQuery({ queryKey: accountKeys.keys, queryFn: ({ signal }) => accountApi.keys(signal) });

/** Where programs connect to. It changes with the server's settings, so once per visit is enough. */
export const useConnection = () => useQuery({ queryKey: accountKeys.connection, queryFn: ({ signal }) => accountApi.connection(signal), staleTime: Infinity });

export function useCreateAccessKey() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: accountApi.createKey,
    // The answer holds the secret: it is dropped as soon as the dialog is closed
    gcTime: 0,
    onSuccess: () => client.invalidateQueries({ queryKey: accountKeys.keys }),
  });
}
export function useRevokeAccessKey() {
  const client = useQueryClient();
  return useMutation({ mutationFn: accountApi.revokeKey, onSuccess: () => client.invalidateQueries({ queryKey: accountKeys.keys }) });
}

export const useActivity = (params: ActivityQuery) =>
  useQuery({
    queryKey: accountKeys.activityList(params),
    queryFn: ({ signal }) => accountApi.activity(params, signal),
    placeholderData: keepPreviousData,
    // Every action adds a line, so a visit always asks
    staleTime: 0,
  });

export const useNotifications = () =>
  useQuery({ queryKey: accountKeys.notifications, queryFn: ({ signal }) => accountApi.notifications(signal) });
export function useReadNotifications() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string | "all") => void (await (id === "all" ? accountApi.readAllNotifications() : accountApi.readNotification(id))),
    onSuccess: () => client.invalidateQueries({ queryKey: accountKeys.notifications }),
  });
}

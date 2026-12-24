"use client"

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useAuth, useAuthClient } from "@intellisirn/auth-next/client"
import { accountApi, type ActivityQuery } from "@/lib/api/account.api"
import { holds, type Permission } from "@/lib/permissions"
import { accountKeys } from "@/lib/query-keys"

export const useMe = () =>
  useQuery({
    queryKey: accountKeys.me,
    queryFn: ({ signal }) => accountApi.me(signal),
    staleTime: 60_000,
  })
/** Whether the person runs this server. False until it is known, so nothing admin-only flashes up first. */
export const useIsAdmin = () => useMe().data?.admin === true
/** Whether the person's role allows this. False until it is known, so nothing they cannot use flashes up first. */
export const useCan = (permission: Permission) =>
  holds(useMe().data?.permissions, permission)
/** The whole check, for lists of things that each need a permission (the sidebar, the command menu). */
export function usePermissions() {
  const { data, isPending } = useMe()
  return {
    known: !isPending,
    can: (permission: Permission) => holds(data?.permissions, permission),
  }
}

export const useAccessKeys = () =>
  useQuery({
    queryKey: accountKeys.keys,
    queryFn: ({ signal }) => accountApi.keys(signal),
  })

/** Where programs connect to. It changes with the server's settings, so once per visit is enough. */
export const useConnection = () =>
  useQuery({
    queryKey: accountKeys.connection,
    queryFn: ({ signal }) => accountApi.connection(signal),
    staleTime: Infinity,
  })

export function useCreateAccessKey() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: accountApi.createKey,
    // The answer holds the secret: it is dropped as soon as the dialog is closed
    gcTime: 0,
    onSuccess: () => client.invalidateQueries({ queryKey: accountKeys.keys }),
  })
}
export function useRevokeAccessKey() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: accountApi.revokeKey,
    onSuccess: () => client.invalidateQueries({ queryKey: accountKeys.keys }),
  })
}

export const useActivity = (params: ActivityQuery) =>
  useQuery({
    queryKey: accountKeys.activityList(params),
    queryFn: ({ signal }) => accountApi.activity(params, signal),
    placeholderData: keepPreviousData,
    // Every action adds a line, so a visit always asks
    staleTime: 0,
  })

export const useNotifications = () =>
  useQuery({
    queryKey: accountKeys.notifications,
    queryFn: ({ signal }) => accountApi.notifications(signal),
  })
export function useReadNotifications() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (id: string | "all") =>
      void (await (id === "all"
        ? accountApi.readAllNotifications()
        : accountApi.readNotification(id))),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: accountKeys.notifications }),
  })
}

/** Kinds and size the auth server takes for a profile picture: checked here too, so nothing is sent only to be refused. */
export const PICTURE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const
export const PICTURE_MAX_MB = 5

/** Problems with a chosen picture, or null when it can be sent. */
export function pictureProblem(file: File): string | null {
  if (!(PICTURE_TYPES as readonly string[]).includes(file.type))
    return "Choose a PNG, JPG, WebP or GIF picture."
  if (file.size > PICTURE_MAX_MB * 1024 * 1024)
    return `The picture must be at most ${PICTURE_MAX_MB} MB.`
  return null
}

/** Sends a new profile picture straight to storage, then shows it everywhere the person appears. */
export function useUploadPicture() {
  const client = useAuthClient()
  const { refreshUser } = useAuth()
  return useMutation({
    mutationFn: ({
      file,
      onProgress,
    }: {
      file: File
      onProgress?: (done: number) => void
    }) => client.uploadFile(file, { purpose: "avatar", onProgress }),
    onSuccess: () => refreshUser(),
  })
}

export function useRemovePicture() {
  const client = useAuthClient()
  const { refreshUser } = useAuth()
  return useMutation({
    mutationFn: () => client.removeAvatar(),
    onSuccess: () => refreshUser(),
  })
}

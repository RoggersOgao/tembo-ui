import { api, query } from "./client"
import type { Permission } from "@/lib/permissions"

export const SCOPES = [
  {
    value: "bucket:read",
    label: "See buckets",
    hint: "List buckets with their size and limits",
  },
  {
    value: "bucket:write",
    label: "Manage buckets",
    hint: "Create, change, empty and delete buckets",
  },
  {
    value: "object:read",
    label: "Read files",
    hint: "List and download files, and make share links",
  },
  {
    value: "object:write",
    label: "Change files",
    hint: "Upload and delete files, create folders",
  },
] as const
export type Scope = (typeof SCOPES)[number]["value"]
/** What a key's scope needs its maker's role to allow: a key can do no more than the person who makes it. */
export const SCOPE_NEEDS: Record<Scope, Permission> = {
  "bucket:read": "buckets.view",
  "bucket:write": "buckets.update",
  "object:read": "files.view",
  "object:write": "files.upload",
}

export interface AccessKey {
  id: string
  name: string
  /** The first characters of the secret, to tell keys apart. */
  keyPrefix: string
  /** Null on keys from before S3 was turned on: those only work on the REST API. */
  s3AccessKeyId: string | null
  scopes: Scope[]
  lastUsedAt: string | null
  expiresAt: string | null
  createdAt: string
}
export interface NewAccessKey {
  key: AccessKey
  /** The token for the REST API. */
  secret: string
  s3: { accessKeyId: string; secretAccessKey: string } | null
}
/**
 * Who is signed in. `admin`: they run this server, so they see its own pages too. `permissions`: what their role lets
 * them do (lib/permissions.ts), `["*"]` for everything.
 */
export interface Me {
  id: string
  email: string | null
  name: string | null
  admin: boolean
  permissions: string[]
}

export interface Connection {
  apiUrl: string
  s3: { enabled: boolean; endpoint: string; region: string }
}
export interface Activity {
  id: string
  action: string
  entityType: "bucket" | "object" | "key"
  entityId: string | null
  metadata: {
    name?: string
    via?: "session" | "key" | "s3"
    [key: string]: unknown
  } | null
  ipAddress: string | null
  userAgent: string | null
  createdAt: string
}
export interface Notification {
  id: string
  title: string
  message: string
  actionUrl: string | null
  isRead: boolean
  createdAt: string
}
export interface ActivityQuery {
  page?: number
  limit?: number
  search?: string
  entityType?: string
  days?: string
  sortOrder?: "asc" | "desc"
}

export const accountApi = {
  keys: (signal?: AbortSignal) =>
    api.get<AccessKey[]>("/account/access-keys", signal),
  createKey: (input: {
    name: string
    scopes: Scope[]
    expiresInDays?: number
  }) => api.post<NewAccessKey>("/account/access-keys", input),
  revokeKey: (id: string) =>
    api.delete<{ id: string }>(`/account/access-keys/${id}`),
  me: (signal?: AbortSignal) => api.get<Me>("/account/me", signal),
  connection: (signal?: AbortSignal) =>
    api.get<Connection>("/account/connection", signal),
  activity: (params: ActivityQuery, signal?: AbortSignal) =>
    api.page<Activity>(`/account/activity${query({ ...params })}`, signal),
  notifications: (signal?: AbortSignal) =>
    api.get<{ items: Notification[]; unread: number }>(
      "/account/notifications",
      signal
    ),
  readNotification: (id: string) =>
    api.post(`/account/notifications/${id}/read`),
  readAllNotifications: () => api.post("/account/notifications/read-all"),
  socketTicket: () =>
    api.post<{ ticket: string; url: string }>("/account/socket-ticket"),
}

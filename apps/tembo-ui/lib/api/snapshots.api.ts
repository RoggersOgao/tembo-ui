import { api, apiUrl, query } from "./client"
import type { ObjectPage } from "./storage.api"

/** A bucket as it was at one moment. Taking one copies nothing; what it alone keeps later counts toward the quota. */
export interface Snapshot {
  id: string
  name: string | null
  /** Only files under this folder are in it; empty for the whole bucket. */
  prefix: string
  createdAt: string
  /** Deleted by itself then; null when it stays until someone deletes it. */
  expiresAt: string | null
  /** Taken by the bucket's schedule, which also deletes it once there are more than it keeps. */
  scheduled: boolean
}
export interface SnapshotSchedule {
  everySecs: number
  keep: number
  prefix: string
  expiresSecs: number | null
}
export interface SnapshotOverview {
  snapshots: Snapshot[]
  /** The most a bucket may have. */
  limit: number
  schedule: SnapshotSchedule | null
  /** Bytes only snapshots keep: old files the bucket itself no longer has. */
  heldBytes: number
  heldVersions: number
  countedAt: string | null
}
export interface SnapshotRestore {
  id: string
  snapshotId: string
  prefix: string
  into: { id: string | null; name: string }
  from: string
  deleteExtra: boolean
  state: "running" | "done" | "cancelled"
  createdAt: string
  finishedAt: string | null
  rangesDone: number
  ranges: number
  restored: number
  unchanged: number
  failed: number
  deleted: number
  bytes: number
  errors: string[]
}
export interface RestoredFile {
  key: string
  restored: boolean
  unchanged?: boolean
  bytes?: number
}

const base = (bucketId: string) =>
  `/buckets/${encodeURIComponent(bucketId)}/snapshots`
const one = (bucketId: string, snapshotId: string) =>
  `${base(bucketId)}/${encodeURIComponent(snapshotId)}`

export const snapshotsApi = {
  overview: (bucketId: string, signal?: AbortSignal) =>
    api.get<SnapshotOverview>(base(bucketId), signal),
  create: (
    bucketId: string,
    input: { name?: string; prefix?: string; expiresInDays?: number }
  ) => api.post<Snapshot>(base(bucketId), input),
  remove: (bucketId: string, snapshotId: string) =>
    api.delete<{ id: string }>(one(bucketId, snapshotId)),
  files: (
    bucketId: string,
    snapshotId: string,
    params: { prefix?: string; after?: string },
    signal?: AbortSignal
  ) =>
    api.get<ObjectPage>(
      `${one(bucketId, snapshotId)}/objects${query(params)}`,
      signal
    ),
  contentUrl: (bucketId: string, snapshotId: string, key: string) =>
    apiUrl(`${one(bucketId, snapshotId)}/objects/content${query({ key })}`),
  /** One file at once (`key`), or a folder or everything as a job. */
  restore: (
    bucketId: string,
    snapshotId: string,
    input: {
      key?: string
      prefix?: string
      targetBucketId?: string
      deleteExtra?: boolean
    }
  ) =>
    api.post<SnapshotRestore | RestoredFile>(
      `${one(bucketId, snapshotId)}/restore`,
      input
    ),
  restores: (bucketId: string, signal?: AbortSignal) =>
    api.get<SnapshotRestore[]>(`${base(bucketId)}/restores`, signal),
  cancelRestore: (bucketId: string, restoreId: string) =>
    api.delete<SnapshotRestore>(
      `${base(bucketId)}/restores/${encodeURIComponent(restoreId)}`
    ),
  setSchedule: (
    bucketId: string,
    input: {
      everySecs: number
      keep: number
      prefix?: string
      expiresInDays?: number | null
    }
  ) => api.patch<SnapshotSchedule>(`${base(bucketId)}/schedule`, input),
  removeSchedule: (bucketId: string) =>
    api.delete<null>(`${base(bucketId)}/schedule`),
}

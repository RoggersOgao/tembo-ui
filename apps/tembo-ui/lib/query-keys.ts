export const bucketKeys = {
  all: ["buckets"] as const,
  list: () => [...bucketKeys.all, "list"] as const,
  detail: (id: string) => [...bucketKeys.all, "detail", id] as const,
  settings: (id: string) => [...bucketKeys.all, "settings", id] as const,
  previews: (id: string, prefix = "") =>
    [...bucketKeys.all, "previews", id, prefix] as const,
}
export const objectKeys = {
  bucket: (id: string) => ["objects", id] as const,
  list: (id: string, prefix: string) =>
    [...objectKeys.bucket(id), "list", prefix] as const,
  detail: (id: string, key: string) =>
    [...objectKeys.bucket(id), "detail", key] as const,
  stream: (id: string, key: string) =>
    [...objectKeys.bucket(id), "stream", key] as const,
  media: (id: string, key: string, etag: string) =>
    [...objectKeys.bucket(id), "media", key, etag] as const,
  zoom: (id: string, key: string, etag: string) =>
    [...objectKeys.bucket(id), "zoom", key, etag] as const,
  versions: (id: string, key: string) =>
    [...objectKeys.bucket(id), "versions", key] as const,
  deleted: (id: string) => [...objectKeys.bucket(id), "deleted"] as const,
  text: (id: string, key: string) =>
    [...objectKeys.bucket(id), "text", key] as const,
}
export const backupKeys = {
  all: ["backups"] as const,
  list: (bucketId?: string) =>
    [...backupKeys.all, "list", bucketId ?? "all"] as const,
  files: (id: string) => [...backupKeys.all, "files", id] as const,
  schedule: (bucketId: string) =>
    [...backupKeys.all, "schedule", bucketId] as const,
}
export const overviewKeys = { all: ["overview"] as const }
export const accountKeys = {
  keys: ["access-keys"] as const,
  me: ["me"] as const,
  connection: ["connection"] as const,
  activity: ["activity"] as const,
  activityList: (params: object) => [...accountKeys.activity, params] as const,
  notifications: ["notifications"] as const,
}
export const serverKeys = {
  kms: ["kms-keys"] as const,
  remotes: ["servers"] as const,
  health: ["server-health"] as const,
}
export const clusterKeys = {
  all: ["cluster"] as const,
  report: ["cluster", "report"] as const,
  erasure: ["cluster", "erasure"] as const,
  locate: (bucket: string, key: string) =>
    ["cluster", "locate", bucket, key] as const,
}
export const snapshotKeys = {
  bucket: (bucketId: string) => ["snapshots", bucketId] as const,
  overview: (bucketId: string) =>
    [...snapshotKeys.bucket(bucketId), "overview"] as const,
  files: (bucketId: string, snapshotId: string, prefix: string) =>
    [...snapshotKeys.bucket(bucketId), "files", snapshotId, prefix] as const,
  restores: (bucketId: string) =>
    [...snapshotKeys.bucket(bucketId), "restores"] as const,
}
export const auditKeys = {
  all: ["audit"] as const,
  status: ["audit", "status"] as const,
  records: (filter: object) => ["audit", "records", filter] as const,
  live: ["server-live"] as const,
  metrics: ["server-metrics"] as const,
}
export const limitKeys = {
  all: ["limits"] as const,
  list: (params: object) => [...limitKeys.all, "list", params] as const,
  tenant: (tenant: string) => [...limitKeys.all, "tenant", tenant] as const,
  people: (search: string) => [...limitKeys.all, "people", search] as const,
  mine: ["limits", "mine"] as const,
}

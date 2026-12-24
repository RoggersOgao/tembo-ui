// lib/permissions.ts
//
// What a person may do, by name, as Tembo's server works it out from their role on Intellisirn (the server's
// config/permissions.ts; docs/PERMISSIONS.md lists them all). The server checks every request; the dashboard uses the
// same answer, from /me, only to leave out what the person cannot use.

export type Permission =
  | "buckets.view"
  | "buckets.create"
  | "buckets.update"
  | "buckets.delete"
  | "buckets.publish"
  | "files.view"
  | "files.upload"
  | "files.update"
  | "files.delete"
  | "files.share"
  | "files.restore"
  | "files.purge"
  | "backups.view"
  | "backups.create"
  | "backups.restore"
  | "backups.delete"
  | "backups.schedule"
  | "replication.view"
  | "replication.manage"
  | "encryption.view"
  | "encryption.manage"
  | "access-keys.view"
  | "access-keys.create"
  | "access-keys.revoke"
  | "activity.view"
  | "developers.view"
  | "server.manage"

/** Whether `granted` (from /me) includes `permission`. `"*"` is everything. */
export const holds = (
  granted: readonly string[] | undefined,
  permission: Permission
) => !!granted && (granted.includes("*") || granted.includes(permission))

# Tembo: roles and permissions

What to create in the Intellisirn configurator, on Tembo's project, under **Roles**. Tembo checks these names on its
own server for every request, and the dashboard hides what a person may not do, so nobody clicks something only to be
told no.

## How to add them

In the configurator, open Tembo's project, then **Roles → Permissions**. For each module below, type the module name,
tick or type its actions (comma-separated), and add. Each action becomes a permission named `module.action`, for
example `files.upload`. The names must be exactly as written here: Tembo looks for them.

| Module        | Actions to add                                                    |
| ------------- | ----------------------------------------------------------------- |
| `buckets`     | `view`, `create`, `update`, `delete`, `publish`                   |
| `files`       | `view`, `upload`, `update`, `delete`, `share`, `restore`, `purge` |
| `backups`     | `view`, `create`, `restore`, `delete`, `schedule`                 |
| `replication` | `view`, `manage`                                                  |
| `encryption`  | `view`, `manage`                                                  |
| `access-keys` | `view`, `create`, `revoke`                                        |
| `activity`    | `view`                                                            |
| `developers`  | `view`                                                            |
| `server`      | `manage`                                                          |

That is 27 permissions. `buckets`, `files` and `backups` have actions beyond the four ticked by default: type the
others in the actions box.

## What each one allows

### buckets

| Permission        | Allows                                                                                                                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `buckets.view`    | The Overview and Buckets pages, a bucket's page and its settings (to read). Needed for almost anything.                                       |
| `buckets.create`  | Creating a bucket.                                                                                                                            |
| `buckets.update`  | Renaming a bucket, its limits, and its rules: older versions, deleting after some days, colder storage, notifications, browser access (CORS). |
| `buckets.delete`  | Emptying and deleting a bucket.                                                                                                               |
| `buckets.publish` | Making a bucket's files public, and serving it as a web site.                                                                                 |

### files

| Permission      | Allows                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------- |
| `files.view`    | Seeing files and folders, their details and older versions, previews, opening and downloading. |
| `files.upload`  | Uploading files and folders, and making new folders.                                           |
| `files.update`  | Renaming and moving, changing a file's storage class, unarchiving.                             |
| `files.delete`  | Deleting files (they go to Recently deleted).                                                  |
| `files.share`   | Making a share link that works for a while.                                                    |
| `files.restore` | The Recently deleted page, and bringing back deleted files or older versions.                  |
| `files.purge`   | Deleting for good: emptying Recently deleted, removing older versions.                         |

### backups

| Permission         | Allows                                     |
| ------------------ | ------------------------------------------ |
| `backups.view`     | The Backups page, and what a backup holds. |
| `backups.create`   | Backing up a bucket now.                   |
| `backups.restore`  | Putting files back from a backup.          |
| `backups.delete`   | Deleting a backup.                         |
| `backups.schedule` | Setting a bucket's backup schedule.        |

### replication

| Permission           | Allows                                                                          |
| -------------------- | ------------------------------------------------------------------------------- |
| `replication.view`   | The Replication page, and the other servers files can be copied to.             |
| `replication.manage` | Copying a bucket's new files to another bucket, and adding or removing servers. |

### encryption

| Permission          | Allows                                                                         |
| ------------------- | ------------------------------------------------------------------------------ |
| `encryption.view`   | Seeing the KMS keys.                                                           |
| `encryption.manage` | A bucket's encryption of new files, and making or turning KMS keys on and off. |

### access-keys, activity, developers, server

| Permission           | Allows                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `access-keys.view`   | The Access keys page.                                                                      |
| `access-keys.create` | Making an access key. A key can only do what its maker may do (see below).                 |
| `access-keys.revoke` | Turning off one's own keys.                                                                |
| `activity.view`      | The Activity page.                                                                         |
| `developers.view`    | The Developers page: the S3 address, region and code examples.                             |
| `server.manage`      | Running the server: the Server page, integrity checks, and keys and servers for everybody. |

## Roles to create

Under **Roles → Create role**. The level orders roles against each other (0 to 49).

| Role              | Slug            | Level | Permissions                                                                                                                                                                                                                                                                            |
| ----------------- | --------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Administrator** | `administrator` | 40    | All 27. Runs the server as well as using it.                                                                                                                                                                                                                                           |
| **Manager**       | `manager`       | 30    | All except `server.manage`.                                                                                                                                                                                                                                                            |
| **Member**        | `member`        | 20    | `buckets.view`, `buckets.create`, `buckets.update`, `buckets.delete`; every `files.*` except `files.purge`; `backups.view`, `backups.create`, `backups.restore`, `backups.schedule`; `replication.view`; `encryption.view`; every `access-keys.*`; `activity.view`; `developers.view`. |
| **Viewer**        | `viewer`        | 10    | `buckets.view`, `files.view`, `backups.view`, `activity.view`.                                                                                                                                                                                                                         |

Assign a role to a person on the project's **Users** page. A change counts within half a minute, without signing out.

## Rules Tembo follows

- **The developer who owns the project** is a super admin on Intellisirn and may do everything (`*`), with or without
  these roles. So may anyone whose email is in `TEMBO_ADMIN_EMAILS`.
- **Someone holding none of these permissions** (everyone who signed up before roles existed, and new sign-ups, who
  get Intellisirn's built-in "customer" role) is treated as a **Member**. Nobody loses access when roles are turned on.
  To restrict a person, give them the Viewer role, or a role of your own.
- **Each person's buckets are their own.** A role says what a person may do with their own buckets, not with other
  people's.
- **Access keys** (for scripts) keep their own scopes, but a key can only be given what its maker may do:
  `bucket:read` needs `buckets.view`, `bucket:write` needs `buckets.update`, `object:read` needs `files.view`,
  `object:write` needs `files.upload`.
- Notifications, a person's own settings and signing out are always allowed.

// config/permissions.ts
//
// What a person may do in Tembo. The names are made in the Intellisirn configurator, on Tembo's project, and given to
// people through roles there (docs/PERMISSIONS.md lists them all, with the roles to make). Intellisirn tells this
// server which ones a person holds; this file says what follows from that.

import type { Scope } from '../services/account/access-key.service';

export const PERMISSIONS = [
    'buckets.view',
    'buckets.create',
    'buckets.update',
    'buckets.delete',
    'buckets.publish',
    'files.view',
    'files.upload',
    'files.update',
    'files.delete',
    'files.share',
    'files.restore',
    'files.purge',
    'backups.view',
    'backups.create',
    'backups.restore',
    'backups.delete',
    'backups.schedule',
    'replication.view',
    'replication.manage',
    'encryption.view',
    'encryption.manage',
    'access-keys.view',
    'access-keys.create',
    'access-keys.revoke',
    'activity.view',
    'developers.view',
    'server.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Every permission, as Intellisirn writes it for a super admin. */
export const ALL = '*';

/**
 * What someone holding none of Tembo's permissions may do: the Member role. Everyone who signed up before roles
 * existed, and every new sign-up (Intellisirn gives them its built-in "customer" role), keeps working this way.
 */
export const MEMBER: readonly Permission[] = [
    'buckets.view',
    'buckets.create',
    'buckets.update',
    'buckets.delete',
    'files.view',
    'files.upload',
    'files.update',
    'files.delete',
    'files.share',
    'files.restore',
    'backups.view',
    'backups.create',
    'backups.restore',
    'backups.schedule',
    'replication.view',
    'encryption.view',
    'access-keys.view',
    'access-keys.create',
    'access-keys.revoke',
    'activity.view',
    'developers.view',
];

const KNOWN = new Set<string>(PERMISSIONS);

/**
 * What a person may do, from what Intellisirn says they hold. A super admin, and an email in TEMBO_ADMIN_EMAILS, may
 * do everything; someone with none of Tembo's permissions is a Member. Names Tembo does not know are left out.
 */
export function effectivePermissions(granted: readonly string[], everything: boolean): string[] {
    if (everything || granted.includes(ALL)) return [ALL];
    const own = granted.filter((p) => KNOWN.has(p));
    return own.length ? own : [...MEMBER];
}

export const holds = (permissions: readonly string[] | undefined, permission: Permission) =>
    !!permissions && (permissions.includes(ALL) || permissions.includes(permission));

/** What an access key's scope needs its maker to hold: a key can do no more than the person who made it. */
export const SCOPE_NEEDS: Record<Scope, Permission> = {
    'bucket:read': 'buckets.view',
    'bucket:write': 'buckets.update',
    'object:read': 'files.view',
    'object:write': 'files.upload',
};

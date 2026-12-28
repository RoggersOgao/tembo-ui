// services/storage/acting.ts
//
// For whom this server asks the engine. It signs every S3 request with the engine's own credential, which the engine
// does not limit; with `x-tembo-tenant: <user id>` the engine holds the request to that person's request rates and
// to the bucket owner's storage quota, and counts what it changes in the owner's usage, as if a key of theirs had
// signed it. Only the engine's own credential may send the header, and the signature covers it.
//
// Every request a person makes here runs for them (`route` in utils/http-error.ts), so whatever it asks of the
// engine carries their id, however deep in the services the call is made, and work it starts without waiting for
// (thumbnails, for one) too. Work this server does for itself (backups and their restores, the account erase job,
// the queue's workers) runs as the system: the bare credential, never refused for a quota, still counted for the
// bucket's owner.

import { AsyncLocalStorage } from "async_hooks"

export const TENANT_HEADER = "x-tembo-tenant"

const acting = new AsyncLocalStorage<string | null>()

/** Runs `run` for `userId`: what it asks of the engine is theirs. */
export const forPerson = <T>(
  userId: string | null | undefined,
  run: () => T
): T => acting.run(userId ?? null, run)

/** Runs `run` as this server's own work: what it asks of the engine is nobody's. */
export const asSystem = <T>(run: () => T): T => acting.run(null, run)

/** The person the engine is asked for now, or null for the system. */
export const actingFor = (): string | null => acting.getStore() ?? null

/** A handler whose work is this server's own, whoever asked for it: making backups, for one. */
export const system =
  <A extends unknown[], R>(handler: (...args: A) => R) =>
  (...args: A): R =>
    asSystem(() => handler(...args))

// Which of the files about to go up a bucket already has: the same name in the same place, and the same size. Sending
// those again would only copy them over themselves, so an upload of a folder that went up before sends what is new.

import { storageApi } from "@/lib/api/storage.api"

/**
 * The sizes of the files already at the keys `paths` would go to (`prefix` + path). Folders are read from the server;
 * files straight in the open folder come from `loose`, the open folder's own list.
 */
export async function sizesThere(
  bucketId: string,
  prefix: string,
  paths: readonly string[],
  loose: ReadonlyMap<string, number>,
  signal?: AbortSignal
): Promise<Map<string, number>> {
  const there = new Map<string, number>()
  const tops = new Set<string>()
  for (const p of paths) {
    const slash = p.indexOf("/")
    if (slash > 0) tops.add(p.slice(0, slash))
    else if (loose.has(prefix + p))
      there.set(prefix + p, loose.get(prefix + p)!)
  }
  await Promise.all(
    [...tops].map(async (top) => {
      let after: string | undefined
      do {
        const page = await storageApi.sizes(
          bucketId,
          `${prefix}${top}/`,
          after,
          signal
        )
        for (const [key, size] of page.files) there.set(key, size)
        after = page.next ?? undefined
      } while (after)
    })
  )
  return there
}

/** Splits what was picked into what is new or changed, and what is already there just the same. */
export function splitByThere<T extends { file: File; path: string }>(
  picked: readonly T[],
  prefix: string,
  there: ReadonlyMap<string, number>
) {
  const fresh: T[] = []
  const same: T[] = []
  const replacing: T[] = []
  for (const p of picked) {
    const size = there.get(prefix + p.path)
    if (size === undefined) fresh.push(p)
    else if (size === p.file.size) same.push(p)
    else replacing.push(p)
  }
  return { fresh, same, replacing }
}

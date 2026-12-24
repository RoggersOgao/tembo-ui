// lib/url-params.ts
//
// The address bar as state: read the current query string, and change some of its keys in place. Tables use it so a
// search, filter, sort or page can be shared, reloaded and stepped back through.
//
// Writes go through `history.replaceState` (no server round trip, no new history entry per keystroke); Next keeps
// `useSearchParams` in step with it. They always start from the address AS IT IS NOW, never from a copy a component
// captured earlier, so two things writing different keys never undo each other.

/** The current query string as params (empty on the server). */
export function readParams(): URLSearchParams {
  return typeof window === "undefined"
    ? new URLSearchParams()
    : new URLSearchParams(window.location.search)
}

/** Set (string) or remove (null / empty) keys, keeping every other key and the hash. Returns whether it changed. */
export function patchParams(
  patch: Record<string, string | null | undefined>
): boolean {
  if (typeof window === "undefined") return false
  const next = new URLSearchParams(window.location.search)
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined || value === "") next.delete(key)
    else next.set(key, value)
  }
  const qs = next.toString()
  if (qs === window.location.search.replace(/^\?/, "")) return false
  // `null`, not the current state: Next takes a state of its own making as its own call and would not follow
  window.history.replaceState(
    null,
    "",
    `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`
  )
  return true
}

import { isServer, QueryClient } from "@tanstack/react-query"
import { ApiError } from "./api/client"

const make = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        // Live updates say when something changed, so data is not stale merely because a minute went by
        staleTime: 60_000,
        gcTime: 5 * 60_000,
        // An answer ("not found", "not allowed") stays the same when asked again. Only trouble is worth a retry.
        retry: (count, error) =>
          count < 2 &&
          !(
            error instanceof ApiError &&
            error.status >= 400 &&
            error.status < 500
          ),
      },
      mutations: { retry: false },
    },
  })

let browserClient: QueryClient | undefined
/** One client per browser, shared with code outside React (the upload queue). A new one per render on the server. */
export const getQueryClient = () =>
  isServer ? make() : (browserClient ??= make())

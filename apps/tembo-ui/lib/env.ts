/** Where the Tembo API (apps/server) listens, as this server reaches it. Browsers never use this address. */
export const temboApiUrl = (
  process.env.TEMBO_API_URL || "http://localhost:5001"
).replace(/\/+$/, "")

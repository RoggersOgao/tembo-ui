// Server-only auth config. Nothing here reaches the browser.
// Values come from .env.local, written by `npx @intellisirn/cli init` (re-create with `npx @intellisirn/cli env pull`).
import { createAuthNext } from "@intellisirn/auth-next"

function required(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(
      `${name} is not set. Run \`npx @intellisirn/cli init\` or \`npx @intellisirn/cli env pull\`.`
    )
  }
  return value
}

export const auth = createAuthNext({
  authUrl: required("INTELLISIRN_AUTH_URL"),
  configuratorUrl: required("INTELLISIRN_CONFIG_URL"),
  projectId: required("INTELLISIRN_PROJECT_ID"),
  apiKey: required("INTELLISIRN_API_KEY"),
  // Where "Continue with Google" and the other social sign-ins land.
  afterSignInPath: "/dashboard",
})

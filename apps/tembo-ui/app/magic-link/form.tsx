"use client";

import { MagicLink } from "@intellisirn/auth-next/client";
import { goOn } from "@/lib/after-sign-in";

// A full page load, so the server sees the new session
export function MagicLinkForm({ token }: { token?: string }) {
  return <MagicLink token={token} onSuccess={goOn} />;
}

import type { Request } from "express"

/** A named part of the address, as text. */
export const param = (req: Request, name: string): string =>
  String(req.params[name] ?? "")

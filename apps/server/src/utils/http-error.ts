// utils/http-error.ts
//
// An error with an answer for the person who made the request. Services throw it, and `route()` turns it into the
// api-utils error response. Anything else that is thrown is a bug: it is logged and answered with a plain 500.

import type { Request, RequestHandler, Response } from "express"
import {
  createErrorResponse,
  ErrorCode,
  getStatusCodeFromResponse,
} from "@intellisirn/api-utils"
import { logger } from "@intellisirn/logger"
import { forPerson } from "../services/storage/acting"
import { ValidationFailed } from "./validate"

export class HttpError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public field?: string
  ) {
    super(message)
    this.name = "HttpError"
  }
}

export const notFound = (what: string) =>
  new HttpError(ErrorCode.NOT_FOUND, `${what} not found`)
export const conflict = (message: string, field?: string) =>
  new HttpError(ErrorCode.CONFLICT, message, field)
export const badRequest = (message: string, field?: string) =>
  new HttpError(ErrorCode.BAD_REQUEST, message, field)
export const forbidden = (message: string, field?: string) =>
  new HttpError(ErrorCode.FORBIDDEN, message, field)

export function sendError(res: Response, error: HttpError): void {
  const body = createErrorResponse(error.code, {
    message: error.message,
    field: error.field,
  })
  res.status(getStatusCodeFromResponse(body)).json(body)
}

/**
 * Wraps a controller, so no handler needs its own try/catch. It runs for the person signed in: what it asks of the
 * storage engine is held to their limits (services/storage/acting.ts).
 */
export const route =
  (handler: (req: Request, res: Response) => Promise<void>): RequestHandler =>
  (req, res) => {
    forPerson(req.user?.id, () => handler(req, res)).catch((error: unknown) => {
      if (error instanceof HttpError && !res.headersSent)
        return sendError(res, error)
      if (error instanceof ValidationFailed && !res.headersSent)
        return void res.status(400).json(error.body)
      logger.error(`${req.method} ${req.path} failed`, {
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      })
      // Part of a download already went out: all that is left is to cut it off, so it cannot pass for the whole file
      if (res.headersSent) return void res.destroy()
      sendError(
        res,
        new HttpError(
          ErrorCode.INTERNAL_ERROR,
          "Something went wrong on our side. Please try again."
        )
      )
    })
  }

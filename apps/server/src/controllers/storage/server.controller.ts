import type { Request, Response } from "express"
import { createSuccessResponse } from "@intellisirn/api-utils"

import { isAdmin } from "../../middlewares/auth.middleware"
import { ActivityService } from "../../services/account/activity.service"
import { engine } from "../../services/storage/engine"
import { badRequest, notFound } from "../../utils/http-error"
import { param } from "../../utils/param"
import { checkBody } from "../../utils/validate"

/** What holds for the engine as a whole: its KMS keys, and the other servers buckets can be copied to. */
export class ServerController {
  /**
   * How the engine is doing: io_uring, the zero-copy subsystem, the check for damaged files. Only the people who run
   * the server see where it keeps files and its process; the rest is the same for everyone.
   */
  static health = async (req: Request, res: Response) => {
    const [health, pending] = await Promise.all([
      engine.serverHealth(),
      // An engine from before transactions has no such list: not knowing is no reason to fail the page
      engine.transactions().catch(() => null),
    ])
    if (!isAdmin(req.user)) {
      health.settings = { ...health.settings, dataDir: null, coldDir: null }
      health.process = null
      if (health.integrity?.last)
        health.integrity = {
          ...health.integrity,
          last: { ...health.integrity.last, damaged: [] },
        }
    }
    const transactions = pending && {
      inProgress: pending.length,
      heldBack: pending.filter((t) => t.heldBack).length,
      // Which ones only for the people who run the server: they span everyone's buckets
      list: isAdmin(req.user) ? pending.slice(0, 50) : [],
    }
    res.json(
      createSuccessResponse({
        ...health,
        transactions,
        admin: isAdmin(req.user),
      })
    )
  }

  /** Starts a check of every file for damage now, instead of at its next time. */
  static startIntegrityCheck = async (req: Request, res: Response) => {
    if (!isAdmin(req.user))
      throw badRequest("Only the people who run this server can start a check")
    res
      .status(202)
      .json(createSuccessResponse(await engine.startIntegrityCheck()))
  }

  /** The keys this person may encrypt with: their own, and those made for everybody. Their material never leaves the engine. */
  static kmsKeys = async (req: Request, res: Response) => {
    res.json(createSuccessResponse(await ServerController.usableKeys(req)))
  }

  static usableKeys = async (req: Request) => {
    const all = await engine.kmsKeys()
    return isAdmin(req.user)
      ? all
      : all.filter((k) => !k.owner || k.owner === req.user!.id)
  }

  /** Anyone may make keys of their own; one for everybody is for the people who run the server. */
  static createKmsKey = async (req: Request, res: Response) => {
    const input = await checkBody<{
      id?: string
      description?: string
      everyone?: boolean
    }>(req, {
      id: "optional|string|min:1|max:64|regex:/^[A-Za-z0-9_-]+$/",
      description: "optional|string|max:256",
      everyone: "optional|boolean",
    })
    if (input.everyone && !isAdmin(req.user))
      throw badRequest(
        "Only the people who run this server can make a key for everybody",
        "everyone"
      )
    const { everyone, ...rest } = input
    const key = await engine.createKmsKey({
      ...rest,
      owner: everyone ? null : req.user!.id,
    })
    await ActivityService.record(req, "kms.create", {
      type: "kms-key",
      id: key.id,
      name: key.id,
    })
    res.status(201).json(createSuccessResponse(key, "Key made"))
  }

  static enableKmsKey = async (req: Request, res: Response) => {
    const { enabled } = await checkBody<{ enabled: boolean }>(req, {
      enabled: "required|boolean",
    })
    const id = param(req, "keyId")
    const found = (await engine.kmsKeys()).find((k) => k.id === id)
    // A key for everybody is turned off only by those who run the server: everybody's files would go unreadable
    if (!found || (found.owner !== req.user!.id && !isAdmin(req.user)))
      throw notFound("Key")
    const key = await engine.enableKmsKey(id, enabled)
    await ActivityService.record(
      req,
      "kms.update",
      { type: "kms-key", id: key.id, name: key.id },
      { enabled }
    )
    res.json(
      createSuccessResponse(key, enabled ? "Key turned on" : "Key turned off")
    )
  }

  /** The servers this person may copy to: their own, and those added for everybody. */
  static remotes = async (req: Request, res: Response) => {
    const all = await engine.remotes()
    res.json(
      createSuccessResponse(
        isAdmin(req.user)
          ? all
          : all.filter((r) => !r.owner || r.owner === req.user!.id)
      )
    )
  }

  static addRemote = async (req: Request, res: Response) => {
    const input = await checkBody<{
      name: string
      endpoint: string
      region?: string
      accessKeyId: string
      secretAccessKey: string
      everyone?: boolean
    }>(req, {
      name: "required|string|min:1|max:63|regex:/^[A-Za-z0-9_-]+$/",
      endpoint: "required|string|max:2048",
      region: "optional|string|max:64",
      accessKeyId: "required|string|max:256",
      secretAccessKey: "required|string|max:512",
      everyone: "optional|boolean",
    })
    if (input.everyone && !isAdmin(req.user))
      throw badRequest(
        "Only the people who run this server can add one for everybody",
        "everyone"
      )
    const existing = (await engine.remotes()).find((r) => r.name === input.name)
    // A name is the engine's, not the person's: one person cannot replace another's server
    if (existing && existing.owner !== req.user!.id && !isAdmin(req.user))
      throw badRequest("That name is taken", "name")
    const { everyone, ...rest } = input
    const remote = await engine.saveRemote({
      ...rest,
      owner: everyone ? null : req.user!.id,
    })
    await ActivityService.record(
      req,
      "remote.create",
      { type: "server", id: remote.name, name: remote.name },
      { endpoint: remote.endpoint }
    )
    res.status(201).json(createSuccessResponse(remote, "Server added"))
  }

  static removeRemote = async (req: Request, res: Response) => {
    const name = param(req, "name")
    const remote = (await engine.remotes()).find((r) => r.name === name)
    if (!remote || (remote.owner !== req.user!.id && !isAdmin(req.user)))
      throw notFound("Server")
    await engine.removeRemote(name)
    await ActivityService.record(req, "remote.delete", {
      type: "server",
      id: name,
      name,
    })
    res.json(createSuccessResponse({ name }, "Server removed"))
  }
}

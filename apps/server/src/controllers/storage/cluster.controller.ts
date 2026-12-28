import type { Request, Response } from "express"
import { createSuccessResponse } from "@intellisirn/api-utils"

import { ActivityService } from "../../services/account/activity.service"
import {
  cluster,
  MEMBER_STATES,
  type MemberState,
} from "../../services/storage/cluster"
import { badRequest } from "../../utils/http-error"
import { param } from "../../utils/param"
import { checkBody, checkQuery } from "../../utils/validate"

/** A bucket name as S3 has them (bucket.service.ts). */
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/
/** `EC:k+m`, as the engine reads it (cluster/erasure/mod.rs `Scheme::parse`), or `replicated`. */
const POLICY = /^(replicated|EC:\d{1,2}\+\d{1,2})$/

function bucketName(req: Request): string {
  const bucket = param(req, "bucket")
  if (!BUCKET.test(bucket) || bucket.includes(".."))
    throw badRequest("That is not a bucket name", "bucket")
  return bucket
}

/** The engine's cluster. Every route is for the people who run the server (`requireAdmin`). */
export class ClusterController {
  /** Members, placement and repair; `{ mode: "alone" }` when the engine is not part of a cluster. */
  static report = async (_req: Request, res: Response) => {
    res.json(createSuccessResponse(await cluster.report()))
  }

  static locate = async (req: Request, res: Response) => {
    const { bucket, key } = await checkQuery<{ bucket: string; key: string }>(
      req,
      {
        bucket: "required|string|min:3|max:63",
        key: "required|string|min:1|max:1024",
      }
    )
    if (!BUCKET.test(bucket) || bucket.includes(".."))
      throw badRequest("That is not a bucket name", "bucket")
    res.json(createSuccessResponse(await cluster.locate(bucket, key)))
  }

  static repair = async (req: Request, res: Response) => {
    await cluster.repair()
    await ActivityService.record(req, "cluster.repair", {
      type: "server",
      name: "cluster",
    })
    res
      .status(202)
      .json(createSuccessResponse({ started: true }, "Repair started"))
  }

  static setMemberState = async (req: Request, res: Response) => {
    const raw = param(req, "memberId")
    if (!/^\d{1,15}$/.test(raw) || Number(raw) < 1)
      throw badRequest("A member is a number", "memberId")
    const { state } = await checkBody<{ state: MemberState }>(req, {
      state: `required|string|in:${MEMBER_STATES.join(",")}`,
    })
    const report = await cluster.setMemberState(Number(raw), state)
    await ActivityService.record(
      req,
      "cluster.member",
      { type: "server", id: raw, name: `node ${raw}` },
      { state }
    )
    res.json(
      createSuccessResponse(
        { mode: "cluster" as const, ...report },
        state === "Up"
          ? "Node brought back up"
          : state === "Draining"
            ? "Node is draining"
            : "Node removed"
      )
    )
  }

  static erasure = async (_req: Request, res: Response) => {
    res.json(createSuccessResponse(await cluster.erasure()))
  }

  static setBucketPolicy = async (req: Request, res: Response) => {
    const bucket = bucketName(req)
    const { policy } = await checkBody<{ policy: string }>(req, {
      policy: "required|string|max:16",
    })
    const text = policy.trim()
    const normal =
      text.toLowerCase() === "replicated" ? "replicated" : text.toUpperCase()
    if (!POLICY.test(normal))
      throw badRequest("Say EC:k+m, such as EC:4+2, or replicated", "policy")
    const answer = await cluster.setBucketPolicy(bucket, normal)
    await ActivityService.record(
      req,
      "cluster.erasure",
      { type: "bucket", name: bucket },
      { policy: normal }
    )
    res.json(createSuccessResponse(answer, "Bucket's storage changed"))
  }

  static clearBucketPolicy = async (req: Request, res: Response) => {
    const bucket = bucketName(req)
    const answer = await cluster.setBucketPolicy(bucket, null)
    await ActivityService.record(
      req,
      "cluster.erasure",
      { type: "bucket", name: bucket },
      { policy: "default" }
    )
    res.json(
      createSuccessResponse(answer, "Bucket follows the cluster's default")
    )
  }
}

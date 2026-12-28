import type { Request, Response } from "express"
import { createSuccessResponse } from "@intellisirn/api-utils"

import { ActivityService } from "../../services/account/activity.service"
import {
  checkSettings,
  checkTenant,
  limitsOff,
  LimitsService,
  type Settings,
  type Who,
} from "../../services/storage/limits"
import { OwnersService } from "../../services/storage/owners"
import { param } from "../../utils/param"
import { checkQuery } from "../../utils/validate"

/** How a tenant is named in the history of changes. */
const nameOf = (tenant: string, who: Who | undefined) =>
  who?.kind === "user"
    ? who.name || who.email || tenant
    : who?.kind === "visitors"
      ? `visitors of ${who.bucket}`
      : tenant

/** What changed, as one line: "maxBytes 10737418240 → 21474836480, readPerSec default → 100". */
function changes(before: Settings, after: Settings): string {
  const fields = new Set([...Object.keys(before), ...Object.keys(after)])
  const say = (v: number | undefined) => (v === undefined ? "default" : v)
  return [...fields]
    .filter((f) => before[f as keyof Settings] !== after[f as keyof Settings])
    .map(
      (f) =>
        `${f} ${say(before[f as keyof Settings])} → ${say(after[f as keyof Settings])}`
    )
    .join(", ")
    .slice(0, 1000)
}

/**
 * The engine's limits and storage quotas per tenant (services/storage/limits.ts). Everything but `mine` is for the
 * people who run the server (`requireAdmin` on the routes); `mine` is the asker's own, and nobody else's.
 */
export class LimitsController {
  /** The defaults, and the tenants with settings of their own, a page at a time, searchable by name, email or id. */
  static list = async (req: Request, res: Response) => {
    const {
      page = 1,
      limit = 25,
      search = "",
    } = await checkQuery<{ page?: number; limit?: number; search?: string }>(
      req,
      {
        page: "optional|number|integer|min:1|max:100000",
        limit: "optional|number|integer|min:1|max:100",
        search: "optional|string|max:200",
      }
    )
    let all
    try {
      all = await LimitsService.all()
    } catch (error) {
      if (!limitsOff(error)) throw error
      res.json(
        createSuccessResponse({
          enabled: false,
          reason: (error as Error).message,
          defaults: null,
          tenants: [],
          total: 0,
          page,
          limit,
        })
      )
      return
    }
    let ids = Object.keys(all.tenants)
    const needle = search.trim().toLowerCase()
    if (needle) {
      const people = new Set(
        (await LimitsService.people(search.trim(), 1000)).map((p) => p.id)
      )
      ids = ids.filter((t) => people.has(t) || t.toLowerCase().includes(needle))
    }
    const shown = ids.slice((page - 1) * limit, page * limit)
    const who = await LimitsService.describe(shown)
    res.json(
      createSuccessResponse({
        enabled: true,
        reason: null,
        defaults: all.defaults,
        tenants: shown.map((tenant) => ({
          tenant,
          who: who.get(tenant),
          settings: all.tenants[tenant],
        })),
        total: ids.length,
        page,
        limit,
      })
    )
  }

  /** People to set limits for: those with none of their own yet are found here. */
  static people = async (req: Request, res: Response) => {
    const { search } = await checkQuery<{ search: string }>(req, {
      search: "required|string|min:2|max:200",
    })
    res.json(createSuccessResponse(await LimitsService.people(search.trim())))
  }

  /** One tenant: its own settings, what applies to it, and its usage. */
  static get = async (req: Request, res: Response) => {
    const tenant = checkTenant(param(req, "tenant"))
    const [limits, usage, who] = await Promise.all([
      LimitsService.get(tenant),
      LimitsService.usage(tenant),
      LimitsService.describe([tenant]),
    ])
    const person = who.get(tenant)
    res.json(
      createSuccessResponse({
        tenant,
        who: person,
        settings: limits.settings ?? {},
        effective: limits.effective,
        usage: {
          bytes: usage.bytes,
          objects: usage.objects,
          maxBytes: usage.maxBytes,
          maxObjects: usage.maxObjects,
        },
        // What this server counted in the person's buckets: uploads made in the dashboard are only here
        inBuckets:
          person?.kind === "user"
            ? await LimitsService.inBuckets(tenant)
            : null,
      })
    )
  }

  /** Changes some settings: a number sets it, null puts it back to the default, what is left out stays. */
  static change = async (req: Request, res: Response) => {
    const tenant = checkTenant(param(req, "tenant"))
    const input = checkSettings(req.body)
    const { before, after } = await LimitsService.change(tenant, input)
    const who = (await LimitsService.describe([tenant])).get(tenant)
    await ActivityService.record(
      req,
      Object.keys(after).length ? "limits.update" : "limits.reset",
      { type: "tenant", id: tenant, name: nameOf(tenant, who) },
      { tenant, changes: changes(before, after) || "nothing" }
    )
    res.json(
      createSuccessResponse(
        { tenant, settings: after },
        Object.keys(after).length ? "Limits saved" : "Back to the defaults"
      )
    )
  }

  /** Back to the defaults. */
  static reset = async (req: Request, res: Response) => {
    const tenant = checkTenant(param(req, "tenant"))
    const before = (await LimitsService.get(tenant)).settings ?? {}
    await LimitsService.reset(tenant)
    const who = (await LimitsService.describe([tenant])).get(tenant)
    await ActivityService.record(
      req,
      "limits.reset",
      { type: "tenant", id: tenant, name: nameOf(tenant, who) },
      { tenant, changes: changes(before, {}) || "nothing" }
    )
    res.json(createSuccessResponse({ tenant }, "Back to the defaults"))
  }

  /** The asker's own storage quota and usage, and the limits that apply to them. Read only. */
  static mine = async (req: Request, res: Response) => {
    const tenant = req.user!.id
    try {
      const [limits, usage, inBuckets] = await Promise.all([
        LimitsService.get(tenant),
        LimitsService.usage(tenant),
        LimitsService.inBuckets(tenant),
      ])
      res.json(
        createSuccessResponse({
          enabled: true,
          effective: limits.effective,
          own: limits.settings !== null,
          usage: {
            bytes: usage.bytes,
            objects: usage.objects,
            maxBytes: usage.maxBytes,
            maxObjects: usage.maxObjects,
          },
          inBuckets,
        })
      )
    } catch (error) {
      if (!limitsOff(error)) throw error
      res.json(createSuccessResponse({ enabled: false }))
    }
  }

  /** Tells the engine whose every bucket is, now (it is also done once at start): see services/storage/owners.ts. */
  static syncOwners = async (_req: Request, res: Response) => {
    const summary = await OwnersService.sync({ force: true })
    res.json(createSuccessResponse({ summary }))
  }
}

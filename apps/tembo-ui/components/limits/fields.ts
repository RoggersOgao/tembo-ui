// The engine's settings, in the words and units a person sets them in. The engine keeps bytes, requests per second
// and fractions; the form shows GB, MB/s and percent, and turns them back before they are sent.
import type {
  Effective,
  RateClass,
  SettingField,
  Settings,
  Who,
} from "@/lib/api/limits.api"
import { formatBytes, formatNumber } from "@/lib/format"

const MB = 1024 ** 2
const GB = 1024 ** 3

export interface FieldInfo {
  field: SettingField
  label: string
  unit: string
  hint?: string
  /** What one of the form's units is in the engine's. */
  scale: number
  /** Only whole numbers, in the engine's units. */
  whole?: boolean
  /** Where it is in what applies. */
  read: (e: Effective) => number
  /** 0 means no limit (all but the access key share). */
  zeroIsNone?: boolean
  max?: number
  /** For a burst: the speed it is a burst of. With no speed limit, there is no burst to speak of. */
  speed?: (e: Effective) => number
}

const rate = (
  c: RateClass,
  part: "perSec" | "burst"
): ((e: Effective) => number) => {
  return (e) => e.rates[c][part]
}

export const GROUPS: { title: string; hint: string; fields: FieldInfo[] }[] = [
  {
    title: "Storage",
    hint: "Everything the person keeps, in all of their buckets: older versions and what only a snapshot keeps count too. Empty: the default. 0: no limit.",
    fields: [
      {
        field: "maxBytes",
        label: "Storage quota",
        unit: "GB",
        scale: GB,
        whole: true,
        read: (e) => e.maxBytes,
        zeroIsNone: true,
      },
      {
        field: "maxObjects",
        label: "Files",
        unit: "files",
        scale: 1,
        whole: true,
        read: (e) => e.maxObjects,
        zeroIsNone: true,
      },
    ],
  },
  {
    title: "Requests",
    hint: "For the whole server, all nodes together. A burst is how many may come at once before the rate holds them back; empty, it is one second's worth. Over the limit, the server answers “slow down”.",
    fields: [
      {
        field: "readPerSec",
        label: "Reads",
        unit: "per second",
        scale: 1,
        read: rate("read", "perSec"),
        zeroIsNone: true,
      },
      {
        field: "readBurst",
        label: "Reads in a burst",
        unit: "requests",
        scale: 1,
        read: rate("read", "burst"),
      },
      {
        field: "writePerSec",
        label: "Writes",
        unit: "per second",
        scale: 1,
        read: rate("write", "perSec"),
        zeroIsNone: true,
      },
      {
        field: "writeBurst",
        label: "Writes in a burst",
        unit: "requests",
        scale: 1,
        read: rate("write", "burst"),
      },
      {
        field: "listPerSec",
        label: "Listings and searches",
        unit: "per second",
        hint: "Listing files, SELECT, pictures made from files",
        scale: 1,
        read: rate("list", "perSec"),
        zeroIsNone: true,
      },
      {
        field: "listBurst",
        label: "Listings in a burst",
        unit: "requests",
        scale: 1,
        read: rate("list", "burst"),
      },
      {
        field: "inflight",
        label: "Requests at once",
        unit: "per node",
        hint: "More wait a moment for a turn",
        scale: 1,
        whole: true,
        read: (e) => e.inflight,
        zeroIsNone: true,
        max: 1_000_000,
      },
      {
        field: "keyShare",
        label: "One access key may use",
        unit: "%",
        hint: "Of the rates above, so one script cannot use them all",
        scale: 0.01,
        read: (e) => e.keyShare,
        max: 1,
      },
    ],
  },
  {
    title: "Bandwidth",
    hint: "Large transfers slow down instead of failing.",
    fields: [
      {
        field: "uploadBytesPerSec",
        label: "Upload speed",
        unit: "MB/s",
        scale: MB,
        read: rate("upload", "perSec"),
        zeroIsNone: true,
      },
      {
        field: "uploadBurstBytes",
        label: "Upload burst",
        unit: "MB",
        scale: MB,
        read: rate("upload", "burst"),
        speed: rate("upload", "perSec"),
      },
      {
        field: "downloadBytesPerSec",
        label: "Download speed",
        unit: "MB/s",
        scale: MB,
        read: rate("download", "perSec"),
        zeroIsNone: true,
      },
      {
        field: "downloadBurstBytes",
        label: "Download burst",
        unit: "MB",
        scale: MB,
        read: rate("download", "burst"),
        speed: rate("download", "perSec"),
      },
    ],
  },
]

export const FIELDS = GROUPS.flatMap((g) => g.fields)

const trim = (n: number) => Number(n.toFixed(n >= 100 ? 0 : 2))

/** A value of the engine's, as the form shows it. */
export const toForm = (info: FieldInfo, value: number) =>
  String(trim(value / info.scale))

/** A value of the engine's, in words: "10 GB", "100 per second", "No limit". `applies`: what the rest is, if known. */
export function say(
  info: FieldInfo,
  value: number,
  applies?: Effective
): string {
  if (info.zeroIsNone && value === 0) return "No limit"
  if (info.speed && applies && info.speed(applies) === 0) return "No limit"
  switch (info.unit) {
    case "GB":
    case "MB":
      return formatBytes(value)
    case "MB/s":
      return `${formatBytes(value)}/s`
    case "%":
      return `${trim(value * 100)}%`
    case "files":
      return `${formatNumber(value)} files`
    default:
      return `${formatNumber(trim(value))} ${info.unit}`
  }
}

/**
 * What the form holds, as changes for the server: a number sets a field, null puts it back to the default. An error
 * names the field it is about.
 */
export function fromForm(
  values: Partial<Record<SettingField, string>>
):
  | { ok: true; changes: Partial<Record<SettingField, number | null>> }
  | { ok: false; field: SettingField; message: string } {
  const changes: Partial<Record<SettingField, number | null>> = {}
  for (const info of FIELDS) {
    const text = (values[info.field] ?? "").trim().replace(/,/g, "")
    if (!text) {
      changes[info.field] = null
      continue
    }
    const n = Number(text)
    if (!Number.isFinite(n) || n < 0)
      return {
        ok: false,
        field: info.field,
        message: "Use a number of at least 0",
      }
    let value = n * info.scale
    if (info.whole) {
      if (info.scale === 1 && !Number.isInteger(n))
        return { ok: false, field: info.field, message: "Use a whole number" }
      value = Math.round(value)
    }
    if (info.field === "keyShare" && !(value > 0 && value <= 1))
      return {
        ok: false,
        field: info.field,
        message: "Use more than 0 and at most 100",
      }
    if (info.max !== undefined && value > info.max)
      return {
        ok: false,
        field: info.field,
        message: `At most ${say(info, info.max)}`,
      }
    if (value > Number.MAX_SAFE_INTEGER)
      return { ok: false, field: info.field, message: "That is too large" }
    changes[info.field] = value
  }
  return { ok: true, changes }
}

/** The form's starting values: the person's own settings; empty where the default applies. */
export const formOf = (settings: Settings) =>
  Object.fromEntries(
    FIELDS.map((info) => {
      const v = settings[info.field]
      return [info.field, v === undefined ? "" : toForm(info, v)]
    })
  ) as Partial<Record<SettingField, string>>

/** Who a tenant is, for a list. */
export function nameOf(tenant: string, who: Who | undefined) {
  switch (who?.kind) {
    case "user":
      return {
        title: who.name || who.email || tenant,
        detail: who.name && who.email ? who.email : "Person",
      }
    case "visitors":
      return {
        title: `Visitors of ${who.bucket}`,
        detail: "Requests nobody signed, to a public bucket",
      }
    case "unknown-visitors":
      return {
        title: "Visitors of unknown buckets",
        detail: "Requests nobody signed, to buckets that are not there",
      }
    default:
      return { title: tenant, detail: "Not someone this dashboard knows" }
  }
}

/** A few words on what someone's own settings are: "10 GB · 1,000 files · reads 100 per second". */
export function summary(settings: Settings): string {
  const parts = FIELDS.filter((f) => settings[f.field] !== undefined).map(
    (f) => {
      const text = say(f, settings[f.field]!)
      return f.field === "maxBytes" || f.field === "maxObjects"
        ? text
        : `${f.label.toLowerCase()} ${text}`
    }
  )
  return parts.slice(0, 4).join(" · ") + (parts.length > 4 ? " · …" : "")
}

import {
  PenLine,
  Archive,
  ArchiveRestore,
  ArchiveX,
  Camera,
  CalendarClock,
  Download,
  FolderInput,
  FolderPlus,
  Gauge,
  History,
  KeyRound,
  Layers,
  Link2,
  ScrollText,
  Server,
  Snowflake,
  SlidersHorizontal,
  Trash2,
  Upload,
  type LucideIcon,
} from "lucide-react"
import { formatDateTime, timeAgo } from "@/lib/format"
import type { Activity } from "@/lib/api/account.api"

const ACTIONS: Record<string, { label: string; icon: LucideIcon }> = {
  "bucket.create": { label: "Created bucket", icon: Archive },
  "bucket.update": {
    label: "Changed the settings of",
    icon: SlidersHorizontal,
  },
  "bucket.empty": { label: "Emptied", icon: ArchiveX },
  "bucket.delete": { label: "Deleted bucket", icon: Trash2 },
  "object.upload": { label: "Uploaded", icon: Upload },
  "object.download": { label: "Downloaded", icon: Download },
  "object.share": { label: "Made a link to", icon: Link2 },
  "object.delete": { label: "Deleted", icon: Trash2 },
  "object.rename": { label: "Renamed a file to", icon: PenLine },
  "object.transaction": {
    label: "Changed several files at once in",
    icon: Layers,
  },
  "object.restore": { label: "Restored", icon: History },
  "object.purge": { label: "Deleted for good", icon: Trash2 },
  "folder.create": { label: "Created folder", icon: FolderPlus },
  "folder.rename": { label: "Renamed a folder to", icon: PenLine },
  "object.move": { label: "Moved", icon: FolderInput },
  "key.create": { label: "Created access key", icon: KeyRound },
  "key.revoke": { label: "Revoked access key", icon: KeyRound },
  "object.storage-class": {
    label: "Changed the storage class of",
    icon: Snowflake,
  },
  "object.unarchive": { label: "Unarchived", icon: Snowflake },
  "kms.create": { label: "Made KMS key", icon: KeyRound },
  "kms.update": { label: "Turned on or off KMS key", icon: KeyRound },
  "remote.create": { label: "Added server", icon: Server },
  "remote.delete": { label: "Removed server", icon: Server },
  "cluster.member": { label: "Changed the state of", icon: Server },
  "cluster.repair": { label: "Started a repair of the", icon: Server },
  "cluster.erasure": { label: "Changed erasure coding of", icon: Layers },
  "snapshot.create": { label: "Took a snapshot of", icon: Camera },
  "snapshot.delete": { label: "Deleted a snapshot of", icon: Trash2 },
  "snapshot.restore": {
    label: "Restored files from a snapshot into",
    icon: ArchiveRestore,
  },
  "snapshot.schedule": {
    label: "Changed the snapshot schedule of",
    icon: CalendarClock,
  },
  "audit.retention": {
    label: "Changed how long the audit log keeps",
    icon: ScrollText,
  },
  "audit.export": { label: "Exported the", icon: ScrollText },
  "audit.bundle": { label: "Downloaded a bundle of the", icon: ScrollText },
  "limits.update": { label: "Changed the limits of", icon: Gauge },
  "limits.reset": { label: "Reset to the defaults the limits of", icon: Gauge },
}

export const actionOf = (action: string) =>
  ACTIONS[action] ?? { label: action, icon: Archive }

export function ActionText({ activity }: { activity: Activity }) {
  const { label, icon: Icon } = actionOf(activity.action)
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted">
        <Icon aria-hidden="true" className="size-3.5" />
      </span>
      <span className="min-w-0 truncate">
        <span className="text-muted-foreground">{label}</span>{" "}
        <span className="font-medium">{activity.metadata?.name}</span>
      </span>
    </span>
  )
}

export function ActivityLine({ activity }: { activity: Activity }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <ActionText activity={activity} />
      <time
        dateTime={activity.createdAt}
        title={formatDateTime(activity.createdAt)}
        className="shrink-0 text-xs text-muted-foreground"
      >
        {timeAgo(activity.createdAt)}
      </time>
    </div>
  )
}

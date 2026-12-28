// services/storage/cluster.ts
//
// The engine's cluster, as its admin API shows it (`/_tembo/cluster…`): members, where files are, repair, and erasure
// coding. Every shape here is the engine's (crates/tembo-s3-api/src/cluster/mod.rs `report()` and `locate()`, and
// cluster/erasure/admin.rs). Alone, the engine answers 404 "this server is not part of a cluster": that is a state, not
// an error.

import { ErrorCode } from "@intellisirn/api-utils"

import { HttpError } from "../../utils/http-error"
import { control } from "./engine"

export const MEMBER_STATES = ["Up", "Draining", "Left"] as const
export type MemberState = (typeof MEMBER_STATES)[number]

/** How the last repair sweeps of one node went (node.rs `RepairStatus`). */
export interface RepairStatus {
  running: boolean
  epoch: number
  lastStartedMs: number
  lastFinishedMs: number
  keysChecked: number
  keysPushed: number
  keysHandedOff: number
  tombsForgotten: number
  /** Keys whose owners could not all be asked in the last sweep. */
  backlog: number
  lastError: string | null
}

/** What one node says about itself (node.rs `NodeStatus`). Missing when it does not answer. */
export interface NodeStatus {
  id: number
  addr: string
  raftRole: string
  raftLeader: number | null
  raftTerm: number
  raftApplied: number | null
  layoutEpoch: number
  alive: number[]
  /** Hints waiting, by the node they are for. */
  hints: Record<string, number>
  repair: RepairStatus
  leasesHeld: number
  writes: number
  writesRefused: number
  hintsReplayed: number
  readRepairs: number
  objects: number
  bytes: number
}

export interface ClusterMember {
  id: number
  /** Its cluster port, ip:port. */
  addr: string
  zone: string | null
  rack: string | null
  weight: number
  state: MemberState
  alive: boolean
  /** It has swept its disk under the current layout. */
  synced: boolean
  /** Virtual shards it holds a copy of. */
  vshards: number
  status: NodeStatus | null
}

export interface ClusterReport {
  node: number
  clusterId: string
  copies: number
  writeQuorum: number
  readQuorum: number
  raftLeader: number | null
  placement: {
    epoch: number
    /** Virtual shards in all; each has `copies` owners. */
    vshards: number
    moving: boolean
    previousLayouts: number
  }
  members: ClusterMember[]
  repair: {
    hintsWaiting: number
    sweepBacklog: number
    membersNotAnswering: number
  }
}

export type ClusterView =
  | ({ mode: "cluster" } & ClusterReport)
  | { mode: "alone" }

/** `cluster/mod.rs` `locate()`. */
export interface Placement {
  key: string
  vshard: number
  owners: number[]
  earlierOwners: number[]
  coordinator: number | null
}

/** How one file is kept: `erasure/admin.rs` `ObjectShards`, or the replicated answer of the route. */
export type ObjectKeeping =
  | { key: string; scheme: "replicated"; owners: number[] }
  | {
      key: string
      scheme: string
      size: number
      block: number
      set: string
      stubOwners: number[]
      primary: number[]
      spares: number[]
      /** Shard index -> the nodes that hold it. */
      holders: Record<string, number[]>
    }

export interface FileLocation {
  bucket: string
  key: string
  placement: Placement
  /** Null: no such file (the placement is still where it would go), or the engine could not say. */
  keeping: ObjectKeeping | null
  /** The file is in the cold store (`TEMBO_COLD_DIR`). */
  cold: boolean
  found: boolean
  /** Why it is not known whether the file is there, such as too few nodes answering. */
  problem: string | null
}

type Scheme = "replicated" | { scheme: string; toleratesDown: number }

export interface ErasureProgress {
  running: boolean
  passes: number
  lastStartedMs: number
  lastFinishedMs: number
  objectsChecked: number
  objectsHealthy: number
  objectsDegraded: number
  objectsUnrecoverable: number
  setsChecked: number
  lastError: string | null
  /** Conversions after a policy changed, by bucket (`*` for the default) and space. */
  converting: Record<
    string,
    {
      policy: string
      generation: number
      scanned: number
      converted: number
      done: boolean
    }
  >
}

/** `erasure/admin.rs` `report()`. */
export interface ErasureReport {
  default: Scheme
  cold: Scheme
  minSize: number
  block: number
  writeShardsBeyondK: number
  repairBytesPerSec: number
  rebuildAfterSecs: number
  graceSecs: number
  sweepEverySecs: number
  scrubEverySecs: number | null
  stubCopies: number
  buckets: Record<
    string,
    {
      policy: string
      generation: number
      setMs: number
      toleratesDown: number | null
    }
  >
  objectsDegraded: number
  objectsUnrecoverable: number
  totals: Record<string, number>
  nodes: {
    node: number
    counters: Record<string, number>
    progress: ErasureProgress
  }[]
}

export type ErasureView =
  | ({ mode: "cluster" } & ErasureReport)
  | { mode: "alone" }

/** The engine said 404: alone (no cluster), or no such file. */
const notThere = (error: unknown) =>
  error instanceof HttpError && error.code === ErrorCode.NOT_FOUND

export const cluster = {
  async report(): Promise<ClusterView> {
    try {
      const report = await control<ClusterReport>("read the cluster", "cluster")
      return { mode: "cluster", ...report }
    } catch (error) {
      if (notThere(error)) return { mode: "alone" }
      throw error
    }
  },

  /** Where a file is, and how it is kept: copies, or erasure-coded shards. */
  async locate(bucket: string, key: string): Promise<FileLocation> {
    const core = `${bucket}/${key}`
    const placement = await control<Placement>(
      "find where a file is kept",
      `cluster/placement?key=${encodeURIComponent(core)}`
    )
    const keeping = async (space: "main" | "cold") =>
      control<ObjectKeeping>(
        "read how a file is kept",
        `cluster/erasure/object?key=${encodeURIComponent(core)}${space === "cold" ? "&space=cold" : ""}`
      )
    for (const space of ["main", "cold"] as const) {
      try {
        const found = await keeping(space)
        return {
          bucket,
          key,
          placement,
          keeping: found,
          cold: space === "cold",
          found: true,
          problem: null,
        }
      } catch (error) {
        // Not in this store: try the other. Anything else: the placement is still worth showing, with why
        if (!notThere(error))
          return {
            bucket,
            key,
            placement,
            keeping: null,
            cold: false,
            found: false,
            problem:
              error instanceof HttpError
                ? error.message
                : "The engine could not say how it is kept",
          }
      }
    }
    return {
      bucket,
      key,
      placement,
      keeping: null,
      cold: false,
      found: false,
      problem: null,
    }
  },

  /** Asks every node to sweep now. The engine answers 202 at once. */
  repair: () =>
    control<unknown>("start a repair", "cluster/repair", {
      method: "POST",
      timeoutMs: 60_000,
    }),

  /** Answers the new report, or 409 with the engine's reason. */
  setMemberState: (id: number, state: MemberState) =>
    control<ClusterReport>(
      "change a member of the cluster",
      `cluster/members/${id}`,
      { method: "POST", body: { state }, timeoutMs: 30_000 }
    ),

  async erasure(): Promise<ErasureView> {
    try {
      const report = await control<ErasureReport>(
        "read erasure coding",
        "cluster/erasure"
      )
      return { mode: "cluster", ...report }
    } catch (error) {
      if (notThere(error)) return { mode: "alone" }
      throw error
    }
  },

  /** A bucket's own policy: `EC:k+m` or `replicated`; null goes back to the cluster's default. */
  setBucketPolicy: (bucket: string, policy: string | null) =>
    control<{
      bucket: string
      record: { policy: string; generation: number; setMs: number } | null
      toleratesDown: number | null
    }>(
      "change how a bucket is kept",
      `cluster/erasure/buckets/${encodeURIComponent(bucket)}`,
      policy === null
        ? { method: "DELETE" }
        : { method: "PUT", body: { policy } }
    ),
}

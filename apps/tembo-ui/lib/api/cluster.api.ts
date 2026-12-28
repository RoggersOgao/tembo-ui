// The engine's cluster, through our server (only for the people who run it). The shapes are the engine's:
// crates/tembo-s3-api/src/cluster/mod.rs `report()` / `locate()` and cluster/erasure/admin.rs.
import { api, query } from "./client"

export type MemberState = "Up" | "Draining" | "Left"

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
  repair: {
    running: boolean
    epoch: number
    lastStartedMs: number
    lastFinishedMs: number
    keysChecked: number
    keysPushed: number
    keysHandedOff: number
    tombsForgotten: number
    backlog: number
    lastError: string | null
  }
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
  addr: string
  zone: string | null
  rack: string | null
  weight: number
  state: MemberState
  alive: boolean
  synced: boolean
  /** Virtual shards it holds a copy of. */
  vshards: number
  /** Null when it does not answer. */
  status: NodeStatus | null
}

export interface ClusterReport {
  mode: "cluster"
  node: number
  clusterId: string
  copies: number
  writeQuorum: number
  readQuorum: number
  raftLeader: number | null
  placement: {
    epoch: number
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

export type ClusterView = ClusterReport | { mode: "alone" }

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
      holders: Record<string, number[]>
    }

export interface FileLocation {
  bucket: string
  key: string
  placement: {
    key: string
    vshard: number
    owners: number[]
    earlierOwners: number[]
    coordinator: number | null
  }
  keeping: ObjectKeeping | null
  cold: boolean
  found: boolean
  /** Why it is not known whether the file is there. */
  problem: string | null
}

export type ErasureScheme =
  | "replicated"
  | { scheme: string; toleratesDown: number }

export interface ErasureNode {
  node: number
  counters: Record<string, number>
  progress: {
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
}

export interface ErasureReport {
  mode: "cluster"
  default: ErasureScheme
  cold: ErasureScheme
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
  nodes: ErasureNode[]
}

export type ErasureView = ErasureReport | { mode: "alone" }

const bucketPath = (bucket: string) =>
  `/cluster/erasure/buckets/${encodeURIComponent(bucket)}`

export const clusterApi = {
  report: (signal?: AbortSignal) => api.get<ClusterView>("/cluster", signal),
  locate: (bucket: string, key: string, signal?: AbortSignal) =>
    api.get<FileLocation>(
      `/cluster/placement${query({ bucket, key })}`,
      signal
    ),
  repair: () => api.post<{ started: boolean }>("/cluster/repair"),
  setMemberState: (id: number, state: MemberState) =>
    api.post<ClusterReport>(`/cluster/members/${id}`, { state }),
  erasure: (signal?: AbortSignal) =>
    api.get<ErasureView>("/cluster/erasure", signal),
  setBucketPolicy: (bucket: string, policy: string) =>
    api.post<unknown>(bucketPath(bucket), { policy }),
  clearBucketPolicy: (bucket: string) =>
    api.delete<unknown>(bucketPath(bucket)),
}

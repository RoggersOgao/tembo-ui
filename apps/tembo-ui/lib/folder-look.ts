// How a folder looks: an artwork (the pattern on its front) and an accent colour (its glow, badge and edge). A bucket
// gets a pair worked out from its id, so every folder is already a little different, and the same one every time.
// From the configurator, where projects can also save a pair of their own.

export const FOLDER_ARTS = [
  "aurora",
  "ember",
  "dusk",
  "glacier",
  "verdant",
] as const
export const FOLDER_ACCENTS = [
  "blue",
  "violet",
  "teal",
  "emerald",
  "amber",
  "rose",
  "slate",
] as const

export type FolderArtKey = (typeof FOLDER_ARTS)[number]
export type FolderAccentKey = (typeof FOLDER_ACCENTS)[number]

/** `main` lights the glow, badge and top edge. `partner` is a neighbour that sits well beside it on the folder's grey. */
export const ACCENTS: Record<
  FolderAccentKey,
  { label: string; main: string; partner: string }
> = {
  blue: { label: "Blue", main: "#3b82f6", partner: "#22d3ee" },
  violet: { label: "Violet", main: "#8b5cf6", partner: "#f472b6" },
  teal: { label: "Teal", main: "#14b8a6", partner: "#38bdf8" },
  emerald: { label: "Emerald", main: "#10b981", partner: "#a3e635" },
  amber: { label: "Amber", main: "#f59e0b", partner: "#fb7185" },
  rose: { label: "Rose", main: "#f43f5e", partner: "#fb923c" },
  slate: { label: "Slate", main: "#94a3b8", partner: "#cbd5e1" },
}

export const ART_LABELS: Record<FolderArtKey, string> = {
  aurora: "Aurora",
  ember: "Ember",
  dusk: "Dusk",
  glacier: "Glacier",
  verdant: "Verdant",
}

/** A small stable integer for a string (FNV-1a). */
export function hashSeed(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++)
    h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

const isArt = (v: unknown): v is FolderArtKey =>
  typeof v === "string" && (FOLDER_ARTS as readonly string[]).includes(v)
const isAccent = (v: unknown): v is FolderAccentKey =>
  typeof v === "string" && (FOLDER_ACCENTS as readonly string[]).includes(v)

/** What a folder wears: what was saved, or else a choice made from the project's id. */
export function folderLook(
  seed: string,
  art?: string | null,
  accent?: string | null
) {
  const h = hashSeed(seed)
  return {
    art: isArt(art) ? art : FOLDER_ARTS[h % FOLDER_ARTS.length]!,
    accent: isAccent(accent)
      ? accent
      : FOLDER_ACCENTS[(h >>> 8) % FOLDER_ACCENTS.length]!,
    /** The arrangement of the artwork: different for every project, even with the same preset. */
    seed: h % 997,
  }
}

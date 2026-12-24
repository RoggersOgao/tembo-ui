// Small pictures of what files hold, as a Linux file manager's thumbnailers make them: a frame of a video and a scaled
// image with ffmpeg, the first page of a PDF with pdftoppm, an office document through LibreOffice, the first lines of
// a text. Each is made once per version of a file (its ETag) and kept on disk.
//
// These tools read what people upload, so each runs held in: ffmpeg only with the demuxers of images and videos (not
// playlists or lists of files, which could make it fetch other addresses or read files of this machine) and only over
// http; every tool with a time limit; files read whole only up to a size; a few jobs at a time.

import { execFile } from "child_process"
import { createHash } from "crypto"
import { createWriteStream, existsSync } from "fs"
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  unlink,
  rename,
  writeFile,
} from "fs/promises"
import { tmpdir } from "os"
import { delimiter, join } from "path"
import { pipeline } from "stream/promises"
import { Transform } from "stream"
import { logger } from "@intellisirn/logger"

import { ENV } from "../../config/config"
import { engine } from "./engine"

export type ThumbnailKind = "image" | "video" | "pdf" | "office" | "text"

/** The widths made: a row of a list, a card, and a file opened at the side. Anything asked for is rounded up to one of them. */
export const WIDTHS = [96, 320, 640] as const

const DIR = ENV.TEMBO_THUMBNAIL_DIR || join(tmpdir(), "tembo-thumbnails")
/** Kept at most; the oldest go first. */
const MAX_KEPT = 5_000
const LIMIT = { pdf: 64 << 20, office: 32 << 20, text: 4 << 10 } as const
const TIMEOUT_MS = { ffmpeg: 20_000, pdftoppm: 20_000, office: 60_000 } as const
/** The text pictures' font: where Arch Linux keeps it, then where Debian (the Docker image) does. */
const FONT =
  [
    "/usr/share/fonts/TTF/DejaVuSansMono.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
  ].find((f) => existsSync(f)) ??
  "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
/** Changed when pictures are drawn differently, so the ones kept from before are made again. */
const LOOK = 3

/** The programs each kind is made with. A kind whose programs are not all installed has no pictures. */
const NEEDS: Record<ThumbnailKind, string[]> = {
  image: ["ffmpeg"],
  video: ["ffmpeg"],
  text: ["ffmpeg"],
  pdf: ["pdftoppm", "ffmpeg"],
  office: ["soffice", "pdftoppm", "ffmpeg"],
}
const installed = (cmd: string) =>
  (process.env.PATH ?? "/usr/bin:/bin")
    .split(delimiter)
    .some((dir) => dir && existsSync(join(dir, cmd)))
const TOOLS = Object.fromEntries(
  [...new Set(Object.values(NEEDS).flat())].map((cmd) => [cmd, installed(cmd)])
) as Record<string, boolean>
/** Kept with the pictures: the programs that were installed when the failures beside it were recorded. */
const TOOLS_FILE = "tools.json"

/**
 * Once per start. Logs the programs that are missing, and when the installed ones are not those of the last start, forgets
 * the files that could not be made: an image server that ran without ffmpeg marked every file it tried as having no
 * picture, and they kept none after ffmpeg came.
 */
let prepared: Promise<void> | null = null
function prepare(): Promise<void> {
  prepared ??= (async () => {
    const missing = Object.keys(TOOLS).filter((cmd) => !TOOLS[cmd])
    if (missing.length > 0) {
      const without = (Object.keys(NEEDS) as ThumbnailKind[]).filter((kind) =>
        NEEDS[kind].some((cmd) => !TOOLS[cmd])
      )
      logger.warn(
        "Some file previews cannot be made: programs are not installed",
        { missing, without }
      )
    }
    await mkdir(DIR, { recursive: true })
    const now = JSON.stringify(TOOLS)
    const before = await readFile(join(DIR, TOOLS_FILE), "utf8").catch(
      () => null
    )
    if (before !== now) {
      const names = await readdir(DIR).catch(() => [] as string[])
      const forgotten = names.filter((n) => n.endsWith(".none"))
      await Promise.all(
        forgotten.map((n) => unlink(join(DIR, n)).catch(() => undefined))
      )
      await writeFile(join(DIR, TOOLS_FILE), now)
      if (forgotten.length > 0)
        logger.info(
          "Previews that could not be made will be tried again: the installed programs changed",
          { files: forgotten.length }
        )
    }
  })().catch((error) =>
    logger.warn("The previews folder could not be prepared", {
      error: (error as Error).message,
    })
  )
  return prepared
}

const IMAGE_DEMUXERS =
  "image2,png_pipe,jpeg_pipe,webp_pipe,gif,gif_pipe,bmp_pipe,tiff_pipe,qoi_pipe,pam_pipe,ppm_pipe,psd_pipe"
const VIDEO_DEMUXERS =
  "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,flv,ogg,asf,mpeg"

const EXTENSIONS: Record<ThumbnailKind, string[]> = {
  image: [
    "jpg",
    "jpeg",
    "png",
    "gif",
    "webp",
    "bmp",
    "tif",
    "tiff",
    "avif",
    "qoi",
  ],
  video: [
    "mp4",
    "m4v",
    "mov",
    "mkv",
    "webm",
    "avi",
    "ts",
    "flv",
    "ogv",
    "wmv",
    "mpg",
    "mpeg",
    "3gp",
  ],
  pdf: ["pdf"],
  office: [
    "doc",
    "docx",
    "odt",
    "rtf",
    "xls",
    "xlsx",
    "ods",
    "csv",
    "ppt",
    "pptx",
    "odp",
  ],
  text: [
    "txt",
    "md",
    "json",
    "yaml",
    "yml",
    "toml",
    "xml",
    "html",
    "css",
    "js",
    "ts",
    "tsx",
    "jsx",
    "py",
    "rs",
    "go",
    "java",
    "c",
    "h",
    "cpp",
    "sh",
    "sql",
    "log",
    "ini",
    "env",
  ],
}

/** What kind of picture a file can have, from its type or else its name; null for none. */
export function thumbnailKind(
  key: string,
  contentType?: string
): ThumbnailKind | null {
  const type = (contentType ?? "").split(";")[0]!.trim().toLowerCase()
  if (type === "image/svg+xml") return null // drawn by the browser itself, never by these tools
  if (type.startsWith("image/")) return "image"
  if (type.startsWith("video/")) return "video"
  if (type === "application/pdf") return "pdf"
  if (type.startsWith("text/") || type === "application/json") return "text"
  const ext = key.toLowerCase().split(".").pop() ?? ""
  for (const [kind, list] of Object.entries(EXTENSIONS) as [
    ThumbnailKind,
    string[],
  ][])
    if (list.includes(ext)) return kind
  return null
}

function run(cmd: string, args: string[], timeout: number): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      {
        timeout,
        killSignal: "SIGKILL",
        maxBuffer: 1 << 20,
        env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: tmpdir() },
      },
      (error, _out, err) =>
        error
          ? reject(
              new Error(
                `${cmd}: ${error.message.split("\n")[0]} ${String(err).slice(-300)}`
              )
            )
          : resolve()
    )
  })
}

/** A few jobs at a time: each can take a core and a few hundred megabytes. LibreOffice, one at a time. */
function limiter(slots: number) {
  let busy = 0
  const waiting: (() => void)[] = []
  return async <T>(job: () => Promise<T>): Promise<T> => {
    if (busy >= slots) await new Promise<void>((go) => waiting.push(go))
    busy++
    try {
      return await job()
    } finally {
      busy--
      waiting.shift()?.()
    }
  }
}
const jobs = limiter(2)
const office = limiter(1)

/** Copies at most `limit` bytes of a file of the bucket to `to`. False when it is larger. */
async function download(
  bucket: string,
  key: string,
  to: string,
  limit: number
): Promise<boolean> {
  const file = await engine.read(bucket, key, `bytes=0-${limit}`)
  if ((file.size ?? 0) > limit) {
    file.body.destroy()
    return false
  }
  let seen = 0
  const cap = new Transform({
    transform(chunk: Buffer, _enc, done) {
      seen += chunk.length
      done(seen > limit ? new Error("larger than allowed") : null, chunk)
    },
  })
  await pipeline(file.body, cap, createWriteStream(to))
  return true
}

/** ffmpeg, scaling the first frame it is given (after `seek`) to `width`, into a WebP picture. */
async function frame(input: string[], width: number, out: string) {
  await run(
    "ffmpeg",
    [
      "-nostdin",
      "-hide_banner",
      "-loglevel",
      "error",
      ...input,
      "-frames:v",
      "1",
      "-vf",
      `scale='min(${width},iw)':-2`,
      "-c:v",
      "libwebp",
      "-quality",
      "78",
      "-y",
      out,
    ],
    TIMEOUT_MS.ffmpeg
  )
}

async function make(
  bucket: string,
  key: string,
  kind: ThumbnailKind,
  width: number,
  out: string
): Promise<boolean> {
  const work = await mkdtemp(join(tmpdir(), "tembo-thumb-"))
  try {
    if (kind === "image" || kind === "video") {
      // Read where it is, a range at a time: a video of gigabytes is not copied for one frame
      const url = await engine.internalLink(bucket, key, 300)
      const held = [
        "-protocol_whitelist",
        "http,https,tcp,tls",
        "-format_whitelist",
        kind === "image" ? IMAGE_DEMUXERS : VIDEO_DEMUXERS,
      ]
      if (kind === "image") await frame([...held, "-i", url], width, out)
      else {
        // A second in, past a black first frame; a clip shorter than that, from its start
        try {
          await frame(["-ss", "1", ...held, "-i", url], width, out)
          if ((await stat(out)).size === 0)
            throw new Error("no frame a second in")
        } catch {
          await frame([...held, "-i", url], width, out)
        }
      }
      return true
    }
    if (kind === "text") {
      const file = await engine.read(bucket, key, `bytes=0-${LIMIT.text - 1}`)
      const chunks: Buffer[] = []
      for await (const c of file.body) chunks.push(c as Buffer)
      // Large enough to read on a page a few centimetres tall, as Finder draws them: about 26 characters a line
      const height = Math.round((width * 4) / 3)
      const size = Math.max(6, Math.round(width / 15))
      const pad = Math.round(size * 0.7)
      const columns = Math.floor((width - 2 * pad) / (size * 0.6))
      const rows = Math.floor((height - pad) / (size * 1.3))
      const text = Buffer.concat(chunks)
        .toString("utf8")
        .replace(/\r/g, "")
        .replace(/[^\P{C}\n\t]/gu, "")
        .replace(/\t/g, "  ")
        .split("\n")
        .slice(0, rows)
        .map((line) =>
          line.length > columns ? `${line.slice(0, columns - 1)}…` : line
        )
        .join("\n")
      const textFile = join(work, "text.txt")
      await writeFile(textFile, text || " ")
      await run(
        "ffmpeg",
        [
          "-nostdin",
          "-hide_banner",
          "-loglevel",
          "error",
          "-f",
          "lavfi",
          "-i",
          `color=c=white:s=${width}x${height}`,
          "-frames:v",
          "1",
          "-vf",
          `drawtext=fontfile=${FONT}:textfile=${textFile}:expansion=none:fontsize=${size}:fontcolor=0x334155:x=${pad}:y=${pad}:line_spacing=${Math.round(size * 0.3)}`,
          "-c:v",
          "libwebp",
          "-quality",
          "80",
          "-y",
          out,
        ],
        TIMEOUT_MS.ffmpeg
      )
      return true
    }
    // A PDF, or an office document made into one first
    const ext = key.toLowerCase().split(".").pop() ?? "bin"
    const source = join(
      work,
      `source.${kind === "pdf" ? "pdf" : ext.replace(/[^a-z0-9]/g, "")}`
    )
    if (
      !(await download(
        bucket,
        key,
        source,
        kind === "pdf" ? LIMIT.pdf : LIMIT.office
      ))
    )
      return false
    let pdf = source
    if (kind === "office") {
      await office(() =>
        run(
          "soffice",
          [
            `-env:UserInstallation=file://${join(work, "profile")}`,
            "--headless",
            "--norestore",
            "--convert-to",
            "pdf",
            "--outdir",
            work,
            source,
          ],
          TIMEOUT_MS.office
        )
      )
      pdf = source.replace(/\.[^.]+$/, ".pdf")
    }
    await run(
      "pdftoppm",
      [
        "-f",
        "1",
        "-l",
        "1",
        "-singlefile",
        "-png",
        "-scale-to",
        String(width * 2),
        pdf,
        join(work, "page"),
      ],
      TIMEOUT_MS.pdftoppm
    )
    await frame(
      [
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        "png_pipe,image2",
        "-i",
        join(work, "page.png"),
      ],
      width,
      out
    )
    return true
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

const making = new Map<string, Promise<string | null>>()
let made = 0

/** Leaves the newest `MAX_KEPT`. */
async function prune() {
  const names = (await readdir(DIR).catch(() => [] as string[])).filter(
    (n) => n !== TOOLS_FILE
  )
  if (names.length <= MAX_KEPT) return
  const dated = await Promise.all(
    names.map(async (n) => ({
      n,
      t: (await stat(join(DIR, n)).catch(() => null))?.mtimeMs ?? 0,
    }))
  )
  dated.sort((a, b) => a.t - b.t)
  await Promise.all(
    dated
      .slice(0, names.length - MAX_KEPT)
      .map((d) => unlink(join(DIR, d.n)).catch(() => undefined))
  )
}

/**
 * The path of the picture of this version of a file, made now if need be. Null when it cannot have one (a kind with no
 * thumbnailer, too large, or the tool failed on it).
 */
export async function thumbnail(
  bucket: string,
  key: string,
  etag: string,
  contentType: string,
  askedWidth: number
): Promise<string | null> {
  const kind = thumbnailKind(key, contentType)
  if (!kind) return null
  await prepare()
  // Not a failure of this file: nothing is recorded, and it gets its picture once the program is installed
  if (NEEDS[kind].some((cmd) => !TOOLS[cmd])) return null
  const width = WIDTHS.find((w) => w >= askedWidth) ?? WIDTHS.at(-1)!
  const name = createHash("sha256")
    .update(`${LOOK}\0${bucket}\0${key}\0${etag}\0${width}`)
    .digest("hex")
  const path = join(DIR, `${name}.webp`)
  const failed = join(DIR, `${name}.none`)
  if (
    await stat(path).then(
      (s) => s.size > 0,
      () => false
    )
  )
    return path
  if (
    await stat(failed).then(
      () => true,
      () => false
    )
  )
    return null

  let pending = making.get(name)
  if (!pending) {
    pending = jobs(async () => {
      await mkdir(DIR, { recursive: true })
      const partial = `${path}.${process.pid}.part.webp`
      try {
        const ok = await make(bucket, key, kind, width, partial)
        if (ok && (await stat(partial)).size > 0) {
          await rename(partial, path)
          if (++made % 200 === 0) void prune()
          return path
        }
      } catch (error) {
        logger.warn("A thumbnail could not be made", {
          kind,
          error: (error as Error).message.slice(0, 300),
        })
      }
      await unlink(partial).catch(() => undefined)
      // Not tried again for this version of the file
      await writeFile(failed, "").catch(() => undefined)
      return null
    }).finally(() => making.delete(name))
    making.set(name, pending)
  }
  return pending
}

/**
 * The whole of an office document (Word, Excel, PowerPoint, OpenDocument, RTF) as a PDF, made with LibreOffice and
 * kept beside the pictures, so it can be read in the page like any PDF. Null when it is not one, LibreOffice is not
 * installed, the file is too large or the conversion failed (which is not tried again for this version).
 */
export async function documentPdf(
  bucket: string,
  key: string,
  etag: string,
  contentType: string
): Promise<string | null> {
  if (thumbnailKind(key, contentType) !== "office") return null
  await prepare()
  if (!TOOLS.soffice) return null
  const name = createHash("sha256")
    .update(`${LOOK}\0pdf\0${bucket}\0${key}\0${etag}`)
    .digest("hex")
  const path = join(DIR, `${name}.pdf`)
  const failed = join(DIR, `${name}.pdf.none`)
  if (
    await stat(path).then(
      (s) => s.size > 0,
      () => false
    )
  )
    return path
  if (
    await stat(failed).then(
      () => true,
      () => false
    )
  )
    return null

  let pending = making.get(`pdf:${name}`)
  if (!pending) {
    pending = jobs(async () => {
      await mkdir(DIR, { recursive: true })
      const work = await mkdtemp(join(tmpdir(), "tembo-doc-"))
      try {
        const ext = (key.toLowerCase().split(".").pop() ?? "bin").replace(
          /[^a-z0-9]/g,
          ""
        )
        const source = join(work, `source.${ext || "bin"}`)
        if (await download(bucket, key, source, LIMIT.office)) {
          await office(() =>
            run(
              "soffice",
              [
                `-env:UserInstallation=file://${join(work, "profile")}`,
                "--headless",
                "--norestore",
                "--convert-to",
                "pdf",
                "--outdir",
                work,
                source,
              ],
              TIMEOUT_MS.office
            )
          )
          const made = source.replace(/\.[^.]+$/, ".pdf")
          if ((await stat(made)).size > 0) {
            // Copied, not renamed: the work folder may be on another disk
            await writeFile(path, await readFile(made))
            return path
          }
        }
      } catch (error) {
        logger.warn("A document could not be made into a PDF", {
          error: (error as Error).message.slice(0, 300),
        })
      } finally {
        await rm(work, { recursive: true, force: true })
      }
      await writeFile(failed, "").catch(() => undefined)
      return null
    }).finally(() => making.delete(`pdf:${name}`))
    making.set(`pdf:${name}`, pending)
  }
  return pending
}

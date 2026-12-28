import { spawnSync } from "node:child_process"
// Against a running Tembo. Set TEMBO_ENDPOINT, TEMBO_ACCESS_KEY_ID and TEMBO_SECRET_ACCESS_KEY to run these.
import { createHash, randomBytes, randomUUID } from "node:crypto"
import {
  mkdtemp,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises"
import http from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Readable } from "node:stream"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  Tembo,
  TemboError,
  type Bucket,
  type UploadTarget,
} from "../src/index.js"

const all = async <T>(items: AsyncIterable<T>) => {
  const list: T[] = []
  for await (const item of items) list.push(item)
  return list
}
const keys = async (bucket: Bucket, prefix?: string) =>
  (await all(bucket.list(prefix))).map((f) => f.key)
const sha = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex")
const code = (promise: Promise<unknown>) =>
  promise.then(
    () => "worked",
    (e: TemboError) => e.code ?? e.name
  )
/** What a browser does with an upload target. */
const send = (
  target: UploadTarget,
  body: string,
  type = target.headers?.["Content-Type"]
) => {
  if (target.method === "PUT")
    return fetch(target.url, {
      method: "PUT",
      headers: { "Content-Type": type! },
      body,
    })
  const form = new FormData()
  for (const [name, value] of Object.entries(target.fields!))
    form.append(name, value)
  form.append("file", new Blob([body]))
  return fetch(target.url, { method: "POST", body: form })
}

describe.skipIf(!process.env.TEMBO_ENDPOINT)("with a running Tembo", () => {
  let tembo: Tembo
  let bucket: Bucket
  let folder: string
  const made: string[] = []
  const create = async (options?: { lock?: boolean }) => {
    const name = `sdk-test-${randomUUID().slice(0, 8)}`
    made.push(name)
    return tembo.createBucket(name, options)
  }

  beforeAll(async () => {
    tembo = new Tembo()
    bucket = await create()
    folder = await mkdtemp(join(tmpdir(), "tembo-"))
  })
  afterAll(async () => {
    for (const name of made) {
      await tembo.bucket(name).empty()
      await tembo.deleteBucket(name)
    }
    await rm(folder, { recursive: true, force: true })
  })

  it("stores every kind of source, and gives back the same bytes", async () => {
    const path = join(folder, "photo.jpg")
    await writeFile(path, randomBytes(1000))
    await bucket.upload("sources/photo.jpg", path, {
      metadata: { Album: "summer" },
      tags: { year: "2026", who: "a + b" },
      cacheControl: "max-age=60",
    })
    const info = await bucket.info("sources/photo.jpg")
    expect(info).toMatchObject({
      size: 1000,
      contentType: "image/jpeg",
      metadata: { album: "summer" },
    })
    expect(await bucket.tags("sources/photo.jpg")).toEqual({
      year: "2026",
      who: "a + b",
    })
    await (
      await bucket.download("sources/photo.jpg")
    ).toFile(join(folder, "new", "copy.jpg"))
    expect(await readFile(join(folder, "new", "copy.jpg"))).toEqual(
      await readFile(path)
    )

    await bucket.upload("sources/hällo wörld.txt", { text: "héllo" })
    const text = await bucket.download("sources/hällo wörld.txt")
    expect([text.info.contentType, await text.text()]).toEqual([
      "text/plain; charset=utf-8",
      "héllo",
    ])
    await bucket.upload("sources/a.json", Buffer.from('{"a":1}'))
    expect(await (await bucket.download("sources/a.json")).json()).toEqual({
      a: 1,
    })
    await bucket.upload(
      "sources/blob",
      new Blob(["blob"], { type: "text/x-own" })
    )
    expect((await bucket.info("sources/blob")).contentType).toBe("text/x-own")
    await bucket.upload("sources/stream", Readable.from(["some", "thing"]))
    expect(await (await bucket.download("sources/stream")).text()).toBe(
      "something"
    )
    await bucket.upload("sources/web", new Blob(["web"]).stream())
    expect(await (await bucket.download("sources/web")).text()).toBe("web")
    await bucket.upload("sources/empty", { text: "" })
    await (await bucket.download("sources/empty")).toFile(join(folder, "empty"))
    expect((await readFile(join(folder, "empty"))).length).toBe(0)
  })

  it("sends a large file in parts, with progress, from a path and from a stream", async () => {
    const data = randomBytes(35 * 1024 * 1024 + 7)
    const path = join(folder, "film.mp4")
    await writeFile(path, data)
    const seen: number[] = []
    await bucket.upload("film.mp4", path, {
      onProgress: ({ loaded, total }) =>
        void (expect(total).toBe(data.length), seen.push(loaded)),
    })
    expect(seen.length).toBeGreaterThan(2)
    expect(seen.at(-1)).toBe(data.length)
    expect(sha(await (await bucket.download("film.mp4")).bytes())).toBe(
      sha(data)
    )
    await bucket.upload(
      "film-2",
      Readable.from(
        (function* () {
          for (let i = 0; i < data.length; i += 100_000)
            yield data.subarray(i, i + 100_000)
        })()
      )
    )
    expect(sha(await (await bucket.download("film-2")).bytes())).toBe(sha(data))
  }, 60_000) // two uploads of a large file: past the 5-second default on a busy machine

  it("stops when told to, and leaves nothing behind", async () => {
    const stop = new AbortController()
    const upload = bucket.upload("stopped", randomBytes(60 * 1024 * 1024), {
      signal: stop.signal,
      onProgress: () => stop.abort(),
    })
    expect(await code(upload)).not.toBe("worked")
    expect(await bucket.exists("stopped")).toBe(false)
    // The parts sent before the stop go too: lib-storage's Upload leaves them after abort(), so the SDK cancels it
    const unfinished = []
    for await (const u of bucket.unfinishedUploads("stopped"))
      unfinished.push(u.uploadId)
    expect(unfinished).toEqual([])
  })

  it("finishes a download whose connection keeps breaking", async () => {
    const data = randomBytes(3_000_000)
    await bucket.upload("broken.bin", data)
    const real = new URL(tembo.endpoint)
    let requests = 0
    // Passes 900 KB of each answer and hangs up
    const proxy = http.createServer((req, res) => {
      requests++
      const out = http.request(
        {
          host: real.hostname,
          port: real.port,
          path: req.url,
          method: req.method,
          headers: req.headers,
        },
        (from) => {
          res.writeHead(from.statusCode!, from.headers)
          let sent = 0
          from.on("data", (chunk: Buffer) => {
            sent += chunk.length
            res.write(chunk, () => sent > 900_000 && res.destroy())
          })
          from.on("end", () => res.end())
        }
      )
      out.on("error", () => res.destroy())
      req.pipe(out)
    })
    await new Promise<void>((done) => proxy.listen(0, "127.0.0.1", done))
    try {
      const flaky = new Tembo({
        endpoint: `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`,
      }).bucket(bucket.name)
      const path = join(folder, "broken.bin")
      await (await flaky.download("broken.bin")).toFile(path)
      expect(sha(await readFile(path))).toBe(sha(data))
      expect(requests).toBeGreaterThan(1)
    } finally {
      proxy.close()
    }
    expect((await readdir(folder)).filter((n) => n.endsWith(".part"))).toEqual(
      []
    )
  })

  it("lists, copies, moves and deletes", async () => {
    await mkdir(join(folder, "site/img"), { recursive: true })
    await writeFile(join(folder, "site/index.html"), "<p>")
    await writeFile(join(folder, "site/img/a.svg"), "<svg/>")
    expect(await bucket.uploadFolder(join(folder, "site"), "site")).toBe(2)
    expect(await keys(bucket, "site/")).toEqual([
      "site/img/a.svg",
      "site/index.html",
    ])
    expect(await bucket.folder("site")).toMatchObject({
      folders: ["site/img/"],
      files: [{ key: "site/index.html" }],
    })
    await bucket.copy("site/index.html", "site/copy ü.html")
    await bucket.move("site/index.html", "site/moved.html")
    expect(await keys(bucket, "site/")).toEqual([
      "site/copy ü.html",
      "site/img/a.svg",
      "site/moved.html",
    ])
    expect((await bucket.info("site/moved.html")).contentType).toBe(
      "text/html; charset=utf-8"
    )
    expect(await bucket.deleteFolder("site")).toBe(3)
    expect(await bucket.exists("site/moved.html")).toBe(false)
  })

  it("makes several changes as one, or none of them", async () => {
    await bucket.upload("tx/old.html", { text: "old" })
    await bucket.upload("tx/uploads/app.js", { text: "app" })
    const { etag } = await bucket.info("tx/old.html")

    const made = await bucket.transaction([
      {
        put: "tx/index.html",
        body: { text: "<p>new</p>" },
        tags: { env: "prod" },
      },
      { copy: "tx/uploads/app.js", to: "tx/app.js" },
      { delete: "tx/uploads/app.js" },
      { delete: "tx/old.html", onlyIfUnchanged: etag },
    ])
    expect(made.results.map((r) => [r.op, r.key])).toEqual([
      ["put", "tx/index.html"],
      ["copy", "tx/app.js"],
      ["delete", "tx/uploads/app.js"],
      ["delete", "tx/old.html"],
    ])
    expect(await keys(bucket, "tx/")).toEqual(["tx/app.js", "tx/index.html"])
    expect((await bucket.info("tx/index.html")).contentType).toBe(
      "text/html; charset=utf-8"
    )
    expect(await bucket.tags("tx/index.html")).toEqual({ env: "prod" })

    // The last change fails: the first is not made either, and the error says which one it was
    const failed = await bucket
      .transaction([
        { put: "tx/index.html", body: { text: "not kept" } },
        { put: "tx/app.js", body: { text: "x" }, onlyIfNew: true },
      ])
      .catch((e: TemboError) => e)
    expect(failed).toBeInstanceOf(TemboError)
    expect((failed as TemboError).code).toBe("PreconditionFailed")
    expect((failed as TemboError).details.operation).toBe(1)
    expect((failed as TemboError).message).toMatch(/^Nothing was changed/)
    expect(await (await bucket.download("tx/index.html")).text()).toBe(
      "<p>new</p>"
    )
    expect(await code(bucket.transaction([]))).toBe("InvalidArgument")
  })

  it("handles more than a thousand files as one", async () => {
    const many = Array.from(
      { length: 1050 },
      (_, i) => `many/${String(i).padStart(4, "0")}`
    )
    const rest = many.values()
    await Promise.all(
      Array.from({ length: 16 }, async () => {
        for (const k of rest) await bucket.upload(k, { text: k })
      })
    )
    expect(await keys(bucket, "many/")).toEqual(many)
    await bucket.delete(many)
    expect(await keys(bucket, "many/")).toEqual([])
  }, 60_000)

  it("makes links that allow one thing", async () => {
    await bucket.upload("private.txt", { text: "secret" })
    expect((await fetch(bucket.publicUrl("private.txt"))).status).toBe(403)
    const answer = await fetch(
      await bucket.link("private.txt", { downloadAs: "für dich.txt" })
    )
    expect([
      answer.headers.get("content-disposition"),
      await answer.text(),
    ]).toEqual(["attachment; filename*=UTF-8''f%C3%BCr%20dich.txt", "secret"])

    const link = await bucket.uploadLink("in/a.txt", { size: 5 })
    expect((await send(link, "too long")).status).toBe(403)
    expect((await send(link, "hello", "text/html")).status).toBe(403)
    expect((await send(link, "hello")).status).toBe(200)
    const form = await bucket.uploadForm("in/b.txt", { maxSize: 5 })
    expect((await send(form, "too long")).status).toBe(400)
    expect((await send(form, "hello")).ok).toBe(true)
    expect(await keys(bucket, "in/")).toEqual(["in/a.txt", "in/b.txt"])
    expect((await bucket.info("in/b.txt")).contentType).toBe(
      "text/plain; charset=utf-8"
    )
  })

  it("says plainly what went wrong", async () => {
    await expect(bucket.download("nothing")).rejects.toThrow(
      `There is no file "nothing" in ${bucket.name}.`
    )
    expect(await code(bucket.info("nothing"))).toBe("NoSuchKey")
    expect(await code(tembo.bucket("no-such-bucket-here").exists("a"))).toBe(
      "NoSuchBucket"
    )
    // info is a HEAD, whose answer has no body to say which one is missing
    expect(await code(tembo.bucket("no-such-bucket-here").info("a"))).toBe(
      "NoSuchBucket"
    )
    expect(await code(new Tembo({ secretAccessKey: "wrong" }).buckets())).toBe(
      "SignatureDoesNotMatch"
    )
    expect(
      await code(
        new Tembo({ endpoint: "http://127.0.0.1:1", retries: 0 }).buckets()
      )
    ).toBe("Unreachable")
    await bucket.upload("once", { text: "1" }, { onlyIfNew: true })
    expect(
      await code(bucket.upload("once", { text: "2" }, { onlyIfNew: true }))
    ).toBe("PreconditionFailed")
    expect(
      await code(
        bucket.upload("once", randomBytes(17 * 1024 * 1024), {
          onlyIfNew: true,
        })
      )
    ).toBe("PreconditionFailed")
    expect(await (await bucket.download("once")).text()).toBe("1")
  })

  it("keeps versions, and brings files back", async () => {
    await bucket.configure({ versioning: true })
    const first = await bucket.upload("doc.txt", { text: "one" })
    await bucket.upload("doc.txt", { text: "two" })
    await bucket.upload("doc.txt.bak", { text: "other" })
    expect(
      await (
        await bucket.download("doc.txt", { versionId: first.versionId })
      ).text()
    ).toBe("one")
    await bucket.delete("doc.txt")
    expect(await bucket.exists("doc.txt")).toBe(false)
    await bucket.restore("doc.txt")
    expect(await (await bucket.download("doc.txt")).text()).toBe("two")
    await bucket.restore("doc.txt", { versionId: first.versionId })
    expect(await (await bucket.download("doc.txt")).text()).toBe("one")
    const kept = (await all(bucket.versions("doc.txt"))).filter(
      (v) => v.key === "doc.txt"
    )
    expect(kept.map((v) => [v.latest, v.deleted])).toEqual([
      [true, false],
      [false, false],
      [false, true],
      [false, false],
      [false, false],
    ])
  })

  it("changes only the settings it is asked to", async () => {
    const other = await create()
    await other.configure({ versioning: true })
    const b = await create()
    expect(await b.settings()).toMatchObject({
      versioning: false,
      public: false,
      deleteFilesAfterDays: null,
      deleteVersionsAfterDays: null,
      copyTo: null,
      lock: false,
    })
    await b.configure({
      versioning: true,
      public: true,
      deleteFilesAfterDays: 30,
      copyTo: other.name,
    })
    await b.configure({ deleteVersionsAfterDays: 7 })
    expect(await b.settings()).toMatchObject({
      versioning: true,
      public: true,
      deleteFilesAfterDays: 30,
      deleteVersionsAfterDays: 7,
      copyTo: other.name,
    })
    await b.upload("a b.txt", { text: "open" })
    expect(await (await fetch(b.publicUrl("a b.txt"))).text()).toBe("open")
    await expect
      .poll(() => other.exists("a b.txt"), { timeout: 5000 })
      .toBe(true)
    await b.configure({
      public: false,
      deleteFilesAfterDays: null,
      copyTo: null,
    })
    expect((await fetch(b.publicUrl("a b.txt"))).status).toBe(403)
    expect(await b.settings()).toMatchObject({
      public: false,
      deleteFilesAfterDays: null,
      deleteVersionsAfterDays: 7,
      copyTo: null,
    })
    await b.setPublic("a b.txt", true)
    expect((await fetch(b.publicUrl("a b.txt"))).status).toBe(200)
  })

  it("locks files", async () => {
    const b = await create({ lock: true })
    const { versionId } = await b.upload("a", { text: "1" })
    await b.lock("a", new Date(Date.now() + 3_600_000))
    const refused = await b
      .delete("a", { versionId })
      .catch((e: TemboError) => e)
    expect((refused as TemboError).details.failed).toMatchObject([
      { key: "a", code: "AccessDenied" },
    ])
    await b.hold("a", true)
    expect(await code(b.delete("a", { versionId, evenIfLocked: true }))).toBe(
      "AccessDenied"
    )
    await b.hold("a", false)
    await b.delete("a", { versionId, evenIfLocked: true })
    expect(await all(b.versions())).toEqual([])
  })

  it("makes pictures from files and streams videos, when the engine has a renderer", async () => {
    const key = "pictures/dot.png"
    // A 1x1 PNG
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    )
    await bucket.upload(key, png, { contentType: "image/png" })
    const link = await bucket.pictureLink(key, { thumbnail: 64 })
    expect(link).toContain("tembo-thumbnail=64")
    const answer = await fetch(link, { headers: { accept: "image/webp" } })
    if (answer.status === 501) return // this engine makes no pictures
    expect(answer.status).toBe(200)
    expect(answer.headers.get("content-type")).toBe("image/webp")
    // Not a video: no stream
    expect(await bucket.stream(key)).toBeNull()
    // Deep Zoom: a descriptor on the engine's own address that opens without signing
    const zoom = await bucket.zoom(key)
    expect(zoom!.dzi.startsWith(tembo.endpoint + "/_zoom/")).toBe(true)
    const dzi = await fetch(zoom!.dzi)
    expect(dzi.status).toBe(200)
    expect(await dzi.text()).toContain("<Image")
    // What it is: a picture, 1 by 1
    expect(await bucket.media(key)).toMatchObject({
      kind: "image",
      width: 1,
      height: 1,
    })
    await bucket.delete(key)
  })

  it("streams a video once the engine has encoded it", async () => {
    const clip = join(folder, "clip.mp4")
    const made = spawnSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=320x180:rate=15:duration=2",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-y",
      clip,
    ])
    if (made.status !== 0) return // no ffmpeg here to make a video
    await bucket.upload("videos/clip.mp4", clip, { contentType: "video/mp4" })
    // How long it plays, at once: no need to wait for the stream
    const media = await bucket.media("videos/clip.mp4")
    if (media) {
      expect(media).toMatchObject({ kind: "video", width: 320, height: 180 })
      expect(media.durationMs).toBeGreaterThan(1800)
      expect(media.durationMs).toBeLessThan(2300)
    }
    let stream = await bucket.stream("videos/clip.mp4")
    if (stream === null) return // this engine makes no streams
    for (
      let i = 0;
      i < 120 && stream?.state !== "ready" && stream?.state !== "failed";
      i++
    ) {
      await new Promise((r) => setTimeout(r, 1000))
      stream = await bucket.stream("videos/clip.mp4")
    }
    expect(stream?.state).toBe("ready")
    expect(stream?.rungs).toEqual(["h264_144p"]) // 180p is not a rung: the one below it, never enlarged
    // The playlist opens without signing, on the engine's own address
    expect(stream!.master!.startsWith(tembo.endpoint + "/_stream/")).toBe(true)
    const playlist = await fetch(stream!.master!)
    expect(playlist.status).toBe(200)
    expect(await playlist.text()).toContain("#EXTM3U")
  }, 180_000)
})

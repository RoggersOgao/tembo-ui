// Against a running Tembo, like live.test.ts: set TEMBO_ENDPOINT, TEMBO_ACCESS_KEY_ID and TEMBO_SECRET_ACCESS_KEY.
// Notifications are checked only when the server signs them with TEMBO_TEST_WEBHOOK_SECRET and may call this machine
// (TEMBO_S3_WEBHOOK_PRIVATE=1).
import { randomBytes, randomUUID } from "node:crypto"
import http from "node:http"
import type { AddressInfo } from "node:net"
import { CreateMultipartUploadCommand } from "@aws-sdk/client-s3"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  Tembo,
  TemboError,
  verifyEvents,
  type Bucket,
  type FileEvent,
} from "../src/index.js"

const all = async <T>(items: AsyncIterable<T>) => {
  const list: T[] = []
  for await (const item of items) list.push(item)
  return list
}
const code = (promise: Promise<unknown>) =>
  promise.then(
    () => "worked",
    (e: TemboError) => e.code ?? e.name
  )

describe.skipIf(!process.env.TEMBO_ENDPOINT)(
  "what S3 has besides files, with a running Tembo",
  () => {
    let tembo: Tembo
    let bucket: Bucket
    const made: string[] = []
    const create = async () => {
      const name = `sdk-feat-${randomUUID().slice(0, 8)}`
      made.push(name)
      return tembo.createBucket(name)
    }

    beforeAll(async () => {
      tembo = new Tembo()
      bucket = await create()
    })
    afterAll(async () => {
      for (const name of made) {
        const b = tembo.bucket(name)
        for await (const u of b.unfinishedUploads())
          await b.cancelUpload(u.key, u.uploadId)
        await b.empty()
        await tembo.deleteBucket(name)
      }
    })

    it("moves files between storage classes, and unarchives the archived", async () => {
      await bucket.upload(
        "cold/a.txt",
        { text: "kept cheaply" },
        { storageClass: "STANDARD_IA" }
      )
      expect((await bucket.info("cold/a.txt")).storageClass).toBe("STANDARD_IA")
      expect(await (await bucket.download("cold/a.txt")).text()).toBe(
        "kept cheaply"
      )

      await bucket.setStorageClass("cold/a.txt", "GLACIER")
      expect((await bucket.info("cold/a.txt")).storageClass).toBe("GLACIER")
      expect(await code(bucket.download("cold/a.txt"))).toBe(
        "InvalidObjectState"
      )

      expect(await bucket.unarchive("cold/a.txt", { days: 2 })).toBe(
        "unarchived"
      )
      const info = await bucket.info("cold/a.txt")
      expect(info.storageClass).toBe("GLACIER")
      expect(info.readableUntil!.getTime()).toBeGreaterThan(
        Date.now() + 86_400_000
      )
      expect(await (await bucket.download("cold/a.txt")).text()).toBe(
        "kept cheaply"
      )
      expect(await bucket.unarchive("cold/a.txt", { days: 3 })).toBe("extended")

      await bucket.setStorageClass("cold/a.txt", "STANDARD")
      expect((await bucket.info("cold/a.txt")).storageClass).toBe("STANDARD")
    })

    it("renames without copying, and moves within a bucket by renaming", async () => {
      await bucket.upload("names/old.txt", { text: "same bytes" })
      await bucket.rename("names/old.txt", "names/new.txt")
      expect(await bucket.exists("names/old.txt")).toBe(false)
      expect(await (await bucket.download("names/new.txt")).text()).toBe(
        "same bytes"
      )
      await bucket.move("names/new.txt", "names/moved.txt")
      expect(await (await bucket.download("names/moved.txt")).text()).toBe(
        "same bytes"
      )
      expect(
        await code(
          bucket.rename("names/moved.txt", "names/x.txt", {
            onlyIfUnchanged: "not-the-etag",
          })
        )
      ).toBe("PreconditionFailed")
    })

    it("tells the parts of a file uploaded in parts", async () => {
      const data = randomBytes(9 * 1024 * 1024)
      await bucket.upload("parts/big.bin", data)
      const details = await bucket.details("parts/big.bin")
      expect(details).toMatchObject({
        key: "parts/big.bin",
        size: data.byteLength,
        parts: 2,
        storageClass: "STANDARD",
      })
      expect(details.etag).toBe((await bucket.info("parts/big.bin")).etag)
    })

    it("lists unfinished uploads, and cancels them", async () => {
      const { UploadId } = await tembo.s3.send(
        new CreateMultipartUploadCommand({
          Bucket: bucket.name,
          Key: "half/done.bin",
          StorageClass: "STANDARD_IA",
        })
      )
      const open = await all(bucket.unfinishedUploads("half/"))
      expect(open).toEqual([
        expect.objectContaining({
          key: "half/done.bin",
          uploadId: UploadId,
          storageClass: "STANDARD_IA",
        }),
      ])
      await bucket.cancelUpload("half/done.bin", UploadId!)
      expect(await all(bucket.unfinishedUploads("half/"))).toEqual([])
    })

    it("queries CSV and JSON files with SQL", async () => {
      await bucket.upload("data/sales.csv", {
        text: "city,total\nNairobi,120\nMombasa,80\nKisumu,300\n",
      })
      const rows = await bucket.query<{ city: string; total: string }>(
        "data/sales.csv",
        "SELECT s.city, s.total FROM S3Object s WHERE CAST(s.total AS INT) > 100"
      )
      expect(rows).toEqual([
        { city: "Nairobi", total: "120" },
        { city: "Kisumu", total: "300" },
      ])
      await bucket.upload("data/people.jsonl", {
        text: '{"name":"Amani","age":31}\n{"name":"Baraka","age":24}\n',
      })
      expect(
        await bucket.query(
          "data/people.jsonl",
          "SELECT COUNT(*) AS n, MAX(p.age) AS oldest FROM S3Object p"
        )
      ).toEqual([{ n: 2, oldest: 31 }])
      expect(
        await code(bucket.query("data/sales.csv", "SELECT FROM"))
      ).not.toBe("worked")
    })

    it("keeps a file under the client's own key, which the server does not keep", async (ctx) => {
      const key = randomBytes(32)
      try {
        await bucket.upload(
          "secret/note.txt",
          { text: "only with the key" },
          { encryption: { customerKey: key } }
        )
      } catch (err) {
        // Like S3, Tembo refuses a client's key over plain HTTP from another machine (a Tembo in Docker counts as one),
        // unless TEMBO_S3_SSE_C_OVER_HTTP=1. That is the server doing its job, not a failure of this package.
        if (
          err instanceof TemboError &&
          /secure connection/i.test(err.message)
        ) {
          return ctx.skip(
            "this Tembo takes clients' keys over HTTPS only (TEMBO_S3_SSE_C_OVER_HTTP=1 allows HTTP)"
          )
        }
        throw err
      }
      expect(await code(bucket.download("secret/note.txt"))).toBe(
        "InvalidRequest"
      )
      expect(
        await code(
          bucket.download("secret/note.txt", { customerKey: randomBytes(32) })
        )
      ).not.toBe("worked")
      expect(
        await (
          await bucket.download("secret/note.txt", { customerKey: key })
        ).text()
      ).toBe("only with the key")
      expect(
        (await bucket.info("secret/note.txt", { customerKey: key })).encryption
      ).toBe("customer")
      await bucket.copy("secret/note.txt", "secret/copy.txt", {
        customerKey: key,
      })
      expect(
        await (
          await bucket.download("secret/copy.txt", { customerKey: key })
        ).text()
      ).toBe("only with the key")
      expect(
        await bucket.query("secret/copy.txt", "SELECT * FROM S3Object s", {
          format: "csv",
          header: false,
          customerKey: key,
        })
      ).toEqual([{ _1: "only with the key" }])
      await expect(
        bucket.download("secret/note.txt", { customerKey: randomBytes(16) })
      ).rejects.toThrow(/32 bytes/)
    })

    it("changes each bucket setting, and leaves the others alone", async () => {
      const b = await create()
      await b.configure({
        cors: [
          {
            origins: ["https://example.com"],
            methods: ["GET", "PUT"],
            headers: ["*"],
            exposeHeaders: ["ETag"],
            maxAgeSeconds: 600,
          },
        ],
        website: { index: "index.html", error: "404.html" },
        moveAfter: { days: 30, storageClass: "GLACIER" },
        deleteFilesAfterDays: 365,
        public: true,
      })
      // A statement of one's own stays when the bucket is made private again
      const policy = (await b.policy())!
      await b.setPolicy({
        Statement: [
          ...policy.Statement,
          {
            Sid: "NoDeletes",
            Effect: "Deny",
            Principal: "*",
            Action: "s3:DeleteObject",
            Resource: `arn:aws:s3:::${b.name}/keep/*`,
          },
        ],
      })
      await b.configure({ public: false })
      expect((await b.policy())!.Statement.map((s) => s.Sid)).toEqual([
        "NoDeletes",
      ])

      const settings = await b.settings()
      expect(settings).toMatchObject({
        cors: [
          {
            origins: ["https://example.com"],
            methods: ["GET", "PUT"],
            headers: ["*"],
            exposeHeaders: ["ETag"],
            maxAgeSeconds: 600,
          },
        ],
        website: { index: "index.html", error: "404.html" },
        moveAfter: { days: 30, storageClass: "GLACIER" },
        deleteFilesAfterDays: 365,
        public: false,
        notifications: [],
      })

      await b.configure({ cors: null, website: null, moveAfter: null })
      expect(await b.settings()).toMatchObject({
        cors: null,
        website: null,
        moveAfter: null,
        deleteFilesAfterDays: 365,
      })
      await b.setPolicy(null)
      expect(await b.policy()).toBe(null)
      expect(
        await code(
          b.configure({ moveAfter: { days: 1, storageClass: "STANDARD" } })
        )
      ).toBe("InvalidStorageClass")
    })

    it("uses the server's key for a bucket's new files when asked", async () => {
      const b = await create()
      // A server with TEMBO_ENCRYPTION_KEY encrypts every file, and says so for every bucket, as S3 does
      const before = (await b.settings()).encryption
      expect([null, "server"]).toContain(before)
      const set = await code(b.configure({ encryption: "server" }))
      if (set !== "worked") return // the server has no TEMBO_ENCRYPTION_KEY
      expect((await b.settings()).encryption).toBe("server")
      await b.upload("x.txt", { text: "sealed" })
      expect((await b.info("x.txt")).encryption).toBe("server")
      await b.configure({ encryption: null })
      expect((await b.settings()).encryption).toBe(before)
    })

    const secret = process.env.TEMBO_TEST_WEBHOOK_SECRET
    it.skipIf(!secret)(
      "tells a web address what happens to files, signed",
      async () => {
        const got: FileEvent[] = []
        const refused: string[] = []
        const server = http.createServer((req, res) => {
          let body = ""
          req.on("data", (c) => (body += c))
          req.on("end", () => {
            try {
              got.push(
                ...verifyEvents(
                  body,
                  req.headers as Record<string, string>,
                  secret!
                )
              )
            } catch (e) {
              refused.push(String(e))
            }
            res.writeHead(204).end()
          })
        })
        await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
        try {
          const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`
          const b = await create()
          await b.configure({
            notifications: [
              {
                url,
                events: ["s3:ObjectCreated:*", "s3:ObjectRemoved:*"],
                suffix: ".jpg",
              },
            ],
          })
          expect((await b.settings()).notifications).toEqual([
            {
              url,
              events: ["s3:ObjectCreated:*", "s3:ObjectRemoved:*"],
              suffix: ".jpg",
              prefix: undefined,
            },
          ])
          await b.upload("a photo.jpg", randomBytes(10))
          await b.upload("notes.txt", { text: "not told" })
          await b.delete("a photo.jpg")
          for (let i = 0; i < 100 && got.length < 2; i++)
            await new Promise((r) => setTimeout(r, 100))
          expect(refused).toEqual([])
          expect(got.map((e) => [e.eventName, e.key])).toEqual([
            ["ObjectCreated:Put", "a photo.jpg"],
            ["ObjectRemoved:Delete", "a photo.jpg"],
          ])
          expect(() =>
            verifyEvents(
              "{}",
              {
                "x-tembo-timestamp": String(Math.floor(Date.now() / 1000)),
                "x-tembo-signature": "sha256=00",
              },
              secret!
            )
          ).toThrow(/signature/)
          await b.configure({ notifications: [] })
        } finally {
          server.close()
        }
      }
    )
  }
)

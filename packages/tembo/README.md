# @intellisirn/tembo

Store files in Tembo from Node.js, and let web pages upload straight to it.

Tembo speaks the S3 protocol, so the AWS packages work with it. This package is built on them and spares you what they
leave to you: splitting large files into parts, guessing content types, more than 1,000 deletes at a time, downloads
that break off halfway, errors that only say `UnknownError`, and upload links that accept any file of any size.

```bash
npm install @intellisirn/tembo
```

Node.js 20 or newer. Create an access key in the Tembo dashboard, under **Access keys**, and put it in the environment:

```bash
TEMBO_ACCESS_KEY_ID=your-access-key-id
TEMBO_SECRET_ACCESS_KEY=your-secret-access-key
TEMBO_ENDPOINT=https://s3.example.com
TEMBO_BUCKET=my-bucket   # optional: the bucket tembo.bucket() uses
```

The secret belongs on a server. Never put it in a web page or a mobile app: see [Uploads from a browser](#uploads-from-a-browser).

## Files

```js
import { Tembo } from "@intellisirn/tembo"

const tembo = new Tembo() // reads the settings above
const bucket = tembo.bucket("my-bucket")

// From a path, a Buffer, a Blob, a Node.js or web stream, or { text }. Any size: large files go up in parts,
// four at a time, and a failed upload leaves nothing behind. The content type comes from the name.
await bucket.upload("photos/cat.jpg", "./cat.jpg", {
  metadata: { album: "summer" },
  tags: { project: "website" },
  onProgress: ({ loaded, total }) => console.log(loaded, "of", total),
})
await bucket.upload("notes/today.txt", { text: "Hello" })

const file = await bucket.download("photos/cat.jpg")
await file.toFile("./copy.jpg") // picks up where it stopped if the connection breaks
// or: await file.text(), await file.json(), await file.bytes(), file.stream.pipe(response)
console.log(file.info.size, file.info.contentType, file.info.metadata)

for await (const f of bucket.list("photos/")) console.log(f.key, f.size) // every file, however many
const { folders, files } = await bucket.folder("photos") // one level only

await bucket.exists("photos/cat.jpg") // true or false
await bucket.info("photos/cat.jpg") // size, type, metadata, without the file
await bucket.copy("photos/cat.jpg", "backup/cat.jpg")
await bucket.rename("inbox/a.pdf", "done/a.pdf") // at once, whatever the size: nothing is copied
await bucket.move("inbox/b.pdf", "b.pdf", { toBucket: "archive" }) // renames, or copies to another bucket
await bucket.details("videos/talk.mp4") // info, and the parts and checksums of an upload in parts
await bucket.delete(["a.txt", "b.txt" /* … any number */]) // throws if even one is left
await bucket.deleteFolder("tmp")
await bucket.uploadFolder("./dist", "site") // a whole folder of this computer
```

Upload options: `contentType`, `metadata`, `tags`, `public`, `cacheControl`, `downloadAs` (the name browsers save it
under), `onlyIfNew` (fail instead of replacing a file), `storageClass`, `encryption`, `onProgress` and `signal` (an
`AbortSignal` to stop it).

## Storage classes and archives

Files are kept warm (`STANDARD`) unless said otherwise. Colder classes cost less to keep; `GLACIER` and `DEEP_ARCHIVE`
are archives, which have to be unarchived for some days before they can be read.

```js
await bucket.upload("logs/2026-01.gz", "./2026-01.gz", {
  storageClass: "STANDARD_IA",
})
await bucket.setStorageClass("logs/2025-12.gz", "GLACIER")

await bucket.unarchive("logs/2025-12.gz", { days: 3 }) // "unarchived", or "extended" if it already was
const { storageClass, readableUntil } = await bucket.info("logs/2025-12.gz")

await bucket.configure({ moveAfter: { days: 90, storageClass: "GLACIER" } }) // every file, 90 days after its upload
```

The classes, warm to cold: `STANDARD`, `INTELLIGENT_TIERING`, `STANDARD_IA`, `ONEZONE_IA`, `GLACIER_IR`, `GLACIER`,
`DEEP_ARCHIVE`.

## Encryption

```js
import { randomBytes } from "node:crypto"

await bucket.upload("a.pdf", "./a.pdf", { encryption: "server" }) // the server's key
await bucket.upload("b.pdf", "./b.pdf", { encryption: { kmsKeyId: "billing" } }) // one of its KMS keys

const key = randomBytes(32) // your own: the server never keeps it, and without it the file is lost
await bucket.upload("c.pdf", "./c.pdf", { encryption: { customerKey: key } })
await bucket.download("c.pdf", { customerKey: key })
await bucket.copy("c.pdf", "c-copy.pdf", { customerKey: key })

await bucket.configure({ encryption: "server" }) // the bucket's default for new files
```

KMS keys are made by the server's administrator, in the dashboard under **Settings**.

## Asking a file with SQL

The server reads a CSV or JSON file (gzipped too) and sends back only the rows asked for:

```js
const rows = await bucket.query(
  "sales.csv",
  "SELECT s.city, s.total FROM S3Object s WHERE CAST(s.total AS INT) > 100"
)
const [{ n }] = await bucket.query(
  "events.jsonl",
  "SELECT COUNT(*) AS n FROM S3Object e WHERE e.type = 'signup'"
)
```

The format comes from the name (`.csv`, `.json`, `.jsonl`, `.ndjson`, `.gz`), or say it with `{ format }`. Values in a CSV
file are text unless cast. Options: `header` (false when the first line is not the column names), `delimiter`, `gzip`.

## Several changes as one

A transaction makes up to 1,000 changes to files of a bucket together: every one of them, or none. If one fails, or the
server stops halfway, the files are left as they were.

```js
await bucket.upload("uploads/app.js", "./dist/app.js") // any size, in parts if large
await bucket.transaction([
  { put: "index.html", body: { text: html }, onlyIfUnchanged: etag },
  { copy: "uploads/app.js", to: "app.js" }, // nothing moves on disk
  { delete: "uploads/app.js" },
])
```

- **Changes:**
  - `put` takes a `body`: bytes, `{ text }`, a `Blob`, or a path.
  - `copy` keeps the source's type, metadata and tags unless it gives its own.
  - `delete` removes the file; where versions are kept, it hides it.
- **Options on puts and copies:** `contentType`, `metadata`, `tags`, `cacheControl`, `downloadAs`, `onlyIfNew` and
  `onlyIfUnchanged` (an ETag). Deletes take `onlyIfUnchanged`.
- **Large files:** the whole transaction is one request, so upload large files first and copy them into place.
- **Errors:** a failure throws a `TemboError` whose message starts "Nothing was changed". `error.details.operation` says
  which change failed, counting from 0.
- **Retries:** a transaction is not sent again by itself after a broken connection, since it may have been made. Check
  the files, then retry.

## Uploads in parts

A large upload that was never finished keeps its parts, and they take up room:

```js
for await (const u of bucket.unfinishedUploads())
  await bucket.cancelUpload(u.key, u.uploadId)
```

A lifecycle rule can do this for you; see `deleteFilesAfterDays` and the dashboard.

## Being told what happens to files

```js
await bucket.configure({
  notifications: [
    {
      url: "https://example.com/tembo-events",
      events: ["s3:ObjectCreated:*", "s3:ObjectRemoved:*"],
      suffix: ".jpg",
    },
  ],
})
```

The server sends each address a test delivery (`s3:TestEvent`) when the setting is saved. A delivery that fails is
retried, waiting longer each time, for about two hours. When the server has `TEMBO_S3_WEBHOOK_SECRET`, each is signed; check it before trusting it:

```js
import { verifyEvents } from "@intellisirn/tembo"

app.post(
  "/tembo-events",
  express.text({ type: "application/json" }),
  (req, res) => {
    for (const event of verifyEvents(
      req.body,
      req.headers,
      process.env.TEMBO_WEBHOOK_SECRET
    )) {
      console.log(event.eventName, event.bucket, event.key) // ObjectCreated:Put my-bucket photos/cat.jpg
    }
    res.sendStatus(204)
  }
)
```

`verifyEvents` throws when the signature is wrong or the delivery is more than five minutes old.

## Links

```js
// Anyone with it can download the file until it expires: up to 7 days, as seconds or "15m", "1h", "7d"
const url = await bucket.link("reports/may.pdf", {
  expiresIn: "1d",
  downloadAs: "May report.pdf",
})

// Files of a public bucket, or uploaded with { public: true }, have a lasting address
bucket.publicUrl("logo.svg")
```

## Uploads from a browser

Your server makes a target for one file, and the page sends the file straight to Tembo. The key stays on the server.

```js
// On the server, in a route of your own, after checking who is asking
const target = await bucket.uploadLink(`avatars/${user.id}.png`, {
  contentType: "image/png",
  size: 52_000,
})
// When the size is not known in advance: any size up to maxSize
const target = await bucket.uploadForm(`uploads/${crypto.randomUUID()}`, {
  maxSize: 10 * 1024 * 1024,
})
```

The content type is part of an upload link, and so is the size when you give it: a link made for a 50 KB image cannot
be used to send a 60 MB video. In the page:

```js
import { upload } from "@intellisirn/tembo/browser"

const target = await (await fetch("/upload-target", { method: "POST" })).json()
await upload(input.files[0], target, {
  onProgress: (done) => (bar.value = done),
})
```

One upload from a browser carries up to 64 MB. The browser's address must be allowed in the server's
`TEMBO_S3_CORS_ORIGINS`.

## Versions

```js
await bucket.configure({ versioning: true })

await bucket.upload("doc.txt", { text: "one" })
await bucket.upload("doc.txt", { text: "two" }) // "one" is kept
await bucket.delete("doc.txt") // hidden, not gone

await bucket.restore("doc.txt") // back, as "two"
for await (const v of bucket.versions("doc.txt"))
  console.log(v.versionId, v.latest, v.deleted)
await bucket.restore("doc.txt", { versionId }) // an older one on top again
await bucket.download("doc.txt", { versionId })
await bucket.delete("doc.txt", { versionId }) // that version, for good
```

Older versions count towards the size of the bucket. `deleteVersionsAfterDays` removes them by themselves.

## Pictures and video streams

The engine makes pictures from stored files and streams videos, in sandboxed workers, and keeps what it makes.

```ts
// A thumbnail (a video's gives its most typical frame near the start), or any variant
const thumb = await bucket.pictureLink("photos/beach.jpg", { thumbnail: 320 })
const card = await bucket.pictureLink("photos/beach.jpg", {
  variant: "w_800,h_600,fit_cover,f_auto",
})

// A video's adaptive stream: queued on upload, ready once encoded
const stream = await bucket.stream("videos/talk.mp4")
if (stream?.state === "ready")
  player.src = stream.master // HLS; stream.dash for DASH
else console.log(stream?.state, Math.round((stream?.progress ?? 0) * 100), "%")

// A large picture as Deep Zoom tiles, for a viewer such as OpenSeadragon
const zoom = await bucket.zoom("photos/panorama.jpg")
if (zoom) OpenSeadragon({ element, tileSources: zoom.dzi })

// What a video is: its size and how long it plays, for a list's length badge
const media = await bucket.media("videos/talk.mp4")
console.log(media?.kind, media?.width, media?.height, media?.durationMs) // video 1920 1080 125500
```

Picture links are signed like `link()` and fine for `<img src>`. A stream's `master` and everything it names open
under one short-lived address until `expiresAt`, so a player signs nothing; ask `stream()` again for a fresh one.
`stream()` is `null` for a file that is not a video, or an engine without a renderer. `zoom()` works the same way: its
tiles open under the descriptor's address until `expiresAt`, and it is `null` for a file that is not a picture. `media()` is read once per version of a file and kept, and it is
`null` for a file that is no picture, video or sound.

## Bucket settings

```js
await bucket.configure({
  versioning: true,
  public: true, // anyone can open files by their address; nobody can list or change them
  deleteFilesAfterDays: 30, // null: never
  deleteVersionsAfterDays: 7,
  copyTo: "my-bucket-backup", // every new file is copied there too (it must keep versions); "server:bucket" for another server
  moveAfter: { days: 90, storageClass: "GLACIER" },
  cors: [
    {
      origins: ["https://example.com"],
      methods: ["GET", "PUT"],
      headers: ["*"],
    },
  ], // null: the server's rule
  website: { index: "index.html", error: "404.html" }, // served at http://my-bucket.<website domain>/
  encryption: "server",
})
console.log(await bucket.settings())
```

Only the settings you name change. The same settings are in the dashboard, on the bucket's **Settings** tab.

### Policies

For more than public or private, a bucket policy says who may do what, as in S3:

```js
await bucket.setPolicy({
  Statement: [
    {
      Effect: "Deny",
      Principal: "*",
      Action: "s3:DeleteObject",
      Resource: "arn:aws:s3:::my-bucket/records/*",
    },
    {
      Effect: "Allow",
      Principal: { AWS: "TEMBOEXAMPLEKEYIDABC" }, // an access key ID
      Action: ["s3:GetObject", "s3:PutObject"],
      Resource: "arn:aws:s3:::my-bucket/shared/*",
      Condition: { IpAddress: { "aws:SourceIp": "10.0.0.0/8" } },
    },
  ],
})
await bucket.policy() // as it is now; null when there is none
```

`configure({ public })` keeps a statement of its own in the policy and leaves yours alone.

## Locks

```js
const records = await tembo.createBucket("records", { lock: true }) // only when it is created

await records.lock("2026/invoice-1.pdf", new Date("2033-01-01")) // you can still lift it with evenIfLocked
await records.lock("2026/invoice-2.pdf", new Date("2033-01-01"), {
  strict: true,
}) // nobody can, until then
await records.hold("2026/contract.pdf", true) // until you turn it off
```

A lock protects a version. A bucket with locks keeps versions, so deleting a file by name only hides it behind a new
version, as in S3; deleting the locked version itself (`{ versionId }`) is what is refused.

## Errors

Everything throws a `TemboError` with a message that says what to do, and a `code`:

```js
import { TemboError } from "@intellisirn/tembo"

try {
  await bucket.download("missing.txt")
} catch (error) {
  if (error instanceof TemboError && error.notFound)
    console.log(error.message) // There is no file "missing.txt" in my-bucket.
  else throw error
}
```

| Code                    | Means                                                                         |
| ----------------------- | ----------------------------------------------------------------------------- |
| `NoSuchKey`             | There is no such file.                                                        |
| `NoSuchVersion`         | The file has no version with that ID (`error.notFound` is true for both).     |
| `NoSuchBucket`          | There is no bucket with that name.                                            |
| `AccessDenied`          | The key may not do this, the bucket is someone else's, or the file is locked. |
| `QuotaExceeded`         | The bucket is at its size limit or its limit of files.                        |
| `PreconditionFailed`    | `onlyIfNew` and there already is such a file.                                 |
| `InvalidObjectState`    | The file is archived: `unarchive` it first.                                   |
| `InvalidStorageClass`   | There is no such storage class, or a rule moves files to `STANDARD`.          |
| `InvalidSignature`      | `verifyEvents`: not signed by your server, or too old.                        |
| `InvalidAccessKeyId`    | The access key ID is wrong, revoked or expired.                               |
| `SignatureDoesNotMatch` | The secret is wrong.                                                          |
| `Unreachable`           | There was no answer from `TEMBO_ENDPOINT`.                                    |
| `MissingSettings`       | A setting is missing; the message names it.                                   |

A delete of many files that could not delete some throws with those files in `error.details.failed`.

## Anything else

`tembo.s3` is the AWS `S3Client` underneath, set up for Tembo. Use it with any command of `@aws-sdk/client-s3`.

## Tests

```bash
pnpm test   # with TEMBO_ENDPOINT, TEMBO_ACCESS_KEY_ID and TEMBO_SECRET_ACCESS_KEY set, also against that server
```

The tests against a server make buckets whose names start with `sdk-test-` or `sdk-feat-`, and delete them again.
Notifications are tested too when the server signs them with the secret in `TEMBO_TEST_WEBHOOK_SECRET` and may call
this machine (`TEMBO_S3_WEBHOOK_PRIVATE=1`).

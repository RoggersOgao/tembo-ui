import { expect, it } from "vitest"
import { seconds } from "../src/bucket.js"
import { explain } from "../src/errors.js"
import { Tembo, TemboError } from "../src/index.js"

const options = {
  endpoint: "http://localhost:9000/",
  accessKeyId: "id",
  secretAccessKey: "secret",
}

it("says which settings are missing", () => {
  const { TEMBO_ENDPOINT, TEMBO_ACCESS_KEY_ID, ...rest } = process.env
  const before = process.env
  process.env = rest
  try {
    expect(() => new Tembo({ secretAccessKey: "x" })).toThrow(
      /TEMBO_ENDPOINT, TEMBO_ACCESS_KEY_ID/
    )
  } finally {
    process.env = before
  }
  expect(() => new Tembo({ ...options, endpoint: "localhost:9000" })).toThrow(
    /should look like/
  )
})

it("reads times", () => {
  expect([
    seconds(90),
    seconds("90s"),
    seconds("15m"),
    seconds("1.5h"),
    seconds("7d"),
  ]).toEqual([90, 90, 900, 5400, 604_800])
  for (const bad of ["8d", "0s", "soon", -1])
    expect(() => seconds(bad as never)).toThrow(/7 days/)
})

it("links never leave this computer to be made, and carry what they allow", async () => {
  const bucket = new Tembo(options).bucket("b-1")
  const link = new URL(
    await bucket.link("a b/é.jpg", { expiresIn: "2h", downloadAs: "x.jpg" })
  )
  expect(link.pathname).toBe("/b-1/a%20b/%C3%A9.jpg")
  expect(link.searchParams.get("X-Amz-Expires")).toBe("7200")
  const target = await bucket.uploadLink("photo.png", { size: 10 })
  expect(new URL(target.url).searchParams.get("X-Amz-SignedHeaders")).toBe(
    "content-length;content-type;host"
  )
  expect(target.headers).toEqual({ "Content-Type": "image/png" })
})

it("refuses what would do harm before anything is sent", async () => {
  const bucket = new Tembo(options).bucket("b-1")
  await expect(bucket.deleteFolder("/")).rejects.toThrow(/empty\(\)/)
  await expect(bucket.delete([""])).rejects.toThrow(/name/)
  await bucket.move("same", "same")
})

it("explains errors", () => {
  const missing = explain(
    { name: "NotFound", $metadata: { httpStatusCode: 404 } },
    { bucket: "b", key: "k" }
  ) as TemboError
  expect([missing.code, missing.notFound, missing.message]).toEqual([
    "NoSuchKey",
    true,
    'There is no file "k" in b.',
  ])
  expect(
    explain({ code: "ECONNREFUSED" }, { endpoint: "http://x" }).message
  ).toMatch(/could not be reached at http:\/\/x/)
  const abort = new DOMException("stop", "AbortError")
  expect(explain(abort, {})).toBe(abort)
})

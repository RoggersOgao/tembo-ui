import {
  CreateBucketCommand,
  DeleteBucketCommand,
  ListBucketsCommand,
  S3Client,
} from "@aws-sdk/client-s3"
import { Bucket } from "./bucket.js"
import { explain, TemboError } from "./errors.js"

export interface TemboOptions {
  /** Where Tembo is. Read from TEMBO_ENDPOINT when left out, and so are the next three. */
  endpoint?: string
  accessKeyId?: string
  secretAccessKey?: string
  region?: string
  /** How often a request that failed on the way is sent again. 3 unless changed. */
  retries?: number
}

const ENV = {
  endpoint: "TEMBO_ENDPOINT",
  accessKeyId: "TEMBO_ACCESS_KEY_ID",
  secretAccessKey: "TEMBO_SECRET_ACCESS_KEY",
} as const

export class Tembo {
  readonly endpoint: string
  readonly region: string
  /** The AWS client underneath, for what this package has no word for. */
  readonly s3: S3Client

  constructor(options: TemboOptions = {}) {
    const env = typeof process === "undefined" ? {} : process.env
    const value = (name: keyof typeof ENV) =>
      options[name] ?? env[ENV[name]] ?? ""
    const missing = (Object.keys(ENV) as (keyof typeof ENV)[]).filter(
      (name) => !value(name)
    )
    if (missing.length) {
      throw new TemboError(
        `Missing settings: ${missing.map((m) => ENV[m]).join(", ")}. Put them in the environment, or pass ${missing.join(", ")} to new Tembo().`,
        "MissingSettings"
      )
    }
    this.endpoint = value("endpoint").replace(/\/+$/, "")
    if (!/^https?:\/\/[^/]+$/.test(this.endpoint))
      throw new TemboError(
        `TEMBO_ENDPOINT should look like https://s3.example.com, not "${this.endpoint}".`,
        "InvalidEndpoint"
      )
    this.region = options.region ?? env.TEMBO_REGION ?? "tembo-1"
    this.s3 = new S3Client({
      endpoint: this.endpoint,
      region: this.region,
      // Said here, so AWS settings of the same computer are never used by accident
      credentials: {
        accessKeyId: value("accessKeyId"),
        secretAccessKey: value("secretAccessKey"),
      },
      forcePathStyle: true,
      maxAttempts: (options.retries ?? 3) + 1,
    })
  }

  /** A bucket to work with. Nothing is sent yet. */
  bucket(
    name: string | undefined = typeof process === "undefined"
      ? undefined
      : process.env.TEMBO_BUCKET
  ): Bucket {
    if (!name)
      throw new TemboError(
        "Which bucket? Pass its name, or set TEMBO_BUCKET.",
        "MissingSettings"
      )
    return new Bucket(this, name)
  }

  async buckets(): Promise<{ name: string; createdAt: Date | undefined }[]> {
    const { Buckets } = await this.run({}, () =>
      this.s3.send(new ListBucketsCommand({}))
    )
    return (Buckets ?? []).map((b) => ({
      name: b.Name ?? "",
      createdAt: b.CreationDate,
    }))
  }

  /** With `lock`, files in it can be locked against deletion. That can only be chosen here, and not be turned off. */
  async createBucket(
    name: string,
    options: { lock?: boolean } = {}
  ): Promise<Bucket> {
    await this.run({ bucket: name }, () =>
      this.s3.send(
        new CreateBucketCommand({
          Bucket: name,
          ObjectLockEnabledForBucket: options.lock || undefined,
        })
      )
    )
    return this.bucket(name)
  }

  /** Deletes an empty bucket. `bucket(name).empty()` empties one. */
  async deleteBucket(name: string): Promise<void> {
    await this.run({ bucket: name }, () =>
      this.s3.send(new DeleteBucketCommand({ Bucket: name }))
    )
  }

  /** @internal Runs a call, and makes what it throws readable. */
  async run<T>(
    about: { bucket?: string; key?: string },
    call: () => Promise<T>
  ): Promise<T> {
    try {
      return await call()
    } catch (error) {
      throw explain(error, { ...about, endpoint: this.endpoint })
    }
  }
}

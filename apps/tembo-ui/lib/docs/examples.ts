// lib/docs/examples.ts
//
// The code on the Developers page. Every example runs as it is written here against the storage engine, so change them
// the same way: run them first. The three values below stand in for the reader's own, which the page fills in.

export const PLACEHOLDER = {
  endpoint: "https://s3.example.com",
  region: "tembo-1",
  bucket: "my-bucket",
  api: "https://api.example.com/api",
} as const

export const STEPS = [
  {
    id: "connect",
    title: "Connect",
    text: "Install the client once. It reads the key from the settings above.",
  },
  {
    id: "upload",
    title: "Upload a file",
    text: "Works for any kind of file. Send its content type too: it decides whether a browser shows the file or downloads it.",
  },
  {
    id: "download",
    title: "Download a file",
    text: "As a stream where the language has one, so a film never has to fit in memory.",
  },
  {
    id: "list",
    title: "List files",
    text: "A thousand at a time. Folders are only the part of a name before a slash.",
  },
  {
    id: "link",
    title: "Share a private file",
    text: "A link anyone can open until it expires, which can be up to 7 days.",
  },
  {
    id: "uploadLink",
    title: "Let a browser upload",
    text: "Your server makes a link for one file, and the browser sends the file straight to storage. Your key stays on the server.",
  },
  {
    id: "remove",
    title: "Delete a file",
    text: "This cannot be undone. Deleting a file that is not there is not an error.",
  },
] as const
export type Step = (typeof STEPS)[number]["id"]

export interface Example {
  /** The file it goes in, or what to call it. */
  file: string
  /** A language name Shiki knows. */
  lang: string
  code: string
}
export interface Language {
  id: string
  label: string
  install: string
  /** The half of a browser upload that runs in the page, when this one has its own. */
  browser?: Example
  /** Said under "Connect" when a client needs something the others do not. */
  note?: string
  examples: Partial<Record<Step, Example>>
}

export const ENV_FILE: Example = {
  file: ".env",
  lang: "bash",
  code: `TEMBO_ACCESS_KEY_ID=your-access-key-id
TEMBO_SECRET_ACCESS_KEY=your-secret-access-key
TEMBO_ENDPOINT=${PLACEHOLDER.endpoint}
TEMBO_REGION=${PLACEHOLDER.region}`,
}

const tembo: Language = {
  id: "tembo",
  label: "Tembo SDK",
  install: "npm install @intellisirn/tembo",
  note: "For Node.js 20 and newer. It is built on the AWS SDK and does the rest for you: large files, content types, downloads that break off, plain error messages.",
  examples: {
    connect: {
      file: "storage.js",
      lang: "js",
      code: `import { Tembo } from "@intellisirn/tembo";

// The key, endpoint and region come from the environment
export const tembo = new Tembo();
export const bucket = tembo.bucket("my-bucket");`,
    },
    upload: {
      file: "upload.js",
      lang: "js",
      code: `import { bucket } from "./storage.js";

// A photo, a video, a PDF, a zip: large files go up in parts by themselves,
// and the content type comes from the name
await bucket.upload("photos/photo.jpg", "photo.jpg", {
  onProgress: ({ loaded, total }) => console.log(loaded, "of", total),
});

// Text, a Buffer, a Blob or a stream work the same way
await bucket.upload("notes/today.txt", { text: "Hello" });`,
    },
    download: {
      file: "download.js",
      lang: "js",
      code: `import { bucket } from "./storage.js";

const file = await bucket.download("photos/photo.jpg");
console.log(file.info.contentType, file.info.size);

// Picks up where it stopped if the connection breaks
await file.toFile("copy.jpg");
// Or: await file.text(), await file.json(), await file.bytes(), file.stream`,
    },
    list: {
      file: "list.js",
      lang: "js",
      code: `import { bucket } from "./storage.js";

// Every file, however many there are
for await (const file of bucket.list("photos/")) console.log(file.key, file.size);

// Or one folder at a time
const { folders, files } = await bucket.folder("photos");
console.log(folders, files.length);`,
    },
    link: {
      file: "share.js",
      lang: "js",
      code: `import { bucket } from "./storage.js";

const url = await bucket.link("photos/photo.jpg", { expiresIn: "1h", downloadAs: "Holiday.jpg" });
console.log(url);`,
    },
    uploadLink: {
      file: "upload-link.js",
      lang: "js",
      code: `import { randomUUID } from "node:crypto";
import { bucket } from "./storage.js";

// Call this from a route of your own, after checking who is asking.
// The link takes this one file, of this type and size, and nothing else.
export function createUploadLink(name, type, size) {
  return bucket.uploadLink(\`uploads/\${randomUUID()}-\${name}\`, { contentType: type, size, expiresIn: "10m" });
}`,
    },
    remove: {
      file: "delete.js",
      lang: "js",
      code: `import { bucket } from "./storage.js";

await bucket.delete("photos/photo.jpg");
await bucket.delete(["a.txt", "b.txt"]); // any number at once
await bucket.deleteFolder("tmp");`,
    },
  },
  browser: {
    file: "In the page",
    lang: "js",
    code: `import { upload } from "@intellisirn/tembo/browser";

async function send(file) {
  // Your own route, which answers with the link from the example above
  const answer = await fetch("/upload-link", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: file.name, type: file.type, size: file.size }),
  });
  return upload(file, await answer.json(), { onProgress: (done) => console.log(Math.round(done * 100), "%") });
}`,
  },
}

const javascript: Language = {
  id: "js",
  label: "AWS SDK for JavaScript",
  install:
    "npm install @aws-sdk/client-s3 @aws-sdk/lib-storage @aws-sdk/s3-request-presigner mime-types",
  examples: {
    connect: {
      file: "storage.js",
      lang: "js",
      code: `import { S3Client } from "@aws-sdk/client-s3";

export const storage = new S3Client({
  endpoint: process.env.TEMBO_ENDPOINT,
  region: process.env.TEMBO_REGION,
  credentials: {
    accessKeyId: process.env.TEMBO_ACCESS_KEY_ID,
    secretAccessKey: process.env.TEMBO_SECRET_ACCESS_KEY,
  },
  forcePathStyle: true,
});
export const Bucket = "my-bucket";`,
    },
    upload: {
      file: "upload.js",
      lang: "js",
      code: `import { createReadStream } from "node:fs";
import { Upload } from "@aws-sdk/lib-storage";
import mime from "mime-types";
import { Bucket, storage } from "./storage.js";

// A photo, a video, a PDF, a zip: large files go up in parts by themselves
const path = "photo.jpg";

const upload = new Upload({
  client: storage,
  params: {
    Bucket,
    Key: "photos/photo.jpg",
    Body: createReadStream(path),
    ContentType: mime.lookup(path) || "application/octet-stream",
  },
});
upload.on("httpUploadProgress", ({ loaded }) => console.log(loaded, "bytes sent"));
await upload.done();`,
    },
    download: {
      file: "download.js",
      lang: "js",
      code: `import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { Bucket, storage } from "./storage.js";

const file = await storage.send(new GetObjectCommand({ Bucket, Key: "photos/photo.jpg" }));
console.log(file.ContentType, file.ContentLength);
await pipeline(file.Body, createWriteStream("copy.jpg"));`,
    },
    list: {
      file: "list.js",
      lang: "js",
      code: `import { paginateListObjectsV2 } from "@aws-sdk/client-s3";
import { Bucket, storage } from "./storage.js";

for await (const page of paginateListObjectsV2({ client: storage }, { Bucket, Prefix: "photos/" })) {
  for (const file of page.Contents ?? []) console.log(file.Key, file.Size);
}`,
    },
    link: {
      file: "share.js",
      lang: "js",
      code: `import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Bucket, storage } from "./storage.js";

const url = await getSignedUrl(storage, new GetObjectCommand({ Bucket, Key: "photos/photo.jpg" }), {
  expiresIn: 3600, // seconds
});
console.log(url);`,
    },
    uploadLink: {
      file: "upload-link.js",
      lang: "js",
      code: `import { randomUUID } from "node:crypto";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Bucket, storage } from "./storage.js";

// Call this from a route of your own, after checking who is asking
export async function createUploadLink(name, type) {
  const key = \`uploads/\${randomUUID()}-\${name}\`;
  const command = new PutObjectCommand({ Bucket, Key: key, ContentType: type });
  return { key, url: await getSignedUrl(storage, command, { expiresIn: 600 }) };
}`,
    },
    remove: {
      file: "delete.js",
      lang: "js",
      code: `import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { Bucket, storage } from "./storage.js";

await storage.send(new DeleteObjectCommand({ Bucket, Key: "photos/photo.jpg" }));`,
    },
  },
}

const python: Language = {
  id: "python",
  label: "Python",
  install: "pip install boto3",
  note: "Keep the signature version: without it, boto3 makes links in an older form that does not work here.",
  examples: {
    connect: {
      file: "storage.py",
      lang: "python",
      code: `import os

import boto3
from botocore.config import Config

storage = boto3.client(
    "s3",
    endpoint_url=os.environ["TEMBO_ENDPOINT"],
    region_name=os.environ["TEMBO_REGION"],
    aws_access_key_id=os.environ["TEMBO_ACCESS_KEY_ID"],
    aws_secret_access_key=os.environ["TEMBO_SECRET_ACCESS_KEY"],
    config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
)
BUCKET = "my-bucket"`,
    },
    upload: {
      file: "upload.py",
      lang: "python",
      code: `import mimetypes

from storage import BUCKET, storage

# A photo, a video, a PDF, a zip: large files go up in parts by themselves
path = "photo.jpg"
content_type = mimetypes.guess_type(path)[0] or "application/octet-stream"

storage.upload_file(path, BUCKET, "photos/photo.jpg", ExtraArgs={"ContentType": content_type})`,
    },
    download: {
      file: "download.py",
      lang: "python",
      code: `from storage import BUCKET, storage

storage.download_file(BUCKET, "photos/photo.jpg", "copy.jpg")`,
    },
    list: {
      file: "list.py",
      lang: "python",
      code: `from storage import BUCKET, storage

for page in storage.get_paginator("list_objects_v2").paginate(Bucket=BUCKET, Prefix="photos/"):
    for file in page.get("Contents", []):
        print(file["Key"], file["Size"])`,
    },
    link: {
      file: "share.py",
      lang: "python",
      code: `from storage import BUCKET, storage

url = storage.generate_presigned_url(
    "get_object",
    Params={"Bucket": BUCKET, "Key": "photos/photo.jpg"},
    ExpiresIn=3600,  # seconds
)
print(url)`,
    },
    uploadLink: {
      file: "upload_link.py",
      lang: "python",
      code: `from uuid import uuid4

from storage import BUCKET, storage


# Call this from a route of your own, after checking who is asking
def create_upload_link(name: str, content_type: str) -> dict:
    key = f"uploads/{uuid4()}-{name}"
    url = storage.generate_presigned_url(
        "put_object",
        Params={"Bucket": BUCKET, "Key": key, "ContentType": content_type},
        ExpiresIn=600,
    )
    return {"key": key, "url": url}`,
    },
    remove: {
      file: "delete.py",
      lang: "python",
      code: `from storage import BUCKET, storage

storage.delete_object(Bucket=BUCKET, Key="photos/photo.jpg")`,
    },
  },
}

const go: Language = {
  id: "go",
  label: "Go",
  install: `go get github.com/aws/aws-sdk-go-v2/config \\
  github.com/aws/aws-sdk-go-v2/credentials \\
  github.com/aws/aws-sdk-go-v2/service/s3 \\
  github.com/aws/aws-sdk-go-v2/feature/s3/transfermanager`,
  examples: {
    connect: {
      file: "storage.go",
      lang: "go",
      code: `package main

import (
	"context"
	"os"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

const bucket = "my-bucket"

func connect(ctx context.Context) (*s3.Client, error) {
	cfg, err := config.LoadDefaultConfig(ctx,
		config.WithRegion(os.Getenv("TEMBO_REGION")),
		config.WithCredentialsProvider(credentials.NewStaticCredentialsProvider(
			os.Getenv("TEMBO_ACCESS_KEY_ID"), os.Getenv("TEMBO_SECRET_ACCESS_KEY"), "")),
	)
	if err != nil {
		return nil, err
	}
	return s3.NewFromConfig(cfg, func(o *s3.Options) {
		o.BaseEndpoint = aws.String(os.Getenv("TEMBO_ENDPOINT"))
		o.UsePathStyle = true
	}), nil
}`,
    },
    upload: {
      file: "upload.go",
      lang: "go",
      code: `package main

import (
	"context"
	"mime"
	"os"
	"path/filepath"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/feature/s3/transfermanager"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

// A photo, a video, a PDF, a zip: large files go up in parts by themselves
func upload(ctx context.Context, storage *s3.Client, path, key string) error {
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	defer file.Close()

	contentType := mime.TypeByExtension(filepath.Ext(path))
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	_, err = transfermanager.New(storage).UploadObject(ctx, &transfermanager.UploadObjectInput{
		Bucket:      aws.String(bucket),
		Key:         aws.String(key),
		Body:        file,
		ContentType: aws.String(contentType),
	})
	return err
}`,
    },
    download: {
      file: "download.go",
      lang: "go",
      code: `package main

import (
	"context"
	"io"
	"os"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

func download(ctx context.Context, storage *s3.Client, key, path string) error {
	object, err := storage.GetObject(ctx, &s3.GetObjectInput{Bucket: aws.String(bucket), Key: aws.String(key)})
	if err != nil {
		return err
	}
	defer object.Body.Close()

	file, err := os.Create(path)
	if err != nil {
		return err
	}
	defer file.Close()
	_, err = io.Copy(file, object.Body)
	return err
}`,
    },
    list: {
      file: "list.go",
      lang: "go",
      code: `package main

import (
	"context"
	"fmt"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

func list(ctx context.Context, storage *s3.Client, prefix string) error {
	pages := s3.NewListObjectsV2Paginator(storage, &s3.ListObjectsV2Input{
		Bucket: aws.String(bucket),
		Prefix: aws.String(prefix),
	})
	for pages.HasMorePages() {
		page, err := pages.NextPage(ctx)
		if err != nil {
			return err
		}
		for _, file := range page.Contents {
			fmt.Println(aws.ToString(file.Key), aws.ToInt64(file.Size))
		}
	}
	return nil
}`,
    },
    link: {
      file: "share.go",
      lang: "go",
      code: `package main

import (
	"context"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

func share(ctx context.Context, storage *s3.Client, key string) (string, error) {
	request, err := s3.NewPresignClient(storage).PresignGetObject(ctx, &s3.GetObjectInput{
		Bucket: aws.String(bucket),
		Key:    aws.String(key),
	}, s3.WithPresignExpires(time.Hour))
	if err != nil {
		return "", err
	}
	return request.URL, nil
}`,
    },
    uploadLink: {
      file: "upload_link.go",
      lang: "go",
      code: `package main

import (
	"context"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

// Call this from a route of your own, after checking who is asking
func createUploadLink(ctx context.Context, storage *s3.Client, key, contentType string) (string, error) {
	request, err := s3.NewPresignClient(storage).PresignPutObject(ctx, &s3.PutObjectInput{
		Bucket:      aws.String(bucket),
		Key:         aws.String(key),
		ContentType: aws.String(contentType),
	}, s3.WithPresignExpires(10*time.Minute))
	if err != nil {
		return "", err
	}
	return request.URL, nil
}`,
    },
    remove: {
      file: "delete.go",
      lang: "go",
      code: `package main

import (
	"context"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

func remove(ctx context.Context, storage *s3.Client, key string) error {
	_, err := storage.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: aws.String(bucket), Key: aws.String(key)})
	return err
}`,
    },
  },
}

const php: Language = {
  id: "php",
  label: "PHP",
  install: "composer require aws/aws-sdk-php",
  examples: {
    connect: {
      file: "storage.php",
      lang: "php",
      code: `<?php
require 'vendor/autoload.php';

use Aws\\S3\\S3Client;

const BUCKET = 'my-bucket';

$storage = new S3Client([
    'endpoint' => getenv('TEMBO_ENDPOINT'),
    'region' => getenv('TEMBO_REGION'),
    'credentials' => [
        'key' => getenv('TEMBO_ACCESS_KEY_ID'),
        'secret' => getenv('TEMBO_SECRET_ACCESS_KEY'),
    ],
    'use_path_style_endpoint' => true,
]);`,
    },
    upload: {
      file: "upload.php",
      lang: "php",
      code: `<?php
require 'storage.php';

use Aws\\S3\\ObjectUploader;

// A photo, a video, a PDF, a zip: large files go up in parts by themselves
$path = 'photo.jpg';

$uploader = new ObjectUploader($storage, BUCKET, 'photos/photo.jpg', fopen($path, 'rb'), 'private', [
    'params' => ['ContentType' => mime_content_type($path)],
]);
$uploader->upload();`,
    },
    download: {
      file: "download.php",
      lang: "php",
      code: `<?php
require 'storage.php';

$storage->getObject([
    'Bucket' => BUCKET,
    'Key' => 'photos/photo.jpg',
    'SaveAs' => 'copy.jpg',
]);`,
    },
    list: {
      file: "list.php",
      lang: "php",
      code: `<?php
require 'storage.php';

foreach ($storage->getPaginator('ListObjectsV2', ['Bucket' => BUCKET, 'Prefix' => 'photos/']) as $page) {
    foreach ($page['Contents'] ?? [] as $file) {
        echo $file['Key'], ' ', $file['Size'], PHP_EOL;
    }
}`,
    },
    link: {
      file: "share.php",
      lang: "php",
      code: `<?php
require 'storage.php';

$command = $storage->getCommand('GetObject', ['Bucket' => BUCKET, 'Key' => 'photos/photo.jpg']);
echo $storage->createPresignedRequest($command, '+1 hour')->getUri();`,
    },
    uploadLink: {
      file: "upload-link.php",
      lang: "php",
      code: `<?php
require 'storage.php';

// Call this from a route of your own, after checking who is asking
function createUploadLink($storage, string $name, string $type): array
{
    $key = 'uploads/' . bin2hex(random_bytes(16)) . '-' . $name;
    $command = $storage->getCommand('PutObject', ['Bucket' => BUCKET, 'Key' => $key, 'ContentType' => $type]);
    return ['key' => $key, 'url' => (string) $storage->createPresignedRequest($command, '+10 minutes')->getUri()];
}`,
    },
    remove: {
      file: "delete.php",
      lang: "php",
      code: `<?php
require 'storage.php';

$storage->deleteObject(['Bucket' => BUCKET, 'Key' => 'photos/photo.jpg']);`,
    },
  },
}

const rust: Language = {
  id: "rust",
  label: "Rust",
  install: "cargo add aws-sdk-s3 mime_guess && cargo add tokio --features full",
  note: "This client does not split large files by itself. The upload example does, so it works for any size.",
  examples: {
    connect: {
      file: "storage.rs",
      lang: "rust",
      code: `use std::env::var;

use aws_sdk_s3::config::{BehaviorVersion, Builder, Credentials, Region};
use aws_sdk_s3::Client;

pub const BUCKET: &str = "my-bucket";

pub fn connect() -> Result<Client, std::env::VarError> {
    let key = Credentials::new(var("TEMBO_ACCESS_KEY_ID")?, var("TEMBO_SECRET_ACCESS_KEY")?, None, None, "tembo");
    let config = Builder::new()
        .behavior_version(BehaviorVersion::latest())
        .endpoint_url(var("TEMBO_ENDPOINT")?)
        .region(Region::new(var("TEMBO_REGION")?))
        .credentials_provider(key)
        .force_path_style(true)
        .build();
    Ok(Client::from_conf(config))
}`,
    },
    upload: {
      file: "upload.rs",
      lang: "rust",
      code: `use std::path::Path;

use aws_sdk_s3::primitives::{ByteStream, Length};
use aws_sdk_s3::types::{CompletedMultipartUpload, CompletedPart};
use aws_sdk_s3::{Client, Error};

use crate::storage::BUCKET;

const PART: u64 = 16 * 1024 * 1024;

/// A photo, a video, a PDF, a zip: anything over 16 MB goes up in parts.
pub async fn upload(storage: &Client, path: &Path, key: &str) -> Result<(), Box<dyn std::error::Error>> {
    let content_type = mime_guess::from_path(path).first_or_octet_stream();
    let size = tokio::fs::metadata(path).await?.len();

    if size <= PART {
        let body = ByteStream::from_path(path).await?;
        storage.put_object().bucket(BUCKET).key(key).content_type(content_type.as_ref()).body(body).send().await?;
        return Ok(());
    }

    let started = storage
        .create_multipart_upload()
        .bucket(BUCKET)
        .key(key)
        .content_type(content_type.as_ref())
        .send()
        .await?;
    let id = started.upload_id().unwrap_or_default();

    if let Err(error) = send_parts(storage, path, key, id, size).await {
        storage.abort_multipart_upload().bucket(BUCKET).key(key).upload_id(id).send().await?;
        return Err(error);
    }
    Ok(())
}

async fn send_parts(storage: &Client, path: &Path, key: &str, id: &str, size: u64) -> Result<(), Box<dyn std::error::Error>> {
    let mut parts = Vec::new();
    for (index, offset) in (0..size).step_by(PART as usize).enumerate() {
        let number = index as i32 + 1;
        let length = Length::Exact(PART.min(size - offset));
        let body = ByteStream::read_from().path(path).offset(offset).length(length).build().await?;
        let part = storage
            .upload_part()
            .bucket(BUCKET)
            .key(key)
            .upload_id(id)
            .part_number(number)
            .body(body)
            .send()
            .await?;
        parts.push(CompletedPart::builder().part_number(number).set_e_tag(part.e_tag).build());
    }
    storage
        .complete_multipart_upload()
        .bucket(BUCKET)
        .key(key)
        .upload_id(id)
        .multipart_upload(CompletedMultipartUpload::builder().set_parts(Some(parts)).build())
        .send()
        .await
        .map_err(Error::from)?;
    Ok(())
}`,
    },
    download: {
      file: "download.rs",
      lang: "rust",
      code: `use std::path::Path;

use aws_sdk_s3::Client;

use crate::storage::BUCKET;

pub async fn download(storage: &Client, key: &str, path: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let object = storage.get_object().bucket(BUCKET).key(key).send().await?;
    let mut file = tokio::fs::File::create(path).await?;
    tokio::io::copy(&mut object.body.into_async_read(), &mut file).await?;
    Ok(())
}`,
    },
    list: {
      file: "list.rs",
      lang: "rust",
      code: `use aws_sdk_s3::Client;

use crate::storage::BUCKET;

pub async fn list(storage: &Client, prefix: &str) -> Result<(), Box<dyn std::error::Error>> {
    let mut pages = storage.list_objects_v2().bucket(BUCKET).prefix(prefix).into_paginator().send();
    while let Some(page) = pages.try_next().await? {
        for file in page.contents() {
            println!("{} {}", file.key().unwrap_or_default(), file.size().unwrap_or_default());
        }
    }
    Ok(())
}`,
    },
    link: {
      file: "share.rs",
      lang: "rust",
      code: `use std::time::Duration;

use aws_sdk_s3::{presigning::PresigningConfig, Client};

use crate::storage::BUCKET;

pub async fn share(storage: &Client, key: &str) -> Result<String, Box<dyn std::error::Error>> {
    let expires = PresigningConfig::expires_in(Duration::from_secs(3600))?;
    let request = storage.get_object().bucket(BUCKET).key(key).presigned(expires).await?;
    Ok(request.uri().to_string())
}`,
    },
    uploadLink: {
      file: "upload_link.rs",
      lang: "rust",
      code: `use std::time::Duration;

use aws_sdk_s3::{presigning::PresigningConfig, Client};

use crate::storage::BUCKET;

/// Call this from a route of your own, after checking who is asking.
pub async fn create_upload_link(storage: &Client, key: &str, content_type: &str) -> Result<String, Box<dyn std::error::Error>> {
    let expires = PresigningConfig::expires_in(Duration::from_secs(600))?;
    let request = storage.put_object().bucket(BUCKET).key(key).content_type(content_type).presigned(expires).await?;
    Ok(request.uri().to_string())
}`,
    },
    remove: {
      file: "delete.rs",
      lang: "rust",
      code: `use aws_sdk_s3::Client;

use crate::storage::BUCKET;

pub async fn remove(storage: &Client, key: &str) -> Result<(), Box<dyn std::error::Error>> {
    storage.delete_object().bucket(BUCKET).key(key).send().await?;
    Ok(())
}`,
    },
  },
}

const cli: Language = {
  id: "cli",
  label: "AWS CLI",
  install: "pip install awscli",
  note: "The AWS command line only reads its own names, so the second line hands it the Tembo values. Version 1 also needs the configure line for links; version 2 does that by itself.",
  examples: {
    connect: {
      file: "Terminal",
      lang: "bash",
      code: `set -a; source .env; set +a
export AWS_ACCESS_KEY_ID=$TEMBO_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY=$TEMBO_SECRET_ACCESS_KEY AWS_ENDPOINT_URL_S3=$TEMBO_ENDPOINT AWS_REGION=$TEMBO_REGION
aws configure set default.s3.signature_version s3v4
aws s3 ls`,
    },
    upload: {
      file: "Terminal",
      lang: "bash",
      code: `# One file of any kind. The content type is guessed from its name.
aws s3 cp photo.jpg s3://my-bucket/photos/photo.jpg

# A whole folder: only what is new or changed is sent
aws s3 sync ./assets s3://my-bucket/assets`,
    },
    download: {
      file: "Terminal",
      lang: "bash",
      code: `aws s3 cp s3://my-bucket/photos/photo.jpg copy.jpg
aws s3 sync s3://my-bucket/assets ./assets-copy`,
    },
    list: {
      file: "Terminal",
      lang: "bash",
      code: "aws s3 ls s3://my-bucket/photos/ --recursive --human-readable",
    },
    link: {
      file: "Terminal",
      lang: "bash",
      code: "aws s3 presign s3://my-bucket/photos/photo.jpg --expires-in 3600",
    },
    remove: {
      file: "Terminal",
      lang: "bash",
      code: `aws s3 rm s3://my-bucket/photos/photo.jpg
aws s3 rm s3://my-bucket/assets --recursive`,
    },
  },
}

const curl: Language = {
  id: "curl",
  label: "curl",
  install: "curl --version   # 7.75 or newer",
  examples: {
    connect: {
      file: "Terminal",
      lang: "bash",
      code: `set -a; source .env; set +a
s3() { curl --fail-with-body --aws-sigv4 "aws:amz:$TEMBO_REGION:s3" --user "$TEMBO_ACCESS_KEY_ID:$TEMBO_SECRET_ACCESS_KEY" "$@"; }
s3 "$TEMBO_ENDPOINT/"`,
    },
    upload: {
      file: "Terminal",
      lang: "bash",
      code: `# Up to 64 MB. Larger files need a client that sends them in parts.
s3 -T photo.jpg -H "Content-Type: image/jpeg" "$TEMBO_ENDPOINT/my-bucket/photos/photo.jpg"`,
    },
    download: {
      file: "Terminal",
      lang: "bash",
      code: 's3 -o copy.jpg "$TEMBO_ENDPOINT/my-bucket/photos/photo.jpg"',
    },
    list: {
      file: "Terminal",
      lang: "bash",
      code: 's3 "$TEMBO_ENDPOINT/my-bucket?list-type=2&prefix=photos/"',
    },
    remove: {
      file: "Terminal",
      lang: "bash",
      code: 's3 -X DELETE "$TEMBO_ENDPOINT/my-bucket/photos/photo.jpg"',
    },
  },
}

export const LANGUAGES: readonly Language[] = [
  tembo,
  javascript,
  python,
  go,
  php,
  rust,
  cli,
  curl,
]

/** The half of a browser upload that runs in the page, whatever the server is written in. */
export const BROWSER: Example = {
  file: "In the page",
  lang: "js",
  code: `async function upload(file) {
  // Your own route, which answers with the link from the example above
  const answer = await fetch("/upload-link", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: file.name, type: file.type }),
  });
  const { key, url } = await answer.json();

  const sent = await fetch(url, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
  if (!sent.ok) throw new Error("The upload failed");
  return key;
}`,
}

export const REST: Example = {
  file: "Terminal",
  lang: "bash",
  code: `curl ${PLACEHOLDER.api}/buckets -H "Authorization: Bearer $TEMBO_TOKEN"`,
}

/** What the SDK does beyond files. Other clients do the same with the S3 calls named in the text. */
export const MORE: readonly (Example & { title: string; text: string })[] = [
  {
    title: "Versions",
    text: "A bucket that keeps versions keeps what is replaced or deleted, until you delete it for good. In S3: PutBucketVersioning, ListObjectVersions, and a versionId on any request.",
    file: "versions.js",
    lang: "js",
    code: `import { bucket } from "./storage.js";

await bucket.configure({ versioning: true });
await bucket.delete("report.pdf"); // hidden, not gone
await bucket.restore("report.pdf"); // back

for await (const v of bucket.versions("report.pdf")) console.log(v.versionId, v.modifiedAt, v.latest);`,
  },
  {
    title: "Public files and automatic deletion",
    text: "The same settings as on the Settings tab of a bucket. In S3: PutBucketPolicy (reading only), PutObjectAcl with public-read, PutBucketLifecycleConfiguration and PutBucketReplication.",
    file: "settings.js",
    lang: "js",
    code: `import { bucket } from "./storage.js";

await bucket.configure({
  public: true, // anyone can open a file by its address; nobody can list or change them
  deleteFilesAfterDays: 30,
  deleteVersionsAfterDays: 7,
});
console.log(bucket.publicUrl("logo.svg"));

// Or one file only
await bucket.upload("logo.svg", "logo.svg", { public: true });`,
  },
  {
    title: "Locks",
    text: "Files that cannot be deleted before a date, for records you have to keep. Only in a bucket created with lock. In S3: object lock, retention and legal holds.",
    file: "locks.js",
    lang: "js",
    code: `import { tembo } from "./storage.js";

const records = await tembo.createBucket("my-records", { lock: true });
await records.upload("2026/invoice.pdf", "invoice.pdf");
await records.lock("2026/invoice.pdf", new Date("2033-01-01"), { strict: true }); // nobody can delete it before then`,
  },
]

export const FILE_TYPES = [
  { kind: "Images", types: "image/jpeg, image/png, image/webp, image/svg+xml" },
  { kind: "Video and audio", types: "video/mp4, video/webm, audio/mpeg" },
  {
    kind: "Documents",
    types:
      "application/pdf, text/csv, application/vnd.openxmlformats-officedocument.…",
  },
  { kind: "Archives and backups", types: "application/zip, application/gzip" },
  { kind: "Anything else", types: "application/octet-stream" },
] as const

export const ERRORS = [
  {
    code: "InvalidAccessKeyId",
    why: "The access key ID is wrong, or the key was revoked or has expired.",
  },
  {
    code: "SignatureDoesNotMatch",
    why: "The secret is wrong, or something between you and the storage changed the request.",
  },
  {
    code: "AccessDenied",
    why: "The key lacks a permission, or the bucket belongs to another account.",
  },
  { code: "NoSuchBucket", why: "There is no bucket with this name." },
  {
    code: "QuotaExceeded",
    why: "The bucket is at its size limit or its limit of files. Both can be changed in its settings.",
  },
  {
    code: "EntityTooLarge",
    why: "More than 64 MB in one request. Send the file in parts, as the upload examples do.",
  },
  {
    code: "RequestTimeTooSkewed",
    why: "The clock of your computer is more than 15 minutes off.",
  },
  { code: "BadDigest", why: "The file was damaged on the way. Send it again." },
  {
    code: "PreconditionFailed",
    why: "The file changed in the meantime, or one with this name was already there when it was not to be replaced.",
  },
  {
    code: "InvalidBucketState",
    why: "The bucket has to keep versions for this, or a lock keeps it from changing.",
  },
  {
    code: "InvalidObjectState",
    why: "The file is archived. Unarchive it, from its details or with RestoreObject, and try again once it is readable.",
  },
  {
    code: "InvalidStorageClass",
    why: "Not a storage class this server has. The classes are STANDARD to DEEP_ARCHIVE.",
  },
  {
    code: "KMS.DisabledException",
    why: "The KMS key the file was encrypted with is turned off. Whoever runs the server can turn it on again.",
  },
  {
    code: "NotImplemented",
    why: "A part of S3 that is not offered here. What works is listed above.",
  },
] as const

export const WORKS = [
  "Buckets: create, list, look up, delete",
  "Files: upload, download, parts of files (ranges), copy, rename in place, delete one or a thousand",
  "A file's details in one call (GetObjectAttributes): size, checksum, parts and storage class",
  "Multipart uploads, also copying parts from other files, and listing unfinished uploads and their parts",
  "Links for downloads and uploads, and form uploads (POST policies) with a size limit",
  "Versions: keep, list, read, restore and delete them",
  "Bucket policies: allow or deny, for principals, actions and files, with conditions; ACLs private and public-read",
  "Tags on files and buckets, and lifecycle rules that delete files, older versions and unfinished uploads",
  "Storage classes, from STANDARD to DEEP_ARCHIVE; lifecycle rules that move files to a colder one; unarchiving (RestoreObject)",
  "Object lock: retention in governance or compliance mode, and legal holds",
  "Copying every new file to another bucket, on this server or another S3 server (replication)",
  "Encryption with AES-256: with the server's key, with a KMS key, or with your own key on each request (SSE-C)",
  "CORS rules per bucket, and serving a bucket as a web site",
  "Event notifications: web addresses of yours told about uploads, deletions and more, signed",
  "S3 Select: SQL over CSV and JSON files, also gzipped",
  "Bucket names in the host name (my-bucket.s3.example.com), as well as in the path",
  "Your own metadata, and Cache-Control, Content-Disposition, Content-Encoding and Content-Language",
  "Checksums: CRC32, CRC32C, CRC64NVME, SHA-1, SHA-256 and MD5",
  "Conditional requests: If-Match, If-None-Match, If-Modified-Since",
] as const
export const DOES_NOT_WORK = [
  "Grants to other accounts: other people get links, or a policy that names them",
  "Torrents, requester pays, analytics, inventory and metrics configurations",
  "Notifications to queues and topics (SQS, SNS, Lambda): web addresses only",
] as const

export const ENDPOINTS = [
  {
    method: "GET",
    path: "/buckets",
    what: "Your buckets, with their size and limits",
  },
  {
    method: "POST",
    path: "/buckets",
    what: "Create a bucket: { name, maxSizeGb? }",
  },
  {
    method: "PATCH",
    path: "/buckets/:id",
    what: "Change its limits: { maxSizeGb?, objectLimit? }",
  },
  { method: "DELETE", path: "/buckets/:id", what: "Delete an empty bucket" },
  {
    method: "GET",
    path: "/buckets/:id/settings",
    what: "Versions, public access, automatic deletion, lock and encryption",
  },
  {
    method: "PATCH",
    path: "/buckets/:id/settings",
    what: "Change them: { versioning?, publicRead?, deleteFilesAfter?, deleteVersionsAfter?, moveAfter?, cors?, website?, notifications?, defaultEncryption?, copyTo? }",
  },
  {
    method: "GET",
    path: "/buckets/:id/objects?prefix=&after=",
    what: "Files and folders in a folder",
  },
  {
    method: "GET",
    path: "/buckets/:id/objects/content?key=",
    what: "Download a file",
  },
  {
    method: "POST",
    path: "/buckets/:id/objects/link",
    what: "Make a share link: { key, expiresIn }",
  },
  {
    method: "POST",
    path: "/buckets/:id/objects/delete",
    what: "Delete files and folders: { keys?, folders? }",
  },
  {
    method: "GET",
    path: "/buckets/:id/objects/versions?key=",
    what: "The versions of a file",
  },
  {
    method: "GET",
    path: "/buckets/:id/objects/deleted?after=",
    what: "Deleted files that can be brought back",
  },
  {
    method: "POST",
    path: "/buckets/:id/objects/restore",
    what: "Put a version back on top: { key, versionId }",
  },
  {
    method: "POST",
    path: "/buckets/:id/objects/purge",
    what: "Delete a version, or a whole file, for good: { key, versionId? }",
  },
  {
    method: "POST",
    path: "/buckets/:id/objects/rename",
    what: "Rename a file in place: { key, to }",
  },
  {
    method: "POST",
    path: "/buckets/:id/objects/storage-class",
    what: "Move a file to another storage class: { key, storageClass }",
  },
  {
    method: "POST",
    path: "/buckets/:id/objects/unarchive",
    what: "Make an archived file readable for some days: { key, days }",
  },
  {
    method: "GET",
    path: "/servers",
    what: "Other S3 servers buckets can copy to",
  },
  {
    method: "POST",
    path: "/servers",
    what: "Add one: { name, endpoint, accessKeyId, secretAccessKey, region? }",
  },
  { method: "DELETE", path: "/servers/:name", what: "Remove one" },
  {
    method: "GET",
    path: "/kms-keys",
    what: "KMS keys a bucket can encrypt with",
  },
  {
    method: "POST",
    path: "/kms-keys",
    what: "Make one, for the people who run the server: { id?, description? }",
  },
  {
    method: "PATCH",
    path: "/kms-keys/:id",
    what: "Turn one on or off: { enabled }",
  },
  {
    method: "POST",
    path: "/buckets/:id/uploads",
    what: "Start an upload that can be resumed: { key, size, contentType? }",
  },
  {
    method: "PUT",
    path: "/uploads/:id/chunks/:number",
    what: "Send one piece of it, as application/octet-stream",
  },
  {
    method: "POST",
    path: "/uploads/:id/complete",
    what: "Finish it, once every piece is in",
  },
] as const

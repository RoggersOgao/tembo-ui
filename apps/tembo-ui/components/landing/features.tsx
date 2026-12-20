// components/landing/features.tsx
//
// "What Tembo does": four parts of one bordered card, each with a fan of small cards showing what that part looks like in
// use. As on the Intellisirn landing page. The buckets, files and times on them are examples.

import {
  Archive,
  ArchiveRestore,
  Boxes,
  Clock,
  FileText,
  Globe,
  History,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Lock,
  Repeat,
  Snowflake,
  Trash2,
} from "lucide-react"

import { CardFan, type FanCard } from "./card-fan"
import { row, Rows } from "./rows"

const FEATURES: { title: string; text: string; cards: FanCard[] }[] = [
  {
    title: "Buckets with rules of their own.",
    text: "Keep older versions, encrypt every new file, move what is seldom read to colder storage. Set it once, per bucket.",
    cards: [
      {
        name: "Rules",
        content: (
          <Rows
            rows={[
              row(
                History,
                "Keep older versions",
                "A replaced file can come back",
                "On",
                "good"
              ),
              row(
                Lock,
                "Encryption of new files",
                "With the server's key or your own",
                "On",
                "good"
              ),
              row(Globe, "Public files", "Only people with a key", "Off"),
              row(Boxes, "Size limit", "Never more than 500 GB"),
            ]}
          />
        ),
      },
      {
        name: "Colder storage",
        content: (
          <Rows
            rows={[
              row(
                Snowflake,
                "Move to colder storage",
                "After 30 days unread",
                "On",
                "good"
              ),
              row(Archive, "Archive", "Seldom read, costs less"),
              row(Clock, "Unarchive", "Readable again for some days"),
            ]}
          />
        ),
      },
      {
        name: "Notifications",
        content: (
          <Rows
            rows={[
              row(
                FileText,
                "invoices/2026-12.pdf",
                "Uploaded, sent to your address",
                "Signed",
                "good"
              ),
              row(
                Trash2,
                "drafts/old-plan.docx",
                "Deleted, sent to your address",
                "Signed",
                "good"
              ),
              row(
                Link2,
                "hooks.example.com",
                "Test message on save",
                "OK",
                "good"
              ),
            ]}
          />
        ),
      },
    ],
  },
  {
    title: "Share without sharing your keys.",
    text: "A link that works for an hour or a week, a bucket served as a web site, or uploads straight from a browser.",
    cards: [
      {
        name: "Share a link",
        content: (
          <Rows
            rows={[
              row(
                ImageIcon,
                "team-photo.jpg",
                "Works for 7 days",
                "Copied",
                "good"
              ),
              row(FileText, "contract.pdf", "Works for 1 day"),
              row(FileText, "report-q4.xlsx", "Works for 1 hour"),
            ]}
          />
        ),
      },
      {
        name: "Web site",
        content: (
          <Rows
            rows={[
              row(
                Globe,
                "docs.example.com",
                "Serves the bucket's pages",
                "Live",
                "good"
              ),
              row(FileText, "index.html", "The first page"),
              row(FileText, "404.html", "When a page is missing"),
            ]}
          />
        ),
      },
      {
        name: "Browser access",
        content: (
          <Rows
            rows={[
              row(
                Globe,
                "app.example.com",
                "May upload from its pages",
                "Allowed",
                "good"
              ),
              row(
                Globe,
                "admin.example.com",
                "May read and list",
                "Allowed",
                "good"
              ),
              row(Globe, "Any other site", "The server's own setting holds"),
            ]}
          />
        ),
      },
    ],
  },
  {
    title: "Nothing is lost by mistake.",
    text: "Older versions, a recently deleted list and backups of whole buckets. Bring back one file, or everything.",
    cards: [
      {
        name: "Versions",
        content: (
          <Rows
            rows={[
              row(History, "Version 3", "Today, 09:41", "Current", "good"),
              row(History, "Version 2", "Yesterday, 17:02"),
              row(History, "Version 1", "Monday, 11:15"),
            ]}
          />
        ),
      },
      {
        name: "Recently deleted",
        content: (
          <Rows
            rows={[
              row(
                Trash2,
                "budget-2026.xlsx",
                "Deleted 2 hours ago",
                "Restore",
                "watch"
              ),
              row(
                Trash2,
                "logo-old.svg",
                "Deleted yesterday",
                "Restore",
                "watch"
              ),
              row(
                Trash2,
                "notes.txt",
                "Deleted 3 days ago",
                "Restore",
                "watch"
              ),
            ]}
          />
        ),
      },
      {
        name: "Backups",
        content: (
          <Rows
            rows={[
              row(
                ArchiveRestore,
                "photos",
                "Every file, today 02:00",
                "Done",
                "good"
              ),
              row(
                ArchiveRestore,
                "invoices",
                "Every file, today 02:00",
                "Done",
                "good"
              ),
              row(ArchiveRestore, "photos", "Every file, yesterday 02:00"),
            ]}
          />
        ),
      },
    ],
  },
  {
    title: "Speaks S3.",
    text: "Any S3 client, SDK or tool works with it. Give each script its own access key, and copy buckets to another server as files arrive.",
    cards: [
      {
        name: "Access keys",
        content: (
          <Rows
            rows={[
              row(
                KeyRound,
                "Website uploads",
                "Reads and writes files",
                "Active",
                "good"
              ),
              row(KeyRound, "Nightly export", "Only reads", "Active", "good"),
              row(
                KeyRound,
                "Old laptop",
                "Expired after 90 days",
                "Expired",
                "watch"
              ),
            ]}
          />
        ),
      },
      {
        name: "Replication",
        content: (
          <Rows
            rows={[
              row(
                Repeat,
                "photos → photos-copy",
                "Every new file, as it arrives",
                "On",
                "good"
              ),
              row(
                Repeat,
                "invoices → other server",
                "Every new file, as it arrives",
                "On",
                "good"
              ),
            ]}
          />
        ),
      },
      {
        name: "storage.js",
        content: (
          <pre className="overflow-x-auto py-1 font-mono text-[12.5px] leading-6">
            <span className="text-muted-foreground">
              {"// any S3 client\n"}
            </span>
            {
              "const storage = new S3Client({\n  endpoint: process.env.TEMBO_ENDPOINT,\n  forcePathStyle: true,\n});"
            }
          </pre>
        ),
      },
    ],
  },
]

export function Features() {
  return (
    <div className="overflow-hidden rounded-3xl border border-border">
      {/* The lines between the parts are the gaps of this grid. */}
      <div className="grid gap-px bg-border lg:grid-cols-2">
        {FEATURES.map((f) => (
          <article
            key={f.title}
            className="relative min-w-0 overflow-hidden bg-background px-5 pt-5 xl:px-7 xl:pt-7"
          >
            <CardFan
              label={f.title.replace(".", "")}
              cards={f.cards}
              flat
              className="h-[32rem] sm:h-[36rem]"
            />
            {/* Lies over the cards, which run on to the bottom behind it. */}
            <p className="absolute inset-x-5 bottom-5 z-10 max-w-lg text-base leading-7 text-muted-foreground xl:inset-x-7 xl:bottom-7">
              <strong className="font-semibold text-foreground">
                {f.title}
              </strong>{" "}
              {f.text}
            </p>
          </article>
        ))}
      </div>
    </div>
  )
}

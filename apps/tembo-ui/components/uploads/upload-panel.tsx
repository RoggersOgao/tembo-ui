"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Check, ChevronDown, ChevronUp, CircleAlert, RotateCw, X } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Progress } from "@workspace/ui/components/progress";
import { baseName, formatBytes, plural } from "@/lib/format";
import { isBusy, useUploadStore, type UploadItem } from "@/stores/upload-store";

/** A long list is not drawn in full: nobody reads ten thousand lines, and the browser would crawl. */
const SHOWN = 100;

/** The uploads, in the corner of every page. */
export function UploadPanel() {
  const { items, open, setOpen, clear } = useUploadStore();
  const busy = items.filter(isBusy);
  const failed = items.filter((i) => i.status === "failed").length;

  // Closing the tab ends the uploads: ask first
  useEffect(() => {
    if (!busy.length) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [busy.length]);

  if (!items.length) return null;
  const total = items.reduce((sum, i) => sum + i.size, 0);
  const sent = items.reduce((sum, i) => sum + (i.status === "done" ? i.size : i.sent), 0);
  const title = busy.length
    ? `Uploading ${plural(busy.length, "file")}`
    : failed
      ? `${plural(failed, "upload")} failed`
      : `${plural(items.length, "file")} uploaded`;
  const order: Record<UploadItem["status"], number> = { failed: 0, uploading: 1, finishing: 1, waiting: 2, done: 3 };

  return (
    <section aria-label="Uploads" className="fixed right-4 bottom-4 z-30 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg">
      <div className="flex items-center gap-1 border-b py-2 pr-2 pl-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" role="status">
            {title}
          </p>
          {busy.length > 0 && (
            <p className="text-xs text-muted-foreground tabular-nums">
              {formatBytes(sent)} of {formatBytes(total)}
            </p>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" aria-label={open ? "Hide the list" : "Show the list"} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />}
        </Button>
        {!busy.length && !failed && (
          <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={clear}>
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
      {open ? (
        <ul className="max-h-72 divide-y overflow-y-auto">
          {[...items]
            .sort((a, b) => order[a.status] - order[b.status])
            .slice(0, SHOWN)
            .map((item) => (
              <UploadLine key={item.id} item={item} />
            ))}
          {items.length > SHOWN && <li className="px-4 py-2.5 text-xs text-muted-foreground">and {plural(items.length - SHOWN, "more", "more")}</li>}
        </ul>
      ) : (
        busy.length > 0 && <Progress value={total ? (sent / total) * 100 : 0} aria-label="All uploads" />
      )}
    </section>
  );
}

function UploadLine({ item }: { item: UploadItem }) {
  const { retry, cancel } = useUploadStore.getState();
  const name = baseName(item.key);
  const folder = item.key.includes("/") ? item.key.slice(0, item.key.lastIndexOf("/") + 1) : "";
  const said = {
    waiting: "Waiting",
    uploading: `${formatBytes(item.sent)} of ${formatBytes(item.size)}`,
    finishing: "Finishing…",
    done: formatBytes(item.size),
    failed: item.error ?? "Failed",
  }[item.status];

  return (
    <li className="flex items-center gap-2 py-2.5 pr-2 pl-4">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm" title={item.key}>
          {item.status === "done" ? (
            <Link href={`/buckets/${item.bucketId}${folder ? `?path=${encodeURIComponent(folder)}` : ""}`} className="hover:underline">
              {name}
            </Link>
          ) : (
            name
          )}
        </p>
        <p className={`flex items-center gap-1 text-xs tabular-nums ${item.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>
          {item.status === "failed" && <CircleAlert aria-hidden="true" className="size-3 shrink-0" />}
          {said}
        </p>
        {item.status === "uploading" && <Progress value={item.size ? (item.sent / item.size) * 100 : 0} aria-label={name} className="mt-1.5" />}
      </div>
      {item.status === "failed" && (
        <Button variant="ghost" size="icon-sm" aria-label={`Retry ${name}`} onClick={() => retry(item.id)}>
          <RotateCw aria-hidden="true" />
        </Button>
      )}
      {item.status === "done" ? (
        <Check aria-label="Uploaded" className="mx-1.5 size-4 shrink-0 text-success" />
      ) : (
        item.status !== "finishing" && (
          <Button variant="ghost" size="icon-sm" aria-label={item.status === "failed" ? `Remove ${name}` : `Cancel ${name}`} onClick={() => cancel(item.id)}>
            <X aria-hidden="true" />
          </Button>
        )
      )}
    </li>
  );
}

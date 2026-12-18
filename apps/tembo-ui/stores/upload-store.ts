// The upload queue. It lives outside the pages, so moving around the dashboard does not stop an upload. A file goes up
// in pieces: a few files at a time, a few pieces each. When something breaks, Retry asks the server which pieces it
// has and sends only the others.
import { create } from "zustand";
import { ApiError, apiUrl, errorFrom, renewSession } from "@/lib/api/client";
import { storageApi } from "@/lib/api/storage.api";
import { getQueryClient } from "@/lib/query-client";
import { bucketKeys, objectKeys, overviewKeys } from "@/lib/query-keys";

const FILES_AT_ONCE = 3;
const PIECES_AT_ONCE = 3;
const TRIES = 4;

export type UploadStatus = "waiting" | "uploading" | "finishing" | "done" | "failed";
export interface UploadItem {
  id: string;
  bucketId: string;
  bucketName: string;
  key: string;
  size: number;
  sent: number;
  status: UploadStatus;
  error?: string;
}

interface UploadState {
  items: UploadItem[];
  open: boolean;
  setOpen: (open: boolean) => void;
  add: (bucket: { id: string; name: string }, files: { file: File; key: string }[]) => void;
  retry: (id: string) => void;
  /** Stops an upload and removes it from the list, with the pieces already sent. */
  cancel: (id: string) => void;
  /** Takes the finished ones off the list. */
  clear: () => void;
}

/** What is not for display: the file, how to stop it, its id on the server. */
const jobs = new Map<string, { file: File; stop: AbortController; uploadId?: string }>();

export const useUploadStore = create<UploadState>()((set, get) => {
  const patch = (id: string, change: Partial<UploadItem>) =>
    set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, ...change } : i)) }));

  const next = () => {
    const running = get().items.filter((i) => i.status === "uploading" || i.status === "finishing").length;
    for (const item of get().items.filter((i) => i.status === "waiting").slice(0, Math.max(0, FILES_AT_ONCE - running))) {
      patch(item.id, { status: "uploading", error: undefined });
      void run(item);
    }
  };

  const run = async (item: UploadItem) => {
    const job = jobs.get(item.id);
    if (!job) return;
    const { file, stop } = job;
    try {
      // The browser cannot read a folder, or a file that was moved since: find out before anything is sent
      await file.slice(0, 1).arrayBuffer().catch(() => {
        throw new ApiError("This file can no longer be read", 0);
      });
      const upload = job.uploadId
        ? await storageApi.upload(job.uploadId)
        : await storageApi.startUpload(item.bucketId, { key: item.key, size: file.size, contentType: file.type || undefined });
      job.uploadId = upload.id;
      if (stop.signal.aborted) return void discard(item.id);

      const pieceOf = (n: number) => file.slice((n - 1) * upload.chunkSize, n * upload.chunkSize);
      const sent = new Map(upload.received.map((n) => [n, pieceOf(n).size]));
      const report = () => patch(item.id, { sent: [...sent.values()].reduce((a, b) => a + b, 0) });
      report();

      const left = Array.from({ length: upload.totalChunks }, (_, i) => i + 1).filter((n) => !sent.has(n));
      const failed = new AbortController();
      const signal = AbortSignal.any([stop.signal, failed.signal]);
      await Promise.all(
        Array.from({ length: PIECES_AT_ONCE }, async () => {
          for (let n = left.shift(); n !== undefined; n = left.shift()) {
            const number = n;
            await sendPiece(`/uploads/${upload.id}/chunks/${number}`, pieceOf(number), signal, (bytes) => {
              sent.set(number, bytes);
              report();
            });
          }
        }),
      ).catch((error) => {
        failed.abort();
        throw error;
      });

      patch(item.id, { status: "finishing", sent: file.size });
      await storageApi.finishUpload(upload.id);
      jobs.delete(item.id);
      patch(item.id, { status: "done" });
      const client = getQueryClient();
      void client.invalidateQueries({ queryKey: objectKeys.bucket(item.bucketId) });
      void client.invalidateQueries({ queryKey: bucketKeys.all });
      void client.invalidateQueries({ queryKey: overviewKeys.all });
    } catch (error) {
      if (stop.signal.aborted) return void discard(item.id);
      // An upload the server no longer holds cannot be continued: Retry starts it anew
      if (error instanceof ApiError && (error.status === 404 || error.status === 409)) job.uploadId = undefined;
      patch(item.id, { status: "failed", error: error instanceof Error ? error.message : "The upload stopped" });
    } finally {
      next();
    }
  };

  const discard = async (id: string) => {
    const uploadId = jobs.get(id)?.uploadId;
    jobs.delete(id);
    // If this does not get through, the server clears the pieces away itself after a day
    if (uploadId) await storageApi.cancelUpload(uploadId).catch(() => undefined);
  };

  return {
    items: [],
    open: false,
    setOpen: (open) => set({ open }),
    add: (bucket, files) => {
      const items = files.map(({ file, key }): UploadItem => {
        const id = crypto.randomUUID();
        jobs.set(id, { file, stop: new AbortController() });
        return { id, bucketId: bucket.id, bucketName: bucket.name, key, size: file.size, sent: 0, status: "waiting" };
      });
      set((s) => ({ items: [...items, ...s.items], open: true }));
      next();
    },
    retry: (id) => {
      const job = jobs.get(id);
      if (!job) return;
      job.stop = new AbortController();
      patch(id, { status: "waiting", error: undefined });
      next();
    },
    cancel: (id) => {
      const item = get().items.find((i) => i.id === id);
      jobs.get(id)?.stop.abort();
      set((s) => ({ items: s.items.filter((i) => i.id !== id) }));
      // A running one discards itself when it notices
      if (item && item.status !== "uploading" && item.status !== "finishing") void discard(id);
      next();
    },
    clear: () => set((s) => ({ items: s.items.filter((i) => i.status !== "done") })),
  };
});

export const isBusy = (i: UploadItem) => i.status === "waiting" || i.status === "uploading" || i.status === "finishing";

/** Sends one piece, trying again after short waits. Progress needs XMLHttpRequest: fetch does not report it. */
async function sendPiece(path: string, piece: Blob, signal: AbortSignal, onProgress: (bytes: number) => void): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await put(path, piece, signal, onProgress);
      return onProgress(piece.size);
    } catch (error) {
      onProgress(0);
      if (signal.aborted) throw error;
      const status = error instanceof ApiError ? error.status : 0;
      if (status === 401 && attempt === 1 && (await renewSession())) continue;
      // The server understood and said no: sending it again would not change that
      if ((status >= 400 && status < 500 && status !== 408 && status !== 429) || attempt >= TRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** (attempt - 1)));
      if (signal.aborted) throw error;
    }
  }
}

function put(path: string, piece: Blob, signal: AbortSignal, onProgress: (bytes: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    xhr.open("PUT", apiUrl(path));
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // Not from our API (a proxy's error page): the status says enough
      }
      reject(errorFrom(xhr.status, body));
    };
    xhr.onerror = () => reject(new ApiError("The connection was lost", 0));
    xhr.onabort = () => reject(new ApiError("Stopped", 0));
    xhr.onloadend = () => signal.removeEventListener("abort", abort);
    if (signal.aborted) return reject(new ApiError("Stopped", 0));
    signal.addEventListener("abort", abort, { once: true });
    xhr.send(piece);
  });
}

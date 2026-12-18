export interface PickedFile {
  file: File
  /** Where it goes below the open folder: "photo.jpg" or "holiday/day-1/photo.jpg". */
  path: string
  /** The dropped folder it came in, where the browser hands one out (Chrome, Edge): a paused upload resumes from it. */
  root?: FileSystemDirectoryHandle
}

type WithHandle = DataTransferItem & {
  getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>
}
type Listable = FileSystemDirectoryHandle & {
  values: () => AsyncIterable<FileSystemHandle>
}

/** Files from a file or folder picker. */
export const fromPicker = (list: FileList | null): PickedFile[] =>
  Array.from(list ?? [], (file) => ({
    file,
    path: file.webkitRelativePath || file.name,
  }))

/** Files dropped on the page, looking inside dropped folders. Call it in the drop event: the entries are gone later. */
export async function fromDrop(data: DataTransfer): Promise<PickedFile[]> {
  const items = Array.from(data.items).filter((item) => item.kind === "file")
  // Both have to be asked for now, in the event
  const handles = items.map(
    (item) =>
      (item as WithHandle).getAsFileSystemHandle?.().catch(() => null) ??
      Promise.resolve(null)
  )
  const entries = items.map((item) => item.webkitGetAsEntry())
  if (!entries.some(Boolean)) return fromPicker(data.files)
  const roots = await Promise.all(handles)
  const found = await Promise.all(
    entries.map(async (entry, i) => {
      if (!entry) return []
      const files = await walk(entry, "")
      const root = roots[i]
      return root?.kind === "directory"
        ? files.map((f) => ({ ...f, root: root as FileSystemDirectoryHandle }))
        : files
    })
  )
  return found.flat()
}

/** Every file in a folder the browser lets us read again, its path starting with the folder's own name. */
export async function fromHandle(
  folder: FileSystemDirectoryHandle,
  parent = ""
): Promise<PickedFile[]> {
  const path = `${parent}${folder.name}/`
  const out: PickedFile[] = []
  for await (const child of (folder as Listable).values()) {
    if (child.kind === "file")
      out.push({
        file: await (child as FileSystemFileHandle).getFile(),
        path: path + child.name,
        root: parent ? undefined : folder,
      })
    else
      out.push(...(await fromHandle(child as FileSystemDirectoryHandle, path)))
  }
  return out
}

async function walk(
  entry: FileSystemEntry,
  parent: string
): Promise<PickedFile[]> {
  const path = parent + entry.name
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject)
    )
    return [{ file, path }]
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  const out: PickedFile[] = []
  // Browsers hand out a folder a hundred entries at a time, until an empty answer
  for (;;) {
    const some = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject)
    )
    if (!some.length) return out
    for (const child of some) out.push(...(await walk(child, `${path}/`)))
  }
}

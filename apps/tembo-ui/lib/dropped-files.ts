export interface PickedFile {
  file: File;
  /** Where it goes below the open folder: "photo.jpg" or "holiday/day-1/photo.jpg". */
  path: string;
}

/** Files from a file or folder picker. */
export const fromPicker = (list: FileList | null): PickedFile[] => Array.from(list ?? [], (file) => ({ file, path: file.webkitRelativePath || file.name }));

/** Files dropped on the page, looking inside dropped folders. Call it in the drop event: the entries are gone later. */
export async function fromDrop(data: DataTransfer): Promise<PickedFile[]> {
  const entries = Array.from(data.items, (item) => (item.kind === "file" ? item.webkitGetAsEntry() : null)).filter((e) => e !== null);
  if (!entries.length) return fromPicker(data.files);
  return (await Promise.all(entries.map((entry) => walk(entry, "")))).flat();
}

async function walk(entry: FileSystemEntry, parent: string): Promise<PickedFile[]> {
  const path = parent + entry.name;
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    return [{ file, path }];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const out: PickedFile[] = [];
  // Browsers hand out a folder a hundred entries at a time, until an empty answer
  for (;;) {
    const some = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!some.length) return out;
    for (const child of some) out.push(...(await walk(child, `${path}/`)));
  }
}

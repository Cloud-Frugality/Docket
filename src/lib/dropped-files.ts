/** A file dropped from the desktop, with the folders it sat in under what was dropped. */
export interface DroppedFile {
  file: File
  /** Outermost first; empty for a file dropped on its own. */
  folders: string[]
}

async function walk(entry: FileSystemEntry, folders: string[], out: DroppedFile[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))
    out.push({ file, folders })
    return
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  // A folder is read a batch at a time until a batch comes back empty.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
    if (batch.length === 0) break
    for (const child of batch) await walk(child, [...folders, entry.name], out)
  }
}

/**
 * Every file in a drop from the desktop, folders opened all the way down.
 * Call it straight from the drop handler: the browser only hands the entries
 * over while the event is live.
 */
export async function readDropped(items: DataTransferItemList): Promise<DroppedFile[]> {
  const entries = Array.from(items)
    .filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry())
    .filter((entry): entry is FileSystemEntry => !!entry)
  const out: DroppedFile[] = []
  for (const entry of entries) await walk(entry, [], out)
  return out
}
